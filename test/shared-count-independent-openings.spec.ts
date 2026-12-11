import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse } from "../src";

const day = FhirPeriodUnit.Day;
const orderedAt = "2027-01-02T00:00:00Z";
const daily = { frequency: 1, period: 1, periodUnit: day };
const amounts = (value: number) => [{ quantity: { value, unit: "tab" } }];
type Member = CanonicalCourse["stages"][number]["administrations"][number];
const induction = (count: number): Member => ({
  kind: "administration", amounts: amounts(1),
  schedule: { recurrence: { ...daily, clocks: ["08:00:00"], sharedCount: { groupId: "induction", count },
    courseLength: { value: 1, unit: "d", comparator: "~" } } }
});
const appointment = (date: number): Member => ({
  kind: "administration", amounts: amounts(2), schedule: { explicitEvents: [`2027-01-0${date}T09:00:00Z`] }
});
const once = (amount: number, hour: number): Member => ({
  kind: "administration", amounts: amounts(amount),
  schedule: { recurrence: { ...daily, clocks: [hour + ":00:00"], count: 1 } }
});

function check(course: CanonicalCourse, from: number, days: number, points: [string, number][], unresolved: boolean) {
  const original = structuredClone(course);
  const projected = projectCanonicalCourse(course);
  const options = { orderedAt, from: `2027-01-0${from}T00:00:00Z`, timeZone: "UTC", limit: 10 };
  for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
    const before = structuredClone(input);
    expect(nextDueDoses(input, options)).toEqual(points.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item =>
      [item.time, item.administration.amounts?.[0].quantity?.value])).toEqual(points);
    const total = calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: day });
    expect(total).toMatchObject({ totalUnits: points.reduce((sum, [, quantity]) => sum + quantity, 0), unit: "tab" });
    if (unresolved) expect(total.explanation).toContain("were not counted");
    else expect(total.explanation ?? "").not.toContain("were not counted");
    expect(input).toStrictEqual(before);
  }
  expect(course).toStrictEqual(original);
}

it("keeps an absolute appointment beyond an unproved shared induction", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [once(4, 20)] },
    { administrations: [appointment(5)] }
  ] }, 5, 1, [["2027-01-05T09:00:00+00:00", 2]], true);
});

it("keeps an independent restart without completing a mixed predecessor", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [appointment(4), once(4, 20)] },
    { start: { anchor: "treatment-start", displacement: { value: 4, unit: day } }, administrations: [once(3, 10)] }
  ] }, 4, 3, [["2027-01-04T09:00:00+00:00", 2], ["2027-01-06T10:00:00+00:00", 3]], true);
});

it("keeps a dependent next day closed even after an independent appointment", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [appointment(4), once(4, 20)] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [once(3, 10)] }
  ] }, 4, 3, [["2027-01-04T09:00:00+00:00", 2]], true);
});

it("keeps the dependent clock and one appointment when the shared count completes", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(1)] }, { administrations: [once(4, 20)] },
    { administrations: [appointment(5)] }
  ] }, 2, 6, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-02T20:00:00+00:00", 4],
    ["2027-01-05T09:00:00+00:00", 2]], false);
});

it("retains a later visit after an explicit next-day dependency", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [once(4, 20)] },
    { administrations: [appointment(5)] }
  ] }, 5, 1, [["2027-01-05T09:00:00+00:00", 2]], true);
});
