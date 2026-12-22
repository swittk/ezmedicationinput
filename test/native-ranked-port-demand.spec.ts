import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgNativePhraseRule, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";

function sign(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i)
  };
}

// Four contiguous positions. Both halves have many valid, different local
// readings. The parent either ignores the amounts or tests the final class on each side.
// Count its actual input checks, including requests rejected before combine.
function select(n: number, m: number, reverse: boolean, mode: "closed" | "last" | "tie") {
  const left = Array.from({ length: n }, (_, i) => sign(0, 1, i + 1));
  const right = Array.from({ length: m }, (_, i) => sign(2, 3, i + 1));
  left.push(sign(1, 2, 0));
  right.push(sign(3, 4, 0));
  const leaves = reverse ? right.concat(left) : left.concat(right);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, leaf] of leaves.entries()) {
    const first = { kind: "lexical" as const, index };
    orders.set(leaf, { first, created: first });
  }
  const ports = [{}, {}, {}, {}];
  function observed(value: HpsgSign) {
    const { start, end } = value.span;
    if (end - start !== 2) return value;
    const last = start ? m : n;
    return ports[start + Number(mode !== "closed" && value.synsem.head.dose!.value === last)];
  }
  let checks = 0, attempts = 0, constructions = 0;
  const rootKeys = new Set<object>();
  const rule: HpsgNativePhraseRule<object> = {
    id: "test.ranked-closed-daughters", admission: "join",
    daughterPorts: () => ({ left: observed, right: observed }),
    daughterRelation: () => ({
      left: a => a.span.end - a.span.start, right: b => b.span.end - b.span.start,
      admits(a, b) {
        if (a === 2 && b === 2) checks++;
        return a === b;
      }
    }),
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters(a, b) {
        if (b.span.end - a.span.start === 4) attempts++;
        return true;
      },
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }),
      // Word pairs create only local operands. Only two local operands
      // form a final goal; a complete goal has no consuming side.
      daughterRoles({ key }) {
        const role = key === "leaf" ? 1 : key === "local" ? 2 : 0;
        return { left: role, right: role };
      },
      compose(_context, _left, _right, start, split, end) {
        if (end - start === 2 && (start === 0 || start === 2)) return { key: "local" };
        if (start === 0 && split === 2 && end === 4) return { key: "goal" };
      }
    },
    combine(_context, a, b, accept, key) {
      const start = a.span.start, end = b.span.end;
      const root = end - start === 4;
      let amount = a.synsem.head.dose!.value!;
      if (root) {
        if (key) rootKeys.add(key);
        constructions++;
        const l = amount === n, r = b.synsem.head.dose!.value === m;
        if (mode === "closed" || mode === "last" && !(l && r)) return;
        amount = 100 + Number(l) * 10 + Number(r);
      }
      const value = sign(start, end, amount);
      if (!accept || accept(value.type, start, end, value.synsem, end - start, value.score, 0)) return value;
    }
  };
  const provisional = { signs: leaves, fixedRankProducer: rule.id, boundsOnly: true, discard() {} };
  const receipt = { original: provisional, source: { provisional } };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 4, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true,
    undefined, undefined, undefined, { rule, receipt, features: 4, ownedSource: 4,
      scope: { bodyEnd: 2, complete: 4 } }, new Map());
  const goals: number[] = [];
  forest.selectComplete(value => goals.push(value.synsem.head.dose!.value!), () => false, undefined, () => mode !== "tie");
  // A declined rank certificate must preserve both the original FIFO
  // order and every competing value. The last support can be the winner.
  const tied = reverse ? [100, 110, 101, 111] : [100, 101, 110, 111];
  expect(goals).toEqual(mode === "tie" ? tied : mode === "last" ? [111] : []);
  const pairs = mode !== "closed" ? Math.min(n, 2) * Math.min(m, 2) : 1;
  expect(constructions).toBeGreaterThan(0);
  expect(rootKeys.size).toBe(constructions);
  expect(constructions).toBeLessThanOrEqual(pairs);
  return { checks, attempts, pairs };
}

it.each([false, true])("discharges a permanent negative once across rank and live demand (reverse %s)", reverse => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const { checks, attempts, pairs } = select(n, n, reverse, "closed");
    expect(attempts).toBeLessThanOrEqual(pairs);
    expect(checks).toBeLessThanOrEqual(pairs);
  }
});

it.each([false, true])("finds the last correlated class without crossing its support histories (reverse %s)", reverse => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    for (const [a, b] of [[n, 2], [2, n]]) {
      const { checks, attempts, pairs } = select(a, b, reverse, "last");
      expect(attempts).toBeLessThanOrEqual(pairs);
      expect(checks).toBeLessThanOrEqual(pairs);
    }
  }
});

