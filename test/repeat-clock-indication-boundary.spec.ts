import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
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

const tail = " daily at 18:00 PRN; take 1 tablet daily";
const thaiTail = " วันละครั้ง เวลา 18:00 PRN; กิน 1 เม็ด วันละครั้ง";
it.each([
  [lead + "repeat 2 tablets" + tail, "amount", false],
  [lead + "repeat the dose" + tail, "object", false],
  [lead + "retake 2 tablets" + tail, "amount", false],
  [lead + "repeat 2 blood tests" + tail, "object", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด" + thaiTail, "amount", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ" + thaiTail, "object", true],
  ["กิน 1 เม็ดทันที, retake 2 เม็ด" + thaiTail, "amount", false]
] as const)("keeps the indicated clock on the preceding Repeat in %s", (source, role, procedure) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, daily] = stages[0].administrations;
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    const actions = first.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args.map(a => a.role)).toEqual([role, "time", "time", "manner"]);
    expect(args[2].text).toBe("18:00");
    expect(args[3].text).toBe("PRN");
    expect(daily.asNeeded).toBeFalsy();
    expect(daily.schedule?.recurrence?.frequency).toBe(1);
    expect(daily.amounts?.[0].quantity?.value).toBe(1);
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 3 });
    expect(due.map(item => item.time.slice(8, 16))).toEqual(["01T00:00", "01T09:00", "02T09:00"]);
    expect(due.some(item => item.asNeeded)).toBe(false);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(5);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.indexOf("as needed")).toBeGreaterThan(0);
    expect(en.indexOf("as needed")).toBeLessThan(en.lastIndexOf("Take 1 tablet"));
  }
});
