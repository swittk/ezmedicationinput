import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type MedicationCondition } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 20,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const evaluation = (dialysis: boolean) => (value: MedicationCondition) =>
  value.kind === "text" ? dialysis : value.kind === "not" ? !dialysis : undefined;
function views(text: string, locale?: "en" | "th") {
  const result = parseSig(text, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}
function due(dosage: ReturnType<typeof views>[number], dialysis: boolean) {
  return nextDueDoses(dosage, { ...query, evaluateCondition: evaluation(dialysis) })
    .filter(time => time.slice(0, 10) < "2027-01-06");
}

it("keeps a dialysis-day Hold on the original dose beside a different independently timed dose", () => {
  const warning = "hold dose on dialysis days";
  const text = "Take 1 tablet daily; " + warning + ". Take 2 tablets at 13:00.";
  for (const dosage of views(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].predicate).toMatchObject({ kind: "not", condition: { kind: "text", text: "dialysis days" } });
    expect(rows[0].syntax?.instructionGraph?.actions.map(action => action.sourceText)).toEqual([warning]);
    expect(rows[0].excludedWeekdays).toBeUndefined();
    expect(rows[1].predicate).toBeUndefined();
    expect(rows[1].conditionTarget).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["13:00:00"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    expect(due(dosage, false)).toHaveLength(4);
    expect(due(dosage, true).map(time => time.slice(11, 16))).toEqual(["13:00", "13:00"]);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: evaluation(false) }).totalUnits).toBe(6);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: evaluation(true) }).totalUnits).toBe(4);
  }
});

it("keeps repeated complete Day warnings on their exact tablet occurrences", () => {
  const warning = "hold dose on dialysis days";
  const text = "Take 1 tablet daily; " + warning + ". Take 2 tablets daily; " + warning +
    ". Take 3 tablets daily; " + warning + ".";
  for (const dosage of views(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2, 3]);
    let preceding = -1;
    for (const row of rows) {
      const actions = row.syntax?.instructionGraph?.actions;
      expect(actions?.map(action => action.sourceText)).toEqual([warning]);
      expect(actions![0].span.start).toBeGreaterThan(preceding);
      preceding = actions![0].span.start;
      expect(row.predicate).toMatchObject({ kind: "not", condition: { kind: "text", text: "dialysis days" } });
      expect(row.conditionTarget).toBeUndefined();
    }
    expect(due(dosage, false)).toHaveLength(6);
    expect(due(dosage, true)).toHaveLength(0);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: evaluation(false) }).totalUnits).toBe(12);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: evaluation(true) }).totalUnits).toBe(0);
  }
});

it.each([
  ["Take 1 tablet twice daily; hold the morning dose on treatment days.", "en"],
  ["กิน 1 เม็ด วันละสองครั้ง; งดยามื้อเช้าในวันฟอกไต.", "th"]
] as const)("does not promote an opaque course qualifier to a selected Day predicate: %s", (text, locale) => {
  for (const dosage of views(text, locale)) {
    const [row] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(row.amounts?.[0]?.quantity.value).toBe(1);
    expect(row.predicate).toBeUndefined();
    expect(row.conditionTarget).toBeUndefined();
    expect(due(dosage, false)).toHaveLength(4);
    expect(due(dosage, true)).toHaveLength(4);
  }
});
