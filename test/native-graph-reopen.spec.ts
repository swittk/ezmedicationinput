import { expect, it, onTestFinished } from "vitest";
import { chartObservations, type HpsgChartContext } from "../src/hpsg/chart";
import { constraintForest, type ConstraintPairAdmission, type ForestDeductions, type ForestSpanAdmission } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgMotherAcceptance, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start,
    evidence: [], consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i) };
}
const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
type Rank = "absent" | "declined" | "ranked";

function fixture(mode: Rank = "absent", continuation = false, zeroRoles = false, separateIncoming = false) {
  const leaves = [native(0, 1, 1), native(0, 1, 10), native(1, 2, 2)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0;
  function born(sign: HpsgSign) {
    const event = { kind: "lexical" as const, index: ordinal++ };
    orders.set(sign, { created: event, first: event });
    return sign;
  }
  leaves.forEach(born);
  const state = { allowed: true, live: true, span: true, gates: 0, guards: 0,
    classify: 0, compose: 0, bodies: 0, continuations: 0, features: mode === "ranked" ? 1 : undefined as number | undefined };
  let observedRank: number | undefined;
  function readRank(): number | undefined {
    observedRank = state.features;
    return observedRank;
  }
  const rule: HpsgPhraseRule<HpsgChartContext> = {
    id: "test.reopened-original-graph", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: mode === "absent" ? undefined : {
        memberFeatures(_context, _inventory, retain) {
          const bound = readRank();
          // This fixture declares one rank result over its original source,
          // independent of which leaf identities are visible. Availability
          // is an explicit live setting, not a new grammar or inventory.
          retain?.(() => state.features === bound, {
            get bound() { return readRank(); },
            publish() { /* Native leaf replacements do not change this constant bound. */ }
          });
          return bound;
        },
        memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0
      },
      daughterRoles: active => active.key === "idle" ? { left: 0, right: 0 } : { left: 1, right: 1 },
      constructedRoles: () => ({ left: 1, right: 1 }),
      classify(_context, sign) {
        state.classify++;
        return amount(sign) < 0 ? zeroRoles ? { key: "idle" } : undefined
          : { key: separateIncoming && amount(sign) === 20 ? "distinct-current" : "leaf" };
      },
      prepareContinuation: continuation ? (_context, input) => {
        state.continuations++;
        const allowed = input.every(sign => amount(sign) >= 0);
        return () => allowed;
      } : undefined,
      compose(_context, left, right) {
        state.compose++;
        return left.key === "idle" || right.key === "idle" ? undefined : { key: "pair" };
      },
      liveAdmits() { state.guards++; return state.live; }
    },
    combine(_context, left, right) {
      state.bodies++;
      return native(left.span.start, right.span.end, amount(left) + amount(right));
    }
  };
  const context: HpsgChartContext = { tokens: [] };
  const grammar = { lexicalRules: [], phraseRules: [rule] }, rules = new Set([rule]);
  const deductions: ForestDeductions<HpsgChartContext> = new Map();
  const compare = () => 0;
  const owner = chartObservations(context);
  onTestFinished(owner.close);
  const span: ForestSpanAdmission = (_start, _end, observe) => {
    observe?.(() => state.span, state, "span");
    return state.span;
  };
  const accept: HpsgMotherAcceptance = () => true;
  let published = new Set(leaves);
  const originalInventory: HpsgSign[] = [...leaves];
  const current: ConstraintPairAdmission<HpsgChartContext> = (actual, left, right) => {
    expect(actual).toBe(rule);
    expect(published.has(left)).toBe(true);
    expect(published.has(right)).toBe(true);
    state.gates++;
    return state.allowed;
  };
  current.observeSpan = (actual, source, start, end, changed) => {
    const observation = owner.observeRule(actual, source);
    const unsubscribe = observation.onChange(changed);
    return { read: () => observation.run(() => span(start, end, accept.observeLive), accept),
      close() { unsubscribe(); observation.close(); } };
  };
  let priorSpan = state.span;
  function open(input = leaves) {
    // Publish real changes to the original source the chart is observing.
    context.writeLiveProperty?.(state, "span", priorSpan, state.span);
    priorSpan = state.span;
    const previousGraph = deductions.graph;
    const next = new Set(input);
    if (previousGraph) {
      for (const sign of published) if (!next.has(sign)) previousGraph.nativeChanged(sign, undefined);
      for (const sign of input) if (!published.has(sign)) previousGraph.nativeChanged(undefined, sign);
    }
    published = next;
    // Deliver the original owner and its published changes, not a replacement
    // array with no relationship to the inventory that issued the rank.
    if (originalInventory.length !== input.length || originalInventory.some((sign, index) => sign !== input[index]))
      originalInventory.splice(0, originalInventory.length, ...input);
    const previous = deductions.graph;
    // The optional call lets the unchanged preimage run the same control:
    // it must reconstruct, so the pure-work assertions below distinguish it.
    const forest = previous?.reopen?.(context, grammar, rules, originalInventory, 2, compare, orders,
      true, span, undefined, undefined, undefined, current) ? previous
      : constraintForest(context, grammar, rules, originalInventory, 2, compare, orders,
        true, span, undefined, undefined, undefined, deductions, current);
    deductions.graph = forest;
    return forest;
  }
  function roots(forest: ReturnType<typeof open>) {
    const result: HpsgSign[] = [];
    forest.selectComplete(sign => result.push(sign), () => false);
    return result;
  }
  return { state, leaves, born, open, roots, rule, get observedRank() { return observedRank; } };
}

