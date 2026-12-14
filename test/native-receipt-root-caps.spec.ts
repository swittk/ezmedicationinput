import { expect, it } from "vitest";
import { constraintForest, type ForestRankEnvelope } from "../src/hpsg/constraint-forest";
import type { HpsgChartProvisional } from "../src/hpsg/chart";
import { lexicalSign, type HpsgActiveConstraint, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { utterancePhraseRule } from "../src/hpsg/utterance";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";

it.each(["owned source", "features"])("releases an original receipt's %s cap on an existing pending root", kind => {
  const text = "first second", tokens = tokenize(text);
  const context: HpsgClauseContext = {
    tokens, state: new ParserState(text, tokens), limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (a: number, b: number) => text.slice(a, b) } as HpsgClauseContext["deps"])
  };
  const word = (start: number, end: number, value: number, width: number, score: number) => lexicalSign({
    type: "word-sign", rule: "test.receipt-cap", tokens: tokens.slice(start, end), score,
    synsem: { head: { dose: { value } }, valence: { temporal: {
      doseRanges: width ? [{ start: 0, end: width }] : []
    } }, cont: {} }
  });
  const amount = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const width = (sign: HpsgSign) => sign.synsem.valence.temporal!.doseRanges![0]?.end ?? 0;
  const input = [word(0, 1, 1, 2, 10), word(0, 1, 10, 5, 1), word(1, 2, 100, 0, 0)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < input.length; index++) {
    const order = { kind: "lexical" as const, index };
    orders.set(input[index], { created: order, first: order });
  }
  interface Active extends HpsgActiveConstraint { own: number; feat: number }
  const calls = { classify: 0, compose: 0, body: 0, family: 0, rank: 0 };
  const originalSourceBound = utterancePhraseRule().restricted!.ranking!.familyOwnedSourceBound!;
  const rule: HpsgPhraseRule<HpsgClauseContext> = {
    id: "test.original-receipt-cap", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _native, retain) {
          calls.rank++;
          retain?.(() => true);
          return 7;
        },
        memberCount: () => 1,
        featureBound: active => (active as Active).feat,
        ownedSourceBound: active => (active as Active).own,
        familyOwnedSourceBound(current, native, features, retain) {
          calls.family++;
          return originalSourceBound(current, native, features, retain);
        },
        scoreIncrement: 0, evidenceIncrement: 0
      },
      classify(_context, sign) {
        calls.classify++;
        const rank = amount(sign) >= 100 ? 0 : amount(sign) >= 10 ? 5 : 2;
        return { key: amount(sign) >= 100 ? "tail" : amount(sign) >= 10 ? "b" : "a",
          own: kind === "owned source" ? rank : 1,
          feat: kind === "features" ? rank : 1 } as Active;
      },
      daughterRoles: active => active.key === "tail" ? { left: 0, right: 1 }
        : active.key === "a" || active.key === "b" ? { left: 1, right: 0 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        calls.compose++;
        return right.key === "tail" && (left.key === "a" || left.key === "b")
          ? { key: "root:" + left.key, own: (left as Active).own, feat: (left as Active).feat } as Active : undefined;
      }
    },
    combine(_context, left, right) {
      calls.body++;
      return word(0, 2, amount(left) + amount(right), width(left), left.score + right.score);
    }
  };
  const receipt: HpsgChartProvisional = {
    signs: [input[0], input[2]], fixedRankProducer: rule.id,
    discard() { owner.provisional = undefined; }
  };
  const owner: { provisional: HpsgChartProvisional | undefined } = { provisional: receipt };
  receipt.rankReceiptOwner = owner;
  const envelope: ForestRankEnvelope<HpsgClauseContext> = {
    rule, features: kind === "features" ? 2 : 1, ownedSource: kind === "owned source" ? 2 : 1,
    receipt: { original: receipt, source: owner }
  };
  const grammar = { lexicalRules: [], phraseRules: [rule] }, staged = new Set([rule]), compare = () => 0;
  const forest = constraintForest(context, grammar, staged,
    input, 2, compare, orders, true, undefined, undefined, undefined, envelope);
  let best: HpsgSign | undefined;
  const bounds: number[] = [], maxima: number[] = [];
  const select = () => forest.selectComplete(sign => {
    // The issued receipt owns only its signed first reading. Its release
    // admits the other existing reading through this same selection owner.
    if (owner.provisional && amount(sign) !== 101) return;
    if (!best || width(sign) > width(best)) best = sign;
  }, upper => {
    const rank = kind === "features" ? upper.features : upper.ownedSource ?? Infinity;
    bounds.push(rank); maxima.push(upper.maximumFeatures);
    return !!best && (rank < width(best) || rank === width(best) && upper.score <= best.score);
  });
  select();
  expect(amount(best!)).toBe(101);
  const roots = [...forest.prepareBoundary(0, false)].filter(node => node.end === 2 && !node.nativeChoices);
  const pending = roots.find(node => node.active.key === "root:b")!, edge = pending.edges[0];
  expect(pending.live?.filter(value => value.live) ?? []).toEqual([]);
  expect(calls).toEqual({ classify: 3, compose: 2, body: 1, family: 1, rank: 1 });
  for (let index = 0; index < input.length; index++)
    Object.defineProperty(input, index, { get() { throw new Error("Re-read the original receipt input prefix"); } });
  receipt.discard();
  expect(forest.reopen(context, grammar, staged, input, 2, compare, orders, true)).toBe(true);
  bounds.length = maxima.length = 0;
  select();
  expect(amount(best!)).toBe(110);
  expect(bounds).toContain(5);
  if (kind === "features") expect(maxima).toContain(5);
  expect(calls).toEqual({ classify: 3, compose: 2, body: 2, family: 1, rank: 1 });
  expect(pending.edges).toEqual([edge]);
  expect([...forest.prepareBoundary(0, false)].filter(node => node.end === 2 && !node.nativeChoices)).toEqual(roots);
});
