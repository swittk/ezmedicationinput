import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { countAndDurationRule, countFrequencyRule, timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { connectorLexicalRule, productLexicalRule } from "../src/hpsg/rules/core-rules";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
function actual<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error("Missing original " + label);
  return value;
}
it.each([
  { word: "and", coordination: "conjunction", pendingKind: "coordination" },
  { word: "OR", coordination: "disjunction", pendingKind: "alternative" }
])("keeps the original $word between a Clock and a shared-nominal Event choice", ({ word, coordination, pendingKind }) => {
  const text = "Take 1 tablet " + (word === "OR" ? "once" : "twice") + " daily as needed at 08:00 " + word + " 30 minutes before or 1 hour after dinner for 1 day";
  const locale = "en";
  const context = eventContext(tokenize(text), undefined, { locale }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const ev = eventConstituentLexicalRule();
  const join = (left: ReturnType<typeof ev.match>[number], right: ReturnType<typeof ev.match>[number]) =>
    actual(EVENT_CONSTITUENT_PHRASE_RULE.combine(context,left,right), "Event construction");
  const lex = (start: number, end: number, kind: string) => actual(ev.match(context,start).find(s =>
    s.span.end === end && s.synsem.cont.eventSyntax?.kind === kind), kind);
  const before = join(lex(10,12,"measure"),lex(12,13,"head"));
  const after = join(lex(14,16,"measure"),lex(16,17,"head"));
  const choice = join(join(before,join(lex(13,14,"connector"),after)),lex(17,18,"nominal"));
  const and = actual(connectorLexicalRule().match(context,9).find(s =>
    s.span.end === 10 && s.synsem.cont.coordinationMarker?.coordination === coordination),"original connector");
  expect(choice.synsem.head.schedule?.eventAlternatives?.map(s => [s.when,s.offset])).toMatchObject([
    [expect.any(Array),30], [expect.any(Array),60]
  ]);
  const production = UNIFY_ADJACENT.restricted!;
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared), daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context,UNIFY_ADJACENT.daughterPorts(context),relations);
  const current = actual(UTTERANCE_RULE.currentQuery!(context),"original receiver");
  const a = actual(factory.native(and),"AND source"), b = actual(factory.native(choice),"Event source");
  const state = actual(production.compose(context,actual(a.producing,"AND equation"),actual(b.producing,"Event equation"),9,10,18),"marked Event equation");
  const lc = actual(current.native(and),"AND read"), rc = actual(current.native(choice),"Event read");
  const projected = actual(current.compose(production,state,current.classify(lc),current.classify(rc),9,10,18),"marked Event current");
  const ordinary = actual(UNIFY_ADJACENT.combine(context,and,choice),"marked Event constructor");
  const result = actual(factory.compose(state,a,b,9,10,18),"native marked Event constructor");
  expect(result.sign).toBeUndefined();
  expect(factory.materialize(result).synsem).toEqual(ordinary.synsem);
  expect(ordinary.synsem.cont.coordinationMarker).toBe(and.synsem.cont.coordinationMarker);
  expect(ordinary.synsem.head.schedule?.eventAlternatives).toEqual(choice.synsem.head.schedule?.eventAlternatives);
  const receiving = current.project(production,state,projected,9,18);
  expect(receiving,"native marked Event receiving observation").toBeTruthy();
  expect(receiving).not.toMatchObject({scalarTemporal:true});
  expect(current.classify(actual(current.native(ordinary),"ordinary marked Event current")).key).toBe(projected.key);
  const rd = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in rd ? rd : rd[0];
  expect(UTTERANCE_RULE.restricted!.daughterRoles!(receiving!)).toEqual({left:roles.left(ordinary),right:roles.right(ordinary)});
  const clock = actual(timeOfDayRule().match(context,7).find(s =>
    s.span.end === 9 && s.synsem.head.schedule?.timeOfDay?.includes("08:00:00")),"08:00 Clock");
  function leaf(sign: typeof clock) {
    const source = actual(factory.native(sign),"source");
    const state = actual(source.producing,"producing equation");
    const query = current.classify(actual(current.native(sign),"current read"));
    return { sign, source, state, query };
  }
  function combine(left: ReturnType<typeof leaf>, right: ReturnType<typeof leaf>) {
    const { start } = left.sign.span, { start: split, end } = right.sign.span;
    const state = actual(production.compose(context,left.state,right.state,start,split,end),"Clock/Event equation");
    const query = actual(current.compose(production,state,left.query,right.query,start,split,end),"Clock/Event current");
    const source = actual(factory.compose(state,left.source,right.source,start,split,end),"native Clock/Event constructor");
    const sign = actual(UNIFY_ADJACENT.combine(context,left.sign,right.sign),"ordinary Clock/Event constructor");
    expect(factory.materialize(source).synsem).toEqual(sign.synsem);
    return { state, query, source, sign };
  }
  const left = combine(combine(leaf(clock),leaf(and)),leaf(choice));
  const right = combine(leaf(clock),combine(leaf(and),leaf(choice)));
  const prn = actual(prnLexicalRule().match(context,5).find(s => s.span.end === 7 &&
    s.synsem.valence.prn?.enabled && !s.synsem.valence.instructionCondition),"original as-needed qualifier");
  const qualifiedLeft = combine(combine(combine(leaf(prn),leaf(clock)),leaf(and)),leaf(choice));
  const qualifiedRight = combine(leaf(prn),right);
  for (const combined of [left,right,qualifiedLeft,qualifiedRight]) {
    const { sign, state, query } = combined;
    const syn = sign.synsem;
    expect(syn.head.schedule?.timeOfDay).toEqual(["08:00:00"]);
    expect(syn.head.schedule?.eventAlternatives?.map(s => s.offset)).toEqual([30,60]);
    expect(syn.cont.coordinationMarker).toBe(word === "OR" ? and.synsem.cont.coordinationMarker : undefined);
    expect(!!syn.valence.prn?.enabled).toBe(sign.span.start === 5);
    const projected = current.project(production,state,query,sign.span.start,18);
    expect(projected,"native Clock/Event receiving observation").toBeTruthy();
    expect(UTTERANCE_RULE.restricted!.daughterRoles!(projected!)).toEqual({left:roles.left(sign),right:roles.right(sign)});
    expect(current.classify(actual(current.native(sign),"ordinary Clock/Event current")).key).toBe(query.key);
  }
  expect(left.sign.synsem).toEqual(right.sign.synsem);
  expect(left.query.key).toBe(right.query.key);
  expect(qualifiedLeft.sign.synsem).toEqual(qualifiedRight.sign.synsem);
  expect(qualifiedLeft.query.key).toBe(qualifiedRight.query.key);

  const course = actual(countAndDurationRule().match(context,18).find(s =>
    s.span.end === context.limit && s.synsem.head.schedule?.duration === 1),"original 1-day course");
  const timedChoice = combine(leaf(choice),leaf(course));
  const input = actual(current.project(production,timedChoice.state,timedChoice.query,10,context.limit),"Event choice course receiver");
  const utterance = UTTERANCE_RULE.restricted!;
  const currentMarker = current.classify(actual(current.native(and),"original current AND"));
  const pendingState = actual(utterance.compose(context,actual(utterance.classify(context,and,0),"original AND role"),
    input,9,10,context.limit),"original pending choice course");
  const projectedPending = actual(current.compose(utterance,pendingState,currentMarker,timedChoice.query,
    9,10,context.limit),"native pending Event choice course");
  const ordinaryPending = actual(UTTERANCE_RULE.combine(context,and,timedChoice.sign),"ordinary pending choice course");
  expect(ordinaryPending.synsem.cont.utterance?.pending?.kind).toBe(pendingKind);
  expect(ordinaryPending.synsem.cont.utterance?.members[0].synsem.head.schedule).toMatchObject({
    duration: 1, eventAlternatives: [{ offset: 30 }, { offset: 60 }]
  });
  expect(current.classify(actual(current.native(ordinaryPending),"native current pending choice course")).key).toBe(projectedPending.key);

  const form = actual(productLexicalRule().match(context,2).find(s =>
    s.span.end === 3 && !!s.synsem.head.route?.productFormKey && !s.synsem.head.dose && !s.synsem.head.method),"registered tablet product form");
  const daily = actual(countFrequencyRule().match(context,3).find(s => s.span.end === 5 &&
    s.synsem.head.schedule?.frequency === (word === "OR" ? 1 : 2)),"original daily cadence");
  const plain = combine(leaf(daily),qualifiedRight);
  const rightForm = combine(leaf(form),plain);
  const prefix = combine(combine(combine(leaf(form),leaf(daily)),leaf(prn)),leaf(clock));
  const leftForm = combine(combine(prefix,leaf(and)),leaf(choice));
  for (const composed of [rightForm,leftForm]) {
    expect(composed.sign.synsem.head.route).toEqual(form.synsem.head.route);
    expect(composed.sign.synsem.head.dose).toBeUndefined();
    expect(composed.sign.synsem.head.schedule).toMatchObject({ frequency:word === "OR" ? 1 : 2, timeOfDay:["08:00:00"],
      eventAlternatives:[{offset:30},{offset:60}] });
    expect(composed.sign.synsem.valence.prn?.enabled).toBe(true);
    expect(composed.sign.synsem.cont.coordinationMarker).toBe(word === "OR" ? and.synsem.cont.coordinationMarker : undefined);
    const receiving = current.project(production,composed.state,composed.query,2,18);
    expect(receiving,"native product form plus timing receiving observation").toBeTruthy();
    expect(current.classify(actual(current.native(composed.sign),"original product form timing current")).key).toBe(composed.query.key);
  }

});