for (const mode of ["absent", "declined", "ranked"] as const) {
  it("retains same topology with live guards and " + mode + " rank", () => {
    const f = fixture(mode);
    f.state.allowed = false;
    const forest = f.open();
    expect(f.roots(forest)).toEqual([]);
    expect(f.state.bodies).toBe(0);
    const pure = { classify: f.state.classify, compose: f.state.compose };
    const originalStats = forest.stats;
    expect(pure.compose).toBeGreaterThan(0);
    f.state.allowed = true;
    const second = f.open();
    expect({ classify: f.state.classify, compose: f.state.compose }).toEqual(pure);
    expect(second).toBe(forest);
    const admitted = f.roots(second);
    expect(admitted.map(amount)).toEqual([3, 12]);
    expect(second.stats.topologyReuses).toBe(1);
    expect(second.stats.nodes).toBe(0);
    expect(second.stats.edges).toBe(0);
    expect(second.stats.filteringPairs).toBe(0);
    expect(f.state.bodies).toBe(2);
    const gates = f.state.gates, guards = f.state.guards;
    f.state.allowed = false;
    expect(f.roots(f.open())).toEqual([]);
    expect(f.state.gates).toBeGreaterThan(gates);
    expect(f.state.guards).toBe(guards);
    f.state.allowed = true; f.state.live = false;
    expect(f.roots(f.open())).toEqual([]);
    expect(f.state.guards).toBeGreaterThan(guards);
    f.state.live = true;
    const final = f.roots(f.open());
    expect(final.map(amount)).toEqual([3, 12]);
    expect(final[0]).toBe(admitted[0]); expect(final[1]).toBe(admitted[1]);
    forest.all();
    expect(forest.output).toEqual(final);
    expect(f.state.bodies).toBe(2);
    expect({ classify: f.state.classify, compose: f.state.compose }).toEqual(pure);
    expect(originalStats.filteringPairs).toBeGreaterThan(0);
  });
}

it("restarts a paused complete reader on the same graph before all support", () => {
  const f = fixture("ranked"), forest = f.open(), first: HpsgSign[] = [];
  forest.selectComplete(sign => first.push(sign), () => first.length > 0);
  expect(first).toHaveLength(1);
  expect(f.state.bodies).toBe(1);
  const pure = f.state.compose;
  expect(f.open()).toBe(forest);
  forest.all();
  expect(forest.output.map(amount)).toEqual([3, 12]);
  expect(forest.output[0]).toBe(first[0]);
  expect(f.state.bodies).toBe(2);
  expect(f.state.compose).toBe(pure);
});

