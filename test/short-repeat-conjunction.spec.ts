import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now and ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

const every = " every 6 hours at bedtime PRN";

it.each([
  lead + "repeat 2 tablets" + every,
  lead + "repeat the dose" + every,
  lead + "retake 2 tablets" + every,
  lead + "repeat 2 blood tests" + every,
  "กิน 1 เม็ดทันที และกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง ก่อนนอน PRN"
])("keeps the conjoined Repeat and its own timing in both labels for %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  const tests = source.includes("blood tests");
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    expect(stages[0].administrations[0].asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (tests) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
    for (const style of ["short", "long"] as const) {
      const label = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(label.match(/ and (?:repeat|retake) /giu)).toHaveLength(1);
      expect(label.match(/every 6 hours/giu)).toHaveLength(1);
      expect(label.match(/as needed/giu)).toHaveLength(1);
      expect(label.match(/bedtime/giu)).toHaveLength(1);
      expect(label).not.toMatch(/ then /iu);
      const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("และ");
      expect(th).not.toContain("จากนั้น");
      // Keep the complete unregistered phrase in English. The full
      // label capitalizes its first word at the action boundary.
      if (tests) expect(th).toContain((style === "long" ? "Repeat" : "repeat") + " 2 blood tests" + every);
      else {
        expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
        expect(th.match(/เมื่อจำเป็น/gu)).toHaveLength(1);
        expect(th.match(/ก่อนนอน/gu)).toHaveLength(1);
      }
    }
  }
});

it.each([", then ", " or "])("keeps an explicit %s between the selected administrations", join => {
  for (const dosage of views("Take 1 tablet now" + join + "repeat 2 tablets" + every)) {
    const label = formatSig(dosage, "short", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain(join.trim() === "or" ? " or " : " then ");
    expect(label.match(/repeat 2 tablets/giu)).toHaveLength(1);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({
      code: join.trim() === "or" ? "alternative-choice-required" : "timing-required"
    }));
  }
});
