import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = {
  from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15", HS: "22:00" }
};
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(d => JSON.parse(JSON.stringify(d)) as typeof d);
}

it("applies the whole measured hold to the only Monday dose at its authored position", () => {
  for (const [source, clock, value] of [
    ["Take 1 tablet at bedtime on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.", "22:00", 1],
    ["รับประทาน 1 เม็ด ก่อนนอน วันจันทร์และวันพฤหัสบดี งดยา 1 เม็ด วันจันทร์ถ้าเวียนศีรษะ", "22:00", 1],
    ["Take 2 tablets at bedtime on Mondays and Thursdays, hold 2 tablets on Monday if dizzy.", "22:00", 2],
    ["Take 1 tablet at 20:00 on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.", "20:00", 1],
    ["Take 500 mg at bedtime on Mondays and Thursdays, hold 0.5 g on Monday if dizzy.", "22:00", 500],
    ["Take 5 mL at bedtime on Mondays and Thursdays, hold 5 mL on Monday if dizzy.", "22:00", 5]
  ] as const) {
    for (const dosage of views(source)) {
      const snapshot = JSON.stringify(dosage);
      for (const dizzy of [true, false, undefined]) {
        const at: string[] = [];
        const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]["evaluateCondition"]> =
          (condition, time) => {
            at.push(time);
            return evaluateMedicationCondition(condition, dizzy === undefined ? {} : { dizzy, เวียนศีรษะ: dizzy });
          };
        const q = { ...week, evaluateCondition };
        const expected = [...(dizzy === false ? ["04T" + clock] : []), "07T" + clock];
        expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(value * expected.length);
        expect(at).toEqual(["2027-01-04T" + clock + ":00+00:00"]);
        const due = nextDueDoses(dosage, q);
        expect(nextDueDosesDetailed(dosage, q).map(d => d.time)).toEqual(due);
        expect(due.filter(t => t < "2027-01-11").map(t => t.slice(8, 16))).toEqual(expected);
        expect(at.every(t => new Date(t).getUTCDay() === 1)).toBe(true);
      }
      expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 2 * value, quantityKind: "maximum" });
      expect(JSON.stringify(dosage)).toBe(snapshot);
    }
  }
});

it("keeps non-equivalent amounts, multiple positions, ranges and offsets unresolved", () => {
  for (const source of [
    "Take 2 tablets at 20:00 on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.",
    "Take 5 mL at bedtime on Mondays and Thursdays, hold 5 mg on Monday if dizzy.",
    "Take about 5 mL at bedtime on Mondays and Thursdays, hold 5 mL on Monday if dizzy.",
    "Take 1 to 2 tablets at bedtime on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.",
    "Take 1 tablet 30 minutes before bedtime on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.",
    "Take 1 tablet in the morning and at bedtime on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.",
    "Take 1 tablet at 08:00 and 20:00 on Mondays and Thursdays, hold 1 tablet on Monday if dizzy."
  ]) {
    for (const dosage of views(source)) {
      const q = { ...week, eventClock: { MORN: "07:15", HS: "07:15" }, evaluateCondition: () => false };
      for (const read of [() => nextDueDoses(dosage, q), () => nextDueDosesDetailed(dosage, q),
        () => calculateTotalUnits({ dosage, ...q })]) {
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    }
  }
});

it("keeps a clinician's error and the selected clinic clock intact for a matched dose", () => {
  const failure = new Error("review the condition");
  for (const dosage of views("Take 1 tablet at bedtime on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.")) {
    const q = { ...week, eventClock: { MORN: "07:15", HS: "13:45" }, evaluateCondition: () => { throw failure; } };
    for (const read of [() => nextDueDoses(dosage, q), () => nextDueDosesDetailed(dosage, q),
      () => calculateTotalUnits({ dosage, ...q })]) expect(read).toThrow(failure);
    expect(nextDueDoses(dosage, { ...q, evaluateCondition: () => false })[0]).toBe("2027-01-07T13:45:00+00:00");
  }
});
