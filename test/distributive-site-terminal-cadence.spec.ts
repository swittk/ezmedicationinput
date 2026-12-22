import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };

it.each([
  ["หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง.", "40638003", "drop"],
  ["หยอดหูข้างละ 1 หยด วันละ 2 ครั้ง.", "34338003", "drop"],
  ["พ่นจมูกข้างละ 1 พัฟ วันละ 2 ครั้ง.", "244506005", "puff"]
] as const)("retains the original per-target dose and its terminal cadence: %s", (source, site, unit) => {
  const parsed = parseSig(source), r6 = structuredClone(parsed.fhirNext);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
    const course = importCanonicalCourse(input);
    const measured = course.stages.flatMap(stage => stage.administrations)
      .filter(row => row.amounts?.some(amount => amount.quantity?.value !== undefined));
    expect(measured).toMatchObject([{
      target: { coding: [{ code: site }] }, targetCount: 2, doseAllocation: "per-target",
      amounts: [{ quantity: { value: 1, unit } }],
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
    }]);
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 8, unit });
  }
});
