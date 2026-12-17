import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

it.each([
  ["Do not press patch on skin 10 seconds or take 2 tablets if dizzy.", "press", "10 seconds", undefined],
  ["Do not drink 20 mL of water before breakfast or take 2 tablets if dizzy.", "drink", "breakfast", "before"]
])("keeps both actions under the completed signed source: %s", (input, signed, completeArgument, relation) => {
  const result = parseSig(input);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      [signed, "negate"], ["take", "negate"]
    ]);
    expect(actions[0].args.some(argument => argument.text === completeArgument &&
      (!relation || argument.relation === relation))).toBe(true);
    expect(actions[1].args.find(argument => argument.role === "amount")?.quantity?.value).toBe(2);
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(wire, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4
    })).toEqual([]);
  }
});

it("does not inherit a completed warning across an independent separator", () => {
  const result = parseSig("Do not crush; take 2 tablets if dizzy.");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => member.amounts ?? []).map(amount => amount.quantity?.value)).toEqual([2]);
  }
});
