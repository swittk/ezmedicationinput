import { distinctPositionOffsets } from "./event-lexicon";
import { joinLocalizedTokens, localizedTimeArgument } from "../locale-realization";
import { getInstructionActionLocaleAdapter } from "../instruction-locale-providers";
import { selectedSpatialRelation } from "../body-site-spatial-wording";
import { mealInstructionWording } from "../selected-meal-instruction-wording";
import { selectedSiteCoordinationLabels, selectedSiteLabels } from "../selected-argument-wording";
import { localeKeys } from "../localization";
import type { renderOpaqueInstructionScope } from "../opaque-directive-wording";
import { preserveSelectedActionOrigin, selectedActionOrigin } from "../action-origin";
import { timingCodeForDailyFrequency } from "../timing-period";
import { containingRanges } from "./source-ranges";
import { guardEvidenceBounds } from "./guard-support";
import { dailyClockCountConflict, dailyEventCountConflict, conflictingDailyCadence } from "../timing-summary";
import { normalizeTokenLower } from "./lexical-classes";
import { getAdviceRelationRealizations, resolveActionRelationSurface } from "../relation-terminology";
import { composeLocalizedRecords } from "../localization";
import { eventChoiceBranch, eventChoiceGroup, type HpsgUtterance } from "./utterance-model";
import type { CanonicalChoice } from "../canonical/course";
import { scopeClockSchedule, unownedRelativeClock, unownedMeasuredClockBound, selectedReviewOnlyFollowUp, selectedUnresolvedEventTiming } from "./action-scope";
import { selectedInstructionActions } from "./instruction-relations";
import { explicitScalarTreatmentCourse, selectedRelativePhaseInterval, singleDurationComplement } from "./duration-valence";
import { mergeSelectedActionReadings, selectedActionOccurrences,
  unannotatedCoordinatedArgument } from "./action-binding";
import { closedLocalSiteQualifier } from "./operand-closure";
import { closedIndicatedProcedureSequence } from "./utterance";
import { exactPointSchedule } from "./schedule-recurrence";
export { hasEventScheduleAnchor, hasRecurringSchedule, hasRecurringAdministrationSchedule } from "./schedule-recurrence";
import { equalStructuredValues } from "../stable-structure";
import { independentGovernedDurationAction, instructionOccurrenceSpan } from "./unification";
import { ParserState, Token } from "../parser-state";
import {
  AdviceArgumentRole,
  AdviceForce,
  type AdviceFrame,
  type AdviceArgument,
  AdvicePolarity,
  AdviceRelation,
  EventTiming,
  FhirDayOfWeek,
  FhirDosage,
  RouteCode,
  TextRange,
  type CanonicalAdministrationTargetGroup,
  type CanonicalAdditionalInstructionExpr,
  type CanonicalSigClause,
  type CanonicalSiteExpr,
  type CanonicalEvidence,
  type CanonicalSourceSpan,
  type CanonicalLexicalCategory,
  type CanonicalScheduleSemanticField,
  type ParseOptions
} from "../types";
import {
  HpsgClinicalAdjunctFeature,
  HpsgClinicalQuantityFeature,
  type HpsgInstructionFeature,
  HpsgScheduleFeature,
  HpsgSign
} from "./signature";

export interface HpsgProjectionDeps {
  options?: ParseOptions;
  addDayOfWeekList: (state: ParserState, days: FhirDayOfWeek[]) => void;
  addWhen: (target: EventTiming[], whenCode: EventTiming) => void;
  markToken: (state: ParserState, token: Token) => void;
  recordEvidence: (
    state: ParserState,
    rule: string,
    startIndex: number,
    endIndex: number,
    scheduleFields?: CanonicalScheduleSemanticField[],
    lexicalCategory?: CanonicalLexicalCategory,
    coordination?: CanonicalSourceSpan["coordination"]
  ) => void;
  refreshMethodSurface: (state: ParserState) => void;
  setRoute: (state: ParserState, code: RouteCode, text?: string) => void;
}

export interface HpsgProjectionPresentation {
  renderOpaqueInstructionScope: typeof renderOpaqueInstructionScope;
  renderSelectedInstruction: (frame: AdviceFrame, locale?: string, useAdviceWording?: boolean) => string;
  renderSelectedAdvice: (frame: AdviceFrame, argumentLabel?: string) => string | undefined;
  localizeSelectedSource: (text: string) => Record<string, string> | undefined;
  renderSelectedTime: (arg: AdviceArgument, locale: string) => string | undefined;
  renderDefaultAccompaniment: (frame: AdviceFrame) => string | undefined;
  renderSelectedModality: (text: string, frame: AdviceFrame) => string;
  renderUnresolvedCycle: (reason: string) => string;
}

/**
 * Locate an instruction by its typed lexical evidence or procedural frames.
 * @param instruction The source-backed instruction whose relative order is needed.
 */
function instructionSourceStart(instruction: CanonicalAdditionalInstructionExpr): number | undefined {
  let start: number | undefined;
  for (const evidence of instruction.evidence ?? []) {
    for (const span of evidence.spans) {
      if (start === undefined || span.start < start) start = span.start;
    }
  }
  for (const frame of instruction.frames ?? []) {
    if (start === undefined || frame.span.start < start) start = frame.span.start;
  }
  return start;
}

function applySchedule(
  state: ParserState,
  schedule: HpsgScheduleFeature,
  deps: HpsgProjectionDeps
): void {
  if (schedule.eventAlternatives) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.eventAlternatives = schedule.eventAlternatives;
  }
  if (schedule.cycleDayConstraint) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.cycleDayConstraint = { ...schedule.cycleDayConstraint, days: [...schedule.cycleDayConstraint.days] };
  }
  if (schedule.dayOfMonth?.length) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.dayOfMonth = [...schedule.dayOfMonth];
  }
  if (schedule.timingCode !== undefined) {
    state.timingCode = schedule.timingCode;
  }
  if (schedule.treatmentStartOffsetDays !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.treatmentStartOffsetDays = schedule.treatmentStartOffsetDays;
  }
  if (schedule.phaseStartReference !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.phaseStartReference = schedule.phaseStartReference;
  }
  if (schedule.timingReference !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.timingReference = schedule.timingReference;
  }
  if (schedule.count !== undefined) {
    state.count = schedule.count;
  }
  if (schedule.countMax !== undefined) {
    state.countMax = schedule.countMax;
  }
  if (schedule.duration !== undefined) {
    state.duration = schedule.duration;
  }
  if (schedule.durationMax !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.durationMax = schedule.durationMax;
    if (schedule.durationMaxUnit !== undefined) target.durationMaxUnit = schedule.durationMaxUnit;
  }
  if (schedule.durationUnit !== undefined) {
    state.durationUnit = schedule.durationUnit;
  }
  if (schedule.durationComparator !== undefined) {
    (state.primaryClause.schedule ??= {}).durationComparator = schedule.durationComparator;
  }
  if (schedule.administrationDuration !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.administrationDuration = schedule.administrationDuration;
    target.administrationDurationMax = schedule.administrationDurationMax;
    target.administrationDurationComparator = schedule.administrationDurationComparator;
    target.administrationDurationRange = schedule.administrationDurationRange;
    target.administrationDurationUnit = schedule.administrationDurationUnit;
  }
  if (schedule.administrationOffsetMinutes !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.administrationOffsetMinutes = schedule.administrationOffsetMinutes;
    state.relativeAdministrationInterval = schedule.relativeAdministrationInterval;
  } else if (schedule.relativeAdministrationInterval)
    state.relativeAdministrationInterval = schedule.relativeAdministrationInterval;
  if (schedule.boundsStart !== undefined || schedule.boundsEnd !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    if (schedule.boundsStart !== undefined) target.boundsStart = schedule.boundsStart;
    if (schedule.openEndedStart) target.openEndedStart = true;
    if (schedule.boundsEnd !== undefined) target.boundsEnd = schedule.boundsEnd;
  }
  if (schedule.repeatCycle !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.repeatCycle = { ...schedule.repeatCycle };
    if (schedule.repeatCount !== undefined) target.repeatCount = schedule.repeatCount;
  }
  if (schedule.frequency !== undefined) {
    state.frequency = schedule.frequency;
  }
  if (schedule.frequencyMax !== undefined) {
    state.frequencyMax = schedule.frequencyMax;
  }
  if (schedule.frequencyWithinDay) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.frequencyWithinDay = true;
  }
  if (schedule.period !== undefined) {
    state.period = schedule.period;
  }
  if (schedule.periodMax !== undefined) {
    state.periodMax = schedule.periodMax;
  }
  if (schedule.periodUnit !== undefined) {
    state.periodUnit = schedule.periodUnit;
  }
  if (schedule.offset !== undefined) {
    state.offset = schedule.offset;
  }
  if (schedule.offsetMin !== undefined) {
    state.offsetMin = schedule.offsetMin;
  }
  if (schedule.offsetMax !== undefined) {
    state.offsetMax = schedule.offsetMax;
  }
  if (schedule.occurrenceCap !== undefined) {
    state.occurrenceCap = { ...schedule.occurrenceCap };
  }
  if (schedule.maxDosePerPeriod?.length) {
    state.maxDosePerPeriod = schedule.maxDosePerPeriod.map((maximum) => ({ ...maximum }));
  }
  if (schedule.maxDosePerAdministration?.length) {
    state.maxDosePerAdministration = schedule.maxDosePerAdministration;
  }
  if (schedule.clockWindow) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.clockWindow = { ...schedule.clockWindow };
  }
  if (schedule.weekdayOrdinal !== undefined) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.weekdayOrdinal = schedule.weekdayOrdinal;
  }
  if (schedule.eventWindow) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    target.eventWindow = { ...schedule.eventWindow };
  }
  if (schedule.activityTiming?.length) {
    const existing = state.activityTiming ? state.activityTiming.slice() : [];
    for (const item of schedule.activityTiming) {
      if (!existing.some((candidate) => equalStructuredValues(candidate, item))) {
        existing.push(item);
      }
    }
    state.activityTiming = existing;
  }
  if (schedule.when) {
    for (const whenCode of schedule.when) {
      deps.addWhen(state.when, whenCode);
    }
  }
  if (schedule.dayOfWeek) {
    deps.addDayOfWeekList(state, schedule.dayOfWeek);
  }
  if (schedule.calendarEvents?.length) {
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    const existing = target.calendarEvents ? target.calendarEvents.slice() : [];
    for (const event of schedule.calendarEvents) {
      if (!existing.some((candidate) => equalStructuredValues(candidate, event))) {
        existing.push(event);
      }
    }
    target.calendarEvents = existing;
  }
  if (schedule.timeOfDay?.length) {
    const existing = state.timeOfDay ? state.timeOfDay.slice() : [];
    for (const time of schedule.timeOfDay) {
      if (existing.indexOf(time) === -1) {
        existing.push(time);
      }
    }
    state.timeOfDay = existing;
  }
}

