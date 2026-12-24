import { describe, expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };

describe("framed clock ranges with explicit range connectors", () => {
  it.each([
    ["Take 1 tablet between 8:00-10:00 daily", "08:00:00", "10:00:00"],
    ["Take 1 tablet between 8:00-10:00 pm daily", "20:00:00", "22:00:00"],
    ["Take 1 tablet between 08:00 to 10:00 daily", "08:00:00", "10:00:00"]
  ])("keeps the frame and following frequency in %s", (source, start, end) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect((parsed.meta.canonical.clauses[0] as { leftovers?: unknown[] }).leftovers ?? []).toEqual([]);
    const member = importCanonicalCourse(parsed.meta.canonical.course!).stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d",
      clockWindow: { start, end, endInclusive: true }
    });
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(`only between ${start.slice(0, 5)} and ${end.slice(0, 5)}`);
  });

  it.each([
    ["Take 1 tablet between 8-10 AM daily", "between 8-10 AM"],
    ["Take 1 tablet between 8-10 pm daily", "between 8-10 pm"]
  ])("retains the framed shared-meridiem range as an unresolved clock in %s", (source, framed) => {
    const parsed = parseSig(source);
    const member = importCanonicalCourse(parsed.meta.canonical.course!).stages[0].administrations[0];
    expect((parsed.meta.canonical.clauses[0] as { instructionGraph?: { coverage?: { opaqueCharacters?: number } } })
      .instructionGraph?.coverage?.opaqueCharacters ?? 0).toBe(0);
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.clockWindow).toBeUndefined();
    expect(member.schedule?.recurrence?.clocks).toBeUndefined();
    expect(member.syntax?.evidence).toContainEqual(expect.objectContaining({
      spans: [expect.objectContaining({ start: source.indexOf(framed), end: source.indexOf(framed) + framed.length, text: framed })]
    }));
    expect(member.provisionalSchedule?.code?.text).toBe(framed);
    expect(member.provisionalSchedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDoses(parsed.meta.canonical.course!, query)).toEqual([]);
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" })
      .toLowerCase()).toContain(framed.toLowerCase());
  });

  it("does not copy an absent opening meridiem outside a frame", () => {
    const framed = "8-10 pm", source = "Take 1 tablet " + framed + ".";
    const parsed = parseSig(source);
    const member = importCanonicalCourse(parsed.meta.canonical.course!).stages[0].administrations[0];
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.clockWindow).toBeUndefined();
    expect(member.schedule?.recurrence?.clocks).toBeUndefined();
    expect(member.syntax?.evidence).toContainEqual(expect.objectContaining({
      spans: [expect.objectContaining({ start: source.indexOf(framed), end: source.indexOf(framed) + framed.length, text: framed })]
    }));
  });

  it("keeps the weekday and unresolved allocation on a framed incomplete hold", () => {
    const parsed = parseSig("Take 1 tablet at 8 am and 9 pm. Hold between 8-10 pm on Friday.");
    const member = importCanonicalCourse(parsed.meta.canonical.course!).stages[0].administrations[0];
    expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(member.conditionTarget).toMatchObject({
      excludedWeekdays: ["fri"], incompleteClockWindow: true, allocationUnresolved: true
    });
    expect(() => nextDueDoses(parsed.meta.canonical.course!, query))
      .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  });
});
