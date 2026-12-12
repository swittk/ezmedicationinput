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
  ["every morning with milk PRN", "with milk", "substance", "milk"],
  ["every morning before meals PRN", "before food", "time", "meals"],
  ["every morning on Monday PRN", "on Monday", "time", "Monday"],
  ["every morning for vomiting", "for vomiting", "manner", "for vomiting"],
  ["every morning for blood tests", "for blood tests", "manner", "for blood tests"],
  ["every morning for pain despite rest", "for pain despite rest", "manner", "for pain despite rest"],
  ["every morning for severe pain", "for severe pain", "manner", "for severe pain"],
  ["ทุกเช้า สำหรับอาเจียนรุนแรง", "สำหรับอาเจียนรุนแรง", "manner", "สำหรับอาเจียนรุนแรง"],
  ["ทุกเช้า สำหรับโรคเอ", "สำหรับโรคเอ", "manner", "สำหรับโรคเอ"],
  ["ทุกเช้า หลังอาหาร PRN", "after food", "time", "อาหาร"],
  ["ทุกเช้า สำหรับอาเจียน", "for vomiting", "manner", "สำหรับอาเจียน"],
  ["ทุกเช้า พร้อมนม PRN", "with milk", "substance", "นม"]
] as const)("preserves separate repeat complements in %s", (tail, label, role, text) => {
  const thai = tail.startsWith("ทุก"), time = thai ? "ทุกเช้า" : "every morning";
  const cases = thai ? ["กินซ้ำ 2 รายการ", "กินซ้ำ 2 เม็ด"] :
    ["repeat 2 blood tests", "repeat 2 tablets", "retake 2 tablets"];
  for (const head of cases) {
    const procedure = head.includes("blood") || head.includes("รายการ");
    const source = (thai ? "กิน 1 เม็ดทันที, " : lead) + head + " " + tail;
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(source, options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length), source).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      const actions = row.syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      const args = actions![0].args;
      expect(args).toHaveLength(role === "manner" ? 3 : 4);
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: time, normalized: "MORN" }));
      expect(args).toContainEqual(expect.objectContaining({ role, text }));
      if (role !== "manner") expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (procedure) {
        expect(args[0]).toMatchObject({ role: "object", text: thai ? "2 รายการ" : "2 blood tests" });
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      } else {
        expect(args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/every morning/giu)).toHaveLength(1);
      expect(en.split(label)).toHaveLength(2);
      if (role !== "manner") expect(en.match(/as needed/giu)).toHaveLength(1);
      if (!procedure) expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("ทุกเช้า")).toHaveLength(2);
    }
  }
});

it("uses the complete stock finding while retaining custom wording on the repeat", () => {
  const options = { prnReasonMap: {
    Zorbel: { text: "Zorbel", coding: { system: "urn:test", code: "Z", display: "Zorbel" } }
  } };
  for (const [source, phrase] of [
    ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า PRN สำหรับปวด", "as needed for pain"],
    ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า สำหรับปวดศีรษะ", "as needed for headache"],
    [lead + "repeat 2 tablets every morning for Zorbel", "for Zorbel"]
  ]) for (const dosage of views(source, options)) {
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.split(phrase)).toHaveLength(2);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].asNeeded).toBeFalsy();
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
