import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText?.trim() || "").toBe("");
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  ["Hold 5 mL. twice daily", "twice daily"],
  ["Withhold 5 mL. every 6 hours if dizzy", "every 6 hours"],
  ["Skip 5 mL. every 6 hours", "every 6 hours"],
  ["Avoid 5 mL. of honey twice daily", "twice daily"],
  ["งดยา 5 มล. ทุก 6 ชั่วโมง ถ้าเวียนหัว", "ทุก 6 ชั่วโมง"],
  ["งด 5 มล. วันละ 2 ครั้ง", "วันละ 2 ครั้ง"],
  ["งด 5 มล. น้ำผึ้ง วันละ 2 ครั้ง", "วันละ 2 ครั้ง"]
])("keeps the cadence on the same measured warning in %s", (source, cadence) => {
  for (const dosage of forms(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    const args = graph?.actions[0].args;
    expect(args?.find(arg => arg.role === "object")?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(args?.find(arg => arg.role === "time")?.text).toBe(cadence);
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).not.toMatch(/\b(use|take)\b/i);
    if (source.includes("dizzy") || source.includes("เวียนหัว")) expect(en).toMatch(/if dizz/i);
  }
});

it.each(["งด 5 มล. วันละ 2 ครั้ง นาน 3 วัน", "Avoid 5 mL twice daily for 3 days",
  "Avoid 5 mL. twice daily for 3 days"])("keeps the course bound on %s", source => {
  for (const dosage of forms(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.find(arg => arg.role === "duration")?.quantity).toMatchObject({ value: 3, unit: "d" });
    expect(args?.some(arg => arg.role === "time")).toBe(true);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/\buse\b/i);
  }
});

it.each(["Hold 5 mL. Take 2 tablets daily", "งดยา 5 มล. กิน 2 เม็ดทุกวัน"])(
  "retains an independent administration after the unit in %s", source => {
    for (const dosage of forms(source))
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 14, unit: "tab" });
  });