function findTokenByIndex(tokens: Token[], tokenIndex: number): Token | undefined {
  const direct = tokens[tokenIndex];
  if (direct && direct.index === tokenIndex) {
    return direct;
  }
  return tokens.find((candidate) => candidate.index === tokenIndex);
}

/** One projection owns the membership set. Preserve the first proof for
 * an exact rule and span, including any already present in the clause. */
function scheduleEvidenceWriter(state: ParserState, tokens: Token[], schedule?: HpsgScheduleFeature) {
  let contains: ReturnType<typeof containingRanges> | undefined;
  let seen: Set<string> | undefined;
  return (evidence: HpsgSign["evidence"][number]) => {
    // The extrema of a guard proof are actual consumed tokens, even for
    // discontinuous support. A partial token view can omit either endpoint.
    if (!evidence.scheduleFields?.length && !schedule?.sourceRanges?.length) return;
    const range = guardEvidenceBounds(evidence);
    const first = range && findTokenByIndex(tokens, range.first);
    const last = range && findTokenByIndex(tokens, range.last);
    let start: number, end: number;
    if (first && last) {
      start = first.sourceStart;
      end = last.sourceEnd;
    } else {
      const owned = evidence.tokenIndices
        .map((tokenIndex) => findTokenByIndex(tokens, tokenIndex))
        .filter((token): token is Token => token !== undefined);
      if (!owned.length) return;
      start = Math.min(...owned.map((token) => token.sourceStart));
      end = Math.max(...owned.map((token) => token.sourceEnd));
    }
    if (!evidence.scheduleFields?.length &&
        !(contains ??= containingRanges(schedule!.sourceRanges!))(start, end)) return;
    const target = state.primaryClause.schedule ?? (state.primaryClause.schedule = {});
    const scheduleEvidence = target.evidence ?? (target.evidence = []);
    if (!seen) {
      seen = new Set();
      for (const item of scheduleEvidence) for (const span of item.spans)
        seen.add(span.start + "/" + span.end + "/" + item.rule);
    }
    const key = start + "/" + end + "/" + evidence.rule;
    if (seen.has(key)) return;
    seen.add(key);
    const canonicalEvidence: CanonicalEvidence = {
      rule: evidence.rule,
      spans: [{ start, end, text: state.input.slice(start, end) }]
    };
    if (evidence.scheduleFields?.length) {
      canonicalEvidence.scheduleFields = [...evidence.scheduleFields];
    }
    scheduleEvidence.push(canonicalEvidence);
  };
}

function cloneClinicalQuantity(value: HpsgClinicalQuantityFeature): HpsgClinicalQuantityFeature {
  return {
    ...value,
    numerator: "range" in value.numerator
      ? { ...value.numerator, range: { ...value.numerator.range } }
      : { ...value.numerator },
    denominators: value.denominators.map((term) => ({ ...term })),
    projectedDose: value.projectedDose ? { ...value.projectedDose } : undefined,
    ...(value.carrierVolume ? { carrierVolume: { ...value.carrierVolume } } : {}),
    ...(value.carrierMaterial ? { carrierMaterial: {
      text: value.carrierMaterial.text,
      range: value.carrierMaterial.range ? { ...value.carrierMaterial.range } : undefined
    } } : {}),
    administrationDuration: value.administrationDuration
      ? { ...value.administrationDuration }
      : undefined
  };
}

export function cloneSiteRestrictions(
  restrictions: NonNullable<HpsgSign["synsem"]["valence"]["site"]>["restrictions"]
) {
  return restrictions?.map((restriction) => ({
    ...restriction,
    range: restriction.range ? { ...restriction.range } : undefined,
    markerRange: restriction.markerRange ? { ...restriction.markerRange } : undefined,
    predicate: {
      ...restriction.predicate,
      range: restriction.predicate.range ? { ...restriction.predicate.range } : undefined
    }
  }));
}

function appendRange(target: TextRange[], value: TextRange): void {
  if (!target.some((candidate) =>
    candidate.start === value.start && candidate.end === value.end
  )) target.push({ ...value });
}

type ConditionTarget = NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>;

/** Independent dose selectors keep their own selected spatial wording. */
function selectedConditionTarget(target: ConditionTarget): ConditionTarget {
  let result = target;
  if (target.site?.spatialRelation) {
    const relation = selectedSpatialRelation(target.site.spatialRelation);
    if (relation !== target.site.spatialRelation)
      result = { ...target, site: { ...target.site, spatialRelation: relation } };
  }
  if (target.members) {
    let members: ConditionTarget[] | undefined;
    for (let i = 0; i < target.members.length; i++) {
      const member = selectedConditionTarget(target.members[i]);
      if (member !== target.members[i]) (members ??= target.members.slice())[i] = member;
    }
    if (members) result = { ...result, members };
  }
  return result;
}

function applyClinicalAdjunct(
  state: ParserState,
  adjunct: HpsgClinicalAdjunctFeature
): TextRange[] {
  const clause = state.primaryClause;
  const clinical = clause.clinicalAdjuncts ?? {};
  // The selected constituent already owns these facts and their scope.
  // Projection preserves that decision even when its administration is elliptical.
  if (adjunct.conditionTarget) {
    // Only a selected recipient with positions awaiting allocation may
    // carry a window to execution. Other intervals remain local advice.
    const { clockWindow, clockLimit, ...target } = adjunct.conditionTarget;
    clinical.conditionTarget = selectedConditionTarget((clockWindow || clockLimit) && !target.allocationUnresolved ? target : adjunct.conditionTarget);
    // A complete domain can rule out every recipient while retaining the
    // unresolved reference and its condition. That still needs a warning.
    // An active withholding antecedent may instead scope a separate fallback.
    if (adjunct.conditionTarget.allocationUnresolved ||
        adjunct.conditionTarget.condition && !adjunct.withholding) {
      const warning = adjunct.conditionTarget.durationBounded
        ? "Confirm the affected dose and interval of the conditional hold."
        : "Unresolved medication-condition target: confirm which administration the instruction refers to.";
      if (state.warnings.indexOf(warning) === -1) state.warnings.push(warning);
    }
  }
  if (adjunct.courseStart) clinical.courseStart = adjunct.courseStart;
  if (adjunct.courseEnd) clinical.courseEnd = adjunct.courseEnd;
  if (adjunct.treatmentPause)
    clinical.treatmentPause = { ...adjunct.treatmentPause, range: { ...adjunct.treatmentPause.range } };
  if (adjunct.condition) clinical.condition = adjunct.condition;
  if (adjunct.calendarDayCondition) clinical.calendarDayCondition = adjunct.calendarDayCondition;

  if (adjunct.excludedWeekdays?.length)
    clinical.excludedWeekdays = [...adjunct.excludedWeekdays];
  if (adjunct.excludedDates?.length)
    clinical.excludedDates = [...adjunct.excludedDates];

  // Inherited evidence retains its origin without becoming a local source span.
  const localRanges: TextRange[] = [];
  for (const range of adjunct.localRanges) appendRange(localRanges, range);
  const evidence = clinical.evidence ?? [];
  const unresolvedRanges: TextRange[] = [];
  for (const item of adjunct.evidence) {
    const spans = item.ranges.map((range) => ({
      ...range,
      text: state.input.slice(range.start, range.end)
    }));
    if (!evidence.some((candidate) =>
      candidate.rule === item.rule &&
      equalStructuredValues(candidate.spans, spans)
    )) evidence.push({ rule: item.rule, clinicalKind: item.kind, spans });
    if (item.kind === "unresolved") {
      // Retain selected provenance while leaving unresolved words editable.
      for (const range of item.ranges) appendRange(unresolvedRanges, range);
    }
  }
  if (localRanges.length) clinical.localRanges = localRanges;
  else delete clinical.localRanges;
  clinical.evidence = evidence;
  clause.clinicalAdjuncts = clinical;
  return unresolvedRanges;
}

function selectedSiteRequest(
  request: ParserState["siteLookupRequest"],
  native?: ParserState["siteSpatialRelation"], selected?: ParserState["siteSpatialRelation"]
): ParserState["siteLookupRequest"] {
  if (!request?.spatialRelation) return request;
  const relation = request.spatialRelation === native && selected
    ? selected : selectedSpatialRelation(request.spatialRelation);
  return relation === request.spatialRelation ? request : { ...request, spatialRelation: relation };
}

