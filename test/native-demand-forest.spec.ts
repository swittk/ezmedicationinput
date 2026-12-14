import { compileDaughterPlan, DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { expect, it } from "vitest";
import type { HpsgChartProvisional } from "../src/hpsg/chart";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { compareAgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";

function sign(start: number, end: number, amount: number, score: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i)
  };
}

it.each([2, 16, 32])("keeps %i native choices structural until their source incidence is requested", width => {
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
  // Undemanded original edges retain source support without opening native rows.
  expect(forest.stats.deferredCohorts).toBe(0);
  expect(forest.stats.deferredCohortUpper).toBe(0);
  expect(forest.stats.deferredConstructions).toBe(0);
  const partial = () => calls.some(key => key.startsWith("0/2/4"));
  forest.selectFragments(partial);
  expect(calls.filter(key => key.startsWith("0/2/4"))).toHaveLength(1);
  expect(forest.stats.releasedConstructions).toBeLessThanOrEqual(2);
  forest.all();
  expect(calls.filter(key => key.startsWith("0/2/4"))).toHaveLength(width * width);
  // These later native pairs were first licensed by the explicit request.
  expect(forest.stats.releasedConstructions).toBe(0);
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
  expect(second.stats.retainedFailures).toBe(0);
  expect(second.stats.excludedPartners).toBe(1);
  expect(second.stats.retainedVisits).toBe(1);
  expect(second.stats.queuedConstructions).toBe(1);
  expect(third.stats.constructivePairs).toBe(1);
  expect(evaluations).toBe(1);
  expect(offers).toBe(2);
});

it("merges retained visits with a new partner and recomputes changed birth order", () => {
  const heads = Array.from({ length: 1031 }, (_, i) => sign(0, 1, i + 1, 1));
  const tail = sign(1, 2, 100, 1), fresh = sign(0, 1, 101, 1);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  function born(s: HpsgSign, index: number) {
    const event = { kind: "lexical" as const, index };
    orders.set(s, { first: event, created: event });
  }
  heads.forEach((s, i) => born(s, 2 * i));
  born(tail, 2100);
  born(fresh, 3);
  const ctx = {}, retained: ForestDeductions<object> = new Map();
  let hidden: HpsgSign | undefined, guards = 0;
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.ordered-visits",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: s => s, right: s => s }),
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      classify: () => ({ key: "word" }), compose: () => ({ key: "full" }),
      liveAdmits(_, left) { guards++; return left !== hidden; },
      unchangedAdmission() {
        const blocked = hidden;
        return () => hidden === blocked;
      }
    },
    combine: (_, left) => sign(0, 2, left.synsem.head.dose!.value!, 2)
  };
  function open(input: HpsgSign[], deductions?: ForestDeductions<object>) {
    return constraintForest(ctx, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      [...input, tail], 2, () => 0, orders, true, undefined, undefined, undefined, undefined, deductions);
  }
  function select(input: HpsgSign[], deductions?: ForestDeductions<object>) {
    const forest = open(input, deductions);
    forest.all();
    return { amounts: forest.output.map(s => s.synsem.head.dose!.value!), stats: forest.stats };
  }
  expect(select(heads, retained).amounts).toHaveLength(heads.length);
  expect(guards).toBe(heads.length);
  const repeated = select(heads, retained);
  expect(repeated.stats.retainedVisits).toBe(heads.length);
  expect(repeated.stats.queuedConstructions).toBe(0);
  expect(guards).toBe(heads.length);
  const current = [heads[96], heads[0], fresh, heads[63], heads[32], heads[1], heads[67], heads[31], heads[1024]];
  hidden = heads[32];
  born(heads[96], 2101);
  const changed = select(current, retained);
  expect(guards).toBe(heads.length + current.length);
  expect(changed.amounts).toEqual(select(current).amounts);
  expect(changed.amounts).not.toContain(33);
  expect(changed.stats.retainedVisits).toBe(7);
  expect(changed.stats.queuedConstructions).toBe(2);
  hidden = undefined;
  const restored = select(heads, retained);
  expect(restored.amounts).toEqual(select(heads).amounts);
  expect(restored.amounts).toContain(33);

  const pair = [heads[0], heads[1]], paused = open(pair, retained);
  const before = guards;
  paused.selectFragments(() => !!paused.output.length);
  expect(paused.output).toHaveLength(1);
  expect(guards).toBe(before);
  hidden = heads[1];
  paused.all();
  expect(paused.output).toHaveLength(1);
  expect(guards).toBe(before + 1);
  hidden = heads[0];
  expect(select(pair, retained).amounts).toEqual([2]);
  expect(guards).toBe(before + 3);
});

