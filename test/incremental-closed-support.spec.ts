import { selectedActionOrigin } from "../src/action-origin";
import { hasOpenActionDose } from "../src/hpsg/action-binding";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { fixedRankFeatures, signedDaughterPorts } from "./helpers/signed-daughter-ports";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";
import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgChartProvisional } from "../src/hpsg/chart";
import { constraintForest, type ForestDeductions, type ForestRankEnvelope } from "../src/hpsg/constraint-forest";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";
import { indicationMember } from "../src/hpsg/rules/prn-rules";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";

const tokens = tokenize("alpha beta gamma delta");
const context = { tokens };
type Rule = HpsgPhraseRule<typeof context>;

// These two synthetic producers declare a static upper bound and retain
// the original signed sources. The rank cap belongs to that producer's
// live receipt, not to a new or unowned provisional envelope.
function originalScopedRank(rule: Rule, source: readonly HpsgSign[], width: number):
  ForestRankEnvelope<typeof context> {
  const receipt: HpsgChartProvisional = {
    signs: source, fixedRankProducer: rule.id, boundsOnly: true,
    discard() { owner.provisional = undefined; }
  };
  const owner: { provisional?: HpsgChartProvisional } = { provisional: receipt };
  receipt.rankReceiptOwner = owner;
  return { rule, receipt: { original: receipt, source: owner }, features: 3, ownedSource: width,
    scope: { bodyEnd: width, complete: width } };
}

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
      ranking: { memberFeatures: fixedRankFeatures, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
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

function inventory(rule = staged(), admits?: (start: number, end: number) => boolean) {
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
      true, admits, undefined, undefined, undefined, deductions);
    const amounts: number[] = [];
    forest.selectComplete(s => amounts.push(s.synsem.head.dose!.value!), () => false);
    return { amounts, extend: forest.extendClosed, through: () => forest.closedThrough };
  } };
}

it.each(["append", "replace", "owned"])("mixes staged and native roots on release (%s)", mode => {
  const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const triggers = [3, 5, 7, 8];
  const keys = triggers.map(() => ({}));
  const inputs = triggers.map(value => lexicalSign({ type: "method-sign", rule: "outside",
    tokens: tokens.slice(0, 1), synsem: { head: { dose: { value } }, valence: {}, cont: {} } }));
  const seeds = [leaf("head", 0, 2, 1), leaf("tail", 2, 4, 2), ...inputs,
    leaf("outside", 1, 4, 10), leaf("outside", 1, 2, 11)];
  const join: Rule = {
    id: "test.release-choice", admission: "join", left: "method-sign", right: "dose-sign",
    daughterPorts: signedDaughterPorts,
    daughterRelation: () => ({
      left: sign => amount(sign) === 7 ? 2 : 4, right: sign => sign.span.end,
      admits: (end, partner) => end === partner
    }),
    combine(_, left) {
      switch (amount(left)) {
        case 3: return leaf("outside", 0, 4, 5, 5);
        case 5: return leaf("outside", 0, 4, 7, 7);
        case 7: return leaf("head", 0, 2, 6, 7); // Staged with the existing tail to form 8.
        default: return leaf("outside", 0, 4, mode === "replace" ? 5 : 9, 8);
      }
    }
  };
  const winners: number[] = [];
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.release", type: "word-sign", match: (_, at) =>
      seeds.filter(sign => sign.span.start === at) }],
    phraseRules: [join, staged()]
  }, { bestOnly: true }, {
    rule: join, apply() {},
    compareOwnedRoots(_, next, best) {
      if (mode !== "owned") return 0;
      // The fresh 9 outranks the staged 8, but would lose against a
      // native-only winner of 7 if the two domains were folded apart.
      const a = amount(next), b = amount(best);
      if (a === 9) return b === 8 ? 1 : b === 7 ? -1 : 0;
      if (b === 9) return a === 8 ? -1 : a === 7 ? 1 : 0;
      return 0;
    },
    daughterFactors: () => ({
      dependencies: keys,
      project: sign => sign.type === "method-sign" ? { left: keys[triggers.indexOf(amount(sign))] } : undefined,
      unmet(root, visit) {
        winners.push(amount(root));
        const key = keys[triggers.indexOf(amount(root))];
        if (key) visit(key);
      }
    })
  }, true);
  // Both last offers tie 8. An append follows the staged completion,
  // whereas a promoted 5 keeps the earlier native slot it already held.
  const expected = mode === "replace" ? 5 : mode === "owned" ? 9 : 8;
  expect(winners).toEqual([3, 5, 7, 8, expected]);
  expect(result.best?.score).toBe(8);
  expect(amount(result.best!)).toBe(expected);
});

