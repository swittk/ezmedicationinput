import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
import { canonicalChoiceSelected } from "../src/canonical/course";

it("keeps one as-needed dose with three alternative times under one daily limit", () => {
  const source = "Take 1 tablet once daily as needed at 08:00 OR 30 minutes before or 1 hour after dinner for 1 day";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages;
    expect(stages).toHaveLength(1);
    const choices = stages[0].administrations;
    expect(choices).toHaveLength(3);
    expect(choices.every(member => !!member.choice)).toBe(true);
    expect(new Set(choices.map(member => member.choice?.groupId)).size).toBe(1);
    const group = choices[0].choice!.groupId;
    const selections: Record<string, string>[] = [];
    for (const {choice} of choices) {
      const selected: Record<string, string> = {};
      for (let node = choice; node; node = node.nested) selected[node.groupId] = node.branchId;
      selections.push(selected);
    }
    // The selected meal branch may itself be an exclusive choice. Test
    // executable leaves, not a requirement to flatten their authored tree.
    expect(choices.filter(member => canonicalChoiceSelected(member.choice, {}))).toHaveLength(0);
    const selectedMembers = new Set();
    for (const selected of selections) {
      expect(selected[group]).toBeDefined();
      const eligible = choices.filter(member => canonicalChoiceSelected(member.choice, selected));
      expect(eligible).toHaveLength(1);
      selectedMembers.add(eligible[0]);
    }
    expect(selectedMembers.size).toBe(3);
    for (const member of choices) {
      expect(member.asNeeded).toBe(true);
      expect(member.amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 1 });
    }
    expect(choices.map(member => member.schedule?.recurrence?.clocks ?? []).flat()).toEqual(["08:00:00"]);
    const offsets = choices.flatMap(member => {
      const r = member.schedule?.recurrence;
      return (r?.anchors ?? []).map(anchor => [anchor, r?.offset]);
    });
    expect(offsets).toEqual(expect.arrayContaining([["ACV", 30], ["PCV", 60]]));
    expect(offsets).toHaveLength(2);
  }
});
