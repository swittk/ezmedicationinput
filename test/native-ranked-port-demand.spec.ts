import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgNativePhraseRule, type HpsgSign } from "../src/hpsg/signature";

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
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 4, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders, true,
    undefined, undefined, undefined, { features: 4, ownedSource: 4, scope: { bodyEnd: 2, complete: 4 } }, new Map());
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
    // The earliest successful proof has to compete again in the live agenda.
    expect(attempts).toBeLessThanOrEqual(pairs + 1);
    expect(checks).toBeLessThanOrEqual(pairs + 1);
  }
});
