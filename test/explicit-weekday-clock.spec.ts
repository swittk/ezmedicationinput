import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 12,
  eventClock: { MORN: "07:15", NOON: "12:00", HS: "22:00" }
};
type Evaluator = NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]>;

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(value => structuredClone(value));
}

it("applies a Sunday morning hold only to the named position beside noon and bedtime", () => {
  const source = "Take 2 capsules at noon and at bedtime and in the morning on Sundays and Thursdays, hold the morning dose on Sunday if dizzy.";
  for (const dosage of views(source)) {
    for (const dizzy of [true, false, undefined]) {
      const observed: string[] = [];
      const evaluateCondition: Evaluator = (condition, at) => {
        observed.push(at);
        return evaluateMedicationCondition(condition, dizzy === undefined ? {} : { dizzy });
      };
      const options = { ...week, evaluateCondition };
      const kept = dizzy === false;
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(kept ? 12 : 10);
      expect(observed).toEqual(["2027-01-10T07:15:00+00:00"]);
      const times = nextDueDoses(dosage, options);
      expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(times);
      expect(times.filter(time => time < "2027-01-11").map(time => time.slice(8, 16))).toEqual([
        "07T07:15", "07T12:00", "07T22:00", ...(kept ? ["10T07:15"] : []), "10T12:00", "10T22:00"
      ]);
    }
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(12);
  }
});

it("distinguishes the stated morning and bedtime even if the configured times coincide", () => {
  const source = "Take 1 tablet at bedtime and in the morning on Sundays and Thursdays, hold the morning dose on Sunday if dizzy.";
  const options = { ...week, eventClock: { MORN: "07:15", HS: "07:15" }, evaluateCondition: () => false };
  for (const dosage of views(source)) {
    expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(3);
    expect(nextDueDoses(dosage, options).filter(time => time < "2027-01-11").map(time => time.slice(8, 16)))
      .toEqual(["07T07:15", "07T07:15", "10T07:15"]);
  }
});

it("passes the Thai weekday condition to the supplied evaluator and propagates exceptions", () => {
  const source = "รับประทาน 1 เม็ด ตอนเช้า วันอาทิตย์และวันพฤหัสบดี งดยามื้อเช้าวันอาทิตย์ถ้าเวียนศีรษะ";
  for (const dosage of views(source)) {
    for (const dizzy of [true, false]) {
      const evaluateCondition: Evaluator = condition => evaluateMedicationCondition(condition, { เวียนศีรษะ: dizzy });
      expect(calculateTotalUnits({ dosage, ...week, evaluateCondition }).totalUnits).toBe(dizzy ? 1 : 2);
    }
    const stop = new Error("unavailable condition");
    expect(() => nextDueDoses(dosage, { ...week, evaluateCondition: () => { throw stop; } })).toThrow(stop);
  }
});

it("refuses a singular morning target beside another matching position or an authored offset", () => {
  const tail = " on Sundays and Thursdays, hold the morning dose on Sunday if dizzy.";
  for (const start of [
    "Take 1 tablet in the morning and 2 tablets in the morning",
    "Take 2 tablets in the morning and 1 tablet in the morning",
    "Take 1 tablet before breakfast and 2 tablets in the morning",
    "Take 2 tablets in the morning and 1 tablet before breakfast",
    "Take 1 tablet at 07:15 and 2 tablets in the morning",
    "Take 2 tablets in the morning and 1 tablet at 07:15",
    "Take 1 tablet 30 minutes before breakfast"
  ]) {
    for (const dosage of views(start + tail)) {
      const options = { ...week, evaluateCondition: () => true };
      for (const read of [() => nextDueDoses(dosage, options), () => nextDueDosesDetailed(dosage, options),
        () => calculateTotalUnits({ dosage, ...options })]) {
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    }
  }
});
