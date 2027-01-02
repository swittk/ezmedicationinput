import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, EventTiming, calculateTotalUnits, combineMultilingualDosages, compareDosages, FhirPeriodUnit, formatSig, fromFhir, fromFhirDosage, hasUntranslatedText, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  resolveSigLocalization, suggestSig, toFhirR5Dosages, withPrimitiveLanguage, withPrimitiveTranslation,
  projectCanonicalCourse, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, realizeInstructionGraph
} from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { getPrimitiveTranslation } from "../src/fhir-translations";
import { setDosageCondition } from "../src/dosage-course";
import { parseInstructionActions } from "../src/instruction-action-parser";
import { TIMING_ACTIVITY_WINDOW_EXTENSION_URL } from "../src/fhir";
import type { CanonicalInstructionGraph, FhirDosage, FhirR6DosageInstruction, FhirR6SimpleQuantity, FhirR6DoseAndRate, MultilingualDosageInput, ParseBatchResult } from "../src";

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

  it.each(["mysterious buzzing", "Pain while buzzing"])("detects the complete PRN reason: %s", text => {
    const reason = { text, coding: [{ ...pain, i18n: { th: "ปวด" } }] };
    for (const input of wireInputs({ ...tablet(), asNeeded: true, asNeededFor: [reason] }))
      expect(hasUntranslatedText(input, "th")).toBe(true);
    const label = text === "Pain while buzzing" ? "ปวดขณะมีเสียงหึ่ง" : "เสียงหึ่งโดยไม่ทราบสาเหตุ";
    const translated = { ...reason, _text: withPrimitiveTranslation(undefined, "th", label) };
    for (const input of wireInputs({ ...tablet(), asNeeded: true, asNeededFor: [translated] })) {
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(label);
    }
  });

  it("checks every PRN reason, not only the first coded finding", () => {
    const dosage = { ...tablet(), asNeeded: true, asNeededFor: [
      { text: "Pain", coding: [pain] }, { text: "mysterious buzzing" }
    ] };
    for (const input of wireInputs(dosage)) expect(hasUntranslatedText(input, "th")).toBe(true);
  });

  it.each(["Take 1 tablet twice daily; use the blue bottle", "Take 1 tablet prn mysterious buzzing"])(
    "retains untranslated parsed arguments or leftovers: %s", text => {
      for (const input of inputs(text)) expect(hasUntranslatedText(input, "th")).toBe(true);
    });

  it("uses the graph's explicit source language for retained authored fragments", () => {
    const parsed = parseSig("Take 1 tablet twice daily; use the blue bottle");
    for (const input of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(hasUntranslatedText(input, "en-US")).toBe(false);
  });

  it("distinguishes generated member narratives from an independently rendered course header", () => {
    const r5 = { ...tablet(), text: "untranslated generated narrative" };
    const r6: FhirR6DosageInstruction = { renderedInstruction: "untranslated generated narrative",
      step: [{ component: [{ ...tablet(), text: "another generated summary" }] }] };
    // Arbitrary external text has no evidence of generation. The preview
    // retains this literal input, whereas an agreed parser projection is replaced.
    for (const input of [r5, [r5]]) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(r5.text);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
    const generated = fresh(parseSig("Take 1 tablet orally twice daily").fhir);
    for (const input of [generated[0], generated]) expect(hasUntranslatedText(input, "th")).toBe(false);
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

  it("displays component directions and handwashing from independent primitive companions", () => {
    const component = {
      _text: withPrimitiveTranslation(undefined, "en", "Apply a thin layer"),
      _patientInstruction: withPrimitiveTranslation(undefined, "en", "Wash your hands after applying")
    };
    const row: FhirR6DosageInstruction = { step: [{ component: [component] }] };
    for (const locale of ["en", "th"]) {
      const display = formatSig(fresh(row), "long", { locale, realizationMode: "normalized" });
      expect(display.match(/Apply a thin layer/g)).toHaveLength(1);
      expect(display.match(/Wash your hands after applying/g)).toHaveLength(1);
    }
  });

  it("retains the only supplied port label in a different preview language", () => {
    const route = { _text: withPrimitiveTranslation(undefined, "en", "via jejunal port") };
    for (const input of wireInputs({ ...tablet(), route })) {
      for (const locale of ["th", "en"]) {
        const display = formatSig(fresh(input), "long", { locale, realizationMode: "normalized" });
        expect(display.match(/via jejunal port/g)).toHaveLength(1);
        expect(display).not.toMatch(/by mouth|ทางปาก/);
      }
    }
  });

  it("retains Thai-only dosage directions beside structured amount and cadence in English", () => {
    const dosage = { ...tablet(), _text: withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้าเท่านั้น") };
    for (const input of wireInputs(dosage)) {
      const display = formatSig(fresh(input), "long", { locale: "en", realizationMode: "normalized" });
      expect(display.match(/ใช้ขวดสีฟ้าเท่านั้น/g)).toHaveLength(1);
      expect(display).toMatch(/1 tablet/);
      expect(display).toMatch(/twice|2 times/);
      expect(hasUntranslatedText(input, "en")).toBe(true);
    }
  });

  it("checks a matching inline disjunction without calling presentation providers", () => {
    const sourceText = "Do not take if rash or swelling";
    const parsed = parseSig("Take 1 tablet twice daily. " + sourceText + ".");
    const selected = parsed.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    const condition = selected.relations![0].condition!;
    if (!("operator" in condition)) throw new Error("Expected a typed rash or swelling group");
    const operands = condition.operands.map((leaf, i) => {
      if ("operator" in leaf) throw new Error("Expected a single symptom");
      const start = sourceText.indexOf(leaf.text);
      expect(start).toBe(i ? 23 : 15);
      return { ...leaf, relation: AdviceRelation.If, span: { start, end: start + leaf.text.length } };
    });
    const graph: CanonicalInstructionGraph = {
      sourceText, sourceLocale: "en",
      actions: [{ ...selected.actions[0], args: operands, sourceText, span: { start: 0, end: sourceText.length } }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition: { operator: "any", operands } }]
    };
    const row = { ...tablet(), extension: [buildInstructionGraphExtension(graph)!] };
    const adapter = getInstructionActionLocaleAdapter("th");
    const calls: string[] = [];
    try {
      registerInstructionActionLocaleAdapter({ ...adapter,
        renderConditionBody(...args) { calls.push("body"); return adapter.renderConditionBody(...args); },
        joinConditionOperands(...args) { calls.push("join"); return adapter.joinConditionOperands!(...args); }
      });
      for (const input of wireInputs(row)) {
        calls.length = 0;
        const missing = hasUntranslatedText(input, "th");
        expect(calls).toEqual([]);
        expect(missing).toBe(false);
      }
    } finally { registerInstructionActionLocaleAdapter(adapter); }
  });

  it("preserves posture supplied only on an imported Boolean withholding group", () => {
    const base = parseSig("Take 1 tablet twice daily. If dizziness or nausea, skip.");
    const member = base.meta.canonical.course!.stages[0].administrations[0];
    const selected = member.syntax!.instructionGraph!;
    const tree = selected.relations![0].condition!;
    if (!("operator" in tree)) throw new Error("Expected a disjunction");
    const body = "dizziness while standing or nausea";
    const sourceText = "If " + body + ", skip";
    const operands = tree.operands.map(leaf => {
      if ("operator" in leaf) throw new Error("Expected an observation");
      const start = sourceText.indexOf(leaf.text);
      return { ...leaf, span: { start, end: start + leaf.text.length } };
    });
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
      actions: [{ ...selected.actions[0], span: { start: sourceText.indexOf("skip"), end: sourceText.length },
        sourceText: "skip" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + body + ",",
        span: { start: 0, end: body.length + 4 },
        condition: { operator: "any", operands, text: body, span: { start: 3, end: body.length + 3 } } }]
    };
    const row: FhirDosage = { ...tablet(), extension: [buildInstructionGraphExtension(graph)!] };
    setDosageCondition(row, fresh(member.predicate!));
    for (const input of wireInputs(row)) {
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain(body);
      expect(preview.match(/while standing/g)).toHaveLength(1);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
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
    const label = { route: "ทางปากโดยใช้แก้วสีฟ้า", method: "ทาโดยใช้อุปกรณ์ทาสีฟ้า",
      site: "แขนซ้ายตรงเครื่องหมายสีฟ้า" }[field];
    const translated = { ...concept, _text: withPrimitiveTranslation(undefined, "th", label) };
    for (const input of wireInputs({ ...tablet(), [field]: translated })) {
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(label);
    }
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

  it("recognizes translated measurements and registered abbreviations", () => {
    for (const input of inputs("Call your doctor if temperature is over 38 C or rash or itching persists")) {
      expect(hasUntranslatedText(input, "th")).toBe(false);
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

    it.each([["tsp", "ช้อนชา"], ["tbsp", "ช้อนโต๊ะ"]])("translates %s without changing the amount", (unit, label) => {
      for (const dosage of unitViews(quantitySource({ doseQuantity: { value: 1, unit } }))) {
        expect(formatSig("items" in dosage ? dosage.fhirNext : dosage, "long", { locale: "th" })).toContain("1 " + label);
        expect(hasUntranslatedText(dosage, "th")).toBe(false);
      }
    });
    it.each(["% BSA"])("keeps lexical meaning beyond the physical code: %s", unit => {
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
          if (slot.startsWith("doseRange.")) {
            const th = formatSig(importCanonicalCourse(input), "long", { locale: "th-TH", realizationMode: "normalized" });
            expect(th).toContain(slot === "doseRange.low" ? "1 ช้อนตวงสีฟ้า – 2 เม็ด" : "1 เม็ด – 1 ช้อนตวงสีฟ้า");
          }
          if (slot.startsWith("rate")) {
            const text = formatSig(importCanonicalCourse(input), "long", { locale: "th-TH", realizationMode: "normalized" });
            expect(text).toContain("ช้อนตวงสีฟ้า");
            if (slot === "rateRange.low") expect(text).toContain("1 ช้อนตวงสีฟ้า – 2 mL/h");
            if (slot === "rateRange.high") expect(text).toContain("1 mL/h – 1 ช้อนตวงสีฟ้า");
          }
          expect(JSON.stringify(input)).toBe(saved);
        }
      for (const translated of ["low", "high"] as const) {
        const label = "มิลลิลิตรต่อชั่วโมง";
        const endpoint = (value: number, side: "low" | "high") => ({ value, unit: "mL/h",
          ...(side === translated ? { _unit: withPrimitiveTranslation(undefined, "th", label) } : {}) });
        const source = quantitySource({ rateRange: { low: endpoint(25, "low"), high: endpoint(50, "high") } });
        for (const input of unitViews(source)) {
          const saved = JSON.stringify(input);
          const text = formatSig(importCanonicalCourse(input), "long", { locale: "th-TH", realizationMode: "normalized" });
          expect(text).toContain(translated === "low" ? "25 " + label + " – 50 mL/h" : "25 mL/h – 50 " + label);
          expect(JSON.stringify(input)).toBe(saved);
        }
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
  });

  describe("FULL6203855486 selected wording owners", () => {
    const nativeAndWire = (source: FhirDosage): MultilingualDosageInput[] =>
      [...wireInputs(source), importCanonicalCourse(fresh(source))];
    const referenceViews = (source: FhirR6DosageInstruction): MultilingualDosageInput[] =>
      [fresh(source), fresh(toFhirR5Dosages(source)), importCanonicalCourse(fresh(source))];

    it.each(["en", "th"])("preserves the public measurement-name string fallback in %s", locale => {
      const name: string = resolveSigLocalization(locale)!.course!.measurementName("temperature");
      expect(name.trim()).toBe(locale === "en" ? "temperature" : "อุณหภูมิ");
    });

    it.each([
      ["milligrams/kilogram", "mg/kg", true], ["mg/kilogram", "mg/kg", true], ["mg/kg", "mg/kg", false],
      ["micrograms/kilogram", "ug/kg", true], ["µg/kilogram", "ug/kg", true],
      ["µg/kg", "ug/kg", false], ["μg/kg", "ug/kg", false], ["ug/kg", "ug/kg", false]
    ] as const)("audits the retained dimensional label %s", (unit, code, expected) => {
      const source: FhirDosage = { ...tablet(), doseAndRate: [{
        doseQuantity: { value: 1, unit, system: "http://unitsofmeasure.org", code }
      }] };
      for (const input of nativeAndWire(source)) {
        expect(formatSig(input, "long", { locale: "th" })).toContain(unit);
        expect(hasUntranslatedText(input, "en")).toBe(false);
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
        // The parser batch supports import and audit; its native course is the formatter input.
        const preview = "items" in input ? input.meta.canonical.course! : input;
        const en = formatSig(preview, "long", { locale: "en" });
        const th = formatSig(preview, "long", { locale: "th" });
        expect(en).toMatch(new RegExp("\\bas needed for (?:" + enSite + " pain|pain (?:at|in) (?:the )?" + enSite + ")\\b", "iu"));
        expect(th).toMatch(new RegExp("ใช้เมื่อปวด(?:ที่)?" + thai.slice("ปวด".length), "u"));
        if (english === "eye pain") {
          expect(en).not.toMatch(/\b(?:left|right|both|bilateral)\b/iu);
          expect(th).not.toMatch(/ซ้าย|ขวา|ทั้งสอง|สองข้าง/u);
        }
        if (enSite === "left eye" || enSite === "right eye") {
          expect(en).not.toMatch(enSite === "left eye" ? /\b(?:right|both|bilateral)\b/iu : /\b(?:left|both|bilateral)\b/iu);
          expect(th).not.toMatch(enSite === "left eye" ? /ขวา|ทั้งสอง|สองข้าง/u : /ซ้าย|ทั้งสอง|สองข้าง/u);
        }
      }
      expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(enSite);
      expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain(thSite);
    }
    for (const [left, right] of [[a, b], [fresh(a.fhir), fresh(b.fhir)], [fresh(a.fhirNext), fresh(b.fhirNext)]]) {
      const combined = combineMultilingualDosages({ "en-US": left, "th-TH": right });
      expect(combined.ok).toBe(true);
      if (combined.ok) {
        for (const wire of [combined.fhir, combined.fhirNext]) {
          const member = importCanonicalCourse(fresh(wire)).stages[0].administrations[0];
          expect(member.syntax?.prn?.reason?.coding?.code).toBe(code);
          expect(hasUntranslatedText(wire, "en-US")).toBe(false);
          expect(hasUntranslatedText(wire, "th-TH")).toBe(false);
        }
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
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/\bas needed for itching(?: of| at| in| to)? (?:the )?left forearm\b/iu);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ใช้เมื่อคัน\s+บริเวณปลายแขนซ้าย/u);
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
    ["Infuse 25 mL/h IV", ""],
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
      expect(realizeInstructionGraph(graph, locale)).toContain(text);
      const row: FhirDosage = { ...tablet(), extension: [buildInstructionGraphExtension(graph)!] };
      const native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
      for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
        const saved = JSON.stringify(input);
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase())
          .toContain(text.toLowerCase());
        for (const standard of ["en", "th"]) {
          const formatted = formatSig(input, "long", { locale: standard, realizationMode: "normalized" });
          expect(formatted).toContain("140");
          expect(formatted).toContain("mmHg");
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
        const clock = locale === "en" && style === "long" ? "8:00 am" : "08:00";
        const clocks = /\d+:\d+(?::\d+)?(?:\s*[ap]m)?/giu;
        expect(text.match(clocks)).toEqual([clock, clock]);
        for (const direction of [leftDirections[0], rightDirections[0]]) {
          expect(direction).toMatch(dailyAtEight);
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
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("Within this stage: If the limit is exceeded: Contact the clinic");
        expect(th).toContain("ในขั้นตอนนี้: หากเกินขีดจำกัด: " + (translated ? "ติดต่อคลินิก" : "Contact the clinic"));
        expect(en.split("Contact the clinic")).toHaveLength(2);
        expect(th.split(translated ? "ติดต่อคลินิก" : "Contact the clinic")).toHaveLength(2);
      } else {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("If the limit is exceeded: Contact the clinic");
        expect(th).toContain("หากเกินขีดจำกัด: " + (translated ? "ติดต่อคลินิก" : "Contact the clinic"));
        expect(en).not.toMatch(/Across this course:|Within this stage:/u);
        expect(th).not.toMatch(/ตลอดแผนการใช้ยานี้:|ในขั้นตอนนี้:/u);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("selected state route and PRN wording audit", () => {
  it.each([
    { name: "คันช่องคลอด", locale: "en", coded: false, uncovered: false, text: "vaginal itching" },
    { name: "คันช่องคลอด", locale: "th", coded: false, uncovered: false, text: "คันช่องคลอด" },
    { name: "vaginal itching", locale: "th", coded: false, uncovered: false, text: "คันช่องคลอด" },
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
        if (fixture.display === "itching" || fixture.display === undefined)
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
            .not.toContain(locale === "en" ? "wound" : "แผล");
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
        : { text: "the dressing",
          ...(kind === "translated-target" ? { _text: translated("วัสดุปิดแผล") } : {}) };
      const source = course({ ...tablet(), asNeeded: true, asNeededFor: [
        { text: "Pain", _text: translated("ปวด"), coding: [pain],
          extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
            { url: "relationText", valueString: "around" }, { url: "target", valueCodeableConcept: target }
          ] }] }
      ] });
      const seed = JSON.stringify(source);
      for (const input of views(source)) {
        const before = JSON.stringify(input);
        for (const style of ["short", "long"] as const) {
          const thai = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
          expect(thai).toContain(kind === "registered-target" ? "รอบตาซ้าย"
            : kind === "translated-target" ? "รอบวัสดุปิดแผล" : "รอบ the dressing");
          expect(thai.match(/รอบ/gu)).toHaveLength(1);
        }
        expect(hasUntranslatedText(input, "th")).toBe(kind === "authored-target");
        expect(importCanonicalCourse(input).stages[0].administrations[0].asNeeded).toBe(true);
        scheduled(input);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(source)).toBe(seed);
    });

  describe("FULL621167 PRN locale and separate administration target", () => {
    it("keeps a reason supplied only by a qualified display translation", () => {
      const source = "Pain at the drain site", target = "ปวดบริเวณสายระบาย";
      for (const complete of [false, true]) {
        const base = withPrimitiveTranslation(undefined, "en", source);
        const coding = { system: SNOMED, code: "22253000",
          _display: complete ? withPrimitiveTranslation(base, "th", target) : base };
        for (const input of views(course({ ...tablet(), asNeeded: true, asNeededFor: [{ coding: [coding] }] }))) {
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(complete ? target : source);
          expect(hasUntranslatedText(input, "th")).toBe(!complete);
        }
      }
    });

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
            if (kind === "base") expect(th).not.toContain("ปวดบริเวณสายระบายเฉพาะที่");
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
            ...(kind === "translated-target" ? { _text: withPrimitiveTranslation(
              translated("วัสดุปิดแผลสีฟ้า"), "th-TH", "ผ้าปิดแผลสีน้ำเงิน") } : {}) };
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
          if (kind === "translated-target") {
            for (const style of ["short", "long"] as const) {
              const text = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
              expect(text).toContain("ผ้าปิดแผลสีน้ำเงิน");
              expect(text).not.toContain("วัสดุปิดแผลสีฟ้า");
            }
            expect(hasUntranslatedText(input, "th-TH")).toBe(false);
          }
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
  const independent = (row: FhirDosage): MultilingualDosageInput[] => {
    const course = importCanonicalCourse(fresh(row)), projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const clinical = (input: MultilingualDosageInput, unit = "tab") => {
    const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit });
    expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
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
          .toContain(unit === "clinic cycle" ? "1 clinic cycle" : style === "short" ? " / 1 วัน" : "2 เม็ดต่อวัน");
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
      expect(hasUntranslatedText(input, "en")).toBe(false);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/1 ?(?:FTU|fingertip unit)/u);
        expect(en).not.toContain("หน่วยปลายนิ้ว");
      }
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
      if (translated) expect(getPrimitiveTranslation(
        (member.amounts[0].quantity as FhirR6SimpleQuantity)._unit, "th")).toBe("ช้อนตวงยา");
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
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
    const row: FhirDosage = {
      extension: [buildInstructionGraphExtension(graph)],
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
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toThrow("The prescribed quantity per administration is missing or contains alternative doses. Select the applicable dose before calculating supply.");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain(translated ? wording : tail);
      expect(thai).toContain("ล้างมือถ้าระคายเคือง.");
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
  const forms = (wire: FhirDosage | FhirR6DosageInstruction): MultilingualDosageInput[] => {
    const course = importCanonicalCourse(fresh(wire)), projection = projectCanonicalCourse(course);
    return [fresh(wire), course, fresh(projection.fhir), fresh(projection.fhirNext)];
  };
  const clinical = (input: MultilingualDosageInput, unit = "mg", supplyUnit = unit) => {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit, id: "authored-quantity" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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

  it("flags an untranslated site restriction retained by the English provider", () => {
    const text = "ที่สายรัดเสียดสีผิวหนัง";
    const restriction = { url: "urn:ezmedicationinput:StructureDefinition:medication-body-site-restriction", extension: [
      { url: "relation", valueCode: "where" }, { url: "sourceText", valueString: text },
      { url: "predicateText", valueString: text.slice(3) }, { url: "predicateForm", valueCode: "raw" }
    ] };
    const concept = { text: "left knee", coding: [{ system: SNOMED, code: "82169009", display: "Left knee" }],
      extension: [restriction] };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...row("g"), site: { concept },
      route: { coding: [{ system: SNOMED, code: "6064005" }] } }] }] };
    for (const input of forms(wire)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(text);
      expect(hasUntranslatedText(input, "en")).toBe(true);
    }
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


describe("FULL621755 public audit and selected provider parity", () => {
  it("accepts a complete native-course literal in the public audit", () => {
    expect(hasUntranslatedText({ kind: "course", stages: [] }, "th")).toBe(false);
  });
  it.each(["code-only", "qualified", "translated"] as const)("audits the displayed route Coding: %s", mode => {
    const row: FhirDosage = { ...tablet(), route: { coding: [
      { system: SNOMED, code: "26643006" },
      ...(mode === "code-only" ? [] : [{ system: "urn:clinic:route", code: "clinic-oral",
        display: "By mouth using the clinic cup",
        ...(mode === "translated" ? { _display: withPrimitiveTranslation(undefined, "th", "ทางปากด้วยถ้วยของคลินิก") } : {}) }])
    ] } };
    const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (mode === "qualified") expect(text).toContain("By mouth using the clinic cup");
      if (mode === "translated") expect(text).toContain("ทางปากด้วยถ้วยของคลินิก");
      expect(hasUntranslatedText(input, "th")).toBe(mode === "qualified");
      expect(input).toStrictEqual(before);
    }
  });
  it.each([
    ["Pulse", "ชีพจร", false],
    ["pulse", "ชีพจร", false],
    ["CustomPulse", "CustomPulse", true]
  ] as const)("uses the provider measurement-name lookup consistently for %s", (name, expected, uncovered) => {
    const row = tablet();
    setDosageCondition(row, { kind: "measurement", name, operation: "gt", value: 100, unit: "bpm", text: name + " > 100 bpm" });
    const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "measurement", name, operation: "gt", value: 100, unit: "bpm" });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(expected + " > 100 bpm");
      expect(hasUntranslatedText(input, "th")).toBe(uncovered);
      expect(input).toStrictEqual(before);
    }
  });
});

import * as audit627701 from "../src";

describe("FULL6277018727 selected wording audits", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const tabletAtEight = () => ({
    method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: audit627701.FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const thai = (label: string) => audit627701.withPrimitiveTranslation(undefined, "th", label)!;
  function clinicalViews(source: audit627701.FhirR6DosageInstruction) {
    const saved = structuredClone(source);
    const all = [audit627701.importCanonicalCourse(fresh(source)),
      fresh(audit627701.toFhirR5Dosages(source)), fresh(source)];
    expect(source).toStrictEqual(saved);
    return all;
  }

  it("B06 credits only selected route wording when source labels coincide", () => {
    const display = "Intra-articular route", translated = "ฉีดเข้าข้อตามที่คลินิกระบุ";
    const coding = [{ system: "http://snomed.info/sct", code: "12130007", display, _display: thai(translated) }];
    const qualified = "Intra-articular route at the left knee";
    const complete = "ฉีดเข้าข้อเข่าซ้าย";
    for (const [route, text, missing] of [
      [{ text: display, coding }, display, true],
      [{ coding }, translated, false],
      [{ text: qualified, coding }, qualified, true],
      [{ text: qualified, _text: thai(complete), coding }, complete, false]
    ] as const) {
      const source = fresh({ step: [{ component: [{ route, doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }] }] }] });
      for (const input of clinicalViews(source)) {
        const saved = structuredClone(input);
        const preview = audit627701.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview).toContain(text);
        if (text !== translated) expect(preview).not.toContain(translated);
        expect(audit627701.hasUntranslatedText(input, "th")).toBe(missing);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B08 recognizes companion-only safety responses at each original policy scope", () => {
    const action = "โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป";
    for (const owner of ["member", "stage", "course"]) {
      const safety = { _ifExceeded: thai(action) };
      const member = { ...tabletAtEight(), ...(owner === "member" ? { safety } : {}) };
      const step = { component: [member], ...(owner === "stage" ? { safety } : {}) };
      const source = { step: [step], ...(owner === "course" ? { safety } : {}) };
      for (const input of clinicalViews(source)) {
        const saved = structuredClone(input);
        expect(audit627701.hasUntranslatedText(input, "en")).toBe(true);
        expect(audit627701.hasUntranslatedText(input, "th")).toBe(false);
        const course = audit627701.importCanonicalCourse(input), stage = course.stages[0];
        const first = stage.administrations[0];
        expect([first.safety, stage.safety, course.safety].map(Boolean))
          .toEqual([owner === "member", owner === "stage", owner === "course"]);
        const response = owner === "member" ? first.safety : owner === "stage" ? stage.safety : course.safety;
        expect(response?.ifExceeded).toBeUndefined();
        expect(audit627701.formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split(action))
          .toHaveLength(2);
        expect(audit627701.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(action))
          .toHaveLength(2);
        expect(audit627701.nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(input).toStrictEqual(saved);
      }
    }
    for (const _ifExceeded of [{ id: "annotation" }, thai("   ")]) {
      const component = { ...tabletAtEight(), safety: { _ifExceeded } };
      expect(audit627701.hasUntranslatedText({ step: [{ component: [component] }] }, "en")).toBe(false);
    }
    const fallback = { ...tabletAtEight(), safety: { _ifExceeded: thai(" "), ifExceeded: "Call the clinic" } };
    expect(audit627701.hasUntranslatedText({ step: [{ component: [fallback] }] }, "th")).toBe(true);
  });

  it("B09 audits companion-only directions without inferring a dose or schedule", () => {
    const label = "ใช้ขวดสีฟ้า";
    for (const input of clinicalViews({ step: [{ component: [{ _text: thai(label) }] }] })) {
      const before = structuredClone(input);
      expect(audit627701.hasUntranslatedText(input, "en")).toBe(true);
      expect(audit627701.hasUntranslatedText(input, "th")).toBe(false);
      for (const style of ["short", "long"] as const)
        expect(audit627701.formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toBe(label);
      const member = audit627701.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.text).toBeUndefined();
      expect(member.amounts ?? []).toStrictEqual([]);
      expect(member.schedule).toBeUndefined();
      expect(audit627701.nextDueDoses(input, query)).toStrictEqual([]);
      expect(input).toStrictEqual(before);
    }
    for (const _text of [{ id: "annotation" }, thai("   ")])
      expect(audit627701.hasUntranslatedText({ step: [{ component: [{ _text }] }] }, "en")).toBe(false);
    const regional = audit627701.withPrimitiveTranslation(thai(label), "en-GB", "Use the blue bottle");
    const wire = { step: [{ component: [{ _text: regional }] }] };
    expect(audit627701.hasUntranslatedText(wire, "en-GB")).toBe(false);
    expect(audit627701.formatSig(wire, "long", { locale: "en-GB", realizationMode: "normalized" }))
      .toBe("Use the blue bottle");
  });
});

import { cycleDayConstraintExtension as q628888Cycle } from "../src/fhir";

describe("FULL6288888445 supplied clinical language", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const daily = () => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const companion = (english: string, thai?: string) => {
    const first = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(first, "th", thai) : first;
  };
  function audit(wire: FhirR6DosageInstruction, translated: boolean) {
    const before = structuredClone(wire), native = importCanonicalCourse(wire);
    const saved = structuredClone(native);
    for (const input of [wire, native]) {
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
    }
    expect(wire).toStrictEqual(before);
    expect(native).toStrictEqual(saved);
    return native;
  }

  it("B03 prefers supplied whole reason then compatible Coding over stock itching", () => {
    for (const [language, whole, expected] of [
      ["en-US", undefined, "itchy skin"], ["en-US", "itching after washing", "itching after washing"],
      ["fr", undefined, "itching"]
    ] as const) {
      const reason = { text: "Itching of skin", coding: [{ system: SNOMED, code: "418363000", display: "Itching of skin",
        _display: withPrimitiveTranslation(undefined, language, language === "fr" ? "démangeaisons" : "itchy skin") }],
        ...(whole ? { _text: companion(whole) } : {}) };
      const wire: FhirDosage = fresh({ ...daily(), asNeeded: true, asNeededFor: [reason] });
      for (const input of [wire, importCanonicalCourse([wire])]) {
        const before = structuredClone(input);
        expect(formatSig(input, "short", en)).toContain("PRN " + expected);
        expect(formatSig(input, "long", en)).toContain(expected);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.syntax?.prn?.reason?.coding).toMatchObject(reason.coding[0]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B04 states the menstrual day-one definition once without hiding an independent restriction", () => {
    const definition = "Count the first day of menstruation as day 1";
    for (const dayOneSourceText of [definition + ".", definition]) for (const suffix of ["", ".", ". Only while bleeding."]) {
      const sourceText = definition + suffix;
      const modifier = q628888Cycle({ days: [2, 3, 4],
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
        dayOneEvent: { system: SNOMED, code: "769564007", display: "Onset of menstrual cycle (qualifier value)" },
        dayOneSourceText, sourceText, reason: "missing-or-unresolved-cycle-anchor" });
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...daily(), modifierExtension: [modifier] }] }] });
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].administrations[0].cycleDays).toMatchObject({
        days: [2, 3, 4], dayOneSourceText, sourceText });
      for (const input of [wire, native]) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", en);
        expect(text).toContain("On days 2-4 of the menstrual cycle");
        expect(text.split(definition)).toHaveLength(2);
        expect(text.split("Only while bleeding")).toHaveLength(suffix.includes("bleeding") ? 2 : 1);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B12 audits a separate bottle direction beside one tablet at 08:00", () => {
    const english = "Use the blue bottle", thai = "ใช้ขวดสีฟ้า";
    for (const translated of [false, true]) {
      const _text = companion(english, translated ? thai : undefined);
      const native = audit(fresh({ step: [{ component: [{ ...daily(), _text }] }] }), translated);
      const member = native.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      expect(formatSig(native, "long", en)).toContain(english);
      expect(formatSig(native, "long", th)).toContain(translated ? thai : english);
    }
    const retained = { step: [{ component: [{ ...daily(), text: "One tablet daily at 08:00; use the blue bottle" }] }] };
    expect(formatSig(retained, "long", th)).toContain("use the blue bottle");
    expect(hasUntranslatedText(retained, "th")).toBe(true);
    for (const text of ["One tablet daily at 08:00", "Take 1 tablet only while bleeding.", "Swallow whole"]) {
      const raw = { step: [{ component: [{ ...daily(), text }] }] };
      expect(formatSig(raw, "long", th)).toContain(text);
      expect(hasUntranslatedText(raw, "th")).toBe(true);
    }
    const generated = fresh(parseSig("Take 1 tablet daily at 08:00").fhirNext);
    expect(hasUntranslatedText(generated, "th")).toBe(false);
  });

  it("B13 audits the rescue-dose note without altering the four-administration cap", () => {
    const english = "Count rescue doses too", thai = "นับยาที่ใช้บรรเทาอาการด้วย";
    for (const translated of [false, true]) {
      const limit = { scope: "dosage" as const, valueInteger: 4, _text: companion(english, translated ? thai : undefined) };
      const native = audit({ safety: { doseLimit: [limit] }, step: [{ component: [daily()] }] }, translated);
      expect(native.safety?.limits?.[0]).toMatchObject({ scope: "dosage", count: 4 });
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
  });

  it("B14 audits a companion-only loading role on a two-tablet dose", () => {
    const english = "For the loading dose only", thai = "เฉพาะขนาดยาเริ่มต้น";
    for (const translated of [false, true]) {
      const type = { _text: companion(english, translated ? thai : undefined) };
      const native = audit({ step: [{ component: [{
        doseAndRate: [{ type, doseQuantity: { value: 2, unit: "tab" } }]
      }] }] }, translated);
      expect(native.stages[0].administrations[0].amounts?.[0]).toMatchObject({ role: type, quantity: { value: 2, unit: "tab" } });
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
    const ordered = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] };
    expect(hasUntranslatedText({ step: [{ component: [{ doseAndRate: [
      { type: ordered, doseQuantity: { value: 2, unit: "tab" } }
    ] }] }] }, "th")).toBe(false);
  });

  it("B15 audits the appointment start description without assigning a date", () => {
    const english = "At your next appointment", thai = "เมื่อถึงนัดครั้งถัดไป";
    for (const translated of [false, true]) {
      const start = { _text: companion(english, translated ? thai : undefined) };
      const native = audit({ step: [{ start, component: [daily()] }] }, translated);
      expect(native.stages[0].start).toMatchObject({ anchor: "unresolved", provenance: start });
      expect(native.stages[0].start?.displacement).toBeUndefined();
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
  });

  it("B16 audits the renal protocol description while retaining expression and reference precedence", () => {
    for (const translated of [false, true]) for (const detail of ["dose.value", "urn:clinic:renal-dose"]) {
      const doseExpression = { language: "text/fhirpath", ...(detail === "dose.value" ? { expression: detail } : { reference: detail }),
        _description: companion("See renal dosing protocol", translated ? "ดูแนวทางปรับขนาดยาตามการทำงานของไต" : undefined) };
      const native = audit({ step: [{ component: [{ doseAndRate: [{ doseExpression }] }] }] }, translated);
      expect(native.stages[0].administrations[0].amounts?.[0].expression).toEqual(doseExpression);
      for (const locale of [en, th]) expect(formatSig(native, "long", locale)).toContain(detail);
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
    ...external,
    formatDose: () => { calls.push("external amount"); return "1 cp"; }
  });
  expect(formatSig(input, "short", alternate)).toBe("1 tab 1x/d 08:00");
  expect(hasUntranslatedText(input, locale)).toBe(true);
  expect(calls).toEqual(["Thai long", "external long"]);
  registerSigLocalization({
    ...external, formatShort: () => { calls.push("external short"); return "1 cp par jour à 08:00"; }
  });
  expect(formatSig(input, "short", alternate)).toBe("1 cp par jour à 08:00");
  expect(hasUntranslatedText(input, locale)).toBe(false);
  expect(calls).toEqual(["Thai long", "external long", "external short"]);
  expect(input).toStrictEqual(before);
});

describe("translation scope on detached clinical directions", () => {
  const d = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  function check(extra: object, locale: string, expected: string, missing = false) {
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...d, ...extra }] }] });
    const saved = structuredClone(wire);
    for (const input of [wire, fresh(importCanonicalCourse(wire)), fresh(toFhirR5Dosages(wire))]) {
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(expected);
      expect(hasUntranslatedText(input, locale)).toBe(missing);
    }
    expect(wire).toStrictEqual(saved);
  }

  it("retains a syringe technique behind a generic oral route translation", () => {
    const oral = { system: SNOMED, code: "26643006" }, display = "Oral via an oral syringe";
    check({ route: { text: "oral", _text: tr("th", "ทางปาก"), coding: [{ ...oral, display }] } }, "th", display, true);
    for (const label of ["Oral route", display]) {
      check({ route: { _text: tr("en", label), coding: [oral] } }, "th", "รับประทาน", label === display);
      if (label === display) check({ route: { _text: tr("en", label), coding: [oral] } }, "th", display, true);
    }
  });

  it("follows the selected uncoded eye when localizing a generic eye label", () => {
    for (const text of ["right eye", "eye"]) {
      const result = parseSig("Instill 1 drop into the left eye daily", {
        siteCodeMap: { "left eye": { text, i18n: { en: "eye" } } }
      });
      const projected = projectCanonicalCourse(result.meta.canonical.course!);
      for (const site of [projected.fhir[0].site, projected.fhirNext.step![0].component![0].site?.concept]) {
        const selected = text === "eye" ? "left eye" : text;
        expect(site?.text).toBe(selected);
        expect(getPrimitiveTranslation(site?._text, "en")).toBe(selected);
      }
    }
  });

  it("preserves a shared numeric range for a dose override and distinct native endpoint labels", () => {
    const endpoint = (value: number, label: string) => ({ value, unit: "tablet", _unit: tr("en", label) });
    const wire: FhirDosage = fresh({ doseAndRate: [{ doseRange: {
      low: endpoint(1, "clinic tablet"), high: endpoint(2, "clinic tablets")
    } }] });
    const native = importCanonicalCourse(wire);
    for (const input of [wire, native, fresh(projectCanonicalCourse(native).fhirNext)]) {
      for (const custom of [false, true]) {
        const calls: unknown[] = [];
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized",
          i18n: { formatDose(dose) {
            calls.push(dose);
            return custom && typeof dose !== "string" && dose.range ? "clinic interval" : undefined;
          } } });
        expect(calls).toMatchObject([{ range: { low: 1, high: 2 } }]);
        if (custom) expect(text).toContain("clinic interval");
        else {
          expect(text).toContain("1 clinic tablet");
          expect(text).toContain("2 clinic tablets");
        }
      }
    }
  });

  it("keeps the translated technique only for equivalent route labels", () => {
    const text = "Oral route", display = "Oral via an oral syringe", th = "ให้ทางปากด้วยกระบอกป้อนยา";
    const oral = { system: SNOMED, code: "26643006", display: text };
    const local = { system: "urn:clinic", code: "po", display: text, _display: tr("th", th) };
    const qualified = { ...oral, _display: withPrimitiveTranslation(tr("en", display), "th", th) };
    for (const coding of [[oral, local], [qualified, { ...local, display, _display: undefined }]]) {
      check({ route: { text, coding } }, "th", th);
      check({ route: { text, coding: coding.slice().reverse() } }, "th", th);
    }
    const straw = { ...local, display: "Oral through a straw", _display: undefined };
    check({ route: { text, coding: [qualified, straw] } }, "th", straw.display, true);
  });

  it("translates the complete PRN finding even when the broad coding is shared", () => {
    const reason = (code: string, th: string, en?: string) => ({ asNeeded: true,
      asNeededFor: [{ _text: tr("th", th), coding: [{ system: SNOMED, code, _display: en && tr("en-GB", en) }] }] });
    check(reason("418363000", "คันแผล"), "en-GB", "as needed for wound itching");
    check(reason("418363000", "คัน"), "en-GB", "as needed for itching");
    const th = "ปวดตรงแผลผ่าตัด", en = "pain at the incision";
    check(reason("22253000", th, en), "en-GB", en);
    check(reason("22253000", th, en), "th", th);
    check(reason("22253000", th, "Pain"), "en-GB", th, true);
    for (const translation of ["Pain", en]) {
      const _text = withPrimitiveTranslation(tr("th", th), "en", translation);
      check({ asNeeded: true, asNeededFor: [{ _text, coding: [{ system: SNOMED, code: "22253000" }] }] },
        "en", translation === en ? en : th, translation !== en);
    }
  });

  it("keeps a waking-hours restriction and translates only literal recurrence units", () => {
    const repeat = { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day };
    const bid = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" };
    const en = "twice daily while awake", th = "วันละสองครั้งขณะตื่น";
    const timing = (label: string) => ({ repeat, code: { _text: tr("th", th),
      coding: [{ ...bid, _display: tr("en-GB", label) }] } });
    check({ timing: timing(en) }, "en-GB", en);
    check({ timing: timing("twice daily") }, "en-GB", th, true);
    for (const unit of ["fortnight", "weeks"]) {
      const startOffset = { value: 1, unit, _unit: tr("th", "ช่วงสองสัปดาห์") };
      check({ timing: { repeat: { ...repeat, periodUnit: FhirPeriodUnit.Month, startOffset } } },
        "th", unit === "weeks" ? "1 สัปดาห์" : "1 ช่วงสองสัปดาห์");
    }
  });

  it("recognizes ordered source fragments without admitting an independent direction", () => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast. " +
      "If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.");
    for (const input of [fresh(parsed.fhir), fresh(parsed.fhirNext), fresh(importCanonicalCourse(parsed.fhir))]) {
      const course = importCanonicalCourse(input);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      const member = course.stages[0].administrations[1];
      expect(member.patientInstruction).toContain("call the clinic");
      member.patientInstruction += "; Use the blue vial";
      expect(hasUntranslatedText(course, "en")).toBe(true);
    }
  });

  it("audits patient wording independently of a separate Thai graph", () => {
    const sourceText = "รับประทาน 1 เม็ด", patientInstruction = "Swallow with a full glass of water";
    const extension = [buildInstructionGraphExtension({ sourceText, sourceLocale: "th",
      actions: parseInstructionActions(sourceText) })!];
    check({ extension }, "th", sourceText);
    check({ extension, patientInstruction }, "th", patientInstruction, true);
    const th = "กลืนพร้อมน้ำหนึ่งแก้ว";
    check({ extension, patientInstruction, _patientInstruction: tr("th", th) }, "th", th);
  });

  it("audits a separate maximum against the amount renderer", async () => {
    const { registerSigLocalization } = await import("../src");
    const locale = "x-limit-cp", options = { locale };
    const registration = { locale, doseUnitLabels: { tab: { short: "cp", long: "comprimé" } }, formatShort: () => "1 cp" };
    const limited = { ...d, maxDosePerAdministration: { value: 2, unit: "tab" } };
    registerSigLocalization(registration);
    expect(formatSig(d, "short", options)).toBe("1 cp");
    expect(hasUntranslatedText(d, locale)).toBe(false);
    expect(formatSig(limited, "long", options)).toContain("2 tablets");
    expect(hasUntranslatedText(limited, locale)).toBe(true);
    registerSigLocalization({ ...registration, formatDose: dose => typeof dose === "string" ? dose : String(dose.value) + " cp" });
    expect(formatSig(limited, "long", options)).toContain("2 cp");
    expect(hasUntranslatedText(limited, locale)).toBe(false);
  });
});

