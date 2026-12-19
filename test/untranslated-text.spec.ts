import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, calculateTotalUnits, combineMultilingualDosages, compareDosages, FhirPeriodUnit, formatSig, fromFhir, fromFhirDosage, hasUntranslatedText, importCanonicalCourse, nextDueDoses, parseSig,
  resolveSigLocalization, suggestSig, toFhirR5Dosages, withPrimitiveLanguage, withPrimitiveTranslation,
  projectCanonicalCourse, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, realizeInstructionGraph
} from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { getPrimitiveTranslation } from "../src/fhir-translations";
import { setDosageCondition } from "../src/dosage-course";
import { parseInstructionActions } from "../src/instruction-action-parser";
import { TIMING_ACTIVITY_WINDOW_EXTENSION_URL, cycleDayConstraintExtension as q628888Cycle } from "../src/fhir";
import type { CanonicalCourse, CanonicalInstructionGraph, EventTiming, FhirDosage, FhirR6DosageInstruction, FhirR6SimpleQuantity, FhirR6DoseAndRate, MultilingualDosageInput, ParseBatchResult } from "../src";

const SNOMED = "http://snomed.info/sct";
const tablet = (): FhirDosage => ({
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  route: { coding: [{ system: SNOMED, code: "26643006" }] },
  timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
});
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function inputs(text: string): MultilingualDosageInput[] {
  const parsed = parseSig(text);
  return [parsed, fresh(parsed.fhir[0]), fresh(toFhirR5Dosages(parsed.fhir)), fresh(parsed.fhirNext)];
}
function wireInputs(dosage: FhirDosage) {
  return [dosage, [dosage], fresh(fromFhir(dosage).fhirNext)];
}
const shake = { system: "http://terminology.hl7.org/CodeSystem/v3-EntityHandling",
  code: "SBU", display: "Shake before use" };
const pain = { system: SNOMED, code: "22253000", display: "Pain" };

describe("Qualified labels and counted presentations", () => {
  const tr = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  const iv = { system: SNOMED, code: "47625008" };
  const dose = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }] };
  function views(row: FhirDosage) {
    return [fresh([row]), fresh({ step: [{ component: [row] }] })];
  }
  it("keeps the whole IV technique ahead of a less specific Coding", () => {
    const english = "IV push through the central line";
    for (const display of ["IV push", "Intravenous route"]) {
      const route = { text: "intravenous", coding: [{ ...iv, display }], _text: tr("en", english) };
      for (const input of views({ ...dose, route })) {
        for (const size of ["short", "long"] as const)
          expect(formatSig(input, size, { locale: "th" })).toContain(english);
        expect(hasUntranslatedText(input, "th")).toBe(true);
        expect(hasUntranslatedText(input, "en")).toBe(false);
      }
    }
  });

  it("uses an untranslated local route companion and prioritizes a matching translation", () => {
    for (const translated of [false, true]) {
      const original = tr("en", "IV push");
      const thai = "ฉีดเข้าหลอดเลือดดำโดยตรง";
      const route = { coding: [{ system: "urn:clinic", code: "P1",
        _display: translated ? withPrimitiveTranslation(original, "th", thai) : original }] };
      for (const input of views({ ...dose, route })) {
        expect(formatSig(input, "long", { locale: "th" })).toContain(translated ? thai : "IV push");
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
        expect(hasUntranslatedText(input, "en")).toBe(false);
      }
    }
  });

  it("prints a complete IV technique once and retains a prefix for a route-free qualifier", () => {
    for (const display of ["IV push", "IV bolus", "IV push through the central line", "through the existing line"]) {
      const route = { coding: [{ ...iv, display }] };
      for (const input of views({ ...dose, route })) {
        for (const locale of ["en", "th"]) {
          const preview = formatSig(input, "short", { locale });
          expect(preview).toContain(display);
          expect(preview.match(/\bIV\b/giu)).toHaveLength(1);
        }
      }
    }
  });

  it("recovers the complete PRN reason behind stock Pain labels", () => {
    const qualified = "ปวดตรงแผลผ่าตัด";
    for (const stock of [{ coding: [pain] }, { coding: [pain], text: "Pain" }]) {
      const row = { asNeeded: true, asNeededFor: [{ ...stock, _text: tr("th", qualified) }] };
      for (const input of views(row)) {
        for (const locale of ["en", "th"]) {
          expect(formatSig(input, "long", { locale })).toContain(qualified);
          expect(hasUntranslatedText(input, locale)).toBe(locale === "en");
        }
      }
    }
  });

  it("does not mistake a broad translated reason for an incision qualification", () => {
    const th = "ปวดตรงแผลผ่าตัด";
    const row = { asNeeded: true, asNeededFor: [{ coding: [pain], text: "Pain",
      _text: withPrimitiveTranslation(tr("th", th), "en", "Pain") }] };
    for (const input of views(row)) {
      expect(formatSig(input, "long", { locale: "en" })).toContain(th);
      expect(hasUntranslatedText(input, "en")).toBe(true);
    }
  });

  it("retains ordinary regional names without promoting them over a concept scalar", () => {
    const reason = { coding: [pain], text: "Pain",
      _text: withPrimitiveTranslation(tr("en", "clinic pain"), "en-GB", "clinic aching") };
    for (const input of views({ asNeeded: true, asNeededFor: [reason] })) {
      const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax?.prn?.reason;
      expect(selected).toMatchObject({ text: "Pain", i18n: { en: "clinic pain", "en-gb": "clinic aching" } });
      expect(formatSig(input, "long", { locale: "en-GB" })).toContain("clinic aching");
    }
  });

  it("retains the stock Thai finding for an unrelated target language", () => {
    const reason = { coding: [{ system: SNOMED, code: "418363000", display: "Itching of skin" }],
      _text: tr("fr", "démangeaisons") };
    for (const input of views({ asNeeded: true, asNeededFor: [reason] })) {
      const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax?.prn?.reason;
      expect(selected?.i18n?.fr).toBe("démangeaisons");
      expect(formatSig(input, "long", { locale: "th" })).toContain("คัน");
    }
  });

  it("preserves an authored Thai finding alongside a translated Coding", () => {
    const reason = { text: "ปวดศีรษะ", coding: [{ system: SNOMED, code: "25064002", display: "Headache",
      _display: tr("th-TH", "ปวดหัวจากรหัส") }] };
    for (const input of views({ asNeeded: true, asNeededFor: [reason] })) {
      const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax?.prn?.reason;
      expect(selected?.text).toBe("ปวดศีรษะ");
      expect(formatSig(input, "long", { locale: "th" })).toContain("ปวดศีรษะ");
    }
  });

  it("uses the requested regional PRN vocabulary in direct and empty suggestions", () => {
    const regional = "มีอาการพะอืดพะอม", base = "มีอาการคลื่นไส้";
    const prnReasonMap = { nausea: { text: "nausea", i18n: { "th-TH": regional, th: base } } };
    for (const [locale, label] of [["th-TH", regional], ["th", base], ["th-BE", base]]) {
      expect(suggestSig("รับประทาน 1 เม็ด เมื่อมีอาการ", { locale, limit: 1, prnReasonMap })[0]).toContain(label);
      expect(suggestSig("", { locale, limit: 3, prnReasonMap })[2]).toContain(label);
    }
  });

  it("retains a unanimous translated guard without scalar Coding displays", () => {
    const thai = "เวียนศีรษะเมื่อยืน";
    const finding = { system: SNOMED, code: "404640003", i18n: { th: thai } };
    const alternate = { system: "urn:clinic", code: "D1", i18n: { th: thai } };
    const disagreeing = { ...alternate, i18n: { th: "เวียนศีรษะเมื่อนั่ง" } };
    for (const codings of [[finding], [finding, alternate], [alternate, finding],
      [finding, disagreeing], [disagreeing, finding], [{ system: SNOMED, code: "404640003" }]]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }]
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { role: AdviceArgumentRole.Condition, text: "", codings } }] };
      for (const input of views({ extension: [buildInstructionGraphExtension(graph)!] })) {
        const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (codings.some(coding => coding === disagreeing)) {
          expect(label).not.toContain(thai);
          expect(label).not.toContain(disagreeing.i18n.th);
        } else if (codings.some(coding => coding === finding)) expect(label).toContain(thai);
        else expect(label).toContain("เวียนศีรษะ");
      }
    }
  });

  it("keeps a scalar count and its parenthesized strength", () => {
    const parsed = parseSig("Take 1 (500 mg) tablet twice daily");
    expect(parsed.fhir[0].doseAndRate).toMatchObject([{ doseQuantity: { value: 1, unit: "tab" } }]);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("500 mg")).toHaveLength(2);
  });

  it.each(["1–2", "1-2", "1 to 2"])("keeps both bounds and the tablet unit with %s before the strength", count => {
    const parsed = parseSig("Take " + count + " (500 mg) tablets twice daily");
    const lower = { value: 1, unit: "tab" }, upper = { value: 2, unit: "tab" };
    expect(parsed.fhir[0].doseAndRate).toMatchObject([{ doseRange: { low: lower, high: upper } }]);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label.split("500 mg")).toHaveLength(2);
        expect(label).toContain(locale === "en" ? "tablet" : "เม็ด");
      }
    }
  });
});

