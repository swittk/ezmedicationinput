import { describe, expect, it } from "vitest";
import {
  formatSig, fromFhirDosage, hasUntranslatedText, importCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation
} from "../src";
import type { FhirR6DosageInstruction } from "../src";

describe("Supplied primary amount wording without source text", () => {
  const english = "For the loading dose only";
  const thai = "เฉพาะขนาดยาเริ่มต้น";
  const first = withPrimitiveTranslation(undefined, "en", english);
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));

  const quantity = { value: 2, unit: "tab" };
  const range = { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } };

  for (const kind of ["scalar", "range"] as const) it("retains the selected qualification exactly once for a " + kind + " dose", () => {
    const measure = kind === "range" ? { doseRange: range } : { doseQuantity: quantity };
    for (const translated of [false, true]) {
      const type = { _text: translated ? withPrimitiveTranslation(first, "th", thai) : first };
      const wire: FhirR6DosageInstruction = { step: [{ component: [{ doseAndRate: [{ type, ...measure }] }] }] };
      const before = structuredClone(wire);
      const r5 = fresh(toFhirR5Dosages(wire));
      expect(r5[0].doseAndRate?.[0]).toMatchObject({ type, ...measure });
      for (const input of [wire, importCanonicalCourse(wire), r5, r5[0]]) {
        const saved = structuredClone(input);
        const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
        expect(amount.role).toMatchObject(type);
        if (kind === "range") expect(amount.range).toMatchObject(range);
        else expect(amount.quantity).toMatchObject(quantity);
        for (const locale of ["en", "th"] as const) {
          const options = { locale, realizationMode: "normalized" } as const;
          const expected = locale === "en" ? english : thai;
          const missing = locale === "th" && !translated;
          expect(hasUntranslatedText(input, locale)).toBe(missing);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, options);
            expect(text).toContain("2");
            if (kind === "range") expect(text).toContain("1");
            expect(text.split(expected)).toHaveLength(missing ? 1 : 2);
            expect(text).not.toContain(locale === "th" ? english : thai);
          }
        }
        expect(input).toStrictEqual(saved);
      }
      const saved = structuredClone(r5);
      for (const locale of ["en", "th"] as const) {
        const item = fromFhirDosage(r5[0], { locale, realizationMode: "normalized" });
        const expected = locale === "en" ? english : thai;
        for (const text of [item.shortText, item.longText]) {
          expect(text).toContain("2");
          if (kind === "range") expect(text).toContain("1");
          expect(text.split(expected)).toHaveLength(locale === "th" && !translated ? 1 : 2);
          expect(text).not.toContain(locale === "th" ? english : thai);
        }
      }
      expect(r5).toStrictEqual(saved);
      expect(wire).toStrictEqual(before);
    }
  });
});
