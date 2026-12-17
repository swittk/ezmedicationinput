import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("condition of a later phase with an inherited dose", () => {
  it.each([
    ["Take 1 tablet daily then twice daily only if BP >160.", 1, 2],
    ["Take 1 tablet in the morning then twice daily if BP is over 160.", undefined, 2],
    ["1 drop OS qid x1mo then bid only if BP >160.", 4, 2],
    ["1 tab po BID x1wk then QD only if BP >160.", 2, 1]
  ] as const)("preserves the written guard only on the phase it qualifies: %s", (source, initial, later) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const result of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const decoded = importCanonicalCourse(JSON.parse(JSON.stringify(result)));
      expect(decoded.stages).toHaveLength(2);
      const [first, second] = decoded.stages.map(stage => stage.administrations[0]);
      expect(first.amounts?.[0]?.quantity.value).toBe(1);
      expect(second.amounts?.[0]?.quantity.value).toBe(1);
      expect(first.schedule?.recurrence?.frequency).toBe(initial);
      expect(second.schedule?.recurrence?.frequency).toBe(later);
      expect(first.predicate).toBeUndefined();
      expect(second.predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 160 });
    }
  });
});

describe("shared logical predicates on the inherited phase", () => {
  it.each([
    ["and pulse is below 90", "all"],
    ["or glucose is below 70", "any"]
  ] as const)("retains both registered branches for %s", (tail, kind) => {
    const parsed = parseSig("Take 1 tablet daily for 7 days then twice daily only if SBP is over 160 " + tail + ".");
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const result of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const decoded = importCanonicalCourse(JSON.parse(JSON.stringify(result)));
      const [first, second] = decoded.stages.map(stage => stage.administrations[0]);
      expect(first.predicate).toBeUndefined();
      expect(second.predicate).toMatchObject({ kind, conditions: [
        { kind: "measurement", operation: "gt", value: 160 },
        { kind: "measurement", operation: "lt", value: kind === "all" ? 90 : 70 }
      ] });
    }
  });
});

describe("execution of inherited phases with separate cadence and clock sources", () => {
  it.each([
    ["Take 1 tablet daily at 08:00 for 1 day then twice daily at 08:00 and 20:00 only if BP is over 160.",
      ["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]],
    ["Take 1 tablet at 08:00 daily for 1 day then at 20:00 daily only if BP is over 160.",
      ["2027-01-02T20:00:00+00:00", "2027-01-03T20:00:00+00:00"]]
  ] as const)("does not schedule the later phase when its guard is false: %s", (source, later) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const first = "2027-01-01T08:00:00+00:00";
    const start = "2027-01-01T05:00:00Z";
    for (const result of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const wire = JSON.parse(JSON.stringify(result));
      const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(wire, { ...options, evaluateCondition: () => false })).toEqual([first]);
      expect(nextDueDoses(wire, { ...options, evaluateCondition: () => true })).toEqual([first, ...later]);
    }
  });
});
