import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 12,
  eventClock: { MORN: "07:15", HS: "22:00" }
};

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(value => structuredClone(value));
}

it("evaluates only the selected Monday bedtime while keeping morning and Thursday administrations", () => {
  for (const source of [
    "Take 1 tablet in the morning and at bedtime on Mondays and Thursdays, hold the bedtime dose on Monday if dizzy.",
    "Wash your face. Take 1 tablet in the morning and at bedtime on Mondays and Thursdays, hold the bedtime dose on Mondays if dizzy.",
    "รับประทาน 1 เม็ด ตอนเช้าและก่อนนอน วันจันทร์และวันพฤหัสบดี งดยามื้อก่อนนอนวันจันทร์ถ้าเวียนศีรษะ"
  ]) {
    for (const dosage of views(source)) {
      for (const dizzy of [true, false, undefined]) {
        const observed: string[] = [];
        const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> = (condition, at) => {
          observed.push(at);
          return evaluateMedicationCondition(condition, dizzy === undefined ? {} : { dizzy, เวียนศีรษะ: dizzy });
        };
        const options = { ...week, evaluateCondition };
        const expected = ["04T07:15", ...(dizzy === false ? ["04T22:00"] : []), "07T07:15", "07T22:00"];
        expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(expected.length);
        expect(observed).toEqual(["2027-01-04T22:00:00+00:00"]);
        const times = nextDueDoses(dosage, options);
        expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(times);
        expect(times.filter(t => t < "2027-01-11").map(t => t.slice(8, 16))).toEqual(expected);
      }
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(4);
    }
  }
});

it("keeps two distinct named events separate even at one configured time", () => {
  const source = "Take 1 tablet in the morning and at bedtime on Mondays and Thursdays, hold the bedtime dose on Monday if dizzy.";
  for (const dosage of views(source)) {
    const options = { ...week, eventClock: { MORN: "07:15", HS: "07:15" }, evaluateCondition: () => false };
    expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(3);
    const due = nextDueDosesDetailed(dosage, options).filter(d => d.time < "2027-01-11");
    expect(due.map(d => d.time.slice(8, 16))).toEqual(["04T07:15", "07T07:15", "07T07:15"]);
    expect(due[0].administration.schedule?.recurrence?.anchors).toEqual(["MORN"]);
  }
});

it("propagates an evaluation error at a named weekday bedtime", () => {
  const source = "Take 1 tablet at bedtime on Mondays and Thursdays, hold the bedtime dose on Monday if dizzy.";
  const failure = new Error("condition unavailable");
  const options = { ...week, evaluateCondition: () => { throw failure; } };
  for (const dosage of views(source)) {
    expect(() => nextDueDoses(dosage, options)).toThrow(failure);
    expect(() => nextDueDosesDetailed(dosage, options)).toThrow(failure);
    expect(() => calculateTotalUnits({ dosage, ...options })).toThrow(failure);
  }
});

it("refuses a bedtime hold when its selected recipient is ambiguous, displaced or absent", () => {
  const tail = " on Mondays and Thursdays, hold the bedtime dose on Monday if dizzy.";
  for (const start of [
    "Take 1 tablet at bedtime and 2 tablets at bedtime",
    "Take 1 tablet at 22:00",
    "Take 1 tablet in the morning",
    "Take 1 tablet 30 minutes before bedtime"
  ]) {
    for (const dosage of views(start + tail)) {
      const options = { ...week, evaluateCondition: () => false };
      for (const read of [() => nextDueDoses(dosage, options), () => nextDueDosesDetailed(dosage, options),
        () => calculateTotalUnits({ dosage, ...options })]) {
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    }
  }
});
