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

const repeat = lead + "repeat 2 tablets every 6 hours at bedtime ";
const successor = " then take 1 tablet daily";
const bounded = repeat + "if needed for 3 days";

it.each([
  bounded + successor,
  bounded + ";" + successor,
  bounded + "," + successor,
  lead + "repeat the dose every 6 hours if needed for 3 days" + successor,
  lead + "retake 2 tablets daily at bedtime if needed for 3 days" + successor,
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน ถ้าจำเป็น เป็นเวลา 3 วัน จากนั้นกิน 1 เม็ด วันละครั้ง",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน ถ้าจำเป็น 3 วัน แล้วกิน 1 เม็ด วันละครั้ง"
])("keeps the conditional course before the next measured phase in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const first = stages[0].administrations[0], next = stages[1].administrations[0];
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(first.asNeeded).toBeFalsy();
    expect(first.unresolvedFollowUpDose).toBe(true);
    const graph = first.syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(graph?.actions[0].args.find(a => a.role === "duration"))
      .toMatchObject({ relation: "for", quantity: { value: 3, unit: "d" } });
    expect(next.amounts?.[0].quantity?.value).toBe(1);
    expect(next.asNeeded).toBeFalsy();
    expect(next.schedule?.recurrence?.frequency).toBe(1);
    expect(next.schedule?.recurrence?.courseLength).toBeUndefined();
    for (const style of ["short", "long"] as const) {
      const english = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(english.split("for 3 days")).toHaveLength(2);
      expect(english.split("if needed")).toHaveLength(2);
      const thai = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
      expect(thai.split("เป็นเวลา 3 วัน")).toHaveLength(2);
      expect(thai.split("ถ้าจำเป็น")).toHaveLength(2);
    }
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["when needed", "PRN"])("retains the original indication %s in both labels", indication => {
  for (const dosage of views(repeat + indication + " for 3 days" + successor)) {
    for (const style of ["short", "long"] as const) {
      const label = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(label.split(indication === "PRN" ? "as needed" : indication)).toHaveLength(2);
      expect(label.split("every 6 hours")).toHaveLength(2);
      expect(label.split("at bedtime")).toHaveLength(2);
    }
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps both authored course bounds when the successor is also limited", () => {
  for (const dosage of views(repeat + "if needed for 2 to 4 days" + successor + " for 2 days")) {
    const { stages } = importCanonicalCourse(dosage);
    const first = stages[0].administrations[0], next = stages[1].administrations[0];
    expect(first.syntax?.instructionGraph?.actions[0].args.find(a => a.role === "duration")?.quantity?.range)
      .toMatchObject({ low: 2, high: 4 });
    expect(next.schedule?.recurrence?.courseLength?.value).toBe(2);
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("distinguishes a procedure's completion from its medication supply", () => {
  const task = lead + "repeat 2 blood tests daily at bedtime if needed for 3 days";
  for (const dosage of views(task)) {
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
  for (const dosage of views(task + successor)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages[0].administrations[0].unresolvedFollowUpDose).toBeFalsy();
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a provider-defined dose and its own course executable", () => {
  const source = lead + "retake 2 tablets daily at bedtime if needed for 3 days" + successor;
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2, 1]);
    expect(stages[0].administrations[1].asNeeded).toBe(true);
    expect(nextDueDoses(dosage, query)[4]).toBe("2027-01-04T09:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
  }
});

it("respects a supplied clause formatter", () => {
  for (const dosage of views(bounded + successor)) {
    const defaults: string[] = [];
    const text = formatSig(dosage, "short", { locale: "en", i18n: { formatShort: context => {
      defaults.push(context.defaultText);
      return "Clinic";
    } } });
    // The callback owns the two clauses. The enclosing course still
    // describes when each one starts relative to the preceding phase.
    expect(text).toBe("treatment start: Clinic then After the previous phase: Clinic");
    expect(defaults).toHaveLength(2);
    expect(defaults[0]).toContain("Repeat 2 tablets every 6 hours for 3 days at bedtime if needed");
    expect(defaults[1]).toBe("1 tab PO 1x/d");
  }
});