it("only publishes current original Work slots across refusal, renewal and withdrawal", () => {
  const f = fixture("ranked"), forest = f.open();
  const original = f.roots(forest);
  expect(original.map(amount)).toEqual([3, 12]);

  function fragments() {
    const delivered: HpsgSign[] = [];
    forest.selectFragments(undefined, (slots, slot) => delivered.push(slots[slot]));
    return delivered;
  }

  expect(fragments()).toEqual(original);
  for (let wake = 0; wake < 4; wake++) {
    f.state.allowed = false;
    expect(f.open()).toBe(forest);
    expect(fragments()).toEqual([]);
    expect(forest.output).toEqual([]);
    f.state.allowed = true;
    expect(f.open()).toBe(forest);
    const delivered = fragments();
    expect(delivered.map(amount)).toEqual([3, 12]);
    expect(delivered[0]).toBe(original[0]);
    expect(delivered[1]).toBe(original[1]);
    expect(forest.output).toEqual(delivered);
  }

  // Retiring a genuine source removes only its result. The still-live
  // original result moves to the first compact delivery, not a stale slot.
  expect(f.open([f.leaves[1], f.leaves[2]])).toBe(forest);
  const delivered = fragments();
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toBe(original[1]);
  expect(forest.output).toEqual(delivered);
});

it("reevaluates the same span predicate before retaining structural exclusions", () => {
  const f = fixture();
  f.state.span = false;
  const first = f.open();
  expect(f.roots(first)).toEqual([]);
  f.state.span = true;
  const second = f.open();
  expect(second).not.toBe(first);
  expect(f.roots(second).map(amount)).toEqual([3, 12]);
  f.state.span = false;
  const third = f.open();
  expect(third).not.toBe(second);
  expect(f.roots(third)).toEqual([]);
  f.state.span = true;
  expect(f.roots(f.open()).map(amount)).toEqual([3, 12]);
  expect(f.state.bodies).toBe(2);
});

for (const change of ["append", "withdraw", "replace"] as const) {
  it("keeps exact native support after " + change + " changes source membership", () => {
    const f = fixture(), first = f.open(), original = f.roots(first);
    expect(original.map(amount)).toEqual([3, 12]);
    const input = change === "append" ? f.leaves.concat(f.born(native(0, 1, 20)))
      : change === "withdraw" ? [f.leaves[1], f.leaves[2]]
      : [f.born(native(0, 1, 5)), f.leaves[1], f.leaves[2]];
    const second = f.open(input);
    expect(second).toBe(first);
    const actual = f.roots(second);
    expect(actual.map(amount)).toEqual(change === "append" ? [3, 12, 22]
      : change === "withdraw" ? [12] : [12, 7]);
    if (change !== "replace") expect(actual[0]).toBe(change === "append" ? original[0] : original[1]);
    for (const sign of actual) if (amount(sign) === 12) expect(sign).toBe(original[1]);
  });
}

it("rechecks actual rank input when a declined strategy becomes available", () => {
  const f = fixture("declined"), first = f.open();
  const before = f.roots(first);
  expect(before.map(amount)).toEqual([3, 12]);
  expect(f.observedRank).toBeUndefined();
  const classified = f.state.classify;
  f.state.features = 1;
  const second = f.open();
  expect(second).toBe(first);
  expect(f.observedRank).toBe(1);
  expect(f.state.classify).toBe(classified);
  const after = f.roots(second);
  expect(after.map(sign => [amount(sign), sign.score])).toEqual([[3, 2], [12, 2]]);
  expect(after[0]).toBe(before[0]);
  expect(after[1]).toBe(before[1]);
  expect(f.open()).toBe(second);
});

