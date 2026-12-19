import { selectedActionOrigin } from "../src/action-origin";
import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { FhirPeriodUnit } from "../src/types";
import { eventContext } from "./helpers/event-chart";
import {
  selectedActionAttachment, selectedActionOccurrences, selectedActionOwnsMethod
} from "../src/hpsg/action-binding";
import { evidenceAt, evidenceLength } from "../src/hpsg/evidence-history";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import {
  cadenceFirstFrequencyRule, countAndDurationRule, countFrequencyRule, timeOfDayRule
} from "../src/hpsg/rules/timing-rules";
import { JoinedCoverage, JoinedVector } from "../src/hpsg/source-history";
import { canonicalFeatureStructure } from "../src/hpsg/type-system";
import {
  scalarScopeConstraint,
  type GuardedScalarConstraint, type ScalarUnificationConstraint
} from "../src/hpsg/guarded-directive-domains";
import {
  combineSigns, selectedConditionPredicateSign, type NativeConditionScopeSource,
  type NativeUnificationSource, type NativeScalarUnificationSource
} from "../src/hpsg/unification";
import type { HpsgSign, HpsgActiveConstraint, HpsgNativePayload } from "../src/hpsg/signature";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";

const rule = "hpsg.phrase.unify-adjacent";
type ScopeSource = NativeConditionScopeSource<GuardedScalarConstraint>;
type ScalarResult = NativeScalarUnificationSource<ScalarUnificationConstraint | GuardedScalarConstraint>;
type ChainResult = ScalarResult | ScopeSource;
type ChainSource = NativeUnificationSource;

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new TypeError("Missing registered scope continuation fixture: " + label);
  return value;
}

function unforced(source: ChainResult): void {
  expect(source.tokens).toBeInstanceOf(JoinedVector);
  expect(source.coverage).toBeInstanceOf(JoinedCoverage);
  if (source.tokens instanceof JoinedVector) expect(source.tokens.values).toBeUndefined();
  if (source.coverage instanceof JoinedCoverage) expect(source.coverage.values).toBeUndefined();
  expect(source.sign).toBeUndefined();
}

function join(left: ChainSource, right: ChainSource, context: HpsgClauseContext,
  factory: HpsgNativePayload, leftActive: HpsgActiveConstraint, rightActive: HpsgActiveConstraint): ChainResult {
  const production = required(UNIFY_ADJACENT.restricted, "actual registered declaration");
  const roles = required(production.daughterRoles, "actual declared incidence");
  expect(roles(leftActive).left & roles(rightActive).right).not.toBe(0);
  const producing = required(production.compose(context, leftActive, rightActive,
    left.span.start, right.span.start, right.span.end), "actual registered producing interface");
  if (!("kind" in producing) || producing.kind !== "scalar-unification" && producing.kind !== "guarded-scalar")
    throw new TypeError("The registered scalar/scope equation lost its actual result kind");
  const source = required(factory.compose(producing, left, right,
    left.span.start, right.span.start, right.span.end), "actual registered scope/scalar construction");
  expect(source.producing).toBe(producing);
  if ("operation" in source && source.operation === "scope") {
    if (producing.kind !== "guarded-scalar") throw new TypeError("Scope lost its guarded interface");
  } else if (!("kind" in source) || source.kind !== "scalar-unification")
    throw new TypeError("Registered continuation returned a different source operation");
  return source as ChainResult;
}

const scenarios: Array<{
  language: string; locale: "en" | "th"; text: string; starts: number[]; duration: number;
}> = [
  {
    language: "English", locale: "en",
    text: "Take 1 tablet twice daily if needed at 08:00 for 1 days",
    starts: [0, 1, 3, 5, 7, 9], duration: 1
  },
  {
    language: "Thai", locale: "th",
    text: "กิน 1 เม็ด วันละ 2 ครั้ง เมื่อจำเป็น เวลา 08:00 นาน 7 วัน",
    starts: [0, 1, 3, 6, 8, 10], duration: 7
  }
];

