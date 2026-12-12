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

const repeat = "repeat 2 tablets every 6 hours at bedtime";
it.each([
  ["Take 1 tablet now " + repeat, false],
  ["Take 1 tablet now and " + repeat, false],
  [lead + "then " + repeat, false],
  [lead + "then " + repeat + " PRN", true],
  ["กิน 1 เม็ดทันที จากนั้นกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง ก่อนนอน PRN", true]
] as const)("preserves both local times without repeating the immediate dose in %s", (source, prn) => {
  for (const dosage of views(source)) {
    const course = importCanonicalCourse(dosage);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = course.stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args[1]).toMatchObject({ role: "time", normalized: "Q6H" });
    expect(args[2].role).toBe("time");
    expect(args.length).toBe(prn ? 4 : 3);
    if (prn) expect(args[3]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/1 tablet/giu)).toHaveLength(1);
    expect(label).toContain("bedtime");
  }
});

it.each([" then ", "; then "])("keeps the bounded Repeat before the next dose across %s", link => {
  const source = lead + repeat + " for 3 days" + link + "take 1 tablet daily";
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const initial = stages[0].administrations[0], next = stages[1].administrations[0];
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    const args = initial.syntax?.instructionGraph?.actions[0].args;
    expect(args?.map(a => a.role)).toEqual(["amount", "time", "time", "duration"]);
    expect(args?.[3].text).toBe("for 3 days");
    expect(next.amounts?.[0].quantity?.value).toBe(1);
    expect(next.schedule?.recurrence?.frequency).toBe(1);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
