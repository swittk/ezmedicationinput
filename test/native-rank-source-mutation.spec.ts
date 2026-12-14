import { expect, it } from "vitest";
import { constraintForest, type ConstraintNode, type ForestDaughterRelations }
  from "../src/hpsg/constraint-forest";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgNativeRankSource, type HpsgPhraseRule, type HpsgSign }
  from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const consumedTokenIndices: number[] = [];
  for (let at = start; at < end; at++) consumedTokenIndices.push(at);
  return { type: "word-sign", span: { start, end }, synsem,
    fs: signFeatureStructure("word-sign", synsem), tokens: [], evidence: [],
    score: end - start, consumedTokenIndices };
}
const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;

it("delivers a native rank source's first and last eligibility events to the same live graph", () => {
  const input: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0, eligible = 0, providerFolds = 0, publications = 0;
  const state = { classify: 0, compose: 0, bodies: 0 };
  function born(sign: HpsgSign): HpsgSign {
    const order = { kind: "lexical" as const, index: ordinal++ };
    orders.set(sign, { created: order, first: order });
    return sign;
  }
  const left = born(native(0, 1, 1)), right = born(native(1, 2, 100));
  input.push(left, right);
  const rank: HpsgNativeRankSource = {
    get bound() { return eligible ? 1 : undefined; },
    publish(previous, next) {
      publications++;
      if (previous && amount(previous) === 0) eligible--;
      if (next && amount(next) === 0) eligible++;
    }
  };
  const source: HpsgPhraseRule<object> = {
    id: "test.original-native-rank-source", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        scoreIncrement: 0, evidenceIncrement: 0,
        memberFeatures(_context, signs, retain) {
          providerFolds++;
          for (const sign of signs) if (amount(sign) === 0) eligible++;
          const bound = rank.bound;
          retain?.(() => rank.bound === bound, rank);
          return bound;
        },
        memberCount: () => 1,
        featureBound: () => 1
      },
      classify(_context, sign, _identity, inputFeatures) {
        expect(inputFeatures).toBeUndefined();
        state.classify++;
        return sign.span.start === 0 && sign.span.end === 1 ? { key: "left" }
          : sign.span.start === 1 && sign.span.end === 2 ? { key: "right" } : undefined;
      },
      daughterRoles: active => active.key === "left" ? { left: 1, right: 0 }
        : active.key === "right" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, l, r) {
        state.compose++;
        return l.key === "left" && r.key === "right" ? { key: "pair" } : undefined;
      }
    },
    combine(_context, l, r) {
      state.bodies++;
      return native(l.span.start, r.span.end, amount(l) + amount(r));
    }
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] };
  const relations: ForestDaughterRelations<object> = new Map([
    [source, compileDaughterPlan(source, context)]
  ]);
  const forest = constraintForest(context, grammar, new Set([source]), input, 2,
    () => 0, orders, true, undefined, undefined, relations);
  let root: ConstraintNode | undefined;
  for (const node of forest.prepareBoundary(0, false))
    if (node.producer?.plan.production === source && node.end === 2 && !node.nativeChoices) root = node;
  if (!root) throw new TypeError("Missing original root for native rank source control");
  const originalRoot = root, originalEdge = root.edges[0];
  expect(root.edges).toHaveLength(1);
  const values: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => values.push(value));
  while (reader.take()) {}
  expect(values.map(amount)).toEqual([101]);
  expect(state).toEqual({ classify: 2, compose: 1, bodies: 1 });
  expect(rank.bound).toBeUndefined();
  expect(providerFolds).toBe(1);
  const accepted = root.live!.find(value => value.sign === values[0])!;
  const before = { ...forest.stats };
  // These are the actual original inventory slots. Neither rank delivery
  // nor family enrollment may reconstruct their prefix after publication.
  Object.defineProperty(input, 0, { get() { throw new TypeError("Re-read original left rank input"); } });
  Object.defineProperty(input, 1, { get() { throw new TypeError("Re-read original right rank input"); } });

  const witness = born(native(0, 2, 0));
  input.push(witness);
  forest.nativeChanged(undefined, witness, 2);
  while (reader.take()) {}
  expect(rank.bound).toBe(1);
  expect(publications).toBe(1);
  expect(values).toEqual([accepted.sign]);
  expect(accepted.live).toBe(true);
  expect(root).toBe(originalRoot);
  expect(root.edges).toEqual([originalEdge]);

  const excluded = born(native(0, 2, -1));
  input[2] = excluded;
  forest.nativeChanged(witness, excluded, 2);
  while (reader.take()) {}
  expect(rank.bound).toBeUndefined();
  expect(publications).toBe(2);
  expect(providerFolds).toBe(1);
  expect(state).toEqual({ classify: 4, compose: 1, bodies: 1 });
  expect(root.edges).toEqual([originalEdge]);
  expect(forest.stats.nodes).toBe(before.nodes);
  expect(forest.stats.edges).toBe(before.edges);
  expect(accepted.live).toBe(true);
  expect(root.live!.find(value => value.sign === accepted.sign)).toBe(accepted);
  const current: HpsgSign[] = [];
  const next = forest.requestSources([{ node: root }], value => current.push(value));
  while (next.take()) {}
  expect(current).toEqual([accepted.sign]);
  expect(current[0]).toBe(values[0]);
  expect(state.bodies).toBe(1);
  reader.close(); next.close();
});