describe("hasUntranslatedText", () => {
  it.each([
    "1 tab po bid",
    "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง",
    "Take 1 tablet by mouth twice daily as needed for pain",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง เมื่อมีอาการปวด",
    "Take 1 tablet twice daily; shake well before use",
    "Apply a thin layer to the affected area twice daily",
    "หยอดตาซ้ายครั้งละ 1 หยด วันละ 4 ครั้ง"
  ])("uses existing semantics and terminology for %s", text => {
    for (const input of inputs(text))
      for (const locale of ["en", "th", "th-TH"]) expect(hasUntranslatedText(input, locale)).toBe(false);
  });

  describe("smart meal expansion", () => {
    it.each([false, true])("keeps ordinary bilingual BID localizable with expansion=%s", smartMealExpansion => {
      const parsed = {
        en: parseSig("1 tab po bid", { locale: "en", smartMealExpansion }),
        th: parseSig("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง", { locale: "th", smartMealExpansion })
      };
      const expectedAnchors = smartMealExpansion ? ["CM", "CV"] : undefined;
      const check = (input: MultilingualDosageInput) => {
        const schedule = importCanonicalCourse(input).stages[0].administrations[0].schedule;
        expect(schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(schedule?.recurrence?.anchors).toEqual(expectedAnchors);
        expect(schedule?.code?.coding?.[0]?.system).toBe(smartMealExpansion
          ? "urn:ezmedicationinput:CodeSystem:timing-shorthand"
          : "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation");
        for (const locale of ["en", "th"]) expect(hasUntranslatedText(input, locale)).toBe(false);
      };
      for (const source of Object.values(parsed))
        for (const input of [source, fresh(toFhirR5Dosages(source.fhirNext)), fresh(source.fhirNext)])
          check(input);
      expect(compareDosages(parsed.en, parsed.th)).toMatchObject({ status: "equivalent", differences: [] });
      const combined = combineMultilingualDosages(parsed);
      expect(combined.ok).toBe(true);
      if (!combined.ok) throw new Error("Expected equivalent bilingual BID instructions");
      check(combined.fhir);
      check(combined.fhirNext);
    });

    it("retains genuine authored wording beside an expanded BID schedule", () => {
      const dosage: FhirDosage = {
        ...tablet(),
        timing: {
          code: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "BID" }] },
          repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
            when: ["CM", "CV"] as EventTiming[] }
        },
        additionalInstruction: [{ text: "Use the blue bottle" }]
      };
      const translated: FhirDosage = {
        ...dosage,
        additionalInstruction: [{ text: "Use the blue bottle",
          _text: withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้า") }]
      };
      for (const input of wireInputs(dosage)) {
        expect(hasUntranslatedText(input, "th")).toBe(true);
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors)
          .toEqual(["CM", "CV"]);
      }
      for (const input of wireInputs(translated)) expect(hasUntranslatedText(input, "th")).toBe(false);
    });
  });

  it("keeps a code's incomplete authored instruction visible", () => {
    const row = { text: "Shake gently before use", coding: [{ ...shake, i18n: { th: "เขย่าก่อนใช้" } }] };
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [row] }))
      expect(hasUntranslatedText(input, "th")).toBe(true);
    row.text = "Shake before use";
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [row] }))
      expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("accepts a complete explicit translation of a coded qualifier", () => {
    const row = { text: "Shake gently before use", coding: [shake],
      _text: withPrimitiveTranslation(undefined, "th", "เขย่าเบา ๆ ก่อนใช้") };
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [row] }))
      expect(hasUntranslatedText(input, "TH_th")).toBe(false);
  });

  it("detects uncoded advice and respects its whole-text translation", () => {
    const row = { text: "Use the blue bottle" };
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [row] }))
      expect(hasUntranslatedText(input, "th")).toBe(true);
    const translated = { ...row, _text: withPrimitiveTranslation(undefined, "th-TH", "ใช้ขวดสีฟ้า") };
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [translated] }))
      expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("does not guess the language of uncoded authored text", () => {
    const row = { text: "Use the blue bottle" };
    expect(hasUntranslatedText({ ...tablet(), additionalInstruction: [row] }, "en")).toBe(true);
    const annotated = { ...row, _text: withPrimitiveLanguage(undefined, "en") };
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [annotated] })) {
      expect(hasUntranslatedText(input, "en-US")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("uses compatible locale tags without confusing sibling regional translations", () => {
    const row = { text: "Let the tablet dissolve slowly", coding: [{ system: SNOMED, code: "419443000" }],
      _text: withPrimitiveTranslation(undefined, "en-US", "Let the tablet dissolve gradually") };
    for (const input of wireInputs({ ...tablet(), additionalInstruction: [row] })) {
      expect(hasUntranslatedText(input, "en-US")).toBe(false);
      expect(hasUntranslatedText(input, "en-GB")).toBe(true);
    }
    row._text = withPrimitiveTranslation(row._text, "en", "Wait for the tablet to dissolve slowly");
    expect(hasUntranslatedText({ ...tablet(), additionalInstruction: [row] }, "en-GB")).toBe(false);
  });

  it.each(["mysterious buzzing", "Pain while resting"])("detects the complete PRN reason: %s", text => {
    const reason = { text, coding: [{ ...pain, i18n: { th: "ปวด" } }] };
    for (const input of wireInputs({ ...tablet(), asNeeded: true, asNeededFor: [reason] }))
      expect(hasUntranslatedText(input, "th")).toBe(true);
    const translated = { ...reason, _text: withPrimitiveTranslation(undefined, "th", "อาการที่ระบุขณะพัก") };
    for (const input of wireInputs({ ...tablet(), asNeeded: true, asNeededFor: [translated] }))
      expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("checks every PRN reason, not only the first coded finding", () => {
    const dosage = { ...tablet(), asNeeded: true, asNeededFor: [
      { text: "Pain", coding: [pain] }, { text: "mysterious buzzing" }
    ] };
    for (const input of wireInputs(dosage)) expect(hasUntranslatedText(input, "th")).toBe(true);
  });

  it.each(["Take 1 tablet twice daily; use the blue bottle", "Take 1 tablet prn mysterious buzzing"])(
    "retains untranslated parsed arguments or leftovers: %s", text => {
      const parsed = parseSig(text);
      const rows = fresh(toFhirR5Dosages(parsed.fhir));
      for (const input of [parsed, rows, fresh(parsed.fhirNext)])
        expect(hasUntranslatedText(input, "th")).toBe(true);
      // An independent instruction must be reported on the row that owns it.
      expect(rows.some(row => hasUntranslatedText(row, "th"))).toBe(true);
    });

  it("uses the graph's explicit source language for retained authored fragments", () => {
    const parsed = parseSig("Take 1 tablet twice daily; use the blue bottle");
    for (const input of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(hasUntranslatedText(input, "en-US")).toBe(false);
  });

  it("distinguishes independent wording from generated narrative in R5 and R6", () => {
    const r5 = { ...tablet(), text: "untranslated generated narrative" };
    const r6: FhirR6DosageInstruction = { renderedInstruction: "untranslated generated narrative",
      step: [{ component: [{ ...tablet(), text: "another generated summary" }] }] };
    // This literal R5 text was supplied without any projection agreement.
    const preview = { locale: "th", realizationMode: "normalized" } as const;
    for (const input of [r5, [r5]]) {
      const shown = formatSig(input, "long", preview);
      expect(shown).toContain(r5.text);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
    const generated = fresh(parseSig("Take 1 tablet orally twice daily").fhir);
    for (const input of [generated[0], generated]) {
      const shown = formatSig(input, "long", preview);
      expect(shown).toContain("รับประทาน");
      expect(shown).not.toContain("Take");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
    expect(formatSig(r6, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("untranslated generated narrative");
    expect(hasUntranslatedText(r6, "th")).toBe(true);
  });

  it("checks an independently authored source-only R6 instruction", () => {
    const source: FhirR6DosageInstruction = { renderedInstruction: "Use the blue bottle" };
    for (const input of [source, fromFhir(source)]) expect(hasUntranslatedText(input, "th")).toBe(true);
    source._renderedInstruction = withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้า");
    for (const input of [source, fromFhir(source)]) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    source._renderedInstruction = withPrimitiveLanguage(undefined, "en");
    expect(hasUntranslatedText(source, "en-US")).toBe(false);
    expect(hasUntranslatedText(source, "th")).toBe(true);
  });

  it("checks the selected boundary reference display without requiring identifier translations", () => {
    const reference = { reference: "Appointment/next-infusion", display: "Your next infusion appointment" };
    const source: FhirR6DosageInstruction = { step: [{ start: { contextReference: reference },
      component: [tablet()] }] };
    for (const input of [source, fresh(toFhirR5Dosages(source)), fromFhir(source)])
      expect(hasUntranslatedText(input, "th")).toBe(true);
    Object.assign(reference, { _display: withPrimitiveTranslation(undefined, "th", "นัดให้ยาครั้งถัดไปของคุณ") });
    for (const input of [source, fresh(toFhirR5Dosages(source)), fromFhir(source)])
      expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    source.step![0].start = { contextReference: { reference: "Appointment/next-infusion",
      identifier: { system: "urn:clinic:appointments", value: "next-infusion" } } };
    expect(hasUntranslatedText(source, "th")).toBe(false);
  });

  it("reads a boundary description translation from its retained text companion", () => {
    const boundary = { text: "At your next appointment" };
    const source: FhirR6DosageInstruction = { step: [{ start: boundary, component: [tablet()] }] };
    for (const input of [source, fresh(toFhirR5Dosages(source)), fromFhir(source)])
      expect(hasUntranslatedText(input, "th")).toBe(true);
    Object.assign(boundary, { _text: withPrimitiveTranslation(undefined, "th", "เมื่อถึงนัดครั้งถัดไปของคุณ") });
    for (const input of [source, fresh(toFhirR5Dosages(source)), fromFhir(source)])
      expect(hasUntranslatedText(input, "th-TH")).toBe(false);
  });

  it("checks fallback conditional wording and honors its source or covering patient translation", () => {
    const text = "Take 1 tablet if your clinician tells you to restart";
    const graph = buildInstructionGraphExtension({ sourceText: text, sourceLocale: "en",
      actions: parseInstructionActions("Take 1 tablet"), relations: [{
        kind: AdviceRelation.If, toActionIndex: 0, text: "if your clinician tells you to restart"
      }] })!;
    const source: FhirDosage = { ...tablet(), extension: [graph] };
    for (const input of wireInputs(source)) {
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(hasUntranslatedText(input, "en-US")).toBe(false);
    }
    source.patientInstruction = text;
    source._patientInstruction = withPrimitiveTranslation(undefined, "th", "รับประทาน 1 เม็ดเมื่อแพทย์สั่งให้เริ่มยาใหม่");
    for (const input of wireInputs(source)) expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("checks the activity label retained by a structured timing extension", () => {
    const activity = { text: "your weekly balance class" };
    const source: FhirDosage = { ...tablet(), timing: { repeat: {
      ...tablet().timing!.repeat, extension: [{ url: TIMING_ACTIVITY_WINDOW_EXTENSION_URL,
        extension: [{ url: "relation", valueCode: "before" },
          { url: "activity", valueCodeableConcept: activity }] }]
    } } };
    for (const input of wireInputs(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
    Object.assign(activity, { _text: withPrimitiveTranslation(undefined, "th", "ชั้นฝึกการทรงตัวประจำสัปดาห์ของคุณ") });
    for (const input of wireInputs(source)) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
  });

  it.each([true, false])("checks a selected local timing display with code=%s", coded => {
    const coding = { ...(coded ? { system: "urn:clinic:timing", code: "post-dialysis" } : {}),
      display: "After dialysis" };
    const source: FhirDosage = { ...tablet(), timing: { code: { coding: [coding] } } };
    for (const input of wireInputs(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
    Object.assign(coding, { _display: withPrimitiveTranslation(undefined, "th", "หลังฟอกไต") });
    for (const input of wireInputs(source)) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    source.timing!.code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      code: "BID", display: "Twice daily" }] };
    for (const input of wireInputs(source)) expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("checks genuine patient instructions and their primitive translations", () => {
    const dosage = { ...tablet(), patientInstruction: "Use the blue cup" };
    for (const input of wireInputs(dosage)) expect(hasUntranslatedText(input, "th")).toBe(true);
    const translated = { ...dosage,
      _patientInstruction: withPrimitiveTranslation(undefined, "th", "ใช้แก้วสีฟ้า") };
    for (const input of wireInputs(translated)) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
  });

  it.each(["route", "method", "site"] as const)("preserves a qualified %s despite its code", field => {
    const concept = field === "route" ? { text: "by mouth using the blue cup", coding: [{ system: SNOMED, code: "26643006" }] } :
      field === "method" ? { text: "Apply using the blue applicator", coding: [{ system: SNOMED, code: "738991002" }] } :
      { text: "left arm at the blue mark", coding: [{ system: SNOMED, code: "368208006" }] };
    for (const input of wireInputs({ ...tablet(), [field]: concept }))
      expect(hasUntranslatedText(input, "th")).toBe(true);
    const translated = { ...concept, _text: withPrimitiveTranslation(undefined, "th", "คำแนะนำพร้อมรายละเอียดที่ระบุ") };
    for (const input of wireInputs({ ...tablet(), [field]: translated }))
      expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("checks later administrations in an R5 array or R6 step", () => {
    const rows = [tablet(), { ...tablet(), patientInstruction: "Use the blue cup" }];
    expect(hasUntranslatedText(rows, "th")).toBe(true);
    expect(hasUntranslatedText({ step: [{ component: rows }] }, "th")).toBe(true);
  });

  it("accepts paired translations produced by combineMultilingualDosages", () => {
    const combined = combineMultilingualDosages({
      en: { ...tablet(), patientInstruction: "Use the blue cup" },
      th: { ...tablet(), patientInstruction: "ใช้แก้วสีฟ้า" }
    }, { pairedText: ["stages[0].administrations[0].patientInstruction"] });
    expect(combined.ok).toBe(true);
    if (!combined.ok) throw new Error("Expected paired text");
    for (const input of [combined.fhir, combined.fhirNext])
      for (const locale of ["en", "th"]) expect(hasUntranslatedText(input, locale)).toBe(false);
  });

  it("detects an untranslated measurement name without rejecting registered abbreviations", () => {
    for (const input of inputs("Call your doctor if temperature is over 38 C or rash or itching persists")) {
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(hasUntranslatedText(input, "en")).toBe(false);
    }
    for (const input of inputs("Take 1 tablet by mouth daily, hold if SBP is below 100"))
      expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it.each(["course", "step", "component"] as const)("checks the %s safety action and its translation", owner => {
    const policy = { ifExceeded: "Contact the clinic" };
    const source: FhirR6DosageInstruction = { step: [{ component: [tablet()] }] };
    if (owner === "course") source.safety = policy;
    if (owner === "step") source.step![0].safety = policy;
    if (owner === "component") source.step![0].component[0].safety = policy;
    for (const input of [source, toFhirR5Dosages(source)]) expect(hasUntranslatedText(input, "th")).toBe(true);
    Object.assign(policy, { _ifExceeded: withPrimitiveTranslation(undefined, "th", "ติดต่อคลินิก") });
    for (const input of [source, toFhirR5Dosages(source)]) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
  });

  it("retains authored limit text and accepts its explicit translation", () => {
    const limit = { scope: "dosage" as const, valueInteger: 4, text: "Count the extra blue tablets too" };
    const source: FhirR6DosageInstruction = { safety: { doseLimit: [limit] }, step: [{ component: [tablet()] }] };
    expect(hasUntranslatedText(source, "th")).toBe(true);
    Object.assign(limit, { _text: withPrimitiveTranslation(undefined, "th", "นับเม็ดสีฟ้าเพิ่มเติมด้วย") });
    expect(hasUntranslatedText(source, "th")).toBe(false);
  });

  it("honors a supplied expression-description translation", () => {
    const expression = { language: "text/fhirpath", expression: "dose.value",
      description: "Use the selected blue cup" };
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseExpression: expression }]
    }] }] };
    expect(hasUntranslatedText(source, "th")).toBe(true);
    Object.assign(expression, { _description: withPrimitiveTranslation(undefined, "th", "ใช้แก้วสีฟ้าที่เลือกไว้") });
    expect(hasUntranslatedText(source, "th")).toBe(false);
  });

  it("checks the material identity alongside an already selected measured amount", () => {
    const parsed = parseSig("Take 1 tablet");
    const member = parsed.meta.canonical.course!.stages[0].administrations[0];
    const argument = { role: "material", text: "200 mL custom liquid", normalized: "custom liquid",
      quantity: { value: 200, unit: "mL" } };
    member.syntax!.instructionGraph = {
      actions: [{ force: "instruction", predicate: { lemma: "mix", semanticClass: "prepare" },
        args: [argument], sourceText: "Mix 200 mL custom liquid", span: { start: 0, end: 24 }, sequenceIndex: 0 }],
      sourceText: "Mix 200 mL custom liquid"
    } as NonNullable<typeof member.syntax>["instructionGraph"];
    expect(hasUntranslatedText(parsed, "th")).toBe(true);
    Object.assign(argument, { i18n: { th: "ของเหลวที่กำหนด" } });
    expect(hasUntranslatedText(parsed, "th")).toBe(false);
    // A translated material name does not translate its independent unit.
    argument.quantity.unit = "blue measuring scoop";
    expect(hasUntranslatedText(parsed, "th")).toBe(true);
    Object.assign(argument.quantity, { fieldMetadata: { unit: {
      _valueString: withPrimitiveTranslation(undefined, "th", "ช้อนตวงสีฟ้า")
    } } });
    expect(hasUntranslatedText(parsed, "th")).toBe(false);
  });

  describe("authored quantity unit labels", () => {
    const quantitySource = (amount: FhirR6DoseAndRate): FhirR6DosageInstruction => ({
      step: [{ component: [{ route: { coding: [{ system: SNOMED, code: "26643006" }] },
        timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
        doseAndRate: [amount] }] }]
    });
    const unitViews = (source: FhirR6DosageInstruction): MultilingualDosageInput[] =>
      [source, fresh(toFhirR5Dosages(source)), fromFhir(source)];
    const slots: Array<[string, (q: FhirR6SimpleQuantity) => FhirR6DoseAndRate]> = [
      ["doseQuantity", q => ({ doseQuantity: q })],
      ["doseRange.low", q => ({ doseRange: { low: q, high: { value: 2, unit: "tab" } } })],
      ["doseRange.high", q => ({ doseRange: { low: { value: 1, unit: "tab" }, high: q } })],
      ["rateQuantity", q => ({ rateQuantity: q })],
      ["rateRange.low", q => ({ rateRange: { low: q, high: { value: 2, unit: "mL/h" } } })],
      ["rateRange.high", q => ({ rateRange: { low: { value: 1, unit: "mL/h" }, high: q } })],
      ["rateRatio.numerator", q => ({ rateRatio: { numerator: q, denominator: { value: 1, unit: "h" } } })],
      ["rateRatio.denominator", q => ({ rateRatio: { numerator: { value: 1, unit: "mg" }, denominator: q } })]
    ];
    it.each(slots)("detects an authored label in %s without rewriting it", (_slot, amount) => {
      const source = quantitySource(amount({ value: 1, unit: "blue measuring scoop" }));
      for (const input of unitViews(source)) {
        const before = JSON.stringify(input);
        expect(hasUntranslatedText(input, "th")).toBe(true);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

    it.each(["tab", "tablet", "mg", "mL", "mcg/kg/min", "scoop", "pump", "FTU"])(
      "preserves registered units and shared metric notation: %s", unit => {
        const source = quantitySource({ doseQuantity: { value: 1, unit } });
        for (const input of unitViews(source)) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
      });

    it.each(["% BSA", "tsp"])("keeps lexical meaning beyond the physical code: %s", unit => {
      const source = quantitySource({ doseQuantity: { value: 1, unit } });
      for (const input of unitViews(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
      source.step![0].component![0].doseAndRate![0].doseQuantity!._unit =
        withPrimitiveTranslation(undefined, "th", unit === "% BSA" ? "ร้อยละของพื้นที่ผิวกาย" : "ช้อนชา");
      for (const input of unitViews(source)) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    });

    it("shares the existing Thai unit labels with dose wording", () => {
      const source = quantitySource({ doseQuantity: { value: 1, unit: "scoop" } });
      for (const locale of ["th", "th-TH"]) {
        expect(hasUntranslatedText(source, locale)).toBe(false);
        expect(formatSig(source, "long", { locale })).toContain("ช้อนตวง");
      }
      const authored = quantitySource({ doseQuantity: { value: 1, unit: "blue measuring scoop" } });
      expect(formatSig(authored, "long", { locale: "th" })).toContain("blue measuring scoop");
      expect(hasUntranslatedText(authored, "th")).toBe(true);
    });

    it("honors an explicit unit translation through native and fresh wire inputs", () => {
      const quantity = { value: 1, unit: "blue measuring scoop",
        _unit: withPrimitiveTranslation(undefined, "th", "ช้อนตวงสีฟ้า") };
      for (const [slot, amount] of slots)
        for (const input of unitViews(quantitySource(amount(quantity)))) {
          const saved = JSON.stringify(input);
          expect(hasUntranslatedText(input, "th-TH")).toBe(false);
          if (slot.startsWith("rate")) expect(formatSig(importCanonicalCourse(input), "long", { locale: "th-TH", realizationMode: "normalized" }))
            .toContain("ช้อนตวงสีฟ้า");
          expect(JSON.stringify(input)).toBe(saved);
        }
    });

    it("respects the authored unit's explicit language", () => {
      const source = quantitySource({ doseQuantity: { value: 1, unit: "blue measuring scoop",
        _unit: withPrimitiveLanguage(undefined, "en") } });
      for (const input of unitViews(source)) {
        expect(hasUntranslatedText(input, "en-US")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      }
    });

    it("does not let a recognized unit code hide an authored qualifier", () => {
      const source = quantitySource({ doseQuantity: { value: 1, unit: "blue measuring scoop",
        system: "http://unitsofmeasure.org", code: "mL" } });
      for (const input of unitViews(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
    });
  });

  it("reuses the parsed canonical course without touching the projected dosage or source", () => {
    const parsed = parseSig("1 tab po bid");
    Object.defineProperty(parsed, "fhirNext", { get() { throw new Error("unnecessary projection"); } });
    Object.defineProperty(parsed, "input", { get() { throw new Error("source reparsing"); } });
    expect(hasUntranslatedText(parsed, "th")).toBe(false);
  });

  it("does not change caller-owned parsed or wire objects", () => {
    for (const input of [...inputs("1 tab po prn pain"), ...wireInputs({
      ...tablet(), additionalInstruction: [{ text: "Shake gently before use", coding: [shake] }]
    })]) {
      const before = JSON.stringify(input);
      hasUntranslatedText(input, "en");
      hasUntranslatedText(input, "th");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  describe("measurement and batch source wording", () => {
    function measurement(name: string, unit?: string, i18n?: Record<string, string>,
      sourceLocale?: string): FhirDosage {
      const text = name + " > 38" + (unit ? " " + unit : "");
      return { ...tablet(), extension: [buildInstructionGraphExtension({
        sourceText: "Take 1 tablet if " + text, sourceLocale,
        actions: parseInstructionActions("Take 1 tablet"), relations: [{
          kind: AdviceRelation.If, toActionIndex: 0, text,
          condition: { role: AdviceArgumentRole.Condition, text, normalized: text, i18n,
            measurement: { kind: "measurement", name, operation: "gt", value: 38, unit, text } }
        }]
      })!] };
    }

    it("detects retained Thai measurement wording in native and fresh wire English output", () => {
      const parsed = parseSig("รับประทาน 5 มล. ทุก 6 ชั่วโมง ถ้าไข้สูงกว่า 38 องศา ต่ออีก 2 วัน", { locale: "th" });
      expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain("องศา");
      for (const [label, input] of [
        ["native", parsed], ["R5", fresh(toFhirR5Dosages(parsed.fhir))], ["R6", fresh(parsed.fhirNext)]
      ] as const) {
        expect(hasUntranslatedText(input, "en-US"), label).toBe(true);
        // This clinical predicate has no retained graph source locale, including
        // in the native result. A Thai parse option is not a wire language claim.
        const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(administrations.some(a => a.syntax?.instructionGraph?.sourceLocale), label).toBe(false);
        expect(hasUntranslatedText(input, "th-TH"), label).toBe(true);
      }
    });

    it.each([
      ["pulse", undefined, false],
      ["ชีพจร", undefined, false],
      ["sbp", undefined, false],
      ["ชีพจร", "องศา", true],
      ["ชีพจร", "มล.", true],
      ["ชีพจร", "mL", false],
      ["ชื่อเฉพาะ", undefined, true],
      ["pulse", "custom scale", true],
      ["sbp", "mmHg while standing", true]
    ] as const)("checks measurement name=%s and retained unit=%s", (name, unit, expected) => {
      const source = measurement(name, unit);
      for (const input of wireInputs(source))
        expect(hasUntranslatedText(input, "en")).toBe(expected);
    });

    it("keeps the existing neutral mmHg measurement symbol covered in either locale", () => {
      const source = measurement("sbp", "mmHg");
      for (const input of wireInputs(source)) {
        for (const locale of ["en", "th"]) {
          expect(formatSig(input, "long", { locale })).toContain("mmHg");
          expect(hasUntranslatedText(input, locale), locale).toBe(false);
        }
      }
    });

    it("honors a supplied translation of the complete graph measurement", () => {
      const source = measurement("ชื่อเฉพาะ", "หน่วยเฉพาะ",
        { en: "your clinic measurement exceeds the prescribed threshold" });
      for (const input of wireInputs(source))
        expect(hasUntranslatedText(input, "en")).toBe(false);
    });

    it("realizes and reprojects a legacy measurement translation after dropping raw wire metadata", () => {
      const body = "SBP > 38 mmHg";
      const source = { ...tablet(), extension: [buildInstructionGraphExtension({
        sourceText: "", actions: parseInstructionActions("Contact the clinic"), relations: [{
          kind: AdviceRelation.If, toActionIndex: 0,
          condition: { role: AdviceArgumentRole.Condition, text: body,
            measurement: { kind: "measurement", name: "sbp", operation: "gt", value: 38, unit: "mmHg", text: body } }
        }]
      })!] };
      const relation = source.extension![0].extension!.find(field => field.url === "graphRelation")!;
      const leaf = relation.extension!.find(field => field.url === "condition")!;
      const observed = leaf.extension!.find(field => field.url === "measurement")!;
      const text = observed.extension!.find(field => field.url === "text")!;
      const label = "Clinic pressure > 38 mmHg";
      text._valueString = withPrimitiveTranslation(undefined, "en", label);
      const course = importCanonicalCourse(source);
      const condition = course.stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      if ("operator" in condition) throw new Error("Expected one measured predicate");
      expect(condition.measurementLabels).toEqual({ en: label });
      const before = fresh(course);
      expect(projectCanonicalCourse(course).fhir[0].extension).toContainEqual(source.extension![0]);
      expect(course).toEqual(before);
      condition.sourceExtensions = undefined;
      const projected = projectCanonicalCourse(course);
      for (const input of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(realizeInstructionGraph(graph, "en-US")).toContain(label);
        expect(hasUntranslatedText(input, "en-US")).toBe(false);
      }
    });

    it("keeps same-source measurement wording covered without guessing unknown source language", () => {
      for (const input of wireInputs(measurement("ชื่อเฉพาะ", "หน่วยเฉพาะ", undefined, "th"))) {
        expect(hasUntranslatedText(input, "th-TH")).toBe(false);
        expect(hasUntranslatedText(input, "en")).toBe(true);
      }
    });

    it("uses the known source locale for actual native batch leftovers", () => {
      const parsed = parseSig("1 teaspoon po q6h", { locale: "en", allowHouseholdVolumeUnits: false });
      expect(parsed.meta.leftoverText).toContain("teaspoon");
      expect(hasUntranslatedText(parsed, "en-US")).toBe(false);
      expect(hasUntranslatedText(parsed, "th")).toBe(true);
    });

    it.each([
      { locales: ["en", "en-US"], expected: false },
      { locales: ["th"], expected: true },
      { locales: [undefined], expected: true },
      { locales: ["en", undefined], expected: true },
      { locales: [] as Array<string | undefined>, expected: true }
    ])("keeps batch leftover source ownership conservative for $locales", ({ locales, expected }) => {
      const dosages = locales.map(sourceLocale => ({ ...tablet(), extension: [
        buildInstructionGraphExtension({ sourceText: "Take 1 tablet", sourceLocale,
          actions: parseInstructionActions("Take 1 tablet") })!
      ] }));
      const source: ParseBatchResult = {
        input: "use the blue bottle", count: dosages.length, items: [], fhir: dosages,
        fhirNext: { step: [{ component: dosages }] }, shortText: "", longText: "", warnings: [],
        meta: { consumedTokens: [], leftoverText: "use the blue bottle", normalized: {},
          canonical: { clauses: [], course: importCanonicalCourse(dosages) }, segments: [] }
      };
      expect(hasUntranslatedText(source, "en-US")).toBe(expected);
    });
  });

  describe("FULL6203855486 selected wording owners", () => {
    const nativeAndWire = (source: FhirDosage) =>
      [...wireInputs(source), importCanonicalCourse(fresh(source))];
    const referenceViews = (source: FhirR6DosageInstruction): MultilingualDosageInput[] =>
      [fresh(source), fresh(toFhirR5Dosages(source)), importCanonicalCourse(fresh(source))];

    it.each(["en", "th"])("preserves the public measurement-name string fallback in %s", locale => {
      const name: string = resolveSigLocalization(locale)!.course!.measurementName("temperature");
      expect(name.trim()).toBe("temperature");
    });

    it.each([
      ["milligrams/kilogram", true], ["mg/kilogram", true], ["mg/kg", false]
    ] as const)("audits the retained dimensional label %s", (unit, expected) => {
      const source: FhirDosage = { ...tablet(), doseAndRate: [{
        doseQuantity: { value: 1, unit, system: "http://unitsofmeasure.org", code: "mg/kg" }
      }] };
      for (const input of nativeAndWire(source)) {
        expect(formatSig(input, "long", { locale: "th" })).toContain(unit);
        expect(hasUntranslatedText(input, "th")).toBe(expected);
      }
      source.doseAndRate![0].doseQuantity!._unit = withPrimitiveLanguage(undefined, "en");
      for (const input of nativeAndWire(source)) expect(hasUntranslatedText(input, "en")).toBe(false);
    });

    it.each([
      ["200 mL custom liquid", true], ["200 mL", false]
    ] as const)("checks a measured Material without normalized: %s", (text, expected) => {
      const sourceText = "Mix with " + text;
      const frame = parseInstructionActions("Mix 1 tablet")[0];
      expect(frame).toBeDefined();
      frame.args = [{ role: AdviceArgumentRole.Material, text, quantity: { value: 200, unit: "mL" } }];
      frame.sourceText = sourceText;
      frame.span = { start: 0, end: sourceText.length };
      const graph = { sourceText, actions: [frame] };
      const course = fresh(parseSig("1 tab").meta.canonical.course!);
      course.stages[0].administrations[0].syntax!.instructionGraph = graph;
      expect(hasUntranslatedText(course, "th")).toBe(expected);
      for (const input of wireInputs({ ...tablet(), extension: [buildInstructionGraphExtension(graph)!] }))
        expect(hasUntranslatedText(input, "th")).toBe(expected);
      frame.args[0].i18n = { th: "ของเหลวเฉพาะ 200 มล." };
      expect(hasUntranslatedText(course, "th")).toBe(false);
    });

    it.each(["route", "method", "site"] as const)("uses source locale for the selected %s wording", field => {
      const text = field === "route" ? "by mouth using the blue cup" :
        field === "method" ? "Take using the blue cup" : "left arm at the blue mark";
      const concept = { text };
      const source: FhirDosage = { ...tablet(), [field]: concept, extension: [
        buildInstructionGraphExtension({ sourceText: "Take 1 tablet " + text, sourceLocale: "en",
          actions: parseInstructionActions("Take 1 tablet") })!
      ] };
      for (const input of nativeAndWire(source)) {
        expect(hasUntranslatedText(input, "en-US")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      }
      Object.assign(concept, { _text: withPrimitiveLanguage(undefined, "th") });
      for (const input of nativeAndWire(source)) {
        expect(hasUntranslatedText(input, "en")).toBe(true);
        expect(hasUntranslatedText(input, "th")).toBe(false);
      }
    });

    it("checks the selected site reference display and its primitive translation", () => {
      const reference = { reference: "BodyStructure/forearm", display: "Left forearm at the blue mark" };
      const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), site: { reference } }] }] };
      for (const input of referenceViews(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
      Object.assign(reference, { _display: withPrimitiveTranslation(undefined, "th", "ท่อนแขนซ้ายตรงจุดสีฟ้า") });
      for (const input of referenceViews(source)) expect(hasUntranslatedText(input, "th-TH")).toBe(false);
      source.step![0].component![0].site = { reference: { reference: "BodyStructure/forearm" } };
      for (const input of referenceViews(source)) expect(hasUntranslatedText(input, "th")).toBe(false);
    });

    it.each([
      { coding: [{ system: SNOMED, code: "368208006", display: "Left upper arm structure" }] },
      { coding: [{ display: "Selected clinic site label",
        _display: withPrimitiveTranslation(undefined, "th", "ตำแหน่งที่คลินิกเลือก") }] }
    ])("does not audit an unused site reference when the selected concept supplies wording %#", concept => {
      const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), site: {
        concept, reference: { reference: "BodyStructure/forearm", display: "Unused clinic site label" }
      } }] }] };
      for (const input of referenceViews(source)) expect(hasUntranslatedText(input, "th")).toBe(false);
    });

    it.each(["ordered", "calculated"])("recognizes the formatter's standard %s amount role", code => {
      const source: FhirDosage = { ...tablet(), doseAndRate: [{
        type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code,
          display: code[0].toUpperCase() + code.slice(1) }] },
        doseQuantity: { value: 1, unit: "tab" }
      }] };
      for (const input of nativeAndWire(source))
        for (const locale of ["en", "th"]) expect(hasUntranslatedText(input, locale)).toBe(false);
      source.doseAndRate![0].type!.text = "Dose selected for the loading phase";
      for (const input of nativeAndWire(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
      source.doseAndRate![0].type!._text = withPrimitiveTranslation(undefined, "th", "ขนาดยาที่เลือกสำหรับระยะเริ่มต้น");
      for (const input of nativeAndWire(source)) expect(hasUntranslatedText(input, "th")).toBe(false);
    });

    it("keeps a custom role code subject to wording coverage", () => {
      const source: FhirDosage = { ...tablet(), doseAndRate: [{
        type: { coding: [{ system: "urn:clinic:amount-role", code: "ordered", display: "Ordered" }] },
        doseQuantity: { value: 1, unit: "tab" }
      }] };
      for (const input of nativeAndWire(source)) expect(hasUntranslatedText(input, "th")).toBe(true);
    });
  });
});

describe("located PRN wording", () => {
  const variants = [
    ["left eye pain", "ปวดตาซ้าย", "22253000:363698007=1290031003", "left eye", "ตาซ้าย"],
    ["right eye pain", "ปวดตาขวา", "22253000:363698007=1290032005", "right eye", "ตาขวา"],
    ["pain in both eyes", "ปวดตาทั้งสองข้าง", "22253000:363698007=40638003", "both eyes", "ตาทั้งสองข้าง"],
    ["eye pain", "ปวดตา", "41652007", "eye", "ปวดตา"]
  ] as const;
  const parseReason = (text: string, locale: string) => parseSig("1 tab po pc prn " + text,
    { locale, smartMealExpansion: true, enableMealDashSyntax: true });

  it.each(variants)("retains the same bilingual finding for %s / %s", (english, thai, code, enSite, thSite) => {
    const a = parseReason(english, "en-US"), b = parseReason(thai, "th-TH");
    for (const parsed of [a, b]) {
      expect(parsed.count).toBe(1);
      for (const input of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const course = importCanonicalCourse("items" in input ? input.fhirNext : input);
        const reason = course.stages[0].administrations[0].syntax?.prn?.reason;
        expect(reason?.coding?.code).toBe(code);
        const direct = importCanonicalCourse(input);
        expect(direct.stages[0].administrations[0].syntax?.prn?.reason?.coding?.code).toBe(code);
        expect(hasUntranslatedText(input, "en-US")).toBe(false);
        expect(hasUntranslatedText(input, "th-TH")).toBe(false);
      }
      expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(enSite);
      expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain(thSite);
    }
    for (const [left, right] of [[a, b], [fresh(a.fhir), fresh(b.fhir)], [fresh(a.fhirNext), fresh(b.fhirNext)]]) {
      const combined = combineMultilingualDosages({ "en-US": left, "th-TH": right });
      expect(combined.ok).toBe(true);
      if (combined.ok) {
        expect(hasUntranslatedText(combined.fhir, "en-US")).toBe(false);
        expect(hasUntranslatedText(combined.fhir, "th-TH")).toBe(false);
      }
    }
  });

  it.each([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]])(
    "keeps finding variants %i and %i clinically distinct", (left, right) => {
      const a = parseReason(variants[left][0], "en-US"), b = parseReason(variants[right][1], "th-TH");
      const combined = combineMultilingualDosages({ "en-US": a, "th-TH": b });
      expect(combined.ok).toBe(false);
      if (!combined.ok) expect(combined.conflicts.some(conflict => conflict.reason === "different-meaning")).toBe(true);
    });

  it.each([
    ["severe left eye pain", "22253000:363698007=1290031003"],
    ["right eye pain", "22253000:363698007=1290031003"],
    ["left eye pain", "41652007"]
  ])("retains uncovered or inconsistent wording %s", (text, code) => {
    const dosage = { ...tablet(), asNeeded: true,
      asNeededFor: [{ text, coding: [{ system: SNOMED, code }] }] };
    for (const input of wireInputs(dosage))
      for (const locale of ["en-US", "th-TH"]) expect(hasUntranslatedText(input, locale)).toBe(true);
  });
});


describe("selected rendering and translation obligations", () => {
  it("preserves a caller's complete qualified Coding and reason translations", () => {
    const definition = { text: "localized itching", i18n: { en: "localized itching", th: "อาการคันเฉพาะที่" },
      coding: { system: SNOMED, code: "418363000:363698007=66480008", display: "Itching of left forearm",
        i18n: { en: "Itching of left forearm", th: "คันบริเวณปลายแขนซ้าย" } } };
    const saved = JSON.stringify(definition);
    const parsed = parseSig("Apply 1 g daily prn localized itching", { locale: "en",
      prnReasonMap: { "localized itching": definition } });
    const prn = parsed.items[0].meta.canonical?.clauses[0].prn;
    expect(prn?.reason?.coding?.i18n).toEqual(definition.coding.i18n);
    expect(prn?.reasons?.[0].i18n).toEqual(definition.i18n);
    expect(JSON.stringify(definition)).toBe(saved);
    for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("อาการคันเฉพาะที่");
    }
  });

  it("keeps inherited reason-text translations off the site-qualified Coding", () => {
    const parsed = parseSig("Apply 1 g to left forearm daily prn itching");
    const saved = JSON.stringify(parsed);
    const prn = parsed.items[0].meta.canonical?.clauses[0].prn;
    expect(prn?.reason?.coding?.code).toBe("418363000:363698007=66480008");
    expect(prn?.reason?.coding?.i18n).toBeUndefined();
    expect(prn?.reasons?.[0].coding?.i18n).toBeUndefined();
    expect(prn?.reasons?.[0].i18n?.th).toBe("คัน");
    for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("left forearm");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ปลายแขนซ้าย");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([false, true])("audits the rendered site coding regardless of order: %s", reverse => {
    const codings = [
      { system: "urn:clinic:site", code: "local-eye", display: "Clinic target label" },
      { system: SNOMED, code: "1290031003", display: "Structure of left eye" }
    ];
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      site: { coding: reverse ? codings.slice().reverse() : codings } };
    const native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
    for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const saved = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain("ตาซ้าย");
      expect(text).not.toContain("Clinic target label");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    ["Infuse 25 mL/h IV", "Infuse 25 mL/h IV"],
    ["Infuse 25 mL/h IV for 2 hours", ""],
    ["Infuse 20 mg in 500 mL normal saline over 4 hours", "normal saline"],
    ["Infuse 20 mg in 500 mL over 4 hours", ""]
  ])("audits retained infusion wording for %s", (source, retained) => {
    const parsed = parseSig(source);
    const course = parsed.meta.canonical.course!;
    const wire = projectCanonicalCourse(course);
    for (const input of [course, fresh(parsed.fhir), fresh(parsed.fhirNext), fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (retained) expect(text).toContain(retained);
      else expect(text).not.toContain("Infuse");
      expect(hasUntranslatedText(input, "th")).toBe(Boolean(retained));
    }
  });

  it("recognizes a supplied translation of retained rate-only directions", () => {
    const rate = fresh(parseSig("Infuse 5 mcg/kg/min IV").fhirNext);
    const text = "ให้ยาทางหลอดเลือดดำ 5 ไมโครกรัมต่อกิโลกรัมต่อนาที";
    const component = rate.step![0].component![0];
    component._text = withPrimitiveTranslation(component._text, "th", text);
    const native = importCanonicalCourse(rate), wire = projectCanonicalCourse(native);
    for (const input of [rate, native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("checks an independent infusion restriction beside a complete rate and duration", () => {
    const english = "Infuse only through the existing line";
    const thai = "ให้ยาผ่านสายเดิมเท่านั้น";
    for (const translated of [false, true]) {
      const supplied: FhirR6DosageInstruction = { step: [{ component: [{
        text: english,
        _text: translated ? withPrimitiveTranslation(undefined, "th", thai) : undefined,
        doseAndRate: [{ rateQuantity: { value: 30, unit: "mL/h" } }],
        timing: { repeat: { duration: 2, durationUnit: FhirPeriodUnit.Hour } }
      }] }] };
      const native = importCanonicalCourse(supplied), wire = projectCanonicalCourse(native);
      for (const input of [supplied, native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text).toContain(translated ? thai : english);
        expect(hasUntranslatedText(input, "th"), text).toBe(!translated);
      }
    }
  });

  it.each([
    { unit: "มล.", en: true, th: false },
    { unit: "mL", en: false, th: false },
    { unit: "มิลลิลิตร", en: true, th: false },
    { unit: "millilitres", en: false, th: true },
    { unit: "custom vial", en: true, th: true }
  ])("audits the verbatim carrier-volume unit $unit", ({ unit, en, th }) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mg" } }],
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-infusion-carrier-volume",
        valueQuantity: { value: 100, unit, system: "http://unitsofmeasure.org", code: "mL" } }] };
    const native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
    for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].carrierVolume)
        .toMatchObject({ value: 100, unit, code: "mL" });
      for (const [locale, expected] of [["en", en], ["th", th]] as const) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("100 " + unit);
        expect(hasUntranslatedText(input, locale), locale).toBe(expected);
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains an authored threshold when the registered adapter omits measurement realization", () => {
    const locale = "qmf", original = getInstructionActionLocaleAdapter("en");
    const text = "sbp > 140 mmHg";
    const graph = { sourceText: "Contact clinic if " + text, sourceLocale: "en",
      actions: parseInstructionActions("Contact clinic"), relations: [{
        kind: AdviceRelation.If, toActionIndex: 0,
        condition: { role: AdviceArgumentRole.Condition, text, normalized: text,
          measurement: { kind: "measurement" as const, name: "sbp", operation: "gt" as const,
            value: 140, unit: "mmHg", text } }
      }] };
    registerInstructionActionLocaleAdapter({ ...original, locale, renderConditionMeasurement: undefined });
    try {
      expect(realizeInstructionGraph(graph, locale)).toBe("Contact clinic if SBP > 140 mmHg");
      expect(graph.relations[0].condition.measurement.text).toBe(text);
      const row: FhirDosage = { ...tablet(), extension: [buildInstructionGraphExtension(graph)!] };
      const native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
      for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
        const saved = JSON.stringify(input);
        const savedGraph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(savedGraph.relations).toMatchObject([{
          kind: AdviceRelation.If, toActionIndex: 0,
          condition: { measurement: { name: "sbp", operation: "gt", value: 140, unit: "mmHg", text } }
        }]);
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally twice daily. Contact clinic if SBP > 140 mmHg.");
        for (const standard of ["en", "th"]) {
          const formatted = formatSig(input, "long", { locale: standard, realizationMode: "normalized" });
          expect(formatted).toContain("SBP > 140 mmHg");
          expect(formatted.match(/140/gu)).toHaveLength(1);
          expect(hasUntranslatedText(input, standard)).toBe(false);
        }
        expect(JSON.stringify(input)).toBe(saved);
      }
    } finally { registerInstructionActionLocaleAdapter({ ...original, locale }); }
  });
});


it("keeps explicit Coding primitive translations ahead of reason fallback", () => {
  const display = withPrimitiveTranslation(undefined, "th", "คันบริเวณปลายแขนซ้าย");
  const definition = { text: "localized itching",
    i18n: { en: "localized itching", th: "อาการคันเฉพาะที่" },
    coding: { system: SNOMED, code: "418363000:363698007=66480008",
      display: "localized itching", _display: display } };
  const saved = JSON.stringify(definition);
  const parsed = parseSig("Apply 1 g daily prn localized itching", { locale: "en",
    prnReasonMap: { "localized itching": definition } });
  const sourceReason = parsed.items[0].meta.canonical?.clauses[0].prn?.reason;
  expect(sourceReason?.coding?._display).toEqual(display);
  expect(sourceReason?.coding?.i18n?.th).toBe("คันบริเวณปลายแขนซ้าย");
  expect(parsed.items[0].meta.canonical?.clauses[0].prn?.reasons?.[0].i18n?.th).toBe("อาการคันเฉพาะที่");
  for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    const projected = projectCanonicalCourse(course).fhir[0].asNeededFor?.[0];
    expect(getPrimitiveTranslation(projected?.coding?.[0]._display, "th")).toBe("คันบริเวณปลายแขนซ้าย");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("อาการคันเฉพาะที่");
    expect(course.stages[0].administrations[0].amounts?.[0].quantity)
      .toMatchObject({ value: 1, unit: "g" });
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(definition)).toBe(saved);
});


describe("authored headers and safety wording coverage", () => {
  it("audits an independently authored course instruction without stages", () => {
    const course = { kind: "course" as const, instruction: "Use the blue bottle", stages: [] };
    const before = JSON.stringify(course);
    expect(formatSig(course, "long", { locale: "th", realizationMode: "normalized" })).toContain("Use the blue bottle");
    expect(hasUntranslatedText(course, "th")).toBe(true);
    expect(JSON.stringify(course)).toBe(before);
  });

  it.each([false, true])("audits an independent header beside timing-only components: translated=%s", translated => {
    const source: FhirR6DosageInstruction = {
      renderedInstruction: "Use the blue bottle",
      ...(translated ? { _renderedInstruction: withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้า") } : {}),
      step: [{ component: [{ timing: { repeat: { timeOfDay: ["08:00:00"] } } }] }]
    };
    for (const input of [source, importCanonicalCourse(source), fresh(toFhirR5Dosages(source))]) {
      const before = JSON.stringify(input);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(translated ? "ใช้ขวดสีฟ้า" : "Use the blue bottle");
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("does not audit the generated narrative as independent directions", () => {
    const parsed = parseSig("Take 1 tablet orally twice daily");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("Take");
    }
    const coordinated = parseSig("Instill 1 drop in the left eye and right 2 drops daily, at 8 am");
    const directR5 = fresh(coordinated.fhir), before = JSON.stringify(directR5);
    for (const locale of ["en", "th"] as const) {
      for (const style of ["short", "long"] as const) {
        const text = formatSig(directR5, style, { locale, realizationMode: "normalized" });
        expect(text).not.toMatch(/Current:|original directions:|ปัจจุบัน:|ข้อความเดิม:/u);
        expect(text).toMatch(locale === "th" ? /1 หยด/u : /1 drop/u);
        expect(text).toMatch(locale === "th" ? /2 หยด/u : /2 drop/u);
        expect(text).toContain(locale === "th" ? "ตาซ้าย" : "left eye");
        expect(text).toContain(locale === "th" ? "ตาขวา" : "right eye");
        const directions = text.split(/;|[.,](?!\d)/u);
        const leftDirections = directions.filter(part => part.includes(locale === "th" ? "ตาซ้าย" : "left eye"));
        const rightDirections = directions.filter(part => part.includes(locale === "th" ? "ตาขวา" : "right eye"));
        expect(leftDirections).toHaveLength(1);
        expect(rightDirections).toHaveLength(1);
        const dropAmounts = (direction: string) => Array.from(direction.matchAll(locale === "th"
          ? /(?<![\d.,])([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*หยด/gu
          : /(?<![\d.,])([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s+drops?\b/giu),
        match => Number(match[1]));
        expect(dropAmounts(leftDirections[0])).toStrictEqual([1]);
        expect(dropAmounts(rightDirections[0])).toStrictEqual([2]);
        const dailyAtEight = locale === "th" ? /วันละครั้ง\s+(?:เวลา\s+)?08:00(?![\d:])/u
          : style === "long" ? /\bonce daily at 8:00 am\b/iu : /\b1x\/d\s+08:00(?![\d:])/u;
        for (const direction of [leftDirections[0], rightDirections[0]]) expect(direction).toMatch(dailyAtEight);
        const clock = locale === "en" && style === "long" ? "8:00 am" : "08:00";
        const clocks = /\d+:\d+(?::\d+)?(?:\s*[ap]m)?/giu;
        expect(text.match(clocks)).toEqual([clock, clock]);
        for (const direction of [leftDirections[0], rightDirections[0]]) {
          expect(direction.match(clocks)).toEqual([clock]);
        }
      }
    }
    expect(hasUntranslatedText(directR5, "th")).toBe(false);
    expect(JSON.stringify(directR5)).toBe(before);
  });

  it.each([
    { owner: "course", translated: false }, { owner: "course", translated: true },
    { owner: "step", translated: false }, { owner: "step", translated: true },
    { owner: "component", translated: false }, { owner: "component", translated: true }
  ])("uses the supplied safety action wording at $owner scope: translated=$translated", ({ owner, translated }) => {
    const policy = { ifExceeded: "Contact the clinic",
      ...(translated ? { _ifExceeded: withPrimitiveTranslation(undefined, "th", "ติดต่อคลินิก") } : {}) };
    const source: FhirR6DosageInstruction = {
      ...(owner === "course" ? { safety: policy } : {}),
      step: [{ ...(owner === "step" ? { safety: policy } : {}),
        component: [{ ...tablet(), ...(owner === "component" ? { safety: policy } : {}) }] }]
    };
    for (const input of [source, importCanonicalCourse(source), fresh(toFhirR5Dosages(source))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain(translated ? "ติดต่อคลินิก" : "Contact the clinic");
      if (translated) expect(th).not.toContain("Contact the clinic");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Contact the clinic");
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const wire = projectCanonicalCourse(course).fhirNext;
      const policies = [wire.safety, ...(wire.step ?? []).flatMap(step =>
        [step.safety, ...step.component.map(component => component.safety)])];
      const retained = policies.find(policy => policy?.ifExceeded === "Contact the clinic");
      expect(retained?.ifExceeded).toBe("Contact the clinic");
      if (translated) expect(getPrimitiveTranslation(retained?._ifExceeded, "th")).toBe("ติดต่อคลินิก");
      // R6 dosdet-2 lifts sole-step safety; its retained owner must reopen as the same stage.
      for (const recovered of [course, importCanonicalCourse(fresh(wire))]) {
        expect(recovered.safety?.ifExceeded).toBe(owner === "course" ? "Contact the clinic" : undefined);
        expect(recovered.stages[0].safety?.ifExceeded).toBe(owner === "step" ? "Contact the clinic" : undefined);
        expect(recovered.stages[0].administrations[0].safety?.ifExceeded)
          .toBe(owner === "component" ? "Contact the clinic" : undefined);
        const member = recovered.stages[0].administrations[0];
        const ownedSource = (owner === "course" ? recovered.provenance?.data.safety
          : owner === "step" ? recovered.stages[0].provenance?.safety
          : member.provenance?.data.safety ?? member.provenance?.retained?.safety) as typeof policy | undefined;
        if (translated) expect(getPrimitiveTranslation(ownedSource?._ifExceeded, "th")).toBe("ติดต่อคลินิก");
        if (translated) expect(formatSig(recovered, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("ติดต่อคลินิก");
      }
      if (owner === "course") {
        expect(th).toContain("ตลอดแผนการใช้ยานี้:");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Across this course:");
      } else if (owner === "step") {
        expect(th).toContain("ในขั้นตอนนี้:");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Within this stage:");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("selected state route and PRN wording audit", () => {
  it.each([
    { name: "คันช่องคลอด", locale: "en", coded: false, uncovered: true, text: "คันช่องคลอด" },
    { name: "คันช่องคลอด", locale: "th", coded: false, uncovered: false, text: "คันช่องคลอด" },
    { name: "vaginal itching", locale: "th", coded: false, uncovered: true, text: "vaginal itching" },
    { name: "vaginal itching", locale: "en", coded: false, uncovered: false, text: "vaginal itching" },
    { name: "คันช่องคลอด", locale: "en", coded: true, uncovered: false, text: "vaginal itching" }
  ])("audits the actual state label: $name / $locale / coded=$coded", fixture => {
    const row = tablet();
    setDosageCondition(row, { kind: "state", name: fixture.name, text: fixture.name, expected: true,
      ...(fixture.coded ? { finding: { system: SNOMED, code: "34363003" } } : {}) });
    for (const input of wireInputs(row)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(hasUntranslatedText(input, fixture.locale)).toBe(fixture.uncovered);
      expect(formatSig(input, "long", { locale: fixture.locale, realizationMode: "normalized" })).toContain(fixture.text);
      expect(course.stages[0].administrations[0].predicate).toMatchObject({ kind: "state", name: fixture.name, expected: true });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { code: "72607000", text: "intrathecal", uncovered: true },
    { code: "72607000", text: undefined, uncovered: true },
    { code: "26643006", text: undefined, uncovered: false }
  ])("requires actual route wording in the requested locale: $code", fixture => {
    const row: FhirDosage = { ...tablet(), route: {
      ...(fixture.text ? { text: fixture.text } : {}), coding: [{ system: SNOMED, code: fixture.code }]
    } };
    for (const input of wireInputs(row)) {
      const before = JSON.stringify(input);
      expect(hasUntranslatedText(input, "th")).toBe(fixture.uncovered);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      if (fixture.uncovered)
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("intrathecal");
      expect(importCanonicalCourse(input).stages[0].administrations[0].route?.coding?.[0].code).toBe(fixture.code);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { display: "คันแผล", en: "wound itching", th: "คันแผล", uncovered: false },
    { display: "itching", en: "itching", th: "คัน", uncovered: false },
    { display: undefined, en: "itching", th: "คัน", uncovered: false },
    { display: "คันแผลรุนแรง", en: "คันแผลรุนแรง", th: "คันแผลรุนแรง", uncovered: true }
  ])("keeps the complete supplied PRN display: $display", fixture => {
    const row: FhirDosage = { ...tablet(), asNeeded: true, asNeededFor: [
      { coding: [{ system: SNOMED, code: "418363000", ...(fixture.display ? { display: fixture.display } : {}) }] }
    ] };
    const native = importCanonicalCourse([row]), projection = projectCanonicalCourse(native);
    for (const input of [native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"] as const) {
        expect(hasUntranslatedText(input, locale)).toBe(fixture.uncovered);
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(fixture[locale]);
      }
      const reason = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor?.[0];
      expect(reason?.coding?.[0].code).toBe("418363000");
      expect(reason?.coding?.[0].display).toBe(fixture.display);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621116 selected wording and authored translation obligations", () => {
  const translated = (text: string) => withPrimitiveTranslation(undefined, "th", text);
  const course = (component: NonNullable<NonNullable<FhirR6DosageInstruction["step"]>[number]["component"]>[number]): FhirR6DosageInstruction =>
    ({ step: [{ component: [component] }] });
  const views = (input: FhirR6DosageInstruction) => {
    const native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
    return [input, native, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  const scheduled = (input: MultilingualDosageInput) => {
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4, unit: "tab" });
  };

  it.each(["display", "translation-only", "whole-concept"] as const)(
    "retains the selected coded route translation: %s", kind => {
      const source = course({ ...tablet(), route: {
        ...(kind === "whole-concept" ? { text: "Clinic route wording", _text: translated("วิธีให้ยาตามคลินิก") } : {}),
        coding: [{ system: SNOMED, code: "26643006",
          ...(kind !== "translation-only" ? { display: "Oral route" } : {}),
          _display: translated("ทางปากตามฉลากคลินิก") }]
      } });
      const seed = JSON.stringify(source);
      for (const input of views(source)) {
        const before = JSON.stringify(input);
        for (const style of ["short", "long"] as const) {
          expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
            .toContain(kind === "whole-concept" ? "วิธีให้ยาตามคลินิก" : "ทางปากตามฉลากคลินิก");
          expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" }))
            .toContain(kind === "whole-concept" ? "Clinic route wording" : style === "short" ? "PO" : "orally");
        }
        expect(importCanonicalCourse(input).stages[0].administrations[0].route).toEqual(source.step![0].component![0].route);
        expect(hasUntranslatedText(input, "th")).toBe(false);
        scheduled(input);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(source)).toBe(seed);
    });

  it.each(["translated-description", "raw-description", "expression", "reference"] as const)(
    "localizes only a selected expression description without changing its audit contract: %s", kind => {
      const expression = {
        language: "text/fhirpath", description: "See renal dosing protocol",
        ...(kind !== "raw-description" ? { _description: translated("ดูแนวทางปรับขนาดยาตามการทำงานของไต") } : {}),
        ...(kind === "expression" ? { expression: "dose.value" } : {}),
        ...(kind === "reference" ? { reference: "urn:clinic:renal-dose" } : {})
      };
      const source = course({ doseAndRate: [{ doseExpression: expression }] }), seed = JSON.stringify(source);
      const detail = kind === "expression" ? "dose.value" : kind === "reference" ? "urn:clinic:renal-dose" :
        kind === "translated-description" ? "ดูแนวทางปรับขนาดยาตามการทำงานของไต" : "See renal dosing protocol";
      for (const input of views(source)) {
        const before = JSON.stringify(input);
        for (const style of ["short", "long"] as const)
          expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(detail);
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].expression).toEqual(expression);
        expect(hasUntranslatedText(input, "th")).toBe(kind === "raw-description");
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrow(/calculated dose\/rate expression/);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(source)).toBe(seed);
    });

  it("renders the translated numeric limit note and preserves its original safety value", () => {
    const limit = { scope: "dosage" as const, valueInteger: 4, text: "Count the extra blue tablets too",
      _text: translated("นับเม็ดสีฟ้าเพิ่มเติมด้วย") };
    const source: FhirR6DosageInstruction = { ...course(tablet()), safety: { doseLimit: [limit] } };
    const seed = JSON.stringify(source);
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("ให้ยา 4 ครั้ง (นับเม็ดสีฟ้าเพิ่มเติมด้วย)");
        expect(th).not.toContain(limit.text);
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toContain(limit.text);
      }
      expect(importCanonicalCourse(input).safety?.limits?.[0]).toMatchObject({ scope: "dosage", count: 4, text: limit.text });
      expect(hasUntranslatedText(input, "th")).toBe(false);
      scheduled(input);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(seed);
  });

  it.each(["authored-target", "translated-target", "registered-target"] as const)(
    "audits the separately displayed PRN spatial target: %s", kind => {
      const target = kind === "registered-target"
        ? { text: "left eye", coding: [{ system: SNOMED, code: "1290031003", display: "Left eye" }] }
        : { text: "the skin around the dressing",
          ...(kind === "translated-target" ? { _text: translated("ผิวหนังรอบวัสดุปิดแผล") } : {}) };
      const source = course({ ...tablet(), asNeeded: true, asNeededFor: [
        { text: "Pain", _text: translated("ปวด"), coding: [pain],
          extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
            { url: "relationText", valueString: "around" }, { url: "target", valueCodeableConcept: target }
          ] }] }
      ] });
      const seed = JSON.stringify(source);
      for (const input of views(source)) {
        const before = JSON.stringify(input);
        for (const style of ["short", "long"] as const)
          expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(
            kind === "registered-target" ? "ตาซ้าย" : kind === "translated-target" ? "ผิวหนังรอบวัสดุปิดแผล" : target.text);
        expect(hasUntranslatedText(input, "th")).toBe(kind === "authored-target");
        expect(importCanonicalCourse(input).stages[0].administrations[0].asNeeded).toBe(true);
        scheduled(input);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(source)).toBe(seed);
    });

  describe("FULL621167 PRN locale and separate administration target", () => {
    it.each(["whole-display", "concept-first", "qualified"] as const)(
      "uses only complete PRN Coding translations: %s", kind => {
        const label = kind === "qualified" ? "Pain at the drain site while standing" : "Pain at the drain site";
        const concept = withPrimitiveTranslation(undefined, "en", label);
        const source = course({ ...tablet(), asNeeded: true, asNeededFor: [{
          text: label,
          _text: kind === "concept-first" ? withPrimitiveTranslation(concept, "th", "ปวดบริเวณสายระบายตามคำสั่ง") : concept,
          coding: [{ system: "urn:clinic:symptom", code: "drain-site-pain", display: "Pain at the Drain Site",
            _display: translated("ปวดบริเวณสายระบาย") }]
        }] });
        const seed = JSON.stringify(source);
        for (const input of views(source)) {
          const before = JSON.stringify(input);
          for (const style of ["short", "long"] as const) {
            const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
            expect(th).toContain(kind === "qualified" ? label :
              kind === "concept-first" ? "ปวดบริเวณสายระบายตามคำสั่ง" : "ปวดบริเวณสายระบาย");
            if (kind !== "qualified") expect(th).not.toContain(label);
          }
          expect(hasUntranslatedText(input, "th")).toBe(kind === "qualified");
          expect(hasUntranslatedText(input, "en")).toBe(false);
          expect(importCanonicalCourse(input).stages[0].administrations[0].asNeeded).toBe(true);
          scheduled(input);
          expect(JSON.stringify(input)).toBe(before);
        }
        expect(JSON.stringify(source)).toBe(seed);
      });

    it.each(["regional", "regional-and-base", "base"] as const)(
      "realizes the requested PRN regional translation with base fallback: %s", kind => {
        const companion = kind === "regional" ? withPrimitiveTranslation(undefined, "th-TH", "ปวดบริเวณสายระบายเฉพาะที่") :
          kind === "base" ? translated("ปวดบริเวณสายระบาย") :
          withPrimitiveTranslation(translated("ปวดบริเวณสายระบาย"), "th-TH", "ปวดบริเวณสายระบายเฉพาะที่");
        const source = course({ ...tablet(), asNeeded: true, asNeededFor: [{
          text: "Pain at the drain site", _text: companion,
          coding: [{ system: "urn:clinic:symptom", code: "drain-site-pain", display: "Pain at the drain site" }]
        }] });
        const seed = JSON.stringify(source);
        for (const input of views(source)) {
          const before = JSON.stringify(input);
          for (const style of ["short", "long"] as const) {
            const th = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
            expect(th).toContain(kind === "base" ? "ปวดบริเวณสายระบาย" : "ปวดบริเวณสายระบายเฉพาะที่");
            expect(th).not.toContain("Pain at the drain site");
          }
          expect(hasUntranslatedText(input, "th-TH")).toBe(false);
          expect(importCanonicalCourse(input).stages[0].administrations[0].asNeeded).toBe(true);
          scheduled(input);
          expect(JSON.stringify(input)).toBe(before);
        }
        expect(JSON.stringify(source)).toBe(seed);
      });

    it.each(["authored-target", "translated-target", "registered-target"] as const)(
      "audits the separate administration spatial target without a site concept: %s", kind => {
        const target = kind === "registered-target"
          ? { text: "left eye", coding: [{ system: SNOMED, code: "1290031003", display: "Left eye" }] }
          : { text: "the blue dressing",
            ...(kind === "translated-target" ? { _text: translated("วัสดุปิดแผลสีฟ้า") } : {}) };
        const source = course({ ...tablet(), route: { coding: [{ system: SNOMED, code: "6064005" }] },
          method: { coding: [{ system: SNOMED, code: "738991002" }] },
          doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
          site: { extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
            { url: "relationText", valueString: "around" }, { url: "target", valueCodeableConcept: target }
          ] }] }
        });
        const seed = JSON.stringify(source);
        for (const input of views(source)) {
          const before = JSON.stringify(input), administration = importCanonicalCourse(input).stages[0].administrations[0];
          expect(administration.target?.text).toBeUndefined();
          expect(administration.target?.coding).toBeUndefined();
          expect(administration.siteSpatialRelation).toMatchObject({ relationText: "around", targetText: target.text });
          if (kind === "registered-target") expect(administration.siteSpatialRelation?.targetCoding)
            .toMatchObject({ system: SNOMED, code: "1290031003" });
          if (kind === "translated-target") expect(administration.siteSpatialRelation?.targetConcept).toEqual(target);
          for (const style of ["short", "long"] as const)
            expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(
              kind === "registered-target" ? "ตาซ้าย" : kind === "translated-target" ? "วัสดุปิดแผลสีฟ้า" : target.text);
          expect(hasUntranslatedText(input, "th")).toBe(kind === "authored-target");
          expect(nextDueDoses(input, query)).toEqual([
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
            "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 4, unit: "g" });
          expect(JSON.stringify(input)).toBe(before);
        }
        expect(JSON.stringify(source)).toBe(seed);
      });
  });

});

describe("review621209 selected unit and route wording obligations", () => {
  const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  const base = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    route: { coding: [{ system: SNOMED, code: "26643006" }] },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
  const independent = (row: FhirDosage) => {
    const course = importCanonicalCourse(fresh(row)), projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const clinical = (input: MultilingualDosageInput, unit = "tab") => {
    const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit });
    return members[0];
  };
  it.each(["day", "d", "clinic cycle"])("audits the actual maximum-period wording %s", unit => {
    const row = base();
    row.maxDosePerPeriod = [{ numerator: { value: 2, unit: "tab" }, denominator: {
      value: 1, unit, ...(unit === "clinic cycle" ? {} : { system: "http://unitsofmeasure.org", code: "d" })
    } }];
    for (const input of independent(row)) {
      const before = JSON.stringify(input), member = clinical(input);
      expect(member.limits?.[0].period).toMatchObject({ value: 1, unit });
      expect(hasUntranslatedText(input, "th")).toBe(unit === "clinic cycle");
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain(unit === "clinic cycle" ? "1 clinic cycle" : "1 วัน");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["code-only", "canonical", "qualified", "translated"])("audits the complete supplied route Coding %s", kind => {
    const row = base(), coding = row.route!.coding![0];
    if (kind !== "code-only") coding.display = kind === "canonical" ? "Oral route" : "Oral route using the supplied syringe";
    if (kind === "translated") coding._display = withPrimitiveTranslation(undefined, "th", "ให้ยาทางปากด้วยกระบอกที่ให้มา");
    for (const input of independent(row)) {
      const before = JSON.stringify(input), member = clinical(input);
      expect(member.route?.coding?.[0].code).toBe("26643006");
      expect(hasUntranslatedText(input, "th")).toBe(kind === "qualified");
      if (kind === "translated") for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain("ให้ยาทางปากด้วยกระบอกที่ให้มา");
      if (kind === "qualified") for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain("Oral route using the supplied syringe");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["หน่วยปลายนิ้ว", "FTU", "fingertip units"])("audits retained primary unit wording in English: %s", unit => {
    const row = base(); row.doseAndRate![0].doseQuantity!.unit = unit;
    for (const input of independent(row)) {
      const before = JSON.stringify(input); clinical(input, unit);
      expect(hasUntranslatedText(input, "en")).toBe(unit === "หน่วยปลายนิ้ว");
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toContain(unit);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([false, true])("uses the supplied primary-unit translation when selected: %s", translated => {
    const row = base(), quantity = row.doseAndRate![0].doseQuantity!;
    quantity.unit = "measuring scoop";
    if (translated) quantity._unit = withPrimitiveTranslation(undefined, "th", "ช้อนตวงยา");
    for (const input of independent(row)) {
      const before = JSON.stringify(input), member = clinical(input, "measuring scoop");
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      if (translated) {
        const quantity = member.amounts?.[0].quantity;
        if (!quantity) throw new Error("Expected a retained dose quantity");
        expect(getPrimitiveTranslation((quantity as FhirR6SimpleQuantity)._unit, "th")).toBe("ช้อนตวงยา");
      }
      for (const style of ["short", "long"] as const) {
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(th).toContain(translated ? "ช้อนตวงยา" : "measuring scoop");
        if (translated) expect(th).not.toContain("measuring scoop");
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toContain("measuring scoop");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621260 selected route and normalized unit owners", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  const row = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: {
    value: 5, unit: "mg", system: "http://unitsofmeasure.org", code: "mg"
  } }], timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
  const forms = (input: FhirDosage) => {
    const course = importCanonicalCourse(fresh(input));
    return [course, fresh([input]), fresh(projectCanonicalCourse(course).fhirNext)];
  };
  const clinical = (input: MultilingualDosageInput) => {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg", code: "mg" });
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 10, unit: "mg" });
    return member;
  };
  it.each([false, true])("keeps coded normalized unit identity beside selected translation: %s", translated => {
    const input = row(), quantity = input.doseAndRate![0].doseQuantity!;
    if (translated) quantity._unit = withPrimitiveTranslation(
      withPrimitiveTranslation({ id: "unit-note" }, "en", "milligrams (mg)"), "th", "มิลลิกรัม (mg)");
    const saved = fresh(input);
    for (const value of forms(input)) {
      const before = fresh(value); clinical(value);
      const projected = projectCanonicalCourse(importCanonicalCourse(value)).fhir[0];
      expect(projected.doseAndRate![0].doseQuantity).toEqual(quantity);
      for (const locale of ["en", "th"]) {
        const parsed = fromFhirDosage(fresh(projected), { locale, realizationMode: "normalized" });
        expect(parsed.meta.normalized).toMatchObject({
          unit: "mg", unitKind: "metric", unitSemantics: { unit: "mg", kind: "metric" }
        });
        if (translated) for (const style of ["short", "long"] as const) {
          expect(formatSig(value, style, { locale, realizationMode: "normalized" }))
            .toContain(locale === "en" ? "milligrams (mg)" : "มิลลิกรัม (mg)");
        }
        expect(parsed.fhir).toEqual(projected);
      }
      expect(value).toEqual(before);
    }
    expect(input).toEqual(saved);
  });

  it.each(["concept-untranslated", "concept-translated", "display-only", "canonical"] as const)(
    "audits the selected complete route wording: %s", mode => {
    const input = row(), text = mode === "canonical" ? "Intravenous route" : "intravenously through the central line";
    input.route = { ...(mode === "display-only" ? {} : { text }), coding: [{
      system: SNOMED, code: "47625008", display: text,
      _display: withPrimitiveTranslation(undefined, "th", "เข้าหลอดเลือดดำผ่านสายส่วนกลาง")
    }] };
    if (mode === "concept-translated") input.route._text =
      withPrimitiveTranslation(undefined, "th", "เข้าหลอดเลือดดำผ่านสายส่วนกลาง");
    const saved = fresh(input);
    for (const value of forms(input)) {
      const before = fresh(value), member = clinical(value);
      expect(member.route).toEqual(input.route);
      expect(hasUntranslatedText(value, "th")).toBe(mode === "concept-untranslated");
      for (const style of ["short", "long"] as const) {
        const th = formatSig(value, style, { locale: "th", realizationMode: "normalized" });
        if (mode === "concept-untranslated") expect(th).toContain(text);
        else if (mode !== "canonical") expect(th).toContain("เข้าหลอดเลือดดำผ่านสายส่วนกลาง");
        else expect(th).not.toContain("central line");
      }
      expect(value).toEqual(before);
    }
    expect(input).toEqual(saved);
  });
});

describe("additional instruction whole-row graph ownership", () => {
  it.each([
    { tail: "before cover wound", translated: false, wording: "ก่อนปิดแผล" },
    { tail: "after cover wound", translated: false, wording: "หลังปิดแผล" },
    { tail: "before cover wound", translated: true, wording: "ก่อนปิดแผล" },
    { tail: "after cover wound", translated: true, wording: "หลังปิดแผล" }
  ])("audits the retained external tail $tail with complete translation=$translated", ({ tail, translated, wording }) => {
    const graph: CanonicalInstructionGraph = {
      sourceText: "wash hands if irritated, " + tail,
      sourceLocale: "en",
      actions: [{
        force: AdviceForce.Sequence,
        predicate: { lemma: "wash", semanticClass: "cleanse", display: "Wash", i18n: { th: "ล้าง" },
          realizer: "site-relation", realizerConfig: { locales: { en: { directSiteObject: true } } },
          codings: [{ system: SNOMED, code: "422152000", display: "Wash - dosing instruction imperative" },
            { system: SNOMED, code: "785900008", display: "Rinse or wash" }] },
        args: [{ role: AdviceArgumentRole.Site, text: "hands", normalized: "hands", conceptId: "hands",
          coding: { system: SNOMED, code: "85562004", display: "Hand", i18n: { en: "hands", th: "มือ" } },
          codings: [{ system: SNOMED, code: "85562004", display: "Hand", i18n: { en: "hands", th: "มือ" } }],
          i18n: { en: "hands", th: "มือ" }, span: { start: 5, end: 10 } }],
        span: { start: 0, end: 10 }, sourceText: "wash hands", sequenceIndex: 0,
        authoredOccurrenceId: "0:10:wash"
      }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if irritated",
        condition: { role: AdviceArgumentRole.Condition, text: "irritated", normalized: "Irritation",
          coding: { system: SNOMED, code: "257553007", display: "Irritation" },
          codings: [{ system: SNOMED, code: "257553007", display: "Irritation" }],
          i18n: { th: "ระคายเคือง" }, span: { start: 14, end: 23 } },
        span: { start: 11, end: 23 } }],
      coverage: { understoodCharacters: 22, opaqueCharacters: 0, ratio: 1, complete: true }
    };
    const extension = buildInstructionGraphExtension(graph);
    if (!extension) throw new Error("Expected the wash instruction graph extension");
    const row: FhirDosage = {
      extension: [extension],
      patientInstruction: "wash hands if irritated",
      additionalInstruction: [{ text: tail,
        ...(translated ? { _text: withPrimitiveTranslation(undefined, "th", wording) } : {}) }]
    };
    const course = importCanonicalCourse(fresh(row)), projected = projectCanonicalCourse(course);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 2 };
    for (const input of [fresh(row), course, fresh(toFhirR5Dosages(projected.fhir)), fresh(projected.fhirNext)]) {
      const before = JSON.stringify(input), imported = importCanonicalCourse(input);
      const member = imported.stages[0].administrations[0], selected = member.syntax?.instructionGraph;
      expect(selected?.coverage?.complete).toBe(true);
      expect(selected?.actions).toHaveLength(1);
      expect(selected?.actions[0]).toMatchObject({ predicate: { lemma: "wash" }, span: { start: 0, end: 10 } });
      expect(selected?.relations).toHaveLength(1);
      expect(selected?.relations?.[0]).toMatchObject({ kind: AdviceRelation.If, toActionIndex: 0,
        span: { start: 11, end: 23 } });
      expect(member.additionalInstructions?.[0].text).toBe(tail);
      expect(nextDueDoses(input, options)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow("The prescribed quantity per administration is missing or contains alternative doses. Select the applicable dose before calculating supply.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(translated ? wording : tail);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621331 selected wording owners", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const row = (unit = "mg"): FhirDosage => ({ doseAndRate: [{ doseQuantity: {
    value: 2, unit, id: "authored-quantity"
  } }], timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
  const forms = (wire: FhirDosage | FhirR6DosageInstruction) => {
    const course = importCanonicalCourse(fresh(wire)), projection = projectCanonicalCourse(course);
    return [fresh(wire), course, fresh(projection.fhir), fresh(projection.fhirNext)];
  };
  const clinical = (input: MultilingualDosageInput, unit = "mg", supplyUnit = unit) => {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit, id: "authored-quantity" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4, unit: supplyUnit });
    return member;
  };
  const translated = (text: string) => withPrimitiveTranslation({ id: "supplied-translation" }, "th", text);
  const routeLabel = "ให้ยาทางเฉพาะตามคำสั่งคลินิก";

  it.each(["local", "no-code", "known", "distinct-text", "concept-translated"] as const)(
    "preserves the selected route primitive wording for %s", mode => {
      const source = row();
      source.route = { coding: [{ system: mode === "known" ? SNOMED : "urn:clinic:route",
        ...(mode === "no-code" ? {} : { code: mode === "known" ? "26643006" : "local-route" }),
        _display: translated(routeLabel), id: "route-coding" }] };
      if (mode === "distinct-text" || mode === "concept-translated") source.route.text = "via the blue clinic connector";
      if (mode === "concept-translated") source.route._text = translated("ผ่านข้อต่อสีฟ้าของคลินิก");
      const saved = fresh(source), expected = mode === "distinct-text" ? "via the blue clinic connector"
        : mode === "concept-translated" ? "ผ่านข้อต่อสีฟ้าของคลินิก" : routeLabel;
      for (const input of forms(source)) {
        const before = JSON.stringify(input), member = clinical(input);
        expect(member.route).toEqual(source.route);
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].route).toEqual(source.route);
        for (const style of ["short", "long"] as const)
          expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(expected);
        expect(hasUntranslatedText(input, "th")).toBe(mode === "distinct-text");
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(source).toEqual(saved);
    });

  it.each([
    ["coded-oral", { coding: [{ system: SNOMED, code: "26643006" }] }, false, "รับประทาน"],
    ["text-otic", { text: "otic" }, true, "otic"],
    ["coded-otic", { coding: [{ system: SNOMED, code: "10547007" }] }, false, "ที่หู"],
    ["text-oral", { text: "oral" }, false, "รับประทาน"],
    ["unknown-route", { text: "via the blue clinic connector" }, true, "via the blue clinic connector"]
  ] as const)("audits the route actually selected for Thai rendering: %s", (_name, route, untranslated, wording) => {
    const source = { ...row(), route: fresh(route) } as FhirDosage, saved = fresh(source);
    for (const input of forms(source)) {
      const before = JSON.stringify(input), member = clinical(input);
      expect(member.route).toEqual(source.route);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(wording);
      expect(hasUntranslatedText(input, "th")).toBe(untranslated);
      expect(hasUntranslatedText(input, "en")).toBe(_name === "unknown-route");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(source).toEqual(saved);
  });

  it.each([
    ["tablets", "เม็ด", "เม็ด", "tab", false],
    ["milligram", "มก.", "มิลลิกรัม", "mg", false],
    ["units", "ยูนิต", "ยูนิต", "[iU]", false],
    ["tablet", "เม็ด", "เม็ด", "tab", false],
    ["blue measuring scoop", "blue measuring scoop", "blue measuring scoop", "blue measuring scoop", true]
  ] as const)("shares the registered unit alias wording without changing %s", (unit, short, long, supplyUnit, untranslated) => {
    const source = { ...row(unit), route: { coding: [{ system: SNOMED, code: "26643006" }] } }, saved = fresh(source);
    for (const input of forms(source)) {
      const before = JSON.stringify(input); clinical(input, unit, supplyUnit);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].doseAndRate![0].doseQuantity)
        .toEqual(source.doseAndRate![0].doseQuantity);
      expect(formatSig(input, "short", { locale: "th", realizationMode: "normalized" })).toContain("2 " + short);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("2 " + long);
      expect(hasUntranslatedText(input, "th")).toBe(untranslated);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(source).toEqual(saved);
  });

  it("keeps a supplied unit translation ahead of its alias label", () => {
    const source = { ...row("tablets"), route: { coding: [{ system: SNOMED, code: "26643006" }] } };
    source.doseAndRate![0].doseQuantity!._unit = translated("เม็ดยาตามฉลากคลินิก");
    const saved = fresh(source);
    for (const input of forms(source)) {
      const before = JSON.stringify(input); clinical(input, "tablets", "tab");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].doseAndRate![0].doseQuantity)
        .toEqual(source.doseAndRate![0].doseQuantity);
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain("2 เม็ดยาตามฉลากคลินิก");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(source).toEqual(saved);
  });

  it.each(["raw", "known", "provider", "none"] as const)("audits the actual site restriction realizer: %s", mode => {
    const component = { ...row("g"), route: { coding: [{ system: SNOMED, code: "6064005" }] } };
    const text = mode === "known" ? "itchy" : "the brace rubs the skin";
    const restriction = { url: "urn:ezmedicationinput:StructureDefinition:medication-body-site-restriction", extension: [
      { url: "relation", valueCode: "where" }, { url: "sourceText", valueString: "where " + text },
      { url: "predicateText", valueString: text }, { url: "predicateForm", valueCode: mode === "known" ? "state" : "raw" },
      ...(mode === "known" ? [{ url: "predicateLemma", valueString: "itching" }] : [])
    ] };
    const concept = { text: "left knee", coding: [{ system: SNOMED, code: "82169009", display: "Left knee" }],
      ...(mode === "none" ? {} : { extension: [restriction] }) };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...component, site: { concept } }] }] };
    const saved = fresh(source), provider = getInstructionActionLocaleAdapter("th");
    if (mode === "provider") registerInstructionActionLocaleAdapter({ ...provider,
      bodySiteRestriction: () => "ที่เครื่องพยุงเสียดสีผิวหนัง" });
    try {
      for (const input of forms(source)) {
        const before = JSON.stringify(input), member = clinical(input, "g");
        expect(member.target?.coding?.[0].code).toBe("82169009");
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site?.extension).toEqual(concept.extension);
        if (mode !== "none") expect(member.syntax?.site?.restrictions).toMatchObject([
          { relation: "where", sourceText: "where " + text, predicate: { text, form: mode === "known" ? "state" : "raw" } }
        ]);
        for (const style of ["short", "long"] as const) {
          const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
          expect(th).toContain("เข่าซ้าย");
          if (mode !== "none") expect(th).toContain(mode === "raw" ? "where the brace rubs the skin"
            : mode === "known" ? "ที่คัน" : "ที่เครื่องพยุงเสียดสีผิวหนัง");
        }
        expect(hasUntranslatedText(input, "th")).toBe(mode === "raw");
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(JSON.stringify(input)).toBe(before);
      }
    } finally { if (mode === "provider") registerInstructionActionLocaleAdapter(provider); }
    expect(source).toEqual(saved);
  });
});

describe("FULL621621 selected cycle-day translation coverage", () => {
  it.each(["clinic", "registered"] as const)("audits the selected day-one event wording: %s", kind => {
    const base = importCanonicalCourse(tablet());
    const event = kind === "clinic"
      ? { system: "urn:clinic:cycle", code: "full-flow", display: "First day of full menstrual flow" }
      : { system: SNOMED, code: "769564007", display: "Onset of menstrual cycle (qualifier value)" };
    const cycleDays = { days: [2, 3, 4], dayOneEvent: event, reason: "cycle-day eligibility", sourceText: "" };
    const native = { ...base, stages: base.stages.map(stage => ({ ...stage,
      administrations: stage.administrations.map(administration => ({ ...administration, cycleDays })) })) };
    const projected = projectCanonicalCourse(native);
    for (const value of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = structuredClone(value), member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.cycleDays?.dayOneEvent).toMatchObject(event);
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain(kind === "clinic" ? "First day of full menstrual flow" : "วันแรกที่ประจำเดือนมา");
      expect(th).toContain("วันที่ในรอบ 2-4");
      expect(hasUntranslatedText(value, "th")).toBe(kind === "clinic");
      expect(value).toStrictEqual(saved);
    }
  });
});

it("INC6289986121 I01 distinguishes retained Thai unit rendering from a long-only override", async () => {
  const { registerSigLocalization } = await import("../src");
  const input: FhirR6DosageInstruction = { step: [{ component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  }] }] };
  const before = structuredClone(input);
  const thai = resolveSigLocalization("th")!;
  const options = { locale: "th", realizationMode: "normalized" as const };
  const short = "1 เม็ด วันละครั้ง 08:00";
  const long = "ใช้ครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00.";
  const supplied = "ใช้ยา 1 เม็ด วันละครั้ง เวลา 08:00.";
  expect(formatSig(input, "short", options)).toBe(short);
  expect(formatSig(input, "long", options)).toBe(long);
  expect(hasUntranslatedText(input, "th")).toBe(false);

  const calls: string[] = [];
  try {
    registerSigLocalization({
      locale: "th", doseUnitLabels: thai.doseUnitLabels,
      formatLong: context => {
        calls.push("Thai long");
        expect(context.defaultText).toBe(long);
        expect(context.formatDefault("short")).toBe(short);
        return supplied;
      }
    });
    expect(formatSig(input, "short", options)).toBe(short);
    expect(formatSig(input, "long", options)).toBe(supplied);
    expect(hasUntranslatedText(input, "th")).toBe(false);
    expect(formatSig(input, "short", { ...options, locale: "th-TH" })).toBe(short);
    expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    expect(calls).toEqual(["Thai long"]);
  } finally {
    registerSigLocalization(thai);
  }

  const locale = "x-628998-dose";
  const alternate = { ...options, locale };
  const externalLong = "Prendre 1 comprimé chaque jour à 08:00.";
  const external = {
    locale, doseUnitLabels: { tab: { short: "cp", long: "comprimé" } },
    formatLong: () => { calls.push("external long"); return externalLong; }
  };
  registerSigLocalization(external);
  expect(formatSig(input, "short", alternate)).toBe("1 tab 1x/d 08:00");
  expect(formatSig(input, "long", alternate)).toBe(externalLong);
  expect(hasUntranslatedText(input, locale)).toBe(true);
  registerSigLocalization({
    ...external, formatShort: () => { calls.push("external short"); return "1 cp par jour à 08:00"; }
  });
  expect(formatSig(input, "short", alternate)).toBe("1 cp par jour à 08:00");
  expect(hasUntranslatedText(input, locale)).toBe(false);
  expect(calls).toEqual(["Thai long", "external long", "external short"]);
  expect(input).toStrictEqual(before);
});

describe("FULL6290763737 independent patient wording", () => {
  const translated = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  function views(component: FhirDosage) {
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [component] }] });
    return [wire, fresh(toFhirR5Dosages(wire)), importCanonicalCourse(wire)];
  }

  it("B01 keeps an imported US PRN label and the stock English fallback for Britain", () => {
    const reason = { text: "Itching of skin", coding: [{ system: SNOMED, code: "418363000",
      display: "Itching of skin", _display: translated("en-US", "itchy skin") }] };
    for (const input of views({ ...tablet(), asNeeded: true, asNeededFor: [reason] })) {
      for (const locale of ["en-US", "en", "en-GB"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en-GB" ? "as needed for itching" : "as needed for itchy skin");
        expect(hasUntranslatedText(input, locale)).toBe(false);
      }
    }
  });

  it("B02 retains surgery ending as an unresolved event rather than the stock surgery boundary", () => {
    const instructionConceptMap = { surgery: { code: "surgery", display: "surgery", role: AdviceArgumentRole.Activity } };
    const base = "Take 1 tablet every 6 hours until surgery";
    const plain = parseSig(base, { instructionConceptMap });
    expect(plain.fhir[0].additionalInstruction?.[0].text).toBe("Until surgery");
    const qualified = parseSig(base + " ends", { instructionConceptMap });
    for (const input of [qualified.meta.canonical.course!, fresh(qualified.fhirNext), fresh(qualified.fhir)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.stages[0].administrations[0].phaseEnd).toMatchObject({ anchor: "unresolved", description: "until surgery ends" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/until surgery ends\b/i);
    }
  });

  it("B08 keeps only when the prescriber narrows the eye to the left eye", () => {
    for (const [label, expected] of [["ตาซ้าย", "ตาซ้ายเท่านั้น"], ["ตาซ้ายเท่านั้น", "ตาซ้ายเท่านั้น"],
      ["บริเวณที่แพทย์ระบุ", "บริเวณที่แพทย์ระบุ"]]) {
      const parsed = parseSig("Apply to the eye only", { siteCodeSelections: { canonical: "eye", resolution: {
        coding: { system: SNOMED, code: "1290031003" }, text: "left eye", i18n: { th: label }
      } } });
      const wire = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [wire.fhir[0].site, wire.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.text).toBe("left eye only");
        expect(getPrimitiveTranslation(site?._text, "th")).toBe(expected);
        expect(site?.coding?.[0].code).toBe("1290031003");
      }
    }
  });

  it("B09 and B11 flag companion-only reason and unit until each receives Thai wording", () => {
    for (const supplied of [false, true]) {
      const words = (en: string, th: string) => supplied ? withPrimitiveTranslation(translated("en", en), "th", th)
        : translated("en", en);
      for (const row of [
        { ...tablet(), asNeeded: true, asNeededFor: [{ _text: words("Pain at the drain site", "ปวดบริเวณสายระบาย") }] },
        { ...tablet(), doseAndRate: [{ doseQuantity: { value: 1, _unit: words("blue measuring scoop", "ช้อนตวงสีฟ้า") } }] }
      ]) for (const input of views(row)) {
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(!supplied);
      }
    }
    for (const input of views({ ...tablet(), doseAndRate: [{ doseQuantity: { value: 1 } }] }))
      expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("B10 distinguishes the authored while-awake restriction from BID itself", () => {
    for (const [display, th, missing] of [
      ["Twice daily", undefined, false], ["Twice daily while awake", undefined, true],
      ["Twice daily while awake", "วันละสองครั้งเฉพาะเวลาตื่น", false]
    ] as const) {
      const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
        code: "BID", display, _display: th && translated("th", th) };
      for (const input of views({ ...tablet(), timing: { code: { coding: [coding] } } })) {
        expect(hasUntranslatedText(input, "th")).toBe(missing);
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.code?.coding?.[0].code).toBe("BID");
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
          if (display === "Twice daily") expect(text).not.toContain(display);
          else expect(text.split(th ?? display)).toHaveLength(2);
        }
      }
    }
  });

  it("B12 distinguishes the local raw loading-dose restriction in either Coding order", () => {
    const standard = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" };
    const loading = "Ordered for the loading dose only", thai = "สำหรับขนาดยาเริ่มต้นเท่านั้น";
    for (const [display, th, missing] of [
      ["Ordered", undefined, false], [loading, undefined, true], [loading, thai, false]
    ] as const) {
      const local = { system: "urn:clinic:amount-role", code: "ordered", display, _display: th && translated("th", th) };
      for (const coding of [[standard, local], [local, standard]]) {
        for (const input of views({ doseAndRate: [{ type: { coding }, rateQuantity: { value: 25, unit: "mL/h" } }] })) {
          const before = structuredClone(input);
          expect(hasUntranslatedText(input, "th")).toBe(missing);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
            expect(text).toMatch(/25\s*mL\/h/u);
            if (display === loading) expect(text.split(th ?? loading)).toHaveLength(2);
          }
          expect(input).toStrictEqual(before);
        }
      }
    }
  });

  function procedure(source: string, check: (action: import("../src/types").AdviceFrame) => void) {
    const parsed = parseSig(source);
    const inputs = [parsed.meta.canonical.course!, fresh<FhirDosage[]>(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh<FhirR6DosageInstruction>(parsed.fhirNext)];
    for (const input of inputs) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const action = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "reinsert")!;
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(member.schedule?.recurrence?.clocks ?? []).toHaveLength(0);
      check(action);
      expect(input).toStrictEqual(saved);
    }
  }

  it("B03 keeps both governed clocks with the procedure and the original connector", () => {
    for (const label of ["08:00 and 20:00", "08:00 or 20:00", "20:00"]) {
      const source = "Reinsert the ring at " + label;
      procedure(source, action => {
        const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(times).toHaveLength(1);
        expect(times[0]).toMatchObject({ text: label, relation: AdviceRelation.On });
        if (label === "20:00") expect(times[0].normalized).toBe("20:00:00");
        else {
          expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe(label);
          expect(times[0].normalized ?? "").not.toMatch(/^(?:08|20):00(?::00)?$/u);
        }
      });
    }
  });

  it("B04 retains a terminal For duration separately from the ring and a measured time as one unit", () => {
    const source = "Reinsert the ring for 3 weeks";
    procedure(source, action => {
      const duration = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      expect(duration).toHaveLength(1);
      expect(duration[0]).toMatchObject({ relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" } });
      expect(source.slice(duration[0].span!.start, duration[0].span!.end)).toBe("for 3 weeks");
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
    });
    procedure("Reinsert the ring 15 minutes before bedtime", action => {
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject([
        { relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" } }
      ]);
    });
  });
});

describe("FULL6292439675 selected clinical wording", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const iv = { system: SNOMED, code: "47625008", display: "Intravenous route" };
  const infusion = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }] };
  function labels(english: string, thai?: string) {
    const first = withPrimitiveTranslation(undefined, "en-GB", english);
    return thai ? withPrimitiveTranslation(first, "th", thai) : first;
  }
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: FhirDosage | FhirR6DosageInstruction | CanonicalCourse) => void) {
    const before = structuredClone(wire), native = importCanonicalCourse(wire), snapshot = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(native).toStrictEqual(snapshot);
    expect(wire).toStrictEqual(before);
  }

  it("I03 preserves the waking-hours restriction on a display-less R6 BID Coding", () => {
    const english = "Twice daily during waking hours", thai = "วันละสองครั้งเฉพาะเวลาตื่น";
    for (const translated of [false, true]) {
      const coding = { system: gts, code: "BID", _display: labels(english, translated ? thai : undefined) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...dose,
        timing: { code: { coding: [coding] }, repeat: { ...daily, frequency: 2 } } }] }] });
      check(wire, input => {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence).toMatchObject({ ...daily, frequency: 2 });
        const displayed = formatSig(input, "long", en).toLowerCase();
        expect(displayed.split(english.toLowerCase())).toHaveLength(2);
        expect(displayed.match(/twice daily/g)).toHaveLength(1);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
        expect(formatSig(input, "long", th)).toContain(translated ? thai : english);
      });
    }
  });

  it("I04 keeps the final supervised dose beside the exclusive day-three opening", () => {
    const note = "At the end of day 2, after the final supervised dose.";
    const contextCode = { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event",
      code: "treatment-day-start" }] };
    for (const described of [false, true]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [{
        start: { contextCode, offsetDuration: { value: 0, unit: "d", code: "d" } },
        end: { contextCode, offsetDuration: { value: 2, unit: "d", code: "d" },
          ...(described ? { _text: labels(note) } : {}) },
        component: [{ ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } }]
      }] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        expect(text).toContain("Days 1–2");
        expect(text.split(note.slice(0, -1))).toHaveLength(described ? 2 : 1);
        expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 3 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      });
    }
  });

  it("I09 retains the clinic day-one rule when only its English companion is available", () => {
    const english = "First day of full menstrual flow (not spotting).";
    const thai = "วันแรกที่ประจำเดือนมาเต็มที่ (ไม่นับเลือดกะปริดกะปรอย)";
    for (const translated of [false, true]) {
      const dayOneEvent = { system: "urn:clinic:cycle", code: "full-flow",
        _display: labels(english, translated ? thai : undefined) };
      const modifier = q628888Cycle({ days: [1, 2, 3, 4, 5],
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" }, dayOneEvent,
        sourceText: "", reason: "missing-or-unresolved-cycle-anchor" });
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [
        { ...dose, timing: { repeat: daily }, modifierExtension: [modifier] }
      ] }] });
      check(wire, input => {
        const text = formatSig(input, "long", th);
        expect(text).toContain("1-5");
        expect(text.split(translated ? thai : english.slice(0, -1))).toHaveLength(2);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
        expect(importCanonicalCourse(input).stages[0].administrations[0].cycleDays).toMatchObject({
          days: [1, 2, 3, 4, 5], dayOneEvent });
      });
    }
  });

  it("I10 retains the R5 dialysis restriction supplied beside stock QD", () => {
    const wording = "once daily on dialysis days";
    const coding = { system: gts, code: "QD", display: "QD", _display: labels(wording) };
    const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily, code: { coding: [coding] } } });
    check(wire, input => {
      const schedule = importCanonicalCourse(input).stages[0].administrations[0].schedule;
      expect(schedule?.recurrence).toMatchObject(daily);
      expect(schedule?.code?.coding?.[0]).toMatchObject(coding);
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { ...en, locale: "en-GB" }).toLowerCase().split(wording)).toHaveLength(2);
      expect(formatSig(input, "long", { ...en, locale: "en-GB" }).toLowerCase().match(/once daily/g)).toHaveLength(1);
      expect(formatSig(input, "long", th).toLowerCase()).toContain(wording);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    });
  });

  it("B05 distinguishes wound-care timing in a concept companion from the daily code", () => {
    for (const [english, thai, missing] of [
      [undefined, undefined, false], ["QD", undefined, false], ["After morning wound care.", undefined, true],
      ["After morning wound care.", "หลังทำแผลตอนเช้า", false]
    ] as const) {
      const code = { coding: [{ system: gts, code: "QD" }], ...(english ? { _text: labels(english, thai) } : {}) };
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily, code } });
      check(wire, input => {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence).toMatchObject(daily);
        expect(member.schedule?.code).toMatchObject(code);
        expect(hasUntranslatedText(input, "th")).toBe(missing);
      });
    }
  });

  it("FULL6293349824 I11 retains the existing line on a Thai infusion without a matching translation", () => {
    const source = "through the existing IV line", th = "ผ่านสายให้น้ำเกลือเดิม";
    for (const translated of [false, true]) {
      const coding = { ...iv, _display: labels(source, translated ? th : undefined) };
      const row = { ...infusion, route: { coding: [coding] }, timing: { repeat: daily } };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        check(wire, input => {
          const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(text.split(translated ? th : source)).toHaveLength(2);
          expect(text).toContain("500");
          expect(hasUntranslatedText(input, "th")).toBe(!translated);
        });
      }
    }
  });

  it("FULL6293349824 B12 checks a syringe direction supplied by the alternate route Coding", () => {
    const en = "Oral via an oral syringe", th = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const oral = { system: SNOMED, code: "26643006", display: "Oral route" };
    for (const translated of [false, true]) {
      const local = { system: "urn:clinic:routes", code: "oral", _display: labels(en, translated ? th : undefined) };
      for (const coding of [[oral, local], [local, oral]]) {
        const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { coding } });
        check(wire, input => {
          expect(hasUntranslatedText(input, "th")).toBe(!translated);
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toContain(translated ? th : en);
          expect(formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain(en);
        });
      }
    }
  });

  it("FULL6293349824 B13 distinguishes primitive-only instructions from empty metadata", () => {
    const en = "Call the clinic if the rash spreads", th = "โทรติดต่อคลินิกถ้าผื่นลาม";
    for (const [_text, missing] of [[labels(en), true], [labels(en, th), false], [{ id: "empty" }, false]] as const) {
      if (!_text) throw new Error("Expected primitive instruction metadata");
      const row = { ...dose, timing: { repeat: daily }, additionalInstruction: [{ _text }] };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })])
        check(wire, input => {
          expect(hasUntranslatedText(input, "th")).toBe(missing);
          const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          if ("id" in _text && _text.id === "empty") expect(thai).not.toContain(en);
          else expect(thai.split(missing ? en : th)).toHaveLength(2);
        });
    }
  });

  it("B06 audits the selected existing-line IV qualification independently of its stock display", () => {
    for (const [english, thai, missing] of [
      [undefined, undefined, false], ["Intravenous route", undefined, false],
      ["through the existing IV line", undefined, true],
      ["through the existing IV line", "ผ่านสายให้น้ำเกลือเดิม", false]
    ] as const) {
      const coding = { ...iv, ...(english ? { _display: labels(english, thai) } : {}) };
      const wire: FhirDosage = fresh({ ...infusion, route: { coding: [coding] }, timing: { repeat: daily } });
      check(wire, input => {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mL" });
        expect(member.route?.coding?.[0]).toMatchObject(coding);
        expect(hasUntranslatedText(input, "th")).toBe(missing);
      });
    }
  });

  it("B07 selects both translated hour labels for a 500 mL infusion lasting one to two hours", () => {
    for (const [unit, lowThai, highThai, missing] of [
      ["hours", true, true, false], ["hours", true, false, true], ["hours", false, true, true],
      ["h", false, false, false]
    ] as const) {
      const endpoint = (value: number, translate: boolean) => ({ value, unit, code: "h",
        system: "http://unitsofmeasure.org",
        ...(translate ? { _unit: withPrimitiveTranslation(undefined, "th", "ชั่วโมง") } : {}) });
      const valueRange = { low: endpoint(1, lowThai), high: endpoint(2, highThai) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{
        ...infusion, route: { coding: [iv] }, timing: { repeat: { ...daily, extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:timing-administration-duration", valueRange
        }] } }
      }] }] });
      check(wire, input => {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mL" });
        expect(member.schedule?.recurrence?.occurrenceDurationRange).toMatchObject(valueRange);
        expect(formatSig(input, "short", { ...th, locale: "th-TH" }))
          .toContain("1" + (lowThai ? "ชั่วโมง" : unit) + "-2" + (highThai ? "ชั่วโมง" : unit));
        expect(hasUntranslatedText(input, "th-TH")).toBe(missing);
      });
    }
  });
});

