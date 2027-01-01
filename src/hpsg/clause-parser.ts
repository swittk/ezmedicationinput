import { medicationConditionLexicalFeatures } from "../medication-condition";
import { inferMedicationLocale } from "../locale-detection";
import { parseHpsgChart } from "./chart";
import { projectHpsgSignToState } from "./projection";
import { HpsgGrammar, HpsgLexicalRule, HpsgPhraseRule, HpsgSign, lexicalSign } from "./signature";
import { combineSignFeatureStructures, signFeatureStructure } from "./feature-structure";
import { combineSigns } from "./unification";
import {
  compactIntervalRule,
  cycleScheduleRule,
  openEndedScheduleRule,
  cadenceFirstFrequencyRule,
  calendarDateListRule,
  cadenceFirstImplicitSingleDoseRule,
  countAndDurationRule,
  countFrequencyRule,
  dayRangeLexicalRule,
  monthlyDayOfMonthLexicalRule,
  eventOffsetRule,
  alternateEventCadenceRule,
  quantityFirstActivityTimingRule,
  quantityFirstEventOffsetRule,
  eventTimingPhraseRule,
  maximumDosePerPeriodRule,
  multiplicativeDoseFrequencyRule,
  separatedIntervalRule,
  singleOccurrencePhraseRule,
  timeOfDayRule,
  timingLexicalRule
} from "./rules/timing-rules";
import { prnLexicalRule, symptomAdjustmentLexicalRule, symptomOnsetPrnRule } from "./rules/prn-rules";
import {
  instructionLexicalRule, mealDrinkRule, cautionRule, negatedTimingRule, startingDoseRule, unrelatedSentenceTokens,
  proceduralActionLexicalRule,
  standaloneProhibitionCadence,
  workflowLexicalRule
} from "./rules/instruction-rules";
import {
  calendarExclusionLexicalRule,
  weekdayComplementReferenceLexicalRule,
  containsCalendarExclusionSourceCue,
  conditionLexicalRule,
  getConditionFeatures,
  medicationGuardLexicalRule
} from "./rules/condition-rules";
import { resolveOpaquePrnNominals, sourceRangeAttachmentClass } from "./procedural-context";
import { bareSiteLexicalRule, siteLexicalRule } from "./rules/site-rules";
import {
  connectorLexicalRule,
  configuredRouteCoveringSplit,
  directiveMarkerLexicalRule,
  phaseAdjustmentLexicalRule,
  doseLexicalRule,
  perTargetCountDoseRule,
  fillerLexicalRule,
  methodLexicalRule,
  productLexicalRule,
  routeLexicalRule
} from "./rules/core-rules";
import { HpsgClauseContext } from "./rule-context";
import { CALENDAR_COMPLEMENT_DAY_MODIFIERS } from "./lexical-classes";
import { clinicalQuantityLexicalRule } from "./rules/clinical-quantity-rules";
import type { TextRange } from "../types";

// Shared absence is immutable; selected scopes copy before adding a requirement.
const EMPTY_NONLOCAL: NonNullable<HpsgSign["synsem"]["nonlocal"]> = { scopeRequirements: [] };

function withScopeRequirements(
  rule: HpsgLexicalRule<HpsgClauseContext>,
  opaqueSpans?: readonly TextRange[]
): HpsgLexicalRule<HpsgClauseContext> {
  return {
    id: rule.id,
    type: rule.type,
    match(context, start) {
      const conditions = getConditionFeatures(context);
      const signs = rule.match(context, start);
      if (!signs.length) return signs;
      const result: HpsgSign[] = [];
      for (let index = 0; index < signs.length; index++) {
        const sign = signs[index];
        if (opaqueSpans?.length && overlapsOpaqueSpan(sign, opaqueSpans)) continue;
        result.push(attachLexicalScope(context, sign, conditions));
      }
      return result;
    }
  };
}

function overlapsOpaqueSpan(sign: HpsgSign, spans: readonly TextRange[]): boolean {
  for (const token of sign.tokens) {
    for (const span of spans) {
      if (span.start < token.sourceEnd && token.sourceStart < span.end) return true;
    }
  }
  return false;
}

