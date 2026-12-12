import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit, type MedicationConditionEvaluator } from "../src/types";

it.each([
  {
    source: "Wash your hands. Take 2 tablets in the morning and at bedtime on Sundays and Thursdays, " +
      "hold the morning dose on Sunday if pulse <60.",
    positions: ["MORN", "HS"], held: "sun", units: 2, actions: ["wash", "hold"],
    all: ["07T07:15", "07T22:00", "10T07:15", "10T22:00"], skip: "10T07:15"
  },
  {
    source: "Wash your hands. Take 1 tablet in the morning and at bedtime on Tuesdays and Thursdays " +
      "hold the morning dose on Tuesday if dizzy.",
    positions: ["MORN", "HS"], held: "tue", units: 1, actions: ["wash", "hold"],
    all: ["05T07:15", "05T22:00", "07T07:15", "07T22:00"], skip: "05T07:15"
  },
  {
    source: "Take 1 tablet at bedtime and in the morning on Mondays and Thursdays, " +
      "hold the bedtime dose on Monday if dizzy.",
    positions: ["HS", "MORN"], held: "mon", units: 1, actions: ["hold"],
    all: ["04T07:15", "04T22:00", "07T07:15", "07T22:00"], skip: "04T22:00"
  }
])("keeps the weekday Hold on the first shared position in $source", ({source, positions, held, units, actions, all, skip}) => {
  const p = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(m => m.schedule?.recurrence?.anchors)).toEqual(positions.map(position => [position]));
    expect(rows[0].conditionTarget?.excludedWeekdays).toEqual([held]);
    expect(rows[1].conditionTarget).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(actions);
    expect(rows[1].syntax?.instructionGraph?.actions ?? []).toEqual([]);
    for (const active of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, { dizzy: active, pulse: active ? 59 : 60 });
      const options = { from, orderedAt: from, timeZone: "UTC", limit: 12, evaluateCondition,
        eventClock: { MORN: "07:15", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
      const due = nextDueDosesDetailed(dosage, options).filter(dose => dose.time < "2027-01-11");
      expect(due.map(dose => dose.time.slice(8, 16))).toEqual(active ? all.filter(time => time !== skip) : all);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(units * (active ? 3 : 4));
    }
  }
}, 30000);