it.each(["append", "promote", "replace"])("advances a previously native-only selection (%s)", mode => {
  const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const gates = [3, 5, 7].map(key => ({ key }));
  const heads = gates.map(({ key }) => lexicalSign({ type: "method-sign", rule: "outside",
    tokens: tokens.slice(0, 1), synsem: { head: { dose: { value: key } }, valence: {}, cont: {} } }));
  const seeds = [leaf("outside", 0, 4, 3, 3), ...heads, leaf("outside", 1, 4, 10)];
  if (mode === "promote") seeds.push(leaf("outside", 1, 2, 11), leaf("tail", 2, 4, 2));
  const join: Rule = {
    id: "test.native-release", admission: "join", left: "method-sign", right: "dose-sign",
    daughterPorts: signedDaughterPorts,
    daughterRelation: () => ({
      left: a => mode === "promote" && amount(a) === 7 ? 2 : 4,
      right: b => b.span.end, admits: (a, b) => a === b
    }),
    combine(_, a) {
      const n = amount(a);
      if (n < 7) return leaf("outside", 0, 4, n + 2, n + 2);
      if (mode === "promote") return leaf("head", 0, 2, 6, 7);
      return leaf("outside", 0, 4, mode === "replace" ? 5 : 9, 7);
    }
  };
  const obligations: number[] = [];
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.native", type: "word-sign", match: (_, at) =>
      seeds.filter(sign => sign.span.start === at) }],
    phraseRules: [join, staged()]
  }, { bestOnly: true }, {
    rule: join, apply() {},
    daughterFactors: () => ({
      dependencies: gates,
      project: sign => sign.type === "method-sign" ? { left: gates.find(gate => gate.key === amount(sign)) } : undefined,
      unmet(root, visit) {
        obligations.push(amount(root));
        const gate = gates.find(item => item.key === amount(root));
        if (gate) visit(gate);
      }
    })
  }, true);
  // The first two full arrivals are purely native. A new tied slot loses
  // to 7, a replacement of 5 keeps precedence, and an arriving head can
  // open a new staged completion with the previously stranded tail.
  const expected = mode === "promote" ? 8 : mode === "replace" ? 5 : 7;
  expect(obligations).toEqual([3, 5, 7, expected]);
  expect(amount(result.best!)).toBe(expected);
  expect(result.best?.score).toBe(mode === "promote" ? 8 : 7);
});

it("remembers a harmless new posting when its partner arrives at the next release", () => {
  const support = inventory(), first = support.read();
  expect(first.amounts).toEqual([3]);
  support.native.push(leaf("alternate", 0, 2, 6));
  first.extend?.();
  expect(support.read().amounts).toEqual([3]);
  support.native.push(leaf("other", 2, 4, 7));
  first.extend?.();
  expect(support.read().amounts).toEqual([3, 13]);
});

