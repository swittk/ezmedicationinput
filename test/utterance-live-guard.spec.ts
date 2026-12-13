import { expect, it } from "vitest";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { markedAdjunctRule, terminalDelimiter, utterancePhraseRule } from "../src/hpsg/utterance";

it.each([".", ", as needed"])("rechecks the measured root on replay with %s", ending => {
  const source = "Take 1 tablet in the morning" + ending;
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const cut = tokens.findIndex(t => t.original === ending[0]);
  const left = parseHpsgClause({ ...context, limit: cut });
  const marker = connectorLexicalRule().match(context, cut).find(terminalDelimiter);
  const adjunct = cut + 1 < tokens.length ? prnLexicalRule().match(context, cut + 1).find(s => s.span.end === tokens.length) : undefined;
  const right = ending === "." ? marker : marker && adjunct && markedAdjunctRule().combine(context, marker, adjunct);
  if (!left || !right) throw new Error("Expected the measured clause and its final daughter");
  if (adjunct) expect(right.type).toBe("utterance-adjunct-phrase");
  const rule = utterancePhraseRule();
  const witness = rule.combine(context, left, right);
  expect(witness?.span.end).toBe(tokens.length);
  const live = rule.restricted?.liveAdmits;
  expect(live).toBeDefined();
  nativeUnificationContext(context.deps);
  const terms = [left, right];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const retained: ForestDeductions<HpsgClauseContext> = new Map();
  for (const [index, term] of terms.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(term, { first: event, created: event });
  }
  const select = () => {
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      terms, tokens.length, () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.all();
    return forest;
  };
  const snapshot = () => rule.restricted!.unchangedAdmission!(context);
  const idle = snapshot();
  expect(idle?.()).toBe(true);
  const roots: { sign?: HpsgSign }[] = [{ sign: left }];
  context.clinicalCache.measuredOpening = Object.assign(() => roots[0].sign === left, { sources: [roots] });
  expect(idle?.()).toBe(false);
  const occupied = snapshot();
  expect(occupied?.()).toBe(true);
  roots[0].sign = undefined;
  roots.push({ sign: witness });
  expect(occupied?.()).toBe(false);
  let root: HpsgSign | undefined;
  context.clinicalCache.measuredOpening = (a, b) => a === left && b === right && root === witness;
  expect(live!(context, left, right)).toBe(true);
  expect(snapshot()).toBeUndefined();
  const initial = select();
  expect(initial.output).toHaveLength(1);
  expect(initial.stats.constructivePairs).toBe(1);
  root = witness;
  expect(live!(context, left, right)).toBe(false);
  expect(rule.combine(context, left, right)).toBeUndefined();
  expect(select().output).toHaveLength(0);
  root = undefined;
  const resumed = select();
  expect(resumed.output[0]).toBe(initial.output[0]);
  expect(resumed.stats.constructivePairs).toBe(0);
  expect(live!(context, left, right)).toBe(true);
  const restored = rule.combine(context, left, right);
  expect(restored?.span).toEqual(witness?.span);
  const measured = (sign: HpsgSign | undefined) => sign?.synsem.cont.utterance?.members.map(({ synsem }) =>
    [synsem.head.dose?.value, synsem.head.schedule?.when]);
  expect(measured(restored)).toEqual(measured(witness));
});
