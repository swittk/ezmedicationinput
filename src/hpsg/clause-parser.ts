import { adviceNominalLexicalRule } from "./rules/advice-nominal-rules";
import { closeInstructionEligibilityValence, closeInstructionEventValence, closeInstructionRowValence, doseBindingAcceptsMethod, hasOpenActionDose, selectedActionOrigin } from "./action-binding";
import { selectedDoseArgumentBinding } from "./rules/core-rules";
import { selectHpsgClauseDefaults } from "./defaults";
import { selectedActionValenceAt } from "./procedural-context";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { inferMedicationLocale } from "../locale-detection";
import { parseHpsgChart } from "./chart";
import { eventConstituentLexicalRule, EVENT_CONSTITUENT_PHRASE_RULE } from "./event-constituents";
import { projectHpsgSignToState } from "./projection";
import { selectClauseDurationValence } from "./duration-valence";
import { HpsgGrammar, HpsgLexicalRule, HpsgPhraseRule, HpsgSign } from "./signature";
import { combineSignFeatureStructures, signFeatureStructure, synsemFeatureStructure } from "./feature-structure";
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
  alternateEventCadenceRule,
  quantityFirstActivityTimingRule,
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
  instructionLexicalRule,
  negativeSiteEllipsisLexicalRule,
  NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE,
  proceduralActionLexicalRule,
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
import { resolveOpaquePrnNominals, sourceRangeAttachmentClass, selectInstructionValences, admitActionScheduleTokens } from "./procedural-context";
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
import {
  ACTION_SEQUENCE_MARKERS, CALENDAR_COMPLEMENT_DAY_MODIFIERS, coordinationConnectorKind,
  HARD_SEGMENT_BOUNDARY_TOKENS, NEGATIVE_ACTION_DIRECTIVE_LEADS, normalizeTokenLower
} from "./lexical-classes";
import { resolveActionRelationSurfaceByGrammarFeature } from "../relation-terminology";
import { TokenWordClass } from "../lexer/meaning";
import { LexKind } from "../lexer/token-types";
import { clinicalQuantityLexicalRule } from "./rules/clinical-quantity-rules";
import { AdviceArgumentRole, type TextRange } from "../types";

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
      const admitted = opaqueSpans?.length ? signs.filter(sign => !sign.tokens.some(token =>
        opaqueSpans.some(span => span.start < token.sourceEnd && token.sourceStart < span.end))) : signs;
      return admitted.map((sign) => {
        if (!sign.tokens.length || sign.type === "conditional-sign") return sign;
        let sourceStart = Infinity, sourceEnd = -Infinity;
        for (const token of sign.tokens) {
          sourceStart = Math.min(sourceStart, token.sourceStart);
          sourceEnd = Math.max(sourceEnd, token.sourceEnd);
        }
        const existing = sign.synsem.nonlocal?.scopeRequirements ?? [];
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
        const attachmentClass = (sign.synsem.cont.regimenAdjustment &&
          sign.synsem.head.dose?.attachmentClass === "administration" ? "administration" : undefined) ??
          sign.synsem.head.schedule?.attachmentClass ??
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
          admitActionScheduleTokens(context, sign.tokens);
          if (sign.ownedScheduleDaughterStart !== undefined && !merged.length) {
            (context.clinicalCache.ownedScheduleDaughterStarts ??= new Set()).add(sign.ownedScheduleDaughterStart);
          }
        }
        // These are plain immutable feature records. Native shallow copies
        // retain every field without per-property descriptor construction.
        const head = Object.assign({}, sign.synsem.head);
        head.route = head.route ? Object.assign({}, head.route, { attachmentClass }) : undefined;
        head.dose = selectedDoseArgumentBinding(context,
          head.dose ? Object.assign({}, head.dose, { attachmentClass }) : undefined, sourceStart, sourceEnd);
        head.schedule = head.schedule ? Object.assign({}, head.schedule, { attachmentClass }) : undefined;
        const valence = Object.assign({}, sign.synsem.valence);
        valence.site = valence.site ? Object.assign({}, valence.site, { attachmentClass,
          actionOwner: valence.site.actionOwner ??
            selectedActionValenceAt(context, sourceStart, sourceEnd)?.frame }) : undefined;
        const synsem = Object.assign({}, sign.synsem, {
          head,
          valence,
          nonlocal: Object.assign({}, sign.synsem.nonlocal, { scopeRequirements: merged })
        });
        // Lexical constructions may already contain a typed phrase. Rebind
        // its SYNSEM while retaining its daughters; rebuilding it as a bare
        // word would erase the grammatical derivation and headed constraints.
        const left = sign.fs.features.LEFT_DTR;
        const right = sign.fs.features.RIGHT_DTR;
        const fs = left?.kind === "node" && right?.kind === "node"
          ? combineSignFeatureStructures(left, right, sign.type,
            sign.construction?.headSide, synsem)!
          : signFeatureStructure(sign.type, synsem);
        return Object.assign({}, sign, { synsem, fs });
      });
    }
  };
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
  eventConstituentLexicalRule(),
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
  adviceNominalLexicalRule(),
  negativeSiteEllipsisLexicalRule(),
  instructionLexicalRule(),
  siteLexicalRule(),
  bareSiteLexicalRule(),
  fillerLexicalRule(),
  connectorLexicalRule()
];
const SCOPED_LEXICAL_RULES = LEXICAL_RULES.map(rule => withScopeRequirements(rule));
const PHRASE_RULES: HpsgPhraseRule<HpsgClauseContext>[] = [{
  id: "hpsg.phrase.unify-adjacent",
  combine: (context, left, right) =>
    combineSigns(left, right, context.deps, "hpsg.phrase.unify-adjacent")
}, EVENT_CONSTITUENT_PHRASE_RULE, NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE];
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
      combine(context, left, right) {
        const combined = rule.combine(context, left, right);
        if (combined && configuredRoutes) {
          const compound = configuredRouteCoveringSplit(configuredRoutes, left, right);
          // Preserve alternatives and source coverage without rewarding the
          // same configured constituent with duplicate lexical/join credit.
          if (compound) combined.score -= compound.score - compound.tokens.length + 1;
        }
        return combined;
      }
    })
  };
}

