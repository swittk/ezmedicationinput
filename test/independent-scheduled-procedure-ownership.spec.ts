import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 3 };
function views(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}
it.each([
  ["Take 1 tablet at noon. Clean skin twice daily.", "clean"],
  ["กิน 1 เม็ดตอนเที่ยง. ล้างแผลวันละ 2 ครั้ง", "wash"]
])("does not charge an independent scheduled procedure to the medicine: %s", (text, action) => {
  for (const dosage of views(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(rows[1].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe(action);
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[1].schedule?.recurrence?.frequency).toBe(2);
    expect(rows[1].syntax?.instructionGraph?.primaryOwnership).toMatchObject({ instructionOnly: true, administrationActionIndex: 0 });
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-01T20:00:00+00:00"
    ]);
  }
});
it.each([true, false])("uses the provider's actual dose license after wire detachment: %s", definesDose => {
  const options: ParseOptions = { instructionActionMap: { lavage: { code: "clinic-lavage", display: "Lavage",
    semanticClass: "procedure", procedural: true, definesDose, argumentParser: "site-relation", realizer: "site-relation" } } };
  for (const dosage of views("Take 1 tablet at noon. Lavage hands twice daily.", options)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows[1].syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "clinic-lavage" },
      args: [{ role: AdviceArgumentRole.Site, normalized: "hands" }] });
    expect(rows[1].syntax?.instructionGraph?.primaryOwnership?.instructionOnly ?? false).toBe(!definesDose);
  }
});
it("retains both independent unmeasured procedures, with different local cadences", () => {
  for (const source of views("Wash hands once daily. Clean skin twice daily.")) {
    const rows = importCanonicalCourse(source).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions[0].predicate.lemma)).toEqual(["wash", "clean"]);
    expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual([1, 2]);
    for (const row of rows) expect(row.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBe(true);
  }
});

it.each([
  ["Wash your hands. Take 1 tablet at noon.", "your hands"],
  ["ล้างมือ. กิน 1 เม็ดตอนเที่ยง", "มือ"]
])("retains a quantity-free anatomical instruction beside measurable supply: %s", (text, site) => {
  for (const dosage of views(text)) {
    const [procedure, medicine] = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(procedure.schedule).toBeUndefined();
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.syntax?.instructionGraph?.primaryOwnership).toEqual({ instructionOnly: true });
    expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "wash" }, args: [{ role: AdviceArgumentRole.Site, text: site }] }
    ]);
    expect(medicine.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00", "2027-01-03T12:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("does not use quantity-free procedural ownership to clear an unresolved medication", () => {
  const source = "Wash your hands. Take Zorbix at 18:00.";
  const first = parseSig(source);
  const inputs = [first.meta.canonical.course!, first.fhir, first.fhirNext, toFhirR5Dosages(first.fhir, first.course)];
  const readings = [source];
  for (const locale of ["en", "th"] as const) for (const input of inputs) {
    const text = formatSig(structuredClone(input), "long", { locale, realizationMode: "normalized" });
    if (readings.indexOf(text) < 0) readings.push(text);
  }
  for (const text of readings) for (const dosage of views(text)) {
    const [procedure, medicine] = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(procedure.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBe(true);
    expect(medicine.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBeUndefined();
    const action = medicine.syntax?.instructionGraph?.actions[0];
    expect(action?.predicate.lemma).toBe("take");
    expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object, text: expect.stringMatching(/^Zorbix$/iu) }));
    expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, text: expect.stringMatching(/^18:00(?::00)?$/u) }));
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it("skips only the undosed procedure when the independent topical amount is real", () => {
  for (const dosage of views("Wash your hands. Apply 1 mL to the left arm at 08:00.")) {
    const [procedure, topical] = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(procedure.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBe(true);
    expect(topical.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBeUndefined();
    expect(topical.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "mL" });
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 7, unit: "mL" });
  }
});
