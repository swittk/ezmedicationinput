import { expect, it, vi } from "vitest";
import { parseSig, importCanonicalCourse, type ParseOptions } from "../src/index";
import type { constraintForest } from "../src/hpsg/constraint-forest";
type Stats = ReturnType<typeof constraintForest>["stats"];
const observations = vi.hoisted(() => [] as Stats[]);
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
it("keeps independent native Event dependencies local across increasing sentence counts", () => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-measured-activity-" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const measurements: number[][] = [];
  for (const width of [2, 4, 8]) {
    const clauses: string[] = [];
    for (let i = 0; i < width; i++) clauses.push("Wash hands before applying " + (i + 1) +
      " g to skin apply " + (i + 2) + " g to skin at 20:00.");
    const source = clauses.join(" ");
    for (const options of [undefined, { instructionActionMap: unrelated }]) {
      observations.length = 0;
      const p = parseSig(source, options);
      expect(p.meta.leftoverText).toBeUndefined();
      const members = importCanonicalCourse(p.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(width);
      for (let i = 0; i < width; i++) {
        const row = members[i], graph = row.syntax?.instructionGraph;
        expect(row.amounts?.[0]?.quantity).toMatchObject({ value: i + 2, unit: "g" });
        expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "apply"]);
        expect(graph?.actions[1]?.args).toContainEqual(expect.objectContaining({
          role: "amount", quantity: { value: i + 1, unit: "g" }
        }));
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: "before", fromActionIndex: 0, toActionIndex: 1
        }));
      }
      let reads = 0, checks = 0, pairs = 0;
      for (const stats of observations) {
        reads += stats.requestActivationReads;
        checks += stats.requestOwnershipChecks;
        pairs += stats.constructivePairs;
      }
      const counts = [reads, checks, pairs];
      if (!options) measurements.push(counts);
      else expect(counts).toEqual(measurements[measurements.length - 1]);
    }
  }
  const [small, medium, large] = measurements;
  for (let i = 0; i < small.length; i++) {
    expect(small[i]).toBeGreaterThan(0);
    expect(large[i] - medium[i], JSON.stringify(measurements)).toBeLessThanOrEqual(2.2 * (medium[i] - small[i]) + 3);
  }
}, 30_000);
