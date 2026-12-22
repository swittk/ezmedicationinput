import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([4, 8])("retains every authored displacement and Meal alternative without inventing a dose (%s)", count => {
  const offsets = Array.from({ length: count }, (_, index) => index + 2);
  const input = "Take 1 tablet " + offsets.map(offset => offset + " minutes").join(" or ") +
    " before breakfast or lunch or dinner for 5 days";
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const anchors = ["ACM", "ACD", "ACV"];
  const from = "2027-01-01T00:00:00Z";
  const options = { from, orderedAt: from, timeZone: "UTC", eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" },
    limit: 1, durationValue: 5, durationUnit: FhirPeriodUnit.Day };
  for (const input of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const fresh = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(fresh);
    expect(course.stages).toHaveLength(1);
    const alternatives = course.stages[0].administrations;
    expect(alternatives.map(member => [member.schedule?.recurrence?.offset, member.schedule?.recurrence?.anchors?.[0]]))
      .toEqual(offsets.flatMap(offset => anchors.map(anchor => [offset, anchor])));
    expect(new Set(alternatives.map(member => member.choice?.groupId)).size).toBe(1);
    expect(new Set(alternatives.map(member => member.choice?.branchId)).size).toBe(count * 3);
    expect(alternatives.every(member => member.amounts?.[0]?.quantity.value === 1 &&
      member.schedule?.recurrence?.courseLength?.value === 5)).toBe(true);
    for (const index of [0, alternatives.length - 1]) {
      const choice = alternatives[index].choice!;
      const pick = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const expected = index === 0 ? "07:58" : "17:" + String(60 - offsets[offsets.length - 1]);
      expect(nextDueDosesDetailed(fresh, pick).map(event => event.time))
        .toEqual(["2027-01-01T" + expected + ":00+00:00"]);
      expect(calculateTotalUnits({ ...pick, dosage: fresh }).totalUnits).toBe(5);
    }
  }
});
