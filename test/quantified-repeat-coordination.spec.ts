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
  [lead + "repeat 2 tablets every morning and evening PRN", "amount", "and", false],
  [lead + "repeat 2 tablets every morning or evening for 3 days PRN", "amount", "or", false],
  [lead + "retake 2 tablets every morning and evening as needed", "amount", "and", false],
  [lead + "retake 2 tablets every morning or evening PRN for pain", "amount", "or", false],
  [lead + "repeat the dose every morning or evening PRN", "object", "or", false],
  [lead + "repeat 2 blood tests every morning and evening PRN", "object", "and", true],
  [lead + "repeat 2 blood tests every morning or evening PRN", "object", "or", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้าและเย็น PRN", "amount", "and", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้าหรือเย็น PRN", "amount", "or", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุกเช้าและเย็น PRN", "object", "and", true]
] as const)("keeps the complete event list on the dependent repeat in %s", (source, role, connector, procedure) => {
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
    const times = args.filter(a => a.role === "time");
    expect(times).toHaveLength(1);
    expect(times[0].components?.map(c => c.text)).toEqual(["MORN", connector, "EVE"]);
    if (source.includes("3 days")) expect(args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 3, unit: "d" });
    expect(args[args.length - 1]).toMatchObject({ role: "manner",
      text: source.includes("pain") ? "PRN for pain" : source.includes("as needed") ? "as needed" : "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("every morning " + connector + " every evening");
    const thaiTime = connector === "and" ? "ทุกเช้าและทุกเย็น" : "ทุกเช้าหรือทุกเย็น";
    expect(times[0].i18n?.th).toBe(thaiTime);
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    // An unregistered English Object keeps the entire authored procedure
    // together in the other language, including its connective and PRN.
    if (source.includes("blood tests")) expect(th).toContain("Repeat 2 blood tests every morning " + connector + " evening PRN.");
    else expect(th).toContain(thaiTime);
  }
});

it("keeps a provider's dose-defining recurrence executable", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets every morning and evening PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(17);
  }
});
