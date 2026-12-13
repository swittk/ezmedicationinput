import { describe, it, expect } from "vitest";
import * as api from "../src";
import { AdviceRelation, AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame, type FhirDosage } from "../src/types";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { shiftCanonicalSigClauses as shiftTargets } from "../src/ir";

const { formatSig, parseSig, importCanonicalCourse, toDosageDetails } = api;
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Clinical qualifiers on imported instructions", () => {
  const R = AdviceRelation, A = AdviceArgumentRole;
  const item = (sourceText: string, args: AdviceFrame["args"], warning = true): AdviceFrame => ({
    force: AdviceForce.Instruction, ...(warning ? { polarity: AdvicePolarity.Negate } : {}),
    predicate: warning ? { lemma: "drive", display: "Drive", semanticClass: "activity" }
      : { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate" },
    args, span: { start: 0, end: sourceText.length }, sourceText
  });
  type Graph = NonNullable<Parameters<typeof buildInstructionGraphExtension>[0]>;
  function inputs(graph: Graph, data: FhirDosage = {}) {
    const row: FhirDosage = { ...data, extension: [buildInstructionGraphExtension(graph)!] };
    return [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))];
  }

  it("retains a coded evening in the dizziness condition without scheduling the action", () => {
    const timing = { role: A.Time, text: "", normalized: "EVE" };
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
        conditionTiming: timing }] };
    for (const input of inputs(graph)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.relations?.[0]?.conditionTiming).toMatchObject(timing);
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en" })).toMatch(/dizz\w*.*evening|evening.*dizz/i);
    }
  });

  it("distinguishes the posture of otherwise identical measurements", () => {
    const daily = () => ({ frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day });
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const clinical = { mode: "clinical" } as const;
    const source = (text: string, value = 90): api.FhirR6DosageInstruction => fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...daily(), timeOfDay: ["08:00:00"] } },
      condition: [{ code: { text: "Combined observation" }, valueBoolean: true, text: "Low blood pressure and dizziness", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "all" },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "SBP" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: "mmHg" }, { url: "text", valueString: text }
          ] },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
            { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true }
          ] }
        ] }]
      }] }]
    }] }] });
    const posture = (text: string) => {
      const wire = source("SBP < 90 mmHg");
      const c = wire.step![0].component![0].condition![0];
      delete c.text;
      c.details = { text };
      return wire;
    };
    for (const [left, right] of [["standing blood pressure", "seated blood pressure"],
      ["seated blood pressure", "standing blood pressure"]]) {
      const input = posture(left);
      expect(api.compareDosages(input, posture(right), clinical).status).toBe("indeterminate");
      expect(api.compareDosages(input, posture(right), exact).status).toBe("different");
      expect(api.compareDosages(input, posture(left), clinical).status).toBe("equivalent");
    }
  });
});

