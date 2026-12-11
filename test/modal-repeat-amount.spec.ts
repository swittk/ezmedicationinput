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
  { source: "1 tablet now, may repeat 2 tablets" },
  { source: "Take 1 tablet now, may repeat 1-2 tablets if needed", range: true, wording: "if needed" },
  { source: "Take 1 tablet now, may repeat 0.5 mL", volume: true },
  { source: "Take 1 capsule after breakfast, may repeat 2 tablets if pain persists", meal: true, wording: "if pain persists" },
  { source: "If pain take 1 tablet now then may repeat 2 tablets", reason: "pain" },
  { source: "1 tablet now, may repeat 2 tablets or call the clinic", wording: "or call the clinic" },
  { source: "1 เม็ดทันที, อาจกินซ้ำ 2 เม็ด" },
  { source: "กิน 1 เม็ดทันที, อาจกินซ้ำ 2 เม็ด เมื่อจำเป็น", wording: "when needed" },
  { source: "1 tablet now, may retake 2 tablets", custom: true },
  { source: "Take 1 tablet now, may retake 2 tablets if needed", custom: true, wording: "if needed" },
  { source: "1 tablet now, may retake 2 tablets every 6 hours if needed", custom: true, wording: "every 6 hours if needed" }
])("keeps the modal Amount and its guard local in $source", ({ source, meal, volume, range, custom, reason, wording }) => {
  for (const input of views(source, custom ? provider : undefined)) {
    const before = JSON.stringify(input);
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const m = stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: meal ? "cap" : "tab" });
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    if (!reason) expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    const action = m.syntax?.instructionGraph?.actions[0];
    expect(action?.modality).toBe("may");
    const quantity = range ? { range: { low: 1, high: 2 }, unit: "tab" } :
      volume ? { value: 0.5, unit: "mL" } : { value: 2, unit: "tab" };
    expect(action?.args[0]).toMatchObject({ role: AdviceArgumentRole.Amount, quantity });
    if (wording) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(wording);
    expect(nextDueDoses(input, q)).toEqual(meal ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"] : first);
    expect(() => calculateTotalUnits({ dosage: input, ...q, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { source: "Take 1 tablet now, do not repeat 2 tablets" },
  { source: "Take 1 tablet now, may repeat 2 blood tests" },
  { source: "Take 1 tablet now, may retake 2 tablets", custom: true }
])("respects negative, procedure and provider valence in $source", ({ source, custom }) => {
  const options = custom ? { instructionActionMap: {
    retake: { ...provider.instructionActionMap.retake, acceptsAmount: false }
  } } : undefined;
  for (const input of views(source, options)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args[0].role).toBe(AdviceArgumentRole.Object);
    expect(m.unresolvedFollowUpDose).not.toBe(true);
    expect(nextDueDoses(input, q)).toEqual(first);
    expect(calculateTotalUnits({ dosage: input, ...q, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