function projectSiteToState(site: NonNullable<HpsgSign["synsem"]["valence"]["site"]>, state: ParserState): void {
  const wholeGroup = site.coordination?.selectedTargetIndex === undefined ? site.coordination : undefined;
  const labels = wholeGroup?.wording ? selectedSiteCoordinationLabels(wholeGroup.wording) : selectedSiteLabels(site);
  const text = wholeGroup?.wording ? labels?.en ?? site.text : site.text;
  if (text !== undefined) state.siteText = text;
  if (labels !== undefined) state.siteI18n = labels;
  if (site.source !== undefined) {
    state.siteSource = site.source;
  }
  if (site.coding !== undefined) {
    state.siteCoding = site.coding;
  }
  if (site.spatialRelation !== undefined) {
    state.siteSpatialRelation = selectedSpatialRelation(site.spatialRelation);
  }
  if (site.restrictions?.length) {
    state.primaryClause.site = {
      ...state.primaryClause.site,
      restrictions: cloneSiteRestrictions(site.restrictions)
    };
  }
  if (site.lookupRequest !== undefined) {
    state.siteLookupRequest = selectedSiteRequest(site.lookupRequest, site.spatialRelation, state.siteSpatialRelation);
  }
  if (site.administrationTargetCount !== undefined) {
    state.siteAdministrationTargetCount = site.administrationTargetCount;
  }
  if (site.range !== undefined) {
    state.primaryClause.site = {
      ...state.primaryClause.site,
      range: { ...site.range }
    };
  }
  if (site.coordination) {
    // The nominal head range remains local. The coordination also owns
    // the last daughter's postnominal restrictions.
    const range = { ...site.coordination.range };
    const members = site.coordination.targets;
    const tail = members[members.length - 1]?.restrictions;
    if (tail) for (const restriction of tail) {
      if (restriction.range && restriction.range.end > range.end) range.end = restriction.range.end;
    }
    const sourceText = range.end === site.coordination.range.end
      ? site.coordination.sourceText : state.input.slice(range.start, range.end);
    state.administrationTargetGroup = {
      coordination: site.coordination.coordination,
      sourceText,
      range,
      targets: site.coordination.targets.map((target) => ({
        text: target.text,
        i18n: selectedSiteLabels(target),
        source: target.source,
        coding: target.coding?.code ? {
          code: target.coding.code,
          system: target.coding.system,
          display: target.coding.display,
          i18n: target.coding.i18n ? { ...target.coding.i18n } : undefined
        } : undefined,
        spatialRelation: target.spatialRelation ? { ...selectedSpatialRelation(target.spatialRelation) } : undefined,
        ...(target.restrictions?.length
          ? { restrictions: cloneSiteRestrictions(target.restrictions) } : {}),
        administrationTargetCount: target.administrationTargetCount,
        range: target.range ? { ...target.range } : undefined
      }))
    };
    // A scoped recipient keeps its own label beside the complete source
    // conjunction. Overwriting it would expand that recipient a second time.
    if (wholeGroup && !labels?.en) {
      state.siteText = sourceText;
    }
  }
}

function projectPrnToState(prn: NonNullable<HpsgSign["synsem"]["valence"]["prn"]>, state: ParserState): void {
  state.asNeeded = true;
  // Only a closed condition that supplied this reading can select a
  // finite PRN complement. Pair OR daughters in order with their own
  // requests. A final aspect may also govern preceding bare nominals.
  if (state.selectedInstructionConditions) for (const daughter of state.selectedInstructionConditions) {
    const { prnReading, predicate, prnExpression } = daughter;
    if (!prnReading || !predicate || !prnExpression) continue;
    const alternatives = "operator" in predicate && predicate.operator === "any";
    const requests = prnReading.lookupRequests ?? [prnReading.lookupRequest];
    if (alternatives && (predicate.operands.length !== requests.length || prnExpression.kind !== "coordination" ||
        prnExpression.operator !== "any" || prnExpression.parts.length !== requests.length)) continue;
    for (let i = 0; i < requests.length; i++) {
      const request = requests[i];
      if (!request?.range) continue;
      const reason = alternatives ? predicate.operands[i] : predicate;
      const form = alternatives && prnExpression.kind === "coordination" ? prnExpression.parts[i] : prnExpression;
      // A joint reason occupies one position even inside a disjunction.
      // Its own child requests must be covered in source order.
      if ("operator" in reason) {
        if (reason.operator === "not") {
          const operand = reason.operands[0], span = operand.span;
          // The actual negated daughter owns the whole reason. Its
          // complement must end at the same bound and follow the negator.
          if ((daughter.relation === AdviceRelation.If || daughter.relation === AdviceRelation.When) &&
              form.kind === "negation" && span && span.start > request.range.start && span.end === request.range.end)
            (state.prnReasonPredicates ??= new Map()).set(request,
              { ...reason, span: request.range, text: request.text });
          continue;
        }
        const conjuncts = prnReading.reasons?.[i]?.conjuncts;
        if (reason.operator !== "all" || !conjuncts || reason.operands.length !== conjuncts.length ||
            form.kind !== "coordination" || form.operator !== "all" || form.parts.length !== conjuncts.length ||
            daughter.relation !== AdviceRelation.If && daughter.relation !== AdviceRelation.When) continue;
        let finite = false, operands = reason.operands;
        for (let j = 0; j < conjuncts.length; j++) {
          const leaf = reason.operands[j], range = conjuncts[j].range, member = form.parts[j];
          if (!range) { finite = false; break; }
          if ("operator" in leaf && leaf.operator === "not" && member.kind === "negation") {
            const span = leaf.operands[0].span;
            if (!span || span.start <= range.start || span.end !== range.end) { finite = false; break; }
            // Each negation keeps its own complete source extent.
            // Its finding code remains inside the negative operand.
            if (operands === reason.operands) operands = operands.slice();
            operands[j] = { ...leaf, span: range, text: conjuncts[j].text };
            finite = true;
            continue;
          }
          if (!("role" in leaf) || leaf.measurement || leaf.quantity ||
              !leaf.span || leaf.span.start !== range.start || leaf.span.end !== range.end ||
              member.kind !== "predicate" || !member.instruction && !member.finiteWording) { finite = false; break; }
          if (leaf.aspect || member.finiteWording || member.instruction?.bareNominal === false) finite = true;
        }
        if (finite) (state.prnReasonConjunctions ??= new Map()).set(request, { members: conjuncts,
          predicate: { ...reason, operator: "all", operands, span: request.range, text: request.text } });
        continue;
      }
      if (daughter.relation !== AdviceRelation.If && daughter.relation !== AdviceRelation.When ||
          !reason.span || reason.measurement || reason.quantity ||
          reason.span.start !== request.range.start || reason.span.end !== request.range.end ||
          form.kind !== "predicate") continue;
      // A count can close an IF state without a registered finding.
      // Keep the exact clause of this operand without coding its subject.
      const authored = prnReading.reasons?.[i]?.observed && !form.instruction && form.value.kind === "state" && form.value.expected &&
        reason.text === request.text && !request.isProbe;
      if (!authored && !form.finiteWording && (!form.instruction ||
          !reason.aspect && form.instruction.bareNominal !== false)) continue;
      (state.prnReasonPredicates ??= new Map()).set(request, reason);
      // A WHEN reading may retain its full typed state while its complete
      // PRN atom selects an unqualified nominal finding. This is source
      // ownership from that same daughter, not a rendering inference.
      if (daughter.relation === AdviceRelation.When && !reason.aspect &&
          form.value.kind === "state" && form.value.expected && prnReading.reasons?.[i]?.nominalState)
        (state.prnNominalReasonRequests ??= new Set()).add(request);
    }
  }
  if (prn.reasonText !== undefined) {
    state.asNeededReason = prn.reasonText;
  }
  if (prn.triggerPhase !== undefined) {
    state.asNeededReasonTriggerPhase = prn.triggerPhase;
  }
  if (prn.reasons?.length) {
    for (const reason of prn.reasons) if (reason.conjuncts && reason.lookupRequest &&
        !state.prnReasonConjunctions?.has(reason.lookupRequest))
      (state.prnReasonConjunctions ??= new Map()).set(reason.lookupRequest, { members: reason.conjuncts });
    state.asNeededReasons = prn.reasons.map((reason) => ({
      text: reason.text,
      triggerPhase: reason.triggerPhase
    }));
  }
  if (prn.lookupRequests?.length) {
    state.prnReasonLookupRequests = prn.lookupRequests.slice();
  }
  if (prn.lookupRequest !== undefined) {
    state.prnReasonLookupRequest = prn.lookupRequest;
  }
}

/** A selected condition may own a closed opaque coordinate without turning it
 * into an Action or a direct Object. Only the actual scope/Directive row
 * correspondence licenses its ordinary additional-instruction publication. */
function projectScopedOpaqueInstruction(
  instruction: CanonicalAdditionalInstructionExpr, synsem: HpsgSign["synsem"],
  presentation: HpsgProjectionPresentation
): CanonicalAdditionalInstructionExpr {
  const scopes = synsem.cont.scopedAdministrations, directives = synsem.valence.instructionDirectives;
  if (instruction.frames?.length || !directives?.length) return instruction;
  const occurrences = selectedActionOccurrences(synsem.valence.instructionActions ?? []);
  for (const directive of directives) {
    const tail = directive.unresolvedCoordinationTail;
    if (!tail?.closed || tail.instruction !== instruction) continue;
    const owner = occurrences.current(directive.frame);
    if (!owner) continue;
    const conditions = [];
    for (const scope of scopes ?? []) {
      if (scope.instructions?.indexOf(instruction) === -1 || !scope.instructions) continue;
      if (scope.condition.frames.some(frame => occurrences.current(frame) === owner))
        conditions.push(scope.condition);
    }
    return presentation.renderOpaqueInstructionScope(instruction, owner, tail.argument, conditions, tail.explicitProhibition, tail.wordingScope);
  }
  return instruction;
}

