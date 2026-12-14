import { expect, it, onTestFinished } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { UNIFY_ADJACENT, UTTERANCE_RULE, EVENT_CONSTITUENT_PHRASE_RULE as REGISTERED_EVENT } from "../src/hpsg/clause-parser";
import { eventConstituentPhraseRule } from "../src/hpsg/event-constituents";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
import { constraintForest, type ForestDaughterRelations } from "../src/hpsg/constraint-forest";
import { parseHpsgChart, canCombine, chartObservations } from "../src/hpsg/chart";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import type { HpsgGrammar, HpsgSign } from "../src/hpsg/signature";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";


function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

it("excludes the actual pending Utterance from its adjacent native Event receiver", () => {
  const f = nativeIndependentOwnerReadings(true, false, true);
  const marker = required(f.sequence, "sequence marker"), head = required(f.eventHead, "Event head");
  const source = required(UNIFY_ADJACENT.restricted, "original independent producer");
  const utterance = utterancePhraseRule(source), receiver = required(utterance.restricted, "original Utterance producer");
  const current = utteranceCurrentQuery(source, receiver, f.context);
  const event = eventConstituentPhraseRule(() => current);
  const plan = compileDaughterPlan(event, f.context), query = required(plan.currentQuery, "Event current query");
  expect(plan.constraint).toBeUndefined();
  expect(query.operation).not.toBe(current.operation);
  const l = required(query.native(marker), "current sequence marker");
  const li = required(query.classify(l), "sequence interface");
  const left = required(receiver.classify(f.context, marker, 1), "actual marker active");
  for (let i = 0; i < f.arms.length; i++) {
    const root = f.arms[i].root;
    const pending = required(utterance.combine(f.context, marker, root), "actual pending native Utterance");
    expect(head.span.end).toBe(pending.span.start);
    expect(pending.synsem.cont.eventSyntax).toBeUndefined();
    expect(event.combine(f.context, head, pending)).toBeUndefined();
    const right = required(receiver.classify(f.context, root, i + 2), "actual body active");
    const active = required(receiver.compose(f.context, left, right,
      marker.span.start, root.span.start, root.span.end), "original pending active");
    const r = required(query.native(root), "current body"), ri = required(query.classify(r), "body interface");
    const pure = required(query.compose(receiver, active, li, ri,
      marker.span.start, root.span.start, root.span.end), "pending Event query interface");
    const transferred = required(query.transfer(receiver, active, l, r,
      marker.span.start, root.span.start, root.span.end), "pending current transfer");
    const native = required(query.native(pending), "actual pending native current");
    expect(required(query.classify(transferred), "transferred interface").key).toBe(pure.key);
    expect(required(query.classify(native), "native pending interface").key).toBe(pure.key);
    expect(query.project(receiver, active, pure, pending.span.start, pending.span.end)).toBeUndefined();
    expect(query.project({ ...receiver }, active, pure, pending.span.start, pending.span.end)).toBeNull();
    expect(query.project(source, active, pure, pending.span.start, pending.span.end)).toBeNull();
    expect(query.compose({ ...receiver }, active, li, ri,
      marker.span.start, root.span.start, root.span.end)).toBeNull();
    expect(pending.synsem.cont.utterance!.members[0].synsem.valence.site).toBe(root.synsem.valence.site);
  }
});