function attachLexicalScope(
  context: HpsgClauseContext, sign: HpsgSign, conditions: ReturnType<typeof getConditionFeatures>
): HpsgSign {
  if (!sign.tokens.length || sign.type === "conditional-sign") return sign;
  let sourceStart = Infinity, sourceEnd = -Infinity;
  for (const token of sign.tokens) {
    sourceStart = Math.min(sourceStart, token.sourceStart);
    sourceEnd = Math.max(sourceEnd, token.sourceEnd);
  }
  const existing = sign.synsem.nonlocal?.scopeRequirements ?? EMPTY_NONLOCAL.scopeRequirements!;
  let merged = existing;
  for (const requirement of conditions) {
    if (!(sourceStart >= requirement.targetStart && sourceEnd <= requirement.targetEnd)) continue;
    if (!merged.some((candidate) =>
      candidate.sourceStart === requirement.sourceStart &&
      candidate.sourceEnd === requirement.sourceEnd &&
      candidate.targetStart === requirement.targetStart &&
      candidate.targetEnd === requirement.targetEnd
    )) {
      if (merged === existing) merged = [...existing];
      merged.push(requirement);
    }
  }
  const attachmentClass = sign.synsem.head.schedule?.attachmentClass ??
    (sign.synsem.head.schedule?.cycleDayConstraint?.maxTreatmentDays !== undefined ? "administration" : undefined) ??
    sourceRangeAttachmentClass(
    context, sourceStart, sourceEnd, Boolean(sign.synsem.head.dose || sign.synsem.valence.site ||
      sign.synsem.head.schedule?.maxDosePerPeriod?.length ||
      sign.synsem.head.schedule?.maxDosePerAdministration?.length || sign.synsem.head.schedule?.occurrenceCap ||
      sign.synsem.head.schedule?.countMax !== undefined),
    sign.synsem.head.schedule?.phaseStartReference === "treatment-day-start", Boolean(sign.synsem.head.schedule));
  if (sign.synsem.head.schedule && attachmentClass === "administration" && sign.tokens.length > 1) {
    const owned = context.clinicalCache.scheduleTokenIndices ??= new Set<number>();
    for (const token of sign.tokens) owned.add(token.index);
    if (sign.ownedScheduleDaughterStart !== undefined && !merged.length) {
      (context.clinicalCache.ownedScheduleDaughterStarts ??= new Set()).add(sign.ownedScheduleDaughterStart);
    }
  }
  // Reuse immutable daughters whose selected attachment has not changed.
  // Keep the same normalized empty scope record used for chart equality.
  const original = sign.synsem;
  let head = original.head, valence = original.valence;
  const routeChanged = head.route && head.route.attachmentClass !== attachmentClass;
  const doseChanged = head.dose && head.dose.attachmentClass !== attachmentClass;
  const scheduleChanged = head.schedule && head.schedule.attachmentClass !== attachmentClass;
  if (routeChanged || doseChanged || scheduleChanged) {
    head = Object.assign({}, head);
    if (routeChanged) head.route = Object.assign({}, head.route, { attachmentClass });
    if (doseChanged) head.dose = Object.assign({}, head.dose, { attachmentClass });
    if (scheduleChanged) head.schedule = Object.assign({}, head.schedule, { attachmentClass });
  }
  if (valence.site && valence.site.attachmentClass !== attachmentClass)
    valence = Object.assign({}, valence, { site: Object.assign({}, valence.site, { attachmentClass }) });
  const nonlocal = original.nonlocal?.scopeRequirements === merged ? original.nonlocal
    : !original.nonlocal && merged === EMPTY_NONLOCAL.scopeRequirements ? EMPTY_NONLOCAL
    : Object.assign({}, original.nonlocal, { scopeRequirements: merged });
  if (head === original.head && valence === original.valence && nonlocal === original.nonlocal) return sign;
  const synsem = Object.assign({}, original, { head, valence, nonlocal });
  // Lexical constructions may already contain a typed phrase. Rebind
  // its SYNSEM while retaining its daughters; rebuilding it as a bare
  // word would erase the grammatical derivation and headed constraints.
  const left = sign.fs.features.LEFT_DTR;
  const right = sign.fs.features.RIGHT_DTR;
  // Attachment classes do not change the typed feature graph's shape.
  // Rebuild that graph only when the selected scope requirements changed.
  const fs = merged === existing ? sign.fs
    : left?.kind === "node" && right?.kind === "node"
      ? combineSignFeatureStructures(left, right, sign.type,
        sign.construction?.headSide, synsem)!
      : signFeatureStructure(sign.type, synsem);
  return Object.assign({}, sign, { synsem, fs });
}

