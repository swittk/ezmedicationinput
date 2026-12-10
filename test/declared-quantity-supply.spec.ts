import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, projectCanonicalCourse, type CanonicalCourse } from "../src";

it("qualifies the supply of an authored numeric maximum even without a second safety declaration", () => {
  const from = "2027-01-02T00:00:00Z";
  for (const capped of [true, false]) {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", sourceMember: 0,
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
        clocks: ["08:00:00", "20:00:00"] } },
      ...(capped ? { limits: [{ scope: "period" as const, amount: { value: 1, unit: "tab" },
        period: { value: 24, unit: "h" } }] } : {})
    }] }] };
    const before = structuredClone(course), wire = projectCanonicalCourse(course);
    for (const dosage of [course, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
      const options = { dosage, from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
      const saved = structuredClone(options);
      const supply = calculateTotalUnits(options);
      expect(supply).toMatchObject({ totalUnits: capped ? 1 : 2, unit: "tab",
        quantityKind: capped ? "maximum" : "scheduled" });
      if (capped) expect(supply.explanation).toContain("declared maximum-dose limits");
      expect(options).toStrictEqual(saved);
    }
    expect(course).toStrictEqual(before);
  }
});
