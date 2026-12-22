import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, fromFhirDosage, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, toFhirR5Dosages, withPrimitiveTranslation
} from "../src";
import type { FhirR6DosageInstruction } from "../src";

describe("Supplied primary amount wording without source text", () => {
  const english = "For the loading dose only";
  const thai = "เฉพาะขนาดยาเริ่มต้น";
  const first = withPrimitiveTranslation(undefined, "en", english);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const wording = (locale: "en" | "th", translated: boolean) =>
    locale === "th" && translated ? { expected: thai, other: english } : { expected: english, other: thai };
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
        const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0];
        expect(amount?.role).toMatchObject(type);
        if (kind === "range") expect(amount?.range).toMatchObject(range);
        else expect(amount?.quantity).toMatchObject(quantity);
        for (const locale of ["en", "th"] as const) {
          const options = { locale, realizationMode: "normalized" } as const;
          const { expected, other } = wording(locale, translated);
          const missing = locale === "th" && !translated;
          expect(hasUntranslatedText(input, locale)).toBe(missing);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, options);
            expect(text).toContain("2");
            if (kind === "range") expect(text).toContain("1");
            expect(text.split(expected)).toHaveLength(2);
            expect(text).not.toContain(other);
          }
        }
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(input).toStrictEqual(saved);
      }
      const saved = structuredClone(r5);
      for (const locale of ["en", "th"] as const) {
        const item = fromFhirDosage(r5[0], { locale, realizationMode: "normalized" });
        const { expected, other } = wording(locale, translated);
        for (const text of [item.shortText, item.longText]) {
          expect(text).toContain("2");
          if (kind === "range") expect(text).toContain("1");
          expect(text.split(expected)).toHaveLength(2);
          expect(text).not.toContain(other);
        }
      }
      expect(r5).toStrictEqual(saved);
      expect(wire).toStrictEqual(before);
    }
  });
});
