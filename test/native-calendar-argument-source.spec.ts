import "../src/index";
import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule, doseLexicalRule, routeLexicalRule } from "../src/hpsg/rules/core-rules";
import { timingLexicalRule, dayRangeLexicalRule, timeOfDayRule, eventTimingPhraseRule, countFrequencyRule, cadenceFirstFrequencyRule, countAndDurationRule } from "../src/hpsg/rules/timing-rules";
import { parseHpsgClause, UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { EventTiming } from "../src/types";
import { eventConstituentLexicalRule, EVENT_CONSTITUENT_PHRASE_RULE } from "../src/hpsg/event-constituents";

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
    for (const source of [transferred, required(current.native(ordinary), "ordinary paired Time current")]) {
      const view = required(current.classify(source), "paired Time receiver input");
      const selected = required(current.project(production, state, view, left.span.start, right.span.end),
        "paired Time receiver");
      expect(UTTERANCE_RULE.restricted!.daughterRoles!(selected))
        .toEqual({ left: roles.left(ordinary), right: roles.right(ordinary) });
    }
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


it.each([
  { locale: "en", text: "Take 1 tablet once daily as needed", starts: [3, 5], kinds: ["cadence", "prn"], frequency: 1 },
  { locale: "en", text: "Take 1 tablet as needed once daily", starts: [3, 5], kinds: ["prn", "cadence"], frequency: 1 },
  { locale: "th", text: "กิน 1 เม็ด วันละ 2 ครั้ง prn", starts: [3, 6], kinds: ["cadence", "prn"], frequency: 2 },
  { locale: "th", text: "กิน 1 เม็ด prn วันละ 2 ครั้ง", starts: [3, 4], kinds: ["prn", "cadence"], frequency: 2 },
  { locale: "en", text: "once daily as needed", starts: [0, 2], kinds: ["cadence", "prn"], frequency: 1 },
  { locale: "en", text: "as needed once daily", starts: [0, 2], kinds: ["prn", "cadence"], frequency: 1 },
  { locale: "th", text: "วันละ 2 ครั้ง prn", starts: [0, 3], kinds: ["cadence", "prn"], frequency: 2 },
  { locale: "th", text: "prn วันละ 2 ครั้ง", starts: [0, 1], kinds: ["prn", "cadence"], frequency: 2 }
])("retains original Cadence and PRN receiving observations: $text", ({ locale, text, starts, kinds, frequency }) => {
  const context = eventContext(tokenize(text), undefined, { locale }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const production = UNIFY_ADJACENT.restricted!, receiver = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared), daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const leaves = kinds.map((kind, index) => {
    const rule = kind === "prn" ? prnLexicalRule() : locale === "th" ? cadenceFirstFrequencyRule() : countFrequencyRule();
    return required(rule.match(context, starts[index]).find(sign => sign.span.end === (starts[index + 1] ?? context.limit) &&
      (kind === "prn" ? !!sign.synsem.valence.prn?.enabled && !sign.synsem.valence.instructionCondition
        : sign.synsem.head.schedule?.frequency === frequency)), "registered " + kind + " daughter");
  });
  const left = leaves[0], right = leaves[1];
  const ls = required(factory.native(left), "original left scalar source"), rs = required(factory.native(right), "original right scalar source");
  const state = required(production.compose(context, required(ls.producing, "left producer"), required(rs.producing, "right producer"),
    left.span.start, right.span.start, right.span.end), "original Cadence/PRN producing equation");
  const lc = required(current.native(left), "left scalar current"), rc = required(current.native(right), "right scalar current");
  const lq = required(current.classify(lc), "left scalar query"), rq = required(current.classify(rc), "right scalar query");
  const pure = required(current.compose(production, state, lq, rq, left.span.start, right.span.start, right.span.end),
    "original Cadence/PRN current equation");
  const transferred = required(current.transfer(production, state, lc, rc, left.span.start, right.span.start, right.span.end),
    "original Cadence/PRN current transfer");
  const ordinary = required(UNIFY_ADJACENT.combine(context, left, right), "original Cadence/PRN constructor");
  expect(ordinary.synsem.head.schedule?.frequency).toBe(frequency);
  expect(ordinary.synsem.valence.prn?.enabled).toBe(true);
  const observed = receiver.classify(context, ordinary, 0) as { nativeConstraints?: unknown };
  const declaredReceiver = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in declaredReceiver ? declaredReceiver : declaredReceiver[0];
  for (const [sign, sourceState, query] of [[left, ls.producing!, lq], [right, rs.producing!, rq]] as const) {
    const projectedLeaf = required(current.project(production, sourceState, query, sign.span.start, sign.span.end),
      "original scalar leaf receiver");
    expect(receiver.daughterRoles!(projectedLeaf)).toStrictEqual({ left: roles.left(sign), right: roles.right(sign) });
    expect((projectedLeaf as { nativeConstraints?: unknown }).nativeConstraints)
      .toStrictEqual((receiver.classify(context, sign, 0) as { nativeConstraints?: unknown }).nativeConstraints);
  }
  const projection = required(current.project(production, state, pure, left.span.start, right.span.end), "Cadence/PRN receiver");
  expect(receiver.daughterRoles!(projection)).toStrictEqual({ left: roles.left(ordinary), right: roles.right(ordinary) });
  expect((projection as { nativeConstraints?: unknown }).nativeConstraints).toStrictEqual(observed.nativeConstraints);
  expect(Number.isFinite((projection as { featureBound?: number }).featureBound)).toBe(true);
  expect(required(current.classify(transferred), "transferred current interface").key).toBe(pure.key);
  expect(required(current.classify(required(current.native(ordinary), "ordinary current")), "ordinary interface").key).toBe(pure.key);
  const source = required(factory.compose(state, ls, rs, left.span.start, right.span.start, right.span.end), "original Cadence/PRN native factory");
  expect(source.sign).toBeUndefined();
  for (const relation of relations) {
    expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(ordinary));
    expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(ordinary));
  }
  expect(factory.materialize(source).synsem).toStrictEqual(ordinary.synsem);
});


