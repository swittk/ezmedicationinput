import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseInstructionActions, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([ ["Do not crush", "crush"], ["Do not drive", "drive"], ["ห้ามบด", "crush"] ] as const)(
  "retains the original signed action before the independently measured Then recipient: %s", (warning, lemma) => {
    for (const [head, scheduled] of [["chew", false], ["take", false], ["take", true]] as const) {
      const text = `${warning}, then ${head} 2 tablets${scheduled ? " twice daily" : ""}.`;
      const parsed = parseSig(text);
      const actions = parseInstructionActions(text);
      expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([[lemma, "negate"], [head, undefined]]);
      expect(actions[0].args).toEqual([]);
      expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } }));
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const input = JSON.parse(JSON.stringify(view));
        const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
        expect(rows.flatMap(r => r.amounts ?? []).map(a => a.quantity)).toMatchObject([{ value: 2, unit: "tab" }]);
        const warningActions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
        expect(warningActions.find(a => a.predicate.lemma === lemma)?.polarity).toBe("negate");
        const due = nextDueDosesDetailed(input, query);
        if (scheduled) {
          expect(due.map(d => d.time.slice(11,16))).toEqual(["08:00", "20:00", "08:00", "20:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 8, unit: "tab" });
        } else expect(due).toEqual([]);
      }
    }
  });

it("does not reinterpret an unbroken alternative as an affirmative measured Then", () => {
  const text = "Do not crush or chew 2 tablets.";
  const p = parseSig(text);
  expect(parseInstructionActions(text).map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], ["chew", "negate"]]);
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(r => r.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
  }
});