it("opens a previously disconnected path and rechecks its continuation on each release", () => {
  const support = inventory();
  support.native.push(leaf("a", 0, 1, 4));
  const first = support.read();
  expect(first.amounts).toEqual([3]);
  support.native.push(leaf("b", 1, 2, 5));
  first.extend?.();
  const linked = support.read();
  // The higher score can be offered first. Both supports must survive.
  expect(linked.amounts.sort((a, b) => a - b)).toEqual([3, 11]);
  support.native.push(leaf("outside", 1, 3, 20));
  linked.extend?.();
  const blocked = support.read();
  expect(blocked.amounts).toEqual([3]);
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
    daughterPorts: () => ({ left: s => s, right: s => s }),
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

it("keeps the fixed span relation during release and reopens on a newly licensed edge", () => {
  const support = inventory(staged(), (_start, end) => end === 4);
  support.native.push(leaf("a", 0, 1, 4), leaf("b", 1, 2, 5));
  const first = support.read();
  expect(first.amounts).toEqual([3]);
  // An additional partner for a still excluded internal edge cannot
  // reach the closed competition. A new complete pair must enter it.
  support.native.push(leaf("b", 1, 2, 8), leaf("alternate", 0, 2, 6));
  first.extend?.();
  expect(support.read().amounts).toEqual([3]);
  support.native.push(leaf("other", 2, 4, 7));
  first.extend?.();
  expect(support.read().amounts).toEqual([3, 13]);
});

it.each([true, false])("orders a surviving owner by the right proof live at its visit (second witness %s)", second => {
  const tokens = tokenize("one two three four five six");
  const make = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
    lexicalSign({ type, rule: "rank", tokens: tokens.slice(start, end), score,
      synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const first = make("site-sign", 0, 2, 1), owner = make("site-sign", 0, 2, 2);
  const rival = make("site-sign", 0, 2, 7);
  const driver = make("method-sign", 2, 4, 3), tail = make("instruction-sign", 4, 6, 11);
  const native = [first, driver, tail];
  const pairs = new Map<HpsgSign, { right: HpsgSign; result: HpsgSign }>();
  function stage(result: HpsgSign) {
    const { start, end } = result.span;
    const left = make("prn-sign", start, start + 1, pairs.size + 1);
    const right = make("schedule-sign", start + 1, end, pairs.size + 1);
    native.push(left, right);
    pairs.set(left, { right, result });
  }
  // The first left owner sees both old right supports. Driver 3 displaces
  // the first before the next owner is visited. Driver 4 runs just after it.
  stage(owner);
  if (second) stage(make("method-sign", 2, 4, 4));
  stage(rival);
  stage(make("method-sign", 2, 4, 5));
  stage(make("connector-sign", 2, 6, 3));
  if (second) stage(make("connector-sign", 2, 6, 4));
  stage(make("connector-sign", 2, 6, 7));
  stage(make("instruction-sign", 4, 6, 12));
  const setup: Rule = {
    id: "stage", admission: "exhaustive", left: "prn-sign", right: "schedule-sign",
    combine(_, left, right) {
      const pair = pairs.get(left);
      return pair?.right === right ? pair.result : undefined;
    }
  };
  const replace: Rule = {
    id: "replace", admission: "exhaustive", left: "method-sign", right: "instruction-sign",
    combine(_, left, right) {
      if ((left === driver) === (right === tail))
        return make("connector-sign", 2, 6, amount(left), amount(left) === 5 ? 1 : 2);
    }
  };
  const observation = (s: HpsgSign) => s.score > 1 ? 8 : amount(s) === 4 ? 3 : amount(s);
  const displaced = {};
  const join: Rule = {
    admission: "join", id: "rank-owner", left: "site-sign", right: "connector-sign",
    daughterPorts: () => ({ left: s => s, right: s => observation(s) === 3 ? displaced : s }),
    daughterRelation: () => ({ left: amount, right: observation,
      admits: (a, b) => b === 3 ? a === 1 || a === 2 : b === 5 ? a === 2 : b === 7 && a === 7 }),
    combine: (_, left) => make("dose-sign", 0, 6, amount(left), 3)
  };
  const declined = make("dose-sign", 0, 6, 9, 20);
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "live", type: "sign", match: (_, i) => native.filter(s => s.span.start === i) }],
    phraseRules: [setup, replace, join]
  }, { bestOnly: true }, {
    rule: setup, pending: () => true, resolve: () => false,
    apply(_m, _n, _s, _e, offer) { for (const [left, pair] of pairs) offer(left, pair.right); },
    independentMembers: () => ({
      memberEnds: new Int32Array([2, 2, 6, 6, 6, 6]), admits: (start, end) => start >= 2 || end <= 2,
      completeProduct: () => declined, owns: root => root !== declined
    })
  }, true);
  // Equal-ranked live partners 5 and 7. Without a live second witness the
  // rival precedes the late 5. Neither retired partner can produce a root.
  expect(result.best?.synsem.head.dose?.value).toBe(second ? 2 : 7);
});

