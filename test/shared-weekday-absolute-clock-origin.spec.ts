import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const limits = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 16 };

it.each([
  ["Take 2 capsules at 08:00 and 20:00 on Tuesdays or Thursdays, hold both doses on Tuesday.", ["tue", "thu"], 2, [0, 4]],
  ["Take 3 tablets at 08:00 and 20:00 on Thursdays or Tuesdays, hold both doses on Thursday.", ["thu", "tue"], 3, [0, 6]],
  ["Take 2 capsules at 08:00 and 20:00 on Tuesdays or Thursdays, hold both doses on Friday.", ["tue", "thu"], 2, [4, 4]],
  ["Take 2 capsules at 08:00 and 20:00 on Tuesdays or Thursdays.", ["tue", "thu"], 2, [4, 4]]
] as const)("keeps written clock positions behind the original weekday choice: %s", (source, days, amount, totals) => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage: typeof value = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([amount, amount]);
    expect(rows.map(row => row.schedule?.recurrence?.dayOfWeek)).toEqual(days.map(day => [day]));
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00", "20:00:00"], ["08:00:00", "20:00:00"]]);
    expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(2);
    expect(() => nextDueDoses(dosage, limits)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage, ...limits })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (let i = 0; i < rows.length; i++) {
      const choice = rows[i].choice!;
      const query = { ...limits, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(dosage, query).filter(time => time.slice(0, 10) < "2027-01-11").map(time => time.slice(11, 16)))
        .toEqual(totals[i] ? ["08:00", "20:00"] : []);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(totals[i]);
    }
  }
});
