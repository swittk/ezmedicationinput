import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";

it.each([
  ["", [], "the dressing is saturated"],
  ["2 tabs PO HS x7d. ", [2], "the dressing is saturated"],
  ["1 tab PO QAM x7d; 2 tabs PO HS x7d. ", [1, 2], "the dressing is saturated"],
  ["1 tab PO QAM x7d; 2 tabs PO HS x7d. ", [1, 2], "the dressing is saturated or fever"]
] as const)("keeps conditional advice separate from the authored medication in %j", (prefix, amounts, predicate) => {
  const coding = { system: "urn:example:clinic", code: "saturated-dressing" };
  const source = prefix + "If " + predicate + ", wait ten minutes" + (prefix ? "." : "");
  const parsed = parseSig(source, { instructionConceptMap: {
    "the dressing is saturated": { role: AdviceArgumentRole.Condition, coding }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => (member.amounts ?? []).map(amount => amount.quantity?.value))).toEqual(amounts);
    expect(members.every(member => member.schedule?.recurrence?.occurrenceDuration === undefined && !member.asNeeded)).toBe(true);
    const graphs = members.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
    const guarded = graphs.flatMap(graph => (graph.relations ?? [])
      .filter(relation => relation.kind === "if")
      .map(relation => ({ predicate: relation.condition, action: graph.actions[relation.toActionIndex] })));
    expect(guarded).toHaveLength(1);
    expect(guarded[0].action).toMatchObject({ predicate: { lemma: "wait" }, args: [
      { role: "duration", quantity: { value: 10, unit: "min" } }
    ] });
    const finding = expect.objectContaining({ text: "the dressing is saturated", coding });
    expect(guarded[0].predicate).toEqual(predicate.includes(" or ")
      ? expect.objectContaining({ operator: "any", operands: [finding, expect.objectContaining({ text: "fever" })] })
      : finding);
  }
});
