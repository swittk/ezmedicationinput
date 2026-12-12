import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, toFhirR5Dosages,
  type FhirDosage } from "../src";
import { SIG_TIMING_SHORTHAND_SYSTEM } from "../src/timing-summary";

const start = "2027-01-04T00:00:00Z";
function checkClocks(system: string, code: string, frequency: number, positions: string[],
  expected: string[], frequencyTimes = ["08:00", "20:00"]) {
  const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { code: { coding: [{ system, code }] },
      repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Day } } };
  const wire = { step: [{ component: [row] }] };
  const options = { from: start, orderedAt: start, timeZone: "UTC", limit: frequency,
    frequencyDefaults: { byCode: { [code]: positions },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": frequencyTimes } } };
  for (const input of [row, wire, importCanonicalCourse(row), toFhirR5Dosages(wire)]) {
    const saved = JSON.stringify([input, options]);
    expect(nextDueDoses(input, options)).toEqual(expected.map(t => "2027-01-04T" + t + ":00+00:00"));
    expect(calculateTotalUnits({ dosage: input, ...options, durationUnit: FhirPeriodUnit.Day,
      durationValue: 7 })).toMatchObject({ totalUnits: 7 * frequency, unit: "tab" });
    expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.code).toEqual(row.timing!.code);
    expect(JSON.stringify([input, options])).toBe(saved);
  }
}

it("keeps the selected daily count when a clinic clock key has too few or too many positions", () => {
  checkClocks(SIG_TIMING_SHORTHAND_SYSTEM, "QD", 2, ["07:00"], ["08:00", "20:00"]);
  checkClocks(SIG_TIMING_SHORTHAND_SYSTEM, "BID", 1, ["09:00", "19:00"], ["08:00"]);
  checkClocks("urn:clinic:timing", "QD", 2, ["07:00"], ["08:00", "20:00"]);
});

it("uses compatible clinic clocks before the exact frequency fallback", () => {
  checkClocks(SIG_TIMING_SHORTHAND_SYSTEM, "QD", 1, ["07:00"], ["07:00"]);
  checkClocks("urn:clinic:timing", "WARD", 2, ["09:00", "19:00"], ["09:00", "19:00"]);
});

it("counts distinct normalized clinic positions even when both defaults repeat a time", () => {
  checkClocks("urn:clinic:timing", "WARD", 2, ["07:00", "07:00:00"],
    ["08:00", "20:00"], ["08:00", "08:00:00"]);
});
