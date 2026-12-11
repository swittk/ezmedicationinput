import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 12,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["in the morning except on Mondays and at bedtime except on Wednesdays", 4, 6],
  ["in the morning except Mondays and at bedtime except Wednesdays", 4, 6],
  ["in the morning except Monday and at bedtime except Wednesday", 4, 6],
  ["at 08:00 except on Mondays and at 22:00 except on Wednesdays", 4, 6],
  ["in the morning and at bedtime except on Mondays", 4, 4],
  ["in the morning except on Mondays and at bedtime except on Mondays", 4, 4],
  ["in the morning except on Sundays and at bedtime except on Tuesdays", 10, 5]
] as const)("keeps each weekday exception with its selected time in %s", (tail, skipMorning, skipNight) => {
  const p = parseSig("Take 1 tablet " + tail + ".", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  const expected: string[] = [];
  for (let day = 4; day <= 10; day++) {
    const date = "2027-01-" + (day < 10 ? "0" : "") + day;
    if (day !== skipMorning) expected.push(date + "T08:00:00+00:00");
    if (day !== skipNight) expected.push(date + "T22:00:00+00:00");
  }
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    expect(nextDueDoses(input, query)).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(12);
  }
});
