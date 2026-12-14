import { expect, it } from "vitest";
import { parseInstructionActions } from "../src";
import { AdviceArgumentRole, AdviceRelation } from "../src/types";

it("keeps distinct rinse occurrences in order with their individual activity arguments", () => {
  const source = "Rinse mouth with water before use; rinse mouth with water after use.";
  const actions = parseInstructionActions(source);
  expect(actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "rinse_mouth"]);
  expect(actions.map(action => action.sequenceIndex)).toEqual([0, 1]);
  expect(actions.map(action => action.args.find(argument => argument.role === AdviceArgumentRole.Activity)?.relation))
    .toEqual([AdviceRelation.Before, AdviceRelation.After]);
  expect(actions[0].span.end).toBeLessThanOrEqual(actions[1].span.start);
  for (const action of actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
});
