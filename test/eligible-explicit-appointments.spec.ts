import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const from = "2027-01-03T00:00:00Z";
const query = { timeZone: "UTC" };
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

it("admits the eligible suffix of an independent list without opening NEXT", () => {
  const options = { ...query, orderedAt: "2027-01-02T00:00:00Z", from, limit: 4 };
  for (const delayMinutes of [0, 29, 30, -30]) {
    const events = ["2027-01-04T09:00:00Z", "2027-01-02T18:00:00Z", "2027-01-02T23:30:00Z"];
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, clocks: ["08:30:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
      { administrations: [{ ...amount(2), delayMinutes, schedule: { explicitEvents: events } }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
        schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
    ] };
    const expected = [new Date(Date.parse(events[0]) + delayMinutes * 60000).toISOString().slice(0, 19) + "+00:00"];
    if (delayMinutes === 30) expected.unshift("2027-01-03T00:00:00+00:00");
    for (const input of forms(course)) {
      const before = structuredClone(input);
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: day }).totalUnits)
        .toBe(2 * expected.length);
      expect(input).toStrictEqual(before);
    }
  }
});

it("settles a finite infusion list at its last admitted start across the cap release hour", () => {
  const start = "2027-01-02T00:00:00Z";
  const options = { ...query, orderedAt: start, from: start, limit: 4 };
  for (const unit of ["mo", "a"]) for (const hour of ["07", "08", "09"]) {
    const yearly = unit === "a";
    const later = (yearly ? "2028-01-02T" : "2027-02-02T") + hour + ":00:00";
    const infusion: Member = { ...amount(250, "mL"), sourceMember: 0,
      limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 1, unit } }],
      schedule: { explicitEvents: ["2027-01-02T08:00:00Z", later + "Z"],
        recurrence: { courseLength: { value: yearly ? 375 : 35, unit: "d", comparator: "~" },
          occurrenceDuration: 12, occurrenceDurationUnit: FhirPeriodUnit.Hour } } };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: yearly ? 400 : 60, unit: "d" },
      cycleCount: 2, stages: [{ administrations: [infusion] }, { start: { anchor: "previous-phase-next-day" },
        administrations: [{ ...amount(500, "mL"), sourceMember: 1,
          schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } } }] }] };
    const expected = ["2027-01-02T08:00:00+00:00"];
    if (hour === "07") expected.push("2027-01-03T09:00:00+00:00");
    else expected.push(later + "+00:00", (yearly ? "2028-01-03" : "2027-02-03") + "T09:00:00+00:00");
    for (const input of forms(course)) {
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(expected);
      for (const durationValue of [2, yearly ? 368 : 33])
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue, durationUnit: day }))
          .toMatchObject({ totalUnits: hour === "07" ? 750 : durationValue === 2 ? 250 : 1000, unit: "mL" });
    }
  }
});
