import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, type FhirDosage } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = {
  orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  durationValue: 1, durationUnit: FhirPeriodUnit.Day
};

function onceDaily(timeOfDay: string[]): FhirDosage {
  return {
    timing: {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] },
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay }
    },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
  };
}

it("retains fractional clock spellings that execute as a single daily millisecond", () => {
  const clocks = ["08:00:00.1231", "08:00:00.1232"];
  const dosage = onceDaily(clocks);
  expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00.123+00:00", "2027-01-05T08:00:00.123+00:00"]);
  expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence?.clocks)
    .toEqual(["08:00:00.1231", "08:00:00.1232"]);
});

it("rejects genuinely different milliseconds under an independent once-daily count", () => {
  const dosage = onceDaily(["08:00:00.1231", "08:00:00.1241"]);
  const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
  expect(() => nextDueDoses(dosage, query)).toThrow(conflict);
  expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(conflict);
});
