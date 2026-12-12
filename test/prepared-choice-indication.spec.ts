import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

it("applies a trailing indication to both timed alternatives of one prepared dose", () => {
  const parsed = parseSig("Pour 2 mL into a cup and apply to the wound at 09:00 on Monday or to the rash at 18:00 on Friday if needed for pain.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
    expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const [due] = nextDueDosesDetailed(dosage, { ...options, limit: 1 });
      expect(due.asNeeded).toBe(true);
      expect(due.time).toBe(i ? "2027-01-08T18:00:00+00:00" : "2027-01-04T09:00:00+00:00");
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({
        totalUnits: 2, unit: "mL", quantityKind: "maximum"
      });
    }
  }
});
