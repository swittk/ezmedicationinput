import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { buildConditionAllocationUnresolvedExtension, conditionAllocationTargetFromExtension } from "../src/fhir";
import { EventTiming, type CanonicalClinicalAdjuncts } from "../src/types";

describe("retained target of an unresolved withholding instruction", () => {
  it.each(["15-mL", "5-mg"])("keeps the %s morning selector separate from the ordered amounts", target => {
    const p = parseSig("Take about 5 mL at 08:00 and 10 mL at 20:00 daily for 2 days. " +
      "If dizzy, do not take the " + target + " morning dose.");
    const native = p.meta.canonical.course!;
    const selector = native.stages[0].administrations.find(m => m.conditionAllocationUnresolved)!.conditionTarget!;
    expect(selector.dose).toEqual(target === "15-mL" ? { value: 15, unit: "mL" } : { value: 5, unit: "mg" });
    expect(selector.clockRanges).toEqual([{ startHour: 0, endHour: 12 }]);
    const projected = projectCanonicalCourse(native);
    for (const view of [toFhirR5Dosages(p.fhir, p.course), p.fhirNext, projected.fhir, projected.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([5, 10]);
      expect(members.map(m => m.predicate)).toEqual([undefined, undefined]);
      const unresolved = members.filter(member => member.conditionAllocationUnresolved);
      expect(unresolved).toHaveLength(1);
      expect(unresolved[0].conditionTarget).toMatchObject({ dose: selector.dose, when: selector.when,
        clockRanges: selector.clockRanges, condition: selector.condition, allocationUnresolved: true });
      const query = { dosage: input, from: "2026-11-01T00:00:00Z", orderedAt: "2026-11-01T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d" as const };
      expect(() => calculateTotalUnits({ ...query, evaluateCondition: () => false }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(calculateTotalUnits({ ...query, evaluateCondition: () => true }).totalUnits).toBe(30);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps each dose with its own clock or relative event", () => {
    const target: CanonicalClinicalAdjuncts["conditionTarget"] = {
      allocationUnresolved: true, quantifier: "both", members: [
        { dose: { range: { low: 1, high: 2 }, unit: "tab" }, timeOfDay: ["07:30:00"] },
        { dose: { value: 1, comparator: "~", unit: "tab" },
          when: [EventTiming["After Dinner"]], offsetMin: 15, offsetMax: 30 }
      ]
    };
    const wire = JSON.parse(JSON.stringify(buildConditionAllocationUnresolvedExtension(target)));
    expect(conditionAllocationTargetFromExtension(wire)).toEqual(target);
  });
});
