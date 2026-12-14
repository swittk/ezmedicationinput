import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { timingLexicalRule, dayRangeLexicalRule, timeOfDayRule, eventTimingPhraseRule } from "../src/hpsg/rules/timing-rules";
import { parseHpsgClause, UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";

function required<T>(value: T | undefined | null, label: string): T {
  if (value === undefined || value === null) throw new Error("Missing actual " + label);
  return value;
}

it("retains the original selected calendar argument after native weekday construction", () => {
  const text = "Skip the drops in the right eye on Mondays, then skip the drops in the right eye on Fridays.";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  parseHpsgClause(context);
  const bounds = required(context.clinicalCache.calendarArguments, "original calendar argument publications");
  expect(bounds.size).toBeGreaterThan(0);
  const production = UNIFY_ADJACENT.restricted!;
  const receiver = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original Utterance current query");
  const receiverRelations = UTTERANCE_RULE.daughterRelation!(context);
  const receiverRoles = "admits" in receiverRelations ? receiverRelations : receiverRelations[0];
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  let checked = 0;
  for (let at = 0; at < context.tokens.length; at++) {
    for (const head of connectorLexicalRule().match(context, at)) {
      for (const rule of [timingLexicalRule(), dayRangeLexicalRule()]) {
        for (const nominal of rule.match(context, head.span.end)) {
          if (!bounds.has(nominal.span.end)) continue;
          const ordinary = UNIFY_ADJACENT.combine(context, head, nominal);
          if (!ordinary?.synsem.valence.temporal?.constraints?.length) continue;
          const left = required(factory.native(head), "registered calendar connector source");
          const right = required(factory.native(nominal), "registered weekday source");
          const state = required(production.compose(context, required(left.producing, "connector interface"),
            required(right.producing, "weekday interface"), head.span.start, nominal.span.start, nominal.span.end),
            "original weekday producing equation");
          const a = required(current.native(head), "actual marker current"),
            b = required(current.native(nominal), "actual weekday current");
          const pure = required(current.compose(production, state,
            required(current.classify(a), "marker current interface"),
            required(current.classify(b), "weekday current interface"),
            head.span.start, nominal.span.start, nominal.span.end), "pure receiving equation");
          const transferred = required(current.transfer(production, state, a, b,
            head.span.start, nominal.span.start, nominal.span.end), "original current transfer");
          expect(required(current.classify(transferred), "transferred receiving interface").key).toBe(pure.key);
          expect(required(current.classify(required(current.native(ordinary), "actual weekday mother current")),
            "original receiving interface").key).toBe(pure.key);
          const projected = required(current.project(production, state, pure, head.span.start, nominal.span.end),
            "actual scalar Utterance receiver");
          const observed = receiver.classify(context, ordinary, 0);
          expect(receiver.daughterRoles!(projected)).toStrictEqual({
            left: receiverRoles.left(ordinary), right: receiverRoles.right(ordinary)
          });
          expect((projected as { nativeConstraints?: unknown }).nativeConstraints)
            .toStrictEqual((observed as { nativeConstraints?: unknown }).nativeConstraints);
          expect(Number.isFinite((projected as { featureBound?: number }).featureBound)).toBe(true);
          const source = required(factory.compose(state, left, right, head.span.start, nominal.span.start, nominal.span.end),
            "original native weekday factory");
          expect(source.sign).toBeUndefined();
          for (const relation of relations) {
            expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(ordinary));
            expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(ordinary));
          }
          expect(factory.materialize(source).synsem).toStrictEqual(ordinary.synsem);
          checked++;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
});


it.each([
  { phrase: "at 08:00 on Friday", schedule: { dayOfWeek: ["fri"], timeOfDay: ["08:00:00"] } },
  { phrase: "on Friday at 08:00", schedule: { dayOfWeek: ["fri"], timeOfDay: ["08:00:00"] } },
  { phrase: "in the morning on Monday", schedule: { dayOfWeek: ["mon"], when: ["MORN"] } },
  { phrase: "on Monday in the morning", schedule: { dayOfWeek: ["mon"], when: ["MORN"] } }
])("retains the original scalar Time receiving composition: $phrase", ({ phrase, schedule }) => {
  const text = "Pour 2 mL into your palm and rub onto your scalp " + phrase + ".";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const production = UNIFY_ADJACENT.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  const declared = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in declared ? declared : declared[0];
  const declaredSource = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declaredSource ? [declaredSource] : declaredSource),
    daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const days = [], times = [];
  for (let at = 0; at < context.limit; at++) {
    for (const marker of connectorLexicalRule().match(context, at)) {
      for (const nominal of timingLexicalRule().match(context, marker.span.end)) {
        if (!nominal.synsem.head.schedule?.dayOfWeek?.length) continue;
        const day = UNIFY_ADJACENT.combine(context, marker, nominal);
        if (day) days.push(day);
      }
    }
    for (const rule of [timeOfDayRule(), eventTimingPhraseRule()]) {
      for (const time of rule.match(context, at)) {
        if (time.synsem.head.schedule?.timeOfDay?.length || time.synsem.head.schedule?.when?.length) times.push(time);
      }
    }
  }
  let checked = 0;
  for (const day of days) for (const time of times) {
    const left = day.span.end === time.span.start ? day : time;
    const right = left === day ? time : day;
    if (left.span.end !== right.span.start) continue;
    const ordinary = UNIFY_ADJACENT.combine(context, left, right);
    if (!ordinary) continue;
    const leftSource = required(factory.native(left), "actual left Time source");
    const rightSource = required(factory.native(right), "actual right Time source");
    const state = required(production.compose(context, required(leftSource.producing, "left producing interface"),
      required(rightSource.producing, "right producing interface"), left.span.start, right.span.start, right.span.end),
      "original paired Time producing equation");
    const a = required(current.native(left), "left Time current"),
      b = required(current.native(right), "right Time current");
    const pure = required(current.compose(production, state,
      required(current.classify(a), "left Time interface"), required(current.classify(b), "right Time interface"),
      left.span.start, right.span.start, right.span.end), "original paired Time current equation");
    const transferred = required(current.transfer(production, state, a, b,
      left.span.start, right.span.start, right.span.end), "original paired Time transfer");
    expect(required(current.classify(transferred), "paired Time transfer interface").key).toBe(pure.key);
    expect(required(current.classify(required(current.native(ordinary), "ordinary paired Time current")),
      "ordinary paired Time interface").key).toBe(pure.key);
    const projection = required(current.project(production, state, pure, left.span.start, right.span.end),
      "paired Time Utterance receiver");
    const projected = projection as { nativeConstraints?: unknown; position?: unknown; featureBound?: number };
    const expected = UTTERANCE_RULE.restricted!.classify(context, ordinary, 0, 8) as {
      nativeConstraints?: unknown; position?: unknown
    };
    expect(projected.nativeConstraints).toStrictEqual(expected.nativeConstraints);
    expect(projected.position).toStrictEqual(expected.position);
    expect(UTTERANCE_RULE.restricted!.daughterRoles!(projection))
      .toStrictEqual({ left: roles.left(ordinary), right: roles.right(ordinary) });
    expect(Number.isFinite(projected.featureBound)).toBe(true);
    const source = required(factory.compose(state, leftSource, rightSource,
      left.span.start, right.span.start, right.span.end), "original paired Time native factory");
    expect(source.sign).toBeUndefined();
    for (const relation of relations) {
      expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(ordinary));
      expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(ordinary));
    }
    expect(factory.materialize(source).synsem).toStrictEqual(ordinary.synsem);
    expect(ordinary.synsem.head.schedule).toMatchObject(schedule);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});


it.each([
  "at 08:00 on Friday", "on Friday at 08:00",
  "in the morning on Monday", "on Monday in the morning"
])("retains the current Time member after its leading conjunction: %s", phrase => {
  const prefix = "Pour 2 mL into your palm and rub onto your scalp at 18:00 on Thursday and ";
  const text = prefix + phrase + ".";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const start = context.tokens.findIndex(token => token.sourceStart === prefix.length);
  expect(start).toBeGreaterThan(0);
  const marker = required(connectorLexicalRule().match(context, start - 1)
    .find(sign => sign.span.end === start && sign.synsem.cont.coordinationMarker?.coordination === "conjunction"),
    "original conjunction lexical daughter");
  const days = [], times = [];
  for (let at = start; at < context.limit; at++) {
    for (const head of connectorLexicalRule().match(context, at)) {
      for (const nominal of timingLexicalRule().match(context, head.span.end)) {
        if (!nominal.synsem.head.schedule?.dayOfWeek?.length) continue;
        const day = UNIFY_ADJACENT.combine(context, head, nominal);
        if (day) days.push(day);
      }
    }
    for (const rule of [timeOfDayRule(), eventTimingPhraseRule()]) {
      for (const time of rule.match(context, at)) {
        if (time.synsem.head.schedule?.timeOfDay?.length || time.synsem.head.schedule?.when?.length) times.push(time);
      }
    }
  }
  const producer = UNIFY_ADJACENT.restricted!, receiver = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  let checked = 0;
  for (const day of days) for (const time of times) {
    const left = day.span.end === time.span.start ? day : time;
    const right = left === day ? time : day;
    if (left.span.start !== start || left.span.end !== right.span.start || right.span.end !== context.limit - 1) continue;
    const body = UNIFY_ADJACENT.combine(context, left, right);
    if (!body) continue;
    const a = required(current.native(marker), "original conjunction current");
    const b = required(current.native(body), "original complete Time current");
    const aq = required(current.classify(a), "conjunction interface"), bq = required(current.classify(b), "Time interface");
    const bodyI = required(producer.classify(context, body, 1), "original Time producing interface");
    const receiving = required(current.project(producer, bodyI, bq, body.span.start, body.span.end),
      "actual scalar Time receiver");
    const active = required(receiver.compose(context, required(receiver.classify(context, marker, 0, 12), "original marker interface"), receiving,
      marker.span.start, body.span.start, body.span.end), "original pending Time producing equation");
    const pure = required(current.compose(receiver, active, aq, bq,
      marker.span.start, body.span.start, body.span.end), "pending Time current equation");
    const transferred = required(current.transfer(receiver, active, a, b,
      marker.span.start, body.span.start, body.span.end), "pending Time current transfer");
    expect(required(current.classify(transferred), "pending transfer interface").key).toBe(pure.key);
    const pendingProjection = required(current.project(receiver, active, pure, marker.span.start, body.span.end),
      "pending Time receiving projection");
    expect(pendingProjection.key).toBe(active.key);
    expect(Number.isFinite((pendingProjection as { featureBound?: number }).featureBound)).toBe(true);
    const ordinary = required(UTTERANCE_RULE.combine(context, marker, body), "original pending Time constructor");
    const native = required(current.native(ordinary), "actual pending Time current");
    expect(required(current.classify(native), "actual pending Time interface").key).toBe(pure.key);
    const value = required(ordinary.synsem.cont.utterance, "original pending Utterance");
    expect(value.pending?.kind).toBe("coordination");
    expect(value.members).toHaveLength(1);
    expect(value.members[0].synsem.head.schedule).toStrictEqual(body.synsem.head.schedule);
    const lc = required(current.native(left), "first Time current"), rc = required(current.native(right), "adjunct Time current");
    const lq = required(current.classify(lc), "first Time query"), rq = required(current.classify(rc), "adjunct Time query");
    const li = required(current.project(producer, required(producer.classify(context, left, 2), "first Time producer"),
      lq, left.span.start, left.span.end), "first Time receiver");
    const ri = required(current.project(producer, required(producer.classify(context, right, 3), "adjunct Time producer"),
      rq, right.span.start, right.span.end), "adjunct Time receiver");
    const firstI = required(receiver.compose(context, required(receiver.classify(context, marker, 0, 12), "marker interface"),
      li, marker.span.start, left.span.start, left.span.end), "first pending Time equation");
    const firstQ = required(current.compose(receiver, firstI, aq, lq,
      marker.span.start, left.span.start, left.span.end), "first pending Time query");
    const firstT = required(current.transfer(receiver, firstI, a, lc,
      marker.span.start, left.span.start, left.span.end), "first pending Time transfer");
    const extendedI = required(receiver.compose(context, firstI, ri,
      marker.span.start, right.span.start, right.span.end), "original Time extension equation");
    const extendedQ = required(current.compose(receiver, extendedI, firstQ, rq,
      marker.span.start, right.span.start, right.span.end), "extended pending Time current equation");
    const extendedT = required(current.transfer(receiver, extendedI, firstT, rc,
      marker.span.start, right.span.start, right.span.end), "extended pending Time current transfer");
    expect(required(current.classify(extendedT), "extended transfer interface").key).toBe(extendedQ.key);
    const extendedProjection = required(current.project(receiver, extendedI, extendedQ, marker.span.start, right.span.end),
      "refined Time receiving projection");
    expect(extendedProjection.key).toBe(extendedI.key);
    expect(Number.isFinite((extendedProjection as { featureBound?: number }).featureBound)).toBe(true);
    const first = required(UTTERANCE_RULE.combine(context, marker, left), "original first pending Time");
    const extended = required(UTTERANCE_RULE.combine(context, first, right), "original Time member refinement");
    const extendedNative = required(current.native(extended), "actual refined Time current");
    expect(required(current.classify(extendedNative), "actual refined Time interface").key).toBe(extendedQ.key);
    expect(extended.synsem.cont.utterance?.members[0].synsem.head.schedule).toStrictEqual(body.synsem.head.schedule);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});
