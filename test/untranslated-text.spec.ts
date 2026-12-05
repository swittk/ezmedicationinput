import { describe, expect, it } from "vitest";
import {
  combineMultilingualDosages, FhirPeriodUnit, fromFhir, hasUntranslatedText, parseSig,
  toFhirR5Dosages, withPrimitiveLanguage, withPrimitiveTranslation
} from "../src";
import type { FhirDosage, FhirR6DosageInstruction, MultilingualDosageInput } from "../src";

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
function wireInputs(dosage: FhirDosage): MultilingualDosageInput[] {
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
      for (const input of inputs(text)) expect(hasUntranslatedText(input, "th")).toBe(true);
    });

  it("uses the graph's explicit source language for retained authored fragments", () => {
    const parsed = parseSig("Take 1 tablet twice daily; use the blue bottle");
    for (const input of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(hasUntranslatedText(input, "en-US")).toBe(false);
  });

  it("ignores generated narrative fields in R5 and R6", () => {
    const r5 = { ...tablet(), text: "untranslated generated narrative" };
    const r6: FhirR6DosageInstruction = { renderedInstruction: "untranslated generated narrative",
      step: [{ component: [{ ...tablet(), text: "another generated summary" }] }] };
    for (const input of [r5, [r5], r6]) expect(hasUntranslatedText(input, "th")).toBe(false);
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
});
