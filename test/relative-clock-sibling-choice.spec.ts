import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

describe("coordinated relative clock siblings", () => {
  it.each([
    "Reinsert the ring 20 minutes before 08:00 or 20 minutes after 17:00",
    "Reinsert the ring 45 minutes to 1 hour before 08:00 or 20 minutes after 17:00",
    "Reinsert the ring 20 minutes before 08:00 or 20 minutes after 17:00.",
    "Reinsert the ring 20 minutes before 08:00 or 20 minutes after 17:00 and after 06:00"
  ])("keeps both measured clock alternatives in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const member = importCanonicalCourse(parsed.meta.canonical.course!).stages[0].administrations[0];
    const action = member.syntax?.instructionGraph?.actions[0];
    expect(action?.predicate.lemma).toBe("reinsert");
    const alternatives = action?.args.find(arg => arg.role === "time")?.clockAlternatives;
    expect(alternatives).toHaveLength(2);
    expect(alternatives?.[0]).toMatchObject({ relation: "before", time: "08:00:00" });
    expect(alternatives?.[1]).toMatchObject({
      relation: "after", time: "17:00:00", quantity: { value: 20, unit: "min" }
    });
    if (source.includes("to 1 hour")) expect(alternatives?.[0]?.quantity).toBeUndefined();
    else expect(alternatives?.[0]?.quantity).toMatchObject({ value: 20, unit: "min" });
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(source.replace(/\.$/, ""));
  });

  it("does not let a duration-following displacement replace the dosed administration", () => {
    const source = "Take 1 tablet at 08:00 or 20 minutes after 17:00 for 7 days";
    const parsed = parseSig(source);
    const member = importCanonicalCourse(parsed.meta.canonical.course!).stages[0].administrations[0];
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    const label = formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("Take 1 tablet");
    expect(label).not.toContain("Current:");
  });
});
