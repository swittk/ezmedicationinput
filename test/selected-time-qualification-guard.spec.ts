import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, formatSig, parseSig, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

import {
  AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, buildInstructionGraphExtension, hasUntranslatedText,
  type AdviceArgument, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

describe("Qualified event and finding wording on fresh graph inputs", () => {
  const A = AdviceArgumentRole;
  const R = AdviceRelation;
  const dosage = (graph: CanonicalInstructionGraph, extra: Partial<FhirDosage> = {}): FhirDosage => ({
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    extension: [buildInstructionGraphExtension(graph)!],
    ...extra
  });
  function variants(row: FhirDosage) {
    const course = importCanonicalCourse([row]);
    return [course, fresh([row]), fresh(projectCanonicalCourse(course).fhirNext)];
  }
  function conditionalCall(timing: AdviceArgument) {
    return dosage({ sourceText: "", sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction,
      predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
      args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
      span: { start: 0, end: 0 }, sourceText: ""
    }], relations: [{
      kind: R.If, toActionIndex: 0,
      condition: { role: A.Condition, text: "dizzy", i18n: { th: "เวียนศีรษะ" } },
      conditionTiming: timing
    }] });
  }
  const preview = (input: ReturnType<typeof variants>[number], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it.each(["08:00", "at 08:00"])("retains and audits the day restriction on %s independently of the point", clock => {
    for (const [source, th, retained] of [
      [clock + " on dialysis days", "08:00", true],
      [clock + " on dialysis days", "08:00 ในวันที่ฟอกไต", false],
      [clock, "08:00", false]
    ] as const) {
      const row = conditionalCall({ role: A.Time, relation: R.On, text: source, normalized: "08:00", i18n: { th } });
      for (const input of variants(row)) {
        const text = preview(input, "th");
        expect(text).toContain(retained ? "08:00 on dialysis days" : th);
        expect(text.match(/08:00 on dialysis days/gu) ?? []).toHaveLength(retained ? 1 : 0);
        expect(hasUntranslatedText(input, "th")).toBe(retained);
      }
    }
  });

  it.each(["waking", "waking on dialysis days"])("keeps the primary Time %s once when the schedule names WAKE", text => {
    const source = "Take 1 tablet after " + text;
    const row = dosage({
      sourceLocale: "en", sourceText: source, primaryAdministrationSpan: { start: 0, end: 4 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "take", display: "Take",
        semanticClass: "administration" }, sourceText: source, span: { start: 0, end: source.length },
        args: [{ role: A.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
          { role: A.Time, text, normalized: "WAKE", relation: R.After }] }]
    }, { method: { text: "Take" }, timing: { repeat: { when: [EventTiming.Wake] } } });
    for (const input of variants(row)) {
      const label = preview(input, "en");
      expect(label).toContain("after " + text);
      expect(label.match(/waking/gi)).toHaveLength(1);
      expect(label.match(/1 tablet/gi)).toHaveLength(1);
    }
  });

  it("resolves the selected measured activity only when a registered anchor supplies its missing name", () => {
    for (const [id, text, label] of [
      ["cleaning", "", "cleaning"],
      ["cleaning", "cleaning the wound", "cleaning the wound"],
      ["local-not-registered", "", ""]
    ]) {
      const row = conditionalCall({ role: A.Activity, relation: R.After, quantity: { value: 30, unit: "min" },
        conceptId: id, text });
      for (const input of variants(row)) {
        const en = preview(input, "en");
        if (label) expect(en).toContain("30 minutes after " + label);
        else expect(en).not.toMatch(/cleaning|local-not-registered/u);
        if (id === "cleaning" && !text) expect(preview(input, "th")).toContain("ทำความสะอาด");
      }
    }
  });

  it("keeps one selected trigger with its aspect without erasing another finding or an exception", () => {
    for (const [word, relation, persists] of [
      ["dizziness", R.If, true], ["dizziness", R.If, false],
      ["nausea", R.If, true], ["dizziness", R.Unless, true]
    ] as const) {
      const row = dosage({ sourceText: "", sourceLocale: "en", actions: [{
        force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
        args: [{ role: A.Condition, text: word, relation }],
        sourceText: "", span: { start: 0, end: 0 }
      }], relations: [{
        kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness",
          ...(persists ? { aspect: "persists" as const } : {}) }
      }] });
      for (const input of variants(row)) {
        const label = preview(input, "en").toLowerCase();
        expect(label).toContain(persists ? "if dizziness persists" : "if dizziness");
        expect(label.match(/if dizziness/gu)).toHaveLength(1);
        if (word === "nausea") expect(label).toContain("if nausea");
        if (relation === R.Unless) expect(label).toContain("unless dizziness");
      }
    }
  });

  it("requires a direct row to cover the selected finding's companion display", () => {
    const thai = (text: string) => ({ extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: text }] }] });
    const source = "If dizzy, call the clinic", start = source.indexOf("call");
    for (const text of ["โทรคลินิก", "ถ้าเวียนศีรษะ โทรคลินิก"]) {
      const row = dosage({ sourceText: source, sourceLocale: "en", actions: [{
        force: AdviceForce.Instruction, sourceText: source.slice(start), span: { start, end: source.length },
        predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
        args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
      }], relations: [{ kind: R.If, toActionIndex: 0, span: { start: 0, end: start - 2 },
        condition: { role: A.Condition, text: "", coding: { system: "urn:clinic:observation", code: "diz",
          _display: thai("เวียนศีรษะ") } } }] }, {
        additionalInstruction: [{ text: source, _text: thai(text) }]
      });
      for (const input of variants(row)) {
        const label = preview(input, "th");
        expect(label.match(/เวียนศีรษะ/gu) ?? []).toHaveLength(1);
        expect(label.match(/คลินิก/gu)).toHaveLength(1);
      }
    }
  });
});

describe("The scope of an administration's calendar and stop condition", () => {
  it("keeps the route with the dose before its stop condition", () => {
    const parsed = parseSig("Take 1 tablet until hives resolve");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en, th).toBe("Take 1 tablet orally until hives resolve.");
      expect(th, en).toBe("รับประทาน 1 เม็ดจนกว่าอาการลมพิษจะหาย.");
    }
  });

  it.each([
    ["once every 2 weeks on Monday and Thursday", ["04", "18"]],
    ["every other Monday and Thursday", ["04", "07", "18", "21"]]
  ] as const)("distinguishes the number administered over %s", (cadence, dates) => {
    const parsed = parseSig("Take 1 tablet " + cadence + " at 8 am.");
    const q = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", durationValue: 28, durationUnit: FhirPeriodUnit.Day, limit: dates.length };
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, q)).toEqual(dates.map(day => "2027-01-" + day + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(dates.length);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      if (dates.length === 2) {
        expect(en, th).toBe("Take 1 tablet orally every 2 weeks at 8:00 am on Monday or Thursday.");
        expect(th, en).toBe("รับประทานครั้งละ 1 เม็ด ทุก 2 สัปดาห์ เวลา 08:00 ในวันจันทร์ หรือ วันพฤหัสบดี.");
      } else {
        expect(en, th).toBe("Take 1 tablet orally twice every 2 weeks at 8:00 am on Monday and Thursday.");
        expect(th, en).toBe("รับประทานครั้งละ 1 เม็ด 2 ครั้ง ทุก 2 สัปดาห์ เวลา 08:00 ในวันจันทร์ และ วันพฤหัสบดี.");
      }
    }
  });
});