/** Maximum end among earlier rows whose start precedes a given end.
 * The immutable start order supplies the leaves, only retained occurrences
 * are published. A missing span intersects every other row. */
function occupiedSpans(starts: number[]) {
  const n = starts.length;
  const ends: number[] = [];
  function lowerBound(value: number) {
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (starts[mid] < value) lo = mid + 1;
      else hi = mid;
    }
    return n + lo;
  }
  return {
    add(start: number, end: number) {
      for (let i = lowerBound(start); i; i = Math.floor(i / 2)) {
        if (ends[i] >= end) break;
        ends[i] = end;
      }
    },
    overlaps(start: number, end: number) {
      let lo = n, hi = lowerBound(end);
      while (lo < hi) {
        if (lo % 2 && ends[lo++] > start) return true;
        if (hi % 2 && ends[--hi] > start) return true;
        lo /= 2;
        hi /= 2;
      }
      return false;
    }
  };
}

/** The pair test in sameInstructionSourceOccurrence is not transitive.
 * Preserve original offer order and never let a rejected row suppress a
 * later one. Two framed readings compare the entire ordered span vector.
 * All other comparisons use the single lexical interval, when present. */
function newInstructions<T extends CanonicalAdditionalInstructionExpr>(
  rows: readonly T[], existing: readonly CanonicalAdditionalInstructionExpr[]
): T[] {
  const groups = new Map<string | undefined, Map<string | undefined, number[]>>();
  const at = (i: number) => i < existing.length ? existing[i] : rows[i - existing.length];
  for (let i = 0; i < existing.length + rows.length; i++) {
    const row = at(i), code = row.coding?.code;
    let byCode = groups.get(row.text);
    if (!byCode) groups.set(row.text, byCode = new Map());
    let group = byCode.get(code);
    if (!group) byCode.set(code, group = []);
    group.push(i);
  }
  const rejected = new Set<number>();
  for (const byCode of groups.values()) for (const group of byCode.values()) {
    if (group.length < 2 || group[group.length - 1] < existing.length) continue;
    const spans = group.map(i => instructionOccurrenceSpan(at(i)));
    const starts = spans.map(span => span?.start ?? -Infinity).sort((a, b) => a - b);
    const all = occupiedSpans(starts), unframed = occupiedSpans(starts);
    const framed = new Set<string>();
    for (let j = 0; j < group.length; j++) {
      const i = group[j], frames = at(i).frames;
      const start = spans[j]?.start ?? -Infinity, end = spans[j]?.end ?? Infinity;
      const key = frames?.length ? frames.map(f => f.span.start + "/" + f.span.end).join(",") : undefined;
      if (i >= existing.length && (key === undefined ? all.overlaps(start, end) :
          framed.has(key) || unframed.overlaps(start, end))) {
        rejected.add(i - existing.length);
        continue;
      }
      all.add(start, end);
      if (key === undefined) unframed.add(start, end);
      else framed.add(key);
    }
  }
  return rows.filter((_, i) => !rejected.has(i));
}

function materializeInstructionWording(
  rows: readonly HpsgInstructionFeature[], presentation: HpsgProjectionPresentation
): readonly CanonicalAdditionalInstructionExpr[] {
  let selected: CanonicalAdditionalInstructionExpr[] | undefined;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (typeof row.wordingIntent === "object" && row.wordingIntent.kind === "append-selected-clock") {
      if (!selected) selected = rows.slice(0, index);
      const { wordingIntent, ...rest } = row;
      const i18n = { ...row.i18n };
      for (const locale of Object.keys(i18n)) {
        const clock = wordingIntent.event ? localizedTimeArgument(wordingIntent.event, locale) ?? wordingIntent.sourceClock
          : wordingIntent.clock ?? wordingIntent.sourceClock;
        i18n[locale] = joinLocalizedTokens(locale, [i18n[locale],
          getInstructionActionLocaleAdapter(locale).directTime?.(clock) ?? clock]);
      }
      if (row.text !== undefined) i18n[wordingIntent.sourceLocale] = row.text;
      selected.push({ ...rest, i18n });
      continue;
    }
    if (typeof row.wordingIntent === "object" && row.wordingIntent.kind === "selected-meal-qualification") {
      if (!selected) selected = rows.slice(0, index);
      const { wordingIntent, ...rest } = row;
      selected.push({ ...rest, ...mealInstructionWording(wordingIntent.events, row.text ?? "") });
      continue;
    }
    if (!row.wordingIntent || row.frames?.length !== 1) {
      if (selected) selected.push(row);
      continue;
    }
    if (!selected) selected = rows.slice(0, index);
    const { wordingIntent, ...rest } = row;
    const frame = row.frames[0];
    if (typeof wordingIntent === "object") {
      let text = row.text;
      if (wordingIntent.kind === "selected-advice-argument-label") {
        text = presentation.renderSelectedAdvice(frame, wordingIntent.label) ?? text;
      } else if (wordingIntent.kind === "default-accompaniment-if-stock") {
        const prior = wordingIntent.prior;
        if (prior?.mode === "selected-action-or-source")
          text = presentation.renderSelectedInstruction(prior.frame) || text;
        else if (prior?.mode === "selected-advice-or-source")
          text = presentation.renderSelectedAdvice(prior.frame) ?? text;
        // Only stock wording follows the selected accompaniment.
        if (text && text === presentation.renderDefaultAccompaniment(wordingIntent.source))
          text = presentation.renderDefaultAccompaniment(frame) || text;
      }
      selected.push({ ...rest, text });
      continue;
    }
    if (wordingIntent === "apply-selected-modality") {
      selected.push({ ...rest, text: row.text ? presentation.renderSelectedModality(row.text, frame) : row.text });
      continue;
    }
    if (wordingIntent === "selected-action-with-locales") {
      const labels: Record<string, string> = {};
      for (const locale of localeKeys(frame.predicate.i18n, ...frame.args.map(argument => argument.i18n)))
        labels[locale] = presentation.renderSelectedInstruction(frame, locale);
      selected.push({ ...rest, text: presentation.renderSelectedInstruction(frame),
        ...(Object.keys(labels).length ? { i18n: labels } : {}) });
      continue;
    }
    if (wordingIntent === "source-with-selected-advice-initial" ||
        wordingIntent === "localized-source-with-selected-advice-initial") {
      const initial = presentation.renderSelectedAdvice(frame)?.charAt(0);
      const text = row.text && initial && initial.toLowerCase() === row.text.charAt(0).toLowerCase()
        ? initial + row.text.slice(1) : row.text;
      const labels = text !== undefined && wordingIntent === "localized-source-with-selected-advice-initial"
        ? presentation.localizeSelectedSource(text) : undefined;
      selected.push({ ...rest, text, ...(labels ? { i18n: { ...labels, ...rest.i18n } } : {}) });
      continue;
    }
    const rendered = wordingIntent === "selected-advice-or-source"
      ? presentation.renderSelectedAdvice(frame) ?? row.text
      : presentation.renderSelectedInstruction(frame, undefined, wordingIntent !== "selected-action-without-advice");
    selected.push({ ...rest, text: wordingIntent === "selected-action-or-source" ? rendered || row.text : rendered });
  }
  return selected ?? rows;
}

/** An actual bound material is not a second row when the selected
 * provider gives it the owner's wording. Keep distinct provider text. */
function resolveMaterialPublications(
  rows: readonly CanonicalAdditionalInstructionExpr[], synsem: HpsgSign["synsem"],
  presentation: HpsgProjectionPresentation
): readonly CanonicalAdditionalInstructionExpr[] {
  const events = synsem.cont.eventSelections;
  if (!events?.some(event => event.materialPublication)) return rows;
  const sourceKey = (frame: AdviceFrame, text: string) => frame.span.start + "/" + text.toLowerCase();
  const localKey = (frame: AdviceFrame, text: string) => frame.span.end + "/" + sourceKey(frame, text);
  const owners = new Map<AdviceFrame, Map<string, number>>();
  const rendered = new Map<AdviceFrame, string>();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], frame = row.frames?.length === 1 ? row.frames[0] : undefined;
    if (!frame || !row.text) continue;
    rendered.set(frame, row.text);
    if (row.attachment !== "independent") continue;
    const origin = selectedActionOrigin(frame);
    let keyed = owners.get(origin);
    if (!keyed) owners.set(origin, keyed = new Map());
    const key = sourceKey(frame, row.text);
    if (!keyed.has(key)) keyed.set(key, i);
  }
  if (!owners.size) return rows;
  const evidence = new Map<number, CanonicalEvidence[]>();
  const exclude = new Map<AdviceFrame, Set<string>>();
  for (const event of events) {
    const proof = event.materialPublication;
    if (!proof) continue;
    const origin = selectedActionOrigin(proof.owner);
    const index = owners.get(origin)?.get(sourceKey(proof.owner, proof.ownerText));
    if (index === undefined || rows[index].frames![0].span.end < proof.owner.span.end) continue;
    let local = rendered.get(proof.complement);
    if (local === undefined) {
      local = presentation.renderSelectedInstruction(proof.complement);
      rendered.set(proof.complement, local);
    }
    if (local.toLowerCase() !== proof.ownerText.toLowerCase()) continue;
    const retained = evidence.get(index);
    if (retained) {
      if (retained.indexOf(proof.evidence) < 0) retained.push(proof.evidence);
    } else evidence.set(index, [proof.evidence]);
    let localRows = exclude.get(origin);
    if (!localRows) exclude.set(origin, localRows = new Set());
    localRows.add(localKey(proof.complement, local));
  }
  if (!evidence.size) return rows;
  const resolved: CanonicalAdditionalInstructionExpr[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], kept = evidence.get(i);
    if (kept) {
      resolved.push({ ...row, evidence: row.evidence?.length ? row.evidence : kept });
      continue;
    }
    const frame = row.frames?.length === 1 ? row.frames[0] : undefined;
    if (!frame || !row.text || !exclude.get(selectedActionOrigin(frame))?.has(localKey(frame, row.text)))
      resolved.push(row);
  }
  return resolved;
}

