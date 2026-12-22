import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const at = "2026-12-01T00:00:00Z", q = { orderedAt: at, from: at, timeZone: "UTC", limit: 4,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const low = "Infuse IV at 2 mL/h for 12 hours", high = "infuse IV at 3 mL/h for 4 hours", third = "infuse IV at 5 mL/h for 2 hours";
function forms(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  [low + " or " + high, [[2,12],[3,4]]], [high + " or " + low + ".", [[3,4],[2,12]]],
  [low + " หรือ " + high, [[2,12],[3,4]]],
  [low + " or " + high + " or " + third + ".", [[2,12],[3,4],[5,2]]]
] as const)("requires a real branch selection and uses only that rate and runtime: %s", (source, expected) => {
  for (const wire of forms(source)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(expected.length);
    expect(() => nextDueDosesDetailed(wire, q)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ ...q, dosage: wire })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i,r] of rows.entries()) {
      const [rate,h] = expected[i], choice = r.choice!;
      expect(r.method?.text?.toLowerCase()).toBe("infuse");
      expect(r.amounts?.[0].quantity).toBeUndefined();
      expect(r.route?.coding?.[0].code).toBe("47625008");
      const opts = { ...q, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDosesDetailed(wire, opts);
      expect(due).toHaveLength(1);
      expect(due[0].administration).toMatchObject({ amounts: [{ rate: { value: rate, unit: "mL/h" } }],
        schedule: { recurrence: { occurrenceDuration: h, occurrenceDurationUnit: "h" } } });
      expect(calculateTotalUnits({ ...opts, dosage: wire })).toMatchObject({ totalUnits: rate * h, unit: "mL" });
    }
  }
});
it.each(["If dizzy, ", "หากเวียนศีรษะ, "])("keeps %s on its own infusion branch without choosing the other one", prefix => {
  for (const wire of forms(prefix + low + " or " + high)) {
    const [a,b] = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const left = { ...q, alternativeChoices: { [a.choice!.groupId]: a.choice!.branchId } };
    const right = { ...q, alternativeChoices: { [b.choice!.groupId]: b.choice!.branchId } };
    expect(a.asNeeded).toBe(true);
    expect(b.asNeeded).not.toBe(true);
    expect(() => nextDueDosesDetailed(wire,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
    expect(nextDueDosesDetailed(wire, left)).toEqual([]);
    expect(() => calculateTotalUnits({ ...left, dosage: wire })).toThrowError(expect.objectContaining({code:"timing-required"}));
    expect(calculateTotalUnits({ ...right, dosage: wire }).totalUnits).toBe(12);
  }
});
it("requires both the explicit rate choice and the second branch's measured condition", () => {
  for (const wire of forms(low + " or if pulse < 60, " + high)) {
    const [a,b] = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(a.predicate).toBeUndefined();
    expect(b.predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    for (const answer of [true, false]) {
      const right = { ...q, evaluateCondition: () => answer, alternativeChoices: { [b.choice!.groupId]: b.choice!.branchId } };
      expect(calculateTotalUnits({ ...right, dosage: wire }).totalUnits).toBe(answer ? 12 : 0);
      expect(calculateTotalUnits({ ...right, dosage: wire,
        alternativeChoices: { [a.choice!.groupId]: a.choice!.branchId } }).totalUnits).toBe(24);
    }
  }
});