function buildGrammar(context: HpsgClauseContext): HpsgGrammar<HpsgClauseContext> {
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
  const opaqueSpans = resolveOpaquePrnNominals(context).frontedConditionSpans;
  selectInstructionValences(context);
  if (!hasMedicationGuardLead && !hasCalendarExclusion && !hasWeekdayComplement && !opaqueSpans?.length)
    return context.options?.routeMap ? withConfiguredRouteOwnership(BASE_GRAMMAR) : BASE_GRAMMAR;

  const lexicalRules = [CONDITION_RULE];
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
  if (!sign || sign.synsem.nonlocal?.scopeRequirements?.length ||
      hasOpenActionDose(sign.synsem) || hasOpenConstituentValence(sign)) {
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
    valence.instructionActions?.length ||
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
  if (valence.instructions?.length || valence.instructionActions?.length) count += 1;
  if (valence.patientInstruction) count += 1;
  if (sign.synsem.cont.clinicalAdjunct) count += 1;
  return count;
}

function hasOpenConstituentValence(sign: HpsgSign): boolean {
  return Boolean(sign.synsem.valence.instructionSiteEllipsis ||
    sign.synsem.cont.eventSyntax && sign.synsem.cont.eventSyntax.kind !== "phrase");
}

function hasSelectedClinicalHead(sign: HpsgSign): boolean {
  if (hasOpenActionDose(sign.synsem) || hasOpenConstituentValence(sign)) return false;
  // A selected preparation may own its quantity through a procedure head.
  // Closed conditions likewise retain their whole selected target and scope.
  return Boolean(sign.synsem.head.method || sign.synsem.head.dose ||
    sign.synsem.cont.scopeClosed || sign.synsem.cont.scopedAdministrations?.length ||
    sign.synsem.valence.instructionActions?.some(frame =>
      frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)) ||
    sign.synsem.valence.instructions?.some(instruction => instruction.frames?.some(frame =>
      frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity))));
}

