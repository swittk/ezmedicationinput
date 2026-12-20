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
it.each(["amount", "site"] as const)("keeps native Event dependencies selected by %s local as sentences increase", selected => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-measured-activity-" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const measurements: number[][] = [];
  for (const width of [2, 4, 8]) {
    const clauses: string[] = [];
    for (let i = 0; i < width; i++) {
      const target = selected === "amount" ? "skin" : i % 2 ? "right knee" : "left knee";
      clauses.push("Wash hands before applying " + (selected === "amount" ? (i + 1) + " g " : "") +
        "to " + target + " apply " + (i + 2) + " g to " + target + " at 20:00.");
    }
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
        const target = selected === "amount" ? "skin" : i % 2 ? "right knee" : "left knee";
        expect(row.target?.text).toBe(target);
        if (selected === "site") {
          expect(graph?.actions[0]?.args).toContainEqual(expect.objectContaining({
            role: "activity", text: "applying to " + target
          }));
        }
        expect(graph?.actions[1]?.args).toContainEqual(expect.objectContaining({
          role: "amount", quantity: { value: selected === "amount" ? i + 1 : i + 2, unit: "g" }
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

it("does not reopen measured Event products across independently closed signed Objects", () => {
  const counts: number[][] = [];
  for (const width of [2, 4, 8]) {
    const clauses: string[] = [];
    for (let i = 0; i < width; i++) clauses.push(
      "Do not crush the tablet. Wash hands before applying " + (i + 1) +
      " g to skin apply " + (i + 2) + " g to skin at 20:00.");
    observations.length = 0;
    const parsed = parseSig(clauses.join(" "));
    expect(parsed.meta.leftoverText).toBeUndefined();
    const members = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => member.amounts ?? []).map(amount => amount.quantity.value))
      .toEqual(Array.from({ length: width }, (_, i) => i + 2));
    expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "crush").map(action => action.polarity))
      .toEqual(Array(width).fill("negate"));
    let reads = 0, pairs = 0;
    for (const stats of observations) {
      reads += stats.requestActivationReads;
      pairs += stats.constructivePairs;
    }
    counts.push([reads, pairs]);
  }
  const [small, medium, large] = counts;
  for (let i = 0; i < small.length; i++) {
    expect(small[i]).toBeGreaterThan(0);
    expect(large[i] - medium[i], JSON.stringify(counts)).toBeLessThanOrEqual(2.2 * (medium[i] - small[i]) + 3);
  }
}, 30_000);

it("grows with actual local Time choices, not the product of their authored branches", () => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-time-choice-" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const counts: number[][] = [];
  for (const width of [2, 4, 8]) {
    const text: string[] = [];
    for (let i = 0; i < width; i++) {
      text.push("Wash hands before applying " + (i + 1) + " g to skin.");
      text.push("Apply " + (i + 2) + " g to skin at 20:00 or before dinner.");
    }
    for (const options of [undefined, { instructionActionMap: unrelated }]) {
      observations.length = 0;
      const parsed = parseSig(text.join(" "), options);
      expect(parsed.meta.leftoverText).toBeUndefined();
      const rows = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(3 * width);
      const groups = new Set<string>();
      for (let i = 0; i < width; i++) {
        const [action, clock, event] = rows.slice(3 * i, 3 * i + 3);
        expect(action.syntax?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(["wash", "apply"]);
        expect([action.amounts[0].quantity.value, clock.amounts[0].quantity.value, event.amounts[0].quantity.value])
          .toEqual([i + 1, i + 2, i + 2]);
        expect(event.choice?.groupId).toBe(clock.choice?.groupId);
        expect(event.choice?.branchId).not.toBe(clock.choice?.branchId);
        groups.add(event.choice!.groupId);
      }
      expect(groups.size).toBe(width);
      let reads = 0, pairs = 0, edges = 0;
      for (const stats of observations) {
        reads += stats.requestActivationReads; pairs += stats.constructivePairs; edges += stats.edges;
      }
      const measures = [reads, pairs, edges];
      if (!options) counts.push(measures);
      else expect(measures).toEqual(counts[counts.length - 1]);
    }
  }
  const [small, medium, large] = counts;
  for (let i = 0; i < small.length; i++) {
    expect(small[i]).toBeGreaterThan(0);
    expect(large[i] - medium[i], JSON.stringify(counts)).toBeLessThanOrEqual(2.2 * (medium[i] - small[i]) + 3);
  }
}, 30_000);
