import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src/index";

describe("Clinical warnings before a standing dose", () => {
  it.each(["If SBP < 100, hold", "Hold if SBP < 100", "Only if SBP < 100, hold"])(
    "binds the measured threshold in %s to the following daily order", warning => {
      const p = parseSig(warning + ". Take 1 tablet daily");
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].predicate).toMatchObject({ kind: "not",
          condition: { kind: "measurement", name: "sbp", value: 100, operation: "lt" } });
        for (const sbp of [90, 100, 110]) {
          const query = { orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z",
            timeZone: "UTC", durationValue: 2, durationUnit: "d" as const, limit: 2,
            evaluateCondition: (guard: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(guard, { sbp }) };
          expect(nextDueDosesDetailed(input, query)).toHaveLength(sbp < 100 ? 0 : 2);
          expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(sbp < 100 ? 0 : 2);
        }
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each(["If SBP < 100, hold. Take 1 tablet", "ถ้า SBP < 100 งดยา. กิน 1 เม็ด",
    "Take 1 tablet. Hold if SBP < 100"])("retains eligibility without supplying a schedule for %s", source => {
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "not",
        condition: { kind: "measurement", name: "sbp", operation: "lt", value: 100 } });
      for (const accepted of [true, false]) {
        const query = { from: "2026-11-01T00:00:00Z", orderedAt: "2026-11-01T00:00:00Z", timeZone: "UTC",
          durationValue: 2, durationUnit: "d" as const, limit: 2, evaluateCondition: () => accepted };
        expect(nextDueDosesDetailed(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an unmatched bedtime warning for review without attaching it to the morning dose", () => {
    const p = parseSig("If pulse < 55, skip the bedtime dose. Take 1 tablet in the morning");
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toBeUndefined();
      expect(members[0].syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", condition: expect.objectContaining({ measurement: expect.objectContaining({ value: 55 }) })
      }));
      // A bedtime event need not have a fixed clock. Keep the unmatched
      // target visible and require allocation before calculating supply.
      const query = { from: "2026-11-01T00:00:00Z", orderedAt: "2026-11-01T00:00:00Z", timeZone: "UTC",
        durationValue: 2, durationUnit: "d" as const, limit: 2, evaluateCondition: () => false };
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(
        expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(members[0].conditionAllocationUnresolved).toBe(true);
      expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual([
        "2026-11-01T08:00:00+00:00", "2026-11-02T08:00:00+00:00"
      ]);
    }
  });
  it("keeps separately commanded equal amounts distinct after an exclamation", () => {
    const p = parseSig("If SBP < 100, take 2 tablets! Take 2 tablets");
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view));
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([2, 2]);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "lt", value: 100 });
      expect(members[1].predicate).toBeUndefined();
    }
  });
});
