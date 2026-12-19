import { selectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { EventTiming, FhirPeriodUnit } from "../src/index";
import { projectSelectedClauseSign, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { selectedActionOwnsMethod } from "../src/hpsg/action-binding";
import { evidenceAt, evidenceLength } from "../src/hpsg/evidence-history";
import { EVENT_CONSTITUENT_PHRASE_RULE as eventRule, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule, doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { countAndDurationRule, countFrequencyRule, timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { JoinedCoverage, JoinedVector } from "../src/hpsg/source-history";
import { canonicalFeatureStructure } from "../src/hpsg/type-system";
import { composeScalarUnificationConstraint, scalarUnificationConstraint } from "../src/hpsg/guarded-directive-domains";
import {
  combineSigns, composeNativeScalarSource, materializeNativeScalarSource, nativeScalarSource,
  type NativeScalarSource, type NativeScalarUnificationSource
} from "../src/hpsg/unification";
import { eventAlternativeScheduleProjections } from "../src/event-alternatives";
import type { HpsgSign } from "../src/hpsg/signature";

const operation = "hpsg.phrase.unify-adjacent";
function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new TypeError("Missing registered scalar Event fixture: " + label);
  return value;
}

function unforced(source: NativeScalarUnificationSource): void {
  expect(source.tokens).toBeInstanceOf(JoinedVector);
  expect(source.coverage).toBeInstanceOf(JoinedCoverage);
  if (source.tokens instanceof JoinedVector) expect(source.tokens.values).toBeUndefined();
  if (source.coverage instanceof JoinedCoverage) expect(source.coverage.values).toBeUndefined();
  expect(source.sign).toBeUndefined();
}

// The public case is already covered in shared-daily-allowance.spec.ts.
// Here its actual lexical and Event daughters exercise native source
// continuation, followed by the same exported selected-schedule projection.
it.each([
  { cadenceWord: "once", frequency: 1, timeFirst: false },
  { cadenceWord: "twice", frequency: 2, timeFirst: false },
  { cadenceWord: "once", frequency: 1, timeFirst: true },
  { cadenceWord: "twice", frequency: 2, timeFirst: true }
])("retains the $cadenceWord-daily PRN allowance with time-first construction $timeFirst",
({ cadenceWord, frequency, timeFirst }) => {
  const text = "Take 1 tablet " + cadenceWord + " daily as needed at 08:00 and 30 minutes before or 1 hour after dinner for 1 days";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = nativeUnificationContext({
    ...context.deps, sourceTokens: context.tokens, sourceLocale: "en", options: { locale: "en" },
    normalizeSiteText: value => value,
    isCompatibleRouteRefinement: (current, next) => current === undefined || current === next
  });
  prepareInstructionCandidates(context);
  const referenceDeps = { ...context.deps };
  const method = required(methodLexicalRule().match(context, 0).find(sign =>
    sign.span.end === 1 && sign.synsem.head.method?.headClass === "administration"), "Method [0,1)");
  const dose = required(doseLexicalRule().match(context, 1).find(sign =>
    sign.span.end === 3 && sign.synsem.head.dose?.value === 1 && sign.synsem.head.dose.unit === "tab"), "Dose [1,3)");
  const cadence = required(countFrequencyRule().match(context, 3).find(sign =>
    sign.span.end === 5 && sign.synsem.head.schedule?.frequency === frequency &&
    sign.synsem.head.schedule.period === 1 && sign.synsem.head.schedule.periodUnit === FhirPeriodUnit.Day),
  "once daily [3,5)");
  const prn = required(prnLexicalRule().match(context, 5).find(sign =>
    sign.span.end === 7 && sign.synsem.valence.prn?.enabled), "as needed [5,7)");
  const clock = required(timeOfDayRule().match(context, 7).find(sign =>
    sign.span.end === 9 && sign.synsem.head.schedule?.timeOfDay?.[0] === "08:00:00"), "clock [7,9)");
  const and = required(connectorLexicalRule().match(context, 9).find(sign =>
    sign.span.end === 10 && sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "AND [9,10)");

  const events = eventConstituentLexicalRule();
  function eventAt(start: number, kind: "measure" | "head" | "connector") {
    return required(events.match(context, start).find(sign => sign.synsem.cont.eventSyntax?.kind === kind),
      kind + " at " + start);
  }
  function event(left: HpsgSign, right: HpsgSign) {
    return required(eventRule.combine(context, left, right), "original Event " + left.span.start + ".." + right.span.end);
  }
  const dinner = required(events.match(context, 17).find(sign => {
    const syntax = sign.synsem.cont.eventSyntax;
    return sign.span.end === 18 && syntax?.kind === "nominal" && syntax.nominal.event?.timing === EventTiming.Dinner;
  }), "actual dinner nominal [17,18)");
  const afterHead = event(eventAt(14, "measure"), eventAt(16, "head"));
  const tail = event(eventAt(13, "connector"), afterHead);
  const heads = event(eventAt(12, "head"), tail);
  const sharedDinner = event(heads, dinner);
  const meal = event(eventAt(10, "measure"), sharedDinner);
  expect(meal.span).toEqual({ start: 10, end: 18 });
  const mealSelection = required(meal.synsem.cont.eventSelections?.[0], "selected nominal Event");
  expect(mealSelection.coordination).toBe("disjunction");
  expect(mealSelection.daughters.map(daughter => [daughter.relation, daughter.quantity?.minutes]))
    .toEqual([["before", 30], ["after", 60]]);
  expect(mealSelection.daughters[0].nominal).toBe(mealSelection.daughters[1].nominal);
  const course = required(countAndDurationRule().match(context, 18).find(sign =>
    sign.span.end === context.limit && sign.synsem.head.schedule?.duration === 1 &&
    sign.synsem.head.schedule.durationUnit === FhirPeriodUnit.Day), "authored one-day course");

  const prefixes: NativeScalarUnificationSource[] = [];
  function native(sign: HpsgSign, label: string) {
    const producing = required(scalarUnificationConstraint(sign), "actual " + label + " receiving interface");
    const source = nativeScalarSource(sign, producing);
    expect(source.nativeSign).toBe(sign);
    expect(source.tokens).toBe(sign.tokens);
    expect(source.coverage).toBe(sign.consumedTokenIndices);
    return { source, ordinary: sign };
  }
  type Pair = { source: NativeScalarSource; ordinary: HpsgSign };
  function join(left: Pair, right: Pair, label: string): Pair {
    const source = left.source, daughter = right.source;
    const producing = required(composeScalarUnificationConstraint(source.producing, daughter.producing,
      source.firstToken.sourceStart, daughter.lastToken.sourceEnd), "actual " + label + " producing equation");
    const next = required(composeNativeScalarSource(producing, source, daughter,
      source.conditionInput, daughter.conditionInput, context.deps, context.limit), "native " + label + " continuation");
    const expected = required(combineSigns(left.ordinary, right.ordinary, referenceDeps, operation,
      undefined, context.limit), "original " + label + " join");
    expect(next.semantic).toEqual(expected.synsem);
    expect(next.producing).toEqual(scalarUnificationConstraint(expected));
    expect(next.score).toBe(expected.score);
    expect(next.type).toBe(expected.type);
    expect(next.span).toEqual(expected.span);
    expect(next.fs.features.LEFT_DTR).toBe(source.fs);
    expect(next.fs.features.RIGHT_DTR).toBe(daughter.fs);
    expect(next.traits.construction).toEqual(expected.construction);
    expect(next.history.proof.length).toBe(evidenceLength(expected));
    for (let proof = 0; proof < next.history.proof.length; proof++)
      expect(evidenceAt(next.history, proof)?.rule).toBe(evidenceAt(expected, proof)?.rule);
    prefixes.push(next);
    for (const prefix of prefixes) unforced(prefix);
    return { source: next, ordinary: expected };
  }
  let current: Pair = native(method, "Method");
  current = join(current, native(dose, "Dose"), "Dose");
  current = join(current, native(cadence, "cadence"), "cadence");
  current = join(current, native(prn, "PRN"), "PRN");
  const time = native(clock, "clock"), marker = native(and, "AND"), eventSource = native(meal, "nominal Event");
  if (timeFirst) {
    const markedTime = join(time, marker, "clock marker");
    expect(markedTime.source.semantic.cont.coordinationMarker).toBe(and.synsem.cont.coordinationMarker);
    const coordinatedTime = join(markedTime, eventSource, "unheaded Time");
    expect(coordinatedTime.source.semantic.cont.coordinationMarker).toBeUndefined();
    current = join(current, coordinatedTime, "selected Time");
  } else {
    current = join(current, time, "clock");
    const markedHead = join(current, marker, "Action marker");
    expect(markedHead.source.span).toEqual({ start: 0, end: 10 });
    expect(markedHead.source.traits.construction).toMatchObject({
      kind: "head-marker", operation: "unify", headSide: "left"
    });
    expect(markedHead.source.semantic.cont.coordinationMarker).toBe(and.synsem.cont.coordinationMarker);
    current = join(markedHead, eventSource, "selected Event");
    expect(current.source.span).toEqual({ start: 0, end: 18 });
    expect(current.source.traits.construction).toMatchObject({
      kind: "head-adjunct", operation: "unify", headSide: "left"
    });
    expect(current.source.semantic.cont.coordinationMarker).toBe(and.synsem.cont.coordinationMarker);
  }
  current = join(current, native(course, "course"), "course");
  const ordinary = current.ordinary;

  const final = required(prefixes[prefixes.length - 1], "complete native source");
  expect(final.semantic.head.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(final.semantic.head.schedule).toMatchObject({
    frequency, period: 1, periodUnit: FhirPeriodUnit.Day,
    timeOfDay: ["08:00:00"], duration: 1, durationUnit: FhirPeriodUnit.Day,
    eventAlternatives: [
      { when: [EventTiming["Before Dinner"]], offset: 30 },
      { when: [EventTiming["After Dinner"]], offset: 60 }
    ]
  });
  expect(final.semantic.valence.prn?.enabled).toBe(true);
  // Marker discharge depends on the selected clock/Event owners. Preserve
  // the actual original result, including a marker that remains selected.
  expect(final.semantic.cont.coordinationMarker).toEqual(ordinary.synsem.cont.coordinationMarker);
  const actions = required(final.semantic.valence.instructionActions, "selected administration Action");
  expect(actions).toHaveLength(1);
  expect(selectedActionOrigin(actions[0])).toBe(selectedActionOrigin(required(
    method.synsem.valence.instructionActions?.[0], "original Method Action")));
  expect(selectedActionOwnsMethod(actions[0], required(final.semantic.head.method, "selected Method"))).toBe(true);

  const selected = materializeNativeScalarSource(final);
  expect(selected.synsem).toBe(final.semantic);
  expect(selected.synsem).toEqual(ordinary.synsem);
  expect(selected.score).toBe(ordinary.score);
  expect(canonicalFeatureStructure(selected.fs)).toEqual(canonicalFeatureStructure(ordinary.fs));
  expect(selected.tokens).toEqual(ordinary.tokens);
  expect(selected.consumedTokenIndices).toEqual(ordinary.consumedTokenIndices);
  for (let index = 0; index + 1 < prefixes.length; index++) expect(prefixes[index].sign).toBeUndefined();

  const state = projectSelectedClauseSign(text, context.tokens, selected, { locale: "en" });
  const reference = projectSelectedClauseSign(text, context.tokens, ordinary, { locale: "en" });
  expect(state.primaryClause.schedule).toEqual(reference.primaryClause.schedule);
  expect(state.primaryClause.prn).toEqual(reference.primaryClause.prn);
  expect(state.primaryClause.prn?.enabled).toBe(true);
  const positions = required(eventAlternativeScheduleProjections(
    required(state.primaryClause.schedule, "projected schedule"), "event-count:1", undefined,
    state.primaryClause.prn?.enabled === true), "original selected-position projection");
  expect(positions).toHaveLength(3);
  expect(positions.map(({ schedule }) => ({
    clocks: schedule.timeOfDay ?? [], events: schedule.when ?? [], offset: schedule.offset
  }))).toEqual([
    { clocks: ["08:00:00"], events: [], offset: undefined },
    { clocks: [], events: [EventTiming["Before Dinner"]], offset: 30 },
    { clocks: [], events: [EventTiming["After Dinner"]], offset: 60 }
  ]);
  expect(positions.map(position => position.alternativeIndex)).toEqual([undefined, 0, 1]);
  const shared = required(positions[0].schedule.sharedCount, "one shared administration allowance");
  expect(shared.sameAdministration).toBe(true);
  for (const position of positions) {
    expect(position.schedule.sharedCount).toBe(shared);
    expect(position.schedule).toMatchObject({
      frequency, period: 1, periodUnit: FhirPeriodUnit.Day,
      duration: 1, durationUnit: FhirPeriodUnit.Day
    });
  }
});
