import { originalRankReceipt } from "./helpers/original-rank-receipt";
import { expect, it } from "vitest";
import { NativePostingOrder } from "../src/hpsg/native-demand";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgActiveConstraint, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { compareAgendaOrder, pairAgendaOrder, RELEASE_PHASE, type AgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";

interface SpanConstraint extends HpsgActiveConstraint { start: number; end: number }

function sign(start: number, end: number, amount: number, score: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i)
  };
}

// Separate the wide supported fragment from many shorter readings.
// A missing lexical span disconnects the first pair of components.
// With continuous lexical coverage it is the actual production that
// excludes the cross-boundary combination.
it.each([{ gap: false, width: 4 }, ...[1, 2, 4, 8, 16, 32].map(width => ({ gap: true, width }))])(
  "demands the longest supported fragment first (gap $gap, width $width)", ({ gap, width }) => {
  const left = gap ? 4 : 3, limit = left + 2;
  const leaves = [sign(0, 1, 1, 1), sign(1, 2, 2, 1), sign(2, 3, 3, 1)];
  for (let i = 0; i < width; i++) {
    leaves.push(sign(left, left + 1, 100 * (i + 1), 1), sign(left + 1, limit, i + 1, 1));
  }
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created: event, first: event });
  }
  const pairs: string[] = [];
  let shortJoins = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.fragment-order",
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => ({ left: 1, right: active.key === "leaf" ? 1 : 0 }),
      constructedRoles: (_context, producer) => producer === rule.restricted
        ? { left: 1, right: 0 } : { left: 0, right: 0 },
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }),
      compose: (_context, _left, _right, start, split, end) => {
        if (start === left && end === limit) shortJoins++;
        if (start === left && end === limit || start === 0 && split === end - 1 && end <= 3)
          return { key: "group" };
      }
    },
    combine(_context, a, b) {
      const amount = a.synsem.head.dose!.value! + b.synsem.head.dose!.value!;
      pairs.push(a.span.start + "/" + b.span.end + "/" + amount);
      return sign(a.span.start, b.span.end, amount, a.score + b.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, limit, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  forest.selectComplete(() => { throw new Error("Unexpected complete reading"); }, () => false);
  let selected = 0;
  forest.selectFragments(upper => selected > upper, (values, i) => {
    selected = Math.max(selected, values[i].consumedTokenIndices.length);
  });
  expect(selected).toBe(3);
  if (gap) expect(shortJoins).toBe(0);
  expect(pairs).toEqual(["0/2/3", "0/3/6"]);
  // A stopping witness now leaves original source goals unopened,
  // before those lower fragments have any constructed graph keys.
  expect(forest.stats.skippedFragmentGoals).toBeGreaterThan(0);
  if (width <= 4) {
    forest.all();
    // One declared interface tuple supports every distinct native pair below.
    expect(shortJoins).toBe(1);
    expect(pairs).toHaveLength(2 + width * width);
    expect(new Set(pairs).size).toBe(2 + width * width);
  }
});

it("preserves discovery order of tied short mothers after both wider components", () => {
  // Parents can only add a lexical right daughter. The last two leaves
  // in each component also support a shorter, independently demanded pair.
  const leaves = [0, 1, 2, 5, 6, 7, 8].map(i => sign(i, i + 1, i, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, value] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  }
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.fragment-ties",
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => ({ left: 1, right: active.key === "leaf" ? 1 : 0 }),
      constructedRoles: (_context, producer) => producer === rule.restricted
        ? { left: 1, right: 0 } : { left: 0, right: 0 },
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }),
      compose: (_, _left, right, start) => {
        if (right.key === "leaf" && (start === 0 || start === 5 || start === 1 || start === 7))
          return { key: "group" };
      }
    },
    combine(_, left, right) {
      return sign(left.span.start, right.span.end, 1, left.score + right.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 9, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  forest.selectFragments(upper => upper < 4);
  expect(forest.output.map(s => s.span.start)).toEqual([5, 5, 5]);
  forest.all();
  expect(forest.output.map(s => s.span.start)).toEqual([5, 5, 5, 0, 0, 1, 7]);
});

