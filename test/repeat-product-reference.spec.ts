import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", limit: 2, eventClock: { CM: "08:00" } };
const first = ["2027-01-01T00:00:00+00:00"];
const provider = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
  procedural: true, realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } } };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "1 tablet now, repeat the tablet after 6 hours", id: "medication-tablet" },
  { source: "Take 1 tablet now, may repeat the capsule after 6 hours", id: "medication-capsule" },
  { source: "Take 1 tablet now, may repeat the medication every 4 hours", id: "product" },
  { source: "1 tablet now, may repeat the dose", id: "medication-dose" },
  { source: "1 tablet now, may repeat the tablet", id: "medication-tablet" },
  { source: "Take 1 capsule after breakfast, may repeat the tablet every 4 hours", id: "medication-tablet", meal: true },
  { source: "If pain take 1 tablet now then repeat the medication after 6 hours or wash hands", id: "product", guard: true },
  { source: "1 เม็ดทันที, กินซ้ำ ยา หลัง 6 ชั่วโมง", id: "product" },
  { source: "กิน 1 เม็ดทันที, อาจกินซ้ำ ยาเม็ด ทุก 6 ชั่วโมง", id: "medication-tablet" },
  { source: "Take 1 tablet now, may retake tablet every 6 hours", id: "medication-tablet", custom: true }
])("leaves the quantity of a named medication reference open in $source", ({ source, id, meal, guard, custom }) => {
  for (const input of views(source, custom ? provider : undefined)) {
    const before = JSON.stringify(input);
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const m = stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: meal ? "cap" : "tab" });
    const nominal = m.syntax?.instructionGraph?.actions[0].args[0];
    expect(nominal?.conceptId).toBe(id);
    expect(nominal?.quantity).toBeUndefined();
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, q)).toEqual(meal ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"] : first);
    expect(() => calculateTotalUnits({ dosage: input, ...q, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    if (guard) {
      expect(m.syntax?.prn?.reason?.text).toBe("pain");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(" or ");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("หรือ");
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { source: "Take 1 tablet now, repeat blood test after 6 hours" },
  { source: "Take 1 tablet now, do not repeat the capsule after 6 hours" },
  { source: "Take 1 tablet now, may retake tablet every 6 hours", custom: true }
])("keeps the exact independent total in $source", ({ source, custom }) => {
  const options = custom ? { ...provider, instructionConceptMap: {
    tablet: { role: AdviceArgumentRole.Object, code: "procedure-ref", display: "clinic task" }
  } } : undefined;
  for (const input of views(source, options)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.unresolvedFollowUpDose).not.toBe(true);
    if (custom) expect(m.syntax?.instructionGraph?.actions[0].args[0].coding?.code).toBe("procedure-ref");
    expect(nextDueDoses(input, q)).toEqual(first);
    expect(calculateTotalUnits({ dosage: input, ...q, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
