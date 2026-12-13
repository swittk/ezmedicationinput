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

const predicate: Part = { url: "predicate", extension: [
  { url: "kind", valueCode: "not" },
  { url: "condition", extension: [
    { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizzy" },
    { url: "text", valueString: "dizzy" }, { url: "expected", valueBoolean: true }
  ] }
] };
const missingText: Part = { url: "predicate", extension: [
  { url: "kind", valueCode: "not" },
  { url: "condition", extension: [
    { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizzy" },
    { url: "expected", valueBoolean: true }
  ] }
] };
const conditionURL = "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose";
const shared = { url: conditionURL, extension: [predicate] };
const measured = { url: "targetMember", extension: [dose, day, point] };
const sibling = { url: "targetMember", extension: [
  { url: "targetDose", valueQuantity: { value: 2, unit: "tab" } }
] };

it("retains the one shared predicate and complete measured members in either wire order", () => {
  for (const parts of [[measured, sibling, shared], [shared, sibling, measured]]) {
    for (const input of authored([review, incomplete, restriction("1", parts)])) {
      const target = importCanonicalCourse(input).stages[0].administrations[0].conditionTarget;
      expect(target?.condition).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
      expect(target?.members).toHaveLength(2);
      expect(target?.members?.find(m => m.timeOfDay)).toMatchObject({
        dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"]
      });
      expect(target?.members?.find(m => !m.timeOfDay)?.dose).toEqual({ value: 2, unit: "tab" });
      const allowed = { ...query, evaluateCondition: () => true };
      expect(nextDueDoses(input, allowed)).toEqual(["2027-01-04T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...allowed, dosage: input }).totalUnits).toBe(2);
      const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
      for (const options of [query, { ...query, evaluateCondition: () => false },
        { ...query, evaluateCondition: () => undefined }]) {
        expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
        expect(() => calculateTotalUnits({ ...options, dosage: input })).toThrowError(unresolved);
      }
    }
  }
});

it("keeps an unsupported sibling or condition inside the unresolved clock envelope", () => {
  for (const parts of [
    [measured, sibling], [measured, shared], [sibling, sibling, shared],
    [measured, sibling, { url: conditionURL, extension: [missingText] }],
    [measured, sibling, shared, shared], [measured, sibling, shared, { url: "extra" }],
    [measured, sibling, { url: conditionURL, extension: [predicate, predicate] }],
    [measured, sibling, { url: conditionURL, extension: [predicate, { url: "extra" }] }],
    [measured, { url: "targetMember", extension: [dose, day] }, shared],
    [measured, { url: "targetMember", extension: [dose, dose] }, shared],
    [measured, { url: "targetMember", extension: [dose, { url: "unknown" }] }, shared],
    [measured, { url: "targetMember", extension: [dose, shared] }, shared],
    [measured, { url: "targetMember", extension: [sibling] }, shared],
    [sibling, { url: "targetMember", extension: [dose, day, point, point] }, shared]
  ]) for (const input of authored([review, incomplete, restriction("1", parts)])) {
    const target = importCanonicalCourse(input).stages[0].administrations[0].conditionTarget;
    expect(target).toEqual({ allocationUnresolved: true, incompleteClockWindow: true });
    const options = { ...query, evaluateCondition() { throw new Error("unlicensed guard"); } };
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(input, options)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...options, dosage: input })).toThrowError(error);
  }
});
