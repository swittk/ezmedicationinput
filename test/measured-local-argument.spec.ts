import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("local authored arguments on a measured recipient", () => {
  it("retains positive manner and a distinct negative instruction without dosing the latter", () => {
    const parsed = parseSig("Swallow 1 tablet whole; do not chew 1 tablet");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const result of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(result))).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity?.value).toBe(1);
      const graph = members[0].syntax?.instructionGraph?.actions ?? [];
      expect(graph.map(action => [action.predicate.lemma, action.polarity])).toEqual([
        ["swallow", undefined], ["chew", "negate"],
      ]);
      expect(graph[0].args).toContainEqual(expect.objectContaining({ role: "manner", text: "whole" }));
    }
  });
  it.each([
    ["Swallow 2 tablets whole once weekly and take 1 tablet at bedtime", [2, 1]],
    ["Take 1 tablet whole at 08:00; take 2 tablets at bedtime", [1, 2]],
  ] as const)("keeps local manner off the next measured recipient: %s", (source, amounts) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const result of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(result))).stages[0].administrations;
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual(amounts);
      const manners = (member: (typeof members)[number]) => (member.syntax?.instructionGraph?.actions ?? [])
        .flatMap(action => action.args).filter(argument => argument.role === "manner").map(argument => argument.text);
      expect(manners(members[0])).toEqual(["whole"]);
      expect(manners(members[1])).toEqual([]);
    }
  });
});

it.each([". ", "; then "])("preserves each locally qualified dose across %j", separator => {
  const parts: string[] = [];
  const amounts: number[] = [];
  for (let index = 0; index < 8; index++) {
    const amount = index + 1;
    amounts.push(amount);
    parts.push(`Take ${amount} ${amount === 1 ? "tablet" : "tablets"} whole at 0${amount}:00`);
  }
  const parsed = parseSig(parts.join(separator));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual(amounts);
    for (const member of members) {
      expect(member.syntax?.instructionGraph?.actions?.flatMap(action => action.args))
        .toContainEqual(expect.objectContaining({ role: "manner", text: "whole" }));
    }
  }
});
