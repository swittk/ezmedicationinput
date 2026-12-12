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

it.each(["repeat 2 tablets", "retake 2 tablets", "repeat the dose", "repeat 2 blood tests"])(
  "preserves a timed activity on %s in the abbreviated directions", head => {
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(lead + head + " before exercise PRN", options)) {
      for (const style of ["long", "short"] as const) {
        const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
        expect(en.match(/before exercise/giu)).toHaveLength(1);
        expect(en.match(/as needed/giu)).toHaveLength(1);
        const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
        // An uncoded nominal keeps the complete source phrase in Thai.
        if (head.endsWith("tests")) {
          expect(th.match(/repeat 2 blood tests before exercise PRN/giu)).toHaveLength(1);
        } else {
          expect(th.match(/ก่อนออกกำลังกาย/gu)).toHaveLength(1);
          expect(th.match(/เมื่อจำเป็น/gu)).toHaveLength(1);
        }
      }
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head.endsWith("tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });
