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

describe("independent successor of a completed medication phase", () => {
  it.each([false, true])("preserves the next authored dose and clock (previous phase guarded: %s)", guarded => {
    const text = "Take 1 tablet daily for 7 days then twice daily" +
      (guarded ? " only if SBP is over 160" : "") + "; then take 2 tablets at 20:00.";
    const parsed = parseSig(text);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const plan = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      const [first, second, third] = plan.stages.map(stage => stage.administrations[0]);
      expect(plan.stages).toHaveLength(3);
      expect(first.predicate).toBeUndefined();
      if (guarded) expect(second.predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 160 });
      else expect(second.predicate).toBeUndefined();
      expect(third.predicate).toBeUndefined();
      expect(third.amounts?.[0]?.quantity.value).toBe(2);
      expect(third.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    }
  });
});

it("keeps multiple written phase conditions independent across measured successors", () => {
  const parsed = parseSig("Take 1 tablet daily then twice daily only if BP >160; " +
    "then take 2 tablets daily only if glucose is below 70; then take 3 tablets at 20:00.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const plan = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    const rows = plan.stages.map(stage => stage.administrations[0]);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 1, 2, 3]);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[1].predicate).toMatchObject({ name: "bp", operation: "gt", value: 160 });
    expect(rows[2].predicate).toMatchObject({ name: "glucose", operation: "lt", value: 70 });
    expect(rows[3].predicate).toBeUndefined();
    expect(rows[3].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
  }
});

it.each([4, 8])("does not reinterpret registered measurement operands as doses across %i phases", count => {
  let source = "Take 1 tablet daily for 1 day";
  for (let i = 1; i < count; i++) source += "; then take " + (i + 1) + " tablets daily only if SBP is over " + (100 + i);
  const result = parseSig(source + ".");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const decoded = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const phases = decoded.stages.map(stage => stage.administrations[0]);
    expect(phases).toHaveLength(count);
    expect(phases[0].predicate).toBeUndefined();
    for (let i = 0; i < count; i++) {
      expect(phases[i].amounts?.[0]?.quantity.value).toBe(i + 1);
      if (i) expect(phases[i].predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 100 + i });
    }
  }
});
