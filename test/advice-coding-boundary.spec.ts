import { expect, it } from "vitest";
import source from "../src/advice-rules.json";
import { buildAdditionalInstructionFramesFromCoding } from "../src/advice";
import { additionalInstructionHasAdministrationAmount, adviceDefinitionSystem } from "../src/advice-coding";
import { AdviceArgumentRole, AdvicePolarity } from "../src/types";

it("identifies amounts from the same registered templates as the full advice codec", () => {
  for (const { definition } of source.rules) {
    const system = adviceDefinitionSystem(definition.system);
    const frames = buildAdditionalInstructionFramesFromCoding(system, definition.code);
    let expected = false;
    for (const frame of frames ?? []) {
      if (frame.predicate.semanticClass !== "administration" || frame.polarity === AdvicePolarity.Negate) continue;
      for (const arg of frame.args) if (arg.role === AdviceArgumentRole.Amount) expected = true;
    }
    expect(additionalInstructionHasAdministrationAmount(system, definition.code), definition.code).toBe(expected);
  }
  expect(additionalInstructionHasAdministrationAmount("urn:unregistered", "not-an-amount")).toBe(false);
});
