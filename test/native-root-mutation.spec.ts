import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function sign(start: number, end: number, amount: number, score: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, index) => start + index) };
}
const amount = (value: HpsgSign) => value.synsem.head.dose!.value!;

function fixture(initial: "empty" | "one" | "two") {
  const input = initial === "empty" ? [] : [sign(0, 1, 1, initial === "two" ? 10 : 1)];
  if (initial === "two") input.push(sign(0, 1, 10, 3));
  input.push(sign(1, 2, 100, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0;
  function born(value: HpsgSign) {
    const event = { kind: "lexical" as const, index: ordinal++ };
    orders.set(value, { created: event, first: event });
  }
  input.forEach(born);
  const calls = { classify: 0, compose: 0, bodies: 0 };
  const rule: HpsgPhraseRule<object> = {
    id: "test.original-root-arrival", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _input, retain) { retain?.(() => true); return 1; },
        memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0
      },
      classify(_context, value) {
        calls.classify++;
        return { key: amount(value) >= 100 ? "tail" : amount(value) >= 10 ? "b" : "a" };
      },
      daughterRoles: active => active.key === "tail" ? { left: 0, right: 1 }
        : active.key === "a" || active.key === "b" ? { left: 1, right: 0 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        calls.compose++;
        return (left.key === "a" || left.key === "b") && right.key === "tail"
          ? { key: "root:" + left.key } : undefined;
      }
    },
    combine(_context, left, right) {
      calls.bodies++;
      return sign(left.span.start, right.span.end, amount(left) + amount(right), left.score + right.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    input, 2, () => 0, orders, true);
  function append(value: number, score: number) {
    const next = sign(0, 1, value, score);
    born(next);
    input.push(next);
    forest.nativeChanged(undefined, next);
    return next;
  }
  function choose(incumbent?: HpsgSign, observed?: number[]) {
    let best = incumbent;
    forest.selectComplete(value => {
      if (!best || value.score > best.score) best = value;
    }, upper => {
      observed?.push(upper.score);
      return !!best && upper.score <= best.score;
    });
    return best;
  }
  function roots() {
    return [...forest.prepareBoundary(0, false)].filter(node =>
      node.start === 0 && node.end === 2 && !node.nativeChoices);
  }
  return { forest, calls, append, choose, roots };
}

it("enrolls the first complete root after its original complete demand was empty", () => {
  const f = fixture("empty");
  expect(f.choose()).toBeUndefined();
  expect(f.roots()).toHaveLength(0);
  const classified = f.calls.classify;
  f.append(10, 10);
  const result = f.choose();
  expect(result?.score).toBe(11);
  expect(result && amount(result)).toBe(110);
  expect(f.roots()).toHaveLength(1);
  expect(f.calls.classify - classified).toBe(1);
  expect(f.calls.bodies).toBe(1);
});

it("orders a newly higher root after an earlier selection while retaining its original sibling", () => {
  const f = fixture("one"), first = f.choose()!;
  expect(first.score).toBe(2);
  const original = f.roots()[0], edge = original.edges[0];
  const classified = f.calls.classify, composed = f.calls.compose;
  f.append(10, 10);
  const result = f.choose(first)!;
  expect(result.score).toBe(11);
  expect(amount(result)).toBe(110);
  const roots = f.roots();
  expect(roots).toHaveLength(2);
  expect(roots).toContain(original);
  expect(original.edges).toEqual([edge]);
  expect(f.calls.classify - classified).toBe(1);
  expect(f.calls.compose - composed).toBe(1);
  expect(f.calls.bodies).toBe(2);
  const retained: HpsgSign[] = [];
  const reader = f.forest.requestSources([{ node: original }], value => retained.push(value));
  while (reader.take()) {}
  expect(retained).toEqual([first]);
  expect(retained[0]).toBe(first);
  expect(f.calls.bodies).toBe(2);
  reader.close();
});

it("renews only an affected pending root tier when its same-cell native bound overtakes the winner", () => {
  const f = fixture("two"), first = f.choose()!;
  expect(first.score).toBe(11);
  expect(f.calls.bodies).toBe(1);
  const originalRoots = f.roots(), pending = originalRoots.find(node => node.active.key === "root:b")!;
  expect(pending.bound?.score).toBe(4);
  expect(pending.live?.filter(value => value.live) ?? []).toEqual([]);
  const edge = pending.edges[0], native = edge.left, choices = native.nativeChoices!;
  const classified = f.calls.classify, composed = f.calls.compose;
  const next = f.append(20, 20), bounds: number[] = [];
  const result = f.choose(first, bounds)!;
  expect(result.score).toBe(21);
  expect(amount(result)).toBe(120);
  expect(bounds).toContain(21);
  expect(bounds).not.toContain(4);
  expect(pending.bound?.score).toBe(21);
  expect(f.roots()).toEqual(originalRoots);
  expect(pending.edges).toEqual([edge]);
  expect(native.nativeChoices).toBe(choices);
  expect(choices).toHaveLength(2);
  expect(choices[1]).toBe(next);
  expect(f.calls.classify - classified).toBe(1);
  expect(f.calls.compose).toBe(composed);
  // The newly requested original source still offers both real alternatives
  // in their original agenda order; the lower one was never constructed before.
  expect(f.calls.bodies).toBe(3);
});


it("keeps the original leading source for raw entry after its requested bound grows", () => {
  const f = fixture("two"), first = f.choose()!;
  expect(first.score).toBe(11);
  const roots = f.roots(), leading = roots.find(node => node.active.key === "root:a")!;
  const pending = roots.find(node => node.active.key === "root:b")!;
  expect(pending.edges[0].left.nativeDemanded).not.toBe(true);
  expect(leading.rootRankChanged).toBeTypeOf("function");
  // This changes an already-requested root. Its rank owner must update the
  // leading raw source without issuing its owned Work again.
  f.append(2, 20);
  expect(f.roots()).toEqual(roots);
  expect(leading.bound?.score).toBe(21);
  expect(leading.rootRankChanged).toBeTypeOf("function");
  const queued = f.forest.stats.queuedConstructions;
  f.forest.selectFragments(() => true);
  expect(pending.edges[0].left.nativeDemanded).not.toBe(true);
  expect(pending.live?.filter(value => value.live) ?? []).toEqual([]);
  expect(f.forest.stats.queuedConstructions).toBe(queued);
  expect(f.calls.bodies).toBe(1);
  expect(leading.bound?.score).toBe(21);
});
