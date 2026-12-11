import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit, type MedicationCondition } from "../src/types";

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

const query = { orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

describe("the complete selected withholding predicate", () => {
  it.each([
    ["Hold dose", "nausea develops", "Hold medication dose if nausea develops.", "คลื่นไส้"],
    ["Hold dose", "nausea occurs", "Hold medication dose if nausea occurs.", "คลื่นไส้"],
    ["Hold dose", "nausea persists", "unless nausea persists.", "ยังคลื่นไส้"],
    ["Hold dose", "nausea worsens", "unless nausea worsens.", "คลื่นไส้"],
    ["Do not take", "rash develops", "unless rash develops.", "ผื่น"]
  ])("keeps one complete qualification for %s if %s", (action, name, ending, th) => {
    const p = parseSig("Take 1 tablet daily. " + action + " if " + name + ".");
    for (const view of views(p)) {
      const input = structuredClone(view);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name, expected: true } });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toBe("Take 1 tablet orally once daily" + (ending.startsWith("Hold") ? ". " : " ") + ending);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" }).split(name)).toHaveLength(2);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(th)).toHaveLength(2);
      let calls = 0;
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized", i18n: {
        formatLong(context) {
          calls++;
          expect(context.defaultText).toBe(en);
          expect(context.formatDefault("long")).toBe(en);
          return "Clinic wording";
        }
      } })).toBe("Clinic wording");
      expect(calls).toBe(1);
      expect(input).toStrictEqual(view);
    }
  });

  it.each(["nausea develops", "nausea occurs", "nausea persists", "nausea worsens"])(
    "qualifies both administrations with the same observation key for %s", name => {
      const p = parseSig("Take 1 tablet at 08:00 and 2 tablets at 18:00. Hold dose if " + name + ".");
      for (const view of views(p)) {
        const input = structuredClone(view);
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(2);
        for (const member of members) {
          expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name, expected: true } });
        }
        for (const mode of ["short", "long"] as const) {
          const en = formatSig(input, mode, { locale: "en", realizationMode: "normalized" });
          expect(en.split("unless " + name)).toHaveLength(3);
          const th = formatSig(input, mode, { locale: "th", realizationMode: "normalized" });
          expect(th.split("คลื่นไส้")).toHaveLength(3);
        }
        for (const active of [true, false]) {
          const opts = { ...query, evaluateCondition: (condition: MedicationCondition) =>
            evaluateMedicationCondition(condition, { [name]: active }) };
          expect(nextDueDoses(input, opts)).toEqual(active ? [] :
            ["2026-10-21T08:00:00+00:00", "2026-10-21T18:00:00+00:00"]);
          expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(active ? 0 : 3);
        }
        expect(input).toStrictEqual(view);
      }
    });

  it("keeps separately selected Hold actions without another patient-text copy", () => {
    const p = parseSig("Take 1 tablet daily. Hold dose if fever develops. Hold dose if fever develops.");
    for (const view of views(p)) {
      const input = structuredClone(view);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toBe("Take 1 tablet orally once daily. Hold medication dose if fever develops; hold medication dose if fever develops.");
      expect(input).toStrictEqual(view);
    }
  });

  it("preserves a clinic's complete coded state without substituting a stock term", () => {
    const text = "Zorbix develops", coding = { system: "urn:clinic", code: "z1" };
    const p = parseSig("Take 1 tablet at 08:00 and 2 tablets at 18:00. Hold dose if " + text + ".",
      { locale: "en", symptomMap: { [text]: { text, coding } } });
    for (const view of views(p)) {
      const input = structuredClone(view);
      for (const member of importCanonicalCourse(input).stages[0].administrations) {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { name: "zorbix develops", finding: coding } });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()
        .split("unless zorbix develops")).toHaveLength(3);
      expect(input).toStrictEqual(view);
    }
  });
});