it("removes only proven dead ranked edges and restores a new arm before chaining", () => {
  const a = sign(0, 1, 1, 1), b = sign(1, 2, 0, 1), c = sign(2, 3, 0, 1), d = sign(3, 4, 0, 1);
  const longer = sign(0, 2, 2, 1), extra = sign(0, 1, 3, 1);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  [a, b, c, d, longer, extra].forEach((term, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(term, { created: event, first: event });
  });
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.live-arms",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }),
      compose: (_, _left, _right, start) => start === 0 ? { key: "stem" } : undefined
    },
    combine(_, left, right) {
      const dose = left.synsem.head.dose!.value!;
      if (right === c && dose === 1) return;
      return sign(0, right.span.end, dose, left.score + right.score);
    }
  };
  const ctx = {}, retained: ForestDeductions<object> = new Map();
  function visit(input: HpsgSign[]) {
    const forest = constraintForest(ctx, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      input, 4, () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.all();
    return { stats: forest.stats, full: forest.output.filter(x => x.span.end === 4)
      .map(x => x.synsem.head.dose!.value!).sort() };
  }
  const base = [a, b, c, d];
  expect(visit(base).full).toEqual([]);
  const denied = visit(base);
  // Rank still sees the three edges. Neither the failed step nor its
  // dependent can reach delivery, leaving exactly one live edge.
  expect(denied.stats.edges).toBe(3);
  expect(denied.stats.excludedEdges).toBe(2);
  expect(denied.stats.retainedVisits).toBe(1);
  expect(denied.stats.queuedConstructions).toBe(0);
  expect(denied.stats.retainedFailures).toBe(0);
  expect(denied.full).toEqual([]);
  expect(visit([...base, longer]).full).toEqual([2]);
  expect(visit([...base, extra]).full).toEqual([3]);
  expect(visit([...base, longer, extra]).full).toEqual([2, 3]);
  expect(visit(base).full).toEqual([]);
});

it.each([false, true])("skips shared failed partners and accepts a new witness (reverse %s)", reverse => {
  const terms: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  function add(i: number, value: number) {
    const start = reverse ? 2 - i : i;
    const term = sign(start, start + 1, value, 1);
    const event = { kind: "lexical" as const, index: terms.length };
    orders.set(term, { first: event, created: event });
    terms.push(term);
  }
  add(0, 1);
  add(0, 2);
  add(1, 0);
  for (let i = 0; i < 67; i++) add(2, i + 1);
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.failed-partners",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => {
      const ports = new Map<string, object>();
      function port(x: HpsgSign) {
        const key = x.span.start + "/" + x.span.end + "/" + x.synsem.head.dose!.value;
        let id = ports.get(key);
        if (!id) ports.set(key, id = {});
        return id;
      }
      return { left: port, right: port };
    },
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }),
      compose: (_, _a, _b, start, _split, end) =>
        (reverse ? end === 3 : start === 0) ? { key: "stem" } : undefined
    },
    combine(_, left, right) {
      const head = reverse ? right : left, tail = reverse ? left : right;
      const dose = head.synsem.head.dose!.value!, extra = tail.synsem.head.dose!.value!;
      if (extra && dose < 3 && extra <= 67) return;
      return sign(left.span.start, right.span.end, 100 * extra + dose, left.score + right.score);
    }
  };
  const ctx = {}, retained: ForestDeductions<object> = new Map();
  function visit(deductions = retained) {
    const forest = constraintForest(ctx, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      terms, 3, () => 0, orders, true, undefined, undefined, undefined, undefined, deductions);
    forest.all();
    return { stats: forest.stats, full: forest.output.filter(x => x.span.end - x.span.start === 3)
      .map(x => x.synsem.head.dose!.value!) };
  }
  expect(visit().full).toEqual([]);
  const again = visit();
  expect(again.stats.excludedPartners).toBe(134);
  expect(again.stats.excludedRuns).toBe(2);
  expect(again.stats.retainedFailures).toBe(0);
  expect(again.full).toEqual([]);
  // Replace every lexical proof without changing its projected state.
  // Even the two constructed operands now have fresh witness identities.
  for (let i = 0; i < terms.length; i++) {
    const old = terms[i];
    const current = { ...old, evidence: old.evidence.slice() };
    orders.set(current, orders.get(old)!);
    terms[i] = current;
  }
  const rebound = visit();
  expect(rebound.full).toEqual([]);
  expect(rebound.stats.excludedPartners).toBe(134);
  expect(rebound.stats.excludedRuns).toBe(2);
  expect(rebound.stats.retainedFailures).toBe(0);
  add(2, 68);
  add(0, 3);
  const extended = visit();
  expect(extended.full).toHaveLength(70);
  expect(extended.full).toEqual(visit(new Map()).full);
});