it.each([
  { locale: "en", text: "Take 1 tablet once daily as needed at 08:00", starts: [3, 5, 7],
    kinds: ["cadence", "prn", "clock"], time: { timeOfDay: ["08:00:00"] } },
  { locale: "en", text: "Take 1 tablet morning as needed once daily", starts: [3, 4, 6],
    kinds: ["event", "prn", "cadence"], time: { when: ["MORN"] } },
  { locale: "th", text: "กิน 1 เม็ด วันละ 1 ครั้ง prn เวลา 08:00", starts: [3, 6, 7],
    kinds: ["cadence", "prn", "clock"], time: { timeOfDay: ["08:00:00"] } },
  { locale: "th", text: "กิน 1 เม็ด เช้า prn วันละ 1 ครั้ง", starts: [3, 4, 5],
    kinds: ["event", "prn", "cadence"], time: { when: ["MORN"] } },
  { locale: "en", text: "Take 1 tablet once daily as needed for 7 days", starts: [3, 5, 7],
    kinds: ["cadence", "prn", "course"], time: { duration: 7, durationUnit: "d" } },
  { locale: "th", text: "กิน 1 เม็ด วันละ 1 ครั้ง prn นาน 7 วัน", starts: [3, 6, 7],
    kinds: ["cadence", "prn", "course"], time: { duration: 7, durationUnit: "d" } },
  { locale: "en", text: "Take 1 tablet once daily as needed at 08:00 for 7 days", starts: [3, 5, 7, 9],
    kinds: ["cadence", "prn", "clock", "course"], time: { timeOfDay: ["08:00:00"], duration: 7, durationUnit: "d" } },
  { locale: "th", text: "กิน 1 เม็ด เวลา 08:00 prn วันละ 1 ครั้ง นาน 7 วัน", starts: [3, 5, 6, 9],
    kinds: ["clock", "prn", "cadence", "course"], time: { timeOfDay: ["08:00:00"], duration: 7, durationUnit: "d" } },
  { locale: "en", text: "Take 1 tablet once daily as needed", starts: [1, 3, 5],
    kinds: ["dose", "cadence", "prn"], time: {} },
  { locale: "th", text: "กิน 1 เม็ด วันละ 1 ครั้ง prn", starts: [1, 3, 6],
    kinds: ["dose", "cadence", "prn"], time: {} },
  { locale: "en", text: "Take 1 tablet once daily if needed", starts: [1, 3, 5],
    kinds: ["dose", "cadence", "predicate"], time: {} },
  { locale: "th", text: "กิน 1 เม็ด วันละ 1 ครั้ง เมื่อจำเป็น", starts: [1, 3, 6],
    kinds: ["dose", "cadence", "predicate"], time: {} },
  { locale: "en", text: "If needed 1 tablet once daily", starts: [0, 2, 4],
    kinds: ["predicate", "dose", "cadence"], time: {} },
  { locale: "th", text: "เมื่อจำเป็น 1 เม็ด วันละ 1 ครั้ง", starts: [0, 2, 4],
    kinds: ["predicate", "dose", "cadence"], time: {} },
  { locale: "en", text: "Take 1 tablet orally once daily as needed", starts: [1, 3, 4, 6],
    kinds: ["dose", "route", "cadence", "prn"], time: {} },
  { locale: "th", text: "กิน 1 เม็ด po วันละ 1 ครั้ง prn", starts: [1, 3, 4, 7],
    kinds: ["dose", "route", "cadence", "prn"], time: {} },
  { locale: "en", text: "Take 1 tablet orally before breakfast once daily as needed", starts: [3, 4, 6, 8],
    kinds: ["route", "event-complement", "cadence", "prn"], time: { when: ["ACM"] } }
])("retains original scalar modifier receiver through either composition: $text", ({ locale, text, starts, kinds, time }) => {
  const context = eventContext(tokenize(text), undefined, { locale }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const production = UNIFY_ADJACENT.restricted!, receiver = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared), daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const declaredReceiver = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in declaredReceiver ? declaredReceiver : declaredReceiver[0];
  const leaves = kinds.map((kind, index) => {
    const rule = kind === "prn" || kind === "predicate" ? prnLexicalRule() : kind === "dose" ? doseLexicalRule() :
      kind === "route" ? routeLexicalRule() : kind === "event-complement" ? eventTimingPhraseRule() :
      kind === "clock" ? timeOfDayRule() :
      kind === "event" ? timingLexicalRule() : kind === "course" ? countAndDurationRule() :
      locale === "th" ? cadenceFirstFrequencyRule() : countFrequencyRule();
    return required(rule.match(context, starts[index]).find(sign =>
      sign.span.end === (starts[index + 1] ?? context.limit) &&
      (kind === "prn" ? !!sign.synsem.valence.prn?.enabled && !sign.synsem.valence.instructionCondition :
        kind === "predicate" ? !!sign.synsem.valence.instructionCondition?.prnReading?.enabled :
        kind === "dose" ? sign.synsem.head.dose?.value === 1 && sign.synsem.head.dose.unit === "tab" :
        kind === "clock" ? !!sign.synsem.head.schedule?.timeOfDay?.length :
        kind === "route" ? !!sign.synsem.head.route :
        kind === "event-complement" ? !!sign.synsem.cont.eventSelections?.length :
        kind === "event" ? !!sign.synsem.head.schedule?.when?.length :
        kind === "course" ? sign.synsem.head.schedule?.duration === 7 : sign.synsem.head.schedule?.frequency === 1)),
    "registered scalar modifier " + kind);
  });
  function leaf(sign: typeof leaves[number]) {
    const source = required(factory.native(sign), "native scalar leaf");
    const state = required(source.producing, "leaf producing equation");
    const value = required(current.native(sign), "leaf current");
    const query = required(current.classify(value), "leaf current interface");
    return { sign, source, state, value, query };
  }
  function combine(left: ReturnType<typeof leaf>, right: ReturnType<typeof leaf>): ReturnType<typeof leaf> {
    const start = left.sign.span.start, split = right.sign.span.start, end = right.sign.span.end;
    const state = required(production.compose(context, left.state, right.state, start, split, end),
      "original scalar modifier producing equation");
    const query = required(current.compose(production, state, left.query, right.query, start, split, end),
      "original scalar modifier current equation");
    const value = required(current.transfer(production, state, left.value, right.value, start, split, end),
      "original scalar modifier current transfer");
    const result = current.project(production, state, query, start, end);
    const sign = required(UNIFY_ADJACENT.combine(context, left.sign, right.sign), "original scalar modifier constructor");
    const projected = required(result, "composed scalar modifier receiver");
    const observed = receiver.classify(context, sign, 0, 8) as { nativeConstraints?: unknown; position?: unknown };
    expect(receiver.daughterRoles!(projected)).toStrictEqual({ left: roles.left(sign), right: roles.right(sign) });
    const declaredRoles = required(receiver.constructedRoles!(context, production), "constructed receiver role bound");
    const receivedRoles = required(receiver.daughterRoles!(projected), "composed scalar receiver roles");
    expect(receivedRoles.left & ~declaredRoles.left).toBe(0);
    expect(receivedRoles.right & ~declaredRoles.right).toBe(0);
    expect((projected as { nativeConstraints?: unknown }).nativeConstraints).toStrictEqual(observed.nativeConstraints);
    expect((projected as { position?: unknown }).position).toStrictEqual(observed.position);
    expect(Number.isFinite((projected as { featureBound?: number }).featureBound)).toBe(true);
    expect(required(current.classify(value), "transferred scalar interface").key).toBe(query.key);
    expect(required(current.classify(required(current.native(sign), "native modifier current")), "native modifier interface").key)
      .toBe(query.key);
    const source = required(factory.compose(state, left.source, right.source, start, split, end), "original scalar modifier factory");
    expect(source.sign).toBeUndefined();
    for (const relation of relations) {
      expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(sign));
      expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(sign));
    }
    expect(factory.materialize(source).synsem).toStrictEqual(sign.synsem);
    return { sign, source, state, value, query };
  }
  const nodes = leaves.map(leaf);
  let leftAssociated = nodes[0];
  for (let at = 1; at < nodes.length; at++) leftAssociated = combine(leftAssociated, nodes[at]);
  const results = [leftAssociated];
  if (kinds[kinds.length - 1] === "predicate") {
    // The original Scope requires its Dose target. Cadence + Predicate is
    // not a licensed subtree, so the following guard has one grouping here.
    const cadence = nodes[nodes.length - 2], predicate = nodes[nodes.length - 1];
    expect(production.compose(context, cadence.state, predicate.state,
      cadence.sign.span.start, predicate.sign.span.start, predicate.sign.span.end)).toBeUndefined();
  } else {
    let rightAssociated = nodes[nodes.length - 1];
    for (let at = nodes.length - 2; at >= 0; at--) rightAssociated = combine(nodes[at], rightAssociated);
    results.push(rightAssociated);
    if (kinds.indexOf("predicate") < 0) {
      expect(leftAssociated.sign.synsem).toStrictEqual(rightAssociated.sign.synsem);
      expect(leftAssociated.query.key).toBe(rightAssociated.query.key);
    }
    // Leading Scope may select Dose alone or Dose plus Cadence. Each
    // original target range was checked against its own constructor above.
  }
  for (const result of results) {
    expect(result.sign.synsem.head.schedule).toMatchObject({ frequency: 1, ...time });
    expect(result.sign.synsem.valence.prn?.enabled).toBe(true);
    if (kinds.indexOf("dose") >= 0) expect(result.sign.synsem.head.dose).toMatchObject({ value: 1, unit: "tab" });
    if (kinds.indexOf("route") >= 0)
      expect(result.sign.synsem.head.route).toStrictEqual(leaves[kinds.indexOf("route")].synsem.head.route);
  }
});