function isAdministrationSeed(sign: HpsgSign): boolean {
  if (hasOpenActionDose(sign.synsem) || hasOpenConstituentValence(sign)) return false;
  const { method, dose } = sign.synsem.head;
  return Boolean(method && method.headClass !== "procedure" ||
    dose?.unit && dose.attachmentClass !== "procedure");
}

function isClosedDiscourseAdjunct(sign: HpsgSign): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const scopes = cont.scopedAdministrations;
  if (!cont.scopeClosed || !scopes?.length) return false;
  return Boolean(!nonlocal?.scopeRequirements?.length && !head.method && !head.route &&
    !head.dose && !head.schedule && !valence.site && !valence.prn && !valence.temporal &&
    !cont.condition && !cont.eventSyntax && !cont.eventSelections?.length &&
    !cont.guard && !cont.regimenAdjustment && !cont.coordinationMarker &&
    !cont.siteRelativeMarker && !cont.sitePredicate && !cont.siteRestriction &&
    // Current closed scopes retain their exact selected command carriers.
    // An independent action outside those scopes cannot borrow this license.
    (!valence.instructionActions?.length || valence.instructionActions.every(frame =>
      scopes.some(scope => scope.condition.frames.some(owner =>
        selectedActionOrigin(owner) === selectedActionOrigin(frame))))));
}

const SELECTED_SCHEDULE_DAUGHTER_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.selected-schedule-daughter",
  combine(context, owner, daughter) {
    const slots = owner.selectedScheduleDaughters;
    if (!slots?.length || owner.span.start > daughter.span.start ||
        daughter.span.end > owner.span.end) return undefined;
    const { head, valence, cont, nonlocal } = daughter.synsem;
    if (!head.schedule || head.schedule.attachmentClass !== "administration" ||
        head.method || head.route || head.dose || valence.site || valence.prn ||
        valence.instructions?.length || valence.instructionActions?.length || valence.patientInstruction ||
        valence.temporal?.doseRanges?.length ||
        valence.temporal?.durations?.some(duration => !duration.selectedScope) ||
        hasOpenConstituentValence(daughter) ||
        cont.condition || cont.clinicalAdjunct || cont.guard || cont.regimenAdjustment ||
        cont.scopeClosed || cont.scopedAdministrations?.length || cont.coordinationMarker ||
        cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction ||
        nonlocal?.scopeRequirements?.length) return undefined;
    // The producer declared the complete omitted cadence or meal daughter.
    // Neither arbitrary interval containment nor token disjointness licenses it.
    const selected = slots.some(slot => slot.role === "administration-schedule" &&
      slot.span.start === daughter.span.start && slot.span.end === daughter.span.end &&
      slot.tokenIndices.length === daughter.consumedTokenIndices.length &&
      slot.tokenIndices.every((index, offset) => index === daughter.consumedTokenIndices[offset]) &&
      slot.sourceRange.start === daughter.tokens[0].sourceStart &&
      slot.sourceRange.end === daughter.tokens[daughter.tokens.length - 1].sourceEnd);
    if (!selected) return undefined;
    const combined = combineSigns(owner, daughter, context.deps,
      "hpsg.phrase.selected-schedule-daughter");
    if (!combined) return undefined;
    // combineSigns allocated these arrays; sort only the new mother, keeping
    // every selected daughter and caller-owned token array unchanged.
    combined.tokens.sort((left, right) => left.index - right.index);
    combined.consumedTokenIndices.sort((left, right) => left - right);
    return combined;
  }
};

