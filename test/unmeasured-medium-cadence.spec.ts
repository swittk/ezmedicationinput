import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const week = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
function views(source: string, opts?: ParseOptions) {
  const p = parseSig(source, opts);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

it.each([
  ["Rinse mouth with water twice daily", "BID"],
  ["บ้วนปากด้วยน้ำวันละสองครั้ง", "BID"],
  ["Rinse mouth with water once daily", "QD"]
] as const)("keeps the cadence inside the unmeasured local procedure: %s", (source, code) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions?.[0]?.args).toMatchObject([
      { role: "substance", relation: "with", normalized: "water" },
      { role: "time", normalized: code, coding: { code } }
    ]);
  }
});

it("does not demote the amount when the procedure actually selects a measured dose", () => {
  for (const input of views("Rinse mouth with 15 mL water twice daily")) {
    const row = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0];
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 15, unit: "mL" });
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 210, unit: "mL" });
  }
});

it.each([
  "Rinse mouth with water twice daily; take 5 mL once daily",
  "Take 5 mL once daily. Rinse mouth with water twice daily.",
  "บ้วนปากด้วยน้ำวันละ 2 ครั้ง; รับประทาน 5 มิลลิลิตรวันละครั้ง"
])("keeps the measured dose and the procedure's own Time across a sentence: %s", source => {
  for (const input of views(source)) {
    const copy = JSON.parse(JSON.stringify(input)), rows = importCanonicalCourse(copy).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(rows[0].syntax?.instructionGraph?.actions?.[0]?.args).toMatchObject([
      { normalized: "water" }, { normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: copy })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it.each([
  "Take 5 mL; rinse mouth with water twice daily",
  "Rinse mouth with water twice daily; take 5 mL"
])("does not assign the separate procedure's frequency to an undated medication: %s", source => {
  for (const input of views(source)) {
    const copy = JSON.parse(JSON.stringify(input)), row = importCanonicalCourse(copy).stages[0].administrations[0];
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions?.[0]?.args).toMatchObject([{ normalized: "water" }, { normalized: "BID" }]);
    expect(() => calculateTotalUnits({ ...week, dosage: copy })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("recognizes the original provider's medium rather than a fixed word for water", () => {
  const options: ParseOptions = { instructionConceptMap: { zorem: {
    code: "clinic-rinse", role: AdviceArgumentRole.Substance, display: "zorem", i18n: { th: "น้ำคลินิก" }
  } } };
  for (const input of views("Rinse mouth with zorem twice daily; take 5 mL once daily.", options)) {
    const copy = JSON.parse(JSON.stringify(input)), row = importCanonicalCourse(copy).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions?.[0]?.args).toMatchObject([
      { role: "substance", relation: "with", coding: { code: "clinic-rinse" } }, { role: "time", coding: { code: "BID" } }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: copy })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("does not turn a negated rinse into an affirmative dose", () => {
  for (const input of views("Do not rinse mouth with water twice daily; take 5 mL once daily.")) {
    const copy = JSON.parse(JSON.stringify(input)), row = importCanonicalCourse(copy).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions?.[0]).toMatchObject({
      polarity: "negate", args: [{ normalized: "water" }, { normalized: "BID" }]
    });
    expect(calculateTotalUnits({ ...week, dosage: copy })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});