describe("FULL6290763737 independent patient wording", () => {
  const translated = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  function views(component: FhirDosage) {
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [component] }] });
    return [wire, fresh(toFhirR5Dosages(wire)), importCanonicalCourse(wire)];
  }

  it("I01 does not let a shared dizziness label erase posture", () => {
    const order = (text: string): FhirR6DosageInstruction => fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      condition: [{ text, extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
          { url: "text", valueString: text }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "dizziness" }
          ] }
        ] }]
      }] }]
    }] }] });
    const standing = order("dizziness while standing"), seated = order("dizziness while seated");
    for (const [a, b] of [[standing, seated], [seated, standing]]) {
      expect(compareDosages(a, fresh(a)).status).toBe("equivalent");
      expect(compareDosages(a, b, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
      expect(compareDosages(a, b)).toMatchObject({
        status: "indeterminate", differences: [expect.objectContaining({ reason: "uncompared-modifier" })]
      });
    }
  });

  it("I06 keeps a landmark apart from a regional left-eye label", () => {
    const landmark = "left eye below the blue mark", whole = "ตาซ้ายใต้จุดสีฟ้า";
    for (const [text, label, expected] of [
      [landmark, undefined, landmark], [landmark, whole, whole],
      ["left eye", undefined, "ตาข้างซ้าย"], [undefined, undefined, "ตาข้างซ้าย"]
    ] as const) {
      const concept = { text, _text: label ? translated("th", label) : undefined,
        coding: [{ system: SNOMED, code: "1290031003", display: "Left eye",
          _display: translated("th-TH", "ตาข้างซ้าย") }] };
      for (const input of views(fresh({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        site: { concept }, timing: tablet().timing }))) {
        const before = structuredClone(input);
        for (const style of ["short", "long"] as const) {
          const view = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
          expect(view.split(expected)).toHaveLength(2);
          expect(view).toMatch(/1\s*หยด/u);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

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

  it("keeps the selected eye translation when a modifier provider declines with an empty string", () => {
    const stock = getInstructionActionLocaleAdapter("th");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: () => "" });
      const parsed = parseSig("Apply to the eye only", { siteCodeSelections: { canonical: "eye", resolution: {
        coding: { system: SNOMED, code: "1290031003" }, text: "left eye", i18n: { th: "ตาซ้าย" }
      } } });
      const wire = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [wire.fhir[0].site, wire.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.text).toBe("left eye only");
        expect(getPrimitiveTranslation(site?._text, "th")).toBe("ตาซ้ายเท่านั้น");
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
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
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: MultilingualDosageInput) => void) {
    const before = structuredClone(wire), native = importCanonicalCourse(wire), snapshot = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(native).toStrictEqual(snapshot);
    expect(wire).toStrictEqual(before);
  }

  it("keeps a local IV technique and a native oral technique behind stock route labels", () => {
    for (const translated of [false, true]) {
      const route = "ทางหลอดเลือดดำ", push = route + "แบบดันยา";
      const local = { system: "urn:clinic:route", code: "push", display: "IV push",
        ...(translated ? { _display: withPrimitiveTranslation(undefined, "th", push) } : {}) };
      const wire: FhirDosage = fresh({ ...infusion, timing: { repeat: daily }, route: {
        coding: [local], _text: withPrimitiveTranslation(undefined, "th", route)
      } });
      check(wire, input => {
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, th);
          expect(text).toContain(route);
          expect(text.split(translated ? push : "IV push")).toHaveLength(2);
        }
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      });
    }
    const syringe = "ให้ทางปากด้วยกระบอกป้อนยา";
    const native = importCanonicalCourse({ ...dose, timing: { repeat: daily } });
    const member = native.stages[0].administrations[0];
    for (const text of ["oral", "by mouth with water"]) {
      member.route = { text, coding: [{ system: SNOMED, code: "26643006", display: "Oral route", i18n: { th: syringe } }] };
      expect(formatSig(native, "long", th)).toContain(text === "oral" ? syringe : text);
    }
  });

  it("retains a qualified day-one definition and consumes only the selected repeat count", () => {
    const qualified = "first day of full menstrual flow (not spotting)";
    const dayOneEvent = { system: SNOMED, code: "769564007", _display: labels(qualified, "วันแรกที่ประจำเดือนมา") };
    for (const tail of ["repeat for 3 cycles", "only while bleeding", "repeat for 4 cycles"]) {
      const modifier = q628888Cycle({ days: [2, 3, 4], cycles: 3,
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" }, dayOneEvent,
        sourceText: "On days 2–4 of the menstrual cycle, " + tail, reason: "missing-or-unresolved-cycle-anchor" });
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [
        { ...dose, timing: { repeat: daily }, modifierExtension: [modifier] }
      ] }] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        expect(text.split("3 cycles")).toHaveLength(2);
        if (tail !== "repeat for 3 cycles") expect(text).toContain(tail);
        expect(formatSig(input, "long", th)).toContain(qualified);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      });
    }
  });

  it("prefers the requested period-offset unit over its generic label", () => {
    const startOffset = { value: 2, code: "h", unit: "h", _unit: labels("elapsed hours") };
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [
      { ...dose, timing: { repeat: { ...daily, startOffset } } }
    ] }] });
    check(wire, input => {
      expect(formatSig(input, "long", { ...en, locale: "en-GB" })).toContain("2 elapsed hours");
      expect(formatSig(input, "long", th)).toContain("2 ชั่วโมง");
    });
  });

  it("audits the retained scalar when a Thai QD label covers only the cadence", () => {
    const source = "Once daily after returning home from dialysis";
    for (const label of ["วันละครั้ง", "วันละครั้งหลังกลับจากฟอกไต"]) {
      const code = { coding: [{ system: gts, code: "QD" }], text: source, _text: withPrimitiveTranslation(undefined, "th", label) };
      check(fresh({ ...dose, timing: { repeat: daily, code } }), input => {
        const incomplete = label === "วันละครั้ง";
        expect(formatSig(input, "long", th)).toContain(incomplete ? source : label);
        expect(hasUntranslatedText(input, "th")).toBe(incomplete);
      });
    }
  });

  it("uses an equivalent sibling translation of the preferred BID restriction", () => {
    const english = "Twice daily during waking hours", thai = "วันละสองครั้งเฉพาะเวลาตื่น";
    const standard = { system: gts, code: "BID", display: english };
    const local = { system: "urn:clinic", code: "awake", _display: labels(english, thai) };
    for (const coding of [[standard, local], [local, standard]]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...dose,
        timing: { code: { coding }, repeat: { ...daily, frequency: 2 } } }] }] });
      check(wire, input => {
        expect(formatSig(input, "long", th)).toContain(thai);
        expect(hasUntranslatedText(input, "th")).toBe(false);
        expect(formatSig(input, "long", en).toLowerCase()).toContain(english.toLowerCase());
      });
    }
  });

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
        const daytime = "2027-01-01T10:00:00Z";
        expect(nextDueDoses(input, { orderedAt: daytime, from: daytime, timeZone: "UTC", limit: 3 }))
          .toEqual(["2027-01-02T08:00:00+00:00"]);
      });
    }
  });

  it("I09 retains the clinic day-one rule when only its English companion is available", () => {
    const english = "First day of full menstrual flow (not spotting).";
    const thai = "วันแรกที่ประจำเดือนมาเต็มที่ (ไม่นับเลือดกะปริดกะปรอย)";
    for (const event of [{ system: "urn:clinic:cycle", code: "full-flow" }, { system: SNOMED, code: "769564007" },
      { system: SNOMED, code: "769564007", display: "วันแรกที่ประจำเดือนมา" }])
    for (const translated of [false, true]) {
      const dayOneEvent = { ...event, _display: labels(english, translated ? thai : undefined) };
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
    for (const translated of [false, true]) for (const repeated of [false, true]) {
      const coding = { ...iv, _display: labels(source, translated ? th : undefined) };
      const route = { coding: [coding], ...(repeated ? { text: iv.display } : {}) };
      const row = { ...infusion, route, timing: { repeat: daily } };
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
          .toContain("1" + (lowThai ? " ชั่วโมง" : unit) + "-2" + (highThai ? " ชั่วโมง" : unit));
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
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (value: MultilingualDosageInput) => void) {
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
          expect(text).toContain("2 administrations per day");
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

  it("I08 preserves a complete Time under a coded prohibition and localizes only plain BID", async () => {
    const { AdvicePolarity } = await import("../src");
    for (const [time, translation, expected] of [
      ["twice daily while awake", undefined, "twice daily while awake"],
      ["twice daily while awake", "วันละ 2 ครั้งเฉพาะเวลาตื่น", "วันละ 2 ครั้งเฉพาะเวลาตื่น"],
      ["BID", undefined, "วันละ 2 ครั้ง"]
    ] as const) {
      const sourceText = "Do not take " + time;
      const graph: CanonicalInstructionGraph = fresh({
        sourceText, sourceLocale: "en", actions: [{
          force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
          predicate: { lemma: "take", display: "Take", semanticClass: "administration", i18n: { th: "รับประทาน" } },
          args: [{ role: AdviceArgumentRole.Time, text: time, coding: { system: gts, code: "BID" },
            ...(translation ? { i18n: { th: translation } } : {}) }],
          span: { start: 0, end: sourceText.length }, sourceText
        }]
      });
      const before = structuredClone(graph);
      const english = realizeInstructionGraph(graph, "en", { preferSourceText: false })!.toLowerCase();
      // A complete same-language negation owns its original surface.
      expect(english).toBe(sourceText.toLowerCase());
      const action = { ...graph.actions[0], sourceText: "", span: { start: 0, end: 0 } };
      const structured: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [action] };
      const realized = realizeInstructionGraph(structured, "en", { preferSourceText: false })!.toLowerCase();
      expect(realized).toContain("do not take " + (time === "BID" ? "twice daily" : time));
      expect(realized.split("twice daily")).toHaveLength(2);
      expect(realizeInstructionGraph(structured, "th", { preferSourceText: false })!.split(expected)).toHaveLength(2);
      const thai = realizeInstructionGraph(graph, "th", { preferSourceText: false })!;
      expect(thai).toContain("ห้าม");
      expect(thai.split(expected)).toHaveLength(2);
      if (time === "BID") expect(thai).not.toContain("BID");
      expect(graph).toStrictEqual(before);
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

describe("FULL6294756902 selected directions and translation coverage", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
  const label = (english: string, thai?: string) => {
    const source = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(source, "th", thai) : source;
  };
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: typeof wire | ReturnType<typeof importCanonicalCourse>) => void) {
    const saved = structuredClone(wire), native = importCanonicalCourse(wire), prior = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(wire).toStrictEqual(saved);
    expect(native).toStrictEqual(prior);
  }

  it("FULL6300431421 I03 keeps waking hours beside a six-hour cadence", () => {
    const wording = "Every six hours while awake";
    const repeat = { frequency: 1, period: 6, periodUnit: FhirPeriodUnit.Hour };
    for (const qualified of [false, true]) {
      const coding = { system: gts, code: "Q6H", display: "Q6H",
        ...(qualified ? { _display: label(wording) } : {}) };
      const row = { ...dose, timing: { code: { coding: [coding] }, repeat } };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        check(wire, input => {
          expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence).toMatchObject(repeat);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, en);
            expect(text.split(wording)).toHaveLength(qualified ? 2 : 1);
            expect(text).toMatch(/\b(?:q6h|every 6 hours)\b/iu);
          }
          expect(hasUntranslatedText(input, "th")).toBe(qualified);
          const start = "2027-01-01T07:00:00Z";
          expect(nextDueDoses(input, { ...query, orderedAt: start, from: start, limit: 3 }))
            .toEqual(["07", "13", "19"].map(hour => "2027-01-01T" + hour + ":00:00+00:00"));
        });
      }
    }
  });

  it("FULL6300431421 I04 preserves the supervised-dose note beside a previous-phase offset", () => {
    const note = "Two hours after the final supervised dose of phase 1";
    const contextCode = { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event",
      code: "previous-phase-end" }] };
    for (const qualified of [false, true]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [
        { component: [{ ...dose, timing: { repeat: { count: 1 } } }] },
        { start: { contextCode, offsetDuration: { value: 2, unit: "h", code: "h" },
          ...(qualified ? { _text: label(note + ".") } : {}) },
          component: [{ ...dose, timing: { repeat: { count: 1 } } }] }
      ] });
      check(wire, input => {
        expect(importCanonicalCourse(input).stages[1].start).toMatchObject({
          anchor: "previous-phase-end", displacement: { value: 2, unit: "h" }
        });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, en);
          expect(text.split("2 hours after the end of the previous phase")).toHaveLength(2);
          expect(text.split(note)).toHaveLength(qualified ? 2 : 1);
        }
      });
    }
  });

  it("FULL6300431421 I15 retains the side of a local eye selection in exported translations", () => {
    const coding = { system: "urn:clinic:sites", code: "left-eye" };
    for (const thai of ["ตา", "ตาซ้าย", "บริเวณที่แพทย์ระบุ"]) {
      const parsed = parseSig("Instill 1 drop into the left eye daily", {
        siteCodeSelections: { canonical: "left eye", resolution: { text: "left eye", coding, i18n: { th: thai } } }
      });
      const projection = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0]).toMatchObject(coding);
        expect(site?.text).toBe("left eye");
        expect(getPrimitiveTranslation(site?._text, "th")).toBe(thai === "ตา" ? "ตาซ้าย" : thai);
      }
    }
  });

  it("FULL6300431421 B02 retains the whole left hand restriction when the modifier provider declines", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const row = { ...morning, site: { text: "left hand", _text: label("hand only"),
      coding: [{ system: SNOMED, code: "85562004", display: "Hand" }] } };
    const wire: FhirDosage = fresh(row);
    try {
      for (const accepted of [false, true]) {
        const calls: string[] = [];
        registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers(head, modifiers) {
          calls.push(head + " " + modifiers.join(" "));
          return accepted ? head + " alone" : "";
        } });
        check(wire, input => {
          calls.length = 0;
          const text = formatSig(input, "long", en);
          expect(text).toContain(accepted ? "left hand alone" : "left hand only");
          expect(calls).toContain("left hand only");
        });
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });

  it("keeps the waking restriction from a clinic label beside standard BID in either order", () => {
    const english = "Twice daily during waking hours";
    const bid = { system: gts, code: "BID" };
    const clinic = { system: "urn:clinic", code: "b2", _display: withPrimitiveTranslation(undefined, "en-GB", english) };
    for (const coding of [[bid, clinic], [clinic, bid]]) {
      const row = { ...dose, timing: { code: { coding }, repeat: { ...daily, frequency: 2 } } };
      const r6 = { step: [{ component: [row] }] };
      for (const input of [fresh(r6), fresh([row]), importCanonicalCourse(r6)]) {
        const before = structuredClone(input);
        expect(formatSig(input, "long", { ...en, locale: "en-GB" })).toContain(english);
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
        expect(formatSig(input, "long", th)).toContain(english);
        expect(hasUntranslatedText(input, "th")).toBe(true);
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence).toMatchObject({ frequency: 2 });
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("places the complete dose and rate inside their label and the separate warning outside", () => {
    const name = "For the loading dose only";
    const patientInstruction = "Do not drink alcohol while using this medication.";
    for (const type of [{ _text: withPrimitiveTranslation(undefined, "en", name) }, { text: name }]) {
      const row = { type, doseQuantity: { value: 100, unit: "mL" }, rateQuantity: { value: 25, unit: "mL/h" } };
      const wire = { step: [{ component: [{ doseAndRate: [row], patientInstruction }] }] };
      for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        for (const language of [en, th]) {
          const text = formatSig(input, "long", language);
          expect(text.split(name)).toHaveLength(2);
          expect(text).toMatch(/For the loading dose only \([^)]*?(?<![\d.])100\s*(?:mL|มล\.?|มิลลิลิตร)[^)]*?(?<![\d.])25 mL\/h\b[^)]*\)/);
          expect(text.split(patientInstruction.slice(0, -1))).toHaveLength(2);
          expect(text.indexOf("Do not drink")).toBeGreaterThan(text.indexOf(")", text.indexOf(name)));
        }
      }
    }
  });

  it("applies the loading qualification once to both volume and rate, or the rate alone", () => {
    const english = "For the loading dose only", thai = "เฉพาะขนาดยาเริ่มต้น";
    for (const paired of [false, true]) {
      const amount = { type: { _text: label(english, thai) }, rateQuantity: { value: 25, unit: "mL/h" },
        ...(paired ? { doseQuantity: { value: 100, unit: "mL" } } : {}) };
      const wire = { step: [{ component: [{ doseAndRate: [amount] }] }] };
      for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        for (const language of [en, th]) {
          const text = formatSig(input, "long", language);
          const role = language === en ? english : thai;
          expect(text.split(role)).toHaveLength(2);
          if (paired) {
            expect(text).toMatch(language === en ? /(?<![\d.,])100\s+mL(?![\p{L}/])/u
              : /(?<![\d.,])100\s+มิลลิลิตร(?![\p{L}/])/u);
            expect(text.indexOf(role)).toBeLessThan(text.indexOf("100"));
            expect(text.indexOf("100")).toBeLessThan(text.indexOf("25"));
          } else expect(text).not.toContain("100");
          expect(text).toContain("25 mL/h");
          expect(text).toMatch(/(?<![\d.,])25 mL\/h(?![\p{L}\d/])/u);
          expect(text.indexOf(role)).toBeLessThan(text.indexOf("25 mL/h"));
        }
      }
    }
  });

  it("keeps the central line when the Thai label supplies only the IV route", () => {
    const english = "intravenously through the central line", complete = "เข้าหลอดเลือดดำผ่านสายส่วนกลาง";
    const stock = { system: SNOMED, code: "47625008", display: "Intravenous route" };
    for (const thai of ["เข้าหลอดเลือดดำ", complete]) {
      for (const route of [{ text: english, _text: withPrimitiveTranslation(undefined, "th", thai), coding: [stock] },
        { coding: [{ ...stock, _display: label(english, thai) }] }]) {
        const row = { doseAndRate: [{ doseQuantity: { value: 100, unit: "mL" } }], route };
        const wire = { step: [{ component: [row] }] };
        for (const input of [fresh(wire), fresh([row]), importCanonicalCourse(wire)]) {
          const text = formatSig(input, "long", th);
          expect(text).toContain(thai === complete ? complete : english);
          expect(hasUntranslatedText(input, "th")).toBe(thai !== complete);
        }
      }
    }
  });

  it("selects the regional method display independently of the English renderer", () => {
    const _display = withPrimitiveTranslation(label("Use"), "en-GB", "Swallow slowly");
    for (const display of [undefined, "Use"]) for (const text of [undefined, "Swallow with water"]) {
      const row = { ...dose, method: { text, coding: [{ system: "urn:clinic", code: "use", display, _display }] } };
      for (const wire of [fresh(row), { step: [{ component: [row] }] }]) check(wire, input => {
        expect(formatSig(input, "long", { ...en, locale: "en-GB" })).toContain(text ?? "Swallow slowly");
        expect(formatSig(input, "long", en)).toContain(text ?? "Use");
      });
    }
  });

  it("audits literal start and end offsets while localizing known time units", () => {
    for (const key of ["startOffset", "endOffset"]) for (const unit of ["fortnight", "weeks"]) {
      const repeat = { ...daily, periodUnit: FhirPeriodUnit.Month, [key]: { value: 1, unit } };
      check({ step: [{ component: [{ ...dose, timing: { repeat } }] }] }, input => {
        expect(formatSig(input, "long", th)).toContain(unit === "weeks" ? "1 สัปดาห์" : "1 fortnight");
        expect(hasUntranslatedText(input, "th")).toBe(unit !== "weeks");
      });
    }
  });

  it("I02 keeps waking hours beside a regional stock BID translation", () => {
    for (const display of ["Twice daily during waking hours", "Twice daily", undefined]) {
      const coding = { system: gts, code: "BID", display,
        _display: withPrimitiveTranslation(undefined, "en-GB", "Twice daily") };
      const repeat = { ...daily, frequency: 2 };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...dose, timing: {
        code: { coding: [coding] }, repeat
      } }] }] });
      check(wire, input => {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence).toMatchObject(repeat);
        const text = formatSig(input, "long", { ...en, locale: "en-GB" }).toLowerCase();
        expect(text.match(/twice daily/gu)).toHaveLength(1);
        expect(text.split("during waking hours")).toHaveLength(display?.includes("waking") ? 2 : 1);
      });
    }
  });

  it("I03 keeps the final supervised dose at an elapsed two-day end", () => {
    const note = "At the end of the second day, after the final supervised dose";
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    for (const described of [true, false]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [morning],
        end: { contextCode, offsetDuration: { value: 2, code: "d", unit: "d" },
          ...(described ? { _text: label(note) } : {}) }
      }] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        expect(text).toContain("2 days after treatment start");
        expect(text.split(note)).toHaveLength(described ? 2 : 1);
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        const daytime = "2027-01-01T10:00:00Z";
        expect(nextDueDoses(input, { ...query, orderedAt: daytime, from: daytime }))
          .toEqual(["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
      });
    }
  });

  it("I04 keeps the supervised day-two opening when a successor limits its scope", () => {
    const note = "Start with the supervised dose";
    const start = { contextCode: { coding: [
      { system: "urn:ezmedicationinput:CodeSystem:course-phase-event", code: "treatment-day-start" }
    ] }, offsetDuration: { value: 1, code: "d", unit: "d" }, _text: label(note) };
    const evening = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["18:00:00"] } } };
    for (const successor of [true, false]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [
        { start, component: [morning] }, ...(successor ? [{ component: [evening] }] : [])
      ] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        expect(text).toContain(successor ? "1 day after the start of the first treatment day" : "From day 2 onward");
        expect(text.split(note)).toHaveLength(2);
        expect(text.indexOf(note)).toBeLessThan(text.indexOf("8:00 am"));
        if (successor) expect(text).toContain("6:00 pm");
        expect(importCanonicalCourse(input).stages[0].end).toBeUndefined();
      });
    }
  });

  it("I05 shares one appointment selection between independent left and right eye plans", async () => {
    const { setDosageAlternativeChoice } = await import("../src/dosage-course");
    const plans = (eye: string) => ["standard", "early", "late"].map((slot, index) => {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { repeat: { ...daily, count: 1, timeOfDay: [["08:00:00", "10:00:00", "16:00:00"][index]] } } };
      setDosageAlternativeChoice(row, index === 0 ? { groupId: eye, branchId: "standard" }
        : { groupId: eye, branchId: "clinic", nested: { groupId: "slot", branchId: slot } });
      return { ...row, site: { concept: { text: eye + " eye" } } };
    });
    for (const paired of [true, false]) {
      const component = [...plans("left"), ...(paired ? plans("right") : [])];
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component }] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        if (!paired) {
          expect(text).not.toContain(" only if ");
          expect(text).toContain("10:00 am");
          expect(text).toContain("4:00 pm");
          return;
        }
        expect(text.match(/Choose one: /gu)).toHaveLength(3);
        const prompt = text.match(/Choose one: \((\d+)\) or \((\d+)\) only if \((\d+)\) or \((\d+)\) or \((\d+)\) only if \((\d+)\)\./u);
        expect(prompt).not.toBeNull();
        const [, early, late, left, rightEarly, rightLate, right] = prompt!;
        expect([rightEarly, rightLate]).toEqual([early, late]);
        expect(new Set([early, late, left, right]).size).toBe(4);
        expect(text.match(/ only if /gu)).toHaveLength(2);
        for (const [parent, eye] of [[left, "left"], [right, "right"]]) {
          // Each clinic arm groups its two members under the parent.
          const prefix = "(" + parent + ") ((" + early + ") ";
          expect(text.split(prefix)).toHaveLength(2);
          const group = text.split(prefix)[1].split(".)")[0];
          const choices = group.split("(" + late + ") ");
          expect(choices).toHaveLength(2);
          expect(choices[0]).toContain("10:00 am");
          expect(choices[1]).toContain("4:00 pm");
          for (const choice of choices) {
            expect(choice.match(/\b(?:left|right) eye\b/giu)).toEqual([eye + " eye"]);
            expect(choice.match(/(?<![\d.])\d+(?:\.\d+)?\s+drops?\b/giu)).toEqual(["1 drop"]);
            expect(choice).not.toMatch(/\d\s*(?:drops?\s*)?(?:to|[-–])\s*\d/iu);
          }
        }
        for (const [slot, clock] of [["early", "10"], ["late", "16"]]) {
          const alternativeChoices = { left: "clinic", right: "clinic", slot };
          expect(nextDueDoses(input, { ...query, alternativeChoices })).toEqual(
            Array(2).fill("2027-01-01T" + clock + ":00:00+00:00"));
          const at = "2027-01-01T" + clock + ":00:00+00:00";
          const visits = nextDueDosesDetailed(input, { ...query, alternativeChoices });
          expect(visits).toHaveLength(2);
          expect(visits.map(dose => [dose.time, dose.administration.target?.text]))
            .toEqual(expect.arrayContaining([[at, "left eye"], [at, "right eye"]]));
        }
      });
    }
  });

  it("I15 keeps the dialysis-day companion behind a spelled-out stock QD concept", () => {
    const restriction = "once daily on dialysis days", thai = "วันละครั้งเฉพาะวันที่ฟอกไต";
    for (const translated of [false, true]) {
      const coding = { system: gts, code: "QD", display: "Once daily",
        _display: label(restriction, translated ? thai : undefined) };
      const timing = { repeat: daily, code: { text: "Once daily", coding: [coding] } };
      const wire: FhirDosage = fresh({ ...dose, timing });
      check(wire, input => {
        expect(formatSig(input, "long", en).toLowerCase().split(restriction)).toHaveLength(2);
        expect(formatSig(input, "long", th).split(translated ? thai : restriction)).toHaveLength(2);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      });
      const text = "After returning home from dialysis";
      const authored: FhirDosage = fresh({ ...dose, timing: { repeat: daily, code: { text, coding: [coding] } } });
      expect(formatSig(authored, "long", en).toLowerCase()).toContain(text.toLowerCase());
      expect(formatSig(authored, "long", en).toLowerCase()).not.toContain(restriction);
    }
  });

  it("I16 audits the sole companion on a dressing target independently of the topical site", () => {
    const english = "the dressing", thai = "วัสดุปิดแผล";
    for (const translated of [false, true]) {
      const target = { _text: label(english, translated ? thai : undefined) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{
        timing: { repeat: daily }, route: { coding: [{ system: SNOMED, code: "6064005" }] },
        method: { coding: [{ system: SNOMED, code: "738991002" }] },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        site: { extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
          { url: "relationText", valueString: "around" }, { url: "target", valueCodeableConcept: target }
        ] }] }
      }] }] });
      check(wire, input => {
        expect(importCanonicalCourse(input).stages[0].administrations[0].siteSpatialRelation?.targetConcept).toEqual(target);
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
        const site = formatSig(input, "long", en);
        expect(site).toContain("around the dressing");
        expect(site.match(/\baround\b/giu)).toHaveLength(1);
        for (const style of ["short", "long"] as const) {
          const thaiSite = formatSig(input, style, th);
          expect(thaiSite).toContain(translated ? "รอบวัสดุปิดแผล" : "รอบ the dressing");
          expect(thaiSite.match(/รอบ/gu)).toHaveLength(1);
        }
      });
    }
  });

  it("I17 distinguishes two identical dialysis restrictions from two stock labels", () => {
    for (const [text, missing] of [["Once daily on dialysis days", true], ["Once daily", false]] as const) {
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily,
        code: { text, coding: [{ system: gts, code: "QD", display: text }] } } });
      check(wire, input => {
        expect(formatSig(input, "long", en).toLowerCase()).toContain(text.toLowerCase());
        expect(hasUntranslatedText(input, "th")).toBe(missing);
      });
    }
  });

  it("B09 preserves the left-eye-only focus on a coding-only Eye selection", () => {
    for (const text of [undefined, "eye"]) {
      const parsed = parseSig("Apply to the left eye only", { siteCodeSelections: { canonical: "left eye",
        resolution: { ...(text ? { text } : {}), coding: { system: SNOMED, code: "81745001" }, i18n: { th: "ตา" } } } });
      const projected = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projected.fhir[0].site, projected.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0].code).toBe("81745001");
        expect(site?.text).toBe("left eye only");
        expect(getPrimitiveTranslation(site?._text, "th")).toBe("ตาซ้ายเท่านั้น");
      }
    }
  });

  it("B10 renders a whole tablet at bedtime and its explicit clock once in rich directions", () => {
    const action = parseSig("Swallow 1 tablet whole").fhir[0];
    const wire: FhirDosage = fresh({ ...action,
      timing: { repeat: { ...daily, when: ["HS"], timeOfDay: ["22:00:00"] } },
      additionalInstruction: [{ coding: [{ system: SNOMED, code: "21029003", display: "At bedtime" }] }]
    });
    check(wire, input => {
      for (const options of [en, th]) {
        const text = formatSig(input, "long", options);
        expect(text).toContain(options === en ? "whole" : "ทั้งเม็ด");
        expect(text.split(options === en ? "bedtime" : "ก่อนนอน")).toHaveLength(2);
        expect(text.split(options === en ? "10:00 pm" : "22:00")).toHaveLength(2);
      }
    });
  });

  it("B11 audits a literal milliliters endpoint independently of its shared UCUM code", () => {
    const amount = (value: number, unit: string) => ({ value, unit, code: "mL", system: "http://unitsofmeasure.org" });
    for (const unit of ["milliliters", "mL"]) {
      const doseRange = { low: amount(2, unit), high: amount(4, "mL") };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [
        { timing: { repeat: daily }, doseAndRate: [{ doseRange }] }
      ] }] });
      check(wire, input => {
        const range = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].range;
        expect(range).toMatchObject(doseRange);
        const text = formatSig(input, "long", th);
        expect(text).toContain("2 ถึง 4 มิลลิลิตร");
        expect(hasUntranslatedText(input, "th")).toBe(false);
      });
    }
  });

  it("B12 audits an event supplied only on the selected boundary Coding display companion", () => {
    const name = "First dressing change", thai = "การเปลี่ยนผ้าปิดแผลครั้งแรก";
    for (const [_display, missing] of [[label(name), true], [label(name, thai), false], [undefined, false]] as const) {
      const coding = { system: "urn:clinic:events", code: "change", _display };
      const wire: FhirR6DosageInstruction = fresh({ step: [{
        start: { contextCode: { coding: [coding] } }, component: [morning]
      }] });
      check(wire, input => {
        if (_display) expect(formatSig(input, "long", en)).toContain(name);
        if (_display && !missing) expect(formatSig(input, "long", th)).toContain(thai);
        expect(hasUntranslatedText(input, "th")).toBe(missing);
      });
    }
  });

  it("FULL6296828592 B06 retains reason wording without promoting it to a refused site Coding", () => {
    const result = parseSig("Apply 1 g to left forearm daily prn itching", {
      siteCodeMap: { "left forearm": {
        coding: { system: "urn:clinic:sites", code: "left-forearm" }
      } }
    });
    const prn = result.items[0].meta.canonical?.clauses[0].prn;
    expect(prn?.reason?.coding?.code).toBe("418363000");
    expect(prn?.reasons?.[0].i18n?.th).toBe("คัน");
    const projected = projectCanonicalCourse(result.meta.canonical.course!, { locale: "th" });
    for (const row of [projected.fhir[0], projected.fhirNext.step![0].component![0]]) {
      const focus = row.asNeededFor?.[0];
      expect(getPrimitiveTranslation(focus?._text, "th")).toBe("คัน");
      expect(focus?.coding?.[0].code).toBe("418363000");
      expect(focus?.coding?.[0].display).toBeUndefined();
      expect(focus?.coding?.[0]._display).toBeUndefined();
    }
    expect(prn?.reason?.coding?.i18n).toBeUndefined();
    expect(prn?.reasons?.[0].coding?.i18n).toBeUndefined();
  });

  it("FULL6296828592 B07 keeps only on the selected whole left eye without changing the clinic code", () => {
    const coding = { system: "urn:clinic:sites", code: "left-eye" };
    for (const text of ["left eye", "left eye only", "affected area"]) {
      const parsed = parseSig("Instill 1 drop into the left eye only daily", {
        siteCodeSelections: { canonical: "left eye", resolution: { coding, i18n: { en: text } } }
      });
      const projection = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0]).toMatchObject(coding);
        expect(site?.text).toBe("left eye only");
        expect(getPrimitiveTranslation(site?._text, "en")).toBe(text === "left eye" ? "left eye only" : text);
      }
    }
  });

  it.each([false, true])("FULL6296828592 I11 B10 retains syringe technique with generic route text %s", generic => {
    const english = "Oral via an oral syringe", thai = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const stock = { system: SNOMED, code: "26643006", display: "Oral route",
      _display: label("Oral route", "รับประทาน") };
    for (const translated of [false, true]) {
      const specific = { system: "urn:clinic:routes", code: "oral", display: english,
        ...(translated ? { _display: label(english, thai) } : {}) };
      for (const coding of [[stock, specific], [specific, stock]]) {
        const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily },
          route: { ...(generic ? { text: "oral" } : {}), coding } });
        check(wire, input => {
          expect(formatSig(input, "long", en).toLowerCase().split(english.toLowerCase())).toHaveLength(2);
          expect(formatSig(input, "long", th).split(translated ? thai : english)).toHaveLength(2);
          expect(hasUntranslatedText(input, "th")).toBe(!translated);
        });
      }
    }
  });

  it("FULL6296828592 B09 checks the actual short route text without a route code", () => {
    const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { text: "oral" } });
    check(wire, input => {
      const compact = formatSig(input, "short", th);
      expect(compact).toMatch(/(?:^|\s)PO(?:\s|[.]|$)/u);
      expect(compact).not.toMatch(/\boral\b/iu);
      expect(formatSig(input, "long", th)).toContain("รับประทาน");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    });
  });

  it("FULL6296828592 B11 audits companion-only wording on the selected method", () => {
    for (const translated of [false, true]) {
      const local = { system: "urn:clinic:methods", code: "swallow",
        _display: label("Swallow without chewing", translated ? "กลืนโดยไม่เคี้ยว" : undefined) };
      const row = { ...dose, timing: { repeat: daily }, method: { coding: [local] } };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        check(wire, input => {
          expect(formatSig(input, "long", en).split("Swallow without chewing")).toHaveLength(2);
          const text = formatSig(input, "long", th);
          expect(text.split(translated ? "กลืนโดยไม่เคี้ยว" : "Swallow without chewing")).toHaveLength(2);
          if (translated) expect(text).not.toContain("Swallow without chewing");
          expect(hasUntranslatedText(input, "en")).toBe(false);
          expect(hasUntranslatedText(input, "th")).toBe(!translated);
        });
      }
    }
  });

  it("FULL6296828592 distinguishes an anchored daily clock from two positions in both languages", () => {
    for (const when of [EventTiming.Dinner, EventTiming["Before Sleep"]]) for (const frequency of [1, 2]) {
      const wire: FhirDosage = fresh({ ...dose, timing: {
        repeat: { ...daily, frequency, when: [when], timeOfDay: ["22:00:00"] }
      } });
      check(wire, input => {
        const english = formatSig(input, "long", en);
        const thai = formatSig(input, "long", th);
        expect(english).toContain(when === EventTiming.Dinner ? "dinner" : "bedtime");
        expect(thai).toContain(when === EventTiming.Dinner ? "อาหารเย็น" : "ก่อนนอน");
        expect(english.split("10:00 pm")).toHaveLength(2);
        expect(thai.split("22:00")).toHaveLength(2);
        expect(english.includes(" and at 10:00 pm")).toBe(frequency === 2);
        expect(thai.includes("และ เวลา 22:00")).toBe(frequency === 2);
      });
    }
  });

  it("B13 preserves the alternate scalar oral syringe technique behind a stock oral route", () => {
    const english = "Oral via an oral syringe", thai = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const stock = { system: SNOMED, code: "26643006", display: "Oral route" };
    const tagged = { ...stock, display: english, _display: withPrimitiveLanguage(undefined, "en") };
    for (const coding of [[tagged], [stock, { ...tagged, system: "urn:clinic:routes", code: "oral" }]]) {
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { coding } });
      check(wire, input => {
        expect(formatSig(input, "long", { ...en, locale: "en-GB" }).toLowerCase().split(english.toLowerCase()))
          .toHaveLength(2);
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      });
    }
    for (const translated of [false, true]) {
      const alternate = { system: "urn:clinic:routes", code: "oral", display: english,
        ...(translated ? { _display: label(english, thai) } : {}) };
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { coding: [stock, alternate] } });
      check(wire, input => {
        expect(formatSig(input, "long", en).toLowerCase().split(english.toLowerCase())).toHaveLength(2);
        expect(formatSig(input, "long", th)).toContain(translated ? thai : english);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      });
    }
    expect(hasUntranslatedText({ ...dose, timing: { repeat: daily }, route: { coding: [stock] } }, "th")).toBe(false);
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

