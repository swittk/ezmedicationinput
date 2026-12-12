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
  [lead + "repeat 2 tablets at 08:00 daily", "08:00", "08:00", 9],
  [lead + "repeat 2 tablets in the morning once daily", "09:00", "09:00", 9],
  [lead + "repeat 2 tablets at bedtime daily", "22:00", "22:00", 9],
  [lead + "repeat 2 tablets before meals twice daily", "08:00", "20:00", 17],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ก่อนนอน วันละครั้ง", "22:00", "22:00", 9],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ก่อนอาหาร วันละ 2 ครั้ง", "08:00", "20:00", 17]
] as const)("selects the same measured dose for the point and its following cadence in %s", (source, start, next, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, repeat] = stages[0].administrations;
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(repeat.amounts?.[0].quantity?.value).toBe(2);
    expect(repeat.asNeeded).toBeFalsy();
    expect(repeat.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    const due = nextDueDoses(dosage, { ...query, limit: 3 });
    expect(due[0]).toBe(immediate);
    expect(due.slice(1).map(t => t.slice(8, 16))).toEqual(["01T" + start, (total === 17 ? "01T" : "02T") + next]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("Take 2 tablets orally");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("ซ้ำ");
  }
});

it.each([
  "repeat 2 tablets at bedtime every 6 hours",
  "repeat 2 tablets at 08:00 daily PRN",
  "retake 2 tablets at 08:00 daily"
])("does not confer a new independent administration on %s", tail => {
  for (const dosage of views(lead + tail, { instructionActionMap: { retake } })) {
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
