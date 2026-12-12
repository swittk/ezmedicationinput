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

const defined = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
const first = lead + "retake 2 tablets ";
const thai = "กิน 1 เม็ดทันที, retake 2 เม็ด ";
const unresolved = expect.objectContaining({ code: "timing-required" });

it.each([
  [first + "before meals PRN", 25],
  [first + "after meals PRN for pain", 25],
  [first + "30 minutes before meals PRN", 25],
  [first + "PRN before meals", 25],
  [first + "after meals PRN for 3 days", 19],
  [first + "before exercise PRN", 0],
  [first + "at 18:00 PRN for 3 days", 7],
  [first + "at 08:00 and 20:00 PRN", 17],
  [first + "at 08:00 or 20:00 PRN", 0],
  [thai + "ก่อนนอน PRN", 9],
  [thai + "ก่อนอาหาร PRN", 25],
  [thai + "ก่อนออกกำลังกาย PRN", 0],
  [thai + "เวลา 18:00 PRN", 9]
] as const)("attaches PRN only to the separately licensed dose in %s", (source, total) => {
  for (const dosage of views(source, defined)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [initial, repeat] = stages[0].administrations;
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(initial.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
    if (source.endsWith("3 days")) expect(repeat.schedule?.recurrence?.courseLength?.value).toBe(3);
    const args = repeat.syntax?.instructionGraph?.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({ role: "amount" }));
    for (const arg of args!) expect(arg.text).not.toMatch(/PRN/iu);
    const due = nextDueDoses(dosage, query);
    expect(due[0]).toBe(immediate);
    if (total) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    else {
      expect(due).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(unresolved);
    }
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/as needed|\bprn\b/giu)).toHaveLength(1);
    expect(label.indexOf("as needed")).toBeGreaterThan(label.indexOf("Retake"));
    if (source.includes("exercise")) expect(label.match(/exercise/giu)).toHaveLength(1);
    if (source.includes("pain")) expect(label.match(/pain/giu)).toHaveLength(1);
    if (source.includes(" or ")) expect(label).toContain("08:00 or 20:00");
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    if (source.includes("pain")) {
      expect(th.match(/ใช้เมื่อปวด/gu)).toHaveLength(1);
      expect(th).not.toMatch(/เมื่อจำเป็น|\bprn\b/iu);
    } else expect(th.match(/เมื่อจำเป็น|\bprn\b/giu)).toHaveLength(1);
  }
});

it("keeps a local PRN in its branch when the alternative has a different indication", () => {
  for (const dosage of views(first + "at bedtime PRN or take 1 tablet if dizzy", defined)) {
    const [initial, repeat, alternative] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(initial.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(alternative.asNeeded).toBe(true);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("retains a dependent Repeat when its definition selects only a procedural amount", () => {
  for (const dosage of views(first + "before meals PRN", { instructionActionMap: { retake } })) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    expect(stages[0].administrations[0].asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(unresolved);
  }
});
