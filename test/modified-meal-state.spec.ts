import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages } from "../src";
import { parseInstructionActions } from "../src/instruction-graph";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
  timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1 };

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

describe("unregistered meal qualifications following a scheduled meal", () => {
  it.each([
    ["Take 1 tablet before breakfast 30 minutes clinic empty stomach", "clinic empty stomach", "ACM", 30, 1, "07:30"],
    ["กิน 1 เม็ด ก่อนอาหารเช้า 30 นาที คลินิก ท้องว่าง", "คลินิก ท้องว่าง", "ACM", 30, 1, "07:30"],
    ["Take 2 tablets after dinner 15 minutes ward protocol empty stomach", "ward protocol empty stomach", "PCV", 15, 2, "18:45"],
    ["Take 1 tablet 30 minutes before breakfast clinic empty stomach", "clinic empty stomach", "ACM", 30, 1, "07:30"]
  ] as const)("preserves the whole qualification and the measured event in %s", (source, text, event, offset, amount, time) => {
    const frames = parseInstructionActions(source);
    expect(frames).toHaveLength(1);
    const args = frames[0].args;
    expect(args.some(arg => arg.role === AdviceArgumentRole.Time && arg.text.endsWith(text))).toBe(true);
    expect(args.some(arg => arg.role === AdviceArgumentRole.MealState)).toBe(false);
    for (const input of views(source)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity?.value).toBe(amount);
      expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: [event], offset });
      expect(rows[0].additionalInstructions?.map(instruction => instruction.text)).toEqual([text]);
      expect(rows[0].additionalInstructions?.[0].coding?.length ?? 0).toBe(0);
      expect(nextDueDoses(input, query)).toEqual([`2026-12-01T${time}:00+00:00`]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(amount);
    }
  });

  it("keeps the dose and offset even when the stated frequency needs another time", () => {
    for (const input of views("Take 1 tablet before breakfast 30 minutes clinic empty stomach twice daily")) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.amounts?.[0].quantity?.value).toBe(1);
      expect(row.schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 30, frequency: 2 });
      expect(row.additionalInstructions?.map(i => i.text)).toEqual(["clinic empty stomach"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("leaves a second prescribed dose on its own meal", () => {
    for (const input of views("Take 1 tablet before breakfast 30 minutes clinic empty stomach and 2 tablets after dinner")) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCV"]]);
      expect(rows.map(row => row.additionalInstructions?.map(i => i.text) ?? [])).toEqual([["clinic empty stomach"], []]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(3);
    }
  });

  it("respects the caller's complete nominal even when it contains an unknown modifier", () => {
    const phrase = "breakfast 30 minutes clinic empty stomach";
    const options = { instructionConceptMap: { [phrase]: { code: "clinic-meal", role: AdviceArgumentRole.MealState,
      display: "Clinic selected meal state", i18n: { th: "ข้อความอาหารที่เลือก" } } } };
    const saved = structuredClone(options);
    const frames = parseInstructionActions("Take 1 tablet before " + phrase, 0, options);
    expect(frames).toHaveLength(1);
    const args = frames[0].args;
    expect(args.filter(arg => arg.role === AdviceArgumentRole.MealState)).toMatchObject([{ text: phrase, conceptId: "clinic-meal" }]);
    expect(args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
    expect(options).toEqual(saved);
  });
});
