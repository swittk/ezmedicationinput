import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps separate measured schedules around two original signed Activity lists", () => {
  const parsed = parseSig("Take 1 tablet daily; do not eat, drink, or lie down after taking. " +
    "Take 2 tablets daily; do not eat before breakfast, drink, or lie down after taking.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 8,
    durationValue: 4, durationUnit: FhirPeriodUnit.Day,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    for (const [index, row] of rows.entries()) {
      const actions = row.syntax!.instructionGraph!.actions;
      expect(actions.map(action => [action.predicate.lemma, action.polarity]))
        .toEqual([["eat-food", "negate"], ["drink", "negate"], ["lie-down", "negate"]]);
      for (let i = 0; i < actions.length; i++) {
        expect(actions[i].args).toMatchObject(index === 1 && i === 0
          ? [{ role: "time", relation: "before", normalized: "CM" }]
          : [{ role: "activity", relation: "after", normalized: "taking medication" }]);
      }
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(row.schedule?.recurrence?.anchors).toBeUndefined();
    }
    expect(nextDueDoses(input, query).map(time => time.slice(11, 16))).toEqual(Array(8).fill("08:00"));
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 12, unit: "tab" });
  }
});