// Rule definitions contain no clause state. Each invocation receives its own
// context, so ordinary chart probes can share their immutable grammar inventory.
const CONDITION_RULE = conditionLexicalRule();
const MEDICATION_GUARD_RULE = medicationGuardLexicalRule();
const CALENDAR_EXCLUSION_RULE = calendarExclusionLexicalRule();
const WEEKDAY_COMPLEMENT_RULE = weekdayComplementReferenceLexicalRule();
const SCOPED_WEEKDAY_COMPLEMENT_RULE = withScopeRequirements(WEEKDAY_COMPLEMENT_RULE);
const PROCEDURAL_RULE = proceduralActionLexicalRule();
const ROUTE_RULE = routeLexicalRule();
const LEXICAL_RULES = [
  directiveMarkerLexicalRule(),
  phaseAdjustmentLexicalRule(),
  methodLexicalRule(),
  ROUTE_RULE,
  productLexicalRule(),
  clinicalQuantityLexicalRule(),
  maximumDosePerPeriodRule(),
  multiplicativeDoseFrequencyRule(),
  perTargetCountDoseRule(),
  doseLexicalRule(),
  cycleScheduleRule(),
  calendarDateListRule(),
  openEndedScheduleRule(),
  compactIntervalRule(),
  separatedIntervalRule(),
  cadenceFirstImplicitSingleDoseRule(),
  cadenceFirstFrequencyRule(),
  singleOccurrencePhraseRule(),
  countFrequencyRule(),
  alternateEventCadenceRule(),
  quantityFirstActivityTimingRule(),
  quantityFirstEventOffsetRule(),
  eventOffsetRule(),
  eventTimingPhraseRule(),
  monthlyDayOfMonthLexicalRule(),
  dayRangeLexicalRule(),
  timingLexicalRule(),
  countAndDurationRule(),
  timeOfDayRule(),
  symptomAdjustmentLexicalRule(),
  symptomOnsetPrnRule(),
  prnLexicalRule(),
  PROCEDURAL_RULE,
  workflowLexicalRule(),
  negatedTimingRule(),
  startingDoseRule(),
  mealDrinkRule(),
  cautionRule(),
  instructionLexicalRule(),
  siteLexicalRule(),
  bareSiteLexicalRule(),
  fillerLexicalRule(),
  connectorLexicalRule()
];
const SCOPED_LEXICAL_RULES = LEXICAL_RULES.map(rule => withScopeRequirements(rule));
const PHRASE_RULES: HpsgPhraseRule<HpsgClauseContext>[] = [{
  id: "hpsg.phrase.unify-adjacent",
  combine: (context, left, right, acceptMother) =>
    combineSigns(left, right, context.deps, "hpsg.phrase.unify-adjacent", acceptMother)
}];
const BASE_GRAMMAR: HpsgGrammar<HpsgClauseContext> = {
  lexicalRules: [CONDITION_RULE, ...SCOPED_LEXICAL_RULES],
  phraseRules: PHRASE_RULES
};

