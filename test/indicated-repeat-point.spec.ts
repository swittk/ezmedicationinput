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

const pending = expect.objectContaining({ code: "timing-required" });
const repeat = lead + "repeat 2 tablets ";

it.each([
  repeat + "at bedtime PRN",
  repeat + "at 18:00 PRN",
  repeat + "before meals PRN",
  repeat + "before exercise PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ก่อนนอน PRN",
  lead + "retake 2 tablets at bedtime PRN",
  lead + "retake 2 tablets before exercise PRN"
])("closes the selected point before the local indication in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.unresolvedFollowUpDose).toBe(true);
    const actions = first.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args).toHaveLength(3);
    expect(args.find(a => a.role === "amount")?.quantity?.value).toBe(2);
    expect(args.find(a => a.role === (source.includes("exercise") ? "activity" : "time"))).toBeDefined();
    expect(args[2]).toMatchObject({ role: "manner", text: "PRN" });
    const label = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(label.match(/2 เม็ด/gu)).toHaveLength(1);
    expect(label.match(/เมื่อจำเป็น/gu)).toHaveLength(1);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
  }
});

it.each(["repeat 2 tablets", "retake 2 tablets", "repeat the dose", "repeat 2 blood tests"])(
  "keeps the PRN course on %s without bounding the immediate dose", head => {
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(lead + head + " at 18:00 PRN for 3 days", options)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(first.syntax?.instructionGraph?.actions[0].args).toContainEqual(
        expect.objectContaining({ role: "duration", relation: "for", quantity: expect.objectContaining({ value: 3, unit: "d" }) }));
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head.endsWith("tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    }
  });

it("keeps the indicated reason separate from the selected clock", () => {
  for (const dosage of views(repeat + "at 18:00 PRN for pain")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time", text: "18:00" }, { role: "manner", text: "PRN for pain" }
    ]);
    for (const style of ["short", "long"] as const) {
      const label = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(label.match(/PRN for pain/giu)).toHaveLength(1);
      expect(label.match(/18:00/gu)).toHaveLength(1);
    }
  }
});

it("leaves a separately prescribed morning dose outside the preceding PRN", () => {
  for (const dosage of views(repeat + "at bedtime PRN then take 1 tablet every morning")) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    for (const stage of stages) expect(stage.administrations[0].asNeeded).toBeFalsy();
    expect(stages[1].administrations[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(() => nextDueDoses(dosage, query)).toThrowError(pending);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
  }
});

it("keeps an independently licensed second dose and its optional bedtime", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets at bedtime PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});
