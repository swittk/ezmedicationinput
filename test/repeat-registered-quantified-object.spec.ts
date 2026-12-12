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
  // A count alone can begin a frequency. Its registered noun
  // still closes the Object before a medication can take that time.
  [lead + "repeat ", "2", "every morning at 08:00", true],
  [lead + "retake ", "2", "every night at 22:00", true],
  [lead + "repeat ", "3", "every Monday", true],
  [lead + "repeat ", "2", "every 6 hours", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2", "ทุกเช้า", true],
  [lead + "repeat ", "2 tablets", "every Monday", false],
  [lead + "repeat ", "2 tablets", "every Monday and Friday", false],
  [lead + "retake ", "2 tablets", "every Monday", false],
  [lead + "repeat ", "2 blood tests", "every Monday", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "ทุกวันจันทร์", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "ทุกเช้า", false]
] as const)("keeps the registered object intact in %s%s %s", (start, amount, name, procedure) => {
  const object = amount + " " + name + " PRN";
  const options: ParseOptions = {
    ...(start.includes("retake") ? { instructionActionMap: { retake } } : {}),
    instructionConceptMap: { [name]: { role: AdviceArgumentRole.Object, code: "map", display: "registered item" } }
  };
  for (const dosage of views(start + object, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "object", text: object }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(object.toLowerCase());
  }
});
