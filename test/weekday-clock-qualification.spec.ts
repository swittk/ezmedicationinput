import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const options = { from: start, orderedAt: start, timeZone: "UTC",
  durationValue: 14, durationUnit: FhirPeriodUnit.Day, limit: 8 };

it.each([
  {
    source: "Take a half tablet at 08:00 on Tuesday and in the morning on Saturday for two weeks.",
    amount: 0.5, dates: ["05", "09", "12", "16"], hours: ["08:00", "07:15", "08:00", "07:15"]
  },
  {
    source: "Take a half tablet in the evening on Tuesday and at 18:00 on Saturday for two weeks.",
    amount: 0.5, dates: ["05", "09", "12", "16"], hours: ["19:45", "18:00", "19:45", "18:00"]
  },
  {
    source: "Take one and a half tablets at noon on Friday and at 18:00 on Friday for two weeks.",
    amount: 1.5, dates: ["08", "08", "15", "15"], hours: ["12:00", "18:00", "12:00", "18:00"]
  }
])("preserves the time selected for each weekday in $source", ({ source, amount, dates, hours }) => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const query = { ...options, eventClock: { MORN: "07:15", EVE: "19:45", NOON: "12:00" } };
  for (const view of [parsed.meta.canonical.course, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const before = JSON.stringify(dosage);
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time)).toEqual(dates.map((day, i) => "2027-01-" + day + "T" + hours[i] + ":00+00:00"));
    for (const d of due) expect(d.administration.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 4 * amount, unit: "tab" });
    expect(JSON.stringify(dosage)).toBe(before);
  }
});