describe("FULL6293349824 clinical timing and amount wording", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const label = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (value: FhirDosage | FhirR6DosageInstruction | CanonicalCourse) => void) {
    const before = structuredClone(wire), native = importCanonicalCourse(wire), copy = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(wire).toStrictEqual(before);
    expect(native).toStrictEqual(copy);
  }

  it("I01 keeps the waking-hours instruction beside two administrations and their active window", () => {
    for (const qualified of [true, false]) {
      const display = qualified ? "Twice daily during waking hours" : "Twice daily";
      const repeat = { ...daily, frequency: 2, startOffset: { value: 8, unit: "h", code: "h" } };
      const code = { coding: [{ system: gts, code: "BID", display }] };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...dose, timing: { code, repeat } }] }] });
      check(wire, value => {
        const member = importCanonicalCourse(value).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence).toMatchObject(repeat);
        for (const style of ["short", "long"] as const) {
          const text = formatSig(value, style, en);
          expect(text).toContain("2 administrations per 1 day");
          expect(text).toContain("8 hours after the period begins");
          expect(text.toLowerCase().split("twice daily")).toHaveLength(qualified ? 2 : 1);
          if (qualified) expect(text.toLowerCase()).toContain(display.toLowerCase());
        }
        expect(hasUntranslatedText(value, "th")).toBe(qualified);
      });
    }
  });

  it("I02 keeps the supervised start and final instruction alongside treatment days two and three", () => {
    const point = (value: number, text: string) => ({
      contextCode: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event",
        code: "treatment-day-start" }] },
      offsetDuration: { value, unit: "d", code: "d" }, _text: label("en", text)
    });
    const begin = "Begin with the first supervised dose", end = "Finish after the final appointment";
    const wire: FhirR6DosageInstruction = fresh({ step: [{
      start: point(1, begin), end: point(3, end), component: [morning]
    }] });
    check(wire, value => {
      const text = formatSig(value, "long", en);
      expect(text).toContain("Days 2–3");
      expect(text.split(begin)).toHaveLength(2);
      expect(text.split(end)).toHaveLength(2);
      expect(text.indexOf(begin)).toBeLessThan(text.indexOf(end));
      expect(text).toMatch(/1 tablet.*once daily.*8:00 am/iu);
      const stage = importCanonicalCourse(value).stages[0];
      expect(stage.start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 1, code: "d" } });
      expect(stage.end).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 3, code: "d" } });
    });
  });

  it("I03 retains the separate supervision notes of an individual component with two resolved points", async () => {
    const { encodeR6SourceMetadata } = await import("../src/dosage-course");
    const begin = "Begin under supervision", end = "After the final supervised dose";
    for (const described of [true, false]) {
      const point = (value: number, text: string) => ({
        contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
        offsetDuration: { value, unit: "d", code: "d" }, ...(described ? { _text: label("en", text) } : {})
      });
      const marker = encodeR6SourceMetadata("urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
        { start: point(1, begin), end: point(2, end) }, "step");
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [
        { ...morning, modifierExtension: [marker] }
      ] }] });
      check(wire, value => {
        const member = importCanonicalCourse(value).stages[0].administrations[0];
        expect(member.phaseStart).toMatchObject({ anchor: "treatment-start", displacement: { value: 1, code: "d" } });
        expect(member.phaseEnd).toMatchObject({ anchor: "treatment-start", displacement: { value: 2, code: "d" } });
        const text = formatSig(value, "long", en);
        expect(text).toContain("1 day after treatment start");
        expect(text).toContain("2 days after treatment start");
        expect(text.split(begin)).toHaveLength(described ? 2 : 1);
        expect(text.split(end)).toHaveLength(described ? 2 : 1);
        if (described) expect(text.indexOf(begin)).toBeLessThan(text.indexOf(end));
        expect(text).toMatch(/1 tablet.*once daily.*8:00 am/iu);
      });
    }
  });

  it("I15 treats QD concept text as redundant without losing dialysis days or overriding an authored instruction", () => {
    const restriction = "once daily on dialysis days", thai = "วันละครั้งเฉพาะวันที่ฟอกไต";
    for (const translated of [false, true]) {
      const source = label("en", restriction);
      const coding = { system: gts, code: "QD", display: "QD",
        _display: translated ? withPrimitiveTranslation(source, "th", thai) : source };
      const code = { text: "QD", coding: [coding] };
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily, code } });
      check(wire, value => {
        expect(importCanonicalCourse(value).stages[0].administrations[0].schedule?.recurrence).toMatchObject(daily);
        for (const style of ["short", "long"] as const) {
          expect(formatSig(value, style, en).toLowerCase().split(restriction)).toHaveLength(2);
          expect(formatSig(value, style, th).split(translated ? thai : restriction)).toHaveLength(2);
        }
        expect(hasUntranslatedText(value, "th")).toBe(!translated);
      });
      const authored = "After returning home from dialysis";
      const detailed: FhirDosage = fresh({ ...dose, timing: { repeat: daily, code: { ...code, text: authored } } });
      const text = formatSig(detailed, "long", en);
      expect(text.toLowerCase()).toContain(authored.toLowerCase());
      expect(text.toLowerCase()).not.toContain(restriction);
      expect(hasUntranslatedText(detailed, "th")).toBe(true);
    }
  });

  it("B08 uses each selected local duration unit for a 500 mL infusion in both styles", () => {
    for (const complete of [true, false]) {
      const endpoint = (value: number, translated: boolean) => ({ value, unit: "clock hours",
        system: "urn:clinic:duration", code: "clock-h", ...(translated ? { _unit: label("th-TH", "ชั่วโมง") } : {}) });
      const valueRange = { low: endpoint(1, true), high: endpoint(2, complete) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{
        doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }],
        timing: { repeat: { ...daily, extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:timing-administration-duration", valueRange
        }] } }
      }] }] });
      check(wire, value => {
        const member = importCanonicalCourse(value).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.occurrenceDurationRange).toMatchObject(valueRange);
        for (const style of ["short", "long"] as const) {
          const text = formatSig(value, style, { ...th, locale: "th-TH" });
          expect(text).toContain("500");
          expect(text).toMatch(/1\s*ชั่วโมง/u);
          expect(text).toMatch(complete ? /2\s*ชั่วโมง/u : /2\s*clock hours/u);
        }
        expect(hasUntranslatedText(value, "th-TH")).toBe(!complete);
      });
    }
  });

  it("B09 preserves the registered clause and one complete localized BID restriction without renderer probes", async () => {
    const { registerSigLocalization } = await import("../src");
    const locale = "th-TH-x-clinic", prefix = "วันละ 2 ครั้ง", thai = prefix + "เฉพาะเวลาตื่น";
    const calls: string[] = [];
    registerSigLocalization({ locale, formatLong(context) {
      calls.push(context.defaultText);
      return "คำแนะนำ " + context.defaultText;
    } });
    for (const translated of [thai, prefix]) {
      const code = { coding: [{ system: gts, code: "BID", display: "Twice daily", _display: label(locale, translated) }] };
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: { ...daily, frequency: 2 }, code } });
      const before = structuredClone(wire);
      calls.length = 0;
      expect(hasUntranslatedText(wire, locale)).toBe(false);
      expect(calls).toEqual([]);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(wire, style, { ...th, locale });
        expect(text).toContain(translated);
        expect(text.split(prefix)).toHaveLength(2);
        expect(text).toContain("1 เม็ด");
        if (style === "long") expect(text).toBe("คำแนะนำ " + calls[0]);
      }
      expect(calls).toHaveLength(1);
      expect(wire).toStrictEqual(before);
    }
  });

  it("B10 limits regional tablet coverage to the selected amount renderer without calling it during audit", async () => {
    const { registerSigLocalization } = await import("../src");
    const locale = "th-TH-x-units", labels = resolveSigLocalization("th")!.doseUnitLabels;
    const amount = (code: string, value: number) => ({
      type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code }] },
      doseQuantity: { value, unit: "tablet" }
    });
    const wire: FhirDosage = fresh({ doseAndRate: [amount("ordered", 1), amount("calculated", 2)],
      timing: { repeat: daily } });
    const before = structuredClone(wire);
    let calls = 0;
    for (const declared of [false, true]) {
      registerSigLocalization({ locale, ...(declared ? { doseUnitLabels: labels } : {}),
        formatDose(dose) {
          calls++;
          return typeof dose === "string" ? dose : String(dose.value) + (declared ? " เม็ด" : " tablet");
        } });
      calls = 0;
      expect(hasUntranslatedText(wire, locale)).toBe(!declared);
      expect(calls).toBe(0);
      const text = formatSig(wire, "long", { ...th, locale });
      expect(text).toContain(declared ? "1 เม็ด" : "1 tablet");
      expect(text).toContain(declared ? "2 เม็ด" : "2 tablet");
      expect(calls).toBe(2);
    }
    registerSigLocalization({ locale, formatLong: context => context.defaultText });
    expect(hasUntranslatedText(wire, locale)).toBe(false);
    expect(wire).toStrictEqual(before);
  });

  it("B11 flags a retained course-duration word without converting two fortnights into another unit", () => {
    for (const unit of ["fortnights", "days"]) {
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: { ...daily, boundsDuration: { value: 2, unit } } } });
      check(wire, value => {
        const member = importCanonicalCourse(value).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ ...daily, courseLength: { value: 2, unit } });
        const text = formatSig(value, "long", th);
        expect(text).toContain("1 เม็ด");
        expect(text).toContain("วันละครั้ง");
        expect(text).toContain(unit === "days" ? "2 วัน" : "2 fortnights");
        expect(hasUntranslatedText(value, "th")).toBe(unit === "fortnights");
      });
    }
  });
});

