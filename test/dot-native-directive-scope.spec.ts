import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each([
  ["Hold if dizzy", "hold", false],
  ["If dizzy, hold.", "hold", false],
  ["If dizzy, do not take it at bedtime", "take", true],
  ["Do not take it at bedtime if dizzy.", "take", true]
] as const)("binds the condition to the actual directive in %s", (source, lemma, timed) => {
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  const administrations = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(administrations).toHaveLength(1);
  const administration = administrations[0], syntax = administration.syntax!;
  expect(administration.amounts ?? []).toHaveLength(0);
  expect(syntax.clinicalAdjuncts?.condition).toMatchObject({
    kind: "not", condition: { kind: "state", name: "dizzy", expected: true }
  });
  expect(syntax.instructionGraph?.actions).toHaveLength(1);
  const action = syntax.instructionGraph!.actions[0];
  expect(action.predicate.lemma).toBe(lemma);
  expect(syntax.clinicalAdjuncts?.conditionTarget?.sourceActionRanges).toEqual([action.span]);
  if (timed) {
    expect(action.polarity).toBe("negate");
    expect(syntax.clinicalAdjuncts?.conditionTarget?.when).toEqual(["HS"]);
    expect(action.args).toContainEqual(expect.objectContaining({ role: "time", relation: "on", normalized: "HS" }));
  } else {
    expect(action.predicate.semanticClass).toBe("withhold-administration");
  }
});


it.each(["Hold if dizzy.", "If dizzy, hold."])(
  "attaches %s to the earlier dose without turning it into a second dose", guard => {
    const result = parseSig("Take 1 tablet daily. " + guard);
    expect(result.meta.leftoverText).toBeUndefined();
    const administrations = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    const administration = administrations[0];
    expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(administration.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(administration.predicate).toMatchObject({
      kind: "not", condition: { kind: "state", name: "dizzy", expected: true }
    });
    expect(administration.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "withhold-administration" } }
    ]);
  }
);