function projectInstructionsToState(
  instructions: readonly CanonicalAdditionalInstructionExpr[],
  state: ParserState, synsem: HpsgSign["synsem"], presentation: HpsgProjectionPresentation
): void {
  // Insertion before the first strictly later row keeps original ties.
  // A row with no source was appended at its then-current right boundary.
  let boundary = -Infinity;
  const ordered = state.additionalInstructions.map((row, index) => {
    boundary = Math.max(boundary, instructionSourceStart(row) ?? boundary);
    return { row, index, start: boundary };
  });
  for (const instruction of instructions) {
    const selected = projectScopedOpaqueInstruction(instruction, synsem, presentation);
    const projected: CanonicalAdditionalInstructionExpr = {
      text: instruction.text,
      i18n: selected.i18n ? { ...selected.i18n } : undefined,
      coding: instruction.coding,
      // Emitted shells receive occurrence IDs after clause projection.
      frames: instruction.frames?.map(frame => preserveSelectedActionOrigin(frame, { ...frame })),
      attachment: instruction.attachment,
      evidence: instruction.evidence,
      ...(instruction.unresolvedMaximum ? { unresolvedMaximum: instruction.unresolvedMaximum } : {}),
      ...(instruction.textualMaximum ? { textualMaximum: instruction.textualMaximum } : {})
    };
    const start = instructionSourceStart(projected) ?? boundary;
    boundary = Math.max(boundary, start);
    ordered.push({ row: projected, index: ordered.length, start });
  }
  ordered.sort((a, b) => a.start - b.start || a.index - b.index);
  state.additionalInstructions = ordered.map(item => item.row);
}

function projectScopedAdministrationsToState(sign: HpsgSign, state: ParserState): void {
  for (const scoped of sign.synsem.cont.scopedAdministrations ?? []) {
    const condition = scoped.condition;
    const consequent = sign.synsem.valence.instructionConditionAntecedents?.find(daughter =>
      daughter.consequentMarker && daughter.sourceStart === condition.sourceStart &&
      daughter.sourceEnd === condition.sourceEnd && daughter.targetStart === condition.targetStart &&
      daughter.targetEnd === condition.targetEnd)?.consequentMarker;
    // The complete authored scope retains its selected consequent delimiter;
    // the clinical predicate and its own extent remain unchanged.
    const sourceEnd = consequent?.sourceRange.end ?? condition.sourceEnd;
    const scopes = state.primaryClause.instructionScopes ?? (state.primaryClause.instructionScopes = []);
    const targets = condition.targetRanges ?? [{ start: condition.targetStart, end: condition.targetEnd }];
    for (const target of targets) {
      const boundWithholdingTargets = condition.boundWithholdingActions?.filter(action =>
        target.start <= action.span.start && action.span.end <= target.end).map(action => ({ ...action.span }));
      if (!scopes.some(scope => scope.kind === condition.relation &&
          scope.span.start === condition.sourceStart && scope.span.end === sourceEnd &&
          scope.target.start === target.start && scope.target.end === target.end)) {
        scopes.push({
          kind: condition.relation,
          span: { start: condition.sourceStart, end: sourceEnd },
          target,
          ...(boundWithholdingTargets?.length ? { boundWithholdingTargets } : {}),
          ...(condition.predicateDaughter?.restrictive ? { restrictive: true as const } : {}),
          ...(condition.predicateDaughter?.alternative && (!condition.predicate ||
              condition.predicate.span && condition.predicate.span.end <= condition.sourceStart &&
              condition.predicateDaughter.sourceStart === condition.sourceStart &&
              condition.predicateDaughter.sourceEnd === sourceEnd)
            ? { alternativeCue: true as const } : {}),
          ...(condition.predicate ? { condition: condition.predicate } : {}),
          ...(condition.predicateTiming ? { conditionTiming: condition.predicateTiming } : {})
        });
      }
    }
  }
}

/** Project the same selected nominal as the scheduled alternative. The
 * whole disjunction remains on the native Action and in the source text. */
export function projectEventAlternativeClause(
  state: ParserState, clause: CanonicalSigClause, index: number | undefined, choice?: CanonicalChoice
): CanonicalSigClause {
  const graph = clause.instructionGraph, dose = graph?.primaryOwnership?.dose;
  const binding = state.selectedInstructionDoseBinding;
  if (!graph || !dose || !binding || graph.actions[dose.actionIndex].args[dose.argumentIndex] !== binding.argument)
    return clause;
  const owner = binding.administration ?? binding.frame;
  const actionIndex = binding.administration ? graph.primaryOwnership?.administrationActionIndex : dose.actionIndex;
  if (actionIndex === undefined) return clause;
  // A hold can partition the Event in the native utterance. Otherwise
  // the canonical projection is the first to select its alternatives.
  const event = state.selectedEventConstituents?.find(value =>
    value.representation === "schedule" && value.owner === owner && value.timing?.schedule.eventAlternatives &&
    (choice ? choice.groupId === eventChoiceGroup(value) :
      value.daughters === state.eventAlternativeSource &&
      value.timing.schedule.eventAlternatives === clause.schedule?.eventAlternatives));
  const alternatives = event?.timing?.schedule.eventAlternatives;
  if (!event?.timing || !alternatives || event.coordination !== "disjunction" || event.alternativeDaughters ||
      event.timing.arguments.length !== 1 || event.daughters.length !== alternatives.length) return clause;
  if (choice) {
    index = alternatives.findIndex((_, i) => choice.branchId === eventChoiceBranch(i));
    if (index < 0 || clause.schedule?.when?.length !== 1 || clause.schedule.when[0] !== alternatives[index].when?.[0])
      return clause;
  }
  if (index === undefined || !alternatives[index]) return clause;
  const time = event.timing.arguments[0], anchor = event.timing.anchors?.[index];
  const span = time.span;
  if (time.role !== AdviceArgumentRole.Time || !span || time.authoredPhrase ||
      !anchor?.nominalEvent || anchor.event !== alternatives[index].when?.[0] ||
      anchor.relation !== time.relation) return clause;
  const action = graph.actions[actionIndex];
  const at = action.args.findIndex(arg => arg.role === AdviceArgumentRole.Time &&
    arg.span?.start === span.start && arg.span.end === span.end &&
    (arg.relation === time.relation || arg.relation === event.daughters[0].argumentRelation) &&
    owner.args.indexOf(arg) >= 0 && !arg.quantity && unannotatedCoordinatedArgument(arg) &&
    (!arg.normalized || arg.normalized === arg.text));
  if (at < 0) return clause;
  const daughter = event.daughters[index], nominal = daughter.nominal;
  if (daughter.unresolved || nominal.specificity === 4 || daughter.quantity || daughter.cadence) return clause;
  // The first distributed member can be implicit. Its local leftover
  // tokens are empty, but the selected sign still owns the source.
  const tokens = state.selectedHpsgSign?.tokens ?? state.tokens;
  const start = findTokenByIndex(tokens, nominal.start)?.sourceStart;
  const end = findTokenByIndex(tokens, nominal.end - 1)?.sourceEnd;
  if (start === undefined || end === undefined || start < span.start || end > span.end ||
      start < anchor.sourceRange.start || end !== anchor.sourceRange.end) return clause;
  const actions = graph.actions.slice(), args = action.args.slice();
  args[at] = { ...args[at], span: { start, end }, text: state.input.slice(start, end),
    normalized: anchor.nominalEvent, relation: daughter.argumentRelation ?? time.relation };
  actions[actionIndex] = { ...action, args };
  return { ...clause, instructionGraph: { ...graph, actions } };
}

/** A targeted procedure can itself be the scheduled row. Its exact clock
 * and anatomy must both belong to the selected Action, not a nearby dose. */
function scheduledProcedureOwner(sign: HpsgSign, actions: readonly AdviceFrame[]): AdviceFrame | undefined {
  const { head, valence } = sign.synsem, schedule = head.schedule, site = valence.site;
  if (schedule?.attachmentClass !== "procedure" ||
      site?.attachmentClass !== "procedure" || !site.actionOwner || head.dose ||
      head.method && head.method.headClass !== "procedure" || actions.length !== 1) return;
  const frame = actions[0], clocks = valence.temporal?.clocks;
  if (!clocks?.length || frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.force !== AdviceForce.Sequence && frame.force !== AdviceForce.Instruction ||
      sign.synsem.cont.guard || sign.synsem.cont.condition || valence.instructionCondition ||
      valence.temporal?.coordinationRanges?.some(range => range.coordination === "disjunction")) return;
  if (!exactPointSchedule(schedule)) return;
  const owner = selectedActionOrigin(frame), points = new Set<string>();
  if (selectedActionOrigin(site.actionOwner) !== owner) return;
  for (const clock of clocks) {
    if (!clock.owner || selectedActionOrigin(clock.owner) !== owner || clock.selectedScope !== "procedure" ||
        clock.relation && clock.relation !== AdviceRelation.On || !clock.values.length) return;
    for (const value of clock.values) points.add(value);
  }
  for (const value of schedule.timeOfDay) if (!points.delete(value)) return;
  if (!points.size) return frame;
}

