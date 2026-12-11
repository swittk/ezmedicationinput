import { expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  projectCanonicalCourse, withPrimitiveTranslation, type FhirDosage
} from "../src";

it("preserves a supplied route technique before selecting a generic route translation", () => {
  const technique = "Oral via an oral syringe", translated = "ให้ทางปากโดยใช้กระบอกป้อนยา";
  const stock = { system: "http://snomed.info/sct", code: "26643006", display: "Oral route",
    _display: withPrimitiveTranslation(undefined, "th", "รับประทาน") };
  for (const variant of ["stock", "plain", "translated"] as const) {
    const local = { system: "urn:clinic:routes", code: "oral", display: technique,
      ...(variant === "translated" ? { _display: withPrimitiveTranslation(undefined, "th", translated) } : {}) };
    for (const coding of variant === "stock" ? [[stock]] : [[stock, local], [local, stock]]) {
      const wire: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        route: { coding }
      };
      const before = structuredClone(wire);
      const course = importCanonicalCourse(wire);
      for (const input of [wire, course, projectCanonicalCourse(course).fhirNext!]) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en.split(technique)).toHaveLength(variant === "stock" ? 1 : 2);
        expect(en).not.toContain("รับประทาน");
        expect(th.split("รับประทาน")).toHaveLength(2);
        expect(th.split(variant === "translated" ? translated : technique)).toHaveLength(variant === "stock" ? 1 : 2);
        expect(hasUntranslatedText(input, "th")).toBe(variant === "plain");
      }
      expect(wire).toStrictEqual(before);
    }
  }
});