describe("Thai written daily frequency", () => {
  it("renders the full qualified dose frequency once in either style", () => {
    for (const [frequency, code, label] of [
      [2, "BID", "วันละสองครั้งเฉพาะเวลาตื่น"],
      [3, "TID", "วันละสามครั้งหลังอาหาร"],
      [4, "QID", "วันละสี่ครั้งเฉพาะเวลาตื่น"]
    ] as const) {
      const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
        code, display: code, _display: withPrimitiveTranslation(undefined, "th", label) };
      const dosage: FhirDosage = { ...tablet(), timing: { code: { coding: [coding] },
        repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Day } } };
      for (const value of [fresh(dosage), importCanonicalCourse(dosage)]) {
        expect(importCanonicalCourse(value).stages[0].administrations[0].schedule?.recurrence)
          .toMatchObject({ frequency, period: 1, periodUnit: "d" });
        for (const style of ["short", "long"] as const) {
          const rendered = formatSig(value, style, { locale: "th-TH", realizationMode: "normalized" });
          expect(rendered.split(label)).toHaveLength(2);
          expect(rendered.split("วันละ")).toHaveLength(2);
        }
      }
    }
  });

  it("preserves a separate two-times maximum on an independently supplied daily instruction", () => {
    const label = "สูงสุดวันละสองครั้ง";
    const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      code: "QD", _display: withPrimitiveTranslation(undefined, "th", label) };
    const dosage: FhirDosage = { ...tablet(), timing: { code: { coding: [coding] },
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    for (const style of ["short", "long"] as const) {
      const rendered = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
      expect(rendered).toContain(label);
      expect(rendered).toContain("วันละครั้ง");
    }
  });
});

