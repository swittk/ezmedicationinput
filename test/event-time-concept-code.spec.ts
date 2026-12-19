import { describe, expect, it } from "vitest";
import { argumentFromConceptDefinition, getMedicationInstructionConcept } from "../src/instruction-concept-terminology";
import { argumentEventTiming } from "../src/instruction-graph-ownership";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { AdviceArgumentRole, AdviceForce, EventTiming } from "../src/types";

describe("event Time arguments carry their code through the registered concept", () => {
  it.each([
    ["immediacy", EventTiming.Immediate], ["morning", EventTiming.Morning], ["noon", EventTiming.Noon],
    ["afternoon", EventTiming.Afternoon], ["evening", EventTiming.Evening], ["night", EventTiming.Night],
    ["bedtime", EventTiming["Before Sleep"]]
  ])("%s", (code, timing) => {
    const argument = argumentFromConceptDefinition(getMedicationInstructionConcept(code)!, "authored wording");
    expect(argumentEventTiming(argument)).toBe(timing);
  });

  it("does not re-read wording that selected no concept", () => {
    expect(argumentEventTiming({ role: AdviceArgumentRole.Time, text: "the evening", normalized: "the evening" }))
      .toBeUndefined();
  });

  const evening = { system: "http://snomed.info/sct", code: "3157002" };

  it("uses the typed owner without any display wording", () => {
    expect(argumentEventTiming({ role: AdviceArgumentRole.Time, text: "", conceptId: "evening" })).toBe(EventTiming.Evening);
    expect(argumentEventTiming({ role: AdviceArgumentRole.Time, text: "", coding: evening })).toBe(EventTiming.Evening);
  });

  it("keeps the typed owner over renamed, contradicting wording", () => {
    expect(argumentEventTiming({ role: AdviceArgumentRole.Time, text: "the morning", normalized: "the morning",
      conceptId: "evening" })).toBe(EventTiming.Evening);
  });

  it("leaves an unrelated coding unresolved", () => {
    expect(argumentEventTiming({ role: AdviceArgumentRole.Time, text: "the evening", normalized: "the evening",
      coding: { system: "http://snomed.info/sct", code: "0000" } })).toBeUndefined();
  });

  it("keeps the typed owner through the portable graph", () => {
    const argument = argumentFromConceptDefinition(getMedicationInstructionConcept("evening")!, "evening");
    const extension = buildInstructionGraphExtension({ sourceText: "wash in the evening", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "wash" }, args: [argument],
      span: { start: 0, end: 19 }, sourceText: "wash in the evening"
    }] })!;
    const recovered = parseInstructionGraphExtension([extension])!.actions[0].args[0];
    expect(argumentEventTiming(recovered)).toBe(EventTiming.Evening);
  });
});