it.each([false, true])("retains an open measured owner after composing a unit (scoped %s)", scoped => {
  const tokens = tokenize("Take 1 tablet");
  const argument = { role: AdviceArgumentRole.Amount, text: "1 tablet", span: { start: 5, end: 13 } };
  const owner: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "take" },
    args: [argument], span: { start: 0, end: 13 }, sourceText: "Take 1 tablet" };
  const other: AdviceFrame = { ...owner };
  const action = lexicalSign({ type: "method-sign", rule: "action", tokens: tokens.slice(0, 1), score: 1,
    synsem: { head: {}, valence: { instructionActions: [owner] }, cont: {} } });
  const unit = lexicalSign({ type: "dose-sign", rule: "unit", tokens: tokens.slice(2), score: 1,
    synsem: { head: { dose: { unit: "tab" } }, valence: {}, cont: {} } });
  const numeral = (frame: AdviceFrame, score: number) =>
    lexicalSign({ type: "dose-sign", rule: "number", tokens: tokens.slice(1, 2), score,
      synsem: { head: { dose: { value: 1, actionBinding: { frame, argument } } }, valence: {}, cont: {} } });
  const exact = numeral(owner, 1), different = numeral(other, 1), higher = numeral(other, 2);
  const rule: Rule = {
    id: "measure", admission: "join", daughterPorts: () => nativeDaughterPorts(),
    daughterRelation: () => ({
      left: s => s === action ? selectedActionOrigin(owner) : 1,
      right(s) {
        if (s === unit) return 1;
        const binding = s.synsem.head.dose?.actionBinding;
        return binding && hasOpenActionDose(s.synsem) ? selectedActionOrigin(binding.frame) : 0;
      },
      admits: (lhs, rhs) => lhs === rhs
    }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: () => 3, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_, sign) => ({ key: sign.evidence[0].rule }),
      daughterRoles: ({ key }) => ({
        left: key === "number" ? 1 : key === "action" ? 2 : 0,
        right: key === "unit" ? 1 : key === "amount" ? 2 : 0
      }),
      compose: (_, left) => ({ key: left.key === "number" ? "amount" : "whole" })
    },
    combine(_, left, right) {
      const score = left.score + right.score;
      if (right === unit) {
        const dose = { ...left.synsem.head.dose!, unit: right.synsem.head.dose!.unit };
        return lexicalSign({ type: "phrase-sign", rule: "amount", tokens: tokens.slice(1), score,
          synsem: { head: { dose }, valence: {}, cont: {} } });
      }
      return lexicalSign({ type: "phrase-sign", rule: "whole", tokens, score,
        synsem: { head: right.synsem.head, valence: left.synsem.valence, cont: {} } });
    }
  };
  function complete(numbers: HpsgSign[]) {
    const native = [action, ...numbers, unit];
    const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
    native.forEach((sign, index) => {
      const order = { kind: "lexical" as const, index };
      orders.set(sign, { created: order, first: order });
    });
    const forest = constraintForest({ tokens }, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      native, tokens.length, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders,
      true, undefined, undefined, undefined, scoped ? originalScopedRank(rule, native, tokens.length) : undefined);
    const roots: HpsgSign[] = [];
    forest.selectComplete(sign => roots.push(sign), () => false, undefined,
      scoped ? (sign, upper) => sign.score >= upper.score : undefined);
    return roots;
  }
  // Only the first reduction can create a measured Amount. Its numeric
  // value and unit do not establish whose argument it can discharge.
  expect(complete([higher])).toHaveLength(0);
  for (const values of [[exact], [different, exact], [higher, exact], [exact, higher]]) {
    const results = complete(values);
    expect(results).toHaveLength(1);
    const dose = results[0].synsem.head.dose!;
    expect(dose).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.actionBinding?.frame).toBe(owner);
    expect(hasOpenActionDose(results[0].synsem)).toBe(false);
  }
});

