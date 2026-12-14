import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const options = {
  from: start, orderedAt: start, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" }
};

it.each([
  { text: "Take 1 capsule every morning and evening, hold the morning dose if dizzy.", hold: 0, state: "dizzy", amount: 1, later: "EVE" },
  { text: "Take 1 capsule every morning and evening, hold the evening dose if dizzy.", hold: 1, state: "dizzy", amount: 1, later: "EVE" },
  { text: "Take 2 tablets in the morning and evening; hold the evening dose if nauseous.", hold: 1, state: "nauseous", amount: 2, later: "EVE" },
  { text: "Take 1 tablet in the morning and at bedtime, hold the morning dose if dizzy.", hold: 0, state: "dizzy", amount: 1, later: "HS" }
])("restricts the named dose alone in $text", ({ text, hold, state, amount, later }) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view)) as typeof view;
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], [later]]);
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].amounts?.[0]?.quantity?.value).toBe(amount);
      expect(rows[i].predicate?.kind).toBe(i === hold ? "not" : undefined);
      expect(rows[i].syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "hold") ?? false).toBe(i === hold);
    }
    for (const present of [false, true]) {
      const evaluateCondition = (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(p, { [state]: present });
      const hours = ["08:00", later === "HS" ? "22:00" : "18:00"];
      if (present) hours.splice(hold, 1);
      const expected: string[] = [];
      for (let d = 4; d <= 10; d++) for (const hour of hours)
        expected.push("2027-01-" + (d < 10 ? "0" : "") + d + "T" + hour + ":00+00:00");
      expect(nextDueDoses(dosage, { ...options, evaluateCondition, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, evaluateCondition }).totalUnits).toBe(amount * expected.length);
    }
  }
});
