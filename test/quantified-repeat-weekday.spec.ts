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
  [lead + "repeat 2 tablets every Monday PRN", "every Monday", false],
  [lead + "repeat 2 tablets every Monday and Friday PRN", "every Monday and Friday", false],
  [lead + "repeat 2 tablets every Monday or Friday PRN", "every Monday or Friday", false],
  [lead + "retake 2 tablets every Monday for 3 weeks PRN", "every Monday", false],
  [lead + "repeat the dose every Monday PRN", "every Monday", false],
  [lead + "repeat 2 blood tests every Monday for 3 weeks PRN", "every Monday", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกวันจันทร์ PRN", "every Monday", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกวันจันทร์และวันศุกร์ PRN", "every Monday and Friday", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกวันจันทร์ เป็นเวลา 3 สัปดาห์ PRN", "every Monday", true]
] as const)("selects the weekday quantifier with the repeat in %s", (source, wording, procedure) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    const args = graph!.actions[0].args;
    if (procedure) expect(args.find(a => a.role === "object")?.text).toBe(source.includes("blood") ? "2 blood tests" : "2 รายการ");
    else if (!source.includes("the dose"))
      expect(args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "tab" });
    const times = args.filter(a => a.role === "time");
    expect(times).toHaveLength(1);
    expect(times[0]).toMatchObject({ relation: "on", authoredPhrase: true, i18n: { en: wording } });
    if (wording === "every Monday") expect(times[0].normalized).toBe("mon");
    if (wording.includes(" or ")) expect(times[0].components?.map(c => c.text)).toEqual(["mon", "or", "fri"]);
    if (source.includes("3")) expect(args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 3, unit: "wk" });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain(wording);
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain(source.includes("blood") ? "Repeat 2 blood tests every Monday for 3 weeks PRN" : "ทุกวันจันทร์");
  }
});
