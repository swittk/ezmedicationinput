import { describe, expect, it } from "vitest";
import {
  buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse,
  parseInstructionActions, projectCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation,
  type FhirR6Dosage, type FhirR6DosageInstruction
} from "../src";

const tr = withPrimitiveTranslation;
const liquid = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }] };
const system = "http://snomed.info/sct";
const technique = "ให้ทางปากโดยใช้กระบอกป้อนยา";
function forms(input: FhirR6Dosage) {
  const wire: FhirR6DosageInstruction = { step: [{ component: [input] }] };
  const course = importCanonicalCourse(wire);
  return [wire, course, toFhirR5Dosages(wire), projectCanonicalCourse(course).fhirNext];
}

describe("Supplied route and method qualifications", () => {
  it.each(["Instill into the lower conjunctival sac", "Into the lower conjunctival sac, instill the drop"])(
    "preserves complete placement before or after the action in %s", instruction => {
      const placement = tr(undefined, "en-GB", instruction), complete = "หยอดลงในถุงเยื่อบุตาล่าง";
      for (const label of [undefined, "หยอด", complete]) {
        const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
          method: { text: "Instill", _text: label ? tr(placement, "th", label) : placement } };
        for (const input of [row, ...forms(row)]) {
          const en = formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" });
          expect(en).toContain(instruction);
          expect(en.match(/\binstill\b/igu)).toHaveLength(1);
          expect(en).toContain("1 drop");
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th).toContain(label === complete ? complete : instruction);
          expect(hasUntranslatedText(input, "th")).toBe(label !== complete);
          expect(hasUntranslatedText(input, "en-GB")).toBe(false);
        }
      }
    });

  it("keeps the syringe technique until the complete local route is translated", () => {
    const text = "by mouth using an oral syringe";
    const coding = [{ system: "urn:clinic:routes", code: "local-1", display: text }];
    for (const label of ["ทางปาก", technique]) {
      const row = { ...liquid, route: { text, coding, _text: tr(undefined, "th", label) } };
      for (const input of [row, ...forms(row)]) {
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview).toContain(label);
        expect(preview.split(text)).toHaveLength(label === technique ? 1 : 2);
        expect(hasUntranslatedText(input, "th")).toBe(label !== technique);
        expect(importCanonicalCourse(input).stages[0].administrations[0].route?.coding?.[0].code).toBe("local-1");
      }
    }
  });

  it("distinguishes the language of the route from an independent coded technique", () => {
    const oral = { system, code: "26643006" };
    const local = { system: "urn:clinic:routes", code: "local-1", display: technique };
    const graph = buildInstructionGraphExtension({ sourceText: "Take 5 mL by mouth", sourceLocale: "en",
      actions: parseInstructionActions("Take 5 mL") })!;
    for (const coding of [[oral], [oral, local], [local, oral]]) {
      const order = { ...liquid, route: { text: "by mouth", coding }, extension: [graph] };
      for (const input of [order, ...forms(order)]) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.includes(technique)).toBe(coding.length > 1);
        expect(hasUntranslatedText(input, "en")).toBe(coding.length > 1);
      }
    }
  });
});

describe("Supplied infusion units and amount labels", () => {
  it.each(["rate", "numerator", "denominator"])("retains a qualified %s unit with no scalar unit", part => {
    const ucum = "http://unitsofmeasure.org";
    const en = part === "rate" ? "milliliters per hour at the pump outlet"
      : part === "numerator" ? "milliliters from the infusion bag" : "hour of active infusion";
    const th = part === "rate" ? "มิลลิลิตรต่อชั่วโมงที่ทางออกของปั๊ม"
      : part === "numerator" ? "มิลลิลิตรจากถุงสารน้ำ" : "ชั่วโมงที่ให้สารน้ำ";
    const source = tr(undefined, "en", en);
    for (const label of [undefined, en, th]) {
      const _unit = label === undefined ? undefined : label === en ? source : tr(source, "th", th);
      const amount = part === "rate" ? { rateQuantity: { value: 25, system: ucum, code: "mL/h", _unit } }
        : { rateRatio: { numerator: { value: 100, system: ucum, code: "mL", _unit: part === "numerator" ? _unit : undefined },
          denominator: { value: 1, system: ucum, code: "h", _unit: part === "denominator" ? _unit : undefined } } };
      for (const input of forms({ doseAndRate: [amount] })) {
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview).toContain(part === "rate" ? "25 " + (label ?? "mL/h")
          : part === "numerator" ? "100 " + (label ?? "mL") + " / 1 h" : "100 mL / 1 " + (label ?? "h"));
        expect(hasUntranslatedText(input, "th")).toBe(label === en);
      }
    }
  });

  it("preserves the authored ICU role exactly once on a subsequent infusion", () => {
    const type = { text: "ICU loading infusion only",
      coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] };
    const loading = { type, doseQuantity: { value: 100, unit: "mL" }, rateQuantity: { value: 25, unit: "mL/h" } };
    const order = { step: [{ component: [liquid] }, { component: [{ doseAndRate: [loading] }] }] };
    for (const input of [order, importCanonicalCourse(order), toFhirR5Dosages(order)]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/then.*ICU loading infusion only/iu);
      expect(text.split(type.text)).toHaveLength(2);
      expect(text).toContain("25 mL/h");
    }
  });
});
