import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

type Part = { url: string, extension?: Part[], valueBoolean?: boolean, valueCode?: string,
  valueQuantity?: { value: number, unit: string }, valueTime?: string, valueString?: string };

const start = "2027-01-04T00:00:00Z";
const query = {
  from: start, orderedAt: start, timeZone: "UTC", limit: 1,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};
const url = "urn:ezmedicationinput:StructureDefinition:medication-condition-allocation-unresolved";
const review = { url: "allocationUnresolved", valueBoolean: true };
const incomplete = { url: "incompleteClockWindow", valueBoolean: true };
const dose = { url: "targetDose", valueQuantity: { value: 1, unit: "tab" } };
const day = {
  url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
  extension: [{ url: "day", valueCode: "mon" }]
};
const point = { url: "targetClock", valueTime: "08:00:00" };

function restriction(version: string, parts: Part[]) {
  return { url: "clockRestriction", extension: [
    { url: "version", valueCode: version }, { url: "target", extension: parts }
  ] };
}

function authored(parts: Part[]) {
  const row = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    modifierExtension: [{ url, extension: parts }]
  };
  return [[row], { step: [{ component: [row] }] }];
}

it("keeps the entire measured clock restriction behind the unresolved window for earlier readers", () => {
  const p = parseSig("Take 1 tablet daily. Do not take 1 tablet daily at 8 am on Mondays if dizzy.");
  const r5 = toFhirR5Dosages(p.fhir, p.course);
  for (const row of [p.fhir[0], r5[0], p.fhirNext.step![0].component![0]]) {
    const parts = row.modifierExtension!.find(e => e.url === url)!.extension!;
    expect(parts.map(e => e.url)).toEqual(["allocationUnresolved", "incompleteClockWindow", "clockRestriction"]);
    expect(parts[1].valueBoolean).toBe(true);
    const inner = parts[2].extension!.find(e => e.url === "target")!.extension!;
    expect(inner.some(e => e.url === day.url)).toBe(true);
    expect(inner.some(e => e.url === "targetClock" && e.valueTime === "08:00:00")).toBe(true);
    expect(inner.some(e => e.url.endsWith("medication-conditional-dose"))).toBe(true);
  }
  for (const input of [p.fhir, r5, p.fhirNext]) {
    const options = { ...query, evaluateCondition: () => false };
    expect(nextDueDoses(input, options)).toEqual(["2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options }).totalUnits).toBe(1);
  }
});

it("respects the clock boundary on saved flat and versioned restrictions", () => {
  const limit = { url: "targetClockLimit", extension: [{ url: "afterClockOption", valueTime: "08:00:00" }] };
  for (const selector of [limit, point]) {
    const parts = [dose, day, selector];
    for (const fields of [[review, ...parts], [review, incomplete, restriction("1", parts)]]) {
      for (const input of authored(fields)) {
        const held = selector === point;
        expect(nextDueDoses(input, query)).toEqual([held ? "2027-01-05T08:00:00+00:00" : "2027-01-04T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(held ? 1 : 2);
      }
    }
  }
});

it("refuses incomplete or unsupported measured restrictions without a partial weekday decision", () => {
  for (const fields of [
    [review, incomplete, restriction("2", [dose, day, point])],
    [review, restriction("1", [dose, day, point])],
    [review, incomplete, restriction("1", [dose, day])],
    [review, incomplete, restriction("1", [dose, day, point, point])],
    [review, incomplete, restriction("1", [dose, { url: "targetClock", valueTime: "25:00:00" }, day])],
    [review, incomplete, restriction("1", [dose, day, { url: "targetClockLimit", extension: [
      { url: "afterClockOption", valueTime: "08:00:00" }, { url: "quantity", extension: [{ url: "unit", valueString: "min" }] }
    ] }])],
    [review, incomplete, restriction("1", [
      { url: "targetMember", extension: [dose, day, point] }, { url: "targetMember", extension: [dose, day] }
    ])]
  ]) for (const input of authored(fields)) {
    const target = importCanonicalCourse(input).stages[0].administrations[0].conditionTarget;
    expect(target?.incompleteClockWindow).toBe(true);
    expect(target?.excludedWeekdays).toBeUndefined();
    for (const operation of [
      () => nextDueDoses(input, query), () => nextDueDosesDetailed(input, query),
      () => calculateTotalUnits({ dosage: input, ...query })
    ]) expect(operation).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});
