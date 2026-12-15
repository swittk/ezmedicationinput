import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

it("keeps one clock slot and one meal choice under the authored twice-daily as-needed schedule", () => {
  const source = "Take 1 tablet twice daily as needed at 08:00 and 30 minutes before or 1 hour after dinner for 1 day";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(3);
    const clock = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"));
    expect(clock).toBeDefined();
    expect(clock?.choice).toBeUndefined();
    const meals = members.filter(member => member !== clock);
    expect(meals.every(member => !!member.choice)).toBe(true);
    expect(new Set(meals.map(member => member.choice?.groupId)).size).toBe(1);
    expect(new Set(meals.map(member => member.choice?.branchId)).size).toBe(2);
    const timing = meals.flatMap(member => {
      const recurrence = member.schedule?.recurrence;
      return (recurrence?.anchors ?? []).map(anchor => [anchor, recurrence?.offset]);
    });
    expect(timing).toHaveLength(2);
    expect(timing).toEqual(expect.arrayContaining([["ACV", 30], ["PCV", 60]]));
    for (const member of members) {
      expect(member.asNeeded).toBe(true);
      expect(member.amounts[0]?.quantity?.value).toBe(1);
      expect(member.schedule?.recurrence?.frequency).toBe(2);
    }
    const text = formatSig(form, "short", {locale: "en", realizationMode: "normalized"});
    expect(text).toContain("30 minutes before dinner");
    expect(text).toContain("1 hour after dinner");
    expect(text).toContain("x1d");
  }
});
