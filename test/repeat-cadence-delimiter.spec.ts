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

const tail = "take 1 tablet daily";
const daily = lead + "repeat 2 tablets daily ";
const point = "at bedtime PRN";
const pending = expect.objectContaining({ code: "timing-required" });

it.each([
  daily + point + " and " + tail,
  daily + "PRN at bedtime and " + tail,
  daily + point + ". Take 1 tablet daily",
  daily + point + "; " + tail,
  daily + "at bedtime as needed for pain and " + tail,
  lead + "retake 2 tablets daily " + point + "; " + tail,
  lead + "repeat the dose daily " + point + "; " + tail,
  lead + "repeat 2 blood tests daily " + point + "; " + tail,
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน PRN และกิน 1 เม็ด วันละครั้ง"
])("closes both daily and bedtime on the indicated Repeat before the next tablet in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  const thai = source.charCodeAt(0) > 127;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, last] = stages[0].administrations;
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = first.syntax?.instructionGraph?.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({ role: "time", text: thai ? "วันละครั้ง" : "daily" }));
    expect(args).toContainEqual(expect.objectContaining({ role: "time", text: thai ? "นอน" : "bedtime" }));
    expect(args).toContainEqual(expect.objectContaining({ role: "manner",
      text: source.includes("pain") ? "as needed for pain" : "PRN" }));
    expect(last.asNeeded).toBeFalsy();
    expect(last.schedule?.recurrence?.frequency).toBe(1);
    expect(last.schedule?.recurrence?.anchors).toBeUndefined();
    expect(nextDueDoses(dosage, query)[0]).toBe(immediate);
    expect(nextDueDoses(dosage, query).slice(1).map(d => d.slice(11, 16))).toEqual(Array(5).fill("09:00"));
    if (source.includes("blood tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(5);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    for (const style of ["long", "short"] as const) {
      const label = formatSig(dosage, style, { locale: thai ? "th" : "en", realizationMode: "normalized" });
      expect(label.match(thai ? /ก่อนนอน/gu : /bedtime/giu)).toHaveLength(1);
      expect(label.match(thai ? /เมื่อจำเป็น/gu : source.includes("pain") ? /pain/giu : /as needed/giu)).toHaveLength(1);
    }
  }
});

it.each([" and ", ". ", "; "])("keeps the cadence without a bedtime before %s", link => {
  for (const dosage of views(daily + "PRN" + link + tail)) {
    const [first, last] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time", text: "daily" }, { role: "manner", text: "PRN" }
    ]);
    expect(last.asNeeded).toBeFalsy();
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
  }
});

it("keeps the independent provider dose when the head explicitly defines one", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets daily " + point + " and " + tail, options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => !!row.asNeeded)).toEqual([false, true, false]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(13);
  }
});
