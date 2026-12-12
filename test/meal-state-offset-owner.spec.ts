import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";
import { parseInstructionActions } from "../src/instruction-graph";

const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
  timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1 };

function views(source: string, options?: Parameters<typeof parseSig>[1]) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

describe("postposed offsets adjacent to a separate meal state", () => {
  it.each([
    ["Take 1 tablet before breakfast 30 minutes on an empty stomach", "ACM", 30, "07:30"],
    ["Take 1 tablet before breakfast 30 minutes on empty stomach every day", "ACM", 30, "07:30"],
    ["Take 1 tablet after dinner 15 minutes on an empty stomach", "PCV", 15, "18:45"],
    ["กิน 1 เม็ด ก่อนอาหารเช้า 30 นาที ขณะท้องว่าง", "ACM", 30, "07:30"]
  ] as const)("takes the measure on the directional event in %s", (source, event, offset, clock) => {
    const args = parseInstructionActions(source)[0].args;
    expect(args.some(arg => arg.role === AdviceArgumentRole.MealState && arg.conceptId === "empty_stomach")).toBe(true);
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: [event], offset });
      expect(rows[0].additionalInstructions?.[0].coding?.map(c => c.code)).toContain("717154004");
      expect(nextDueDoses(input, query)).toEqual([`2026-12-01T${clock}:00+00:00`]);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("ท้องว่าง")).toHaveLength(2);
      expect(th).toContain(String(offset));
    }
  });

  it("keeps an upper bound separate from an exact appointment", () => {
    for (const input of views("Take 1 tablet before breakfast within 30 minutes on an empty stomach")) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("at most 30 minutes before breakfast");
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps a bare measure unresolved without an adjacent directional event", () => {
    for (const input of views("Take 1 tablet 30 minutes on an empty stomach")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.additionalInstructions?.map(item => item.text)).toEqual(["30 minutes on an empty stomach"]);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps the independent provider nominal and the measured event", () => {
    const source = "Take 1 tablet before breakfast 30 minutes on an empty stomach";
    const options = { instructionConceptMap: { "an empty stomach": { role: AdviceArgumentRole.MealState,
      code: "clinic-meal", display: "Clinic selected meal state", i18n: { th: "ข้อความอาหารที่เลือก" } } } };
    const original = structuredClone(options);
    const args = parseInstructionActions(source, 0, options)[0].args;
    expect(args.filter(arg => arg.role === AdviceArgumentRole.MealState)).toMatchObject([{ conceptId: "clinic-meal" }]);
    for (const input of views(source, options)) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ anchors: ["ACM"], offset: 30 });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ข้อความอาหารที่เลือก");
    }
    expect(options).toEqual(original);
  });
});
