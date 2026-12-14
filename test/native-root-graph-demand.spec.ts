import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgActiveConstraint, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

interface Count extends HpsgActiveConstraint { count: number }
function sign(start: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: start + 1 };
  return {
    type: "word-sign", span: { start, end: start + 1 }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: 1, evidence: [],
    consumedTokenIndices: [start]
  };
}
function ordersFor(native: HpsgSign[]) {
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  native.forEach((value, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  });
  return orders;
}
function sequence(first: number, calls: string[], bounded = true, ranked = true): HpsgPhraseRule<object> {
  const rule: HpsgPhraseRule<object> = {
    id: "test.source-sequence", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value): Count | undefined =>
        value.span.start >= first ? { key: "leaf", count: 1 } : undefined,
      daughterRoles: active => ({ left: 1, right: active.key === "leaf" ? 1 : 0 }),
      constructedRoles: bounded ? (_context, producer) =>
        producer === rule.restricted ? { left: 1, right: 0 } : { left: 0, right: 0 } : undefined,
      project: () => undefined,
      ranking: ranked ? { memberFeatures: () => 1, memberCount: active => (active as Count).count,
        scoreIncrement: 0, evidenceIncrement: 0 } : undefined,
      compose(_context, left, right, start, split, end): Count | undefined {
        calls.push(start + "/" + split + "/" + end);
        if (right.key !== "leaf") return;
        return { key: "group", count: (left as Count).count + (right as Count).count };
      }
    },
    combine: () => undefined
  };
  return rule;
}
function emptyReceiver(): HpsgPhraseRule<object> {
  return {
    id: "test.empty-receiver", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true, classify: () => undefined, compose: () => undefined,
      daughterRoles: () => ({ left: 0, right: 0 }),
      constructedRoles: () => ({ left: 0, right: 0 }), project: () => undefined
    }, combine: () => undefined
  };
}
function build(native: HpsgSign[], rules: HpsgPhraseRule<object>[]) {
  return constraintForest({}, { lexicalRules: [], phraseRules: rules }, new Set(rules),
    native, native.length, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score,
    ordersFor(native), true);
}

it.each([2, 4, 8])("requests only complete-prefix incidences for %i independent native leaves", width => {
  const calls: string[] = [], native = Array.from({ length: width }, (_, i) => sign(i));
  const forest = build(native, [sequence(0, calls), emptyReceiver()]);
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "0/" + (i + 1) + "/" + (i + 2)));
  expect(forest.stats.filteringPairs).toBe(width - 1);
  expect(forest.stats.roleMatches).toBe(2 * width - 3);
  expect(forest.stats.nodes).toBe(width - 1);
  expect(forest.completeInterfaces).toBe(true);
});

it("keeps unknown constructed roles open instead of inferring them from native roles", () => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const forest = build(native, [sequence(0, calls, false), emptyReceiver()]);
  expect(calls).toHaveLength(6);
  expect(forest.stats.nodes).toBe(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("1/3/4");
});

it("propagates the receiving goal to the foreign source's actual nonzero start", () => {
  const calls: string[] = [], received: string[] = [], native = [0, 1, 2, 3].map(sign);
  const source = sequence(1, calls);
  const receiver: HpsgPhraseRule<object> = {
    id: "test.foreign-right", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value) => value === native[0] ? { key: "head" } : undefined,
      daughterRoles: active => ({ left: active.key === "head" ? 1 : 0, right: active.key === "tail" ? 1 : 0 }),
      constructedRoles: (_context, producer) => ({ left: 0, right: producer === source.restricted ? 1 : 0 }),
      project: (_context, producer, active) =>
        producer === source.restricted && active.key === "group" ? { key: "tail" } : undefined,
      compose(_context, left, right, start, split, end) {
        received.push(start + "/" + split + "/" + end);
        return left.key === "head" && right.key === "tail" ? { key: "complete" } : undefined;
      }
    }, combine: () => undefined
  };
  const forest = build(native, [source, receiver]);
  expect(calls).toEqual(["1/2/3", "1/3/4"]);
  expect(received).toEqual(["0/1/4"]);
  expect(forest.stats.nodes).toBe(3);
  expect(forest.completeInterfaces).toBe(true);
});

it("reopens deferred native incidences once for later fragments in the same carrier", () => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const forest = build(native, [sequence(0, calls), emptyReceiver()]);
  expect(calls).toHaveLength(3);
  forest.selectFragments(() => true);
  expect(calls).toHaveLength(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("1/3/4");
  expect(forest.stats.nodes).toBe(6);
  forest.selectFragments(() => true);
  expect(calls).toHaveLength(6);
});

it.each([2, 4, 8])("uses the same prefix graph for an unranked single producer with %i leaves", width => {
  const calls: string[] = [], native = Array.from({ length: width }, (_, i) => sign(i));
  const forest = build(native, [sequence(0, calls, true, false)]);
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "0/" + (i + 1) + "/" + (i + 2)));
  expect(forest.stats.filteringPairs).toBe(width - 1);
  expect(forest.stats.roleMatches).toBe(2 * width - 3);
  expect(forest.stats.nodes).toBe(width - 1);
  expect(forest.completeInterfaces).toBe(true);
});

it.each([false, true])("keeps absent native roles conservative beside a bounded receiver (constructed bound %s)", bounded => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const source = sequence(0, calls, bounded, false);
  delete source.restricted!.daughterRoles;
  const forest = build(native, [source, emptyReceiver()]);
  expect(forest.completeInterfaces).toBe(true);
  expect(forest.stats.nodes).toBe(bounded ? 3 : 6);
  expect(calls).toContain("0/1/2");
  expect(calls).toContain("0/2/3");
  expect(calls).toContain("0/3/4");
  forest.selectComplete(() => {}, () => false);
  forest.selectFragments(() => true);
  expect(forest.stats.nodes).toBe(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("1/3/4");
  expect(new Set(calls).size).toBe(calls.length);
  const once = calls.slice();
  forest.selectFragments(() => true);
  expect(calls).toEqual(once);
});
