import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

type Member = CanonicalCourse["stages"][number]["administrations"][number];
const day = FhirPeriodUnit.Day;
const daily = { period: 1, periodUnit: day, frequency: 1 };
const amount = (value: number, unit = "tab"): Member => ({
  kind: "administration", amounts: [{ quantity: { value, unit } }]
});
const forms = (course: CanonicalCourse) => {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
};

it("checks the actual counted visit start against the preceding course cutoff", () => {
  const options = { ...query, orderedAt: "2027-01-02T08:15:00Z", from: "2027-01-03T08:15:00Z" };
  for (const delayMinutes of [30, 15, 14]) {
    const prior: Member = { ...amount(1), schedule: { recurrence: { ...daily, clocks: ["08:15:00"],
      courseLength: { value: 1, unit: "d", comparator: "~" } } } };
    const visit: Member = { ...amount(2), delayMinutes, schedule: {
      explicitEvents: ["2027-01-03T08:00:00Z"], recurrence: { count: 1 }
    } };
    const next: Member = { ...amount(4), schedule: { recurrence: { ...daily, clocks: ["12:00:00"], count: 1 } } };
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [prior] }, { administrations: [visit] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [next] }
    ] };
    const times = delayMinutes === 14 ? [] :
      [delayMinutes === 15 ? "2027-01-03T08:15:00+00:00" : "2027-01-03T08:30:00+00:00"];
    for (const input of forms(course)) {
      expect(nextDueDoses(input, options)).toEqual(times);
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(times);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2,
        durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(times.length * 2);
    }
  }
});

it("charges an early recorded PRN dose against the same local day on a fixed list", () => {
  const member: Member = { ...amount(1), asNeeded: true, schedule: { recurrence: {
    ...daily, clocks: ["20:00:00"] } } };
  for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
    for (const sameDay of [true, false]) {
      const options = { ...query, orderedAt: "2026-12-31T00:00:00Z", from: "2027-01-01T19:56:00Z", limit: 1,
        priorDoseTimes: [sameDay ? "2027-01-01T19:55:00Z" : "2026-12-31T19:55:00Z"] };
      const times = [sameDay ? "2027-01-02T20:00:00+00:00" : "2027-01-01T20:00:00+00:00"];
      expect(nextDueDoses(input, options)).toEqual(times);
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(times);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 4,
        durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(sameDay ? 0 : 1);
    }
  }
});
