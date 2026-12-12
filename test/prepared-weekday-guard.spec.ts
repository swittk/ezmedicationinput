import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  type MedicationConditionEvaluator, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15" }, limit: 2 };
const schedule = "Pour 2 mL into your palm and rub onto your scalp in the morning on Monday and at 08:00 on Friday.";
const times = ["2027-01-04T07:15:00+00:00", "2027-01-08T08:00:00+00:00"];
const within = (at: string) => at < "2027-01-11";

it.each([{ day: "Friday", position: 1 }, { day: "Monday", position: 0 }])(
  "keeps the shared application and evaluates only the $day position",
  ({ day, position }) => {
    const r = parseSig(`${schedule} Hold on ${day} if pulse <60.`, { locale: "en" });
    expect(r.meta.leftoverText).toBeFalsy();
    expect(r.warnings).toEqual([]);
    const views = [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course),
      toFhirR5Dosages(r.fhirNext)];
    for (const value of views) {
      const before = JSON.stringify(value);
      const dosage = JSON.parse(before);
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.syntax?.site?.text).toBe("scalp");
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
        const graph = row.syntax!.instructionGraph!;
        expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe("your palm");
        expect(graph.actions[1].args.find(a => a.role === "site")?.text).toBe("your scalp");
      }
      expect(nextDueDoses(dosage, week)).toEqual(times);
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({
        totalUnits: 4, unit: "mL", quantityKind: "maximum"
      });
      for (const pulse of [50, 65, undefined]) {
        const atTimes: string[] = [];
        const evaluateCondition: MedicationConditionEvaluator = (predicate, at) => {
          if (within(at)) atTimes.push(at);
          return evaluateMedicationCondition(predicate, !within(at) ? { pulse: 65 } : pulse === undefined ? {} : { pulse });
        };
        const query = { ...week, evaluateCondition };
        const expected = pulse === 65 ? times : [times[1 - position]];
        expect(nextDueDoses(dosage, query).filter(within)).toEqual(expected);
        const rows = nextDueDosesDetailed(dosage, query).filter(row => within(row.time));
        expect(rows.map(row => row.time)).toEqual(expected);
        for (const row of rows) {
          expect(row.administration.target).toMatchObject({ text: "scalp" });
          expect(row.administration.method).toMatchObject({ text: "Rub" });
          expect(row.administration.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
        }
        expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
          totalUnits: expected.length * 2, unit: "mL", quantityKind: "scheduled"
        });
        expect(atTimes).toEqual([times[position], times[position], times[position]]);
      }
      expect(JSON.stringify(dosage)).toBe(before);
    }
  }
);
