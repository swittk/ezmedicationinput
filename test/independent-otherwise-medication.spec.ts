import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const once = "If pulse < 60, do not take; otherwise take 1 tablet daily without chewing";
const capsules = "Take 2 capsules at 18:00 for 2 days";
const options = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } },
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 4
};
const noon = ["2027-01-01T18:00:00+00:00", "2027-01-02T18:00:00+00:00"];
const mixed = ["2027-01-01T08:00:00+00:00", noon[0], "2027-01-02T08:00:00+00:00", noon[1]];
const evaluator = (pulse: number) => (c: Parameters<typeof evaluateMedicationCondition>[0]) =>
  evaluateMedicationCondition(c, { pulse, "ชีพจร": pulse });

describe("an authored Otherwise dose keeps its own measured predicate", () => {
  it.each([capsules + ". " + once, once + ". " + capsules])(
    "does not move the pulse condition onto an independent course: %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(dosage);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const capsule = rows.find(row => row.amounts?.[0]?.quantity?.unit === "cap");
      const tablet = rows.find(row => row.amounts?.[0]?.quantity?.unit === "tab");
      expect(rows).toHaveLength(2);
      expect(capsule?.amounts?.[0]?.quantity?.value).toBe(2);
      expect(capsule?.predicate).toBeUndefined();
      expect(tablet?.amounts?.[0]?.quantity?.value).toBe(1);
      expect(tablet?.predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 }
      });
      expect(tablet?.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "chew")?.polarity)
        .toBe("negate");
      const closed = { ...options, evaluateCondition: evaluator(50) };
      const open = { ...options, evaluateCondition: evaluator(80) };
      expect(nextDueDoses(dosage, closed)).toEqual(noon);
      expect(nextDueDoses(dosage, open)).toEqual(mixed);
      expect(calculateTotalUnits({ ...closed, dosage })).toMatchObject({ totalUnits: 4, unit: "cap" });
      expect(() => calculateTotalUnits({ ...open, dosage })).toThrow(/cannot sum medication supply/i);
      expect(course.instruction).toBe(source);
    }
  });

  it.each([
    [once, "pulse", 2],
    ["ถ้าชีพจร < 60 ห้ามกิน มิฉะนั้นกิน 1 เม็ด วันละ 2 ครั้ง โดยไม่เคี้ยว", "ชีพจร", 4]
  ] as const)("holds only when the authored measured guard applies: %s", (source, name, count) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "not", condition: { kind: "measurement", name, value: 60 } });
      expect(nextDueDoses(dosage, { ...options, limit: count, evaluateCondition: evaluator(50) })).toEqual([]);
      expect(calculateTotalUnits({ ...options, dosage, evaluateCondition: evaluator(80) }).totalUnits).toBe(count);
    }
  });
});
