import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";

const tokens = tokenize("alpha beta gamma delta");
const context = { tokens };
type Rule = HpsgPhraseRule<typeof context>;

function leaf(rule: string, start: number, end: number, value: number, score = 1) {
  return lexicalSign({ type: "dose-sign", rule, tokens: tokens.slice(start, end), score,
    synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
}

function staged(): Rule {
  return {
    admission: "exhaustive" as const,
    id: "test.closed-support",
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: () => true,
      ranking: { memberFeatures: () => 5, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_, sign) => {
        const key = sign.evidence[0].rule;
        return key === "outside" ? undefined : { key };
      },
      // Two distinct supports pack into the same complete cell.
      daughterRoles: ({ key }) => ({
        left: key === "head" ? 1 : key === "alternate" ? 2 : key === "a" ? 4 : 0,
        right: key === "tail" ? 1 : key === "other" ? 2 : key === "b" ? 4 : 0
      }),
      compose: (_, left) => ({ key: left.key === "a" ? "head" : "whole" }),
      prepareContinuation: (_, native) => {
        const outside = native.filter(s => s.evidence[0].rule === "outside");
        if (outside.length === 1) return synsem => synsem.head.dose?.value !== 9;
      }
    },
    combine(_, left, right) {
      return leaf("product", left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!, left.score + right.score);
    }
  };
}

function inventory(rule = staged()) {
  const native = [leaf("head", 0, 2, 1), leaf("tail", 2, 4, 2)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const deductions: ForestDeductions<typeof context> = new Map();
  return { native, read() {
    native.forEach((sign, index) => {
      const order = { kind: "lexical" as const, index };
      orders.set(sign, { created: order, first: order });
    });
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      native, 4, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders,
      true, undefined, undefined, undefined, undefined, deductions);
    const amounts: number[] = [];
    forest.selectComplete(s => amounts.push(s.synsem.head.dose!.value!), () => false);
    return { amounts, extend: forest.extendClosed, through: () => forest.closedThrough };
  } };
}

it("remembers a harmless new posting when its partner arrives at the next release", () => {
  const support = inventory(), first = support.read();
  expect(first.amounts).toEqual([3]);
  support.native.push(leaf("alternate", 0, 2, 6));
  expect(first.extend?.()).toBe(true);
  support.native.push(leaf("other", 2, 4, 7));
  expect(first.extend?.()).toBe(false);
  expect(support.read().amounts).toEqual([3, 13]);
});

it("opens a previously disconnected path and rechecks its continuation on each release", () => {
  const support = inventory();
  support.native.push(leaf("a", 0, 1, 4));
  const first = support.read();
  expect(first.amounts).toEqual([3]);
  support.native.push(leaf("b", 1, 2, 5));
  expect(first.extend?.()).toBe(false);
  const linked = support.read();
  // The higher score can be offered first. Both supports must survive.
  expect(linked.amounts.sort((a, b) => a - b)).toEqual([3, 11]);
  support.native.push(leaf("outside", 1, 3, 20));
  expect(linked.extend?.()).toBe(false);
  const blocked = support.read();
  expect(blocked.amounts).toEqual([3]);
  expect(blocked.extend).toBeUndefined();
  support.native.push(leaf("outside", 1, 3, 21));
  expect(support.read().amounts.sort((a, b) => a - b)).toEqual([3, 11]);
});

it("reopens a closed chart when an equal meaning replaces its already observed daughter", () => {
  const a = leaf("part", 0, 1, 4), b = leaf("part", 1, 2, 5);
  const native = [a, leaf("head", 0, 2, 1), b, leaf("tail", 2, 4, 2)];
  const improve: Rule = {
    admission: "exhaustive" as const,
    id: "test.improve-head",
    combine(_, left, right) {
      if (left === a && right === b) return leaf("head", 0, 2, 1, 8);
    }
  };
  const checked = new Set<number>();
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.parts", type: "dose-sign", match: (_, start) =>
      native.filter(sign => sign.span.start === start) }],
    phraseRules: [improve, staged()]
  }, { bestOnly: true }, {
    rule: improve, apply() {}, adjacentSpans: () => true,
    stagedDirectiveDomains: () => ({
      admits: () => false,
      owns(root) { checked.add(root.score); return root.score >= 9; }
    })
  }, true);
  expect(checked.has(2)).toBe(true);
  expect(result.best?.score).toBe(9);
  expect(result.best?.synsem.head.dose?.value).toBe(3);
});