describe("FULL6296828592 selected timing and instruction evidence", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
  const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
  const label = (english: string, thai: string) => withPrimitiveTranslation(
    withPrimitiveTranslation(undefined, "en", english), "th", thai);
  function inspect(wire: FhirR6DosageInstruction, test: (input: MultilingualDosageInput) => void) {
    const saved = structuredClone(wire);
    const native = importCanonicalCourse(wire), original = structuredClone(native);
    test(wire);
    test(native);
    expect(wire).toStrictEqual(saved);
    expect(native).toStrictEqual(original);
  }

  it("I02 keeps contact-lens removal beside the bedtime clock", () => {
    const english = "At bedtime after removing contact lenses", thai = "ก่อนนอนหลังถอดคอนแทคเลนส์";
    for (const mode of ["qualified", "bilingual", "plain"] as const) {
      const companion = withPrimitiveTranslation(undefined, "en-GB", mode === "plain" ? "At bedtime" : english);
      const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BED",
        _display: mode === "bilingual" ? withPrimitiveTranslation(companion, "th", thai) : companion };
      const component = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { code: { coding: [coding] }, repeat: { ...daily, timeOfDay: ["22:00:00"] } } };
      inspect(fresh({ step: [{ component: [component] }] }), input => {
        const text = formatSig(input, "long", { ...en, locale: "en-GB" });
        expect(text.match(/10:00 pm/giu)).toHaveLength(1);
        expect(text.toLowerCase().split(english.toLowerCase())).toHaveLength(mode === "plain" ? 1 : 2);
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"
        ]);
        const target = formatSig(input, "long", th);
        if (mode !== "plain") expect(target.split(mode === "bilingual" ? thai : english)).toHaveLength(2);
        expect(hasUntranslatedText(input, "th")).toBe(mode === "qualified");
      });
    }
  });

  const finalDose = "The final dose must be supervised", finalThai = "ให้ยาครั้งสุดท้ายภายใต้การดูแล";
  it("I03 keeps the selected supervision note beside a 48–72 hour range", () => {
    const hours = (value: number) => ({ value, code: "h", unit: "h", system: "http://unitsofmeasure.org" });
    for (const described of [true, false]) {
      const end = { contextCode, offsetRange: { low: hours(48), high: hours(72) },
        ...(described ? { _text: label(finalDose, finalThai) } : {}) };
      inspect(fresh({ step: [{ component: [morning], end }] }), input => {
        expect(importCanonicalCourse(input).stages[0].end?.displacementRange).toMatchObject({
          low: { value: 48, code: "h" }, high: { value: 72, code: "h" }
        });
        for (const [options, note, unit] of [[en, finalDose, "hours"], [th, finalThai, "ชั่วโมง"]] as const) {
          const text = formatSig(input, "long", options);
          expect(text).toContain("48 " + unit + " – 72 " + unit);
          expect(text.split(note)).toHaveLength(described ? 2 : 1);
        }
      });
    }
  });

  it("I04 retains supervision at a nominal upper limit with a dated successor", () => {
    const end = { contextCode, offsetDuration: { value: 3, code: "d", unit: "d" }, _text: label(finalDose, finalThai) };
    const next = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["18:00:00"],
      boundsPeriod: { start: "2027-01-02T18:00:00Z" } } } };
    for (const dated of [true, false]) {
      inspect(fresh({ step: [{ component: [morning], end }, ...(dated ? [{ component: [next] }] : [])] }), input => {
        for (const [options, note, limit] of [[en, finalDose, "up to 3 days"], [th, finalThai, "ไม่เกิน 3 วัน"]] as const) {
          const text = formatSig(input, "long", options);
          expect(text.includes(limit)).toBe(dated);
          expect(text.split(note)).toHaveLength(2);
          if (dated) expect(text.indexOf(limit)).toBeLessThan(text.indexOf(note));
        }
        if (dated) expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T18:00:00+00:00", "2027-01-03T18:00:00+00:00"]);
      });
    }
  });

  type Field = import("../src").FhirExtension;
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translated = (locale: string, text: string) => group("translation", code("locale", locale), str("text", text));
  function call(time?: Field, condition?: Field, inherited?: Field) {
    const frame = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 }, str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), translated("th", "คลินิก")),
      ...(inherited ? [inherited] : []), ...(time ? [time] : []));
    const relations = condition ? [group("graphRelation", code("kind", "if"), { url: "toActionIndex", valueInteger: 0 },
      condition)] : [];
    const row = { ...morning, extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), frame, ...relations)] };
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [row] }] });
    return [fresh([row]), wire, importCanonicalCourse(wire)];
  }
  for (const [id, source, partial, thai] of [
    ["Meal with a separate place and day restriction", "15 minutes before breakfast at home on dialysis days",
      "before breakfast at home", "15 นาทีก่อนอาหารเช้าที่บ้านเฉพาะวันที่ฟอกไต"],
    ["I08", "15 minutes before breakfast on dialysis days", "before breakfast", "15 นาทีก่อนอาหารเช้าเฉพาะวันที่ฟอกไต"],
    ["I09", "breakfast at home minus 15 minutes on dialysis days", "breakfast", "15 นาทีก่อนอาหารเช้าที่บ้านเฉพาะวันที่ฟอกไต"]
  ]) {
    it(id + " preserves the measured dialysis-day call when the translation gives only " + partial, () => {
      const before = code("relation", "before");
      for (const inherited of [true, false]) for (const label of ["อาหารเช้า", "15 นาทีก่อนอาหารเช้า", thai]) {
        const complete = label === thai;
        const time = group("argument", code("role", "time"), ...(inherited ? [] : [before]),
          str("text", source), str("normalized", "CM"), group("quantity", { url: "value", valueDecimal: 15 },
            str("unit", "min")), translated("en", partial), translated("th", label));
        for (const input of call(time, undefined, inherited ? before : undefined)) {
          const saved = structuredClone(input);
          const member = importCanonicalCourse(input).stages[0].administrations[0];
          const action = member.syntax!.instructionGraph!.actions[0];
          expect(action.predicate.lemma).toBe("call");
          expect(action.args[1]).toMatchObject({ normalized: "CM", text: source, quantity: { value: 15, unit: "min" } });
          expect(action.args[1].relation ?? action.relation).toBe(AdviceRelation.Before);
          const english = formatSig(input, "long", en), target = formatSig(input, "long", th);
          expect(english.toLowerCase().split(source)).toHaveLength(2);
          expect(target.split(complete ? thai : source)).toHaveLength(2);
          expect(english.match(/15/gu)).toHaveLength(1);
          expect(target.match(/15/gu)).toHaveLength(1);
          expect(hasUntranslatedText(input, "th")).toBe(!complete);
          expect(input).toStrictEqual(saved);
        }
      }
    });
  }

  it("B02 keeps the translated temperature observation and its live comparison", () => {
    const source = "temperature > 38 C measured orally", target = "อุณหภูมิที่วัดทางปาก";
    const companion = withPrimitiveTranslation({ id: "temperature-note" }, "th", target);
    const measurement = group("measurement", str("name", "temperature"), code("operation", "gt"),
      { url: "value", valueDecimal: 38 }, str("unit", "C"), { ...str("text", source), _valueString: companion });
    const condition = group("condition", code("role", "condition"), str("text", source), measurement);
    for (const input of call(undefined, condition)) {
      const original = structuredClone(input), course = importCanonicalCourse(input);
      const leaf = course.stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(leaf).toMatchObject({ measurement: { operation: "gt", name: "temperature", value: 38, unit: "C", text: source } });
      const text = formatSig(input, "long", th);
      expect(text.split(target)).toHaveLength(2);
      expect(text.match(/>\s*38\s*C/gu)).toHaveLength(1);
      expect(text).toMatch(/(?:^|[.!?]\s*)โทรติดต่อคลินิกถ้าอุณหภูมิที่วัดทางปาก\s*>\s*38\s*C(?:[.!?]|$)/u);
      expect(text).not.toContain("measured orally");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      const projected = projectCanonicalCourse(course);
      for (const row of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
        const graph = row.extension?.find(field => field.url.endsWith("medication-instruction-graph"));
        const predicate = graph?.extension?.find(field => field.url === "graphRelation")?.extension
          ?.find(field => field.url === "condition");
        const fields = predicate?.extension?.find(field => field.url === "measurement")?.extension;
        expect(fields?.find(field => field.url === "operation")?.valueCode).toBe("gt");
        expect(fields?.find(field => field.url === "value")?.valueDecimal).toBe(38);
        expect(fields?.find(field => field.url === "unit")?.valueString).toBe("C");
        expect(fields?.find(field => field.url === "text")).toMatchObject({ valueString: source, _valueString: companion });
      }
      expect(input).toStrictEqual(original);
    }
  });

  it("B05 preserves the separate after-breakfast trigger on a stock driving warning", async () => {
    const { AdviceModality, AdvicePolarity } = await import("../src");
    const effect = "May cause drowsiness", drive = "do not drive or operate machinery";
    for (const trigger of ["time", "plain", "measurement", "qualified"]) {
      const guard = trigger === "qualified" ? "If affected when standing" : "If affected";
      const sourceText = effect + ". " + guard + ", " + drive;
      const start = sourceText.indexOf(guard);
      const measured = trigger === "measurement" || trigger === "qualified";
      const timed = trigger === "time";
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText, actions: [{
        force: AdviceForce.Warning, modality: AdviceModality.May, polarity: AdvicePolarity.Affirm,
        predicate: { lemma: "cause", semanticClass: "effect" },
        args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", conceptId: "drowsiness" }],
        sourceText: effect, span: { start: 0, end: effect.length }
      }, {
        force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "drive", semanticClass: "activity" },
        args: [{ role: AdviceArgumentRole.Object, text: "or operate machinery", normalized: "or operate machinery" }],
        sourceText: drive, span: { start: sourceText.indexOf(drive), end: sourceText.length }
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 1, text: guard,
        span: { start, end: start + guard.length },
        condition: { role: AdviceArgumentRole.Condition, text: "affected",
          measurement: measured ? { kind: "measurement", name: "sbp", operation: "lt",
            value: 90, unit: "mmHg", text: "SBP < 90 mmHg" } : undefined },
        conditionTiming: timed ? { role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
          text: "breakfast", normalized: "CM", i18n: { en: "breakfast", th: "อาหารเช้า" } } : undefined }] };
      const row = { ...morning, additionalInstruction: [{ coding: [{ system: SNOMED, code: "418954008" }] }], extension: [buildInstructionGraphExtension(graph)!] };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [row] }] });
      for (const input of [fresh([row]), wire, importCanonicalCourse(wire)]) {
        const before = structuredClone(input);
        const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(selected.actions[1].predicate.lemma).toBe("drive");
        expect(selected.relations![0].conditionTiming?.normalized).toBe(timed ? "CM" : undefined);
        const english = formatSig(input, "long", en).toLowerCase(), thai = formatSig(input, "long", th);
        expect(english.match(/drowsiness/gu)).toHaveLength(1);
        expect(english.match(/do not drive/gu)).toHaveLength(1);
        expect(english.split("do not drive or operate machinery")).toHaveLength(2);
        expect(english.match(/if affected/gu)).toHaveLength(1);
        expect(english.split("after breakfast")).toHaveLength(timed ? 2 : 1);
        expect(thai.match(/ง่วงซึม/gu)).toHaveLength(1);
        expect(thai.match(/ห้ามขับ/gu)).toHaveLength(1);
        expect(thai.split("ห้ามขับขี่ยานพาหนะหรือทำงานกับเครื่องจักร")).toHaveLength(2);
        expect(thai.match(/มีอาการ/gu)).toHaveLength(1);
        expect(thai.split("หลังอาหารเช้า")).toHaveLength(timed ? 2 : 1);
        if (measured) {
          if (trigger === "qualified") {
            expect(english).toContain("if affected when standing");
            expect(thai).toMatch(/(?:ขณะ|ตอน|เมื่อ)ยืน|when standing/iu);
          } else expect(english).toMatch(/\bif affected \(sbp < 90 mmhg\), do not drive or operate machinery/iu);
          expect(thai).toMatch(/ห้ามขับขี่ยานพาหนะหรือทำงานกับเครื่องจักรหากมีอาการ\(SBP < 90 mmHg\)/u);
          for (const label of [english, thai]) {
            expect(label.match(/90/g)).toHaveLength(1);
            expect(label).toMatch(/(?:<|less than|ต่ำกว่า|น้อยกว่า)\s*90/iu);
          }
        }
        if (timed) {
          expect(english).toContain("if affected after breakfast");
          expect(thai).toContain("มีอาการหลังอาหารเช้า");
        }
        expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B08 shares one early or late appointment at root and inside a plan in either order", async () => {
    const { setDosageAlternativeChoice } = await import("../src/dosage-course");
    const appointment = (nested: boolean) => ["early", "late"].map((slot, index) => {
      const member: FhirDosage = { ...dose,
        timing: { repeat: { ...daily, count: 1, timeOfDay: [index ? "16:00:00" : "10:00:00"] } } };
      const choice = { groupId: "slot", branchId: slot };
      setDosageAlternativeChoice(member, nested ? { groupId: "plan", branchId: "clinic", nested: choice } : choice);
      return member;
    });
    const standard: FhirDosage = { ...dose, timing: { repeat: { ...daily, count: 1, timeOfDay: ["08:00:00"] } } };
    setDosageAlternativeChoice(standard, { groupId: "plan", branchId: "standard" });
    for (const nestedFirst of [true, false]) {
      const plan = [standard, ...appointment(true)], direct = appointment(false);
      const component = nestedFirst ? [...plan, ...direct] : [...direct, ...plan];
      inspect(fresh({ step: [{ component }] }), input => {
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
          const at = "2027-01-01T" + hour + ":00:00+00:00";
          const due = nextDueDosesDetailed(input, { ...query, alternativeChoices: { plan: "clinic", slot } });
          expect(due).toHaveLength(2);
          expect(due.map(item => [item.time, item.administration.choice?.groupId,
            item.administration.choice?.branchId, item.administration.choice?.nested?.groupId,
            item.administration.choice?.nested?.branchId])).toEqual(expect.arrayContaining([
            [at, "slot", slot, undefined, undefined], [at, "plan", "clinic", "slot", slot]
          ]));
          expect(nextDueDoses(input, { ...query, alternativeChoices: { plan: "standard", slot } }))
            .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T" + hour + ":00:00+00:00"]);
        }
      });
    }
  });
});

