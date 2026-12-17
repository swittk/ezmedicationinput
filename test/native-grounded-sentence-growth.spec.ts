import { expect, it, vi } from "vitest";
import { parseSig } from "../src";
import type { constraintForest } from "../src/hpsg/constraint-forest";

type Stats = ReturnType<typeof constraintForest>["stats"];
const observations = vi.hoisted(() => [] as Stats[]);

// Observe the actual native forest's counters, including each new request
// epoch. This wrapper changes neither grammar, state nor parse decisions.
vi.mock("../src/hpsg/constraint-forest", async importOriginal => {
  const module = await importOriginal<typeof import("../src/hpsg/constraint-forest")>();
  return { ...module, constraintForest: (...args: Parameters<typeof constraintForest>) => {
    const forest = module.constraintForest(...args), reopen = forest.reopen;
    observations.push(forest.stats);
    forest.reopen = (...next: Parameters<typeof reopen>) => {
      const result = reopen(...next);
      const stats = forest.stats;
      if (observations[observations.length - 1] !== stats) observations.push(stats);
      return result;
    };
    return forest;
  } };
});

it("keeps work proportional to independently grounded medical clauses", () => {
  const metrics = ["filteringPairs", "constructivePairs", "requestActivationReads",
    "requestActivationWrites", "requestActivationProofs", "requestOwnershipChecks",
    "requestOwnershipProbes"] as const;
  const widths = [4, 8, 16];
  const measurements: number[][] = [];
  for (const width of widths) {
    observations.length = 0;
    const clauses: string[] = [], amounts: number[] = [];
    for (let i = 0; i < width; i++) {
      const a = i % 6 + 1;
      clauses.push("Take " + a + " tablets after 8 pm, " + (a + 1) + " tablets at 10 pm.");
      amounts.push(a, a + 1);
    }
    const result = parseSig(clauses.join(" "));
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.meta.canonical.course!.stages.flatMap(stage => stage.administrations)
      .map(member => member.amounts?.[0].quantity?.value)).toEqual(amounts);
    measurements.push(metrics.map(metric => {
      let count = 0;
      for (const stats of observations) count += stats[metric];
      expect(count, metric).toBeGreaterThan(0);
      return count;
    }));
  }
  // A fixed first-interval intercept is expected. Compare each subsequent
  // per-interval slope, allowing a constant three receipts at the endpoint.
  for (let j = 0; j < metrics.length; j++) {
    const [small, medium, large] = measurements.map(row => row[j]);
    expect(large - medium, metrics[j] + " " + JSON.stringify(measurements))
      .toBeLessThanOrEqual(2 * (medium - small) + 3);
  }
}, 30_000);
