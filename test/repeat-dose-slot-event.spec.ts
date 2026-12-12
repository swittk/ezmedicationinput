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

it.each([
  [lead + "repeat the dose after meals PRN for pain", "medication-dose", "after"],
  [lead + "repeat the dose before meals PRN", "medication-dose", "before"],
  [lead + "repeat dose after meals", "medication-dose", "after"],
  [lead + "repeat the medication after meals PRN for pain", "product", "after"],
  [lead + "repeat the dose after meals if needed", "medication-dose", "after"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ขนาดยา หลังอาหาร PRN", "medication-dose", "after"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ยาก่อนอาหาร PRN", "product", "before"]
])("keeps the meal on the medication reference in %s", (source, id, relation) => {
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.[0].conceptId).toBe(id);
    expect(args?.[1]).toMatchObject({ role: "time", relation });
    if (source.includes("PRN")) expect(args?.[2]).toMatchObject({
      role: "manner", text: source.includes("pain") ? "PRN for pain" : "PRN"
    });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
    for (const style of ["short", "long"] as const) {
      const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
      expect(en.match(/(?:before|after) food/giu)).toHaveLength(1);
      expect(th.match(/(?:ก่อน|หลัง)อาหาร/gu)).toHaveLength(1);
      if (source.includes("pain")) {
        expect(en.match(/pain/giu)).toHaveLength(1);
        expect(th.match(/เมื่อปวด/gu)).toHaveLength(1);
      }
    }
  }
});

it("leaves the tablet count complete for a timed test without a medication reference", () => {
  for (const dosage of views(lead + "repeat 2 blood tests after meals PRN")) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    expect(stages[0].administrations[0].asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});