describe("FULL6302684421 clinical meaning and translation", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const doseAndRate = [{ doseQuantity: { value: 1, unit: "tab" } }];
  const exact = { policy: { unknownContent: "exact" } } as const;
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { locale: "th", realizationMode: "normalized" } as const;
  function guarded(extension: import("../src").FhirR6Extension[]): FhirR6DosageInstruction {
    return fresh({ step: [{ component: [{ doseAndRate, timing: { repeat: daily },
      condition: [{ text: "Monitoring", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension }]
      }] }]
    }] }] });
  }

  it("I01 keeps a one-sided eye pain Coding uncertain even when both labels agree", () => {
    const order = (code?: string) => guarded([
      { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" },
      { url: "text", valueString: "eye pain" }, { url: "expected", valueBoolean: true },
      { url: "wording", extension: [
        { url: "role", valueCode: "condition" }, { url: "text", valueString: "eye pain" },
        ...code ? [{ url: "coding", valueCoding: { system: "urn:clinic:eye-pain", code } }] : []
      ] }
    ]);
    const left = order("left"), unspecified = order();
    const saved = structuredClone([left, unspecified]);
    for (const [a, b] of [[left, unspecified], [unspecified, left]]) {
      expect(compareDosages(a, b).status).toBe("indeterminate");
      expect(compareDosages(a, b, exact).status).toBe("different");
    }
    expect(compareDosages(left, order("left")).status).toBe("equivalent");
    expect(compareDosages(left, order("right")).status).toBe("different");
    expect([left, unspecified]).toStrictEqual(saved);
  });

  it("B05 accepts a complete registered operator but retains posture and the cutoff", () => {
    const order = (text: string, value = 90) => guarded([
      { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "SBP" },
      { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
      { url: "unit", valueString: "mmHg" }, { url: "text", valueString: text }
    ]);
    const symbol = order("SBP < 90 mmHg"), words = order("SBP below 90 mmHg");
    expect(compareDosages(symbol, words).status).toBe("equivalent");
    expect(compareDosages(words, symbol, exact).status).toBe("different");
    expect(compareDosages(order("standing SBP < 90 mmHg"), order("seated SBP < 90 mmHg")).status)
      .toBe("indeterminate");
    expect(compareDosages(order("SBP below 90 mmHg while standing"), symbol).status).toBe("indeterminate");
    expect(compareDosages(words, order("SBP < 100 mmHg", 100)).status).toBe("different");
  });

  it("I02 retains the scalar waking-hours restriction beside Q6H without changing its interval", () => {
    const repeat = { frequency: 1, period: 6, periodUnit: FhirPeriodUnit.Hour };
    const start = "2027-01-01T07:00:00Z";
    for (const display of ["Every 6 hours while awake", "Every 6 hours", "Q6H"]) {
      const qualified = display === "Every 6 hours while awake";
      const coding = [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "Q6H", display }];
      const row = { doseAndRate, timing: { repeat, code: { coding } } };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        for (const input of [wire, importCanonicalCourse(wire)]) {
          const saved = structuredClone(input);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, en);
            expect(text.split("while awake")).toHaveLength(qualified ? 2 : 1);
            expect(text).toMatch(/\b(?:q6h|every 6 hours)\b/iu);
            if (!qualified) expect(text.match(/\b(?:q6h|every 6 hours)\b/giu)).toHaveLength(1);
          }
          expect(hasUntranslatedText(input, "th")).toBe(qualified);
          expect(nextDueDoses(input, { orderedAt: start, from: start, timeZone: "UTC", limit: 3 }))
            .toEqual(["07", "13", "19"].map(hour => "2027-01-01T" + hour + ":00:00+00:00"));
          expect(input).toStrictEqual(saved);
        }
      }
    }
  });

  it("I12 retains laterality on anatomy labels and preserves an explicit non-anatomical label verbatim", () => {
    const coding = { system: "urn:clinic:sites", code: "left-eye" };
    for (const [text, thai, selected, translated] of [
      ["eye", "ตา", "left eye", "ตาซ้าย"],
      ["left eye", "ตาซ้าย", "left eye", "ตาซ้าย"],
      ["the specified target", "บริเวณที่แพทย์ระบุ", "the specified target", "บริเวณที่แพทย์ระบุ"]
    ]) {
      const parsed = parseSig("Instill 1 drop into the left eye daily", {
        siteCodeSelections: { canonical: "left eye", resolution: { text, coding, i18n: { th: thai } } }
      });
      const projection = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0]).toMatchObject(coding);
        expect(site?.text).toBe(selected);
        expect(getPrimitiveTranslation(site?._text, "th")).toBe(translated);
      }
    }
  });

  it("B09 recognizes a registered English whole rate without licensing its wording in Thai", () => {
    for (const unit of ["drops/min", "calibrated drops/min"]) {
      const rateQuantity = { value: 30, unit, code: "[drp]/min", system: "http://unitsofmeasure.org" };
      const amount = { doseQuantity: { value: 500, unit: "mL" }, rateQuantity };
      const row = { timing: { repeat: daily }, doseAndRate: [amount] };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        for (const input of [wire, importCanonicalCourse(wire)]) {
          expect(formatSig(input, "long", en)).toContain("30 " + unit);
          expect(hasUntranslatedText(input, "en")).toBe(unit !== "drops/min");
          expect(formatSig(input, "long", th)).toContain(unit);
          expect(hasUntranslatedText(input, "th")).toBe(true);
        }
      }
    }
  });
});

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
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
        .match(/(?<![\d.])500 mg\b/gu)).toHaveLength(1);
  });

  it.each(["1–2", "1-2", "1 to 2"])("keeps both bounds and the tablet unit with %s before the strength", count => {
    const parsed = parseSig("Take " + count + " (500 mg) tablets twice daily");
    const lower = { value: 1, unit: "tab" }, upper = { value: 2, unit: "tab" };
    expect(parsed.fhir[0].doseAndRate).toMatchObject([{ doseRange: { low: lower, high: upper } }]);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label.match(/(?<![\d.])500 mg\b/gu)).toHaveLength(1);
        expect(label).toContain(locale === "en" ? "1 to 2 tablets" : "1 ถึง 2 เม็ด");
        expect(label).toContain(locale === "en" ? "tablet" : "เม็ด");
      }
    }
  });
});

