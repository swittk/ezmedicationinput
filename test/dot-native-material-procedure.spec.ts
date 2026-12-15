import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each(["then", "before"] as const)("retains both authored material events across %s", middle => {
  const source = "Wait for 30 seconds before rinsing with water " + middle +
    " wait for 30 seconds after rinsing with warm water";
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  const administrations = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(administrations).toHaveLength(1);
  const graph = administrations[0].syntax!.instructionGraph!;
  expect(graph.actions.map(action => [action.predicate.lemma, action.args[0].text])).toEqual([
    ["wait", "for 30 seconds"], ["rinse", "water"],
    ["wait", "for 30 seconds"], ["rinse", "warm water"]
  ]);
  expect(graph.relations?.map(rule => [rule.kind, rule.fromActionIndex, rule.toActionIndex])).toEqual([
    ["before", 0, 1], [middle, 1, 2], ["after", 2, 3]
  ]);
});
