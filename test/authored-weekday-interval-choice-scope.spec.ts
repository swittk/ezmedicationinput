import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const reference = "2027-01-04T00:00:00Z";
const query = { orderedAt: reference, from: reference, timeZone: "UTC", durationValue: 28,
  durationUnit: FhirPeriodUnit.Day, limit: 4 };

function views(s: string) {
  const p = parseSig(s);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(w => JSON.parse(JSON.stringify(w)));
}

it.each([
  "Take 1 tablet every other Monday at noon or midnight. Take 2 tablets Tuesday at 07:30.",
  "Take 2 tablets Tuesday at 07:30. Take 1 tablet every other Monday at noon or midnight."
])("keeps weekly Tuesday doses outside an explicit two-week clock choice: %s", (source) => {
  for (const wire of views(source)) {
    const all = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const alternatives = all.filter(row => row.choice);
    const independent = all.filter(row => !row.choice);
    expect(alternatives).toHaveLength(2);
    expect(independent).toHaveLength(1);
    expect(independent[0].amounts?.[0]?.quantity?.value).toBe(2);
    expect(() => nextDueDoses(wire, query)).toThrow(/choose one branch/i);
    for (const [i, row] of alternatives.entries()) {
      expect(row.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "wk", dayOfWeek: ["mon"] });
      const choice = row.choice!;
      const opts = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const h = i === 0 ? "12" : "00";
      expect(nextDueDoses(wire, opts)).toEqual([
        "2027-01-04T" + h + ":00:00+00:00", "2027-01-05T07:30:00+00:00",
        "2027-01-12T07:30:00+00:00", "2027-01-18T" + h + ":00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...opts, dosage: wire }).totalUnits).toBe(10);
    }
  }
});

it("does not change an inferred Mondays-only schedule into an explicit two-week interval", () => {
  for (const wire of views("Take 1 tablet Mondays at 07:30.")) {
    expect(nextDueDoses(wire, query)).toEqual([4, 11, 18, 25].map(day =>
      "2027-01-" + String(day).padStart(2, "0") + "T07:30:00+00:00"));
    expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(4);
  }
});
