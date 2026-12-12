import { hasProcedureSpan, procedureRun, selectedLocalSite } from "./procedure-spans";
import { closedAdjunctDependencies } from "./adjunct-dependencies";
import { hasAdviceArgumentFacts, preservesAdviceFrameFacts } from "../advice";
import { providerReads, providerRevision } from "../native-callbacks";
import { isNativeUnificationContext, canPlanNativeUnification, nativeDependencyOptions, nativeGrammarCallbacks } from "./native-unification-context";
import { selectedUnitPeriod } from "./quantity-lexicon";
import { LexKind } from "../lexer/token-types";
import { getSiteMeaningCandidates, getTimingAbbreviationMeaning } from "../lexer/meaning";
import { mealPatternRelation, refineMealPatternMember } from "./meal-pattern";
import { ownedClinicalSourceRanges, sourceLength, uniqueIndependentMaximum } from "./chart";
import { prnAt } from "./rules/prn-rules";
import { bareWithholdingAction, generalEventOperandClosed, intrinsicConditionMarkerAt } from "./constructions";
import type { HpsgActiveConstraint, HpsgRestrictedProduction } from "./signature";
import { equalStructuredValues } from "../stable-structure";
import { convertQuantityValue, sameConvertedQuantityValue } from "../utils/units";
import { cadenceTimeArgument, isCadenceArgument, modalRepeatCadence } from "./cadence-argument";
import { measuredModalRepeat, isDirectElapsedRepeat, isElapsedRepeatReference } from "../instruction-concept-terminology";
import { isRepeatedAdministrationAction } from "../instruction-action-terminology";
import { buildTranslationPrimitiveElement } from "../fhir-translations";
import { argumentEventTiming, codingEquivalent, frameActionDefinition } from "../instruction-graph-ownership";
import { isSupplementalHydrationInstruction } from "../instruction-graph";
import { bilateralBodySiteTargets, bodySiteSelectionIncludes, disjointBodySiteSelections, doseUnitUsesTargetScope, lateralBodySiteDefinition, getBodySiteAdministrationTargetCount } from "../body-site-target";
import { normalizeBodySiteKey } from "../maps";
import { eventChoiceBranch, eventChoiceGroup, memberSigns, utteranceAdjunctSigns, type HpsgRecipientDomain, type HpsgUtteranceAdjunct, type HpsgUtterance, type HpsgUtteranceMember, type HpsgUtteranceLink } from "./utterance-model";
import type { AdviceArgument, AdviceFrame, BodySiteCode, CanonicalSiteExpr, MedicationCondition, ParseOptions, TextRange } from "../types";
import { AdviceArgumentRole, AdviceRelation, AdvicePolarity, AdviceForce, EventTiming, FhirDayOfWeek, FhirPeriodUnit, RouteCode } from "../types";
import { elapsedDurationInUnit, type HpsgClauseContext } from "./rule-context";
import type { HpsgAdministrationTargetFeature, HpsgClockDaughter, HpsgClinicalAdjunctFeature, HpsgClosedInstructionCondition, HpsgInstructionConditionDaughter, HpsgInstructionCoordination, HpsgInstructionRelation, HpsgMotherAcceptance, HpsgPhraseRule, HpsgScheduleConstraintDaughter, HpsgScheduleFeature, HpsgSign, HpsgSynsem } from "./signature";
import { combineSignFeatureStructures, synsemFeatureStructure } from "./feature-structure";
import { qualifiesDaypartEvent, applySelectedRuntimeQuantity, selectedRepeatAmount, elapsedDoseOperand, combineSigns, complementaryAdministrationFlow, fixedClockEventAdjunctSynsem, measuredIndication, nestedProcedureTiming, pendingConditionalTarget, targetConditions, procedureOwnsMethodRoute, refinedDefaultCadenceSynsem, selectedMedicationCalendarTarget, selectAlternativeCondition, selectedCourseEndResult, selectedConditionPredicateSign, selectedDirectiveClosure, durationProcedure, selectedProcedureAlternative, selectedProcedureActivities, unfilledModalAdministration, guardedWarningCoordination, unifySynsem, localPreparationSchedule } from "./unification";
import { internalPreparationCadence, selectedCadenceTimeArgument } from "./cadence-argument";
import { preparationDayChoice, ownsProcedureIndication, selectLocalActionAdjuncts, intrinsicPreparationAmount, boundApplicationSupport, detachedVerbalTreatmentSite, repeatIndicationWithCadence, selectedPrnRepeatTime, selectedReciprocalPreparation, selectsCompleteSite, hasOpenActionDose, intrinsicActionDirective, preserveSelectedActionOrigin, publishSelectedAdministrationAction, publishSelectedActionOccurrences, selectedEventChoiceHeadArgument, selectedEventCourseRange, selectedPreparedUseImmediateArgument, selectActionArgument, selectActionArguments, unannotatedCoordinatedArgument, selectCoordinatedAdministrationComplements, sharedEventArguments, selectedActionAttachment, selectedActionLocalDuration, selectedActionOccurrences, selectedActionWeekdayTime, selectedActionOrigin, selectedActionPredecessor, selectedActionOwnsMethod } from "./action-binding";
import { hasOpenInstructionDirective, hasUnresolvedWarningBoundary, requiresSharedNegativeCoordination, temporalArgument } from "./action-directives";
import { selectedActionLink, elapsedRepeatHead, pendingRepeatCadence, timedNominalRepeat, measuredPrnRepeatCadence, procedureOperand, timedRepeatWithProcedure, measuredRepeatBinding, selectedRepeatObjectMeasure, predicateSelectsRepeat, postposedRepeatIndication, referencedAdministrationDaughter, mergeInstructionAmounts, unmeasuredRepeat, measuredRepeat, selectClockDaughters, selectDirectEventAnchors, selectEventDaughters, selectScheduleConstraintDaughters, selectedMethodScopePair, scopeSelectedRoute } from "./action-scope";
import { hasRecurringSchedule, hasRecurringTiming } from "./schedule-recurrence";
import { isCalendarGovernor, selectedRegimenEventNominal, type HpsgEventSelection } from "./event-constituents";
import { guardedRepeatTime, endsInImmediateDoseGuard, composeInstructionRelations, hasOpenInstructionRelation, ownsAdministrationAmount } from "./instruction-relations";
import { elapsedComplement, hasGenericMealAnchor, frontedElapsedComplement, bindAdministrationDuration, bindCivilDayOnset, closeRelativeAdministrationPoint, relativeDayOffset, RELATIVE_ADMINISTRATION_POINT_RULE, selectClauseDurationValence, selectedNextDayEventCount, selectedRelativePhaseInterval } from "./duration-valence";
import { selectCalendarRestriction } from "./calendar-restriction";
import { eventAlternativeScheduleProjections } from "../regimen/coordination-scope";
import { selectHpsgClauseDefaults } from "./defaults";
import { targetSelectsClock } from "../timing-summary";
import { coordinationConnectorKind, clockHourInRange, parseClockToken, INSTRUCTION_NOMINAL_ARTICLES, MEDICATION_OBJECT_FILLERS, normalizeTokenLower, DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS, MEAL_TIMING_BY_RELATION, TIMING_ANAPHORA_PHRASES } from "./lexical-classes";

const clauseMembers = new WeakMap<HpsgSign, HpsgUtteranceMember>();
// Meaning stays in the typed link. This map retains its actual lexical daughter
// for later reference-valence composition, just as memberSigns retains clauses.
const connectiveSigns = new WeakMap<object, HpsgSign>();
function selectedConnective(sign: HpsgSign, value: NonNullable<HpsgUtterance["pending"]>) {
  connectiveSigns.set(value, sign);
  return value;
}
function movedLink(
  link: HpsgUtteranceLink, from: number, to: number, cadenceDonor: number | null | undefined = link.cadenceDonor
): HpsgUtteranceLink {
  if (from === link.from && to === link.to && cadenceDonor === link.cadenceDonor) return link;
  const result: HpsgUtteranceLink = Object.assign({}, link, { from, to });
  const daughter = connectiveSigns.get(link);
  if (cadenceDonor == null) delete result.cadenceDonor;
  else result.cadenceDonor = cadenceDonor;
  if (daughter) connectiveSigns.set(result, daughter);
  return result;
}

function sourceRange(sign: HpsgSign): TextRange {
  return { start: sign.tokens[0].sourceStart, end: sign.tokens[sign.tokens.length - 1].sourceEnd };
}
function closedWithholding(sign: HpsgSign): boolean {
  const s = sign.synsem;
  // A withholding head cannot expose an independent clause while its actual
  // target or Time remains outside that constituent.
  const directives = s.valence.instructionDirectives;
  if (directives) for (const directive of directives) {
    if (directive.frame.predicate.semanticClass !== "withhold-administration") continue;
    // A sibling's Time may still be part of a coordinated Take. Its
    // open slot says nothing about the selected Hold's own complements.
    const holds = directives.length === 1 ? directives :
      directives.filter(item => item.frame.predicate.semanticClass === "withhold-administration");
    return selectedDirectiveClosure(sign, holds).closed;
  }
  return true;
}
function closedValence(s: HpsgSynsem, lateralComplement = false, doseOwner?: HpsgSynsem): boolean {
  return !s.nonlocal?.scopeRequirements?.length && !s.cont.coordinationMarker &&
    !s.cont.instructionRelationMarkers?.some(link => link.kind === AdviceRelation.Then &&
      !(link.implicit && pendingConditionalTarget(s) &&
        s.valence.instructionConditionAntecedents?.some(condition =>
          condition.sourceStart <= link.sourceRange.start && link.sourceRange.end <= condition.sourceEnd &&
          condition.sourceEnd <= condition.targetStart))) && !s.valence.opaqueInstruction &&
    !s.valence.instructionCondition && !s.valence.maximumBound && !s.valence.instructionSiteEllipsis &&
    (lateralComplement || !s.valence.site?.lateralComplementRequired) &&
    // An elided dose may discharge against its actual predecessor only
    // while the selected binding and Method both remain identical.
    !hasOpenActionDose(doseOwner && s.head.dose === doseOwner.head.dose && s.head.method === doseOwner.head.method
      ? doseOwner : s) && !hasOpenInstructionDirective(s) && !hasOpenInstructionRelation(s) &&
    (!s.cont.eventSyntax || s.cont.eventSyntax.kind === "phrase");
}
function closed(sign: HpsgSign, lateralComplement = false, doseOwner?: HpsgSynsem): boolean {
  if (!closedWithholding(sign) || !closedValence(sign.synsem, lateralComplement, doseOwner)) return false;
  // A selected recipient can begin with a complete anatomical noun.
  // The head's own Site slot remains open until the daughter includes
  // the whole selected complement, including any local restriction.
  const site = sign.synsem.valence.site;
  if (site?.actionOwner && site.range) for (const arg of site.actionOwner.args) {
    if (arg.role === AdviceArgumentRole.Site && arg.span && arg.span.start <= site.range.start &&
        site.range.end <= arg.span.end && arg.span.end > sign.tokens[sign.tokens.length - 1].sourceEnd &&
        // A governor can provisionally select raw text across the next
        // Amount. Only facts of the nominal itself license its full span.
        hasAdviceArgumentFacts({ ...arg, relation: undefined }) && nativeGrammarCallbacks()) return false;
  }
  return true;
}
function administrationDaughter(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  return Boolean(cont.utterance ||
    head.dose && (head.dose.value !== undefined || head.dose.range || head.dose.clinicalQuantity || head.dose.unresolvedAmount) ||
    head.method && (head.schedule || valence.site || head.method.doseReference ||
      cont.eventSelections?.some(event => event.coordination === "disjunction")));
}
/** A dual-use Method with a selected direct anatomical object does not by
 * itself establish an independent medication recipient. An actual selected
 * Amount, Time, administration reference, route or treatment relation still
 * licenses the ordinary medication readings. */
function closedDirectProcedure(synsem: HpsgSynsem, paired = false): boolean {
  return !synsem.head.schedule && !synsem.valence.prn && directProcedureSite(synsem, paired);
}
function directProcedureSite(synsem: HpsgSynsem, paired: boolean): boolean {
  const { head, valence, cont } = synsem;
  const method = head.method, site = valence.site;
  const owner = site?.actionOwner;
  if (!method?.procedureHead || !site || !owner || method.doseReference || head.dose ||
      site.administrationOwner || site.locativeGovernor || site.preparationHeads?.length ||
      valence.instructionReferences?.length || cont.clinicalAdjunct || cont.condition ||
      !selectedActionOwnsMethod(owner, method) || owner.predicate.semanticClass === "administration") return false;
  const range = site.nominalRange ?? site.range, route = head.route, anchor = site.range;
  if (!range || !anchor) return false;
  if (route && !(paired && procedureOwnsMethodRoute(head, [owner], site))) {
    // A Route supplied by the anatomical daughter is not independent.
    // With a measured recipient, check the joint Method scope as well.
    if (route.code !== site.routeHint || route.productFormKey ||
        route.sourceRange?.start !== anchor.start || route.sourceRange.end !== anchor.end) return false;
    for (const source of route.sourceRanges ?? [])
      if (source.start !== anchor.start || source.end !== anchor.end) return false;
  }
  let directSite = false;
  for (const argument of owner.args) {
    if (argument.role === AdviceArgumentRole.Amount || argument.role === AdviceArgumentRole.Object ||
        argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Theme) return false;
    if (argument.role === AdviceArgumentRole.Site && !argument.relation && argument.span &&
        argument.span.start === range.start && argument.span.end === range.end) directSite = true;
  }
  return directSite;
}

function postposedRepeatGuard(s: HpsgSynsem, frame: AdviceFrame) {
  const scopes = s.cont.scopedAdministrations;
  if (scopes?.length !== 1) return;
  const guard = scopes[0].condition;
  if (guard.predicate && predicateSelectsRepeat(frame, guard)) return guard;
}

/** The local indication may already be on Repeat or still modify
 * its nominal. A separate administration binding keeps its own Dose. */
function indicatedRepeatOperand(s: HpsgSynsem, action: AdviceFrame, end: number): boolean {
  if (action.predicate.semanticClass !== "repeat" || action.polarity === AdvicePolarity.Negate ||
      action.modality || action.span.end > end || measuredRepeatBinding(s)) return false;
  if (action.args.some(isCadenceArgument)) return !!(selectedPrnRepeatTime(action) || postposedRepeatGuard(s, action));
  const scope = s.cont.scopedAdministrations?.length === 1 && s.cont.scopedAdministrations[0];
  if (scope && scope.condition.sourceEnd <= end && scope.head.schedule?.period &&
      scope.condition.targetStart < scope.condition.sourceStart &&
      scope.condition.frames.length === 1 && selectedActionOrigin(scope.condition.frames[0]) === selectedActionOrigin(action))
    return true;
  if (!s.valence.temporal?.independentCadence) return false;
  const indication = s.valence.prn?.sourceRange;
  return repeatIndicationWithCadence(s, action) || !!(indication && action.span.end <= indication.start &&
    indication.end <= end && s.valence.temporal.recurrenceRanges?.some(range =>
      action.span.end <= range.start && range.end <= end));
}

/** A selected recurrence closes its own procedure's Time domain. */
function timedRepeatProcedure(value: HpsgSynsem): boolean {
  const actions = value.valence.instructionActions;
  if (actions?.length !== 1 || value.head.dose && value.head.dose.attachmentClass !== "procedure") return false;
  const frame = actions[0];
  return timedNominalRepeat(frame) || !!selectedPrnRepeatTime(frame) ||
    frame.args.some(isCadenceArgument) && !!postposedRepeatGuard(value, frame);
}

/** A guarded Repeat or one with a locally timed nominal can
 * supply a choice branch. Neither inherits the other branch's Dose
 * or calendar. */
function repeatChoiceOperand(sign: HpsgSign, allowGuard = true): boolean {
  const { head, valence, cont } = sign.synsem, actions = valence.instructionActions;
  if (actions?.length !== 1 || cont.utterance) return false;
  const frame = actions[0];
  // A procedural Amount can travel on its own bound feature. It
  // contributes no independent administration to this alternative.
  if (head.dose && !(head.dose.attachmentClass === "procedure" &&
      head.dose.actionBinding?.argument === frame.args[0] && timedNominalRepeat(frame))) return false;
  if (frame.polarity === AdvicePolarity.Negate || frame.predicate.semanticClass !== "repeat") return false;
  let end = frame.span.end;
  if (cont.condition || cont.scopedAdministrations?.length ||
      !selectedPrnRepeatTime(frame) && !timedNominalRepeat(frame)) {
    // A leading Repeat with its own cadence closes at its selected
    // predicate and can stand opposite an independent medication.
    const guard = (allowGuard || frame.args.some(isCadenceArgument)) && postposedRepeatGuard(sign.synsem, frame);
    if (!guard) return false;
    end = Math.max(end, guard.sourceEnd);
  }
  const boundary = sourceRange(sign).end;
  if (!head.schedule) return end === boundary && closed(sign);
  const limit = head.schedule.sourceRanges?.[0];
  return !!limit && end <= limit.start && limit.end === boundary && selectedOccurrenceCount(sign) &&
    !hasScheduleKeys(head.schedule, CADENCE) && closed(sign);
}

function instructionAlternativeOperand(sign: HpsgSign): boolean {
  return repeatChoiceOperand(sign) || !!durationProcedure(sign.synsem) && closed(sign);
}
function leadingProcedureOperand(sign: HpsgSign, link: HpsgUtterance["pending"]): boolean {
  if (!link || link.condition || sign.span.start !== 0) return false;
  if (link.kind !== "alternative") return !!preparationDayChoice(sign.synsem) &&
    independentlyScheduledPreparation(sign.synsem);
  if (link.implicit) return false;
  return !sign.synsem.head.schedule && repeatChoiceOperand(sign, false) ||
    (!!durationProcedure(sign.synsem) || sign.synsem.head.dose?.attachmentClass === "procedure" &&
      independentlyScheduledPreparation(sign.synsem, true)) && closed(sign);
}
function administration(sign: HpsgSign): boolean {
  if (!administrationDaughter(sign)) return false;
  if (sign.synsem.cont.utterance) return !sign.synsem.cont.utterance.pending;
  const { head, valence } = sign.synsem;
  if (head.method && valence.instructionActions?.some(frame =>
      frame.polarity === AdvicePolarity.Negate && selectedActionOwnsMethod(frame, head.method!))) return false;
  if (!closed(sign) || head.method?.headClass === "procedure" || head.dose?.attachmentClass === "procedure") return false;
  if (closedDirectProcedure(sign.synsem)) return false;
  // An unbound measure inside the selected Repeat Object cannot
  // simultaneously serve as the Amount of an independent administration.
  if (head.dose && !head.dose.actionBinding && valence.instructionActions?.length) {
    const range = doseSource(sign);
    if (range) for (const action of valence.instructionActions) {
      const measure = selectedRepeatObjectMeasure(action);
      if (measure?.start === range.start && measure.end === range.end) return false;
    }
  }
  if (head.dose && (head.dose.value !== undefined || head.dose.range || head.dose.clinicalQuantity || head.dose.unresolvedAmount) ||
      head.method && (head.schedule || valence.site || repeatedEventHeadAdjunct(sign.synsem))) return true;
  const reference = head.method?.doseReference;
  if (!reference || head.method?.headClass !== "administration") return false;
  // A complete selected medication reference is an administration without
  // inventing a numeric Amount. The bare lexical head is not yet complete.
  const closure = selectedDirectiveClosure(sign), origin = selectedActionOrigin(reference.frame);
  return closure.closed && closure.heads.some(directive => selectedActionOrigin(directive.frame) === origin);
}
/** An authored Amount can carry a side whose anatomical head is still open. */
function lateralSiteFragment(sign: HpsgSign): boolean {
  const s = sign.synsem, amount = s.head.dose;
  return !s.cont.utterance && Boolean(s.valence.site?.lateralComplement) &&
    Boolean(amount && !amount.defaulted && amount.attachmentClass !== "procedure" && s.head.method?.headClass !== "procedure" &&
      (amount.value !== undefined || amount.range || amount.clinicalQuantity)) && closed(sign, true) &&
    Boolean(s.valence.temporal?.doseRanges?.some(range =>
      sign.tokens[0].sourceStart <= range.start && range.end <= sign.tokens[sign.tokens.length - 1].sourceEnd));
}
/** A selected anatomical complement can retain an omitted administration head.
 * Its actual preceding Wait/Then daughter must discharge that obligation. */
function recipientFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.cont.utterance && !s.head.method && !s.head.dose &&
    Boolean(s.valence.site?.range && s.valence.site.attachmentClass !== "procedure") && closed(sign);
}
/** A coordinated recipient can select an independent recurrence while
 * leaving its Method and Amount open. The actual donor is checked at join. */
function timedRecipientFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.head.method && !s.head.dose && !!s.valence.site && !s.valence.site.actionOwner &&
    s.head.schedule?.attachmentClass !== "procedure" && hasRecurringTiming(s.head.schedule) &&
    recipientFragment(sign);
}
/** A direct NEXT daypart leaves its administration head open. It
 * is not a second clock on the preceding civil day. */
function nextDayFragment(sign: HpsgSign): boolean {
  const s = sign.synsem, t = s.valence.temporal, onset = t?.dayOnset;
  const schedule = s.head.schedule;
  return Boolean(onset?.event && !t?.independentPhaseOrigin && t?.singleDayOnset &&
    schedule?.phaseStartReference === "treatment-day-start" && schedule.when?.length === 1 &&
    schedule.when[0] === onset.event && !schedule.timeOfDay?.length &&
    !s.head.method && !s.head.dose && !s.cont.utterance && !s.valence.site &&
    !s.valence.instructionActions?.length && !s.valence.prn &&
    t.eventAnchors?.length === 1 && t.eventAnchors[0].onset && !t.eventAnchors[0].owner &&
    t.eventAnchors[0].event === onset.event && t.eventAnchors[0].sourceRange.start === onset.sourceRange.start &&
    t.eventAnchors[0].sourceRange.end === onset.sourceRange.end && closed(sign));
}

function eventFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.head.method && !s.head.dose && !s.valence.site &&
    Boolean(s.head.schedule?.calendarEvents?.length || s.head.schedule?.dayOfWeek?.length ||
      s.cont.eventSelections?.length && s.cont.eventSelections.every(event => event.representation === "schedule")) && closed(sign);
}
/** An actual Activity Time awaits the administration head of its coordination. */
function pendingActivityTime(sign: HpsgSign): boolean {
  const s = sign.synsem, events = s.cont.eventSelections;
  return !s.cont.utterance && !s.head.method && !s.head.dose && !s.valence.site &&
    !s.valence.instructionActions?.length && Boolean(events?.length && events.every(event =>
      event.representation === "instruction" && !event.owner && event.timing?.schedule.activityTiming?.length)) && closed(sign);
}
function measuredActivityTime(sign: HpsgSign): boolean {
  const events = sign.synsem.cont.eventSelections;
  return events?.length === 1 && events[0].daughters.length === 1 &&
    !!events[0].daughters[0].quantity && pendingActivityTime(sign);
}
function independentClockTime(sign: HpsgSign): boolean {
  return clockFragment(sign) &&
    !!sign.synsem.valence.temporal?.clocks?.every(clock => !clock.relation && clock.selectedScope !== "procedure");
}
/** A bare registered Time can be the second nominal in Clock OR Event.
 * Only a complete nominal under that selected coordination fills the slot. */
function bareEventFragment(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem, anchors = valence.temporal?.eventAnchors;
  if (head.schedule?.when?.length !== 1 || head.schedule.timeOfDay?.length ||
      anchors?.length !== 1 || !anchors[0].bare || anchors[0].onset || anchors[0].owner ||
      anchors[0].event !== head.schedule.when[0] || anchors[0].event === EventTiming.Immediate ||
      cont.eventSelections?.length || cont.utterance || valence.prn || valence.instructions?.length) return false;
  return scheduleAdjunct(sign);
}
/** Resolve the Event before the ordinary coordinated-argument rule.
 * The two selected complements then exhaust a provisional Time spanning OR. */
function clockAlternativeEvent(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: TextRange, context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const prior = left.synsem, next = right.synsem;
  if (!prior.valence.temporal?.clocks?.some(clock => clock.selectedScope === "administration" &&
      clock.sourceRange.end <= link.start &&
      clock.values.some(value => (prior.head.schedule?.timeOfDay?.indexOf(value) ?? -1) >= 0))) return undefined;
  const anchor = next.valence.temporal!.eventAnchors![0];
  if (anchor.sourceRange.start < link.end) return undefined;
  const indices = collectTokenIndicesInRange(memberSigns.get(right)!.tokens, anchor.sourceRange.start, anchor.sourceRange.end);
  if (!indices.length) return undefined;
  const selected = selectedRegimenEventNominal(context, indices[0], indices[indices.length - 1] + 1, anchor.event);
  if (!selected?.cont.eventSelections?.length || selected.head.schedule?.when?.[0] !== anchor.event) return undefined;
  return changedMember(right, { ...next,
    valence: { ...next.valence, temporal: { ...next.valence.temporal,
      eventAnchors: selected.valence.temporal?.eventAnchors } },
    cont: { ...next.cont, eventSelections: selected.cont.eventSelections } });
}
function clockFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.head.method && !s.head.dose && !s.valence.site &&
    !s.valence.instructionActions?.length && Boolean(s.head.schedule?.timeOfDay?.length) && closed(sign);
}
/** This is an open coordination body, not a closed administration. Its
 * provisional lexical head is outside the Amount and its own Time and
 * must be discharged by a selected calendar-day predicate on the left. */
function pendingCalendarAmount(sign: HpsgSign): boolean {
  const s = sign.synsem, dose = s.head.dose, binding = dose?.actionBinding;
  if (!dose || !binding || binding.preparation || binding.administration || !dose.unit ||
      typeof dose.value !== "number" || dose.range || dose.clinicalQuantity ||
      dose.divisionCount !== undefined || dose.attachmentClass === "procedure" ||
      s.nonlocal?.scopeRequirements?.length) return false;
  const argument = binding.argument, range = argument.span;
  const head = intrinsicActionDirective(binding.frame)?.head, actual = sourceRange(sign);
  if (!head || !range || head.end > actual.start || range.start !== actual.start ||
      range.end > actual.end || argument.role !== AdviceArgumentRole.Amount ||
      argument.quantity?.value !== dose.value || argument.quantity.unit !== dose.unit ||
      binding.frame.args.indexOf(argument) < 0 ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return false;
  // A complete remaining-day complement can close this Amount without
  // an authored second Clock. Its sole lexical row is the reference itself.
  const row = s.valence.instructions?.length === 1 ? s.valence.instructions[0] : undefined;
  const proof = row?.evidence?.length === 1 ? row.evidence[0] : undefined;
  const span = proof?.spans?.length === 1 ? proof.spans[0] : undefined;
  const reference = s.head.schedule?.timingReference === "previous-weekday-complement" &&
    !row?.frames?.length && proof?.scheduleFields?.length === 1 && proof.scheduleFields[0] === "timingReference" &&
    span && span.start >= range.end && span.end === actual.end;
  for (const key of Object.keys(s.head))
    if (s.head[key as keyof typeof s.head] !== undefined && key !== "dose" && key !== "schedule") return false;
  for (const key of Object.keys(s.valence))
    if (s.valence[key as keyof typeof s.valence] !== undefined && key !== "temporal" && key !== "instructionAmounts" &&
        !(reference && key === "instructions")) return false;
  const temporal = s.valence.temporal, ranges = temporal?.doseRanges, clocks = temporal?.clocks;
  for (const key of Object.keys(s.cont)) {
    if (s.cont[key as keyof typeof s.cont] === undefined || key === "clauseKind") continue;
    // A complete local day predicate can already qualify the second
    // clocked Amount. Only its administration head remains open.
    const day = s.cont.clinicalAdjunct;
    if (key !== "clinicalAdjunct" || !day?.calendarDayCondition || !day.condition ||
        !equalStructuredValues(day.condition, day.calendarDayCondition) ||
        day.conditionTarget || day.withholding || day.unresolved || day.programBoundary ||
        day.courseStart || day.courseEnd || day.treatmentPause || hasCalendarRestriction(s) ||
        day.localRanges.length !== 1 || day.localRanges[0].end !== actual.end ||
        !clocks?.length || !clocks.every(clock => clock.sourceRange.end <= day.localRanges[0].start)) return false;
  }
  return Boolean(ranges?.length === 1 && ranges[0].start === range.start && ranges[0].end === range.end &&
    (!s.valence.instructionAmounts || s.valence.instructionAmounts.every(value => value.dose === dose && !value.method)) &&
    (reference && !clocks?.length || clocks?.length && clocks.every(clock => !clock.owner && clock.selectedScope === "administration" &&
      range.end <= clock.sourceRange.start && clock.sourceRange.end <= actual.end &&
      clock.arguments?.length && clock.arguments.every(value => value.role === AdviceArgumentRole.Time &&
        value.span && clock.sourceRange.start <= value.span.start && value.span.end <= clock.sourceRange.end))));
}

function cadenceFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  if (s.cont.utterance || s.head.method || s.head.dose || s.valence.site ||
      !hasScheduleKeys(s.head.schedule, CADENCE) || !closed(sign)) return false;
  return !procedureHeadsRecurrence(s);
}
/** A bounded administration can leave just the next phase's Event as its
 * head complement. The signed position must account for the entire fragment. */
function boundedEventSuccessor(donor: HpsgUtteranceMember, sign: HpsgSign): boolean {
  const prior = donor.synsem, schedule = prior.head.schedule;
  if (!schedule?.duration || !prior.head.dose?.unit || prior.head.dose.actionBinding?.preparation ||
      prior.head.method?.headClass === "procedure" || donor.choice || prior.valence.prn ||
      !timeAlternativeAntecedent(donor) || !eventFragment(sign)) return false;
  const selections = sign.synsem.cont.eventSelections;
  if (selections?.length !== 1 || sign.synsem.valence.instructionActions?.length) return false;
  const event = selections[0], range = sourceRange(sign);
  return event.representation === "schedule" && event.source.start === range.start && event.source.end === range.end &&
    !!event.timing?.schedule.when?.length && event.timing.schedule.when.indexOf(EventTiming.Immediate) < 0 &&
    event.daughters.every(d => d.nominal.kind === "event");
}
/** A procedure heading the recurrence is already a complete successor,
 * with or without a PRN. A later instruction can still follow a genuinely
 * headless cadence. */
function procedureHeadsRecurrence(s: HpsgSynsem): boolean {
  const cadence = s.valence.temporal?.recurrenceRanges?.[0];
  return Boolean(cadence && s.valence.instructionDirectives?.some(directive =>
    directive.head.end <= cadence.start &&
    selectedActionAttachment(directive.frame, s.head.dose, s.head.method) === "procedure"));
}
/** The same directive and its own elapsed complement must still be
 * present after the member inherits its administration head. Schedule
 * evidence can be shared with other members and cannot establish this. */
function selectedElapsedRepeat(sign: HpsgSign): AdviceFrame | undefined {
  const { head, valence } = sign.synsem, interval = valence.relativeInterval;
  const delay = head.schedule?.relativeAdministrationInterval;
  if (!interval || !delay || valence.instructionActions?.length !== 1) return undefined;
  const action = valence.instructionActions[0], argument = action.args[action.args.length - 1];
  if (!argument || action.modality || action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate ||
      action.predicate.semanticClass !== "repeat" || !isElapsedRepeatReference(argument) ||
      argument.relation !== interval.relation || argument.span?.end !== interval.sourceRange.end ||
      argument.span.start < interval.sourceRange.start || action.span.start > interval.sourceRange.start ||
      argument.quantity?.value !== delay.value ||
      argument.quantity?.unit !== delay.unit || argument.quantity?.range || argument.quantity?.comparator) return undefined;
  // An independently selected count can end after the measured
  // interval without supplying a second administration point.
  if (action.span.end !== interval.sourceRange.end &&
      !(selectsElapsedAmount(sign, action) && valence.temporal?.constraints?.some(limit => !limit.owner && limit.occurrenceScope === "generic" &&
        (limit.value.countMax !== undefined || limit.value.occurrenceCap) &&
        interval.sourceRange.end <= limit.sourceRange.start && limit.sourceRange.start < action.span.end &&
        action.span.end <= limit.sourceRange.end))) return undefined;
  return soleRepeatDirective(sign, action);
}

function soleRepeatDirective(sign: HpsgSign, action: AdviceFrame): AdviceFrame | undefined {
  const closure = selectedDirectiveClosure(sign);
  return closure.closed && closure.heads.length === 1 &&
    selectedActionOrigin(closure.heads[0].frame) === selectedActionOrigin(action) ? action : undefined;
}

/** Only a complete, unguarded point can head a new administration.
 * Its only other argument may be the actual local Dose. */
function elapsedRepeatPoint(sign: HpsgSign): AdviceFrame | undefined {
  const { head, valence, cont } = sign.synsem, interval = valence.relativeInterval;
  if (!interval || head.method || valence.site || valence.prn || valence.instructionCondition ||
      cont.utterance || cont.condition || cont.scopedAdministrations?.length) return undefined;
  const action = selectedElapsedRepeat(sign);
  if (!action || action.span.start !== sign.tokens[0].sourceStart ||
      action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd || !closed(sign)) return undefined;
  if (!head.dose) return action.args.length === 1 ? action : undefined;
  return selectsElapsedAmount(sign, action) ? action : undefined;
}

/** The entire direct nominal must be a selected Dose and its
 * recurrence must follow that nominal inside the same daughter.
 * Ordering two administrations preserves any provider-owned action. */
function scheduledRepeatHead(sign: HpsgSign): AdviceFrame | undefined {
  const { head, valence, cont } = sign.synsem, schedule = head.schedule;
  if (!schedule?.sourceRanges?.length || schedule.attachmentClass === "procedure" ||
      !head.dose || head.method || valence.relativeInterval || valence.site ||
      valence.instructionActions?.length !== 1 || cont.scopedAdministrations?.length) return;
  const action = valence.instructionActions[0];
  if (action.predicate.semanticClass !== "repeat" || action.force !== AdviceForce.Sequence || action.modality ||
      action.polarity === AdvicePolarity.Negate || action.args.length !== 1 ||
      action.span.start !== sign.tokens[0].sourceStart || action.args[0].span?.end !== action.span.end ||
      head.dose.actionBinding && measuredRepeatBinding(sign.synsem)?.frame !== action ||
      !matchesRepeatNominal(sign.synsem, action.args[0], sign, true) ||
      !schedule.sourceRanges.some(range => action.span.end <= range.start &&
        range.end <= sign.tokens[sign.tokens.length - 1].sourceEnd)) return;
  return soleRepeatDirective(sign, action);
}

/** Only an otherwise unresolved direct nominal can be realized
 * entirely by the administration. Keep coded Objects and bound
 * provider Amounts on their own instruction graph. */
function realizedRepeat(sign: HpsgSign, action: AdviceFrame, context: HpsgClauseContext): AdviceFrame | undefined {
  if (sign.synsem.head.dose?.actionBinding || hasAdviceArgumentFacts(action.args[0])) return;
  const definition = context.options?.instructionActionMap && frameActionDefinition(action, context.options);
  if (definition && (definition.acceptsAmount === false || definition.definesDose ||
      definition.argumentParserConfig?.directObjectRole || definition.argumentParserConfig?.directObjectCategory)) return;
  return action;
}

function selectsElapsedAmount(sign: HpsgSign, action: AdviceFrame): boolean {
  return sign.synsem.head.dose?.value !== undefined && matchesElapsedNominal(sign.synsem, action, sign);
}

function matchesElapsedNominal(s: HpsgSynsem, action: AdviceFrame, sign: HpsgSign): boolean {
  const interval = s.valence.relativeInterval;
  return !!interval && action.args.length === 2 && !!action.args[0].span &&
    action.args[0].span.end <= interval.sourceRange.start && matchesRepeatNominal(s, action.args[0], sign);
}

function matchesRepeatNominal(
  { head, valence }: HpsgSynsem, object: AdviceArgument, sign: HpsgSign, orderingOnly = false
): boolean {
  // The separate Amount daughter must match the whole direct nominal.
  // A registered Object retains independent meaning.
  const range = valence.temporal?.doseRanges;
  if (!head.dose?.unit || head.dose.defaulted || !object.span ||
      head.dose.value === undefined && !head.dose.range) return false;
  if (object.role === AdviceArgumentRole.Amount)
    return head.dose.attachmentClass !== "procedure" && head.dose.actionBinding?.argument === object;
  return range?.length === 1 && object.role === AdviceArgumentRole.Object && (orderingOnly || !hasAdviceArgumentFacts(object)) &&
    object.span.start === range[0].start && (object.span.end === range[0].end ||
      selectedUnitPeriod(sign, head.dose.unit, object.span.end, range[0].end));
}

/** A repeated amount, including a range, cannot also head a point
 * whose interval is the same selected argument of that Repeat. */
function repeatOwnsPoint(member: HpsgUtteranceMember, action: AdviceFrame): boolean {
  const interval = member.synsem.valence.relativeInterval;
  return !!interval && action.predicate.semanticClass === "repeat" && action.args.length === 2 &&
    isElapsedRepeatReference(action.args[1]) && action.args[1].span?.end === interval.sourceRange.end &&
    action.args[1].relation === interval.relation &&
    matchesElapsedNominal(member.synsem, action, memberSigns.get(member)!);
}

/** After inheritance the selected directive still identifies the source
 * of the relative point, with either a supplied or an omitted Amount. */
function selectedRepeatPoint(member: HpsgUtteranceMember): AdviceFrame | undefined {
  return member.synsem.valence.relativeInterval && selectedElapsedRepeat(memberSigns.get(member)!);
}

/** A single affirmative administration supplies the omitted Amount.
 * Recheck at closure because an earlier conjunct or bound may still
 * attach when the right-hand sequence was built first. */
function immediateRepeatSource(item: HpsgUtteranceMember, members: readonly HpsgUtteranceMember[]): boolean {
  const { head, valence, cont } = item.synsem, dose = head.dose, timing = head.schedule;
  if (item.choice || !dose?.unit || dose.value === undefined || dose.defaulted || dose.comparator ||
      dose.actionBinding?.preparation || dose.attachmentClass === "procedure" || valence.prn ||
      cont.condition || cont.guard || cont.scopedAdministrations?.length || valence.instructions?.length ||
      valence.opaqueInstruction || valence.patientInstruction || selectedAdministrationRate(item.synsem) ||
      timing?.when?.length !== 1 || timing.when[0] !== EventTiming.Immediate ||
      timing.maxDosePerPeriod?.length || timing.maxDosePerAdministration?.length || timing.occurrenceCap ||
      timing.timeOfDay?.length || timing.activityTiming?.length || timing.eventAlternatives?.length ||
      timing.administrationOffsetMinutes !== undefined || !unboundedPoint(item) && !unboundedPoint(item, 1)) return false;
  const actions = valence.instructionActions;
  if (actions?.length && (actions.length !== 1 || actions[0].modality || actions[0].polarity === AdvicePolarity.Negate ||
      actions[0].args.some(arg => arg.role !== AdviceArgumentRole.Time && arg.role !== AdviceArgumentRole.Amount &&
        arg.role !== AdviceArgumentRole.Site))) return false;
  for (const other of members) if (other !== item && other.phase === item.phase) return false;
  return true;
}

/** An authored PRN can select an omitted Amount through its actual Then link.
 * The ordinary adjunct reading remains available outside that sequence. */
function prnSequenceFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  const condition = s.valence.instructionCondition;
  if (condition && (!condition.prnReading?.enabled || condition.clinicalGuard)) return false;
  if (s.cont.utterance || s.head.dose || s.valence.site || s.head.method?.headClass === "procedure" ||
      !(s.valence.prn?.enabled || condition?.prnReading?.enabled && !condition.clinicalGuard) ||
      procedureHeadsRecurrence(s)) return false;
  return condition ? closed({ ...sign, synsem: { ...s,
    valence: { ...s.valence, instructionCondition: undefined } } }) : closed(sign);
}
/** A selected treatment onset can license ADD after plain punctuation. */
function indexedAddition(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return s.cont.regimenAdjustment === "add" && s.head.schedule?.phaseStartReference === "treatment-day-start" &&
    Boolean(s.valence.temporal?.independentPhaseOrigin && s.head.schedule.treatmentStartOffsetDays) &&
    additionSequenceFragment(sign);
}

/** An explicit ADD with an authored Time can leave its Amount open. The
 * complete predecessor phase, not the last partial daughter, owns that ellipsis. */
function additionSequenceFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.cont.utterance && s.cont.regimenAdjustment === "add" &&
    !s.head.method && !s.head.dose && hasAnchors(s.head.schedule) && closed(sign);
}

/** Only an agreed actual Amount is inherited. Distinct parallel Amount owners
 * leave this successor's quantity open rather than selecting the last dose. */
function selectSequenceAmount(
  target: HpsgUtteranceMember, antecedents: readonly HpsgUtteranceMember[], predecessor: HpsgUtteranceMember
): HpsgUtteranceMember {
  const source = predecessor.synsem, first = antecedents[0]?.synsem;
  const amount = first?.head.dose;
  const headCompatible = administrationHeadCompatible(target.synsem, source);
  let sharedAmount = amount && headCompatible &&
    antecedents.every(member => member.synsem.head.dose === amount) ? amount : undefined;
  const method = target.synsem.head.method ?? (headCompatible ? source.head.method : undefined);
  const selectedHead = target.synsem.head.method && target.synsem.valence.instructionActions?.find(action =>
    selectedActionOwnsMethod(action, target.synsem.head.method!));
  if (sharedAmount?.actionBinding && selectedHead &&
      selectedActionOrigin(sharedAmount.actionBinding.administration ?? sharedAmount.actionBinding.frame) !==
        selectedActionOrigin(selectedHead)) {
    // The actual repeated head owns this administration; the referenced Amount
    // and its original author stay on the existing binding's source side.
    sharedAmount = { ...sharedAmount, actionBinding: { ...sharedAmount.actionBinding, administration: selectedHead } };
  }
  // The support verb can share the lexical route default of its actual
  // antecedent. Keep it a default: an authored route or context still wins.
  const routeDefault = source.head.method?.defaultRoute;
  const inheritDefault = sharedAmount && method?.supportVerb && !method.defaultRoute &&
    !target.synsem.head.route && !target.synsem.valence.site && routeDefault &&
    antecedents.every(member => member.synsem.head.method?.defaultRoute === routeDefault);
  const head = { ...target.synsem.head,
    method: inheritDefault ? { ...method, defaultRoute: routeDefault } : method,
    route: target.synsem.head.route ?? (headCompatible ? source.head.route : undefined) };
  if (sharedAmount) head.dose = sharedAmount;
  else delete head.dose;
  const condition = target.synsem.valence.instructionCondition;
  const prnReading = condition?.clinicalGuard ? undefined : condition?.prnReading;
  const prn = prnReading?.enabled
    ? { ...prnReading, conditional: undefined } : target.synsem.valence.prn;
  const synsem: HpsgSynsem = { ...target.synsem, head,
    valence: { ...target.synsem.valence, prn,
      instructionCondition: prnReading?.enabled ? undefined : condition,
      site: target.synsem.valence.site ?? (headCompatible ? source.valence.site : undefined) } };
  return changedMember(target, synsem);
}
/** At a phase boundary an otherwise bare repetition of the same measured
 * administration can supply just a new cadence. Neither an independently
 * targeted Action nor a different route can select the preceding Amount. */
function repeatsAdministration(source: HpsgSynsem, target: HpsgSynsem): boolean {
  const method = target.head.method, previous = source.head.method, dose = source.head.dose;
  if (!method || method.headClass !== "administration" || previous?.headClass !== "administration" ||
      previous.verb !== method.verb || !target.valence.temporal?.independentCadence ||
      target.head.dose || target.valence.site || target.valence.prn || target.cont.regimenAdjustment ||
      source.valence.prn || source.cont.guard || source.cont.condition || !source.head.schedule?.duration ||
      !dose?.unit || dose.defaulted || dose.range || dose.comparator || dose.actionBinding?.preparation ||
      selectedAdministrationRate(source) || !administrationHeadCompatible(target, source)) return false;
  const prior = inheritedTimeOwner(source);
  const current = target.valence.instructionActions?.find(frame => selectedActionOwnsMethod(frame, method));
  return !!prior && !!current && current !== prior && !current.args.length &&
    prior.predicate.lemma === current.predicate.lemma && !prior.modality && !current.modality &&
    prior.polarity !== AdvicePolarity.Negate && current.polarity !== AdvicePolarity.Negate;
}

/** The Amount reference is a native link obligation, closed only after the
 * actual full predecessor phase is present, in every admitted bracketing. */
function closeSequenceAmounts(value: HpsgUtterance): HpsgUtterance | undefined {
  if (value.pending) return value;
  let members = value.members;
  for (const link of value.links) {
    const predecessor = members[link.from], target = members[link.to];
    if (!link.prnAmountEllipsis && (link.kind !== "sequence" || !link.phaseBoundary ||
        predecessor.choice || target.choice || !repeatsAdministration(predecessor.synsem, target.synsem))) continue;
    // A lexical IF with its own overt measured consequent cannot also
    // introduce an omitted administration between Then and that consequent.
    // A standalone PRN phase keeps its ordinary inherited Amount.
    if (link.prnAmountEllipsis && memberSigns.get(target)?.type === "medication-guard-phrase") {
      const prn = target.synsem.valence.prn?.sourceRange;
      const next = value.members[link.to + 1], boundary = value.links[link.to];
      if (next && boundary?.kind === "coordination" && boundary.implicit && boundary.from === link.to && boundary.to === link.to + 1 &&
          prn?.start === target.sourceRange.start && prn.end === target.sourceRange.end &&
          prn.end <= boundary.sourceRange.start && boundary.sourceRange.end <= next.sourceRange.start &&
          next.synsem.head.method?.sourceRange?.start === next.sourceRange.start && measuredAdministrationOwner(next.synsem))
        return;
    }
    const antecedents = members.filter((member, index) => index < link.to &&
      member.phase === predecessor.phase && compatibleSequenceBranch(target, member));
    if (!link.prnAmountEllipsis && antecedents.length !== 1) continue;
    const selected = selectSequenceAmount(target, antecedents, predecessor);
    if (selected !== target) {
      const changed = members.slice();
      changed[link.to] = selected;
      members = changed;
    }
  }
  return members === value.members ? value : { ...value, members };
}
/** Close an omitted ADD Amount only at the complete native source mother.
 * Retained administrations are copied from the entire actual predecessor phase. */
function closeAdditionSequenceAmounts(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending || !value.members.some(member => member.synsem.cont.regimenAdjustment === "add" &&
      !member.synsem.head.dose)) return value;
  let members = value.members, links = value.links;
  for (let index = 0; index < links.length; index++) {
    const link = links[index], target = members[link.to], predecessor = members[link.from];
    if (link.kind !== "sequence" || target.synsem.cont.regimenAdjustment !== "add" ||
        target.synsem.head.dose || !hasAnchors(target.synsem.head.schedule)) continue;
    const antecedents = members.filter((member, before) => before < link.to &&
      member.phase === predecessor.phase && compatibleSequenceBranch(target, member));
    const first = antecedents[0], amount = first?.synsem.head.dose;
    const exactAmount = amount && typeof amount.value === "number" && amount.unit &&
      !amount.range && !amount.comparator && !amount.clinicalQuantity && amount.divisionCount === undefined &&
      antecedents.every(member => {
        const dose = member.synsem.head.dose;
        return administrationHeadCompatible(target.synsem, member.synsem) && dose &&
          dose.value === amount.value && dose.unit === amount.unit && !dose.range &&
          !dose.comparator && !dose.clinicalQuantity && dose.divisionCount === undefined;
      });
    let selected = selectSequenceAmount(target, exactAmount ? [first] : [], predecessor);
    const donor = exactAmount ? first : antecedents.find(member =>
      member.synsem.head.method === selected.synsem.head.method && member.synsem.head.dose?.actionBinding &&
      member.synsem.valence.instructionActions?.some(action =>
        selectedActionOwnsMethod(action, selected.synsem.head.method!))) ?? predecessor;
    const dose = selected.synsem.head.dose;
    if (dose) selected = changedMember(selected, { ...selected.synsem,
      valence: { ...selected.synsem.valence,
        instructionAmounts: [{ dose, method: selected.synsem.head.method }],
        temporal: { ...selected.synsem.valence.temporal,
          doseRanges: donor.synsem.valence.temporal?.doseRanges } } });
    selected = shareAlternativeTime(selected, donor, context, "hpsg.cx.regimen.addition-selected-head");
    let synsem = selected.synsem;
    const actualTimes = synsem.cont.eventSelections?.reduce<AdviceArgument[]>((args, event) =>
      args.concat(event.timing?.arguments ?? []), []) ?? [];
    for (const clock of synsem.valence.temporal?.clocks ?? []) actualTimes.push(...clock.arguments ?? []);
    for (const action of synsem.valence.instructionActions ?? []) {
      // ADD selects this new occurrence's actual Time. The donor's Amount is
      // shared only when unique; its preceding Time and Course stay there.
      const removed = action.args.filter(argument =>
        !dose && argument === donor.synsem.head.dose?.actionBinding?.argument ||
        temporalArgument(argument, action) && actualTimes.indexOf(argument) < 0 &&
        !(argument.role === AdviceArgumentRole.Duration && argument.span &&
          synsem.valence.temporal?.durations?.some(duration =>
            duration.sourceRange.start <= argument.span!.start && argument.span!.end <= duration.sourceRange.end)));
      const frame = selectActionArguments(action, removed);
      if (frame !== action) synsem = publishSelectedAdministrationAction(
        synsem, synsem.head.method, frame, synsem.valence.instructionActions!.map(value => value === action ? frame : value));
    }
    selected = changedMember(selected, { ...synsem,
      cont: { ...synsem.cont, regimenAdjustment: undefined } });
    const retained = antecedents.map(prior => retainedAntecedent(prior, selected, "add", target.phase, context))
      .filter((member): member is HpsgUtteranceMember => member !== undefined);
    const offset = link.to, added = retained.length;
    members = [...members.slice(0, offset), ...retained, selected, ...members.slice(offset + 1)];
    links = links.map(edge => {
      const from = edge.from >= offset ? edge.from + added : edge.from;
      const to = edge.to >= offset ? edge.to + added : edge.to;
      if (from === edge.from && to === edge.to) return edge;
      const next = { ...edge, from, to }, proof = connectiveSigns.get(edge);
      if (proof) connectiveSigns.set(next, proof);
      return next;
    });
  }
  return members === value.members ? value : { ...value, members, links };
}

/** A complete cadence or PRN can fill the other Time slot in a
 * disjunction. A new Action or predicate must select its own arguments. */
function alternativeTiming(sign: HpsgSign): boolean {
  const s = sign.synsem;
  if (s.head.method || s.head.dose || s.cont.utterance ||
      s.valence.instructionActions?.length || s.valence.instructionConditionAntecedents?.length) return false;
  if (!s.valence.instructionCondition) return cadenceFragment(sign) || prnSequenceFragment(sign);
  const prn = s.valence.instructionCondition.prnReading;
  return !!prn && !prn.reasonText && !prn.reasons?.length && !prn.lookupRequest && prnSequenceFragment(sign);
}

/** A temporal alternative inherits its head from an actual Time-bearing daughter. */
function timeAlternativeAntecedent(member: HpsgUtteranceMember): boolean {
  const synsem = member.synsem;
  // Only the selected administration can supply an omitted dosing head.
  // A preparation's local Amount and Time belong to the procedure until
  // a consuming Action actually takes that Amount as its dose.
  const { dose, schedule } = synsem.head, binding = dose?.actionBinding;
  if (dose?.attachmentClass === "procedure" || schedule?.attachmentClass === "procedure" ||
      binding?.preparation && !binding.administration) return false;
  return hasAnchors(synsem.head.schedule) || hasRecurringSchedule(synsem.head.schedule, false) ||
    Boolean(synsem.cont.eventSelections?.some(event =>
    event.timing || event.daughters.some(daughter =>
      daughter.relation === "before" || daughter.relation === "after" ||
      daughter.nominal.event || daughter.nominal.temporalActivity ||
      daughter.nominal.argument?.role === AdviceArgumentRole.Time ||
      daughter.nominal.argument?.role === AdviceArgumentRole.MealState)));
}
/** The selected weekday must still supply the scheduled Calendar field. */
function scheduledWeekday(s: HpsgSynsem): TextRange | undefined {
  const days = s.head.schedule?.dayOfWeek;
  if (days?.length) return s.valence.temporal?.constraints?.find(day =>
    !day.owner && day.value.dayOfWeek === days)?.sourceRange;
}

/** Each conjunct selects a weekday domain and its own Event or Clock. */
function pairedWeekdayPositions(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const a = left.head.schedule, b = right.head.schedule;
  if (!left.head.dose || !(a?.when?.length || a?.timeOfDay?.length) ||
      !(b?.when?.length || b?.timeOfDay?.length)) return false;
  // A restriction on the first completed position precedes the
  // coordination. The following position can supply its own calendar
  // or remain unrestricted. A sole trailing adjunct can still be shared.
  return hasCalendarRestriction(left) ||
    Boolean(a.dayOfWeek?.length && b.dayOfWeek?.length && !equalStructuredValues(a.dayOfWeek, b.dayOfWeek));
}

function separateEventOffsets(left: HpsgUtteranceMember, right: HpsgUtteranceMember): boolean {
  const a = left.synsem.head.schedule, b = right.synsem.head.schedule;
  if (!left.synsem.head.dose || !a || !b) return false;
  // Actual calendar daughters keep their own clocks and recurrence domain.
  // Their shared administration head is supplied by this coordination.
  if (a.calendarEvents?.length && (b.calendarEvents?.length || b.dayOfWeek?.length) ||
      b.calendarEvents?.length && a.dayOfWeek?.length) return true;
  const first = a.eventAlternatives?.length ? a.eventAlternatives : [a];
  const second = b.eventAlternatives?.length ? b.eventAlternatives : [b];
  return Boolean(left.synsem.cont.eventSelections?.length && right.synsem.cont.eventSelections?.length &&
    first.some(selected => second.some(following => selected.offset !== following.offset ||
      selected.offsetMin !== following.offsetMin || selected.offsetMax !== following.offsetMax)));
}
function member(sign: HpsgSign): HpsgUtteranceMember {
  const cached = clauseMembers.get(sign);
  if (cached) return cached;
  // This member may still acquire a continuing day, cadence or bound.
  const selected = selectClauseDurationValence(sign, false);
  const value: HpsgUtteranceMember = { synsem: selected.synsem, sourceRange: sourceRange(sign), phase: 0 };
  clauseMembers.set(sign, value);
  memberSigns.set(value, selected);
  return value;
}
function frontedPrimaryCondition(synsem: HpsgSynsem, condition: HpsgClosedInstructionCondition): boolean {
  const dose = synsem.head.dose, binding = dose?.actionBinding;
  if (!binding || dose?.attachmentClass === "procedure" || binding.preparation && !binding.administration ||
      condition.alternative || !condition.clinicalGuard || !condition.clinicalCondition ||
      condition.sourceEnd > condition.targetStart) return false;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  return condition.frames.some(frame => selectedActionOrigin(frame) === owner &&
    condition.targetStart <= frame.span.start && frame.span.end <= condition.targetEnd);
}
function frontedConditionScope(scope: HpsgUtteranceAdjunct, item: HpsgUtteranceMember): boolean {
  const predicate = scope.synsem.valence.instructionCondition;
  if (!predicate?.predicate) return false;
  return Boolean(item.synsem.valence.instructionConditionAntecedents?.some(selected => {
    const condition = selected.alternative ? selected.antecedent : selected;
    return condition && condition.predicate === predicate.predicate && condition.sourceStart === predicate.sourceStart &&
      (frontedPrimaryCondition(item.synsem, condition) || condition.sourceEnd <= condition.targetStart &&
        measuredIndication(item.synsem) === condition);
  }));
}
function utterance(sign: HpsgSign): HpsgUtterance {
  if (sign.synsem.cont.utterance) return sign.synsem.cont.utterance;
  const selected = member(sign), adjuncts: HpsgUtteranceAdjunct[] = [];
  // OTHERWISE closes its own action scope without consuming the preceding
  // fronted predicate's ability to select the next coordinated administration.
  for (const alternative of selected.synsem.valence.instructionConditionAntecedents ?? []) {
    const condition = alternative.alternative ? alternative.antecedent : undefined;
    if (!condition || !frontedPrimaryCondition(selected.synsem, condition) ||
        !equalStructuredValues(condition.clinicalCondition, selected.synsem.cont.clinicalAdjunct?.condition)) continue;
    const source = selectedConditionPredicateSign(condition);
    if (!source || source.synsem.valence.instructionCondition?.predicate !== condition.predicate ||
        source.synsem.valence.instructionCondition!.sourceStart !== condition.sourceStart ||
        adjuncts.some(scope => scope.synsem === source.synsem)) continue;
    const scope: HpsgUtteranceAdjunct = { synsem: source.synsem, sourceRange: sourceRange(source), from: 0, to: 0 };
    utteranceAdjunctSigns.set(scope, source);
    adjuncts.push(scope);
  }
  return { members: [selected], links: [], ...(adjuncts.length ? { adjuncts } : {}) };
}
function changedMember(
  prior: HpsgUtteranceMember, synsem: HpsgSynsem, sign?: HpsgSign,
  phase = prior.phase, choice = prior.choice
): HpsgUtteranceMember {
  if (synsem === prior.synsem && phase === prior.phase && choice === prior.choice && !sign) return prior;
  const original = sign ?? memberSigns.get(prior)!;
  const value = { ...prior, synsem, phase, ...(choice ? { choice } : {}) };
  memberSigns.set(value, synsem === original.synsem ? original : { ...original, synsem,
    fs: { ...original.fs, features: { ...original.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } });
  return value;
}
/** Defaults discharge each selected clause's existing valence, never a second parse. */
export function selectUtteranceDefaults(sign: HpsgSign, options?: ParseOptions): HpsgSign {
  const value = sign.synsem.cont.utterance;
  if (!value || value.pending) return sign;
  let changed = false;
  const members = value.members.map(item => {
    const original = memberSigns.get(item)!;
    const selected = selectHpsgClauseDefaults(selectClauseDurationValence(original), options)!;
    if (selected === original) return item;
    changed = true;
    return changedMember(item, selected.synsem, selected);
  });
  if (!changed) return sign;
  const synsem = { ...sign.synsem, cont: { ...sign.synsem.cont, utterance: { ...value, members } } };
  return { ...sign, synsem, fs: { ...sign.fs, features: { ...sign.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}

function marker(sign: HpsgSign): HpsgUtterance["pending"] | undefined {
  if (sign.type !== "connector-sign") return undefined;
  const condition = sign.synsem.valence.instructionCondition;
  if (condition?.alternative && !condition.predicate && !sign.synsem.head.dose &&
      !sign.synsem.head.method && !sign.synsem.head.schedule && !sign.synsem.valence.instructionActions?.length)
    return selectedConnective(sign, { kind: "alternative", condition,
      sourceRange: { start: condition.sourceStart, end: condition.sourceEnd } });
  const coordination = sign.synsem.cont.coordinationMarker;
  if (coordination?.sourceRange) {
    const kind = coordination.coordination === "disjunction" ? "alternative" as const : "coordination" as const;
    return selectedConnective(sign, coordination.implicit
      ? { kind, sourceRange: coordination.sourceRange, implicit: true }
      : { kind, sourceRange: coordination.sourceRange });
  }
  // An exclamation can close a command between independent utterance
  // members. It supplies no action-level sequencing relation.
  if (sign.tokens.length === 1 && sign.tokens[0].original === "!")
    return selectedConnective(sign, { kind: "independent", sourceRange: sourceRange(sign), implicit: true });
  const relation = sign.synsem.cont.instructionRelationMarkers;
  if (relation?.length !== 1 || relation[0].kind !== AdviceRelation.Then) return undefined;
  const kind = relation[0].implicit ? "independent" as const : "sequence" as const;
  return selectedConnective(sign, relation[0].implicit
    ? { kind, sourceRange: relation[0].sourceRange, implicit: true }
    : { kind, sourceRange: relation[0].sourceRange });
}
/** Punctuation can delimit an explicit linker on either side. The explicit
 * daughter owns the relation. A following implicit marker must agree with
 * it and the actual member must still license that delimiter at composition. */
function punctuatedLinker(
  left: HpsgUtterance["pending"], right: HpsgUtterance["pending"]
): HpsgUtterance["pending"] {
  if (!left || !right) return undefined;
  if (left.implicit) {
    // A terminal delimiter on an abbreviated clock can abut the
    // independent separator. Keep both actual signs and require the
    // following predicate to close its own administration below.
    if (left.kind === "independent" && right.kind === "independent" && right.implicit &&
        left.sourceRange.end === right.sourceRange.start) return left;
    if (right.condition) return right;
    return !right.implicit && connectiveSigns.get(right)?.type === "connector-sign" &&
      left.sourceRange.end <= right.sourceRange.start ? right : undefined;
  }
  return left.kind === right.kind && right.implicit && left.sourceRange.end <= right.sourceRange.start &&
    implicitCoordinationDelimiter(connectiveSigns.get(right)) ? left : undefined;
}
/** A complete measured Event choice can repeat an administration head without
 * introducing another Amount. Its actual Event daughters own every argument;
 * the ordinary daughter unifier still checks the preceding Method and Dose. */
function repeatedEventHeadAdjunct(s: HpsgSynsem): HpsgSynsem["cont"]["eventSelections"] {
  const method = s.head.method, actions = s.valence.instructionActions;
  let events = s.cont.eventSelections;
  if (!events?.length || !actions?.length ||
      method?.headClass !== "administration" || !method.sourceRange || s.head.dose ||
      s.valence.site || s.valence.prn || s.valence.instructionCondition || s.cont.condition || s.cont.guard ||
      s.cont.clinicalAdjunct) return undefined;
  const frame = selectedMethodAction(actions, method);
  if (!frame || frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution) return undefined;
  // An already closed instruction can attach before or after its neighbour
  // fills the Amount's temporal slot. Exclude only its own current heads and
  // instruction Events from that proof. The entire daughter still unifies.
  const scopes = s.cont.scopedAdministrations;
  if (scopes?.length || actions.length > 1) {
    const scoped = new Set<AdviceFrame>();
    for (const scope of scopes ?? []) {
      if (scope.head.dose || !scope.condition.frames.length) return undefined;
      for (const target of scope.condition.frames) {
        if (target === frame || actions.indexOf(target) < 0) return undefined;
        scoped.add(target);
      }
    }
    // A following procedure selects its own local arguments. Its presence
    // does not give this repeated head an Amount or an independent cadence.
    // A course continuation also refers to the existing administration.
    for (const action of actions) {
      if (action === frame || scoped.has(action)) continue;
      if (action.span.start < frame.span.end || action.args.some(arg => arg.quantity) ||
          action.predicate.semanticClass !== "course" &&
            (action.predicate.semanticClass === "administration" ||
              selectedActionAttachment(action, s.head.dose, method) !== "procedure")) return undefined;
      scoped.add(action);
    }
    const local: HpsgEventSelection[] = [];
    for (const event of events) {
      if (!event.owner || !scoped.has(event.owner)) local.push(event);
      else if (event.representation !== "instruction") return undefined;
    }
    events = local;
  }
  const origin = selectedActionOrigin(frame);
  const measuredChoice = events.some(event => event.coordination === "disjunction" &&
    event.daughters.some(daughter => daughter.quantity));
  const genericMeal = events?.length === 1 && events[0].kind === "complement" &&
    events[0].representation === "schedule" && !events[0].coordination &&
    !events[0].alternativeDaughters && events[0].daughters.length === 1 &&
    events[0].daughters[0].nominal.event?.timing === EventTiming.Meal;
  if (!measuredChoice && !genericMeal) return undefined;
  return (genericMeal || events.some(event => event.daughters.some(daughter =>
      daughter.relation === AdviceRelation.Before || daughter.relation === AdviceRelation.After))) &&
    events.every(event => event.owner && selectedActionOrigin(event.owner) === origin &&
      method.sourceRange!.end <= event.source.start && event.daughters.every(daughter =>
        daughter.relation === AdviceRelation.Before || daughter.relation === AdviceRelation.After ||
        daughter.relation === AdviceRelation.With)) &&
    frame.args.every(argument => argument.role === AdviceArgumentRole.Time && argument.span &&
      events.some(event => event.source.start <= argument.span!.start && argument.span!.end <= event.source.end) ||
      events.some(event => event.arguments && event.arguments.indexOf(argument) >= 0)) ? events : undefined;
}

/** The two implicit delimiter views must come from the same daughter.
 * A real order relation or explicit conjunction still joins its own heads. */
function implicitCoordinationDelimiter(sign: HpsgSign | undefined): boolean {
  const marker = sign?.synsem.cont.coordinationMarker;
  const links = sign?.synsem.cont.instructionRelationMarkers;
  return Boolean(marker?.implicit && marker.coordination === "conjunction" && marker.sourceRange &&
    links?.length === 1 && links[0].implicit && links[0].kind === AdviceRelation.Then &&
    marker.sourceRange.start === links[0].sourceRange.start && marker.sourceRange.end === links[0].sourceRange.end);
}

/** The actual maximum Time daughter and its schedule share one source.
 * A per-period limit or a comparative Amount does not supply this proof. */
function selectedOccurrenceCount(sign: HpsgSign): boolean {
  const schedule = sign.synsem.head.schedule;
  if (schedule?.countMax === undefined) return false;
  for (const constraint of sign.synsem.valence.temporal?.constraints ?? []) {
    if (constraint.value.countMax === schedule.countMax &&
        constraint.sourceRange === schedule.sourceRanges?.[0]) return true;
  }
  return false;
}

/** Occurrence counts, Course durations and coordinated Time positions
 * belong to their phase. A successor can select the whole Time by reference
 * after its local adjuncts close. Never distribute one position separately. */
function phaseLocalScheduleAdjunct(sign: HpsgSign): boolean {
  if (selectedOccurrenceCount(sign)) return true;
  if (sign.type !== "utterance-adjunct-phrase" || !scheduleAdjunct(sign)) return false;
  if (hasScheduleKeys(sign.synsem.head.schedule, CONTINUATION_TIME)) return true;
  if (sign.synsem.head.schedule?.duration === undefined) return false;
  return !!sign.synsem.valence.temporal?.durations?.some(duration =>
    duration.kind === "duration" && !duration.selectedScope && !duration.treatmentOrigin);
}

/** A closed safety instruction keeps its own predicate across an
 * independent delimiter. Every consequent must be a current directive
 * of this daughter. An administration guard still needs its recipient. */
function scopedSafetyInstruction(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  const scopes = cont.scopedAdministrations, actions = valence.instructionActions;
  if (!cont.scopeClosed || !scopes?.length || !actions?.length ||
      head.dose || head.method || head.schedule || valence.prn ||
      cont.guard || cont.condition || cont.utterance || cont.clinicalAdjunct) return false;
  const range = sourceRange(sign);
  for (const { condition, head: target } of scopes) {
    // An affirmative withholding directive may close its own guard
    // without selecting an executable administration to suppress.
    if (!(condition.safety || condition.frames.every(frame =>
          frame.predicate.semanticClass === "withhold-administration")) ||
        target.dose || target.method || !condition.frames.length ||
        condition.sourceStart < range.start || condition.sourceEnd > range.end ||
        condition.targetStart < range.start || condition.targetEnd > range.end ||
        condition.frames.some(frame => actions.indexOf(frame) < 0)) return false;
  }
  return actions.every(frame => scopes.some(scope => scope.condition.frames.indexOf(frame) >= 0)) &&
    selectedDirectiveClosure(sign).closed;
}
/** An Action that inherits negation must share the recipients of the
 * predicate that supplied it. Count each selected origin at most once per
 * recipient, even when a lexical occurrence appears in several relations. */
function sharedProhibitionsAgree(members: readonly HpsgUtteranceMember[]): boolean {
  if (!members.some(m => m.synsem.valence.instructionCoordinations?.length &&
      m.synsem.valence.instructionActions?.some(a => a.polaritySource === "shared"))) return true;
  const counts = new Map<AdviceFrame, { last: number; count: number }>();
  const pairs = new Map<AdviceFrame, { left: AdviceFrame; last: number; count: number }>();
  for (let i = 0; i < members.length; i++) {
    const { instructionActions: actions, instructionCoordinations: edges } = members[i].synsem.valence;
    if (!actions) continue;
    for (const action of actions) {
      if (action.force !== AdviceForce.Warning || action.polarity !== AdvicePolarity.Negate) continue;
      const origin = selectedActionOrigin(action), prior = counts.get(origin);
      if (!prior) counts.set(origin, { last: i, count: 1 });
      else if (prior.last !== i) { prior.last = i; prior.count++; }
    }
    if (!edges) continue;
    const selected = selectedActionOccurrences(actions);
    for (const edge of edges) {
      const right = selected.current(edge.right);
      if (right?.polaritySource !== "shared") continue;
      const left = selected.current(edge.left);
      if (left?.force !== AdviceForce.Warning || left.polarity !== AdvicePolarity.Negate) continue;
      const head = selectedActionOrigin(left), tail = selectedActionOrigin(right), prior = pairs.get(tail);
      if (!prior) pairs.set(tail, { left: head, last: i, count: 1 });
      else if (prior.left !== head) return false;
      else if (prior.last !== i) { prior.last = i; prior.count++; }
    }
  }
  for (const [right, pair] of pairs)
    if (counts.get(pair.left)?.count !== pair.count || counts.get(right)?.count !== pair.count) return false;
  return true;
}
function sharedProhibition(sign: HpsgSign): boolean {
  const { valence, head, cont } = sign.synsem;
  const actions = valence.instructionActions, edges = valence.instructionCoordinations;
  if (!actions || !edges?.length || edges.length + 1 !== actions.length ||
      head.schedule || valence.prn || cont.condition || cont.guard ||
      cont.utterance && (cont.utterance.pending || cont.utterance.members.length !== 1)) return false;
  const occurrences = selectedActionOccurrences(actions);
  return actions.every(frame => frame.polarity === AdvicePolarity.Negate) &&
    edges.every(edge => occurrences.current(edge.left) &&
      occurrences.current(edge.right)?.polaritySource === "shared") && selectedDirectiveClosure(sign).closed;
}
/** An affirmative procedure and a separate prohibition cannot share
 * the prohibition's left delimiter. The independent rows already select
 * disjoint heads. Keep genuine coordinated negatives and open guards. */
function separateInstructionWarning(sign: HpsgSign): boolean {
  const { valence, cont } = sign.synsem;
  const actions = valence.instructionActions, rows = valence.instructions;
  if (!actions || actions.length < 2 || !rows || rows.length < 2 ||
      cont.utterance || cont.clinicalAdjunct || cont.guard || cont.condition || cont.scopedAdministrations ||
      valence.instructionCondition || valence.instructionCoordinations?.length) return false;
  const last = actions.length - 1, warning = actions[last], prior = actions[last - 1];
  if (warning.force !== AdviceForce.Warning || warning.polarity !== AdvicePolarity.Negate ||
      !valence.instructionDirectives?.some(directive => directive.frame === warning && directive.explicit) ||
      prior.force !== AdviceForce.Sequence || prior.polarity || prior.modality ||
      prior.span.end >= warning.span.start || warning.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd)
    return false;
  for (const relation of cont.instructionRelations ?? [])
    if (relation.to.action === warning || relation.from.action === warning) return false;
  let command = false, prohibition = false;
  for (const row of rows) if (row.attachment === "independent" && row.frames?.length === 1) {
    if (row.frames[0] === prior) command = true;
    if (row.frames[0] === warning) prohibition = true;
  }
  return command && prohibition;
}

/** Only the full selected indication can take its own delimiter. */
export function completeIndication(right: HpsgSign): boolean {
  const prn = right.synsem.valence.prn;
  return Boolean(prn?.enabled && prn.sourceRange && !right.synsem.cont.utterance &&
    !right.synsem.head.method && !right.synsem.head.dose && !right.synsem.head.schedule &&
    !right.synsem.valence.site && !right.synsem.valence.instructionActions?.length &&
    !right.synsem.valence.instructions?.length && !right.synsem.valence.instructionCondition &&
    !right.synsem.cont.condition && !right.synsem.cont.guard && !right.synsem.cont.clinicalAdjunct &&
    !right.synsem.cont.scopedAdministrations?.length &&
    prn.sourceRange.start === sourceRange(right).start && prn.sourceRange.end === sourceRange(right).end);
}

function initialIndication(sign: HpsgSign): boolean {
  return sign.span.start === 0 && !sign.synsem.valence.prn?.conditional && completeIndication(sign);
}

/** The Amount of a closed prohibition is the complement of the
 * manipulation itself. It cannot fill an open administration Dose. */
function measuredProhibition(sign: HpsgSign): boolean {
  const dose = sign.synsem.head.dose;
  const frames = sign.synsem.valence.instructionActions;
  if (dose?.attachmentClass !== "procedure" || !dose.actionBinding || !frames || frames.length < 2 ||
      sign.synsem.head.method && sign.synsem.head.method.headClass !== "procedure") return false;
  const last = frames[frames.length - 1];
  return last === dose.actionBinding.frame && last.args.length === 1 && last.args[0] === dose.actionBinding.argument &&
    last.args[0].role === AdviceArgumentRole.Amount && !!last.args[0].quantity &&
    frames.every(frame => frame.predicate.semanticClass === "manipulate" && frame.force === AdviceForce.Warning &&
      (frame === last || !frame.args.length)) && sharedProhibition(sign);
}
/** A delimited measured prohibition is a complete instruction. The
 * Amount belongs to the last signed predicate, including under shared
 * negation. It supplies no administration before the next Method. */
function frontedMeasuredWarning(sign: HpsgSign): boolean {
  if (sign.span.start !== 0) return false;
  const actions = sign.synsem.valence.instructionActions;
  if (!actions?.length) return false;
  const last = actions[actions.length - 1];
  if (last.predicate.semanticClass !== "manipulate" || last.args.length !== 1 ||
      last.args[0].role !== AdviceArgumentRole.Amount || !last.args[0].quantity ||
      last.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return false;
  if (measuredProhibition(sign)) return true;
  return terminalInstruction(sign) && (actions.length === 1
    ? independentInstructionHead(sign, true)
    : sharedProhibition(sign) && actions.every(a => a.predicate.semanticClass === "manipulate" &&
        a.force === AdviceForce.Warning && (a === last || !a.args.length)));
}

function selectedClauseAdjunct(left: HpsgSign, right: HpsgSign): {
  type: HpsgSign["type"]; rule: string; programBoundary?: HpsgClinicalAdjunctFeature["programBoundary"];
} | undefined {
  const connective = marker(left);
  if (!connective || connective.kind !== "independent" && connective.kind !== "coordination") return undefined;
  // An alternative marker can first take its punctuation while still
  // waiting for the antecedent. In particular, withholding advice has no
  // administration head with which to build a pending utterance.
  const alternative = right.synsem.valence.instructionCondition;
  if (connective.implicit && left.span.end === right.span.start && right.type === "connector-sign" &&
      alternative?.alternative && !alternative.predicate)
    return { type: "head-marker-phrase", rule: "hpsg.cx.utterance.punctuated-linker" };
  // Method + Manner alone is a local adjunct, not an administration
  // awaiting a new Dose. The adjacent measured Method must license it.
  if (connective.implicit && mannerFragment(right))
    return { type: "utterance-adjunct-phrase", rule: "hpsg.cx.utterance.marked-method-manner" };
  const negative = negativeAdjunct(right) && !separateInstructionWarning(right) || measuredProhibition(right);
  // A complete shared prohibition with a bound Time remains an
  // adjunct across an overt conjunction, including after terminal
  // closure. Its own cadence cannot license a medication member.
  const localSafety = connective.implicit
    ? scopedSafetyInstruction(right) ||
        negative && (sharedProhibition(right) || independentInstructionHead(right, true))
    : connective.kind === "coordination" && negative && sharedProhibition(right) &&
        right.synsem.valence.instructionActions?.some(frame => frame.args.some(isCadenceArgument));
  const advice = right.synsem, actions = advice.valence.instructionActions;
  // A complete independent withholding directive can remain advice without an
  // executable calendar target. Its selected Action owns the whole daughter.
  const withholding = connective.kind === "independent" && !advice.cont.clinicalAdjunct &&
    !advice.head.schedule && localWithholdingDirective(right);
  const anatomical = anatomicalCalendarTargets(right);
  const eventCalendar = eventCalendarTargets(right), conditional = pendingConditionalTarget(right.synsem);
  // A complete calendar target may select its local punctuation daughter.
  // An explicit conjunction can still join the Calendar nominal's own members;
  // a complete right target alone does not license external adjunct scope.
  // A partially resolved locative stays on its owning warning. It can consume
  // the delimiter without licensing any anatomical recipient or amount-only hold.
  const pendingSite = advice.cont.clinicalAdjunct?.conditionTarget;
  const unresolvedSite = pendingSite?.hasUnconsumedSource && pendingSite.site &&
    !pendingSite.members && !pendingSite.condition && !pendingSite.durationBounded &&
    (pendingSite.excludedWeekdays?.length || pendingSite.excludedDates?.length) &&
    actions?.length === 1 && actions[0].predicate.semanticClass === "withhold-administration";
  const calendarTarget = Boolean(anatomical || eventCalendar || unresolvedSite);
  // A delimited administration can already include its
  // own withholding target. Its measured head cannot be the trailing
  // calendar adjunct of the preceding instruction.
  if (connective.implicit && calendarTarget) {
    const { dose, method } = advice.head;
    const owner = dose?.actionBinding?.administration ?? dose?.actionBinding?.frame;
    if (owner && !dose?.defaulted && dose?.attachmentClass !== "procedure" &&
        method?.headClass === "administration" && selectedActionOwnsMethod(owner, method)) return undefined;
  }
  const schedule = scheduleAdjunct(right);
  const limit = schedule && LIMITS.some(key => right.synsem.head.schedule?.[key] !== undefined);
  const clinical = right.synsem.cont.clinicalAdjunct;
  const supports = right.synsem.valence.instructionSupports;
  const support = right.synsem.head.method?.supportVerb === true &&
    !right.synsem.head.dose && !right.synsem.head.schedule && !right.synsem.valence.site &&
    !right.synsem.valence.prn && supports?.length === 1 && Boolean(supports[0].condition) &&
    !supports[0].administration && right.synsem.valence.instructionActions?.length === 1 &&
    selectedActionOrigin(right.synsem.valence.instructionActions[0]) === selectedActionOrigin(supports[0].frame);
  // A complete calendar restriction selects its actual local delimiter just
  // as a dated schedule does; it supplies no new condition or administration.
  const exclusion = hasCalendarRestriction(right.synsem) && !clinical!.unresolved &&
    !clinical!.condition && !clinical!.conditionTarget && !clinical!.calendarDayCondition &&
    !clinical!.treatmentPause && !right.synsem.head.method && !right.synsem.head.dose &&
    !right.synsem.valence.site && !right.synsem.valence.prn &&
    !right.synsem.valence.instructionActions?.length && !right.synsem.cont.condition &&
    !right.synsem.cont.guard && !right.synsem.cont.scopedAdministrations?.length;
  // A complete named-cycle constraint owns its local delimiter just as a dated
  // calendar does. The same-cycle unifier retains its ordinal, cap or day-one
  // daughter on the existing administration before a later phase can join.
  const namedCycle = schedule && Boolean(right.synsem.head.schedule?.cycleDayConstraint?.cycleConcept);
  const calendar = schedule && Boolean(right.synsem.head.schedule?.calendarEvents?.length) || namedCycle || exclusion;
  const course = continuationCourseAdjunct(right);
  // An already closed administration instruction selects its local delimiter
  // without supplying a numeric limit or another administration Amount.
  const rows = right.synsem.valence.instructions;
  const source = !schedule && !right.synsem.head.method && !right.synsem.head.dose && !actions?.length &&
    rows?.length === 1 && rows[0].evidence?.length === 1 && rows[0].evidence[0].spans?.length === 1
    ? rows[0].evidence[0].spans[0] : undefined;
  // A complete undosed procedure can select its own preposed Time,
  // including after a dose with an implicit administration verb.
  const localAction = connective.implicit && connective.kind === "coordination" &&
    !schedule && !advice.head.method && !advice.head.dose && !advice.cont.condition &&
    !advice.valence.prn && !advice.cont.guard && actions?.length === 1 ? actions[0] : undefined;
  const directive = localAction && intrinsicActionDirective(localAction);
  const procedure = directive && localAction && localAction.span.start === right.tokens[0].sourceStart &&
    localAction.span.end === right.tokens[right.tokens.length - 1].sourceEnd &&
    localAction.args.some(arg => arg.role === AdviceArgumentRole.Time && !arg.relation &&
      arg.span?.start === localAction.span.start && arg.span.end <= directive.head.start) &&
    !localAction.args.some(arg => arg.role === AdviceArgumentRole.Amount) &&
    selectedDirectiveClosure(right).closed;
  const instruction = procedure || !limit && !calendar && !course &&
    (schedule && right.synsem.head.schedule?.attachmentClass === "administration" ||
      source && source.start === right.tokens[0]?.sourceStart &&
        source.end === right.tokens[right.tokens.length - 1]?.sourceEnd) &&
    rows?.length && rows.every(item => item.attachment === "administration" && !item.frames?.length);
  const clock = connective?.kind === "coordination" && connective.implicit === true && clockFragment(right);
  // A complete maximum occurrence count owns its local delimiter. The
  // selected constraint and schedule share the actual lexical range.
  const cap = schedule && implicitCoordinationDelimiter(left) && selectedOccurrenceCount(right);
  // A lexical anchor and a phrasal event can both supply a complete
  // schedule dependent. A lexical anchor must cover this very daughter
  // and still be available for attachment to an administration.
  const anchors = right.synsem.valence.temporal?.eventAnchors;
  // Immediate is already complete, with no elided governor. It is a
  // possible delimited Time even though it cannot be a bare list noun.
  const immediate = anchors?.length === 1 && anchors[0].event === EventTiming.Immediate;
  const temporal = connective.implicit === true && schedule &&
    (anchors?.length === 1 && (anchors[0].bare || immediate) &&
      !anchors[0].owner && !anchors[0].onset &&
      anchors[0].sourceRange.start === right.tokens[0].sourceStart &&
      anchors[0].sourceRange.end === right.tokens[right.tokens.length - 1].sourceEnd &&
      right.synsem.head.schedule?.when?.some(event => event === anchors[0].event) ||
    // A fronted temporal dependent awaits its own head. The preceding
    // independent delimiter cannot close it as a backward schedule.
    Boolean(right.synsem.cont.eventSelections?.length) && eventFragment(right) &&
      !right.synsem.cont.eventSelections!.some(event => event.initialActivity) ||
    connective.kind === "coordination" &&
      (cap || right.synsem.head.schedule!.duration !== undefined ||
        cadenceFragment(right) && Boolean(right.synsem.valence.temporal?.recurrenceRanges?.length)));
  // A complete authored PRN selects its actual local comma without becoming
  // another administration or reopening the preceding instruction body.
  const indication = connective.kind === "coordination" && connective.implicit === true &&
    completeIndication(right);
  if (!(connective?.kind === "independent" || connective?.kind === "coordination" &&
        (conditional || localSafety || clock || temporal || indication || limit || (calendarTarget || namedCycle || course || instruction || exclusion || support) && connective.implicit)) ||
      !negative && !localSafety && !withholding && !calendarTarget && !conditional && !limit && !calendar && !course && !clock && !temporal && !indication && !instruction && !support || !closed(right)) return undefined;
  // A postposed date list restricts its administration locally. Unlike a
  // shared warning or limit, it does not scope over later course phases.
  // Comma-marked temporal modifiers keep the utterance-adjunct category: the complete
  // preceding phrase selects the scope; generic clause unification cannot.
  // A delimited onset is also postposed. It still needs the preceding
  // administration and cannot discharge on the next method to its right.
  const type = calendar || course || instruction || support ? "head-marker-phrase" : "utterance-adjunct-phrase";
  const markers = (anatomical || negative) && left.synsem.cont.instructionRelationMarkers;
  const boundary = markers && markers.length === 1 ? markers[0] : undefined;
  return { type, programBoundary: boundary, rule: anatomical ? "hpsg.cx.utterance.anatomical-withholding-adjunct"
        : eventCalendar ? "hpsg.cx.utterance.event-withholding-adjunct"
        : withholding ? "hpsg.cx.utterance.withholding-advice-adjunct"
        : localSafety ? "hpsg.cx.utterance.scoped-safety-instruction"
        : negative ? "hpsg.cx.regimen.trailing-shared-negative-instruction"
        : calendar ? "hpsg.cx.utterance.postposed-calendar-adjunct"
        : clock ? "hpsg.cx.utterance.postposed-clock-adjunct"
        : temporal ? "hpsg.cx.utterance.postposed-schedule-adjunct"
        : indication ? "hpsg.cx.utterance.postposed-prn-adjunct"
        : course ? "hpsg.cx.utterance.continuation-course-adjunct"
        : instruction ? "hpsg.cx.utterance.administration-instruction-adjunct"
        : support ? "hpsg.cx.utterance.support-condition-adjunct" : "hpsg.cx.utterance.trailing-shared-limit" };
}
/** A marked adjunct and an open conjunction are distinct daughters. An
 * actual measured Event may license both. The preceding administration
 * still has to supply its own distinct offset before it can share a Dose. */
function exclusivelyAdjunct(left: HpsgSign, right: HpsgSign): boolean {
  if (!selectedClauseAdjunct(left, right)) return false;
  // A complete local Day+Time is also a potential coordinated position.
  // Its earlier measured recipient decides whether it coalesces. Keep
  // the ordinary adjunct reading live, but do not discard the clause.
  if (implicitCoordinationDelimiter(left)) {
    const position = localPosition(right);
    if (position && typeof position.day === "string" && typeof position.time === "string" &&
        position.lastDay > position.lastTime && position.firstDay === position.lastDay &&
        position.firstTime === position.lastTime && position.firstTime >= right.tokens[0].sourceStart)
      return false;
  }
  const events = right.synsem.cont.eventSelections;
  if (!implicitCoordinationDelimiter(left) || events?.length !== 1 || !eventFragment(right)) return true;
  const event = events[0];
  return !event.timing || event.owner !== undefined || event.daughters.length !== 1 ||
    !event.daughters[0].quantity || !event.daughters[0].nominal.event ||
    event.start !== right.span.start || event.end !== right.span.end;
}
export function markedAdjunctRule(): HpsgPhraseRule<HpsgClauseContext> { return {
  id: "hpsg.phrase.marked-adjunct",
  left: "connector-sign",
  combine: (_context, left, right, accept) => markedClauseAdjunct(left, right, accept)
}; }
function markedClauseAdjunct(
  left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance
): HpsgSign | undefined {
  const selected = selectedClauseAdjunct(left, right);
  if (!selected) return undefined;
  const { type, programBoundary } = selected;
  const local = programBoundary && type === "utterance-adjunct-phrase" && measuredProhibition(right);
  const synsem = programBoundary
    ? Object.assign({}, right.synsem, {
        ...(local ? { head: { ...right.synsem.head, dose: undefined, method: undefined } } : {}),
        cont: Object.assign({}, right.synsem.cont, {
          clinicalAdjunct: Object.assign({}, right.synsem.cont.clinicalAdjunct, {
            localRanges: right.synsem.cont.clinicalAdjunct?.localRanges ?? [],
            evidence: right.synsem.cont.clinicalAdjunct?.evidence ?? [],
            programBoundary
          })
        })
      })
    : right.synsem;
  const consumed = new Set(left.consumedTokenIndices);
  for (const index of right.consumedTokenIndices) consumed.add(index);
  const score = left.score + right.score + 1;
  if (acceptMother && !acceptMother(type, left.span.start, right.span.end, synsem,
      consumed.size, score, left.evidence.length + right.evidence.length + 1)) return undefined;
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, "right", synsem);
  if (!fs) return undefined;
  const tokens = left.tokens.concat(right.tokens);
  const evidence = left.evidence.concat(right.evidence);
  evidence.push({
    rule: selected.rule,
    tokenIndices: tokens.map(token => token.index)
  });
  const marked = Object.assign({}, right, {
    type, synsem, fs, tokens, span: { start: left.span.start, end: right.span.end },
    consumedTokenIndices: Array.from(consumed),
    construction: { kind: "head-marker" as const, operation: "scope" as const,
      headSide: "right" as const, leftType: left.type, rightType: right.type },
    evidence, score
  });
  // Retain the actual implicit Then daughter until its procedure
  // owner is known. A recipient elsewhere cannot borrow this marker.
  if (type === "utterance-adjunct-phrase" && !programBoundary &&
      right.synsem.cont.clinicalAdjunct?.conditionTarget?.excludedWeekdays?.length &&
      left.synsem.cont.instructionRelationMarkers?.[0]?.implicit)
    connectiveSigns.set(marked, left);
  return marked;
}
interface SelectedTemporalChoiceBranch {
  member: HpsgUtteranceMember;
  frame: AdviceFrame;
  arguments: AdviceArgument[];
  ranges: TextRange[];
  remainder: AdviceFrame;
  amount: HpsgSynsem["head"]["dose"];
}
function choiceInGroup(choice: HpsgUtteranceMember["choice"], group: string) {
  while (choice && choice.groupId !== group) choice = choice.nested;
  return choice;
}
function temporalChoiceBranch(item: HpsgUtteranceMember): SelectedTemporalChoiceBranch | undefined {
  const s = item.synsem, binding = s.head.dose?.actionBinding, frames = s.valence.instructionActions;
  if (item.authored === false || !binding || binding.preparation || !s.head.method || frames?.length !== 1 ||
      s.valence.instructionCondition || s.cont.condition || s.cont.scopedAdministrations?.length ||
      s.nonlocal?.scopeRequirements?.length) return undefined;
  const frame = frames[0], origin = selectedActionOrigin(frame);
  if (selectedActionOrigin(binding.administration ?? binding.frame) !== origin ||
      !selectedActionOwnsMethod(frame, s.head.method)) return undefined;
  const arguments_: AdviceArgument[] = [], ranges: TextRange[] = [];
  for (const clock of s.valence.temporal?.clocks ?? []) {
    if (!clock.owner || selectedActionOrigin(clock.owner) !== origin ||
        clock.selectedScope !== "administration" || !clock.arguments?.length) return undefined;
    arguments_.push(...clock.arguments);
    ranges.push(clock.sourceRange);
  }
  for (const event of s.cont.eventSelections ?? []) {
    if (!event.owner || selectedActionOrigin(event.owner) !== origin ||
        event.representation !== "schedule" || !event.timing?.arguments.length) return undefined;
    arguments_.push(...event.timing.arguments);
    ranges.push(event.source);
  }
  if (!arguments_.length || arguments_.some(argument => !argument.span ||
      !frame.args.some(actual => equalStructuredValues(actual, argument)))) return undefined;
  const args = frame.args.filter(argument => !arguments_.some(actual => equalStructuredValues(actual, argument)));
  // Compare every non-temporal value, including provider annotations and force.
  // Only each branch's selected timing and source envelope may differ.
  const relation = frame.relation && arguments_.some(argument => argument.relation === frame.relation) &&
    !args.some(argument => argument.relation === frame.relation) ? undefined : frame.relation;
  const remainder = { ...frame, args, relation, span: { start: 0, end: 0 }, sourceText: "" };
  // The Amount references this very Action. Compare the same non-temporal
  // content along both paths while retaining independent owners unchanged.
  const amount = { ...s.head.dose!, actionBinding: { ...binding,
    frame: binding.frame === frame ? remainder : binding.frame,
    administration: binding.administration === frame ? remainder : binding.administration } };
  return { member: item, frame, arguments: arguments_, ranges, remainder, amount };
}
/** A shared head selecting an actual temporal disjunction retains one complete
 * argument as well as its executable branch daughters. Later mothers derive it
 * again from their current selected scope, never from a stale prefix frame. */
function temporalChoiceSynsem(
  value: HpsgUtterance, left: HpsgSign, right: HpsgSign, context: HpsgClauseContext
): HpsgSynsem | undefined {
  if (value.pending || !value.links.some(link => link.kind === "alternative" && !link.condition)) return undefined;
  const groups = new Map<string, HpsgUtteranceLink[]>();
  for (const link of value.links) {
    if (link.kind !== "alternative" || link.condition) continue;
    const connector = connectiveSigns.get(link);
    if (connector?.synsem.cont.coordinationMarker?.coordination !== "disjunction") continue;
    for (let choice = value.members[link.from].choice; choice; choice = choice.nested) {
      const other = choiceInGroup(value.members[link.to].choice, choice.groupId);
      if (!other || other.branchId === choice.branchId) continue;
      const links = groups.get(choice.groupId);
      if (links) links.push(link);
      else groups.set(choice.groupId, [link]);
      break;
    }
  }
  if (!groups.size) return undefined;
  const actions: AdviceFrame[] = [];
  let completeHead: HpsgSynsem | undefined;
  for (const [group, links] of groups) {
    const members = value.members.filter(item => choiceInGroup(item.choice, group));
    const firstIndex = value.members.indexOf(members[0]), lastIndex = value.members.indexOf(members[members.length - 1]);
    if (members.length < 2 || lastIndex - firstIndex + 1 !== members.length ||
        value.links.some(link => firstIndex <= link.from && link.to <= lastIndex &&
          (link.kind === "sequence" || link.kind === "independent" || link.condition))) continue;
    const branches = members.map(temporalChoiceBranch);
    if (branches.some(branch => !branch)) continue;
    const selected = branches as SelectedTemporalChoiceBranch[], first = selected[0];
    const origin = selectedActionOrigin(first.frame), firstSynsem = first.member.synsem;
    if (selected.some(branch => branch.member.phase !== first.member.phase ||
        selectedActionOrigin(branch.frame) !== origin ||
        !equalStructuredValues(branch.amount, first.amount) ||
        !equalStructuredValues(branch.remainder, first.remainder) ||
        !equalStructuredValues(branch.member.synsem.head.method, firstSynsem.head.method) ||
        !equalStructuredValues(branch.member.synsem.head.route, firstSynsem.head.route) ||
        !equalStructuredValues(branch.member.synsem.valence.site, firstSynsem.valence.site) ||
        !equalStructuredValues(branch.member.synsem.valence.prn, firstSynsem.valence.prn) ||
        !equalStructuredValues(branch.member.synsem.cont.guard, firstSynsem.cont.guard) ||
        !equalStructuredValues(branch.member.synsem.cont.clinicalAdjunct, firstSynsem.cont.clinicalAdjunct))) continue;
    const args = selected.reduce((all, branch) => all.concat(branch.arguments), [] as AdviceArgument[]);
    const ranges = selected.reduce((all, branch) => all.concat(branch.ranges), [] as TextRange[]);
    const relation = args[0].relation ?? first.frame.relation;
    const completePhrase = args.some(argument => argument.authoredPhrase || argument.role === AdviceArgumentRole.Duration ||
      (argument.relation ?? first.frame.relation) !== relation);
    const span = {
      start: completePhrase ? Math.min(...ranges.map(range => range.start)) : Math.min(...args.map(argument => argument.span!.start)),
      end: Math.max(...ranges.map(range => range.end))
    };
    const coverage = ranges.concat(links.map(link => link.sourceRange)).sort((a, b) => a.start - b.start);
    // The complete argument may contain only its actual temporal and connective
    // daughters. An intervening independent argument is not swallowed by a span.
    let covered = true;
    for (const daughter of [left, right]) {
      let index = 0;
      for (const token of daughter.tokens) {
        if (token.sourceStart < span.start || token.sourceEnd > span.end) continue;
        while (index < coverage.length && coverage[index].end < token.sourceEnd) index++;
        if (index === coverage.length || token.sourceStart < coverage[index].start) { covered = false; break; }
      }
      if (!covered) break;
    }
    if (!covered || actions.some(action => selectedActionOrigin(action) === origin)) continue;
    const argument: AdviceArgument = { role: AdviceArgumentRole.Time,
      text: context.deps.sourceText?.(span.start, span.end) ?? context.state.input.slice(span.start, span.end),
      span, ...(completePhrase ? { authoredPhrase: true } : relation ? { relation } : {}) };
    const parentSpan = { start: first.frame.span.start, end: Math.max(span.end, ...selected.map(branch => branch.frame.span.end)) };
    const parent = preserveSelectedActionOrigin(first.frame, { ...first.frame,
      relation: completePhrase ? first.remainder.relation : first.frame.relation,
      args: [...first.remainder.args, argument].sort((a, b) => (a.span?.start ?? parentSpan.start) - (b.span?.start ?? parentSpan.start)),
      span: parentSpan, sourceText: context.deps.sourceText?.(parentSpan.start, parentSpan.end) ??
        context.state.input.slice(parentSpan.start, parentSpan.end) });
    actions.push(parent);
    if (members.length === value.members.length) completeHead = firstSynsem;
  }
  if (!actions.length) return undefined;
  const result: HpsgSynsem = { head: completeHead ? {
    method: completeHead.head.method, dose: completeHead.head.dose, route: completeHead.head.route
  } : {}, valence: { instructionActions: actions,
    ...(completeHead?.valence.site ? { site: completeHead.valence.site } : {}),
    ...(completeHead?.valence.prn ? { prn: completeHead.valence.prn } : {}),
    ...(completeHead?.valence.instructionDirectives ? {
      instructionDirectives: completeHead.valence.instructionDirectives.filter(directive =>
        selectedActionOrigin(directive.frame) === selectedActionOrigin(actions[0])).map(directive =>
        ({ ...directive, frame: actions[0] }))
    } : {}) }, cont: {
      ...(completeHead?.cont.guard ? { guard: completeHead.cont.guard } : {}),
      ...(completeHead?.cont.clinicalAdjunct ? { clinicalAdjunct: completeHead.cont.clinicalAdjunct } : {})
    } };
  return completeHead ? publishSelectedActionOccurrences(result) : result;
}
/** A connected day-domain Amount inherits the selected administration head,
 * while this occurrence's actual Amount and Clock supply its own arguments.
 * The antecedent retains all of its separately authored arguments. */
function closeActivityDayAmountHead(
  target: HpsgUtteranceMember, antecedent: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const source = antecedent.synsem, next = target.synsem;
  const amount = next.head.dose, method = source.head.method, binding = source.head.dose?.actionBinding;
  const ranges = next.valence.temporal?.doseRanges, clocks = next.valence.temporal?.clocks ?? [];
  if (!amount || amount.actionBinding || amount.defaulted || !amount.unit ||
      typeof amount.value !== "number" || amount.range || amount.comparator || amount.clinicalQuantity ||
      amount.divisionCount !== undefined || amount.attachmentClass === "procedure" ||
      !method || method.headClass !== "administration" || next.head.method !== method ||
      next.head.route !== source.head.route || !binding || binding.preparation ||
      source.valence.prn || source.cont.guard || source.cont.condition ||
      source.valence.site || next.valence.site || next.valence.prn || next.cont.guard || next.cont.condition ||
      next.valence.instructionActions?.length || next.valence.instructionDirectives?.length ||
      !ranges || ranges.length !== 1 || !clocks.length &&
        next.head.schedule?.timingReference !== "previous-weekday-complement") return undefined;
  const range = ranges[0];
  if (range.start !== target.sourceRange.start || range.end > target.sourceRange.end ||
      clocks.some(clock => clock.owner || clock.selectedScope !== "administration" ||
        range.end > clock.sourceRange.start || clock.sourceRange.end > target.sourceRange.end ||
        !clock.arguments?.length || clock.arguments.some(argument => argument.role !== AdviceArgumentRole.Time ||
          !argument.span || argument.span.start < clock.sourceRange.start || argument.span.end > clock.sourceRange.end)))
    return undefined;
  const owner = binding.administration ?? binding.frame;
  const head = source.valence.instructionActions?.find(frame => frame === owner);
  if (!head || !selectedActionOwnsMethod(head, method) || head.args.indexOf(binding.argument) < 0 ||
      head.polarity === AdvicePolarity.Negate || head.modality ||
      head.force === AdviceForce.Warning || head.force === AdviceForce.Caution) return undefined;
  const argument: AdviceArgument = { role: AdviceArgumentRole.Amount,
    text: context.state.input.slice(range.start, range.end), normalized: amount.unit,
    quantity: { value: amount.value, unit: amount.unit }, span: range };
  const args = clocks.reduce((values, clock) => values.concat(clock.arguments!), [] as AdviceArgument[]);
  args.push(argument);
  // A copied head relation must be licensed by this occurrence's actual arguments.
  // Qualifiers owned only by the antecedent cannot govern its replacement Amount.
  if (head.relation !== undefined && !args.some(value => value.relation === head.relation)) return undefined;
  const span = { start: head.span.start, end: Math.max(range.end, ...clocks.map(clock => clock.sourceRange.end)) };
  const frame = preserveSelectedActionOrigin(head, { ...head, args, span,
    sourceText: context.state.input.slice(span.start, span.end) });
  const dose = { ...amount, actionBinding: { frame, argument } };
  let synsem: HpsgSynsem = { ...next, head: { ...next.head, dose },
    valence: { ...next.valence, instructionActions: [frame], instructionAmounts: [{ dose, method }],
      instructionDirectives: source.valence.instructionDirectives?.filter(directive => directive.frame === head)
        .map(directive => ({ ...directive, frame })),
      temporal: { ...next.valence.temporal, clocks: selectClockDaughters(clocks, [frame], dose, method) } } };
  synsem = publishSelectedAdministrationAction(synsem, method, frame, [frame]);
  const selected = clauseMother(memberSigns.get(antecedent)!, memberSigns.get(target)!, synsem,
    "hpsg.cx.utterance.activity-day-amount-head-ellipsis");
  return selected && closed(selected) ? changedMember(target, synsem, selected) : undefined;
}
/** Only a complete partition of this same administration can share a
 * single authored Clock. The recipient selects its own Amount and calendar.
 * A conflicting or missing antecedent Clock leaves the recipient unclocked. */
function sharePartitionClock(
  target: HpsgUtteranceMember, domain: readonly HpsgUtteranceMember[], context: HpsgClauseContext,
  activityDomain = false
): HpsgUtteranceMember {
  const next = target.synsem, dose = next.head.dose, schedule = next.head.schedule;
  const method = next.head.method, ranges = next.valence.temporal?.doseRanges;
  if (!dose?.unit || dose.actionBinding && !activityDomain || dose.defaulted || typeof dose.value !== "number" ||
      dose.comparator || dose.range || dose.clinicalQuantity || dose.attachmentClass === "procedure" ||
      !method || method.headClass !== "administration" || !ranges || ranges.length !== 1 ||
      ranges[0].start < target.sourceRange.start || ranges[0].end > target.sourceRange.end ||
      !activityDomain && (next.valence.instructionActions?.length || next.cont.clinicalAdjunct ||
        !schedule?.dayOfWeek?.length) || next.valence.temporal?.clocks?.length ||
      next.valence.prn || next.cont.condition || next.cont.guard ||
      !schedule || hasScheduleKeys(schedule, CONTINUATION_TIME) || schedule.timingReference ||
      hasScheduleKeys(schedule, COURSE) || hasScheduleKeys(schedule, CADENCE) || schedule.count !== undefined) return target;
  const days = new Set(schedule.dayOfWeek);
  let selected: string | undefined;
  for (const prior of domain) {
    const source = prior.synsem, calendar = source.head.schedule;
    const clocks = source.valence.temporal?.clocks;
    if (source.head.method !== method || source.head.route !== next.head.route || source.valence.site !== next.valence.site ||
        source.head.dose?.unit !== dose.unit || source.valence.prn || source.cont.guard ||
        source.cont.condition || !calendar || !activityDomain && (source.cont.clinicalAdjunct || !calendar.dayOfWeek?.length) ||
        calendar.when?.length || calendar.timeOfDay?.length !== 1 || calendar.timingReference ||
        calendar.clockWindow || calendar.eventWindow || calendar.eventAlternatives?.length || calendar.activityTiming?.length ||
        hasScheduleKeys(calendar, COURSE) || hasScheduleKeys(calendar, CADENCE) || calendar.count !== undefined ||
        clocks?.length !== 1 || clocks[0].values.length !== 1 || clocks[0].selectedScope !== "administration" ||
        clocks[0].sourceRange.start < prior.sourceRange.start || clocks[0].sourceRange.end > prior.sourceRange.end ||
        clocks[0].values[0] !== calendar.timeOfDay[0] || selected && selected !== calendar.timeOfDay[0]) return target;
    selected = calendar.timeOfDay[0];
    for (const day of calendar.dayOfWeek ?? []) {
      if (days.has(day)) return target;
      days.add(day);
    }
  }
  if (!selected || !activityDomain && days.size !== Object.keys(FhirDayOfWeek).length) return target;
  const inherited = shareSchedule(target, domain[0], ["timeOfDay"], context);
  return inherited.synsem.valence.temporal?.clocks?.some(clock => clock.values[0] === selected) ? inherited : target;
}

/** A remaining-day nominal refers to the preceding selected calendar component.
 * Independent punctuation can separate the reference from its antecedent; an
 * explicit sequence or choice does not supply an unambiguous calendar domain. */
function closeWeekdayComplementReferences(
  value: HpsgUtterance, context: HpsgClauseContext, completeSource: boolean
): HpsgUtterance {
  if (value.pending) return value;
  let members = value.members;
  let changed: HpsgUtteranceMember[] | undefined;
  for (let index = 1; index < members.length; index++) {
    let target = members[index];
    const schedule = target.synsem.head.schedule;
    if (!schedule || schedule.attachmentClass === "procedure" || target.choice) continue;
    const namedDays = schedule.dayOfWeek?.length;
    if (namedDays ? schedule.timingReference || !completeSource || target.synsem.head.dose?.actionBinding ||
        schedule.timeOfDay?.length : schedule.timingReference !== "previous-weekday-complement") continue;
    const incoming = value.links.find(link => link.to === index);
    if (!incoming || incoming.kind !== "coordination" && incoming.kind !== "independent") continue;
    if (namedDays && (incoming.kind !== "coordination" || incoming.phaseBoundary)) continue;
    const antecedent = members[incoming.from];
    const activityDomain = Boolean(antecedent.synsem.cont.clinicalAdjunct?.calendarDayCondition &&
      !antecedent.synsem.head.schedule?.dayOfWeek?.length);
    const targetClinical = target.synsem.cont.clinicalAdjunct;
    if (activityDomain && (!completeSource || incoming.phaseBoundary || targetClinical?.condition ||
        targetClinical?.calendarDayCondition || targetClinical?.conditionTarget || targetClinical?.withholding ||
        targetClinical?.unresolved)) continue;
    const domain: HpsgUtteranceMember[] = [];
    let cursor = incoming.from;
    while (cursor >= 0) {
      const prior = members[cursor], calendar = prior.synsem.head.schedule;
      const clinical = prior.synsem.cont.clinicalAdjunct;
      if (prior.choice || calendar?.attachmentClass === "procedure" ||
          calendar?.timingReference === "previous-weekday-complement" ||
          (activityDomain ? calendar?.dayOfWeek?.length || !clinical?.calendarDayCondition ||
            clinical.conditionTarget || clinical.withholding || clinical.unresolved ||
            !equalStructuredValues(clinical.condition, clinical.calendarDayCondition) ||
            !clinical.localRanges.length || clinical.localRanges.some(range =>
              range.start < prior.sourceRange.start || range.end > prior.sourceRange.end)
            : !calendar?.dayOfWeek?.length)) {
        domain.length = 0;
        break;
      }
      domain.push(prior);
      const previous = value.links.find(link => link.to === cursor);
      if (!previous || previous.kind !== "coordination" || previous.phaseBoundary) break;
      cursor = previous.from;
    }
    if (!domain.length) continue;
    if (namedDays) {
      const shared = sharePartitionClock(target, domain, context);
      if (shared !== target) {
        if (!changed) { changed = members.slice(); members = changed; }
        changed[index] = shared;
      }
      continue;
    }
    if (activityDomain) {
      const inheritedHead = target.synsem.head.method === antecedent.synsem.head.method;
      if (target.synsem.head.dose && !target.synsem.head.dose.actionBinding) {
        const selected = closeActivityDayAmountHead(target, antecedent, context);
        if (!selected) continue;
        target = selected;
      }
      // An actual day-domain predicate, unlike an arbitrary clinical guard,
      // supplies the complement while retaining its selected Boolean polarity.
      const original = memberSigns.get(target)!;
      const reference = original.evidence.filter(proof => (proof.scheduleFields?.indexOf("timingReference") ?? -1) >= 0);
      const referenceRanges = evidenceRanges(reference, context).filter(range =>
        target.sourceRange.start <= range.start && range.end <= target.sourceRange.end);
      if (!referenceRanges.length) continue;
      const conditions: MedicationCondition[] = [];
      const antecedentRanges: TextRange[] = [];
      for (let priorIndex = domain.length - 1; priorIndex >= 0; priorIndex--) {
        const clinical = domain[priorIndex].synsem.cont.clinicalAdjunct!;
        const condition = clinical.calendarDayCondition!;
        if (!conditions.some(prior => equalStructuredValues(prior, condition))) conditions.push(condition);
        antecedentRanges.push(...clinical.localRanges);
      }
      const membership: MedicationCondition = conditions.length === 1 ? conditions[0] : { kind: "any", conditions };
      const condition: MedicationCondition = membership.kind === "not" ? membership.condition :
        { kind: "not", condition: membership };
      const ranges = [...referenceRanges, ...antecedentRanges];
      const selected = { ...schedule };
      delete selected.timingReference;
      const sign: HpsgSign = { ...original, evidence: [...original.evidence, {
        rule: "hpsg.cx.utterance.activity-day-complement",
        tokenIndices: context.tokens.filter(token => ranges.some(range =>
          range.start <= token.sourceStart && token.sourceEnd <= range.end)).map(token => token.index)
      }] };
      const clinical: HpsgClinicalAdjunctFeature = { ...targetClinical, condition, calendarDayCondition: condition,
        localRanges: [...(targetClinical?.localRanges ?? []), ...referenceRanges],
        evidence: [...(targetClinical?.evidence ?? []), {
          rule: "hpsg.cx.utterance.activity-day-complement", kind: "condition", ranges
        }] };
      if (!changed) { changed = members.slice(); members = changed; }
      const resolved = changedMember(target, { ...target.synsem,
        head: { ...target.synsem.head, schedule: selected },
        cont: { ...target.synsem.cont, clinicalAdjunct: clinical } }, sign);
      changed[index] = inheritedHead ? sharePartitionClock(resolved, domain, context, true) : resolved;
      continue;
    }
    const dayOfWeek = Object.keys(FhirDayOfWeek)
      .map(key => FhirDayOfWeek[key as keyof typeof FhirDayOfWeek])
      .filter(day => !domain.some(prior => prior.synsem.head.schedule!.dayOfWeek!.indexOf(day) >= 0));
    // An empty domain complement must not become an unbounded schedule.
    if (!dayOfWeek.length) continue;
    const evidence = domain.reduce<HpsgSign["evidence"]>((proofs, prior) =>
      proofs.concat(memberSigns.get(prior)!.evidence
        .filter(proof => (proof.scheduleFields?.indexOf("dayOfWeek") ?? -1) >= 0)), []);
    const selected: HpsgScheduleFeature = { ...schedule, dayOfWeek,
      sourceRanges: [...(schedule.sourceRanges ?? []), ...evidenceRanges(evidence, context)] };
    delete selected.timingReference;
    const original = memberSigns.get(target)!;
    const reference = original.evidence.filter(proof => (proof.scheduleFields?.indexOf("timingReference") ?? -1) >= 0);
    const sign: HpsgSign = { ...original, evidence: [...original.evidence, ...evidence, {
      rule: "hpsg.cx.utterance.weekday-complement",
      tokenIndices: [...reference, ...evidence].reduce<number[]>((indices, proof) => indices.concat(proof.tokenIndices), []),
      scheduleFields: ["dayOfWeek"]
    }] };
    if (!changed) { changed = members.slice(); members = changed; }
    const resolved = changedMember(target, { ...target.synsem, head: { ...target.synsem.head, schedule: selected } }, sign);
    changed[index] = completeSource ? sharePartitionClock(resolved, domain, context) : resolved;
  }
  return changed ? Object.assign({}, value, { members: changed }) : value;
}

const UTTERANCE_SCORE_INCREMENT = 1, UTTERANCE_EVIDENCE_INCREMENT = 1;
/** A single closed recipient retains its actual Action dependencies
 * under an exterior pending link. Its member can therefore use the same
 * ordered partition proof as the native chart. No new shared scope, link,
 * phase or member choice may be introduced by the competing split. */
function simpleMember(member: HpsgUtteranceMember): HpsgSign | undefined {
  const sign = memberSigns.get(member);
  if (!sign || member.synsem !== sign.synsem || member.choice || member.authored === false ||
      member.allowance || member.administrationGroup || member.daughters || member.daughterLinks ||
      member.sourceRange.start !== sign.tokens[0].sourceStart ||
      member.sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return sign;
}

/** A final warning already bound to one member can cross an implicit
 * join only with the same independent adjunct daughter and source. */
function recipientWarning(value: HpsgUtterance, index: number): HpsgSign | undefined {
  const entry = value.adjuncts?.[0];
  if (!entry || value.adjuncts!.length !== 1 || entry.from !== index || entry.to !== index ||
      entry.boundaryPending || entry.alternativeGroup !== undefined) return;
  const sign = utteranceAdjunctSigns.get(entry);
  const member = value.members[index];
  if (!sign || sign.synsem !== entry.synsem || sign.type !== "utterance-adjunct-phrase" ||
      entry.sourceRange.start !== sign.tokens[0].sourceStart ||
      entry.sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      entry.sourceRange.end !== member.sourceRange.end ||
      !entry.synsem.cont.clinicalAdjunct?.programBoundary ||
      !equalStructuredValues(entry.synsem.cont.clinicalAdjunct, member.synsem.cont.clinicalAdjunct)) return;
  const actions = member.synsem.valence.instructionActions;
  const warnings = sign.synsem.valence.instructionActions;
  if (warnings?.length === 1 && actions?.length && actions[actions.length - 1] === warnings[0]) return sign;
}

function singleRecipient(value: HpsgUtterance): HpsgSign | undefined {
  if (value.members.length !== 1 || value.links.length || value.mealPattern ||
      value.members[0].phase !== 0) return;
  if (value.adjuncts ? !recipientWarning(value, 0) : !value.members[0].synsem.head.dose?.actionBinding) return;
  return simpleMember(value.members[0]);
}

function argumentEvidence(proof: HpsgSign["evidence"][number]): boolean {
  return !!(proof.lexicalCategory || proof.scheduleFields || proof.scheduleDefault ||
    proof.routeLexeme || proof.configuredRoute || proof.coordination);
}

/** Join reads the actual member in either projection. Require the
 * same typed arguments, lexical owners and source coverage. Exterior
 * modifiers, conditional scopes and multi-member readings stay local. */
function sameMeasuredRecipient(sign: HpsgSign, projection: HpsgSign): boolean {
  const value = projection.synsem.cont.utterance!;
  if (value.kind || value.pending || value.adjuncts || sign.synsem.cont.utterance ||
      sign.warnings?.length || projection.warnings?.length || sign.score !== projection.score ||
      sign.evidence.length !== projection.evidence.length || sign.span.start !== projection.span.start ||
      sign.span.end !== projection.span.end) return false;
  const inner = singleRecipient(value);
  if (!inner || inner.type !== sign.type || inner.warnings?.length || inner.score !== sign.score ||
      inner.evidence.length !== sign.evidence.length || inner.span.start !== sign.span.start ||
      inner.span.end !== sign.span.end || sign.synsem.head.method || sign.synsem.head.schedule ||
      sign.synsem.valence.prn || sign.synsem.valence.instructionCondition || sign.synsem.valence.instructionReferences ||
      sign.synsem.nonlocal?.scopeRequirements?.length || sign.synsem.cont.eventSelections ||
      !equalStructuredValues(sign.consumedTokenIndices, projection.consumedTokenIndices) ||
      !equalStructuredValues(sign.consumedTokenIndices, inner.consumedTokenIndices)) return false;
  const actions = sign.synsem.valence.instructionActions, other = inner.synsem.valence.instructionActions;
  if (!actions || actions.length !== other?.length) return false;
  for (let i = 0; i < actions.length; i++) if (actions[i] !== other[i]) return false;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i] !== inner.tokens[i] || sign.tokens[i] !== projection.tokens[i]) return false;
  if (sign.tokens.length !== inner.tokens.length || sign.tokens.length !== projection.tokens.length) return false;
  // Structural steps can differ, but the lexical and schedule
  // evidence consumed by later arguments must be identical.
  let cursor = 0;
  for (const proof of sign.evidence) {
    if (!argumentEvidence(proof)) continue;
    while (cursor < inner.evidence.length && !argumentEvidence(inner.evidence[cursor])) cursor++;
    if (!equalStructuredValues(proof, inner.evidence[cursor++])) return false;
  }
  while (cursor < inner.evidence.length) if (argumentEvidence(inner.evidence[cursor++])) return false;
  return equalStructuredValues(utterance(sign), value);
}

/** The independent join consumes a single member, whether the chart
 * supplied the ordinary phrase or its one-member utterance. Retain
 * both sources and issue a common request only when the ordinary one
 * already entered this very join. Agenda order and the first proof
 * stay unchanged. A later or different right daughter is new work. */
function issuedMeasuredJoin(context: HpsgClauseContext, accept: HpsgMotherAcceptance,
  left: HpsgSign, right: HpsgSign): boolean {
  const dose = left.synsem.head.dose!;
  let active = context.clinicalCache.measuredJoins;
  if (active?.accept !== accept) {
    if (!canPlanNativeUnification(context.deps) || !nativeDependencyOptions(context)) return false;
    active = context.clinicalCache.measuredJoins = { accept, byDose: new Map() };
  }
  const sources = active.byDose.get(dose);
  if (!left.synsem.cont.utterance) {
    if (!sources) active.byDose.set(dose, [{ sign: left, right }]);
    else {
      for (const source of sources) if (source.sign === left) {
        source.right = right;
        return false;
      }
      sources.push({ sign: left, right });
    }
  } else if (sources) {
    for (const source of sources) {
      if (source.right !== right) continue;
      if (source.projection === left) return true;
      if (sameMeasuredRecipient(source.sign, left)) {
        source.projection = left;
        return true;
      }
    }
  }
  return false;
}

function admittedRecipient(context: HpsgClauseContext, phrase: HpsgSign, adjunct: HpsgSign,
  accept: HpsgMotherAcceptance, joined?: HpsgUtterance): boolean {
  const table = context.clinicalCache.procedureSpans;
  if (!table?.recipients || table.accept !== accept || !table.shareQualifiedEdges) return false;
  const cell = table.recipients.get(phrase.span.start * (context.limit + 1) + adjunct.span.end);
  if (!cell) return false;
  const prefix = !joined && !phrase.synsem.cont.utterance;
  const value = joined ?? (prefix ? adjunct : phrase).synsem.cont.utterance!;
  let head: HpsgSign | undefined, tail: HpsgSign | undefined, connector: HpsgSign | undefined;
  let warning: HpsgSign | undefined;
  if (joined) {
    // Inspect the licensed join, including any refinement of its two
    // actual members. No competing scope or shared cadence may intervene.
    if (joined.kind !== "independent" || joined.members.length !== 2 || joined.links.length !== 1 ||
        joined.mealPattern || joined.pending || joined.members[0].phase !== 0) return false;
    if (joined.adjuncts) {
      warning = recipientWarning(joined, 1);
      if (!warning || joined.members[1].phase !== 1) return false;
    }
    const link = joined.links[0];
    if (link.kind !== joined.kind || link.from !== 0 || link.to !== 1 || !link.implicit ||
        link.condition || link.recipientDomain || link.prnAmountEllipsis || link.cadenceDonor !== undefined) return false;
    connector = connectiveSigns.get(link);
    const markers = connector?.synsem.cont.instructionRelationMarkers;
    if (!connector || !markers?.[0]?.implicit || markers.length !== 1 || markers[0].kind !== AdviceRelation.Then ||
        !equalStructuredValues(markers[0].sourceRange, link.sourceRange) || !procedureRun(table, connector)) return false;
    head = simpleMember(joined.members[0]);
    tail = simpleMember(joined.members[1]);
    if (!tail || tail.span.start !== connector.span.end || tail.span.end !== adjunct.span.end ||
        connector.span.start !== adjunct.span.start) return false;
  } else if (prefix) {
    // A preposed procedure may join a selected terminal with its
    // own independent warning. Keep that actual adjunct and its scope.
    if (value.kind || value.pending || !value.adjuncts) return false;
    warning = recipientWarning(value, 0);
    if (!warning) return false;
    head = phrase;
    tail = singleRecipient(value);
  } else {
    if (value.kind || value.adjuncts) return false;
    head = singleRecipient(value);
    tail = adjunct;
  }
  if (!head || !tail || head.span.end !== adjunct.span.start) return false;
  const a = procedureRun(table, head);
  if (!a || a.scheduled || a.warning || (prefix ? !a.lastMarker || a.firstMarker : !a.measured || a.lastMarker))
    return false;
  const b = procedureRun(table, tail);
  if (!b || b.lastMarker || b.measured) return false;
  if (prefix || joined) {
    if (b.firstMarker || !b.scheduled || !!b.warning !== !!warning || a.firstMarker ||
        head.span.start !== phrase.span.start || prefix && (tail.span.start !== adjunct.span.start ||
          tail.span.end !== adjunct.span.end)) return false;
  } else if (!b.firstMarker || !b.scheduled && (tail.synsem.head.schedule || tail.synsem.head.method)) return false;
  for (const existing of cell) {
    const prior = existing.synsem.cont.utterance!;
    if (prior.kind !== value.kind || prior.pending !== value.pending ||
        !!prior.adjuncts !== !!warning || warning && recipientWarning(prior, 0) !== warning ||
        existing.score !== phrase.score + adjunct.score + UTTERANCE_SCORE_INCREMENT ||
        existing.evidence.length !== phrase.evidence.length + adjunct.evidence.length + UTTERANCE_EVIDENCE_INCREMENT ||
        existing.consumedTokenIndices.length !== phrase.consumedTokenIndices.length + adjunct.consumedTokenIndices.length)
      continue;
    const current = procedureRun(table, memberSigns.get(prior.members[0])!);
    if (current && hasProcedureSpan(a, b, current, connector, prior.members[0].synsem)) return true;
  }
  return false;
}

function makeMother(
  left: HpsgSign, right: HpsgSign, value: HpsgUtterance, context: HpsgClauseContext, rule: string,
  acceptMother?: HpsgMotherAcceptance, saturated = false
): HpsgSign | undefined {
  const leftConsumed = left.consumedTokenIndices, rightConsumed = right.consumedTokenIndices;
  let consumed: Set<number> | undefined;
  let consumedCount: number;
  if (areDisjointAscending(leftConsumed, rightConsumed)) {
    consumedCount = leftConsumed.length + rightConsumed.length;
  } else {
    consumed = new Set(leftConsumed);
    for (const index of rightConsumed) consumed.add(index);
    consumedCount = consumed.size;
  }
  // The complete utterance closes cross-clause temporal valence after every
  // authored successor adjunct is present, still before chart selection.
  if (!saturated && left.span.start === 0 && right.span.end === context.limit) {
    value = closeWeekdayComplementReferences(value, context, consumedCount === context.limit);
    value = closeAlternativeCadence(value, context);
    if (consumedCount === context.limit) value = closeAlternativeCalendar(closeProcedureCalendar(value), context);
    value = closeLabelledWeeks(value, context);
    value = closeRoutineEventTransitions(value);
    value = closeRelativeDayTransitions(value, context);
    value = closeCalendarTransitions(value, context);
    value = closeTreatmentPauseTransitions(value, context);
    value = closeContinuationTime(value, context);
    value = closeDelayedRecipientTransitions(value, context);
    value = closeOrderedAdministrationPoints(value, context);
    value = closeIncompatibleEventTargets(value);
    value = closeUnresolvedClockTargets(value);
    value = closeIncompatibleNominalTargets(value);
    if (consumedCount === context.limit) value = closeRelativePointDaughters(value);
  }
  const selected = temporalChoiceSynsem(value, left, right, context) ??
    (!value.pending && value.members.length === 1 ? value.members[0].synsem : undefined);
  const synsem: HpsgSynsem = { head: selected?.head ?? {}, valence: selected?.valence ?? {}, cont: { ...selected?.cont, utterance: value } };
  if (selected?.valence.prn && consumedCount === context.limit && !context.inheritedAdministration &&
      unfilledModalAdministration(selected)) return undefined;
  const type = value.pending ? "utterance-coordination-tail" : "utterance-phrase";
  const score = left.score + right.score + UTTERANCE_SCORE_INCREMENT;
  const evidenceCount = left.evidence.length + right.evidence.length + UTTERANCE_EVIDENCE_INCREMENT;
  if (acceptMother && !acceptMother(type, left.span.start, right.span.end, synsem, consumedCount, score, evidenceCount))
    return undefined;
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, undefined, synsem);
  if (!fs) return undefined;
  const tokens = [...left.tokens, ...right.tokens];
  const mother: HpsgSign = { type, span: { start: left.span.start, end: right.span.end }, tokens, synsem, fs,
    construction: { kind: "utterance", operation: "compose-utterance", leftType: left.type, rightType: right.type },
    consumedTokenIndices: consumed ? [...consumed] : [...leftConsumed, ...rightConsumed],
    evidence: [...left.evidence, ...right.evidence, { rule, tokenIndices: tokens.map(token => token.index) }],
    score };
  const table = context.clinicalCache.procedureSpans;
  if (table?.shareQualifiedEdges && table.accept === acceptMother && singleRecipient(value)) {
    const index = table.recipients ??= new Map();
    const key = left.span.start * (context.limit + 1) + right.span.end;
    const cell = index.get(key);
    if (cell) cell.push(mother);
    else index.set(key, [mother]);
  }
  return mother;
}
const CADENCE = ["frequency", "frequencyMax", "period", "periodMax", "periodUnit", "timingCode"] as const;
const MONTHLY_CADENCE = [...CADENCE, "weekdayOrdinal", "dayOfWeek", "dayOfMonth"] as const;
const COURSE = ["duration", "durationMax", "durationComparator",
  "durationUnit", "durationMaxUnit", "boundsStart", "boundsEnd"] as const;
const TIME = ["when", "timeOfDay", "offset", "offsetMin", "offsetMax", "activityTiming", "clockWindow", "eventAlternatives"] as const;
const CONTINUATION_TIME = [...TIME, "eventWindow"] as const;
const CADENCE_VALUES = ["frequency", "frequencyMax", "period", "periodMax", "periodUnit"] as const;
const NEXT_ORIGIN = ["phaseStartReference", "treatmentStartOffsetDays"] as const;
type SharedScheduleKey = typeof NEXT_ORIGIN[number] | typeof MONTHLY_CADENCE[number] | typeof COURSE[number] | typeof CONTINUATION_TIME[number];
function hasScheduleKeys(schedule: HpsgScheduleFeature | undefined, keys: readonly SharedScheduleKey[]): boolean {
  return Boolean(schedule && keys.some(key => schedule[key] !== undefined));
}
function evidenceRanges(evidence: readonly HpsgSign["evidence"][number][], context: HpsgClauseContext): TextRange[] {
  const ranges: TextRange[] = [];
  for (const item of evidence) {
    const first = context.tokens[Math.min(...item.tokenIndices)], last = context.tokens[Math.max(...item.tokenIndices)];
    if (first && last) ranges.push({ start: first.sourceStart, end: last.sourceEnd });
  }
  return ranges;
}
/** Time inheritance projects only Time fields, including each correlated option.
 * A preceding option's finite count/course is not a successor's allowance. */
function inheritedTimeSchedule(
  source: HpsgScheduleFeature, keys: readonly SharedScheduleKey[]
): HpsgScheduleFeature {
  const result: HpsgScheduleFeature = {};
  for (const key of keys) {
    const value = source[key];
    if (value === undefined) continue;
    if (key !== "eventAlternatives") {
      (result as Record<string, unknown>)[key] = value;
      continue;
    }
    const original = source.eventAlternatives!;
    let changed = false;
    const options: NonNullable<HpsgScheduleFeature["eventAlternatives"]> = [];
    for (const option of original) {
      const selected = inheritedTimeSchedule(option as HpsgScheduleFeature, keys);
      // Most Event options contain only Time. Retain those actual option objects
      // and their array; only a genuinely distinct allowance needs a projection.
      let exact = true;
      for (const field of Object.keys(option))
        if ((option as Record<string, unknown>)[field] !==
            (selected as Record<string, unknown>)[field]) { exact = false; break; }
      options.push(exact ? option : selected);
      if (!exact) changed = true;
    }
    result.eventAlternatives = changed ? options : original;
  }
  return result;
}

/** Resolve the actual Amount's current administration, not an arbitrary head
 * with the same origin. Other selected Actions retain independent occurrences. */
function inheritedTimeOwner(synsem: HpsgSynsem): AdviceFrame | undefined {
  const binding = synsem.head.dose?.actionBinding, actions = synsem.valence.instructionActions;
  if (!binding || !actions?.length) return undefined;
  // Exact selected membership or an actual constructor predecessor identifies
  // the current occurrence. A shared lexical origin is not an ownership proof.
  const owner = selectedActionOccurrences(actions).current(binding.administration ?? binding.frame);
  if (!owner || !binding.preparation && owner.args.indexOf(binding.argument) < 0 ||
      synsem.head.method && !selectedActionOwnsMethod(owner, synsem.head.method)) return undefined;
  return owner;
}

/** A generic Object may span both the local Amount and PreviousTime.
 * The Amount and its selected Route or Time reference must exhaust it.
 * An authored unit, coded product or unrelated argument remains local. */
function bindTimeReferenceAmount(
  target: HpsgSynsem, ranges: readonly TextRange[], context: HpsgClauseContext
): HpsgSynsem {
  const { method, dose } = target.head, { instructionActions: actions, temporal } = target.valence;
  const amounts = temporal?.doseRanges, binding = dose?.actionBinding;
  if (ranges.length !== 1 || amounts?.length !== 1 || !dose || dose.defaulted ||
      dose.attachmentClass === "procedure" || dose.clinicalQuantity || dose.unresolvedAmount ||
      dose.divisionCount !== undefined || dose.value === undefined && !dose.range || binding?.nominal || binding?.preparation ||
      binding?.administration || method?.headClass !== "administration" || actions?.length !== 1) return target;
  const owner = actions[0], amount = amounts[0], reference = ranges[0];
  if (!selectedActionOwnsMethod(owner, method) || owner.polarity === AdvicePolarity.Negate ||
      amount.end > reference.start || binding && (binding.argument.span?.start !== amount.start || binding.argument.span.end !== amount.end ||
        inheritedTimeOwner(target) !== owner)) return target;
  const object = owner.args.find(arg => {
    if (arg.role !== AdviceArgumentRole.Object || arg.span?.start !== amount.start ||
        hasAdviceArgumentFacts(arg) || arg.authoredPhrase || arg.sourceExtensions?.length ||
        arg.sourceId !== undefined) return false;
    const follows = (span: TextRange) => span.end === arg.span!.end && amount.end <= span.start &&
      !context.state.input.slice(amount.end, span.start).trim();
    const route = target.head.route;
    return follows(reference) || route?.attachmentClass === "administration" &&
      route.sourceRanges?.some(span => span.end <= reference.start && follows(span));
  });
  if (!object) return target;
  const argument: AdviceArgument = binding?.argument ?? { role: AdviceArgumentRole.Amount, span: amount,
    text: context.state.input.slice(amount.start, amount.end), normalized: dose.unit,
    quantity: { value: dose.value, range: dose.range, unit: dose.unit,
      ...(dose.comparator ? { comparator: dose.comparator } : {}) } };
  const base = selectActionArguments(owner, [object]);
  const frame = binding ? base : preserveSelectedActionOrigin(base, { ...base, args: [...base.args, argument] });
  if (binding) return publishSelectedAdministrationAction(target, method, frame, [frame]);
  const bound = { ...dose, actionBinding: { frame, argument } };
  return publishSelectedAdministrationAction({ ...target, head: { ...target.head, dose: bound },
    valence: { ...target.valence, instructionAmounts: [
      ...target.valence.instructionAmounts ?? [], { dose: bound, method }] }
  }, method, frame, [frame]);
}

/** A selected Time daughter retains its Event/Clock carrier when inherited.
 * Only actual donor Action arguments can also become recipient Action arguments.
 * Daughter/source identities stay with the antecedent; no donor Dose or Course
 * is copied. */
function inheritSelectedTime(
  target: HpsgSynsem, donor: HpsgSynsem, keys: readonly SharedScheduleKey[],
  referenceRanges: readonly TextRange[]
): HpsgSynsem {
  const sourceOwner = inheritedTimeOwner(donor), owner = inheritedTimeOwner(target);
  const sourceActions = donor.valence.instructionActions;
  const sourceOccurrences = sourceActions?.length ? selectedActionOccurrences(sourceActions) : undefined;
  // Ownerless Time carriers remain eligible (for example a headless Clock).
  // An owned carrier must resolve to this donor's actual selected occurrence.
  const ownsSourceTime = (candidate: AdviceFrame | undefined): boolean =>
    !candidate || !!sourceOwner && sourceOccurrences?.current(candidate) === sourceOwner;
  const events: HpsgEventSelection[] = [], clocks: HpsgClockDaughter[] = [];
  const arguments_: AdviceArgument[] = [], seenArguments = new Set<AdviceArgument>();
  const addArgument = (argument: AdviceArgument) => {
    // A timing projection can contain arguments absent from its Action. Keeping
    // that Event/Clock does not license promoting its local projection arguments.
    if (sourceOwner && sourceOwner.args.indexOf(argument) >= 0 &&
        !seenArguments.has(argument)) {
      seenArguments.add(argument); arguments_.push(argument);
    }
  };
  for (const event of donor.cont.eventSelections ?? []) {
    if (event.representation !== "schedule" || !event.timing || !hasScheduleKeys(event.timing.schedule, keys) ||
        !ownsSourceTime(event.owner)) continue;
    events.push(event);
    for (const argument of event.timing.arguments) addArgument(argument);
  }
  const sharesClock = keys.indexOf("timeOfDay") >= 0 || keys.indexOf("clockWindow") >= 0;
  if (sharesClock) for (const clock of donor.valence.temporal?.clocks ?? []) {
    if (clock.selectedScope !== "administration" ||
        !ownsSourceTime(clock.owner)) continue;
    clocks.push(clock);
    for (const argument of clock.arguments ?? []) addArgument(argument);
  }
  // The selected instruction Event is another realization of the same open
  // Time slot. Discharge only its own argument and row, and only after an
  // actual antecedent Event or Clock has been selected for this recipient.
  const referenceEvent = (events.length || clocks.length) && !referenceRanges.length
    ? previousTimeEvent(target) : undefined;
  let frame = owner;
  if (owner && (arguments_.length || referenceEvent || referenceRanges.length && (events.length || clocks.length))) {
    const args: AdviceArgument[] = [];
    let referenceRelation = false, changed = false;
    for (const argument of owner.args) {
      let resolvedReference = argument === referenceEvent?.arguments?.[0];
      // This generic Object was selected wholly inside the actual lexical
      // PreviousTime daughter. Coded/quantified/custom clinical arguments stay.
      if (argument.role === AdviceArgumentRole.Object && argument.span && !argument.quantity &&
          !argument.conceptId && !argument.coding && !argument.codings?.length && !argument.components?.length)
        for (const range of referenceRanges)
          if (range.start <= argument.span.start && argument.span.end <= range.end) {
            resolvedReference = true; break;
          }
      if (resolvedReference) {
        changed = true;
        if (argument.relation && argument.relation === owner.relation) referenceRelation = true;
      } else args.push(argument);
    }
    for (const argument of arguments_) if (args.indexOf(argument) < 0) {
      args.push(argument); changed = true;
    }
    let retainsRelation = false;
    if (referenceRelation) for (const argument of args)
      if (argument.relation === owner.relation) { retainsRelation = true; break; }
    if (changed) frame = preserveSelectedActionOrigin(owner, { ...owner, args,
      ...(referenceRelation && !retainsRelation ? { relation: undefined } : {}) });
  }
  const administration = frame ? { head: selectedActionOrigin(frame).span } : undefined;
  let selectedEvents = referenceEvent
    ? target.cont.eventSelections!.filter(event => event !== referenceEvent) : undefined;
  for (const event of events) {
    if (!selectedEvents) selectedEvents = (target.cont.eventSelections ?? []).slice();
    const projection = inheritedTimeSchedule(event.timing!.schedule, keys);
    // The shared HEAD and its actual Event use the very same option array. This
    // is the existing native partition contract, not a reconstructed choice.
    if (event.timing!.schedule.eventAlternatives === donor.head.schedule?.eventAlternatives)
      projection.eventAlternatives = target.head.schedule?.eventAlternatives;
    selectedEvents.push({ ...event, owner: frame, administration, inheritedAdministration: true,
      timing: { ...event.timing!, schedule: { ...projection,
        sourceRanges: event.timing!.schedule.sourceRanges } } });
  }
  let selectedClocks: HpsgClockDaughter[] | undefined;
  if (clocks.length) {
    selectedClocks = (target.valence.temporal?.clocks ?? []).slice();
    for (const clock of clocks) selectedClocks.push({ ...clock, owner: frame, selectedScope: "administration" });
  }
  let anchors: NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"];
  for (const anchor of donor.valence.temporal?.eventAnchors ?? []) {
    if (keys.indexOf("when") < 0 && keys.indexOf("eventAlternatives") < 0 ||
        anchor.selectedScope === "procedure" ||
        !ownsSourceTime(anchor.owner)) continue;
    if (!anchors) anchors = (target.valence.temporal?.eventAnchors ?? []).slice();
    anchors.push({ ...anchor, administration,
      ...(anchor.owner ? { owner: frame, selectedScope: "administration" as const } : {}) });
  }
  let result: HpsgSynsem = { ...target,
    valence: { ...target.valence, ...(selectedClocks || anchors ? {
      temporal: { ...target.valence.temporal,
        ...(selectedClocks ? { clocks: selectedClocks } : {}), ...(anchors ? { eventAnchors: anchors } : {}) }
    } : {}) },
    cont: selectedEvents ? { ...target.cont, eventSelections: selectedEvents } : target.cont };
  // PreviousTime contributes a lexical instruction while its Time is open.
  // Discharge only that same source occurrence when the selected antecedent
  // supplies its Time. Independent advice and other proofs remain local.
  const rows = target.valence.instructions;
  if ((referenceRanges.length || referenceEvent) && rows?.length) {
    let kept: typeof rows | undefined;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], proof = row.evidence?.length === 1 ? row.evidence[0] : undefined;
      const span = proof?.spans?.length === 1 ? proof.spans[0] : undefined;
      let resolved = row === referenceEvent?.instruction;
      if (span && proof?.scheduleFields?.length === 1 && proof.scheduleFields[0] === "timingReference" &&
          !row.frames?.length && !row.unresolvedMaximum && !row.textualMaximum && row.attachment !== "independent") {
        for (const range of referenceRanges) if (span.start === range.start && span.end === range.end) {
          resolved = true; break;
        }
      }
      if (resolved) {
        if (!kept) kept = rows.slice(0, i);
      } else if (kept) kept.push(row);
    }
    if (kept?.length) result.valence.instructions = kept;
    else if (kept) delete result.valence.instructions;
  }
  if (frame && owner && frame !== owner) {
    const actions = target.valence.instructionActions!.slice();
    actions[actions.indexOf(owner)] = frame;
    result = publishSelectedAdministrationAction(result, result.head.method, frame, actions);
  }
  return result;
}

function shareSchedule(
  target: HpsgUtteranceMember, donor: HpsgUtteranceMember, keys: readonly SharedScheduleKey[], context: HpsgClauseContext,
  proof?: { rule: string; tokenIndices: number[] }
): HpsgUtteranceMember {
  const schedule = donor.synsem.head.schedule;
  if (!schedule || !hasScheduleKeys(schedule, keys) || hasScheduleKeys(target.synsem.head.schedule, keys) ||
      keys === CADENCE && target.synsem.valence.temporal?.singleDayOnset &&
        target.synsem.head.schedule?.timingReference !== "previous") return target;
  if (keys === COURSE && successorOwnsCourse(target.synsem, donor.synsem, donor.synsem)) return target;
  const original = memberSigns.get(target)!, source = memberSigns.get(donor)!;
  let sharesTime = false;
  for (const key of keys) if ((CONTINUATION_TIME as readonly SharedScheduleKey[]).indexOf(key) >= 0) {
    sharesTime = true; break;
  }
  const contribution = sharesTime ? inheritedTimeSchedule(schedule, keys) : schedule;
  const shared: HpsgScheduleFeature = Object.assign({}, target.synsem.head.schedule);
  for (const key of keys) if (contribution[key] !== undefined)
    (shared as Record<string, unknown>)[key] = contribution[key];
  const evidence: HpsgSign["evidence"] = [], referenceRanges: TextRange[] = [];
  for (const item of source.evidence) {
    let matches = false;
    for (const field of item.scheduleFields ?? []) if ((keys as readonly string[]).indexOf(field) >= 0) {
      matches = true; break;
    }
    if (matches) evidence.push(item);
  }
  shared.sourceRanges = (shared.sourceRanges ?? []).concat(evidenceRanges(evidence, context));
  if (sharesTime && shared.timingReference === "previous") {
    for (const item of original.evidence)
      if ((item.scheduleFields?.indexOf("timingReference") ?? -1) >= 0)
        referenceRanges.push(...evidenceRanges([item], context));
    delete shared.timingReference;
  }
  const nextEvidence = original.evidence.concat(evidence);
  if (proof) nextEvidence.push(proof);
  const selected = Object.assign({}, original, { evidence: nextEvidence });
  let nextSynsem: HpsgSynsem = { ...target.synsem, head: { ...target.synsem.head, schedule: shared } };
  if (referenceRanges.length) nextSynsem = bindTimeReferenceAmount(nextSynsem, referenceRanges, context);
  if (sharesTime) nextSynsem = inheritSelectedTime(nextSynsem, donor.synsem, keys, referenceRanges);
  const result = changedMember(target, nextSynsem, selected);
  if (!target.daughters) return result;
  const daughters: HpsgUtteranceMember[] = [];
  for (const daughter of target.daughters) daughters.push(shareSchedule(daughter, donor, keys, context, proof));
  const scoped = Object.assign({}, result, { daughters });
  memberSigns.set(scoped, memberSigns.get(result)!);
  return scoped;
}
/** A bare weekday filter can restrict the days of a continued daily
 * position. When the cadence daughter itself selected that position, keep
 * its Event with the count. A separate timing adjunct is not inherited. */
function countedEventContinuation(donor: HpsgUtteranceMember, target: HpsgUtteranceMember): boolean {
  const a = donor.synsem, b = target.synsem;
  const source = a.head.schedule, next = b.head.schedule;
  const days = next?.dayOfWeek, time = b.valence.temporal;
  if (!days?.length || next?.weekdayOrdinal !== undefined || next?.dayOfMonth?.length ||
      next?.boundsStart || next?.calendarEvents?.length || next?.timingReference ||
      time?.independentPhaseOrigin || time?.independentCadence || time?.singleDayOnset ||
      !time?.constraints?.some(item => item.value.dayOfWeek === days) ||
      hasScheduleKeys(next, CONTINUATION_TIME)) return false;
  const anchor = a.valence.temporal?.eventAnchors;
  if (source?.periodUnit !== FhirPeriodUnit.Day || source.period !== 1 || source.frequency !== 1 ||
      source.periodMax !== undefined || source.frequencyMax !== undefined || source.when?.length !== 1 ||
      source.timeOfDay?.length || source.eventAlternatives?.length || source.eventWindow || source.clockWindow ||
      source.activityTiming?.length || source.offset !== undefined || source.when[0] === EventTiming.Immediate ||
      anchor?.length !== 1 || anchor[0].selectedScope !== "administration" || anchor[0].event !== source.when[0]) return false;
  // Both amounts are authored without another Action. Local Route stays
  // with its own Amount and two explicit routes must agree.
  const left = a.head.dose, right = b.head.dose;
  if (donor.choice || target.choice || a.head.method || b.head.method || a.valence.site || b.valence.site ||
      a.valence.prn?.enabled || b.valence.prn?.enabled || !left?.unit || left.unit !== right?.unit ||
      left.defaulted || right.defaulted || left.actionBinding || right.actionBinding ||
      left.attachmentClass === "procedure" || right.attachmentClass === "procedure" ||
      a.head.route && b.head.route && a.head.route.code !== b.head.route.code) return false;
  return memberSigns.get(donor)!.evidence.some(proof =>
    proof.scheduleFields?.some(key => key === "frequency") && proof.scheduleFields.some(key => key === "when"));
}

/** A measured successor can prescribe fewer daily positions than its
 * predecessor's minimum recurrence. Only its own named Events establish
 * this bound. Generic meals, windows and caller-authored counts stay open. */
function exceedsSelectedEventPositions(donor: HpsgUtteranceMember, target: HpsgUtteranceMember): boolean {
  const prior = donor.synsem.head.schedule, next = target.synsem.head.schedule;
  if (!next?.when?.length || next.attachmentClass !== "administration" || !prior?.period || !prior.periodUnit || !target.synsem.head.dose ||
      hasGenericMealAnchor(next.when) || next.when.indexOf(EventTiming.Immediate) >= 0) return false;
  const positions = selectedDailyTimeCount(next);
  if (!positions || positions !== next.when.length) return false;
  const days = elapsedDurationInUnit(prior.periodMax ?? prior.period, prior.periodUnit, FhirPeriodUnit.Day);
  if (!days || (prior.frequency ?? 1) <= positions * days) return false;
  return next.when.every(value => target.synsem.valence.temporal?.eventAnchors?.some(anchor =>
    anchor.event === value && anchor.selectedScope !== "procedure" &&
    target.sourceRange.start <= anchor.sourceRange.start && anchor.sourceRange.end <= target.sourceRange.end));
}

/** A sequence's Cadence closes after its local daughters. The actual link
 * retains the antecedent while later authored recurrence or single-day onset
 * can still select the successor's own temporal valence. */
function closeSequenceCadence(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  let members = value.members;
  let changed: HpsgUtteranceMember[] | undefined;
  for (const link of value.links) {
    if (link.kind !== "sequence") {
      // An independent administration can select its own onset before
      // its overt head. Close that point after local adjuncts compose.
      // No timing or quantity crosses the independent boundary.
      if (link.kind === "independent" && link.phaseBoundary) {
        const item = members[link.to], { head, valence } = item.synsem;
        const interval = valence.relativeInterval, method = head.method;
        if (interval && head.dose && method?.headClass === "administration" && method.sourceRange &&
            interval.sourceRange.start === item.sourceRange.start && interval.sourceRange.end <= method.sourceRange.start &&
            head.schedule?.administrationOffsetMinutes !== undefined && !hasAnchors(head.schedule) &&
            !valence.temporal?.independentPhaseOrigin && unboundedPoint(item)) {
          if (!changed) { changed = members.slice(); members = changed; }
          changed[link.to] = selectOrderedPoints(item, 1, link, context);
        }
      }
      continue;
    }
    const donor = members[link.from], phase = members[link.to].phase;
    for (let index = link.to; index < members.length; index++) {
      const target = members[index];
      if (target.phase !== phase) continue;
      // A reference to the preceding phase cannot select the nearest
      // conjunct's cadence when its peers prescribe different recurrences.
      if (target.synsem.head.schedule?.timingReference === "previous") {
        let common = true;
        for (const prior of members) {
          if (prior.phase !== donor.phase) continue;
          // Equal local counts on two shares of the same administration
          // do not describe its whole cadence. Resolve the Time reference
          // with all of its selected positions below.
          if (prior !== donor && donor.allowance?.sameAdministration &&
              prior.allowance?.groupId === donor.allowance.groupId &&
              prior.synsem.head.dose === donor.synsem.head.dose &&
              !!prior.synsem.head.schedule?.timeOfDay?.length !== !!donor.synsem.head.schedule?.timeOfDay?.length) {
            common = false; break;
          }
          if (prior.choice) { common = false; break; }
          for (const field of CADENCE) {
            if (!equalStructuredValues(donor.synsem.head.schedule?.[field], prior.synsem.head.schedule?.[field])) {
              common = false; break;
            }
          }
          if (!common) break;
        }
        if (!common) continue;
      }
      // A selected delayed point fills its own occurrence valence before
      // the sequence can supply an omitted recurring cadence. A leading
      // interval remains selected after its open action valence is discharged.
      // An independent treatment day supplies the phase origin. An
      // interval inside that phase can measure the run or delay the daily
      // dose without displacing its cadence, even under an explicit count.
      const schedule = target.synsem.head.schedule;
      const indexedPhase = target.synsem.valence.temporal?.independentPhaseOrigin &&
        schedule?.phaseStartReference === "treatment-day-start" && schedule.treatmentStartOffsetDays !== undefined;
      const delayedPoint = !indexedPhase && (target.synsem.valence.relativeInterval ||
        schedule?.relativeAdministrationInterval) &&
        (target.synsem.head.schedule?.count === 1 && target.synsem.head.schedule.countMax === undefined ||
          unboundedPoint(target));
      // A source-owned Clock supplies this successor's daily points. The
      // preceding phase's cadence cannot add an unrelated frequency to them.
      const targetSign = memberSigns.get(target)!;
      let localClock = false;
      for (const clock of target.synsem.valence.temporal?.clocks ?? []) {
        if (clock.selectedScope !== "administration" ||
            !target.synsem.head.schedule?.timeOfDay?.some(value => clock.values.indexOf(value) >= 0)) continue;
        let first = false, last = false;
        for (const token of targetSign.tokens) {
          if (token.sourceStart === clock.sourceRange.start) first = true;
          if (token.sourceEnd === clock.sourceRange.end) last = true;
        }
        if (first && last) { localClock = true; break; }
      }
      // A bare successor has no temporal valence to continue. Its own selected
      // Schedule can license cadence inheritance after local adjuncts close.
      // A treatment index changes the start of an otherwise unqualified
      // continuation. Keep the selected monthly positions with their period.
      // The predecessor's resolved boundsStart belongs to its own course.
      const prior = donor.synsem.head.schedule;
      const monthly = indexedPhase && prior && (prior.dayOfMonth?.length ||
        prior.weekdayOrdinal !== undefined && prior.dayOfWeek?.length) &&
        !target.choice && !donor.choice && target.synsem.head.dose && donor.synsem.head.dose &&
        !hasScheduleKeys(schedule, CONTINUATION_TIME) && !hasAnchors(schedule) &&
        !target.synsem.valence.temporal?.independentCadence && !schedule?.cycleDayConstraint &&
        !schedule?.repeatCycle && !schedule?.calendarEvents?.length &&
        !members.some(peer => peer !== donor && peer.phase === donor.phase);
      // A selected weekday with its own dated opening already supplies
      // the recurrence. The predecessor's daily frequency would impose its
      // clinic clock on that independently scheduled day.
      const localWeekday = schedule?.boundsStart && schedule.dayOfWeek?.length && !schedule.timingReference &&
        target.synsem.valence.temporal?.constraints?.some(constraint =>
          constraint.value.dayOfWeek === schedule.dayOfWeek &&
          target.sourceRange.start <= constraint.sourceRange.start && constraint.sourceRange.end <= target.sourceRange.end);
      const countedEvent = link.phaseBoundary && countedEventContinuation(donor, target) &&
        !members.some(peer => peer !== donor && peer.phase === donor.phase);
      // When this phase already retains the donor administration, that
      // donor's cadence stays there. The added dose owns its selected Event.
      const retained = link.to > link.from + 1 ? members[link.to - 1] : undefined;
      const eventOnly = link.phaseBoundary && !link.implicit && !link.condition && prior?.duration &&
        target.synsem.head.dose && target.synsem.head.dose === donor.synsem.head.dose &&
        target.synsem.cont.eventSelections?.some(event => event.representation === "schedule" && event.timing &&
          event.source.start === target.sourceRange.start && event.source.end === target.sourceRange.end);
      const localEvent = eventOnly || retained?.authored === false && retained.phase === phase &&
        retained.sourceRange === donor.sourceRange && target.synsem.cont.eventSelections?.some(event =>
          event.representation === "schedule" && event.timing?.anchors?.some(anchor =>
            schedule?.when && schedule.when.indexOf(anchor.event) >= 0 && anchor.sourceRange.start >= target.sourceRange.start &&
            anchor.sourceRange.end <= target.sourceRange.end));
      let selected = delayedPoint || localClock || localEvent || localWeekday || !schedule || target.synsem.valence.prn?.enabled ||
        index === link.to && localPreparationBeforeDose(donor.synsem, target.synsem, link) ||
        exceedsSelectedEventPositions(donor, target) ? target : shareSchedule(target, donor, monthly ? MONTHLY_CADENCE : countedEvent ? [...CADENCE, "when"] : CADENCE, context);
      if (unboundedPoint(selected) && (selected.synsem.valence.relativeInterval ||
          selected.synsem.head.schedule?.relativeAdministrationInterval))
        selected = selectOrderedPoints(selected, 1, link, context);
      if (selected === target) continue;
      if (!changed) { changed = members.slice(); members = changed; }
      changed[index] = selected;
    }
  }
  return changed ? Object.assign({}, value, { members }) : value;
}
/** A completed alternative shares its bound antecedent's agreed Cadence.
 * Close this scope after all authored branch adjuncts have composed, so a
 * later local cadence remains authoritative in either coordination bracketing. */
function closeAlternativeCadence(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  let members = value.members;
  let changed: HpsgUtteranceMember[] | undefined;
  for (const scope of value.adjuncts ?? []) {
    if (!scope.alternativeGroup) continue;
    const condition = scope.synsem.valence.instructionCondition;
    if (!condition?.alternative || !condition.antecedent) continue;
    const link = value.links.find(link => link.kind === "alternative" && link.condition === condition);
    const donor = link && members[link.from], schedule = donor?.synsem.head.schedule;
    if (!donor || !ownsAntecedent(donor, condition) || !schedule || schedule.attachmentClass === "procedure" ||
        !hasScheduleKeys(schedule, CADENCE)) continue;
    const antecedents = members.slice(0, scope.from).filter(member => ownsAntecedent(member, condition));
    if (antecedents.some(member => CADENCE.some(key =>
        !equalStructuredValues(schedule[key], member.synsem.head.schedule?.[key])))) continue;
    const marker = utteranceAdjunctSigns.get(scope)!;
    const proof = { rule: "hpsg.cx.utterance.alternative-shared-cadence",
      tokenIndices: marker.tokens.map(token => token.index) };
    for (let index = scope.from; index <= scope.to; index++) {
      const selected = shareSchedule(members[index], donor, CADENCE, context, proof);
      if (selected === members[index]) continue;
      if (!changed) { changed = members.slice(); members = changed; }
      changed[index] = selected;
    }
  }
  return changed ? Object.assign({}, value, { members: changed }) : value;
}
/** The indication is local only when it is authored between distinct
 * measured recipients. An inherited Dose or a suffix on the whole choice
 * cannot establish that boundary. */
function indicationBetweenAmounts(prior: HpsgUtteranceMember, next: HpsgUtteranceMember): boolean {
  const prn = prior.synsem.valence.prn;
  if (!prn?.enabled || !prn.sourceRange) return false;
  const first = doseSource(memberSigns.get(prior)!), last = doseSource(memberSigns.get(next)!);
  return !!first && !!last && first.end <= prn.sourceRange.start && prn.sourceRange.end <= last.start;
}

/** A second authored measure after an Immediate point establishes
 * a new recipient for its own recurrence and indication. An inherited
 * Dose or a preparation alone does not establish this boundary. */
function measuredSuccessorOfImmediate(left: HpsgSynsem, right: HpsgSynsem): TextRange | undefined {
  const dose = right.head.dose;
  if (!dose || dose.defaulted || dose.attachmentClass === "procedure" ||
      dose.actionBinding?.preparation && !dose.actionBinding.administration && !measuredRepeatBinding(right) ||
      !immediateMeasuredAntecedent(left)) return;
  const range = dose.actionBinding?.argument.span ?? right.valence.temporal?.doseRanges?.[0];
  const event = left.valence.temporal?.eventAnchors?.[0];
  if (range && event && event.sourceRange.end <= range.start) return range;
}

/** A course after a new measured administration cannot turn its
 * preceding Immediate point into a course. Check the same selected
 * duration both inside the right clause and as a trailing adjunct. */
function successorOwnsCourse(initial: HpsgSynsem, successor: HpsgSynsem, time: HpsgSynsem): boolean {
  const durations = time.valence.temporal?.durations;
  if (!durations?.length || time.head.schedule?.attachmentClass === "procedure") return false;
  const amount = measuredSuccessorOfImmediate(initial, successor);
  return !!amount && durations.some(duration => amount.end <= duration.sourceRange.start);
}

/** A repeated lexical Method has a new source identity; an inherited head
 * retains the actual selected Method feature of its antecedent. */
function sharedCadenceHead(left: HpsgUtteranceMember, right: HpsgUtteranceMember): boolean {
  if (measuredSuccessorOfImmediate(left.synsem, right.synsem)) return false;
  return equalStructuredValues(left.synsem.head.method, right.synsem.head.method);
}
/** Unresolved source inside this cadence clause leaves its shared domain open.
 * A selected independent administration boundary closes the earlier domain. */
function cadenceDomainClosed(member: HpsgUtteranceMember): boolean {
  const synsem = member.synsem;
  return !synsem.valence.instructions?.some(instruction => {
    if (instruction.coding?.code || instruction.frames?.length || instruction.unresolvedMaximum || instruction.textualMaximum) return false;
    const cadence = synsem.valence.temporal?.recurrenceRanges, evidence = instruction.evidence;
    if (!cadence?.length || !evidence?.some(item => item.spans?.length)) return true;
    return !synsem.cont.instructionRelations?.some(relation =>
      relation.kind === AdviceRelation.Then && relation.implicit && relation.from.administration &&
      relation.from.sourceRange.end <= relation.sourceRange.start &&
      relation.sourceRange.end <= relation.to.sourceRange.start &&
      cadence.every(range => range.end <= relation.sourceRange.start) &&
      evidence.every(item => !item.spans?.some(span => span.start < relation.sourceRange.end)));
  });
}
function cadenceProof(links: readonly HpsgUtteranceLink[], context: HpsgClauseContext) {
  return { rule: "hpsg.cx.coordination.trailing-shared-cadence",
    tokenIndices: context.tokens.filter(token => links.some(link =>
      link.sourceRange.start <= token.sourceStart && token.sourceEnd <= link.sourceRange.end)).map(token => token.index) };
}
/** A local allowance selects only the other meanings of the shared modifier.
 * Keep its complete typed valence; limit-only evidence remains with its donor. */
function adjunctOutsideLocalAllowance(adjunct: HpsgSign, context: HpsgClauseContext): HpsgSign {
  const source = adjunct.synsem, schedule = source.head.schedule!;
  const isLimit = (key: string) => LIMITS.some(field => field === key);
  const evidence: HpsgSign["evidence"] = [], limitEvidence: HpsgSign["evidence"] = [];
  for (const proof of adjunct.evidence) {
    if (!proof.scheduleFields?.some(isLimit)) { evidence.push(proof); continue; }
    const scheduleFields = proof.scheduleFields.filter(field => !isLimit(field));
    if (scheduleFields.length) evidence.push({ ...proof, scheduleFields });
    else limitEvidence.push(proof);
  }
  const excluded = evidenceRanges(limitEvidence, context);
  const retained = evidenceRanges(evidence.filter(proof => proof.scheduleFields?.length), context);
  const selected: HpsgScheduleFeature = { ...schedule };
  for (const key of LIMITS) delete selected[key];
  const temporal = source.valence.temporal;
  const constraints: NonNullable<typeof temporal>["constraints"] = [];
  for (const constraint of temporal?.constraints ?? []) {
    if (!LIMITS.some(key => constraint.value[key] !== undefined)) {
      constraints.push(constraint); retained.push(constraint.sourceRange); continue;
    }
    const value = constraint.value === schedule ? selected : { ...constraint.value };
    for (const key of LIMITS) delete value[key];
    if (Object.keys(value).some(key => key !== "sourceRanges" && key !== "attachmentClass" &&
        (value as Record<string, unknown>)[key] !== undefined)) {
      constraints.push({ ...constraint, value }); retained.push(constraint.sourceRange);
    } else excluded.push(constraint.sourceRange);
  }
  if (selected.sourceRanges) selected.sourceRanges = selected.sourceRanges.filter(range =>
    !excluded.some(part => part.start === range.start && part.end === range.end) ||
    retained.some(part => part.start === range.start && part.end === range.end));
  const selectedTemporal = temporal && { ...temporal };
  if (selectedTemporal?.constraints) {
    if (constraints.length) selectedTemporal.constraints = constraints;
    else delete selectedTemporal.constraints;
  }
  const synsem: HpsgSynsem = { ...source, head: { ...source.head, schedule: selected },
    valence: selectedTemporal ? { ...source.valence, temporal: selectedTemporal } : source.valence };
  return { ...adjunct, synsem, evidence,
    fs: { ...adjunct.fs, features: { ...adjunct.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}
/** A local Maximum saturates the same slot whether the shared modifier
 * reaches its recipient by direct distribution or deferred closure. */
function sharedScheduleContribution(
  recipient: HpsgSign, adjunct: HpsgSign, context: HpsgClauseContext
): HpsgSign {
  const schedule = adjunct.synsem.head.schedule;
  return schedule && LIMITS.some(key => schedule[key] !== undefined) && ownsLocalAllowance(recipient)
    ? adjunctOutsideLocalAllowance(adjunct, context) : adjunct;
}
/** The intact selected modifier closes its original clause and retained daughters. */
function composeBoundarySchedule(
  member: HpsgUtteranceMember, adjunct: HpsgSign, proof: HpsgSign["evidence"][number], context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  // A deferred whole modifier still has to fit the target's local anchor slot.
  if (hasAnchors(adjunct.synsem.head.schedule) && hasAnchors(member.synsem.head.schedule)) return undefined;
  const original = memberSigns.get(member)!;
  const selected = composeAdjunct(original, sharedScheduleContribution(original, adjunct, context), context);
  if (!selected || !closed(selected)) return undefined;
  const evidence = hasScheduleKeys(member.synsem.head.schedule, CADENCE)
    ? selected.evidence : [...selected.evidence, proof];
  const result = changedMember(member, selected.synsem, { ...original, evidence });
  if (!member.daughters) return result;
  const daughters: HpsgUtteranceMember[] = [];
  for (const daughter of member.daughters) {
    const selected = composeBoundarySchedule(daughter, adjunct, proof, context);
    if (!selected) return undefined;
    daughters.push(selected);
  }
  const scoped = { ...result, daughters };
  memberSigns.set(scoped, memberSigns.get(result)!);
  return scoped;
}
/** Only a completed source or an actual following clause boundary closes this
 * coordination valence. An incomplete tail keeps its donor's local schedule. */
function closeCoordinationCadence(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance | undefined {
  if (value.pending || !value.links.some(link => link.cadenceDonor !== undefined &&
      cadenceDomainClosed(value.members[link.cadenceDonor])) &&
      !value.adjuncts?.some(scope => scope.boundaryPending && cadenceDomainClosed(value.members[scope.to]))) return value;
  const members = value.members.slice();
  for (const scope of value.adjuncts ?? []) {
    if (!scope.boundaryPending || !cadenceDomainClosed(members[scope.to])) continue;
    const source = utteranceAdjunctSigns.get(scope)!;
    const adjunct = source.synsem === scope.synsem ? source : Object.assign({}, source, {
      synsem: scope.synsem,
      fs: Object.assign({}, source.fs, {
        features: Object.assign({}, source.fs.features, { SYNSEM: synsemFeatureStructure(scope.synsem) })
      })
    });
    const donor = members[scope.to];
    for (let index = scope.to - 1; index >= scope.from; index--) {
      if (hasScheduleKeys(members[index].synsem.head.schedule, CADENCE)) continue;
      const licenses = value.links.filter(link => link.from === index && link.cadenceDonor !== undefined &&
        scope.from <= link.cadenceDonor && link.cadenceDonor <= scope.to);
      if (!licenses.length || members[index].phase !== donor.phase || !sharedCadenceHead(members[index], donor)) continue;
      const proof = cadenceProof(licenses, context);
      const selected = composeBoundarySchedule(members[index], adjunct, proof, context);
      if (!selected) return undefined;
      members[index] = selected;
    }
  }
  // These actual dependencies point rightward. Closing from later to earlier
  // lets the selected shared head supply its preceding connected clause.
  const pending = value.links.filter(link => link.cadenceDonor !== undefined &&
    cadenceDomainClosed(members[link.cadenceDonor]))
    .sort((a, b) => b.from - a.from || b.to - a.to);
  for (const link of pending) {
    const target = members[link.from], donor = members[link.cadenceDonor!];
    if (target.phase !== donor.phase || !sharedCadenceHead(target, donor)) continue;
    const proof = cadenceProof([link], context);
    // A late compound Time adjunct retains the same shared Course as a
    // completed right conjunct; each member's authored Time and Course stay local.
    const course = shareSchedule(target, donor, COURSE, context,
      Object.assign({}, proof, { rule: "hpsg.cx.coordination.trailing-shared-course-duration" }));
    members[link.from] = shareSchedule(course, donor, CADENCE, context, proof);
  }
  const links = value.links.map(link => link.cadenceDonor === undefined ||
    !cadenceDomainClosed(members[link.cadenceDonor]) ? link : movedLink(link, link.from, link.to, null));
  const result: HpsgUtterance = Object.assign({}, value, { members, links });
  if (value.adjuncts?.some(scope => scope.boundaryPending)) {
    const adjuncts = value.adjuncts.filter(scope =>
      !scope.boundaryPending || !cadenceDomainClosed(members[scope.to]));
    if (adjuncts.length) result.adjuncts = adjuncts;
    else delete result.adjuncts;
  }
  return result;
}
/** A selected finite list of Event/Clock positions supplies its ordinary daily
 * cardinality. Alternatives are choices, not extra daily doses; every option
 * must have the same cardinality. Bounds/windows and Activity events do not
 * manufacture a scalar frequency through this compatibility test. */
function selectedDailyTimeCount(schedule: HpsgScheduleFeature): number | undefined {
  if (hasScheduleKeys(schedule, CADENCE) || schedule.activityTiming?.length ||
      schedule.clockWindow || schedule.eventWindow) return undefined;
  const base = (schedule.when?.length ?? 0) + (schedule.timeOfDay?.length ?? 0);
  if (!schedule.eventAlternatives?.length) return base || undefined;
  let count: number | undefined;
  for (const option of schedule.eventAlternatives) {
    const selected = selectedDailyTimeCount(option as HpsgScheduleFeature);
    if (selected === undefined || count !== undefined && count !== base + selected) return undefined;
    count = base + selected;
  }
  return count;
}

/** A selective modifier can partition one administration into independent
 * Clocks and Event options. Only the actual shared Event, Dose and Clock
 * daughters can then supply a common Time for an explicit reference. */
function partitionedTimeAntecedent(
  members: readonly HpsgUtteranceMember[], indices: readonly number[]
): HpsgUtteranceMember | undefined {
  const independent = members[indices[0]], source = independent.synsem;
  const clock = source.head.schedule, clocks = source.valence.temporal?.clocks;
  // A restriction may have partitioned one daily Time domain. Only
  // projections of the very same Dose and temporal daughters can supply
  // the rejoined Time. Neither the guard nor a local limit is inherited.
  if (indices.length > 1 && independent.allowance?.sameAdministration &&
      source.head.dose && clocks?.length && clock && !independent.choice &&
      indices.some(index => members[index].synsem.head.schedule?.when?.length) &&
      !indices.some(index => members[index].choice)) {
    const when: EventTiming[] = [], timeOfDay: string[] = [];
    for (const index of indices) {
      const peer = members[index], schedule = peer.synsem.head.schedule;
      if (!peer.allowance?.sameAdministration ||
          peer.allowance.groupId !== independent.allowance.groupId || peer.synsem.head.dose !== source.head.dose ||
          peer.synsem.valence.temporal?.clocks !== clocks || !schedule || !countedDailyPositions(schedule) ||
          schedule.eventAlternatives || schedule.activityTiming || schedule.clockWindow || schedule.eventWindow ||
          schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined)
        return undefined;
      for (const event of schedule.when ?? []) {
        if (when.indexOf(event) >= 0) return undefined;
        when.push(event);
      }
      for (const time of schedule.timeOfDay ?? []) {
        if (timeOfDay.indexOf(time) >= 0) return undefined;
        timeOfDay.push(time);
      }
    }
    if (when.length && timeOfDay.length) {
      const schedule = { ...clock, when, timeOfDay, frequency: when.length + timeOfDay.length, timingCode: undefined };
      return changedMember(independent, { ...source, head: { ...source.head, schedule } });
    }
  }
  if (independent.choice || !clock?.timeOfDay?.length || !clocks?.length || clock.eventAlternatives) return undefined;
  const event = source.cont.eventSelections?.find(item =>
    item.representation === "schedule" && item.timing?.schedule.eventAlternatives?.length);
  const options = event?.timing?.schedule.eventAlternatives;
  if (!event || !options || !source.head.dose) return undefined;
  // The independent share and one complete option together constitute
  // the daily cadence. Every peer below must contribute exactly its own
  // selected positions; positions from a separate dose cannot join.
  const count = options[0]?.when?.length;
  if (!count || clock.frequency !== clock.timeOfDay.length || clock.timingCode !== undefined) return undefined;
  const schedule = { ...clock, frequency: clock.frequency + count, eventAlternatives: options };
  const whole = { ...source, head: { ...source.head, schedule } };
  if (!splitEventCadence(whole, event)) return undefined;
  // Verify that every selected branch still accounts for all its original
  // positions. A replacement or a separately authored choice cannot donate.
  let position = 1;
  for (let branch = 0; branch < options.length; branch++) {
    const option = options[branch];
    let cursor = 0;
    while (cursor < option.when!.length) {
      if (position >= indices.length) return undefined;
      const peer = members[indices[position++]], selected = peer.synsem.head.schedule;
      if (!peer.choice || peer.choice.branchId !== eventChoiceBranch(branch) || peer.choice.nested ||
          peer.choice.groupId !== eventChoiceGroup(event) ||
          peer.synsem.head.dose !== source.head.dose || peer.synsem.valence.temporal?.clocks !== clocks ||
          // A branch may have discharged the shared phrase into its own
          // daughters. Require the actual source, governor and selected
          // daughters of this occurrence, never just the same event code.
          !peer.synsem.cont.eventSelections?.some(part => part === event ||
            part.source === event.source && part.owner === event.owner && part.representation === "schedule" &&
            part.daughters.length && part.daughters.every(daughter => event.daughters.indexOf(daughter) >= 0) &&
            part.timing?.anchors?.length && part.timing.anchors.every(anchor =>
              (event.timing?.anchors?.indexOf(anchor) ?? -1) >= 0)) ||
          !selected?.when?.length || selected.timeOfDay?.length ||
          selected.offset !== option.offset || selected.offsetMin !== option.offsetMin ||
          selected.offsetMax !== option.offsetMax || selected.frequency !== selected.when.length ||
          CADENCE.some(key => key !== "frequency" && selected[key] !== clock[key])) return undefined;
      for (const anchor of selected.when) if (option.when![cursor++] !== anchor) return undefined;
    }
  }
  return position === indices.length ? changedMember(independent, whole) : undefined;
}

/** A registered Time anaphor can itself be the selected nominal of an
 * administration Event. Consult that exact occurrence just as for a
 * directly selected schedule reference. Independent wording stays local. */
function previousTimeEvent(target: HpsgSynsem): HpsgEventSelection | undefined {
  for (const event of target.cont.eventSelections ?? []) {
    if (event.representation !== "instruction" || !event.owner || event.arguments?.length !== 1 ||
        event.instruction?.attachment !== "administration") continue;
    const argument = event.arguments[0];
    if (argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.On &&
        argument.conceptId && TIMING_ANAPHORA_PHRASES.some(parts => parts.length === 1 && parts[0] === argument.conceptId) &&
        event.owner.args.indexOf(argument) >= 0 && event.owner === inheritedTimeOwner(target)) return event;
  }
  return undefined;
}

function selectsPreviousTime(target: HpsgSynsem): boolean {
  const reference = target.head.schedule?.timingReference;
  return reference ? reference === "previous" : !!previousTimeEvent(target);
}

/** Weekday selectors fill the weekly cadence, not the time on each
 * selected day. A single daily Time can fill one open position per day
 * without importing the prior cadence or inventing a new weekday. */
function weeklyPositionTime(
  source: HpsgSynsem, target: HpsgSynsem, reference: boolean
): boolean {
  const prior = source.head.schedule, next = target.head.schedule;
  if (!prior || next?.periodUnit !== FhirPeriodUnit.Week || next.period !== 1 ||
      next.periodMax !== undefined || next.frequencyMax !== undefined || next.frequencyWithinDay ||
      next.weekdayOrdinal !== undefined || next.dayOfMonth?.length || next.calendarEvents?.length ||
      prior.periodUnit && prior.periodUnit !== FhirPeriodUnit.Day ||
      prior.period !== undefined && prior.period !== 1 || prior.periodMax !== undefined ||
      prior.frequency !== undefined && prior.frequency !== 1 || prior.frequencyMax !== undefined ||
      prior.frequencyWithinDay || prior.clockWindow || prior.eventWindow ||
      prior.eventAlternatives?.length || prior.activityTiming?.length ||
      (prior.timeOfDay?.length ?? 0) + (prior.when?.length ?? 0) !== 1) return false;
  const days = next.dayOfWeek;
  if (!days?.length) return reference && next.frequency === 1;
  if (days.some((day, index) => days.indexOf(day) !== index) ||
      (next.frequency !== undefined ? next.frequency !== days.length : !reference)) return false;
  if (reference) return true;
  // Without an explicit reference, require a continuation of the actual
  // medication head. A new independent Action cannot acquire this Time.
  const method = source.head.method, repeated = target.head.method;
  return !!method && !!repeated && method.headClass === "administration" &&
    method.verb === repeated.verb && !target.valence.prn?.enabled &&
    administrationHeadCompatible(target, source);
}

/** A repeated measured Action can select the unit of the same medication
 * when its explicit Time reference resolves to one preceding administration.
 * Its local Amount, comparison, lexical span and Action remain its own. */
function selectContinuationUnit(target: HpsgUtteranceMember, source: HpsgSynsem): HpsgUtteranceMember {
  const next = target.synsem, dose = next.head.dose, prior = source.head.dose, binding = dose?.actionBinding;
  const method = next.head.method, previous = source.head.method;
  if (!dose || dose.unit || dose.defaulted || dose.clinicalQuantity || dose.unresolvedAmount ||
      dose.value === undefined && !dose.range || dose.divisionCount !== undefined ||
      !binding || binding.preparation || binding.administration || binding.nominal ||
      !prior?.unit || prior.defaulted || prior.unresolvedAmount || prior.clinicalQuantity ||
      prior.actionBinding?.preparation || !method || method.headClass !== "administration" ||
      previous?.headClass !== "administration" || dose.attachmentClass === "procedure" ||
      prior.attachmentClass === "procedure") return target;
  const first = inheritedTimeOwner(source), current = inheritedTimeOwner(next), argument = binding.argument;
  if (!first || !current || current === first ||
      first.modality || current.modality || first.polarity === AdvicePolarity.Negate ||
      current.polarity === AdvicePolarity.Negate || !argument.span || argument.role !== AdviceArgumentRole.Amount ||
      !argument.quantity || argument.quantity.value !== dose.value || argument.quantity.unit ||
      !equalStructuredValues(argument.quantity.range, dose.range)) return target;
  // A different Action may reference the same Time. It cannot thereby
  // inherit a dose unit. Retain the selected scalar and pending unit until
  // the ordinary route or medication-context defaults have been considered.
  const share = previous.verb === method.verb && first.predicate.lemma === current.predicate.lemma &&
    !source.valence.prn && !next.valence.prn && !source.cont.guard && !next.cont.guard &&
    !source.cont.condition && !next.cont.condition && !source.valence.site && !next.valence.site &&
    administrationHeadCompatible(next, source);
  const selected = share ? { ...argument, normalized: prior.unit, quantity: { ...argument.quantity, unit: prior.unit } }
    : argument;
  const frame = share ? selectActionArgument(current, selected) : current;
  if (frame.args.indexOf(selected) < 0) return target;
  const amount = share ? { ...dose, unit: prior.unit, actionBinding: { ...binding, frame, argument: selected } }
    : { ...dose, unresolvedAmount: "missing-unit" as const };
  const actions = next.valence.instructionActions!.slice();
  actions[actions.indexOf(current)] = frame;
  const amounts = next.valence.instructionAmounts?.map(value => value.dose === dose ? { ...value, dose: amount } : value);
  return changedMember(target, publishSelectedAdministrationAction({ ...next,
    head: { ...next.head, dose: amount }, valence: { ...next.valence, instructionAmounts: amounts }
  }, method, frame, actions));
}

/** An elliptical change of Amount and Course leaves the preceding administration's
 * Time in force. Both local daughters must account for the whole successor. */
function changesOnlyMeasuredCourse(donor: HpsgUtteranceMember, target: HpsgUtteranceMember): boolean {
  const previous = donor.synsem, next = target.synsem, time = next.valence.temporal;
  const dose = next.head.dose, prior = previous.head.schedule, schedule = next.head.schedule;
  if (!prior?.duration || !schedule?.duration || !dose?.unit || dose.unit !== previous.head.dose?.unit ||
      !time?.doseRanges?.length || !time.durations?.length || previous.valence.prn || next.valence.prn ||
      previous.head.dose?.actionBinding?.preparation || previous.head.method !== next.head.method ||
      previous.valence.site !== next.valence.site || prior.dayOfWeek || prior.dayOfMonth || prior.calendarEvents ||
      prior.count || prior.repeatCycle || prior.cycleDayConstraint || previous.cont.guard || next.cont.guard ||
      !time.durations.every(d => d.kind === "duration")) return false;
  const tokens = memberSigns.get(target)!.tokens;
  return tokens.every(token => time.doseRanges!.some(r => r.start <= token.sourceStart && token.sourceEnd <= r.end) ||
    time.durations!.some(d => d.sourceRange.start <= token.sourceStart && token.sourceEnd <= d.sourceRange.end));
}

/** Complete successor daughters select their local Time first. An explicit
 * PreviousTime or compatible omitted-Time cadence can then select the preceding
 * phase's actual Event/Clock domain. Course/allowance remains recipient-local. */
function closeContinuationTime(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  const phases = new Map<number, number[]>();
  for (let index = 0; index < value.members.length; index++) {
    const phase = value.members[index].phase, members = phases.get(phase);
    if (members) members.push(index); else phases.set(phase, [index]);
  }
  let members = value.members;
  let changed: HpsgUtteranceMember[] | undefined;
  let partitioned: Set<HpsgUtteranceMember> | undefined;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const donor = members[link.from], source = donor.synsem.head.schedule;
    if (!source || source.attachmentClass === "procedure" || !hasScheduleKeys(source, CONTINUATION_TIME) ||
        (source.when?.indexOf(EventTiming.Immediate) ?? -1) >= 0) continue;
    const singleOccurrence = source.count === 1 && source.countMax === undefined &&
      !hasScheduleKeys(source, CADENCE);
    // Index only phase membership. Time is read from current daughters on every
    // edge, including an intermediate phase just completed by an earlier edge.
    let common = true;
    for (const index of phases.get(donor.phase)!) {
      const prior = members[index];
      if (prior.choice) { common = false; break; }
      for (const key of CONTINUATION_TIME)
        if (!equalStructuredValues(source[key], prior.synsem.head.schedule?.[key])) {
          common = false; break;
        }
      if (!common) break;
    }
    const recipients = phases.get(members[link.to].phase)!;
    const whole = !common && recipients.some(index => members[index].synsem.head.schedule?.timingReference === "previous")
      ? partitionedTimeAntecedent(members, phases.get(donor.phase)!) : undefined;
    if (!common && !whole) continue;
    const dailyCount = selectedDailyTimeCount(source);
    for (const index of recipients) {
      const target = members[index], temporal = target.synsem.valence.temporal, schedule = target.synsem.head.schedule;
      const reference = selectsPreviousTime(target.synsem);
      const sameImplicitDailyCount = dailyCount !== undefined && schedule?.frequency === dailyCount &&
        schedule.frequencyMax === undefined && schedule.period === 1 &&
        schedule.periodMax === undefined && schedule.periodUnit === FhirPeriodUnit.Day;
      // NEXT's selected single-day occurrence limits its own allowance, not the
      // Time domain of an independently recurring successor. An explicit one-off
      // without that onset still cannot donate Time to an implicit continuation.
      const recurringAfterDay = donor.synsem.valence.temporal?.singleDayOnset &&
        temporal?.independentFrequency && sameImplicitDailyCount;
      // A monthly selector inherited from this very donor belongs to its
      // cadence. It does not fill the position of the donor's actual Clock.
      const monthly = temporal?.independentPhaseOrigin && !temporal.independentCadence &&
        !schedule?.calendarEvents?.length && (source.dayOfMonth?.length &&
          source.dayOfMonth === schedule?.dayOfMonth ||
          source.weekdayOrdinal !== undefined && source.dayOfWeek?.length &&
          source.dayOfWeek === schedule?.dayOfWeek && source.weekdayOrdinal === schedule.weekdayOrdinal);
      const weekly = weeklyPositionTime(donor.synsem, target.synsem, reference);
      if (target.choice || !reference && !temporal?.independentPhaseOrigin && !temporal?.independentFrequency &&
          (link.implicit || link.condition || recipients.length !== 1 || phases.get(donor.phase)!.length !== 1 ||
            !changesOnlyMeasuredCourse(donor, target)) ||
          singleOccurrence && !reference && !recurringAfterDay ||
          hasScheduleKeys(schedule, CONTINUATION_TIME) || hasAnchors(schedule) && !monthly && !weekly) continue;
      if (temporal?.independentFrequency && !weekly) {
        let sameCadence = true;
        if (!sameImplicitDailyCount) for (const key of CADENCE_VALUES)
          if (!equalStructuredValues(source[key], schedule?.[key])) { sameCadence = false; break; }
        if (!sameImplicitDailyCount && !sameCadence) continue;
      }
      if (whole && (!reference || hasScheduleKeys(schedule, CADENCE))) continue;
      // A bare PreviousTime selects the clock on its agreed weekdays. The
      // members can enumerate a set in different orders. Retain the actual
      // first enumeration and its evidence, without copying the Course.
      let weekdays: HpsgUtteranceMember | undefined;
      if (reference && common && !hasAnchors(schedule) && !hasScheduleKeys(schedule, CADENCE) &&
          !temporal?.independentCadence && !temporal?.singleDayOnset && !schedule?.repeatCycle &&
          !schedule?.cycleDayConstraint) {
        const antecedents = phases.get(donor.phase)!;
        if (antecedents.some(i => members[i].synsem.head.schedule?.dayOfWeek?.length)) {
          const first = members[antecedents[0]], days = first.synsem.head.schedule?.dayOfWeek;
          if (!days?.length || antecedents.some(i => {
            const prior = members[i].synsem.head.schedule, positions = prior?.dayOfWeek;
            return !prior || !positions || positions.length !== days.length || prior.weekdayOrdinal !== undefined ||
              prior.dayOfMonth?.length || prior.calendarEvents?.length || prior.repeatCycle || prior.cycleDayConstraint ||
              positions.some((day, j) => positions.indexOf(day) !== j || days.indexOf(day) < 0);
          })) continue;
          weekdays = first;
        }
      }
      let selected = shareSchedule(target, whole ?? donor, whole ? [...CADENCE, ...CONTINUATION_TIME] : CONTINUATION_TIME, context);
      if (selected === target) continue;
      if (reference && common && phases.get(donor.phase)!.length === 1)
        selected = selectContinuationUnit(selected, donor.synsem);
      if (weekdays) selected = shareSchedule(selected, weekdays, ["dayOfWeek"], context);
      if (whole) (partitioned ??= new Set()).add(selected);
      if (!changed) { changed = members.slice(); members = changed; }
      changed[index] = selected;
    }
  }
  const result = changed ? Object.assign({}, value, { members: changed }) : value;
  return partitioned ? refineEventCalendarMembers(result, context, undefined, undefined, partitioned) : result;
}
/** A finite selected date phase supplies the following recurrence's civil
 * origin. A missing Time is shared only when the predecessor daughters agree. */
function closeCalendarTransitions(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending || !value.links.some(link => link.kind === "sequence" && link.phaseBoundary)) return value;
  const members = value.members.slice();
  let changed = false;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const predecessor = value.members[link.from], successor = value.members[link.to];
    const phase = value.members.filter(item => item.phase === predecessor.phase);
    if (!phase.length || phase.some(item => item.choice || !item.synsem.head.schedule?.calendarEvents?.length)) continue;
    let lastDate = "", timeSource: HpsgUtteranceMember | undefined, commonTime = true;
    const evidence: HpsgSign["evidence"] = [];
    for (const item of phase) {
      const schedule = item.synsem.head.schedule!, source = memberSigns.get(item)!;
      let through = "";
      for (const event of schedule.calendarEvents!) if (event.isoDate > through) through = event.isoDate;
      const pause = selectedTreatmentPause(item);
      if (pause) {
        const end = new Date(through + "T00:00:00Z");
        if (!Number.isFinite(end.getTime())) { lastDate = ""; break; }
        end.setUTCDate(end.getUTCDate() + pause.durationDays);
        through = end.toISOString().slice(0, 10);
      }
      if (through > lastDate) lastDate = through;
      if (!timeSource) timeSource = item;
      else if (TIME.some(key => !equalStructuredValues(schedule[key], timeSource!.synsem.head.schedule?.[key])))
        commonTime = false;
      evidence.push(...source.evidence.filter(proof => proof.scheduleFields?.some(field => field === "calendarEvents")));
      if (pause) evidence.push({
        rule: "hpsg.cx.utterance.calendar-pause-completion",
        tokenIndices: source.tokens.filter(token => pause.range.start <= token.sourceStart &&
          token.sourceEnd <= pause.range.end).map(token => token.index),
        scheduleFields: ["boundsStart"]
      });
    }
    const date = new Date(lastDate + "T00:00:00Z");
    if (!Number.isFinite(date.getTime())) continue;
    date.setUTCDate(date.getUTCDate() + 1);
    const boundsStart = date.toISOString().slice(0, 10);
    const tokenIndices = context.tokens.filter(token => link.sourceRange.start <= token.sourceStart &&
      token.sourceEnd <= link.sourceRange.end).map(token => token.index);
    const proof = { rule: "hpsg.cx.utterance.calendar-continuation", tokenIndices,
      scheduleFields: ["boundsStart" as const] };
    for (let index = 0; index < members.length; index++) {
      const original = members[index], schedule = original.synsem.head.schedule;
      if (original.phase !== successor.phase || !schedule || schedule.calendarEvents?.length ||
          !hasScheduleKeys(schedule, CADENCE) && !schedule.dayOfWeek?.length) continue;
      // Close the actual weekday daughter's own default cadence before its
      // missing Time is supplied by the preceding phase.
      const originalSign = memberSigns.get(original)!;
      const closed = selectHpsgClauseDefaults(originalSign, context.options)!;
      let selected = closed === originalSign ? original : changedMember(original, closed.synsem, closed);
      if (commonTime && timeSource) selected = shareSchedule(selected, timeSource, TIME, context);
      const own = selected.synsem.head.schedule!;
      if (own.boundsStart === undefined && own.phaseStartReference === undefined && own.treatmentStartOffsetDays === undefined) {
        const source = memberSigns.get(selected)!;
        selected = changedMember(selected, { ...selected.synsem, head: { ...selected.synsem.head,
          schedule: { ...own, boundsStart, sourceRanges: [...(own.sourceRanges ?? []), ...evidenceRanges(evidence, context)] } } },
          { ...source, evidence: [...source.evidence, ...evidence, proof] });
      }
      if (selected !== original) { members[index] = selected; changed = true; }
    }
  }
  return changed ? Object.assign({}, value, { members }) : value;
}
/** Only the terminal positive Wait already bound to this selected Amount
 * supplies an elapsed interval to the actual following THEN daughter. */
function selectedRecipientDelay(
  predecessor: HpsgUtteranceMember, connective: NonNullable<HpsgUtterance["pending"]>, context: HpsgClauseContext
): { administration: AdviceFrame; wait: AdviceFrame; duration: AdviceArgument; minutes: number } | undefined {
  if (connective.kind !== "sequence" || connective.implicit || connective.condition) return undefined;
  const s = predecessor.synsem, binding = s.head.dose?.actionBinding, method = s.head.method;
  if (!binding || !method || method.headClass !== "administration") return undefined;
  const occurrences = selectedActionOccurrences(s.valence.instructionActions ?? []);
  const administration = inheritedTimeOwner(s);
  if (!administration || administration.polarity === AdvicePolarity.Negate ||
      !selectedActionOwnsMethod(administration, method)) return undefined;
  // Punctuation can bind the two heads with a Then edge. A bare
  // juxtaposition or AND already supplies its own selected conjunction.
  // Neither source adjacency nor a disjunction entails that dependency.
  for (const wait of s.valence.instructionActions ?? []) {
    if (wait.predicate.semanticClass !== "wait" || wait.force !== AdviceForce.Sequence ||
        wait.polarity === AdvicePolarity.Negate || wait.modality ||
        wait.span.end > connective.sourceRange.start) continue;
    const linked = s.cont.instructionRelations?.some(edge =>
      edge.kind === AdviceRelation.Then && edge.from.action && edge.to.action &&
      occurrences.current(edge.from.action) === administration && occurrences.current(edge.to.action) === wait);
    if (!linked && !s.valence.instructionCoordinations?.some(edge =>
        edge.coordination === "conjunction" && occurrences.current(edge.left) === administration &&
        occurrences.current(edge.right) === wait)) continue;
    if (s.valence.instructionConditionAntecedents?.some(guard =>
        guard.frames.some(frame => occurrences.current(frame) === wait))) continue;
    // A later selective modifier can extend the member's source hull. The
    // actual Wait must instead be adjacent to this selected THEN daughter.
    let adjacent = true;
    for (const token of context.tokens)
      if (wait.span.end <= token.sourceStart && token.sourceStart < connective.sourceRange.start) {
        adjacent = false; break;
      }
    if (!adjacent) continue;
    // An Activity or other complement can own this pause itself.
    // Only the bare selected interval bridges two administrations.
    if (wait.args.length !== 1) continue;
    const duration = wait.args[0], quantity = duration.quantity;
    if (duration.role !== AdviceArgumentRole.Duration ||
        duration.relation && duration.relation !== AdviceRelation.For) continue;
    if (!duration.span || !quantity || quantity.range || quantity.comparator ||
        typeof quantity.value !== "number" || !Number.isFinite(quantity.value) || quantity.value < 0 ||
        !quantity.unit || duration.span.start < wait.span.start || duration.span.end > wait.span.end) continue;
    const minutes = elapsedDurationInUnit(quantity.value, quantity.unit as FhirPeriodUnit, FhirPeriodUnit.Minute);
    if (minutes !== undefined) return { administration, wait, duration, minutes };
  }
  return undefined;
}

/** A complete selected Wait/Then recipient construction inherits only missing
 * Time. Closing after all source daughters preserves a later local Clock/Event. */
function closeDelayedRecipientTransitions(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  let members = value.members;
  let changed: HpsgUtteranceMember[] | undefined;
  let phases: Map<number, number> | undefined;
  for (const link of value.links) {
    const donor = members[link.from], target = members[link.to];
    const delay = selectedRecipientDelay(donor, link, context), source = donor.synsem.head.schedule;
    const schedule = target.synsem.head.schedule, temporal = target.synsem.valence.temporal;
    if (!delay || !target.synsem.head.dose || target.synsem.head.method?.headClass !== "administration" ||
        !target.synsem.valence.site?.range || !equalStructuredValues(donor.choice, target.choice) ||
        !source || source.attachmentClass === "procedure" || !hasScheduleKeys(source, CONTINUATION_TIME) ||
        hasScheduleKeys(schedule, CONTINUATION_TIME) || hasAnchors(schedule) ||
        temporal?.independentPhaseOrigin || temporal?.independentFrequency || target.synsem.valence.relativeInterval ||
        schedule?.administrationOffsetMinutes !== undefined || schedule?.phaseStartReference !== undefined ||
        schedule?.treatmentStartOffsetDays !== undefined) continue;
    const occurrences = selectedActionOccurrences(donor.synsem.valence.instructionActions ?? []);
    let actualTime = false;
    const clockValues: string[] = [];
    for (const clock of donor.synsem.valence.temporal?.clocks ?? []) {
      if (clock.selectedScope !== "administration" || !clock.owner ||
          occurrences.current(clock.owner) !== delay.administration) continue;
      actualTime = true;
      if (!donor.allowance?.sameAdministration || !source.timeOfDay?.length) continue;
      // Calendar partitioning retains the same Clock and Amount owner in each
      // projection. Reunite only those selected points, never their local filter.
      for (const member of members) {
        if (member.phase !== donor.phase || member.choice ||
            member.allowance?.groupId !== donor.allowance.groupId ||
            inheritedTimeOwner(member.synsem) !== delay.administration ||
            (member.synsem.valence.temporal?.clocks?.indexOf(clock) ?? -1) < 0) continue;
        for (const value of member.synsem.head.schedule?.timeOfDay ?? [])
          if (clock.values.indexOf(value) >= 0 && clockValues.indexOf(value) < 0) clockValues.push(value);
      }
    }
    for (const event of donor.synsem.cont.eventSelections ?? [])
      if (event.representation === "schedule" && event.timing && event.owner &&
          occurrences.current(event.owner) === delay.administration) actualTime = true;
    if (!actualTime) continue;
    const timeDonor = clockValues.length ? changedMember(donor, { ...donor.synsem,
      head: { ...donor.synsem.head, schedule: { ...source, timeOfDay: clockValues } } }) : donor;
    const inherited = shareSchedule(target, timeDonor, CONTINUATION_TIME, context);
    if (inherited === target) continue;
    // The paired recipient repeats at those same selected points. An explicit
    // bound count becomes its own budget, not the predecessor's shared group.
    const bound = donor.allowance?.sameAdministration ? donor.allowance : source;
    let counted: HpsgScheduleConstraintDaughter | undefined;
    if (!target.allowance && schedule?.count === undefined && schedule?.countMax === undefined)
      for (const constraint of donor.synsem.valence.temporal?.constraints ?? []) {
        if (constraint.selectedScope === "procedure" ||
            constraint.owner && occurrences.current(constraint.owner) !== delay.administration ||
            constraint.sourceRange.end > delay.wait.span.start ||
            constraint.value.count === undefined && constraint.value.countMax === undefined ||
            constraint.value.count !== bound.count || constraint.value.countMax !== bound.countMax) continue;
        counted = constraint; break;
      }
    const original = memberSigns.get(inherited)!;
    const range = delay.duration.span!;
    const interval = { kind: "relative-interval" as const, relation: AdviceRelation.After, sourceRange: range };
    const synsem: HpsgSynsem = { ...inherited.synsem,
      head: { ...inherited.synsem.head, schedule: { ...inherited.synsem.head.schedule,
        ...(counted ? { count: counted.value.count, countMax: counted.value.countMax } : {}),
        administrationOffsetMinutes: delay.minutes,
        relativeAdministrationInterval: { value: delay.duration.quantity!.value!, unit: delay.duration.quantity!.unit as FhirPeriodUnit },
        sourceRanges: [...(inherited.synsem.head.schedule?.sourceRanges ?? []), ...(counted ? [counted.sourceRange] : []), range] } },
      valence: { ...inherited.synsem.valence, relativeInterval: interval,
        temporal: { ...inherited.synsem.valence.temporal,
          ...(counted ? { constraints: [...(inherited.synsem.valence.temporal?.constraints ?? []), counted] } : {}),
          durations: [...(inherited.synsem.valence.temporal?.durations ?? []), interval] } } };
    const proof = { rule: "hpsg.cx.utterance.delayed-recipient",
      tokenIndices: context.tokens.filter(token =>
        delay.wait.span.start <= token.sourceStart && token.sourceEnd <= delay.wait.span.end ||
        link.sourceRange.start <= token.sourceStart && token.sourceEnd <= link.sourceRange.end ||
        counted && counted.sourceRange.start <= token.sourceStart && token.sourceEnd <= counted.sourceRange.end).map(token => token.index) };
    // The recipient owns its own count budget but inherits the donor's
    // exact lexical count. A local ceiling or a different source with
    // the same numeric value cannot supply that evidence.
    const evidence = original.evidence.slice();
    if (counted) for (const item of memberSigns.get(donor)!.evidence) {
      if (!item.scheduleFields?.some(field => field === "count" || field === "countMax")) continue;
      const range = evidenceRanges([item], context)[0];
      if (range?.start === counted.sourceRange.start && range.end === counted.sourceRange.end)
        evidence.push(item);
    }
    evidence.push(proof);
    if (!changed) { changed = members.slice(); members = changed; }
    changed[link.to] = changedMember(inherited, synsem, { ...original, evidence });
    phases ??= new Map(value.members.map(item => [item.phase, item.phase]));
    const from = phases.get(donor.phase)!, to = phases.get(target.phase)!;
    if (from !== to) for (const [phase, selected] of phases) if (selected === to) phases.set(phase, from);
  }
  if (!changed || !phases) return value;
  const selectedPhases = phases;
  const order = [...new Set(selectedPhases.values())].sort((a, b) => a - b);
  members = members.map(item => {
    const phase = order.indexOf(selectedPhases.get(item.phase)!);
    return phase === item.phase ? item : changedMember(item, item.synsem, undefined, phase);
  });
  const links = value.links.map(link => {
    if (!link.phaseBoundary || members[link.from].phase !== members[link.to].phase) return link;
    const selected = { ...link }, daughter = connectiveSigns.get(link);
    delete selected.phaseBoundary;
    if (daughter) connectiveSigns.set(selected, daughter);
    return selected;
  });
  return { ...value, members, links };
}
/** A resolved period-total dose retains its denominator as derivation.
 * Only the selected rate quantity can license a continued rate method. */
function selectedAdministrationRate(synsem: HpsgSynsem): boolean {
  const quantity = synsem.head.dose?.clinicalQuantity;
  return Boolean(quantity && (quantity.representation !== "dose" ||
    quantity.status !== "resolved" && quantity.dailyTotal &&
      quantity.denominators.some(term => term.dimension === "time")));
}
/** An elliptical head remains licensed as its actual complements compose. */
function administrationHeadCompatible(
  target: HpsgSynsem, source: HpsgSynsem,
  method = selectedMethodScopePair(source.head.method, source.head.dose, target.head.dose, source.valence.instructionActions)
): boolean {
  const sourceRate = selectedAdministrationRate(source), targetRate = selectedAdministrationRate(target);
  // An explicit route must agree with the donor. When its route is
  // omitted, only a selected method default or the independent IV rate
  // head licenses that method on a new, explicitly routed rate.
  const routeCompatible = !target.head.route || (source.head.route
    ? source.head.route.code === target.head.route.code : sourceRate && targetRate &&
      target.head.route.code === (method?.defaultRoute ?? RouteCode["Intravenous route"]));
  // Sequence licenses ordering, not argument sharing. The same selected
  // Method/Amount constraint used by the native mother owns head ellipsis.
  return routeCompatible && (!targetRate || sourceRate) &&
    (!source.head.method || Boolean(method && method.headClass !== "procedure"));
}
/** The same actual donated head must agree with a later selected complement.
 * Explicit recipient heads and independently authored Sites retain their owners. */
function selectInheritedHeadAtAdjunction(
  value: HpsgUtterance, index: number, synsem: HpsgSynsem
): HpsgSynsem {
  const method = synsem.head.method;
  if (!method) return synsem;
  const link = value.links.find(link => link.to === index);
  if (!link) return synsem;
  const prior = value.members[index].synsem, source = value.members[link.from].synsem;
  if (method !== prior.head.method || method !== source.head.method ||
      administrationHeadCompatible(synsem, source)) return synsem;
  const site = synsem.valence.site;
  const donatedSite = site && site === prior.valence.site && site === source.valence.site;
  const selectedMethod = selectedMethodScopePair(source.head.method, source.head.dose, synsem.head.dose,
    source.valence.instructionActions);
  const selectedRoute = scopeSelectedRoute(source.head.route, selectedMethod, source.valence.site,
    source.valence.instructionActions, synsem.head.dose ?? source.head.dose);
  const localRoute = synsem.head.route === prior.head.route && synsem.head.route === source.head.route &&
    (!selectedRoute || selectedRoute.attachmentClass === "procedure");
  return { ...synsem, head: { ...synsem.head, method: undefined,
    ...(localRoute ? { route: undefined } : {}) },
    valence: donatedSite ? { ...synsem.valence, site: undefined } : synsem.valence };
}
function inheritHead(
  target: HpsgUtteranceMember, antecedent: HpsgUtteranceMember, headEllipsis = false
): HpsgUtteranceMember {
  const source = antecedent.synsem, targetSynsem = target.synsem;
  if (targetSynsem.head.dose?.unresolvedAmount || source.head.dose?.unresolvedAmount ||
      targetSynsem.head.method || !source.head.method && !headEllipsis ||
      !targetSynsem.head.dose && !headEllipsis) return target;
  // A selected Amount with its own Action owner is not an omitted head of
  // a different administration. Preserve that actual head and its local target.
  const binding = targetSynsem.head.dose?.actionBinding;
  if (binding && source.head.method && !selectedActionOwnsMethod(
      binding.administration ?? binding.frame, source.head.method)) return target;
  const amount = targetSynsem.head.dose ?? source.head.dose;
  // An inherited anonymous Amount retains the actual selected lexical source
  // used by native administration endpoints; the new cadence stays local.
  const inheritedDoseRanges = !targetSynsem.head.dose && !source.head.method && !amount?.actionBinding
    ? source.valence.temporal?.doseRanges : undefined;
  const method = selectedMethodScopePair(source.head.method, source.head.dose, targetSynsem.head.dose,
    source.valence.instructionActions);
  const headCompatible = administrationHeadCompatible(targetSynsem, source, method);
  const route = headCompatible ? source.head.route : scopeSelectedRoute(source.head.route, method,
    source.valence.site, source.valence.instructionActions, amount);
  const synsem: HpsgSynsem = Object.assign({}, targetSynsem, {
    head: Object.assign({}, targetSynsem.head, {
      method: headCompatible ? method : undefined,
      route: targetSynsem.head.route ?? (route?.attachmentClass !== "procedure" ? route : undefined),
      dose: amount?.unit || !source.head.dose?.unit ? amount : Object.assign({}, amount, { unit: source.head.dose.unit })
    }),
    valence: Object.assign({}, targetSynsem.valence, {
      site: targetSynsem.valence.site ?? (headCompatible ? source.valence.site : undefined)
    }, inheritedDoseRanges ? {
      temporal: { ...targetSynsem.valence.temporal, doseRanges: inheritedDoseRanges }
    } : {})
  });
  const temporal = targetSynsem.valence.temporal;
  if (headCompatible && source.head.method?.headClass !== "procedure" &&
      source.head.method?.durationValence && temporal?.durations?.some(value => !value.selectedScope)) {
    const original = synsem.head.schedule;
    const schedule = bindAdministrationDuration(original, temporal, {
      valence: source.head.method.durationValence,
      end: source.head.method.sourceRange?.end ?? target.sourceRange.start,
      inherited: true, hasDose: Boolean(synsem.head.dose), asNeeded: Boolean(synsem.valence.prn),
      interval: original?.relativeAdministrationInterval
    });
    if (schedule !== original) {
      const kind = original?.administrationOffsetMinutes !== undefined &&
        schedule?.administrationOffsetMinutes === undefined ? "relative-interval" : "duration";
      synsem.head.schedule = schedule;
      synsem.head.dose = applySelectedRuntimeQuantity(synsem.head.dose, schedule, synsem.head.route);
      synsem.valence.temporal = { ...temporal, durations: temporal.durations?.map(value =>
        value.kind === kind ? { ...value, selectedScope: "administration" as const } : value) };
    }
  }
  return changedMember(target, synsem);
}
/** A selected day predicate or phase operator supplies a non-administration
 * governor. Only its own Amount and Clocks can complete the prior head. */
function closeGovernedAmountHead(
  target: HpsgUtteranceMember, antecedent: HpsgUtteranceMember,
  connective: NonNullable<HpsgUtterance["pending"]>, context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const original = memberSigns.get(target)!, source = antecedent.synsem, next = target.synsem;
  const clinical = source.cont.clinicalAdjunct, method = source.head.method;
  const donor = source.head.dose?.actionBinding, amount = next.head.dose, provisional = amount?.actionBinding;
  if (!amount || !provisional || connective.condition) return undefined;
  const addition = connective.kind === "sequence" && next.cont.regimenAdjustment === "add";
  const events = addition && !next.valence.temporal?.clocks?.length ? next.cont.eventSelections : undefined;
  if (addition) {
    // The operator changes the preceding regimen. Its own Amount and
    // Clock or Event daughters fill the inherited administration.
    const operator = provisional.frame, clocks = next.valence.temporal?.clocks;
    const boundary = next.cont.clinicalAdjunct;
    const covered = (argument: AdviceArgument) => {
      const span = argument.span;
      if (!span || !events?.length) return false;
      const onset = boundary?.courseStart?.contextCode?.coding;
      const start = onset && boundary!.evidence.find(item => item.kind === "course-boundary")?.ranges[0];
      // The lexical Time can run into the selected onset marker. Require
      // the exact nominal and complete coverage by the signed boundary.
      if (argument.role === AdviceArgumentRole.Activity)
        return start && start.start <= span.start && span.end <= start.end &&
          onset!.some(code => codingEquivalent(code, argument.coding));
      return argument.role === AdviceArgumentRole.Time && events.some(event =>
        event.timing!.arguments.some(value => value.span?.start === span.start &&
          (value.span.end === span.end || start && !argument.quantity && !argument.coding &&
            value.span.end <= start.start && start.start < span.end && span.end <= start.end)));
    };
    if (operator.predicate.semanticClass !== "regimen-adjustment" || operator.polarity === AdvicePolarity.Negate ||
        operator.modality || next.head.method || provisional.preparation || next.valence.site || source.valence.site ||
        next.valence.instructionActions?.length !== 1 || next.valence.instructionActions[0] !== operator ||
        next.valence.instructionCoordinations?.length || !clocks?.length && !events?.length ||
        clocks?.some(clock => !clock.arguments?.length) ||
        events?.some(event => event.owner !== operator || event.representation !== "schedule" ||
          !event.timing?.arguments.length || !event.timing.arguments.every(value => eventNominalArgument(value, event, context))) ||
        !administrationHeadCompatible(next, source) ||
        operator.args.some(argument => argument !== provisional.argument && !covered(argument) &&
          !(argument.role === AdviceArgumentRole.Object && argument.span &&
            argument.span.start === provisional.argument.span?.start && argument.span.end === provisional.argument.span.end) &&
          !(argument.role === AdviceArgumentRole.Time && clocks?.some(clock =>
            clock.arguments?.some(value => value.span?.start === argument.span?.start))))) return undefined;
  } else {
    if (connective.kind !== "coordination" || connective.implicit || !pendingCalendarAmount(original)) return undefined;
    const lexicalHead = intrinsicActionDirective(provisional.frame)!.head;
    if (!clinical?.calendarDayCondition || !clinical.condition ||
        !equalStructuredValues(clinical.condition, clinical.calendarDayCondition) ||
        !clinical.localRanges.some(range => range.start <= lexicalHead.start && lexicalHead.end <= range.end &&
          antecedent.sourceRange.start <= range.start && range.end <= connective.sourceRange.start)) return undefined;
  }
  if (!method || method.headClass !== "administration" || !donor || donor.preparation ||
      source.valence.prn || source.cont.guard || source.cont.condition ||
      connective.sourceRange.end > target.sourceRange.start) return undefined;
  const origin = selectedActionOrigin(donor.administration ?? donor.frame);
  const head = source.valence.instructionActions?.find(value => selectedActionOrigin(value) === origin);
  const previous = source.valence.temporal?.clocks?.filter(clock => clock.owner &&
    selectedActionOrigin(clock.owner) === origin);
  if (!head || !selectedActionOwnsMethod(head, method) || head.polarity === AdvicePolarity.Negate ||
      head.modality || head.force === AdviceForce.Warning || head.force === AdviceForce.Caution ||
      head.args.indexOf(donor.argument) < 0 ||
      head.args.some(value => value !== donor.argument && !(value.role === AdviceArgumentRole.Time && value.span &&
        previous?.some(clock => clock.arguments?.some(argument => argument.role === value.role && argument.span &&
          argument.span.start === value.span!.start && argument.span.end === value.span!.end))))) return undefined;
  const clocks = next.valence.temporal?.clocks ?? [], argument = provisional.argument;
  const args = clocks.reduce((values, clock) => values.concat(clock.arguments!), [] as AdviceArgument[]);
  for (const event of events ?? []) args.push(...event.timing!.arguments);
  args.push(argument);
  const span = { start: head.span.start, end: Math.max(argument.span!.end, ...clocks.map(clock => clock.sourceRange.end),
    ...args.map(value => value.span?.end ?? 0)) };
  const frame = preserveSelectedActionOrigin(head, { ...head, args, span,
    sourceText: context.state.input.slice(span.start, span.end) });
  const dose = { ...amount, actionBinding: { frame, argument } };
  let synsem: HpsgSynsem = { ...next, head: { ...next.head, dose, method, route: source.head.route },
    valence: { ...next.valence, instructionActions: [frame], instructionAmounts: [{ dose, method }],
      instructionDirectives: source.valence.instructionDirectives?.filter(value =>
        selectedActionOrigin(value.frame) === origin).map(value => ({ ...value, frame })),
      temporal: { ...next.valence.temporal, clocks: selectClockDaughters(clocks, [frame], dose, method) } } };
  synsem = publishSelectedAdministrationAction(synsem, method, frame, [frame]);
  if (events?.length) {
    synsem.cont = { ...synsem.cont, eventSelections: events.map(event => ({ ...event, owner: frame })) };
    synsem = selectEventDaughters(synsem, [frame], dose, method);
  }
  // Only the head is inherited. The preceding clause retains its own
  // Amount evidence, which cannot become evidence for the new quantity.
  if (addition) {
    const selected = changedMember(target, synsem);
    return closed(memberSigns.get(selected)!) ? selected : undefined;
  }
  const selected = clauseMother(memberSigns.get(antecedent)!, original, synsem,
    "hpsg.cx.utterance.calendar-predicate-amount-head-ellipsis");
  return selected && closed(selected) ? changedMember(target, synsem, selected) : undefined;
}

/** A disjunctive Time complement reuses the actual selected head and Amount.
 * Its own Clock or Event replaces the other branch's Time arguments. */
function shareAlternativeTime(
  target: HpsgUtteranceMember, antecedent: HpsgUtteranceMember, context: HpsgClauseContext,
  rule = "hpsg.cx.utterance.shared-alternative-time", independentTime = false
): HpsgUtteranceMember {
  const source = antecedent.synsem, binding = source.head.dose?.actionBinding;
  const clocks = target.synsem.valence.temporal?.clocks;
  const events = clocks?.length ? undefined : target.synsem.cont.eventSelections?.filter(event =>
    event.timing && (event.representation === "schedule" || event.timing.schedule.activityTiming?.length));
  if (!binding || binding.preparation || !independentTime && !clocks?.length && !events?.length ||
      target.synsem.valence.instructionActions?.length) return target;
  const origin = selectedActionOrigin(binding.administration ?? binding.frame);
  const head = source.valence.instructionActions?.find(frame => selectedActionOrigin(frame) === origin);
  if (!head || !source.head.method || !selectedActionOwnsMethod(head, source.head.method)) return target;
  const previous = source.valence.temporal?.clocks?.reduce((values, clock) =>
    values.concat(clock.arguments ?? []), [] as AdviceArgument[]) ?? [];
  for (const event of source.cont.eventSelections ?? [])
    previous.push(...(event.timing?.arguments ?? []));
  const actual = clocks?.reduce((values, clock) => values.concat(clock.arguments ?? []), [] as AdviceArgument[]) ?? [];
  for (const event of events ?? []) actual.push(...event.timing!.arguments);
  // Bare Events also select Time arguments, even when no composite
  // Event daughter was needed. Only this Action's own anchor can
  // discharge its argument when the new position supplies another Time.
  for (const anchor of source.valence.temporal?.eventAnchors ?? []) {
    if (!anchor.owner || selectedActionOrigin(anchor.owner) !== origin || anchor.selectedScope === "procedure") continue;
    for (const arg of head.args) if (arg.role === AdviceArgumentRole.Time &&
        arg.span?.start === anchor.sourceRange.start && arg.span.end === anchor.sourceRange.end) previous.push(arg);
  }
  const args = head.args.filter(argument => !previous.some(value => value.role === argument.role &&
    value.span && argument.span && value.span.start === argument.span.start && value.span.end === argument.span.end));
  args.push(...actual);
  const relation = head.relation && source.cont.eventSelections?.some(event =>
    event.timing?.arguments.some(argument => argument.relation === head.relation &&
      head.args.indexOf(argument) >= 0 && args.indexOf(argument) < 0)) &&
    !args.some(argument => argument.relation === head.relation) ? undefined : head.relation;
  const span = { start: head.span.start, end: actual.reduce((end, argument) => Math.max(end, argument.span?.end ?? end), head.span.end) };
  const frame = preserveSelectedActionOrigin(head, { ...head, args, relation, span,
    sourceText: context.deps.sourceText?.(span.start, span.end) ?? head.sourceText });
  let synsem: HpsgSynsem = { ...target.synsem, valence: { ...target.synsem.valence,
    instructionActions: [frame],
    instructionDirectives: source.valence.instructionDirectives?.filter(value => selectedActionOrigin(value.frame) === origin),
    temporal: { ...target.synsem.valence.temporal, ...(clocks ? { clocks: clocks.map(clock =>
      ({ ...clock, owner: frame, selectedScope: "administration" as const })) } : {}) } } };
  if (synsem.head.method) synsem = publishSelectedAdministrationAction(
    synsem, synsem.head.method, frame, synsem.valence.instructionActions!);
  if (events) synsem = selectEventDaughters(synsem, [frame], synsem.head.dose, synsem.head.method, undefined, source);
  const selected = clauseMother(memberSigns.get(antecedent)!, memberSigns.get(target)!, synsem, rule);
  return selected ? changedMember(target, synsem, selected) : target;
}
/** A reused prepared consumer retains its actual local Immediate argument.
 * The same occurrence cannot also execute as the sibling's stat or zero Time. */
function preparedUseEventEllipsisCompatible(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, connector: HpsgSign
): boolean {
  const first = left.synsem, second = right.synsem, method = first.head.method;
  const binding = first.head.dose?.actionBinding, marker = connector.synsem.cont.coordinationMarker;
  const link = marker?.sourceRange;
  if (!binding?.preparation || !binding.administration || !method ||
      second.head.dose !== first.head.dose || second.head.method !== method ||
      second.valence.instructionActions?.length || marker?.coordination !== "conjunction" ||
      marker.implicit || !link) return true;
  const origin = selectedActionOrigin(binding.administration);
  const owner = first.valence.instructionActions?.find(action => selectedActionOrigin(action) === origin);
  if (!owner || !selectedActionOwnsMethod(owner, method)) return true;
  const local = (source: TextRange, selectedOwner?: AdviceFrame): boolean =>
    source.start >= link.end &&
    (!selectedOwner || selectedActionOrigin(selectedOwner) === origin) &&
    Boolean(selectedPreparedUseImmediateArgument(first.head.dose, owner, source,
      Boolean(first.valence.prn?.enabled || second.valence.prn?.enabled),
      first.head.schedule, second.head.schedule));
  if (second.cont.eventSelections?.some(event => event.representation === "schedule" &&
      event.daughters.some(daughter => daughter.quantity?.minutes === 0 && daughter.immediateSource &&
        local(daughter.immediateSource, event.owner)))) return false;
  return !second.valence.temporal?.eventAnchors?.some(anchor =>
    anchor.event === EventTiming.Immediate && anchor.selectedScope !== "procedure" &&
    local(anchor.sourceRange, anchor.owner));
}

/** Coordinate two local weekday schedules under the same lexical
 * administration, including its preparation. A weekday is realized by
 * the schedule. Each Action retains only its own selected Time. */
function completeWeekdayPositions(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, context: HpsgClauseContext
): { left: HpsgUtteranceMember; right: HpsgUtteranceMember } | undefined {
  const source = left.synsem, next = right.synsem, binding = source.head.dose?.actionBinding;
  const method = source.head.method, actions = source.valence.instructionActions;
  if (!binding || !method || !actions || next.valence.instructionActions?.length) return undefined;
  const action = selectedActionOccurrences(actions).current(binding.administration ?? binding.frame);
  if (!action || !selectedActionOwnsMethod(action, method) || action.polarity === AdvicePolarity.Negate)
    return undefined;
  // Only a selected temporal daughter can discharge a provisional
  // argument. A different local Time or a procedure keeps its evidence.
  const coversTime = (value: HpsgSynsem, span: TextRange): boolean => {
    const temporal = value.valence.temporal;
    for (const anchor of temporal?.eventAnchors ?? []) {
      // A preposed Day and its Event can form a single Time nominal.
      // Credit only the receiver with both selected ends of this source.
      if (anchor.selectedScope !== "procedure" && anchor.sourceRange.end === span.end &&
          temporal?.constraints?.some(day => day.selectedScope !== "procedure" && day.value.dayOfWeek?.length &&
            day.sourceRange.start <= span.start && span.start < day.sourceRange.end &&
            day.sourceRange.end <= anchor.sourceRange.start)) return true;
      if (anchor.selectedScope !== "procedure" && anchor.sourceRange.start <= span.start &&
          span.end <= anchor.sourceRange.end) return true;
    }
    for (const clock of temporal?.clocks ?? []) {
      if (clock.selectedScope !== "procedure" && clock.sourceRange.start <= span.start &&
          span.end <= clock.sourceRange.end) return true;
    }
    return false;
  };
  const coversDay = (value: HpsgSynsem, span: TextRange): boolean =>
    Boolean(value.valence.temporal?.constraints?.some(c => c.selectedScope !== "procedure" &&
      c.value.dayOfWeek?.length && c.sourceRange.start <= span.start && span.end <= c.sourceRange.end));
  const local = (receiver: HpsgSynsem, sibling: HpsgSynsem): HpsgSynsem => {
    const remove: AdviceArgument[] = [];
    for (const arg of action.args) {
      const span = arg.span;
      if (!span) continue;
      if (arg.role === AdviceArgumentRole.Time && !coversTime(receiver, span) &&
          (coversTime(sibling, span) || coversDay(receiver, span) || coversDay(sibling, span))) remove.push(arg);
      // A bare activity can span the Event nominal and its entire
      // weekday list. Only the selected Event and the last Day close it.
      if ((arg.role === AdviceArgumentRole.Activity || arg.role === AdviceArgumentRole.Time) &&
          !arg.conceptId && !arg.coding && !arg.codings?.length &&
          next.cont.eventSelections?.some(e => e.representation === "schedule" &&
            e.timing?.arguments.some(a => a.span?.start === span.start && a.role === AdviceArgumentRole.Time)) &&
          next.valence.temporal?.constraints?.some(c => c.value.dayOfWeek?.length && c.sourceRange.end === span.end))
        remove.push(arg);
    }
    const base = selectActionArguments(action, remove);
    const args = base.args.slice();
    for (const event of receiver.cont.eventSelections ?? []) {
      if (event.representation !== "schedule" || !event.timing) continue;
      for (const arg of event.timing.arguments) {
        if (arg.role !== AdviceArgumentRole.Time || !arg.span) continue;
        const span = arg.span;
        const found = args.findIndex(a => a.role === arg.role && a.span?.start === span.start && a.span.end === span.end);
        if (found < 0) args.push(arg);
        else args[found] = arg;
      }
    }
    const relation = action.relation && remove.some(a => a.relation === action.relation) &&
      !args.some(a => a.relation === action.relation) ? undefined : action.relation;
    const frame = preserveSelectedActionOrigin(base, { ...base, args, relation });
    return publishSelectedActionOccurrences(source, method, actions.map(a => a === action ? frame : a));
  };
  const first = local(source, next), second = local(next, source);
  // The shared head supplies the selected Dose and its preparation.
  // Each weekday position owns its schedule and local adjuncts. A shared
  // calendar is licensed separately by the coordination, never by the head.
  const donor: HpsgSynsem = { ...second, head: { ...second.head, schedule: undefined },
    valence: { ...second.valence, temporal: { ...second.valence.temporal,
      // The Action and Amount are shared. A recurrence belongs to its
      // actual temporal daughter. The coordination shares its cadence
      // once, without manufacturing a second overt frequency.
      recurrenceRanges: undefined, independentFrequency: undefined, independentCadence: undefined,
      constraints: second.valence.temporal?.constraints?.filter(c => !c.value.dayOfWeek?.length || c.selectedScope === "procedure"),
      eventAnchors: second.valence.temporal?.eventAnchors?.filter(t => t.selectedScope === "procedure"),
      clocks: second.valence.temporal?.clocks?.filter(t => t.selectedScope === "procedure") } },
    cont: { ...second.cont, clinicalAdjunct: undefined,
      eventSelections: second.cont.eventSelections?.filter(e => e.representation !== "schedule") } };
  const completed = unifySynsem(donor, next, context.deps);
  const mother = completed && clauseMother(memberSigns.get(left)!, memberSigns.get(right)!, completed,
    "hpsg.cx.utterance.shared-weekday-time");
  if (!mother) return undefined;
  return { left: changedMember(left, first), right: changedMember(right, mother.synsem, mother) };
}

/** These actual conjunctive Event daughters share one selected measured head.
 * Each current Action keeps its own Time; the lexical head remains the origin. */
function completeConjunctiveEventHeads(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, connector: HpsgSign,
  context: HpsgClauseContext
): { left: HpsgUtteranceMember; right: HpsgUtteranceMember } | undefined {
  const first = left.synsem, second = right.synsem, method = first.head.method;
  const binding = first.head.dose?.actionBinding, other = second.head.dose?.actionBinding;
  const marker = connector.synsem.cont.coordinationMarker, link = marker?.sourceRange;
  if (!method?.sourceRange || method.doseReference || method.headClass === "procedure" || !binding || binding.preparation ||
      !other || other.argument !== binding.argument || second.head.method !== method ||
      second.valence.instructionActions?.length || marker?.coordination !== "conjunction" || !link ||
      marker.implicit && !implicitCoordinationDelimiter(connector))
    return undefined;
  const origin = selectedActionOrigin(binding.administration ?? binding.frame);
  if (selectedActionOrigin(other.administration ?? other.frame) !== origin) return undefined;
  const actions = first.valence.instructionActions, index = actions?.findIndex(action => selectedActionOrigin(action) === origin) ?? -1;
  if (!actions || index < 0 || actions[index].polarity === AdvicePolarity.Negate ||
      !selectedActionOwnsMethod(actions[index], method)) return undefined;
  const before = first.cont.eventSelections, after = second.cont.eventSelections;
  if (before?.length !== 1 || after?.length !== 1 || !before[0].timing || !after[0].timing ||
      before[0].representation !== "schedule" || after[0].representation !== "schedule" ||
      before[0].source.end > link.start || after[0].source.start < link.end ||
      !before[0].owner || selectedActionOrigin(before[0].owner) !== origin ||
      after[0].owner && selectedActionOrigin(after[0].owner) !== origin ||
      [...before[0].daughters, ...after[0].daughters].some(daughter => !daughter.nominal.event)) return undefined;
  const firstSign = memberSigns.get(left)!, secondSign = memberSigns.get(right)!;
  const tokens = [...firstSign.tokens, ...secondSign.tokens];
  // A provisional Time may run through an independently selected
  // Course or coded instruction. It is safe to release only the exact
  // contiguous range that remains on the same recipient.
  const coversTail = (event: HpsgEventSelection, end: number): boolean => {
    if (end <= event.source.end) return end === event.source.end;
    const local = event === before[0] ? first : second;
    const next = context.tokens[event.end]?.sourceStart;
    const course = selectedEventCourseRange(local, event);
    if (course && next === course.start && end === course.end) return true;
    for (const instruction of local.valence.instructions ?? []) {
      if (!instruction.coding?.code || instruction.frames?.length) continue;
      for (const proof of instruction.evidence ?? []) for (const span of proof.spans ?? []) {
        if (span.start === next && span.end === end) return true;
      }
    }
    return false;
  };
  const ownsTime = (event: HpsgEventSelection, argument: AdviceArgument): boolean => {
    if (event.timing!.arguments.indexOf(argument) >= 0) return true;
    const span = argument.span;
    if (argument.role !== AdviceArgumentRole.Time || !span || argument.conceptId || argument.coding ||
        argument.codings?.length || argument.i18n || argument.components?.length || argument.quantity ||
        argument.authoredPhrase || argument.sourceId !== undefined || argument.sourceExtensions?.length ||
        argument.sourceRelationCoding || argument.relationAlternatives?.length) return false;
    return event.daughters.some(daughter => {
      const start = tokens.find(token => token.index === daughter.nominal.start);
      const end = tokens.find(token => token.index === daughter.nominal.end - 1);
      const whole = event.end === daughter.end && (daughter.end === daughter.nominal.end ||
        daughter.quantity?.next === daughter.end) && coversTail(event, span.end);
      return start?.sourceStart === span.start && (end?.sourceEnd === span.end || whole) &&
          argumentEventTiming(argument) === daughter.nominal.event!.timing &&
          (!argument.relation || argument.relation === daughter.relation) ||
        daughter.quantity?.minutes === 0 && daughter.immediateSource?.start === span.start &&
          daughter.immediateSource.end === span.end && argumentEventTiming(argument) === EventTiming.Immediate;
    });
  };
  const head = actions[index], owned = head.args.filter(argument => ownsTime(before[0], argument) || ownsTime(after[0], argument));
  const base = selectActionArguments(head, owned);
  // Unallocated Time or an unlocated argument cannot license a partition of this head.
  if (base.args.some(argument => !argument.span || argument.role === AdviceArgumentRole.Time)) return undefined;
  const complete = (value: HpsgSynsem, event: HpsgEventSelection, inherited: boolean): HpsgSynsem => {
    const args = base.args.concat(event.timing!.arguments.filter(argument => base.args.indexOf(argument) < 0));
    const span = { start: head.span.start, end: args.reduce((end, argument) => Math.max(end, argument.span?.end ?? end),
      method.sourceRange!.end) };
    const frame = preserveSelectedActionOrigin(base, { ...base, args, span,
      sourceText: context.deps.sourceText?.(span.start, span.end) ?? head.sourceText });
    const current = inherited ? { ...value, valence: { ...value.valence,
      instructionActions: [head],
      instructionDirectives: first.valence.instructionDirectives?.filter(directive => selectedActionOrigin(directive.frame) === origin),
      instructionAmounts: first.valence.instructionAmounts?.filter(amount => amount.dose === first.head.dose)
    } } : value;
    const selected = inherited ? [frame] : actions.map((action, position) => position === index ? frame : action);
    const published = publishSelectedAdministrationAction(current, method, frame, selected);
    return selectEventDaughters(published, published.valence.instructionActions, published.head.dose,
      published.head.method, undefined, first);
  };
  const selectedLeft = complete(first, before[0], false), selectedRight = complete(second, after[0], true);
  const mother = clauseMother(firstSign, secondSign, selectedRight, "hpsg.cx.utterance.shared-conjunctive-event");
  if (!mother) return undefined;
  return { left: changedMember(left, selectedLeft), right: changedMember(right, selectedRight, mother) };
}
function independentlyTimed(sign: HpsgSign): boolean {
  const s = sign.synsem.head.schedule;
  return Boolean(s && (s.when?.length || s.timeOfDay?.length || s.dayOfWeek?.length ||
    s.dayOfMonth?.length || s.calendarEvents?.length || s.duration !== undefined ||
    s.timingReference === "previous-weekday-complement"));
}
function doseSource(sign: HpsgSign): TextRange | undefined {
  return sign.synsem.head.dose?.actionBinding?.argument.span ?? sign.synsem.valence.temporal?.doseRanges?.[0];
}
/** A measured weekday can identify one timed administration within
 * a single coordination. Independent commands and uncertain measurements
 * do not prove a unique recipient. */
function uniqueTimedCalendarAmount(value: HpsgUtterance, amount: NonNullable<SelectedCalendarTarget["dose"]>): boolean {
  const first = value.members[0];
  if (value.members.length < 2 || value.links.length !== value.members.length - 1 ||
      !selectedCalendarAmount(first)) return false;
  for (const link of value.links) if (link.kind !== "coordination" || link.phaseBoundary) return false;
  let found = false;
  for (const item of value.members) {
    const { head, valence, cont } = item.synsem, dose = head.dose;
    if (item.phase !== first.phase || item.choice || item.allowance || item.daughters?.length ||
        !dose || dose.attachmentClass === "procedure" || dose.comparator || valence.site || valence.prn ||
        cont.guard || cont.condition || cont.clinicalAdjunct || !independentlyTimedAmount(memberSigns.get(item)!))
      return false;
    const same = sameScalarTargetDose(amount, dose);
    if (same === undefined || same && found) return false;
    if (same) found = true;
  }
  return found;
}

/** The same measured recipient can consume its registered unit period.
 * Its selected Method still owns the Amount ending just before that period. */
function selectedCalendarAmount(member: HpsgUtteranceMember): boolean {
  const { head, valence } = member.synsem;
  const { dose, method } = head;
  if (!dose || dose.attachmentClass === "procedure") return false;
  if (dose.actionBinding) return true;
  const sources = valence.temporal?.doseRanges;
  if (!dose.unit || dose.value === undefined || !method?.sourceRange ||
      method.headClass !== "administration" || sources?.length !== 1 || !valence.instructionActions) return false;
  const owner = selectedMethodAction(valence.instructionActions, method);
  if (!owner || owner.polarity === AdvicePolarity.Negate) return false;
  const source = sources[0], sign = memberSigns.get(member)!;
  for (const argument of owner.args) {
    if (argument.role !== AdviceArgumentRole.Amount || argument.span?.start !== source.start ||
        argument.quantity?.value !== dose.value || argument.quantity.unit !== dose.unit) continue;
    if (selectedUnitPeriod(sign, dose.unit, argument.span.end, source.end)) return true;
  }
  return false;
}
/** An abbreviation that can fill a compatible Site is local evidence
 * for that slot. A competing cadence reading of that same constituent
 * cannot also license the ellipsis of the Site from a preceding dose. */
function localSiteAtCadence(sign: HpsgSign, route: NonNullable<HpsgSynsem["head"]["route"]>): boolean {
  const schedule = sign.synsem.head.schedule;
  if (!schedule?.timingCode || !schedule.sourceRanges?.length) return false;
  for (const token of sign.tokens) {
    if (getTimingAbbreviationMeaning(token)?.code !== schedule.timingCode ||
        !schedule.sourceRanges.some(range => range.start === token.sourceStart && range.end === token.sourceEnd)) continue;
    if (getSiteMeaningCandidates(token)?.some(site => site.route === route.code)) return true;
  }
  return false;
}

/** Intrinsic one-daughter requirement of the unmarked administration join. */
function independentlyTimedAmount(sign: HpsgSign): boolean {
  return Boolean(sign.synsem.head.dose && doseSource(sign) && independentlyTimed(sign));
}
/** A complete Site--Amount--cadence daughter can identify an independent
 * recipient without a clock. Its own source ranges exclude a Course or
 * cadence borrowed from before that recipient's Amount. This does not license
 * bare repeated quantities or an unresolved anatomical conjunct. */
function independentlyTargetedCadence(sign: HpsgSign): boolean {
  const { head, valence } = sign.synsem, amount = doseSource(sign);
  const dose = head.dose, site = valence.site, schedule = head.schedule;
  if (!dose || dose.defaulted || !dose.unit || !amount ||
      !site?.coding?.code || !site.range || site.coordination ||
      site.locationOnly || site.lateralComplement || site.range.end > amount.start ||
      !hasRecurringTiming(schedule, false, false) || !schedule?.sourceRanges?.length) return false;
  const range = sourceRange(sign);
  if (site.range.start < range.start || amount.end > range.end) return false;
  for (const owned of schedule.sourceRanges) {
    if (owned.start < amount.end || owned.end > range.end) return false;
  }
  return true;
}
/** A distinct anatomical recipient or a measured Event after a new
 * overt Amount can close the common Event domain. A borrowed Amount or
 * cadence does not distinguish two independently timed administrations. */
function separateRecipientEvent(
  prior: HpsgUtteranceMember, current: HpsgUtteranceMember, event: HpsgEventSelection, adjunct: HpsgSign
): boolean {
  const a = prior.synsem, b = current.synsem;
  if (!a.head.dose || !b.head.dose || a.head.dose.defaulted || b.head.dose.defaulted ||
      prior.choice || current.choice || prior.phase !== current.phase) return false;
  const from = doseSource(memberSigns.get(prior)!), to = doseSource(memberSigns.get(current)!);
  if (!from || !to || from.end > to.start || !recurringAmount(a, from, to.start)) return false;
  // An external Activity waits for the adjacent head to select its
  // timing. Its unattached surface form is still a measured Time here.
  if (to.end <= event.source.start && (event.representation === "schedule" &&
      event.daughters.length === 1 && event.daughters[0].quantity || measuredActivityTime(adjunct))) return true;
  const first = a.valence.site, second = b.valence.site;
  return !!first?.coding?.code && !!second?.coding?.code && !first.coordination && !second.coordination &&
    (first.coding.system !== second.coding.system || first.coding.code !== second.coding.code) &&
    !!first.range && !!second.range && first.range.end <= second.range.start &&
    first.range.end <= prior.sourceRange.end && current.sourceRange.start <= second.range.start;
}
/** The Amount and its local recurrence are both daughters of this member.
 * A cadence inherited from the preceding member cannot supply this proof. */
function recurringAmount(synsem: HpsgSynsem, amount: TextRange, end: number): boolean {
  const temporal = synsem.valence.temporal;
  if (!temporal?.independentCadence || !temporal.independentFrequency || !temporal.recurrenceRanges) return false;
  for (const range of temporal.recurrenceRanges)
    if (amount.end <= range.start && range.end <= end) return true;
  return false;
}
/** A lexical treatment index starts its own constituent. An onset relative
 * to another occurrence (NEXT) has a different, still open origin. */
function frontedTreatmentIndex(sign: HpsgSign): TextRange | undefined {
  const temporal = sign.synsem.valence.temporal, schedule = sign.synsem.head.schedule;
  if (!temporal?.independentPhaseOrigin || temporal.dayOnset ||
      schedule?.phaseStartReference !== "treatment-day-start" ||
      !schedule.treatmentStartOffsetDays || schedule.treatmentStartOffsetDays < 0) return undefined;
  // Compound schedules pool their Course and Clock ranges. Only the
  // actual phase-origin proof can place this index at the left edge.
  const first = sign.tokens[0];
  for (const evidence of sign.evidence) {
    if (evidence.tokenIndices[0] !== first.index ||
        (evidence.scheduleFields?.indexOf("phaseStartReference") ?? -1) < 0) continue;
    const end = evidence.tokenIndices[evidence.tokenIndices.length - 1];
    for (const token of sign.tokens) if (token.index === end)
      for (const range of schedule.sourceRanges ?? [])
        if (range.start === first.sourceStart && range.end === token.sourceEnd) return range;
  }
  return undefined;
}
/** Without a connector, the independent index must precede a second
 * overt measured administration. Its Amount cannot complete the first. */
function indexedAdministrationPair(first: HpsgSign, second: HpsgSign): boolean {
  const index = frontedTreatmentIndex(second);
  if (!index || index.start < sourceRange(first).end) return false;
  for (const sign of [first, second]) {
    const { head, valence, cont } = sign.synsem;
    const method = head.method, binding = head.dose?.actionBinding;
    if (!method?.sourceRange || method.headClass !== "administration" ||
        !binding?.argument.span || valence.prn || cont.condition || cont.guard || cont.regimenAdjustment ||
        binding.frame.polarity === AdvicePolarity.Negate || !selectedActionOwnsMethod(binding.frame, method) ||
        (valence.instructionActions?.indexOf(binding.frame) ?? -1) < 0 ||
        binding.frame.args.indexOf(binding.argument) < 0 || method.sourceRange.end > binding.argument.span.start ||
        sign === second && index.end > method.sourceRange.start) return false;
  }
  return true;
}
/** The provisional Object may cover exactly the prior Amount and the
 * following index. Both now have selected owners on opposite sides. */
function selectIndexedPredecessor(prior: HpsgUtteranceMember, next: HpsgUtteranceMember,
  context: HpsgClauseContext): HpsgUtteranceMember {
  const s = prior.synsem, binding = s.head.dose?.actionBinding, head = binding?.frame;
  if (!binding?.argument.span || !head || head.args.length !== 2 ||
      s.valence.instructionActions?.length !== 1 || s.valence.instructionActions[0] !== head ||
      head.args.indexOf(binding.argument) < 0 || binding.argument.span.end !== prior.sourceRange.end ||
      head.span.end <= prior.sourceRange.end) return prior;
  const index = frontedTreatmentIndex(memberSigns.get(next)!);
  const object = head.args[0] === binding.argument ? head.args[1] : head.args[0];
  if (!index || object.role !== AdviceArgumentRole.Object || object.coding || object.relation ||
      object.span?.start !== binding.argument.span.start || object.span.end !== index.end ||
      head.span.end !== index.end) return prior;
  const base = selectActionArguments(head, [object]);
  const span = { start: head.span.start, end: binding.argument.span.end };
  const frame = preserveSelectedActionOrigin(base, { ...base, span,
    sourceText: context.state.input.slice(span.start, span.end) });
  return changedMember(prior, publishSelectedAdministrationAction(s, s.head.method, frame, [frame]));
}
/** The same selected Amount opens the parenthesis and its own Time
 * closes it. An independent Action, target, indication or different
 * schedule still licenses a separate administration. */
function qualifiedRestatement(first: HpsgSign, second: HpsgSign, amount: TextRange, end: number): boolean {
  const next = second.synsem, notes = next.valence.instructions;
  const time = next.head.schedule?.sourceRanges?.[0];
  if (!time || time.end !== end || amount.end > time.start || !hasAnchors(next.head.schedule) ||
      notes?.length !== 1 || !notes[0].text || notes[0].coding || notes[0].frames?.length ||
      notes[0].unresolvedMaximum || next.head.method || next.head.route || next.valence.site ||
      next.valence.prn || next.cont.condition || next.cont.guard || next.cont.clinicalAdjunct ||
      next.valence.instructionActions?.length || next.head.dose?.actionBinding ||
      !sameFields(first.synsem.head.dose, next.head.dose, AMOUNT_SOURCE)) return false;
  const outerCourse = !hasScheduleKeys(first.synsem.head.schedule, COURSE) &&
    next.valence.temporal?.durations?.some(d => d.kind === "duration" && d.sourceRange.start > end);
  return sameFields(first.synsem.head.schedule, next.head.schedule,
    outerCourse ? TIMING_OUTSIDE_COURSE : TIMING_SOURCE);
}

/** A second measured directive can state its own need predicate or
 * elapsed point or cadence. Its scope must include this very Amount.
 * A procedural amount and a lone trailing PRN have no such boundary. */
function qualifiedMeasuredDirective(sign: HpsgSign): boolean {
  const { head, valence } = sign.synsem;
  if (!head.dose || !(valence.prn?.enabled || head.schedule?.relativeAdministrationInterval ||
      valence.temporal?.recurrenceRanges?.length)) return false;
  const frame = measuredAdministrationOwner(sign.synsem), amount = doseSource(sign);
  if (!frame || !amount || frame.modality || head.dose.actionBinding?.preparation) return false;
  const indication = valence.prn?.sourceRange;
  if (indication && (indication.start === sign.tokens[0].sourceStart &&
      indication.end <= frame.span.start && frame.span.start <= amount.start ||
      amount.end <= indication.start && frame.span.start <= amount.start)) return true;
  const delay = valence.relativeInterval, end = sourceRange(sign).end;
  return Boolean(head.schedule?.relativeAdministrationInterval && delay &&
    amount.end <= delay.sourceRange.start && delay.sourceRange.end <= end ||
    valence.temporal?.independentCadence && hasRecurringTiming(head.schedule, false, false) &&
    valence.temporal.recurrenceRanges?.some(range => amount.end <= range.start && range.end <= end));
}

function immediateMeasuredAntecedent(s: HpsgSynsem): boolean {
  const { head, valence, cont } = s;
  return Boolean(head.dose && !head.dose.defaulted && !head.dose.actionBinding?.preparation &&
    head.dose.attachmentClass !== "procedure" && !valence.prn && !cont.guard && !cont.condition &&
    !cont.clinicalAdjunct?.condition && head.schedule?.when?.length === 1 && head.schedule.when[0] === EventTiming.Immediate &&
    !head.schedule.relativeAdministrationInterval && !hasRecurringTiming(head.schedule, false, false));
}

/** An interval provisionally distributed across two members still
 * belongs to the Repeat operand if it is the very same daughter inside
 * that operand. It cannot delay the preceding Immediate. */
function immediateBeforeRepeat(
  initial: HpsgSynsem, local: HpsgSynsem, action: AdviceFrame, end: number
): boolean {
  const shared = initial.valence.relativeInterval?.sourceRange;
  const delay = local.valence.relativeInterval?.sourceRange;
  return immediateMeasuredAntecedent(initial) || !!(shared && delay && initial.head.dose?.unit &&
    initial.head.schedule?.when?.[0] === EventTiming.Immediate &&
    shared.start === delay.start && shared.end === delay.end &&
    action.span.start <= delay.start && delay.end <= end);
}

/** A symptom predicate can delimit its own measured consequent. Require
 * the selected guard to target this Amount, not an embedded instruction
 * or a free indication beside another dose. A guard can include the comma
 * after its predicate in the antecedent span. */
function measuredGuardOwnsDose(sign: HpsgSign, amount: TextRange): boolean {
  const { prn, instructionConditionAntecedents } = sign.synsem.valence;
  const source = prn?.sourceRange;
  if (!source || !instructionConditionAntecedents || !qualifiedMeasuredDirective(sign)) return false;
  for (const guard of instructionConditionAntecedents) {
    if (!guard.prnReading?.conditional || guard.sourceStart !== source.start ||
        guard.sourceEnd < source.end || guard.targetStart > amount.start || amount.end > guard.targetEnd) continue;
    // Both edges must belong to the selected guard and its target.
    // An exterior connector must instead supply its own relation.
    const range = sourceRange(sign);
    if (guard.sourceStart === range.start && guard.sourceEnd <= guard.targetStart &&
        guard.targetEnd === range.end) return true;
    if (guard.targetStart === range.start && guard.targetEnd <= guard.sourceStart &&
        guard.sourceEnd === range.end) return true;
  }
  return false;
}

function juxtaposed(left: HpsgSign, right: HpsgSign): boolean {
  if (!administration(left) || !administration(right)) return false;
  const a = left.synsem.cont.utterance?.members[left.synsem.cont.utterance.members.length - 1], b = right.synsem.cont.utterance?.members[0];
  const first = a ? memberSigns.get(a)! : left, second = b ? memberSigns.get(b)! : right;
  const from = doseSource(first), to = doseSource(second);
  if (!from || !to || from.end > to.start) return false;
  const followUp = immediateMeasuredAntecedent(first.synsem) && qualifiedMeasuredDirective(second);
  // Parallel conditionals introduce distinct administration slots even
  // without a comma. Neither predicate is an alternative for the other dose.
  // Each predicate has already closed over its own dose. Its position
  // relative to that dose is independent of the other conjunct.
  const parallel = measuredGuardOwnsDose(first, from) && measuredGuardOwnsDose(second, to);
  if (!followUp && !parallel && (!independentlyTimedAmount(first) || !independentlyTimedAmount(second)) &&
      !indexedAdministrationPair(first, second)) {
    if (!independentlyTargetedCadence(first) || !independentlyTargetedCadence(second)) return false;
    const firstTarget = first.synsem.valence.site!.coding!, secondTarget = second.synsem.valence.site!.coding!;
    // Distinct selected recipient nominals establish this unmarked boundary.
    // Equal target codes still require the ordinary independent-time license.
    if (firstTarget.system === secondTarget.system && firstTarget.code === secondTarget.code) return false;
  }
  // A parenthesis can restate the preceding Amount and Time to
  // qualify them. Its free wording remains an instruction of that
  // administration through ordinary nominal unification.
  const group = second.tokens[0].parenthesis;
  if (group && group.previousEnd === sourceRange(first).end && group.start === to.start &&
      qualifiedRestatement(first, second, to, group.end)) return false;
  // Do not split an open civil AFTER from the recurring Amount it fronts.
  // The first administration already has its own cadence. A bound offset
  // inside its Action, or an elapsed single point, has no such open edge.
  const open = first.synsem.valence.relativeInterval;
  if (open?.relation === AdviceRelation.After && from.end <= open.sourceRange.start &&
      open.sourceRange.end === sourceRange(first).end &&
      relativeDayOffset(first.synsem.head.schedule) !== undefined &&
      recurringAmount(first.synsem, from, open.sourceRange.start) &&
      recurringAmount(second.synsem, to, sourceRange(second).end)) return false;
  // A leading prohibition explicitly sequenced to the next headless
  // Amount cannot open an implicit administration boundary as well.
  // The warning closes on the preceding dose and Then links the doses.
  for (const link of second.synsem.cont.instructionRelations ?? []) {
    if (link.kind === AdviceRelation.Then && !link.implicit && link.to.administration &&
        link.from.action?.polarity === AdvicePolarity.Negate &&
        link.from.sourceRange.start === sourceRange(second).start &&
        ownsAdministrationAmount(second, link.to)) return false;
  }
  // Unmarked Amount succession cannot move a preposed condition across the
  // preceding complete administration. The measured follow-up above
  // already owns its local predicate. Other guards require a connector.
  for (const condition of second.synsem.valence.instructionConditionAntecedents ?? []) {
    if (!followUp && condition.clinicalGuard && condition.clinicalCondition &&
        condition.targetStart !== undefined && condition.targetEnd !== undefined &&
        condition.sourceEnd <= condition.targetStart && condition.sourceStart < to.start &&
        condition.targetStart <= to.start && to.end <= condition.targetEnd) return false;
  }
  return true;
}
/** A binary mother retains the actual selected operands and their unified value. */
function isStrictlyAscending(indices: readonly number[]): boolean {
  let previous = -1;
  for (let index = 0; index < indices.length; index++) {
    const value = indices[index];
    if (value <= previous) return false;
    previous = value;
  }
  return true;
}

function areDisjointAscending(left: readonly number[], right: readonly number[]): boolean {
  return isStrictlyAscending(left) && isStrictlyAscending(right) &&
    (!left.length || !right.length || left[left.length - 1] < right[0]);
}

function tokensAreStrictlyAscending(tokens: HpsgSign["tokens"]): boolean {
  let previous = -1;
  for (let index = 0; index < tokens.length; index++) {
    const value = tokens[index].index;
    if (value <= previous) return false;
    previous = value;
  }
  return true;
}

function clauseMother(left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem, rule: string): HpsgSign | undefined {
  const type = "coordination-phrase";
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, undefined, synsem);
  if (!fs) return undefined;
  const tokens = [...left.tokens, ...right.tokens];
  if (!tokensAreStrictlyAscending(tokens)) tokens.sort((a, b) => a.index - b.index);
  const leftConsumed = left.consumedTokenIndices, rightConsumed = right.consumedTokenIndices;
  const consumedTokenIndices = areDisjointAscending(leftConsumed, rightConsumed)
    ? [...leftConsumed, ...rightConsumed]
    : [...new Set([...leftConsumed, ...rightConsumed])];
  const mother: HpsgSign = { type, fs, synsem, tokens,
    span: { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) },
    construction: { kind: "utterance", operation: "compose-utterance", leftType: left.type, rightType: right.type },
    consumedTokenIndices,
    evidence: [...left.evidence, ...right.evidence, { rule, tokenIndices: tokens.map(token => token.index) }],
    score: left.score + right.score + 1 };
  // This selected member is projected directly. Retain its daughters' existing
  // diagnostics through scope and delimiter composition, without a source rescan.
  if (left.warnings?.length || right.warnings?.length) {
    mother.warnings = left.warnings?.length && right.warnings?.length
      ? [...new Set([...left.warnings, ...right.warnings])]
      : left.warnings?.length ? left.warnings : right.warnings;
  }
  return mother;
}
/** A matched administration resolves the reference of the selected warning
 * occurrence, including its independently retained advice copies. Its clinical
 * condition still belongs only to the recipients selected below. */
function bindConditionalTargetReferences(
  adjunct: HpsgSynsem, matchedTargets: readonly SelectedCalendarTarget[]
): HpsgSynsem {
  const withheld = pendingConditionalTarget(adjunct)?.withholding?.frames;
  const actions = adjunct.valence.instructionActions;
  if (!withheld?.length || !actions?.length || !matchedTargets.length) return adjunct;
  const occurrences = selectedActionOccurrences(actions);
  let selected = actions;
  for (const frame of withheld) {
    const position = occurrences.get(frame);
    if (position === undefined) continue;
    let matched = false;
    for (const target of matchedTargets) {
      // Duration bounds keep the condition advisory; they do not erase the
      // selected medication referent or its registered wording.
      if (target.allocationUnresolved || target.hasUnconsumedSource) continue;
      for (const range of target.sourceActionRanges ?? []) {
        if (range.start === frame.span.start && range.end === frame.span.end) { matched = true; break; }
      }
      if (matched) break;
    }
    if (!matched) continue;
    const current = selected[position];
    let bound = current;
    for (const argument of current.args) {
      const labels = argument.medicationReferenceI18n;
      if (!labels) continue;
      let missing = false;
      for (const locale of Object.keys(labels)) {
        if (argument.i18n?.[locale] === undefined) { missing = true; break; }
      }
      if (missing) bound = selectActionArgument(bound, { ...argument,
        i18n: { ...labels, ...argument.i18n } });
    }
    if (bound !== current) {
      if (selected === actions) selected = actions.slice();
      selected[position] = bound;
    }
  }
  return selected === actions ? adjunct
    : publishSelectedActionOccurrences(adjunct, adjunct.head.method, selected);
}
// A targeted withholding may be followed by a separate administration
// direction. Only the selected Manner, its row and its own Action establish
// that independent scope. A follow-up inside the guard stays with its target.
function independentAdministrationManner(adjunct: HpsgSynsem): boolean {
  const { instructionActions: actions, instructionManners: manners, instructions } = adjunct.valence;
  if (!manners?.length || !actions || !instructions) return false;
  const held = pendingConditionalTarget(adjunct)?.withholding?.frames;
  const relations = adjunct.cont.instructionRelations;
  if (!held?.length || !relations) return false;
  let present = false;
  for (const frame of actions) {
    if (held.indexOf(frame) >= 0) continue;
    if (adjunct.cont.scopedAdministrations?.some(scope => scope.condition.frames.indexOf(frame) >= 0)) return false;
    if (!manners.some(value => value.frame === frame && frame.args.indexOf(value.argument) >= 0 &&
        value.instruction.attachment === "administration" && instructions.indexOf(value.instruction) >= 0)) return false;
    if (!relations.some(link => link.kind === AdviceRelation.Then && link.implicit &&
        link.to.action === frame && link.from.action && held.indexOf(link.from.action) >= 0)) return false;
    present = true;
  }
  return present;
}

/** Clinical target selection keeps its binding distinct from the actual
 * independently attached warning and its selected condition/source. */
function conditionalTargetDaughter(
  adjunct: HpsgSynsem, targets: readonly SelectedCalendarTarget[], unresolved: boolean, incompatible = false,
  inherited = false
): HpsgSynsem {
  adjunct = bindConditionalTargetReferences(adjunct, targets);
  const clinical = pendingConditionalTarget(adjunct)!;
  // Selecting the recipient does not date a bounded hold. Preserve
  // its condition separately from the recipient's own eligibility.
  const bounded = targets.some(target => target.durationBounded && !target.allocationUnresolved);
  const pending = bounded && targets.length === 1 ? targets[0] : clinical.conditionTarget;
  const withheld = clinical.withholding!.frames;
  const withheldOccurrences = selectedActionOccurrences(withheld);
  const selected: AdviceFrame[] = [];
  for (const frame of withheld) {
    let matched = false;
    for (const target of targets) {
      for (const range of target.sourceActionRanges ?? []) {
        if (range.start !== frame.span.start || range.end !== frame.span.end) continue;
        matched = true;
        break;
      }
      if (matched) break;
    }
    if (matched) selected.push(frame);
  }
  // The selected owner supplies its bound Action; an unselected withholding
  // owner is excluded. Other actual Actions retain their own identity.
  const selectFrame = (frame: AdviceFrame): AdviceFrame | undefined => {
    const origin = selectedActionOrigin(frame);
    for (const value of selected)
      if (selectedActionOrigin(value) === origin) return value;
    for (const value of withheld)
      if (selectedActionOrigin(value) === origin) return undefined;
    return frame;
  };
  const independent = new Set<AdviceFrame>();
  for (const scope of adjunct.cont.scopedAdministrations ?? []) {
    // A complete named medication target is part of the warning itself.
    // Keep it beside its guarded follow-up even on the adjacent nonrecipient.
    // Only selectFrame below can bind an executable restriction to a dose.
    const target = clinical.conditionTarget;
    if (target && withheld.length === 1 && !target.members && !target.dose && !target.site &&
        !target.quantifier && !target.hasUnconsumedSource && singleClockTargetDomain(target) &&
        scope.condition.boundWithholdingActions?.length === 1) {
      const current = withheldOccurrences.current(scope.condition.boundWithholdingActions[0]);
      if (current && current.args.some(arg => arg.conceptId === "medication-dose" &&
          (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme)) &&
          scope.condition.frames.some(frame => withheldOccurrences.current(frame) === current)) {
        // Only the selected program owner takes this Action. Other
        // positions retain their actual clinical scope. A separately
        // scoped direction still needs its own binding.
        if (inherited && !unresolved && !target.durationBounded &&
            !target.allocationUnresolved && adjunct.cont.scopedAdministrations?.length === 1 &&
            adjunct.valence.instructionActions?.every(frame => scope.condition.frames.indexOf(frame) >= 0))
          return { head: {}, valence: {}, cont: { clinicalAdjunct: {
            localRanges: [], evidence: clinical.evidence
          } } };
        independent.add(selectedActionOrigin(current));
      }
    }
    for (const instruction of scope.instructions ?? []) {
      if (instruction.attachment !== "independent") continue;
      for (const frame of instruction.frames ?? []) independent.add(selectedActionOrigin(frame));
    }
  }
  const selectAdviceFrame = (frame: AdviceFrame): AdviceFrame | undefined =>
    selectFrame(frame) ?? (independent.has(selectedActionOrigin(frame))
      ? withheldOccurrences.current(frame) ?? frame : undefined);
  const boundFrames = (values: readonly AdviceFrame[] | undefined, advice = false): AdviceFrame[] | undefined => {
    if (!values) return undefined;
    const frames: AdviceFrame[] = [];
    for (const frame of values) {
      const selected = advice ? selectAdviceFrame(frame) : selectFrame(frame);
      if (selected) frames.push(selected);
    }
    return frames;
  };
  const keepOwned = <T extends { frame: AdviceFrame }>(values: readonly T[] | undefined): T[] | undefined => {
    if (!values) return undefined;
    const retained: T[] = [];
    for (const value of values) if (selectFrame(value.frame)) retained.push(value);
    return retained;
  };
  const scope = <T extends { frames: readonly AdviceFrame[]; targetStart: number; targetEnd: number;
    boundWithholdingActions?: readonly AdviceFrame[] }>(value: T): T | undefined => {
    const frames: AdviceFrame[] = [], targetRanges: AdviceFrame["span"][] = [];
    let changed = false, targetStart = Infinity, targetEnd = -Infinity;
    for (const original of value.frames) {
      const frame = selectAdviceFrame(original);
      if (!frame) { changed = true; continue; }
      frames.push(frame);
      targetRanges.push(frame.span);
      if (frame !== original) changed = true;
      if (frame.span.start < targetStart) targetStart = frame.span.start;
      if (frame.span.end > targetEnd) targetEnd = frame.span.end;
    }
    if (!frames.length) return undefined;
    const boundWithholdingActions = boundFrames(value.boundWithholdingActions);
    if (value.boundWithholdingActions && (boundWithholdingActions!.length !== value.boundWithholdingActions.length ||
        boundWithholdingActions!.some((frame, index) => frame !== value.boundWithholdingActions![index]))) changed = true;
    return changed ? { ...value, frames, targetStart, targetEnd, targetRanges,
      ...(boundWithholdingActions ? { boundWithholdingActions } : {}) } : value;
  };
  type Rows = HpsgSynsem["valence"]["instructions"];
  const selectedRows = (rows: Rows, closed?: ReadonlySet<AdviceFrame[]>): Rows => {
    if (!rows) return undefined;
    const retained: NonNullable<Rows> = [];
    for (const row of rows) {
      if (!row.frames) { retained.push(row); continue; }
      // scopedInstruction uses the condition's exact frame list to publish
      // its joint row. Once its last supporting instruction leaves, only
      // the retained Actions and their own condition still apply here.
      if (closed?.has(row.frames) && !row.coding && !row.i18n) continue;
      const frames = boundFrames(row.frames, true)!;
      if (!frames.length) continue;
      retained.push(frames.length === row.frames.length &&
        frames.every((frame, index) => frame === row.frames![index]) ? row : { ...row, frames });
    }
    return retained.length ? retained : undefined;
  };
  let unsupported: Set<AdviceFrame[]> | undefined;
  const scopedAdministrations: HpsgSynsem["cont"]["scopedAdministrations"] =
    adjunct.cont.scopedAdministrations ? [] : undefined;
  if (scopedAdministrations) for (const value of adjunct.cont.scopedAdministrations!) {
    const condition = scope(value.condition);
    if (!condition) continue;
    const instructions = condition.frames.length === value.condition.frames.length
      ? value.instructions : selectedRows(value.instructions);
    if (!condition.safety && value.instructions?.length && !instructions)
      (unsupported ??= new Set()).add(value.condition.frames);
    scopedAdministrations.push(condition === value.condition ? value : { ...value, condition, instructions });
  }
  const instructions = selectedRows(adjunct.valence.instructions, unsupported);
  const instructionCoordinations = adjunct.valence.instructionCoordinations?.filter(edge =>
    selectAdviceFrame(edge.left) && selectAdviceFrame(edge.right));
  const instructionConditionAntecedents:
    NonNullable<HpsgSynsem["valence"]["instructionConditionAntecedents"]>[number][] | undefined =
      adjunct.valence.instructionConditionAntecedents ? [] : undefined;
  if (instructionConditionAntecedents) for (const value of adjunct.valence.instructionConditionAntecedents!) {
    const condition = scope(value);
    if (condition) instructionConditionAntecedents.push(condition);
  }
  const instructionRelationMarkers:
    NonNullable<HpsgSynsem["cont"]["instructionRelationMarkers"]>[number][] | undefined =
      adjunct.cont.instructionRelationMarkers ? [] : undefined;
  if (instructionRelationMarkers) for (const marker of adjunct.cont.instructionRelationMarkers!) {
    let scopedThen = false;
    if (marker.kind === AdviceRelation.Then && marker.implicit) {
      for (const condition of adjunct.valence.instructionConditionAntecedents ?? []) {
        if (condition.sourceStart <= marker.sourceRange.start && marker.sourceRange.end <= condition.sourceEnd &&
            condition.sourceEnd <= condition.targetStart) { scopedThen = true; break; }
      }
    }
    if (!scopedThen) instructionRelationMarkers.push(marker);
  }
  const instructionRelations: NonNullable<HpsgSynsem["cont"]["instructionRelations"]>[number][] | undefined =
    adjunct.cont.instructionRelations ? [] : undefined;
  if (instructionRelations) for (const relation of adjunct.cont.instructionRelations!) {
    if ((!relation.from.action || selectAdviceFrame(relation.from.action)) &&
        (!relation.to.action || selectAdviceFrame(relation.to.action))) instructionRelations.push(relation);
  }
  const eventSelections: NonNullable<HpsgSynsem["cont"]["eventSelections"]>[number][] | undefined =
    adjunct.cont.eventSelections ? [] : undefined;
  if (eventSelections) for (const event of adjunct.cont.eventSelections!) {
    if (!event.owner || selectFrame(event.owner)) eventSelections.push(event);
  }
  return { ...adjunct, valence: { ...adjunct.valence,
    instructionActions: boundFrames(adjunct.valence.instructionActions, true),
    instructionDirectives: keepOwned(adjunct.valence.instructionDirectives),
    instructionWithholding: keepOwned(adjunct.valence.instructionWithholding),
    instructionConditionAntecedents, instructions, instructionCoordinations,
    patientInstruction: selected.length === withheld.length ? adjunct.valence.patientInstruction : undefined
  }, cont: { ...adjunct.cont, scopedAdministrations, instructionRelationMarkers, instructionRelations,
    // A target-owned Event cannot become an ownerless schedule on another dose.
    eventSelections,
    clinicalAdjunct: { ...clinical, condition: undefined, calendarDayCondition: undefined, withholding: undefined,
      conditionTarget: bounded || (unresolved && !incompatible) ? { ...pending, condition: clinical.condition,
        ...(bounded ? { durationBounded: true as const } : {}), allocationUnresolved: true } : undefined }
  } };
}

function filterMatchingAnatomicalTargets(
  targets: readonly SelectedCalendarTarget[] | undefined, synsem: HpsgSynsem
): SelectedCalendarTarget[] | undefined {
  if (!targets) return undefined;
  const out: SelectedCalendarTarget[] = [];
  for (let i = 0; i < targets.length; i++) {
    if (anatomicalCalendarTargetMatches(targets[i], synsem)) out.push(targets[i]);
  }
  return out;
}

function filterMatchingEventTargets(
  targets: readonly SelectedCalendarTarget[] | undefined, member: HpsgUtteranceMember,
  hasPair: boolean, adjunctSynsem: HpsgSynsem
): SelectedCalendarTarget[] | undefined {
  if (!targets) return undefined;
  const out: SelectedCalendarTarget[] = [];
  for (let i = 0; i < targets.length; i++) {
    if (eventCalendarTargetMatches(targets[i], member, hasPair, adjunctSynsem)) out.push(targets[i]);
  }
  return out;
}

/** A separate warning following an already selected calendar program
 * extends that same authored passage. Its own condition and opaque rows
 * travel together; no other Dose acquires a copy of the directive. */
function calendarProgramContinuation(head: HpsgSynsem, adjunct: HpsgSign): boolean {
  const previous = head.valence.patientInstruction?.sourceRange;
  if (!previous) return false;
  const s = adjunct.synsem, boundary = s.cont.clinicalAdjunct?.programBoundary;
  if (!boundary?.implicit || boundary.sourceRange.start < previous.end ||
      !head.valence.instructionWithholding?.some(member => member.frame.span.start >= previous.start &&
        member.frame.span.end <= previous.end) || s.valence.instructionWithholding?.length ||
      s.head.method || s.head.dose || s.head.schedule || s.valence.prn ||
      s.cont.clinicalAdjunct?.conditionTarget || !negativeAdjunct(adjunct)) return false;
  return s.valence.instructionActions!.every(frame => frame.force === AdviceForce.Warning &&
    frame.polarity === AdvicePolarity.Negate && frame.span.start >= boundary.sourceRange.end);
}

/** An explicit sequence marker may still be open on a postposed
 * calendar daughter. Its actual preceding hold supplies the missing
 * endpoint. Keep the same anatomical domain as the preceding scope. */
function linkedCalendarScope(value: HpsgUtterance, adjunct: HpsgSign): HpsgUtteranceAdjunct | undefined {
  const scopes = value.adjuncts, scope = scopes?.[scopes.length - 1];
  const { cont, valence } = adjunct.synsem, markers = cont.instructionRelationMarkers;
  if (!scope || scope.boundaryPending || scope.alternativeGroup || scope.to !== value.members.length - 1 ||
      markers?.length !== 1 || markers[0].implicit || markers[0].kind !== AdviceRelation.Then ||
      scope.sourceRange.end > markers[0].sourceRange.start || cont.coordinationMarker ||
      valence.instructionCondition || !valence.instructionWithholding?.length) return undefined;
  const prior = scope.synsem.valence.instructionWithholding, next = valence.instructionWithholding[0].frame;
  const last = prior?.[prior.length - 1]?.frame;
  if (!last || last.span.end !== scope.sourceRange.end || markers[0].sourceRange.end > next.span.start ||
      valence.instructionActions?.[0] !== next) return undefined;
  const actions = value.members[scope.to].synsem.valence.instructionActions;
  return actions?.[actions.length - 1] === last ? scope : undefined;
}

interface SelectedDaughter {
  operation: "scope" | "marker" | "reference";
  flags: number;
  revision: number;
  sign: HpsgSign | undefined;
}

type DaughterIndex = WeakMap<HpsgSign, WeakMap<HpsgSign, SelectedDaughter[]>>;
const selectedDaughters = new WeakMap<HpsgClauseContext, DaughterIndex>();

/** Multiple parents can request the same local deduction. Its complete
 * inputs are the two immutable signs in this context and the selection
 * flags. Keep registration, parent choice and admission outside. A
 * provider lookup, even one that declines, keeps the deduction local. */
function selectedDaughter(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  operation: SelectedDaughter["operation"], flags: number, compose: () => HpsgSign | undefined
): HpsgSign | undefined {
  if (!isNativeUnificationContext(context.deps) || !nativeDependencyOptions(context)) return compose();
  let heads = selectedDaughters.get(context);
  if (!heads) selectedDaughters.set(context, heads = new WeakMap());
  let index = heads.get(left);
  if (!index) heads.set(left, index = new WeakMap());
  const selections = index.get(right);
  const revision = providerRevision;
  if (selections) for (let i = 0; i < selections.length; i++) {
    const entry = selections[i];
    if (entry.operation === operation && entry.flags === flags && entry.revision === revision) return entry.sign;
  }
  const reads = providerReads;
  const sign = compose();
  if (reads === providerReads && revision === providerRevision) {
    const entry = { operation, flags, revision, sign };
    if (selections) selections.push(entry);
    else index.set(right, [entry]);
  }
  return sign;
}

function composeSharedAdjunct(
  head: HpsgSign, adjunct: HpsgSign, context: HpsgClauseContext, headSide: "left" | "right" = "left",
  eventTargets?: readonly SelectedCalendarTarget[], unresolved = false, incompatible = false,
  linkedCalendar = false, inherited = false, requiredHead?: "administration"
): HpsgSign | undefined {
  // An explicit empty selection or the adjunct's exact own target adds
  // no third operand. Keep those requests distinct from an implicit one.
  // A partial selection, an unresolved copy or a target supplied by another
  // occurrence still depends on that independent value.
  let selection = 0;
  if (eventTargets || adjunct.synsem.cont.clinicalAdjunct) {
    const own = eventTargets && pendingConditionalTarget(adjunct.synsem)?.conditionTarget;
    if (!eventTargets || !own || eventTargets.length &&
        (eventTargets.length !== 1 || eventTargets[0] !== own))
      return composeAdjunct(head, adjunct, context, headSide, eventTargets, unresolved, incompatible,
        linkedCalendar, inherited, requiredHead);
    selection = eventTargets.length ? 2 : 1;
  }
  const flags = Number(headSide === "right") | Number(unresolved) << 1 | Number(incompatible) << 2 |
    Number(linkedCalendar) << 3 | Number(inherited) << 4 | Number(!!requiredHead) << 5 | selection << 6;
  return selectedDaughter(context, head, adjunct, "scope", flags, () =>
    composeAdjunct(head, adjunct, context, headSide, eventTargets, unresolved, incompatible,
      linkedCalendar, inherited, requiredHead));
}

function composeAdjunct(
  head: HpsgSign, adjunct: HpsgSign, context: HpsgClauseContext, headSide: "left" | "right" = "left",
  eventTargets?: readonly SelectedCalendarTarget[], unresolved = false, incompatible = false,
  linkedCalendar = false, inherited = false, requiredHead?: "administration"
): HpsgSign | undefined {
  if (inherited) adjunct = sharedScheduleContribution(head, adjunct, context);
  const conditional = pendingConditionalTarget(adjunct.synsem);
  let targetDaughter = conditional
    ? conditionalTargetDaughter(adjunct.synsem, eventTargets ?? [], unresolved, incompatible, inherited) : adjunct.synsem;
  const actions = targetDaughter.valence.instructionActions;
  const previous = head.synsem.valence.patientInstruction;
  let composingProgramBoundary = linkedCalendar;
  // The actual source-owning calendar program preserves its authored body.
  // Other recipients inherit only its clinical restriction through their own rule.
  if (headSide === "left" && previous?.sourceRange && calendarProgramContinuation(head.synsem, adjunct)) {
    const start = previous.sourceRange.start, end = sourceRange(adjunct).end;
    targetDaughter = { ...targetDaughter, valence: { ...targetDaughter.valence,
      patientInstruction: { text: context.state.input.slice(start, end), sourceRange: { start, end } } } };
  } else if (!conditional && anatomicalCalendarTargets(adjunct)?.length &&
      actions?.length && (!previous || previous.sourceRange)) {
    const range = sourceRange(adjunct);
    let allInside = true;
    for (let i = 0; i < actions.length; i++) {
      if (range.start > actions[i].span.start || actions[i].span.end > range.end) { allInside = false; break; }
    }
    if (allInside) {
      let start = previous?.sourceRange?.start ?? Infinity;
      let end = previous?.sourceRange?.end ?? -Infinity;
      for (let i = 0; i < actions.length; i++) {
        const span = actions[i].span;
        if (span.start < start) start = span.start;
        if (span.end > end) end = span.end;
      }
      targetDaughter = Object.assign({}, targetDaughter, {
        valence: Object.assign({}, targetDaughter.valence, {
          patientInstruction: { text: context.state.input.slice(start, end), sourceRange: { start, end } }
        })
      });
      const boundary = adjunct.synsem.cont.clinicalAdjunct?.programBoundary;
      if (headSide === "left" && previous?.sourceRange && boundary &&
          previous.sourceRange.end <= boundary.sourceRange.start) {
        const nextMarkers = targetDaughter.cont.instructionRelationMarkers
          ? targetDaughter.cont.instructionRelationMarkers.concat(boundary) : [boundary];
        targetDaughter = Object.assign({}, targetDaughter, {
          cont: Object.assign({}, targetDaughter.cont, { instructionRelationMarkers: nextMarkers })
        });
        composingProgramBoundary = true;
      }
    }
  }
  const left = headSide === "left" ? head : adjunct, right = headSide === "left" ? adjunct : head;
  // The selected target daughter owns this scope operation with or without
  // an authored delimiter. Ordinary adjacency must not reuse its open target.
  const targetScope = linkedCalendar || adjunct.type === "utterance-adjunct-phrase" || Boolean(conditional) ||
    // An initial prohibition also selects its recipient through the
    // utterance. Its own weekday cannot license an administration.
    unmarkedCalendarAdjunct(adjunct);
  // Scope unifies the selected daughters directly. Apply the same
  // Clock–Event qualification as ordinary adjacency before that step.
  if (targetScope && headSide === "left" && targetDaughter === adjunct.synsem &&
      adjunct.type === "utterance-adjunct-phrase" && targetDaughter.cont.eventSelections?.length &&
      head.synsem.head.schedule?.timeOfDay?.length) {
    const qualified = fixedClockEventAdjunctSynsem(head, adjunct, context.deps);
    if (qualified) targetDaughter = qualified.synsem;
  }
  // A local procedure and its postposed weekday command may arrive
  // through an utterance adjunct. Discharge the same source delimiter
  // as the ordinary head-marker construction on these two Actions.
  if (!composingProgramBoundary && !inherited && headSide === "left" && head.span.end === adjunct.span.start &&
      head.synsem.head.method?.procedureHead && head.synsem.head.schedule?.frequency && !head.synsem.head.dose &&
      head.synsem.valence.instructionActions?.length === 1 &&
      head.synsem.valence.site?.actionOwner === head.synsem.valence.instructionActions[0] &&
      actions?.length === 1 && actions[0].predicate.semanticClass === "withhold-administration" &&
      !targetDaughter.cont.instructionRelationMarkers) {
    const markers = connectiveSigns.get(adjunct)?.synsem.cont.instructionRelationMarkers;
    if (markers?.length === 1 && markers[0].kind === AdviceRelation.Then && markers[0].implicit) {
      targetDaughter = { ...targetDaughter, cont: { ...targetDaughter.cont, instructionRelationMarkers: markers } };
      composingProgramBoundary = true;
    }
  }
  const first = headSide === "left" ? head.synsem : targetDaughter;
  const second = headSide === "left" ? targetDaughter : head.synsem;
  const list = second.cont.clinicalAdjunct?.programBoundary &&
    guardedWarningCoordination(left, right, first, second, context.deps, context.tokens);
  let unified = list ? list.synsem
    : targetScope ? unifySynsem(first, second, context.deps) : undefined;
  if (unified && composingProgramBoundary) {
    const selectedAdjunct = Object.assign({}, adjunct, { synsem: targetDaughter });
    unified = composeInstructionRelations(headSide === "left" ? head : selectedAdjunct,
      headSide === "left" ? selectedAdjunct : head, unified, unified.cont);
  }
  const selected = targetScope || list
    ? unified && clauseMother(left, right, unified, "hpsg.utterance.selected-scope")
    : combineSigns(left, right, context.deps, "hpsg.utterance.shared-adjunct",
        undefined, undefined, undefined, requiredHead);
  if (conditional && selected) {
    let executable = false;
    if (eventTargets) {
      for (let i = 0; i < eventTargets.length; i++) {
        const t = eventTargets[i];
        if (!t.durationBounded && !t.hasUnconsumedSource && !t.allocationUnresolved) { executable = true; break; }
      }
    }
    const prevClinical = selected.synsem.cont.clinicalAdjunct!;
    const clinical = Object.assign({}, prevClinical, {
      condition: targetConditions(prevClinical.condition, executable ? conditional.condition : undefined),
      calendarDayCondition: targetConditions(prevClinical.calendarDayCondition,
        executable ? conditional.calendarDayCondition : undefined)
    });
    const synsem: HpsgSynsem = Object.assign({}, selected.synsem, {
      cont: Object.assign({}, selected.synsem.cont, { clinicalAdjunct: clinical })
    });
    return Object.assign({}, selected, { synsem,
      fs: Object.assign({}, selected.fs, {
        features: Object.assign({}, selected.fs.features, { SYNSEM: synsemFeatureStructure(synsem) })
      }) });
  }
  const targets = eventTargets ?? filterMatchingAnatomicalTargets(anatomicalCalendarTargets(adjunct), head.synsem);
  return selectCalendarTargets(selected, targets);
}
/** Scope a selected calendar value without copying its authored Action. The
 * complete source daughter remains owned by the adjacent clause and adjunct. */
function inheritCalendarAdjunct(
  head: HpsgSign, adjunct: HpsgSign, targets: SelectedCalendarTarget[], context: HpsgClauseContext
): HpsgSign | undefined {
  if (!targets.length) return head;
  const modifier: HpsgSynsem = { head: {}, valence: {}, cont: { clinicalAdjunct: {
    conditionTarget: targets.length === 1 ? targets[0] : { members: targets },
    localRanges: [], evidence: adjunct.synsem.cont.clinicalAdjunct!.evidence
  } } };
  const synsem = unifySynsem(head.synsem, modifier, context.deps);
  const selected = synsem && clauseMother(head, adjunct, synsem, "hpsg.cx.utterance.anatomical-calendar-recipient");
  return selectCalendarTargets(selected, targets);
}
/** Views of the same bound Amount retain the selected calendar warning.
 * Its executable target remains on the recipient selected by the calendar. */
function shareCalendarAdvice(
  target: HpsgSynsem, source: HpsgSynsem, adjunct: HpsgSynsem, context: HpsgClauseContext
): HpsgSynsem | undefined {
  const selected = adjunct.valence.instructionActions;
  const instructions = source.valence.instructions?.filter(instruction => instruction.frames?.length &&
    instruction.frames.every(frame => (source.valence.instructionActions?.indexOf(frame) ?? -1) >= 0 &&
      selected?.some(action => action.predicate.semanticClass === "withhold-administration" &&
        selectedActionOrigin(action) === selectedActionOrigin(frame))));
  if (!instructions?.length) return target;
  const actions: AdviceFrame[] = [];
  for (const instruction of instructions) for (const frame of instruction.frames!)
    if (actions.indexOf(frame) < 0) actions.push(frame);
  if (instructions.every(instruction => (target.valence.instructions?.indexOf(instruction) ?? -1) >= 0) &&
      actions.every(action => (target.valence.instructionActions?.indexOf(action) ?? -1) >= 0)) return target;
  const composed = unifySynsem(target, { head: {}, valence: { instructions, instructionActions: actions }, cont: {} }, context.deps);
  if (!composed) return undefined;
  // This view shares only already closed Actions and rows. Its existing target
  // and temporal features retain their selected scope and object identities.
  return Object.assign({}, target, {
    valence: Object.assign({}, target.valence, {
      instructions: composed.valence.instructions,
      instructionActions: composed.valence.instructionActions
    })
  });
}
function selectCalendarTargets(
  selected: HpsgSign | undefined, targets: readonly SelectedCalendarTarget[] | undefined
): HpsgSign | undefined {
  if (!selected || !targets?.length) return selected;
  const clinical = selected.synsem.cont.clinicalAdjunct!;
  let excludedWeekdays = clinical.excludedWeekdays, excludedDates = clinical.excludedDates;
  for (const target of targets) {
    if (target.excludedWeekdays?.length)
      excludedWeekdays = [...new Set([...(excludedWeekdays ?? []), ...target.excludedWeekdays])];
    if (target.excludedDates?.length)
      excludedDates = [...new Set([...(excludedDates ?? []), ...target.excludedDates])];
  }
  const bound = { ...clinical, excludedWeekdays, excludedDates };
  const schedule = selectCalendarRestriction(selected.synsem.head.schedule, bound,
    selected.synsem.valence.temporal?.constraints);
  const synsem: HpsgSynsem = { ...selected.synsem,
    head: schedule === selected.synsem.head.schedule ? selected.synsem.head : { ...selected.synsem.head, schedule },
    cont: { ...selected.synsem.cont, clinicalAdjunct: bound } };
  return { ...selected, synsem,
    fs: { ...selected.fs, features: { ...selected.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}
/** The same postposed weekday restriction can enter through a marked
 * adjunct or a local sequence. A marked daughter already anchored to
 * its own timed procedure does not become advice for an earlier Site. */
export function ownsProcedureWeekdays(s: HpsgSynsem, scope?: HpsgUtteranceAdjunct): boolean {
  const t = s.cont.clinicalAdjunct?.conditionTarget;
  if (!t?.excludedWeekdays?.length || t.members || t.durationBounded || t.hasUnconsumedSource ||
      t.excludedDates || t.site || t.dose || t.when || t.clockRanges || t.timeOfDay || t.quantifier ||
      t.offset !== undefined || t.offsetMin !== undefined || t.offsetMax !== undefined ||
      t.sourceActionRanges?.length !== 1 || s.head.dose || !s.head.method?.procedureHead ||
      !s.head.schedule?.frequency || s.valence.instructionActions?.length !== 2) return false;
  const [action, hold] = s.valence.instructionActions, range = t.sourceActionRanges[0];
  if (s.valence.site?.actionOwner !== action || !selectedActionOwnsMethod(action, s.head.method) ||
      hold.predicate.semanticClass !== "withhold-administration" || hold.span.start !== range.start ||
      hold.span.end !== range.end) return false;
  // With no delimiter the selected withholding daughter itself
  // witnesses the dependency. Never synthesize a punctuation link.
  if (!scope) return s.cont.clinicalAdjunct?.withholding?.frames[0] === hold ||
    !!s.valence.instructionWithholding?.some(h => h.frame === hold) ||
    !!s.cont.instructionRelations?.some(r => r.kind === AdviceRelation.Then &&
    r.implicit && r.from.action === action && r.to.action === hold);
  const v = scope.synsem.valence;
  if (scope.from !== scope.to || scope.alternativeGroup || scope.boundaryPending ||
      action.span.end > scope.sourceRange.start || scope.sourceRange.start > range.start ||
      range.end > scope.sourceRange.end || v.instructionActions?.length !== 1 || v.instructionActions[0] !== hold)
    return false;
  const w = scope.synsem.cont.clinicalAdjunct?.withholding;
  return t.condition ? w?.frames.length === 1 && w.frames[0] === hold :
    v.instructionWithholding?.length === 1 && v.instructionWithholding[0].frame === hold;
}

/** A dated, postposed withholding command can select a procedure
 * with its own cadence even when that procedure has no quantity.
 * Keep the antecedent on its authored days. A clause-wide condition
 * would also affect every unmentioned occurrence. */
function closeProcedureCalendar(value: HpsgUtterance): HpsgUtterance {
  if (value.pending || value.members.length < 2) return value;
  const index = value.members.length - 1, item = value.members[index], s = item.synsem;
  const c = s.cont.clinicalAdjunct, t = c?.conditionTarget;
  if (!t || !c || c.excludedWeekdays || c.excludedDates || c.unresolved || c.calendarDayCondition ||
      t.condition || t.allocationUnresolved || item.choice || item.allowance ||
      !ownsProcedureWeekdays(s) && !value.adjuncts?.some(scope => scope.from === index && ownsProcedureWeekdays(s, scope)) ||
      !value.links.some(l => l.to === index && l.kind === "sequence" && l.phaseBoundary &&
        !l.implicit && !l.condition && l.cadenceDonor === undefined && !l.recipientDomain)) return value;
  const members = value.members.slice();
  if (c.condition) {
    if (c.withholding?.frames.length !== 1 || c.withholding.frames[0] !== s.valence.instructionActions![1]) return value;
    members[index] = changedMember(item, { ...s, cont: { ...s.cont, clinicalAdjunct: {
      ...c, condition: undefined, conditionTarget: { ...t, condition: c.condition, allocationUnresolved: true }
    } } });
  } else {
    const bound = selectCalendarTargets(memberSigns.get(item), [t]);
    if (!bound) return value;
    members[index] = changedMember(item, bound.synsem, bound);
  }
  return { ...value, members };
}

/** Retain an unslotted weekday position after all selected daughters
 * have closed. The supplied clinic timetable can identify that position.
 * A measured calendar target continues to use its actual Dose below. */
function closeAlternativeCalendar(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (!value.pending && (value.members.length === 1 || value.members[value.members.length - 1]?.choice)) {
    let selected: HpsgUtteranceMember[] | undefined;
    for (let i = 0; i < value.members.length; i++) {
      const item = value.members[i], clinical = item.synsem.cont.clinicalAdjunct;
      const target = clinical?.conditionTarget;
      if (!target || !clinical || !deferredWeekdayTarget(item, target) || clinical.condition ||
          clinical.calendarDayCondition || clinical.unresolved || target.sourceActionRanges?.length !== 1 ||
          !item.synsem.valence.instructionActions?.some(frame =>
            frame.span.start === target.sourceActionRanges![0].start && frame.span.end === target.sourceActionRanges![0].end))
        continue;
      selected ??= value.members.slice();
      // A quantified pair covers both daily occurrences without inventing
      // either clock. An individual position still needs an explicit grid.
      if (target.quantifier === "both") {
        const bound = selectCalendarTargets(memberSigns.get(item), [target]);
        if (bound) selected[i] = changedMember(item, bound.synsem, bound);
      } else {
        selected[i] = changedMember(item, { ...item.synsem, cont: { ...item.synsem.cont,
          clinicalAdjunct: { ...clinical, conditionTarget: { ...target, allocationUnresolved: true } } } });
      }
    }
    if (selected) value = { ...value, members: selected };
  }
  const first = value.members[0], choice = first?.choice;
  if (!choice || value.pending || value.members.length < 2 ||
      !first.synsem.cont.clinicalAdjunct?.conditionTarget?.dose &&
      !value.members[value.members.length - 1].synsem.cont.clinicalAdjunct?.conditionTarget?.dose) return value;
  let owner: HpsgUtteranceMember | undefined, target: SelectedCalendarTarget | undefined;
  const branches = new Set<string>();
  for (const item of value.members) {
    const current = item.choice, synsem = item.synsem, dose = synsem.head.dose;
    if (!current || current.groupId !== choice.groupId || current.nested || branches.has(current.branchId) ||
        item.phase !== first.phase || item.allowance || item.daughters?.length || !dose ||
        dose.attachmentClass === "procedure" || synsem.head.schedule?.attachmentClass === "procedure" ||
        synsem.cont.condition || synsem.cont.guard) return value;
    branches.add(current.branchId);
    const clinical = synsem.cont.clinicalAdjunct, candidate = clinical?.conditionTarget;
    if (!candidate) continue;
    if (clinical?.condition || clinical?.unresolved || clinical?.calendarDayCondition ||
        !candidate.dose || candidate.condition || candidate.hasUnconsumedSource ||
        candidate.durationBounded || candidate.allocationUnresolved ||
        !(candidate.excludedWeekdays?.length || candidate.excludedDates?.length) ||
        candidate.sourceActionRanges?.length !== 1 ||
        !selectedMedicationCalendarTarget(candidate, synsem, true)) return value;
    if (target && !equalStructuredValues(target, candidate)) return value;
    owner = item;
    target = candidate;
  }
  if (!owner || !target?.dose) return value;
  const warning = target.sourceActionRanges![0];
  const start = doseSource(memberSigns.get(first)!), last = value.members[value.members.length - 1];
  const end = doseSource(memberSigns.get(last)!);
  if (!(start && warning.end <= start.start || end && end.end <= warning.start)) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (let i = 0; i < value.members.length; i++) {
    const item = value.members[i];
    if (!item.synsem.head.schedule || sameScalarTargetDose(target.dose, item.synsem.head.dose!) !== true) continue;
    const original = memberSigns.get(item)!;
    const selected = item.synsem.cont.clinicalAdjunct?.conditionTarget
      ? selectCalendarTargets(original, [target])
      : inheritCalendarAdjunct(original, memberSigns.get(owner)!, [target], context);
    if (!selected || !closed(selected)) return value;
    members ??= value.members.slice();
    members[i] = changedMember(item, selected.synsem, { ...original, evidence: selected.evidence });
  }
  return members ? { ...value, members } : value;
}

function hasSiteCode(site: HpsgAdministrationTargetFeature): site is HpsgAdministrationTargetFeature & { coding: BodySiteCode } {
  return Boolean(site.coding?.code);
}
function selectsAnatomicalSite(target: CanonicalSiteExpr, member: HpsgAdministrationTargetFeature): boolean {
  return hasSiteCode(member) && bodySiteSelectionIncludes(target, member);
}
/** Only a complete selected anatomical calendar adjunct can refine a recipient.
 * Other nominal qualifiers keep their existing, unresolved binding owner. */
function anatomicalCalendarTargets(sign: HpsgSign): readonly SelectedCalendarTarget[] | undefined {
  const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
  if (!target) return undefined;
  const targets = target.members ?? [target];
  return targets.length && targets.every(target => completeAnatomicalTarget(target) &&
    (target.excludedWeekdays?.length || target.excludedDates?.length)) ? targets : undefined;
}
function completeAnatomicalTarget(target: SelectedCalendarTarget): boolean {
  return !!target.site && !target.hasUnconsumedSource &&
    !target.durationBounded && !target.allocationUnresolved && !target.members &&
    !(target.dose && (target.dose.range || target.dose.comparator || target.dose.defaulted || !target.dose.unit)) &&
    !target.when?.length && !target.timeOfDay?.length && !target.clockRanges?.length &&
    target.offset === undefined && target.offsetMin === undefined && target.offsetMax === undefined &&
    !target.condition;
}
/** A marked withholding condition can select a paired Site across implicit
 * punctuation. The Site counts anatomical recipients, not Clock positions. */
function pairedConditionalSite(sign: HpsgSign): SelectedCalendarTarget | undefined {
  if (sign.type !== "utterance-adjunct-phrase") return undefined;
  const target = pendingConditionalTarget(sign.synsem)?.conditionTarget;
  return target?.site?.administrationTargetCount === 2 && !target.quantifier &&
    completeAnatomicalTarget(target) ? target : undefined;
}
function anatomicalCalendarTargetMatches(target: SelectedCalendarTarget, recipient: HpsgSynsem): boolean {
  const site = recipient.valence.site, dose = recipient.head.dose;
  if (!site || !selectsAnatomicalSite(target.site!, site)) return false;
  if (!target.dose) return true;
  if (!dose) return false;
  // An authored amount restricts the selected anatomy, never just its unit.
  return target.dose.value === undefined ? target.dose.unit === dose.unit
    : sameScalarTargetDose(target.dose, dose) === true;
}

type SelectedCalendarTarget = NonNullable<NonNullable<HpsgSynsem["cont"]["clinicalAdjunct"]>["conditionTarget"]>;

/** Complete selected event/quantifier nominals refine calendar members, not source text. */
function eventCalendarTargets(sign: HpsgSign): readonly SelectedCalendarTarget[] | undefined {
  const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
  if (!target) return undefined;
  const targets = target.members ?? [target];
  return targets.length && targets.every(value => !value.members &&
    !value.hasUnconsumedSource && !value.durationBounded && !value.allocationUnresolved && !value.condition &&
    (value.excludedWeekdays?.length || value.excludedDates?.length) &&
    (value.quantifier === "both" && !value.when?.length && !value.timeOfDay?.length && !value.clockRanges?.length ||
      !value.quantifier && (value.when?.length || value.timeOfDay?.length || value.clockRanges?.length ||
        selectedMedicationCalendarTarget(value, sign.synsem))))
    ? targets : undefined;
}

/** A closed negative with its own calendar can precede a separate administration. */
function frontedCalendarWarning(sign: HpsgSign): boolean {
  return Boolean(sign.synsem.valence.instructionWithholding?.length) &&
    terminalInstruction(sign) && unmarkedCalendarAdjunct(sign);
}

/** A complete withholding clause can select its adjacent administration without
 * punctuation. The current Action must own the whole selected source envelope. */
function unmarkedCalendarAdjunct(sign: HpsgSign): boolean {
  const s = sign.synsem, targets = eventCalendarTargets(sign), clinical = s.cont.clinicalAdjunct;
  if (!closed(sign) || s.cont.utterance || s.head.method || s.head.dose || s.head.schedule ||
      s.valence.prn || s.cont.guard || s.cont.condition || clinical?.condition ||
      clinical?.calendarDayCondition || clinical?.unresolved) return false;
  const actions = s.valence.instructionActions;
  if (!actions || actions.length !== 1) return false;
  const action = actions[0], range = sourceRange(sign);
  if (action.span.start !== range.start || action.span.end !== range.end) return false;
  if (!targets) {
    // A selected Calendar choice is complete advice, not an executable set of
    // excluded days. Its actual Time and weekday daughters can still accompany
    // the preceding administration without manufacturing a punctuation link.
    const daughters = s.valence.instructionWithholding;
    const occurrences = selectedActionOccurrences(actions);
    if (clinical || daughters?.length !== 1 || !daughters[0].adviceOnly ||
        occurrences.current(daughters[0].frame) !== action) return false;
    return Boolean(selectedActionWeekdayTime(action, s.valence.temporal?.constraints, occurrences));
  }
  return Boolean(s.valence.instructionWithholding?.some(daughter =>
    !daughter.adviceOnly && selectedActionOrigin(daughter.frame) === selectedActionOrigin(action))) &&
    targets.every(target => target.sourceActionRanges?.some(source =>
      source.start === action.span.start && source.end === action.span.end));
}

/** A singular daypart nominal selects a unique stated Clock, even after its
 * administration has been partitioned. Keep the original daughter as proof. */
function uniqueTargetClock(target: SelectedCalendarTarget, member: HpsgUtteranceMember): string | undefined {
  let selected: string | undefined;
  for (const daughter of member.synsem.valence.temporal?.clocks ?? []) {
    if (daughter.selectedScope !== "administration") continue;
    for (const clock of daughter.values) if (targetSelectsClock(target, clock)) {
      if (selected !== undefined && selected !== clock) return undefined;
      selected = clock;
    }
  }
  return selected;
}

/** A complete coordinated nominal can select one Clock domain of this actual
 * Amount. Keep its original daughters on the adjunct; do not merge other heads. */
function selectedClockTargetDomains(
  value: HpsgUtterance, target: SelectedCalendarTarget
): readonly SelectedCalendarTarget[] {
  const selectors = target.members, fallback = selectors ?? [target];
  if (value.members.length !== 1 || value.members[0].choice || target.quantifier !== "both" ||
      selectors?.length !== 2 || target.timeOfDay?.length !== 2 ||
      !target.sourceActionRanges?.length) return fallback;
  const [first, second] = selectors;
  const { timeOfDay: firstClock, ...firstMeaning } = first;
  const { timeOfDay: secondClock, ...secondMeaning } = second;
  if (firstClock?.length !== 1 || secondClock?.length !== 1 || firstClock[0] === secondClock[0] ||
      first.members || first.quantifier || first.hasUnconsumedSource || first.durationBounded ||
      first.allocationUnresolved || first.condition ||
      !equalStructuredValues(firstMeaning, secondMeaning) ||
      !equalStructuredValues(first.sourceActionRanges, target.sourceActionRanges) ||
      !target.timeOfDay.every(clock => firstClock[0] === clock || secondClock[0] === clock)) return fallback;
  const item = value.members[0], schedule = item.synsem.head.schedule;
  if (!schedule?.timeOfDay || !target.timeOfDay.every(clock => schedule.timeOfDay!.indexOf(clock) >= 0 &&
      item.synsem.valence.temporal?.clocks?.some(daughter => daughter.selectedScope === "administration" &&
        daughter.values.indexOf(clock) >= 0 && daughter.arguments?.some(argument =>
          argument.role === AdviceArgumentRole.Time && argument.normalized === clock)))) return fallback;
  const selected = { ...first, timeOfDay: target.timeOfDay };
  return eventCalendarTargetMatches(selected, item, false, undefined,
    { ...schedule, timeOfDay: target.timeOfDay }) ? [selected] : fallback;
}

/** Only a complete, fixed daily cadence can be divided among its positions. */
function countedDailyPositions(
  schedule: HpsgScheduleFeature,
  positions = (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0)
): boolean {
  return schedule.frequency === positions &&
    schedule.period === 1 && schedule.periodUnit === FhirPeriodUnit.Day &&
    schedule.frequencyMax === undefined && !schedule.frequencyWithinDay && schedule.periodMax === undefined;
}

/** Selected temporal daughters license separate positions through their actual
 * common administration owner and consumed conjunction. Their native values
 * remain unchanged; this proof is shared by target partition and phase closure. */
function selectedCoordinatedTimePositions(item: HpsgUtteranceMember, calendar = false): HpsgScheduleFeature[] | undefined {
  const { schedule, dose } = item.synsem.head, temporal = item.synsem.valence.temporal;
  if (!schedule?.timeOfDay?.length || !temporal || !calendar && !temporal.coordinationRanges?.length ||
      schedule.eventAlternatives?.length || schedule.activityTiming?.length || schedule.clockWindow ||
      schedule.eventWindow || schedule.offset !== undefined || schedule.offsetMin !== undefined ||
      schedule.offsetMax !== undefined) return undefined;
  const occurrences = selectedActionOccurrences(item.synsem.valence.instructionActions ?? []);
  const binding = dose?.actionBinding;
  const owner = binding && occurrences.current(binding.administration ?? binding.frame);
  if (!owner) return undefined;
  // A direct temporal daughter has administration scope even without a
  // local Action argument. A calendar can distinguish it only in a complete
  // domain with one selected administration and an exact daily count.
  const direct = calendar && item.synsem.valence.instructionActions?.length === 1 &&
    !binding?.preparation && !item.choice && schedule.when?.length && countedDailyPositions(schedule);
  if (!temporal.coordinationRanges?.length && !direct) return undefined;
  const eventSources: TextRange[] = [], clockSources: TextRange[] = [];
  for (const when of schedule.when ?? []) {
    let source: TextRange | undefined;
    for (const anchor of temporal.eventAnchors ?? []) {
      if (anchor.event !== when) continue;
      if (direct && anchor.selectedScope === "administration" && (!anchor.owner || occurrences.current(anchor.owner) === owner)) {
        if (source && source !== anchor.sourceRange) return undefined;
        source = anchor.sourceRange;
      }
      for (const event of item.synsem.cont.eventSelections ?? []) {
        if (event.representation !== "schedule" || !event.owner ||
            occurrences.current(event.owner) !== owner || event.administration !== anchor.administration ||
            !event.timing?.anchors?.some(value => value.event === when && value.sourceRange === anchor.sourceRange))
          continue;
        if (source && source !== anchor.sourceRange) return undefined;
        source = anchor.sourceRange;
      }
    }
    if (!source) return undefined;
    eventSources.push(source);
  }
  for (const clock of schedule.timeOfDay) {
    let source: TextRange | undefined;
    for (const daughter of temporal.clocks ?? []) {
      if (daughter.selectedScope !== "administration" ||
          (daughter.owner ? occurrences.current(daughter.owner) !== owner : !direct) ||
          daughter.values.indexOf(clock) < 0 ||
          !daughter.arguments?.some(argument => argument.role === AdviceArgumentRole.Time &&
            argument.normalized === clock)) continue;
      if (source && source !== daughter.sourceRange) return undefined;
      source = daughter.sourceRange;
    }
    if (!source) return undefined;
    clockSources.push(source);
  }
  for (const event of eventSources) for (const clock of clockSources) {
    let separated = false;
    for (const coordinator of temporal.coordinationRanges ?? []) {
      if (direct && (coordinator.implicit || coordinator.coordination !== "conjunction")) continue;
      if (event.end <= coordinator.start && coordinator.end <= clock.start ||
          clock.end <= coordinator.start && coordinator.end <= event.start) { separated = true; break; }
    }
    // In a coordinated Event phrase the Clock can already realize one
    // daypart. The other selected Event remains a position in its own right.
    if (!separated && direct && eventSources.length === 1 && clockSources.length === 1) {
      for (const selection of item.synsem.cont.eventSelections ?? []) {
        const anchors = selection.timing?.anchors;
        if (selection.representation !== "schedule" || selection.coordination !== "conjunction" ||
            !selection.owner || occurrences.current(selection.owner) !== owner || anchors?.length !== 2 ||
            !anchors.some(a => a.sourceRange === event)) continue;
        const other = anchors[0].sourceRange === event ? anchors[1] : anchors[0];
        const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(other.event);
        if (range && clockHourInRange(Number(schedule.timeOfDay[0].slice(0, 2)), range)) {
          separated = true;
          break;
        }
      }
    }
    if (!separated) return undefined;
  }
  // Pure Clock coordination carries the same selected source separator. A
  // shared source range or an unclosed pair cannot be counted as two points.
  if (!eventSources.length) for (let index = 0; index < clockSources.length; index++) {
    for (let next = index + 1; next < clockSources.length; next++) {
      const before = clockSources[index], after = clockSources[next];
      let separated = false;
      for (const coordinator of temporal.coordinationRanges ?? []) {
        if (before.end <= coordinator.start && coordinator.end <= after.start ||
            after.end <= coordinator.start && coordinator.end <= before.start) { separated = true; break; }
      }
      if (!separated) return undefined;
    }
  }
  const { when, timeOfDay, ...shared } = schedule;
  const candidates: HpsgScheduleFeature[] = [];
  // Preserve authored position order across the two temporal domains.
  let clock = 0;
  for (let index = 0; index < eventSources.length; index++) {
    while (direct && clock < clockSources.length && clockSources[clock].start < eventSources[index].start)
      candidates.push({ ...shared, timeOfDay: [timeOfDay[clock++]] });
    candidates.push({ ...shared, when: [when![index]] });
  }
  for (; clock < clockSources.length; clock++) candidates.push({ ...shared, timeOfDay: [timeOfDay[clock]] });
  return candidates.length > 1 ? candidates : undefined;
}
/** A target may distinguish an Event occurrence from an independently
 * coordinated Clock. A qualifying Clock has no separate conjunction proof. */
function coordinatedEventClockPositions(
  item: HpsgUtteranceMember, targets: readonly SelectedCalendarTarget[]
): HpsgScheduleFeature[] | undefined {
  const schedule = item.synsem.head.schedule;
  if (!schedule?.when?.length || !schedule.timeOfDay?.length) return undefined;
  const candidates = selectedCoordinatedTimePositions(item, true);
  if (!candidates) return undefined;
  const positions = groupCalendarPositions(item, targets, candidates);
  return positions.length > 1 ? positions : undefined;
}

/** A guard partitions occurrences by which targets actually select them.
 * Determine each share before assigning its frequency. */
function groupCalendarPositions(
  item: HpsgUtteranceMember, targets: readonly SelectedCalendarTarget[], candidates: HpsgScheduleFeature[]
): HpsgScheduleFeature[] {
  const positions: HpsgScheduleFeature[] = [], matches: boolean[][] = [];
  for (const candidate of candidates) {
    const matching = targets.map(target => eventCalendarTargetMatches(target, item, false, undefined, candidate));
    const index = matches.findIndex(values => values.every((value, position) => value === matching[position]));
    if (index < 0) { positions.push(candidate); matches.push(matching); }
    else {
      const prior = positions[index];
      if (candidate.when) prior.when = [...prior.when ?? [], ...candidate.when];
      if (candidate.timeOfDay) prior.timeOfDay = [...prior.timeOfDay ?? [], ...candidate.timeOfDay];
    }
  }
  return positions;
}

/** A selective attachment separates independently selected positions from
 * a choice. The daily cadence counts those positions and any one branch.
 * Prove their ownership and that equation before projecting either side. */
function splitEventCadence(source: HpsgSynsem, event: HpsgEventSelection): boolean {
  const schedule = source.head.schedule, binding = source.head.dose?.actionBinding;
  const clocks = schedule?.timeOfDay ?? [], fixed = schedule?.when ?? [], options = schedule?.eventAlternatives;
  const positions = clocks.length + fixed.length;
  if (!binding || !event.owner || event.owner !== (binding.administration ?? binding.frame) ||
      (source.valence.instructionActions?.indexOf(event.owner) ?? -1) < 0 ||
      !schedule || !positions || !options?.length || !schedule.frequency ||
      schedule.period !== 1 || schedule.periodUnit !== FhirPeriodUnit.Day ||
      schedule.frequencyMax !== undefined || schedule.periodMax !== undefined || schedule.frequencyWithinDay ||
      schedule.activityTiming?.length || schedule.clockWindow || schedule.eventWindow)
    return false;
  const actual = source.valence.temporal?.clocks ?? [];
  for (let index = 0; index < fixed.length; index++) {
    const value = fixed[index];
    if (fixed.indexOf(value) !== index || !source.cont.eventSelections?.some(other =>
        other !== event && other.representation === "schedule" && other.owner === event.owner &&
        other.timing?.anchors?.some(anchor => anchor.event === value))) return false;
  }
  for (let index = 0; index < clocks.length; index++) {
    const value = clocks[index];
    if (clocks.indexOf(value) !== index || !actual.some(clock => clock.selectedScope === "administration" &&
        (!clock.owner || clock.owner === event.owner) && clock.values.indexOf(value) >= 0)) return false;
  }
  for (const option of options) {
    const events = option.when;
    if (!events?.length || option.count !== undefined || events.length + positions !== schedule.frequency)
      return false;
    for (let index = 0; index < events.length; index++) {
      const value = events[index];
      if (events.indexOf(value) !== index || fixed.indexOf(value) >= 0 || !closedMealEvent(value) ||
          !event.timing?.anchors?.some(anchor => anchor.event === value)) return false;
    }
  }
  return true;
}

/** An unannotated provisional weekday argument may span the selected
 * final Time and its weekday list. Only the actual daughters discharge it. */
function selectedProcedureCalendar(
  item: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgUtteranceMember {
  const synsem = item.synsem, method = synsem.head.method;
  if (!method?.procedureHead || synsem.head.dose || method.headClass !== "administration" ||
      !synsem.head.schedule?.dayOfWeek?.length || synsem.valence.instructionActions?.length !== 1 ||
      memberSigns.get(item)?.span.start !== 0) return item;
  const action = synsem.valence.instructionActions[0], temporal = synsem.valence.temporal;
  const constraints = temporal?.constraints;
  if (!constraints?.length || !selectedActionOwnsMethod(action, method)) return item;
  const removed: AdviceArgument[] = [];
  for (const arg of action.args) {
    const span = arg.span;
    if (!span || arg.role !== AdviceArgumentRole.Time || arg.coding || arg.codings?.length || arg.conceptId ||
        arg.i18n || arg.quantity || arg.components?.length) continue;
    if (arg.relation === AdviceRelation.On && constraints.some(day => day.selectedScope === "administration" &&
        day.value.dayOfWeek?.length && day.value.sourceRanges?.some(range =>
          range.start === span.start && range.end === span.end))) {
      removed.push(arg);
      continue;
    }
    const event = synsem.cont.eventSelections?.find(candidate => candidate.representation === "schedule" &&
      candidate.owner && selectedActionOrigin(candidate.owner) === selectedActionOrigin(action) &&
      candidate.timing?.arguments.some(value => value.span?.start === span.start &&
        value.span.end === candidate.source.end && value.relation === arg.relation));
    if (!event || span.end <= event.source.end) continue;
    let end = event.source.end;
    for (const day of constraints) {
      if (day.selectedScope !== "administration" || !day.value.dayOfWeek?.length ||
          day.sourceRange.start < event.source.end || day.sourceRange.end > span.end) continue;
      end = Math.max(end, day.sourceRange.end);
    }
    if (end !== span.end) continue;
    let complete = true;
    for (const token of memberSigns.get(item)!.tokens) {
      if (token.sourceStart < event.source.end || token.sourceEnd > end) continue;
      if (!constraints.some(day => day.selectedScope === "administration" && day.value.dayOfWeek?.length &&
          day.sourceRange.start <= token.sourceStart && token.sourceEnd <= day.sourceRange.end) &&
          coordinationConnectorKind(normalizeTokenLower(token)) !== "conjunction") { complete = false; break; }
    }
    if (complete) removed.push(arg);
  }
  if (!removed.length) return item;
  let frame = selectActionArguments(action, removed);
  if (frame.relation && removed.some(argument => argument.relation === frame.relation) &&
      !frame.args.some(argument => argument.relation === frame.relation))
    frame = preserveSelectedActionOrigin(frame, { ...frame, relation: undefined });
  return changedMember(item, publishSelectedActionOccurrences(synsem, method, [frame]));
}

/** Partition selected Time daughters; the existing helper retains their allowance. */
function refineEventCalendarMembers(
  value: HpsgUtterance, context: HpsgClauseContext, targets?: readonly SelectedCalendarTarget[], adjustment?: HpsgUtteranceMember,
  inherited?: ReadonlySet<HpsgUtteranceMember>
): HpsgUtterance {
  const members: HpsgUtteranceMember[] = [], first: number[] = [], last: number[] = [];
  const links: HpsgUtteranceLink[] = [];
  let changed = false;
  for (let item of value.members) {
    first.push(members.length);
    if (inherited && !inherited.has(item)) {
      members.push(item); last.push(members.length - 1); continue;
    }
    const schedule = item.synsem.head.schedule;
    const adjustmentSchedule = adjustment?.synsem.head.schedule;
    const adjustmentChoice = !adjustment || item.phase === value.members[value.members.length - 1].phase &&
      Boolean(adjustment.synsem.head.dose && item.synsem.head.dose &&
        adjustment.synsem.head.dose.unit === item.synsem.head.dose.unit &&
        administrationHeadCompatible(adjustment.synsem, item.synsem) &&
        adjustmentSchedule?.when?.length === 1 && !adjustmentSchedule.timeOfDay?.length &&
        (schedule?.when?.some(value => value === adjustmentSchedule.when![0]) ||
          schedule?.eventAlternatives?.some(option => option.when?.some(event => event === adjustmentSchedule.when![0]))));
    const event = adjustmentChoice && schedule?.eventAlternatives?.length && !item.choice
      ? item.synsem.cont.eventSelections?.find(selected => selected.representation === "schedule" &&
          selected.timing?.schedule.eventAlternatives === schedule.eventAlternatives) : undefined;
    const projections = event && eventAlternativeScheduleProjections(schedule!,
      item.administrationGroup ?? "administration-" + item.sourceRange.start + "-" + item.sourceRange.end);
    const split = targets?.some(target => target.when?.length && !disjointChoiceWeekdays(target, item)) &&
      (schedule?.when?.length ?? 0) > 1;
    const clocks = targets?.some(target => target.timeOfDay?.length || target.clockRanges?.length) &&
      (schedule?.timeOfDay?.length ?? 0) > 1 && schedule!.timeOfDay!.every(value =>
        item.synsem.valence.temporal?.clocks?.some(clock => clock.selectedScope === "administration" &&
          clock.values.indexOf(value) >= 0 && clock.arguments?.some(argument =>
            argument.role === AdviceArgumentRole.Time && argument.normalized === value)))
      ? schedule!.timeOfDay : undefined;
    const clockSchedules: HpsgScheduleFeature[] = [], clockTargets: boolean[][] = [];
    for (const clock of clocks ?? []) {
      const selected = { ...schedule, timeOfDay: [clock] };
      const matching = targets!.map(target => eventCalendarTargetMatches(target, item, false, undefined, selected));
      const prior = clockTargets.findIndex(values => values.every((value, index) => value === matching[index]));
      if (prior < 0) { clockTargets.push(matching); clockSchedules.push(selected); }
      else clockSchedules[prior].timeOfDay!.push(clock);
    }
    const splitClocks = clockSchedules.length > 1;
    const mixedPositions = targets && coordinatedEventClockPositions(item, targets);
    if (projections || split || splitClocks || mixedPositions) {
      changed = true;
      if (split && targets?.length === 1 && targets[0].excludedWeekdays?.length)
        item = selectedProcedureCalendar(item, context);
      const groupId = event ? eventChoiceGroup(event) : undefined;
      const partition = projections && event && splitEventCadence(item.synsem, event);
      const clockPartition = countedDailyPositions(schedule!) && (!!mixedPositions ||
        splitClocks && !schedule!.when?.length && !schedule!.eventAlternatives?.length &&
        !schedule!.activityTiming?.length && clocks!.every((clock, i) => clocks!.indexOf(clock) === i));
      for (const projection of projections ?? [{ schedule: schedule!, alternativeIndex: undefined }]) {
        const current = { ...schedule, ...projection.schedule };
        if (partition) {
          current.frequency = (current.timeOfDay?.length ?? 0) + (current.when?.length ?? 0);
          // A whole-regimen timing code cannot label a single projected share.
          delete current.timingCode;
        }
        const choice = projection.alternativeIndex === undefined ? item.choice
          : { groupId: groupId!, branchId: eventChoiceBranch(projection.alternativeIndex) };
        const parent = changedMember(item, { ...item.synsem, head: { ...item.synsem.head,
          schedule: current } }, undefined, item.phase, choice);
        const anchors = targets?.some(target => target.when?.length) && (current.when?.length ?? 0) > 1
          ? current.when : undefined;
        let positions = mixedPositions ?? (anchors ? anchors.map(when => ({ ...current, when: [when] }))
          : splitClocks ? clockSchedules.map(clock => ({ ...current, timeOfDay: clock.timeOfDay })) : [current]);
        // Direct anchors and the daughters of an Event phrase can share
        // one daily count. Keep unaffected positions together so a later
        // timing fusion cannot mistake two shares for one frequency.
        const eventPartition = anchors && !mixedPositions && !projections &&
          !current.eventAlternatives?.length && !current.activityTiming?.length &&
          !current.frequencyWithinDay && !current.eventWindow && !current.clockWindow &&
          dailyEventDomain(item.synsem, true);
        if (eventPartition) positions = groupCalendarPositions(item, targets!, positions);
        // Keep one administration identity when selective calendar targets
        // separate a named time from a Clock. Their resolved instants may
        // coincide even when there is no finite occurrence count.
        const group = item.administrationGroup ?? "administration-" + item.sourceRange.start + "-" + item.sourceRange.end;
        const allowance = positions.length > 1 && (sharedAllowance(parent, group, true, parent.allowance) ??
          (mixedPositions && clockPartition ? { groupId: group, sameAdministration: true as const } : undefined));
        let firstPosition = true;
        for (const schedule of positions) {
          if (clockPartition || (eventPartition || partition) && positions.length > 1) {
            // Only a proved partition divides the authored daily count.
            // Each sub-schedule is local to this construction.
            schedule.frequency = (schedule.timeOfDay?.length ?? 0) + (schedule.when?.length ?? 0);
            delete schedule.timingCode;
          }
          let selected = schedule === current ? parent : changedMember(parent, { ...parent.synsem,
            head: { ...parent.synsem.head, schedule } });
          if (event && schedule.when?.length &&
              (projection.alternativeIndex !== undefined || partition && item.synsem.head.schedule?.when?.length)) {
            // The complete application retains the authored source. Each
            // projected administration selects only its own Event daughters.
            const temporal = selected.synsem.valence.temporal;
            const when = schedule.when;
            const eventAnchors = temporal?.eventAnchors?.filter(anchor => when.indexOf(anchor.event) >= 0);
            const eventSelections: HpsgEventSelection[] = [];
            for (const current of selected.synsem.cont.eventSelections!) {
              if (current.representation !== "schedule" || current.owner !== event.owner ||
                  !current.timing?.anchors?.length) {
                eventSelections.push(current);
                continue;
              }
              if (!current.timing?.anchors?.some(anchor => when.indexOf(anchor.event) >= 0)) continue;
              eventSelections.push(adjustmentEventProjection(selected, current, when, context) ?? current);
            }
            const synsem: HpsgSynsem = { ...selected.synsem,
              valence: { ...selected.synsem.valence, ...(temporal ? { temporal: { ...temporal, eventAnchors } } : {}) },
              cont: { ...selected.synsem.cont, eventSelections } };
            selected = changedMember(selected, selectRetainedEventArguments(item.synsem, synsem, context));
          }
        if (allowance) selected = selectAllowance(selected, parent, allowance);
          if (members.length > first[first.length - 1]) links.push({
            from: members.length - 1, to: members.length,
            kind: firstPosition && projection.alternativeIndex && projection.alternativeIndex > 0 ? "alternative" : "coordination",
            implicit: true, sourceRange: event?.source ?? item.sourceRange
          });
          members.push(selected);
          firstPosition = false;
        }
      }
    } else members.push(item);
    last.push(members.length - 1);
  }
  if (!changed) return value;
  for (const link of value.links) links.push(movedLink(link, last[link.from], first[link.to],
    link.cadenceDonor === undefined ? undefined : last[link.cadenceDonor]));
  const adjuncts = value.adjuncts?.map(scope => movedScope(scope, first[scope.from], last[scope.to]));
  return { ...value, members, links, ...(adjuncts ? { adjuncts } : {}) };
}

/** Each named Site and Clock must independently select a unique earlier
 * administration. A local or ambiguous position does not license sharing. */
function earlierCalendarRecipient(
  value: HpsgUtterance, from: number, target: SelectedCalendarTarget
): HpsgUtteranceMember | undefined {
  let recipient: HpsgUtteranceMember | undefined;
  for (let i = 0; i < value.members.length; i++) {
    const member = value.members[i], s = member.synsem, site = s.valence.site;
    if (!site || !selectsAnatomicalSite(target.site!, site)) continue;
    const schedule = s.head.schedule;
    if (!schedule?.timeOfDay?.length || schedule.when?.length || schedule.eventAlternatives?.length) return undefined;
    if (!schedule.timeOfDay.some(clock => targetSelectsClock(target, clock))) continue;
    if (recipient || i >= from || member.choice || s.valence.prn || s.cont.guard || s.cont.condition ||
        s.cont.scopedAdministrations?.length || hasCalendarRestriction(s) || !uniqueTargetClock(target, member))
      return undefined;
    recipient = member;
  }
  return recipient;
}
/** The final adjunct can precede the join of its named recipients. Resolve
 * its selected targets before equal Times fuse. Punctuation leaves those
 * arguments open, an independent marker does not. */
function closeCalendarRecipient(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  const scopes = value.adjuncts, scope = scopes?.[scopes.length - 1];
  if (!scope?.from || scope.to !== value.members.length - 1 || scope.boundaryPending || scope.alternativeGroup)
    return value;
  const adjunct = utteranceAdjunctSigns.get(scope)!;
  const targets = eventCalendarTargets(adjunct);
  if (!targets?.length || targets.some(target => !target.site || target.site.administrationTargetCount === 2 ||
      !(target.clockRanges?.length || target.timeOfDay?.length))) return value;
  const { instructionWithholding, instructionActions } = scope.synsem.valence;
  if (instructionWithholding?.length !== 1 || instructionActions?.length !== 1 ||
      instructionWithholding[0].frame !== instructionActions[0] ||
      !value.links.some(link => link.to === scope.from && link.kind === "independent" && link.implicit))
    return value;
  // A uniquely named earlier Clock can select one member across a phase
  // boundary. Do not distribute a coordinated selector over distinct phases.
  if (value.links.some(link => link.condition || link.kind === "alternative" ||
      targets.length > 1 && link.kind === "sequence" || link.kind === "independent" && !link.implicit)) return value;
  const recipients = new Set<HpsgUtteranceMember>(), pending: SelectedCalendarTarget[] = [];
  for (const target of targets) {
    const recipient = earlierCalendarRecipient(value, scope.from, target);
    if (!recipient) continue;
    recipients.add(recipient);
    pending.push(target);
  }
  if (!pending.length) return value;
  const refined = refineEventCalendarMembers(value, context, pending, undefined, recipients);
  const adjuncts = refined.adjuncts!.slice(), last = adjuncts.length - 1;
  const members = refined.members.slice(), from = adjuncts[last].from;
  for (let i = 0; i < from; i++) {
    const item = members[i];
    const matched = filterMatchingEventTargets(pending, item, false, adjunct.synsem);
    if (!matched?.length) continue;
    const original = memberSigns.get(item)!;
    const selected = inheritCalendarAdjunct(original, adjunct, matched, context);
    if (!selected || !closed(selected)) return value;
    members[i] = changedMember(item, selected.synsem, { ...original, evidence: selected.evidence });
    if (i < adjuncts[last].from) adjuncts[last] = movedScope(adjuncts[last], i, adjuncts[last].to);
  }
  return adjuncts[last].from === from ? value : { ...refined, members, adjuncts };
}

function calendarTargetCount(item: HpsgUtteranceMember): number {
  const dose = item.synsem.head.dose, site = item.synsem.valence.site;
  return dose && (dose.allocation === "per-target" || doseUnitUsesTargetScope(dose.unit, dose.allocation))
    ? site?.coordination?.coordination === "conjunction" ? site.coordination.targets.length
      : site?.administrationTargetCount ?? 1 : 1;
}

function eventCalendarPair(value: Pick<HpsgUtterance, "members">, from: number, to: number, phase?: number): boolean {
  let independent = 0;
  const groups = new Map<string, Map<string, number>>();
  for (let index = from; index <= to; index++) {
    const item = value.members[index], schedule = item.synsem.head.schedule;
    if (phase !== undefined && item.phase !== phase || !item.synsem.head.dose) continue;
    const dose = item.synsem.head.dose, site = item.synsem.valence.site;
    const sites = calendarTargetCount(item);
    let positions = (schedule?.when?.length ?? 0) + (schedule?.timeOfDay?.length ?? 0);
    if (schedule?.eventAlternatives?.length) {
      let alternatives: number | undefined;
      for (const option of schedule.eventAlternatives) {
        const count = option.when?.length ?? 0;
        if (!count || alternatives !== undefined && alternatives !== count) return false;
        alternatives = count;
      }
      positions += alternatives ?? 0;
    }
    // A single administration with a selected pair of Clocks visits all
    // its sites at each position. The site multiplier still governs supply
    // and can itself supply the pair when there is only one position.
    if (sites > 1) {
      const clocks = item.synsem.valence.temporal?.clocks;
      const owner = dose?.actionBinding?.administration ?? dose?.actionBinding?.frame;
      const pair = sites === 2 && positions === 2 && schedule?.timeOfDay?.length === 2 &&
        schedule.timeOfDay[0] !== schedule.timeOfDay[1] && owner && site?.actionOwner === owner &&
        clocks?.length === 1 && clocks[0].selectedScope === "administration" && clocks[0].owner === owner &&
        clocks[0].values.length === 2 && schedule.timeOfDay.every(time =>
          clocks[0].values.indexOf(time) >= 0 && clocks[0].arguments?.some(argument =>
            argument.role === AdviceArgumentRole.Time && argument.normalized === time));
      if (!pair) positions *= sites;
    }
    if (!positions) return false;
    if (!item.choice) independent += positions;
    else {
      let branches = groups.get(item.choice.groupId);
      if (!branches) groups.set(item.choice.groupId, branches = new Map());
      branches.set(item.choice.branchId, (branches.get(item.choice.branchId) ?? 0) + positions);
    }
  }
  for (const branches of groups.values()) {
    let positions: number | undefined;
    for (const count of branches.values()) {
      if (positions !== undefined && positions !== count) return false;
      positions = count;
    }
    independent += positions ?? 0;
  }
  return independent === 2;
}

/** The selected negative head owns this complete directional Time. Absence of
 * executable timing keeps it separate from the bare nominal's schedule code. */
function directionalTargetEvent(
  target: SelectedCalendarTarget, adjunct: HpsgSynsem, event: HpsgEventSelection
): boolean {
  const daughter = event.daughters[0], withholding = adjunct.cont.clinicalAdjunct?.withholding;
  return event.kind === "complement" && event.daughters.length === 1 && !event.timing &&
    (daughter.relation === "before" || daughter.relation === "after") &&
    Boolean(daughter.nominal.event && target.when && target.when.indexOf(daughter.nominal.event.timing) >= 0 &&
      event.owner && withholding?.frames.some(frame =>
        selectedActionOrigin(frame) === selectedActionOrigin(event.owner!) &&
        target.sourceActionRanges?.some(range => range.start === frame.span.start && range.end === frame.span.end)));
}

/** A known conflicting Time is distinct from an unknown allocation. Every
 * actual candidate dose must supply its own closed, incompatible Event. */
function incompatibleDirectionalTarget(
  target: SelectedCalendarTarget, member: HpsgUtteranceMember, adjunct: HpsgSynsem
): boolean {
  const { dose, schedule } = member.synsem.head, binding = dose?.actionBinding;
  if (!binding || dose?.attachmentClass === "procedure" || !schedule?.when || schedule.when.length !== 1 ||
      schedule.timeOfDay?.length || schedule.activityTiming?.length || schedule.eventAlternatives?.length ||
      schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return false;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  const events = member.synsem.cont.eventSelections?.filter(event => event.representation === "schedule" &&
    event.owner && selectedActionOrigin(event.owner) === owner);
  if (!events?.length) return false;
  let found = false;
  for (const event of adjunct.cont.eventSelections ?? []) {
    if (!directionalTargetEvent(target, adjunct, event)) continue;
    found = true;
    const daughter = event.daughters[0];
    if (!events.every(selected => {
      if (selected.daughters.length !== 1 || selected.timing?.schedule.when?.length !== 1 ||
          selected.timing.schedule.when[0] !== schedule.when![0]) return false;
      const actual = selected.daughters[0], relation = actual.relation ?? actual.argumentRelation;
      return !actual.quantity && actual.nominal.event?.timing === daughter.nominal.event!.timing &&
        (relation === AdviceRelation.On || relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
        relation !== daughter.relation;
    })) return false;
  }
  return found;
}

/** The registered relation and named meal define a closed slot. Generic Meal
 * and its qualified forms may overlap any named meal and remain open here. */
function closedMealEvent(event: EventTiming) {
  for (const [relation, values] of MEAL_TIMING_BY_RELATION)
    for (const [nominal, selected] of values)
      if (nominal !== EventTiming.Meal && selected === event) return { nominal, relation };
  return undefined;
}

/** Both headed and headless doses retain the actual selected schedule Event. */
function incompatibleClosedEventTarget(reference: SelectedCalendarTarget, member: HpsgUtteranceMember): boolean {
  const { dose, schedule } = member.synsem.head;
  if (!dose || dose.attachmentClass === "procedure" || member.choice || member.daughters?.length ||
      !closed(memberSigns.get(member)!) || schedule?.when?.length !== 1 ||
      schedule.timeOfDay?.length || schedule.activityTiming?.length || schedule.eventAlternatives?.length ||
      schedule.clockWindow || schedule.eventWindow || schedule.offset !== undefined ||
      schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return false;
  const event = schedule.when[0], range = reference.clockRanges?.[0];
  const target = closedMealEvent(reference.when![0]), actual = closedMealEvent(event);
  if (range) {
    // Named dayparts are disjoint only if their registered domains do not
    // overlap. This also preserves the overlap across midnight.
    const stated = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
    if (!stated || reference.when!.indexOf(event) >= 0 ||
        clockHourInRange(stated.startHour, range) || clockHourInRange(range.startHour, stated)) return false;
  } else if (!target || !actual || target.nominal === actual.nominal && target.relation === actual.relation) return false;
  const binding = dose.actionBinding, owner = binding && selectedActionOrigin(binding.administration ?? binding.frame);
  const selected = member.synsem.cont.eventSelections?.filter(value => value.representation === "schedule" &&
    (owner ? value.owner && selectedActionOrigin(value.owner) === owner : !value.owner));
  return Boolean(selected?.length && selected.every(value => {
    if (value.kind !== "complement" || value.daughters.length !== 1 || value.coordination || value.alternativeDaughters ||
        value.timing?.schedule.when?.length !== 1 || value.timing.schedule.when[0] !== schedule.when![0] ||
        !schedule.sourceRanges?.some(range => range.start === value.source.start && range.end === value.source.end)) return false;
    const daughter = value.daughters[0];
    const relation = daughter.relation ?? daughter.argumentRelation;
    if (range) return Boolean(binding && value.owner === (binding.administration ?? binding.frame) &&
      !daughter.quantity && daughter.nominal.event?.timing === event &&
      (!relation || relation === AdviceRelation.In || relation === AdviceRelation.On));
    return !daughter.quantity && daughter.nominal.event?.timing === actual!.nominal && relation === actual!.relation;
  }));
}

/** Only the complete selected domain can discharge a known-inapplicable target.
 * Keep the original adjunct, condition and warning frames for source ownership. */
function closeIncompatibleEventTargets(value: HpsgUtterance): HpsgUtterance {
  if (value.pending) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (const scope of value.adjuncts ?? []) {
    const clinical = pendingConditionalTarget(scope.synsem), target = clinical?.conditionTarget;
    if (!clinical || !target?.when?.length || scope.alternativeGroup || scope.boundaryPending ||
        (target.clockRanges?.length ? !singleClockTargetDomain(target) || scope.synsem.cont.eventSelections?.length ||
          clinical.withholding!.frames.some(frame => frame.args.some(argument => argument.role === AdviceArgumentRole.Time))
          : target.when.length !== 1) ||
        target.members || target.site || target.dose || target.quantifier || target.hasUnconsumedSource ||
        target.durationBounded || target.allocationUnresolved || target.condition ||
        target.timeOfDay?.length || target.excludedDates?.length ||
        target.excludedWeekdays?.length || target.offset !== undefined ||
        target.offsetMin !== undefined || target.offsetMax !== undefined ||
        !target.sourceActionRanges?.length || !target.sourceActionRanges.every(range =>
          clinical.withholding!.frames.some(frame => frame.span.start === range.start && frame.span.end === range.end)) ||
        !value.members.every((member, index) => index < scope.from || index > scope.to ||
          incompatibleClosedEventTarget(target, member))) continue;
    for (let index = scope.from; index <= scope.to; index++) {
      const item = (members ?? value.members)[index], prior = item.synsem.cont.clinicalAdjunct;
      const pending = prior?.conditionTarget;
      if (!prior || !pending?.allocationUnresolved) continue;
      const { allocationUnresolved, condition, ...reference } = pending;
      if (!equalStructuredValues(reference, target) || !equalStructuredValues(condition, clinical.condition)) continue;
      members ??= value.members.slice();
      members[index] = changedMember(item, { ...item.synsem, cont: { ...item.synsem.cont,
        clinicalAdjunct: { ...prior, conditionTarget: { ...reference, condition } } } });
    }
  }
  return members ? { ...value, members } : value;
}

/** The Event names on a broad daypart are its declared Clock-domain family.
 * An additional Event qualifier or another range is a different target. */
function singleClockTargetDomain(target: SelectedCalendarTarget): boolean {
  if (target.clockRanges?.length !== 1) return false;
  if (!target.when?.length) return true;
  for (const [event, range] of DOSE_TARGET_DAYPART_CLOCK_RANGES) {
    if (!equalStructuredValues(range, target.clockRanges[0])) continue;
    const family = DOSE_TARGET_EVENT_MEMBERS.get(event);
    if (family ? equalStructuredValues(family, target.when)
      : target.when.length === 1 && target.when[0] === event) return true;
  }
  return false;
}

/** A singular daypart reference needs one compatible actual Clock recipient.
 * A complete selected Clock domain proves either no recipient or an ambiguous
 * reference. Neither case allocates this Amount to that nominal. Keep the
 * authored target, condition and advice; incomplete temporal evidence and true
 * Site/Amount allocation remain unresolved in their existing owners. */
function closeUnresolvedClockTargets(value: HpsgUtterance): HpsgUtterance {
  if (value.pending) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (const scope of value.adjuncts ?? []) {
    const clinical = pendingConditionalTarget(scope.synsem), target = clinical?.conditionTarget;
    if (!clinical || !target || scope.alternativeGroup || scope.boundaryPending ||
        !singleClockTargetDomain(target) || scope.synsem.cont.eventSelections?.length ||
        clinical.withholding!.frames.some(frame => frame.args.some(argument => argument.role === AdviceArgumentRole.Time)) ||
        target.timeOfDay?.length || target.members || target.site ||
        target.dose || target.quantifier || target.hasUnconsumedSource || target.durationBounded ||
        target.allocationUnresolved || target.condition || target.excludedDates?.length ||
        target.excludedWeekdays?.length || target.offset !== undefined ||
        target.offsetMin !== undefined || target.offsetMax !== undefined ||
        !target.sourceActionRanges?.length || !target.sourceActionRanges.every(range =>
          clinical.withholding!.frames.some(frame => frame.span.start === range.start && frame.span.end === range.end)))
      continue;
    for (let index = scope.from; index <= scope.to; index++) {
      const item = (members ?? value.members)[index], prior = item.synsem.cont.clinicalAdjunct;
      const pending = prior?.conditionTarget, schedule = item.synsem.head.schedule;
      if (!item.synsem.head.dose || item.synsem.head.dose.attachmentClass === "procedure" ||
          item.choice || !prior || !pending?.allocationUnresolved || !closed(memberSigns.get(item)!) ||
          !schedule?.timeOfDay?.length || schedule.when?.length || schedule.activityTiming?.length ||
          schedule.eventAlternatives?.length || schedule.clockWindow || schedule.eventWindow ||
          schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) continue;
      const { allocationUnresolved, condition, ...reference } = pending;
      if (!equalStructuredValues(reference, target) || !equalStructuredValues(condition, clinical.condition)) continue;
      // The schedule alone cannot prove that a missing match is incompatible.
      // Every stated Clock must retain its selected daughter and actual Time
      // argument, including when a former member supplied this recipient view.
      const clocks: string[] = [];
      for (const daughter of item.synsem.valence.temporal?.clocks ?? []) {
        if (daughter.selectedScope !== "administration") continue;
        for (const clock of daughter.values) if (schedule.timeOfDay.indexOf(clock) >= 0 &&
            clocks.indexOf(clock) < 0 && daughter.arguments?.some(argument =>
              argument.role === AdviceArgumentRole.Time && argument.normalized === clock))
          clocks.push(clock);
      }
      if (!schedule.timeOfDay.every(clock => clocks.indexOf(clock) >= 0)) continue;
      let recipients = 0;
      for (const clock of clocks) if (targetSelectsClock(target, clock)) recipients++;
      if (recipients === 1) continue;
      members ??= value.members.slice();
      members[index] = changedMember(item, { ...item.synsem, cont: { ...item.synsem.cont,
        clinicalAdjunct: { ...prior, conditionTarget: { ...reference, condition } } } });
    }
  }
  return members ? { ...value, members } : value;
}

/** Compare only complete scalar daughters using the declared unit authority.
 * Authored values and units remain on their original Amount/target carriers. */
function sameScalarTargetDose(
  target: NonNullable<SelectedCalendarTarget["dose"]>, dose: NonNullable<HpsgSynsem["head"]["dose"]>
): boolean | undefined {
  if (target.value === undefined || dose.value === undefined || !target.unit || !dose.unit ||
      target.range || target.comparator || target.defaulted || dose.range || dose.comparator && dose.comparator !== "~" ||
      dose.defaulted || dose.clinicalQuantity || dose.divisionCount !== undefined) return undefined;
  const value = convertQuantityValue(target.value, target, dose);
  if (value === null) return undefined;
  // An unqualified nominal can name the stated amount of an approximate
  // dose across compatible units. It supplies no tolerance for other values.
  if (sameConvertedQuantityValue(value, dose.value, target, dose)) return true;
  return dose.comparator ? undefined : false;
}

/** A withholding nominal names a recipient. The dose may be a lexical
 * Amount, an Object/Theme quantity, or one of the selected coordinated
 * slots in that nominal. The latter have a common source Action but need
 * not repeat every quantity in the Action's independent Amount valence. */
function completeNominalTarget(
  selected: SelectedCalendarTarget, target: SelectedCalendarTarget, frames: readonly AdviceFrame[]
): boolean {
  if (selected.members || selected.quantifier || selected.hasUnconsumedSource ||
      selected.durationBounded || selected.allocationUnresolved || selected.condition ||
      selected.excludedDates?.length || selected.excludedWeekdays?.length ||
      selected.offset !== undefined || selected.offsetMin !== undefined || selected.offsetMax !== undefined ||
      !selected.sourceActionRanges?.length) return false;
  const dose = selected.dose;
  // A single named Event can narrow a quantified dose. If that whole
  // dose is incompatible, resolving the Event clock cannot make it match.
  if (selected.when?.length && !singleClockTargetDomain(selected) &&
      (target.members || !dose || selected.when.length !== 1 || selected.timeOfDay || selected.clockRanges)) return false;
  if (dose?.range || dose?.comparator || dose?.defaulted) return false;
  if (selected.site) {
    if (target.members || !selected.site.coding?.code || selected.timeOfDay?.length ||
        selected.clockRanges?.length || selected.when?.length) return false;
  } else if (dose?.value === undefined || !dose.unit) return false;
  return selected.sourceActionRanges.every(range => frames.some(frame =>
    frame.span.start === range.start && frame.span.end === range.end && frame.args.some(argument => {
      const nominal = argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme;
      if (selected.site) return nominal || argument.role === AdviceArgumentRole.Site;
      if (nominal && target.members && target.clockRanges?.length &&
          selected.sourceActionRanges === target.sourceActionRanges) return true;
      return Boolean(argument.quantity && (argument.role === AdviceArgumentRole.Amount ||
        nominal && (argument.conceptId === "medication-dose" || argument.conceptId === "product")) &&
        argument.quantity.value === dose!.value && argument.quantity.unit === dose!.unit &&
        !argument.quantity.range && !argument.quantity.comparator);
    })));
}

/** A shared nominal retains a summary of its individual daypart qualifiers.
 * Only the paired selectors can test a recipient, never their cross product. */
function completeTargetDayparts(target: SelectedCalendarTarget): boolean {
  if (!target.members || !target.clockRanges?.length && !target.when?.length) return true;
  const ranges: { startHour: number; endHour: number }[] = [];
  const events: EventTiming[] = [];
  for (const member of target.members) {
    if (member.sourceActionRanges !== target.sourceActionRanges || !singleClockTargetDomain(member)) return false;
    ranges.push(...member.clockRanges!);
    if (member.when) events.push(...member.when);
  }
  return equalStructuredValues(ranges, target.clockRanges) && equalStructuredValues(events, target.when ?? []);
}

function incompatibleNominalTarget(target: SelectedCalendarTarget, member: HpsgUtteranceMember): boolean {
  const { dose, schedule } = member.synsem.head, source = memberSigns.get(member)!;
  if (!dose || dose.attachmentClass === "procedure" || dose.defaulted || dose.range ||
      dose.clinicalQuantity || dose.divisionCount !== undefined || member.choice || member.daughters?.length ||
      member.allowance || !closed(source) || !doseSource(source)) return false;
  if (target.site) {
    const site = member.synsem.valence.site;
    return Boolean(site && !site.coordination && hasSiteCode(site) && !dose.comparator &&
      (dose.allocation === "per-target" || doseUnitUsesTargetScope(dose.unit, dose.allocation)) &&
      disjointBodySiteSelections(target.site, site, "withholding"));
  }
  if (!target.dose || dose.comparator) return false;
  // Unknown comparison is not a contradiction. A future strength could
  // reconcile mass and volume, and an approximation supplies no tolerance.
  const sameDose = sameScalarTargetDose(target.dose, dose);
  if (sameDose === undefined) return false;
  if (!sameDose) return true;
  if ((!target.timeOfDay?.length && !target.clockRanges?.length) || !schedule?.timeOfDay?.length ||
      schedule.when?.length || schedule.activityTiming?.length || schedule.eventAlternatives?.length ||
      schedule.clockWindow || schedule.eventWindow || schedule.offset !== undefined ||
      schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return false;
  const binding = dose.actionBinding, owner = binding && selectedActionOrigin(binding.administration ?? binding.frame);
  return schedule.timeOfDay.every(clock => !targetSelectsClock(target, clock) &&
    member.synsem.valence.temporal?.clocks?.some(daughter => daughter.selectedScope === "administration" &&
      daughter.values.indexOf(clock) >= 0 &&
      (owner ? daughter.owner && selectedActionOrigin(daughter.owner) === owner : !daughter.owner) &&
      daughter.arguments?.some(argument => argument.role === AdviceArgumentRole.Time && argument.normalized === clock) &&
      schedule.sourceRanges?.some(range => range.start === daughter.sourceRange.start && range.end === daughter.sourceRange.end)));
}

/** A complete domain can close an inapplicable nominal reference without
 * allocating a share, discarding its warning, or changing an already bound guard. */
function closeIncompatibleNominalTargets(value: HpsgUtterance): HpsgUtterance {
  if (value.pending) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (const scope of value.adjuncts ?? []) {
    const clinical = pendingConditionalTarget(scope.synsem), target = clinical?.conditionTarget;
    if (!clinical || !target || scope.alternativeGroup || scope.boundaryPending ||
        target.quantifier || target.hasUnconsumedSource || target.durationBounded ||
        target.allocationUnresolved || target.condition || target.excludedDates?.length ||
        target.excludedWeekdays?.length || target.offset !== undefined ||
        target.offsetMin !== undefined || target.offsetMax !== undefined ||
        target.members && (target.dose || target.site || target.timeOfDay?.length || !completeTargetDayparts(target)))
      continue;
    const targets = target.members ?? [target];
    if (!targets.length || !targets.every(selected =>
        completeNominalTarget(selected, target, clinical.withholding!.frames))) continue;
    let complete = true;
    for (const selected of targets) {
      let bound = false;
      for (let index = scope.from; index <= scope.to; index++) {
        const item = value.members[index];
        if (!eventCalendarTargetMatches(selected, item, false, scope.synsem)) continue;
        if (!equalStructuredValues(item.synsem.cont.clinicalAdjunct?.condition, clinical.condition)) {
          complete = false; break;
        }
        bound = true;
      }
      if (!complete) break;
      if (!bound) for (let index = scope.from; index <= scope.to; index++)
        if (!incompatibleNominalTarget(selected, value.members[index])) { complete = false; break; }
      if (!complete) break;
    }
    if (!complete) continue;
    for (let index = scope.from; index <= scope.to; index++) {
      const item = (members ?? value.members)[index], prior = item.synsem.cont.clinicalAdjunct;
      const pending = prior?.conditionTarget;
      if (!prior || !pending?.allocationUnresolved) continue;
      const { allocationUnresolved, condition, ...reference } = pending;
      if (!equalStructuredValues(reference, target) || !equalStructuredValues(condition, clinical.condition)) continue;
      members ??= value.members.slice();
      members[index] = changedMember(item, { ...item.synsem, cont: { ...item.synsem.cont,
        clinicalAdjunct: { ...prior, conditionTarget: { ...reference, condition } } } });
    }
  }
  return members ? { ...value, members } : value;
}

function deferredWeekdayTarget(item: HpsgUtteranceMember, target: SelectedCalendarTarget): boolean {
  const s = item.synsem.head.schedule;
  const days = target.excludedWeekdays;
  if (!item.synsem.head.dose || !s?.frequency || s.period !== 1 || s.periodUnit !== "d" || !days?.length ||
      item.synsem.head.dose.attachmentClass === "procedure" || s.attachmentClass === "procedure" ||
      item.synsem.cont.condition || item.synsem.cont.guard || item.allowance || item.choice?.nested) return false;
  // A daily order contains each weekday. Choosing between orders requires
  // an actual shared weekday between this member and the selected hold.
  if (s.dayOfWeek?.length ? !s.dayOfWeek.some(day => days.indexOf(day) >= 0) : item.choice) return false;
  if (s.timeOfDay?.length || s.when?.length || s.eventAlternatives?.length ||
      s.activityTiming?.length || target.dose || target.site || target.hasUnconsumedSource ||
      target.durationBounded || target.members || target.condition || target.allocationUnresolved) return false;
  if (target.quantifier) return target.quantifier === "both" && countedDailyPositions(s, 2) &&
    !s.clockWindow && !s.eventWindow && !s.calendarEvents?.length && !item.synsem.valence.prn &&
    calendarTargetCount(item) === 1 &&
    !target.when?.length && !target.timeOfDay?.length && !target.clockRanges?.length && !target.excludedDates?.length;
  return !!(target.clockRanges?.length || target.timeOfDay?.length);
}

function disjointChoiceWeekdays(target: SelectedCalendarTarget, member: HpsgUtteranceMember): boolean {
  const days = member.choice && member.synsem.head.schedule?.dayOfWeek;
  return !!(days?.length && target.excludedWeekdays?.length &&
    !days.some(day => target.excludedWeekdays!.indexOf(day) >= 0));
}

function eventCalendarTargetMatches(
  target: SelectedCalendarTarget, member: HpsgUtteranceMember, pair: boolean, adjunct?: HpsgSynsem,
  schedule: HpsgScheduleFeature | undefined = member.synsem.head.schedule
): boolean {
  if (adjunct?.cont.eventSelections?.some(event => directionalTargetEvent(target, adjunct, event))) return false;
  const dose = member.synsem.head.dose, site = member.synsem.valence.site;
  if (target.hasUnconsumedSource || target.allocationUnresolved || disjointChoiceWeekdays(target, member)) return false;
  if (!dose) {
    // A calendar exclusion can select an actual scheduled administration
    // even when its Amount is absent. Site and Amount references, quantifiers
    // and procedures still require their own independently licensed targets.
    const method = member.synsem.head.method;
    if (target.dose || target.site || target.quantifier || target.condition || target.durationBounded ||
        !(target.excludedWeekdays?.length || target.excludedDates?.length) ||
        !(target.when?.length || target.timeOfDay?.length || target.clockRanges?.length) ||
        schedule?.attachmentClass !== "administration" || method?.headClass !== "administration" ||
        !member.synsem.valence.instructionActions?.some(action =>
          action.polarity !== AdvicePolarity.Negate && selectedActionOwnsMethod(action, method) &&
          (!method.procedureHead || memberSigns.get(member)?.span.start === 0 &&
            schedule.dayOfWeek?.length && target.when?.length &&
            member.synsem.cont.eventSelections?.some(event => event.representation === "schedule" &&
              event.owner && selectedActionOrigin(event.owner) === selectedActionOrigin(action) &&
              event.timing?.anchors?.some(anchor => target.when!.indexOf(anchor.event) >= 0))))) return false;
  }
  if (target.site && (!site || !selectsAnatomicalSite(target.site, site))) return false;
  // A conditional weekday is not an unconditional exclusion, nor
  // may its predicate apply to administrations on other weekdays.
  if (adjunct?.cont.clinicalAdjunct?.condition && target.excludedWeekdays?.length &&
      (!schedule?.dayOfWeek?.length ||
       !schedule.dayOfWeek.every(day => target.excludedWeekdays!.indexOf(day) >= 0))) return false;
  if (target.dose && dose) {
    // A weekday exclusion with its own recurrence must select both
    // the measured amount and the actual recipient's cadence.
    if (adjunct && target.excludedWeekdays?.length) {
      const clinical = adjunct.cont.clinicalAdjunct;
      const owner = adjunct.valence.instructionWithholding?.find(value =>
        value.target.dose === target.dose && !value.adviceOnly)?.frame ??
        clinical?.withholding?.frames.find(frame => target.sourceActionRanges?.some(range =>
          range.start === frame.span.start && range.end === frame.span.end));
      const cadence = owner?.args.find(isCadenceArgument);
      if (cadence) {
        if (!cadence.coding || !cadence.span || !schedule) return false;
        const actual = cadenceTimeArgument(schedule, cadence.span, cadence.text).coding;
        if (!actual || actual.system !== cadence.coding.system || actual.code !== cadence.coding.code) return false;
      }
    }
    const sameDose = sameScalarTargetDose(target.dose, dose);
    if (sameDose === undefined && adjunct && (target.excludedWeekdays?.length || target.excludedDates?.length) &&
        selectedMedicationCalendarTarget(target, adjunct)) return false;
    // A boundary of an inequality is not a selected scalar amount.
    if (sameDose === undefined && target.dose.value !== undefined && !target.dose.comparator &&
        dose.comparator && dose.comparator !== "~") return false;
    if (sameDose === false || sameDose === undefined && (target.dose.unit && target.dose.unit !== dose.unit ||
        target.dose.value !== undefined && target.dose.value !== dose.value ||
        target.dose.range && !equalStructuredValues(target.dose.range, dose.range))) return false;
  }
  // A general clinical hold can select an actual Amount before a cadence
  // is known. Time-qualified targets still require matching positions.
  if (!schedule) return Boolean(adjunct && pendingConditionalTarget(adjunct) &&
    !target.durationBounded && !target.condition && !target.members && target.quantifier !== "both" &&
    !target.excludedWeekdays?.length && !target.excludedDates?.length &&
    !target.timeOfDay?.length && !target.clockRanges?.length && !target.when?.length &&
    target.offset === undefined && target.offsetMin === undefined && target.offsetMax === undefined);
  if (target.quantifier === "both") return pair ||
    !!adjunct?.cont.clinicalAdjunct?.condition && deferredWeekdayTarget(member, target);
  if (target.timeOfDay?.length) return Boolean(schedule.timeOfDay?.length &&
    schedule.timeOfDay.every(clock => targetSelectsClock(target, clock)));
  const clockRange = target.clockRanges?.length && schedule.timeOfDay?.length;
  if (clockRange) {
    const selected = uniqueTargetClock(target, member);
    if (!selected || !schedule.timeOfDay!.every(clock => clock === selected)) return false;
  }
  if (!clockRange && target.clockRanges?.length && !target.when?.length) return false;
  if (!clockRange && target.when?.length && (!schedule.when?.length ||
      !schedule.when.every(event => target.when!.indexOf(event) >= 0))) return false;
  const measured = target.offset !== undefined || target.offsetMin !== undefined || target.offsetMax !== undefined;
  return !measured || target.offset === schedule.offset && target.offsetMin === schedule.offsetMin &&
    target.offsetMax === schedule.offsetMax || target.offset === undefined && schedule.offset !== undefined &&
    schedule.offsetMin === undefined && schedule.offsetMax === undefined &&
    (target.offsetMin === undefined || schedule.offset >= target.offsetMin) &&
    (target.offsetMax === undefined || schedule.offset <= target.offsetMax);
}

/** Registered paired anatomy supplies actual recipient daughters only when this
 * selected adjunct distinguishes them. An authored metric total is never split. */
function refineAnatomicalMembers(
  value: HpsgUtterance, adjunct: HpsgSign, eventTargets?: readonly SelectedCalendarTarget[]
): HpsgUtterance {
  const targets = anatomicalCalendarTargets(adjunct) ?? eventTargets?.filter(target => target.site);
  if (!targets?.length) return value;
  const members: HpsgUtteranceMember[] = [], first: number[] = [], last: number[] = [];
  const links: HpsgUtteranceLink[] = [];
  let changed = false;
  for (const item of value.members) {
    first.push(members.length);
    const site = item.synsem.valence.site, dose = item.synsem.head.dose;
    const sites = site && targets.some(target => (!target.dose || target.dose.unit === dose?.unit) &&
      !selectsAnatomicalSite(target.site!, site)) &&
      (!dose || dose.allocation === "per-target" || doseUnitUsesTargetScope(dose.unit, dose.allocation))
      ? hasSiteCode(site) ? bilateralBodySiteTargets(site)
        : site.coordination?.coordination === "conjunction" ? site.coordination.targets : undefined
      : undefined;
    if (sites && sites.some(part => targets.some(target =>
        (!target.dose || target.dose.unit === dose?.unit) && selectsAnatomicalSite(target.site!, part)))) {
      changed = true;
      // These recipient views descend from the same authored clause. Retain its
      // complete selected adjunct extent without distributing the restriction.
      const source = { ...item, sourceRange: {
        start: Math.min(item.sourceRange.start, sourceRange(adjunct).start),
        end: Math.max(item.sourceRange.end, sourceRange(adjunct).end)
      } };
      memberSigns.set(source, memberSigns.get(item)!);
      const group = item.administrationGroup ?? item.allowance?.groupId ??
        "administration-" + item.sourceRange.start + "-" + item.sourceRange.end;
      for (let index = 0; index < sites.length; index++) {
        const part = sites[index], groupId = group + ":target:" + index;
        let selected = changedMember(source, { ...item.synsem, valence: { ...item.synsem.valence,
          site: { ...site, ...part, attachmentClass: site!.attachmentClass, coordination: site!.coordination,
            // Retain the authored conjunction beside its actual selected target.
            // Replaying the parent lookup would replace that lateral recipient.
            lookupRequest: undefined, administrationTargetCount: part.administrationTargetCount } } });
        selected = withGroup(selected, groupId);
        if (item.allowance) selected = selectAllowance(selected, item, { ...item.allowance, groupId });
        if (members.length > first[first.length - 1]) links.push({
          from: members.length - 1, to: members.length, kind: "coordination", implicit: true,
          sourceRange: site!.coordination?.range ?? site!.range ?? item.sourceRange
        });
        members.push(selected);
      }
    } else members.push(item);
    last.push(members.length - 1);
  }
  if (!changed) return value;
  for (const link of value.links) links.push(movedLink(link, last[link.from], first[link.to],
    link.cadenceDonor === undefined ? undefined : last[link.cadenceDonor]));
  const adjuncts = value.adjuncts?.map(scope => movedScope(scope, first[scope.from], last[scope.to]));
  return { ...value, members, links, ...(adjuncts ? { adjuncts } : {}) };
}
/** These indexes retain one selected reading's actual occurrences. Origin
 * lookup keeps its ordered fiber; it never substitutes one frame for another.
 * Their lifetime is a single utterance composition, not a semantic-result cache. */
interface ProcedureOccurrences {
  actions: readonly AdviceFrame[];
  frames: ReadonlySet<AdviceFrame>;
  origins: ReadonlySet<AdviceFrame>;
  byOrigin: ReadonlyMap<AdviceFrame, readonly AdviceFrame[]>;
  arguments: ReadonlyMap<AdviceFrame, ReadonlySet<AdviceArgument>>;
  explicitNext: ReadonlyMap<AdviceFrame, ReadonlySet<AdviceFrame>>;
  explicitEnds: ReadonlyMap<AdviceFrame, readonly HpsgInstructionRelation[]>;
  then: readonly HpsgInstructionRelation[];
  conjunctions: ReadonlyMap<AdviceFrame, readonly HpsgInstructionCoordination[]>;
}
function procedureOccurrences(synsem: HpsgSynsem): ProcedureOccurrences {
  const actions = synsem.valence.instructionActions ?? [];
  const frames = new Set<AdviceFrame>(), origins = new Set<AdviceFrame>();
  const byOrigin = new Map<AdviceFrame, AdviceFrame[]>(), argumentsByFrame = new Map<AdviceFrame, ReadonlySet<AdviceArgument>>();
  for (const action of actions) {
    const origin = selectedActionOrigin(action), fiber = byOrigin.get(origin);
    frames.add(action); origins.add(origin);
    if (fiber) fiber.push(action); else byOrigin.set(origin, [action]);
    argumentsByFrame.set(action, new Set(action.args));
  }
  const explicitNext = new Map<AdviceFrame, Set<AdviceFrame>>();
  const explicitEnds = new Map<AdviceFrame, HpsgInstructionRelation[]>();
  const then: HpsgInstructionRelation[] = [];
  for (const relation of synsem.cont.instructionRelations ?? []) {
    if (relation.kind !== AdviceRelation.Then) continue;
    then.push(relation);
    const from = relation.from.action, to = relation.to.action;
    if (relation.implicit || !from || from.span.end > relation.sourceRange.start) continue;
    if (to && relation.sourceRange.end <= to.span.start) {
      const next = explicitNext.get(from);
      if (next) next.add(to); else explicitNext.set(from, new Set([to]));
    }
    if (relation.sourceRange.end <= relation.to.sourceRange.start) {
      const ends = explicitEnds.get(from);
      if (ends) ends.push(relation); else explicitEnds.set(from, [relation]);
    }
  }
  const conjunctions = new Map<AdviceFrame, HpsgInstructionCoordination[]>();
  for (const relation of synsem.valence.instructionCoordinations ?? []) {
    if (relation.coordination !== "conjunction") continue;
    const origin = selectedActionOrigin(relation.left), edges = conjunctions.get(origin);
    if (edges) edges.push(relation); else conjunctions.set(origin, [relation]);
  }
  return { actions, frames, origins, byOrigin, arguments: argumentsByFrame, explicitNext, explicitEnds, then, conjunctions };
}
function selectedMethodAction(actions: readonly AdviceFrame[], method: NonNullable<HpsgSynsem["head"]["method"]>): AdviceFrame | undefined {
  for (const action of actions) if (selectedActionOwnsMethod(action, method)) return action;
  return undefined;
}
function hasProcedureTiming(action: AdviceFrame): boolean {
  for (const argument of action.args)
    if (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Duration) return true;
  return false;
}
/** The same local-valence law applies to either bracketing. Only the first
 * selected head can use its separate Site owner; subsequent heads need their
 * own Site arguments. Each new edge is checked by exact occurrence identity. */
function selectedProcedureChain(
  index: ProcedureOccurrences, actions: readonly AdviceFrame[], head: AdviceFrame,
  terminal?: HpsgSign
): boolean {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate ||
        action.modality || action.predicate.semanticClass !== head.predicate.semanticClass) return false;
    let hasSite = !terminal && action === head;
    const localDuration = selectedActionLocalDuration(action);
    for (const argument of action.args) {
      if (argument.role === AdviceArgumentRole.Site) hasSite = true;
      if (argument.role === AdviceArgumentRole.Amount || argument.role === AdviceArgumentRole.Time ||
          argument.role === AdviceArgumentRole.Duration && argument !== localDuration) return false;
    }
    if (!hasSite) return false;
    const next = actions[i + 1];
    if (next) {
      if (!index.explicitNext.get(action)?.has(next)) return false;
    } else if (terminal) {
      let selected = false;
      for (const relation of index.explicitEnds.get(action) ?? [])
        if (ownsAdministrationAmount(terminal, relation.to)) { selected = true; break; }
      if (!selected) return false;
    }
  }
  return true;
}
interface ProcedureArgumentConstraint {
  action: AdviceFrame;
  arguments?: readonly AdviceArgument[];
  attachment?: "administration" | "procedure";
}
interface ProcedureEndpointConstraint {
  sourceRange: TextRange;
  implicit?: boolean;
  contained?: boolean;
  from?: AdviceFrame;
  to?: AdviceFrame;
  /** A conjunction may extend a selected preparation before an existing Then.
   * Its source witnesses and prior occurrence domain stay distinct. */
  preparation?: {
    seed: AdviceFrame;
    prior: ReadonlySet<AdviceFrame>;
    left: ReadonlySet<AdviceFrame>;
    right?: ReadonlySet<AdviceFrame>;
    then?: readonly HpsgInstructionRelation[];
  };
}
interface ProcedureMotherConstraints {
  recipient: HpsgUtteranceMember;
  absentDose?: true;
  amount?: {
    value: NonNullable<HpsgSynsem["head"]["dose"]>;
    exact?: true;
    argument?: AdviceArgument;
    owner?: AdviceFrame;
    local?: true;
  };
  methodOwner?: AdviceFrame;
  site?: { owner: AdviceFrame; administration: NonNullable<HpsgSynsem["head"]["method"]> };
  arguments?: readonly ProcedureArgumentConstraint[];
  cadence?: HpsgScheduleFeature;
  localEvent?: HpsgEventSelection;
  course?: { value: HpsgScheduleFeature; recipient: HpsgScheduleFeature | undefined };
  endpoint?: ProcedureEndpointConstraint;
}
interface ProcedureComposition {
  first: HpsgUtteranceMember;
  second: HpsgUtteranceMember;
  markLeft?: true;
  doseOwner?: HpsgSynsem;
  alternatives: readonly ProcedureMotherConstraints[];
}
function retainedProcedureArgument(index: ProcedureOccurrences, constraint: ProcedureArgumentConstraint): boolean {
  if (!constraint.arguments) return true;
  for (const frame of index.byOrigin.get(selectedActionOrigin(constraint.action)) ?? []) {
    const actual = index.arguments.get(frame)!;
    let retained = true;
    for (const argument of constraint.arguments) if (!actual.has(argument)) { retained = false; break; }
    if (retained) return true;
  }
  return false;
}
function selectedProcedureEndpoint(
  synsem: HpsgSynsem, index: ProcedureOccurrences, constraint: ProcedureEndpointConstraint
): boolean {
  const preparation = constraint.preparation;
  let fromOrigins: Set<AdviceFrame> | undefined;
  let priorThen: Map<AdviceFrame, Set<string>> | undefined;
  if (preparation) {
    fromOrigins = new Set([selectedActionOrigin(preparation.seed)]);
    const pending = [selectedActionOrigin(preparation.seed)];
    // Each actual conjunction is visited from its source once. This replaces
    // repeated fixed-point scans of every coordination and Action vector.
    for (let i = 0; i < pending.length; i++) {
      for (const relation of index.conjunctions.get(pending[i]) ?? []) {
        const to = selectedActionOrigin(relation.right);
        if (fromOrigins.has(to) || !index.origins.has(pending[i]) || !preparation.prior.has(to)) continue;
        const action = index.byOrigin.get(to)?.[0];
        if (!action || hasProcedureTiming(action) ||
            selectedActionAttachment(action, synsem.head.dose, synsem.head.method) !== "procedure") continue;
        fromOrigins.add(to); pending.push(to);
      }
    }
    if (preparation.right) {
      let crossed = false;
      for (const origin of preparation.left) {
        for (const relation of index.conjunctions.get(origin) ?? []) {
          const to = selectedActionOrigin(relation.right);
          if (!relation.implicit && relation.sourceRange.start === constraint.sourceRange.start &&
              relation.sourceRange.end === constraint.sourceRange.end && fromOrigins.has(origin) &&
              fromOrigins.has(to) && preparation.right.has(to)) { crossed = true; break; }
        }
        if (crossed) break;
      }
      if (!crossed) return false;
      priorThen = new Map();
      for (const relation of preparation.then ?? []) {
        const origin = selectedActionOrigin(relation.from.action!);
        const key = relation.sourceRange.start + ":" + relation.sourceRange.end, ranges = priorThen.get(origin);
        if (ranges) ranges.add(key); else priorThen.set(origin, new Set([key]));
      }
    }
  }
  for (const relation of index.then) {
    if (Boolean(relation.implicit) !== Boolean(constraint.implicit)) continue;
    const from = relation.from.action, to = relation.to.action;
    if (constraint.from && (!from || selectedActionOrigin(from) !== selectedActionOrigin(constraint.from)) ||
        constraint.to && (!to || selectedActionOrigin(to) !== selectedActionOrigin(constraint.to))) continue;
    if (fromOrigins && (!from || !fromOrigins.has(selectedActionOrigin(from)))) continue;
    if (priorThen) {
      if (!from || !priorThen.get(selectedActionOrigin(from))?.has(relation.sourceRange.start + ":" + relation.sourceRange.end)) continue;
    } else if (constraint.contained
      ? constraint.sourceRange.start > relation.sourceRange.start || relation.sourceRange.end > constraint.sourceRange.end
      : relation.sourceRange.start !== constraint.sourceRange.start || relation.sourceRange.end !== constraint.sourceRange.end) continue;
    return true;
  }
  return false;
}
function selectedProcedureMother(
  synsem: HpsgSynsem, index: ProcedureOccurrences, constraint: ProcedureMotherConstraints
): boolean {
  const dose = synsem.head.dose, method = synsem.head.method, amount = constraint.amount;
  const methodOwner = constraint.methodOwner && method?.actionOwner
    ? selectedActionOccurrences(index.actions).current(constraint.methodOwner) : constraint.methodOwner;
  if (constraint.absentDose && dose || constraint.methodOwner &&
      (!method || !methodOwner || !selectedActionOwnsMethod(methodOwner, method))) return false;
  if (amount) {
    const binding = dose?.actionBinding;
    if (!dose || amount.exact && dose !== amount.value ||
        amount.argument && binding?.argument !== amount.argument ||
        amount.owner && (!binding || selectedActionOrigin(amount.local ? binding.frame : binding.administration ?? binding.frame) !==
          selectedActionOrigin(amount.owner)) ||
        amount.local && (dose.attachmentClass !== "procedure" || binding?.administration)) return false;
  }
  if (constraint.site) {
    const site = synsem.valence.site;
    if (!site?.actionOwner || !site.administrationOwner ||
        selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(constraint.site.owner) ||
        !selectedActionOwnsMethod(site.administrationOwner, constraint.site.administration)) return false;
  }
  for (const required of constraint.arguments ?? []) {
    if (required.attachment && selectedActionAttachment(required.action, dose, method) !== required.attachment ||
        !retainedProcedureArgument(index, required)) return false;
  }
  if (constraint.cadence) for (const key of CADENCE)
    if (constraint.cadence[key] !== undefined && !equalStructuredValues(constraint.cadence[key], synsem.head.schedule?.[key])) return false;
  if (constraint.localEvent) {
    const event = constraint.localEvent, schedule = synsem.head.schedule;
    if (!event.owner || !index.frames.has(event.owner) || (synsem.cont.eventSelections?.indexOf(event) ?? -1) < 0) return false;
    const recipient = constraint.recipient.synsem.head.schedule;
    if (schedule?.attachmentClass === "procedure"
        ? recipient || !nestedProcedureTiming(synsem, event.owner)
        : !equalStructuredValues(schedule, recipient)) return false;
  }
  if (constraint.course) {
    if (!equalStructuredValues(synsem.head.schedule, constraint.course.recipient)) return false;
    let retained = false;
    for (const selected of synsem.valence.temporal?.constraints ?? [])
      if (selected.value === constraint.course.value && selected.selectedScope === "procedure" &&
          selected.owner && index.frames.has(selected.owner) && selected.argument &&
          index.arguments.get(selected.owner)?.has(selected.argument)) { retained = true; break; }
    if (!retained) return false;
  }
  return !constraint.endpoint || selectedProcedureEndpoint(synsem, index, constraint.endpoint);
}
/** Existing selected application/material valence, without local re-scoping.
 * The treatment-locus and measured-application proofs can overlap; they share
 * the same daughter operation and retain their original first valid proof. */
function selectedProcedureRecipient(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  leftIndex: ProcedureOccurrences, rightIndex: ProcedureOccurrences
): ProcedureComposition | undefined {
  const a = left.synsem, b = right.synsem;
  if (link.implicit || a.head.dose || a.head.schedule) return undefined;
  const sequence = link.kind === "sequence", coordinated = link.kind === "coordination";
  if (!sequence && !coordinated) return undefined;
  const site = a.valence.site, priorMethod = a.head.method, method = b.head.method, binding = b.head.dose?.actionBinding;
  const alternatives: ProcedureMotherConstraints[] = [];
  if (sequence && site?.treatmentLocus && site.actionOwner && !site.administrationOwner &&
      !b.valence.site && method?.applicationVerb)
    alternatives.push({ recipient: left, site: { owner: site.actionOwner, administration: method } });
  const preparation = site?.actionOwner;
  if (priorMethod?.procedureHead && method?.applicationVerb && preparation && binding &&
      !hasProcedureTiming(preparation) && selectedActionOwnsMethod(preparation, priorMethod)) {
    const afterOwner = binding.administration ?? binding.frame;
    const after = selectedActionOrigin(afterOwner);
    if (selectedActionOwnsMethod(afterOwner, method)) {
      const rightSequences: HpsgInstructionRelation[] = [];
      if (coordinated) for (const relation of rightIndex.then) {
        if (relation.implicit || !relation.from.action || !relation.to.action ||
            selectedActionOrigin(relation.to.action) !== after) continue;
        const action = rightIndex.byOrigin.get(selectedActionOrigin(relation.from.action))?.[0];
        if (action && !hasProcedureTiming(action) &&
            selectedActionAttachment(action, b.head.dose, method) === "procedure") rightSequences.push(relation);
      }
      if (!coordinated || rightSequences.length) {
        const prior = coordinated ? new Set([...leftIndex.origins, ...rightIndex.origins]) : leftIndex.origins;
        alternatives.push({ recipient: left, amount: { value: b.head.dose!, argument: binding.argument, owner: after },
          methodOwner: afterOwner, arguments: [{ action: preparation, attachment: "procedure" }],
          endpoint: { to: after, sourceRange: link.sourceRange,
            preparation: { seed: preparation, prior, left: leftIndex.origins,
              right: coordinated ? rightIndex.origins : undefined, then: rightSequences } } });
      }
    }
  }
  // A measured preparation can instead be a local argument of an undosed
  // Material-owning administration. This is a distinct complement role.
  if (sequence && priorMethod && !method && !b.head.schedule && binding?.preparation && !binding.administration) {
    const primary = selectedMethodAction(leftIndex.actions, priorMethod);
    const material = primary?.args.find(argument => argument.role === AdviceArgumentRole.Material);
    const procedure = rightIndex.byOrigin.get(selectedActionOrigin(binding.frame))?.[0];
    if (primary && material && procedure && rightIndex.arguments.get(procedure)?.has(binding.argument) &&
        selectedActionAttachment(primary, undefined, priorMethod) === "administration" &&
        selectedActionAttachment(procedure, b.head.dose, method) === "administration" &&
        !hasProcedureTiming(primary) && !hasProcedureTiming(procedure))
      alternatives.push({ recipient: left, amount: { value: b.head.dose!, argument: binding.argument, owner: procedure, local: true },
        methodOwner: primary, arguments: [{ action: primary, arguments: [material] }, { action: procedure, arguments: [binding.argument] }],
        endpoint: { from: primary, to: procedure, sourceRange: link.sourceRange } });
  }
  return alternatives.length ? { first: left, second: right, alternatives } : undefined;
}
function scopedProcedureMember(
  member: HpsgUtteranceMember, synsem = member.synsem, route = true, site = false
): HpsgUtteranceMember {
  const method = synsem.head.method!, localSite = synsem.valence.site;
  return changedMember(member, { ...synsem,
    head: { ...synsem.head, method: method.headClass === "procedure" ? method : { ...method, headClass: "procedure" },
      ...(route && synsem.head.route ? { route: { ...synsem.head.route, attachmentClass: "procedure" as const } } : {}) },
    valence: site && localSite && localSite.attachmentClass !== "procedure"
      ? { ...synsem.valence, site: { ...localSite, attachmentClass: "procedure" } } : synsem.valence });
}
/** Qualitative target and shared Site/cadence are independent nonnumeric
 * recipient licenses. They use the same local-argument construction. */
function selectedUndosedProcedure(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  leftIndex: ProcedureOccurrences, rightIndex: ProcedureOccurrences
): ProcedureComposition | undefined {
  const a = left.synsem, b = right.synsem;
  if (a.head.dose || b.head.dose || link.implicit) return undefined;
  if (link.kind === "sequence") {
    const preparation = a.valence.site?.actionOwner, priorMethod = a.head.method, method = b.head.method;
    if (a.head.schedule || !preparation || !priorMethod?.procedureHead || !method?.applicationVerb ||
        hasProcedureTiming(preparation) || !selectedActionOwnsMethod(preparation, priorMethod)) return undefined;
    const application = selectedMethodAction(rightIndex.actions, method);
    // A qualitative application can select a registered Manner instead of
    // a nonnumeric Amount. Retain the exact selected argument and its local
    // row, leaving the preparatory Site on the preceding Action.
    const qualifier = application?.args.find(argument => !argument.quantity &&
      Boolean(argument.conceptId || argument.coding?.code) &&
      (argument.role === AdviceArgumentRole.Amount ||
        argument.role === AdviceArgumentRole.Manner && b.valence.instructionManners?.some(manner =>
          manner.frame === application && manner.argument === argument &&
          (b.valence.instructions?.indexOf(manner.instruction) ?? -1) >= 0)));
    if (!application || !qualifier || selectedActionAttachment(application, undefined, method) !== "administration") return undefined;
    return { first: scopedProcedureMember(left, a, false), second: right, alternatives: [{
      recipient: left, absentDose: true, methodOwner: application,
      arguments: [{ action: preparation, attachment: "procedure" },
        { action: application, arguments: [qualifier], attachment: "administration" }],
      endpoint: { from: preparation, to: application, sourceRange: link.sourceRange }
    }] };
  }
  const method = a.head.method, procedure = b.head.method, site = a.valence.site;
  if (link.kind !== "coordination" || left.phase !== right.phase || left.choice || right.choice ||
      left.allowance || right.allowance || !method || method.headClass === "procedure" ||
      !procedure?.procedureHead || procedure.doseReference || b.valence.site || !site?.actionOwner ||
      !site.range || !unqualifiedRecipient(a) || !unqualifiedRecipient(b) || !rightIndex.actions.length ||
      !hasScheduleKeys(b.head.schedule, CADENCE) || !b.valence.temporal?.recurrenceRanges?.length ||
      b.valence.temporal.clocks?.length) return undefined;
  if (b.head.route && (b.head.route.code !== site.routeHint || !b.head.route.sourceRange ||
      b.head.route.sourceRange.start !== procedure.sourceRange?.start || b.head.route.sourceRange.end !== procedure.sourceRange?.end))
    return undefined;
  for (const range of b.head.route?.sourceRanges ?? [])
    if (range.start !== procedure.sourceRange?.start || range.end !== procedure.sourceRange?.end) return undefined;
  const owner = selectedMethodAction(leftIndex.actions, method), head = selectedMethodAction(rightIndex.actions, procedure);
  if (!owner || !head || selectedActionOrigin(owner) !== selectedActionOrigin(site.actionOwner)) return undefined;
  let ownsSite = false;
  for (const argument of owner.args) if (argument.role === AdviceArgumentRole.Site && argument.span &&
      argument.span.start === site.range.start && argument.span.end === site.range.end) { ownsSite = true; break; }
  if (!ownsSite) return undefined;
  for (const action of rightIndex.actions) {
    if (action.polarity === AdvicePolarity.Negate || action.modality || action.force !== AdviceForce.Sequence) return undefined;
    for (const argument of action.args)
      if (argument.role === AdviceArgumentRole.Amount || argument.role === AdviceArgumentRole.Time) return undefined;
  }
  if (hasAnchors(b.head.schedule)) {
    if (!b.cont.eventSelections?.length) return undefined;
    const events = new Set(a.cont.eventSelections);
    for (const event of b.cont.eventSelections) if (!events.has(event)) return undefined;
  }
  if (!closed(memberSigns.get(left)!) || !closed(memberSigns.get(right)!)) return undefined;
  return { first: left, second: scopedProcedureMember(right), alternatives: [{
    recipient: left, absentDose: true, methodOwner: owner, cadence: b.head.schedule,
    arguments: rightIndex.actions.map(action => ({ action, arguments: action.args, attachment: "procedure" as const }))
  }] };
}
/** A complete independent instruction guard does not qualify this recipient.
 * Resolve actual selected scope owners; an unresolved or recipient-owned guard
 * still blocks procedure composition. No origin fiber substitutes for identity. */
function unqualifiedProcedureRecipient(synsem: HpsgSynsem, recipient: AdviceFrame | undefined): boolean {
  if (unqualifiedRecipient(synsem)) return true;
  if (!recipient || synsem.cont.guard || synsem.cont.condition || synsem.valence.prn) return false;
  // A completed warning can retain its actual punctuation boundary without
  // qualifying this recipient. Clinical payload remains independently binding.
  const clinical = synsem.cont.clinicalAdjunct;
  if (clinical && (!clinical.programBoundary || clinical.courseStart || clinical.courseEnd ||
      clinical.treatmentPause || clinical.condition || clinical.withholding || clinical.calendarDayCondition ||
      clinical.conditionTarget || clinical.excludedDates?.length || clinical.excludedWeekdays?.length ||
      clinical.unresolved || clinical.localRanges.length || clinical.evidence.length)) return false;
  const occurrences = selectedActionOccurrences(synsem.valence.instructionActions ?? []);
  const current = occurrences.current(recipient);
  if (!current) return false;
  for (const scope of synsem.cont.scopedAdministrations ?? []) {
    if (!scope.condition.frames.length) return false;
    for (const frame of scope.condition.frames) {
      const selected = occurrences.current(frame);
      if (!selected || selected === current) return false;
    }
  }
  return true;
}

/** Each preparatory step must retain its own local recipient. An ordered
 * list may be divided across the two daughters; the measured mother proves
 * the crossing edge after unification. */
function localPreparation(action: AdviceFrame, allowsManner = false): boolean {
  if (action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate ||
      action.modality || action.predicate.semanticClass === "administration" ||
      selectedActionAttachment(action, undefined, undefined) !== "procedure") return false;
  for (const argument of action.args) {
    if (argument.quantity || !argument.span ||
        argument.role !== AdviceArgumentRole.Site && argument.role !== AdviceArgumentRole.Object &&
        !(allowsManner && argument.role === AdviceArgumentRole.Manner && (argument.conceptId || argument.coding?.code))) return false;
  }
  return action.args.length > 0;
}
function selectedPreparationList(
  local: ProcedureOccurrences, actions: readonly AdviceFrame[], primary: ProcedureOccurrences, owner: AdviceFrame,
  procedure: HpsgSynsem
): AdviceFrame | undefined {
  const target = primary.frames.has(owner) ? owner : selectedActionOccurrences(primary.actions).current(owner);
  if (!target || !actions.length) return undefined;
  const recipient = primary.actions.indexOf(target);
  if (recipient < 0) return undefined;
  // A single overt local Site establishes the preparation's own recipient.
  // Its measured successor need not borrow that Site. A coordinated
  // instruction can select a coded Manner following the same local head.
  const ownsSite = !procedure.head.schedule && !procedure.valence.prn && !procedure.valence.instructionCondition &&
    !procedure.cont.guard && selectedLocalSite(procedure) === actions[0] &&
    // The Site must close this step. A further argument can license
    // its own administration, including an overt route after the Site.
    procedure.valence.site?.range?.end === actions[0].span.end;
  if (actions.length + recipient < 2 && !ownsSite) return undefined;
  function ordered(index: ProcedureOccurrences, steps: readonly AdviceFrame[], end: number): boolean {
    for (let i = 0; i < end; i++) if (!localPreparation(steps[i], ownsSite && index === local && i > 0)) return false;
    const count = Math.min(steps.length - 1, end);
    if (!count) return true;
    const positions = new Map<AdviceFrame, number>();
    for (let i = 0; i < count; i++) positions.set(steps[i], i);
    if (positions.size !== count) return false;
    function link(from: AdviceFrame | undefined, to: AdviceFrame | undefined, range: TextRange): void {
      if (!from || !to) return;
      const i = positions.get(from);
      if (i !== undefined && steps[i + 1] === to && from.span.end <= range.start && range.end <= to.span.start)
        positions.delete(from);
    }
    for (const edge of index.then) link(edge.from.action, edge.to.action, edge.sourceRange);
    for (const edges of index.conjunctions.values())
      for (const edge of edges) link(edge.left, edge.right, edge.sourceRange);
    return positions.size === 0;
  }
  return ordered(local, actions, actions.length) && ordered(primary, primary.actions, recipient)
    ? primary.actions[0] : undefined;
}

/** A procedure-local Activity belongs to its selected instruction.
 * It cannot supply an independent medication cadence. */
function orderedActivityPrefix(source: HpsgSynsem, index: ProcedureOccurrences): boolean {
  if (!selectedProcedureActivities(source) || index.then.length !== index.actions.length - 1) return false;
  for (let i = 0; i < index.actions.length; i++) {
    const action = index.actions[i];
    if (action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
        !action.args.length || action.predicate.semanticClass === "administration") return false;
    for (const arg of action.args) if (!arg.span || arg.quantity) return false;
    if (!i) continue;
    const edge = index.then[i - 1];
    if (edge.from.action !== index.actions[i - 1] || !edge.to.action ||
        selectedActionOrigin(edge.to.action) !== selectedActionOrigin(action)) return false;
  }
  return true;
}

/** A procedure with its own indication and frequency has a complete
 * local timing domain before an independently measured administration.
 * Neither an inherited head nor a shared trailing PRN establishes it. */
function independentlyTimedProcedure(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, boundary: TextRange
): boolean {
  const a = left.synsem, b = right.synsem, method = a.head.method;
  const { prn, temporal, site } = a.valence;
  if (!prn?.enabled || !prn.sourceRange || !method?.procedureHead || method.doseReference ||
      a.head.dose || !site?.actionOwner || !site.range || !temporal?.independentCadence ||
      !temporal.independentFrequency || !temporal.recurrenceRanges ||
      left.choice || left.allowance || right.choice || right.allowance ||
      !b.head.method?.sourceRange || b.head.method.procedureHead ||
      !b.head.dose?.actionBinding?.argument.span) return false;
  const action = selectedMethodAction(a.valence.instructionActions ?? [], method);
  if (!action || action.polarity === AdvicePolarity.Negate ||
      selectedActionOrigin(action) !== selectedActionOrigin(site.actionOwner) ||
      site.range.end > prn.sourceRange.start || prn.sourceRange.end > boundary.start ||
      boundary.end > b.head.method.sourceRange.start ||
      b.head.method.sourceRange.end > b.head.dose.actionBinding.argument.span.start ||
      !measuredAdministrationOwner(b)) return false;
  return temporal.recurrenceRanges.some(range => site.range!.end <= range.start && range.end <= boundary.start);
}

/** A listed preparation is not another recipient of a trailing medication
 * clock or course. Reuse the same action and endpoint proof before either
 * route for schedule sharing can enlarge the local daughter's extent. */
function preparationBeforeDose(prior: HpsgUtteranceMember, next: HpsgUtteranceMember): boolean {
  const a = prior.synsem, b = next.synsem, dose = b.head.dose, binding = dose?.actionBinding;
  if (!dose || !binding || dose.defaulted || dose.attachmentClass === "procedure" || !b.head.method ||
      !a.head.method?.procedureHead || a.head.method.doseReference || a.head.dose || a.head.schedule ||
      !a.valence.site?.actionOwner || prior.choice || next.choice || prior.allowance || next.allowance) return false;
  const owner = binding.administration ?? binding.frame, actions = a.valence.instructionActions;
  if (!actions?.length || owner.polarity === AdvicePolarity.Negate ||
      !selectedActionOwnsMethod(owner, b.head.method) || !selectedActionOwnsMethod(actions[0], a.head.method) ||
      !unqualifiedProcedureRecipient(a, actions[0]) || !unqualifiedProcedureRecipient(b, owner)) return false;
  return !!selectedPreparationList(procedureOccurrences(a), actions, procedureOccurrences(b), owner, a);
}

/** A numeric recipient keeps its actual Amount; procedure sharing is licensed
 * by selected local valence, not by temporal order or a donor's present fields. */
function selectedMeasuredProcedure(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  leftIndex: ProcedureOccurrences, rightIndex: ProcedureOccurrences, context: HpsgClauseContext, completeSource: boolean,
  antecedent?: HpsgSynsem
): ProcedureComposition | undefined {
  const fronted = !left.synsem.head.dose && Boolean(right.synsem.head.dose);
  const primary = fronted ? right : left, procedure = fronted ? left : right;
  const primaryIndex = fronted ? rightIndex : leftIndex, localIndex = fronted ? leftIndex : rightIndex;
  const a = primary.synsem, b = procedure.synsem, dose = a.head.dose, binding = dose?.actionBinding;
  const method = b.head.method, site = b.valence.site, connector = connectiveSigns.get(link);
  const sequence = link.kind === "sequence" && !link.implicit;
  const comma = link.kind === "coordination" && link.implicit && connector?.tokens.length === 1 &&
    connector.tokens[0].kind === LexKind.Separator && connector.tokens[0].original === ",";
  const independent = fronted && link.kind === "independent" && link.implicit && !link.condition;
  const unheaded = !binding && !a.head.method;
  if ((!sequence && !independent && (link.kind !== "coordination" || link.implicit && !comma || left.phase !== right.phase)) ||
      left.choice || right.choice || left.allowance || right.allowance || !dose || dose.defaulted ||
      dose.attachmentClass === "procedure" || (!binding || !a.head.method) && !unheaded ||
      !method?.procedureHead || method.doseReference || b.head.dose || !site?.actionOwner) return undefined;
  const owner = binding && (binding.administration ?? binding.frame);
  const action = selectedMethodAction(localIndex.actions, method);
  // A cadence-only successor inherits the selected Amount and Method, not
  // a new occurrence of the Action. Its actual predecessor can witness that
  // binding without borrowing the predecessor's timing or instruction rows.
  const inherited = !fronted && sequence && owner && !primaryIndex.actions.length &&
    a.valence.temporal?.recurrenceRanges?.length && antecedent?.head.dose === dose &&
    antecedent.head.method === a.head.method && (antecedent.valence.instructionActions?.indexOf(owner) ?? -1) >= 0;
  if (!action || owner && (owner.polarity === AdvicePolarity.Negate ||
      !selectedActionOwnsMethod(owner, a.head.method!) || !inherited && !primaryIndex.origins.has(selectedActionOrigin(owner))) ||
      selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(action) ||
      !unqualifiedProcedureRecipient(a, owner) || !unqualifiedProcedureRecipient(b, action)) return undefined;
  // A following local procedure can close the same selected comma as a
  // fronted one. Require its actual Site and the other head's complete Amount
  // before checking the retained arguments and crossing endpoint on the mother.
  if (!fronted && comma && (!completeSource || !owner || !primaryIndex.frames.has(owner) ||
      !binding?.argument || owner.args.indexOf(binding.argument) < 0 || site.actionOwner !== action ||
      !localPreparation(action) || !site.range || !action.args.some(argument =>
        argument.role === AdviceArgumentRole.Site && argument.span?.start === site.range!.start &&
        argument.span.end === site.range!.end))) return undefined;
  const primaryProcedures = unheaded ? primaryIndex.actions : [];
  if (unheaded && (primaryProcedures.length || a.valence.instructionDirectives?.length)) {
    if (!fronted || !sequence || !primaryProcedures.length) return undefined;
    for (const directive of a.valence.instructionDirectives ?? [])
      if (!primaryIndex.frames.has(directive.frame)) return undefined;
    if (!selectedProcedureChain(primaryIndex, primaryProcedures, action, memberSigns.get(primary)!)) return undefined;
  }
  const localActions: AdviceFrame[] = [];
  for (const frame of localIndex.actions) if (frame === action || !primaryIndex.frames.has(frame)) localActions.push(frame);
  // A bound preparation has an actual recipient on both sides. The
  // local Site stays with its Action and only the application controls
  // the medication Site. Check the selected arguments again on the mother.
  const target = a.valence.site;
  const transfer = independent && completeSource && binding?.preparation && binding.administration === owner &&
    target?.treatmentLocus && target.actionOwner && target.administrationOwner === owner &&
    selectedLocalSite(b) === action &&
    a.head.method?.applicationVerb && primaryIndex.actions[0] === binding.frame &&
    binding.frame.args.indexOf(binding.argument) >= 0 && localActions.length === localIndex.actions.length &&
    orderedActivityPrefix(b, localIndex) ? binding.frame : undefined;
  const preparationList = transfer ?? (completeSource && fronted && (comma || sequence || independent) && owner && localActions[0] === action
    ? selectedPreparationList(localIndex, localActions, primaryIndex, owner, b) : undefined);
  if (!preparationList) {
    if (independent) return undefined;
    if (localActions.length > 1 && (memberSigns.get(procedure)?.construction?.kind !== "procedure-sequence" ||
        localActions[0] !== action)) return undefined;
    if (!selectedProcedureChain(localIndex, localActions, action)) return undefined;
  }
  const first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  const doseOwner = inherited ? antecedent : undefined;
  if (!closed(first, false, doseOwner) || !closed(second)) return undefined;
  const localCourse = !fronted && sequence && (b.head.schedule || b.valence.temporal)
    ? bindSelectedProcedureCourse(second, action, context) : undefined;
  // A procedure's sole bound Activity is an argument of the selected Action.
  // Require that exact Event on the mother, without lending it to the dose.
  let localEvent: HpsgEventSelection | undefined;
  if ((b.head.schedule || b.valence.temporal) && !localCourse && !transfer) {
    const event = b.cont.eventSelections?.[0], temporal = b.valence.temporal;
    // A treatment locus can license a separate administration. Only the
    // procedure's own Site is evidence for this local Activity reading.
    if (site.treatmentLocus || site.administrationOwner || site.actionOwner !== action ||
        site.attachmentClass !== "procedure" || method.headClass !== "procedure" ||
        !b.head.schedule || event?.representation !== "instruction" || event.administration ||
        event.arguments?.[0]?.role !== AdviceArgumentRole.Activity || !nestedProcedureTiming(b, action) ||
        temporal && Object.keys(temporal).some(key => temporal[key as keyof typeof temporal] !== undefined))
      return undefined;
    localEvent = event;
  }
  const scoped = scopedProcedureMember(procedure, transfer ? {
    ...b, valence: { ...b.valence, site: undefined }
  } : localCourse ?? b, true, true);
  const sequenceEndpoint = fronted ? localActions[localActions.length - 1] : action;
  const required: ProcedureArgumentConstraint[] = [];
  for (const frame of localActions) required.push({ action: frame, arguments: frame.args, attachment: "procedure" });
  for (const frame of primaryProcedures) required.push({ action: frame, arguments: frame.args, attachment: "procedure" });
  return { first: fronted ? scoped : left, second: fronted ? right : scoped, markLeft: fronted || undefined, doseOwner,
    alternatives: [{ recipient: primary, amount: { value: dose, exact: true }, arguments: required, localEvent,
      site: transfer ? { owner: target!.actionOwner!, administration: a.head.method! } : undefined,
      course: localCourse ? { value: b.head.schedule!, recipient: a.head.schedule } : undefined,
      endpoint: sequence || comma || independent ? { from: fronted ? sequenceEndpoint : undefined,
        to: fronted ? preparationList ?? primaryProcedures[0] : sequenceEndpoint, sourceRange: link.sourceRange,
        contained: true, implicit: comma || independent } : undefined }] };
}
/** One native daughter operation owns boundary, acceptance, materialization
 * and publication. Different local scope readings remain distinct; equivalent
 * treatment/application proofs no longer repeat that operation. */
function composeProcedureMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext, indexes: Map<HpsgSynsem, ProcedureOccurrences>, completeSource: boolean,
  antecedent?: HpsgSynsem
): HpsgUtteranceMember | undefined {
  const independent = completeSource && link.kind === "independent" && link.implicit && !link.condition && right.synsem.head.dose &&
    left.synsem.valence.site?.actionOwner && left.synsem.head.method?.procedureHead;
  if (!independent && link.kind !== "sequence" && link.kind !== "coordination" ||
      !equalStructuredValues(left.choice, right.choice)) return undefined;
  const a = left.synsem, b = right.synsem;
  // Necessary valence projections avoid indexing ordinary medication pairs.
  if (!(a.valence.site?.actionOwner && b.head.method?.applicationVerb && !a.head.dose && !a.head.schedule ||
      a.head.method && !a.head.dose && !a.head.schedule && b.head.dose?.actionBinding?.preparation && !b.head.method ||
      a.head.dose && b.head.method?.procedureHead && !b.head.dose ||
      b.head.dose && a.head.method?.procedureHead && !a.head.dose ||
      !a.head.dose && !b.head.dose && a.valence.site?.actionOwner && b.head.method?.procedureHead)) return undefined;
  const connector = connectiveSigns.get(link), first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  if (!connector || first.span.end !== connector.span.start || connector.span.end !== second.span.start) return undefined;
  let leftIndex = indexes.get(a), rightIndex = indexes.get(b);
  if (!leftIndex) { leftIndex = procedureOccurrences(a); indexes.set(a, leftIndex); }
  if (!rightIndex) { rightIndex = procedureOccurrences(b); indexes.set(b, rightIndex); }
  const native = independent ? undefined : selectedProcedureRecipient(left, right, link, leftIndex, rightIndex);
  // The second reading changes local argument scope, rather than retrying
  // another label for the same unification. Its valence branches are disjoint.
  for (let scope = 0; scope < 2; scope++) {
    const composition = scope === 0 ? native : a.head.dose || b.head.dose
      ? selectedMeasuredProcedure(left, right, link, leftIndex, rightIndex, context, completeSource, antecedent)
      : selectedUndosedProcedure(left, right, link, leftIndex, rightIndex);
    if (!composition) continue;
    const selectedFirst = memberSigns.get(composition.first)!, selectedSecond = memberSigns.get(composition.second)!;
    const marked = composition.markLeft
      ? combineSigns(selectedFirst, connector, context.deps, "hpsg.cx.utterance.marked-procedure-complement")
      : combineSigns(connector, selectedSecond, context.deps, "hpsg.cx.utterance.marked-procedure-complement");
    if (!marked) continue;
    let accepted: ProcedureMotherConstraints | undefined, currentIndex: ProcedureOccurrences | undefined;
    const accepts: HpsgMotherAcceptance = (_type, _start, _end, synsem) => {
      if (!closedValence(synsem, false, composition.doseOwner)) return false;
      currentIndex = procedureOccurrences(synsem);
      for (const constraint of composition.alternatives) if (selectedProcedureMother(synsem, currentIndex, constraint)) {
        accepted = constraint; return true;
      }
      return false;
    };
    const selected = composition.markLeft
      ? combineSigns(marked, selectedSecond, context.deps, "hpsg.cx.utterance.procedure-complement", accepts)
      : combineSigns(selectedFirst, marked, context.deps, "hpsg.cx.utterance.procedure-complement", accepts);
    if (!selected || !accepted || !closedWithholding(selected)) continue;
    const result: HpsgUtteranceMember = { ...accepted.recipient, synsem: selected.synsem,
      daughters: undefined, daughterLinks: undefined,
      sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
    memberSigns.set(result, selected);
    indexes.set(selected.synsem, currentIndex!);
    return result;
  }
  return undefined;
}

/** A complete recurring procedure selects its own For-course as a local
 * Time. The existing constraint retains the actual schedule value and current
 * Action owner; those daughters cannot become the medication's recurrence. */
function bindSelectedProcedureCourse(
  sign: HpsgSign, action: AdviceFrame, context: HpsgClauseContext
): HpsgSynsem | undefined {
  const synsem = sign.synsem, schedule = synsem.head.schedule, temporal = synsem.valence.temporal;
  const recurrences = temporal?.recurrenceRanges, durations = temporal?.durations;
  if (!schedule || !temporal?.independentCadence || recurrences?.length !== 1 || durations?.length !== 1 ||
      !schedule.frequency || !schedule.period || !schedule.periodUnit ||
      schedule.duration === undefined || !schedule.durationUnit ||
      durations[0].kind !== "duration" || durations[0].relation !== AdviceRelation.For ||
      durations[0].selectedScope || durations[0].pairedRange || durations[0].followsCourse ||
      durations[0].treatmentOrigin || synsem.cont.eventSelections?.length ||
      Object.keys(schedule).some(key => schedule[key as keyof HpsgScheduleFeature] !== undefined &&
        ["attachmentClass", "sourceRanges", "timingCode", "frequency", "period", "periodUnit",
         "duration", "durationUnit"].indexOf(key) < 0) ||
      Object.keys(temporal).some(key => temporal[key as keyof typeof temporal] !== undefined &&
        ["recurrenceRanges", "durations", "independentFrequency", "independentCadence", "countCadences"].indexOf(key) < 0))
    return undefined;
  const recurrence = recurrences[0], duration = durations[0].sourceRange;
  if (action.span.end > recurrence.start || recurrence.end > duration.start ||
      duration.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      temporal.countCadences?.some(range => range.start !== recurrence.start || range.end !== recurrence.end) ||
      schedule.sourceRanges?.length !== 2 ||
      !schedule.sourceRanges.some(range => range.start === recurrence.start && range.end === recurrence.end) ||
      !schedule.sourceRanges.some(range => range.start === duration.start && range.end === duration.end) ||
      sign.tokens.some(token => token.sourceEnd > action.span.end &&
        !(recurrence.start <= token.sourceStart && token.sourceEnd <= recurrence.end ||
          duration.start <= token.sourceStart && token.sourceEnd <= duration.end)))
    return undefined;
  const span = { start: recurrence.start, end: duration.end };
  const text = context.deps.sourceText?.(span.start, span.end);
  const fullText = context.deps.sourceText?.(action.span.start, duration.end);
  if (!text || !fullText) return undefined;
  const argument: AdviceArgument = { role: AdviceArgumentRole.Time, text, span, authoredPhrase: true };
  const frame = preserveSelectedActionOrigin(action, { ...action, args: action.args.concat(argument),
    span: { start: action.span.start, end: duration.end }, sourceText: fullText });
  const selected = publishSelectedAdministrationAction(synsem, synsem.head.method, frame,
    synsem.valence.instructionActions!.map(value => value === action ? frame : value));
  return { ...selected, head: { ...selected.head, schedule: { ...schedule, attachmentClass: "procedure" } },
    valence: { ...selected.valence, temporal: { constraints: [
      { sourceRange: span, value: schedule, argument, owner: frame, selectedScope: "procedure" }
    ] } } };
}

/** A measured hydration nominal can accompany a preceding dose when
 * untimed or explicitly dependent on that administration. A separate
 * schedule leaves the measured drink independent. */
function fuseSupplementalHydrationAdvice(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const a = left.synsem, b = right.synsem, primary = a.head.dose, amount = b.head.dose;
  const binding = amount?.actionBinding, method = b.head.method;
  const actions = b.valence.instructionActions, frame = actions?.length === 1 ? actions[0] : undefined;
  const nominal = binding?.nominal;
  if (!primary?.actionBinding || primary.defaulted || primary.attachmentClass === "procedure" ||
      !binding || binding.preparation || binding.administration || !method || !frame || !nominal ||
      link.kind !== "independent" || !link.implicit || !equalStructuredValues(left.choice, right.choice) ||
      right.allowance || b.valence.prn || b.valence.site || b.cont.clinicalAdjunct ||
      b.cont.guard || b.cont.scopedAdministrations?.length ||
      frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution ||
      selectedActionOrigin(frame) !== selectedActionOrigin(binding.frame) ||
      !selectedActionOwnsMethod(frame, method) ||
      frame.args.indexOf(binding.argument) < 0 || frame.args.indexOf(nominal) < 0 ||
      !isSupplementalHydrationInstruction(frame, true)) return undefined;
  const events = b.cont.eventSelections;
  if (events?.length) {
    const event = events[0];
    if (events.length !== 1 || !event.owner || selectedActionOrigin(event.owner) !== selectedActionOrigin(frame) ||
        event.daughters.length !== 1 || event.daughters[0].recurring ||
        b.valence.instructionReferences?.length ||
        referencedAdministrationDaughter(a, b, mergeInstructionAmounts(a, b),
          [...(a.valence.instructionActions ?? []), frame])?.dose !== primary) return undefined;
  } else if (b.head.schedule || frame.args.length !== 2) return undefined;
  const owner = primary.actionBinding.administration ?? primary.actionBinding.frame;
  if (!a.valence.instructionActions?.some(action => selectedActionOrigin(action) === selectedActionOrigin(owner)) ||
      !a.head.method || !selectedActionOwnsMethod(owner, a.head.method) ||
      isSupplementalHydrationInstruction(owner, true)) return undefined;
  const connector = connectiveSigns.get(link), first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  if (!connector || first.span.end !== connector.span.start || connector.span.end !== second.span.start ||
      !closed(first) || !closed(second)) return undefined;
  const procedural = { ...amount!, attachmentClass: "procedure" as const };
  const scopedMethod = { ...method, headClass: "procedure" as const };
  const scopedDaughter: HpsgSynsem = { ...b,
    head: { ...b.head, dose: undefined, method: scopedMethod,
      route: b.head.route ? { ...b.head.route, attachmentClass: "procedure" } : undefined },
    valence: { ...b.valence, instructionAmounts: (b.valence.instructionAmounts ?? [{ dose: amount! }]).map(item =>
      item.dose.actionBinding?.argument === binding.argument &&
      selectedActionOrigin(item.dose.actionBinding.frame) === selectedActionOrigin(frame)
        ? { ...item, dose: procedural, method: scopedMethod } : item) }
  };
  const selectedScope = selectEventDaughters(scopedDaughter, actions, undefined, scopedMethod, undefined, a);
  if (selectedScope.head.schedule || selectedScope.cont.eventSelections?.some(event =>
      event.representation !== "instruction")) return undefined;
  const scoped = changedMember(right, selectedScope);
  const marked = combineSigns(connector, memberSigns.get(scoped)!, context.deps,
    "hpsg.cx.utterance.marked-hydration-advice");
  const selected = marked && combineSigns(first, marked, context.deps,
    "hpsg.cx.utterance.hydration-advice");
  if (!selected || !closed(selected) || selected.synsem.head.dose !== primary ||
      !selected.synsem.valence.instructionActions?.some(action =>
        selectedActionOrigin(action) === selectedActionOrigin(frame) &&
        frame.args.every(argument => action.args.indexOf(argument) >= 0 ||
          argument.role === AdviceArgumentRole.Duration && action.args.some(value => equalStructuredValues(value, argument)))) ||
      !selected.synsem.valence.instructionAmounts?.some(item =>
        item.dose.attachmentClass === "procedure" && item.dose.actionBinding?.argument === binding.argument &&
        item.dose.actionBinding.nominal === nominal &&
        selectedActionOrigin(item.dose.actionBinding.frame) === selectedActionOrigin(frame))) return undefined;
  const result: HpsgUtteranceMember = { ...left, synsem: selected.synsem, daughters: undefined, daughterLinks: undefined,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
  memberSigns.set(result, selected);
  return result;
}
/** Complete medication reference advice qualifies the selected Amount.
 * Retain its actual Object, manner and generic meal qualifier. */
function fuseMedicationReferenceAdvice(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const a = left.synsem, b = right.synsem, dose = a.head.dose;
  const reference = b.head.method?.doseReference;
  const clinical = a.cont.clinicalAdjunct, adviceClinical = b.cont.clinicalAdjunct;
  const sameClinicalSource = (item: HpsgClinicalAdjunctFeature["evidence"][number],
    other: HpsgClinicalAdjunctFeature["evidence"][number]) => Boolean(item.ranges[0] && other.ranges[0] &&
      item.kind === other.kind && equalStructuredValues(item.ranges[0], other.ranges[0]));
  // The same actual selected predicate may reach its reference through a
  // different conjunction proof. Every clinical fact and owning source must
  // agree; the ordinary daughter unifier retains both complete evidence lists.
  const sharedClinicalScope = clinical && adviceClinical && clinical.condition &&
    clinical.condition === adviceClinical.condition &&
    equalStructuredValues({ ...clinical, evidence: adviceClinical.evidence }, adviceClinical) &&
    clinical.evidence.length > 0 && adviceClinical.evidence.length > 0 &&
    clinical.evidence.every(item => adviceClinical.evidence.some(other => sameClinicalSource(item, other))) &&
    adviceClinical.evidence.every(item => clinical.evidence.some(other => sameClinicalSource(item, other)));
  if (!dose || dose.defaulted || dose.attachmentClass === "procedure" || !reference ||
      reference.unit !== undefined && dose.unit !== reference.unit || b.head.dose || b.valence.prn ||
      adviceClinical && !equalStructuredValues(clinical, adviceClinical) && !sharedClinicalScope ||
      b.cont.guard || b.cont.scopedAdministrations?.length ||
      !(link.kind === "independent" || link.kind === "coordination" && link.implicit) ||
      !equalStructuredValues(left.choice, right.choice)) return undefined;
  const actions = b.valence.instructionActions, frame = actions?.length === 1 ? actions[0] : undefined;
  const event = b.cont.eventSelections?.length === 1 ? b.cont.eventSelections[0] : undefined;
  const meal = event?.kind === "complement" && event.owner === frame &&
    !event.coordination && !event.alternativeDaughters && event.daughters.length === 1 &&
    !event.daughters[0].quantity && event.daughters[0].relation === AdviceRelation.With &&
    event.daughters[0].nominal.event?.timing === EventTiming.Meal &&
    event.timing?.schedule.when?.length === 1 && event.timing.schedule.when[0] === EventTiming.Meal &&
    equalStructuredValues(b.head.schedule, { ...event.timing.schedule, attachmentClass: "administration" })
    ? event.timing : undefined;
  // The actual medication Object and its selected occurrence Event can
  // discharge an earlier Amount even for an unqualified product Theme.
  // An unmeasured beverage, independent amount or bare heading cannot.
  const timed = dose.actionBinding && !dose.actionBinding.preparation && frame &&
    frame === reference.frame && b.head.method && selectedActionOwnsMethod(frame, b.head.method) &&
    frame.predicate.semanticClass === "ingest" && event?.owner === frame &&
    event.kind === "complement" && event.timing && !event.coordination &&
    !event.alternativeDaughters && event.daughters.length === 1 &&
    event.timing.schedule.when?.length === 1 && !meal &&
    equalStructuredValues(b.head.schedule, { ...event.timing.schedule, attachmentClass: "administration" })
    ? event.timing : undefined;
  if (!frame || !timed && (!reference.unit || b.head.schedule && !meal) ||
      selectedActionOrigin(frame) !== selectedActionOrigin(reference.frame) ||
      frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution ||
      frame.args.indexOf(reference.argument) < 0 || frame.args.length < 2 ||
      frame.args.some(argument => argument !== reference.argument &&
        !(argument.role === AdviceArgumentRole.Manner && !argument.quantity ||
          argument.role === AdviceArgumentRole.Time && (meal?.arguments.some(value => equalStructuredValues(value, argument)) ||
            timed?.arguments.some(value => value.span && argument.span && value.relation === argument.relation &&
              value.span.start === argument.span.start && value.span.end === argument.span.end)) ||
          argument.relation === AdviceRelation.With &&
          (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material))))
    return undefined;
  const connector = connectiveSigns.get(link), first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  const amount = dose.actionBinding?.argument.span ??
    (a.valence.temporal?.doseRanges?.length === 1 ? a.valence.temporal.doseRanges[0] : undefined);
  if (!amount || left.sourceRange.start > amount.start || amount.end > left.sourceRange.end ||
      !connector || first.span.end !== connector.span.start || connector.span.end !== second.span.start ||
      !closed(first) || !closed(second)) return undefined;
  // This actual reference construction owns its delimiter as an adjunct
  // marker. It does not open another coordination or temporal relation.
  const marked = clauseMother(connector, second, second.synsem,
    "hpsg.cx.utterance.marked-medication-reference-advice");
  const selected = marked && combineSigns(first, marked, context.deps,
    "hpsg.cx.utterance.medication-reference-advice");
  if (!selected || !closed(selected)) return undefined;
  if (timed) {
    const current = selectedActionOccurrences(selected.synsem.valence.instructionActions ?? []).current(frame);
    const bound = selected.synsem.head.dose?.actionBinding;
    if (!current || !bound || bound.argument !== dose.actionBinding!.argument ||
        bound.administration !== current || current.args.indexOf(reference.argument) < 0 ||
        !selected.synsem.head.method || !selectedActionOwnsMethod(current, selected.synsem.head.method) ||
        !selected.synsem.cont.eventSelections?.some(item => item.owner === current && item.timing === timed)) return undefined;
  } else if (selected.synsem.head.dose !== dose ||
      !selected.synsem.valence.instructionActions?.some(action =>
        selectedActionOrigin(action) === selectedActionOrigin(frame) &&
        frame.args.every(argument => action.args.indexOf(argument) >= 0))) return undefined;
  const result: HpsgUtteranceMember = { ...left, synsem: selected.synsem, daughters: undefined, daughterLinks: undefined,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
  memberSigns.set(result, selected);
  return result;
}

/** An actual support head and its closed condition qualify the preceding
 * measured administration. Later already scoped instructions and limits remain
 * the same selected daughters when the support obligation closes. */
function fuseSupportMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const a = left.synsem, b = right.synsem, dose = a.head.dose;
  const supports = b.valence.instructionSupports;
  const support = supports?.length === 1 ? supports[0] : undefined;
  if (!dose?.actionBinding || dose.defaulted || dose.attachmentClass === "procedure" ||
      !b.head.method?.supportVerb || b.head.dose || b.valence.site || b.valence.prn ||
      !support?.condition || support.administration ||
      b.cont.clinicalAdjunct?.condition !== support.condition.predicate ||
      left.choice || right.choice || left.allowance || right.allowance ||
      link.kind !== "independent" && link.kind !== "coordination" ||
      b.head.schedule && Object.keys(b.head.schedule).some(key =>
        key !== "cycleDayConstraint" && key !== "sourceRanges" && key !== "attachmentClass"))
    return undefined;
  const origin = selectedActionOrigin(support.frame);
  const actions = b.valence.instructionActions;
  if (!actions?.some(frame => selectedActionOrigin(frame) === origin) ||
      !selectedActionOwnsMethod(support.frame, b.head.method) ||
      actions.some(frame => selectedActionOrigin(frame) !== origin &&
        !b.cont.scopedAdministrations?.some(scope => scope.condition?.frames.some(selected =>
          selectedActionOrigin(selected) === selectedActionOrigin(frame))))) return undefined;
  const first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  const connector = connectiveSigns.get(link), connective = connector && marker(connector);
  if (!connector || !connective?.implicit ||
      connective.kind !== "independent" && connective.kind !== "coordination" ||
      first.span.end !== connector.span.start || connector.span.end !== second.span.start ||
      !closed(first) || !closed(second)) return undefined;
  const marked = clauseMother(connector, second, second.synsem,
    "hpsg.cx.utterance.marked-support-condition");
  const selected = marked && combineSigns(first, marked, context.deps,
    "hpsg.cx.utterance.support-administration");
  const administration = selectedActionOrigin(dose.actionBinding.administration ?? dose.actionBinding.frame);
  if (!selected || !closed(selected) || selected.synsem.head.dose !== dose ||
      !selected.synsem.valence.instructionSupports?.some(value =>
        selectedActionOrigin(value.frame) === origin && value.condition === support.condition &&
        value.administration === administration)) return undefined;
  const result: HpsgUtteranceMember = { ...left, synsem: selected.synsem, daughters: undefined, daughterLinks: undefined,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
  memberSigns.set(result, selected);
  return result;
}

/** A second, unmeasured occurrence of the same Method can supply a
 * Manner with an optional Site. Both belong to that occurrence.
 * Independent timing, products, choices and changed recipients stay separate. */
function localMethodManner(b: HpsgSynsem, scheduled = false) {
  const manners = b.valence.instructionManners, site = b.valence.site;
  if (manners?.length !== 1 || site && !site.range ||
      b.head.dose || !scheduled && (b.head.schedule || b.valence.temporal) || b.valence.prn || b.cont.clinicalAdjunct ||
      b.cont.guard || b.cont.scopedAdministrations?.length || b.cont.eventSelections?.length ||
      b.valence.instructionActions?.length !== 1 || b.valence.instructions?.length !== 1) return undefined;
  const manner = manners[0], frame = manner.frame, repeated = b.head.method;
  if (!repeated || repeated.headClass !== "administration" || repeated.doseReference ||
      !selectedActionOwnsMethod(frame, repeated) || frame !== b.valence.instructionActions[0] ||
      frame.polarity === AdvicePolarity.Negate || frame.modality || frame.force !== AdviceForce.Sequence ||
      frame.args.length !== (site ? 2 : 1) || frame.args.indexOf(manner.argument) < 0 ||
      manner.instruction !== b.valence.instructions[0] || manner.instruction.attachment !== "administration" ||
      site && (site.actionOwner !== frame || !frame.args.some(arg => arg.role === AdviceArgumentRole.Site &&
        arg.span && arg.span.start <= site.range!.start && arg.span.end === site.range!.end))) return undefined;
  return manner;
}

function mannerFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.valence.site && Boolean(s.valence.instructionManners?.length &&
    !s.cont.utterance && localMethodManner(s) && closed(sign));
}
function repeatedMethodManner(a: HpsgSynsem, b: HpsgSynsem) {
  const manner = localMethodManner(b), site = b.valence.site;
  if (!manner || site && a.valence.site || a.valence.instructionManners?.length) return undefined;
  const binding = a.head.dose?.actionBinding, frame = manner.frame;
  const method = a.head.method, repeated = b.head.method;
  if (!binding || binding.preparation || binding.administration && binding.administration !== binding.frame ||
      !method || !repeated || method.headClass !== "administration" ||
      !method.verb || method.verb !== repeated.verb || method.doseReference ||
      (a.head.route?.code ?? method.defaultRoute) !== (b.head.route?.code ?? site?.routeHint ?? repeated.defaultRoute) ||
      binding.frame.predicate.lemma !== frame.predicate.lemma || !selectedActionOwnsMethod(binding.frame, method) ||
      binding.frame.args.some(arg => arg.role === AdviceArgumentRole.Manner ||
        arg.role === AdviceArgumentRole.Object && arg.quantity && arg.span?.start !== binding.argument.span?.start)) return undefined;
  return manner;
}

/** An authored manner and its cadence may precede a restatement of the
 * same method with just its recipient. A separate product, dose, time,
 * guard or change of route is not a restatement. */
function repeatedMethodRecipient(a: HpsgSynsem, b: HpsgSynsem) {
  const site = b.valence.site, method = a.head.method, repeated = b.head.method;
  if (!site?.range || site.attachmentClass !== "administration" || a.valence.site ||
      !a.head.schedule || !method?.verb || method.verb !== repeated?.verb ||
      repeated.headClass !== "administration" || repeated.doseReference || b.head.dose ||
      b.head.schedule || b.valence.temporal || b.valence.prn || b.cont.guard || b.cont.condition ||
      b.cont.clinicalAdjunct && (!b.cont.clinicalAdjunct.programBoundary?.implicit ||
        b.cont.clinicalAdjunct.localRanges.length || b.cont.clinicalAdjunct.evidence.length ||
        b.cont.clinicalAdjunct.condition || b.cont.clinicalAdjunct.withholding || b.cont.clinicalAdjunct.unresolved) ||
      b.cont.scopedAdministrations?.length || a.cont.condition ||
      b.cont.instructionRelations?.length ||
      (a.head.route?.code ?? method.defaultRoute) !==
      (b.head.route?.code ?? site.routeHint ?? repeated.defaultRoute)) return undefined;
  const manner = localMethodManner(a, true);
  const frame = b.valence.instructionActions?.[0];
  if (!manner || !frame || !selectedActionOwnsMethod(frame, repeated) ||
      frame.predicate.lemma !== manner.frame.predicate.lemma || frame.args.length !== 1 ||
      frame.force !== AdviceForce.Sequence || frame.polarity === AdvicePolarity.Negate || frame.modality ||
      b.cont.eventSelections?.some(event => event.owner ? selectedActionOrigin(event.owner) === selectedActionOrigin(frame) :
        event.representation !== "instruction" || b.valence.instructionActions?.length === 1))
    return undefined;
  return selectsCompleteSite(frame, site) ? frame : undefined;
}

/** An unfilled Time argument can be supplied by a repeated Method.
 * Require the bound administration itself, and the dependent's own
 * temporal argument. A second recurrence or an explicit Amount has an
 * independent head, even when the two Methods happen to agree. */
function repeatedMethodTime(a: HpsgSynsem, b: HpsgSynsem) {
  const binding = a.head.dose?.actionBinding, method = a.head.method, repeated = b.head.method;
  const frame = b.valence.instructionActions?.length === 1 && b.valence.instructionActions[0];
  const target = a.head.schedule, schedule = b.head.schedule;
  if (!binding || binding.preparation || binding.administration && binding.administration !== binding.frame ||
      !method?.verb || method.headClass !== "administration" || method.doseReference ||
      !repeated || repeated.verb !== method.verb || repeated.headClass !== "administration" || repeated.doseReference ||
      (a.head.route?.code ?? method.defaultRoute) !== (b.head.route?.code ?? repeated.defaultRoute) ||
      !frame || frame.polarity === AdvicePolarity.Negate || frame.modality || frame.force !== AdviceForce.Sequence ||
      frame.predicate.lemma !== binding.frame.predicate.lemma || !selectedActionOwnsMethod(binding.frame, method) ||
      !selectedActionOwnsMethod(frame, repeated) || b.head.dose || b.valence.prn || b.valence.site ||
      b.valence.instructionCondition || b.cont.condition || b.cont.guard || b.cont.scopedAdministrations?.length ||
      b.cont.clinicalAdjunct || !schedule || target?.when?.length || target?.timeOfDay?.length ||
      target?.activityTiming?.length || a.cont.eventSelections?.length ||
      Object.keys(schedule).some(key => key !== "sourceRanges" && key !== "attachmentClass" &&
        key !== "when" && key !== "timeOfDay")) return undefined;
  return frame;
}

/** A repeated qualifying head restricts the preceding administration.
 * Select the same marked daughter and ordinary adjunct unification. */
function fuseRepeatedQualifierMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  if (left.choice || right.choice || left.allowance || right.allowance ||
      link.kind !== "independent" && link.kind !== "coordination") return undefined;
  const dose = left.synsem.head.dose;
  const target = !dose && !link.condition && link.kind === "independent" && link.implicit &&
    repeatedMethodRecipient(left.synsem, right.synsem);
  if (!target && (!dose || dose.defaulted || dose.attachmentClass === "procedure")) return undefined;
  const first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  const connector = connectiveSigns.get(link);
  if (!connector || first.span.end !== connector.span.start || connector.span.end !== second.span.start ||
      !closed(first) || !closed(second)) return undefined;
  const manner = link.implicit && repeatedMethodManner(first.synsem, second.synsem);
  const qualifier = !manner && !target && link.implicit && second.synsem.head.schedule?.eventAlternatives?.length
    ? selectRetainedEventArguments(second.synsem, second.synsem, context) : second.synsem;
  const events = manner ? second.synsem.cont.eventSelections : target ? undefined : repeatedEventHeadAdjunct(qualifier);
  const time = !target && !manner && link.implicit && repeatedMethodTime(first.synsem, second.synsem);
  const clocks = time && !events && second.synsem.valence.temporal?.clocks;
  const clock = clocks && clocks.length === 1 ? clocks[0] : undefined;
  if (!manner && !events && !target && !(time && clock?.owner && clock.selectedScope === "administration" &&
      selectedActionOrigin(clock.owner) === selectedActionOrigin(time) && clock.arguments?.length &&
      clock.arguments.length === time.args.length &&
      time.args.every(arg => arg.role === AdviceArgumentRole.Time && clock.arguments!.some(actual => equalStructuredValues(actual, arg))))) return undefined;
  // The link retains its typed polarity even when its actual connector is
  // the composed punctuation-plus-linker daughter.
  const connective = link;
  const generic = events?.length === 1 && events[0].daughters.length === 1 &&
    events[0].daughters[0].nominal.event?.timing === EventTiming.Meal ? events[0] : undefined;
  const accompaniment = generic?.daughters[0].relation === AdviceRelation.With;
  if (!connective || connective.kind !== "independent" && connective.kind !== "coordination" ||
      !connective.implicit && !(accompaniment && connective.kind === "coordination")) return undefined;
  // This construction selects the actual delimiter as the adjunct marker.
  // Ordinary independent utterance daughters remain available to other heads.
  const marked = clauseMother(connector, second, events ? qualifier : second.synsem,
    manner || target ? "hpsg.cx.utterance.marked-manner-site" : "hpsg.cx.utterance.marked-event-choice");
  const selected = marked && combineSigns(first, marked, context.deps,
    manner || target ? "hpsg.cx.utterance.repeated-manner-site" : "hpsg.cx.utterance.repeated-event-administration");
  if (!selected || !closed(selected) || selected.synsem.head.dose !== dose) return undefined;
  if (target && (!selected.synsem.head.schedule || !selected.synsem.valence.site?.actionOwner ||
      selectedActionOrigin(selected.synsem.valence.site.actionOwner) !== selectedActionOrigin(target))) return undefined;
  if (manner && (selected.synsem.valence.site?.actionOwner !== manner.frame ||
      (selected.synsem.valence.instructionManners?.indexOf(manner) ?? -1) < 0 ||
      (selected.synsem.valence.instructions?.indexOf(manner.instruction) ?? -1) < 0)) return undefined;
  // A Time daughter already discharged as a Clock qualifier has no
  // independent occurrence. Keep the actual selected Event and recipient.
  const qualified = generic?.timing?.schedule.when?.length && first.synsem.head.schedule?.timeOfDay?.length &&
    selected.synsem.cont.eventSelections?.some(event => event.source === generic.source && event.timing &&
      !event.timing.schedule.when?.length && event.owner === generic.owner);
  if (clock && (!selected.synsem.valence.temporal?.clocks?.some(item =>
      item.sourceRange === clock.sourceRange && item.owner && clock.owner &&
      selectedActionOrigin(item.owner) === selectedActionOrigin(clock.owner)) ||
      !clock.values.every(value => selected.synsem.head.schedule?.timeOfDay?.some(actual => actual === value)))) return undefined;
  if (generic && !qualified && !time && (!accompaniment || first.synsem.head.schedule?.when?.length)) {
    const owner = dose?.actionBinding && selectedActionOrigin(dose.actionBinding.frame);
    // This is the existing selected generic-to-specific Event refinement,
    // not ordinary merging of another unquantified administration.
    if (!owner || !selected.synsem.cont.eventSelections?.some(event =>
        event.source === generic.source &&
        event.administration?.refines?.start === owner.span.start &&
        event.administration.refines.end === owner.span.end)) return undefined;
  } else if (generic && !selected.synsem.cont.eventSelections?.some(event =>
      event.source === generic.source && event.owner && generic.owner &&
      selectedActionOrigin(event.owner) === selectedActionOrigin(generic.owner))) return undefined;
  const result: HpsgUtteranceMember = { ...left, synsem: selected.synsem, daughters: undefined, daughterLinks: undefined,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
  memberSigns.set(result, selected);
  return result;
}

/** Local argument evidence is the same whether the preparation
 * precedes another dose or occupies a separate alternative. */
function independentlyScheduledPreparation(s: HpsgSynsem, alternative = false): boolean {
  const dose = s.head.dose, bound = dose?.actionBinding;
  const span = bound?.argument.span, ranges = s.valence.temporal?.doseRanges;
  return !!(dose && bound?.preparation && !bound.administration && s.head.schedule &&
    (dose.attachmentClass === "procedure" || span && ranges?.length === 1 &&
      ranges[0].start === span.start && ranges[0].end === span.end) &&
    !s.head.method && !s.cont.condition && !s.cont.guard && !s.valence.prn && !s.cont.clinicalAdjunct &&
    !bound.frame.polarity && !bound.frame.modality && intrinsicPreparationAmount(dose) &&
    (s.valence.temporal?.recurrenceRanges?.some(range => internalPreparationCadence(bound.frame, range)) ||
      alternative && bound.frame.args.some(a => a.span?.end === bound.frame.span.end &&
        (a.role === AdviceArgumentRole.Substance || a.role === AdviceArgumentRole.Material) && a.relation) &&
      s.valence.temporal?.recurrenceRanges?.some(range => bound.frame.span.end <= range.start)));
}

function independentlyScheduledRecipient(s: HpsgSynsem): boolean {
  const dose = s.head.dose, temporal = s.valence.temporal;
  return !!(dose && !dose.defaulted && dose.attachmentClass !== "procedure" &&
    s.head.method?.headClass !== "procedure" && (!dose.actionBinding?.preparation || dose.actionBinding.administration) &&
    s.head.schedule && temporal?.doseRanges?.length === 1 &&
    (temporal.recurrenceRanges?.length || temporal.clocks?.length || temporal.eventAnchors?.length ||
      s.head.schedule.calendarEvents?.length || s.head.schedule.dayOfWeek?.length && temporal.constraints?.length));
}

/** Only an independently timed, authored dose can close the local
 * argument of an earlier non-dose preparation. The same typed evidence
 * bars phase inheritance before those measured daughters compose. */
function localPreparationBeforeDose(
  original: HpsgSynsem, b: HpsgSynsem, link: HpsgUtteranceLink
): boolean {
  const span = original.head.dose?.actionBinding?.argument.span;
  const ranges = original.valence.temporal?.doseRanges;
  if (!span || link.condition || link.kind === "alternative") return false;
  const local = preparationDayChoice(original);
  return (local ? local.days[local.days.length - 1].sourceRange.end <= link.sourceRange.start :
    link.kind === "sequence" && !link.implicit && ranges?.length === 1 &&
    span.start === ranges[0].start && span.end === ranges[0].end) &&
    independentlyScheduledPreparation(original) && independentlyScheduledRecipient(b);
}

/** A lexical preparation and the numeric daughter licensed by
 * its own argument carry the same intrinsic role. */
function preparationWithLocalCadence(
  original: HpsgSynsem, context: HpsgClauseContext
): HpsgSynsem {
  const dose = original.head.dose!;
  return localPreparationSchedule({ ...original,
    head: { ...original.head, dose: { ...dose, attachmentClass: "procedure" } },
    valence: { ...original.valence, temporal: { ...original.valence.temporal, doseRanges: undefined } }
  }, context.deps.sourceText, true);
}

/** An independently scheduled dose is an alternative to a completed
 * procedure only when all of its own arguments are accounted for. */
function measuredAlternative(sign: HpsgSign): boolean {
  const { head, valence } = sign.synsem;
  if (!independentlyScheduledRecipient(sign.synsem)) return false;
  const amount = doseSource(sign);
  const ranges = [amount, head.method?.sourceRange, head.route?.sourceRange, valence.site?.range,
    ...(head.route?.sourceRanges ?? []), ...(head.schedule?.sourceRanges ?? [])];
  return sign.tokens.every((t, i) => ranges.some(r => r && r.start <= t.sourceStart && t.sourceEnd <= r.end) ||
    i === 0 && sign.construction?.kind === "head-marker" && sign.construction.leftType === "connector-sign" &&
    amount?.start === sign.tokens[1]?.sourceStart && MEDICATION_OBJECT_FILLERS.has(normalizeTokenLower(t)));
}

/** The actual reference Time makes its measured action a continuation of the
 * preceding instruction program. The existing reference binder selects its
 * primary administration; no follow-up date or second regimen is invented. */
function fuseReferencedMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const original = left.synsem, b = right.synsem, dose = original.head.dose;
  const bound = dose?.actionBinding, target = b.valence.site;
  // A provisional preparation can close on an adjacent process before
  // the actual application is available. Retain that process and its Site
  // while offering only the preparation's Amount to the ordinary binder.
  const local = bound?.preparation && bound.administration && !original.head.schedule &&
    link.kind === "sequence" && !link.implicit && !link.condition && !original.head.route?.sourceRange &&
    original.head.method?.procedureHead && original.valence.site?.actionOwner === bound.administration &&
    selectedActionOwnsMethod(bound.administration, original.head.method) && b.head.method?.applicationVerb && target?.actionOwner &&
    selectedReciprocalPreparation(bound.administration, target.actionOwner, target, b.head.dose) &&
    selectedActionOwnsMethod(target.actionOwner, b.head.method) &&
    unqualifiedRecipient(original) && unqualifiedRecipient(b);
  if (local && bound && dose) left = scopedProcedureMember(left, {
    ...original, head: { ...original.head, dose: {
      ...dose, actionBinding: { ...bound, administration: undefined },
      // A separately measured application leaves the preparation Amount
      // on its own Action, which must already be a closed daughter.
      attachmentClass: b.head.dose ? "procedure" : dose.attachmentClass
    } }
  }, true, true);
  // Once the other endpoint has its own timed dose, a provisional
  // numeric daughter can close against its actual preparatory license.
  // A separately dose-defining Action keeps its own administration.
  let timed = false;
  if (dose && localPreparationBeforeDose(original, b, link)) {
    const selected = preparationWithLocalCadence(original, context);
    if (!selected.head.schedule) {
      left = changedMember(left, selected);
      timed = true;
    }
  }
  const a = left.synsem, binding = a.head.dose?.actionBinding;
  const followUp = b.head.dose?.actionBinding;
  const preparation = binding?.preparation && !b.head.dose &&
    (!binding.administration || link.implicit && !link.condition && boundApplicationSupport(a, b)) &&
    b.head.method?.sourceRange && (link.kind === "coordination" || link.kind === "sequence" || link.kind === "independent");
  const preparedAction = binding?.preparation && !binding.administration
    ? a.valence.instructionActions?.find(action =>
      selectedActionOrigin(action) === selectedActionOrigin(binding.frame)) : undefined;
  const amountRange = followUp ? followUp.argument.span
    : b.valence.temporal?.doseRanges?.length === 1 ? b.valence.temporal.doseRanges[0] : undefined;
  // An untimed or locally timed preparation can accompany a different, authored Amount. The
  // ordinary daughter unifier must retain that administration's actual owner.
  const independentPreparation = Boolean(preparedAction && b.head.dose && amountRange &&
    right.sourceRange.start <= amountRange.start && amountRange.end <= right.sourceRange.end &&
    (!a.head.method || local) && !a.head.schedule && !a.valence.prn && !a.cont.guard &&
    !a.cont.clinicalAdjunct && !a.cont.scopedAdministrations?.length &&
    preparedAction.polarity !== AdvicePolarity.Negate && !preparedAction.modality &&
    preparedAction.force !== AdviceForce.Warning && preparedAction.force !== AdviceForce.Caution &&
    (timed || !a.valence.instructionActions?.some(action => action.args.some(argument => temporalArgument(argument, action)))) &&
    b.head.dose.attachmentClass !== "procedure" && b.head.method?.headClass !== "procedure" &&
    (followUp ? b.head.method?.sourceRange &&
      selectedActionOwnsMethod(followUp.administration ?? followUp.frame, b.head.method)
      : !b.head.method && !b.head.dose.defaulted && b.head.dose.unit &&
        (timed || b.head.route?.sourceRange && b.head.route.attachmentClass !== "procedure")) &&
    (link.kind === "sequence" || link.kind === "coordination" || link.kind === "independent"));
  const reference = (link.kind === "sequence" || link.kind === "independent") && binding && followUp &&
    b.valence.instructionReferences?.some(value => selectedActionOrigin(value.frame) ===
      selectedActionOrigin(followUp.administration ?? followUp.frame));
  if (!binding || (!preparation && !independentPreparation && !reference) ||
      !equalStructuredValues(left.choice, right.choice)) return undefined;
  const connector = connectiveSigns.get(link), first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  if (!connector || first.span.end !== connector.span.start || connector.span.end !== second.span.start ||
      independentPreparation && (!closed(first) || !closed(second))) return undefined;
  // The marker selects its complement before an antecedent is known.
  // The second step also depends on the actual antecedent and its demand.
  const marked = selectedDaughter(context, connector, second, "marker", Number(independentPreparation), () => {
    const value = unifySynsem(connector.synsem, second.synsem, context.deps);
    return value && clauseMother(connector, second, value, independentPreparation
      ? "hpsg.cx.utterance.marked-preparation-administration" : "hpsg.cx.utterance.marked-reference-action");
  });
  if (!marked) return undefined;
  const required = preparation && canPlanNativeUnification(context.deps) && nativeDependencyOptions(context)
    ? "preparation-use" : undefined;
  const selected = selectedDaughter(context, first, marked, "reference",
    Number(independentPreparation) | Number(!!required) << 1, () => combineSigns(first, marked, context.deps,
      independentPreparation ? "hpsg.cx.utterance.preparation-administration" : "hpsg.cx.utterance.referenced-action",
      undefined, undefined, undefined, required));
  const primary = selected?.synsem.head.dose?.actionBinding;
  if (!selected || !closed(selected)) return undefined;
  if (independentPreparation) {
    const dose = selected.synsem.head.dose, method = selected.synsem.head.method;
    if (!dose || dose !== b.head.dose || (followUp
      ? !primary || primary.argument !== followUp.argument ||
        selectedActionOrigin(primary.administration ?? primary.frame) !==
          selectedActionOrigin(followUp.administration ?? followUp.frame) ||
        !method || !selectedActionOwnsMethod(followUp.administration ?? followUp.frame, method)
      : method !== undefined)) return undefined;
    if (!a.valence.instructionActions?.every(action =>
      selected.synsem.valence.instructionActions?.some(retained =>
        selectedActionOrigin(retained) === selectedActionOrigin(action) &&
        action.args.every(argument => retained.args.indexOf(argument) >= 0)))) return undefined;
  } else {
    if (!primary) return undefined;
    if (preparation) {
      if (!primary.preparation || !primary.administration ||
          selectedActionOrigin(primary.frame) !== selectedActionOrigin(binding.frame) ||
          !selectedActionOwnsMethod(primary.administration, b.head.method!) &&
          !(b.head.method?.supportVerb && a.head.method?.applicationVerb &&
            selectedActionOwnsMethod(primary.administration, a.head.method) &&
            selected.synsem.valence.site?.actionOwner === primary.administration &&
            selected.synsem.valence.instructionSupports?.some(support =>
              support.administration === primary.administration &&
              selectedActionOwnsMethod(support.frame, b.head.method!)))) return undefined;
    } else if (selectedActionOrigin(primary.administration ?? primary.frame) !==
        selectedActionOrigin(binding.administration ?? binding.frame)) return undefined;
  }
  const result: HpsgUtteranceMember = { ...left, synsem: selected.synsem, daughters: undefined, daughterLinks: undefined,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
  memberSigns.set(result, selected);
  return result;
}
function sameFields(left: object | undefined, right: object | undefined, ignored: ReadonlySet<string>): boolean {
  if (left === right) return true;
  const a = left as Record<string, unknown> | undefined, b = right as Record<string, unknown> | undefined;
  for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]))
    if (!ignored.has(key) && !equalStructuredValues(a?.[key], b?.[key])) return false;
  return true;
}
const AMOUNT_SOURCE = new Set(["actionBinding", "defaulted", "defaultedUnit"]);
const METHOD_SOURCE = new Set(["sourceRange", "sourceRanges"]);
const ROUTE_SOURCE = new Set(["sourceRange", "sourceRanges", "attachmentClass"]);
const TIMING_SOURCE = new Set(["sourceRanges", "attachmentClass"]);
const TIMING_OUTSIDE_COURSE = new Set([...TIMING_SOURCE, ...COURSE]);
const ANCHOR_SOURCE = new Set(["when", "timeOfDay", "sourceRanges", "attachmentClass"]);
const WINDOW_SOURCE = new Set(["eventWindow", "period", "periodUnit", "timingCode", "sourceRanges", "attachmentClass"]);
/** A punctual Event can fill the start of the same administration's
 * recurring window. Both lexical Amounts are retained as daughters. */
function selectedWindowOrigin(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink
): boolean {
  if (link.kind !== "sequence" || link.implicit || !link.phaseBoundary || link.condition ||
      left.choice || right.choice || left.allowance || right.allowance || left.daughters || right.daughters) return false;
  const a = left.synsem, b = right.synsem, x = a.head.schedule, y = b.head.schedule;
  const window = y?.eventWindow;
  if (!window || window.start === window.end || x?.when?.length !== 1 || x.when[0] !== window.start ||
      x.timeOfDay?.length || !sameFields(x, undefined, ANCHOR_SOURCE) || !sameFields(y, undefined, WINDOW_SOURCE) ||
      !y.period || y.periodUnit !== FhirPeriodUnit.Hour && y.periodUnit !== FhirPeriodUnit.Minute &&
      y.periodUnit !== FhirPeriodUnit.Second) return false;
  // The later measured interval must depend on this actual head. A second
  // lexical governor, a separate course or a changed Amount keeps its phase.
  const dose = a.head.dose, following = b.head.dose, owner = dose?.actionBinding?.frame;
  if (!owner || !dose || !following || !dose.unit || dose.value === undefined || dose.range ||
      dose.comparator || dose.clinicalQuantity || dose.defaulted || following.defaulted ||
      dose.actionBinding?.preparation || following.actionBinding || a.head.method?.headClass !== "administration" ||
      b.head.method !== a.head.method || b.valence.instructionActions?.length ||
      a.valence.instructionActions?.length !== 1 || a.valence.instructionActions[0] !== owner ||
      owner.polarity === AdvicePolarity.Negate || owner.force !== AdviceForce.Sequence ||
      a.valence.prn || a.cont.clinicalAdjunct || a.cont.guard || a.cont.regimenAdjustment ||
      b.cont.regimenAdjustment || a.cont.scopedAdministrations?.length) return false;
  const event = a.cont.eventSelections?.length === 1 && a.cont.eventSelections[0];
  const cadence = b.valence.temporal, amounts = cadence?.doseRanges, ranges = cadence?.recurrenceRanges;
  return !!event && event.owner === owner && event.representation === "schedule" &&
    event.timing?.schedule.when?.length === 1 && event.timing.schedule.when[0] === window.start &&
    event.source.end <= link.sourceRange.start && !!cadence?.independentCadence &&
    amounts?.length === 1 && ranges?.length === 1 && link.sourceRange.end <= amounts[0].start &&
    amounts[0].end <= ranges[0].start && ranges[0].end <= right.sourceRange.end;
}
function fuseTimedMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink, context: HpsgClauseContext,
  completeSource: boolean
): HpsgUtteranceMember | undefined {
  const a = left.synsem, b = right.synsem;
  const origin = completeSource && b.head.schedule?.eventWindow && selectedWindowOrigin(left, right, link);
  if (!origin && (link.kind !== "coordination" || left.phase !== right.phase) ||
      !a.head.dose || !b.head.dose) return undefined;
  const method = a.head.method ?? b.head.method;
  const omitted = a.head.method ? b : a, headed = a.head.method ? a : b;
  const omittedBinding = omitted.head.dose?.actionBinding;
  // An omitted head uses the same actual administration compatibility as
  // ordinary ellipsis; an independently owned Amount keeps its own head.
  const compatibleMethod = a.head.method && b.head.method
    ? sameFields(a.head.method, b.head.method, METHOD_SOURCE)
    : !method || method.headClass !== "procedure" && administrationHeadCompatible(omitted, headed) &&
      (!omittedBinding || selectedActionOwnsMethod(
        omittedBinding.administration ?? omittedBinding.frame, method));
  const from = doseSource(memberSigns.get(left)!), to = doseSource(memberSigns.get(right)!);
  // A selected conditional branch retains its authored administrations.
  // An actual shared Amount can still govern multiple coordinated Times.
  const sharedAmount = from && to && from.start === to.start && from.end === to.end;
  // Two saturated governors do not share one Amount just because their
  // quantities agree. Keep each selected Action with its own Time.
  // Once a warning has selected separate Dose occurrences, collapsing
  // their Times would also collapse the recipients of that very warning.
  if (!sharedAmount && (distinctMeasuredAdministrations(a, b) ||
      from && to && a.valence.instructionActions?.some(action =>
        action.force === AdviceForce.Warning && action.polarity === AdvicePolarity.Negate &&
        b.valence.instructionActions?.some(other => selectedActionOrigin(other) === selectedActionOrigin(action)))))
    return undefined;
  if ((left.choice || right.choice) && !sharedAmount ||
      !sameFields(a.head.dose, b.head.dose, AMOUNT_SOURCE) ||
      !compatibleMethod ||
      !sameFields(a.head.route, b.head.route, ROUTE_SOURCE) ||
      (a.head.route?.attachmentClass ?? "administration") !== (b.head.route?.attachmentClass ?? "administration") ||
      !equalStructuredValues(a.valence.site, b.valence.site) ||
      !equalStructuredValues(a.valence.prn, b.valence.prn) ||
      !equalStructuredValues(a.cont.clinicalAdjunct, b.cont.clinicalAdjunct) ||
      !equalStructuredValues(a.cont.scopedAdministrations, b.cont.scopedAdministrations) ||
      !equalStructuredValues(a.cont.guard, b.cont.guard) ||
      !equalStructuredValues(left.choice, right.choice) ||
      !origin && !sameFields(a.head.schedule, b.head.schedule, ANCHOR_SOURCE)) return undefined;
  const x = a.head.schedule, y = b.head.schedule;
  if (!x || !y || !origin && (!(x.when?.length || x.timeOfDay?.length) || !(y.when?.length || y.timeOfDay?.length) ||
      equalStructuredValues(x.when, y.when) && equalStructuredValues(x.timeOfDay, y.timeOfDay))) return undefined;
  if (x.attachmentClass && y.attachmentClass && x.attachmentClass !== y.attachmentClass) return undefined;
  const first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  // The selected Event is still the actual Action argument. Its window
  // supplies the occurrence, so it adds no independent punctual frequency.
  const initial = origin ? { ...a, head: { ...a.head, schedule: { ...x, when: undefined } } } : first.synsem;
  const synsem = unifySynsem(initial, second.synsem, context.deps);
  const selected = synsem && clauseMother(first, second, synsem,
    origin ? "hpsg.cx.regimen.interval-window-origin" : "hpsg.cx.regimen.coordinated-timing-anchors");
  if (!selected) return undefined;
  const markerTokens = context.tokens.filter(token => link.sourceRange.start <= token.sourceStart &&
    token.sourceEnd <= link.sourceRange.end);
  const consumed = new Set(selected.consumedTokenIndices);
  for (const token of markerTokens) consumed.add(token.index);
  const sign = { ...selected, consumedTokenIndices: [...consumed],
    tokens: [...selected.tokens, ...markerTokens].sort((a, b) => a.index - b.index) };
  const aDaughters = left.daughters ?? [left], bDaughters = right.daughters ?? [right];
  const value: HpsgUtteranceMember = { ...left, synsem: selected.synsem,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end },
    daughters: [...aDaughters, ...bDaughters],
    daughterLinks: [...(left.daughterLinks ?? []), movedLink(link, aDaughters.length - 1, aDaughters.length, null),
      ...(right.daughterLinks ?? []).map(edge => movedLink(edge, edge.from + aDaughters.length, edge.to + aDaughters.length,
        edge.cadenceDonor === undefined ? undefined : edge.cadenceDonor + aDaughters.length))] };
  memberSigns.set(value, sign);
  return value;
}
function unqualifiedRecipient(synsem: HpsgSynsem): boolean {
  return !synsem.cont.guard && !synsem.cont.condition && !synsem.cont.clinicalAdjunct &&
    !synsem.cont.scopedAdministrations?.length && !synsem.valence.prn;
}
/** The actual locative Object can close as a measured recipient coordination.
 * Unlike head ellipsis alone, this has one selected governor and complete
 * nominal coverage through the actual Site, conjunction, side and Amount. */
function coordinatedRecipientDomain(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, connector: HpsgSign
): HpsgRecipientDomain | undefined {
  const first = left.synsem, second = right.synsem, method = first.head.method;
  const a = first.head.dose, b = second.head.dose, binding = a?.actionBinding;
  const site = first.valence.site, lateral = second.valence.site;
  const marker = connector.synsem.cont.coordinationMarker;
  if (!binding || binding.preparation || !method || method.headClass === "procedure" ||
      !a || !b || b.defaulted || b.attachmentClass === "procedure" || a.unit !== b.unit ||
      !site?.range || !lateral?.range || site.lateralComplement ||
      marker?.coordination !== "conjunction" || marker.implicit ||
      second.valence.instructionActions?.length || b.actionBinding ||
      left.choice || right.choice || !unqualifiedRecipient(first) || !unqualifiedRecipient(second)) return undefined;
  const owner = first.valence.instructionActions?.find(action =>
    selectedActionOrigin(action) === selectedActionOrigin(binding.administration ?? binding.frame));
  if (!owner || owner.polarity === AdvicePolarity.Negate || owner.modality ||
      owner.force !== AdviceForce.Sequence || !selectedActionOwnsMethod(owner, method) ||
      !owner.args.some(argument => argument === binding.argument)) return undefined;
  const leftSign = memberSigns.get(left)!, rightSign = memberSigns.get(right)!;
  const amount = doseSource(rightSign), ownAmount = binding.argument.span;
  const nominalSite = site.nominalRange ?? site.range, link = marker.sourceRange;
  if (!amount || !ownAmount || !link || ownAmount.end > nominalSite.start ||
      nominalSite.end > link.start || link.end > lateral.range.start ||
      amount.start < right.sourceRange.start || amount.end > right.sourceRange.end) return undefined;
  // With two overt locatives, the first Object closes at the second
  // Amount. Its own governed Site completes that conjunct. Only the same
  // head and an actual trailing cadence can license the shared Time.
  const paired = !lateral.lateralComplement;
  if (paired) {
    const cadence = second.valence.temporal?.recurrenceRanges;
    if (second.head.method !== method || !site.locativeGovernor ||
        site.locativeGovernor !== lateral.locativeGovernor || !site.coding?.code || !lateral.coding?.code ||
        site.attachmentClass === "procedure" || lateral.attachmentClass === "procedure" ||
        first.valence.temporal?.independentCadence || amount.end > lateral.range.start ||
        !cadence?.length || cadence.some(range => range.start < lateral.range!.end)) return undefined;
  } else if (second.head.method) return undefined;
  const candidates = owner.args.filter(argument => {
    const span = argument.span;
    if ((argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) ||
        !span || argument.coding || argument.codings?.length || argument.conceptId || argument.components?.length ||
        argument.quantity || argument.relationAlternatives?.length ||
        (argument.relation !== AdviceRelation.In && argument.relation !== AdviceRelation.Into &&
         argument.relation !== AdviceRelation.On && argument.relation !== AdviceRelation.To) ||
        span.end !== (paired ? amount.end : Math.max(lateral.range!.end, amount.end))) return false;
    const ranges = [nominalSite, link, lateral.range!, amount];
    if (paired && argument.relation !== site.locativeGovernor) return false;
    if (span.start !== nominalSite.start) {
      if (!paired) return false;
      const article = leftSign.tokens.find(token => token.sourceStart === span.start);
      if (!article || article.sourceEnd > nominalSite.start ||
          !INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(article))) return false;
      ranges.push({ start: article.sourceStart, end: article.sourceEnd });
    }
    const tokens = [...leftSign.tokens, ...connector.tokens, ...rightSign.tokens]
      .filter(token => token.sourceStart >= span.start && token.sourceEnd <= span.end);
    return Boolean(tokens.length && tokens[0].sourceStart === span.start &&
      tokens[tokens.length - 1].sourceEnd === span.end &&
      tokens.every(token => ranges.some(range => range.start <= token.sourceStart && token.sourceEnd <= range.end)));
  });
  return candidates.length === 1 ? {
    owner, nominal: candidates[0], leftSite: site, rightSite: lateral, leftAmount: a, rightAmount: b
  } : undefined;
}

/** The selected recipient constituent, rather than an inherited Method, owns
 * this actual trailing Clock. Local anchors and independently owned Times stay
 * local; the source Clock/argument objects remain the selected daughters. */
function closeRecipientDomainTimes(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  let members = value.members;
  for (const link of value.links) {
    if (link.kind !== "coordination" || link.phaseBoundary || link.condition) continue;
    const target = members[link.from], donor = members[link.to];
    if (!donor.synsem.valence.temporal?.clocks?.length || hasAnchors(target.synsem.head.schedule)) continue;
    const connector = !link.recipientDomain && donor.synsem.valence.site?.locativeGovernor && connectiveSigns.get(link);
    const domain = link.recipientDomain || (connector && coordinatedRecipientDomain(target, donor, connector));
    if (!domain || target.phase !== donor.phase || target.choice || donor.choice ||
        !unqualifiedRecipient(target.synsem) || !unqualifiedRecipient(donor.synsem) ||
        target.synsem.head.dose !== domain.leftAmount || donor.synsem.head.dose !== domain.rightAmount) continue;
    const clocks = donor.synsem.valence.temporal?.clocks, schedule = donor.synsem.head.schedule;
    if (!clocks?.length || !schedule?.timeOfDay?.length ||
        clocks.some(clock => clock.owner || clock.selectedScope === "procedure" ||
          clock.relation && clock.relation !== AdviceRelation.On ||
          clock.sourceRange.start < domain.nominal.span!.end ||
          !link.recipientDomain && clock.sourceRange.start < domain.rightSite.range!.end) ||
        schedule.timeOfDay.some(time => !clocks.some(clock => clock.values.indexOf(time) >= 0)) ||
        hasScheduleKeys(schedule, TIME.filter(key => key !== "timeOfDay"))) continue;
    const proof = { rule: "hpsg.cx.recipient-domain.trailing-clock",
      tokenIndices: memberSigns.get(donor)!.tokens.filter(token => clocks.some(clock =>
        clock.sourceRange.start <= token.sourceStart && token.sourceEnd <= clock.sourceRange.end)).map(token => token.index) };
    const shared = shareSchedule(target, donor, ["timeOfDay"], context, proof);
    if (shared === target) continue;
    const selected = changedMember(shared, { ...shared.synsem, valence: { ...shared.synsem.valence,
      temporal: { ...shared.synsem.valence.temporal, clocks }
    } });
    if (members === value.members) members = members.slice();
    (members as HpsgUtteranceMember[])[link.from] = selected;
  }
  return members === value.members ? value : { ...value, members };
}

/** Actual adjacent daughters close a reference valence or coordinate one Amount
 * with multiple Time daughters before the whole utterance can be selected. */
function closeRelativePointDaughters(value: HpsgUtterance): HpsgUtterance {
  if (value.pending) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (let index = 0; index < value.members.length; index++) {
    const prior = value.members[index], schedule = prior.synsem.head.schedule;
    if (schedule?.administrationDuration !== undefined && schedule.count === undefined &&
        schedule.countMax === undefined) {
      const selected = selectClauseDurationValence(memberSigns.get(prior)!);
      if (selected.synsem.head.schedule?.count !== undefined) {
        if (!members) members = value.members.slice();
        members[index] = changedMember(prior, selected.synsem, selected);
        continue;
      }
    }
    const synsem = closeRelativeAdministrationPoint(prior.synsem);
    if (synsem === prior.synsem) continue;
    const source = memberSigns.get(prior)!;
    if (!members) members = value.members.slice();
    members[index] = changedMember(prior, synsem, { ...source,
      evidence: [...source.evidence, { rule: RELATIVE_ADMINISTRATION_POINT_RULE,
        tokenIndices: source.consumedTokenIndices, scheduleFields: ["count"] }] });
  }
  return members ? { ...value, members } : value;
}

/** An explicit product can be selected by a compound Method or an actual
 * direct object. Never treat an unclassified object as a missing one. */
function repeatProduct(s: HpsgSynsem, frame: AdviceFrame): string | null | undefined {
  const product = s.head.method?.productFormKey ?? s.head.route?.productFormKey;
  if (product) return product;
  for (const arg of frame.args) {
    if (!arg.relation && (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Material))
      return arg.conceptId ?? null;
  }
  return undefined;
}

/** Complete the additional administration after the coordination has both
 * daughters. Its Event supplies the timing. Only a compatible antecedent
 * supplies an omitted Amount or Site, never a standing recurrence. */
function selectMeasuredRepeat(
  prior: HpsgUtteranceMember, target: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgUtteranceMember {
  const a = prior.synsem, b = target.synsem, amount = a.head.dose, binding = amount?.actionBinding;
  if (!binding || !amount || amount.defaulted || binding.preparation || amount.attachmentClass === "procedure" ||
      prior.choice || target.choice || prior.allowance || target.allowance || prior.phase !== target.phase ||
      !a.head.method?.coding || !b.head.method?.coding || a.head.method.coding.code !== b.head.method.coding.code ||
      a.head.method.coding.system !== b.head.method.coding.system) return target;
  const first = inheritedTimeOwner(a);
  if (!first || first.polarity === AdvicePolarity.Negate) return target;
  const head = measuredRepeat(b, context.options);
  if (!head || selectedActionOrigin(head) === selectedActionOrigin(first)) return target;
  const product = repeatProduct(a, first), repeated = repeatProduct(b, head);
  // The lexical default is available even before clause defaults have run.
  // An explicit Route always outranks it on its own daughter.
  const from = a.head.route?.code ?? a.head.method.defaultRoute;
  const to = b.head.route?.code ?? b.head.method.defaultRoute;
  const compatible = product !== null && repeated !== null && (!product || !repeated || product === repeated) &&
    from === to &&
    !selectedAdministrationRate(a) && !selectedAdministrationRate(b);
  const dose = b.head.dose ?? (compatible
    ? { ...amount, actionBinding: { ...binding, administration: head } } : undefined);
  const site = b.valence.site ?? (compatible && a.valence.site?.attachmentClass !== "procedure" ? a.valence.site : undefined);
  const event = b.cont.eventSelections![0];
  // Even a distinct product has selected the additional use as a regimen
  // Event. No quantity or anatomical target is licensed by that fact alone.
  const selected = !dose && event.representation === "instruction"
    ? { ...b, cont: { ...b.cont, eventSelections: [{ ...event, inheritedAdministration: true as const }] } } : b;
  const scoped = selectEventDaughters(selected, b.valence.instructionActions, dose, b.head.method, b.cont.condition, a);
  const timing = scoped.head.schedule;
  if (!timing || scoped.cont.eventSelections?.[0].representation !== "schedule") return target;
  const schedule = dose && timing.count === undefined && timing.countMax === undefined && !scoped.valence.prn &&
    !hasRecurringSchedule(timing, false) && !hasScheduleKeys(timing, COURSE) && !timing.timeOfDay?.length &&
    !timing.eventAlternatives?.length && !timing.openEndedStart
    ? { ...timing, count: 1 } : timing;
  return changedMember(target, { ...scoped, head: { ...scoped.head, dose, schedule },
    valence: site === scoped.valence.site ? scoped.valence : { ...scoped.valence, site } });
}

/** The two dated replacements own their start and cadence independently.
 * A shared or inherited time cannot establish this disjunction domain. */
function datedReplacementHead(
  item: HpsgUtteranceMember, standing: HpsgSynsem, context: HpsgClauseContext
): boolean {
  const { head } = item.synsem, amount = head.dose?.actionBinding?.argument.span;
  if (!head.schedule?.boundsStart || !amount || amount.start < item.sourceRange.start ||
      head.method?.headClass !== "administration" || head.method.verb !== standing.head.method?.verb ||
      head.route?.code !== standing.head.route?.code || head.dose?.unit !== standing.head.dose?.unit ||
      !recurringAmount(item.synsem, amount, item.sourceRange.end)) return false;
  const site = item.synsem.valence.site, target = standing.valence.site;
  if (site || target) {
    if (!site?.coding?.code || site.coding.code !== target?.coding?.code ||
        site.coding.system !== target.coding.system || site.coordination || target.coordination ||
        site.spatialRelation !== target.spatialRelation || !equalStructuredValues(site.restrictions, target.restrictions)) return false;
  }
  const selected = memberSigns.get(item)!;
  if (!administration(selected)) return false;
  for (const record of selected.evidence) {
    if (!record.scheduleFields || record.scheduleFields.indexOf("boundsStart") < 0) continue;
    const [date] = evidenceRanges([record], context);
    if (!date || date.start < item.sourceRange.start || date.end > item.sourceRange.end) continue;
    for (const range of head.schedule.sourceRanges ?? [])
      if (range.start === date.start && range.end === date.end) return true;
  }
  return false;
}
/** A sequence outside the choice keeps its standing regimen executable up
 * to the selected replacement. Reject only a branch containing that shared
 * predecessor. A leading operator can instead scope a whole course. */
function absorbsSharedPredecessor(
  standing: HpsgUtteranceMember, first: HpsgUtteranceMember, second: HpsgUtteranceMember,
  context: HpsgClauseContext
): boolean {
  const choice = standing.choice;
  if (!choice || first.choice?.groupId !== choice.groupId || first.choice.branchId !== choice.branchId ||
      second.choice?.groupId !== choice.groupId || second.choice.branchId === choice.branchId ||
      !first.synsem.head.schedule?.boundsStart || !second.synsem.head.schedule?.boundsStart) return false;
  const { head } = standing.synsem, dose = head.dose?.actionBinding?.argument.span;
  return head.method?.headClass === "administration" && head.method.sourceRange?.start === standing.sourceRange.start &&
    Boolean(dose && recurringAmount(standing.synsem, dose, standing.sourceRange.end)) &&
    datedReplacementHead(first, standing.synsem, context) && datedReplacementHead(second, standing.synsem, context);
}
/** Distribute a single authored daily frequency over the disjoint Time
 * positions of one Amount. The selected Events can require different
 * offsets, hence separate schedules. Discharge only the complete set. */
function closeSharedEventFrequency(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending || value.members.length < 2) return value;
  let result: HpsgUtteranceMember[] | undefined;
  for (let first = 0; first < value.members.length; first++) {
    const donor = value.members[first], group = donor.administrationGroup;
    if (!group || value.members[first + 1]?.administrationGroup !== group) continue;
    let end = first + 2;
    while (end < value.members.length && value.members[end].administrationGroup === group) end++;
    const positions = selectedDailyPositions(value.members, first, end, context);
    if (positions) {
      result ??= value.members.slice();
      for (let i = first; i < end; i++) result[i] = positions[i - first];
    }
    first = end - 1;
  }
  return result ? { ...value, members: result } : value;
}

function selectedDailyPositions(
  members: readonly HpsgUtteranceMember[], first: number, end: number, context: HpsgClauseContext
): HpsgUtteranceMember[] | undefined {
  const donor = members[first], { dose, schedule } = donor.synsem.head;
  const ranges = donor.synsem.valence.temporal?.recurrenceRanges, amount = dose?.actionBinding?.argument;
  if (!amount || !schedule) return undefined;
  const explicit = schedule.frequency !== undefined;
  if (explicit && (schedule.frequency! < 2 || ranges?.length !== 1 || schedule.period !== 1 ||
      schedule.periodUnit !== FhirPeriodUnit.Day)) return undefined;
  const cadence = ranges?.[0], points = new Set<string>(), positions: HpsgUtteranceMember[] = [];
  let weekdays: HpsgUtteranceMember | undefined, selectors = 0;
  for (let i = first; i < end; i++) {
    let item = members[i];
    const { head, valence, cont } = item.synsem, temporal = valence.temporal;
    if (item.phase !== donor.phase || item.choice || head.dose?.actionBinding?.argument !== amount ||
        i !== first && temporal?.recurrenceRanges?.length) return undefined;
    const events = cont.eventSelections, event = events?.[0];
    const times = head.schedule?.timeOfDay;
    if (times?.length) {
      // A coordinated clock must be its own selected administration
      // position. Window bounds and procedure times cannot supply one.
      if (!explicit || events?.length || head.schedule?.when?.length ||
          !temporal?.clocks?.length) return undefined;
      for (const time of times) {
        if (points.has(time) || !temporal.clocks.some(clock =>
            clock.selectedScope === "administration" && clock.values.indexOf(time) >= 0 &&
            item.sourceRange.start <= clock.sourceRange.start && clock.sourceRange.end <= item.sourceRange.end &&
            clock.arguments?.some(arg => arg.role === AdviceArgumentRole.Time && arg.normalized === time)))
          return undefined;
        points.add(time);
      }
    } else if (events?.length) {
      if (events.length !== 1 || !event || event.representation !== "schedule" || !event.administration)
        return undefined;
    } else if (!explicit || !head.schedule?.when?.length || !temporal?.eventAnchors?.length) return undefined;
    // The same default weekday cadence yields here as in local unification.
    if (explicit && i !== first && temporal?.weeklySelectorFrequency) {
      const refined = refinedDefaultCadenceSynsem(memberSigns.get(item)!, memberSigns.get(donor)!);
      if (!refined) return undefined;
      item = shareSchedule(changedMember(item, refined), donor, CADENCE, context);
    }
    const local = item.synsem.head.schedule;
    if (!local || local.frequency !== schedule.frequency ||
        local.period !== schedule.period || local.periodUnit !== schedule.periodUnit || local.periodMax !== undefined ||
        local.frequencyMax !== undefined || local.frequencyWithinDay ||
        local.activityTiming?.length || local.eventAlternatives?.length || local.clockWindow || local.eventWindow ||
        explicit && !local.sourceRanges?.some(r => r.start === cadence!.start && r.end === cadence!.end) ||
        valence.instructions?.some(row => !row.frames?.length && !row.coding)) return undefined;
    if (!times?.length) {
      // A bare lexical anchor may discharge the same position without a
      // prepositional phrase. It must belong to this administration.
      const anchors = event ? event.timing?.anchors : temporal?.eventAnchors;
      if (!local.when?.length || anchors?.length !== local.when.length) return undefined;
      if (!event && !temporal?.eventAnchors?.every(anchor =>
          anchor.selectedScope === "administration" && anchor.bare && anchor.nominalEvent === anchor.event &&
          item.sourceRange.start <= anchor.sourceRange.start && anchor.sourceRange.end <= item.sourceRange.end))
        return undefined;
      for (const point of local.when) {
        const meal = closedMealEvent(point);
        // A directly selected named Time can supply one daily position
        // just like a named meal. Immediate and generic meal events do
        // not prove one daily occurrence. Keep the original nominal for
        // relational meals so two relations cannot count it twice.
        const nominal = meal?.nominal ?? point;
        if (points.has(nominal) || !anchors.some(a => a.event === point)) return undefined;
        if (!meal && (!explicit || point === EventTiming.Immediate || point === EventTiming.Meal ||
            point === EventTiming["Before Meal"] || point === EventTiming["After Meal"] ||
            !temporal?.eventAnchors?.some(anchor => anchor.event === point && anchor.nominalEvent === point &&
              anchor.selectedScope !== "procedure" && (!event || anchor.administration) &&
              item.sourceRange.start <= anchor.sourceRange.start && anchor.sourceRange.end <= item.sourceRange.end)))
          return undefined;
        points.add(nominal);
      }
    }
    // A sole edge selector can restrict the joint cadence. Keep independently
    // authored calendars local and never cross an unselected intervening word.
    // The complement of an excluded weekday is a local restriction,
    // not a positive weekday selector for the other positions.
    if (local.dayOfWeek?.length && (!hasCalendarRestriction(item.synsem) ||
        temporal?.constraints?.some(c => c.value.dayOfWeek?.length))) {
      selectors++;
      const days = temporal?.constraints?.filter(c => c.value.dayOfWeek?.length);
      const selected = temporal?.constraints;
      const initial = selected?.[0];
      const afterEvent = event && initial && context.tokens[event.end]?.sourceStart === initial.sourceRange.start &&
        (initial === days?.[0] || item.allowance?.count !== undefined &&
          initial.value.count === item.allowance.count && selected?.[1] === days?.[0]);
      if (event && days?.length && local.weekdayOrdinal === undefined && !local.dayOfMonth?.length &&
          !local.boundsStart && !local.timingReference && !temporal?.singleDayOnset &&
          (i === first && days[days.length - 1].sourceRange.end === context.tokens[event.start - 1]?.sourceEnd ||
           i === end - 1 && afterEvent))
        weekdays = item;
    }
    positions.push(item);
  }
  if (explicit ? points.size !== schedule.frequency : schedule.periodUnit || schedule.period ||
      ranges?.length || !weekdays) return undefined;
  if (selectors && selectors !== positions.length && !(selectors === 1 && weekdays)) return undefined;

  // A trailing count on the joint calendar limits the administration
  // once. A separately counted position keeps its own allowance.
  const last = positions[positions.length - 1], tail = last.synsem.head.schedule!;
  let allowance: HpsgUtteranceMember["allowance"];
  if (selectors === 1 && weekdays === last && (tail.count !== undefined || tail.countMax !== undefined)) {
    const constraints = last.synsem.valence.temporal?.constraints;
    const count = constraints?.[constraints.length - 1];
    if (!count || count.owner || count.selectedScope || count.value.count !== tail.count ||
        count.value.countMax !== tail.countMax || positions.some(item => item.allowance ||
          item !== last && (item.synsem.head.schedule?.count !== undefined ||
            item.synsem.head.schedule?.countMax !== undefined))) return undefined;
    allowance = sharedAllowance(last, donor.administrationGroup!, true);
  }
  if (!explicit && !allowance) return undefined;
  return positions.map(position => {
    let member = selectors === 1 && weekdays ? shareSchedule(position, weekdays, ["dayOfWeek"], context) : position;
    if (allowance) member = selectAllowance(member, last, allowance);
    if (!explicit) return member;
    const { head } = member.synsem, local = head.schedule!;
    return changedMember(member, { ...member.synsem, head: { ...head,
      schedule: { ...local, timingCode: undefined, frequency: local.timeOfDay?.length || local.when!.length } } });
  });
}

/** A recurring step on the same Site can close a local procedure
 * sequence. Its PRN and cadence cannot cross the next boundary and
 * become the indication and cadence of a different administration. */
export function sameProcedureSite(left: AdviceFrame, right: AdviceFrame): boolean {
  return localPreparation(left) && localPreparation(right) &&
    left.args.length === 1 && right.args.length === 1 &&
    left.args[0].role === AdviceArgumentRole.Site && right.args[0].role === AdviceArgumentRole.Site &&
    !right.args[0].relation && codingEquivalent(left.args[0].coding, right.args[0].coding);
}
function displacedProcedureIndication(s: HpsgSynsem, first?: AdviceFrame): boolean {
  const { method } = s.head, { site, prn, temporal } = s.valence, indication = prn?.sourceRange;
  if (!indication || !prn.enabled || method?.headClass !== "administration" || method.procedureHead ||
      !temporal?.independentCadence || !temporal.recurrenceRanges?.length || !s.cont.instructionRelations ||
      site?.coordination || site?.restrictions?.length) return false;
  const sites = new Set<AdviceFrame>();
  if (first) sites.add(selectedActionOrigin(first));
  else for (const edge of s.cont.instructionRelations) {
    if (!edge.implicit && edge.kind === AdviceRelation.Then && edge.from.action && edge.to.action &&
        sameProcedureSite(edge.from.action, edge.to.action)) sites.add(selectedActionOrigin(edge.to.action));
  }
  return sites.size > 0 && s.cont.instructionRelations.some(edge =>
    edge.implicit && edge.kind === AdviceRelation.Then && edge.from.action &&
    sites.has(selectedActionOrigin(edge.from.action)) && edge.to.action &&
    edge.to.action.polarity !== AdvicePolarity.Negate && selectedActionOwnsMethod(edge.to.action, method) &&
    indication.end <= edge.sourceRange.start && edge.sourceRange.end <= edge.to.sourceRange.start &&
    temporal.recurrenceRanges!.some(range => edge.from.sourceRange.end <= range.start && range.end <= indication.start));
}

type IndicationSuccessor = NonNullable<HpsgClauseContext["clinicalCache"]["indicationSuccessor"]>;

/** Check the two entrances to the same source dependency. The indication
 * can be crossing the marker now, or already have crossed it inside
 * one daughter. Preserve the separate administrations of a real join. */
export function crossesProcedureIndication(left: HpsgSign, right: HpsgSign, source: IndicationSuccessor): boolean {
  if (left.span.start > source.start || right.tokens[right.tokens.length - 1].sourceEnd <= source.owner.span.start)
    return false;
  if (right.span.start <= source.start) return displacedMeasuredIndication(right, source);
  if (left.tokens[left.tokens.length - 1].sourceEnd > source.owner.span.start)
    return displacedMeasuredIndication(left, source);
  return detachedIndication(left, right, source);
}

/** A standalone indication at the end of a selected cadence
 * cannot attach across the independent marker to the following
 * measured head. Let the owner take its local adjuncts first. */
function detachedIndication(left: HpsgSign, right: HpsgSign,
  source: IndicationSuccessor): boolean {
  const step = source.procedure, a = left.synsem;
  if (!step || a.cont.utterance ||
      left.warnings?.length || right.warnings?.length || a.valence.instructionCondition ||
      a.valence.instructionReferences) return false;
  const prn = a.valence.prn;
  if (!prn?.sourceRange || prn.sourceRange.start !== source.range.start || prn.sourceRange.end !== source.range.end ||
      a.nonlocal?.scopeRequirements?.length || right.synsem.nonlocal?.scopeRequirements?.length) return false;
  if (left.tokens[0].sourceStart < step.span.end) {
    const actions = a.valence.instructionActions, links = a.cont.instructionRelationMarkers;
    if (!actions?.length || selectedActionOrigin(actions[actions.length - 1]) !== step ||
        !a.valence.temporal?.independentCadence || links?.length !== 1 || !links[0].implicit ||
        links[0].kind !== AdviceRelation.Then || links[0].sourceRange.start < source.range.end ||
        links[0].sourceRange.end > source.owner.span.start) return false;
  } else if (a.head.dose || a.head.method || a.valence.instructionActions) return false;
  const member = right.synsem.cont.utterance?.members[0];
  const s = member?.synsem ?? right.synsem, method = s.head.method;
  return !member?.choice && !member?.allowance && !!method && !method.procedureHead &&
    method.headClass === "administration" && !method.doseReference && !method.requiresPreparation &&
    selectedActionOwnsMethod(source.owner, method) && !s.valence.instructionCondition && !s.valence.instructionReferences;
}

/** An already selected pair of ordered procedures cannot hand its
 * local indication to a different, measured administration. Check
 * the same relation, cadence and owner as the full mother, after
 * the later Method receives its own overt Amount. */
function displacedMeasuredIndication(sign: HpsgSign,
  source: IndicationSuccessor): boolean {
  if (sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return false;
  const members = sign.synsem.cont.utterance?.members;
  for (let i = 0; i < (members?.length ?? 1); i++) {
    const member = members?.[i], s = member?.synsem ?? sign.synsem;
    const prn = s.valence.prn;
    if (!prn?.sourceRange || prn.conditional || member?.choice || member?.allowance ||
        prn.sourceRange.start !== source.range.start || prn.sourceRange.end !== source.range.end ||
        measuredAdministrationOwner(s) !== source.owner ||
        s.valence.instructionCondition || s.valence.instructionReferences || s.cont.scopedAdministrations?.length) continue;
    // The only independent cadence between the selected second
    // procedure and this indication belongs to that procedure.
    // A constituent beginning within those adjuncts has neither
    // procedure and cannot supply a new owner for this indication.
    if (source.procedure && sign.tokens[0].sourceStart >= source.procedure.span.end) return true;
    const first = s.valence.instructionActions?.[0];
    if (displacedProcedureIndication(s, first && source.procedure && selectedActionOrigin(first) === source.procedure
      ? first : undefined)) return true;
  }
  return false;
}

/** A plain postposed indication and recurrence belong to the selected
 * terminal procedure, not to the earlier receiver of a transferred Amount.
 * An explicit relation, distinct owners, identical Sites and exact local
 * authored ranges make this a dependent procedural Time, not a new Dose. */
const closedProcedureIndications = new WeakMap<HpsgUtteranceMember, HpsgUtteranceMember>();
function closeProcedureIndication(member: HpsgUtteranceMember, context: HpsgClauseContext): HpsgUtteranceMember {
  const prior = closedProcedureIndications.get(member);
  if (prior) { context.clinicalCache.procedureIndication = true; return prior; }
  const s = member.synsem, { dose, method, schedule } = s.head;
  const { instructionActions: actions, prn, temporal } = s.valence;
  const binding = dose?.actionBinding, amountOwner = binding?.administration, range = prn?.sourceRange;
  const recurrence = temporal?.recurrenceRanges?.length === 1 ? temporal.recurrenceRanges[0] : undefined;
  if (member.choice || member.allowance || !amountOwner || !binding?.preparation || !method ||
      !selectedActionOwnsMethod(amountOwner, method) || !schedule || !range || !recurrence ||
      !context.deps.sourceText || !temporal?.independentCadence || !prn?.enabled || prn.conditional ||
      prn.reasonText || prn.reasons?.length || prn.lookupRequest || s.valence.instructionCondition ||
      s.valence.instructionConditionAntecedents?.length || s.cont.scopedAdministrations?.length || s.cont.guard ||
      range.end !== member.sourceRange.end || schedule.sourceRanges?.length !== 1 ||
      schedule.sourceRanges[0].start !== recurrence.start || schedule.sourceRanges[0].end !== recurrence.end ||
      Object.keys(schedule).some(key => key !== "sourceRanges" && key !== "attachmentClass" &&
        !CADENCE.some(field => field === key))) return member;
  const target = actions?.[actions.length - 1];
  if (!target || target === amountOwner || target.span.end > recurrence.start || recurrence.end > range.start ||
      context.deps.sourceText(target.span.end, recurrence.start).trim() ||
      context.deps.sourceText(recurrence.end, range.start).trim() || !sameProcedureSite(amountOwner, target)) return member;
  let linked = false;
  for (const edge of s.cont.instructionRelations ?? []) if (edge.kind === AdviceRelation.Then && !edge.implicit &&
      edge.from.action === amountOwner && edge.to.action === target &&
      amountOwner.span.end <= edge.sourceRange.start && edge.sourceRange.end <= target.span.start) { linked = true; break; }
  if (!linked) return member;
  // The cadence and its independent indication retain their own
  // lexical ranges even if the complete member formed first.
  const manner = prn.instructionArguments?.length === 1 ? prn.instructionArguments[0] : undefined;
  if (manner?.role !== AdviceArgumentRole.Manner ||
      manner.span?.start !== range.start || manner.span.end !== range.end) return member;
  const time = selectedCadenceTimeArgument(s, recurrence, target.args,
    context.deps.sourceText(recurrence.start, recurrence.end));
  const frame = selectLocalActionAdjuncts(target, [time, manner], range.end, context.deps.sourceText, prn);
  const selected = publishSelectedAdministrationAction(s, method, frame, actions!.slice(0, -1).concat(frame));
  const result = changedMember(member, { ...selected, head: { ...selected.head, schedule: undefined },
    valence: { ...selected.valence, prn: undefined, temporal: { ...temporal,
      recurrenceRanges: undefined, independentCadence: undefined, independentFrequency: undefined,
      dailyFrequencyDefault: undefined, countCadences: undefined,
      constraints: [...(temporal.constraints ?? []), { sourceRange: recurrence, value: schedule, owner: frame, argument: time,
        selectedScope: "procedure" }] } } });
  closedProcedureIndications.set(member, result);
  context.clinicalCache.procedureIndication = true;
  return result;
}

function composeUtteranceDaughters(
  value: HpsgUtterance, context: HpsgClauseContext, completeSource = false
): HpsgUtterance | undefined {
  if (completeSource) {
    if (value.members.length > 1 && value.adjuncts && !sharedProhibitionsAgree(value.members)) return undefined;
    value = closeAdditionSequenceAmounts(value, context);
    const amounts = closeSequenceAmounts(value);
    if (!amounts) return;
    value = amounts;
    value = closeRecipientDomainTimes(value, context);
    const selected = closeCoordinationCadence(value, context);
    if (!selected) return undefined;
    value = closeSequenceCadence(selected, context);
    if (!value.pending) {
      let scoped: HpsgUtteranceMember[] | undefined;
      for (let i = 0; i < value.members.length; i++) {
        const member = value.members[i], selected = closeProcedureIndication(member, context);
        if (selected !== member) (scoped ??= value.members.slice())[i] = selected;
      }
      if (scoped) value = { ...value, members: scoped };
    }
    for (const member of value.members)
      if (!member.choice && !member.allowance && displacedProcedureIndication(member.synsem)) return undefined;
    for (const link of value.links) {
      // A Repeat cannot supply both a dependent instruction and an
      // independent scheduled point. The latter requires a definite
      // predecessor and one unqualified interval, even for a stated dose.
      const successor = value.members[link.to], repeat = selectedRepeatPoint(successor);
      const prior = value.members[link.from];
      // A procedure with its own direct object but no administration
      // cannot turn the antecedent of a local Repeat into an alternative.
      if (link.kind === "alternative" && !link.condition && closedDirectProcedure(successor.synsem, true)) {
        const steps = prior.synsem.valence.instructionActions;
        const last = steps?.[steps.length - 1];
        const indicated = last && indicatedRepeatOperand(prior.synsem, last, link.sourceRange.start);
        // A completed recurrence and an open Time slot have the same
        // coordination domain. The antecedent stays outside this OR.
        const recurring = last && (timedNominalRepeat(last) && last.span.end <= link.sourceRange.start ||
          pendingRepeatCadence(prior.synsem, last, link.sourceRange.start) ||
          measuredPrnRepeatCadence(prior.synsem, last, link.sourceRange.start));
        // The initial dose can be a separate member of this branch.
        // Repeat can remain on it while its direct nominal combines
        // with a cadence. That same nominal cannot head a new dose.
        const nominal = !last && prior.synsem.head.dose && !prior.synsem.head.dose.actionBinding &&
          prior.synsem.valence.temporal?.independentCadence;
        if ((indicated || recurring || nominal) && value.links.some(edge => {
          if (edge.to !== link.from || edge.condition || edge.kind !== "coordination" && edge.kind !== "sequence") return false;
          const initial = value.members[edge.from].synsem;
          if (!last) {
            const actions = initial.valence.instructionActions, repeat = actions?.[actions.length - 1];
            return repeat?.args[0] && immediateMeasuredAntecedent(initial) &&
              pendingRepeatCadence(prior.synsem, repeat, link.sourceRange.start) &&
              matchesRepeatNominal(prior.synsem, repeat.args[0], memberSigns.get(prior)!);
          }
          return indicated ? initial.head.schedule?.when?.[0] === EventTiming.Immediate && !!initial.head.dose?.unit
            : immediateBeforeRepeat(initial, prior.synsem, last, link.sourceRange.start);
        })) return undefined;
        // Without a stated interval the predicate must belong to
        // a Repeat joined to the actual administration head. A sentence
        // boundary alone supplies no conjunction between those actions.
        const owner = prior.synsem.head.dose?.actionBinding;
        const governed = last && owner && selectedActionLink(prior.synsem, owner.administration ?? owner.frame, last);
        const sequence = last && prior.synsem.cont.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
          (owner ? !edge.implicit && edge.from.action &&
            selectedActionOrigin(edge.from.action) === selectedActionOrigin(owner.administration ?? owner.frame)
            : !prior.synsem.head.method && edge.from.administration) && edge.to.action &&
          selectedActionOrigin(edge.to.action) === selectedActionOrigin(last));
        const guarded = last && (sequence || governed?.coordination === "conjunction") && postposedRepeatGuard(prior.synsem, last);
        if (last && steps && prior.synsem.head.dose?.unit &&
            (indicated || recurring || elapsedRepeatHead(last) || guarded && guarded.sourceEnd <= link.sourceRange.start)) {
          const amount = !owner && !prior.synsem.head.method && prior.synsem.valence.temporal?.doseRanges?.[0];
          if ((prior.synsem.head.schedule?.when?.[0] === EventTiming.Immediate ||
               timedNominalRepeat(last) && prior.synsem.valence.temporal?.recurrenceRanges?.some(range =>
                 range.end <= last.span.start)) &&
              (amount && amount.end <= last.span.start ||
               governed?.coordination === "conjunction" ||
               prior.synsem.cont.instructionRelations?.some(edge => edge.to.action &&
                 selectedActionOrigin(edge.to.action) === selectedActionOrigin(last)))) return undefined;
          // An independently dose-licensing Repeat can have a bound
          // Amount even after its Duration has been discharged locally.
          if (owner && !owner.administration && isDirectElapsedRepeat(last) &&
              selectedActionOrigin(owner.frame) === selectedActionOrigin(last) &&
              value.links.some(edge => edge.to === link.from && (edge.kind === "coordination" || edge.kind === "sequence") &&
                !edge.implicit && !edge.condition && immediateMeasuredAntecedent(value.members[edge.from].synsem))) return undefined;
          if (elapsedDoseOperand(last, memberSigns.get(prior)!, context.deps) && repeatOwnsPoint(prior, last)) return undefined;
        }
      }
      // A local procedure sequence can also straddle the selected link.
      if (link.kind === "sequence" && link.phaseBoundary && !link.condition &&
          !prior.synsem.head.schedule && !prior.synsem.valence.prn &&
          successor.synsem.valence.temporal?.independentCadence &&
          !prior.choice && !successor.choice && !successor.allowance) {
        const steps = prior.synsem.valence.instructionActions;
        // A later condition can also refer to this predecessor.
        let last: AdviceFrame | undefined;
        if (steps) for (const step of steps)
          if (step.span.end <= link.sourceRange.start && (!last || step.span.end > last.span.end)) last = step;
        const s = successor.synsem, target = s.valence.instructionActions?.[0];
        if (last && target && link.sourceRange.end <= target.span.start && sameProcedureSite(last, target)) {
          const schedule = s.head.schedule, owner = s.valence.site?.actionOwner;
          if (schedule && owner && selectedActionOrigin(owner) === selectedActionOrigin(target) &&
              directProcedureSite(s, true) && Object.keys(schedule).every(key =>
                key === "sourceRanges" || key === "attachmentClass" || CADENCE.some(field => field === key)))
            return undefined;
          if (displacedProcedureIndication(s, target)) return undefined;
        }
      }
      if (!repeat) {
        // A modal Repeat owns its own Amount and optional cadence.
        // Its Dose can be selected inside a guard. Neither binding
        // licenses an extra point or a PRN on the preceding dose.
        const local = successor.synsem, scopes = local.cont.scopedAdministrations;
        const localDose = local.head.dose?.actionBinding ??
          (scopes?.length === 1 ? scopes[0].head.dose?.actionBinding : undefined);
        const action = local.valence.instructionActions?.[0];
        // On an explicit Then distinguish an action disjunction (Repeat
        // or Wash) from two alternative administrations. A separate Time
        // or course on either side can license an independent phase.
        // A duration distributed from the right is not evidence
        // that the first administration had an authored course.
        const initialCourse = prior.synsem.valence.temporal?.durations?.some(duration =>
          duration.sourceRange.end <= link.sourceRange.start);
        const sequenceRepeat = !initialCourse && !local.head.schedule && link.kind === "sequence" &&
          !link.implicit && !link.condition &&
          action?.predicate.semanticClass === "repeat" && action.force === AdviceForce.Sequence &&
          action.polarity !== AdvicePolarity.Negate && !action.modality &&
          action.span.start === successor.sourceRange.start && immediateMeasuredAntecedent(prior.synsem) &&
          (!prior.choice && !successor.choice || value.links.some(edge => {
            if (edge.from !== link.to || edge.kind !== "alternative" || edge.implicit || edge.condition) return false;
            const branch = value.members[edge.to].synsem;
            return !branch.head.schedule && directProcedureSite(branch, true);
          }));
        if (sequenceRepeat && !localDose && !local.head.dose &&
            action.args.length === 1 && action.args[0].role === AdviceArgumentRole.Amount &&
            action.args[0].quantity?.unit && postposedRepeatGuard(local, action)) return undefined;
        const conjoinedImmediate = link.kind === "coordination" && !link.implicit && !link.condition &&
          prior.synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
          action?.predicate.semanticClass === "repeat" && action.polarity !== AdvicePolarity.Negate;
        // The same two actions can join before their antecedent. A
        // provisional nominal still cannot take the first action's Time.
        if (action && !prior.choice && !successor.choice && local.valence.instructionActions?.length === 2 &&
            (link.implicit || link.kind === "sequence" || conjoinedImmediate) &&
            prior.synsem.head.schedule?.when?.[0] === EventTiming.Immediate && prior.synsem.head.dose?.unit) {
          const other = local.valence.instructionActions[1], edge = selectedActionLink(local, action, other);
          if (edge?.coordination === "disjunction" && !edge.implicit &&
              (pendingRepeatCadence(local, action, edge.sourceRange.start) ||
               timedNominalRepeat(action)) && procedureOperand(local, other) &&
              immediateBeforeRepeat(prior.synsem, local, action, edge.sourceRange.start)) return undefined;
          const site = local.valence.site?.actionOwner;
          const guarded = link.kind === "coordination" && link.implicit && !prior.synsem.head.method &&
            !prior.synsem.head.dose.actionBinding &&
            postposedRepeatGuard(local, action);
          if (site && selectedActionOrigin(site) === selectedActionOrigin(other) &&
              (indicatedRepeatOperand(local, action, other.span.start) || guarded && guarded.sourceEnd <= other.span.start) &&
              (directProcedureSite(local, true) || edge?.coordination === "disjunction" &&
                !other.args.some(arg => arg.role === AdviceArgumentRole.Amount))) return undefined;
        }
        // A postposed condition on the Repeat cannot be shared back
        // onto the earlier administration, even if a separate measure
        // inside the condition was selected as a possible Dose.
        if (prior.synsem.head.dose?.unit && (!prior.choice && !successor.choice ||
            link.kind === "coordination" && link.implicit &&
            action?.predicate.semanticClass === "repeat") &&
            (link.implicit || link.kind === "sequence" || conjoinedImmediate) && action) {
          if ((action.predicate.semanticClass === "repeat" || action.polarity === AdvicePolarity.Negate) &&
              local.valence.instructionConditionAntecedents?.some(guard => guard.prnReading &&
                guard.frames.length === 1 && guard.targetStart < guard.sourceStart &&
                selectedActionOrigin(guard.frames[0]) === selectedActionOrigin(action) &&
                (prior.synsem.valence.prn?.sourceRange?.start === guard.sourceStart &&
                  prior.synsem.valence.prn.sourceRange.end === guard.sourceEnd ||
                  local.head.dose?.occurrenceMaximum &&
                    action.args.some(arg => isCadenceArgument(arg) || isElapsedRepeatReference(arg))))) return undefined;
        }
        // A dose-defining Repeat can be a separate member. Its own
        // postposed PRN cannot also qualify the preceding administration.
        if (localDose?.frame.predicate.semanticClass === "repeat" && !localDose.administration &&
            local.valence.prn?.sourceRange && prior.synsem.valence.prn?.sourceRange &&
            localDose.frame.span.end <= local.valence.prn.sourceRange.start &&
            local.valence.prn.sourceRange.start === prior.synsem.valence.prn.sourceRange.start &&
            local.valence.prn.sourceRange.end === prior.synsem.valence.prn.sourceRange.end &&
            repeatIndicationWithCadence(local, localDose.frame, prior.synsem)) return undefined;
        if ((link.kind === "sequence" || link.implicit) && !prior.choice && !successor.choice &&
            prior.synsem.head.dose?.unit && localDose && !localDose.administration &&
            (modalRepeatCadence(localDose.frame) || measuredModalRepeat(localDose.frame) ||
              localDose.frame.modality && selectedPrnRepeatTime(localDose.frame)) &&
            local.valence.instructionActions?.length === 1 &&
            selectedActionOrigin(localDose.frame) === selectedActionOrigin(local.valence.instructionActions[0]))
          return undefined;
        // A direct nominal selected by a conditional Repeat has the
        // same owner whether its indication is a Manner or a predicate.
        const indicatedConjunct = conjoinedImmediate &&
          (local.valence.prn?.enabled && (local.valence.temporal?.independentCadence || local.valence.relativeInterval) ||
            selectedPrnRepeatTime(action));
        // A predicate on a bare nominal cannot confer an independent
        // administration on the same selected Repeat Object by inheriting
        // the immediate dose's Method. Its own verbal reading takes scope.
        if (action?.predicate.semanticClass === "repeat" && !localDose && local.head.dose &&
            action.force === AdviceForce.Sequence && action.polarity !== AdvicePolarity.Negate &&
            (sequenceRepeat || link.kind === "coordination" && !link.condition && !initialCourse &&
              !local.head.schedule?.when?.length && !local.head.schedule?.timeOfDay?.length &&
              immediateMeasuredAntecedent(prior.synsem)) &&
            (!local.head.method || local.head.method.procedureHead ||
             local.head.method.sourceRange && local.head.method.sourceRange.end <= action.span.start)) {
          const object = action.args[0]?.span, range = local.valence.temporal?.doseRanges?.[0];
          if (object && range && object.start === range.start && object.end === range.end &&
              // A clinical predicate can itself select a duration. A
              // bare PRN has no such complement and leaves a course.
              local.valence.instructionConditionAntecedents?.some(g => g.prnReading && !g.frames.length &&
                (!local.valence.temporal?.durations?.length || g.prnReading.reasonText) &&
                g.targetStart === range.start && g.targetEnd === range.end && g.targetEnd <= g.sourceStart &&
                (g.relation === AdviceRelation.If || g.relation === AdviceRelation.When))) return undefined;
        }
        // A postposed predicate can first attach to the direct nominal
        // of a Repeat. Its provisional Dose cannot replace the action
        // and its own local alternatives in the completed branch.
        const indicatedAlternative = link.kind === "alternative" && !link.implicit && !link.condition &&
          prior.choice && successor.choice && action?.predicate.semanticClass === "repeat" &&
          action.polarity !== AdvicePolarity.Negate && immediateMeasuredAntecedent(prior.synsem) &&
          (local.valence.prn?.enabled || local.valence.temporal?.independentCadence || selectedPrnRepeatTime(action));
        if (prior.synsem.head.dose?.unit && local.valence.instructionActions?.length && !localDose &&
            (indicatedAlternative || !prior.choice && !successor.choice &&
              (link.implicit || link.kind === "sequence" || indicatedConjunct))) {
          const first = local.valence.instructionActions[0];
          if (first.predicate.semanticClass === "repeat") {
            // An inherited Method cannot make the direct nominal of a
            // PRN Repeat a separate scheduled member. Its adjacent Time
            // and indication both belong to that dependent action.
            const nominal = first.args[0]?.span, range = local.valence.temporal?.doseRanges?.[0];
            const method = local.head.method?.sourceRange;
            if ((!method || method.end <= first.span.start) && range && nominal &&
                range.start === nominal.start && range.end === nominal.end &&
                (selectedPrnRepeatTime(first) || repeatIndicationWithCadence(local, first, prior.synsem) ||
                 local.head.schedule?.when?.length && local.valence.prn?.instructionArguments?.some(arg =>
                   arg.role === AdviceArgumentRole.Manner &&
                   arg.span && nominal.end <= arg.span.start))) return undefined;
          }
        }
        // A lexical Dose and a local elapsed argument do not by
        // themselves supply a separate scheduled point.
        if (!prior.synsem.head.dose?.unit || prior.synsem.head.schedule?.when?.[0] !== EventTiming.Immediate)
          continue;
        const target = successor.synsem, actions = target.valence.instructionActions;
        // A Repeat on the left may already own the entire apparent
        // point on the right, including its elapsed complement.
        if (target.valence.relativeInterval && prior.synsem.valence.instructionActions?.some(action =>
            action.span.start < successor.sourceRange.start && repeatOwnsPoint(successor, action))) return undefined;
        if (prior.choice || successor.choice || !actions?.length) continue;
        const first = actions[0], bound = target.head.dose?.actionBinding;
        if (first.predicate.semanticClass !== "repeat") continue;
        // A ceiling restricts the medication. It cannot supply the
        // missing timing for a second point once the elapsed Duration
        // has been discharged inside the Repeat.
        if (link.kind === "sequence" && target.head.dose === prior.synsem.head.dose &&
            actions.length === 1 && first.args.length === 1 && elapsedRepeatHead(first) &&
            target.valence.temporal?.constraints?.some(limit => !limit.owner &&
              limit.occurrenceScope === "medication" && first.span.end <= limit.sourceRange.start &&
              (limit.value.countMax !== undefined || limit.value.occurrenceCap))) return undefined;
        // An indication governing a dependent Repeat and its own
        // Time closes a reference to the Immediate dose. A
        // measured object inside that guard cannot open a new phase.
        // A binding inside the predicate belongs to the Repeat. It
        // cannot turn a separate occurrence maximum into another Dose.
        if ((link.kind === "sequence" || link.implicit || conjoinedImmediate) && scopes?.length === 1 &&
            (!localDose || !bound && target.head.dose?.occurrenceMaximum && !localDose.administration)) {
          const scope = scopes[0], repeat = guardedRepeatTime(scope);
          if (repeat && scope.condition.targetStart < scope.condition.sourceStart &&
              selectedActionOrigin(repeat) === selectedActionOrigin(first)) return undefined;
        }
        // A local procedure can contrast with the Repeat or extend
        // a conjunction. Its left operand still owns its nominal. An
        // explicit sequence can separately license an additive point.
        if ((link.kind === "sequence" || conjoinedImmediate) && !link.implicit && !link.condition &&
            !scopes?.length && !prior.synsem.valence.prn && timedRepeatWithProcedure(target, conjoinedImmediate) &&
            (repeatOwnsPoint(successor, first) || !bound &&
              (!target.head.dose || target.head.dose === prior.synsem.head.dose) ||
              bound && !bound.administration && selectedActionOrigin(bound.frame) === selectedActionOrigin(first)))
          return undefined;
        // A separate administration coordinated with Repeat cannot
        // inherit its delay. A Method can discharge the interval, but
        // its selected temporal daughter still identifies the source.
        const time = first.args[1];
        if (bound && time && isElapsedRepeatReference(time)) {
          const local = selectedActionLink(target, first, bound.administration ?? bound.frame);
          // A disjoined administration with its own measured head is an
          // independent choice even if its Method discharged the Duration.
          if (local?.coordination === "disjunction" && !local.implicit && elapsedRepeatHead(first)) return undefined;
          if (local && target.head.schedule?.relativeAdministrationInterval &&
              target.valence.temporal?.durations?.some(duration => duration.kind === "relative-interval" &&
                duration.sourceRange.end === time.span?.end && duration.relation === time.relation)) return undefined;
        }
        if ((link.kind === "sequence" || link.implicit || conjoinedImmediate) &&
            !hasScheduleKeys(target.head.schedule, COURSE) && !hasScheduleKeys(target.head.schedule, CADENCE)) {
          // A following procedure can coordinate with a dependent
          // Repeat. A definite sequence can license a separate point
          // for an additive action but not for one arm of a choice.
          // A separately qualified PRN administration is not an
          // unconditional antecedent for this other PRN. A bare Amount
          // still needs the measured action that consumes it.
          if (bound && !bound.administration && postposedRepeatIndication(target, first) &&
              selectedActionOrigin(bound.frame) === selectedActionOrigin(first)) {
            if (prior.synsem.valence.prn && (actions.length > 1 || measuredAdministrationOwner(prior.synsem))) continue;
            if (actions.length > 1) return undefined;
          }
          if (actions.length > 1) {
            const local = selectedActionLink(target, first, actions[1]);
            // A provider can select the direct nominal as an Object.
            // That does not make its span a new dose under a disjunction.
            if (!local || local.coordination === "conjunction" && link.kind === "sequence" &&
                !link.implicit && immediateRepeatSource(prior, value.members)) continue;
            if (local.coordination === "disjunction" && !target.head.dose && target.head.method &&
                selectedActionOwnsMethod(actions[1], target.head.method) && directProcedureSite(target, true) &&
                elapsedDoseOperand(first, memberSigns.get(successor)!, context.deps)) return undefined;
            if (repeatOwnsPoint(successor, first)) return undefined;
          }
          const scopes = target.cont.scopedAdministrations;
          const binding = bound ?? (scopes?.length === 1 ? scopes[0].head.dose?.actionBinding : undefined);
          if (binding && isDirectElapsedRepeat(binding.frame) &&
              selectedActionOrigin(binding.frame) === selectedActionOrigin(first)) return undefined;
        }
        continue;
      }
      if (repeat.args.length === 1) {
        if (link.kind === "sequence" && !immediateRepeatSource(prior, value.members)) return undefined;
        continue;
      }
      // A PRN fragment may inherit an Amount without having a Method.
      // It cannot then supply a definite time for another dose.
      if (prior.synsem.valence.prn?.enabled && !prior.synsem.valence.instructionActions?.length) return undefined;
      // A headless immediate Amount is a real antecedent. A quantity
      // inside the Repeat's Object and a comparative bound following
      // its interval are not independent administration heads.
      const source = prior.synsem, object = repeat.args[0], target = successor.synsem;
      const anonymous = !source.head.method && !source.head.dose?.actionBinding &&
        !source.valence.instructionActions?.length && source.head.schedule?.when?.[0] === EventTiming.Immediate &&
        source.valence.temporal?.doseRanges?.length === 1 && target.head.dose &&
        target.valence.temporal?.doseRanges?.some(range =>
          (object.role === AdviceArgumentRole.Object || object.role === AdviceArgumentRole.Amount) &&
            object.span && object.span.start <= range.start && (range.end <= object.span.end ||
              selectedUnitPeriod(memberSigns.get(successor)!, target.head.dose?.unit, object.span.end, range.end)) ||
          target.head.dose?.comparator && range.start >= repeat.span.end);
      if (!anonymous && (!measuredAdministrationOwner(source) ||
          source.valence.instructionActions?.length !== 1)) continue;
      if (link.kind !== "sequence" || !selectsElapsedAmount(memberSigns.get(successor)!, repeat) ||
          context.options?.instructionActionMap && frameActionDefinition(repeat, context.options)?.acceptsAmount === false ||
          !immediateRepeatSource(prior, value.members) || successor.synsem.head.schedule?.occurrenceCap ||
          !unboundedPoint(successor) && !unboundedPoint(successor, 1)) return undefined;
    }
    value = closeCalendarRecipient(value, context);
    value = closeSharedEventFrequency(value, context);
  }
  if (value.pending || value.members.length < 2) return value;
  const sourceMembers = value.members, sourceLinks = value.links;
  // Source order defines the first selected edge, even if other endpoints or
  // duplicate adjacency witnesses are interleaved in the native vector.
  const adjacent = new Array<HpsgUtteranceLink | undefined>(sourceMembers.length);
  // A completed right edge can discharge provisional arguments carried
  // by earlier conjuncts. Use their shared Amount and actual argument objects.
  let discharged: Map<AdviceArgument, Set<AdviceArgument>> | undefined;
  for (const edge of sourceLinks) if (edge.from === edge.to - 1 && edge.to >= 0 &&
      edge.to < adjacent.length && adjacent[edge.to] === undefined) {
    adjacent[edge.to] = edge;
    if (!completeSource || edge.kind !== "coordination" || edge.from < 0) continue;
    const left = sourceMembers[edge.from], right = sourceMembers[edge.to];
    const amount = left.synsem.head.dose?.actionBinding?.argument;
    if (!amount || amount !== right.synsem.head.dose?.actionBinding?.argument) continue;
    const connector = connectiveSigns.get(edge);
    const args = connector && sharedEventArguments(memberSigns.get(left)!, memberSigns.get(right)!, connector);
    if (!args) continue;
    if (!discharged) discharged = new Map();
    let omitted = discharged.get(amount);
    if (!omitted) discharged.set(amount, omitted = new Set());
    for (const argument of args) omitted.add(argument);
  }
  const procedureIndexes = new Map<HpsgSynsem, ProcedureOccurrences>();
  const members: HpsgUtteranceMember[] = [], mapping = new Array<number>(sourceMembers.length);
  let changed = false, refined = false;
  for (let index = 0; index < sourceMembers.length; index++) {
    let current = sourceMembers[index];
    if (discharged) {
      const s = current.synsem, binding = s.head.dose?.actionBinding, method = s.head.method;
      const omitted = binding && discharged.get(binding.argument), actions = s.valence.instructionActions;
      if (binding && omitted && method?.sourceRange && actions && actions.indexOf(binding.frame) >= 0) {
        const owner = binding.frame, removed = owner.args.filter(arg => omitted.has(arg));
        if (removed.length && owner.args.indexOf(binding.argument) >= 0) {
          const base = selectActionArguments(owner, removed);
          const end = base.args.reduce((end, arg) => Math.max(end, arg.span?.end ?? end), method.sourceRange.end);
          const span = { start: owner.span.start, end };
          const clear = base.relation && removed.some(arg => arg.relation === base.relation) &&
            !base.args.some(arg => arg.relation === base.relation);
          const frame = preserveSelectedActionOrigin(base, { ...base, span, ...(clear ? { relation: undefined } : {}),
            sourceText: context.deps.sourceText?.(span.start, span.end) ?? owner.sourceText });
          current = changedMember(current, publishSelectedAdministrationAction(s, method, frame,
            actions.map(action => action === owner ? frame : action)));
          refined = true;
        }
      }
    }
    const link = adjacent[index];
    // One selected consumer cannot take its preparation on only the first
    // of its projected Times. Bind the Amount before refining that Action.
    // A second authored Method or Amount has its own valence.
    if (link?.kind === "coordination" && link.implicit && members.length &&
        !current.synsem.head.dose && current.synsem.head.method?.sourceRange) {
      const previous = members[members.length - 1].synsem;
      const binding = previous.head.dose?.actionBinding;
      if (binding?.preparation && binding.administration && previous.head.method === current.synsem.head.method) {
        const consumer = selectedMethodAction(current.synsem.valence.instructionActions ?? [], current.synsem.head.method);
        if (consumer && selectedActionOrigin(consumer) === selectedActionOrigin(binding.administration)) return undefined;
      }
    }
    // The right Start can be a later adjunct. Both derivations must respect
    // the same constituent boundary once their actual dated heads close.
    if (link?.kind === "alternative" && !link.condition) {
      const sequence = adjacent[link.from];
      if (sequence?.kind === "sequence" && sequence.phaseBoundary &&
          absorbsSharedPredecessor(sourceMembers[sequence.from], sourceMembers[link.from], current, context))
        return undefined;
    }
    // A later authored Time may complete the right daughter after its first
    // join. Refine the same selected complements once all source is present;
    // the early OR refinement still precedes inherited alternative Time.
    const connector = completeSource && link?.kind === "coordination" ? connectiveSigns.get(link) : undefined;
    if (connector && members.length) {
      const predecessor = members[members.length - 1], first = memberSigns.get(predecessor)!, second = memberSigns.get(current)!;
      const selected = selectCoordinatedAdministrationComplements(first, second, connector, context.deps.sourceText);
      if (selected) {
        const tokenIndices = new Array<number>(first.tokens.length + connector.tokens.length + second.tokens.length);
        let tokenIndex = 0;
        for (const token of first.tokens) tokenIndices[tokenIndex++] = token.index;
        for (const token of connector.tokens) tokenIndices[tokenIndex++] = token.index;
        for (const token of second.tokens) tokenIndices[tokenIndex++] = token.index;
        members[members.length - 1] = changedMember(predecessor, selected.left, { ...first,
          evidence: [...first.evidence, { rule: "hpsg.cx.utterance.coordinated-action-complements", tokenIndices }] });
        current = changedMember(current, selected.right);
        refined = true;
      }
    }
    if (completeSource && (link?.kind === "coordination" || link?.kind === "alternative") && members.length) {
      const a = members[members.length - 1].synsem, b = current.synsem;
      const left = a.head.dose, right = b.head.dose;
      // A bare hour may join before its meridiem adjoins. Check the
      // completed daughters. A Clock in the same timed list cannot
      // also supply an elliptical Amount, even before the preceding
      // administration lends its Method or unit.
      if (!link.condition && !link.phaseBoundary && right && !right.actionBinding &&
          (!right.unit || right.unit === left?.unit) && (!b.head.method || a.head.method === b.head.method) &&
          a.head.schedule?.timeOfDay?.length &&
          b.valence.temporal?.eventAnchors?.length === 1) {
        const amount = b.valence.temporal.doseRanges, event = b.valence.temporal.eventAnchors[0];
        if (event.bare && !event.owner && amount?.length === 1 && amount[0].start === current.sourceRange.start &&
            a.valence.temporal?.clocks?.some(clock => !clock.relation && clock.selectedScope === "administration" &&
              clock.sourceRange.end <= link.sourceRange.start)) {
          // A shared independent directive can also be present on the
          // selected sign. The Amount identifies its own first token.
          const tokens = memberSigns.get(current)!.tokens;
          const first = tokens.findIndex(token => token.sourceStart === amount[0].start);
          const hour = tokens[first], suffix = tokens[first + 1];
          if (hour && suffix && hour.sourceEnd === amount[0].end &&
              suffix.sourceStart === event.sourceRange.start && suffix.sourceEnd === event.sourceRange.end &&
              parseClockToken(hour, suffix)?.tokens.length === 2) return undefined;
        }
      }
    }
    if (completeSource && link?.kind === "coordination" && members.length) {
      const previous = members[members.length - 1], site = previous.synsem.valence.site;
      // A Route can head two timed Amounts without an overt Method. Wait
      // for both conjuncts to close so a local Route or Site always wins.
      const a = previous.synsem, b = current.synsem, route = a.head.route;
      const left = a.head.dose, right = b.head.dose;
      if (!a.head.method && !b.head.method && route?.code && route.sourceRange &&
          route.attachmentClass !== "procedure" && !b.valence.site &&
          (!b.head.route || site && b.head.route.code === route.code) &&
          (!site || site.routeHint === route.code && !site.actionOwner && !site.coordination &&
            site.attachmentClass !== "procedure") &&
          left?.unit && left.unit === right?.unit && !left.defaulted && !right.defaulted &&
          !left.actionBinding && !right.actionBinding && left.attachmentClass !== "procedure" &&
          right.attachmentClass !== "procedure" && !selectedAdministrationRate(a) && !selectedAdministrationRate(b) &&
          previous.phase === current.phase && !previous.choice && !current.choice &&
          unqualifiedRecipient(a) && unqualifiedRecipient(b) &&
          independentlyTimedAmount(memberSigns.get(previous)!) && independentlyTimedAmount(memberSigns.get(current)!) &&
          (!site || !localSiteAtCadence(memberSigns.get(current)!, route))) {
        const selected = inheritHead(current, previous, true);
        if (selected !== current) { current = selected; refined = true; }
      }
      // The selected anatomical argument cannot cross a boundary which
      // purports to introduce that argument's tail as a second regimen.
      if (site?.actionOwner && site.range && !site.coordination && !current.synsem.head.dose &&
          site.range.end === previous.sourceRange.end && current.synsem.valence.site?.range?.start === current.sourceRange.start &&
          site.actionOwner.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span &&
            arg.span.start <= site.range!.start && arg.span.end === current.synsem.valence.site!.range!.end))
        return undefined;
    }
    if (completeSource && link?.kind === "coordination" && members.length &&
        current.synsem.cont.eventSelections?.length && adjacent[link.from]?.kind !== "coordination") {
      const selected = selectMeasuredRepeat(members[members.length - 1], current, context);
      if (selected !== current) { current = selected; refined = true; }
    }
    const prior = link && adjacent[link.from];
    const fused = members.length && link
      ? composeProcedureMembers(members[members.length - 1], current, link, context, procedureIndexes, completeSource,
          prior?.kind === "sequence" && prior.phaseBoundary && !prior.condition
            ? sourceMembers[prior.from]?.synsem : undefined) ??
        (completeSource ? fuseSupplementalHydrationAdvice(members[members.length - 1], current, link, context) : undefined) ??
        (completeSource ? fuseMedicationReferenceAdvice(members[members.length - 1], current, link, context) : undefined) ??
        fuseSupportMembers(members[members.length - 1], current, link, context) ??
        fuseRepeatedQualifierMembers(members[members.length - 1], current, link, context) ??
        fuseReferencedMembers(members[members.length - 1], current, link, context) ??
        fuseTimedMembers(members[members.length - 1], current, link, context, completeSource) : undefined;
    if (fused) {
      members[members.length - 1] = fused;
      changed = true;
      // A newly bound Amount may now discharge the immediately preceding
      // local procedure. Reopen only its own actual link and positions.
      const binding = fused.synsem.head.dose?.actionBinding;
      if (completeSource && members.length > 1 && prior?.kind === "independent" && prior.implicit &&
          mapping[prior.from] === members.length - 2 && mapping[prior.to] === members.length - 1 &&
          binding?.preparation && binding.administration && fused.synsem.valence.site?.treatmentLocus &&
          members[members.length - 2].synsem.head.schedule?.attachmentClass === "procedure") {
        const bound = composeProcedureMembers(members[members.length - 2], fused, prior, context, procedureIndexes, true);
        if (bound) {
          members.pop();
          members[members.length - 1] = bound;
          for (let j = index - 1; j >= 0 && mapping[j] === members.length; j--) mapping[j]--;
        }
      }
    } else members.push(current);
    mapping[index] = members.length - 1;
  }
  if (!changed) return refined ? { ...value, members } : value;
  const links: HpsgUtteranceLink[] = [];
  for (let l = 0; l < sourceLinks.length; l++) {
    const edge = sourceLinks[l], from = mapping[edge.from], to = mapping[edge.to];
    if (from !== to) links.push(movedLink(edge, from, to,
      edge.cadenceDonor === undefined ? undefined : mapping[edge.cadenceDonor]));
  }
  const phases = new Map<number, number>();
  for (let index = 0; index < members.length; index++) {
    const phase = members[index].phase;
    let selectedPhase = phases.get(phase);
    if (selectedPhase === undefined) { selectedPhase = phases.size; phases.set(phase, selectedPhase); }
    members[index] = changedMember(members[index], members[index].synsem, undefined, selectedPhase);
  }
  let adjuncts: HpsgUtteranceAdjunct[] | undefined;
  if (value.adjuncts) {
    adjuncts = new Array<HpsgUtteranceAdjunct>(value.adjuncts.length);
    for (let i = 0; i < value.adjuncts.length; i++) {
      const scope = value.adjuncts[i];
      adjuncts[i] = movedScope(scope, mapping[scope.from], mapping[scope.to]);
    }
  }
  return { ...value, members, links, ...(adjuncts ? { adjuncts } : {}) };
}

function movedScope(scope: HpsgUtteranceAdjunct, from: number, to: number): HpsgUtteranceAdjunct {
  if (scope.from === from && scope.to === to) return scope;
  const result = { ...scope, from, to };
  utteranceAdjunctSigns.set(result, utteranceAdjunctSigns.get(scope)!);
  return result;
}
/** This marker's predicate is bound by the actual antecedent daughter; each
 * consequent member still closes its own selected Action/Amount scope. */
function selectedAlternativeMarker(
  sign: HpsgSign, condition: HpsgInstructionConditionDaughter
): HpsgSign {
  const synsem: HpsgSynsem = { head: {}, valence: { instructionCondition: condition }, cont: {} };
  return { ...sign, synsem,
    fs: { ...sign.fs, features: { ...sign.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}
function scopeAlternativeMember(
  item: HpsgUtteranceMember, markerSign: HpsgSign, context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const condition = markerSign.synsem.valence.instructionCondition!;
  if (item.synsem.valence.instructionConditionAntecedents?.some(value =>
      value.alternative && value.sourceStart === condition.sourceStart && value.sourceEnd === condition.sourceEnd &&
      equalStructuredValues(value.clinicalCondition, condition.clinicalCondition))) return item;
  const original = memberSigns.get(item)!;
  const selected = combineSigns(markerSign, original, context.deps, "hpsg.cx.utterance.alternate-consequent");
  if (!selected || !closed(selected)) return undefined;
  const adjunct = selected.synsem.cont.clinicalAdjunct;
  const synsem = adjunct ? { ...selected.synsem, cont: { ...selected.synsem.cont,
    clinicalAdjunct: { ...adjunct, localRanges: item.synsem.cont.clinicalAdjunct?.localRanges ?? [] } } } : selected.synsem;
  return changedMember(item, synsem, selected);
}
function alternateDomainEnd(value: HpsgUtterance): number {
  const boundary = value.links.find(link => link.kind === "sequence" || link.kind === "independent");
  return boundary?.from ?? value.members.length - 1;
}
function ownsAntecedent(item: HpsgUtteranceMember, condition: HpsgInstructionConditionDaughter): boolean {
  const antecedent = condition.antecedent;
  return Boolean(antecedent && item.synsem.valence.instructionConditionAntecedents?.some(selected =>
    selected.sourceStart === antecedent.sourceStart && selected.sourceEnd === antecedent.sourceEnd &&
    equalStructuredValues(selected.predicate, antecedent.predicate) &&
    // A fronted predicate selects its coordinated constituent. A postposed
    // predicate closes a particular target, even if another target shares it.
    (antecedent.sourceEnd <= antecedent.targetStart ||
      selected.targetStart === antecedent.targetStart && selected.targetEnd === antecedent.targetEnd)));
}
/** A selected withholding consequent suppresses an existing administration.
 * Its inverse permits that administration and the alternate consequent together. */
function withholdingContinuation(
  condition: HpsgInstructionConditionDaughter, members: readonly HpsgUtteranceMember[]
): boolean {
  const antecedent = condition.antecedent;
  if (!condition.clinicalCondition || !antecedent?.frames.length) return false;
  // The selected binding already proves the complete withholding target,
  // including a primary administration whose own directive supplies negation.
  for (const item of members) {
    if (!ownsAntecedent(item, condition)) continue;
    const actions = item.synsem.valence.instructionActions;
    if (!actions?.length) continue;
    const occurrences = selectedActionOccurrences(actions);
    for (const scope of item.synsem.cont.scopedAdministrations ?? []) {
      const selected = scope.condition, bound = selected.boundWithholdingActions;
      if (!bound?.length || selected.predicate !== antecedent.predicate ||
          selected.sourceStart !== antecedent.sourceStart || selected.sourceEnd !== antecedent.sourceEnd) continue;
      // This selected consequent suppresses its own recipient. A separate
      // administration can keep an independent predicate and coexist with the
      // inverse consequent; it is not an exclusive branch of the withholding.
      if (antecedent.frames.every(frame => {
        const current = occurrences.current(frame);
        return Boolean(current && bound.some(value => occurrences.current(value) === current));
      })) return true;
    }
  }
  return false;
}
/** Sharing this actual predicate does not transfer the recipient's local guard. */
function localRangesOutsideSharedPredicate(original: HpsgSign, adjunct: HpsgSign): TextRange[] {
  const predicate = adjunct.synsem.valence.instructionCondition;
  return predicate?.predicate ? (original.synsem.cont.clinicalAdjunct?.localRanges ?? []).filter(range =>
    range.start < predicate.sourceStart || predicate.sourceEnd < range.end) : [];
}
/**
 * A marked manipulation may select a stated dose across a coordination.
 * Require a unique match and a definite disagreement on every other member.
 * Equal or incomparable quantities leave the ordinary scope available.
 */
function measuredManipulationRecipient(
  adjunct: HpsgSign, members: readonly HpsgUtteranceMember[], from: number, to: number
): number | undefined {
  const actions = adjunct.synsem.valence.instructionActions;
  if (from === to || !actions?.length || !negativeAdjunct(adjunct)) return undefined;
  if (actions.length === 1 ? !markedInstructionWarning(adjunct) :
      !sharedProhibition(adjunct) || actions.some((a, index) => index !== actions.length - 1 &&
        (a.args.length || a.predicate.semanticClass !== "manipulate"))) return undefined;
  return measuredManipulationTarget(actions[actions.length - 1], members, from, to);
}

function measuredManipulationTarget(
  action: AdviceFrame, members: readonly HpsgUtteranceMember[], from: number, to: number
): number | undefined {
  const argument = action.args[0];
  if (action.predicate.semanticClass !== "manipulate" || action.polarity !== AdvicePolarity.Negate ||
      action.force !== AdviceForce.Warning || action.args.length !== 1 ||
      argument.role !== AdviceArgumentRole.Amount || !argument.quantity || !argument.span) return undefined;
  let recipient: number | undefined;
  for (let i = from; i <= to; i++) {
    const dose = members[i].synsem.head.dose;
    // The measured nominal identifies a recipient across a change of
    // schedule. A different phase cannot license a mismatched Amount.
    if (!dose || dose.attachmentClass === "procedure") return undefined;
    const match = sameScalarTargetDose(argument.quantity, dose);
    if (match === undefined || match && recipient !== undefined) return undefined;
    if (match) recipient = i;
  }
  return recipient;
}

function extendSelectedScope(
  members: HpsgUtteranceMember[], scope: HpsgUtteranceAdjunct,
  from: number, to: number, context: HpsgClauseContext
): HpsgUtteranceAdjunct | undefined {
  if (scope.boundaryPending) return movedScope(scope, from, to);
  const adjunct = utteranceAdjunctSigns.get(scope)!, anatomical = anatomicalCalendarTargets(adjunct);
  if (!scope.alternativeGroup && scope.from === scope.to && (from < scope.from || to > scope.to)) {
    // A marked warning can have gained a coordinated predicate on the
    // selected recipient after its initial attachment. Its original daughter
    // cannot carry just one half of shared negation to another recipient.
    const recipient = members[scope.from];
    const actions = recipient.synsem.valence.instructionActions;
    const links = recipient.synsem.valence.instructionCoordinations;
    const scoped = scope.synsem.valence.instructionActions;
    if (scoped?.length && actions?.length && selectedActionOccurrences(actions).current(scoped[0])) {
      const owner = measuredManipulationRecipient(adjunct, members, from, to);
      if (owner === scope.from) return scope;
      // A trailing warning can attach to the group as a whole. A competing
      // local derivation cannot share it from a provably different dose.
      if (owner !== undefined && (scope.from === to && scope.sourceRange.end === members[to].sourceRange.end ||
          scope.from === from && scope.sourceRange.start === members[from].sourceRange.start)) return undefined;
    }
    if (links?.length && actions && scoped?.length && markedInstructionWarning(adjunct)) {
      const selected = selectedActionOccurrences(actions);
      const carried = selectedActionOccurrences(scoped);
      for (const link of links) {
        const tail = selected.current(link.right);
        if (tail?.polaritySource !== "shared" || tail.polarity !== AdvicePolarity.Negate) continue;
        const head = selected.current(link.left);
        if (head?.force === AdviceForce.Warning && head.polarity === AdvicePolarity.Negate &&
            !!carried.current(head) !== !!carried.current(tail)) {
          // Shared negation keeps the conjuncts in one domain. An Amount
          // on the final conjunct can disprove this local attachment even
          // when the initial adjunct contained only the first predicate.
          if (head.predicate.semanticClass === "manipulate" && !head.args.length &&
              scope.from === to && tail.span.end === recipient.sourceRange.end) {
            const owner = measuredManipulationTarget(tail, members, from, to);
            if (owner !== undefined && owner !== scope.from) return undefined;
          }
          return scope;
        }
      }
    }
  }
  // The adjacent branch owns a measured calendar warning. Its target
  // closes over the completed choice without repeating the Action.
  if (!scope.alternativeGroup && scope.from === scope.to && members[scope.from].choice &&
      (from < scope.from || to > scope.to)) {
    const target = scope.synsem.cont.clinicalAdjunct?.conditionTarget;
    if (target?.dose && selectedMedicationCalendarTarget(target, scope.synsem) &&
        eventCalendarTargets(adjunct) && members[from].choice?.groupId === members[scope.from].choice!.groupId &&
        members[to].choice?.groupId === members[scope.from].choice!.groupId) return scope;
  }
  // The bound can close before the preceding or following phase joins.
  // Keep sharing with other conjuncts of its own phase in either association.
  if ((from < scope.from || to > scope.to) && phaseLocalScheduleAdjunct(adjunct)) {
    while (from < scope.from && members[from].phase !== members[scope.from].phase) from++;
    while (to > scope.to && members[to].phase !== members[scope.to].phase) to--;
  }
  // The scoped clause can join its earlier or later siblings after binding
  // its original recipient. A new member must select the same conditional
  // target, exactly as when the adjunct combines with an existing group.
  const target = !anatomical && !scope.alternativeGroup && (from < scope.from || to > scope.to)
    ? pendingConditionalTarget(adjunct.synsem)?.conditionTarget : undefined;
  const selectors = target && (target.members ?? [target]);
  const paired = !!selectors?.some(item => item.quantifier === "both") &&
    eventCalendarPair({ members }, from, to);
  // An open target can still bind when its other conjunct arrives. Only a
  // previously bound program can license the recipient-only restriction.
  const conditional = selectors?.every(item => {
    for (let i = scope.from; i <= scope.to; i++) {
      if (members[i].synsem.cont.clinicalAdjunct?.condition &&
          eventCalendarTargetMatches(item, members[i], paired, adjunct.synsem)) return true;
    }
    return false;
  }) ? selectors : undefined;
  const shareManner = conditional && independentAdministrationManner(adjunct.synsem);
  const pairedSite = from < scope.from && target ? pairedConditionalSite(adjunct) : undefined;
  for (let index = from; index <= to; index++) {
    if (scope.from <= index && index <= scope.to) continue;
    const original = memberSigns.get(members[index])!;
    if (scope.alternativeGroup) {
      const selected = scopeAlternativeMember(members[index], adjunct, context);
      if (!selected) return undefined;
      const own = selected.choice, prior = members[scope.to].choice!;
      members[index] = changedMember(selected, selected.synsem, undefined, selected.phase,
        own ? { ...own, groupId: scope.alternativeGroup } : prior);
      continue;
    }
    const targets = anatomical?.filter(target => anatomicalCalendarTargetMatches(target, original.synsem));
    if (anatomical && !targets!.length) continue;
    if (conditional && !shareManner && !conditional.some(item =>
        eventCalendarTargetMatches(item, members[index], paired, adjunct.synsem))) continue;
    // Late left siblings need the selected target daughter as well as the
    // predicate. An empty target list would retain advice without its guard.
    if (pairedSite && !eventCalendarTargetMatches(pairedSite, members[index], false, adjunct.synsem)) continue;
    const selected = targets ? inheritCalendarAdjunct(original, adjunct, targets, context)
      : pairedSite ? composeAdjunct(original, adjunct, context, "left", [pairedSite], false, false, false, true)
      : composeAdjunct(original, adjunct, context);
    if (!selected || !closed(selected)) return undefined;
    const synsem = selected.synsem.cont.clinicalAdjunct
      ? Object.assign({}, selected.synsem, {
          cont: Object.assign({}, selected.synsem.cont, {
            clinicalAdjunct: Object.assign({}, selected.synsem.cont.clinicalAdjunct, {
              localRanges: localRangesOutsideSharedPredicate(original, adjunct)
            })
          })
        })
      : selected.synsem;
    // The shared daughter belongs to the utterance adjunct. Keep this
    // clause's actual constituent extent for subsequent reference composition.
    members[index] = changedMember(members[index], synsem, Object.assign({}, original, { evidence: selected.evidence }));
  }
  return movedScope(scope, from, to);
}
const LIMITS = ["maxDosePerPeriod", "maxDosePerAdministration", "occurrenceCap"] as const;
/** Inherited shared values do not fill the recipient's authored allowance slot. */
function ownsLocalAllowance(sign: HpsgSign): boolean {
  const schedule = sign.synsem.head.schedule;
  return Boolean(schedule && sign.evidence.some(proof =>
    proof.scheduleFields?.some(field => LIMITS.some(key => field === key && schedule[key] !== undefined)) &&
    proof.tokenIndices.every(index => sign.span.start <= index && index < sign.span.end)));
}
function withGroup(item: HpsgUtteranceMember, administrationGroup: string): HpsgUtteranceMember {
  if (item.administrationGroup === administrationGroup) return item;
  const result = Object.assign({}, item, { administrationGroup });
  memberSigns.set(result, memberSigns.get(item)!);
  return result;
}
function hasCalendarRestriction(synsem: HpsgSynsem): boolean {
  const adjunct = synsem.cont.clinicalAdjunct;
  return Boolean(adjunct?.excludedDates?.length || adjunct?.excludedWeekdays?.length);
}
/** Shared Time daughters unify their actual trailing calendar adjunct value. */
function shareCalendar(
  target: HpsgUtteranceMember, donor: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgUtteranceMember {
  const adjunct = donor.synsem.cont.clinicalAdjunct;
  if (!adjunct || !hasCalendarRestriction(donor.synsem) || hasCalendarRestriction(target.synsem)) return target;
  const modifier: HpsgSynsem = { head: {}, valence: {}, cont: { clinicalAdjunct: {
    excludedDates: adjunct.excludedDates, excludedWeekdays: adjunct.excludedWeekdays,
    localRanges: [], evidence: adjunct.evidence.filter(item => item.kind === "calendar-exclusion")
  } } };
  const synsem = unifySynsem(target.synsem, modifier, context.deps);
  const selected = synsem && clauseMother(memberSigns.get(target)!, memberSigns.get(donor)!, synsem,
    "hpsg.cx.utterance.shared-calendar-adjunct");
  return selected ? changedMember(target, selected.synsem, selected) : target;
}
function selectAllowance(
  target: HpsgUtteranceMember, donor: HpsgUtteranceMember,
  allowance: NonNullable<HpsgUtteranceMember["allowance"]>
): HpsgUtteranceMember {
  const schedule: HpsgScheduleFeature = { ...target.synsem.head.schedule };
  if (allowance.count !== undefined || allowance.countMax !== undefined) {
    delete schedule.count; delete schedule.countMax;
  }
  if (!ownsLocalAllowance(memberSigns.get(target)!))
    for (const key of LIMITS) if (schedule[key] === undefined && donor.synsem.head.schedule?.[key] !== undefined)
      (schedule as Record<string, unknown>)[key] = donor.synsem.head.schedule![key];
  const selected = changedMember(target, { ...target.synsem, head: { ...target.synsem.head, schedule } });
  const result = { ...selected, allowance };
  memberSigns.set(result, memberSigns.get(selected)!);
  return result;
}
/** A shared Time can already carry a clinical adjunct, so it need not
 * be a pure schedule. The same Count daughter must have reached every
 * recipient of this one administration. Equal local counts do not suffice. */
function distributedOccurrenceCount(
  sign: HpsgSign, members: readonly HpsgUtteranceMember[], group: string
): boolean {
  const schedule = sign.synsem.head.schedule;
  if (!schedule || schedule.count === undefined && schedule.countMax === undefined) return false;
  const constraint = sign.synsem.valence.temporal?.constraints?.find(value =>
    !value.owner && !value.selectedScope && value.value.count === schedule.count &&
    value.value.countMax === schedule.countMax);
  if (!constraint) return false;
  let recipients = 0;
  for (const member of members) {
    if (member.administrationGroup !== group) continue;
    const selected = member.synsem.head.schedule;
    // This Count supplies no evidence for sharing a different local limit.
    if (member.allowance || !selected || selected.count !== schedule.count || selected.countMax !== schedule.countMax ||
        LIMITS.some(key => selected[key] !== undefined) ||
        (member.synsem.valence.temporal?.constraints?.indexOf(constraint) ?? -1) < 0) return false;
    recipients++;
  }
  return recipients > 1;
}

function sharedAllowance(
  donor: HpsgUtteranceMember, groupId: string, shareCount: boolean,
  previous?: HpsgUtteranceMember["allowance"]
): HpsgUtteranceMember["allowance"] {
  const schedule = donor.synsem.head.schedule;
  const count = shareCount ? schedule?.count : previous?.count;
  const countMax = shareCount ? schedule?.countMax : previous?.countMax;
  if (count === undefined && countMax === undefined && !previous &&
      !LIMITS.some(key => schedule?.[key] !== undefined)) return undefined;
  return { groupId, ...(count !== undefined ? { count } : {}),
    ...(countMax !== undefined ? { countMax } : {}), sameAdministration: true };
}
/** A complete daily Clock domain agrees with its authored recurrence. An
 * explicit adjustment selects that domain's remaining or replacement points. */
function adjustedClockCadence(donor: HpsgSynsem, target: HpsgSynsem): HpsgScheduleFeature | undefined {
  const before = donor.head.schedule, after = target.head.schedule;
  const original = before?.timeOfDay, selected = after?.timeOfDay;
  if (!original?.length || !selected?.length || original.length === selected.length ||
      before!.frequency !== original.length || before!.frequencyMax !== undefined ||
      before!.period !== 1 || before!.periodMax !== undefined || before!.periodUnit !== "d" ||
      before!.when?.length || before!.activityTiming?.length || after!.when?.length || after!.activityTiming?.length)
    return undefined;
  const actualDomain = (synsem: HpsgSynsem, values: readonly string[]): boolean =>
    values.every((value, index) => values.indexOf(value) === index &&
      synsem.valence.temporal?.clocks?.some(clock =>
        clock.selectedScope === "administration" && clock.values.indexOf(value) >= 0));
  if (!actualDomain(donor, original) || !actualDomain(target, selected)) return undefined;
  return { frequency: selected.length, period: 1, periodUnit: FhirPeriodUnit.Day, timingCode: undefined };
}
/** The retained Clock daughter selects its exact Time occurrences. Original
 * lexical Actions remain in the two derivation daughters; current bindings use
 * one retained reading and preserve the actual Amount argument. */
function selectRetainedClockArguments(previous: HpsgSynsem, selected: HpsgSynsem): HpsgSynsem {
  const before = previous.valence.temporal?.clocks, after = selected.valence.temporal?.clocks;
  const times = selected.head.schedule?.timeOfDay;
  if (!before?.length || !after || !times) return selected;
  const removed: Array<{ owner?: AdviceFrame; argument: AdviceArgument }> = [];
  for (const clock of before) {
    if (clock.selectedScope !== "administration") continue;
    for (const argument of clock.arguments ?? [])
      if (argument.role === AdviceArgumentRole.Time && argument.span && argument.normalized !== undefined &&
          clock.values.indexOf(argument.normalized) >= 0 && times.indexOf(argument.normalized) < 0)
        removed.push({ owner: clock.owner, argument });
  }
  if (!removed.length) return selected;
  const sameTime = (left: AdviceArgument, right: AdviceArgument): boolean =>
    left.role === AdviceArgumentRole.Time && right.role === AdviceArgumentRole.Time &&
    left.normalized === right.normalized && Boolean(left.span && right.span &&
      left.span.start === right.span.start && left.span.end === right.span.end);
  const originalActions = selected.valence.instructionActions;
  const actions = originalActions?.map(action => selectActionArguments(action, action.args.filter(argument =>
    removed.some(value => value.owner && selectedActionOrigin(value.owner) === selectedActionOrigin(action) &&
      sameTime(value.argument, argument)))));
  const owner = (frame: AdviceFrame): AdviceFrame => {
    if (actions && originalActions) for (let index = 0; index < actions.length; index++)
      if (actions[index] !== originalActions[index] &&
          selectedActionOrigin(originalActions[index]) === selectedActionOrigin(frame)) return actions[index];
    return frame;
  };
  const selectDose = (dose: HpsgSynsem["head"]["dose"]): HpsgSynsem["head"]["dose"] => {
    const binding = dose?.actionBinding;
    if (!dose || !binding) return dose;
    const frame = owner(binding.frame), administration = binding.administration && owner(binding.administration);
    return frame === binding.frame && administration === binding.administration ? dose :
      { ...dose, actionBinding: { ...binding, frame, administration } };
  };
  const dose = selectDose(selected.head.dose);
  const selectedDose = (value: HpsgSynsem["head"]["dose"]) =>
    value === selected.head.dose ? dose : selectDose(value);
  const method = selected.head.method, reference = method?.doseReference;
  const selectedMethod = reference && owner(reference.frame) !== reference.frame
    ? { ...method!, doseReference: { ...reference, frame: owner(reference.frame) } } : method;
  const clocks = after.map(clock => ({ ...clock,
    arguments: clock.arguments?.filter(argument => !removed.some(value =>
      value.owner === clock.owner && sameTime(value.argument, argument))),
    ...(clock.owner ? { owner: owner(clock.owner) } : {}) }));
  type Target = NonNullable<HpsgSynsem["valence"]["instructionWithholding"]>[number]["target"];
  const retainedTarget = (target: Target): Target | undefined => {
    const timeOfDay = target.timeOfDay?.filter(value =>
      (previous.head.schedule?.timeOfDay?.indexOf(value) ?? -1) < 0 || times.indexOf(value) >= 0);
    if (target.timeOfDay?.length && !timeOfDay?.length) return undefined;
    const members = target.members?.map(retainedTarget).filter((value): value is Target => value !== undefined);
    if (target.members?.length && !members?.length) return undefined;
    return { ...target, ...(target.timeOfDay ? { timeOfDay } : {}), ...(target.members ? { members } : {}) };
  };
  const withholding: Array<NonNullable<HpsgSynsem["valence"]["instructionWithholding"]>[number]> | undefined =
    selected.valence.instructionWithholding ? [] : undefined;
  if (withholding) for (const value of selected.valence.instructionWithholding!) {
    const frame = owner(value.frame);
    if (frame === value.frame) { withholding.push(value); continue; }
    const target = retainedTarget(value.target);
    if (target) withholding.push({ ...value, frame, target });
  }
  const instructions = (values: HpsgSynsem["valence"]["instructions"]) =>
    values?.map(value => value.frames ? { ...value, frames: value.frames.map(owner) } : value);
  const site = selected.valence.site;
  const temporal = selected.valence.temporal;
  const condition = selected.cont.condition;
  const clinical = selected.cont.clinicalAdjunct;
  const technique = selected.cont.administrationTechnique;
  return { ...selected,
    head: { ...selected.head, dose, method: selectedMethod },
    valence: { ...selected.valence, instructionActions: actions,
      instructionAmounts: selected.valence.instructionAmounts?.map(value => ({ ...value,
        dose: selectedDose(value.dose)!,
        ...(value.method === method ? { method: selectedMethod } : {}) })),
      instructionDirectives: selected.valence.instructionDirectives?.map(value =>
        owner(value.frame) === value.frame ? value : { ...value, frame: owner(value.frame) }),
      instructionWithholding: withholding,
      instructionReferences: selected.valence.instructionReferences?.map(value => ({ ...value, frame: owner(value.frame) })),
      instructionCoordinations: selected.valence.instructionCoordinations?.map(value =>
        ({ ...value, left: owner(value.left), right: owner(value.right) })),
      instructionSupports: selected.valence.instructionSupports?.map(value => ({ ...value, frame: owner(value.frame),
        ...(value.administration ? { administration: owner(value.administration) } : {}) })),
      instructionManners: selected.valence.instructionManners?.map(value => ({ ...value, frame: owner(value.frame),
        instruction: value.instruction.frames ? { ...value.instruction, frames: value.instruction.frames.map(owner) } : value.instruction })),
      instructions: instructions(selected.valence.instructions),
      ...(site ? { site: { ...site,
        ...(site.actionOwner ? { actionOwner: owner(site.actionOwner) } : {}),
        ...(site.administrationOwner ? { administrationOwner: owner(site.administrationOwner) } : {}),
        ...(site.preparationHeads ? { preparationHeads: site.preparationHeads.map(owner) } : {}) } } : {}),
      temporal: { ...temporal, clocks,
        constraints: temporal?.constraints?.map(value => value.owner ? { ...value, owner: owner(value.owner) } : value),
        eventAnchors: temporal?.eventAnchors?.map(value => value.owner ? { ...value, owner: owner(value.owner) } : value) } },
    cont: { ...selected.cont,
      ...(condition?.frames ? { condition: { ...condition, frames: condition.frames.map(owner) } } : {}),
      ...(clinical?.withholding ? { clinicalAdjunct: { ...clinical,
        withholding: { ...clinical.withholding, frames: clinical.withholding.frames.map(owner) } } } : {}),
      eventSelections: selected.cont.eventSelections?.map(value => ({ ...value,
        ...(value.owner ? { owner: owner(value.owner) } : {}),
        ...(value.instruction?.frames ? { instruction: { ...value.instruction, frames: value.instruction.frames.map(owner) } } : {}) })),
      instructionRelations: selected.cont.instructionRelations?.map(value => ({ ...value,
        from: value.from.action ? { ...value.from, action: owner(value.from.action) } : value.from,
        to: value.to.action ? { ...value.to, action: owner(value.to.action) } : value.to })),
      ...(technique ? { administrationTechnique: { ...technique, head: owner(technique.head), complement: owner(technique.complement),
        ...(technique.continuation ? { continuation: owner(technique.continuation) } : {}) } } : {}) } };
}
/** Match only the actual selected nominal occurrence, never source wording. */
function eventNominalArgument(argument: AdviceArgument, event: HpsgEventSelection, context: HpsgClauseContext): boolean {
  return argument.role === AdviceArgumentRole.Time && Boolean(argument.span && event.daughters.some(daughter =>
    context.tokens[daughter.nominal.start].sourceStart === argument.span!.start &&
    context.tokens[daughter.nominal.end - 1].sourceEnd === argument.span!.end));
}

/** The selected branch supplies its actual Event daughters and measure. The
 * retained lexical instruction alternative stays provenance of the original phrase. */
function adjustmentEventProjection(
  prior: HpsgUtteranceMember, event: HpsgEventSelection, when: readonly EventTiming[],
  context: HpsgClauseContext
): HpsgEventSelection | undefined {
  if (event.representation !== "schedule" || !event.timing || !event.owner) return undefined;
  const branchIndex = event.alternativeDaughters && prior.choice?.groupId ===
    eventChoiceGroup(event)
    ? event.alternativeDaughters.findIndex((_, index) => prior.choice!.branchId === eventChoiceBranch(index)) : -1;
  if (event.alternativeDaughters && branchIndex < 0) return undefined;
  const branch = branchIndex < 0 ? event.daughters : event.alternativeDaughters![branchIndex];
  const options = event.timing.schedule.eventAlternatives;
  const schedule = branchIndex >= 0 ? options?.[branchIndex]
    : options && prior.choice?.groupId === eventChoiceGroup(event)
      ? options.find((_, index) => prior.choice!.branchId === eventChoiceBranch(index))
      : event.timing.schedule;
  if (!schedule) return undefined;
  const daughters = branch.filter(daughter => {
    const nominal = daughter.nominal.event?.timing;
    const relation = daughter.relation && MEAL_TIMING_BY_RELATION.get(daughter.relation as "before" | "after" | "with");
    const selected = daughter.timing ?? (nominal && (relation?.get(nominal) ?? nominal));
    return selected !== undefined && when.some(value => value === selected);
  });
  if (!daughters.length) return undefined;
  const projected = { ...event, daughters, alternativeDaughters: undefined,
    coordination: daughters.length > 1 ? "conjunction" as const : undefined };
  const arguments_: AdviceArgument[] = [];
  for (const daughter of daughters) {
    const start = context.tokens[daughter.nominal.start].sourceStart;
    const end = context.tokens[daughter.nominal.end - 1].sourceEnd;
    // A cadence can intervene between the Action and the Event. In that
    // reading the selected Event itself owns the nominal Time argument.
    const atNominal = (value: AdviceArgument) => value.role === AdviceArgumentRole.Time &&
      value.span?.start === start && value.span.end === end;
    const argument = event.owner.args.find(atNominal) ?? event.timing.arguments.find(atNominal);
    // A single shared phrase is source evidence for the disjunction.
    // Neither individual option owns that entire phrase as its argument.
    if (!argument && options && event.timing.arguments.length === 1 &&
        event.timing.arguments[0].authoredPhrase && event.timing.arguments[0].span?.start === event.source.start &&
        event.timing.arguments[0].span.end === event.source.end) continue;
    if (!argument) return undefined;
    const relation = daughter.relation as AdviceRelation | undefined ??
      daughter.argumentRelation ?? daughter.nominal.argument?.relation;
    const quantity = daughter.quantity;
    const sameQuantity = !quantity || argument.quantity?.value === quantity.value &&
      argument.quantity?.unit === quantity.unit && argument.quantity?.comparator === quantity.comparator;
    arguments_.push(argument.relation === relation && sameQuantity ? argument : { ...argument, relation,
      ...(quantity ? { quantity: { ...argument.quantity, value: quantity.value, unit: quantity.unit,
        comparator: quantity.comparator } } : {}) });
  }
  const anchors = event.timing.anchors?.filter(anchor => when.some(value => value === anchor.event) &&
    daughters.some(daughter => context.tokens[daughter.start].sourceStart === anchor.sourceRange.start &&
      context.tokens[daughter.nominal.end - 1].sourceEnd === anchor.sourceRange.end));
  return { ...projected, timing: { ...event.timing, arguments: arguments_, anchors,
    schedule: { ...event.timing.schedule, eventAlternatives: undefined, when: [...when],
      offset: schedule.offset, offsetMin: schedule.offsetMin, offsetMax: schedule.offsetMax } } };
}

/** Publish only the selected Event's actual nominal arguments. A closed
 * relation-choice head can also discharge its own untyped provisional Time. */
function selectRetainedEventArguments(
  previous: HpsgSynsem, selected: HpsgSynsem, context: HpsgClauseContext
): HpsgSynsem {
  let result = selected;
  for (const action of selected.valence.instructionActions ?? []) {
    const origin = selectedActionOrigin(action);
    const events = selected.cont.eventSelections?.filter(current =>
      current.owner && selectedActionOrigin(current.owner) === origin &&
      current.representation === "schedule" && previous.cont.eventSelections?.some(event =>
        event.owner && selectedActionOrigin(event.owner) === origin && event.source === current.source)) ?? [];
    const removed = action.args.filter(argument => previous.cont.eventSelections?.some(event =>
      event.owner && selectedActionOrigin(event.owner) === origin && events.some(current =>
        current.source === event.source && (
          eventNominalArgument(argument, event, context) && !eventNominalArgument(argument, current, context) ||
          selectedEventChoiceHeadArgument(argument, event, context.tokens, selected, action)))));
    let frame = selectActionArguments(action, removed);
    for (const event of events) for (const argument of event.timing?.arguments ?? [])
      if (eventNominalArgument(argument, event, context) &&
          action.args.some(value => value.role === AdviceArgumentRole.Time && argument.span &&
            value.span?.start === argument.span.start && value.span.end === argument.span.end))
        frame = selectActionArgument(frame, argument);
    if (frame.relation && action.args.some(argument => argument.relation === frame.relation &&
        frame.args.indexOf(argument) < 0) && !frame.args.some(argument => argument.relation === frame.relation))
      frame = preserveSelectedActionOrigin(frame, { ...frame, relation: undefined });
    if (frame === action) continue;
    const actions = result.valence.instructionActions!.map(current => current === action ? frame : current);
    result = publishSelectedAdministrationAction(result, result.head.method, frame, actions);
  }
  return result;
}

/** A one-per-position daily cadence is partitioned with its actual Event
 * positions. An independent local recurrence does not enter this projection. */
export function dailyEventDomain(donor: HpsgSynsem, includeDirect = false): boolean {
  const before = donor.head.schedule, all = before?.when;
  if (!before || !all?.length || before.timeOfDay?.length || before.frequency !== all.length ||
      before.frequencyMax !== undefined || before.period !== 1 || before.periodMax !== undefined ||
      before.periodUnit !== "d") return false;
  for (let i = 0; i < all.length; i++) {
    const event = all[i];
    if (all.indexOf(event) !== i) return false;
    if (donor.cont.eventSelections?.some(selection => selection.representation === "schedule" &&
        selection.timing?.anchors?.some(anchor => anchor.event === event))) continue;
    if (!includeDirect || !donor.valence.temporal?.eventAnchors?.some(anchor =>
        anchor.event === event && anchor.selectedScope === "administration")) return false;
  }
  return true;
}

function adjustedEventSchedule(donor: HpsgSynsem, selected: HpsgScheduleFeature): HpsgScheduleFeature {
  const all = donor.head.schedule?.when, kept = selected.when;
  if (!all?.length || !kept?.length || kept.length >= all.length || selected.timeOfDay?.length ||
      !kept.every(event => all.indexOf(event) >= 0) || !dailyEventDomain(donor)) return selected;
  return { ...selected, frequency: kept.length, period: 1, periodUnit: FhirPeriodUnit.Day, timingCode: undefined };
}

/** An explicit adjustment selects its target within the actual preceding phase. */
function retainedAntecedent(
  prior: HpsgUtteranceMember, adjustment: HpsgUtteranceMember,
  operation: "add" | "replace-target", phase: number, context: HpsgClauseContext,
  replacementWhen?: readonly EventTiming[]
): HpsgUtteranceMember | undefined {
  const previous = prior.synsem, target = adjustment.synsem;
  const before = previous.head.schedule, after = target.head.schedule;
  if (!before) return undefined;
  const removed = replacementWhen ?? after?.when;
  const when = operation === "add" ? before.when : before.when?.filter(value => !removed?.some(selected => selected === value));
  const times = operation === "add" ? before.timeOfDay : before.timeOfDay?.filter(value => !after?.timeOfDay?.some(selected => selected === value));
  if (operation === "replace-target" && (!after?.when?.length && !after?.timeOfDay?.length ||
      !when?.length && !times?.length)) return undefined;
  // Retained and added administrations belong to the same new phase. An
  // explicit onset on the adjustment supplies its origin to both members.
  const onset = after?.phaseStartReference === "treatment-day-start" &&
    target.valence.temporal?.independentPhaseOrigin ? after.treatmentStartOffsetDays : undefined;
  const schedule: HpsgScheduleFeature = { ...before, when, timeOfDay: times,
    phaseStartReference: onset === undefined ? "previous-phase-end" : "treatment-day-start" };
  if (onset !== undefined) schedule.treatmentStartOffsetDays = onset;
  // A retained administration has the old local source but the new
  // phase's boundaries. Keep other clinical facts and evidence local.
  let clinicalAdjunct = previous.cont.clinicalAdjunct;
  const current = target.cont.clinicalAdjunct;
  if (clinicalAdjunct?.courseStart || clinicalAdjunct?.courseEnd || current?.courseStart || current?.courseEnd) {
    if (onset === undefined && (clinicalAdjunct?.courseStart || current?.courseStart)) {
      delete schedule.phaseStartReference;
      delete schedule.treatmentStartOffsetDays;
    }
    const evidence = clinicalAdjunct?.evidence.filter(item => item.kind !== "course-boundary") ?? [];
    for (const item of current?.evidence ?? []) if (item.kind === "course-boundary") evidence.push(item);
    clinicalAdjunct = { ...clinicalAdjunct, localRanges: clinicalAdjunct?.localRanges ?? [], evidence,
      courseStart: current?.courseStart, courseEnd: current?.courseEnd };
  }
  for (const field of COURSE) {
    delete schedule[field];
    if (after?.[field] !== undefined) (schedule as Record<string, unknown>)[field] = after[field];
  }
  // A Clock replacement leaves independently coordinated Event positions
  // in this phase. A daypart qualifying a Clock is not another position.
  // Divide only the donor's complete daily count on its selected daughters.
  if (operation === "replace-target" && !prior.choice && !adjustment.choice &&
      before.when?.length && when?.length === before.when.length && before.timeOfDay && times &&
      times.length < before.timeOfDay.length && countedDailyPositions(before) &&
      selectedCoordinatedTimePositions(prior)) {
    schedule.frequency = times.length + when.length;
    delete schedule.timingCode;
  }
  const anchors = previous.valence.temporal?.eventAnchors?.filter(anchor => when?.some(selected => selected === anchor.event));
  const selections = previous.cont.eventSelections?.map(event => {
    if (event.representation !== "schedule" || !event.timing) return event;
    const projected = operation === "replace-target" && when?.length
      ? adjustmentEventProjection(prior, event, when, context) : undefined;
    if (projected) return projected;
    const selectedWhen = event.timing.schedule.when?.filter(value => when?.some(selected => selected === value));
    if (event.timing.schedule.when?.length && !selectedWhen?.length) return undefined;
    const selectedAnchors = event.timing.anchors?.filter(anchor => when?.some(selected => selected === anchor.event));
    const ranges = selectedAnchors?.map(anchor => anchor.sourceRange);
    const daughters = ranges?.length ? event.daughters.filter(daughter => ranges.some(range =>
      context.tokens[daughter.start].sourceStart <= range.start && range.end <= context.tokens[daughter.end - 1].sourceEnd))
      : event.daughters;
    const arguments_ = ranges?.length ? event.timing.arguments.filter(argument => !argument.span || ranges.some(range =>
      range.start <= argument.span!.start && argument.span!.end <= range.end)) : event.timing.arguments;
    return { ...event, daughters, timing: { ...event.timing, anchors: selectedAnchors,
      schedule: { ...event.timing.schedule, when: selectedWhen }, arguments: arguments_ } };
  }).filter((event): event is NonNullable<typeof event> => event !== undefined);
  const priorClocks = previous.valence.temporal?.clocks;
  const clocks: HpsgClockDaughter[] | undefined = priorClocks ? [] : undefined;
  if (priorClocks) for (const clock of priorClocks) {
    const values: string[] = [];
    if (times) for (const value of clock.values) for (const selected of times) {
      if (value !== selected) continue;
      values.push(value);
      break;
    }
    if (values.length) clocks!.push({ ...clock, values });
  }
  let synsem: HpsgSynsem = { ...previous, head: { ...previous.head, schedule },
    valence: { ...previous.valence, temporal: { ...previous.valence.temporal, eventAnchors: anchors,
      durations: target.valence.temporal?.durations, clocks } },
    cont: { ...previous.cont, clinicalAdjunct, regimenAdjustment: undefined, eventSelections: selections } };
  const cadence = adjustedClockCadence(previous, synsem);
  if (cadence) synsem = { ...synsem, head: { ...synsem.head, schedule: { ...schedule, ...cadence } } };
  else if (operation === "replace-target") synsem.head.schedule = adjustedEventSchedule(previous, schedule);
  synsem = selectRetainedClockArguments(previous, synsem);
  if (operation === "replace-target") synsem = selectRetainedEventArguments(previous, synsem, context);
  const selected = clauseMother(memberSigns.get(prior)!, memberSigns.get(adjustment)!, synsem,
    "hpsg.cx.regimen.adjustment-retained-antecedent");
  if (!selected) return undefined;
  const result: HpsgUtteranceMember = { ...prior, synsem, phase, authored: false, daughters: undefined, daughterLinks: undefined };
  memberSigns.set(result, selected);
  return result;
}
/** An ordered pair of authored clocks can stay inside one repeating day.
 * Counts, course bounds and relative onsets instead close a distinct phase. */
function clockSequenceWithinPhase(left: HpsgUtteranceMember, right: HpsgUtteranceMember): boolean {
  const a = left.synsem.head.schedule, b = right.synsem.head.schedule;
  if (!a?.timeOfDay?.length || !b?.timeOfDay?.length || right.synsem.cont.regimenAdjustment) return false;
  const hasBoundary = (schedule: HpsgScheduleFeature): boolean =>
    hasScheduleKeys(schedule, COURSE) || schedule.count !== undefined || schedule.countMax !== undefined ||
    schedule.administrationOffsetMinutes !== undefined || schedule.relativeAdministrationInterval !== undefined ||
    schedule.phaseStartReference !== undefined || schedule.treatmentStartOffsetDays !== undefined ||
    Boolean(schedule.when?.length || schedule.dayOfWeek?.length || schedule.dayOfMonth?.length ||
      schedule.calendarEvents?.length || schedule.repeatCycle);
  return !hasBoundary(a) && !hasBoundary(b) &&
    a.timeOfDay.every(before => b.timeOfDay!.every(after => before < after));
}
/** A count, course or authored onset supplies a distinct phase boundary. */
function routineDay(item: HpsgUtteranceMember): boolean {
  const schedule = item.synsem.head.schedule, temporal = item.synsem.valence.temporal;
  return Boolean(schedule && !hasScheduleKeys(schedule, COURSE) && schedule.count === undefined && schedule.countMax === undefined &&
    schedule.administrationOffsetMinutes === undefined && schedule.relativeAdministrationInterval === undefined &&
    schedule.phaseStartReference === undefined && schedule.treatmentStartOffsetDays === undefined &&
    !schedule.dayOfWeek?.length && !schedule.dayOfMonth?.length && !schedule.calendarEvents?.length &&
    !schedule.repeatCycle && !temporal?.dayOnset && !temporal?.independentPhaseOrigin &&
    !temporal?.singleDayOnset && !item.synsem.valence.relativeInterval && !item.synsem.cont.regimenAdjustment);
}
function routineEventDay(item: HpsgUtteranceMember): boolean {
  const schedule = item.synsem.head.schedule, temporal = item.synsem.valence.temporal;
  return Boolean(schedule?.when?.length && !schedule.timeOfDay?.length &&
    schedule.when.every(event => event !== EventTiming.Immediate &&
      temporal?.eventAnchors?.some(anchor => anchor.event === event && !anchor.onset)) && routineDay(item));
}
/** A Clock and a daypart form one ordinary day only if their entire
 * declared domains are ordered. No default execution clock can prove
 * order within a daypart, across midnight, or for a relative Event. */
function orderedClockAndDaypart(left: HpsgUtteranceMember, right: HpsgUtteranceMember): boolean {
  const forward = !!left.synsem.head.schedule?.timeOfDay?.length;
  const point = forward ? left : right, daypart = forward ? right : left;
  const clocks = point.synsem.head.schedule?.timeOfDay, events = daypart.synsem.head.schedule?.when;
  if (!clocks?.length || !events?.length || point.synsem.head.schedule?.when?.length ||
      !routineEventDay(daypart) || !routineDay(point)) return false;
  for (const item of [point, daypart]) {
    const { head, valence, cont } = item.synsem, time = head.schedule!;
    if (!head.dose || item.choice || valence.prn || cont.condition || !cadenceDomainClosed(item) ||
        hasScheduleKeys(time, CADENCE) || time.attachmentClass === "procedure" ||
        time.eventAlternatives?.length || time.clockWindow || time.eventWindow || time.activityTiming?.length ||
        time.offset !== undefined || time.offsetMin !== undefined || time.offsetMax !== undefined) return false;
  }
  for (const clock of clocks) {
    if (!point.synsem.valence.temporal?.clocks?.some(daughter =>
        daughter.selectedScope === "administration" && daughter.values.indexOf(clock) >= 0)) return false;
    const hour = Number(clock.slice(0, 2));
    for (const event of events) {
      const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
      if (!range || range.startHour >= range.endHour ||
          !(forward ? hour < range.startHour : hour >= range.endHour)) return false;
    }
  }
  return true;
}

/** The first two consecutive header daughters license the weekly construction.
 * Scope follows coordinated administrations until another selected header or
 * an independent boundary. No lone ordinal implies a one-week course. */
function closeLabelledWeeks(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  const first = value.members[0]?.synsem.valence.temporal?.weekHeader;
  if (!first || first.ordinal !== 1 || first.openEnded || value.pending || value.members.length < 2 ||
      first.sourceRange.start !== value.members[0].sourceRange.start) return value;
  const edges = new Map<number, HpsgUtteranceLink>();
  for (const link of value.links) if (link.from + 1 === link.to) edges.set(link.to, link);
  const starts = new Map<number, NonNullable<typeof first>>();
  let header = first, end = value.members.length;
  starts.set(0, first);
  for (let i = 0; i < value.members.length; i++) {
    const item = value.members[i], own = item.synsem.valence.temporal?.weekHeader;
    const edge = edges.get(i), schedule = item.synsem.head.schedule;
    if (i && (!edge || edge.condition || edge.kind === "alternative")) { end = i; break; }
    if (i && own && own !== header) {
      if (header.openEnded || own.ordinal !== header.ordinal + 1 || own.sourceRange.start !== item.sourceRange.start)
        return value;
      starts.set(i, own);
      header = own;
    } else if (i && (edge!.kind !== "coordination" || edge!.phaseBoundary)) {
      end = i; break;
    }
    if (!item.synsem.head.dose || item.synsem.head.dose.attachmentClass === "procedure" || item.choice ||
        schedule && (hasScheduleKeys(schedule, COURSE) || schedule.phaseStartReference !== undefined ||
          schedule.treatmentStartOffsetDays !== undefined)) return value;
  }
  if (starts.size < 2) return value;
  const members = value.members.slice();
  let phase = members[0].phase, proof: HpsgSign["evidence"][number];
  for (let i = 0; i < end; i++) {
    const own = starts.get(i);
    if (own) {
      header = own;
      phase = own.ordinal - 1;
      proof = { rule: "hpsg.cx.regimen.ordinal-week-stage-duration",
        tokenIndices: collectTokenIndicesInRange(context.tokens, own.sourceRange.start, own.sourceRange.end),
        scheduleFields: ["duration", "durationUnit"] };
    }
    const item = members[i], synsem = item.synsem, sign = memberSigns.get(item)!;
    if (header.openEnded) members[i] = changedMember(item, synsem, undefined, phase);
    else {
      const schedule = { ...synsem.head.schedule, duration: 1, durationUnit: FhirPeriodUnit.Week };
      members[i] = changedMember(item, { ...synsem, head: { ...synsem.head, schedule } },
        { ...sign, evidence: sign.evidence.concat(proof!) }, phase);
    }
  }
  const shift = phase - value.members[end - 1].phase;
  if (shift) for (let i = end; i < members.length; i++)
    members[i] = changedMember(members[i], members[i].synsem, undefined, members[i].phase + shift);
  const links = value.links.map(link => {
    if (edges.get(link.to) !== link || !starts.has(link.to)) return link;
    const selected: HpsgUtteranceLink = { ...link, kind: "sequence", phaseBoundary: true };
    delete selected.cadenceDonor;
    const daughter = connectiveSigns.get(link);
    if (daughter) connectiveSigns.set(selected, daughter);
    return selected;
  });
  return { ...value, members, links };
}

/** Close the actual sequence's phase valence after all authored adjuncts are
 * present. The THEN daughter remains selected; no event clock is invented. */
function closeRoutineEventTransitions(value: HpsgUtterance): HpsgUtterance {
  if (value.pending || !value.links.some(link => link.kind === "sequence" && link.phaseBoundary &&
      (routineEventDay(value.members[link.from]) && routineEventDay(value.members[link.to]) ||
       orderedClockAndDaypart(value.members[link.from], value.members[link.to])))) return value;
  const phases = new Map(value.members.map(item => [item.phase, item.phase]));
  let changed = false;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const from = phases.get(value.members[link.from].phase)!, to = phases.get(value.members[link.to].phase)!;
    if (from === to) continue;
    const mixed = orderedClockAndDaypart(value.members[link.from], value.members[link.to]);
    if (!value.members.every((item, index) =>
      phases.get(item.phase) !== from && phases.get(item.phase) !== to ||
      (mixed ? index === link.from || index === link.to : routineEventDay(item)))) continue;
    for (const [phase, selected] of phases) if (selected === to) phases.set(phase, from);
    changed = true;
  }
  if (!changed) return value;
  const order = [...new Set(phases.values())].sort((a, b) => a - b);
  const members = value.members.map(item => {
    const phase = order.indexOf(phases.get(item.phase)!);
    return phase === item.phase ? item : changedMember(item, item.synsem, undefined, phase);
  });
  const links = value.links.map(link => {
    if (!link.phaseBoundary || members[link.from].phase !== members[link.to].phase) return link;
    const selected = { ...link }, daughter = connectiveSigns.get(link);
    delete selected.phaseBoundary;
    if (daughter) connectiveSigns.set(selected, daughter);
    return selected;
  });
  return { ...value, members, links };
}
function unboundedPoint(item: HpsgUtteranceMember, selectedCount?: 1): boolean {
  const schedule = item.synsem.head.schedule;
  return Boolean(schedule && !item.synsem.valence.prn && !hasScheduleKeys(schedule, CADENCE) &&
    !hasScheduleKeys(schedule, COURSE) && schedule.count === selectedCount && schedule.countMax === undefined &&
    !schedule.dayOfWeek?.length && !schedule.dayOfMonth?.length && !schedule.calendarEvents?.length &&
    !schedule.repeatCycle);
}
/** A closed sequence may consume each proved predecessor position once.
 * Generic meals expand through caller configuration and supply no fixed count. */
function orderedPointCount(item: HpsgUtteranceMember, successor: HpsgUtteranceMember): number | undefined {
  // A selected treatment-relative start bounds the predecessor's recurring
  // clocks. It does not consume each position once before that date.
  const start = successor.synsem.head.schedule;
  if (start?.phaseStartReference === "treatment-day-start" && start.treatmentStartOffsetDays &&
      successor.synsem.valence.temporal?.independentPhaseOrigin) return undefined;
  const schedule = item.synsem.head.schedule;
  if (!schedule?.timeOfDay?.length || !unboundedPoint(item)) return undefined;
  if (schedule.when?.some(event => event === EventTiming.Meal ||
      event === EventTiming["Before Meal"] || event === EventTiming["After Meal"])) return undefined;
  const positions = selectedCoordinatedTimePositions(item);
  if (positions) return positions.length;
  // A lone Clock retains the existing single-point contract. An additional
  // Event must instead carry the positive independent-position proof above.
  return schedule.timeOfDay.length === 1 && !schedule.when?.length ? 1 : undefined;
}
function selectOrderedPoints(item: HpsgUtteranceMember, count: number,
  connective: NonNullable<HpsgUtterance["pending"]>, context: HpsgClauseContext): HpsgUtteranceMember {
  const original = memberSigns.get(item)!;
  const tokenIndices = context.tokens.filter(token => connective.sourceRange.start <= token.sourceStart &&
    token.sourceEnd <= connective.sourceRange.end).map(token => token.index);
  const selected = { ...original, evidence: [...original.evidence, {
    rule: "hpsg.cx.utterance.ordered-administration-point", tokenIndices, scheduleFields: ["count" as const]
  }] };
  return changedMember(item, { ...item.synsem, head: { ...item.synsem.head,
    schedule: { ...item.synsem.head.schedule, count } } }, selected);
}
/** A single measured Clock can precede NEXT. A start alone locates that
 * point. A course limit, occupied interval or condition has its own
 * completion rule. Callers distinguish dated and undated origins. */
function initialAdministrationClock(item: HpsgUtteranceMember): boolean {
  const { head, valence, cont } = item.synsem, schedule = head.schedule;
  const clocks = valence.temporal?.clocks, amounts = valence.temporal?.doseRanges;
  if (item.phase !== 0 || item.choice || item.allowance || item.authored === false ||
      !head.dose || head.method?.headClass !== "administration" || !schedule || !amounts || amounts.length !== 1 ||
      valence.prn || cont.condition || cont.guard || cont.regimenAdjustment ||
      COURSE.some(key => key !== "boundsStart" && schedule[key] !== undefined) || schedule.countMax !== undefined ||
      schedule.dayOfWeek?.length || schedule.dayOfMonth?.length || schedule.calendarEvents?.length ||
      schedule.cycleDayConstraint || schedule.repeatCycle || schedule.administrationDuration !== undefined ||
      schedule.phaseStartReference || schedule.treatmentStartOffsetDays !== undefined ||
      schedule.relativeAdministrationInterval || schedule.administrationOffsetMinutes !== undefined ||
      schedule.when?.length || schedule.activityTiming?.length || schedule.eventAlternatives?.length ||
      schedule.clockWindow || schedule.eventWindow || valence.relativeInterval || selectedTreatmentPause(item))
    return false;
  return schedule.timeOfDay?.length === 1 && clocks?.length === 1 &&
    clocks[0].selectedScope === "administration" && clocks[0].values.length === 1 &&
    clocks[0].values[0] === schedule.timeOfDay[0] && item.sourceRange.start <= amounts[0].start &&
    amounts[0].end <= clocks[0].sourceRange.start && clocks[0].sourceRange.end <= item.sourceRange.end;
}
function explicitNextDaySequence(link: HpsgUtteranceLink, successor: HpsgUtteranceMember): boolean {
  const marker = connectiveSigns.get(link)?.synsem.cont.instructionRelationMarkers;
  const temporal = successor.synsem.valence.temporal;
  return !link.condition && !successor.choice && !!successor.synsem.head.dose &&
    marker?.length === 1 && marker[0].kind === AdviceRelation.Then && !marker[0].implicit &&
    !!temporal?.dayOnset && !!temporal.singleDayOnset && !temporal.independentPhaseOrigin;
}
/** One explicitly daily Clock followed by THEN and a single NEXT occurrence
 * supplies one predecessor admission. Weekly and multi-day cadences do not. */
function dailyPointBeforeNext(members: readonly HpsgUtteranceMember[], link: HpsgUtteranceLink,
  prior: HpsgUtteranceMember, next: HpsgUtteranceMember): boolean {
  const schedule = prior.synsem.head.schedule;
  return members.length === 2 && schedule?.frequency === 1 && schedule.period === 1 &&
    schedule.periodUnit === FhirPeriodUnit.Day && schedule.frequencyMax === undefined &&
    schedule.periodMax === undefined && schedule.count === undefined &&
    explicitNextDaySequence(link, next) && initialAdministrationClock(prior);
}
/** Multiple separately measured positions joined by AND form one initial
 * civil-day schedule. Retain the lexical day-start cutoff: a Clock earlier
 * than the order is not postponed into the successor's day. */
function initialDayClockGroup(value: HpsgUtterance, link: HpsgUtteranceLink): boolean {
  if (link.from < 1 || link.to !== link.from + 1 ||
      !explicitNextDaySequence(link, value.members[link.to])) return false;
  let previous: string | undefined;
  for (let i = 0; i <= link.from; i++) {
    const item = value.members[i], schedule = item.synsem.head.schedule;
    if (!initialAdministrationClock(item) || !schedule || schedule.boundsStart !== undefined ||
        hasScheduleKeys(schedule, CADENCE)) return false;
    // Early binary sequence composition may already have closed its left
    // Clock. An authored count must keep its independent completion rule.
    if (schedule.count !== undefined && (i !== link.from || schedule.count !== 1 ||
        !memberSigns.get(item)?.evidence.some(e => e.rule === "hpsg.cx.utterance.ordered-administration-point")))
      return false;
    const clock = schedule.timeOfDay![0];
    if (previous !== undefined) {
      if (previous >= clock) return false;
      const edge = value.links[i - 1];
      const marker = edge && connectiveSigns.get(edge)?.synsem.cont.coordinationMarker;
      if (!edge || edge.from !== i - 1 || edge.to !== i || edge.kind !== "coordination" || edge.condition || edge.phaseBoundary ||
          marker?.coordination !== "conjunction" || marker.implicit) return false;
    }
    previous = clock;
  }
  return true;
}
/** Close the selected initial Time positions after the successor has all
 * of its Time daughters, independent of the order of binary composition. */
function closeOrderedAdministrationPoints(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const predecessor = (members ?? value.members)[link.from], successor = (members ?? value.members)[link.to];
    if (predecessor.phase === successor.phase || !hasAnchors(successor.synsem.head.schedule)) continue;
    const count = orderedPointCount(predecessor, successor) ??
      (predecessor.synsem.head.schedule?.boundsStart === undefined &&
       successor.synsem.head.schedule?.phaseStartReference === "previous-phase-next-day" &&
       dailyPointBeforeNext(value.members, link, predecessor, successor) ? 1 : undefined);
    if (count === undefined) continue;
    members ??= value.members.slice();
    members[link.from] = selectOrderedPoints(predecessor, count, link, context);
  }
  return members ? { ...value, members } : value;
}
/** An actual sequence supplies NEXT with its preceding phase. An independently
 * authored treatment origin already fills that slot and remains authoritative. */
function selectedNextCalendarOrigin(
  item: HpsgUtteranceMember, predecessor: HpsgUtteranceMember,
  members: readonly HpsgUtteranceMember[], link: HpsgUtteranceLink
): { date: string; evidence: HpsgSign["evidence"] } | undefined {
  let prior: HpsgUtteranceMember | undefined;
  for (const member of members) {
    if (member.phase !== predecessor.phase || !compatibleSequenceBranch(item, member)) continue;
    // Parallel administrations still need their actual completion calculation.
    if (prior) return undefined;
    prior = member;
  }
  const schedule = prior?.synsem.head.schedule;
  if (!prior || !schedule || schedule.duration !== undefined || schedule.durationMax !== undefined ||
      schedule.administrationDuration !== undefined || schedule.countMax !== undefined ||
      schedule.repeatCycle || schedule.dayOfWeek?.length || schedule.dayOfMonth?.length ||
      prior.synsem.cont.clinicalAdjunct?.excludedWeekdays?.length ||
      prior.synsem.cont.clinicalAdjunct?.excludedDates?.length || schedule.cycleDayConstraint) return undefined;
  let date: string | undefined, field: "boundsEnd" | "calendarEvents" | "boundsStart" | undefined;
  if (schedule.boundsEnd && schedule.count === undefined) {
    date = schedule.boundsEnd; field = "boundsEnd";
  } else if (schedule.calendarEvents?.length === 1 && !hasScheduleKeys(schedule, CADENCE) &&
      (schedule.count === undefined || schedule.count === 1)) {
    date = schedule.calendarEvents[0].isoDate; field = "calendarEvents";
  } else if (schedule.boundsStart && !schedule.openEndedStart &&
      (schedule.count === undefined || schedule.count === 1) &&
      (!hasScheduleKeys(schedule, CADENCE) || dailyPointBeforeNext(members, link, prior, item))) {
    date = schedule.boundsStart; field = "boundsStart";
  }
  if (!date) return undefined;
  const next = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(next.getTime())) return undefined;
  const pause = selectedTreatmentPause(prior);
  next.setUTCDate(next.getUTCDate() + 1 + (pause?.durationDays ?? 0));
  const source = memberSigns.get(prior)!;
  const evidence = source.evidence.filter(proof => proof.scheduleFields?.some(key => key === field));
  if (pause) evidence.push({
    rule: "hpsg.cx.utterance.next-day-pause-origin",
    tokenIndices: source.tokens.filter(token => pause.range.start <= token.sourceStart &&
      token.sourceEnd <= pause.range.end).map(token => token.index),
    scheduleFields: ["boundsStart"]
  });
  return { date: next.toISOString().slice(0, 10), evidence };
}
function selectNextDayOrigin(
  item: HpsgUtteranceMember, predecessor: HpsgUtteranceMember, members: readonly HpsgUtteranceMember[],
  connective: HpsgUtteranceLink, context: HpsgClauseContext
): HpsgUtteranceMember {
  const temporal = item.synsem.valence.temporal, schedule = item.synsem.head.schedule;
  if (!temporal?.dayOnset || temporal.independentPhaseOrigin ||
      schedule?.phaseStartReference !== "treatment-day-start") return item;
  // An unbounded as-needed dose supplies no determined preceding day.
  if (predecessor.synsem.valence.prn?.enabled && predecessor.synsem.head.schedule?.count === undefined &&
      !predecessor.synsem.head.schedule?.duration) return item;
  // The complete selected NEXT daughter closes its occurrence valence before
  // its open relative origin is bound to this actual preceding phase.
  const original = selectClauseDurationValence(memberSigns.get(item)!);
  const selected: HpsgScheduleFeature = { ...original.synsem.head.schedule };
  const calendar = selectedNextCalendarOrigin(item, predecessor, members, connective);
  const priorPause = calendar ? undefined : selectedTreatmentPause(predecessor);
  const pause = priorPause && priorPause.range.end <= connective.sourceRange.start ? priorPause : undefined;
  delete selected.treatmentStartOffsetDays;
  if (calendar) {
    selected.boundsStart = calendar.date;
    selected.sourceRanges = [...(selected.sourceRanges ?? []), ...evidenceRanges(calendar.evidence, context)];
    delete selected.phaseStartReference;
  } else {
    selected.phaseStartReference = "previous-phase-next-day";
    if (pause) {
      selected.treatmentStartOffsetDays = pause.durationDays;
      selected.sourceRanges = [...(selected.sourceRanges ?? []), pause.range];
    }
  }
  const pauseEvidence: HpsgSign["evidence"] = pause ? [{
    rule: "hpsg.cx.utterance.next-day-pause-origin",
    tokenIndices: context.tokens.filter(token => pause.range.start <= token.sourceStart &&
      token.sourceEnd <= pause.range.end).map(token => token.index),
    scheduleFields: ["treatmentStartOffsetDays"]
  }] : [];
  const tokenIndices = context.tokens.filter(token => connective.sourceRange.start <= token.sourceStart &&
    token.sourceEnd <= connective.sourceRange.end).map(token => token.index);
  return changedMember(item, { ...original.synsem, head: { ...original.synsem.head, schedule: selected } },
    { ...original, evidence: [...original.evidence, ...(calendar?.evidence ?? []), ...pauseEvidence, {
      rule: "hpsg.cx.utterance.next-day-phase-origin", tokenIndices,
      scheduleFields: [calendar ? "boundsStart" : "phaseStartReference"]
    }] });
}
/** A sequence remains inside any branch selected by both actual daughters.
 * An unscoped predecessor still reaches all alternatives in its successor. */
function compatibleSequenceBranch(target: HpsgUtteranceMember, predecessor: HpsgUtteranceMember): boolean {
  for (let prior = predecessor.choice; prior; prior = prior.nested)
    for (let choice = target.choice; choice; choice = choice.nested)
      if (choice.groupId === prior.groupId && choice.branchId !== prior.branchId) return false;
  return true;
}
/** NEXT supplies a dependency on the actual preceding occurrence even when
 * the two measured administrations are connected by AND. A recurring, ranged,
 * calendar-constrained or multiple-position predecessor does not supply this
 * single-point license. The lexical conjunction remains the source daughter. */
function closeSinglePointNextDay(value: HpsgUtterance): HpsgUtterance {
  if (value.pending || value.members.length !== 2 || value.links.length !== 1) return value;
  const link = value.links[0], prior = value.members[0], next = value.members[1];
  if (link.kind !== "coordination" || link.condition || link.from !== 0 || link.to !== 1 ||
      prior.phase !== next.phase || prior.choice || next.choice) return value;
  const source = connectiveSigns.get(link), marker = source?.synsem.cont.coordinationMarker;
  const before = prior.synsem.head.schedule, after = next.synsem.head.schedule;
  const temporal = next.synsem.valence.temporal, onset = temporal?.dayOnset;
  if (marker?.coordination !== "conjunction" || marker.implicit ||
      !prior.synsem.head.dose || !next.synsem.head.dose || !onset ||
      temporal?.independentPhaseOrigin || after?.phaseStartReference !== "treatment-day-start" ||
      before?.timeOfDay?.length !== 1 || before.when?.length ||
      before.count !== undefined && before.count !== 1 ||
      !unboundedPoint(prior, before.count)) return value;
  const clock = prior.synsem.valence.temporal?.clocks;
  if (clock?.length !== 1 || clock[0].values.length !== 1 ||
      clock[0].values[0] !== before.timeOfDay[0] || clock[0].selectedScope !== "administration" ||
      !clock[0].owner || prior.synsem.head.dose.actionBinding?.frame !== clock[0].owner ||
      (prior.synsem.valence.instructionActions?.indexOf(clock[0].owner) ?? -1) < 0) return value;
  let selectedOnset = false;
  for (const anchor of temporal.eventAnchors ?? []) {
    if (anchor.onset && anchor.event === onset.event && anchor.selectedScope === "administration" &&
        anchor.sourceRange.start === onset.sourceRange.start && anchor.sourceRange.end === onset.sourceRange.end &&
        anchor.owner && next.synsem.head.dose.actionBinding?.frame === anchor.owner &&
        (next.synsem.valence.instructionActions?.indexOf(anchor.owner) ?? -1) >= 0) {
      selectedOnset = true;
      break;
    }
  }
  // Eventless NEXT is discharged by its own selected Clock. An alongside
  // Event needs the separate conjunction proof used for position counting.
  if (!selectedOnset && !onset.event && temporal.singleDayOnset && !next.synsem.valence.prn &&
      !hasScheduleKeys(after, CADENCE) && !hasScheduleKeys(after, COURSE) &&
      after.timeOfDay?.length && temporal.clocks?.length === 1 && temporal.doseRanges?.length === 1) {
    const daughter = temporal.clocks[0], owner = daughter.owner;
    selectedOnset = !!owner && next.synsem.head.dose.actionBinding?.frame === owner &&
      (next.synsem.valence.instructionActions?.indexOf(owner) ?? -1) >= 0 &&
      daughter.selectedScope === "administration" &&
      temporal.doseRanges[0].end <= onset.sourceRange.start &&
      onset.sourceRange.end <= daughter.sourceRange.start && daughter.sourceRange.end <= next.sourceRange.end &&
      daughter.values.length === after.timeOfDay.length &&
      after.timeOfDay.every((time, index) => daughter.values[index] === time &&
        daughter.arguments?.some(arg => arg.role === AdviceArgumentRole.Time && arg.normalized === time)) &&
      (!after.when?.length || !!selectedCoordinatedTimePositions(next));
  }
  if (!selectedOnset && !hasScheduleKeys(after, CADENCE) && !hasScheduleKeys(after, COURSE))
    selectedOnset = selectedNextDayEventCount(next.synsem) !== undefined;
  if (!selectedOnset) return value;
  const selected: HpsgUtteranceLink = { ...link, kind: "sequence", phaseBoundary: true };
  connectiveSigns.set(selected, source!);
  return { ...value, kind: "sequence", links: [selected],
    members: [prior, changedMember(next, next.synsem, undefined, next.phase + 1)] };
}

/** A postposed NEXT-day index can govern the following elliptical
 * Amount under the same selected Method. Share only the day: each measured
 * daughter keeps its Clock and closes its own single-day count. */
function shareNextDayOrigin(value: HpsgUtterance, first: number, context: HpsgClauseContext):
    HpsgUtteranceMember | undefined {
  const donor = value.members[first], target = value.members[first + 1];
  if (!target || donor.phase !== target.phase || donor.choice || target.choice) return undefined;
  const a = donor.synsem, b = target.synsem, temporal = a.valence.temporal;
  const onset = temporal?.dayOnset, next = b.valence.temporal;
  if (!onset || onset.event || !temporal.singleDayOnset || temporal.independentPhaseOrigin ||
      a.head.schedule?.phaseStartReference !== "treatment-day-start" ||
      a.head.schedule.treatmentStartOffsetDays !== 1 || !a.head.dose || !a.head.method ||
      b.head.method !== a.head.method || !b.head.dose || b.head.dose.actionBinding ||
      next?.dayOnset || next?.independentPhaseOrigin || next?.independentCadence ||
      b.valence.relativeInterval || b.cont.guard || b.cont.condition || b.cont.regimenAdjustment ||
      !unboundedPoint(target) || b.head.schedule?.phaseStartReference ||
      b.head.schedule?.treatmentStartOffsetDays !== undefined ||
      b.head.schedule?.administrationDuration !== undefined || b.head.schedule?.cycleDayConstraint)
    return undefined;
  const prior = temporal.clocks, clocks = next?.clocks, amounts = next?.doseRanges;
  if (prior?.length !== 1 || prior[0].selectedScope !== "administration" ||
      prior[0].sourceRange.end > onset.sourceRange.start || onset.sourceRange.end !== donor.sourceRange.end ||
      amounts?.length !== 1 || amounts[0].start !== target.sourceRange.start ||
      clocks?.length !== 1 || clocks[0].selectedScope !== "administration" ||
      amounts[0].end > clocks[0].sourceRange.start || clocks[0].sourceRange.end !== target.sourceRange.end ||
      !b.head.schedule?.timeOfDay?.length || b.head.schedule.when?.length) return undefined;
  const edge = value.links.find(link => link.from === first && link.to === first + 1);
  const marker = edge && connectiveSigns.get(edge)?.synsem.cont.coordinationMarker;
  if (!edge || edge.kind !== "coordination" || edge.condition || edge.phaseBoundary ||
      marker?.coordination !== "conjunction" || marker.implicit) return undefined;
  const selected = shareSchedule(target, donor, NEXT_ORIGIN, context);
  if (selected === target) return undefined;
  return changedMember(selected, { ...selected.synsem, valence: { ...selected.synsem.valence,
    temporal: { ...next, dayOnset: onset, singleDayOnset: true } } });
}
/** Relative day valence binds after all authored adjuncts of the actual
 * complete utterance are present, including later NEXT daughters. */
function closeRelativeDayTransitions(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  value = closeSinglePointNextDay(value);
  if (value.pending || !value.links.some(link => link.kind === "sequence" && link.phaseBoundary)) return value;
  const members = value.members.slice();
  let changed = false;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const phase = members[link.to].phase;
    const civilGroup = initialDayClockGroup(value, link);
    const shared = shareNextDayOrigin(value, link.to, context);
    if (shared) { members[link.to + 1] = shared; changed = true; }
    for (let index = 0; index < members.length; index++) {
      if (civilGroup && index === link.to) continue;
      if (members[index].phase !== phase || !compatibleSequenceBranch(members[index], members[link.from])) continue;
      const selected = selectNextDayOrigin(members[index], members[link.from], members, link, context);
      if (selected !== members[index]) { members[index] = selected; changed = true; }
    }
  }
  return changed ? Object.assign({}, value, { members }) : value;
}
/** A scoped constituent selects its actual authored clause daughters.
 * Ordinary timing coordination can remain a single administration elsewhere. */
function scopedDoseDaughters(value: HpsgUtterance): HpsgUtterance {
  const members: HpsgUtteranceMember[] = [], links: HpsgUtteranceLink[] = [];
  const starts: number[] = [], ends: number[] = [];
  let changed = false;
  for (const item of value.members) {
    starts.push(members.length);
    const daughters = item.daughters, first = daughters?.[0] && doseSource(memberSigns.get(daughters[0])!);
    const distinct = daughters?.some(daughter => {
      const amount = doseSource(memberSigns.get(daughter)!);
      return first && amount && (first.start !== amount.start || first.end !== amount.end);
    });
    if (distinct && daughters && item.daughterLinks) {
      const offset = members.length;
      for (const daughter of daughters)
        members.push(changedMember(daughter, daughter.synsem, undefined, item.phase, item.choice ?? daughter.choice));
      for (const link of item.daughterLinks) links.push(movedLink(link, link.from + offset, link.to + offset,
        link.cadenceDonor === undefined ? undefined : link.cadenceDonor + offset));
      changed = true;
    } else members.push(item);
    ends.push(members.length - 1);
  }
  if (!changed) return value;
  for (const link of value.links) links.push(movedLink(link, ends[link.from], starts[link.to],
    link.cadenceDonor === undefined ? undefined : ends[link.cadenceDonor]));
  links.sort((a, b) => a.from - b.from || a.to - b.to);
  return { ...value, members, links, adjuncts: value.adjuncts?.map(scope =>
    movedScope(scope, starts[scope.from], ends[scope.to])) };
}
/** An external warning selected over both phases is an adjunct of the
 * regimen. It does not intervene between the terminal Stop and its successor. */
function sharedTransitionWarning(
  action: AdviceFrame, value: HpsgUtterance, transition: HpsgUtteranceLink
): boolean {
  if (action.force !== AdviceForce.Warning || action.polarity !== AdvicePolarity.Negate ||
      !value.adjuncts || (value.members[transition.to].synsem.valence.instructionActions?.indexOf(action) ?? -1) < 0)
    return false;
  for (const scope of value.adjuncts) {
    if (scope.from <= transition.from && scope.to >= transition.to &&
        scope.sourceRange.start >= transition.sourceRange.end &&
        scope.sourceRange.start <= action.span.start && action.span.end <= scope.sourceRange.end &&
        (scope.synsem.valence.instructionActions?.indexOf(action) ?? -1) >= 0) return true;
  }
  return false;
}
/** The finite Pause belongs to the current terminal Stop reached by this
 * administration's actual Then relation; its source is not a recurrence. */
function selectedTreatmentPause(
  member: HpsgUtteranceMember, value?: HpsgUtterance, transition?: HpsgUtteranceLink
): HpsgClinicalAdjunctFeature["treatmentPause"] {
  const synsem = member.synsem, pause = synsem.cont.clinicalAdjunct?.treatmentPause;
  if (!pause) return undefined;
  const source = memberSigns.get(member)!;
  let stopped: AdviceFrame | undefined;
  for (const action of synsem.valence.instructionActions ?? []) {
    if (action.span.end > pause.range.end) {
      if (value && transition && sharedTransitionWarning(action, value, transition)) continue;
      return undefined;
    }
    if (action.span.start === pause.range.start && action.span.end === pause.range.end &&
        action.polarity !== AdvicePolarity.Negate) stopped = action;
  }
  if (!stopped) return undefined;
  const stop = selectedActionOrigin(stopped);
  for (const relation of synsem.cont.instructionRelations ?? []) {
    // A delimiter alone supplies no pause. An implicit edge is sufficient
    // when both its current endpoints are the selected Dose and terminal Stop.
    if (relation.kind === AdviceRelation.Then && relation.to.action &&
        (!relation.implicit || relation.to.action === stopped && (relation.from.administration
          ? !synsem.head.dose?.actionBinding
          : relation.from.action !== undefined && relation.from.action ===
            (synsem.head.dose?.actionBinding?.administration ?? synsem.head.dose?.actionBinding?.frame))) &&
        ownsAdministrationAmount(source, relation.from) &&
        selectedActionOrigin(relation.to.action) === stop &&
        (relation.from.action?.span.end ?? relation.from.sourceRange.end) <= relation.sourceRange.start &&
        relation.sourceRange.end <= stopped.span.start) return pause;
  }
  return undefined;
}
/** One exact initial Course completes at its stated treatment-start offset.
 * Counts, parallel members and independently anchored courses keep their own
 * completion dependency rather than becoming a guessed absolute day. */
function selectedInitialCourseCompletion(
  value: HpsgUtterance, predecessor: HpsgUtteranceMember,
  pause: NonNullable<HpsgClinicalAdjunctFeature["treatmentPause"]>, context: HpsgClauseContext
): { days: number; sourceRange: TextRange; dated?: { resume: string; start: TextRange } } | undefined {
  const schedule = predecessor.synsem.head.schedule, temporal = predecessor.synsem.valence.temporal;
  if (value.members[0] !== predecessor || predecessor.choice || predecessor.allowance ||
      value.members.some(member => member !== predecessor && member.phase === predecessor.phase) ||
      !schedule || schedule.duration === undefined || schedule.durationMax !== undefined ||
      schedule.durationComparator !== undefined || schedule.count !== undefined || schedule.countMax !== undefined ||
      schedule.repeatCycle || schedule.repeatCount !== undefined || schedule.calendarEvents?.length ||
      schedule.boundsEnd !== undefined ||
      schedule.phaseStartReference !== undefined || schedule.treatmentStartOffsetDays !== undefined ||
      schedule.administrationOffsetMinutes !== undefined || schedule.administrationDuration !== undefined ||
      predecessor.synsem.valence.relativeInterval || temporal?.dayOnset || temporal?.independentPhaseOrigin ||
      temporal?.singleDayOnset || temporal?.durations?.length !== 1) return undefined;
  const duration = temporal.durations[0];
  if (duration.kind !== "duration" || duration.selectedScope || duration.pairedRange ||
      duration.sourceRange.end > pause.range.start) return undefined;
  const days = schedule.durationUnit === FhirPeriodUnit.Day ? schedule.duration :
    schedule.durationUnit === FhirPeriodUnit.Week ? schedule.duration * 7 : undefined;
  if (days === undefined || !Number.isInteger(days) || days <= 0) return undefined;
  if (schedule.boundsStart === undefined) return { days, sourceRange: duration.sourceRange };
  // A source-owned date plus an integral civil Course fixes the end even
  // when the prescription was entered earlier. A delayed or counted course
  // still needs actual prior completion and is excluded above.
  const proof = memberSigns.get(predecessor)!.evidence.filter(item =>
    item.scheduleFields?.some(field => field === "boundsStart"));
  const [start] = evidenceRanges(proof, context);
  if (proof.length !== 1 || !start || start.end > pause.range.start ||
      !schedule.sourceRanges?.some(range => range.start === start.start && range.end === start.end)) return undefined;
  const date = new Date(schedule.boundsStart + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days + pause.durationDays);
  if (!Number.isFinite(date.getTime())) return undefined;
  return { days, sourceRange: duration.sourceRange, dated: { resume: date.toISOString().slice(0, 10), start } };
}
/** The actual preceding Pause supplies the absent origin only after all
 * successor adjuncts have closed. An exact initial Course can retain the
 * equivalent treatment-start origin; other completion remains dependent. */
function closeTreatmentPauseTransitions(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending) return value;
  let members: HpsgUtteranceMember[] | undefined;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const predecessor = (members ?? value.members)[link.from], pause = selectedTreatmentPause(predecessor, value, link);
    if (!pause || pause.range.end > link.sourceRange.start) continue;
    const successor = (members ?? value.members)[link.to], phase = successor.phase;
    const completion = selectedInitialCourseCompletion(value, predecessor, pause, context);
    const dayOnset = successor.synsem.valence.temporal?.dayOnset, nextSchedule = successor.synsem.head.schedule;
    const nextOrigin = dayOnset && !successor.synsem.valence.temporal?.independentPhaseOrigin &&
      nextSchedule?.phaseStartReference === "previous-phase-next-day" &&
      nextSchedule.treatmentStartOffsetDays === pause.durationDays ? dayOnset.sourceRange : undefined;
    for (let index = 0; index < value.members.length; index++) {
      const item = (members ?? value.members)[index], schedule = item.synsem.head.schedule;
      if (item.phase !== phase || !compatibleSequenceBranch(item, predecessor) ||
          item.synsem.valence.temporal?.independentPhaseOrigin || schedule?.calendarEvents?.length ||
          schedule?.boundsStart !== undefined || schedule?.phaseStartReference !== undefined ||
          schedule?.treatmentStartOffsetDays !== undefined) continue;
      const original = memberSigns.get(item)!;
      const onset = nextOrigin && compatibleSequenceBranch(item, successor) ? nextOrigin : undefined;
      const absolute = !onset && completion;
      const dated = absolute && absolute.dated;
      const tokenIndices = context.tokens.filter(token => pause.range.start <= token.sourceStart &&
        token.sourceEnd <= link.sourceRange.end || onset && onset.start <= token.sourceStart &&
        token.sourceEnd <= onset.end || absolute && absolute.sourceRange.start <= token.sourceStart &&
        token.sourceEnd <= absolute.sourceRange.end || dated && dated.start.start <= token.sourceStart &&
        token.sourceEnd <= dated.start.end).map(token => token.index);
      (members ??= value.members.slice())[index] = changedMember(item, {
        ...item.synsem, head: { ...item.synsem.head, schedule: { ...schedule,
          ...(dated ? { boundsStart: dated.resume } : {
            phaseStartReference: onset ? "previous-phase-next-day" : absolute ? undefined : "previous-phase-end",
            treatmentStartOffsetDays: pause.durationDays + (absolute ? absolute.days : 0)
          }),
          sourceRanges: [...(schedule?.sourceRanges ?? []), ...(dated ? [dated.start] : []),
            ...(absolute ? [absolute.sourceRange] : []),
            pause.range, ...(onset ? [onset] : [])]
        } }
      }, { ...original, evidence: [...original.evidence, {
        rule: "hpsg.cx.utterance.pause-phase-origin", tokenIndices,
        scheduleFields: dated ? ["boundsStart"] : ["phaseStartReference", "treatmentStartOffsetDays"]
      }] });
    }
  }
  return members ? { ...value, members } : value;
}
function collectTokenIndicesInRange(tokens: HpsgClauseContext["tokens"], start: number, end: number): number[] {
  const indices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (start <= token.sourceStart && token.sourceEnd <= end) indices.push(token.index);
  }
  return indices;
}

function makeBranchMember(
  item: HpsgUtteranceMember, flatten: boolean, groupId: string, branchId: string
): HpsgUtteranceMember {
  const choice = flatten && item.choice
    ? Object.assign({}, item.choice, { groupId })
    : item.choice
      ? { groupId, branchId, nested: item.choice }
      : { groupId, branchId };
  return changedMember(item, item.synsem, undefined, item.phase, choice);
}

function applyJoinLateralSite(
  predecessor: HpsgUtteranceMember, successor: HpsgUtteranceMember,
  connective: NonNullable<HpsgUtterance["pending"]>, connector: HpsgSign | undefined, context: HpsgClauseContext
): { successor: HpsgUtteranceMember; recipientDomain: HpsgRecipientDomain | undefined } | undefined {
  const lateral = successor.synsem.valence.site!;
  const source = predecessor.synsem.valence.site;
  if (connective.kind !== "coordination" || connector?.synsem.cont.coordinationMarker?.coordination !== "conjunction" ||
      !source || source.lateralComplement || source.attachmentClass === "procedure" ||
      !lateralSiteFragment(memberSigns.get(successor)!) || !lateral.range ||
      predecessor.sourceRange.end > connective.sourceRange.start ||
      lateral.range.start < connective.sourceRange.end) return undefined;
  const definition = lateralBodySiteDefinition(source, lateral.lateralComplement!, context.options?.siteCodeMap);
  if (!definition) return undefined;
  const recipientDomain = coordinatedRecipientDomain(predecessor, successor, connector!);
  const nextSite: NonNullable<HpsgSynsem["valence"]["site"]> = Object.assign({}, lateral, {
    text: definition.text,
    i18n: definition.i18n,
    coding: definition.coding,
    routeHint: definition.routeHint,
    treatmentLocus: definition.treatmentLocus ? true as const : undefined,
    administrationTargetCount: definition.administrationTargetCount ?? getBodySiteAdministrationTargetCount(definition),
    lookupRequest: lateral.lookupRequest
      ? Object.assign({}, lateral.lookupRequest, { canonical: normalizeBodySiteKey(definition.text ?? lateral.text ?? "") })
      : undefined
  });
  delete nextSite.lateralComplement;
  delete nextSite.lateralComplementRequired;
  const nextSynsem = Object.assign({}, successor.synsem, {
    valence: Object.assign({}, successor.synsem.valence, { site: nextSite })
  });
  return { successor: changedMember(successor, nextSynsem), recipientDomain };
}

/** This phase's exact Amount fills an omitted occurrence of the actual
 * preceding administration head. Both source daughters remain in the mother. */
function bindAdjustmentEventHead(
  target: HpsgSynsem, donor: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgSynsem {
  const source = donor.synsem, amount = target.head.dose, method = target.head.method;
  const binding = source.head.dose?.actionBinding, ranges = target.valence.temporal?.doseRanges;
  if (!amount || amount.actionBinding || !amount.unit || amount.clinicalQuantity || amount.divisionCount !== undefined ||
      !binding || binding.preparation || !method || method !== source.head.method ||
      method.headClass !== "administration" || target.valence.instructionActions?.length ||
      source.valence.prn || source.cont.condition || source.cont.clinicalAdjunct ||
      target.valence.site && target.valence.site !== source.valence.site || ranges?.length !== 1) return target;
  const owners = selectedActionOccurrences(source.valence.instructionActions ?? []);
  const head = owners.current(binding.administration ?? binding.frame);
  if (!head || head.polarity === AdvicePolarity.Negate || !selectedActionOwnsMethod(head, method)) return target;
  const range = ranges[0];
  const previousEvents = source.cont.eventSelections?.filter(event => event.representation === "schedule" &&
    event.owner && owners.current(event.owner) === head) ?? [];
  let events = target.cont.eventSelections?.filter(event => event.timing && event.representation === "schedule");
  if (!events?.length) {
    const when = target.head.schedule?.when;
    events = when?.length ? previousEvents.map(event => adjustmentEventProjection(donor, event, when, context))
      .filter((event): event is NonNullable<typeof event> => event !== undefined) : [];
  }
  if (!events.length) return target;
  const argument: AdviceArgument = { role: AdviceArgumentRole.Amount,
    text: context.state.input.slice(range.start, range.end), span: range, normalized: amount.unit,
    quantity: { value: amount.value, range: amount.range, unit: amount.unit,
      ...(amount.comparator ? { comparator: amount.comparator } : {}) } };
  const args = head.args.filter(value => value !== binding.argument &&
    !previousEvents.some(event => eventNominalArgument(value, event, context)));
  for (const event of events) for (const value of event.timing!.arguments)
    if (args.indexOf(value) < 0 && head.args.some(prior => prior.role === AdviceArgumentRole.Time &&
        value.span && prior.span?.start === value.span.start && prior.span.end === value.span.end)) args.push(value);
  args.push(argument);
  const span = { start: head.span.start, end: Math.max(range.end,
    ...events.map(event => event.source.end)) };
  const frame = preserveSelectedActionOrigin(head, { ...head, args, span,
    sourceText: context.state.input.slice(span.start, span.end) });
  const dose = { ...amount, actionBinding: { frame, argument } };
  let selected: HpsgSynsem = { ...target, head: { ...target.head, dose },
    valence: { ...target.valence, instructionActions: [frame], instructionAmounts: [{ dose, method }],
      instructionDirectives: source.valence.instructionDirectives?.filter(value =>
        owners.current(value.frame) === head).map(value => ({ ...value, frame })) },
    cont: { ...target.cont, eventSelections: events } };
  selected = selectEventDaughters(selected, [frame], dose, method, selected.cont.condition, source);
  return publishSelectedAdministrationAction(selected, method, frame, [frame]);
}

/** A selected target inherits Time only from its actual preceding Event
 * branch. Any authored replacement bound, including zero, owns all offsets. */
function adjustmentEventTargets(
  value: HpsgUtterance, predecessor: HpsgUtteranceMember,
  target: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgUtteranceMember[] | undefined {
  const after = target.synsem.head.schedule, amount = target.synsem.head.dose;
  if (!amount || typeof amount.value !== "number" || target.choice ||
      after?.when?.length !== 1 || after.timeOfDay?.length || after.eventAlternatives?.length) return undefined;
  // An unqualified target names an existing meal. The actual Event anchor
  // supplies its relation and any licensed daypart ellipsis (e.g. evening).
  // A second matching relation cannot be resolved by picking the first one.
  const named = after.when[0], anchors = target.synsem.valence.temporal?.eventAnchors;
  const bare = anchors?.length === 1 && anchors[0].event === named && !anchors[0].relation &&
    !target.synsem.cont.eventSelections?.length && after.offset === undefined &&
    after.offsetMin === undefined && after.offsetMax === undefined;
  const donors: HpsgUtteranceMember[] = [];
  let resolved: EventTiming | undefined;
  for (const prior of value.members) {
    const source = prior.synsem, dose = source.head.dose, when = source.head.schedule?.when;
    if (prior.phase !== predecessor.phase || typeof dose?.value !== "number" || dose.unit !== amount.unit ||
        !when?.length || !administrationHeadCompatible(target.synsem, source)) continue;
    let matched = false;
    for (const event of source.cont.eventSelections ?? []) {
      if (event.representation !== "schedule") continue;
      for (const anchor of event.timing?.anchors ?? []) {
        if (when.indexOf(anchor.event) < 0) continue;
        if (anchor.event !== named) {
          const binding = dose.actionBinding;
          if (!bare || !anchor.relation || !anchor.nominalEvent ||
              (anchor.nominalEvent !== named && anchor.nominalEllipsis?.[named] !== anchor.nominalEvent) ||
              !binding || binding.preparation || !event.owner ||
              event.owner !== (binding.administration ?? binding.frame) ||
              (source.valence.instructionActions?.indexOf(event.owner) ?? -1) < 0) continue;
        }
        if (resolved !== undefined && resolved !== anchor.event) return undefined;
        resolved = anchor.event;
        matched = true;
      }
    }
    if (matched) donors.push(prior);
  }
  if (resolved === undefined) return undefined;
  if (donors.length > 1) {
    const group = donors[0].choice?.groupId;
    if (!group || donors.some((donor, index) => donor.choice?.groupId !== group ||
        donors.some((other, before) => before < index && other.choice?.branchId === donor.choice?.branchId))) return undefined;
  }
  const results: HpsgUtteranceMember[] = [];
  for (const donor of donors) {
    const before = donor.synsem.head.schedule!;
    let schedule = resolved === named ? after : { ...after, when: [resolved] };
    if (after.offset === undefined && after.offsetMin === undefined && after.offsetMax === undefined) {
      schedule = { ...schedule };
      for (const field of ["offset", "offsetMin", "offsetMax"] as const)
        if (before[field] !== undefined) schedule[field] = before[field];
    }
    // A bare selector is not a second administration Time. Its lexical
    // source survives in the daughter; selectEventDaughters publishes the
    // matched donor anchor together with its current Action and new Amount.
    const valence = target.synsem.valence;
    // Close this slot before ordinary sequence inheritance can supply the
    // whole preceding phase's cadence. An authored frequency remains local.
    if (!hasScheduleKeys(after, CADENCE) && !valence.temporal?.recurrenceRanges?.length)
      schedule = adjustedEventSchedule(donor.synsem, schedule);
    const synsem = bindAdjustmentEventHead({
      ...target.synsem, head: { ...target.synsem.head, schedule },
      valence: resolved === named ? valence : { ...valence, temporal: { ...valence.temporal, eventAnchors: undefined } }
    }, donor, context);
    if (resolved !== named) {
      const matched = synsem.cont.eventSelections?.find(event => event.representation === "schedule" &&
        event.timing?.anchors?.some(anchor => anchor.event === resolved));
      if (!matched?.timing?.anchors) return undefined;
      synsem.valence.temporal = { ...synsem.valence.temporal, eventAnchors: matched.timing.anchors };
    }
    const selected = clauseMother(memberSigns.get(donor)!, memberSigns.get(target)!, synsem,
      "hpsg.cx.regimen.adjustment-selected-event");
    if (!selected) return undefined;
    results.push(changedMember(target, synsem, selected, target.phase, donor.choice));
  }
  return results;
}

function applyJoinRegimenAdjustment(
  a: HpsgUtterance, predecessor: HpsgUtteranceMember, leftMembers: HpsgUtteranceMember[],
  rightMembers: HpsgUtteranceMember[], operation: NonNullable<HpsgSynsem["cont"]["regimenAdjustment"]>,
  phaseOffset: number, context: HpsgClauseContext
): HpsgUtteranceMember[] {
  let replacementWhen: readonly EventTiming[] | undefined;
  const nextRight: HpsgUtteranceMember[] = [];
  for (let i = 0; i < rightMembers.length; i++) {
    const item = rightMembers[i];
    if (!item.synsem.cont.regimenAdjustment || item.phase !== phaseOffset) {
      nextRight.push(item);
      continue;
    }
    let selected = item;
    if (operation !== "replace" && !hasScheduleKeys(item.synsem.head.schedule, CADENCE)) {
      const cadence = adjustedClockCadence(predecessor.synsem, item.synsem);
      if (cadence) {
        selected = shareSchedule(item, predecessor, CADENCE, context);
        selected = changedMember(selected, Object.assign({}, selected.synsem, {
          head: Object.assign({}, selected.synsem.head, {
            schedule: Object.assign({}, selected.synsem.head.schedule, cadence)
          })
        }));
      }
    }
    const targets = operation === "replace-target" ? adjustmentEventTargets(a, predecessor, selected, context) : undefined;
    if (i === 0 && targets?.length) replacementWhen = targets[0].synsem.head.schedule?.when;
    for (const target of targets ?? [selected])
      nextRight.push(changedMember(target, Object.assign({}, target.synsem, {
        cont: Object.assign({}, target.synsem.cont, { regimenAdjustment: undefined })
      })));
  }
  if (operation !== "replace") {
    for (let i = 0; i < a.members.length; i++) {
      const prior = a.members[i];
      if (prior.phase !== predecessor.phase) continue;
      const retained = retainedAntecedent(prior, rightMembers[0], operation, phaseOffset, context, replacementWhen);
      if (retained) leftMembers.push(retained);
    }
  }
  return nextRight;
}

/** The selected fronted civil interval begins this medication phase. A prior
 * measured administration supplies treatment origin; a standalone interval
 * remains unresolved. This proof uses the actual daughter and Amount extents. */
function frontedCivilPhaseInterval(
  prior: HpsgUtteranceMember, next: HpsgUtteranceMember,
  connective: NonNullable<HpsgUtterance["pending"]>
): HpsgUtteranceMember | undefined {
  const schedule = next.synsem.head.schedule;
  if (!schedule?.relativeAdministrationInterval || connective.kind === "alternative" ||
      connective.condition || prior.choice || next.choice ||
      !prior.synsem.head.dose || prior.synsem.head.dose.attachmentClass === "procedure" ||
      !next.synsem.head.dose || next.synsem.head.dose.attachmentClass === "procedure") return undefined;
  const amount = doseSource(memberSigns.get(next)!);
  if (!amount || prior.sourceRange.end > connective.sourceRange.start ||
      connective.sourceRange.end > next.sourceRange.start) return undefined;
  const selected = selectedRelativePhaseInterval(next.synsem);
  if (selected) {
    // An explicit sequence can supply the treatment origin of a fronted
    // IN interval. Its placement alone cannot turn coordination into a phase.
    if (selected.daughter.relation !== AdviceRelation.After &&
          !(selected.daughter.relation === AdviceRelation.In && connective.kind === "sequence") ||
        selected.daughter.sourceRange.start !== next.sourceRange.start ||
        selected.daughter.sourceRange.end > amount.start) return undefined;
    return bindCivilPhaseInterval(next, selected, "treatment-start");
  }
  if (connective.kind === "coordination" && !connective.implicit ||
      !recurringAmount(next.synsem, amount, next.sourceRange.end)) return undefined;
  // An explicit Method can already have discharged the open relativeInterval
  // valence. Its actual temporal daughter still identifies the selected extent.
  const interval = next.synsem.valence.temporal?.durations?.find(value => value.kind === "relative-interval" &&
    value.relation === AdviceRelation.After && value.sourceRange.start === next.sourceRange.start &&
    value.sourceRange.end <= amount.start);
  const onset = interval && bindCivilDayOnset(next.synsem, interval);
  return onset ? changedMember(next, onset) : undefined;
}

/** A shared phase header follows the selected same-phase coordination only.
 * Independent later tracks never borrow this interval or its treatment origin. */
function bindCivilPhaseInterval(
  item: HpsgUtteranceMember, selected: NonNullable<ReturnType<typeof selectedRelativePhaseInterval>>,
  origin: "treatment-start" | "unresolved"
): HpsgUtteranceMember {
  const own = selectedRelativePhaseInterval(item.synsem);
  if (own && (own.interval.value !== selected.interval.value || own.interval.unit !== selected.interval.unit ||
      own.daughter.sourceRange.start !== selected.daughter.sourceRange.start ||
      own.daughter.sourceRange.end !== selected.daughter.sourceRange.end)) return item;
  const temporal = item.synsem.valence.temporal;
  const daughter = own?.daughter ?? selected.daughter;
  const bound = daughter.phaseOrigin === origin && daughter.selectedScope === "administration"
    ? daughter : { ...daughter, phaseOrigin: origin, selectedScope: "administration" as const };
  const durations = temporal?.durations;
  const nextDurations = own ? durations!.map(value => value === own.daughter ? bound : value)
    : (durations ?? []).concat(bound);
  const schedule = item.synsem.head.schedule;
  const synsem: HpsgSynsem = { ...item.synsem,
    head: { ...item.synsem.head, schedule: schedule?.relativeAdministrationInterval
      ? schedule : { ...schedule, relativeAdministrationInterval: selected.interval } },
    valence: { ...item.synsem.valence, temporal: { ...temporal, durations: nextDurations,
      ...(origin === "treatment-start" ? { independentPhaseOrigin: true as const } : {}) } } };
  return changedMember(item, synsem);
}

/** NEXT daypart coordination with an elided administration shares the
 * measured head, never the clock on the predecessor. The two Time daughters
 * discharge an open lexical Object only across their actual joined span. */
function selectNextDayEllipsis(
  prior: HpsgUtteranceMember, next: HpsgUtteranceMember, context: HpsgClauseContext
): { prior: HpsgUtteranceMember; next: HpsgUtteranceMember } | undefined {
  const source = prior.synsem, method = source.head.method, amount = source.head.dose;
  const binding = amount?.actionBinding, clocks = source.valence.temporal?.clocks;
  const onset = next.synsem.valence.temporal!.dayOnset!;
  if (!binding || binding.preparation || !method || method.headClass !== "administration" ||
      prior.choice || prior.allowance || source.cont.guard || source.cont.condition || source.valence.prn ||
      orderedPointCount(prior, next) !== 1 || clocks?.length !== 1 ||
      clocks[0].selectedScope !== "administration" || clocks[0].arguments?.length !== 1 ||
      source.valence.instructionActions?.length !== 1) return undefined;
  const head = source.valence.instructionActions[0], clock = clocks[0].arguments[0];
  const origin = selectedActionOrigin(binding.administration ?? binding.frame);
  if (!clock.span || selectedActionOrigin(head) !== origin || !selectedActionOwnsMethod(head, method) ||
      head.polarity === AdvicePolarity.Negate || head.modality || head.force === AdviceForce.Warning ||
      head.force === AdviceForce.Caution || head.args.indexOf(binding.argument) < 0 ||
      head.args.some(arg => arg !== binding.argument && !(arg.span && arg.span.start === clock.span!.start &&
        (arg.role === AdviceArgumentRole.Time && arg.span.end === clock.span!.end ||
          arg.role === AdviceArgumentRole.Object && !arg.coding && arg.span.end === onset.sourceRange.end))))
    return undefined;
  const select = (item: HpsgUtteranceMember, time: AdviceArgument) => {
    const s = item.synsem, temporal = s.valence.temporal!;
    const span = { start: head.span.start, end: time.span!.end };
    const frame = preserveSelectedActionOrigin(head, { ...head, args: [time, binding.argument], span,
      relation: time.relation, sourceText: context.state.input.slice(span.start, span.end) });
    const dose = { ...amount!, actionBinding: { frame, argument: binding.argument } };
    const selected: HpsgSynsem = { ...s, head: { ...s.head, dose, method, route: source.head.route },
      valence: { ...s.valence, instructionActions: [frame], instructionAmounts: [{ dose, method }],
        instructionDirectives: source.valence.instructionDirectives?.filter(value =>
          selectedActionOrigin(value.frame) === origin).map(value => ({ ...value, frame })),
        temporal: item === prior
          ? { ...temporal, clocks: selectClockDaughters(clocks, [frame], dose, method) }
          : { ...temporal, eventAnchors: selectDirectEventAnchors(temporal.eventAnchors, undefined, [frame], dose, method) } } };
    return changedMember(item, publishSelectedAdministrationAction(selected, method, frame, [frame]));
  };
  const span = onset.sourceRange;
  return { prior: select(prior, clock), next: select(next, { role: AdviceArgumentRole.Time, span,
    text: context.state.input.slice(span.start, span.end), normalized: onset.event }) };
}

/** A measured replacement that selects the finite predecessor's Time
 * must join that antecedent through the sequence construction. */
function previousTimeReplacement(
  prior: HpsgUtteranceMember, next: HpsgUtteranceMember, selected: HpsgSign,
  connective: NonNullable<HpsgUtterance["pending"]>
): boolean {
  if (connective.kind !== "independent" || !connective.implicit || connective.condition ||
      prior.choice || next.choice || !prior.synsem.head.dose ||
      selected.synsem.cont.regimenAdjustment !== "replace" ||
      selected.synsem.head.schedule?.timingReference !== "previous") return false;
  const schedule = prior.synsem.head.schedule, amount = doseSource(selected);
  return !!amount && connective.sourceRange.end <= amount.start && !!schedule &&
    (schedule.duration !== undefined || schedule.durationMax !== undefined || schedule.boundsEnd !== undefined);
}

/** A complete measured consequent with its own predicate and selected Event
 * has no open argument that another independent administration can supply. */
function groundedGuardMember(item: HpsgUtteranceMember, elapsed?: AdviceArgument): boolean {
  const s = item.synsem, { head, valence, cont } = s;
  const guard = valence.instructionConditionAntecedents?.[0], action = valence.instructionActions?.[0];
  if (!guard || valence.instructionConditionAntecedents!.length !== 1 || !action ||
      valence.instructionActions!.length !== 1 || guard.frames.length !== 1 || guard.frames[0] !== action ||
      !guard.predicate ||
      guard.sourceStart !== item.sourceRange.start || guard.targetEnd !== item.sourceRange.end ||
      guard.targetStart !== action.span.start || action.span.end > guard.targetEnd ||
      !cont.scopeClosed || !selectedConditionPredicateSign(guard) ||
      !(guard.clinicalGuard && guard.clinicalCondition?.kind === "measurement" && frontedPrimaryCondition(s, guard) &&
        cont.clinicalAdjunct?.condition === guard.clinicalCondition && !valence.prn ||
        !guard.clinicalGuard && guard.clinicalCondition?.kind === "state" && guard.clinicalCondition.finding &&
        !cont.clinicalAdjunct && guard.sourceEnd <= guard.targetStart && measuredIndication(s) === guard) ||
      !onlyDefinedFields(item, ["synsem", "phase", "sourceRange"]) ||
      !onlyDefinedFields(cont, ["clauseKind", "clinicalAdjunct", "scopeClosed", "eventSelections"]) ||
      !onlyDefinedFields(cont.clinicalAdjunct, ["condition", "localRanges", "evidence"]) ||
      !onlyDefinedFields(valence, ["temporal", "prn", "instructionActions", "instructionDirectives", "instructionAmounts",
        "instructionConditionAntecedents", "instructionWithholding", "instructions"]) ||
      !onlyDefinedFields(valence.temporal, elapsed ? ["doseRanges", "eventAnchors", "durations"] :
        ["doseRanges", "eventAnchors"]) ||
      !onlyDefinedFields(head, ["method", "route", "dose", "schedule"]) ||
      !onlyDefinedFields(head.dose, ["unit", "value", "range", "comparator", "actionBinding"]) ||
      !onlyDefinedFields(head.schedule, elapsed ? ["when", "sourceRanges", "attachmentClass", "duration", "durationUnit"] :
        ["when", "sourceRanges", "attachmentClass"]) ||
      s.nonlocal?.scopeRequirements?.length || head.method?.headClass !== "administration" ||
      head.method.doseReference || head.method.procedureHead || head.method.requiresPreparation ||
      action.predicate.semanticClass !== "administration" || action.modality || action.polarity ||
      !selectedActionOwnsMethod(action, head.method)) return false;
  const binding = head.dose?.actionBinding, event = cont.eventSelections?.[0];
  if (elapsed) {
    const duration = valence.temporal?.durations?.[0], range = duration?.sourceRange;
    if (!elapsed.span || !elapsed.quantity || elapsed.role !== AdviceArgumentRole.Duration ||
        action.args.indexOf(elapsed) < 0 || elapsed.span.end !== guard.targetEnd ||
        !event || event.source.end > elapsed.span.start || event.representation !== "schedule" ||
        head.schedule?.when?.length !== 1) return false;
    if (duration || head.schedule.duration !== undefined || head.schedule.durationUnit !== undefined) {
      if (!range || valence.temporal?.durations?.length !== 1 || duration?.kind !== "duration" ||
          elapsed.span.start !== range.start || elapsed.span.end !== range.end ||
          head.schedule.duration !== elapsed.quantity.value || head.schedule.durationUnit !== elapsed.quantity.unit)
        return false;
    }
  }
  if (!binding || binding.frame !== action || binding.preparation || binding.administration ||
      action.args.indexOf(binding.argument) < 0 || !event || cont.eventSelections!.length !== 1 ||
      !binding.argument.span || binding.argument.span.end > event.source.start ||
      action.args.some(arg => !arg.span || arg.span.start < guard.targetStart || arg.span.end > guard.targetEnd ||
        arg !== binding.argument && arg !== elapsed && (event.arguments?.indexOf(arg) ?? -1) < 0 && (event.timing?.arguments.indexOf(arg) ?? -1) < 0 &&
        // An elapsed complement retains the lexical Time on the Action,
        // even when the selected Event enriches that very nominal with a code.
        !((guard.prnReading || elapsed && event.representation === "schedule" &&
            event.timing?.anchors?.length === 1 && event.timing.arguments.length === 1 &&
            arg.normalized && event.timing.anchors[0].nominalEvent === arg.normalized &&
            event.timing.anchors[0].event === head.schedule?.when?.[0]) &&
          arg.role === AdviceArgumentRole.Time && !arg.quantity &&
          event.timing?.arguments.some(selected => selected.role === arg.role && selected.relation === arg.relation &&
            selected.span?.start === arg.span!.start && selected.span.end === arg.span!.end))) ||
      valence.instructionAmounts?.some(a => a.dose !== head.dose) ||
      valence.instructionDirectives?.some(d => d.frame !== action || !onlyDefinedFields(d, ["frame", "head"])) ||
      valence.instructionWithholding?.some(d => !d.requiresNegation) ||
      valence.instructions?.some(row => row !== event.instruction) ||
      event.owner !== action || event.kind !== "complement" || event.daughters.length !== 1 ||
      !elapsed && event.source.end !== guard.targetEnd || event.representation !== "schedule" && event.representation !== "instruction" ||
      event.condition || event.alternativeDaughters || event.initialActivity) return false;
  const nominal = event.daughters[0].nominal;
  return (nominal.kind === "event" || nominal.kind === "substance") &&
    !nominal.action && !nominal.actionSynsem && !nominal.administrationRange && !nominal.locations && !nominal.adjuncts;
}

/** The independently scoped construction concatenates actual saturated
 * clauses and retains the source of every link. There is no shared head or
 * temporal argument across these links. */
function groundedGuardJoin(left: HpsgSign, right: HpsgSign, context: HpsgClauseContext): HpsgUtterance | undefined {
  const b = right.synsem.cont.utterance, link = b?.pending;
  if (link?.kind !== "independent" || !link.implicit || link.condition || !b ||
      !(left.synsem.cont.utterance || left.synsem.valence.instructionConditionAntecedents?.length)) return;
  const connector = connectiveSigns.get(link);
  if (!connector || !canPlanNativeUnification(context.deps) || !nativeDependencyOptions(context)) return;
  const a = utterance(left);
  for (const body of [a, b]) {
    if (body.adjuncts || body.mealPattern || body.kind && body.kind !== "independent" ||
        body.links.length + 1 !== body.members.length) return;
    for (let i = 0; i < body.members.length; i++) {
      if (body.members[i].phase !== i || !groundedGuardMember(body.members[i])) return;
      if (i && (body.links[i - 1].kind !== "independent" || body.links[i - 1].from !== i - 1 ||
          body.links[i - 1].to !== i || !body.links[i - 1].phaseBoundary)) return;
    }
  }
  const offset = a.members.length;
  if (a.members[offset - 1].sourceRange.end > link.sourceRange.start ||
      link.sourceRange.end > b.members[0].sourceRange.start) return;
  const edge: HpsgUtteranceLink = { ...link, from: offset - 1, to: offset, phaseBoundary: true };
  connectiveSigns.set(edge, connector);
  return { kind: "independent", members: a.members.concat(b.members.map(m => changedMember(m, m.synsem, undefined, m.phase + offset))),
    links: a.links.concat(edge, b.links.map(e => movedLink(e, e.from + offset, e.to + offset))) };
}

/** A saturated instruction has its own predicate and its own selected
 * Action. It can coordinate with another independently guarded recipient
 * without becoming an administration or supplying that recipient's Dose. */
function guardedInstruction(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  if (head.dose || cont.utterance || !cont.scopeClosed ||
      valence.instructionConditionAntecedents?.length !== 1 || valence.instructionActions?.length !== 1) return false;
  const guard = valence.instructionConditionAntecedents[0], action = valence.instructionActions[0];
  if (guard.alternative || guard.frames.length !== 1) return false;
  const frame = guard.frames[0];
  if (selectedActionOccurrences(valence.instructionActions).current(frame) !== action) {
    // The Directive and its selected Event may independently refine the
    // same head. Require both witnesses and the identical ordered arguments.
    const directive = selectedDirectiveClosure(sign).heads;
    const events = cont.eventSelections;
    if (directive.length !== 1 || directive[0].frame !== frame || events?.length !== 1 ||
        events[0].representation !== "instruction" || events[0].owner !== action ||
        selectedActionOrigin(frame) !== selectedActionOrigin(action) ||
        frame.span.start !== action.span.start || frame.span.end !== action.span.end ||
        frame.predicate.lemma !== action.predicate.lemma || frame.args.length !== action.args.length ||
        !frame.args.every((arg, i) => arg === action.args[i]) ||
        !preservesAdviceFrameFacts(frame, action) || !preservesAdviceFrameFacts(action, frame)) return false;
  }
  return guard.sourceStart === sign.tokens[0].sourceStart && guard.sourceEnd <= guard.targetStart &&
    guard.targetStart === action.span.start && action.span.end <= guard.targetEnd &&
    guard.targetEnd === sign.tokens[sign.tokens.length - 1].sourceEnd &&
    !!selectedConditionPredicateSign(guard) && closed(sign) && selectedDirectiveClosure(sign).closed;
}

function separatelyGuarded(left: HpsgSign, body: HpsgUtterance): boolean {
  const edge = body.pending;
  if (edge?.kind !== "coordination" || edge.implicit || edge.condition ||
      !left.synsem.valence.instructionConditionAntecedents || !guardedInstruction(left)) return false;
  const item = body.members[0], guard = item.synsem.valence.instructionConditionAntecedents?.[0];
  return !!guard && guard.sourceStart === item.sourceRange.start && guard.targetEnd === item.sourceRange.end &&
    edge.sourceRange.end <= guard.sourceStart && frontedPrimaryCondition(item.synsem, guard);
}

/** The current Amount owner must itself own the intervening With.
 * An overlapping Action or a different dose under the same head is insufficient. */
function selectedDoseAccompaniment(prior: HpsgSynsem, nextAmount: TextRange): HpsgEventSelection | undefined {
  const binding = prior.head.dose?.actionBinding;
  if (!binding?.argument.span || binding.frame.args.indexOf(binding.argument) < 0 ||
      (prior.valence.instructionActions?.indexOf(binding.frame) ?? -1) < 0) return undefined;
  for (const owned of prior.cont.eventSelections ?? []) {
    if (owned.owner === binding.frame && owned.daughters.length === 1 && owned.daughters[0].relation === "with" &&
        binding.argument.span.end <= owned.source.start && owned.source.end <= nextAmount.start) return owned;
  }
  return undefined;
}

function join(
  left: HpsgSign, right: HpsgSign, connective: NonNullable<HpsgUtterance["pending"]>,
  context: HpsgClauseContext
): HpsgUtterance | undefined {
  let leftValue = utterance(left);
  const rightValue = utterance(right);
  let prior = leftValue.members[leftValue.members.length - 1];
  const next = rightValue.members[0];
  if (preparationDayChoice(prior.synsem) && !independentlyScheduledRecipient(next.synsem)) return;
  const preparationChoice = connective.kind === "alternative" && !connective.implicit && !connective.condition &&
    independentlyScheduledPreparation(left.synsem, true) &&
    (left.synsem.head.dose?.attachmentClass === "procedure" ||
      next.synsem.head.dose && !next.synsem.head.method?.procedureHead);
  if (preparationChoice) {
    if (!measuredAlternative(memberSigns.get(next)!)) return;
    // The ordinary procedure rule already checks an adjacent external
    // cadence and rejects uncovered arguments before the coordinator.
    const selected = independentlyScheduledPreparation(left.synsem)
      ? preparationWithLocalCadence(left.synsem, context)
      : selectedProcedureAlternative(left, right, next.synsem, connective.sourceRange.start, context.deps);
    if (!selected || selected.head.schedule) return;
    prior = changedMember(prior, selected);
    leftValue = { ...leftValue, members: [prior] };
  } else if (connective.kind === "alternative" && durationProcedure(left.synsem)) {
    if (!measuredAdministrationOwner(next.synsem)) return undefined;
    const selected = selectedProcedureAlternative(left, right, next.synsem, connective.sourceRange.start, context.deps);
    if (!selected) return undefined;
    prior = changedMember(prior, selected);
    leftValue = { ...leftValue, members: [prior] };
  }
  const boundary = connectiveSigns.get(connective)?.synsem.cont.coordinationMarker;
  if (boundary?.implicit && boundary.coordination === "conjunction" && boundary.sourceRange &&
      hasUnresolvedWarningBoundary(prior.synsem, next.synsem, boundary.sourceRange)) return undefined;
  const occurrence = next.synsem.head.dose, administered = prior.synsem.head.dose;
  // Two implicit delimiters can separate measured administrations. A
  // prohibition can select an Amount without publishing a positive Dose.
  // A preparatory action alone has no such independent medication head.
  if (connective.implicit && connective.kind === "independent" &&
      connectiveSigns.get(connective)?.type === "coordination-phrase" &&
      (!occurrence || !administered && !prior.synsem.valence.instructionActions?.some(action =>
        action.predicate.semanticClass === "administration" && action.polarity === AdvicePolarity.Negate &&
        action.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity?.unit)))) return undefined;
  // The comma after a governing IF can introduce its measured Repeat.
  // It cannot simultaneously create an independent medication member.
  if (occurrence && administered && boundary?.implicit && connective.kind === "coordination" &&
      endsInImmediateDoseGuard(prior.synsem, prior.sourceRange.end) &&
      connectiveSigns.get(connective)?.tokens[0]?.original === "," &&
      next.synsem.valence.instructionActions?.length === 1) {
    const action = next.synsem.valence.instructionActions[0];
    if (action.predicate.semanticClass === "repeat" && action.force === AdviceForce.Sequence &&
        action.polarity !== AdvicePolarity.Negate && action.span.start === next.sourceRange.start &&
        !action.modality) return undefined;
  }
  if (occurrence && administered && connective.implicit && !connective.condition &&
      (connective.kind === "independent" || connective.kind === "coordination") &&
      (complementaryAdministrationFlow(prior.synsem, next.synsem) ||
       complementaryAdministrationFlow(next.synsem, prior.synsem))) {
    const separator = connectiveSigns.get(connective);
    if (separator?.tokens.length === 1 &&
        (separator.tokens[0].original === "," || separator.tokens[0].original === ";")) return undefined;
  }
  // An omitted Method can select the preceding measured administration.
  // If that exact Amount already selected a registered With Time, a bare
  // Substance reading of the same nominal cannot replace its timing here.
  if (connective.kind === "coordination" && !connective.implicit && !connective.condition &&
      administered?.actionBinding && administered.unit && occurrence?.unit === administered.unit &&
      !occurrence.defaulted && !occurrence.actionBinding && !next.synsem.head.method) {
    const amount = doseSource(memberSigns.get(next)!);
    const owned = amount && selectedDoseAccompaniment(prior.synsem, amount);
    if (owned?.representation === "instruction" && owned.daughters[0].nominal.kind === "substance" &&
        !owned.daughters[0].nominal.argument?.span) {
      const binding = administered.actionBinding, lexical = selectedActionPredecessor(binding.frame);
      if (lexical && lexical.force === AdviceForce.Sequence && lexical.polarity !== AdvicePolarity.Negate &&
          !lexical.modality && lexical.args.indexOf(binding.argument) >= 0) {
        for (const argument of lexical.args) {
          if (argument.relation === AdviceRelation.With && eventNominalArgument(argument, owned, context) &&
              argumentEventTiming(argument)) return undefined;
        }
      }
    }
  }
  // A comparative occurrence ceiling does not acquire a new Method
  // from a preceding measured administration. An unmeasured Repeat
  // can govern its own cadence and condition without defining a Dose.
  if (occurrence?.occurrenceMaximum && !occurrence.actionBinding &&
      administered && !administered.defaulted && administered.attachmentClass !== "procedure" &&
      (administered.value !== undefined || administered.range) &&
      !next.synsem.head.method && !next.synsem.valence.site) {
    const actions = next.synsem.valence.instructionActions;
    // A comparative limit after a postposed predicate can carry a
    // provisional Dose. That nominal cannot itself be the consequent
    // of the guard on the preceding elapsed procedure.
    if (actions?.length === 1 && (elapsedRepeatHead(actions[0]) || timedNominalRepeat(actions[0])) &&
        immediateMeasuredAntecedent(prior.synsem) && next.synsem.valence.instructionConditionAntecedents?.some(guard =>
          guard.prnReading && !guard.frames.length && actions[0].span.end <= guard.sourceStart &&
          guard.sourceEnd <= guard.targetStart && next.synsem.valence.temporal?.doseRanges?.some(range =>
            range.start === guard.targetStart && range.end === guard.targetEnd))) return undefined;
    if (actions?.length === 1 && (timedNominalRepeat(actions[0]) ||
        connective.implicit && unmeasuredRepeat(actions[0]) ||
        selectedPrnRepeatTime(actions[0]) || connective.kind === "alternative" && !connective.implicit &&
        !connective.condition && immediateMeasuredAntecedent(prior.synsem) &&
        postposedRepeatGuard(next.synsem, actions[0]))) return undefined;
    if (!actions?.length && !next.synsem.head.schedule && implicitCoordinationDelimiter(connectiveSigns.get(connective))) {
      const sign = memberSigns.get(next)!, span = doseSource(sign);
      if (span && span.start === next.sourceRange.start &&
          (span.end === next.sourceRange.end ||
            // closeTerminalSource extends the member by its selected final
            // connector. It supplies no further argument or measuring head.
            sign.span.end === context.limit && sign.construction?.kind === "utterance" &&
              sign.construction.rightType === "connector-sign" &&
              sign.tokens[sign.tokens.length - 2]?.sourceEnd === span.end ||
            prior.synsem.valence.instructionActions?.some(unmeasuredRepeat) &&
            sign.tokens.every(token => token.sourceEnd <= span.end || /^[.!?]$/u.test(token.original)))) return undefined;
    }
  }
  // A directly selected warning coordinator belongs to the Action rule.
  // Delimiters and independently timed or measured AND recipients stay local.
  if (!connective.condition && boundary?.sourceRange &&
      (boundary.coordination === "disjunction" ||
        boundary.coordination === "conjunction" && !boundary.implicit &&
        !hasAnchors(next.synsem.head.schedule) && !hasRecurringTiming(next.synsem.head.schedule)) &&
      sourceRange(right).start === boundary.sourceRange.start &&
      requiresSharedNegativeCoordination(prior.synsem, next.synsem, boundary.sourceRange,
        boundary.coordination, prior.sourceRange, next.sourceRange)) return undefined;
  // Use the same Action/Amount scope across the selected link as in
  // ordinary unification. A procedure may participate in composition but
  // its own Method and direct anatomical object are not a second dose.
  const nextMethod = next.synsem.head.method;
  if (nextMethod?.procedureHead && rightValue.members.length === 1 &&
      !next.choice && !next.allowance &&
      (connective.kind === "independent" && connective.implicit ||
        !connective.condition && (connective.kind === "sequence" || connective.kind === "coordination") &&
        administered?.actionBinding && closedDirectProcedure(next.synsem, true)) &&
      !next.synsem.head.dose && (!next.synsem.head.schedule ||
        next.synsem.head.schedule.attachmentClass === "procedure") && !next.synsem.valence.prn &&
      // A later warning can leave just its delimiter on the procedure.
      // It does not give that Method its own medication administration.
      (!next.synsem.cont.clinicalAdjunct || unqualifiedProcedureRecipient(next.synsem,
        selectedMethodAction(next.synsem.valence.instructionActions ?? [], nextMethod)))) {
    const pActs = prior.synsem.valence.instructionActions, nActs = next.synsem.valence.instructionActions;
    // A recurring administration also supplies a recipient without a
    // measured Amount. A local procedure whose Site is already its own
    // argument supplies no additional administration across the boundary.
    const recurring = prior.synsem.head.method;
    const site = next.synsem.valence.site;
    if (recurring?.headClass === "administration" && prior.synsem.valence.temporal?.recurrenceRanges?.length &&
        site?.actionOwner && !site.administrationOwner && !nextMethod.doseReference) {
      const owner = selectedMethodAction(nActs ?? [], nextMethod);
      if (owner && selectedActionOrigin(site.actionOwner) === selectedActionOrigin(owner) &&
          (localPreparation(owner) || nextMethod.headClass === "procedure") &&
          pActs?.some(action => action.polarity !== AdvicePolarity.Negate &&
            selectedActionOwnsMethod(action, recurring))) return undefined;
    }
    const combinedActs = pActs && nActs ? pActs.concat(nActs) : (pActs ?? nActs ?? []);
    if (selectedMethodScopePair(nextMethod, prior.synsem.head.dose, undefined, combinedActs)?.headClass === "procedure") {
      // The procedure test sees the left Amount before it acquires a
      // receiving Method. The right daughter can already have selected
      // both its application and a later procedure's local Time.
      const binding = administered?.actionBinding, selectedTarget = site?.actionOwner;
      const terminal = nActs?.[nActs.length - 1], marker = connectiveSigns.get(connective);
      const local = terminal && next.synsem.valence.temporal?.constraints?.find(value =>
        value.owner === terminal && value.selectedScope === "procedure" && value.argument &&
        terminal.args.indexOf(value.argument) >= 0);
      if (!marker || leftValue.members.length !== 1 || leftValue.links.length || leftValue.adjuncts?.length ||
          rightValue.links.length || rightValue.adjuncts?.length || !connective.implicit || connective.condition ||
          !binding?.preparation || binding.administration || !nextMethod.applicationVerb ||
          !selectedTarget || terminal === selectedTarget || !local || !selectedActionOwnsMethod(selectedTarget, nextMethod))
        return undefined;
      const transfer: HpsgUtteranceLink = { ...connective, from: 0, to: 1 };
      connectiveSigns.set(transfer, marker);
      const fused = fuseReferencedMembers(prior, next, transfer, context);
      const fusedActions = fused?.synsem.valence.instructionActions;
      const fusedTerminal = fusedActions?.[fusedActions.length - 1];
      if (!fused || !terminal || !fusedTerminal || selectedActionOrigin(terminal) !== selectedActionOrigin(fusedTerminal) ||
          terminal.args.some(argument => fusedTerminal.args.indexOf(argument) < 0) ||
          !fused.synsem.valence.temporal?.constraints?.some(value => value.owner === fusedTerminal &&
            value.argument === local.argument && value.selectedScope === "procedure") ||
          fused.synsem.head.schedule || fused.synsem.valence.prn) return undefined;
      return { members: [fused], links: [] };
    }
  }
  const civilPhase = frontedCivilPhaseInterval(prior, next, connective);
  const pause = selectedTreatmentPause(prior), amount = doseSource(memberSigns.get(next)!);
  const pauseBoundary = Boolean(pause && amount && pause.range.end <= connective.sourceRange.start &&
    connective.sourceRange.end <= amount.start && (connective.kind === "sequence" ||
      connective.kind !== "alternative" && next.synsem.cont.regimenAdjustment === "replace"));
  let followingCourse = false;
  if (connective.kind !== "alternative") {
    const durs = next.synsem.valence.temporal?.durations;
    if (durs) {
      for (let i = 0; i < durs.length; i++) {
        const duration = durs[i];
        if (duration.followsCourse && connective.sourceRange.end <= duration.sourceRange.start &&
            next.sourceRange.start <= duration.sourceRange.start && duration.sourceRange.end <= next.sourceRange.end) {
          followingCourse = true;
          break;
        }
      }
    }
  }
  // The adjustment's selected Time complement must be complete before
  // composing the phases. Otherwise an early Amount-only daughter can
  // discharge ADD and strand the offset on a later adjunct.
  if (next.synsem.cont.regimenAdjustment === "add" && next.synsem.head.dose) {
    const operator = next.synsem.head.dose.actionBinding?.frame;
    if (operator?.predicate.semanticClass === "regimen-adjustment" && operator.args.some(argument =>
        argument.role === AdviceArgumentRole.Time && argument.span && argument.span.end > next.sourceRange.end))
      return undefined;
  }
  const adjustmentOrigin = connective.kind !== "alternative" && next.synsem.cont.regimenAdjustment &&
    next.synsem.head.dose && next.synsem.head.schedule?.phaseStartReference === "treatment-day-start" &&
    next.synsem.valence.temporal?.independentPhaseOrigin;
  const timeReplacement = previousTimeReplacement(prior, next, memberSigns.get(next)!, connective);
  // An onset-only Amount continues a finite course from its own declared day.
  // Its selected origin supplies the phase boundary; cadence and Time close
  // through the ordinary sequence rules after later local adjuncts compose.
  const nextSchedule = next.synsem.head.schedule, priorSchedule = prior.synsem.head.schedule;
  const onsetContinuation = connective.kind === "coordination" && !connective.condition && amount &&
    connective.sourceRange.end <= amount.start && next.synsem.valence.temporal?.independentPhaseOrigin &&
    nextSchedule?.phaseStartReference === "treatment-day-start" &&
    nextSchedule.treatmentStartOffsetDays !== undefined && !hasScheduleKeys(nextSchedule, CADENCE) &&
    !hasAnchors(nextSchedule) && !hasScheduleKeys(nextSchedule, CONTINUATION_TIME) &&
    priorSchedule && (priorSchedule.duration !== undefined || priorSchedule.durationMax !== undefined ||
      priorSchedule.boundsEnd !== undefined);
  // A fronted treatment index licenses a phase boundary across a delimiter.
  // An overt conjunction instead joins administrations: each can have its
  // own onset, including an onset during its sibling's course.
  const indexedStart = (connective.kind === "independent" ||
      connective.kind === "coordination" && connective.implicit) && !connective.condition &&
    nextSchedule?.phaseStartReference === "treatment-day-start" &&
    nextSchedule.treatmentStartOffsetDays !== undefined && nextSchedule.treatmentStartOffsetDays > 0 &&
    next.synsem.valence.temporal?.independentPhaseOrigin && !next.synsem.valence.temporal.dayOnset &&
    !prior.choice && !next.choice && prior.synsem.head.dose && next.synsem.head.dose && amount &&
    prior.synsem.head.dose.attachmentClass !== "procedure" && next.synsem.head.dose.attachmentClass !== "procedure" &&
    nextSchedule.sourceRanges?.some(range => range.start === next.sourceRange.start &&
      connective.sourceRange.end <= range.start && range.end <= amount.start);
  if ((civilPhase || pauseBoundary || followingCourse || adjustmentOrigin || timeReplacement || onsetContinuation || indexedStart) && connective.kind !== "sequence") {
    const source = connectiveSigns.get(connective);
    connective = Object.assign({}, connective, { kind: "sequence" as const });
    if (source) connectiveSigns.set(connective, source);
  }
  if (connective.kind === "coordination" && connective.implicit && !connective.condition &&
      prior.synsem.valence.prn && independentlyTimedProcedure(prior, next, connective.sourceRange)) {
    const delimiter = connectiveSigns.get(connective);
    if (delimiter && implicitCoordinationDelimiter(delimiter))
      connective = selectedConnective(delimiter, { ...connective, kind: "independent" });
  }
  if (connective.kind === "sequence" || connective.kind === "independent") {
    const selected = closeCoordinationCadence(leftValue, context);
    if (!selected) return undefined;
    leftValue = closeSequenceCadence(selected, context);
  }
  if (connective.kind === "sequence" && next.synsem.cont.regimenAdjustment === "replace-target" &&
      next.synsem.head.dose && !next.choice)
    leftValue = refineEventCalendarMembers(leftValue, context, undefined, next);
  const a = connective.condition ? scopedDoseDaughters(leftValue) : leftValue;
  let continued = false;
  if ((connective.kind === "coordination" || connective.kind === "alternative") && a.adjuncts) {
    const lastIdx = a.members.length - 1;
    for (let i = 0; i < a.adjuncts.length; i++) {
      const scope = a.adjuncts[i];
      if (scope.alternativeGroup && scope.to === lastIdx) { continued = true; break; }
    }
  }
  const b = connective.condition || continued ? scopedDoseDaughters(rightValue) : rightValue;
  if (a.pending || connective.kind === "alternative" && !connective.condition && a.kind === "independent") return undefined;
  let candidates: NonNullable<HpsgSynsem["valence"]["instructionConditionAntecedents"]>[number][] | undefined;
  if (connective.condition) {
    candidates = [];
    for (let i = 0; i < a.members.length; i++) {
      const ant = a.members[i].synsem.valence.instructionConditionAntecedents;
      if (ant) for (let j = 0; j < ant.length; j++) candidates.push(ant[j]);
    }
  }
  const condition = connective.condition && selectAlternativeCondition(connective.condition, candidates);
  if (connective.condition && !condition) return undefined;
  const concurrentWithholding = condition && withholdingContinuation(condition, a.members);
  // The antecedent daughter is this predicate's own consequent. A selected
  // temporal partition can retain an unaffected position of that same Amount;
  // it is not an earlier, independently authored administration.
  if (condition) {
    for (const item of a.members) {
      if (ownsAntecedent(item, condition)) continue;
      const binding = item.synsem.head.dose?.actionBinding;
      if (!concurrentWithholding || !binding ||
          (item.synsem.valence.instructionActions?.indexOf(binding.frame) ?? -1) < 0 ||
          !a.members.some(recipient => {
            if (recipient.phase !== item.phase || recipient.choice !== item.choice ||
                !ownsAntecedent(recipient, condition)) return false;
            const selected = recipient.synsem.head.dose?.actionBinding;
            return selected?.frame === binding.frame && selected.argument === binding.argument &&
              (recipient.synsem.valence.instructionActions?.indexOf(selected.frame) ?? -1) >= 0;
          })) return undefined;
    }
  }
  let predecessor = a.members[a.members.length - 1];
  let successor = civilPhase ?? b.members[0];
  if (indexedStart && !connectiveSigns.has(connective))
    predecessor = selectIndexedPredecessor(predecessor, successor, context);
  const connector = connectiveSigns.get(connective);
  if (connector && nextDayFragment(memberSigns.get(successor)!)) {
    if (condition || connective.implicit || b.members.length !== 1 || b.links.length ||
        connective.kind !== "coordination" && connective.kind !== "sequence") return undefined;
    const selected = selectNextDayEllipsis(predecessor, successor, context);
    if (!selected) return undefined;
    predecessor = selected.prior;
    successor = selected.next;
    connective = selectedConnective(connector, { ...connective, kind: "sequence" });
  } else if (connector && !condition) {
    if (connective.kind === "alternative" && bareEventFragment(memberSigns.get(successor)!)) {
      const nominal = clockAlternativeEvent(predecessor, successor, connective.sourceRange, context);
      if (!nominal) return undefined;
      successor = nominal;
    }
    const first = memberSigns.get(predecessor)!, second = memberSigns.get(successor)!;
    const selected = selectCoordinatedAdministrationComplements(first, second, connector, context.deps.sourceText);
    if (selected) {
      const tokIndices: number[] = [];
      for (let i = 0; i < first.tokens.length; i++) tokIndices.push(first.tokens[i].index);
      for (let i = 0; i < connector.tokens.length; i++) tokIndices.push(connector.tokens[i].index);
      for (let i = 0; i < second.tokens.length; i++) tokIndices.push(second.tokens[i].index);
      predecessor = changedMember(predecessor, selected.left, Object.assign({}, first, {
        evidence: first.evidence.concat({ rule: "hpsg.cx.utterance.coordinated-action-complements", tokenIndices: tokIndices })
      }));
      successor = changedMember(successor, selected.right);
    }
  }
  const calendarAmountEllipsis = hasOpenActionDose(successor.synsem);
  if (calendarAmountEllipsis) {
    if (b.members.length !== 1 || b.links.length || b.adjuncts?.length) return undefined;
    const selected = closeGovernedAmountHead(successor, predecessor, connective, context);
    if (!selected) return undefined;
    successor = selected;
  } else if (successor.synsem.cont.regimenAdjustment === "add" && connective.kind === "sequence") {
    successor = closeGovernedAmountHead(successor, predecessor, connective, context) ?? successor;
  }
  // Headless Time disjunction coordinates temporal complements of this head.
  // A Course Duration alone supplies no antecedent for that ellipsis.
  const successorSign = memberSigns.get(successor)!;
  const timeAlternative = connective.kind === "alternative" && !condition &&
    !successor.synsem.head.dose && !successor.synsem.head.method &&
    (eventFragment(successorSign) || pendingActivityTime(successorSign) || clockFragment(successorSign) ||
      alternativeTiming(successorSign));
  if (timeAlternative && !timeAlternativeAntecedent(predecessor)) return undefined;
  // An explicitly coordinated external trigger and a fixed clock occupy
  // distinct times. Share only the overt administration head and Amount:
  // the Activity cannot use the first clock to discharge its own offset.
  const coordinatedTime = connective.kind === "coordination" && !condition && connector && !connective.implicit &&
    predecessor.synsem.head.dose?.unit && timeAlternativeAntecedent(predecessor);
  const parallelActivity = coordinatedTime && measuredActivityTime(successorSign) &&
    predecessor.synsem.valence.temporal?.clocks?.some(clock =>
      clock.selectedScope === "administration" && !clock.relation && clock.sourceRange.end <= connective.sourceRange.start);
  const parallelClock = coordinatedTime && independentClockTime(successorSign) &&
    predecessor.synsem.cont.eventSelections?.some(event => event.representation === "schedule" &&
      event.source.end <= connective.sourceRange.start && event.timing?.schedule.activityTiming?.length &&
      event.daughters.length === 1 && event.daughters[0].quantity);
  if (connective.kind === "alternative" && pendingActivityTime(successorSign) || parallelActivity || parallelClock) {
    successor = shareAlternativeTime(inheritHead(successor, predecessor, true), predecessor, context,
      parallelActivity || parallelClock ? "hpsg.cx.utterance.shared-activity-time" : undefined);
    const schedule = successor.synsem.head.schedule;
    if (!schedule || schedule.attachmentClass === "procedure" ||
        !(parallelClock ? schedule.timeOfDay?.length : schedule.activityTiming?.length)) return undefined;
    const evSels = successor.synsem.cont.eventSelections;
    if (evSels) {
      for (let i = 0; i < evSels.length; i++) if (evSels[i].representation !== "schedule") return undefined;
    }
  }
  let recipientDomain: HpsgRecipientDomain | undefined;
  if (successor.synsem.valence.site?.lateralComplement) {
    const lateralResult = applyJoinLateralSite(predecessor, successor, connective, connector, context);
    if (!lateralResult) return undefined;
    successor = lateralResult.successor;
    recipientDomain = lateralResult.recipientDomain;
  }
  const point = connective.kind === "sequence" && elapsedRepeatPoint(memberSigns.get(successor)!);
  const elapsedEllipsis = point && !successor.synsem.head.dose;
  if (elapsedEllipsis &&
      (condition || !immediateRepeatSource(predecessor, a.members) || !unboundedPoint(successor))) return undefined;
  // A complete measured Repeat selects the preceding Immediate as
  // its first point. Its own fixed interval orders the administrations
  // even when the connective alone leaves their order unspecified.
  // An independent provider PRN has a guard on the action itself.
  // It does not select the preceding point as its interval origin.
  const intervalRepeat = nextSchedule?.period && priorSchedule?.when?.[0] === EventTiming.Immediate &&
    (connective.kind === "coordination" || connective.kind === "independent") && !connective.condition &&
    next.synsem.valence.instructionActions?.[0]?.predicate.semanticClass === "repeat" &&
    (!next.choice || connective.kind === "independent" && rightValue.members.every(m => m.synsem.head.dose?.unit)) &&
    !next.allowance && !next.synsem.cont.condition && !next.synsem.cont.guard &&
    !nextSchedule.relativeAdministrationInterval && !nextSchedule.eventWindow && !hasAnchors(nextSchedule) &&
    (nextSchedule.periodUnit === FhirPeriodUnit.Hour || nextSchedule.periodUnit === FhirPeriodUnit.Minute ||
      nextSchedule.periodUnit === FhirPeriodUnit.Second) &&
    next.synsem.valence.temporal?.independentCadence && amount &&
    next.synsem.valence.temporal.recurrenceRanges?.some(range => amount.end <= range.start &&
      (!next.synsem.valence.prn && !next.synsem.valence.instructionConditionAntecedents?.length ||
        next.synsem.valence.instructionConditionAntecedents?.some(guard =>
          guard.prnReading && !guard.frames.length && guard.targetStart === amount.start &&
          guard.targetEnd === range.end && range.end <= guard.sourceStart))) &&
    immediateRepeatSource(prior, leftValue.members) && successor === next &&
    // An adjacent open condition must select its own target before
    // a provisional measured reading can supply a sequence boundary.
    !intrinsicConditionMarkerAt(context, memberSigns.get(next)!.span.end) &&
    // A provider-bound Dose can still take an explicit PRN daughter
    // without a conditional marker. Let that daughter close first.
    (!next.synsem.head.dose?.actionBinding || memberSigns.get(next)!.span.end >= context.limit ||
      !prnAt(context, memberSigns.get(next)!.span.end).length) &&
    scheduledRepeatHead(memberSigns.get(next)!);
  const scheduled = intervalRepeat || !condition && !point &&
    successor.synsem.valence.instructionActions?.[0]?.predicate.semanticClass === "repeat" &&
    !predecessor.choice && !successor.choice && predecessor.synsem.head.dose?.unit &&
    (connective.kind === "sequence" || connective.kind === "coordination" && connective.implicit) &&
    scheduledRepeatHead(memberSigns.get(successor)!);
  const realized = scheduled ? realizedRepeat(memberSigns.get(successor)!, scheduled, context)
    : !condition && point && unboundedPoint(successor) && point;
  if (realized) {
    // The repeated administration realizes the complete selected head,
    // whether timed by its elapsed delay or by its own schedule.
    const target = successor.synsem, schedule = target.head.schedule!;
    successor = changedMember(successor, { ...target, head: { ...target.head,
      schedule: { ...schedule, sourceRanges: [...(schedule.sourceRanges ?? []), realized.span] } } });
  }
  const prnEllipsis = connective.kind === "sequence" && prnSequenceFragment(memberSigns.get(successor)!);
  const additionEllipsis = connective.kind === "sequence" && additionSequenceFragment(memberSigns.get(successor)!);
  const repeatChoice = connective.kind === "alternative" && !connective.implicit && !condition &&
    immediateMeasuredAntecedent(predecessor.synsem) && repeatChoiceOperand(memberSigns.get(successor)!);
  // The branch supplies an Action, not a second administration head.
  // Its direct nominal can still fill the Amount slot of that Repeat.
  if (repeatChoice) {
    const sign = memberSigns.get(successor)!, frame = successor.synsem.valence.instructionActions![0];
    const time = selectedPrnRepeatTime(frame);
    const measured = time && selectedRepeatAmount(frame, sign, context.deps, time);
    if (measured) successor = changedMember(successor, publishSelectedActionOccurrences(
      successor.synsem, successor.synsem.head.method, [measured]));
  }
  // A complete procedure is an independent instruction in either
  // position. Only an elliptical Event can obtain its head from its peer.
  const procedureChoice = connective.kind === "alternative" && !connective.implicit && !condition &&
    durationProcedure(successor.synsem);
  if (procedureChoice) {
    if (!measuredAdministrationOwner(predecessor.synsem)) return undefined;
    const selected = selectedProcedureAlternative(memberSigns.get(successor)!, memberSigns.get(predecessor)!,
      predecessor.synsem, successor.sourceRange.end, context.deps);
    if (!selected) return undefined;
    successor = changedMember(successor, selected);
  }
  const instructionChoice = repeatChoice || !!procedureChoice || preparationChoice;
  const eventEllipsis = !instructionChoice && !successor.synsem.head.dose && !successor.synsem.head.method;
  // An elliptical alternative with its own weekday can reuse the same
  // measured preparation and selected consumer. Keep the alternative
  // marker and its branch-local time, as for an excluded weekday.
  const calendarBinding = predecessor.synsem.head.dose?.actionBinding;
  const weekdayPair = eventEllipsis && (connective.kind === "coordination" ||
    timeAlternative && (predecessor.synsem.cont.clinicalAdjunct?.excludedWeekdays?.length ||
      calendarBinding?.preparation && calendarBinding.administration && successor.synsem.head.schedule?.dayOfWeek?.length &&
      predecessor.synsem.head.schedule?.dayOfWeek?.length)) &&
    pairedWeekdayPositions(predecessor.synsem, successor.synsem);
  // A second bare weekday can select the same measured administration
  // and its Time. Both actual day daughters must flank the overt choice.
  const weekday = timeAlternative && eventEllipsis && !connective.implicit &&
    predecessor.synsem.head.dose?.unit && !calendarBinding?.preparation &&
    !successor.synsem.valence.instructionActions?.length && !successor.synsem.valence.prn &&
    !hasScheduleKeys(successor.synsem.head.schedule, CONTINUATION_TIME) &&
    scheduledWeekday(predecessor.synsem);
  const nextDay = weekday && scheduledWeekday(successor.synsem);
  const weekdayChoice = weekday && nextDay && weekday.end <= connective.sourceRange.start &&
    connective.sourceRange.end <= nextDay.start;
  // A withholding target requires a recipient. An unheaded position
  // must first acquire its Amount and Action through coordination.
  if (weekdayPair && (successor.synsem.cont.clinicalAdjunct?.conditionTarget ||
      successor.synsem.valence.instructionWithholding?.length)) return undefined;
  const sequential = connective.kind === "sequence";
  const latestSuccessorSign = memberSigns.get(successor)!;
  // A sequence can continue either a measured dose or a complete undosed
  // administration. Inherit its selected head/target without inventing Amount;
  // the successor's authored cadence and Course remain local to the new phase.
  // A cadence or PRN has no independent Action. It can reuse the
  // measured head only through the Amount that selected that Action.
  // Unmeasured procedures have their own argument and scope requirements.
  const alternativeBinding = predecessor.synsem.head.dose?.actionBinding;
  const alternativeSlot = timeAlternative && !!alternativeBinding && !alternativeBinding.preparation && alternativeTiming(latestSuccessorSign);
  const positionEllipsis = eventEllipsis && sequential && !condition && connector && !connective.implicit &&
    boundedEventSuccessor(predecessor, latestSuccessorSign) &&
    !a.members.some(other => other !== predecessor && other.phase === predecessor.phase);
  const cadenceEllipsis = (sequential && cadenceFragment(latestSuccessorSign) || positionEllipsis || alternativeSlot) &&
    Boolean(predecessor.synsem.head.dose || administration(memberSigns.get(predecessor)!));
  let alternativeEvent = false;
  if (connective.kind === "alternative" && eventFragment(latestSuccessorSign)) {
    const evSels = successor.synsem.cont.eventSelections;
    if (evSels?.length) {
      alternativeEvent = true;
      for (let i = 0; i < evSels.length; i++) if (!evSels[i].timing) { alternativeEvent = false; break; }
    }
  }
  // Two independently timed Sites can share the compatible Method and
  // any measured dose. Their local schedules and the connective remain
  // independent. A bare delayed recipient still needs the opposite side.
  const recipientSource = predecessor.synsem, previousSite = recipientSource.valence.site, nextSite = successor.synsem.valence.site;
  const recipientEllipsis = eventEllipsis && previousSite && nextSite &&
    hasSiteCode(previousSite) && hasSiteCode(nextSite) &&
    administrationHeadCompatible(successor.synsem, recipientSource) && (
      !condition && connector && recipientSource.head.method && timedRecipientFragment(latestSuccessorSign) &&
      hasRecurringTiming(recipientSource.head.schedule) &&
      (!nextSite.routeHint || nextSite.routeHint === (recipientSource.head.route?.code ?? previousSite.routeHint ?? recipientSource.head.method.defaultRoute)) ||
      sequential && recipientFragment(latestSuccessorSign) && disjointBodySiteSelections(previousSite, nextSite, "ellipsis") &&
      Boolean(selectedRecipientDelay(predecessor, connective, context)));
  if (eventEllipsis && !weekdayPair && !weekdayChoice && !elapsedEllipsis && !prnEllipsis && !additionEllipsis && !cadenceEllipsis && !alternativeEvent && !recipientEllipsis && !separateEventOffsets(predecessor, successor) &&
      !(connective.kind === "alternative" && clockFragment(latestSuccessorSign))) return undefined;
  const separate = !!intervalRepeat || pauseBoundary || sequential && !clockSequenceWithinPhase(predecessor, successor) ||
    connective.kind === "independent";
  const phaseOffset = predecessor.phase + (separate ? 1 : 0);
  let rightMembers = new Array<HpsgUtteranceMember>(b.members.length);
  for (let index = 0; index < b.members.length; index++) {
    const selected = index === 0 ? successor : b.members[index];
    rightMembers[index] = changedMember(selected, selected.synsem, undefined, selected.phase + phaseOffset);
  }
  const sharedCivilPhase = civilPhase ? selectedRelativePhaseInterval(civilPhase.synsem)
    : !separate && connective.kind === "coordination" && !condition
      ? selectedRelativePhaseInterval(predecessor.synsem) : undefined;
  if (sharedCivilPhase) {
    const origin = civilPhase ? "treatment-start" : sharedCivilPhase.daughter.phaseOrigin!;
    for (let index = 0; index < rightMembers.length; index++) {
      if (rightMembers[index].phase !== phaseOffset || rightMembers[index].choice) continue;
      // Every later recipient must have an actual coordinating edge in this phase.
      if (index > 0 && !b.links.some(edge => edge.to === index && edge.kind === "coordination" &&
          !edge.phaseBoundary && b.members[edge.from].phase === b.members[0].phase)) continue;
      rightMembers[index] = bindCivilPhaseInterval(rightMembers[index], sharedCivilPhase, origin);
    }
  }
  // A cadence-only successor can select the preceding administration
  // method. A rate alone supplies no Amount for this new phase. An
  // explicit dose with a derived rate ratio still supplies its Amount.
  const rateCadence = cadenceEllipsis && !prnEllipsis &&
    predecessor.synsem.head.dose?.clinicalQuantity?.representation === "rate-quantity";
  // Keep the shifted temporal daughter before generic head ellipsis.
  // Weekday coordination supplies the shared head from the Action with
  // only the arguments selected by that position.
  const weekdaySuccessor = rightMembers[0];
  // Head ellipsis is licensed by these actual connected clauses. The authored
  // Amount and Time remain the right daughter's values.
  for (let index = 0; index < rightMembers.length; index++) {
    const antecedent = index ? rightMembers[index - 1] : predecessor;
    if (instructionChoice && index === 0) continue;
    rightMembers[index] = (additionEllipsis || rateCadence) && index === 0
      ? selectSequenceAmount(rightMembers[index], [], predecessor)
      : alternativeSlot && index === 0 && rightMembers[index].synsem.valence.instructionCondition
      ? selectSequenceAmount(rightMembers[index], [predecessor], predecessor)
      : prnEllipsis && index === 0
      ? selectSequenceAmount(rightMembers[index], a.members.filter(item => item.phase === predecessor.phase), predecessor)
      : inheritHead(rightMembers[index], antecedent, eventEllipsis && index === 0);
    // A leading elapsed complement awaiting a head must be discharged
    // by this actual antecedent. It cannot default to a course instead.
    const recipient = rightMembers[index].synsem;
    if (recipient.head.schedule?.duration !== undefined && openElapsedComplement(recipient)) return undefined;
    if (index === 0 && weekdayChoice) {
      // Two weekday alternatives inherit one complete Time, never just
      // the count of an unresolved coordinated Event on that same Action.
      if (!cadenceDomainClosed(antecedent) && antecedent.synsem.cont.eventSelections?.some(event =>
          event.owner === calendarBinding?.frame && event.coordination === "conjunction" &&
          event.representation === "instruction" && !event.timing &&
          event.daughters.every(d => d.nominal.kind === "event" &&
            d.nominal.argument?.role === AdviceArgumentRole.Time))) return undefined;
      const selected = shareAlternativeTime(rightMembers[index], antecedent, context, undefined, true);
      const cadence = shareSchedule(selected, antecedent, CADENCE, context);
      const timed = shareSchedule(cadence, antecedent, CONTINUATION_TIME, context);
      // A Course closed before the first Calendar restricts their common
      // administration. A Course within either branch remains local.
      rightMembers[index] = antecedent.synsem.valence.temporal?.durations?.some(d =>
        d.kind === "duration" && !d.selectedScope && d.sourceRange.end <= weekday.start)
        ? shareSchedule(timed, antecedent, COURSE, context) : timed;
    } else if (eventEllipsis && index === 0 && connective.kind === "alternative" && !weekdayPair)
      rightMembers[index] = shareAlternativeTime(rightMembers[index], antecedent, context, undefined, alternativeSlot);
  }
  if (alternativeSlot && rightMembers[0].synsem.valence.prn?.enabled) {
    // An empty PRN slot can still depend on the fronted indication
    // selected by this very Action. Reuse the predicate daughter and
    // ordinary adjunct composition, leaving a local reason independent.
    const prn = rightMembers[0].synsem.valence.prn;
    const guard = measuredIndication(predecessor.synsem);
    if (guard && guard.sourceEnd <= guard.targetStart && !prn.reasonText && !prn.reasons?.length &&
        !prn.lookupRequest && !rightMembers[0].synsem.valence.instructionConditionAntecedents?.length) {
      const indication = selectedConditionPredicateSign(guard);
      if (!indication) return undefined;
      const recipient = rightMembers[0];
      const selected = composeSharedAdjunct(memberSigns.get(recipient)!, indication, context, "right");
      if (!selected || !closed(selected)) return undefined;
      rightMembers[0] = changedMember(recipient, selected.synsem, selected);
    }
  }
  if (eventEllipsis && (connective.kind === "coordination" || weekdayPair) && connector) {
    if (!preparedUseEventEllipsisCompatible(predecessor, rightMembers[0], connector)) return undefined;
    if (weekdayPair) {
      // A provisional argument spanning a trailing weekday list must
      // take that complete list before it can be assigned to one position.
      const owner = predecessor.synsem.head.dose?.actionBinding;
      if (owner && (owner.administration ?? owner.frame).args.some(a =>
          (a.role === AdviceArgumentRole.Time || a.role === AdviceArgumentRole.Activity) &&
          a.span && successor.sourceRange.start <= a.span.start && a.span.start < successor.sourceRange.end &&
          a.span.end > successor.sourceRange.end)) return undefined;
    }
    const completed = weekdayPair
      ? completeWeekdayPositions(predecessor, weekdaySuccessor, context)
      : completeConjunctiveEventHeads(predecessor, rightMembers[0], connector, context);
    if (completed) { predecessor = completed.left; rightMembers[0] = completed.right; }
  }
  const leftMembers = a.members.slice();
  leftMembers[leftMembers.length - 1] = predecessor;
  // Leave a possible ordinary day open until both daughters have all
  // their adjuncts. A late boundary still closes the Clock at utterance end.
  if (sequential && separate && hasAnchors(successor.synsem.head.schedule) &&
      !orderedClockAndDaypart(predecessor, successor)) {
    const count = orderedPointCount(predecessor, successor);
    if (count !== undefined)
      leftMembers[leftMembers.length - 1] = selectOrderedPoints(predecessor, count, connective, context);
  }
  let cadenceDonor: number | undefined;
  if (!separate && connective.kind !== "independent") {
    // The connected daughter may contain later phases; its trailing schedule
    // can share backward only from this conjunction's own phase.
    let donorIndex = rightMembers.length - 1;
    while (rightMembers[donorIndex].phase !== phaseOffset) donorIndex--;
    const donor = rightMembers[donorIndex];
    const tokenIndices = collectTokenIndicesInRange(context.tokens, connective.sourceRange.start, connective.sourceRange.end);
    const courseProof = { rule: "hpsg.cx.coordination.trailing-shared-course-duration", tokenIndices };
    for (let index = 0; index < leftMembers.length; index++) {
      if (leftMembers[index].phase !== predecessor.phase) continue;
      if (index === leftMembers.length - 1 && !donorIndex && connective.kind === "coordination" &&
          connective.implicit && donor.synsem.head.schedule && preparationBeforeDose(leftMembers[index], donor)) continue;
      // A local procedure does not share a Dose domain with the
      // alternative administration. Its Course remains local.
      if (preparationChoice || connective.kind === "alternative" &&
          (durationProcedure(leftMembers[index].synsem) || timedRepeatProcedure(leftMembers[index].synsem))) continue;
      leftMembers[index] = shareSchedule(leftMembers[index], donor, COURSE, context, courseProof);
    }
    // The selected calendar predicate already closes the preceding day domain;
    // this newly bound Amount and its own Clock keep a later cadence local.
    // A Repeat alternative can select a following cadence for its
    // own predicate, even when both branches omit their Method.
    if (!condition && !alternativeSlot && !calendarAmountEllipsis && !instructionChoice && sharedCadenceHead(predecessor, donor) &&
        !(connective.kind === "alternative" && indicationBetweenAmounts(predecessor, rightMembers[0])))
      cadenceDonor = donorIndex;
    // Only the actual cadence daughter licenses this fronted shared scope.
    // A course origin before the Amount is not a fronted cadence.
    const headStart = predecessor.synsem.head.method?.sourceRange?.start ?? doseSource(memberSigns.get(predecessor)!)?.start;
    if (headStart !== undefined) {
      const recRanges = predecessor.synsem.valence.temporal?.recurrenceRanges;
      let hasFrontedRec = false;
      if (recRanges) {
        for (let i = 0; i < recRanges.length; i++) if (recRanges[i].end <= headStart) { hasFrontedRec = true; break; }
      }
      if (hasFrontedRec) {
        for (let index = 0; index < rightMembers.length; index++)
          if (rightMembers[index].phase === phaseOffset)
            rightMembers[index] = shareSchedule(rightMembers[index], predecessor, CADENCE, context);
      }
    }
  }
  const predecessorIndex = leftMembers.length - 1;
  if (eventEllipsis && connective.kind === "coordination") {
    const doseRange = doseSource(memberSigns.get(predecessor)!) ?? predecessor.sourceRange;
    const group = predecessor.administrationGroup ?? `administration-${doseRange.start}-${doseRange.end}`;
    leftMembers[predecessorIndex] = withGroup(leftMembers[predecessorIndex], group);
    rightMembers[0] = withGroup(shareSchedule(rightMembers[0], predecessor, CADENCE, context), group);
    const donor = rightMembers[0], priorSchedule = predecessor.synsem.head.schedule;
    const allowance = sharedAllowance(donor, group,
      priorSchedule?.count === undefined && priorSchedule?.countMax === undefined, predecessor.allowance);
    for (let index = 0; index < leftMembers.length; index++) if (leftMembers[index].administrationGroup === group) {
      // A predicate following the coordination targets the full phrase
      // of the shared Action. Each member still owns its local schedule.
      if (weekdayPair) {
        const whole = memberSigns.get(donor)!;
        if (whole.span.start <= memberSigns.get(leftMembers[index])!.span.start)
          leftMembers[index] = changedMember(leftMembers[index], leftMembers[index].synsem, whole);
      }
      if (!weekdayPair) leftMembers[index] = shareCalendar(leftMembers[index], donor, context);
      if (allowance) leftMembers[index] = selectAllowance(leftMembers[index], donor, allowance);
    }
    if (allowance) rightMembers[0] = selectAllowance(rightMembers[0], donor, allowance);
  }
  const operation = sequential && !additionEllipsis ? successor.synsem.cont.regimenAdjustment : undefined;
  if (operation) {
    rightMembers = applyJoinRegimenAdjustment(a, predecessor, leftMembers, rightMembers, operation, phaseOffset, context);
  }
  const offset = leftMembers.length;
  const link: HpsgUtteranceLink = Object.assign({}, connective, { from: predecessorIndex, to: offset });
  // Order the selected administration endpoints only. The connective
  // still governs the syntactic scope of an adjoining alternative.
  if (intervalRepeat) link.kind = "sequence";
  if (condition) link.condition = condition;
  if (separate) link.phaseBoundary = true;
  if (prnEllipsis) link.prnAmountEllipsis = true;
  if (cadenceDonor !== undefined) link.cadenceDonor = offset + cadenceDonor;
  if (recipientDomain) link.recipientDomain = recipientDomain;
  if (connector) connectiveSigns.set(link, connector);
  let continuedAlternative: HpsgUtteranceAdjunct | undefined;
  if (a.adjuncts) {
    const lastIdx = a.members.length - 1;
    for (let i = 0; i < a.adjuncts.length; i++) {
      if (a.adjuncts[i].alternativeGroup && a.adjuncts[i].to === lastIdx) { continuedAlternative = a.adjuncts[i]; break; }
    }
  }
  let alternativeScope: HpsgUtteranceAdjunct | undefined;
  if (connective.kind === "alternative") {
    let flatLeft = !condition && a.kind === "alternative";
    if (flatLeft) {
      for (let i = 0; i < a.members.length; i++) if (!a.members[i].choice) { flatLeft = false; break; }
    }
    const groupId = condition ? "choice-" + condition.sourceStart
      : continuedAlternative?.alternativeGroup ?? (flatLeft ? a.members[0].choice!.groupId : "choice-" + connective.sourceRange.start);
    const leftBranch = "branch-" + (condition?.antecedent?.targetStart ?? a.members[0].sourceRange.start);
    const rightBranch = "branch-" + successor.sourceRange.start;
    const flattenLeft = flatLeft || Boolean(continuedAlternative);
    for (let index = 0; index < leftMembers.length; index++) {
      if (condition && !ownsAntecedent(leftMembers[index], condition) ||
          !condition && continuedAlternative && leftMembers[index].choice?.groupId !== groupId) continue;
      if (!concurrentWithholding)
        leftMembers[index] = makeBranchMember(leftMembers[index], flattenLeft, groupId, leftBranch);
    }
    const end = condition ? alternateDomainEnd(b) : b.members.length - 1;
    const flattenRight = b.kind === "alternative";
    for (let index = 0; index <= end; index++) {
      if (!concurrentWithholding)
        rightMembers[index] = makeBranchMember(rightMembers[index], flattenRight, groupId, rightBranch);
    }
    if (condition) {
      const predicate = selectedAlternativeMarker(connector!, condition);
      for (let index = 0; index <= end; index++) {
        const selected = scopeAlternativeMember(rightMembers[index], predicate, context);
        if (!selected) return undefined;
        rightMembers[index] = selected;
      }
      alternativeScope = { synsem: predicate.synsem, sourceRange: connective.sourceRange,
        from: offset, to: offset + end, ...(!concurrentWithholding ? { alternativeGroup: groupId } : {}) };
      utteranceAdjunctSigns.set(alternativeScope, predicate);
    }
  }
  const members = leftMembers.concat(rightMembers);
  const links = new Array<HpsgUtteranceLink>(a.links.length + 1 + b.links.length);
  for (let i = 0; i < a.links.length; i++) links[i] = a.links[i];
  links[a.links.length] = link;
  for (let i = 0; i < b.links.length; i++) {
    const edge = b.links[i];
    links[a.links.length + 1 + i] = movedLink(edge, edge.from + offset, edge.to + offset,
      edge.cadenceDonor === undefined ? undefined : edge.cadenceDonor + offset);
  }
  const adjuncts: HpsgUtteranceAdjunct[] = [];
  if (a.adjuncts) {
    let firstBIndepFrom: number | undefined;
    for (let i = 0; i < b.links.length; i++) {
      if (b.links[i].kind === "independent") { firstBIndepFrom = b.links[i].from; break; }
    }
    for (let i = 0; i < a.adjuncts.length; i++) {
      const scope = a.adjuncts[i];
      const predicate = scope.synsem.valence.instructionCondition, antecedent = condition?.antecedent;
      // The actual alternative closes this predicate's primary domain. Other
      // independently selected shared adjuncts retain their existing scope.
      const closesAntecedent = predicate && antecedent &&
        predicate.predicate === antecedent.predicate && predicate.sourceStart === antecedent.sourceStart;
      // Closing the selected calendar here omits the ordinary
      // extension deductions. A registered provider must still
      // observe each of those unifications in its original order.
      const localCalendar = !scope.boundaryPending && link.kind === "sequence" && link.phaseBoundary && !link.implicit &&
        !link.condition && !link.prnAmountEllipsis && link.cadenceDonor === undefined && !scope.alternativeGroup &&
        scope.to === a.members.length - 1 && scope.sourceRange.end <= link.sourceRange.start &&
        closesMeasuredCalendar(scope, leftMembers, successor, link) &&
        canPlanNativeUnification(context.deps) && nativeDependencyOptions(context);
      const continues = !localCalendar && !scope.boundaryPending && (scope.alternativeGroup
        ? connective.kind === "coordination" || connective.kind === "alternative" && !condition
        : connective.kind !== "independent" && !closesAntecedent);
      const end = continues && scope.to === a.members.length - 1
        ? offset + (scope.alternativeGroup ? alternateDomainEnd(b)
          : firstBIndepFrom ?? b.members.length - 1) : scope.to;
      const selected = extendSelectedScope(members, scope, scope.from, end, context);
      if (!selected) return undefined;
      adjuncts.push(selected);
    }
  }
  if (b.adjuncts) {
    for (let i = 0; i < b.adjuncts.length; i++) {
      const original = b.adjuncts[i];
      const scope = movedScope(original, original.from + offset, original.to + offset);
      let start = scope.from;
      const pairedSite = !original.alternativeGroup && !original.boundaryPending && original.from === 0 &&
        pairedConditionalSite(utteranceAdjunctSigns.get(original)!);
      // A completed procedure at a different Site has its own
      // calendar. Keep its bound weekday adjunct on this phase.
      const priorSite = predecessor.synsem.valence.site, nextSite = successor.synsem.valence.site;
      const local = original.from === 0 && separate && connective.kind === "sequence" && !connective.implicit &&
        priorSite?.coding?.code && nextSite?.coding?.code && !codingEquivalent(priorSite.coding, nextSite.coding) &&
        predecessor.synsem.head.method?.applicationVerb && priorSite.actionOwner &&
        selectedActionOwnsMethod(priorSite.actionOwner, predecessor.synsem.head.method) &&
        ownsProcedureWeekdays(successor.synsem, original) &&
        canPlanNativeUnification(context.deps) && nativeDependencyOptions(context);
      if (!local && !original.alternativeGroup && !frontedConditionScope(original, b.members[original.from]) &&
          (connective.kind !== "independent" || pairedSite && connective.implicit) &&
          (!original.boundaryPending || !separate) && original.from === 0) {
        if (original.boundaryPending) {
          start = -1;
          for (let j = 0; j < a.members.length; j++) if (a.members[j].phase === predecessor.phase) { start = j; break; }
        } else {
          start = 0;
        }
        for (let j = 0; j < a.links.length; j++) {
          const edge = a.links[j];
          if (edge.kind === "independent" && !(pairedSite && edge.implicit) && edge.to > start) start = edge.to;
        }
      }
      const selected = extendSelectedScope(members, scope, start, scope.to, context);
      if (!selected) return undefined;
      adjuncts.push(selected);
    }
  }
  if (alternativeScope) adjuncts.push(alternativeScope);
  return adjuncts.length ? { kind: connective.kind, members, links, adjuncts } : { kind: connective.kind, members, links };
}
function scheduleAdjunct(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return Boolean(s.head.schedule) && !s.head.method && !s.head.dose && !s.valence.site &&
    !s.valence.instructionActions?.length && !s.cont.clinicalAdjunct && closed(sign);
}
/** The selected continuation head and its actual Duration share a course.
 * The canonical action identity also admits caller-registered surface forms. */
function continuationCourseAdjunct(sign: HpsgSign): boolean {
  const s = sign.synsem, schedule = s.head.schedule, actions = s.valence.instructionActions;
  if (s.head.method || s.head.dose || s.valence.site ||
      schedule?.duration === undefined || !schedule.durationUnit || actions?.length !== 1) return false;
  const frame = actions[0];
  if (frame.predicate.lemma !== "continue-treatment" || frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.args.some(argument => argument.role !== AdviceArgumentRole.Duration) || !closed(sign)) return false;
  const closure = selectedDirectiveClosure(sign);
  if (!closure.closed || !closure.heads.some(head => selectedActionOrigin(head.frame) === selectedActionOrigin(frame))) return false;
  return frame.args.some(argument => argument.span && argument.quantity && argument.quantity.value === schedule.duration &&
    argument.quantity.unit === schedule.durationUnit && s.valence.temporal?.durations?.some(duration =>
      duration.kind === "duration" && duration.sourceRange.start <= argument.span!.start &&
      argument.span!.end <= duration.sourceRange.end));
}
function negativeAdjunct(sign: HpsgSign): boolean {
  const s = sign.synsem;
  if (s.head.dose || !s.valence.instructionActions?.length) return false;
  for (const frame of s.valence.instructionActions) {
    if (frame.polarity !== AdvicePolarity.Negate) continue;
    // A selected WITHOUT body stays under its actual governing command.
    // Only an independent negative head opens shared utterance scope.
    if (s.valence.instructionDirectives?.some(directive =>
      directive.complementRelation === AdviceRelation.Without &&
      selectedActionOrigin(directive.frame) === selectedActionOrigin(frame))) continue;
    // A complete positive reference command with its own warning is a member.
    return !hasOpenInstructionDirective(s) && !(s.head.method?.doseReference && administration(sign));
  }
  return false;
}
function hasIndependentAnchors(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule?.when?.length || schedule?.timeOfDay?.length || schedule?.activityTiming?.length ||
    schedule?.dayOfWeek?.length || schedule?.dayOfMonth?.length || schedule?.calendarEvents?.length);
}
function hasAnchors(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule?.eventAlternatives?.length) || hasIndependentAnchors(schedule);
}
/** An additional position can extend a coordinated administration whose
 * only prior position is the same selected Event choice on every member.
 * Equal clock values from separately authored Events do not license this. */
function extendsSharedEventChoice(sign: HpsgSign, phrase: HpsgUtterance, phase: number): boolean {
  const incoming = sign.synsem.head.schedule;
  if (!incoming || !(incoming.when?.length || incoming.timeOfDay?.length) ||
      incoming.eventAlternatives?.length || incoming.timingReference || phrase.pending) return false;
  const edge = phrase.members[phrase.members.length - 1];
  const alternatives = edge.synsem.head.schedule?.eventAlternatives;
  if (!alternatives?.length || edge.phase !== phase) return false;
  const event = edge.synsem.cont.eventSelections?.find(value => value.representation === "schedule" &&
    value.timing?.schedule.eventAlternatives === alternatives);
  if (!event || event.source.end > sourceRange(sign).start) return false;
  let count = 0;
  for (const member of phrase.members) {
    if (member.phase !== phase) continue;
    const synsem = member.synsem, schedule = synsem.head.schedule;
    if (!synsem.head.dose || member.choice || schedule?.eventAlternatives !== alternatives ||
        hasIndependentAnchors(schedule) ||
        (synsem.cont.eventSelections?.indexOf(event) ?? -1) < 0) return false;
    count++;
  }
  if (count < 2) return false;
  for (const link of phrase.links)
    if (phrase.members[link.from].phase === phase && phrase.members[link.to].phase === phase &&
        (link.kind !== "coordination" || link.phaseBoundary)) return false;
  return true;
}
/** A fronted procedure can qualify an entire measured choice. The
 * choice must repeat one actual Action and Amount. Its own local
 * Site and optional Manner stay with the
 * procedure. A timed or separately measured head remains independent. */
export function untimedProcedureStep(step: AdviceFrame): boolean {
  const site = step.args[0];
  return step.force === AdviceForce.Sequence && !step.polarity && !step.modality &&
    step.predicate.semanticClass !== "administration" && site?.role === AdviceArgumentRole.Site &&
    !site.relation && !!site.span && site.span.end === selectedActionOrigin(step).span.end &&
    !!(site.conceptId || site.coding?.code) && (step.args.length === 1 && site.span.end === step.span.end ||
      step.args.length === 2 && step.args[1].role === AdviceArgumentRole.Manner &&
      step.args[1].span?.end === step.span.end && ownsProcedureIndication(step, step.args[1]));
}

function preparationForChoice(sign: HpsgSign, value: HpsgUtterance): boolean {
  const first = value.members[0], choice = first.choice;
  if (!choice || choice.nested || value.pending || value.mealPattern || sign.span.start || sign.warnings?.length) return false;
  const { head, valence: v, cont, nonlocal } = sign.synsem, steps = v.instructionActions, markers = cont.instructionRelationMarkers;
  if (head.dose || head.schedule || head.route || v.prn || v.instructionCondition || v.instructionReferences ||
      cont.condition || cont.guard || nonlocal?.scopeRequirements?.length ||
      steps?.length !== 1 || markers?.length !== 1 || !markers[0].implicit || markers[0].kind !== AdviceRelation.Then ||
      v.site?.actionOwner !== steps[0] || !untimedProcedureStep(steps[0]) ||
      steps[0].span.end > markers[0].sourceRange.start || markers[0].sourceRange.end > first.sourceRange.start) return false;
  const donor = first.synsem.head.dose?.actionBinding;
  if (!donor || donor.preparation) return false;
  const origin = selectedActionOrigin(donor.administration ?? donor.frame);
  let other = false;
  for (const member of value.members) {
    const s = member.synsem, binding = s.head.dose?.actionBinding;
    if (member.phase !== first.phase || member.allowance || member.choice?.groupId !== choice.groupId ||
        member.choice.nested || !binding || binding.preparation || binding.argument !== donor.argument ||
        selectedActionOrigin(binding.administration ?? binding.frame) !== origin ||
        !s.head.method || !selectedActionOwnsMethod(origin, s.head.method) || !s.head.schedule?.dayOfWeek?.length ||
        s.valence.site || s.valence.prn || s.valence.instructionCondition || s.cont.condition || s.cont.guard) return false;
    if (member.choice.branchId !== choice.branchId) other = true;
  }
  return other;
}

function sharedAdjunct(sign: HpsgSign, phrase: HpsgUtterance, phase: number): boolean {
  const s = sign.synsem;
  if (s.head.schedule?.timingReference === "previous-weekday-complement") return false;
  if (scheduleAdjunct(sign) || s.valence.temporal?.clocks?.some(clock => clock.selectedScope === "administration"))
    return !hasAnchors(s.head.schedule) ||
    phrase.members.every(item => item.phase !== phase || !hasAnchors(item.synsem.head.schedule)) ||
    extendsSharedEventChoice(sign, phrase, phase);
  return Boolean(s.valence.instructionCondition?.predicate) || negativeAdjunct(sign) || closed(sign) && !s.head.method && !s.head.dose && Boolean(s.valence.prn) || closed(sign) &&
    Boolean(s.cont.clinicalAdjunct || s.cont.scopedAdministrations?.length) && !s.head.dose && !s.head.method;
}
/** A local Event belongs to the selected Dose Action or to an
 * independently measured conjunct with an inherited Method. Borrowing
 * the Method does not transfer that conjunct's own Event to its donor. */
function selectedDoseEventBetween(member: HpsgUtteranceMember, from: number, to: number): boolean {
  const { head, valence, cont } = member.synsem;
  const owner = head.dose?.actionBinding?.frame;
  const actions = valence.instructionActions;
  if (!owner && head.dose && !head.dose.defaulted && head.dose.attachmentClass !== "procedure" &&
      head.method?.headClass === "administration" && head.method.sourceRange &&
      head.method.sourceRange.end <= member.sourceRange.start && !actions?.length) {
    const temporal = valence.temporal;
    const amount = temporal?.doseRanges?.length === 1 ? temporal.doseRanges[0] : undefined;
    if (amount && member.sourceRange.start <= amount.start && amount.end === from) {
      for (const event of cont.eventSelections ?? []) {
        if (event.owner || event.representation !== "schedule" || !event.timing ||
            event.timing.schedule !== head.schedule || event.source.start < from ||
            event.source.end > member.sourceRange.end || event.source.end > to) continue;
        const anchors = temporal?.eventAnchors;
        if (anchors && event.timing.anchors?.some(anchor => anchors.indexOf(anchor) >= 0)) return true;
      }
    }
  }
  if (!owner || !actions || actions.indexOf(owner) < 0) return false;
  for (const event of member.synsem.cont.eventSelections ?? []) {
    const head = event.administration?.head;
    if (event.representation !== "schedule" || !event.timing?.schedule || event.owner !== owner ||
        !head || head.start !== owner.span.start) continue;
    if (head.end !== owner.span.end) {
      // After coordination narrows the Action, the selected Time can
      // still be its exact argument while the original head spans both
      // conjuncts. Source overlap alone cannot establish that ownership.
      if (head.end < owner.span.end || owner.span.end !== member.sourceRange.end ||
          event.source.end > owner.span.end || !event.timing.arguments.length ||
          !event.timing.arguments.every(arg => owner.args.indexOf(arg) >= 0)) continue;
    }
    if (from <= event.source.start && event.source.end <= to) return true;
  }
  return false;
}
/** A warning selected after the preceding administration is an independent
 * directive. An exact Clock bound to its next conjunct cannot also supply
 * an unowned administration time through that warning. */
function clockCrossesWarning(prior: HpsgSynsem, current: HpsgSynsem, clock: HpsgClockDaughter): boolean {
  const directives = prior.valence.instructionDirectives, actions = prior.valence.instructionActions;
  const warning = directives?.[directives.length - 1];
  if (!warning?.explicit || !warning.safetyScopeTarget || warning.frame.force !== AdviceForce.Warning ||
      !actions || actions[actions.length - 1] !== warning.frame || !prior.head.method ||
      !current.head.method || !clock.arguments?.length || clock.relation || clock.values.length !== 1) return false;
  const earlier = selectedMethodAction(actions, prior.head.method);
  if (!earlier || earlier === warning.frame || earlier.polarity === AdvicePolarity.Negate) return false;
  const local = current.valence.temporal?.clocks?.find(c => c.arguments === clock.arguments && c.values === clock.values);
  if (!local?.owner || local.selectedScope !== "administration" || local.owner.polarity === AdvicePolarity.Negate ||
      !current.valence.instructionActions || current.valence.instructionActions.indexOf(local.owner) < 0 ||
      !selectedActionOwnsMethod(local.owner, current.head.method))
    return false;
  return !!prior.valence.temporal?.clocks?.some(c => !c.owner && c.selectedScope === "administration" &&
    c.arguments === clock.arguments && c.values === clock.values);
}
/** An unmarked postposed modifier closes its selected administration.
 * Actual local recurrence, Clock or owned Event daughters distinguish two
 * measured recipients; borrowed timing does not establish another local scope. */
function postposedAdjunctHasLocalTiming(
  prior: HpsgUtteranceMember, adjacent: HpsgUtteranceMember, adjunct: HpsgSign, context: HpsgClauseContext
): boolean {
  // The same boundary applies when a trailing Time is combined
  // after the choice rather than inside its administration daughter.
  if (prior.choice && prior.choice.groupId === adjacent.choice?.groupId &&
      prior.choice.branchId !== adjacent.choice.branchId && measuredAdministrationOwner(adjacent.synsem)) {
    if (adjunct.synsem.head.schedule && (durationProcedure(prior.synsem) ||
        prior.synsem.valence.instructionActions?.length === 1 &&
        elapsedRepeatHead(prior.synsem.valence.instructionActions[0]))) return true;
    if ((adjunct.synsem.head.schedule || adjunct.synsem.valence.prn?.enabled ||
         adjunct.synsem.valence.instructionCondition?.predicate) && timedRepeatProcedure(prior.synsem)) return true;
  }
  if (successorOwnsCourse(prior.synsem, adjacent.synsem, adjunct.synsem)) return true;
  // The Repeat branch owns its trailing predicate, delay and
  // occurrence maximum, including after its cadence has closed.
  if (prior.choice && adjacent.choice && (selectedOccurrenceCount(adjunct) || adjunct.synsem.valence.relativeInterval ||
      adjunct.synsem.valence.prn?.enabled || adjunct.synsem.valence.instructionCondition?.prnReading) &&
      immediateMeasuredAntecedent(prior.synsem) && repeatChoiceOperand(memberSigns.get(adjacent)!)) return true;
  const predicate = adjunct.synsem.valence.instructionCondition;
  // An indication may be selected directly or by a conditional daughter.
  // Its own time adjunct cannot reopen a preceding independent cadence.
  const prn = adjunct.synsem.valence.prn ?? (predicate?.clinicalGuard ? undefined : predicate?.prnReading);
  const localPrn = prn?.enabled && prn.sourceRange;
  const attachedPrn = adjacent.synsem.valence.prn;
  const localEvent = attachedPrn?.enabled && attachedPrn.sourceRange && hasAnchors(adjunct.synsem.head.schedule);
  const clinicalPredicate = predicate?.predicate && predicate.clinicalGuard && predicate.clinicalCondition;
  // The explicit repeat owns the postfix guard even when the Amount is
  // elliptical. A preposed guard still scopes over the coordination.
  if ((prn?.enabled || predicate?.predicate || adjunct.synsem.cont.clinicalAdjunct?.condition) &&
      measuredRepeat(adjacent.synsem, context.options)) return true;
  // An application with its own product and cadence can take a local
  // indication even when its nominal supplies no numeric Amount.
  const head = adjacent.synsem.head;
  if ((localPrn || clinicalPredicate) && prior.synsem.head.dose && !prior.choice && !adjacent.choice &&
      !head.dose && head.method?.headClass === "administration" && head.method.applicationVerb &&
      head.route?.productFormKey && head.route.sourceRange && head.schedule &&
      adjacent.synsem.valence.temporal?.recurrenceRanges?.some(range =>
        head.route!.sourceRange!.end <= range.start && range.end <= sourceRange(adjunct).start)) return true;
  // In an alternative between two measured administrations the first
  // local indication or Time can close its own branch. Do not distribute
  // the second branch's independent complement back over that boundary.
  const earlier = prior.synsem.valence.prn;
  const timed = earlier?.enabled && earlier.sourceRange && (hasAnchors(adjunct.synsem.head.schedule) ||
    hasScheduleKeys(adjunct.synsem.head.schedule, CADENCE));
  // The first measured point is already immediate. A relative
  // interval following a second explicit dose cannot also delay it.
  const delay = adjunct.synsem.valence.relativeInterval;
  // A selected Repeat can carry its own binding even when the
  // Immediate dose has a separate PRN. An ordinary second Amount
  // establishes the same boundary without an overt Method.
  if ((delay || localPrn) && prior.synsem.head.schedule?.when?.[0] === EventTiming.Immediate) {
    // A bare numerical reading of a selected procedure Object
    // does not license an independent administration adjunct.
    const amount = measuredRepeatBinding(adjacent.synsem)?.argument.span ??
      (!adjacent.synsem.valence.instructionActions?.length || measuredAdministrationOwner(adjacent.synsem)
        ? measuredSuccessorOfImmediate(prior.synsem, adjacent.synsem) : undefined);
    if (amount && (localPrn && amount.end <= localPrn.start ||
        delay && amount.end <= delay.sourceRange.start)) return true;
  }
  if (!timed && !localPrn && !localEvent && !clinicalPredicate) return false;
  const first = doseSource(memberSigns.get(prior)!), last = doseSource(memberSigns.get(adjacent)!);
  if (!first || !last || first.end > last.start) return false;
  if (prior.choice && (timed || localPrn) && last.end <= sourceRange(adjunct).start) {
    const other = choiceInGroup(adjacent.choice, prior.choice.groupId);
    if (other && other.branchId !== prior.choice.branchId) {
      const local = (range: TextRange) => first.end <= range.start && range.end <= last.start;
      if (indicationBetweenAmounts(prior, adjacent) ||
          localPrn && hasAnchors(prior.synsem.head.schedule) &&
            prior.synsem.head.schedule?.sourceRanges?.some(local)) return true;
    }
  }
  if (!localPrn && !localEvent && !clinicalPredicate) return false;
  const priorTemporal = prior.synsem.valence.temporal, adjacentTemporal = adjacent.synsem.valence.temporal;
  const priorRecurrence = priorTemporal?.recurrenceRanges?.some(range =>
    first.end <= range.start && range.end <= last.start);
  // PRN retains its existing recurrence ownership. A conditional predicate
  // also selects an actual independently authored administration Clock.
  if ((localPrn && last.end <= localPrn.start || clinicalPredicate && last.end <= predicate!.sourceStart) &&
      immediateMeasuredAntecedent(prior.synsem) &&
      qualifiedMeasuredDirective(memberSigns.get(adjacent)!)) return true;
  if (priorRecurrence && (localPrn && last.end <= prn.sourceRange!.start ||
      localEvent && last.end <= attachedPrn.sourceRange!.start)) return true;
  if (!clinicalPredicate) return false;
  const priorClock = priorTemporal?.clocks?.some(clock => clock.selectedScope !== "procedure" &&
    first.end <= clock.sourceRange.start && clock.sourceRange.end <= last.start);
  const adjacentRecurrence = adjacentTemporal?.recurrenceRanges?.some(range =>
    last.end <= range.start && range.end <= predicate!.sourceStart);
  const adjacentClock = adjacentTemporal?.clocks?.some(clock => clock.selectedScope !== "procedure" &&
    last.end <= clock.sourceRange.start && clock.sourceRange.end <= predicate!.sourceStart);
  const priorEvent = selectedDoseEventBetween(prior, first.end, last.start);
  const adjacentEvent = selectedDoseEventBetween(adjacent, last.end, predicate!.sourceStart);
  return Boolean((priorRecurrence || priorClock || priorEvent) &&
    (adjacentRecurrence || adjacentClock || adjacentEvent));
}
/** A closed opaque instruction already declares its administration recipient.
 * Its actual source row selects the local comma, without creating an Action. */
function frontedAdministrationInstruction(sign: HpsgSign): boolean {
  const s = sign.synsem, rows = s.valence.instructions;
  if (!closed(sign) || s.head.method || s.head.dose || s.head.schedule || s.valence.site || s.valence.prn ||
      s.valence.instructionActions?.length || s.valence.instructionCondition || s.cont.condition || s.cont.guard ||
      s.cont.clinicalAdjunct || s.cont.scopedAdministrations?.length || rows?.length !== 1) return false;
  const row = rows[0], range = sourceRange(sign);
  return row.attachment === "administration" && row.frames?.length === 0 &&
    Boolean(row.evidence?.some(evidence => evidence.lexicalCategory === "instruction" &&
      evidence.spans?.some(span => span.start === range.start && span.end === range.end)));
}
/** A selected independent head can be the whole first clause even
 * without an administration. Its own row and every selected Event must
 * already belong to this occurrence. No pending Time may migrate across
 * the delimiter to the following administration. */
function frontedInstructionHead(sign: HpsgSign): boolean {
  // This daughter supplies the left boundary itself. Inside an existing
  // clause, a preceding connective may still govern that same Action.
  return sign.span.start === 0 && independentInstructionHead(sign, false);
}
/** An independent clause needs its actual local head, full complement
 * closure and the row belonging to that same occurrence. */
function independentInstructionHead(sign: HpsgSign, warning: boolean): boolean {
  const { head, valence, cont } = sign.synsem;
  const actions = valence.instructionActions, rows = valence.instructions;
  if (actions?.length !== 1 || !rows?.length || head.dose || head.method?.headClass === "administration" ||
      head.schedule && head.schedule.attachmentClass !== "procedure" ||
      valence.prn || cont.condition || cont.guard || cont.clinicalAdjunct || cont.utterance) return false;
  const owner = actions[0];
  if (warning ? owner.force !== AdviceForce.Warning || owner.polarity !== AdvicePolarity.Negate ||
      owner.polaritySource === "shared" : owner.force !== AdviceForce.Sequence || owner.polarity) return false;
  if (owner.modality ||
      owner.span.start !== sign.tokens[0].sourceStart || owner.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !closed(sign) || !selectedDirectiveClosure(sign).closed) return false;
  for (const event of cont.eventSelections ?? [])
    if (event.owner !== owner || event.representation !== "instruction") return false;
  for (const row of rows)
    if (row.attachment === "independent" && row.frames?.length === 1 && row.frames[0] === owner) return true;
  return false;
}

/** An independent directive can own a subsequent marked warning.
 * Its own guard has already selected all of its consequents. */
function independentInstructionBody(sign: HpsgSign): boolean {
  return frontedInstructionHead(sign) || scopedSafetyInstruction(sign) && closed(sign);
}

/** A marked warning supplies its own independent scope. The preceding
 * instruction can host it without introducing a medication dose. */
function markedInstructionWarning(sign: HpsgSign): boolean {
  return sign.type === "utterance-adjunct-phrase" &&
    !!sign.synsem.cont.clinicalAdjunct?.programBoundary && negativeAdjunct(sign);
}

/** Shared eligibility for the fronted preparation daughter and its classifier. */
function completeAffirmedPreparation(sign: HpsgSign): boolean {
  const s = sign.synsem, actions = s.valence.instructionActions;
  if (!closed(sign) || s.head.dose || s.head.method || s.valence.prn || s.cont.guard || s.cont.clinicalAdjunct ||
      s.head.schedule && s.head.schedule.attachmentClass !== "procedure" || !actions?.length) return false;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if ((action.predicate.semanticClass !== "prepare" && action.predicate.semanticClass !== "prepare_device") ||
        action.polarity === AdvicePolarity.Negate ||
        action.modality || action.force === AdviceForce.Warning || action.force === AdviceForce.Caution) return false;
  }
  return true;
}

function cycleDefinition(sign: HpsgSign): boolean {
  const cycle = sign.synsem.head.schedule?.cycleDayConstraint;
  return Boolean(cycle?.dayOneEvent && cycle.cycleConcept && !cycle.days.length &&
    cycle.startDay === undefined && cycle.maxTreatmentDays === undefined);
}

/** A complete initial recurrence can govern coordinated recipients across
 * its own implicit delimiter. A cadence inside a preceding administration
 * or a wider temporal constituent does not supply this daughter. */
function initialCadence(sign: HpsgSign): boolean {
  const timing = sign.synsem.valence.temporal, ranges = timing?.recurrenceRanges;
  if (sign.span.start !== 0 || !timing?.independentCadence || !timing.independentFrequency ||
      ranges?.length !== 1 || !scheduleAdjunct(sign)) return false;
  const range = sourceRange(sign);
  return ranges[0].start === range.start && ranges[0].end === range.end;
}
/** The open dependencies already identify a shared administration head.
 * No later independent, sequential or locally timed member inherits this scope. */
function initialCadenceRecipients(value: HpsgUtterance): boolean {
  if (!value.pending || !implicitCoordinationDelimiter(connectiveSigns.get(value.pending)) ||
      !value.links.length || value.links.length + 1 !== value.members.length) return false;
  for (const link of value.links)
    if (link.kind !== "coordination" || link.implicit || link.cadenceDonor === undefined) return false;
  for (const member of value.members) {
    const head = member.synsem.head;
    if (!head.dose || head.dose.defaulted || head.dose.attachmentClass === "procedure" ||
        member.phase !== value.members[0].phase || member.choice || member.allowance ||
        !sharedCadenceHead(value.members[0], member) || !cadenceDomainClosed(member) ||
        hasScheduleKeys(head.schedule, CADENCE) || hasAnchors(head.schedule)) return false;
  }
  return true;
}
/** A complete withholding instruction may precede the dose it selects.
 * The ordinary target binder still proves agreement with that dose. */
function frontedWithholdingDirective(sign: HpsgSign): boolean {
  return Boolean((pendingConditionalTarget(sign.synsem) || localWithholdingDirective(sign, true)) &&
    closed(sign) && selectedDirectiveClosure(sign).closed);
}

function openElapsedComplement(s: HpsgSynsem): boolean {
  const temporal = s.valence.temporal;
  return Boolean(temporal?.durations?.some(d => !d.selectedScope && frontedElapsedComplement(d, temporal)));
}

/** A course or an elapsed complement of an omitted administration head
 * can occupy the same position before the delimiter of its amount. */
function frontedDuration(s: HpsgSynsem, before?: number): boolean {
  if (s.head.schedule?.duration === undefined || !s.head.schedule.durationUnit) return false;
  for (const d of s.valence.temporal?.durations ?? []) {
    if (d.kind !== "duration" || before !== undefined && d.sourceRange.end > before) continue;
    if (d.relation === AdviceRelation.For || elapsedComplement(d))
      return true;
  }
  return false;
}

function frontedPendingCalendar(sign: HpsgSign): boolean {
  return Boolean(sign.synsem.valence.instructionWithholding?.length) &&
    (terminalInstruction(sign) || frontedWithholdingDirective(sign)) && unmarkedCalendarAdjunct(sign);
}

/** A complete weekday prohibition can supply the instruction before a
 * conjunction or sequence. It does not introduce a positive first dose.
 * Other fronted adjuncts still require their own punctuation. */
function allowsFrontedPendingAdjunct(pending: NonNullable<HpsgUtterance["pending"]>, adjunct: HpsgSign): boolean {
  return pending.kind === "independent" ||
    pending.kind === "coordination" && pending.implicit === true ||
    (pending.kind === "coordination" || pending.kind === "sequence") && !pending.condition &&
      frontedPendingCalendar(adjunct);
}

function applyExtendPendingRight(
  value: HpsgUtterance, adjunct: HpsgSign, context: HpsgClauseContext, cadence: boolean, guarded: boolean
): HpsgUtterance | undefined {
  const pending = value.pending!, s = adjunct.synsem;
  if (!guarded && !allowsFrontedPendingAdjunct(pending, adjunct)) return undefined;
  const frontedInstruction = pending.kind === "coordination" && pending.implicit === true &&
    (frontedAdministrationInstruction(adjunct) || initialIndication(adjunct) &&
      !!value.members[0].synsem.head.dose && value.members[0].synsem.head.dose.attachmentClass !== "procedure") &&
    sourceRange(adjunct).end <= pending.sourceRange.start;
  // A completed independent warning retains its own selected Action before
  // the following administration; its delimiter does not extend the prohibition.
  const frontedHold = pending.kind === "independent" && pending.implicit &&
    frontedWithholdingDirective(adjunct);
  const calendarWarning = frontedPendingCalendar(adjunct);
  const frontedWarning = guarded || calendarWarning || pending.kind === "independent" &&
    (frontedHold || terminalInstruction(adjunct));
  // A fronted Course or relative interval owns its actual comma before
  // the selected administration. Neither delimiter introduces another phase.
  const interval = s.valence.relativeInterval;
  let frontedSchedule = Boolean(pending.kind === "coordination" && pending.implicit &&
    scheduleAdjunct(adjunct) && interval?.kind === "relative-interval" &&
    s.head.schedule?.relativeAdministrationInterval &&
    interval.sourceRange.end <= pending.sourceRange.start);
  const frontedInterval = frontedSchedule;
  if (cadence) frontedSchedule = true;
  // The definition supplies the origin of an already named cycle, never
  // a new recurrence. Leave coding agreement to schedule unification.
  const definition = pending.kind === "independent" && pending.implicit &&
    cycleDefinition(adjunct) && scheduleAdjunct(adjunct) &&
    value.members.every(member => member.phase !== value.members[0].phase ||
      member.synsem.head.schedule?.cycleDayConstraint?.cycleConcept);
  if (definition) frontedSchedule = true;
  const index = pending.kind === "coordination" && pending.implicit &&
    scheduleAdjunct(adjunct) && frontedTreatmentIndex(adjunct);
  if (index && index.end <= pending.sourceRange.start) frontedSchedule = true;
  if (!frontedSchedule && pending.kind === "coordination" && pending.implicit &&
      scheduleAdjunct(adjunct) && frontedDuration(s, pending.sourceRange.start)) frontedSchedule = true;
  // A complete preparation or independent initial instruction owns its
  // local procedural Time. The delimiter belongs to its actual successor.
  const connector = connectiveSigns.get(pending), prior = value.members[0], target = memberSigns.get(prior)!;
  if (!frontedSchedule && !frontedInstruction && !frontedWarning) {
    if (pending.kind !== "independent") return undefined;
    if (!completeAffirmedPreparation(adjunct)) {
      if (!frontedInstructionHead(adjunct)) return undefined;
      // A Method reading alone cannot promote a second procedure to an
      // administration. Require an actual Amount or its selected Action.
      const { head, valence } = target.synsem;
      const action = head.method && valence.instructionActions &&
        selectedMethodAction(valence.instructionActions, head.method);
      if (!head.dose && action?.predicate.semanticClass !== "administration") return undefined;
    }
  }
  if (!connector || !administration(target) || adjunct.span.end !== connector.span.start ||
      connector.span.end !== target.span.start) return undefined;
  // A selected calendar already belongs to its own prohibition. Keep
  // the following recipient intact for the actual Amount agreement.
  // The delimited prohibition already selected its own boundary.
  // It must not also introduce a relation on the adjacent Method.
  const synsem = guarded || frontedSchedule || frontedInstruction || frontedHold || calendarWarning ||
      markedInstructionWarning(adjunct)
    ? target.synsem : unifySynsem(connector.synsem, target.synsem, context.deps);
  const marked = synsem && clauseMother(connector, target, synsem, frontedWarning
    ? "hpsg.cx.utterance.fronted-warning-delimiter" : frontedInstruction
    ? "hpsg.cx.utterance.fronted-instruction-delimiter" : frontedSchedule
      ? cadence ? "hpsg.cx.utterance.fronted-cadence-delimiter"
        : frontedInterval ? "hpsg.cx.utterance.fronted-relative-interval-delimiter"
        : definition ? "hpsg.cx.utterance.fronted-cycle-definition-delimiter"
        : index ? "hpsg.cx.utterance.fronted-treatment-index-delimiter"
          : "hpsg.cx.utterance.fronted-course-delimiter" : "hpsg.cx.utterance.prepared-sentence-head");
  if (!marked) return undefined;
  const nextMembers = value.members.slice();
  nextMembers[0] = changedMember(prior, marked.synsem, marked);
  return Object.assign({}, value, { pending: undefined, members: nextMembers });
}

function applyExtendPreparedCourse(
  value: HpsgUtterance, adjunct: HpsgSign, headSide: "left" | "right", context: HpsgClauseContext
): { value: HpsgUtterance; completedCourseEdge?: HpsgSign; preparedCourse: boolean } | undefined {
  const edge = value.members.length - 1, prior = value.members[edge - 1], last = value.members[edge];
  const binding = prior?.synsem.head.dose?.actionBinding;
  if (!binding?.preparation || binding.administration || last.synsem.head.dose ||
      !last.synsem.head.method?.sourceRange || prior.phase !== last.phase) return { value, preparedCourse: false };
  let link: HpsgUtteranceLink | undefined;
  for (let i = 0; i < value.links.length; i++) {
    const l = value.links[i];
    if (l.from === edge - 1 && l.to === edge) { link = l; break; }
  }
  if (!link || link.phaseBoundary || !sharedAdjunct(adjunct, value, last.phase)) return { value, preparedCourse: false };
  const completedCourseEdge = composeSharedAdjunct(memberSigns.get(last)!, adjunct, context, headSide);
  if (!completedCourseEdge || !closed(completedCourseEdge)) return undefined;
  const adjRange = sourceRange(adjunct);
  const completed: HpsgUtteranceMember = Object.assign(
    {},
    changedMember(last, completedCourseEdge.synsem, completedCourseEdge),
    { sourceRange: { start: Math.min(last.sourceRange.start, adjRange.start), end: Math.max(last.sourceRange.end, adjRange.end) } }
  );
  memberSigns.set(completed, completedCourseEdge);
  const fused = fuseReferencedMembers(prior, completed, link, context);
  if (!fused) return { value, completedCourseEdge, preparedCourse: false };
  const links: HpsgUtteranceLink[] = [];
  for (let i = 0; i < value.links.length; i++) {
    const l = value.links[i];
    const from = l.from === edge ? edge - 1 : l.from;
    const to = l.to === edge ? edge - 1 : l.to;
    if (from === to) continue;
    const cd = l.cadenceDonor === undefined ? undefined : (l.cadenceDonor === edge ? edge - 1 : l.cadenceDonor);
    links.push(movedLink(l, from, to, cd));
  }
  let adjuncts: HpsgUtteranceAdjunct[] | undefined;
  if (value.adjuncts) {
    adjuncts = new Array<HpsgUtteranceAdjunct>(value.adjuncts.length);
    for (let i = 0; i < value.adjuncts.length; i++) {
      const sc = value.adjuncts[i];
      adjuncts[i] = movedScope(sc, sc.from === edge ? edge - 1 : sc.from, sc.to === edge ? edge - 1 : sc.to);
    }
  }
  const nextMembers = value.members.slice(0, edge - 1);
  nextMembers.push(fused);
  const nextValue: HpsgUtterance = Object.assign({}, value, { members: nextMembers, links });
  if (adjuncts) nextValue.adjuncts = adjuncts;
  return { value: nextValue, completedCourseEdge, preparedCourse: true };
}

function addSharedClinicalAdjunctEvidence(
  scoped: HpsgSynsem, value: HpsgUtterance, index: number, edge: number, adjunct: HpsgSign
): HpsgSynsem {
  const clinical = scoped.cont.clinicalAdjunct!;
  const predicate = adjunct.synsem.valence.instructionCondition;
  const incomingEv = adjunct.synsem.cont.clinicalAdjunct?.evidence;
  const lo = index < edge ? index : edge, hi = index < edge ? edge : index;
  let evidence: HpsgClinicalAdjunctFeature["evidence"] | undefined;
  for (let l = 0; l < value.links.length; l++) {
    const link = value.links[l];
    if (link.kind !== "coordination" || link.implicit || link.from < lo || hi < link.to) continue;
    const daughter = connectiveSigns.get(link), cm = daughter?.synsem.cont.coordinationMarker;
    if (!cm?.sourceRange || cm.coordination !== "conjunction" || cm.implicit ||
        cm.sourceRange.start !== link.sourceRange.start || cm.sourceRange.end !== link.sourceRange.end) continue;
    for (let i = 0; i < clinical.evidence.length; i++) {
      const item = clinical.evidence[i];
      const source = item.ranges[0];
      if (!source) continue;
      let matches = Boolean(predicate?.clinicalGuard && predicate.clinicalCondition && item.kind === "condition" &&
        source.start === predicate.sourceStart && source.end === predicate.sourceEnd);
      if (!matches && incomingEv) {
        for (let k = 0; k < incomingEv.length; k++) {
          const inc = incomingEv[k];
          if (inc.kind === item.kind && inc.ranges[0]?.start === source.start && inc.ranges[0]?.end === source.end) {
            matches = true;
            break;
          }
        }
      }
      if (!matches) continue;
      // The predicate/exclusion remains the clinical extent. The actual
      // retained AND is ancillary proof of this recipient's inherited scope.
      const proof = { rule: "hpsg.cx.coordination.shared-clinical-adjunct",
        kind: item.kind, ranges: [source, cm.sourceRange] };
      const list = evidence ?? clinical.evidence;
      let dup = false;
      for (let k = 0; k < list.length; k++) {
        if (equalStructuredValues(list[k], proof)) { dup = true; break; }
      }
      if (!dup) {
        if (!evidence) evidence = clinical.evidence.slice();
        evidence.push(proof);
      }
    }
  }
  if (!evidence) return scoped;
  const cont = Object.assign({}, scoped.cont, {
    clinicalAdjunct: Object.assign({}, clinical, { evidence })
  });
  return scoped.nonlocal !== undefined
    ? { head: scoped.head, valence: scoped.valence, cont, nonlocal: scoped.nonlocal }
    : { head: scoped.head, valence: scoped.valence, cont };
}

function extendMemberDaughters(
  priorDaughters: readonly HpsgUtteranceMember[],
  anatomical: readonly SelectedCalendarTarget[] | undefined,
  targets: readonly SelectedCalendarTarget[] | undefined,
  hasPair: boolean, adjunct: HpsgSign, context: HpsgClauseContext,
  headSide: "left" | "right", index: number, edge: number,
  unresolved: boolean, incompatible: boolean, scope: typeof composeAdjunct
): HpsgUtteranceMember[] {
  const edgeDaughter = headSide === "left" ? priorDaughters.length - 1 : 0;
  const daughters = new Array<HpsgUtteranceMember>(priorDaughters.length);
  for (let at = 0; at < priorDaughters.length; at++) {
    const daughter = priorDaughters[at];
    const source = memberSigns.get(daughter)!;
    const selectedTargets = anatomical
      ? filterMatchingAnatomicalTargets(anatomical, daughter.synsem)
      : filterMatchingEventTargets(targets, daughter, hasPair, adjunct.synsem);
    const composed = anatomical && (index !== edge || at !== edgeDaughter)
      ? inheritCalendarAdjunct(source, adjunct, selectedTargets!, context)
      : targets && (index !== edge || at !== edgeDaughter) && !selectedTargets?.length &&
          !independentAdministrationManner(adjunct.synsem) ? undefined
      : scope(source, adjunct, context, headSide, selectedTargets, unresolved, incompatible,
          false, index !== edge || at !== edgeDaughter);
    daughters[at] = composed ? changedMember(daughter, composed.synsem, composed) : daughter;
  }
  return daughters;
}

/** The selected verb and its measured complement form an administration,
 * even while a coordination marker is still looking for its other operand. */
function measuredAdministrationOwner(s: HpsgSynsem): AdviceFrame | undefined {
  const { method, dose } = s.head;
  const binding = dose?.actionBinding;
  if (!method || !binding || method.headClass === "procedure" ||
      dose?.attachmentClass === "procedure" || dose?.defaulted) return undefined;
  const owner = binding.administration ?? binding.frame;
  return owner.polarity !== AdvicePolarity.Negate && selectedActionOwnsMethod(owner, method)
    ? selectedActionOrigin(owner) : undefined;
}
/** A postposed weekday Hold already bound to one measured daypart
 * closes before a new explicit Method with its own Amount and cadence. */
function closesMeasuredCalendar(scope: HpsgUtteranceAdjunct, members: readonly HpsgUtteranceMember[],
  next: HpsgUtteranceMember, link: HpsgUtteranceLink): boolean {
  const hold = scope.synsem.valence.instructionActions, later = next.synsem;
  if (hold?.length !== 1 || hold[0].predicate.semanticClass !== "withhold-administration" ||
      next.choice || next.allowance || later.valence.prn || later.cont.condition || later.cont.guard ||
      !later.valence.temporal?.independentCadence || !later.head.schedule?.frequency ||
      !later.head.schedule.period || !later.head.schedule.periodUnit || later.head.schedule.when?.length ||
      later.head.schedule.dayOfWeek?.length || later.head.schedule.timeOfDay?.length) return false;
  const head = measuredAdministrationOwner(later), last = members[scope.to];
  const before = measuredAdministrationOwner(last.synsem);
  if (!head || !before || head === before || head.span.start < link.sourceRange.end ||
      before.span.end > scope.sourceRange.start) return false;
  const selected = selectedActionOrigin(hold[0]), adjunct = utteranceAdjunctSigns.get(scope);
  const targets = adjunct && eventCalendarTargets(adjunct);
  if (targets?.length !== 1 || !targets[0].when?.length || !targets[0].excludedWeekdays?.length) return false;
  const positions = targets[0].when;
  // The held daypart can precede a sibling position of the same
  // measured Event. Require the actual binding and local exclusion.
  for (let i = scope.to; i >= scope.from; i--) {
    const row = members[i], local = row.synsem;
    if (row.choice || row.allowance || row.phase !== last.phase ||
        local.valence.prn || local.cont.condition || local.cont.guard ||
        measuredAdministrationOwner(local) !== before) return false;
    const excluded = local.cont.clinicalAdjunct?.excludedWeekdays;
    if (excluded && targets[0].excludedWeekdays.every(day => excluded.indexOf(day) >= 0) &&
        local.head.schedule?.when?.some(position => positions.indexOf(position) >= 0) &&
        local.valence.instructionWithholding?.some(w => selectedActionOrigin(w.frame) === selected)) return true;
  }
  return false;
}

function distinctMeasuredAdministrations(a: HpsgSynsem, b: HpsgSynsem): boolean {
  const first = measuredAdministrationOwner(a);
  const second = first && measuredAdministrationOwner(b);
  return Boolean(second && second !== first);
}
/** A sequence can admit both administrations as distinct members.
 * Direct adjunct scope instead needs one Method. Its own affirmative
 * administration head remains selected, as does the measured head of
 * the successor. Neither can be a support predicate for the other. */
function competingEdgeMethods(left: HpsgSynsem, right: HpsgSynsem, context: HpsgClauseContext): boolean {
  const a = left.head.method, b = right.head.method;
  if (!a || !b || a.verb === b.verb || left.head.dose ||
      a.headClass !== "administration" || b.headClass !== "administration" ||
      a.doseReference || b.doseReference || a.supportVerb || b.supportVerb) return false;
  const dose = right.head.dose, binding = dose?.actionBinding;
  if (!dose || !binding || binding.preparation || binding.administration || dose.attachmentClass === "procedure" ||
      right.cont.instructionRelationMarkers?.length !== 1) return false;
  const link = right.cont.instructionRelationMarkers[0];
  const from = left.valence.instructionActions, to = right.valence.instructionActions;
  if (link.kind !== AdviceRelation.Then || from?.length !== 1 || to?.length !== 1 ||
      from[0].predicate.semanticClass !== "administration" || to[0] !== binding.frame ||
      from[0].span.end > link.sourceRange.start || link.sourceRange.end > to[0].span.start ||
      !selectedActionOwnsMethod(from[0], a) || !selectedActionOwnsMethod(to[0], b)) return false;
  for (const operand of [left, right]) {
    const { valence: v, cont: c } = operand, frame = v.instructionActions![0];
    if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
        v.instructionReferences?.length || v.opaqueInstruction || v.instructionCondition ||
        v.instructionConditionAntecedents?.length || v.instructionCoordinations?.length ||
        c.guard || c.coordinationMarker || c.condition || c.clinicalAdjunct ||
        c.eventSelections?.length || c.scopedAdministrations?.length ||
        operand.nonlocal?.scopeRequirements?.length) return false;
  }
  return canPlanNativeUnification(context.deps) && nativeDependencyOptions(context);
}

/** At an overt coordination, two separately timed administration
 * Sites may each license a member. A direct adjunct would instead
 * have to merge both into the very same Site. Keep every way to
 * introduce a procedure, destination or distinct anatomical owner. */
function separateTimedSites(adjunct: HpsgSign, member: HpsgSign, context: HpsgClauseContext): boolean {
  const left = adjunct.synsem, right = member.synsem;
  const marker = left.cont.coordinationMarker, from = left.valence.site, to = right.valence.site;
  if (!marker?.sourceRange || marker.implicit || !from?.coding?.code || !to?.coding?.code ||
      from.coding.system === to.coding.system && from.coding.code === to.coding.code ||
      !from.range || !to.range || to.actionOwner || to.administrationOwner ||
      marker.sourceRange.end !== adjunct.tokens[adjunct.tokens.length - 1].sourceEnd ||
      left.head.method?.doseReference || left.head.method?.supportVerb || left.cont.clinicalAdjunct ||
      right.cont.coordinationMarker || right.head.dose?.defaulted || right.valence.instructionConditionAntecedents ||
      !right.head.dose || right.head.method || right.head.dose.actionBinding ||
      from.range.end > marker.sourceRange.start || to.range.start < marker.sourceRange.end) return false;
  for (const source of [left, right]) {
    const { head, valence, cont } = source, site = valence.site!;
    const clocks = valence.temporal?.clocks;
    if (clocks?.length !== 1 || clocks[0].selectedScope !== "administration" ||
        site.range!.end > clocks[0].sourceRange.start || !head.schedule?.timeOfDay?.length ||
        site.coordination || site.spatialRelation || site.destination || site.treatmentLocus ||
        site.preparationHeads || site.lateralComplement || site.locationOnly ||
        site.attachmentClass === "procedure" || head.route?.attachmentClass === "procedure" ||
        head.dose?.attachmentClass === "procedure" || head.dose?.actionBinding?.preparation ||
        head.dose?.actionBinding?.administration || valence.instructionCondition ||
        valence.instructionReferences || cont.condition || cont.guard || cont.eventSelections ||
        cont.scopedAdministrations || source.nonlocal?.scopeRequirements) return false;
  }
  const amount = doseSource(member);
  if (!amount || amount.start < marker.sourceRange.end || amount.end > to.range.start ||
      left.valence.temporal!.clocks![0].sourceRange.end > marker.sourceRange.start) return false;
  const actions = left.valence.instructionActions;
  if (actions) {
    if (actions.length !== 1 || from.actionOwner !== actions[0] ||
        left.head.dose?.actionBinding?.frame !== actions[0] || actions[0].polarity || actions[0].modality ||
        left.head.method?.headClass !== "administration" || !selectedActionOwnsMethod(actions[0], left.head.method))
      return false;
    // The frame can span a shared Method. Its actual selected
    // arguments must all end on this side of the coordination.
    for (const arg of actions[0].args)
      if (!arg.span || arg.span.end > marker.sourceRange.start) return false;
  } else if (from.actionOwner || left.head.method) return false;
  for (const action of right.valence.instructionActions ?? [])
    if (action.span.start < right.valence.temporal!.clocks![0].sourceRange.end) return false;
  return canPlanNativeUnification(context.deps) && nativeDependencyOptions(context);
}

/** A relation needs a left endpoint before its marker and a right
 * endpoint after it. An exterior Then on the adjunct's far edge
 * cannot take either endpoint from the opposite daughter. Test the
 * lexical origins used by relation composition. Gaps, open guards
 * and coordination have separate marker discharge rules. */
function unfilledExteriorLink(adjunct: HpsgSign, context: HpsgClauseContext, headSide: "left" | "right",
  anatomical: readonly SelectedCalendarTarget[] | undefined): boolean {
  const { head, valence, cont } = adjunct.synsem;
  const links = cont.instructionRelationMarkers, actions = valence.instructionActions;
  if (!links?.length || !actions?.length || head.dose || head.method && head.method.headClass !== "procedure" ||
      cont.coordinationMarker || valence.instructionCondition || valence.instructionConditionAntecedents ||
      cont.clinicalAdjunct && (!anatomical || cont.clinicalAdjunct.condition || cont.clinicalAdjunct.programBoundary) ||
      cont.scopedAdministrations || pendingConditionalTarget(adjunct.synsem)) return false;
  const before = headSide === "right";
  const edge = before ? adjunct.tokens[0].sourceStart : adjunct.tokens[adjunct.tokens.length - 1].sourceEnd;
  for (const link of links) {
    if (link.kind !== AdviceRelation.Then ||
        (before ? link.sourceRange.start : link.sourceRange.end) !== edge) continue;
    for (const action of actions) {
      const origin = selectedActionOrigin(action).span;
      if (before ? origin.end <= link.sourceRange.start : origin.start >= link.sourceRange.end) return false;
    }
    return canPlanNativeUnification(context.deps) && nativeDependencyOptions(context);
  }
  return false;
}

/** An explicit withholding adjunct can identify a named position of
 * a weekday procedure even when its imperative has no measured Amount. */
function weekdayProcedure(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  return Boolean(sign.span.start === 0 && !head.method && !head.dose && head.schedule?.dayOfWeek?.length &&
    valence.instructionActions?.length === 1 && cont.eventSelections?.length &&
    !cont.utterance && !cont.guard && !cont.condition && !valence.prn);
}
function scheduledProcedureRecipient(
  phrase: HpsgSign, adjunct: HpsgSign, context: HpsgClauseContext
): HpsgSign | undefined {
  const targets = eventCalendarTargets(adjunct);
  if (targets?.length !== 1 || !targets[0].when?.length || targets[0].site || targets[0].dose ||
      !selectedDirectiveClosure(phrase).closed) return undefined;
  const synsem = phrase.synsem, actions = synsem.valence.instructionActions!;
  const owner = actions[0], directive = intrinsicActionDirective(owner);
  if (!directive || directive.dependent || owner.polarity === AdvicePolarity.Negate ||
      owner.force !== AdviceForce.Sequence || owner.predicate.semanticClass !== "cleanse") return undefined;
  let position: HpsgEventSelection | undefined;
  for (const event of synsem.cont.eventSelections!) {
    if (!event.timing) continue;
    if (position || event.representation !== "instruction" || !event.owner ||
        selectedActionOrigin(event.owner) !== selectedActionOrigin(owner) ||
        event.source.start < directive.head.end || event.coordination !== "conjunction" ||
        !event.timing.anchors?.some(anchor => targets[0].when!.indexOf(anchor.event) >= 0)) return undefined;
    position = event;
  }
  if (!position) return undefined;
  const definition = frameActionDefinition(owner, context.options);
  if (!definition?.procedural || !definition.definesDose) return undefined;
  const method: NonNullable<HpsgSynsem["head"]["method"]> = {
    verb: owner.predicate.lemma, headClass: "administration", procedureHead: true,
    sourceRange: directive.head, text: owner.predicate.display,
    textElement: owner.predicate.i18n ? buildTranslationPrimitiveElement(owner.predicate.i18n) : undefined
  };
  const active = selectEventDaughters(synsem, actions, undefined, method);
  if (!active.head.schedule?.when?.length) return undefined;
  // The scheduled positions now own their actual Time arguments. A temporal
  // governor on one position cannot scope the other position or the head.
  const removed = owner.args.filter(argument => position!.timing!.arguments.indexOf(argument) >= 0);
  let frame = selectActionArguments(owner, removed);
  if (frame.relation && removed.some(argument => argument.relation === frame.relation) &&
      !frame.args.some(argument => argument.relation === frame.relation))
    frame = preserveSelectedActionOrigin(frame, { ...frame, relation: undefined });
  const selected = publishSelectedActionOccurrences(active, method, [frame]);
  return { ...phrase, synsem: selected,
    fs: { ...phrase.fs, features: { ...phrase.fs.features, SYNSEM: synsemFeatureStructure(selected) } } };
}

function extend(
  phrase: HpsgSign, adjunct: HpsgSign, headSide: "left" | "right", context: HpsgClauseContext,
  scope: typeof composeAdjunct
): HpsgUtterance | undefined {
  const calendarAdjunct = headSide === "left" ? unmarkedCalendarAdjunct(adjunct) : frontedCalendarWarning(adjunct);
  if (headSide === "left" && weekdayProcedure(phrase)) {
    const selected = scheduledProcedureRecipient(phrase, adjunct, context);
    if (!selected) return undefined;
    phrase = selected;
  }
  let value = phrase.synsem.cont.utterance ??
    ((adjunct.type === "utterance-adjunct-phrase" || pendingConditionalTarget(adjunct.synsem) || calendarAdjunct) &&
      (administration(phrase) || markedInstructionWarning(adjunct) && independentInstructionBody(phrase)) ? utterance(phrase) : undefined);
  if (!value || adjunct.synsem.cont.utterance || marker(adjunct) || administration(adjunct)) return undefined;
  const closure = selectedDirectiveClosure(adjunct), method = adjunct.synsem.head.method;
  // A preceding administration head can select the compound as its actual
  // complement. Every completed member must close that head's full authored
  // valence below; an unrelated open directive remains an inadmissible adjunct.
  const patternHead = Boolean(value.mealPattern && !value.pending && headSide === "right" &&
    adjunct.type === "method-sign" && method?.headClass === "administration" &&
    closure.heads.length === 1 && closure.heads[0].frame.force === AdviceForce.Sequence &&
    !closure.heads[0].frame.polarity && !closure.heads[0].frame.modality &&
    selectedActionOwnsMethod(closure.heads[0].frame, method));
  // An external adjunct carries its actual head only after that head owns its
  // authored complements, including beside an administration with an omitted head.
  if (!closure.closed && !patternHead) return undefined;
  const cadence = headSide === "right" && !!value.pending && initialCadence(adjunct) && initialCadenceRecipients(value);
  const guarded = headSide === "right" && !!value.pending && separatelyGuarded(adjunct, value);
  const conjunction = guarded ? value.pending!.sourceRange : undefined;
  if (value.pending && headSide === "right") {
    // A measured medication target with a local Clock selects its own
    // withholding sense. Keep the Clock on that Action as advice.
    if (value.pending.kind === "independent" && value.pending.implicit &&
        localWithholdingDirective(adjunct, true)) {
      const v = adjunct.synsem.valence, action = v.instructionActions![0];
      const daughter = v.instructionWithholding?.find(member => !member.requiresNegation &&
        member.target.dose && member.target.timeOfDay?.length &&
        member.frame.predicate.semanticClass === "withhold-administration" &&
        selectedActionPredecessor(member.frame) === action);
      if (daughter && action.predicate.semanticClass !== daughter.frame.predicate.semanticClass) {
        const synsem = publishSelectedActionOccurrences(adjunct.synsem, undefined, [daughter.frame]);
        adjunct = { ...adjunct, synsem,
          fs: { ...adjunct.fs, features: { ...adjunct.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
      }
    }
    const nextVal = applyExtendPendingRight(value, adjunct, context, cadence, guarded);
    if (!nextVal) return undefined;
    value = nextVal;
  }
  // Timing fusion retained these actual authored daughters. A clinical guard
  // selects them before its recipient scope closes, just as a conditional
  // branch does; equal Dose values are not one authored occurrence.
  const guard = adjunct.synsem.valence.instructionCondition;
  // A separate warning scopes over the coordinated administrations.
  // Preserve each explicitly authored Dose as its own recipient. One
  // Amount governing several Times remains one recipient.
  if (guard?.predicate && guard.clinicalGuard && guard.clinicalCondition || markedInstructionWarning(adjunct))
    value = scopedDoseDaughters(value);
  const anatomical = anatomicalCalendarTargets(adjunct), eventTargets = eventCalendarTargets(adjunct);
  const conditional = pendingConditionalTarget(adjunct.synsem), target = conditional?.conditionTarget;
  const conditionalTargets = target && selectedClockTargetDomains(value, target);
  let targets = conditionalTargets ?? eventTargets;
  let linkedAmount = false;
  // A bare Amount selects one actual Dose owner with all of its Times.
  // Keep ambiguous references as advice, never as an occurrence count
  // or a decrement to each unrelated administration.
  if (!conditionalTargets && eventTargets?.length === 1 && eventTargets[0].dose &&
      selectedMedicationCalendarTarget(eventTargets[0], adjunct.synsem)) {
    const item = value.members[0];
    if (value.members.length !== 1) {
      linkedAmount = headSide === "right" && uniqueTimedCalendarAmount(value, eventTargets[0].dose);
      if (!linkedAmount) targets = [];
    } else if (item.choice || item.allowance || item.daughters?.length || !selectedCalendarAmount(item)) targets = [];
  }
  // A complete selected conditional Site distinguishes recipients through the
  // same per-target anatomy as a calendar restriction, before target matching.
  const anatomicalTargets = conditionalTargets
    ? conditionalTargets.filter(target => target.site && !target.hasUnconsumedSource &&
        !target.durationBounded && !target.allocationUnresolved && !target.condition)
    : eventTargets;
  let eventTargetHasSite = false;
  if (anatomicalTargets) {
    for (let i = 0; i < anatomicalTargets.length; i++) if (anatomicalTargets[i].site) { eventTargetHasSite = true; break; }
  }
  if (anatomical || eventTargetHasSite)
    value = refineAnatomicalMembers(value, adjunct, anatomicalTargets);
  let splitDaypart = false;
  if (targets) {
    let refineCal = !conditionalTargets;
    if (conditionalTargets) {
      for (let i = 0; i < conditionalTargets.length; i++) if (conditionalTargets[i].quantifier !== "both") { refineCal = true; break; }
    }
    if (refineCal) {
      const refined = refineEventCalendarMembers(value, context, targets);
      // Partition a shared administration only after its preceding
      // Course and weekday daughters have attached. A selective guard
      // cannot take them into just one position. Preserve modifiers of
      // the predicate and its consequent on their own selected heads.
      if (refined.members.length !== value.members.length && headSide === "left" && conditionalTargets) {
        const temporal = adjunct.synsem.valence.temporal;
        for (const { condition } of adjunct.synsem.cont.scopedAdministrations ?? []) {
          if (adjunct.synsem.head.schedule?.duration !== undefined && temporal?.durations?.some(d =>
              d.kind === "duration" && !d.selectedScope && !d.treatmentOrigin &&
              d.sourceRange.end <= condition.sourceStart)) return undefined;
          if (adjunct.synsem.head.schedule?.dayOfWeek?.length && temporal?.constraints?.some(d =>
              d.value.dayOfWeek?.length && !d.owner && !d.selectedScope &&
              d.sourceRange.end <= condition.sourceStart && d.sourceRange.end <= condition.targetStart))
            return undefined;
        }
      }
      // The positions of one authored Amount share a syntactic edge. A
      // single named daypart hold selects the complete warning on its unique
      // matching position. Independent Amounts and follow-ups retain their
      // adjacent program owner.
      splitDaypart = value.members.length === 1 && refined.members.length > 1 && !value.pending &&
        !value.members[0].choice && !value.members[0].daughters &&
        !value.members[0].synsem.head.schedule?.eventAlternatives?.length &&
        target !== undefined && !target.members && !target.quantifier && !target.dose && !target.site &&
        !target.durationBounded && singleClockTargetDomain(target) &&
        adjunct.synsem.valence.instructionActions?.length === 1 &&
        adjunct.synsem.cont.scopedAdministrations?.length === 1 &&
        adjunct.synsem.cont.scopedAdministrations[0].condition.boundWithholdingActions?.length === 1;
      value = refined;
    }
  }
  let completedCourseEdge: HpsgSign | undefined, preparedCourse = false;
  // Close the actual consuming daughter before a shared Course gives the
  // preparation a noncontiguous span across that still-open complement.
  if (headSide === "left" && !value.pending && scheduleAdjunct(adjunct) &&
      adjunct.synsem.head.schedule?.duration !== undefined) {
    const durs = adjunct.synsem.valence.temporal?.durations;
    let hasUnscopedDuration = false;
    if (durs) {
      for (let i = 0; i < durs.length; i++) if (durs[i].kind === "duration" && !durs[i].selectedScope) { hasUnscopedDuration = true; break; }
    }
    if (hasUnscopedDuration) {
      const prep = applyExtendPreparedCourse(value, adjunct, headSide, context);
      if (!prep) return undefined;
      value = prep.value;
      completedCourseEdge = prep.completedCourseEdge;
      preparedCourse = prep.preparedCourse;
    }
  }
  const edge = headSide === "left" ? value.members.length - 1 : 0;
  // A leading prohibition with its OR still open selects the adjacent
  // bare Action. It cannot distribute as advice over alternative recipients.
  const boundary = headSide === "right" ? adjunct.synsem.cont.coordinationMarker : undefined;
  if (boundary?.coordination === "disjunction" && boundary.sourceRange &&
      sourceRange(adjunct).end === boundary.sourceRange.end &&
      requiresSharedNegativeCoordination(adjunct.synsem, value.members[edge].synsem,
        boundary.sourceRange, boundary.coordination, sourceRange(adjunct), value.members[edge].sourceRange)) return undefined;
  // Open coordination cannot license the Amount of an independent
  // administration as a modifier of this already saturated recipient.
  // The coordination production joins both occurrences, with their Times.
  if (adjunct.synsem.cont.coordinationMarker &&
      distinctMeasuredAdministrations(adjunct.synsem, value.members[edge].synsem)) return undefined;
  const style = adjunct.type === "utterance-adjunct-phrase" && mannerFragment(adjunct);
  if (style) {
    const member = value.members[edge], dose = member.synsem.head.dose;
    if (headSide !== "left" || value.pending || member.choice || member.allowance || !dose || dose.defaulted ||
        dose.attachmentClass === "procedure" || !repeatedMethodManner(member.synsem, adjunct.synsem)) return undefined;
  }
  const phase = value.members[edge].phase;
  const course = continuationCourseAdjunct(adjunct);
  const mealRelation = value.mealPattern && !anatomical && !targets && !conditional && scheduleAdjunct(adjunct)
    ? mealPatternRelation(adjunct.synsem.head.schedule?.when) : undefined;
  if (mealRelation && value.mealPattern?.relation && mealRelation !== value.mealPattern.relation) return undefined;
  // The numeric compound gives its actual lexical Route and broad Meal relation
  // shared scope. Targeted clinical daughters retain the ordinary recipient logic.
  const patternRoute = Boolean(value.mealPattern && adjunct.type === "route-sign" && adjunct.synsem.head.route);
  // An explicit repeat selects its own following measured Event before
  // distribution. The standing cadence is not another target for that Event.
  const adjacent = value.members[edge].synsem;
  // An unmarked weekday choice after a closed Action is the fronted
  // Time of the adjacent bare withholding directive. Do not first use
  // the days to create two administrations and orphan that directive.
  if (headSide === "left" && edge && value.members[edge].choice && !value.pending &&
      bareWithholdingAction(adjunct)) {
    const first = value.members[edge - 1], last = value.members[edge];
    const day = scheduledWeekday(first.synsem), next = scheduledWeekday(adjacent);
    const action = first.synsem.head.dose?.actionBinding?.frame;
    if (day && next && action && action.span.end <= day.start &&
        first.sourceRange.end === day.end && last.sourceRange.start === next.start &&
        last.sourceRange.end === next.end && first.choice?.groupId === last.choice?.groupId &&
        value.links.some(link => link.from === edge - 1 && link.to === edge &&
          link.kind === "alternative" && !link.implicit)) return undefined;
  }
  // An undosed alternative has its own local Time slot. The
  // procedure must select its cadence before the choice closes.
  if (headSide === "left" && value.members[edge].choice && durationProcedure(adjacent) &&
      scheduleAdjunct(adjunct)) return undefined;
  // A predicate must select its Repeat before an omitted Amount can
  // be supplied. A lexical guard cannot reopen an ordered point.
  if (headSide === "left" && (adjunct.synsem.valence.instructionCondition || adjunct.synsem.valence.prn ||
      adjunct.synsem.cont.clinicalAdjunct?.condition) && selectedRepeatPoint(value.members[edge])) return undefined;
  const event = headSide === "left" && adjunct.synsem.cont.eventSelections?.length === 1
    ? adjunct.synsem.cont.eventSelections[0] : undefined;
  const repeat = event?.timing && event.daughters.length === 1 && event.daughters[0].quantity &&
    adjacent.head.method && adjacent.valence.instructionActions &&
    selectedMethodAction(adjacent.valence.instructionActions, adjacent.head.method);
  const localEvent = repeat && repeat.force === AdviceForce.Sequence && repeat.polarity !== AdvicePolarity.Negate &&
    isRepeatedAdministrationAction(frameActionDefinition(repeat, context.options));
  const localProgram = headSide === "left" && calendarProgramContinuation(adjacent, adjunct);
  const continuation = headSide === "left" && anatomical ? linkedCalendarScope(value, adjunct) : undefined;
  const distinctEvent = event?.timing && edge > 0 && !anatomical && !targets &&
    separateRecipientEvent(value.members[edge - 1], value.members[edge], event, adjunct);
  const preparation = headSide === "right" && !!value.members[0].choice && preparationForChoice(adjunct, value);
  const distribute = preparation || !!continuation || patternHead || patternRoute || Boolean(mealRelation) || course ||
    !localEvent && !distinctEvent && !localProgram && sharedAdjunct(adjunct, value, phase);
  // The pending conjunct retains its actual Clock while the shared head and
  // any later cadence are still outside this daughter.
  const deferredSchedule = headSide === "left" && distribute && scheduleAdjunct(adjunct) &&
    (hasScheduleKeys(adjunct.synsem.head.schedule, CADENCE) ||
      value.pending?.kind === "coordination" && Boolean(adjunct.synsem.head.schedule?.timeOfDay?.length &&
        adjunct.synsem.valence.temporal?.clocks?.length));
  // Keep the selected withholding daughter until its whole recipient
  // domain is known. An unmatched nominal Amount can still be proved
  // incompatible at closure without discarding the warning.
  const entirePhrase = preparation || guarded && !!conditional || cadence || !!continuation || adjunct.type === "utterance-adjunct-phrase" ||
    headSide === "right" && Boolean(adjunct.synsem.valence.instructionCondition?.predicate);
  // A preposed calendar modifier belongs to its actual adjacent Amount.
  // Shared Times can retain that owner; a new authored Amount opens a new scope.
  const adjunctHasCalRestriction = hasCalendarRestriction(adjunct.synsem);
  const calendarAmount = headSide === "right" && !entirePhrase && !targets &&
    !adjunct.synsem.valence.instructionActions?.length && adjunctHasCalRestriction
    ? doseSource(memberSigns.get(value.members[edge])!) : undefined;
  let domainStart = 0, domainEnd = value.members.length - 1;
  let conditionalPair = false;
  if (conditionalTargets) {
    for (let i = 0; i < conditionalTargets.length; i++) if (conditionalTargets[i].quantifier === "both") { conditionalPair = true; break; }
  }
  if (continuation) {
    domainStart = continuation.from;
    domainEnd = continuation.to;
  } else if (entirePhrase) {
    // A postposed anatomical group selects its matching administrations even
    // across implicit punctuation. Calendar exclusions remain phase local.
    const pairedSite = headSide === "left" && target && pairedConditionalSite(adjunct);
    const siteGroup = headSide === "left" && anatomical &&
      (anatomical.length > 1 || anatomical[0].site!.administrationTargetCount === 2);
    const phaseLocal = siteGroup || phaseLocalScheduleAdjunct(adjunct);
    for (let i = 0; i < value.links.length; i++) {
      const link = value.links[i];
      if ((siteGroup || pairedSite) && link.kind === "independent" && link.implicit) continue;
      if (!(phaseLocal && link.kind === "sequence" && link.phaseBoundary) &&
          (conditionalPair ? link.kind !== "sequence" || !link.phaseBoundary : link.kind !== "independent")) continue;
      if (headSide === "left") domainStart = link.to;
      else { domainEnd = link.from; break; }
    }
  }
  let measuredOwner = distribute && (entirePhrase || sharedProhibition(adjunct))
    ? measuredManipulationRecipient(adjunct, value.members, domainStart, domainEnd) : undefined;
  // The actual weekday and position can select one measured recipient
  // inside the choice. Only that branch owns the complete warning.
  const selectedDay = eventTargets?.length === 1 && targets?.length === 1 &&
    targets[0] === eventTargets[0] && targets[0];
  const choice = value.members[edge].choice;
  const singleAction = adjunct.synsem.valence.instructionActions?.length === 1;
  let deferredPosition = false;
  let allocationOwner: number | undefined;
  if (choice && !choice.nested && selectedDay && selectedDay.excludedWeekdays?.length &&
      !selectedDay.dose && !selectedDay.site &&
      (singleAction || distribute && conditionalTargets && conditional?.withholding?.frames.length === 1)) {
    let match: number | undefined;
    for (let i = domainStart; i <= domainEnd; i++) {
      const item = value.members[i];
      if (item.phase !== phase) continue;
      if (item.choice?.groupId !== choice.groupId || !item.synsem.head.schedule?.dayOfWeek?.length ||
          !item.synsem.head.dose || item.choice.nested) { match = undefined; break; }
      if (!eventCalendarTargetMatches(selectedDay, item, false, adjunct.synsem)) {
        if (!deferredWeekdayTarget(item, selectedDay)) continue;
        deferredPosition = true;
      }
      if (match !== undefined) { match = undefined; break; }
      match = i;
    }
    if (match !== undefined && (distribute || deferredPosition || conditionalTargets)) {
      // A distributed instruction may also have an independent follow-up.
      // Preserve its scope while allocating the single withholding target
      // to the recipient that owns the selected weekday and position.
      if (singleAction) {
        measuredOwner = match;
        if (conditionalTargets) deferredPosition = true;
      } else if (deferredPosition) {
        allocationOwner = match;
        deferredPosition = false;
      }
    } else deferredPosition = false;
  }
  if (measuredOwner !== undefined) domainStart = domainEnd = measuredOwner;
  let targetHasBoth = false;
  if (targets) {
    for (let i = 0; i < targets.length; i++) if (targets[i].quantifier === "both") { targetHasBoth = true; break; }
  }
  const hasPair = Boolean(targetHasBoth &&
    eventCalendarPair(value, domainStart, domainEnd, conditionalPair && entirePhrase ? undefined : phase));
  let unresolvedTargets: SelectedCalendarTarget[] | undefined;
  let matchedConditionalTargets: SelectedCalendarTarget[] | undefined;
  // Syntactic adjacency still closes the source and its local scope.
  // Only the unique selected position can own the warning instead.
  let warningOwner = allocationOwner ?? measuredOwner ?? edge;
  if (conditionalTargets) {
    for (let i = 0; i < conditionalTargets.length; i++) {
      const t = conditionalTargets[i];
      let matched = false;
      for (let m = domainStart; m <= domainEnd; m++) {
        if (!eventCalendarTargetMatches(t, value.members[m], hasPair, adjunct.synsem)) continue;
        if (matched) { warningOwner = edge; break; }
        matched = true;
        if (!splitDaypart || !distribute || m === edge) break;
        warningOwner = m;
      }
      if (!matched) (unresolvedTargets ??= []).push(t);
      else (matchedConditionalTargets ??= []).push(t);
    }
  }
  if (matchedConditionalTargets) {
    const synsem = bindConditionalTargetReferences(adjunct.synsem, matchedConditionalTargets);
    if (synsem !== adjunct.synsem) adjunct = { ...adjunct, synsem,
      fs: { ...adjunct.fs, features: { ...adjunct.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
  }
  let incompatible = false;
  if (unresolvedTargets?.length) {
    incompatible = true;
    for (let i = 0; i < unresolvedTargets.length; i++) {
      const t = unresolvedTargets[i];
      for (let m = domainStart; m <= domainEnd; m++) {
        if (!incompatibleDirectionalTarget(t, value.members[m], adjunct.synsem)) { incompatible = false; break; }
      }
      if (!incompatible) break;
    }
  }
  const shareManner = conditionalTargets && independentAdministrationManner(adjunct.synsem);
  // A complete bound that fills the adjacent selected Action's actual
  // argument is local to that occurrence. Equal values on another member
  // cannot make it a shared limit. Another recipient must contain this exact
  // selected occurrence; a sibling refinement of its lexical origin is distinct.
  const boundSchedule = adjunct.synsem.head.schedule;
  const boundOnly = boundSchedule && Object.keys(boundSchedule).every(key =>
    key === "sourceRanges" || key === "attachmentClass" ||
    ["count", "countMax", "occurrenceCap", "maxDosePerPeriod"].indexOf(key) >= 0);
  // When the right Amount owns an accompaniment before a shared Course,
  // the grouped adjunct cannot fill a second, already occupied With slot.
  // The ordinary association attaches the accompaniment locally and then
  // shares only the independently selected Course daughter.
  const accompanimentAmount = !entirePhrase && distribute && boundSchedule?.duration !== undefined &&
    event?.representation === "instruction" && event.instruction?.attachment === "administration" &&
    event.daughters.length === 1 && event.daughters[0].relation === "with" &&
    (adjunct.synsem.valence.instructions?.indexOf(event.instruction) ?? -1) >= 0 &&
    adjunct.synsem.valence.temporal?.durations?.some(duration =>
      duration.kind === "duration" && event.source.end <= duration.sourceRange.start) &&
    adjacent.head.dose ? doseSource(memberSigns.get(value.members[edge])!) : undefined;
  const selectedBounds = headSide === "left" && !entirePhrase && boundOnly
    ? selectScheduleConstraintDaughters(adjunct.synsem.valence.temporal?.constraints,
        adjacent.valence.instructionActions, adjacent.head.dose, adjacent.head.method) : undefined;
  let boundOwnersSelected = Boolean(selectedBounds?.length);
  for (const bound of selectedBounds ?? []) {
    if (!bound.owner) { boundOwnersSelected = false; break; }
  }
  let changed = false;
  const members = value.members.slice();
  const adjRange = sourceRange(adjunct);
  for (let index = 0; index < members.length; index++) {
    if (measuredOwner !== undefined && index !== measuredOwner) continue;
    if (index !== edge && !deferredPosition && (deferredSchedule || !distribute || !entirePhrase && members[index].phase !== phase ||
        entirePhrase && (index < domainStart || index > domainEnd))) continue;
    if (index !== edge && accompanimentAmount && accompanimentAmount.end <= event!.source.start &&
        selectedDoseAccompaniment(members[index].synsem, accompanimentAmount)) return undefined;
    if (index + 1 === edge && headSide === "left" && boundSchedule && members[edge].synsem.head.dose &&
        value.links.some(link => link.from === index && link.to === edge && link.kind === "coordination" && link.implicit) &&
        preparationBeforeDose(members[index], members[edge])) continue;
    if (index !== edge && boundOwnersSelected) {
      const actions = members[index].synsem.valence.instructionActions;
      let ownsBounds = true;
      for (const bound of selectedBounds!) {
        let owns = false;
        for (const action of actions ?? []) {
          if (action === bound.owner) { owns = true; break; }
        }
        if (!owns) { ownsBounds = false; break; }
      }
      if (!ownsBounds) continue;
    }
    if (index !== edge && headSide === "left" && !entirePhrase &&
        postposedAdjunctHasLocalTiming(members[index], members[edge], adjunct, context)) continue;
    if (index !== edge && calendarAmount) {
      const amount = doseSource(memberSigns.get(members[index])!);
      if (!amount || amount.start !== calendarAmount.start || amount.end !== calendarAmount.end) continue;
    }
    // A selected local origin closes this member's onset slot. The same
    // shared daughter still reaches the edge and members with an open origin.
    if (index !== edge && adjunct.synsem.valence.temporal?.independentPhaseOrigin &&
        members[index].synsem.valence.temporal?.independentPhaseOrigin) continue;
    if (index !== edge && adjunctHasCalRestriction && hasCalendarRestriction(members[index].synsem))
      continue;
    let selectedTargets = anatomical
      ? filterMatchingAnatomicalTargets(anatomical, members[index].synsem)
      : filterMatchingEventTargets(targets, members[index], hasPair, adjunct.synsem);
    // The adjacent recipient owns the complete calendar warning even when its
    // selected Amount/Time does not match. Only matching recipients inherit the
    // executable restriction; an unmatched target must not erase this source.
    // A conditional withholding target and its coordinated follow-up form
    // one guarded program. An unmatched sibling cannot inherit the rest of
    // that program independently of its actual withholding Action.
    if ((anatomical || targets) && index !== edge && !selectedTargets?.length && !shareManner &&
        !deferredPosition && !(choice && selectedDay && members[index].choice?.groupId === choice.groupId &&
          deferredWeekdayTarget(members[index], selectedDay))) continue;
    const unresolved = index === (allocationOwner ?? measuredOwner ?? edge) && Boolean(unresolvedTargets?.length);
    if (unresolved) {
      const merged = selectedTargets ? selectedTargets.slice() : [];
      for (let u = 0; u < unresolvedTargets!.length; u++) {
        merged.push(Object.assign({}, unresolvedTargets![u], { allocationUnresolved: true as const }));
      }
      selectedTargets = merged;
    }
    if (preparedCourse && index === edge) { changed = true; continue; }
    const original = memberSigns.get(members[index])!;
    if (index === edge && !completedCourseEdge && !mealRelation &&
        (headSide === "left" ? original.span.end === adjunct.span.start : adjunct.span.end === original.span.start) &&
        unfilledExteriorLink(adjunct, context, headSide, anatomical)) return undefined;
    if (index === edge && headSide === "left" && !completedCourseEdge && !mealRelation &&
        original.span.end === adjunct.span.start && adjunct.synsem.head.dose &&
        competingEdgeMethods(original.synsem, adjunct.synsem, context)) return undefined;
    if (index === edge && headSide === "right" && !completedCourseEdge && !mealRelation &&
        original.span.start === adjunct.span.end && adjunct.synsem.cont.coordinationMarker &&
        separateTimedSites(adjunct, original, context)) return undefined;
    // Only the direct recipient must pass this test. Nested daughters
    // may decline an extension without invalidating the whole member.
    const requiredHead = (index === edge || index === measuredOwner) && scope === composeSharedAdjunct &&
      !adjunct.synsem.head.schedule && adjunct.synsem.valence.instructionActions?.length &&
      canPlanNativeUnification(context.deps) && nativeDependencyOptions(context) &&
      negativeAdjunct(adjunct) && administration(original) ? "administration" : undefined;
    const selected = index === edge && completedCourseEdge ? completedCourseEdge
      : (anatomical || linkedAmount) && index !== edge ? inheritCalendarAdjunct(original, adjunct, selectedTargets!, context)
      : mealRelation ? refineMealPatternMember(original, adjunct, value.mealPattern!, mealRelation, context, headSide)
      : scope(original, adjunct, context, headSide, selectedTargets, unresolved, incompatible,
          !!continuation, index !== warningOwner, requiredHead);
    if (!selected || !closed(selected) || patternHead && !selectedDirectiveClosure(selected).closed) return undefined;
    if (index === edge && edge > 0 && distribute && !entirePhrase &&
        members[edge - 1] !== value.members[edge - 1] && adjunct.synsem.valence.temporal?.clocks?.length === 1 &&
        value.links.some(link => link.from === edge - 1 && link.to === edge && link.kind === "coordination") &&
        clockCrossesWarning(members[edge - 1].synsem, selected.synsem, adjunct.synsem.valence.temporal.clocks[0]))
      return undefined;
    // A local procedural Activity cannot simultaneously supply an unowned
    // administration Time to another conjunct. Test the actual selected
    // complement after attachment, while genuinely shared Times remain open.
    if (index === edge && edge > 0 && distribute && event?.timing?.schedule.activityTiming?.length &&
        event.representation === "instruction" && selected.synsem.head.schedule?.attachmentClass === "procedure") {
      const local = selected.synsem.cont.eventSelections?.[0];
      if (local?.owner && local.representation === "instruction" && local.timing === event.timing &&
          local.daughters === event.daughters && local.arguments?.[0]?.role === AdviceArgumentRole.Activity &&
          nestedProcedureTiming(selected.synsem, local.owner)) {
        for (let prior = 0; prior < edge; prior++) {
          if (members[prior] === value.members[prior]) continue;
          for (const inherited of members[prior].synsem.cont.eventSelections ?? [])
            if (inherited.representation === "schedule" && !inherited.owner && !inherited.administration &&
                inherited.timing === local.timing && inherited.daughters === local.daughters) return undefined;
        }
      }
    }
    // A completed negative directive may reclassify the former command as
    // a procedure. That member must still satisfy its original administration
    // admission before an existing regimen relation can retain it.
    if (negativeAdjunct(adjunct) && administration(original) && !administration(selected)) return undefined;
    // A late PreviousTime can complete the operator after its Amount.
    // That reading must join as a complete replacement, just as when
    // the same adjunct was selected before the independent delimiter.
    if (index > 0 && selected.synsem.cont.regimenAdjustment === "replace" &&
        selected.synsem.head.schedule?.timingReference === "previous") {
      for (const link of value.links)
        if (link.to === index && previousTimeReplacement(members[link.from], members[index], selected, link))
          return undefined;
    }
    // Completing an opaque coordinate or its unresolved nominal alternative
    // cannot turn the earlier warning's bare action into a positive member.
    // Retain the same actual implicit boundary admission after adjunction.
    if (index > 0 && selected.synsem.valence.instructionDirectives?.length) {
      for (const link of value.links) {
        if (link.to === index && link.kind === "coordination" && link.implicit &&
            hasUnresolvedWarningBoundary(members[link.from].synsem, selected.synsem, link.sourceRange))
          return undefined;
      }
    }
    // Whole-phrase scope and inherited recipients do not own a local qualifier.
    // Otherwise the actual adjacent recipient retains its authored local range.
    let scoped = distribute && (entirePhrase || index !== edge) &&
      selected.synsem.cont.clinicalAdjunct?.localRanges?.length
      ? { ...selected.synsem, cont: { ...selected.synsem.cont,
        clinicalAdjunct: { ...selected.synsem.cont.clinicalAdjunct,
          localRanges: localRangesOutsideSharedPredicate(original, adjunct) } } }
      : selected.synsem;
    if (distribute && index !== edge && scoped.cont.clinicalAdjunct) {
      scoped = addSharedClinicalAdjunctEvidence(scoped, value, index, edge, adjunct);
    }
    if (conjunction && index === edge) {
      // The marker was consumed by the guarded recipient. Keep both
      // selected endpoints so projection cannot introduce a sequence.
      const actions = scoped.valence.instructionActions;
      if (!actions?.length) return undefined;
      const occurrences = selectedActionOccurrences(actions);
      const warning = adjunct.synsem.valence.instructionConditionAntecedents![0];
      const selectedWarning = scoped.valence.instructionConditionAntecedents?.find(condition =>
        condition.predicate === warning.predicate && condition.sourceStart === warning.sourceStart &&
        condition.targetStart === warning.targetStart && condition.targetEnd === warning.targetEnd &&
        condition.frames.length === 1);
      const left = selectedWarning && occurrences.current(selectedWarning.frames[0]);
      const target = value.members[edge].synsem.valence.instructionConditionAntecedents![0];
      const right = occurrences.current(target.frames[0]);
      if (!left || !right || left === right) return undefined;
      scoped = { ...scoped, valence: { ...scoped.valence, instructionCoordinations: [
        ...(scoped.valence.instructionCoordinations ?? []),
        { left, right, coordination: "conjunction", sourceRange: conjunction }
      ] } };
    }
    const synsem = selectInheritedHeadAtAdjunction(value, index, scoped);
    if (headSide === "right" && synsem.head.method && synsem.head.schedule?.duration !== undefined &&
        openElapsedComplement(synsem)) return undefined;
    const prior = members[index];
    let courseLinks: HpsgUtteranceLink[] | undefined;
    if (course && index !== edge) {
      for (let l = 0; l < value.links.length; l++) {
        const link = value.links[l];
        if (index <= link.from && link.to <= edge &&
            members[link.from].phase === phase && members[link.to].phase === phase)
          (courseLinks ??= []).push(link);
      }
    }
    // The whole predicate owns its external source as an utterance adjunct.
    // Other recipients retain their actual clause extent for later composition.
    const recipient = entirePhrase && index !== edge &&
      (index === measuredOwner || anatomical || adjunct.synsem.valence.instructionCondition?.predicate)
      ? Object.assign({}, original, { evidence: selected.evidence }) : selected;
    let source = recipient;
    if (courseLinks?.length) {
      const tokenIndices: number[] = [];
      for (let t = 0; t < context.tokens.length; t++) {
        const tok = context.tokens[t];
        for (let l = 0; l < courseLinks.length; l++) {
          const sr = courseLinks[l].sourceRange;
          if (sr.start <= tok.sourceStart && tok.sourceEnd <= sr.end) { tokenIndices.push(tok.index); break; }
        }
      }
      source = Object.assign({}, recipient, {
        evidence: recipient.evidence.concat({ rule: "hpsg.cx.coordination.trailing-shared-course-duration", tokenIndices })
      });
    }
    members[index] = changedMember(prior, synsem, source);
    if (prior.daughters) {
      const daughters = extendMemberDaughters(prior.daughters, anatomical, targets,
        hasPair, adjunct, context, headSide, index, edge, unresolved, incompatible, scope);
      const scopedMember = Object.assign({}, members[index], { daughters });
      memberSigns.set(scopedMember, memberSigns.get(members[index])!);
      members[index] = scopedMember;
    }
    if (index === edge || !anatomical && targets && selectedTargets?.length) {
      members[index] = Object.assign({}, members[index], { sourceRange: {
        start: Math.min(members[index].sourceRange.start, adjRange.start),
        end: Math.max(members[index].sourceRange.end, adjRange.end)
      } });
      memberSigns.set(members[index], synsem === selected.synsem ? selected : Object.assign({}, selected, {
        synsem,
        fs: Object.assign({}, selected.fs, {
          features: Object.assign({}, selected.fs.features, { SYNSEM: synsemFeatureStructure(synsem) })
        })
      }));
    }
    changed = true;
  }
  if (!changed) return undefined;
  if (entirePhrase && (anatomical || eventTargetHasSite)) {
    // Recipient views of one actual Amount retain the same complete authored
    // clause extent. Only their selected clinical restrictions are distributed.
    for (let index = 0; index < members.length; index++) {
      const prior = value.members[index], binding = prior.synsem.head.dose?.actionBinding;
      if (!binding) continue;
      const bindingOrigin = selectedActionOrigin(binding.administration ?? binding.frame);
      const member = members[index];
      let source: HpsgUtteranceMember | undefined, synsem = member.synsem;
      for (let at = 0; at < members.length; at++) {
        const original = value.members[at], other = original.synsem.head.dose?.actionBinding;
        if (at === index || !other || other.argument !== binding.argument ||
            selectedActionOrigin(other.administration ?? other.frame) !== bindingOrigin ||
            original.sourceRange.start !== prior.sourceRange.start || original.sourceRange.end !== prior.sourceRange.end)
          continue;
        const recipient = members[at];
        if (!source && (recipient.sourceRange.start < prior.sourceRange.start || recipient.sourceRange.end > prior.sourceRange.end))
          source = recipient;
        // Refinement may already retain the whole source extent. Its actual
        // selected warning still belongs to each view of this same Amount.
        // Conditional recipients already retain their selected Action and If
        // scope. A calendar-only row copy would detach that scoped warning.
        if (!conditionalTargets) {
          const shared = shareCalendarAdvice(synsem, recipient.synsem, adjunct.synsem, context);
          if (!shared) return undefined;
          synsem = shared;
        }
      }
      if (!source && synsem === member.synsem) continue;
      const selected = synsem === member.synsem ? member : changedMember(member, synsem);
      const retained = source ? Object.assign({}, selected, { sourceRange: {
        start: Math.min(member.sourceRange.start, source.sourceRange.start),
        end: Math.max(member.sourceRange.end, source.sourceRange.end)
      } }) : selected;
      memberSigns.set(retained, memberSigns.get(selected)!);
      members[index] = retained;
    }
  }
  const group = members[edge].administrationGroup;
  if (group && distribute && (scheduleAdjunct(adjunct) || distributedOccurrenceCount(adjunct, members, group))) {
    let shareCount = true;
    for (let i = 0; i < value.members.length; i++) {
      const item = value.members[i];
      if (item.administrationGroup === group &&
          (item.synsem.head.schedule?.count !== undefined || item.synsem.head.schedule?.countMax !== undefined)) {
        shareCount = false;
        break;
      }
    }
    const allowance = sharedAllowance(members[edge], group, shareCount, members[edge].allowance);
    if (allowance) for (let index = 0; index < members.length; index++)
      if (members[index].administrationGroup === group) members[index] = selectAllowance(members[index], members[edge], allowance);
  }
  let adjuncts = value.adjuncts;
  if (value.pending && headSide === "left" && distribute && scheduleAdjunct(adjunct) && adjuncts) {
    let idx = -1;
    for (let i = 0; i < adjuncts.length; i++) {
      const sc = adjuncts[i];
      if (sc.boundaryPending && sc.to === edge && utteranceAdjunctSigns.get(sc)!.span.end === adjunct.span.start) {
        idx = i;
        break;
      }
    }
    if (idx >= 0) {
      const scope = adjuncts[idx], source = utteranceAdjunctSigns.get(scope)!;
      const selected = source.synsem === scope.synsem ? source : Object.assign({}, source, {
        synsem: scope.synsem,
        fs: Object.assign({}, source.fs, {
          features: Object.assign({}, source.fs.features, { SYNSEM: synsemFeatureStructure(scope.synsem) })
        })
      });
      const combined = composeAdjunct(selected, adjunct, context);
      if (combined && closed(combined)) {
        const complete = Object.assign({}, scope, { synsem: combined.synsem, sourceRange: sourceRange(combined) });
        utteranceAdjunctSigns.set(complete, combined);
        const nextAdj = adjuncts.slice();
        nextAdj[idx] = complete;
        adjuncts = nextAdj;
      }
    }
  }
  if (deferredSchedule) {
    if (adjuncts === value.adjuncts) {
      let from = -1;
      for (let i = 0; i < value.members.length; i++) if (value.members[i].phase === phase) { from = i; break; }
      const scope: HpsgUtteranceAdjunct = { synsem: adjunct.synsem, sourceRange: adjRange,
        from, to: edge, boundaryPending: true };
      utteranceAdjunctSigns.set(scope, adjunct);
      adjuncts = adjuncts ? adjuncts.concat(scope) : [scope];
    }
  } else if (entirePhrase && !localProgram &&
      !(headSide === "right" && domainStart === domainEnd && domainStart === edge &&
        locallyOwnedIndication(adjunct, members, value.links, edge))) {
    // A continuation already belongs to its program. Only a shared daughter
    // can extend its domain when another conjunct subsequently joins.
    const scope: HpsgUtteranceAdjunct = { synsem: adjunct.synsem, sourceRange: adjRange,
      from: domainStart, to: domainEnd };
    utteranceAdjunctSigns.set(scope, adjunct);
    adjuncts = adjuncts ? adjuncts.concat(scope) : [scope];
  }
  const next: HpsgUtterance = Object.assign({}, value, { members });
  if (mealRelation) next.mealPattern = Object.assign({}, value.mealPattern!, { relation: mealRelation });
  if (adjuncts) next.adjuncts = adjuncts;
  return next;
}

/** The fronted PRN daughter already belongs to its measured recipient.
 * A separately predicated administration on the other side of an independent
 * link closes its rightward scope. Its actual sign and source remain on the
 * member, even when it was the last daughter to compose. */
function locallyOwnedIndication(adjunct: HpsgSign, members: readonly HpsgUtteranceMember[],
  links: readonly HpsgUtteranceLink[], edge: number): boolean {
  const predicate = adjunct.synsem.valence.instructionCondition;
  if (!predicate?.prnReading?.conditional || !predicate.predicate || predicate.clinicalGuard ||
      edge + 1 >= members.length || !links.some(link => link.kind === "independent" &&
        link.from === edge && link.to === edge + 1)) return false;
  const member = members[edge], guard = measuredIndication(member.synsem);
  if (!guard || guard.predicate !== predicate.predicate || !selectedConditionPredicateSign(guard) ||
      guard.sourceStart !== member.sourceRange.start || guard.sourceStart !== predicate.sourceStart ||
      guard.sourceEnd > guard.targetStart || guard.targetEnd !== member.sourceRange.end ||
      member.choice || member.daughters) return false;
  const next = members[edge + 1], other = measuredIndication(next.synsem);
  return !!other && !next.choice && !next.daughters && other.sourceStart === next.sourceRange.start &&
    guard.targetEnd <= other.sourceStart && other.sourceEnd <= other.targetStart &&
    other.targetEnd === next.sourceRange.end && selectedActionOrigin(guard.frames[0]) !== selectedActionOrigin(other.frames[0]);
}

/** A closed independent warning owns its terminal delimiter without becoming
 * an administration. Its actual directive complements must already be local. */
function terminalInstruction(sign: HpsgSign): boolean {
  return negativeAdjunct(sign) && closed(sign) && selectedDirectiveClosure(sign).closed;
}

/** Withhold is an affirmative directive. Its selected Target and Time
 * belong to that same Action even when no administration precedes it. */
function localWithholdingDirective(sign: HpsgSign, selectedSense = false): boolean {
  const { head, valence, cont } = sign.synsem, actions = valence.instructionActions;
  if (head.method || head.dose || valence.site || valence.prn || cont.utterance ||
      cont.condition || cont.guard || actions?.length !== 1)
    return false;
  const action = actions[0], origin = selectedActionOrigin(action);
  if (action.span.start !== sign.tokens[0].sourceStart ||
      action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !valence.instructionDirectives?.some(directive => selectedActionOrigin(directive.frame) === origin))
    return false;
  if (action.predicate.semanticClass === "withhold-administration") return true;
  // A local Time or a caller-defined predicate can keep the general
  // Action wording. Require a withholding daughter of that exact head.
  return selectedSense && Boolean(valence.instructionWithholding?.some(daughter =>
    !daughter.requiresNegation && (daughter.frame.predicate.semanticClass === "withhold-administration" ||
      action.polarity !== AdvicePolarity.Negate && daughter.target.dose && !daughter.adviceOnly) &&
    selectedActionOrigin(daughter.frame) === origin));
}

/** A procedure can own a measured quantity without prescribing it.
 * An implicit utterance boundary closes that sign with its daughter
 * bindings intact. It does not introduce an administration or a link. */
function closedTerminalInstruction(sign: HpsgSign): boolean {
  if (terminalInstruction(sign)) return true;
  const { head, valence } = sign.synsem;
  if (!valence.instructionActions?.length || head.schedule && head.schedule.attachmentClass !== "procedure")
    return false;
  return (head.dose?.attachmentClass === "procedure" || localWithholdingDirective(sign, true)) &&
    closed(sign) && selectedDirectiveClosure(sign).closed;
}
/** The selected terminal delimiter closes the last authored constituent's source. */
function closeTerminalSource(
  members: readonly HpsgUtteranceMember[], terminal: HpsgSign
): readonly HpsgUtteranceMember[] | undefined {
  let index = members.length - 1;
  while (index >= 0 && members[index].authored === false) index--;
  if (index < 0) return members;
  const prior = members[index];
  const selected = clauseMother(memberSigns.get(prior)!, terminal, prior.synsem,
    "hpsg.cx.utterance.terminal-delimiter");
  if (!selected) return undefined;
  const daughters = prior.daughters && closeTerminalSource(prior.daughters, terminal);
  if (prior.daughters && !daughters) return undefined;
  const member: HpsgUtteranceMember = Object.assign({}, prior, {
    sourceRange: { start: prior.sourceRange.start, end: sourceRange(terminal).end }
  });
  if (daughters) member.daughters = daughters;
  memberSigns.set(member, selected);
  const result = members.slice();
  result[index] = member;
  return result;
}

/** Necessary daughter roles of each utterance construction. The low
 * five bits are the existing marker selection alternatives. Higher
 * bits distinguish closed bodies, open links and adjunct direction.
 * Agreement licenses a full composition attempt, including all native
 * ownership, position, scope and shared-identity checks. */
const enum UtteranceRole {
  Terminal = 32,
  Link = 64,
  Pending = 128,
  Juxtaposition = 256,
  TreatmentIndex = 512,
  Following = 1024,
  Warning = 2048,
  BeforePhrase = 4096,
  BeforePending = 8192,
  AfterPhrase = 16384,
  PreparationUse = 32768
}
function markerDomain(connective: NonNullable<HpsgUtterance["pending"]>): number {
  return 8 | (connective.kind === "coordination" ? 1 : connective.kind === "alternative" ? 2 :
    connective.kind === "sequence" ? 4 : connective.implicit ? 16 : 0);
}
function utteranceRoles(input: HpsgActiveConstraint): { left: number; right: number } {
  const active = input as UtteranceConstraint;
  const a = active.native, n = active.nativeConstraints;
  if (!a || !n) {
    const left = UtteranceRole.Terminal | UtteranceRole.AfterPhrase |
      (active.pending ? 0 : UtteranceRole.Pending | UtteranceRole.Juxtaposition);
    const right = UtteranceRole.Link | (active.pending
      ? UtteranceRole.Pending | UtteranceRole.BeforePending
      : UtteranceRole.Juxtaposition | UtteranceRole.BeforePhrase);
    return { left, right };
  }
  let left = n.connective ? markerDomain(n.connective) | UtteranceRole.Link : 0;
  let right = n.acceptsMarker;
  if (preparationDayChoice(a.synsem)) left |= UtteranceRole.PreparationUse;
  if (markedConsumer(a)) right |= UtteranceRole.PreparationUse;
  if (n.terminalBody) left |= UtteranceRole.Terminal;
  if (n.terminal) right |= UtteranceRole.Terminal;
  if (n.administration) {
    left |= UtteranceRole.Pending | UtteranceRole.TreatmentIndex;
    right |= UtteranceRole.Warning;
    if (n.independentlyTimedAmount) {
      left |= UtteranceRole.Juxtaposition;
      right |= UtteranceRole.Juxtaposition;
    }
    if (a.synsem.valence.temporal?.independentPhaseOrigin) right |= UtteranceRole.TreatmentIndex;
  } else if (!a.span.start && a.synsem.valence.instructionActions?.length === 1) {
    left |= UtteranceRole.Pending;
  }
  if (n.administration || weekdayProcedure(a) || independentInstructionBody(a)) left |= UtteranceRole.Following;
  if (n.adjunct) {
    left |= UtteranceRole.BeforePhrase;
    if (n.frontedPendingRight) left |= UtteranceRole.BeforePending;
    if (a.synsem.valence.instructionWithholding?.length) left |= UtteranceRole.Warning;
    right |= UtteranceRole.AfterPhrase | UtteranceRole.Following;
  }
  return { left, right };
}

interface NativeUtteranceConstraints {
  administration: boolean; independentlyTimedAmount: boolean;
  connective?: HpsgUtterance["pending"]; acceptsMarker: number;
  adjunct: boolean; terminal: boolean; terminalBody: boolean;
  frontedPendingRight: boolean;
}
/** Scalar daughters retain their Dose values through same-phase joins and
 * headless Clock/Route extension. Timed fusion requires equal values, so an
 * equal-value run bounds the width of any fused recipient in that fragment. */
interface LiteralDoseRun {
  first: number; last: number; prefix: number; suffix: number; widest: number;
}
/** A pending, headless weekday conjunct has one local recipient. Keep its
 * actual Day and Time domains correlated with that recipient. A string
 * denotes a single value, true denotes at least two distinct values. */
interface WeekdayPosition {
  day?: string | true; time?: string | true;
  firstDay: number; lastDay: number; firstTime: number; lastTime: number;
}
function schedulePosition(s: HpsgSynsem): WeekdayPosition | undefined {
  const { head, valence: v, cont } = s, schedule = head.schedule, t = v.temporal;
  if (!schedule || !t || head.method || head.dose || head.route || v.instructionAmounts?.length ||
      v.instructionActions?.length || v.instructionDirectives?.length || v.instructionWithholding?.length ||
      cont.instructionRelationMarkers?.length) return undefined;
  let day: string | true | undefined, time: string | true | undefined;
  for (const d of schedule.dayOfWeek ?? []) day = day === undefined || day === d ? d : true;
  for (const a of schedule.timeOfDay ?? schedule.when ?? []) time = time === undefined || time === a ? a : true;
  let firstDay = Infinity, lastDay = -1, firstTime = Infinity, lastTime = -1;
  for (const d of t.constraints ?? []) {
    if (d.owner) return undefined;
    firstDay = Math.min(firstDay, d.sourceRange.start);
    lastDay = Math.max(lastDay, d.sourceRange.start);
  }
  for (const a of t.clocks ?? t.eventAnchors ?? []) {
    if (a.owner || "administration" in a && a.administration) return undefined;
    firstTime = Math.min(firstTime, a.sourceRange.start);
    lastTime = Math.max(lastTime, a.sourceRange.start);
  }
  if (Boolean(day) !== (lastDay >= 0) || Boolean(time) !== (lastTime >= 0) ||
      !day && !time || cont.eventSelections?.some(e => e.owner || e.administration)) return undefined;
  return { day, time, firstDay, lastDay, firstTime, lastTime };
}
function positionUnion(a: WeekdayPosition, b: WeekdayPosition): WeekdayPosition | undefined {
  const day = !b.day || a.day === b.day ? a.day : a.day ? true : b.day;
  const time = !b.time || a.time === b.time ? a.time : a.time ? true : b.time;
  const firstDay = Math.min(a.firstDay, b.firstDay), lastDay = Math.max(a.lastDay, b.lastDay);
  const firstTime = Math.min(a.firstTime, b.firstTime), lastTime = Math.max(a.lastTime, b.lastTime);
  // The same strict overlap as alternatingWeekdayPositions. In the
  // single measured family there is no Object, phase or procedural scope.
  if (day === true && time === true &&
      Math.max(firstDay, firstTime) < Math.min(lastDay, lastTime)) return undefined;
  return { day, time, firstDay, lastDay, firstTime, lastTime };
}
/** Ordinary daughters have no whole-utterance certificate. Project only
 * the actual independent schedule and its local agreement features. With
 * no selecting head these terms cannot discharge an open marker or move
 * a temporal daughter into procedural scope. */
interface LocalPosition extends WeekdayPosition {
  following?: HpsgSign;
  timeEnd?: number;
  event?: EventTiming | true;
  marker?: TextRange;
}
function localPosition(sign: HpsgSign): LocalPosition | undefined {
  const s = sign.synsem, { head, valence, cont, nonlocal } = s;
  const schedule = head.schedule, temporal = valence.temporal;
  if (!schedule || !temporal || !onlyDefinedFields(head, ["schedule"]) ||
      !onlyDefinedFields(valence, ["temporal"]) ||
      !onlyDefinedFields(cont, ["clauseKind", "coordinationMarker", "eventSelections"]) ||
      !onlyDefinedFields(nonlocal, ["scopeRequirements"]) || nonlocal?.scopeRequirements?.length ||
      !onlyDefinedFields(schedule, ["dayOfWeek", "timeOfDay", "when", "sourceRanges", "attachmentClass"]) ||
      schedule.attachmentClass === "procedure" ||
      !onlyDefinedFields(temporal, ["coordinationRanges", "constraints", "eventAnchors", "clocks"])) return undefined;
  const event = schedule.when?.[0];
  if (event && (schedule.timeOfDay?.length || temporal.clocks?.length) ||
      !event && (temporal.eventAnchors?.length || cont.eventSelections?.length)) return undefined;
  for (const day of temporal.constraints ?? [])
    if (!day.value.dayOfWeek?.length || day.selectedScope === "procedure" || day.argument ||
        !onlyDefinedFields(day.value, ["dayOfWeek", "sourceRanges"])) return undefined;
  for (const clock of temporal.clocks ?? [])
    if (clock.selectedScope === "procedure" || clock.relation) return undefined;
  for (const anchor of temporal.eventAnchors ?? [])
    if (anchor.selectedScope === "procedure") return undefined;
  for (const e of cont.eventSelections ?? [])
    if (e.representation !== "schedule" || e.condition || e.inheritedAdministration || e.immediateBase ||
        !e.timing || e.timing.schedule.activityTiming?.length ||
        e.daughters.some(d => d.nominal.action)) return undefined;
  const active: LocalPosition | undefined = schedulePosition(s);
  if (active) {
    active.event = event && schedule.when!.length > 1 ? true : event;
    active.marker = cont.coordinationMarker?.sourceRange;
  }
  return active;
}

export const positionAgreement = {
  project: localPosition,
  governedCalendarDomain,
  incompatible(a: LocalPosition, b: LocalPosition): boolean {
    // Clock/Event refinement and broad/specific daypart qualification
    // can change the actual daughters. Retain both directions in full.
    if (a.event && b.event) {
      // Only single-event schedules can refine a daypart on either side.
      if (a.event !== true && b.event !== true &&
          (qualifiesDaypartEvent(a.event, b.event) || qualifiesDaypartEvent(b.event, a.event))) return false;
    } else if (a.event && b.time || b.event && a.time) {
      // A meal or matching daypart can modify a fixed Clock. Otherwise
      // the two actual Times survive independently in the schedule and
      // have the same alternating-weekday constraint as two Clocks.
      const event = a.event ?? b.event, clock = a.event ? b.time : a.time;
      if (!event || event === true || typeof clock !== "string") return false;
      const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
      if (range ? clockHourInRange(Number(clock.slice(0, 2)), range)
          : event !== EventTiming.Noon && event !== EventTiming["Before Sleep"]) {
        // A fixed Clock can refine a matching daypart only across a
        // compatible gap. The ordinary daughters concatenate their tokens.
        // An explicit intervening conjunction therefore survives in the
        // bridge tested by fixedClockEventAdjunctSynsem in either order.
        const join = a.following, marker = join?.synsem.cont.coordinationMarker;
        if (!range || !marker || marker.implicit || marker.coordination !== "conjunction" ||
            a.timeEnd === undefined || !join?.tokens.some(t =>
              a.timeEnd! <= t.sourceStart && t.sourceEnd <= b.firstTime &&
              coordinationConnectorKind(t.canonical ?? t.lower) === "conjunction")) return false;
      }
      for (const values of MEAL_TIMING_BY_RELATION.values())
        for (const timing of values.values()) if (timing === event) return false;
    }
    if (a.marker && b.marker && (a.marker.start !== b.marker.start || a.marker.end !== b.marker.end)) return true;
    return !positionUnion(a, b);
  }
};
interface UtteranceConstraint extends HpsgActiveConstraint {
  position?: WeekdayPosition;
  members: number;
  rankMode?: 4 | 5 | 6 | 7 | 8 | 9 | 12;
  actionCount?: number;
  literalDoseRun?: LiteralDoseRun;
  hasLiteralClock?: boolean;
  ownCore?: number;
  ownFull?: number;
  hasExternalRange?: boolean;
  native?: HpsgSign;
  nativeConstraints?: NativeUtteranceConstraints;
  identity?: number;
  pending?: HpsgUtterance["pending"];
  pendingIdentity?: number;
}
function joinedLiteralDoseRun(left: UtteranceConstraint, right: UtteranceConstraint): LiteralDoseRun | undefined {
  const a = left.literalDoseRun, b = right.literalDoseRun;
  if (!a || !b) return undefined;
  const adjacent = a.last === b.first;
  return {
    first: a.first, last: b.last,
    prefix: adjacent && a.prefix === left.members ? left.members + b.prefix : a.prefix,
    suffix: adjacent && b.suffix === right.members ? right.members + a.suffix : b.suffix,
    widest: Math.max(a.widest, b.widest, adjacent ? a.suffix + b.prefix : 0)
  };
}
function featureMaskBound(active: HpsgActiveConstraint): number {
  const state = active as UtteranceConstraint;
  // General heads and selected adjuncts can distribute through later joins.
  // Their finite boundary masks do not bound every recipient's features.
  if (state.rankMode === 12) return Infinity;
  // Every recipient may inherit the one affirmative administration Action.
  if (state.rankMode === 8 || state.rankMode === 9) return state.members * 6;
  // Mode six conserves one actual Action across all five-field members.
  if (state.rankMode === 6) return state.members * 5 + 1;
  // Multiple/distributed heads retain the bound from actual Action operations.
  if (state.rankMode === 7) return state.members * 5 + state.actionCount!;
  // The elementary family admits only Dose, Route, Schedule, Site and clause kind.
  return state.members * (state.rankMode ?? 5);
}
function constraintOwnedSourceBound(active: HpsgActiveConstraint): number | undefined {
  const state = active as UtteranceConstraint;
  if (state.hasExternalRange || state.ownCore === undefined || state.ownFull === undefined) return undefined;
  // A possible inherited route does not prove that every actual member accepted it.
  // Keep the full retained source envelope until that ownership is established.
  return state.ownFull;
}
function constraintIsPending(active: HpsgActiveConstraint): boolean {
  return Boolean((active as UtteranceConstraint).pending);
}
/** Primitive clinical ranges, including selected but not yet canonical sources. */
function potentialOwnedSourceRanges(
  sign: HpsgSign, context: HpsgClauseContext, sharedSources?: readonly TextRange[]
): { coreRanges: Array<{ start: number; end: number }>;
  procRouteRanges?: Array<{ start: number; end: number }> } | undefined {
  const tokens = context.tokens;
  const synsem = sign.synsem;
  // A bare marked Site can form a coordinated hull with an earlier recipient.
  // Its future intervening source is not bounded by this Site range alone.
  if (synsem.valence.site && synsem.cont.coordinationMarker &&
      !synsem.head.dose && !synsem.head.method && !synsem.head.schedule) return undefined;
  // A later withholding condition owns its whole selected target hull, whose
  // endpoints are not limited to this primitive head or medication nominal.
  const withholding = synsem.valence.instructionWithholding;
  if (!sharedSources && withholding) for (const member of withholding) {
    if (!member.adviceOnly && !member.calendarAdviceOnly) return undefined;
  }
  const excludeProcRoute = sign.type === "utterance-adjunct-phrase" &&
    synsem.head.route?.attachmentClass === "procedure" &&
    Boolean(synsem.head.route.sourceRange || synsem.head.route.sourceRanges?.length);
  const coreRanges: Array<{ start: number; end: number }> = [];
  let procRouteRanges: Array<{ start: number; end: number }> | undefined;
  if (!excludeProcRoute) {
    const owned = ownedClinicalSourceRanges(sign);
    for (let i = 0; i < owned.length; i++) coreRanges.push(owned[i]);
  } else {
    // Collect the same owned clinical ranges, holding the procedure-scoped route
    // separately because mergeRoute discards it on an administration with a route.
    const savedRoute = synsem.head.route;
    const stripped: HpsgSign = Object.assign({}, sign, {
      synsem: Object.assign({}, synsem, { head: Object.assign({}, synsem.head, { route: undefined }) })
    });
    const owned = ownedClinicalSourceRanges(stripped);
    for (let i = 0; i < owned.length; i++) coreRanges.push(owned[i]);
    procRouteRanges = savedRoute!.sourceRanges
      ? savedRoute!.sourceRanges.slice()
      : savedRoute!.sourceRange ? [savedRoute!.sourceRange] : undefined;
  }
  for (let i = 0; i < sign.evidence.length; i++) {
    const evidence = sign.evidence[i];
    if (evidence.scheduleFields?.length && evidence.tokenIndices.length) {
      let first = Infinity, last = -1;
      for (let j = 0; j < evidence.tokenIndices.length; j++) {
        const idx = evidence.tokenIndices[j];
        if (idx < first) first = idx;
        if (idx > last) last = idx;
      }
      if (tokens[first] && tokens[last]) coreRanges.push({
        start: tokens[first].sourceStart, end: tokens[last].sourceEnd
      });
    }
  }
  const clinical = synsem.cont.clinicalAdjunct;
  if (clinical) for (let i = 0; i < clinical.evidence.length; i++) {
    const r0 = clinical.evidence[i].ranges[0];
    if (r0) coreRanges.push(r0);
  }
  const cond = synsem.valence.instructionCondition;
  if (cond) {
    coreRanges.push({ start: cond.sourceStart, end: cond.sourceEnd });
  }
  const temporal = synsem.valence.temporal;
  if (temporal) {
    if (temporal.doseRanges) for (let i = 0; i < temporal.doseRanges.length; i++) coreRanges.push(temporal.doseRanges[i]);
    if (temporal.recurrenceRanges) for (let i = 0; i < temporal.recurrenceRanges.length; i++) coreRanges.push(temporal.recurrenceRanges[i]);
    if (temporal.durations) for (let i = 0; i < temporal.durations.length; i++) coreRanges.push(temporal.durations[i].sourceRange);
    if (temporal.clocks) for (let i = 0; i < temporal.clocks.length; i++) coreRanges.push(temporal.clocks[i].sourceRange);
    if (sharedSources) for (const anchor of temporal.eventAnchors ?? []) {
      coreRanges.push(anchor.sourceRange);
      if (anchor.phraseRange) coreRanges.push(anchor.phraseRange);
    }
  }
  // Retained Action arguments and measured daughters can become owned in an
  // utterance continuation before their ranges appear in canonical slots.
  for (const action of synsem.valence.instructionActions ?? []) {
    for (const argument of action.args) if (argument.span &&
      // Distributed affirmative heads have no intrinsic Duration.
      // Its temporal daughter, when present, owns the source. A
      // procedure nominal on its own supplies no clinical source.
      (!sharedSources && (argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Time) ||
       argument.role === AdviceArgumentRole.Destination)) {
      coreRanges.push(argument.span);
    }
  }
  for (const amount of synsem.valence.instructionAmounts ?? []) {
    if (amount.method?.sourceRange) coreRanges.push(amount.method.sourceRange);
    if (amount.method?.sourceRanges) for (const range of amount.method.sourceRanges) coreRanges.push(range);
    const binding = amount.dose.actionBinding;
    if (binding?.argument.span) coreRanges.push(binding.argument.span);
    if (binding?.nominal?.span) coreRanges.push(binding.nominal.span);
  }
  return { coreRanges, procRouteRanges };
}
function leafOwnedSourceBounds(
  sign: HpsgSign, context: HpsgClauseContext, sharedSources?: readonly TextRange[]
): { ownCore?: number; ownFull?: number; external: boolean } {
  const potential = potentialOwnedSourceRanges(sign, context, sharedSources);
  if (!potential) return { external: false };
  const { coreRanges, procRouteRanges } = potential;
  const tokens = context.tokens;
  const leafStart = tokens[sign.span.start]?.sourceStart ?? 0;
  const leafEnd = tokens[sign.span.end - 1]?.sourceEnd ?? 0;
  if (sharedSources) for (const r of sharedSources) {
    if (r.start < leafEnd && r.end > leafStart)
      coreRanges.push({ start: Math.max(r.start, leafStart), end: Math.min(r.end, leafEnd) });
  }
  let external = false;
  for (let i = 0; i < coreRanges.length; i++) {
    const r = coreRanges[i];
    if (r.start < leafStart || r.end > leafEnd) { external = true; break; }
  }
  if (!external && procRouteRanges) for (let i = 0; i < procRouteRanges.length; i++) {
    const r = procRouteRanges[i];
    if (r.start < leafStart || r.end > leafEnd) { external = true; break; }
  }
  if (external) return { ownCore: 0, ownFull: 0, external: true };
  const ownCore = sourceLength(coreRanges, tokens);
  const ownFull = procRouteRanges
    ? sourceLength(coreRanges.concat(procRouteRanges), tokens)
    : ownCore;
  return { ownCore, ownFull, external: false };
}
/** Literal Action/Clock composition only selects, copies or unions primitive
 * source ranges. Its certificate excludes Site/condition/calendar/Event hull
 * constructors. Count the entire primitive envelope once so retained Action
 * arguments outside a leaf do not make the family's source bound unknown. */
function literalActionOwnedSourceBound(
  context: HpsgClauseContext, signs: readonly HpsgSign[], rankFeatureLimit: number | undefined
): number | undefined {
  if (rankFeatureLimit !== 7) return undefined;
  const ranges: Array<{ start: number; end: number }> = [];
  for (const sign of signs) {
    const potential = potentialOwnedSourceRanges(sign, context);
    if (!potential) return undefined;
    for (const range of potential.coreRanges) ranges.push(range);
    if (potential.procRouteRanges)
      for (const range of potential.procRouteRanges) ranges.push(range);
  }
  return sourceLength(ranges, context.tokens);
}

/** Active readset: daughter category/closure, connector owner and boundary,
 * pending valence, member count and selected source bounds. Member interiors,
 * phase and scope stay on correlated edges and are checked by the native rule.
 * The elementary bound is four per member without a Site producer, else five.
 * The general bound remains open.
 * Numeric feature envelopes do not constrain either transition or bound. */
function elementaryLexicalFeatureBound(signs: readonly HpsgSign[]): 4 | 5 | undefined {
  let maximum: 4 | 5 = 4;
  for (const sign of signs) {
    if (sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return undefined;
    const { head, valence, cont, nonlocal } = sign.synsem;
    // Within this certified family, Site composition only copies or merges
    // actual Site daughters. Event recipient sharing requires a Method/Action,
    // which the complete family check below excludes.
    if (valence.site) maximum = 5;
    for (const key of Object.keys(head) as Array<keyof typeof head>) {
      if (head[key] !== undefined && key !== "dose" && key !== "route" && key !== "schedule") return undefined;
    }
    for (const key of Object.keys(valence) as Array<keyof typeof valence>) {
      if (valence[key] !== undefined && key !== "site" && key !== "temporal") return undefined;
    }
    for (const key of Object.keys(cont) as Array<keyof typeof cont>) {
      if (cont[key] !== undefined && key !== "clauseKind" && key !== "coordinationMarker" &&
          key !== "instructionRelationMarkers" && key !== "eventSyntax") return undefined;
    }
    if (nonlocal?.scopeRequirements?.length || head.dose?.actionBinding || head.dose?.allocation ||
        valence.site?.coordination || valence.site?.lateralComplement || valence.site?.actionOwner || valence.site?.administrationOwner)
      return undefined;
    // The Site-coordination schema can turn this marked fragment into a
    // three-field Site during a pending recipient extension.
    if (valence.site && cont.coordinationMarker && !head.dose && !head.schedule) return undefined;
    const schedule = head.schedule;
    // Fixed-clock meal qualification can add an instruction during composition.
    // Those declared meal values require the general family bound.
    if (schedule?.when?.length) {
      for (const values of MEAL_TIMING_BY_RELATION.values())
        for (const value of values.values())
          if (schedule.when.indexOf(value) >= 0) return undefined;
    }
    if (schedule?.repeatCycle || schedule?.calendarEvents?.length || schedule?.dayOfWeek?.length ||
        schedule?.dayOfMonth?.length || schedule?.boundsStart || schedule?.boundsEnd || schedule?.activityTiming?.length ||
        schedule?.eventAlternatives?.length || schedule?.cycleDayConstraint ||
        schedule?.timingReference === "previous-weekday-complement") return undefined;
  }
  return maximum;
}
/** A completed ordinary family with one located administration Action and
 * literal Clock complements conserves that Action across utterance joins.
 * Omitted Methods can be inherited, so each member has five scalar fields;
 * the one authored Action contributes once across the complete derivation.
 * Event, choice, calendar, preparation and shared Action adjunct producers
 * remain outside this certificate and retain the open general bound. */
function singleActionClockFeatureBound(
  context: HpsgClauseContext, signs: readonly HpsgSign[]
): 6 | undefined {
  const only = (value: object | undefined, keys: readonly string[]): boolean => {
    if (!value) return true;
    for (const key in value)
      if ((value as Record<string, unknown>)[key] !== undefined && keys.indexOf(key) < 0) return false;
    return true;
  };
  let origin: AdviceFrame | undefined, hasAction = false, hasMethod = false;
  const owner = (frame: AdviceFrame): boolean => {
    if (!only(frame, ["predicate", "force", "args", "span", "sourceText", "polarity", "relation", "sequenceIndex"]) ||
        frame.predicate.semanticClass !== "administration" || frame.force !== AdviceForce.Sequence ||
        frame.relation && frame.relation !== AdviceRelation.On ||
        frame.polarity || frame.args.some(argument => argument.role !== AdviceArgumentRole.Object &&
          argument.role !== AdviceArgumentRole.Amount && argument.role !== AdviceArgumentRole.Time)) return false;
    const selected = selectedActionOrigin(frame);
    if (origin && selected !== origin) return false;
    origin = selected;
    return true;
  };
  const method = (value: HpsgSynsem["head"]["method"]): boolean => !value ||
    value.headClass === "administration" && only(value,
      ["verb", "headClass", "text", "textElement", "coding", "sourceRange", "sourceRanges"]);
  const amount = (value: HpsgSynsem["head"]["dose"]): boolean => {
    if (!value) return true;
    if (!only(value, ["value", "unit", "actionBinding"]) ||
        typeof value.value !== "number" || !Number.isFinite(value.value)) return false;
    const binding = value.actionBinding;
    return !binding || only(binding, ["frame", "argument"]) &&
      binding.argument.role === AdviceArgumentRole.Amount && owner(binding.frame);
  };
  for (const sign of signs) {
    const { head, valence, cont, nonlocal } = sign.synsem;
    if (sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
        !only(head, ["method", "dose", "route", "schedule"]) ||
        !only(valence, ["temporal", "instructionActions", "instructionDirectives", "instructionAmounts"]) ||
        !only(cont, ["clauseKind", "coordinationMarker", "eventSyntax"]) ||
        !only(nonlocal, ["scopeRequirements"]) || nonlocal?.scopeRequirements?.length ||
        cont.clauseKind && cont.clauseKind !== "administration" ||
        !method(head.method) || !amount(head.dose) ||
        !only(head.route, ["code", "text", "sourceRange", "sourceRanges", "productFormKey", "attachmentClass"]) ||
        head.route?.attachmentClass && head.route.attachmentClass !== "administration" ||
        !only(head.schedule, ["timeOfDay", "sourceRanges", "attachmentClass"]) ||
        head.schedule?.attachmentClass && head.schedule.attachmentClass !== "administration" ||
        !only(valence.temporal, ["doseRanges", "clocks"])) return undefined;
    if (head.method) hasMethod = true;
    if (cont.coordinationMarker && cont.coordinationMarker.coordination !== "conjunction") return undefined;
    if (valence.instructionActions?.length) {
      if (valence.instructionActions.length !== 1 ||
          !administration(sign) && selectedDirectiveClosure(sign).closed) return undefined;
      const frame = valence.instructionActions[0];
      if (!owner(frame)) return undefined;
      const range = intrinsicActionDirective(selectedActionOrigin(frame))?.head;
      const start = context.tokens[sign.span.start]?.sourceStart, end = context.tokens[sign.span.end - 1]?.sourceEnd;
      if (!range || start === undefined || end === undefined ||
          range.start < start || range.end > end || range.end <= range.start) return undefined;
      hasAction = true;
    }
    for (const directive of valence.instructionDirectives ?? [])
      if (!only(directive, ["frame", "head"]) || !owner(directive.frame)) return undefined;
    for (const selected of valence.instructionAmounts ?? [])
      if (!only(selected, ["dose", "method"]) || !amount(selected.dose) || !method(selected.method)) return undefined;
    for (const clock of valence.temporal?.clocks ?? []) {
      if (!only(clock, ["values", "arguments", "sourceRange", "selectedScope", "owner"]) ||
          clock.selectedScope && clock.selectedScope !== "administration" ||
          clock.owner && !owner(clock.owner) ||
          clock.arguments?.some(argument => argument.role !== AdviceArgumentRole.Time)) return undefined;
    }
    const syntax = cont.eventSyntax;
    if (syntax) {
      if (syntax.kind === "head") {
        if (!only(syntax, ["kind", "heads"]) || syntax.heads.some(value =>
          value.argumentRelation !== AdviceRelation.On || !only(value, ["start", "end", "argumentRelation"]))) return undefined;
      } else if (syntax.kind === "nominal") {
        if (!only(syntax, ["kind", "nominal"]) || syntax.nominal.kind !== "opaque" ||
            !only(syntax.nominal, ["start", "end", "kind", "argument", "lead", "specificity"]) ||
            syntax.nominal.argument?.role !== AdviceArgumentRole.Object) return undefined;
      } else if (syntax.kind === "connector") {
        if (!only(syntax, ["kind", "connector", "coordination"]) ||
            syntax.connector !== "and" || syntax.coordination !== "conjunction") return undefined;
      } else return undefined;
    }
  }
  return hasAction && hasMethod ? 6 : undefined;
}

/** Scalar foreign-owned Amounts and native Action coordinations do not add
 * another feature category. Actual adjuncts may copy their Action frames;
 * mode seven carries that multiplicity through the native abstract operations. */
function multipleActionClockFeatureBound(
  context: HpsgClauseContext, signs: readonly HpsgSign[]
): 7 | undefined {
  const only = (value: object | undefined, keys: readonly string[]): boolean => {
    if (!value) return true;
    for (const key in value)
      if ((value as Record<string, unknown>)[key] !== undefined && keys.indexOf(key) < 0) return false;
    return true;
  };
  let hasAction = false, hasMethod = false;
  const owner = (frame: AdviceFrame): boolean => {
    if (!only(frame, ["predicate", "force", "args", "span", "sourceText", "polarity", "relation", "sequenceIndex"]) ||
        frame.predicate.semanticClass !== "administration" || frame.force !== AdviceForce.Sequence ||
        frame.relation && frame.relation !== AdviceRelation.On ||
        frame.polarity || frame.args.some(argument => argument.role !== AdviceArgumentRole.Object &&
          argument.role !== AdviceArgumentRole.Amount && argument.role !== AdviceArgumentRole.Time)) return false;
    return true;
  };
  const method = (value: HpsgSynsem["head"]["method"]): boolean => !value ||
    value.headClass === "administration" && only(value,
      ["verb", "headClass", "text", "textElement", "coding", "sourceRange", "sourceRanges"]);
  const amount = (value: HpsgSynsem["head"]["dose"]): boolean => {
    if (!value) return true;
    if (!only(value, ["value", "unit", "actionBinding", "attachmentClass"]) ||
        value.attachmentClass && value.attachmentClass !== "administration" && value.attachmentClass !== "procedure" ||
        typeof value.value !== "number" || !Number.isFinite(value.value)) return false;
    const binding = value.actionBinding;
    return !binding || only(binding, ["frame", "argument"]) &&
      binding.argument.role === AdviceArgumentRole.Amount && owner(binding.frame);
  };
  for (const sign of signs) {
    const { head, valence, cont, nonlocal } = sign.synsem;
    if (sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
        !only(head, ["method", "dose", "route", "schedule"]) ||
        !only(valence, ["temporal", "instructionActions", "instructionDirectives", "instructionAmounts", "instructionCoordinations"]) ||
        !only(cont, ["clauseKind", "coordinationMarker", "eventSyntax"]) ||
        !only(nonlocal, ["scopeRequirements"]) || nonlocal?.scopeRequirements?.length ||
        cont.clauseKind && cont.clauseKind !== "administration" ||
        !method(head.method) || !amount(head.dose) ||
        !only(head.route, ["code", "text", "sourceRange", "sourceRanges", "productFormKey", "attachmentClass"]) ||
        head.route?.attachmentClass && head.route.attachmentClass !== "administration" ||
        !only(head.schedule, ["timeOfDay", "sourceRanges", "attachmentClass"]) ||
        head.schedule?.attachmentClass && head.schedule.attachmentClass !== "administration" ||
        !only(valence.temporal, ["doseRanges", "clocks"])) return undefined;
    if (head.method) hasMethod = true;
    if (cont.coordinationMarker && cont.coordinationMarker.coordination !== "conjunction") return undefined;
    if (valence.instructionActions?.length) {
      const start = context.tokens[sign.span.start]?.sourceStart, end = context.tokens[sign.span.end - 1]?.sourceEnd;
      for (const frame of valence.instructionActions) {
        if (!owner(frame)) return undefined;
        const range = intrinsicActionDirective(selectedActionOrigin(frame))?.head;
        if (!range || start === undefined || end === undefined ||
            range.start < start || range.end > end || range.end <= range.start) return undefined;
      }
      hasAction = true;
    }
    for (const coordination of valence.instructionCoordinations ?? [])
      if (!only(coordination, ["left", "right", "coordination", "sourceRange"]) ||
          coordination.coordination !== "conjunction" ||
          !owner(coordination.left) || !owner(coordination.right)) return undefined;
    for (const directive of valence.instructionDirectives ?? [])
      if (!only(directive, ["frame", "head"]) || !owner(directive.frame)) return undefined;
    for (const selected of valence.instructionAmounts ?? [])
      if (!only(selected, ["dose", "method"]) || !amount(selected.dose) || !method(selected.method)) return undefined;
    for (const clock of valence.temporal?.clocks ?? []) {
      if (!only(clock, ["values", "arguments", "sourceRange", "selectedScope", "owner"]) ||
          clock.selectedScope && clock.selectedScope !== "administration" ||
          clock.owner && !owner(clock.owner) ||
          clock.arguments?.some(argument => argument.role !== AdviceArgumentRole.Time)) return undefined;
    }
    const syntax = cont.eventSyntax;
    if (syntax) {
      if (syntax.kind === "head") {
        if (!only(syntax, ["kind", "heads"]) || syntax.heads.some(value =>
          value.argumentRelation !== AdviceRelation.On || !only(value, ["start", "end", "argumentRelation"]))) return undefined;
      } else if (syntax.kind === "nominal") {
        if (!only(syntax, ["kind", "nominal"]) || syntax.nominal.kind !== "opaque" ||
            !only(syntax.nominal, ["start", "end", "kind", "argument", "lead", "specificity"]) ||
            syntax.nominal.argument?.role !== AdviceArgumentRole.Object) return undefined;
      } else if (syntax.kind === "connector") {
        if (!only(syntax, ["kind", "connector", "coordination"]) ||
            syntax.connector !== "and" || syntax.coordination !== "conjunction") return undefined;
      } else return undefined;
    }
  }
  return hasAction && hasMethod ? 7 : undefined;
}
/** A measured affirmative head may distribute its Action across qualified
 * Times. Unlike the one-occurrence bound, allow that Action on every daughter.
 * This certificate examines all ordinary signs including competing readings.
 * All Times are clocks or all are direct schedule Events. No member can
 * introduce a second head, a condition, a Site or an Activity.
 * Joins add their daughter counts, fusion retains the daughters, and an
 * adjunct can only fill the six slots of its existing recipients. */
function distributedTimeFamily(context: HpsgClauseContext, signs: readonly HpsgSign[], lexical = false): 8 | 9 | false {
  if (!canPlanNativeUnification(context.deps) || !nativeDependencyOptions(context)) return false;
  // A lexical Amount may have competing nominal and selected
  // arguments. A Duration may be either a nominal or a Schedule.
  // These affect ownership and score, but neither creates a new
  // recipient or predicate. Keep their position agreement open.
  let general = false;
  let owner: AdviceFrame | undefined;
  let days = false, clock = false, event = false, inRelation = false, measured = false;
  const admits = (frame: AdviceFrame): boolean => {
    if (frame.predicate.semanticClass !== "administration" || frame.force !== AdviceForce.Sequence ||
        frame.polarity || frame.relation && frame.relation !== AdviceRelation.On && frame.relation !== AdviceRelation.In ||
        !onlyDefinedFields(frame, ["predicate", "force", "args", "span", "sourceText", "relation", "sequenceIndex"])) return false;
    for (const arg of frame.args) {
      if (arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Time) continue;
      if (arg.role === AdviceArgumentRole.Duration && arg.quantity && arg.span && !selectedActionLocalDuration(frame) ||
          arg.role === AdviceArgumentRole.Object && arg.span && !arg.relation && !arg.coding &&
          !arg.codings?.length && !arg.conceptId && frame.args.some(a => a.role === AdviceArgumentRole.Amount &&
            a.span && a.span.start >= arg.span!.start && a.span.end === arg.span!.end)) {
        general = true;
        continue;
      }
      return false;
    }
    const origin = selectedActionOrigin(frame);
    if (owner && origin !== owner) return false;
    if (frame.relation === AdviceRelation.In) inRelation = true;
    owner = origin;
    return true;
  };
  const method = (m: HpsgSynsem["head"]["method"]) => !m || m.headClass === "administration" &&
    onlyDefinedFields(m, ["verb", "headClass", "text", "textElement", "coding", "sourceRange", "sourceRanges"]);
  const amount = (d: HpsgSynsem["head"]["dose"]) => {
    if (!d) return true;
    const binding = d.actionBinding;
    return onlyDefinedFields(d, ["value", "unit", "actionBinding", "attachmentClass"]) &&
      typeof d.value === "number" && Number.isFinite(d.value) && d.attachmentClass !== "procedure" &&
      (!binding || onlyDefinedFields(binding, ["frame", "argument"]) &&
        binding.argument.role === AdviceArgumentRole.Amount && admits(binding.frame));
  };
  // Direct Event nominals occupy the schedule slot already counted for a
  // clock. Exclude offsets, Activity readings, added relations, coordinated
  // complements and alternate owners throughout the ordinary inventory.
  const direct = (value: EventTiming) => DOSE_TARGET_DAYPART_CLOCK_RANGES.has(value) ||
    value === EventTiming.Noon || value === EventTiming["Before Sleep"];
  const anchor = (a: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]>[number]) => {
    if (!onlyDefinedFields(a, ["event", "nominalEvent", "phraseRange", "sourceRange", "bare",
        "selectedScope", "administration", "owner"]) || a.selectedScope === "procedure" ||
        !onlyDefinedFields(a.administration, ["head"]) || a.nominalEvent !== a.event || !direct(a.event)) return false;
    if (!a.owner) return true;
    // A selected Time can retain the same Action on its anchor.
    // Its source enters the shared projection with the other Times.
    general = true;
    return a.selectedScope === "administration" && admits(a.owner) && a.owner.args.some(arg =>
      arg.role === AdviceArgumentRole.Time && arg.span?.start === a.sourceRange.start &&
        arg.span.end === a.sourceRange.end);
  };
  const selected = (e: HpsgEventSelection): boolean => {
    if (e.kind !== "complement" || e.representation !== "schedule" || !e.timing ||
        e.daughters.length !== 1 || e.owner && !admits(e.owner) ||
        !onlyDefinedFields(e, ["kind", "start", "end", "source", "sourceText", "daughters", "timing", "owner",
          "representation", "administration"]) || !onlyDefinedFields(e.administration, ["head"]) ||
        !onlyDefinedFields(e.timing, ["schedule", "anchors", "arguments", "instruction"]) ||
        !onlyDefinedFields(e.timing.schedule, ["sourceRanges", "when"]) ||
        e.timing.anchors?.some(a => !anchor(a)) || e.timing.arguments.some(a => a.role !== AdviceArgumentRole.Time))
      return false;
    const d = e.daughters[0], n = d.nominal, w = e.timing.schedule.when;
    return onlyDefinedFields(d, ["start", "end", "nominal", "argumentRelation", "connector"]) &&
      (d.argumentRelation === AdviceRelation.On || d.argumentRelation === AdviceRelation.In) &&
      n.kind === "event" && n.argument?.role === AdviceArgumentRole.Time &&
      onlyDefinedFields(n, ["start", "end", "kind", "event", "lead", "argument", "specificity"]) &&
      onlyDefinedFields(n.event, ["timing", "length"]) && w?.length === 1 &&
      n.event?.timing === w[0] && direct(w[0]);
  };
  for (const sign of signs) {
    const { head, valence: v, cont, nonlocal } = sign.synsem;
    if (sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) {
      if (sign.span.start !== 0 || !head.dose?.actionBinding || !v.instructionActions?.length ||
          sign.consumedTokenIndices.length > sign.span.end ||
          sign.consumedTokenIndices.some(i => i < 0 || i >= sign.span.end)) return false;
      general = true;
    }
    if (v.nominalArgument) {
      if (sign.type !== "procedure-duration-sign" || v.nominalArgument.role !== AdviceArgumentRole.Duration ||
          !v.nominalArgument.quantity || !v.nominalArgument.span || !onlyDefinedFields(head, []) ||
          !onlyDefinedFields(cont, []) || !onlyDefinedFields(v, ["nominalArgument"]) || nonlocal) return false;
      general = true;
      continue;
    }
    if (v.temporal?.durations || head.schedule?.duration !== undefined || head.schedule?.durationUnit !== undefined) {
      const ds = v.temporal?.durations;
      if (ds?.length !== 1 || ds[0].kind !== "duration" ||
          !onlyDefinedFields(ds[0], ["kind", "sourceRange", "introducer", "relation", "selectedScope"]) ||
          !head.schedule?.durationUnit || !head.schedule.duration) return false;
      general = true;
    }
    if (!onlyDefinedFields(head, ["method", "route", "dose", "schedule"]) ||
        !onlyDefinedFields(v, ["temporal", "instructionActions", "instructionAmounts",
          "instructionWithholding", "instructionDirectives"]) ||
        !onlyDefinedFields(cont, ["clauseKind", "coordinationMarker", "eventSyntax", "eventSelections", "instructionRelationMarkers"]) ||
        !onlyDefinedFields(nonlocal, ["scopeRequirements"]) || nonlocal?.scopeRequirements?.length ||
        cont.clauseKind && cont.clauseKind !== "administration" ||
        !method(head.method) || !amount(head.dose) ||
        !onlyDefinedFields(head.route, ["code", "text", "sourceRange", "sourceRanges", "productFormKey", "attachmentClass"]) ||
        head.route?.attachmentClass === "procedure" ||
        !onlyDefinedFields(head.schedule, ["dayOfWeek", "timeOfDay", "when", "duration", "durationUnit", "sourceRanges", "attachmentClass"]) ||
        head.schedule?.attachmentClass === "procedure" ||
        !onlyDefinedFields(v.temporal, ["doseRanges", "coordinationRanges", "clocks", "eventAnchors", "constraints", "durations"])) return false;
    if (cont.coordinationMarker && cont.coordinationMarker.coordination !== "conjunction") {
      if (cont.coordinationMarker.coordination !== "disjunction") return false;
      general = true;
    }
    if (cont.instructionRelationMarkers?.length && (sign.type !== "connector-sign" ||
        sign.span.end !== context.limit || cont.instructionRelationMarkers.some(r =>
          !r.implicit || r.kind !== AdviceRelation.Then))) return false;
    if (head.schedule?.timeOfDay?.length) clock = true;
    if (head.schedule?.when?.length) {
      if (!head.schedule.when.every(direct)) return false;
      event = true;
    }
    for (const a of v.temporal?.eventAnchors ?? []) {
      if (!anchor(a)) return false;
      event = true;
    }
    for (const e of cont.eventSelections ?? []) {
      if (!selected(e)) return false;
      event = true;
    }
    if (cont.eventSyntax?.kind === "phrase") {
      if (sign.type !== "event-complement-phrase" || head.method || head.dose || head.route ||
          !head.schedule?.when?.length || cont.eventSelections?.length !== 1 ||
          cont.eventSyntax.selection !== cont.eventSelections[0]) return false;
    } else if (cont.eventSyntax && (head.method || head.dose || head.schedule || head.route ||
        v.temporal || v.instructionActions?.length || cont.coordinationMarker ||
        sign.type === "connector-sign" || administration(sign) || eventFragment(sign))) return false;
    const action = v.instructionActions?.[0];
    if (action || head.method || v.instructionWithholding?.length || v.instructionDirectives?.length) {
      if (!action || v.instructionActions!.length !== 1 || !admits(action) || sign.span.start !== 0 ||
          !head.method?.sourceRange || !selectedActionOwnsMethod(action, head.method)) return false;
      if (head.dose?.actionBinding) measured = true;
    }
    for (const directive of v.instructionDirectives ?? [])
      if (!onlyDefinedFields(directive, ["frame", "head"]) || !admits(directive.frame)) return false;
    // A provisional target that requires negation has no licensed negative
    // selector in this family. No new predicate hull can become owned.
    for (const w of v.instructionWithholding ?? [])
      if (!w.requiresNegation || !admits(w.frame)) return false;
    for (const m of v.instructionAmounts ?? [])
      if (!onlyDefinedFields(m, ["dose", "method"]) || !amount(m.dose) || !method(m.method)) return false;
    for (const t of v.temporal?.clocks ?? []) {
      if (!onlyDefinedFields(t, ["sourceRange", "values", "arguments", "selectedScope", "owner"]) ||
          t.selectedScope === "procedure" || t.owner && !admits(t.owner) ||
          t.arguments?.some(arg => arg.role !== AdviceArgumentRole.Time)) return false;
      clock = true;
    }
    for (const d of v.temporal?.constraints ?? []) {
      if (!onlyDefinedFields(d, ["sourceRange", "value", "selectedScope", "owner"]) ||
          !onlyDefinedFields(d.value, ["dayOfWeek", "sourceRanges"]) || !d.value.dayOfWeek?.length ||
          d.selectedScope === "procedure" || d.owner && !admits(d.owner)) return false;
      days = true;
    }
  }
  if (!days || !lexical && !measured || !(clock || event)) return false;
  return general || clock && (event || inRelation) ? 9 : 8;
}

/** A Time argument can extend beyond its selecting Method's current span.
 * Every complete proof tiles the input with native leaves. Project all such
 * ranges onto each leaf before adding disjoint source lengths. */
function sharedTimeSources(signs: readonly HpsgSign[]): TextRange[] {
  const sources: TextRange[] = [];
  for (const sign of signs) {
    const action = sign.synsem.valence.instructionActions?.[0];
    if (!action) continue;
    for (const arg of action.args) {
      if (arg.role !== AdviceArgumentRole.Time || !arg.span) continue;
      const span = arg.span;
      if (!sources.some(r => r.start === span.start && r.end === span.end)) sources.push(span);
    }
  }
  return sources;
}

/** A calendar can take an entire coordinated vector as its complement.
 * The explicit join immediately after a lexical weekday cannot be part
 * of an Event. It is not a clinical range of its own. The only way to
 * own it is to extend a preceding calendar governor over another Day.
 * Require that constituent only while competing for full source. */
function governedCalendarDomain(context: HpsgClauseContext, signs: readonly HpsgSign[], link: HpsgSign) {
  const { tokens, limit } = context, join = link.span.start;
  if (link.synsem.cont.coordinationMarker?.implicit || !distributedTimeFamily(context, signs, true)) return;
  let day: HpsgSign | undefined, through = limit + 1, terminal = limit;
  for (const sign of signs) {
    const { start, end } = sign.span;
    const calendar = sign.synsem.head.schedule?.dayOfWeek?.length;
    if (start < join && end >= join) {
      if (day || end !== join || sign.type !== "schedule-sign" || !calendar) return;
      day = sign;
    }
    if (calendar) {
      if (end < join || start >= join && start < link.span.end) return;
      if (start >= link.span.end) through = Math.min(through, end);
    }
    if (sign.synsem.cont.instructionRelationMarkers?.length) terminal = start;
  }
  if (!day || through > terminal) return;
  const governor = signs.find(s => s.span.end === day.span.start && isCalendarGovernor(s.synsem.cont.eventSyntax));
  if (!governor || governor.span.start + 1 !== day.span.start) return;
  const from = governor.span.start;
  const deferred = new Set<HpsgSign>();
  for (const sign of signs) {
    const { start, end } = sign.span, s = sign.synsem;
    if (start < from && end > from || start < day.span.start && end > day.span.start) return;
    if (start === from && end === day.span.start && sign.type === "connector-sign" &&
        onlyDefinedFields(s.head, []) && onlyDefinedFields(s.valence, []) &&
        onlyDefinedFields(s.cont, []) && onlyDefinedFields(s.nonlocal, [])) deferred.add(sign);
    // A final Duration nominal lacks a local selector in this family.
    // Retain every Schedule and its alternative attachments.
    if (sign.type === "procedure-duration-sign" && start >= through && end === terminal) deferred.add(sign);
  }
  const touches = (r: TextRange, a: number, b: number) =>
    r.start < tokens[b - 1].sourceEnd && r.end > tokens[a].sourceStart;
  for (const range of sharedTimeSources(signs)) {
    if (touches(range, join, link.span.end)) return;
    for (const sign of deferred) if (touches(range, sign.span.start, sign.span.end)) return;
  }
  let size = 0;
  for (let i = 0; i < terminal; i++) {
    if (tokens[i].sourceStart >= tokens[i].sourceEnd) return;
    size += tokens[i].sourceEnd - tokens[i].sourceStart;
  }
  const admits = (start: number, end: number) => start > from || end <= from || end >= through;
  return {
    admits, admitsStaged: admits, deferred,
    admitsDaughters: (left: HpsgSign, right: HpsgSign) => !deferred.has(left) && !deferred.has(right),
    unrestricted(start: number, end: number) {
      if (start <= from && end > from) return false;
      for (const sign of deferred) if (start < sign.span.end && end > sign.span.start) return false;
      return true;
    },
    owns(root: HpsgSign) {
      return sourceLength(ownedClinicalSourceRanges(root, false), tokens.slice(0, terminal)) === size;
    }
  };
}

function utteranceMemberRankBound(context: HpsgClauseContext, signs: readonly HpsgSign[]): number | undefined {
  let hasConnector = false;
  for (let i = 0; i < signs.length; i++) {
    if (signs[i].type === "connector-sign") { hasConnector = true; break; }
  }
  // Single-clause inputs without connectors cannot trigger multi-clause
  // utterance packing; avoid staging/order-recording overhead on ordinary EN/TH.
  if (!hasConnector) return undefined;
  // Closed procedure sequences can expose connector signs without
  // any administration to stage. Execute the same utterance rule directly
  // on these native charts so their local directive proof can saturate.
  if (context.clinicalCache.closedProcedureCover) {
    let administrationCandidate = false;
    for (const sign of signs) {
      const s = sign.synsem;
      if (s.head.dose || s.head.schedule || s.head.method?.headClass === "administration" ||
          s.cont.utterance || s.cont.condition || s.valence.instructionCondition || s.valence.prn) {
        administrationCandidate = true;
        break;
      }
    }
    if (!administrationCandidate) return undefined;
  }
  const elementaryBound = elementaryLexicalFeatureBound(signs);
  if (elementaryBound !== undefined) return elementaryBound;
  const singleActionBound = singleActionClockFeatureBound(context, signs);
  if (singleActionBound !== undefined) return singleActionBound;
  const multipleActionBound = multipleActionClockFeatureBound(context, signs);
  if (multipleActionBound !== undefined) return multipleActionBound;
  // General clinical mode is sound whenever no non-utterance phrase rule can
  // consume an utterance-phrase sign (meal-pattern lexical utterances or
  // event-constituent before/after/without/activity-connector heads).
  let hasEventConnector = false, hasActivityDirective = false;
  for (let i = 0; i < signs.length; i++) {
    const s = signs[i].synsem;
    if (s.cont.utterance) return undefined;
    const ev = s.cont.eventSyntax;
    if (ev?.kind === "head") {
      for (let j = 0; j < ev.heads.length; j++) {
        const rel = ev.heads[j].relation;
        if (rel === "before" || rel === "after" || rel === "without") return undefined;
      }
    } else if (ev?.kind === "connector") {
      hasEventConnector = true;
    }
    const dirs = s.valence.instructionDirectives;
    if (dirs) {
      for (let j = 0; j < dirs.length; j++) {
        const af = dirs[j].activityForm;
        if (af === "nonfinite" || af === "dual-use") { hasActivityDirective = true; break; }
      }
    }
    if (hasEventConnector && hasActivityDirective) return undefined;
  }
  return distributedTimeFamily(context, signs) || 12;
}
/** This inventory is the completed ordinary native chart, not a token guess.
 * Every later operand of this restricted family is drawn from these leaves.
 * The certified family has no producer of cadence, Method, conditional scope
 * or quantity rewriting. All unknown features keep unrestricted execution. */
/** Within mode six, a common actual Method and Route cannot be replaced by a
 * later literal Clock. In particular, selectInheritedHeadAtAdjunction cannot
 * erase one head through a new incompatible Route. */
function prepareInheritedClockContinuations(
  signs: readonly HpsgSign[]
): ((synsem: HpsgSynsem) => boolean) | undefined {
  let method: HpsgSynsem["head"]["method"], owner: AdviceFrame | undefined, route: string | undefined;
  const sameMethod = (value: HpsgSynsem["head"]["method"]): boolean => {
    if (!value) return true;
    if (!value.sourceRange || value.sourceRange.end <= value.sourceRange.start || value.sourceRanges?.length ||
        method && !equalStructuredValues(method, value)) return false;
    method = value;
    return true;
  };
  for (const sign of signs) {
    const { head, valence } = sign.synsem;
    if (!sameMethod(head.method) || head.method && (!head.route ||
        !administration(sign) && selectedDirectiveClosure(sign).closed)) return undefined;
    if (head.route) {
      if (!head.route.code || route !== undefined && head.route.code !== route) return undefined;
      route = head.route.code;
    }
    // Amount-record Methods cannot become primary heads in mode six:
    // that promotion requires a reference/Event and a different Action owner.
    if (valence.instructionActions?.length) owner = valence.instructionActions[0];
  }
  if (!method || route === undefined || !owner || !selectedActionOwnsMethod(owner, method)) return undefined;
  const head = intrinsicActionDirective(selectedActionOrigin(owner))?.head;
  if (!head || head.start !== method.sourceRange!.start || head.end !== method.sourceRange!.end) return undefined;
  return viableInheritedClockContinuation;
}
function viableInheritedClockContinuation(synsem: HpsgSynsem): boolean {
  return viableClockContinuation(synsem, true);
}

function onlyDefinedFields(value: object | undefined, keys: readonly string[]): boolean {
  if (!value) return true;
  for (const key in value)
    if ((value as Record<string, unknown>)[key] !== undefined && keys.indexOf(key) < 0) return false;
  return true;
}

/** Calendar restrictions and independently marked warnings can extend
 * a complete pair of recipients without supplying another cadence or
 * replacing their actual administration heads. Locate the last possible
 * independent producer in the native inventory, including alternatives. */
function lastClockIntervention(signs: readonly HpsgSign[]): number {
  let last = -1;
  for (const sign of signs) {
    const start = sign.tokens[0].sourceStart;
    if (start <= last) continue;
    const { head, valence, cont } = sign.synsem;
    if (!onlyDefinedFields(head, ["route", "schedule"]) ||
        !onlyDefinedFields(head.schedule, ["dayOfWeek", "sourceRanges"]) ||
        !onlyDefinedFields(valence, ["site", "temporal", "instructionActions", "instructionDirectives",
          "instructions", "instructionWithholding"]) ||
        !onlyDefinedFields(valence.temporal, ["constraints"]) ||
        !onlyDefinedFields(cont, ["clauseKind", "eventSyntax", "clinicalAdjunct", "instructionRelationMarkers", "instructionRelations"]) ||
        cont.eventSyntax?.kind === "phrase" || sign.synsem.nonlocal?.scopeRequirements?.length ||
        cont.clinicalAdjunct && !anatomicalCalendarTargets(sign) ||
        cont.instructionRelationMarkers?.some(link => !link.implicit || link.kind !== AdviceRelation.Then) ||
        valence.instructions?.some(row => !row.frames?.length && !row.coding?.code) ||
        valence.instructionActions?.some(frame => frame.force !== AdviceForce.Warning &&
          (frame.polarity || frame.modality || frame.predicate.semanticClass !== "withhold-administration")))
      last = start;
  }
  return last;
}

/** A deferred Clock must eventually fit the shared cadence recipient.
 * A postposed restriction cannot remove its own earlier Clock. */
function occupiedClockRecipient(value: HpsgUtterance, scope: HpsgUtteranceAdjunct): boolean {
  if (!scope.boundaryPending || scope.to <= scope.from || scope.to !== value.members.length - 1 ||
      !scope.synsem.head.schedule?.timeOfDay?.length) return false;
  for (const link of value.links) if (link.kind !== "coordination" || link.recipientDomain || link.prnAmountEllipsis) return false;
  const target = value.members[scope.to - 1], donor = value.members[scope.to];
  const first = target.synsem.head, second = donor.synsem.head;
  if (!first.dose || !second.dose || !first.method || first.method.headClass !== "administration" ||
      !first.schedule?.timeOfDay?.length || !second.schedule?.timeOfDay?.length ||
      target.daughters || donor.daughters || target.choice || donor.choice ||
      target.administrationGroup || donor.administrationGroup ||
      target.phase !== donor.phase || !sharedCadenceHead(target, donor) || !cadenceDomainClosed(donor) ||
      hasScheduleKeys(first.schedule, CADENCE)) return false;
  for (const link of value.links) if (link.from === scope.to - 1 &&
      link.to === scope.to && link.cadenceDonor === scope.to)
    return true;
  return false;
}

function prepareClockContinuations(
  context: HpsgClauseContext, signs: readonly HpsgSign[], memberFeatures?: number
): ((synsem: HpsgSynsem) => boolean) | undefined {
  if (memberFeatures === 6) return prepareInheritedClockContinuations(signs);
  if (memberFeatures !== 4) {
    if (!canPlanNativeUnification(context.deps) || !nativeDependencyOptions(context)) return undefined;
    let last: number | undefined;
    return synsem => {
      const value = synsem.cont.utterance;
      if (!value?.adjuncts || value.pending || value.members[0].sourceRange.start !== context.tokens[0].sourceStart) return true;
      // Earlier pending scopes may still supply cadence before this
      // recipient is visited. Inspect the first unresolved scope only.
      for (const scope of value.adjuncts) if (scope.boundaryPending) {
        if (!occupiedClockRecipient(value, scope)) return true;
        last ??= lastClockIntervention(signs);
        return last >= value.members[scope.to].sourceRange.end;
      }
      return true;
    };
  }
  for (const sign of signs) {
    const { head, valence, cont } = sign.synsem, dose = head.dose, schedule = head.schedule;
    if (!onlyDefinedFields(head, ["dose", "route", "schedule"]) || !onlyDefinedFields(valence, ["temporal"]) ||
        !onlyDefinedFields(cont, ["clauseKind", "coordinationMarker", "eventSyntax"]) ||
        !onlyDefinedFields(sign.synsem.nonlocal, ["scopeRequirements"]) ||
        cont.clauseKind && cont.clauseKind !== "administration" ||
        !onlyDefinedFields(head.route, ["code", "text", "sourceRange", "sourceRanges", "productFormKey", "attachmentClass"]) ||
        head.method || valence.site || cont.instructionRelationMarkers?.length ||
        !onlyDefinedFields(dose, ["value", "unit"]) || dose && (typeof dose.value !== "number" || !Number.isFinite(dose.value)) ||
        head.route?.attachmentClass && head.route.attachmentClass !== "administration" ||
        !onlyDefinedFields(schedule, ["timeOfDay", "sourceRanges", "attachmentClass"]) ||
        schedule?.attachmentClass && schedule.attachmentClass !== "administration" ||
        !onlyDefinedFields(valence.temporal, ["doseRanges", "clocks"])) return undefined;
    if (cont.coordinationMarker && cont.coordinationMarker.coordination !== "conjunction") return undefined;
    for (const clock of valence.temporal?.clocks ?? []) {
      if (!onlyDefinedFields(clock, ["values", "arguments", "sourceRange", "selectedScope"]) ||
          clock.selectedScope && clock.selectedScope !== "administration" ||
          clock.arguments?.some(argument => argument.role !== AdviceArgumentRole.Time)) return undefined;
    }
    const syntax = cont.eventSyntax;
    if (syntax) {
      if (syntax.kind === "head") {
        if (!onlyDefinedFields(syntax, ["kind", "heads"])) return undefined;
        if (syntax.heads.some(head => head.argumentRelation !== AdviceRelation.On ||
            !onlyDefinedFields(head, ["start", "end", "argumentRelation"]))) return undefined;
      } else if (syntax.kind === "nominal") {
        if (!onlyDefinedFields(syntax, ["kind", "nominal"]) || syntax.nominal.kind !== "opaque" ||
            !onlyDefinedFields(syntax.nominal, ["start", "end", "kind", "argument", "lead", "specificity"]) ||
            syntax.nominal.argument?.role !== AdviceArgumentRole.Object) return undefined;
      } else if (syntax.kind === "connector") {
        if (!onlyDefinedFields(syntax, ["kind", "connector", "coordination"]) ||
            syntax.connector !== "and" || syntax.coordination !== "conjunction") return undefined;
      } else return undefined;
    }
  }
  return viableClockContinuation;
}

/** Distinct scalar Amounts keep these two actual administrations distinct.
 * Clock-only conjunction/extension can add anchors or members, but cannot
 * remove either local anchor, introduce cadence, change a Method or erase the
 * direct dependency between the Amount owners. This deferred scope must
 * therefore fail composeBoundarySchedule in every completed continuation. */
function viableClockContinuation(synsem: HpsgSynsem, inheritedMethod = false): boolean {
  const value = synsem.cont.utterance;
  if (!value || value.pending || value.links.some(link => link.kind !== "coordination" ||
      link.prnAmountEllipsis || link.recipientDomain)) return true;
  for (const scope of value.adjuncts ?? []) {
    if (!scope.boundaryPending || scope.from < 0 || scope.to <= scope.from ||
        scope.to >= value.members.length || !scope.synsem.head.schedule?.timeOfDay?.length) continue;
    // The final adjacent owners suffice even when this scope starts earlier:
    // closing visits this target first, before any earlier scoped member.
    const targetIndex = scope.to - 1;
    const target = value.members[targetIndex], donor = value.members[scope.to];
    const first = target.synsem.head, second = donor.synsem.head;
    // With one certified owner and a common Route, join inherits heads in
    // right-member order. Two absent heads therefore stay equal when a
    // preceding head arrives; no closed Method adjunct can select only one.
    if (!first.schedule?.timeOfDay?.length || !second.schedule?.timeOfDay?.length ||
        (inheritedMethod ? !sharedCadenceHead(target, donor)
          : first.method || second.method) || target.phase !== donor.phase ||
        hasScheduleKeys(first.schedule, CADENCE) || hasScheduleKeys(second.schedule, CADENCE) ||
        typeof first.dose?.value !== "number" || typeof second.dose?.value !== "number" ||
        !Number.isFinite(first.dose.value) || !Number.isFinite(second.dose.value) ||
        first.dose.value === second.dose.value || !cadenceDomainClosed(donor)) continue;
    if (value.links.some(link => link.from === targetIndex && link.to === scope.to &&
        link.cadenceDonor === scope.to)) return false;
  }
  return true;
}

// A bare chain has only overt, connected coordinators and unmeasured
// arguments. The first Action is either an independent prohibition or a
// bare imperative. Do not project through scope boundaries or open owners.
enum DirectiveInput {
  Unknown, Administration, Recipient, Pending, Connective, Terminal, Prefix, Suffix, Prohibition
}
function directiveInput(active: UtteranceConstraint): DirectiveInput {
  const sign = active.native!, ac = active.nativeConstraints!;
  const { head, valence, cont, nonlocal } = sign.synsem;
  const marker = cont.coordinationMarker, links = cont.instructionRelationMarkers;
  if (sign.type === "connector-sign") {
    if (ac.terminal && !marker && links?.length === 1 && links[0].implicit &&
        links[0].kind === AdviceRelation.Then) return DirectiveInput.Terminal;
    const link = ac.connective;
    return link && !link.condition && !link.implicit &&
      (link.kind === "alternative" || link.kind === "coordination")
      ? DirectiveInput.Connective : DirectiveInput.Unknown;
  }
  if (!ac.administration && (!ac.adjunct || !marker || sign.type === "utterance-adjunct-phrase"))
    return DirectiveInput.Unknown;
  const actions = valence.instructionActions, directives = valence.instructionDirectives;
  const edges = valence.instructionCoordinations;
  if (!actions?.length || directives?.length !== actions.length || (edges?.length ?? 0) + 1 !== actions.length ||
      nonlocal?.scopeRequirements?.length || sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !onlyDefinedFields(head, ["method", "route"]) ||
      !onlyDefinedFields(valence, ["instructionActions", "instructionCoordinations", "instructionDirectives",
        "instructions", "site"]) ||
      !onlyDefinedFields(cont, ["clauseKind", "eventSelections", "coordinationMarker", "instructionRelationMarkers"]))
    return DirectiveInput.Unknown;
  const negative = actions[0].polarity === AdvicePolarity.Negate;
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  let last = start;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i], origin = selectedActionOrigin(action), directive = directives[i];
    if (selectedActionOrigin(directive.frame) !== origin || !!directive.explicit !== (negative && i === 0) ||
        directive.dependent || directive.complementRelation || directive.unresolvedCoordinationTail ||
        directive.directObjectCoordinations?.length || action.modality || !action.args.length ||
        (negative ? action.polarity !== AdvicePolarity.Negate || action.force !== AdviceForce.Warning
          : action.polarity || action.force !== AdviceForce.Sequence) ||
        origin.span.start < last || action.span.start < last || directive.head.start < last ||
        directive.head.end <= directive.head.start || directive.head.end > end ||
        origin.span.end > end || action.span.end > end) return DirectiveInput.Unknown;
    for (const argument of action.args) {
      if (!argument.span || argument.span.start < last || argument.span.end > end ||
          argument.quantity || argument.components?.length ||
          !((argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Object) && !argument.relation ||
            argument.role === AdviceArgumentRole.Substance && argument.relation === AdviceRelation.With))
        return DirectiveInput.Unknown;
    }
    last = Math.max(origin.span.end, action.span.end, directive.head.end);
    const edge = edges?.[i];
    if (edge) {
      if (selectedActionOrigin(edge.left) !== origin || selectedActionOrigin(edge.right) !== selectedActionOrigin(actions[i + 1]) ||
          edge.implicit || edge.sourceRange.start < last || edge.sourceRange.end <= edge.sourceRange.start)
        return DirectiveInput.Unknown;
      last = edge.sourceRange.end;
    }
  }
  for (const event of cont.eventSelections ?? []) {
    if (event.representation !== "instruction" || !event.owner ||
        !actions.some(action => selectedActionOrigin(action) === selectedActionOrigin(event.owner!)) ||
        event.arguments?.some(argument => argument.quantity) ||
        event.daughters.some(d => d.quantity || d.relation !== "with" || d.nominal.action ||
          d.nominal.administrationRange || d.nominal.actionSynsem)) return DirectiveInput.Unknown;
  }
  const method = head.method, route = head.route, site = valence.site;
  if (method && (!method.sourceRange || method.actionOwner || method.supportVerb || method.doseReference ||
      !method.procedureHead || method.sourceRange.start < start || method.sourceRange.end > end ||
      method.sourceRanges?.some(r => r.start < start || r.end > end || !actions.some(action => {
        const span = selectedActionOrigin(action).span;
        return span.start <= r.start && r.end <= span.end;
      })) || !actions.some(action => selectedActionOwnsMethod(action, method)))) return DirectiveInput.Unknown;
  if (site && (!site.actionOwner || !site.range || site.range.start < start || site.range.end > end ||
      site.treatmentLocus || site.administrationOwner || site.locativeGovernor || site.preparationHeads?.length ||
      site.coordination || site.lateralComplement || site.lateralComplementRequired)) return DirectiveInput.Unknown;

  // An administration supplies its own selected Site and a Route with
  // evidence outside that Site. A procedure cannot replace this Method.
  // Two compatible administration Methods retain both source domains.
  if (method?.headClass === "administration") {
    const anchor = route?.sourceRange, range = site?.range;
    if (negative || !anchor || !range || !site?.actionOwner ||
        route.attachmentClass !== "administration" || site.attachmentClass !== "administration" ||
        !selectedActionOwnsMethod(site.actionOwner, method) ||
        !actions.some(action => selectedActionOrigin(action) === selectedActionOrigin(site.actionOwner!) &&
          action.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span &&
            arg.span.start <= range.start && arg.span.end >= range.end)) ||
        !(anchor.start === range.start && anchor.end === range.end ||
          anchor.start === method.sourceRange!.start && anchor.end === method.sourceRange!.end))
      return DirectiveInput.Unknown;
    const sources = route.sourceRanges ?? [anchor];
    if (sources.some(r => r.start < start || r.end > end) ||
        ac.administration && !sources.some(r => r.start !== range.start || r.end !== range.end))
      return DirectiveInput.Unknown;
  } else if (method && method.headClass !== "procedure" || route && route.attachmentClass !== "procedure")
    return DirectiveInput.Unknown;
  if (ac.administration) return method?.headClass === "administration" && !marker && !links?.length
    ? DirectiveInput.Administration : DirectiveInput.Unknown;
  const boundary = marker?.sourceRange;
  if (!boundary || marker.implicit ||
      marker.coordination !== "conjunction" && marker.coordination !== "disjunction") return DirectiveInput.Unknown;
  if (boundary.end === end && boundary.start >= last && !links?.length)
    return !negative ? DirectiveInput.Prefix :
      negativeAdjunct(sign) ? DirectiveInput.Prohibition : DirectiveInput.Unknown;
  if (!negative && boundary.start === start && boundary.end <= directives[0].head.start &&
      (!links?.length || links.length === 1 && links[0].implicit && links[0].kind === AdviceRelation.Then &&
        links[0].sourceRange.start >= last)) return DirectiveInput.Suffix;
  return DirectiveInput.Unknown;
}

// In this projection a pending link introduces bare recipients only.
// No Amount, cadence, preparation, reference, guard or open predicate can
// license fusion or transfer an argument across an utterance boundary.
// An ordinary marked prefix extends the first recipient by actual Action
// coordination. A suffix on a later member cannot modify the first one.
function directiveMother(active: UtteranceConstraint, left: DirectiveInput, right: DirectiveInput): DirectiveInput {
  const D = DirectiveInput;
  const body = left === D.Administration || left === D.Recipient;
  if (right === D.Terminal && (body || left === D.Pending)) return body ? D.Recipient : D.Pending;
  if (left === D.Connective && (right === D.Administration || right === D.Recipient)) return D.Pending;
  if (body && right === D.Pending || left === D.Prefix && right === D.Recipient) return D.Recipient;
  if (right === D.Suffix && (left === D.Pending || left === D.Recipient && active.members > 1)) return left;
  return D.Unknown;
}

const restrictedUtteranceProduction: HpsgRestrictedProduction<HpsgClauseContext> = {
  selection: {
    leaf: active => directiveInput(active as UtteranceConstraint),
    mother: (active, left, right) => directiveMother(active as UtteranceConstraint, left, right),
    // Every Action in this recipient is a bare conjunct of the marked
    // prohibition. Preparation binds polarity across all explicit links.
    // Its Method is then procedural and no Amount can restore the
    // administration required by extend on this very first member.
    incompatibleRight: left => left === DirectiveInput.Prohibition ? DirectiveInput.Recipient : 0
  },
  daughterRoles: utteranceRoles,
  nativeConstraintEdges: context => canPlanNativeUnification(context.deps) && nativeDependencyOptions(context),
  canDeferPartial: context => canPlanNativeUnification(context.deps),
  closedDependencies: closedAdjunctDependencies,
  needsNativeLeft(right) {
    const value = right.synsem.cont.utterance!;
    if (value.pending) return false;
    // Two constructed utterances cannot extend one another as adjuncts.
    // Without an open link only juxtaposition remains. Both licenses read
    // the first actual member, not an aggregate or inherited phrase head.
    const first = memberSigns.get(value.members[0])!;
    return !independentlyTimedAmount(first) && !independentlyTargetedCadence(first) && !qualifiedMeasuredDirective(first);
  },
  prepareContinuation: prepareClockContinuations,
  ranking: { memberFeatures: utteranceMemberRankBound,
    sharedSources: (signs, mode) => mode === 8 || mode === 9 ? sharedTimeSources(signs) : undefined,
    memberCount: active => (active as UtteranceConstraint).members, featureBound: featureMaskBound,
    ownedSourceBound: constraintOwnedSourceBound, familyOwnedSourceBound: literalActionOwnedSourceBound,
    isPending: constraintIsPending,
    scoreIncrement: UTTERANCE_SCORE_INCREMENT, evidenceIncrement: UTTERANCE_EVIDENCE_INCREMENT },
  classify(context, sign, identity, rankFeatureLimit, sharedSources): UtteranceConstraint {
    const connective = marker(sign), isAdministration = administration(sign);
    const general = rankFeatureLimit === 8 || rankFeatureLimit === 9 || rankFeatureLimit === 12 || rankFeatureLimit === 6 || rankFeatureLimit === 7;
    const rankMode = rankFeatureLimit === 4 || rankFeatureLimit === 5 || general ? rankFeatureLimit as 4 | 5 | 6 | 7 | 8 | 9 | 12 : undefined;
    const s = sign.synsem;
    const guarded = !isAdministration && !connective && guardedInstruction(sign);
    const measuredWarning = frontedMeasuredWarning(sign);
    const frontedPendingRight = guarded || measuredWarning || general && Boolean(
      frontedAdministrationInstruction(sign) || initialIndication(sign) || initialCadence(sign) ||
      scheduleAdjunct(sign) && (frontedTreatmentIndex(sign) || cycleDefinition(sign) ||
        frontedDuration(s) ||
        s.valence.relativeInterval?.kind === "relative-interval" && s.head.schedule?.relativeAdministrationInterval) ||
      completeAffirmedPreparation(sign) || terminalInstruction(sign) || frontedWithholdingDirective(sign) || frontedInstructionHead(sign)
    );
    const nativeConstraints: NativeUtteranceConstraints = {
      administration: isAdministration,
      independentlyTimedAmount: independentlyTimedAmount(sign) || independentlyTargetedCadence(sign) || qualifiedMeasuredDirective(sign), connective,
      terminalBody: isAdministration || closedTerminalInstruction(sign),
      acceptsMarker: (isAdministration || eventFragment(sign) || timedRecipientFragment(sign) ? 8 : 0) |
        (indexedAddition(sign) ? 16 : 0) | (nextDayFragment(sign) ? 5 : 0) |
        (lateralSiteFragment(sign) || pendingCalendarAmount(sign) || measuredActivityTime(sign) || independentClockTime(sign) ? 1 : 0) |
        (clockFragment(sign) || pendingActivityTime(sign) || bareEventFragment(sign) || instructionAlternativeOperand(sign) || alternativeTiming(sign) ? 2 : 0) |
        (cadenceFragment(sign) || recipientFragment(sign) || prnSequenceFragment(sign) || elapsedRepeatPoint(sign) || additionSequenceFragment(sign) ? 4 : 0),
      adjunct: guarded || measuredWarning || !connective && !isAdministration && selectedDirectiveClosure(sign).closed &&
        (sign.type === "utterance-adjunct-phrase" || Boolean(pendingConditionalTarget(sign.synsem)) || generalEventOperandClosed(sign)),
      terminal: sign.type === "connector-sign" && Boolean(sign.synsem.cont.coordinationMarker?.implicit ||
        sign.synsem.cont.instructionRelationMarkers?.every(link => link.implicit)),
      frontedPendingRight
    };
    // Elementary and general families share the same selected-range collector.
    // Unranked families keep their ordinary constructive execution.
    const own = rankMode !== undefined ? leafOwnedSourceBounds(sign, context, sharedSources) : undefined;
    const active: UtteranceConstraint = {
      key: "native:" + identity, native: sign, nativeConstraints, identity, members: 1, rankMode,
      ownCore: own?.ownCore, ownFull: own?.ownFull, hasExternalRange: own?.external
    };
    if (rankMode === 8) active.position = schedulePosition(s);
    if (rankMode === 7) {
      active.actionCount = s.valence.instructionActions?.length ?? 0;
      const value = s.head.dose?.value;
      if (typeof value === "number" && Number.isFinite(value))
        active.literalDoseRun = { first: value, last: value, prefix: 1, suffix: 1, widest: 1 };
      active.hasLiteralClock = Boolean(s.head.schedule?.timeOfDay?.length);
    }
    return active;
  },
  compose(context, leftInput, rightInput, _start, _split, end): UtteranceConstraint | undefined {
    const left = leftInput as UtteranceConstraint, right = rightInput as UtteranceConstraint;
    const a = left.native, b = right.native, ac = left.nativeConstraints, bc = right.nativeConstraints;
    const ranked = left.rankMode !== undefined || right.rankMode !== undefined;
    const hasExternalRange = ranked ? Boolean(left.hasExternalRange || right.hasExternalRange) : undefined;
    const ownCore = ranked && !hasExternalRange && left.ownCore !== undefined && right.ownCore !== undefined
      ? left.ownCore + right.ownCore : undefined;
    const ownFull = ranked && !hasExternalRange && left.ownFull !== undefined && right.ownFull !== undefined
      ? left.ownFull + right.ownFull : undefined;
    const make = (pending?: HpsgUtterance["pending"], owner?: number,
      members = left.members, rankMode = left.rankMode,
      actionCount = rankMode === 7 ? left.actionCount! + right.actionCount! : undefined,
      doseRun?: LiteralDoseRun, hasLiteralClock = false, position?: WeekdayPosition): UtteranceConstraint => {
      const ownKey = !hasExternalRange && ownCore !== undefined
        ? ":" + ownCore + (ownFull !== ownCore ? "/" + ownFull : "") : ":x";
      const key = (pending ? "p" + owner : "c") + ":" + members +
        (rankMode !== undefined ? ownKey + ":" + rankMode : "") +
        (actionCount !== undefined ? ":a" + actionCount : "") +
        (rankMode === 7 ? doseRun
          ? ":d" + doseRun.first + "/" + doseRun.last + "/" + doseRun.prefix + "/" +
            doseRun.suffix + "/" + doseRun.widest + (hasLiteralClock ? ":h" : "")
          : ":du" : "") +
        (position ? ":w/" + position.day + "/" + position.time + "/" + position.firstDay + "/" +
          position.lastDay + "/" + position.firstTime + "/" + position.lastTime : "");
      const active: UtteranceConstraint = {
        key, pending, pendingIdentity: owner, members, rankMode, ownCore, ownFull, hasExternalRange
      };
      if (position) active.position = position;
      if (actionCount !== undefined) active.actionCount = actionCount;
      if (rankMode === 7) {
        active.literalDoseRun = doseRun;
        active.hasLiteralClock = hasLiteralClock;
      }
      return active;
    };
    if (a && b && exclusivelyAdjunct(a, b)) return undefined;
    if (a && b && preparationDayChoice(a.synsem) && markedConsumer(b))
      return make(undefined, undefined, 2, undefined);
    if (bc?.terminal && end === context.limit && (!a || ac?.terminalBody))
      return make(left.pending, left.pendingIdentity, left.members, left.rankMode, undefined,
        left.literalDoseRun, Boolean(left.hasLiteralClock), left.position);
    const connective = ac?.connective;
    const linker = !b && punctuatedLinker(connective, right.pending);
    if (linker)
      return make(linker, linker === connective ? left.identity : right.pendingIdentity, right.members, right.rankMode, undefined,
        right.literalDoseRun, Boolean(right.hasLiteralClock));
    if (connective && (bc ? Boolean(bc.acceptsMarker & markerDomain(connective)) : !right.pending))
      return make(connective, left.identity, right.members, right.rankMode, undefined,
        right.literalDoseRun, Boolean(right.hasLiteralClock),
        b && connective.kind === "coordination" ? right.position : undefined);
    const leftAdministration = ac ? ac.administration : !left.pending;
    const rightAdministration = bc ? bc.administration : !right.pending;
    if (!b && right.pending && (leftAdministration || a && leadingProcedureOperand(a, right.pending))) {
      // The headless coordination must satisfy pairedWeekdayPositions.
      // There are no exclusions, offsets, Sites or other ellipsis licenses
      // in this family. A missing local Day or Time cannot be inherited.
      if (right.position && (!right.position.day || !right.position.time)) return undefined;
      return make(undefined, undefined, left.members + right.members,
        left.rankMode !== undefined && right.rankMode !== undefined ? Math.max(left.rankMode, right.rankMode) as 4 | 5 | 6 | 7 | 8 | 9 | 12 : undefined,
        undefined, right.pending.kind === "coordination" ? joinedLiteralDoseRun(left, right) : undefined,
        Boolean(left.hasLiteralClock || right.hasLiteralClock), right.position);
    }
    if (leftAdministration && rightAdministration &&
        ((!ac || ac.independentlyTimedAmount) && (!bc || bc.independentlyTimedAmount) ||
          a && b && frontedTreatmentIndex(b)) &&
        (a && b ? juxtaposed(a, b) : true))
      // Native juxtaposition is implicit coordination. The literal fragment
      // excludes pause, sequence and phase-origin producers, so two known
      // same-phase Dose runs remain in one phase after this join.
      return make(undefined, undefined, left.members + right.members,
        left.rankMode !== undefined && right.rankMode !== undefined ? Math.max(left.rankMode, right.rankMode) as 4 | 5 | 6 | 7 | 8 | 9 | 12 : undefined,
        undefined, joinedLiteralDoseRun(left, right),
        Boolean(left.hasLiteralClock || right.hasLiteralClock));
    const adjunct = !a && b ? b : a && !b ? a : b && (leftAdministration || a && weekdayProcedure(a) && eventCalendarTargets(b) ||
      a && markedInstructionWarning(b) && independentInstructionBody(a)) &&
      (b.type === "utterance-adjunct-phrase" || pendingConditionalTarget(b.synsem) || unmarkedCalendarAdjunct(b)) ? b :
      a && b && rightAdministration && frontedCalendarWarning(a) ? a : undefined;
    const adjunctConstraints = adjunct === a ? ac : bc;
    if (!adjunct || !adjunctConstraints?.adjunct) return undefined;
    // Connector/administration joins have already been considered. A
    // pending utterance has no outer conditional or calendar adjunct; its
    // only remaining route is that same fronted-adjunct construction.
    if (a && !b && right.pending && (!adjunctConstraints.frontedPendingRight ||
        !allowsFrontedPendingAdjunct(right.pending, a) &&
        !(right.pending.kind === "coordination" && !right.pending.implicit && !right.pending.condition &&
          guardedInstruction(a)) && canPlanNativeUnification(context.deps)))
      return undefined;
    const nextPending = !a ? left.pending : undefined;
    const nextOwner = !a ? left.pendingIdentity : undefined;
    const body = adjunct === a ? right : left;
    const adjunctHead = adjunct.synsem.head, adjunctValence = adjunct.synsem.valence;
    // In the certified same-phase fragment, an existing Clock prevents a
    // Clock adjunct from distributing beyond its edge recipient. A fused
    // recipient can contain at most the preserved equal-Dose run width.
    const recipients = body.rankMode === 7 && body.literalDoseRun && body.hasLiteralClock &&
      hasAnchors(adjunctHead.schedule) ? body.literalDoseRun.widest : body.members;
    const preservesDose = !adjunctHead.method && !adjunctHead.dose &&
      !adjunctValence.instructionActions?.length && !adjunctValence.instructionAmounts?.length;
    let position: WeekdayPosition | undefined;
    if (!a && b && left.position && right.position) {
      position = positionUnion(left.position, right.position);
      if (!position) return undefined;
    } else if (!a && left.position && b?.type === "connector-sign" &&
        onlyDefinedFields(adjunctHead, []) && onlyDefinedFields(adjunctValence, []) &&
        !b.synsem.cont.eventSelections?.length) {
      // A bare linker can be a local adjunct without supplying a new
      // temporal daughter. The edge recipient retains its own position.
      position = left.position;
    }
    return make(nextPending, nextOwner, body.members, body.rankMode,
      body.rankMode === 7 ? body.actionCount! + recipients *
        (adjunctValence.instructionActions?.length ?? 0) : undefined,
      preservesDose ? body.literalDoseRun : undefined,
      preservesDose && Boolean(body.hasLiteralClock || adjunctHead.schedule?.timeOfDay?.length), position);
  }
};

function markedConsumer(sign: HpsgSign): boolean {
  const { head, cont } = sign.synsem;
  return Boolean(head.method && !head.dose && !cont.utterance &&
    (cont.coordinationMarker?.coordination === "conjunction" && !cont.coordinationMarker.implicit ||
      cont.instructionRelationMarkers?.some(link => link.kind === "then" && !link.implicit)));
}

/** Lift the selected calendar choice over a single preparation/use
 * dependency. The independent outer connector still binds the actual
 * consumption Action, with the lexical Amount and medium intact. */
function preparedDayAlternatives(
  left: HpsgSign, right: HpsgSign, context: HpsgClauseContext
): HpsgUtterance | undefined {
  if (!markedConsumer(right) || left.synsem.cont.utterance) return;
  const choice = preparationDayChoice(left.synsem);
  if (!choice) return;
  const { link, days, split } = choice;
  const scoped = { ...left.synsem, cont: { ...left.synsem.cont, coordinationMarker: undefined } };
  const first = { ...left, synsem: scoped, fs: { ...left.fs, features: { ...left.fs.features,
    SYNSEM: synsemFeatureStructure(scoped) } } };
  const selected = combineSigns(first, right, context.deps, "hpsg.cx.utterance.prepared-day-choice");
  const binding = selected?.synsem.head.dose?.actionBinding;
  if (!selected || !binding?.preparation || !binding.administration || !closed(selected)) return;
  const primary = member(selected), s = primary.synsem, schedule = s.head.schedule;
  if (!schedule?.dayOfWeek || !equalStructuredValues(schedule.dayOfWeek, scoped.head.schedule?.dayOfWeek) ||
      !equalStructuredValues(s.valence.temporal?.constraints, days)) return;
  const groupId = "choice-" + link.start;
  const operands = [days.slice(0, split), days.slice(split)];
  const members = operands.map((constraints, index) => {
    const other = operands[1 - index];
    const sourceRanges = schedule.sourceRanges?.filter(range => !other.some(day =>
      day.sourceRange.start <= range.start && day.sourceRange.end === range.end));
    const dayOfWeek = schedule.dayOfWeek!.filter(value =>
      constraints.some(day => day.value.dayOfWeek!.indexOf(value) >= 0));
    const synsem = { ...s, head: { ...s.head, schedule: { ...schedule, sourceRanges, dayOfWeek } },
      valence: { ...s.valence, temporal: { ...s.valence.temporal, constraints } } };
    return changedMember(primary, synsem, undefined, primary.phase,
      { groupId, branchId: "branch-" + constraints[0].sourceRange.start });
  });
  return { kind: "alternative", members, links: [{ kind: "alternative", from: 0, to: 1,
    sourceRange: link }] };
}

/** Binary clause coordination and its adjuncts run inside the one main chart. */
export function utterancePhraseRule(): HpsgPhraseRule<HpsgClauseContext> { return {
  id: "hpsg.phrase.utterance",
  // Every branch requires a connector, an existing utterance, or an
  // administration daughter. Full closure, scope and pairing remain below.
  daughterKeys: [
    { left: sign => sign.type === "connector-sign" },
    { left: sign => Boolean(sign.synsem.cont.utterance) },
    { right: sign => Boolean(sign.synsem.cont.utterance) },
    { left: administrationDaughter, right: administrationDaughter },
    { left: sign => Boolean(preparationDayChoice(sign.synsem)), right: markedConsumer },
    { left: administrationDaughter, right: sign => sign.type === "connector-sign" },
    { left: closedTerminalInstruction, right: sign => sign.type === "connector-sign" },
    { left: independentInstructionBody, right: markedInstructionWarning },
    { left: weekdayProcedure, right: sign => Boolean(eventCalendarTargets(sign)) },
    { left: frontedCalendarWarning, right: administrationDaughter },
    { left: administrationDaughter, right: sign => sign.type === "utterance-adjunct-phrase" ||
      Boolean(pendingConditionalTarget(sign.synsem)) || unmarkedCalendarAdjunct(sign) }
  ],
  restricted: restrictedUtteranceProduction,
  excludesPair: {
    left(sign) {
      // A signed marker may punctuate the open clause. A complete
      // administration may fill its open recipient. A preposed adjunct
      // otherwise needs one of the native selectors in applyExtendPendingRight.
      if (sign.type === "connector-sign" || administration(sign) || frontedMeasuredWarning(sign)) return false;
      if (sign.synsem.cont.utterance) return true;
      return !(initialCadence(sign) || cycleDefinition(sign) && scheduleAdjunct(sign) ||
        frontedPendingCalendar(sign) || terminalInstruction(sign) || frontedWithholdingDirective(sign) ||
        localWithholdingDirective(sign, true) ||
        completeAffirmedPreparation(sign) || frontedInstructionHead(sign));
    },
    right(sign) {
      // Alternatives and explicit coordination have other selecting
      // routes (including guard scope) and are deliberately not covered.
      return sign.type !== "connector-sign" && sign.synsem.cont.utterance?.pending?.kind === "independent";
    }
  },
  combine(context, left, right, acceptMother) {
    // A selected lexical Manner carries its Action without the actual
    // head. It remains an argument of the leftward directive.
    if (left.synsem.valence.instructionManners && context.clinicalCache.leftDependentFragments?.has(left))
      return undefined;
    if (context.clinicalCache.coveredTransfer?.(left, right)) return undefined;
    const indication = context.clinicalCache.indicationSuccessor;
    if (indication && crossesProcedureIndication(left, right, indication)) return undefined;
    if (right.synsem.valence.site?.treatmentLocus && detachedVerbalTreatmentSite(left, right)) return undefined;
    if (exclusivelyAdjunct(left, right)) return undefined;
    const alternatives = preparedDayAlternatives(left, right, context);
    if (alternatives) return makeMother(left, right, alternatives, context, this.id, acceptMother);
    if ((left.synsem.cont.utterance || administration(left) || closedTerminalInstruction(left)) &&
        right.type === "connector-sign" && right.span.end === context.limit &&
        (right.synsem.cont.coordinationMarker?.implicit ||
          right.synsem.cont.instructionRelationMarkers?.every(link => link.implicit))) {
      const value = utterance(left), members = closeTerminalSource(value.members, right);
      const selected = members && composeUtteranceDaughters(Object.assign({}, value, { members }), context,
        left.span.start === 0);
      return selected && makeMother(left, right, selected, context, this.id, acceptMother);
    }
    let connective = marker(left);
    if (connective?.implicit && connective.kind === "independent" && indexedAddition(right))
      connective = selectedConnective(left, { ...connective, kind: "sequence" });
    const linker = punctuatedLinker(connective, right.synsem.cont.utterance?.pending);
    if (linker) {
      const body = right.synsem.cont.utterance!, connector = connectiveSigns.get(body.pending!)!;
      if (linker === connective) {
        // A delimiter after the linker introduces the right member's own
        // preposed predicate. Its selected target must close that member.
        const first = body.members[0], s = first.synsem;
        if (!s.cont.scopeClosed || !s.valence.instructionConditionAntecedents?.some(condition =>
          condition.clinicalGuard && condition.clinicalCondition && !condition.alternative &&
          condition.clinicalCondition === s.cont.clinicalAdjunct?.condition &&
          condition.sourceStart === first.sourceRange.start && condition.sourceEnd <= condition.targetStart &&
          condition.targetEnd === first.sourceRange.end)) return undefined;
      }
      const selected = clauseMother(left, connector, linker === connective ? left.synsem : connector.synsem,
        "hpsg.cx.utterance.punctuated-linker");
      if (!selected) return undefined;
      const marked = { ...linker };
      connectiveSigns.set(marked, selected);
      return makeMother(left, right, { ...body, pending: marked }, context, this.id, acceptMother);
    }
    if (connective && (administration(right) || eventFragment(right) || timedRecipientFragment(right) ||
        (connective.kind === "coordination" || connective.kind === "sequence") && nextDayFragment(right) ||
        connective.kind === "coordination" && (lateralSiteFragment(right) || pendingCalendarAmount(right) || measuredActivityTime(right) || independentClockTime(right)) ||
        connective.kind === "alternative" && (clockFragment(right) || pendingActivityTime(right) || bareEventFragment(right) ||
          alternativeTiming(right) || !connective.implicit && !connective.condition && instructionAlternativeOperand(right)) ||
        connective.kind === "sequence" && (cadenceFragment(right) || recipientFragment(right) || prnSequenceFragment(right) || elapsedRepeatPoint(right) || additionSequenceFragment(right)) ||
        right.synsem.cont.utterance && !right.synsem.cont.utterance.pending)) {
      const body = utterance(right);
      // An independent or sequential daughter lies outside this consequent.
      // Its outer utterance mother composes after the conditional closes.
      if (connective.condition && body.links.some(link => link.kind === "independent" || link.kind === "sequence"))
        return undefined;
      return makeMother(left, right, Object.assign({}, body, { pending: connective }), context, this.id, acceptMother);
    }
    const pending = right.synsem.cont.utterance?.pending;
    if (pending?.kind === "independent" && pending.implicit && frontedMeasuredWarning(left)) {
      const marker = connectiveSigns.get(pending);
      const delimiters = marker?.synsem.cont.instructionRelationMarkers;
      if (delimiters?.length === 1 && marker && marker.span.start === left.span.end) {
        const synsem: HpsgSynsem = { ...left.synsem,
          head: { ...left.synsem.head, dose: undefined, method: undefined },
          cont: { ...left.synsem.cont, utterance: undefined, clinicalAdjunct: {
            localRanges: [], evidence: [], ...left.synsem.cont.clinicalAdjunct, programBoundary: delimiters[0]
          } } };
        const warning: HpsgSign = { ...left, type: "utterance-adjunct-phrase", synsem,
          fs: { ...left.fs, features: { ...left.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
        const scope = acceptMother?.nativeInstructionRelations || acceptMother?.sharedDaughterDemand
          ? composeSharedAdjunct : composeAdjunct;
        const value = extend(right, warning, "right", context, scope);
        const selected = value && composeUtteranceDaughters(value, context, right.span.end === context.limit);
        if (selected) return makeMother(left, right, selected, context, this.id, acceptMother);
      }
    }
    if (pending && (administration(left) || leadingProcedureOperand(left, pending))) {
      const grounded = groundedGuardJoin(left, right, context);
      if (grounded) return makeMother(left, right, grounded, context, this.id, acceptMother, true);
      if (pending.implicit && pending.kind === "independent" && !pending.condition &&
          left.synsem.head.dose?.actionBinding?.preparation && acceptMother?.sharedDaughterDemand &&
          issuedMeasuredJoin(context, acceptMother, left, right)) return undefined;
      const value = join(left, right, pending, context);
      if (value && acceptMother && left.synsem.head.dose?.actionBinding?.preparation &&
          admittedRecipient(context, left, right, acceptMother, value)) return undefined;
      const selected = value && composeUtteranceDaughters(value, context,
        left.span.start === 0 && right.span.end === context.limit);
      // An open local calendar must have closed on that same procedure
      // before the outer connective can license its own medication.
      if (selected && preparationDayChoice(left.synsem) &&
          selected.members.some(item => preparationDayChoice(item.synsem))) return;
      return selected && makeMother(left, right, selected, context, this.id, acceptMother);
    }
    if (juxtaposed(left, right)) {
      const value = join(left, right, { kind: "coordination", implicit: true,
        sourceRange: { start: sourceRange(left).end, end: sourceRange(right).start } }, context);
      const selected = value && composeUtteranceDaughters(value, context,
        left.span.start === 0 && right.span.end === context.limit);
      return selected && makeMother(left, right, selected, context, this.id, acceptMother);
    }
    // A single selected terminal may already own a separate warning.
    // Its underlying Action still has the same incident dependencies
    // as the ordinary adjacent projection of this local procedure.
    const interior = context.clinicalCache.procedureInterior;
    const terminal = right.synsem.cont.utterance;
    if (interior && terminal?.adjuncts && !terminal.pending && !terminal.kind &&
        !left.synsem.cont.utterance && !left.synsem.head.dose &&
        left.synsem.cont.instructionRelationMarkers?.length) {
      const member = singleRecipient(terminal);
      if (member && member.span.start === right.span.start && member.span.end === right.span.end &&
          !interior(left, member)) return undefined;
    }
    if (acceptMother && (left.synsem.cont.utterance && right.synsem.cont.instructionRelationMarkers?.length ||
        right.synsem.cont.utterance?.adjuncts && left.synsem.cont.instructionRelationMarkers?.length) &&
        admittedRecipient(context, left, right, acceptMother)) return undefined;
    const scope = acceptMother?.nativeInstructionRelations || acceptMother?.sharedDaughterDemand
      ? composeSharedAdjunct : composeAdjunct;
    const value = left.synsem.cont.utterance || right.type === "utterance-adjunct-phrase" ||
      pendingConditionalTarget(right.synsem) || unmarkedCalendarAdjunct(right)
      ? extend(left, right, "left", context, scope)
      : right.synsem.cont.utterance || frontedCalendarWarning(left)
        ? extend(right, left, "right", context, scope) : undefined;
    const selected = value && composeUtteranceDaughters(value, context,
      left.span.start === 0 && right.span.end === context.limit);
    return selected && makeMother(left, right, selected, context, this.id, acceptMother);
  }
}; }

const enum ScalarField { Amount = 1, Cadence = 2, Duration = 4, Route = 8, Site = 16, Clock = 32, Event = 64 }

/** A closed lexical daughter which introduces only independent scalar slots.
 * Other valences can distinguish bracketings and require chart competition. */
function scalarFields(sign: HpsgSign): number {
  const { head, valence, cont, nonlocal } = sign.synsem;
  if (sign.selectedScheduleDaughters || nonlocal?.scopeRequirements?.length ||
      !onlyDefinedFields(cont, ["clauseKind"]) || !onlyDefinedFields(valence, ["site", "temporal"])) return 0;
  const temporal = valence.temporal;
  if (sign.type === "dose-sign" && head.dose?.unit && !valence.site && onlyDefinedFields(head, ["dose"]) &&
      onlyDefinedFields(head.dose, ["unit", "value", "range", "comparator"]) &&
      onlyDefinedFields(temporal, ["doseRanges"])) return ScalarField.Amount;
  if (sign.type === "route-sign" && head.route && onlyDefinedFields(head, ["route"]) &&
      !valence.site && !temporal) return ScalarField.Route;
  if (sign.type === "site-sign" && valence.site && onlyDefinedFields(head, ["route"]) && !temporal &&
      onlyDefinedFields(valence.site, ["text", "range", "source", "i18n", "coding", "routeHint",
        "administrationTargetCount", "lookupRequest"])) return ScalarField.Site | (head.route ? ScalarField.Route : 0);
  const time = head.schedule;
  if (sign.type !== "schedule-sign" || !time || !onlyDefinedFields(head, ["schedule"]) || valence.site) return 0;
  if (time.timeOfDay?.length === 1 && onlyDefinedFields(time, ["timeOfDay", "sourceRanges"]) &&
      temporal?.clocks?.length === 1 && !temporal.clocks[0].owner && !temporal.clocks[0].relation && !temporal.clocks[0].selectedScope &&
      onlyDefinedFields(temporal, ["clocks"])) return ScalarField.Clock;
  if (time.period && onlyDefinedFields(time, ["frequency", "frequencyMax", "period", "periodMax", "periodUnit",
      "timingCode", "sourceRanges"]) && onlyDefinedFields(temporal, ["independentFrequency", "independentCadence",
      "countCadences", "recurrenceRanges", "dailyFrequencyDefault"])) return ScalarField.Cadence;
  if (time.duration && onlyDefinedFields(time, ["duration", "durationUnit", "sourceRanges"]) &&
      temporal?.durations?.every(d => d.kind === "duration" && onlyDefinedFields(d, ["kind", "sourceRange", "introducer", "relation"])) &&
      onlyDefinedFields(temporal, ["durations"])) return ScalarField.Duration;
  return 0;
}

/** A measured Method needs its actual adjacent Amount. Provisional clock
 * list arguments can close only on independently signed administration Times. */
function scalarMeasuredHead(headSign: HpsgSign, amount: HpsgSign, localEvent?: TextRange): boolean {
  const { head, valence, cont, nonlocal } = headSign.synsem;
  const method = head.method, acts = valence.instructionActions, dose = amount.synsem.head.dose;
  const binding = dose?.actionBinding;
  if (headSign.type !== "method-sign" || amount.type !== "dose-sign" ||
      !method?.sourceRange || method.headClass !== "administration" || method.procedureHead ||
      method.doseReference || method.requiresPreparation || method.supportVerb ||
      !dose?.unit || !binding || binding.preparation || binding.administration ||
      !onlyDefinedFields(dose, ["value", "unit", "range", "comparator", "actionBinding"]) ||
      acts?.length !== 1 || binding.frame !== acts[0] || !selectedActionOwnsMethod(acts[0], method) ||
      acts[0].polarity === AdvicePolarity.Negate || acts[0].modality ||
      acts[0].args.indexOf(binding.argument) < 0 || binding.argument.role !== AdviceArgumentRole.Amount || !binding.argument.span ||
      binding.argument.span.start !== amount.tokens[0].sourceStart ||
      binding.argument.span.end !== amount.tokens[amount.tokens.length - 1].sourceEnd ||
      acts[0].span.start !== headSign.tokens[0].sourceStart)
    return false;
  if (acts[0].args.length === 1) {
    if (acts[0].span.end !== binding.argument.span.end) return false;
  } else if (localEvent) {
    if (acts[0].args.some(arg => arg !== binding.argument &&
        (arg.role !== AdviceArgumentRole.Time || !arg.span || arg.quantity ||
         arg.span.start < localEvent.start || arg.span.end > localEvent.end))) return false;
  } else if (headSign.span.start !== 0 || acts[0].args.some(arg => arg !== binding.argument &&
      (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Time ||
       !arg.span || arg.span.start < binding.argument.span!.end || arg.quantity ||
       arg.relation !== AdviceRelation.On || !unannotatedCoordinatedArgument(arg)))) return false;
  return !nonlocal?.scopeRequirements?.length && !amount.synsem.nonlocal?.scopeRequirements?.length &&
    !headSign.selectedScheduleDaughters && !amount.selectedScheduleDaughters &&
    onlyDefinedFields(head, ["method", "route"]) && onlyDefinedFields(amount.synsem.head, ["dose"]) &&
    onlyDefinedFields(cont, ["clauseKind"]) && onlyDefinedFields(amount.synsem.cont, ["clauseKind"]) &&
    onlyDefinedFields(valence, ["instructionActions", "instructionDirectives", "instructionWithholding"]) &&
    (!valence.instructionWithholding || valence.instructionWithholding.every(d => d.requiresNegation)) &&
    onlyDefinedFields(amount.synsem.valence, ["temporal"]) && onlyDefinedFields(amount.synsem.valence.temporal, ["doseRanges"]);
}

/** The regular coordination construction must have discharged the lexical
 * head's wider reading. Each selected Time stays with its own measured
 * administration, including when the later members inherit the Method. */
function ownsMeasuredClocks(course: HpsgSign | undefined, origin: AdviceFrame): boolean {
  const members = course?.synsem.cont.utterance?.members;
  if (!members || members.length < 2) return false;
  for (let i = 0; i < members.length; i++) {
    const { synsem, sourceRange } = members[i];
    const clocks = synsem.valence.temporal?.clocks, amounts = synsem.valence.temporal?.doseRanges;
    if (clocks?.length !== 1 || clocks[0].selectedScope !== "administration" ||
        amounts?.length !== 1 || amounts[0].start < sourceRange.start ||
        amounts[0].end > clocks[0].sourceRange.start || clocks[0].sourceRange.end > sourceRange.end) return false;
    const actions = synsem.valence.instructionActions;
    if (!i && (actions?.length !== 1 || selectedActionOrigin(actions[0]) !== selectedActionOrigin(origin))) return false;
    for (const action of actions ?? []) {
      if (action.span.start < sourceRange.start || action.span.end > sourceRange.end ||
          action.args.some(argument => !argument.span || argument.span.start < sourceRange.start ||
            argument.span.end > sourceRange.end ||
            argument.role !== AdviceArgumentRole.Amount && argument.role !== AdviceArgumentRole.Time)) return false;
    }
  }
  return true;
}

type GuardLexicon = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

function soleGuardLeaf(starts: GuardLexicon, start: number): HpsgSign | undefined {
  const entries = starts[start];
  const sign = entries?.length === 1 ? entries[0].sign : undefined;
  return sign && sign.span.start === start && sign.consumedTokenIndices.length === sign.span.end - start ? sign : undefined;
}

/** A route spelling may absorb a terminal delimiter. If both entries carry
 * exactly the same code and text, only the shorter one leaves the independently
 * signed link available between two complete guarded administrations. */
function routeBeforeIndependentLink(starts: GuardLexicon, start: number): HpsgSign | undefined {
  const entries = starts[start];
  if (entries?.length !== 2) return;
  const a = entries[0].sign, b = entries[1].sign;
  if (!a || !b || a.type !== "route-sign" || b.type !== "route-sign") return;
  const short = a.span.end < b.span.end ? a : b, long = short === a ? b : a;
  const route = short.synsem.head.route, outer = long.synsem.head.route;
  const link = soleGuardLeaf(starts, short.span.end);
  if (!route?.code || !outer || !route.sourceRange || !outer.sourceRange ||
      route.code !== outer.code || route.text !== outer.text ||
      !onlyDefinedFields(route, ["code", "text", "sourceRange"]) || !onlyDefinedFields(outer, ["code", "text", "sourceRange"]) ||
      scalarFields(long) !== ScalarField.Route || route.sourceRange.start !== outer.sourceRange.start ||
      route.sourceRange.end !== short.tokens[short.tokens.length - 1].sourceEnd ||
      outer.sourceRange.end !== long.tokens[long.tokens.length - 1].sourceEnd ||
      !link || marker(link)?.kind !== "independent" || long.span.end !== link.span.end) return;
  return short;
}

/** A registered state can introduce either a procedure condition or the
 * indication of a measured administration. Keep both signed predicates
 * until the actual consequent discharges its valence. */
function guardReadings(starts: GuardLexicon, at: number): HpsgSign[] | undefined {
  const entries = starts[at];
  if (!entries || !entries.length || entries[0].sign?.type !== "medication-guard-phrase") return;
  const readings: HpsgSign[] = [];
  for (const { sign } of entries) {
    const g = sign?.synsem.valence.instructionCondition;
    if (!sign || sign.type !== "medication-guard-phrase" || !g?.clinicalCondition || !g.predicate ||
        !g.clinicalGuard && (g.clinicalCondition.kind !== "state" || !g.clinicalCondition.finding) ||
        g.alternative || g.antecedent || sign.warnings?.length || sign.selectedScheduleDaughters ||
        sign.span.start !== at || sign.span.end !== entries[0].sign!.span.end ||
        sign.consumedTokenIndices.length !== sign.span.end - at ||
        !onlyDefinedFields(sign.synsem.head, []) || !onlyDefinedFields(sign.synsem.valence, ["instructionCondition"]) ||
        !onlyDefinedFields(sign.synsem.cont, []) || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    readings.push(sign);
  }
  const first = readings[0].synsem.valence.instructionCondition!;
  if (first.clinicalGuard) return readings.length === 1 ? readings : undefined;
  // Every alternative is a fronted state on this exact predicate source.
  // The command constructor below must reject the procedure reading for
  // the actual measured target, leaving one eligible indication.
  if (!readings.some(sign => sign.synsem.valence.instructionCondition!.prnReading?.conditional) ||
      readings.some(sign => {
        const guard = sign.synsem.valence.instructionCondition!;
        return guard.clinicalGuard || guard.relation !== AdviceRelation.If ||
          guard.sourceStart !== first.sourceStart || guard.sourceEnd !== first.sourceEnd ||
          guard.clinicalCondition?.kind !== "state" || !guard.clinicalCondition.finding;
      })) return;
  return readings;
}

/** An independently linked series of obligatory fronted predicates has one
 * local consequent for each predicate. Resolve its actual measured head and
 * scalar complements before introducing the independent link. */
export function guardedCourseRoot(
  context: HpsgClauseContext, starts: GuardLexicon,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utteranceRule: HpsgPhraseRule<HpsgClauseContext>
): HpsgSign | undefined {
  if (starts[0]?.[0].sign?.type !== "medication-guard-phrase") return;
  const members: { guards: HpsgSign[]; delimiter?: HpsgSign; head: HpsgSign; amount: HpsgSign;
    modifiers: HpsgSign[]; link?: HpsgSign; alternative?: { marker: HpsgSign; time: HpsgSign } }[] = [];
  let alternatives = false;
  let start = 0, link: HpsgSign | undefined;
  let coordinatedBoundary = false, selectedTime = false, scopeCompetitor = false;
  while (start < context.limit) {
    const guards = guardReadings(starts, start);
    if (!guards) return;
    const boundary = guards[0].span.end;
    let head = soleGuardLeaf(starts, boundary), delimiter: HpsgSign | undefined;
    // A nominal coordinator has no left Event between a complete
    // predicate and its measured Method. Keep the signed delimiter.
    const entries = starts[boundary];
    if (!head && guards[0].synsem.valence.instructionCondition!.clinicalGuard && entries?.length === 2) {
      const a = entries[0].sign, b = entries[1].sign;
      const connector = a?.type === "connector-sign" ? a : b;
      const nominal = a === connector ? b : a;
      if (nominal?.type !== "event-coordinator-sign" || nominal.synsem.cont.eventSyntax?.kind !== "connector" ||
          connector?.type !== "connector-sign" || !connector.synsem.cont.coordinationMarker?.implicit ||
          nominal.warnings?.length || connector.warnings?.length || nominal.span.end !== boundary + 1 ||
          connector.span.end !== nominal.span.end || connector.consumedTokenIndices.length !== 1) return;
      coordinatedBoundary = true;
      head = connector;
    }
    if (head?.type === "connector-sign" && head.synsem.cont.coordinationMarker?.implicit &&
        head.synsem.cont.instructionRelationMarkers?.length === 1 && head.synsem.cont.instructionRelationMarkers[0].implicit &&
        head.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then) {
      delimiter = head;
      head = soleGuardLeaf(starts, delimiter.span.end);
    }
    const amount = head && soleGuardLeaf(starts, head.span.end);
    if (!head || !amount) return;
    const arity = head.synsem.valence.instructionActions?.[0]?.args.length;
    // A second argument must be the exact selected terminal Time,
    // never an independently scoped Clock or a Substance alternative.
    const event = arity === 2 && guards[0].synsem.valence.instructionCondition!.clinicalGuard &&
      starts[amount.span.end] ? scalarEventAt(starts, amount.span.end, true) : undefined;
    const selection = event?.synsem.cont.eventSelections?.[0];
    if ((!event && arity !== 1) || !scalarMeasuredHead(head, amount, selection?.source)) return;
    if (event && selection) {
      // The measured member already proved the Time lies inside the Event.
      // The scalar proof also needs that single actual argument to exhaust it.
      const frame = head.synsem.valence.instructionActions![0];
      const time = frame.args[0].role === AdviceArgumentRole.Time ? frame.args[0] : frame.args[1];
      const daughter = selection.daughters[0];
      const nominal = event.tokens[daughter.nominal.start - event.span.start];
      if (!nominal || !time.span || time.relation !== daughter.argumentRelation ||
          time.normalized !== event.synsem.head.schedule!.when![0] ||
          time.span.start !== (daughter.recurring ? selection.source.start : nominal.sourceStart) ||
          time.span.end !== selection.source.end || frame.span.end !== time.span.end) return;
    }
    if (event) {
      if (event.consumedTokenIndices.length !== event.span.end - amount.span.end) return;
      selectedTime = true;
    }
    const modifiers: HpsgSign[] = event ? [event] : [];
    let fields = ScalarField.Amount;
    let alternative: { marker: HpsgSign; time: HpsgSign } | undefined;
    start = event ? event.span.end : amount.span.end;
    while (start < context.limit) {
      if (modifiers.length === 1 && (event || fields === (ScalarField.Amount | ScalarField.Cadence)) &&
          guards.length === 1 && guards[0].synsem.valence.instructionCondition!.clinicalGuard) {
        const disjunction = scalarTimeDisjunction(starts, start);
        if (disjunction) {
          alternative = disjunction;
          alternatives = true;
          start = disjunction.time.span.end;
          break;
        }
      }
      const sign = soleGuardLeaf(starts, start) ?? routeBeforeIndependentLink(starts, start);
      if (!sign) return;
      if (sign.type === "connector-sign") break;
      if (event) return;
      const field = scalarFields(sign);
      if (!field || fields & field) return;
      if (field & (ScalarField.Duration | ScalarField.Clock | ScalarField.Site)) scopeCompetitor = true;
      fields |= field;
      modifiers.push(sign);
      start = sign.span.end;
    }
    members.push({ guards, delimiter, head, amount, modifiers, link, alternative });
    if (start === context.limit) break;
    link = soleGuardLeaf(starts, start);
    if (!link || marker(link)?.kind !== "independent" || link.span.end === context.limit) return;
    start = link.span.end;
  }
  // The nominal coordinator is accounted for only by a signed Event.
  // Keep independent Duration or locative attachment and other Time
  // scopes in the chart, even when one member closes its own Event.
  if (coordinatedBoundary && !selectedTime || selectedTime && scopeCompetitor) return;
  if (members.some(m => !m.guards[0].synsem.valence.instructionCondition!.clinicalGuard) &&
      (members.length < 2 || members.some(m => m.guards[0].synsem.valence.instructionCondition!.clinicalGuard))) return;
  const proof = alternatives ? guardedMemberDomains(context, starts, utteranceRule) : undefined;
  if (alternatives && !proof) return;
  let course: HpsgSign | undefined;
  for (const item of members) {
    let target = adjacent.combine(context, item.head, item.amount);
    for (const modifier of item.modifiers) {
      if (!target) return;
      target = adjacent.combine(context, target, modifier);
    }
    if (!target) return;
    if (item.modifiers[0]?.type === "event-complement-phrase") {
      const selected = target.synsem.cont.eventSelections, actions = target.synsem.valence.instructionActions;
      if (actions?.length !== 1 || selected?.length !== 1 || selected[0].owner !== actions[0] ||
          selected[0].representation !== "schedule" ||
          selectedActionOrigin(actions[0]) !== selectedActionOrigin(item.head.synsem.valence.instructionActions![0])) return;
    }
    if (item.alternative) {
      const tail = utteranceRule.combine(context, item.alternative.marker, item.alternative.time);
      if (!tail) return;
      target = utteranceRule.combine(context, target, tail);
      if (!target) return;
    }
    let local: HpsgSign | undefined;
    for (const guard of item.guards) {
      const predicate = item.delimiter ? adjacent.combine(context, guard, item.delimiter) : guard;
      if (item.alternative) {
        local = predicate && utteranceRule.combine(context, predicate, target);
        break;
      }
      const candidate = predicate && adjacent.combine(context, predicate, target);
      if (!candidate) continue;
      const conditions = candidate.synsem.valence.instructionConditionAntecedents;
      if (local || !candidate.synsem.cont.scopeClosed || conditions?.length !== 1 ||
          !(frontedPrimaryCondition(candidate.synsem, conditions[0]) || measuredIndication(candidate.synsem) === conditions[0]) ||
          conditions[0].sourceEnd > conditions[0].targetStart ||
          conditions[0].targetEnd !== target.tokens[target.tokens.length - 1].sourceEnd ||
          selectedConditionPredicateSign(conditions[0]) !== predicate) return;
      local = candidate;
    }
    if (!local) return;
    if (course && item.link) {
      const marked = utteranceRule.combine(context, item.link, local);
      if (!marked) return;
      course = utteranceRule.combine(context, course, marked);
      if (!course) return;
    } else course = local;
  }
  if (proof && (!course || !proof.owns(course))) return;
  return course;
}

/** A nominal coordinator cannot select a bare cadence or an unmodified PRN.
 * Keep any other Time, explicit indication or internal lexical alternative
 * in the local competition. */
function scalarTimeDisjunction(starts: GuardLexicon, at: number) {
  let link: HpsgSign | undefined;
  for (const { sign } of starts[at] ?? []) {
    if (!sign || sign.span.end !== at + 1 || sign.warnings?.length) return;
    if (sign.type === "event-coordinator-sign" && sign.synsem.cont.eventSyntax?.kind === "connector") continue;
    if (link || sign.type !== "connector-sign") return;
    const boundary = marker(sign);
    if (boundary?.kind !== "alternative" || boundary.condition || boundary.implicit) return;
    link = sign;
  }
  if (!link) return;
  const time = soleGuardLeaf(starts, link.span.end);
  if (!time || !alternativeTiming(time) || time.warnings?.length || time.selectedScheduleDaughters ||
      time.synsem.valence.instructionCondition || time.consumedTokenIndices.length !== time.span.end - link.span.end) return;
  for (let i = link.span.end + 1; i < time.span.end; i++) if (starts[i]?.length) return;
  const prn = time.synsem.valence.prn;
  if (scalarFields(time) !== ScalarField.Cadence && !(time.type === "prn-sign" && prn?.enabled &&
      !prn.reasonText && !prn.reasons?.length && !prn.lookupRequest)) return;
  return { marker: link, time };
}

/** A closed Event can compose with the measured Action after its Amount and
 * explicit Route. Open activities and nominal-internal governors retain the
 * ordinary attachment domain. All of the Event's competing readings survive. */
function closedGuardEvent(starts: GuardLexicon, start: number, end: number): boolean {
  let complete = false;
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "head" && i === start && syntax.heads.length === 1) continue;
    if (syntax?.kind === "phrase" && i === start && sign.span.end === end) {
      const selected = syntax.selection;
      if (selected.kind !== "complement" || selected.daughters.length !== 1 || selected.owner ||
          selected.initialActivity || selected.administration || selected.condition ||
          selected.alternativeDaughters || selected.immediateBase) return false;
      const nominal = selected.daughters[0].nominal;
      if (nominal.kind !== "event" && nominal.kind !== "substance" || nominal.action ||
          nominal.actionSynsem || nominal.administrationRange || nominal.adjuncts || nominal.locations) return false;
      complete = true;
      continue;
    }
    if (syntax?.kind === "nominal" && (syntax.nominal.kind === "event" || syntax.nominal.kind === "substance") &&
        !syntax.nominal.action && !syntax.nominal.actionSynsem && !syntax.nominal.administrationRange &&
        !syntax.nominal.adjuncts && !syntax.nominal.locations) continue;
    if (syntax?.kind === "modifier" && syntax.article || bareEventFragment(sign)) continue;
    return false;
  }
  return complete;
}

/** The Event head consumes its complete complement. Each independently
 * signed nominal must have its own complete phrase, and a bare calendar
 * fragment must occur in one of those same daughters. */
function guardedEventReadings(starts: GuardLexicon, start: number, end: number) {
  let head: HpsgSign | undefined;
  const phrases: HpsgSign[] = [];
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.warnings?.length) return;
    if (sign.type === "event-head-sign" && !head) head = sign;
    else if (sign.type === "event-complement-phrase" && sign.span.end === end &&
        sign.consumedTokenIndices.length === end - start) phrases.push(sign);
    else return;
  }
  if (!head || head.span.end >= end || !phrases.length) return;
  const at = head.span.end;
  for (const phrase of phrases) {
    const event = phrase.synsem.cont.eventSelections?.[0], daughter = event?.daughters[0];
    if (!event || !daughter || event.daughters.length !== 1 || daughter.nominal.start !== at ||
        daughter.nominal.end !== end || daughter.quantity || daughter.unresolved || daughter.recurring ||
        event.owner || event.alternativeDaughters || event.condition || event.administration) return;
  }
  for (let i = start + 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || i !== at || sign.span.end !== end || sign.warnings?.length) return;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "nominal" && phrases.some(phrase => {
      const selected = phrase.synsem.cont.eventSelections![0].daughters[0].nominal;
      return selected === syntax.nominal;
    })) continue;
    if (!bareEventFragment(sign) || !phrases.some(phrase =>
        phrase.synsem.cont.eventSelections![0].daughters[0].nominal.event?.timing === sign.synsem.head.schedule!.when![0])) return;
  }
  return phrases;
}

/** An independent clause may license both a signed recurring Event and
 * its bare daypart, or an elapsed nominal with and without a Schedule.
 * Compare actual closed daughters only. A different target, nominal or
 * amount remains an independent competitor, even at the same boundary. */
function guardedTimeWidth(sign: HpsgSign): number {
  const s = sign.synsem, { valence: v, head: h, cont: c } = s;
  const g = v.instructionConditionAntecedents?.[0], action = v.instructionActions?.[0];
  const binding = h.dose?.actionBinding, t = h.schedule;
  if (sign.type !== "conditional-instruction-phrase" || sign.warnings?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      s.nonlocal?.scopeRequirements?.length || !c.scopeClosed || hasOpenActionDose(s) ||
      hasOpenInstructionDirective(s) || hasOpenInstructionRelation(s) || member(sign).synsem !== s ||
      !g || v.instructionConditionAntecedents!.length !== 1 || !g.predicate || !selectedConditionPredicateSign(g) ||
      !frontedPrimaryCondition(s, g) || g.clinicalCondition?.kind !== "measurement" ||
      c.clinicalAdjunct?.condition !== g.clinicalCondition || g.sourceStart !== sign.tokens[0].sourceStart ||
      g.targetEnd !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !action || v.instructionActions!.length !== 1 || g.frames.length !== 1 || g.frames[0] !== action ||
      action.modality || action.polarity || action.predicate.semanticClass !== "administration" ||
      action.span.end !== g.targetEnd || !binding || binding.frame !== action || binding.preparation ||
      binding.administration || action.args.length !== 3 || action.args.indexOf(binding.argument) < 0 ||
      !t || t.when?.length !== 1 ||
      !onlyDefinedFields(c, ["clauseKind", "scopeClosed", "clinicalAdjunct", "eventSelections"]) ||
      !onlyDefinedFields(v, ["temporal", "instructionActions", "instructionConditionAntecedents",
        "instructionDirectives", "instructionAmounts", "instructionWithholding"]) ||
      !onlyDefinedFields(v.temporal, ["doseRanges", "durations", "eventAnchors", "recurrenceRanges"]) ||
      !onlyDefinedFields(h, ["method", "route", "dose", "schedule"]) ||
      !onlyDefinedFields(t, ["sourceRanges", "attachmentClass", "when", "period", "periodUnit", "duration", "durationUnit"]))
    return -1;
  const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time)?.span;
  const elapsed = action.args.find(arg => arg.role === AdviceArgumentRole.Duration);
  if (!time || !elapsed?.span || !elapsed.quantity?.unit || elapsed.quantity.value === undefined ||
      elapsed.quantity.range || elapsed.quantity.comparator || elapsed.span.end !== g.targetEnd ||
      time.end > elapsed.span.start || !binding.argument.span || binding.argument.span.end > time.start) return -1;

  const event = c.eventSelections?.[0], duration = v.temporal?.durations?.[0];
  if (event) {
    const timing = event.timing?.schedule, daughter = event.daughters[0];
    if (c.eventSelections!.length !== 1 || event.owner !== action || event.condition ||
        event.representation !== "schedule" || event.daughters.length !== 1 || event.alternativeDaughters ||
        !daughter.recurring || daughter.nominal.kind !== "event" || event.source.start !== time.start ||
        event.source.end !== time.end || !timing?.period || timing.period !== t.period ||
        timing.periodUnit !== t.periodUnit || timing.when?.[0] !== t.when[0]) return -1;
  } else if (t.period !== undefined || t.periodUnit !== undefined) return -1;
  if (duration) {
    if (v.temporal!.durations!.length !== 1 || duration.kind !== "duration" ||
        duration.sourceRange.start !== elapsed.span.start || duration.sourceRange.end !== elapsed.span.end ||
        t.duration !== elapsed.quantity.value || t.durationUnit !== elapsed.quantity.unit) return -1;
  } else if (t.duration !== undefined || t.durationUnit !== undefined) return -1;
  const ranges = ownedClinicalSourceRanges(sign);
  for (const range of ranges) if (range.start < g.sourceStart || range.end > g.targetEnd) return -1;
  return sourceLength(ranges, sign.tokens);
}

function retainsGuardedTime(sign: HpsgSign, inventory: GuardLexicon): boolean {
  const { head, valence, cont } = sign.synsem;
  const event = cont.eventSelections?.[0], guard = valence.instructionConditionAntecedents?.[0];
  if (!guard || event && head.schedule?.duration !== undefined) return true;
  const owned = guardedTimeWidth(sign);
  if (owned < 0) return true;
  for (const { sign: other } of inventory[sign.span.start] ?? []) {
    if (!other || other.span.end !== sign.span.end) continue;
    const s = other.synsem, g = s.valence.instructionConditionAntecedents?.[0], selected = s.cont.eventSelections?.[0];
    if (g && g.predicate === guard.predicate && g.clinicalCondition === guard.clinicalCondition &&
        g.sourceEnd === guard.sourceEnd && g.targetStart === guard.targetStart &&
        s.head.method === head.method && s.head.dose === head.dose && s.head.route === head.route &&
        selected && (!event || selected === event) && s.head.schedule?.duration !== undefined &&
        s.head.schedule.when?.[0] === head.schedule?.when?.[0] && guardedTimeWidth(other) > owned) return false;
  }
  return true;
}

/** A mandatory predicate and a separately authored measured Action on each
 * side of an independent connector delimit local grammar charts. Alternative
 * lexical routes, events and predicate readings still compete inside each
 * member. Every complete candidate uses the original binary productions. */
export function guardedMemberDomains(context: HpsgClauseContext, starts: GuardLexicon,
  utteranceRule: HpsgPhraseRule<HpsgClauseContext>) {
  if (starts[0]?.[0].sign?.type !== "medication-guard-phrase" || context.clinicalCache.procedureSpans?.pending?.length) return;
  const { tokens, limit } = context;
  const members: { start: number; end: number; head: HpsgSign; amount: HpsgSign; guards: HpsgSign[];
    choice?: HpsgSign; elapsed?: HpsgSign; bound?: HpsgSign }[] = [];
  let choices = 0, overlapping = false, measuredDirectives = 0;
  let start = 0;
  while (start < limit) {
    const guards: HpsgSign[] = [];
    let body = -1;
    if (starts[start]?.[0].sign?.synsem.valence.instructionCondition?.clinicalGuard) {
      for (const { sign } of starts[start] ?? []) {
        const condition = sign?.synsem.valence.instructionCondition;
        if (!sign || sign.type !== "medication-guard-phrase" || !condition?.clinicalGuard || !condition.predicate ||
            !condition.clinicalCondition || condition.antecedent || condition.alternative || sign.warnings?.length ||
            condition.sourceStart !== tokens[start].sourceStart || body >= 0 && sign.span.end !== body) return;
        body = sign.span.end;
        guards.push(sign);
      }
    } else {
      const states = guardReadings(starts, start);
      if (!states || states.some(sign => sign.synsem.valence.instructionCondition!.sourceStart !== tokens[start].sourceStart)) return;
      guards.push(...states);
      body = guards[0].span.end;
    }
    if (!guards.length) return;
    const delimiters = starts[body];
    let directive: HpsgSign | undefined, instruction: HpsgSign | undefined;
    if (delimiters?.some(row => row.sign?.type === "connector-sign")) {
      for (const { sign } of delimiters) {
        if (!sign) return;
        if (sign.type === "instruction-sign" && !directive && !instruction) {
          const { valence } = sign.synsem;
          if (valence.instructionActions?.length === 1) directive = sign;
          else if (onlyDefinedFields(valence, ["instructions"]) && valence.instructions?.length === 1 &&
              valence.instructions[0].attachment === "administration" && !valence.instructions[0].frames?.length)
            instruction = sign;
          else return;
          continue;
        }
        if (sign.span.end !== body + 1) return;
        if (sign.type === "event-coordinator-sign") continue;
        if (sign.type !== "connector-sign") return;
        if (!sign.synsem.cont.coordinationMarker?.implicit) {
          if (marker(sign) || sign.synsem.valence.instructionCondition) return;
          overlapping = true;
        }
      }
      body++;
    }
    const head = soleGuardLeaf(starts, body), method = head?.synsem.head.method;
    const action = head?.synsem.valence.instructionActions?.[0];
    if (!head || head.type !== "method-sign" || method?.headClass !== "administration" ||
        method.doseReference || method.procedureHead || method.requiresPreparation ||
        head.synsem.valence.instructionActions?.length !== 1 || !action || action.modality || action.polarity ||
        !selectedActionOwnsMethod(action, method)) return;
    let amount = soleGuardLeaf(starts, head.span.end);
    let other = directive?.synsem.valence.instructionActions?.[0];
    if (instruction) {
      // A local instruction may carry the selected wording without
      // projecting an Action. Its Amount still has both signed owners.
      // Require the exact same arguments from the embedded Method and
      // the enclosing command, and leave both in local competition.
      for (const { sign } of starts[head.span.end] ?? []) {
        const selected = sign?.synsem.head.dose?.actionBinding, frame = selected?.frame;
        if (!sign || sign.type !== "dose-sign" || !selected || !frame || selected.preparation ||
            selected.administration || sign.span.end > instruction.span.end ||
            selected.argument.span?.start !== tokens[head.span.end].sourceStart ||
            selected.argument.span.end !== tokens[sign.span.end - 1].sourceEnd ||
            frame.args.indexOf(selected.argument) < 0) return;
        if (frame === action) amount = sign;
        else if (!other && !frame.polarity && !frame.modality &&
            frame.span.start === tokens[body - 1].sourceStart && frame.span.end === action.span.end &&
            frame.predicate.lemma === action.predicate.lemma &&
            frame.predicate.semanticClass === action.predicate.semanticClass &&
            equalStructuredValues(frame.args, action.args)) other = frame;
        else return;
      }
      if (!other || !amount) return;
      overlapping = true;
    }
    if (other && directive) {
      // A directive starting at the guard delimiter can select the same
      // local Amount as the enclosed Method. Keep both native readings.
      if (other.polarity || other.modality || other.span.end !== action.span.end) return;
      let alternate = false;
      for (const { sign } of starts[head.span.end] ?? []) {
        const selected = sign?.synsem.head.dose?.actionBinding;
        if (!sign || sign.type !== "dose-sign" || sign.span.end !== directive.span.end ||
            !selected || selected.preparation) return;
        const owner = selectedActionOrigin(selected.administration ?? selected.frame);
        if (owner === selectedActionOrigin(action)) amount = sign;
        else if (owner === selectedActionOrigin(other)) alternate = true;
        else return;
      }
      if (!alternate) return;
      overlapping = true;
    }
    const binding = amount?.synsem.head.dose?.actionBinding;
    if (amount?.type !== "dose-sign" || !binding || binding.preparation ||
        selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(action)) return;
    let end = amount.span.end, furthest = 0;
    let choice: HpsgSign | undefined, elapsed: HpsgSign | undefined;
    let endpoint: HpsgSign | undefined, bound: HpsgSign | undefined;
    while (end < limit) {
      const link = soleGuardLeaf(starts, end);
      if (link && marker(link)?.kind === "independent") break;
      if (end > amount.span.end) for (const { sign } of starts[end] ?? []) {
        if (sign?.type !== "connector-sign") continue;
        const edge = marker(sign);
        // A connector can also be the actual Time head shared by the
        // two competing Amount owners. Its local readings still compete.
        if (instruction && !choice && !edge?.condition && edge?.kind !== "alternative" &&
            !sign.synsem.valence.instructionCondition && end === instruction.span.end &&
            starts[end]?.some(row => row.sign?.type === "event-head-sign" && row.sign.span.end === sign.span.end) &&
            starts[end]?.some(row => {
              const event = row.sign?.synsem.cont.eventSelections?.[0];
              return row.sign?.type === "event-complement-phrase" && event?.kind === "complement" &&
                event.daughters.length === 1 && event.daughters[0].recurring && !event.condition && !event.owner &&
                event.daughters[0].nominal.start === sign.span.end &&
                event.daughters[0].nominal.end === row.sign.span.end &&
                action.args.some(a => a.role === AdviceArgumentRole.Time && a.span &&
                  (a.span.start === event.source.start ||
                    a.span.start === tokens[event.daughters[0].nominal.start].sourceStart) &&
                  a.span.end === event.source.end);
            })) continue;
        // An overt disjunction after a duration can join two stopping
        // criteria. Require the actual Result argument and keep the
        // connector, nominal and all its local instruction readings.
        if (choice && !edge && choice.span.end === end && !sign.synsem.valence.instructionCondition) {
          const range = choice.synsem.cont.coordinationMarker?.sourceRange;
          if (!range || !sign.synsem.cont.instructionRelationMarkers?.some(marker =>
              marker.kind === AdviceRelation.Until && marker.sourceRange.start === tokens[end].sourceStart)) return;
          for (const row of starts[end] ?? []) {
            if (!row.sign || !selectedCourseEndResult(action, range, row.sign)) continue;
            if (endpoint) return;
            endpoint = row.sign;
          }
          if (!endpoint) return;
          for (let k = amount.span.end; k < choice.span.start; k++) for (const row of starts[k] ?? []) {
            const duration = row.sign?.synsem.valence.temporal?.durations;
            if (row.sign?.type !== "schedule-sign" || row.sign.span.end !== choice.span.start ||
                duration?.length !== 1 || duration[0].kind !== "duration" ||
                duration[0].sourceRange.start !== tokens[k].sourceStart ||
                duration[0].sourceRange.end !== tokens[choice.span.start - 1].sourceEnd ||
                !row.sign.synsem.head.schedule?.duration || !row.sign.synsem.head.schedule.durationUnit) continue;
            if (bound) return;
            bound = row.sign;
          }
          if (!bound) return;
          choice = undefined;
          continue;
        }
        if (endpoint || choice || edge?.kind !== "alternative" || edge.condition || edge.implicit) return;
        choice = sign;
      }
      end++;
    }
    if (endpoint && (endpoint.span.end !== end || !bound || binding.frame !== action ||
        binding.administration || action.args.indexOf(binding.argument) < 0)) return;
    if (instruction && (choice || !other || other.span.end !== tokens[end - 1].sourceEnd ||
        instruction.span.end >= end)) return;
    // The directive and its enclosed Method must select the same
    // Time. A following cadence outside the Action is no such witness.
    if (endpoint && other && instruction && guards.every(g => g.synsem.valence.instructionCondition?.clinicalGuard))
      measuredDirectives++;
    else if (other && !choice && guards.every(g => g.synsem.valence.instructionCondition?.clinicalGuard) &&
        other.predicate.lemma === action.predicate.lemma && action.span.start === tokens[body].sourceStart &&
        other.span.start === tokens[body - 1].sourceStart && end > amount.span.end &&
        action.span.end > tokens[end - 1].sourceStart && action.args.some(time =>
          time.role === AdviceArgumentRole.Time && time.span && time.span.start >= tokens[amount.span.end].sourceStart &&
          other.args.some(arg => arg.role === time.role && arg.span?.start === time.span!.start &&
            arg.span.end === time.span!.end && arg.relation === time.relation && arg.normalized === time.normalized)))
      measuredDirectives++;
    // Keep all competing readings inside the local chart. A complete
    // headless Time must be available up to this independent boundary.
    if (choice && !starts[choice.span.end]?.some(row =>
        row.sign?.span.end === end && alternativeTiming(row.sign))) return;
    // No lexical edge or selected Action argument may reach across the
    // separator. A different Action, reference or later guard can
    // distinguish a global bracketing and keeps ordinary competition.
    for (let index = start; index < end; index++) {
      for (const { sign } of starts[index] ?? []) {
        if (!sign) continue;
        const { head: h, valence, cont, nonlocal } = sign.synsem;
        if (sign.span.end > end || sign.selectedScheduleDaughters?.length || h.method?.doseReference ||
            nonlocal?.scopeRequirements?.length || valence.instructionReferences || valence.instructionSiteEllipsis ||
            cont.utterance || valence.instructionActions?.some(f => f !== other && selectedActionOrigin(f) !== selectedActionOrigin(action))) return;
        if (choice) {
          if (index < choice.span.start && sign.span.end > choice.span.start) return;
          if (index === choice.span.start) {
            if (sign !== choice && (cont.eventSyntax?.kind !== "connector" || sign.span.end !== choice.span.end)) return;
            continue;
          }
          if (index === choice.span.end && sign.span.end === end && alternativeTiming(sign)) {
            // A PRN with its own indication can select a different predicate
            // from the fronted one. Keep their relative scope in the full chart.
            const prn = valence.prn;
            if (prn && (prn.reasonText || prn.reasons?.length || prn.lookupRequest) &&
                guards.some(g => !g.synsem.valence.instructionCondition!.clinicalGuard)) return;
            continue;
          }
        }
        if (valence.prn || valence.instructionCondition && index !== start) return;
        if (endpoint && bound) {
          if (sign === endpoint || sign.type === "connector-sign" &&
              (index === bound.span.end || index === endpoint.span.start)) continue;
          // A bare number remains in competition with its signed
          // schedule. The actual selected duration is checked below.
          if (index === bound.span.start && sign.type === "dose-sign" &&
              !h.dose?.unit && !h.dose?.actionBinding && !h.dose?.range && !h.dose?.comparator &&
              h.dose?.value === bound.synsem.head.schedule!.duration && sign.span.end < bound.span.end) continue;
        }
        // A quantified Duration can also be an elapsed complement. Its
        // selected Action must own that very argument. Keep both it and
        // the Schedule reading in the member chart for normal competition.
        if (sign.type === "procedure-duration-sign") {
          const duration = valence.nominalArgument;
          if (!duration?.quantity || duration.role !== AdviceArgumentRole.Duration ||
              duration.span?.start !== tokens[index].sourceStart ||
              duration.span.end !== tokens[sign.span.end - 1].sourceEnd ||
              action.args.indexOf(duration) < 0) return;
          if (sign.span.end === end) elapsed = sign;
          continue;
        }
        // Keep a bare numeric Amount in local competition with the
        // terminal Duration only when both heads own that entire nominal.
        if (!choice && other && index >= amount.span.end && sign.type === "dose-sign" &&
            h.dose?.value !== undefined && !h.dose.unit && !h.dose.actionBinding &&
            !h.dose.range && !h.dose.comparator && sign.span.end < end &&
            starts[index]?.some(row => {
              const nominal = row.sign, duration = nominal?.synsem.valence.nominalArgument;
              return nominal?.type === "procedure-duration-sign" && nominal.span.end === end &&
                duration?.role === AdviceArgumentRole.Duration && duration.quantity?.value === h.dose!.value &&
                duration.span?.start === tokens[index].sourceStart && duration.span.end === tokens[end - 1].sourceEnd &&
                action.args.indexOf(duration) >= 0 && other.args.some(arg =>
                  arg.role === duration.role && arg.span?.start === tokens[index].sourceStart &&
                  arg.span.end === tokens[end - 1].sourceEnd && arg.quantity?.value === h.dose!.value &&
                  arg.quantity?.unit === duration.quantity?.unit);
            })) continue;
        if (index >= amount.span.end && (!onlyDefinedFields(h, ["route", "schedule"]) ||
            !onlyDefinedFields(cont, ["clauseKind", "eventSyntax", "eventSelections"]) ||
            !onlyDefinedFields(valence, ["site", "temporal", "instructions"]) ||
            !onlyDefinedFields(valence.temporal, ["eventAnchors", "clocks", "durations", "independentFrequency",
              "independentCadence", "countCadences", "recurrenceRanges", "dailyFrequencyDefault"]) ||
            !onlyDefinedFields(h.schedule, ["when", "timeOfDay", "sourceRanges", "attachmentClass",
              "frequency", "frequencyMax", "period", "periodMax", "periodUnit", "timingCode", "duration", "durationUnit"]))) return;
        for (const frame of valence.instructionActions ?? []) {
          if (frame.span.start < tokens[start].sourceStart) return;
          furthest = Math.max(furthest, frame.span.end);
          for (const argument of frame.args) if (argument.span) {
            if (argument.span.start < tokens[start].sourceStart) return;
            furthest = Math.max(furthest, argument.span.end);
          }
        }
      }
    }
    if (furthest > tokens[end - 1].sourceEnd) return;
    if (choice) choices++;
    members.push({ start, end, head, amount, guards, choice, elapsed, bound });
    if (end === limit) break;
    start = soleGuardLeaf(starts, end)!.span.end;
    if (start === limit) return;
  }
  if (members.length < 2 || overlapping && !choices && measuredDirectives !== members.length) return;
  const indications = !members[0].guards[0].synsem.valence.instructionCondition!.clinicalGuard;
  if (!choices && members.some(arm => !arm.guards[0].synsem.valence.instructionCondition!.clinicalGuard !== indications)) return;
  const localEnd = new Int32Array(limit), completeEnds = new Uint8Array(limit + 1);
  const guardedBody = new Int32Array(limit), selectedOperand = new Int32Array(limit);
  for (const arm of members) {
    localEnd.fill(arm.end, arm.start, arm.end);
    completeEnds[arm.end] = 1;
    if (arm.start) localEnd[arm.start - 1] = -arm.end;
    if (choices) continue;
    if (overlapping) {
      // Both heads select this Amount and the same complete Time.
      // Bind the Amount at either head before attaching the Event.
      // The delimiter must still compete on both sides of the guard.
      const action = arm.head.synsem.valence.instructionActions![0];
      const at = arm.amount.span.end, end = arm.elapsed?.span.start ?? arm.end;
      const binding = arm.amount.synsem.head.dose?.actionBinding;
      if (at < end && binding?.frame === action && !binding.administration &&
          binding.argument.span?.start === tokens[arm.amount.span.start].sourceStart &&
          binding.argument.span.end === tokens[at - 1].sourceEnd &&
          action.args.length === (arm.elapsed ? 3 : 2) && action.args.indexOf(binding.argument) >= 0 &&
          action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span?.start === tokens[at].sourceStart &&
            arg.span.end === tokens[end - 1].sourceEnd) &&
          starts[at]?.some(row => {
            const phrase = row.sign, event = phrase?.synsem.cont.eventSelections?.[0];
            return phrase?.type === "event-complement-phrase" && phrase.span.end === end &&
              !phrase.warnings?.length && event?.kind === "complement" && !event.owner &&
              !event.condition && !event.alternativeDaughters && event.daughters.length === 1 &&
              event.daughters[0].nominal.kind === "event" && event.daughters[0].recurring;
          })) {
        guardedBody[arm.start] = arm.head.span.start;
        selectedOperand[arm.amount.span.start] = at;
      }
      continue;
    }
    const route = soleGuardLeaf(starts, arm.amount.span.end);
    const hasRoute = route && scalarFields(route) === ScalarField.Route && !route.synsem.head.route?.attachmentClass;
    const eventStart = hasRoute ? route.span.end : arm.amount.span.end;
    if (eventStart === arm.end || !scalarMeasuredHead(arm.head, arm.amount, indications ?
        { start: tokens[eventStart].sourceStart, end: tokens[arm.end - 1].sourceEnd } : undefined) ||
        !closedGuardEvent(starts, eventStart, arm.end)) continue;
    guardedBody[arm.start] = arm.head.span.start;
    selectedOperand[arm.amount.span.start] = arm.amount.span.end;
    if (arm.guards[0].span.end < arm.head.span.start)
      selectedOperand[arm.guards[0].span.end] = arm.head.span.start;
    if (hasRoute) selectedOperand[route.span.start] = route.span.end;
  }
  let grounded = !overlapping && members.every(arm => guardedBody[arm.start] !== 0 &&
    (!arm.start || tokens[arm.start - 2].sourceEnd <= tokens[arm.start - 1].sourceStart &&
      tokens[arm.start - 1].sourceEnd <= tokens[arm.start].sourceStart));
  if (!choices && indications && !grounded) return;
  // A terminal nominal and Schedule compete within their actual member.
  // A local maximum is sufficient only after every complete alternative
  // proves the same closed Action, Event and bound. Otherwise the chart
  // resumes the unrestricted joins with all competing readings intact.
  const bounded = !grounded && !choices && !overlapping && !indications && members.every(arm => {
    const nominal = arm.elapsed, duration = nominal?.synsem.valence.nominalArgument;
    if (!nominal || !duration?.quantity?.unit || duration.quantity.value === undefined ||
        duration.quantity.range || duration.quantity.comparator || nominal.span.start <= arm.amount.span.end ||
        !closedGuardEvent(starts, arm.amount.span.end, nominal.span.start)) return false;
    const row = starts[nominal.span.start];
    if (row?.length !== 2) return false;
    const other = row[0].sign === nominal ? row[1].sign : row[0].sign;
    if (other?.type !== "schedule-sign" || other.span.end !== arm.end ||
        other.synsem.head.schedule?.duration !== duration.quantity.value ||
        other.synsem.head.schedule.durationUnit !== duration.quantity.unit) return false;
    for (let i = nominal.span.start + 1; i < arm.end; i++) if (starts[i]?.length) return false;
    return true;
  });
  let certifiedIndications: HpsgSign | undefined;
  function assembleProduct(inventory: GuardLexicon, uniqueMaximum: (readings: HpsgSign[]) => HpsgSign | undefined) {
    const chosen: HpsgSign[] = [];
    for (const arm of members) {
      const alternatives: HpsgSign[] = [];
      for (const { sign } of inventory[arm.start] ?? []) {
        if (!sign || sign.span.end !== arm.end) continue;
        const item = member(sign);
        if (sign.synsem.cont.utterance || item.synsem !== sign.synsem ||
            item.sourceRange.start !== tokens[arm.start].sourceStart || item.sourceRange.end !== tokens[arm.end - 1].sourceEnd ||
            sign.consumedTokenIndices.length !== arm.end - arm.start ||
            !groundedGuardMember(item, bounded ? arm.elapsed!.synsem.valence.nominalArgument : undefined) ||
            utterance(sign).adjuncts) return;
        alternatives.push(sign);
      }
      let witness: HpsgSign | undefined;
      if (bounded) {
        // Both closed readings keep the same head, amount, predicate,
        // Event and elapsed nominal. Only a Schedule may also project
        // that bound. Ownership precedes score and adds across disjoint
        // complete members. If no unique bound wins, resume all joins.
        let bestWidth = -1;
        for (const sign of alternatives) {
          const ranges = ownedClinicalSourceRanges(sign);
          for (const range of ranges) if (range.start < tokens[arm.start].sourceStart ||
              range.end > tokens[arm.end - 1].sourceEnd) return;
          const width = sourceLength(ranges, sign.tokens);
          if (width === bestWidth) witness = undefined;
          if (width > bestWidth) { witness = sign; bestWidth = width; }
        }
        if (witness?.synsem.head.schedule?.duration === undefined) return;
      } else witness = uniqueMaximum(alternatives);
      if (!witness) return;
      chosen.push(witness);
    }
    let root = chosen[0];
    for (let i = 1; i < chosen.length; i++) {
      const link = soleGuardLeaf(starts, members[i].start - 1)!;
      const tail = utteranceRule.combine(context, link, chosen[i]);
      const joined = tail && utteranceRule.combine(context, root, tail);
      if (!joined) return;
      root = joined;
    }
    const result = root.synsem.cont.utterance;
    if (!result || result.members.length !== chosen.length ||
        !result.members.every((item, i) => item.synsem === chosen[i].synsem)) return;
    if (indications) certifiedIndications = root;
    return root;
  }
  return {
    // Never constrain local production. Source ownership adds across
    // disjoint independent links, before score or features break ties.
    admitsDaughters: overlapping && !choices && !indications && !context.clinicalCache.procedureIndication &&
      members.every(arm => !!arm.elapsed) ? (left: HpsgSign, right: HpsgSign, inventory: GuardLexicon) => {
        if (localEnd[left.span.start] < 0 && right.span.end === -localEnd[left.span.start])
          return retainsGuardedTime(right, inventory);
        return !!left.span.start || left.span.end !== members[0].end || retainsGuardedTime(left, inventory);
      } : undefined,
    // The bound head and explicit Route precede every competing Event.
    // Share their construction, then send *all* licensed Event readings
    // to the same independent-member comparison as chart-built signs.
    lexicalProduct: (grounded || bounded) && !indications ? (adjacent: HpsgPhraseRule<HpsgClauseContext>,
      durationRule: HpsgPhraseRule<HpsgClauseContext>) => {
      const operands: { route?: HpsgSign; events: HpsgSign[]; delimiter?: HpsgSign; schedule?: HpsgSign }[] = [];
      for (const arm of members) {
        if (arm.guards.length !== 1) return;
        const route = bounded ? undefined : soleGuardLeaf(starts, arm.amount.span.end);
        if (!bounded && (!route || scalarFields(route) !== ScalarField.Route ||
            route.synsem.head.route?.attachmentClass || route.span.end >= arm.end)) return;
        const events = guardedEventReadings(starts, route ? route.span.end : arm.amount.span.end,
          bounded ? arm.elapsed!.span.start : arm.end);
        if (!events) return;
        let schedule: HpsgSign | undefined;
        if (bounded) {
          const nominal = arm.elapsed!, duration = nominal.synsem.valence.nominalArgument!;
          const action = arm.head.synsem.valence.instructionActions![0], binding = arm.amount.synsem.head.dose!.actionBinding!;
          if (events.length !== 1 || events[0].synsem.cont.eventSelections![0].daughters[0].nominal.kind !== "event" ||
              binding.frame !== action || binding.administration || binding.preparation ||
              action.args.length !== 3 || action.args.indexOf(binding.argument) < 0 ||
              action.args.some(arg => arg !== duration && arg !== binding.argument &&
                (arg.quantity || !eventNominalArgument(arg, events[0].synsem.cont.eventSelections![0], context)))) return;
          const row = starts[nominal.span.start]!;
          schedule = row[0].sign === nominal ? row[1].sign : row[0].sign;
          if (!schedule || schedule.warnings?.length || nominal.warnings?.length) return;
        }
        let delimiter: HpsgSign | undefined;
        if (arm.guards[0].span.end < arm.head.span.start) {
          const row = starts[arm.guards[0].span.end];
          if (!row) return;
          delimiter = row.find(x => x.sign?.type === "connector-sign")?.sign;
          if (!delimiter || delimiter.span.end !== arm.head.span.start ||
              !delimiter.synsem.cont.coordinationMarker?.implicit ||
              row.some(x => x.sign !== delimiter && x.sign?.type !== "event-coordinator-sign")) return;
        }
        operands.push({ route, events, delimiter, schedule });
      }
      const inventory: { sign: HpsgSign }[][] = [];
      for (let i = 0; i < members.length; i++) {
        const arm = members[i], { route, events, delimiter, schedule } = operands[i];
        let predicate = arm.guards[0];
        if (delimiter) {
          const marked = adjacent.combine(context, predicate, delimiter);
          if (!marked) return;
          predicate = marked;
        }
        const measured = adjacent.combine(context, arm.head, arm.amount);
        const target = measured && route ? adjacent.combine(context, measured, route) : measured;
        if (!target) return;
        const candidates: { sign: HpsgSign }[] = [];
        for (const event of events) {
          const bound = adjacent.combine(context, target, event);
          if (!bound) return;
          // The elapsed complement and the Schedule share the same signed
          // measured Event. Their different native productions both compete.
          if (schedule) {
            const elapsed = durationRule.combine(context, bound, arm.elapsed!);
            const nominal = elapsed && adjacent.combine(context, predicate, elapsed);
            if (!nominal) return;
            candidates.push({ sign: nominal });
          }
          const body = schedule ? adjacent.combine(context, bound, schedule) : bound;
          const local = body && adjacent.combine(context, predicate, body);
          if (!local) return;
          candidates.push({ sign: local });
        }
        inventory[arm.start] = candidates;
      }
      return assembleProduct(inventory, uniqueIndependentMaximum);
    } : undefined,
    completeProduct: grounded ? (inventory: GuardLexicon, uniqueMaximum: (readings: HpsgSign[]) => HpsgSign | undefined) => {
      grounded = false;
      return assembleProduct(inventory, uniqueMaximum);
    } : undefined,
    admits(start: number, end: number): boolean {
      const bound = localEnd[start];
      // The selected fronted guard takes its fully measured consequent.
      // Preserve every local complement of the explicit Action.
      if (!indications && (guardedBody[start] && end > guardedBody[start] && end < bound ||
          selectedOperand[start] && end > selectedOperand[start])) return false;
      return end <= bound || !grounded && (end === -bound || start === 0 && !!completeEnds[end]);
    },
    owns(root: HpsgSign): boolean {
      if (context.clinicalCache.procedureSpans?.pending?.length || !choices && indications && root !== certifiedIndications) return false;
      const u = root.synsem.cont.utterance;
      if (u?.kind !== "independent" || u.pending ||
          u.members.length !== members.length + choices || u.links.length !== u.members.length - 1) return false;
      // A predicate can appear as a shared adjunct of the very same
      // alternatives. Its scope must stop at the local phase boundary.
      if (choices) for (const adjunct of u.adjuncts ?? []) {
        const first = u.members[adjunct.from], last = u.members[adjunct.to];
        if (!first || !last || first.phase !== last.phase || first.sourceRange.start !== adjunct.sourceRange.start ||
            !frontedConditionScope(adjunct, first)) return false;
      }
      let index = 0;
      for (const arm of members) {
        const first = u.members[index], origin = selectedActionOrigin(arm.head.synsem.valence.instructionActions![0]);
        const start = tokens[arm.start].sourceStart, choice = arm.choice;
        const primary = first.synsem.valence.instructionConditionAntecedents?.[0];
        if (!primary || !(frontedPrimaryCondition(first.synsem, primary) ||
            (indications || choices) && measuredIndication(first.synsem) === primary) ||
            !arm.guards.some(g => g.synsem.valence.instructionCondition!.predicate === primary.predicate)) return false;
        const initial = index;
        const last = choice ? index + 1 : index;
        for (; index <= last; index++) {
          const item = u.members[index], s = item.synsem, branch = index !== initial;
          const guard = s.valence.instructionConditionAntecedents?.[0], binding = s.head.dose?.actionBinding;
          if (!guard || s.valence.instructionConditionAntecedents!.length !== 1 || !selectedConditionPredicateSign(guard) ||
              !binding || selectedActionOrigin(binding.administration ?? binding.frame) !== origin ||
              item.daughters || !!item.choice !== !!choice ||
              item.sourceRange.start !== (branch ? tokens[choice!.span.end].sourceStart : start) ||
              item.sourceRange.end !== tokens[(!branch && choice ? choice.span.start : arm.end) - 1].sourceEnd ||
              guard.targetEnd > item.sourceRange.end) return false;
          if (arm.bound) {
            const schedule = arm.bound.synsem.head.schedule!;
            const duration = arm.bound.synsem.valence.temporal!.durations![0];
            if (s.cont.clinicalAdjunct?.courseEnd?.anchor !== "unresolved" ||
                s.head.schedule?.duration !== schedule.duration ||
                s.head.schedule?.durationUnit !== schedule.durationUnit ||
                !s.valence.temporal?.durations?.some(d => d === duration)) return false;
          }
          if ((choices || overlapping) && (binding.preparation || guard.sourceStart !== start ||
              guard.targetStart !== origin.span.start || guard.targetEnd !== item.sourceRange.end)) return false;
          // An overt PRN has its own source range. Require the same
          // predicate and its actual selected Action, not a second
          // derivation of the indication from that new Time range.
          if (branch && (first.choice!.groupId !== item.choice!.groupId ||
              first.choice!.branchId === item.choice!.branchId || item.phase !== first.phase ||
              guard.predicate !== primary.predicate || guard.frames.length !== 1 ||
              selectedActionOrigin(guard.frames[0]) !== origin)) return false;
          const link = u.links[index - 1];
          if (index && (link.kind !== (branch ? "alternative" : "independent") ||
              link.from !== index - 1 || link.to !== index ||
              link.sourceRange.start !== tokens[branch ? choice!.span.start : arm.start - 1].sourceStart)) return false;
        }
      }
      return true;
    }
  };
}

type ScalarLexicon = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** Select the complete Event only where the admitted temporal head and its
 * nominal exhaust the other readings. Standalone open nominals have no
 * selector in an otherwise scalar administration. Keep an independent
 * action, alternative governor, scope, or crossing daughter in competition. */
export function scalarEventAt(starts: ScalarLexicon, start: number, selectedTime = false): HpsgSign | undefined {
  let phrase: HpsgSign | undefined, head: HpsgSign | undefined;
  for (const { sign } of starts[start]!) {
    if (!sign) continue;
    if (sign.type === "event-complement-phrase" && !phrase) phrase = sign;
    else if (sign.type === "event-head-sign" && !head) head = sign;
    else if (sign.type !== "event-nominal-sign") return;
  }
  const syntax = head?.synsem.cont.eventSyntax, selected = phrase?.synsem.cont.eventSelections;
  if (!head || !phrase || syntax?.kind !== "head" || syntax.heads.length !== 1 ||
      selected?.length !== 1 || phrase.warnings?.length || phrase.selectedScheduleDaughters?.length) return;
  const event = selected[0], daughter = event.daughters[0], when = phrase.synsem.head.schedule?.when;
  const recurrence = selectedTime && daughter?.recurring === "calendar" && syntax.heads[0].recurring === "calendar";
  if (recurrence) {
    const schedule = phrase.synsem.head.schedule, ranges = phrase.synsem.valence.temporal?.recurrenceRanges;
    if (schedule?.periodUnit !== FhirPeriodUnit.Day || schedule.period !== 1 ||
        ranges?.length !== 1 || ranges[0].start !== event.source.start || ranges[0].end !== event.source.end) return;
  }
  if (event.kind !== "complement" || event.owner || event.representation !== "schedule" ||
      event.daughters.length !== 1 || daughter.nominal.kind !== "event" || !daughter.nominal.event ||
      daughter.nominal.start !== head.span.end || daughter.nominal.end !== phrase.span.end ||
      daughter.quantity || (daughter.recurring && !recurrence) || daughter.unresolved || daughter.nominal.adjuncts ||
      daughter.relation !== syntax.heads[0].relation || daughter.argumentRelation !== syntax.heads[0].argumentRelation ||
      when?.length !== 1 || !onlyDefinedFields(phrase.synsem.head.schedule,
        recurrence ? ["when", "sourceRanges", "period", "periodUnit"] : ["when", "sourceRanges"]) ||
      !onlyDefinedFields(phrase.synsem.valence, ["temporal"]) ||
      !onlyDefinedFields(phrase.synsem.valence.temporal, recurrence ? ["eventAnchors", "recurrenceRanges"] : ["eventAnchors"]) ||
      phrase.synsem.valence.temporal?.eventAnchors?.length !== 1 ||
      phrase.synsem.valence.temporal.eventAnchors[0].event !== when[0]) return;
  for (let i = start; i < phrase.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign === phrase || sign === head) continue;
    if (sign.span.end > phrase.span.end) return;
    const other = sign.synsem.cont.eventSyntax;
    if (other?.kind === "modifier" && other.article && i >= head.span.end) continue;
    if (other?.kind === "nominal") {
      const nominal = other.nominal;
      if (nominal.kind === "event" && (nominal.event?.timing === daughter.nominal.event.timing ||
          !nominal.event && nominal.argument?.conceptId &&
          nominal.argument.conceptId === daughter.nominal.argument?.conceptId)) continue;
      // The meal lexeme also supplies its Substance meaning. A temporal
      // Before/After head selects the Event reading of that very nominal.
      if (nominal.kind === "substance" && (daughter.relation === "before" || daughter.relation === "after") &&
          nominal.start === daughter.nominal.start && nominal.end === daughter.nominal.end &&
          nominal.argument?.conceptId && nominal.argument.conceptId === daughter.nominal.argument?.conceptId) continue;
    }
    if (i >= head.span.end && bareEventFragment(sign) && sign.synsem.head.schedule!.when![0] === daughter.nominal.event.timing) continue;
    return;
  }
  return phrase;
}

/** A lone Event modifier cannot take a cadence as its nominal. Its
 * independently admitted full recurrence is the only complete reading. */
function scalarCadenceAt(starts: ScalarLexicon, start: number): HpsgSign | undefined {
  const entries = starts[start]!;
  if (entries.length !== 2) return;
  const first = entries[0].sign, second = entries[1].sign;
  const cadence = first?.type === "schedule-sign" ? first : second;
  const modifier = cadence === first ? second : first;
  if (!cadence || modifier?.type !== "event-modifier-sign" || modifier.span.end !== start + 1 ||
      cadence.span.end !== start + 2 || scalarFields(cadence) !== ScalarField.Cadence) return;
  const rest = starts[start + 1];
  if (rest?.length === 1 && rest[0].sign && rest[0].sign.span.end === cadence.span.end &&
      scalarFields(rest[0].sign) === ScalarField.Cadence) return cadence;
}

/** A complete lexical count can share its path with two shorter cadences.
 * Keep the competition whenever those shorter signs can actually combine. */
function scalarCountAt(context: HpsgClauseContext, starts: ScalarLexicon, start: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const entries = starts[start]!;
  if (entries.length !== 2) return;
  const a = entries[0].sign, b = entries[1].sign;
  const full = a?.span.end === start + 2 ? a : b, first = full === a ? b : a;
  const rest = starts[start + 1];
  const second = rest?.length === 1 ? rest[0].sign : undefined;
  if (!full || !first || !second || full.span.end !== start + 2 || first.span.end !== start + 1 ||
      second.span.end !== full.span.end || scalarFields(full) !== ScalarField.Cadence ||
      scalarFields(first) !== ScalarField.Cadence || scalarFields(second) !== ScalarField.Cadence ||
      !second.synsem.valence.temporal?.countCadences?.length) return;
  const time = full.synsem.head.schedule!, count = first.synsem.head.schedule!, unit = second.synsem.head.schedule!;
  if (time.frequency === count.frequency && time.period === unit.period && time.periodUnit === unit.periodUnit &&
      !adjacent.combine(context, first, second)) return full;
}

/** A measured Method already selects its route. An open modifier without a
 * nominal selector cannot detach a matching anatomical noun, while a second
 * complete lexical route, independent Site head, or wider sign stays live. */
function scalarRouteAt(starts: ScalarLexicon, start: number, routeCode: string): HpsgSign | undefined {
  const entries = starts[start]!;
  if (entries.length !== 2) return;
  const a = entries[0].sign, b = entries[1].sign;
  const route = a?.type === "route-sign" ? a : b, other = route === a ? b : a;
  if (!route || scalarFields(route) !== ScalarField.Route || route.synsem.head.route?.code !== routeCode ||
      route.span.end !== start + 2 || other?.span.end !== start + 1 ||
      other.synsem.cont.eventSyntax?.kind !== "modifier" || other.synsem.cont.eventSyntax.article) return;
  const inside = starts[start + 1];
  if (!inside || !inside.every(({ sign }) => sign && sign.span.end === route.span.end &&
      (sign.synsem.cont.eventSyntax?.kind === "modifier" || scalarFields(sign) === ScalarField.Site &&
       sign.synsem.valence.site?.routeHint === routeCode))) return;
  return route;
}

/** A Site abbreviation can also denote a recurrence. Only the ordinary
 * cadence construction decides whether that reading survives the adjacent
 * recurrence. The measured Amount must still admit the Site in its turn. */
function scalarSiteBeforeCadence(context: HpsgClauseContext, starts: ScalarLexicon, start: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const entries = starts[start]!;
  if (entries.length !== 2) return;
  const a = entries[0].sign, b = entries[1].sign;
  const site = a?.type === "site-sign" ? a : b, competing = site === a ? b : a;
  if (site?.type !== "site-sign" || site.synsem.valence.site?.source !== "abbreviation" ||
      !competing || site.span.end !== competing.span.end || scalarFields(competing) !== ScalarField.Cadence) return;
  const next = starts[site.span.end];
  const cadence = next?.length === 1 ? next[0].sign : undefined;
  if (cadence && scalarFields(cadence) === ScalarField.Cadence && !adjacent.combine(context, competing, cadence)) return site;
}

/** With a single contiguous lexical path and a single writer per field,
 * scalar attachments within one administration commute. Each explicit
 * linker selects complete, independently timed members. Use the registered
 * binary productions for each deduction; abandon this normal form on any
 * competing complete reading, outstanding operand, repeated slot, or failed join. */
export function scalarCourseRoot(
  context: HpsgClauseContext, starts: ScalarLexicon,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>
): HpsgSign | undefined {
  let fields = 0;
  let clockHead: AdviceFrame | undefined, hasMethod = false;
  let resolved: (HpsgSign | undefined)[] | undefined;
  let inheritsAmount = false, resolvedTiming = false;
  let measuredHead: HpsgSign | undefined, singleAdministration = false, explicitRoute = false;
  let siteCode: string | null | undefined;
  let completedSites: Set<string> | undefined;
  const cadencePhase = ScalarField.Cadence | ScalarField.Duration;
  const timed = ScalarField.Cadence | ScalarField.Clock | ScalarField.Event;
  let series: "sequence" | "coordination" | "alternative" | undefined;
  for (let start = 0; start < context.limit;) {
    const entries = starts[start];
    let sign = entries?.length === 1 ? entries[0].sign : undefined;
    if (!sign && entries && fields === ScalarField.Amount && !hasMethod) {
      sign = scalarSiteBeforeCadence(context, starts, start, adjacent);
      if (sign) (resolved ??= [])[start] = sign;
    }
    if (!sign && entries && !clockHead && (fields & ScalarField.Amount) && !(fields & (ScalarField.Clock | ScalarField.Event))) {
      if (!hasMethod && !(fields & ScalarField.Cadence)) {
        sign = scalarCadenceAt(starts, start) ?? scalarEventAt(starts, start);
        if (sign) resolvedTiming = true;
      }
      if (!sign && !series) {
        const route = measuredHead?.synsem.head.route?.code;
        if (!(fields & ScalarField.Cadence)) {
          sign = route ? scalarRouteAt(starts, start, route) : undefined;
          sign ??= scalarCountAt(context, starts, start, adjacent);
          if (!sign && hasMethod) sign = scalarCadenceAt(starts, start);
        }
        if (!sign && (hasMethod || (fields & ScalarField.Cadence))) sign = scalarEventAt(starts, start);
        if (sign) singleAdministration = true;
      }
      if (sign) (resolved ??= [])[start] = sign;
    }
    if (!sign || sign.consumedTokenIndices.length !== sign.span.end - start) return;
    start = sign.span.end;
    if (sign.type === "connector-sign") {
      if (singleAdministration) return;
      const link = marker(sign);
      // An independent marker ends a bounded taper on its own coded Site.
      // Require a distinct measured Site course on the other side as well.
      if (link?.kind === "independent" && link.implicit && series === "sequence" &&
          inheritsAmount && fields === ScalarField.Cadence && siteCode && !resolvedTiming && !hasMethod) {
        if (completedSites?.has(siteCode)) return;
        (completedSites ??= new Set()).add(siteCode);
        siteCode = undefined;
        series = undefined;
        inheritsAmount = false;
        fields = 0;
        continue;
      }
      if (!link || link.implicit || link.condition || clockHead && !(fields & ScalarField.Clock) ||
          link.kind !== "sequence" && link.kind !== "coordination" && link.kind !== "alternative" ||
          series && series !== link.kind || !(fields & ScalarField.Amount) &&
          !(inheritsAmount && (fields & ScalarField.Cadence) && !(fields & ~cadencePhase)) ||
          !(fields & (link.kind === "sequence" ? timed : ScalarField.Clock))) return;
      if (resolvedTiming && link.kind !== "sequence") return;
      series = link.kind;
      // A bounded administration supplies its measured Amount to a following
      // cadence fragment through the ordinary sequence construction.
      inheritsAmount = series === "sequence" && !resolvedTiming && !hasMethod &&
        (fields & cadencePhase) === cadencePhase && !(fields & ~(cadencePhase | ScalarField.Amount | ScalarField.Site | ScalarField.Route));
      fields = 0;
    } else if (sign.type === "method-sign") {
      const following = starts[start];
      const amount = following?.length === 1 ? following[0].sign : undefined;
      if (fields || resolved || clockHead || !amount || amount.consumedTokenIndices.length !== amount.span.end - start ||
          !scalarMeasuredHead(sign, amount)) return;
      hasMethod = true;
      measuredHead = sign;
      const frame = sign.synsem.valence.instructionActions![0];
      if (frame.args.length > 1) clockHead = frame;
      fields = ScalarField.Amount | (sign.synsem.head.route ? ScalarField.Route : 0);
      start = amount.span.end;
    } else {
      const introduced = sign.type === "event-complement-phrase" && resolved?.[sign.span.start] === sign
        ? ScalarField.Event : scalarFields(sign);
      if ((fields & ScalarField.Event) && (introduced & timed)) return;
      const matchingMethodRoute = measuredHead && !explicitRoute && !series && introduced === ScalarField.Route &&
        (fields & ScalarField.Route) && measuredHead.synsem.head.route?.code === sign.synsem.head.route?.code;
      if (matchingMethodRoute) { singleAdministration = true; explicitRoute = true; }
      if (!introduced || (introduced & fields) && !matchingMethodRoute || clockHead &&
          introduced !== ScalarField.Clock && introduced !== ScalarField.Amount) return;
      if (introduced & ScalarField.Site) siteCode = siteCode === undefined ? sign.synsem.valence.site?.coding?.code ?? null : null;
      fields |= introduced;
    }
  }
  if (!(fields & ScalarField.Amount) && !(inheritsAmount && (fields & ScalarField.Cadence) &&
      !(fields & ~cadencePhase)) || series && !(fields &
      (series === "sequence" ? timed : ScalarField.Clock))) return;
  if (completedSites && (!siteCode || completedSites.has(siteCode) || series !== "sequence" ||
      !inheritsAmount || fields !== ScalarField.Cadence)) return;
  let course: HpsgSign | undefined, local: HpsgSign | undefined, connector: HpsgSign | undefined;
  for (let start = 0; start < context.limit;) {
    const sign = resolved?.[start] ?? starts[start]![0].sign!;
    start = sign.span.end;
    if (sign.type === "connector-sign") {
      connector = sign;
      continue;
    }
    local = local ? adjacent.combine(context, local, sign) : sign;
    if (!local) return;
    if (start === context.limit || (resolved?.[start] ?? starts[start]![0].sign!).type === "connector-sign") {
      if (course && connector) {
        const marked = utterance.combine(context, connector, local);
        if (!marked) return;
        course = utterance.combine(context, course, marked);
        if (!course) return;
      } else course = local;
      local = undefined;
    }
  }
  if (singleAdministration) {
    if (!course?.synsem.head.dose?.unit || course.synsem.valence.site) return;
    const actions = course.synsem.valence.instructionActions, source = measuredHead?.synsem.valence.instructionActions?.[0];
    if (source ? actions?.length !== 1 || selectedActionOrigin(actions[0]) !== selectedActionOrigin(source) : actions?.length) return;
    if (fields & ScalarField.Event) {
      const selected = course.synsem.cont.eventSelections;
      if (selected?.length !== 1 || selected[0].owner !== actions?.[0] || selected[0].representation !== "schedule") return;
    }
  }
  return !clockHead || ownsMeasuredClocks(course, clockHead) ? course : undefined;
}