describe("Calendar position and event wording", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
    frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
  const english = { locale: "en-GB", realizationMode: "normalized" } as const;
  const translated = (text: string, language = "th") => api.withPrimitiveTranslation(undefined, language, text);
  it("keeps displacement wording on treatment-relative scalar and range starts", () => {
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org",
      _unit: translated("elapsed hours", "en-GB") });
    for (const offset of [{ offsetDuration: hours(2) }, { offsetRange: { low: hours(2), high: hours(4) } }]) {
      const wire = { step: [{ start: { contextCode, ...offset }, component: [tablet] }] };
      const view = formatSig(wire, "long", english);
      expect(view).toContain("2 elapsed hours");
      if (offset.offsetRange) expect(view).toContain("4 elapsed hours");
      expect(view).toContain("1 tablet");
    }
  });
  it("retains both regional range units when a successor shortens the first stage heading", () => {
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org",
      _unit: translated("elapsed hours", "en-GB") });
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    const start = { contextCode, offsetRange: { low: hours(2), high: hours(4) } };
    const wire = { step: [{ start, component: [tablet] },
      { component: [{ ...tablet, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }] }] }] };
    for (const dosage of [wire, importCanonicalCourse(wire)]) {
      const view = formatSig(dosage, "long", english);
      expect(view).toContain("2 elapsed hours");
      expect(view).toContain("4 elapsed hours");
      expect(view).toContain("2 tablets");
    }
  });
  it("shares one early or late appointment at root and inside a plan in either order", async () => {
    const en = { locale: "en", realizationMode: "normalized" } as const, th = { ...en, locale: "th" };
    const daily = { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day };
    const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    const { setDosageAlternativeChoice } = await import("../src/dosage-course");
    const appointment = (nested: boolean) => ["early", "late"].map((slot, index) => {
      const member: FhirDosage = { ...dose,
        timing: { repeat: { ...daily, count: 1, timeOfDay: [index ? "16:00:00" : "10:00:00"] } } };
      const choice = { groupId: "slot", branchId: slot, selectionBehavior: "exactly-one" as const };
      setDosageAlternativeChoice(member, nested ? { groupId: "plan", selectionBehavior: "exactly-one", branchId: "clinic", nested: choice } : choice);
      return member;
    });
    const standard: FhirDosage = { ...dose, timing: { repeat: { ...daily, count: 1, timeOfDay: ["08:00:00"] } } };
    setDosageAlternativeChoice(standard, { groupId: "plan", selectionBehavior: "exactly-one", branchId: "standard" });
    for (const nestedFirst of [true, false]) {
      const plan = [standard, ...appointment(true)], direct = appointment(false);
      const component = nestedFirst ? [...plan, ...direct] : [...direct, ...plan];
      const wire = fresh({ step: [{ component }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        for (const [options, shared, prefix, join] of [
          [en, "Use the same selection for", "Choose one: ", " or "],
          [th, "ใช้ตัวเลือกเดียวกันสำหรับ", "เลือกอย่างใดอย่างหนึ่ง: ", " หรือ "]
        ] as const) {
          const text = formatSig(input, "long", options);
          // The unconditional appointment is still due on the standard plan.
          const clinic = text.match(/(\(\d+\)) \((\(\d+\)) [^;]*10:00[^;]*; (\(\d+\)) [^;]*(?:4:00 pm|16:00)/u)!;
          expect(clinic[2]).not.toBe(clinic[3]);
          const prompt = text.split(".").find(sentence => sentence.includes(shared))!.trim();
          expect(prompt).toBe(prefix + clinic[2] + join + clinic[3] + " (" + shared + " " + clinic[1] + ")");
          expect(text.split(shared)).toHaveLength(2);
          expect(text.split(prefix + clinic[2])).toHaveLength(2);
        }
        for (const [slot, hour] of [["early", "10"], ["late", "16"]]) {
          expect(api.nextDueDoses(input, { ...query, alternativeChoices: { plan: "clinic", slot } }))
            .toEqual(Array(2).fill("2027-01-01T" + hour + ":00:00+00:00"));
          expect(api.nextDueDoses(input, { ...query, alternativeChoices: { plan: "standard", slot } }))
            .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T" + hour + ":00:00+00:00"]);
        }
      }
    }
  });
  it("keeps the independent occurrence while updating its elapsed time", () => {
    const text = "2 days after the second dialysis session";
    const start = { text, contextCode: { text: "Dialysis session" }, offsetDuration: { value: 5, code: "d" } };
    const wire = fresh({ step: [{ start, component: [tablet] }] });
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const view = formatSig(input, "long", english);
      expect(view).toContain("second dialysis session");
      expect(view).toContain("5 days");
      expect(view).not.toContain("2 days");
    }
  });
  it("keeps an independent occurrence when the event has its own translation", () => {
    const text = "After the second dialysis session";
    const contextCode = { text: "Dialysis session", _text: translated("การฟอกไต", "th") };
    const wire = fresh({ step: [{ start: { text, contextCode }, component: [tablet] }] });
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const view = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(view).toContain(text);
      expect(view.split("การฟอกไต")).toHaveLength(2);
    }
  });
  it("keeps the dialysis occurrence wording separate from its displacement", () => {
    const text = "After the second dialysis session";
    const contextCode = { text: "Dialysis session", coding: [{ system: "urn:clinic", code: "dialysis" }] };
    for (const offsetDuration of [undefined, { value: 2, unit: "h", code: "h" }]) {
      const wire = fresh({ step: [{ end: { contextCode, text, offsetDuration }, component: [tablet] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const view = formatSig(input, "long", english);
        expect(view).toContain(text);
        if (offsetDuration) expect(view).toMatch(/2 (?:h|hours) after Dialysis session/i);
      }
    }
  });
  it("shows and audits a localized treatment start without changing the typed anchor", () => {
    const label = "เริ่มการรักษาที่คลินิก";
    const coding = [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }];
    for (const supplied of [false, true]) {
      const contextCode = supplied ? { coding, _text: translated(label, "th") } : { coding };
      const wire = { step: [{ start: { contextCode }, component: [tablet] }] };
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].start?.anchor).toBe("treatment-start");
      for (const input of [wire, native]) {
        expect(api.hasUntranslatedText(input, "en")).toBe(supplied);
        expect(api.hasUntranslatedText(input, "th")).toBe(false);
        if (supplied) expect(formatSig(input, "long", { locale: "th" })).toContain(label);
      }
    }
  });
});

it("rebases every branch of a nested withholding target once", () => {
  const clause = structuredClone(parseSig("Take 1 tablet").meta.canonical.clauses![0]);
  const shared = { start: 1, end: 5 };
  const separate = { start: 8, end: 12 };
  const target = {
    sourceActionRanges: [shared], members: [{ sourceActionRanges: [shared] },
      { members: [{ sourceActionRanges: [separate] }] }]
  };
  clause.clinicalAdjuncts = { ...clause.clinicalAdjuncts, conditionTarget: target };
  shiftTargets([clause], 17);
  expect(shared).toEqual({ start: 18, end: 22 });
  expect(separate).toEqual({ start: 25, end: 29 });
});