it("reaches an untouched original lower root after losing the last native rank witness", () => {
  const input: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0, eligible = 0, providerFolds = 0, publications = 0;
  const state = { classify: 0, compose: 0, bodies: 0 };
  function born(sign: HpsgSign, score = sign.score): HpsgSign {
    sign.score = score;
    const order = { kind: "lexical" as const, index: ordinal++ };
    orders.set(sign, { created: order, first: order });
    return sign;
  }
  input.push(born(native(0, 1, 1), 20), born(native(0, 1, 2), 1), born(native(1, 2, 100), 1));
  const witness = born(native(0, 2, 0), 0);
  input.push(witness);
  const rank: HpsgNativeRankSource = {
    get bound() { return eligible ? 2 : undefined; },
    publish(previous, next) {
      publications++;
      if (previous && amount(previous) === 0) eligible--;
      if (next && amount(next) === 0) eligible++;
    }
  };
  const source: HpsgPhraseRule<object> = {
    id: "test.original-native-rank-loss", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        scoreIncrement: 0, evidenceIncrement: 0,
        memberFeatures(_context, signs, retain) {
          providerFolds++;
          for (const sign of signs) if (amount(sign) === 0) eligible++;
          const bound = rank.bound;
          retain?.(() => rank.bound === bound, rank);
          return bound;
        },
        memberCount: () => 1,
        featureBound: active => active.key === "left-low" || active.key === "pair-low" ? 1 : 2
      },
      classify(_context, sign, _identity, inputFeatures) {
        expect(inputFeatures).toBe(2);
        state.classify++;
        return sign.span.start === 0 && sign.span.end === 1
          ? { key: amount(sign) === 1 ? "left-high" : "left-low" }
          : sign.span.start === 1 && sign.span.end === 2 ? { key: "right" } : undefined;
      },
      daughterRoles: active => active.key === "left-high" || active.key === "left-low"
        ? { left: 1, right: 0 } : active.key === "right" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, l, r) {
        state.compose++;
        return r.key !== "right" ? undefined
          : l.key === "left-high" ? { key: "pair-high" }
          : l.key === "left-low" ? { key: "pair-low" } : undefined;
      }
    },
    combine(_context, l, r) {
      state.bodies++;
      const result = native(l.span.start, r.span.end, amount(l) + amount(r));
      result.score = l.score + r.score;
      return result;
    }
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] };
  const relations: ForestDaughterRelations<object> = new Map([
    [source, compileDaughterPlan(source, context)]
  ]);
  const forest = constraintForest(context, grammar, new Set([source]), input, 2,
    () => 0, orders, true, undefined, undefined, relations);
  let higher: ConstraintNode | undefined, lower: ConstraintNode | undefined;
  for (const node of forest.prepareBoundary(0, false)) {
    if (node.producer?.plan.production !== source || node.end !== 2 || node.nativeChoices) continue;
    if (node.active.key === "pair-high") higher = node;
    if (node.active.key === "pair-low") lower = node;
  }
  if (!higher || !lower) throw new TypeError("Missing distinct original rank-loss roots");
  const highEdge = higher.edges[0], lowEdge = lower.edges[0];
  const first: HpsgSign[] = [];
  forest.selectComplete(sign => {
    if (amount(sign) < 101) return false;
    first.push(sign);
    return true;
  }, () => first.length > 0);
  expect(first.map(amount)).toEqual([101]);
  expect(state).toEqual({ classify: 4, compose: 2, bodies: 1 });
  expect(lower.live?.length ?? 0).toBe(0);
  expect(rank.bound).toBe(2);
  const accepted = higher.live!.find(value => value.sign === first[0])!;
  const before = { ...forest.stats };
  for (let index = 0; index < 3; index++)
    Object.defineProperty(input, index, { get() { throw new TypeError("Re-read an unchanged original rank-loss input"); } });

  const excluded = born(native(0, 2, -1), -1);
  input[3] = excluded;
  forest.nativeChanged(witness, excluded, 3);
  const second: HpsgSign[] = [];
  forest.selectComplete(sign => {
    if (amount(sign) < 101) return false;
    second.push(sign);
    return true;
  }, () => rank.bound !== undefined && second.length > 0);
  expect(rank.bound).toBeUndefined();
  expect(second.map(amount)).toContain(102);
  expect(lower.live!.find(value => value.sign !== undefined && amount(value.sign) === 102)?.live).toBe(true);
  expect(accepted.live).toBe(true);
  expect(higher.live!.find(value => value.sign === first[0])).toBe(accepted);
  expect(state).toEqual({ classify: 5, compose: 2, bodies: 2 });
  expect(providerFolds).toBe(1);
  expect(publications).toBe(1);
  expect(higher.edges).toEqual([highEdge]);
  expect(lower.edges).toEqual([lowEdge]);
  expect(forest.stats.nodes).toBe(before.nodes);
  expect(forest.stats.edges).toBe(before.edges);

  const restored = born(native(0, 2, 0), 0);
  input[3] = restored;
  forest.nativeChanged(excluded, restored, 3);
  forest.selectComplete(() => true, () => false);
  expect(rank.bound).toBe(2);
  expect(publications).toBe(2);
  expect(providerFolds).toBe(1);
  expect(state).toEqual({ classify: 6, compose: 2, bodies: 2 });
  expect(higher.live!.find(value => value.sign === accepted.sign)).toBe(accepted);
});