describe("Independent label coverage across imported orders", () => {
  const system = "http://snomed.info/sct";
  const english = { locale: "en-GB", realizationMode: "normalized" } as const;
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);

  it("audits a whole opening description independently from its event", () => {
    const text = "After the first dressing change", translated = "หลังจากเปลี่ยนผ้าปิดแผลครั้งแรก";
    for (const supplied of [false, true]) {
      const start = { text, contextCode: { text: "dressing change" },
        _text: supplied ? tr("th", translated) : undefined };
      const wire = { step: [{ start, component: [tablet] }] };
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain(supplied ? translated : text);
        expect(hasUntranslatedText(input, "th")).toBe(!supplied);
      }
    }
  });

  it("keeps the selected Thai eye and audits the separate corner placement", () => {
    const display = "Eye near the outer corner", thai = "บริเวณหางตา";
    for (const translated of [false, true]) {
      const concept = { text: "left eye", _text: tr("th", "ตาซ้าย"),
        coding: [{ system, code: "1290031003", display, _display: translated ? tr("th", thai) : undefined }] };
      const order = { step: [{ component: [{ site: { concept },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] }] }] };
      for (const input of [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))]) {
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text.match(/ตาซ้าย/gu)).toHaveLength(1);
        expect(text).toContain(translated ? thai : display);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
  });

  it("keeps placement and side together without repeating a complete eye label", () => {
    for (const display of ["Eye near the outer corner", "Left eye near the outer corner"]) {
      const concept = { text: "left eye", coding: [{ system, code: "1290031003", display }] };
      const order = { step: [{ component: [{ site: { concept },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] }] }] };
      for (const input of [order, importCanonicalCourse(order), toFhirR5Dosages(order)]) {
        const view = formatSig(input, "long", english);
        expect(view.match(/\bleft eye\b/gi)).toHaveLength(1);
        expect(view.match(/near the outer corner/gi)).toHaveLength(1);
        expect(view).toMatch(/\bleft eye\s*(?:\(\s*(?:eye\s+)?)?near the outer corner\b/i);
      }
    }
  });

  it("keeps a qualified thin layer application technique from the selected Coding", () => {
    const text = "Apply thinly with the supplied applicator";
    const order = { route: { coding: [{ system, code: "6064005" }] },
      additionalInstruction: [{ coding: [{ system, code: "420162004",
        display: "Apply thinly", _display: tr("en-GB", text) }] }] };
    expect(formatSig(order, "long", english).split(text)).toHaveLength(2);
    const stock = { ...order, additionalInstruction: [{ coding: [{ system, code: "420162004", display: "Apply thinly" }] }] };
    expect(formatSig(stock, "long", english)).toMatch(/a thin layer/i);
  });

  it("retains the loading qualification behind a stock role in either Coding order", () => {
    const loading = "เฉพาะขนาดยาเริ่มต้น";
    const role = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
      code: "ordered", _display: tr("th", "ที่สั่ง") };
    const local = { system: "urn:clinic", code: "loading", _display: tr("th", loading) };
    for (const coding of [[role, local], [local, role]]) {
      const wire = { step: [{ component: [{ doseAndRate: [{ type: { coding },
        rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
      for (const input of [wire, importCanonicalCourse(wire), toFhirR5Dosages(wire)]) {
        const view = formatSig(input, "long", { locale: "th" });
        expect(view.split(loading)).toHaveLength(2);
        expect(view).toContain("25 mL/h");
      }
    }
  });

  it("keeps the clinic route technique beside a stock translation of its qualified text", () => {
    const text = "by mouth using an oral syringe", full = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const coding = [{ system: "urn:clinic:routes", code: "local-1", display: text }];
    for (const label of ["ทางปาก", full]) {
      const route = { text, coding, _text: tr("th", label) };
      const liquid = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }], route };
      const wire = { step: [{ component: [liquid] }] };
      for (const input of [liquid, wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview).toContain(label);
        expect(preview.split(text)).toHaveLength(label === full ? 1 : 2);
        expect(hasUntranslatedText(input, "th")).toBe(label !== full);
        expect(importCanonicalCourse(input).stages[0].administrations[0].route?.coding).toMatchObject(coding);
      }
    }
  });

  it("audits the independent route display even when the graph covers the oral route", () => {
    const display = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const local = { system: "urn:clinic:routes", code: "local-1", display };
    const oral = { system, code: "26643006" };
    const graph = buildInstructionGraphExtension({ sourceText: "Take 5 mL by mouth", sourceLocale: "en",
      actions: parseInstructionActions("Take 5 mL") })!;
    for (const coding of [[oral], [oral, local], [local, oral]]) {
      const course = importCanonicalCourse({ doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }],
        route: { text: "by mouth", coding }, extension: [graph] });
      expect(formatSig(course, "long", { locale: "en", realizationMode: "normalized" }).includes(display))
        .toBe(coding.length > 1);
      expect(hasUntranslatedText(course, "en")).toBe(coding.length > 1);
    }
  });

  it("keeps a translated route technique when only the clinic display identifies the route", () => {
    const coding = [{ system: "urn:clinic", code: "local-1", display: "oral" }];
    const technique = "Oral via an oral syringe";
    const liquid = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }] };
    for (const translated of [true, false]) {
      const th = "ให้ทางปากโดยใช้กระบอกป้อนยา", en = tr("en", technique);
      const route = { text: "oral", coding, _text: translated ? withPrimitiveTranslation(en, "th", th) : en };
      const component = { ...liquid, route };
      for (const input of [component, { step: [{ component: [component] }] }]) {
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview).toContain(translated ? th : technique);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
  });

  it("retains a qualification before the stock symptom in normalized PRN metadata", () => {
    for (const name of ["Severe nausea", "Nausea after meals", "Nausea"]) {
      const coding = [{ system, code: "422587007", display: "Nausea" }];
      const symptom = { text: "Nausea", _text: tr("en", name), coding };
      const input = { ...tablet, asNeeded: true, asNeededFor: [symptom] };
      const { meta, fhir } = fromFhirDosage(input);
      expect(meta.normalized.prnReason?.text).toBe(name);
      expect(meta.normalized.prnReasons?.map(reason => reason.text)).toEqual([name]);
      expect(fhir.asNeededFor?.[0].coding).toEqual(coding);
      expect(fhir.asNeededFor?.[0].text).toBe("Nausea");
    }
  });

  it("preserves a technique beside a stock route scalar and audits its language", () => {
    for (const [code, text, en, th] of [
      ["26643006", "oral", "Oral via an oral syringe", "ให้ทางปากโดยใช้กระบอกป้อนยา"],
      ["47625008", "Intravenous route", "through the existing IV line", "ผ่านสายให้น้ำเกลือเดิม"]
    ]) {
      const base = code === "26643006" ? tablet : { doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }] };
      const untranslated = tr("en", en);
      for (const translated of [true, false]) {
        const route = { text, coding: [{ system, code, display: text }],
          _text: translated ? withPrimitiveTranslation(untranslated, "th", th) : untranslated };
        const order = { step: [{ component: [{ ...base, route }] }] };
        expect(formatSig(order, "long", { locale: "th" })).toContain(translated ? th : en);
        expect(hasUntranslatedText(order, "th")).toBe(!translated);
      }
    }
  });

  it("distinguishes independent translated condition labels behind a shared fallback", () => {
    const order = (text: string): FhirR6DosageInstruction => ({ step: [{ component: [{ ...tablet,
      condition: [{ code: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-condition", code: "expression" }] },
        _text: withPrimitiveTranslation(tr("fr", "Douleur"), "th", text),
        extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
          extension: [{ url: "predicate", extension: [{ url: "kind", valueCode: "state" },
            { url: "name", valueString: "pain" }, { url: "text", valueString: "pain" },
            { url: "expected", valueBoolean: true }] }] }] }]
    }] }] });
    const rest = order("ปวดขณะพัก"), motion = order("ปวดขณะเคลื่อนไหว");
    for (const [a, b] of [[rest, motion], [motion, rest]]) {
      expect(compareDosages(a, b).status).toBe("indeterminate");
      expect(compareDosages(a, b, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
      expect(compareDosages(a, structuredClone(a)).status).toBe("equivalent");
    }
  });

  it("gives custom formatters the standalone translated warning used by their default", () => {
    const order = { step: [{ component: [{ ...tablet, _patientInstruction:
      withPrimitiveTranslation(tr("fr", "Ne pas conduire"), "en-GB", "Avoid driving") }] }] };
    const seen: string[] = [];
    const view = formatSig(order, "long", { ...english, i18n: { locale: "en-GB", inherit: "en",
      formatLong: ({ clause, defaultText }) => {
        expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
        expect(defaultText).toMatch(/\b1 tablet\b/u);
        seen.push(defaultText);
        return clause.patientInstruction ?? "missing";
      }
    } });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("Avoid driving");
    expect(view).toBe("Avoid driving");
  });
});