it("carries the rank contribution of unclassified signs across consecutive releases", () => {
  const rule = staged();
  rule.restricted!.ranking!.memberFeatures = (_, signs, retain) => {
    let outside = 0;
    function bound(from: number) {
      for (let i = from; i < signs.length; ++i)
        if (signs[i].evidence[0].rule === "outside") outside++;
      return outside >= 3 ? 7 : 5;
    }
    const initial = bound(0);
    retain?.(from => bound(from) === initial);
    return initial;
  };
  const support = inventory(rule);
  support.native.push(leaf("outside", 1, 2, 4));
  const first = support.read();
  expect(first.amounts).toEqual([3]);
  support.native.push(leaf("outside", 2, 3, 5));
  expect(first.extend?.()).toBe(true);
  expect(first.through()).toBe(4);
  support.native.push(leaf("outside", 1, 3, 6));
  expect(first.extend?.()).toBe(false);
  expect(support.read().amounts).toEqual([3]);
});

it("restores the first matching owner with its live partner after a declined partition", () => {
  const first = leaf("left", 0, 2, 1), second = leaf("left", 0, 2, 2);
  const old = leaf("right", 2, 4, 1), rival = leaf("right", 2, 4, 2, 2);
  const a = leaf("part", 2, 3, 3), b = leaf("part", 3, 4, 3);
  const native = [first, second, old, rival, a, b];
  const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const join: Rule = {
    admission: "exhaustive" as const,
    id: "test.match-owner",
    daughterRelation: () => ({ left: amount, right: amount, admits: (x, y) => x === y }),
    combine(_, left, right) {
      if (left === a && right === b) return leaf("right", 2, 4, 1, 2);
      if (left.span.start === 0 && right.span.end === 4 && amount(left) === amount(right))
        return leaf("sum", 0, 4, amount(left) + amount(right), left.score + right.score);
    }
  };
  const unowned = leaf("unowned", 0, 4, 9, 20);
  let rejected = false;
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.owners", type: "dose-sign", match: (_, start) =>
      native.filter(sign => sign.span.start === start) }],
    phraseRules: [join]
  }, { bestOnly: true }, {
    rule: join, apply() {}, resolve: () => false,
    independentMembers: () => ({
      memberEnds: new Int32Array([2, 2, 4, 4]),
      admits: (start, end) => start >= 2 || end <= 2,
      completeProduct: () => unowned,
      owns(root) {
        if (root !== unowned) return true;
        rejected = true;
        return false;
      }
    })
  }, true);
  // Both live pairs score three. Dropping the displaced posting makes
  // the second owner arrive first and incorrectly selects four.
  expect(rejected).toBe(true);
  expect(result.best?.score).toBe(3);
  expect(result.best?.synsem.head.dose?.value).toBe(2);
});

it("uses the earliest compatible neighbor before production order when member ownership fails", () => {
  const left = leaf("owner", 0, 2, 1);
  const early = leaf("early", 2, 4, 2), late = leaf("late", 2, 4, 3);
  const earlyRoot = leaf("chosen", 0, 4, 4), lateRoot = leaf("other", 0, 4, 5);
  const amount = (s: HpsgSign) => s.synsem.head.dose!.value!;
  const offered: number[] = [];
  const make = (target: HpsgSign, result: HpsgSign): Rule => ({
    admission: "join",
    id: "test.bound-" + amount(target),
    daughterRelation: () => ({ left: amount, right: amount,
      admits: (a, b) => a === 1 && b === amount(target) }),
    combine(_, a, b) {
      if (a === left && b === target) {
        offered.push(amount(b));
        return result;
      }
    }
  });
  const rules = [make(late, lateRoot), make(early, earlyRoot)];
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.members", type: "dose-sign", match: (_, at) =>
      at === 0 ? [left] : at === 2 ? [early, late] : [] }],
    phraseRules: rules
  }, { bestOnly: true }, {
    rule: rules[0], apply() {}, resolve: () => false,
    independentMembers: () => ({
      memberEnds: new Int32Array([2, 2, 4, 4]),
      admits: (start, end) => start >= 2 || end <= 2,
      completeProduct: () => undefined,
      owns: () => false
    })
  }, true);
  expect(offered).toEqual([2, 3]);
  expect(result.best).toBe(earlyRoot);
});
