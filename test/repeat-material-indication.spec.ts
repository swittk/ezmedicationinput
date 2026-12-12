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
  [lead + "repeat 2 tablets with milk PRN", "milk", "นม", false],
  [lead + "repeat 2 tablets with water PRN", "water", "น้ำ", false],
  [lead + "repeat 2 tablets with food or milk PRN", "food or milk", "อาหารหรือนม", false],
  [lead + "retake 2 tablets with milk PRN", "milk", "นม", false],
  [lead + "retake 2 tablets with food or milk PRN", "food or milk", "อาหารหรือนม", false],
  [lead + "repeat the dose with milk PRN", "milk", "นม", false],
  [lead + "repeat 2 blood tests with milk PRN", "milk", "milk", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด พร้อมนม PRN", "milk", "นม", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ขนาดยา พร้อมนม PRN", "milk", "นม", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ พร้อมนม PRN", "milk", "นม", true]
] as const)("keeps the material and PRN on the dependent repeat in %s", (source, en, th, procedure) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args).toHaveLength(3);
    expect(args.find(a => a.role === "substance")).toMatchObject({ relation: "with", text: source.includes("พร้อม") ? "นม" : en });
    expect(args[2]).toMatchObject({ role: "manner", text: "PRN" });
    if (source.includes("2 tablets") || source.includes("2 เม็ด"))
      expect(args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "tab" });
    if (procedure) expect(args[0].text).toBe(source.includes("blood") ? "2 blood tests" : "2 รายการ");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.split(en)).toHaveLength(2);
    expect(label.match(/as needed/giu)).toHaveLength(1);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split(th)).toHaveLength(2);
  }
});

it.each([
  lead + "repeat 2 tablets with Zorbel PRN",
  lead + "repeat 2 tablets every morning with Zorbel PRN",
  lead + "repeat the dose every night with Zorbel PRN",
  lead + "repeat 2 tablets every morning at 08:00 with Zorbel PRN",
  lead + "retake 2 tablets every morning at 08:00 with Zorbel PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า พร้อม Zorbel PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า เวลา 08:00 พร้อม Zorbel PRN"
])("keeps an uncoded companion and its indication on the same repeat in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    const companions = args.filter(arg => arg.relation === "with");
    expect(companions).toMatchObject([{ role: "object", text: "Zorbel" }]);
    expect(companions[0].coding).toBeUndefined();
    expect(companions[0].conceptId).toBeUndefined();
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    if (source.includes("08:00"))
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: "08:00" }));
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.match(/zorbel/giu)).toHaveLength(1);
      if (locale === "en") expect(label.match(/as needed/giu)).toHaveLength(1);
    }
  }
});
