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

const clock = " every morning at 08:00 for 3 days PRN";
it.each([
  [lead + "repeat 2 tablets" + clock, "amount", false],
  [lead + "retake 2 tablets" + clock, "amount", false],
  [lead + "repeat the dose" + clock, "object", false],
  [lead + "repeat 2 blood tests" + clock, "object", true],
  [lead + "repeat 2 tablets every morning for 3 days PRN", "amount", false],
  [lead + "retake 2 tablets every morning 3 days PRN", "amount", false],
  [lead + "repeat 2 blood tests every morning at 08:00 PRN", "object", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า เป็นเวลา 3 วัน PRN", "amount", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้า เป็นเวลา 3 วัน PRN", "object", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า เวลา 08:00 PRN", "amount", false]
] as const)("keeps the quantified Event and local PRN on their actual object in %s", (source, role, procedure) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    const nominal = args.find(a => a.role === role);
    if (role === "amount") expect(nominal?.quantity).toMatchObject({ value: 2, unit: "tab" });
    if (procedure) expect(nominal?.text).toBe(source.includes("blood") ? "2 blood tests" : "2 รายการ");
    expect(args.find(a => a.role === "time")).toMatchObject({ normalized: "MORN" });
    if (source.includes("08:00")) expect(args.some(a => a.role === "time" && a.normalized === "08:00:00")).toBe(true);
    if (source.includes("3")) expect(args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 3, unit: "d" });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/every morning/giu)).toHaveLength(1);
    expect(label).toContain("as needed");
  }
});

it.each([
  ["repeat 2 tablets", "for 3 days every week", "WK"],
  ["retake 2 tablets", "for 3 days every week", "WK"],
  ["retake 2 tablets", "for 3 days each week PRN", "WK"],
  ["repeat 2 blood tests", "for 3 days weekly", "WK"],
  ["repeat the dose", "for 3 days every week", "WK"],
  ["repeat 2 tablets", "for 3 days every month", "MO"],
  ["repeat 2 tablets", "every week for 3 days", "WK"],
  ["repeat 2 tablets", "for 3 days every 2 weeks", "recurrence-interval"],
  ["กินซ้ำ 2 เม็ด", "เป็นเวลา 3 วัน ทุกสัปดาห์", "WK"],
  ["กินซ้ำ 2 เม็ด", "เป็นเวลา 3 วัน ทุกสัปดาห์ PRN", "WK"],
  ["กินซ้ำ ขนาดยา", "เป็นเวลา 3 วัน ทุกเดือน", "MO"]
])("keeps the later cadence off the immediate dose in %s every morning %s", (head, tail, code) => {
  const thai = head.startsWith("กิน"), provider = head.startsWith("retake");
  const event = thai ? "ทุกเช้า" : "every morning";
  const source = (thai ? "กิน 1 เม็ดทันที, " : lead) + [head, event, tail].join(" ");
  for (const acceptsAmount of provider ? [true, false] : [true]) {
    const options = provider ? { instructionActionMap: { retake: { ...retake, acceptsAmount } } } : undefined;
    for (const dosage of views(source, options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const first = stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
      // A short quantity window alone would hide a weekly or monthly
      // recurrence accidentally attached to this immediate tablet.
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      const args = first.syntax!.instructionGraph!.actions[0].args;
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: event }));
      const cadence = args.find(a => a.role === "time" && a.normalized === code);
      if (code === "recurrence-interval") expect(cadence?.quantity).toMatchObject({ value: 2, unit: "wk" });
      else expect(cadence?.coding?.code).toBe(code);
      expect(args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 3, unit: "d" });
      if (tail.endsWith("PRN")) expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
      if (!acceptsAmount || head.includes("blood")) {
        expect(args[0].role).toBe("object");
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      } else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});
