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
        // The complete proposal lets a losing derivation defer its
        // construction and compete again when the earlier support leaves.
        return consumer(result.type, 0, 2, result.synsem, 2, result.score, 0, undefined, result, result)
          ? result : undefined;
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

it("keeps distinct warnings when a rule offers a mother before publishing its traits", () => {
  const high = sign(0, 1, 5, 9), low = sign(0, 1, 4, 3), right = sign(1, 2, 1, 2);
  const native = [high, low, right];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  native.forEach((leaf, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(leaf, { created: event, first: event });
  });
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive", id: "test.late-warning",
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      classify: () => ({ key: "word" }), compose: () => ({ key: "full" })
    },
    combine(_context, left, tail, accept) {
      const result = sign(0, 2, 7, left.score + tail.score);
      // No proposal metadata is available until after this call.
      if (accept && !accept(result.type, 0, 2, result.synsem, 2, result.score, 0)) return;
      if (left === low) result.warnings = ["unresolved"];
      return result;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]), native, 2,
    (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  forest.all();
  expect(forest.output.map(s => [s.score, s.warnings])).toEqual([[11, undefined], [5, ["unresolved"]]]);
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

it.each([true, false])("respects native-only right operands in admission order (right first %s)", rightFirst => {
  const left = [sign(0, 1, 10, 1), sign(0, 1, 20, 1), sign(1, 2, 0, 1)];
  const right = [1, 2, 3, 4, 5].map(n => sign(2, 3, n, 1)).concat(sign(3, 4, 0, 1));
  const head = sign(0, 2, 90, 2);
  const native = (rightFirst ? right.concat(left) : left.concat(right)).concat(head);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  native.forEach((value, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  });
  const amount = (s: HpsgSign) => s.synsem.head.dose!.value!;
  const restricted = (s: HpsgSign) => s.span.start === 2 && amount(s) % 2 === 0;
  const visits: number[] = [];
  let blocked = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.native-predecessor",
    daughterRelation: () => ({
      left: s => s, right: s => s,
      admits(a, b) {
        const previous = a as HpsgSign, next = b as HpsgSign;
        if (previous !== head && previous.span.start === 0 && previous.span.end === 2 &&
            next.span.end === 4 && restricted(next)) blocked++;
        return true;
      }
    }),
    restricted: {
      nativeConstraintEdges: () => true, needsNativeLeft: restricted,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "word" }),
      compose(_context, _left, _right, start, split, end) {
        if (start === 0 && split === 1 && end === 2 || start === 2 && split === 3 && end === 4 ||
            start === 0 && split === 2 && end === 4) return { key: "phrase" };
      }
    },
    combine(_context, a, b) {
      const value = amount(a) + amount(b);
      if (!a.span.start && b.span.end === 4) visits.push(value);
      return sign(a.span.start, b.span.end, value, a.score + b.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 4, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  forest.all();
  const expected = [91, 92, 93, 94, 95].concat(rightFirst ? [11, 21, 13, 23, 15, 25] : [11, 13, 15, 21, 23, 25]);
  expect(visits).toEqual(expected);
  expect(forest.output.filter(s => !s.span.start && s.span.end === 4).map(amount)).toEqual(expected);
  expect(blocked).toBe(0);
});

it.each([false, true])("delivers only observed port pairs before composition (ranked %s)", ranked => {
  const head = {}, even = {}, odd = {}, tail = {};
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const rejected: ForestDeductions<object> = new Map();
  let visited = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "join",
    id: "test.staged-negative-port",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({
      left: value => value.span.start ? value : value.synsem.head.dose!.value! % 2 ? odd : even,
      right: value => !value.span.start ? value : value.synsem.head.dose!.value! % 2 ? head : tail
    }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: ranked ? { memberFeatures: () => 1, memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0 } : undefined,
      classify: () => ({ key: "word" }), compose: () => ({ key: "phrase" })
    },
    combine() { visited++; return undefined; }
  };
  const context = {};
  function exercise(n: number, m: number, partial: boolean, reverse: boolean) {
    const left = Array.from({ length: n }, (_, i) => sign(0, 1, i, 1));
    const right = Array.from({ length: m }, (_, i) => sign(1, 2, i, 1));
    const leaves = reverse ? right.concat(left) : left.concat(right);
    for (const [index, leaf] of leaves.entries()) {
      const event = { kind: "lexical" as const, index };
      orders.set(leaf, { first: event, created: event });
    }
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      leaves, partial ? 3 : 2, () => 0, orders, ranked, undefined, undefined, undefined, undefined, rejected);
    forest.selectComplete(() => {}, () => false);
    forest.all();
    const observable = Math.min(2, n) * Math.min(2, m);
    expect(forest.stats.queuedConstructions).toBeLessThanOrEqual(observable);
    expect(forest.stats.roleMatches + forest.stats.actualFilteringPairs).toBeLessThanOrEqual(observable);
    expect(forest.output).toHaveLength(0);
    return forest.stats.constructivePairs;
  }
  for (const n of [1, 2, 4, 8, 16, 32]) {
    exercise(n, n, false, false);
    expect(visited).toBe(n === 1 ? 1 : 4);
    expect(exercise(n, 1, true, true)).toBe(0);
    expect(exercise(1, n, false, true)).toBe(0);
    expect(exercise(n, n, true, false)).toBe(0);
  }
});

