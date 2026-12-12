import { expect, it } from "vitest";
import { evaluateMedicationCondition, EventTiming, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["If pulse is below 55 bpm, take 1 tablet at bedtime; If systolic BP exceeds 160 mmHg, take 2 tablets at noon or once daily",
    "pulse", 55, [1, 2, 2], 1],
  ["ถ้าชีพจรต่ำกว่า 60 ให้กิน 1 เม็ดตอนเที่ยงหรือวันละครั้ง; ถ้าความดันตัวบนเกิน 160 ให้กิน 2 เม็ดก่อนนอน",
    "ชีพจร", 60, [1, 1, 2], 0]
] as const)("keeps the local alternatives independent of the other guard in %s",
  (source, name, threshold, amounts, index) => {
    const result = parseSig(source);
    for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const doses = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(doses.map(dose => dose.amounts?.[0].quantity?.value)).toEqual(amounts);
      const first = doses[index].choice!, second = doses[index + 1].choice!;
      expect(first.groupId).toBeTruthy();
      expect(second.groupId).toBe(first.groupId);
      expect(second.branchId).not.toBe(first.branchId);
      expect(doses[index ? 0 : 2].choice).toBeUndefined();
      for (const [offset, dose] of doses.entries()) {
        const guardedByPulse = offset < (index ? 1 : 2);
        expect(dose.predicate).toMatchObject(guardedByPulse
          ? { name, operation: "lt", value: threshold }
          : { name: "sbp", operation: "gt", value: 160 });
      }
      const start = "2027-01-04T00:00:00Z";
      for (const choice of [first, second]) {
        const query = (pulse: number, sbp: number) => nextDueDoses(input, {
          orderedAt: start, from: start, timeZone: "UTC", limit: 1,
          eventClock: { HS: "22:00", [EventTiming.Noon]: "12:15" },
          // Explicit QD uses its code default. Uncoded daily uses the frequency default.
          frequencyDefaults: { byCode: { QD: ["07:30"] }, byFrequency: { "freq:1/d": ["07:30"] } },
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: condition => evaluateMedicationCondition(condition, { [name]: pulse, sbp })
        });
        expect(query(threshold, 160)).toEqual([]);
        const at = choice === first ? "12:15" : "07:30";
        expect(query(threshold - 1, 160)).toEqual(["2027-01-04T" + (index ? "22:00" : at) + ":00+00:00"]);
        expect(query(threshold, 161)).toEqual(["2027-01-04T" + (index ? at : "22:00") + ":00+00:00"]);
      }
    }
  });