it.each(["declined", "absent", "continuation"])("reuses immutable daughters after %s", mode => {
  const leaves = [sign(0, 1, 1, 1), sign(1, 2, 2, 1)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, value] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  }
  let calls = 0, witnesses = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.immutable-rank",
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: () => true,
      prepareContinuation: () => mode === "continuation" ? () => false : undefined,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, value): SpanConstraint =>
        ({ key: "word", start: value.span.start, end: value.span.end }),
      daughterRoles(active) {
        const span = active as SpanConstraint;
        return { left: span.start === 0 && span.end === 1 ? 1 : 0,
          right: span.start === 1 && span.end === 2 ? 1 : 0 };
      },
      compose: (_context, _left, _right, start, _split, end): SpanConstraint =>
        ({ key: "group", start, end })
    },
    combine() {
      calls++;
      if (mode !== "absent") return sign(0, 2, 3, 2);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 2, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true,
    undefined, undefined, undefined, mode === "continuation" ? undefined :
      originalRankReceipt(rule, leaves, { features: 1, ownedSource: 2, scope: { bodyEnd: 2, complete: 2 } }));
  const complete: HpsgSign[] = [];
  forest.selectComplete(value => complete.push(value), () => false, undefined, () => {
    witnesses++;
    return false;
  });
  expect(witnesses).toBe(mode === "declined" ? 1 : 0);
  expect(complete).toHaveLength(mode === "declined" ? 1 : 0);
  forest.all();
  expect(forest.output).toHaveLength(mode === "absent" ? 0 : 1);
  expect(calls).toBe(1);
  expect(forest.stats.constructivePairs).toBe(1);
});

it("orders each live posting prefix across late lexical and phrase arrivals", () => {
  const lexical: AgendaOrder[] = [2, 0, 3, 1].map(index => ({ kind: "lexical", index }));
  const release: AgendaOrder = { kind: "phrase", owner: lexical[0], partner: lexical[1],
    phase: RELEASE_PHASE, serial: 0, rule: 0 };
  const first = pairAgendaOrder(lexical[1], lexical[2], 2);
  const last = pairAgendaOrder(lexical[2], release, 1);
  const rows = [last, lexical[1], first, lexical[3], release, lexical[0], lexical[2],
    pairAgendaOrder(first, release, 0), pairAgendaOrder(first, last, 3)];
  const index = new NativePostingOrder<AgendaOrder>(event => event);
  for (const fixed of rows) for (const left of [false, true]) {
    const pair = (neighbor: AgendaOrder) => left ? pairAgendaOrder(neighbor, fixed, 0) : pairAgendaOrder(fixed, neighbor, 0);
    for (const through of [1, 3, 2, 7, 5, rows.length]) {
      const seen: AgendaOrder[] = [];
      index.visit(fixed, rows, through, (group, from, end) => {
        const ordered = group.slice(from, end).map(pair);
        for (let i = 1; i < ordered.length; i++) expect(compareAgendaOrder(ordered[i - 1], ordered[i])).toBeLessThanOrEqual(0);
        seen.push(...ordered);
      });
      expect(seen.sort(compareAgendaOrder)).toEqual(rows.slice(0, through).map(pair).sort(compareAgendaOrder));
    }
  }
});