it.each([false, true])("retains exact tied roots in the original order on declined rank (reverse %s)", reverse => {
  for (const n of [2, 4, 8, 16, 32]) {
    const { checks, attempts, pairs } = select(n, n, reverse, "tie");
    // Rank proof and ordinary live delivery may each inspect the same
    // classes, but the bound must be in classes, not in source witnesses.
    expect(attempts).toBeLessThanOrEqual(2 * pairs + 1);
    expect(checks).toBeLessThanOrEqual(2 * pairs + 1);
  }
});


it("keeps a rank receipt with its producer while a second family uses its own constituent count", () => {
  const native = [sign(0, 1, 1), sign(1, 2, 2)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < native.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(native[index], { first: event, created: event });
  }
  function family(id: string, members: number, amount: number): HpsgPhraseRule<object> {
    return {
      id, admission: "exhaustive",
      restricted: {
        nativeConstraintEdges: () => true,
        ranking: { memberFeatures: () => 1,
          memberCount: active => active.key === "leaf" ? 1 : members,
          scoreIncrement: 0, evidenceIncrement: 0 },
        classify: (_context, leaf) => leaf.span.end - leaf.span.start === 1 ? { key: "leaf" } : undefined,
        daughterRoles: ({ key }) => ({ left: Number(key === "leaf"), right: Number(key === "leaf") }),
        compose(_context, left, right, start, split, end) {
          if (left.key === "leaf" && right.key === "leaf" && start === 0 && split === 1 && end === 2)
            return { key: "complete" };
        }
      },
      combine(_context, left, right) {
        if (left !== native[0] || right !== native[1]) return;
        return sign(0, 2, amount);
      }
    };
  }
  const counted = family("test.counted-reading", 2, 3);
  const single = family("test.single-reading", 1, 4);
  const provisional = { signs: native, fixedRankProducer: counted.id, boundsOnly: true, discard() {} };
  const envelope = { rule: counted, receipt: { original: provisional, source: { provisional } },
    features: 2, ownedSource: 2,
    memberCount: (start: number, end: number) => start === 0 && end === 2 ? 2 : undefined };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [counted, single] }, new Set([counted, single]),
    native, 2, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true,
    undefined, undefined, undefined, envelope);
  const complete: number[] = [];
  forest.selectComplete(value => complete.push(value.synsem.head.dose!.value!), () => false);
  expect(complete).toEqual([3, 4]);
});


it.each([
  [false, false, false], [false, true, false], [true, false, false], [true, true, false],
  [true, false, true], [true, true, true]
])(
  "routes mixed source deductions through each original producer (rank %s, reverse %s, fragment %s)", (rank, reverse, fragment) => {
  const native = [sign(0, 1, 1), sign(0, 1, 2), sign(1, 2, 0), sign(2, 3, 10)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < native.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(native[index], { first: event, created: event });
  }
  const hiddenGroup = {};
  const source: HpsgNativePhraseRule<object> = {
    id: "test.mixed-local", admission: "join",
    daughterPorts: () => ({ left: value => value.span.end === 2 ? hiddenGroup : value, right: value => value }),
    daughterRelation: () => ({ left: value => value.span.end, right: value => value.span.start,
      admits: (left, right) => left === 1 && right === 1 }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => rank ? 1 : undefined, memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, leaf) => leaf.span.end <= 2 ? { key: "local-leaf" } : undefined,
      daughterRoles: ({ key }) => ({ left: Number(key === "local-leaf"), right: Number(key === "local-leaf") }),
      constructedRoles: () => ({ left: 0, right: 0 }),
      project: () => undefined,
      compose: (_context, left, right, start, split, end) =>
        left.key === "local-leaf" && right.key === "local-leaf" && start === 0 && split === 1 && end === 2
          ? { key: "local-group" } : undefined,
    },
    combine(_context, left, right, accept) {
      expect(left.span).toEqual({ start: 0, end: 1 });
      expect(right).toBe(native[2]);
      const value = sign(0, 2, left.synsem.head.dose!.value!);
      if (!accept || accept(value.type, 0, 2, value.synsem, 2, value.score, 0, undefined, value, value)) return value;
    }
  };
  const receiver: HpsgNativePhraseRule<object> = {
    id: "test.mixed-root", admission: "join",
    daughterPorts: () => ({ left: value => value, right: value => value }),
    daughterRelation: () => ({ left: value => value.synsem.head.dose!.value!,
      right: value => value.synsem.head.dose!.value!, admits: (left, right) => left === 2 && right === 10 }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => rank ? 1 : undefined, memberCount: () => 1,
        scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_context, leaf) => leaf === native[3] ? { key: "tail" } : undefined,
      daughterRoles: ({ key }) => ({ left: Number(key === "prefix"), right: Number(key === "tail") }),
      constructedRoles: (_ctx, producer) => ({ left: Number(producer === source.restricted), right: 0 }),
      project: (_context, producer, active) => producer === source.restricted && active.key === "local-group"
        ? { key: "prefix" } : undefined,
      compose: (_context, left, right, start, split, end) =>
        left.key === "prefix" && right.key === "tail" && start === 0 && split === 2 && end === 3
          ? { key: "root" } : undefined,
      prepareContinuation: () => synsem => (synsem.head.dose?.value ?? 0) >= 10,
    },
    combine(_context, left, right, accept) {
      expect(left.span).toEqual({ start: 0, end: 2 });
      expect(left.synsem.head.dose?.value).toBe(2);
      expect(right).toBe(native[3]);
      const value = sign(0, 3, 12);
      if (!accept || accept(value.type, 0, 3, value.synsem, 3, value.score, 0, undefined, value, value)) return value;
    }
  };
  const rules = reverse ? [receiver, source] : [source, receiver];
  const deductions = new Map();
  const plans = new Map();
  for (let wave = 0; wave < 2; wave++) {
    const forest = constraintForest({}, { lexicalRules: [], phraseRules: rules }, new Set(rules), native, fragment ? 4 : 3,
      (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score,
      orders, rank, undefined, undefined, plans, undefined, deductions);
    expect(forest.completeInterfaces).toBe(true);
    const complete: HpsgSign[] = [];
    if (fragment) {
      forest.selectFragments(undefined, (slots, slot) => {
        if (slots[slot].span.end === 3) complete.push(slots[slot]);
      });
    } else if (rank) forest.selectComplete(value => complete.push(value), () => false, undefined, () => false);
    else { forest.all(); complete.push(...forest.output.filter(value => value.span.end === 3)); }
    expect(complete.map(value => value.synsem.head.dose!.value)).toEqual([12]);
    const event = orders.get(complete[0])!.created;
    expect(event.kind === "phrase" && event.rule).toBe(rules.indexOf(receiver));
  }
});

