import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit, type MedicationCondition } from "../src/types";

const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

describe("a complete observation followed by a rate-only administration", () => {
  it.each(["  ", "    ", "\t", "\n", "\u00a0"])("keeps a lexical boundary across %j", gap => {
    const guard = "If SBP < 90", source = guard + gap + "infuse saline at 100 mL/hr";
    const p = parseSig(source);
    // Source evidence belongs to the native syntax. The wire views carry
    // the original instruction, its predicate and the rate separately.
    expect(p.meta.canonical.course!.stages[0].administrations[0].syntax?.clinicalAdjuncts?.localRanges)
      .toEqual([{ start: 0, end: guard.length }]);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const member = course.stages[0].administrations[0];
      expect(member.predicate).toEqual({ kind: "measurement", name: "sbp", operation: "lt", value: 90, text: "SBP < 90" });
      expect(member.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label).toContain("SBP < 90");
        expect(label).toContain("100 mL/h");
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "infusion-duration-required" }));
      expect(input).toStrictEqual(view);
    }
  });

  it("keeps the clinical guard executable when a duration is supplied", () => {
    const p = parseSig("If SBP < 90  infuse saline at 100 mL/hr over 2 hours");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      for (const sbp of [80, 90, 100]) {
        const opts = { ...query, evaluateCondition: (condition: MedicationCondition) =>
          evaluateMedicationCondition(condition, { sbp }) };
        expect(nextDueDoses(input, opts)).toEqual(sbp < 90 ? ["2027-01-02T00:00:00+00:00"] : []);
        expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(sbp < 90 ? 200 : 0);
      }
      expect(input).toStrictEqual(view);
    }
  });
});