it("requests the original post-head source before Event construction and preserves its other consumer", () => {
  const f = nativeIndependentOwnerReadings(true, false, true);
  const marker = required(f.sequence, "sequence marker"), head = required(f.eventHead, "Event head");
  const inputs = [head, marker, ...f.arms.map(arm => arm.root)];
  const rules = [UTTERANCE_RULE, UNIFY_ADJACENT, REGISTERED_EVENT];
  const grammar: HpsgGrammar<HpsgClauseContext> = { lexicalRules: [], phraseRules: rules };
  const relations: ForestDaughterRelations<HpsgClauseContext> = new Map();
  for (const rule of rules) relations.set(rule, compileDaughterPlan(rule, f.context));
  const plan = relations.get(REGISTERED_EVENT)!;
  expect(plan.production).toBe(REGISTERED_EVENT);
  expect(plan.constraint).toBeUndefined();
  expect(plan.currentQuery).toBeDefined();
  const expected = f.arms.map(arm =>
    required(UTTERANCE_RULE.combine(f.context, marker, arm.root), "original native pending source"));
  for (const source of expected) expect(REGISTERED_EVENT.combine(f.context, head, source)).toBeUndefined();
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < inputs.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(inputs[i], { created: order, first: order });
  }
  const observations = chartObservations(f.context);
  onTestFinished(observations.close);
  const currentPair = Object.assign((...args: Parameters<typeof canCombine>) => canCombine(...args), {
    native: canCombine, observe: observations.observeWork,
    writeLiveProperty: f.context.writeLiveProperty
  });
  const forest = constraintForest(f.context, grammar, new Set([UTTERANCE_RULE, UNIFY_ADJACENT]),
    inputs, f.tokens.length, (_type, _synsem, _consumed, score, _evidence, incumbent) => score - incumbent.score, orders, false, undefined, undefined, relations, undefined, undefined, currentPair);
  const nodes = Array.from(forest.prepareBoundary(head.span.end, false));
  const original = nodes.filter(node => node.start === head.span.end && node.end === f.tokens.length &&
    node.producer?.plan.production === UTTERANCE_RULE && node.edges.length > 0);
  expect(original.length, "an actual original foreign source exists after the head").toBeGreaterThan(0);
  const received: HpsgSign[] = [];
  const request = { rule: REGISTERED_EVENT, plan, current: head, neighborsOnLeft: false,
    boundary: head.span.end, live: () => true };
  const reader = forest.ordinary([request], (actual, sign) => {
    expect(actual).toBe(request);
    received.push(sign);
    REGISTERED_EVENT.combine(f.context, head, sign);
  });
  expect(forest.stats.ordinaryRequests).toBe(1);
  expect(forest.stats.ordinarySourceNodes).toBeGreaterThan(0);
  expect(forest.stats.ordinaryProjectedEdges).toBeGreaterThan(0);
  expect(forest.stats.ordinaryExcludedEdges).toBeGreaterThan(0);
  expect(forest.stats.ordinarySourceCuts).toBe(0);
  expect(reader.peek()).toBeUndefined();
  expect(forest.stats.constructivePairs).toBe(0);
  expect(received).toEqual([]);
  reader.close();

  // The Event receiver's exclusion cannot erase this source for an ordinary
  // diagnostic consumer. It still constructs both actual Site-owner readings.
  forest.all();
  const actual = forest.output.filter(sign => sign.span.start === marker.span.start &&
    sign.span.end === f.tokens.length && !!sign.synsem.cont.utterance);
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < actual.length; i++) {
    expect(actual[i].synsem).toEqual(expected[i].synsem);
    const member = actual[i].synsem.cont.utterance!.members[0].synsem;
    expect(member.valence.site).toBe(f.arms[i].root.synsem.valence.site);
    expect(original.some(node => node.live?.some(value => value.sign === actual[i]))).toBe(true);
  }
  expect(received).toEqual([]);
});

it("retains actual native Event admission in the ordinary chart with staged producers present", () => {
  const f = nativeIndependentOwnerReadings();
  const start = f.starts[0];
  const head = required(eventConstituentLexicalRule().match(f.context, start + 3)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head"), "original Event head");
  const reference = required(proceduralActionLexicalRule().match(f.context, start + 4)
    .find(sign => sign.span.end === f.bodies[0].event.span.end), "original Activity reference");
  const expected = required(REGISTERED_EVENT.combine(f.context, head, reference), "original native Event");
  const inputs = [head, reference];
  const grammar: HpsgGrammar<HpsgClauseContext> = {
    lexicalRules: [{ id: "actual-native-event-inputs", type: "sign", match(_context, at) {
      return inputs.filter(sign => sign.span.start === at);
    } }],
    phraseRules: [UTTERANCE_RULE, UNIFY_ADJACENT, REGISTERED_EVENT]
  };
  const result = parseHpsgChart(f.context, grammar, { bestOnly: true });
  const actual = result.best;
  expect(actual, "the existing ordinary native Event operation is still reached").toBeDefined();
  expect(actual!.synsem).toEqual(expected.synsem);
  expect(actual!.synsem.cont.eventSyntax).toMatchObject({ kind: "phrase" });
});