function withConfiguredRouteOwnership(
  grammar: HpsgGrammar<HpsgClauseContext>
): HpsgGrammar<HpsgClauseContext> {
  let configuredRoutes: Map<number, HpsgSign[]> | undefined;
  return {
    lexicalRules: grammar.lexicalRules.map(rule => rule.id !== ROUTE_RULE.id ? rule : {
      ...rule,
      match(context, start) {
        const signs = rule.match(context, start);
        if (signs.some(sign => sign.evidence[0].configuredRoute && sign.tokens.length > 1))
          (configuredRoutes ??= new Map()).set(start, signs);
        return signs;
      }
    }),
    phraseRules: grammar.phraseRules.map(rule => rule !== PHRASE_RULES[0] ? rule : {
      ...rule,
      combine(context, left, right, acceptMother) {
        const compound = configuredRoutes && configuredRouteCoveringSplit(configuredRoutes, left, right);
        const combined = rule.combine(context, left, right, compound ? undefined : acceptMother);
        // A covering compound changes the score, so chart admission follows
        // that adjustment. Unaffected joins retain their early admission.
        if (combined && compound) combined.score -= compound.score - compound.tokens.length + 1;
        return combined;
      }
    })
  };
}

function buildGrammar(context: HpsgClauseContext): HpsgGrammar<HpsgClauseContext> {
  const grammar = buildAdministrationGrammar(context);
  const unrelated = unrelatedSentenceTokens(context);
  return !unrelated ? grammar : {
    ...grammar,
    lexicalRules: grammar.lexicalRules.map(rule => ({
      ...rule, match: (context, start) => unrelated.has(start) ? [] : rule.match(context, start)
    }))
  };
}

function buildAdministrationGrammar(context: HpsgClauseContext): HpsgGrammar<HpsgClauseContext> {
  // Only install clinical-adjunct constructions when lexical surface cues
  // occur. Ordinary BID/eye/route SIGs pay no extra sign/chart cost.
  const source = context.state.input;
  const locale = context.options?.locale ?? inferMedicationLocale(source);
  // One effective source provider owns installation, token admission and
  // full-source readers. The caller's options object remains unchanged.
  if (!context.options?.locale) context.options = { ...context.options, locale };
  const hasMedicationGuardLead = medicationConditionLexicalFeatures(locale).sourceCue.test(source);
  const hasCalendarExclusion = containsCalendarExclusionSourceCue(source, locale);
  const hasWeekdayComplement = context.tokens.some(token =>
    CALENDAR_COMPLEMENT_DAY_MODIFIERS.has(token.canonical ?? token.lower));
  const program = resolveOpaquePrnNominals(context);
  const limits = program.relativeClocks && Array.from(program.relativeClocks.values());
  const opaqueSpans = limits && program.frontedConditionSpans ? [...limits, ...program.frontedConditionSpans] : limits ?? program.frontedConditionSpans;
  if (!hasMedicationGuardLead && !hasCalendarExclusion && !hasWeekdayComplement && !opaqueSpans?.length)
    return context.options?.routeMap ? withConfiguredRouteOwnership(BASE_GRAMMAR) : BASE_GRAMMAR;

  const lexicalRules = [CONDITION_RULE];
  if (limits) lexicalRules.push({
    id: "hpsg.lex.action.relativeClock", type: "word-sign",
    match(context, start) {
      const range = limits.find(limit => context.tokens[start].sourceStart === limit.start);
      if (!range) return [];
      let end = start;
      while (end < context.limit && context.tokens[end].sourceEnd <= range.end) end++;
      if (end === start || context.tokens[end - 1].sourceEnd !== range.end) return [];
      return [lexicalSign({ type: "schedule-sign", rule: "hpsg.lex.action.relativeClock",
        tokens: context.tokens.slice(start, end), score: 11,
        synsem: {
          head: { schedule: { timeOfDay: range.times, attachmentClass: "procedure" } },
          valence: {}, cont: { clauseKind: "administration" }
        }
      })];
    }
  });
  if (hasMedicationGuardLead) lexicalRules.push(MEDICATION_GUARD_RULE);
  if (hasCalendarExclusion) lexicalRules.push(CALENDAR_EXCLUSION_RULE);
  if (hasWeekdayComplement) lexicalRules.push(opaqueSpans?.length
    ? withScopeRequirements(WEEKDAY_COMPLEMENT_RULE, opaqueSpans)
    : SCOPED_WEEKDAY_COMPLEMENT_RULE);
  for (let index = 0; index < LEXICAL_RULES.length; index++) {
    const rule = LEXICAL_RULES[index];
    lexicalRules.push(opaqueSpans?.length && rule !== PROCEDURAL_RULE
      ? withScopeRequirements(rule, opaqueSpans)
      : SCOPED_LEXICAL_RULES[index]);
  }
  const grammar = { lexicalRules, phraseRules: PHRASE_RULES };
  return context.options?.routeMap ? withConfiguredRouteOwnership(grammar) : grammar;
}