describe("Code-only Thai daily frequency", () => {
  it("keeps the qualified BID label once when the Coding alone supplies the cadence", () => {
    const label = "วันละสองครั้งช่วงตื่น";
    const component = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ code: "BID",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
        display: "Twice daily", _display: withPrimitiveTranslation(undefined, "th", label) }] } } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [component] }] };
    for (const value of [fresh<FhirDosage>(component), fresh(r6), importCanonicalCourse(r6)]) {
      expect(hasUntranslatedText(value, "th")).toBe(false);
      for (const style of ["short", "long"] as const) {
        const rendered = formatSig(value, style, { locale: "th" });
        expect(rendered).toContain("1 เม็ด");
        expect(rendered.split(label)).toHaveLength(2);
        expect(rendered.split("วันละ")).toHaveLength(2);
      }
    }
  });
});

describe("Shared timing and selected wording on independent orders", () => {
  const snomed = "http://snomed.info/sct";
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const wording = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it("shows one explicit weekly allowance across the listed days and clock positions", () => {
    for (const count of [{ frequency: 1 }, {}]) {
      const repeat = { ...count, period: 2, periodUnit: FhirPeriodUnit.Week,
        dayOfWeek: ["mon" as const, "thu" as const], timeOfDay: ["08:00:00", "20:00:00"] };
      const input = [{ ...tablet, timing: { repeat } }];
      const en = wording(input), th = wording(input, "th");
      expect(en).toMatch(/2 weeks/i);
      expect(en).toMatch(/Monday.*Thursday/);
      expect(en).toMatch(/8:00 am.*8:00 pm/i);
      expect(th).toMatch(/08:00.*20:00/);
      if ("frequency" in count) {
        expect(en).toMatch(/once every 2 weeks/i);
        expect(en).toMatch(/Monday or Thursday/i);
        expect(en).toMatch(/8:00 am or 8:00 pm/i);
        expect(th).toMatch(/08:00.*หรือ.*20:00/);
        expect(th).toMatch(/1 ครั้ง ทุก 2 สัปดาห์/);
        expect(th).toMatch(/จันทร์.*หรือ.*พฤหัส/);
      } else {
        expect(en).not.toMatch(/once/i);
        expect(th).not.toContain("1 ครั้ง");
      }
    }
  });

  it("retains a coded knee and a separate placement in the same site", () => {
    const site = { text: "knee", coding: [{ system: snomed, code: "72696002", display: "over the incision" }] };
    const clause = fromFhirDosage({ ...tablet, site }, { locale: "en" });
    expect(clause.meta.canonical.clauses[0].site?.text).toMatch(/knee.*over the incision/i);
  });

  it("keeps the qualified unit on a coded infusion rate visible to the language audit", () => {
    const rateQuantity = { value: 100, system: "http://unitsofmeasure.org", code: "mL/h",
      _unit: withPrimitiveTranslation(undefined, "en", "milliliters per hour at the pump outlet") };
    const doseAndRate = [{ doseQuantity: { value: 100, unit: "mL" }, rateQuantity }];
    const input = { step: [{ component: [{ doseAndRate }] }] };
    expect(hasUntranslatedText(input, "th")).toBe(true);
    expect(hasUntranslatedText(input, "en")).toBe(false);
  });

  it("prefers the Thai route technique to a stock regional label and a foreign technique", () => {
    const th = "ทางปากโดยใช้กระบอกป้อนยา", en = "By mouth using an oral syringe";
    for (const first of ["en", "th"]) {
      const initial = withPrimitiveTranslation(undefined, first, first === "th" ? th : en);
      const both = withPrimitiveTranslation(initial, first === "th" ? "en" : "th", first === "th" ? en : th);
      const route = { coding: [{ system: snomed, code: "26643006" }], text: "Oral",
        _text: withPrimitiveTranslation(both, "th-TH", "ทางปาก") };
      const input = [{ ...tablet, route }];
      expect(wording(input, "th-TH")).toContain(th);
      expect(wording(input, "th-TH")).not.toContain(en);
      expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    }
  });

  it("selects the qualified repeat unit for the requested wording locale", () => {
    const input = { repeatCycle: { value: 14, unit: "d", code: "d",
      _unit: withPrimitiveTranslation(undefined, "en-GB", "elapsed days") },
      step: [{ component: [tablet] }] };
    expect(wording(input, "en-GB")).toContain("14 elapsed days");
  });

  it("keeps a generated phase anchor and the authored phase name together", () => {
    const dose = { kind: "administration" as const, amounts: [{ quantity: { value: 1, unit: "tab" } }] };
    const order: CanonicalCourse = { kind: "course", stages: [
      { administrations: [dose] },
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }] }],
        start: { anchor: "previous-phase-next-day",
          contextCode: { text: "Follow-up phase", i18n: { th: "ระยะติดตาม" } } } }
    ] };
    const projected = projectCanonicalCourse(order);
    for (const wire of [projected.fhir, projected.fhirNext]) {
      const start = importCanonicalCourse(wire).stages[1].start;
      expect(start?.anchor).toBe("previous-phase-next-day");
      expect(JSON.stringify(wire)).toContain("Follow-up phase");
      expect(JSON.stringify(wire)).toContain("ระยะติดตาม");
    }
  });

  it("retains the only translated stage response with no numeric dose limit", () => {
    const label = "โทรติดต่อคลินิก";
    const input = { step: [{ component: [tablet], safety: {
      _ifExceeded: withPrimitiveTranslation(undefined, "th", label)
    } }] };
    for (const locale of ["en", "th"]) expect(wording(input, locale).split(label)).toHaveLength(2);
    expect(importCanonicalCourse(input).stages[0].safety?.limits?.length ?? 0).toBe(0);
  });

  it("joins a bedtime qualifier only to a single compatible daily clock", () => {
    const additionalInstruction = [{ coding: [{ system: snomed, code: "21029003", display: "Bedtime" }] }];
    const show = (timeOfDay: string[]) => wording([{ ...tablet, additionalInstruction, timing: {
      repeat: { frequency: timeOfDay.length, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay } } }]);
    expect(show(["22:00:00"])).toMatch(/bedtime at 10:00 pm/i);
    expect(show(["12:00:00"])).not.toMatch(/bedtime at 12:00 pm/i);
    expect(show(["10:00:00", "22:00:00"])).not.toMatch(/bedtime at [0-9]/i);
  });
});
