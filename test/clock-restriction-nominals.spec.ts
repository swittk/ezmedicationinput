import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string) {
  const p = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function unresolved(order: ReturnType<typeof orders>[number], clocks = ["21:00:00"]) {
  const members = importCanonicalCourse(order).stages[0].administrations;
  expect(members).toHaveLength(1);
  expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
  expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
  expect(members[0].conditionTarget?.timeOfDay).toEqual(clocks);
  expect(members[0].conditionAllocationUnresolved).toBe(true);
  const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
  expect(() => nextDueDoses(order, query)).toThrowError(error);
  expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
  expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
  return members[0].syntax!.instructionGraph!.actions;
}

describe("Selected medication and physical interval complements", () => {
  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take your 8 pm to 10 pm dose.",
    "Take 1 tablet at 8 am and 9 pm. Do not take the medication from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold the medicine from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold your dose between 8 pm and 10 pm.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยาโดส 20:00 ถึง 22:00"
  ])("keeps both explicit boundaries with the target in %s", source => {
    for (const order of orders(source)) {
      expect(unresolved(order)).toHaveLength(1);
      const en = formatSig(order, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(order, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/8 pm to 10 pm|20:00.+22:00/);
      expect(th).toMatch(/20:00.+22:00/);
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take the medicine from 8 pm to 10 pm on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Hold your 8 pm to 10 pm dose on Friday.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยาโดส 20:00 ถึง 22:00 วันศุกร์"
  ])("retains a Friday qualifier on the selected window in %s", source => {
    for (const order of orders(source)) {
      const due = nextDueDoses(order, query);
      expect(due).toContain("2027-01-08T08:00:00+00:00");
      expect(due).not.toContain("2027-01-08T21:00:00+00:00");
      expect(due).toContain("2027-01-09T21:00:00+00:00");
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Hold the medication bottle from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold your breath from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take the medication from 6 pm to 7 pm."
  ])("keeps independent physical and disjoint time readings in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
      expect(nextDueDoses(order, query).slice(0, 2))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
});
