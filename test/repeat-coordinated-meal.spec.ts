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
  [lead + "repeat 2 tablets every morning and evening with food PRN", "and", "with", false],
  [lead + "repeat 2 tablets every morning or evening with food PRN", "or", "with", false],
  [lead + "repeat 2 tablets every morning and evening before meals PRN", "and", "before", false],
  [lead + "retake 2 tablets every morning and evening with food PRN", "and", "with", false],
  [lead + "retake 2 tablets every morning or evening with food PRN", "or", "with", false],
  [lead + "repeat the dose every morning and evening with food PRN", "and", "with", false],
  [lead + "repeat 2 blood tests every morning and evening with food PRN", "and", "with", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้าและเย็น พร้อมอาหาร PRN", "and", "with", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้าหรือเย็น พร้อมอาหาร PRN", "or", "with", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้าและเย็น หลังอาหาร PRN", "and", "after", true]
] as const)("keeps the meal and the coordinated positions separate in %s", (source, connector, relation, procedure) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  const thai = source.startsWith("กิน");
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    const times = args.filter(a => a.role === "time");
    expect(times).toHaveLength(2);
    expect(times[0].components?.map(c => c.text)).toEqual(["MORN", connector, "EVE"]);
    expect(times[0].relation).toBeUndefined();
    expect(times[1]).toMatchObject({ relation, text: thai ? "อาหาร" : relation === "before" ? "meals" : "food" });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.split("every morning " + connector + " every evening")).toHaveLength(2);
    expect(label.split(relation + " food")).toHaveLength(2);
    if (thai) {
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ทุกเช้า" + (connector === "or" ? "หรือ" : "และ") + "ทุกเย็น");
      expect(th.split(relation === "after" ? "หลังอาหาร" : "พร้อมอาหาร")).toHaveLength(2);
    }
  }
});
