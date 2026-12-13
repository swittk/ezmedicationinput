import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("Eligible appointments after a clipped induction", () => {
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

  const hour = FhirPeriodUnit.Hour;
  it.each([["h", false], ["d", false], ["h", true]] as const)(
    "distinguishes a clock list from a grid after a clipped visit (%s, stage restart %s)", (period, restart) => {
      const unit = period === "h" ? hour : day;
      expect(unit).toBe(period);
      const opening = { anchor: "treatment-start" as const, displacement: { value: 1, unit: day } };
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: {
          ...daily, clocks: ["08:00:00"], count: 2, courseLength: { value: 1, unit: "d", comparator: "~" }
        } } }] },
        // A visit can start independently without restarting the whole stage.
        { start: restart ? opening : undefined,
          administrations: [{ ...amount(2),
            phaseStart: restart ? undefined : opening, schedule: { recurrence: {
            ...daily, clocks: ["07:00:00"], count: 1
          } } }] },
        { administrations: [{ ...amount(3), schedule: { recurrence: {
          frequency: 1, period: unit === hour ? 6 : 1, periodUnit: unit, clocks: ["08:00:00"]
        } } }] }
      ] };
      for (const dosage of forms(course)) {
        const supply = () => calculateTotalUnits({ dosage, timeZone: "UTC", orderedAt: "2027-01-02T00:00:00Z",
          from: "2027-01-03T13:30:00Z", durationValue: 1, durationUnit: hour });
        if (restart) expect(supply().totalUnits).toBe(3);
        else if (unit === hour) expect(supply).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        else expect(supply().totalUnits).toBe(0);
      }
    });

  it("checks partial periods against the first eligible anchored appointment", () => {
    const options = { ...query, eventClock: { CM: "08:00" }, orderedAt: "2027-01-31T00:00:00Z", from: "2027-02-01T00:00:00Z" };
    for (const partial of ["2027-01", "2026", "2027-02"]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
        { administrations: [{ ...amount(2), schedule: { recurrence: { anchors: [EventTiming.Breakfast] }, explicitEvents: [partial, "2027-02-04T09:00:00Z"] } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
      ] };
      const expected = ["2027-02-04T09:00:00+00:00"];
      if (partial !== "2027-02") expected.push("2027-02-05T11:00:00+00:00");
      for (const input of forms(course)) {
        const saved = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        if (partial !== "2027-02") expect(calculateTotalUnits({ ...options, dosage: input,
          from: "2027-02-05T00:00:00Z", durationValue: 1, durationUnit: day }).totalUnits).toBe(6);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  for (const frequency of [1, 2, 3]) {
    it(`admits at most ${frequency} PRN doses across resolved meals and an independent clock`, () => {
      const prn: Member = { ...amount(1), asNeeded: true, schedule: { recurrence: {
        ...daily, frequency, anchors: [EventTiming["After Meal"]], clocks: ["22:00:00"]
      } } };
      const options = { ...query, limit: frequency + 1,
        eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, mealOffsets: { PC: 30 } };
      const today = ["08:30", "12:30", "18:30"].slice(0, frequency).map(t => "2027-01-01T" + t + ":00+00:00");
      const tomorrow = "2027-01-02T08:30:00+00:00";
      for (const input of forms({ kind: "course", stages: [{ administrations: [prn] }] })) {
        const before = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual([...today, tomorrow]);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual([...today, tomorrow]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: frequency, unit: "tab" });
        const late = { ...options, from: "2027-01-01T21:00:00Z", limit: 1 };
        expect(nextDueDoses(input, late)).toEqual(["2027-01-01T22:00:00+00:00"]);
        expect(nextDueDoses(input, { ...late, priorDoseTimes: today })).toEqual([tomorrow]);
        expect(nextDueDosesDetailed(input, { ...late, priorDoseTimes: today }).map(d => d.time)).toEqual([tomorrow]);
        expect(input).toStrictEqual(before);
      }
    });
  }

  it("ignores expired partial visits only when proving the opening after the admission floor", () => {
    const options = { ...query, orderedAt: "2027-01-31T00:00:00Z", from: "2027-02-01T00:00:00Z" };
    for (const partial of ["2027-01", "2026", "2027-02"]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
        { administrations: [{ ...amount(2), schedule: { explicitEvents: [partial, "2027-02-04T09:00:00Z"] } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
      ] };
      const expected = ["2027-02-04T09:00:00+00:00"];
      if (partial !== "2027-02") expected.push("2027-02-05T11:00:00+00:00");
      for (const input of forms(course)) {
        const saved = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        if (partial !== "2027-02") expect(calculateTotalUnits({ ...options, dosage: input,
          from: "2027-02-05T00:00:00Z", durationValue: 1, durationUnit: day }).totalUnits).toBe(6);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("uses the prior clinical boundary, even when the query starts after the month", () => {
    for (const orderedAt of ["2027-01-30T00:00:00+07:00", "2027-01-31T00:00:00+07:00"]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
        { administrations: [{ ...amount(2), schedule: { explicitEvents: ["2027-02-04T09:00:00+07:00", "2027-01"] } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
      ] };
      const options = { ...query, orderedAt, timeZone: "Asia/Bangkok", from: "2027-02-02T00:00:00+07:00" };
      const expected = ["2027-02-04T09:00:00+07:00"];
      if (orderedAt === "2027-01-31T00:00:00+07:00") expected.push("2027-02-05T11:00:00+07:00");
      for (const input of forms(course)) {
        const saved = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        expect(input).toStrictEqual(saved);
      }
    }
  });
});