it.each([1, 2, 4, 8, 16, 32])("queues only demanded live pairing heads at width %i", width => {
  const leaves: HpsgSign[] = [];
  for (let i = 1; i <= width; i++) leaves.push(sign(0, 1, 100 * i, 1));
  leaves.push(sign(1, 2, 0, 1));
  for (let i = 1; i <= width; i++) leaves.push(sign(2, 3, i, 1));
  leaves.push(sign(3, 4, 0, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, value] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  }
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.ordered-pairing",
    restricted: {
      nativeConstraintEdges: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, value): SpanConstraint =>
        ({ key: "word", start: value.span.start, end: value.span.end }),
      daughterRoles(active) {
        const span = active as SpanConstraint;
        // The three original compose equations have separate receiving roles.
        let left = 0, right = 0;
        if (span.start === 0 && span.end === 1) left = 1;
        else if (span.start === 1 && span.end === 2) right = 1;
        else if (span.start === 2 && span.end === 3) left = 2;
        else if (span.start === 3 && span.end === 4) right = 2;
        else if (span.start === 0 && span.end === 2) left = 4;
        else if (span.start === 2 && span.end === 4) right = 4;
        return { left, right };
      },
      compose: (_context, _l, _r, start, split, end): SpanConstraint | undefined => {
        if (start === 0 && split === 1 && end === 2 || start === 2 && split === 3 && end === 4 ||
            start === 0 && split === 2 && end === 4) return { key: "group", start, end };
      }
    },
    combine(_context, a, b) {
      return sign(a.span.start, b.span.end, a.synsem.head.dose!.value! + b.synsem.head.dose!.value!, a.score + b.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 4, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  const seen: HpsgSign[] = [];
  forest.selectComplete(s => seen.push(s), b => !!seen.length && seen[0].score === b.score &&
    compareAgendaOrder(orders.get(seen[0])!.first, b.first) <= 0);
  expect(seen).toHaveLength(1);
  expect(seen[0].synsem.head.dose!.value).toBe(101);
  expect(forest.stats.queuedConstructions).toBeLessThanOrEqual(3 * width + 1);
  if (width <= 4) {
    forest.all();
    const combinations = forest.output.filter(sign => sign.consumedTokenIndices.length === 4);
    expect(new Set(combinations.map(sign => sign.synsem.head.dose!.value)).size).toBe(width * width);
    expect(forest.stats.constructivePairs).toBe(2 * width + width * width);
  }
});

it("extends active support without admitting unrelated lexical fragments", () => {
  const leaves = [sign(0, 1, 10, 1), sign(1, 3, 20, 1), sign(1, 2, 5, 1)];
  for (let i = 0; i < 90; i++) leaves.push(sign(1, 2, 100 + i, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, value] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  }
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.partial-support",
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => active.key === "isolated" ? { left: 0, right: 0 } : { left: 1, right: 1 },
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, leaf) => ({ key: leaf.synsem.head.dose!.value! >= 100 ? "isolated" : "active" }),
      compose: () => ({ key: "group" })
    },
    combine(_context, a, b) {
      if (b.span.end === 3) return;
      return sign(a.span.start, b.span.end, a.synsem.head.dose!.value! + b.synsem.head.dose!.value!, a.score + b.score);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 3, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  forest.selectComplete(() => { throw new Error("Unexpected complete reading"); }, () => false);
  expect(forest.stats.constructivePairs).toBe(1);
  forest.all();
  expect(forest.stats.constructivePairs).toBe(2);
  expect(forest.stats.fragmentKeys).toBe(2);
  expect(forest.stats.releasedLeaves).toBe(1);
  expect(forest.output.map(s => s.synsem.head.dose!.value)).toEqual([15]);
});

function joinRoleLeaves(leaves: HpsgSign[], hold = false) {
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, value] of leaves.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  }
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.multi-role",
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: () => true,
      prepareContinuation: () => hold ? () => false : undefined,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, leaf) => ({ key: leaf.span.start ? "right" :
        leaf.synsem.head.dose!.value! < 100 ? "shared" : "other" }),
      daughterRoles: node => node.key === "right" ? { left: 0, right: 6 } :
        { left: node.key === "shared" ? 6 : 1, right: 0 },
      compose: () => ({ key: "mother" })
    },
    combine(_context, left, right) {
      return sign(0, 2, left.synsem.head.dose!.value! + right.synsem.head.dose!.value!, 2);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 2, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  if (!hold) forest.all();
  return forest;
}

it.each([1, 2, 4, 8, 16, 32])("intersects role masks before examining %i incompatible neighbours", width => {
  const leaves: HpsgSign[] = [];
  for (let i = 0; i < width; i++) leaves.push(sign(0, 1, 100 + i, 1));
  // Both shared role bits address one interface pair. Every actual right
  // daughter still produces its own result below.
  leaves.push(sign(0, 1, 9, 1));
  for (let i = 0; i < width; i++) leaves.push(sign(1, 2, i, 1));
  const forest = joinRoleLeaves(leaves);
  expect(forest.output.map(s => s.synsem.head.dose!.value)).toEqual(Array.from({ length: width }, (_, i) => 9 + i));
  expect(forest.stats.roleMatches).toBe(1);
  expect(forest.stats.filteringPairs).toBe(1);
  expect(forest.stats.roleProbes).toBe(2);
  expect(forest.stats.roleEntries).toBe(3);
  expect(forest.stats.constructivePairs).toBe(width);
});

