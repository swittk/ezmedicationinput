import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = {
  from: start, orderedAt: start, timeZone: "UTC", limit: 1,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day
};
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));

for (const { text, days } of [
  { text: "Take 1 tablet daily. Do not take 1 tablet between 8 am and 8 pm on Mondays and Wednesdays if dizzy.", days: ["mon", "wed"] },
  { text: "Take 1 tablet daily. Do not take 1 tablet between 8 am and 8 pm on Wednesdays and Mondays if dizzy.", days: ["wed", "mon"] },
  { text: "Take 1 tablet daily. Do not take 1 tablet between 8 am and 8 pm on Mondays and Wednesdays and Fridays if dizzy.", days: ["mon", "wed", "fri"] }
]) it("retains a single measured interval across every selected weekday in " + text, () => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.conditionTarget?.members).toBeUndefined();
    expect(row.conditionTarget).toMatchObject({
      dose: { value: 1, unit: "tab" }, excludedWeekdays: days,
      clockWindow: { start: "08:00:00", end: "20:00:00", endInclusive: true },
      condition: { kind: "not" }, allocationUnresolved: true
    });
    const at = (clock: string) => ({
      ...query, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } }
    });
    const abort = new Error("stop on evaluated condition");
    const stop = () => { throw abort; };
    for (const clock of ["07:00", "20:01"]) {
      const off = { ...at(clock), evaluateCondition: stop };
      expect(nextDueDoses(order, off)).toEqual([`2027-01-04T${clock}:00+00:00`]);
      expect(calculateTotalUnits({ ...off, dosage: order }).totalUnits).toBe(2);
    }
    for (const clock of ["08:00", "20:00"]) {
      const active = { ...at(clock), evaluateCondition: () => false };
      const inactive = { ...at(clock), evaluateCondition: () => true };
      expect(nextDueDoses(order, inactive)).toEqual([`2027-01-04T${clock}:00+00:00`]);
      expect(nextDueDosesDetailed(order, active).map(value => value.time))
        .toEqual([`2027-01-05T${clock}:00+00:00`]);
      expect(calculateTotalUnits({ ...active, dosage: order }).totalUnits).toBe(1);
      expect(calculateTotalUnits({ ...inactive, dosage: order }).totalUnits).toBe(2);
      const inspected: string[] = [];
      expect(calculateTotalUnits({
        ...active, dosage: order, durationValue: 7,
        evaluateCondition(_condition, time) { inspected.push(time); return false; }
      }).totalUnits).toBe(7 - days.length);
      expect(inspected).toEqual([4, 6, 8].slice(0, days.length).map(day => `2027-01-0${day}T${clock}:00+00:00`));
      const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
      for (const options of [at(clock), { ...at(clock), evaluateCondition: () => undefined }]) {
        expect(() => nextDueDoses(order, options)).toThrowError(unresolved);
        expect(() => calculateTotalUnits({ ...options, dosage: order })).toThrowError(unresolved);
      }
      expect(() => nextDueDoses(order, { ...at(clock), evaluateCondition: stop })).toThrow(abort);
    }
  }
});
