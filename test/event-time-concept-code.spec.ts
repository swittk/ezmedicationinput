import { describe, expect, it } from "vitest";
import { argumentFromConceptDefinition, getMedicationInstructionConcept } from "../src/instruction-concept-terminology";
import { argumentEventTiming } from "../src/instruction-graph-ownership";
import { AdviceArgumentRole, EventTiming } from "../src/types";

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
});