function hasUsefulAnalysis(sign: HpsgSign | undefined): sign is HpsgSign {
  if (!sign || sign.synsem.nonlocal?.scopeRequirements?.length) {
    return false;
  }
  const { head, valence } = sign.synsem;
  return Boolean(
    head.method ||
    head.route ||
    head.dose ||
    head.schedule ||
    valence.site ||
    valence.prn ||
    valence.instructions?.length ||
    valence.patientInstruction
  );
}

function hasClinicalAdjunctAnalysis(sign: HpsgSign): boolean {
  return Boolean(sign.synsem.cont.clinicalAdjunct);
}

function semanticFeatureCount(sign: HpsgSign): number {
  const { head, valence } = sign.synsem;
  let count = 0;
  if (head.method) count += 1;
  if (head.route) count += 1;
  if (head.dose) count += 1;
  if (head.schedule) count += 1;
  if (valence.site) count += valence.site.coordination ? 3 : 1;
  if (valence.prn) count += 1;
  if (valence.instructions?.length) count += 1;
  if (valence.patientInstruction) count += 1;
  if (sign.synsem.cont.clinicalAdjunct) count += 1;
  return count;
}

function buildCompatibleSemanticCover(
  context: HpsgClauseContext,
  signs: HpsgSign[],
  best: HpsgSign
): HpsgSign {
  let cover = best;
  const candidates = signs
    .filter((sign) => sign !== best && !sign.synsem.nonlocal?.scopeRequirements?.length &&
      (hasUsefulAnalysis(sign) || hasClinicalAdjunctAnalysis(sign)))
    .sort((left, right) => {
      const semanticDelta = semanticFeatureCount(right) - semanticFeatureCount(left);
      if (semanticDelta) return semanticDelta;
      const coverageDelta = right.consumedTokenIndices.length - left.consumedTokenIndices.length;
      if (coverageDelta) return coverageDelta;
      return right.score - left.score;
    });

  if (candidates.length) {
    // The cover only grows by union. Keep its membership once, including
    // tokens consumed outside a daughter's surface span.
    const covered = new Set(cover.consumedTokenIndices);
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const indices = candidate.consumedTokenIndices;
      let j = 0;
      while (j < indices.length && !covered.has(indices[j])) j++;
      if (j < indices.length) continue;
      const combined = combineSigns(cover, candidate, context.deps, "hpsg.cover.unify-gap");
      if (!combined) continue;
      cover = combined;
      for (j = 0; j < indices.length; j++) covered.add(indices[j]);
    }
  }
  return standaloneProhibitionCadence(context, cover);
}

export function parseHpsgClause(context: HpsgClauseContext): HpsgSign | undefined {
  const result = parseHpsgChart(context, buildGrammar(context), {
    limit: context.limit
  });
  const best = result.best;
  // A long clinical adjunct can be the largest chart constituent while an
  // opaque connector separates its administration head. Complete the same
  // semantic cover before deciding whether a usable medication was found.
  if (!best || best.synsem.nonlocal?.scopeRequirements?.length ||
      (!hasUsefulAnalysis(best) && !hasClinicalAdjunctAnalysis(best))) return undefined;
  const cover = buildCompatibleSemanticCover(context, result.signs, best);
  if (!hasUsefulAnalysis(cover)) return undefined;
  if (context.project) {
    projectHpsgSignToState(cover, context.state, context.tokens, context.deps);
  }
  return cover;
}