it.each([
  ["type", false], ["type", true], ["marker", false], ["marker", true], ["warning", false], ["warning", true]
] as const)(
  "keeps the eligible derived indication when %s differs (scoped %s)", (field, scoped) => {
    const source = "Take PRN pain and PRN fever";
    const tokens = tokenize(source);
    const range = (a: number, b = a) => ({ start: tokens[a].sourceStart, end: tokens[b].sourceEnd });
    const lookupRequest = { originalText: "fever", text: "fever", canonical: "fever", normalized: "fever",
      isProbe: false, inputText: source, sourceText: "fever", range: range(5) };
    const valence = { prn: { enabled: true as const, reasonText: "fever", lookupRequest,
      reasons: [{ text: "fever", lookupRequest }], sourceRange: range(4, 5) } };
    const cont = { coordinationMarker: { coordination: "conjunction" as const, sourceRange: range(3) } };
    const synsem = { head: {}, valence, cont };
    const start = lexicalSign({ type: "method-sign", rule: "start", tokens: tokens.slice(0, 3), score: 1,
      synsem: { head: {}, valence: {}, cont: {} } });
    const link = lexicalSign({ type: "connector-sign", rule: "link", tokens: tokens.slice(3, 4), score: 1,
      synsem: { head: {}, valence: {}, cont } });
    const tail = (rival: boolean, score: number) => lexicalSign({
      type: rival && field === "marker" ? "instruction-sign" : "prn-sign", rule: "reason", score,
      tokens: tokens.slice(4), warnings: rival && field === "warning" ? ["unresolved"] : undefined,
      synsem: { head: {}, valence, cont: rival && field === "type" ? cont : {} }
    });
    const rule: Rule = {
      id: "derived-indication", admission: "join", daughterPorts: () => nativeDaughterPorts(),
      daughterRelation: () => ({
        left: s => s === link ? 1 : 2,
        right: s => s.span.start === 4 ? 1 : indicationMember(s)?.marked ? 2 : 0,
        admits: (a, b) => a === b
      }),
      restricted: {
        nativeConstraintEdges: () => true, stableDaughters: () => true,
        ranking: { memberFeatures: () => 3, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 1 },
        classify: (_, sign) => ({ key: sign.evidence[0].rule }),
        daughterRoles: ({ key }) => ({
          left: key === "link" ? 1 : key === "start" ? 2 : 0,
          right: key === "reason" ? 1 : key === "marked" ? 2 : 0
        }),
        compose: (_, l) => ({ key: l.key === "link" ? "marked" : "complete" })
      },
      combine(_, left, right) {
        const score = left.score + right.score;
        if (left === start) {
          if (!indicationMember(right)?.marked) return;
          const phrase = lexicalSign({ type: "phrase-sign", rule: "complete", tokens, score, synsem: right.synsem });
          return { ...phrase, evidence: [...left.evidence, ...right.evidence, ...phrase.evidence] };
        }
        // Both daughters produce the same SYNSEM and coverage. The marker
        // proof, phrase type and unresolved warnings survive independently.
        const adjunct = !!right.synsem.cont.coordinationMarker;
        const type = adjunct ? "head-adjunct-phrase" : "head-marker-phrase";
        const fs = combineSignFeatureStructures(left.fs, right.fs, type, "right", synsem);
        if (!fs) throw new Error("Missing derived phrase");
        return { type, fs, score, synsem, span: { start: 3, end: 6 }, tokens: tokens.slice(3),
          consumedTokenIndices: [3, 4, 5], warnings: right.warnings,
          evidence: [...left.evidence, ...right.evidence, { rule: "marked", tokenIndices: [3, 4, 5] }],
          construction: { kind: adjunct ? "head-adjunct" : "head-marker", headSide: "right",
            leftType: left.type, rightType: right.type } };
      }
    };
    const closes = (...endings: HpsgSign[]) => {
      const native = [start, link, ...endings];
      const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
      native.forEach((sign, index) => {
        const order = { kind: "lexical" as const, index };
        orders.set(sign, { first: order, created: order });
      });
      const forest = constraintForest({ tokens }, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
        native, tokens.length, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score, orders,
        true, undefined, undefined, undefined, scoped ? originalScopedRank(rule, native, tokens.length) : undefined);
      const roots: HpsgSign[] = [];
      forest.selectComplete(sign => roots.push(sign), () => false, undefined,
        scoped ? (sign, upper) => sign.score >= upper.score : undefined);
      return roots.map(s => s.synsem.valence.prn?.reasonText);
    };
    const good = tail(false, 1), wrong = tail(true, 1), stronger = tail(true, 2);
    expect(closes(wrong)).toEqual([]);
    expect(closes(good)).toEqual(["fever"]);
    expect([closes(wrong, good), closes(good, stronger), closes(stronger, good)])
      .toEqual([["fever"], ["fever"], ["fever"]]);
  });