describe("Shared timing and selected wording on independent orders", () => {
  const snomed = "http://snomed.info/sct";
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const wording = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it("flags a retained PRN severity until the complete Thai reason is available", () => {
    const supplied = withPrimitiveTranslation(undefined, "en-GB", "Severe pain");
    const coding = [{ system: snomed, code: "22253000", display: "Pain" }];
    for (const thai of [undefined, "ปวด", "ปวดรุนแรง"]) {
      const reason = { text: "Pain", coding, _text: thai ? withPrimitiveTranslation(supplied, "th", thai) : supplied };
      const wire = { ...tablet, asNeeded: true, asNeededFor: [reason] };
      const course = importCanonicalCourse(wire);
      for (const input of [wire, course, fresh(projectCanonicalCourse(course).fhirNext)]) {
        const missing = thai !== "ปวดรุนแรง";
        expect(wording(input, "th")).toContain(missing ? "Severe pain" : "ปวดรุนแรง");
        expect(hasUntranslatedText(input, "th")).toBe(missing);
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
      }
    }
  });

  it("covers a restated offset and translated event without hiding an independent qualifier", () => {
    const display = "First dressing change", thai = "การเปลี่ยนผ้าปิดแผลครั้งแรก";
    const coding = { system: "urn:clinic:events", code: "change", display,
      _display: withPrimitiveTranslation(undefined, "th", thai) };
    for (const note of ["", " if the wound is dry"]) {
      const start = { text: "2 days after " + display + note, contextCode: { coding: [coding] },
        offsetDuration: { value: 2, unit: "d", code: "d" } };
      const wire = { step: [{ start, component: [tablet] }] };
      for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        const th = wording(input, "th");
        expect(th).toContain(thai);
        expect(th).toContain("2 วัน");
        if (note) expect(th).toContain(note.trim());
        else expect(th).not.toContain(display);
        expect(hasUntranslatedText(input, "th")).toBe(!!note);
      }
    }
  });

  it("uses the translated event display only for a matching opening description", () => {
    const display = "First dressing change", thai = "การเปลี่ยนผ้าปิดแผลครั้งแรก";
    const coding = { system: "urn:clinic:events", code: "change", display,
      _display: withPrimitiveTranslation(undefined, "th", thai) };
    for (const text of [display, "After the first dressing change"]) {
      const start = { text, contextCode: { coding: [coding] } };
      const wire = { step: [{ start, component: [tablet] }] };
      for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        const th = wording(input, "th");
        expect(th).toContain(thai);
        if (text === display) expect(th).not.toContain(display);
        else expect(th).toContain(text);
        expect(hasUntranslatedText(input, "th")).toBe(text !== display);
      }
    }
  });

  it.each(["milliliters", "mL"])("checks the rendered Mix amount in %s", unit => {
    const sourceText = "Mix 10 " + unit;
    const frame = parseInstructionActions("Mix 10 mL")[0];
    frame.sourceText = sourceText;
    frame.span = { start: 0, end: sourceText.length };
    frame.args = [{ role: AdviceArgumentRole.Amount, text: "10 " + unit, quantity: { value: 10, unit } }];
    const wire = { ...tablet, extension: [buildInstructionGraphExtension({ sourceText, actions: [frame] })!] };
    const course = importCanonicalCourse(wire);
    for (const input of [wire, course, fresh(projectCanonicalCourse(course).fhirNext)]) {
      const th = wording(input, "th");
      expect(th).toContain("10 มิลลิลิตร");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("renders a supplied graph unit translation before the raw unit", () => {
    const sourceText = "Mix 10 milliliters";
    const frame = parseInstructionActions("Mix 10 mL")[0];
    frame.sourceText = sourceText;
    frame.span = { start: 0, end: sourceText.length };
    frame.args = [{ role: AdviceArgumentRole.Amount, text: "10 milliliters", quantity: { value: 10, unit: "milliliters",
      fieldMetadata: { unit: { _valueString: withPrimitiveTranslation(undefined, "th", "มิลลิลิตร") } } } }];
    const wire = { ...tablet, extension: [buildInstructionGraphExtension({ sourceText, actions: [frame] })!] };
    expect(wording(wire, "th")).toContain("10 มิลลิลิตร");
    expect(hasUntranslatedText(wire, "th")).toBe(false);
  });

  it("shows one explicit weekly allowance across the listed days and clock positions", () => {
    for (const count of [{ frequency: 1 }, {}]) {
      const input: FhirDosage[] = [{ ...tablet, timing: { repeat: { ...count, period: 2,
        periodUnit: FhirPeriodUnit.Week, dayOfWeek: ["mon", "thu"], timeOfDay: ["08:00:00", "20:00:00"] } } }];
      const en = wording(input), th = wording(input, "th");
      expect(en).toMatch(/2 weeks/i);
      expect(en).toMatch(/Monday.*Thursday/);
      expect(en).toMatch(/8:00 am.*8:00 pm/i);
      expect(th).toMatch(/08:00.*20:00/);
      expect(en).toMatch(/8:00 am or 8:00 pm/i);
      expect(th).toMatch(/08:00 หรือ 20:00/);
      expect(en).toMatch(/Monday or Thursday/i);
      expect(th).toMatch(/จันทร์.*หรือ.*พฤหัส/);
      const from = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-18T08:00:00+00:00"
      ]);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.frequency)
        .toBe("frequency" in count ? 1 : undefined);
      if ("frequency" in count) {
        expect(en).toMatch(/once every 2 weeks/i);
        expect(th).toMatch(/1 ครั้ง ทุก 2 สัปดาห์/);
      } else {
        expect(en).not.toMatch(/once/i);
        expect(th).not.toContain("1 ครั้ง");
      }
    }
  });

  it("keeps one weekly allowance across two times even on a single weekday", () => {
    const input: FhirDosage = { ...tablet, timing: { repeat: { frequency: 1, period: 1,
      periodUnit: FhirPeriodUnit.Week, dayOfWeek: ["mon"], timeOfDay: ["08:00:00", "20:00:00"] } } };
    expect(wording(input)).toMatch(/once weekly.*8:00 am or 8:00 pm.*Monday/i);
    expect(wording(input, "th")).toMatch(/สัปดาห์ละ 1 ครั้ง.*08:00 หรือ 20:00.*วันจันทร์/);
  });

  it("retains a coded knee and a separate placement in the same site", () => {
    const site = { text: "knee", coding: [{ system: snomed, code: "72696002", display: "over the incision" }] };
    const clause = fromFhirDosage({ ...tablet, site }, { locale: "en" });
    expect(clause.meta.canonical.clauses[0].site?.text).toMatch(/knee.*over the incision/i);
  });

  it("keeps the injection speed from a qualified Thai method until English covers it", () => {
    const speed = "ฉีดช้าๆ", slow = withPrimitiveTranslation(undefined, "th", speed);
    for (const label of [withPrimitiveTranslation(undefined, "th", "ฉีด"), slow,
        withPrimitiveTranslation(slow, "en", "Inject slowly")]) {
      const order = { method: { text: "Inject", _text: label }, doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }] };
      const course = importCanonicalCourse(order);
      for (const input of [order, course, fresh(projectCanonicalCourse(course).fhirNext)]) {
        expect(wording(input)).toContain(label === slow ? speed : getPrimitiveTranslation(label, "en") ?? "Inject");
        expect(hasUntranslatedText(input, "en")).toBe(label === slow);
        expect(wording(input, "th")).toContain(getPrimitiveTranslation(label, "th"));
        expect(hasUntranslatedText(input, "th")).toBe(false);
      }
    }
  });

  it.each(["Instill into the lower conjunctival sac", "Into the lower conjunctival sac, instill the drop"])(
    "keeps the selected placement on an ordinary instillation method %s", instruction => {
    const full = "หยอดลงในถุงเยื่อบุตาล่าง";
    const placement = withPrimitiveTranslation(undefined, "en-GB", instruction);
    for (const selected of [undefined, placement, withPrimitiveTranslation(placement, "th", "หยอด"),
        withPrimitiveTranslation(placement, "th", full)]) {
      const order = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        method: { text: "Instill", _text: selected } };
      const course = importCanonicalCourse(order);
      for (const input of [order, course, fresh(projectCanonicalCourse(course).fhirNext)]) {
        const en = wording(input, "en-GB");
        expect(en.match(/\bInstill\b/gi)).toHaveLength(1);
        expect(en).toContain("1 drop");
        expect(en.includes(instruction)).toBe(!!selected);
        const translated = getPrimitiveTranslation(selected, "th") === full;
        expect(wording(input, "th")).toContain(translated ? full : selected ? instruction : "หยอด");
        expect(hasUntranslatedText(input, "th")).toBe(!!selected && !translated);
      }
    }
  });

  it("retains the selected ear and the placement supplied for the canal", () => {
    for (const display of ["External auditory canal near the opening", "Entire external auditory canal"]) {
      const site = { text: "left ear", coding: [{ system: snomed, code: "181178004", display }] };
      const order = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }], site };
      const course = importCanonicalCourse(order);
      for (const input of [order, course, fresh(projectCanonicalCourse(course).fhirNext)]) {
        const en = wording(input);
        expect(en.match(/left ear canal/gi)).toHaveLength(1);
        if (display.includes("near")) {
          expect(en).toContain(display);
          expect(wording(input, "th")).toContain(display);
          expect(hasUntranslatedText(input, "th")).toBe(true);
        } else expect(en).not.toContain(display);
      }
    }
  });

  it("retains companion-only ratio units in the infusion preview", () => {
    const system = "http://unitsofmeasure.org";
    const en = "milliliters from the infusion bag", th = "มิลลิลิตรจากถุงสารน้ำ";
    const supplied = withPrimitiveTranslation(undefined, "en", en);
    for (const _unit of [undefined, supplied, withPrimitiveTranslation(supplied, "th", th)]) {
      const rateRatio = { numerator: { value: 100, system, code: "mL", _unit },
        denominator: { value: 1, system, code: "h" } };
      const order = { step: [{ component: [{ doseAndRate: [{ rateRatio }] }] }] };
      for (const input of [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))]) {
        expect(wording(input, "th")).toContain("100 " + (!_unit ? "mL" : _unit === supplied ? en : th) + " / 1 h");
        expect(hasUntranslatedText(input, "th")).toBe(_unit === supplied);
      }
    }
  });

  it("keeps the qualified unit on a coded infusion rate visible to the language audit", () => {
    const en = "milliliters per hour at the pump outlet", th = "มิลลิลิตรต่อชั่วโมงที่ทางออกของปั๊ม";
    const supplied = withPrimitiveTranslation(undefined, "en", en);
    for (const _unit of [undefined, supplied, withPrimitiveTranslation(supplied, "th", th)]) {
      const rateQuantity = { value: 100, system: "http://unitsofmeasure.org", code: "mL/h", _unit };
      const doseAndRate = [{ doseQuantity: { value: 100, unit: "mL" }, rateQuantity }];
      const order = { step: [{ component: [{ doseAndRate }] }] };
      for (const input of [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))]) {
        expect(hasUntranslatedText(input, "th")).toBe(_unit === supplied);
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(wording(input)).toContain("100 " + (_unit ? en : "mL/h"));
        expect(wording(input, "th")).toContain("100 " + (!_unit ? "mL/h" : _unit === supplied ? en : th));
      }
    }
  });

  it("retains the unevaluated rate expression beside its selected description", () => {
    const en = "Use adjusted body weight for the loading infusion";
    const th = "ใช้น้ำหนักตัวที่ปรับแล้วสำหรับขนาดยาเริ่มต้น";
    const label = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en-GB", en), "th", th);
    const rateExpression = { language: "text/fhirpath", expression: "infusionProtocol", _description: label };
    const doseAndRate = [{ doseQuantity: { value: 100, unit: "mL" }, rateExpression }];
    const order = { step: [{ component: [{ doseAndRate }] }] };
    for (const input of [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))]) {
      for (const [locale, label] of [["en-GB", en], ["th", th]]) {
        const text = wording(input, locale);
        expect(text.match(/infusionProtocol/g)).toHaveLength(1);
        expect(text).toContain(label);
      }
    }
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

  it("audits the selected literal repeat cycle unit", () => {
    for (const translated of [false, true]) {
      const unit = "สองสัปดาห์";
      const input = { repeatCycle: { value: 1, unit: "fortnight",
        _unit: translated ? withPrimitiveTranslation(undefined, "th", unit) : undefined }, step: [{ component: [tablet] }] };
      for (const view of [input, importCanonicalCourse(input)]) {
        expect(wording(view, "th")).toContain(translated ? unit : "fortnight");
        expect(hasUntranslatedText(view, "th")).toBe(!translated);
      }
    }
  });

  it("selects the qualified repeat unit for the requested wording locale", () => {
    const input = { repeatCycle: { value: 14, unit: "d", code: "d",
      _unit: withPrimitiveTranslation(undefined, "en-GB", "elapsed days") },
      step: [{ component: [tablet] }] };
    expect(wording(input, "en-GB")).toContain("14 elapsed days");
    expect(hasUntranslatedText(input, "th")).toBe(true);
    expect(hasUntranslatedText(input, "en-GB")).toBe(false);
    const plain = { ...input, repeatCycle: { value: 14, unit: "d", code: "d" } };
    expect(hasUntranslatedText(plain, "th")).toBe(false);
    const translated = { ...input, repeatCycle: { ...input.repeatCycle,
      _unit: withPrimitiveTranslation(input.repeatCycle._unit, "th", "วัน (นับตามเวลาจริง)") } };
    expect(wording(translated, "th")).toContain("14 วัน (นับตามเวลาจริง)");
    expect(hasUntranslatedText(translated, "th")).toBe(false);
  });

  it("keeps a generated phase anchor and the authored phase name together", () => {
    const member = () => ({ amounts: [{ quantity: { value: 1, unit: "tab" } }] });
    const projected = projectCanonicalCourse({ stages: [
      { administrations: [member()] },
      { start: { anchor: "previous-phase-next-day",
        contextCode: { text: "Follow-up phase", i18n: { th: "ระยะติดตาม" } } }, administrations: [member()] }
    ] });
    for (const wire of [projected.fhir, projected.fhirNext]) {
      const start = importCanonicalCourse(wire).stages[1].start;
      expect(start?.anchor).toBe("previous-phase-next-day");
      expect(start?.contextCode?.text).toBe("Follow-up phase");
      expect(start?.contextCode?.i18n?.th).toBe("ระยะติดตาม");
      expect(JSON.stringify(wire)).toContain("Follow-up phase");
      expect(JSON.stringify(wire)).toContain("ระยะติดตาม");
    }
  });

  it("joins a bedtime qualifier only to a single compatible daily clock", () => {
    const additionalInstruction = [{ coding: [{ system: snomed, code: "21029003", display: "Bedtime" }] }];
    const show = (timeOfDay: string[]) => wording([{ ...tablet, additionalInstruction, timing: {
      repeat: { frequency: timeOfDay.length, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay } } }]);
    expect(show(["22:00:00"])).toMatch(/bedtime at 10:00 pm/i);
    const noon = show(["12:00:00"]);
    expect(noon).not.toMatch(/bedtime at 12:00 pm/i);
    const pair = show(["10:00:00", "22:00:00"]);
    expect(pair).toMatch(/bedtime/i);
    expect(pair).toMatch(/10:00 am.*10:00 pm/i);
    expect(pair).not.toMatch(/bedtime at [0-9]/i);
    for (const times of [["12:00:00"], ["10:00:00", "22:00:00"], ["22:00:00"]]) {
      const preview = wording([{ ...tablet, additionalInstruction, timing: {
        repeat: { frequency: times.length, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: times } } }], "th");
      expect(preview.match(/ก่อนนอน/gu)).toHaveLength(1);
      if (times.length === 2) expect(preview).toMatch(/วันละ 2 ครั้ง เวลา 10:00, 22:00\. ก่อนนอน\.$/u);
      else if (times[0] === "12:00:00") expect(preview).toMatch(/วันละครั้ง เวลา 12:00\. ก่อนนอน\.$/u);
      else expect(preview).toMatch(/วันละครั้ง ก่อนนอน เวลา 22:00\.$/u);
    }
    for (const preview of [noon, pair]) {
      expect(preview.match(/bedtime/giu)).toHaveLength(1);
      expect(preview).not.toMatch(/at bedtime and (?:at )?\d/iu);
      expect(preview).toMatch(/(?:12:00 pm|10:00 am, 10:00 pm)\. At bedtime\.$/iu);
      expect(preview).not.toMatch(/\d[\d:]*\s*[ap]m\s*\(bedtime\)/iu);
    }
  });

  it("removes a prior morning dose within each choice and preserves a common evening clock", () => {
    const p = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 20:00 for 7 days, " +
      "then take 3 tablets at the same times every Monday except the morning dose");
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z",
      timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 4 };
    for (const input of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
      const course = importCanonicalCourse(input);
      const choices = course.stages[0].administrations.filter(member => member.choice);
      expect(choices).toHaveLength(2);
      const shared = course.stages[0].administrations.filter(member => !member.choice);
      expect(shared).toHaveLength(1);
      expect(shared[0].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(shared[0].amounts?.[0]?.quantity?.value).toBe(1);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("From 7 days after treatment start onward: ").slice(1)).toEqual([
        "Take 3 tablets orally at 8:00 pm on Monday; (1) Take 3 tablets orally 30 minutes before dinner on Monday; " +
        "(2) Take 3 tablets orally 1 hour after dinner on Monday."
      ]);
      expect(th.split("ตั้งแต่ 7 วันหลังเริ่มการรักษาเป็นต้นไป: ").slice(1)).toEqual([
        "รับประทานครั้งละ 3 เม็ด เวลา 20:00 ในวันจันทร์; (1) รับประทานครั้งละ 3 เม็ด ก่อนอาหารเย็น 30 นาที ในวันจันทร์; " +
        "(2) รับประทานครั้งละ 3 เม็ด หลังอาหารเย็น 1 ชั่วโมง ในวันจันทร์."
      ]);
      for (const [anchor, offset, dinner] of [["ACM", 30, "17:30"], ["PCM", 60, "19:00"]] as const) {
        const member = choices.find(item => item.schedule?.recurrence?.anchors?.some(event => event === anchor));
        expect(member?.schedule?.recurrence?.offset).toBe(offset);
        const choice = member!.choice!;
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected: string[] = [];
        for (const day of ["18", "25"]) for (const time of [dinner, "20:00"])
          expected.push("2027-01-" + day + "T" + time + ":00+00:00");
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, amounts: dose.administration.amounts?.map(amount => ({
            value: amount.quantity?.value, unit: amount.quantity?.unit
          }))
        }))).toEqual(expected.map(time => ({ time, amounts: [{ value: 3, unit: "tab" }] })));
      }
    }
  });
});

