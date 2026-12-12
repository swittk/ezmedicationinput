import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const start = "Take 1 tablet now, ", repeat = start + "repeat 2 tablets every 6 hours at bedtime ";
const thai = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน ";
function views(source: string, options?: ParseOptions) {
  const before = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(before);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  repeat + "if needed for 3 days", repeat + "if needed 3 days",
  start + "repeat 2 tablets daily if needed for 3 days",
  start + "repeat the dose every 6 hours if needed for 3 days",
  thai + "ถ้าจำเป็น เป็นเวลา 3 วัน", thai + "ถ้าจำเป็น 3 วัน"
])("keeps the measured course outside the closed predicate in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    const periods = graph?.actions[0].args.filter(a => a.role === "duration");
    expect(periods).toMatchObject([{ relation: "for", quantity: { value: 3, unit: "d" } }]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split("for 3 days")).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("เป็นเวลา 3 วัน")).toHaveLength(2);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([repeat + "when needed for 1 week", thai + "เมื่อจำเป็น เป็นเวลา 1 สัปดาห์"])
("leaves When on the timed action in %s", source => {
  for (const dosage of views(source)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "when")?.condition).toMatchObject({ conceptId: "needed" });
    expect(graph?.actions[0].args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 1, unit: "wk" });
  }
});

it("retains both endpoints of the selected course", () => {
  for (const dosage of views(repeat + "if needed for 2 to 4 days")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const arg = row.syntax?.instructionGraph?.actions[0].args.find(a => a.role === "duration");
    expect(arg?.quantity).toMatchObject({ range: { low: 2, high: 4 }, unit: "d" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it("retains a non-dose procedure with its own course", () => {
  for (const dosage of views(start + "repeat 2 blood tests daily at bedtime if needed for 3 days")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object" }, { role: "time" }, { role: "time" }, { role: "duration", quantity: { value: 3 } }
    ]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each(["pain persists for 3 days", "needed for 3 days of travel", "dizzy for 3 days"])
("retains the complete indication in %s", reason => {
  for (const dosage of views(repeat + "if " + reason)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ text: reason });
    expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
  }
});

it("keeps a registered whole indication intact", () => {
  const text = "needed for 3 days";
  const definition = { text, coding: { system: "urn:clinic", code: "exact" },
    i18n: { en: "Clinic condition", th: "อาการคลินิก" } };
  for (const dosage of views(start + "repeat 2 tablets daily at bedtime if " + text,
      { symptomMap: { [text]: definition } })) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ coding: definition.coding });
    expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
  }
});