// These controls exercise the actual producing interface and constructors.
// Ordinary composition supplies a reference at every edge; it is never a
// native fallback, and only the final native result is published as a Sign.
it.each(scenarios)("continues the registered $language scalar through PRN scope, clock and course",
  ({ locale, text, starts, duration }) => {
    const context = eventContext(tokenize(text), undefined, { locale }, text);
    context.deps = nativeUnificationContext({
      ...context.deps, sourceTokens: context.tokens, sourceLocale: locale, options: { locale },
      normalizeSiteText: value => value,
      isCompatibleRouteRefinement: (current, next) => current === undefined || current === next
    });
    prepareInstructionCandidates(context);
    const production = required(UNIFY_ADJACENT.restricted, "registered scope declaration");
    const declared = required(UNIFY_ADJACENT.daughterRelation(context), "registered receiving equations");
    const relations = [...("admits" in declared ? [declared] : declared),
      daughterAlternatives(required(UNIFY_ADJACENT.daughterKeys, "registered alternatives"))];
    const factory = required(production.nativePayload, "registered scope factory")(
      context, UNIFY_ADJACENT.daughterPorts(context), relations);
    const steps = [
      {
        label: "Method", rule: methodLexicalRule(),
        accepts: (sign: HpsgSign) => sign.synsem.head.method?.headClass === "administration"
      },
      {
        label: "Dose", rule: doseLexicalRule(),
        accepts: (sign: HpsgSign) => sign.synsem.head.dose?.value === 1 && sign.synsem.head.dose.unit === "tab"
      },
      {
        label: "Cadence", rule: locale === "th" ? cadenceFirstFrequencyRule() : countFrequencyRule(),
        accepts: (sign: HpsgSign) => sign.synsem.head.schedule?.frequency === 2 &&
          sign.synsem.head.schedule.period === 1 && sign.synsem.head.schedule.periodUnit === FhirPeriodUnit.Day
      },
      {
        label: "Predicate", rule: prnLexicalRule(),
        accepts: (sign: HpsgSign) => !!sign.synsem.valence.instructionCondition?.prnReading?.enabled &&
          !sign.synsem.valence.instructionCondition.clinicalGuard
      },
      {
        label: "Clock", rule: timeOfDayRule(),
        accepts: (sign: HpsgSign) => sign.synsem.head.schedule?.timeOfDay?.[0] === "08:00:00"
      },
      {
        label: "Course", rule: countAndDurationRule(),
        accepts: (sign: HpsgSign) => sign.synsem.head.schedule?.duration === duration &&
          sign.synsem.head.schedule.durationUnit === FhirPeriodUnit.Day
      }
    ];
    const leaves = steps.map((step, index) => {
      const end = starts[index + 1] ?? context.limit;
      for (const sign of step.rule.match(context, starts[index])) {
        if (sign.span.start !== starts[index] || sign.span.end !== end || !step.accepts(sign)) continue;
        const producing = scalarScopeConstraint(sign);
        if (!producing) continue;
        expect(producing.kind).toBe(index === 3 ? "scope-predicate" : "scalar-unification");
        const source = required(factory.native(sign), "registered original leaf source");
        if (!("semantic" in source)) throw new TypeError("The registered scalar leaf lost its actual meaning");
        expect(source.nativeSign).toBe(sign);
        expect(source.semantic).toBe(sign.synsem);
        expect(source.fs).toBe(sign.fs);
        const active = required(UNIFY_ADJACENT.restricted!.classify(context, sign, 0), "registered leaf interface");
        return { sign, source, active };
      }
      throw new TypeError("No admitted registered " + step.label + " at " + starts[index] + " in " + text);
    });
    const predicate = leaves[3].sign;
    const reading = required(predicate.synsem.valence.instructionCondition?.prnReading, "intrinsic PRN reading");
    const action = required(leaves[0].sign.synsem.valence.instructionActions?.[0], "actual Method Action");
    let source: ChainSource = leaves[0].source;
    let active = leaves[0].active;
    let ordinary = leaves[0].sign;
    let scoped: ScopeSource | undefined;
    const prefixes: ChainResult[] = [];

    for (let index = 1; index < leaves.length; index++) {
      const right = leaves[index];
      const expected = required(combineSigns(ordinary, right.sign, context.deps, rule, undefined, context.limit),
        "ordinary " + steps[index].label + " join");
      const next = join(source, right.source, context, factory, active, right.active);
      active = next.producing;
      expect(next.semantic).toEqual(expected.synsem);
      const term = required(factory.term, "registered receiving observation");
      for (let equation = 0; equation < relations.length; equation++) {
        const relation = relations[equation];
        expect(term(next, relation, true), steps[index].label + " receiving " + equation + " left")
          .toBe(relation.left(expected));
        expect(term(next, relation, false), steps[index].label + " receiving " + equation + " right")
          .toBe(relation.right(expected));
      }
      expect(next.score).toBe(expected.score);
      expect(next.type).toBe(expected.type);
      expect(next.span).toEqual(expected.span);
      expect(next.fs.features.LEFT_DTR).toBe(source.fs);
      expect(next.fs.features.RIGHT_DTR).toBe(right.source.fs);
      expect(next.traits.construction).toEqual(expected.construction);
      expect(next.history.proof.length).toBe(evidenceLength(expected));
      for (let proof = 0; proof < next.history.proof.length; proof++)
        expect(evidenceAt(next.history, proof)?.rule).toBe(evidenceAt(expected, proof)?.rule);
      expect(next.conditionInput.synsem).toBe(next.semantic);
      expect(next.conditionInput.tokens).toBe(next.tokens);
      expect(next.producing.type).toBe(next.type);
      expect(next.producing.members).toBe(1);
      expect(next.producing.pendingStart).toBeUndefined();
      expect(next.producing.pendingEnd).toBeUndefined();

      if (index === 3) {
        if (!("operation" in next) || next.operation !== "scope")
          throw new TypeError("The actual predicate did not select native scope");
        scoped = next;
        expect(next.producing.kind).toBe("guarded-scalar");
        expect(next.conditionPredicate).toBe(predicate);
      } else {
        if (!("kind" in next) || next.kind !== "scalar-unification")
          throw new TypeError("An ordinary adjunct did not continue through native scalar composition");
        expect(next.producing.kind).toBe(index > 3 ? "guarded-scalar" : "scalar-unification");
      }
      prefixes.push(next);
      for (const prefix of prefixes) unforced(prefix);
      source = next;
      ordinary = expected;
    }

    const selectedScope = required(scoped, "actual intermediate scope source");
    const final = required(prefixes[prefixes.length - 1], "final scalar continuation");
    if (!("kind" in final) || final.kind !== "scalar-unification")
      throw new TypeError("The course did not continue the scoped administration");
    expect(final.semantic.head.method).toMatchObject({ verb: "take", headClass: "administration" });
    expect(final.semantic.head.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(final.semantic.head.schedule).toMatchObject({
      frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["08:00:00"], duration, durationUnit: FhirPeriodUnit.Day
    });
    expect(final.semantic.valence.prn?.enabled).toBe(true);
    expect(final.semantic.valence.prn?.conditional).toBeUndefined();
    expect(final.semantic.valence.prn?.sourceRange).toBe(reading.sourceRange);
    expect(final.semantic.cont.scopeClosed).toBe(true);
    expect(final.semantic.valence.instructionCondition).toBeUndefined();
    expect(final.semantic.cont.scopedAdministrations).toBeUndefined();
    expect(final.producing.kind).toBe("guarded-scalar");
    expect(final.producing.schedule).toBe(true);
    expect(final.producing.prn).toBe(true);
    expect(final.producing.clause).toBe(final.semantic.cont.clauseKind);

    const actions = required(final.semantic.valence.instructionActions, "retained Action");
    expect(actions).toHaveLength(1);
    expect(selectedActionOrigin(actions[0])).toBe(selectedActionOrigin(action));
    // The registered numeric Dose is independent: its source is a doseRange,
    // while the actual selected Method identifies the administration Action.
    // A bound Amount carrier must not be invented for this lexical reading.
    const method = required(final.semantic.head.method, "selected Method");
    const occurrences = selectedActionOccurrences(actions);
    expect(occurrences.current(action)).toBe(actions[0]);
    expect(selectedActionOwnsMethod(actions[0], method)).toBe(true);
    expect(selectedActionAttachment(actions[0], final.semantic.head.dose, method)).toBe("administration");
    const doseRange = required(leaves[1].sign.synsem.valence.temporal?.doseRanges?.[0], "authored Dose source");
    expect(final.semantic.valence.temporal?.doseRanges).toEqual([doseRange]);
    expect(final.semantic.valence.temporal?.doseRanges?.[0]).toBe(doseRange);
    expect(final.semantic.head.dose?.actionBinding).toBeUndefined();
    expect(final.semantic.valence.instructionAmounts).toBeUndefined();
    for (const value of [selectedScope.semantic, final.semantic]) {
      const closed = required(value.valence.instructionConditionAntecedents?.find(guard =>
        guard.predicate === predicate.synsem.valence.instructionCondition?.predicate &&
        guard.sourceStart === predicate.synsem.valence.instructionCondition?.sourceStart), "retained predicate");
      expect(selectedConditionPredicateSign(closed)).toBe(predicate);
      expect(closed.frames).toHaveLength(1);
      expect(selectedActionOrigin(closed.frames[0])).toBe(selectedActionOrigin(action));
      expect(occurrences.current(closed.frames[0])).toBe(actions[0]);
    }

    const selected = factory.materialize(final);
    expect(selected.synsem).toBe(final.semantic);
    expect(scalarScopeConstraint(selected)).toEqual(final.producing);
    expect(UNIFY_ADJACENT.restricted!.classify(context, selected, 0)).toEqual(final.producing);
    expect(selected.fs).toBe(final.fs);
    expect(canonicalFeatureStructure(selected.fs)).toEqual(canonicalFeatureStructure(ordinary.fs));
    expect(selected.tokens).toEqual(ordinary.tokens);
    expect(selected.consumedTokenIndices).toEqual(ordinary.consumedTokenIndices);
    expect(selected.score).toBe(ordinary.score);
    expect(selected.construction).toEqual(ordinary.construction);
    expect(selected.warnings).toEqual(ordinary.warnings);
    expect(selected.siteTokenIndices).toEqual(ordinary.siteTokenIndices);
    expect(selected.selectedScheduleDaughters).toEqual(ordinary.selectedScheduleDaughters);
    expect(factory.materialize(final)).toBe(selected);
    for (let index = 0; index + 1 < prefixes.length; index++) unforced(prefixes[index]);

    // Explicitly observing the final full proof may materialize the source
    // support of individual history entries. It must not publish a daughter
    // Sign or force any intermediate token vector.
    expect(selected.evidence).toEqual(ordinary.evidence);
    for (let index = 0; index + 1 < prefixes.length; index++) {
      const prefix = prefixes[index];
      expect(prefix.sign).toBeUndefined();
      if (prefix.tokens instanceof JoinedVector) expect(prefix.tokens.values).toBeUndefined();
    }
  });
