import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 12 };
function prescription(amount: number, target: string, threshold: number) {
  return `Take ${amount} ${amount === 1 ? "tablet" : "tablets"} at 08:00 and 20:00 daily${target.includes("morning") || target.includes("evening") ? ", but" : ";"} hold ${target} if blood pressure is below ${threshold} mmHg.`;
}
function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    toFhirR5Dosages(structuredClone(p.fhirNext))];
}
function due(dosage: ReturnType<typeof views>[number], bloodPressure: number) {
  const details = nextDueDosesDetailed(dosage, { ...query,
    evaluateCondition: c => evaluateMedicationCondition(c, { "blood pressure": bloodPressure }) });
  return details.filter(x => x.time.startsWith("2027-01-04")).map(x =>
    [x.time.slice(11, 16), x.administration.amounts?.[0]?.quantity.value]);
}

it.each([["20:00", "08:00", "20:00"], ["only the 20:00 dose", "the morning dose", "the evening dose"]])(
  "keeps %s, %s, and %s on their own measured prescriptions and thresholds", (first, second, third) => {
    const text = [prescription(1, first, 100), prescription(2, second, 101), prescription(3, third, 102)].join(" ");
    for (const dosage of views(text)) {
      const expected = [["08:00", 1], ["08:00", 3], ["20:00", 2]];
      expect(due(dosage, 90)).toEqual(expected);
      expect(due(dosage, 101)).toEqual([["08:00", 1], ["08:00", 2], ["08:00", 3], ["20:00", 1], ["20:00", 2]]);
      for (const [bp, units] of [[90, 6], [100, 7], [101, 9], [110, 12]]) {
        expect(calculateTotalUnits({ ...query, dosage,
          evaluateCondition: c => evaluateMedicationCondition(c, { "blood pressure": bp }) }).totalUnits).toBe(units);
      }
    }
  });

it("keeps both real clocks and a nonmatching 13:00 restriction on its own prescription", () => {
  const text = [prescription(1, "20:00", 100), prescription(2, "13:00", 101), prescription(3, "20:00", 102)].join(" ");
  for (const dosage of views(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.filter(r => r.conditionAllocationUnresolved).map(r => r.amounts?.[0]?.quantity.value)).toEqual([2]);
    expect(due(dosage, 90)).toEqual([["08:00", 1], ["08:00", 2], ["08:00", 3], ["20:00", 2]]);
  }
});

it("does not reuse the last restriction on a separately measured unguarded medicine", () => {
  const text = [prescription(1, "20:00", 100), prescription(2, "08:00", 101), "Take 4 tablets at 12:00 daily."].join(" ");
  for (const dosage of views(text)) {
    expect(due(dosage, 90)).toEqual([["08:00", 1], ["12:00", 4], ["20:00", 2]]);
  }
});
