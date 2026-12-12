import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit,
  importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig } from "../src";
import type { MedicationCondition } from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 1 };
const lead = "Take 1 tablet daily only when ";

function check(phrase: string, op: "all" | "any", names = ["rash worsens", "itching worsens"]) {
  const p = parseSig(lead + phrase);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const dosage of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext)]) {
    const saved = structuredClone(dosage);
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    const predicate = member.predicate!;
    expect(predicate).toMatchObject({ kind: op, conditions: names.map(name => ({ kind: "state", name })) });
    for (const [a, b] of [[false, false], [true, false], [false, true], [true, true]]) {
      const values = { [names[0]]: a, [names[1]]: b };
      const expected = op === "all" ? a && b : a || b;
      const evaluateCondition = (c: MedicationCondition) => evaluateMedicationCondition(c, values);
      expect(evaluateCondition(predicate)).toBe(expected);
      const options = { ...query, evaluateCondition };
      const times = expected ? ["2027-01-01T09:00:00+00:00"] : [];
      expect(nextDueDoses(dosage, options)).toEqual(times);
      expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(times);
      expect(calculateTotalUnits({ ...options, dosage, durationUnit: FhirPeriodUnit.Day, durationValue: 1 }))
        .toMatchObject({ totalUnits: expected ? 1 : 0, unit: "tab" });
    }
    expect(dosage).toStrictEqual(saved);
  }
}

it("assigns every observation its own worsening state across capitalizations", () => {
  for (const phrase of ["RASH AND ITCHING WORSEN", "rash and itching worsen", "rash AND itching WoRsEn"])
    check(phrase, "all");
});

it("retains alternative worsening states through eligibility and supply", () => {
  check("RASH OR ITCHING WORSEN", "any");
});

it("keeps an independently completed symptom separate from the closing verb", () => {
  check("rash persists and itching worsens", "all", ["rash persists", "itching worsens"]);
});

it("preserves the authored nominal and suffix on separate observations", () => {
  const p = parseSig(lead + "RASH AND ITCHING WORSEN");
  expect(p.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toMatchObject({
    kind: "all", conditions: [
      { name: "rash worsens", text: "RASH", wording: { aspect: "worsens" } },
      { name: "itching worsens", text: "ITCHING WORSEN", wording: { aspect: "worsens" } }
    ]
  });
});
