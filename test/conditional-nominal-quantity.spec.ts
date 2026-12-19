import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

describe("conditional dose reference with an approximate or bounded amount", () => {
  const query = { from: "2026-11-01T00:00:00Z", orderedAt: "2026-11-01T00:00:00Z", timeZone: "UTC",
    limit: 4, durationValue: 2, durationUnit: "d" as const };
  it.each([
    ["0.5 g", "0.25 g", "500 mg", "g", 0.5, 0.5, 1.5],
    ["5 mL", "10 mL", "0.005-L", "mL", 5, 20, 30]
  ] as const)("retains the approximation on %s when the target uses another unit",
    (first, second, target, unit, value, withheld, all) => {
      const source = "Take about " + first + " at 08:00 and " + second +
        " at 20:00 daily for 2 days. If dizzy, do not take the " + target + " morning dose.";
      const p = parseSig(source);
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(2);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value, unit, comparator: "~" });
        expect(members[0].predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
        expect(members[1].predicate).toBeUndefined();
        for (const allowed of [false, true]) {
          const options = { ...query, evaluateCondition: () => allowed };
          expect(nextDueDoses(input, options).map(d => d.slice(11, 16))).toEqual(
            allowed ? ["08:00", "20:00", "08:00", "20:00"] : ["20:00", "20:00"]);
          expect(calculateTotalUnits({ ...options, dosage: input })).toMatchObject({ unit, totalUnits: allowed ? all : withheld });
        }
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  function assertUnresolvedLimit(operator: string, comparator: string, target: string) {
    const p = parseSig("Take " + operator + " 0.5 g at breakfast and 0.25 g at dinner; hold the " + target + " dose if dizzy");
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[0].amounts?.[0].quantity).toMatchObject({ comparator, value: 0.5, unit: "g" });
      expect(members.map(member => member.predicate)).toEqual([undefined, undefined]);
      expect(members.filter(member => member.conditionAllocationUnresolved)).toHaveLength(1);
      expect(() => calculateTotalUnits({ ...query, dosage: input, evaluateCondition: () => false }))
        .toThrow(expect.objectContaining({ code: comparator === ">" || comparator === ">="
          ? "dose-amount-lower-bound" : "condition-allocation-unresolved" }));
      expect(JSON.stringify(input)).toBe(before);
    }
  }

  it.each(["0.5 g", "500 mg"])("does not equate a limit to a prescribed scalar of %s", target => {
    assertUnresolvedLimit("less than", "<", target);
  });

  it.each([["more than", ">"], ["at least", ">="], ["≤", "<="]])(
    "keeps %s as a boundary (%s) rather than an exact target", (operator, comparator) => {
      assertUnresolvedLimit(operator, comparator, "500 mg");
    });
});