it.each([[false, false], [true, false], [false, true], [true, true]])(
  "excludes failed products of two variable cells before scheduling (reverse %s, ranked %s)", (reverse, ranked) => {
  const terms: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const width = 17;
  function add(part: number, amount: number) {
    const start = reverse ? 3 - part : part;
    const term = sign(start, start + 1, amount, 1);
    const event = { kind: "lexical" as const, index: terms.length };
    orders.set(term, { first: event, created: event });
    terms.push(term);
  }
  for (let i = 0; i < width; i++) add(0, i + 1);
  add(1, 0);
  add(2, 0);
  for (let i = 0; i < width; i++) add(3, i + 1);
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.variable-failures",
    daughterPorts: () => ({ left: x => x, right: x => x }),
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: ranked ? { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 } : undefined,
      classify: () => ({ key: "leaf" }),
      compose: (_, _a, _b, start, split, end) => start % 2 === 0 && end % 2 === 0 &&
        (end - start === 2 || split === 2) ? { key: "phrase" } : undefined
    },
    combine(_, a, b) {
      const i = a.synsem.head.dose!.value!, j = b.synsem.head.dose!.value!;
      if (i && j && i <= width && j <= width) return;
      return sign(a.span.start, b.span.end, i && j ? 100 * i + j : i + j, a.score + b.score);
    }
  };
  const context = {}, retained: ForestDeductions<object> = new Map();
  function read(deductions = retained) {
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      terms, 4, () => 0, orders, ranked, undefined, undefined, undefined, undefined, deductions);
    forest.all();
    return { stats: forest.stats, roots: forest.output.filter(x => x.span.end - x.span.start === 4)
      .map(x => x.synsem.head.dose!.value!) };
  }
  expect(read().roots).toEqual([]);
  const again = read();
  expect(again.roots).toEqual([]);
  expect(again.stats.excludedPartners).toBe(width * width);
  expect(again.stats.excludedRuns).toBe(width);
  expect(again.stats.retainedFailures).toBe(0);
  add(0, width + 1);
  add(3, width + 1);
  const extended = read();
  expect(extended.roots).toHaveLength(width * 2 + 1);
  expect(extended.roots).toEqual(read(new Map()).roots);
  expect(extended.stats.retainedFailures).toBe(0);
});

it.each([false, true])("keeps a live boundary for a later fragment after its only complete edge fails (reverse %s)", reverse => {
  const terms: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  function add(start: number, end: number, amount: number) {
    const term = reverse ? sign(4 - end, 4 - start, amount, 1) : sign(start, end, amount, 1);
    const event = { kind: "lexical" as const, index: terms.length };
    orders.set(term, { first: event, created: event });
    terms.push(term);
    return term;
  }
  add(0, 1, 1);
  const middle = add(1, 2, 2), long = add(2, 4, 4);
  add(2, 3, 8);
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.later-neighbour",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }), compose: () => ({ key: "phrase" })
    },
    combine(_, a, b) {
      if (reverse ? a === long && b === middle : a === middle && b === long) return;
      return sign(a.span.start, b.span.end, a.synsem.head.dose!.value! + b.synsem.head.dose!.value!, a.score + b.score);
    }
  };
  const ctx = {}, retained: ForestDeductions<object> = new Map();
  for (let pass = 0; pass < 2; pass++) {
    const forest = constraintForest(ctx, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      terms, 4, () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.selectComplete(() => {}, () => false);
    if (pass) expect(forest.stats.excludedEdges).toBe(2);
    expect(forest.output.map(x => x.synsem.head.dose!.value)).toContain(7);
    forest.all();
    expect(forest.output.map(x => x.synsem.head.dose!.value)).toContain(10);
  }
});

