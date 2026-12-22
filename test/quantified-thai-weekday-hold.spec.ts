import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const schedule = "รับประทาน 1 เม็ด ตอนเช้าและก่อนนอน วันจันทร์และวันพฤหัสบดี ";
const morningOnly = "รับประทาน 1 เม็ด ตอนเช้า วันจันทร์และวันพฤหัสบดี";
const holdBothMonday = "งดยาทั้งสองมื้อวันจันทร์ถ้าเวียนศีรษะ";
const week = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "07:15", HS: "22:00" } };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(input => JSON.parse(JSON.stringify(input)) as typeof input);
}

it("keeps both named Monday doses conditional while retaining the Thursday doses", () => {
  for (const tail of ["งดยาทั้งสองมื้อวันจันทร์ถ้าเวียนศีรษะ", "งดยา ทั้งสอง มื้อ วันจันทร์ ถ้าเวียนศีรษะ",
    "งดยาทั้งสองมื้อในวันจันทร์ถ้าเวียนศีรษะ"]) {
    for (const dosage of views(schedule + tail)) {
      const before = JSON.stringify(dosage);
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.conditionTarget).toMatchObject({ quantifier: "both", excludedWeekdays: ["mon"],
        condition: { kind: "not", condition: { kind: "state", name: "เวียนศีรษะ" } } });
      for (const dizzy of [true, false, undefined]) {
        const checked: string[] = [];
        const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
          (condition, time) => {
            checked.push(time);
            return evaluateMedicationCondition(condition, dizzy === undefined ? {} : { เวียนศีรษะ: dizzy });
          };
        const opts = { ...week, evaluateCondition };
        const dates = dizzy === false ? ["04", "07"] : ["07"];
        const expected = dates.flatMap(day => ["07:15", "22:00"].map(clock => "2027-01-" + day + "T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ ...opts, dosage }).totalUnits).toBe(expected.length);
        expect(checked).toEqual(["2027-01-04T07:15:00+00:00", "2027-01-04T22:00:00+00:00"]);
        const due = nextDueDoses(dosage, opts);
        expect(due.filter(t => t < "2027-01-11")).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, opts).map(d => d.time)).toEqual(due);
        expect(checked.every(t => new Date(t).getUTCDay() === 1)).toBe(true);
      }
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 4, quantityKind: "maximum" });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  }
});

it("retains the observed Thai pulse key and excludes only low-pulse Monday positions", () => {
  for (const dosage of views(schedule + "งดยาทั้งสองมื้อวันจันทร์ถ้าชีพจรต่ำกว่า 60")) {
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(member.conditionTarget).toMatchObject({ quantifier: "both", excludedWeekdays: ["mon"],
      condition: { kind: "not", condition: { kind: "measurement", name: "ชีพจร", operation: "lt", value: 60 } } });
    for (const pulse of [55, 60]) {
      const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
        condition => evaluateMedicationCondition(condition, { ชีพจร: pulse });
      expect(calculateTotalUnits({ ...week, dosage, evaluateCondition }).totalUnits).toBe(pulse === 55 ? 2 : 4);
    }
  }
});

it("distinguishes an unconditional weekday hold from a general avoidance or opaque object", () => {
  for (const dosage of views(schedule + "งดยาทั้งสองมื้อวันจันทร์")) {
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(2);
    expect(nextDueDoses(dosage, week).every(t => new Date(t).getUTCDay() === 4)).toBe(true);
  }
  for (const tail of ["งดทั้งสองมื้อวันจันทร์ถ้าเวียนศีรษะ", "งดยาทั้งสองมื้อXวันจันทร์ถ้าเวียนศีรษะ"]) {
    for (const dosage of views(schedule + tail)) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.conditionTarget?.quantifier).not.toBe("both");
    }
  }
});

it("requires an actual two-position recipient on the selected weekday", () => {
  const review = expect.objectContaining({ code: "condition-allocation-unresolved" });
  for (const source of [
    schedule + "งดยาทั้งสองมื้อวันศุกร์ถ้าเวียนศีรษะ",
    morningOnly + " " + holdBothMonday
  ]) {
    for (const dosage of views(source)) {
      expect(() => nextDueDoses(dosage, week)).toThrowError(review);
      expect(() => nextDueDosesDetailed(dosage, week)).toThrowError(review);
      expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(review);
    }
  }
});


const notDizzy: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
  condition => evaluateMedicationCondition(condition, { เวียนศีรษะ: false });

it.each([" ", ". "])("retains the actual morning tablet and the unmatched quantified condition (%j)", delimiter => {
  for (const dosage of views(morningOnly + delimiter + holdBothMonday)) {
    const course = importCanonicalCourse(dosage);
    const member = course.stages[0].administrations[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(member.schedule?.recurrence).toMatchObject({ anchors: ["MORN"], dayOfWeek: ["mon", "thu"] });
    expect(member.conditionTarget).toMatchObject({
      quantifier: "both", excludedWeekdays: ["mon"], allocationUnresolved: true,
      condition: { kind: "not", condition: { kind: "state", name: "เวียนศีรษะ" } }
    });
    const opts = { ...week, evaluateCondition: notDizzy };
    const due = ["2027-01-04T07:15:00+00:00", "2027-01-07T07:15:00+00:00"];
    expect(nextDueDoses(dosage, opts).filter(time => time < "2027-01-11")).toEqual(due);
    expect(nextDueDosesDetailed(dosage, opts).filter(d => d.time < "2027-01-11").map(d => d.time)).toEqual(due);
    expect(calculateTotalUnits({ ...opts, dosage }).totalUnits).toBe(2);
    const dizzy = { ...week, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(condition, { เวียนศีรษะ: true }) };
    const review = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(dosage, dizzy)).toThrowError(review);
    expect(() => calculateTotalUnits({ ...dizzy, dosage })).toThrowError(review);
  }
});

it("does not carry the unmatched condition into the following independently measured weekday amount", () => {
  for (const dosage of views(morningOnly + " " + holdBothMonday + ". รับประทาน 3 เม็ด เวลา 18:00 วันศุกร์")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 3]);
    expect(rows.map(row => row.conditionTarget?.quantifier)).toEqual(["both", undefined]);
    const opts = { ...week, evaluateCondition: notDizzy };
    const due = ["2027-01-04T07:15:00+00:00", "2027-01-07T07:15:00+00:00", "2027-01-08T18:00:00+00:00"];
    expect(nextDueDoses(dosage, opts).filter(time => time < "2027-01-11")).toEqual(due);
    expect(calculateTotalUnits({ ...opts, dosage }).totalUnits).toBe(5);
  }
});
