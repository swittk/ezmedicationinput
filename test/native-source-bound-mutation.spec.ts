import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { lexicalSign, type HpsgActiveConstraint, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { utterancePhraseRule } from "../src/hpsg/utterance";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";

it("publishes a widened original source cap to an existing pending root", () => {
  const source = "first second", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    tokens, state: new ParserState(source, tokens), limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (a: number, b: number) => source.slice(a, b) } as HpsgClauseContext["deps"])
  };
  const word = (start: number, end: number, amount: number, width: number, score: number) => lexicalSign({
    type: "word-sign", tokens: tokens.slice(start, end), rule: "test.source-cap", score,
    synsem: { head: { dose: { value: amount } },
      valence: { temporal: { doseRanges: width ? [{ start: 0, end: width }] : [] } }, cont: {} }
  });
  const amount = (value: HpsgSign) => value.synsem.head.dose!.value!;
  const width = (value: HpsgSign) => value.synsem.valence.temporal!.doseRanges![0]?.end ?? 0;
  const input = [word(0, 1, 1, 2, 10), word(0, 1, 10, 1, 1), word(1, 2, 100, 0, 0)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0;
  const born = (value: HpsgSign) => {
    const event = { kind: "lexical" as const, index: ordinal++ };
    orders.set(value, { created: event, first: event });
  };
  input.forEach(born);
  interface Active extends HpsgActiveConstraint { own: number }
  const calls = { classify: 0, compose: 0, bodies: 0 };
  const rule: HpsgPhraseRule<HpsgClauseContext> = {
    id: "test.original-source-cap", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _input, retain) { retain?.(() => true); return 7; },
        memberCount: () => 1, featureBound: () => 1,
        ownedSourceBound: active => (active as Active).own,
        familyOwnedSourceBound: utterancePhraseRule().restricted!.ranking!.familyOwnedSourceBound,
        scoreIncrement: 0, evidenceIncrement: 0
      },
      classify(_context, value) {
        calls.classify++;
        return { key: amount(value) >= 100 ? "tail" : amount(value) >= 10 ? "b" : "a",
          own: amount(value) >= 100 ? 0 : amount(value) >= 10 ? 5 : 2 } as Active;
      },
      daughterRoles: active => active.key === "tail" ? { left: 0, right: 1 }
        : active.key === "a" || active.key === "b" ? { left: 1, right: 0 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        calls.compose++;
        return (left.key === "a" || left.key === "b") && right.key === "tail"
          ? { key: "root:" + left.key, own: (left as Active).own } as Active : undefined;
      }
    },
    combine(_context, left, right) {
      calls.bodies++;
      return word(left.span.start, right.span.end, amount(left) + amount(right), width(left), left.score + right.score);
    }
  };
  const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    input, 2, () => 0, orders, true);
  let best: HpsgSign | undefined;
  const observed: number[] = [];
  const select = () => forest.selectComplete(value => {
    if (!best || width(value) > width(best) || width(value) === width(best) && value.score > best.score) best = value;
  }, upper => {
    observed.push(upper.ownedSource ?? Infinity);
    return !!best && upper.ownedSource !== undefined &&
      (upper.ownedSource < width(best) || upper.ownedSource === width(best) && upper.score <= best.score);
  });
  select();
  expect(width(best!)).toBe(2);
  expect(calls.bodies).toBe(1);
  const roots = [...forest.prepareBoundary(0, false)].filter(node => node.end === 2 && !node.nativeChoices);
  const pending = roots.find(node => node.active.key === "root:b")!, edge = pending.edges[0];
  expect(pending.live?.filter(value => value.live) ?? []).toEqual([]);
  const classified = calls.classify, composed = calls.compose;
  const next = word(0, 1, 20, 5, 1);
  born(next); input.push(next); forest.nativeChanged(undefined, next, input.length - 1);
  observed.length = 0;
  select();
  expect(width(best!)).toBe(5);
  expect(amount(best!)).toBe(120);
  expect(observed).toContain(5);
  expect(calls.classify - classified).toBe(1);
  expect(calls.compose).toBe(composed);
  expect(pending.edges).toEqual([edge]);
  expect([...forest.prepareBoundary(0, false)].filter(node => node.end === 2 && !node.nativeChoices)).toEqual(roots);
});
