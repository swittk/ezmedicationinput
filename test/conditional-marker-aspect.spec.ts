import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import type { MedicationCondition } from "../src/types";

it.each([
  ["rash or if itching persists", "any", ["rash", "itching persists"], [undefined, "persists"]],
  ["rash or itching persists", "any", ["rash persists", "itching persists"], ["persists", "persists"]],
  ["rash and if itching worsens", "all", ["rash", "itching worsens"], [undefined, "worsens"]],
  ["rash and if pain and itching persist", "all", ["rash", "pain persists", "itching persists"],
    [undefined, "persists", "persists"]],
  ["fever or if headache or if itching persists", "any", ["fever", "headache", "itching persists"],
    [undefined, undefined, "persists"]]
] as const)("binds the closing predicate within its own conditional in %s", (guard, operator, names, aspects) => {
  const p = parseSig("Take 1 tablet daily. Do not take if " + guard + ".");
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const member = importCanonicalCourse(structuredClone(view)).stages[0].administrations[0];
    expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: operator,
      conditions: names.map(name => ({ kind: "state", name, expected: true })) } });
    const selected = member.syntax?.instructionGraph?.relations?.[0].condition;
    if (!selected || !("operator" in selected)) throw new Error("Missing selected coordination");
    expect(selected.operator).toBe(operator);
    expect(selected.operands.map(leaf => "operator" in leaf ? leaf.operator : leaf.aspect)).toEqual(aspects);
  }
});

it("withholds for dizziness alone when only the fever needs to persist", () => {
  const p = parseSig("Take 1 tablet daily. Do not take if dizzy or if fever persists.");
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    for (const dizzy of [true, false]) {
      const from = "2027-01-01T00:00:00Z";
      const opts = { orderedAt: from, from, timeZone: "UTC", limit: 1, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day, evaluateCondition: (condition: MedicationCondition) =>
          evaluateMedicationCondition(condition, { dizzy, "dizzy persists": false, "fever persists": false }) };
      expect(nextDueDoses(view, opts)).toHaveLength(dizzy ? 0 : 1);
      expect(calculateTotalUnits({ ...opts, dosage: view }).totalUnits).toBe(dizzy ? 0 : 1);
    }
  }
});