const PARTIAL_CLAUSE_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.partial-clause",
  combine(context, left, right) {
    // This discourse construction joins selected, scope-complete fragments in
    // source order. A token-disjoint but interleaved envelope is not a daughter.
    if (left.span.end > right.span.start || left.synsem.nonlocal?.scopeRequirements?.length ||
        right.synsem.nonlocal?.scopeRequirements?.length ||
        hasOpenConstituentValence(left) || hasOpenConstituentValence(right)) return undefined;
    // A complete conditional instruction owns its target inside the closed
    // scope. Discourse adjunction retains that target without supplying a new
    // condition, amount or timing to the independent administration head.
    if (isClosedDiscourseAdjunct(left) || isClosedDiscourseAdjunct(right)) {
      return combineSigns(left, right, context.deps, "hpsg.phrase.closed-instruction-discourse");
    }
    for (let index = left.span.end; index < right.span.start; index++) {
      const token = context.tokens[index];
      if (!token) return undefined;
      const lower = normalizeTokenLower(token);
      const classes = token.annotations?.wordClasses;
      // A registered governor needs its own selected complement. It cannot be
      // silently treated as the opaque medication-name material permitted here.
      if (token.kind === LexKind.Separator || token.kind === LexKind.Punctuation ||
          HARD_SEGMENT_BOUNDARY_TOKENS.has(lower) ||
          resolveActionRelationSurfaceByGrammarFeature(lower, "detectInActionGap") ||
          resolveActionRelationSurfaceByGrammarFeature(lower, "durationLead") ||
          coordinationConnectorKind(lower) !== "unknown" || ACTION_SEQUENCE_MARKERS.has(lower) ||
          NEGATIVE_ACTION_DIRECTIVE_LEADS.has(lower) ||
          classes && (classes.indexOf(TokenWordClass.AdministrationVerb) >= 0 ||
            classes.indexOf(TokenWordClass.ApplicationVerb) >= 0 ||
            classes.indexOf(TokenWordClass.WorkflowInstruction) >= 0)) return undefined;
    }
    // Unknown source remains unconsumed. The existing typed construction and
    // feature-structure unifier alone determine semantic compatibility.
    return combineSigns(left, right, context.deps, "hpsg.phrase.partial-clause");
  }
};

