import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

it.each([
  [lead + "repeat 2 tablets with food PRN", "C", "PRN"],
  [lead + "repeat 2 tablets with a meal PRN", "C", "PRN"],
  [lead + "repeat 2 tablets with meals PRN for pain", "C", "PRN for pain"],
  [lead + "retake 2 tablets with food PRN", "C", "PRN"],
  [lead + "repeat 2 tablets with breakfast PRN", "CM", "PRN"],
  [lead + "repeat 2 tablets with food if needed", "C", "needed"],
  [lead + "repeat 2 tablets with food PRN for 3 days", "C", "PRN"],
  [lead + "repeat the dose with food PRN", "C", "PRN"],
  [lead + "repeat 2 blood tests with food PRN", "C", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด พร้อมอาหาร PRN", "C", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด พร้อมอาหาร ถ้าจำเป็น", "C", "needed"]
])("retains the selected meal and its own indication in %s", (source, timing, indication) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(graph?.actions).toHaveLength(1);
    const args = graph?.actions[0].args;
    expect(args?.filter(arg => arg.role === "time")).toMatchObject([{ normalized: timing, relation: "with" }]);
    if (source.endsWith("3 days"))
      expect(args?.find(arg => arg.role === "duration")?.quantity?.value).toBe(3);
    if (indication === "needed") expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    else expect(args?.find(arg => arg.role === "manner")?.text).toBe(indication);
    for (const style of ["long", "short"] as const) {
      const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(en.match(/with (?:food|breakfast)/giu)).toHaveLength(1);
      if (timing === "C" && !source.includes("blood tests")) {
        const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
        expect(th.match(/พร้อมอาหาร/gu)).toHaveLength(1);
      }
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (source.includes("blood tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([["with food PRN", 25], ["with food every 6 hours PRN", 33]] as const)(
  "preserves the independent provider schedule in %s", (tail, expected) => {
    const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
    for (const dosage of views(lead + "retake 2 tablets " + tail, options)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[1].asNeeded).toBe(true);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(expected);
    }
  });
