import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["", []],
  ["Take 1 tablet daily. ", [1]],
  ["1 tab PO QAM x7d; 2 tabs PO HS x7d. ", [1, 2]],
  ["1 tab PO BID x7d then Take 1 tablet daily. ", [1, 1]]
] as const)("retains the guarded literal action, not a dose from the antecedent: %j", (prefix, expectedDoses) => {
  const source = prefix + "If you miss a dose, take it as soon as you remember" + (prefix ? "." : "");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => (member.amounts ?? []).map(amount => amount.quantity?.value))).toEqual(expectedDoses);
    expect(members.every(member => !member.asNeeded)).toBe(true);
    const conditions = members.flatMap(member => {
      const graph = member.syntax?.instructionGraph;
      return graph?.relations?.filter(relation => relation.kind === "if").map(relation => ({
        condition: relation.condition, action: graph.actions[relation.toActionIndex]
      })) ?? [];
    });
    expect(conditions).toMatchObject([{
      condition: { conceptId: "missed-medication-dose" },
      action: { predicate: { lemma: "take" }, sourceText: "take it as soon as you remember" }
    }]);
  }
});
