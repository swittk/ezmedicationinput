import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit, type MedicationCondition } from "../src/types";

const suffix = "infuse saline at 100 mL/hr over 2 hours";
const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

describe("a condition before a named infusion with a rate", () => {
  it.each([
    ["If dizzy", "dizziness"], ["ถ้าเวียนศีรษะ", "dizziness"],
    ["If nausea persists", "nausea persists"], ["If pain and fever", "pain and fever"],
    ["If dizzy or nauseated", "dizziness or nauseated"], ["If Zorbix", "Zorbix"]
  ])("retains the conditional indication in %s without inferring a scheduled dose", (lead, reason) => {
    const source = lead + " " + suffix;
    const parsed = parseSig(source);
    for (const view of views(parsed)) {
      const input = structuredClone(view);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 2, occurrenceDurationUnit: "h" });
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(label.split(reason)).toHaveLength(2);
      expect(label).toContain("100 mL/h");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(input).toStrictEqual(view);
    }
  });

  it.each([
    ["Only if dizzy", "state", [1, 0, 1, 0, 0]],
    ["Unless dizzy", "not", [0, 1, 0, 1, 0]],
    ["If SBP < 90 and HR < 60", "all", [1, 0, 0, 0, 0]],
    ["If SBP < 90 or HR < 60", "any", [1, 1, 1, 0, 0]]
  ] as const)("evaluates %s at the administration, including absent observations", (lead, kind, eligible) => {
    const observations: Record<string, number | boolean>[] = [{ dizzy: true, sbp: 80, hr: 50 }, { dizzy: false, sbp: 80, hr: 60 },
      { dizzy: true, sbp: 90, hr: 50 }, { dizzy: false, sbp: 90, hr: 60 }, {}];
    for (const separator of [" ", ", "]) {
      const source = lead + separator + suffix;
      for (const view of views(parseSig(source))) {
        const input = structuredClone(view);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.predicate?.kind).toBe(kind);
        expect(member.asNeeded).not.toBe(true);
        expect(member.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
        for (let i = 0; i < observations.length; i++) {
          const opts = { ...query, evaluateCondition: (c: MedicationCondition) =>
            evaluateMedicationCondition(c, observations[i]) };
          expect(nextDueDoses(input, opts)).toEqual(eligible[i] ? ["2027-01-02T00:00:00+00:00"] : []);
          expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(200 * eligible[i]);
        }
        expect(input).toStrictEqual(view);
      }
    }
  });

  it("does not move the unit or oral route of a preceding tablet onto a following rate", () => {
    // The commands lack a linker. Do not prescribe their relative timing.
    const source = "Take 1 tablet if dizzy " + suffix;
    for (const view of views(parseSig(source))) {
      const course = importCanonicalCourse(view);
      expect(course.instruction).toBe(source);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("1 tablet");
      for (const stage of course.stages) for (const member of stage.administrations) {
        if (member.amounts?.some(amount => amount.rate)) expect(member.route?.text).not.toBe("by mouth");
      }
    }
  });

  it("retains the earlier measured rate with its own postfix indication", () => {
    const source = "Infuse saline at 50 mL/hr over 1 hour if dizzy " + suffix;
    for (const view of views(parseSig(source))) {
      const course = importCanonicalCourse(view);
      expect(course.instruction).toBe(source);
      const first = course.stages[0].administrations[0];
      expect(first.asNeeded).toBe(true);
      expect(first.amounts).toMatchObject([{ rate: { value: 50, unit: "mL/h" } }]);
      expect(first.schedule?.recurrence).toMatchObject({ occurrenceDuration: 1, occurrenceDurationUnit: "h" });
      expect(first.syntax?.prn?.reasons).toMatchObject([{ text: "dizziness" }]);
    }
  });

  it("preserves a clinic-defined reason through the conditional PRN reading", () => {
    const coding = { system: "urn:clinic", code: "z1" };
    const p = parseSig("If Zorbix " + suffix, { symptomMap: { zorbix: {
      text: "Zorbix", coding, i18n: { th: "อาการพิเศษ" }
    } } });
    for (const view of views(p)) {
      const input = structuredClone(view);
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.asNeeded).toBe(true);
      expect(m.syntax?.prn?.reasons).toMatchObject([{ coding }]);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาการพิเศษ");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(view);
    }
  });
});
