import { describe, expect, it } from "vitest";
import {
  EventTiming, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse,
  type CanonicalCourse, type FhirDosage
} from "../src";

const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function wireViews(row: FhirDosage) {
  return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })];
}

describe("independent visits and daily dose limits", () => {
  const from = "2027-01-02T00:00:00Z";
  const request = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
  const oneDay = { durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };

  it("reserves prior use against code-only BID without losing the later PRN round", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] };
    for (const timing of [{ code }, { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }]) {
      for (const dosage of wireViews({ ...tablet, asNeeded: true, timing })) {
        const options = { ...request, from: "2027-01-02T07:00:00Z" };
        const earlier = "2027-01-02T06:00:00Z";
        const supply = (priorDoseTimes: string[]) => calculateTotalUnits({ ...options, dosage, priorDoseTimes,
          durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits;
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
        expect(supply([])).toBe(2);
        const used = { ...options, priorDoseTimes: [earlier] };
        const remaining = ["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"];
        expect(nextDueDoses(dosage, used)).toEqual(remaining);
        expect(nextDueDosesDetailed(dosage, used).map(row => row.time)).toEqual(remaining);
        expect(supply([earlier])).toBe(1);
        expect(supply([earlier, "2027-01-02T06:30:00Z"])).toBe(0);
        expect(nextDueDoses(dosage, { ...used, from: "2027-01-02T12:00:00Z" })[0]).toBe("2027-01-02T20:00:00+00:00");
      }
    }
  });

  it("keeps an independently dated visit when the infusion end leaves a sibling uncertain", () => {
    type Row = CanonicalCourse["stages"][number]["administrations"][number];
    const volume = (value: number) => [{ quantity: { value, unit: "mL" } }];
    const once = { count: 1, frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
    const infusion: Row = { kind: "administration", amounts: volume(250), schedule: { recurrence: {
      ...once, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
      occurrenceDuration: 12, occurrenceDurationMax: 36, occurrenceDurationUnit: FhirPeriodUnit.Hour
    } } };
    const visit: Row = { kind: "administration", amounts: volume(500),
      schedule: { explicitEvents: ["2027-01-04T10:00:00Z"] } };
    const dependent: Row = { kind: "administration", amounts: volume(100),
      schedule: { recurrence: { ...once, clocks: ["09:00:00"] } } };
    for (const administrations of [[visit, dependent], [dependent, visit], [dependent]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [infusion] }, { administrations }] };
      const projection = projectCanonicalCourse(course);
      for (const dosage of [course, fresh(projection.fhir), fresh(projection.fhirNext)]) {
        const options = { ...request, from: "2027-01-03T00:00:00Z" };
        const supply = () => calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
        if (administrations.length === 1) {
          expect(supply).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          continue;
        }
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T10:00:00+00:00"]);
        expect(supply()).toMatchObject({ totalUnits: 500, unit: "mL", explanation: expect.stringMatching(/not counted/i) });
      }
    }
  });

  it("counts a named meal at its fallback clock and rejects a third distinct position", () => {
    const row: FhirDosage = { ...tablet, timing: {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
      repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["07:30:00", "20:00:00"], when: [EventTiming["Before Breakfast"]] } } };
    for (const dosage of wireViews(row)) {
      const expected = ["2027-01-02T07:30:00+00:00", "2027-01-02T20:00:00+00:00"];
      for (const options of [request, { ...request, eventClock: { ACM: "07:30" } }]) {
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...options, ...oneDay }).totalUnits).toBe(2);
      }
      const separate = { ...request, eventClock: { ACM: "08:00" } };
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(() => nextDueDoses(dosage, separate)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, separate)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...separate, ...oneDay })).toThrowError(conflict);
    }
  });

  it("coalesces a configured meal and matching daypart only at their common QD instant", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    for (const when of [[EventTiming.Morning, EventTiming.Breakfast], [EventTiming.Breakfast, EventTiming.Morning]]) {
      for (const cadence of [{}, { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day }]) {
        const row: FhirDosage = { ...tablet, timing: { code, repeat: { ...cadence, when } } };
        for (const dosage of wireViews(row)) {
          const options = { ...request, eventClock: { MORN: "08:00", CM: "08:00" } };
          expect(nextDueDoses(dosage, options)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage, ...options, ...oneDay }).totalUnits).toBe(1);
          for (const eventClock of [{ MORN: "08:00", CM: "09:00" }, { MORN: "20:00", CM: "20:00" }]) {
            const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
            expect(() => nextDueDosesDetailed(dosage, { ...request, eventClock })).toThrowError(conflict);
            expect(() => calculateTotalUnits({ dosage, ...request, ...oneDay, eventClock })).toThrowError(conflict);
          }
        }
      }
    }
  });
});
