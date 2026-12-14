import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { FhirPeriodUnit } from "../src/types";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { constructionDaughterJoin } from "../src/hpsg/constructions";
import { nonlocalConditionTarget, selectedFinalArgumentPeriod } from "../src/hpsg/condition-source";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { separatedIntervalRule } from "../src/hpsg/rules/timing-rules";
import { JoinedCoverage, JoinedVector } from "../src/hpsg/source-history";
import {
  composeScalarScopeConstraint, scalarScopeConstraint, type ScalarScopeConstraint
} from "../src/hpsg/guarded-directive-domains";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
import {
  combineSigns, composeNativeConditionScope, materializeNativeConditionScope, nativeScalarSource, selectedConditionPredicateSign,
  type NativeScalarInputSource
} from "../src/hpsg/unification";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new TypeError("Missing original scope fixture: " + name);
  return value;
}

// These controls exercise actual scalar receiving/producing interfaces,
// the original semantic operation, and its native proof transport.

function clause(source: string, locale: "en" | "th", tokens = tokenize(source)): HpsgClauseContext {
  const context = eventContext(tokens, undefined, { locale }, source);
  context.deps = nativeUnificationContext({
    ...context.deps, sourceTokens: context.tokens, sourceLocale: locale, options: { locale },
    normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false
  });
  prepareInstructionCandidates(context);
  return context;
}

// Every daughter and the reference mother come from existing registered
// rules. Ordinary composition is used only here to establish a real fixture.
function administration(source: string, locale: "en" | "th", unit = "tab") {
  const context = clause(source, locale);
  const methods = methodLexicalRule(), doses = doseLexicalRule();
  const intervals = separatedIntervalRule(), predicates = prnLexicalRule();
  for (const method of methods.match(context, 0)) {
    for (const dose of doses.match(context, method.span.end)) {
      if (dose.synsem.head.dose?.value !== 1 || dose.synsem.head.dose.unit !== unit) continue;
      const measured = UNIFY_ADJACENT.combine(context, method, dose);
      if (!measured) continue;
      for (const interval of intervals.match(context, measured.span.end)) {
        if (interval.synsem.head.schedule?.period !== 6 ||
            interval.synsem.head.schedule.periodUnit !== FhirPeriodUnit.Hour) continue;
        const target = UNIFY_ADJACENT.combine(context, measured, interval);
        if (!target) continue;
        for (const guard of predicates.match(context, target.span.end)) {
          if (guard.span.end !== context.limit || !guard.synsem.valence.instructionCondition?.prnReading?.observedFrequency)
            continue;
          const expected = UNIFY_ADJACENT.combine(context, target, guard);
          if (expected?.construction?.operation === "scope" && expected.synsem.valence.prn)
            return { source, locale, context, target, interval, guard, expected };
        }
      }
    }
  }
  throw new TypeError("Original registered rules did not construct the observed-frequency scope: " + source);
}

type ScopeFixture = ReturnType<typeof administration>;

function nativeInput(sign: HpsgSign) {
  const producing = required(scalarScopeConstraint(sign), "actual " + sign.type + " interface");
  const source = nativeScalarSource(sign, producing);
  expect(source.nativeSign).toBe(sign);
  expect(source.conditionInput).toBe(sign);
  expect(source.semantic).toBe(sign.synsem);
  expect(source.fs).toBe(sign.fs);
  retainedLeaf(source);
  return source;
}

function retainedLeaf(source: NativeScalarInputSource<ScalarScopeConstraint>): void {
  expect(source.sign).toBe(source.nativeSign);
  expect(source.tokens).toBe(source.nativeSign.tokens);
  expect(source.coverage).toBe(source.nativeSign.consumedTokenIndices);
}

