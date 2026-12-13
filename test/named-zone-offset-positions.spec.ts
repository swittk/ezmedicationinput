import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, TIMING_OFFSET_EXACT_EXTENSION_URL, type FhirDosage
} from "../src";

describe("Measured events beside a daily clock in a named zone", () => {
  const day = FhirPeriodUnit.Day, start = "2027-01-02T17:00:00Z";
  const options = { from: start, orderedAt: start, timeZone: "Asia/Bangkok", eventClock: { CM: "08:00" }, limit: 2 };
  const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
  function forms(clock: string, count: "QD" | "code only" | "period", extension: boolean) {
    const row: FhirDosage = {
      timing: {
        ...(count === "period" ? {} : { code: { coding: [{
          system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD"
        }] } }),
        repeat: { ...(count === "code only" ? {} : { frequency: 1 }), period: 1, periodUnit: day,
          timeOfDay: [clock], when: [EventTiming["Before Breakfast"]],
          ...(extension ? { extension: [{ url: TIMING_OFFSET_EXACT_EXTENSION_URL, valueInteger: 30 }] } : { offset: 30 }) }
      },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
    };
    return [importCanonicalCourse(row), row, structuredClone([row]), structuredClone({ step: [{ component: [row] }] })];
  }

  it.each([
    ["Asia/Bangkok", "QD", false],
    ["Asia/Bangkok", "period", false],
    ["Etc/GMT-7", "QD", true],
    ["Asia/Bangkok", "code only", true]
  ] as const)("retains both origins at one instant in %s with %s and extension %s", (timeZone, count, extension) => {
    const query = { ...options, timeZone };
    const expected = ["2027-01-03T07:30:00+07:00", "2027-01-04T07:30:00+07:00"];
    for (const dosage of forms("07:30:00", count, extension)) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      const details = nextDueDosesDetailed(dosage, query);
      expect(details.map(d => d.time)).toEqual(expected);
      expect(details.map(d => d.origins?.length)).toEqual([2, 2]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: day }).totalUnits).toBe(2);
    }
  });

  it.each([
    ["07:31:00", "08:00", "QD", false],
    ["07:31:00", "08:00", "code only", true],
    ["07:30:00.001", "08:00", "QD", true],
    ["23:45:00", "00:15", "QD", false]
  ] as const)("refuses a second position for %s beside %s with %s and extension %s", (time, CM, count, extension) => {
    const query = { ...options, eventClock: { CM } };
    for (const dosage of forms(time, count, extension)) {
      expect(() => nextDueDoses(dosage, query)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: day })).toThrowError(conflict);
    }
  });

  it("checks elapsed coincidence on the source day on both sides of a fall-back", () => {
    const from = "2027-11-06T04:00:00Z";
    const query = { from, orderedAt: from, limit: 2,
      config: { timeZone: "America/New_York", eventClock: { CM: "02:15" } } };
    for (const dosage of forms("01:45:00", "QD", false)) {
      expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual(["2027-11-06T01:45:00-04:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
      expect(() => nextDueDoses(dosage, query)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: day })).toThrowError(conflict);
    }
  });
});
