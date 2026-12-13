import { orderedRightOperands } from "./selected-operands";
import { compileDaughterPlan, DaughterRelationIndex } from "./daughter-relation";
import { uniqueIndependentMaximum } from "./chart";
import { requiresExtensionType } from "./type-system";
import type { HpsgUtterance } from "./utterance-model";
import { amountDaughterRelation } from "./amount-relation";
import { eventPositionRelation, scheduleDaughterRelation } from "./schedule-relation";
import { signedLocalIndicationAlternative } from "../instruction-action-parser";
import { isDirectElapsedRepeat, isElapsedRepeatReference } from "../instruction-concept-terminology";
import { dependentRepeatLimit, isCadenceArgument } from "./cadence-argument";
import { equalSynsemMeaning, nativeDaughterPorts, NativePortIndex, rankedInterfaceWitnesses, sourceDaughterPorts } from "./native-relation-admission";
import { closedOwnerIncidence, earlierSequenceLink, sharesDisjointScope, signedBranchScopeFrontier, signedDependencyPrefixDomain, signedPrefixSpanFrontier, soleSequenceLink } from "./signed-dependency-domain";
import { selectedUtteranceClauseSigns, type HpsgUtteranceMember } from "./utterance-model";
import { measuredPhaseDomains } from "./measured-phase-sequence";
import { clinicalMemberInputs, clinicalDaughterDomains, coordinatedDaughterDomains, measuredConsequent, selectedSiteDaughter } from "./clinical-daughter-domains";
import { signedMemberFactors, conjunctEvent, type ActivityPair, type SignedArgumentSpan } from "./signed-member-factors";
import { joinIndependentOperands, joinLinkedOperands } from "./closed-native-product";
import { incidentActivity, measuredSupport, selectedActivity, sole, preparedProcedureProduct, procedureSequenceDomains, scheduledProcedureRoot } from "./procedure-sequence-domains";
import { guardedDirectiveDomains, postposedConditionDomains } from "./guarded-directive-domains";
import { completeSelectedActivityCover, directiveDomains, measuredProcedurePair, selectedDirectiveDomains, selectedSiteRepeat } from "./directive-domains";
import { displacedTime, calendarPositions, calendarPositionAt, positionTimeAt, calendarPositionDomains, calendarPositionRoot, composeCalendarPositions } from "./calendar-position-domains";
import { conditionalDirectives } from "./conditional-directives";
import type { FhirDayOfWeek, PrnReasonLookupRequest } from "../types";
import { ScheduleConstituents } from "./schedule-constituents";
import { admittedSelectedProcedure, recordSelectedProcedure, selectedLocalSite, hasProcedureSpan, procedureRun, deferProcedurePair, resolveProcedurePairs } from "./procedure-spans";
import { equalStructuredValues } from "../stable-structure";
import { hasAdviceArgumentFacts } from "../advice";
import { acceptsElidedRepeatDose, getMedicationInstructionAction } from "../instruction-action-terminology";
import { definitionCanRepresentPrimaryAdministration } from "../instruction-action-parser";
import { implicitCoordinationDelimiter, independentlyGuardedConjunct, selectedActivityCondition } from "./action-scope";
import { hardConditionDelimiter } from "./condition-source";
import { crossesPendingCalendar, hasDirectiveGovernor, hasOpenInstructionDirective, hasWithoutComplement } from "./action-directives";
import { adviceNominalLexicalRule } from "./rules/advice-nominal-rules";
import { hasOpenInstructionRelation, measuredSequenceRelation } from "./instruction-relations";
import { occurrenceCountLabels } from "../locale-realization";
import { OCCURRENCE_COUNT_WORDS } from "./lexical-classes";
import { FREQUENCY_TIMES_WORDS } from "./timing-lexicon";
import { publishSelectedActionOccurrences, refineSelectedAction, selectedCalendarArgument as boundTimeArgument } from "./action-binding";
import { independentApplicationChoice, registerIntrinsicActionDirective, directProcedureIndication, procedureIndicationAfter, ownsProcedureIndication, selectedApplicationNeed, selectedActionEventsCompatible, doseBindingAcceptsMethod, hasOpenActionDose, intrinsicActionDirective, selectedActionOccurrences, selectedActionOrigin, selectedActionPredecessor, selectedActionOwnsMethod, unannotatedCoordinatedArgument } from "./action-binding";
import { selectedDoseArgumentBinding } from "./rules/core-rules";
import { selectHpsgClauseDefaults } from "./defaults";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { inferMedicationLocale } from "../locale-detection";
import { completesProceduralIndication, parseHpsgChart, requestsLexicalBinding, type HpsgLexicalClosure } from "./chart";
import { canPlanNativeUnification } from "./native-unification-context";
import { directiveDaughterRelation } from "./directive-relation";
import { codingEquivalent, frameActionDefinition } from "../instruction-graph-ownership";
import { admittedActivity, isCalendarGovernor, openEventDisplacement, needsLeftEventGovernor, eventConstituentLexicalRule, EVENT_CONSTITUENT_PHRASE_RULE, lexicalSubstanceClosure } from "./event-constituents";
import { projectHpsgSignToState } from "./projection";
import { selectClauseDurationValence } from "./duration-valence";
import { eventTimingExpressionAt } from "../event-timing-expression";
import { doseAllocationForTargets } from "../body-site-target";
import { HpsgGrammar, lexicalSign, HpsgLexicalRule, HpsgNativePhraseRule, HpsgDaughterJoin, HpsgDaughterRelation, HpsgSign, HpsgSynsem, HpsgInstructionManner, HpsgTemporalValence } from "./signature";
import { combineSignFeatureStructures, signFeatureStructure, synsemFeatureStructure } from "./feature-structure";
import { adjacentEvidence, qualifiesDaypartEvent, procedureOwnsScopedHead, combineSigns, detachedProcedureActivity, incompatibleProcedureSites, generalConstructionDaughter, selectedDirectiveClosure, fixedCoordinationSource, measuredIndicationRelation } from "./unification";
import { selectHpsgConstruction, constructionDaughterJoin, generalEventOperandClosed } from "./constructions";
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
  eventTimingPhraseRule,
  maximumDosePerPeriodRule,
  maximumBoundHeadRule,
  multiplicativeDoseFrequencyRule,
  separatedIntervalRule,
  singleOccurrencePhraseRule,
  timeOfDayRule,
  durationNominalAt,
  markedCountNominalAt,
  timingLexicalRule
} from "./rules/timing-rules";
import { coordinatedIndication, prnLexicalRule, purposeBeforeAmount, symptomAdjustmentLexicalRule, symptomOnsetPrnRule } from "./rules/prn-rules";
import {
  completeIndicatedCadence,
  instructionLexicalRule,
  negativeSiteEllipsisLexicalRule,
  NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE, PROCEDURE_DURATION_RULE,
  proceduralActionLexicalRule
} from "./rules/instruction-rules";
import {
  calendarExclusionLexicalRule,
  weekdayComplementReferenceLexicalRule,
  containsCalendarExclusionSourceCue,
  conditionLexicalRule, crossesGuardedAction,
  selectedWithholdingDaughter, completeWithholdingCalendar
} from "./rules/condition-rules";
import { actionValencesEndingAtHead, prepareInstructionCandidates } from "./procedural-context";
import { bareSiteLexicalRule, siteLexicalRule } from "./rules/site-rules";
import {
  connectorLexicalRule,
  configuredRouteCoveringSplit,
  directiveMarkerLexicalRule,
  phaseAdjustmentLexicalRule,
  doseLexicalRule,
  mealPatternLexicalRule,
  perTargetCountDoseRule,
  fillerLexicalRule, determinedMedicationFiller,
  methodLexicalRule,
  productLexicalRule,
  routeLexicalRule
} from "./rules/core-rules";
import { HpsgClauseContext, type ArgumentExtent, type ActivityNomination, type PendingActivity, tokensAvailable } from "./rule-context";
import {
  PAIRED_DOSE_SCOPE_MARKERS, lexicalPartsSpan, ACTION_SEQUENCE_MARKERS, CALENDAR_COMPLEMENT_DAY_MODIFIERS, coordinationConnectorKind,
  HARD_SEGMENT_BOUNDARY_TOKENS, NEGATIVE_ACTION_DIRECTIVE_LEADS, isPerDoseMarker, normalizeTokenLower
} from "./lexical-classes";
import { relationHasSemanticClass, resolveActionRelationSurface, resolveActionRelationSurfaceByGrammarFeature } from "../relation-terminology";
import { TokenWordClass } from "../lexer/meaning";
import { LexKind } from "../lexer/token-types";
import { clinicalQuantityLexicalRule } from "./rules/clinical-quantity-rules";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit, type TextRange } from "../types";
import { measuredActionNominalRule, MEASURED_PRODUCT_SITE_RULE } from "./rules/action-nominal-rules";
import {
  terminalDelimiter, compoundRecipientOrigin, selectedRecipientFollower,
  sharedRecipientPosition, coordinatedPreparation, parallelMeasuredChoice, recipientScope, recipientScopeGoal, ownsProcedureWeekdays, positionAgreement, linkedMeasuredTime, parallelGuardOwnership, ownsSafetyCondition, guardedMemberDomains, admittedMeasuredMembers, guardedCourseRoot, scalarCourseRoot, scalarEventAt, crossesProcedureIndication, markedAdjunctRule, completeIndication, sameProcedureSite, untimedProcedureStep, selectUtteranceDefaults, utterancePhraseRule
} from "./utterance";

/** A registered, negative, governed or longer object cannot be a split
 * reading of a distribution marker. Independent temporal adjuncts follow it. */
function splitDistributionAction(context: HpsgClauseContext, action: AdviceFrame, marker: HpsgSign): boolean {
  if (action.span.start !== marker.tokens[0].sourceStart || action.force !== AdviceForce.Sequence ||
      action.polarity === AdvicePolarity.Negate || action.modality) return false;
  const end = marker.tokens[marker.tokens.length - 1].sourceEnd;
  let nominal = false;
  for (const arg of action.args) {
    if (arg.role === AdviceArgumentRole.Time && arg.span && arg.span.start >= end) continue;
    if (nominal || arg.role !== AdviceArgumentRole.Object || !arg.span ||
        arg.span.start !== marker.tokens[1]?.sourceStart || hasAdviceArgumentFacts(arg)) return false;
    if (arg.span.end !== end) {
      // A complete temporal nominal may have been swallowed by the opaque
      // object. Require the lexical daughter to account for the whole tail.
      const next = marker.span.end;
      if (arg.span.end < end || next >= context.limit) return false;
      const event = eventTimingExpressionAt(context.tokens, next);
      const tail = event ? next + event.length : durationNominalAt(context.tokens, next, context.limit)?.span.end;
      if (!tail || context.tokens[tail - 1]?.sourceEnd !== arg.span.end) return false;
    }
    nominal = true;
  }
  return nominal || !action.args.length && action.span.end === marker.tokens[0].sourceEnd;
}

/** A lexical distribution suffix closes a paired Site and its adjacent
 * discrete Amount. Keep every constituent as a daughter, including the
 * source marker. A separate directive is never converted into a modifier. */
function pairedDoseNominals(
  context: HpsgClauseContext, start: number, signs: HpsgSign[]
): HpsgSign[] {
  let result: HpsgSign[] | undefined;
  for (const sign of signs) {
    const site = sign.synsem.valence.site;
    if (site?.range && site.administrationTargetCount && site.attachmentClass !== "procedure" &&
        PAIRED_DOSE_SCOPE_MARKERS.some(marker => marker.targetCount === site.administrationTargetCount &&
          sign.tokens[sign.tokens.length - 1].lower.endsWith(marker.siteSuffix))) {
      const sites = context.clinicalCache.distributionSites ??= new Map();
      const previous = sites.get(sign.span.end);
      if (previous) previous.push(sign);
      else sites.set(sign.span.end, [sign]);
    }
    const amount = sign.synsem.head.dose;
    if (!amount || !amount.unit || amount.attachmentClass === "procedure" || amount.actionBinding?.preparation ||
        sign.span.start !== start || sign.span.end >= context.limit) continue;
    const sites = context.clinicalCache.distributionSites?.get(start);
    if (!sites) continue;
    for (const marker of PAIRED_DOSE_SCOPE_MARKERS) {
      const span = lexicalPartsSpan(context.tokens, sign.span.end, marker.parts);
      if (!span) continue;
      const tokens = tokensAvailable(context, sign.span.end, span);
      if (!tokens) continue;
      const modifier = lexicalSign({ type: "connector-sign", tokens, rule: "hpsg.lex.dose.paired-scope",
        synsem: { head: { dose: { allocation: "per-target" } }, valence: {}, cont: {} } });
      // Only the registered stock homograph can be split. A caller may
      // replace even that same lemma or supply a bare imperative. Compare
      // the actual selected definitions without invoking a provider again.
      const homograph = getMedicationInstructionAction(marker.homograph);
      if (!homograph) continue;
      let independent = false;
      for (const candidate of prepareInstructionCandidates(context).actions) {
        if (candidate.frame.span.start !== tokens[0].sourceStart) continue;
        if (candidate.definition !== homograph || !splitDistributionAction(context, candidate.frame, modifier)) {
          independent = true;
          break;
        }
      }
      if (independent) continue;
      for (const target of sites) {
        const count = target.synsem.valence.site!.administrationTargetCount;
        if (count !== marker.targetCount || !target.tokens[target.tokens.length - 1].lower.endsWith(marker.siteSuffix) ||
            doseAllocationForTargets(amount.unit, count, amount.allocation) !== "per-target") continue;
        const nominal = combineSigns(target, sign, context.deps, "hpsg.cx.dose.distributive-site");
        if (!nominal) continue;
        const qualified = combineSigns(nominal, modifier, context.deps, "hpsg.cx.dose.paired-distribution");
        if (qualified) {
          (result ??= signs.slice()).push(qualified);
          (context.clinicalCache.distributionMarkers ??= new Map()).set(modifier.span.start, modifier);
        }
      }
    }
  }
  return result ?? signs;
}

function withLexicalArguments(
  rule: HpsgLexicalRule<HpsgClauseContext>
): HpsgLexicalRule<HpsgClauseContext> {
  const siteRule = rule === SITE_RULE || rule === BARE_SITE_RULE;
  const doseRule = rule === DOSE_RULE || rule === TARGET_COUNT_RULE;
  return {
    id: rule.id,
    type: rule.type,
    match(context, start) {
      let signs = rule.match(context, start);
      if (!signs.length) return signs;
      const marker = context.clinicalCache.distributionMarkers?.get(start);
      if (marker) {
        // A licensed modifier and the opaque imperative splitting its head
        // cannot occupy the same tokens. Independent wider lexical readings
        // remain available, including a registered action with new arguments.
        signs = signs.filter(sign => {
          if (sign.span.start !== marker.span.start) return true;
          const actions = sign.synsem.valence.instructionActions;
          if (actions?.length) return actions.length !== 1 || !splitDistributionAction(context, actions[0], marker);
          return sign.span.end > marker.span.end || !sign.synsem.head.method &&
            !sign.synsem.valence.instructions?.some(row => !row.frames?.length && !row.coding?.code);
        });
        if (!signs.length) return signs;
      }
      const amountReadings: HpsgSign[] = [];
      let independentAmounts: HpsgSign[] | undefined;
      for (const sign of signs) {
        const dose = sign.synsem.head.dose;
        if (sign.type !== "dose-sign" || !dose || dose.actionBinding || !sign.tokens.length) continue;
        const first = sign.tokens[0].sourceStart, last = sign.tokens[sign.tokens.length - 1].sourceEnd;
        const binding = selectedDoseArgumentBinding(context, dose, first, last, sign.span.start)?.actionBinding;
        const head = binding && intrinsicActionDirective(binding.frame)?.head;
        if (!binding || !head) continue;
        // A compound head and its shorter reading can end at the same
        // boundary. Each must actually select this exact Amount argument.
        // Bare alternatives still require the complete same lexical head.
        let bareHead = false;
        for (const action of actionValencesEndingAtHead(context, head.end)) {
          if (action.frame === binding.frame) continue;
          const candidate = intrinsicActionDirective(action.frame)?.head;
          if (!candidate || candidate.end !== head.end) continue;
          if (candidate.start === head.start && !action.frame.args.length && action.frame.span.end === candidate.end &&
              action.frame.predicate.lemma === binding.frame.predicate.lemma &&
              definitionCanRepresentPrimaryAdministration(action.definition)) bareHead = true;
          const selected = selectedDoseArgumentBinding(context, dose, first, last, sign.span.start, action);
          if (!selected?.actionBinding || selected.actionBinding.frame !== action.frame) continue;
          const synsem = { ...sign.synsem, head: { ...sign.synsem.head, dose: selected } };
          amountReadings.push({ ...sign, synsem, fs: signFeatureStructure(sign.type, synsem) });
        }
        // A bare medication head can also have a longer lexical reading whose
        // opaque Object overlaps its Amount. Preserve the original quantified
        // daughter as well as both bound readings. Only the selected mother
        // can decide whether that head actually governs the quantity.
        if (dose.unit && !binding.preparation && binding.argument.role === AdviceArgumentRole.Amount &&
            (bareHead && binding.frame.args.some(argument => argument.role === AdviceArgumentRole.Object &&
              argument.span && argument.span.start < first && argument.span.end === last &&
              !hasAdviceArgumentFacts(argument)) || !binding.frame.polarity &&
              !binding.frame.modality && purposeBeforeAmount(context, sign.span.start, head)))
          (independentAmounts ??= []).push(sign);
      }
      const bound = (amountReadings.length ? signs.concat(amountReadings) : signs).map((sign) => {
        if (!sign.tokens.length || sign.type === "conditional-sign") return sign;
        const original = sign.synsem;
        // Only these existing lexical daughters can acquire a selected binding.
        // Every other immutable sign already has its complete feature graph.
        if (!original.head.dose && !original.valence.instructionActions?.length &&
            !original.valence.instructionWithholding?.length) return sign;
        let sourceStart = Infinity, sourceEnd = -Infinity;
        for (const token of sign.tokens) {
          sourceStart = Math.min(sourceStart, token.sourceStart);
          sourceEnd = Math.max(sourceEnd, token.sourceEnd);
        }
        // These are plain immutable feature records. Native shallow copies
        // retain every field without per-property descriptor construction.
        let head = original.head;
        const dose = selectedDoseArgumentBinding(context, head.dose, sourceStart, sourceEnd, sign.span.start);
        if (dose !== head.dose) {
          head = Object.assign({}, head);
          head.dose = dose;
        }
        let valence = original.valence;
        if (valence.instructionActions?.length && !valence.instructionWithholding?.length) {
          const candidates = valence.instructionActions.map(frame => selectedWithholdingDaughter(context, frame, Boolean(head.method)))
            .filter((value): value is NonNullable<typeof value> => Boolean(value));
          if (candidates.length) {
            valence = Object.assign({}, valence);
            valence.instructionWithholding = candidates;
          }
        }
        // Every lexical carrier of this same selected action exposes its complete
        // weekday Time as an actual schedule daughter. A full advice row cannot
        // hide that complement merely by carrying the identical frame.
        if (valence.instructionWithholding?.length && !sign.fs.features.LEFT_DTR) {
          const omitted = new Set<number>();
          const slots = [...sign.selectedScheduleDaughters ?? []];
          for (const member of valence.instructionWithholding) for (const argument of member.frame.args) {
            if (argument.role !== AdviceArgumentRole.Time || !argument.span) continue;
            const temporal = sign.tokens.filter(token =>
              argument.span!.start <= token.sourceStart && token.sourceEnd <= argument.span!.end);
            if (!completeWithholdingCalendar(context, temporal, argument.relation)) continue;
            const first = sign.tokens.indexOf(temporal[0]);
            const marker = sign.tokens[first - 1];
            if (marker && argument.relation && argument.relation !== AdviceRelation.Until &&
                resolveActionRelationSurface(normalizeTokenLower(marker)) === argument.relation)
              temporal.unshift(marker);
            for (const token of temporal) omitted.add(token.index);
            slots.push({ role: "administration-schedule",
              span: { start: temporal[0].index, end: temporal[temporal.length - 1].index + 1 },
              sourceRange: { start: temporal[0].sourceStart, end: temporal[temporal.length - 1].sourceEnd },
              tokenIndices: temporal.map(token => token.index) });
          }
          if (omitted.size) sign = { ...sign, tokens: sign.tokens.filter(token => !omitted.has(token.index)),
            consumedTokenIndices: sign.consumedTokenIndices.filter(index => !omitted.has(index)),
            selectedScheduleDaughters: slots,
            evidence: sign.evidence.map(value => ({ ...value,
              tokenIndices: value.tokenIndices.filter(index => !omitted.has(index)) })) };
        }
        // Resolve coverage only after temporal daughters have been detached.
        // The extraction above reads the withholding frame, not this flag.
        const withholding = valence.instructionWithholding;
        if (withholding?.some(value => value.targetSource)) {
          if (valence === original.valence) valence = Object.assign({}, valence);
          valence.instructionWithholding = withholding.map(value => value.targetSource
            ? { ...value, targetComplete: value.targetSource.every(range => sign.tokens.some(token =>
                token.sourceStart === range.start && token.sourceEnd === range.end)) ? true as const : undefined }
            : value);
        }
        const base = head === original.head && valence === original.valence
          ? original : Object.assign({}, original, { head, valence });
        const synsem = sign.selectedScheduleDaughters?.length ? selectedHeldCount(context, sign, base) : base;
        if (synsem === original) return sign;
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
      const readings = independentAmounts ? bound.concat(independentAmounts) : bound;
      return siteRule || doseRule && context.clinicalCache.distributionSites?.has(start)
        ? pairedDoseNominals(context, start, readings) : readings;
    }
  };
}

/** The weekday is the missing daughter. An intervening occurrence
 * noun belongs to the same withholding Action as its Duration. */
function selectedHeldCount(context: HpsgClauseContext, sign: HpsgSign, s: HpsgSynsem): HpsgSynsem {
  const actions = s.valence.instructionActions, members = s.valence.instructionWithholding;
  const slots = sign.selectedScheduleDaughters;
  if (sign.type !== "instruction-sign" || slots?.length !== 1 || actions?.length !== 1 ||
      members?.length !== 1 || !members[0].target.dose || members[0].requiresNegation ||
      members[0].adviceOnly || members[0].calendarAdviceOnly || sign.warnings?.length) return s;
  const frame = actions[0], at = slots[0].span.end;
  if (at >= sign.span.end || selectedActionOrigin(frame) !== selectedActionOrigin(members[0].frame)) return s;
  const count = markedCountNominalAt(context, at);
  if (!count?.headed || !count.value || count.end >= sign.span.end) return s;
  const span = { start: context.tokens[at].sourceStart, end: context.tokens[count.end - 1].sourceEnd };
  const duration = frame.args.find(a => a.role === AdviceArgumentRole.Duration &&
    a.relation === AdviceRelation.Within && a.span?.start === context.tokens[count.end].sourceStart &&
    a.span.end === frame.span.end);
  if (!duration || frame.args.some(a => a.span && a.span.start < span.end && span.start < a.span.end)) return s;
  const noun = normalizeTokenLower(context.tokens[count.end - 1]);
  const kind = count.additional ? "additional" :
    OCCURRENCE_COUNT_WORDS.has(noun) && !FREQUENCY_TIMES_WORDS.has(noun) ? "bounded" : undefined;
  const i18n = occurrenceCountLabels(count.value, kind);
  const time = boundTimeArgument(context.deps, frame, {
    role: AdviceArgumentRole.Time, span, text: context.state.input.slice(span.start, span.end),
    authoredPhrase: true, quantity: { value: count.value }, i18n, normalized: i18n.en
  });
  const selected = refineSelectedAction(context.deps, frame, { args: [...frame.args, time] });
  return publishSelectedActionOccurrences(s, s.head.method, [selected]);
}

// Rule definitions contain no clause state. Each invocation receives its own
// context, so ordinary chart probes can share their immutable grammar inventory.
const SITE_RULE = siteLexicalRule();
const BARE_SITE_RULE = bareSiteLexicalRule();
const DOSE_RULE = doseLexicalRule();
const TARGET_COUNT_RULE = perTargetCountDoseRule();
const CONDITION_RULE = conditionLexicalRule();
const CALENDAR_EXCLUSION_RULE = calendarExclusionLexicalRule();
const WEEKDAY_COMPLEMENT_RULE = weekdayComplementReferenceLexicalRule();
const BOUND_WEEKDAY_COMPLEMENT_RULE = withLexicalArguments(WEEKDAY_COMPLEMENT_RULE);
const PROCEDURAL_RULE = proceduralActionLexicalRule();
const ROUTE_RULE = routeLexicalRule();
const MEAL_PATTERN_RULE = mealPatternLexicalRule();
const LEXICAL_RULES = [
  directiveMarkerLexicalRule(),
  phaseAdjustmentLexicalRule(),
  methodLexicalRule(),
  ROUTE_RULE,
  productLexicalRule(),
  clinicalQuantityLexicalRule(),
  maximumDosePerPeriodRule(),
  maximumBoundHeadRule(),
  multiplicativeDoseFrequencyRule(),
  TARGET_COUNT_RULE,
  DOSE_RULE,
  measuredActionNominalRule(),
  cycleScheduleRule(),
  calendarDateListRule(),
  openEndedScheduleRule(),
  compactIntervalRule(),
  separatedIntervalRule(),
  cadenceFirstImplicitSingleDoseRule(),
  cadenceFirstFrequencyRule(),
  singleOccurrencePhraseRule(),
  countFrequencyRule(completeIndicatedCadence),
  alternateEventCadenceRule(),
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
  adviceNominalLexicalRule(),
  negativeSiteEllipsisLexicalRule(),
  instructionLexicalRule(),
  SITE_RULE,
  BARE_SITE_RULE,
  fillerLexicalRule(),
  connectorLexicalRule()
];
const BOUND_LEXICAL_RULES = LEXICAL_RULES.map(rule => withLexicalArguments(rule));

const nativeLexicalFamilies = new WeakMap<HpsgGrammar<HpsgClauseContext>["lexicalRules"],
  HpsgGrammar<HpsgClauseContext>["lexicalRules"]>();
function markNativeLexicalFamily(lexicalRules: HpsgGrammar<HpsgClauseContext>["lexicalRules"]) {
  if (!nativeLexicalFamilies.has(lexicalRules)) nativeLexicalFamilies.set(lexicalRules, lexicalRules.slice());
}

interface ClauseGrammar extends HpsgGrammar<HpsgClauseContext> {
  phraseRules: HpsgNativePhraseRule<HpsgClauseContext>[];
}

function buildGrammar(context: HpsgClauseContext): ClauseGrammar {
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
  const candidates = prepareInstructionCandidates(context);
  // Event daughters belong to this clause and its resolved vocabulary.
  if (canPlanNativeUnification(context.deps))
    context.clinicalCache.eventDaughters = { words: [] };
  const base = candidates.governedElapsedNominals ? ELAPSED_GRAMMAR :
    candidates.hasDurationNominal ? DURATION_GRAMMAR : BASE_GRAMMAR;
  if (!hasMedicationGuardLead && !hasCalendarExclusion && !hasWeekdayComplement &&
      !context.options?.enableMealDashSyntax) {
    markNativeLexicalFamily(base.lexicalRules);
    return base;
  }

  const mealPattern = context.options?.enableMealDashSyntax;
  const lexicalRules = [hasMedicationGuardLead || mealPattern
    ? conditionLexicalRule(hasMedicationGuardLead, mealPattern ? MEAL_PATTERN_RULE : undefined)
    : CONDITION_RULE];
  if (hasCalendarExclusion) lexicalRules.push(CALENDAR_EXCLUSION_RULE);
  if (hasWeekdayComplement) lexicalRules.push(BOUND_WEEKDAY_COMPLEMENT_RULE);
  for (let index = 0; index < LEXICAL_RULES.length; index++) {
    const rule = LEXICAL_RULES[index];
    lexicalRules.push(BOUND_LEXICAL_RULES[index]);
  }
  markNativeLexicalFamily(lexicalRules);
  return { lexicalRules, phraseRules: base.phraseRules };
}

function hasUsefulAnalysis(sign: HpsgSign | undefined): sign is HpsgSign {
  if (!sign || sign.synsem.nonlocal?.scopeRequirements?.length ||
      hasOpenActionDose(sign.synsem) || hasOpenConstituentValence(sign)) {
    return false;
  }
  const { head, valence } = sign.synsem;
  return Boolean(
    sign.synsem.cont.utterance ||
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


function hasOpenConstituentValence(sign: HpsgSign): boolean {
  return Boolean(sign.synsem.cont.coordinationMarker || sign.synsem.cont.utterance?.pending) || hasOpenInstructionDirective(sign.synsem) || hasOpenInstructionRelation(sign.synsem) || Boolean(sign.synsem.valence.instructionCondition) || Boolean(sign.synsem.valence.opaqueInstruction || sign.synsem.valence.maximumBound || sign.synsem.valence.instructionSiteEllipsis || sign.synsem.valence.site?.lateralComplementRequired ||
    sign.synsem.cont.eventSyntax && sign.synsem.cont.eventSyntax.kind !== "phrase");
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

function tokenSpanForSource(
  context: HpsgClauseContext, source: TextRange
): { start: number; end: number } | undefined {
  let low = 0, high = context.limit;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (context.tokens[middle].sourceStart < source.start) low = middle + 1;
    else high = middle;
  }
  const start = low;
  if (context.tokens[start]?.sourceStart !== source.start) return undefined;
  high = context.limit;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (context.tokens[middle].sourceEnd < source.end) low = middle + 1;
    else high = middle;
  }
  return context.tokens[low]?.sourceEnd === source.end ? { start, end: low + 1 } : undefined;
}

/** A selected Amount must own the exact interval of its argument.
 * The method can govern it through either its direct or transfer head. */
function selectedAmountGovernor(sign: HpsgSign) {
  const binding = sign.synsem.head.dose?.actionBinding, source = binding?.argument.span;
  if (binding && source && sign.tokens[0]?.sourceStart === source.start &&
      sign.tokens[sign.tokens.length - 1]?.sourceEnd === source.end && hasOpenActionDose(sign.synsem))
    return selectedActionOrigin(binding.administration ?? binding.frame);
}

const SELECTED_AMOUNT_DAUGHTER_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.selected-amount-daughter",
  daughterPorts: context => nativeDaughterPorts((sign, left) =>
    adjacentEvidence(sign, left, !!context.options?.routeMap)),
  admission: "selected",
  daughterRelation() {
    // One owner requests the interval. Only an open Amount selected
    // by that same Action can fill it, including transfers.
    return {
      left: s => selectedActionOrigin(s.synsem.valence.instructionActions![0]),
      right: sign => selectedAmountGovernor(sign) ?? 0,
      keys(term, _, emit) { if (term) emit(term); },
      admits: (owner, governor) => owner === governor
    };
  },
  left: "method-sign",
  daughterKeys: [{
    left: sign => !!sign.synsem.head.method?.sourceRange && !sign.synsem.head.dose &&
      sign.synsem.valence.instructionActions?.length === 1,
    right: sign => !!sign.synsem.head.dose?.actionBinding
  }],
  selectedDaughters(context, owner) {
    const method = owner.synsem.head.method, head = method?.sourceRange;
    const actions = owner.synsem.valence.instructionActions;
    if (!head || owner.synsem.head.dose || actions?.length !== 1 ||
        owner.tokens.some(token => token.sourceStart < head.start || token.sourceEnd > head.end)) return [];
    const spans: { start: number; end: number }[] = [];
    for (const argument of actions[0].args) {
      if (!argument.span || argument.role !== AdviceArgumentRole.Amount &&
          !((argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
            !argument.coding && !argument.codings?.length && !argument.conceptId && !argument.relation)) continue;
      const span = tokenSpanForSource(context, argument.span);
      // A per-dose marker introduces this very Amount; it cannot be an
      // intervening nominal. The adjacent construction retains its evidence.
      if (span && span.start === owner.span.end + 1 && argument.role === AdviceArgumentRole.Amount &&
          isPerDoseMarker(normalizeTokenLower(context.tokens[owner.span.end])) &&
          !context.state.consumed.has(owner.span.end) && canPlanNativeUnification(context.deps)) continue;
      // Ordinary adjacency already licenses the adjacent head/Amount pair.
      if (span && owner.span.end < span.start &&
          !spans.some(selected => selected.start === span.start && selected.end === span.end)) spans.push(span);
    }
    return spans;
  },
  combine(context, owner, daughter) {
    const dose = daughter.synsem.head.dose, binding = dose?.actionBinding;
    const source = binding?.argument.span;
    const governor = selectedAmountGovernor(daughter);
    if (!binding || !source || !governor || !doseBindingAcceptsMethod(dose, owner.synsem.head.method) ||
        owner.span.end > daughter.span.start ||
        !owner.synsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === governor)) return;
    // Preserve the neutral introductory nominal as a daughter of this
    // exact Amount. Qualified or independent objects keep their full scope.
    if (owner.span.end + 2 === daughter.span.start && owner.synsem.head.method?.headClass === "administration" &&
        !binding.preparation && !binding.administration && binding.frame === owner.synsem.valence.instructionActions[0] &&
        binding.argument.role === AdviceArgumentRole.Amount && binding.argument.quantity &&
        binding.frame.args.indexOf(binding.argument) >= 0) {
      const marker = determinedMedicationFiller(context, owner.span.end);
      if (marker && binding.frame.args.some(arg => arg.role === AdviceArgumentRole.Object &&
          arg.span?.start === marker.tokens[0].sourceStart && arg.span.end === source.end &&
          !hasAdviceArgumentFacts(arg) && !arg.authoredPhrase && !arg.sourceId && !arg.sourceExtensions?.length)) {
        const marked = combineSigns(marker, daughter, context.deps, "hpsg.phrase.unify-adjacent");
        if (marked) daughter = marked;
      }
    }
    return combineSigns(owner, daughter, context.deps, "hpsg.phrase.selected-amount-daughter");
  }
};

function selectedScheduleOperand(daughter: HpsgSign) {
  const { head, valence, cont, nonlocal } = daughter.synsem;
  const unscopedCalendar = valence.temporal?.constraints?.length &&
    valence.temporal.constraints.every(value => !value.owner && value.value.dayOfWeek?.length);
  if (!head.schedule || head.schedule.attachmentClass === "procedure" && !unscopedCalendar ||
      head.method || head.route || head.dose || valence.site || valence.prn ||
      valence.instructions?.length || valence.instructionActions?.length || valence.patientInstruction ||
      valence.temporal?.doseRanges?.length ||
      valence.temporal?.durations?.some(duration => !duration.selectedScope) ||
      hasOpenConstituentValence(daughter) ||
      cont.condition || cont.clinicalAdjunct || cont.guard || cont.regimenAdjustment ||
      cont.scopeClosed || cont.scopedAdministrations?.length || cont.coordinationMarker ||
      cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction ||
      nonlocal?.scopeRequirements?.length) return false;
  return true;
}

type ScheduleSlot = NonNullable<HpsgSign["selectedScheduleDaughters"]>[number];

/** An interior request exists only when its enclosing owner covers the
 * interval and still lacks every selected token. A larger head can
 * nominate the same slot once its outer span reaches the interval. */
function availableSchedules(owner: HpsgSign): ScheduleSlot[] | undefined {
  const slots = owner.selectedScheduleDaughters;
  if (!slots?.length) return;
  const consumed = new Set(owner.consumedTokenIndices);
  let open: ScheduleSlot[] | undefined;
  next: for (const slot of slots) {
    if (slot.role !== "administration-schedule" || owner.span.start > slot.span.start ||
        slot.span.end > owner.span.end) continue;
    for (const token of slot.tokenIndices) if (consumed.has(token)) continue next;
    (open ??= []).push(slot);
  }
  return open;
}

const SELECTED_SCHEDULE_DAUGHTER_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.selected-schedule-daughter",
  daughterPorts: context => nativeDaughterPorts((sign, left) =>
    adjacentEvidence(sign, left, !!context.options?.routeMap)),
  admission: "selected",
  daughterRelation() {
    // The same span can contain different omissions. Index the exact
    // ordered token support and both source boundaries before joining.
    const index = new NativePortIndex();
    function coverage(span: HpsgSign["span"], start: number, end: number, tokens: readonly number[]) {
      return index.intern([{ kind: "value", value: [span.start, span.end, start, end, tokens] }]).id;
    }
    return {
      left(owner) {
        const requests = new Set<number>();
        for (const slot of availableSchedules(owner) ?? [])
          requests.add(coverage(slot.span, slot.sourceRange.start, slot.sourceRange.end, slot.tokenIndices));
        return requests;
      },
      right: sign => sign.tokens.length ? coverage(sign.span, sign.tokens[0].sourceStart,
        sign.tokens[sign.tokens.length - 1].sourceEnd, sign.consumedTokenIndices) : 0,
      keys(term, left, emit) {
        if (left) for (const key of term as Set<number>) emit(key);
        else if (term) emit(term);
      },
      admits: (requests, key) => (requests as Set<number>).has(key as number)
    };
  },
  daughterKeys: [{ left: sign => !!sign.selectedScheduleDaughters?.length, right: selectedScheduleOperand }],
  selectedDaughters(context, owner) {
    const slots = availableSchedules(owner);
    if (!slots) return [];
    if (slots.length === 1) return [slots[0].span];
    // Different requests for one interval share its single ordered
    // delivery. Coverage still distinguishes every licensed omission.
    const spans = new Map<number, HpsgSign["span"]>();
    for (const { span } of slots) spans.set(span.start * (context.limit + 1) + span.end, span);
    return Array.from(spans.values());
  },
  combine(context, owner, daughter) {
    // Admission proved exact coverage of one available slot.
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

/** For a mother licensed by the source interval alone, require both
 * daughters to establish their endpoint before admitting a partner. */
function sourceJoin(start: (sign: HpsgSign) => number | undefined,
  end: (sign: HpsgSign) => number | undefined): HpsgDaughterJoin {
  return {
    left: sign => start(sign) === undefined ? -1 : sign.span.end,
    right: sign => end(sign) === undefined ? -1 : sign.span.start,
    keys(split, _, emit) { if (split !== -1) emit(split); },
    admits: (left, right) => left !== -1 && left === right
  };
}

function fragmentStart(sign: HpsgSign): number | undefined {
  const { head, valence, cont } = sign.synsem, daughter = valence.instructionCondition;
  if (!daughter?.predicate || daughter.alternative || sign.span.start !== 0 ||
      sign.tokens[0]?.sourceStart !== daughter.sourceStart ||
      sign.tokens[sign.tokens.length - 1]?.sourceEnd !== daughter.sourceEnd ||
      Object.keys(head).some(key => head[key as keyof HpsgSign["synsem"]["head"]] !== undefined) ||
      valence.instructionActions?.length || cont.scopedAdministrations?.length) return;
  return daughter.sourceStart;
}

function fragmentEnd(context: HpsgClauseContext, sign: HpsgSign): number | undefined {
  if (sign.span.end === context.limit && sign.tokens.length === 1 &&
      /^[,;:.!?]$/u.test(sign.tokens[0].original)) return sign.tokens[0].sourceEnd;
}

/** A complete authored fragment can retain an unfinished condition as opaque
 * source. The actual terminal delimiter closes an utterance, not a dose guard. */
const CONDITION_FRAGMENT_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.condition-fragment",
  admission: "join",
  immutableDaughters: true,
  daughterPorts: context => sourceDaughterPorts(fragmentStart, sign => fragmentEnd(context, sign)),
  daughterRelation: context => sourceJoin(fragmentStart, sign => fragmentEnd(context, sign)),
  right: "connector-sign",
  daughterKeys: [{ left: sign => Boolean(sign.synsem.valence.instructionCondition?.predicate) }],
  combine(context, condition, boundary) {
    const start = fragmentStart(condition), end = fragmentEnd(context, boundary);
    if (start === undefined || end === undefined) return;
    const text = context.state.input.slice(start, end);
    const synsem: HpsgSign["synsem"] = { head: {}, valence: { instructions: [{ text,
      attachment: "independent", evidence: [{ rule: this.id, lexicalCategory: "instruction",
        spans: [{ start, end, text }] }] }] }, cont: {} };
    const fs = combineSignFeatureStructures(condition.fs, boundary.fs, "head-marker-phrase", "left", synsem);
    if (!fs) return undefined;
    return { type: "head-marker-phrase", span: { start: condition.span.start, end: boundary.span.end },
      tokens: [...condition.tokens, ...boundary.tokens], synsem, fs,
      consumedTokenIndices: [...condition.consumedTokenIndices, ...boundary.consumedTokenIndices],
      construction: { kind: "head-marker", operation: "unify", headSide: "left",
        leftType: condition.type, rightType: boundary.type },
      evidence: [...condition.evidence, ...boundary.evidence], score: condition.score + boundary.score };
  }
};

function permitsPartialClause(context: HpsgClauseContext, start: number, end: number): boolean {
  for (let index = start; index < end; index++) {
    const token = context.tokens[index];
    if (!token) return false;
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
          classes.indexOf(TokenWordClass.WorkflowInstruction) >= 0)) return false;
  }
  return true;
}

// Only scope-complete constituents can cross an unconsumed source interval.
// Closed conditionals can attach across a governor without borrowing its target.
const enum FragmentRole { Unavailable, Ordinary, ClosedScope, RequiresScope }
function fragmentRole(sign: HpsgSign): FragmentRole {
  if (!generalConstructionDaughter(sign)) return FragmentRole.Unavailable;
  if (hasClinicalAdjunctAnalysis(sign)) {
    if (sign.synsem.nonlocal?.scopeRequirements?.length || hasOpenActionDose(sign.synsem) ||
        hasOpenConstituentValence(sign)) return FragmentRole.Unavailable;
  } else if (!hasUsefulAnalysis(sign)) return FragmentRole.Unavailable;
  return isClosedDiscourseAdjunct(sign) ? FragmentRole.ClosedScope : FragmentRole.Ordinary;
}

const PARTIAL_CLAUSE_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.partial-clause",
  daughterPorts: context => nativeDaughterPorts((sign, left) =>
    adjacentEvidence(sign, left, !!context.options?.routeMap)),
  admission: "join",
  acrossUnparsed: true,
  daughterRelation(context, gaps) {
    const blocked = new Set<number>();
    if (gaps) for (const [start, end] of gaps)
      if (!permitsPartialClause(context, start, end)) blocked.add(start);
    const fragments = {
      left(sign) {
        const role = fragmentRole(sign);
        return role === FragmentRole.Ordinary && blocked.has(sign.span.end) ? FragmentRole.RequiresScope : role;
      },
      right: fragmentRole,
      admits(left, right) {
        return left !== FragmentRole.Unavailable && right !== FragmentRole.Unavailable &&
          (left !== FragmentRole.RequiresScope || right === FragmentRole.ClosedScope);
      }
    } satisfies HpsgDaughterJoin;
    // Across a gap combineSigns still selects a construction for the
    // two actual fragments. Share that necessary head and scope equation
    // without assuming adjacency or a fully consumed temporal position.
    const construction = constructionDaughterJoin("fragment", undefined, context.tokens);
    const directive = directiveDaughterRelation(context);
    return directive ? [fragments, construction, directive, amountDaughterRelation()] as const :
      [fragments, construction] as const;
  },
  combine(context, left, right, acceptMother) {
    // Gap membership and closure are certified on the actual typed posting.
    // Keep the skipped text unconsumed in the constructed sign.
    const rule = isClosedDiscourseAdjunct(left) || isClosedDiscourseAdjunct(right)
      ? "hpsg.phrase.closed-instruction-discourse" : this.id;
    return combineSigns(left, right, context.deps, rule, acceptMother);
  }
};


function maximumStart(sign: HpsgSign) {
  return sign.synsem.valence.maximumBound?.sourceRange.start;
}

function maximumEnd(context: HpsgClauseContext, sign: HpsgSign): number | undefined {
  const { head, valence } = sign.synsem;
  const quantities = valence.temporal?.doseRanges, durations = valence.temporal?.durations;
  if (!head.dose?.unit || quantities?.length !== 1 || (durations?.length ?? 0) > 1 ||
      head.method || head.route || valence.site || valence.prn ||
      head.dose.clinicalQuantity && head.dose.clinicalQuantity.representation !== "dose" ||
      valence.instructions?.length || valence.instructionActions?.length) return;
  const quantity = quantities[0], duration = durations?.[0];
  if (quantity.start !== sign.tokens[0]?.sourceStart) return;
  const end = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  if (duration) {
    if (duration.kind !== "duration" || duration.relation !== AdviceRelation.For ||
        duration.sourceRange.end !== end || quantity.end > duration.sourceRange.start ||
        context.state.input.slice(quantity.end, duration.sourceRange.start).trim()) return;
  } else if (head.schedule || quantity.end !== end) return;
  return end;
}

/**
 * An authored maximum selects an actual Quantity, optionally with FOR Duration.
 * Retain the unresolved bound without turning its quantity into an administration
 * dose, its duration into a course, or either daughter into an inferred rate.
 */
const MAXIMUM_BOUND_PHRASE_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.maximum-bound",
  admission: "join",
  immutableDaughters: true,
  daughterPorts: context => sourceDaughterPorts(maximumStart, sign => maximumEnd(context, sign)),
  daughterRelation: context => sourceJoin(maximumStart, sign => maximumEnd(context, sign)),
  daughterKeys: [{ left: sign => Boolean(sign.synsem.valence.maximumBound),
    right: sign => Boolean(sign.synsem.head.dose?.unit) }],
  combine(context, left, right) {
    const start = maximumStart(left), end = maximumEnd(context, right);
    if (start === undefined || end === undefined || left.span.end !== right.span.start) return;
    const sourceRange = { start, end };
    const synsem: HpsgSynsem = {
      head: { schedule: { attachmentClass: "administration", sourceRanges: [sourceRange] } },
      valence: { instructions: [{
        text: context.state.input.slice(sourceRange.start, sourceRange.end),
        attachment: "administration"
      }] },
      cont: { clauseKind: "administration" }
    };
    const type = "head-complement-phrase";
    const fs = combineSignFeatureStructures(left.fs, right.fs, type, "left", synsem);
    if (!fs) return undefined;
    const tokens = [...left.tokens, ...right.tokens];
    const consumedTokenIndices = [...left.consumedTokenIndices, ...right.consumedTokenIndices];
    return {
      type, synsem, fs, tokens,
      span: { start: left.span.start, end: right.span.end },
      construction: { kind: "head-complement", operation: "unify", headSide: "left",
        leftType: left.type, rightType: right.type },
      consumedTokenIndices,
      evidence: [...left.evidence, ...right.evidence, { rule: this.id, tokenIndices: tokens.map(token => token.index) }],
      score: left.score + right.score + 1
    };
  }
};

function unifyAdjacentDaughter(sign: HpsgSign): boolean {
  return generalConstructionDaughter(sign) && generalEventOperandClosed(sign) &&
    !sign.synsem.valence.instructionSiteEllipsis;
}

/** Only a bare nominal entirely represented by the direct object is
 * redundant. Treatment sites may be shared with a later application. */
function ownsProcedureSite(context: HpsgClauseContext, head: HpsgSign, full: HpsgSign, nominal: HpsgSign): boolean {
  const { head: nominalHead, valence } = nominal.synsem;
  const site = valence.site;
  if (!site?.coding?.code || !site.range || site.source !== "text" ||
      site.treatmentLocus || site.coordination || site.locativeGovernor || site.spatialRelation ||
      site.restrictions?.length || site.lateralComplement || site.lateralComplementRequired ||
      site.administrationTargetCount || site.locationOnly || site.nominalRange ||
      nominalHead.route || nominalHead.method || nominalHead.dose || nominalHead.schedule ||
      valence.instructionActions || nominal.warnings?.length) return false;

  const actions = head.synsem.valence.instructionActions;
  if (actions?.length !== 1 || full.type !== "instruction-sign" || full.span.end !== nominal.span.end ||
      full.tokens.length !== full.span.end - full.span.start || full.selectedScheduleDaughters?.length ||
      full.synsem.valence.instructionActions?.length !== 1 || full.synsem.valence.instructionActions[0] !== actions[0] ||
      full.synsem.valence.instructions?.length || full.synsem.head.dose) return false;
  const frame = actions[0], directive = intrinsicActionDirective(frame);
  if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality || frame.args.length !== 1 ||
      frame.span.start !== head.tokens[0].sourceStart || frame.span.end !== site.range.end ||
      !directive || directive.head.start !== frame.span.start ||
      directive.head.end !== head.tokens[head.tokens.length - 1].sourceEnd) return false;
  const definition = frameActionDefinition(frame, context.options);
  if (!definition?.procedural || definition.administrationMethod || definition.primaryAdministrationHead) return false;
  const argument = frame.args[0];
  if (argument.role !== AdviceArgumentRole.Site || argument.relation ||
      argument.span?.start !== site.range.start || argument.span.end !== site.range.end ||
      site.range.start !== nominal.tokens[0].sourceStart ||
      site.range.end !== nominal.tokens[nominal.tokens.length - 1].sourceEnd ||
      argument.text !== site.text) return false;
  for (const coding of argument.codings ?? [])
    if (coding.system === site.coding.system && coding.code === site.coding.code) return true;
  return false;
}

/** A procedural frame can include both lexical arguments and instruction
 * rows. Every row must be the actual Event selected by this same frame. */
function closedProcedure(context: HpsgClauseContext, sign: HpsgSign, allowIntransitive = false): boolean {
  const { head, valence } = sign.synsem;
  if (valence.instructionActions?.length !== 1 || head.dose || head.schedule ||
      valence.patientInstruction || valence.instructionCondition || sign.synsem.nonlocal?.scopeRequirements?.length ||
      sign.warnings?.length || hasOpenInstructionDirective(sign.synsem)) return false;
  const frame = valence.instructionActions[0];
  if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      frame.span.start !== sign.tokens[0].sourceStart ||
      frame.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !allowIntransitive && !frame.args.length || !frameActionDefinition(frame, context.options)?.procedural) return false;
  for (const row of valence.instructions ?? []) {
    const event = sign.synsem.cont.eventSelections?.find(e => e.instruction === row);
    if (!event || event.owner !== frame || !event.arguments?.length ||
        !event.arguments.every(arg => frame.args.indexOf(arg) >= 0)) return false;
  }
  for (const arg of frame.args)
    if (!arg.conceptId || !arg.span || arg.quantity) return false;
  return true;
}

/** A preparation Destination can be an anatomical Site too. The complete
 * lexical sibling and its separate Amount must select the same actual
 * binding. A coding match without matching governor and extent is insufficient. */
function ownsPreparationDestination(amount: HpsgSign, nominal: HpsgSign, full: HpsgSign): boolean {
  const binding = amount.synsem.head.dose?.actionBinding, site = nominal.synsem.valence.site;
  if (!binding || binding.preparation !== "amount" || binding.nominal || binding.administration ||
      full.synsem.head.dose?.actionBinding !== binding || full.synsem.valence.instructionActions?.length !== 1 ||
      full.synsem.valence.instructionActions[0] !== binding.frame || hasOpenInstructionDirective(full.synsem) ||
      full.synsem.head.method || full.synsem.head.schedule || full.selectedScheduleDaughters?.length ||
      full.warnings?.length || nominal.warnings?.length || !site?.locativeGovernor || !site.range ||
      !site.coding?.code || site.source !== "text" || site.treatmentLocus || site.coordination ||
      site.spatialRelation || site.lateralComplement || site.lateralComplementRequired ||
      site.restrictions?.length || site.administrationTargetCount || site.locationOnly) return false;
  const { frame, argument } = binding;
  if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      frame.span.start !== full.tokens[0].sourceStart || frame.span.end !== site.range.end ||
      argument.role !== AdviceArgumentRole.Amount || !argument.quantity || !argument.span ||
      argument.span.start !== amount.tokens[0].sourceStart ||
      argument.span.end !== amount.tokens[amount.tokens.length - 1].sourceEnd ||
      nominal.tokens.length < 2 || nominal.tokens[nominal.tokens.length - 1].sourceEnd !== site.range.end ||
      full.tokens.length !== full.span.end - full.span.start) return false;
  let destination = false;
  for (const arg of frame.args) {
    if (arg.role !== AdviceArgumentRole.Destination) continue;
    if (destination || arg.relation !== site.locativeGovernor ||
        arg.coding?.system !== site.coding.system || arg.coding?.code !== site.coding.code ||
        arg.span?.start !== nominal.tokens[1].sourceStart || arg.span.end !== site.range.end ||
        arg.span.start > site.range.start) return false;
    destination = true;
  }
  return destination;
}

/** Only a longest nominated procedure's frame can survive competition
 * at this start. Shorter projections of that frame must also extend
 * past every other reading. Count coextensive owners for ambiguity
 * but visit the shared argument suffixes just once. */
function bindProcedureFragments(
  context: HpsgClauseContext, heads: HpsgSign[], starts: LexicalBoundaries, ends: LexicalBoundaries
): void {
  let longest = heads[0];
  for (const head of heads) if (head.span.end > longest.span.end) longest = head;
  const frame = longest.synsem.valence.instructionActions![0];
  let rival = -1;
  for (const { sign } of starts[longest.span.start] ?? [])
    if (sign && sign.synsem.valence.instructionActions?.[0] !== frame && sign.span.end > rival)
      rival = sign.span.end;
  if (rival >= longest.span.end) return;
  const owners = new Map<number, { head: HpsgSign; multiple: boolean }>();
  for (const head of heads) {
    const end = head.span.end;
    if (end <= rival || head.synsem.valence.instructionActions![0] !== frame) continue;
    const prior = owners.get(end);
    if (prior) prior.multiple = true;
    else owners.set(end, { head, multiple: false });
  }
  for (const [end, owner] of owners) for (const { sign } of ends[end] ?? []) {
    if (!sign || !ownsProcedureFragment(owner.head, sign)) continue;
    (context.clinicalCache.leftDependentFragments ??= new Set()).add(sign);
    if (sign.type === "event-complement-phrase") recordDependentObject(context, sign.span.start, owner.multiple ? null : sign);
  }
}

/** Some argument suffixes can look like independent instruction text or
 * a product. They remain usable by the enclosing Action. A subsequent
 * procedure cannot take the suffix as its own instruction or route. */
function ownsProcedureFragment(owner: HpsgSign, part: HpsgSign): boolean {
  if (part.span.start <= owner.span.start || part.warnings?.length || part.synsem.nonlocal?.scopeRequirements?.length ||
      part.synsem.head.dose || part.synsem.head.method || part.synsem.head.schedule ||
      part.synsem.valence.site || part.synsem.valence.instructionActions?.length) return false;
  const action = owner.synsem.valence.instructionActions![0], args = action.args;
  const route = part.synsem.head.route;
  if (route) {
    const result = args[0];
    return args.length === 1 && result.role === AdviceArgumentRole.Result && !!result.conceptId &&
      result.conceptId === route.productFormKey && !!result.span && !!route.sourceRange &&
      result.span.start === route.sourceRange.start && result.span.end === route.sourceRange.end &&
      result.span.start === part.tokens[0].sourceStart && result.span.end === action.span.end;
  }
  if (args.length !== 2) return false;
  const amount = args[0].role === AdviceArgumentRole.Amount ? args[0] : args[1];
  const material = args[0] === amount ? args[1] : args[0];
  if (amount.role !== AdviceArgumentRole.Amount || amount.quantity || !amount.span ||
      material.role !== AdviceArgumentRole.Substance || !material.span ||
      !amount.relation || amount.relation !== material.relation ||
      amount.span.end > material.span.start || material.span.end !== action.span.end) return false;
  const start = part.tokens[0].sourceStart;
  const rows = part.synsem.valence.instructions;
  if (rows?.length !== 1 || rows[0].coding || rows[0].attachment !== "administration") return false;
  if (part.type === "instruction-sign") return !rows[0].frames?.length &&
    amount.span.start <= start && start < amount.span.end;
  const events = part.synsem.cont.eventSelections;
  if (part.type !== "event-complement-phrase" || events?.length !== 1 || events[0].owner ||
      events[0].daughters.length !== 1 || events[0].instruction !== rows[0]) return false;
  const daughter = events[0].daughters[0];
  return daughter.nominal.kind === "opaque" && !daughter.nominal.adjuncts?.length &&
    daughter.relation === amount.relation && daughter.nominal.start === part.span.start + 1 &&
    part.tokens[1]?.sourceStart === amount.span.start && events[0].source.end === material.span.end;
}

type LexicalBoundaries = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** A compulsory fronted measurement scopes the first command. A fresh
 * signed command past a sentence boundary can still stand independently.
 * A coordinating comma within the same guard is not such a boundary. */
function measuredConsequentBoundary(context: HpsgClauseContext, starts: LexicalBoundaries, end: number): number {
  if (!end || !starts[0]?.some(({ sign }) => sign?.span.end === end &&
      sign.synsem.valence.instructionCondition?.clinicalCondition?.kind === "measurement")) return 0;
  for (let pos = end; pos < context.limit; pos++) {
    for (const { sign } of starts[pos] ?? []) {
      if (sign?.type !== "connector-sign" || sign.synsem.cont.coordinationMarker) continue;
      const link = sign.synsem.cont.instructionRelationMarkers;
      if (link?.length !== 1 || link[0].kind !== AdviceRelation.Then) continue;
      for (const { sign: next } of starts[sign.span.end] ?? [])
        if (next?.type === "medication-guard-phrase" || next?.type === "method-sign" &&
            next.synsem.valence.instructionActions?.length) return sign.span.end;
    }
  }
  return context.limit;
}

/** A partial clause cannot detach a governed Action from its explicit
 * prohibition. The signed lexical daughter and every complete reading
 * remain available. A later independent command lies outside this span. */
function prohibitionInteriors(context: HpsgClauseContext, starts: LexicalBoundaries): {
  inside: Set<number>; initialEnd: number; signedTime: Set<number>;
} {
  const inside = new Set<number>(), signedTime = new Set<number>();
  let initialEnd = 0;
  function protect(start: number, end: number): void {
    if (start === 0) initialEnd = Math.max(initialEnd, end);
    for (let i = start + 1; i < end; i++) inside.add(i);
  }
  for (let start = 0; start < context.limit; start++) for (const { sign } of starts[start] ?? []) {
    if (sign?.type !== "instruction-sign" && sign?.type !== "clause-sign") continue;
    const alternative = sign.type === "instruction-sign" && sign.prohibitedAlternative;
    if (alternative && alternative.span.start >= sign.tokens[0].sourceStart &&
        alternative.span.end <= sign.tokens[sign.tokens.length - 1].sourceEnd) {
      protect(start, sign.span.end);
      continue;
    }
    const { instructionActions: actions, instructionDirectives: directives } = sign.synsem.valence;
    if (actions?.length !== 1 || directives?.length !== 1) continue;
    const action = actions[0], directive = directives[0];
    if (directive.frame !== action || !directive.explicit || directive.dependent || directive.complementRelation ||
        action.polarity !== AdvicePolarity.Negate || action.force !== AdviceForce.Warning ||
        action.span.start !== sign.tokens[0].sourceStart || directive.head.start < action.span.start) continue;
    // An overt negative prefix governs its lexical head even when
    // another instruction precedes it. A measured prohibition also
    // governs its arguments, including a separated Time complement.
    const measured = action.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity && arg.span &&
      arg.span.start >= directive.head.end && arg.span.end <= action.span.end);
    // A Time can attach after the lexical amount. Its own selected
    // withholding daughter proves the extent of this signed constituent.
    if (sign.type === "clause-sign") {
      if (measured && action.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
          sign.consumedTokenIndices.length === sign.span.end - start &&
          sign.synsem.valence.instructionWithholding?.some(w => w.frame === action && w.target.dose) &&
          action.args.some(arg => arg.role === AdviceArgumentRole.Time))
        for (let i = start + 1; i < sign.span.end; i++) signedTime.add(i);
      continue;
    }
    const span = tokenSpanForSource(context, measured ? action.span : directive.head);
    if (span) protect(start, span.end);
  }
  return { inside, initialEnd, signedTime };
}

/** A terminal Action of a partial clause may already have a complete
 * scoped reading in this chart. Do not take the same consequent alone,
 * leaving its actually attached predicate outside the selected fragment. */
function detachedPostposedCondition(
  context: HpsgClauseContext, starts: LexicalBoundaries, end: number, synsem: HpsgSynsem, guardEnd: number
): boolean {
  const actions = synsem.valence.instructionActions;
  if (!actions?.length || end >= context.limit) return false;
  const last = actions[actions.length - 1];
  if (last.span.end !== context.tokens[end - 1].sourceEnd) return false;
  const target = tokenSpanForSource(context, last.span);
  // A fronted guard or prohibition constrains its own consequent.
  // A later command remains available to the partial utterance even
  // when its own predicate can only close in a separate constituent.
  if (!target) return false;
  if (target.start >= guardEnd) {
    // Two signed commands can still owe allocation of a selected
    // calendar. A fragment cannot detach the predicate of the last one
    // and leave that restriction without a recipient. An already bound
    // calendar remains independent of the following command.
    const prior = actions[actions.length - 2];
    const selector = synsem.cont.clinicalAdjunct?.conditionTarget;
    if (!prior || prior.polarity !== AdvicePolarity.Negate || last.polarity !== AdvicePolarity.Negate ||
        selector?.allocationUnresolved || !selector?.dose || !selector.excludedWeekdays?.length ||
        !selector.sourceActionRanges?.some(range =>
          range.start === prior.span.start && range.end === prior.span.end ||
          range.start === last.span.start && range.end === last.span.end)) return false;
  }
  for (const { sign } of starts[target.start] ?? []) {
    if (sign?.span.end !== context.limit || !sign.synsem.cont.scopeClosed ||
        sign.consumedTokenIndices.length !== context.limit - target.start) continue;
    for (const { condition } of sign.synsem.cont.scopedAdministrations ?? []) {
      if (condition.targetStart === last.span.start && condition.targetEnd === last.span.end &&
          condition.sourceStart >= last.span.end && condition.sourceEnd > condition.sourceStart &&
          condition.predicate && condition.frames.length === 1 &&
          selectedActionOrigin(condition.frames[0]) === selectedActionOrigin(last)) return true;
    }
  }
  return false;
}

/** An incomplete administration cannot introduce an unbound scalar Dose
 * by cutting the value out of a signed predicate or a quantity with a
 * time unit. Check the actual number occurrence, never just its value.
 * A shared unit in an utterance may be inherited. Only an overt unit
 * or another independently selected argument licenses that reading. */
function borrowedMeasure(context: HpsgClauseContext, s: HpsgSynsem, starts: LexicalBoundaries): boolean {
  const dose = s.head.dose, ranges = s.valence.temporal?.doseRanges;
  if (!dose || dose.value === undefined || dose.actionBinding || ranges?.length !== 1) return false;
  const range = ranges[0], at = tokenSpanForSource(context, range);
  if (!at || at.end !== at.start + 1 || context.tokens[at.start].kind !== LexKind.Number ||
      context.tokens[at.start].value !== dose.value) return false;
  for (const { sign } of starts[at.start] ?? []) {
    if (sign?.type !== "schedule-sign" || sign.span.end <= at.end || sign.warnings?.length) continue;
    const duration = sign.synsem.valence.temporal?.durations, schedule = sign.synsem.head.schedule;
    if (schedule?.duration === dose.value && schedule.durationUnit && duration?.length === 1 &&
        duration[0].kind === "duration" && duration[0].sourceRange.start === range.start &&
        duration[0].sourceRange.end > range.end) return true;
  }
  for (let start = 0; start < at.start; start++) for (const { sign } of starts[start] ?? []) {
    if (sign?.type !== "medication-guard-phrase" || sign.span.end < at.end || sign.warnings?.length) continue;
    const guard = sign.synsem.valence.instructionCondition, measure = guard?.clinicalCondition;
    if (guard?.clinicalGuard && measure?.kind === "measurement" && measure.value === dose.value &&
        guard.predicate?.span && guard.predicate.span.start <= range.start && range.end <= guard.predicate.span.end)
      return true;
  }
  return false;
}

function closedProcedureAt(context: HpsgClauseContext, starts: LexicalBoundaries, start: number,
  local?: Set<AdviceFrame>): HpsgSign | undefined {
  const entries = starts[start];
  if (!entries) return;
  let full: HpsgSign | undefined;
  for (const { sign } of entries) {
    if (!sign || !closedProcedure(context, sign)) continue;
    if (full && (full.span.end !== context.limit || sign.span.end !== context.limit)) return;
    full = sign;
  }
  if (!full) return;
  const end = full.span.end;
  for (const { sign } of entries) {
    if (!sign || sign === full) continue;
    const body = sign.synsem.valence.instructionActions;
    if (body?.length !== 1 || body[0].span.start !== full.tokens[0].sourceStart ||
        body[0].span.end !== full.tokens[full.tokens.length - 1].sourceEnd) return;
    if (sign.span.end === end && end === context.limit &&
        sign.synsem.cont.eventSelections?.length) continue;
    if (sign.span.end >= end || selectedDirectiveClosure(sign).closed) return;
  }
  for (let i = start + 1; i < end; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence, cont } = sign.synsem;
      if (sign.span.end > end || head.dose || head.schedule || head.method ||
          valence.site && !context.clinicalCache.localProcedureSites?.has(sign) &&
            !(local && localProcedureObject(starts, full, sign, local)) ||
          head.route && !context.clinicalCache.leftDependentFragments?.has(sign) ||
          valence.instructionActions?.length || valence.prn || valence.instructionCondition ||
          cont.utterance || cont.condition || cont.scopedAdministrations || cont.coordinationMarker) return;
    }
  }
  return full;
}

/** A shorter lexical projection must still be able to reach its own
 * argument. A Site selected exclusively by the complete sibling cannot
 * fill that gap again. Bare nominal and modifier Event daughters need a
 * selector. Keep the path if there is any possible such head, including
 * one with a different attachment, or an ordinary edge across the gap. */
function openProcedurePath(context: HpsgClauseContext, starts: LexicalBoundaries,
  head: HpsgSign, full: HpsgSign): boolean {
  const from = head.span.end, end = full.span.end;
  if (from >= end || head.warnings?.length || head.synsem.nonlocal?.scopeRequirements?.length ||
      head.synsem.cont.eventSyntax || head.synsem.cont.clinicalAdjunct ||
      head.synsem.head.method && head.synsem.head.method.headClass !== "procedure" ||
      full.synsem.valence.instructionDirectives?.length !== 1 ||
      head.synsem.valence.instructionDirectives?.length !== 1 ||
      head.synsem.valence.instructionDirectives[0] !== full.synsem.valence.instructionDirectives?.[0] ||
      head.synsem.valence.instructionActions?.[0] !== full.synsem.valence.instructionActions?.[0]) return true;
  let through = from;
  for (let i = from; i < end; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) return true;
      const event = sign.synsem.cont.eventSyntax;
      if (event && (event.kind === "nominal" || event.kind === "modifier")) continue;
      if (event || sign.span.end > end) return true;
      if (context.clinicalCache.localProcedureSites?.has(sign)) continue;
      if (through >= i && sign.span.end > through) through = sign.span.end;
    }
  }
  return through >= end;
}

/** A step whose two sequence links are its only external arguments. */
function closedInteriorAction(context: HpsgClauseContext, starts: LexicalBoundaries, link: HpsgSign,
  local?: Set<AdviceFrame>) {
  const action = closedProcedureAt(context, starts, link.span.end, local);
  if (action && !action.synsem.head.method && !action.synsem.cont.eventSelections &&
      !action.synsem.valence.instructions && !action.synsem.valence.site) return action;
}

interface ClosedStep {
  action: HpsgSign;
  incoming: HpsgSign;
  outgoing?: HpsgSign;
  next?: ClosedStep;
  first: HpsgSign;
  index: number;
}

/** An interior constituent has no free selector. The neighboring Actions
 * have to consume both of its exposed links. Keep every lexical step, all
 * projections reaching either exterior and every competing source path.
 * The preceding Action must already have native signs selecting its
 * outgoing link and both incident links. It can thus absorb this step
 * whether its own left dependency is open or already resolved. */
function procedureInteriors(context: HpsgClauseContext, starts: LexicalBoundaries) {
  let steps: Map<number, ClosedStep> | undefined;
  let through = 0, interior = false, lastAmount = -1;
  let stranded: Set<HpsgSign> | undefined;
  for (let i = 0; i < starts.length; i++) {
    // An overlapping lexical edge can enter this run at a different
    // position. Such an edge invalidates the unique path at this cut.
    const crossing = through > i;
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      if (sign.span.end > through) through = sign.span.end;
      if (sign.synsem.head.dose) lastAmount = i;
    }
    if (crossing) continue;
    const incoming = soleSequenceLink(starts[i]);
    if (!incoming?.synsem.cont.instructionRelationMarkers?.[0].implicit || incoming.span.end !== i + 1) continue;
    const action = closedInteriorAction(context, starts, incoming);
    if (!action) continue;
    const outgoing = soleSequenceLink(starts[action.span.end]);
    if (outgoing) {
      for (const { sign } of starts[action.span.start] ?? []) {
        if (sign && sign !== action && !openProcedurePath(context, starts, sign, action))
          (stranded ??= new Set()).add(sign);
      }
    }
    const previous = steps?.get(i);
    const step: ClosedStep = { action, incoming, outgoing, first: previous?.first ?? incoming,
      index: previous ? previous.index + 1 : 0 };
    if (previous) {
      previous.next = step;
      if (previous.index > 0) interior = true;
    }
    (steps ??= new Map()).set(action.span.end, step);
  }
  if (!steps || !interior) {
    if (!stranded) return;
    return (left: HpsgSign, right: HpsgSign) => !stranded.has(left) && !stranded.has(right);
  }
  function admitted(step: ClosedStep, next: ClosedStep): boolean {
    const table = context.clinicalCache.procedureSpans;
    if (!table || !table.shareQualifiedEdges) return false;
    const key = step.action.span.start * (context.limit + 1) + next.incoming.span.end;
    const cell = table.admitted.get(key);
    if (!cell) return false;
    const body = procedureRun(table, step.action), link = procedureRun(table, next.incoming);
    const joined = table.admitted.get(step.incoming.span.start * (context.limit + 1) + next.incoming.span.end);
    if (!joined) return false;
    const incoming = procedureRun(table, step.incoming);
    if (body && link && incoming) for (const marked of cell) {
      if (!hasProcedureSpan(body, link, marked)) continue;
      for (const run of joined) if (hasProcedureSpan(incoming, marked, run)) return true;
    }
    return false;
  }
  /** A suffix can project its first implicit link only to the unique
   * preceding Action. Require both native attachments of the predecessor
   * and the coextensive unmarked suffix with the same right daughter.
   * An independent Time, warning or different owner must still have its
   * own complete witness. No exposed head is selected by token length. */
  function coveredIncoming(prior: ClosedStep, step: ClosedStep, outgoing: HpsgSign,
    left: HpsgSign, right: HpsgSign): boolean {
    const table = context.clinicalCache.procedureSpans;
    if (!table?.shareQualifiedEdges || left.span.start !== step.incoming.span.start ||
        left.span.end !== outgoing.span.end && left.span.end !== step.action.span.end ||
        right.span.start !== left.span.end ||
        left.synsem.valence.instructionActions![0] !== step.action.synsem.valence.instructionActions![0] ||
        step.next && right.synsem.valence.instructionActions![0] !== step.next.action.synsem.valence.instructionActions![0])
      return false;
    const offset = step.action.span.start * (context.limit + 1);
    const suffixes = table.admitted.get(offset + right.span.end);
    if (!suffixes) return false;
    const l = procedureRun(table, left), r = procedureRun(table, right);
    if (!l || !r || l.tail || !!l.lastMarker === !!r.firstMarker || l.measured || r.measured ||
        l.firstMarker !== step.incoming.synsem.cont.instructionRelationMarkers![0] ||
        (l.lastMarker ?? r.firstMarker) !== outgoing.synsem.cont.instructionRelationMarkers![0]) return false;
    const incoming = procedureRun(table, step.incoming);
    if (!incoming || !admitted(prior, step)) return false;
    if (!l.lastMarker) {
      const body = procedureRun(table, step.action);
      if (!body || !hasProcedureSpan(incoming, body, l)) return false;
      for (const suffix of suffixes) if (hasProcedureSpan(body, r, suffix)) return true;
      return false;
    }
    const marked = table.admitted.get(offset + left.span.end);
    if (marked) for (const body of marked) {
      if (body.firstMarker || body.lastMarker !== l.lastMarker || !hasProcedureSpan(incoming, body, l)) continue;
      for (const suffix of suffixes) if (hasProcedureSpan(body, r, suffix)) return true;
    }
    return false;
  }
  /** A selected Site or a fully bound instruction Event can project
   * through an admitted measured prefix. Each preparation reading,
   * including a separate Destination, must already carry the same
   * series and still be able to receive the suffix directly. */
  function coveredProcedurePrefix(left: HpsgSign, right: HpsgSign, count: number): boolean {
    const table = context.clinicalCache.procedureSpans;
    if (!table?.shareQualifiedEdges) return false;
    const body = procedureRun(table, left), suffix = procedureRun(table, right);
    if (!body || body.tail || body.measured || !suffix || suffix.measured ||
        !suffix.siteOwner && (!suffix.tail || right.synsem.head.method || suffix.scheduled || suffix.warning) ||
        !!body.lastMarker === !!suffix.firstMarker) return false;
    let cut = left.span.end;
    if (body.lastMarker) {
      while (cut > left.span.start && context.tokens[cut - 1].sourceStart >= body.lastMarker.sourceRange.start) cut--;
    }
    const step = steps?.get(cut);
    if (!step?.outgoing ||
        step.action.synsem.valence.instructionActions![0] !== left.synsem.valence.instructionActions![count - 1] ||
        step.outgoing.synsem.cont.instructionRelationMarkers![0] !== (body.lastMarker ?? suffix.firstMarker)) return false;
    // A single closed step can also continue a measured prefix that
    // already includes the incoming link. A separately scheduled
    // terminal can select this last step independently.
    if (count === 1 && (suffix.scheduled || right.synsem.head.schedule)) return false;
    if (count !== 1 && step.index + 1 !== count) return false;
    const link = count === 1 ? step.incoming : step.first;
    const start = count === 1 && !body.firstMarker ? link.span.end : link.span.start;
    if (!start || (body.firstMarker ? left.span.start !== start ||
        body.firstMarker !== link.synsem.cont.instructionRelationMarkers![0] : left.span.start !== link.span.end)) return false;
    const prefixes = table.admitted.get(start), full = table.admitted.get(left.span.end);
    if (!prefixes || !full) return false;
    let marked = body;
    if (!body.firstMarker && count > 1) {
      const incoming = procedureRun(table, link);
      const joined = table.admitted.get(start * (context.limit + 1) + left.span.end);
      if (!incoming || !joined) return false;
      for (const run of joined) if (hasProcedureSpan(incoming, body, run)) {
        marked = run;
        break;
      }
      if (marked === body) return false;
    }
    for (const prefix of prefixes) {
      if (!prefix.measured || prefix.scheduled || !!prefix.lastMarker === !!marked.firstMarker ||
          (prefix.lastMarker ?? marked.firstMarker) !== link.synsem.cont.instructionRelationMarkers![0]) return false;
      let covered = false;
      for (const run of full) if (hasProcedureSpan(prefix, marked, run)) {
        covered = true;
        break;
      }
      if (!covered) return false;
    }
    return true;
  }
  return (left: HpsgSign, right: HpsgSign) => {
    if (stranded && (stranded.has(left) || stranded.has(right))) return false;
    const a = left.synsem.valence.instructionActions, b = right.synsem.valence.instructionActions;
    if (!a?.length && b && b.length > 1) {
      const prior = steps.get(left.span.start), step = prior?.next;
      if (prior && step?.outgoing && step.incoming === left && step.action.span.start === right.span.start &&
          b[0] === step.action.synsem.valence.instructionActions![0] &&
          (step.next ? b[1] === step.next.action.synsem.valence.instructionActions![0]
            : right.synsem.cont.instructionRelations?.[0]?.sourceRange ===
              step.outgoing.synsem.cont.instructionRelationMarkers![0].sourceRange)) {
        const table = context.clinicalCache.procedureSpans;
        const body = table && procedureRun(table, right);
        if (body && !body.firstMarker && !body.measured && admitted(prior, step)) return false;
      }
    }
    if (!a?.length || !b?.length) return true;
    // An additional Amount can select its own recipient and leave the
    // intervening procedure as a separate utterance member. Coverage of
    // the measured prefix proves nothing about that second attachment.
    if (lastAmount < left.span.start && !left.synsem.head.dose && !left.synsem.valence.site &&
        !right.synsem.head.dose && (right.synsem.valence.site ||
          right.synsem.cont.eventSelections && !right.synsem.head.method) &&
        coveredProcedurePrefix(left, right, a.length))
      return false;
    const first = a[0], last = b[b.length - 1];
    const start = left.span.start + Number(first.span.start > left.tokens[0].sourceStart);
    const end = right.span.end - Number(last.span.end < right.tokens[right.tokens.length - 1].sourceEnd);
    const prior = steps.get(start - 1), tail = steps.get(end);
    // The last closed step may be followed by an explicit link into
    // a qualified continuation. Use that same link on the unmarked
    // witness. The continuation itself need not be a closed step.
    if (a.length === 1 && prior?.next?.outgoing &&
        coveredIncoming(prior, prior.next, prior.next.outgoing, left, right)) return false;
    // A closed interior step has no other external selector. Both
    // incident links and the preceding link must already be admitted
    // with their own actual Actions. Only the unmeasured continuation
    // can travel through this cut. A competing lexical path breaks it.
    if (a.length === 1 && prior?.next?.next &&
        prior.next.action.synsem.valence.instructionActions![0] === first &&
        prior.next.next.action.synsem.valence.instructionActions![0] === b[0]) {
      const before = steps.get(prior.incoming.span.start);
      const table = context.clinicalCache.procedureSpans;
      if (before?.next === prior && table?.shareQualifiedEdges) {
        const l = procedureRun(table, left), r = procedureRun(table, right);
        if (l && !l.tail && !l.measured && r && !r.measured &&
            (!l.firstMarker || l.firstMarker === prior.next.incoming.synsem.cont.instructionRelationMarkers![0]) &&
            !!l.lastMarker !== !!r.firstMarker &&
            (l.lastMarker ?? r.firstMarker) === prior.next.next.incoming.synsem.cont.instructionRelationMarkers![0] &&
            admitted(before, prior) && admitted(prior, prior.next) && admitted(prior.next, prior.next.next)) return false;
      }
    }
    if (!prior?.next || !tail?.next || prior.first !== tail.first ||
        tail.index - prior.index !== a.length + b.length) return true;
    const table = context.clinicalCache.procedureSpans;
    if (!table) return true;
    const l = procedureRun(table, left), r = procedureRun(table, right);
    if (!l || !r || l.tail || r.tail || l.measured || r.measured ||
        !!l.lastMarker === !!r.firstMarker || !(l.lastMarker ?? r.firstMarker)?.implicit) return true;
    let current: ClosedStep | undefined = prior;
    for (let i = 0; i < a.length + b.length; i++) {
      current = current?.next;
      const action = i < a.length ? a[i] : b[i - a.length];
      if (!current || current.action.synsem.valence.instructionActions![0] !== action) return true;
      const marker = current.incoming.synsem.cont.instructionRelationMarkers![0];
      if (i === 0 && l.firstMarker && l.firstMarker !== marker ||
          i === a.length && (l.lastMarker ?? r.firstMarker) !== marker) return true;
    }
    if (r.lastMarker && r.lastMarker !== tail.next.incoming.synsem.cont.instructionRelationMarkers![0]) return true;
    return !admitted(prior, prior.next);
  };
}

/** Defer only a complete lexical cover by closed procedures. In particular
 * an otherwise eligible prefix followed by a free Time must remain in FIFO
 * order: even a resumed pair can change the winner of an equal-rank tie.
 * Event refinements at the very end remain distinct native daughters. */
function closedProcedureCover(context: HpsgClauseContext, starts: LexicalBoundaries): boolean {
  let start = 0;
  while (start < context.limit) {
    const full = closedProcedureAt(context, starts, start);
    if (!full) return false;
    const end = full.span.end;
    if (end === context.limit) return start > 0;
    const marker = soleSequenceLink(starts[end]);
    if (!marker || !marker.synsem.cont.instructionRelationMarkers![0].implicit ||
        marker.span.end !== end + 1) return false;
    start = marker.span.end;
  }
  return false;
}

/** The complete and incomplete projections must identify the same
 * required, coded argument. A competing head keeps the cut open. */
function codedActivity(start: number, starts: LexicalBoundaries) {
  const readings = starts[start];
  if (readings?.length !== 2) return;
  const head = readings[0].sign?.type === "event-head-sign" ? readings[0].sign : readings[1].sign;
  const phrase = readings[0].sign === head ? readings[1].sign : readings[0].sign;
  const activity = selectedActivity(head, phrase);
  if (!activity) return;
  const link = soleSequenceLink(starts[activity.nominal.end]);
  if (link) return { ...activity, link };
}

/** After a temporal governor a bare support Method can license the
 * same coded Activity as its lexical noun. Keep the Method production
 * live, including its registered reads. Defer the parallel nominal
 * products only at a closed edge, subject to a signed witness below. */
function supportProjections(starts: LexicalBoundaries, from: number, limit: number) {
  let pending: Map<HpsgSign, NonNullable<ReturnType<typeof selectedActivity>>> | undefined;
  for (let at = from; at < limit; at++) {
    const row = starts[at];
    if (!row || row.length < 2) continue;
    const head = row.find(entry => entry.sign?.type === "event-head-sign")?.sign;
    if (!head) continue;
    for (const { sign } of row) {
      const selected = selectedActivity(head, sign);
      if (!selected) continue;
      const { nominal, phrase, event } = selected, end = phrase.span.end;
      if (event.owner || !event.timing || nominal.specificity !== 3 || !nominal.temporalActivity ||
          nominal.siteValence !== "action" || nominal.actionSynsem || nominal.argument?.span ||
          nominal.locations || nominal.adjuncts || nominal.eventPhase ||
          end !== limit && !starts[end]?.some(edge => edge.sign?.type === "connector-sign") ||
          !starts[nominal.start]?.some(edge => edge.sign?.type === "method-sign" &&
            edge.sign.span.end === end && edge.sign.synsem.head.method?.supportVerb)) continue;
      (pending ??= new Map()).set(phrase, selected);
    }
  }
  if (!pending) return;
  return {
    deferred: pending,
    witnessed() {
      // Check the actual live projection, not the existence of a verb
      // in the lexicon. Keep all other features, including the exact
      // relation, Activity, Timing, instruction arguments and coding.
      for (const { head, event, nominal, phrase } of pending!.values()) {
        const found = starts[phrase.span.start]?.some(({ sign }) => {
          if (!sign || sign.span.end !== phrase.span.end || sign.score <= phrase.score ||
              sign.construction?.rightType !== "method-sign") return false;
          const other = selectedActivity(head, sign);
          const action = other?.nominal.actionSynsem, range = action?.head.method?.sourceRange;
          const frame = action?.valence.instructionActions?.[0];
          if (!other || !action?.head.method?.supportVerb || !range || !frame || frame.args.length ||
              frame.modality || frame.polarity || action.valence.instructionActions!.length !== 1 ||
              other.nominal.argument?.span?.start !== range.start || other.nominal.argument.span.end !== range.end)
            return false;
          const projected = { ...nominal, actionSynsem: action, siteValence: undefined,
            specificity: 1, argument: { ...nominal.argument, span: range } };
          return equalStructuredValues(other.event, { ...event, daughters: [{ ...event.daughters[0], nominal: projected }] });
        });
        if (!found) return false;
      }
      return true;
    }
  };
}

/** A bare Method selected by a required Event head is still available
 * for the Activity construction. It cannot instead govern the next
 * procedure across an independent sequence boundary. Require the full
 * coded Activity and the sole incoming head at the same source. */
function bindActivityMethod(
  context: HpsgClauseContext, start: number, starts: LexicalBoundaries, ends: LexicalBoundaries
): void {
  const selected = codedActivity(start, starts);
  if (!selected || ends[selected.head.span.end]?.length !== 1) return;
  const { nominal, link, codings } = selected;
  if (!starts[link.span.end]?.some(({ sign }) => {
    const action = sign?.synsem.valence.instructionActions?.[0];
    return sign && action && action.span.start === sign.tokens[0].sourceStart &&
      action.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd && !hasOpenInstructionDirective(sign.synsem);
  })) return;
  const systems = new Map<string | undefined, Set<string>>();
  for (const { system, code } of codings) {
    if (!code) continue;
    let codes = systems.get(system);
    if (!codes) systems.set(system, codes = new Set());
    codes.add(code);
  }
  for (const { sign } of starts[nominal.start] ?? []) {
    if (sign?.type !== "method-sign" || sign.span.end !== nominal.end || sign.warnings?.length ||
        sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    const { head, valence } = sign.synsem, action = valence.instructionActions?.[0];
    if (valence.instructionActions?.length !== 1 || !action || action.modality || action.polarity ||
        action.args.length || head.schedule || head.dose || valence.site || valence.instructions?.length ||
        action.span.start !== sign.tokens[0].sourceStart || action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
        head.method?.sourceRange?.start !== action.span.start || head.method.sourceRange.end !== action.span.end) continue;
    for (const { system, code } of action.predicate.codings ?? []) {
      if (code && systems.get(system)?.has(code)) {
        (context.clinicalCache.leftDependentFragments ??= new Set()).add(sign);
        break;
      }
    }
  }
}

/** A sentence delimiter is an independent edge only when every
 * lexical path at the next position selects the same overt Action.
 * A marker with another reading, a free modifier or a dependent head
 * can still extend the preceding nominal. */
function independentSuccessor(starts: LexicalBoundaries, link: HpsgSign | number,
  alignedSequence = false, sameOwnerViews = false, candidates?: LexicalBoundaries[number]): AdviceFrame | undefined {
  // A token position denotes a direct lexical lookup, without a marker.
  // A nominal reading of the same verbal head needs an Event
  // selector to its left. A unique sequence edge cannot supply one.
  let nominal: HpsgSign | undefined, method: HpsgSign | undefined;
  let successor: AdviceFrame | undefined;
  const sameCertified = (left: AdviceFrame, right: AdviceFrame) => {
    if (left === right) return true;
    if (!sameOwnerViews || selectedActionOrigin(left) !== selectedActionOrigin(right)) return false;
    if (equalStructuredValues(left, right)) return true;
    if (!equalStructuredValues({ ...left, args: undefined }, { ...right, args: undefined }) ||
        left.args.length !== right.args.length || !left.args.length) return false;
    // Optional native coding does not create another recipient or time
    // port. This certifies only the scope interface; both actual signed
    // views still compete for their values and evidence in the chart.
    for (let i = 0; i < left.args.length; i++) {
      const a = left.args[i], b = right.args[i];
      if (a.role !== AdviceArgumentRole.Time || b.role !== a.role || !a.span || !b.span ||
          !a.normalized || !equalStructuredValues(a.normalized, b.normalized) ||
          a.span.start !== b.span.start || a.span.end !== b.span.end ||
          a.relation !== b.relation || a.text !== b.text) return false;
      const { conceptId: ac, coding: ak, codings: aks, i18n: ai, ...restA } = a;
      const { conceptId: bc, coding: bk, codings: bks, i18n: bi, ...restB } = b;
      if (ac && bc && ac !== bc || ak && bk && !equalStructuredValues(ak,bk) ||
          aks && bks && !equalStructuredValues(aks,bks) || ai && bi && !equalStructuredValues(ai,bi) ||
          !equalStructuredValues(restA, restB)) return false;
    }
    return true;
  };
  const start = typeof link === "number" ? link : link.span.end;
  for (const { sign } of candidates ?? starts[start] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    const { valence, cont } = sign.synsem;
    if (sign.type === "event-nominal-sign") {
      if (nominal || cont.eventSyntax?.kind !== "nominal" || cont.eventSyntax.nominal.kind !== "activity" ||
          valence.instructionActions || sign.synsem.head.method || sign.synsem.head.dose ||
          !alignedSequence && (typeof link === "number" || soleSequenceLink(starts[link.span.start]) !== link)) return;
      nominal = sign;
      continue;
    }
    if (sign.type === "method-sign") method = sign;
    const frames = valence.instructionActions, directives = valence.instructionDirectives;
    if (frames?.length !== 1 || directives?.length !== 1 || !sameCertified(directives[0].frame, frames[0]) ||
        directives[0].dependent || directives[0].complementRelation || directives[0].unresolvedCoordinationTail ||
        valence.instructionCondition || valence.instructionReferences || cont.coordinationMarker ||
        frames[0].span.start !== sign.tokens[0].sourceStart || successor && !sameCertified(successor, frames[0])) return;
    if (selectedDirectiveClosure(sign).heads[0] !== directives[0]) return;
    for (const arg of frames[0].args) if (!arg.span || arg.span.start < frames[0].span.start) return;
    successor = frames[0];
  }
  if (nominal && (!method || method.span.end !== nominal.span.end || !method.synsem.head.method ||
      !successor || !selectedActionOwnsMethod(successor, method.synsem.head.method))) return;
  return successor;
}

/** An interior daughter still owes its governor an argument. The
 * following head is independent. Without an intervening marker it may
 * participate in a wider attachment once its selected arguments close. */
function bindArgumentSuccessor(context: HpsgClauseContext, start: number, end: number,
  origin: AdviceFrame, extent?: ArgumentExtent, firstTime?: number, inside?: ReadonlyMap<number, number>): void {
  const bounds = context.clinicalCache.argumentSuccessors ??= new Map();
  const dependency = { origin, extent };
  let current = start;
  if (inside && firstTime !== undefined) {
    // The Amount and its optional Route require the local Method.
    const measure = { origin, extent, localEnd: firstTime };
    for (; current < firstTime; current++) bounds.set(current, measure);
  }
  for (; current < end; current++) {
    const localEnd = inside?.get(current);
    bounds.set(current, localEnd === undefined ? dependency : { origin, extent, localEnd });
  }
}

/** Every reading of the delimiter reaches the same sequence edge. */
function alignedSequenceLink(starts: LexicalBoundaries, end: number): HpsgSign | undefined {
  let link: HpsgSign | undefined;
  for (const { sign: edge } of starts[end] ?? []) {
    if (edge?.type === "event-coordinator-sign") continue;
    if (!edge || edge.type !== "connector-sign" || edge.synsem.cont.coordinationMarker ||
        edge.synsem.cont.instructionRelationMarkers?.length !== 1 ||
        edge.synsem.cont.instructionRelationMarkers[0].kind !== AdviceRelation.Then || link) return;
    link = edge;
  }
  if (!link) return;
  // A shorter Event coordinator can consume part of a delimiter only
  // if the remaining connector still selects the same next position.
  for (const { sign: edge } of starts[end] ?? []) {
    if (edge && edge !== link && soleSequenceLink(starts[edge.span.end])?.span.end !== link.span.end) return;
  }
  return link;
}

function selectsFinalArgument(sign: HpsgSign): boolean {
  const frame = sign.synsem.valence.instructionActions?.[0];
  return !!frame && frame.span.start === sign.tokens[0].sourceStart &&
    frame.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
    !sign.synsem.head.dose && !sign.synsem.head.method && !sign.warnings?.length &&
    frame.args.some(arg => arg.span?.end === frame.span.end);
}

/** Every lexical reading of this head needs the same final argument.
 * It cannot license an interior complement attached to the next actual
 * head first: the two heads would then have to meet with this argument
 * still outside the earlier daughter. Keep all readings of the argument
 * itself, all associations containing its head, and every competing path. */
function bindArgumentExtent(context: HpsgClauseContext, sign: HpsgSign,
  starts: LexicalBoundaries, ends: LexicalBoundaries): void {
  const frame = sign.synsem.valence.instructionActions![0];
  const { start, end } = sign.span;

  const link = alignedSequenceLink(starts, end);
  if (!link) return;
  // A shorter Event coordinator can precede the same overt sequence
  // marker. Its nominal reading is relevant only with an Event head.
  const indication = context.clinicalCache.indicationSuccessor;
  const direct = independentSuccessor(starts, link);
  const next = direct ?? (indication && independentSuccessor(starts, link, true));
  if (!next || selectedActionOrigin(next) === selectedActionOrigin(frame)) return;
  for (const { sign: part } of starts[start] ?? []) {
    if (!part || part.synsem.valence.instructionActions?.length !== 1 ||
        part.synsem.valence.instructionActions[0] !== frame || part.span.end > end ||
        part.synsem.head.dose || part.synsem.valence.instructionCondition || part.synsem.nonlocal?.scopeRequirements?.length) return;
    const closure = selectedDirectiveClosure(part);
    if (closure.heads.length !== 1 || closure.heads[0].frame !== frame || closure.closed !== (part.span.end === end)) return;
  }
  let dependent: HpsgSign | undefined;
  for (let i = start + 1; i < end; i++) {
    for (const { sign: entry } of ends[i] ?? []) if (!entry || entry.span.start < start) return;
    for (const { sign: entry } of starts[i] ?? []) {
      // A Manner can project its owner's Action without projecting
      // the directive head. Its only incoming selector is still the
      // original head. Keep both the whole sign and the local join.
      const manner = entry?.synsem.valence.instructionManners;
      if (entry && manner?.length === 1 && entry.type === "instruction-sign" &&
          entry.span.end === end && !entry.warnings?.length && !entry.synsem.nonlocal?.scopeRequirements?.length &&
          !entry.synsem.valence.instructionDirectives && !entry.synsem.head.dose && !entry.synsem.head.method &&
          !entry.synsem.head.schedule && !entry.synsem.valence.site &&
          entry.synsem.valence.instructionActions?.length === 1 && entry.synsem.valence.instructionActions[0] === frame &&
          frame.args.length === 1 && frame.args[0].role === AdviceArgumentRole.Manner &&
          frame.args[0].span?.start === entry.tokens[0].sourceStart &&
          manner[0].frame === frame && manner[0].argument === frame.args[0] &&
          entry.synsem.valence.instructions?.length === 1 && entry.synsem.valence.instructions[0] === manner[0].instruction) {
        if (dependent) return;
        dependent = entry;
        continue;
      }
      if (!entry || entry.span.end > end || entry.synsem.valence.instructionActions?.length ||
          entry.synsem.head.dose || entry.synsem.head.method || entry.synsem.valence.instructionCondition ||
          entry.synsem.nonlocal?.scopeRequirements?.length) return;
    }
  }
  // The first procedure is already selected on every entrance to
  // this edge. A separately built second procedure keeps that same
  // predecessor, even before it has combined with the first one.
  if (indication && !link.synsem.cont.instructionRelationMarkers![0].implicit &&
      next.span.end < indication.range.start && sameProcedureSite(frame, next)) {
    for (const { sign: reading } of starts[link.span.end] ?? []) {
      if (reading?.type !== "instruction-sign" || reading.synsem.valence.instructionActions?.[0] !== next) continue;
      const cut = closedProcedure(context, reading) ? reading.span.end :
        selectedSiteEnd(context, reading, next, starts, ends, false);
      if (cut === undefined) continue;
      // A separate Count and its period can realize the same complete
      // recurrence. All of its lexical entrances must still be local.
      for (const { sign: cadence } of starts[cut] ?? []) {
        if (cadence?.type === "schedule-sign" && cadence.span.end === indication.start &&
            completeCadence(cadence, starts)) indication.procedure = selectedActionOrigin(next);
      }
    }
  }
  if (!direct) return;
  if (dependent && start === 0 && link.synsem.cont.instructionRelationMarkers![0].implicit &&
      frame.force === AdviceForce.Sequence && !frame.modality && !frame.polarity &&
      frameActionDefinition(frame, context.options)?.procedural)
    bindPrecedingDirective(context, starts, frame, dependent, link, next);
  if (dependent) (context.clinicalCache.leftDependentFragments ??= new Set()).add(dependent);
  bindArgumentSuccessor(context, start + 1, end, selectedActionOrigin(next));
}

/** Both the intrinsic directive and its explicit Manner can precede
 * the very same measured preparation. Their complete, admitted forms
 * carry the incoming relation through the original Action. Only share
 * an independent continuation when both projections survive. */
function bindPrecedingDirective(context: HpsgClauseContext, starts: LexicalBoundaries,
  previous: AdviceFrame, dependent: HpsgSign, link: HpsgSign, next: AdviceFrame): void {
  const roots = starts[0]!, head = link.span.end;
  let full: HpsgSign | undefined;
  for (const { sign } of starts[head] ?? []) {
    if (!sign || sign.type !== "instruction-sign" || sign.synsem.head.method ||
        sign.synsem.head.schedule || sign.synsem.valence.prn) return;
    if (!sign.synsem.head.dose) continue;
    if (full || sign.synsem.head.dose.actionBinding?.frame !== next ||
        sign.synsem.head.dose.actionBinding.preparation !== "amount" ||
        sign.tokens[sign.tokens.length - 1].sourceEnd !== next.span.end) return;
    full = sign;
  }
  if (!full) return;
  const amount = full.synsem.head.dose!.actionBinding!;
  const end = full.span.end, marker = soleSequenceLink(starts[end]);
  if (!marker?.synsem.cont.instructionRelationMarkers![0].implicit) return;
  const following = independentSuccessor(starts, marker);
  if (!following || following.polarity || following.modality || following.force !== AdviceForce.Sequence) return;
  const incoming = link.synsem.cont.instructionRelationMarkers![0], boundary = marker.synsem.cont.instructionRelationMarkers![0];
  const manner = dependent.synsem.valence.instructionManners![0];
  let seen = roots.length;
  const witnesses = new Map<number, { sign?: HpsgSign }[]>();
  // Match each live directive with its identical projection across
  // the delimiter. Recheck the entries on replacement. A different
  // bound Manner or other local reading needs its own continuation.
  let scanned = 0;
  const fronts: { sign?: HpsgSign }[] = [];
  const paired = new Map<HpsgSign, { entry: { sign?: HpsgSign }; sign: HpsgSign }>();
  function selectedFronts(): boolean {
    for (; scanned < roots.length; scanned++) {
      const entry = roots[scanned];
      if (entry.sign?.span.end === head || entry.sign?.span.end === link.span.start) fronts.push(entry);
    }
    let intrinsic = false, explicit = false;
    for (const { sign } of fronts) {
      if (!sign) return false;
      if (sign.span.end !== link.span.start) continue;
      const v = sign.synsem.valence;
      if (v.instructionActions?.length !== 1 || v.instructionActions[0] !== previous ||
          sign.synsem.head.dose || sign.synsem.head.schedule || sign.synsem.head.method || v.prn ||
          sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length || v.instructionCondition ||
          v.instructionReferences || sign.synsem.cont.utterance || sign.synsem.cont.instructionRelationMarkers ||
          sign.consumedTokenIndices.length !== link.span.start) return false;
      const selected = v.instructionManners;
      if (!selected) intrinsic = true;
      else if (selected.length === 1 && selected[0].frame === previous && selected[0].argument === manner.argument)
        explicit = true;
      else return false;
      const match = paired.get(sign);
      if (match && match.entry.sign === match.sign) continue;
      let found = false;
      for (const entry of fronts) {
        const marked = entry.sign;
        if (marked?.span.end !== head || marked.type !== "head-marker-phrase" || marked.warnings?.length ||
            marked.consumedTokenIndices.length !== head || marked.score !== sign.score + link.score + 1 ||
            marked.evidence.length !== sign.evidence.length + link.evidence.length + 1 ||
            marked.synsem.cont.instructionRelationMarkers?.[0] !== incoming ||
            marked.synsem.valence.instructionActions?.[0] !== previous ||
            !equalStructuredValues(marked.synsem.nonlocal ?? {}, sign.synsem.nonlocal ?? {}) ||
            !equalStructuredValues(marked.synsem.head, sign.synsem.head) ||
            !equalStructuredValues(marked.synsem.valence, sign.synsem.valence) ||
            !equalStructuredValues(marked.synsem.cont,
              { ...sign.synsem.cont, instructionRelationMarkers: [incoming] })) continue;
        paired.set(sign, { entry, sign: marked });
        found = true;
        break;
      }
      if (!found) return false;
    }
    return intrinsic && explicit;
  }
  function joinedFront(a: HpsgSynsem, actions: readonly AdviceFrame[], at: number): boolean {
    // Store live chart entries only. Recheck the argument and both
    // endpoints after any higher-scoring replacement of an entry.
    for (; seen < roots.length; seen++) {
      const item = roots[seen].sign;
      if (!item || item.span.end < end || item.synsem.cont.utterance || !item.synsem.head.dose) continue;
      const stop = item.tokens[item.tokens.length - 1].sourceEnd;
      const list = witnesses.get(stop);
      if (list) list.push(roots[seen]);
      else witnesses.set(stop, [roots[seen]]);
    }
    let intrinsic = false, explicit = false;
    const entries = witnesses.get(at);
    if (!entries) return false;
    witness: for (const entry of entries) {
      const item = entry.sign;
      if (!item || item.warnings?.length || item.tokens[item.tokens.length - 1].sourceEnd !== at) continue;
      const s = item.synsem;
      if (s.cont.utterance ||
          s.head.dose !== a.head.dose || s.head.method !== a.head.method ||
          s.valence.instructionCondition || s.nonlocal?.scopeRequirements?.length ||
          s.valence.instructionActions?.length !== actions.length + 1 || s.valence.instructionActions[0] !== previous ||
          s.cont.instructionRelations?.length !== actions.length) continue;
      for (let i = 0; i < actions.length; i++)
        if (s.valence.instructionActions[i + 1] !== actions[i]) continue witness;
      if (!equalStructuredValues(s.valence.site, a.valence.site) ||
          !equalStructuredValues(s.head.schedule, a.head.schedule) ||
          !equalStructuredValues(s.valence.prn, a.valence.prn) ||
          !equalStructuredValues(s.valence.temporal, a.valence.temporal)) continue;
      for (let i = 1; i < actions.length; i++)
        if (!equalStructuredValues(s.cont.instructionRelations[i], a.cont.instructionRelations?.[i - 1])) continue witness;
      const edge = s.cont.instructionRelations[0];
      if (!edge.implicit || edge.from.action !== previous || edge.to.action !== next ||
          !equalStructuredValues(edge.sourceRange, incoming.sourceRange)) continue;
      const selected = s.valence.instructionManners;
      if (!selected) intrinsic = true;
      else if (selected.length === 1 && selected[0].frame === previous && selected[0].argument === manner.argument)
        explicit = true;
      if (intrinsic && explicit) return true;
    }
    return false;
  }
  const terminal = soleSequenceLink(starts[context.limit - 1]);
  const finalLink = terminal?.synsem.cont.instructionRelationMarkers![0].implicit ? terminal : undefined;
  const selected = full.synsem;
  context.clinicalCache.coveredTransfer = Object.assign((left: HpsgSign, right: HpsgSign) => {
    // The sole implicit terminal extends only the last authored
    // member. Keep the open tail available for the leading directive
    // and close it there. Both Manner readings must already attach
    // to the same preparation, with its next Action still selected.
    if (finalLink && left.span.start === head && left.span.end > end && right.span.end === context.limit &&
        (right === finalLink || right.synsem.cont.utterance) && !right.warnings?.length && !left.warnings?.length &&
        left.consumedTokenIndices.length === left.span.end - head &&
        right.consumedTokenIndices.length === context.limit - right.span.start) {
      const body = left.synsem.cont.utterance, first = body?.members[0]?.synsem ?? left.synsem;
      const actions = first.valence.instructionActions, edge = first.cont.instructionRelations?.[0];
      const tail = right.synsem.cont.utterance;
      if (!body?.pending && !body?.mealPattern && !body?.members[0].choice && !body?.members[0].allowance &&
          !tail?.pending?.condition && !tail?.mealPattern && !left.synsem.nonlocal?.scopeRequirements?.length &&
          actions?.[0] === next && actions[1] === following && edge?.implicit &&
          edge.from.action === next && edge.to.action === following &&
          equalStructuredValues(edge.sourceRange, boundary.sourceRange) &&
          !first.valence.instructionCondition && !first.valence.instructionReferences &&
          !first.nonlocal?.scopeRequirements?.length && !right.synsem.nonlocal?.scopeRequirements?.length &&
          selectedFronts() && joinedFront(selected, selected.valence.instructionActions!, next.span.end)) {
        for (const item of first.valence.instructionAmounts ?? []) if (item.dose.actionBinding === amount) return true;
      }
    }
    // A leading delimiter can also enter on its governing directive.
    // The right daughter must already carry the selected preparation
    // and actual outgoing dependency. Any uncertain edge stays open.
    if (left === link) {
      const body = right.synsem.cont.utterance, first = body?.members[0];
      if (!body || body.pending || body.mealPattern || !first || first.choice || first.allowance ||
          first.phase || first.daughters || first.sourceRange.start !== next.span.start ||
          right.warnings?.length || right.synsem.nonlocal?.scopeRequirements?.length) return false;
      const s = first.synsem, actions = s.valence.instructionActions, edge = s.cont.instructionRelations?.[0];
      if (!actions || actions[0] !== next || s.valence.instructionCondition || s.valence.instructionReferences ||
          s.nonlocal?.scopeRequirements?.length || s.cont.instructionRelationMarkers?.length) return false;
      let measured = false;
      for (const item of s.valence.instructionAmounts ?? []) if (item.dose.actionBinding === amount) {
        measured = true;
        break;
      }
      if (!measured) return false;
      if (actions.length > 1) {
        if (actions[1] !== following || !edge?.implicit || edge.from.action !== next || edge.to.action !== following ||
            !equalStructuredValues(edge.sourceRange, boundary.sourceRange)) return false;
      } else if (s.head.dose?.actionBinding !== amount || body.members[1]?.synsem.valence.instructionActions?.[0] !== following ||
          !equalStructuredValues(body.links[0]?.sourceRange, boundary.sourceRange)) return false;
      return selectedFronts();
    }
    const localAmount = left.span.start === head;
    if (!localAmount && left.span.start !== 0 || left.synsem.cont.utterance ||
        left.warnings?.length || right.warnings?.length) return false;
    const tail = right.synsem.cont.utterance;
    if (!tail || tail.mealPattern || !tail.links.length) return false;
    // The same preparation can still stand on the left or have
    // entered the first member of a larger right daughter. In either
    // case require its exact boundary and an independent successor.
    const a = localAmount ? left.synsem : tail.members[0].synsem;
    const actions = a.valence.instructionActions;
    if (a.head.dose?.actionBinding !== amount || !actions || actions[0] !== next) return false;
    if (localAmount) {
      if (actions.length !== 1 || left.span.end !== end || !tail.pending?.implicit || tail.pending.kind !== "independent" ||
          !equalStructuredValues(tail.pending.sourceRange, boundary.sourceRange) ||
          tail.members[0].synsem.valence.instructionActions?.[0] !== following) return false;
    } else {
      const local = left.synsem;
      if (left.span.end !== head && left.span.end !== link.span.start ||
          local.valence.instructionActions?.length !== 1 || local.valence.instructionActions[0] !== previous ||
          local.head.method || local.head.dose || local.head.schedule || local.valence.prn ||
          local.valence.instructionCondition || local.valence.instructionReferences ||
          local.nonlocal?.scopeRequirements?.length) return false;
      if (tail.pending ? left.span.end !== link.span.start || !tail.pending.implicit ||
          !equalStructuredValues(tail.pending.sourceRange, incoming.sourceRange) :
          left.span.end !== head || local.cont.instructionRelationMarkers?.[0] !== incoming) return false;
      if (actions.length === 1) {
        if (tail.members[1]?.synsem.valence.instructionActions?.[0] !== following ||
            !equalStructuredValues(tail.links[0].sourceRange, boundary.sourceRange)) return false;
      } else {
        const edge = a.cont.instructionRelations?.[0];
        if (!edge?.implicit || edge.from.action !== next || edge.to.action !== following ||
            actions[1] !== following || !equalStructuredValues(edge.sourceRange, boundary.sourceRange)) return false;
      }
    }
    // The continuation must carry a separately measured Action beyond
    // the next procedure. Keep a single recipient open. It can still
    // absorb the procedure or change ownership of its Amount.
    let separate = false;
    for (let i = 0; i < tail.members.length; i++) {
      const member = tail.members[i], { head, valence } = member.synsem;
      if (member.choice || valence.instructionCondition || valence.instructionReferences) return false;
      const owned = head.dose?.actionBinding;
      if (owned && !owned.preparation && !owned.administration && head.method?.sourceRange &&
          !head.method.doseReference && selectedActionOwnsMethod(owned.frame, head.method) &&
          head.method.sourceRange.start >= following.span.end && owned.argument.span &&
          owned.argument.span.start >= head.method.sourceRange.end && owned.argument.span.end <= member.sourceRange.end)
        separate = true;
    }
    if (!separate || actions.length === 1 && (a.head.method || a.head.schedule || a.valence.prn) ||
        a.valence.instructionCondition || a.valence.instructionReferences || a.cont.eventSelections ||
        a.cont.coordinationMarker || a.cont.instructionRelationMarkers?.length ||
        a.nonlocal?.scopeRequirements?.length || right.synsem.nonlocal?.scopeRequirements?.length) return false;
    return joinedFront(a, actions, localAmount ? next.span.end : tail.members[0].sourceRange.end);
  }, { sources: [roots] });
}

/** Every nominal projection must retain the coded argument of this
 * exact Action. For a detached Site, require its own entrance at the
 * first token. An overt head can already own the nominal modifiers. */
function selectedSiteEnd(context: HpsgClauseContext, head: HpsgSign, action: AdviceFrame,
  starts: LexicalBoundaries, ends: LexicalBoundaries, initial: boolean): number | undefined {
  const { start, end } = head.span, arg = action.args[0];
  if (action.args.length !== 1 || arg.role !== AdviceArgumentRole.Site ||
      !arg.coding?.code || !arg.span || arg.span.start !== context.tokens[end]?.sourceStart ||
      arg.span.end !== action.span.end || head.synsem.head.method || head.synsem.head.dose ||
      action.force !== AdviceForce.Sequence || action.polarity || action.modality) return;
  let complete = false, cut = end;
  while (cut < context.limit && context.tokens[cut].sourceEnd <= action.span.end) cut++;
  if (cut === end || context.tokens[cut - 1].sourceEnd !== action.span.end) return;
  for (let i = end; i < cut; i++) {
    for (const { sign } of ends[i] ?? []) if (!sign || sign.span.start < start) return;
    for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > cut || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length)
        return;
      if (sign.type === "event-modifier-sign") continue;
      const site = sign.synsem.valence.site;
      if (sign.type !== "site-sign" || !site || site.actionOwner || site.administrationOwner ||
          site.treatmentLocus || site.coordination || site.restrictions?.length || site.locativeGovernor ||
          site.coding?.code !== arg.coding.code || site.coding.system !== arg.coding.system ||
          site.range?.end !== arg.span.end || site.range.start !== sign.tokens[0].sourceStart) return;
      if (!initial || i === end) complete = true;
    }
  }
  return complete ? cut : undefined;
}

/** A lexical instruction can stop short of its required Site even
 * when there is no full instruction sibling. Require the same Method
 * and Action at every verbal entrance and the same Site throughout. */
function bindOpenSiteExtent(context: HpsgClauseContext, head: HpsgSign,
  starts: LexicalBoundaries, ends: LexicalBoundaries): void {
  const { start, end } = head.span;
  const action = head.synsem.valence.instructionActions?.[0];
  if (!action || !start || action.args.length !== 1 || action.args[0].role !== AdviceArgumentRole.Site) return;
  const incoming = soleSequenceLink(ends[start]);
  if (!incoming || soleSequenceLink(starts[incoming.span.start]) !== incoming ||
      independentSuccessor(starts, incoming) !== action) return;
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.span.end !== end || sign.synsem.head.dose || sign.synsem.head.schedule ||
        sign.synsem.valence.prn || sign.synsem.valence.site) return;
  }
  const cut = selectedSiteEnd(context, head, action, starts, ends, true);
  if (cut === undefined) return;
  const link = soleSequenceLink(starts[cut]);
  if (!link) return;
  const next = independentSuccessor(starts, link);
  if (!next || selectedActionOrigin(next) === selectedActionOrigin(action)) return;
  bindArgumentSuccessor(context, end, cut, selectedActionOrigin(next));
}

/** Every reading after this link selects one Method and its own exact
 * Amount. An open reference or competing argument gives no witness. */
function measuredSuccessor(starts: LexicalBoundaries, marker: HpsgSign): AdviceFrame | undefined {
  if (!marker.synsem.cont.instructionRelationMarkers?.[0]?.implicit) return;
  return selectedMeasuredAction(starts, marker);
}

function selectedMeasuredAction(starts: LexicalBoundaries, marker: HpsgSign): AdviceFrame | undefined {
  const successor = independentSuccessor(starts, marker);
  if (successor && selectedMeasure(starts, marker, successor)) return selectedActionOrigin(successor);
}

function selectedMeasure(starts: LexicalBoundaries, marker: HpsgSign, successor: AdviceFrame): HpsgSign | undefined {
  if (successor.force !== AdviceForce.Sequence || successor.polarity || successor.modality) return;
  const heads = starts[marker.span.end], head = heads?.[0].sign;
  if (heads?.length !== 1 || !head || head.type !== "method-sign" || !head.synsem.head.method ||
      !selectedActionOwnsMethod(successor, head.synsem.head.method) || head.synsem.head.method.doseReference ||
      head.synsem.head.method.requiresPreparation) return;
  const amounts = starts[head.span.end], dose = amounts?.[0].sign;
  const binding = dose?.synsem.head.dose?.actionBinding;
  if (amounts?.length !== 1 || !dose || !binding || binding.frame !== successor || binding.preparation ||
      binding.administration || binding.argument.role !== AdviceArgumentRole.Amount ||
      binding.argument.span?.start !== dose.tokens[0].sourceStart ||
      binding.argument.span.end !== dose.tokens[dose.tokens.length - 1].sourceEnd) return;
  return dose;
}

/** A disjunction inside a governed weekday list cannot connect two
 * Actions. Require that complete list to close the measured successor,
 * beyond its selected Times and before the next source boundary. */
function weekdayChoiceExtent(context: HpsgClauseContext, starts: LexicalBoundaries,
  owner: AdviceFrame, first: number) {
  let timeEnd = 0;
  for (const arg of owner.args) if (arg.role === AdviceArgumentRole.Time && arg.span)
    timeEnd = Math.max(timeEnd, arg.span.end);
  if (!timeEnd || timeEnd >= owner.span.end) return;
  let start = first;
  while (start < context.limit && context.tokens[start].sourceEnd <= timeEnd) start++;
  if (start === first || context.tokens[start - 1].sourceEnd !== timeEnd) return;
  let end = start;
  while (end < context.limit && context.tokens[end].sourceEnd <= owner.span.end) end++;
  if (end === start || context.tokens[end - 1].sourceEnd !== owner.span.end) return;
  const links: TextRange[] = [];
  const days = measuredWeekdayComplement(starts, start, end, { tokens: context.tokens, links });
  if (days && new Set(days).size === days.length) return { start, end, days, links };
}

/** A local indication followed by an independent, explicitly measured
 * head has a fixed source on both sides of the boundary. Retain all
 * local readings. A competing guard, reference or alternative keeps
 * the ordinary full-source decision. */
function independentIndication(context: HpsgClauseContext, starts: LexicalBoundaries,
  sign: HpsgSign, marker: HpsgSign) {
  const prn = sign.synsem.valence.prn, range = prn?.sourceRange;
  if (!range || !prn.enabled || prn.conditional || prn.reasonText || prn.reasons || prn.lookupRequest ||
      range.start !== sign.tokens[0].sourceStart || range.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  const successor = measuredSuccessor(starts, marker);
  if (!successor) return;
  let choice: ReturnType<typeof weekdayChoiceExtent> = undefined;
  for (const entries of starts) for (const { sign: reading } of entries ?? []) {
    if (!reading || reading.warnings?.length || reading.type === "guard-marker-sign") return;
    const { valence, cont, nonlocal } = reading.synsem;
    if (valence.prn && reading !== sign || valence.instructionReferences || valence.instructionCondition ||
        valence.instructionConditionAntecedents || cont.condition || cont.guard || cont.regimenAdjustment ||
        nonlocal?.scopeRequirements?.length) return;
    if (cont.coordinationMarker?.coordination === "disjunction") {
      choice ??= weekdayChoiceExtent(context, starts, successor, marker.span.end);
      if (!choice || reading.span.start < choice.start || reading.span.end >= choice.end) return;
    }
  }
  context.clinicalCache.indicationSuccessor = { owner: successor, range, start: sign.span.start };
}

/** An abutting command may attach farther left once its own selected
 * arguments are complete. Its clinical readings need not be identical:
 * the shortest open dependency is a lower bound for all of them. */
function earliestArgumentEnd(context: HpsgClauseContext, starts: LexicalBoundaries, start: number,
  owner: AdviceFrame): ArgumentExtent | undefined {
  let end = start;
  while (end < context.limit && context.tokens[end].sourceStart < owner.span.end) end++;
  if (end <= start || context.tokens[end - 1].sourceEnd !== owner.span.end) return;
  if (end === context.limit) return { end };
  const readings = starts[end];
  if (!readings?.length) return;
  const link = alignedSequenceLink(starts, end);
  if (link) {
    if (end + 1 === context.limit && link.synsem.cont.instructionRelationMarkers![0].implicit) return { end };
    // An independent directive starts a new argument domain. The
    // preceding head must still complete its own final argument.
    const next = independentSuccessor(starts, link);
    if (next && selectedActionOrigin(next) !== selectedActionOrigin(owner)) {
      // A bare measured successor followed by an independent cadence
      // must retain that local recurrence. An earlier dependent cannot
      // take the unfinished measure across both intervening heads.
      const dose = next.args.length === 1 && selectedMeasure(starts, link, next);
      if (dose && dose.tokens[dose.tokens.length - 1].sourceEnd === next.span.end) {
        const boundary = dose.span.end;
        for (const { sign } of starts[boundary] ?? []) {
          if (sign?.type === "schedule-sign" && completeCadence(sign, starts, true) &&
              (sign.span.end === context.limit || sign.span.end + 1 === context.limit &&
                soleSequenceLink(starts[sign.span.end])?.synsem.cont.instructionRelationMarkers?.[0]?.implicit))
            return { end, cadence: { origin: selectedActionOrigin(next), start: boundary, end: sign.span.end } };
        }
      }
      return { end };
    }
  }
  let earliest = context.limit;
  for (const { sign } of readings) {
    if (sign?.type !== "medication-guard-phrase" || !sign.synsem.valence.instructionCondition?.clinicalCondition) return;
    if (sign.span.end < earliest) earliest = sign.span.end;
  }
  return { end: earliest };
}

/** An Action may select a sequence of Times and carry their shared
 * modifier beyond the last individual argument. An interior fragment
 * cannot enter the following independent command and still meet the
 * original owner. Keep the independent connector itself on either side.
 * A second entrance, another head or a competing scope leaves it open. */
function bindTimedArgumentExtent(context: HpsgClauseContext, successor: HpsgSign,
  starts: LexicalBoundaries, ends: LexicalBoundaries, observed = false): void {
  const after = successor.span.start;
  // The final selected weekday can abut the withholding verb.
  // It closes the measured Time and never supplies a relation marker.
  let marker: HpsgSign | undefined, lastDay: HpsgSign | undefined;
  for (const { sign } of ends[after] ?? []) {
    if (sign?.type === "schedule-sign" && sign.synsem.head.schedule?.dayOfWeek?.length === 1 &&
        ends[after]?.length === 1 && successor.synsem.valence.instructionWithholding?.length === 1) {
      lastDay = sign;
      continue;
    }
    if (sign?.type === "event-coordinator-sign") continue;
    const links = sign?.synsem.cont.instructionRelationMarkers;
    if (marker || sign?.type !== "connector-sign" || links?.length !== 1 ||
        !links[0].implicit || links[0].kind !== AdviceRelation.Then) return;
    marker = sign;
  }
  const prior = marker ?? lastDay;
  if (!prior) return;
  const end = marker?.span.start ?? after;
  if (marker) for (const { sign } of starts[end] ?? []) {
    if (sign !== marker && (sign?.type !== "event-coordinator-sign" || sign.span.end !== after)) return;
  }
  const next = independentSuccessor(starts, prior);
  if (!next || next.polarity || next.modality || next.force !== AdviceForce.Sequence) return;

  // Traverse the admitted lexical alternatives up to the first
  // possible governor. An unselected Event nominal needs a head on
  // the left, which cannot cross an independent sequence boundary.
  let amount: HpsgSign | undefined, site: HpsgSign | undefined;
  let form: HpsgSign | undefined, route: HpsgSign | undefined;
  for (let start = end - 1; start >= 0; start--) {
    let method: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) {
      if (!sign || sign.warnings?.length || sign.span.end > end) return;
      const { head, valence, cont, nonlocal } = sign.synsem;
      if (head.route && (!head.method?.sourceRange || !equalStructuredValues(head.route.sourceRange, head.method.sourceRange))) {
        if (head.method || !head.route.sourceRange || head.route.sourceRange.start !== sign.tokens[0].sourceStart ||
            head.route.sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
            head.route.attachmentClass === "procedure" || head.route.sourceRanges) return;
        if (sign.type === "phrase-sign" && head.route.productFormKey && !form) form = sign;
        else if (sign.type === "route-sign" && !head.route.productFormKey && !route) route = sign;
        else return;
      }
      if (valence.prn || valence.instructionCondition ||
          valence.instructionReferences || cont.condition || cont.guard || cont.clinicalAdjunct ||
          cont.instructionRelationMarkers?.length || nonlocal?.scopeRequirements?.length) return;
      if (head.dose) {
        if (amount || sign.type !== "dose-sign" || !head.dose.actionBinding) return;
        amount = sign;
      }
      if (valence.site) {
        if (sign.type !== "site-sign" || valence.site.coordination || valence.site.restrictions?.length ||
            site && (sign.span.end !== site.span.end || sign.span.start >= site.span.start ||
              !equalStructuredValues(valence.site.coding, site.synsem.valence.site?.coding) ||
              !equalStructuredValues(valence.site.range, site.synsem.valence.site?.range) ||
              !equalStructuredValues(valence.site.lookupRequest, site.synsem.valence.site?.lookupRequest))) return;
        site = sign;
      }
      if (sign.type === "method-sign") {
        if (method) return;
        method = sign;
      } else if (head.method || valence.instructionActions || valence.instructions ||
          valence.patientInstruction || valence.opaqueInstruction) return;
    }
    if (!method) continue;
    const actions = method.synsem.valence.instructionActions, head = method.synsem.head.method;
    if (!head?.sourceRange || actions?.length !== 1 || !selectedActionOwnsMethod(actions[0], head)) return;
    const frame = actions[0], directive = selectedDirectiveClosure(method);
    if (!frame.args.length || frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence ||
        frame.span.start !== method.tokens[0].sourceStart || frame.span.end !== context.tokens[end - 1].sourceEnd ||
        directive.heads.length !== 1 || directive.heads[0].frame !== frame || directive.heads[0].dependent ||
        directive.heads[0].complementRelation || directive.heads[0].unresolvedCoordinationTail ||
        selectedActionOrigin(frame) === selectedActionOrigin(next)) return;
    // A measured or located Method first has to consume that local
    // argument. Verify the Amount or Site and its possible competing
    // entrances before determining the extent of the Time arguments.
    // A Route can be a homograph of the product form inside the
    // Amount, or an overt complement immediately after it. A Site
    // inside that complement remains available to the local chart.
    if (route || form) {
      const code = method.synsem.head.route?.code;
      if (!amount || !code ||
          form && (form.span.start <= amount.span.start || form.span.end !== amount.span.end ||
            form.synsem.head.route?.code !== code) ||
          route && (route.span.start !== amount.span.end || route.synsem.head.route?.code !== code)) return;
      if (route && site && site.span.start > route.span.start && site.span.end <= route.span.end) site = undefined;
    }
    if (amount && site) return;
    const local = amount ?? site;
    if (local && local.span.start !== method.span.end) return;
    const first = route?.span.end ?? local?.span.end ?? method.span.end;
    let routed = false;
    let timed = false, bound = !local;
    for (const arg of frame.args) {
      const span = arg.span;
      if (!span || span.start < head.sourceRange.end || span.end > frame.span.end) return;
      if (arg.role === AdviceArgumentRole.Time) {
        if (span.start < context.tokens[first].sourceStart) return;
        timed = true;
      } else if (route && amount && !routed && arg.role === AdviceArgumentRole.Object) {
        // A provisional Object must be exhausted by the actual
        // Amount and Route. An intervening qualifier keeps it open.
        const measure = amount.synsem.head.dose!.actionBinding!.argument;
        const range = route.synsem.head.route!.sourceRange!;
        if (span.start !== measure.span?.start || span.end !== range.end ||
            !measure.quantity || arg.quantity && !equalStructuredValues(arg.quantity, measure.quantity) ||
            arg.authoredPhrase || arg.sourceId || arg.sourceExtensions?.length ||
            hasAdviceArgumentFacts({ ...arg, quantity: undefined }) ||
            context.state.input.slice(measure.span.end, range.start).trim()) return;
        routed = true;
      } else if (!bound && amount && arg.role === AdviceArgumentRole.Amount) {
        const binding = amount.synsem.head.dose!.actionBinding!;
        if (binding.frame !== frame || binding.argument !== arg || binding.preparation || binding.administration ||
            binding.nominal || span.start !== amount.tokens[0].sourceStart ||
            span.end !== amount.tokens[amount.tokens.length - 1].sourceEnd) return;
        bound = true;
      } else if (!bound && site && arg.role === AdviceArgumentRole.Site) {
        const target = site.synsem.valence.site!;
        const same = arg.coding?.code ? target.coding?.code === arg.coding.code && target.coding.system === arg.coding.system :
          !target.coding && arg.conceptId && target.lookupRequest?.canonical === arg.conceptId;
        if (!same ||
            !target.locativeGovernor || target.locativeGovernor !== arg.relation || target.actionOwner ||
            site.tokens[1]?.sourceStart !== span.start || site.tokens[site.tokens.length - 1].sourceEnd !== span.end) return;
        bound = true;
      } else return;
    }
    if (!bound || !timed || route && !routed) return;
    for (const { sign } of starts[start] ?? []) {
      if (sign !== method && (sign?.type !== "event-nominal-sign" || sign.span.end !== method.span.end)) return;
    }
    let entrance: HpsgSign | undefined, coordinator: HpsgSign | undefined;
    const initial = starts[0]?.[0].sign;
    // A complete procedural Site can itself border the measured
    // Action. Verify its actual owner and range before using that
    // boundary. An Event modifier alone cannot introduce an Action.
    let precedingSite: HpsgSign | undefined, qualified: HpsgSign | undefined;
    for (const { sign } of ends[start] ?? []) {
      // A separately timed Action may abut a new measured Method.
      // The terminal only nominates the boundary. The selected prior
      // member must still own a local Site and an independent cadence.
      if ((sign?.type === "prn-sign" || sign?.type === "schedule-sign") && amount &&
          next.predicate.semanticClass === "withhold-administration") {
        if (!qualified || sign.span.start < qualified.span.start) qualified = sign;
        continue;
      }
      if ((sign?.type === "site-sign" || sign?.type === "event-modifier-sign") &&
          initial?.synsem.head.method?.procedureHead && amount &&
          next.predicate.semanticClass === "withhold-administration" && (observed || canPlanNativeUnification(context.deps))) {
        if (sign.span.start === initial.span.end && sign.type === "site-sign") {
          if (precedingSite) return;
          precedingSite = sign;
        }
        else if (sign.span.start < initial.span.end) return;
        continue;
      }
      if (sign?.type === "event-coordinator-sign") {
        if (coordinator) return;
        coordinator = sign;
        continue;
      }
      const prior = sign?.synsem.cont.instructionRelationMarkers;
      if (sign?.type !== "connector-sign" || prior?.length !== 1 || prior[0].kind !== AdviceRelation.Then ||
          sign.synsem.cont.coordinationMarker?.coordination === "disjunction") return;
      if (prior[0].implicit) {
        if (entrance) return;
        entrance = sign;
      } else if (sign.synsem.cont.coordinationMarker) return;
    }
    for (let i = method.span.end; i <= end; i++)
      for (const { sign } of ends[i] ?? []) if (!sign || sign.span.start < start) return;
    const origin = selectedActionOrigin(next);
    // A coextensive Event coordinator cannot select a Method as a
    // Time nominal. Keep its ordinary chart entrances intact. Only the
    // complete measured extent below can use that independent boundary.
    const competing = qualified || lastDay || precedingSite || coordinator || entrance?.synsem.cont.coordinationMarker;
    // An independent marker separates the two governors. A Calendar
    // can instead abut the following head. In that case allow both
    // associations after the actual local dependencies close.
    const native = canPlanNativeUnification(context.deps);
    if (!qualified && amount && (!observed || canPlanNativeUnification(context.deps)) &&
        next.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.relation && arg.span)) {
      const requiredEnd = lastDay ? earliestArgumentEnd(context, starts, after, next) : undefined;
      if (marker || requiredEnd !== undefined) {
        // The ordinary chart and a complete measured member share the
        // same selected Event daughters. A nominal inside a governed
        // Time must meet its own head before it can take wider scope.
        const times = measuredEventComplements(context, starts, frame, first, end, origin);
        bindArgumentSuccessor(context, amount.span.start, end, origin, requiredEnd, first, times?.inside);
        // A terminal withholding head can select just a Calendar. Its
        // governor and nominal close inside that argument. Only the
        // complete measured choice can take the independent restriction,
        // with the delimiter attached to either daughter.
        if (!start && marker && native && !context.clinicalCache.measuredInterval &&
            next.args.length === 1 && next.args[0].relation === AdviceRelation.On &&
            successor.synsem.valence.instructionWithholding) {
          const actual = sourceTerminalRestriction(context, starts);
          if (actual?.time && actual.origin === origin && actual.boundary === marker &&
              actual.end > successor.span.end && starts[after]?.every(d => d.sign?.span.end === successor.span.end)) {
            const stop = actual.end, empty = emptyCalendarMarker(starts[successor.span.end], stop - 1);
            if (empty) context.clinicalCache.measuredInterval = {
              left: sign => sign === empty ? -1 : sign.span.start,
              right: sign => sign === empty ? -1 : sign.span.end,
              admits(a, b) {
                const left = a as number, right = b as number;
                if (left < 0 || right < 0) return false;
                if (right <= end || left >= stop) return true;
                if (left < end) return !left && (right === after || right >= stop);
                return right === stop || left <= after && right > stop;
              }
            };
          }
        }
        // The same measured sequence can begin the clause. Each
        // selected event belongs to this head, the whole coordinated
        // weekday modifier to the sequence, and the next command owns
        // its separate Time. No preceding instruction is required.
        if (!start && lastDay && native && times && requiredEnd && !context.clinicalCache.measuredOpening &&
            times.end < end && measuredWeekdayComplement(starts, times.end, end)) {
          // The empty homograph of a selected calendar governor
          // contributes no relation to the complete weekday list.
          const marker = emptyCalendarMarker(starts[times.end], times.end + 1);
          const empty = (sign: HpsgSign) => sign.type === "connector-sign" &&
            sign.span.start === times.end && sign.span.end === times.end + 1;
          context.clinicalCache.measuredInterval = {
            left: sign => marker && empty(sign) ? -1 : sign.span.start,
            right: sign => marker && empty(sign) ? -1 : sign.span.end,
            admits(a, b) {
              const start = a as number, stop = b as number;
              return start >= 0 && stop >= 0 && (!start || start >= end || stop <= end) &&
                measuredTimeInterval(start, stop, 0, first, times, end, true);
            }
          };
        }
      }
    } else if (native && !form && !route && !competing) {
      bindArgumentSuccessor(context, first, end, origin);
    }
    if (lastDay && !native && !observed && !qualified) return;
    if (qualified && (precedingSite || entrance || coordinator)) return;
    const previous = qualified ?? precedingSite ?? entrance;
    if (!amount || !previous?.span.start || precedingSite && (coordinator || entrance) ||
        coordinator && coordinator.span.start !== previous.span.start) return;
    const owner = qualified || precedingSite ? selectedMeasuredAction(starts, previous) : measuredSuccessor(starts, previous);
    if (!owner || owner !== selectedActionOrigin(frame)) return;
    const known = context.clinicalCache.measuredEntrance;
    if (known === undefined)
      context.clinicalCache.measuredEntrance = { previous, owner, following: origin,
        boundary: end, route: route ?? form };
    else if (known && (known.previous !== previous || known.owner !== owner || known.following !== origin ||
        known.boundary !== end || known.route !== (route ?? form))) context.clinicalCache.measuredEntrance = null;
    return;
  }
}

/** A neutral argument head can only reattach to a bare Site or
 * weekday Calendar. Any competing lexical entrance keeps every order. */
function argumentMarker(anchor: HpsgSign, relation: AdviceRelation, starts: LexicalBoundaries) {
  const siblings = starts[anchor.span.start];
  if (siblings?.length !== 2) return;
  const marker = siblings[siblings[0].sign === anchor ? 1 : 0].sign;
  const syntax = marker?.synsem.cont.eventSyntax;
  if (marker?.type !== "event-head-sign" || syntax?.kind !== "head" ||
      syntax.heads.length !== 1 || marker.span.end >= anchor.span.end) return;
  const head = syntax.heads[0];
  if (head.argumentRelation === relation && !head.relation && !head.quantity &&
      !head.cadence && !head.recurring && !head.nominalRelation && !head.unresolved) return marker;
}

/** An explicit Clock following this argument can itself expose a
 * shorter Clock. A subsequent coordination with a mandatory Amount
 * cannot complete a weekday Calendar for its stranded marker. */
function bindMeasuredClock(
  context: HpsgClauseContext, start: number, starts: LexicalBoundaries, ends: LexicalBoundaries
): void {
  const entries = starts[start];
  if (entries?.length !== 2) return;
  const full = entries[0].sign?.type === "schedule-sign" ? entries[0].sign : entries[1].sign;
  const clocks = full?.synsem.valence.temporal?.clocks;
  if (full?.type !== "schedule-sign" || full.warnings?.length || clocks?.length !== 1 ||
      clocks[0].arguments?.length !== 1 || clocks[0].arguments[0].relation !== AdviceRelation.On) return;
  const marker = argumentMarker(full, AdviceRelation.On, starts);
  if (!marker || ends[marker.span.end]?.length !== 1) return;
  const interior = starts[marker.span.end], bare = interior?.length === 1 && interior[0].sign;
  if (!bare || bare.type !== "schedule-sign" || bare.span.end !== full.span.end || bare.warnings?.length) return;
  const local = bare.synsem.valence.temporal?.clocks;
  if (local?.length !== 1 || local[0].arguments?.length !== 1 || local[0].arguments[0].relation ||
      !equalStructuredValues(local[0].values, clocks[0].values) ||
      !equalStructuredValues(local[0].sourceRange, clocks[0].arguments[0].span)) return;
  const links = starts[full.span.end];
  if (!links?.length) return;
  let connector: HpsgSign | undefined;
  for (const { sign } of links) {
    if (sign?.type === "event-coordinator-sign") continue;
    if (connector || sign?.type !== "connector-sign" || !sign.synsem.cont.coordinationMarker ||
        sign.synsem.cont.instructionRelationMarkers?.length) return;
    connector = sign;
  }
  if (!connector) return;
  for (const { sign } of links) if (sign?.span.end !== connector.span.end) return;
  const recipients = starts[connector.span.end];
  if (recipients?.length === 1 && recipients[0].sign?.type === "dose-sign" &&
      recipients[0].sign.synsem.head.dose)
    (context.clinicalCache.leftDependentFragments ??= new Set()).add(bare);
}

/** Inside a measured locative, only the bare Site can satisfy its
 * argument head or an article. Once a suffix has taken a schedule
 * neither can take it back. Prove that every entrance to the interior
 * is such a head or modifier. A second lexical path keeps all orders. */
function bindMeasuredLocative(
  context: HpsgClauseContext, site: HpsgSign, starts: LexicalBoundaries, ends: LexicalBoundaries
): void {
  const { start, end } = site.span, target = site.synsem.valence.site;
  const incoming = ends[start], anchors = starts[start];
  if (!target?.locativeGovernor || target.locativeGovernor === AdviceRelation.On ||
      !target.coding?.code || target.coordination || target.treatmentLocus || site.warnings?.length ||
      target.range?.end !== site.tokens[site.tokens.length - 1].sourceEnd ||
      incoming?.length !== 1 || anchors?.length !== 2) return;
  const dose = incoming[0].sign;
  if (dose?.type !== "dose-sign" || !dose.synsem.head.dose || dose.warnings?.length) return;
  const entries = starts[dose.span.start];
  if (entries?.length !== 1 || entries[0].sign !== dose) return;
  // The elapsed-nominal grammar also admits open Event daughters.
  if (prepareInstructionCandidates(context).governedElapsedNominals) return;
  const marker = argumentMarker(site, target.locativeGovernor, starts);
  if (!marker) return;
  for (let cut = start + 1; cut < end; cut++) {
    for (const { sign } of ends[cut] ?? []) {
      if (sign !== marker && (sign?.type !== "event-modifier-sign" ||
          sign.span.start < marker.span.end || sign.synsem.cont.eventSyntax?.kind !== "modifier")) return;
    }
  }
  (context.clinicalCache.measuredLocatives ??= new Map()).set(end, { dose, site, entries });
  bindMeasuredClock(context, end, starts, ends);
}

function measuredSiteInterior(context: HpsgClauseContext, left: HpsgSign): boolean {
  const bound = context.clinicalCache.measuredLocatives?.get(left.span.end);
  const target = left.synsem.valence.site;
  if (!bound || left.span.start <= bound.site.span.start || !target?.range || target.locativeGovernor ||
      target.coordination || target.treatmentLocus || left.warnings?.length ||
      left.synsem.head.method || left.synsem.head.dose || left.synsem.head.schedule ||
      left.synsem.valence.instructionActions?.length || left.synsem.cont.eventSyntax ||
      left.synsem.nonlocal?.scopeRequirements?.length ||
      (target.nominalRange ?? target.range).start !== left.tokens[0].sourceStart ||
      target.range.end !== bound.site.synsem.valence.site?.range?.end) return false;
  // Inspect the actual admission, including replacement and chart replay.
  // The complete Site can still take Time in either attachment order.
  for (const { sign } of bound.entries) {
    if (sign?.span.end === left.span.end && sign.synsem.head.dose === bound.dose.synsem.head.dose &&
        sign.synsem.valence.site?.range === bound.site.synsem.valence.site?.range) return true;
  }
  return false;
}

/** A selected anatomical hold can expose several suffixes of its Site
 * and an unowned Calendar. At an independent boundary those local
 * arguments cannot become recipients of the next Action.
 * Require the actual locative, weekday and complete selected roles. */
function bindCalendarArguments(
  context: HpsgClauseContext, sign: HpsgSign, starts: LexicalBoundaries, ends: LexicalBoundaries,
  calendarEnds: (Set<number> | null)[]
): void {
  const v = sign.synsem.valence, action = v.instructionActions?.[0];
  if (!action || v.instructionWithholding?.length !== 1 || sign.warnings?.length ||
      selectedActionOrigin(v.instructionWithholding[0].frame) !== selectedActionOrigin(action) ||
      action.predicate.semanticClass !== "withhold-administration" || action.modality || action.polarity ||
      action.force !== AdviceForce.Sequence || action.span.start !== sign.tokens[0].sourceStart ||
      action.args.length !== 3 || action.args[0].role !== AdviceArgumentRole.Object) return;
  const [, site, time] = action.args;
  if (site.role !== AdviceArgumentRole.Site || !site.span || !site.coding || !site.relation ||
      site.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      time.role !== AdviceArgumentRole.Time || time.relation !== AdviceRelation.On ||
      !time.span || time.span.end !== action.span.end) return;
  // A conflicting Action rules out this start for all projections.
  // Otherwise each eligible end consults the same Site and Time once.
  const at = sign.span.start;
  let delivered = calendarEnds[at];
  if (delivered === null || delivered?.has(sign.span.end)) return;
  if (!delivered) {
    for (const entry of starts[at] ?? []) {
      const other = entry.sign?.synsem.valence.instructionActions;
      if (other && (other.length !== 1 || other[0] !== action)) {
        calendarEnds[at] = null;
        return;
      }
    }
    calendarEnds[at] = delivered = new Set();
  }
  delivered.add(sign.span.end);
  let anchor: HpsgSign | undefined, governor: HpsgSign | undefined;
  for (const { sign: part } of ends[sign.span.end] ?? []) {
    const target = part?.synsem.valence.site;
    if (!part || part.type !== "site-sign" || !target?.locativeGovernor) continue;
    if (anchor || target.locativeGovernor !== site.relation || target.coordination || target.treatmentLocus ||
        !target.coding?.code || target.coding.code !== site.coding.code || target.coding.system !== site.coding.system ||
        part.tokens[1]?.sourceStart !== site.span.start) return;
    anchor = part;
  }
  if (!anchor) return;
  for (const { sign: part } of starts[sign.span.end] ?? []) {
    const syntax = part?.synsem.cont.eventSyntax;
    if (syntax?.kind !== "head" || syntax.heads.length !== 1 ||
        syntax.heads[0].argumentRelation !== time.relation) continue;
    if (governor) return;
    governor = part;
  }
  if (!governor) return;
  const days = starts[governor.span.end], day = days?.length === 1 && days[0].sign;
  if (!day || day.type !== "schedule-sign" || day.warnings?.length ||
      time.span.start !== day.tokens[0].sourceStart || time.span.end !== day.tokens[day.tokens.length - 1].sourceEnd ||
      day.synsem.valence.temporal?.constraints?.length !== 1) return;
  const constraint = day.synsem.valence.temporal.constraints[0];
  if (constraint.owner || constraint.value.dayOfWeek?.length !== 1 ||
      constraint.value.dayOfWeek[0] !== time.normalized) return;
  for (const { sign: marker } of starts[day.span.end] ?? []) {
    const links = marker?.synsem.cont.instructionRelationMarkers;
    if (marker?.type !== "connector-sign" || links?.length !== 1 || links[0].kind !== AdviceRelation.Then) continue;
    if (links[0].implicit ? soleSequenceLink(starts[marker.span.start]) !== marker || !independentSuccessor(starts, marker) :
        !starts[marker.span.end]?.some(({ sign }) => sign?.synsem.valence.instructionWithholding?.length)) continue;
    const argumentsByEnd = context.clinicalCache.calendarArguments ??= new Map();
    argumentsByEnd.set(sign.span.end, anchor.span.start);
    const object = action.args[0].span;
    let start = sign.span.end;
    if (object) for (const token of sign.tokens)
      if (token.sourceStart === object.start) { start = token.index; break; }
    argumentsByEnd.set(day.span.end, start);
    // A selected weekday may take the connector itself. That larger
    // daughter still owes its Time to the original withholding head.
    argumentsByEnd.set(marker.span.end, start);
    break;
  }
}

/** A closed prohibition can take a lexical Activity which realizes
 * the entire support verb and its product. Keep a fronted condition,
 * a free material and a separately selected recipient independent. */
function bindReferenceActivity(context: HpsgClauseContext, starts: LexicalBoundaries, at: number) {
  const row = starts[at];
  const head = row?.find(d => d.sign?.type === "event-head-sign")?.sign;
  if (!head || !row) return;
  let nouns: Map<number, HpsgSign | null> | undefined;
  for (const { sign } of row) {
    const activity = selectedActivity(head, sign);
    if (!activity?.nominal.temporalActivity || activity.event.owner || !activity.event.timing ||
        activity.event.representation !== "instruction" || activity.nominal.actionSynsem ||
        activity.nominal.specificity !== 3 || activity.nominal.argument?.span) continue;
    const end = activity.phrase.span.end;
    nouns ??= new Map();
    nouns.set(end, nouns.has(end) ? null : activity.phrase);
  }
  if (!nouns) return;
  for (const { sign } of starts[head.span.end] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    const noun = nouns.get(sign.span.end), method = sign.synsem.head.method;
    if (!noun || !method?.supportVerb || !method.sourceRange || method.procedureHead ||
        !method.doseReference || method.doseReference.unit) continue;
    const { frame, argument } = method.doseReference;
    if (frame.args.length !== 1 || frame.args[0] !== argument || frame.polarity || frame.modality ||
        argument.role !== AdviceArgumentRole.Theme || !argument.span || !argument.conceptId ||
        argument.quantity || argument.relation || method.sourceRange.end > argument.span.start ||
        frame.span.start !== sign.tokens[0].sourceStart || frame.span.end !== argument.span.end ||
        argument.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) continue;
    (context.clinicalCache.referenceActivities ??= new Map()).set(frame, noun);
  }
}

/** A support head and an activity noun must cover exactly the same
 * lexical occurrence. Join by coding within that span. Multiple matching
 * codes on one reading still select that reading, but two matching
 * readings make the attachment ambiguous. Keep the Action available
 * for target selection, independent administration and WITHOUT. */
function bindSupportActivities(
  context: HpsgClauseContext, nouns: readonly HpsgSign[], starts: LexicalBoundaries
): void {
  type Reading = { sign: HpsgSign };
  type Codings = Map<string | undefined, Map<string, Reading | null>>;
  const spans = new Map<number, Map<number, Codings>>();
  for (const sign of nouns) {
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind !== "nominal") continue;
    const nominal = syntax.nominal, argument = nominal.argument;
    if (nominal.kind !== "activity" || !nominal.temporalActivity || nominal.siteValence !== "action" ||
        nominal.eventPhase || nominal.adjuncts || nominal.locations || nominal.actionSynsem ||
        nominal.specificity === 4 || argument?.role !== AdviceArgumentRole.Activity ||
        !argument.conceptId || !argument.codings?.length) continue;
    let ends = spans.get(nominal.start);
    if (!ends) spans.set(nominal.start, ends = new Map());
    let systems = ends.get(nominal.end);
    if (!systems) ends.set(nominal.end, systems = new Map());
    const reading = { sign };
    for (const { system, code } of argument.codings) {
      if (!code) continue;
      let codes = systems.get(system);
      if (!codes) systems.set(system, codes = new Map());
      const prior = codes.get(code);
      if (prior !== reading) codes.set(code, prior === undefined ? reading : null);
    }
  }
  for (const [start, ends] of spans) for (const { sign } of starts[start] ?? []) {
    if (sign?.type !== "method-sign" || sign.warnings?.length ||
        sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    const systems = ends.get(sign.span.end);
    if (!systems) continue;
    const { head, valence } = sign.synsem, method = head.method;
    const action = valence.instructionActions?.[0];
    if (!method?.supportVerb || !method.sourceRange || method.procedureHead || method.doseReference ||
        head.route || head.dose || head.schedule || valence.site || valence.prn ||
        valence.instructions?.length || valence.instructionActions?.length !== 1 ||
        !action || action.args.length || action.modality || action.polarity ||
        action.span.start !== method.sourceRange.start || action.span.end !== method.sourceRange.end ||
        action.span.start !== sign.tokens[0].sourceStart || action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) continue;
    let match: Reading | null | undefined;
    for (const { system, code } of action.predicate.codings ?? []) {
      if (!code) continue;
      const found = systems.get(system)?.get(code);
      if (found === undefined || found === match) continue;
      if (found === null || match) { match = null; break; }
      match = found;
    }
    if (match === undefined) continue;
    const index = context.clinicalCache.supportActivities ??= new Map();
    index.set(sign, !match || index.has(sign) ? null : match.sign);
  }
}

type LexicalLookup = Parameters<HpsgLexicalClosure<HpsgClauseContext>["apply"]>[2];

/** A fronted modifier still has to find its governor. For a postmodifier
 * the governor can already have selected its final argument even when
 * the lexical Action and its nominal occupy separate chart entries. */
function precedingAction(context: HpsgClauseContext, start: number, ending: LexicalLookup): boolean {
  for (const { sign } of ending(start) ?? []) {
    if (!sign) continue;
    if (closedProcedure(context, sign)) return true;
    const first = sign.tokens[0].sourceStart, last = sign.tokens[sign.tokens.length - 1].sourceEnd;
    for (const entry of ending(sign.span.start) ?? []) {
      const head = entry.sign, actions = head?.synsem.valence.instructionActions;
      if (!head || actions?.length !== 1) continue;
      const frame = actions[0];
      if (frame.span.start !== head.tokens[0].sourceStart || frame.span.end !== last ||
          frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
          !frameActionDefinition(frame, context.options)?.procedural) continue;
      for (const arg of frame.args)
        if (arg.span?.start === first && arg.span.end === last && arg.coding) return true;
    }
  }
  return false;
}

/** A bare relation immediately followed by its coordinator has no
 * independent object. Only discharge its opaque fallback if the registered
 * rule actually admits both heads with one complete lexical argument.
 * Keep every nominal and every coordinated Event interpretation live. */
function sharedEventArgument(head: HpsgSign, limit: number,
  starting: LexicalLookup,
  offer: Parameters<HpsgLexicalClosure<HpsgClauseContext>["apply"]>[4]): boolean {
  for (const link of starting(head.span.end) ?? []) {
    if (link.agendaIndex >= limit) break;
    const marker = link.sign;
    const linkSyntax = marker?.synsem.cont.eventSyntax;
    if (!marker || linkSyntax?.kind !== "connector" ||
        coordinationConnectorKind(linkSyntax.connector) !== linkSyntax.coordination) continue;
    for (const entry of starting(marker.span.end) ?? []) {
      if (entry.agendaIndex >= limit) break;
      const next = entry.sign, syntax = next?.synsem.cont.eventSyntax;
      if (!next || syntax?.kind !== "head" || syntax.heads.length !== 1 ||
          !syntax.heads[0].relation || syntax.heads[0].unresolved) continue;
      let heads: HpsgSign | undefined;
      for (const item of starting(next.span.end) ?? []) {
        if (item.agendaIndex >= limit) break;
        const noun = item.sign, value = noun?.synsem.cont.eventSyntax;
        if (!noun || value?.kind !== "nominal" || value.nominal.kind === "opaque" ||
            !value.nominal.argument?.coding && !value.nominal.event) continue;
        if (!heads) {
          const tail = offer(marker, next);
          if (!tail || !(heads = offer(head, tail))) break;
        }
        const event = offer(heads, noun)?.synsem.cont.eventSelections?.[0];
        if (event?.kind === "relation-coordination" && event.daughters.length === 2 &&
            event.daughters.every(d => !d.unresolved && d.nominal.start === noun.span.start &&
              d.nominal.end === noun.span.end)) return true;
      }
    }
  }
  return false;
}

/** The imperative and its Site may be separate lexical daughters. Verify
 * the exact object of the frame, including the selected coding. */
function procedureSite(context: HpsgClauseContext, head: HpsgSign, object: HpsgSign): boolean {
  const actions = head.synsem.valence.instructionActions, site = object.synsem.valence.site;
  if (head.type !== "instruction-sign" || actions?.length !== 1 || object.type !== "site-sign" ||
      !site?.coding?.code || site.coordination || site.restrictions?.length ||
      head.warnings?.length || object.warnings?.length || head.synsem.nonlocal?.scopeRequirements?.length ||
      object.synsem.nonlocal?.scopeRequirements?.length) return false;
  const frame = actions[0], arg = frame.args[0];
  return frame.force === AdviceForce.Sequence && !frame.modality && !frame.polarity &&
    frame.span.start === head.tokens[0].sourceStart && frame.span.end === object.tokens[object.tokens.length - 1].sourceEnd &&
    frame.args.length === 1 && arg.role === AdviceArgumentRole.Site && arg.span?.start === object.tokens[0].sourceStart &&
    arg.span.end === frame.span.end && arg.coding?.code === site.coding.code &&
    arg.coding.system === site.coding.system && !!frameActionDefinition(frame, context.options)?.procedural;
}

function procedureStart(context: HpsgClauseContext, head: HpsgSign, starting: LexicalLookup): boolean {
  return closedProcedure(context, head) || head.type === "instruction-sign" &&
    !!starting(head.span.end)?.some(({ sign }) => sign && procedureSite(context, head, sign));
}

/** The same actual lexical directive can also have a Method selecting
 * an uncoded Object. That Object is still authored and stays uncoded.
 * Only the reentrant, completed pair establishes an independent governor. */
function selectedObjectGovernor(entries: ReturnType<LexicalLookup>): boolean {
  let object: AdviceFrame | undefined, method = false, instruction = false;
  for (const { sign } of entries ?? []) {
    if (!sign) continue;
    const { head, valence, nonlocal } = sign.synsem, actions = valence.instructionActions;
    if (!actions?.length) continue;
    const frame = actions[0], argument = frame.args[0];
    if (actions.length !== 1 || object && frame !== object || frame.force !== AdviceForce.Sequence ||
        frame.modality || frame.polarity || head.dose || head.schedule || valence.instructionCondition ||
        nonlocal?.scopeRequirements?.length || sign.warnings?.length || hasOpenInstructionDirective(sign.synsem) ||
        frame.args.length !== 1 || argument.role !== AdviceArgumentRole.Object || argument.quantity ||
        !argument.span || argument.span.end !== frame.span.end ||
        frame.span.start !== sign.tokens[0].sourceStart ||
        frame.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return false;
    object = frame;
    if (sign.type === "instruction-sign") instruction = true;
    if (head.method?.headClass === "procedure" && head.method.sourceRange?.start === frame.span.start &&
        head.method.sourceRange.end <= argument.span.start &&
        valence.instructionDirectives?.some(d => d.frame === frame)) method = true;
  }
  return method && instruction;
}

/** A coordinator can continue a nominal. A separate guard with its own
 * consequent can also start here. Require the entire guard and its
 * independently selected procedure, including any intervening delimiter. */
function followingGuard(context: HpsgClauseContext, link: HpsgSign, end: number, starting: LexicalLookup): boolean {
  const marker = link.synsem.cont.coordinationMarker;
  if (!marker || marker.implicit) return false;
  for (const { sign } of starting(link.span.end) ?? []) {
    const guard = sign?.synsem.valence.instructionCondition;
    if (!sign || !guard?.predicate || guard.alternative || guard.antecedent ||
        guard.sourceStart !== sign.tokens[0].sourceStart || guard.sourceEnd < sign.tokens[sign.tokens.length - 1].sourceEnd ||
        guard.sourceEnd > (context.tokens[sign.span.end]?.sourceStart ?? guard.sourceEnd) ||
        end !== link.span.start && end !== sign.span.end) continue;
    for (const entry of starting(sign.span.end) ?? []) {
      const separator = entry.sign, links = separator?.synsem.cont.instructionRelationMarkers;
      if (!separator) continue;
      if (separator.type !== "connector-sign") {
        if (procedureStart(context, separator, starting)) return true;
      } else if (links?.length === 1 && links[0].kind === AdviceRelation.Then && links[0].implicit) {
        for (const { sign: head } of starting(separator.span.end) ?? [])
          if (head && procedureStart(context, head, starting)) return true;
      }
    }
  }
  return false;
}

/** A separately headed warning can discharge a sequence link only
 * when that occurrence and its selected arguments cover the entire
 * successor. A lexical head alone can point beyond its own tokens. */
function completeWarning(sign: HpsgSign, limit: number): boolean {
  return sign.span.end === limit && warningBody(sign, 0, sign.tokens.length - 1);
}

function warningBody(sign: HpsgSign, first: number, last: number, allowIntransitive = false): boolean {
  const { head, valence, nonlocal } = sign.synsem;
  const actions = valence.instructionActions, directives = valence.instructionDirectives;
  if (first > last || actions?.length !== 1 || directives?.length !== 1 ||
      !directives[0].explicit || directives[0].frame !== actions[0] || head.dose || head.schedule ||
      valence.patientInstruction || valence.instructionCondition || nonlocal?.scopeRequirements?.length ||
      sign.warnings?.length || hasOpenInstructionDirective(sign.synsem)) return false;
  const frame = actions[0];
  return frame.force === AdviceForce.Warning && (allowIntransitive || !!frame.args.length) &&
    frame.span.start === sign.tokens[first].sourceStart &&
    frame.span.end === sign.tokens[last].sourceEnd && selectedDirectiveClosure(sign).closed;
}

// A weekday selected by an earlier withholding cannot cross the
// independent boundary of a warning with its own complete arguments.
// Require the actual leading link and any final delimiter to consume
// their own source. A bare or incomplete warning can still take Time.
function linkedWarning(sign: HpsgSign): boolean {
  const links = sign.synsem.cont.instructionRelationMarkers;
  if (!links?.length || links.length > 2 || sign.synsem.cont.coordinationMarker ||
      sign.synsem.valence.instructionActions?.[0]?.force !== AdviceForce.Warning) return false;
  const end = sign.tokens.length - 1;
  for (let i = 0; i < links.length; i++) {
    const link = links[i], token = sign.tokens[i ? end : 0];
    if (link.kind !== AdviceRelation.Then || !link.implicit ||
        link.sourceRange.start !== token.sourceStart || link.sourceRange.end !== token.sourceEnd) return false;
  }
  return warningBody(sign, 1, end - (links.length - 1));
}

/** Two such operands would carry distinct explicit ranges into the one
 * unresolved coordination feature. Both marked precludes Action discharge.
 * Keep Site coordination when neither an actual procedure, an adjunct
 * nor a Method disqualifies it. A calendar, condition, negative scope,
 * new Event owner or nested Action may still consume a marker. */
function fixedMarkerOperand(context: HpsgClauseContext, sign: HpsgSign): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const marker = cont.coordinationMarker;
  const range = marker?.sourceRange;
  const actions = valence.instructionActions;
  if (!range || marker.implicit || !sign.tokens.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      head.dose || head.schedule || valence.instructionCondition || valence.instructionWithholding?.length ||
      valence.temporal || valence.relativeInterval || valence.prn || valence.opaqueInstruction ||
      valence.site?.treatmentLocus || cont.clinicalAdjunct || cont.guard || cont.condition || cont.eventSyntax ||
      cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction || cont.regimenAdjustment ||
      cont.scopedAdministrations?.length || nonlocal?.scopeRequirements?.length ||
      sign.type === "connector-sign" && cont.instructionRelationMarkers?.[0]?.implicit ||
      sign.type === "site-sign" || sign.type === "restricted-site-phrase") return false;
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (!(context.tokens[sign.span.start]?.sourceStart <= range.start && range.start < range.end &&
        range.end <= context.tokens[sign.span.end - 1]?.sourceEnd) ||
      valence.site && !head.method && !valence.instructions?.length &&
        !actions?.some(frame => start <= frame.span.start && frame.span.end <= end) ||
      hasDirectiveGovernor(actions) || valence.instructionDirectives && hasWithoutComplement(valence.instructionDirectives)) return false;
  for (const event of cont.eventSelections ?? []) {
    if (!event.owner || event.daughters.some(daughter => daughter.nominal.actionSynsem)) return false;
  }
  return true;
}

/** Join fallback nouns to overlapping lexical recurrence daughters.
 * A single reverse pass suffices. At each position the next recurrence
 * starts strictly to its right. Keep the noun itself available until
 * the construction supplies its actual governor. */
function bindAccompanimentCounts(context: HpsgClauseContext, starts: LexicalBoundaries): void {
  let next: HpsgSign | undefined;
  for (let start = starts.length - 1; start >= 0; start--) {
    const entries = starts[start];
    if (!entries) continue;
    let current: HpsgSign | undefined;
    for (const { sign } of entries) {
      if (!sign || sign.warnings?.length) continue;
      if (sign.type === "schedule-sign" && sign.span.end > start + 1) {
        const schedule = sign.synsem.head.schedule, time = sign.synsem.valence.temporal;
        if (time?.independentFrequency && time.independentCadence && schedule?.frequency &&
            schedule.period && schedule.periodUnit && !schedule.when &&
            sign.consumedTokenIndices.length === sign.span.end - start) current = sign;
      } else if (next && sign.type === "event-nominal-sign" && sign.span.end > next.span.start) {
        const syntax = sign.synsem.cont.eventSyntax;
        if (syntax?.kind !== "nominal") continue;
        const noun = syntax.nominal;
        if (noun.kind === "opaque" && !noun.specificity && !noun.argument && !noun.adjuncts &&
            noun.start === start && noun.end === sign.span.end)
          (context.clinicalCache.accompanimentCounts ??= new Map()).set(noun, next);
      }
    }
    if (current) next = current;
  }
}

/** A bare unknown nominal is not by itself coverage. Use the actual
 * coordination construction when it completes an overt accompaniment.
 * Nothing is inserted into the chart ahead of its agenda turn. */
function coordinatedObjectCoverage(context: HpsgClauseContext, starts: LexicalBoundaries, coverage: Uint8Array): void {
  const rule = EVENT_CONSTITUENT_PHRASE_RULE;
  let owner: AdviceFrame | undefined;
  for (const entries of starts) for (const { sign: first } of entries ?? []) {
    if (first?.synsem.head.method) {
      const actions = first.synsem.valence.instructionActions;
      if (actions?.length !== 1 || first.warnings?.length ||
          !selectedActionOwnsMethod(actions[0], first.synsem.head.method) ||
          actions[0].polarity || actions[0].modality) return;
      if (owner && owner !== actions[0] && owner.span.end > actions[0].span.start) return;
      owner = actions[0];
      continue;
    }
    if (!owner || first?.type !== "event-complement-phrase" || first.warnings?.length ||
        first.tokens[0].sourceStart <= owner.span.start || owner.span.end <= first.tokens[first.tokens.length - 1].sourceEnd)
      continue;
    const event = first.synsem.cont.eventSelections?.[0], role = event?.daughters[0]?.relation;
    if (!event || event.representation !== "instruction" || event.daughters.length !== 1 ||
        role !== "with" && role !== "without" || event.daughters[0].nominal.kind !== "opaque" ||
        event.arguments?.length !== 1 || event.arguments[0].role !== AdviceArgumentRole.Object) continue;
    // Follow unambiguous nominal boundaries to the end of this
    // governor. Do not grant coverage to a proper prefix of a list.
    let phrase = first;
    while (phrase.tokens[phrase.tokens.length - 1].sourceEnd < owner.span.end) {
      let link: HpsgSign | undefined;
      for (const { sign } of starts[phrase.span.end] ?? []) {
        if (sign?.type !== "event-coordinator-sign" || sign.warnings?.length) continue;
        if (link) return;
        link = sign;
      }
      if (!link || coverage[link.span.end]) break;
      let last: HpsgSign | undefined;
      for (const { sign } of starts[link.span.end] ?? []) {
        const noun = sign?.synsem.cont.eventSyntax;
        if (!sign || sign.warnings?.length || noun?.kind !== "nominal" || noun.nominal.kind !== "opaque" ||
            noun.nominal.argument || noun.nominal.adjuncts || noun.nominal.specificity !== 0 ||
            !coverage[sign.span.end] || owner.span.end < sign.tokens[sign.tokens.length - 1].sourceEnd) continue;
        if (last) return;
        last = sign;
      }
      if (!last) break;
      const tail = rule.combine(context, link, last);
      const whole = tail && rule.combine(context, phrase, tail);
      const full = whole?.synsem.cont.eventSelections?.[0], arg = full?.arguments?.[0];
      if (!whole || whole.warnings?.length || whole.synsem.nonlocal?.scopeRequirements?.length ||
          whole.span.end <= phrase.span.end || whole.span.end !== last.span.end ||
          whole.consumedTokenIndices.length !== whole.span.end - whole.span.start ||
          full?.representation !== "instruction" || full.daughters.length !==
            phrase.synsem.cont.eventSelections![0].daughters.length + 1 ||
          full.daughters[full.daughters.length - 1].relation !== role || full.arguments?.length !== 1 ||
          arg?.role !== AdviceArgumentRole.Object || !arg.span ||
          arg.span.start !== event.arguments[0].span?.start ||
          arg.span.end !== last.tokens[last.tokens.length - 1].sourceEnd) break;
      phrase = whole;
    }
    if (phrase.tokens[phrase.tokens.length - 1].sourceEnd === owner.span.end)
      for (const token of phrase.consumedTokenIndices) coverage[token] = 1;
  }
}

/** A projected instruction can carry its Action past the Amount
 * without projecting the selected Dose. Once the very same directive,
 * Method and Amount have combined, the weaker projection cannot use
 * the next argument to turn that administration into unmeasured advice. */
function measuredArgumentSibling(
  left: HpsgSign, roots: NonNullable<LexicalBoundaries[number]>, first: number
): boolean {
  const { head, valence, cont, nonlocal } = left.synsem, owner = valence.instructionActions?.[0];
  if (!owner || owner.polarity || owner.modality || owner.force !== AdviceForce.Sequence ||
      valence.instructionActions!.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      valence.instructions?.length !== 1 || valence.instructions[0].attachment !== "independent" ||
      valence.instructions[0].frames?.[0] !== owner || valence.site || valence.prn || valence.instructionCondition ||
      valence.instructionReferences?.length || valence.instructionWithholding?.length ||
      head.method || head.dose || head.schedule || head.route || cont.condition || cont.guard ||
      cont.clinicalAdjunct || nonlocal?.scopeRequirements?.length || left.warnings?.length ||
      left.consumedTokenIndices.length !== left.span.end || owner.span.start !== left.tokens[0].sourceStart) return false;
  const end = left.tokens[left.tokens.length - 1].sourceEnd;
  for (let i = first; i < roots.length; i++) {
    const full = roots[i].sign;
    if (!full || full.span.end !== left.span.end || full.type !== "head-complement-phrase" || full.warnings?.length ||
        full.consumedTokenIndices.length !== left.span.end) continue;
    const { method, dose } = full.synsem.head, binding = dose?.actionBinding;
    if (method?.headClass !== "administration" || method.doseReference || !dose?.unit || !binding ||
        binding.frame !== owner || binding.preparation || binding.administration || binding.nominal ||
        binding.argument.role !== AdviceArgumentRole.Amount || !binding.argument.quantity ||
        binding.argument.span?.end !== end || dose.defaulted || dose.unresolvedAmount ||
        full.synsem.valence.instructionActions?.[0] !== owner ||
        full.synsem.valence.instructionDirectives?.[0] !== valence.instructionDirectives[0] ||
        !selectedActionOwnsMethod(owner, method) ||
        selectedDirectiveClosure(full).closed !== selectedDirectiveClosure(left).closed) continue;
    if (owner.args.indexOf(binding.argument) >= 0 && owner.args.every(arg => arg === binding.argument ||
        arg.role === AdviceArgumentRole.Time && arg.span && arg.span.start >= end)) return true;
  }
  return false;
}

/** The same head may have several genuine Time or Object readings.
 * A bound Amount still needs its own Method. Before suppressing any
 * isolated projection check the actual coindexed combined daughter. */
function measuredEntrances(starts: LexicalBoundaries, generation?: () => number) {
  const roots = starts[0];
  if (!roots) return;
  const owners = new Set<AdviceFrame>();
  let headEnd = 0;
  for (const { sign } of roots) {
    if (!sign || sign.warnings?.length) return;
    const owner = sign.synsem.valence.instructionActions?.[0];
    if (owner && sign.type === "method-sign") owners.add(owner);
    if (needsLeftEventGovernor(sign.synsem.cont.eventSyntax)) continue;
    if (sign.type === "instruction-sign") continue;
    if (sign.type !== "method-sign" || sign.synsem.head.method?.headClass !== "administration" ||
        headEnd && headEnd !== sign.span.end) return;
    headEnd = sign.span.end;
  }
  if (!headEnd) return;
  const doses = starts[headEnd];
  if (!doses?.length) return;
  let end = 0;
  for (const { sign } of doses) {
    if (sign?.type !== "dose-sign" || sign.warnings?.length || end && end !== sign.span.end) return;
    const dose = sign.synsem.head.dose, binding = dose?.actionBinding, frame = binding?.frame;
    if (!dose?.unit || dose.defaulted || dose.unresolvedAmount || !binding || !frame ||
        binding.preparation || binding.administration || binding.nominal || frame.polarity || frame.modality ||
        binding.argument.role !== AdviceArgumentRole.Amount || !binding.argument.quantity ||
        binding.argument.span?.start !== sign.tokens[0].sourceStart ||
        binding.argument.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
        frame.args.indexOf(binding.argument) < 0 || !owners.has(frame)) return;
    end = sign.span.end;
  }
  // A schedule selected by every competing Method may have
  // the same relation and lexical event even when its governor
  // also has an alternative reading of a later calendar.
  let timing: HpsgSign | undefined;
  for (const { sign } of starts[end] ?? []) {
    const event = sign?.synsem.cont.eventSelections?.[0];
    if (sign?.type !== "event-complement-phrase" || !event ||
        event.representation !== "schedule" || event.owner || event.daughters.length !== 1 ||
        event.condition || event.administration || !event.daughters[0].nominal.event ||
        sign.synsem.head.schedule?.when?.length !== 1 || sign.warnings?.length) continue;
    if (timing) { timing = undefined; break; }
    timing = sign;
  }
  // Amount selection observes the exact Dose. A scheduled refinement
  // may instead retain its argument and lexical origin on another frame.
  // Index the one selected occurrence by those two distinct relations.
  type Entry = { sign?: HpsgSign };
  type Dose = NonNullable<HpsgSynsem["head"]["dose"]>;
  type Methods = Map<AdviceFrame | undefined, Entry[]>;
  const exact = new Map<Dose, Entry[]>();
  const timed = new Map<AdviceFrame, Map<AdviceFrame["args"][number], Methods>>();
  const size = doses.length;
  let published = roots.length;
  function append<K>(index: Map<K, Entry[]>, key: K, entry: Entry) {
    const list = index.get(key);
    if (list) list.push(entry);
    else index.set(key, [entry]);
  }
  function publish() {
    for (; published < roots!.length; published++) {
      const entry = roots![published], whole = entry.sign;
      if (!whole || whole.span.end !== end && whole.span.end !== timing?.span.end || whole.warnings?.length) continue;
      const { dose, method } = whole.synsem.head;
      const binding = dose?.actionBinding;
      if (!dose || !binding || !method) continue;
      const { frame, argument } = binding;
      if (whole.span.end === end && whole.type === "head-complement-phrase" &&
          whole.synsem.valence.instructionActions?.[0] === frame && selectedActionOwnsMethod(frame, method))
        append(exact, dose, entry);
      if (!timing || whole.span.end !== timing.span.end) continue;
      const occurrence = timing.synsem.cont.eventSelections![0];
      if (!whole.synsem.cont.eventSelections?.some(e => e.owner === frame && e.source === occurrence.source &&
          e.representation === "schedule" && e.daughters === occurrence.daughters)) continue;
      // Unowned methods select by source on the common lexical origin.
      // An owned method must be on the requesting frame's actual lineage.
      if (!method.actionOwner && !selectedActionOwnsMethod(frame, method)) continue;
      const origin = selectedActionOrigin(frame);
      let byArgument = timed.get(origin);
      if (!byArgument) timed.set(origin, byArgument = new Map());
      let methods = byArgument.get(argument);
      if (!methods) byArgument.set(argument, methods = new Map());
      append(methods, method.actionOwner, entry);
    }
  }
  function live(entries?: Entry[]): boolean {
    if (!entries) return false;
    while (entries.length && !entries[entries.length - 1].sign) entries.pop();
    return entries.length > 0;
  }
  let checkedRoots = -1, checkedDoses = -1, revision: number | undefined, matched = 0;
  function selectedTime(): boolean {
    // A replacement appends in the same row. Pure appends cannot retire a
    // witness. Resume at the first unsatisfied Amount until a replacement.
    if (checkedRoots === roots!.length && checkedDoses === doses!.length) return matched === size;
    const current = generation?.();
    if (current === undefined || revision !== current) matched = 0;
    revision = current;
    checkedRoots = roots!.length;
    checkedDoses = doses!.length;
    publish();
    witness: for (; matched < size; matched++) {
      const binding = doses![matched].sign?.synsem.head.dose?.actionBinding;
      if (!binding) return false;
      const methods = timed.get(selectedActionOrigin(binding.frame))?.get(binding.argument);
      if (!methods) return false;
      if (live(methods.get(undefined))) continue;
      for (let frame: AdviceFrame | undefined = binding.frame; frame; frame = selectedActionPredecessor(frame))
        if (live(methods.get(frame))) continue witness;
      return false;
    }
    return true;
  }
  return Object.assign((left: HpsgSign, right: HpsgSign) => {
    if (timing && right.type !== "connector-sign" && left.span.start >= end && left.span.start < timing.span.end &&
        (left.span.start > end || left.synsem.cont.eventSelections?.some(event =>
          event.source === timing!.synsem.cont.eventSelections![0].source &&
          event.daughters === timing!.synsem.cont.eventSelections![0].daughters)) && selectedTime()) return true;
    if (left.span.start !== headEnd || left.span.end !== end || left.type !== "dose-sign") return false;
    const dose = left.synsem.head.dose;
    if (!dose?.actionBinding) return false;
    publish();
    return live(exact.get(dose));
  }, { sources: [doses] });
}

/** A measured Action may already select the whole following sequence
 * of bare Time arguments. Its Amount and each Time remain available
 * locally. They cannot supply a different recipient in the following
 * procedure when the same owner is the only entrance to that source. */
function measuredOpening(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const roots = starts[0];
  if (!roots) return;
  let head: HpsgSign | undefined;
  for (const { sign } of roots) {
    if (!sign?.synsem.head.method) continue;
    if (head || sign.type !== "method-sign") return;
    head = sign;
  }
  const owners = head?.synsem.valence.instructionActions;
  if (!head || owners?.length !== 1 || head.warnings?.length ||
      head.synsem.head.method?.headClass !== "administration") return;
  const owner = owners[0], amounts = starts[head.span.end];
  if (amounts?.length !== 1 || owner.span.start !== context.tokens[0].sourceStart) return;
  const amount = amounts[0].sign, binding = amount?.synsem.head.dose?.actionBinding;
  if (amount?.type !== "dose-sign" || !binding || binding.frame !== owner ||
      binding.preparation || binding.administration || binding.nominal || amount.warnings?.length ||
      owner.args.indexOf(binding.argument) < 0 || binding.argument.role !== AdviceArgumentRole.Amount ||
      binding.argument.span?.start !== amount.tokens[0].sourceStart ||
      binding.argument.span.end !== context.tokens[amount.span.end - 1].sourceEnd) return;
  for (let i = 1; i < head.span.end; i++) if (starts[i]?.length) return;
  for (let i = head.span.end + 1; i < amount.span.end; i++) if (starts[i]?.length) return;
  for (const { sign } of roots) {
    if (!sign || sign.warnings?.length) return;
    const syntax = sign.synsem.cont.eventSyntax;
    if (sign === head || sign.type === "instruction-sign" && sign.span.end === amount.span.end &&
        sign.synsem.valence.instructionActions?.[0] === owner ||
        syntax?.kind === "nominal" && syntax.nominal.kind === "activity" && sign.span.end === head.span.end) continue;
    return;
  }
  if (context.tokens[amount.span.end - 1].sourceEnd >= owner.span.end) return;
  const due = new Map<number, number>();
  for (const arg of owner.args) {
    if (arg === binding.argument) continue;
    if (arg.role !== AdviceArgumentRole.Time || !arg.span || due.has(arg.span.start)) return;
    due.set(arg.span.start, arg.span.end);
  }
  let end = amount.span.end;
  // The Amount and these Time arguments must cover the entire
  // valence. Retain both the nominal and schedule readings locally.
  const times: HpsgSign[] = [];
  // The Event and clause readings of a coordinator can cover
  // the same gap. Only a live, coindexed conjunction may absorb it.
  const conjunction = (sign?: HpsgSign) => {
    if (!sign || sign.span.end !== end + 1 || sign.warnings?.length) return false;
    const content = sign.synsem.cont;
    if (sign.type === "event-coordinator-sign")
      return content.eventSyntax?.kind === "connector" && content.eventSyntax.coordination === "conjunction";
    return sign.type === "connector-sign" && content.coordinationMarker?.coordination !== "disjunction" &&
      (content.coordinationMarker?.coordination === "conjunction" ||
        content.instructionRelationMarkers?.length === 1 &&
        content.instructionRelationMarkers[0].kind === AdviceRelation.Then);
  };
  while (end < context.limit && context.tokens[end].sourceStart < owner.span.end) {
    const entries = starts[end];
    if (!entries) return;
    if (times.length && entries.some(row => row.sign?.type === "event-coordinator-sign") &&
        entries.every(row => conjunction(row.sign))) {
      end++;
      continue;
    }
    let time: HpsgSign | undefined;
    for (const { sign } of entries) {
      if (!sign || sign.warnings?.length) return;
      if (sign.type === "schedule-sign" && !time) time = sign;
      else if (sign.type !== "event-nominal-sign") return;
    }
    const anchors = time?.synsem.valence.temporal?.eventAnchors;
    if (!time || anchors?.length !== 1 || !anchors[0].bare || anchors[0].relation) return;
    const { sourceRange, event } = anchors[0];
    if (sourceRange.start !== context.tokens[end].sourceStart ||
        sourceRange.end !== context.tokens[time.span.end - 1].sourceEnd ||
        due.get(sourceRange.start) !== sourceRange.end) return;
    due.delete(sourceRange.start);
    for (const { sign } of entries) {
      if (sign === time) continue;
      const syntax = sign?.synsem.cont.eventSyntax;
      if (sign?.span.end !== time.span.end || syntax?.kind !== "nominal" ||
          syntax.nominal.kind !== "event" || syntax.nominal.event?.timing !== event) return;
    }
    for (let i = end + 1; i < time.span.end; i++) if (starts[i]?.length) return;
    times.push(time);
    end = time.span.end;
  }
  if (!times.length || due.size || end >= context.limit ||
      context.tokens[end - 1].sourceEnd !== owner.span.end || context.tokens[end].sourceStart < owner.span.end) return;
  const boundaries = starts[end];
  const link = soleSequenceLink(boundaries) ?? (boundaries?.length &&
    boundaries.every(({ sign }) => conjunction(sign)) ?
      boundaries.find(({ sign }) => sign?.type === "connector-sign")?.sign : undefined);
  const next = independentSuccessor(starts, link ?? times[times.length - 1], true, true);
  if (!next || next.predicate.semanticClass === "administration" || next.span.start < owner.span.end) return;
  // A competing Method can still take a separate Time and a
  // recipient of its own. Keep that entrance to the full chart.
  if (starts[link?.span.end ?? end]?.some(row => row.sign?.synsem.head.method)) return;
  // Check the current admission, including the actual Amount object and
  // every Time owner. A lexical frame alone is not a derivation.
  const method = head.synsem.head.method, dose = amount.synsem.head.dose;
  let first = roots.length;
  return Object.assign((left: HpsgSign, right: HpsgSign) => {
    // The link can attach on either side of this split. Its association
    // changes no Time owner. Require the same complete, live daughter
    // through the last selected Time before discharging either request.
    if (!left.span.start || left.span.end !== right.span.start ||
        left.span.end !== end && left.span.end !== link?.span.end ||
        !right.synsem.valence.instructionActions?.length ||
        selectedActionOrigin(right.synsem.valence.instructionActions[0]) !== selectedActionOrigin(next) ||
        left.warnings?.length || left.synsem.valence.instructionActions?.length ||
        left.synsem.head.dose && left.synsem.head.dose !== dose || !left.synsem.valence.temporal?.eventAnchors?.length)
      return false;
    witness: for (let index = first; index < roots.length; index++) {
      const full = roots[index].sign;
      if (!full || full.span.end !== end || full.warnings?.length || full.synsem.head.dose !== dose ||
          full.synsem.head.method !== method || full.synsem.valence.instructionActions?.[0] !== owner ||
          full.synsem.head.schedule?.attachmentClass !== "administration" ||
          full.consumedTokenIndices.length !== end || !selectedDirectiveClosure(full).closed) continue;
      const anchors = full.synsem.valence.temporal?.eventAnchors;
      if (anchors?.length !== times.length) continue;
      for (let i = 0; i < times.length; i++) {
        const source = times[i].synsem.valence.temporal!.eventAnchors![0];
        const anchor = anchors[i];
        if (anchor.owner !== owner || anchor.selectedScope !== "administration" || anchor.event !== source.event ||
            !equalStructuredValues(anchor.sourceRange, source.sourceRange)) continue witness;
      }
      // Keep only the cell position. A replacement must pass the
      // same checks on its own current sign.
      first = index;
      return true;
    }
    return false;
  }, { sources: [roots] });
}

/** A measured transfer supplies the following application at an
 * overt Site. The next step shares that Site. Their explicit sequence
 * and the separate measured Method beyond PRN rule out displacement
 * of the first Amount onto the destination or onto that Method. */
function indicatedTransfer(context: HpsgClauseContext, starts: LexicalBoundaries, last: AdviceFrame) {
  const destinations = context.clinicalCache.preparationDestinations;
  if (destinations?.size !== 1) return;
  const [destination, amount] = destinations.entries().next().value!;
  const edge = soleSequenceLink(starts[destination.span.end]);
  if (!edge?.synsem.cont.instructionRelationMarkers![0].implicit) return;
  const recipient = independentSuccessor(starts, edge);
  if (!recipient || !sameProcedureSite(recipient, last) ||
      recipient.span.end >= last.span.start || !recipient.args[0].relation) return;
  const cut = edge.span;
  const preparation = selectedActionOrigin(amount.frame), application = selectedActionOrigin(recipient);
  let method = false, sequence = false;
  for (let i = 0; i < starts.length && context.tokens[i]?.sourceStart < last.span.start; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) return;
      const { head, valence, cont, nonlocal } = sign.synsem;
      if (head.dose && head.dose.actionBinding !== amount || head.schedule || valence.prn ||
          valence.instructionCondition || valence.instructionReferences || valence.relativeInterval ||
          nonlocal?.scopeRequirements?.length || cont.coordinationMarker || cont.guard || cont.condition) return;
      if (head.method) {
        if (!head.method.applicationVerb || !selectedActionOwnsMethod(recipient, head.method)) return;
        method = true;
      }
      for (const action of valence.instructionActions ?? []) {
        if (action.polarity || action.modality || action.force !== AdviceForce.Sequence ||
            action.span.end > preparation.span.start && selectedActionOrigin(action) !== preparation &&
              selectedActionOrigin(action) !== application) return;
      }
      const markers = cont.instructionRelationMarkers;
      if (markers?.length === 1 && markers[0].kind === AdviceRelation.Then && !markers[0].implicit &&
          sign.tokens[0].sourceStart >= recipient.span.end && context.tokens[sign.span.end]?.sourceStart === last.span.start)
        sequence = true;
    }
  }
  if (!method || !sequence) return;
  // The measured left daughter cannot supply an application Method
  // or its Site. A right daughter containing that entire directive must
  // already carry them when it joins the transfer.
  function accepts(left: HpsgSign, right: HpsgSign): boolean {
    if (left.span.end !== cut.start && left.span.end !== cut.end ||
        right.span.end <= cut.end) return true;
    const u = right.synsem.cont.utterance;
    const b = u ? u.members[0]?.synsem : right.synsem;
    const patient = b?.valence.site?.actionOwner;
    return !!patient && selectedActionOrigin(patient) === application &&
      !!b.head.method && selectedActionOwnsMethod(patient, b.head.method);
  }
  function supplied(b: HpsgSynsem) {
    const dose = b.head.dose, binding = dose?.actionBinding, owner = binding?.administration;
    return !!owner && selectedActionOrigin(owner) === application && binding.argument === amount.argument &&
      selectedActionOrigin(binding.frame) === preparation && dose?.attachmentClass === "administration" &&
      !!b.head.method && selectedActionOwnsMethod(owner, b.head.method) && b.valence.site?.actionOwner === owner;
  }
  function provides(sign: HpsgSign) {
    const u = sign.synsem.cont.utterance;
    if (!u) return supplied(sign.synsem);
    for (const member of u.members) if (supplied(member.synsem)) return true;
    return false;
  }
  return {
    provides, accepts,
    local(start: number, stop: number) {
      return stop <= cut.start || start >= cut.start;
    },
    admits(start: number, stop: number) {
      // Keep the transfer and the two co-located steps independently
      // available. Crossing the boundary needs the whole source up
      // through both selected Sites, with either transport of the link.
      if (stop <= cut.start || start >= cut.start) return true;
      return !start && (stop === cut.end || context.tokens[stop - 1].sourceEnd >= last.span.end);
    }
  };
}

/** Both a syntactic coordinator and a relational marker can
 * license this junction. All lexical paths must agree on its edge. */
function coordinationEnd(starts: LexicalBoundaries, start: number,
  kind: "conjunction" | "disjunction" = "conjunction"): number | undefined {
  let end: number | undefined;
  for (const { sign } of starts[start] ?? []) {
    if (!sign || end !== undefined && end !== sign.span.end) return;
    const { eventSyntax, coordinationMarker } = sign.synsem.cont;
    if (eventSyntax?.kind === "connector" ? eventSyntax.coordination !== kind :
        coordinationMarker?.coordination !== kind) return;
    end = sign.span.end;
  }
  return end;
}

/** The measured Action selects an ordered sequence of Time arguments.
 * Each has an overt head and a complete scheduled Event. A neutral
 * governor may also select the whole coordination from the nominal
 * edge. A directional head still needs its own local complement. */
function measuredEventComplements(context: HpsgClauseContext, starts: LexicalBoundaries,
  owner: AdviceFrame, first: number, boundary: number, following?: AdviceFrame, positions?: string[], observed = false) {
  // The signed withholding predicate may refine a different lexical
  // sense. Its origin identifies the governor, even in that case.
  const marker = starts[boundary]?.find(d => d.sign?.type === "connector-sign")?.sign;
  const planned = observed || canPlanNativeUnification(context.deps);
  const local = planned && !!following && context.clinicalCache.measuredEntrance?.following === following;
  const at = marker?.span.end ?? boundary;
  const held = marker || local ? starts[at]?.[0].sign?.synsem.valence.instructionWithholding : undefined;
  let target = held?.length === 1 && selectedActionOrigin(held[0].frame) === following ? held[0].target.when : undefined;
  let next = first, entrance = first, coordinated = false;
  let atomic = (!following || !!target?.length) && planned;
  let prefix = 0, selected = 0, uncovered = false, rejoin = false;
  const inside = new Map<number, number>();
  // Repeated positions need the original alternatives for coalescing
  // occurrences before resolving the independent Route reading.
  const distinct = context.clinicalCache.measuredEntrance?.route ? new Set<string>() : undefined;
  let weekdays: FhirDayOfWeek[] | undefined, timeEnd = owner.args.length;
  for (let i = 0; i < owner.args.length; i++) {
    const arg = owner.args[i];
    if (arg.role !== AdviceArgumentRole.Time) continue;
    if (!arg.span || next >= boundary) return;
    if (next !== first) {
      const edge = coordinationEnd(starts, next);
      // A governed weekday list may already supply its own Time
      // arguments. Require every remaining Time to match a signed
      // day before closing the Event position at that governor.
      if (!edge && local && target?.length && arg.relation === AdviceRelation.On) {
        weekdays = measuredWeekdayComplement(starts, next, boundary, { args: owner.args, start: i });
        if (!weekdays) return;
        timeEnd = i;
        break;
      }
      coordinated = true;
      if (!edge || edge >= boundary) return;
      next = edge;
    }
    let head: HpsgSign | undefined, phrase: HpsgSign | undefined;
    for (const { sign } of starts[next] ?? []) {
      if (sign?.type === "event-head-sign" && !head) head = sign;
      else if (sign?.type === "event-complement-phrase" && !phrase) phrase = sign;
      else return;
    }
    const events = phrase?.synsem.cont.eventSelections;
    if (!head || !phrase || phrase.span.end > boundary || events?.length !== 1 || events[0].owner ||
        events[0].representation !== "schedule" || events[0].daughters.length !== 1) return;
    if (positions) {
      const when = events[0].timing?.schedule.when;
      if (when?.length !== 1) return;
      positions.push(when[0]);
    }
    // The complete predicate can select every position. A separate
    // position after an unaffected conjunction can instead permit
    // that conjunction to rejoin. Both dependencies still require a
    // signed root. Neither changes the available local Event readings.
    if (target?.length) {
      const when = events[0].timing?.schedule.when;
      if (when?.length !== 1) target = undefined;
      else {
        if (distinct?.has(when[0])) return;
        distinct?.add(when[0]);
        if (prefix > 1) rejoin = true;
        if (target.indexOf(when[0]) >= 0) selected++;
        else {
          uncovered = true;
          if (!selected) prefix++;
        }
      }
    }
    if (atomic && scalarEventAt(starts, next, true, true) !== phrase) atomic = false;
    const nominal = events[0].daughters[0].nominal;
    if (nominal.start !== head.span.end || nominal.end !== phrase.span.end ||
        context.tokens[nominal.start].sourceStart !== arg.span.start ||
        context.tokens[nominal.end - 1].sourceEnd !== arg.span.end) return;
    const syntax = head.synsem.cont.eventSyntax;
    if (syntax?.kind !== "head" || syntax.heads.length !== 1) return;
    const neutral = syntax.heads[0].argumentRelation === AdviceRelation.On;
    if (neutral && next === first) entrance = nominal.start;
    for (let i = next + 1; i < nominal.end; i++) {
      for (const { sign } of starts[i] ?? []) {
        if (!sign || sign.span.end > nominal.end ||
            sign.type !== "event-nominal-sign" && sign.type !== "event-modifier-sign" &&
            sign.type !== "schedule-sign") return;
      }
      if (!neutral) inside.set(i, nominal.end);
    }
    next = nominal.end;
  }
  if (next === first) return;
  // Every entrance must select the same target, including a target
  // which covers all or none of the actual Time positions.
  const selection = target?.length && held &&
    !held[0].requiresNegation && !held[0].adviceOnly && !held[0].calendarAdviceOnly &&
    (at === coordinationEnd(starts, boundary) || local && (!marker ||
      soleSequenceLink(starts[boundary]) === marker && marker.synsem.cont.instructionRelationMarkers?.[0].implicit)) &&
    starts[at]?.every(({ sign }) => {
      const claims = sign?.synsem.valence.instructionWithholding;
      return claims?.length === 1 && selectedActionOrigin(claims[0].frame) === following &&
        equalStructuredValues(claims[0].target, held[0].target);
    }) ? { target, end: at, count: selected, uncovered } : undefined;
  if (weekdays && !selection) return;
  return { inside, entrance, end: next, weekdays, timeEnd, atomic: atomic && coordinated, rejoin: !!target && rejoin, selection,
    whole: !!target && selected > 1 && !uncovered };
}

/** A complete weekday modifier selects the same measured
 * Action as the ordered Event group. All paths must agree on the
 * boundaries of each overt day, its governor and conjunctions. */
function measuredWeekdayComplement(starts: LexicalBoundaries, start: number, end: number,
  source?: { tokens: HpsgClauseContext["tokens"]; links: TextRange[] } |
    { args: AdviceFrame["args"]; start: number } | { single: true; ends?: number[] } | { bare: true }): FhirDayOfWeek[] | undefined {
  const alternatives = source && "links" in source ? source : undefined;
  const args = source && "args" in source ? source.args : undefined;
  let cursor = source && "args" in source ? source.start : 0;
  let first: number | undefined, on = false;
  if (source && "bare" in source) {
    first = start;
    on = true;
  } else for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.warnings?.length || sign.span.end >= end ||
        first !== undefined && first !== sign.span.end) return;
    first = sign.span.end;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "head" && syntax.heads.length === 1) {
      const relation = syntax.heads[0].argumentRelation;
      if (relation === AdviceRelation.On) on = true;
      else if (relation) return;
    } else if (sign.type !== "connector-sign") return;
  }
  if (first === undefined || !on) return;
  const days: FhirDayOfWeek[] = [];
  let position = first;
  while (position < end) {
    const readings = starts[position], day = readings?.length === 1 && readings[0].sign;
    if (!day || day.type !== "schedule-sign" || day.warnings?.length || day.span.end > end) return;
    const constraints = day.synsem.valence.temporal?.constraints;
    if (constraints?.length !== 1 || constraints[0].owner || constraints[0].value.dayOfWeek?.length !== 1) return;
    const value = constraints[0].value.dayOfWeek[0];
    if (args) {
      while (cursor < args.length && args[cursor].role !== AdviceArgumentRole.Time) cursor++;
      const time = args[cursor++];
      if (!time?.span || time.relation !== AdviceRelation.On || time.normalized !== value ||
          time.span.start !== day.tokens[0]?.sourceStart ||
          time.span.end !== day.tokens[day.tokens.length - 1]?.sourceEnd) return;
      if (day.span.end === end)
        for (; cursor < args.length; cursor++) if (args[cursor].role === AdviceArgumentRole.Time) return;
    }
    days.push(value);
    if (source && "single" in source) source.ends?.push(day.span.end);
    // A selected Time can have just one day. A choice or a
    // coordination still needs an actual second position.
    if (day.span.end === end) return position > first || (source && !alternatives) ? days : undefined;
    const next = coordinationEnd(starts, day.span.end, alternatives ? "disjunction" : "conjunction");
    if (!next) return;
    if (alternatives) alternatives.links.push({ start: alternatives.tokens[day.span.end].sourceStart,
      end: alternatives.tokens[next - 1].sourceEnd });
    position = next;
  }
}

/** Recover the actual terminal withholding origin, authored delimiter,
 * and the boundary of its conditional or calendar daughter. This does
 * not infer which administration the restriction modifies. */
function sourceTerminalRestriction(context: HpsgClauseContext, starts: LexicalBoundaries, named = false) {
  const { tokens, limit } = context;
  let end = limit;
  const terminal = soleSequenceLink(starts[limit - 1]);
  if (terminal?.synsem.cont.instructionRelationMarkers?.[0].implicit) end--;
  if (named && !context.clinicalCache.explicitPhaseSequence &&
      !starts[end - 1]?.[0]?.sign?.synsem.head.schedule?.dayOfWeek?.length) return;
  // The actual withholding head supplies the right boundary. An
  // incident connector can also project a coordinator at the same
  // edge. Keep both readings until the recipient proves its scope.
  let after = end;
  for (let i = end - 1; i > 0; i--) {
    if (starts[i]?.[0]?.sign?.synsem.valence.instructionWithholding?.length) {
      after = i;
      break;
    }
  }
  if (after === end) return;
  const boundary = starts[after - 1]?.find(({ sign }) => sign?.type === "connector-sign" &&
    sign.span.end === after && sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit)?.sign;
  if (boundary) for (const { sign } of starts[boundary.span.start] ?? []) {
    if (!sign || sign.span.end !== after || sign.warnings?.length ||
        sign !== boundary && sign.type !== "event-coordinator-sign") return;
  }
  const cut = boundary?.span.start ?? after;
  const held = starts[after]?.[0]?.sign?.synsem.valence.instructionWithholding?.[0];
  const hold = held?.frame;
  if (!hold || hold.polarity || hold.modality || hold.span.start !== tokens[after].sourceStart) return;
  const origin = selectedActionOrigin(hold);
  for (const { sign } of starts[after] ?? []) {
    const w = sign?.synsem.valence.instructionWithholding;
    if (!sign || sign.warnings?.length || w?.length !== 1 || selectedActionOrigin(w[0].frame) !== origin) return;
  }
  let guardStart = after + 1;
  while (guardStart < end && tokens[guardStart - 1].sourceEnd < hold.span.end) guardStart++;
  const guardSign = guardStart < end ? starts[guardStart]?.find(({ sign }) =>
    sign?.span.end === end && sign.type === "medication-guard-phrase")?.sign : undefined;
  const guard = guardSign?.synsem.valence.instructionCondition;
  if (tokens[guardStart - 1].sourceEnd !== hold.span.end || guardStart < end &&
      (!guard?.predicate || guard.sourceStart !== tokens[guardStart].sourceStart || guard.sourceEnd !== tokens[end - 1].sourceEnd)) return;
  const target = named && hold.args.length === 2 && hold.args[0].role === AdviceArgumentRole.Object &&
    !guard && boundary && held.target.when?.length ? held.target.when : undefined;
  if (target && starts[guardStart - 1]?.length !== 1) return;
  const time = hold.args[target ? 1 : 0];
  if (time && (!target && hold.args.length !== 1 || time.role !== AdviceArgumentRole.Time || time.relation !== AdviceRelation.On ||
      time.span?.end !== hold.span.end) || !time && !guard) return;
  const rule = time && starts[guardStart - 1]?.[0].sign, weekdays = rule?.synsem.head.schedule?.dayOfWeek;
  if (time && (rule?.type !== "schedule-sign" || rule.span.end !== guardStart || weekdays?.length !== 1 ||
      rule.tokens[0].sourceStart !== time.span?.start)) return;
  return { end, after, cut, terminal, boundary, hold, origin, guard, time, weekdays, guardSign, target, rule };
}

/** Keep the actual transfer, both selected procedure owners and the
 * signed target of the final restriction. */
function procedureRestriction(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const actual = sourceTerminalRestriction(context, starts);
  if (!actual) return;
  const { tokens } = context;
  const { end, cut, boundary, hold, origin, guard, weekdays } = actual;
  let split = cut;
  for (let i = cut - 1; i >= 0; i--) {
    const local = starts[i]?.find(d => d.sign && completeIndication(d.sign))?.sign;
    if (local) { split = local.span.end; break; }
    if (starts[i]?.some(d => d.sign?.synsem.valence.instructionActions?.length)) break;
  }
  const days = split < cut ? measuredWeekdayComplement(starts, split, cut) : undefined;
  if (split > cut || split < cut && !days) return;
  const prefix = selectedDirectiveDomains(context, starts, split, true);
  if (!prefix) return;
  const { final, prior } = prefix;
  // Distinct patient arguments close separate actions. A repeated
  // Site can keep a common treatment and must retain both readings.
  const left = prior.origin.args.find(a => a.role === AdviceArgumentRole.Site);
  const right = final.origin.args.find(a => a.role === AdviceArgumentRole.Site);
  if (!left?.relation || !right || right.relation || codingEquivalent(left.coding, right.coding) ||
      !starts[prior.start]?.some(d => d.sign?.synsem.head.method?.applicationVerb)) return;
  const seam = starts[prior.end]?.find(d => d.sign?.span.end === final.start &&
    d.sign.synsem.cont.instructionRelationMarkers?.some(l => !l.implicit && l.kind === AdviceRelation.Then))?.sign;
  if (!seam || !final.cadence || !starts[final.start]?.some(d => d.sign?.synsem.head.method?.procedureHead)) return;
  const edge = boundary?.synsem.cont.instructionRelationMarkers![0].sourceRange;
  const day = weekdays?.[0];
  const owns = (root: HpsgSign): boolean => {
    const u = root.synsem.cont.utterance, link = u?.links[0];
    if (!u || u.members.length !== 2 || u.pending || u.mealPattern || u.links.length !== 1 ||
        !link?.phaseBoundary || link.kind !== "sequence" || link.implicit || link.condition ||
        link.cadenceDonor !== undefined || link.recipientDomain || link.prnAmountEllipsis) return false;
    if (link.sourceRange.start !== tokens[prior.end].sourceStart ||
        link.sourceRange.end !== tokens[final.start - 1].sourceEnd) return false;
    const a = u.members[0].synsem, b = u.members[1].synsem, binding = a.head.dose?.actionBinding;
    const recipient = binding?.administration, local = b.valence.instructionActions;
    const site = a.valence.site, target = b.valence.site;
    if (!binding?.preparation || !recipient || !a.head.method?.applicationVerb ||
        selectedActionOrigin(recipient) !== prior.origin || !selectedActionOwnsMethod(recipient, a.head.method) ||
        site?.actionOwner !== recipient || a.valence.instructionActions?.[a.valence.instructionActions.length - 1] !== recipient ||
        !site.coding?.code || !target?.coding?.code || codingEquivalent(site.coding, target.coding) ||
        b.head.dose || !b.head.method?.procedureHead || local?.length !== 2 ||
        target.actionOwner !== local[0] || !selectedActionOwnsMethod(local[0], b.head.method) ||
        selectedActionOrigin(local[0]) !== final.origin || selectedActionOrigin(local[1]) !== origin ||
        local[1].predicate.semanticClass !== "withhold-administration" || local[1].span.end !== hold.span.end ||
        !prefix.owns(root, undefined, local[1])) return false;
    const clinical = b.cont.clinicalAdjunct, signed = clinical?.conditionTarget;
    if (signed?.sourceActionRanges?.length !== 1 || signed.sourceActionRanges[0].start !== origin.span.start ||
        signed.sourceActionRanges[0].end !== origin.span.end || a.cont.clinicalAdjunct?.conditionTarget) return false;
    const marked = u.adjuncts?.find(scope => scope.from === 1 &&
      scope.sourceRange.start === (edge?.start ?? origin.span.start) &&
      ownsProcedureWeekdays(b, scope));
    if (day && (signed.excludedWeekdays?.length !== 1 || signed.excludedWeekdays[0] !== day ||
        edge && !b.cont.instructionRelations?.some(r => r.kind === AdviceRelation.Then && r.implicit &&
          r.from.action === local[0] && r.to.action === local[1] &&
          r.sourceRange.start === edge.start && r.sourceRange.end === edge.end))) return false;
    if (guard) {
      const w = clinical?.withholding ?? marked?.synsem.cont.clinicalAdjunct?.withholding;
      if (!b.valence.instructionConditionAntecedents?.some(c => c.sourceStart === guard.sourceStart &&
          c.sourceEnd === guard.sourceEnd && (w ? c.clinicalCondition === w.antecedent :
            signed.allocationUnresolved && signed.condition)) ||
          !signed.allocationUnresolved || !signed.condition || day && (w?.frames.length !== 1 || w.frames[0] !== local[1])) return false;
    }
    if (day && !guard) {
      // The selected calendar rule can already have subtracted the
      // held day. Verify the original positive daughters in that case.
      if (clinical?.excludedWeekdays?.length !== 1 || clinical.excludedWeekdays[0] !== day) return false;
      if (days && !days.every(d => b.valence.temporal?.constraints?.some(c =>
          !c.owner && c.value.dayOfWeek && c.value.dayOfWeek.indexOf(d) >= 0))) return false;
    } else {
      const actual = b.head.schedule?.dayOfWeek;
      if (days ? actual?.length !== days.length || days.some((d, i) => actual[i] !== d) : actual?.length)
        return false;
    }
    return true;
  };
  return {
    admits(start: number, stop: number) {
      if (start >= cut) return true;
      if (start >= split) return stop <= cut;
      // Keep each local head intact through its Time and Site. A
      // conjunction binds the application to the measured preparation.
      // With a sequence the application may first select the complete
      // restricted procedure before receiving that earlier Amount.
      if (stop <= split) {
        if (stop > final.start && start < final.start) return false;
        if (start > 0 && start < prior.start && stop > (prefix.before ?? prior.start)) return false;
        if (start > 0 && start < prior.end && stop > prior.end) return false;
        if (!prior.conjunction && prefix.before !== prior.start && !start && stop > prior.start) return false;
        return prefix.admits(start, stop);
      }
      if (stop < cut) return false;
      if (stop === cut) return start === final.start;
      if (stop < end || stop > end && start) return false;
      return !start || start === final.start || start === prior.end ||
        !prior.conjunction && (start === prior.start || start === prefix.before);
    },
    unrestricted(start: number, stop: number) {
      return start >= cut || start >= split && stop <= cut || stop <= split && prefix.unrestricted(start, stop);
    },
    compareRoots: (a: HpsgSign, b: HpsgSign) => Number(owns(a)) - Number(owns(b)),
    owns
  };
}
/** A weekday withheld from a measured target precedes a positive
 * choice. Each overt amount owns its own schedule. The signed weekday
 * can be assigned only after a complete alternative supplies a target. */
function heldAlternatives(context: HpsgClauseContext, starts: LexicalBoundaries,
  factors?: ReturnType<typeof signedMemberFactors>) {
  const opening = sole(starts[0], s => s.type === "instruction-sign" &&
    s.synsem.valence.instructionWithholding?.length === 1);
  if (!opening || opening.warnings?.length) return;
  const held = opening.synsem.valence.instructionWithholding![0], target = held.target.dose;
  if (Object.keys(held.target).length !== 1 || held.clockWindowRange || held.requiresNegation || held.adviceOnly || held.calendarAdviceOnly ||
      !target?.unit || !target.value || target.range || target.comparator) return;
  const owner = selectedActionOrigin(held.frame);
  const time = owner.args.find(a => a.role === AdviceArgumentRole.Time && a.relation === AdviceRelation.On &&
    a.span?.end === owner.span.end);
  const span = time?.span && tokenSpanForSource(context, time.span);
  if (!span || owner.span.start !== context.tokens[0].sourceStart) return;
  const day = sole(starts[span.start], s => s.type === "schedule-sign" && s.span.end === span.end &&
    s.synsem.head.schedule?.dayOfWeek?.length === 1)?.synsem.head.schedule?.dayOfWeek?.[0];
  const cut = span.end;
  if (!day) return;
  const heldEnd = opening.span.end;
  if (heldEnd >= cut) return;
  const governed = context.tokens[heldEnd].sourceStart;
  const terminal = sole(starts[context.limit - 1], terminalDelimiter);
  const end = terminal?.span.start ?? context.limit;
  const branches: { marker: HpsgSign; link: TextRange; amount: HpsgSign; times: HpsgSign[]; stop: number }[] = [];
  let at = cut;
  while (at < end) {
    const marker = sole(starts[at], s => s.type === "connector-sign" && !!s.synsem.cont.coordinationMarker);
    const link = marker?.synsem.cont.coordinationMarker;
    if (!marker || !link?.sourceRange || link.implicit ||
        coordinationEnd(starts, at, branches.length ? "disjunction" : "conjunction") !== marker.span.end) return;
    const action = independentSuccessor(starts, marker);
    const amount = action ? selectedMeasure(starts, marker, action) :
      branches.length ? sole(starts[marker.span.end], s => s.type === "dose-sign" && !s.synsem.head.dose?.actionBinding) : undefined;
    const dose = amount?.synsem.head.dose;
    if (!amount || !dose?.value || dose.unit !== target.unit || dose.defaulted || dose.range ||
        dose.unresolvedAmount || dose.comparator || amount.warnings?.length) return;
    at = amount.span.end;
    const times: HpsgSign[] = [];
    while (at < end) {
      const point = sole(starts[at], s => !!s.synsem.head.schedule && !s.warnings?.length);
      const schedule = point?.synsem.head.schedule;
      if (!point || !schedule || !(schedule.frequency || schedule.when?.length || schedule.timeOfDay?.length) ||
          schedule.sourceRanges?.length !== 1 || point.span.end <= at) break;
      times.push(point);
      at = point.span.end;
    }
    if (!times.length) return;
    branches.push({ marker, link: link.sourceRange, amount, times, stop: at });
  }
  if (at !== end || branches.length < 2 ||
      !branches.some(b => b.amount.synsem.head.dose!.value === target.value)) return;
  if (factors) {
    if (branches.length !== factors.dependencies.length) return;
    for (let i = 0; i < branches.length; i++) {
      const d = factors.dependencies[i], { marker, amount, times, stop } = branches[i];
      if (!("input" in d) || d.mark !== marker || d.start !== marker.span.end || d.end !== stop ||
          d.kind !== (i ? "alternative" : "coordination") || d.owner !== amount.synsem.head.dose!.actionBinding?.frame ||
          d.input.daughters[1] !== amount || d.input.daughters.length !== times.length + 2 ||
          d.event !== times[times.length - 1] || d.input.antecedent || d.input.sharedSchedule || d.input.prohibition ||
          d.preparation || d.reference || d.postposed || d.displacement || d.course || d.elapsed) return;
      for (let j = 0; j < times.length; j++) if (times[j] !== d.input.daughters[j + 2]) return;
    }
  }
  const until = new Int32Array(end), stops = new Set<number>();
  const interior = new Int32Array(end), local = new Int32Array(end);
  const scheduled: (TextRange | undefined)[] = [];
  const marked = new Map<number, typeof branches[number]>();
  let start = cut;
  for (const branch of branches) {
    marked.set(start, branch);
    // The overt amount is a single daughter. A governed amount
    // cannot travel into the interval without its own Method.
    const { amount } = branch;
    const from = amount.synsem.head.dose!.actionBinding ? amount.span.start : amount.span.start + 1;
    for (let i = from; i < amount.span.end; i++) interior[i] = amount.span.end;
    for (; start < branch.stop; start++) {
      until[start] = branch.stop;
      local[start] = amount.span.end;
    }
    for (const point of branch.times) {
      scheduled[point.span.end] = point.synsem.head.schedule!.sourceRanges![0];
      for (let i = point.span.start; i < point.span.end; i++) local[i] = i + 1;
    }
    stops.add(branch.stop);
  }
  const admits = (a: number, b: number) => {
    if (a < heldEnd) return b <= heldEnd || !a && (b === cut || b === context.limit || stops.has(b));
    if (b <= cut || a >= end) return true;
    if (interior[a] && b > interior[a]) return false;
    // A composite schedule can close directly against the marked
    // first Amount. Keep its two readings together until that join.
    if (a === branches[0].marker.span.end && branches[0].times.length > 1 &&
        b > branches[0].amount.span.end) return false;
    if (a < cut) return false;
    return b <= until[a] || b === context.limit && until[a] === end;
  };
  return {
    admits,
    // The nominal projection omits the signed instruction. A bare
    // weekday omits the governor from its constraint's incidence.
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      return left.span.start !== 0 || right.span.end !== cut ||
        left === opening && !!right.synsem.valence.temporal?.constraints?.some(c =>
          c.sourceRange?.start === governed && c.sourceRange.end === owner.span.end);
    },
    admitsMother(_type: HpsgSign["type"], a: number, b: number, s: HpsgSynsem) {
      // A bare nominal inside a signed Time lacks its governor.
      // It cannot compete in the next branch with full incidence.
      const time = scheduled[b], ranges = s.head.schedule?.sourceRanges;
      if (time && ranges?.length) {
        const last = ranges[ranges.length - 1];
        if (last.start !== time.start || last.end !== time.end) return false;
      }
      const part = marked.get(a);
      return !part || b !== part.stop || !!s.cont.utterance?.pending;
    },
    admitsStaged(a: number, b: number) {
      // An implicit terminal belongs to the final local operand.
      if (terminal && b === end) return false;
      if (!a) return b === context.limit || stops.has(b);
      const part = marked.get(a);
      if (!part) return !!terminal && b === context.limit && a < end && end === until[a];
      if (b === part.stop || part.stop === end && b === context.limit) return true;
      // A bound recurrence stays inside its own operand. A bare
      // time may modify a marked elliptical Amount. Composite
      // adjuncts can select the first marked Method directly.
      if (b !== part.amount.span.end) return false;
      if (a === cut) return part.times.length > 1;
      const first = part.times[0].synsem.head.schedule!;
      return !first.frequency && !first.period && !part.amount.synsem.head.dose!.actionBinding;
    },
    unrestricted(a: number, b: number) {
      return b <= heldEnd || a >= heldEnd && b <= cut || a >= end ||
        a >= cut && b <= local[a];
    },
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (!u || u.pending || u.adjuncts?.length || u.members.length !== branches.length ||
          u.links.length !== branches.length - 1 || !u.members[0].synsem.valence.instructionWithholding?.some(
            h => selectedActionOrigin(h.frame) === owner)) return false;
      for (let i = 0; i < branches.length; i++) {
        const { amount, times, link } = branches[i], member = u.members[i];
        const { head, cont } = member.synsem;
        const dose = amount.synsem.head.dose!;
        const binding = dose.actionBinding, selected = head.dose?.actionBinding;
        if (binding ? !selected || selectedActionOrigin(selected.frame) !== selectedActionOrigin(binding.frame) :
            !!selected) return false;
        if (!member.choice || member.choice.groupId !== u.members[0].choice?.groupId ||
            head.dose?.unit !== dose.unit || head.dose?.value !== dose.value ||
            !!cont.clinicalAdjunct?.excludedWeekdays?.some(value => value === day) !== (dose.value === target.value)) return false;
        const edge = u.links[i - 1];
        if (i && (edge.kind !== "alternative" || edge.implicit || edge.sourceRange.start !== link.start ||
            edge.sourceRange.end !== link.end)) return false;
        const ranges = head.schedule?.sourceRanges;
        if (ranges?.length !== times.length) return false;
        for (let j = 0; j < times.length; j++) {
          const expected = times[j].synsem.head.schedule!.sourceRanges![0];
          if (ranges[j].start !== expected.start || ranges[j].end !== expected.end) return false;
        }
      }
      return true;
    }
  };
}

/** A signed interval and a need predicate (or a Manner) select the
 * same Action. Neither can be lent to the other disjunct, even when a
 * lexical predicate also spans the whole coordination. */
function coordinatedRepeatCadence(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const method = sole(starts[0], s => s.type === "method-sign" && s.synsem.head.method?.headClass === "administration");
  const amount = sole(starts[method?.span.end ?? 0], s => s.type === "dose-sign" && !!s.synsem.head.dose?.unit);
  const dose = amount?.synsem.head.dose;
  if (!amount || !dose || dose.unresolvedAmount || dose.defaulted || amount.warnings?.length) return;
  const immediate = sole(starts[amount.span.end], s => s.type === "schedule-sign" &&
    s.synsem.head.schedule?.when?.[0] === EventTiming.Immediate);
  if (!immediate) return;
  const cut = immediate.span.end;
  const head = alignedSequenceLink(starts, cut)?.span.end ?? coordinationEnd(starts, cut);
  if (!head) return;
  const repeat = independentSuccessor(starts, head, true, true, starts[head]?.filter(d => d.sign));
  if (!repeat || repeat.predicate.semanticClass !== "repeat" || repeat.force !== AdviceForce.Sequence ||
      repeat.modality || repeat.polarity || repeat.args.length > 1) return;
  const extent = tokenSpanForSource(context, repeat.span);
  if (!extent || extent.start !== head) return;
  const object = repeat.args[0];
  if (object) {
    const span = object.span && tokenSpanForSource(context, object.span);
    if (!span || span.end !== extent.end ||
        !(object.role === AdviceArgumentRole.Object || object.role === AdviceArgumentRole.Amount && object.quantity?.unit) ||
        !sole(starts[span.start], s => s.span.end === span.end && s.type === "dose-sign" &&
          !!s.synsem.head.dose?.unit && !s.synsem.head.dose.unresolvedAmount)) return;
  }
  let interval: HpsgSign | undefined, marker: HpsgSign | undefined;
  for (let i = extent.end; i < context.limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    if (sign.type === "schedule-sign" && sign.synsem.valence.temporal?.independentCadence) {
      if (interval) return;
      interval = sign;
    }
    if (sign.synsem.cont.coordinationMarker?.coordination === "disjunction") {
      if (marker || sign.synsem.cont.coordinationMarker.implicit) return;
      marker = sign;
    }
  }
  const link = marker?.synsem.cont.coordinationMarker?.sourceRange;
  if (!interval || !marker || !link || !completeCadence(interval, starts, true)) return;
  const split = marker.span.start, right = marker.span.end;
  if (coordinationEnd(starts, split, "disjunction") !== right) return;
  const other = independentSuccessor(starts, right, true, true);
  if (!other || other.polarity || other.modality || other.force !== AdviceForce.Sequence ||
      other.span.end !== context.tokens[context.limit - 1].sourceEnd ||
      other.args.some(a => a.role === AdviceArgumentRole.Amount || a.role === AdviceArgumentRole.Time)) return;
  const first = interval.span.start === extent.end;
  if (!first && interval.span.end !== split) return;
  const start = first ? interval.span.end : extent.end;
  const end = first ? split : interval.span.start;
  if (start >= end) return;
  const from = context.tokens[start].sourceStart, to = context.tokens[end - 1].sourceEnd;
  let manner = false, condition = false;
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.span.end !== end || sign.warnings?.length) continue;
    const { instructionCondition: guard, prn } = sign.synsem.valence;
    if (guard?.predicate && !guard.alternative && guard.sourceStart === from && guard.sourceEnd === to)
      condition = true;
    if (prn?.instructionArguments?.some(a => a.role === AdviceArgumentRole.Manner &&
        a.span?.start === from && a.span.end === to)) manner = true;
  }
  if (!condition && !manner) return;
  const period = interval.synsem.valence.temporal!.recurrenceRanges![0];
  const site = other.args.some(arg => arg.role === AdviceArgumentRole.Site) &&
    starts[right]?.some(({ sign }) => sign?.type === "method-sign" && !!sign.synsem.head.method &&
      selectedActionOwnsMethod(other, sign.synsem.head.method));
  const admits = (a: number, b: number) => {
    if (a >= split || b <= head) return true;
    // Neither an interior Amount nor a bare prefix can donate the
    // interval. Close the measured Action first, on either connector.
    if (a && a < cut || a > head && a < extent.end && b > extent.end) return false;
    if (a <= head && b < extent.end) return false;
    if (!a && b < split) return false;
    // A predicate selects the Action with its own source. A Manner
    // can also modify the marked Action or join its interval first.
    if (!manner && (a === cut || a === extent.end && b > end)) return false;
    // A Method governing its own Site is a separate recipient. Close
    // the measured antecedent before that Method competes for a dose.
    // The coordinator itself may be carried at either edge.
    if (b > split && b <= right) return a === head || !a;
    if (b > right) return b === context.limit && (!a || a <= head && !site);
    return true;
  };
  const origin = selectedActionOrigin(repeat), next = selectedActionOrigin(other);
  const carries = (s: HpsgSynsem, action: AdviceFrame) => {
    if (object && !action.args.some(a => (a.role === AdviceArgumentRole.Amount ||
        a.role === AdviceArgumentRole.Object) && a.span?.start === object.span!.start &&
        a.span.end === object.span!.end)) return false;
    if (!action.args.some(a => a.role === AdviceArgumentRole.Time &&
        a.span?.start === period.start && a.span.end === period.end)) return false;
    return manner && action.args.some(a => a.role === AdviceArgumentRole.Manner &&
      a.span?.start === from && a.span.end === to) ||
      condition && !!s.cont.scopedAdministrations?.some(({ condition: g }) =>
        g.sourceStart === from && g.sourceEnd === to && g.targetStart === action.span.start &&
        g.targetEnd === action.span.end && g.frames.some(f => selectedActionOrigin(f) === origin));
  };
  return {
    admits, admitsStaged: admits, unrestricted: admits,
    // A complete left operand cannot later take either local argument
    // from the right. Reject missing incidence before the OR join.
    admitsMother(_type: HpsgSign["type"], a: number, b: number, s: HpsgSynsem) {
      if (a > head || b !== split && b !== right) return true;
      const frame = s.valence.instructionActions?.find(f => selectedActionOrigin(f) === origin);
      return !!frame && carries(s, frame);
    },
    owns(root: HpsgSign) {
      const { head, valence } = root.synsem;
      if (head.dose !== dose || head.schedule?.when?.[0] !== EventTiming.Immediate) return false;
      const choice = valence.instructionCoordinations?.find(c => c.coordination === "disjunction" &&
        c.sourceRange.start === link.start && c.sourceRange.end === link.end &&
        selectedActionOrigin(c.left) === origin && selectedActionOrigin(c.right) === next);
      return !!choice && carries(root.synsem, choice.left);
    }
  };
}

/** A Repeat following an Immediate may select an occurrence bound
 * with a local cadence. A Site Repeat either consumes the original
 * Amount or is a registered procedure with its own Site and Time.
 * A competing measured administration owns a different Amount. Their
 * explicit sequence and alternative delimit three independent operands. */
function measuredRepeatDomains(context: HpsgClauseContext, starts: LexicalBoundaries, staged = false) {
  const measured = (at: number) => {
    const row = starts[at], method = row?.length === 1 && row[0].sign;
    if (!method || method.type !== "method-sign" || !method.synsem.head.method || method.warnings?.length ||
        method.synsem.valence.instructionActions?.length !== 1) return;
    const frame = method.synsem.valence.instructionActions[0];
    const entries = starts[method.span.end], amount = entries?.length === 1 && entries[0].sign;
    const dose = amount && amount.synsem.head.dose;
    if (frame.polarity || frame.modality || !dose || !dose.actionBinding || !dose.unit || dose.defaulted ||
        dose.actionBinding.preparation || dose.unresolvedAmount || dose.actionBinding.nominal ||
        selectedActionOrigin(dose.actionBinding.frame) !== selectedActionOrigin(frame) ||
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span?.end === frame.span.end)) return;
    const span = tokenSpanForSource(context, frame.span);
    if (span?.start === at && span.end > amount.span.end) return { dose, frame, method, amount, end: span.end };
  };
  const first = measured(0);
  if (!first) return;
  const immediate = sole(starts[first.end - 1], sign => sign.span.end === first.end &&
    sign.type === "schedule-sign" && sign.synsem.head.schedule?.when?.[0] === EventTiming.Immediate);
  if (!immediate) return;
  const aligned = alignedSequenceLink(starts, first.end);
  const link = aligned ?? sole(starts[first.end], s => s.type === "connector-sign" &&
    s.synsem.cont.instructionRelationMarkers?.length === 1 && !!s.synsem.cont.instructionRelationMarkers[0].implicit &&
    coordinationEnd(starts, first.end) === s.span.end);
  if (!link) return;
  const row = starts[link.span.end];
  const live = row?.some(x => !x.sign) ? row.filter(x => x.sign) : row;
  const repeat = independentSuccessor(starts, link, true, true, live);
  if (!repeat || repeat.predicate.semanticClass !== "repeat" || repeat.force !== AdviceForce.Sequence ||
      repeat.polarity || repeat.modality) return;
  const definition = context.options?.instructionActionMap && frameActionDefinition(repeat, context.options);
  const local = repeat.args.length === 2 && definition?.procedural && isCadenceArgument(repeat.args[1]) &&
    (definition.acceptsAmount === false || definition.definesDose === false);
  const extent = tokenSpanForSource(context, repeat.span);
  if (!extent) return;
  // An overt Amount and its own Site close the Repeat's two argument
  // slots. Only Method is shared. The incident marker selects that
  // measured head before its Site and independent interval attach.
  if (!staged && !local && repeat.args.length === 2 && repeat.args[0].role === AdviceArgumentRole.Object &&
      repeat.args[1].role === AdviceArgumentRole.Site && acceptsElidedRepeatDose(definition)) {
    const [object, target] = repeat.args;
    const span = object.span && tokenSpanForSource(context, object.span);
    if (!span || !target.coding?.code || target.span?.end !== repeat.span.end ||
        first.frame.force !== AdviceForce.Sequence || first.method.synsem.head.method?.procedureHead ||
        first.frame.args.some(arg => arg.role !== AdviceArgumentRole.Site &&
          arg.role !== AdviceArgumentRole.Time && arg.role !== AdviceArgumentRole.Amount)) return;
    const head = sole(live, s => s.type === "instruction-sign" && s.span.end === span.start);
    const amount = sole(starts[span.start], s => s.type === "dose-sign" && s.span.end === span.end);
    const dose = amount?.synsem.head.dose;
    if (!head || !amount || !dose || dose.unit !== first.dose.unit || dose.actionBinding || dose.unresolvedAmount ||
        dose.defaulted || amount.warnings?.length || starts[span.start]?.length !== 1) return;
    const site = selectedSiteDaughter(starts, span.end);
    const place = site?.synsem.valence.site;
    if (!site || site.span.end !== extent.end || !place || !codingEquivalent(place.coding, target.coding)) return;
    const prior = selectedSiteDaughter(starts, first.amount.span.end);
    if (!prior || prior.span.end !== immediate.span.start || immediate.warnings?.length ||
        starts[immediate.span.start]?.some(r => r.sign !== immediate && r.sign?.type !== "event-nominal-sign")) return;
    const interval = sole(starts[extent.end], s => s.type === "schedule-sign" && !!s.synsem.valence.temporal?.independentCadence);
    if (!interval || !completeCadence(interval, starts, true)) return;
    const end = interval.span.end;
    const terminal = end < context.limit && soleSequenceLink(starts[end]);
    if (end !== context.limit && (!terminal || !terminalDelimiter(terminal) || terminal.span.end !== context.limit)) return;
    const adjacent = orderedRightOperands(UNIFY_ADJACENT, context, "port");
    const utterance = orderedRightOperands(UTTERANCE_RULE, context, "port");
    const initial = adjacent.combine(first.method, first.amount);
    const timing = adjacent.combine(prior, immediate);
    const left = initial && timing && adjacent.combine(initial, timing);
    const repeated = adjacent.combine(head, amount);
    const modifier = adjacent.combine(site, interval);
    const marked = repeated && utterance.combine(link, repeated);
    const right = marked && modifier && utterance.combine(marked, modifier);
    let result = left && right && utterance.combine(left, right);
    if (result && terminal) result = utterance.combine(result, terminal);
    if (!result || result.consumedTokenIndices.length !== context.limit) return;
    const range = interval.synsem.valence.temporal?.recurrenceRanges?.[0];
    const owns = (root: HpsgSign) => {
      const u = root.synsem.cont.utterance;
      if (!u || u.pending || u.members.length !== 2 || u.links.length !== 1 || u.adjuncts?.length) return false;
      const [a, b] = u.members, edge = u.links[0];
      const x = a.synsem, y = b.synsem;
      const actions = y.valence.instructionActions;
      return edge.kind === "sequence" && !!edge.phaseBoundary && !edge.condition && !a.choice && !b.choice &&
        x.head.dose === first.dose && x.head.schedule?.when?.[0] === EventTiming.Immediate &&
        codingEquivalent(x.valence.site?.coding, prior.synsem.valence.site?.coding) &&
        y.head.dose === dose && codingEquivalent(y.valence.site?.coding, target.coding) &&
        y.valence.site?.administrationTargetCount === place.administrationTargetCount &&
        actions?.length === 1 && selectedActionOrigin(actions[0]) === selectedActionOrigin(repeat) &&
        !!range && y.valence.temporal?.recurrenceRanges?.[0] === range;
    };
    if (!owns(result)) return;
    return {
      closedReadings: [result], owns,
      admits(a: number, b: number) {
        return b <= first.end || a >= first.end || !a && b >= end;
      }
    };
  }
  if (!context.clinicalCache.explicitPhaseSequence || !aligned || link.synsem.cont.instructionRelationMarkers![0].implicit ||
      !local && (repeat.args.length > 1 || !acceptsElidedRepeatDose(definition))) return;
  if (staged) {
    // An occurrence bound and a separate interval constrain the same
    // Repeat. Keep local readings of the measure and of the count.
    const object = repeat.args[0];
    if (local || object && object.role !== AdviceArgumentRole.Object) return;
    const bound = starts[extent.end]?.find(({ sign }) => sign?.type === "schedule-sign" &&
      sign.synsem.valence.temporal?.constraints?.length === 1)?.sign;
    const constraint = bound?.synsem.valence.temporal?.constraints?.[0];
    if (!bound || !constraint || constraint.owner || !constraint.value.count && !constraint.value.countMax) return;
    const interval = starts[bound.span.end]?.find(({ sign }) => sign?.type === "schedule-sign" &&
      completeCadence(sign, starts, true))?.sign;
    const cadence = interval?.synsem.head.schedule;
    const range = interval?.synsem.valence.temporal?.recurrenceRanges?.[0];
    const edge = interval && alignedSequenceLink(starts, interval.span.end);
    const target = edge && independentSuccessor(starts, edge, true, true, starts[edge.span.end]?.filter(x => x.sign));
    if (!interval || !cadence || !range || interval.span.end !== context.limit &&
        (!target || target.span.end !== context.tokens[context.limit - 1].sourceEnd || target.args.length)) return;
    const span = object?.span && tokenSpanForSource(context, object.span);
    const amount = span && starts[span.start]?.find(({ sign }) =>
      sign?.type === "dose-sign" && sign.span.end === extent.end)?.sign;
    const own = amount?.synsem.head.dose;
    if (object && (!span || span.end !== extent.end || !own?.unit || own.defaulted || own.unresolvedAmount ||
        !live?.some(({ sign }) => sign?.type === "instruction-sign" && sign.span.end === span.start))) return;
    // An overt nominal can close against the marker before its
    // independently bounded Time attaches as a shared adjunct.
    const end = interval.span.end;
    const admits = (a: number, b: number) => {
      if (b <= first.end) return true;
      if (a < link.span.end) return (a === 0 || a === first.end) &&
        (b <= link.span.end || !!own && b === extent.end || b === end || b === context.limit);
      if (a > extent.end && a < bound.span.end && b > bound.span.end ||
          a < extent.end && b > extent.end && b < bound.span.end) return false;
      return b <= end || a >= end || a === link.span.end || a === extent.end;
    };
    return {
      admits, admitsStaged: admits,
      // The comparative Quantity and the occurrence bound can be
      // homographic. Only a sign carrying the selected occurrence can
      // supply the local cadence of this independently measured phase.
      admitsDaughters(left: HpsgSign, right: HpsgSign) {
        const item = left.span.start === extent.end && left.span.end === bound.span.end ? left :
          right.span.start === extent.end && right.span.end === bound.span.end ? right : undefined;
        return !item || !!item.synsem.valence.temporal?.constraints?.some(c => c.sourceRange === constraint.sourceRange);
      },
      owns(root: HpsgSign) {
        const u = root.synsem.cont.utterance;
        if (!u || u.pending || u.adjuncts?.length || u.members.length !== 2 || u.links.length !== 1) return false;
        const [prior, later] = u.members, step = u.links[0];
        const { head, valence } = later.synsem, actions = valence.instructionActions;
        const schedule = head.schedule, timing = valence.temporal;
        const limits = timing?.constraints, periods = timing?.recurrenceRanges;
        return step.kind === "sequence" && !!step.phaseBoundary && !step.implicit && !step.condition &&
          prior.synsem.head.dose === first.dose && prior.synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
          head.dose === (own ?? first.dose) && !!actions?.length && selectedActionOrigin(actions[0]) === repeat &&
          !!schedule && schedule.period === cadence.period && schedule.periodUnit === cadence.periodUnit &&
          schedule.count === constraint.value.count && schedule.countMax === constraint.value.countMax &&
          limits?.length === 1 && limits[0].sourceRange === constraint.sourceRange &&
          periods?.length === 1 && periods[0] === range &&
          (target ? actions.length === 2 && selectedActionOrigin(actions[1]) === target :
            actions.length === 1 && later.sourceRange.end === range.end);
      }
    };
  }
  const time = starts[extent.end]?.find(({sign}) => sign?.type === "schedule-sign" &&
    sign.synsem.head.schedule?.period && sign.synsem.valence.temporal?.independentCadence)?.sign;
  const target = repeat.args.length ? repeat.args[0] : undefined;
  const trailing = !target && time && starts[time.span.end]?.find(({ sign }) => sign?.type === "site-sign" &&
    sign.synsem.valence.site?.coding?.code)?.sign;
  const site = trailing ? trailing.synsem.valence.site?.coding : target?.role === AdviceArgumentRole.Site && target.coding;
  if (!site || !site.code) return;
  const stop = local ? extent.end : trailing ? trailing.span.end : time?.span.end;
  if (!stop) return;
  const after = coordinationEnd(starts, stop, "disjunction");
  if (!after) return;
  const second = measured(after);
  if (!second || second.dose.unit !== first.dose.unit) return;
  if (second.end !== context.limit) {
    const tail = starts[second.end], last = tail?.length === 1 && tail[0].sign;
    if (!last || !terminalDelimiter(last) || last.span.end !== context.limit) return;
  }
  return {
    rankedPartition: true,
    // A separate procedure and a measured administration must each
    // supply its own branch before the preceding phase can join.
    admitsMother: !local ? undefined : (_type: HpsgSign["type"], a: number, b: number, s: HpsgSynsem) =>
      a > link.span.end || b < second.end || !!s.cont.utterance?.links.some(edge => edge.kind === "alternative"),
    admits(a: number, b: number) {
      if (local) {
        if (a < link.span.end && b > first.end)
          return (a === 0 || a === first.end) && (b <= link.span.end || b >= second.end);
        if (a < after && b > stop)
          return (a === link.span.end || a === stop) && (b <= after || b >= second.end);
        return true;
      }
      // An interior argument cannot cross its owner's marker.
      // Only the full prefix can donate an Amount to the Repeat.
      if (a < after && b > stop && (a !== 0 && a !== stop || b > after && b < second.end)) return false;
      return a >= link.span.end || b <= first.end ||
        (a === 0 || a === first.end) && (b <= link.span.end || b >= stop);
    },
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (!u || u.pending || u.members.length !== 3 || u.links.length !== 2 || u.adjuncts?.length) return false;
      const [initial, repeated, other] = u.members;
      const [step, choice] = u.links;
      const selected = repeated.synsem.valence.instructionActions;
      return !initial.choice && !!repeated.choice && repeated.choice.groupId === other.choice?.groupId &&
        repeated.choice.branchId !== other.choice.branchId &&
        step.kind === "sequence" && !!step.phaseBoundary && !step.implicit && !step.condition &&
        choice.kind === "alternative" && !choice.condition && !choice.implicit &&
        initial.synsem.head.dose === first.dose &&
        other.synsem.head.dose === second.dose && initial.synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
        (local ? !repeated.synsem.head.dose && !repeated.synsem.head.schedule :
          repeated.synsem.head.dose === first.dose && !!time &&
          repeated.synsem.head.schedule?.period === time.synsem.head.schedule?.period &&
          repeated.synsem.head.schedule?.periodUnit === time.synsem.head.schedule?.periodUnit &&
          codingEquivalent(repeated.synsem.valence.site?.coding, site)) && !!other.synsem.head.schedule &&
        selected?.length === 1 && selectedActionOrigin(selected[0]) === selectedActionOrigin(repeat);
    }
  };
}

/** Test whether the actual terminal restriction consumes a complete
 * native measured program without changing any of its positions. */
function restrictedMeasuredProgram(context: HpsgClauseContext, starts: LexicalBoundaries): HpsgSign | undefined {
  const actual = sourceTerminalRestriction(context, starts, true);
  if (!actual?.boundary) return;
  const { after, boundary, cut, terminal, target, rule: day } = actual;
  let recipient: HpsgSign | undefined, restriction = actual.guardSign;
  if (target?.length && day) {
    const method = starts[0]?.length === 1 ? starts[0][0].sign : undefined;
    const action = method?.synsem.valence.instructionActions?.[0];
    if (!method || method.synsem.head.method?.headClass !== "administration" || !action ||
        method.synsem.head.method.procedureHead || action.polarity || action.modality ||
        action.span.end !== context.tokens[cut - 1]?.sourceEnd || action.force !== AdviceForce.Sequence) return;
    const at = day.span.start - 1;
    if (!emptyCalendarMarker(starts[at], day.span.start)) return;
    const on = sole(starts[at], sign => isCalendarGovernor(sign.synsem.cont.eventSyntax));
    if (!on || actual.hold.args[0].span?.end !== context.tokens[at - 1]?.sourceEnd) return;
    for (let i = after + 1; i < at; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > at || sign.warnings?.length ||
          sign.type !== "event-nominal-sign" && sign.type !== "event-modifier-sign" &&
          !(sign.type === "schedule-sign" && sign.synsem.head.schedule?.when?.every(t => target.indexOf(t) >= 0))) return;
    }
    recipient = measuredSupport(context, starts, UNIFY_ADJACENT, method, action, cut);
    const times = recipient?.synsem.head.schedule?.when;
    if (!times || times.length < 2 || new Set(times).size !== times.length ||
        times.filter(t => target.indexOf(t) >= 0).length !== 1) return;
    restriction = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, on, day);
  } else {
    if (!context.clinicalCache.explicitPhaseSequence || !actual.guard || actual.time) return;
    recipient = measuredPhaseDomains({ ...context, limit: cut }, starts, UTTERANCE_RULE, UNIFY_ADJACENT)?.product;
  }
  const prefix = recipient, guardSign = restriction;
  if (!guardSign || !prefix || prefix.span.end !== cut) return;
  const preceding = prefix.synsem.cont.utterance;
  if (!target && (!preceding || preceding.pending)) return;
  const candidates: HpsgSign[] = [];
  const headFields = ["dose", "schedule", "method", "route"] as const;
  const suffixRules = target ? [UNIFY_ADJACENT] : [UNIFY_ADJACENT, UTTERANCE_RULE];
  const rows: { sign: HpsgSign }[] = [];
  for (const { sign: hold } of starts[after] ?? []) {
    const row = hold?.synsem.valence.instructionWithholding;
    if (!hold || hold.span.end > guardSign.span.start || row?.length !== 1 ||
        selectedActionOrigin(row[0].frame) !== actual.origin || target && !equalStructuredValues(row[0].target.when, target)) return;
    // A shorter view of the same head cannot span the signed Object.
    if (hold.span.end !== guardSign.span.start) {
      if (target) continue;
      return;
    }
    rows.push({ sign: hold });
  }
  if (!rows.length) return;
  const marker = new DaughterRelationIndex(compileDaughterPlan(MARKED_ADJUNCT_RULE, context));
  const root = new DaughterRelationIndex(compileDaughterPlan(UTTERANCE_RULE, context));
  const preservesPositions = (result: HpsgSign): boolean => {
    const course = result.synsem.cont.utterance;
    if (!course || course.pending) return false;
    // A single restriction selects just its matching position. The
    // other positions keep the Amount and the same coordinated Event.
    if (target && day) {
      const measured = prefix.synsem, times = measured.head.schedule?.when;
      const event = measured.cont.eventSelections?.[0];
      if (!times || !event) return false;
      let i = 0;
      for (const member of course.members) {
        const { head, cont, valence } = member.synsem, local = head.schedule?.when;
        if (member.choice || member.phase || !local?.length ||
            head.dose?.actionBinding?.argument !== measured.head.dose?.actionBinding?.argument ||
            cont.eventSelections?.length !== 1 || cont.eventSelections[0] !== event) return false;
        for (const point of local) {
          if (times[i++] !== point) return false;
          const held = target.indexOf(point) >= 0;
          if (held !== !!cont.clinicalAdjunct?.excludedWeekdays?.length) return false;
          if (!held) {
            if (head.schedule?.dayOfWeek?.length) return false;
            continue;
          }
          const constraint = valence.temporal?.constraints?.[0];
          if (!constraint?.owner || selectedActionOrigin(constraint.owner) !== actual.origin ||
              constraint.sourceRange.start !== guardSign.tokens[0].sourceStart ||
              constraint.sourceRange.end !== actual.hold.span.end ||
              !equalStructuredValues(cont.clinicalAdjunct?.excludedWeekdays, actual.weekdays)) return false;
        }
      }
      return i === times.length;
    }
    if (!preceding || preceding.members.length !== course.members.length) return false;
    for (let at = 0; at < preceding.members.length; at++) {
      const before = preceding.members[at], revised = course.members[at];
      if (before.phase !== revised.phase || !equalStructuredValues(before.choice, revised.choice) ||
          !equalStructuredValues(before.synsem.valence.prn, revised.synsem.valence.prn)) return false;
      for (const key of headFields)
        if (!equalStructuredValues(before.synsem.head[key], revised.synsem.head[key])) return false;
    }
    return true;
  };
  // Index only the positively bound withholding owner. A complete
  // signed predicate requests those lexical views through the native
  // daughter equations; an unrelated lexical row never reaches combine.
  let rejected = false;
  const predicates = target ? [{ sign: guardSign }] : starts[guardSign.span.start] ?? [];
  for (const rule of suffixRules) {
    const plan = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
    for (const { sign: predicate } of predicates) {
      if (!predicate || !target && predicate.type !== "medication-guard-phrase" || predicate.span.end !== actual.end) continue;
      const signed = predicate.synsem.valence.instructionCondition;
      if (!target && (!signed?.predicate || signed.sourceStart !== actual.guard?.sourceStart ||
          signed.sourceEnd !== actual.guard.sourceEnd)) return;
      plan.select(predicate, true, rows, admitted => {
        for (const { sign: hold } of admitted) {
          const suffix = rule.combine(context, hold, predicate);
          if (!suffix || suffix.span.end !== actual.end || !marker.admits(boundary, suffix)) continue;
          const marked = MARKED_ADJUNCT_RULE.combine(context, boundary, suffix);
          if (!marked || marked.type !== "utterance-adjunct-phrase" || !root.admits(prefix, marked)) continue;
          let result = UTTERANCE_RULE.combine(context, prefix, marked);
          if (result && terminal && result.span.end === terminal.span.start && root.admits(result, terminal))
            result = UTTERANCE_RULE.combine(context, result, terminal);
          if (!result || result.span.end !== context.limit ||
              result.consumedTokenIndices.length !== context.limit) continue;
          if (preservesPositions(result)) candidates.push(result);
          else rejected = true;
        }
      });
      if (rejected) return;
    }
  }
  return candidates.length === 1 ? candidates[0] : uniqueIndependentMaximum(candidates, context.limit);
}

// A connector can have a second lexical reading. Keep the readings
// local to the selected argument only when they agree on its boundary.
function emptyArgumentMarker(entries: LexicalBoundaries[number], end: number, kind: "calendar" | "amount") {
  let marker: HpsgSign | undefined, governed = false;
  for (const { sign } of entries ?? []) {
    if (!sign || sign.span.end !== end || sign.warnings?.length) return;
    const { head, valence, cont, nonlocal } = sign.synsem;
    if (kind === "calendar" && sign.type === "event-head-sign") {
      if (isCalendarGovernor(cont.eventSyntax)) governed = true;
    } else if (kind === "amount" && sign.type === "event-modifier-sign" &&
        cont.eventSyntax?.kind === "modifier" && !cont.eventSyntax.article) continue;
    else if (sign.type === "connector-sign" && !marker && !Object.keys(head).length &&
        !Object.keys(valence).length && !Object.keys(cont).length && !Object.keys(nonlocal ?? {}).length) marker = sign;
    else return;
  }
  return kind === "amount" || governed ? marker : undefined;
}

function emptyCalendarMarker(entries: LexicalBoundaries[number], end: number) {
  return emptyArgumentMarker(entries, end, "calendar");
}

/** A following explicit Then can open a new measured phase. The
 * new Method must select a separate Amount and a complete cadence.
 * Neither anaphora nor an incomplete timing is a boundary. */
function laterMeasuredPhase(context: HpsgClauseContext, starts: LexicalBoundaries,
  held: AdviceFrame, boundary: number) {
  if (held.predicate.semanticClass !== "withhold-administration" || held.args.length !== 2) return;
  let end = boundary;
  while (end < context.limit && context.tokens[end].sourceEnd <= held.span.end) end++;
  if (end === boundary || end >= context.limit || context.tokens[end - 1].sourceEnd !== held.span.end) return;
  let link: HpsgSign | undefined;
  for (const { sign } of starts[end] ?? []) {
    if (sign?.type === "event-coordinator-sign") continue;
    const markers = sign?.synsem.cont.instructionRelationMarkers;
    if (!sign || link || sign.type !== "connector-sign" || sign.synsem.cont.coordinationMarker ||
        markers?.length !== 1 || markers[0].implicit || markers[0].kind !== AdviceRelation.Then) return;
    link = sign;
  }
  if (!link) return;
  const successor = selectedMeasuredAction(starts, link);
  if (!successor || successor.span.start < link.tokens[link.tokens.length - 1].sourceEnd) return;
  const head = starts[link.span.end]![0].sign!, amount = starts[head.span.end]![0].sign!;
  if (head.synsem.head.method?.headClass !== "administration" || head.synsem.head.method.procedureHead ||
      successor.span.end !== amount.tokens[amount.tokens.length - 1].sourceEnd) return;
  const items = starts[amount.span.end], timing = items?.length === 1 ? items[0].sign : undefined;
  const schedule = timing?.synsem.head.schedule;
  if (!timing || timing.type !== "schedule-sign" || !schedule?.frequency || !schedule.period || !schedule.periodUnit ||
      schedule.when || schedule.dayOfWeek || schedule.timeOfDay || !schedule.sourceRanges?.length) return;
  if (timing.span.end !== context.limit && (timing.span.end + 1 !== context.limit ||
      !soleSequenceLink(starts[timing.span.end])?.synsem.cont.instructionRelationMarkers?.[0]?.implicit)) return;
  return { link, head, amount, successor, schedule, stop: timing.span.end };
}

/** A clinical guard can follow a complete withholding Action.
 * Keep every coextensive lexical reading, including a possible
 * indication. Only an actual scoped withholding can discharge it. */
function laterHoldCondition(context: HpsgClauseContext, starts: LexicalBoundaries, held: AdviceFrame,
  first: HpsgSign) {
  if (first.type !== "medication-guard-phrase" || held.predicate.semanticClass !== "withhold-administration" ||
      !first.span.start || context.tokens[first.span.start - 1].sourceEnd !== held.span.end) return;
  const terminal = soleSequenceLink(starts[first.span.end]);
  if (first.span.end !== context.limit && (first.span.end + 1 !== context.limit ||
      !terminal?.synsem.cont.instructionRelationMarkers?.[0]?.implicit)) return;
  const condition = first.synsem.valence.instructionCondition;
  if (!condition?.clinicalCondition || condition.sourceStart !== first.tokens[0].sourceStart ||
      condition.sourceEnd !== first.tokens[first.tokens.length - 1].sourceEnd) return;
  for (const { sign } of starts[first.span.start] ?? []) {
    const reading = sign?.synsem.valence.instructionCondition;
    if (sign?.type !== first.type || sign.span.end !== first.span.end || !reading ||
        reading.sourceStart !== condition.sourceStart || reading.sourceEnd !== condition.sourceEnd ||
        !equalStructuredValues(reading.clinicalCondition, condition.clinicalCondition)) return;
  }
  return { condition, span: first.span };
}

function orderedTimeDaughters(first: number, sequence: { end: number }, left: HpsgSign, right: HpsgSign): boolean {
  // The Action selects each Time argument in source order. A complete
  // scalar Event already exhausts its head and nominal alternatives.
  // The only remaining interior deductions are marking that Event
  // and adding it to the preceding coordinated Event. Keep the actual
  // Event rule, its ordered daughters and the entire calendar outside.
  if (left.span.start < sequence.end && right.span.end > first) {
    if (left.span.start < first) {
      if (right.span.end < sequence.end) return false;
    } else if (right.span.end > sequence.end) {
      if (left.span.start !== first) return false;
    } else if (left.type === "event-coordinator-sign") {
      if (right.type !== "event-complement-phrase") return false;
    } else if (left.span.start !== first || right.type !== "event-coordination-tail" ||
        left.type !== "event-complement-phrase" && left.type !== "event-coordination-phrase") return false;
  }
  return true;
}

// An event can be marked before it joins a coordinated group. It
// cannot independently take the group's shared calendar. The measured
// Action owns the sequence, including the neutral governor reading.
function measuredTimeInterval(start: number, stop: number, head: number, first: number,
  times: NonNullable<ReturnType<typeof measuredEventComplements>>, boundary: number, calendar: boolean): boolean {
  if (calendar) {
    if (start === head) return stop <= first || stop === times.end || stop >= boundary;
    if (start < times.end && times.end < stop && stop < boundary) return false;
  }
  if (start > head && start < times.end) {
    if (start < first) return stop <= first;
    if (stop > times.end && start > times.entrance) return false;
    const bound = times.inside.get(start);
    if (bound && stop > bound) return false;
  }
  return true;
}

/** An independent Method and its own Amount form a source boundary.
 * Keep both marker transports and the local argument alternatives.
 * The selected root must re-establish the actual lexical ownership. */
function independentMeasuredMember(context: HpsgClauseContext, starts: LexicalBoundaries,
  indicated: HpsgClauseContext["clinicalCache"]["indicationSuccessor"], nativeGrammar: boolean, observed = false) {
  const procedure = indicated?.procedure;
  const prn = procedure && indicated && starts[indicated.start]?.find(entry =>
    entry.sign?.synsem.valence.prn?.sourceRange === indicated.range)?.sign;
  const extent = context.clinicalCache.measuredEntrance;
  const incoming = prn ? soleSequenceLink(starts[prn.span.end]) : extent?.previous;
  // A measured Event can also open the whole clause. Require the
  // same signed successor proof as for an independent later Method.
  const opening = !incoming && !indicated && extent === undefined && starts[0]?.length === 1
    ? starts[0][0].sign?.synsem.valence.instructionActions?.[0] : undefined;
  if ((!incoming && !opening) || (procedure && !prn)) return;
  const adjacent = incoming?.type === "site-sign";
  const qualified = incoming?.type === "prn-sign" || incoming?.type === "schedule-sign" ? incoming : undefined;
  const link = adjacent || qualified ? undefined : incoming;
  const owner = prn && indicated ? indicated.owner : extent?.owner ?? opening;
  if (!owner) return;
  const next = incoming?.span.end ?? 0;
  const end = link?.span.start ?? next;
  const edge = qualified ? { start: context.tokens[end - 1].sourceEnd, end: context.tokens[next].sourceStart }
    : link?.synsem.cont.instructionRelationMarkers![0].sourceRange;
  const priorEnd = edge?.start ?? owner.span.start;
  const source = owner.span.start;
  const head = starts[next]?.[0].sign, method = head?.synsem.head.method;
  if (!head || method?.headClass !== "administration" || method.procedureHead || method.supportVerb ||
      method.sourceRange?.start !== source) return;
  const amount = starts[head.span.end]?.[0].sign, dose = amount?.synsem.head.dose;
  if (!amount || !dose?.actionBinding || selectedActionOrigin(dose.actionBinding.frame) !== owner) return;
  const argument = dose.actionBinding.argument;
  if (opening && (opening.polarity || opening.modality || opening.force !== AdviceForce.Sequence ||
      dose.actionBinding.preparation || opening.args.some(a => a !== argument && a.role !== AdviceArgumentRole.Time) ||
      context.clinicalCache.argumentSuccessors?.get(amount.span.end)?.origin.predicate.semanticClass !== "withhold-administration")) return;
  const planned = observed || canPlanNativeUnification(context.deps);
  const phase = extent && planned && !procedure && context.clinicalCache.explicitPhaseSequence
    ? laterMeasuredPhase(context, starts, extent.following, extent.boundary) : undefined;
  let guarded: ReturnType<typeof laterHoldCondition>;
  let choice: ReturnType<typeof weekdayChoiceExtent> = undefined;
  for (const entries of starts) for (const { sign } of entries ?? []) {
    if (!sign || sign === link) continue;
    if (sign.type === "event-coordinator-sign" && sign.span.start === end && sign.span.end === next) continue;
    if (!procedure && sign.synsem.valence.instructionCondition) {
      if (!planned || !extent || indicated || phase) return;
      guarded ??= laterHoldCondition(context, starts, extent.following, sign);
      if (!guarded || sign.span.start !== guarded.span.start) return;
    }
    if (!procedure && (sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length ||
        sign.synsem.valence.instructionReferences ||
        sign.synsem.cont.condition || sign.synsem.cont.guard || sign.synsem.cont.regimenAdjustment ||
        sign.type === "guard-marker-sign")) return;
    if (sign.synsem.cont.coordinationMarker?.coordination === "disjunction") {
      choice ??= weekdayChoiceExtent(context, starts, owner, next);
      if (!choice || sign.span.start < choice.start || sign.span.end >= choice.end) return;
    }
    const left = sign.span.start < end;
    if (left ? sign.span.end > end : sign.span.start < next) return;
    const { head: local, valence, cont } = sign.synsem;
    if (valence.relativeInterval || valence.instructionSiteEllipsis || cont.utterance ||
        local.method?.doseReference || local.method?.requiresPreparation) return;
    if (!left && (local.dose && local.dose !== dose && sign !== phase?.amount ||
        local.method && sign !== head && sign !== phase?.head)) return;
    if (phase && (sign.span.start < phase.link.span.start && sign.span.end > phase.link.span.start ||
        sign.span.start < phase.link.span.end && sign.span.end > phase.link.span.end ||
        sign.synsem.valence.prn || sign.synsem.valence.instructionConditionAntecedents)) return;
    for (const action of valence.instructionActions ?? []) {
      if (left ? action.span.end > priorEnd : action.span.start < source) return;
      for (const arg of action.args)
        if (arg.span && (left ? arg.span.end > priorEnd : arg.span.start < source)) return;
    }
  }
  // bindTimedArgumentExtent has proved each interior position belongs
  // to this measured Method up to an independent Action. A Time
  // fragment cannot take that Action before meeting its own governor.
  // Permit both transports of the delimiter and every local reading.
  const successors = context.clinicalCache.argumentSuccessors;
  const selected = extent && extent.previous === incoming && extent.owner === owner ? extent : undefined;
  const route = selected?.route;
  const explicit = route?.type === "route-sign" ? route : undefined;
  const first = explicit?.span.end ?? amount.span.end;
  const outside = selected?.following ?? successors?.get(first)?.origin;
  let boundary = selected?.boundary ?? first;
  if (!selected && outside && successors && outside !== owner) {
    while (boundary < context.limit && successors.get(boundary)?.origin === outside) boundary++;
    if (boundary === context.limit || context.tokens[boundary - 1].sourceEnd !== owner.span.end ||
        outside.span.start < context.tokens[boundary].sourceEnd) boundary = first;
  }
  const following = boundary > first ? outside : undefined;
  if ((!procedure && !following) || (opening && !choice)) return;
  // A registered chart without an observer projection can still
  // compare the same selected Route and Event evidence at its roots.
  const coordinating = following?.predicate.semanticClass === "withhold-administration" &&
    link?.synsem.cont.coordinationMarker?.coordination === "conjunction";
  const choicePositions: string[] | undefined = choice ? [] : undefined;
  const registeredHold = !planned && !choice && selected && following?.predicate.semanticClass === "withhold-administration";
  const events = following && (coordinating || route || planned || registeredHold) ?
    measuredEventComplements(context, starts, owner, first, boundary, following, choicePositions, observed) : undefined;
  // An unrestricted provider chart can still compare the completed
  // roots of a selected Hold. Leave unrelated registration alone.
  const times = planned || route || coordinating || events?.selection ? events : undefined;
  if (choice && (!times || times.end !== choice.start || boundary !== choice.end ||
      following?.predicate.semanticClass !== "withhold-administration" || !canPlanNativeUnification(context.deps))) return;
  const days = times && times.end < boundary
    ? times.weekdays ?? measuredWeekdayComplement(starts, times.end, boundary, times.selection && { single: true }) : undefined;
  const calendar = times && days ? times : undefined;
  const terminal = (calendar || opening || choice && procedure) && soleSequenceLink(starts[context.limit - 1]);
  const final = terminal && terminal.synsem.cont.instructionRelationMarkers?.[0].implicit &&
    following?.span.end === context.tokens[terminal.span.start - 1].sourceEnd;
  // Withholding a selected part of a coordinated Event needs
  // its own weekday. A delimiter already attached to the measured
  // phrase would close it before its Time positions can separate.
  const selection = !choice && calendar?.selection && planned
    ? calendar.selection : undefined;
  const ending = guarded?.span.start ?? phase?.link.span.start ?? (final && terminal ? terminal.span.start : context.limit);
  const time = following?.args[1];
  // The Hold selects one complete Time argument. A coordinated
  // weekday group must be governed as a whole, even when only some
  // of those weekdays overlap the original measured schedule.
  function heldCalendar(begin: number, end: number) {
    if (end <= begin || !time?.span || time.relation !== AdviceRelation.On || time.role !== AdviceArgumentRole.Time ||
        time.span.end !== following?.span.end || time.span.end !== context.tokens[end - 1].sourceEnd) return;
    let at = end - 1;
    while (at > begin && context.tokens[at].sourceStart > time.span.start) at--;
    if (at <= begin || context.tokens[at].sourceStart !== time.span.start) return;
    const first = starts[at], day = first?.length === 1 ? first[0].sign : undefined;
    if (!day || day.type !== "schedule-sign" || day.warnings?.length || !day.tokens.length ||
        day.tokens[0].sourceStart !== time.span.start || day.synsem.head.schedule?.dayOfWeek?.length !== 1) return;
    const held = day.span.end === end ? day.synsem.head.schedule.dayOfWeek :
      measuredWeekdayComplement(starts, at - 1, end);
    if (!held || held.some((day, index) => held.indexOf(day) !== index)) return;
    return { held, at };
  }
  const exclusion = selection && days && following && following.args.length === 2 &&
    following.args[0].role === AdviceArgumentRole.Object ? heldCalendar(boundary, ending) : undefined;
  const restriction = exclusion && days && selection
    ? { ...exclusion, days, covered: days.some(day => exclusion.held.indexOf(day) >= 0), ...selection } : undefined;
  // selectCalendarRestriction retains every authored day when the
  // matching exclusion would otherwise erase the whole calendar.
  // In that case both the positive and negative facts are required.
  const excludedDomain = restriction?.days.every(day => restriction.held.indexOf(day) >= 0);
  const partition = restriction && restriction.count && restriction.uncovered;
  // A disjoint target can leave a coordinated prefix intact.
  // Its rejoined positions must prove the shared measured Route
  // independently of a match with the withholding predicate.
  const disjointRoute = !qualified && route && !choice && !restriction?.count;
  if (disjointRoute && (!planned || !restriction || !calendar?.rejoin || indicated)) return;
  if (phase && (!partition || !restriction.covered)) return;
  if (guarded && (!partition || !restriction.covered || !calendar?.rejoin)) return;
  // Both a form's route and an authored Route can accompany every
  // member of the selected partition. An explicit Route must also
  // keep its own source on each actual administration.
  function ownsRoute(b: HpsgSynsem): boolean {
    return !route || b.head.route?.code === route.synsem.head.route?.code &&
      (!explicit || !!b.head.route?.sourceRanges?.some(range =>
        equalStructuredValues(range, explicit.synsem.head.route?.sourceRange)));
  }
  // The two governors belong to the measured Calendar and the
  // weekday of the withholding Action respectively.
  const native = restriction && planned;
  const sharedOn = native && calendar && emptyCalendarMarker(starts[calendar.end], calendar.end + 1);
  const heldOn = native && restriction && emptyCalendarMarker(starts[restriction.at - 1], restriction.at);
  const sequence = native && calendar?.atomic ? calendar : undefined;
  function acceptsCalendar(left: HpsgSign, right: HpsgSign): boolean {
    if (sequence && !orderedTimeDaughters(first, sequence, left, right)) return false;
    // The previous local cadence cannot supply this measured head.
    // Keep its complete daughters on both sides until the actual
    // independent link and the selected calendar have been witnessed.
    if (qualified && left.span.start < next && right.span.end > next &&
        (left.span.end !== next || !left.synsem.head.schedule || !left.synsem.head.method ||
          qualified.type === "prn-sign" && !left.synsem.valence.prn || !right.synsem.cont.utterance)) return false;
    if (sharedOn && (left === sharedOn || right === sharedOn) ||
        heldOn && (left === heldOn || right === heldOn)) return false;
    // The Hold locally asks for its entire Time. Let all of its
    // daughters compete. Only when it leaves that local interval
    // does the measured recipient require the selected On relation.
    if (heldOn && restriction && left.span.start <= boundary && right.span.end === ending &&
        (right.span.start === boundary || right.span.start === restriction.end)) {
      // No daughter to the left of the Hold can contribute one of
      // its weekdays. The first governed constraint must include
      // the whole group before that group can modify the recipient.
      const whole = restriction.held.length > 1 && left.span.start < boundary;
      let first = true;
      for (const c of right.synsem.valence.temporal?.constraints ?? []) {
        if (!c.owner || selectedActionOrigin(c.owner) !== following || !c.value.dayOfWeek?.length) continue;
        if (c.value.dayOfWeek[0] === restriction.held[0] && c.sourceRange.start === time?.span?.start) return false;
        if (whole && first && (c.value.dayOfWeek[0] !== restriction.held[0] ||
            c.sourceRange.start !== heldOn.tokens[0].sourceStart || c.sourceRange.end !== following?.span.end)) return false;
        first = false;
      }
    }
    return true;
  }
  function local(start: number, stop: number) {
    // A governed Time is one argument. The governor cannot move
    // into either predicate before the end of its own day list.
    if (sharedOn && start <= sharedOn.span.start && stop > sharedOn.span.start && stop < boundary ||
        heldOn && start <= heldOn.span.start && stop > heldOn.span.start && stop < ending) return false;
    // Both governors have been selected. Close the complete calendar
    // on the measured head, and the condition on the withholding
    // predicate. Neither may take the other's individual daughters.
    if (sharedGuard) {
      if (calendar && start === calendar.end && stop < boundary) return false;
      if (start < boundary && stop > boundary) return false;
      if (sequence && start >= first && start < sequence.end && stop > sequence.end) return false;
      if (start === boundary) return stop === sharedGuard.span.end;
      if (start > boundary && stop > ending && start < ending)
        return stop === sharedGuard.span.end && start === restriction?.end;
      if (start === ending && stop > sharedGuard.span.end) return false;
    }
    if (phase && stop > ending) return start >= ending;
    // A closing weekday belongs to its Event. Only an intervening
    // delimiter can move between the Event and its Hold.
    if (partition && restriction.covered && start < boundary && stop > boundary && stop === restriction.end) return false;
    // A common Hold modifies the entire joined Event. The untimed
    // Site supplies a single action on that recipient and cannot be
    // added independently after its positions have been projected.
    if (coordinated && calendar?.whole && site && restriction && start < boundary && stop > boundary) return false;
    if (times && !measuredTimeInterval(start, stop, next, first, times, boundary, !!calendar)) return false;
    if (calendar && start === next) return true;
    if (calendar && final && start > next && stop === context.limit) return false;
    return !following || start >= boundary || stop <= boundary ||
      context.tokens[stop - 1].sourceEnd <= following.span.start;
  }
  if (times?.weekdays && !restriction) return;
  const args = owner.args, timeEnd = times?.timeEnd ?? args.length;
  function ownsTimes(row: HpsgUtteranceMember, previous: HpsgSynsem): boolean {
    if (!following) return true;
    // Require the actual selected Time nominals in source order, for
    // both a single coordinated Event and separate Event projections.
    const events = row.synsem.cont.eventSelections;
    let cursor = 0;
    if (events) for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (!event.owner || selectedActionOrigin(event.owner) !== owner) continue;
      if (event.representation !== "schedule") return false;
      // When calendar positions rejoin, each daughter still carries
      // the very same selected Event. Its ordered Time arguments
      // belong to the one source phrase, once for all these positions.
      // A bare preceding instruction can still be a shared directive
      // on the measured course. Require its own dose or timing first.
      if (times && i && event === events[0] && row.daughters?.length === events.length &&
          (previous.head.dose?.actionBinding || previous.valence.temporal?.independentCadence ||
            previous.valence.prn?.enabled) &&
          row.daughters[i].synsem.cont.eventSelections?.[0] === event &&
          row.daughters[0].synsem.cont.eventSelections?.[0] === event) continue;
      for (const { nominal } of event.daughters) {
        while (cursor < timeEnd && args[cursor].role !== AdviceArgumentRole.Time) cursor++;
        if (cursor === timeEnd) return false;
        const span = args[cursor++]?.span;
        if (!span || context.tokens[nominal.start]?.sourceStart !== span.start ||
            context.tokens[nominal.end - 1]?.sourceEnd !== span.end) return false;
      }
    }
    for (; cursor < timeEnd; cursor++) if (args[cursor].role === AdviceArgumentRole.Time) return false;
    return true;
  }
  // A restriction can also cover the entire coordinated Event.
  // Its projections then rejoin as a single measured member. Even
  // after a bare procedure, a proved common exclusion leaves no
  // remaining position on which the procedure could be shared.
  function allPositionsHeld(row: HpsgUtteranceMember): boolean {
    const daughters = row.daughters, b = row.synsem;
    const excluded = b.cont.clinicalAdjunct?.excludedWeekdays;
    const events = b.cont.eventSelections, event = events?.[0];
    if (!calendar || !following || following.predicate.semanticClass !== "withhold-administration" ||
        !excluded?.length || !daughters || daughters.length < 2 || !event ||
        events?.length !== daughters.length || event.daughters.length !== daughters.length ||
        b.head.schedule?.when?.length !== daughters.length) return false;
    for (let i = 0; i < daughters.length; i++) {
      const part = daughters[i].synsem, when = part.head.schedule?.when;
      if (events[i] !== event || part.cont.eventSelections?.[0] !== event ||
          part.head.dose?.actionBinding?.argument !== argument || when?.length !== 1 ||
          !equalStructuredValues(part.cont.clinicalAdjunct?.excludedWeekdays, excluded) ||
          !part.valence.instructionWithholding?.some(hold => selectedActionOrigin(hold.frame) === following &&
            (hold.target.when?.indexOf(when[0]) ?? -1) >= 0)) return false;
    }
    return ownsTimes(row, b);
  }
  // A direct procedure can be realized as a directive on the
  // measured member itself. It must close its own selected Site and
  // any local indication before the actual implicit link. A
  // procedure with no independent calendar can precede a whole
  // partition of the same Amount without selecting each Time.
  function selectedInstruction(u: NonNullable<HpsgSynsem["cont"]["utterance"]>): boolean {
    const rows = u.members;
    if (!times || !following || procedure || indicated && indicated.owner !== owner || !rows.length) return false;
    const first = rows[0], initial = first.synsem, actions = initial.valence.instructionActions;
    const step = actions?.[0], administration = actions?.[1];
    const directive = closed && step && selectedActionOrigin(step) === selectedActionOrigin(closed) &&
      step.force === closed.force && step.polarity === closed.polarity && step.modality === closed.modality &&
      step.args.length === closed.args.length && step.args.every((a, i) => a === closed.args[i]);
    if (!step || !administration || selectedActionOrigin(administration) !== owner ||
        step.span.start !== context.tokens[0].sourceStart || step.span.end !== context.tokens[end - 1].sourceEnd ||
        step.modality) return false;
    if (directive && step.force === AdviceForce.Warning) {
      // An explicit caution does not order the administration. Require
      // the warning itself and keep the measured Action independent.
      if (step.polarity !== AdvicePolarity.Negate || administration.span.start !== source ||
          !initial.valence.instructionDirectives?.some(d => d.explicit && d.frame === step) ||
          initial.cont.instructionRelations?.some(r => r.from.action === step || r.to.action === step)) return false;
    } else if (step.polarity || step.force !== AdviceForce.Sequence ||
        !initial.cont.instructionRelations?.some(r => r.kind === AdviceRelation.Then && r.implicit &&
          r.from.action === step && r.to.action === administration &&
          !!edge && r.sourceRange.start === edge.start && r.sourceRange.end === edge.end)) return false;
    const site = step.args[0], manner = step.args[step.args.length - 1];
    if (directive) {
      if (initial.valence.site && initial.valence.site.actionOwner !== step ||
          rows.length !== 1 || first.sourceRange.start !== step.span.start) return false;
    } else if (initial.valence.site?.actionOwner !== step || site?.role !== AdviceArgumentRole.Site ||
        site.relation || !site.span || site.span.end !== selectedActionOrigin(step).span.end ||
        !site.conceptId && !site.coding?.code) return false;
    const single = step.args.length <= 1;
    if (!directive && single) {
      if (joinedSite && rows.length === 1) {
        const binding = initial.head.dose?.actionBinding;
        return selectedActionOrigin(step) === joinedSite && !first.choice && !first.allowance &&
          !!binding && !binding.preparation && binding.argument === argument &&
          selectedActionOrigin(binding.administration ?? binding.frame) === owner && !initial.valence.prn &&
          !!initial.head.method && selectedActionOwnsMethod(owner, initial.head.method) && allPositionsHeld(first);
      }
      if (!localSite || selectedActionOrigin(step) !== localSite || rows.length < 2 && !times.weekdays) return false;
    } else if (!single && (manner?.role !== AdviceArgumentRole.Manner || !manner.span || manner.span.end !== step.span.end ||
        !ownsProcedureIndication(step, manner) ||
        indicated && (manner.span.start !== indicated.range.start || manner.span.end !== indicated.range.end) ||
        step.args.length !== 2 && !(step.args.length === 3 && step.args[1].role === AdviceArgumentRole.Time &&
          initial.valence.temporal?.constraints?.some(c =>
            c.owner === step && c.argument === step.args[1] && c.selectedScope === "procedure")))) return false;
    let found = false;
    const count = phase ? rows.length - 1 : rows.length;
    for (let i = 0; i < count; i++) {
      const row = rows[i], b = row.synsem, binding = b.head.dose?.actionBinding;
      if (single && (row.daughters?.length || b.head.schedule?.when?.length !== 1 ||
          !b.head.schedule.dayOfWeek?.length || i && b.valence.instructionActions?.some(action =>
            selectedActionOrigin(action) === localSite))) return false;
      if (i && (row.sourceRange.start !== source || b.valence.site || !u.links.some(link =>
          link.from === i - 1 && link.to === i && link.kind === "coordination" && link.implicit &&
          !link.condition && link.sourceRange.start === source && link.sourceRange.end === owner.span.end))) return false;
      if (row.phase !== first.phase || row.choice || row.allowance || !binding || binding.preparation ||
          selectedActionOrigin(binding.administration ?? binding.frame) !== owner || binding.argument !== argument ||
          b.valence.prn || !b.head.method || !selectedActionOwnsMethod(owner, b.head.method) ||
          !ownsTimes(row, initial)) return false;
      if (b.valence.instructionActions?.some(action => selectedActionOrigin(action) === following)) found = true;
    }
    return found;
  }
  // A bare procedure can accompany every position of a rejoined
  // Event. Open its Site with the measured calendar on an overt
  // shared dependency. Other readings can still reopen on failure.
  // A completed procedural step or explicit warning can precede a
  // separately measured weekday. Its original arguments, force and
  // polarity must survive the implicit link to the administration.
  const closed = times?.weekdays && restriction && !indicated && soleSequenceLink(starts[end]) === link &&
    starts[0]?.find(({ sign }) => {
      if (sign?.type !== "instruction-sign" || sign.span.end !== end || sign.synsem.valence.instructionWithholding?.length) return false;
      const action = sign.synsem.valence.instructionActions?.[0];
      if (!action || action.modality || action.args.length > 1) return false;
      if (action.polarity === AdvicePolarity.Negate)
        return !action.args.length && warningBody(sign, 0, sign.tokens.length - 1, true);
      const role = action.args[0]?.role;
      return (!role || role === AdviceArgumentRole.Site || role === AdviceArgumentRole.Manner) &&
        closedProcedure(context, sign, true);
    })?.sign?.synsem.valence.instructionActions?.[0];
  const prior = starts[0]?.[0].sign;
  const step = prior?.synsem.valence.instructionActions?.[0], nominal = step?.args[0];
  const bare = times && end && !indicated && following && prior?.synsem.head.method?.procedureHead &&
    step && step.force === AdviceForce.Sequence && !step.polarity && !step.modality &&
    step.args.length === 1 && nominal?.role === AdviceArgumentRole.Site && !nominal.relation &&
    nominal.span?.start === context.tokens[prior.span.end]?.sourceStart &&
    nominal.span?.end === step.span.end && step.span.end === context.tokens[end - 1].sourceEnd &&
    selectedActionOwnsMethod(step, prior.synsem.head.method) ? selectedActionOrigin(step) : undefined;
  // An independent application can instead have an overt
  // locative governor. It closes its own Site before the delimiter,
  // even without a local dose, frequency or indication.
  const site = calendar && prior ? starts[prior.span.end]?.find(({ sign }) =>
    sign?.type === "site-sign" && sign.span.end === end)?.sign?.synsem.valence.site : undefined;
  const locative = site && !indicated && prior?.synsem.head.method && !prior.synsem.head.method.procedureHead &&
    step && step.force === AdviceForce.Sequence && !step.polarity && !step.modality && step.args.length === 1 &&
    nominal?.role === AdviceArgumentRole.Site && nominal.relation && nominal.span?.end === step.span.end &&
    site.locativeGovernor === nominal.relation && step.span.end === context.tokens[end - 1].sourceEnd &&
    selectedActionOwnsMethod(step, prior.synsem.head.method) ? selectedActionOrigin(step) : undefined;
  const complete = (locative || bare && site && calendar?.whole) && soleSequenceLink(starts[end]) === link;
  // The signed medication sense can refine a different lexical
  // predicate. A common origin alone cannot specialize the verb,
  // require the actual withholding daughter on every reading.
  const refined = restriction && starts[restriction.end]?.every(({ sign }) =>
    sign?.synsem.valence.instructionWithholding?.[0].frame.predicate.semanticClass === "withhold-administration");
  const coordinated = bare && calendar && (coordinating ||
    refined && link?.synsem.cont.coordinationMarker?.coordination === "conjunction");
  // An adjectival projection can close the Site inside a complete
  // procedural instruction even without a direct Site sign.
  const instruction = bare && calendar?.whole && !site && starts[0]?.some(({ sign }) =>
    sign?.type === "instruction-sign" && sign.span.end === end &&
    sign.synsem.valence.instructionActions?.[0] === step);
  // Keep both ways of closing an independent procedure. When
  // separate positions take one measured Event, the implicit Then
  // can attach the Site once to the first member. A rejoined
  // position still admits the existing shared instruction.
  const localSite = calendar && !calendar.whole && !calendar.rejoin && site &&
    soleSequenceLink(starts[end]) === link && (restriction || following?.predicate.semanticClass === "withhold-administration")
      ? bare : undefined;
  // When every selected position receives the same Hold, all of
  // them can rejoin. The preceding Site is still a single procedure.
  const joinedSite = complete && restriction && calendar?.whole ? bare : undefined;
  let shared = calendar?.rejoin || coordinated || instruction || localSite ? bare : undefined;
  if (qualified && (!restriction || planned && (!sharedOn || !heldOn) || phase || guarded || indicated)) return;
  if ((disjointRoute || guarded) && (!bare || !sharedOn || !heldOn)) return;
  if (adjacent && (!bare || !shared || !sharedOn || !heldOn || indicated ||
      !site || site !== incoming.synsem.valence.site)) return;
  const sharedGuard = guarded && site && restriction && restriction.end > boundary &&
    soleSequenceLink(starts[end]) === link && link?.synsem.cont.instructionRelationMarkers?.[0].implicit
    ? guarded : undefined;
  const transfer = procedure && indicatedTransfer(context, starts, procedure);
  // An independent left member may itself contain selected directives.
  // Reuse their argument boundaries and verify them up to the actual join.
  const prefix = planned && !opening ? selectedDirectiveDomains(context, starts, end) : undefined;
  const fronted = choice && !opening && !prefix && !procedure && step && step.span.start === context.tokens[0].sourceStart &&
    step.span.end === (indicated ? context.tokens[indicated.start - 1]?.sourceEnd : context.tokens[end - 1].sourceEnd) &&
    untimedProcedureStep(step) ? selectedActionOrigin(step) : undefined;
  // A procedure with its own cadence can close independently.
  // An untimed step must travel with the one shared dose instead.
  if (choice && route && !fronted && (!indicated || !procedure && !prefix)) return;
  // A sequence marker can also express coordination. Do not
  // distribute a measured hold over an undosed procedure once
  // its own Site and every medication position are closed.
  function admitsProcedureJoin(left: HpsgSign, right: HpsgSign): boolean {
    // A marked administration may already have received the Hold
    // before its terminal delimiter. It has the same measured owner.
    if (left.span.start || left.span.end !== end || right.span.end !== context.limit &&
        !(phase && right.span.end === ending) &&
        !(guarded && right.span.end === guarded.span.end) &&
        !(route && final && right.span.end === terminal.span.start)) return true;
    const v = left.synsem.valence, action = v.instructionActions?.[0], group = right.synsem.cont.utterance;
    if (!action || selectedActionOrigin(action) !== bare || v.site?.actionOwner !== action ||
        left.synsem.head.dose || left.synsem.head.schedule || !group?.members.length) return true;
    let held = false;
    for (const row of group.members) {
      if (row.choice || row.allowance || row.sourceRange.start !== source ||
          row.synsem.head.dose?.actionBinding?.argument !== argument || !ownsTimes(row, row.synsem)) return true;
      if (row.synsem.valence.instructionWithholding?.some(h => selectedActionOrigin(h.frame) === following) ||
          guarded && row.synsem.cont.scopedAdministrations?.some(scope =>
            scope.condition.boundWithholdingActions?.some(a => selectedActionOrigin(a) === following))) held = true;
    }
    return !held;
  }
  // Revalidate the actual weekday and both sides of the partition.
  // A Hold outside the authored weekdays remains an explicit
  // exclusion. Neither side loses an original day, and both
  // transports of the Hold delimiter are still admitted.
  function assignedHold(rows: readonly HpsgUtteranceMember[]): boolean {
    if (!restriction) return true;
    let selected = 0, other = false, bound = false, joined = false;
    for (const row of rows) {
      const b = row.synsem;
      if (b.head.dose?.actionBinding?.argument !== argument) continue;
      const constraints = b.valence.temporal?.constraints;
      // A weekday selected as a Time argument keeps its measured
      // owner. The free Calendar has no owner at this boundary.
      if (sharedOn && !constraints?.some(c => c.value.dayOfWeek?.length &&
          c.sourceRange.start === sharedOn.tokens[0].sourceStart &&
          (times?.weekdays ? c.owner && selectedActionOrigin(c.owner) === owner : !c.owner))) return false;
      if (!ownsRoute(b)) return false;
      const when = b.head.schedule?.when, days = b.head.schedule?.dayOfWeek;
      if (!when?.length || !days?.length || row.choice || row.allowance) return false;
      if (disjointRoute && when.length > 1 && row.daughters?.length === when.length &&
          ownsTimes(row, b)) joined = true;
      for (const day of restriction.days) if (restriction.held.indexOf(day) < 0 && days.indexOf(day) < 0) return false;
      for (const day of days) if (restriction.days.indexOf(day) < 0) return false;
      let requested = 0;
      if (heldOn) for (const c of constraints ?? []) {
        if (!c.owner || selectedActionOrigin(c.owner) !== following || !c.value.dayOfWeek?.length) continue;
        if (c.value.dayOfWeek.length !== 1 || c.value.dayOfWeek[0] !== restriction.held[requested] ||
            !requested && (c.sourceRange.start !== heldOn.tokens[0].sourceStart ||
              c.sourceRange.end !== following.span.end)) return false;
        requested++;
      }
      const targetTime = requested === restriction.held.length;
      if (targetTime) bound = true;
      for (const position of when) {
        if (restriction.target.indexOf(position) < 0) {
          if (restriction.covered) for (const day of restriction.days) if (days.indexOf(day) < 0) return false;
          if (guarded && (b.cont.clinicalAdjunct?.conditionTarget || b.valence.prn ||
              b.valence.instructionActions?.some(action => selectedActionOrigin(action) === following))) return false;
          other = true;
        } else {
          if (guarded) {
            const { condition: guard } = guarded;
            const clinical = b.cont.clinicalAdjunct, target = clinical?.conditionTarget;
            // The conditional carries the weekday target. The
            // schedule itself must retain all its original days.
            if (!equalStructuredValues(days, restriction.days) ||
                clinical?.excludedWeekdays?.length || b.valence.prn?.enabled ||
                !target || !equalStructuredValues(target.excludedWeekdays, restriction.held) ||
                (target.when?.indexOf(position) ?? -1) < 0 || !target.sourceActionRanges?.some(r =>
                  r.start === following?.span.start && r.end === following?.span.end) ||
                target.condition?.kind !== "not" ||
                !equalStructuredValues(target.condition.condition, guard.clinicalCondition) ||
                !b.valence.instructionActions?.some(op => selectedActionOrigin(op) === following) ||
                !b.cont.scopedAdministrations?.some(({ condition }) =>
                  condition.sourceStart === guard.sourceStart &&
                  condition.sourceEnd === guard.sourceEnd &&
                  condition.targetStart === following?.span.start && condition.targetEnd === following?.span.end &&
                  condition.boundWithholdingActions?.length === 1 &&
                  selectedActionOrigin(condition.boundWithholdingActions[0]) === following)) return false;
            bound = true;
            selected++;
            continue;
          }
          if (heldOn && !targetTime) return false;
          const excluded = b.cont.clinicalAdjunct?.excludedWeekdays;
          if (excludedDomain) {
            if (!equalStructuredValues(days, restriction.days)) return false;
          } else for (const day of restriction.held) if (days.indexOf(day) >= 0) return false;
          if (!equalStructuredValues(excluded, restriction.held) ||
              !b.valence.instructionWithholding?.some(h => selectedActionOrigin(h.frame) === following &&
                (h.target.when?.indexOf(position) ?? -1) >= 0)) return false;
          selected++;
        }
      }
    }
    // A disjoint target is still an authored local Time. Do not
    // remove any of the administration's own positions or weekdays.
    return (!disjointRoute || joined) && other === restriction.uncovered &&
      selected === restriction.count && (!heldOn || bound);
  }
  // The independently selected Amount must reach every Event in
  // every weekday branch. A hold may split a branch into several
  // positions without creating another alternative.
  function ownsWeekdayChoice(u: NonNullable<HpsgSynsem["cont"]["utterance"]>, from: number): boolean {
    if (!choice || !following || !choicePositions?.length) return false;
    const rows = u.members, initial = rows[from], group = initial.choice?.groupId;
    if (!group || initial.sourceRange.start !== (from || opening ? source : fronted?.span.start)) return false;
    const branches = new Set<string>();
    let day = -1, held = false;
    let position = 0;
    for (let index = from; index < rows.length; index++) {
      const row = rows[index], b = row.synsem, binding = b.head.dose?.actionBinding;
      if (!row.choice || row.choice.groupId !== group || row.allowance || row.phase !== initial.phase ||
          !binding || binding.preparation || binding.argument !== argument ||
          selectedActionOrigin(binding.administration ?? binding.frame) !== owner ||
          b.valence.prn || !b.head.method || !selectedActionOwnsMethod(owner, b.head.method) ||
          !ownsRoute(b) || !ownsTimes(row, row.synsem)) return false;
      if (!from && !opening) {
        const actions = b.valence.instructionActions, prior = actions?.[0], recipient = actions?.[1];
        if (!prior || !recipient || !untimedProcedureStep(prior) || selectedActionOrigin(prior) !== fronted ||
            b.valence.site?.actionOwner !== prior || selectedActionOrigin(recipient) !== owner ||
            prior.span.end !== context.tokens[end - 1].sourceEnd ||
            !b.cont.instructionRelations?.some(r => r.kind === AdviceRelation.Then && r.implicit &&
              r.from.action === prior && r.to.action === recipient &&
              !!edge && r.sourceRange.start === edge.start && r.sourceRange.end === edge.end)) return false;
      }
      const changed = index === from || row.choice.branchId !== rows[index - 1].choice?.branchId;
      if (changed) {
        if (branches.has(row.choice.branchId) || day >= 0 && position !== choicePositions.length) return false;
        position = 0;
        branches.add(row.choice.branchId);
        day++;
      }
      const days = b.head.schedule?.dayOfWeek;
      const when = b.head.schedule?.when;
      if (days?.length !== 1 || days[0] !== choice.days[day] || !when?.length) return false;
      for (const timing of when) if (choicePositions[position++] !== timing) return false;
      const link = choice.links[day - 1];
      if (index > from && !u.links.some(l => l.from === index - 1 && l.to === index && !l.condition &&
          (changed ? l.kind === "alternative" && !l.implicit &&
            link && l.sourceRange.start === link.start && l.sourceRange.end === link.end :
            l.kind === "coordination" && l.implicit))) return false;
      if (b.valence.instructionWithholding?.some(h => selectedActionOrigin(h.frame) === following)) held = true;
    }
    return held && position === choicePositions.length && branches.size === choice.days.length;
  }
  function weekdayPartition() {
    // All alternative weekdays share one selected Event sequence.
    // The independent withholding Action must take its own complete
    // calendar before it can restrict the measured choice. Neither
    // an unfinished alternative nor a single position can govern it.
    // Coalescing repeated Events or assigning multiple targets still
    // requires the ordinary competing partitions.
    if (!choice || !times?.atomic || times.selection?.count !== 1 || !following ||
        !choicePositions || new Set(choicePositions).size !== choicePositions.length ||
        following.args.length !== 2 || following.args[0].role !== AdviceArgumentRole.Object) return;
    const held = heldCalendar(boundary, ending);
    const weekdays = emptyCalendarMarker(starts[times.end], times.end + 1);
    const target = held && emptyCalendarMarker(starts[held.at - 1], held.at);
    if (held?.held.length !== 1 || !weekdays || !target) return;
    const after = times.selection.end;
    return {
      admits(start: number, stop: number): boolean {
        if (stop > boundary && start < boundary) return start === next &&
          (stop === after || stop === ending || stop === context.limit);
        return measuredTimeInterval(start, stop, next, first, times, boundary, false);
      },
      admitsDaughters(left: HpsgSign, right: HpsgSign): boolean {
        return left !== weekdays && right !== weekdays && left !== target && right !== target &&
          orderedTimeDaughters(first, times, left, right);
      }
    };
  }
  // The final procedure selects its own cadence and need. Any
  // transferred Amount already belongs to the preceding application.
  // After the delimiter the separately measured Method has the same
  // weekday obligations as a clause-initial choice.
  const paired = choice && procedure && prefix && prefix.final.origin === procedure &&
    prefix.final.indication === prn && prefix.final.cadence && prefix.final.end === end &&
    link?.synsem.cont.instructionRelationMarkers?.[0].implicit && sameProcedureSite(prefix.prior.origin, procedure) &&
    (!prefix.prior.start || transfer && prefix.before !== undefined);
  const weekdays = opening || paired ? weekdayPartition() : undefined;
  if (opening) {
    if (!weekdays) return;
    return {
      ...weekdays, rankedPartition: true, unrestricted: () => false,
      owns(root: HpsgSign): boolean {
        const u = root.synsem.cont.utterance;
        return !!u && !u.pending && !u.mealPattern && ownsWeekdayChoice(u, 0);
      }
    };
  }
  function sharedPreparation(sign: HpsgSign): boolean {
    const u = sign.synsem.cont.utterance;
    return !!u && !u.pending && !u.mealPattern && !!u.members[0]?.choice && ownsWeekdayChoice(u, 0);
  }
  function localInstruction(sign: HpsgSign): boolean {
    const u = sign.synsem.cont.utterance;
    return !!u && !u.pending && !u.mealPattern &&
      (joinedSite || times?.weekdays ? u.members.length === 1 : u.members[1]?.sourceRange.start === source) &&
      selectedInstruction(u);
  }
  // A completely selected transfer has no argument in the calendar.
  // Compose it once with the ordinary productions. If either the
  // local proof or the joined root fails, keep the ordinary domains.
  function suppliedProcedure(): HpsgSign | undefined {
    if (!nativeGrammar || !weekdays || !prefix || !transfer || prefix.deferred?.size) return;
    const { selected, prior, final } = prefix;
    const unify = (left: HpsgSign, right: HpsgSign) => UNIFY_ADJACENT.combine(context, left, right);
    let preparation: HpsgSign | undefined, edge: HpsgSign | undefined;
    for (const step of selected) {
      if (step === prior) break;
      if (step.choice || step.cadence || step.indication || step.following || step.conjunction ||
          !step.link?.synsem.cont.instructionRelationMarkers?.[0].implicit) return;
      const full = sole(starts[step.start], s => s.type === "instruction-sign" && s.span.end === step.end &&
        s.synsem.valence.instructionActions?.length === 1 &&
        selectedActionOrigin(s.synsem.valence.instructionActions[0]) === step.origin);
      if (!full) return;
      if (preparation && edge) {
        const marked: HpsgSign | undefined = unify(preparation, edge);
        preparation = marked && unify(marked, full);
        if (!preparation) return;
      } else preparation = full;
      edge = step.link;
    }
    const transition = sole(starts[prior.end], s => s.span.end === final.start &&
      s.synsem.cont.instructionRelationMarkers?.length === 1 &&
      s.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
      !s.synsem.cont.instructionRelationMarkers[0].implicit);
    if (!preparation || !edge || !transition || !final.cadence || !final.indication) return;
    const method = sole(starts[prior.start], s => !!s.synsem.head.method?.applicationVerb &&
      selectedActionOwnsMethod(prior.origin, s.synsem.head.method));
    const site = method && sole(starts[method.span.end], s => s.span.end === prior.end && !!s.synsem.valence.site);
    const { cadence, indication } = final;
    const head = sole(starts[final.start], s => s.type === "instruction-sign" &&
      s.span.end === cadence.span.start && s.synsem.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(s.synsem.valence.instructionActions[0]) === final.origin);
    if (!method || !site || !head) return;
    const recipient = unify(method, site), timed = unify(head, cadence);
    const indicated = timed && unify(timed, indication);
    const marked = indicated && unify(transition, indicated);
    const pair = marked && recipient && unify(recipient, marked);
    const right = pair && UTTERANCE_RULE.combine(context, edge, pair);
    const whole = right && UTTERANCE_RULE.combine(context, preparation, right);
    return whole && !whole.warnings?.length && !whole.span.start && whole.span.end === end &&
      whole.consumedTokenIndices.length === end &&
      transfer.provides(whole) && prefix.owns(whole) ? whole : undefined;
  }
  let supplied = suppliedProcedure();
  return {
    provisional: supplied ? { signs: [supplied], discard() { supplied = undefined; } } : undefined,
    rankedPartition: !!restriction || !!weekdays,
    compareRoots: fronted ? (a: HpsgSign, b: HpsgSign) =>
      Number(sharedPreparation(a)) - Number(sharedPreparation(b)) : localSite || joinedSite || closed ? (a: HpsgSign, b: HpsgSign) =>
      Number(localInstruction(a)) - Number(localInstruction(b)) : undefined,
    broaden(rejected: HpsgSign): boolean {
      const group = rejected.synsem.cont.utterance;
      if (shared || !bare || !group) return false;
      // The split has both a rejoined Event and a distinct remaining
      // position governed by this same Amount. One unsplit row cannot
      // establish a shared dependency across measured positions.
      for (const link of group.links) {
        if (link.kind !== "coordination" || !link.implicit || link.condition ||
            link.sourceRange.start !== source || link.sourceRange.end !== owner.span.end) continue;
        const row = group.members[link.from], other = group.members[link.to];
        if (!row.daughters?.length || row.sourceRange.start !== source || other.sourceRange.start !== source ||
            row.synsem.head.dose?.actionBinding?.argument !== argument ||
            other.synsem.head.dose?.actionBinding?.argument !== argument || !ownsTimes(row, row.synsem)) continue;
        shared = bare;
        return true;
      }
      return false;
    },
    admitsDaughters: weekdays || transfer || coordinated || sequence || sharedOn || heldOn ? (left: HpsgSign, right: HpsgSign) => {
      if (weekdays && left.span.start >= next) return weekdays.admitsDaughters(left, right);
      if (!acceptsCalendar(left, right)) return false;
      if (sharedGuard && left.span.start === 0 && left.span.end === next && right.span.end === boundary) {
        const v = left.synsem.valence, action = v.instructionActions?.[0];
        if (!action || selectedActionOrigin(action) !== bare || v.site?.actionOwner !== action) return false;
      }
      // An independent prefix cannot discharge a weekday already
      // selected by the measured Action and its complete Hold.
      if (times?.weekdays && right.span.start === next && right.span.end >= ending &&
          right.synsem.cont.utterance && !assignedHold(right.synsem.cont.utterance.members)) return false;
      if (transfer) return left.span.start !== 0 ||
        (left.span.end < end ? transfer.accepts(left, right) : transfer.provides(left));
      return !coordinated || admitsProcedureJoin(left, right);
    } : undefined,
    unrestricted(start: number, stop: number): boolean {
      if (weekdays) return false;
      // An internal request starting at the Hold is local even when
      // no delimiter separates it from the measured Event.
      if (sequence && start < sequence.end && stop > first ||
          sharedOn && start <= sharedOn.span.start && sharedOn.span.end <= stop ||
          heldOn && start <= heldOn.span.start && heldOn.span.end <= stop) return false;
      return stop <= end && (!prefix || prefix.unrestricted(start, stop)) && (!transfer || transfer.local(start, stop)) || start >= next && local(start, stop);
    },
    admits(start: number, stop: number): boolean {
      if (weekdays && prefix) {
        if (start >= next) return weekdays.admits(start, stop);
        if (stop > end) return (start === 0 || start === end) && stop === context.limit ||
          start === 0 && stop === next;
        if (supplied) return false;
        // Only the complete paired procedures can receive the transfer.
        // Keep both transports of each marker and all local Site readings.
        const { prior, final, before } = prefix;
        if (stop > prior.start && start < prior.start)
          return stop === end && (start === 0 || start === before);
        if (stop > prior.end && start < final.start)
          return stop === end && (start === prior.start || start === prior.end) ||
            stop === final.start && start === prior.start;
        // The cadence is selected by the final Action, never its Site.
        if (start > final.start && start < final.cadence!.span.start && stop > final.cadence!.span.start) return false;
      }
      // A bare procedure shares its Site across the measured Event.
      // Join it before a conditional partitions the positions. Only
      // the full conditional can then take the terminal delimiter.
      if (sharedGuard && start < next && stop > next)
        return !start && (stop === boundary || stop === sharedGuard.span.end || stop === context.limit);
      if (guarded && (!start || start === end) && stop === guarded.span.end) return true;
      if (phase) {
        if (stop > ending) return start >= ending || start === 0 &&
          (stop === phase.link.span.end || stop === phase.stop || stop === context.limit);
        if (stop === ending && (!start || start === end)) return true;
      }
      if (start >= next) return start === next && !calendar || local(start, stop);
      // The marked Method may select the entire measured Event or
      // its separate Time positions, with or without the final stop.
      if ((route || guarded) && calendar && following && start === end &&
          (stop === first || stop === calendar.end || stop === boundary ||
            context.tokens[stop - 1].sourceEnd === following.span.end)) return true;
      if (complete && calendar && following && (start === end && stop === first || !start &&
          (stop === first || stop === calendar.end || stop === boundary ||
            context.tokens[stop - 1].sourceEnd === following.span.end))) return true;
      if (shared && prior && following && (start === prior.span.end && stop === next ||
          !start && (stop === boundary || context.tokens[stop - 1].sourceEnd === following.span.end))) return true;
      return stop <= end && (!prefix || prefix.admits(start, stop)) && (!transfer || transfer.admits(start, stop)) || start === 0 && stop === next ||
        (start === 0 || start === end) && stop === context.limit;
    },
    owns(root: HpsgSign): boolean {
      const u = root.synsem.cont.utterance;
      if (!u || u.pending || u.mealPattern || transfer && !transfer.provides(root) ||
          !assignedHold(u.members)) return false;
      if (fronted) return ownsWeekdayChoice(u, 0);
      if (phase) {
        const at = u.members.length - 1, tail = u.members[at], join = u.links[u.links.length - 1];
        const b = tail?.synsem, selected = b?.head.dose?.actionBinding;
        if (!tail || !at || tail.choice || tail.allowance || !join?.phaseBoundary || join.implicit ||
            join.kind !== "sequence" || join.from !== at - 1 || join.to !== at || join.condition ||
            join.cadenceDonor !== undefined || join.prnAmountEllipsis || tail.phase <= u.members[at - 1].phase ||
            !equalStructuredValues(join.sourceRange, phase.link.synsem.cont.instructionRelationMarkers![0].sourceRange) ||
            !selected || selected.argument !== phase.amount.synsem.head.dose?.actionBinding?.argument ||
            selectedActionOrigin(selected.frame) !== phase.successor ||
            !b.head.method || !selectedActionOwnsMethod(phase.successor, b.head.method) ||
            !b.valence.temporal?.independentCadence || !b.head.schedule || b.head.schedule.when?.length ||
            b.head.schedule.dayOfWeek?.length || b.head.schedule.timeOfDay?.length ||
            b.head.schedule.frequency !== phase.schedule.frequency ||
            b.head.schedule.period !== phase.schedule.period || b.head.schedule.periodUnit !== phase.schedule.periodUnit ||
            b.valence.instructionActions?.some(a => selectedActionOrigin(a) === following)) return false;
      }
      for (const join of u.links) {
        if (!edge || join.kind !== "independent" || !join.implicit || join.condition ||
            join.sourceRange.start !== edge.start || join.sourceRange.end !== edge.end ||
            join.to !== join.from + 1) continue;
        const before = u.members[join.from], after = u.members[join.to];
        if (before.choice || !choice && after.choice || before.allowance || after.allowance ||
            before.sourceRange.end !== context.tokens[end - 1].sourceEnd || after.sourceRange.start !== source) return false;
        const v = before.synsem.valence, actions = v.instructionActions, range = v.prn?.sourceRange;
        if (!actions?.length) return false;
        // A restriction may select just one position of a shared
        // administration. Its Action need not occur on the first row.
        // Follow only the native partition of this same Method, Amount
        // and ordered Time source. An independent neighbor cannot help.
        if (prefix && !prefix.owns(root, join.to)) return false;
        if (qualified && (!v.temporal?.independentCadence || !v.site?.range ||
            qualified.type === "prn-sign" && !equalStructuredValues(range, qualified.synsem.valence.prn?.sourceRange))) return false;
        if (choice && !ownsWeekdayChoice(u, join.to)) return false;
        let index = join.to;
        while (!choice) {
          const row = u.members[index], b = row.synsem, binding = b.head.dose?.actionBinding;
          if (row.sourceRange.start !== source || row.phase !== after.phase || row.choice || row.allowance ||
              !binding || binding.preparation || selectedActionOrigin(binding.administration ?? binding.frame) !== owner ||
              binding.argument !== argument || b.valence.prn || !b.head.method ||
              !selectedActionOwnsMethod(owner, b.head.method)) return false;
          if (!ownsTimes(row, before.synsem) &&
              !(locative && before.synsem.valence.site?.actionOwner === actions[0] &&
                selectedActionOrigin(actions[0]) === locative && ownsTimes(row, row.synsem)) &&
              !(complete && index === join.to && index === u.members.length - 1 && allPositionsHeld(row))) return false;
          if (!following || b.valence.instructionActions?.some(action => selectedActionOrigin(action) === following)) break;
          if (index + 1 >= u.members.length || !u.links.some(link =>
              link.from === index && link.to === index + 1 && link.kind === "coordination" && link.implicit &&
              !link.condition && link.sourceRange.start === source && link.sourceRange.end === owner.span.end)) return false;
          index++;
        }
        if (!procedure || !indicated) return actions[actions.length - 1].span.end <= edge.start;
        const step = actions[actions.length - 1];
        return selectedActionOrigin(step) === procedure &&
          (!!v.temporal?.independentCadence && range?.start === indicated.range.start && range.end === indicated.range.end ||
            !!v.temporal?.constraints?.some(c => {
              const need = procedureIndicationAfter(step, c);
              return !!need && c.sourceRange.start >= procedure.span.end &&
                need.start === indicated.range.start && need.end === indicated.range.end;
            }));
      }
      if (!shared || !u.members.length || localSite && u.members[1]?.sourceRange.start === source)
        return selectedInstruction(u);
      let found = false;
      const count = phase ? u.members.length - 1 : u.members.length;
      for (let index = 0; index < count; index++) {
        const row = u.members[index], b = row.synsem, binding = b.head.dose?.actionBinding;
        const actions = b.valence.instructionActions, prior = actions?.[0], recipient = actions?.[1];
        if (row.choice || row.allowance || row.phase !== u.members[0].phase ||
            row.sourceRange.start !== shared.span.start || !prior || !recipient ||
            selectedActionOrigin(prior) !== shared || b.valence.site?.actionOwner !== prior ||
            selectedActionOrigin(recipient) !== owner || !binding || binding.preparation ||
            selectedActionOrigin(binding.administration ?? binding.frame) !== owner ||
            binding.argument !== argument || b.valence.prn || !b.head.method ||
            !selectedActionOwnsMethod(owner, b.head.method) || !ownsTimes(row, b) ||
            (adjacent ? b.cont.instructionRelations?.some(r => r.from.action === prior || r.to.action === recipient) :
            !b.cont.instructionRelations?.some(r => r.implicit && r.kind === AdviceRelation.Then &&
              r.from.action === prior && r.to.action === recipient &&
              !!edge && r.sourceRange.start === edge.start && r.sourceRange.end === edge.end))) return false;
        if (index && !u.links.some(link => link.from === index - 1 && link.to === index &&
            link.kind === "coordination" && link.implicit && !link.condition &&
            link.sourceRange.start === row.sourceRange.start && link.sourceRange.end === owner.span.end)) return false;
        if (actions?.some(action => selectedActionOrigin(action) === following)) found = true;
      }
      return found;
    }
  };
}

/** Only singly governed, unmeasured steps transmit an incoming
 * implicit link unchanged. Stop at the first other lexical path.
 * The same edge index serves both partial and complete constituents. */
function closedProcedureLinks(context: HpsgClauseContext, starts: LexicalBoundaries,
  start: number, boundary: number, local?: Set<AdviceFrame>) {
  const interior = new Map<AdviceFrame, HpsgSign>();
  while (start < boundary) {
    const incoming = soleSequenceLink(starts[start]);
    if (!incoming?.synsem.cont.instructionRelationMarkers![0].implicit || incoming.span.end !== start + 1) break;
    const step = closedInteriorAction(context, starts, incoming, local);
    if (!step || step.span.end > boundary) break;
    const action = step.synsem.valence.instructionActions![0];
    if (interior.has(action)) break;
    interior.set(action, incoming);
    start = step.span.end;
  }
  return { interior, end: start };
}

/** A selected anatomical object may be shared by an actual application.
 * With only a neutral support recipient, the article and nominal must
 * belong to one complete procedural argument and stay on that action. */
function localProcedureObject(starts: LexicalBoundaries, full: HpsgSign, nominal: HpsgSign, local: Set<AdviceFrame>) {
  const owner = full.synsem.valence.instructionActions?.[0];
  const argument = owner?.args[0], site = nominal.synsem.valence.site;
  if (!owner || owner.args.length !== 1 || argument?.role !== AdviceArgumentRole.Site ||
      !argument.span || argument.relation || !site?.treatmentLocus || !site.range || site.coding ||
      site.coordination || site.locativeGovernor || site.restrictions?.length || site.actionOwner ||
      site.administrationOwner || site.range.start !== nominal.tokens[0].sourceStart ||
      site.range.end !== argument.span.end || nominal.span.end !== full.span.end) return false;
  const article = sole(starts[nominal.span.start - 1], s => s.span.end === nominal.span.start &&
    s.synsem.cont.eventSyntax?.kind === "modifier" && !!s.synsem.cont.eventSyntax.article);
  if (!article || argument.span.start !== article.tokens[0].sourceStart ||
      !sole(starts[full.span.start], s => s.span.end === article.span.start &&
        s.synsem.valence.instructionActions?.[0] === owner)) return false;
  local.add(selectedActionOrigin(owner));
  return true;
}

/** A closed interior has no argument on which to attach an external
 * continuation independently of its measured governor. Retain every
 * local constituent. Verify the same incident edges on the real root. */
function scheduledPreparationRun(context: HpsgClauseContext, starts: LexicalBoundaries,
  preparer: AdviceFrame, start: number, target: number, direct: boolean, separate: boolean,
  local?: Set<AdviceFrame>) {
  const owners = [preparer], links: HpsgSign[] = [];
  const { interior, end: last } = closedProcedureLinks(context, starts, start, target, local);
  for (const [frame, link] of interior) {
    const owner = selectedActionOrigin(frame);
    for (const { sign } of starts[link.span.end]!) {
      const heads = sign?.synsem.valence.instructionActions;
      if (heads?.length !== 1 || selectedActionOrigin(heads[0]) !== owner) return;
    }
    owners.push(owner);
    links.push(link);
  }
  const outgoing = soleSequenceLink(starts[last]);
  if (!outgoing || outgoing.span.end >= target) return;
  const implicit = !!outgoing.synsem.cont.instructionRelationMarkers![0].implicit;
  if (!direct && !links.length) return;
  const head = outgoing.span.end;
  let procedure: AdviceFrame | undefined, end = head;
  for (const { sign } of starts[head] ?? []) {
    const actions = sign?.synsem.valence.instructionActions;
    if (!sign || actions?.length !== 1) return;
    const action = selectedActionOrigin(actions[0]);
    if (procedure && procedure !== action || action.force !== AdviceForce.Sequence ||
        action.polarity || action.modality || action.span.start !== context.tokens[head].sourceStart) return;
    procedure = action;
    const method = sign.synsem.head.method;
    if (method && (!method.procedureHead || !selectedActionOwnsMethod(action, method))) return;
    if (method && sign.tokens[sign.tokens.length - 1].sourceEnd === action.span.end &&
        !hasOpenInstructionDirective(sign.synsem)) end = sign.span.end;
  }
  if (!procedure || end === head || end > target) return;
  owners.push(procedure);
  links.push(outgoing);
  // A distinct clinical argument, action or crossing sign can give the
  // measured prefix another recipient. An Activity's own nominal Method
  // remains available to its selecting Event head.
  let connector = target;
  for (let i = 0; i < target; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.span.end > target || i < start && sign.span.end > start) return;
    if (direct && sign.type === "connector-sign" && sign.span.end === target) {
      if (connector !== target && connector !== i) return;
      connector = i;
    }
    // A coordinated recipient is selected within the continuation,
    // not directly by the preparation. Keep the local projections.
    if (!direct && i < last && sign.span.end > last) return;
    if (i <= head || !direct) continue;
    const { head: h, valence: v, cont } = sign.synsem;
    if (h.schedule) {
      const events = cont.eventSelections;
      if (i !== end || events?.length !== 1 || events[0].owner || events[0].daughters.length !== 1 ||
          events[0].daughters[0].nominal.kind !== "activity" || events[0].representation !== "instruction") return;
    }
    if (h.dose || h.route || v.site || cont.clinicalAdjunct ||
        (v.instructionActions || h.method) && !context.clinicalCache.supportActivities?.get(sign)) return;
  }
  return {
    head, last, end, procedure, links, connector, implicit,
    admits(low: number, high: number): boolean {
      // A fragment strictly inside the procedure cannot take the
      // next external argument away from its own head.
      if (low > head && low < end && high > end) return false;
      // When there is no direct application, the preceding chain
      // still needs the procedure and its dependent continuation.
      if (!direct) {
        // A separate choice needs the complete preceding procedure as
        // its own left daughter before it can take the support clause.
        if (low < head && high > head && high < (separate ? end : target)) return false;
        if (low < start) return !low || high <= start;
        return low >= last || high <= last;
      }
      // A direct application must be present before its measured
      // argument can be introduced.
      if (low < start) return high <= start || high > target;
      if (low === start) return true;
      return (low >= last || high <= last) && (low >= end || high <= target);
    },
    witnessed(s: HpsgSynsem): boolean {
      const relations = s.cont.instructionRelations;
      if (!relations) return false;
      let i = 0;
      for (const edge of relations) {
        const marker = links[i].synsem.cont.instructionRelationMarkers![0];
        if (edge.sourceRange !== marker.sourceRange) continue;
        if (edge.kind !== marker.kind || edge.implicit !== marker.implicit ||
            !edge.from.action || selectedActionOrigin(edge.from.action) !== owners[i] ||
            !edge.to.action || selectedActionOrigin(edge.to.action) !== owners[i + 1]) return false;
        // The origin alone cannot prove that its argument survived.
        const owner = owners[i + 1];
        if (local?.has(owner) && (edge.to.action.args.length !== 1 ||
            edge.to.action.args[0] !== owner.args[0])) return false;
        if (++i === links.length) return true;
      }
      return false;
    }
  };
}

// Every connector must occur between the actual adjacent targets.
// Agreement on the number of targets cannot establish ownership.
function ownsTargets(context: HpsgClauseContext, internal: HpsgSign[],
  site: HpsgSign["synsem"]["valence"]["site"]) {
  const group = site?.coordination;
  if (!group || group.targets.length !== internal.length + 1) return false;
  for (let i = 0; i < internal.length; i++) {
    const link = internal[i];
    if (group.coordination !== link.synsem.cont.coordinationMarker?.coordination ||
        group.targets[i].range?.end !== context.tokens[link.span.start - 1].sourceEnd ||
        group.targets[i + 1].range?.start !== context.tokens[link.span.end].sourceStart) return false;
  }
  return true;
}

/** A coordination can select two targets of one Method or two
 * independently headed arguments. Read the distinction from the
 * actual lexical argument spans. Neither operator implies a scope. */
function selectedTargetChoice(context: HpsgClauseContext, starts: LexicalBoundaries,
  method: HpsgSign, markers: HpsgSign[]) {
  const { tokens, limit } = context;
  const start = method.span.start, owners: AdviceFrame[] = [];
  const first = markers[0]?.span.start ?? limit;
  const operands = new Map<number, { start: number; end: number; owner: AdviceFrame }>();
  let end = method.span.end, internal = false, lexicalProcedure = false;
  for (let i = 0; ; i++) {
    const actions = method.synsem.valence.instructionActions, head = method.synsem.head.method;
    if (!head || !head.procedureHead && !head.applicationVerb || actions?.length !== 1) return;
    const owner = selectedActionOrigin(actions[0]);
    if (owner.polarity || owner.modality || owner.force !== AdviceForce.Sequence || owner.args.length !== 1 ||
        owner.span.start !== method.tokens[0].sourceStart || !selectedActionOwnsMethod(owner, head)) return;
    const arg = owner.args[0], span = arg.span;
    if (arg.role !== AdviceArgumentRole.Site || !span || span.end !== owner.span.end ||
        method.span.end >= limit || span.start < tokens[method.span.end].sourceStart) return;
    owners.push(owner);
    end = method.span.end;
    while (end < limit && tokens[end].sourceEnd <= span.end) end++;
    if (end === method.span.end || tokens[end - 1].sourceEnd !== span.end) return;
    // The same selected imperative may also be available as a
    // complete lexical instruction, already spanning its own Site.
    // Keep both signs and leave a crossing or competing owner open.
    for (const { sign } of starts[method.span.start] ?? []) {
      if (!sign) return;
      if (sign.span.end === method.span.end &&
          (sign.type === "event-nominal-sign" || sign.type === "event-modifier-sign")) continue;
      const frames = sign.synsem.valence.instructionActions;
      if (frames?.length !== 1 || selectedActionOrigin(frames[0]) !== owner) return;
      if (sign.span.end !== method.span.end) {
        if (sign.type !== "instruction-sign" || sign.span.end !== end || frames[0].args.length !== 1 ||
            frames[0].args[0] !== arg || hasOpenInstructionDirective(sign.synsem) ||
            sign.synsem.head.dose || sign.synsem.head.schedule || sign.synsem.valence.instructions?.length) return;
        lexicalProcedure = true;
      }
    }
    if (!i) internal = first < end;
    if (internal && (method.span.end >= first || markers[markers.length - 1].span.end >= end)) return;
    const interval = { start: method.span.start, end, owner };
    for (let j = interval.start + 1; j < end; j++) operands.set(j, interval);
    for (let j = method.span.end; j < end; j++) for (const { sign } of starts[j] ?? []) {
      if (!sign || sign.span.end > end) return;
      if (sign.type === "event-modifier-sign" || sign.type === "event-nominal-sign" ||
          sign.type === "event-coordinator-sign" || internal && markers.indexOf(sign) >= 0) continue;
      // A locative can contribute its own preposition before the
      // selected nominal. It cannot introduce a further Action.
      if (sign.type === "connector-sign" && sign.tokens[sign.tokens.length - 1].sourceEnd <= span.start &&
          !sign.synsem.cont.coordinationMarker && !sign.synsem.cont.instructionRelationMarkers) continue;
      const site = sign.synsem.valence.site;
      if (sign.type !== "site-sign" || !site || site.actionOwner || site.administrationOwner ||
          site.coordination || site.restrictions?.length) return;
      if ((site.treatmentLocus || !site.coding) &&
          (!site.range || site.range.start < span.start || site.range.end !== span.end)) return;
    }
    if (internal || i === markers.length) break;
    const link = markers[i];
    if (end !== link.span.start) return;
    const right = followingMethod(link, starts);
    if (!right) return;
    method = right;
  }
  return {
    start, end, internal, owners, markers, operands, lexicalProcedure,
    admits(low: number, high: number) {
      // Keep every association of full operands. A cut inside an
      // operand cannot send its head and argument to different peers.
      if (high <= start || low >= end) return true;
      if (low < start) return high >= end;
      const left = operands.get(low), right = operands.get(high);
      return (!left || high <= left.end) && (!right || low >= right.start);
    },
    witnessed(b: HpsgSynsem) {
      const { site, instructionActions: actions, instructionCoordinations: edges } = b.valence;
      if (!actions) return false;
      if (internal) {
        const frame = site?.actionOwner, arg = owners[0].args[0];
        return !!frame && selectedActionOrigin(frame) === owners[0] && actions.indexOf(frame) >= 0 &&
          frame.args.indexOf(arg) >= 0 && site.range?.end === arg.span!.end && site.range.start >= arg.span!.start &&
          ownsTargets(context, markers, site);
      }
      if (!edges) return false;
      let index = 0;
      while (index < actions.length && selectedActionOrigin(actions[index]) !== owners[0]) index++;
      for (let i = 0; i < owners.length; i++) {
        const frame = actions[index + i], owner = owners[i];
        if (!frame || selectedActionOrigin(frame) !== owner || frame.args.indexOf(owner.args[0]) < 0) return false;
        if (!i) continue;
        const marker = markers[i - 1].synsem.cont.coordinationMarker!;
        if (!edges.some(edge => edge.left === actions[index + i - 1] && edge.right === frame &&
            !edge.implicit && edge.coordination === marker.coordination &&
            equalStructuredValues(edge.sourceRange, marker.sourceRange))) return false;
      }
      return true;
    }
  };
}

/** Between a closed procedure and its sole Site-bearing peer, the
 * selected Activity cannot supply an independent administration.
 * The conjunction can mark either complete operand. */
function scheduledProcedurePeer(context: HpsgClauseContext, starts: LexicalBoundaries,
  run: NonNullable<ReturnType<typeof scheduledPreparationRun>>, start: number, seam: number,
  recipient: AdviceFrame | undefined, choice: ReturnType<typeof selectedTargetChoice>) {
  const activity = incidentActivity(context, starts, run.end);
  if (!activity) return;
  const cut = activity.phrase.span.end;
  let marker: HpsgSign | undefined;
  for (const { sign } of starts[cut] ?? []) {
    if (!sign) return;
    if (sign.type === "event-coordinator-sign") continue;
    const coord = sign.synsem.cont.coordinationMarker;
    if (!coord || coord.implicit || coord.coordination !== "conjunction" || marker) return;
    marker = sign;
  }
  const method = marker && followingMethod(marker, starts);
  if (!method || choice && (!choice.internal || choice.start !== method.span.start)) return;
  const peer = choice ?? selectedTargetChoice(context, starts, method, []);
  if (!peer || peer.end > seam || (recipient ? peer.owners[0] !== recipient : !method.synsem.head.method?.procedureHead)) return;
  const tail = peer.end < seam && incidentActivity(context, starts, peer.end);
  if (peer.end < seam && (!tail || tail.phrase.span.end !== seam)) return;
  const admits = (low: number, high: number): boolean => {
    if (low >= seam || high <= run.last) return true;
    if (high > seam) return !low && high === context.limit;
    // Neither the inside of a sequence marker nor the nominal of a
    // selected Activity can introduce the following predicate.
    if (low > run.last && low < run.head && high > run.head ||
        low > run.end && low < cut && high > cut) return false;
    if (!recipient) {
      if (low < run.head && high > run.head) return !low && high === seam;
      return low !== run.end || high <= cut;
    }
    // A direct recipient must attach through its own conjunction
    // before taking the earlier measured argument.
    if (low < peer.start && high > peer.start)
      return low === cut || high === seam && (!low || low === start);
    if (low === run.end && high > cut) return false;
    return low >= run.head || high <= run.head || low === run.last ||
      low === start && (high === cut || high === peer.start);
  };
  const action = peer.owners[0], source = activity.event.source;
  const following = tail && tail.event.source;
  return {
    admits,
    // With an implicit link the measured prefix can select the
    // marker on its right before taking the complete Activity.
    acceptsPrefix(low: number, high: number): boolean {
      return high === run.head || !low && (high === cut || high === peer.start);
    },
    witnessed(root: HpsgSign): boolean {
      const s = root.synsem.cont.utterance?.members[0]?.synsem ?? root.synsem;
      const events = s.cont.eventSelections;
      if (!events || !s.valence.instructionActions?.some(a => selectedActionOrigin(a) === action &&
          a.args.indexOf(action.args[0]) >= 0)) return false;
      return events.some(e => e.owner && selectedActionOrigin(e.owner) === run.procedure &&
        e.source.start === source.start && e.source.end === source.end) &&
        (!following || events.some(e => e.owner && selectedActionOrigin(e.owner) === action &&
          e.source.start === following.start && e.source.end === following.end));
    }
  };
}

/** Follow the signed Time arguments of one actual support Method and
 * retain any final warning. A lexical Time without its owning Action is
 * insufficient to close either a transfer or an independent member. */
function terminalSupportTime(context: HpsgClauseContext, starts: LexicalBoundaries, support: HpsgSign, limit = context.limit) {
  const { tokens } = context;
  const frame = support.synsem.valence.instructionActions![0], origin = selectedActionOrigin(frame);
  // Bare times select an Event anchor directly. Preserve the exact
  // anchor along with its source and owner, never just a matching label.
  let direct: NonNullable<HpsgTemporalValence["eventAnchors"]>[number] | undefined;
  let stop = support.span.end;
  for (const argument of frame.args) {
    if (argument.role !== AdviceArgumentRole.Time || !argument.span) return;
    let next = 0;
    for (const { sign } of starts[stop] ?? []) {
      const events = sign?.synsem.cont.eventSelections;
      if (!sign || !sign.synsem.head.schedule) continue;
      if (events?.length !== 1 || events[0].owner ||
          events[0].representation !== "schedule" || events[0].source.end !== argument.span.end) {
        const points = sign.synsem.valence.temporal?.eventAnchors;
        const point = points?.[0];
        if (events?.length || frame.args.length !== 1 || !point?.bare || points!.length !== 1 ||
            point.owner || point.administration || sign.synsem.head.schedule.when?.length !== 1 ||
            sign.synsem.head.schedule.when[0] !== point.event || point.sourceRange.start !== argument.span.start ||
            point.sourceRange.end !== argument.span.end) continue;
        if (next) return;
        direct = point;
      } else if (direct) return;
      if (next && next !== sign.span.end) return;
      next = sign.span.end;
    }
    if (!next) return;
    stop = next;
  }
  if (tokens[stop - 1].sourceEnd !== frame.span.end) return;
  let warning: AdviceFrame | undefined;
  if (stop < limit) {
    const marker = soleSequenceLink(starts[stop]);
    if (!marker?.synsem.cont.instructionRelationMarkers![0].implicit) return;
    for (const { sign } of starts[marker.span.end] ?? []) {
      const actions = sign?.synsem.valence.instructionActions;
      if (!sign || sign.span.end !== limit || actions?.length !== 1 ||
          actions[0].force !== AdviceForce.Warning || actions[0].polarity !== AdvicePolarity.Negate) return;
      if (warning && warning !== selectedActionOrigin(actions[0])) return;
      warning = selectedActionOrigin(actions[0]);
    }
    // A final implicit delimiter has no further Action to select.
    if (!warning && marker.span.end !== limit) return;
  }
  function ownsSupport(b: HpsgSynsem): boolean {
    if (warning && !b.valence.instructionActions?.some(a => selectedActionOrigin(a) === warning &&
          a.polarity === AdvicePolarity.Negate && a.force === AdviceForce.Warning)) return false;
    if (direct) {
      const points = b.valence.temporal?.eventAnchors, point = points?.[0];
      return !!point?.owner && points!.length === 1 && selectedActionOrigin(point.owner) === origin &&
        point.event === direct.event && point.sourceRange.start === direct.sourceRange.start &&
        point.sourceRange.end === direct.sourceRange.end && b.head.schedule?.when?.length === 1 &&
        b.head.schedule.when[0] === direct.event;
    }
    const events = b.cont.eventSelections;
    if (!events) return false;
    let i = 0;
    for (const event of events) {
      if (!event.owner || selectedActionOrigin(event.owner) !== origin) continue;
      if (event.representation !== "schedule") return false;
      // One selected Event can combine several authored Time arguments.
      // Its retained nominal witnesses the first source boundary, and
      // the composed Event must still close at the final argument.
      if (event.kind === "daypart-relation" && event.source.end !== frame.args[i]?.span?.end) {
        for (const part of event.daughters) {
          const range = frame.args[i]?.span;
          if (!range || tokens[part.nominal.start].sourceStart !== range.start ||
              tokens[part.nominal.end - 1].sourceEnd !== range.end) return false;
          i++;
        }
      }
      if (event.source.end !== frame.args[i++]?.span?.end) return false;
    }
    return i === frame.args.length;
  }
  return { stop, ownsSupport };
}

/** A support whose Method opens after both overt recipients can be
 * joined as a whole to their complete prefix. Require its own Time on
 * the same free member, including any trailing warning, on the root. */
function independentSupportTime(context: HpsgClauseContext, starts: LexicalBoundaries, after: number, allowMultipleTimes = false) {
  for (let at = after; at < context.limit; at++) for (const { sign } of starts[at] ?? []) {
    if (sign?.type !== "method-sign" || !sign.synsem.head.method?.supportVerb) continue;
    const frame = sign.synsem.valence.instructionActions?.[0];
    if (!frame?.args.length || frame.args[0].role !== AdviceArgumentRole.Time) continue;
    // Multiple Time arguments can combine into a single narrower
    // schedule across this boundary. Keep that competition intact.
    if ((!allowMultipleTimes && frame.args.length !== 1) || sign.synsem.valence.instructionActions!.length !== 1 ||
        frame.modality || frame.polarity || frame.force !== AdviceForce.Sequence ||
        frame.span.start !== sign.tokens[0].sourceStart ||
        !selectedActionOwnsMethod(frame, sign.synsem.head.method)) return;
    // A Method can also realize the nominal of a preceding temporal
    // Event. Its Time may then restrict that Activity within the
    // recipient. Keep both readings until the Event is selected.
    for (let from = after; from < at; from++) {
      if (starts[from]?.some(({ sign }) => sign?.synsem.cont.eventSelections?.some(event =>
          !event.owner && event.daughters.some(({ nominal }) =>
            nominal.start === at && nominal.kind === "activity")))) return;
    }
    const time = terminalSupportTime(context, starts, sign);
    if (!time) return;
    let first = at;
    for (const { sign: link } of starts[at - 1] ?? []) {
      if (link?.type !== "connector-sign" || link.span.end !== at) continue;
      const markers = link.synsem.cont.instructionRelationMarkers;
      if (markers?.length !== 1 || !markers[0].implicit || markers[0].kind !== AdviceRelation.Then) return;
      first = at - 1;
    }
    const owns = (source: HpsgSign) => {
      const members = source.synsem.cont.utterance?.members;
      const last = members?.[members.length - 1];
      const s = last?.synsem ?? source.synsem;
      return !last?.choice && !!s.head.method?.supportVerb && !!s.head.schedule &&
        selectedActionOwnsMethod(frame, s.head.method) && time.ownsSupport(s);
    };
    return {
      first,
      hasSelectedHead(source: HpsgSign): boolean {
        const members = source.synsem.cont.utterance?.members;
        const visible = members?.[members.length - 1]?.synsem ?? source.synsem;
        return !!visible.head.method?.supportVerb && selectedActionOwnsMethod(frame, visible.head.method);
      },
      // An exterior consumer can wait for this signed local Time domain.
      // Leave complete crossings and both ways of building them intact.
      overlapsUnclosed(start: number, end: number) {
        return start < first && end > first && end <= time.stop && end < context.limit;
      },
      joins(left: HpsgSign, right: HpsgSign) {
        if (left.span.start >= first || right.span.end <= first) return true;
        return !left.span.start && left.span.end === first && right.span.end === context.limit && owns(right);
      },
      owns
    };
  }
}

/** Project the measured head with its own Amount and Destination. The
 * bound lexical sibling identifies the same Action and the same amount
 * argument. It cannot supply the Site and temporal evidence by itself. */
function measuredPreparation(context: HpsgClauseContext, starts: LexicalBoundaries,
  selected: HpsgSign, destination: HpsgSign): HpsgSign | undefined {
  const binding = selected.synsem.head.dose?.actionBinding;
  if (!binding) return;
  const head = sole(starts[selected.span.start], s =>
    (s.type === "head-complement-phrase" || s.type === "instruction-sign" && !s.synsem.head.dose) &&
    binding.argument.span?.start === context.tokens[s.span.end]?.sourceStart &&
    s.synsem.valence.instructionActions?.length === 1 &&
    selectedActionOrigin(s.synsem.valence.instructionActions[0]) === selectedActionOrigin(binding.frame));
  const amount = head && sole(starts[head.span.end], s => s.type === "dose-sign" &&
    s.span.end === destination.span.start && s.synsem.head.dose?.actionBinding === binding);
  if (!head || !amount || !ownsPreparationDestination(amount, destination, selected)) return;
  const measured = UNIFY_ADJACENT.combine(context, head, amount);
  const full = measured && UNIFY_ADJACENT.combine(context, measured, destination);
  if (full?.synsem.head.dose?.actionBinding?.argument === binding.argument &&
      full.synsem.valence.site?.range?.end === destination.synsem.valence.site?.range?.end) return full;
}

/** Keep the original procedural head on its own selected complement.
 * The homographic Method can instead compete for a transferred Amount. */
function procedureInstruction(context: HpsgClauseContext, starts: LexicalBoundaries,
  at: number, owner: AdviceFrame, end: number): HpsgSign | undefined {
  const head = sole(starts[at], s => s.type === "instruction-sign" &&
    s.synsem.valence.instructionActions?.length === 1 &&
    selectedActionOrigin(s.synsem.valence.instructionActions[0]) === owner);
  const event = head && sole(starts[head.span.end], s => s.type === "event-complement-phrase" &&
    s.span.end === end && s.synsem.cont.eventSelections?.length === 1 &&
    s.synsem.cont.eventSelections[0].representation === "instruction");
  if (!head || !event) return;
  const governor = sole(starts[head.span.end], s => s.type === "event-head-sign");
  const modifier = governor && sole(starts[governor.span.end], s => s.type === "event-modifier-sign");
  // A lexical material can also have a compositional modifier. Retain
  // the higher-scoring proof of that same selected material.
  let complement = event;
  if (governor && modifier) for (const { sign: noun } of starts[modifier.span.end] ?? []) {
    if (noun?.type !== "event-nominal-sign" || noun.span.end !== end) continue;
    const nominal = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, modifier, noun);
    const expanded = nominal && EVENT_CONSTITUENT_PHRASE_RULE.combine(context, governor, nominal);
    if (!expanded || expanded.score <= complement.score) continue;
    const candidate = expanded.synsem.cont.eventSelections?.[0];
    const original = event.synsem.cont.eventSelections![0];
    if (!candidate || candidate.representation !== original.representation ||
        candidate.daughters.length !== 1 || original.daughters.length !== 1 ||
        candidate.daughters[0].relation !== original.daughters[0].relation ||
        candidate.daughters[0].nominal.kind !== original.daughters[0].nominal.kind ||
        !candidate.daughters[0].nominal.argument?.conceptId ||
        candidate.daughters[0].nominal.argument.conceptId !== original.daughters[0].nominal.argument?.conceptId) return;
    complement = expanded;
  }
  return UNIFY_ADJACENT.combine(context, head, complement);
}

/** Each Time is a signed complement of the terminal Method. A further
 * warning joins as its own marked adjunct to that entire continuation. */
function markedSupportTail(context: HpsgClauseContext, starts: LexicalBoundaries, link: HpsgSign,
  support: HpsgSign, frame: AdviceFrame, stop: number, limit = context.limit): HpsgSign | undefined {
  let timed: HpsgSign = support;
  for (const arg of frame.args) {
    const event = sole(starts[timed.span.end], s => s.type === "event-complement-phrase" &&
      s.synsem.cont.eventSelections?.length === 1 &&
      s.synsem.cont.eventSelections[0].representation === "schedule" &&
      s.synsem.cont.eventSelections[0].source.end === arg.span?.end);
    const joined = event && UNIFY_ADJACENT.combine(context, timed, event);
    if (!joined) return;
    timed = joined;
  }
  if (timed.span.end !== stop) return;
  let tail = UTTERANCE_RULE.combine(context, link, timed);
  if (!tail) return;
  if (stop < limit) {
    const ending = soleSequenceLink(starts[stop]);
    if (!ending) return;
    const warning = sole(starts[ending.span.end], s => s.type === "instruction-sign" && s.span.end === limit);
    const adjunct = warning && MARKED_ADJUNCT_RULE.combine(context, ending, warning);
    tail = adjunct && UTTERANCE_RULE.combine(context, tail, adjunct);
    if (!tail) return;
  }
  return tail;
}

/** A terminal support Method has its own complete Time arguments.
 * A measured preparation before the implicit sequence delimiter can
 * combine with that Method, but cannot govern a bare interior Time. */
function scheduledSupport(context: HpsgClauseContext, starts: LexicalBoundaries,
  transfers = context.clinicalCache.preparationDestinations, ends?: LexicalBoundaries) {
  const { limit, tokens } = context;
  if (transfers?.size !== 1) return;
  const [destination, binding] = transfers.entries().next().value!;
  const preparer = selectedActionOrigin(binding.frame);
  let indication: HpsgSign | undefined;
  let support: HpsgSign | undefined, selected: HpsgSign | undefined, seam = -1;
  let governor: HpsgSign | undefined, firstTarget: HpsgSign | undefined, choices: HpsgSign[] | undefined;
  const period = soleSequenceLink(starts[limit - 1]);
  const final = period && terminalDelimiter(period) ? period : undefined;
  const negative = sole(ends?.[final?.span.start ?? limit], s => s.type === "instruction-sign" &&
    warningBody(s, 0, s.tokens.length - 1, true) && s.synsem.valence.instructionActions![0].polarity === AdvicePolarity.Negate);
  const ending = negative && starts[negative.span.start]?.length === 1 &&
    !negative.synsem.valence.instructionActions![0].args.length ? negative : undefined;
  const stopAt = ending ? ending.span.end : limit;
  let inactive = false;
  for (let i = 0; i < starts.length; i++) for (const { sign } of starts[i] ?? []) {
    // A retired interior projection cannot replace the sole closed
    // warning. Require the actual signed root below before pruning.
    if (!sign && ending && i > ending.span.start && i < stopAt) { inactive = true; continue; }
    if (!sign || sign.warnings?.length) return;
    const { head, valence, nonlocal, cont } = sign.synsem;
    if (valence.prn) {
      if (indication || sign.type !== "prn-sign") return;
      indication = sign;
    }
    if (valence.instructionReferences || valence.instructionCondition ||
        valence.instructionConditionAntecedents || valence.relativeInterval || valence.instructionSiteEllipsis ||
        nonlocal?.scopeRequirements?.length || cont.condition || cont.guard || cont.regimenAdjustment ||
        head.method?.doseReference) return;
    const action = valence.instructionActions?.[0];
    if ((head.method?.procedureHead || head.method?.applicationVerb) && action?.args.length === 1 &&
        action.args[0].role === AdviceArgumentRole.Site) governor = sign;
    const marker = cont.coordinationMarker;
    if (marker) {
      const span = governor?.synsem.valence.instructionActions![0].args[0].span;
      if (governor && span && marker.sourceRange && !marker.implicit && marker.sourceRange.start > span.start &&
          (governor.synsem.head.method!.procedureHead && marker.sourceRange.end < span.end ||
            span.end === tokens[sign.span.start - 1]?.sourceEnd)) {
        firstTarget ??= governor;
        (choices ??= []).push(sign);
      } else if (marker.coordination === "disjunction") return;
    }
    if (head.dose) {
      if (head.dose.actionBinding !== binding) return;
      if (sign.type === "instruction-sign" && sign.span.end === destination.span.end) selected = sign;
    }
    if (sign.type === "connector-sign" && cont.instructionRelationMarkers?.[0]?.implicit && !support)
      seam = sign.span.start;
    if (!head.method?.supportVerb || sign.type !== "method-sign") continue;
    const frame = valence.instructionActions?.[0];
    if (!frame?.args.length || frame.args[0].role !== AdviceArgumentRole.Time) continue;
    if (support || valence.instructionActions!.length !== 1 || frame.modality || frame.polarity ||
        frame.force !== AdviceForce.Sequence || frame.span.start !== sign.tokens[0].sourceStart ||
        !selectedActionOwnsMethod(frame, head.method)) return;
    support = sign;
  }
  if (!support || !selected || seam <= destination.span.end) return;
  const frame = support.synsem.valence.instructionActions![0], origin = selectedActionOrigin(frame);
  const start = support.span.start;
  const link = soleSequenceLink(starts[seam]);
  if (!link || link.span.end !== start || preparer.span.end > tokens[seam].sourceStart ||
      !link.synsem.cont.instructionRelationMarkers![0].implicit) return;
  const time = terminalSupportTime(context, starts, support, stopAt);
  if (!time) return;
  const { stop, ownsSupport } = time;
  if (ending && soleSequenceLink(starts[stop])?.span.end !== ending.span.start) return;
  const choice = choices && firstTarget && selectedTargetChoice(context, starts, firstTarget, choices);
  if (choices && !choice) return;
  let opening: HpsgSign | undefined;
  // Each application must be licensed by its own selected Site.
  // Several patients are possible only inside the same actual choice.
  const coordinated = choice && !choice.internal;
  const alternatives = coordinated && choice.markers.some(link =>
    link.synsem.cont.coordinationMarker!.coordination === "disjunction");
  let recipient: AdviceFrame | undefined;
  for (const entries of starts) for (const { sign } of entries ?? []) {
    if (!sign || sign === link) continue;
    if (sign.span.start < seam && sign.span.end > seam) return;
    if (coordinated && sign.span.end === choice.start &&
        (sign.synsem.cont.coordinationMarker || sign.synsem.cont.instructionRelationMarkers)) {
      if (opening && opening !== sign) return;
      opening = sign;
    }
    const heads = sign.synsem.valence.instructionActions;
    if (!heads) continue;
    for (const head of heads) {
      if (sign.span.start < seam && head.span.end > tokens[seam].sourceStart) return;
      if (sign.span.start >= start && sign.span.start < stop && selectedActionOrigin(head) !== origin) return;
    }
    const method = sign.synsem.head.method;
    if (!method || method.supportVerb || method.procedureHead || sign.span.start >= seam) continue;
    if (method.headClass !== "administration" || heads.length !== 1 || heads[0].modality || heads[0].polarity ||
        !selectedActionOwnsMethod(heads[0], method) || heads[0].span.start <= preparer.span.end ||
        !heads[0].args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span)) return;
    const patient = selectedActionOrigin(heads[0]);
    if (alternatives) {
      if (choice.operands.get(sign.span.end)?.owner !== patient) return;
    } else if (recipient && recipient !== patient) return;
    recipient ??= patient;
  }
  const bound = selected.span, patientEnd = recipient?.span.end;
  let target = seam;
  while (recipient && target && tokens[target - 1].sourceStart >= recipient.span.start) target--;
  if (recipient && (target === seam || tokens[target].sourceStart !== recipient.span.start)) return;
  // A terminal Activity selected by a preceding directive cannot be
  // detached to take the measured transfer as its own complement.
  let prefix: AdviceFrame | undefined;
  for (const { sign } of starts[0] ?? []) {
    const heads = sign?.synsem.valence.instructionActions;
    if (!sign || heads?.length !== 1 || heads[0].modality || heads[0].polarity ||
        heads[0].force !== AdviceForce.Sequence || heads[0].span.start !== tokens[0].sourceStart ||
        prefix && prefix !== heads[0]) { prefix = undefined; break; }
    prefix = heads[0];
  }
  let end = 0;
  if (prefix) while (end < bound.start && tokens[end].sourceEnd <= prefix.span.end) end++;
  const initial = end && prefix?.span.end === tokens[end - 1].sourceEnd ? codedActivity(end, starts) : undefined;
  const incoming = initial && initial.link.span.end === bound.start &&
    initial.link.synsem.cont.instructionRelationMarkers![0].implicit &&
    independentSuccessor(starts, initial.link) === preparer ? initial : undefined;
  const prior = recipient && incoming;
  // Without an alternative, multiple explicit applications can
  // still introduce distinct administrations outside this domain.
  if (!alternatives && firstTarget?.synsem.head.method?.applicationVerb) return;
  if (indication) {
    if (!recipient || coordinated || indication.span.end !== seam || indication.span.start <= target) return;
    // Require an actual unqualified Site and its adjacent plain PRN.
    // Longer registered arguments and a separate indication retain
    // the unrestricted chart and the original scope competition.
    let located = false;
    for (let i = target; i < indication.span.start; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.synsem.cont.coordinationMarker) return;
      if (sign.type === "site-sign" && sign.span.end === indication.span.start &&
          selectedApplicationNeed(recipient, sign.synsem.valence.site, indication.synsem.valence.prn)) located = true;
    }
    if (!located) return;
  }
  // A measured initial transfer can only enter the continuation
  // across a selected procedure link.
  const initialTransfer = !!context.clinicalCache.preparationDestinations && !bound.start && !coordinated &&
    preparer.span.start === tokens[0].sourceStart;
  const direct = !!recipient && !coordinated;
  const local = incoming && ending && !recipient && !choice ? new Set<AdviceFrame>() : undefined;
  const sequence = (incoming || initialTransfer) && scheduledPreparationRun(context, starts, preparer, bound.end, target,
    direct, !!alternatives && !!recipient, local);
  const peer = sequence && !coordinated && sequence.end < seam &&
    scheduledProcedurePeer(context, starts, sequence, bound.end, seam, recipient, choice);
  // A bare sequence marker needs a direct recipient or two linked
  // predicates with their own selected arguments. A separate choice
  // retains its independent scope.
  const run = sequence && (direct || peer || !sequence.implicit && !initialTransfer) ? sequence : undefined;
  // Procedures internal to a closed sequence can still share one
  // neutral support. A free-standing group retains its own choices.
  const separate = alternatives && (!!recipient || !run && !choice.lexicalProcedure);
  const entrances = initialTransfer && recipient && run ? new Set<number>() : undefined;
  const bare = patientEnd === tokens[seam - 1].sourceEnd;
  if (entrances && run) for (const edge of run.links) {
    if (bare) entrances.add(edge.span.start);
    entrances.add(edge.span.end);
  }
  function single(sign: HpsgSign) {
    const u = sign.synsem.cont.utterance;
    return !u ? sign.synsem : u.members.length === 1 && !u.members[0].choice && !u.members[0].allowance
      ? u.members[0].synsem : undefined;
  }
  function body(b: HpsgSynsem): boolean {
    const patient = b.valence.site?.actionOwner, amount = b.head.dose?.actionBinding;
    return !!patient && selectedActionOrigin(patient) === recipient &&
      !!b.head.method?.applicationVerb && selectedActionOwnsMethod(patient, b.head.method) &&
      !!amount && amount.argument === binding.argument && selectedActionOrigin(amount.frame) === preparer &&
      (!prior || !!b.cont.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === prefix &&
        e.source.start === prior.event.source.start && e.source.end === prior.event.source.end));
  }
  // Timing and a closing warning cannot repair a missing branch,
  // disconnected Site or displaced preparation. Check that same
  // ordered prefix before joining the marked support and on the root.
  function ownsBranches(u: NonNullable<HpsgSynsem["cont"]["utterance"]>, timed: boolean): boolean {
    if (!choice || u.pending || u.mealPattern || u.members.length !== choice.owners.length + (timed ? 2 : 1)) return false;
    const first = u.members[0], last = u.members[u.members.length - 1];
    const prep = first.synsem, time = last.synsem, amount = prep.head.dose?.actionBinding;
    if (first.choice || prep.valence.site || !amount || amount.argument !== binding.argument ||
        selectedActionOrigin(amount.frame) !== preparer || run && !run.witnessed(prep) ||
        incoming && !prep.cont.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === prefix &&
          e.source.start === incoming.event.source.start && e.source.end === incoming.event.source.end) ||
        timed && (last.choice || !time.head.method?.supportVerb || !selectedActionOwnsMethod(frame, time.head.method) ||
          !time.head.schedule || !ownsSupport(time))) return false;
    const group = u.members[1].choice?.groupId;
    if (!group || u.links.length !== u.members.length - 1) return false;
    for (let i = 0; i < choice.owners.length; i++) {
      const owner = choice.owners[i], m = u.members[i + 1], s = m.synsem;
      const site = s.valence.site, action = site?.actionOwner, arg = owner.args[0];
      if (m.choice?.groupId !== group || !action || selectedActionOrigin(action) !== owner ||
          !s.head.method || !selectedActionOwnsMethod(action, s.head.method) ||
          !s.valence.instructionActions || s.valence.instructionActions.indexOf(action) < 0 ||
          action.args.indexOf(arg) < 0 ||
          !site.range || site.range.start < arg.span!.start || site.range.end !== arg.span!.end) return false;
      const edge = u.links[i];
      if (edge.from !== i || edge.to !== i + 1) return false;
      if (!i) {
        const marker = opening?.synsem.cont;
        if (edge.kind !== "independent" && edge.kind !== "coordination" ||
            edge.sourceRange.start < first.sourceRange.end || edge.sourceRange.end > m.sourceRange.start ||
            marker && !equalStructuredValues(edge.sourceRange, marker.coordinationMarker?.sourceRange ??
              marker.instructionRelationMarkers?.[0]?.sourceRange)) return false;
        continue;
      }
      // The actual utterance selects the grouping. A conjunction
      // stays on the same branch. Only the selected alternative
      // marker separates two branches, at its own source position.
      const marker = choice.markers[i - 1].synsem.cont.coordinationMarker!;
      const alternative = marker.coordination === "disjunction";
      const distinct = m.choice.branchId !== u.members[i].choice?.branchId;
      if (edge.kind !== (alternative ? "alternative" : "coordination") || distinct !== alternative ||
          !equalStructuredValues(edge.sourceRange, marker.sourceRange)) return false;
    }
    if (!timed) return true;
    const closing = u.links[u.links.length - 1];
    return closing.from === u.members.length - 2 && closing.to === u.members.length - 1 &&
      closing.kind === "independent" && equalStructuredValues(closing.sourceRange,
        link!.synsem.cont.instructionRelationMarkers![0].sourceRange);
  }
  function owns(root: HpsgSign): boolean {
    const u = root.synsem.cont.utterance;
    if (separate) return !!u && ownsBranches(u, true);
    if (u && (u.members.length !== 1 || u.pending || u.mealPattern ||
        u.members[0].choice || u.members[0].allowance)) return false;
    const b = u ? u.members[0].synsem : root.synsem;
    const patient = b.valence.site?.actionOwner, amount = b.head.dose?.actionBinding;
    const method = b.head.method, receiver = amount?.administration;
    if (indication && (!b.valence.prn?.enabled ||
        !equalStructuredValues(b.valence.prn.sourceRange, indication.synsem.valence.prn!.sourceRange) ||
        !patient || patient.args.length !== 1 || patient.args[0].span?.end !== b.valence.site?.range?.end)) return false;
    if (!method || !selectedActionOwnsMethod(frame, method) || !receiver ||
        selectedActionOrigin(amount.frame) !== preparer || amount.argument !== binding.argument ||
        b.head.dose?.attachmentClass !== "administration" || !b.head.schedule) return false;
    if (run && !run.witnessed(b) || choice && !choice.witnessed(b)) return false;
    if (recipient) {
      if (!patient || !body(b) || receiver !== patient ||
          !b.valence.instructionSupports?.some(s => s.administration === patient &&
            selectedActionOrigin(s.frame) === origin)) return false;
    } else {
      // An overt support Method may itself own the transferred Amount.
      // A Destination remains on the transfer. A subsequent procedure
      // can have a local Site of its own without competing for the dose.
      // Require the selected governor and the actual argument extent.
      const site = b.valence.site;
      if (!method.supportVerb || selectedActionOrigin(receiver) !== origin) return false;
      if (site) {
        if (!patient || site.treatmentLocus) return false;
        if (selectedActionOrigin(patient) === preparer) {
          if (!equalStructuredValues(site.range, destination.synsem.valence.site?.range)) return false;
        } else {
          const range = site.range, actions = b.valence.instructionActions;
          if (site.attachmentClass !== "procedure" || !range || site.administrationOwner ||
              patient.span.start < preparer.span.end || patient.span.end > frame.span.start ||
              !actions || actions.indexOf(patient) < 0 || !patient.args.some(a =>
                a.role === AdviceArgumentRole.Site && a.span && a.span.start <= range.start &&
                a.span.end === range.end)) return false;
        }
      }
    }
    if (run && !recipient && incoming && !b.cont.eventSelections?.some(e => e.owner &&
        selectedActionOrigin(e.owner) === prefix && e.source.start === incoming.event.source.start &&
        e.source.end === incoming.event.source.end)) return false;
    return ownsSupport(b);
  }
  // A measured transfer between a selected Activity and a terminal
  // support can be saturated on its actual lexical edges. The interior
  // must have one closed projection per link and no external recipient.
  function supportedSequence() {
    if (!run || !incoming || recipient || choice || peer || run.end !== seam ||
        !link || !support || !selected || !prefix || indication || run.implicit) return;
    const a = (l: HpsgSign, r: HpsgSign) => UNIFY_ADJACENT.combine(context, l, r);
    const u = (l: HpsgSign, r: HpsgSign) => UTTERANCE_RULE.combine(context, l, r);
    const initial = sole(starts[0], s => s.type === "instruction-sign" &&
      s.span.end === incoming.phrase.span.start && closedProcedure(context, s));
    const activity = initial && a(initial, incoming.phrase);
    const marked = activity && a(activity, incoming.link);
    if (!marked) return;
    const transfer = measuredPreparation(context, starts, selected, destination);
    let sequence = transfer && a(marked, transfer);
    if (!sequence) return;
    for (const marker of run.links) {
      const at = marker.span.end;
      let step = closedProcedureAt(context, starts, at, local);
      if (!step) return;
      if (at === run.head) {
        step = procedureInstruction(context, starts, at, run.procedure, seam);
        if (!step) return;
      }
      const next = a(marker, step);
      sequence = next && a(sequence, next);
      if (!sequence) return;
    }
    const tail = markedSupportTail(context, starts, link, support, frame, stop, stopAt);
    if (!tail) return;
    let reading = u(sequence, tail);
    if (reading && final && stopAt !== limit) reading = u(reading, final);
    if (reading && reading.span.end === limit && reading.consumedTokenIndices.length === limit &&
        owns(reading)) return [reading];
  }
  const closedReadings = supportedSequence();
  if ((inactive || stopAt !== limit || local?.size) && !closedReadings) return;
  return {
    closedReadings,
    // For a separately headed choice the incoming connector
    // establishes the left boundary even without a longer procedure.
    restrict: indication ? !!run || soleSequenceLink(starts[bound.end])?.span.end === target :
      !coordinated || !!run || !!alternatives && !!opening,
    admits(low: number, high: number): boolean {
      // The transfer has no preceding Event to anchor the left edge.
      // A complete left prefix may carry a selected link. Its right
      // daughter can then reach the recipient with either transport
      // of the connector, or carry the complete marked support.
      if (run?.implicit && peer && !recipient && peer.acceptsPrefix(low, high)) return true;
      if (entrances && run) {
        // The initial procedure and its Activity can take the
        // conjunction before the right peer joins its own schedule.
        if (peer && run.implicit && !bare && run.last === bound.end &&
            (!low && high === target || low === target && high === limit)) return true;
        if (!low && entrances.has(high)) return true;
        if (bare && high === start && (!low || low >= run.connector || entrances.has(low))) return true;
        if (entrances.has(low) && high > run.last && !(low >= run.last && high <= run.end))
          return high === run.head || high === run.connector || high === target || high === seam || high === limit;
      }
      if (run && !run.admits(low, high) || choice && !choice.admits(low, high)) return false;
      if (!separate && prior && low > 0 && (low < prior.phrase.span.end && high > prior.phrase.span.end ||
          low < bound.end && high > target)) return false;
      if (!separate && patientEnd !== undefined && low < bound.end && high > target && tokens[high - 1].sourceEnd < patientEnd) return false;
      if (low < bound.start && high > bound.start && high < bound.end ||
          low > bound.start && low < bound.end && high > bound.end) return false;
      // A complete choice can be marked by its own incoming
      // connector. Keep all local associations. An interior prefix
      // cannot take the independent Time or its closing warning.
      if (separate) {
        if (low >= seam) return true;
        if (high > seam) return !low && high === limit;
        if (low >= choice.start || high <= choice.start) return true;
        return high === seam && (!low || !opening || low === opening.span.start);
      }
      if (coordinated && !recipient) {
        // A complete instruction can accept the independent support
        // at its own outer edge. Inside a closed sequence, let the
        // coordinated operand carry the marker to the preceding head.
        if (!run) return high <= seam || low >= seam || high === start && low === choice.start ||
          high === limit && (!low || low === choice.start || low === opening?.span.start);
        if (low < run.head && high > run.head) return !low && high === limit;
        if (low > run.head && low < choice.start && high > choice.start) return false;
        if (low === run.head && high > choice.start && high < start) return false;
        if (low >= seam || high <= seam) return true;
        return high === start && (low === choice.start || low === run.head) ||
          high === limit && low === run.head;
      }
      if (peer) return peer.admits(low, high);
      return high <= seam || low >= start || !low && high === start ||
        (low === seam || low === 0) && (high === stop || high === limit);
    },
    // The support Method can supply Time. It cannot install a
    // missing application Site or transfer. A final warning cannot
    // repair missing scheduled ownership on its left.
    admitsDaughters(left: HpsgSign, right: HpsgSign): boolean {
      if (left.span.start || left.span.end < seam) return true;
      if (separate) {
        const u = left.synsem.cont.utterance;
        return left.span.end !== seam || !!u && ownsBranches(u, false);
      }
      if (!recipient) return true;
      const b = single(left);
      if (!b || !body(b)) return false;
      if (left.span.end === stop) return !!b.head.schedule && !!b.head.dose?.actionBinding?.administration;
      if (right.span.end === start) return true;
      const r = single(right);
      return !!r?.head.schedule && !!r.head.method?.supportVerb && selectedActionOwnsMethod(frame, r.head.method);
    },
    // A reading that leaves these selected obligations open cannot
    // displace their complete realization in a source-spanning root.
    compareRoots(candidate: HpsgSign, prior: HpsgSign) {
      return Number(owns(candidate)) - Number(owns(prior));
    },
    owns: peer ? (root: HpsgSign) => owns(root) && peer.witnessed(root) : owns
  };
}

function sourceInstructionAt(context: HpsgClauseContext, starts: LexicalBoundaries, at: number) {
  const entries = starts[at];
  if (entries?.length !== 2) return;
  const mark = entries.find(d => d.sign && terminalDelimiter(d.sign))?.sign;
  const tail = entries.find(d => d.sign?.type === "instruction-sign")?.sign;
  if (!mark || mark.span.end !== at + 1 || !tail || tail.span.end <= mark.span.end) return;
  const end = tail.span.end;
  const item = tail.synsem.valence.instructions?.[0], proof = item?.evidence?.[0], span = proof?.spans?.[0];
  if (!item?.text || item.attachment !== "administration" || item.coding || item.frames?.length ||
      item.evidence?.length !== 1 || proof?.clinicalKind || proof?.lexicalCategory !== "instruction" ||
      proof.spans?.length !== 1 || span?.start !== context.tokens[mark.span.end].sourceStart ||
      span.end !== context.tokens[end - 1].sourceEnd || span.text !== item.text) return;
  if (!starts[mark.span.end]?.length) return;
  for (let i = at; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (sign === mark) continue;
    if (!sign || sign.type !== "instruction-sign" || sign.span.end !== end || i > mark.span.end ||
        sign.synsem.head.method || sign.synsem.head.dose || sign.synsem.head.schedule ||
        sign.synsem.valence.instructionActions?.length || sign.synsem.valence.opaqueInstruction ||
        sign.synsem.valence.instructions?.length !== 1 ||
        !equalStructuredValues(sign.synsem.valence.instructions[0], item)) return;
  }
  return tail;
}

/** A closed Action and the administration instructions it owns. Each
 * lexical pair selects one source occurrence. The implicit delimiter can
 * still attach on either side of the Action or of the instruction group.
 * Inside that group it cannot relate two Actions: neither instruction
 * supplies one. Keep the real adjuncts and the two group beginnings for
 * native rank and evidence, without carrying subsets of internal links. */
function instructionOccurrences(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const owner = independentSuccessor(starts, 0);
  if (!owner || owner.polarity || owner.modality || !owner.args.length ||
      owner.span.end >= context.tokens[context.limit - 1].sourceEnd) return;
  const span = tokenSpanForSource(context, owner.span);
  if (!span || span.start) return;
  const cut = span.end;
  const first = sourceInstructionAt(context, starts, cut);
  if (!first) return;
  // A final relative predicate may itself select the instruction, and
  // every competing Action would require its own attachment proof.
  for (let i = 0; i < cut; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { valence, cont } = sign.synsem;
    if (sign.span.end > cut || sign.warnings?.length || valence.instructionCondition || valence.instructions ||
        (cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction) && sign.span.end === cut ||
        cont.coordinationMarker?.coordination === "disjunction" || sign.synsem.nonlocal?.scopeRequirements?.length ||
        valence.instructionActions?.some(frame => selectedActionOrigin(frame) !== owner)) return;
  }
  const endpoints: number[] = [], occurrences = [first];
  const marked = new Set<number>();
  let end = first.span.end;
  while (end < context.limit) {
    const row = starts[end];
    if (row?.length === 1 && row[0].sign?.span.end === context.limit && terminalDelimiter(row[0].sign)) break;
    const item = sourceInstructionAt(context, starts, end);
    if (!item) return;
    occurrences.push(item);
    marked.add(end);
    endpoints[end] = item.span.end;
    endpoints[end + 1] = Math.min(item.span.end + 1, context.limit);
    end = item.span.end;
  }
  if (end < context.limit) endpoints[occurrences[occurrences.length - 1].span.start] = context.limit;
  const group = (start: number) => start === cut || start === cut + 1;
  const admits = (start: number, stop: number) => start === 0 || group(start) ||
    (start < cut ? stop <= cut + 1 : stop <= endpoints[start]);
  return {
    admits, admitsStaged: admits,
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      const { start, end: stop } = right.span;
      if (start < cut || left.span.start && !group(left.span.start)) return true;
      if (left.span.start) {
        if (start === end || stop <= first.span.end + 1) return true;
        if (!marked.has(start)) return false;
      }
      if (stop !== endpoints[start] && stop !== end &&
          !(group(start) && (stop === first.span.end || stop === first.span.end + 1 || stop === context.limit))) return false;
      return !right.synsem.cont.instructionRelationMarkers?.some(marker =>
        marker.sourceRange.start !== context.tokens[cut].sourceStart &&
        marker.sourceRange.end !== right.tokens[right.tokens.length - 1].sourceEnd);
    },
    owns(root: HpsgSign) {
      const { instructionActions, instructions } = root.synsem.valence;
      if (instructionActions?.length !== 1 || selectedActionOrigin(instructionActions[0]) !== owner ||
          instructions?.length !== occurrences.length) return false;
      for (let i = 0; i < instructions.length; i++)
        if (!equalStructuredValues(instructions[i], occurrences[i].synsem.valence.instructions![0])) return false;
      return true;
    }
  };
}

/** The selected terminal directive owns its complete authored arguments. A
 * connector can transport it to the full receiving program. The chart need
 * not attach the same directive to every local subprogram first. */
function terminalClosedDirectiveDomain(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const last = context.limit;
  let cut = -1, body = -1, owner: AdviceFrame | undefined;
  for (let at = 1; at < last; at++) {
    const link = soleSequenceLink(starts[at]), edge = link?.synsem.cont.instructionRelationMarkers?.[0];
    if (!link || !edge?.implicit) continue;
    for (const { sign } of starts[link.span.end] ?? []) {
      if (!sign || !completeWarning(sign, last)) continue;
      const frame = sign.synsem.valence.instructionActions![0];
      if (!frame.polarity || frame.modality || sign.synsem.valence.instructionReferences?.length ||
          sign.synsem.valence.instructionWithholding?.length || sign.synsem.valence.prn ||
          sign.synsem.cont.condition || sign.synsem.cont.clinicalAdjunct) continue;
      if (owner && (owner !== selectedActionOrigin(frame) || cut !== at)) return;
      owner = selectedActionOrigin(frame);
      cut = at;
      body = link.span.end;
    }
  }
  if (!owner || body <= cut) return;
  const warning = owner;
  return {
    admits(start: number, end: number): boolean { return !start || start >= cut || end <= body; },
    owns(root: HpsgSign): boolean {
      const cutSource = context.tokens[cut].sourceStart;
      const actual = root.synsem.valence.instructionActions;
      const tail = actual?.[actual.length - 1];
      if (actual && actual.length >= 2 && tail && selectedActionOrigin(tail) === warning &&
          tail.span.end === warning.span.end) {
        let before = true;
        for (let i = 0; i + 1 < actual.length; i++) if (actual[i].span.end > cutSource) { before = false; break; }
        if (before) return true;
      }
      let found = false, body = false;
      function check(s: HpsgSynsem): boolean {
        const actions = s.valence.instructionActions;
        for (let i = 0; i < (actions?.length ?? 0); i++) {
          const action = actions![i];
          if (selectedActionOrigin(action) === warning) {
            if (i + 1 !== actions!.length || action.span.end !== warning.span.end ||
                action.polarity !== warning.polarity || action.modality !== warning.modality ||
                !equalStructuredValues(action.args, warning.args)) return false;
            found = true;
          } else if (action.span.end > cutSource) return false;
          else body = true;
        }
        return true;
      }
      // Utterance members project their selected shared adjuncts without
      // copying the whole Action list to the root. Verify those same
      // native occurrences, not the storage shape of one derivation.
      const u = root.synsem.cont.utterance;
      if (!u || u.pending || !check(root.synsem)) return false;
      // A warning shared over genuinely coordinated alternatives can
      // change the ordering of their scope closures. Keep that forest
      // unrestricted unless the root itself already owns them.
      for (const link of u.links)
        if (link.kind === "coordination" || link.kind === "alternative" || link.condition) return false;
      for (const member of u.members)
        if (member.choice || member.allowance || !check(member.synsem)) return false;
      for (const adjunct of u?.adjuncts ?? []) if (!check(adjunct.synsem)) return false;
      return found && body;
    }
  };
}

/** The measured head and each scheduled Site select a single Action.
 * A preparation supplies its own Amount through a transfer. A direct
 * Method selects that Amount locally. Both must retain the authored
 * argument, the original Action and each position's calendar. */
function measuredApplicationPositions(
  context: HpsgClauseContext, starts: LexicalBoundaries, head: HpsgSign, amount: HpsgSign,
  owner: AdviceFrame, transferEnd?: number
) {
  const { tokens, limit } = context;
  const binding = amount.synsem.head.dose?.actionBinding;
  const method = head.synsem.head.method, start = head.span.start;
  if (!binding || !method?.sourceRange || method.doseReference || !selectedActionOwnsMethod(owner, method)) return;
  const prepared = transferEnd !== undefined;
  const args = prepared ? owner.args : owner.args.filter(arg => arg !== binding.argument);
  const [target, time] = args;
  if (args.length > 2 || target?.role !== AdviceArgumentRole.Site || !target.span || !target.relation ||
      time && (time.role !== AdviceArgumentRole.Time || !time.span || time.span.start < target.span.end)) return;

  function position(at: number, alternative = false) {
    // A fresh measured Method brings its own Site and selects a
    // different Amount. Otherwise the first Action is shared.
    const local = alternative ? independentSuccessor(starts, at, true, true) : undefined;
    if (local) {
      const verb = starts[at]?.find(x => x.sign?.type === "method-sign")?.sign;
      const amount = local.args.find(arg => arg.role === AdviceArgumentRole.Amount);
      if (!verb?.synsem.head.method?.applicationVerb || !amount?.quantity || !amount.span ||
          !selectedActionOwnsMethod(local, verb.synsem.head.method) || local.polarity || local.modality) return;
      const dose = starts[verb.span.end]?.find(x => x.sign?.type === "dose-sign" &&
        x.sign.synsem.head.dose?.actionBinding?.argument === amount)?.sign;
      if (!dose || dose.warnings?.length) return;
      at = dose.span.end;
    }
    const site = starts[at]?.find(x => x.sign?.type === "site-sign" &&
      x.sign.synsem.valence.site?.locativeGovernor)?.sign;
    const nominal = site?.synsem.valence.site;
    if (site && (site.warnings?.length || !nominal?.range || nominal.coordination || nominal.restrictions?.length)) return;
    if (local && (!site || !local.args.some(arg => arg.role === AdviceArgumentRole.Site &&
        arg.relation === nominal?.locativeGovernor && arg.span?.start === site.tokens[1]?.sourceStart &&
        arg.span?.end === nominal?.range?.end))) return;
    const begin = site?.span.end ?? at;
    const calendar = calendarPositionAt(starts, begin, limit);
    const point = calendar ?? positionTimeAt(starts, begin);
    if (!point || point.time.warnings?.length) return;
    const neutral = calendar && emptyCalendarMarker(
      starts[point.time.span.start === begin ? point.time.span.end : begin], calendar.daySign.span.start);
    if (calendar && (calendar.daySign.warnings?.length || !neutral)) return;
    return { site, nominal, local, alternative, begin, on: point.time.span.end, ...point, day: calendar?.day,
      neutral, dayEnd: calendar?.daySign.span.end, end: calendar?.end ?? point.time.span.end };
  }
  const first = position(prepared ? head.span.end : amount.span.end);
  if (!first?.site || first.nominal?.locativeGovernor !== target.relation ||
      first.site.tokens[1]?.sourceStart !== target.span.start || first.nominal.range?.end !== target.span.end ||
      time && tokens[first.on - 1].sourceEnd !== time.span!.end &&
      (!first.dayEnd || tokens[first.dayEnd - 1].sourceEnd !== time.span!.end)) return;
  const positions = [first];
  let end = first.end;
  // Each overt link belongs to its own occurrence. A conjunction
  // continues its branch, even when a disjunction preceded it.
  let following: number | undefined;
  let alternatives = 0;
  for (;;) {
    const choice = coordinationEnd(starts, end, "disjunction");
    const at = choice ?? coordinationEnd(starts, end);
    if (!at) break;
    const next = position(at, !!choice);
    if (!next && !choice && prepared && !alternatives && positions.length > 1 &&
        first.day && positions.every(p => p.day === first.day && (p === first || !p.site)) &&
        starts[end]?.some(({ sign }) => sign?.synsem.cont.coordinationMarker?.implicit && sign.span.end === at) &&
        starts[at]?.some(({ sign }) => sign?.synsem.valence.instructionWithholding?.length)) {
      following = at;
      break;
    }
    if (!next || !!next.day !== !!first.day) return;
    if (choice) alternatives++;
    positions.push(next);
    end = next.end;
  }
  const alternative = alternatives > 0;
  const independent = positions.some(p => !!p.local);
  if (positions.length === 1) return;
  if (!prepared) {
    // A local Day and Time may share the first Site. The selected
    // occurrence must retain that exact nominal in the root proof.
    if (independent || !method.applicationVerb || !first.day && positions.some(p => !p.site)) return;
  } else if (!independent && (!time || !first.day) ||
      independent && (!method.applicationVerb || positions.some(p => p !== first && !p.local))) return;
  // The same recipient and weekday license a shared set of times.
  // Distinct local calendars instead need the marked dependent
  // under the full left Action, with each local time still attached.
  const separate = alternative || positions.some(p => p !== first && (p.site || p.day !== first.day));
  // Every governed Day here has its own overt calendar head. Demand
  // that projection in the local product. Its featureless connector
  // twin stays in the ordinary chart for an unrestricted competition.
  const neutral = first.day ? new Set(positions.map(p => p.neutral!)) : undefined;
  const terminal = end + 1 === limit && soleSequenceLink(starts[end])?.synsem.cont.instructionRelationMarkers?.[0].implicit;
  // The typed Duration can complete a local calendar before a
  // postposed PRN. Keep the actual guard readings in competition.
  const duration = (alternative || !prepared) && !independent && procedureDuration(starts[end]);
  const stop = duration ? duration.span.end : end;
  // A conjunct can complete the shared head before its Weekday
  // combines with a following Duration. Keep both attachments.
  const last = positions[positions.length - 1];
  const openDay = duration && !last.alternative && last.dayEnd === end && last.on < end;
  const lastLink = following && soleSequenceLink(starts[limit - 1]);
  const commandEnd = lastLink && lastLink.span.end === limit && terminalDelimiter(lastLink) ? limit - 1 : limit;
  const guards = alternative && starts[stop];
  const need = guards && guards.find(x => x.sign?.synsem.valence.instructionCondition?.prnReading)?.sign;
  const predicate = need && guards && guards.every(({ sign }) => sign?.type === "medication-guard-phrase" &&
    !sign.warnings?.length && sign.span.end === need.span.end) &&
    (need.span.end === limit || need.span.end === limit - 1 &&
      soleSequenceLink(starts[need.span.end])?.synsem.cont.instructionRelationMarkers?.[0].implicit) ? need : undefined;
  return {
    end, independent, duration,
    admits(a: number, b: number) {
      // The withholding directive cannot take just the last Day
      // of an already shared Time list. Keep the internal readings
      // and the two possible attachments of the delimiter.
      if (following && a < end && b > end && (a !== 0 || b > following && b < commandEnd)) return false;
      // A leading Day admits a complete Event before the clock
      // attaches. Keep both scopes of the final sequence marker.
      if (separate && !alternative && terminal && first.time.span.start === first.begin &&
          a >= first.end && b > end) return false;
      // Let the pending alternative consume a neutral terminal once.
      // A shared dependent instead selects the whole coordinated head.
      if (alternative && terminal && a === 0 && b === end) return false;
      if (predicate) {
        if (a === 0 && (duration && b === end || independent && b >= end && b < limit)) return false;
        if (!independent && (a >= first.end && a < stop && b > stop || a === stop && b > predicate.span.end)) return false;
      }
      // An elided Site with a local calendar selects the measured
      // head. It cannot provide that head to another pending Site.
      if (separate && !independent && a >= first.end && a < end &&
          positions.some(p => a < p.end && p.end < b && p.end < end)) return false;
      // A single Time, unlike a full Day and Time argument, can
      // still form a constituent with the nominal below its governor.
      // A direct Site may already carry its own Time before the
      // measured Method selects it. Only a transfer fixes the split.
      if (prepared && first.day && a > start && a < first.begin && b > first.begin ||
          a < start && a !== transferEnd && b > start && b < first.begin ||
          a > first.begin && a < first.on && b > first.on ||
          a < first.begin && b > first.begin && b < first.on) return false;
      // A later governed position has the same whole Time obligation.
      // A new measured Action still has its own Site attachment.
      if (neutral && b > first.end) for (let i = 1; i < positions.length; i++) {
        const p = positions[i], at = p.time.span.start;
        if (a > at && a < p.on && b > p.on || a < at && b > at && b < p.on ||
            !p.local && p.site && a > p.site.span.start && a < p.begin && b > p.begin) return false;
      }
      if (a < start && b > start && !separate && b < end) return false;
      if (b <= first.end) return !(a < start && b > first.begin && b < first.end);
      if (a === transferEnd || separate && a > 0 && a < first.end) return false;
      return a > start || b >= end || openDay && a === 0 && b === last.on ||
        positions.some(p => p.end === b);
    },
    joins(left: HpsgSign, right: HpsgSign) {
      const a = left.span.start, b = left.span.end, c = right.span.end;
      const { head, valence } = left.synsem;
      if (neutral && (neutral.has(left) || neutral.has(right))) return false;
      const current = head.dose?.actionBinding;
      // An Event anchor can also attach above a selected anatomical
      // Destination of the transfer. Retain this competing projection
      // without allowing a free Site to supply the next recipient.
      if (a === 0 && b === transferEnd && current === binding && valence.site &&
          (!first.when || valence.site.actionOwner !== current.frame)) return false;
      // A shared calendar closes on the selected Method, with a
      // terminal marker still inside the same right constituent.
      if (!separate && (a === start && b === first.begin && c > first.end ||
          terminal && a === 0 && b === end && c > end)) return false;
      if (a !== 0 || b !== first.end || c <= first.end) return true;
      const action = prepared ? current?.administration : current?.frame;
      return !!right.synsem.cont.utterance?.pending && current?.argument === binding.argument &&
        !!action && valence.site?.actionOwner === action;
    },
    owns(members: readonly { synsem: HpsgSynsem }[], course?: HpsgSynsem["cont"]["utterance"]) {
      if (following && !members.some(({ synsem }) => synsem.valence.instructionActions?.some(action =>
          action.predicate.semanticClass === "withhold-administration" && action.span.start === tokens[following!].sourceStart))) return false;
      // Every overt OR must join the actual occurrences in one
      // choice. A shared cadence cannot witness two selected branches.
      if (alternative) {
        const rows = course?.members, group = rows?.[0]?.choice?.groupId;
        if (!rows || !group || rows.length !== positions.length ||
            rows.some(row => row.choice?.groupId !== group || row.choice.nested) ||
            new Set(rows.map(row => row.choice!.branchId)).size !== alternatives + 1) return false;
        for (let i = 1; i < rows.length; i++) {
          const link = course?.links[i - 1];
          if (!link || link.implicit || link.condition || link.phaseBoundary || link.from !== i - 1 || link.to !== i ||
              link.kind !== (positions[i].alternative ? "alternative" : "coordination") ||
              positions[i].alternative !== (rows[i - 1].choice!.branchId !== rows[i].choice!.branchId)) return false;
        }
      }
      return positions.every((p, i) => members.some(({ synsem: s }, index) => {
        if (alternative && i !== index) return false;
        const schedule = s.head.schedule;
        if (predicate) {
          const prn = s.valence.prn;
          if (!independent || i === positions.length - 1) {
            if (!prn?.enabled || prn.sourceRange?.start !== tokens[stop].sourceStart ||
                prn.sourceRange.end !== tokens[predicate.span.end - 1].sourceEnd) return false;
          } else if (prn) return false;
        }
        if (duration && (predicate || !prepared) && (!schedule ||
            schedule.duration !== duration.synsem.head.schedule!.duration ||
            schedule.durationUnit !== duration.synsem.head.schedule!.durationUnit ||
            !schedule.sourceRanges?.some(r => r.start === tokens[end].sourceStart &&
              r.end === tokens[stop - 1].sourceEnd))) return false;
        const current = s.head.dose?.actionBinding;
        if (p.local) {
          const link = course?.links[i - 1];
          if (!current || !link || link.kind !== "alternative" || link.implicit ||
              selectedActionOrigin(current.frame) !== selectedActionOrigin(p.local) ||
              !independentApplicationChoice(members[0].synsem, s, link.sourceRange)) return false;
        } else {
          const action = prepared ? current?.administration : current?.frame;
          if (!action || current?.argument !== binding.argument || selectedActionOrigin(action) !== owner) return false;
        }
        if (!schedule || p.day && !schedule.dayOfWeek?.some(day => day === p.day) ||
            p.when && !schedule.when?.some(value => value === p.when) ||
            p.clock && !schedule.timeOfDay?.some(value => value === p.clock) ||
            !schedule.sourceRanges?.some(r => r.end === tokens[p.on - 1].sourceEnd &&
              (!p.neutral || r.start === tokens[p.time.span.start].sourceStart)) ||
            p.neutral && !schedule.sourceRanges.some(r => r.start === tokens[p.neutral!.span.end].sourceStart &&
              r.end === tokens[p.dayEnd! - 1].sourceEnd)) return false;
        // A repeated Time can select the preceding Site within a
        // branch, including one introduced after the first alternative.
        const actual = s.valence.site;
        let expected = p.nominal;
        for (let j = i - 1; !expected && j >= 0; j--) expected = positions[j].nominal;
        return actual?.range?.start === expected?.range?.start && actual?.range?.end === expected?.range?.end &&
          !!s.head.method && selectedActionOwnsMethod(p.local ?? owner, s.head.method);
      }));
    }
  };
}

/** Only lexical data is shared. Immediate and predicate support depend
 * on the boundary, independent of the selected Repeat reading. */
function elapsedSupport(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const openings: boolean[] = [];
  const limits: (ReturnType<typeof guardedOccurrence> | null)[] = [];
  const maxima: Map<number, Map<number, HpsgSign>>[] = [];
  return {
    opens(head: number) {
      if (openings[head] !== undefined) return openings[head];
      const cut = head - 1;
      return openings[head] = !!starts[cut]?.some(({ sign: edge }) => edge?.type === "connector-sign" &&
        edge.span.end === head && edge.synsem.cont.instructionRelationMarkers?.length === 1 &&
        edge.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then) &&
        !!starts[cut - 1]?.some(({ sign: now }) =>
          now?.span.end === cut && now.synsem.head.schedule?.when?.[0] === EventTiming.Immediate);
    },
    guarded(at: number) {
      if (limits[at] === undefined) limits[at] = guardedOccurrence(context, starts, at) ?? null;
      return limits[at];
    },
    maximum(start: number, end: number, value: number) {
      let row = maxima[start];
      if (!row) {
        maxima[start] = row = new Map();
        for (const { sign } of starts[start] ?? []) {
          const n = sign?.synsem.head.schedule?.countMax;
          if (!sign || sign.type !== "schedule-sign" || !n) continue;
          let counts = row.get(sign.span.end);
          if (!counts) row.set(sign.span.end, counts = new Map());
          if (!counts.has(n)) counts.set(n, sign);
        }
      }
      return row.get(end)?.get(value);
    }
  };
}

/** When a complete elapsed Action closes before its predicate, the
 * following occurrence ceiling is a separate Schedule daughter. Every
 * competing predicate must leave that same ceiling outside its scope. */
function guardedOccurrence(context: HpsgClauseContext, starts: LexicalBoundaries, interval: number) {
  let end = 0;
  for (const { sign } of starts[interval] ?? []) {
    const guard = sign?.synsem.valence.instructionCondition;
    if (!sign || !guard?.predicate || guard.alternative || sign.warnings?.length ||
        guard.sourceStart !== context.tokens[interval].sourceStart ||
        guard.sourceEnd !== context.tokens[sign.span.end - 1].sourceEnd ||
        end && sign.span.end !== end) return;
    end = sign.span.end;
  }
  if (!end) return;
  const link = sole(starts[end], implicitCoordinationDelimiter);
  const at = link?.span.end ?? end;
  const source = sole(starts[at], sign => sign.type === "schedule-sign" &&
    !!sign.synsem.head.schedule?.countMax && !sign.warnings?.length);
  if (!source) return;
  const stop = source.span.end;
  if (stop !== context.limit) {
    const final = soleSequenceLink(starts[stop]);
    if (!final || !terminalDelimiter(final) || final.span.end !== context.limit) return;
  }
  const constraints = source.synsem.valence.temporal?.constraints;
  const bound = constraints?.length === 1 && constraints[0];
  if (!bound || bound.occurrenceScope !== "medication" ||
      bound.value.countMax !== source.synsem.head.schedule!.countMax ||
      bound.sourceRange.start !== context.tokens[at].sourceStart ||
      bound.sourceRange.end !== context.tokens[stop - 1].sourceEnd) return;
  return { source, span: bound.sourceRange, guard: {
    boundary: end, start: context.tokens[interval].sourceStart, end: context.tokens[end - 1].sourceEnd
  } };
}

/** A signed elapsed Action can select an occurrence maximum. Its
 * Amount, elapsed point and maximum have separate source extents.
 * A comparative Quantity cannot supply this Action's Time argument. */
function elapsedOccurrence(context: HpsgClauseContext, support: ReturnType<typeof elapsedSupport>, sign: HpsgSign) {
  const frames = sign.synsem.valence.instructionActions;
  if (frames?.length !== 1) return;
  const action = selectedActionOrigin(frames[0]);
  if (action.predicate.semanticClass !== "repeat" || action.modality || action.polarity ||
      action.force !== AdviceForce.Sequence || action.span.start !== sign.tokens[0].sourceStart ||
      action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  const duration = action.args.find(arg => arg.role === AdviceArgumentRole.Duration);
  if (!duration?.span) return;
  const elapsed = tokenSpanForSource(context, duration.span);
  if (!elapsed) return;
  const time = action.args.find(arg => dependentRepeatLimit(arg, duration));
  const head = sign.span.start, cut = head - 1;
  if (!support.opens(head)) return;
  const point = { action, head, interval: elapsed.end, cut };
  if (!time) {
    if (elapsed.end !== sign.span.end || !isElapsedRepeatReference(duration) ||
        !(action.args.length === 1 || isDirectElapsedRepeat(action))) return;
    const limit = support.guarded(elapsed.end);
    if (limit) return { ...point, ...limit };
    return;
  }
  if (!time.span || !time.quantity?.value || time.span.end !== action.span.end ||
      duration.span.end > time.span.start) return;
  const extent = tokenSpanForSource(context, time.span);
  if (!extent) return;
  const source = support.maximum(extent.start, extent.end, time.quantity.value);
  if (source) return { ...point, span: time.span, source, guard: undefined };
}

/** A withholding Action can enclose a selected calendar and govern
 * the Duration of the following bound. The quantity inside its
 * Object cannot independently license a positive course. */
function heldCourseBound(context: HpsgClauseContext, starts: LexicalBoundaries, bound: HpsgSign) {
  const opening = sole(starts[0], s => s.type === "instruction-sign" &&
    s.synsem.valence.instructionWithholding?.length === 1 && s.selectedScheduleDaughters?.length === 1);
  if (!opening || opening.warnings?.length || opening.synsem.valence.instructionActions?.length !== 1) return;
  const slot = opening.selectedScheduleDaughters![0].span, held = opening.synsem.valence.instructionWithholding![0];
  const owner = selectedActionOrigin(held.frame), stop = opening.span.end, end = bound.span.end;
  if (!held.target.dose || held.adviceOnly || held.requiresNegation || held.calendarAdviceOnly ||
      !slot.start || slot.end !== bound.span.start || slot.end >= stop ||
      owner.span.end !== context.tokens[stop - 1].sourceEnd ||
      !owner.args.some(a => a.role === AdviceArgumentRole.Duration && a.span?.end === owner.span.end &&
        a.span.start >= context.tokens[slot.end].sourceStart)) return;
  const time = owner.args.find(a => a.role === AdviceArgumentRole.Time && a.relation === AdviceRelation.On);
  const span = time?.span && tokenSpanForSource(context, time.span);
  if (!span || span.end !== slot.end) return;
  const day = sole(starts[span.start], s => s.type === "schedule-sign" && s.span.end === span.end &&
    s.synsem.head.schedule?.dayOfWeek?.length === 1)?.synsem.head.schedule?.dayOfWeek?.[0];
  if (!day || stop > end || end < context.limit && !sole(starts[end], s =>
    s.span.end === context.limit && terminalDelimiter(s))) return;
  // A following Pause and Repeat are linked Actions, not additional
  // evidence for an active course. Keep each marker with its predecessor.
  const first = end > stop && bound.synsem.head.schedule?.repeatCycle && alignedSequenceLink(starts, stop);
  const pause = first && sole(starts[first.span.end], sign => !!sign.synsem.cont.clinicalAdjunct?.treatmentPause &&
    sign.synsem.valence.instructionActions?.length === 1 && !sign.warnings?.length);
  const next = pause && alignedSequenceLink(starts, pause.span.end);
  const repeat = next && sole(starts[next.span.end], sign => sign.span.end === end &&
    sign.synsem.valence.instructionActions?.length === 1 &&
    sign.synsem.valence.instructionActions[0].predicate.semanticClass === "repeat" && !sign.warnings?.length);
  const cycle = first && pause && next && repeat ? { pause, repeat, a: first.span.end, b: next.span.end } : undefined;
  if (end > stop && !cycle) return;
  const local = (a: number, b: number) => a >= slot.start && b <= slot.end;
  const admits = (a: number, b: number) => {
    if (local(a, b)) return true;
    if (!a) return b === stop || b === context.limit || !!cycle && (b === cycle.a || b === cycle.b);
    return !!cycle && (a === cycle.a && b === cycle.b || a === cycle.b && b === context.limit);
  };
  return {
    admits, admitsStaged: admits, unrestricted: local,
    admitsDaughters(left: HpsgSign) {
      return !cycle || left.span.end < cycle.a || !left.selectedScheduleDaughters?.length;
    },
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (u && (u.pending || u.members.length !== 1 || u.members[0].choice || u.members[0].allowance)) return false;
      const s = u?.members[0]?.synsem ?? root.synsem;
      const target = s.cont.clinicalAdjunct?.conditionTarget;
      if (s.head.dose || s.head.schedule || !target?.durationBounded ||
          !target.excludedWeekdays?.some(d => d === day) ||
          !s.valence.instructionWithholding?.some(h => selectedActionOrigin(h.frame) === owner)) return false;
      if (cycle) {
        const actions = s.valence.instructionActions, edges = s.cont.instructionRelations;
        if (actions?.length !== 3 || selectedActionOrigin(actions[0]) !== owner ||
            selectedActionOrigin(actions[1]) !== selectedActionOrigin(cycle.pause.synsem.valence.instructionActions![0]) ||
            selectedActionOrigin(actions[2]) !== selectedActionOrigin(cycle.repeat.synsem.valence.instructionActions![0]) ||
            !equalStructuredValues(s.cont.clinicalAdjunct?.treatmentPause, cycle.pause.synsem.cont.clinicalAdjunct!.treatmentPause)) return false;
        for (let i = 1; i < actions.length; i++) if (!edges?.some(r => r.kind === AdviceRelation.Then &&
            r.from.action === actions[i - 1] && r.to.action === actions[i])) return false;
      }
      const n = bound.synsem.head.schedule?.count;
      return !n || !!s.valence.instructionActions?.some(action => selectedActionOrigin(action) === owner &&
        action.args.some(a => a.role === AdviceArgumentRole.Time && a.quantity?.value === n &&
          a.span?.start === context.tokens[slot.end].sourceStart));
    }
  };
}

/** A signed course may own a Count or a Cycle comprising several
 * subordinate quantities. Project the full lexical constituent before
 * joining any of its interior projections to another member. A root
 * without the same bound cannot discharge the incidence requirement. */
function boundScheduleDomain(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const bound: HpsgSign[] = [];
  const support = elapsedSupport(context, starts);
  let occurrence: ReturnType<typeof elapsedOccurrence>;
  let measured = false;
  for (const row of starts) for (const { sign } of row ?? []) {
    if (!sign) continue;
    const { head, valence } = sign.synsem, s = head.schedule;
    if (head.dose?.unit && !head.dose.unresolvedAmount) measured = true;
    if (!measured || sign.warnings?.length || valence.instructionCondition) continue;
    const selected = elapsedOccurrence(context, support, sign);
    if (selected) {
      if (occurrence && occurrence.action !== selected.action) return;
      occurrence = selected;
    }
    const pause = sign.synsem.cont.clinicalAdjunct?.treatmentPause;
    const previous = bound[bound.length - 1];
    if (pause && previous?.synsem.head.schedule) {
      if (!starts[previous.span.end]?.some(({ sign: mark }) => mark?.type === "connector-sign" &&
          mark.span.end === sign.span.start && mark.synsem.cont.instructionRelationMarkers?.length === 1 &&
          !mark.synsem.cont.instructionRelationMarkers[0].implicit &&
          mark.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then)) continue;
    } else if (!s?.duration || !s.durationUnit || !s.sourceRanges?.length ||
        !(s.count && s.durationComparator || s.repeatCycle)) continue;
    if (bound.length && bound[bound.length - 1].span.end > sign.span.start) return;
    bound.push(sign);
  }
  const dependent = !bound.length ? occurrence : undefined;
  if (dependent) bound.push(dependent.source);
  if (!bound.length) return;
  if (bound.length === 1 && !dependent) {
    const held = heldCourseBound(context, starts, bound[0]);
    if (held) return held;
  }
  const bounds: (HpsgSign | undefined)[] = [];
  for (const sign of bound)
    for (let i = sign.span.start + 1; i < sign.span.end; i++) bounds[i] = sign;
  // A selected pause preceding an explicit measured successor cannot
  // acquire a partial reading of that successor. Preserve the connector
  // at either edge and verify both the owner and pause below.
  const pause = bound[bound.length - 1];
  const marker = pause.synsem.cont.clinicalAdjunct?.treatmentPause && alignedSequenceLink(starts, pause.span.end);
  const successor = marker && !marker.synsem.cont.instructionRelationMarkers?.[0]?.implicit &&
    selectedMeasuredAction(starts, marker);
  function admits(start: number, end: number) {
    if (dependent) {
      const { head, interval, cut } = dependent;
      if (dependent.guard) {
        const predicate = dependent.guard.boundary;
        // A postfix predicate closes on its elapsed Action. The initial
        // administration is not a target. A separate marked limit attaches
        // to that complete scope, never to the predicate itself.
        if (start < head && end > head && end < predicate) return false;
        if (start === interval && end > predicate) return false;
        if (start > 0 && end > dependent.source.span.end) return false;
        if (predicate < dependent.source.span.start && start > 0 && start < predicate && end > predicate)
          return false;
      }
      // The connector may travel with the Immediate or with the
      // selected Action. Only their interiors are unavailable outside.
      if (end > head && start > 0 && start < cut) return false;
      if (start > head && start < interval && end > interval) return false;
      if (start >= interval && start < dependent.source.span.end && end > dependent.source.span.end) return false;
    }
    if (marker && successor && start < marker.span.end && end > marker.span.end &&
        !(end === context.limit && (start === 0 || start === marker.span.start))) return false;
    const a = bounds[start], b = bounds[end];
    return (!a || end <= a.span.end) && (!b || start >= b.span.start);
  }
  // Requested daughters need every subspan of the hull, including
  // the gap to their owner. A complete bound admits both of its
  // endpoints, even when a partial bound cannot cross either one.
  let cuts: Int32Array | undefined;
  function unrestricted(a: number, b: number) {
    if (!cuts) {
      cuts = new Int32Array(context.limit + 1);
      for (const { span } of bound) if (span.end - span.start > 1) {
        cuts[span.start] = span.start;
        cuts[span.end] = span.end;
      }
      if (marker && successor) cuts[marker.span.end] = marker.span.end;
      if (dependent) {
        const { head, interval, source, guard } = dependent;
        cuts[head] = head;
        cuts[interval] = interval;
        cuts[source.span.start] = source.span.start;
        cuts[source.span.end] = source.span.end;
        if (guard) cuts[guard.boundary] = guard.boundary;
      }
      for (let i = 1; i < cuts.length; i++) if (!cuts[i]) cuts[i] = cuts[i - 1];
    }
    return cuts[b - 1] <= a && admits(a, b);
  }
  return {
    admits, unrestricted, admitsStaged: dependent && admits,
    admitsDaughters: dependent && ((a: HpsgSign, b: HpsgSign) => {
      const sign = dependent.source;
      return !(a.span.start === sign.span.start && a.span.end === sign.span.end && a.synsem.head.dose ||
        b.span.start === sign.span.start && b.span.end === sign.span.end && b.synsem.head.dose);
    }),
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (successor && !u?.members.some(m => m.synsem.valence.instructionActions?.some(a =>
          selectedActionOrigin(a) === successor) && !!m.synsem.head.dose)) return false;
      return bound.every(sign => {
        const original = sign.synsem.head.schedule!;
        function retains(scope: HpsgSynsem) {
          if (dependent?.guard) {
            const { guard, action, span } = dependent;
            const schedule = scope.head.schedule;
            return schedule?.countMax === original.countMax &&
              schedule?.sourceRanges?.some(range => range.start === span.start && range.end === span.end) &&
              scope.cont.scopedAdministrations?.some(({ condition }) =>
                condition.sourceStart === guard.start && condition.sourceEnd === guard.end &&
                condition.targetStart === action.span.start && condition.targetEnd === action.span.end &&
                condition.frames.some(frame => selectedActionOrigin(frame) === action));
          }
          if (dependent) return !!scope.valence.instructionActions?.some(frame =>
            selectedActionOrigin(frame) === dependent.action && frame.args.some(arg =>
              arg.role === AdviceArgumentRole.Time && arg.span?.start === dependent.span.start &&
              arg.span.end === dependent.span.end));
          const pause = sign.synsem.cont.clinicalAdjunct?.treatmentPause;
          if (pause) return equalStructuredValues(scope.cont.clinicalAdjunct?.treatmentPause, pause);
          const s = scope.head.schedule;
          return !!s && s.duration === original.duration && s.durationUnit === original.durationUnit &&
            s.count === original.count && s.durationComparator === original.durationComparator &&
            s.repeatCount === original.repeatCount && equalStructuredValues(s.repeatCycle, original.repeatCycle) &&
            original.sourceRanges!.every(span => s.sourceRanges?.some(r => r.start === span.start && r.end === span.end));
        }
        return retains(root.synsem) || root.synsem.cont.utterance?.members.some(m => retains(m.synsem));
      });
    }
  };
}

/** A scheduled dose can own an entire preparation. A transfer
 * selects its own Destination before the coordinated procedures
 * select their Sites and materials. Keep the two constituents
 * independent until each has discharged its ordered arguments. */
function measuredProcedureRecipients(context: HpsgClauseContext, starts: LexicalBoundaries, origin: AdviceFrame) {
  if (!origin.args.some(a => a.role === AdviceArgumentRole.Time && a.span?.end === origin.span.end)) return;
  const opening = tokenSpanForSource(context, origin.span);
  if (!opening || opening.end >= context.limit) return;
  let at = opening.end;
  const steps: { marker: HpsgSign; owner: AdviceFrame; end: number; activity?: number }[] = [];
  while (at < context.limit) {
    let marker: HpsgSign | undefined;
    for (const { sign } of starts[at] ?? []) {
      if (sign?.type !== "connector-sign") continue;
      if (marker || sign.synsem.cont.coordinationMarker?.coordination !== "conjunction" &&
          sign.synsem.cont.instructionRelationMarkers?.[0]?.kind !== AdviceRelation.Then) return;
      marker = sign;
    }
    if (!marker) return;
    if (marker.span.end === context.limit && terminalDelimiter(marker)) break;
    let owner: AdviceFrame | undefined;
    for (const { sign } of starts[marker.span.end] ?? []) {
      const frames = sign?.synsem.valence.instructionActions;
      if (!frames?.length) continue;
      const action = selectedActionOrigin(frames[0]);
      if (frames.length !== 1 || owner && owner !== action || action.force !== AdviceForce.Sequence ||
          action.polarity || action.modality || action.args.some(a =>
            a.role === AdviceArgumentRole.Time || a.role === AdviceArgumentRole.Amount)) return;
      owner = action;
    }
    const extent = owner && tokenSpanForSource(context, owner.span);
    if (!owner || !extent || extent.start !== marker.span.end || extent.end <= extent.start) return;
    const event = localActivity(starts, extent.end);
    if (event && event.event.representation !== "instruction" || !event && !owner.args.length) return;
    at = event?.phrase.span.end ?? extent.end;
    steps.push({ marker, owner, end: at, activity: event?.head.span.start });
  }
  // Bare Site conjuncts can instead open separate administrations.
  // A governed Object or Substance closes the procedural reading.
  if (!steps.length || steps[0].owner.predicate.semanticClass !== "prepare" ||
      steps[0].activity === undefined) return;
  let transferred = false, recipient = -1;
  for (let i = 1; i < steps.length; i++) {
    const { marker, owner } = steps[i];
    const coordinated = marker.synsem.cont.coordinationMarker;
    if (owner.predicate.semanticClass === "transfer" && owner.args.some(a =>
        a.role === AdviceArgumentRole.Destination && a.coding?.code) && recipient < 0) transferred = true;
    else if (transferred && owner.predicate.semanticClass === "cleanse") {
      if (recipient < 0) {
        if (!owner.args.some(a => a.role === AdviceArgumentRole.Site)) return;
        recipient = i;
      } else if (coordinated?.coordination !== "conjunction" || coordinated.implicit ||
          !owner.args.some(a => a.role === AdviceArgumentRole.Object || a.role === AdviceArgumentRole.Substance)) return;
    } else return;
  }
  if (recipient < 0 || recipient + 1 >= steps.length) return;
  const link = steps[0].marker.span, delivery = steps[recipient].marker.span;
  // A sequence marker opens the next member. The implicit
  // coordination marker can close the preceding conjunct.
  const joint = !!steps[recipient].marker.synsem.cont.coordinationMarker;
  const body = joint ? link.end : link.start;
  const target = joint ? delivery.end : delivery.start;
  const until = new Int32Array(context.limit);
  let first = 0;
  for (const { marker } of steps) {
    const { start, end } = marker.span;
    const stop = marker.synsem.cont.coordinationMarker ? end : start;
    for (let i = first; i < start; i++) until[i] = stop;
    first = start;
  }
  for (let i = first; i < context.limit; i++) until[i] = context.limit;
  return {
    admits(left: number, right: number) {
      if (right <= until[left]) return true;
      if (left === target) return right === context.limit || right === at;
      if (left === link.end && right === delivery.start) return true;
      if (left === body) return right === target || right === context.limit;
      return left === 0 && right === context.limit;
    },
    owns(s: HpsgSynsem) {
      const actions = s.valence.instructionActions;
      if (actions?.length !== steps.length + 1 || !s.cont.eventSelections?.some(e =>
          e.representation === "instruction" && e.owner && selectedActionOrigin(e.owner) === steps[0].owner &&
          e.start === steps[0].activity && e.end === steps[0].end)) return false;
      for (let i = 0; i < steps.length; i++) {
        const actual = actions[i + 1], step = steps[i];
        if (selectedActionOrigin(actual) !== step.owner ||
            actual.span.end !== context.tokens[step.end - 1].sourceEnd) return false;
      }
      return true;
    }
  };
}

function measuredHeadDomains(context: HpsgClauseContext, starts: LexicalBoundaries) {
  if (!prepareInstructionCandidates(context).actions.some(action => action.dose?.actionBinding)) return;
  let head: HpsgSign | undefined, amount: HpsgSign | undefined, quantity: HpsgSign | undefined;
  let counted: HpsgSign | undefined;
  const measures: HpsgSign[] = [];
  let required = 0;
  for (const row of starts) for (const { sign } of row ?? []) {
    if (sign?.type !== "dose-sign") continue;
    const dose = sign.synsem.head.dose, binding = dose?.actionBinding;
    // The same bare number can project a numeric dose and a counted
    // recurrence. Keep the measured argument when the actual Frequency
    // sign selects this number inside its own source.
    if (amount && !binding && dose?.value && !dose.unit && !dose.range && !dose.comparator &&
        sign.span.start >= amount.span.end && !sign.warnings?.length) {
      const range = sign.synsem.valence.temporal?.doseRanges;
      // An unbound number can also be the value of an Event measure.
      // Defer its attachment only for a signed measure at the same edge.
      const measure = row?.find(d => {
        const event = d.sign?.synsem.cont.eventSyntax;
        return event?.kind === "measure" && event.quantity.value === dose.value &&
          event.quantity.minutes !== undefined && event.quantity.next > sign.span.end &&
          !event.quantity.ranged && !event.quantity.bound && !event.quantity.comparator;
      })?.sign;
      if (measure && displacedTime(starts, sign.span.start, measure)) {
        if (!measures[sign.span.start]) required++;
        measures[sign.span.start] = measure;
        continue;
      }
      const cadence = !counted && row?.find(d => {
        const c = d.sign, t = c?.synsem.valence.temporal;
        return c?.type === "schedule-sign" && c.span.end > sign.span.end && t?.independentFrequency &&
          c.synsem.head.schedule?.frequency === dose.value && range?.length === 1 &&
          t.recurrenceRanges?.length === 1 && t.recurrenceRanges[0].start === range[0].start &&
          t.recurrenceRanges[0].end > range[0].end;
      })?.sign;
      if (cadence) {
        counted = cadence;
        continue;
      }
    }
    // Defer a later unbound quantity only until its actual Duration
    // can account for it. The chart retains its ordinary Dose reading.
    if (amount && !binding && !quantity && borrowedMeasure(context, sign.synsem, starts)) {
      quantity = sign;
      continue;
    }
    if (!dose?.unit || !binding || binding.preparation || binding.administration || binding.nominal ||
        binding.frame.polarity || binding.frame.modality || binding.frame.force === AdviceForce.Warning ||
        binding.frame.force === AdviceForce.Caution || binding.argument.role !== AdviceArgumentRole.Amount ||
        !binding.argument.quantity || !binding.argument.span || dose.clinicalQuantity || dose.unresolvedAmount ||
        dose.defaulted || dose.range || dose.comparator || dose.allocation || dose.occurrenceMaximum ||
        sign.tokens[0].sourceStart !== binding.argument.span.start ||
        sign.tokens[sign.tokens.length - 1].sourceEnd !== binding.argument.span.end) return;
    if (amount && amount !== sign) return;
    amount = sign;
  }
  if (!amount) return;
  const dose = amount.synsem.head.dose!, binding = dose.actionBinding!;
  const origin = selectedActionOrigin(binding.frame);
  for (let index = 0; index < amount.span.start; index++) for (const { sign } of starts[index] ?? []) {
    if (sign?.type !== "method-sign") continue;
    // A non-article Event modifier needs a nominal. With the selected
    // Amount alone at the next boundary, only the marker can link the
    // pair. Both local attachment orders stay available.
    if (sign.span.end !== amount.span.start && (starts[amount.span.start]?.length !== 1 ||
        !emptyArgumentMarker(starts[sign.span.end], amount.span.start, "amount"))) continue;
    const method = sign.synsem.head.method, owners = sign.synsem.valence.instructionActions;
    if (method?.headClass !== "administration" || method.doseReference || owners?.length !== 1 ||
        selectedActionOrigin(owners[0]) !== origin || !selectedActionOwnsMethod(owners[0], method)) return;
    if (head && head !== sign) return;
    head = sign;
  }
  if (!head) return;
  const start = head.span.start, end = amount.span.end;
  if (!start && end === context.limit) return;
  const local = (left: number, right: number) => right <= start || left >= end || left >= start && right <= end;
  // A lexical daughter beginning inside this constituent can license a
  // different outward attachment. Only complete local readings can be sealed.
  for (let i = 0; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (sign && !local(i, sign.span.end) && !(i <= start && sign.span.end >= end)) return;
  }
  function retainsAmount(scope: HpsgSynsem): boolean {
    const result = scope.head.dose, selected = result?.actionBinding;
    return !!result && !!selected && selected.argument === binding.argument &&
      selectedActionOrigin(selected.frame) === origin && result.unit === dose.unit && result.value === dose.value;
  }
  function retainsHead(scope: HpsgSynsem): boolean {
    const method = scope.head.method;
    return !!method && retainsAmount(scope) &&
      !!scope.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === origin &&
        selectedActionOwnsMethod(frame, method) && frame.args.indexOf(binding.argument) >= 0);
  }
  if (!start && head.synsem.head.method?.applicationVerb) {
    const timed = measuredApplicationPositions(context, starts, head, amount, origin);
    if (counted || measures.length) return;
    if (quantity && (!timed?.duration || !durationQuantity(quantity, starts, timed.duration))) return;
    if (timed) return {
      admits(left: number, right: number) {
        return (local(left, right) || !left && right >= end) && timed.admits(left, right);
      },
      admitsDaughters: timed.joins,
      unrestricted(left: number) { return left >= timed.end; },
      owns(root: HpsgSign) {
        const course = root.synsem.cont.utterance;
        return !!course && !course.pending && !course.mealPattern &&
          course.members.every(member => retainsHead(member.synsem)) && timed.owns(course.members, course);
      }
    };
  }
  // A measure or Immediate nominal adjacent to a directional Event
  // selects its displacement. A new position needs a separate marker.
  const modifiers: number[] = [], from: number[] = [], links: HpsgSign[] = [];
  const until: number[] = [], positions: HpsgSign[] = [], gaps: number[] = [];
  function namedPosition(at: number) {
    if (starts[at]?.some(d => d.sign && d.sign.synsem.cont.eventSyntax?.kind !== "head" &&
        d.sign.synsem.cont.eventSyntax?.kind !== "phrase")) return;
    return starts[at]?.find(({ sign }) => {
      const event = sign?.synsem.cont.eventSyntax;
      if (event?.kind !== "phrase" || event.selection.representation !== "schedule" ||
          event.selection.daughters.length !== 1 || event.selection.owner) return false;
      const d = event.selection.daughters[0];
      return d.nominal.event && d.nominal.start > at && !d.bare && !d.quantity && !d.unresolved &&
        !d.recurring && !d.cadence && !d.nominalRelation;
    })?.sign;
  }
  function encloseArgument(left: number, right: number) {
    for (let k = left + 1; k < right; k++) {
      from[k] = left;
      until[k] = right;
    }
  }
  function enclose(left: number, phrase: HpsgSign) {
    encloseArgument(left, phrase.span.end);
    const event = phrase.synsem.cont.eventSyntax;
    if (event?.kind === "phrase") {
      positions[event.selection.daughters[0].nominal.start] = phrase;
      required++;
    }
  }
  for (let i = end; i < context.limit; i++) {
    const time = displacedTime(starts, i, measures[i]);
    if (!time) continue;
    const { modifier, phrase } = time;
    modifiers[i] = modifier.span.end;
    for (const { sign } of starts[phrase.span.end] ?? []) {
      if (sign && terminalDelimiter(sign)) links.push(sign);
    }
    for (let k = i + 1; k < phrase.span.end; k++) from[k] = i;
  }
  // An overt governor in the next position closes the preceding
  // complement. A bare nominal may still share its left governor.
  for (let i = end; i < context.limit; i++) {
    const phrase = namedPosition(modifiers[i] ?? i);
    if (!phrase) continue;
    const marker = starts[phrase.span.end]?.find(d =>
      d.sign?.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
    if (marker && namedPosition(modifiers[marker.span.end] ?? marker.span.end)) enclose(i, phrase);
    else if (!marker && (modifiers[i] || modifiers[phrase.span.end]) &&
        namedPosition(modifiers[phrase.span.end] ?? phrase.span.end)) {
      enclose(i, phrase);
      gaps.push(phrase.span.end);
    }
    i = phrase.span.end - 1;
  }
  // A number wholly selected by the trailing Course can compete
  // locally. Its signed Duration must survive on the selected dose.
  if (counted && !modifiers.length) return;
  let duration: HpsgSign | undefined;
  if (quantity && modifiers.length) {
    for (let i = end; i < quantity.span.start; i++) for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "schedule-sign" || sign.span.end !== context.limit ||
          sign.synsem.head.schedule?.duration === undefined || !durationQuantity(quantity, starts, sign)) continue;
      duration = sign;
    }
  }
  let retainedInstruction: HpsgSign | undefined;
  // A counted Repeat discharges its own Time argument against a
  // selected count. Its cadence closes on the same measured Dose.
  // The inherited Method, exact Amount and phase link are checked below.
  function countedRepeat(member: HpsgUtteranceMember): boolean {
    const s = member.synsem, actions = s.valence.instructionActions, temporal = s.valence.temporal;
    const schedule = s.head.schedule, action = actions?.[0], argument = action?.args[0];
    if (!actions || !action || action.predicate.semanticClass !== "repeat" || action.force !== AdviceForce.Sequence ||
        action.modality || action.polarity || action.args.length !== 1 || action.span.start !== member.sourceRange.start ||
        argument?.role !== AdviceArgumentRole.Time || !argument.span || action.span.end !== argument.span.end ||
        s.valence.site || s.valence.prn || s.valence.instructionCondition || s.cont.condition || s.cont.guard ||
        !schedule?.count || !schedule.period || !temporal?.independentCadence ||
        temporal.constraints?.length !== 1 || temporal.recurrenceRanges?.length !== 1) return false;
    const bound = temporal.constraints[0], range = temporal.recurrenceRanges[0];
    if (bound.owner !== action || bound.selectedScope !== "administration" || bound.value.count !== schedule.count ||
        bound.sourceRange.start !== argument.span.start || bound.sourceRange.end !== argument.span.end ||
        range.start < action.span.end) return false;
    return actions.length === 1 ? range.end === member.sourceRange.end : selectedRecipientFollower(member, range.end);
  }
  // A Time may inherit the very same measured head without repeating
  // the Action. The first member must own both daughters. Prove every
  // subsequent transfer from the selected link and local schedule.
  function sharedTimedHead(course: HpsgUtterance): boolean {
    const members = course.members, first = members[0];
    if (start || members.length < 2 || course.links.length !== members.length - 1 ||
        !retainsHead(first.synsem) || first.sourceRange.start !== context.tokens[start].sourceStart ||
        first.sourceRange.end < context.tokens[end - 1].sourceEnd) return false;
    // A later Event can extend the final position while leaving its
    // inherited head intact. Require that exact selected Event.
    const warnedRepeat = !modifiers.length && course.adjuncts?.length === 1 && selectedSiteRepeat(course, true);
    for (const adjunct of course.adjuncts ?? []) {
      if (warnedRepeat) continue;
      const events = adjunct.synsem.cont.eventSelections, target = members[adjunct.to];
      if (!modifiers.length || !target || adjunct.boundaryPending || adjunct.alternativeGroup ||
          adjunct.synsem.head.method || adjunct.synsem.valence.instructionActions?.length ||
          events?.length !== 1 || events[0].representation !== "schedule" || events[0].owner ||
          (target.synsem.cont.eventSelections?.indexOf(events[0]) ?? -1) < 0) return false;
    }
    for (let i = 0; i < members.length; i++) {
      const member = members[i], s = member.synsem, range = member.sourceRange;
      // A count on this administration applies to the whole set.
      // Every selected position must retain the same allowance.
      if ((first.allowance || member.allowance) && (!modifiers.length || !first.allowance?.sameAdministration ||
          first.allowance.count === undefined && first.allowance.countMax === undefined ||
          first.allowance.groupId !== first.administrationGroup || !equalStructuredValues(first.allowance, member.allowance)))
        return false;
      if (member.choice || member.authored === false || member.daughters ||
          s.head.method !== head!.synsem.head.method ||
          !s.head.schedule?.sourceRanges?.some(span => range.start <= span.start && span.end <= range.end)) return false;
      if (!i) {
        if (s.head.dose !== dose && !modifiers.length) return false;
        continue;
      }
      const link = course.links[i - 1], previous = members[i - 1];
      // Adding local Time arguments can specialize the same Action on
      // both coordinated positions. They must keep the selected Amount.
      const projected = modifiers.length && link.kind === "coordination" &&
        (s.valence.instructionActions?.length ? retainsHead(s) : retainsAmount(s));
      if (!projected && (s.head.dose !== dose || s.valence.instructionActions?.length && !warnedRepeat &&
          !selectedSiteRepeat(course, false, retainedInstruction) &&
          !(link.kind === "sequence" && !link.implicit && countedRepeat(member))) ||
          link.from !== i - 1 || link.to !== i ||
          link.condition || link.recipientDomain || link.cadenceDonor !== undefined ||
          link.replacedPosition || link.prnAmountEllipsis || link.implicit && !(modifiers.length &&
            link.kind === "coordination" && previous.synsem.head.schedule?.offset !== s.head.schedule?.offset) ||
          link.sourceRange.start < previous.sourceRange.end || link.sourceRange.end > range.start) return false;
      if (link.kind === "coordination") {
        if (!member.administrationGroup || member.administrationGroup !== previous.administrationGroup ||
            member.phase !== previous.phase) return false;
      } else if (link.kind !== "sequence" || !link.phaseBoundary || member.phase !== previous.phase + 1) return false;
    }
    return true;
  }
  // A timing coordination can project the same measured head onto
  // multiple recipients. Every projection, including the daughters
  // of a grouped time, must still carry the original head and argument.
  function projectsHead(member: HpsgUtteranceMember): boolean {
    const s = member.synsem;
    if (member.choice || member.allowance || member.administrationGroup || member.authored === false ||
        member.sourceRange.start > context.tokens[start].sourceStart ||
        member.sourceRange.end < context.tokens[end - 1].sourceEnd ||
        s.valence.instructionActions?.[0] !== binding.frame ||
        s.head.dose?.actionBinding !== binding || !s.head.method ||
        !selectedActionOwnsMethod(binding.frame, s.head.method) || !retainsHead(s)) return false;
    for (const daughter of member.daughters ?? []) if (!projectsHead(daughter)) return false;
    return true;
  }
  // A terminal source instruction has two lexical views, with and
  // without the separator. The same complete row must account for both
  // views. A typed Action, a measure or an open daughter keeps the
  // ordinary competition, as does a different interpretation inside it.
  function terminalSourceInstruction(at: number) {
    const tail = sourceInstructionAt(context, starts, at);
    if (!tail) return;
    const end = tail.span.end;
    if (end < context.limit && !(starts[end]?.length === 1 &&
        starts[end]![0].sign?.span.end === context.limit && terminalDelimiter(starts[end]![0].sign!))) return;
    return tail;
  }
  function countedInterval(at: number): boolean {
    const entries = starts[at], count = entries?.length === 1 ? entries[0].sign : undefined;
    if (count?.type !== "schedule-sign" || count.warnings?.length || !count.synsem.head.schedule?.count ||
        count.synsem.valence.temporal?.constraints?.length !== 1) return false;
    const bound = count.synsem.valence.temporal.constraints[0];
    if (bound.owner || bound.value.count !== count.synsem.head.schedule.count) return false;
    for (const { sign: interval } of starts[count.span.end] ?? []) {
      if (interval?.type === "schedule-sign" && completeCadence(interval, starts, true) &&
          (interval.span.end === context.limit || alignedSequenceLink(starts, interval.span.end))) return true;
    }
    return false;
  }
  // A measured head and its following guarded directive close their
  // arguments independently. A temporal predicate can supply that
  // boundary itself, without an intervening sequence marker.
  function timedBoundary() {
    if (start || origin.span.end >= context.tokens[context.limit - 1].sourceEnd) return;
    const span = tokenSpanForSource(context, origin.span);
    if (!span || span.start !== start || span.end >= context.limit) return;
    const incident = starts[span.end];
    // A selected calendar can finish a coordinated Time before
    // another predicate takes its own Schedule and condition.
    const action = incident?.[0]?.sign?.synsem.valence.instructionActions?.[0];
    if (action && action.span.start === context.tokens[span.end].sourceStart &&
        incident?.every(({ sign }) => sign?.synsem.valence.instructionActions?.length === 1 &&
          selectedActionOrigin(sign.synsem.valence.instructionActions[0]) === selectedActionOrigin(action))) {
      let next = end, point = end;
      while (next < span.end) {
        const time = sole(starts[next], s => !!s.synsem.head.schedule?.when?.length);
        if (!time || time.warnings?.length || time.span.end <= next || time.span.end > span.end ||
            time.selectedScheduleDaughters?.length || time.synsem.nonlocal?.scopeRequirements?.length) break;
        point = time.span.end;
        const link = coordinationEnd(starts, point);
        if (!link || link <= point) break;
        next = link;
      }
      const days = point > end && point < span.end && measuredWeekdayComplement(starts, point, span.end, { bare: true });
      if (days && days.length > 1) {
        const scope = tokenSpanForSource(context, action.span);
        if (!scope || scope.end < context.limit && !starts[scope.end]?.some(d =>
            d.sign?.type === "medication-guard-phrase" && d.sign.span.end === context.limit)) return;
        encloseArgument(end, point);
        encloseArgument(point, span.end);
        return { start: span.end, end: span.end, predicate: scope.end };
      }
    }
    if (incident?.length === 2) {
      const first = incident[0].sign, second = incident[1].sign;
      const activity = first?.type === "event-head-sign" ? selectedActivity(first, second) : selectedActivity(second, first);
      if (activity?.nominal.temporalActivity && !activity.event.owner && activity.event.timing) {
        let guard: ReturnType<typeof selectedActivityCondition>;
        // Reuse the grammar's actual scope equation. Only a complete
        // target can own the predicate here. Leave both interiors live.
        for (const { sign } of starts[activity.phrase.span.end] ?? []) {
          if (sign?.span.end !== context.limit || sign.synsem.valence.instructionActions?.length !== 1) continue;
          const selected = selectedActivityCondition(activity.phrase, sign);
          if (!selected || selected.frames[0].span.start !== selected.targetStart ||
              selected.frames[0].span.end !== selected.targetEnd) continue;
          if (guard && guard.frames[0] !== selected.frames[0]) return;
          guard = selected;
        }
        if (guard) return { start: span.end, end: span.end, guard };
      }
    }
    if (origin.span.end <= context.tokens[end - 1].sourceEnd ||
        !origin.args.some(a => a.role === AdviceArgumentRole.Time && a.span?.end === origin.span.end)) return;
    // After an explicit sequence edge, an independent interval with
    // its own count or recipient is local to the following Repeat.
    // The completed members must still prove shared head ownership.
    const edge = alignedSequenceLink(starts, span.end);
    if (edge && !edge.synsem.cont.instructionRelationMarkers![0].implicit &&
        starts[span.end - 1]?.some(({ sign }) => sign?.type === "schedule-sign" &&
          sign.span.end === span.end && sign.synsem.head.schedule?.when?.[0] === EventTiming.Immediate)) {
      // Replaced lexical entries leave an empty slot. All live readings
      // must agree on the successor before separating its Time domain.
      const entries = starts[edge.span.end];
      const live = entries?.some(x => !x.sign) ? entries.filter(x => x.sign) : entries;
      const repeat = independentSuccessor(starts, edge, true, true, live);
      const extent = repeat && tokenSpanForSource(context, repeat.span);
      // A Repeat with its own recipient and interval can offer a
      // separate procedure as the other option. The explicit sequence
      // link commits neither that interval nor the choice to Immediate.
      // Keep all predicate readings on the right of the link.
      if (repeat && extent && repeat.predicate.semanticClass === "repeat" && repeat.force === AdviceForce.Sequence &&
          !repeat.polarity && !repeat.modality && repeat.args.length === 2 &&
          repeat.args[0].role === AdviceArgumentRole.Site && repeat.args[0].coding?.code &&
          isCadenceArgument(repeat.args[1])) {
        for (const { sign: guard } of starts[extent.end] ?? []) {
          if (guard?.type !== "medication-guard-phrase" || !guard.synsem.valence.instructionCondition?.predicate ||
              guard.warnings?.length) continue;
          const at = coordinationEnd(starts, guard.span.end, "disjunction");
          const action = at !== undefined && independentSuccessor(starts, at, true, true);
          if (!action || action.modality || action.args.some(arg => arg.role === AdviceArgumentRole.Amount)) continue;
          const to = tokenSpanForSource(context, action.span)?.end;
          if (!to) continue;
          if (to !== context.limit) {
            const stop = starts[to]?.length === 1 && starts[to][0].sign;
            if (!stop || stop.span.end !== context.limit || !terminalDelimiter(stop)) continue;
          }
          const definition = frameActionDefinition(action, context.options);
          if (definition && !definition.acceptsAmount && !definition.definesDose &&
              !definitionCanRepresentPrimaryAdministration(definition)) return edge.span;
        }
      }
      if (repeat && extent && repeat.predicate.semanticClass === "repeat" && repeat.force === AdviceForce.Sequence &&
          !repeat.polarity && !repeat.modality && repeat.args.length <= 1 &&
          (!context.options?.instructionActionMap || acceptsElidedRepeatDose(frameActionDefinition(repeat, context.options)))) {
        const site = repeat.args[0];
        if (!site && countedInterval(extent.end)) return edge.span;
        for (const { sign: interval } of starts[extent.end] ?? []) {
          if (interval?.type !== "schedule-sign" || !interval.synsem.head.schedule?.period ||
              !interval.synsem.valence.temporal?.independentCadence) continue;
          const end = site ? site.role === AdviceArgumentRole.Site && site.coding?.code && interval.span.end :
            starts[interval.span.end]?.find(({ sign }) => sign?.type === "site-sign" &&
              sign.synsem.valence.site?.coding?.code)?.sign?.span.end;
          if (!end || end >= context.limit) continue;
          if (alignedSequenceLink(starts, end)) return edge.span;
          retainedInstruction = terminalSourceInstruction(end);
          if (retainedInstruction) return edge.span;
        }
      }
    }
    const delimiter = starts[span.end]?.find(({ sign }) => sign?.type === "connector-sign" &&
      sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
      sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
      sign.synsem.cont.instructionRelationMarkers[0].implicit)?.sign;
    if (!delimiter || delimiter.synsem.cont.coordinationMarker && !delimiter.synsem.cont.coordinationMarker.implicit) return;
    const next = independentSuccessor(starts, delimiter, true, true);
    if (!next || next.polarity || next.modality || !next.args.length ||
        next.args.some(a => a.role === AdviceArgumentRole.Amount)) return;
    for (let i = delimiter.span.end + 1; i < context.limit; i++) {
      if (starts[i]?.some(({ sign }) => sign?.type === "medication-guard-phrase" &&
          sign.synsem.valence.instructionCondition?.predicate &&
          (sign.span.end === context.limit || starts[sign.span.end]?.some(({ sign: tail }) =>
              tail?.span.end === context.limit && terminalDelimiter(tail))))) return delimiter.span;
    }
  }
  const incident = timedBoundary();
  // A scalar selected inside the final predicate belongs to that
  // predicate. Never distribute it as another measured amount.
  if (quantity && !duration) {
    if (!incident || !("predicate" in incident) || incident.predicate === undefined) return;
    const count = quantity;
    if (!starts[incident.predicate]?.some(({ sign }) => {
      const condition = sign?.synsem.valence.instructionCondition;
      const test = condition?.clinicalCondition;
      return sign?.type === "medication-guard-phrase" && sign.span.end === context.limit &&
        condition?.clinicalGuard && test?.kind === "measurement" && test.value === count.synsem.head.dose?.value &&
        condition.predicate?.span && condition.predicate.span.start <= count.tokens[0].sourceStart &&
        condition.predicate.span.end >= count.tokens[count.tokens.length - 1].sourceEnd;
    })) return;
  }
  for (const link of links) (context.clinicalCache.displacedEventLinks ??= new Set()).add(link);
  for (const gap of gaps) (context.clinicalCache.displacedEventGaps ??= new Set()).add(gap);
  // A repeated administration supplies its own Time. Keep the
  // marked and unmarked readings, including shared attachment of a
  // subsequent warning. Its governed Activity belongs to the warning.
  function qualifiedWarning() {
    if (start || incident) return;
    let found: { at: number; frame: AdviceFrame; activity: number; stop: number } | undefined;
    for (let at = end; at < context.limit; at++) {
      const row = starts[at];
      const warning = row?.length === 1 && row[0].sign;
      if (!warning || !completeWarning(warning, warning.span.end)) continue;
      const frame = warning.synsem.valence.instructionActions![0];
      if (frame.polarity !== AdvicePolarity.Negate || !frame.args.some(a => a.role === AdviceArgumentRole.Time && a.span?.end === frame.span.end)) continue;
      const activity = warning.span.end;
      const governor = starts[activity]?.find(x => x.sign?.type === "event-head-sign")?.sign;
      const syntax = governor?.synsem.cont.eventSyntax;
      if (!governor || syntax?.kind !== "head" || syntax.heads.length !== 1 ||
          syntax.heads[0].relation !== "after" && syntax.heads[0].relation !== "before") continue;
      const nominal = starts[governor.span.end];
      const head = nominal?.length === 1 && nominal[0].sign;
      if (!head || head.type !== "method-sign" || !head.synsem.head.method || head.synsem.head.dose ||
          head.synsem.valence.instructionActions?.length !== 1 || head.synsem.valence.instructionActions[0].args.length) continue;
      if (found) return;
      found = { at, frame: selectedActionOrigin(frame), activity, stop: head.span.end };
    }
    if (!found) return;
    // A later schedule can instead select the preceding administration
    // through the warning. Only a terminal Action closes that port.
    if (found.stop < context.limit) {
      const next = independentSuccessor(starts, found.stop, true, true);
      if (!next || next.force !== AdviceForce.Sequence || !next.args.length ||
          next.span.end !== context.tokens[context.limit - 1].sourceEnd) return;
    }
    let link: HpsgSign | undefined;
    for (let at = end; at < found.at; at++) {
      const marker = soleSequenceLink(starts[at]);
      if (!marker?.synsem.cont.instructionRelationMarkers![0].implicit) continue;
      if (link) return;
      link = marker;
    }
    if (!link) return;
    const row = starts[link.span.end], second = row?.length === 1 && row[0].sign;
    if (!second || second.type !== "method-sign" || second.synsem.head.method?.headClass !== "administration" ||
        second.synsem.head.method.verb !== head!.synsem.head.method!.verb ||
        second.synsem.valence.instructionActions?.length !== 1) return;
    const qualifier = second.synsem.valence.instructionActions[0];
    if (qualifier.force !== AdviceForce.Sequence || qualifier.polarity || qualifier.modality ||
        qualifier.predicate.lemma !== origin.predicate.lemma || !qualifier.args.length ||
        qualifier.args.some(a => a.role !== AdviceArgumentRole.Time) ||
        qualifier.span.end > context.tokens[found.at - 1].sourceEnd) return;
    return { ...found, link: link.span, qualifier: selectedActionOrigin(qualifier) };
  }
  const warning = qualifiedWarning();
  const steps = !start && !incident && !warning ? measuredProcedureRecipients(context, starts, origin) : undefined;
  const inside = (left: number, right: number) => steps ? steps.admits(left, right) : warning
    ? left >= warning.at || right <= warning.at || right === context.limit &&
      (left === start || left === warning.link.start || left === warning.link.end)
    : !incident || left >= incident.end || right <= incident.end ||
      (left === start || left === incident.start) && right === context.limit;
  return {
    admits(left: number, right: number) {
      return inside(left,right) && (until[left] === undefined || right <= until[left]) &&
        (from[right] === undefined || left >= from[right]) &&
        (local(left, right) || left <= start && right >= end);
    },
    admitsDaughters: !modifiers.length ? undefined : (left: HpsgSign, right: HpsgSign) => {
      if (modifiers[left.span.start] !== left.span.end) return true;
      const value = right.synsem.cont.eventSyntax;
      const kind = left.synsem.cont.eventSyntax?.kind;
      return kind === "measure" && value?.kind === "head" ||
        (kind === "measure" || kind === "nominal") && value?.kind === "phrase" &&
          openEventDisplacement(value.selection);
    },
    unrestricted(left: number, right: number) { return inside(left, right) && (!modifiers.length && !positions.length || right <= end) && local(left, right); },
    owns(root: HpsgSign) {
      if (steps && !steps.owns(root.synsem)) return false;
      if (warning) {
        const ownsEvents = (s: HpsgSynsem) => s.cont.eventSelections?.some(e => e.owner &&
          selectedActionOrigin(e.owner) === warning.qualifier && e.representation === "schedule") &&
          s.cont.eventSelections.some(e => e.owner && selectedActionOrigin(e.owner) === warning.frame &&
            e.representation === "instruction" && e.start === warning.activity && e.end === warning.stop &&
            e.daughters.length === 1 && e.daughters[0].nominal.kind === "activity");
        if (!ownsEvents(root.synsem) && !root.synsem.cont.utterance?.members.some(m => ownsEvents(m.synsem))) return false;
      }
      const guard = incident && "guard" in incident ? incident.guard : undefined;
      if (guard && !root.synsem.cont.scopedAdministrations?.some(({ condition }) =>
        condition.sourceStart === guard.sourceStart && condition.sourceEnd === guard.sourceEnd &&
        condition.targetStart === guard.targetStart && condition.targetEnd === guard.targetEnd &&
        condition.relation === guard.relation && equalStructuredValues(condition.predicateTiming, guard.predicateTiming) &&
        condition.frames.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(guard.frames[0])))) return false;
      const course = root.synsem.cont.utterance;
      // Index witnesses by source once, including lists in which one
      // selected Event contains several separately governed daughters.
      if (required) {
        const seen = new Set<HpsgSign>();
        function witness(s: HpsgSynsem) {
          for (const event of s.cont.eventSelections ?? []) for (const d of event.daughters) {
            const phrase = positions[d.nominal.start], syntax = phrase?.synsem.cont.eventSyntax;
            if (syntax?.kind === "phrase") {
              const original = syntax.selection.daughters[0];
              if (d.nominal === original.nominal && d.relation === original.relation) seen.add(phrase);
            }
            const measure = measures[d.start], offset = measure?.synsem.cont.eventSyntax;
            if (offset?.kind === "measure" && d.quantity === offset.quantity) seen.add(measure);
          }
        }
        witness(root.synsem);
        for (const member of course?.members ?? []) witness(member.synsem);
        if (seen.size !== required) return false;
      }
      if (counted) {
        const range = counted.synsem.valence.temporal!.recurrenceRanges![0];
        const ownsCadence = (s: HpsgSynsem) => s.head.schedule?.sourceRanges?.some(r =>
          r.start === range.start && r.end === range.end);
        if (!ownsCadence(root.synsem) && !course?.members.some(m => ownsCadence(m.synsem))) return false;
      }
      if (duration) {
        const schedule = duration.synsem.head.schedule!;
        const ownsBound = (s: HpsgSynsem) => s.head.schedule?.duration === schedule.duration &&
          s.head.schedule?.durationUnit === schedule.durationUnit;
        if (!ownsBound(root.synsem) && !course?.members.some(m => ownsBound(m.synsem))) return false;
      }
      if (!course || root.synsem.head.dose) return retainsHead(root.synsem);
      if (course.pending || course.mealPattern) return false;
      const from = context.tokens[start].sourceStart, to = context.tokens[end - 1].sourceEnd;
      for (const adjunct of course.adjuncts ?? []) if (adjunct.synsem.head.dose ||
          adjunct.sourceRange.start < to && adjunct.sourceRange.end > from) return false;
      if ((course.members.length > 1 || course.members[0]?.daughters) && course.members.every(projectsHead))
        return true;
      if (sharedTimedHead(course)) return true;
      // Only one independently authored member may own the pair. A
      // disjoint adjunct may project onto several members, but cannot
      // supply, change or redistribute the measured head.
      if (course.links.length !== course.members.length - 1) return false;
      for (const link of course.links) if (!link.implicit || link.condition || link.recipientDomain ||
          link.cadenceDonor !== undefined || link.prnAmountEllipsis ||
          link.kind !== "coordination" && link.kind !== "independent") return false;
      let local: HpsgUtteranceMember | undefined;
      for (const member of course.members) {
        if (member.choice || member.allowance || member.authored === false || member.daughters ||
            member.administrationGroup) return false;
        if (!member.synsem.head.dose) continue;
        if (local || member.sourceRange.start > origin.span.start || member.sourceRange.end < origin.span.end) return false;
        local = member;
      }
      return !!local && (course.adjuncts?.length ? projectsHead(local) : retainsHead(local.synsem));
    }
  };
}

/** Locally complete members can consume an independent sequence marker
 * on either side. No daughter crosses the marker until the local member closes. */
function separateSequenceMembers(cut: number, body: number, limit: number, owns: (root: HpsgSign) => boolean,
    next?: HpsgSign, measuredEnd = limit) {
  const stop = next?.span.start ?? limit;
  function local(start: number, end: number) {
    return end <= cut || start >= body && (end <= stop || !!next && start >= next.span.end);
  }
  return {
    admits(start: number, end: number) {
      // A following measured action can still take a shared adjunct
      // after the earlier members have combined.
      return local(start, end) || start === cut && end === stop ||
        start === 0 && (end === body || end === stop || end === next?.span.end) ||
        (start === 0 || start === stop) && end >= measuredEnd;
    },
    unrestricted: local,
    owns
  };
}

const localProcedureIndicationRanks = new WeakMap<HpsgClauseContext, (root: HpsgSign) => number>();
/** A closed local procedure may keep its actual signed indication
 * independently of a later unambiguously headed command. Both
 * attachments still come from the native grammar, not a text split. */
function nativeLocalProcedureIndicationDomain(context: HpsgClauseContext, starts: LexicalBoundaries) {
  let qualifier: HpsgSign | undefined;
  for (const list of starts) for (const {sign} of list ?? []) {
    if (!sign || sign.type !== "prn-sign") continue;
    const prn = sign.synsem.valence.prn;
    if (!prn?.enabled || prn.conditional || prn.reasonText || prn.reasons?.length || prn.lookupRequest ||
        prn.instructionArguments?.length !== 1 || !prn.sourceRange) return undefined;
    if (qualifier && qualifier !== sign) return undefined;
    qualifier = sign;
  }
  if (!qualifier || !context.deps.sourceText) return undefined;
  const chosenQualifier = qualifier, indication = chosenQualifier.synsem.valence.prn!.sourceRange!;
  const marker = soleSequenceLink(starts[chosenQualifier.span.end]);
  const following = marker && independentSuccessor(starts, marker, true, true);
  if (!marker || !following || following.polarity || following.modality ||
      following.force !== AdviceForce.Sequence ||
      following.args.some(arg => arg.role !== AdviceArgumentRole.Time &&
        arg.role !== AdviceArgumentRole.Amount && arg.role !== AdviceArgumentRole.Site)) return undefined;
  for (let i = marker.span.end; i < context.limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const {cont, valence} = sign.synsem;
    if (cont.coordinationMarker?.coordination === "disjunction" || cont.guard || valence.instructionCondition ||
        valence.instructionConditionAntecedents?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
  }
  const successor = selectedActionOrigin(following);
  const overtTime = following.args.filter(arg => arg.role === AdviceArgumentRole.Time);
  // A lexical sign crossing the delimiter can introduce a genuine
  // outside dependency. Do not split that registered reading.
  for (let i = 0; i < marker.span.start; i++) for (const { sign } of starts[i] ?? []) {
    if (sign && sign.span.end > marker.span.start) return;
  }
  let procedure: AdviceFrame | undefined, selected: HpsgSign | undefined, speculative: HpsgSign | undefined;
  let closedNominal: AdviceFrame["args"][number] | undefined;
  for (let i = 0; i < chosenQualifier.span.start; i++) for (const {sign} of starts[i] ?? []) {
    if (sign?.type !== "instruction-sign" || sign.warnings?.length ||
        sign.synsem.valence.instructionActions?.length !== 1) continue;
    let frame = sign.synsem.valence.instructionActions[0], possible = sign;
    if (sign.span.end === chosenQualifier.span.end && !sign.synsem.head.dose &&
        !sign.synsem.valence.instructions?.length && !sign.selectedScheduleDaughters?.length) {
      const nominal = frame.args.length === 1 ? frame.args[0] : undefined;
      // A registered constituent can contain the qualifier spelling.
      // Its actual complete coded argument consumes that source before
      // any outgoing indication port can exist.
      if (sign.span.end === chosenQualifier.span.end && nominal?.span && nominal.coding?.code &&
          (nominal.role === AdviceArgumentRole.Site && context.options?.siteCodeMap ||
           (nominal.role === AdviceArgumentRole.Material || nominal.role === AdviceArgumentRole.Substance) &&
            context.options?.instructionConceptMap) &&
          nominal.span.start < indication.start && nominal.span.end === indication.end) {
        const origin = selectedActionOrigin(frame);
        if (procedure && (procedure !== origin || !closedNominal || !equalStructuredValues(closedNominal, nominal)))
          return undefined;
        procedure = origin;
        selected = sign;
        closedNominal = nominal;
        continue;
      }
      const offered = signedLocalIndicationAlternative.get(selectedActionOrigin(frame));
      const original = intrinsicActionDirective(frame);
      if (!offered || !original || offered.span.end !== context.tokens[chosenQualifier.span.start - 1]?.sourceEnd) continue;
      const { frame: lexicalOwner, ...facts } = original;
      registerIntrinsicActionDirective(offered, facts);
      frame = offered;
      possible = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.patientInstruction.procedure",
        tokens: sign.tokens.slice(0, chosenQualifier.span.start - sign.span.start),
        synsem: { head: {}, valence: { instructionActions: [offered] }, cont: { clauseKind: "administration" } },
        score: 20 + chosenQualifier.span.start - sign.span.start });
    }
    if (possible.span.end !== chosenQualifier.span.start ||
        !directProcedureIndication(frame, chosenQualifier.synsem.valence, context.deps.sourceText)) continue;
    const owner = selectedActionOrigin(frame);
    if (procedure && (procedure !== owner || closedNominal)) return undefined;
    procedure = owner;
    if (!selected || !speculative) {
      selected = possible;
      speculative = possible === sign ? undefined : possible;
    }
  }
  if (!procedure || !selected) return undefined;
  const owner = procedure;
  const nominal = closedNominal;
  const local = nominal ? selected : UNIFY_ADJACENT.combine(context, selected, chosenQualifier);
  const owns = (frame: AdviceFrame): boolean => selectedActionOrigin(frame) === owner &&
    frame.args.some(arg => nominal ? equalStructuredValues(arg, nominal) :
      arg.span?.start === indication.start && arg.span.end === indication.end &&
      arg.role === AdviceArgumentRole.Manner && ownsProcedureIndication(frame,arg));
  if (!local || local.synsem.valence.prn || !local.synsem.valence.instructionActions?.some(owns)) return undefined;
  const ranks = new WeakMap<HpsgSign, number>();
  const readRank = (root: HpsgSign): number => {
    const members = root.synsem.cont.utterance?.members;
    let left = false, right = false;
    for (let i = 0; i < (members?.length ?? 1); i++) {
      const s = members?.[i].synsem ?? root.synsem;
      const prn = s.valence.prn?.sourceRange;
      if (prn?.start === indication.start && prn.end === indication.end) return -1;
      for (const frame of s.valence.instructionActions ?? []) {
        if (owns(frame)) left = true;
        if (selectedActionOrigin(frame) === successor) {
          if (frame.args.some(arg => arg.span?.start === indication.start && arg.span.end === indication.end)) return -1;
          right ||= overtTime.every(time => frame.args.some(arg => arg === time || sameSourceArgument(arg, time)));
        }
      }
    }
    return left && right ? 1 : 0;
  };
  function sameSourceArgument(a: AdviceFrame["args"][number], b: AdviceFrame["args"][number]): boolean {
    return a.role === b.role && a.relation === b.relation && a.text === b.text &&
      a.span?.start === b.span?.start && a.span?.end === b.span?.end &&
      equalStructuredValues(a.normalized, b.normalized);
  }
  const rank = (root: HpsgSign): number => {
    const stored = ranks.get(root);
    if (stored !== undefined) return stored;
    const value = readRank(root);
    ranks.set(root, value);
    return value;
  };
  localProcedureIndicationRanks.set(context, rank);

  const domain = signedDependencyPrefixDomain(marker, rankLeft, prefix => rank(prefix) === 1);
  // A bare lexical Method has no overt complement to carry the
  // independent boundary. Retain the locally signed qualifier as
  // the native carrier if that exact production is licensed.
  const bareSupport = !following.args.length && starts[marker.span.end]?.some(({ sign }) => {
    const method = sign?.synsem.head.method;
    return method?.supportVerb && !method.applicationVerb && !method.doseReference &&
      selectedActionOwnsMethod(successor, method);
  });
  const terminalQualifier = bareSupport && !nominal && !speculative
    ? UNIFY_ADJACENT.combine(context, chosenQualifier, marker) : undefined;
  const markedLocal = terminalQualifier && UNIFY_ADJACENT.combine(context, selected, terminalQualifier);
  const localMarkedEnd = markedLocal && rankLeft(markedLocal) ? markedLocal.span.end : undefined;
  const localStart = selected.span.start;
  return withEarlierNativeSequencePrefix(context, starts, localStart, {
    ...domain,
    admits(start: number, end: number) {
      return domain.admits(start, end) || localMarkedEnd !== undefined && end === localMarkedEnd;
    },
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      if (!speculative && left.span.start <= localStart && right.span.end >= local.span.end) {
        if (left.span.end <= localStart) {
          if (!rankLeft(right)) return false;
        } else if (left.span.end < local.span.end && !retainsOwner(left)) return false;
      }
      if (domain.admitsDaughters(left, right)) return true;
      if (localMarkedEnd === undefined || right.span.end !== localMarkedEnd) return false;
      // An implicit boundary may attach to the qualified daughter
      // before the closed owner carries it into the outer sequence.
      if (left === chosenQualifier && right === marker) return true;
      if (right.span.start === chosenQualifier.span.start && left.span.start === localStart &&
          left.synsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === owner)) return true;
      return right.span.start >= localStart && rankLeft(right);
    },
    provisional: speculative ? {
      signs: [speculative],
      discard() { localProcedureIndicationRanks.delete(context); }
    } : undefined
  });

  function retainsOwner(left: HpsgSign): boolean {
    const members = left.synsem.cont.utterance?.members;
    for (let i = 0; i < (members?.length ?? 1); i++) {
      const s = members?.[i].synsem ?? left.synsem;
      if (s.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === owner)) return true;
    }
    return false;
  }

  function rankLeft(left: HpsgSign): boolean {
    const members = left.synsem.cont.utterance?.members;
    if (!members) return !!left.synsem.valence.instructionActions?.some(owns);
    for (let i=0;i<members.length;i++) if (members[i].synsem.valence.instructionActions?.some(owns)) return true;
    return false;
  }
}

/** A provisional locative Object can be exhausted by separately selected
 * clinical constituents. Preserve annotated Objects or any uncovered word. */
function resolvedLocatedObject(context: HpsgClauseContext, starts: LexicalBoundaries, synsem: HpsgSynsem,
  arg: AdviceFrame["args"][number]): boolean {
  const site = synsem.valence.site;
  if (arg.role !== AdviceArgumentRole.Object || !arg.span || arg.quantity || !unannotatedCoordinatedArgument(arg) ||
      arg.relation && !relationHasSemanticClass(arg.relation, "locative") || !site?.range ||
      site.attachmentClass === "procedure" || !synsem.head.dose?.actionBinding) return false;
  const span = tokenSpanForSource(context, arg.span);
  if (!span || site.range.start < arg.span.start || site.range.end > arg.span.end) return false;
  const nominal = site.nominalRange ?? site.range;
  for (let i = span.start; i < span.end; i++) {
    const token = context.tokens[i];
    if (nominal.start <= token.sourceStart && token.sourceEnd <= nominal.end ||
        synsem.valence.temporal?.doseRanges?.some(r => r.start <= token.sourceStart && token.sourceEnd <= r.end) ||
        synsem.head.schedule?.sourceRanges?.some(r => r.start <= token.sourceStart && token.sourceEnd <= r.end)) continue;
    if (context.tokens[i + 1]?.sourceStart === nominal.start && starts[i]?.some(({ sign }) => {
      const lexical = sign?.synsem.cont.eventSyntax;
      return sign?.span.end === i + 1 && lexical?.kind === "modifier" && lexical.article;
    })) continue;
    return false;
  }
  return true;
}

/** Stage an earlier explicitly headed sequence only while its signed
 * prefix owns both the preceding action and the following step. */
function withEarlierNativeSequencePrefix<T extends {
  admits(start: number, end: number): boolean;
  admitsDaughters?(left: HpsgSign, right: HpsgSign): boolean;
  unrestricted?(start: number, end: number): boolean;
  owns(root: HpsgSign): boolean;
}>(context: HpsgClauseContext, starts: LexicalBoundaries, before: number, domain: T) {
  // A still open native scope can observe which member contains
  // the earlier prefix. Do not reuse a prefix until that scope has
  // selected its actual owner. The original chart continues unchanged.
  for (const row of starts) for (const { sign } of row ?? []) {
    if (!sign) continue;
    const { cont, valence, nonlocal } = sign.synsem;
    if (valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
        cont.clinicalAdjunct || cont.guard || cont.condition || nonlocal?.scopeRequirements?.length) return domain;
  }
  const earlier = earlierSequenceLink(starts, context.tokens, before);
  if (!earlier) return domain;
  const { cut, connector, alternatives } = earlier;
  const headStart = context.tokens[connector.span.end]?.sourceStart;
  const ownFront = (prefix: HpsgSign): boolean => {
    const members = prefix.synsem.cont.utterance?.members;
    for (let i = 0; i < (members?.length ?? 1); i++) {
      const s = members?.[i].synsem ?? prefix.synsem;
      if (s.valence.instructionActions?.some(a => a.span.start < context.tokens[cut].sourceStart)) return true;
    }
    return false;
  };
  const ownLink = (prefix: HpsgSign): boolean => {
    if (!ownFront(prefix)) return false;
    const members = prefix.synsem.cont.utterance?.members;
    for (let i = 0; i < (members?.length ?? 1); i++) {
      const s = members?.[i].synsem ?? prefix.synsem;
      if (s.valence.instructionActions?.some(a => a.span.start === headStart)) return true;
    }
    return false;
  };
  // Competing relation scope remains a normal chart result if no
  // proof for the fully composed prefix can be established.
  const first = signedDependencyPrefixDomain(connector, ownFront, ownLink, alternatives);
  // A marked procedural Site still selects its own Event before the
  // prefix joins. Retain this attachment on the actual sequence
  // daughter. The Event cannot start a different member here.
  function completesStep(left: HpsgSign, right: HpsgSign): boolean {
    if (!first.begins(left.span.start) ||
        !right.synsem.cont.eventSelections?.length) return false;
    const u = left.synsem.cont.utterance;
    if (u?.pending?.kind !== "sequence" || u.pending.implicit || u.members.length !== 1) return false;
    const owner = u.members[0].synsem.valence.site?.actionOwner;
    if (!owner || u.members[0].sourceRange.start !== headStart) return false;
    const origin = selectedActionOrigin(owner);
    if (origin.span.start !== headStart || origin.args[0]?.role !== AdviceArgumentRole.Site) return false;
    if (origin.args.length === 1) return true;
    const at = origin.args[1];
    return origin.args.length === 2 && at.role === AdviceArgumentRole.Time && !!at.span &&
      right.synsem.cont.eventSelections.some(event =>
        event.source.start <= at.span!.start && event.source.end === at.span!.end);
  }
  return {
    ...domain,
    admits: (start: number,end: number) => first.admits(start,end) && domain.admits(start,end),
    admitsDaughters: (left: HpsgSign,right: HpsgSign) =>
      (first.admitsDaughters(left, right) || completesStep(left, right)) &&
      domain.admitsDaughters?.(left, right) !== false,
    unrestricted: (start: number,end: number) => first.unrestricted(start,end) && (domain.unrestricted?.(start,end) ?? domain.admits(start,end)),
    owns: (prefix: HpsgSign) => ownLink(prefix) && domain.owns(prefix)
  };
}

/** Once a connector becomes interior, a later adjunct can distribute
 * over its members but cannot recreate it as a daughter. Keep the
 * actual signed pending link or its completed utterance edge. */
function retainsMemberLink(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  link: HpsgSign, kind: "alternative" | "coordination" | "independent"): boolean {
  const { start, end } = link.span;
  if (left.span.start > start || right.span.end <= start) return true;
  if (right.span.end === end) return false;
  const daughter = left.span.end > start ? left : right;
  if (daughter.span.start > start || daughter.span.end <= start) return true;
  if (daughter.span.end === end) return daughter.span.start === start;
  const phrase = daughter.synsem.cont.utterance;
  if (!phrase) return false;
  const from = context.tokens[start].sourceStart, to = context.tokens[end - 1].sourceEnd;
  if (daughter.span.start === start) return phrase.pending?.kind === kind &&
    phrase.pending.sourceRange.start === from && phrase.pending.sourceRange.end === to;
  return phrase.links.some(edge => edge.kind === kind && !edge.condition &&
    !!edge.implicit === (kind === "independent") && edge.sourceRange.start === from && edge.sourceRange.end === to);
}

function projectsAdministrationSite(starts: LexicalBoundaries, at: number, owner: AdviceFrame) {
  return owner.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span) &&
    starts[at]?.some(({ sign }) => sign?.synsem.head.method?.headClass === "administration" &&
      selectedActionOwnsMethod(owner, sign.synsem.head.method));
}

/** A negative predicate can select an internal Schedule. The
 * declared slots give the actual extent of its missing daughters. */
function selectedInstruction(context: HpsgClauseContext, starts: LexicalBoundaries) {
  for (const { sign } of starts[0] ?? []) {
    if (sign?.type !== "instruction-sign" || !sign.selectedScheduleDaughters?.length) continue;
    const actions = sign.synsem.valence.instructionActions;
    if (actions?.length !== 1) continue;
    const action = actions[0];
    if (action.polarity !== AdvicePolarity.Negate || !sign.synsem.valence.instructionDirectives?.some(d =>
        d.explicit && d.frame === action) || action.span.end !== context.tokens[sign.span.end - 1].sourceEnd) continue;
    if (sign.selectedScheduleDaughters.every(slot => slot.span.start > 0 && slot.span.end < sign.span.end &&
        starts[slot.span.start]?.some(d => d.sign?.synsem.head.schedule && d.sign.span.end === slot.span.end)))
      return { start: 0, end: sign.span.end, owner: selectedActionOrigin(action), slots: sign.selectedScheduleDaughters };
  }
}

/** A complete procedure can itself fill an Activity nominal. Keep
 * the selecting temporal head distinct from its shorter noun reading.
 * A bare presentation over the same source has no Action valence. */
function procedureArguments(context: HpsgClauseContext, starts: LexicalBoundaries, stop: number) {
  const positions: SignedArgumentSpan[] = [];
  let selector: HpsgSign | undefined, embedded = false;
  for (let at = 0; at < stop;) {
    let lexical: HpsgSign | undefined;
    for (const { sign } of starts[at] ?? []) {
      if (!sign || sign.span.end > stop || sign.selectedScheduleDaughters?.length ||
          sign.consumedTokenIndices.length !== sign.span.end - at || !closedProcedure(context, sign)) continue;
      if (lexical) {
        // The same selected Action can be exposed as an instruction or
        // as a completed nominal projection. Compete only after its
        // actual origin, span and complete native lexical semantics agree.
        if (lexical.span.end !== sign.span.end ||
            selectedActionOrigin(lexical.synsem.valence.instructionActions![0]) !==
              selectedActionOrigin(sign.synsem.valence.instructionActions![0]) ||
            !equalSynsemMeaning(lexical.synsem, sign.synsem)) return;
        if (lexical.score > sign.score || lexical.score === sign.score &&
            lexical.evidence.length <= sign.evidence.length) continue;
      }
      lexical = sign;
    }
    if (!lexical) return;
    const owner = selectedActionOrigin(lexical.synsem.valence.instructionActions![0]);
    // A Site supplied by a different terminology may add a coding
    // independently of the Action's own direct object.
    let nominal: HpsgSign | undefined;
    for (const arg of owner.args) {
      if (arg.role !== AdviceArgumentRole.Site || !arg.span) continue;
      const span = tokenSpanForSource(context, arg.span);
      if (!span) continue;
      for (const { sign } of starts[span.start] ?? []) {
        const site = sign?.synsem.valence.site;
        if (!sign || sign.span.end !== lexical.span.end || !site?.coding?.code ||
            arg.codings?.some(c => codingEquivalent(c, site.coding))) continue;
        if (nominal || site.coordination || site.treatmentLocus || site.restrictions?.length) return;
        nominal = sign;
      }
    }
    positions.push({ start: at, end: lexical.span.end, owner, lexical, selector, nominal });
    at = lexical.span.end;
    if (at === stop) break;
    selector = undefined;
    let link: HpsgSign | undefined;
    for (const { sign } of starts[at] ?? []) {
      const syntax = sign?.synsem.cont.eventSyntax;
      if (sign?.type === "event-head-sign" && syntax?.kind === "head" && syntax.heads.length === 1 &&
          (syntax.heads[0].relation === "before" || syntax.heads[0].relation === "after")) {
        if (selector) return;
        selector = sign;
      }
      if (sign?.type === "connector-sign" &&
          (sign.synsem.cont.coordinationMarker?.coordination === "conjunction" || terminalDelimiter(sign))) link = sign;
    }
    const edge = selector ?? link;
    if (!edge || edge.span.end >= stop) return;
    if (selector) embedded = true;
    at = edge.span.end;
  }
  if (embedded) return positions;
}

/** Preserve actual heads, including instructions without a Method
 * reading. The same Activity may be selected by an adjacent head. */
function signedArguments(context: HpsgClauseContext, starts: LexicalBoundaries, stop: number,
  entrance?: HpsgSign) {
  const spans: SignedArgumentSpan[] = [];
  for (let at = 0; at < stop;) {
    const readings = starts[at];
    const event = readings?.find(entry => entry.sign?.type === "event-complement-phrase")?.sign;
    if (event && event.span.end <= stop) {
      spans.push({ start: at, end: event.span.end, event });
      at = event.span.end;
      continue;
    }
    // A preferred duplicate withdraws its old agenda entry. Only
    // the live readings of the procedure can own a complement.
    const local = entrance?.span.end === at && readings?.some(d => !d.sign)
      ? readings.filter(d => d.sign) : undefined;
    const frame = independentSuccessor(starts, at, true, true, local);
    const span = frame && tokenSpanForSource(context, frame.span);
    // A bare procedural Action can take its entire argument list
    // from the following Events. The caller must select every one.
    if (span && (frame.args.length || entrance?.span.end === at &&
        readings?.some(d => d.sign?.synsem.head.method?.procedureHead) &&
        starts[span.end]?.some(d => d.sign?.type === "event-complement-phrase")) &&
        span.start === at && span.end <= stop) {
      const edge = spans.length ? soleSequenceLink(starts[spans[spans.length - 1].end]) : undefined;
      const incoming = edge?.span.end === at ? edge : undefined;
      const owner = selectedActionOrigin(frame);
      // Only a fully signed governor between two independent sequence
      // markers can discharge the whole local argument in one step.
      const closed = incoming && !frame.polarity && !frame.modality && span.end < stop && soleSequenceLink(starts[span.end]) &&
        readings?.some(({ sign }) => sign?.type === "instruction-sign" && sign.span.end === span.end &&
          sign.synsem.valence.instructionActions?.length === 1 &&
          selectedActionOrigin(sign.synsem.valence.instructionActions[0]) === owner &&
          !sign.synsem.head.dose && !sign.synsem.head.schedule && !sign.synsem.valence.prn &&
          !sign.synsem.valence.instructionCondition && !sign.selectedScheduleDaughters?.length &&
          selectedDirectiveClosure(sign).closed);
      spans.push({ start: at, end: span.end, owner, incoming, closed });
      at = span.end;
      continue;
    }
    const link = readings?.find(entry => entry.sign?.type === "connector-sign")?.sign;
    if (!link || link.span.end > stop) return;
    at = link.span.end;
  }
  return spans;
}

/** An earlier transfer can supply the projecting Amount for the same
 * calendar construction as a local measure. Prove every complete
 * directive before distributing the selected Method over its Times. */
/** One prepared Amount, one receiving Site and one terminal guard.
 * Only the signed Method can accept the measured transfer. Its guard
 * selects that complete administration. Keep every signed Hold and
 * predicate reading in native competition on this same closed edge. */
function preparedGuardReadings(context: HpsgClauseContext, starts: LexicalBoundaries,
  edge: NonNullable<Extract<NonNullable<ReturnType<typeof postposedConditionDomains>>,
    { heldDose: unknown }>["heldDose"]>) {
  const { selected, delimiter, closing, owner, guards, actionStart, predicate } = edge;
  const first = selected[0], last = selected[selected.length - 1];
  const prep = sole(starts[0], s => s.span.end === first.end && !!s.synsem.head.dose?.actionBinding?.preparation);
  const destination = context.clinicalCache.preparationDestinations?.keys().next().value;
  const cadence = last.cadence;
  if (!prep || !destination || !cadence) return;
  let dose = measuredPreparation(context, starts, prep, destination);
  if (!dose) return;
  const adjacent = (l: HpsgSign, r: HpsgSign) => UNIFY_ADJACENT.combine(context, l, r);
  const join = (l: HpsgSign, r: HpsgSign) => UTTERANCE_RULE.combine(context, l, r);
  for (let i = 1; i < selected.length - 1; i++) {
    const member = selected[i];
    const action = sole(starts[member.start], s => s.span.end === member.end &&
      s.synsem.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(s.synsem.valence.instructionActions[0]) === member.origin);
    const step = action && adjacent(selected[i - 1].link!, action);
    dose = step && adjacent(dose, step);
    if (!dose) return;
  }
  const method = sole(starts[last.start], s => !!s.synsem.head.method &&
    selectedActionOwnsMethod(last.origin, s.synsem.head.method));
  const site = method && sole(starts[method.span.end], s => s.span.end === cadence.span.start &&
    s.type === "site-sign" && !!s.synsem.valence.site?.range);
  const placed = method && site && adjacent(method, site);
  const timed = placed && adjacent(placed, cadence);
  const target = timed && join(selected[selected.length - 2].link!, timed);
  const base = target && join(dose, target);
  if (!base) return;
  const partners = orderedRightOperands<HpsgClauseContext>(UNIFY_ADJACENT, context, "port");
  const readings: HpsgSign[] = [];
  for (const { sign: head } of partners.representatives(starts[actionStart], true)) {
    const command = head.synsem.valence.instructionWithholding?.[0];
    if (!command || selectedActionOrigin(command.frame) !== owner) return;
    for (const { sign: guard } of partners(head, starts[predicate], false)) {
      const condition = guard.synsem.valence.instructionCondition;
      if (!condition || !guards.has(condition)) return;
      const argument = partners.combine(head, guard);
      const scope = argument && MARKED_ADJUNCT_RULE.combine(context, delimiter, argument);
      const applied = scope && join(base, scope);
      const root = applied && closing ? join(applied, closing) : applied;
      if (root && !root.warnings?.length && root.span.end === context.limit &&
          root.consumedTokenIndices.length === context.limit) readings.push(root);
    }
  }
  if (readings.length) return readings;
}

function preparedCalendarRoot(context: HpsgClauseContext, starts: LexicalBoundaries) {
  if (!starts[0]?.some(d => d.sign?.type === "instruction-sign") ||
      !starts.some(row => row?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek))) return;
  const domain = selectedDirectiveDomains(context, starts);
  if (!domain?.preparedCalendar) return;
  const { calendar, selected } = domain.preparedCalendar;
  const { final } = domain;
  const time = calendar.members[0].time.span.start;
  const method = sole(starts[final.start], s => s.type === "method-sign" &&
    !!s.synsem.head.method && selectedActionOwnsMethod(final.origin, s.synsem.head.method));
  const target = method && sole(starts[method.span.end], s => s.span.end === time && !!s.synsem.valence.site?.range);
  const adjacent = (left: HpsgSign, right: HpsgSign) => UNIFY_ADJACENT.combine(context, left, right);
  const receiver = method && target && adjacent(method, target);
  if (!receiver?.synsem.valence.site?.actionOwner ||
      selectedActionOrigin(receiver.synsem.valence.site.actionOwner) !== final.origin) return;
  const local: LexicalBoundaries[number][] = [];
  let root: HpsgSign | undefined;
  for (const member of selected) {
    const { start, end, origin } = member;
    let operand = receiver;
    if (member !== final) {
      const bare = sole(starts[start], s => s.span.end === end && domain.deferred!.has(s));
      if (!bare || bare.type !== "instruction-sign") return;
      let head = sole(starts[start], s => s.type === "instruction-sign" && s.span.end < end &&
        s.synsem.valence.instructionActions?.[0] === origin);
      if (!head) return;
      while (head.span.end < end) {
        const daughter = sole(starts[head.span.end], s => s.span.end <= end &&
          (s.type === "instruction-sign" || s.type === "site-sign" || s.type === "dose-sign"));
        if (!daughter) return;
        head = adjacent(head, daughter);
        if (!head) return;
      }
      // A selected Destination competes with a subsequent Site for
      // the one free valence slot. Its full Action still retains the
      // actual Destination. Check its independent witness in owns().
      local[start] = [{ sign: head }];
      operand = origin.args.some(a => a.role === AdviceArgumentRole.Destination) ? bare : head;
    }
    if (!root) root = operand;
    else {
      const link = sole(starts[root.span.end], s => s.type === "connector-sign" && s.span.end === start &&
        s.synsem.cont.instructionRelationMarkers?.length === 1 && s.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then);
      if (!link) return;
      const marked = adjacent(root, link);
      if (marked) root = adjacent(marked, operand);
      else {
        const next = adjacent(link, operand);
        root = next && adjacent(root, next);
      }
      if (!root) return;
    }
  }
  const amount = root?.synsem.head.dose;
  if (!root || !amount?.actionBinding?.preparation || !amount.actionBinding.administration ||
      selectedActionOrigin(amount.actionBinding.administration) !== final.origin) return;
  const result = composeCalendarPositions(context, starts, root, calendar, amount, UNIFY_ADJACENT,
    EVENT_CONSTITUENT_PHRASE_RULE, UTTERANCE_RULE);
  if (!result || result.warnings?.length || result.consumedTokenIndices.length !== context.limit ||
      !domain.owns(result, undefined, undefined, local)) return;
  for (const member of result.synsem.cont.utterance!.members) {
    const s = member.synsem;
    if (s.valence.instructionActions?.length !== selected.length ||
        s.head.dose?.actionBinding?.argument !== amount.actionBinding.argument ||
        !equalStructuredValues(s.valence.site?.range, receiver.synsem.valence.site.range)) return;
  }
  return result;
}

/** A preceding procedural sequence can already close on its measured
 * transfer. Keep the original governors, sequence links and Activity
 * daughters before attaching the independently timed Site members. */
function timedRecipientOperands(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const destinations = context.clinicalCache.preparationDestinations;
  if (destinations?.size !== 1) return;
  const [destination, projected] = destinations.entries().next().value!;
  const terminal = independentSupportTime(context, starts, 0);
  if (!terminal || !terminal.first) return;
  const separator = soleSequenceLink(starts[terminal.first]);
  const spans = separator && signedArguments(context, starts, terminal.first);
  if (!separator || !spans) return;
  const firstSite = spans.findIndex(s => s.owner?.args.length === 1 &&
    s.owner.args[0].role === AdviceArgumentRole.Site && projectsAdministrationSite(starts, s.start, s.owner));
  // A material can still transfer the dose to the first recipient.
  // Only a separate procedure owning the trailing Activity closes
  // that dependency before the marked Site group.
  if (firstSite < 2 || !spans[firstSite - 1].event || spans.length < firstSite + 4) return;
  const prior = spans[firstSite - 2].owner;
  if (!prior || !starts[spans[firstSite - 2].start]?.some(({ sign }) => sign?.synsem.head.method?.procedureHead &&
      selectedActionOwnsMethod(prior, sign.synsem.head.method))) return;
  // As in signedMemberFactors a separate Substance after the transfer
  // licenses the marked group. Its Destination cannot be a live Site.
  const measured = spans.findIndex(s => s.owner?.args.some(a => a.role === AdviceArgumentRole.Amount));
  if (measured < 0 || measured + 1 >= firstSite ||
      !spans[measured].owner?.args.some(a => a.role === AdviceArgumentRole.Destination) ||
      !spans[measured + 1].owner?.args.some(a => a.role === AdviceArgumentRole.Substance)) return;
  let boundary = spans[firstSite - 1].end;
  const edge = sole(starts[boundary], s => s.span.end === spans[firstSite].start &&
    s.synsem.cont.coordinationMarker?.coordination === "conjunction" && !s.synsem.cont.coordinationMarker.implicit);
  if (!edge) return;
  for (let i = firstSite; i < spans.length; i += 2) {
    const d = spans[i], event = spans[i + 1];
    if (!d.owner || !event?.event || d.owner.args.length !== 1 || d.owner.args[0].role !== AdviceArgumentRole.Site ||
        !projectsAdministrationSite(starts, d.start, d.owner) || !sole(starts[boundary], s =>
          s.span.end === d.start && s.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
          !s.synsem.cont.coordinationMarker.implicit) ||
        localActivity(starts, d.end)?.phrase !== event.event) return;
    boundary = event.end;
  }
  if (boundary !== terminal.first) return;
  const combine = (a: HpsgSign, b: HpsgSign) => UNIFY_ADJACENT.combine(context, a, b);
  let initial: HpsgSign | undefined;
  const actions: AdviceFrame[] = [];
  let preparation: HpsgSign | undefined;
  for (let i = 0; i < firstSite; i++) {
    const arg = spans[i], owner = arg.owner;
    if (!owner || owner.force !== AdviceForce.Sequence || owner.modality || owner.polarity) return;
    let unit = sole(starts[arg.start], s => s.span.end === arg.end && s.synsem.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(s.synsem.valence.instructionActions[0]) === owner &&
      (s.type === "instruction-sign" || s.type === "head-adjunct-phrase"));
    if (!unit || unit.synsem.valence.instructionCondition || unit.synsem.valence.prn || unit.synsem.head.schedule ||
        unit.synsem.cont.guard || unit.synsem.cont.condition || unit.synsem.cont.regimenAdjustment ||
        unit.synsem.nonlocal?.scopeRequirements?.length || unit.synsem.valence.relativeInterval ||
        unit.synsem.valence.instructionWithholding?.length || unit.warnings?.length) return;
    if (unit.synsem.head.dose) {
      const binding = unit.synsem.head.dose.actionBinding;
      if (preparation || !binding?.preparation || binding.administration || !binding.argument.quantity ||
          selectedActionOrigin(binding.frame) !== owner) return;
      if (i !== measured || binding !== projected || destination.span.end !== unit.span.end) return;
      preparation = unit;
    }
    if (unit.synsem.head.method) {
      if (!unit.synsem.head.method.procedureHead || !selectedActionOwnsMethod(owner, unit.synsem.head.method)) return;
      unit = procedureInstruction(context, starts, arg.start, owner, arg.end);
      if (!unit) return;
    }
    const marker: HpsgSign | undefined = initial && soleSequenceLink(starts[initial.span.end]);
    if (initial && (!marker || marker.span.end !== unit.span.start)) return;
    // Mark the preceding constituent for a transfer. An Action taking
    // its own Activity must first select the incoming sequence link.
    if (marker && !unit.synsem.head.dose) {
      unit = combine(marker, unit);
      if (!unit) return;
    }
    const activity = spans[i + 1]?.event;
    if (activity) {
      if (localActivity(starts, arg.end)?.phrase !== activity) return;
      unit = combine(unit, activity);
      if (!unit || !unit.synsem.cont.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === owner &&
          e.start === activity.span.start && e.end === activity.span.end)) return;
      i++;
    }
    actions.push(owner);
    if (!initial) initial = unit;
    else {
      const left: HpsgSign | undefined = unit.synsem.head.dose ? combine(initial, marker!) : initial;
      initial = left && combine(left, unit);
      if (!initial) return;
    }
  }
  if (!initial || !preparation || initial.span.start || initial.span.end !== edge.span.start ||
      initial.synsem.valence.instructionActions?.length !== actions.length ||
      !initial.synsem.valence.instructionActions.every((a, i) => selectedActionOrigin(a) === actions[i])) return;
  const head = sole(starts[separator.span.end], s => s.type === "method-sign" && !!s.synsem.head.method?.supportVerb);
  const time = head && terminalSupportTime(context, starts, head);
  if (!head || !time) return;
  const support = markedSupportTail(context, starts, separator, head, head.synsem.valence.instructionActions![0], time.stop);
  if (!support || !terminal.owns(support)) return;
  return { initial, preparation, support, edge, firstSite, spans, terminal };
}

/** Reduce the signed Site operands of a measured preparation. A Method
 * introduces an independent recipient. A conjunct with no Method can
 * instead close an Activity inside that recipient, before selection of
 * the next branch. The outer sequence has no choice aliases. */
function selectedRecipientProduct(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const lexical = sole(starts[0], sign => !!sign.synsem.head.dose?.actionBinding?.preparation);
  const projected = context.clinicalCache.explicitConjunction && context.clinicalCache.preparationDestinations?.size === 1;
  if (!lexical && !projected) return;
  const disjunction = starts.some(group => group?.some(d => d.sign?.synsem.cont.coordinationMarker?.coordination === "disjunction"));
  const run = !disjunction && projected ? timedRecipientOperands(context, starts) : undefined;
  if (!disjunction && !run) return;
  const preparation = run?.preparation ?? lexical;
  const binding = preparation?.synsem.head.dose?.actionBinding;
  if (!preparation || !binding || binding.administration || !binding.argument.quantity) return;
  const row = starts[preparation.span.end];
  const entrance = soleSequenceLink(row) ?? sole(row, implicitCoordinationDelimiter);
  if (!context.clinicalCache.explicitConjunction && !entrance) return;
  let course: HpsgSign | undefined;
  if (!entrance) for (let at = preparation.span.end; at < context.limit; at++) {
    const bound = activityCourse(starts[at]);
    if (bound?.span.end === context.limit) { course = bound; break; }
  }
  const spans = run?.spans ?? signedArguments(context, starts, course?.span.start ?? context.limit, entrance);
  if (!spans || !run && (spans[0]?.owner !== selectedActionOrigin(binding.frame) ||
      spans[0].end !== preparation.span.end || spans[1]?.start !== (entrance ?? preparation).span.end)) return;

  const ending = soleSequenceLink(starts[context.limit - 1]);
  const terminal = ending && terminalDelimiter(ending) ? ending : undefined;
  const last = spans[spans.length - 1];
  // An independently timed support follows the whole choice.
  // Each selected Site must remain in its own branch, even when
  // the preparation and support use implicit sequence markers.
  const timed = !!entrance && !run && last.end === (terminal?.span.start ?? context.limit) &&
    last.owner?.args[0]?.role === AdviceArgumentRole.Time &&
    !!starts[last.start]?.some(d => d.sign?.synsem.head.method?.supportVerb);
  if (!timed && !context.clinicalCache.explicitConjunction &&
      !starts[entrance!.span.end]?.some(d => d.sign?.synsem.head.method?.procedureHead)) return;
  let initial = run?.initial ?? preparation, edge = run?.edge ?? entrance, firstSite = run?.firstSite ?? 1;
  const members: HpsgSign[] = [], markers: HpsgSign[] = [];
  const owners: AdviceFrame[] = [];
  const a = (left: HpsgSign, right: HpsgSign) => UNIFY_ADJACENT.combine(context, left, right);
  function attach(left: HpsgSign, mark: HpsgSign | undefined, right: HpsgSign) {
    const tail = mark ? UTTERANCE_RULE.combine(context, mark, right) : right;
    return tail && UTTERANCE_RULE.combine(context, left, tail);
  }
  // A preparation can close on a local procedure with several
  // governed complements before a separate choice selects its Sites.
  const prefix = spans[1], source = prefix?.owner;
  if (!run && entrance && source && source.args[0]?.role !== AdviceArgumentRole.Site &&
      starts[prefix.start]?.some(d => d.sign?.synsem.head.method?.procedureHead)) {
    let stop = prefix.end;
    while (spans[firstSite + 1]?.event && spans[firstSite + 1].start === stop)
      stop = spans[++firstSite].end;
    const count = source.args.length + firstSite - 1;
    if (!count) return;
    const link = soleSequenceLink(starts[stop]) ?? sole(starts[stop], implicitCoordinationDelimiter);
    const method = sole(starts[prefix.start], s => s.type === "method-sign" &&
      !!s.synsem.head.method?.procedureHead && selectedActionOwnsMethod(source, s.synsem.head.method));
    if (!method || !link || source.polarity || source.modality || source.force !== AdviceForce.Sequence ||
        !entrance.synsem.cont.instructionRelationMarkers?.[0].implicit ||
        !link.synsem.cont.instructionRelationMarkers?.[0].implicit) return;
    let bound: HpsgSign | undefined = sole(starts[prefix.start], s => s.type === "instruction-sign" &&
      s.span.end === method.span.end && s.synsem.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(s.synsem.valence.instructionActions[0]) === source);
    for (let i = 0; i < count; i++) {
      const argument = source.args[i];
      if (!bound || argument && (!argument.span || argument.role !== AdviceArgumentRole.Time &&
          argument.role !== AdviceArgumentRole.Material && argument.role !== AdviceArgumentRole.Substance)) return;
      const phrase: HpsgSign | undefined = sole(starts[bound.span.end], sign => {
        const event = sign.synsem.cont.eventSelections?.[0], part = event?.daughters[0];
        return sign.type === "event-complement-phrase" && !!event && !event.owner &&
          event.daughters.length === 1 && !!part && (!argument ? sign === spans[i + 2 - source.args.length].event :
          (part.argumentRelation ?? part.relation) === argument.relation &&
          context.tokens[part.nominal.start].sourceStart === argument.span!.start &&
          context.tokens[part.nominal.end - 1].sourceEnd === argument.span!.end);
      });
      if (!phrase) return;
      // Mark the governing head before its final complement. The
      // complete selected instruction can then take the preparation.
      if (i + 1 === count) bound = a(entrance, bound);
      bound = bound && a(bound, phrase);
    }
    const unit = bound && a(preparation, bound);
    if (!unit || unit.span.end !== stop || unit.synsem.head.dose?.actionBinding?.argument !== binding.argument ||
        !unit.synsem.valence.instructionActions?.some(f => selectedActionOrigin(f) === source &&
          f.args.length === count && f.args.every((arg, index) => {
            const original = source.args[index];
            if (!original) {
              const part = spans[index + 2 - source.args.length].event!.synsem.cont.eventSelections![0].daughters[0];
              return !!arg.span && arg.span.start === context.tokens[part.nominal.start].sourceStart &&
                arg.span.end === context.tokens[part.nominal.end - 1].sourceEnd &&
                arg.relation === (part.argumentRelation ?? part.relation);
            }
            return arg === original || arg.role === AdviceArgumentRole.Time && original.role === arg.role &&
              arg.relation === original.relation && equalStructuredValues(arg.span, original.span);
          })) ||
        !unit.synsem.cont.instructionRelations?.some(r => r.implicit && r.kind === AdviceRelation.Then &&
          r.from.action && selectedActionOrigin(r.from.action) === selectedActionOrigin(binding.frame) &&
          r.to.action && selectedActionOrigin(r.to.action) === source &&
          equalStructuredValues(r.sourceRange, entrance.synsem.cont.instructionRelationMarkers![0].sourceRange)) ||
        unit.synsem.cont.eventSelections?.length !== count ||
        !unit.synsem.cont.eventSelections.every(event => event.owner && selectedActionOrigin(event.owner) === source)) return;
    initial = unit;
    edge = link;
    firstSite++;
  }
  let support = run?.support, separator: HpsgSign | undefined;
  let pending: HpsgSign | undefined, pendingEvent: HpsgSign | undefined;
  function ownsActivity(sign: HpsgSign, event: HpsgSign, owner: AdviceFrame) {
    return sign.synsem.cont.eventSelections?.some(e => e.owner &&
      selectedActionOrigin(e.owner) === owner &&
      equalStructuredValues(e.source, event.synsem.cont.eventSelections![0].source));
  }
  let alternative = false, additive = false;
  for (let i = firstSite; i < spans.length; i++) {
    const { owner, start, end } = spans[i];
    if (!owner || owner.args.length !== 1 || owner.modality || owner.polarity ||
        owner.force !== AdviceForce.Sequence) return;
    const mark = i === firstSite ? edge : sole(starts[spans[i - 1].end], s => s.type === "connector-sign" && s.span.end === start);
    const head = sole(starts[start], s => s.type === "method-sign" && !!s.synsem.head.method &&
      (s.synsem.head.method.headClass === "administration" || timed && !!s.synsem.head.method.procedureHead) &&
      selectedActionOwnsMethod(owner, s.synsem.head.method));
    const arg = owner.args[0];
    if (!arg.span || arg.span.end !== owner.span.end) return;
    // An unmeasured procedural head selects its conjunct before a
    // subsequent application can close the group as an administration.
    if (!head) {
      if (entrance || i !== 1 || arg.role !== AdviceArgumentRole.Site) return;
      pending = sole(starts[start], s => s.type === "instruction-sign" && s.span.end === end &&
        s.synsem.valence.instructionActions?.length === 1 && selectedActionOrigin(s.synsem.valence.instructionActions[0]) === owner);
      if (!pending) return;
      // A lone timed procedure may still belong to the preparation.
      // A compound procedure can select a local Activity on each side
      // of an overt conjunction before it joins the application.
      const activity = spans[i + 1]?.event;
      if (activity) {
        const other = spans[i + 2];
        if (!other?.owner || !spans[i + 3]?.event || activity.span.start !== end ||
            localActivity(starts, end)?.phrase !== activity ||
            !starts[other.start]?.some(d => d.sign?.synsem.head.method?.procedureHead)) return;
        pending = a(pending, activity);
        if (!pending || !ownsActivity(pending, activity, owner)) return;
        pendingEvent = activity;
        i++;
      }
      continue;
    }
    if (head.synsem.head.method!.supportVerb && arg.role === AdviceArgumentRole.Time &&
        i + 1 === spans.length) {
      if (mark ? !implicitCoordinationDelimiter(mark) &&
          !(timed && mark === soleSequenceLink(starts[mark.span.start]) &&
            mark.synsem.cont.instructionRelationMarkers?.[0].implicit) : spans[i - 1].end !== start) return;
      const time = sole(starts[head.span.end], s => s.type === "event-complement-phrase" && s.span.end === end);
      const selected = time && a(head, time);
      if (!selected || !terminalSupportTime(context, starts, head)?.ownsSupport(selected.synsem)) return;
      separator = mark;
      support = selected;
      break;
    }
    if (arg.role !== AdviceArgumentRole.Site) return;
    if (pending || members.length) {
      if (!mark) return;
      const link = mark.synsem.cont.coordinationMarker;
      if (!link?.sourceRange || link.implicit || mark.synsem.cont.instructionRelationMarkers?.length) return;
      if (link.coordination === "disjunction") {
        if (pending || alternative && !timed) return;
        alternative = true;
      } else if (link.coordination !== "conjunction") return;
      else additive = true;
      if (!pending) markers.push(mark);
    }
    // A free relational marker can close with its selecting Method.
    // The independently selected Event instead needs the anchored Site.
    const event = spans[i + 1]?.event;
    const particle = !event && arg.relation && sole(starts[head.span.end], s => s.type === "connector-sign" &&
      !s.synsem.cont.coordinationMarker && !s.synsem.cont.instructionRelationMarkers?.length &&
      s.span.end < end && context.tokens[s.span.end].sourceStart === arg.span!.start);
    const governor = particle ? a(head, particle) : head;
    if (!governor) return;
    const article = sole(starts[governor.span.end], s => s.synsem.cont.eventSyntax?.kind === "modifier" &&
      !!s.synsem.cont.eventSyntax.article);
    const noun = sole(starts[article?.span.end ?? governor.span.end], s => s.span.end === end && !!s.synsem.valence.site?.range);
    const site = noun && article ? EVENT_CONSTITUENT_PHRASE_RULE.combine(context, article, noun) : noun;
    let member = site && a(governor, site);
    if (!member) return;
    const prefix = pending && mark && a(pending, mark);
    if (pending && (!prefix || !event)) return;
    // A lexical Site closes the right procedure directly with its
    // Activity. A composed nominal projects the site-bearing head onto
    // the marked conjunct before taking that head's local adjunct.
    const procedure = head.synsem.head.method?.procedureHead;
    if (pendingEvent && (!prefix || !procedure || !event)) return;
    const joinFirst = procedure && (!pendingEvent || site !== noun);
    pending = undefined;
    if (prefix && joinFirst) {
      member = a(prefix, member);
      if (!member) return;
    }
    if (event) {
      if (event.span.start !== end || localActivity(starts, end)?.phrase !== event) return;
      i++;
      const other = spans[i + 1], second = spans[i + 2]?.event;
      if (other?.owner && second && !projectsAdministrationSite(starts, other.start, other.owner)) {
        // The right Action owns its own postposed Activity. The first
        // Event still selects the whole compound, with the original Site.
        const right = other.owner, marker = sole(starts[event.span.end], s => s.span.end === other.start &&
          s.synsem.cont.coordinationMarker?.coordination === "conjunction" && !s.synsem.cont.coordinationMarker.implicit);
        const range = marker?.synsem.cont.coordinationMarker?.sourceRange;
        const action = sole(starts[other.start], s => s.type === "instruction-sign" && s.span.end === other.end &&
          s.synsem.valence.instructionActions?.length === 1 && selectedActionOrigin(s.synsem.valence.instructionActions[0]) === right);
        if (!action || !marker || !range || right.args.length !== 1 || right.args[0].role !== AdviceArgumentRole.Site ||
            right.polarity || right.modality || localActivity(starts, other.end)?.phrase !== second) return;
        const timed = a(action, second);
        const tail = timed && a(marker, timed);
        const adjunct = tail && a(event, tail);
        member = adjunct && a(member, adjunct);
        const source = event.synsem.cont.eventSelections![0].source;
        if (!member || !conjunctEvent(member.synsem, owner, source.start, source.end,
            { right, marker: range, event: second.synsem.cont.eventSelections![0].source })) return;
        i += 2;
      } else {
        member = a(member, event);
        if (!member || !ownsActivity(member, event, owner)) return;
      }
    }
    if (prefix && !joinFirst) {
      member = a(prefix, member);
      if (!member) return;
    }
    if (pendingEvent) {
      if (!source || !ownsActivity(member, pendingEvent, source) ||
          !event || !ownsActivity(member, event, owner)) return;
      pendingEvent = undefined;
    }
    if (!member.synsem.valence.site?.actionOwner ||
        selectedActionOrigin(member.synsem.valence.site.actionOwner) !== owner) return;
    if (prefix && member.synsem.head.method?.headClass === "procedure") {
      pending = member;
      continue;
    }
    members.push(member);
    owners.push(owner);
  }
  if (!alternative && !run || !additive && initial === preparation && !timed || pending || timed && !support) return;
  const body = joinLinkedOperands(members, i => markers[i].synsem.cont.coordinationMarker!.coordination === "conjunction"
    ? "coordination" : undefined, (a, i, b) => attach(a, markers[i - 1], b));
  let root = body && attach(initial, edge, body);
  if (root && support) {
    if (timed && terminal) support = UTTERANCE_RULE.combine(context, support, terminal);
    root = support && attach(root, separator, support);
  }
  if (root && course) root = UTTERANCE_RULE.combine(context, root, course);
  const value = root?.synsem.cont.utterance;
  if (!root || root.warnings?.length || root.span.end !== context.limit || root.consumedTokenIndices.length !== context.limit ||
      !value || value.pending || (run ? !run.terminal.owns(root) : value.adjuncts?.length) || value.links.length !== value.members.length - 1 ||
      value.members[0].synsem.head.dose?.actionBinding?.argument !== binding.argument ||
      value.members.length !== owners.length + (support ? 2 : 1) ||
      (run ? !coordinatedPreparation(root) : !recipientScope(root))) return;
  if (course) {
    const duration = course.synsem.head.schedule!;
    for (const { synsem } of value.members) {
      const actual = synsem.head.schedule;
      if (!actual || actual.duration !== duration.duration || actual.durationUnit !== duration.durationUnit ||
          !actual.sourceRanges?.some(r => r.start === course!.tokens[0].sourceStart &&
            r.end === course!.tokens[course!.tokens.length - 1].sourceEnd)) return;
    }
  }
  if (!entrance && !support && compoundRecipientOrigin(value.members[1]) !== spans[1].owner) return;
  for (let i = 0; i < owners.length; i++) {
    const member = value.members[i + 1], source = member.synsem.valence.site?.actionOwner;
    if (member.allowance || !source || selectedActionOrigin(source) !== owners[i]) return;
    if (run) {
      if (member.choice) return;
      continue;
    }
    if (!member.choice || member.choice.nested) return;
    if (i) {
      const prior = value.members[i].choice!;
      if (prior.groupId !== member.choice.groupId || (prior.branchId === member.choice.branchId) !==
          (markers[i - 1].synsem.cont.coordinationMarker!.coordination === "conjunction")) return;
    }
  }
  return root;
}

/** An Action can already name its last Event in its lexical frame.
 * Recover the same pair of signed daughters used when the Event occurs
 * outside that frame. Both analyses must own the same argument. */
function selectedArgumentEvent(context: HpsgClauseContext, starts: LexicalBoundaries, arg: SignedArgumentSpan) {
  const action = arg.owner;
  if (!action) return;
  const time = action.args.find(a => a.role === AdviceArgumentRole.Time && a.span?.end === action.span.end);
  if (!time?.span || !time.relation ||
      action.args.some(a => a !== time && a.role === AdviceArgumentRole.Time)) return;
  let event: HpsgSign | undefined;
  for (const { sign: head } of starts[arg.start] ?? []) {
    if (!head || head.span.end >= arg.end || head.synsem.head.method?.headClass !== "procedure" ||
        head.synsem.head.dose || head.synsem.head.schedule ||
        !selectedActionOwnsMethod(action, head.synsem.head.method) ||
        head.synsem.valence.instructionActions?.length !== 1 ||
        selectedActionOrigin(head.synsem.valence.instructionActions[0]) !== action) continue;
    for (const { sign } of starts[head.span.end] ?? []) {
      if (!sign || sign.type !== "event-complement-phrase" || sign.span.end !== arg.end ||
          sign.synsem.cont.eventSelections?.length !== 1) continue;
      const choice = sign.synsem.cont.eventSelections[0];
      if (choice.owner || choice.kind !== "complement" || choice.daughters.length !== 1) continue;
      const daughter = choice.daughters[0];
      if (daughter.relation !== time.relation || context.tokens[daughter.nominal.start]?.sourceStart !== time.span.start ||
          context.tokens[daughter.nominal.end - 1]?.sourceEnd !== time.span.end) continue;
      if (event && event !== sign) return;
      event = sign;
    }
  }
  return event;
}

/** Project each independent Action and its selected Event as one
 * local dependency, including a nominal shared with its lexical frame. */
function coordinatedActivities(context: HpsgClauseContext, starts: LexicalBoundaries) {
  if (!starts[0]?.some(d => d.sign?.synsem.head.method)) return;
  const inputs = signedArguments(context, starts, context.limit);
  if (!inputs || inputs.length < 2) return;
  const spans: SignedArgumentSpan[] = [];
  for (let i = 0; i < inputs.length;) {
    const arg = inputs[i++], action = arg.owner;
    if (!action || action.force !== AdviceForce.Sequence || action.polarity || action.modality) return;
    const previous = spans[spans.length - 1];
    if (!previous && arg.start !== 0) return;
    if (previous && previous.end !== arg.start && !starts[previous.end]?.some(d => d.sign?.type === "connector-sign" &&
        d.sign.span.end === arg.start && (d.sign.synsem.cont.coordinationMarker?.coordination === "conjunction" ||
          terminalDelimiter(d.sign) || previous.selectedBy && (d.sign.synsem.cont.coordinationMarker?.coordination === "disjunction" ||
            d.sign.synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Then)))) return;
    const time = inputs[i];
    if (time?.event) {
      if (!action.args.some(a => a.role === AdviceArgumentRole.Site && a.span?.end === action.span.end) ||
          !starts[arg.start]?.some(d => d.sign?.synsem.head.method &&
            selectedActionOwnsMethod(action, d.sign.synsem.head.method)) ||
          arg.end !== time.start || localActivity(starts, time.start)?.phrase !== time.event) return;
      spans.push(arg, time);
      i++;
    } else {
      const event = selectedArgumentEvent(context, starts, arg);
      if (!event) return;
      spans.push({ start: arg.start, end: event.span.start, owner: action },
        { start: event.span.start, end: event.span.end, event, selectedBy: action });
    }
  }
  if (spans.length < 4) return;
  const end = spans[spans.length - 1].end;
  if (end === context.limit || starts[end]?.some(d =>
      d.sign?.span.end === context.limit && terminalDelimiter(d.sign))) return spans;
}

function localActivity(starts: LexicalBoundaries, start: number) {
  const row = starts[start];
  const head = row?.find(({ sign }) => sign?.type === "event-head-sign")?.sign;
  const phrase = row?.find(({ sign }) => sign?.type === "event-complement-phrase")?.sign;
  const value = selectedActivity(head, phrase);
  if (value?.nominal.temporalActivity && value.event.timing && !value.event.owner) return value;
}

function separateOvertArgumentOwners(context: HpsgClauseContext, starts: LexicalBoundaries,
  joint?: "choice" | "additive", nativeScopeConsumption = false) {
  const inventory = prepareInstructionCandidates(context).actions;
  if (inventory.length < 2) return;
  const { tokens, limit } = context;
  const nominal = (frame: AdviceFrame, direct = false) => {
    if (frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence) return;
    let port: AdviceFrame["args"][number] | undefined;
    for (const arg of frame.args) {
      if (arg.role !== AdviceArgumentRole.Site && arg.role !== AdviceArgumentRole.Destination &&
          arg.role !== AdviceArgumentRole.Object) continue;
      if (!arg.span || !(arg.coding?.code || arg.conceptId) || port ||
          !arg.relation && !(direct && arg.role === AdviceArgumentRole.Site)) return;
      port = arg;
    }
    return port?.span ? port : undefined;
  };
  let precedingNominal = -1;
  for (let i = 0; i < inventory.length; i++) {
    const b = selectedActionOrigin(inventory[i].frame), second = nominal(b, joint === "choice");
    if (!second) continue;
    const leftIndex = precedingNominal;
    if (second.relation) precedingNominal = i;
    if (leftIndex < 0) continue;
    const a = selectedActionOrigin(inventory[leftIndex].frame), first = nominal(a);
    if (a === b || !first?.span || !second?.span || first.role !== second.role ||
        second.relation && first.relation !== second.relation || a.span.end >= b.span.start ||
        equalStructuredValues(first.coding, second.coding) && first.conceptId === second.conceptId) continue;
    const left = tokenSpanForSource(context, a.span), right = tokenSpanForSource(context, b.span);
    if (!left || !right || (joint && !left.start) || right.start >= limit || left.end >= right.start) continue;
    const terminals: HpsgSign[] = [];
    let boundary = left.end;
    // Follow the actual local Event daughters to the coordinating
    // source boundary; do not equate a matched word with an owned scope.
    if (boundary < right.start - 1) {
      for (const { sign } of starts[boundary] ?? []) {
        if (sign?.synsem.cont.eventSyntax?.kind === "phrase" && sign.span.end === right.start - 1)
          terminals.push(sign);
      }
      if (terminals.length) boundary = right.start - 1;
    }
    if (leftIndex !== i - 1) {
      if (!terminals.length) continue;
      const start = tokens[left.end].sourceStart, end = tokens[boundary - 1].sourceEnd;
      let observed = true;
      // An event's nominal can also be a bare directive lexical view.
      // Keep it as an observable alternative, but the selected local
      // bridge may carry that source without a separate directive.
      for (let skipped = leftIndex + 1; skipped < i; skipped++) {
        const frame = inventory[skipped].frame, span = tokenSpanForSource(context, frame.span);
        if (!span || frame.span.start < start || frame.span.end > end || frame.args.length ||
            frame.polarity || frame.modality || !starts[span.start]?.some(({sign}) =>
              sign?.span.end === span.end && sign.synsem.cont.eventSyntax?.kind === "nominal")) {
          observed = false;
          break;
        }
      }
      if (!observed) continue;
    }
    const marker = starts[boundary]?.find(({ sign }) => sign?.type === "connector-sign" &&
      sign.span.end === right.start &&
      (sign.synsem.cont.coordinationMarker?.coordination === "conjunction" ||
       sign.synsem.cont.coordinationMarker?.coordination === "disjunction") &&
      !sign.synsem.cont.coordinationMarker.implicit)?.sign;
    if (!marker || selectedActionOrigin(independentSuccessor(starts, marker, true) ?? a) !== b) continue;
    // A direct object can fill the alternative Site when an independent
    // administration Method selects it. A procedural directive by itself
    // can still join the preceding member and cannot certify that cut.
    const alternative = marker.synsem.cont.coordinationMarker?.coordination === "disjunction";
    if (!second.relation && (!alternative || !projectsAdministrationSite(starts, right.start, b))) continue;
    // Crossing lexical coverage is a genuine observer: it can bind the
    // boundary as an internal argument rather than this conjunction.
    let crossing = false;
    for (let start = left.start; start < marker.span.start && !crossing; start++) {
      for (const { sign } of starts[start] ?? []) {
        if (!sign || sign.span.end <= marker.span.start) continue;
        const {head, valence, cont, nonlocal} = sign.synsem;
        // Raw text covering the Event and connector can also span the
        // direct object. It has no grammatical port. The selected root
        // must still prove the typed Event and both original arguments.
        if (terminals.length && start === left.end &&
            (sign.span.end === marker.span.end || !second.relation && sign.span.end >= right.end) &&
            sign.type === "instruction-sign" && valence.patientInstruction?.text &&
            Object.keys(valence).every(k => k === "patientInstruction") &&
            Object.keys(valence.patientInstruction).every(k => k === "text") &&
            Object.keys(head).length === 0 && Object.keys(cont).every(k => k === "clauseKind") &&
            !nonlocal?.scopeRequirements?.length && !sign.warnings?.length) continue;
        crossing = true;
        break;
      }
    }
    if (crossing) continue;
    const cut = marker.span.start, body = marker.span.end;
    // The joint chart needs the same link as its recipient rank.
    // Separately measured applications can be additive siblings.
    // An alternative still has to share the prepared Amount.
    if (joint && ((joint === "choice") !== alternative || alternative && (
        a.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity) ||
        b.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)))) return;
    let closureStart = left.start;
    let precedingSite = false;
    let timedSite = false;
    // An earlier explicit conjunction may be a real observer of the
    // later conjunction or disjunction. Track its actual contributing
    // head across selected local arguments in either case.
    const priorLink = starts[left.start - 1]?.find(({ sign }) => sign?.type === "connector-sign" &&
      sign.span.end === left.start && sign.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
      !sign.synsem.cont.coordinationMarker.implicit)?.sign;
    if (priorLink) for (let j = leftIndex - 1; j >= 0; j--) {
      const owner = selectedActionOrigin(inventory[j].frame);
      if (owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality) break;
      if (!owner.args.length || !owner.args.some(arg => arg.span)) continue;
      const actual = tokenSpanForSource(context, owner.span);
      if (!actual || actual.end > priorLink.span.start) break;
      let reach = actual.end;
      for (let pos = reach; pos < priorLink.span.start && pos <= reach; pos++) {
        for (const { sign } of starts[pos] ?? []) {
          if (sign?.synsem.cont.eventSyntax?.kind === "phrase" &&
              sign.span.end <= priorLink.span.start && sign.span.end > reach) reach = sign.span.end;
        }
      }
      if (reach === priorLink.span.start) {
        closureStart = actual.start;
        const site = owner.args.find(arg => arg.role === AdviceArgumentRole.Site);
        precedingSite = !!site;
        // An earlier Site with its own Event ends at the overt link.
        // Distinct subsequent Sites whose lexical governors end at the
        // Site can assemble their choice independently. Keep a governor
        // that already incorporates a following argument in competition.
        if (site?.span?.end === owner.span.end && actual.end < reach && alternative &&
            first.role === AdviceArgumentRole.Site &&
            a.span.end === first.span.end && b.span.end === second.span.end)
          timedSite = localActivity(starts, actual.end)?.phrase.span.end === reach;
      }
      break;
    }
    const matches = (live: AdviceFrame | undefined, original: AdviceFrame, argument: AdviceFrame["args"][number]) =>
      !!live && selectedActionOrigin(live) === original &&
      live.args.some(candidate => candidate.role === argument.role && candidate.relation === argument.relation &&
        candidate.span?.start === argument.span?.start && candidate.span?.end === argument.span?.end &&
        equalStructuredValues(candidate.coding, argument.coding) && candidate.conceptId === argument.conceptId);
    const linkedOwners: { frame: AdviceFrame; argument: AdviceFrame["args"][number]; marker: HpsgSign }[] = [];
    {
      let previous = b;
      for (let k = i + 1; k < inventory.length; k++) {
        const frame = selectedActionOrigin(inventory[k].frame), argument = nominal(frame);
        if (!argument) continue;
        if (argument.role !== second.role || argument.relation !== second.relation || frame.span.start <= previous.span.end) break;
        const source = tokenSpanForSource(context, frame.span);
        if (!source?.start) break;
        let link: HpsgSign | undefined;
        for (const {sign} of starts[source.start - 1] ?? []) {
          const coordinator = sign?.synsem.cont.coordinationMarker;
          if (sign?.type !== "connector-sign" || sign.span.end !== source.start ||
              !coordinator || coordinator.coordination !== marker.synsem.cont.coordinationMarker?.coordination || coordinator.implicit) continue;
          if (link && link !== sign) { link = undefined; break; }
          link = sign;
        }
        if (!link || selectedActionOrigin(independentSuccessor(starts, link, true) ?? a) !== frame) break;
        if (!alternative) {
          // A lexical sign spanning the next relation can be an observer.
          // Only close the products of explicitly separate signed owners.
          const prior = tokenSpanForSource(context, previous.span);
          if (!prior || prior.end !== link.span.start) break;
          let crosses = false;
          for (let start = prior.start; start < link.span.start && !crosses; start++)
            for (const { sign } of starts[start] ?? []) {
              if (sign && sign.span.end > link.span.start) {
                crosses = true;
                break;
              }
            }
          if (crosses) break;
        }
        linkedOwners.push({ frame, argument, marker: link });
        previous = frame;
      }
    }
    // An implicit connective can mark the entire choice as the
    // recipient of a shared preparation, outside either branch.
    const opening = alternative && starts[closureStart - 1]?.some(({ sign }) =>
      sign?.type === "connector-sign" && sign.span.end === closureStart &&
      sign.synsem.cont.coordinationMarker?.implicit) ? closureStart - 1 : closureStart;
    const kind = alternative ? "alternative" : "coordination";
    // At the highest parallel choice rank the first selected Site
    // starts its own member. Its incoming overt conjunction must
    // survive independently of the link between the two alternatives.
    // An earlier coordination can itself open a member in the group.
    const terminalOwner = linkedOwners.length ? linkedOwners[linkedOwners.length - 1].frame : b;
    const boundaryAfter = tokenSpanForSource(context, terminalOwner.span)?.end;
    const outerChoice = !joint && (alternative ? { sign: marker } : boundaryAfter !== undefined &&
      starts[boundaryAfter]?.find(({ sign }) => {
        if (sign?.type !== "connector-sign" ||
            sign.synsem.cont.coordinationMarker?.coordination !== "disjunction" ||
            sign.synsem.cont.coordinationMarker.implicit) return false;
        const successor = independentSuccessor(starts, sign, true);
        const argument = successor && nominal(successor);
        return argument?.role === first.role && argument.relation === first.relation;
      }));
    // The signed additive preparation also needs the link to the first
    // Site. A conjunction inside a choice can still belong to that branch.
    const independentEntrance = joint
      ? (alternative || joint === "additive") && context.clinicalCache.explicitConjunction : outerChoice;
    let incoming = independentEntrance && (!precedingSite || timedSite) && first.role === AdviceArgumentRole.Site &&
      closureStart < left.start ? priorLink : undefined;
    for (let i = 0; incoming && i < incoming.span.start; i++) {
      if (starts[i]?.some(({ sign }) => sign?.synsem.cont.coordinationMarker &&
          !sign.synsem.cont.coordinationMarker.implicit)) incoming = undefined;
    }
    const entrance = precedingSite ? undefined : incoming;
    const independentLink = timedSite ? incoming?.span.start : undefined;
    // With another overt coordination to the left, the timed Action
    // may itself be part of a branch. Its local projections can still
    // consume the conjunction. A separate outer prefix needs the
    // completed choice or the completed first alternative.
    const enclosed = timedSite && alternative && !incoming ? priorLink?.span.start : undefined;
    // A selected accompaniment may belong to the preceding Action
    // directly, or sit inside that Action's temporal complement. In
    // either reading the whole member ends at the incoming marker.
    function precedingComplement(root: HpsgSign) {
      if (!entrance || !alternative) return false;
      const last = entrance.span.start - 1, end = tokens[last].sourceEnd;
      return root.synsem.cont.utterance?.members.some(member => {
        const owner = member.synsem.valence.site?.actionOwner;
        if (!member.choice || !owner || member.sourceRange.end !== end) return false;
        return member.synsem.cont.eventSelections?.some(e => {
          if (!e.owner || selectedActionOrigin(e.owner) !== selectedActionOrigin(owner) ||
              e.source.end !== end || e.source.start < member.sourceRange.start) return false;
          if (e.daughters.some(part => part.relation === AdviceRelation.With)) return true;
          if (!e.owner.args.some(arg => arg.role === AdviceArgumentRole.Time &&
              arg.span?.start === e.source.start && arg.span.end === end)) return false;
          for (let at = last; at && tokens[at].sourceStart > e.source.start; at--) {
            if (starts[at]?.some(({ sign }) => {
              const syntax = sign?.synsem.cont.eventSyntax;
              return syntax?.kind === "head" && syntax.heads.some(h => h.relation === AdviceRelation.With);
            })) return true;
          }
          return false;
        });
      });
    }
    function incident(first: HpsgSign, second: HpsgSign, link: HpsgSign) {
      return retainsMemberLink(context, first, second, link, link === entrance ? "coordination" : kind);
    }
    // Two distinct temporal relations select their own Activity
    // daughters. Keep the pending second branch available for local
    // extension before multiplying it by the first member's readings.
    const firstEvent = joint && alternative && terminals.length ? localActivity(starts, left.end) : undefined;
    const lastEvent = firstEvent && !linkedOwners.length ? localActivity(starts, right.end) : undefined;
    // An independently signed course can follow both local Activities.
    // Keep the duration available to the whole choice and join the
    // alternatives only after the second head has selected its own Event.
    const course = lastEvent && starts[lastEvent.phrase.span.end]?.some(({ sign }) => {
      if (sign?.type !== "schedule-sign" || sign.span.end !== limit || sign.warnings?.length ||
          !sign.synsem.head.schedule?.duration || !sign.synsem.head.schedule.durationUnit) return false;
      const ranges = sign.synsem.valence.temporal?.durations;
      return ranges?.length === 1 && ranges[0].kind === "duration" && ranges[0].introducer &&
        ranges[0].sourceRange.start === tokens[sign.span.start].sourceStart &&
        ranges[0].sourceRange.end === tokens[limit - 1].sourceEnd;
    });
    const localEnd = firstEvent && lastEvent && (lastEvent.phrase.span.end === limit || course) &&
      firstEvent.phrase.span.end === cut &&
      firstEvent.event.daughters[0].relation !== lastEvent.event.daughters[0].relation
      ? lastEvent.phrase.span.end : undefined;
    const choiceByOrigin = alternative && linkedOwners.length
      ? new Map(linkedOwners.map((branch, index) => [branch.frame, index]))
      : undefined;
    const direct = !joint && !left.start && first.role === AdviceArgumentRole.Site && !!outerChoice;
    if (!left.start && !direct) continue;
    if (!joint && (entrance || direct)) {
      const connector = entrance;
      const support = independentSupportTime(context, starts, right.end, true);
      const frontierEnd = support?.first ?? limit;
      // With no separate Method observer, the last signed local port
      // can close through its actual Event argument or a delimiter.
      // This is the same incidence request without an external consumer.
      let localTerminal = false;
      if (!support && !direct) {
        let next = right.end;
        for (const { frame } of inventory) {
          const owner = selectedActionOrigin(frame), argument = nominal(owner);
          if (argument?.role !== first.role || argument.relation !== first.relation) continue;
          const extent = tokenSpanForSource(context, owner.span);
          if (extent && extent.end > next) next = extent.end;
        }
        const ends = (at: number) => at === limit || starts[at]?.some(({ sign }) =>
          sign?.type === "connector-sign" && sign.span.end === limit &&
          !sign.synsem.cont.coordinationMarker && !sign.synsem.valence.instructionCondition);
        localTerminal = !!ends(next);
        if (!localTerminal) for (const { sign } of starts[next] ?? []) {
          if (sign?.span.start !== next || !ends(sign.span.end) || sign.synsem.head.dose ||
              sign.synsem.head.method || sign.synsem.valence.instructionCondition ||
              sign.synsem.nonlocal?.scopeRequirements?.length) continue;
          const events = sign.synsem.cont.eventSelections;
          if (events?.length === 1 && !events[0].owner && !events[0].condition &&
              events[0].end === sign.span.end && (events[0].representation === "schedule" ||
                events[0].representation === "instruction" && sign.synsem.cont.eventSyntax?.kind === "phrase" &&
                events[0].daughters.length === 1 &&
                (events[0].daughters[0].relation === "before" || events[0].daughters[0].relation === "after") &&
                events[0].daughters[0].nominal.kind === "activity")) {
            localTerminal = true;
            break;
          }
        }
      }
      const signedExterior = direct || !!support || localTerminal;

      // The actual connective chain before the first disjunction can
      // carry a selected choice, but cannot introduce its missing alias.
      const firstChoice = outerChoice && outerChoice.sign && independentSuccessor(starts, outerChoice.sign, true);
      const choiceEnd = firstChoice ? tokenSpanForSource(context, firstChoice.span)?.end : undefined;
      // An open alternative farther right may still assign the alias of
      // a complete local constituent. Close that dependency only when
      // every later overt choice has a unique signed recipient extent.
      let latestChoiceEnd = choiceEnd;
      const branchEdges: { start: number; end: number }[] = [];
      if (signedExterior && outerChoice && outerChoice.sign) {
        branchEdges.push(outerChoice.sign.span);
        for (let at = outerChoice.sign.span.end; latestChoiceEnd !== undefined && at < frontierEnd; at++) {
          let candidate: HpsgSign | undefined;
          for (const { sign } of starts[at] ?? []) {
            if (!sign || sign.type !== "connector-sign") continue;
            if (sign.synsem.valence.instructionCondition?.alternative ||
                sign.synsem.cont.coordinationMarker?.implicit && sign.synsem.cont.coordinationMarker.coordination === "disjunction") {
              latestChoiceEnd = undefined;
              break;
            }
            if (sign.synsem.cont.coordinationMarker?.coordination !== "disjunction") continue;
            if (candidate && candidate !== sign) { latestChoiceEnd = undefined; break; }
            candidate = sign;
          }
          if (!candidate || latestChoiceEnd === undefined) continue;
          const actor = independentSuccessor(starts, candidate, true);
          const port = actor && nominal(actor);
          if (!port || port.role !== first.role || port.relation !== first.relation) {
            latestChoiceEnd = undefined;
            break;
          }
          branchEdges.push(candidate.span);
          latestChoiceEnd = tokenSpanForSource(context, actor!.span)?.end;
        }
      }
      const localBranch = signedExterior && latestChoiceEnd !== undefined
        ? signedBranchScopeFrontier(branchEdges, frontierEnd) : undefined;

      const entrances = new Map<number, HpsgSign>();
      const bodies = new Set<number>();
      if (signedExterior) {
        if (connector) {
          entrances.set(connector.span.start, connector);
          bodies.add(connector.span.end);
        }
        entrances.set(marker.span.start, marker);
        bodies.add(marker.span.end);
        for (const owner of linkedOwners) {
          const link = owner.marker;
          entrances.set(link.span.start, link);
          bodies.add(link.span.end);
        }
      }
      // A closed typed port records its own selected local Action, not
      // merely an occurrence of the Action in another recipient's payload.
      const originPorts = signedExterior && latestChoiceEnd !== undefined ? new Set<AdviceFrame>() : undefined;
      if (originPorts) for (const { frame } of inventory) {
        const selected = selectedActionOrigin(frame);
        const act = nominal(selected);
        if (act?.role === first.role && act.relation === first.relation &&
            selected.span.start >= a.span.start && selected.span.end <= (tokens[frontierEnd]?.sourceStart ?? tokens[limit - 1].sourceEnd))
          originPorts.add(selected);
      }
      const incidence = originPorts && originPorts.size >= 2
        ? closedOwnerIncidence<HpsgUtterance["members"][number], AdviceFrame, AdviceFrame>(originPorts,
            selectedActionOrigin,
            member => {
              const owner = member.synsem.valence.site?.actionOwner;
              return owner && selectedActionOrigin(owner);
            },
            // Native branch extension may preserve or add a choice
            // layer; it cannot delete a selected recipient's nesting.
            member => !direct && Boolean(member.choice?.nested))
        : undefined;
      function projectsSignedPorts(synsem: HpsgSynsem): boolean {
        if (!incidence) return true;
        const members = synsem.cont.utterance?.members;
        if (!members) return incidence.admits(undefined, synsem.valence.instructionActions);
        for (const member of members)
          if (!incidence.admits(member, member.synsem.valence.instructionActions)) return false;
        return true;
      }
      const extents: { start: number; end: number }[] = [];
      if (incidence) for (const owner of originPorts!) {
        const extent = tokenSpanForSource(context, owner.span);
        if (!extent) { extents.length = 0; break; }
        extents.push(extent);
      }
      const nativePortSpan = signedExterior ? signedPrefixSpanFrontier(limit, connector?.span.end ?? 0, frontierEnd, extents) : undefined;
      // The fixed native continuation can still observe a selected
      // outer group, branch, or its Action/Time value. Those remain in
      // the comparison. Only buried histories of this ranked projection
      // are equivalent for the next bare connective transfer.
      function closedAliasFrontier(): boolean {
        if (!nativeScopeConsumption || !direct || !incidence || !nativePortSpan || !extents.length || extents[0].start) return false;
        for (let i = 1; i < extents.length; i++) {
          const prior = extents[i - 1], next = extents[i];
          let marker: HpsgSign | undefined;
          for (const { sign } of starts[prior.end] ?? []) {
            if (!sign || sign.type !== "connector-sign") continue;
            const edge = sign.synsem.cont.coordinationMarker;
            if (marker || !edge || edge.implicit || sign.span.end !== next.start ||
                sign.synsem.valence.instructionCondition) return false;
            marker = sign;
          }
          if (!marker) return false;
        }
        const end = extents[extents.length - 1].end;
        if (end === limit) return true;
        for (const { sign } of starts[end] ?? []) {
          if (sign?.span.end !== limit || sign.synsem.cont.eventSyntax?.kind !== "phrase" ||
              sign.synsem.nonlocal?.scopeRequirements?.length || sign.synsem.head.dose ||
              sign.synsem.head.method || sign.synsem.valence.instructionCondition) continue;
          const event = sign.synsem.cont.eventSelections?.[0];
          if (event && !event.condition && !event.owner && event.daughters.length === 1 &&
              event.daughters[0].nominal.kind === "activity" &&
              (event.daughters[0].relation === "before" || event.daughters[0].relation === "after")) return true;
        }
        return false;
      }
      const choicePresence = { groupId: "", branchId: "" };
      const seenPrefix = closedAliasFrontier() ? rankedInterfaceWitnesses("utterance-phrase", prefixProjection) : undefined;
      function prefixProjection(source: HpsgSynsem) {
        const value = source.cont.utterance;
        if (!value || value.pending || value.adjuncts?.length || value.mealPattern || value.members.length < 2 ||
            value.links.some(edge => edge.condition || edge.implicit || edge.phaseBoundary ||
              edge.kind !== "coordination" && edge.kind !== "alternative")) return undefined;
        const members: HpsgUtteranceMember[] = [];
        for (const member of value.members) {
          if (member.allowance || member.administrationGroup || member.daughters ||
              member.synsem.cont.clinicalAdjunct || member.synsem.cont.guard ||
              member.synsem.valence.instructionCondition || member.synsem.valence.prn ||
              member.synsem.valence.instructionWithholding?.some(w => !w.requiresNegation || !!w.frame.polarity) ||
              member.synsem.valence.instructionReferences?.length ||
              member.synsem.cont.scopedAdministrations?.length || member.synsem.nonlocal?.scopeRequirements?.length ||
              member.synsem.head.dose || member.synsem.head.schedule ||
              member.synsem.cont.eventSelections?.length) return undefined;
          const choice = member.choice;
          // Under the actual closed bare-connector frontier neither
          // operand can select an earlier branch by name. Preserve
          // branch presence; the real original choice stays on the
          // materialized representative for its native output.
          members.push(choice ? { ...member, choice: choicePresence } : member);
        }
        return { ...source, cont: { ...source.cont, utterance: { ...value, members } } };
      }
      function choiceSupport(synsem: HpsgSynsem, withSupport: boolean): boolean {
        const body = synsem.cont.utterance;
        if (!body) return true;
        const last = body.members.length - 1, terminal = body.members[last];
        const firstChoice = body.members[0]?.choice;
        if (!firstChoice || withSupport && (last < 2 || terminal.choice || !terminal.synsem.head.method?.supportVerb ||
            !terminal.synsem.head.schedule)) return false;
        const recipients = withSupport ? last : last + 1;
        for (let i = 0; i < recipients; i++) {
          const choice = body.members[i].choice;
          if (!choice || choice.nested || choice.groupId !== firstChoice.groupId) return false;
        }
        return true;
      }
      return {
        secondStart: right.start, after: right.end,
        requiresRank: !direct,
        admits: (start: number, end: number) => (localBranch?.(start, end) || nativePortSpan?.(start, end) !== false) &&
          !support?.overlapsUnclosed(start, end),
        admitsMother(type: HpsgSign["type"], start: number, end: number, synsem: HpsgSynsem,
          score: number, evidence: number) {
          if (!signedExterior) return true;
          if (!projectsSignedPorts(synsem)) return false;
          if (direct) return start !== 0 || type !== "utterance-phrase" || end >= frontierEnd ||
            !seenPrefix?.(starts[0], end, synsem, score, evidence);
          if (localBranch?.(start, end)) return true;
          if (!start && choiceEnd !== undefined && end >= choiceEnd && end < frontierEnd &&
              type === "utterance-phrase") return recipientScope({ synsem }) && coordinatedPreparation({ synsem }, true) === 1;
          const closedChoiceExtent = latestChoiceEnd !== undefined && end >= latestChoiceEnd && end < frontierEnd;
          if (!closedChoiceExtent && end !== limit && end !== frontierEnd) return true;
          const withSupport = !!support && end === limit;
          if (!start && type === "utterance-phrase")
            return recipientScope({ synsem }) && coordinatedPreparation({ synsem }, true) === (withSupport ? 2 : 1);
          if (bodies.has(start) && type === "utterance-phrase") return choiceSupport(synsem, withSupport);
          const entry = entrances.get(start);
          if (!entry || type !== "utterance-coordination-tail") return true;
          const pending = synsem.cont.utterance?.pending;
          if (pending?.kind !== "coordination" || pending.implicit || pending.condition ||
              pending.sourceRange.start !== tokens[entry.span.start].sourceStart ||
              pending.sourceRange.end !== tokens[entry.span.end - 1].sourceEnd) return true;
          return choiceSupport(synsem, withSupport);
        },
        admitsDaughters(left: HpsgSign, right: HpsgSign) {
          if (connector && !incident(left, right, connector) || support?.overlapsUnclosed(left.span.start, right.span.end)) return false;
          if (support && right.span.end === limit && left.synsem.cont.utterance && !left.synsem.cont.utterance.pending) {
            const pending = right.synsem.cont.utterance?.pending;
            // An unconditional alternative projects its choice over its
            // complete right member list. It cannot consume the separate
            // terminal owner and still satisfy this native scope demand.
            if (pending?.kind === "alternative" && !pending.implicit && !pending.condition &&
                support.hasSelectedHead(right)) return false;
          }
          if (support && latestChoiceEnd !== undefined && right.span.end >= latestChoiceEnd &&
              !localBranch?.(left.span.start, right.span.end) &&
              (!left.span.start || bodies.has(left.span.start))) {
            const rightBody = right.synsem.cont.utterance, pending = rightBody?.pending;
            if (pending?.kind === "coordination" && !pending.implicit && !pending.condition &&
                rightBody?.members[0]?.choice) {
              const leftBody = left.synsem.cont.utterance;
              // An AND can transport an existing choice alias, but it
              // cannot introduce one on a separate signed recipient.
              // The certified exterior leaves no later OR that can
              // establish that missing alias.
              if (leftBody) {
                for (const member of leftBody.members)
                  if (!member.choice && member.synsem.valence.site?.actionOwner &&
                      !member.synsem.head.dose?.actionBinding?.preparation) return false;
              } else if (left.synsem.valence.site?.actionOwner && !left.synsem.head.dose?.actionBinding?.preparation) return false;
            }
          }
          // With a signed body to the left, the terminal Time belongs to
          // the independent right member. A flat procedural modifier can
          // carry its words but no selected Method for that member.
          return !support || right.span.start !== support.first || right.span.end !== limit ||
            !left.synsem.cont.utterance || support.hasSelectedHead(right);
        },
        owns(root: HpsgSign) {
          // The established clinical comparator gives this maximum only
          // when the independently timed support remains its own member.
          if (direct) {
            const value = root.synsem.cont.utterance;
            if (!incidence || !value || value.pending || !incidence.covers(value.members) ||
                value.members.length !== originPorts!.size || value.links.length !== value.members.length - 1)
              return false;
            let hasAlternative = false;
            for (let i = 1; i < value.members.length; i++) {
              const edge = value.links[i - 1];
              const a = value.members[i - 1].choice, b = value.members[i].choice;
              if (edge.kind === "alternative") {
                if (!a || !b || !sharesDisjointScope(a, b)) return false;
                hasAlternative = true;
              } else if (edge.kind !== "coordination") return false;
              const expected = edge.kind;
              const token = tokenSpanForSource(context, edge.sourceRange);
              if (edge.implicit || edge.condition || edge.from !== i - 1 || edge.to !== i || !token) return false;
              const found = starts[token.start]?.some(({ sign }) => sign?.type === "connector-sign" &&
                sign.span.end === token.end && !sign.synsem.cont.coordinationMarker?.implicit &&
                sign.synsem.cont.coordinationMarker?.coordination === (expected === "coordination" ? "conjunction" : "disjunction"));
              if (!found) return false;
            }
            return hasAlternative;
          }
          if (!recipientScope(root) || coordinatedPreparation(root, true) !== (support ? 2 : 1) &&
              (support || !precedingComplement(root))) return false;
          return !incidence || incidence.covers(root.synsem.cont.utterance!.members);
        }
      };
    }
    // The selected final Event can observe the whole additive group.
    // It does not require every interior subspan to reconstruct the
    // same closed recipients in advance of that signed observer.
    const trailingEvent = !joint && !alternative && boundaryAfter !== undefined
      ? localActivity(starts, boundaryAfter) : undefined;
    const observedEnd = trailingEvent?.phrase.span.end;
    const trailingBoundary = observedEnd === undefined ? undefined : soleSequenceLink(starts[observedEnd]);
    const terminal = observedEnd !== undefined && (observedEnd === limit ||
      trailingBoundary?.span.end === limit && terminalDelimiter(trailingBoundary));
    const outgoing = observedEnd === undefined ? undefined : independentSupportTime(context, starts, observedEnd, true);
    const next = trailingBoundary && independentSuccessor(starts, trailingBoundary, true, true);
    const bare = next && !next.args.length && !next.modality && !next.polarity &&
      starts[trailingBoundary!.span.end]?.some(({ sign }) => {
        const method = sign?.synsem.head.method;
        return method?.supportVerb && !method.applicationVerb && !method.doseReference &&
          selectedActionOwnsMethod(selectedActionOrigin(next), method);
      });
    const signedPorts = (terminal || outgoing || bare) && canPlanNativeUnification(context.deps) ? [left, right] : undefined;
    if (signedPorts) for (const branch of linkedOwners) {
      const extent = tokenSpanForSource(context, branch.frame.span);
      if (!extent) { signedPorts.length = 0; break; }
      signedPorts.push(extent);
    }
    const localFrontier = signedPorts?.length && trailingEvent
      ? signedPrefixSpanFrontier(limit, left.start, trailingEvent.phrase.span.start, signedPorts) : undefined;
    // Independently headed recipients can select their own Activity.
    // Preserve the links and both actual Event daughters. This is an
    // interval proof only: the chart must still satisfy the signed
    // postings and validate the completed recipient scope.
    const local = priorLink && trailingEvent && !linkedOwners.length && terminals.length === 1 &&
      first.role === AdviceArgumentRole.Site && localActivity(starts, left.end)?.phrase;
    const partition = priorLink && local && local === terminals[0] && trailingEvent ? [
      { start: left.start, end: local.span.end, owner: a, marker: priorLink, link: "coordination" as const, time: local },
      { start: right.start, end: trailingEvent.phrase.span.end, owner: b, marker, link: "coordination" as const, time: trailingEvent.phrase }
    ] : undefined;
    const native = {
      partition,
      firstSite: joint && alternative && first.role === AdviceArgumentRole.Site
        ? { start: left.start, end: first.span.end } : undefined,
      secondStart: right.start, after: right.end,
      measuredStart: joint === "additive" && a.args.some(arg =>
        arg.role === AdviceArgumentRole.Amount && arg.quantity) ? left.start : undefined,
      // An independent incoming relation may introduce the choice as a
      // whole only after this narrower domain has released its prefix.
      deferRank: alternative && opening === closureStart && starts[opening - 1]?.some(({ sign }) =>
        sign?.type === "connector-sign" && sign.span.end === opening &&
        sign.synsem.cont.instructionRelationMarkers?.some(m => m.implicit && m.kind === AdviceRelation.Then)),
      admits(start: number, end: number) {
        // The producer for the whole source can connect the two native
        // subcharts. An interior interval cannot repeatedly clone the
        // same conjunction with different untouched prefixes.
        // The first real owner can still form the complete compound:
        // a postposed dependent may observe both recipients together.
        return localFrontier?.(start,end) !== false &&
          (!start || start >= opening || end <= body || !joint && enclosed !== undefined && end === limit);
      },
      admitsDaughters(left: HpsgSign, right: HpsgSign) {
        if (enclosed !== undefined && left.span.start < enclosed && right.span.end > enclosed &&
            (left.synsem.cont.utterance || right.synsem.cont.utterance ||
              left.type === "connector-sign" || left.span.start < closureStart)) {
          // An earlier nominal may join the complete compound at its
          // own Action boundary, before any utterance link is attached.
          const compound = left.span.end === closureStart && right.span.end === cut &&
            left.synsem.valence.site && right.synsem.valence.instructionCoordinations?.length;
          if (right.span.end < cut || left.span.end < enclosed && !compound &&
              (right.span.end < limit || left.span.start && left.type !== "connector-sign")) return false;
        }
        if (independentLink !== undefined && left.span.start && left.span.start < independentLink &&
            right.span.end > independentLink) return false;
        if (localEnd && left.span.start < cut && right.span.end > body && right.span.end < localEnd) return false;
        if (!incident(left, right, marker) || entrance && !incident(left, right, entrance)) return false;
        for (const branch of linkedOwners) if (!incident(left, right, branch.marker)) return false;
        return true;
      },
      owns(root: HpsgSign, material = false) {
        if (entrance && !coordinatedPreparation(root, alternative) &&
            !(material && precedingComplement(root))) return false;
        const value = root.synsem.cont.utterance;
        if (!value || value.pending || value.members.some(m => m.allowance || m.choice?.nested ||
          !alternative && m.choice)) return false;
        let aMember = -1, bMember = -1;
        for (let j = 0; j < value.members.length; j++) {
          const frames = value.members[j].synsem.valence.instructionActions;
          if (frames?.some(frame => matches(frame, a, first))) aMember = j;
          if (frames?.some(frame => matches(frame, b, second)) &&
              (bMember < 0 || !sharedRecipientPosition(value.members[bMember], value.members[j]))) bMember = j;
        }
        if (aMember < 0 || bMember <= aMember) return false;
        if (localEnd && !value.members[bMember].synsem.cont.eventSelections?.some(event =>
            event.owner && selectedActionOrigin(event.owner) === b &&
            event.source.start === tokens[right.end].sourceStart &&
            event.source.end === tokens[localEnd - 1].sourceEnd)) return false;
        if (terminals.length) {
          const selected = value.members[aMember].synsem;
          const sourceStart = tokens[left.end].sourceStart, sourceEnd = tokens[boundary - 1].sourceEnd;
          // This dependent alternative remains observable: the native
          // action must own its Event, rather than borrowing a different
          // member's qualifying cadence, condition or schedule.
          if (!(joint && conjunctEvent(selected, a, sourceStart, sourceEnd)) &&
              !selected.cont.eventSelections?.some(event => event.owner &&
              selectedActionOrigin(event.owner) === a && event.source.start >= sourceStart &&
              event.source.end === sourceEnd) &&
              !selected.valence.instructionActions?.some(action => selectedActionOrigin(action) === a &&
                action.args.some(arg => (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Activity) &&
                  !!arg.span && arg.span.start >= sourceStart && arg.span.end === sourceEnd))) return false;
        }
        if (!value.links.some(l => l.from === aMember && l.to === bMember &&
          l.kind === kind && !l.implicit && !l.condition &&
          l.sourceRange.start === tokens[cut].sourceStart && l.sourceRange.end === tokens[body - 1].sourceEnd)) return false;
        if (!alternative) {
          let prior = bMember;
          for (const owner of linkedOwners) {
            let next = -1;
            for (let index = prior + 1; index < value.members.length; index++) {
              if (!value.members[index].synsem.valence.instructionActions?.some(frame =>
                  matches(frame, owner.frame, owner.argument))) continue;
              if (next !== -1) return false;
              next = index;
            }
            if (next === -1 || !value.links.some(link => link.from === prior && link.to === next &&
                link.kind === kind && !link.implicit && !link.condition &&
                link.sourceRange.start === tokens[owner.marker.span.start].sourceStart &&
                link.sourceRange.end === tokens[owner.marker.span.end - 1].sourceEnd)) return false;
            prior = next;
          }
          return true;
        }
        const firstChoice = value.members[aMember].choice, secondChoice = value.members[bMember].choice;
        if (!firstChoice || !secondChoice || firstChoice.groupId !== secondChoice.groupId ||
            firstChoice.branchId === secondChoice.branchId) return false;
        // The two linked native choices are separate. A third or correlated
        // branch is still an outside observer and needs the complete chart.
        let additionalMembers: Set<number> | undefined;
        if (choiceByOrigin) {
          const selected = new Array<number>(linkedOwners.length).fill(-1);
          const branchIds = new Set([firstChoice.branchId, secondChoice.branchId]);
          for (let index = bMember + 1; index < value.members.length; index++) {
            const row = value.members[index], choice = row.choice;
            if (choice?.groupId !== firstChoice.groupId || branchIds.has(choice.branchId)) continue;
            for (const frame of row.synsem.valence.instructionActions ?? []) {
              const expected = choiceByOrigin.get(selectedActionOrigin(frame));
              if (expected === undefined || !matches(frame, linkedOwners[expected].frame,
                  linkedOwners[expected].argument)) continue;
              if (selected[expected] >= 0) return false;
              selected[expected] = index;
            }
          }
          const typedLinks = new Map<number, typeof value.links[number]>();
          for (const link of value.links) {
            if (link.kind !== "alternative" || link.implicit || link.condition) continue;
            // Multiple candidate links for the same endpoint are not a
            // unique branch interface. Leave that native choice open.
            if (typedLinks.has(link.to)) return false;
            typedLinks.set(link.to, link);
          }
          additionalMembers = new Set<number>();
          let previousIndex = bMember;
          for (let index = 0; index < selected.length; index++) {
            const member = selected[index], marker = linkedOwners[index].marker, link = typedLinks.get(member);
            if (member <= previousIndex || !link || link.from !== previousIndex ||
                link.sourceRange.start !== tokens[marker.span.start].sourceStart ||
                link.sourceRange.end !== tokens[marker.span.end - 1].sourceEnd) return false;
            const branchId = value.members[member].choice!.branchId;
            if (branchIds.has(branchId)) return false;
            branchIds.add(branchId);
            additionalMembers.add(member);
            previousIndex = member;
          }
        }
        for (let index = 0; index < value.members.length; index++) {
          const member = value.members[index], choice = member.choice;
          if (!choice || index === aMember || index === bMember || additionalMembers?.has(index)) continue;
          // The actual preceding conjunct can observe the first OR
          // branch without forming a third branch. Require the original
          // source link, occupied native Action and shared branch identity.
          // The first and last alternatives may be extended by their own
          // signed sequences or coordination. Verify each incident link and
          // both endpoints. A third branch or a shared guard stays open.
          const from = index < aMember ? index : index - 1, to = from + 1;
          const prior = value.members[from], next = value.members[to];
          if ((index < aMember || index > bMember) && prior?.choice && next?.choice &&
              prior.choice.groupId === firstChoice.groupId && next.choice.groupId === firstChoice.groupId &&
              prior.choice.branchId === next.choice.branchId &&
              prior.choice.branchId === (index < aMember ? firstChoice : secondChoice).branchId &&
              value.links.some(link => link.from === from && link.to === to && !link.condition &&
                (link.kind === "sequence" && !link.implicit || link.kind === "coordination") &&
                prior.sourceRange.end <= link.sourceRange.start && link.sourceRange.end <= next.sourceRange.start &&
                prior.synsem.valence.instructionActions?.some(action => action.span.end <= link.sourceRange.start) &&
                (link.kind === "coordination" && !link.implicit && sharedRecipientPosition(prior, next) ||
                  next.synsem.valence.instructionActions?.some(action =>
                    action.span.start >= link.sourceRange.end && action.span.end <= next.sourceRange.end)))) continue;
          if (!priorLink || index !== aMember - 1 || choice.groupId !== firstChoice.groupId ||
              choice.branchId !== firstChoice.branchId || member.phase !== value.members[aMember].phase ||
              !member.synsem.valence.instructionActions?.some(frame =>
                frame.span.start < tokens[priorLink.span.start].sourceStart) ||
              !value.links.some(link => link.kind === "coordination" && !link.implicit && !link.condition &&
                link.from === index && link.to === aMember &&
                link.sourceRange.start === tokens[priorLink.span.start].sourceStart &&
                link.sourceRange.end === tokens[priorLink.span.end - 1].sourceEnd)) return false;
        }
        return true;
      }
    };
    return withEarlierNativeSequencePrefix(context, starts, closureStart + 1, native);
  }
}

/** Each warning can select a temporal procedure with its own
 * arguments. A complete Event separates those arguments from the
 * next Action. Leave its internal derivations to the native chart. */
function warningActivities(context: HpsgClauseContext, starts: LexicalBoundaries, first: HpsgSign) {
  const { tokens, limit } = context;
  const parts: { owner: AdviceFrame; event: HpsgSign }[] = [];
  let start = 0;
  while (start < limit) {
    const row = starts[start];
    const head = start ? row?.find(d => d.sign?.synsem.valence.instructionActions?.some(a =>
      a.span.end === tokens[d.sign!.span.end - 1].sourceEnd))?.sign : first;
    const owner = head?.synsem.valence.instructionActions?.[0];
    if (!head || !owner || owner.modality || owner.span.start !== tokens[start].sourceStart ||
        owner.span.end !== tokens[head.span.end - 1].sourceEnd || !owner.args.length ||
        !owner.args.every(arg => arg.role === AdviceArgumentRole.Site && arg.span) ||
        row?.some(d => !d.sign || d.sign.synsem.valence.instructionActions?.length !== 1 ||
          selectedActionOrigin(d.sign.synsem.valence.instructionActions[0]) !== selectedActionOrigin(owner))) return;
    const at = head.span.end;
    const governor = starts[at]?.find(d => d.sign?.type === "event-head-sign")?.sign;
    if (!governor) return;
    let event: HpsgSign | undefined;
    for (const { sign } of starts[governor.span.end] ?? []) {
      if (!sign || sign.synsem.head.method?.headClass !== "procedure" ||
          !sign.synsem.valence.instructionActions?.length) continue;
      const phrase = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, governor, sign);
      const selected = phrase?.synsem.cont.eventSelections?.[0], daughter = selected?.daughters[0];
      if (!selected || daughter?.nominal.kind !== "activity" || !daughter.nominal.actionSynsem) continue;
      if (event || !phrase || selected.representation !== "instruction" || selected.daughters.length !== 1 ||
          selected.owner || daughter.quantity || selected.start !== at || selected.end !== sign.span.end ||
          daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After) return;
      event = phrase;
    }
    if (!event) return;
    const end = event.span.end;
    parts.push({ owner: selectedActionOrigin(owner), event });
    const boundary = soleSequenceLink(starts[end]);
    if (!boundary) {
      const link = starts[end]?.find(d => d.sign?.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
      if (!link || link.synsem.cont.coordinationMarker?.implicit || link.span.end <= end) return;
      start = link.span.end;
      continue;
    }
    const primary = selectedMeasuredAction(starts, boundary);
    if (!primary) return;
    const body = boundary.span.end;
    const sequence = separateSequenceMembers(end, body, limit, root => {
      const s = root.synsem, actions = s.valence.instructionActions, events = s.cont.eventSelections;
      if (!actions || actions.length !== parts.length + 1 || events?.length !== parts.length ||
          s.head.dose?.actionBinding?.frame !== primary || selectedActionOrigin(actions[parts.length]) !== primary) return false;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i], action = actions[i], actual = events[i];
        if (selectedActionOrigin(action) !== part.owner || action.polarity !== AdvicePolarity.Negate ||
            i && action.polaritySource !== "shared" || actual.owner !== action ||
            actual.start !== part.event.span.start || actual.end !== part.event.span.end ||
            actual.daughters[0]?.nominal.kind !== "activity") return false;
      }
      return true;
    });
    const edges = new Int32Array(limit);
    for (const { event } of parts) edges.fill(event.span.end, event.span.start, event.span.end);
    return {
      ...sequence,
      admits(from: number, to: number) {
        if (edges[from] && to > edges[from] && !(from === parts[parts.length - 1].event.span.start && to === body)) return false;
        return sequence.admits(from, to);
      }
    };
  }
}

/** A complete independent prohibition owns its preceding delimiter.
 * The last delimiter introduces the measured administration. Project
 * that dependency before a wider constituent can take the same marker
 * a second way. Internal warning and medication readings stay local. */
function frontedWarningDomains(context: HpsgClauseContext, starts: LexicalBoundaries, first: HpsgSign) {
  const { limit } = context;
  const owners: AdviceFrame[] = [];
  const exterior = new Set<number>([0]), localEnd: number[] = [];
  let groupStart = 0, opening: number | undefined, lastCoordination: number | undefined;
  let warning: HpsgSign | undefined = first;
  while (warning && warning.span.end < limit) {
    const start: number = warning.span.start, end: number = warning.span.end;
    const action = warning.synsem.valence.instructionActions?.[0];
    if (!action || action.modality || action.polarity !== AdvicePolarity.Negate ||
        starts[start]?.length !== 1 || !warningBody(warning, 0, warning.tokens.length - 1, true) ||
        action.args.some(arg => arg.quantity)) return;
    const free = soleSequenceLink(starts[end]);
    const marker: HpsgSign | undefined = free ?? (coordinationEnd(starts, end) ? starts[end]?.find(({ sign }) =>
      sign?.type === "connector-sign" && sign.synsem.cont.coordinationMarker?.implicit)?.sign : undefined);
    if (!marker?.synsem.cont.instructionRelationMarkers?.[0]?.implicit) return;
    owners.push(selectedActionOrigin(action));
    for (let i = start; i < end; i++) localEnd[i] = end;

    const body: number = marker.span.end;
    const next: HpsgSign | undefined = starts[body]?.[0]?.sign;
    if (next?.synsem.valence.instructionActions?.[0]?.polarity === AdvicePolarity.Negate) {
      // Coordination extends a single local warning group. A free
      // marker can attach to the following group or its measured scope.
      // The initial group has no opening marker of its own, so its
      // last conjunct can also modify the following scope separately.
      if (free) {
        if (groupStart === 0 && lastCoordination !== undefined) exterior.add(lastCoordination);
        exterior.add(end);
        opening = end;
        groupStart = body;
        lastCoordination = undefined;
      } else {
        lastCoordination = end;
        localEnd[groupStart] = next.span.end;
        if (opening !== undefined) localEnd[opening] = next.span.end;
      }
      localEnd[end] = next.span.end;
      warning = next;
      continue;
    }
    const primary = selectedMeasuredAction(starts, marker);
    if (!primary) return;
    // An extra independent predicate or dose still needs the full
    // ranking competition. Timing inside the measured member stays open.
    for (let i = body + 1; i < limit; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const binding = sign.synsem.head.dose?.actionBinding;
      if (binding && selectedActionOrigin(binding.frame) !== primary ||
          sign.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) !== primary)) return;
    }
    // With a coordination marker before the dose the final group
    // can modify that dose before taking its own opening marker.
    if (!free) exterior.add(groupStart);
    exterior.add(end);
    localEnd[end] = body;
    const local = (a: number, b: number) => a >= body || b <= localEnd[a];
    return {
      unrestricted: local,
      admits(a: number, b: number) {
        return local(a, b) || b === limit && exterior.has(a);
      },
      owns(root: HpsgSign) {
        const s = root.synsem, actions = s.valence.instructionActions, binding = s.head.dose?.actionBinding;
        if (!actions || actions.length !== owners.length + 1 || !binding ||
            selectedActionOrigin(binding.frame) !== primary || selectedActionOrigin(actions[owners.length]) !== primary)
          return false;
        for (let i = 0; i < owners.length; i++)
          if (selectedActionOrigin(actions[i]) !== owners[i] || actions[i].polarity !== AdvicePolarity.Negate) return false;
        return true;
      }
    };
  }
}

/** A separately signed prohibition selects its own cadence and Clock.
 * Its governed weekday cannot attach to a neighbouring warning or turn
 * into a positive administration. Consume the same signed member inputs
 * as the demand index, in source order, one local dependency at a time. */
function measuredProhibitions(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const method = starts[0]?.[0]?.sign, amount = method && starts[method.span.end]?.[0]?.sign;
  const dose = amount?.synsem.head.dose, binding = dose?.actionBinding;
  if (!method || !amount || !dose?.unit || !dose.value || dose.range || dose.comparator ||
      !binding || binding.preparation || binding.administration ||
      method.synsem.head.method?.headClass !== "administration" || method.synsem.head.method.procedureHead ||
      starts[0]?.length !== 1 || starts[method.span.end]?.length !== 1 ||
      method.synsem.valence.instructionActions?.length !== 1 || method.synsem.valence.instructionActions[0] !== binding.frame || binding.frame.polarity ||
      binding.frame.modality || binding.frame.args.length !== 1 || binding.frame.args[0] !== binding.argument) return;
  const rate = starts[amount.span.end]?.[0]?.sign;
  if (!rate?.synsem.head.schedule?.frequency) return;
  const link = soleSequenceLink(starts[rate.span.end]);
  if (!link || !terminalDelimiter(link) ||
      starts[link.span.end]?.[0]?.sign?.synsem.valence.instructionActions?.[0]?.polarity !== AdvicePolarity.Negate ||
      !completeCadence(rate, starts)) return;
  const members = clinicalMemberInputs(context, starts), initial = members[0];
  if (members.length < 2 || initial.daughters.length !== 3 || initial.daughters[0] !== method ||
      initial.daughters[1] !== amount || initial.daughters[2] !== rate || initial.end !== link.span.start ||
      members[1].marker !== link || initial.competing?.length || initial.openSite) return;
  const terminal = soleSequenceLink(starts[context.limit - 1]);
  const end = terminal && terminalDelimiter(terminal) ? terminal.span.start : context.limit;
  if (members[members.length - 1].end !== end) return;
  const governors: HpsgSign[] = [];
  for (let i = 1; i < members.length; i++) {
    const member = members[i], { marker, owner, daughters } = member;
    if (!marker || marker.span.start !== members[i - 1].end || marker.span.end !== member.start ||
        (i === 1 ? member.link !== "independent" : member.link !== "coordination" ||
          coordinationEnd(starts, marker.span.start, "conjunction") !== member.start) ||
        !member.prohibition || daughters.length !== 4 || !owner || owner.polarity !== AdvicePolarity.Negate ||
        owner.modality || owner.force !== AdviceForce.Warning || owner.args.length !== 1 ||
        owner.args[0].role !== AdviceArgumentRole.Amount || owner.predicate.lemma !== binding.frame.predicate.lemma) return;
    const [head, cadence, clock, day] = daughters, holding = head.synsem.valence.instructionWithholding;
    if (starts[member.start]?.length !== 1 || head.warnings?.length || head.selectedScheduleDaughters?.length ||
        holding?.length !== 1 || selectedActionOrigin(holding[0].frame) !== selectedActionOrigin(owner) || !holding[0].target.dose ||
        holding[0].target.dose.unit !== dose.unit || holding[0].target.dose.value !== dose.value ||
        holding[0].target.dose.range || holding[0].target.dose.comparator ||
        head.span.end !== cadence.span.start || !completeCadence(cadence, starts) ||
        cadence.span.end !== clock.span.start || clock.synsem.head.schedule?.timeOfDay?.length !== 1 ||
        clock.synsem.valence.temporal?.clocks?.length !== 1 || clock.synsem.valence.temporal.clocks[0].relation ||
        day.synsem.head.schedule?.dayOfWeek?.length !== 1 || day.span.end !== member.end ||
        starts[day.span.start]?.length !== 1 || !emptyCalendarMarker(starts[clock.span.end], day.span.start)) return;
    const on = sole(starts[clock.span.end], sign => isCalendarGovernor(sign.synsem.cont.eventSyntax));
    if (!on) return;
    governors.push(on);
  }
  const measured = UNIFY_ADJACENT.combine(context, method, amount);
  const initialDose = measured && UNIFY_ADJACENT.combine(context, measured, rate);
  if (!initialDose) return;
  let root: HpsgSign | undefined = initialDose;
  for (let i = 1; i < members.length; i++) {
    const { marker, daughters } = members[i], [head, cadence, clock, day] = daughters;
    const calendar = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, governors[i - 1], day);
    const position = calendar && UNIFY_ADJACENT.combine(context, clock, calendar);
    if (!position || !marker) return;
    const timed = UNIFY_ADJACENT.combine(context, head, cadence);
    const warning = timed && UNIFY_ADJACENT.combine(context, timed, position);
    const marked = warning && (i === 1 ? MARKED_ADJUNCT_RULE : UNIFY_ADJACENT).combine(context, marker, warning);
    root = marked && UTTERANCE_RULE.combine(context, root, marked);
    if (!root) return;
  }
  if (terminal && end < context.limit) root = UTTERANCE_RULE.combine(context, root, terminal);
  const course = root?.synsem.cont.utterance;
  if (!root || root.span.end !== context.limit || root.consumedTokenIndices.length !== context.limit ||
      !course || course.pending || course.members.length !== 1) return;
  const { head, cont, valence } = course.members[0].synsem, actions = valence.instructionActions;
  const target = cont.clinicalAdjunct?.conditionTarget, targets = target?.members ?? (target && [target]);
  if (course.members[0].choice || course.members[0].allowance ||
      actions?.length !== members.length || targets?.length !== members.length - 1 ||
      head.dose?.actionBinding?.argument !== binding.argument || !equalStructuredValues(head.schedule, initialDose.synsem.head.schedule)) return;
  for (let i = 1; i < members.length; i++) {
    const { owner, daughters, end } = members[i], action = actions[i], target = targets[i - 1];
    if (!owner || selectedActionOrigin(action) !== selectedActionOrigin(owner) || action.polarity !== AdvicePolarity.Negate ||
        action.span.end !== context.tokens[end - 1].sourceEnd ||
        target.sourceActionRanges?.length !== 1 || target.sourceActionRanges[0].start !== action.span.start ||
        target.sourceActionRanges[0].end !== action.span.end ||
        !equalStructuredValues(target.timeOfDay, daughters[2].synsem.head.schedule?.timeOfDay) ||
        !equalStructuredValues(target.excludedWeekdays, daughters[3].synsem.head.schedule?.dayOfWeek)) return;
  }
  return root;
}

/** A measured negative directive still selects its own ordered
 * schedule. Each coordinated Time must first close on its governed
 * Day. An interior affirmative Method cannot supply a fresh dose. */
function prohibitedPositions(context: HpsgClauseContext, starts: LexicalBoundaries,
  body: number, prior?: AdviceFrame) {
  const warning = starts[body]?.length === 1 && starts[body]![0].sign;
  if (!warning || warning.type !== "instruction-sign" || warning.warnings?.length ||
      warning.selectedScheduleDaughters?.length !== 1) return;
  const { instructionActions, instructionDirectives, instructionWithholding } = warning.synsem.valence;
  const frame = instructionActions?.[0], slot = warning.selectedScheduleDaughters[0];
  if (!frame || instructionActions?.length !== 1 || instructionDirectives?.length !== 1 ||
      !instructionDirectives[0].explicit || instructionDirectives[0].frame !== frame ||
      frame.polarity !== AdvicePolarity.Negate || frame.force !== AdviceForce.Warning || frame.modality ||
      instructionWithholding?.length !== 1 || selectedActionOrigin(instructionWithholding[0].frame) !== frame ||
      !instructionWithholding[0].target.dose || slot.span.start !== warning.span.end) return;
  const calendar = calendarPositions(context, starts, warning.span.end, {
    requireDisjoint: false, allowExtension: false, administration: true
  });
  if (!calendar || calendar.alternative || calendar.shared) return;
  const { members } = calendar;
  const stop = calendar.final || context.limit;
  if (members[0].time.span.end !== slot.span.end || frame.span.end !== context.tokens[stop - 1].sourceEnd) return;
  const through = new Int32Array(context.limit + 1);
  const complete = new Uint8Array(context.limit + 1);
  const neutral = new Set<HpsgSign>();
  let from = warning.span.end;
  for (const m of members) {
    const marker = emptyCalendarMarker(starts[m.time.span.end], m.daySign.span.start);
    if (m.time.span.start !== from || !m.when || !marker) return;
    neutral.add(marker);
    through[from] = m.end;
    through.fill(m.time.span.end, from + 1, m.time.span.end);
    through.fill(m.end, m.time.span.end, m.end);
    complete[m.end] = 1;
    if (m.link) {
      through[m.end] = -m.link.span.end;
      from = m.link.span.end;
    }
  }
  return {
    admits(i: number, j: number): boolean {
      if (j <= body) return true;
      if (i < body) return !i && (j === stop || j === context.limit);
      if (i === body) return !!complete[j] || !body && j === context.limit;
      if (i < warning.span.end) return false;
      // A marker introduces one whole position. Only the negative
      // predicate can take the completed sequence.
      return through[i] < 0 ? j === through[-through[i]] : j <= through[i];
    },
    unrestricted: (_: number, end: number) => end <= body,
    admitsDaughters: (left: HpsgSign, right: HpsgSign) => !neutral.has(left) && !neutral.has(right),
    owns(root: HpsgSign): boolean {
      const u = root.synsem.cont.utterance;
      if (u && (u.pending || u.members.length !== 1 || u.members[0].choice || u.members[0].allowance)) return false;
      const s = u?.members[0].synsem ?? root.synsem;
      const v = s.valence, actions = v.instructionActions;
      const actual = actions?.[prior ? 1 : 0];
      if (s.head.dose || s.head.schedule || !actual || !actions || actions.length !== (prior ? 2 : 1) ||
          prior && selectedActionOrigin(actions[0]) !== prior || selectedActionOrigin(actual) !== frame ||
          actual.polarity !== frame.polarity || actual.force !== frame.force ||
          v.instructionWithholding?.length !== 1 || v.instructionWithholding[0].frame !== actual) return false;
      const events = s.cont.eventSelections, days = v.temporal?.constraints;
      if (days?.length !== members.length || events?.length !== members.length) return false;
      for (let i = 0; i < members.length; i++) {
        const m = members[i], event = events[i], day = days[i];
        if (!event.owner || selectedActionOrigin(event.owner) !== frame ||
            event.start !== m.time.span.start || event.end !== m.time.span.end ||
            day.value.dayOfWeek?.length !== 1 || day.value.dayOfWeek[0] !== m.day ||
            day.sourceRange.start !== context.tokens[m.time.span.end].sourceStart ||
            day.sourceRange.end !== m.dayRange.end) return false;
      }
      return true;
    }
  };
}

/** A guarded procedure is an instruction on the first measured
 * command. Its own Then closes the procedure, while subsequent
 * sequence edges introduce independently measured administrations.
 * Resolve the local guard and its competing lexical views once. */
function localProcedurePhases(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const { limit, tokens } = context;
  const guard = frontedGuardEnd(starts);
  if (!guard) return;
  const start = guardDelimiterEnd(starts, guard);
  const delimiter = start !== guard ? sole(starts[guard], s => s.type === "connector-sign") : undefined;
  const local = sole(starts[start], sign => closedProcedure(context, sign));
  if (!local) return;
  const cut = local.span.end, origin = selectedActionOrigin(local.synsem.valence.instructionActions![0]);
  const first = soleSequenceLink(starts[cut]);
  if (!first || first.synsem.cont.instructionRelationMarkers?.[0].implicit ||
      !first.tokens.some(hardConditionDelimiter)) return;
  // A locally closed procedure has no medication PRN slot. Its
  // condition must be a single signed predicate. Ambiguous targets
  // remain with the general scope grammar before any pairing.
  let predicate: HpsgSign | undefined;
  for (const { sign } of starts[0] ?? []) {
    const reading = sign?.synsem.valence.instructionCondition;
    if (!sign || sign.span.end !== guard || !reading) return;
    if (reading.prnReading && !reading.clinicalGuard) continue;
    if (predicate) return;
    predicate = sign;
  }
  if (!predicate) return;
  const marked = delimiter ? UNIFY_ADJACENT.combine(context, predicate, delimiter) : predicate;
  if (!marked) return;
  const candidates: HpsgSign[] = [];
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.span.end !== cut) continue;
    const actions = sign.synsem.valence.instructionActions;
    if (actions?.length !== 1 || selectedActionOrigin(actions[0]) !== origin || sign.warnings?.length) return;
    const selected = UNIFY_ADJACENT.combine(context, marked, sign);
    if (selected) candidates.push(selected);
  }
  const selected = uniqueIndependentMaximum(candidates);
  if (!selected) return;
  const prefix = UNIFY_ADJACENT.combine(context, selected, first);
  if (!prefix) return;
  const operands: HpsgSign[] = [], links: HpsgSign[] = [];
  let at = first.span.end, terminal: HpsgSign | undefined;
  while (at < limit) {
    const head = sole(starts[at], s => s.type === "method-sign");
    const amount = head && sole(starts[head.span.end], s => s.type === "dose-sign");
    const site = amount && sole(starts[amount.span.end], s => s.type === "site-sign");
    const time = site && sole(starts[site.span.end], s => !!s.synsem.head.schedule?.frequency);
    if (!head || !amount || !site || !time) return;
    const binding = amount.synsem.head.dose?.actionBinding, method = head.synsem.head.method;
    const owner = binding && selectedActionOrigin(binding.frame);
    if (!binding || binding.preparation || !owner || owner.polarity || owner.modality ||
        !method || method.headClass !== "administration" || method.procedureHead ||
        !selectedActionOwnsMethod(owner, method) || !owner.args.some(a => a.role === AdviceArgumentRole.Site &&
          a.span?.end === site.synsem.valence.site?.range?.end)) return;
    const measured = UNIFY_ADJACENT.combine(context, head, amount);
    if (!measured) return;
    const particle = sole(starts[amount.span.end], s => s.type === "connector-sign" &&
      !s.synsem.cont.coordinationMarker && !s.synsem.cont.instructionRelationMarkers?.length);
    const governor = particle ? UNIFY_ADJACENT.combine(context, measured, particle) : measured;
    if (!governor) return;
    const article = sole(starts[governor.span.end], s => s.synsem.cont.eventSyntax?.kind === "modifier" &&
      !!s.synsem.cont.eventSyntax.article);
    const noun = sole(starts[article?.span.end ?? governor.span.end], s =>
      s.span.end === site.span.end && !!s.synsem.valence.site?.range);
    const target = noun && article ? EVENT_CONSTITUENT_PHRASE_RULE.combine(context, article, noun) : noun;
    const timed = target && UNIFY_ADJACENT.combine(context, target, time);
    const command = timed && UNIFY_ADJACENT.combine(context, governor, timed);
    const operand = command && (operands.length ? command : UNIFY_ADJACENT.combine(context, prefix, command));
    if (!operand || operand.synsem.head.dose?.actionBinding?.argument !== binding.argument ||
        !equalStructuredValues(operand.synsem.head.schedule, time.synsem.head.schedule)) return;
    operands.push(operand);
    at = time.span.end;
    if (at === limit) break;
    const marker = soleSequenceLink(starts[at]);
    if (!marker) return;
    if (marker.span.end === limit && terminalDelimiter(marker)) {
      terminal = marker;
      break;
    }
    if (marker.synsem.cont.instructionRelationMarkers?.[0].implicit || marker.span.end === limit) return;
    links.push(marker);
    at = marker.span.end;
  }
  if (!operands.length) return;
  const conditions = operands[0].synsem.valence.instructionConditionAntecedents;
  const condition = conditions?.[0];
  if (!condition || conditions!.length !== 1 || condition.targetStart !== tokens[start].sourceStart ||
      condition.targetEnd !== origin.span.end || condition.frames.length !== 1 ||
      selectedActionOrigin(condition.frames[0]) !== origin) return;
  const groups = joinIndependentOperands(operands, (a, i, b) => {
    const marked = UTTERANCE_RULE.combine(context, links[i - 1], b);
    return marked && UTTERANCE_RULE.combine(context, a, marked);
  });
  const result = groups && terminal ? UTTERANCE_RULE.combine(context, groups, terminal) : groups;
  if (!result || !links.length) return result;
  const course = result.synsem.cont.utterance;
  if (!course || course.members.length !== links.length + 1 || course.links.length !== links.length) return;
  for (let i = 0; i < links.length; i++) {
    const link = course.links[i];
    if (link.kind !== "sequence" || !link.phaseBoundary || link.from !== i || link.to !== i + 1 ||
        course.members[i + 1].synsem.valence.instructionConditionAntecedents?.length ||
        !equalStructuredValues(link.sourceRange, links[i].synsem.cont.instructionRelationMarkers![0].sourceRange)) return;
  }
  return result;
}

function procedureBeforeAdministration(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const first = starts[0]?.[0]?.sign;
  const initial = first?.synsem.valence.instructionActions?.[0];
  if (initial && first?.synsem.head.method?.procedureHead && !initial.polarity &&
      initial.args.length === 1 && initial.args[0].role === AdviceArgumentRole.Site) {
    const span = tokenSpanForSource(context, initial.span);
    const link = span && soleSequenceLink(starts[span.end]);
    if (link?.synsem.cont.instructionRelationMarkers?.[0].implicit) {
      const positions = prohibitedPositions(context, starts, link.span.end, selectedActionOrigin(initial));
      if (positions) return positions;
    }
  }
  if (first?.synsem.valence.instructionActions?.[0]?.polarity === AdvicePolarity.Negate) {
    const positions = prohibitedPositions(context, starts, 0);
    if (positions) return positions;
    const warnings = frontedWarningDomains(context, starts, first);
    if (warnings) return warnings;
    if (completeWarning(first, first.span.end)) return warningActivities(context, starts, first);
  }
  const actions = prepareInstructionCandidates(context).actions;
  if (actions.length < 2) return;
  const last = actions[actions.length - 1], primary = selectedActionOrigin(last.frame);
  if (primary.polarity || primary.modality || last.attachmentClass !== "administration" || !primary.args.length ||
      primary.args.some(arg => arg.role === AdviceArgumentRole.Object && !arg.coding && !arg.conceptId &&
        !last.dose?.actionBinding)) return;
  const { limit, tokens } = context;
  const preceding = actions.slice(0, -1);
  // A fronted predicate can select the complete procedure before
  // an independently measured successor across a sentence boundary.
  const guard = preceding[0].frame.span.start === tokens[0].sourceStart ? 0 : frontedGuardEnd(starts);
  const start = guard ? guardDelimiterEnd(starts, guard) : 0;
  if (start >= limit || preceding[0].frame.span.start !== tokens[start].sourceStart ||
      preceding.some(a => !a.definition?.procedural || a.dose || !a.frame.args.length ||
        a.frame.modality || a.frame.polarity || a.frame.force !== AdviceForce.Sequence)) return;
  const end = preceding[preceding.length - 1].frame.span.end;
  for (let cut = 1; cut < limit - 1; cut++) {
    if (tokens[cut - 1].sourceEnd !== end) continue;
    const marker = soleSequenceLink(starts[cut]);
    if (!marker || marker.span.end >= limit) return;
    const body = marker.span.end;
    if (tokens[body].sourceStart !== primary.span.start) return;
    if (guard && (preceding.length !== 1 || !last.dose?.actionBinding ||
        !starts[start]?.some(({ sign }) => sign?.span.end === cut && closedProcedure(context, sign) &&
          selectedActionOrigin(sign.synsem.valence.instructionActions![0]) === selectedActionOrigin(preceding[0].frame)) ||
        marker.synsem.cont.instructionRelationMarkers?.[0].implicit ||
        !marker.tokens.some(hardConditionDelimiter))) return;
    let head: HpsgSign | undefined;
    for (const { sign } of starts[body] ?? []) if (sign?.type === "method-sign") {
      const method = sign.synsem.head.method, frames = sign.synsem.valence.instructionActions;
      if (head || method?.headClass !== "administration" || method.doseReference || frames?.length !== 1 ||
          selectedActionOrigin(frames[0]) !== primary || !selectedActionOwnsMethod(frames[0], method)) return;
      head = sign;
    }
    if (!head) return;
    for (let i = start; i < cut; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence, cont } = sign.synsem;
      if (sign.span.end > cut || head.dose || head.schedule || valence.prn || valence.instructionCondition ||
          cont.guard || cont.coordinationMarker?.coordination === "disjunction") return;
    }
    // A final delimiter may close the complete sequence after the
    // two selected commands have composed.
    const tail = guard && soleSequenceLink(starts[limit - 1]);
    const terminal = tail && terminalDelimiter(tail);
    const preface = separateSequenceMembers(cut, body, limit, root => {
      const utterance = root.synsem.cont.utterance;
      if (utterance && (utterance.pending || utterance.members.length !== 1 || utterance.links.length ||
          utterance.adjuncts?.length || utterance.members[0].choice)) return false;
      const sign = utterance ? selectedUtteranceClauseSigns(root)?.[0] : root;
      if (!sign) return false;
      const synsem = sign.synsem, frames = synsem.valence.instructionActions, method = synsem.head.method;
      if (frames?.length !== actions.length || !method || !selectedActionOwnsMethod(primary, method) ||
          !selectedDirectiveClosure(sign).closed) return false;
      for (let i = 0; i < preceding.length; i++) {
        const local = preceding[i].frame;
        if (selectedActionOrigin(frames[i]) !== selectedActionOrigin(local) ||
            frames[i].span.end > tokens[cut].sourceStart || !equalStructuredValues(frames[i].args, local.args)) return false;
      }
      if (guard) {
        // Closure must witness the actual guard, its single recipient,
        // and the authored link from that recipient to the new Method.
        const conditions = synsem.valence.instructionConditionAntecedents;
        const condition = conditions?.[0], link = marker.synsem.cont.instructionRelationMarkers![0];
        const procedure = selectedActionOrigin(frames[0]);
        if (conditions?.length !== 1 || !condition || condition.sourceStart !== tokens[0].sourceStart ||
            condition.sourceEnd < tokens[guard - 1].sourceEnd || condition.sourceEnd > tokens[start].sourceStart ||
            condition.targetStart !== tokens[start].sourceStart || condition.targetEnd !== end ||
            condition.frames.length !== 1 || selectedActionOrigin(condition.frames[0]) !== procedure ||
            !synsem.cont.instructionRelations?.some(r => r.kind === link.kind &&
              r.sourceRange.start === link.sourceRange.start && r.sourceRange.end === link.sourceRange.end &&
              r.from.action && selectedActionOrigin(r.from.action) === procedure &&
              r.to.action && selectedActionOrigin(r.to.action) === primary)) return false;
      }
      const medication = frames[preceding.length];
      return selectedActionOrigin(medication) === primary && primary.args.every((arg, index) =>
        medication.args[index] === arg || medication.args.some(selected => selected === arg || equalStructuredValues(arg, selected)) ||
        (synsem.head.dose?.actionBinding?.argument === last.dose?.actionBinding?.argument &&
          resolvedLocatedObject(context, starts, synsem, arg)));
    }, undefined, terminal ? limit - 1 : limit);
    // Without an independent terminal edge, Then can already mark
    // the successor's head. The two commands still join only at its end.
    if (guard && !terminal) return {
      admits: (from: number, to: number) => preface.admits(from, to) || from === cut && to >= body,
      unrestricted: preface.unrestricted,
      owns: preface.owns
    };
    // One coordinated Event may own a common calendar without a
    // following restriction. Its complete Time list is the left
    // daughter of each successive weekday attachment. The measured
    // Method must wait until the entire list has been qualified.
    const amount = starts[head.span.end]?.length === 1 ? starts[head.span.end]![0].sign : undefined;
    const binding = amount?.synsem.head.dose?.actionBinding;
    if (amount && binding && !binding.preparation && selectedActionOrigin(binding.frame) === primary &&
        primary.args.length > 2 && primary.args.every(arg => arg === binding.argument || arg.role === AdviceArgumentRole.Time)) {
      const terminal = soleSequenceLink(starts[limit - 1]);
      const stop = terminal?.synsem.cont.instructionRelationMarkers?.[0].implicit ? limit - 1 : limit;
      const begin = amount.span.end, positions: string[] = [], ends: number[] = [];
      const sequence = measuredEventComplements(context, starts, primary, begin, stop, undefined, positions);
      const days = sequence?.atomic && measuredWeekdayComplement(starts, sequence.end, stop, { single: true, ends });
      const governor = sequence && days && emptyCalendarMarker(starts[sequence.end], sequence.end + 1);
      if (days && sequence && governor) {
        const through = new Int32Array(stop + 1);
        let at = sequence.end;
        for (const end of ends) {
          through[at] = end;
          at = end;
        }
        return {
          admits(start: number, end: number): boolean {
            if (end <= body) return preface.admits(start, end);
            if (start < body) return (!start || start === cut) && (end === stop || end === limit);
            if (start === body) return end <= begin || end === stop || end === limit;
            if (start < begin) return end <= begin;
            if (start < sequence.end) return end <= sequence.end ||
              start === begin && (end === stop || !!through[end]);
            return through[start] === end;
          },
          unrestricted: (_: number, end: number) => end <= body,
          admitsDaughters(left: HpsgSign, right: HpsgSign): boolean {
            return left !== governor && right !== governor && orderedTimeDaughters(begin, sequence, left, right);
          },
          owns(root: HpsgSign): boolean {
            if (!preface.owns(root)) return false;
            const s = root.synsem.cont.utterance?.members[0].synsem ?? root.synsem;
            const events = s.cont.eventSelections, event = events?.[0], schedule = s.head.schedule;
            return s.head.dose?.actionBinding?.argument === binding.argument && !!event?.owner &&
              selectedActionOrigin(event.owner) === primary && events?.length === 1 &&
              event.start === begin && event.end === sequence.end && event.daughters.length === positions.length &&
              equalStructuredValues(schedule?.when, positions) && equalStructuredValues(schedule?.dayOfWeek, days);
          }
        };
      }
    }
    // The prefix and its receiving Method remain separate until
    // the Method has selected its own complete Time daughters.
    const scope = primary.args.some(a => a.role === AdviceArgumentRole.Time) &&
      selectedDirectiveDomains(context, starts);
    if (!scope || scope.final.origin !== primary || !scope.final.choice && !scope.final.timed) return preface;
    return {
      admits: (start: number, end: number) => preface.admits(start, end) && scope.admits(start, end),
      admitsDaughters: scope.admitsDaughters,
      unrestricted: (start: number, end: number) =>
        preface.unrestricted(start, end) && scope.unrestricted(start, end),
      owns: (root: HpsgSign) => preface.owns(root) && scope.owns(root)
    };
  }
}

/** A measured administration and an independently governed procedure
 * can each be completed locally. The sequence construction can take its
 * marker on either side. Both local charts retain all argument readings. */
/** A measured constituent and an independently headed material instruction
 * can share a final signed restriction. The complete event and the implicit
 * links must be available before asking for that local scope. Keep both
 * attachments of each link and all local Event and condition proposals. */
function accompaniedRestriction(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const { limit, tokens } = context;
  const dose = starts[0]?.[0]?.sign?.synsem.head.dose;
  if (!dose?.unit || dose.value === undefined || dose.range || dose.defaulted || dose.comparator ||
      dose.actionBinding || starts[0]?.length !== 1) return;
  let positive: HpsgSign | undefined, negative: HpsgSign | undefined, indication: HpsgSign | undefined;
  for (const entries of starts) for (const { sign } of entries ?? []) {
    if (!sign) continue;
    const { head, valence, cont, nonlocal } = sign.synsem;
    if (head.dose && sign.span.start !== 0 || valence.instructionReferences?.length || nonlocal?.scopeRequirements?.length ||
        cont.coordinationMarker?.coordination === "disjunction") return;
    if (valence.prn) {
      if (indication || !valence.prn.enabled || !valence.prn.sourceRange) return;
      indication = sign;
    }
    if (cont.eventSelections?.length === 1 && cont.eventSelections[0].owner) {
      if (positive) return;
      positive = sign;
    }
    if (valence.instructionWithholding?.some(w => !w.requiresNegation)) {
      if (negative || valence.instructionWithholding.length !== 1) return;
      negative = sign;
    }
  }
  if (!positive || !negative || !indication) return;
  const link = (at: number) => starts[at]?.find(({ sign }) => {
    if (sign?.type !== "connector-sign") return false;
    const { coordinationMarker: hit, instructionRelationMarkers: links } = sign.synsem.cont;
    return links?.length === 1 && links[0].implicit && links[0].kind === AdviceRelation.Then &&
      (!hit || hit.implicit && hit.coordination === "conjunction");
  })?.sign;
  const prefix = link(indication.span.end), tail = link(positive.span.end);
  if (!prefix || !tail || prefix.span.end !== positive.span.start || tail.span.end !== negative.span.start) return;
  const first = positive.synsem.valence.instructionActions, last = negative.synsem.valence.instructionWithholding![0];
  if (first?.length !== 1 || first[0].polarity || first[0].modality || first[0].force !== AdviceForce.Sequence ||
      first[0].args.length !== 1 || !first[0].args[0].conceptId || first[0].args[0].quantity ||
      first[0].span.start !== tokens[positive.span.start].sourceStart ||
      first[0].span.end !== tokens[positive.span.end - 1].sourceEnd ||
      last.adviceOnly || last.calendarAdviceOnly || last.frame.force !== AdviceForce.Warning ||
      last.frame.polarity !== AdvicePolarity.Negate || last.frame.args.length || last.frame.modality ||
      last.frame.span.start !== tokens[negative.span.start].sourceStart ||
      last.frame.span.end !== tokens[negative.span.end - 1].sourceEnd) return;
  const selected = positive.synsem.cont.eventSelections![0];
  if (selected.owner !== first[0] || selected.timing || selected.arguments?.length !== 1 ||
      selected.arguments[0].relation !== AdviceRelation.With ||
      selected.arguments[0].role !== AdviceArgumentRole.Substance && selected.arguments[0].role !== AdviceArgumentRole.Material) return;
  const boundary = negative.span.end, guards = new Set<NonNullable<HpsgSynsem["valence"]["instructionCondition"]>>();
  const giver = selectedActionOrigin(first[0]), restriction = selectedActionOrigin(last.frame);
  const cut = prefix.span.start, body = prefix.span.end, stop = tail.span.start, after = tail.span.end;
  for (let at = 0; at < limit; at++) for (const { sign } of starts[at] ?? []) {
    if (!sign) continue;
    const end = sign.span.end;
    if (at < cut && end > cut || at < body && end > body || at < stop && end > stop ||
        at < after && end > after || at < boundary && end > boundary &&
          (sign.synsem.valence.instructionActions?.length || sign.synsem.head.method)) return;
    const { head, valence, cont } = sign.synsem;
    if (head.schedule && at >= cut || valence.site || cont.guard || head.method?.doseReference) return;
    for (const frame of valence.instructionActions ?? []) {
      const origin = selectedActionOrigin(frame);
      if (origin !== giver && origin !== restriction && !(at > after && end === boundary &&
          valence.instructionWithholding?.some(w => w.requiresNegation && selectedActionOrigin(w.frame) === origin))) return;
    }
    const guard = valence.instructionCondition;
    if (guard) {
      if (at !== boundary || end !== limit || !guard.clinicalCondition || !guard.predicate ||
          guard.alternative || guard.restrictive) return;
      guards.add(guard);
    }
  }
  if (!guards.size) return;
  const need = indication.synsem.valence.prn;
  const local = separateSequenceMembers(cut, body, limit, root => {
    const course = root.synsem.cont.utterance;
    if (!course || course.pending || course.members.length !== 1 || course.links.length ||
        course.members[0].choice || course.members[0].allowance) return false;
    const { head, valence, cont } = course.members[0].synsem;
    const actions = valence.instructionActions;
    const scoped = cont.scopedAdministrations, event = cont.eventSelections?.[0];
    return !!head.dose && head.dose.value === dose.value && head.dose.unit === dose.unit && valence.prn === need &&
      actions?.length === 2 && selectedActionOrigin(actions[0]) === giver && selectedActionOrigin(actions[1]) === restriction &&
      actions[1].polarity === AdvicePolarity.Negate && !!event?.owner && selectedActionOrigin(event.owner) === giver &&
      event.arguments?.length === 1 && event.source === selected.source && event.arguments[0] === selected.arguments![0] &&
      scoped?.length === 1 && !!scoped[0].condition?.predicateDaughter && guards.has(scoped[0].condition.predicateDaughter) &&
      cont.clinicalAdjunct?.condition?.kind === "not";
  }, tail);
  return {
    ...local,
    admits(start: number, end: number) {
      return local.admits(start, end) || start >= cut && start < stop && end === after ||
        (start === cut || start === body) && end === limit || start < cut && end === body;
    }
  };
}

function procedureAfterDose(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const candidates = prepareInstructionCandidates(context).actions;
  if (candidates.length < 2) return;
  const { limit, tokens } = context;
  for (let cut = limit - 2; cut > 0; cut--) {
    const marker = alignedSequenceLink(starts, cut);
    if (!marker || alignedSequenceLink(starts, cut - 1)?.span.end === marker.span.end) continue;
    const body = marker.span.end;
    let terminal: AdviceFrame | undefined, at = 0;
    for (const { sign } of starts[body] ?? []) {
      if (sign?.type !== "instruction-sign") continue;
      const { head, valence, cont, nonlocal } = sign.synsem;
      const frames = valence.instructionActions;
      if (frames?.length !== 1 || head.dose || head.schedule || valence.instructionCondition || valence.prn ||
          valence.instructionReferences?.length || valence.instructionWithholding?.length ||
          cont.guard || cont.clinicalAdjunct || nonlocal?.scopeRequirements?.length || sign.warnings?.length) continue;
      const frame = frames[0];
      if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality || !frame.args.length ||
          frame.span.start !== tokens[body].sourceStart || frame.span.end !== tokens[sign.span.end - 1].sourceEnd ||
          !intrinsicActionDirective(frame) || !frameActionDefinition(frame, context.options)?.procedural) continue;
      if (terminal && (selectedActionOrigin(terminal) !== selectedActionOrigin(frame) || at !== sign.span.end)) return;
      terminal = frame;
      at = sign.span.end;
    }
    if (!terminal) continue;
    // A local cadence and course belong to the independently timed
    // procedure. The next measured action needs its own overt amount.
    const adjuncts: HpsgSign[] = [];
    while (at < limit) {
      let time: HpsgSign | undefined;
      for (const { sign } of starts[at] ?? []) {
        const schedule = sign?.synsem.head.schedule;
        if (sign?.type !== "schedule-sign" || !schedule?.sourceRanges?.length) continue;
        if (time || !schedule.period && !schedule.frequency && schedule.duration === undefined) return;
        time = sign;
      }
      if (!time) break;
      adjuncts.push(time);
      at = time.span.end;
    }
    const next = at < limit ? alignedSequenceLink(starts, at) : undefined;
    const frame = next && independentSuccessor(starts, next);
    const measured = next && frame && selectedMeasure(starts, next, frame);
    const successor = frame && selectedActionOrigin(frame);
    if (at < limit && (!measured || !adjuncts.length || next?.synsem.cont.instructionRelationMarkers?.[0].implicit)) continue;
    let amount: NonNullable<HpsgSign["synsem"]["head"]["dose"]> | undefined;
    for (let i = 0; i < limit; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence, cont } = sign.synsem;
      // An indication reading can be wholly inside the signed Object
      // of the procedure. Keep that reading in its local chart.
      const reason = valence.prn?.lookupRequest?.range;
      const argument = reason && i > body && terminal.args.some(arg => arg.role === AdviceArgumentRole.Object &&
        arg.span?.start === reason.start && arg.span.end === reason.end);
      if (valence.instructionCondition || valence.prn && !argument || cont.guard ||
          valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.polarity || w.frame.modality) ||
          i < cut && cont.coordinationMarker?.coordination === "disjunction") return;
      if (!head.dose?.unit) continue;
      const binding = head.dose.actionBinding;
      if (next && i >= next.span.end && binding && !binding.preparation && selectedActionOrigin(binding.frame) === successor) continue;
      if (i >= cut || !binding || binding.preparation || binding.frame.span.end > tokens[cut].sourceStart ||
          amount && amount.actionBinding?.argument !== binding.argument) return;
      amount = head.dose;
    }
    const binding = amount?.actionBinding;
    if (!binding) return;
    // This local product requires the measured action itself to govern
    // the immediately preceding step. An intervening action can own its
    // own time or site, so leave the whole sequence to the normal chart.
    for (const { frame } of candidates)
      if (frame.span.start > binding.frame.span.start && frame.span.start < tokens[cut].sourceStart) return;
    const procedure = terminal, origin = selectedActionOrigin(procedure);
    return separateSequenceMembers(cut, body, limit, root => {
      // The final Action may be an actual Repeat administration.
      // Its own Site and interval close the second phase instead of
      // being projected as inline arguments of a procedural directive.
      const course = !next && root.synsem.cont.utterance;
      if (course && adjuncts.length === 1) {
        const repeat = selectedSiteRepeat(course);
        if (repeat && selectedActionOrigin(repeat) === origin) {
          const [first, second] = course.members;
          const donor = first.synsem.head.dose!.actionBinding!;
          const interval = second.synsem.valence.temporal!.recurrenceRanges![0];
          return donor.argument === binding.argument && selectedActionOrigin(donor.frame) === selectedActionOrigin(binding.frame) &&
            repeat.span.start === tokens[body].sourceStart && repeat.span.end === procedure.span.end &&
            interval.start === tokens[adjuncts[0].span.start].sourceStart && interval.end === tokens[at - 1].sourceEnd;
        }
      }
      const signs = next && selectedUtteranceClauseSigns(root);
      if (next && (signs?.length !== 2 || signs[1].span.start !== next.span.end ||
          !signs[1].synsem.valence.instructionActions?.some(f => selectedActionOrigin(f) === successor))) return false;
      const local = signs?.[0] ?? root;
      const actions = local.synsem.valence.instructionActions, selected = local.synsem.head.dose?.actionBinding;
      if (!actions || actions.length < 2 || selected?.argument !== binding.argument ||
          selectedActionOrigin(selected.frame) !== selectedActionOrigin(binding.frame)) return false;
      const last = actions[actions.length - 1];
      if (selectedActionOrigin(last) !== origin || last.polarity || last.modality || last.force !== procedure.force ||
          last.span.end !== tokens[at - 1].sourceEnd || !selectedDirectiveClosure(local).closed ||
          last.args.length !== procedure.args.length + adjuncts.length ||
          !procedure.args.every((arg, index) => equalStructuredValues(arg, last.args[index]))) return false;
      for (const time of adjuncts) {
        const role = time.synsem.head.schedule?.duration !== undefined ? AdviceArgumentRole.Duration : AdviceArgumentRole.Time;
        if (!last.args.some(arg => arg.role === role && arg.span?.start === tokens[time.span.start].sourceStart &&
            arg.span.end === tokens[time.span.end - 1].sourceEnd)) return false;
      }
      for (let i = 0; i < actions.length - 1; i++) if (actions[i].span.end > tokens[cut].sourceStart) return false;
      return selectedActionOrigin(actions[actions.length - 2]) === selectedActionOrigin(binding.frame);
    }, next, measured?.span.end);
  }
}

/** A conjunction within a procedure already has two actual Action endpoints.
 * Keep its measured successor as the sole medication when the competing
 * utterance cuts precisely that conjunction and adds no independent timing. */
function joinsPreparatoryConjunction(direct: HpsgSign, fragmented: HpsgSign): boolean {
  const u = fragmented.synsem.cont.utterance;
  if (!u || u.members.length !== 2 || u.links.length !== 1 || u.pending || u.adjuncts?.length ||
      u.mealPattern || u.members.some(m => m.choice || m.allowance || m.daughters || m.administrationGroup)) return false;
  const link = u.links[0];
  if (link.kind !== "coordination" || link.implicit || link.condition || link.phaseBoundary ||
      link.from !== 0 || link.to !== 1) return false;
  const first = u.members[0].synsem, next = u.members[1].synsem;
  const local = first.valence.instructionActions, tail = next.valence.instructionActions;
  if (!local?.length || !tail || tail.length < 2 || !next.head.dose?.actionBinding || !next.head.method || first.head.dose ||
      !first.head.method?.procedureHead || selectedLocalSite(first) !== local[0] ||
      first.valence.prn || first.valence.temporal || first.valence.instructionCondition ||
      first.cont.guard || first.cont.clinicalAdjunct || first.cont.scopedAdministrations?.length ||
      first.cont.eventSelections?.length) return false;
  const single = direct.synsem.cont.utterance;
  if (single && (single.members.length !== 1 || single.pending || single.links.length || single.adjuncts?.length ||
      single.members[0].choice || single.members[0].allowance)) return false;
  const s = single?.members[0].synsem ?? direct.synsem, actions = s.valence.instructionActions;
  if (!actions || actions.length !== local.length + tail.length || s.valence.site !== next.valence.site ||
      s.head.method !== next.head.method || s.head.route !== next.head.route ||
      !equalStructuredValues(s.head.dose, next.head.dose) || !equalStructuredValues(s.head.schedule, next.head.schedule) ||
      !s.valence.instructionCoordinations?.some(edge => edge.coordination === "conjunction" && !edge.implicit &&
        edge.sourceRange.start === link.sourceRange.start && edge.sourceRange.end === link.sourceRange.end &&
        edge.left === actions[local.length - 1] && edge.right === actions[local.length])) return false;
  const medication = actions[actions.length - 1];
  if (!selectedActionOwnsMethod(medication, next.head.method) ||
      !s.cont.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then && edge.to.action &&
        selectedActionOrigin(edge.to.action) === selectedActionOrigin(medication) &&
        edge.from.action === actions[actions.length - 2] && link.sourceRange.end <= edge.sourceRange.start)) return false;
  for (let i = 0; i < actions.length; i++) {
    const prior = i < local.length ? local[i] : tail[i - local.length];
    if (selectedActionOrigin(prior) !== selectedActionOrigin(actions[i]) ||
        !equalStructuredValues(prior, actions[i])) return false;
  }
  // A copied course only belongs to the later measured member. Any locally
  // sourced clock, condition or duration gives the procedure its own scope.
  return !first.head.schedule || !!first.head.schedule.sourceRanges?.length &&
    first.head.schedule.sourceRanges.every(r => medication.span.start <= r.start &&
      s.head.schedule?.sourceRanges?.some(q => q.start === r.start && q.end === r.end));
}

function selectedTerminalQualifiers(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const { tokens, limit } = context;
  const closing = soleSequenceLink(starts[limit - 1]);
  const end = closing?.span.end === limit && closing.synsem.cont.instructionRelationMarkers?.[0]?.implicit ? closing.span.start : limit;
  let terminal: AdviceFrame | undefined, transition: HpsgSign | undefined;
  for (let i = 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
    const marker = sign?.synsem.cont.instructionRelationMarkers?.[0];
    if (!sign || marker?.kind !== AdviceRelation.Then || marker.implicit) continue;
    const action = independentSuccessor(starts, sign);
    if (action && !action.modality && !action.polarity && action.force === AdviceForce.Sequence) {
      if (terminal && terminal !== action) return;
      terminal = action;
      transition = sign;
    }
  }
  if (!transition || !terminal) return;
  const owner = terminal, transfer = indicatedTransfer(context, starts, owner);
  if (!transfer) return;
  let timeStart = transition.span.end;
  while (timeStart < end && tokens[timeStart].sourceStart < owner.span.end) timeStart++;
  // The complete recurrence has to meet the actual indication.
  // Keep its shorter cadence and interval governor in the same cell.
  let rhythm: HpsgSign | undefined, interior = 0;
  for (const { sign } of starts[timeStart] ?? []) {
    if (!sign || sign.synsem.valence.prn) return;
    if (sign.synsem.head.schedule && starts[sign.span.end]?.some(next =>
        next.sign?.span.end === end && next.sign.synsem.valence.prn)) {
      if (rhythm) return;
      rhythm = sign;
    } else {
      if (!sign.synsem.head.schedule && (sign.type !== "connector-sign" ||
          sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.coordinationMarker)) return;
      interior = Math.max(interior, sign.span.end);
    }
  }
  if (!rhythm || interior >= rhythm.span.end) return;
  const schedule = rhythm.synsem.head.schedule, time = schedule?.sourceRanges?.[0];
  const needStart = rhythm.span.end;
  const need = starts[needStart]?.length === 1 ? starts[needStart]![0].sign : undefined;
  const prn = need?.synsem.valence.prn, indication = prn?.sourceRange;
  if (!schedule || !time || schedule.sourceRanges?.length !== 1 || !schedule.period || !schedule.periodUnit ||
      !rhythm.synsem.valence.temporal?.independentCadence || time.start !== tokens[timeStart].sourceStart ||
      time.end !== tokens[needStart - 1].sourceEnd || schedule.activityTiming?.length || schedule.timeOfDay?.length ||
      !need || need.span.end !== end || !prn?.enabled || prn.conditional || prn.reasonText ||
      prn.reasons?.length || !indication || time.end > indication.start) return;
  for (let i = timeStart + 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign === need || sign.span.end <= needStart && sign.synsem.head.schedule && !sign.synsem.valence.prn) continue;
    return;
  }
  function matched(sign: HpsgSign) {
    const u = sign.synsem.cont.utterance;
    if (u && (u.pending || u.members.length !== 1 || u.adjuncts?.length || u.links.length)) return;
    const synsem = u?.members[0].synsem ?? sign.synsem;
    const actions = synsem.valence.instructionActions;
    const action = actions?.[actions.length - 1];
    if (!action || selectedActionOrigin(action) !== owner || action.modality || action.polarity ||
        synsem.valence.instructionCondition || synsem.nonlocal?.scopeRequirements?.length) return;
    const lexicalNeed = prn!.instructionArguments?.length === 1 ? prn!.instructionArguments[0] : undefined;
    const exactNeed = lexicalNeed && action.args.some(arg => arg.role === AdviceArgumentRole.Manner &&
      arg.span?.start === indication!.start && arg.span.end === indication!.end &&
      equalStructuredValues({ ...arg, i18n: undefined, authoredPhrase: undefined },
        { ...lexicalNeed, i18n: undefined, authoredPhrase: undefined }));
    const exactTime = synsem.valence.temporal?.constraints?.some(value =>
      value.owner === action && value.selectedScope === "procedure" &&
      value.sourceRange.start === time!.start && value.sourceRange.end === time!.end &&
      value.value.frequency === schedule!.frequency && value.value.frequencyMax === schedule!.frequencyMax &&
      value.value.period === schedule!.period && value.value.periodMax === schedule!.periodMax &&
      value.value.periodUnit === schedule!.periodUnit && value.argument?.role === AdviceArgumentRole.Time &&
      action.args.indexOf(value.argument) >= 0);
    if (!synsem.head.schedule && !synsem.valence.prn && exactNeed && exactTime) return { synsem, local: true };
    const amountPrn = synsem.valence.prn;
    if (!exactNeed && !exactTime && amountPrn?.sourceRange?.start === indication!.start &&
        amountPrn.sourceRange.end === indication!.end && !amountPrn.conditional && !amountPrn.reasons?.length &&
        equalStructuredValues(synsem.head.schedule, schedule)) return { synsem, local: false };
  }
  return {
    admits(start: number, stop: number): boolean {
      return transfer.admits(start, stop) &&
        (start <= transition!.span.end || start >= timeStart || stop <= needStart);
    },
    admitsDaughters: transfer.accepts,
    owns(root: HpsgSign): boolean { return transfer.provides(root) && matched(root)?.local === true; },
    compareRoots(a: HpsgSign, b: HpsgSign): number {
      const x = matched(a), y = matched(b);
      if (!x || !y || x.local === y.local || !transfer.provides(a) || !transfer.provides(b)) return 0;
      const xa = x.synsem.valence.instructionActions ?? [], ya = y.synsem.valence.instructionActions ?? [];
      if (xa.length !== ya.length || !equalStructuredValues(x.synsem.head.dose, y.synsem.head.dose) ||
          !equalStructuredValues(x.synsem.valence.instructionWithholding, y.synsem.valence.instructionWithholding) ||
          !equalStructuredValues(x.synsem.valence.site, y.synsem.valence.site)) return 0;
      for (let i = 0; i < xa.length; i++) if (selectedActionOrigin(xa[i]) !== selectedActionOrigin(ya[i]) ||
          i < xa.length - 1 && !equalStructuredValues(xa[i], ya[i])) return 0;
      return x.local ? 1 : -1;
    }
  };
}

const terminalQualifierRanks = new WeakMap<HpsgClauseContext, (left: HpsgSign, right: HpsgSign) => number>();
const extensionProductionProof = new WeakMap<HpsgGrammar<HpsgClauseContext>, boolean>();
function nativeProductions(grammar: HpsgGrammar<HpsgClauseContext>): boolean {
  if (grammar.phraseRules === PHRASE_RULES || grammar.phraseRules === ELAPSED_GRAMMAR.phraseRules ||
      grammar.phraseRules === DURATION_GRAMMAR.phraseRules) return true;
  const proven = extensionProductionProof.get(grammar);
  if (proven !== undefined) return proven;
  const result = nativeProductionExtension(grammar);
  extensionProductionProof.set(grammar, result);
  return result;
}

function nativeProductionExtension(grammar: HpsgGrammar<HpsgClauseContext>): boolean {
  if (grammar.observedFeatureStructure) return false;
  const lexical = nativeLexicalFamilies.get(grammar.lexicalRules), phrase = grammar.phraseRules;
  if (!lexical || lexical.length !== grammar.lexicalRules.length) return false;
  for (let i = 0; i < lexical.length; i++) if (lexical[i] !== grammar.lexicalRules[i]) return false;
  for (const schema of [PHRASE_RULES, ELAPSED_GRAMMAR.phraseRules, DURATION_GRAMMAR.phraseRules]) {
    if (schema.length > phrase.length) continue;
    let i = 0;
    while (i < schema.length && schema[i] === phrase[i]) i++;
    if (i !== schema.length) continue;
    // No appended rule can be the first to introduce a new nominal.
    // Reachable or open custom productions still require full competition.
    for (; i < phrase.length; i++)
      if (!requiresExtensionType(phrase[i].left) && !requiresExtensionType(phrase[i].right)) break;
    if (i === phrase.length) return true;
  }
  return false;
}

function nativePhraseGrammar(context: HpsgClauseContext, grammar: HpsgGrammar<HpsgClauseContext>): boolean {
  // Only these native productions concatenate adjacent spans and opt
  // into retention after their own agenda-dependent checks.
  return nativeProductions(grammar) && canPlanNativeUnification(context.deps);
}

/** A measured preparation and its successive nominal operations share
 * a material argument up to an overt phase change. Seek a complete
 * realization with the selected preparation before allowing a suffix
 * of those operations to become the next phase's independent member.
 * The ordinary chart keeps all internal splits and all lexical owners. */
// A signed temporal constituent may immediately precede the
// procedure it selects. Its local attachment is checked on the mother.
function timedProcedureSuccessor(starts: LexicalBoundaries, link: HpsgSign): AdviceFrame | undefined {
  const at = link.span.end;
  for (const { sign } of starts[at] ?? []) {
    if (!sign) continue;
    const heads = sign.type === "connector-sign" && emptyCalendarMarker(starts[at], sign.span.end) === sign
      ? starts[sign.span.end] : undefined;
    if (heads) {
      for (const { sign: day } of heads) if (day?.synsem.head.schedule?.dayOfWeek?.length) {
        const next = independentSuccessor(starts, day.span.end, true, true);
        if (next) return next;
      }
    }
    const time = sign.synsem.head.schedule;
    if (!time?.sourceRanges?.length || !(time.dayOfWeek?.length || time.timeOfDay?.length ||
        time.when?.length || time.frequency ||
        sign.synsem.valence.temporal?.constraints?.[0]?.value.treatmentStartOffsetDays !== undefined ||
        time.attachmentClass === "procedure" &&
          sign.synsem.valence.temporal?.constraints?.[0]?.value.relativeAdministrationInterval) ||
        sign.synsem.head.method ||
        sign.synsem.head.dose || sign.synsem.valence.instructionActions) continue;
    const next = independentSuccessor(starts, sign.span.end, true, true);
    if (next) return next;
  }
  return;
}

function preparationPhase(context: HpsgClauseContext, starts: LexicalBoundaries, sign: HpsgSign) {
  const binding = sign.synsem.head.dose?.actionBinding;
  if (!binding?.preparation || binding.administration || !binding.argument.quantity ||
      binding.frame.polarity || binding.frame.modality || sign.synsem.valence.instructionCondition ||
      binding.frame.span.start !== context.tokens[sign.span.start].sourceStart ||
      binding.frame.span.end !== context.tokens[sign.span.end - 1].sourceEnd) return;
  const owner = selectedActionOrigin(binding.frame);
  const steps: AdviceFrame[] = [owner];
  let previous: HpsgSign | undefined = sign;
  let end = sign.span.end;
  while (end < context.limit) {
    const link = starts[end]?.find(({ sign }) => sign?.type === "connector-sign" &&
      sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
      sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then)?.sign;
    // Juxtaposition can continue the nominal chain when the previous
    // signed projection covers its entire argument and every lexical
    // successor selects one independent procedural Action.
    const edge: HpsgSign | undefined = link ?? previous;
    if (!edge) return;
    const adjacent = independentSuccessor(starts, edge, true, true);
    const next = adjacent ?? (link && !link.synsem.cont.instructionRelationMarkers![0].implicit
      ? timedProcedureSuccessor(starts, link) : undefined);
    if (!next || next.modality || next.polarity || next.force !== AdviceForce.Sequence ||
        !frameActionDefinition(next, context.options)?.procedural) return;
    // A direct anatomical object can start an independent operation.
    // The completed mother must still prove its Site and coordination.
    const direct = next.args.length === 1 &&
      next.args[0].role === AdviceArgumentRole.Site && !next.args[0].relation;
    if (link && !link.synsem.cont.instructionRelationMarkers![0].implicit) {
      if (adjacent) {
        if (!direct && steps.length === 1 || alignedSequenceLink(starts, end) !== link) return;
      } else {
        if (!direct) return;
        let body = link.span.end;
        while (body < context.limit && context.tokens[body].sourceEnd <= next.span.end) body++;
        const event = starts[body]?.find(({ sign }) => sign?.type === "event-complement-phrase" &&
          sign.synsem.cont.eventSelections?.some(e => e.timing?.schedule.activityTiming?.length))?.sign;
        if (!event) return;
        return { start: sign.span.start, end, following: link.span.end, steps,
          next: selectedActionOrigin(next), fronted: event.span };
      }
      return { start: sign.span.start, end, following: link.span.end, steps, next: selectedActionOrigin(next) };
    }
    const marker = link?.synsem.cont.coordinationMarker;
    if (marker && !marker.implicit ||
        link && starts[end]?.some(({ sign }) => sign !== link &&
          (sign?.type !== "event-coordinator-sign" || sign.span.end !== link.span.end)) ||
        !next.args.length ||
        next.args.some(arg => !arg.span || arg.role === AdviceArgumentRole.Time ||
          arg.role === AdviceArgumentRole.Duration || arg.role === AdviceArgumentRole.Manner)) return;
    if (direct) return { start: sign.span.start, end, following: edge.span.end, steps, next: selectedActionOrigin(next) };
    const start: number = edge.span.end;
    end = start;
    while (end < context.limit && context.tokens[end].sourceEnd <= next.span.end) end++;
    if (end <= start || context.tokens[end - 1].sourceEnd !== next.span.end) return;
    previous = undefined;
    for (const { sign: reading } of starts[start] ?? []) {
      if (!reading || reading.span.end > end || reading.synsem.head.dose || reading.synsem.head.schedule ||
          reading.synsem.head.method?.headClass === "administration") return;
      if (reading.span.end === end && reading.synsem.valence.instructionActions?.length) previous = reading;
    }
    steps.push(selectedActionOrigin(next));
  }
}

/** The Event selects a lexical head. An explicit directive can project
 * that same head with its own force. Require the signed occurrence and
 * every original argument on both readings. Keep the selected directive
 * and its scope intact on the actual member. */
function selectsActivityOwner(s: HpsgSynsem, owner: AdviceFrame, selected: AdviceFrame): boolean {
  const origin = selectedActionOrigin(selected);
  if (origin === owner) return true;
  // A shared polarity can change the force of the next Action as
  // well. Its coordination must retain the full scope competition.
  if (origin.span.end !== owner.span.end || origin.span.start >= owner.span.start ||
      s.valence.instructionActions?.some(action => action.polaritySource === "shared")) return false;
  const plain = intrinsicActionDirective(owner), marked = intrinsicActionDirective(origin);
  return !!plain && !plain.explicit && !!marked?.explicit && !marked.dependent &&
    marked.head.start === plain.head.start && marked.head.end === plain.head.end &&
    (s.valence.instructionActions?.indexOf(selected) ?? -1) >= 0 &&
    !!s.valence.instructionDirectives?.some(d => d.frame === selected && d.explicit &&
      d.head.start === marked.head.start && d.head.end === marked.head.end) &&
    equalStructuredValues(origin.predicate, owner.predicate) && equalStructuredValues(origin.args, owner.args);
}

/** A Site procedure may govern a second, independent Action as its
 * Activity. The next explicit warning cannot supply a missing Site,
 * Activity or Substance. Require the actual selected Action at each
 * Event before advancing its coordinator. */
function activityBeforeProhibition(context: HpsgClauseContext, starts: LexicalBoundaries) {
  if (!context.clinicalCache.temporalWorkflows?.length) return;
  const parts: { site: HpsgSign; verb: HpsgSign; noun: HpsgSign; head: HpsgSign; activity: HpsgSign; marker: HpsgSign }[] = [];
  let at = 0;
  for (;;) {
    const site = sole(starts[at], s => closedProcedure(context, s));
    const actor = site?.synsem.valence.instructionActions?.[0];
    if (!site || !actor) return;
    const verb = sole(starts[at], s => s.span.end < site.span.end && s.synsem.valence.instructionActions?.[0] === actor);
    const noun = verb && sole(starts[verb.span.end], s => s.span.end === site.span.end && !!s.synsem.valence.site);
    if (!verb || !noun || !ownsProcedureSite(context, verb, site, noun)) return;
    const head = sole(starts[site.span.end], s => s.type === "event-head-sign");
    const syntax = head?.synsem.cont.eventSyntax;
    if (!head || syntax?.kind !== "head" || syntax.heads.length !== 1 ||
        syntax.heads[0].relation !== AdviceRelation.Before && syntax.heads[0].relation !== AdviceRelation.After) return;
    const activity = sole(starts[head.span.end], s => closedProcedure(context, s));
    if (activity?.synsem.head.method?.headClass !== "procedure") return;
    const then = alignedSequenceLink(starts, activity.span.end);
    const marker = then ?? sole(starts[activity.span.end], s => s.type === "connector-sign" &&
      !!s.synsem.cont.coordinationMarker?.sourceRange && !s.synsem.cont.coordinationMarker.implicit &&
      s.synsem.cont.coordinationMarker.coordination === "conjunction");
    if (!marker || then && then.synsem.cont.instructionRelationMarkers![0].implicit ||
        !then && coordinationEnd(starts, activity.span.end) !== marker.span.end) return;
    parts.push({ site, verb, noun, head, activity, marker });
    at = marker.span.end;
    if (then) break;
  }
  const warning = sole(starts[at], s => s.type === "instruction-sign" &&
    s.synsem.valence.instructionWithholding?.length === 1);
  const frame = warning?.synsem.valence.instructionActions?.[0];
  if (!warning || !frame || !warningBody(warning, 0, warning.tokens.length - 1) ||
      frame.polarity !== AdvicePolarity.Negate || frame.modality ||
      frame.args.length !== 1 || frame.args[0].role !== AdviceArgumentRole.Amount || !frame.args[0].quantity?.unit) return;
  // A single independent recurrence may also have a local Event
  // decomposition. Its whole range belongs to this same explicit head.
  const cadence = sole(starts[warning.span.end], s => s.span.end === context.limit && s.type === "schedule-sign" &&
    !!s.synsem.head.schedule?.period && !!s.synsem.head.schedule.periodUnit && !s.warnings?.length &&
    !!s.synsem.valence.temporal?.independentCadence && s.synsem.valence.temporal.recurrenceRanges?.length === 1);
  if (!cadence && warning.span.end !== context.limit) return;
  const time = cadence?.synsem.valence.temporal?.recurrenceRanges?.[0];
  if (cadence && (!time || time.start !== cadence.tokens[0].sourceStart ||
      time.end !== cadence.tokens[cadence.tokens.length - 1].sourceEnd)) return;
  // An Action can take a marked Event. Two open conjunctions cannot
  // combine. Consume the incoming marker before projecting the next one.
  const ends: Set<number>[] = [];
  const joins: { start: number; end: number; left?: HpsgSign; right?: HpsgSign }[] = [];
  function join(start: number, cut: number, end: number, left?: HpsgSign, right?: HpsgSign) {
    joins[cut] = { start, end, left, right };
    (ends[start] ??= new Set()).add(end);
  }
  for (const { site, verb, noun, head, activity, marker } of parts) {
    const start = site.span.start;
    const forward = !cadence && marker.span.end === at;
    const internal = start > 0 && !!marker.synsem.cont.coordinationMarker;
    const end = internal || forward ? activity.span.end : marker.span.end;
    // Only the left edge contributes the independent Site slot. Each
    // later procedure already owns that nominal on its selected frame.
    if (!start) join(start, verb.span.end, site.span.end, verb, noun);
    join(head.span.start, head.span.end, activity.span.end, head, activity);
    if (!forward) join(internal ? 0 : head.span.start, activity.span.end, marker.span.end, undefined, marker);
    join(start, site.span.end, end, start ? site : undefined);
    if (start) join(0, start, end);
  }
  if (cadence) {
    join(at, warning.span.end, context.limit, warning, cadence);
    join(0, at, context.limit);
  } else {
    // An already complete right daughter can take Then immediately.
    // Retain this earlier native tie and its evidence order.
    const last = parts[parts.length - 1].marker;
    join(last.span.start, at, context.limit, last, warning);
    join(0, last.span.start, context.limit);
  }
  const admits = (a: number, b: number) => !!ends[a]?.has(b);
  return {
    admits, admitsStaged: admits,
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      const j = joins[left.span.end];
      if (!j || j.start !== left.span.start || j.end !== right.span.end ||
          j.left && j.left !== left || j.right && j.right !== right) return false;
      if (!j.start && left.span.end === parts[0].site.span.end && !left.synsem.valence.site) return false;
      return !right.synsem.valence.patientInstruction && !left.synsem.valence.patientInstruction;
    },
    owns(root: HpsgSign) {
      const { valence, cont, head } = root.synsem;
      const actions = valence.instructionActions, events = cont.eventSelections;
      if (head.dose || head.schedule || actions?.length !== parts.length + 1 || events?.length !== parts.length) return false;
      const negative = actions[parts.length];
      if (negative.polarity !== AdvicePolarity.Negate || selectedActionOrigin(negative) !== selectedActionOrigin(frame) ||
          !!time && !negative.args.some(a => a.role === AdviceArgumentRole.Time &&
            a.span?.start === time.start && a.span.end === time.end)) return false;
      for (let i = 0; i < parts.length; i++) {
        const { site, activity, marker } = parts[i], action = actions[i], event = events[i];
        const embedded = event.daughters[0]?.nominal.actionSynsem?.valence.instructionActions?.[0];
        if (selectedActionOrigin(action) !== selectedActionOrigin(site.synsem.valence.instructionActions![0]) ||
            event.owner !== action || event.start !== site.span.end || event.end !== activity.span.end || !embedded ||
            selectedActionOrigin(embedded) !== selectedActionOrigin(activity.synsem.valence.instructionActions![0])) return false;
        if (i + 1 < parts.length) {
          const link = valence.instructionCoordinations?.[i];
          if (!link || link.coordination !== "conjunction" || link.left !== action || link.right !== actions[i + 1] ||
              link.sourceRange.start !== marker.tokens[0].sourceStart) return false;
        } else if (!cont.instructionRelations?.some(r => r.from.action === action &&
          r.to.action === negative && r.kind === AdviceRelation.Then)) return false;
      }
      return true;
    }
  };
}

/** Project the incident Action required by an Activity or nominal.
 * The complete Event and its selected owner remain distinct daughters.
 * A connector can mark that owner before its arguments have closed.
 * A free Event, an unfilled peer or a shared Site leaves both attachments
 * in competition. Nothing here produces or ranks a new sign. */
function activityDomains(context: HpsgClauseContext, starts: LexicalBoundaries,
  scope?: "recipients" | "arguments" | "activities" | "staged") {
  // Across a staged directive boundary the transferred Amount
  // and its receiving Method can jointly select several Times.
  // Only a complete measured dependency can displace that producer.
  const staged = scope === "staged";
  if (staged && !starts[0]?.some(({ sign }) => sign?.synsem.head.dose?.actionBinding?.preparation)) return;
  const joint = !!scope && !staged, local = scope === "activities";
  const { tokens, limit } = context;
  type Edge = { head: number; end: number; owner: AdviceFrame; next: AdviceFrame } &
    ({ event: HpsgSign; pair?: ActivityPair; alternative?: { right: AdviceFrame; marker: TextRange } } |
     { argument: AdviceFrame["args"][number] });
  let edges: Edge[] | undefined;
  for (let start = 1; start < limit; start++) {
    const readings = starts[start];
    if (!readings || readings.length < 2) continue;
    const head = readings.find(({ sign }) => sign?.type === "event-head-sign")?.sign;
    if (!head) continue;
    const phrase = readings.find(({ sign }) => sign?.type === "event-complement-phrase")?.sign;
    const activity = selectedActivity(head, phrase);
    if (!activity?.nominal.temporalActivity || !activity.event.timing || activity.event.owner ||
        readings.some(({ sign }) => sign !== head && sign !== phrase &&
          (sign?.synsem.cont.eventSyntax || sign?.synsem.cont.eventSelections))) continue;
    const end = activity.phrase.span.end;
    const connector = starts[end]?.find(({ sign }) => sign?.type === "connector-sign" &&
      (sign.synsem.cont.coordinationMarker || sign.synsem.cont.instructionRelationMarkers?.some(
        marker => marker.kind === AdviceRelation.Then)))?.sign;
    // A fully selected Event can immediately precede another command.
    // Use its real end for lexical lookup. Only a signed marker can
    // introduce a relation between the two heads.
    const next = independentSuccessor(starts, connector ?? activity.phrase, true, true);
    if (!next || next.modality || next.polarity || !next.args.some(arg => arg.span &&
        arg.role !== AdviceArgumentRole.Manner && (arg.role !== AdviceArgumentRole.Time || next.args.length === 1))) continue;
    // The last selecting head can project several lexical views. A
    // competing origin, a reference or a dependent head keeps the Event open.
    let owner: AdviceFrame | undefined;
    let competing = false;
    for (let at = start - 1; at >= 0; at--) {
      const row = starts[at];
      if (!row) continue;
      for (const { sign } of row) {
        if (!sign || sign.span.end > start) continue;
        for (const frame of sign.synsem.valence.instructionActions ?? []) {
          if (frame.span.start !== tokens[at].sourceStart) continue;
          const origin = selectedActionOrigin(frame);
          if (frame.span.end > tokens[start - 1].sourceEnd || frame.modality || frame.polarity ||
              sign.synsem.valence.instructionReferences?.length || owner && owner !== origin) competing = true;
          owner = origin;
        }
      }
      if (competing) break;
      if (!owner) {
        if (row.some(({ sign }) => sign?.synsem.cont.coordinationMarker)) break;
        continue;
      }
      if (!owner.args.some(arg => arg.span && arg.role !== AdviceArgumentRole.Manner)) break;
      // Repeated anatomy need not imply a shared argument. An overt
      // conjunction and two disjoint authored Sites distinguish the
      // two occurrences even when their concepts or codes coincide.
      const link = connector?.synsem.cont.coordinationMarker;
      if (owner.args.some(arg => arg.role === AdviceArgumentRole.Site && next.args.some(other =>
          other.role === arg.role && (arg.conceptId && arg.conceptId === other.conceptId ||
            codingEquivalent(arg.coding, other.coding)) &&
          !(link?.coordination === "conjunction" && !link.implicit && arg.span && other.span &&
            arg.span.end <= activity.event.source.start && link.sourceRange && link.sourceRange.end <= other.span.start)))) break;
      // Two overtly coordinated Actions with their own Events can
      // project a single member. Retain the exact marker and second
      // Event for the same adjacent pair, in source order.
      const prior = edges?.[edges.length - 1];
      // In the native chart a second coordinating edge can observe
      // the first pair as one member. A registered Action can observe
      // the pair directly before either branch is finished.
      if (prior && "event" in prior && prior.next === owner &&
          (joint || connector?.synsem.cont.coordinationMarker?.coordination === "conjunction")) {
        const link = starts[prior.end]?.find(({ sign }) => sign?.type === "connector-sign" &&
          sign.span.end === at && sign.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
          !sign.synsem.cont.coordinationMarker.implicit)?.sign;
        const marker = link?.synsem.cont.coordinationMarker?.sourceRange;
        if (marker) prior.pair = { right: owner, event: activity.event.source, marker };
      }
      const target = selectedActionOrigin(next);
      const edge: Edge = { head: at, end, event: activity.phrase, owner, next: target };
      // The same disjunction may join two local Actions within a member.
      // Its source and both signed endpoints must survive on that reading.
      if (local && link?.coordination === "disjunction" && !link.implicit && link.sourceRange)
        edge.alternative = { right: target, marker: link.sourceRange };
      (edges ??= []).push(edge);
      break;
    }
  }
  // A signed Action can supply an entire selected nominal even
  // where its Method and nominal are separate lexical daughters.
  // Use the same ownership interval and leave its interior readings live.
  let selectedEnd = -1;
  const native = canPlanNativeUnification(context.deps);
  const nominalLimit = native ? limit : joint ? 1 : 0;
  for (let head = 0; head < nominalLimit; head++) {
    const row = starts[head];
    if (!row?.some(x => x.sign?.synsem.valence.instructionActions?.length)) continue;
    // A lexical head can also start inside another occurrence. In
    // particular a support verb and its procedural head can overlap.
    const nested = tokens[head].sourceStart < selectedEnd;
    for (const { sign } of row) for (const action of sign?.synsem.valence.instructionActions ?? [])
      if (action.span.end > selectedEnd) selectedEnd = action.span.end;
    if (nested) continue;
    const frame = independentSuccessor(starts, head, true, true);
    if (!frame || frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence ||
        frame.args.some(a => a.role === AdviceArgumentRole.Time || a.role === AdviceArgumentRole.Duration)) continue;
    // A qualitative Amount modifying a selected Substance is part of
    // the same nominal. A measured quantity can be transferred instead.
    const argument = frame.args.find(a => a.span?.end === frame.span.end &&
      (a.role !== AdviceArgumentRole.Amount || !a.quantity && frame.args.some(other =>
        other.role === AdviceArgumentRole.Substance && other.span?.end === a.span?.start)));
    if (!argument) continue;
    let end = head + 1;
    while (end < limit && tokens[end].sourceEnd <= frame.span.end) end++;
    if (end <= head + 1 || end >= limit || tokens[end - 1].sourceEnd !== frame.span.end) continue;
    const marker = starts[end]?.find(({ sign }) => sign?.type === "connector-sign" &&
      (sign.synsem.cont.coordinationMarker || sign.synsem.cont.instructionRelationMarkers?.some(
        m => m.kind === AdviceRelation.Then)))?.sign;
    // An initial transfer can select its Destination before another
    // overt Action even where there is no separating connector.
    if (!native && (marker && !local || argument.role !== AdviceArgumentRole.Destination ||
        !frame.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity))) continue;
    const next = independentSuccessor(starts, marker ?? end, true, true);
    if (!next?.args.length || next.modality || next.polarity || next.force !== AdviceForce.Sequence) continue;
    (edges ??= []).push({ head, end, argument, owner: selectedActionOrigin(frame), next: selectedActionOrigin(next) });
  }
  if (!edges) return;
  const required = edges;
  // A shared prohibition has to reach its own head before it can
  // introduce another measured Action. Follow the actual OR daughters
  // back through the selected nominal arguments to that overt head.
  function coordinatedWarning() {
    for (let i = required.length - 1; i >= 0; i--) {
      const last = required[i];
      if (!("argument" in last) || !last.head || !last.next.args.some(a => a.role === AdviceArgumentRole.Amount)) continue;
      const boundary = soleSequenceLink(starts[last.end]);
      if (!boundary || measuredSuccessor(starts, boundary) !== last.next) continue;
      const pairs: { right: AdviceFrame; range: TextRange }[] = [];
      let at = i;
      for (;;) {
        const edge = required[at];
        const link = starts[edge.head - 1]?.find(x => x.sign?.span.end === edge.head &&
          x.sign.synsem.cont.coordinationMarker?.coordination === "disjunction")?.sign;
        const marker = link?.synsem.cont.coordinationMarker;
        if (!link || marker?.implicit || !marker?.sourceRange) break;
        pairs.push({ right: edge.owner, range: marker.sourceRange });
        const prior = required[at - 1];
        if (prior && "argument" in prior && prior.next === edge.owner && prior.end === link.span.start) {
          at--;
          continue;
        }
        for (let start = link.span.start - 1; start >= 0; start--) {
          const reading = starts[start]?.find(x => x.sign && completeWarning(x.sign, link.span.start))?.sign;
          const frame = reading?.synsem.valence.instructionActions?.[0];
          if (frame?.polarity === AdvicePolarity.Negate)
            return { first: selectedActionOrigin(frame), pairs, boundary, next: last.next };
        }
        break;
      }
    }
  }
  const warning = coordinatedWarning();
  const initial = required[0];
  const compound = "event" in initial && !!initial.pair;
  const choice = local ? required.find(edge => "event" in edge && edge.alternative) : undefined;
  if (local && !choice) return;
  // A preceding compound can take the completed alternative. Keep the
  // second head and its selected Activity together before combining it
  // with the earlier operations. A direct preparation retains both orders.
  const last = compound && choice ? tokenSpanForSource(context, choice.next.span) : undefined;
  const terminal = last && localActivity(starts, last.end);
  const closed = terminal?.phrase.span.end === limit ? terminal : undefined;
  // A preceding procedure can collect an owner before its Event.
  // Keep this opening when the next action supplies a shared Amount.
  // With a separate measured head the two programs remain independent.
  function sharedAmount() {
    let selected: AdviceFrame["args"][number] | undefined;
    for (const row of starts) for (const { sign } of row ?? []) {
      const dose = sign?.synsem.head.dose;
      if (!dose || dose.defaulted) continue;
      const binding = dose.actionBinding;
      if (binding?.preparation !== "amount" || binding.administration ||
          selected && selected !== binding.argument) return;
      selected = binding.argument;
    }
    return selected;
  }
  const amount = required.some(edge => "event" in edge && edge.head &&
    edge.next.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)) ? sharedAmount() : undefined;
  // Consecutive procedural Actions share a left projection. A right
  // suffix beginning at an interior Action only re-associates that
  // projection. Leave a potential recipient, treatment locus or open
  // measured transfer to compete in the chart. An initial administration
  // can also license this projection when it has its own timing.
  function procedurePrefix() {
    if (required.length < 2 || !canPlanNativeUnification(context.deps)) return;
    const positions = new Map<number, Edge>();
    let first = required[0];
    for (const edge of required) {
      if (positions.has(edge.head)) return;
      positions.set(edge.head, edge);
      if (edge.head < first.head) first = edge;
    }
    if (first.head) {
      const entry = starts[first.head - 1]?.some(({ sign }) => sign?.type === "connector-sign" &&
        sign.span.end === first.head && sign.synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Then)
        ? first.head - 1 : first.head;
      if (!entry || !starts[0]?.some(({ sign }) => {
        const action = sign?.synsem.valence.instructionActions?.[0];
        return sign?.synsem.head.method?.headClass === "administration" &&
          action?.span.end === tokens[entry - 1].sourceEnd && action.args.some(a => a.role === AdviceArgumentRole.Time);
      })) return;
    }
    const procedural = (edge: Edge) => starts[edge.head]?.every(({ sign }) => {
      if (!sign || sign.warnings?.length || sign.synsem.head.schedule || sign.synsem.valence.instructionCondition) return false;
      const method = sign.synsem.head.method, actions = sign.synsem.valence.instructionActions;
      return (!method || method.procedureHead) && actions?.length === 1 && selectedActionOrigin(actions[0]) === edge.owner;
    });
    if (!procedural(first) || !independentSuccessor(starts, first.head, true, true)) return;
    const ends = new Map<number, number>();
    const pairs: { left: Edge; right: Edge; link?: HpsgSign }[] = [];
    let measured = false;
    for (let left = first;;) {
      const link = starts[left.end]?.find(({ sign }) => sign?.type === "connector-sign")?.sign;
      const marker = link?.synsem.cont.instructionRelationMarkers;
      if (link && (marker?.length !== 1 || marker[0].kind !== AdviceRelation.Then ||
          link.synsem.cont.coordinationMarker && !link.synsem.cont.coordinationMarker.implicit)) break;
      const right = positions.get(link?.span.end ?? left.end);
      if (!right || right.owner !== left.next || !procedural(right) ||
          right.owner.args.some(a => a.role === AdviceArgumentRole.Site)) break;
      measured ||= !!starts[left.head]?.some(x => x.sign?.synsem.head.dose) ||
        !!starts[right.head]?.some(x => x.sign?.synsem.head.dose);
      if (!link && measured || measuredProcedurePair(right.owner, right.next)) break;
      ends.set(right.head, right.end);
      if (link) ends.set(left.end, right.end);
      pairs.push({ left, right, link });
      left = right;
    }
    return pairs.length ? { ends, pairs } : undefined;
  }
  const prefix = procedurePrefix();
  function timedArguments(edge: Edge) {
    if (joint || edge.head || !("argument" in edge) || edge.argument.role !== AdviceArgumentRole.Destination) return;
    const transfer = starts[edge.head]?.find(({ sign }) => sign?.type === "instruction-sign" &&
      sign.span.end === edge.end && sign.synsem.head.dose?.actionBinding?.frame === edge.owner)?.sign;
    const binding = transfer?.synsem.head.dose?.actionBinding;
    if (!transfer || !binding || binding.preparation !== "amount" || binding.administration || binding.nominal ||
        !binding.argument.quantity || transfer?.warnings?.length) return;
    const start = coordinationEnd(starts, edge.end) ?? soleSequenceLink(starts[edge.end])?.span.end;
    const head = start && starts[start]?.find(x => x.sign?.type === "method-sign")?.sign;
    return head ? measuredApplicationPositions(context, starts, head, transfer, edge.next, edge.end) : undefined;
  }
  // A prepared choice can open with a compound procedure. Its first
  // overt pair can project a single Site. Each following independently
  // headed Site with its own Activity can add a complete recipient.
  // Keep those cuts provisional until the selected root proves them.
  // An implicit coordination can introduce a separate preparation step.
  // The first compound in the choice may then start at the second head.
  // Leave both placements live until the chosen branch proves its origin.
  const separateStep = initial.head > 0 && starts[initial.head - 1]?.some(({ sign }) =>
    sign?.span.end === initial.head && sign.synsem.cont.coordinationMarker?.implicit &&
    sign.synsem.cont.coordinationMarker.coordination === "conjunction");
  function recipientLinks() {
    const first = initial;
    if (!("event" in first) || !first.pair || !first.head ||
        !starts[0]?.some(({ sign }) => sign?.synsem.head.dose?.actionBinding?.preparation &&
          (sign.span.end === first.head || starts[sign.span.end]?.some(({ sign: mark }) =>
            mark?.span.end === first.head && mark.synsem.cont.instructionRelationMarkers?.some(
              link => link.kind === AdviceRelation.Then))))) return;
    if (!projectsAdministrationSite(starts, first.head, first.owner)) return;
    const links: { mark: HpsgSign; owner: AdviceFrame }[] = [];
    const localLinks: typeof links = [];
    let prior = first;
    for (const edge of required) {
      if (edge === first) continue;
      if (!("event" in edge) || edge.owner !== prior.next) return;
      const mark = starts[prior.end]?.find(({ sign }) => sign?.type === "connector-sign" &&
        sign.span.end === edge.head && sign.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
        !sign.synsem.cont.coordinationMarker.implicit)?.sign;
      if (!mark) return;
      const site = projectsAdministrationSite(starts, edge.head, edge.owner);
      const governed = site && edge.owner.args.some(a => a.role === AdviceArgumentRole.Site && a.relation);
      if (site) {
        const recipient = { mark, owner: edge.owner };
        if (prior !== first && !(separateStep && prior === required[1])) links.push(recipient);
        // A local alternative can still take the opening pair inside
        // one member. Its selected Site can host the intervening Event
        // while the next Action owns its own Activity. A procedural
        // conjunct without its own Method can accompany a governed Site.
        const opening = prior === first || prior === required[1];
        if (!opening || (projectsAdministrationSite(starts, prior.head, prior.owner) ? separateStep : !governed))
          localLinks.push(recipient);
      }
      const choice = starts[edge.end]?.find(({ sign }) => sign?.type === "connector-sign" &&
        sign.synsem.cont.coordinationMarker?.coordination === "disjunction" &&
        !sign.synsem.cont.coordinationMarker.implicit && tokens[sign.span.end]?.sourceStart === edge.next.span.start)?.sign;
      if (choice) {
        // An independent alternative selects a governed or direct Site.
        // Time inside the Action keeps its own scope competition.
        const target = edge.next.args[0];
        if (edge.next.args.length !== 1 || target.role !== AdviceArgumentRole.Site || !target.span) return;
        const projects = target.relation ? edge.owner.args.some(arg => arg.role === target.role &&
          arg.relation === target.relation && arg.span) : projectsAdministrationSite(starts, choice.span.end, edge.next);
        if (projects) return !local && links.length ? { links } : undefined;
        if (target.relation || !governed) return;
        const tail = tokenSpanForSource(context, edge.next.span);
        const end = tail && localActivity(starts, tail.end);
        const marker = choice.synsem.cont.coordinationMarker?.sourceRange;
        if (!end || !marker) return;
        const through = end.phrase.span.end;
        const course = through < limit ? activityCourse(starts[through]) : undefined;
        if (through !== limit && course?.span.end !== limit) return;
        return { links: localLinks, terminal: { left: edge.owner, right: edge.next, marker,
          event: end.event.source, course } };
      }
      prior = edge;
    }
  }
  // A text-only workflow can start at a selected Event and consume
  // subsequent timed Actions. It is redundant only along a continuous
  // chain of these exact Actions, Events and signed conjuncts.
  function activityText() {
    let shadowed: Set<HpsgSign> | undefined;
    let ends: Set<number> | undefined;
    for (let i = required.length - 2; i >= 0; i--) {
      const first = required[i], next = required[i + 1];
      if (!("event" in first) || !("event" in next) || first.pair?.right !== next.owner ||
          next.owner.span.end !== tokens[next.event.span.start - 1].sourceEnd) {
        ends?.clear();
        continue;
      }
      (ends ??= new Set()).add(next.end);
      for (const { sign } of starts[first.event.span.start] ?? []) {
        if (sign && ends.has(sign.span.end) && workflowTextStart(context, sign) === first.event.span.start) {
          (shadowed ??= new Set()).add(sign);
        }
      }
    }
    return shadowed;
  }
  // A complete preparation is already signed through its last argument.
  // Across explicit alternatives the measured Method takes its Amount
  // and first Time locally. Each further Time opens a separate branch.
  function timedAlternative(edge: Edge) {
    if (edge.head || !native || !("argument" in edge)) return;
    const choiceAt = (at: number) => starts[at]?.find(x => x.sign?.type === "connector-sign" &&
      x.sign.synsem.cont.coordinationMarker?.coordination === "disjunction" &&
      !x.sign.synsem.cont.coordinationMarker.implicit)?.sign;
    const marker = choiceAt(edge.end);
    if (!marker || !starts[0]?.some(({ sign }) => sign?.type === "instruction-sign" &&
        sign.span.end === edge.end && !sign.warnings?.length && !sign.synsem.head.schedule &&
        sign.synsem.head.dose?.actionBinding?.preparation &&
        selectedActionOrigin(sign.synsem.head.dose.actionBinding.frame) === edge.owner)) return;
    const onset = marker.span.end;
    const method = starts[onset]?.find(x => x.sign?.type === "method-sign" &&
      x.sign.synsem.head.method?.headClass === "administration" &&
      x.sign.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) === edge.next))?.sign;
    if (!method) return;
    const quantity = edge.next.args.find(a => a.role === AdviceArgumentRole.Amount && a.quantity?.unit);
    if (!quantity?.span) return;
    const amount = starts[method.span.end]?.find(x => x.sign?.type === "dose-sign" &&
      x.sign.synsem.head.dose?.actionBinding?.argument === quantity &&
      selectedActionOrigin(x.sign.synsem.head.dose.actionBinding.frame) === edge.next)?.sign;
    if (!amount) return;
    const end = firstSelectedTimeEnd(starts, amount.span.end, quantity.span, edge.next);
    if (!end) return;
    const clockAt = (at: number, until?: number) => starts[at]?.find(({ sign }) =>
      sign?.type === "schedule-sign" && sign.synsem.head.schedule?.timeOfDay?.length === 1 &&
      sign.synsem.valence.temporal?.clocks?.length === 1 &&
      (!until || tokens[sign.span.end - 1].sourceEnd === until))?.sign;
    const clock = clockAt(amount.span.end, end);
    if (!clock) return;
    const branch = (link: HpsgSign, time: HpsgSign) => ({
      range: link.synsem.cont.coordinationMarker!.sourceRange,
      point: time.synsem.valence.temporal!.clocks![0]
    });
    const branches = [branch(marker, clock)], tails = new Map<number, number>();
    let last = clock.span.end;
    while (tokens[last - 1].sourceEnd < edge.next.span.end) {
      const link = choiceAt(last), time = link && clockAt(link.span.end);
      if (!link || !time) return;
      branches.push(branch(link, time));
      tails.set(last, time.span.end);
      last = time.span.end;
    }
    if (tokens[last - 1].sourceEnd !== edge.next.span.end || last !== limit &&
        (last + 1 !== limit || !soleSequenceLink(starts[last])?.synsem.cont.instructionRelationMarkers?.[0].implicit)) return;
    return { onset, quantity, amount: amount.span.end, end: clock.span.end, branches, tails, last };
  }
  const alternative = !staged && required.length === 1 && timedAlternative(initial);
  const timed = timedArguments(required[0]);
  // A complete Action and a Method with a governed Site can
  // each select a local Activity. Keep the overt Site governor on
  // the Method and all nominal readings inside the Site. Combine
  // the two timed Actions only at their signed conjunction.
  function conjoinedActivities(edge: Edge) {
    if (!("event" in edge) || edge.head) return;
    const action = edge.event.span.start;
    const complete = starts[edge.head]?.some(({ sign }) =>
      sign?.span.end === action && !sign.warnings?.length &&
      sign.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) === edge.owner));
    if (!complete && !starts[edge.head]?.some(({ sign }) => sign?.synsem.head.method?.procedureHead &&
        selectedActionOwnsMethod(edge.owner, sign.synsem.head.method) &&
        starts[sign.span.end]?.some(({ sign: site }) => site?.type === "site-sign" &&
          site.span.end === action && site.synsem.valence.site?.range?.end === edge.owner.span.end))) return;
    const arg = edge.next.args[0];
    if (edge.next.args.length !== 1 || arg.role !== AdviceArgumentRole.Site || !arg.span ||
        !arg.relation || arg.span.end !== edge.next.span.end) return;
    const link = starts[edge.end]?.find(({ sign }) => sign?.type === "connector-sign" &&
      sign.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
    const marker = link?.synsem.cont.coordinationMarker;
    if (!link || marker?.implicit || !marker?.sourceRange) return;
    const right = link.span.end, target = tokenSpanForSource(context, arg.span);
    const time = target && localActivity(starts, target.end);
    if (!target || !time || time.phrase.span.end !== limit) return;
    const method = starts[right]?.find(({ sign }) => sign?.synsem.head.method?.headClass === "administration" &&
      selectedActionOwnsMethod(edge.next, sign.synsem.head.method))?.sign;
    if (!method) return;
    const readings = starts[method.span.end];
    // A free governor is marked on the Method. A bound governor is
    // part of the Site sign, leaving the Method open to the conjunction.
    const free = readings?.some(({ sign }) => sign?.type === "connector-sign" &&
      sign.span.end === target.start && !sign.synsem.cont.coordinationMarker);
    if (!free && !readings?.some(({ sign }) => sign?.type === "site-sign" && sign.span.end === target.end &&
        sign.synsem.valence.site?.locativeGovernor === arg.relation)) return;
    return { right, target, free, procedure: complete ? undefined : action, method: method.span.end, marker: marker.sourceRange, event: time.event.source };
  }
  const conjoined = required.length === 1 && !joint && !staged && conjoinedActivities(initial);
  if (staged && !timed) return;
  const demand = scope !== "arguments" && !timed ? recipientLinks() : undefined;
  const links = demand?.links;
  const shadowed = demand && activityText();
  const course = demand?.terminal?.course;
  const boundary = demand?.terminal && initial.head ? soleSequenceLink(starts[initial.head - 1]) : undefined;
  const step = boundary?.span.end === initial.head &&
    boundary.synsem.cont.instructionRelationMarkers?.[0].implicit ? boundary : undefined;
  // Once a daughter has consumed the head and the complete Event,
  // no outside token can supply either source again. An unbound
  // Event may still take its owner from the projected Site. Leave
  // attachment and the precise conjunction to the final proof.
  const supported = links && new WeakMap<HpsgSign, boolean>();
  function carriesEvents(sign: HpsgSign) {
    const { start, end } = sign.span;
    if (end < initial.end || sign.consumedTokenIndices.length !== end - start) return true;
    const old = supported!.get(sign);
    if (old !== undefined) return old;
    let ok = true;
    for (const edge of required) {
      if (!("event" in edge) || edge.end > end) break;
      if (edge.head < start) continue;
      const source = edge.event.synsem.cont.eventSelections![0].source;
      const carries = (s: HpsgSynsem) => {
        if (!s.valence.instructionActions?.some(a => selectedActionOrigin(a) === edge.owner)) return false;
        const site = s.valence.site?.actionOwner;
        return s.cont.eventSelections?.some(e => e.source.start === source.start && e.source.end === source.end &&
          (e.owner ? selectsActivityOwner(s, edge.owner, e.owner) : !site || selectedActionOrigin(site) === edge.owner));
      };
      const members = sign.synsem.cont.utterance?.members;
      if (!(members ? members.some(m => carries(m.synsem)) : carries(sign.synsem))) {
        ok = false;
        break;
      }
    }
    supported!.set(sign, ok);
    return ok;
  }
  // A disjunction makes all members of its left operand alternatives.
  // The preparation stays outside. Once it joins the compound recipient,
  // one daughter must already have opened that branch. A separate first
  // procedure can leave the opening to the following recipient.
  function opensBranch(sign: HpsgSign): boolean {
    return !!sign.synsem.cont.utterance?.members.some(member => {
      if (!member.choice) return false;
      const owner = compoundRecipientOrigin(member);
      return owner === initial.owner || !!separateStep && owner === required[1].owner;
    });
  }
  // Enter a signed recipient chain through its first member. A connector
  // may introduce the full branch or a separate opening procedure. Only
  // project endpoints through the last witnessed Event. A following
  // alternative can select a further Course and continue independently.
  function joins(left: HpsgSign, right: HpsgSign): boolean {
    if (shadowed && (shadowed.has(left) || shadowed.has(right))) return false;
    // A shared Course attaches to the completed alternative. Attaching
    // the last Event with it can copy that Event into earlier members.
    if (course && left.span.start < course.span.start && right.span.end > course.span.start &&
        (left.span.start || left.span.end !== course.span.start || right !== course)) return false;
    const start = left.span.start, end = right.span.end;
    const first = links![0]?.mark.span.start;
    if (!demand!.terminal && !start && end > (separateStep ? initial.end : initial.head) &&
        !opensBranch(left) && !opensBranch(right)) return false;
    if (first !== undefined && start < first && end > first) {
      if (start > initial.head && (demand!.terminal || !separateStep ||
          start !== initial.end && start !== required[1].head)) return false;
      if (end < required[required.length - 1].end && !required.some(edge => edge.end === end)) return false;
    }
    // An independent preparation can receive the opening Method and its
    // Site before its Event. Further complete recipients attach through
    // their own links, with a shared Course outside the local alternative.
    if (step && start <= step.span.start && end > initial.head && end !== limit && end !== course?.span.start &&
        end !== initial.end && !(start === step.span.start && "event" in initial && end === initial.event.span.start) &&
        !links!.some(({ mark }) => mark.span.start === end)) return false;
    // A pending Event may project across its marked peer. A Site
    // inside its governor cannot become that Event or extend the pair.
    if (joint) for (const edge of required) {
      if (!("event" in edge) || edge.head >= start) break;
      if (start >= edge.end || end <= edge.end) continue;
      if (start !== edge.event.span.start || edge.pair && tokens[end - 1].sourceEnd > edge.pair.event.end) return false;
    }
    if (step && !retainsMemberLink(context, left, right, step, "independent")) return false;
    for (const { mark } of links!) {
      if (mark.span.start >= right.span.end) break;
      if (!retainsMemberLink(context, left, right, mark, "coordination")) return false;
    }
    return carriesEvents(left) && carriesEvents(right);
  }
  function covers(root: HpsgSign): boolean {
    const u = root.synsem.cont.utterance;
    if (!u || !demand) return false;
    if (demand.terminal) {
      const last = demand.terminal;
      if (step) {
        const entry = u.links[0], range = step.synsem.cont.instructionRelationMarkers![0].sourceRange;
        if (!range || entry?.kind !== "independent" || !entry.implicit || entry.condition ||
            entry.sourceRange.start !== range.start || entry.sourceRange.end !== range.end) return false;
      }
      if (course) {
        const bound = course.synsem.head.schedule!;
        const range = course.synsem.valence.temporal!.durations![0].sourceRange;
        for (let i = 0; i < u.members.length; i++) {
          const actual = u.members[i].synsem.head.schedule;
          if (!i && step) {
            if (actual?.duration !== undefined) return false;
          } else if (!actual || actual.duration !== bound.duration || actual.durationUnit !== bound.durationUnit ||
              !actual.sourceRanges?.some(r => r.start === range.start && r.end === range.end)) return false;
          if (i + 1 < u.members.length && u.members[i].synsem.cont.eventSelections?.some(e =>
              e.source.start === last.event.start && e.source.end === last.event.end)) return false;
        }
      }
      const member = u.members[u.members.length - 1].synsem;
      if (!member.cont.eventSelections?.some(event => event.owner && selectedActionOrigin(event.owner) === last.right &&
            event.source.start === last.event.start && event.source.end === last.event.end) ||
          !member.valence.instructionCoordinations?.some(link => !link.implicit && link.coordination === "disjunction" &&
            link.sourceRange.start === last.marker.start && link.sourceRange.end === last.marker.end &&
            selectedActionOrigin(link.right) === last.right &&
            selectedActionOrigin(link.left) === last.left)) return false;
    }
    function initialBranch() {
      if (!u || !coordinatedPreparation(root, true)) return;
      let index = 1;
      if (separateStep && !u.members[1]?.choice) {
        const owner = u.members[1]?.synsem.valence.site?.actionOwner;
        if (!owner || selectedActionOrigin(owner) !== initial.owner) return;
        index++;
      }
      const start = u.members[index];
      if (start?.choice && compoundRecipientOrigin(start) === required[index - 1].owner)
        return start.choice;
    }
    const branch = demand.terminal ? undefined : initialBranch();
    if (!demand.terminal && !branch) return false;
    let i = branch ? 1 : 0;
    for (const { mark, owner } of demand.links) {
      const source = mark.synsem.cont.coordinationMarker!.sourceRange;
      if (!source) return false;
      while (i < u.links.length && u.links[i].sourceRange.start < source.start) i++;
      const edge = u.links[i++];
      if (!edge || edge.kind !== "coordination" || edge.implicit || edge.condition ||
          edge.sourceRange.start !== source.start || edge.sourceRange.end !== source.end) return false;
      const member = u.members[edge.to], site = member.synsem.valence.site?.actionOwner;
      if (!site || selectedActionOrigin(site) !== owner || (branch ?
          member.choice?.groupId !== branch.groupId || member.choice.branchId !== branch.branchId : member.choice))
        return false;
    }
    return true;
  }
  // A direct operation can take the prepared Amount before it
  // completes its Event. A later Action with a distinct measured
  // complement cannot require that same Amount.
  const prepared = required.find(edge => "event" in edge && edge.head &&
    edge.owner.args.some(arg => arg.role === AdviceArgumentRole.Site && !arg.relation) &&
    edge.next.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity) &&
    edge.next.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.relation) &&
    starts[0]?.some(({ sign }) => sign?.synsem.head.dose?.actionBinding?.preparation));
  // A crossing has exactly one endpoint strictly inside its signed
  // interval. Keep every overlapping obligation at that endpoint, and
  // keep Event attachment independent of any nominal with the same head.
  const interior: Edge[][] = [];
  const eventsAt: Extract<Edge, { event: HpsgSign }>[][] = [];
  for (const edge of required) {
    if ("event" in edge) (eventsAt[edge.event.span.start] ??= []).push(edge);
    for (let i = edge.head + 1; i < edge.end; i++) (interior[i] ??= []).push(edge);
  }
  return {
    // A selected Amount excludes the undosed rank. Likewise a local
    // alternative requires the same overt disjunction inside a member
    // that recipientScope would consume between distinct members.
    // If either proof fails, the ranked competition remains available.
    deferRank: timed?.independent || !!demand?.terminal,
    compound,
    completes(start: number, end: number) {
      return !closed && !course || !choice || start > choice.head || end <= choice.end ||
        end === limit || end === course?.span.start;
    },
    // The second Action can be lexical or already composed with its
    // Event. Preserve both attachment orders under this same marker.
    crosses(left: HpsgSign, right: HpsgSign) {
      for (const edge of eventsAt[left.span.start] ?? []) {
        // The selected Event and its marker can acquire the next Method
        // before that Method receives its nominal and local timing.
        if (local && left.span.end >= edge.end && (tokens[right.span.end - 1].sourceEnd <= edge.next.span.end ||
            right.synsem.cont.eventSelections?.length && tokens[left.span.end - 1].sourceEnd <= edge.next.span.end))
          return true;
        const pair = edge.pair;
        const link = left.synsem.cont.coordinationMarker?.sourceRange;
        if (!pair || !link || pair.marker.start !== link.start || pair.marker.end !== link.end) continue;
        if (right.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) === pair.right) ||
            left.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) === pair.right) &&
            right.synsem.cont.eventSelections?.some(e => e.source.start === pair.event.start &&
              e.source.end === pair.event.end)) return true;
      }
      return false;
    },
    admitsDaughters: timed?.joins ?? (links ? joins : undefined),
    admits(start: number, stop: number) {
      if (conjoined) {
        const { right, target, free, method, procedure } = conjoined;
        if (procedure) {
          if (!start) return stop === procedure || stop === initial.end || stop === limit;
          if (start === initial.end) return stop === limit;
          if (!free) return start === right && (stop === target.end || stop === limit);
        }
        if (!free) return !start && (stop === initial.end || stop === limit) ||
          start === initial.end && (stop === method || stop === target.end || stop === limit);
        if (!start) return stop === initial.end || stop === right || stop === limit;
        if (start === right) return stop === target.start || stop === limit;
        return start >= target.start && stop <= target.end || start === target.start && stop === limit;
      }
      if (timed && !timed.admits(start, stop)) return false;
      if (alternative) {
        if (stop <= initial.end) return false;
        if (!start) {
          if (stop !== limit && stop !== alternative.end && !alternative.tails.has(stop)) return false;
        } else if (start >= alternative.end) {
          const at = alternative.tails.get(start);
          if (stop !== at && !(stop === limit && at === alternative.last)) return false;
        } else if (start === initial.end) {
          if (stop !== alternative.end) return false;
        } else if (start !== alternative.onset || stop !== alternative.amount && stop !== alternative.end) return false;
      }
      // Preserve the independent right operand and every bracketing
      // inside the warning. Only a full prefix can cross both.
      if (warning && start && start < warning.boundary.span.start && stop > warning.boundary.span.end) return false;
      // The unobserved domain admits spans before its daughters
      // are available. Keep the marker and both signed projections
      // of the following Action for the same pair as crosses().
      if (!joint) for (const edge of eventsAt[start] ?? []) {
        if (!edge.pair) continue;
        const end = tokens[stop - 1].sourceEnd;
        if (end === edge.pair.marker.end || end === edge.next.span.end || end === edge.pair.event.end) return true;
      }
      const at = prefix?.ends.get(start);
      if (at && stop > at && !starts[at]?.some(x => x.sign?.type === "connector-sign" && x.sign.span.end === stop))
        return false;
      for (const edge of interior[start] ?? []) {
        // A destination can still take the intervening marker before
        // returning to its own transfer. It cannot take the next head.
        if (stop > edge.end &&
            !("argument" in edge && edge.argument.role === AdviceArgumentRole.Destination &&
              starts[start]?.some(({ sign }) => sign?.type === "site-sign" && sign.span.end === edge.end &&
                sign.synsem.valence.site?.range?.end === edge.argument.span?.end) &&
              starts[edge.end]?.some(({ sign }) => sign?.type === "connector-sign" && sign.span.end === stop)))
          return false;
      }
      for (const edge of interior[stop] ?? []) {
        if (start < edge.head &&
            !(!start && edge === prepared) && !(amount && "event" in edge && stop === edge.event.span.start && edge.next.args.indexOf(amount) >= 0) &&
            !starts[start]?.some(({ sign }) => sign?.type === "connector-sign" && sign.span.end === edge.head))
          return false;
      }
      return true;
    },
    unrestricted(start: number, stop: number) {
      if (alternative || conjoined) return false;
      if (timed && start < timed.end) return false;
      return !required.some(edge => start < edge.end && stop > edge.end || start < edge.head && stop > edge.head);
    },
    owns(root: HpsgSign) {
      const members = root.synsem.cont.utterance?.members ?? [root];
      // Check the actual signed edges on one recipient and the new
      // Amount on a later recipient. Otherwise reopen the competition.
      if (warning && !members.some(({ synsem }, index) => {
        const v = synsem.valence;
        if (!v.instructionActions || !v.instructionCoordinations) return false;
        const selected = selectedActionOccurrences(v.instructionActions);
        let left = warning.first;
        if (selected.current(left)?.polarity !== AdvicePolarity.Negate) return false;
        for (let i = warning.pairs.length - 1; i >= 0; i--) {
          const { right, range } = warning.pairs[i];
          if (selected.current(right)?.polaritySource !== "shared" ||
              !v.instructionCoordinations.some(edge => !edge.implicit && edge.coordination === "disjunction" &&
                selectedActionOrigin(edge.left) === left && selectedActionOrigin(edge.right) === right &&
                edge.sourceRange.start === range.start && edge.sourceRange.end === range.end)) return false;
          left = right;
        }
        return members.some((member, i) => {
          const binding = member.synsem.head.dose?.actionBinding;
          return i > index && binding && selectedActionOrigin(binding.frame) === warning.next;
        });
      })) return false;
      if (alternative) {
        const first = members[0]?.synsem.head, prep = first?.dose?.actionBinding;
        if (!prep?.preparation || first.schedule || selectedActionOrigin(prep.frame) !== initial.owner ||
            members.length !== alternative.branches.length + 1) return false;
        for (let i = 1; i < members.length; i++) {
          const right = members[i].synsem, binding = right.head.dose?.actionBinding;
          const clocks = right.valence.temporal?.clocks, link = root.synsem.cont.utterance?.links[i - 1];
          const { range, point } = alternative.branches[i - 1];
          if (link?.kind !== "alternative" || !range || link.sourceRange?.start !== range.start ||
              link.sourceRange.end !== range.end ||
              !binding || selectedActionOrigin(binding.frame) !== initial.next ||
              binding.argument !== alternative.quantity || clocks?.length !== 1 ||
              clocks[0].sourceRange.start !== point.sourceRange.start ||
              clocks[0].sourceRange.end !== point.sourceRange.end ||
              clocks[0].values[0] !== point.values[0]) return false;
        }
      }
      if (timed && !timed.owns(members, root.synsem.cont.utterance) || links && !covers(root)) return false;
      if (conjoined) {
        const { valence, cont } = root.synsem;
        const site = valence.site?.actionOwner;
        if (!site || selectedActionOrigin(site) !== initial.next ||
            !valence.instructionCoordinations?.some(link => link.coordination === "conjunction" && !link.implicit &&
              selectedActionOrigin(link.left) === initial.owner && selectedActionOrigin(link.right) === initial.next &&
              link.sourceRange.start === conjoined.marker.start && link.sourceRange.end === conjoined.marker.end) ||
            !cont.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === initial.next &&
              e.source.start === conjoined.event.start && e.source.end === conjoined.event.end)) return false;
      }
      if (closed && choice && !members.some(({ synsem }) => synsem.cont.eventSelections?.some(event =>
          event.owner && selectedActionOrigin(event.owner) === choice.next &&
          event.source.start === closed.event.source.start && event.source.end === closed.event.source.end))) return false;
      // Demand the actual signed links within one program, including
      // their direction, source identity and both selected occurrences.
      if (prefix && !members.some(({ synsem }) => prefix.pairs.every(({ left, right, link }) => {
        const marker = link?.synsem.cont.instructionRelationMarkers![0];
        return synsem.cont.instructionRelations?.some(r =>
          r.kind === AdviceRelation.Then && r.from.action && r.to.action &&
          selectedActionOrigin(r.from.action) === left.owner && selectedActionOrigin(r.to.action) === right.owner &&
          (marker ? r.sourceRange === marker.sourceRange && r.implicit === marker.implicit :
            r.implicit && r.sourceRange?.start === tokens[left.end - 1].sourceEnd &&
            r.sourceRange.end === tokens[right.head].sourceStart));
      }))) return false;
      for (const edge of required) {
        if ("argument" in edge) {
          const arg = edge.argument;
          if (!members.some(({ synsem }) => synsem.valence.instructionActions?.some(a =>
              selectedActionOrigin(a) === edge.owner && a.args.some(actual =>
                actual.role === arg.role && actual.relation === arg.relation &&
                actual.span?.start === arg.span?.start && actual.span?.end === arg.span?.end))) ||
              !members.some(({ synsem }) => synsem.valence.instructionActions?.some(a =>
                selectedActionOrigin(a) === edge.next))) return false;
          continue;
        }
        const source = edge.event.synsem.cont.eventSelections![0].source;
        if (!members.some(({ synsem }) => synsem.cont.eventSelections?.some(event =>
            event.source.start === source.start && event.source.end === source.end &&
            event.owner && selectsActivityOwner(synsem, edge.owner, event.owner)) ||
            (joint || edge.pair || edge === prepared) && conjunctEvent(synsem, edge.owner, source.start, source.end,
              edge.pair, edge.alternative)) ||
            !members.some(({ synsem }) => synsem.valence.instructionActions?.some(action =>
              selectedActionOrigin(action) === edge.next))) return false;
      }
      return true;
    }
  };
}

/** A single signed preparation owns the same ordered operations in
 * native and registered Action charts. Its span restriction is a
 * clinical projection only. It never narrows a provider request. */
function preparationGoal(context: HpsgClauseContext, starts: LexicalBoundaries,
  candidates: NonNullable<LexicalBoundaries[number]>, goal: NonNullable<ReturnType<typeof recipientScopeGoal>>) {
  for (const { sign } of candidates) {
    if (!sign?.synsem.head.dose?.actionBinding?.preparation) continue;
    const phase = preparationPhase(context, starts, sign);
    if (!phase) continue;
    const { start, end, following, steps, next, fronted } = phase;
    if (fronted && !goal.additive) return;
    // Distinct preparations can introduce competing material owners.
    for (const { sign: other } of candidates) {
      const binding = other?.synsem.head.dose?.actionBinding;
      if (binding?.preparation && selectedActionOrigin(binding.frame) !== steps[0]) return;
    }
    const support = goal.additive && independentSupportTime(context, starts, following);
    return {
      crossesTime: fronted ? (low: number, high: number) =>
        (low === end || low === following) && high <= fronted.start : undefined,
      supports: (sign: HpsgSign) => goal.supports(sign) ||
        sign.span.start === start && (sign.span.end <= following ||
          context.tokens[sign.span.end - 1].sourceEnd <= next.span.end &&
          !!sign.synsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === next)) &&
        !!sign.synsem.head.dose?.actionBinding?.preparation &&
        selectedActionOrigin(sign.synsem.head.dose.actionBinding.frame) === steps[0],
      // Either side can license the transition marker. Keep both
      // bracketings up to that edge, including the chosen proof.
      admits(low: number, high: number) {
        if (support && low < support.first && high > support.first && (low || high < context.limit)) return false;
        return fronted
          ? low >= end || high <= end || low === start && high >= fronted.end
          : low <= start || low >= end || high <= following;
      },
      owns(root: HpsgSign) {
        if (!goal.owns(root) || support && !support.owns(root)) return false;
        const u = root.synsem.cont.utterance!;
        const preparation = u.members[0].synsem;
        const binding = preparation.head.dose?.actionBinding;
        if (!binding || selectedActionOrigin(binding.frame) !== steps[0]) return false;
        let index = 0;
        for (const action of preparation.valence.instructionActions ?? []) {
          const origin = selectedActionOrigin(action);
          if (origin === steps[index]) index++;
          if (origin === next && index === steps.length) return true;
        }
        // A procedural Method with its own Site can start the next
        // member instead. Require the selected origin on that Site and
        // the same transition that delimited the measured preparation.
        const edge = u.links[0], member = u.members[1];
        const owner = member?.synsem.valence.site?.actionOwner;
        return !!(index === steps.length && owner &&
          (selectedActionOrigin(owner) === next || compoundRecipientOrigin(member) === next) &&
          (edge?.kind === "sequence" || edge?.implicit) &&
          edge.sourceRange.start === (following === end ? context.tokens[end - 1].sourceEnd : context.tokens[end].sourceStart) &&
          edge.sourceRange.end === (following === end ? context.tokens[end].sourceStart : context.tokens[following - 1].sourceEnd));
      }
    };
  }
}

function uniqueLexicalProcedure(context: HpsgClauseContext, limit: number, entries: ReturnType<LexicalLookup>) {
  let candidate: HpsgSign | undefined;
  for (const entry of entries ?? []) {
    if (entry.agendaIndex >= limit) break;
    if (!entry.sign || !closedProcedure(context, entry.sign)) continue;
    if (candidate) return undefined;
    candidate = entry.sign;
  }
  return candidate;
}

const lexicalClosure: HpsgLexicalClosure<HpsgClauseContext> = {
  daughterFactors(context, starts, partition) {
    const inputs = clinicalMemberInputs(context, starts);
    const initial = selectedInstruction(context, starts);
    // A single coordination operand can already govern several signed
    // Actions. The partition owns each actual daughter and marker, even
    // when a Calendar still needs its local governor from the chart.
    // Keep its checks on shared bounds, recipients and phase edges.
    if (!initial && partition && partition.length === inputs.length && inputs.every((input, i) => {
      const m = partition[i];
      return "daughters" in m && input.owner && m.owner === input.owner && m.start === input.start && m.end === input.end &&
        m.marker === input.marker && m.link === input.link && m.groupBound === input.groupBound &&
        !input.antecedent && !input.sharedSchedule && !input.prohibition && m.openSite === input.openSite &&
        m.daughters.length === input.daughters.length && m.daughters.every((d, j) => d === input.daughters[j]);
    })) return;
    const factors = signedMemberFactors(context, inputs, starts, at => activityDuration(starts[at]), initial ? [initial] :
      inputs.length > 1 && inputs[0].marker ? signedArguments(context, starts, inputs[0].marker.span.start) :
      inputs.length === 1 && inputs[0].link === "sequence" && inputs[0].marker && inputs[0].owner &&
        (inputs[0].end === context.limit || starts[inputs[0].end]?.some(d =>
          d.sign?.span.end === context.limit && terminalDelimiter(d.sign))) ? procedureArguments(context, starts, inputs[0].marker.span.start) :
      !inputs.length ? coordinatedActivities(context, starts) ?? procedureArguments(context, starts, context.limit) :
        undefined, at => independentSupportTime(context, starts, at, true));
    // A signed argument entirely within its own measured member still
    // uses the same live postings. The surrounding interval can enforce
    // its independent member boundaries in the same agenda.
    if (!partition && factors.dependencies.length && canPlanNativeUnification(context.deps) &&
        heldAlternatives(context, starts, factors)) return { ...factors, localArguments: true };
    if (partition && factors.dependencies.length) {
      let i = 0;
      for (const d of factors.dependencies) {
        if (!("input" in d) || d.preparation || d.reference || d.input.antecedent ||
            d.input.sharedSchedule || d.input.prohibition) return factors;
        while (i < partition.length && partition[i].start < d.start) i++;
        const m = partition[i];
        if (!m || m.start !== d.start || m.end !== d.end || m.owner !== d.owner ||
            m.marker !== d.mark || m.link !== d.kind || m.time !== d.event) return factors;
        if (!("daughters" in m) && (d.input.groupBound || d.input.prn || d.input.openSite ||
            d.input.accompaniment || d.input.calendarList || d.input.eventList || d.input.eventGovernor ||
            d.course || d.elapsed || d.postposed || d.displacement)) return factors;
      }
      return { ...factors, localArguments: true };
    }
    return factors;
  },
  fragmentDomain(context, starts) {
    const guardEnd = frontedGuardEnd(starts);
    const { inside, initialEnd, signedTime } = prohibitionInteriors(context, starts);
    const limit = Math.max(measuredConsequentBoundary(context, starts, guardEnd), initialEnd);
    return sign => {
      // A governed head or its arguments cannot start inside their directive.
      if (sign.span.start > 0 && (sign.span.start < limit || inside.has(sign.span.start))) return false;
      // A noun inside the compulsory predicate is not an independent
      // treatment site. Preserve full readings and following instructions.
      const site = sign.synsem.valence.site;
      if (sign.span.start > 0 && sign.span.start < guardEnd && site?.range &&
          site.range.end <= context.tokens[guardEnd - 1].sourceEnd &&
          !sign.synsem.head.method && !sign.synsem.head.dose && !sign.synsem.valence.instructionActions?.length)
        return false;
      const members = sign.synsem.cont.utterance?.members;
      // Do not turn a signed adjunct into a new anonymous administration.
      // An independently selected dose or method can license a fronted Time.
      const first = members?.[0]?.synsem ?? sign.synsem;
      if (signedTime.has(sign.span.start) && first.head.schedule && !first.head.dose &&
          !first.head.method && !first.valence.instructionActions?.some(frame =>
            frame.polarity !== AdvicePolarity.Negate)) return false;
      const final = members?.[members.length - 1]?.synsem ?? sign.synsem;
      if ((limit > 0 || final.cont.clinicalAdjunct?.conditionTarget?.excludedWeekdays?.length) &&
          detachedPostposedCondition(context, starts, sign.span.end, final, limit)) return false;
      if (!members) return !borrowedMeasure(context, sign.synsem, starts);
      // A shared Site licenses a second administration only in a complete
      // reading. A missing branch or qualifier can change the omitted head.
      for (let i = 1; i < members.length; i++)
        if (sharedRecipientPosition(members[i - 1], members[i])) return false;
      for (const member of members) if (borrowedMeasure(context, member.synsem, starts)) return false;
      return true;
    };
  },
  compareOwnedRoots(context, a, b) {
    if (!a.span.start && a.span.end === context.limit && a.consumedTokenIndices.length === context.limit) {
      if (ownsSafetyCondition(a, b)) return 1;
      if (ownsSafetyCondition(b, a)) return -1;
      if (linkedFrontedClock(a, b)) return 1;
      if (linkedFrontedClock(b, a)) return -1;
      const choice = recipientScope(a);
      const preferred = Number(choice) - Number(recipientScope(b));
      if (preferred) return preferred;
      if (context.clinicalCache.explicitConjunction) {
        const parallel = coordinatedPreparation(a, choice) - coordinatedPreparation(b, choice);
        if (parallel) return parallel;
        const aligned = Number(parallelMeasuredChoice(a)) - Number(parallelMeasuredChoice(b));
        if (aligned) return aligned;
      }
    }
    const indicationRank = localProcedureIndicationRanks.get(context);
    if (indicationRank && a.span.start === 0 && b.span.start === 0 &&
        a.span.end === context.limit && b.span.end === context.limit) {
      const selected = indicationRank(a) - indicationRank(b);
      if (selected) return selected;
    }
    if (context.clinicalCache.explicitConjunction && a.span.start === 0 && a.span.end === context.limit &&
        a.consumedTokenIndices.length === context.limit) {
      if (joinsPreparatoryConjunction(a, b)) return 1;
      if (joinsPreparatoryConjunction(b, a)) return -1;
    }
    if (a.span.start === 0 && a.synsem.cont.utterance && b.synsem.cont.utterance &&
        a.consumedTokenIndices.length === a.span.end) {
      if (linkedMeasuredTime(a, b)) return 1;
      if (linkedMeasuredTime(b, a)) return -1;
      if (parallelGuardOwnership(a, b)) return 1;
      if (parallelGuardOwnership(b, a)) return -1;
    }
    const selected = terminalQualifierRanks.get(context)?.(a, b);
    if (selected) return selected;
    return context.clinicalCache.procedureIndication
      ? Number(completesProceduralIndication(a, b)) - Number(completesProceduralIndication(b, a)) : 0;
  },
  connectedLexicon(context, first, rows) {
    const guard = first.synsem.valence.instructionCondition;
    if (first.type !== "medication-guard-phrase" || !guard ||
        !guard.clinicalGuard && !(guard.clinicalCondition?.kind === "state" && guard.clinicalCondition.finding) ||
        !canPlanNativeUnification(context.deps)) return;
    const cover = rows();
    if (!cover) return;
    const root = guardedCourseRoot(context, cover.complete, UNIFY_ADJACENT, UTTERANCE_RULE,
      boundary => measuredConsequent(context, cover.complete, boundary, UNIFY_ADJACENT, UTTERANCE_RULE));
    if (root) return root;
    const domains = guardedMemberDomains(context, cover.starts, UTTERANCE_RULE);
    if (!domains) return;
    const product = domains.lexicalProduct?.(UNIFY_ADJACENT, PROCEDURE_DURATION_RULE);
    return product && domains.owns(product) ? product : domains;
  },
  lexicalRoot(context, starts) {
    if (!canPlanNativeUnification(context.deps)) return;
    return scalarCourseRoot(context, starts, UNIFY_ADJACENT, UTTERANCE_RULE) ??
      clinicalDaughterDomains(context, starts, PROCEDURE_DURATION_RULE)?.complete(UNIFY_ADJACENT) ??
      calendarPositionRoot(context, starts, UNIFY_ADJACENT, EVENT_CONSTITUENT_PHRASE_RULE, UTTERANCE_RULE) ??
      guardedCourseRoot(context, starts, UNIFY_ADJACENT, UTTERANCE_RULE) ?? scheduledProcedureRoot(context, starts, UNIFY_ADJACENT);
  },
  incidentDomains: activityDomains,
  rankGoal(candidates, starts, ends, limit, context) {
    const goal = recipientScopeGoal(candidates, starts, ends, limit, context.clinicalCache.explicitConjunction);
    if (!goal) return;
    // A disjunction already establishes the preparation outside its
    // branches. Simple conjuncts can share an Amount directly. Only
    // project the additive case across a separately signed procedure.
    return preparationGoal(context, starts, candidates, goal) ?? (goal.additive ? undefined : goal);
  },
  observedGoal(context, grammar, candidates, starts, ends) {
    if (!nativePhraseGrammar(context, grammar)) return;
    const rank = recipientScopeGoal(candidates, starts, ends, context.limit, context.clinicalCache.explicitConjunction);
    if (!rank) return;
    const phase = rank.additive ? preparationGoal(context, starts, candidates, rank) : undefined;
    if (rank.additive && !phase) return;
    const owners = separateOvertArgumentOwners(context, starts, phase ? "additive" : "choice");
    // deferRank orders two native competitions. Here there is no earlier
    // native domain. An incoming sequence can still introduce the whole
    // choice through the signed connector admitted by opensChoice.
    if (!owners && phase) return;
    // The terminal Method and its schedule remain a single independent
    // occurrence after a disjunction or a signed preparation with
    // additive recipients. Its own selected Event must survive in owns().
    const time = owners && independentSupportTime(context, starts, owners.after);
    let terminalSiteEnd: number | undefined;
    const withHeads = new Uint32Array(context.limit + 1);
    for (let at = 0; at < context.limit; at++) {
      withHeads[at + 1] = withHeads[at];
      if (!starts[at]?.some(({ sign }) => {
        const syntax = sign?.synsem.cont.eventSyntax;
        return syntax?.kind === "head" && syntax.heads.some(head => head.relation === AdviceRelation.With);
      })) continue;
      if (!owners) return;
      withHeads[at + 1]++;
      // A separately introduced governor keeps the accompaniment local.
      // Otherwise every preceding utterance may observe it, even inside
      // a longer lexical Action.
      if (at >= owners.secondStart) {
        const link = ends[at - 1]?.find(({ sign }) => sign?.type === "connector-sign")?.sign;
        const next = link && independentSuccessor(starts, link, true, true);
        if (!next || !starts[at - 1]?.some(({ sign }) => sign?.synsem.cont.eventSelections?.some(event =>
          event.owner && selectedActionOrigin(event.owner) === selectedActionOrigin(next) &&
          event.source.start === context.tokens[at].sourceStart))) {
          // An independent Amount can precede both Sites. A prepared
          // Theme or an earlier directive can still belong to one branch.
          const site = "firstSite" in owners ? owners.firstSite : undefined;
          if (!site || withHeads[site.start] !== withHeads[at] || at < owners.after ||
              !candidates.some(({ sign }) => sign?.synsem.head.dose?.actionBinding?.preparation === "amount") ||
              prepareInstructionCandidates(context).actions.some(({ frame }) =>
                frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality) ||
              !starts[at]?.some(({ sign }) => sign?.span.end === context.limit &&
                sign.type === "event-complement-phrase" && sign.synsem.cont.eventSelections?.some(event =>
                  !event.owner && event.daughters.length === 1 &&
                  event.daughters[0].relation === AdviceRelation.With))) return;
          // Another relation or Amount introduces its own binding site.
          for (let k = owners.secondStart; k < context.limit; k++) {
            if (starts[k]?.some(({ sign }) => {
              if (!sign) return false;
              const { cont, head } = sign.synsem;
              return !!cont.coordinationMarker && !cont.coordinationMarker.implicit ||
                k >= owners.after && cont.instructionRelationMarkers?.some(m => m.kind === AdviceRelation.Then) ||
                !!head.dose?.actionBinding?.administration || !!head.dose?.unit && k < owners.after;
            })) return;
          }
          terminalSiteEnd = site.end;
        }
      }
    }
    // An earlier accompaniment can still observe every partial prefix,
    // including a reading across an unconsumed token. Once the first
    // independent recipient starts, only a complete path can carry that
    // prefix forward. A later With leaves its original consumers live.
    const first = owners && "firstSite" in owners ? owners.firstSite?.start : undefined;
    const material = first && withHeads[first] && withHeads[first] === withHeads[context.limit] ? first : undefined;
    // A temporal head after With may still coordinate the next Method
    // as a second Activity. That list can expose both Event projections
    // to the earlier governor. Require the material itself to abut the
    // signed link before closing its readers at the independent Action.
    const from = !withHeads[context.limit] ? 0 : material && withHeads[material] === 1 &&
      ends[material]?.some(({ sign }) => sign?.type === "connector-sign" &&
        ends[sign.span.start]?.some(({ sign: phrase }) => {
          const events = phrase?.synsem.cont.eventSelections;
          if (phrase?.type !== "event-complement-phrase" || events?.length !== 1 ||
              events[0].owner || events[0].daughters.length !== 1) return false;
          const part = events[0].daughters[0];
          return part.relation === AdviceRelation.With &&
            (part.nominal.kind === "substance" || part.nominal.kind === "material");
        })) ? material : undefined;
    // Without independent recipients the competition is between the
    // selected Activities themselves. Keep the whole preparation prefix
    // available until the first signed pair projects an independent head.
    const activities = activityDomains(context, starts, !owners ? "activities" :
      rank.additive || withHeads[context.limit] ? "arguments" : "recipients");
    if (!owners && !activities) return;
    const projections = from === undefined || !owners && !activities?.compound
      ? undefined : supportProjections(starts, from, context.limit);
    function continues(left: HpsgSign, right: HpsgSign) {
      return left.consumedTokenIndices.length === left.span.end - left.span.start &&
        right.consumedTokenIndices.length === right.span.end - right.span.start &&
        !projections?.deferred.has(left) && !projections?.deferred.has(right);
    }
    const independent = !localProcedureIndicationRanks.has(context) && !terminalQualifierRanks.has(context) &&
      !context.clinicalCache.procedureIndication;
    return {
      // The accompaniment can still observe earlier utterances.
      // Reopen all of them in agenda order. The later recipients
      // retain their own typed arguments, pending links and rank.
      reopen(root) {
        if (!owners || phase || !material ||
            owners.owns(root) || !rank.owns(root) || !owners.owns(root, true) ||
            activities?.owns(root) === false || time?.owns(root) === false) return;
        return {
          admits: () => true,
          admitsDaughters(left, right) {
            if (right.span.end <= material) return true;
            return (from === undefined || continues(left, right)) && rank.supports(left) && rank.supports(right) &&
              owners.admitsDaughters(left, right) &&
              (owners.admits(left.span.start, right.span.end) || rank.opensChoice(left, right)) &&
              (!(left.synsem.cont.utterance || right.synsem.cont.utterance) || rank.joins(left, right));
          },
          owns(result) {
            return projections?.witnessed() !== false && rank.owns(result) &&
              owners.owns(result, true) && activities?.owns(result) !== false &&
              time?.owns(result) !== false;
          }
        };
      },
      terminalRank(synsem) {
        // The first measured preparation and explicitly chosen recipients
        // exclude the guarded and paired measured-time comparisons. A
        // projected temporal head retains its own ranking competition.
        if (!owners || !independent || synsem.head.dose ||
            synsem.head.method || synsem.head.schedule || synsem.cont.eventSelections ||
            !recipientScope({ synsem })) return;
        return context.clinicalCache.explicitConjunction ? coordinatedPreparation({ synsem }, true) : 0;
      },
      admits(rule, left, right) {
        if (from !== undefined && right.span.end > from && (rule.acrossUnparsed || !continues(left, right)))
          return false;
        if (rule === EVENT_CONSTITUENT_PHRASE_RULE) return true;
        const lo = left.span.start, hi = right.span.end;
        if (!owners) {
          if (!activities || !lo && !activities.compound) return true;
          if (!activities.completes(lo, hi) || activities.admitsDaughters?.(left, right) === false) return false;
          return activities.admits(lo, hi) || !!(left.synsem.cont.eventSelections?.length &&
            (right.type === "connector-sign" || activities.crosses(left, right) ||
              left.synsem.cont.coordinationMarker && right.synsem.valence.site?.actionOwner));
        }
        if (terminalSiteEnd !== undefined) {
          // The pending accompaniment observes every utterance prefix
          // and local Action, including a Time starting just after the
          // first Site. A flat merger across both governed Sites cannot
          // supply an independent governor for that argument.
          if (hi < context.limit) {
            if (rule !== UNIFY_ADJACENT || context.tokens[lo].sourceStart >= terminalSiteEnd ||
                hi < (lo ? owners.after : owners.secondStart)) return true;
          } else if (right.synsem.cont.eventSelections?.some(event =>
              !event.owner && event.daughters.some(part => part.relation === AdviceRelation.With))) return true;
        }
        // Before the first separately measured application, the prepared
        // Amount may already bind the direct Method and its local Time.
        if (phase && !phase.crossesTime && "measuredStart" in owners && owners.measuredStart !== undefined &&
            !lo && hi <= owners.measuredStart && rule !== UTTERANCE_RULE &&
            left.synsem.head.dose?.actionBinding?.preparation) return true;
        if (phase?.crossesTime?.(lo, hi)) return true;
        if (activities?.admitsDaughters?.(left, right) === false) return false;
        if ((!phase || phase.admits(lo, hi)) && rank.supports(left) && rank.supports(right) &&
            owners.admitsDaughters(left, right) &&
            (rule === UTTERANCE_RULE ? time?.joins(left, right) !== false && rank.joins(left, right) &&
              (owners.admits(lo, hi) || rank.opensChoice(left, right)) :
              owners.admits(lo, hi) && (activities?.admits(lo, hi) !== false ||
                right.type === "connector-sign" && left.synsem.cont.eventSelections?.length ||
                left.synsem.cont.coordinationMarker && left.synsem.cont.eventSelections?.length &&
                (right.synsem.valence.site?.actionOwner || activities.crosses(left, right))))) return true;
        // The binding consumer sees the Action before it selects an Event
        // and the Event before that Event acquires its own governor. Allow
        // each side to grow past any clinical domain, in the original order.
        const a = left.synsem, b = right.synsem;
        if (terminalSiteEnd !== undefined || rule === UTTERANCE_RULE || a.cont.utterance || b.cont.utterance) return false;
        if (!withHeads[context.limit]) return false;
        return withHeads[hi] < withHeads[context.limit] ||
          !b.valence.instructionActions?.length &&
            (!a.valence.instructionActions?.length || withHeads[left.span.end] < withHeads[hi]);
      },
      owns(root) {
        return projections?.witnessed() !== false && (!owners || (phase ?? rank).owns(root) && owners.owns(root)) &&
          time?.owns(root) !== false && activities?.owns(root) !== false;
      }
    };
  },
  independentMembers(context, starts, grammar, partial) {
    const native = nativePhraseGrammar(context, grammar);
    let phaseRead = false, knownPhases: ReturnType<typeof measuredPhaseDomains>;
    // A complete set of measured commands can contain a smaller
    // temporal coordination. Resolve the full predicate scopes first.
    const guarded = starts[0]?.[0]?.sign?.type === "medication-guard-phrase";
    const admitted = guarded && !partial
      ? admittedMeasuredMembers(context, starts, UTTERANCE_RULE, SELECTED_AMOUNT_DAUGHTER_RULE, false,
        rows => guardedCourseRoot(context, rows, UNIFY_ADJACENT, UTTERANCE_RULE,
          boundary => measuredConsequent(context, rows, boundary, UNIFY_ADJACENT, UTTERANCE_RULE)))
      : undefined;
    if (admitted && "span" in admitted) return admitted;
    if (native && !partial && guarded && context.clinicalCache.explicitPhaseSequence) {
      const selected = localProcedurePhases(context, starts);
      if (selected) return selected;
    }
    if (native) {
      // A signed phase may include several measured positions.
      // Their local coordinator can be implicit. Resolve the phase
      // before provisional course-wide coordination claims its span.
      if (!partial && context.clinicalCache.explicitPhaseSequence) {
        phaseRead = true;
        knownPhases = measuredPhaseDomains(context, starts, UTTERANCE_RULE, UNIFY_ADJACENT);
        // The phase grammar already proved the complete group and
        // every link. A single Amount also owns its selected Time
        // and Course before competing with a provisional reading.
        if (knownPhases?.product) return knownPhases.product;
      }
      if (phaseRead || !partial && starts[0]?.[0]?.sign?.synsem.head.method?.headClass === "administration") {
        const alternative = measuredRepeatDomains(context, starts);
        if (alternative) return alternative;
      }
      if (!partial && (phaseRead || context.clinicalCache.explicitConjunction && starts[0]?.[0].sign?.synsem.head.method)) {
        const restrictedMeasured = restrictedMeasuredProgram(context, starts);
        if (restrictedMeasured) return restrictedMeasured;
      }
      if (knownPhases?.openLocalNeeds) return knownPhases;
      if (knownPhases?.rankedPartition) return knownPhases;
    }
    // The measured Method can select a whole ordered calendar even
    // after a separate measured instruction. A provisional coordination
    // knows its boundary but cannot assign the Hold to one position.
    // Give the signed partition its existing root and daughter checks.
    const indicated = context.clinicalCache.indicationSuccessor;
    const opening = native && context.clinicalCache.argumentSuccessors &&
      starts[0]?.[0].sign?.synsem.head.method?.headClass === "administration";
    const measured = !partial && (indicated?.procedure ||
      (context.clinicalCache.measuredEntrance || opening) && canPlanNativeUnification(context.deps))
      ? independentMeasuredMember(context, starts, indicated, native) : undefined;
    if (measured?.rankedPartition) return measured;
    if (native) {
      if (!partial && starts[0]?.[0]?.sign?.synsem.head.method) {
        const restricted = measuredProhibitions(context, starts);
        if (restricted) return restricted;
      }
      const coordinated = coordinatedDaughterDomains(context, starts, UNIFY_ADJACENT);
      if (coordinated) {
        if (partial) return coordinated.adjacent ? undefined : coordinated;
        const proof = coordinated.complete(UNIFY_ADJACENT, UTTERANCE_RULE);
        if (proof) return proof;
        if (coordinated.provisional || !coordinated.adjacent) return coordinated;
      }
    }
    if (partial) return;
    if (measured) return measured;
    if (canPlanNativeUnification(context.deps)) {
      const restricted = context.clinicalCache.explicitPhaseSequence && procedureRestriction(context, starts);
      if (restricted) return restricted;
      const phases = phaseRead ? knownPhases : measuredPhaseDomains(context, starts, UTTERANCE_RULE, UNIFY_ADJACENT);
      if (phases) return phases.product ?? phases;
      const restrictionScope = native && context.clinicalCache.preparationDestinations?.size === 1 &&
        postposedConditionDomains(context, starts, selectedMeasuredAction, true);
      if (restrictionScope && "heldDose" in restrictionScope && restrictionScope.heldDose) {
        const closedReadings = preparedGuardReadings(context, starts, restrictionScope.heldDose);
        if (closedReadings?.length && closedReadings.every(restrictionScope.owns))
          return { ...restrictionScope, closedReadings };
      }
      const projected = native && preparedCalendarRoot(context, starts);
      if (projected) return projected;
      const calendar = calendarPositionDomains(context, starts, UTTERANCE_RULE);
      if (calendar) return calendar;
      const prepared = native && (selectedRecipientProduct(context, starts) ??
        preparedProcedureProduct(context, starts, UNIFY_ADJACENT, UTTERANCE_RULE,
          (start, end) => measuredConsequent(context, starts, start, UNIFY_ADJACENT, UTTERANCE_RULE, end)));
      if (prepared) return prepared;
      const sequence = procedureSequenceDomains(context, starts, UNIFY_ADJACENT, UTTERANCE_RULE, native);
      if (sequence) return sequence;
      const selectedActivities = completeSelectedActivityCover(context, starts, UTTERANCE_RULE);
      if (selectedActivities) return selectedActivities;
      // Keep the certified owner ranking without replacing any other
      // native local source domain.
      const bound = nativeLocalProcedureIndicationDomain(context, starts);
      if (bound) return bound;
      const owners = separateOvertArgumentOwners(context, starts, undefined, native && !grammar.observedFeatureStructure);
      if (owners) return owners;
      const restriction = native && accompaniedRestriction(context, starts);
      if (restriction) return restriction;
      const terminal = procedureAfterDose(context, starts);
      if (terminal) return terminal;
      const terminalQualifier = selectedTerminalQualifiers(context, starts);
      if (terminalQualifier) {
        terminalQualifierRanks.set(context, terminalQualifier.compareRoots);
        return terminalQualifier;
      }
      const preface = procedureBeforeAdministration(context, starts);
      if (preface) return preface;
    }
    if (guarded && native)
      return guardedMemberDomains(context, starts, UTTERANCE_RULE) ?? conditionalDirectives(context, starts, UNIFY_ADJACENT, UTTERANCE_RULE) ??
        admittedMeasuredMembers(context, starts, UTTERANCE_RULE, SELECTED_AMOUNT_DAUGHTER_RULE, true);
    return admitted;
  },
  directiveDomains(context, starts) {
    if (context.clinicalCache.closedProcedureCover || !canPlanNativeUnification(context.deps)) return;
    return directiveDomains(context, starts, false, UNIFY_ADJACENT) ?? guardedDirectiveDomains(context, starts) ??
      (closedCoordinations.get(context)?.membership.scope ? lexicalClosure.stagedDirectiveDomains?.(context, starts) : undefined) ??
      terminalClosedDirectiveDomain(context, starts) ?? instructionOccurrences(context, starts) ??
      clinicalDaughterDomains(context, starts) ?? measuredHeadDomains(context, starts) ??
      selectedDirectiveDomains(context, starts, context.limit, false, false, UTTERANCE_RULE) ??
      activityBeforeProhibition(context, starts) ?? heldAlternatives(context, starts) ?? coordinatedRepeatCadence(context, starts) ?? boundScheduleDomain(context, starts);
  },
  stagedDirectiveDomains(context, starts) {
    // closedCoverage already proved the selected native source membership.
    if (context.clinicalCache.explicitPhaseSequence && canPlanNativeUnification(context.deps)) {
      const phases = measuredPhaseDomains(context, starts);
      if (phases) return phases;
    }
    const certificate = closedCoordinations.get(context);
    const membership = certificate?.membership;
    if (!membership) {
      if (!context.clinicalCache.closedProcedureCover && canPlanNativeUnification(context.deps)) return directiveDomains(context, starts, true) ?? calendarPositionDomains(context, starts) ??
            selectedDirectiveDomains(context, starts, context.limit, false, false, UTTERANCE_RULE) ?? clinicalDaughterDomains(context, starts) ?? postposedConditionDomains(context, starts, selectedMeasuredAction) ??
            measuredHeadDomains(context, starts) ??
            (context.clinicalCache.explicitPhaseSequence ? measuredRepeatDomains(context, starts, true) : undefined) ??
            instructionOccurrences(context, starts) ?? activityBeforeProhibition(context, starts) ?? heldAlternatives(context, starts) ?? coordinatedRepeatCadence(context, starts) ??
            boundScheduleDomain(context, starts);
      return;
    }
    const body = new Int32Array(context.limit);
    const boundaries = new Uint8Array(context.limit + 1);
    const memberEnd = new Int32Array(membership.members.length);
    boundaries[context.limit] = 1;
    let part = 0;
    for (let i = 0; i < context.limit; i++) {
      const token = context.tokens[i], next = membership.members[part + 1];
      if (next && token.sourceStart >= next.span.start) part++;
      const anchor = membership.separators[part]?.sourceRange;
      if (token.sourceEnd === membership.members[part].span.end) {
        memberEnd[part] = i + 1;
        boundaries[i + 1] = 1;
      }
      if (anchor && token.sourceEnd === anchor.end) boundaries[i + 1] = 1;
      body[i] = part;
    }
    const prior = new WeakMap<HpsgSign, HpsgSign[]>();
    const owns = lexicalClosure.completedNativeRoot?.(context);
    return {
      compareRoots: membership.scope && owns ? (left: HpsgSign, right: HpsgSign) => Number(owns(left)) - Number(owns(right)) : undefined,
      admitsDaughters(left: HpsgSign, right: HpsgSign) {
        if (membership.shadowed?.has(left) || membership.shadowed?.has(right)) return false;
        if (membership.directiveBody) {
          const marker = left.synsem.cont.coordinationMarker;
          if (marker && !marker.implicit && marker.sourceRange) {
            // These are unmeasured Actions, with neither a clock nor a
            // preparation to discharge a second independent connector.
            const incoming = right.synsem.cont.coordinationMarker;
            if (incoming?.sourceRange && !incoming.implicit && marker.sourceRange.end <= incoming.sourceRange.start &&
                !left.synsem.head.schedule && !right.synsem.head.schedule &&
                !left.synsem.head.dose && !right.synsem.head.dose &&
                !left.synsem.valence.temporal && !right.synsem.valence.temporal) return false;
            // A whole local Action need not reattach the prefix's linker.
            // Partial Method + Site derivations can select a different
            // argument under it, so their original markers stay live.
            if (left.type === "connector-sign") {
              const i = body[right.span.start], actions = right.synsem.valence.instructionActions;
              if (i > 0 && right.span.end === memberEnd[i] && actions?.length === 1 &&
                  membership.separators[i - 1].sourceRange?.start === marker.sourceRange.start &&
                  membership.separators[i - 1].sourceRange?.end === marker.sourceRange.end &&
                  right.tokens[0].sourceStart === membership.members[i].span.start &&
                  !right.synsem.head.schedule && !right.synsem.head.dose && !incoming &&
                  selectedActionOrigin(actions[0]) === membership.members[i] &&
                  selectedDirectiveClosure(right).closed) return false;
            }
          }
        }
        if (!membership.scope && !membership.directiveBody && !context.clinicalCache.procedureSpans &&
            !left.span.start && left.synsem.valence.site &&
            right.type === "connector-sign" && retainedSitePrefix(left, right, membership, prior)) return false;
        const scope = membership.scope, predicate = left.synsem.valence.instructionCondition;
        if (!scope || !predicate || left.span.start ||
            predicate.sourceStart !== scope.sourceStart || predicate.sourceEnd < scope.sourceEnd ||
            !equalStructuredValues(predicate.predicate, scope.predicate)) return true;
        const actions = right.synsem.valence.instructionActions;
        // This exact predicate's one valence port needs the whole connected
        // Action domain. It can travel across its punctuation locally, but
        // should not be repeatedly discharged on each unfinished prefix.
        return !actions?.length || right.span.end === context.limit ||
          right.tokens[right.tokens.length - 1].sourceEnd === membership.members[membership.members.length - 1].span.end;
      },
      admits(start, end) {
        if (!start || start === membership.entry || membership.directiveBody &&
            membership.directiveBody.span.start === context.tokens[start].sourceStart)
          return body[end - 1] < 1 || !!boundaries[end];
        const a = body[start], b = body[end - 1];
        if (a === b) return !!membership.scope || end <= memberEnd[a] || start >= memberEnd[a];
        // Only the closed prefix needs to transport a marker unless
        // another scope can still select a whole coordinated complement.
        if (!membership.scope && !membership.directiveBody) return false;
        // A pure separator at a boundary may join either side. A span that
        // contains authored Action content on both sides is composed by
        // the native prefix. For this closed uniform list there is no
        // other external observer of the cross-member subprogram.
        return b === a + 1 && start >= memberEnd[a] && end <= memberEnd[b];
      },
      owns(root) {
        return !!owns?.(root);
      }
    };
  },
  ...lexicalSubstanceClosure,
  completedNativeRoot(context) {
    const cut = closedCoordinations.get(context);
    if (!cut?.membership) return;
    return root => {
    const { valence: v, cont: c } = root.synsem;
    const edges = v.instructionCoordinations, actions = v.instructionActions;
    const scope = cut.membership.scope;
    const conditions = v.instructionConditionAntecedents;
    const wrapped = c.scopedAdministrations;
    if (scope) {
      // Shared scope is proved against the selected native recipient graph,
      // never inferred from grammatical adjacency or the number of clauses.
      const owner = conditions?.length === 1 ? conditions[0] : undefined;
      if (!owner || owner.alternative || !equalStructuredValues(owner.clinicalCondition, scope.clinicalCondition) ||
          owner.sourceStart !== scope.sourceStart || owner.sourceEnd < scope.sourceEnd ||
          !equalStructuredValues(owner.predicate, scope.predicate) ||
          owner.targetStart !== cut.membership.members[0].span.start ||
          (owner.targetEnd ?? 0) < cut.membership.members[cut.membership.members.length - 1].span.end ||
          owner.frames.length !== cut.membership.members.length) return false;
      if (wrapped?.length) {
        if (wrapped.length !== 1) return false;
        const selected = wrapped[0], condition = selected.condition;
        if (selected.head.dose || selected.head.schedule || selected.prn ||
            condition.sourceStart !== owner.sourceStart || condition.sourceEnd !== owner.sourceEnd ||
            condition.targetStart !== owner.targetStart || condition.targetEnd !== owner.targetEnd ||
            !equalStructuredValues(condition.predicate, owner.predicate) || condition.frames.length !== owner.frames.length)
          return false;
        for (let i = 0; i < owner.frames.length; i++)
          if (selectedActionOrigin(condition.frames[i]) !== selectedActionOrigin(owner.frames[i])) return false;
      }
      for (let i = 0; i < owner.frames.length; i++)
        if (selectedActionOrigin(owner.frames[i]) !== selectedActionOrigin(cut.membership.members[i])) return false;
    } else if (c.guard || c.clinicalAdjunct || conditions?.length || wrapped?.length) return false;
    if (!cut || !edges || edges.length !== cut.cuts[context.limit] || actions?.length !== edges.length + 1 ||
        root.synsem.head.dose || root.synsem.head.schedule || v.instructionReferences?.length)
      return false;
    return ownsSignedMembers(actions, edges, cut.membership);
    };
  },
  closedEnding(entries) {
    // An overt, open linker still needs a following daughter, but a
    // delimiter may close to its left. Keep every overlapping ending.
    for (const { sign } of entries) if (sign && (sign.type !== "connector-sign" ||
        sign.synsem.cont.coordinationMarker?.implicit || !hasOpenConstituentValence(sign))) return true;
    return false;
  },
  retainsDeductions: nativePhraseGrammar,
  adjacentSpans: nativePhraseGrammar,
  closedCoverage(context, starts, coverage) {
    if (context.clinicalCache.accompanimentEventLexemes) bindAccompanimentCounts(context, starts);
    if (!canPlanNativeUnification(context.deps)) return;
    if (context.clinicalCache.preparationDestinations && coverage.indexOf(0) >= 0)
      coordinatedObjectCoverage(context, starts, coverage);
    const coordination = actionCoordinationDomain(context, starts);
    if (coordination) closedCoordinations.set(context, coordination);
    for (let start = 0; start < context.limit; start++) {
      if (coverage[start]) continue;
      // The lexical rule emits one article for this token, whether or
      // not other Event vocabulary is enabled. Coverage needs one
      // complete source witness. The noun's actual registered wording
      // and its Site valence remain on the ordinary construction.
      const modifier = starts[start]?.find(({ sign }) => {
        const syntax = sign?.synsem.cont.eventSyntax;
        return syntax?.kind === "modifier" && syntax.article;
      })?.sign;
      if (!modifier) continue;
      for (const { sign: noun } of starts[modifier.span.end] ?? []) {
        if (!noun?.synsem.valence.site?.range || noun.synsem.cont.eventSyntax ||
            context.clinicalCache.leftDependentFragments?.has(noun)) continue;
        const nominal = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, modifier, noun);
        if (!nominal || nominal.type !== "head-marker-phrase" ||
            nominal.consumedTokenIndices.length !== nominal.span.end - nominal.span.start) continue;
        for (const token of nominal.consumedTokenIndices) coverage[token] = 1;
        break;
      }
    }
  },
  resolve(context, starts, ends, offer) {
    const table = context.clinicalCache.procedureSpans;
    if (!table?.pending?.length) return;
    return resolveProcedurePairs(table, context.limit, starts, ends,
      sign => closedProcedure(context, sign),
      sign => !unifyAdjacentDaughter(sign) || leftDependentProcedure(context, sign),
      sign => !selectedDirectiveClosure(sign).closed,
      (left, right) => offer(UNIFY_ADJACENT, left, right));
  },
  pending: context => !!context.clinicalCache.temporalWorkflows,
  prepare(context, limit, starting) {
    const workflows = context.clinicalCache.temporalWorkflows;
    if (!workflows || !canPlanNativeUnification(context.deps)) return;
    // A pending Site reading can later check the exact Action SYNSEM.
    // Name that lexical candidate before Event ports are interned.
    // Keep admission, competing governors and suffix checks in apply.
    const nominees = new Map<number, ActivityNomination | null>();
    for (const { span: { start } } of workflows) {
      if (nominees.has(start)) continue;
      let head: HpsgSign | undefined;
      for (const entry of starting(start) ?? []) {
        if (entry.agendaIndex >= limit) break;
        if (entry.sign?.type !== "event-head-sign") continue;
        if (head) { head = undefined; break; }
        head = entry.sign;
      }
      const syntax = head?.synsem.cont.eventSyntax;
      const relation = syntax?.kind === "head" && syntax.heads.length === 1 ? syntax.heads[0].relation : undefined;
      nominees.set(start, head && (relation === "before" || relation === "after")
        ? { head, relation, candidate: uniqueLexicalProcedure(context, limit, starting(head.span.end)) } : null);
    }
    context.clinicalCache.activityNominees = nominees;
  },
  apply(modifiers, limit, starting, ending, offer, context) {
    lexicalSubstanceClosure.apply(modifiers, limit, starting, ending, offer, context);
    const { temporalWorkflows: fallbacks, activityNominees } = context.clinicalCache;
    if (!fallbacks || !activityNominees) return;
    // Keep a competing Action reading open. A head whose arguments extend
    // beyond its tokens cannot establish a complete source by itself.
    const procedure = (entries: ReturnType<LexicalLookup>) => uniqueLexicalProcedure(context, limit, entries);
    // The same temporal suffix can belong to several open procedures.
    // Check their actual nominal daughters before discharging any nested
    // workflow. A different anatomical coding leaves both governors live.
    let competingSites = false;
    if (context.options?.siteCodeMap) {
      for (const fallback of fallbacks) {
        if (competingSites) break;
        const entries = ending(fallback.span.start);
        const owner = procedure(entries);
        if (!owner) continue;
        const frame = owner.synsem.valence.instructionActions![0];
        for (const argument of frame.args) {
          if (argument.role !== AdviceArgumentRole.Site || !argument.span) continue;
          for (const other of entries ?? []) {
            const site = other.sign?.synsem.valence.site;
            if (!site?.coding || !site.range || site.range.end !== argument.span.end ||
                site.range.start < argument.span.start) continue;
            const coding = site.coding;
            if (!argument.codings?.some(c => c.system === coding.system && c.code === coding.code))
              competingSites = true;
          }
        }
      }
    }
    // A longer fallback can share the very same closed suffix. Resolve the
    // lexical dependencies from right to left without moving their owners.
    let warningEnds: Set<number> | undefined;
    for (let index = fallbacks.length - 1; index >= 0; index--) {
      const fallback = fallbacks[index], { start, end } = fallback.span;
      const nominee = activityNominees.get(start), boundary = starting(start);
      if (!nominee || !boundary || !boundary.some(entry => entry.sign === fallback)) continue;
      const { head, relation, candidate } = nominee;
      if (!competingSites && head.span.end === end && precedingAction(context, start, ending) &&
          sharedEventArgument(head, limit, starting, offer)) {
        const bound = context.clinicalCache.boundTemporalFragments ??= new Set();
        bound.add(fallback);
        // A free relation at this same source would skip the overt
        // coordinator and bind some later Action as its second endpoint.
        for (const { sign } of boundary) {
          const links = sign?.synsem.cont.instructionRelationMarkers;
          if (sign?.type === "connector-sign" && sign.span.end === end &&
              !sign.synsem.cont.coordinationMarker && links?.length === 1 &&
              !links[0].implicit && links[0].kind === relation) bound.add(sign);
        }
        continue;
      }
      const governor = procedure(ending(start));
      if (!governor && !selectedObjectGovernor(ending(start)) && !ending(start)?.some(({ sign: object }) => object?.type === "site-sign" &&
          ending(object.span.start)?.some(({ sign }) => sign && procedureSite(context, sign, object)))) continue;
      if (!candidate || candidate.span.end > end) continue;
      // The free workflow can extend over a coordination or a following
      // predicate. Account for its whole source before discharging it.
      let closed = candidate.span.end === end && end === context.limit;
      let independent = closed;
      let suffix: HpsgSign | undefined;
      if (!closed) {
        const following = starting(candidate.span.end);
        for (const { sign: next } of following ?? []) {
          if (!next) continue;
          if (next.type === "connector-sign" && followingGuard(context, next, end, starting)) closed = true;
          const markers = next.synsem.cont.instructionRelationMarkers;
          if (candidate.span.end === end) {
            if (next.type !== "connector-sign") continue;
            if (next.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
                procedure(starting(next.span.end))) independent = closed = true;
            if (next.span.end === context.limit && next === soleSequenceLink(following) && markers?.[0].implicit)
              closed = true;
            continue;
          }
          if (next.span.end !== end) continue;
          if (competingSites && next.synsem.valence.patientInstruction &&
              context.clinicalCache.pendingTemporalFragments?.has(next.synsem.valence.patientInstruction)) {
            closed = true;
            suffix = next;
          }
          if (context.clinicalCache.boundTemporalFragments?.has(next)) independent = closed = true;
          // A selected Activity and a separate source-complete Time
          // account for the workflow. The Time can still take either scope.
          const times = next.synsem.cont.eventSelections, time = times?.[0];
          if (times?.length === 1 && time?.timing && !time.owner && time.daughters.length === 1 &&
              !time.daughters[0].quantity && time.daughters[0].nominal.argument?.coding &&
              time.source.start === next.tokens[0].sourceStart &&
              time.source.end === next.tokens[next.tokens.length - 1].sourceEnd &&
              !next.warnings?.length && !next.synsem.nonlocal?.scopeRequirements?.length &&
              (end === context.limit || starting(end)?.some(({ sign }) =>
                sign?.type === "connector-sign" && followingGuard(context, sign, end, starting)))) closed = true;
          if (next.type === "connector-sign" && markers?.length === 1 && !markers[0].implicit &&
              markers[0].kind === AdviceRelation.Then) {
            const successors = starting(end);
            if (successors?.some(({ sign }) => sign?.synsem.head.method?.headClass === "administration" &&
                sign.synsem.valence.instructionActions?.length === 1 &&
                !hasOpenInstructionDirective(sign.synsem))) independent = closed = true;
            else if (successors?.some(({ sign }) => sign && completeWarning(sign, context.limit))) {
              closed = true;
              (warningEnds ??= new Set()).add(end);
            }
          }
        }
        if (!closed) continue;
      }
      // The existing Event construction checks selected ranges, governors
      // and complete source. Only a live admitted Activity can discharge
      // fallback demand. Its Action and all other typed readings remain.
      let pending: PendingActivity | undefined;
      if (competingSites) {
        const row = fallback.synsem.valence.patientInstruction;
        if (!row || !suffix && !independent) continue;
        // Preserve the ordinary order of both Site analyses. Require
        // the actual Activity when using the dependency below.
        pending = { start, relation, candidate, boundary, suffix };
        (context.clinicalCache.pendingTemporalFragments ??= new Map()).set(row, pending);
      } else {
        const mother = offer(head, candidate);
        const daughters = mother?.synsem.cont.eventSelections?.[0].daughters;
        if (daughters?.length !== 1 || daughters[0].nominal.kind !== "activity" ||
            daughters[0].nominal.actionSynsem !== candidate.synsem) continue;
        (context.clinicalCache.boundTemporalFragments ??= new Set()).add(fallback);
        if (!independent) continue;
      }
      // A warning can end free text without settling its Time or Material.
      const events = candidate.synsem.cont.eventSelections;
      if (!governor || warningEnds?.has(end) || !events?.length) continue;
      if (pending) (context.clinicalCache.pendingActivities ??= new Map()).set(head, pending);
      else (context.clinicalCache.activityComplements ??= new Map()).set(head, candidate);
      // A fully selected Activity can expose a second unowned reading of
      // its Material after modifier closure. It can still join its own
      // Method, but cannot start a new instruction on the following Action.
      const event = events[0], part = event.daughters[0], owner = event.owner;
      if (events.length !== 1 || event.daughters.length !== 1 || !owner ||
          owner.args.length !== 1 || event.arguments?.length !== 1 || event.arguments[0] !== owner.args[0] ||
          part.nominal.kind !== "substance" && part.nominal.kind !== "material" ||
          !part.nominal.argument || part.end !== candidate.span.end) continue;
      // A competing nominal at the Action head can independently take
      // the same adjunct. Its unbound Material is still in demand.
      if (pending && starting(candidate.span.start)?.some(({ sign }) => {
        const syntax = sign?.synsem.cont.eventSyntax;
        return sign?.span.end === part.start && syntax?.kind === "nominal" && syntax.nominal.kind !== "opaque";
      })) continue;
      recordDependentObject(context, part.start, pending ?? candidate);
      // A free-text workflow may restart at the material noun and
      // run through the next Activity. Both parts must already be
      // discharged, including the entire governed suffix.
      const bound = context.clinicalCache.boundTemporalFragments;
      if (pending ? !pending.suffix : !bound || !starting(part.end)?.some(({ sign }) =>
          sign?.span.end === end && bound.has(sign))) continue;
      for (const { sign } of starting(part.nominal.start) ?? []) {
        if (sign?.type !== "instruction-sign" || sign.span.end !== end || sign.warnings?.length ||
            sign.synsem.nonlocal?.scopeRequirements?.length) continue;
        const row = sign.synsem.valence.patientInstruction;
        if (row?.text && sign.evidence.length === 1 && sign.evidence[0].lexicalCategory === "workflow" &&
            sign.tokens[0].sourceStart === part.nominal.argument.span?.start &&
            sign.tokens.length === end - part.nominal.start && equalStructuredValues(sign.synsem, {
              head: {}, valence: { patientInstruction: { text: row.text } }, cont: { clauseKind: "administration" }
            })) {
          if (pending) context.clinicalCache.pendingTemporalFragments?.set(row, pending);
          else bound?.add(sign);
        }
      }
    }
  },
  bindArguments(context, candidates, starts, ends, grammar, generation) {
    if (!canPlanNativeUnification(context.deps)) return;
    // An independent timed head excludes a split only if every lexical
    // cover up to that split still owes a Time.
    {
      const opening = measuredOpening(context, starts);
      if (opening) {
        context.clinicalCache.measuredOpening = opening;
        context.clinicalCache.selectedProcedureRuns = { selected: new Map(), preserveHead: true };
      }
      const cover = requiredArgumentEnds(starts, context.limit, "first-time");
      if (cover.separateHeads && cover.ends[context.limit] !== undefined) {
        const roots = starts[0]!;
        const first = roots.length;
        const entrances = measuredEntrances(starts, generation);
        context.clinicalCache.crossesSelectedTime = Object.assign((left: HpsgSign, right: HpsgSign) => {
          if (entrances?.(left, right)) return true;
          if (!left.span.start && left.type === "instruction-sign" && left.span.end === right.span.start &&
              measuredArgumentSibling(left, roots, first)) return true;
          const end = cover.ends[left.span.start];
          if (end === undefined || end <= left.tokens[0].sourceStart) return false;
          // A grouped schedule may still supply a selected position
          // to a following restriction before taking its own Method.
          const schedule = left.synsem.head.schedule;
          if (right.synsem.cont.clinicalAdjunct?.conditionTarget &&
              ((schedule?.when?.length ?? 0) > 1 || (schedule?.timeOfDay?.length ?? 0) > 1)) return false;
          return independentTimedHeadBeyond(right, end) || independentTimedHeadBeyond(left, end);
        }, { sources: entrances ? [roots, ...entrances.sources] : [roots] });
      }
    }
    let destinations: HpsgClauseContext["clinicalCache"]["preparationDestinations"];
    const finalHeads: number[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const nominal = candidates[i].sign;
      // A shorter head fails bindArgumentExtent in the presence of
      // a longer reading. Ties must agree on the very same frame, or
      // none can bind. Deliver at the last eligible occurrence.
      if (nominal?.type === "instruction-sign") {
        if (selectsFinalArgument(nominal)) {
          const { start, end } = nominal.span, old = finalHeads[start];
          if (old === undefined || candidates[old].sign!.span.end <= end) finalHeads[start] = i;
        }
        continue;
      }
      // A fully selected transfer and its separate daughters share one binding.
      if (nominal?.type !== "site-sign" || starts[nominal.span.start]?.length !== 1) continue;
      const incoming = ends[nominal.span.start];
      if (incoming?.length !== 1 || incoming[0].sign?.type !== "dose-sign") continue;
      const head = incoming[0].sign, binding = head.synsem.head.dose?.actionBinding;
      if (binding?.preparation !== "amount" || !soleSequenceLink(starts[nominal.span.end])) continue;
      for (const { sign } of ends[nominal.span.end] ?? []) {
        if (sign?.type !== "instruction-sign" || !ownsPreparationDestination(head, nominal, sign)) continue;
        (destinations ??= new Map()).set(nominal, binding);
        for (const { sign: part } of ends[nominal.span.end] ?? []) {
          if (part && sameDestinationNominal(nominal, part))
            (context.clinicalCache.leftDependentFragments ??= new Set()).add(part);
        }
        break;
      }
    }
    if (destinations) context.clinicalCache.preparationDestinations = destinations;
    // Only a single source indication can qualify. Check its alternatives
    // at most once, even on a sequence containing several PRNs.
    let seenIndication = false;
    for (let end = 1; end < starts.length; end++) {
      const boundary = ends[end];
      if (boundary?.some(({ sign }) => sign && sign.synsem.valence.instructionActions?.[0]?.polarity ===
          AdvicePolarity.Negate && completeWarning(sign, end))) bindReferenceActivity(context, starts, end);
      if (!seenIndication && boundary?.length === 1 && boundary[0].sign?.type === "prn-sign") {
        seenIndication = true;
        const link = soleSequenceLink(starts[end]);
        if (link) independentIndication(context, starts, boundary[0].sign, link);
      }
      if (boundary?.length === 1 && boundary[0].sign?.type === "connector-sign") {
        // An open Site requires an instruction without a Method.
        // The binding checks agreement on frame and end across all
        // readings, so another such instruction cannot change it.
        for (const { sign } of starts[end] ?? []) {
          if (sign?.type !== "instruction-sign" || sign.synsem.head.method ||
              sign.synsem.valence.instructionActions?.length !== 1) continue;
          bindOpenSiteExtent(context, sign, starts, ends);
          break;
        }
      }
      // A Method and its material may already have combined. Retain
      // competing frames ending here, including a possible prohibition.
      if (!boundary || !starts[end]?.some(({ sign }) => sign?.synsem.cont.instructionRelationMarkers?.some(m =>
          !m.implicit && (m.kind === AdviceRelation.Before || m.kind === AdviceRelation.After)))) continue;
      for (const { sign } of boundary) {
        if (!sign || !closedProcedure(context, sign)) continue;
        const frame = sign.synsem.valence.instructionActions![0];
        if (!boundary.some(entry => entry.sign?.synsem.valence.instructionActions?.some(action => action !== frame)))
          (context.clinicalCache.localProcedureArguments ??= new Map()).set(end, { governor: sign, selected: new Set() });
        break;
      }
    }
    let procedure = false;
    let activities: HpsgSign[] | undefined;
    const timedBoundary: number[] = [];
    const calendarEnds: (Set<number> | null)[] = [];
    const followed: boolean[] = [];
    let procedures: Map<number, HpsgSign[]> | undefined;
    for (let i = 0; i < candidates.length; i++) {
      const nominal = candidates[i].sign;
      if (nominal?.type === "site-sign" && nominal.synsem.valence.site?.locativeGovernor)
        bindMeasuredLocative(context, nominal, starts, ends);
      if (nominal?.type === "event-nominal-sign") {
        (activities ??= []).push(nominal);
        continue;
      }
      if (nominal?.type === "instruction-sign") {
        if (finalHeads[nominal.span.start] === i) bindArgumentExtent(context, nominal, starts, ends);
        // The timed boundary checks all lexical views together. A
        // withholding head can also follow a weekday without a marker.
        // A narrower reading cannot close the terminal calendar unless
        // every reading has that same end.
        const at = nominal.span.start;
        const role = nominal.synsem.valence.instructionWithholding?.length === 1 ? 1 : 2;
        if (at && !(timedBoundary[at] & role)) {
          timedBoundary[at] |= role;
          bindTimedArgumentExtent(context, nominal, starts, ends);
        }
        if (nominal.synsem.valence.instructionWithholding) bindCalendarArguments(context, nominal, starts, ends, calendarEnds);
        // The following Activity or sequence is a property of this
        // lexical boundary, independent of the qualifying procedure.
        const end = nominal.span.end, row = starts[end], next = soleSequenceLink(row);
        if (followed[end] === false || (!next && row?.length !== 2) || !closedProcedure(context, nominal)) continue;
        if (followed[end] === undefined) {
          if (row?.length === 2) bindActivityMethod(context, end, starts, ends);
          followed[end] = !!next && !!starts[next.span.end]?.some(({ sign }) =>
            sign?.type === "instruction-sign" && closedProcedure(context, sign));
        }
        if (!next || !followed[end]) continue;
        if (!at && next.synsem.cont.instructionRelationMarkers![0].implicit) procedure = true;
        const args = nominal.synsem.valence.instructionActions![0].args;
        if (args.length === 2 || args.length === 1 && args[0].role === AdviceArgumentRole.Result) {
          let heads = procedures?.get(at);
          if (!heads) (procedures ??= new Map()).set(at, heads = []);
          heads.push(nominal);
        }
        continue;
      }
      if (!nominal || starts[nominal.span.start]?.length !== 1) continue;
      // Require exactly the incomplete head and its complete sibling at
      // this source. A competing governor or nominal keeps all readings.
      const incoming = ends[nominal.span.start];
      if (incoming?.length !== 1 || !incoming[0].sign) continue;
      const head = incoming[0].sign, siblings = starts[head.span.start];
      if (head.type === "dose-sign") continue;
      if (siblings?.length !== 2) continue;
      const full = siblings[siblings[0].sign === head ? 1 : 0].sign;
      if (!full || !ownsProcedureSite(context, head, full, nominal)) continue;

      // A following locative, relative clause or coordination could still
      // extend this object. Only a relation with no such reading closes it.
      const following = starts[nominal.span.end];
      if (!following) continue;
      let relation = false, open = false;
      for (const next of following) {
        const sign = next.sign;
        if (!sign) continue;
        if (sign.type === "connector-sign" && !sign.synsem.cont.coordinationMarker &&
            sign.synsem.cont.instructionRelationMarkers?.length) relation = true;
        // An open condition requires an adjacent directive on its
        // right. It cannot extend the Site on its left.
        else if (sign.type !== "event-head-sign" &&
            !(sign.synsem.cont.eventSyntax?.kind === "phrase" &&
              sign.synsem.cont.eventSyntax.selection.representation === "condition") &&
            !(sign.type === "instruction-sign" && sign.synsem.valence.patientInstruction)) {
          open = true;
          break;
        }
      }
      // The nominal remains available to dedicated Site and Event rules.
      // Generic adjacency cannot use it as another head's free recipient.
      if (relation && !open) (context.clinicalCache.localProcedureSites ??= new Set()).add(nominal);
    }
    if (procedures) for (const heads of procedures.values()) bindProcedureFragments(context, heads, starts, ends);
    if (activities) bindSupportActivities(context, activities, starts);
    // Every local Site and form-dependent Route has now seen its sibling.
    if (procedure && closedProcedureCover(context, starts)) context.clinicalCache.closedProcedureCover = true;
    else if (destinations) {
      const domains = scheduledSupport(context, starts, destinations, ends);
      if (domains) return { compareRoots: domains.compareRoots, domains: domains.restrict ? domains : undefined };
    }
  }
};

// Conjunction enables extra preferences over the same signed roots.
// Retain that switch with the fold. An indication or a local rank reader
// can change during construction and must reopen the competition.
lexicalClosure.fixedOwnedRoots = {
  compare: lexicalClosure.compareOwnedRoots!,
  current: context => !context.clinicalCache.procedureIndication &&
    !localProcedureIndicationRanks.has(context) && !terminalQualifierRanks.has(context) &&
    (context.clinicalCache.explicitConjunction ? "conjunction" : "ordinary")
};

// Without an utterance there are no shared recipients, parallel
// choices, linked times or preparatory conjunctions. The remaining
// safety and local procedure tests require the witnesses excluded here,
// even if another construction activates the corresponding context flag.
lexicalClosure.neutralOwnedRoots = {
  compare: lexicalClosure.compareOwnedRoots!,
  current: context => !localProcedureIndicationRanks.has(context) && !terminalQualifierRanks.has(context),
  admits(root) {
    const { head, cont } = root.synsem;
    const binding = head.dose?.actionBinding;
    return !cont.utterance && !cont.scopedAdministrations?.length &&
      !(binding?.preparation && binding.administration);
  }
};

/** The locative phrase and its article or bare head can share the
 * same coded nominal. Neither can be the following procedure's Site
 * in isolation. Keep independently qualified and differently coded Sites. */
function sameDestinationNominal(owner: HpsgSign, part: HpsgSign): boolean {
  if (owner.span.start >= part.span.start || part.type !== "site-sign" ||
      part.warnings?.length || part.synsem.nonlocal?.scopeRequirements?.length) return false;
  const { head, valence } = part.synsem, selected = owner.synsem.valence.site!, site = valence.site;
  return !!site && site.source === "text" && !site.attachmentClass && !head.dose && !head.method && !head.route && !head.schedule && !valence.instructionActions?.length &&
    !site.treatmentLocus && !site.locativeGovernor && !site.coordination && !site.spatialRelation &&
    !site.restrictions?.length && !site.lateralComplement && !site.lateralComplementRequired &&
    !site.locationOnly && !site.actionOwner && !site.administrationOwner && !site.administrationTargetCount &&
    site.range?.start === selected.range?.start && site.range?.end === selected.range?.end &&
    site.coding?.code === selected.coding!.code && site.coding?.system === selected.coding!.system;
}

function recordDependentObject(context: HpsgClauseContext, start: number, source: HpsgSign | PendingActivity | null): void {
  const objects = context.clinicalCache.dependentEventObjects ??= new Map();
  objects.set(start, objects.has(start) ? null : source);
}

/** The same unheaded Object can be derived after lexical closure by
 * adding modifiers to a Substance one at a time. Require the actual
 * admitted argument fragment, including its complete instruction row.
 * Coded or extended alternatives keep their own continuation. */
function dependentEventObject(context: HpsgClauseContext, sign: HpsgSign): boolean {
  const dependency = context.clinicalCache.dependentEventObjects?.get(sign.span.start);
  if (!dependency) return false;
  const source = "candidate" in dependency ? dependency.candidate : dependency;
  if (source.span.end !== sign.span.end || sign.warnings?.length ||
      sign.synsem.nonlocal?.scopeRequirements?.length) return false;
  const events = sign.synsem.cont.eventSelections, original = source.synsem.cont.eventSelections![0];
  if (events?.length !== 1 || events[0].owner || events[0].daughters.length !== 1 ||
      events[0].instruction !== sign.synsem.valence.instructions?.[0]) return false;
  const event = events[0], daughter = event.daughters[0], nominal = daughter.nominal;
  if (original.owner) {
    const { head, valence } = sign.synsem;
    return !head.method && !head.dose && !head.schedule && !head.route && !valence.site &&
      !valence.instructionActions?.length && !valence.patientInstruction && valence.instructions?.length === 1 &&
      nominal.argument === original.daughters[0].nominal.argument &&
      equalStructuredValues(event.daughters, original.daughters) && equalStructuredValues(event.source, original.source) &&
      (!("candidate" in dependency) || admittedActivity(dependency));
  }
  return nominal.kind === "substance" && !nominal.argument && !nominal.adjuncts?.length &&
    !nominal.action && !nominal.actionSynsem && !nominal.event && !nominal.locations?.length &&
    nominal.start === sign.span.start + 1 && nominal.end === sign.span.end &&
    daughter.relation === original.daughters[0].relation &&
    equalStructuredValues(sign.synsem.valence, source.synsem.valence) &&
    equalStructuredValues(event.arguments, original.arguments) &&
    equalStructuredValues(event.source, original.source);
}

function leftDependentProcedure(context: HpsgClauseContext, left: HpsgSign): boolean {
  return !!(context.clinicalCache.leftDependentFragments?.has(left) ||
    left.type === "event-complement-phrase" && dependentEventObject(context, left) ||
    context.clinicalCache.boundTemporalFragments?.has(left) ||
    left.type === "site-sign" && context.clinicalCache.localProcedureSites?.has(left));
}

/** A prefix composed of lexical daughters must retain at least the
 * least outstanding argument extent of any such cover. A continuation
 * that already carries an independent overt head cannot supply that
 * argument after the two heads have met. Use token indices only for
 * graph positions. Argument extents are authored source offsets. */
function requiredArgumentEnds(
  byStart: readonly (readonly { readonly sign?: HpsgSign }[] | undefined)[], limit: number, scope?: "first-time"
) {
  // A lexical rule can offer a later head before its preceding daughter.
  // Visit positions in source order, including all live closure results.
  const ends: number[] = [0];
  let firstHead: number | undefined, separateHeads = false;
  for (let start = 0; start < limit; start++) {
    const previous = ends[start], entries = byStart[start];
    if (previous === undefined || !entries) continue;
    for (const { sign } of entries) {
      if (!sign) continue;
      // An open argument cannot witness a complete prefix without its
      // selector. Keep every lexical sign for native constituent formation.
      if (start === 0 && needsLeftEventGovernor(sign.synsem.cont.eventSyntax)) continue;
      let required = previous;
      for (const { frame, head } of selectedDirectiveClosure(sign).heads) {
        if (firstHead === undefined) firstHead = head.start;
        else if (firstHead !== head.start) separateHeads = true;
        if (scope === "first-time") {
          const end = firstSelectedTimeEnd(byStart, start, head, frame);
          if (end > required) required = end;
          continue;
        }
        for (const { span } of frame.args) {
          if (span && span.end > required) required = span.end;
        }
      }
      const end = sign.span.end;
      if (ends[end] === undefined || required < ends[end]) ends[end] = required;
    }
  }
  return { ends, separateHeads };
}

/** The lexical Time span may also contain a coordinated or fronted
 * adjunct of the next Action. Only the earliest actual schedule
 * within its first complement is obligatory. A possible connective
 * between the predicate and that complement leaves its owner open. */
function firstSelectedTimeEnd(starts: LexicalBoundaries, start: number, head: TextRange, frame: AdviceFrame): number {
  let first: TextRange | undefined;
  for (const { role, span } of frame.args)
    if (role === AdviceArgumentRole.Time && span && span.start >= head.end &&
        (!first || span.start < first.start)) first = span;
  if (!first) return 0;
  let end = 0;
  for (let i = start; i < starts.length; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const at = sign.tokens[0].sourceStart;
      if (at < head.end) continue;
      if (at >= (end || first.end)) return end;
      if (sign.synsem.cont.coordinationMarker || sign.synsem.cont.instructionRelationMarkers?.length) return 0;
      if (!sign.synsem.head.schedule) continue;
      const through = sign.tokens[sign.tokens.length - 1].sourceEnd;
      if (through <= first.start) continue;
      if (through <= first.end && (!end || through < end)) end = through;
    }
  }
  return end;
}

/** A delimiter before a Clock can introduce a measured command.
 * Prefer the selected edge between those same two Actions to a
 * competing reading that moves the Clock across its own boundary. */
function linkedFrontedClock(sign: HpsgSign, rival: HpsgSign): boolean {
  const s = sign.synsem, other = rival.synsem;
  const edges = s.cont.instructionRelations;
  if (edges?.length !== 1 || !edges[0].implicit || edges[0].kind !== AdviceRelation.Then ||
      !s.valence.temporal?.clocks?.length || !other.valence.temporal?.clocks?.length) return false;
  const edge = edges[0], actions = s.valence.instructionActions, peers = other.valence.instructionActions;
  const dose = s.head.dose?.actionBinding;
  if (actions?.length !== 2 || peers?.length !== 2 || !dose || dose.preparation ||
      other.head.dose?.actionBinding?.argument !== dose.argument || !s.head.method?.sourceRange ||
      selectedActionOrigin(actions[0]) !== selectedActionOrigin(peers[0]) ||
      selectedActionOrigin(actions[1]) !== selectedActionOrigin(peers[1]) ||
      !selectedActionOwnsMethod(actions[1], s.head.method) || actions[0].span.end > edge.sourceRange.start) return false;
  const point = s.valence.temporal.clocks[0], prior = other.valence.temporal.clocks[0];
  return point.owner === actions[1] && prior.owner === peers[0] && !!point.relation && point.relation === prior.relation &&
    edge.sourceRange.end <= point.sourceRange.start && point.sourceRange.end <= s.head.method.sourceRange.start &&
    point.sourceRange.start === prior.sourceRange.start && point.sourceRange.end === prior.sourceRange.end;
}

/** A distinct predicate with its own nominal followed by a
 * selected Time cannot also consume a preceding selector's Time.
 * An Amount alone permits a fronted clock. A provisional Object
 * overlapping that Amount has not established a separate nominal. */
function independentTimedHeadBeyond(sign: HpsgSign, required: number): boolean {
  if (!sign.synsem.valence.instructionDirectives?.length) return false;
  for (const { head, frame } of selectedDirectiveClosure(sign).heads) {
    if (head.start < required) continue;
    let recipient: TextRange | undefined, time: TextRange | undefined, amount: TextRange | undefined;
    for (const { role, span } of frame.args) {
      if (!span || span.start < head.end) continue;
      if (role === AdviceArgumentRole.Site || role === AdviceArgumentRole.Object) {
        if (recipient) return false;
        recipient = span;
      }
      if (role === AdviceArgumentRole.Time && (!time || span.start < time.start)) time = span;
      if (role === AdviceArgumentRole.Amount) {
        if (amount) return false;
        amount = span;
      }
    }
    if (recipient && time && recipient.end <= time.start &&
        (!amount || amount.end <= recipient.start || recipient.end <= amount.start)) return true;
  }
  return false;
}

function independentHeadBeyond(sign: HpsgSign, required: number): boolean {
  const { heads, closed } = selectedDirectiveClosure(sign);
  if (!closed) return false;
  for (let i = 0; i < heads.length; i++) if (heads[i].head.start >= required) return true;
  return false;
}

/** A leading condition is obligatory only where no other lexical
 * cover reaches the first constituent boundary. A longer guard does
 * not end there and is unaffected by this obligation. */
function frontedGuardEnd(starts: LexicalBoundaries, suffix?: Uint8Array): number {
  const first = starts[0];
  if (!first?.some(({ sign }) => sign?.synsem.valence.instructionCondition)) return 0;
  let end = Infinity;
  for (const { sign } of first) if (sign && (!suffix || suffix[sign.span.end]) && sign.span.end < end) end = sign.span.end;
  if (!Number.isFinite(end)) return 0;
  for (const { sign } of first) {
    if (!sign || sign.span.end !== end) continue;
    const d = sign.synsem.valence.instructionCondition;
    if (!d?.predicate || d.alternative || d.antecedent || sign.synsem.head.dose ||
        sign.synsem.valence.instructionActions?.length || sign.synsem.cont.condition ||
        sign.synsem.nonlocal?.scopeRequirements?.length || sign.warnings?.length) return 0;
  }
  return end;
}

/** A delimiter can attach to either side of the same guard. Require
 * agreement of all lexical alternatives on its extent and function. */
function guardDelimiterEnd(starts: LexicalBoundaries, end: number): number {
  const entries = starts[end];
  if (!entries?.length) return end;
  let next = end, delimiter = false;
  for (const { sign } of entries) {
    if (!sign) continue;
    if (next !== end && next !== sign.span.end) return end;
    next = sign.span.end;
    if (sign.type === "event-coordinator-sign") continue;
    const links = sign.synsem.cont.instructionRelationMarkers;
    if (sign.type !== "connector-sign" || !sign.synsem.cont.coordinationMarker?.implicit ||
        links?.length !== 1 || !links[0].implicit || links[0].kind !== AdviceRelation.Then) return end;
    delimiter = true;
  }
  return delimiter ? next : end;
}

/** A direct nominal and an independent instruction can select the
 * same actual head, Object and directive. The procedural Method has no
 * administration slot in this scope. Keep its lexical instruction row
 * when the sibling supplies exactly that selected source and owner. */
function completeNominalInstruction(target: HpsgSign, starts: LexicalBoundaries): boolean {
  const { head, valence, cont, nonlocal } = target.synsem;
  if (target.type !== "head-complement-phrase" || head.dose || head.schedule ||
      valence.instructionActions?.length !== 1 ||
      valence.instructionDirectives?.length !== 1 || cont.eventSelections || target.warnings?.length ||
      nonlocal?.scopeRequirements?.length || hasOpenInstructionDirective(target.synsem)) return false;
  for (const key in valence) {
    if (key !== "instructionActions" && key !== "instructionDirectives" &&
        valence[key as keyof typeof valence] !== undefined) return false;
  }
  if ((head.method || head.route) && !procedureOwnsScopedHead(head, valence.instructionActions)) return false;
  const frame = valence.instructionActions[0], object = frame.args[0];
  if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      frame.args.length !== 1 || object.role !== AdviceArgumentRole.Object ||
      object.quantity || object.relation || object.span?.end !== frame.span.end ||
      frame.span.start !== target.tokens[0].sourceStart ||
      frame.span.end !== target.tokens[target.tokens.length - 1].sourceEnd) return false;
  for (const { sign } of starts[target.span.start] ?? []) {
    if (sign?.type !== "instruction-sign" || sign.span.end !== target.span.end ||
        sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    const v = sign.synsem.valence, row = v.instructions?.[0];
    if (!sign.synsem.head.method && !sign.synsem.head.dose && !sign.synsem.head.schedule &&
        !v.site && !v.instructionCondition && !v.prn && !sign.synsem.cont.eventSelections &&
        v.instructionActions?.length === 1 && v.instructionActions[0] === frame &&
        v.instructionDirectives?.length === 1 && v.instructionDirectives[0] === valence.instructionDirectives[0] &&
        v.instructions?.length === 1 && row?.attachment === "independent" && row.text === frame.sourceText &&
        row.frames?.length === 1 && row.frames[0] === frame) return true;
  }
  return false;
}

/** A fronted condition must end on a complete target. An unresolved
 * temporal marker still selects another endpoint. The guard may close
 * before the marker, or over both endpoints. A coordinated target can
 * still select an outer postposed condition and keeps both orders. */
function incompleteGuardTarget(target: HpsgSign): boolean {
  const actions = target.synsem.valence.instructionActions;
  if (!actions?.length || target.synsem.valence.instructionCoordinations?.length) return false;
  const end = target.tokens[target.tokens.length - 1].sourceEnd;
  for (const marker of target.synsem.cont.instructionRelationMarkers ?? []) {
    if (marker.implicit || marker.sourceRange.end !== end ||
        !relationHasSemanticClass(marker.kind, "temporal")) continue;
    if (actions.every(action => action.span.end <= marker.sourceRange.start)) return true;
  }
  return false;
}

/** A temporal governor still needs its local endpoint when every
 * lexical cover reaching the boundary ends in that open relation.
 * A competing complete lexical head or a different link leaves the
 * boundary unrestricted. Compute this before chart insertion. */
function openTemporalEndpoints(starts: LexicalBoundaries, ends: readonly number[]): Uint8Array {
  const open = new Uint8Array(ends.length);
  for (let i = 0; i < starts.length; i++) {
    if (ends[i] === undefined) continue;
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const end = sign.span.end;
      if (open[end] === 2) continue;
      const { eventSyntax, instructionRelationMarkers: links } = sign.synsem.cont;
      const temporal = eventSyntax?.kind === "head"
        ? eventSyntax.heads.length === 1 && !eventSyntax.heads[0].unresolved &&
          (eventSyntax.heads[0].relation === "before" || eventSyntax.heads[0].relation === "after")
        : sign.type === "connector-sign" && links?.length === 1 && !links[0].implicit &&
          relationHasSemanticClass(links[0].kind, "temporal");
      open[end] = temporal ? 1 : 2;
    }
  }
  return open;
}

/** An unowned Activity, material or initial temporal link selects a
 * preceding head. A following coordinate with its own predicate and
 * target cannot supply it. Time and its competing scopes stay open. */
function detachedGuardArgument(left: HpsgSign, right: HpsgSign): boolean {
  const a = left.synsem.cont, b = right.synsem.cont;
  const marker = a.coordinationMarker ?? b.coordinationMarker;
  if (!marker?.sourceRange || marker.implicit || a.coordinationMarker && b.coordinationMarker ||
      left.synsem.head.dose || right.synsem.head.dose || a.scopedAdministrations?.length) return false;
  const start = left.tokens[0].sourceStart;
  let pending = false;
  for (const event of a.eventSelections ?? []) {
    if (event.source.start !== start || event.owner || event.timing || event.arguments?.length !== 1) continue;
    const arg = event.arguments[0];
    if (arg.role === AdviceArgumentRole.Activity) pending = true;
    // A material nominal can have either a coded argument or a free
    // Object projection. Both select the same missing local head.
    if (event.kind === "complement" && !event.condition && !event.administration &&
        event.daughters.length === 1 &&
        (event.daughters[0].nominal.kind === "substance" || event.daughters[0].nominal.kind === "material") &&
        event.daughters[0].relation === "with" && arg.relation === "with" &&
        (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material ||
         arg.role === AdviceArgumentRole.Object)) pending = true;
  }
  for (const relation of a.instructionRelationMarkers ?? []) {
    if (!relation.implicit && relation.sourceRange.start === start &&
        relationHasSemanticClass(relation.kind, "temporal")) pending = true;
  }
  if (!pending) return false;
  for (const { condition } of b.scopedAdministrations ?? []) {
    if (marker.sourceRange.end <= condition.sourceStart && condition.sourceEnd <= condition.targetStart &&
        condition.frames.length) return true;
  }
  return false;
}

/** A separately guarded procedure is a sibling of the preposed
 * condition's target. Preserve a PRN-only reading without a closed
 * guard, even when it covers the same text. */
function independentGuardedTarget(left: HpsgSign, right: HpsgSign, initial: boolean): boolean {
  const a = left.synsem, b = right.synsem, scopes = b.cont.scopedAdministrations;
  const after = b.valence.instructionActions;
  if (!scopes?.length || !after?.length || a.head.dose || b.head.dose || a.valence.instructionCondition ||
      b.valence.instructionCondition || a.valence.instructionWithholding || b.valence.instructionWithholding ||
      a.valence.opaqueInstruction || b.valence.opaqueInstruction ||
      left.consumedTokenIndices.length !== left.span.end - left.span.start ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start)
    return false;
  const occurrences = selectedActionOccurrences(after);
  // A completed coordination inside the proposed target already
  // entails the very same exclusion as a newly joined sibling.
  for (const edge of b.valence.instructionCoordinations ?? []) {
    if (edge.implicit) continue;
    const from = occurrences.current(edge.left), to = occurrences.current(edge.right);
    if (from && to && independentlyGuardedConjunct(scopes, occurrences, edge.sourceRange, from, to)) return true;
  }
  const marker = a.cont.coordinationMarker ?? b.cont.coordinationMarker;
  const before = a.valence.instructionActions;
  if (!marker || marker.implicit || !marker.sourceRange ||
      a.cont.coordinationMarker && b.cont.coordinationMarker) return false;
  if (!before?.length) {
    // The first guard must select a complete target. The nested scope
    // requires ownership of every target token. Patient prose alone has
    // no Action, Amount or temporal range that can own its first token.
    // Leave opaque instruction rows and alternate predicates available.
    if (!initial || !a.valence.patientInstruction || a.valence.instructions ||
        a.head.method || a.head.route || a.head.schedule || a.valence.site ||
        a.valence.temporal || a.valence.prn || a.cont.eventSelections ||
        a.cont.scopedAdministrations || a.cont.instructionRelationMarkers ||
        a.nonlocal?.scopeRequirements?.length || left.tokens[0].sourceEnd > marker.sourceRange.start) return false;
    for (const scope of scopes) {
      const condition = scope.condition;
      if (marker.sourceRange.end <= condition.sourceStart &&
          condition.sourceEnd <= condition.targetStart && condition.frames.length) return true;
    }
    return false;
  }
  const from = before[before.length - 1], to = after[0];
  if (from.modality || from.polarity || to.modality || to.polarity ||
      !a.valence.instructionDirectives?.some(d => d.frame === from) ||
      !b.valence.instructionDirectives?.some(d => d.frame === to)) return false;
  return independentlyGuardedConjunct(scopes, occurrences, marker.sourceRange, from, to);
}

/** A recurrence can close at source end or at its sole implicit
 * sequence boundary. No competing complete head, unresolved nominal
 * or longer lexical edge may use the same source. */
function completeCadence(whole: HpsgSign, starts: LexicalBoundaries, allowInterval = false): boolean {
  const { start, end } = whole.span;
  const selected = whole.synsem.head.schedule, timing = whole.synsem.valence.temporal;
  const interval = allowInterval && !selected?.frequency && !timing?.independentFrequency;
  if (whole.warnings?.length || !selected?.period || !selected.periodUnit ||
      !timing?.independentCadence || !interval && (!selected.frequency || !timing.independentFrequency) ||
      timing.recurrenceRanges?.length !== 1)
    return false;
  const range = timing.recurrenceRanges[0];
  if (range.start !== whole.tokens[0].sourceStart || range.end !== whole.tokens[whole.tokens.length - 1].sourceEnd)
    return false;
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign === whole) continue;
    if (sign.warnings?.length || sign.span.end > end || i === start && sign.span.end === end) return false;
    // A shorter temporal head with no lexical continuation at its
    // right edge cannot provide a separate analysis of the interval.
    if (interval && i === start && sign.span.end === start + 1 &&
        (sign.type === "event-head-sign" || sign.type === "connector-sign") &&
        !starts[sign.span.end]?.length) continue;
    if (sign.type === "schedule-sign" && sign.synsem.valence.temporal?.countCadences?.length === 1) continue;
    if (sign.type === "schedule-sign" && i === start && sign.synsem.valence.temporal?.independentFrequency &&
        sign.synsem.head.schedule?.frequency === selected.frequency) continue;
    const syntax = sign.synsem.cont.eventSyntax;
    if (!syntax || syntax.kind !== "modifier" && !(syntax.kind === "nominal" &&
        !syntax.nominal.action && !syntax.nominal.event && !syntax.nominal.actionSynsem)) return false;
  }
  return true;
}

/** Conflicting counts cannot close on the same recipient. Require
 * both independent frequencies and the exact shared lexical cadence. */
function terminalFrequencyCount(whole: HpsgSign, starts: LexicalBoundaries): HpsgSign | undefined {
  const { start, end } = whole.span, siblings = starts[start];
  const selected = whole.synsem.head.schedule!, timing = whole.synsem.valence.temporal!;
  if (siblings?.length !== 2) return;
  const count = siblings[siblings[0].sign === whole ? 1 : 0].sign;
  if (count?.type !== "schedule-sign" || count.span.end >= end || count.warnings?.length) return;
  const units = starts[count.span.end], unit = units?.length === 1 && units[0].sign;
  if (!unit || unit.type !== "schedule-sign" || unit.span.end !== end || unit.warnings?.length) return;
  const a = count.synsem.head.schedule, b = unit.synsem.head.schedule;
  const u = count.synsem.valence.temporal, v = unit.synsem.valence.temporal;
  const range = timing.recurrenceRanges![0], cadence = v?.countCadences;
  if (!a || a.frequency !== selected.frequency || b?.frequency !== 1 || a.frequency === b.frequency ||
      a.period !== selected.period || b.period !== a.period || a.periodUnit !== selected.periodUnit ||
      b.periodUnit !== a.periodUnit || !u?.independentFrequency || !u.independentCadence ||
      !v?.independentFrequency || !v.independentCadence || u.recurrenceRanges?.length !== 1 ||
      v.recurrenceRanges?.length !== 1 || cadence?.length !== 1 ||
      u.recurrenceRanges[0].start !== range.start || u.recurrenceRanges[0].end !== count.tokens[count.tokens.length - 1].sourceEnd ||
      cadence[0].start !== unit.tokens[0].sourceStart || cadence[0].end !== range.end ||
      !equalStructuredValues(cadence[0], v.recurrenceRanges[0])) return;
  return count;
}

/** Only independent phases with no shared or elliptical recipient
 * may reuse the final member. Each predecessor owns its own cadence. */
function independentRecipients(right: HpsgSign, finalAdjunct = false): boolean {
  const value = right.synsem.cont.utterance!;
  const last = value.members[value.members.length - 1];
  if (!last || last.sourceRange.end !== right.tokens[right.tokens.length - 1].sourceEnd ||
      value.mealPattern || (!finalAdjunct && value.adjuncts) || last.choice || last.daughters || last.administrationGroup ||
      last.authored === false || last.allowance || last.daughterLinks || value.pending?.condition ||
      value.pending && (!value.pending.implicit || value.pending.kind !== "independent") ||
      value.links.length !== value.members.length - 1) return false;
  for (let i = 0; i < value.links.length; i++) {
    const link = value.links[i], prior = value.members[i];
    if (link.kind !== "independent" || !link.implicit || link.from !== i || link.to !== i + 1 ||
        !link.phaseBoundary || link.cadenceDonor !== undefined || link.condition || link.recipientDomain ||
        link.prnAmountEllipsis || !prior.synsem.head.schedule ||
        !prior.synsem.valence.temporal?.independentCadence) return false;
  }
  return true;
}

/** Share a procedure extension only after its scheduled counterpart
 * is live at the same source boundary. The final Method owns the
 * recurrence. Every Action, argument and earlier attachment must agree.
 * A sole local head must own an explicit Amount. An independent
 * successor can also select its own Site if every predecessor has
 * already closed its own cadence. A shared or elliptical link cannot
 * certify that the final time belongs only to this last member. */
function selectedTerminalProcedure(right: HpsgSign, cadence: HpsgSign, starts: LexicalBoundaries,
  manner?: HpsgInstructionManner): boolean {
  const value = right.synsem.cont.utterance;
  const last = value && value.members[value.members.length - 1];
  const terminal = last?.synsem ?? right.synsem;
  const { head, valence, cont } = terminal;
  const actions = valence.instructionActions, site = valence.site, method = head.method;
  if (!actions?.length || !site && !head.dose && !manner || !method || head.schedule || right.warnings?.length ||
      cont.utterance || cont.coordinationMarker || (cont.instructionRelations?.length ?? 0) !== actions.length - 1 ||
      !selectedActionOwnsMethod(actions[actions.length - 1], method) ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return false;
  if (manner) {
    if (value || actions.length !== 1 || actions[0] !== manner.frame ||
        valence.instructionManners?.length !== 1 || valence.instructionManners[0] !== manner) return false;
  } else if (actions.length === 1) {
    if (site && site.actionOwner !== actions[0]) return false;
    if (head.dose ? head.dose.actionBinding?.frame !== actions[0] || head.dose.actionBinding.preparation :
        !site || !value?.links.length) return false;
  }
  if (value && !independentRecipients(right)) return false;
  witness: for (const { sign } of starts[right.span.start] ?? []) {
    if (!sign || sign.span.end !== cadence.span.end || sign.warnings?.length ||
        sign.score !== right.score + cadence.score + 1 ||
        sign.evidence.length !== right.evidence.length + cadence.evidence.length + 1 ||
        sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
    const full = sign.synsem.cont.utterance;
    if (value ? !full || right.type !== sign.type || full.members.length !== value.members.length : full) continue;
    if (full && value) for (let i = 0; i < value.members.length - 1; i++)
      if (full.members[i].synsem !== value.members[i].synsem) continue witness;
    const next = full ? full.members[full.members.length - 1].synsem : sign.synsem;
    const time = next.valence.temporal, prior = valence.temporal;
    if (manner && next.valence.instructionManners?.[0] !== manner) continue;
    if (next.head.method !== method || next.head.dose !== head.dose ||
        next.head.schedule !== cadence.synsem.head.schedule || !time?.independentFrequency ||
        !time.independentCadence || next.valence.instructionActions?.length !== actions.length ||
        !equalStructuredValues(time.recurrenceRanges, cadence.synsem.valence.temporal!.recurrenceRanges))
      continue;
    for (let i = 0; i < actions.length; i++)
      if (next.valence.instructionActions[i] !== actions[i]) continue witness;
    if (next.valence.site?.actionOwner !== site?.actionOwner ||
        next.valence.site?.administrationOwner !== site?.administrationOwner) continue;
    if (!equalStructuredValues(next, {
      ...terminal, head: { ...head, schedule: next.head.schedule },
      valence: { ...valence, temporal: { ...prior, ...cadence.synsem.valence.temporal } }
    })) continue;
    if (!value || !last) return true;
    const members = value.members.slice();
    members[members.length - 1] = { ...last, synsem: next,
      sourceRange: { ...last.sourceRange, end: cadence.tokens[cadence.tokens.length - 1].sourceEnd } };
    if (equalStructuredValues(full, { ...value, members })) return true;
  }
  return false;
}

/** A Method can select a qualitative Manner instead of an Amount.
 * Share its final recurrence only when the lexical Method, instruction
 * and actual scheduled daughter select exactly that argument. */
function mannerBindings(context: HpsgClauseContext, starts: LexicalBoundaries) {
  let boundary = 0;
  for (let i = context.limit - 1; i > 0; i--) {
    const link = soleSequenceLink(starts[i]);
    if (!link || link.span.end === context.limit) continue;
    if (link.synsem.cont.instructionRelationMarkers![0].implicit) return;
    boundary = link.span.end;
    break;
  }
  if (!boundary) return;
  let head: HpsgSign | undefined;
  for (const { sign } of starts[boundary] ?? []) {
    if (!sign?.synsem.head.method) continue;
    if (head) return;
    head = sign;
  }
  const actions = head?.synsem.valence.instructionActions, method = head?.synsem.head.method;
  if (!head || !method || head.warnings?.length || actions?.length !== 1 ||
      !selectedActionOwnsMethod(actions[0], method)) return;
  const owner = actions[0], argument = owner.args[0];
  if (owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
      owner.args.length !== 1 || argument.role !== AdviceArgumentRole.Manner ||
      !argument.span || argument.span.end !== owner.span.end) return;
  let nominal: HpsgSign | undefined;
  for (const { sign } of starts[head.span.end] ?? []) {
    const rows = sign?.synsem.valence.instructionManners;
    if (!sign || !rows?.length) continue;
    if (nominal || rows.length !== 1 || rows[0].frame !== owner || rows[0].argument !== argument ||
        argument.span.start !== sign.tokens[0].sourceStart ||
        argument.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
        sign.warnings?.length || rows[0].instruction.attachment !== "administration") return;
    nominal = sign;
  }
  if (!nominal) return;
  const manner = nominal.synsem.valence.instructionManners![0];
  for (const { sign: time } of starts[nominal.span.end] ?? []) {
    if (time?.type !== "schedule-sign" || !completeCadence(time, starts)) continue;
    if (time.span.end !== context.limit) {
      const end = soleSequenceLink(starts[time.span.end]);
      if (!end || end.span.end !== context.limit || !end.synsem.cont.instructionRelationMarkers![0].implicit) continue;
    }
    // An earlier regimen or an open condition can still share this Time.
    for (let j = 0; j < time.span.start; j++) for (const { sign } of starts[j] ?? []) {
      if (!sign) continue;
      const { valence, head, cont, nonlocal } = sign.synsem;
      if (head.dose || head.schedule || valence.prn || valence.instructionReferences?.length ||
          valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
          cont.guard || cont.condition || cont.clinicalAdjunct || nonlocal?.scopeRequirements?.length ||
          sign.type === "guard-marker-sign") return;
    }
    const count = terminalFrequencyCount(time, starts);
    return (left: HpsgSign, right: HpsgSign) => {
      if (right === count && left.synsem.valence.instructionManners?.[0] === manner) return false;
      if (right.span.end !== time.span.start || right.synsem.head.method !== method ||
          right.synsem.valence.instructionManners?.[0] !== manner) return true;
      return !selectedTerminalProcedure(right, time, starts, manner);
    };
  }
}

/** A terminal delimiter closes the source of the last authored
 * member. Retain the open projection until the identical closed
 * member list exists, including every link and selected argument. */
function terminalRecipient(right: HpsgSign, end: HpsgSign, starts: LexicalBoundaries): boolean {
  const value = right.synsem.cont.utterance;
  if (!value || !value.pending && value.kind !== "independent" ||
      right.warnings?.length || right.consumedTokenIndices.length !== right.span.end - right.span.start ||
      !independentRecipients(right)) return false;
  const last = value.members[value.members.length - 1];
  const { head, valence } = last.synsem;
  // A lone pending frequency still admits a later attachment to its
  // predecessor. Only an explicit clock supplies its own time point.
  if (!head.schedule || !head.method || !valence.instructionActions?.length ||
      value.pending && !value.links.length && (!head.schedule.timeOfDay?.length || head.schedule.frequency) ||
      !selectedActionOwnsMethod(valence.instructionActions[valence.instructionActions.length - 1], head.method) ||
      !valence.temporal?.independentCadence && !head.schedule.timeOfDay?.length) return false;
  witness: for (const { sign } of starts[right.span.start] ?? []) {
    if (!sign || right.type !== sign.type || sign.span.end !== end.span.end || sign.warnings?.length ||
        sign.score !== right.score + end.score + 1 ||
        sign.evidence.length !== right.evidence.length + end.evidence.length + 1 ||
        sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
    const full = sign.synsem.cont.utterance;
    if (!full || full.members.length !== value.members.length) continue;
    for (let i = 0; i < value.members.length; i++)
      if (full.members[i].synsem !== value.members[i].synsem) continue witness;
    const members = value.members.slice();
    members[members.length - 1] = { ...last, sourceRange: { ...last.sourceRange,
      end: end.tokens[end.tokens.length - 1].sourceEnd } };
    if (equalStructuredValues(full, { ...value, members })) return true;
  }
  return false;
}

/** The Method beyond an interior cadence needs an actual complete
 * scheduled projection. A bare Method may still inherit the time. */
function independentlyTimedRecipient(context: HpsgClauseContext, starts: LexicalBoundaries, start: number): boolean {
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.warnings?.length || sign.consumedTokenIndices.length !== sign.span.end - start) continue;
    if (sign.span.end !== context.limit) {
      const end = soleSequenceLink(starts[sign.span.end]);
      if (end?.span.end !== context.limit || !end.synsem.cont.instructionRelationMarkers![0].implicit) continue;
    }
    const { head, valence, cont } = sign.synsem;
    const actions = valence.instructionActions, time = head.schedule;
    if (!selectedDirectiveClosure(sign).closed || valence.opaqueInstruction ||
        cont.instructionRelationMarkers?.length || sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    if (head.method && actions?.length === 1 && selectedActionOwnsMethod(actions[0], head.method) &&
        actions[0].span.start === sign.tokens[0].sourceStart && !cont.utterance && !cont.coordinationMarker &&
        !actions[0].polarity && !actions[0].modality && time &&
        (valence.temporal?.independentCadence || time.timeOfDay?.length)) return true;
  }
  return false;
}

interface ProcedureSuccessor {
  time: HpsgSign;
  marker: HpsgSign;
  method: HpsgSign;
  manner?: HpsgSign;
  // Only lexical modifiers belonging to this same independent successor.
  modifiers?: HpsgSign[];
}

/** A recurrence may be followed by a separate Method. If an
 * instruction also starts on the marker, its head must be exactly
 * that Method's own Action. Keep all competing recipients live. */
function procedureSuccessor(time: HpsgSign, starts: LexicalBoundaries, manner?: HpsgSign): ProcedureSuccessor | undefined {
  const entries = starts[(manner ?? time).span.end];
  let marker = soleSequenceLink(entries);
  let alternative: AdviceFrame | undefined;
  if (!marker && entries?.length === 2) {
    const a = entries[0].sign, b = entries[1].sign;
    marker = a?.type === "connector-sign" ? a : b;
    const phrase = marker === a ? b : a;
    const row = marker?.synsem.cont.instructionRelationMarkers;
    const actions = phrase?.synsem.valence.instructionActions;
    if (marker?.type !== "connector-sign" || marker.synsem.cont.coordinationMarker ||
        row?.length !== 1 || row[0].implicit || row[0].kind !== AdviceRelation.Then ||
        phrase?.type !== "instruction-sign" || phrase.warnings?.length || actions?.length !== 1) return;
    alternative = actions[0];
  }
  if (!marker || marker.warnings?.length) return;
  const method = followingMethod(marker, starts, alternative);
  if (method) return { time, marker, method, manner };
}

function followingMethod(marker: HpsgSign, starts: LexicalBoundaries, alternative?: AdviceFrame): HpsgSign | undefined {
  let method: HpsgSign | undefined;
  for (const { sign } of starts[marker.span.end] ?? []) {
    const head = sign?.synsem.head.method;
    if (!sign || !head) continue;
    const actions = sign.synsem.valence.instructionActions;
    if (method || sign.warnings?.length || actions?.length !== 1 || alternative && actions[0] !== alternative ||
        !selectedActionOwnsMethod(actions[0], head) || actions[0].span.start !== sign.tokens[0].sourceStart ||
        actions[0].polarity || actions[0].modality) return;
    method = sign;
  }
  return method;
}

/** The child requests must partition one authored reason in order.
 * A joint indication has inner requests. Alternatives have peers.
 * Neither form licenses choosing a single symptom as the reason. */
function coversReason(whole: PrnReasonLookupRequest, parts: readonly PrnReasonLookupRequest[]): boolean {
  if (!whole.range || parts.length < 2) return false;
  let end = whole.range.start;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i], range = part.range;
    if (part.isProbe || part.triggerPhase || part.inputText !== whole.inputText ||
        !range || range.end <= range.start || (i ? range.start <= end : range.start !== end)) return false;
    end = range.end;
  }
  return end === whole.range.end;
}

/** A Manner is self-contained only if its argument owns the complete
 * source. A reason must point to that same local indication throughout.
 * Leave triggered, conditional and unresolved groupings open. */
function closedProcedureManner(sign: HpsgSign): boolean {
  const prn = sign.synsem.valence.prn, manner = prn?.instructionArguments?.[0];
  if (sign.type !== "prn-sign" || sign.warnings?.length || !prn?.enabled || prn.conditional ||
      prn.triggerPhase || !prn.sourceRange || prn.sourceRange.start !== sign.tokens[0].sourceStart ||
      prn.sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      prn.instructionArguments?.length !== 1 || manner?.role !== AdviceArgumentRole.Manner ||
      !equalStructuredValues(manner.span, prn.sourceRange) ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return false;
  if (!prn.reasonText && !prn.reasons?.length && !prn.lookupRequest && !prn.lookupRequests?.length) return true;
  const request = prn.lookupRequest, range = request?.range;
  const reasons = prn.reasons, requests = prn.lookupRequests;
  if (!range || request.isProbe || request.triggerPhase || prn.sourceRange.start >= range.start ||
      range.end !== prn.sourceRange.end || request.text !== prn.reasonText ||
      !reasons?.length || requests?.length !== reasons.length) return false;
  if (reasons.length === 1) {
    const reason = reasons[0];
    return !reason.triggerPhase && reason.text === prn.reasonText &&
      equalStructuredValues(reason.lookupRequest, request) && equalStructuredValues(requests[0], request) &&
      (!reason.conjuncts || coversReason(request, reason.conjuncts));
  }
  if (manner.components?.length !== reasons.length || !coversReason(request, requests)) return false;
  for (let i = 0; i < reasons.length; i++) {
    const part = reasons[i], component = manner.components[i];
    if (part.conjuncts || part.triggerPhase || part.text !== requests[i].text ||
        component.role !== "qualifier" || component.text !== part.text ||
        !equalStructuredValues(requests[i], part.lookupRequest)) return false;
  }
  return true;
}

/** A pure coordinator between two selected requests is internal to
 * the indication only at the level licensed by that indication. */
function reasonConnector(sign: HpsgSign, manner: HpsgSign | undefined): boolean {
  if (!manner || manner.span.start >= sign.span.start || sign.span.end >= manner.span.end) return false;
  const marker = sign.synsem.cont.coordinationMarker!, range = marker.sourceRange!;
  const prn = manner.synsem.valence.prn!;
  const parts = marker.coordination === "disjunction" ? prn.lookupRequests :
    marker.coordination === "conjunction" ? prn.reasons?.[0].conjuncts : undefined;
  if (!parts || parts.length < 2) return false;
  // coversReason has verified strictly ordered, disjoint ranges.
  // Find this gap without rescanning the list for every connector.
  let lo = 1, hi = parts.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (parts[mid].range!.start < range.end) lo = mid + 1;
    else hi = mid;
  }
  return lo < parts.length && parts[lo - 1].range!.end <= range.start;
}

/** Every selected Time modifier has its own complete lexical source.
 * An introduced Duration can follow a recurrence, with or without a
 * PRN between them. Do not infer its scope from the numeric value. */
function procedureDuration(rows: LexicalBoundaries[number]): HpsgSign | undefined {
  const sign = rows?.length === 1 ? rows[0].sign : undefined;
  if (!sign || sign.type !== "schedule-sign" || sign.warnings?.length ||
      !sign.synsem.head.schedule?.duration || sign.synsem.head.schedule.frequency ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return;
  const duration = sign.synsem.valence.temporal?.durations;
  if (duration?.length === 1 && duration[0].kind === "duration" && duration[0].introducer &&
      duration[0].sourceRange.start === sign.tokens[0].sourceStart &&
      duration[0].sourceRange.end === sign.tokens[sign.tokens.length - 1].sourceEnd) return sign;
}

// A short measure can also describe local elapsed procedure time.
function activityCourse(rows: LexicalBoundaries[number]) {
  const duration = activityDuration(rows), unit = duration?.synsem.head.schedule?.durationUnit;
  if (unit === FhirPeriodUnit.Day || unit === FhirPeriodUnit.Week ||
      unit === FhirPeriodUnit.Month || unit === FhirPeriodUnit.Year) return duration;
}

// The nominal Duration and its schedule must agree on the signed
// quantity, unit, relation and complete source.
function activityDuration(rows: LexicalBoundaries[number]) {
  if (!rows?.length || rows.length > 2) return;
  const nominal = rows.find(x => x.sign?.type === "procedure-duration-sign")?.sign;
  const course = procedureDuration(nominal ? rows.filter(x => x.sign !== nominal) : rows);
  const schedule = course?.synsem.head.schedule, unit = schedule?.durationUnit;
  const bound = course?.synsem.valence.temporal?.durations?.[0];
  if (!schedule || !course || !bound || bound.relation !== AdviceRelation.For ||
      bound.selectedScope || bound.pairedRange || bound.followsCourse || bound.treatmentOrigin || !unit) return;
  if (nominal) {
    const arg = nominal.synsem.valence.nominalArgument;
    if (nominal.warnings?.length || nominal.span.end !== course.span.end ||
        arg?.role !== AdviceArgumentRole.Duration || arg.relation !== bound.relation ||
        arg.span?.start !== bound.sourceRange.start || arg.span.end !== bound.sourceRange.end ||
        !arg.quantity || arg.quantity.unit !== unit || arg.quantity.value !== schedule.duration) return;
  }
  return course;
}

/** The number is still a chart daughter. It need not reopen the earlier
 * preparation when the Duration owns precisely this quantity through
 * its own quantity-and-unit constituent. */
function durationQuantity(sign: HpsgSign, starts: LexicalBoundaries, whole: HpsgSign): boolean {
  const dose = sign.synsem.head.dose, range = sign.synsem.valence.temporal?.doseRanges;
  if (sign.type !== "dose-sign" || sign.warnings?.length || !dose?.value ||
      whole.span.start >= sign.span.start || whole.span.end <= sign.span.end ||
      range?.length !== 1 || range[0].start !== sign.tokens[0].sourceStart ||
      range[0].end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return false;
  for (const key in dose) if (key !== "value" && dose[key as keyof typeof dose] !== undefined) return false;
  const schedule = whole.synsem.head.schedule!;
  if (schedule.duration !== dose.value || !schedule.durationUnit) return false;
  for (const { sign: part } of starts[sign.span.start] ?? []) {
    const time = part?.synsem.head.schedule, source = part?.synsem.valence.temporal?.durations;
    if (part?.type === "schedule-sign" && !part.warnings?.length && part.span.end === whole.span.end &&
        time?.duration === schedule.duration && time.durationUnit === schedule.durationUnit &&
        source?.length === 1 && source[0].kind === "duration" && source[0].sourceRange.start === range[0].start &&
        source[0].sourceRange.end === whole.tokens[whole.tokens.length - 1].sourceEnd) return true;
  }
  return false;
}

/** An administration instruction may carry its own source between
 * a closed Method and its Time. Exclude competing heads and any
 * independent timing, condition, or reference on this daughter. */
function localInstruction(sign: HpsgSign): boolean {
  const rows = sign.synsem.valence.instructions;
  if (rows?.length !== 1 || rows[0].attachment !== "administration" || rows[0].frames?.length ||
      sign.warnings?.length || sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !equalStructuredValues(sign.synsem, { head: {}, valence: { instructions: rows },
        cont: { clauseKind: "administration" } })) return false;
  const evidence = rows[0].evidence;
  return evidence?.length === 1 && evidence[0].spans?.length === 1 &&
    evidence[0].spans[0].start === sign.tokens[0].sourceStart &&
    evidence[0].spans[0].end === sign.tokens[sign.tokens.length - 1].sourceEnd;
}

/** Require adjacency to the exact Method, optionally through one
 * independently sourced administration instruction. */
function separateTimeOwner(context: HpsgClauseContext, time: HpsgSign,
  earlier: ReadonlyMap<number, ProcedureSuccessor>, instruction?: HpsgSign): ProcedureSuccessor | undefined {
  const boundary = instruction?.span.end === time.span.start ? instruction.span.start : time.span.start;
  if (!boundary) return;
  for (const phase of earlier.values()) {
    if (phase.marker.synsem.cont.instructionRelationMarkers![0].implicit &&
        phase.method.synsem.valence.instructionActions![0].span.end ===
          context.tokens[boundary - 1].sourceEnd) return phase;
  }
}

/** A lexical Method may have selected its own argument through
 * an Event. The selected occurrence must be the direct refinement
 * of that Method, with the same arguments plus the owned Object. */
function successorOccurrence(method: HpsgSign, source: HpsgSynsem, local?: HpsgSign): boolean {
  const prior = method.synsem.valence.instructionActions![0], actions = source.valence.instructionActions;
  if (actions?.length !== 1) return false;
  const action = actions[0];
  if (action === prior) return true;
  const events = source.cont.eventSelections, event = events?.[0], arg = event?.arguments?.[0];
  if (selectedActionPredecessor(action) !== prior || !source.head.method ||
      !selectedActionOwnsMethod(action, source.head.method) ||
      action.polarity || action.modality || action.force !== prior.force ||
      events?.length !== 1 || !event || event.owner !== action || event.representation !== "instruction" ||
      event.arguments?.length !== 1 || !arg?.span || arg.quantity ||
      arg.span.end !== action.span.end || action.span.start !== prior.span.start ||
      source.valence.site && source.valence.site.actionOwner !== action) return false;
  if (event.coordination) {
    // The coordinated daughter can add one Object or refine the
    // existing argument at its own position. The complete amount,
    // Site and every other selected argument must stay reentrant.
    for (let i = 1; i < event.daughters.length; i++)
      if (event.daughters[i - 1].end >= event.daughters[i].start ||
          event.daughters[i - 1].relation !== event.daughters[i].relation) return false;
    if (event.daughters.length < 2 || event.source.end !== arg.span.end ||
        arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Substance &&
        arg.role !== AdviceArgumentRole.Material) return false;
    if (action.args.length === prior.args.length) {
      if (event.source.end !== prior.span.end) return false;
      let refined = false;
      for (let i = 0; i < prior.args.length; i++) {
        const a = prior.args[i], b = action.args[i];
        if (b !== arg) {
          if (a !== b) return false;
        } else {
          if (refined || a.role !== b.role || a.quantity || a.text !== b.text ||
              !equalStructuredValues(a.span, b.span)) return false;
          refined = true;
        }
      }
      return refined;
    }
  } else if (event.daughters.length !== 1 || arg.role !== AdviceArgumentRole.Object) return false;
  if (action.args.length !== prior.args.length + 1 || action.args[prior.args.length] !== arg) return false;
  // The same source can license a stand-alone instruction and
  // an Object complement. Share only within the selected reading.
  if (prior.span.end !== action.span.end && (!local?.synsem.valence.instructions ||
      local.span.start !== event.start || local.span.end !== event.end ||
      event.source.start !== local.tokens[0].sourceStart || event.source.end !== action.span.end ||
      prior.span.end >= event.source.start || action.span.end !== local.tokens[local.tokens.length - 1].sourceEnd))
    return false;
  for (let i = 0; i < prior.args.length; i++) if (prior.args[i] !== action.args[i]) return false;
  return true;
}

/** The selected owner extends past this Site. Do not combine its
 * unfinished valence with the preceding procedure when the chart
 * has the exact Object, with this marker and this Site already bound. */
function selectedObjectExtension(right: HpsgSign, method: HpsgSign, starts: LexicalBoundaries): boolean {
  const value = right.synsem.cont.utterance!, member = value.members[0];
  const { head, valence, cont } = member.synsem;
  const action = method.synsem.valence.instructionActions![0];
  if (member.sourceRange.end >= action.span.end || valence.instructionActions?.[0] !== action ||
      head.schedule || head.dose || !head.method || valence.site?.actionOwner !== action ||
      valence.prn || cont.eventSelections || !independentRecipients(right) || right.warnings?.length ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return false;
  for (const { sign } of starts[right.span.start] ?? []) {
    if (!sign || sign.type !== right.type || sign.span.end <= right.span.end || sign.warnings?.length ||
        sign.tokens[sign.tokens.length - 1].sourceEnd !== action.span.end ||
        sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
    const full = sign.synsem.cont.utterance;
    if (!full || full.members.length !== 1 || !independentRecipients(sign) ||
        !equalStructuredValues(value.pending, full.pending)) continue;
    const target = full.members[0].synsem, event = target.cont.eventSelections?.[0];
    if (!event || event.start !== right.span.end || event.end !== sign.span.end ||
        !successorOccurrence(method, target) || target.valence.prn ||
        !equalStructuredValues(target.head, head) ||
        !equalStructuredValues(target.valence.site, { ...valence.site, actionOwner: event.owner })) continue;
    for (const { sign: argument } of starts[right.span.end] ?? []) {
      if (!argument || argument.span.end !== sign.span.end || argument.warnings?.length ||
          sign.score !== right.score + argument.score + 1 ||
          sign.evidence.length !== right.evidence.length + argument.evidence.length + 1) continue;
      const source = argument.synsem.cont.eventSelections;
      if (source?.length === 1 && source[0].daughters === event.daughters &&
          equalStructuredValues(source[0].arguments, event.arguments)) return true;
    }
  }
  return false;
}

/** An implicit phase with its own Method and cadence cannot supply
 * a missing argument to the measured preparation in the first phase.
 * Require the actual first constituent and the marked independent
 * successor at this cut. Retain every explicit link and shared scope. */
function separateProcedurePhases(right: HpsgSign, starts: LexicalBoundaries,
  earlier: ReadonlyMap<number, ProcedureSuccessor>): boolean {
  const value = right.synsem.cont.utterance!;
  if (value.kind !== "independent" || value.members.length !== 2 ||
      !independentRecipients(right, true) || right.warnings?.length ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return false;
  const first = value.members[0], last = value.members[1], link = value.links[0];
  if (first.phase || first.choice || first.daughters || first.daughterLinks || first.administrationGroup ||
      first.authored === false || first.allowance || first.synsem.head.dose || last.phase !== 1 ||
      !last.synsem.head.method || !first.synsem.head.method ||
      last.synsem.head.schedule && !last.synsem.valence.temporal?.independentCadence &&
      !last.synsem.head.schedule.timeOfDay?.length) return false;
  const adjunct = value.adjuncts?.[0];
  if (value.adjuncts && (value.adjuncts.length !== 1 || !adjunct || adjunct.from !== 1 || adjunct.to !== 1 ||
      adjunct.alternativeGroup !== undefined || !adjunct.synsem.head.schedule)) return false;
  const from = first.synsem.valence.instructionActions, to = last.synsem.valence.instructionActions;
  if (!from?.length || to?.length !== 1 || !selectedActionOwnsMethod(from[from.length - 1], first.synsem.head.method) ||
      !selectedActionOwnsMethod(to[0], last.synsem.head.method) ||
      last.synsem.head.dose && (last.synsem.head.dose.actionBinding?.frame !== to[0] ||
        last.synsem.head.dose.actionBinding.preparation) ||
      to[0].polarity || to[0].modality || first.synsem.valence.opaqueInstruction ||
      last.synsem.valence.opaqueInstruction) return false;
  // An untimed Method is shareable only up to its own last
  // argument. A loose Site or a separate modifier can change scope.
  if (!last.synsem.head.schedule && (adjunct || last.sourceRange.end !== to[0].span.end ||
      last.synsem.valence.prn || last.synsem.valence.instructionReferences?.length ||
      last.synsem.valence.site && last.synsem.valence.site.actionOwner !== to[0])) return false;
  for (const { time, method, marker, manner, modifiers } of earlier.values()) {
    const start = method.span.start, ending = manner ?? time;
    if (!successorOccurrence(method, last.synsem, modifiers?.[0]) ||
        !equalStructuredValues(marker.synsem.cont.instructionRelationMarkers![0].sourceRange, link.sourceRange)) continue;
    if (first.synsem.head.schedule !== time.synsem.head.schedule ||
        manner && !equalStructuredValues(first.synsem.valence.prn, manner.synsem.valence.prn) ||
        first.sourceRange.end !== ending.tokens[ending.tokens.length - 1].sourceEnd ||
        last.sourceRange.start !== to[0].span.start ||
        link.sourceRange.start < first.sourceRange.end || link.sourceRange.end > last.sourceRange.start) continue;
    // The left witness must cover any selected Manner as well as
    // the recurrence, right up to the independent marker.
    let prefix: HpsgSign | undefined;
    witness: for (const { sign } of starts[right.span.start] ?? []) {
      if (!sign || sign.span.end !== marker.span.start || sign.warnings?.length ||
          sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
      const prior = sign.synsem.cont.utterance;
      if (value.pending ? !prior || prior.members.length !== 1 || prior.adjuncts ||
          prior.links.length || prior.mealPattern || prior.pending !== value.pending :
          prior || sign.tokens[0].sourceStart !== first.sourceRange.start) continue;
      const source = prior ? prior.members[0].synsem : sign.synsem;
      const actions = source.valence.instructionActions;
      if (source.head.schedule !== first.synsem.head.schedule || actions?.length !== from.length) continue;
      for (let i = 0; i < from.length; i++) if (actions[i] !== from[i]) continue witness;
      if (prior ? !equalStructuredValues(prior.members[0], first) :
          !equalStructuredValues(source, first.synsem)) continue;
      prefix = sign;
      break;
    }
    if (!prefix) continue;
    for (const { sign } of starts[marker.span.start] ?? []) {
      if (!sign || sign.span.end !== right.span.end || sign.warnings?.length ||
          sign.score + prefix.score + 1 !== right.score ||
          sign.evidence.length + prefix.evidence.length + 1 !== right.evidence.length) continue;
      const tail = sign.synsem.cont.utterance;
      if (tail?.members.length !== 1 || tail.links.length || tail.mealPattern || tail.members[0].phase ||
          tail.pending?.kind !== link.kind || !tail.pending.implicit || tail.pending.condition ||
          sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
          sign.tokens[start - marker.span.start]?.sourceStart !== last.sourceRange.start ||
          !equalStructuredValues(tail.pending.sourceRange, link.sourceRange) ||
          tail.members[0].synsem.valence.instructionActions?.[0] !== to[0] ||
          !equalStructuredValues(tail.members[0], { ...last, phase: 0 })) continue;
      // A local trailing Time can still be waiting for its delimiter.
      // Retain the same scope, boundary and authored daughter on the tail.
      if (adjunct ? tail.adjuncts?.length === 1 &&
          equalStructuredValues(tail.adjuncts[0], { ...adjunct, from: 0, to: 0 }) : !tail.adjuncts) return true;
    }
  }
  return false;
}

/** A pending independent member may already have selected its
 * next local modifier. Require that exact licensed extension in
 * the chart before sharing it with an earlier timed procedure. */
function extendedProcedureTail(right: HpsgSign, next: HpsgSign, starts: LexicalBoundaries): boolean {
  const value = right.synsem.cont.utterance!;
  if (!independentRecipients(right, true) || value.members.length !== 1 || right.warnings?.length ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return false;
  const member = value.members[0], current = member.synsem;
  const { head, valence } = current;
  const time = next.synsem.head.schedule, prn = next.synsem.valence.prn;
  const instructions = next.synsem.valence.instructions;
  if (instructions && (valence.instructions || head.schedule || valence.prn)) return false;
  if (!head.method || !selectedActionOwnsMethod(valence.instructionActions![0], head.method) ||
      prn && valence.prn || time?.frequency && head.schedule || time?.duration && head.schedule?.duration)
    return false;
  const adjunct = value.adjuncts?.[0];
  if (value.adjuncts && (value.adjuncts.length !== 1 || !adjunct || adjunct.from || adjunct.to ||
      adjunct.alternativeGroup !== undefined || !adjunct.boundaryPending ||
      !adjunct.synsem.head.schedule)) return false;
  const end = next.tokens[next.tokens.length - 1].sourceEnd;
  for (const { sign } of starts[right.span.start] ?? []) {
    if (!sign || sign.type !== right.type || sign.span.end !== next.span.end || sign.warnings?.length ||
        sign.score !== right.score + next.score + 1 ||
        sign.evidence.length !== right.evidence.length + next.evidence.length + 1 ||
        sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
    const full = sign.synsem.cont.utterance;
    if (!full || full.members.length !== 1 || full.adjuncts?.length !== value.adjuncts?.length) continue;
    const result = full.members[0].synsem, schedule = result.head.schedule;
    if (result.head.method !== head.method || result.head.dose !== head.dose ||
        result.valence.instructionActions?.[0] !== valence.instructionActions![0]) continue;
    if (time?.frequency && schedule !== time || prn && schedule !== head.schedule) continue;
    if (time?.duration && (!head.schedule || !schedule ||
        !equalStructuredValues(schedule, { ...head.schedule, attachmentClass: "administration",
          duration: time.duration, durationUnit: time.durationUnit,
          sourceRanges: [...(head.schedule.sourceRanges ?? []), ...(time.sourceRanges ?? [])] }))) continue;
    const temporal = time ? { ...valence.temporal, ...next.synsem.valence.temporal } : valence.temporal;
    if (!equalStructuredValues(result, { ...current, head: { ...head, schedule },
        valence: { ...valence, temporal, prn: prn ?? valence.prn, instructions: instructions ?? valence.instructions } })) continue;
    if (adjunct && !equalStructuredValues(full.adjuncts, value.adjuncts)) {
      const prior = adjunct.synsem;
      if (adjunct.sourceRange.end !== member.sourceRange.end ||
          !equalStructuredValues(prior.head.schedule, head.schedule) ||
          !equalStructuredValues(prior.valence.prn, valence.prn) ||
          !equalStructuredValues(full.adjuncts![0], { ...adjunct, sourceRange: { ...adjunct.sourceRange, end },
            synsem: { ...prior, head: { ...prior.head, schedule }, valence: { ...prior.valence,
              temporal, prn: result.valence.prn }, nonlocal: prior.nonlocal ?? {} } })) continue;
    }
    if (equalStructuredValues(full, { ...value, adjuncts: full.adjuncts, members: [{ ...member, synsem: result,
        sourceRange: { ...member.sourceRange, end } }] })) return true;
  }
  return false;
}

/** A later Action can own a coordinated argument. Wait for its
 * actual closed projection. Keep a cursor in the existing live row,
 * so no earlier rejected entries are rescanned and retiring a witness
 * immediately reopens the dependency until another is admitted. */
function coordinatedArgument(method: HpsgSign, markers: HpsgSign[], starts: LexicalBoundaries, local?: HpsgSign) {
  const row = starts[method.span.start]!;
  const prior = method.synsem.valence.instructionActions![0];
  const end = local ? local.tokens[local.tokens.length - 1].sourceEnd : prior.span.end;
  const join = markers[0].synsem.cont.coordinationMarker!;
  let index = 0;
  return () => {
    for (; index < row.length; index++) {
      const sign = row[index].sign;
      if (!sign || sign.warnings?.length || sign.tokens[sign.tokens.length - 1].sourceEnd !== end ||
          sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
      const event = sign.synsem.cont.eventSelections?.[0], arg = event?.arguments?.[0];
      if (!event || event.coordination !== join.coordination || event.end !== sign.span.end ||
          !arg?.span || arg.span.start >= join.sourceRange!.start ||
          event.daughters.length !== markers.length + 1 ||
          !successorOccurrence(method, sign.synsem, local) || event.owner === prior ||
          !selectedDirectiveClosure(sign).closed) continue;
      let matched = true;
      for (let i = 0; i < markers.length; i++) {
        if (event.daughters[i].end !== markers[i].span.start ||
            event.daughters[i + 1].start !== markers[i].span.end) {
          matched = false;
          break;
        }
      }
      if (matched) return true;
    }
    return false;
  };
}

/** Two procedural Actions can discharge their own conjunction
 * inside a sequence. Require an actual closed pair with both lexical
 * origins, all local arguments and the same intervening source.
 * Other attachments of the connector remain available in the chart. */
function localProcedurePair(context: HpsgClauseContext, starts: LexicalBoundaries, marker: HpsgSign,
  boundary: HpsgSign) {
  // An early complement can already have refined the lexical
  // Method. Every such projection must refer to the same Action.
  let administration = false;
  function origin(link: HpsgSign) {
    let source: AdviceFrame | undefined;
    for (const { sign } of starts[link.span.end] ?? []) {
      if (!sign?.synsem.head.method) continue;
      const method = sign.synsem.head.method, actions = sign.synsem.valence.instructionActions;
      // A second Method can govern its own treatment Site. Its
      // unmarked preparation must stay available as an independent
      // argument even when the two Actions form a conjunction.
      if (!method.procedureHead) {
        if (link !== marker || method.headClass !== "administration" || method.doseReference) return;
        administration = true;
      }
      if (sign.warnings?.length || actions?.length !== 1 ||
          !selectedActionOwnsMethod(actions[0], method) || actions[0].modality || actions[0].polarity ||
          actions[0].force !== AdviceForce.Sequence || actions[0].span.start !== sign.tokens[0].sourceStart) return;
      const frame = selectedActionOrigin(actions[0]);
      if (source && source !== frame) return;
      source = frame;
    }
    return source;
  }
  const first = origin(boundary), last = origin(marker);
  if (!first || !last || first.span.end > marker.tokens[0].sourceStart) return;
  // Read the lexical boundary before the agenda adds projections
  // to the same row. It must close the whole second argument.
  let end = marker.span.end;
  while (end < context.limit && context.tokens[end].sourceEnd <= last.span.end) end++;
  if (end === marker.span.end || context.tokens[end - 1].sourceEnd !== last.span.end) return;
  let target = false;
  for (const arg of last.args) {
    if (arg.role === AdviceArgumentRole.Site && arg.span &&
        arg.span.start > last.span.start && arg.span.end === last.span.end) target = true;
  }
  if (administration && !target) return;
  const activity = end < context.limit ? codedActivity(end, starts) : undefined;
  if (activity) end = activity.phrase.span.end;
  else if (end < context.limit && !soleSequenceLink(starts[end])) return;
  const internal: HpsgSign[] = [];
  const row = starts[boundary.span.end]!, join = marker.synsem.cont.coordinationMarker!;
  let index = 0;
  const current = () => {
    candidate: for (; index < row.length; index++) {
      const sign = row[index].sign;
      if (!sign || sign.span.end !== end || sign.warnings?.length ||
          sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
      const { valence, head, cont } = sign.synsem, links = valence.instructionCoordinations;
      if (links?.length !== 1 || valence.instructionActions?.length !== 2 ||
          cont.utterance || cont.instructionRelations || cont.instructionRelationMarkers ||
          head.dose || valence.prn || valence.instructionCondition || valence.instructionReferences ||
          !selectedDirectiveClosure(sign).closed) continue;
      const edge = links[0], a = edge.left, b = edge.right;
      // The second Activity may be an argument of the instruction
      // or an adjunct of its own administration. In the latter case
      // the Action closes at its object, and the independently bound
      // schedule must account for the complete remaining source.
      const timed = activity && b === last && b.span.end < context.tokens[end - 1].sourceEnd;
      if (edge.implicit || edge.coordination !== join.coordination ||
          !equalStructuredValues(edge.sourceRange, join.sourceRange) ||
          a !== valence.instructionActions[0] || b !== valence.instructionActions[1] ||
          selectedActionOrigin(a) !== first || selectedActionOrigin(b) !== last ||
          a.span.start !== sign.tokens[0].sourceStart ||
          a.span.end !== context.tokens[marker.span.start - 1].sourceEnd ||
          b.span.start !== last.span.start || !timed && b.span.end !== context.tokens[end - 1].sourceEnd ||
          valence.site && valence.site.actionOwner !== a && valence.site.actionOwner !== b) continue;
      // A coordinated Site must discharge every internal marker at
      // its own target boundary. An independent Activity retains its
      // own exact Event and argument inside the second Action.
      if (internal.length && (valence.site?.actionOwner !== b || !ownsTargets(context, internal, valence.site))) continue;
      if (administration && (valence.site?.actionOwner !== b || valence.site.attachmentClass !== "administration" ||
          !head.method || !selectedActionOwnsMethod(b, head.method))) continue;
      let bound = !activity;
      for (const event of cont.eventSelections ?? []) {
        if (timed && event.owner === b && event.source === activity.event.source) {
          const owner = event.administration?.head, schedule = head.schedule;
          if (bound || event.representation !== "schedule" || event.inheritedAdministration ||
              !event.timing || event.timing !== activity.event.timing ||
              owner?.start !== b.span.start || owner.end !== b.span.end ||
              !head.method || !selectedActionOwnsMethod(b, head.method) ||
              valence.site?.actionOwner !== b || event.end !== end ||
              event.timing.arguments?.length !== 1 ||
              event.timing.arguments[0].role !== AdviceArgumentRole.Activity ||
              schedule?.sourceRanges?.length !== 1 || schedule.sourceRanges[0] !== event.source ||
              !equalStructuredValues(schedule, { ...event.timing.schedule, attachmentClass: "administration" }))
            continue candidate;
          bound = true;
          continue;
        }
        if (!event.owner || event.owner !== a && event.owner !== b || !event.arguments?.length) continue candidate;
        if (activity && event.owner === b && event.source === activity.event.source) bound = true;
        for (const arg of event.arguments) if (event.owner.args.indexOf(arg) < 0) continue candidate;
      }
      if (bound) return true;
    }
    return false;
  };
  // A locally coordinated Site may be exposed in shorter fragments
  // before its own Method. Let the nominal and its head combine, but
  // only advance an external predecessor through the complete target.
  const partial = (left: HpsgSign, right: HpsgSign) => {
    if (left.span.start >= marker.span.end || right.span.start < marker.span.end ||
        right.span.end > internal[0].span.end || right.warnings?.length || left.warnings?.length) return false;
    const site = right.synsem.valence.site;
    if (!site?.range || site.coordination || site.actionOwner || site.administrationOwner ||
        site.range.end !== context.tokens[internal[0].span.start - 1].sourceEnd ||
        right.synsem.valence.instructionActions || right.synsem.head.dose || right.synsem.head.method) return false;
    if (right.span.end !== internal[0].span.start &&
        right.synsem.cont.coordinationMarker !== internal[0].synsem.cont.coordinationMarker) return false;
    for (const { sign } of starts[right.span.start] ?? []) {
      const group = sign?.synsem.valence.site?.coordination;
      if (!sign || !group || sign.warnings?.length ||
          sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
          sign.synsem.valence.instructionActions || sign.synsem.head.dose || sign.synsem.head.method ||
          !equalStructuredValues(group.targets[0], site)) continue;
      if (!ownsTargets(context, internal, sign.synsem.valence.site)) continue;
      for (const arg of last.args) if (arg.role === AdviceArgumentRole.Site &&
          arg.span?.start === sign.tokens[0].sourceStart &&
          arg.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd) return true;
    }
    return false;
  };
  // The first Action can close the incoming sequence before its
  // coordinated sibling closes. An overt marker may itself include
  // the preceding separator. Require the actual licensed source in
  // either case, and retain an independent cut at an unmarked head.
  const mark = boundary.synsem.cont.instructionRelationMarkers![0];
  const prior = soleSequenceLink(starts[boundary.span.start - 1]);
  const full = prior?.span.end === boundary.span.end ? prior.synsem.cont.instructionRelationMarkers![0] : undefined;
  const whole = full && full.kind === mark.kind && full.implicit === mark.implicit &&
    full.sourceRange.end === mark.sourceRange.end ? full : undefined;
  const entered = (sign: HpsgSign) => {
    if (sign.span.start > boundary.span.start || sign.span.end <= boundary.span.end ||
        sign.warnings?.length || sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return false;
    const member = sign.synsem.cont.utterance?.members[0]?.synsem ?? sign.synsem;
    const actions = member.valence.instructionActions;
    if (!actions || member.valence.instructionCondition || member.valence.instructionReferences ||
        member.valence.prn || member.nonlocal?.scopeRequirements?.length) return false;
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      if (selectedActionOrigin(action) !== first) continue;
      const relation = i ? member.cont.instructionRelations?.[i - 1] : undefined;
      if (i && (!relation || relation.from.action !== actions[i - 1] || relation.to.action !== action)) return false;
      const link = relation ?? member.cont.instructionRelationMarkers?.[0];
      if (!link || link.kind !== mark.kind || link.implicit !== mark.implicit ||
          link.sourceRange.end !== mark.sourceRange.end ||
          link.sourceRange.start !== mark.sourceRange.start && link.sourceRange.start !== whole?.sourceRange.start ||
          action.span.start !== first.span.start || action.span.end > sign.tokens[sign.tokens.length - 1].sourceEnd)
        return false;
      // Only the incoming dependency is shared. Later Events still
      // attach through their own ordinary paths from this same sign.
      let complete = false;
      for (const event of member.cont.eventSelections ?? []) {
        if (event.source.start >= first.span.end) continue;
        if (!event.owner || actions.indexOf(event.owner) < 0 || !event.arguments?.length) return false;
        for (const arg of event.arguments) if (event.owner.args.indexOf(arg) < 0) return false;
        if (event.owner === action && event.source.end === first.span.end) complete = true;
      }
      return complete;
    }
    return false;
  };
  return { current, partial, entered, start: boundary.span.end, end, internal,
    localTarget: target && !administration,
    administration, alternative: join.coordination === "disjunction" };
}

/** A connector beyond the selected argument can join two distinct
 * administrations. Require the closed utterance and its actual lexical
 * heads on both sides. No shared cadence or inherited Amount is proof. */
function separateActions(context: HpsgClauseContext, starts: LexicalBoundaries, marker: HpsgSign,
  earlier: ReadonlyMap<number, ProcedureSuccessor>, local?: HpsgSign) {
  const following = followingMethod(marker, starts);
  if (!following) return;
  let before: HpsgSign | undefined;
  for (const phase of earlier.values()) {
    if (!phase.marker.synsem.cont.instructionRelationMarkers![0].implicit ||
        phase.method.synsem.valence.instructionActions![0].span.end >= marker.tokens[0].sourceStart) continue;
    if (before && before !== phase.method) return;
    before = phase.method;
  }
  if (!before) return;
  const methods = [before, following], row = starts[before.span.start]!;
  const join = marker.synsem.cont.coordinationMarker!, range = join.sourceRange!;
  const kind = join.coordination === "disjunction" ? "alternative" : "coordination";
  let index = 0;
  const current = () => {
    candidate: for (; index < row.length; index++) {
      const sign = row[index].sign, value = sign?.synsem.cont.utterance;
      if (!sign || !value || value.kind !== kind || value.members.length !== 2 || value.links.length !== 1 ||
          value.pending || value.adjuncts || value.mealPattern || sign.warnings?.length ||
          sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
      const link = value.links[0];
      if (link.kind !== kind || link.from || link.to !== 1 || link.implicit || link.condition || link.phaseBoundary ||
          link.cadenceDonor !== undefined || link.recipientDomain || link.prnAmountEllipsis ||
          !equalStructuredValues(link.sourceRange, range)) continue;
      if (sign.span.end !== context.limit) {
        const end = soleSequenceLink(starts[sign.span.end]);
        if (end?.span.end !== context.limit || !end.synsem.cont.instructionRelationMarkers![0].implicit) continue;
      }
      for (let i = 0; i < methods.length; i++) {
        const m = value.members[i], source = m.synsem, { head, valence } = source;
        const method = methods[i], action = valence.instructionActions?.[0];
        const anchors = valence.temporal?.eventAnchors;
        const ownAnchor = anchors?.length === 1 && anchors[0].administration?.head.start === m.sourceRange.start &&
          anchors[0].sourceRange.start >= m.sourceRange.start && anchors[0].sourceRange.end <= m.sourceRange.end &&
          head.schedule?.when?.length === 1 && head.schedule.when[0] === anchors[0].event;
        if (!action || m.phase || m.authored === false || m.allowance || m.daughters || m.daughterLinks ||
            m.administrationGroup || m.sourceRange.start !== method.tokens[0].sourceStart ||
            m.sourceRange.end !== context.tokens[(i ? sign.span.end : marker.span.start) - 1].sourceEnd ||
            !head.method || !selectedActionOwnsMethod(action, head.method) ||
            !successorOccurrence(method, source, i ? undefined : local) ||
            !head.schedule || !valence.temporal?.independentCadence && !ownAnchor ||
            valence.prn || valence.opaqueInstruction || !head.dose && !valence.site ||
            head.dose && (head.dose.actionBinding?.frame !== action || head.dose.actionBinding.preparation) ||
            valence.site && valence.site.actionOwner !== action) continue candidate;
      }
      return value;
    }
  };
  return { current, marker, methods, local };
}

/** A marked Method can also be offered as an adjunct to the edge
 * member. One administration cannot satisfy two separately timed
 * Site arguments. Keep the join between the two members and every
 * unresolved or shared reading of the same source. */
function separatelyTimedSites(left: HpsgSign, right: HpsgSign,
  pair: NonNullable<ReturnType<typeof separateActions>>): boolean {
  const members = left.synsem.cont.utterance!.members, edge = members[members.length - 1];
  const { marker, methods, local } = pair;
  const target = edge.synsem, next = right.synsem;
  const prior = target.valence.instructionActions?.[0], action = next.valence.instructionActions?.[0];
  const a = target.valence.site, b = next.valence.site;
  if (left.warnings?.length || right.warnings?.length || !a?.range || !b?.range ||
      !prior || !action || a.actionOwner !== prior || b.actionOwner !== action ||
      target.head.dose || next.head.dose || !target.head.method || !next.head.method ||
      !target.valence.temporal?.independentCadence || !target.head.schedule ||
      edge.choice || edge.daughters || edge.daughterLinks || edge.allowance || edge.administrationGroup ||
      edge.sourceRange.start !== methods[0].tokens[0].sourceStart ||
      edge.sourceRange.end !== left.tokens[left.tokens.length - 1].sourceEnd ||
      right.span.start !== marker.span.start ||
      !equalStructuredValues(next.cont.coordinationMarker, marker.synsem.cont.coordinationMarker) ||
      !selectedActionOwnsMethod(prior, target.head.method) || !selectedActionOwnsMethod(action, next.head.method) ||
      !successorOccurrence(methods[0], target, local) || !successorOccurrence(methods[1], next)) return false;
  const full = pair.current();
  if (!full) return false;
  const first = full.members[0].synsem, second = full.members[1].synsem;
  return !!second.valence.temporal?.independentCadence &&
    equalStructuredValues(first.valence.site?.range, a.range) &&
    equalStructuredValues(second.valence.site?.range, b.range) &&
    equalStructuredValues(first.head.schedule, target.head.schedule) &&
    !equalStructuredValues(first.head.schedule, second.head.schedule);
}

/** A locally counted recurrence closes the last selected action.
 * A projection ending before that count, inside it, or before the
 * final implicit boundary can still extend on the right. Share it
 * on the left only through the complete independently timed member. */
function localTerminalAction(left: HpsgSign, right: HpsgSign, cadence: HpsgSign,
  pair: NonNullable<ReturnType<typeof separateActions>>) {
  const group = right.synsem.cont.utterance!, last = group.members[group.members.length - 1];
  if (!last || last.daughters || last.daughterLinks || last.allowance || last.administrationGroup ||
      right.warnings?.length || right.span.end < cadence.span.start || right.span.end > cadence.span.end ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start ||
      last.sourceRange.start !== pair.methods[1].tokens[0].sourceStart ||
      last.sourceRange.end !== right.tokens[right.tokens.length - 1].sourceEnd) return false;
  const link = group.links.length ? group.links[group.links.length - 1] : group.pending;
  const marker = pair.marker.synsem.cont.coordinationMarker!;
  if (!link || link.implicit || link.condition || !equalStructuredValues(link.sourceRange, marker.sourceRange))
    return false;
  const tail = last.synsem, own = tail.valence.instructionActions?.[0];
  if (!own || !tail.head.method || !selectedActionOwnsMethod(own, tail.head.method) ||
      !successorOccurrence(pair.methods[1], tail) || tail.valence.prn || tail.valence.opaqueInstruction) return false;
  const full = pair.current();
  if (!full || full.links[0].kind !== link.kind) return false;
  // The marker can still be pending on this daughter. In that
  // case the other actual operand supplies its first member.
  const previous = group.links.length ? group.members[group.members.length - 2] : undefined;
  const prefix = left.synsem.cont.utterance?.members;
  const prior = previous?.synsem ?? (prefix ? prefix[prefix.length - 1].synsem : left.synsem);
  const first = full.members[0].synsem, final = full.members[1].synsem;
  if (!prior.valence.temporal?.independentCadence || !successorOccurrence(pair.methods[0], prior, pair.local) ||
      !equalStructuredValues(prior.head.schedule, first.head.schedule) ||
      prior.head.dose !== first.head.dose || !equalStructuredValues(prior.valence.site?.range, first.valence.site?.range) ||
      !first.valence.temporal?.independentCadence ||
      !equalStructuredValues(final.head.schedule, cadence.synsem.head.schedule) ||
      !equalStructuredValues(final.valence.temporal?.recurrenceRanges, cadence.synsem.valence.temporal?.recurrenceRanges) ||
      final.valence.instructionActions?.[0] !== own || final.head.dose !== tail.head.dose ||
      !equalStructuredValues(final.valence.site?.range, tail.valence.site?.range)) return false;
  if (right.span.end === cadence.span.start) return !tail.head.schedule;
  if (!tail.head.schedule || !tail.valence.temporal?.independentCadence) return false;
  if (right.span.end === cadence.span.end) return equalStructuredValues(tail.head.schedule, final.head.schedule);
  const ranges = tail.valence.temporal.recurrenceRanges;
  return ranges?.length === 1 && ranges[0].start === cadence.tokens[0].sourceStart &&
    ranges[0].end === last.sourceRange.end && tail.head.schedule.frequency === final.head.schedule?.frequency;
}

/** A head with several locally bound arguments can be built through
 * its nominal or through the complete head. Do not grow detached
 * suffixes of the same argument tuple beyond its selected boundary
 * once that tuple has an actual left context. All local projections
 * still compete, including the pending discourse scope. */
function outsideBindings(context: HpsgClauseContext, starts: LexicalBoundaries, ordinary = false) {
  const bound = context.clinicalCache.preparationDestinations;
  const roots = starts[0];
  if (!roots || !canPlanNativeUnification(context.deps)) return;
  if (!bound) return mannerBindings(context, starts);
  if (bound.size !== 1) return;
  const [target, binding] = bound.entries().next().value!;
  const end = target.span.end;
  if (!soleSequenceLink(starts[end])) return;
  let cadence: HpsgSign | undefined;
  let earlier: Map<number, ProcedureSuccessor> | undefined;
  let countParts: Set<HpsgSign> | undefined;
  let localManner: HpsgSign | undefined, localDuration: HpsgSign | undefined;
  let afterModifier: HpsgSign | undefined, instruction: HpsgSign | undefined;
  let coordinated: { method: HpsgSign; local?: HpsgSign; markers: HpsgSign[] } | undefined;
  let distinct: ReturnType<typeof separateActions>;
  let preceding: HpsgSign | undefined, paired: ReturnType<typeof localProcedurePair>;
  let otherAmount = false;
  let incoming: HpsgSign | undefined;
  const selected: AdviceFrame[] = [];
  let extent = 0, head = -1;
  for (let i = 0; i < context.limit; i++) {
    const rows = starts[i];
    if (!rows) continue;
    if (i >= end) {
      const sequence = soleSequenceLink(rows);
      if (sequence) preceding = sequence;
    }
    const marker = i < end && soleSequenceLink(rows);
    if (marker) {
      if (!marker.synsem.cont.instructionRelationMarkers![0].implicit || i < extent) return;
      incoming = marker;
      continue;
    }
    let owner: AdviceFrame | undefined, complete = false;
    for (const { sign } of rows) {
      if (!sign || sign === target || leftDependentProcedure(context, sign)) continue;
      const { head: features, valence, cont, nonlocal } = sign.synsem;
      // Another Amount inside the transfer competes for its source.
      // One beyond it only reopens the unmarked administration. A
      // guard, reference or coordination can change either scope.
      if (features.dose && features.dose.actionBinding?.frame !== binding.frame) {
        if (i < end) return;
        // An amount already selected by a later independent Method
        // cannot be the argument of the original transfer.
        const dose = features.dose.actionBinding;
        let owned = false;
        if (earlier && dose && !dose.preparation && !dose.administration &&
            dose.frame.args.indexOf(dose.argument) >= 0 && dose.argument.span &&
            dose.argument.span.start === sign.tokens[0].sourceStart &&
            dose.argument.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd) {
          if (afterModifier?.span.end === i && afterModifier.synsem.valence.instructionActions![0] === dose.frame)
            owned = true;
          for (const { marker, method } of earlier.values()) {
            if (method.span.end === i && method.synsem.valence.instructionActions![0] === dose.frame &&
                marker.synsem.cont.instructionRelationMarkers![0].implicit) owned = true;
          }
        }
        if (!owned && !(localDuration && durationQuantity(sign, starts, localDuration))) otherAmount = true;
      }
      if (valence.prn && sign !== localManner) {
        // A shorter projection of the very same reason supplies no
        // additional external argument. Keep distinct requests open.
        if (!localManner || sign.span.start <= localManner.span.start || sign.span.end !== localManner.span.end ||
            !valence.prn.lookupRequest || !closedProcedureManner(sign) ||
            !equalStructuredValues(valence.prn.lookupRequest, localManner.synsem.valence.prn!.lookupRequest)) return;
      }
      if (cont.coordinationMarker) {
        const join = cont.coordinationMarker, range = join.sourceRange;
        if (!range || join.implicit || sign.type !== "connector-sign" || sign.warnings?.length ||
            sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
            range.start !== sign.tokens[0].sourceStart || range.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
            !equalStructuredValues(sign.synsem, { head: {}, valence: {}, cont: {
              coordinationMarker: join }, nonlocal: {} })) return;
        if (!reasonConnector(sign, localManner)) {
          if (paired) {
            if (sign.span.end >= paired.end) return;
            paired.internal.push(sign);
            continue;
          }
          if (!earlier && preceding && preceding.span.end < i) {
            paired = localProcedurePair(context, starts, sign, preceding);
            if (!paired) return;
            continue;
          }
          if (!earlier || distinct) return;
          let governor: HpsgSign | undefined, local: HpsgSign | undefined;
          for (const phase of earlier.values()) {
            const frame = phase.method.synsem.valence.instructionActions![0];
            if (!phase.marker.synsem.cont.instructionRelationMarkers![0].implicit ||
                frame.span.start >= range.start) continue;
            if (frame.span.end <= range.end) {
              if (!instruction || !instruction.span.start || instruction.span.start >= i ||
                  instruction.span.end <= sign.span.end ||
                  context.tokens[instruction.span.start - 1].sourceEnd !== frame.span.end) continue;
              local = instruction;
            }
            // Projections of one cadence can share a Method. Two
            // distinct lexical governors leave the attachment open.
            if (governor && governor !== phase.method) return;
            governor = phase.method;
          }
          if (!governor) {
            if (coordinated) return;
            distinct = separateActions(context, starts, sign, earlier, instruction);
            if (!distinct) return;
          } else if (!coordinated) coordinated = { method: governor, local, markers: [sign] };
          else {
            const markers = coordinated.markers;
            if (governor !== coordinated.method || local !== coordinated.local ||
                join.coordination !== markers[0].synsem.cont.coordinationMarker!.coordination ||
                markers[markers.length - 1].span.end >= sign.span.start) return;
            markers.push(sign);
          }
        }
      }
      if (valence.instructionReferences?.length || valence.instructionCondition ||
          valence.instructionConditionAntecedents?.length || cont.condition ||
          cont.clinicalAdjunct || cont.guard || sign.type === "guard-marker-sign" ||
          nonlocal?.scopeRequirements?.length) return;
      // A later treatment locus selects its own application. The
      // preparation keeps its Destination on either side of that choice.
      // Only the prefix ending at the measured transfer is shared.
      if (i >= end) {
        if (earlier && sign.type === "instruction-sign" && localInstruction(sign)) {
          if (instruction && instruction.span.end === sign.span.end) return;
          instruction = sign;
        }
        if (features.schedule?.frequency && sign.type === "schedule-sign") {
          const boundary = starts[sign.span.end];
          const only = boundary?.length === 1 ? boundary[0].sign : undefined;
          let manner = only && closedProcedureManner(only) ? only : undefined;
          const duration = earlier && procedureDuration(manner ? starts[manner.span.end] : boundary);
          // A Duration and a PRN may be in either order. The later
          // source boundary is shared only when both are fully licensed.
          let ending = duration ?? manner;
          if (duration && !manner) {
            const after = starts[duration.span.end];
            const next = after?.length === 1 && after[0].sign;
            if (next && closedProcedureManner(next)) {
              manner = next;
              ending = next;
            }
          }
          const cut = (ending ?? sign).span.end;
          const link = soleSequenceLink(starts[cut]);
          const terminal = cut === context.limit || link?.span.end === context.limit &&
            link.synsem.cont.instructionRelationMarkers![0].implicit;
          // A fully bound PRN can precede an overt successor even
          // without a Duration. An implicit boundary stays independent.
          const overt = manner && earlier && !link?.synsem.cont.instructionRelationMarkers![0].implicit;
          if (terminal || duration || overt) {
            const direct = earlier && separateTimeOwner(context, sign, earlier);
            const local = !direct && instruction?.span.end === sign.span.start ? instruction : undefined;
            const owner = direct ?? (earlier && local && separateTimeOwner(context, sign, earlier, local));
            if (ending && !owner || !completeCadence(sign, starts)) continue;
            if (terminal) {
              if (!cadence || sign.span.start < cadence.span.start) cadence = sign;
            } else {
              // An overt successor owns its own measured argument.
              const phase = procedureSuccessor(ending!, starts);
              if (!phase || phase.marker.synsem.cont.instructionRelationMarkers![0].implicit) continue;
              afterModifier = phase.method;
            }
            if (duration) localDuration = duration;
            if (owner && !owner.modifiers) {
              owner.modifiers = local ? [local, sign] : [sign];
              if (manner) owner.modifiers.push(manner);
              if (duration) owner.modifiers.push(duration);
            }
          } else {
            const phase = procedureSuccessor(sign, starts, manner);
            if (!phase || manner && !phase.marker.synsem.cont.instructionRelationMarkers![0].implicit ||
                !completeCadence(sign, starts)) continue;
            (earlier ??= new Map()).set(sign.span.start, phase);
          }
          if (manner) localManner = manner;
          const count = terminalFrequencyCount(sign, starts);
          if (count) (countParts ??= new Set()).add(count);
        }
        continue;
      }
      if (sign.span.end > extent) extent = sign.span.end;
      if (extent > end || sign.warnings?.length || features.method || valence.site || features.route) return;
      if (features.schedule) {
        const events = cont.eventSelections;
        if (events?.length !== 1 || !events[0].timing || events[0].owner || events[0].daughters.length !== 1) return;
      }
      const actions = valence.instructionActions;
      if (!actions?.length) continue;
      if (actions.length !== 1 || owner && owner !== actions[0]) return;
      owner = actions[0];
      if (!selectedDirectiveClosure(sign).closed) continue;
      if (complete || (owner === binding.frame ? features.dose?.actionBinding !== binding :
          !closedProcedure(context, sign))) return;
      complete = true;
    }
    if (!owner) continue;
    if (!complete || i !== (selected.length ? incoming?.span.end : 0)) return;
    selected.push(owner);
    if (owner === binding.frame) head = i;
  }
  if (head <= 0 || selected[selected.length - 1] !== binding.frame) return;
  if (paired && (earlier || cadence || otherAmount || localManner)) return;

  // The relation endpoints must be the live admitted frames. Mere
  // lexical coverage does not prove common ownership, and an
  // unowned adjunct must remain available to its intended governor.
  let seen = roots.length, supported = false;
  // Index live cell entries only. A replacement can change its projection,
  // so read the sign and check every actual argument at the point of use.
  const delimiter = soleSequenceLink(starts[context.limit - 1]);
  let next = roots.length;
  const prefixes = new Map<number, { sign?: HpsgSign }[]>();
  const livePrefixes = (cut: number) => {
    for (; next < roots.length; next++) {
      const entry = roots[next], boundary = entry.sign?.span.end;
      if (boundary === undefined || boundary < end) continue;
      const bucket = prefixes.get(boundary);
      if (bucket) bucket.push(entry);
      else prefixes.set(boundary, [entry]);
    }
    return prefixes.get(cut);
  };
  const ownsPrefix = (sign: HpsgSign, following = 0): boolean => {
    if (sign.synsem.head.dose?.actionBinding?.frame !== binding.frame) return false;
    const { valence, cont } = sign.synsem;
    const actions = valence.instructionActions, links = cont.instructionRelations;
    if (actions?.length !== selected.length + following || links?.length !== actions.length - 1) return false;
    for (let i = 0; i < actions.length; i++) {
      if (i < selected.length && selectedActionOrigin(actions[i]) !== selected[i]) return false;
      if (i && (links[i - 1].from.action !== actions[i - 1] || links[i - 1].to.action !== actions[i])) return false;
    }
    for (const event of cont.eventSelections ?? []) {
      if (!event.owner || actions.indexOf(event.owner) < 0 || !event.arguments?.length) return false;
    }
    return true;
  };
  // Consult the live owner only at a cut that is otherwise licensed
  // for sharing. An unresolved alternative keeps the original join.
  const complete = coordinated ? coordinatedArgument(coordinated.method, coordinated.markers, starts, coordinated.local) :
    paired?.current ?? distinct?.current;
  const boundary = paired?.start ?? coordinated?.method.span.start ?? distinct?.methods[0].span.start ?? end;
  const interior = complete && boundary > end ? closedProcedureLinks(context, starts, end, boundary).interior : undefined;
  // The same left steps must already occur in an admitted measured
  // prefix. An unmarked step can still start a separate member unless
  // the next closed step selects it through its own implicit link.
  function coveredInterior(left: HpsgSign, right: HpsgSign, interior: Map<AdviceFrame, HpsgSign>) {
    const actions = left.synsem.valence.instructionActions, tail = right.synsem.cont.utterance;
    const first = (tail ? tail.members[0]?.synsem : right.synsem)?.valence.instructionActions?.[0];
    const table = context.clinicalCache.procedureSpans;
    if (!actions?.length || !first || !table?.shareQualifiedEdges) return false;
    const incoming = interior.get(actions[0]);
    if (!incoming) return false;
    const body = procedureRun(table, left);
    if (!body || body.tail || body.measured || body.siteOwner) return false;
    if (body.firstMarker) {
      if (body.firstMarker !== incoming.synsem.cont.instructionRelationMarkers![0]) return false;
    } else {
      const step = interior.get(first);
      if (!step || (body.lastMarker ?? right.synsem.cont.instructionRelationMarkers?.[0]) !==
          step.synsem.cont.instructionRelationMarkers![0]) return false;
    }
    const bucket = livePrefixes(left.span.end);
    if (!bucket) return false;
    prefix: for (const { sign } of bucket) {
      if (!sign || sign.span.end !== left.span.end || sign.synsem.cont.utterance || sign.warnings?.length) continue;
      const all = sign.synsem.valence.instructionActions;
      if (!all || all.length < selected.length + actions.length ||
          !ownsPrefix(sign, all.length - selected.length)) continue;
      const offset = all.length - actions.length;
      for (let i = 0; i < actions.length; i++) {
        const link = interior.get(actions[i]);
        if (!link || all[offset + i] !== actions[i] ||
            sign.synsem.cont.instructionRelations![offset + i - 1].sourceRange !==
            link.synsem.cont.instructionRelationMarkers![0].sourceRange) continue prefix;
      }
      return true;
    }
    return false;
  }
  // A step may have crossed into the first coordinated Action
  // before its measured predecessor was admitted. Its incoming link
  // still has the same unique governor. Check the live prefix and
  // every intervening Action before sharing the continuation.
  function coveredEntry(left: HpsgSign, right: HpsgSign, steps: Map<AdviceFrame, HpsgSign>) {
    const bare = left.type === "connector-sign";
    // A free link can introduce an independent discourse member.
    // Only its ordinary instruction projection owes this predecessor.
    if (bare && !ordinary || !bare && left.span.end <= boundary ||
        left.warnings?.length || right.warnings?.length || left.synsem.head.dose || right.synsem.head.dose ||
        left.synsem.cont.utterance || right.synsem.cont.utterance) return false;
    const body = bare ? right : left;
    const actions = body.synsem.valence.instructionActions;
    if (!actions?.length) return false;
    const link = steps.get(actions[0]);
    if (!link || !paired) return false;
    if (link.span.end === left.span.start) {
      // A bare step may take its own continuation across the
      // second Method. Also keep a coordinated Event, which can
      // absorb that Method as a nominal and expose a different Site.
      if (!ordinary || bare || !paired.localTarget || left.synsem.cont.instructionRelationMarkers?.length ||
          left.span.end < paired.end && right.span.end > paired.end ||
          !paired.current()) return false;
      for (const event of right.synsem.cont.eventSelections ?? []) if (event.coordination) return false;
    } else if (link.span.start !== left.span.start || (bare ? left !== link :
        link.synsem.cont.instructionRelationMarkers![0] !== left.synsem.cont.instructionRelationMarkers?.[0])) return false;
    if (!paired.entered(body)) return false;
    for (let i = 1; i < actions.length && actions[i].span.start < context.tokens[boundary].sourceStart; i++) {
      const incoming = steps.get(actions[i]), edge = body.synsem.cont.instructionRelations?.[i - 1];
      if (!incoming || !edge?.implicit || edge.from.action !== actions[i - 1] || edge.to.action !== actions[i] ||
          edge.sourceRange !== incoming.synsem.cont.instructionRelationMarkers![0].sourceRange) return false;
    }
    if (carriedLink(link)) return true;
    // A prefix that already consumed the step can witness its next
    // implicit link too. An overt link may instead begin another member.
    const outgoing = actions.length > 1 && steps.get(actions[1]);
    return !!outgoing && carriedLink(outgoing, actions[0], link);
  }
  function carriedLink(link: HpsgSign, previous?: AdviceFrame, incoming?: HpsgSign) {
    const bucket = livePrefixes(link.span.end);
    if (!bucket) return false;
    for (const { sign } of bucket) {
      if (!sign || sign.span.end !== link.span.end || sign.synsem.cont.utterance || sign.warnings?.length ||
          sign.synsem.cont.instructionRelationMarkers?.[0] !== link.synsem.cont.instructionRelationMarkers![0]) continue;
      const all = sign.synsem.valence.instructionActions;
      if (!all || all.length < selected.length || !ownsPrefix(sign, all.length - selected.length)) continue;
      if (!previous || incoming && all.length > selected.length && all[all.length - 1] === previous &&
          sign.synsem.cont.instructionRelations![all.length - 2].sourceRange ===
            incoming.synsem.cont.instructionRelationMarkers![0].sourceRange) return true;
    }
    return false;
  }
  // Share a transfer only after a complete, independently admitted
  // prefix has consumed this very link. The unmarked projection and
  // the discourse projection must agree on every selected argument.
  function carriedTransfer(left: HpsgSign, s: HpsgSynsem, sourceEnd: number,
    range: { start: number; end: number }) {
    const actions = s.valence.instructionActions;
    if (s.head.dose?.actionBinding !== binding || s.head.method || s.head.schedule ||
        s.cont.eventSelections || !actions?.length || actions[0] !== binding.frame ||
        (s.cont.instructionRelations?.length ?? 0) !== actions.length - 1) return false;
    const offset = selected.length - 1;
    const bucket = livePrefixes(left.span.end);
    if (!bucket) return false;
    witness: for (const entry of bucket) {
      const sign = entry.sign, full = sign?.synsem.cont.utterance;
      if (!sign || sign.span.end !== left.span.end || !full || full.pending || full.links.length || full.adjuncts ||
          full.members.length !== 1 || full.members[0].sourceRange.end !== sourceEnd ||
          full.members[0].phase !== 0 || full.members[0].choice || full.members[0].daughters ||
          sign.synsem.head.method ||
          sign.synsem.head.dose !== s.head.dose || sign.synsem.valence.site !== s.valence.site ||
          !ownsPrefix(sign, actions.length - 1)) continue;
      const links = sign.synsem.cont.instructionRelations!, joined = sign.synsem.valence.instructionActions!;
      const link = links[offset - 1];
      if (!link.implicit || link.sourceRange.start !== range.start ||
          link.sourceRange.end !== range.end) continue;
      for (let i = 0; i < actions.length; i++) {
        if (joined[offset + i] !== actions[i]) continue witness;
        if (i && !equalStructuredValues(links[offset + i - 1], s.cont.instructionRelations![i - 1]))
          continue witness;
      }
      return true;
    }
    return false;
  }
  const stillOpen = () => !!complete && !complete();
  return (left: HpsgSign, right: HpsgSign) => {
    if (paired && interior && left.span.start >= end && left.span.start < boundary &&
        right.span.end > boundary && coveredEntry(left, right, interior)) return false;
    if (paired?.internal.length && right.synsem.valence.site && paired.partial(left, right)) return false;
    if (distinct && left.synsem.cont.utterance && right.synsem.cont.coordinationMarker &&
        separatelyTimedSites(left, right, distinct)) return false;
    if (distinct && right.synsem.cont.utterance && cadence && right.span.end < context.limit &&
        right.span.end > distinct.marker.span.end && localTerminalAction(left, right, cadence, distinct))
      return false;
    // A detached procedure ending in its own recurrence cannot
    // consume the independent member's already selected local Time.
    // Keep the complete join, including its open discourse marker.
    if (earlier && !otherAmount && left.span.start >= end && right.synsem.cont.utterance?.pending?.implicit) {
      const tail = right.synsem.cont.utterance, prior = left.synsem.cont.utterance;
      const source = prior?.members[0]?.synsem ?? left.synsem;
      if (tail.members.length === 1 && tail.pending?.kind === "independent" && !left.warnings?.length &&
          !source.head.dose && source.head.method && source.valence.temporal?.independentCadence &&
          (!prior || prior.members.length === 1 && !prior.links.length && !prior.mealPattern && !prior.adjuncts)) {
        for (const phase of earlier.values()) {
          if (!phase.modifiers || right.span.start !== phase.marker.span.start ||
              source.head.schedule !== phase.time.synsem.head.schedule ||
              !equalStructuredValues(tail.pending.sourceRange,
                phase.marker.synsem.cont.instructionRelationMarkers![0].sourceRange)) continue;
          if (!successorOccurrence(phase.method, tail.members[0].synsem, phase.modifiers[0])) continue;
          if (selectedObjectExtension(right, phase.method, starts)) return stillOpen();
          for (const next of phase.modifiers)
            if (next.span.start === right.span.end && extendedProcedureTail(right, next, starts)) return stillOpen();
        }
      }
    }
    // The same two admitted daughters witness the split whether
    // the independent pair would be extended on its left or right.
    if (earlier && !otherAmount && left.span.start >= end && left.synsem.cont.utterance?.links.length &&
        separateProcedurePhases(left, starts, earlier)) return stillOpen();
    if (earlier && !otherAmount && right.span.start >= end && right.synsem.cont.utterance?.links.length &&
        (left.synsem.valence.instructionActions?.length ||
          left.synsem.cont.instructionRelationMarkers?.[0]?.implicit) &&
        separateProcedurePhases(right, starts, earlier)) return stillOpen();
    if (delimiter && right.span.end === delimiter.span.start && right.synsem.cont.utterance &&
        delimiter.synsem.cont.instructionRelationMarkers![0].implicit && !delimiter.warnings?.length &&
        terminalRecipient(right, delimiter, starts)) return stillOpen();
    if (right.synsem.cont.utterance || !left.synsem.cont.utterance &&
        (right.type === "procedure-sequence-phrase" || right.synsem.head.dose)) {
      const match = earlier?.get(right.span.end);
      const local = cadence && right.span.end === cadence.span.start ? cadence : match?.time;
      if (local && selectedTerminalProcedure(right, local, starts) &&
          (!match || independentlyTimedRecipient(context, starts, match.method.span.start))) return stillOpen();
    }
    if (countParts?.has(right) && (left.synsem.valence.site || left.synsem.head.method || left.synsem.cont.utterance))
      return stillOpen();
    if (interior && left.span.start >= end && right.span.end > boundary && left.span.end <= boundary &&
        !left.synsem.cont.utterance && coveredInterior(left, right, interior))
      return stillOpen() && !paired?.entered(right);
    if (!left.span.start || left.span.start > head || right.span.end <= end) return true;
    const tail = left.synsem.cont.utterance, next = right.synsem.cont.utterance;
    // A separate member may select the transfer. If its incoming
    // link instead selects a closed intermediate step, check that
    // both the preceding transfer and the later pair already exist.
    if (!tail && left.span.start === head && incoming?.span.end === head && paired &&
        (paired.alternative || paired.administration) && right.span.end >= paired.end &&
        next?.pending?.implicit && next.pending.kind === "independent" &&
        next.members.length === 1 && !next.links.length) {
      const first = next.members[0].synsem.valence.instructionActions?.[0];
      const step = first && interior?.get(first);
      if (step && step.span.start === right.span.start &&
          first.span.start === next.members[0].sourceRange.start &&
          equalStructuredValues(step.synsem.cont.instructionRelationMarkers![0].sourceRange, next.pending.sourceRange) &&
          paired.current() && carriedTransfer(left, left.synsem, left.tokens[left.tokens.length - 1].sourceEnd,
            incoming.synsem.cont.instructionRelationMarkers![0].sourceRange)) return false;
    }
    // A disjunction can leave the transfer with its first alternative.
    // Share only after its second argument has closed in the chart.
    // A separate utterance can still select the unmarked transfer.
    if (otherAmount || distinct ||
        paired?.alternative && (right.span.end < paired.end || !paired.current()) ||
        next && (paired?.alternative || paired?.administration)) {
      if (!incoming || incoming.span.end !== head || left.span.start !== incoming.span.start) return true;
      if (left !== incoming && !left.synsem.cont.utterance?.pending &&
          left.synsem.cont.instructionRelationMarkers?.[0] !== incoming.synsem.cont.instructionRelationMarkers![0])
        return true;
    }
    if (tail?.pending) {
      const pending = tail.pending;
      if (pending.kind !== "independent" || !pending.implicit || left.span.end < end ||
          tail.members.length !== 1 || tail.links.length || tail.adjuncts || tail.mealPattern) return true;
      const local = tail.members[0];
      if (local.choice || local.daughters || local.administrationGroup || local.phase) return true;
      return !carriedTransfer(left, local.synsem, local.sourceRange.end, pending.sourceRange) || stillOpen();
    }
    for (; !supported && seen < roots.length; seen++) {
      const sign = roots[seen].sign;
      if (sign?.span.end === end && ownsPrefix(sign)) supported = true;
    }
    return !supported || stillOpen() && !paired?.entered(right);
  };
}

/** Only the actual selected postmodifier of an overt procedure can
 * discharge its support verb. Require the same temporal noun and
 * delimiter, and a live chart edge from that owner to this successor.
 * A leading Event or a possible lexical attachment proves nothing. */
function selectedProcedureActivities(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const support = context.clinicalCache.supportActivities, roots = starts[0];
  if (!support || !roots) return;
  // An argument can close on a separate Site sign. Index the actual
  // selected frame extents, including competing lexical owners.
  const owners = new Map<number, AdviceFrame | null>();
  type Dependency = {
    owner: AdviceFrame;
    phrase: HpsgSign;
    link: HpsgSign;
    witness?: { sign?: HpsgSign };
  };
  const dependencies = new Map<HpsgSign, Dependency>();
  let through = 0;
  for (let start = 0; start < starts.length; start++) {
    const readings = starts[start];
    if (!readings) continue;
    const crossed = through > start;
    for (const { sign } of readings) {
      // An opaque patient instruction is still available intact. It
      // has no Action or argument that could govern an Activity inside
      // it. Keep the crossing check for every structured reading.
      const prose = sign?.synsem.valence.patientInstruction;
      if (sign?.type === "instruction-sign" && prose && !sign.warnings?.length &&
          equalStructuredValues(sign.synsem, { head: {}, valence: { patientInstruction: prose },
            cont: { clauseKind: "administration" } })) continue;
      if (sign && sign.span.end > through) through = sign.span.end;
      const actions = sign?.synsem.valence.instructionActions;
      if (!actions) continue;
      for (const action of actions) {
        const frame = selectedActionOrigin(action), end = frame.span.end;
        const previous = owners.get(end);
        if (previous === undefined) owners.set(end, frame);
        else if (previous !== frame) owners.set(end, null);
      }
    }
    if (!start || crossed || readings.length !== 2) continue;
    const owner = owners.get(context.tokens[start - 1].sourceEnd);
    if (!owner || owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
        !frameActionDefinition(owner, context.options)?.procedural) continue;
    const activity = codedActivity(start, starts);
    if (!activity || !activity.link.synsem.cont.instructionRelationMarkers![0].implicit ||
        !activity.event.timing || activity.event.owner || activity.event.arguments?.length !== 1) continue;
    const { nominal: noun, phrase, link } = activity;
    for (const { sign } of starts[noun.start] ?? []) {
      if (!sign) continue;
      const syntax = support.get(sign)?.synsem.cont.eventSyntax;
      if (syntax?.kind !== "nominal" || syntax.nominal !== noun) continue;
      const dependency = { owner, phrase, link };
      dependencies.set(sign, dependency);
      dependencies.set(phrase, dependency);
    }
  }
  if (!dependencies.size) return;
  return (left: HpsgSign, right: HpsgSign) => {
    if (!right.synsem.cont.instructionRelationMarkers?.length) return false;
    const dependency = dependencies.get(left);
    if (!dependency) return false;
    const successor = right.synsem.valence.instructionActions?.[0];
    const marker = right.synsem.cont.instructionRelationMarkers[0];
    if (!successor || marker !== dependency.link.synsem.cont.instructionRelationMarkers![0]) return false;
    const source = dependency.phrase.synsem.cont.eventSelections![0].source;
    // Agenda entries may be replaced. Try the same live entry first,
    // then recheck the actual endpoints and role on every use.
    for (let i = dependency.witness ? -1 : 0; i < roots.length; i++) {
      const entry = i < 0 ? dependency.witness! : roots[i];
      const content = entry.sign?.synsem.cont;
      if (!content?.eventSelections || !content.instructionRelations) continue;
      for (const bound of content.eventSelections) {
        const owner = bound.owner;
        if (bound.source !== source || !owner || selectedActionOrigin(owner) !== dependency.owner ||
            !bound.arguments?.length || !bound.arguments.every(arg => owner.args.indexOf(arg) >= 0)) continue;
        for (const link of content.instructionRelations) {
          if (link.implicit && link.from.action === owner && link.sourceRange === marker.sourceRange &&
              link.to.action && selectedActionOrigin(link.to.action) === selectedActionOrigin(successor)) {
            dependency.witness = entry;
            return true;
          }
        }
      }
    }
    return false;
  };
}

/** A nested Activity takes one actual Action. A compound without an
 * adjacent selected Site cannot supply it, and a detached Activity cannot
 * remain at an already saturated procedural boundary. Retain all
 * operands that can change the owner in preparation. */
function detachedActivityPair(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign): boolean {
  const a = left.synsem, b = right.synsem, actions = a.valence.instructionActions;
  // Only an actual open lexical head can still be waiting for a
  // complement inside its own argument. An untimed instruction
  // daughter with no other head cannot revise those selected spans.
  if (actions?.length === 1 && actions[0].span.end > left.tokens[left.tokens.length - 1].sourceEnd &&
      a.valence.instructionDirectives?.length === 1 && a.valence.instructionDirectives[0].frame === actions[0] &&
      !a.head.method && !a.head.dose && !a.head.schedule && !a.valence.site &&
      !a.cont.eventSelections && !a.valence.instructionReferences && !a.valence.instructionCondition &&
      !b.head.method && !b.head.dose && !b.head.schedule && !b.valence.site &&
      !b.valence.instructionActions && !b.valence.instructionReferences && !b.valence.instructionCondition &&
      !b.cont.utterance && !b.cont.guard && !a.cont.guard && !a.cont.utterance &&
      b.cont.eventSelections?.length === 1 && !b.cont.eventSelections[0].timing &&
      !b.cont.eventSelections[0].owner && b.cont.eventSelections[0].representation === "instruction" &&
      b.cont.eventSelections[0].daughters.length === 1 && !b.cont.eventSelections[0].daughters[0].quantity &&
      !b.cont.eventSelections[0].daughters[0].nominal.actionSynsem &&
      !selectedActionEventsCompatible(actions, b.cont.eventSelections)) return true;
  if (!actions || actions.length < 2 || a.head.dose || a.head.schedule ||
      a.valence.site && (!a.valence.site.actionOwner || a.valence.site.administrationOwner ||
        !a.valence.site.range || a.valence.site.range.end >= left.tokens[left.tokens.length - 1].sourceEnd) ||
      b.head.method || b.head.dose || b.head.schedule || b.valence.site || b.valence.instructionActions ||
      a.valence.instructionCondition || b.valence.instructionCondition ||
      a.cont.utterance || b.cont.utterance || a.cont.guard || b.cont.guard ||
      a.valence.instructionReferences || b.valence.instructionReferences || a.valence.prn || b.valence.prn ||
      a.nonlocal?.scopeRequirements?.length || b.nonlocal?.scopeRequirements?.length) return false;
  if (!selectedDirectiveClosure(left).closed ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start) return false;
  for (const event of a.cont.eventSelections ?? []) {
    if (!event.owner || event.timing) return false;
    for (const daughter of event.daughters) {
      const inner = daughter.nominal.actionSynsem;
      if (inner && (inner.head.dose || inner.head.method?.headClass === "administration" &&
          !inner.head.method.procedureHead)) return false;
    }
  }
  for (const event of b.cont.eventSelections!)
    if (event.owner || event.timing || event.administration || event.inheritedAdministration) return false;
  return detachedProcedureActivity(left, right, a, b, context.deps);
}

/** A bare temporal link can still select its local right argument.
 * Across a coordination, an already admitted attachment accounts for
 * this exact link. An Activity can be a free adjunct unless the same
 * local governor requires it and has already selected this occurrence. */
function pendingLocalArgument(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign): boolean {
  if (!right.synsem.valence.instructionActions?.length) return false;
  if (left.synsem.valence.site && right.synsem.valence.site && incompatibleProcedureSites(left, right)) return true;
  const endpoints = context.clinicalCache.temporalEndpoints;
  if (endpoints && left.synsem.valence.instructionActions?.length === 1) {
    const marker = left.synsem.cont.coordinationMarker ?? right.synsem.cont.coordinationMarker;
    if (marker?.sourceRange && !marker.implicit && !(left.synsem.cont.coordinationMarker && right.synsem.cont.coordinationMarker)) {
      const edge = endpoints.get(left.synsem.valence.instructionActions[0])?.siblings?.get(right.synsem.valence.instructionActions[0]);
      if (edge && edge.sourceRange === marker.sourceRange && edge.coordination === marker.coordination) return true;
    }
  }
  const selected = context.clinicalCache.localProcedureArguments?.get(left.span.start)?.selected;
  if (!selected?.size) return false;
  for (const event of left.synsem.cont.eventSelections ?? [])
    if (!event.owner && selected.has(event)) return true;
  if (left.synsem.cont.coordinationMarker || right.synsem.cont.coordinationMarker ||
      left.synsem.valence.instructionCoordinations?.length || right.synsem.valence.instructionCoordinations?.length)
    for (const marker of left.synsem.cont.instructionRelationMarkers ?? [])
      if (selected.has(marker)) return true;
  return false;
}

function recordLocalArguments(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign, mother: HpsgSign): void {
  // An Activity can project as an independent Action too. Record only
  // an actual admitted relation followed by a coordination of exactly
  // this endpoint. A different sibling or occurrence still competes.
  const endpoints = context.clinicalCache.temporalEndpoints;
  if (endpoints && left.synsem.valence.instructionActions?.length === 2 && right.synsem.valence.instructionActions?.length) {
    const endpoint = left.synsem.valence.instructionActions[1];
    const local = endpoints.get(endpoint);
    const link = left.synsem.cont.instructionRelations?.[0];
    if (local && link && !link.implicit && link.from.action === local.governor && link.to.action === endpoint &&
        link.sourceRange.start === local.start && link.kind === local.kind) {
      const sibling = right.synsem.valence.instructionActions[0];
      for (const edge of mother.synsem.valence.instructionCoordinations ?? []) {
        if (edge.left === endpoint && edge.right === sibling && !edge.implicit)
          (local.siblings ??= new Map()).set(sibling, edge);
      }
    }
  }
  const pending = context.clinicalCache.localProcedureArguments?.get(right.span.start);
  if (pending?.governor !== left) return;
  const head = left.synsem.valence.instructionActions![0];
  const start = right.tokens[0].sourceStart, c = mother.synsem.cont;
  for (const marker of right.synsem.cont.instructionRelationMarkers ?? []) {
    if (!marker.implicit && marker.sourceRange.start === start &&
        (marker.kind === AdviceRelation.Before || marker.kind === AdviceRelation.After) &&
        c.instructionRelationMarkers && c.instructionRelationMarkers.indexOf(marker) >= 0 &&
        mother.synsem.valence.instructionActions?.[0] === head) pending.selected.add(marker);
  }
  // A possible owner alone is insufficient. The native rule must also
  // reject the detached reading, on these same unbound daughters.
  const events = right.synsem.cont.eventSelections;
  if (events?.length !== 1 || events[0].timing || events[0].owner ||
      !detachedProcedureActivity(left, right, left.synsem, right.synsem, context.deps)) return;
  for (const bound of c.eventSelections ?? []) {
    const owner = bound.owner;
    if (bound.source === events[0].source && owner && selectedActionOrigin(owner) === selectedActionOrigin(head) &&
        bound.arguments?.length && bound.arguments.every(arg => owner.args.indexOf(arg) >= 0)) {
      pending.selected.add(events[0]);
      const arg = events[0].arguments![0];
      const endpoint = events[0].daughters[0].nominal.actionSynsem?.valence.instructionActions?.[0];
      if (endpoint && arg.relation && !endpoints?.has(endpoint))
        (context.clinicalCache.temporalEndpoints ??= new Map()).set(endpoint, { governor: head, start, kind: arg.relation });
    }
  }
}

/** A sole terminal cadence can complete the measured successor of an
 * explicit sequence link. Keep every local analysis. Require an actual
 * admitted daughter containing the same Amount owner and cadence before
 * avoiding interleavings with the earlier procedures. */
function scheduledSuccessor(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const { limit, tokens } = context;
  let end = limit, link: HpsgSign | undefined;
  while (end > 0) {
    const rows = starts[--end];
    if (!rows) continue;
    link = soleSequenceLink(rows);
    if (link) break;
  }
  if (!end || !link || link.synsem.cont.instructionRelationMarkers![0].implicit) return;
  const begin = link.span.end, heads = starts[begin];
  if (heads?.length !== 1) return;
  const head = heads[0].sign, owners = head?.synsem.valence.instructionActions;
  if (!head || owners?.length !== 1) return;
  const owner = owners[0], amount = owner.args[0];
  if (owner.args.length !== 1 || amount.role !== AdviceArgumentRole.Amount || !amount.span ||
      owner.span.start !== tokens[begin].sourceStart || owner.span.end !== amount.span.end ||
      owner.span.end >= tokens[limit - 1].sourceEnd) return;
  const negative = owner.polarity === AdvicePolarity.Negate;
  let boundary = head.span.end;
  if (negative) {
    const targets = head.synsem.valence.instructionWithholding;
    if (targets?.length !== 1 || !targets[0].target.dose || targets[0].frame.span.start !== owner.span.start ||
        targets[0].frame.span.end !== owner.span.end) return;
  } else {
    const measures = starts[boundary];
    if (!head.synsem.head.method || measures?.length !== 1) return;
    const dose = measures[0].sign, binding = dose?.synsem.head.dose?.actionBinding;
    if (!dose || binding?.frame !== owner || binding.argument !== amount) return;
    boundary = dose.span.end;
  }
  if (amount.span.end !== tokens[boundary - 1].sourceEnd) return;
  const times = starts[boundary];
  if (times?.length !== 1) return;
  const cadence = times[0].sign;
  if (cadence?.type !== "schedule-sign" || cadence.span.end !== limit ||
      !cadence.synsem.valence.temporal?.independentCadence ||
      !cadence.synsem.valence.temporal.independentFrequency) return;
  // Another possible recipient of a schedule, an unclosed argument,
  // or a lexical alternative across the link invalidates local scope.
  for (let i = 0; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont, nonlocal } = sign.synsem;
    // An opaque workflow can include the sequence marker. Its
    // trailing punctuation does not extend through the successor.
    if (sign.span.end > end && !(sign.span.end === begin && valence.patientInstruction) ||
        head.dose || head.schedule || head.method?.headClass === "administration" ||
        valence.prn || valence.instructionReferences?.length || valence.instructionCondition ||
        valence.instructionConditionAntecedents?.length || cont.condition || cont.guard ||
        cont.clinicalAdjunct || sign.type === "guard-marker-sign" || nonlocal?.scopeRequirements?.length) return;
    for (const frame of valence.instructionActions ?? [])
      if (frame.span.end > tokens[end].sourceStart || frame.predicate.semanticClass === "administration") return;
  }
  let closed = false;
  return (left: HpsgSign, right: HpsgSign) => {
    if (right.span.end !== boundary || left.span.start >= end) return true;
    if (!closed) for (const { sign } of heads) {
      if (!sign || sign.span.end !== limit) continue;
      const local = sign.synsem.valence.instructionActions;
      if (local?.length !== 1 || selectedActionOrigin(local[0]) !== owner) continue;
      if (negative ? local[0].args.some(arg => arg.role === AdviceArgumentRole.Time &&
            arg.span?.start === tokens[boundary].sourceStart && arg.span.end === tokens[limit - 1].sourceEnd)
          : sign.synsem.head.dose?.actionBinding?.frame === owner && sign.synsem.head.schedule) {
        closed = true;
        break;
      }
    }
    return !closed;
  };
}

/** A governed Activity may instead be an independent linked Action.
 * If it ends precisely at a conjunction, retain both actual local uses
 * before crossing into the next procedure. A nested or still-open
 * argument can take wider scope and does not establish this boundary. */
function coordinatedEndpoint(context: HpsgClauseContext, starts: LexicalBoundaries) {
  const cache = context.clinicalCache, selected = cache.activityComplements;
  if (!selected || !cache.localProcedureArguments || !cache.dependentEventObjects) return;
  for (const [head, complement] of selected) {
    const governor = cache.localProcedureArguments.get(head.span.start)?.governor;
    if (!governor || governor.span.start !== 0 || head.span.end !== complement.span.start) continue;
    const noun = complement.synsem.cont.eventSelections?.[0].daughters[0];
    if (noun?.nominal.kind !== "substance" || noun.end !== complement.span.end ||
        cache.dependentEventObjects.get(noun.start) !== complement) continue;
    // An earlier treatment locus may supply an implicit application
    // to the coordinated instruction. Its exterior is not closed.
    let recipient = false;
    for (let i = governor.span.start; i < governor.span.end; i++)
      if (starts[i]?.some(row => row.sign?.synsem.valence.site?.treatmentLocus)) recipient = true;
    if (recipient) continue;
    const boundary = complement.span.end;
    const links = starts[boundary];
    if (!links) continue;
    let link: HpsgSign | undefined;
    for (const { sign } of links) {
      const marker = sign?.synsem.cont.coordinationMarker;
      if (!sign || !marker || sign.type !== "connector-sign") continue;
      if (link || marker.implicit || marker.coordination !== "conjunction") return;
      link = sign;
    }
    if (!link) continue;
    const source = governor.synsem.valence.instructionActions![0];
    const endpoint = complement.synsem.valence.instructionActions![0];
    const roots = starts[0]!, next = link.span.end;
    let linked = false, seen = 0;
    return (left: HpsgSign, right: HpsgSign) => {
      if (left.span.start !== complement.span.start || right.span.end <= next ||
          left.synsem.valence.instructionActions?.[0] !== endpoint) return true;
      while (!linked && seen < roots.length) {
        const sign = roots[seen++].sign;
        if (sign?.span.end !== boundary) continue;
        const pair = sign.synsem.cont.instructionRelations;
        if (pair?.length === 1 && pair[0].from.action === source && pair[0].to.action === endpoint &&
            pair[0].sourceRange.start === head.tokens[0].sourceStart &&
            pair[0].sourceRange.end === head.tokens[head.tokens.length - 1].sourceEnd) linked = true;
      }
      return !linked;
    };
  }
}

/** When nominal owners disagree, do not advance an Event ahead of
 * the other readings. A fallback instruction becomes redundant only
 * after the native chart has admitted every Activity in its source. */
function witnessedWorkflow(context: HpsgClauseContext, sign: HpsgSign): boolean {
  const pending = context.clinicalCache.pendingTemporalFragments;
  let row = sign.synsem.valence.patientInstruction;
  if (!row || !pending) return false;
  while (row) {
    const step = pending.get(row);
    if (!step || !admittedActivity(step)) return false;
    row = step.suffix?.synsem.valence.patientInstruction;
  }
  return true;
}

function possibleMealNominal(starts: LexicalBoundaries, start: number): boolean {
  for (const { sign } of starts[start] ?? []) {
    const syntax = sign?.synsem.cont.eventSyntax;
    if (syntax?.kind === "modifier" || syntax?.kind === "nominal" &&
        (syntax.nominal.kind === "qualified-meal" || syntax.nominal.event)) return true;
  }
  return false;
}

/** A raw workflow wrapper can spell the same complete Action after taking
 * the actual linker as evidence. Its source-only fallback is usable in the
 * ordinary grammar, but introduces no crossing dependency when the typed
 * Action already owns all of its content at the same authored position. */
function coextensiveWorkflowFallback(sign: HpsgSign, marker: HpsgSign, starts: LexicalBoundaries): boolean {
  const original = sign.synsem.valence.patientInstruction;
  if (sign.type !== "instruction-sign" || !original?.text || sign.evidence.length !== 2 ||
      sign.evidence[0].lexicalCategory !== "workflow" || sign.evidence[1].lexicalCategory !== "connector" ||
      sign.evidence[1].tokenIndices.length !== marker.consumedTokenIndices.length ||
      sign.span.end <= marker.span.end || !equalStructuredValues(sign.synsem, {
        head: {}, valence: { patientInstruction: { text: original.text } }, cont: { clauseKind: "administration" }
      })) return false;
  for (let i = 0; i < marker.consumedTokenIndices.length; i++)
    if (sign.evidence[1].tokenIndices[i] !== marker.consumedTokenIndices[i]) return false;
  let owner: AdviceFrame | undefined;
  for (const { sign: selected } of starts[marker.span.end] ?? []) {
    const frames = selected?.synsem.valence.instructionActions;
    if (!selected || selected.span.end !== sign.span.end || frames?.length !== 1) continue;
    const action = frames[0], head = selected.synsem.valence.instructionDirectives;
    if (action.sourceText.trim() !== original.text || action.span.start !== selected.tokens[0].sourceStart ||
        action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd || !action.args.length ||
        head?.length !== 1 || head[0].frame !== action || head[0].dependent || head[0].explicit ||
        action.polarity || action.modality || selected.synsem.head.dose || selected.synsem.head.schedule ||
        !selectedDirectiveClosure(selected).closed) continue;
    const origin = selectedActionOrigin(action);
    if (owner && owner !== origin) return false;
    owner = origin;
  }
  return owner !== undefined;
}

/** Discover unavoidable typed coordination joins in the live lexical DAG.
 * A surface word or punctuation mark cannot establish a boundary by itself. */
function lexicalCoordinationCuts(starts: LexicalBoundaries, limit: number,
  deferred?: ReadonlyMap<HpsgSign, number>): { cuts: Int32Array; prefix: Uint8Array; suffix: Uint8Array } | undefined {
  const pre = new Uint8Array(limit + 1), post = new Uint8Array(limit + 1);
  pre[0] = post[limit] = 1;
  for (let i = 0; i < limit; i++) if (pre[i]) for (const { sign } of starts[i] ?? [])
    if (sign && !deferred?.has(sign) && sign.span.end > i && sign.span.end <= limit) pre[sign.span.end] = 1;
  if (!pre[limit]) return undefined;
  for (let i = limit - 1; i >= 0; i--) for (const { sign } of starts[i] ?? [])
    if (sign && !deferred?.has(sign) && sign.span.end > i && sign.span.end <= limit && post[sign.span.end]) post[i] = 1;
  const crossing = new Int32Array(limit + 1), markerEnd = new Int32Array(limit);
  for (let i = 0; i < limit; i++) if (pre[i]) {
    let linker: HpsgSign | undefined;
    const entries = starts[i];
    if (!entries) continue;
    for (const { sign } of entries) if (sign?.type === "connector-sign" && post[sign.span.end] &&
        sign.synsem.cont.coordinationMarker?.sourceRange && !sign.synsem.cont.coordinationMarker.implicit) {
      if (linker) { linker = undefined; break; }
      linker = sign;
    }
    for (const { sign } of entries) {
      if (!sign || deferred?.has(sign) || sign.span.end <= i || sign.span.end > limit || !post[sign.span.end]) continue;
      const mark = sign.synsem.cont.coordinationMarker;
      if (sign.span.end > i + 1 && !(linker && coextensiveWorkflowFallback(sign, linker, starts))) {
        crossing[i + 1]++; crossing[sign.span.end]--;
      }
      if (sign.type === "connector-sign" && mark && mark.sourceRange && !mark.implicit)
        markerEnd[i] = sign.span.end;
    }
  }
  let live = 0;
  for (let i = 0; i <= limit; i++) { live += crossing[i]; crossing[i] = live; }
  const cuts = new Int32Array(limit + 1);
  let count = 0;
  for (let i = 0; i < limit; i++) {
    if (markerEnd[i] && crossing[i] === 0 && crossing[markerEnd[i]] === 0) count++;
    cuts[i + 1] = count;
  }
  return count === 0 ? undefined : { cuts, prefix: pre, suffix: post };
}

/** The frontier is a proof about complete Action members, not every
 * occurrence of an AND/OR lexical sign. Calendar, dosage and other
 * nominal lists may share those signs and have different daughter demands. */
interface ClosedActionMembership {
  members: AdviceFrame[];
  polarity: typeof AdvicePolarity.Negate | undefined;
  entry: number;
  scope?: NonNullable<HpsgSynsem["valence"]["instructionCondition"]>;
  shadowed?: ReadonlyMap<HpsgSign, number>;
  /** A negative head can select the coordinated complement as a
   * whole. This is its first unmarked Action, at the actual source. */
  directiveBody?: AdviceFrame;
  separators: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>[];
}
function closedActionCoordinationMembership(context: HpsgClauseContext, starts: LexicalBoundaries,
  graph: { cuts: Int32Array; prefix: Uint8Array; suffix: Uint8Array }): ClosedActionMembership | undefined {
  const { limit, tokens } = context;
  let memberStart = 0;
  let scope: ClosedActionMembership["scope"];
  let scopeEnd = 0;
  for (const { sign } of starts[0] ?? []) {
    const condition = sign?.synsem.valence.instructionCondition;
    if (!sign || !condition?.clinicalCondition || !condition.predicate || !("coding" in condition.predicate && condition.predicate.coding) ||
        condition.restrictive || condition.calendarDayCondition || condition.alternative ||
        condition.sourceStart !== tokens[0].sourceStart ||
        condition.sourceEnd !== tokens[sign.span.end - 1].sourceEnd) continue;
    let next = sign.span.end;
    if (!starts[next]?.some(({ sign: daughter }) => daughter?.synsem.valence.instructionDirectives?.length === 1)) {
      let after = 0;
      for (const { sign: delimiter } of starts[next] ?? []) {
        const links = delimiter?.synsem.cont.instructionRelationMarkers;
        if (delimiter?.type !== "connector-sign" || links?.length !== 1 ||
            links[0].kind !== AdviceRelation.Then || !links[0].implicit ||
            delimiter.synsem.cont.coordinationMarker && !delimiter.synsem.cont.coordinationMarker.implicit) continue;
        if (after && after !== delimiter.span.end) return;
        after = delimiter.span.end;
      }
      if (after) next = after;
    }
    if (!starts[next]?.some(({ sign: daughter }) => daughter?.synsem.valence.instructionDirectives?.length === 1))
      continue;
    if (scope && (scopeEnd !== next || !equalStructuredValues(scope.predicate, condition.predicate))) return;
    scope = condition;
    scopeEnd = next;
  }
  memberStart = scopeEnd;
  const members: AdviceFrame[] = [], separators: ClosedActionMembership["separators"] = [];
  let polarity: ClosedActionMembership["polarity"];
  let uniform: "conjunction" | "disjunction" | undefined;
  function certifiedMember(start: number, end: number, first: boolean) {
    let owner: AdviceFrame | undefined;
    let firstPolarity: ClosedActionMembership["polarity"];
    for (const { sign } of starts[start] ?? []) {
      if (!sign || sign.span.end > end) continue;
      const frames = sign.synsem.valence.instructionActions, heads = sign.synsem.valence.instructionDirectives;
      if (frames?.length !== 1 || heads?.length !== 1) continue;
      const frame = frames[0], head = heads[0];
      if (head.dependent || head.complementRelation || head.frame !== frame || frame.modality ||
          frame.span.start !== tokens[start].sourceStart || frame.span.end !== tokens[end - 1].sourceEnd ||
          !frame.args.some(arg => !!arg.span && arg.span.end === frame.span.end) ||
          (first && head.explicit ? frame.polarity !== AdvicePolarity.Negate :
            head.explicit || frame.polarity)) continue;
      const next = selectedActionOrigin(frame);
      if (owner && (owner !== next || firstPolarity !== frame.polarity)) return undefined;
      owner = next;
      firstPolarity = frame.polarity === AdvicePolarity.Negate ? frame.polarity : undefined;
    }
    if (first && owner) polarity = firstPolarity;
    return owner;
  }
  for (let i = scopeEnd; i < limit; i++) {
    if (!graph.prefix[i]) continue;
    let separator: HpsgSign | undefined;
    for (const { sign } of starts[i] ?? []) {
      if (!sign || !graph.suffix[sign.span.end]) continue;
      const { valence: v, head: h, cont: c, nonlocal } = sign.synsem;
      if (h.dose || h.schedule || v.instructionCondition || v.prn ||
          v.instructionReferences?.length || v.temporal?.independentCadence ||
          c.guard || c.clinicalAdjunct || nonlocal?.scopeRequirements?.length ||
          sign.selectedScheduleDaughters?.length) return undefined;
      if (graph.cuts[i] !== graph.cuts[i+1] && sign.type === "connector-sign" &&
          c.coordinationMarker?.sourceRange && !c.coordinationMarker.implicit) {
        const op = c.coordinationMarker.coordination;
        if (op !== "conjunction" && op !== "disjunction" || uniform && uniform !== op ||
            separator && separator.span.end !== sign.span.end) return undefined;
        uniform = op;
        separator = sign;
      }
    }
    if (separator) {
      const owner = certifiedMember(memberStart, i, members.length === 0);
      if (!owner) return;
      members.push(owner);
      separators.push(separator.synsem.cont.coordinationMarker!);
      memberStart = separator.span.end;
    }
  }
  if (members.length < 2 || members.length !== graph.cuts[limit]) return;
  const final = certifiedMember(memberStart, limit, false);
  if (final) return { members: members.concat(final), separators, polarity, entry: scopeEnd, scope };
  // A complete final Action may precede exactly one native terminal Then
  // with no explicit semantic recurrence; it is not an interior separator.
  const close = limit - 1;
  const last = close > memberStart ? certifiedMember(memberStart, close, false) : undefined;
  return last && starts[close]?.some(({ sign }) => {
      const links = sign?.synsem.cont.instructionRelationMarkers;
      return sign?.type === "connector-sign" && sign.span.end === limit &&
        links?.length === 1 && links[0].kind === AdviceRelation.Then && links[0].implicit;
    }) ? { members: members.concat(last), separators, polarity, entry: scopeEnd, scope } : undefined;
}

function workflowTextStart(context: HpsgClauseContext, sign: HpsgSign) {
  if (sign.type !== "instruction-sign" || sign.warnings?.length ||
      sign.evidence[0]?.lexicalCategory !== "workflow" || sign.evidence.length > 2 ||
      !equalStructuredValues(sign.synsem, { head: {},
        valence: { patientInstruction: { text: sign.synsem.valence.patientInstruction?.text } },
        cont: { clauseKind: "administration" } })) return;
  const connector = sign.evidence[1];
  if (connector && connector.lexicalCategory !== "connector") return;
  const start = sign.span.start + (connector?.tokenIndices.length ?? 0);
  const text = sign.synsem.valence.patientInstruction?.text;
  if (text && start < sign.span.end && context.state.input.slice(context.tokens[start].sourceStart,
      context.tokens[sign.span.end - 1].sourceEnd).trim() === text) return start;
}

/** The membership proof requires at least two overt separators and
 * three separate Action onsets. Until those exist there is no lexical
 * path query, even for a fully registered grammar. */
function actionCoordinationDomain(context: HpsgClauseContext, starts: LexicalBoundaries) {
  let links = 0, actions = 0;
  let opaque: Map<HpsgSign, number> | undefined;
  for (const row of starts) {
    if (!row) continue;
    let marker = false, head = false;
    for (const { sign } of row) {
      if (!sign) continue;
      const { cont, valence } = sign.synsem;
      if (sign.type === "connector-sign" && cont.coordinationMarker?.sourceRange &&
          !cont.coordinationMarker.implicit) marker = true;
      if (valence.instructionActions?.length === 1 && valence.instructionDirectives?.length === 1) head = true;
      if (sign.type !== "instruction-sign") continue;
      const start = workflowTextStart(context, sign);
      if (start !== undefined) (opaque ??= new Map()).set(sign, start);
    }
    if (marker) links++;
    if (head) actions++;
  }
  if (links < 2 || actions < 3) return;

  function resolve(shadowed?: ReadonlyMap<HpsgSign, number>) {
    const graph = lexicalCoordinationCuts(starts, context.limit, shadowed);
    const membership = graph && closedActionCoordinationMembership(context, starts, graph);
    if (!graph || !membership) return;
    if (shadowed) {
      if (!coversWorkflowText(context, membership, shadowed, graph.prefix)) return;
      membership.shadowed = shadowed;
    }
    const targets = conditionalCutTargets(context, starts, graph.prefix, graph.suffix);
    return { cuts: graph.cuts, targets, membership };
  }
  // An indivisible head can leave more than one rank-bearing scope.
  // Prefer the ordinary complete lexical proof whenever it is available.
  const typed = opaque && resolve(opaque);
  return typed && !typed.membership.directiveBody ? typed : resolve() ?? typed;
}

function coversWorkflowText(context: HpsgClauseContext, membership: ClosedActionMembership,
  opaque: ReadonlyMap<HpsgSign, number>, prefix: Uint8Array): boolean {
  const opens = new Set<number>(), closes = new Set<number>();
  for (const frame of membership.members) {
    opens.add(frame.span.start);
    closes.add(frame.span.end);
  }
  const last = membership.members[membership.members.length - 1].span.end;
  for (const [sign, start] of opaque) {
    // The first competing text daughter must have a lexical prefix
    // independent of the deferred text. A paraphrase starting inside
    // an indivisible directive cannot be that first competitor.
    if (!prefix[sign.span.start] && !membership.scope && membership.polarity &&
        context.tokens[sign.span.start].sourceStart < membership.members[0].span.end) {
      membership.directiveBody = membership.members[1];
      continue;
    }
    const first = context.tokens[start].sourceStart, end = context.tokens[sign.span.end - 1].sourceEnd;
    if (!opens.has(first) || !closes.has(end) && !(sign.span.end === context.limit &&
        context.tokens[context.limit - 1].sourceStart >= last) || first >= end) return false;
  }
  return true;
}

function conditionalCutTargets(context: HpsgClauseContext, starts: LexicalBoundaries,
  prefix: Uint8Array, suffix: Uint8Array): Int32Array {
  const targets = new Int32Array(suffix.length);
  const requests = PHRASE_RULES.filter(rule => rule.selectedDaughters);
  for (let start = 0; start + 1 < prefix.length; start++) {
    if (!prefix[start]) continue;
    for (const { sign } of starts[start] ?? []) {
      if (!sign || !suffix[sign.span.end]) continue;
      // A grammar rule names the exact daughter it can observe. The
      // permitted prefix extends only to the authored endpoint and does
      // not promote a co-ordinate attachment or other interpretation.
      for (const rule of requests) for (const range of rule.selectedDaughters!(context, sign)) {
        if (range.start >= 0 && range.end > range.start && range.end < suffix.length &&
            prefix[range.start] && suffix[range.end] && range.end > targets[range.start])
          targets[range.start] = range.end;
      }
      // A grounded explicit directive can itself be the nonlocal adjunct
      // selected by an earlier administration or an administration choice.
      // The observable operand begins at its actual head, not at root.
      for (const d of sign.synsem.valence.instructionDirectives ?? []) {
        if (d.explicit && !d.dependent && d.frame.polarity === AdvicePolarity.Negate &&
            (d.head.start === sign.tokens[0]?.sourceStart ||
             d.frame.span.start === sign.tokens[0]?.sourceStart && d.head.end <= sign.tokens[sign.tokens.length - 1]?.sourceEnd)) {
          targets[start] = suffix.length - 1;
          break;
        }
      }
      const condition = sign.synsem.valence.instructionCondition;
      if (!condition?.predicate || condition.alternative) continue;
      const end = sign.span.end;
      targets[end] = suffix.length - 1;
      for (const { sign: daughter } of starts[end] ?? []) {
        if (!daughter || !suffix[daughter.span.end] ||
            daughter.type !== "connector-sign" || !daughter.synsem.cont.coordinationMarker?.implicit) continue;
        // Both alternatives are legal: the guard may absorb the implicit
        // delimiter or the actual target may receive that same daughter.
        targets[daughter.span.end] = suffix.length - 1;
      }
    }
  }
  return targets;
}

const closedCoordinations = new WeakMap<HpsgClauseContext, NonNullable<ReturnType<typeof actionCoordinationDomain>>>();

/** A region with only closed Action members has no outward observer of
 * administration Method aliases. The actual actions and their locally owned
 * site arguments already preserve each source occurrence. Normalize the
 * unused head interface before the chart evaluates the exact mother key. */
function closedActionProgramHead(value: HpsgSynsem, proof: ClosedActionMembership): HpsgSynsem {
  const { head, valence, cont, nonlocal } = value;
  const method = head.method, route = head.route, actions = valence.instructionActions;
  const edges = valence.instructionCoordinations;
  if (method?.doseReference || !actions || actions.length < 2 ||
      edges?.length !== actions.length - 1 || head.dose || head.schedule ||
      valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      valence.instructionReferences?.length || valence.prn || cont.utterance ||
      cont.scopedAdministrations?.length || cont.guard || cont.clinicalAdjunct || nonlocal?.scopeRequirements?.length)
    return value;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i], witness = proof.members[i];
    if (!witness || selectedActionOrigin(action) !== selectedActionOrigin(witness) ||
        action.span.start !== witness.span.start || action.span.end !== witness.span.end) return value;
    if (!i) continue;
    const edge = edges[i - 1], authored = proof.separators[i - 1];
    if (edge.implicit || authored.coordination !== edge.coordination ||
        authored.sourceRange!.start !== edge.sourceRange.start || authored.sourceRange!.end !== edge.sourceRange.end)
      return value;
  }
  let observed = value;
  const holds = valence.instructionWithholding, directives = valence.instructionDirectives;
  if (proof.polarity === AdvicePolarity.Negate && holds?.length && directives?.length === actions.length) {
    const expected = new Set<AdviceFrame>();
    for (const member of actions) if (member.polarity === proof.polarity) expected.add(selectedActionOrigin(member));
    let local = true;
    for (const row of holds) {
      if (!row.requiresNegation || row.adviceOnly || row.calendarAdviceOnly ||
          !expected.has(selectedActionOrigin(row.frame)) || !row.target?.dose?.unit ||
          Object.keys(row.target).length !== 1 || Object.keys(row.target.dose).length !== 1) {
        local = false; break;
      }
      let object = false;
      for (const arg of row.frame.args) if (arg.span && arg.role === AdviceArgumentRole.Object &&
          arg.span.start >= row.frame.span.start && arg.span.end === row.frame.span.end) {
        object = true; break;
      }
      if (!object) { local = false; break; }
    }
    if (local && expected.size === actions.length) {
      // This list has no outward measured/calendar consumer. Its authored
      // negative Action and Object already own each matching source, so a
      // contingent, unit-only withholding demand cannot change its meaning.
      const settled = new Array<(typeof directives)[number]>(directives.length);
      for (let i = 0; i < directives.length; i++) {
        const directive = directives[i];
        if (directive.requiredPolarity === proof.polarity &&
            expected.has(selectedActionOrigin(directive.frame))) {
          const { requiredPolarity: _required, ...closed } = directive;
          settled[i] = closed;
        } else settled[i] = directive;
      }
      const { instructionWithholding: _holds, ...closed } = valence;
      observed = { ...value, valence: { ...closed, instructionDirectives: settled } };
    }
  }
  if (!method?.procedureHead || !method.sourceRange) return observed;
  // The route is forgettable only when selected by this exact projected
  // Method, never when it contributes its own authored instruction.
  if (route && (!route.sourceRange || route.productFormKey ||
      route.sourceRange.start !== method.sourceRange.start || route.sourceRange.end !== method.sourceRange.end ||
      !equalStructuredValues(route.sourceRanges, method.sourceRanges))) return observed;
  const heads = method.sourceRanges ?? [method.sourceRange];
  let current = 0;
  for (const source of heads) {
    while (current < actions.length && actions[current].span.start < source.start) current++;
    const act = actions[current];
    if (!act || act.span.start !== source.start || act.span.end < source.end || act.predicate.lemma !== method.verb)
      return observed;
  }
  const { method: _method, route: _route, ...observedHead } = head;
  return { ...observed, head: observedHead };
}

function ownsSignedMembers(actions: readonly AdviceFrame[],
  edges: NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>, proof: ClosedActionMembership): boolean {
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i], left = actions[i], right = actions[i + 1];
    const anchor = proof.separators[i], frame = proof.members[i];
    const next = proof.members[i + 1];
    if (edge.implicit || edge.coordination !== anchor.coordination ||
        edge.sourceRange.start !== anchor.sourceRange!.start || edge.sourceRange.end !== anchor.sourceRange!.end ||
        selectedActionOrigin(left) !== selectedActionOrigin(frame) ||
        selectedActionOrigin(right) !== selectedActionOrigin(next) ||
        left.span.start !== frame.span.start || left.span.end !== frame.span.end ||
        right.span.start !== next.span.start || right.span.end !== next.span.end ||
        selectedActionOrigin(edge.left) !== selectedActionOrigin(left) ||
        selectedActionOrigin(edge.right) !== selectedActionOrigin(right) ||
        left.polarity !== proof.polarity || right.polarity !== proof.polarity ||
        left.span.end > edge.sourceRange.start || edge.sourceRange.end > right.span.start ||
        !left.args.length || !right.args.length) return false;
  }
  return true;
}

/** A closed list can spell the same procedure and coded Site more
 * than once. Each occurrence is already selected inside its own Action.
 * At the very same overt linker a subsequent Action can observe the
 * active Site role, Method, Route and their binding to each other.
 * Keep the first actual daughter of equal native rank and interface,
 * including its evidence and token positions, without rewriting it. */
function retainedSitePrefix(sign: HpsgSign, next: HpsgSign, proof: ClosedActionMembership,
  ranks: WeakMap<HpsgSign, HpsgSign[]>): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const site = valence.site!, actions = valence.instructionActions;
  const owner = site.actionOwner && selectedActionOrigin(site.actionOwner);
  const { route, method } = head;
  if (sign.type !== "coordination-phrase" || sign.prohibitedAlternative || sign.ownedScheduleDaughterStart !== undefined ||
      !owner || !site.range || !site.coding?.code || site.source !== "text" || site.attachmentClass !== "procedure" ||
      site.administrationOwner || site.preparationHeads?.length || site.coordination || site.destination ||
      site.restrictions?.length || site.treatmentLocus || site.spatialRelation || site.locativeGovernor ||
      site.nominalRange || site.distributive || site.lateralComplement || site.lateralComplementRequired ||
      site.locationOnly || site.administrationTargetCount || sign.warnings?.length ||
      sign.selectedScheduleDaughters?.length || nonlocal?.scopeRequirements?.length || head.dose || head.schedule ||
      valence.temporal || valence.opaqueInstruction || valence.prn || valence.instructionAmounts?.length ||
      valence.instructionReferences?.length || valence.instructionConditionAntecedents?.length ||
      valence.instructionCondition || valence.instructionWithholding?.length || cont.eventSelections?.length ||
      cont.clinicalAdjunct || cont.scopedAdministrations?.length || !actions || actions.length < 2 ||
      actions.length >= proof.members.length || valence.instructionCoordinations?.length !== actions.length - 1 ||
      sign.consumedTokenIndices.length !== sign.span.end || method && (!method.procedureHead ||
        method.sourceRanges || method.actionOwner || !selectedActionOwnsMethod(site.actionOwner!, method)) ||
      route && (route.code !== site.routeHint || !route.sourceRange || route.productFormKey || route.sourceRanges)) return false;
  const marker = next.synsem.cont.coordinationMarker, separator = proof.separators[actions.length - 1];
  if (!marker?.sourceRange || marker.implicit || !separator?.sourceRange ||
      marker.sourceRange.start !== separator.sourceRange.start || marker.sourceRange.end !== separator.sourceRange.end ||
      marker.coordination !== separator.coordination || next.synsem.valence.instructionActions?.length ||
      sign.synsem.cont.coordinationMarker) return false;
  const range = site.range;
  if (!owner.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span?.start === range.start &&
      arg.span.end === range.end && equalStructuredValues(arg.coding, site.coding))) return false;
  if (!ownsSignedMembers(actions, valence.instructionCoordinations, proof) ||
      !actions.some(frame => selectedActionOrigin(frame) === owner)) return false;
  const via = route?.sourceRange;
  const priorSite = via && via.end <= range.start;
  if (via && (priorSite ? !actions.some(action => action.args.some(arg =>
      arg.role === AdviceArgumentRole.Site && arg.span?.start === via.start && arg.span.end === via.end &&
      equalStructuredValues(arg.coding, site.coding))) : via.start !== range.start || via.end !== range.end)) return false;
  // Every projected Site token must belong to one of these selected
  // arguments. A separate source position keeps the full derivation.
  if (!sign.siteTokenIndices?.length) return false;
  for (const index of sign.siteTokenIndices) {
    const token = sign.tokens[index];
    if (!token || token.index !== index ||
        !(token.sourceStart >= range.start && token.sourceEnd <= range.end) &&
        !(via && token.sourceStart >= via.start && token.sourceEnd <= via.end)) return false;
  }
  const row = ranks.get(next);
  if (!row) { ranks.set(next, [sign]); return false; }
  const width = (source?: TextRange) => source && source.end - source.start;
  const observed = (s: HpsgSynsem) => {
    const { head: h, valence: { site: target, ...v }, ...rest } = s;
    const {actionOwner, range, lookupRequest, ...position} = target!;
    return { rest, position, range: width(range), predicate: selectedActionOrigin(actionOwner!).predicate,
      lookup: lookupRequest && { ...lookupRequest, range: width(lookupRequest.range) }, valence: v,
      head: { ...h, method: h.method && { ...h.method, sourceRange: width(h.method.sourceRange) },
        route: h.route && { ...h.route, sourceRange: width(h.route.sourceRange) } }};
  };
  for (const other of row) {
    if (other === sign) return false;
    if (sign.score !== other.score || sign.evidence.length !== other.evidence.length ||
        sign.siteTokenIndices.length !== other.siteTokenIndices!.length) continue;
    const target = other.synsem.valence.site!, source = other.synsem.head.route?.sourceRange;
    if (target.coding?.code === site.coding.code && (source && source.end <= target.range!.start) === priorSite &&
        equalStructuredValues(observed(other.synsem), observed(sign.synsem))) return true;
  }
  row.push(sign);
  return false;
}

function redundantSignedRightTransport(left: HpsgSign, right: HpsgSign, proof: ClosedActionMembership): boolean {
  const l = left.synsem, r = right.synsem, leftActions = l.valence.instructionActions;
  const rightActions = r.valence.instructionActions;
  const marker = r.cont.coordinationMarker;
  if (!marker?.sourceRange || marker.implicit || l.cont.coordinationMarker ||
      !leftActions?.length || rightActions?.length !== 1 ||
      l.head.dose || r.head.dose || l.head.schedule || r.head.schedule ||
      l.nonlocal?.scopeRequirements?.length || r.nonlocal?.scopeRequirements?.length ||
      l.valence.instructionCondition || r.valence.instructionCondition) return false;
  const at = leftActions.length - 1, edge = proof.separators[at];
  if (!edge?.sourceRange || edge.coordination !== marker.coordination ||
      edge.sourceRange.start !== marker.sourceRange.start || edge.sourceRange.end !== marker.sourceRange.end ||
      marker.sourceRange.start !== right.tokens[0]?.sourceStart) return false;
  const a = leftActions[at], b = rightActions[0], x = proof.members[at], y = proof.members[at + 1];
  if (!x || !y || selectedActionOrigin(a) !== selectedActionOrigin(x) || selectedActionOrigin(b) !== selectedActionOrigin(y) ||
      a.span.end !== x.span.end || b.span.end !== y.span.end ||
      a.polarity !== proof.polarity || b.polarity || b.modality ||
      !selectedDirectiveClosure(left).closed || !selectedDirectiveClosure(right).closed) return false;
  // The viable lexical proof has both same-numbered owner occurrences,
  // the one explicit marker, and no path that substitutes another Action.
  // It may instead travel on the selected prefix before adding its finite
  // right head; the coordinate Action/edge graph is the same native object.
  return true;
}

function closedUniformCoordinationTail(left: HpsgSign, right: HpsgSign): boolean {
  const l = left.synsem, r = right.synsem, marker = l.cont.coordinationMarker ?? r.cont.coordinationMarker;
  if (!marker || marker.implicit || !marker.sourceRange || l.cont.coordinationMarker && r.cont.coordinationMarker ||
      marker.coordination !== "conjunction" && marker.coordination !== "disjunction" ||
      left.span.end !== right.span.start || !l.valence.instructionActions?.length || !r.valence.instructionActions?.length ||
      l.head.dose || r.head.dose || l.head.schedule || r.head.schedule ||
      l.valence.instructionCondition || r.valence.instructionCondition ||
      l.valence.instructionConditionAntecedents?.length || r.valence.instructionConditionAntecedents?.length ||
      l.valence.instructionReferences?.length || r.valence.instructionReferences?.length ||
      l.cont.guard || r.cont.guard || l.cont.clinicalAdjunct || r.cont.clinicalAdjunct ||
      l.nonlocal?.scopeRequirements?.length || r.nonlocal?.scopeRequirements?.length) return false;
  const inheritedOwner = l.valence.instructionActions[0];
  if (inheritedOwner.polarity !== AdvicePolarity.Negate ||
      !l.valence.instructionDirectives?.some(d => !d.dependent && d.explicit &&
        selectedActionOrigin(d.frame) === selectedActionOrigin(inheritedOwner)) ||
      l.valence.instructionActions.some(frame => frame.polarity !== AdvicePolarity.Negate) ||
      r.valence.instructionActions.some(frame => frame.polarity || frame.modality) ||
      r.valence.instructionDirectives?.some(d => d.explicit || d.dependent)) return false;
  const actions = r.valence.instructionActions, edges = r.valence.instructionCoordinations;
  if (actions.length < 2 || edges?.length !== actions.length - 1 ||
      !selectedDirectiveClosure(left).closed || !selectedDirectiveClosure(right).closed) return false;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    if (edge.implicit || edge.coordination !== marker.coordination ||
        selectedActionOrigin(edge.left) !== selectedActionOrigin(actions[i]) ||
        selectedActionOrigin(edge.right) !== selectedActionOrigin(actions[i+1]) ||
        actions[i].span.end > edge.sourceRange.start || edge.sourceRange.end > actions[i+1].span.start) return false;
  }
  for (const event of r.cont.eventSelections ?? []) {
    if (!event.owner || event.timing || !actions.some(action => selectedActionOrigin(action) === selectedActionOrigin(event.owner!)) ||
        event.daughters.some(daughter => daughter.nominal.action || daughter.nominal.actionSynsem)) return false;
  }
  return true;
}

/** In source order two complete Day/Time positions interleave unless
 * one axis agrees. A daypart or meal can still refine a Clock. Open
 * positions keep the full local compatibility test. */
function positionDaughterRelation(context: HpsgClauseContext): HpsgDaughterRelation | undefined {
  for (let i = 1; i < context.limit; i++)
    if (!(context.tokens[i - 1].sourceEnd <= context.tokens[i].sourceStart)) return;

  const values = new Map<string, object>();
  function key(value: string) {
    let k = values.get(value);
    if (!k) values.set(value, k = {});
    return k;
  }
  function project(sign: HpsgSign) {
    if (!sign.synsem.head.schedule && !sign.synsem.cont.coordinationMarker ||
        sign.selectedScheduleDaughters?.length || sign.span.start < 0 || sign.span.end > context.limit ||
        sign.span.start >= sign.span.end || sign.consumedTokenIndices.length > sign.span.end - sign.span.start) return;
    // A fixed overt marker cannot discharge another marker in a
    // disjoint interval. A missing projection can still consume it.
    if (fixedMarkerOperand(context, sign)) return 0;
    const position = positionAgreement.project(sign);
    if (position && Math.min(position.firstDay, position.firstTime) >= context.tokens[sign.span.start].sourceStart &&
        Math.max(position.lastDay, position.lastTime) < context.tokens[sign.span.end - 1].sourceEnd) return position;
  }
  type Position = NonNullable<ReturnType<typeof positionAgreement.project>>;
  return {
    left: project,
    right: project,
    keys(term, left, emit) {
      if (term === 0) { emit(left ? 5 : 6); return; }
      const p = term as Position;
      // Channels 5 and 6 bind a marker to a position. A partial position
      // meets either position on its sister's side.
      emit(left ? 6 : 5);
      emit(left ? 1 : 2);
      if (!p.day || !p.time) { emit(left ? 2 : 1); return; }
      if (p.day !== true) emit(key(p.day));
      if (p.time !== true) emit(key(p.time));
      // A pair involving a named Event may have a refinement reading.
      emit(left ? 3 : 4);
      if (p.event) emit(left ? 4 : 3);
    },
    admits(left, right) {
      if (left === 0 || right === 0) return left !== right;
      return !positionAgreement.incompatible(left as Position, right as Position);
    }
  };
}

/** A locative with a selected calendar governor cannot take a
 * right daughter before joining its Action. Its weekday may carry
 * the connector but cannot take the next withholding or warning. */
const enum CalendarArgument { Site, Time }
function selectedCalendarArgument(bounds: ReadonlyMap<number, number>, sign: HpsgSign): CalendarArgument | undefined {
  const start = bounds.get(sign.span.end);
  if (start === undefined || sign.span.start < start) return;
  const { valence, head } = sign.synsem;
  if (valence.instructionActions?.length || head.method || head.dose) return;
  if (valence.site) return CalendarArgument.Site;
  if (valence.temporal?.constraints?.length) return CalendarArgument.Time;
}

function takesCalendarArgument(right: HpsgSign): boolean {
  return !right.synsem.valence.instructionWithholding?.length && !linkedWarning(right);
}

function calendarArgumentRelation(bounds: ReadonlyMap<number, number>): HpsgDaughterRelation {
  const enum Successor { Command, Local }
  return {
    left(sign) {
      // Coordinated indications have a separate production before
      // ordinary adjacency and retain both local readings.
      if (sign.type !== "prn-sign" && sign.type !== "medication-guard-phrase")
        return selectedCalendarArgument(bounds, sign);
    },
    right(sign) {
      if (bounds.has(sign.span.start)) return takesCalendarArgument(sign) ? Successor.Local : Successor.Command;
    },
    keys(role, left, emit) {
      if (left ? role === CalendarArgument.Time : role === Successor.Local) emit(0);
    },
    admits: (left, right) => left === CalendarArgument.Time && right === Successor.Local
  };
}

const UNIFY_ADJACENT: HpsgNativePhraseRule<HpsgClauseContext> = {
  daughterPorts(context) {
    // Membership in an exterior source domain can distinguish signs
    // with equal structural values. Preserve the identities queried by
    // those equations, including reentrancy across a later split.
    const source = new Map<object, number>();
    function origin(value?: object) {
      if (!value) return 0;
      let id = source.get(value);
      if (!id) source.set(value, id = source.size + 1);
      return id;
    }
    const cache = context.clinicalCache;
    return nativeDaughterPorts((sign, left) => {
      const { head, cont, valence } = sign.synsem;
      const observed = adjacentEvidence(sign, left, !!context.options?.routeMap);
      const ports: number[] = [];
      if (left && cache.crossesSelectedTime) {
        ports.push(origin(head.dose));
        for (const event of cont.eventSelections ?? []) ports.push(origin(event.source), origin(event.daughters));
      }
      if (left && cache.measuredOpening) ports.push(origin(head.dose), origin(head.method));
      if (cache.measuredLocatives) ports.push(origin(head.dose), origin(valence.site?.range));
      if (left && sign.type === "event-complement-phrase" && cache.dependentEventObjects) {
        const event = cont.eventSelections?.[0];
        ports.push(event?.instruction === valence.instructions?.[0] ? 1 : 0);
      }
      if (cache.preparationDestinations) ports.push(origin(left ? head.dose?.actionBinding :
        cache.preparationDestinations.get(sign)));
      if (cache.temporalEndpoints) ports.push(origin(valence.instructionActions?.[0]), origin(cont.coordinationMarker?.sourceRange));
      if (left && cache.localProcedureArguments) {
        for (const event of cont.eventSelections ?? []) ports.push(origin(event));
        for (const marker of cont.instructionRelationMarkers ?? []) ports.push(origin(marker));
      }
      return [observed, ports, !!(left && cache.leftDependentFragments?.has(sign)),
        !!cache.boundTemporalFragments?.has(sign), !!cache.localProcedureSites?.has(sign),
        !!(left && cache.preparationDestinations?.has(sign))];
    }, true);
  },
  daughterRelation(context) {
    const position = positionDaughterRelation(context);
    const relations: [HpsgDaughterJoin, ...HpsgDaughterRelation[]] = [constructionDaughterJoin("adjacent", position ? context.tokens : undefined, context.tokens)];
    const directive = directiveDaughterRelation(context);
    const schedule = scheduleDaughterRelation(context);
    if (directive) relations.push(directive);
    if (schedule) relations.push(schedule);
    if (directive && schedule) relations.push(amountDaughterRelation(), {
      left: sign => fixedCoordinationSource(sign, true), right: sign => fixedCoordinationSource(sign, false),
      keys(source, _, emit) { emit(source); },
      admits: (left, right) => left === right
    });
    if (position) relations.push(position, eventPositionRelation(context), measuredIndicationRelation(context.tokens));
    if (directive && schedule) relations.push(measuredSequenceRelation());
    if (context.clinicalCache.measuredInterval) relations.push(context.clinicalCache.measuredInterval);
    if (context.clinicalCache.calendarArguments)
      relations.push(calendarArgumentRelation(context.clinicalCache.calendarArguments));
    return relations;
  },
  id: "hpsg.phrase.unify-adjacent",
  admission: "join",
  dominated(context, left, right, accept) {
    const paths = context.clinicalCache.scheduleConstituents;
    if (this !== UNIFY_ADJACENT || !paths || paths.accept !== accept ||
        !paths.occupied(left.span.start, right.span.end)) return false;
    // A more specific Event can qualify a broad one. Keep that
    // operation and the exact schema's preference for a specific head.
    const a = left.synsem.head.schedule?.when, b = right.synsem.head.schedule?.when;
    if (a?.length === 1 && b?.length === 1 &&
        (qualifiesDaypartEvent(a[0], b[0]) || qualifiesDaypartEvent(b[0], a[0]))) return false;
    const choice = selectHpsgConstruction(left, right);
    return choice?.construction.operation === "unify" &&
      (choice.motherType === "clause-sign" || choice.motherType === "head-marker-phrase") &&
      paths.dominated(left, right, choice.motherType, true);
  },
  outside(context, byStart) {
    if (context.clinicalCache.closedProcedureCover || !canPlanNativeUnification(context.deps)) return;
    const { ends, separateHeads } = requiredArgumentEnds(byStart, context.limit);
    // Every closed analysis in a contiguous chart has a lexical
    // path on both exterior sides of each daughter. The forward pass
    // has already marked reachable starts, including zero valence.
    if (ends[context.limit] === undefined) return;
    // An external selector can still govern a coordinated argument.
    // A condition may follow the coordination, and a timed Activity
    // can take the next head as a second nominal under the same Time.
    // Keep all orders until those dependencies have been resolved.
    if (context.clinicalCache.localProcedureArguments) {
      for (const entries of byStart) {
        if (!entries) continue;
        for (const { sign } of entries) {
          if (!sign) continue;
          const { valence, cont, nonlocal } = sign.synsem;
          if (sign.type === "guard-marker-sign" || valence.instructionCondition ||
              cont.condition || cont.clinicalAdjunct?.condition || nonlocal?.scopeRequirements?.length ||
              cont.eventSelections?.some(event => event.timing && !event.owner)) {
            context.clinicalCache.localProcedureArguments = undefined;
            break;
          }
        }
        if (!context.clinicalCache.localProcedureArguments) break;
      }
    }
    const local = context.clinicalCache.localProcedureArguments;
    // A bare Material or Substance needs a lexical governor. A
    // non-article modifier may build another such nominal, but cannot
    // by itself license general adjacency. Preserve every Event or
    // qualified meal continuation and all dedicated nominal joins.
    const nominalOnly = 2;
    const suffix = new Uint8Array(context.limit + 1);
    suffix[context.limit] = 1;
    for (let start = context.limit - 1; start >= 0; start--) {
      const entries = byStart[start];
      if (!entries) continue;
      for (const { sign } of entries) if (sign && suffix[sign.span.end]) {
        const syntax = sign.synsem.cont.eventSyntax;
        if (syntax?.kind === "modifier" && !syntax.article &&
              !possibleMealNominal(byStart, sign.span.end) ||
            syntax?.kind === "nominal" && !syntax.nominal.event && !syntax.nominal.temporalActivity &&
            (syntax.nominal.kind === "substance" || syntax.nominal.kind === "material")) {
          suffix[start] = nominalOnly;
          continue;
        }
        suffix[start] = 1;
        break;
      }
    }
    const guard = frontedGuardEnd(byStart);
    const delimiter = guard && guardDelimiterEnd(byStart, guard);
    // A later measured administration may still license the larger
    // condition target. Keep the unrestricted order up to its boundary.
    let lastDose = 0;
    if (guard) for (const entries of byStart) {
      if (!entries) continue;
      for (const { sign } of entries) if (sign?.synsem.head.dose && sign.span.end > lastDose)
        lastDose = sign.span.end;
    }
    const temporal = guard && !lastDose ? openTemporalEndpoints(byStart, ends) : undefined;
    const pending = context.clinicalCache.pendingTemporalFragments;
    const closing = outsideBindings(context, byStart, true);
    const activity = !guard && selectedProcedureActivities(context, byStart);
    const transfer = !!closing && !!context.clinicalCache.preparationDestinations;
    // Use the same ordered daughter proof wherever distinct lexical
    // heads can meet. A changed selection is an indivisible new operand.
    // Nonlocal guards and transfers keep their original obligations.
    if (!context.clinicalCache.measuredOpening && (separateHeads || local || guard || transfer))
      context.clinicalCache.selectedProcedureRuns = {
        selected: new Map(), terminalSites: !guard && transfer,
        preserveHead: !(local || guard || transfer)
      };
    const interior = !guard && procedureInteriors(context, byStart);
    if (interior) context.clinicalCache.procedureInterior = interior;
    const cadence = !guard && scheduledSuccessor(context, byStart);
    const endpoint = local && coordinatedEndpoint(context, byStart);
    for (let i = 1; i < context.limit; i++) {
      if (!pending && !guard && !closing && !activity && !interior && !cadence && !endpoint &&
          ends[i] !== undefined && suffix[i] === 1 && ends[i] <= context.tokens[i].sourceStart) continue;
      return (left, right) => {
        if (pending && (left.synsem.valence.patientInstruction && witnessedWorkflow(context, left) ||
            right.synsem.valence.patientInstruction && witnessedWorkflow(context, right))) return false;
        if (suffix[right.span.end] === nominalOnly) return false;
        if (closing && !closing(left, right)) return false;
        if (activity && activity(left, right)) return false;
        if (right.synsem.cont.eventSelections?.length && left.synsem.valence.instructionActions?.length &&
            detachedActivityPair(context, left, right)) return false;
        if (interior && !interior(left, right)) return false;
        if (cadence && !cadence(left, right)) return false;
        if (endpoint && !endpoint(left, right)) return false;
        if (guard && right.span.end >= lastDose && right.synsem.cont.scopedAdministrations?.length &&
            (left.span.start === guard || left.span.start === delimiter ||
              left.span.start > delimiter && temporal?.[left.span.start] === 1) &&
            independentGuardedTarget(left, right, left.span.start === guard || left.span.start === delimiter)) return false;
        if (right.synsem.cont.instructionRelationMarkers?.length &&
            left.synsem.valence.instructionCondition?.predicate && incompleteGuardTarget(right)) return false;
        if (guard && left.span.start > delimiter && right.span.end >= lastDose &&
            right.synsem.cont.scopedAdministrations?.length && detachedGuardArgument(left, right)) return false;
        if (guard && !lastDose && left.synsem.valence.instructionCondition?.predicate &&
            completeNominalInstruction(right, byStart)) return false;
        const extent = ends[left.span.start];
        if (extent === undefined || !suffix[right.span.end] ||
            local && pendingLocalArgument(context, left, right)) return false;
        // A selected Event can itself complete the preceding argument.
        // Its guarded continuation may then attach before the Event joins
        // the measured head. The next predicate cannot exclude that order.
        if (right.synsem.cont.scopedAdministrations?.length && left.synsem.cont.eventSelections?.some(event =>
            event.representation === "schedule" && event.source.start < extent && event.source.end >= extent))
          return true;
        return extent <= left.tokens[0].sourceStart ||
          !(independentHeadBeyond(right, extent) || independentHeadBeyond(left, extent));
      };
    }
    if (local) return (left, right) => !pendingLocalArgument(context, left, right);
  },
  daughterKeys: [{ left: unifyAdjacentDaughter, right: unifyAdjacentDaughter }],
  combine(context, left, right, acceptMother, deduction) {
    if (right.type === "head-marker-phrase" && (left.type === "prn-sign" || left.type === "medication-guard-phrase")) {
      const indication = coordinatedIndication(context, left, right);
      if (indication) return indication;
    }
    if (right.synsem.valence.instructionCondition && left.synsem.valence.instructionActions?.length &&
        crossesGuardedAction(context, left, right)) return undefined;
    // A declared compound route owns its complete lexical span in every
    // invocation of this production, including direct constituent joins.
    // Retain independently scoped and genuinely competing readings.
    if (left.synsem.head.route && right.synsem.head.route && context.options?.routeMap) {
      const routes = context.clinicalCache.routeLookahead;
      if (routes && configuredRouteCoveringSplit(routes, left, right)) return undefined;
    }
    if (context.clinicalCache.crossesSelectedTime?.(left, right) ||
        context.clinicalCache.hasPendingCalendar && crossesPendingCalendar(left, right)) return;
    // A live negative selector licenses two native scopes. Do not
    // normalize its Method away or require only the left marker path.
    const proof = closedCoordinations.get(context);
    const cutPlan = proof?.membership.directiveBody ? undefined : proof;
    if (cutPlan && (left.span.start === 0 || left.span.start === cutPlan.membership.entry) && redundantSignedRightTransport(left, right, cutPlan.membership))
      return undefined;
    if (cutPlan && left.span.start && cutPlan.targets[left.span.start] < right.span.end &&
        cutPlan.cuts[right.span.end] > cutPlan.cuts[left.span.start] + 1)
      return undefined;
    // The associativity witness: the actual native coordinators
    // of a closed unmeasured action list all have the incoming relation.
    // Keep nonlocal scope, schedule, references and selected Event binding
    // on the unrestricted path. No text-based connector shortcut.
    if (cutPlan && left.span.start === 0 && closedUniformCoordinationTail(left, right))
      return undefined;
    const indication = context.clinicalCache.indicationSuccessor;
    if (indication && crossesProcedureIndication(left, right, indication)) return undefined;

    if (context.clinicalCache.measuredOpening?.(left, right)) return undefined;
    if (context.clinicalCache.measuredLocatives && right.synsem.head.schedule &&
        !right.synsem.valence.instructionActions?.length && !right.synsem.cont.eventSyntax &&
        !right.synsem.cont.condition && !right.synsem.cont.utterance &&
        (left.type === "site-sign" || left.type === "head-marker-phrase") &&
        measuredSiteInterior(context, left)) return undefined;
    const successor = context.clinicalCache.argumentSuccessors?.get(left.span.start);
    if (successor?.localEnd !== undefined && right.span.end > successor.localEnd) return undefined;
    if (successor && right.synsem.valence.instructionActions?.length) {
      const extent = successor.extent;
      const pending = !extent || right.span.end < extent.end ? successor.origin :
        extent.cadence && right.span.end >= extent.cadence.start && right.span.end < extent.cadence.end
          ? extent.cadence.origin : undefined;
      if (pending) for (const head of selectedDirectiveClosure(right).heads)
        if (selectedActionOrigin(head.frame) === pending) return undefined;
    }
    const bounds = context.clinicalCache.calendarArguments;
    if (bounds) {
      const argument = selectedCalendarArgument(bounds, left);
      if (argument === CalendarArgument.Site ||
          argument === CalendarArgument.Time && !takesCalendarArgument(right)) return;
    }
    // A trailing duration in a measured period belongs to that
    // period. The next header starts a new administration.
    if (context.clinicalCache.periodSeries?.kind && right.synsem.valence.temporal?.periodHeader &&
        context.clinicalCache.periodSeries.starts.has(right.span.start) &&
        left.synsem.valence.temporal?.durations?.length && !left.synsem.head.dose &&
        !left.synsem.head.method) return undefined;
    if (leftDependentProcedure(context, left) ||
        context.clinicalCache.boundTemporalFragments?.has(right) ||
        right.type === "site-sign" && context.clinicalCache.localProcedureSites?.has(right)) return undefined;
    // Preserve the explicit Site reading on its preparation. The nominal
    // cannot combine forward into an unrelated following procedure or be
    // consumed by the Amount alone before its actual governor is present.
    if (left.type === "site-sign" && context.clinicalCache.preparationDestinations?.has(left) &&
        right.type !== "connector-sign") return undefined;
    if (right.type === "site-sign") {
      const owner = context.clinicalCache.preparationDestinations?.get(right);
      if (owner && left.synsem.head.dose?.actionBinding === owner &&
          !left.synsem.valence.instructionActions?.length) return undefined;
    }
    let table = context.clinicalCache.procedureSpans;
    if (table?.accept !== acceptMother) table = undefined;
    if (!table && acceptMother?.nativeInstructionRelations && left.type === "connector-sign" &&
        left.synsem.cont.instructionRelationMarkers?.[0].implicit &&
        right.type === "instruction-sign" && canPlanNativeUnification(context.deps)) {
      table = context.clinicalCache.procedureSpans = {
        accept: acceptMother, runs: new Map(), admitted: new Map(), tails: new Map(),
        // A chart that can delay a local series must use its original
        // lexical interface for the entire chart, even during replay.
        shareQualifiedEdges: !context.clinicalCache.closedProcedureCover,
        pending: acceptMother.resolvesLocalJoins && context.clinicalCache.closedProcedureCover ? [] : undefined
      };
    }
    const key = left.span.start * (context.limit + 1) + right.span.end;
    let selected = context.clinicalCache.selectedProcedureRuns;
    if (selected) {
      if (!selected.accept) selected.accept = acceptMother;
      if (!acceptMother || selected.accept !== acceptMother)
        selected = context.clinicalCache.selectedProcedureRuns = undefined;
      else if (admittedSelectedProcedure(selected, left, right)) return undefined;
    }
    if (table?.offered?.get(left)?.has(right) ||
        table?.pending && deferProcedurePair(table, left, right)) return undefined;
    const spans = table?.admitted.get(key);
    if (table && spans) {
      const a = procedureRun(table, left);
      if (a && (!a.tail || table.shareQualifiedEdges)) {
        const b = procedureRun(table, right);
        if (b && Boolean(a.lastMarker) !== Boolean(b.firstMarker))
          for (const run of spans) if (hasProcedureSpan(a, b, run)) return undefined;
      }
    }
    let temporal: ScheduleConstituents | undefined;
    if (acceptMother?.improvesKnown && !left.synsem.head.method && !right.synsem.head.method &&
        (left.synsem.head.schedule || right.synsem.head.schedule ||
         left.synsem.head.dose || right.synsem.head.dose || left.synsem.valence.site || right.synsem.valence.site) &&
        !left.synsem.valence.instructionActions?.length && !right.synsem.valence.instructionActions?.length &&
        canPlanNativeUnification(context.deps)) {
      temporal = context.clinicalCache.scheduleConstituents;
      if (temporal?.accept !== acceptMother)
        temporal = context.clinicalCache.scheduleConstituents = new ScheduleConstituents(acceptMother, context.limit);
    }
    const result = combineSigns(left, right, context.deps, "hpsg.phrase.unify-adjacent", acceptMother,
      left.span.start === 0 && right.span.end === context.limit ? context.limit : undefined, temporal, undefined,
      cutPlan && left.span.start === cutPlan.membership.entry
        ? value => closedActionProgramHead(value, cutPlan.membership) : undefined,
      deduction?.meaning ?? deduction, deduction && (context.clinicalCache.unificationFacts ??= new WeakMap()));
    if (result && selected) recordSelectedProcedure(selected, left, right, result);
    if (result && context.clinicalCache.localProcedureArguments) recordLocalArguments(context, left, right, result);
    if (table && result && (result.type === "head-marker-phrase" || result.type === "procedure-sequence-phrase")) {
      const run = procedureRun(table, result);
      if (run) {
        if (spans) spans.push(run);
        else table.admitted.set(key, [run]);
      }
    }
    return result;
  }
};
const UTTERANCE_RULE = { ...utterancePhraseRule(), outside: outsideBindings };
const MARKED_ADJUNCT_RULE = markedAdjunctRule();
const PHRASE_RULES: ClauseGrammar["phraseRules"] = [MARKED_ADJUNCT_RULE, UTTERANCE_RULE, UNIFY_ADJACENT,
  MAXIMUM_BOUND_PHRASE_RULE, EVENT_CONSTITUENT_PHRASE_RULE, NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE,
  SELECTED_AMOUNT_DAUGHTER_RULE, SELECTED_SCHEDULE_DAUGHTER_RULE, MEASURED_PRODUCT_SITE_RULE,
  CONDITION_FRAGMENT_RULE, PARTIAL_CLAUSE_RULE];
const BASE_GRAMMAR: ClauseGrammar = {
  lexicalRules: [CONDITION_RULE, ...BOUND_LEXICAL_RULES],
  phraseRules: PHRASE_RULES
};

// The Duration nominal requires its actual signed head on either reading.
// Keep the existing Event and Site restrictions of the ordinary grammar.
function durationGrammar(admit: (sign: HpsgSign) => boolean): ClauseGrammar {
  const general = (sign: HpsgSign) => sign.type !== "procedure-duration-sign" && admit(sign);
  return {
    lexicalRules: BASE_GRAMMAR.lexicalRules,
    phraseRules: [...PHRASE_RULES.map(rule => rule === UNIFY_ADJACENT ?
      { ...rule, daughterKeys: [{ left: general, right: general }] } : rule),
      PROCEDURE_DURATION_RULE]
  };
}
const ELAPSED_GRAMMAR = durationGrammar(generalConstructionDaughter);
const DURATION_GRAMMAR = durationGrammar(unifyAdjacentDaughter);

export function parseHpsgClause(context: HpsgClauseContext): HpsgSign | undefined {
  const result = parseHpsgChart(context, buildGrammar(context), {
    limit: context.limit, bestOnly: true,
    preferWholeActionProgram: !context.options?.siteCodeMap && canPlanNativeUnification(context.deps)
  }, lexicalClosure, true);
  // The admission callback closes over this chart. Its witnesses have no
  // lifetime in projection or a later chart on the same lexical context.
  if (context.clinicalCache.measuredEntrance !== undefined) context.clinicalCache.measuredEntrance = undefined;
  if (context.clinicalCache.indicationSuccessor) context.clinicalCache.indicationSuccessor = undefined;
  if (context.clinicalCache.coveredTransfer) context.clinicalCache.coveredTransfer = undefined;
  if (context.clinicalCache.measuredJoins) context.clinicalCache.measuredJoins = undefined;
  if (context.clinicalCache.crossesSelectedTime) context.clinicalCache.crossesSelectedTime = undefined;
  if (context.clinicalCache.measuredOpening) context.clinicalCache.measuredOpening = undefined;
  if (context.clinicalCache.measuredInterval) context.clinicalCache.measuredInterval = undefined;
  if (context.clinicalCache.measuredLocatives) context.clinicalCache.measuredLocatives = undefined;
  if (context.clinicalCache.eventDaughters) context.clinicalCache.eventDaughters = undefined;
  if (context.clinicalCache.accompanimentCounts) context.clinicalCache.accompanimentCounts = undefined;
  if (context.clinicalCache.procedureSpans) context.clinicalCache.procedureSpans = undefined;
  if (context.clinicalCache.procedureInterior) context.clinicalCache.procedureInterior = undefined;
  if (context.clinicalCache.selectedProcedureRuns) context.clinicalCache.selectedProcedureRuns = undefined;
  if (context.clinicalCache.localProcedureArguments) context.clinicalCache.localProcedureArguments = undefined;
  if (context.clinicalCache.temporalEndpoints) context.clinicalCache.temporalEndpoints = undefined;
  if (context.clinicalCache.closedProcedureCover) context.clinicalCache.closedProcedureCover = undefined;
  const best = result.best;
  // Every selected fragment, including a licensed discontinuous daughter,
  // is already a chart mother. Projection never assembles another reading.
  const selected = best && !best.synsem.nonlocal?.scopeRequirements?.length &&
    (hasUsefulAnalysis(best) || hasClinicalAdjunctAnalysis(best))
    ? selectClauseDurationValence(best) : undefined;
  const defaults = selected?.synsem.cont.utterance ? selectUtteranceDefaults(selected, context.options)
    : selectHpsgClauseDefaults(selected, context.options);
  if (!defaults) return undefined;
  const synsem = defaults.synsem;
  const cover = synsem === defaults.synsem ? defaults : { ...defaults, synsem, fs: {
    ...defaults.fs, features: { ...defaults.fs.features, SYNSEM: synsemFeatureStructure(synsem) }
  } };
  if (!hasUsefulAnalysis(cover)) return undefined;
  if (context.project && !cover.synsem.cont.utterance) {
    projectHpsgSignToState(cover, context.state, context.tokens, context.deps);
  }
  return cover;
}