function runScope(fixture: ScopeFixture, guard = fixture.guard, context = fixture.context) {
  const left = nativeInput(fixture.target), right = nativeInput(guard);
  const producing = required(composeScalarScopeConstraint(left.producing, right.producing,
    left.firstToken.sourceStart, right.lastToken.sourceEnd), "actual scope equation");
  if (producing.kind !== "guarded-scalar") throw new TypeError("Scope did not produce its guarded interface");
  const source = required(composeNativeConditionScope(producing,
    left, right, left.conditionInput, right.conditionInput, { right: guard }, context.deps, context.limit),
  "native scope operation");
  expect(source.producing).toBe(producing);
  expect(source.conditionPredicate).toBe(guard);
  for (const daughter of [left, right]) retainedLeaf(daughter);
  expect(source.sign).toBeUndefined();
  expect(source.tokens).toBeInstanceOf(JoinedVector);
  expect(source.coverage).toBeInstanceOf(JoinedCoverage);
  expect(source.tokens instanceof JoinedVector && source.tokens.values).toBeUndefined();
  expect(source.coverage instanceof JoinedCoverage && source.coverage.values).toBeUndefined();
  const predicate = required(guard.synsem.valence.instructionCondition, "predicate daughter");
  const closed = required(source.semantic.valence.instructionConditionAntecedents?.find(value =>
    value.sourceStart === predicate.sourceStart && value.predicate === predicate.predicate), "closed antecedent");
  expect(selectedConditionPredicateSign(closed)).toBe(guard);
  expect(source.conditionInput.synsem).toBe(source.semantic);
  expect(source.conditionInput.tokens).toBe(source.tokens);
  return { source, left, right, closed };
}