it("charges source delivery only to each actual consuming incidence as rules are added", () => {
  const native = [sign(0, 1, 1), sign(1, 2, 2), sign(2, 3, 10)];
  function measure(count: number) {
    const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
    for (let index = 0; index < native.length; index++) {
      const order = { kind: "lexical" as const, index };
      orders.set(native[index], { first: order, created: order });
    }
    const source: HpsgNativePhraseRule<object> = {
      id: "test.incidence-source", admission: "join",
      daughterPorts: () => ({ left: value => value, right: value => value }),
      daughterRelation: () => ({ left: value => value.span.end, right: value => value.span.start,
        admits: (a, b) => a === 1 && b === 1 }),
      restricted: {
        nativeConstraintEdges: () => true,
        classify: (_ctx, value) => value.span.end <= 2 ? { key: "seed" } : undefined,
        daughterRoles: ({ key }) => ({ left: Number(key === "seed"), right: Number(key === "seed") }),
        constructedRoles: () => ({ left: 0, right: 0 }),
        project: () => undefined,
        compose: (_ctx, left, right, start, split, end) =>
          left.key === "seed" && right.key === "seed" && start === 0 && split === 1 && end === 2
            ? { key: "source" } : undefined
      },
      combine: (_ctx, left, right) => left === native[0] && right === native[1] ? sign(0, 2, 3) : undefined
    };
    const rules = [source];
    for (let i = 0; i < count; i++) {
      const ordinal = i;
      const receiver: HpsgNativePhraseRule<object> = {
        id: "test.incidence-receiver." + ordinal, admission: "join",
        daughterPorts: () => ({ left: value => value, right: value => value }),
        daughterRelation: () => ({ left: value => value.span.end, right: value => value.span.start,
          admits: (a, b) => a === 2 && b === 2 }),
        restricted: {
          nativeConstraintEdges: () => true,
          classify: (_ctx, value) => value === native[2] ? { key: "tail" } : undefined,
          daughterRoles: ({ key }) => ({ left: Number(key === "source"), right: Number(key === "tail") }),
          constructedRoles: (_ctx, producer) => ({ left: Number(producer === source.restricted), right: 0 }),
          project: (_ctx, producer, active) => producer === source.restricted && active.key === "source"
            ? { key: "source" } : undefined,
          compose: (_ctx, left, right, start, split, end) =>
            left.key === "source" && right.key === "tail" && start === 0 && split === 2 && end === 3
              ? { key: "root" } : undefined
        },
        combine: (_ctx, left, right) => left.synsem.head.dose?.value === 3 && right === native[2]
          ? sign(0, 3, 13 + ordinal) : undefined
      };
      rules.push(receiver);
    }
    const forest = constraintForest({}, { lexicalRules: [], phraseRules: rules }, new Set(rules), native, 3,
      () => 0, orders, false);
    forest.all();
    expect(forest.completeInterfaces).toBe(true);
    expect(forest.output.filter(value => value.span.end === 3).map(value => value.synsem.head.dose?.value))
      .toEqual(Array.from({ length:count }, (_, i) => 13 + i));
    return forest.stats.deliveryIncidenceVisits;
  }
  for (const count of [2, 8, 32]) expect(measure(count)).toBeLessThanOrEqual(2 * count + 2);
});
