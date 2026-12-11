import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 clinical openings and admitted doses", () => {
  const day = FhirPeriodUnit.Day;
  const amounts = (value: number, unit = "tab") => [{ quantity: { value, unit } }];
  function projected(native: CanonicalCourse) {
    const result = projectCanonicalCourse(native);
    return [native, fresh(result.fhir), fresh(result.fhirNext)];
  }
  type Input = ReturnType<typeof projected>[number];
  function due(input: Input, options: Parameters<typeof nextDueDoses>[1], expected: [string, number][]) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(dose => [
      dose.time, dose.administration.amounts[0].quantity?.value
    ])).toEqual(expected);
    expect({ input, options }).toStrictEqual(before);
  }

  it("I07 keeps query-derived step repetition boundaries separate from delayed count origins", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{
      count: 2, end: { anchor: "treatment-start", displacement: { value: 1, unit: day } },
      administrations: [{ kind: "administration", amounts: amounts(1), delayMinutes: 30,
        schedule: { recurrence: { count: 3 } } }]
    }] };
    const orderedAt = "2027-01-02T08:00:00Z";
    for (const input of projected(course)) {
      for (const from of [orderedAt, "2027-01-02T09:00:00Z"]) {
        const options = { from, timeZone: "UTC", limit: 8 };
        due(input, options, []);
        const expected: [string, number][] = [["2027-01-02T08:30:00+00:00", 1], ["2027-01-03T08:30:00+00:00", 1]];
        due(input, { ...options, orderedAt }, from === orderedAt ? expected : expected.slice(1));
      }
      expect(importCanonicalCourse(input).stages[0].administrations[0]).toMatchObject({
        delayMinutes: 30, schedule: { recurrence: { count: 3 } }
      });
    }
  });

  it("never promotes a moved query to an order or a first dose to a complete supply cadence", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{
      count: 2, end: { anchor: "treatment-start", displacement: { value: 1, unit: day } },
      administrations: [{ kind: "administration", amounts: amounts(1), delayMinutes: 30,
        schedule: { recurrence: { count: 3 } } }]
    }] };
    const orderedAt = "2027-01-02T08:00:00Z";
    for (const input of projected(course)) {
      const before = structuredClone(input);
      for (const from of ["2027-01-02T10:00:00Z", "2027-01-03T10:00:00Z"]) {
        for (const start of [orderedAt, undefined]) {
          const options = { from, timeZone: "UTC", limit: 4, ...(start ? { orderedAt: start } : {}) };
          expect(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 48, durationUnit: FhirPeriodUnit.Hour }))
            .toThrowError(expect.objectContaining({ code: "timing-required" }));
          due(input, options, start && from === "2027-01-02T10:00:00Z"
            ? [["2027-01-03T08:30:00+00:00", 1]] : []);
        }
      }
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps independently dated first points and the ordinary single-dose query fallback", () => {
    const from = "2027-01-02T07:00:00Z";
    const options = { from, timeZone: "UTC", limit: 4 };
    const dated: CanonicalCourse = { kind: "course", stages: [{ administrations: [
      { kind: "administration", amounts: amounts(2), delayMinutes: 30,
        schedule: { recurrence: { count: 3, calendarWindow: { start: "2027-01-02T08:00:00Z" } } } }
    ] }] };
    for (const input of projected(dated)) {
      due(input, options, [["2027-01-02T08:30:00+00:00", 2]]);
      due(input, { ...options, from: "2027-01-02T10:00:00Z" }, []);
    }
    const single: CanonicalCourse = { kind: "course", stages: [{ administrations: [
      { kind: "administration", amounts: amounts(3), schedule: { recurrence: { count: 1 } } }
    ] }] };
    for (const input of projected(single)) due(input, options, [["2027-01-02T07:00:00+00:00", 3]]);
  });
});