it("preserves first priority when the highest scoring abstract branch has failed", () => {
  const terms = [sign(3, 4, 2, 3), sign(3, 5, 13, 3), sign(4, 5, 2, 2),
    sign(0, 2, 12, 6), sign(2, 3, 7, 2), sign(4, 5, 10, 3)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  terms.forEach((term, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(term, { first: event, created: event });
  });
  // The weak right span gives 3 an earlier slot. A later reading
  // improves 3 to the same score as 5, keeping that original priority.
  const results: Record<string, number> = {
    "7+2": 3, "2+2": 4, "7+13": 1, "3+2": 8, "12+1": 3, "12+8": 5, "7+4": 1
  };
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.first-ranked-support",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }), compose: () => ({ key: "phrase" })
    },
    combine(_, a, b) {
      const result = results[a.synsem.head.dose!.value + "+" + b.synsem.head.dose!.value];
      if (result) return sign(a.span.start, b.span.end, result, a.score + b.score);
    }
  };
  const ctx = {}, retained: ForestDeductions<object> = new Map();
  for (let pass = 0; pass < 2; pass++) {
    const forest = constraintForest(ctx, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]), terms, 5,
      (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders,
      true, undefined, undefined, undefined, undefined, retained);
    forest.selectComplete(() => {}, () => false);
    const ranked = forest.output.filter(x => x.span.start === 0 && x.span.end === 5)
      .sort((a, b) => compareAgendaOrder(orders.get(a)!.first, orders.get(b)!.first));
    expect(ranked.map(x => [x.synsem.head.dose!.value, x.score])).toEqual([[3, 13], [5, 13]]);
    if (pass) expect(forest.stats.excludedEdges).toBeGreaterThan(0);
  }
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
    daughterPorts: () => ({ left: s => s, right: s => s }),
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
      daughterRoles: () => ({ left: 1, right: 1 }),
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
  const receipt: HpsgChartProvisional = {
    signs: leaves, fixedRankProducer: rule.id,
    discard() { owner.provisional = undefined; }
  };
  const owner: { provisional: HpsgChartProvisional | undefined } = { provisional: receipt };
  receipt.rankReceiptOwner = owner;
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 4, () => 0, orders, true, undefined, undefined, undefined,
    { rule, features: 1, ownedSource: 4, scope: { bodyEnd: 2, complete: 4 },
      receipt: { original: receipt, source: owner } });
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
      ranking: {
        memberFeatures(_context, _native, retain) {
          retain?.(() => true);
          return 1;
        },
        memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0
      },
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
      ranking: {
        memberFeatures(_context, _native, retain) {
          retain?.(() => true);
          return 1;
        },
        memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0
      },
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

type InvocationMismatch = "left type" | "right type" | "selected span" | "left alternative" | "right alternative";
function invocationFixture(mismatch?: InvocationMismatch) {
  const left = sign(0, 1, 1, 1), right = sign(1, 2, 2, 1);
  for (const [side, daughter] of [["left type", left], ["right type", right]] as const) {
    daughter.type = mismatch === side ? "word-sign" : "dose-sign";
    daughter.fs = signFeatureStructure(daughter.type, daughter.synsem);
  }
  const result = sign(0, 2, 3, 2);
  const observed = { guard: 0, body: 0 };
  const guard = () => { observed.guard++; return true; };
  const context = {}, orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, daughter] of [left, right].entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(daughter, { first: event, created: event });
  }
  let expected: ReturnType<DaughterRelationIndex<{ sign: HpsgSign }>["deduction"]>;
  const rule: HpsgPhraseRule<object> = {
    id: "test.compiled-forest-invocation", admission: "selected",
    left: "dose-sign", right: "dose-sign",
    selectedDaughters: () => mismatch === "selected span" ? [] : [{ start: 1, end: 2 }],
    daughterKeys: [{
      left: () => mismatch !== "left alternative",
      right: () => mismatch !== "right alternative"
    }],
    daughterRelation: () => ({
      left: daughter => daughter.span.start, right: daughter => daughter.span.start,
      admits: (a, b) => a === 0 && b === 1
    }),
    daughterPorts: () => ({ left: daughter => daughter, right: daughter => daughter }),
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true, liveAdmits: guard,
      classify: (_context, daughter) => ({ key: daughter.span.start === 0 ? "left" : "right" }),
      compose: (_context, a, b) => a.key === "left" && b.key === "right" ? { key: "whole" } : undefined
    },
    combine(_context, a, b, accept, deduction, checkedGuard) {
      observed.body++;
      expect(a).toBe(left);
      expect(b).toBe(right);
      expect(deduction).toBe(expected);
      expect(checkedGuard).toBe(guard);
      if (!accept || accept(result.type, 0, 2, result.synsem, 2, result.score, 0, undefined, result, result))
        return result;
    }
  };
  const plan = compileDaughterPlan(rule, context);
  expected = new DaughterRelationIndex<{ sign: HpsgSign }>(plan).deduction(left, right);
  const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    [left, right], 2, () => 0, orders, true, undefined, undefined, new Map([[rule, plan]]),
    undefined, new Map());
  forest.all();
  return { forest, result, observed };
}
it.each(["left type", "right type", "selected span", "left alternative", "right alternative"] as const)(
  "checks compiled forest admission for %s before the body", mismatch => {
    const { forest, observed } = invocationFixture(mismatch);
    expect(observed.body).toBe(0);
    expect(forest.output).toHaveLength(0);
  });
