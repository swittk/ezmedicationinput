import { expect, it, vi } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";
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

it("does not post every closed Action as a different Method of the complete signed list", () => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-ward-action-" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const verbs = ["shake", "rinse", "stir"] as const;
  for (const options of [undefined, { instructionActionMap: unrelated }]) {
    let priorReads = 0, priorChecks = 0, priorPairs = 0;
    for (const width of [8, 16, 32]) {
      observations.length = 0;
      const members: string[] = [], expected: [string, number][] = [];
      for (let i = 0; i < width; i++) {
        const verb = verbs[i % verbs.length], minutes = 10 + (i % 5) * 5;
        expected.push([verb, minutes]);
        members.push(verb + " for " + minutes + " minutes");
      }
      const result = parseSig("Take 1 tablet daily; do not " + members.join(" or ") + ".", options);
      expect(result.meta.leftoverText).toBeUndefined();
      let reads = 0, checks = 0, pairs = 0;
      for (const stats of observations) {
        reads += stats.requestActivationReads;
        checks += stats.requestOwnershipChecks;
        pairs += stats.constructivePairs;
      }
      expect(reads).toBeGreaterThan(0);
      expect(checks).toBeGreaterThan(0);
      expect(pairs).toBeGreaterThan(0);
      if (priorReads) {
        // Count real graph work, not noisy wall time. The lexical/rank
        // intercept can vary when the last pattern ends on a different verb.
        expect(reads).toBeLessThanOrEqual(2.25 * priorReads);
        expect(checks).toBeLessThanOrEqual(2.45 * priorChecks);
        expect(pairs).toBeLessThanOrEqual(2.25 * priorPairs);
      }
      priorReads = reads;
      priorChecks = checks;
      priorPairs = pairs;
      for (const view of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view)) as typeof view)
          .stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(1);
        expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
        expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const retained = rows[0].syntax?.instructionGraph?.actions?.filter(action => action.polarity === "negate");
        expect(retained?.map(action => [action.predicate.lemma,
          action.args.find(arg => arg.role === "duration")?.quantity?.value])).toEqual(expected);
      }
    }
  }
}, 30_000);