export function projectHpsgSignToState(
  sign: HpsgSign,
  state: ParserState,
  tokens: Token[],
  deps: HpsgProjectionDeps,
  presentation: HpsgProjectionPresentation
): void {
  if (sign.synsem.cont.regimenAdjustment) {
    state.primaryClause.regimenAdjustment = sign.synsem.cont.regimenAdjustment;
  }
  const method = sign.synsem.head.method;
  state.temporalValence = sign.synsem.valence.temporal;
  const relativePhase = selectedRelativePhaseInterval(sign.synsem);
  if (relativePhase && sign.synsem.head.dose?.attachmentClass !== "procedure") {
    const interval = relativePhase.interval;
    state.relativePhaseStart = {
      anchor: relativePhase.daughter.phaseOrigin!,
      displacement: { value: interval.value, unit: interval.unit, code: interval.unit, system: "http://unitsofmeasure.org" }
    };
  }
  state.selectedInstructionConditions = sign.synsem.valence.instructionConditionAntecedents;
  state.selectedEventConstituents = sign.synsem.cont.eventSelections;
  if (method && method.headClass !== "procedure") {
    state.selectedAdministrationHeadRange = method.sourceRange;
    state.selectedAdministrationHeadRanges = method.sourceRanges;
    state.administrationDurationValence = method.durationValence;
    state.methodVerb = method.verb;
    if (method.text !== undefined) {
      state.methodText = method.text;
    } else {
      deps.refreshMethodSurface(state);
    }
    if (method.textElement !== undefined) {
      state.methodTextElement = method.textElement;
    }
    if (method.coding !== undefined) {
      state.methodCoding = method.coding;
    }
  }

  const route = sign.synsem.head.route;
  if (route && route.attachmentClass !== "procedure") {
    state.productFormKey = route.productFormKey;
    deps.setRoute(state, route.code, route.text);
  }

  const selectedActions = selectedInstructionActions(sign.synsem);
  const site = sign.synsem.valence.site;
  // A procedure can carry its Site, indication and cadence entirely in its
  // own Action. Only independent row fields require a projected primary head.
  const localProcedure = (sign.synsem.head.schedule || sign.synsem.valence.prn) && !sign.synsem.head.schedule?.timeOfDay?.length && site?.actionOwner &&
    selectedActions.length === 1 && site.actionOwner === selectedActions[0] && closedLocalSiteQualifier(sign)
    ? selectedActions[0] : undefined;
  const procedureOwner = localProcedure ?? scheduledProcedureOwner(sign, selectedActions);
  // The independent ordered procedure has one expressly shared locus.
  // Project its selected terminal Site without publishing a medication head.
  const rowSite = site?.attachmentClass !== "procedure" || !!procedureOwner || closedIndicatedProcedureSequence(sign);
  if (site && rowSite) {
    if (site.destination) state.siteLookupRequest = selectedSiteRequest(site.lookupRequest);
    else projectSiteToState(site, state);
  }

  const prn = sign.synsem.valence.prn;
  if (prn) {
    projectPrnToState(prn, state);
  }

  const dose = sign.synsem.head.dose;
  const unresolvedDivision = dose && dose.attachmentClass !== "procedure" && dose.divisionCount !== undefined &&
    dose.clinicalQuantity?.dividedDoseCount !== dose.divisionCount ? dose.divisionInstruction : undefined;
  if (selectedActions.length) {
    const selected = state.selectedInstructionActions ??= [];
    if (!selected.length && selectedActions.length === 1) selected.push(selectedActions[0]);
    else {
      // Keep the first position of each actual head. Its readings are
      // still composed in selection order, never by equal surface text.
      const positions = new Map<AdviceFrame, number>();
      for (let i = 0; i < selected.length; i++) {
        const origin = selectedActionOrigin(selected[i]);
        if (!positions.has(origin)) positions.set(origin, i);
      }
      for (const action of selectedActions) {
        const origin = selectedActionOrigin(action), index = positions.get(origin);
        if (index === undefined) {
          positions.set(origin, selected.length);
          selected.push(action);
        } else selected[index] = mergeSelectedActionReadings(selected[index], action)!;
      }
    }
  }
  state.selectedInstructionRelations = sign.synsem.cont.instructionRelations;
  const technique = sign.synsem.cont.administrationTechnique;
  state.primaryClause.administrationTechnique = technique?.kind === "occlusive-dressing" ||
    technique?.kind === "swish-spit" || technique?.kind === "swish-swallow" ? technique.kind : undefined;
  state.selectedAdministrationHead = state.primaryClause.administrationTechnique ? technique?.head :
    method?.headClass !== "procedure" && method?.actionOwner
      ? selectedActionOccurrences(selectedActions).current(method.actionOwner) : procedureOwner;
  const selectedInstructions = sign.synsem.valence.instructions;
  const instructions = unresolvedDivision
    ? selectedInstructions?.concat(unresolvedDivision) ?? [unresolvedDivision] : selectedInstructions;
  if (instructions?.length) {
    projectInstructionsToState(newInstructions(resolveMaterialPublications(materializeInstructionWording(instructions, presentation), sign.synsem, presentation), state.additionalInstructions), state, sign.synsem, presentation);
  }

  // The selected unheaded Amount has no action graph to carry a
  // directional Clock. Project the same daughter as a local qualifier.
  const qualifiers: CanonicalAdditionalInstructionExpr[] = [];
  if (sign.synsem.head.dose && !selectedActions.length) for (const clock of state.temporalValence?.clocks ?? []) {
    if (!unownedMeasuredClockBound(clock)) continue;
    const { start, end } = clock.sourceRange;
    const text = state.input.slice(start, end);
    // The completed Clock already contains the selected interval. A label
    // made only from its governor and point discards that authored measure.
    const arg = clock.arguments?.length === 1 ? clock.arguments[0] : undefined;
    const i18n = composeLocalizedRecords([getAdviceRelationRealizations(clock.relation)],
      ([relation], locale) => arg?.quantity ? presentation.renderSelectedTime(arg, locale) :
        joinLocalizedTokens(locale, [relation, clock.values[0]]));
    qualifiers.push({ text, i18n, attachment: "administration", frames: [],
      evidence: [{ rule: "hpsg.lex.schedule.relativeClock", lexicalCategory: "instruction",
        spans: [{ start, end, text }] }] });
  }
  if (qualifiers.length)
    projectInstructionsToState(newInstructions(qualifiers, state.additionalInstructions), state, sign.synsem, presentation);
  const patientInstruction = sign.synsem.valence.patientInstruction;
  if (patientInstruction?.text) {
    state.patientInstruction = state.patientInstruction
      ? `${state.patientInstruction}; ${patientInstruction.text}`
      : patientInstruction.text;
  }

  if (sign.synsem.cont.scopedAdministrations?.length) {
    projectScopedAdministrationsToState(sign, state);
  }

  if (dose && dose.attachmentClass !== "procedure") {
    state.selectedInstructionDoseBinding = dose.actionBinding;
    if (selectedReviewOnlyFollowUp(sign, selectedActions, deps.options))
      state.unresolvedFollowUpDose = true;
    const clinical = dose.clinicalQuantity;
    if (clinical) {
      state.primaryClause.clinicalQuantity = cloneClinicalQuantity(clinical);
      if (clinical.status === "resolved" && clinical.projectedDose) {
        state.dose = clinical.projectedDose.value;
        state.unit = clinical.projectedDose.unit;
        // The setters above create the resolved scalar dose. Its authored
        // qualifier belongs to that amount, not just the nonclinical path.
        const comparator = clinical.projectedDose.comparator ?? dose.comparator;
        if (comparator !== undefined && state.primaryClause.dose)
          state.primaryClause.dose.comparator = comparator;
      } else if (clinical.status === "resolved" && dose.range) {
        // The selected range is the dose, including a divided weighted total
        // or an independently authored range beside its rate.
        state.doseRange = dose.range;
        if (dose.unit !== undefined) state.unit = dose.unit;
      } else {
        // A rate or unresolved expression is not a scalar medication dose.
        delete state.primaryClause.dose;
      }
    } else {
      if (dose.value !== undefined) {
        state.dose = dose.value;
      }
      if (dose.range !== undefined) {
        state.doseRange = dose.range;
      }
      if (dose.unit !== undefined) {
        state.unit = dose.unit;
      }
      if (dose.comparator !== undefined) {
        (state.primaryClause.dose ??= {}).comparator = dose.comparator;
      }
      if (dose.defaulted) {
        (state.primaryClause.dose ??= {}).defaulted = true;
        state.primaryClause.dose.defaultedUnit = dose.defaultedUnit;
      }
    }
  }

  if (dose?.allocation && dose.attachmentClass !== "procedure" && state.primaryClause.dose)
    state.primaryClause.dose.allocation = dose.allocation;

  // A selected lexical sign need not have passed through binary composition.
  // Project its temporal valence just as the composed mother would.
  const points = sign.synsem.valence.temporal?.clocks, originalSchedule = sign.synsem.head.schedule;
  const schedule = originalSchedule?.timeOfDay && points?.some(unownedRelativeClock)
    ? scopeClockSchedule(originalSchedule, points) : originalSchedule;
  const rowSchedule = schedule?.attachmentClass !== "procedure" || !!procedureOwner;
  // Keep an unresolved quantity, Clock, or actual preceding administration
  // available for review without publishing that schedule to execution or supply.
  const openSchedule = dose?.unresolvedAmount && dose.attachmentClass !== "procedure" ||
    schedule?.unresolvedClock || schedule?.unresolvedCalendar || schedule?.unresolvedPhaseStart ||
    singleDurationComplement(sign.synsem.valence.temporal, "relative-interval")?.timingReference === "actual-previous";
  const openEvent = !openSchedule && schedule && rowSchedule && selectedUnresolvedEventTiming(sign, selectedActions);
  const provisional = (openSchedule || openEvent) && schedule && rowSchedule ? new ParserState(state.input, tokens) : undefined;
  if (schedule && provisional) {
    applySchedule(provisional, schedule, deps);
    state.primaryClause.provisionalSchedule = provisional.primaryClause.schedule;
  } else if (schedule && rowSchedule) {
    applySchedule(state, schedule, deps);
    const temporal = sign.synsem.valence.temporal;
    if (temporal?.recurrenceRanges?.length === 1 && schedule.frequency !== undefined &&
        schedule.period === 1 && schedule.periodUnit === "d" &&
        schedule.frequencyMax === undefined && schedule.periodMax === undefined && schedule.timingCode !== undefined &&
        schedule.timingCode === timingCodeForDailyFrequency(schedule.frequency))
      state.primaryClause.schedule!.cadenceCodeDerived = true;
    if (temporal?.recurrenceRanges?.length === 2 && conflictingDailyCadence(schedule.timingCode, schedule)) {
      const [start, end] = temporal.recurrenceRanges;
      state.primaryClause.schedule!.independentCadenceConflict = schedule.timingCode;
      state.primaryClause.schedule!.timingText = state.input.slice(start.start, end.end);
      state.warnings.push("Unresolved schedule: conflicting administration frequencies. Confirm the intended frequency.");
    }
    // PRN leaves a scheduled position optional. It does not erase an
    // independently stated exact frequency or turn it into an upper limit.
    const events = schedule.when?.length &&
      (schedule.when.length > 1 || !!schedule.timeOfDay?.length);
    if ((schedule.timeOfDay || events) && temporal?.independentFrequency && !temporal.dailyFrequencyDefault &&
        !schedule.calendarEvents?.length && !schedule.eventAlternatives?.length) {
      // A counted word can carry its frequency directly, without a shorthand.
      // A bare count-selecting cadence or a weekday default cannot furnish it.
      const code = schedule.timingCode ?? (temporal.independentCadence && schedule.frequency !== undefined &&
        temporal.recurrenceRanges?.length === 1 && !temporal.weeklySelectorFrequency && !temporal.countCadences?.length &&
        (events || temporal.clocks?.every(clock => !clock.relation && clock.selectedScope === "administration"))
        ? timingCodeForDailyFrequency(schedule.frequency) : undefined);
      const excessEvents = events && dailyEventCountConflict(schedule, code, schedule.when, schedule.timeOfDay);
      if (excessEvents || dailyClockCountConflict(schedule, code, schedule.timeOfDay, schedule.when, schedule.dayOfMonth)) {
        if (!schedule.timingCode) state.timingCode = code;
        // Each displaced head keeps its measure in the selected wording.
        // FHIR has just one repeat.offset and cannot distribute it differently.
        if (excessEvents && schedule.offset === undefined) {
          const event = sign.synsem.cont.eventSelections?.find(e => e.coordination === "conjunction" &&
            !e.alternativeDaughters && e.representation === "schedule" && distinctPositionOffsets(e.daughters));
          if (event) state.primaryClause.schedule!.timingText = event.sourceText;
          else {
            // Separate governed Events can share one contradictory cadence.
            // Keep their actual displacements in source order for review.
            const selected = sign.synsem.cont.eventSelections;
            if (selected && selected.length > 1 && selected.every(e => e.representation === "schedule" && e.timing) &&
                selected.some(e => e.timing!.schedule.offset !== selected[0].timing!.schedule.offset)) {
              const start = selected[0].source.start, end = selected[selected.length - 1].source.end;
              state.primaryClause.schedule!.timingText = state.input.slice(start, end);
            }
          }
        }
        if (!excessEvents) state.warnings.push(
          "Unresolved schedule (frequency-clock-count-conflict). The clock times exceed the stated daily dose count. Confirm the times or daily count.");
        else state.warnings.push(schedule.timeOfDay?.length
          ? "Unresolved schedule (frequency-clock-count-conflict). The clock times and named events exceed the stated daily dose count. Confirm the times or daily count."
          : "Unresolved schedule (frequency-clock-count-conflict). The named events exceed the stated daily dose count. Confirm the events or daily count.");
      }
    }
    if (schedule.eventAlternatives) {
      let source: ParserState["eventAlternativeSource"], ambiguous = false;
      for (const event of sign.synsem.cont.eventSelections ?? []) {
        if (event.representation !== "schedule" ||
            event.timing?.schedule.eventAlternatives !== schedule.eventAlternatives) continue;
        const daughters = event.alternativeDaughters ?? event.daughters;
        if (source && source !== daughters) { ambiguous = true; break; }
        source = daughters;
      }
      // Transport the selected native occurrence, not equality of option values:
      // its phase-local count may differ while the authored choice stays shared.
      if (!ambiguous && source) state.eventAlternativeSource = source;
    }
  }

  const unresolvedClinicalRanges = sign.synsem.cont.clinicalAdjunct
    ? applyClinicalAdjunct(state, sign.synsem.cont.clinicalAdjunct)
    : [];

  // Leave the unresolved date editable, with its source position
  // intact, just like any other unresolvable clinical qualification.
  if (schedule?.unresolvedCalendar) unresolvedClinicalRanges.push(schedule.unresolvedCalendar);
  // Syntactically recognizing the whole governed constraint is not
  // clinical resolution. Keep the original unresolved argument editable.
  for (const row of sign.synsem.valence.instructions ?? []) {
    if (!row.textualMaximum || row.attachment !== "administration") continue;
    for (const item of row.evidence ?? []) if (item.clinicalKind === "unresolved")
      for (const source of item.spans) unresolvedClinicalRanges.push(source);
  }

  if (sign.warnings?.length) {
    for (const diagnostic of sign.warnings) {
      const warning = typeof diagnostic === "string" ? diagnostic : presentation.renderUnresolvedCycle(diagnostic.reason);
      if (state.warnings.indexOf(warning) === -1) {
        state.warnings.push(warning);
      }
    }
  }

  if (sign.siteTokenIndices?.length) {
    for (const tokenIndex of sign.siteTokenIndices) {
      state.siteTokenIndices.add(tokenIndex);
    }
  }

  for (const tokenIndex of sign.consumedTokenIndices) {
    const token = findTokenByIndex(tokens, tokenIndex);
    const unresolvedClinicalToken = token && unresolvedClinicalRanges.some((range) =>
      token.sourceStart < range.end && range.start < token.sourceEnd
    );
    if (token && !unresolvedClinicalToken) {
      deps.markToken(state, token);
    }
  }

  const writeSchedule = rowSchedule ? scheduleEvidenceWriter(provisional ?? state, tokens, schedule) : undefined;
  const locative = rowSite ? site?.locativeGovernor : undefined;
  const siteRange = site?.range;
  let selectedSiteLead: number | undefined;
  const connectorStarts = locative && siteRange ? new Set<number>() : undefined;
  for (const evidence of sign.evidence) {
    const range = guardEvidenceBounds(evidence);
    if (range ? range.last < range.first : !evidence.tokenIndices.length) continue;
    writeSchedule?.(evidence);
    const startIndex = range ? range.first : Math.min(...evidence.tokenIndices);
    const endIndex = range ? range.last : Math.max(...evidence.tokenIndices);
    if (evidence.lexicalCategory === "connector") connectorStarts?.add(startIndex);
    if (selectedSiteLead === undefined && locative && siteRange && evidence.lexicalCategory === "site") {
      const lead = findTokenByIndex(tokens, startIndex), end = findTokenByIndex(tokens, endIndex);
      // A fused anatomical daughter retains its actual authored governor.
      if (lead && end?.sourceEnd === siteRange.end && lead.sourceEnd <= siteRange.start &&
          resolveActionRelationSurface(normalizeTokenLower(lead)) === locative) selectedSiteLead = startIndex;
    }
    deps.recordEvidence(
      state,
      evidence.rule,
      startIndex,
      endIndex,
      evidence.scheduleFields,
      evidence.lexicalCategory,
      evidence.coordination
    );
    if (prn?.sourceRange && state.primaryClause.prn && evidence.lexicalCategory === "prn") {
      const projected = state.primaryClause.evidence[state.primaryClause.evidence.length - 1];
      const spans = projected.spans.filter(span =>
        span.start === prn.sourceRange!.start && span.end === prn.sourceRange!.end);
      if (spans.length) (state.primaryClause.prn.evidence ??= []).push({
        ...projected, spans: spans.map(span => ({ ...span }))
      });
    }
  }
  if (selectedSiteLead !== undefined && !connectorStarts?.has(selectedSiteLead))
    deps.recordEvidence(state, "hpsg.lex.site.governor", selectedSiteLead, selectedSiteLead, undefined, "connector");
  // Coded executable Timing cannot carry provisional times. Keep each
  // original timing span with its selected evidence in the review text.
  if (provisional && schedule?.sourceRanges?.length) {
    const ranges: TextRange[] = [];
    const temporal = sign.synsem.valence.temporal, projected = state.primaryClause.provisionalSchedule;
    const course = openEvent && explicitScalarTreatmentCourse(sign.synsem);
    // The unresolved Event has its own review instruction. A disjoint,
    // explicitly governed course already survives as a typed provisional
    // bound, with its own source evidence; it is not another instruction.
    const retainedCourse = course && course.sourceRange.start >= openEvent.source.end &&
      projected?.duration === schedule.duration &&
      projected?.durationUnit === schedule.durationUnit ? course.sourceRange : undefined;
    // The provisional schedule already contains this whole unqualified
    // cadence. Its separate uncomputable Event remains editable as before.
    const cadence = openEvent && temporal?.independentFrequency && temporal.independentCadence &&
      temporal.recurrenceRanges?.length === 1 && schedule.sourceRanges.length === 1 &&
      schedule.frequency !== undefined && projected?.frequency === schedule.frequency &&
      schedule.period !== undefined && projected.period === schedule.period &&
      schedule.periodUnit !== undefined && projected.periodUnit === schedule.periodUnit &&
      Object.keys(schedule).every(k => k === "frequency" || k === "period" || k === "periodUnit" ||
        k === "attachmentClass" || k === "sourceRanges") ? temporal.recurrenceRanges[0] : undefined;
    const retained = retainedCourse ?? cadence;
    for (const range of schedule.sourceRanges) {
      if (retained && range.start === retained.start && range.end === retained.end) continue;
      if (schedule.unresolvedCalendar && schedule.unresolvedCalendar.start === range.start &&
          schedule.unresolvedCalendar.end === range.end) continue;
      // The earlier Clock remains in provisional evidence. Only the local
      // reference was authored on this unmeasured continuation.
      if (dose?.unresolvedAmount === "missing-unit" && sign.tokens.length &&
          range.end <= sign.tokens[0].sourceStart) continue;
      ranges.push(range);
    }
    const evidence = state.primaryClause.provisionalSchedule?.evidence;
    // Schedule evidence carries no lexical instruction category. Its
    // membership cannot separate otherwise equal provisional text rows.
    const pending = ranges.map(range => ({ range, text: state.input.slice(range.start, range.end),
      attachment: "administration" as const, evidence: evidence && new Array<CanonicalEvidence>() }));
    const rows = newInstructions(pending, state.primaryClause.additionalInstructions ?? []);
    if (evidence?.length && rows.length) {
      const owners = containingRanges(rows.map(row => row.range));
      const last = new Map<number, number>();
      // Visit in proof order. A row gets a proof only once even if several
      // of its spans lie inside the same authored range.
      for (let i = 0; i < evidence.length; i++) {
        const item = evidence[i];
        for (const span of item.spans) owners(span.start, span.end, index => {
          if (last.get(index) !== i) rows[index].evidence!.push(item);
          last.set(index, i);
        });
      }
    }
    if (rows.length) projectInstructionsToState(rows, state, sign.synsem, presentation);
  }
}

