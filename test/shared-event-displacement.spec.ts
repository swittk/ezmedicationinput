import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", durationUnit: FhirPeriodUnit.Day,
  eventClock: { ACM: "07:30", PCM: "08:30", PCV: "18:30", NOON: "12:00", HS: "22:00" } };

it.each([
  ["immediately before breakfast; at noon and at bedtime for 3 doses", ["01T07:30", "01T12:00", "01T22:00"]],
  ["immediately before breakfast and at bedtime for 1 dose", ["01T07:30"]],
  ["immediately before breakfast and at bedtime for 3 doses", ["01T07:30", "01T22:00", "02T07:30"]],
  ["after breakfast and immediately after dinner for 3 doses", ["01T08:30", "01T18:30", "02T08:30"]],
  ["immediately before breakfast, at noon and at bedtime for 3 doses", ["01T07:30", "01T12:00", "01T22:00"]]
] as const)("applies one shared count to %s", (tail, times) => {
  const p = parseSig("Take 1 tablet " + tail);
  const expected = times.map(time => "2027-01-" + time + ":00+00:00");
  const options = { ...query, durationValue: 3, limit: times.length + 1 };
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    expect(nextDueDoses(dosage, options)).toEqual(expected);
    expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(expected);
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(times.length);
  }
});

it.each([
  ["immediately before breakfast, at noon and at bedtime", ["07:30", "12:00", "22:00"]],
  ["immediately before breakfast. At noon and at bedtime", ["07:30", "12:00", "22:00"]],
  ["at noon, immediately after dinner and at bedtime", ["12:00", "18:30", "22:00"]],
  ["now, at noon and at bedtime", ["00:00", "12:00", "22:00"]]
] as const)("preserves the authored positions in %s", (tail, times) => {
  const p = parseSig("Take 1 tablet " + tail);
  const options = { ...query, durationValue: 1, limit: times.length };
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    expect(nextDueDoses(dosage, options)).toEqual(times.map(time => "2027-01-01T" + time + ":00+00:00"));
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(3);
  }
});

it.each([
  ["30 minutes before breakfast, at noon and at bedtime", "07:30", 2],
  ["30 minutes before breakfast. At noon and at bedtime", "07:30", 2],
  ["1 hour after breakfast, at noon and at bedtime", "09:00", 2],
  ["30 minutes before breakfast, at noon and at bedtime for 3 doses", "07:30", 1]
] as const)("keeps the measure local to its event in %s", (tail, morning, days) => {
  const p = parseSig("Take 1 tablet " + tail);
  const options = { ...query, durationValue: 2, limit: 6,
    eventClock: { CM: "08:00", NOON: "12:00", HS: "22:00" } };
  const expected: string[] = [];
  for (let day = 1; day <= days; day++) for (const time of [morning, "12:00", "22:00"])
    expected.push("2027-01-0" + day + "T" + time + ":00+00:00");
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    expect(nextDueDoses(dosage, options)).toEqual(expected);
    expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(expected);
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(days * 3);
  }
});

it("applies a following offset only to the event after the delimiter", () => {
  const p = parseSig("Take 1 tablet before breakfast; 30 minutes after dinner");
  const options = { ...query, durationValue: 1, limit: 2, eventClock: { ACM: "07:30", CV: "18:00" } };
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    expect(nextDueDoses(dosage, options)).toEqual(["2027-01-01T07:30:00+00:00", "2027-01-01T18:30:00+00:00"]);
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(2);
  }
});
