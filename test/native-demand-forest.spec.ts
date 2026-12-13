import { expect, it } from "vitest";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function sign(start: number, end: number, amount: number, score: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i)
  };
}

it.each([2, 16, 32])("retains %i cohorts instead of a Cartesian set of undemanded events", width => {
  const native: HpsgSign[] = [];
  for (let i = 0; i < width; i++) native.push(sign(0, 1, 100 * (i + 1), 1));
  native.push(sign(1, 2, 0, 1));
  for (let i = 0; i < width; i++) native.push(sign(2, 3, i + 1, 1));
  native.push(sign(3, 4, 0, 1), sign(4, 5, 4, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < native.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(native[index], { created: event, first: event });
  }
  const calls: string[] = [];
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.retained-finite-dependency",
    restricted: {
      nativeConstraintEdges: () => true,
      ranking: { memberFeatures: () => 5, memberCount: a => a.key === "ranked" ? 2 : 1,
        scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "word" }),
      compose: (_ctx, _left, _right, start, split, end) => {
        if (start === 0 && end === 5 && (split === 2 || split === 4))
          return { key: split === 2 ? "ranked" : "alternate" };
        if (start === 0 && split === 1 && end === 2 || start === 2 && split === 3 && end === 4 ||
            start === 2 && split === 4 && end === 5 || start === 0 && split === 2 && end === 4)
          return { key: "phrase" };
      }
    },
    combine(_ctx, left, right) {
      calls.push(left.span.start + "/" + left.span.end + "/" + right.span.end + ":" + right.synsem.head.dose?.value);
      const amount = left.synsem.head.dose!.value! + right.synsem.head.dose!.value!;
      return sign(left.span.start, right.span.end, amount, left.score + right.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 5, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  const complete: HpsgSign[] = [];
  forest.selectComplete(result => complete.push(result), upper => !!complete.length && upper.features < 10);
  expect(complete).toHaveLength(width * width);
  expect(calls.some(key => key.startsWith("0/2/4"))).toBe(false);
  expect(forest.stats.deferredCohorts).toBeGreaterThan(0);
  expect(forest.stats.deferredCohorts).toBeLessThanOrEqual(2 * width);
  expect(forest.stats.deferredCohortUpper).toBe(width * width);
  expect(forest.stats.deferredConstructions).toBe(0);
  const partial = () => calls.some(key => key.startsWith("0/2/4"));
  forest.selectFragments(partial);
  expect(calls.filter(key => key.startsWith("0/2/4"))).toHaveLength(1);
  expect(forest.stats.releasedConstructions).toBeLessThanOrEqual(2);
  forest.all();
  expect(calls.filter(key => key.startsWith("0/2/4"))).toHaveLength(width * width);
  expect(forest.stats.releasedConstructions).toBeGreaterThan(0);
});

it("keeps stable derivations but rechecks competition as support changes", () => {
  const high = sign(0, 1, 5, 9), low = sign(0, 1, 4, 3), right = sign(1, 2, 1, 2);
  const absent = sign(0, 1, 0, 4), variable = sign(0, 1, 2, 8);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, leaf] of [high, low, absent, variable, right].entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaf, { created: event, first: event });
  }
  let enabled = false, evaluations = 0, offers = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.staged-admission",
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: left => left !== variable,
      classify: () => ({ key: "word" }),
      compose: () => ({ key: "full" })
    },
    combine(_context, left, tail, accept) {
      if (left === absent || left === variable && !enabled) return;
      const result = sign(0, 2, left === variable ? 11 : 7, left.score + tail.score);
      if (left === low) evaluations++;
      const offer = (consumer: NonNullable<typeof accept>) => {
        if (left === low) offers++;
        return consumer(result.type, 0, 2, result.synsem, 2, result.score, 0) ? result : undefined;
      };
      if (!accept || offer(accept)) return result;
      accept.deferMother?.(offer);
    }
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [rule] };
  const retained: ForestDeductions<object> = new Map();
  function select(native: HpsgSign[]) {
    const forest = constraintForest(context, grammar, new Set([rule]), native, 2,
      (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders,
      true, undefined, undefined, undefined, undefined, retained);
    forest.all();
    return forest;
  }
  const first = select([high, low, absent, variable, right]);
  expect(first.output.map(value => value.score)).toEqual([11]);
  enabled = true;
  const second = select([low, absent, variable, right]);
  expect(second.output.map(value => value.score)).toEqual([5, 10]);
  const third = select([high, low, absent, variable, right]);
  expect(third.output.map(value => value.score)).toEqual([11, 10]);
  expect(third.stats.constructivePairs).toBe(1);
  expect(evaluations).toBe(1);
  expect(offers).toBe(2);
});

it("rechecks the live role and rank when a new daughter takes an old position", () => {
  const head = sign(0, 1, 1, 3), modifier = sign(1, 2, 2, 4), blocked = sign(0, 1, 3, 5);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, leaf] of [head, modifier, blocked].entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaf, { created: event, first: event });
  }
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.correlated-roles",
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: () => true,
      ranking: { memberFeatures: () => 5, memberCount: a => a.key === "full" ? 2 : 1,
        scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, leaf) => ({ key: leaf === head ? "head" : leaf === modifier ? "modifier" : "other" }),
      daughterRoles: term => ({ left: term.key === "head" ? 1 : 0, right: term.key === "modifier" ? 1 : 0 }),
      compose: () => ({ key: "full" })
    },
    combine(_context, left, right) {
      if (left === head && right === modifier) return sign(0, 2, 3, left.score + right.score);
    }
  };
  const context = {}, retained: ForestDeductions<object> = new Map();
  function expand(native: HpsgSign[]) {
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      native, 2, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score,
      orders, true, undefined, undefined, undefined, undefined, retained);
    forest.selectComplete(() => {}, () => false);
    forest.all();
    return forest.output.map(value => value.score);
  }
  expect(expand([head, modifier])).toEqual([7]);
  expect(expand([blocked, modifier])).toEqual([]);
  expect(expand([blocked, head, modifier])).toEqual([7]);
});

it("retains a slot's first priority until its replacement meets the bound", () => {
  const native = [
    sign(0, 1, 11, 1), sign(0, 1, 22, 1), sign(0, 1, 11, 2),
    sign(0, 1, 11, 4), sign(0, 1, 33, 4), sign(1, 2, 0, 1)
  ];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, value] of native.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  }
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.improving-slot",
    restricted: {
      nativeConstraintEdges: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0,
        sharedSources: () => [] },
      classify: () => ({ key: "word" }),
      compose: () => ({ key: "group" })
    },
    combine(_context, a, b) {
      return sign(0, 2, a.synsem.head.dose!.value!, a.score + b.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 2, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  const earliest: number[] = [];
  forest.selectComplete(() => {}, ({ first }) => {
    if (first.kind === "phrase" && first.owner.kind === "lexical") earliest.push(first.owner.index);
    return false;
  });
  // Slot 11 competes at index 0 through its first improvement. At its
  // maximum score it cedes priority to the still improvable slot 22.
  expect(earliest).toEqual([0, 0, 0, 0, 1]);
  expect(forest.output.map(s => [s.synsem.head.dose!.value, s.score])).toEqual([[11, 5], [22, 2], [33, 5]]);
});
