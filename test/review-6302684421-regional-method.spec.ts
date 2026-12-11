import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation, FhirPeriodUnit } from "../src";
import type { FhirDosage, FhirR6DosageInstruction } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const tablet = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
function wireViews(source: FhirR6DosageInstruction) {
  return [importCanonicalCourse(source), fresh(toFhirR5Dosages(source)), fresh(source)];
}

describe("FULL6302684421 selected wording", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const th = { locale: "th", realizationMode: "normalized" } as const;

  it("B07 selects the requested regional Thai method before the base translation", () => {
    const base = "กลืนโดยไม่เคี้ยว", regional = "กลืนทั้งเม็ดโดยไม่เคี้ยว";
    const _display = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "th", base), "th-TH", regional);
    const method = { coding: [{ system: "urn:clinic:methods", code: "swallow", _display }] };
    const component = [{ ...tablet(), timing: { repeat: daily }, method }];
    for (const input of wireViews({ step: [{ component }] })) {
      expect(formatSig(input, "long", { ...th, locale: "th-TH" })).toContain(regional);
      expect(formatSig(input, "long", th)).toContain(base);
    }
  });

  it("preserves the regional method with a scalar display or a translated text value", () => {
    const base = "กลืนโดยไม่เคี้ยว", regional = "กลืนทั้งเม็ดโดยไม่เคี้ยว";
    const label = "Swallow without chewing";
    const tx = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "th", base), "th-TH", regional);
    const coding = [{ system: "urn:clinic:methods", code: "swallow", display: label, _display: tx }];
    for (const method of [{ coding }, { text: label, _text: tx }]) {
      const dose = { ...tablet(), timing: { repeat: daily }, method };
      for (const input of [dose, { step: [{ component: [dose] }] }, importCanonicalCourse(dose)]) {
        expect(formatSig(input, "long", { ...th, locale: "th-TH" })).toBe(regional + "ครั้งละ 1 เม็ด วันละครั้ง.");
        expect(formatSig(input, "long", th)).toBe(base + "ครั้งละ 1 เม็ด วันละครั้ง.");
      }
    }
  });
});
