import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText?.trim() || "").toBe("");
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  ["ใน 24 ชั่วโมง", "in 24 hours", 24, "h"],
  ["ต่อ 24 ชม.", "per 24 hours", 24, "h"],
  ["ต่อวัน", "per 1 day", 1, "d"],
  ["ต่อสัปดาห์", "per 1 week", 1, "wk"],
  ["ต่อเดือน", "per 1 month", 1, "mo"]
] as const)("keeps the local denominator %s distinct from an administration cadence", (tail, label, value, unit) => {
  for (const dosage of forms("ห้ามกินเกิน 2 เม็ด " + tail)) {
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    const action = member.syntax?.instructionGraph?.actions[0];
    expect(action?.polarity).toBe("negate");
    expect(action?.args).toHaveLength(2);
    expect(action?.args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "tab", comparator: ">" });
    expect(action?.args.find(a => a.role === "time")?.quantity).toMatchObject({ value, unit });
    expect(member.limits?.length ?? 0).toBe(0);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Do not take more than 2 tablets " + label + ".");
  }
});

it.each([
  ["in 6 hours", "ใน6 ชั่วโมง"],
  ["per day", "ต่อ 1 วัน"],
  ["per 24 hours", "ต่อ 24 ชั่วโมง"]
])("retains the dose before an independent warning %s", (end, wording) => {
  for (const dosage of forms("Take 1 tablet now, do not take more than 2 tablets " + end)) {
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain("มากกว่า 2 เม็ด" + wording);
    expect(th).not.toMatch(/[a-z]/i);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it.each([
  ["ห้ามกินเกิน 5 มล. ใน 6 ชม.", "en", "more than 5 mL in 6 hours"],
  ["Do not take more than 5 mL. in 24 hours if dizzy", "th", "ใน24 ชั่วโมงถ้าเวียนศีรษะ"],
  ["ห้ามกินเกิน 2 ลูนา ต่อ 24 ชั่วโมง", "en", "more than 2 tablets per 24 hours"]
])("selects the complete marked unit and period of %s", (source, locale, text) => {
  for (const dosage of forms(source, { unitMap: { ลูนา: "tab" } })) {
    expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toContain(text);
    expect(nextDueDoses(dosage, query)).toEqual([]);
  }
});

it("keeps the conditional comparison for review", () => {
  for (const dosage of forms("Take 1 tablet now, do not take more than 2 tablets per day if dizzy"))
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
});

it("respects the registered object and the start of a separate instruction", () => {
  const options = { instructionConceptMap: { "8 hours": { role: AdviceArgumentRole.Object, code: "review", display: "review" } } };
  for (const dosage of forms("Do not take more than 2 tablets in 8 hours", options))
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args)
      .toContainEqual(expect.objectContaining({ role: "object", text: "8 hours" }));
  for (const dosage of forms("Do not take more than 5 mL. In 8 hours take 2 tablets"))
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T08:00:00+00:00"]);
});
