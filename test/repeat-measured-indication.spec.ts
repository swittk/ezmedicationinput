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
  [lead + "retake 2 tablets 30 minutes before meals PRN", "before", "PRN"],
  [lead + "retake 2 tablets 30 minutes after meals PRN for pain", "after", "PRN for pain"],
  [lead + "repeat 2 tablets 30 minutes before meals PRN", "before", "PRN"],
  [lead + "repeat the dose 30 minutes before meals PRN", "before", "PRN"],
  [lead + "repeat 2 blood tests 30 minutes before meals PRN", "before", "PRN"],
  [lead + "repeat 2 tablets 30 minutes before meals if needed", "before", "needed"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด 30 นาที ก่อนอาหาร PRN", "before", "PRN"]
])("binds the measured event and indication to the same action in %s", (source, relation, indication) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.offset).toBeUndefined();
    const graph = row.syntax?.instructionGraph, args = graph?.actions[0].args;
    expect(args?.filter(arg => arg.role === "time")).toMatchObject([
      { relation, normalized: "C", quantity: { value: 30, unit: "min" } }
    ]);
    if (indication === "needed") expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    else expect(args?.find(arg => arg.role === "manner")?.text).toBe(indication);
    for (const style of ["long", "short"] as const) {
      for (const locale of ["en", "th"] as const) {
        const label = formatSig(dosage, style, { locale, realizationMode: "normalized" });
        expect(label.match(/30/gu)).toHaveLength(1);
      }
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (source.includes("blood tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it("respects an explicitly dose-defining head with its own measured schedule", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets 30 minutes before meals PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["AC"]);
    expect(rows[1].schedule?.recurrence?.offset).toBe(30);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(25);
  }
});
