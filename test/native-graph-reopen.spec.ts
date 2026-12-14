import { expect, it } from "vitest";
import { constraintForest, type ConstraintPairAdmission, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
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

function fixture(mode: Rank = "absent") {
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
    classify: 0, compose: 0, bodies: 0, features: mode === "ranked" ? 1 : undefined as number | undefined };
  const rule: HpsgPhraseRule<object> = {
    id: "test.reopened-original-graph", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: mode === "absent" ? undefined : {
        memberFeatures: () => state.features, memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0
      },
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify() { state.classify++; return { key: "leaf" }; },
      compose() { state.compose++; return { key: "pair" }; },
      liveAdmits() { state.guards++; return state.live; }
    },
    combine(_context, left, right) {
      state.bodies++;
      return native(left.span.start, right.span.end, amount(left) + amount(right));
    }
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [rule] }, rules = new Set([rule]);
  const deductions: ForestDeductions<object> = new Map();
  const compare = () => 0;
  const span = () => state.span;
  function open(input = leaves) {
    const current: ConstraintPairAdmission<object> = (actual, left, right, accept) => {
      expect(actual).toBe(rule);
      expect(input).toContain(left);
      expect(input).toContain(right);
      expect(typeof accept).toBe("function");
      state.gates++;
      return state.allowed;
    };
    const previous = deductions.graph;
    // The optional call lets the unchanged preimage run the same control:
    // it must reconstruct, so the pure-work assertions below distinguish it.
    const forest = previous?.reopen?.(context, grammar, rules, input, 2, compare, orders,
      true, span, undefined, undefined, undefined, current) ? previous
      : constraintForest(context, grammar, rules, input, 2, compare, orders,
        true, span, undefined, undefined, undefined, deductions, current);
    deductions.graph = forest;
    return forest;
  }
  function roots(forest: ReturnType<typeof open>) {
    const result: HpsgSign[] = [];
    forest.selectComplete(sign => result.push(sign), () => false);
    return result;
  }
  return { state, leaves, born, open, roots };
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
    expect(second).not.toBe(first);
    const actual = f.roots(second);
    expect(actual.map(amount)).toEqual(change === "append" ? [3, 12, 22]
      : change === "withdraw" ? [12] : [12, 7]);
    if (change !== "replace") expect(actual[0]).toBe(change === "append" ? original[0] : original[1]);
    for (const sign of actual) if (amount(sign) === 12) expect(sign).toBe(original[1]);
  });
}

it("rechecks actual rank input when a declined strategy becomes available", () => {
  const f = fixture("declined"), first = f.open();
  expect(f.roots(first).map(amount)).toEqual([3, 12]);
  const classified = f.state.classify;
  f.state.features = 1;
  const second = f.open();
  expect(second).not.toBe(first);
  expect(f.state.classify).toBeGreaterThan(classified);
  expect(f.roots(second).map(amount)).toEqual([3, 12]);
  expect(f.open()).toBe(second);
});

function mixed(reverse: boolean, limit = 3) {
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
      daughterRoles: () => ({ left: 1, right: 1 }),
      constructedRoles: () => ({ left: 0, right: 0 }),
      classify: (_context, sign) => sign === terminal ? undefined : { key: "source-leaf" },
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
      classify: (_context, sign) => sign === terminal ? { key: "terminal" } : undefined,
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
  return { open, state, produced, received };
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