it.each(["stable", "activated", "switched", "arrival"])("rechecks the complete staged and native competition (%s)", mode => {
  const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const gates = Array.from({ length: 8 }, () => ({}));
  const left = gates.map((_, index) => lexicalSign({
    type: "method-sign", tokens: tokens.slice(0, 1), rule: "outside",
    synsem: { head: { dose: { value: index + 10 } }, valence: {}, cont: {} }
  }));
  const right = leaf("outside", 1, 2, 4);
  const seeds = [leaf("head", 0, 2, 1), leaf("tail", 2, 4, 2), leaf("outside", 0, 4, 5, 9), ...left, right];
  if (mode === "arrival") seeds.push(leaf("outside", 1, 4, 6));
  let activated = false;
  const join: Rule = {
    id: "test.release", admission: "join", left: "method-sign", right: "dose-sign",
    daughterPorts: signedDaughterPorts,
    daughterRelation: () => ({
      left: head => mode === "arrival" && head === left[7] ? 4 : 2, right: other => other.span.end,
      admits: (a, b) => a === b
    }),
    combine(_, head, other) {
      if ((mode === "activated" || mode === "switched") && head === left[7]) activated = true;
      return leaf("outside", 0, other.span.end, amount(head));
    }
  };
  // The staged completion outranks the stronger native five, while a
  // newly arriving complete seventeen would take priority over both.
  function compare(_: typeof context, next: HpsgSign, incumbent: HpsgSign) {
    if (activated) return 0;
    const rank = (s: HpsgSign) => amount(s) === 17 ? 2 : amount(s) === 3 ? 1 : 0;
    return rank(next) - rank(incumbent);
  }
  const winners: number[] = [];
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.inputs", type: "word-sign", match: (_, i) =>
      seeds.filter(s => s.span.start === i) }],
    phraseRules: [join, staged()]
  }, { bestOnly: true }, {
    rule: join, apply() {}, compareOwnedRoots: compare,
    fixedOwnedRoots: {
      compare,
      current: () => mode === "switched" ? (activated ? "later" : "initial") : !activated
    },
    daughterFactors: () => ({
      dependencies: gates,
      project: sign => sign.type === "method-sign" ? { left: gates[amount(sign) - 10] } : undefined,
      unmet(root, visit) {
        const gate = gates[winners.length];
        winners.push(amount(root));
        if (gate) visit(gate);
      }
    })
  }, true);
  const expected = mode === "arrival" ? 17 : mode === "activated" || mode === "switched" ? 5 : 3;
  expect(winners).toEqual([...gates.map(() => 3), expected]);
  expect(amount(result.best!)).toBe(expected);
});
