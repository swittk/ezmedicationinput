import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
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
  [lead + "repeat ", "2 tablets every morning sickness PRN", false],
  [lead + "repeat ", "2 tablets every morning sickness", false],
  [lead + "retake ", "2 tablets every morning sickness PRN", false],
  [lead + "repeat ", "2 blood tests every morning sickness PRN", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด ทุกเช้า Zorbel PRN", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 รายการ ทุกเช้า Zorbel PRN", true]
] as const)("keeps the unresolved nominal intact in %s%s", (start, nominal, procedure) => {
  const options = start.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(start + nominal, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions![0].args).toMatchObject([{ role: "object", text: nominal }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      expect(label).toContain(nominal.toLowerCase());
      expect(label.match(/sickness|zorbel/gu)).toHaveLength(1);
    }
  }
});

it("honors the complete caller-defined Object even when its text contains a quantifier", () => {
  const text = "2 tablets every morning sickness PRN";
  const options: ParseOptions = { instructionConceptMap: {
    [text]: { code: "map", role: AdviceArgumentRole.Object, display: "registered item" }
  } };
  for (const dosage of views(lead + "repeat " + text, options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "object", text }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("registered item");
  }
});