function mixed(reverse: boolean, limit = 3, sourceZeroRoles = false) {
  const offset = reverse ? 1 : 0;
  const terminal = native(reverse ? 0 : 2, reverse ? 1 : 3, 4);
  const leaves = [native(offset, offset + 1, 1), native(offset, offset + 1, 10),
    native(offset + 1, offset + 2, 2), terminal];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  leaves.forEach((sign, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(sign, { created: event, first: event });
  });
  const state = { allowed: true, projections: 0, compositions: 0, gates: 0 };
  const produced: HpsgSign[] = [], received: HpsgSign[] = [];
  const source: HpsgPhraseRule<object> = {
    id: "test.reopen-source", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      daughterRoles: active => active.key === "source-zero" ? { left: 0, right: 0 } : { left: 1, right: 1 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      classify: (_context, sign) => sign === terminal ? undefined
        : amount(sign) < 0 ? sourceZeroRoles ? { key: "source-zero" } : undefined : { key: "source-leaf" },
      compose(_context, _a, _b, start, split, end) {
        state.compositions++;
        if (start === offset && split === offset + 1 && end === offset + 2) return { key: "source-pair" };
      },
      project: () => undefined
    },
    combine(_context, left, right) {
      const result = native(left.span.start, right.span.end, amount(left) + amount(right));
      produced.push(result); return result;
    }
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.reopen-receiver", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: x => x, right: x => x }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      daughterRoles: active => active.key === "root" ? { left: 0, right: 0 } : { left: 1, right: 1 },
      constructedRoles: (_context, producer) => producer === source.restricted
        ? { left: 1, right: 1 } : { left: 0, right: 0 },
      classify: (_context, sign) => sign === terminal || amount(sign) === -4 ? { key: "terminal" } : undefined,
      project(_context, producer, active) {
        state.projections++;
        return producer === source.restricted && active.key === "source-pair" ? { key: "foreign" } : undefined;
      },
      compose(_context, left, right, start, split, end) {
        state.compositions++;
        if (start === 0 && split === (reverse ? 1 : 2) && end === 3 &&
            (reverse ? left.key === "terminal" && right.key === "foreign"
              : left.key === "foreign" && right.key === "terminal")) return { key: "root" };
      }
    },
    combine(_context, left, right) {
      received.push(reverse ? right : left);
      return native(left.span.start, right.span.end, amount(left) + amount(right));
    }
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] };
  const rules = new Set([source, receiver]), deductions: ForestDeductions<object> = new Map();
  const compare = () => 0;
  function open() {
    const current: ConstraintPairAdmission<object> = rule => {
      if (rule === receiver) { state.gates++; return state.allowed; }
      return true;
    };
    const previous = deductions.graph;
    const forest = previous?.reopen?.(context, grammar, rules, leaves, limit, compare, orders,
      true, undefined, undefined, undefined, undefined, current) ? previous
      : constraintForest(context, grammar, rules, leaves, limit, compare, orders,
        true, undefined, undefined, undefined, undefined, deductions, current);
    deductions.graph = forest;
    return forest;
  }
  function appendReceiver() {
    const next = native(terminal.span.start, terminal.span.end, -4);
    const event = { kind: "lexical" as const, index: leaves.length };
    orders.set(next, { created: event, first: event });
    leaves.push(next);
    deductions.graph?.nativeChanged(undefined, next);
  }
  return { open, state, produced, received, appendReceiver };
}

for (const reverse of [false, true]) {
  it("retains foreign source identities while refreshing receiver guards (reverse " + reverse + ")", () => {
    const f = mixed(reverse), forest = f.open(), original: HpsgSign[] = [];
    forest.selectComplete(sign => original.push(sign), () => false);
    expect(original.map(amount)).toEqual([7, 16]);
    expect(f.produced.map(amount)).toEqual([3, 12]);
    expect(f.received).toEqual(f.produced);
    const pure = { projections: f.state.projections, compositions: f.state.compositions };
    const gates = f.state.gates;
    f.state.allowed = false;
    expect(f.open()).toBe(forest);
    const blocked: HpsgSign[] = [];
    forest.selectComplete(sign => blocked.push(sign), () => false);
    expect(blocked).toEqual([]);
    expect(f.state.gates).toBeGreaterThan(gates);
    f.state.allowed = true;
    expect(f.open()).toBe(forest);
    const final: HpsgSign[] = [];
    forest.selectComplete(sign => final.push(sign), () => false);
    expect(final).toEqual(original);
    expect(final[0]).toBe(original[0]); expect(final[1]).toBe(original[1]);
    expect(f.received).toEqual(f.produced);
    expect(f.produced).toHaveLength(2);
    expect({ projections: f.state.projections, compositions: f.state.compositions }).toEqual(pure);
    expect(forest.stats.edges).toBe(0);
    expect(forest.stats.filteringPairs).toBe(0);
  });
}

it("opens later fragment support after a complete-only selection reuses the graph", () => {
  const f = mixed(false, 4), forest = f.open(), complete: HpsgSign[] = [];
  forest.selectComplete(sign => complete.push(sign), () => false);
  expect(complete).toEqual([]);
  expect(f.produced).toEqual([]);
  expect(f.open()).toBe(forest);
  forest.all();
  expect(forest.output.map(amount).sort((a, b) => a - b)).toEqual([3, 7, 12, 16]);
  expect(f.produced.map(amount)).toEqual([3, 12]);
  expect(f.received).toEqual(f.produced);
  const pure = f.state.compositions;
  expect(f.open()).toBe(forest);
  forest.all();
  expect(forest.output.map(amount).sort((a, b) => a - b)).toEqual([3, 7, 12, 16]);
  expect(f.produced).toHaveLength(2);
  expect(f.state.compositions).toBe(pure);
});