/** Selected utterance relations distinguish explicitly independent ownership
 * from shared lexical evidence. Equal quantities never establish either. */
export function utteranceProjectionOwners(value: HpsgUtterance) {
  let owners: Map<object, CanonicalEvidence | undefined> | undefined;
  let repeats: Map<number, AdviceFrame> | undefined;
  let care: Map<number, AdviceFrame> | undefined;
  for (const link of value.links) {
    if (link.kind !== "sequence" && link.kind !== "independent") continue;
    const left = value.members[link.from], right = value.members[link.to], a = left.synsem, b = right.synsem;
    // Only a selected independent or ordered edge can separate the undosed
    // elapsed action from an affirmative dose. Standalone and alternative
    // procedures have no such recipient and keep their original reading.
    if (!left.choice && !right.choice && left.authored !== false && right.authored !== false) {
      recordCare(link.from, a, b);
      recordCare(link.to, b, a);
    }
    if (link.kind !== "sequence") continue;
    share(a.head.dose?.actionBinding?.argument ?? a.head.dose, b.head.dose?.actionBinding?.argument ?? b.head.dose);
    share(a.head.method, b.head.method);
    if (link.repeatedAdministration && a.head.method && a.head.method === b.head.method &&
        a.head.dose && a.head.dose === b.head.dose)
      (repeats ??= new Map()).set(link.to, link.repeatedAdministration);
    share(a.head.route, b.head.route);
    share(a.valence.site, b.valence.site);
  }
  return (owners || care) && { owners, repeats, care };

  function recordCare(index: number, local: HpsgSign["synsem"], peer: HpsgSign["synsem"]) {
    const dose = peer.head.dose, binding = dose?.actionBinding;
    if (local.head.dose || local.head.method || local.head.route || local.head.schedule ||
        !binding || binding.preparation || !dose?.unit || dose.unresolvedAmount || dose.defaulted ||
        binding.frame.polarity || binding.frame.modality || binding.frame.force !== AdviceForce.Sequence ||
        !binding.argument.quantity) return;
    const frame = independentGovernedDurationAction(local);
    if (frame) (care ??= new Map()).set(index, frame);
  }

  function share(source?: object, target?: object): void {
    if (source && source === target) (owners ??= new Map()).set(source, undefined);
  }
}

