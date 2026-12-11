import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src";

describe("selected local method wording", () => {
  function inspect(extra: "th" | "en-GB" | undefined, check: (input: MultilingualDosageInput) => void) {
    const label = withPrimitiveTranslation(undefined, "en", "Swallow without chewing");
    const _display = extra ? withPrimitiveTranslation(label, extra,
      extra === "th" ? "กลืนโดยไม่เคี้ยว" : "Swallow this tablet whole") : label;
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      method: { coding: [{ system: "urn:clinic:methods", code: "swallow", _display }] }
    };
    const fresh = <T>(value: unknown): T => JSON.parse(JSON.stringify(value));
    for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const saved = structuredClone(wire);
      const native = importCanonicalCourse(wire);
      const prior = structuredClone(native);
      check(wire);
      check(native);
      expect(wire).toStrictEqual(saved);
      expect(native).toStrictEqual(prior);
    }
  }

  it("keeps the complete method in both previews while reporting a missing translation", () => {
    for (const extra of [undefined, "th"] as const) inspect(extra, input => {
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(!extra);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en.split("Swallow without chewing")).toHaveLength(2);
        expect(en).toContain("1 tab");
        expect(th.split(extra ? "กลืนโดยไม่เคี้ยว" : "Swallow without chewing")).toHaveLength(2);
        if (extra) expect(th).not.toContain("Swallow");
        expect(th).toContain("1 เม็ด");
      }
    });
  });

  it("prefers an exact regional method display to the base language in both previews", () => {
    inspect("en-GB", input => {
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale: "en-GB", realizationMode: "normalized" });
        expect(text.split("Swallow this tablet whole")).toHaveLength(2);
        expect(text).not.toContain("without chewing");
        expect(text).toContain("1 tab");
      }
    });
  });
});