it.each([
  { label: "English", source: "Take 1 tablet every 6 hours if vomiting more than 3 times a day", locale: "en" as const, unit: "tab",
    observation: "3 times a day" },
  { label: "English registered unit abbreviation", source: "Take 1 mg. every 6 hours if vomiting more than 3 times a day", locale: "en" as const, unit: "mg",
    observation: "3 times a day" },
  { label: "Thai", source: "กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน", locale: "th" as const, unit: "tab",
    observation: "3 ครั้งต่อวัน" }
])("retains native observation, Q6H, current predicate and original proof in $label", scenario => {
  const fixture = administration(scenario.source, scenario.locale, scenario.unit);
  const reading = required(fixture.guard.synsem.valence.instructionCondition?.prnReading, "intrinsic PRN reading");
  const observation = required(reading.observedFrequency, "observation extent");
  expect(scenario.source.slice(observation.start, observation.end)).toBe(scenario.observation);
  const request = required(reading.lookupRequest ?? reading.reasons?.[0]?.lookupRequest, "original reason request");
  const { source, left, right } = runScope(fixture);
  expect(source.semantic).toEqual(fixture.expected.synsem);
  expect(source.semantic.head.dose).toMatchObject({ value: 1, unit: scenario.unit });
  expect(source.semantic.head.schedule).toMatchObject({ period: 6, periodUnit: FhirPeriodUnit.Hour });
  expect(source.semantic.head.schedule?.countMax).toBeUndefined();
  expect(source.semantic.head.schedule?.duration).toBeUndefined();
  const prn = required(source.semantic.valence.prn, "executable indication");
  expect(reading.reasonText).toBeTruthy();
  expect(prn.enabled).toBe(true);
  expect(prn.reasonText).toBe(reading.reasonText);
  expect(prn.reasons).toEqual(reading.reasons);
  expect(prn.conditional).toBeUndefined();
  expect(prn.observedFrequency).toBe(observation);
  expect(prn.lookupRequest ?? prn.reasons?.[0]?.lookupRequest).toBe(request);
  expect(source.score).toBe(fixture.expected.score);
  expect(source.score).toBe(fixture.target.score + fixture.guard.score + 1);
  expect(source.fs.type).toBe(fixture.expected.fs.type);
  expect(source.fs.features.LEFT_DTR).toBe(fixture.target.fs);
  expect(source.fs.features.RIGHT_DTR).toBe(fixture.guard.fs);
  // Conditional scope is a phrase-sign. Its original typed graph owns
  // LEFT_DTR/RIGHT_DTR; HEAD_DTR is present only on headed-phrase types.
  expect(Object.keys(source.fs.features).sort()).toEqual(Object.keys(fixture.expected.fs.features).sort());
  expect(source.fs.features.HEAD_DTR).toBe(fixture.expected.fs.features.HEAD_DTR);
  expect(source.fs.features.NON_HEAD_DTR).toBe(fixture.expected.fs.features.NON_HEAD_DTR);
  expect(source.traits.construction).toEqual(fixture.expected.construction);
  expect(source.fs.features.SYNSEM).toBe(synsemFeatureStructure(source.semantic));
  expect(validateFeatureStructure(source.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  const construction = constructionDaughterJoin("adjacent", fixture.context.tokens);
  const nativeConstruction = construction.sourceTerm!(source, true);
  const conditionBoundary = nonlocalConditionTarget(source);
  const finalArgumentPeriod = selectedFinalArgumentPeriod(source);
  expect(source.tokens instanceof JoinedVector && source.tokens.values).toBeUndefined();
  expect(source.coverage instanceof JoinedCoverage && source.coverage.values).toBeUndefined();
  const selected = materializeNativeConditionScope(source);
  expect(nativeConstruction).toBe(construction.left(selected));
  expect(construction.sourceTerm!(source, false)).toBe(construction.right(selected));
  expect(conditionBoundary).toBe(nonlocalConditionTarget(selected));
  expect(finalArgumentPeriod).toBe(selectedFinalArgumentPeriod(selected));
  expect(selected.synsem).toBe(source.semantic);
  expect(selected.fs).toBe(source.fs);
  expect(selected.evidence).toEqual(fixture.expected.evidence);
  expect(selected.tokens).toEqual(fixture.expected.tokens);
  expect(selected.consumedTokenIndices).toEqual(fixture.expected.consumedTokenIndices);
  for (const daughter of [left, right]) retainedLeaf(daughter);
});

it("does not promote the adjacent bare Q6H Time into the condition's administration", () => {
  const fixture = administration("Take 1 tablet every 6 hours if vomiting more than 3 times a day", "en");
  expect(UNIFY_ADJACENT.combine(fixture.context, fixture.interval, fixture.guard)).toBeUndefined();
  const left = nativeInput(fixture.interval), right = nativeInput(fixture.guard);
  expect(composeScalarScopeConstraint(left.producing, right.producing,
    left.firstToken.sourceStart, right.lastToken.sourceEnd)).toBeUndefined();
  retainedLeaf(left);
  retainedLeaf(right);
});

it("retains each actual lexical predicate and request when the same source is read again", () => {
  const fixture = administration("Take 1 tablet every 6 hours if vomiting more than 3 times a day", "en");
  const fresh = clause(fixture.source, fixture.locale, fixture.context.tokens);
  const guard = required(prnLexicalRule().match(fresh, fixture.guard.span.start).find(value =>
    value.span.end === fresh.limit && !!value.synsem.valence.instructionCondition?.prnReading?.observedFrequency),
  "fresh real predicate");
  expect(guard).not.toBe(fixture.guard);
  const first = runScope(fixture), next = runScope(fixture, guard, fresh);
  const expected = required(UNIFY_ADJACENT.combine(fresh, fixture.target, guard), "fresh registered scope");
  expect(next.source.semantic).toEqual(expected.synsem);
  expect(next.source.score).toBe(expected.score);
  expect(next.source.fs.features.RIGHT_DTR).toBe(guard.fs);
  expect(selectedConditionPredicateSign(first.closed)).toBe(fixture.guard);
  expect(selectedConditionPredicateSign(next.closed)).toBe(guard);
  const reading = required(guard.synsem.valence.instructionCondition?.prnReading, "fresh PRN reading");
  const prn = required(next.source.semantic.valence.prn, "fresh executable PRN");
  expect(prn.lookupRequest ?? prn.reasons?.[0]?.lookupRequest)
    .toBe(reading.lookupRequest ?? reading.reasons?.[0]?.lookupRequest);
});


it("rebinds a shared scope deduction to the actual current predicate Sign", () => {
  const fixture = administration("Take 1 tablet every 6 hours if vomiting more than 3 times a day", "en");
  const replacement: HpsgSign = { ...fixture.guard, score: fixture.guard.score + 5 };
  const first = required(combineSigns(fixture.target, fixture.guard, fixture.context.deps,
    "hpsg.phrase.unify-adjacent"), "first original scope");
  const current = required(combineSigns(fixture.target, replacement, fixture.context.deps,
    "hpsg.phrase.unify-adjacent"), "current original scope");
  const predicate = required(replacement.synsem.valence.instructionCondition, "current predicate");
  const closed = required(current.synsem.valence.instructionConditionAntecedents?.find(value =>
    value.sourceStart === predicate.sourceStart && value.predicate === predicate.predicate), "current antecedent");
  expect(selectedConditionPredicateSign(closed)).toBe(replacement);
  expect(current.score).toBe(fixture.target.score + replacement.score + 1);
  expect(current.synsem.head.dose).toEqual(first.synsem.head.dose);
  expect(current.synsem.head.schedule).toEqual(first.synsem.head.schedule);
  expect(current.synsem.valence.prn).toEqual(first.synsem.valence.prn);
});