describe("C28 qualified clinical wording", () => {
  const tr = (lang: string, text: string) => withPrimitiveTranslation(undefined, lang, text);
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const en = { locale: "en-GB", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th-TH" };

  it("retains the selected dialysis occurrence at an end with no numeric displacement", () => {
    const end = { text: "After the second dialysis session",
      contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" } };
    const wire = fresh({ step: [{ component: [dose], end }] });
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const label = formatSig(input, "long", en);
      expect(label).toContain(end.text);
      expect(label.toLowerCase().split("dialysis session")).toHaveLength(2);
    }
  });

  it("preserves an appointment beside an independent translated note and audits both", () => {
    const display = "First dressing change", thai = "การเปลี่ยนผ้าปิดแผลครั้งแรก";
    const note = "เริ่มเมื่อพยาบาลยืนยัน";
    for (const translated of [false, true]) {
      const start = { text: "Start once the nurse confirms", _text: tr("th", note),
        contextReference: { reference: "Appointment/dressing", display,
          _display: translated ? tr("th", thai) : undefined } };
      const wire = fresh({ step: [{ component: [dose], start }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const label = formatSig(input, "long", th);
        expect(label).toContain(note);
        expect(label).toContain(translated ? thai : display);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
    const start = { text: display, _text: tr("th", thai),
      contextReference: { reference: "Appointment/dressing", display } };
    const wire = fresh({ step: [{ component: [dose], start }] });
    expect(formatSig(wire, "long", th)).not.toContain(display);
    expect(hasUntranslatedText(wire, "th")).toBe(false);
  });

  it("keeps a unit supplied only on the rate endpoints and prefers a localized unit", () => {
    for (const translated of [false, true]) {
      const thai = "มล./ชั่วโมง";
      const unit = tr("th", thai);
      const _unit = translated ? withPrimitiveTranslation(unit, "en", "mL/hour") : unit;
      const rateRange = { low: { value: 5, _unit }, high: { value: 10, _unit } };
      const wire = fresh({ step: [{ component: [{ doseAndRate: [{ rateRange }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", en)).toContain("5–10 " + (translated ? "mL/hour" : thai));
        expect(formatSig(input, "long", th)).toContain("5–10 " + thai);
      }
    }
  });

  it("keeps a qualified application method when an en-GB translation supplies just the verb", () => {
    const text = "Apply to intact skin only", complete = "Apply only on intact skin";
    for (const translated of [false, true]) {
      const bare = tr("en-GB", "Apply");
      const method = { text, _text: translated ? withPrimitiveTranslation(bare, "en", complete) : bare };
      const wire = fresh({ step: [{ component: [{ method, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", en).toLowerCase()).toContain((translated ? complete : text).toLowerCase());
        expect(hasUntranslatedText(input, "en-GB")).toBe(!translated);
      }
    }
  });

  it("matches complete registered product wording from either language", async () => {
    const { completeProductMethod } = await import("../src/locale-realization");
    expect(completeProductMethod("สระ", "Use shampoo", "en")).toBe(true);
    expect(completeProductMethod("Use shampoo", "สระ", "th")).toBe(true);
    expect(completeProductMethod("Use", "สระ", "th")).toBe(false);
    expect(completeProductMethod("สระ", "Use", "en")).toBe(false);
  });

  it("accepts a registered product method translation only for the whole unqualified product", () => {
    for (const text of ["Use shampoo", "Use shampoo on scalp only"]) {
      const method = { text, _text: withPrimitiveTranslation(undefined, "th", "สระ") };
      const row = { method, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
      const wire = { step: [{ component: [row] }] };
      for (const input of [[row], wire, importCanonicalCourse(wire)]) {
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai).toContain(text === "Use shampoo" ? "สระ" : "on scalp only");
        expect(hasUntranslatedText(input, "th")).toBe(text !== "Use shampoo");
      }
    }
  });

  it("accepts a translated bare method when no placement is supplied", () => {
    const method = { text: "Apply", _text: tr("th", "ทา") };
    const wire = fresh({ step: [{ component: [{ method, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] }] }] });
    expect(formatSig(wire, "long", th)).toContain("ทา");
    expect(hasUntranslatedText(wire, "th")).toBe(false);
  });

  it("retains an explicit IV route beside a separately translated line technique", () => {
    const iv = "ทางหลอดเลือดดำ", line = "ผ่านสายเดิม";
    for (const label of [line, iv + line]) {
      const route = { text: "Intravenous route", _text: tr("th", iv), coding: [
        { system: "urn:clinic:route", code: "line", display: "Via the existing line", _display: tr("th", label) }] };
      const wire = fresh({ step: [{ component: [{ route, doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const short = formatSig(input, "short", th);
        expect(short.split(iv)).toHaveLength(2);
        expect(short).toContain(line);
        expect(formatSig(input, "long", th)).toContain(line);
      }
    }
  });

  it("prefers complete Thai cycle-day wording over a stock regional onset", () => {
    const full = "วันแรกที่มีประจำเดือนเต็มที่ ไม่ใช่เลือดออกกะปริดกะปรอย";
    const english = tr("en", "first day of full menstrual flow (not spotting)");
    const _display = withPrimitiveTranslation(withPrimitiveTranslation(english, "th", full), "th-TH", "วันแรกที่ประจำเดือนมา");
    const dayOneEvent = { system: SNOMED, code: "769564007", display: "Onset of menstrual cycle (qualifier value)", _display };
    const course = importCanonicalCourse(dose);
    course.stages[0].administrations[0].cycleDays = { days: [2, 3, 4], dayOneEvent, reason: "cycle-day eligibility", sourceText: "" };
    for (const input of [fresh(projectCanonicalCourse(course).fhirNext), course]) {
      expect(formatSig(input, "long", th)).toContain(full);
      expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    }
  });

  it("audits independent wording on scalar, lower and upper treatment offsets", () => {
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    const hour = { unit: "h", code: "h", system: "http://unitsofmeasure.org" };
    const english = tr("en-GB", "elapsed hours");
    for (const _unit of [english, undefined, withPrimitiveTranslation(english, "th", "ชั่วโมงที่ผ่านไป")]) {
      const low = { ...hour, value: 2 }, high = { ...hour, value: 4 };
      for (const offset of [{ offsetDuration: { ...low, _unit } },
        { offsetRange: { low: { ...low, _unit }, high } }, { offsetRange: { low, high: { ...high, _unit } } }]) {
        const wire = fresh({ step: [{ start: { contextCode, ...offset }, component: [dose] }] });
        expect(hasUntranslatedText(wire, "th")).toBe(_unit === english);
        if (_unit) expect(formatSig(wire, "long", en)).toContain("elapsed hours");
      }
    }
  });
});

describe("Qualified clinical wording across independent primitives", () => {
  const en = { locale: "en-GB", realizationMode: "normalized" as const };
  const th = { locale: "th-TH", realizationMode: "normalized" as const };
  const tr = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  const standard = { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" };
  const contextCode = { coding: [standard] };

  it.each(["en", "th", "empty"])("uses the selected header and the independent safety response (%s)", locale => {
    const header = "ใช้ขวดสีฟ้า", response = "โทรติดต่อคลินิก", source = "Call the clinic";
    const wire = { renderedInstruction: "Use the blue bottle", _renderedInstruction: tr("th", header),
      safety: { _ifExceeded: locale === "empty" ? { id: "meta" } :
        locale === "en" ? tr("en", source) : withPrimitiveTranslation(tr("en", source), "th", response) } };
    const course = importCanonicalCourse(fresh(wire));
    for (const input of [fresh(wire), course]) {
      for (const options of [{ locale: "th" }, th]) {
        const text = formatSig(input, "long", options);
        expect(text).toContain(header);
        expect(text).not.toContain(wire.renderedInstruction);
        expect(text.includes(source)).toBe(locale === "en");
        expect(text.includes(response)).toBe(locale === "th");
      }
      expect(hasUntranslatedText(input, "th")).toBe(locale === "en");
    }
    expect(projectCanonicalCourse(course).fhirNext).toMatchObject(wire);
  });

  it("prefers a named treatment over the generic anchor in either coding order", () => {
    const stock = { ...standard, display: "Start of Treatment" };
    const named = { system: "urn:clinic:phases", code: "init", display: "Start of induction" };
    for (const coding of [[stock, named], [named, stock]]) {
      const wire = { step: [{ component: [tablet()], start: { contextCode: { coding },
        offsetDuration: { value: 2, code: "d", unit: "d" } } }] };
      for (const input of [fresh(wire), importCanonicalCourse(fresh(wire))]) {
        expect(formatSig(input, "long", en)).toContain(named.display);
        expect(importCanonicalCourse(input).stages[0].start?.anchor).toBe("treatment-start");
      }
    }
  });

  it("retains only a matching Thai unit qualification without spaces", () => {
    for (const label of ["ชั่วโมงนับตามเวลาจริง", "นาทีนับตามเวลาจริง"]) {
      const start = { contextCode, offsetDuration: { value: 2, code: "h", unit: "h", _unit: tr("th", label) } };
      const wire = { step: [{ component: [tablet()], start }] };
      for (const input of [fresh(wire), importCanonicalCourse(fresh(wire))]) {
        const text = formatSig(input, "long", th);
        expect(text).toContain("2 ชั่วโมง");
        expect(text.includes(label)).toBe(label.startsWith("ชั่วโมง"));
        expect(importCanonicalCourse(input).stages[0].start?.displacement).toMatchObject({ value: 2, code: "h" });
      }
    }
  });

  it("preserves both explicit elapsed-day labels without moving either boundary", () => {
    const point = (value: number) => ({ contextCode,
      offsetDuration: { value, code: "d", unit: "d", _unit: tr("en-GB", "elapsed days") } });
    const wire = { step: [{ component: [tablet()], start: point(2), end: point(5) }] };
    for (const input of [fresh(wire), importCanonicalCourse(fresh(wire))]) {
      const text = formatSig(input, "long", en);
      expect(text).toContain("2 elapsed days");
      expect(text).toContain("5 elapsed days");
      const stage = importCanonicalCourse(input).stages[0];
      expect([stage.start?.displacement?.value, stage.end?.displacement?.value]).toEqual([2, 5]);
    }
  });

  it.each(["concept", "coding", "equivalent"])("skips a regional stock BID label for the full %s", kind => {
    const english = "Twice daily while awake", thai = "วันละสองครั้งเฉพาะเวลาตื่น";
    const labels = withPrimitiveTranslation(withPrimitiveTranslation(tr("en", english), "th", thai), "th-TH", "BID");
    const bid = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" };
    const code = kind === "concept" ? { coding: [bid], _text: labels } : kind === "coding" ?
      { coding: [{ ...bid, _display: labels }] } : { coding: [bid, { system: "urn:clinic", code: "awake", _display: labels }] };
    const row = { ...tablet(), timing: { ...tablet().timing, code } };
    for (const input of [fresh(row), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(fresh(row))]) {
      const text = formatSig(input, "long", th);
      expect(text).toContain(thai);
      expect(text).not.toContain(english);
      expect(hasUntranslatedText(input, th.locale)).toBe(false);
    }
  });

  it("uses a translated IV qualifier only when its source covers the supplied technique", () => {
    const source = "intravenously through the central line", thai = "เข้าหลอดเลือดดำผ่านสายส่วนกลาง";
    for (const [phrase, target] of [[source, thai], [source, "เข้าหลอดเลือดดำ"],
      ["intravenously through a peripheral line", "เข้าหลอดเลือดดำผ่านสายส่วนปลาย"]]) {
      const display = "Intravenous route", _display = withPrimitiveTranslation(tr("en", phrase), "th", target);
      const route = { text: display, _text: tr("en", source), coding: [{ system: SNOMED, code: "47625008", display, _display }] };
      const row = { doseAndRate: [{ doseQuantity: { value: 100, unit: "mL" } }], route };
      for (const input of [fresh(row), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(fresh(row))]) {
        expect(formatSig(input, "long", th)).toContain(target === thai ? thai : source);
        expect(hasUntranslatedText(input, th.locale)).toBe(target !== thai);
      }
    }
  });

  it.each([false, true])("requires whole wording for independent missed-dose advice (extended %s)", extended => {
    const display = extended ? "If you miss a dose, resume at the usual time the next day." : "the usual time";
    const coding = [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "usual-regimen-time", display }];
    const _text = withPrimitiveTranslation(tr("en", "at the usual time"), "th", "เวลาปกติ");
    const row = { ...tablet(), additionalInstruction: [{ coding, _text }] };
    for (const input of [fresh([row]), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(fresh(row))]) {
      expect(formatSig(input, "long", th)).toContain(extended ? display : "เวลาปกติ");
      expect(hasUntranslatedText(input, th.locale)).toBe(extended);
    }
  });
});

import * as ReviewC35 from "../src/index";
import * as ReviewC35Graph from "../src/instruction-graph-fhir";
import * as ReviewC35Translations from "../src/fhir-translations";

describe("C35 independent Time, warning and primitive wording", () => {
  const A = ReviewC35.AdviceArgumentRole, R = ReviewC35.AdviceRelation;
  const fresh = <T,>(value: T): T => structuredClone(value);
  const daily = { frequency: 1, period: 1, periodUnit: ReviewC35.FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, value: string) => ReviewC35.withPrimitiveTranslation(undefined, locale, value);
  function views(row: ReviewC35.FhirDosage) {
    const original = fresh([row]);
    const r6 = fresh(ReviewC35.toDosageDetails(original));
    const native = ReviewC35.importCanonicalCourse(r6);
    const projected = ReviewC35.projectCanonicalCourse(native);
    return [original, r6, native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function call(time: ReviewC35.AdviceArgument): ReviewC35.FhirDosage {
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication" },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }, time
      ]
    }] };
    return { extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
  }

  it("I06 keeps a measured lead on a complete Thai weekday label", () => {
    for (const label of ["ก่อน 08:00", "ก่อน 08:00 ทุกวันจันทร์", "15 นาทีก่อน 08:00 ทุกวันจันทร์"]) {
      const row = call({ role: A.Time, text: "08:00", normalized: "08:00", relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { th: label } });
      for (const input of views(row)) {
        for (const realizationMode of ["normalized", "roundtrip"] as const) {
          const text = ReviewC35.formatSig(input, "long", { locale: "th", realizationMode });
          expect.soft(text, label).toMatch(/15\s*นาที/u);
          expect.soft(text, label).toMatch(/15\s*นาที\s*ก่อน\s*08:00/u);
          expect.soft(text.match(/15\s*นาที/gu) ?? [], label).toHaveLength(1);
          expect.soft(text).toContain("08:00");
          if (label.includes("วันจันทร์")) expect.soft(text).toContain("วันจันทร์");
        }
      }
    }
  });

  it("M05 uses a complete translated cadence and retains an untranslated restriction", () => {
    const source = "15 minutes before 08:00 every day";
    for (const label of ["ก่อน 08:00 ทุกวัน", "ก่อน 08:00", "ก่อน 08:00 ทุก 2 วัน"]) {
      const row = call({ role: A.Time, text: source, normalized: "08:00", relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { th: label } });
      for (const input of views(row)) {
        const text = ReviewC35.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (label.endsWith("ทุกวัน")) {
          expect.soft(text).toMatch(/15\s*นาที/u);
          expect.soft(text).toMatch(/15\s*นาที\s*ก่อน\s*08:00/u);
          expect.soft(text).toContain("ทุกวัน");
          expect.soft(text).not.toContain("every day");
        } else expect.soft(text).toContain(source);
        expect.soft(text.match(/08:00/gu) ?? []).toHaveLength(1);
      }
    }
  });

  it("I07 observes explicit, spanned and independently supplied round ownership", () => {
    const sourceText = "Rinse 10 mL before 08:00";
    for (const binding of ["absent", "index", "span", "empty", "disjoint"] as const) {
      const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
        force: ReviewC35.AdviceForce.Instruction, predicate: { lemma: "rinse", semanticClass: "cleanse" },
        sourceText, span: { start: 0, end: sourceText.length }, args: [
          { role: A.Amount, text: "10 mL", quantity: { value: 10, unit: "mL" } },
          { role: A.Time, relation: R.Before, text: "08:00", normalized: "08:00:00" }
        ]
      }], ...(binding === "span" ? { primaryAdministrationSpan: { start: 0, end: 5 } } :
        binding === "disjoint" ? { primaryAdministrationSpan: { start: 50, end: 55 } } :
        binding === "index" ? { primaryOwnership: { administrationActionIndex: 0 } } :
        binding === "empty" ? { primaryOwnership: {} } : {}) };
      const row = { doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
        timing: { repeat: daily }, extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
      for (const [view, input] of views(row).entries()) {
        for (const clock of ["07:00", "09:00"]) {
          const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1,
            frequencyDefaults: { byFrequency: { "freq:1/d": [clock] }, byCode: { QD: [clock] } } };
          let due: string[] | undefined, error: unknown;
          try { due = ReviewC35.nextDueDoses(input, query); } catch (caught) { error = caught; }
          if (clock === "09:00" && (binding === "span" || binding === "index")) {
            expect.soft(error, JSON.stringify({ binding, view, clock })).toMatchObject({ code: "timing-required" });
          } else {
            expect.soft(error).toBeUndefined();
            expect.soft(due?.[0], JSON.stringify({ binding, view, clock })).toContain("T" + clock);
          }
        }
        const wire = ReviewC35.projectCanonicalCourse(ReviewC35.importCanonicalCourse(input)).fhir[0];
        const saved = ReviewC35Graph.parseInstructionGraphExtension(wire.extension);
        expect.soft(saved?.actions[0].args[1]).toMatchObject(graph.actions[0].args[1]);
        expect.soft(saved?.primaryOwnership).toEqual(graph.primaryOwnership);
      }
    }
  });

  it("I08 retains an authored driving trigger beside its independent Time", () => {
    for (const qualified of [false, true]) for (const timed of [false, true]) {
      const effect = "May cause drowsiness", drive = "do not drive or operate machinery";
      const guard = qualified ? "If affected when standing" : "If affected";
      const sourceText = effect + ". " + guard + ", " + drive;
      const start = sourceText.indexOf(guard);
      const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
        force: ReviewC35.AdviceForce.Warning, modality: ReviewC35.AdviceModality.May, polarity: ReviewC35.AdvicePolarity.Affirm,
        predicate: { lemma: "cause", semanticClass: "effect" },
        args: [{ role: A.Object, text: "drowsiness", conceptId: "drowsiness" }],
        sourceText: effect, span: { start: 0, end: effect.length }
      }, {
        force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
        predicate: { lemma: "drive", semanticClass: "activity" },
        args: [{ role: A.Object, text: "or operate machinery", normalized: "or operate machinery" }],
        sourceText: drive, span: { start: sourceText.indexOf(drive), end: sourceText.length }
      }], relations: [{ kind: R.If, toActionIndex: 1, text: guard, span: { start, end: start + guard.length },
        condition: { role: A.Condition, text: "affected" },
        ...(timed ? { conditionTiming: { role: A.Time, relation: R.After, text: "breakfast", normalized: "CM",
          i18n: { en: "breakfast", th: "อาหารเช้า" } } } : {}) }] };
      const row = { ...dose, timing: { repeat: daily },
        additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "418954008" }] }],
        extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
      for (const input of views(row)) {
        for (const locale of ["en", "th"]) {
          const text = ReviewC35.formatSig(input, "long", { locale, realizationMode: "normalized" });
          if (qualified) expect.soft(text, JSON.stringify({ qualified, timed, locale })).toContain("when standing");
          else expect.soft(text).not.toContain("when standing");
          if (timed) expect.soft(text).toContain(locale === "en" ? "breakfast" : "อาหารเช้า");
          expect.soft(text.match(locale === "en" ? /do not drive/giu : /ห้ามขับ/gu) ?? []).toHaveLength(1);
        }
      }
    }
  });

  it("M04 uses the registered Thai modifier through its declared regional fallback", () => {
    const original = ReviewC35.getInstructionActionLocaleAdapter("th");
    const seen: string[][] = [];
    ReviewC35.registerInstructionActionLocaleAdapter({ ...original, locale: "th-TH",
      bodySiteNominalModifiers: (head, modifiers) => {
        seen.push([head, ...modifiers]);
        return head + " เฉพาะตำแหน่งที่คลินิกระบุ";
      } });
    try {
      for (const translated of [false, true]) {
        const row = { ...dose, timing: { repeat: daily }, site: { text: "left eye only",
          ...(translated ? { _text: tr("th-TH", "ตำแหน่งตาที่แพทย์ระบุ") } : {}) } };
        const beforeCount = seen.length;
        for (const input of views(row)) {
          const text = ReviewC35.formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized" });
          expect.soft(text).toContain(translated ? "ตำแหน่งตาที่แพทย์ระบุ" : "เฉพาะตำแหน่งที่คลินิกระบุ");
        }
        if (!translated) expect.soft(seen.length).toBeGreaterThan(beforeCount);
      }
    } finally { ReviewC35.registerInstructionActionLocaleAdapter(original); }
  });

  it("M09 audits a site reference using its own language evidence", () => {
    const display = "แผลด้านซ้าย";
    for (const declared of [false, true]) {
      const sourceText = "Take 1 tablet daily";
      const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
        actions: [{ force: ReviewC35.AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "ingest" },
          sourceText, span: { start: 0, end: sourceText.length },
          args: [{ role: A.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } }] }],
        primaryOwnership: { administrationActionIndex: 0 } };
      const row = { ...dose, timing: { repeat: daily },
        siteReference: { reference: "BodyStructure/wound", display, ...(declared ? { _display: tr("en", "left wound") } : {}) },
        extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
      for (const input of views(row)) {
        const text = ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect.soft(text).toContain(declared ? "left wound" : display);
        expect.soft(ReviewC35.hasUntranslatedText(input, "en")).toBe(!declared);
      }
    }
  });

  it("M10 audits independent unit qualifiers on both recurrence offsets", () => {
    for (const field of ["startOffset", "endOffset"]) for (const mode of ["plain", "english", "translated"]) {
      const _unit = mode === "plain" ? undefined : mode === "english" ? tr("en-GB", "elapsed hours") :
        ReviewC35.withPrimitiveTranslation(tr("en-GB", "elapsed hours"), "th", "ชั่วโมงที่ผ่านไป");
      const row: ReviewC35.FhirR6DosageInstruction = { step: [{ component: [
        { ...dose, timing: { repeat: { ...daily, [field]: { value: 2, unit: "h", code: "h", ...(_unit ? { _unit } : {}) } } } }
      ] }] };
      const native = ReviewC35.importCanonicalCourse(fresh(row));
      for (const input of [row, native, fresh(ReviewC35.projectCanonicalCourse(native).fhirNext)]) {
        expect.soft(ReviewC35.hasUntranslatedText(input, "th"), field + mode).toBe(mode === "english");
        expect.soft(ReviewC35.hasUntranslatedText(input, "en-GB"), field + mode).toBe(false);
        if (mode !== "plain") expect.soft(ReviewC35.formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("elapsed hours");
      }
    }
  });

  it("M11 retains the explicit language of an independently named activity", () => {
    const text = "your weekly balance class";
    for (const declared of [false, true]) {
      const activity = { text, ...(declared ? { _text: ReviewC35Translations.withPrimitiveLanguage(undefined, "en") } : {}) };
      const row = { ...dose, timing: { repeat: { ...daily, extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
        extension: [{ url: "relation", valueCode: "before" }, { url: "activity", valueCodeableConcept: activity }]
      }] } } };
      for (const input of views(row)) {
        expect.soft(ReviewC35.hasUntranslatedText(input, "en-US"), String(declared)).toBe(!declared);
        expect.soft(ReviewC35.hasUntranslatedText(input, "th")).toBe(true);
        const retained = ReviewC35.importCanonicalCourse(input).stages[0].administrations[0]
          .schedule?.recurrence?.activityTiming?.[0].activity;
        expect.soft(retained?.sourceLocale).toBe(declared ? "en" : undefined);
        expect.soft(retained && Object.prototype.hasOwnProperty.call(retained, "sourceLocale")).toBe(declared);
        expect.soft(ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(text);
      }
    }
  });

  it("M17 keeps an unlabelled argument without a selected relation independent of its authored warning", () => {
    const sourceText = "Do not drive until reviewed";
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText,
      span: { start: 0, end: sourceText.length },
      args: [{ role: A.Condition, text: "", coding: { system: "urn:clinic:findings", code: "postural" } }]
    }] };
    for (const input of views({ extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] })) {
      const text = ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain(sourceText);
      expect(text).not.toContain("unspecified");
      expect(text).not.toContain("dizziness");
    }
  });

  it("M17 retains the original warning and audits its wording in default and replay previews", () => {
    const sourceText = "Do not drive until reviewed";
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Warning, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText,
      span: { start: 0, end: sourceText.length },
      args: [{ role: A.Condition, relation: R.If, text: "",
        coding: { system: "urn:clinic:findings", code: "postural" } }]
    }] };
    for (const input of views({ extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] })) {
      for (const locale of ["en", "th"]) for (const mode of ["default", "normalized", "roundtrip"] as const) {
        const options = mode === "default" ? { locale } : { locale, realizationMode: mode };
        const text = ReviewC35.formatSig(input, "long", options);
        expect.soft(text).toContain(sourceText);
        expect.soft(text).toContain(locale === "en" ? "if unspecified" : "ไม่ระบุค่า");
        expect.soft(text).not.toMatch(/dizziness|เวียนศีรษะ/iu);
      }
      expect.soft(ReviewC35.hasUntranslatedText(input, "en")).toBe(false);
      expect.soft(ReviewC35.hasUntranslatedText(input, "th")).toBe(true);
      expect.soft(ReviewC35.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
    }
  });

  it("M17 preserves a condition whose local coding has no supplied label", () => {
    const graph: ReviewC35.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: ReviewC35.AdviceForce.Instruction, polarity: ReviewC35.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, sourceText: "", span: { start: 0, end: 0 },
      args: [{ role: A.Condition, relation: R.If, text: "", coding: { system: "urn:clinic:findings", code: "postural" } }]
    }] };
    const row = { extension: [ReviewC35Graph.buildInstructionGraphExtension(graph)!] };
    for (const input of views(row)) {
      const text = ReviewC35.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect.soft(text).toMatch(/do not drive.*if.*unspecified/iu);
      expect.soft(text).not.toContain("dizziness");
      const thai = ReviewC35.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(thai).toContain("ไม่ระบุค่า");
      expect.soft(thai).not.toContain("เวียนศีรษะ");
      expect.soft(ReviewC35.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
    }
  });
});


import * as C35Provider from "../src/index";
import * as C35ProviderGraph from "../src/instruction-graph-fhir";

describe("C35 provider warning ownership", () => {
  const freshProvider = <T,>(value: T): T => structuredClone(value);
  function providerViews(graph: C35Provider.CanonicalInstructionGraph) {
    const row = { extension: [C35ProviderGraph.buildInstructionGraphExtension(graph)!] };
    const r5 = freshProvider([row]);
    const r6 = freshProvider(C35Provider.toDosageDetails(r5));
    const native = C35Provider.importCanonicalCourse(r6);
    const projection = C35Provider.projectCanonicalCourse(native);
    return [r5, r6, native, freshProvider(projection.fhir), freshProvider(projection.fhirNext)];
  }

  it.each(["selected", "registered", "unrelated"] as const)(
    "preserves the actual %s warning provider and its independent unknown If", provider => {
      const original = C35Provider.getInstructionActionLocaleAdapter("th");
      const translated = "ห้ามขับรถจนกว่าจะได้รับการทบทวน";
      const seen: Array<{ locale: string; predicate: string }> = [];
      if (provider !== "selected") C35Provider.registerInstructionActionLocaleAdapter({
        ...original, renderNegated: (input, words) => {
          seen.push({ locale: input.locale, predicate: input.frame.predicate.lemma });
          if (provider === "registered" && input.frame.predicate.lemma === "drive") return translated;
          return original.renderNegated(input, words);
        }
      });
      try {
        const sourceText = "Do not drive until reviewed";
        const graph: C35Provider.CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
          force: C35Provider.AdviceForce.Warning, polarity: C35Provider.AdvicePolarity.Negate,
          predicate: { lemma: "drive", semanticClass: "activity",
            ...(provider === "selected" ? { i18n: { th: "ขับรถจนกว่าจะได้รับการทบทวน" } } : {}) },
          sourceText, span: { start: 0, end: sourceText.length },
          args: [{ role: C35Provider.AdviceArgumentRole.Condition, relation: C35Provider.AdviceRelation.If,
            text: "", coding: { system: "urn:clinic:findings", code: "postural" } }]
        }] };
        for (const input of providerViews(graph)) {
          for (const mode of ["default", "normalized", "roundtrip"] as const) {
            const text = C35Provider.formatSig(input, "long",
              mode === "default" ? { locale: "th" } : { locale: "th", realizationMode: mode });
            expect.soft(text).toContain(provider === "unrelated" ? sourceText : "ห้ามขับรถจนกว่าจะได้รับการทบทวน");
            expect.soft(text).toContain("ไม่ระบุค่า");
            expect.soft(text).not.toContain("เวียนศีรษะ");
            if (provider !== "unrelated") expect.soft(text).not.toContain("until reviewed");
          }
          expect.soft(C35Provider.hasUntranslatedText(input, "th")).toBe(provider === "unrelated");
          expect.soft(C35Provider.importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
        }
        if (provider !== "selected")
          expect(seen.some(item => item.predicate === "drive" && item.locale === "th")).toBe(true);
      } finally {
        if (provider !== "selected") C35Provider.registerInstructionActionLocaleAdapter(original);
      }
    }
  );
});