function buildCompatibleSemanticCover(
  context: HpsgClauseContext,
  signs: HpsgSign[],
  best: HpsgSign
): HpsgSign {
  // Each selected mother is immutable. Reuse its membership while testing
  // daughters, then replace the cache when composition selects a new mother.
  let overlapOwner: HpsgSign | undefined;
  let overlapTokens: Set<number> | undefined;
  const ownedTokens = (owner: HpsgSign): Set<number> => {
    if (overlapOwner !== owner || !overlapTokens) {
      overlapOwner = owner;
      overlapTokens = new Set(owner.consumedTokenIndices);
    }
    return overlapTokens;
  };
  const signsOverlapTokens = (left: HpsgSign, right: HpsgSign): boolean => {
    const membership = ownedTokens(left);
    for (const index of right.consumedTokenIndices) {
      if (membership.has(index)) return true;
    }
    return false;
  };

  // Partial recovery cannot replace a complete, closed chart selection with
  // overlapping fragments of that same authored constituent.
  if (!best.synsem.nonlocal?.scopeRequirements?.length &&
      !hasOpenActionDose(best.synsem) && !hasOpenConstituentValence(best)) {
    let availableCount = 0;
    for (let index = 0; index < context.limit; index++)
      if (!context.state.consumed.has(context.tokens[index].index)) availableCount++;
    if (best.consumedTokenIndices.length === availableCount) {
      const membership = ownedTokens(best);
      let complete = true;
      for (let index = 0; index < context.limit; index++) {
        const token = context.tokens[index];
        if (!context.state.consumed.has(token.index) && !membership.has(token.index)) {
          complete = false; break;
        }
      }
      if (complete) return best;
    }
  }

  const candidates = signs
    .filter((sign) => sign !== best && !sign.synsem.nonlocal?.scopeRequirements?.length &&
      !hasOpenConstituentValence(sign) &&
      (hasOpenActionDose(sign.synsem) || hasUsefulAnalysis(sign) || hasClinicalAdjunctAnalysis(sign)))
    .sort((left, right) => {
      const semanticDelta = semanticFeatureCount(right) - semanticFeatureCount(left);
      if (semanticDelta) return semanticDelta;
      const coverageDelta = right.consumedTokenIndices.length - left.consumedTokenIndices.length;
      if (coverageDelta) return coverageDelta;
      return right.score - left.score;
    });

  const dischargeSelectedAmount = (owner: HpsgSign): HpsgSign => {
    if (owner.synsem.head.dose || !owner.synsem.valence.instructionActions?.length) return owner;
    for (const daughter of candidates) {
      const dose = daughter.synsem.head.dose, binding = dose?.actionBinding;
      if (!binding || !hasOpenActionDose(daughter.synsem) ||
          !doseBindingAcceptsMethod(dose, owner.synsem.head.method)) continue;
      const governor = selectedActionOrigin(binding.administration ?? binding.frame);
      if (!owner.synsem.valence.instructionActions?.some(frame =>
          selectedActionOrigin(frame) === governor)) continue;
      const amount = binding.argument.span;
      if (!amount || daughter.tokens[0].sourceStart !== amount.start ||
          daughter.tokens[daughter.tokens.length - 1].sourceEnd !== amount.end ||
          signsOverlapTokens(owner, daughter)) continue;
      const left = owner.span.start < daughter.span.start ? owner : daughter;
      const right = left === owner ? daughter : owner;
      // The selected head's exact Amount dependency closes before unrelated
      // schedule extension. Ordinary gap/source-order constraints still apply.
      const combined = PARTIAL_CLAUSE_RULE.combine(context, left, right);
      if (combined && !hasOpenActionDose(combined.synsem) && !hasOpenConstituentValence(combined)) return combined;
    }
    return owner;
  };

  // A longer headless fragment does not displace a selected administration
  // merely through token count. Action-only and time-only clauses retain best.
  let cover = hasSelectedClinicalHead(best) ? best : candidates.find(isAdministrationSeed) ?? best;
  const daughters = cover === best ? candidates : [best, ...candidates];
  cover = dischargeSelectedAmount(cover);
  for (const candidate of daughters) {
    if (candidate === cover || signsOverlapTokens(cover, candidate)) continue;
    const left = cover.span.start < candidate.span.start ? cover : candidate;
    const right = left === cover ? candidate : cover;
    let combined: HpsgSign | undefined;
    if (left.span.end > right.span.start) {
      const owner = left.span.end >= right.span.end ? left : right;
      const daughter = owner === left ? right : left;
      combined = SELECTED_SCHEDULE_DAUGHTER_RULE.combine(context, owner, daughter);
    } else {
      combined = PARTIAL_CLAUSE_RULE.combine(context, left, right);
    }
    // An open Amount can be a daughter only when this composition retains
    // its actual selected governor. It never becomes a seed or final cover.
    if (combined && !hasOpenActionDose(combined.synsem) && !hasOpenConstituentValence(combined))
      cover = dischargeSelectedAmount(combined);
  }
  return cover;
}

export function parseHpsgClause(context: HpsgClauseContext): HpsgSign | undefined {
  const result = parseHpsgChart(context, buildGrammar(context), {
    limit: context.limit
  });
  const best = result.best;
  // A long clinical adjunct can be the largest chart constituent while an
  // opaque connector separates its administration head. Complete the same
  // semantic cover before deciding whether a usable medication was found.
  const selected = best && !best.synsem.nonlocal?.scopeRequirements?.length &&
    (hasUsefulAnalysis(best) || hasClinicalAdjunctAnalysis(best))
    ? selectClauseDurationValence(buildCompatibleSemanticCover(context, result.signs, best)) : undefined;
  const defaults = selectHpsgClauseDefaults(selected, context.options);
  if (!defaults) return undefined;
  const synsem = closeInstructionRowValence(closeInstructionEventValence(closeInstructionEligibilityValence(defaults.synsem)));
  const cover = synsem === defaults.synsem ? defaults : { ...defaults, synsem, fs: {
    ...defaults.fs, features: { ...defaults.fs.features, SYNSEM: synsemFeatureStructure(synsem) }
  } };
  if (!hasUsefulAnalysis(cover)) return undefined;
  if (context.project) {
    projectHpsgSignToState(cover, context.state, context.tokens, context.deps);
  }
  return cover;
}
