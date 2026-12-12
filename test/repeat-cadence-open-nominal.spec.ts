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
  [lead + "repeat ", "2 tablets every night sweats PRN", false],
  [lead + "retake ", "2 tablets every night clinic PRN", false],
  [lead + "repeat ", "2 blood tests every night sweats PRN", true],
  [lead + "repeat ", "the dose every night sweats PRN", false],
  [lead + "repeat ", "the dose every morning sickness PRN", false],
  [lead + "repeat ", "the test every morning sickness PRN", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด ทุกคืน Zorbel PRN", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "ขนาดยา ทุกคืน Zorbel PRN", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 รายการ ทุกคืน Zorbel PRN", true]
] as const)("keeps an open qualified nominal intact in %s%s", (prefix, nominal, procedure) => {
  const options = prefix.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(prefix + nominal, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args).toMatchObject([{ role: "object", text: nominal }]);
    if (nominal.startsWith("the dose") || nominal.startsWith("ขนาดยา")) {
      expect(args[0].coding).toBeUndefined();
      expect(args[0].components).toMatchObject([
        { role: "head", coding: { code: "medication-dose" } }, { role: "qualifier" }
      ]);
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      expect(label.split(nominal.toLowerCase())).toHaveLength(2);
    }
  }
});

it("keeps the night with its dependent amount and material", () => {
  for (const source of [lead + "repeat 2 tablets every night with milk PRN", "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกคืน พร้อมนม PRN"]) {
    for (const dosage of views(source)) {
      const [row] = importCanonicalCourse(dosage).stages[0].administrations;
      expect(row.asNeeded).toBeFalsy();
      expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "amount", quantity: { value: 2 } }, { role: "time", normalized: "NIGHT" },
        { role: "substance", relation: "with" }, { role: "manner", text: "PRN" }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split("every night")).toHaveLength(2);
    }
  }
});

const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
it.each(["every night sweats PRN", "every night clinic PRN"])("keeps a provider's measured dose open when the position is unresolved in %s", tail => {
  const object = "2 tablets " + tail;
  for (const dosage of views(lead + "retake " + object, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, second] = stages[0].administrations;
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    expect(second.amounts?.[0]?.quantity?.value).toBe(2);
    expect(second.schedule?.recurrence?.anchors).toBeUndefined();
    expect(second.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: object }, { role: "amount", quantity: { value: 2, unit: "tab" } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label).toContain(tail);
      expect(label.match(/sweats|clinic/giu)).toHaveLength(1);
    }
  }
});

it.each([
  ["every night for 3 days PRN", 7],
  ["every night with milk PRN", 9],
  ["every night on Monday PRN", 3]
] as const)("retains the provider's independent schedule for %s", (tail, total) => {
  for (const dosage of views(lead + "retake 2 tablets " + tail, options)) {
    const [first, repeat] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(first.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
  }
});
