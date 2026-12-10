import { describe, expect, it } from "vitest";

import { parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits, toFhirR5Dosages, evaluateMedicationCondition } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
};

function q622901Views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}

describe("FULL6288888445 restricted event and advice ownership", () => {

  it("B11 retains the original swallowing span at the local action position after a selective hold", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. " +
      "Hold the before-breakfast dose if systolic BP is over 100. Swallow whole.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => Boolean(member.predicate))).toEqual([true, false]);
      for (const [index, member] of members.entries()) {
        const graph = member.syntax!.instructionGraph!;
        expect(graph.actions.some(a => a.predicate.semanticClass === "withhold-administration")).toBe(index === 0);
        const action = graph.actions.find(a => a.predicate.lemma === "swallow")!;
        expect(action.span.start).toBe(source.indexOf("Swallow whole"));
        expect(source.slice(action.span.start, action.span.end)).toMatch(/^Swallow whole\.?$/u);
        expect(action.sourceText).toBe(source.slice(action.span.start, action.span.end));
        expect(graph.actions.map(a => a.sequenceIndex)).toEqual(graph.actions.map((_, i) => i));
        const choice = member.choice!;
        for (const sbp of [100, 101]) {
          const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { sbp }) };
          const allowed = index === 1 || sbp === 100;
          expect(nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(allowed
            ? [1, 2].map(d => "2027-01-0" + d + "T" + (index ? "09:00" : "07:30") + ":00+00:00") : []);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: allowed ? 1 : 0, unit: "tab" });
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});