it("keeps the compiled forest deduction, same-call guard and current witnesses", () => {
  const { forest, result, observed } = invocationFixture();
  expect(forest.output).toEqual([result]);
  expect(forest.output[0]).toBe(result);
  expect(observed).toEqual({ guard: 1, body: 1 });
});

it("retains immutable admission observations across live forest extensions", () => {
  const left = sign(0, 1, 1, 1), right = sign(1, 2, 2, 1), mother = sign(0, 2, 3, 2);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, daughter] of [left, right].entries()) {
    const first = { kind: "lexical" as const, index };
    orders.set(daughter, { first, created: first });
  }
  let enabled = true, factories = 0, leftReads = 0, rightReads = 0, decisions = 0, guards = 0, bodies = 0;
  const rule: HpsgPhraseRule<object> = {
    id: "test.retained-plan-observations", admission: "join",
    daughterPorts: () => ({ left: daughter => daughter, right: daughter => daughter }),
    daughterRelation() {
      factories++;
      return {
        left() { leftReads++; return 0; }, right() { rightReads++; return 0; },
        admits() { decisions++; return true; }
      };
    },
    restricted: {
      daughterRoles: () => ({ left: 1, right: 1 }),
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      liveAdmits() { guards++; return enabled; },
      classify: () => ({ key: "word" }), compose: () => ({ key: "whole" })
    },
    combine(_context, _left, _right, accept) {
      bodies++;
      if (!accept || accept(mother.type, 0, 2, mother.synsem, 2, mother.score, 0, undefined, mother, mother))
        return mother;
    }
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [rule] };
  const retained: ForestDeductions<object> = new Map();
  for (const current of [true, false, true]) {
    enabled = current;
    const forest = constraintForest(context, grammar, new Set([rule]), [left, right], 2,
      () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.all();
    expect(forest.output).toEqual(current ? [mother] : []);
    if (current) expect(forest.output[0]).toBe(mother);
  }
  expect(factories).toBe(1);
  expect(guards).toBe(3);
  expect(bodies).toBe(1);
  expect({ leftReads, rightReads, decisions }).toEqual({ leftReads: 1, rightReads: 1, decisions: 1 });
});

it("keeps current chart admission separate from a retained supported mother", () => {
  const left = sign(0, 1, 1, 1), right = sign(1, 2, 2, 1);
  const context = {}, orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, leaf] of [left, right].entries()) {
    const order = { kind: "lexical" as const, index };
    orders.set(leaf, { first: order, created: order });
  }
  let allowed = false, bodies = 0, gates = 0;
  const rule: HpsgPhraseRule<object> = {
    id: "test.current-chart-admission", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }), compose: () => ({ key: "mother" }),
      daughterRoles: () => ({ left: 1, right: 1 })
    },
    combine() { bodies++; return sign(0, 2, 3, 2); }
  };
  const deductions: ForestDeductions<object> = new Map();
  function read() {
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      [left, right], 2, () => 0, orders, true, undefined, undefined, undefined, undefined, deductions,
      (current, a, b, accept) => {
        expect(current).toBe(rule); expect(a).toBe(left); expect(b).toBe(right);
        expect(typeof accept).toBe("function"); gates++; return allowed;
      });
    forest.selectComplete(() => {}, () => false);
    expect(forest.extendClosed).toBeUndefined();
    return forest.output;
  }
  expect(read()).toEqual([]);
  expect(bodies).toBe(0);
  allowed = true;
  const admitted = read();
  expect(admitted.map(value => value.synsem.head.dose!.value)).toEqual([3]);
  allowed = false;
  expect(read()).toEqual([]);
  allowed = true;
  expect(read()[0]).toBe(admitted[0]);
  expect(bodies).toBe(1);
  expect(gates).toBe(4);
});
