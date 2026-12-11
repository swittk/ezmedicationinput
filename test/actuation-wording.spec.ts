import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

function forms(source: string, options: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("English wording for counted inhaler actuations", () => {
  it("uses singular and plural labels while preserving the unit and scheduled total", () => {
    const start = "2027-01-04T00:00:00Z";
    for (const [source, locale, value, label] of [
      ["Inhale 1 actuation twice daily.", "en", 1, "1 actuation"],
      ["Inhale 2 actuations twice daily.", "en", 2, "2 actuations"],
      ["สูดพ่น 2 กด วันละ 2 ครั้ง", "th", 2, "2 actuations"]
    ] as const) {
      for (const dosage of forms(source, { locale })) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value, unit: "actuation" });
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(`Inhale ${label} via inhalation twice daily.`);
        expect(calculateTotalUnits({ dosage, from: start, orderedAt: start, timeZone: "UTC",
          durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: value * 14, unit: "actuation", quantityKind: "scheduled" });
      }
    }
  });

  it("preserves a supplied device unit distinct from stock actuations", () => {
    for (const dosage of forms("สูดพ่น 2 กด วันละ 2 ครั้ง", { locale: "th", unitMap: { "กด": "[customThaiPress]" } })) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "[customThaiPress]" });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Inhale 2 [customThaiPress] via inhalation twice daily.");
    }
  });
});
