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

it.each([
  ["Take 1 tablet now, then repeat the medication for 2 days every 6 hours", "theme", true],
  ["Take 1 tablet now, then repeat the medication every 6 hours for 2 days", "theme", true],
  ["Take 1 tablet now, repeat the dose for 2 days twice daily", "object", true],
  ["Take 1 tablet now, repeat 2 blood tests for 2 days every 6 hours", "object", false],
  ["Take 1 tablet now, repeat 2 tablets for 2 days every 6 hours PRN", "amount", true],
  ["Take 1 tablet now, retake 2 tablets for 2 days every 6 hours", "amount", true],
  ["Take 1 tablet now, retake 2 tablets for 2 days every 6 hours", "object", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด เป็นเวลา 2 วัน ทุก 6 ชั่วโมง PRN", "amount", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ เป็นเวลา 2 วัน ทุก 6 ชั่วโมง", "object", false]
] as const)("keeps the recurrence and duration on the same follow-up in %s (%s)", (source, role, open) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake: {
    ...provider.instructionActionMap.retake, acceptsAmount: role === "amount", definesDose: false
  } } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args[0].role).toBe(role);
    expect(args[1]).toMatchObject({ role: "time", coding: { code: source.includes("twice") ? "BID" : "Q6H" } });
    expect(args[2]).toMatchObject({ role: "duration", relation: "for", quantity: { value: 2, unit: "d" } });
    if (source.endsWith("PRN")) expect(args[3]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, q)).toEqual(first);
    const total = () => calculateTotalUnits({ ...q, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day });
    if (open) expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(total().totalUnits).toBe(1);
  }
});

it.each([
  "Take 1 tablet now, then repeat 2 tablets for 2 days every 6 hours",
  "Take 1 tablet now, then repeat 2 tablets every 6 hours for 2 days",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด เป็นเวลา 2 วัน ทุก 6 ชั่วโมง"
])("bounds the planned measured recurrence in either order in %s", source => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages[0].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const second = stages[1].administrations[0];
    expect(second.amounts?.[0].quantity?.value).toBe(2);
    expect(second.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLength: { value: 2 } });
    expect(nextDueDoses(dosage, q).map(t => t.slice(11, 16))).toEqual(["00:00", "06:00"]);
    expect(calculateTotalUnits({ ...q, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(17);
  }
});

it("preserves the choice between an immediate dose and a locally bounded repeat", () => {
  const source = "Take 1 tablet now or repeat the medication for 2 days every 6 hours PRN";
  for (const dosage of views(source)) {
    expect(() => nextDueDoses(dosage, q)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