it("reads appended partners after both sides have already requested the split", () => {
  const left = (n: number) => sign(0, 1, n, 1);
  const right = (n: number) => sign(1, 2, n, 1);
  const forest = joinRoleLeaves([
    left(1), right(10), left(2), right(20), left(101), left(3), right(30)
  ]);
  const doses = forest.output.map(s => s.synsem.head.dose!.value!);
  expect(doses.sort((a, b) => a - b)).toEqual([11, 12, 13, 21, 22, 23, 31, 32, 33]);
  // Three actual choices on each side retain nine constructions under
  // one shared interface decision.
  expect(forest.stats.roleMatches).toBe(1);
  expect(forest.stats.filteringPairs).toBe(1);
  expect(forest.stats.constructivePairs).toBe(9);
});

it.each([1, 2, 4, 8, 16, 32, 96])("resumes a single head from %i pending continuations", width => {
  const leaves = [sign(0, 1, 9, 1)];
  for (let i = 0; i < width; i++) leaves.push(sign(1, 2, i, 1));
  const forest = joinRoleLeaves(leaves, true);
  forest.selectComplete(() => { throw new Error("Unclosed continuation"); }, () => false);
  expect(forest.stats.continuationDeferrals).toBe(width);
  const scheduled = forest.stats.queuedConstructions;
  const taken: HpsgSign[] = [];
  forest.selectFragments(() => taken.length > 0, (values, i) => taken.push(values[i]));
  expect(taken.map(s => s.synsem.head.dose!.value)).toEqual([9]);
  expect(forest.stats.releasedContinuations).toBe(1);
  expect(forest.stats.queuedConstructions).toBe(scheduled);
  forest.all();
  expect(forest.output.map(s => s.synsem.head.dose!.value)).toEqual(Array.from({ length: width }, (_, i) => 9 + i));
  expect(forest.stats.releasedContinuations).toBe(width);
  expect(forest.stats.constructivePairs).toBe(width);
});

// A missing score bound cannot certify a complete winner. A fragment
// reader can still stop after the first demanded proposal and resume.
it.each([1, 2, 4, 8, 16, 32])("reads unranked live postings at width %i in native order", width => {
  const lhs: HpsgSign[] = [], rhs: HpsgSign[] = [], blocked: HpsgSign[] = [];
  for (let i = 1; i <= width; i++) {
    lhs.push(sign(0, 1, 100 * i, 1));
    blocked.push(sign(0, 1, -i, 1));
    rhs.push(sign(1, 2, i, 1));
  }
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const all = [...lhs, ...blocked, ...rhs];
  for (const [i, value] of all.entries()) {
    const event = { kind: "lexical" as const, index: all.length - i };
    orders.set(value, { created: event, first: event });
  }
  let joined = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "exhaustive" as const,
    id: "test.hpsg.live-roles",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_ctx, value) => ({ key: value.synsem.head.dose!.value! < 0 ? "other" : "available" }),
      daughterRoles: active => ({ left: active.key === "other" ? 4 : 3, right: 3 }),
      compose(_ctx, left) {
        joined++;
        if (left.key === "other") throw new Error("Incompatible role reached composition");
        return { key: "phrase" };
      }
    },
    combine(_ctx, a, b) {
      return sign(0, 2, a.synsem.head.dose!.value! + b.synsem.head.dose!.value!, 2);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    all, 2, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true);
  const first: number[] = [];
  forest.selectFragments(() => first.length > 0, (slots, i) => first.push(slots[i].synsem.head.dose!.value!));
  expect(first).toEqual([101 * width]);
  expect(joined).toBe(1);
  expect(forest.stats.queuedConstructions).toBeLessThanOrEqual(width + 1);
  expect(forest.stats.roleProbes).toBeLessThanOrEqual(2);
  forest.all();
  const expected: { event: AgendaOrder; value: number }[] = [];
  for (const a of lhs) for (const b of rhs) {
    expected.push({ event: pairAgendaOrder(orders.get(a)!.created, orders.get(b)!.created, 0),
      value: a.synsem.head.dose!.value! + b.synsem.head.dose!.value! });
  }
  expected.sort((a, b) => compareAgendaOrder(a.event, b.event));
  expect(forest.output.map(s => s.synsem.head.dose!.value)).toEqual(expected.map(row => row.value));
  // Unranked demand keeps every actual ordered payload under the same
  // already-tested projected interface tuple.
  expect(joined).toBe(1);
});
