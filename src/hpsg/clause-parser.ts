import { hasAdviceArgumentFacts } from "../advice";
import { getMedicationInstructionAction } from "../instruction-action-terminology";
import { definitionCanRepresentPrimaryAdministration } from "../instruction-action-parser";
import { hasOpenInstructionDirective } from "./action-directives";
import { adviceNominalLexicalRule } from "./rules/advice-nominal-rules";
import { hasOpenInstructionRelation } from "./instruction-relations";
import { doseBindingAcceptsMethod, hasOpenActionDose, intrinsicActionDirective, selectedActionOrigin } from "./action-binding";
import { selectedDoseArgumentBinding } from "./rules/core-rules";
import { selectHpsgClauseDefaults } from "./defaults";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { inferMedicationLocale } from "../locale-detection";
import { parseHpsgChart } from "./chart";
import { eventConstituentLexicalRule, EVENT_CONSTITUENT_PHRASE_RULE, lexicalSubstanceClosure } from "./event-constituents";
import { projectHpsgSignToState } from "./projection";
import { selectClauseDurationValence } from "./duration-valence";
import { eventTimingExpressionAt } from "../event-timing-expression";
import { doseAllocationForTargets } from "../body-site-target";
import { HpsgGrammar, lexicalSign, HpsgLexicalRule, HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";
import { combineSignFeatureStructures, signFeatureStructure, synsemFeatureStructure } from "./feature-structure";
import { combineSigns, generalConstructionDaughter } from "./unification";
import { generalEventOperandClosed } from "./constructions";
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
  durationNominalAt, weekdayNominalAt,
  timingLexicalRule
} from "./rules/timing-rules";
import { prnLexicalRule, symptomAdjustmentLexicalRule, symptomOnsetPrnRule } from "./rules/prn-rules";
import {
  instructionLexicalRule,
  negativeSiteEllipsisLexicalRule,
  NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE, PROCEDURE_DURATION_RULE,
  proceduralActionLexicalRule
} from "./rules/instruction-rules";
import {
  calendarExclusionLexicalRule,
  weekdayComplementReferenceLexicalRule,
  containsCalendarExclusionSourceCue,
  conditionLexicalRule,
  selectedWithholdingDaughter
} from "./rules/condition-rules";
import { prepareInstructionCandidates } from "./procedural-context";
import { bareSiteLexicalRule, siteLexicalRule } from "./rules/site-rules";
import {
  connectorLexicalRule,
  configuredRouteCoveringSplit,
  directiveMarkerLexicalRule,
  phaseAdjustmentLexicalRule,
  doseLexicalRule,
  mealPatternLexicalRule,
  perTargetCountDoseRule,
  fillerLexicalRule,
  methodLexicalRule,
  productLexicalRule,
  routeLexicalRule
} from "./rules/core-rules";
import { HpsgClauseContext, tokensAvailable } from "./rule-context";
import {
  PAIRED_DOSE_SCOPE_MARKERS, ACTION_SEQUENCE_MARKERS, CALENDAR_COMPLEMENT_DAY_MODIFIERS, coordinationConnectorKind,
  HARD_SEGMENT_BOUNDARY_TOKENS, NEGATIVE_ACTION_DIRECTIVE_LEADS, normalizeTokenLower
} from "./lexical-classes";
import { resolveActionRelationSurface, resolveActionRelationSurfaceByGrammarFeature } from "../relation-terminology";
import { TokenWordClass } from "../lexer/meaning";
import { LexKind } from "../lexer/token-types";
import { clinicalQuantityLexicalRule } from "./rules/clinical-quantity-rules";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame, AdvicePolarity, AdviceRelation, type TextRange } from "../types";
import { measuredActionNominalRule, MEASURED_PRODUCT_SITE_RULE } from "./rules/action-nominal-rules";
import { utterancePhraseRule, selectUtteranceDefaults } from "./utterance";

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
      const tokens = tokensAvailable(context, sign.span.end, marker.parts.length);
      if (!tokens || !marker.parts.every((part, index) => tokens[index].lower === part)) continue;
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
        // A prefixed and a bare lexical reading share the actual verb head,
        // but each licenses its own Amount. Keep those intrinsic alternatives
        // until the selected head/complement mother discharges one identity.
        let bareHead = false;
        for (const action of prepareInstructionCandidates(context).actions) {
          if (action.frame === binding.frame) continue;
          const candidate = intrinsicActionDirective(action.frame)?.head;
          if (!candidate || candidate.start !== head.start || candidate.end !== head.end) continue;
          if (!action.frame.args.length && action.frame.span.end === candidate.end &&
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
        if (bareHead && dose.unit && !binding.preparation && binding.argument.role === AdviceArgumentRole.Amount &&
            binding.frame.args.some(argument => argument.role === AdviceArgumentRole.Object &&
              argument.span && argument.span.start < first && argument.span.end === last &&
              !hasAdviceArgumentFacts(argument))) (independentAmounts ??= []).push(sign);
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
            const calendar = weekdayNominalAt({ tokens: temporal, options: context.options }, 0);
            if (!calendar || calendar.alternative || calendar.end !== temporal.length || !temporal.length) continue;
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
        if (head === original.head && valence === original.valence) return sign;
        const synsem = Object.assign({}, original, { head, valence });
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
  countFrequencyRule(),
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

function withConfiguredRouteOwnership(
  grammar: HpsgGrammar<HpsgClauseContext>
): HpsgGrammar<HpsgClauseContext> {
  return {
    ...grammar,
    phraseRules: grammar.phraseRules.map(rule => rule.id !== UNIFY_ADJACENT.id ? rule : {
      ...rule,
      combine(context, left, right, acceptMother) {
        // Two fragments of one configured route are not independently
        // authored mentions. The lexical compound supplies its complete code
        // and evidence regardless of which side has already taken a rate.
        const routes = context.clinicalCache.routeLookahead;
        if (routes && left.synsem.head.route && right.synsem.head.route &&
            configuredRouteCoveringSplit(routes, left, right)) return undefined;
        return rule.combine(context, left, right, acceptMother);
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
  const candidates = prepareInstructionCandidates(context);
  const base = candidates.governedElapsedNominals ? ELAPSED_GRAMMAR :
    candidates.hasDurationNominal ? DURATION_GRAMMAR : BASE_GRAMMAR;
  if (!hasMedicationGuardLead && !hasCalendarExclusion && !hasWeekdayComplement &&
      !context.options?.enableMealDashSyntax)
    return context.options?.routeMap ? withConfiguredRouteOwnership(base) : base;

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
  const grammar = { lexicalRules, phraseRules: base.phraseRules };
  return context.options?.routeMap ? withConfiguredRouteOwnership(grammar) : grammar;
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

const SELECTED_AMOUNT_DAUGHTER_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.selected-amount-daughter",
  left: "method-sign",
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
      // Ordinary adjacency already licenses the adjacent head/Amount pair.
      if (span && owner.span.end < span.start &&
          !spans.some(selected => selected.start === span.start && selected.end === span.end)) spans.push(span);
    }
    return spans;
  },
  combine(context, owner, daughter) {
    const dose = daughter.synsem.head.dose, binding = dose?.actionBinding;
    const source = binding?.argument.span;
    if (!binding || !source || !hasOpenActionDose(daughter.synsem) ||
        !doseBindingAcceptsMethod(dose, owner.synsem.head.method) ||
        owner.span.end > daughter.span.start ||
        daughter.tokens[0].sourceStart !== source.start ||
        daughter.tokens[daughter.tokens.length - 1].sourceEnd !== source.end) return undefined;
    const governor = selectedActionOrigin(binding.administration ?? binding.frame);
    if (!owner.synsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === governor))
      return undefined;
    // The governor and its exact Amount are the two selected daughters. Any
    // intervening nominal remains source evidence, not an inferred relation.
    return combineSigns(owner, daughter, context.deps, "hpsg.phrase.selected-amount-daughter");
  }
};

const SELECTED_SCHEDULE_DAUGHTER_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.selected-schedule-daughter",
  selectedDaughters(_context, owner) {
    return owner.selectedScheduleDaughters?.filter(slot =>
      !slot.tokenIndices.some(index => owner.consumedTokenIndices.indexOf(index) >= 0))
      .map(slot => slot.span) ?? [];
  },
  combine(context, owner, daughter) {
    const slots = owner.selectedScheduleDaughters;
    if (!slots?.length || owner.span.start > daughter.span.start ||
        daughter.span.end > owner.span.end ||
        daughter.consumedTokenIndices.some(index => owner.consumedTokenIndices.indexOf(index) >= 0))
      return undefined;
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

/** A complete authored fragment can retain an unfinished condition as opaque
 * source. The actual terminal delimiter closes an utterance, not a dose guard. */
const CONDITION_FRAGMENT_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.condition-fragment",
  right: "connector-sign",
  daughterKeys: [{ left: sign => Boolean(sign.synsem.valence.instructionCondition?.predicate) }],
  combine(context, condition, boundary) {
    const daughter = condition.synsem.valence.instructionCondition;
    const first = condition.tokens[0], last = condition.tokens[condition.tokens.length - 1];
    if (!daughter?.predicate || daughter.alternative || condition.span.start !== 0 ||
        boundary.span.end !== context.limit || boundary.tokens.length !== 1 ||
        !/^[,;:.!?]$/u.test(boundary.tokens[0].original) ||
        !first || !last || first.sourceStart !== daughter.sourceStart || last.sourceEnd !== daughter.sourceEnd ||
        Object.keys(condition.synsem.head).some(key => condition.synsem.head[key as keyof HpsgSign["synsem"]["head"]] !== undefined) ||
        condition.synsem.valence.instructionActions?.length || condition.synsem.cont.scopedAdministrations?.length)
      return undefined;
    const end = boundary.tokens[0].sourceEnd;
    const text = context.state.input.slice(daughter.sourceStart, end);
    const synsem: HpsgSign["synsem"] = { head: {}, valence: { instructions: [{ text,
      attachment: "independent", evidence: [{ rule: this.id, lexicalCategory: "instruction",
        spans: [{ start: daughter.sourceStart, end, text }] }] }] }, cont: {} };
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

const PARTIAL_CLAUSE_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.partial-clause",
  acrossUnparsed: true,
  combine(context, left, right) {
    // This discourse construction joins selected, scope-complete fragments in
    // source order. A token-disjoint but interleaved envelope is not a daughter.
    if (left.span.end > right.span.start || left.synsem.nonlocal?.scopeRequirements?.length ||
        right.synsem.nonlocal?.scopeRequirements?.length ||
        hasOpenActionDose(left.synsem) || hasOpenActionDose(right.synsem) ||
        hasOpenConstituentValence(left) || hasOpenConstituentValence(right) ||
        !(hasUsefulAnalysis(left) || hasClinicalAdjunctAnalysis(left)) ||
        !(hasUsefulAnalysis(right) || hasClinicalAdjunctAnalysis(right))) return undefined;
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


/**
 * An authored maximum selects an actual Quantity, optionally with FOR Duration.
 * Retain the unresolved bound without turning its quantity into an administration
 * dose, its duration into a course, or either daughter into an inferred rate.
 */
const MAXIMUM_BOUND_PHRASE_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.maximum-bound",
  daughterKeys: [{ left: sign => Boolean(sign.synsem.valence.maximumBound),
    right: sign => Boolean(sign.synsem.head.dose?.unit) }],
  combine(context, left, right) {
    const maximum = left.synsem.valence.maximumBound;
    const { head, valence } = right.synsem;
    const quantities = valence.temporal?.doseRanges;
    const durations = valence.temporal?.durations;
    if (!maximum || left.span.end !== right.span.start || !head.dose?.unit ||
        quantities?.length !== 1 || (durations?.length ?? 0) > 1 ||
        head.method || head.route || valence.site || valence.prn ||
        head.dose.clinicalQuantity && head.dose.clinicalQuantity.representation !== "dose" ||
        valence.instructions?.length || valence.instructionActions?.length) return undefined;
    const quantity = quantities[0];
    const duration = durations?.[0];
    const first = right.tokens[0];
    const last = right.tokens[right.tokens.length - 1];
    if (quantity.start !== first.sourceStart) return undefined;
    if (duration) {
      if (duration.kind !== "duration" || duration.relation !== AdviceRelation.For ||
          duration.sourceRange.end !== last.sourceEnd || quantity.end > duration.sourceRange.start ||
          context.state.input.slice(quantity.end, duration.sourceRange.start).trim()) return undefined;
    } else if (head.schedule || quantity.end !== last.sourceEnd) return undefined;
    const sourceRange = { start: maximum.sourceRange.start, end: duration?.sourceRange.end ?? quantity.end };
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

const UNIFY_ADJACENT: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.phrase.unify-adjacent",
  daughterKeys: [{ left: unifyAdjacentDaughter, right: unifyAdjacentDaughter }],
  combine: (context, left, right, acceptMother) =>
    combineSigns(left, right, context.deps, "hpsg.phrase.unify-adjacent", acceptMother,
      left.span.start === 0 && right.span.end === context.limit ? context.limit : undefined)
};
const PHRASE_RULES: HpsgPhraseRule<HpsgClauseContext>[] = [utterancePhraseRule(), UNIFY_ADJACENT,
  MAXIMUM_BOUND_PHRASE_RULE, EVENT_CONSTITUENT_PHRASE_RULE, NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE,
  SELECTED_AMOUNT_DAUGHTER_RULE, SELECTED_SCHEDULE_DAUGHTER_RULE, MEASURED_PRODUCT_SITE_RULE,
  CONDITION_FRAGMENT_RULE, PARTIAL_CLAUSE_RULE];
const BASE_GRAMMAR: HpsgGrammar<HpsgClauseContext> = {
  lexicalRules: [CONDITION_RULE, ...BOUND_LEXICAL_RULES],
  phraseRules: PHRASE_RULES
};

// The Duration nominal requires its actual signed head on either reading.
// Keep the existing Event and Site restrictions of the ordinary grammar.
function durationGrammar(admit: (sign: HpsgSign) => boolean): HpsgGrammar<HpsgClauseContext> {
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
    limit: context.limit
  }, lexicalSubstanceClosure, true);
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