it.each([
  { locale: "en", text: "Take 1 tablet in the morning and in the evening", start: 7, markerAt: 6, reading: "event", coordination: "conjunction" },
  { locale: "en", text: "Take 1 tablet once daily or take 2 tablets at bedtime.", start: 3, markerAt: 5, reading: "cadence", coordination: "disjunction" },
  { locale: "en", text: "Take 1 tablet once daily and take 2 tablets at bedtime.", start: 3, markerAt: 5, reading: "cadence", coordination: "conjunction" },
  { locale: "th", text: "กิน 1 เม็ด วันละ 1 ครั้ง หรือ กิน 2 เม็ด ก่อนนอน", start: 3, markerAt: 6, reading: "cadence", coordination: "disjunction" },
  { locale: "th", text: "กิน 1 เม็ด วันละ 1 ครั้ง และ กิน 2 เม็ด ก่อนนอน", start: 3, markerAt: 6, reading: "cadence", coordination: "conjunction" },
  { locale: "en", text: "Take 2 tablets in the morning and 1 tablet in the evening for 1 week; then 2 tablets in the morning for 1 month; then half a tablet Monday through Friday thereafter.",
    start: 3, markerAt: 6, reading: "event", coordination: "conjunction" },
  { locale: "en", text: "Take 1 tablet 30 minutes before breakfast and before dinner 60 minutes. Stop if dizzy. Stop if fever.",
    start: 3, markerAt: 7, reading: "measured-event", coordination: "conjunction" }
])("retains the original open scalar marker receiver: $text", ({ locale, text, start, markerAt, reading, coordination }) => {
  const context = eventContext(tokenize(text), undefined, { locale }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const production = UNIFY_ADJACENT.restricted!, receiver = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared), daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const frequency = locale === "th" ? cadenceFirstFrequencyRule() : countFrequencyRule();
  const sourceRule = reading === "cadence" ? frequency : eventTimingPhraseRule();
  let candidates = sourceRule.match(context, start);
  if (reading === "measured-event") {
    const lexical = eventConstituentLexicalRule();
    const measure = required(lexical.match(context, start).find(sign =>
      sign.synsem.cont.eventSyntax?.kind === "measure"), "registered Event measure");
    const head = required(lexical.match(context, measure.span.end).find(sign =>
      sign.synsem.cont.eventSyntax?.kind === "head"), "registered Event head");
    const measured = required(EVENT_CONSTITUENT_PHRASE_RULE.combine(context, measure, head),
      "original measured Event head construction");
    const nominal = required(lexical.match(context, measured.span.end).find(sign =>
      sign.span.end === markerAt && sign.synsem.cont.eventSyntax?.kind === "nominal"), "registered Event nominal");
    candidates = [required(EVENT_CONSTITUENT_PHRASE_RULE.combine(context, measured, nominal),
      "original measured Event complement construction")];
  }
  const head = required(candidates.find(sign =>
    sign.span.end === (start > markerAt ? context.tokens.length : markerAt) && (reading !== "cadence" ? !!sign.synsem.cont.eventSelections?.length :
      sign.synsem.head.schedule?.frequency === 1)), "registered scalar daughter");
  const connector = required(connectorLexicalRule().match(context, markerAt).find(sign =>
    sign.span.end === markerAt + 1 && sign.synsem.cont.coordinationMarker?.coordination === coordination),
    "registered nonempty coordinator");
  const left = start > markerAt ? connector : head, right = start > markerAt ? head : connector;
  const marker = required(connector.synsem.cont.coordinationMarker, "original coordination marker");
  const ls = required(factory.native(left), "original left source"),
    rs = required(factory.native(right), "original right source");
  const state = required(production.compose(context, required(ls.producing, "left producer"),
    required(rs.producing, "right producer"), left.span.start, right.span.start, right.span.end),
    "original marked scalar producing equation");
  const lc = required(current.native(left), "left current"), rc = required(current.native(right), "right current");
  const lq = required(current.classify(lc), "left current interface"),
    rq = required(current.classify(rc), "right current interface");
  // Observe the original pure interface before invoking either constructor.
  const pure = current.compose(production, state, lq, rq, left.span.start, right.span.start, right.span.end);
  const projection = pure && current.project(production, state, pure, left.span.start, right.span.end);
  const transferred = current.transfer(production, state, lc, rc, left.span.start, right.span.start, right.span.end);
  const ordinary = required(UNIFY_ADJACENT.combine(context, left, right), "original marked scalar constructor");
  expect(ordinary.type).toBe("head-marker-phrase");
  if (reading === "cadence") expect(ordinary.synsem.head.schedule?.frequency).toBe(1);
  if (reading === "measured-event")
    expect(ordinary.synsem.head.schedule).toMatchObject({ when: ["ACM"], offset: 30 });
  expect(ordinary.synsem.head.schedule).toStrictEqual(head.synsem.head.schedule);
  expect(ordinary.synsem.cont.coordinationMarker).toBe(marker);
  expect(ordinary.synsem.cont.utterance?.pending).toBeUndefined();
  const observed = required(receiver.classify(context, ordinary, 0), "original marked scalar receiver");
  if (!("nativeConstraints" in observed)) throw new Error("Original receiver has no native constraints");
  expect(observed.nativeConstraints).toMatchObject({
    connective: undefined, administration: false, juxtaposition: false, terminalBody: false,
    acceptsMarker: 0, adjunct: true, terminal: false, frontedPendingRight: 0
  });
  const declaredReceiver = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in declaredReceiver ? declaredReceiver : declaredReceiver[0];
  const expectedRoles = { left: roles.left(ordinary), right: roles.right(ordinary) };
  expect(expectedRoles).toStrictEqual({ left: 4096, right: 16384 });
  const source = required(factory.compose(state, ls, rs, left.span.start, right.span.start, right.span.end),
    "original marked scalar native factory");
  expect(source.sign).toBeUndefined();
  for (const relation of relations) {
    expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(ordinary));
    expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(ordinary));
  }
  const native = factory.materialize(source);
  expect(native.synsem).toStrictEqual(ordinary.synsem);
  expect(native.synsem.cont.coordinationMarker).toBe(marker);
  const description = JSON.stringify({ locale, coordination, expectedRoles, constraints: observed.nativeConstraints });
  expect(pure, description).not.toBeNull();
  expect(projection, description).not.toBeNull();
  const actual = required(projection, "proved original marked scalar receiver");
  expect(receiver.daughterRoles!(actual)).toStrictEqual(expectedRoles);
  if (!("nativeConstraints" in actual)) throw new Error("Projected receiver has no native constraints");
  expect(actual.nativeConstraints).toStrictEqual(observed.nativeConstraints);
  for (const value of [required(transferred, "original marked scalar transfer"),
    required(current.native(ordinary), "ordinary marked scalar current")]) {
    const query = required(current.classify(value), "marked scalar receiver input");
    const selected = required(current.project(production, state, query, left.span.start, right.span.end),
      "marked scalar receiving projection");
    expect(receiver.daughterRoles!(selected)).toEqual(expectedRoles);
  }
});


