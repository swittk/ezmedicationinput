import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, compareDosages, combineMultilingualDosages, FhirPeriodUnit, formatSig,
  hasUntranslatedText, importCanonicalCourse, parseSig, projectCanonicalCourse,
  type FhirDosage, type MultilingualDosageInput
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const tablet = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
function views(source: MultilingualDosageInput) {
  const native = importCanonicalCourse(source), wire = projectCanonicalCourse(native);
  return [native, fresh(wire.fhir), fresh(wire.fhirNext)];
}
const reason = (text: string): FhirDosage => ({ ...tablet(), asNeeded: true,
  asNeededFor: [{ text, coding: [{ system: "http://snomed.info/sct", code: "418363000:363698007=82169009" }] }] });

describe("clinical output meaning and wording", () => {
  it.each(["mm[Hg]", "mmHg", "custom pressure unit"])("audits the emitted measurement unit %s", unit => {
    const native = importCanonicalCourse(tablet());
    native.stages[0].administrations[0].predicate = {
      kind: "measurement", name: "sbp", operation: "lt", value: 100, unit, text: "sbp < 100 " + unit
    };
    for (const input of views(native)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate)
        .toMatchObject({ kind: "measurement", name: "sbp", operation: "lt", value: 100, unit });
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("100 " + unit);
        expect(hasUntranslatedText(input, locale)).toBe(unit === "custom pressure unit");
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([["spray", "พ่น"], ["dose", "ครั้ง"]])("retains the unscoped %s limit unit", (unit, label) => {
    const source: FhirDosage = { ...tablet(), maxDosePerPeriod: [
      { numerator: { value: 8, unit }, denominator: { value: 1, unit: "d" } }
    ] };
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].limits)
        .toEqual(expect.arrayContaining([expect.objectContaining({ amount: expect.objectContaining({ value: 8, unit }) })]));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("8 " + label);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each(["Rinse 5 mL saline", "Rinse 5 mL"])("renders one selected amount in %s", text => {
    for (const input of views(parseSig(text))) {
      const saved = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "rinse");
      expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Amount))
        .toMatchObject({ quantity: { value: 5, unit: "mL" }, span: { start: 6, end: 10 } });
      if (text.endsWith("saline")) expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text)
        .toBe("5 mL saline");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(text);
      expect(en).not.toMatch(/5 mL\s+5 mL/i);
      expect(th).not.toMatch(/5 มิลลิลิตร\s*5 mL/i);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains a configured rinse nominal beside its selected amount", () => {
    const native = importCanonicalCourse(parseSig("Rinse 5 mL saline"));
    const object = native.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
      .find(arg => arg.role === AdviceArgumentRole.Object)!;
    object.i18n = { en: "Clinic rinse solution", th: "น้ำยาล้างของคลินิก" };
    for (const input of views(native)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
        .toMatchObject({ value: 5, unit: "mL" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(object.i18n[locale]);
        expect(text).toContain(locale === "en" ? "5 mL" : "5 มิลลิลิตร");
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps differently qualified registered symptoms distinct despite the same broad coding", () => {
    const wound = views(reason("wound itching at left knee")), itch = views(reason("itching at left knee"));
    for (let index = 0; index < wound.length; index++) {
      const left = wound[index], right = itch[index], saved = JSON.stringify([left, right]);
      expect(compareDosages(left, right).status).toBe("different");
      const combined = combineMultilingualDosages({ en: left, th: right });
      expect(combined.ok).toBe(false);
      if (!combined.ok) expect(combined.conflicts.some(conflict => conflict.reason === "different-meaning")).toBe(true);
      expect(formatSig(left, "long", { locale: "en" })).toContain("wound itching at left knee");
      expect(formatSig(right, "long", { locale: "en" })).toContain("itching at left knee");
      expect(JSON.stringify([left, right])).toBe(saved);
    }
  });

  it.each(["itch at left knee", "คันที่เข่าซ้าย"])("retains equivalence for the registered symptom alias %s", text => {
    const left = views(reason("itching at left knee")), right = views(reason(text));
    for (let index = 0; index < left.length; index++) expect(compareDosages(left[index], right[index]).status).toBe("equivalent");
  });

  it.each(["rateQuantity", "rateRange", "rateRatio"] as const)("audits verbatim units in %s", kind => {
    for (const unit of ["milliliters", "mL"]) {
      const q = { value: 100, unit };
      const value = kind === "rateQuantity" ? q : kind === "rateRange" ? { low: q, high: { value: 150, unit } }
        : { numerator: q, denominator: { value: 1, unit: "h" } };
      const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mg" }, [kind]: value }] };
      for (const input of views(source)) {
        const saved = JSON.stringify(input), amount = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0];
        expect(kind === "rateQuantity" ? amount?.rate : kind === "rateRange" ? amount?.rateRange?.low : amount?.rateRatio?.numerator)
          .toMatchObject(q);
        for (const locale of ["en", "th"]) {
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(unit);
          expect(hasUntranslatedText(input, locale)).toBe(locale === "th" && unit === "milliliters");
        }
        expect(JSON.stringify(input)).toBe(saved);
      }
    }
  });
});