for (const mode of ["absent", "declined", "ranked"] as const) {
  it("advances absent source slots with fresh live checks and " + mode + " rank", () => {
    const f = fixture(mode), forest = f.open(), original = f.roots(forest);
    expect(original.map(amount)).toEqual([3, 12]);
    const classify = f.state.classify, compose = f.state.compose, gates = f.state.gates;
    for (let count = 1; count <= 3; count++) {
      f.leaves.push(f.born(native(1, 2, -count)));
      f.state.allowed = count !== 1;
      expect(f.open()).toBe(forest);
      expect(f.state.classify).toBe(classify + count);
      expect(f.state.compose).toBe(compose);
      const roots = f.roots(forest);
      expect(roots).toEqual(count === 1 ? [] : original);
      if (count !== 1) {
        expect(roots[0]).toBe(original[0]); expect(roots[1]).toBe(original[1]);
      }
      expect(forest.stats.nodes).toBe(0);
      expect(forest.stats.edges).toBe(0);
      expect(forest.stats.filteringPairs).toBe(0);
    }
    expect(f.state.gates).toBeGreaterThan(gates);
    expect(f.state.bodies).toBe(2);
    const checked = f.state.classify;
    expect(f.open()).toBe(forest);
    forest.all();
    expect(forest.output).toEqual(original);
    expect(f.state.classify).toBe(checked);
  });
}

it("recomputes continuation from an appended source without a producing interface", () => {
  const f = fixture("absent", true), forest = f.open();
  expect(f.roots(forest).map(amount)).toEqual([3, 12]);
  const before = f.state.continuations, compose = f.state.compose;
  f.leaves.push(f.born(native(1, 2, -1)));
  expect(f.open()).toBe(forest);
  expect(f.roots(forest)).toEqual([]);
  expect(f.state.continuations).toBeGreaterThan(before);
  expect(f.state.compose).toBe(compose);
  expect(f.state.bodies).toBe(2);
});

for (const reverse of [false, true]) {
  it("requires every producer to reject an appended source (reverse " + reverse + ")", () => {
    const f = mixed(reverse), first = f.open(), original: HpsgSign[] = [];
    first.selectComplete(sign => original.push(sign), () => false);
    expect(original.map(amount)).toEqual([7, 16]);
    f.appendReceiver();
    const second = f.open();
    expect(second).toBe(first);
    const result: HpsgSign[] = [];
    second.selectComplete(sign => result.push(sign), () => false);
    expect(result.map(amount).sort((a, b) => a - b)).toEqual([-1, 7, 8, 16]);
    expect(result.find(sign => amount(sign) === 7)).toBe(original[0]);
    expect(result.find(sign => amount(sign) === 16)).toBe(original[1]);
    expect(f.produced.map(amount)).toEqual([3, 12]);
    for (const sign of f.received) expect(f.produced).toContain(sign);
  });
}

for (const mode of ["absent", "declined", "ranked"] as const) {
  it("records excluded native source roles without rebuilding with " + mode + " rank", () => {
    const f = fixture(mode, false, true), forest = f.open(), original = f.roots(forest);
    const pure = { classify: f.state.classify, compose: f.state.compose };
    const spans = [[1, 2], [0, 1], [0, 2]];
    for (let index = 0; index < spans.length; index++) {
      const [start, end] = spans[index];
      f.leaves.push(f.born(native(start, end, -index - 1)));
      expect(f.open()).toBe(forest);
      expect(f.state.classify).toBe(pure.classify + index + 1);
      expect(f.state.compose).toBe(pure.compose);
      expect(forest.stats.appendedNativeChoices).toBe(1);
      expect(forest.stats.appendedNativeNodes).toBe(1);
      expect(forest.stats.nodes).toBe(0);
      expect(forest.stats.edges).toBe(0);
      const result = f.roots(forest);
      expect(result).toEqual(original);
      expect(result[0]).toBe(original[0]); expect(result[1]).toBe(original[1]);
    }
    forest.all();
    expect(forest.output).toEqual(original);
    expect(f.state.bodies).toBe(2);
  });
}

