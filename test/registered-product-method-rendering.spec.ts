import { expect, it } from "vitest";
import { FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation } from "../src";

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
