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

it.each(["en", "th"] as const)("keeps each %s discourse-marked Clock restriction only on its original prescription", locale => {
  const clauses = [
    ["06:00", "18:00", "18:00", 98],
    ["07:00", "19:00", "07:00", 101],
    ["08:00", "20:00", "20:00", 102]
  ] as const;
  const text = clauses.map(([first, second, held, threshold], i) => locale === "en"
    ? "Take " + (i + 1) + " " + (i ? "tablets" : "tablet") + " at " + first + " and " + second +
      " daily, but hold only the " + held + " dose if blood pressure is below " + threshold + " mmHg"
    : "กิน " + (i + 1) + " เม็ด เวลา " + first + " และ " + second + " ทุกวัน, แต่ งดยา " +
      held + " ถ้า SBP < " + threshold).join(". ");
  const p = parseSig(text, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 1, 2, 2, 3, 3]);
    for (let i = 0; i < clauses.length; i++) {
      const [first, second, held, threshold] = clauses[i];
      const pair = rows.slice(i * 2, i * 2 + 2);
      expect(pair.map(row => row.schedule?.recurrence?.clocks?.[0])).toEqual([first + ":00", second + ":00"]);
      expect(pair[held === first ? 1 : 0].predicate).toBeUndefined();
      expect(pair[held === first ? 0 : 1].predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", operation: "lt", value: threshold }
      });
    }
    for (const [bp, expected, total] of [
      [90, [["06:00", 1], ["08:00", 3], ["19:00", 2]], 6],
      [100, [["06:00", 1], ["08:00", 3], ["18:00", 1], ["19:00", 2]], 7],
      [110, [["06:00", 1], ["07:00", 2], ["08:00", 3], ["18:00", 1], ["19:00", 2], ["20:00", 3]], 12]
    ] as const) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { "blood pressure": bp, sbp: bp });
      const details = nextDueDosesDetailed(dosage, { ...query, evaluateCondition });
      expect(details.filter(x => x.time.startsWith("2027-01-04")).map(x =>
        [x.time.slice(11, 16), x.administration.amounts?.[0]?.quantity.value])).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(total);
    }
  }
});

it("never rebinds an authored contrast to a subsequent independent matching Clock", () => {
  for (const dosage of views("Take 1 tablet at 08:00 and 20:00 daily, but hold only 20:00 if blood pressure is below 100 mmHg. " +
    "Take 2 tablets at 20:00.")) {
    expect(due(dosage, 90)).toEqual([["08:00", 1], ["20:00", 2]]);
    expect(due(dosage, 110)).toEqual([["08:00", 1], ["20:00", 1], ["20:00", 2]]);
  }
});

it("does not interpret an opaque qualifier as a registered discourse marker", () => {
  const text = "Take 1 tablet at 08:00 and 20:00 daily, perhaps hold only 20:00 if blood pressure is below 100 mmHg.";
  const p = parseSig(text);
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.some(row => row.amounts?.length && (row.conditionTarget || row.predicate))).toBe(false);
  }
});