it("groups only the new excluded choices before their first publication", () => {
  const f = fixture("absent", false, true), forest = f.open(), original = f.roots(forest);
  f.leaves.push(f.born(native(1, 2, -1)), f.born(native(1, 2, -2)));
  expect(f.open()).toBe(forest);
  expect(forest.stats.appendedNativeChoices).toBe(2);
  expect(forest.stats.appendedNativeNodes).toBe(1);
  expect(f.roots(forest)).toEqual(original);
  f.leaves.push(f.born(native(1, 2, -3)));
  const reopened = f.open();
  expect(reopened).toBe(forest);
  expect(f.roots(reopened)).toEqual(original);
  expect(f.state.bodies).toBe(2);
});

it("keeps missing native roles unknown for an appended classified source", () => {
  const f = fixture("absent", false, true);
  delete f.rule.restricted!.daughterRoles;
  const first = f.open(), original = f.roots(first);
  f.leaves.push(f.born(native(1, 2, -1)));
  const second = f.open();
  expect(second).not.toBe(first);
  expect(f.roots(second)).toEqual(original);
  expect(f.state.bodies).toBe(2);
});

it("recomputes continuation after storing an excluded original native source", () => {
  const f = fixture("absent", true, true), forest = f.open();
  expect(f.roots(forest).map(amount)).toEqual([3, 12]);
  const before = f.state.continuations, compose = f.state.compose;
  f.leaves.push(f.born(native(1, 2, -1)));
  expect(f.open()).toBe(forest);
  expect(forest.stats.appendedNativeChoices).toBe(1);
  expect(forest.stats.appendedNativeNodes).toBe(1);
  expect(f.roots(forest)).toEqual([]);
  expect(f.state.continuations).toBeGreaterThan(before);
  expect(f.state.compose).toBe(compose);
});

for (const reverse of [false, true]) {
  it("does not publish a zero-role append before every producer accepts reuse (reverse " + reverse + ")", () => {
    const f = mixed(reverse, 3, true), first = f.open(), original: HpsgSign[] = [];
    first.selectComplete(sign => original.push(sign), () => false);
    f.appendReceiver();
    const second = f.open();
    expect(second).toBe(first);
    expect(first.stats.appendedNativeChoices).toBe(2);
    expect(first.stats.appendedNativeNodes).toBe(1);
    const result: HpsgSign[] = [];
    second.selectComplete(sign => result.push(sign), () => false);
    expect(result.map(amount).sort((a, b) => a - b)).toEqual([-1, 7, 8, 16]);
    expect(result.find(sign => amount(sign) === 7)).toBe(original[0]);
    expect(result.find(sign => amount(sign) === 16)).toBe(original[1]);
    expect(f.produced.map(amount)).toEqual([3, 12]);
  });
}


it("advances a live nonzero-role source append without replacing old edges or reopening withdrawn inputs", () => {
  const f = fixture("declined", false, false, true), forest = f.open(), first = f.roots(forest);
  expect(first.map(amount)).toEqual([3, 12]);
  const before = { classify: f.state.classify, compose: f.state.compose, bodies: f.state.bodies };
  const input = f.leaves.concat(f.born(native(0, 1, 20)));
  const reopened = f.open(input);
  expect(reopened).toBe(forest);
  const rows = f.roots(reopened);
  expect(rows.map(amount)).toEqual([3, 12, 22]);
  expect(rows[0]).toBe(first[0]);
  expect(rows[1]).toBe(first[1]);
  expect(f.state.classify - before.classify).toBe(1);
  expect(f.state.compose - before.compose).toBe(1);
  expect(f.state.bodies - before.bodies).toBe(1);
  expect(reopened.stats.edges).toBe(1);

  // Live rejection is not a permanent source deletion.
  f.state.allowed = false;
  expect(f.open(input)).toBe(forest);
  expect(f.roots(forest)).toEqual([]);
  f.state.allowed = true;
  expect(f.open(input)).toBe(forest);
  expect(f.roots(forest)).toEqual(rows);

  // A genuine withdrawal changes the historical support and must not
  // be treated as an append. It cannot open the removed alternative.
  const withdrawn = f.open([input[0], input[2], input[3]]);
  expect(withdrawn).toBe(forest);
  expect(f.roots(withdrawn).map(amount)).toEqual([3, 22]);
});


