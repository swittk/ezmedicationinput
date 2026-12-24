import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = {
  from, orderedAt: from, timeZone: "UTC", limit: 12, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15", HS: "22:00", NOON: "12:00" }
};
const mismatch = "Take 1 tablet at bedtime on Mondays and Thursdays, hold 2 tablets on Monday if dizzy.";
const thai = "รับประทาน 1 เม็ด ก่อนนอน วันจันทร์และวันพฤหัสบดี งดยา 2 เม็ด วันจันทร์ถ้าเวียนศีรษะ";
const suffix = " on Mondays and Thursdays, hold both doses on Monday if dizzy.";
const pair = "Take 1 tablet in the morning and at bedtime" + suffix;

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(d => JSON.parse(JSON.stringify(d)) as typeof d);
}

type Input = ReturnType<typeof views>[number];
type Options = Parameters<typeof nextDueDoses>[1] & typeof week;
function reads(dosage: Input, options: Options) {
  return [() => nextDueDoses(dosage, options), () => nextDueDosesDetailed(dosage, options),
    () => calculateTotalUnits({ dosage, ...options })];
}
function refuses(dosage: Input, options: Options) {
  for (const read of reads(dosage, options)) {
    expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
}
function times(dosage: Input, options: Options) {
  const due = nextDueDoses(dosage, options);
  expect(nextDueDosesDetailed(dosage, options).map(v => v.time)).toEqual(due);
  return due.filter(t => t < "2027-01-11").map(t => t.slice(8, 16));
}

it.each([mismatch, thai])("requires an allocation when a hold exceeds the Monday dose in %s", source => {
  expect(parseSig(source).meta.leftoverText).toBeFalsy();
  for (const dosage of views(source)) {
    const before = JSON.stringify(dosage);
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(member.conditionTarget).toMatchObject({ dose: { value: 2 }, excludedWeekdays: ["mon"] });
    expect(member.amounts?.[0].quantity?.value).toBe(1);
    for (const evaluateCondition of [() => false, () => undefined]) refuses(dosage, { ...week, evaluateCondition });
    refuses(dosage, week);
    const consulted: string[] = [];
    const allowed = { ...week, evaluateCondition: (_: unknown, at: string) => { consulted.push(at); return true; } };
    expect(times(dosage, allowed)).toEqual(["04T22:00", "07T22:00"]);
    expect(calculateTotalUnits({ dosage, ...allowed }).totalUnits).toBe(2);
    expect(consulted.length).toBeGreaterThan(0);
    expect(consulted.every(t => new Date(t).getUTCDay() === 1)).toBe(true);
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it("does not consult Monday while scheduling a short Thursday-only window", () => {
  const consulted: string[] = [];
  const start = "2027-01-06T00:00:00Z";
  const options = { ...week, from: start, orderedAt: start, durationValue: 3, limit: 1,
    evaluateCondition: (_: unknown, at: string) => { consulted.push(at); return false; } };
  for (const dosage of views(mismatch)) {
    expect(times(dosage, options)).toEqual(["07T22:00"]);
    expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(1);
  }
  expect(consulted).toEqual([]);
});

it("evaluates both declared Monday positions without removing the Thursday doses", () => {
  for (const [source, first, second] of [[pair, "07:15", "22:00"],
    ["Take 1 tablet at bedtime and in the morning" + suffix, "07:15", "22:00"],
    ["Take 1 tablet at 08:00 and 20:00" + suffix, "08:00", "20:00"]]) {
    for (const dosage of views(source)) {
      for (const dizzy of [true, false, undefined]) {
        const consulted: string[] = [];
        const evaluateCondition: NonNullable<Options["evaluateCondition"]> = (condition, at) => {
          consulted.push(at);
          return evaluateMedicationCondition(condition, dizzy === undefined ? {} : { dizzy });
        };
        const options = { ...week, evaluateCondition };
        const expected = [...(dizzy === false ? ["04T" + first, "04T" + second] : []), "07T" + first, "07T" + second];
        expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(expected.length);
        expect(consulted.map(t => t.slice(8, 16))).toEqual(["04T" + first, "04T" + second]);
        expect(times(dosage, options)).toEqual(expected);
        expect(consulted.every(t => new Date(t).getUTCDay() === 1)).toBe(true);
      }
      expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 4, quantityKind: "maximum" });
    }
  }
});

it("preserves the clinic policy for coincident events while withholding both Monday positions", () => {
  const options = { ...week, eventClock: { ...week.eventClock, HS: "07:15" }, evaluateCondition: () => false };
  for (const dosage of views(pair)) {
    expect(times(dosage, options)).toEqual(["07T07:15"]);
    expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(1);
  }
});

it("refuses a non-pair on the affected day but does not allocate a Friday hold to Monday or Thursday", () => {
  for (const source of ["Take 1 tablet at bedtime" + suffix,
    "Take 1 tablet at bedtime and in the morning and at noon" + suffix]) {
    for (const dosage of views(source)) refuses(dosage, { ...week, evaluateCondition: () => false });
  }
  const failure = new Error("caller refusal");
  const options = { ...week, evaluateCondition: () => { throw failure; } };
  for (const dosage of views("Take 1 tablet at bedtime on Mondays and Thursdays, hold 2 tablets on Friday if dizzy.")) {
    expect(times(dosage, options)).toEqual(["04T22:00","07T22:00"]);
    expect(calculateTotalUnits({dosage,...options}).totalUnits).toBe(2);
    // A separate, unapplied instruction is still present in detached records.
    expect(formatSig(dosage,"long",{locale:"en",realizationMode:"normalized"})).toMatch(/hold 2 tablets on friday if dizzy/i);
  }
  for (const source of [mismatch, pair]) for (const dosage of views(source)) {
    for (const read of reads(dosage, options)) expect(read).toThrow(failure);
  }
});

it.each([
  "Take 2 tablets at bedtime Tuesdays and Fridays",
  "รับประทาน 2 เม็ด ก่อนนอน วันอังคารและวันศุกร์"
])("keeps the measured bedtime dose before a weekday list in %s", source => {
  expect(parseSig(source).meta.leftoverText).toBeFalsy();
  for (const dosage of views(source)) {
    expect(times(dosage, week)).toEqual(["05T22:00", "08T22:00"]);
    expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(4);
  }
});

it("limits the conditional mismatch to the second day of an unmarked weekday list", () => {
  const source = "รับประทาน 2 เม็ด ก่อนนอน วันอังคารและวันศุกร์ งดยา 3 เม็ด วันศุกร์ถ้าเวียนศีรษะ";
  expect(parseSig(source).meta.leftoverText).toBeFalsy();
  for (const dosage of views(source)) {
    refuses(dosage, week);
    const consulted: string[] = [];
    const allowed = { ...week, evaluateCondition: (_: unknown, at: string) => { consulted.push(at); return true; } };
    expect(times(dosage, allowed)).toEqual(["05T22:00", "08T22:00"]);
    expect(calculateTotalUnits({ dosage, ...allowed }).totalUnits).toBe(4);
    expect(consulted.length).toBeGreaterThan(0);
    expect(consulted.every(at => new Date(at).getUTCDay() === 5)).toBe(true);
  }
});