it.each([
  { text: "Take 1 tablet now and once daily", starts: [3, 4, 5], reverse: false, coordination: "conjunction", retained: false },
  { text: "Take 1 tablet now or once daily", starts: [3, 4, 5], reverse: false, coordination: "disjunction", retained: true },
  { text: "Take 1 tablet once daily and now", starts: [3, 5, 6], reverse: true, coordination: "conjunction", retained: true }
])("retains original Immediate and Cadence marker discharge: $text", ({ text, starts, reverse, coordination, retained }) => {
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const production = UNIFY_ADJACENT.restricted!, receiver = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared), daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const declaredReceiver = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in declaredReceiver ? declaredReceiver : declaredReceiver[0];
  const immediateAt = reverse ? starts[2] : starts[0], cadenceAt = reverse ? starts[0] : starts[2];
  const immediate = required(timingLexicalRule().match(context, immediateAt).find(sign =>
    sign.span.end === (reverse ? context.limit : starts[1]) &&
    sign.synsem.head.schedule?.when?.[0] === EventTiming.Immediate), "registered Immediate daughter");
  const cadence = required(countFrequencyRule().match(context, cadenceAt).find(sign =>
    sign.span.end === (reverse ? starts[1] : context.limit) &&
    sign.synsem.head.schedule?.frequency === 1), "registered independent Cadence daughter");
  const connector = required(connectorLexicalRule().match(context, starts[1]).find(sign =>
    sign.span.end === starts[2] && sign.synsem.cont.coordinationMarker?.coordination === coordination),
    "registered explicit coordination daughter");
  const marker = required(connector.synsem.cont.coordinationMarker, "original coordination marker");
  const anchor = required(immediate.synsem.valence.temporal?.eventAnchors?.[0], "original Immediate anchor");
  const recurrence = required(cadence.synsem.valence.temporal?.recurrenceRanges?.[0], "original Cadence range");
  expect(immediate.synsem.valence.temporal?.eventAnchors).toHaveLength(1);
  expect(anchor.event).toBe(EventTiming.Immediate);
  expect(anchor.selectedScope).not.toBe("procedure");
  expect(immediate.synsem.valence.temporal?.clocks?.length ?? 0).toBe(0);
  expect(immediate.synsem.valence.temporal?.independentCadence).toBeUndefined();
  expect(cadence.synsem.head.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  expect(cadence.synsem.valence.temporal?.independentCadence).toBe(true);
  expect(cadence.synsem.valence.temporal?.recurrenceRanges).toHaveLength(1);
  expect(cadence.synsem.valence.temporal?.eventAnchors?.length ?? 0).toBe(0);
  expect(cadence.synsem.valence.temporal?.clocks?.length ?? 0).toBe(0);
  expect(cadence.synsem.valence.prn).toBeUndefined();
  expect(marker.implicit).toBeUndefined();
  expect(connector.synsem.cont.instructionRelationMarkers).toBeUndefined();
  const markerRange = required(marker.sourceRange, "original coordination range");
  if (!reverse) {
    expect(anchor.sourceRange.end).toBeLessThanOrEqual(markerRange.start);
    expect(markerRange.end).toBeLessThanOrEqual(recurrence.start);
  } else {
    expect(recurrence.end).toBeLessThanOrEqual(markerRange.start);
    expect(markerRange.end).toBeLessThanOrEqual(anchor.sourceRange.start);
  }
  function leaf(sign: typeof immediate) {
    const source = required(factory.native(sign), "original scalar leaf source");
    const state = required(source.producing, "original scalar leaf producing equation");
    const value = required(current.native(sign), "original scalar leaf current");
    const query = required(current.classify(value), "original scalar leaf current interface");
    return { sign, source, state, value, query };
  }
  function combine(left: ReturnType<typeof leaf>, right: ReturnType<typeof leaf>,
    markerRetained: boolean, motherType: string): ReturnType<typeof leaf> {
    const start = left.sign.span.start, split = right.sign.span.start, end = right.sign.span.end;
    const state = required(production.compose(context, left.state, right.state, start, split, end),
      "original marked modifier producing equation");
    expect(state).toMatchObject({ kind: "scalar-unification", members: 0 });
    // Read both current equations before invoking either original constructor.
    const pure = current.compose(production, state, left.query, right.query, start, split, end);
    const projection = pure && current.project(production, state, pure, start, end);
    const transferred = current.transfer(production, state, left.value, right.value, start, split, end);
    const sign = required(UNIFY_ADJACENT.combine(context, left.sign, right.sign), "original marked modifier constructor");
    expect(sign.type).toBe(motherType);
    expect(sign.synsem.cont.coordinationMarker).toBe(markerRetained ? marker : undefined);
    expect(sign.synsem.cont.utterance?.pending).toBeUndefined();
    expect(sign.synsem.valence.temporal?.coordinationRanges).toStrictEqual(markerRetained ? undefined :
      [{ start: markerRange.start, end: markerRange.end, coordination }]);
    const observed = receiver.classify(context, sign, 0, 8) as { nativeConstraints?: unknown; position?: unknown };
    expect(observed.nativeConstraints).toMatchObject({
      connective: undefined, administration: false, juxtaposition: false, terminalBody: false,
      acceptsMarker: markerRetained ? 0 : 6, adjunct: true, terminal: false, frontedPendingRight: 0
    });
    const expectedRoles = { left: roles.left(sign), right: roles.right(sign) };
    expect(expectedRoles).toStrictEqual({ left: 4096, right: 16384 | (markerRetained ? 0 : 6) });
    const source = required(factory.compose(state, left.source, right.source, start, split, end),
      "original marked modifier native factory");
    expect(source.sign).toBeUndefined();
    for (const relation of relations) {
      expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(sign));
      expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(sign));
    }
    const materialized = factory.materialize(source);
    expect(materialized.synsem).toStrictEqual(sign.synsem);
    expect(materialized.synsem.cont.coordinationMarker).toBe(markerRetained ? marker : undefined);
    const description = JSON.stringify({ text, start, split, end, markerRetained, expectedRoles,
      constraints: observed.nativeConstraints });
    expect(pure, description).not.toBeNull();
    expect(projection, description).not.toBeNull();
    const query = required(pure, "original marked modifier current equation");
    const projected = required(projection, "proved original marked modifier receiver");
    expect(receiver.daughterRoles!(projected)).toStrictEqual(expectedRoles);
    expect((projected as { nativeConstraints?: unknown }).nativeConstraints).toStrictEqual(observed.nativeConstraints);
    expect((projected as { position?: unknown }).position).toStrictEqual(observed.position);
    expect(Number.isFinite((projected as { featureBound?: number }).featureBound)).toBe(true);
    const value = required(transferred, "original marked modifier current transfer");
    expect(required(current.classify(value), "transferred marked modifier interface").key).toBe(query.key);
    expect(required(current.classify(required(current.native(sign), "ordinary marked modifier current")),
      "ordinary marked modifier interface").key).toBe(query.key);
    expect(required(current.classify(required(current.native(materialized), "materialized marked modifier current")),
      "materialized marked modifier interface").key).toBe(query.key);
    return { sign, source, state, value, query };
  }
  const first = leaf(reverse ? cadence : immediate), middle = leaf(connector), last = leaf(reverse ? immediate : cadence);
  const leftAssociated = combine(combine(first, middle, true, "head-marker-phrase"), last, retained, "clause-sign");
  const rightAssociated = combine(first, combine(middle, last, true, "head-marker-phrase"), retained, "clause-sign");
  for (const result of [leftAssociated, rightAssociated]) {
    expect(result.sign.synsem.head.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", when: [EventTiming.Immediate] });
    expect(result.sign.synsem.valence.temporal?.eventAnchors).toHaveLength(1);
    expect(result.sign.synsem.valence.temporal?.eventAnchors?.[0].sourceRange).toBe(anchor.sourceRange);
    expect(result.sign.synsem.valence.temporal?.recurrenceRanges).toHaveLength(1);
    expect(result.sign.synsem.valence.temporal?.recurrenceRanges?.[0]).toBe(recurrence);
  }
  expect(leftAssociated.sign.synsem).toStrictEqual(rightAssociated.sign.synsem);
  expect(leftAssociated.query.key).toBe(rightAssociated.query.key);

  // The original relation must also reach the editable and executable
  // program. An explicit "now" is not a replaceable ranking label.
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(parsed.fhirNext);
  const from = "2027-01-04T00:00:00Z";
  for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
    if (coordination === "disjunction") {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const choices = rows.map(row => row.choice?.groupId);
      expect(typeof choices[0]).toBe("string");
      expect(choices).toEqual([choices[0], choices[0]]);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    } else {
      expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 3 }))
        .toEqual([from.replace("Z", "+00:00"), "2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
    }
  }
});

