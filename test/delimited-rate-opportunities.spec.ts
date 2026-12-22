import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit, type MedicationCondition } from "../src/types";

const clock = "Give 50 mL at 09:30";
const rate = "infuse saline at 100 mL/hr over 2 hours";
const q = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z",
  timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function fresh(text: string) {
  const sig = parseSig(text);
  return [sig.meta.canonical.course!, sig.fhir, sig.fhirNext, toFhirR5Dosages(sig.fhirNext)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))));
}

describe("the original conditional infusion and a separately clocked administration", () => {
  it.each([
    ["If dizzy after meals, ", ". ", false], ["ถ้าเวียนศีรษะหลังอาหาร, ", ". ", true],
    ["If dizzy after meals, ", "; ", true], ["ถ้าเวียนศีรษะหลังอาหาร, ", "; ", false]
  ] as const)("keeps local optional intake for %s and delimiter %j (clock first %s)", (condition, edge, first) => {
    const clause = condition + rate;
    const text = (first ? [clock, clause] : [clause, clock]).join(edge) + ".";
    for (const course of fresh(text)) {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      const infusion = members[first ? 1 : 0], standing = members[first ? 0 : 1];
      expect(infusion.asNeeded).toBe(true);
      expect(infusion.schedule?.recurrence).toMatchObject({ anchors: ["PC"], occurrenceDuration: 2 });
      expect(infusion.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
      expect(standing.asNeeded).not.toBe(true);
      expect(standing.amounts).toMatchObject([{ quantity: { value: 50, unit: "mL" } }]);
      expect(standing.schedule?.recurrence?.clocks).toEqual(["09:30:00"]);
      expect(calculateTotalUnits({ ...q, dosage: course })).toMatchObject({
        totalUnits: 650, unit: "mL", quantityKind: "maximum"
      });
    }
  });

  it.each([true, false])("never applies the infusion's measured predicate to the independent 50 mL (clock first %s)", first => {
    const conditional = "If SBP < 90 after meals, " + rate;
    for (const course of fresh((first ? [clock, conditional] : [conditional, clock]).join("; ") + ".")) {
      for (const sbp of [89, 90]) {
        const options = { ...q, evaluateCondition: (c: MedicationCondition) => evaluateMedicationCondition(c, { sbp }) };
        expect(calculateTotalUnits({ ...options, dosage: course }).totalUnits).toBe(sbp < 90 ? 650 : 50);
        const next = nextDueDosesDetailed(course, { ...options, limit: 1 })[0];
        expect(next.time).toBe(sbp < 90 ? "2027-01-02T08:30:00+00:00" : "2027-01-02T09:30:00+00:00");
      }
    }
  });

  it("a second medicine with a definite volume does not supply the infusion's missing runtime", () => {
    for (const course of fresh(clock + ". If dizzy after meals, infuse saline at 100 mL/hr.")) {
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(2);
      expect(() => calculateTotalUnits({ ...q, dosage: course }))
        .toThrowError(expect.objectContaining({ code: "infusion-duration-required" }));
    }
  });
});