import * as C39Api from "../src";
import { encodeR6SourceMetadata as c39Metadata, PARALLEL_COMPONENT_PHASE_ORIGIN_URL as c39PhaseOrigin } from "../src/dosage-course";

describe("C39 selected wording and condition obligations", () => {
  const daily = { frequency: 1, period: 1, periodUnit: C39Api.FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => C39Api.withPrimitiveTranslation(undefined, locale, text);
  const detached = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  function views(input: C39Api.FhirDosage | C39Api.FhirR6DosageInstruction) {
    const wire = detached(input), native = C39Api.importCanonicalCourse(wire);
    const projection = C39Api.projectCanonicalCourse(native);
    return [wire, native, detached(projection.fhir), detached(projection.fhirNext)];
  }
  const label = (input: Parameters<typeof C39Api.formatSig>[0], locale = "en") =>
    C39Api.formatSig(input, "long", { locale, realizationMode: "normalized" });

  it.each(["th", "en-GB"])("I01 retains the only supplied loading restriction in %s", locale => {
    const restriction = locale === "th" ? "เฉพาะขนาดยาเริ่มต้น" : "For the loading dose only";
    const order: C39Api.FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
        code: "ordered", _display: tr(locale, restriction) }] }, rateQuantity: { value: 25, unit: "mL/h" } }]
    }] }] };
    for (const input of views(order)) {
      const en = label(input);
      console.info("C39-I01", locale, en);
      expect.soft(en).toContain(restriction);
      expect.soft(en).toContain("25");
      expect.soft(label(input, locale)).toContain(restriction);
      const amount = C39Api.importCanonicalCourse(input).stages[0].administrations[0].amounts![0];
      expect(amount.rate).toMatchObject({ value: 25, unit: "mL/h" });
      expect(amount.role?.coding?.[0].code).toBe("ordered");
    }
  });

  it("I01 keeps the stock ordered role and a complete requested translation distinct", () => {
    for (const qualified of [false, true]) {
      const coding = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered",
        display: "Ordered", ...(qualified ? { _display: C39Api.withPrimitiveTranslation(
          tr("th", "เฉพาะขนาดยาเริ่มต้น"), "en", "For the loading dose only") } : {}) };
      const order: C39Api.FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ type: { coding: [coding] }, rateQuantity: { value: 25, unit: "mL/h" } }]
      }] }] };
      for (const input of views(order)) {
        const en = label(input);
        expect.soft(en).toContain(qualified ? "For the loading dose only" : "25");
        expect.soft(en).not.toContain("เฉพาะ");
        if (!qualified) expect.soft(en).not.toMatch(/loading/iu);
      }
    }
  });

  it.each(["worsens", "persists"] as const)("I04 retains comparison and %s on a selected condition", aspect => {
    for (const stated of [false, true]) {
      const body = "SBP > 160 mmHg" + (stated ? " " + aspect : "");
      const graph: C39Api.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
        force: C39Api.AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication" },
        span: { start: 0, end: 0 }, sourceText: "",
        args: [{ role: C39Api.AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
      }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: "If " + body,
        condition: { role: C39Api.AdviceArgumentRole.Condition, text: "SBP > 160 mmHg", aspect,
          measurement: { kind: "measurement", name: "SBP", operation: "gt", value: 160,
            unit: "mmHg", text: "SBP > 160 mmHg" } } }] };
      for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
        const en = label(input), th = label(input, "th");
        console.info("C39-I04", aspect, stated, en, th);
        expect.soft(en.match(new RegExp(aspect, "giu"))).toHaveLength(1);
        expect.soft(en.match(/160/gu)).toHaveLength(1);
        expect.soft(en).toContain("SBP > 160 mmHg");
        expect.soft(th).toContain("160");
        expect.soft(th).toMatch(aspect === "worsens" ? /มากขึ้น/u : /ยัง|ต่อเนื่อง/u);
        const saved = C39Api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(saved.relations![0].condition).toMatchObject({ aspect, measurement: { operation: "gt", value: 160, unit: "mmHg" } });
      }
    }
  });

  it.each([false, true])("I05 checks the actual direct row guard when complete=%s", complete => {
    const head = "Do not drive", guard = "if you feel dizzy", source = head + " " + guard;
    const graph: C39Api.CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
      force: C39Api.AdviceForce.Warning, polarity: C39Api.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, args: [],
      span: { start: 0, end: source.length }, sourceText: source
    }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: guard,
      span: { start: head.length + 1, end: source.length } }] };
    const row: C39Api.FhirDosage = { extension: [C39Api.buildInstructionGraphExtension(graph)!],
      additionalInstruction: [{ text: source, _text: C39Api.withPrimitiveTranslation(
        tr("en", complete ? source : head), "th", complete ? "ห้ามขับรถถ้าเวียนศีรษะ" : "ห้ามขับรถ") }] };
    for (const input of views(row)) {
      const en = label(input), th = label(input, "th");
      console.info("C39-I05", complete, en, th);
      expect.soft(en).toContain(head);
      expect.soft(en.match(/if you feel dizzy/giu)).toHaveLength(1);
      expect.soft(th).toContain("ห้ามขับรถ");
      expect.soft(th).toMatch(/เวียนศีรษะ|you feel dizzy/u);
      const a = C39Api.importCanonicalCourse(input).stages[0].administrations[0];
      expect(a.syntax!.instructionGraph!.relations![0].condition).toBeUndefined();
      expect(a.predicate).toBeUndefined();
    }
  });


  it.each(["persists", "worsens"] as const)("I04 inline measurement retains its %s and independently selected Time", aspect => {
    const comparison = "SBP > 160 mmHg", source = "Do not drive if " + comparison;
    for (const stated of [false, true]) for (const timed of [false, true]) {
      const enBody = comparison + (stated ? " " + aspect : "") + (timed ? " before 08:00" : "");
      const thBody = (stated && aspect === "persists" ? "ยัง" : "") + comparison +
        (stated && aspect === "worsens" ? "มากขึ้น" : "") + (timed ? " ก่อน08:00" : "");
      const graph: C39Api.CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
        force: C39Api.AdviceForce.Warning, polarity: C39Api.AdvicePolarity.Negate,
        predicate: { lemma: "drive", semanticClass: "activity" }, span: { start: 0, end: source.length }, sourceText: source,
        args: [{ role: C39Api.AdviceArgumentRole.Condition, relation: C39Api.AdviceRelation.If,
          text: comparison, i18n: { en: enBody, th: thBody },
          span: { start: source.indexOf(comparison), end: source.length } }]
      }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: "if " + comparison,
        span: { start: source.indexOf("if "), end: source.length },
        condition: { role: C39Api.AdviceArgumentRole.Condition, text: comparison, aspect,
          measurement: { kind: "measurement", name: "SBP", operation: "gt", value: 160,
            unit: "mmHg", text: comparison } },
        ...(timed ? { conditionTiming: { role: C39Api.AdviceArgumentRole.Time, relation: C39Api.AdviceRelation.Before,
          text: "before 08:00", normalized: "08:00" } } : {})
      }] };
      for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
        const en = label(input), th = label(input, "th");
        console.info("C39-I04-inline", aspect, stated, timed, en, th);
        expect.soft(en).toContain("Do not drive");
        expect.soft(en).toContain(comparison);
        expect.soft(en.match(new RegExp(aspect, "giu"))).toHaveLength(1);
        expect.soft(th).toContain("ห้ามขับรถ");
        expect.soft(th).toMatch(aspect === "persists" ? /ยัง|ต่อเนื่อง/u : /มากขึ้น/u);
        if (timed) {
          expect.soft(en.match(/08:00/gu)).toHaveLength(1);
          expect.soft(th.match(/08:00/gu)).toHaveLength(1);
        }
        const a = C39Api.importCanonicalCourse(input).stages[0].administrations[0];
        expect(a.syntax!.instructionGraph!.relations![0].condition)
          .toMatchObject({ aspect, measurement: { operation: "gt", value: 160, unit: "mmHg" } });
        expect(a.predicate).toBeUndefined();
      }
    }
  });

  it("I04 keeps each selected persistence when only the first Thai operand states it", () => {
    const first = "ยังเวียนศีรษะ", second = "คลื่นไส้", body = first + "หรือ" + second;
    const source = "ถ้า" + body + " ห้ามขับรถ", start = source.indexOf(body), end = start + body.length;
    const graph: C39Api.CanonicalInstructionGraph = { sourceText: source, sourceLocale: "th", actions: [{
      force: C39Api.AdviceForce.Warning, polarity: C39Api.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, args: [],
      span: { start: end + 1, end: source.length }, sourceText: "ห้ามขับรถ"
    }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: source.slice(0, end),
      span: { start: 0, end }, condition: { operator: "any", text: body, span: { start, end }, operands: [
        { role: C39Api.AdviceArgumentRole.Condition, text: "เวียนศีรษะ", aspect: "persists",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizziness", th: "เวียนศีรษะ" }, span: { start, end: start + first.length } },
        { role: C39Api.AdviceArgumentRole.Condition, text: second, aspect: "persists",
          coding: { system: "http://snomed.info/sct", code: "422587007", display: "Nausea" },
          i18n: { en: "nausea", th: second }, span: { start: start + body.indexOf(second), end } }
      ] }
    }] };
    for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
      const en = label(input), th = label(input, "th");
      console.info("C39-I04-scope", en, th);
      expect.soft(en).toMatch(/dizziness persists/iu);
      expect.soft(en).toMatch(/nausea persists/iu);
      expect.soft(th).toContain("ยังคลื่นไส้");
      const condition = C39Api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(condition).toMatchObject({ operator: "any", operands: [{ aspect: "persists" }, { aspect: "persists" }] });
    }
  });

  it.each(["future-phase", "previous-phase-end"])("M01 preserves an independently supplied onset reference %s", reference => {
    const marker = c39Metadata(c39PhaseOrigin, { start: {
      contextCode: { coding: [{ system: "http://snomed.info/sct", code: "32485007", display: "Admission" }] }
    } }, "step");
    marker.extension = [...(marker.extension ?? []), { url: "onsetReference", valueCode: reference,
      _valueCode: { id: "supplied-onset", extension: [{ url: "urn:clinic:annotation", valueString: "retain this reference" }] } }];
    const order: C39Api.FhirR6DosageInstruction = { step: [{ component: [{
      ...dose, timing: { repeat: daily }, modifierExtension: [marker]
    }] }] };
    const native = C39Api.importCanonicalCourse(detached(order));
    expect(native.stages[0].administrations[0].onsetReference).toBe(
      reference === "previous-phase-end" ? reference : undefined);
    const projected = C39Api.projectCanonicalCourse(native);
    for (const rows of [projected.fhir, projected.fhirNext.step![0].component!]) {
      const saved = rows[0].modifierExtension?.find(item => item.url === c39PhaseOrigin)
        ?.extension?.find(item => item.url === "onsetReference");
      console.info("C39-M01", reference, saved);
      expect.soft(saved).toEqual(marker.extension.find(item => item.url === "onsetReference"));
    }
  });

  it.each([false, true])("M02 retains activity identity translations with concept preference=%s", concept => {
    const identity = { system: "http://snomed.info/sct", code: "256235009",
      _display: tr("th", "การออกกำลังกายที่กำหนด") };
    const order: C39Api.FhirR6DosageInstruction = { step: [{ component: [{
      ...dose, timing: { repeat: { ...daily, extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window", extension: [
          { url: "relation", valueCode: "after" }, { url: "activity", valueCodeableConcept: {
            coding: [identity, { system: "urn:clinic:activity", code: "exercise", display: "Exercise" }],
            ...(concept ? { _text: tr("th", "การบริหารตามแผน") } : {})
          } }
        ]
      }] } }
    }] }] };
    for (const input of views(order)) {
      const text = label(input, "th");
      console.info("C39-M02", concept, text);
      expect.soft(text).toContain(concept ? "การบริหารตามแผน" : "การออกกำลังกายที่กำหนด");
      expect(C39Api.importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!.activityTiming![0].activity.coding?.code)
        .toBe("256235009");
    }
  });

  it.each([undefined, 0])("M12 retains bedtime immediacy with offset %s", offset => {
    const order: C39Api.FhirDosage = { ...dose, timing: { repeat: { ...daily,
      when: [C39Api.EventTiming["Before Sleep"]], ...(offset === undefined ? {} : { offset }) } },
      additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "21029003", display: "Bedtime" }] }] };
    for (const input of views(order)) {
      const en = label(input), th = label(input, "th");
      console.info("C39-M12", offset, en, th);
      expect.soft(en.match(/bedtime/giu)).toHaveLength(1);
      expect.soft(en.includes("immediately")).toBe(offset === 0);
      expect.soft(th.includes("ทันที")).toBe(offset === 0);
      expect(C39Api.importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!.offset).toBe(offset);
    }
  });

  it.each([false, true])("M13 preserves local route technique with complete translation=%s", complete => {
    const source = "Oral via an oral syringe", translated = complete ? "ทางปากด้วยกระบอกป้อนยา" : "ทางปาก";
    const order: C39Api.FhirDosage = { ...dose, timing: { repeat: daily }, route: { coding: [{
      system: "urn:clinic:route", code: "oral-syringe", display: source, _display: tr("th", translated)
    }] } };
    for (const input of views(order)) {
      const th = label(input, "th");
      console.info("C39-M13", complete, th);
      expect.soft(th).toContain(complete ? translated : source);
      expect.soft(C39Api.hasUntranslatedText(input, "th")).toBe(!complete);
      const route = C39Api.importCanonicalCourse(input).stages[0].administrations[0].route;
      expect(route?.coding?.[0]).toMatchObject({ system: "urn:clinic:route", code: "oral-syringe" });
    }
  });

  it.each(["plain", "stock", "complete"] as const)("M15 audits the offset qualifier with %s target wording", mode => {
    const _unit = mode === "plain" ? undefined : C39Api.withPrimitiveTranslation(
      tr("en-GB", "elapsed hours"), "th", mode === "stock" ? "ชั่วโมง" : "ชั่วโมงที่ผ่านไป");
    const order: C39Api.FhirR6DosageInstruction = { step: [{ component: [{
      ...dose, timing: { repeat: { ...daily, startOffset: { value: 2, unit: "h", code: "h", ...(_unit ? { _unit } : {}) } } }
    }] }] };
    for (const input of views(order)) {
      const text = label(input, "th");
      console.info("C39-M15", mode, text, C39Api.hasUntranslatedText(input, "th"));
      expect.soft(C39Api.hasUntranslatedText(input, "th")).toBe(mode === "stock");
      if (mode !== "plain") expect.soft(label(input, "en-GB")).toContain("elapsed hours");
      expect(C39Api.importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.startOffset)
        .toMatchObject({ value: 2, unit: "h", code: "h" });
    }
  });
});


import { bodySiteWordingIncludesTarget as c39CountedSiteWording } from "../src/body-site-target";

describe("C39 counted anatomy refinements", () => {
  it("keeps paired refinements on their anatomical parent without admitting a different side", () => {
    const coding = (code: string) => ({ system: "http://snomed.info/sct", code });
    expect(c39CountedSiteWording("both heels", coding("56459004"), undefined, 2)).toBe(true);
    expect(c39CountedSiteWording("both ear canals", coding("117590005"), undefined, 2)).toBe(true);
    expect(c39CountedSiteWording("both eyes", coding("81745001:272741003=51440002"), undefined, 2)).toBe(true);
    expect(c39CountedSiteWording("both eyes", coding("81745001:272741003=7771000"), undefined, 2)).toBe(false);
    expect(c39CountedSiteWording("both soles", coding("56459004"), undefined, 3)).toBe(false);
  });
});



describe("C39 declared temporal audit labels", () => {
  it.each([false, true])("retains the selected unit wording and its complete qualification=%s", complete => {
    const previous = C39Api.getRegisteredSigLocalizations().find(value => value.locale === "th")!;
    const stock = "ชั่วโมงตามแผน", selected = complete ? stock + "ที่ผ่านไป" : stock;
    C39Api.registerSigLocalization({ ...previous, course: { ...previous.course!,
      timeUnitLabels: { ...previous.course!.timeUnitLabels, h: stock },
      timeUnit(unit, value) { return unit === C39Api.FhirPeriodUnit.Hour ? stock : previous.course!.timeUnit(unit, value); }
    } });
    try {
      const _unit = C39Api.withPrimitiveTranslation(C39Api.withPrimitiveTranslation(undefined, "en-GB", "elapsed hours"),
        "th", selected);
      const order: C39Api.FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: C39Api.FhirPeriodUnit.Day,
          startOffset: { value: 2, unit: "h", code: "h", _unit } } }
      }] }] };
      for (const input of [order, C39Api.importCanonicalCourse(order)]) {
        expect(C39Api.hasUntranslatedText(input, "th")).toBe(!complete);
        expect(C39Api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(selected);
        expect(C39Api.importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.startOffset)
          .toMatchObject({ value: 2, unit: "h", code: "h" });
      }
    } finally {
      C39Api.registerSigLocalization(previous);
    }
  });

  it("audits unregistered spatial relation wording independently of a translated target", () => {
    const parsed = C39Api.parseSig("Apply 1 drop around the eye");
    const extUrl = (parsed.fhirNext as any).step[0].component[0].site?.extension?.[0]?.url
      ?? (parsed.fhirNext as any).step[0].component[0].site?.concept?.extension?.[0]?.url;
    const makeR6 = (relationText: string, relationCode?: string) => {
      const order = structuredClone(parsed.fhirNext) as any;
      order.step[0].component[0].site = {
        extension: [{
          url: extUrl,
          extension: [
            ...(relationCode ? [{ url: "relation", valueCode: relationCode }] : []),
            { url: "relationText", valueString: relationText },
            {
              url: "targetText",
              valueString: "the blue dressing",
              _valueString: C39Api.withPrimitiveTranslation(undefined, "th", "ผ้าพันแผลสีฟ้า")
            }
          ]
        }]
      };
      delete order.step[0].component[0].text;
      delete order.text;
      return order;
    };
    const unregistered = makeR6("along the edge of");
    expect(C39Api.hasUntranslatedText(unregistered, "th")).toBe(true);
    const registered = makeR6("around", "around");
    expect(C39Api.hasUntranslatedText(registered, "th")).toBe(false);
  });
});

describe("meaning preserved across bilingual dose and action labels", () => {
  it.each([
    ["Take 1 extra tablet", 1], ["Take 2 additional tablets", 2],
    ["Take another 2 tablets if pain persists", 2], ["Take an extra tablet at bedtime", 1],
    ["Take 2 extra capsules with water", 2]
  ] as const)("keeps the supplemental dose and its live count in %s", (source, count) => {
    const parsed = parseSig(source);
    expect(hasUntranslatedText(parsed, "th")).toBe(false);
    for (const input of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const dose = (Array.isArray(input) ? input[0] : input.step[0].component[0]).doseAndRate![0].doseQuantity!;
      expect(dose.value).toBe(count);
      for (const value of [count, 4]) {
        const copy = structuredClone(input);
        (Array.isArray(copy) ? copy[0] : copy.step[0].component[0]).doseAndRate![0].doseQuantity!.value = value;
        const th = formatSig(copy, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("เพิ่มอีก " + value);
        if (source.includes("pain")) expect(th).toContain("ยังปวด");
        if (source.includes("water")) expect(th).toContain("น้ำ");
        if (source.includes("bedtime")) expect(th).toContain("ก่อนนอน");
        expect(formatSig(copy, "long", { locale: "en", realizationMode: "normalized" })).toContain(value + " extra");
        expect(hasUntranslatedText(copy, "th")).toBe(false);
      }
    }
  });

  it.each([
    ["Hold on dialysis days", "งดยาในวันที่ฟอกไต"],
    ["Reinsert the ring 15 minutes before bedtime", "วงแหวน 15 นาทีก่อนนอน"],
    ["Sprinkle the granules with milk or with water", "แกรนูลด้วยนมหรือน้ำ"],
    ["Mix with a small amount of water in a cup at 8 am", "น้ำเล็กน้อยในถ้วย เวลา 08:00"],
    ["Continue for 5 days on an empty stomach", "5 วันขณะท้องว่าง"],
    ["Rinse with a little warm water", "น้ำอุ่นเล็กน้อย"],
    ["Take 1 tablet if it is a dialysis day", "เฉพาะในวันที่ฟอกไต"],
    ["Take 1 tablet before taking this medicine", "ก่อนรับประทานยานี้"],
    ["Take one tablet slowly before bed", "ช้าๆ"],
    ["Take 1 tablet if heart rate below 60", "อัตราการเต้นของหัวใจ < 60"],
    ["Take 1 tablet if peak flow below 300", "อัตราการไหลสูงสุดขณะหายใจออก < 300"]
  ])("reports the translated wording of %s", (source, wording) => {
    const parsed = parseSig(source);
    expect(hasUntranslatedText(parsed, "th")).toBe(false);
    for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(label).toContain(wording);
      expect(label).not.toMatch(/[a-z]/i);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });
});