it.each([false, true])("preserves a still supported port when a higher score retires its first proof (ranked %s)", ranked => {
  const low = {}, high = {};
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const leaves = [sign(0, 1, 1, 1), sign(0, 1, 2, 1), sign(0, 1, 1, 4), sign(1, 2, 0, 1), sign(2, 3, 0, 1)];
  for (const [index, leaf] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaf, { first: event, created: event });
  }
  const witnesses: number[] = [];
  const rule: HpsgPhraseRule<object> = {
    admission: "join",
    id: "test.supported-state-retirement",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({
      left: value => !value.span.start && value.span.end === 2 ? value.score === 2 ? low : high : value,
      right: value => value
    }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: ranked ? { memberFeatures: () => 1, memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0 } : undefined,
      classify: () => ({ key: "leaf" }),
      compose: (_context, _a, _b, start, _split, end) => !start ? { key: end === 2 ? "body" : "goal" } : undefined
    },
    combine(_context, left, right) {
      if (right.span.end === 2) return sign(0, 2, left.synsem.head.dose!.value!, left.score + right.score);
      if (left.score !== 2) return;
      witnesses.push(left.synsem.head.dose!.value!);
      return sign(0, 3, 9, 3);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 3, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, ranked);
  forest.all();
  expect(witnesses).toEqual([2]);
  expect(forest.output.filter(value => value.span.end === 3)).toHaveLength(1);
});

it.each([1, 2, 3, 4, 8, 16, 32])("checks each observed signed proof pair before constructing its mother (width %i)", width => {
  const leftPort = {}, rightPort = {};
  const leaves = [sign(1, 2, 0, 1), sign(3, 4, 0, 1)];
  for (let i = 0; i < width; i++) leaves.push(sign(0, 1, i, 1), sign(2, 3, i, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, leaf] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaf, { first: event, created: event });
  }
  let comparisons = 0, constructed = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.closed-proof-ports",
    daughterRelation: () => ({
      left: x => x.span.end - x.span.start, right: x => x.span.end - x.span.start,
      admits(a, b) { if (a === 2 && b === 2) comparisons++; return true; }
    }),
    daughterPorts: () => ({
      left: x => x.span.start === 0 && x.span.end === 2 ? leftPort : x,
      right: x => x.span.start === 2 && x.span.end === 4 ? rightPort : x
    }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "word" }),
      compose(_context, _a, _b, start, split, end) {
        if (start === 0 && split === 1 && end === 2 || start === 2 && split === 3 && end === 4)
          return { key: "closed" };
        if (start === 0 && split === 2 && end === 4) return { key: "root" };
      }
    },
    combine(_context, left, right) {
      if (right.span.end - left.span.start === 4) { constructed++; return; }
      return sign(left.span.start, right.span.end, left.synsem.head.dose!.value!, left.score + right.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 4, () => 0, orders, true, undefined, undefined, undefined,
    { features: 1, ownedSource: 4, scope: { bodyEnd: 2, complete: 4 } });
  forest.selectComplete(() => {}, () => false, undefined, () => false);
  expect(constructed).toBe(1);
  expect(comparisons).toBe(1);
  expect(forest.output).toHaveLength(2 * width);
});

it("rechecks eligibility on a retained success and a closed negative query", () => {
  const left = sign(0, 1, 1, 1), right = sign(1, 2, 2, 1);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, leaf] of [left, right].entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaf, { first: event, created: event });
  }
  const ctx = {}, retained: ForestDeductions<object> = new Map();
  let active = false, made = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.live-root-guard",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      liveAdmits: () => !active,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }), compose: () => ({ key: "mother" }),
      daughterRoles: () => ({ left: 1, right: 1 })
    },
    combine() { made++; return sign(0, 2, 3, 2); }
  };
  function select(count: number) {
    const forest = constraintForest(ctx, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      [left, right], 2, () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.selectComplete(() => {}, () => false);
    expect(forest.output).toHaveLength(count);
    expect(forest.extendClosed?.()).toBe(true);
    return forest;
  }
  const admitted = select(1);
  active = true;
  expect(admitted.extendClosed?.()).toBe(false);
  const refused = select(0);
  active = false;
  expect(refused.extendClosed?.()).toBe(false);
  expect(select(1).output[0]).toBe(admitted.output[0]);
  expect(made).toBe(1);
});

it.each([1, 2, 4, 8, 16, 32])("ignores unrelated releases across %i observed guard decisions", width => {
  const terms: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  function add(term: HpsgSign) {
    const event = { kind: "lexical" as const, index: terms.length };
    orders.set(term, { first: event, created: event });
    terms.push(term);
  }
  for (let i = 1; i <= width; i++) add(sign(0, 1, i, 1));
  add(sign(1, 2, 0, 1));
  let checks = 0, selected = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.live-root-sources",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      liveAdmits(_context, left) { checks++; return left.synsem.head.dose!.value !== selected; },
      unchangedAdmission() {
        const prior = selected;
        return () => selected === prior;
      },
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, term) => term.score ? { key: "leaf" } : undefined,
      compose: () => ({ key: "mother" }), daughterRoles: () => ({ left: 1, right: 1 })
    },
    combine: () => undefined
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    terms, 2, () => 0, orders, true, undefined, undefined, undefined, undefined, new Map());
  forest.selectComplete(() => {}, () => false);
  expect(checks).toBe(width);
  for (let i = 0; i < width; i++) {
    add(sign(0, 1, i, 0));
    expect(forest.extendClosed?.()).toBe(true);
  }
  expect(checks).toBe(width);
  selected = width;
  expect(forest.extendClosed?.()).toBe(false);
});
