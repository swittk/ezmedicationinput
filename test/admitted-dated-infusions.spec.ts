import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, projectCanonicalCourse, type CanonicalCourse
} from "../src";

const first = "2027-01-02T08:00:00Z", second = "2027-01-02T20:00:00Z";
const nextWeek = "2027-01-09T08:00:00Z";
const start = "2027-01-02T01:00:00Z";
const query = { orderedAt: "2027-01-02T00:00:00Z", from: start, timeZone: "UTC", limit: 6 };
const morning = "2027-01-02T08:00:00+00:00";
const evening = "2027-01-02T20:00:00+00:00";
const sunday = "2027-01-03T09:00:00+00:00";
const monday = "2027-01-04T09:00:00+00:00";
type Start = [string, number];
const following: Start[] = [["2027-01-09T08:00:00+00:00", 250], ["2027-01-10T09:00:00+00:00", 500]];

function verify(events: string[], periodHours: number | undefined, expected: Start[], supply: number) {
  const course: CanonicalCourse = {
    kind: "course", cycleInterval: { value: 7, unit: "d" }, cycleCount: 2,
    stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: { explicitEvents: events, recurrence: {
          courseLength: { value: 1, unit: "d", comparator: "~" },
          occurrenceDuration: 12, occurrenceDurationUnit: FhirPeriodUnit.Hour
        } },
        limits: periodHours === undefined ? undefined : [{ scope: "period", amount: { value: 250, unit: "mL" },
          period: { value: periodHours, unit: "h" } }]
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          clocks: ["09:00:00"], count: 1 } }
      }] }
    ]
  };
  const saved = structuredClone(course);
  const projected = projectCanonicalCourse(course);
  expect(course).toStrictEqual(saved);
  for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
    const before = structuredClone(input);
    expect(nextDueDoses(input, query)).toEqual(expected.map(pair => pair[0]));
    const detail = nextDueDosesDetailed(input, query);
    expect(detail.map(x => [x.time, x.administration.amounts?.[0].quantity?.value])).toEqual(expected);
    const total = (from: string, durationValue: number) =>
      calculateTotalUnits({ ...query, from, dosage: input, durationValue, durationUnit: "h" });
    expect(total(start, 48)).toMatchObject({ totalUnits: supply, unit: "mL" });
    if (periodHours === 24) {
      expect(total(start, 32).totalUnits).toBe(250);
      expect(total(start, 33).totalUnits).toBe(750);
      expect(nextDueDoses(input, { ...query, from: "2027-01-02T14:00:00Z" }))
        .toEqual(expected.slice(1).map(pair => pair[0]));
    }
    if (events.indexOf(nextWeek) >= 0) expect(total("2027-01-09T00:00:00Z", 48).totalUnits).toBe(750);
    expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.explicitEvents).toEqual(events);
    expect(input).toStrictEqual(before);
  }
}

it("starts the successor after the last admitted infusion in each week", () => {
  verify([first, second, nextWeek], 24, [[morning, 250], [sunday, 500], ...following], 750);
});

it("keeps the rejected evening start from delaying the successor without a later appointment", () => {
  verify([first, second], 24, [[morning, 250], [sunday, 500]], 750);
});

it("admits a start exactly one elapsed cap window after the first infusion", () => {
  verify([first, second, nextWeek], 12, [[morning, 250], [evening, 250], [monday, 500], ...following], 500);
});

it("preserves the evening infusion beyond the cutoff for new starts without a cap", () => {
  verify([first, second, nextWeek], undefined, [[morning, 250], [evening, 250], [monday, 500], ...following], 500);
});

it("admits by instant while preserving the original source event order", () => {
  verify([nextWeek, second, first], 24, [[morning, 250], [sunday, 500], ...following], 750);
});
