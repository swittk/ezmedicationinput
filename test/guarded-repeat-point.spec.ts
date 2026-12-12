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

const repeat = lead + "repeat 2 tablets ";
const then = " then take 1 tablet every morning";
const pending = expect.objectContaining({ code: "timing-required" });

it.each([
  repeat + "at 18:00 if needed",
  repeat + "at bedtime if needed",
  repeat + "at bedtime if dizzy",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ก่อนนอน ถ้าจำเป็น",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด เวลา 18:00 ถ้าจำเป็น"
])("selects the guarded repeat amount and its own point once in %s", source => {
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.unresolvedFollowUpDose).toBe(true);
    const graph = first.syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2 } }, { role: "time" }
    ]);
    const guard = graph?.relations?.find(r => r.kind === "if");
    expect(guard?.toActionIndex).toBe(0);
    expect(guard?.condition).toMatchObject(source.endsWith("dizzy")
      ? { coding: { code: "404640003" } } : { conceptId: "needed" });
    for (const style of ["long", "short"] as const) {
      const locale = source.charCodeAt(0) > 127 ? "th" : "en";
      const label = formatSig(dosage, style, { locale, realizationMode: "normalized" });
      expect(label.match(locale === "th" ? /2 เม็ด/gu : /2 tablets/giu)).toHaveLength(1);
      expect(label).toContain(locale === "th" ? "ถ้าจำเป็น" : source.endsWith("dizzy") ? "if dizzy" : "if needed");
      expect(label).toContain(source.includes("18:00") ? "18:00" : locale === "th" ? "ก่อนนอน" : "bedtime");
    }
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
  }
});

it.each(["repeat 2 tablets", "repeat the dose", "repeat 2 blood tests", "retake 2 tablets"])(
  "retains the condition and the course on %s at a single clock", head => {
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    const source = lead + head + " at 18:00 if needed for 3 days";
    for (const dosage of views(source, options)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
      const graph = first.syntax?.instructionGraph;
      expect(graph?.actions[0].args.find(a => a.role === "duration"))
        .toMatchObject({ relation: "for", quantity: { value: 3, unit: "d" } });
      expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
        toActionIndex: 0, condition: { conceptId: "needed" }
      });
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head.endsWith("tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    }
  });

it.each(["at 18:00 if needed", "at bedtime if needed", "at 18:00 if needed for 3 days"])(
  "does not start a successor from a conditional point in %s", tail => {
    for (const dosage of views(repeat + tail + then)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
      expect(stages[1].administrations[0].asNeeded).toBeFalsy();
      expect(stages[1].administrations[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      expect(() => nextDueDoses(dosage, query)).toThrowError(pending);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    }
  });

// Here the guard closes before the schedule, so the measured Dose
// takes the later event as in scheduled-repeat-ownership.
it.each([repeat + "if needed at bedtime", "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ถ้าจำเป็น ก่อนนอน"])(
  "keeps a separately scheduled conditional bedtime after a closed nominal guard in %s", source => {
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      const rows = stages[stages.length - 1].administrations;
      const follow = rows[rows.length - 1];
      expect(stages[0].administrations[0].asNeeded).toBeFalsy();
      expect(follow.amounts?.[0].quantity?.value).toBe(2);
      expect(follow.asNeeded).toBe(true);
      expect(follow.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(calculateTotalUnits({ ...query, durationValue: 1, dosage })).toMatchObject({
        totalUnits: 3, quantityKind: "maximum"
      });
    }
  });

it("keeps an independently licensed second dose and its optional bedtime", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets at bedtime if needed", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});
