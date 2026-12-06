import { expect, it } from "vitest";
import { parseInstructionActions } from "../src/index";
import { AdviceArgumentRole, AdvicePolarity } from "../src/types";

it("retains the eight selected actions of the multi-action cleansing instruction", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water; use in the morning in the evening. Do not douche the vagina";
  const actions = parseInstructionActions(source, 0, { locale: "en" });
  expect(actions.map(action => action.predicate.lemma)).toEqual([
    "shake", "pour", "mix", "rub", "clean", "rinse", "use", "douche"
  ]);
  expect(actions.map(action => action.sequenceIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  for (const action of actions) {
    expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  }
  expect(actions[1].args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity)
    .toEqual({ range: { low: 1, high: 2 }, unit: "mL" });
  expect(actions[6].args.filter(argument => argument.role === AdviceArgumentRole.Time)
    .map(argument => argument.normalized)).toEqual(["MORN", "EVE"]);
  expect(actions[7].polarity).toBe(AdvicePolarity.Negate);
}, 60_000);
