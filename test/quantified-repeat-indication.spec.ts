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
  [lead + "repeat 2 tablets every morning PRN", "MORN", "PRN"],
  [lead + "retake 2 tablets every morning PRN for pain", "MORN", "PRN for pain"],
  [lead + "repeat the dose every morning PRN", "MORN", "PRN"],
  [lead + "repeat 2 blood tests every morning PRN", "MORN", "PRN"],
  [lead + "repeat 2 tablets each evening PRN", "EVE", "PRN"],
  [lead + "repeat 2 tablets every morning if needed", "MORN", "needed"],
  [lead + "repeat 2 tablets every morning PRN for 3 days", "MORN", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า PRN", "MORN", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า ถ้าจำเป็น", "MORN", "needed"]
])("selects the whole quantified Event on %s", (source, timing, indication) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax?.instructionGraph, args = graph?.actions[0].args;
    expect(args?.filter(arg => arg.role === "time")).toMatchObject([
      { authoredPhrase: true, normalized: timing }
    ]);
    if (source.endsWith("3 days"))
      expect(args?.find(arg => arg.role === "duration")?.quantity?.value).toBe(3);
    if (indication === "needed") expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    else expect(args?.find(arg => arg.role === "manner")?.text).toBe(indication);
    for (const style of ["long", "short"] as const) {
      const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(en.match(/every (?:morning|evening)/giu)).toHaveLength(1);
      if (timing === "MORN" && !source.includes("blood tests")) {
        const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
        expect(th.match(/ทุกเช้า/gu)).toHaveLength(1);
      }
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (source.includes("blood tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["2 tablets", "2 tablets every morning PRN"])("respects the registered span %s", phrase => {
  const options = { instructionConceptMap: {
    [phrase]: { role: AdviceArgumentRole.Object, code: "object", display: "mapped object" }
  } };
  for (const dosage of views(lead + "repeat 2 tablets every morning PRN", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.[0]).toMatchObject({ text: phrase, coding: { code: "object" } });
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (phrase === "2 tablets") {
      expect(args?.[1]).toMatchObject({ role: "time", normalized: "MORN" });
      expect(row.unresolvedFollowUpDose).toBe(true);
    } else {
      expect(args).toHaveLength(1);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    }
  }
});

it("preserves the independent administration when Retake defines a Dose", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets every morning PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});
