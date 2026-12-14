import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { timingLexicalRule } from "../src/hpsg/rules/timing-rules";
import { JoinedCoverage, JoinedVector } from "../src/hpsg/source-history";
import {
  composeScalarScopeConstraint, scalarScopeConstraint, type GuardedScalarConstraint
} from "../src/hpsg/guarded-directive-domains";
import {
  combineSigns, composeNativeConditionScope, composeNativeScalarSource,
  materializeNativeScalarSource, nativeScalarSource, selectedConditionPredicateSign,
  type HpsgUnificationContext, type NativeConditionScopeSource, type NativeScalarUnificationSource
} from "../src/hpsg/unification";
import type { HpsgSign, HpsgSynsem } from "../src/hpsg/signature";

const operation = "hpsg.phrase.unify-adjacent";
type NativeResult =
  NativeConditionScopeSource<GuardedScalarConstraint> | NativeScalarUnificationSource<GuardedScalarConstraint>;

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new TypeError("Missing registered predicate witness fixture: " + label);
  return value;
}

function predicate(value: HpsgSynsem): HpsgSign | undefined {
  expect(value.valence.instructionConditionAntecedents).toHaveLength(1);
  return selectedConditionPredicateSign(required(value.valence.instructionConditionAntecedents?.[0],
    "closed antecedent"));
}

function unforced(source: NativeResult): void {
  expect(source.tokens).toBeInstanceOf(JoinedVector);
  expect(source.coverage).toBeInstanceOf(JoinedCoverage);
  if (source.tokens instanceof JoinedVector) expect(source.tokens.values).toBeUndefined();
  if (source.coverage instanceof JoinedCoverage) expect(source.coverage.values).toBeUndefined();
  expect(source.sign).toBeUndefined();
}

// The fronted lexical fixture and rank replacement come from
// clinical-prn-witness.spec.ts. The native result continues through the same
// ordinary scalar operation before any native source is published as a Sign.
it("keeps the current fronted predicate through native scope replay and a daily continuation", () => {
  const text = "if fever 1 tablet daily";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = {
    ...context.deps, sourceTokens: context.tokens, sourceLocale: "en", options: { locale: "en" },
    normalizeSiteText: value => value,
    isCompatibleRouteRefinement: (current, next) => current === undefined || current === next
  };
  const original = required(prnLexicalRule().match(context, 0)[0], "fronted predicate");
  const dose = required(doseLexicalRule().match(context, original.span.end).find(sign =>
    sign.synsem.head.dose?.value === 1 && sign.synsem.head.dose.unit === "tab"), "actual Dose");
  const daily = required(timingLexicalRule().match(context, dose.span.end)[0], "daily schedule");
  expect(daily.span.end).toBe(context.limit);
  const winner: HpsgSign = { ...original, score: original.score + 1 };
  expect(winner.synsem).toBe(original.synsem);
  expect(winner).not.toBe(original);
  const live = nativeUnificationContext({ ...context.deps });
  const doseSource = nativeScalarSource(dose, required(scalarScopeConstraint(dose), "Dose interface"));
  const dailySource = nativeScalarSource(daily, required(scalarScopeConstraint(daily), "daily interface"));

  function ordinary(guard: HpsgSign, deps: HpsgUnificationContext) {
    const scope = required(combineSigns(guard, dose, deps, operation, undefined, context.limit),
      "original scope");
    const final = required(combineSigns(scope, daily, deps, operation, undefined, context.limit),
      "original daily continuation");
    return { scope, final };
  }

  function native(guard: HpsgSign) {
    const guardSource = nativeScalarSource(guard, required(scalarScopeConstraint(guard), "predicate interface"));
    expect(guardSource.producing.kind).toBe("scope-predicate");
    expect(guardSource.nativeSign).toBe(guard);
    const scopeProducing = required(composeScalarScopeConstraint(guardSource.producing, doseSource.producing,
      guardSource.firstToken.sourceStart, doseSource.lastToken.sourceEnd), "scope equation");
    if (scopeProducing.kind !== "guarded-scalar") throw new TypeError("Scope must produce its guarded interface");
    const scope = required(composeNativeConditionScope(scopeProducing, guardSource, doseSource,
      guardSource.conditionInput, doseSource.conditionInput, { left: guard }, live, context.limit), "native scope");
    const producing = required(composeScalarScopeConstraint(scope.producing, dailySource.producing,
      scope.firstToken.sourceStart, dailySource.lastToken.sourceEnd), "continuation equation");
    if (producing.kind !== "guarded-scalar") throw new TypeError("The daily continuation must retain its guard");
    const final = required(composeNativeScalarSource(producing, scope, dailySource,
      scope.conditionInput, dailySource.conditionInput, live, context.limit), "native daily continuation");
    return { scope, final };
  }

  function parity(actual: ReturnType<typeof native>, expected: ReturnType<typeof ordinary>, guard: HpsgSign) {
    expect(actual.scope.semantic).toEqual(expected.scope.synsem);
    expect(actual.scope.score).toBe(expected.scope.score);
    expect(actual.final.semantic).toEqual(expected.final.synsem);
    expect(actual.final.score).toBe(expected.final.score);
    expect(actual.scope.conditionPredicate).toBe(guard);
    expect(predicate(actual.scope.semantic)).toBe(guard);
    expect(predicate(actual.final.semantic)).toBe(guard);
    expect(predicate(expected.scope.synsem)).toBe(guard);
    expect(predicate(expected.final.synsem)).toBe(guard);
    unforced(actual.scope);
    unforced(actual.final);
  }

  const prior = native(original);
  parity(prior, ordinary(original, context.deps), original);
  const result = native(winner);
  const fresh = ordinary(winner, context.deps);
  parity(result, fresh, winner);
  expect(result.final.score).toBe(prior.final.score + 1);

  const replay = native(original);
  parity(replay, ordinary(original, context.deps), original);
  // Original Sign composition observes the same live equation after the
  // native calls. Replaying the old witness cannot retarget an emitted guard.
  const signedReplay = ordinary(original, live);
  expect(signedReplay.final.synsem).toEqual(replay.final.semantic);
  expect(signedReplay.final.score).toBe(replay.final.score);
  expect(predicate(signedReplay.scope.synsem)).toBe(original);
  expect(predicate(signedReplay.final.synsem)).toBe(original);
  expect(predicate(prior.final.semantic)).toBe(original);
  expect(predicate(result.scope.semantic)).toBe(winner);
  expect(predicate(result.final.semantic)).toBe(winner);
  for (const value of [prior, result, replay]) {
    unforced(value.scope);
    unforced(value.final);
  }

  const selected = materializeNativeScalarSource(result.final);
  expect(selected.synsem).toBe(result.final.semantic);
  expect(selected.synsem).toEqual(fresh.final.synsem);
  expect(selected.score).toBe(fresh.final.score);
  expect(predicate(selected.synsem)).toBe(winner);
  expect(predicate(prior.final.semantic)).toBe(original);
  expect(predicate(replay.final.semantic)).toBe(original);
  for (const value of [prior, result, replay]) unforced(value.scope);
  // These ranked sources retain the same immutable support. Publishing
  // the requested final vector observes that shared vector, while neither
  // sibling Sign nor any intermediate prefix is published or forced.
  for (const sibling of [prior.final, replay.final]) {
    expect(sibling.tokens).toBe(result.final.tokens);
    expect(sibling.coverage).toBe(result.final.coverage);
    expect(sibling.sign).toBeUndefined();
  }
});
