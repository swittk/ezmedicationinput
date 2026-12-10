import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};
import * as review628034 from "../src";
describe("FULL6280349120 exact measurement text and independent stage boundaries", () => {
  const day = review628034.FhirPeriodUnit.Day, hour = review628034.FhirPeriodUnit.Hour;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const start = "2027-01-02T00:00:00Z";
  const early = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const first = "2027-01-02T08:00:00+00:00", late = "2027-01-02T20:00:00+00:00";
  const clip = () => ({ value: 1, unit: "d", comparator: "~" as const });
  const forms = (course: review628034.CanonicalCourse) => {
    const output = review628034.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  type Input = ReturnType<typeof forms>[number];
  const due = (input: Input, options: typeof early & { priorCount?: number; priorDoseTimes?: string[] },
               points: [string, number][], unit: string) => {
    const saved = structuredClone(options);
    expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
    expect(review628034.nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toStrictEqual(points.map(([time, value]) => [time, value, unit]));
    expect(options).toStrictEqual(saved);
  };

  it("I10 distinguishes empty overlapping supply from a known subtotal and a disjoint zero", () => {
    const course: review628034.CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip(), count: 2 } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of forms(course)) {
      const before = structuredClone(input);
      const noon = "2027-01-02T12:00:00Z";
      const supply = (from: string, durationValue: number) => calculateTotalUnits({
        dosage: input, ...early, from, durationValue, durationUnit: hour
      });
      due(input, early, [[first, 1]], "tab");
      due(input, { ...early, from: noon }, [], "tab");
      const partial = supply(start, 48);
      expect(partial).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(partial.explanation).toContain("Later stages were not counted");
      expect(supply(start, 1).totalUnits).toBe(0);
      expect(supply(noon, 12).totalUnits).toBe(0);
      for (const from of [noon, "2027-01-03T00:00:00Z"]) {
        expect(() => supply(from, 24)).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      }
      expect(input).toStrictEqual(before);
    }
    expect(course).toStrictEqual(original);
  });

  it("I11 advances NEXT only after the last infusion admitted by remaining count or rolling history", () => {
    for (const rolling of [false, true]) {
      const course: review628034.CanonicalCourse = { kind: "course", stages: [
        { administrations: [{
          kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 250, unit: "mL" } }],
          schedule: { explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"],
            recurrence: { courseLength: clip(), occurrenceDuration: 12, occurrenceDurationUnit: hour,
              ...(rolling ? {} : { countMax: 2 }) } },
          limits: rolling ? [{ scope: "period", amount: { value: 250, unit: "mL" },
            period: { value: 24, unit: "h" } }] : undefined
        }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{
          kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
          schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
        }] }
      ] };
      const original = structuredClone(course);
      const third = "2027-01-03T09:00:00+00:00", fourth = "2027-01-04T09:00:00+00:00";
      for (const input of forms(course)) {
        const before = structuredClone(input);
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(recurrence?.countMax).toBe(rolling ? undefined : 2);
        expect(recurrence?.count).toBeUndefined();
        for (const consumed of [true, false]) {
          const options = { ...early, from: "2027-01-02T01:00:00Z",
            ...(consumed ? rolling ? { priorDoseTimes: ["2027-01-01T18:00:00Z"] } : { priorCount: 1 } : {}) };
          const saved = structuredClone(options);
          if (rolling && consumed) due(input, options, [[late, 250], [fourth, 500]], "mL");
          else if (rolling || consumed) due(input, options, [[first, 250], [third, 500]], "mL");
          else due(input, options, [[first, 250], [late, 250], [fourth, 500]], "mL");
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 48, durationUnit: hour }))
            .toMatchObject({ totalUnits: rolling && consumed ? 250 : rolling || consumed ? 750 : 500, unit: "mL" });
          expect(options).toStrictEqual(saved);
        }
        expect(input).toStrictEqual(before);
      }
      expect(course).toStrictEqual(original);
    }
  });

  it("I12 keeps both independent appointments in either order without opening a dependent member", () => {
    const morning = "2027-01-04T09:00:00+00:00", evening = "2027-01-04T20:00:00+00:00";
    const appointment = (time: string, amount: number) => ({
      kind: "administration" as const, amounts: [{ quantity: { value: amount, unit: "tab" } }],
      schedule: { explicitEvents: [time] }
    });
    for (const order of ["forward", "reverse", "mixed"]) {
      const a = appointment("2027-01-04T09:00:00Z", 2), b = appointment("2027-01-04T20:00:00Z", 3);
      const course: review628034.CanonicalCourse = { kind: "course", stages: [
        { administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip() } }
        }] },
        { administrations: order === "mixed" ? [a, {
          kind: "administration", amounts: [{ quantity: { value: 3, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["20:00:00"], count: 1 } }
        }] : order === "forward" ? [a, b] : [b, a] }
      ] };
      const original = structuredClone(course);
      for (const input of forms(course)) {
        const before = structuredClone(input);
        const fourth = "2027-01-04T00:00:00Z", afternoon = "2027-01-04T12:00:00Z";
        const supply = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...early, from, durationValue, durationUnit: hour
        });
        if (order === "mixed") {
          // An independent appointment cannot lend its opening to the undated member.
          due(input, early, [[first, 1], [morning, 2]], "tab");
          expect(review628034.nextDueDosesDetailed(input, early).some(item =>
            item.administration.amounts?.[0].quantity?.value === 3)).toBe(false);
          expect(() => supply(fourth, 24)).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        } else {
          due(input, early, [[first, 1], [morning, 2], [evening, 3]], "tab");
          due(input, { ...early, from: afternoon }, [[evening, 3]], "tab");
          expect(supply(start, 72)).toMatchObject({ totalUnits: 6, unit: "tab" });
          expect(supply(fourth, 24)).toMatchObject({ totalUnits: 5, unit: "tab" });
          expect(supply(afternoon, 12)).toMatchObject({ totalUnits: 3, unit: "tab" });
        }
        expect(input).toStrictEqual(before);
      }
      expect(course).toStrictEqual(original);
    }
  });
});