/** A sequence can select the same lexical object from more than one
 * member. Carry only that object's original evidence into its other
 * projections. Equal text, units or target codes do not license sharing. */
export function projectSequenceEvidence(
  sign: HpsgSign, clause: CanonicalSigClause, owners: Map<object, CanonicalEvidence | undefined>
): void {
  const { head, valence } = sign.synsem;
  const argument = head.dose?.actionBinding?.argument;
  const ranges = valence.temporal?.doseRanges;
  record("dose", argument ?? head.dose, argument?.span ?? (ranges?.length === 1 ? ranges[0] : undefined));
  record("method", head.method, head.method?.sourceRange);
  record("site", valence.site, valence.site?.range);
  record("route", head.route, head.route?.sourceRange);

  function record(field: "dose" | "method" | "site" | "route", owner?: object, range?: TextRange): void {
    const projected = clause[field];
    if (!owner || !owners.has(owner) || !projected || projected.evidence?.length) return;
    const evidence = owners.get(owner);
    if (!evidence && range) {
      for (const local of clause.evidence) {
        // A method or anatomical target can supply an implicit route. Keep
        // its actual lexical role rather than fabricating a route token.
        if (local.lexicalCategory !== field && !(field === "route" &&
            (local.lexicalCategory === "method" || local.lexicalCategory === "site"))) continue;
        const span = local.spans[0];
        if (local.spans.length !== 1 || span.start > range.start || span.end < range.end) continue;
        owners.set(owner, local);
        projected.evidence = [{ ...local, spans: [{ ...span }] }];
        return;
      }
    }
    if (!evidence) return;
    const inherited = { ...evidence, spans: [{ ...evidence.spans[0] }] };
    projected.evidence = [inherited];
    for (const item of clause.evidence)
      if (item.lexicalCategory === inherited.lexicalCategory && item.spans[0]?.start === inherited.spans[0].start &&
          item.spans[0].end === inherited.spans[0].end) return;
    clause.evidence.push(inherited);
  }
}

function cloneAdministrationTarget(site: CanonicalSiteExpr): CanonicalSiteExpr {
  return {
    ...site,
    i18n: site.i18n ? { ...site.i18n } : undefined,
    coding: site.coding ? {
      ...site.coding,
      i18n: site.coding.i18n ? { ...site.coding.i18n } : undefined
    } : undefined,
    spatialRelation: site.spatialRelation ? { ...selectedSpatialRelation(site.spatialRelation) } : undefined,
    ...(site.restrictions?.length ? {
      restrictions: cloneSiteRestrictions(site.restrictions)
    } : {}),
    evidence: site.evidence?.map((item) => ({
      ...item,
      spans: item.spans.map((span) => ({ ...span }))
    })),
    range: site.range ? { ...site.range } : undefined
  };
}

function cloneAdministrationTargetGroup(
  group: CanonicalAdministrationTargetGroup
): CanonicalAdministrationTargetGroup {
  return {
    coordination: group.coordination,
    sourceText: group.sourceText,
    range: group.range ? { ...group.range } : undefined,
    targets: group.targets.map(cloneAdministrationTarget)
  };
}

/** The selected member of a retained source conjunction, without inferring a
 * new target from coding, text, or a later rendering. */
export function selectedAdministrationTargetIndex(clause: CanonicalSigClause): number | undefined {
  const group = clause.administrationTargetGroup;
  if (!clause.site || !group || group.coordination !== "conjunction") return undefined;
  const index = group.targets.findIndex(target => equalStructuredValues(clause.site, target));
  return index < 0 ? undefined : index;
}

/**
 * Return the FHIR projection alternatives licensed by the typed HPSG site
 * coordination. A disjunction is deliberately one retained canonical clause;
 * it is never converted into simultaneous administrations.
 */
export function unexpandedAdministrationTargets(
  clauses: readonly CanonicalSigClause[]
): readonly CanonicalSiteExpr[] | undefined {
  const clause = clauses.find((candidate) => candidate.administrationTargetGroup);
  const group = clause?.administrationTargetGroup;
  if (!group || group.coordination !== "conjunction" || group.targets.length < 2 ||
      clause?.dose?.allocation === "total") {
    return undefined;
  }
  // A scoped daughter retains the complete authored group, but already owns
  // one selected target. Later FHIR projection must not expand it again.
  if (selectedAdministrationTargetIndex(clause) !== undefined) {
    return undefined;
  }
  return group.targets;
}

export function administrationTargetProjections(
  clauses: readonly CanonicalSigClause[]
): Array<CanonicalSiteExpr | undefined> {
  return unexpandedAdministrationTargets(clauses)?.map(cloneAdministrationTarget) ?? [undefined];
}

/** Pure pre-FHIR projection from one typed conjunction to one singular site. */
export function projectAdministrationTargetClauses(
  clauses: readonly CanonicalSigClause[],
  target: CanonicalSiteExpr | undefined
): CanonicalSigClause[] {
  if (!target) return clauses.slice();
  return clauses.map((clause) => {
    const group = clause.administrationTargetGroup;
    if (!group || group.coordination !== "conjunction") return clause;
    const targetIndex = group.targets.findIndex(candidate => equalStructuredValues(candidate, target));
    const shared = clause.schedule?.sharedCount;
    const schedule = shared && targetIndex >= 0 && selectedAdministrationTargetIndex(clause) === undefined
      ? { ...clause.schedule, sharedCount: { ...shared, groupId: `${shared.groupId}:target:${targetIndex}` } }
      : clause.schedule;
    return {
      ...clause,
      schedule,
      site: cloneAdministrationTarget(target),
      administrationTargetGroup: cloneAdministrationTargetGroup(group)
    };
  });
}