for (const reverse of [false, true]) {
it.each([false, true])("advances original graph after a new reach or child goal (connected %s, reverse " + reverse + ")", connected => {
  const leaf = (start: number, end: number, value: number) =>
    reverse ? native(4 - end, 4 - start, value) : native(start, end, value);
  const left = leaf(0, 1, 1), short = leaf(1, 2, 2), wide = leaf(1, 3, 3);
  const bridge = leaf(3, 4, 4), priorTail = leaf(2, 4, 100), nextTail = leaf(3, 4, 200);
  const input = [left, short, wide, ...(connected ? [bridge] : []), priorTail];
  const next = input.concat(nextTail), orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  next.forEach((value, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  });
  const spans: string[] = [];
  const source: HpsgPhraseRule<object> = {
    id: "test.append-child-goal-source", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => active.key === "leaf" ? { left: 1, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      project: () => undefined,
      classify: (_context, sign) => amount(sign) < 100 ? { key: "leaf" } : undefined,
      compose(_context, left, right, start, split, end) {
        spans.push(start + "/" + split + "/" + end);
        return left.key === "leaf" && right.key === "leaf" ? { key: "group" } : undefined;
      }
    },
    combine: (_context, left, right) => native(left.span.start, right.span.end, amount(left) + amount(right))
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.append-child-goal-receiver", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => ({ left: active.key === (reverse ? "tail" : "head") ? 1 : 0,
        right: active.key === (reverse ? "head" : "tail") ? 1 : 0 }),
      constructedRoles: (_context, producer) => ({ left: !reverse && producer === source.restricted ? 1 : 0,
        right: reverse && producer === source.restricted ? 1 : 0 }),
      project: (_context, producer, active) =>
        producer === source.restricted && active.key === "group" ? { key: "head" } : undefined,
      classify: (_context, sign) => amount(sign) >= 100 ? { key: "tail" } : undefined,
      compose: (_context, left, right) => left.key === (reverse ? "tail" : "head") &&
        right.key === (reverse ? "head" : "tail") ? { key: "complete" } : undefined
    },
    combine: (_context, left, right) => native(left.span.start, right.span.end, amount(left) + amount(right))
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] };
  const rules = new Set([source, receiver]), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, input, 4, compare, orders, true);
  const before: HpsgSign[] = [];
  forest.selectComplete(sign => before.push(sign), () => false);
  expect(before.map(amount)).toEqual([103]);
  const originalChild = reverse ? "2/3/4" : "0/1/2", newChild = reverse ? "1/3/4" : "0/1/3";
  expect(spans).not.toContain(newChild);
  expect(spans.filter(span => span === originalChild)).toHaveLength(1);
  forest.nativeChanged(undefined, nextTail);
  expect(forest.reopen(context, grammar, rules, next, 4, compare, orders, true)).toBe(true);
  expect(forest.stats.appendedNativeChoices).toBe(1);
  expect(forest.stats.appendedNativeNodes).toBe(1);
  expect(forest.stats.nodes).toBe(1);
  expect(forest.stats.edges).toBe(2);
  const after: HpsgSign[] = [];
  forest.selectComplete(sign => after.push(sign), () => false);
  expect(after.map(amount).sort((a, b) => a - b)).toEqual([103, 204]);
  expect(spans).toContain(newChild);
  expect(spans.filter(span => span === originalChild)).toHaveLength(1);
});
}


it.each([2, 4, 8])("advances %i choices in the same original native cell without reclassifying its prefix", count => {
  const f = fixture("ranked"), forest = f.open(), original = f.roots(forest);
  const before = { classify: f.state.classify, compose: f.state.compose, bodies: f.state.bodies };
  const input = f.leaves.slice();
  for (let index = 0; index < count; index++) {
    input.push(f.born(native(0, 1, 20 + index)));
    expect(f.open(input)).toBe(forest);
    const result = f.roots(forest);
    expect(result.map(amount)).toEqual([3, 12, ...Array.from({ length: index + 1 }, (_, at) => 22 + at)]);
    expect(result[0]).toBe(original[0]);
    expect(result[1]).toBe(original[1]);
    expect(forest.stats.appendedNativeChoices).toBe(1);
    expect(forest.stats.appendedNativeNodes).toBe(0);
    expect(forest.stats.nodes).toBe(0);
    expect(forest.stats.edges).toBe(0);
  }
  expect(f.state.classify - before.classify).toBe(count);
  expect(f.state.compose).toBe(before.compose);
  expect(f.state.bodies - before.bodies).toBe(count);
});