it("retains an original open Time alternative and its course without manufacturing a conjunction", () => {
  const text = "Take 1 tablet in the morning or in the evening for 1 day";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const adjacent = UNIFY_ADJACENT.restricted!, utterance = UTTERANCE_RULE.restricted!;
  const current = required(UTTERANCE_RULE.currentQuery!(context), "original current query");
  const marker = required(connectorLexicalRule().match(context, 6).find(s =>
    s.span.end === 7 && s.synsem.cont.coordinationMarker?.coordination === "disjunction"), "original OR");
  const time = required(eventTimingPhraseRule().match(context, 7).find(s =>
    s.span.end === 10 && s.synsem.head.schedule?.when?.length === 1), "original Event");
  const course = required(countAndDurationRule().match(context, 10).find(s =>
    s.span.end === context.limit && s.synsem.head.schedule?.duration === 1), "original Course");
  const ms = required(current.native(marker), "original marker reading");
  const ts = required(current.native(time), "original timing reading");
  const cs = required(current.native(course), "original course reading");
  const timing = required(adjacent.compose(context, required(adjacent.classify(context, time, 0), "timing producer"),
    required(adjacent.classify(context, course, 0), "course producer"), 7, 10, context.limit), "original timed course equation");
  const body = required(current.compose(adjacent, timing, current.classify(ts), current.classify(cs), 7, 10, context.limit),
    "timed course current equation");
  const projected = required(current.project(adjacent, timing, body, 7, context.limit), "timed course receiver");
  const state = required(utterance.compose(context, required(utterance.classify(context, marker, 0), "original marker producer"),
    projected, 6, 7, context.limit), "original pending alternative equation");
  const next = required(current.compose(utterance, state, current.classify(ms), body, 6, 7, context.limit),
    "pending alternative current equation");
  expect(next.stage).toBe("pending-time");
  expect(next.stage === "pending-time" && next.marker.stage).toBe("alternative-marker");
  const timed = required(UNIFY_ADJACENT.combine(context, time, course), "ordinary timed-course constructor");
  const pending = required(UTTERANCE_RULE.combine(context, marker, timed), "ordinary pending alternative constructor");
  expect(pending.synsem.cont.utterance?.pending?.kind).toBe("alternative");
  expect(pending.synsem.cont.utterance?.members[0].synsem.head.schedule?.duration).toBe(1);
  expect(current.classify(required(current.native(pending), "original native pending alternative")).key).toBe(next.key);
});
