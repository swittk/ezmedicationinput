import { registeredRelationAlternativeCoding } from "../advice";
import { closedTimedReviewOnlyOperand, closedBoundedProductAvoidance } from "./operand-closure";
import { AUTHORED_PROHIBITION_RULE, administrationStyleNominalEnd } from "./rules/instruction-rules";
import { explicitDoseLexicalEnd, explicitRouteEnd } from "./rules/core-rules";
import { AUTHORED_QUALIFIED_MATERIAL_RULE } from "./instruction-occurrences";
import { isSentenceBoundaryChar } from "../lexer/surface";
import { coordinatedRightSiteTokens, selectedAnchoredSites, independentSite, timedSiteNominal } from "./rules/site-rules";
import { localNegativeWithholding, dormantMethodWithholding } from "./withholding-source";
import { unmeasuredProcedureRecipient, closedIndependentProcedure, closedOperand, selectedElapsedCareOwner } from "./operand-closure";
import { getDoseQuantityUnit, normalizeBodySiteKey } from "../maps";
import { resolveBodySiteAnatomyDefinition } from "../body-site-grammar";
import { SNOMED_SYSTEM } from "../snomed";
import { unresolvedAuthoredTime, selectedOccurrenceBoundRange, selectedProcedureDate } from "./schedule-recurrence";
import { tokenBoundaryAtOrAfter } from "../lexer/lex";
import { LexKind } from "../lexer/token-types";
import { ProhibitionSlot } from "./signature";
import { initialConditionTarget, medicationLimit, conditionCanCloseMarker, plainScopeTarget } from "./condition-source";
import { literalPortKey } from "./port-key";
import { selectedQualifiedMaterialEnd, isSelectedAuthoredClockWindow, isSelectedProductPurpose, selectedActionOrigin, selectedActionDescendsFrom } from "../action-origin";
import { isClockTimeArgument, isWeekdayTimeArgument, measuredParticipantRole, ownsProcedureDisplacement } from "../action-complements";
import { plainClinicalNumberAt } from "./quantity-lexicon";
import { exactSourceTokenIndex } from "./source-ranges";
import { unmeasuredRuntimeArgument, bindAdministrationDuration, civilPhaseIntervalDaughter, selectedElapsedStart, fixedElapsedStartUnit, intrinsicElapsedPoint, elapsedPointSelects, type NativeElapsedPoint } from "./duration-valence";
import { afterSentenceBoundary, actionValencesEndingAtHead, actionValencesEndingAtSource, coveringActionValences, framesStartingAt, selectedActionValenceAt, soleActionArgumentOwner, actionArgumentsAt } from "./procedural-context";
import { selectedActivityPredicatePort, frontedEventAtComma, frontedEventAcceptsOwner, qualifiedMealAlternative, closedAdviceAmount, ownsLocalActionDose, conditionTargetToken, hardConditionDelimiter, implicitCoordinationDelimiter, unlocatedCleansingAction, unboundConjunctiveClockPositions, unownedMeasuredClockBound, directRepeatNominal, measuredRepeatBinding, completeClinicalFinding, positionedRepeatCadence, repeatEventPosition, repeatClockPosition } from "./action-scope";
import { isPreparedProductUse, measuredModalRepeat, modalRepeat, modalRepeatNominal, isElapsedRepeatReference, isFirstAdministrationReference, isMeasuredFollowUpAdministration, isMedicationOccurrenceCondition } from "../instruction-concept-terminology";
import { equalStructuredValues } from "../stable-structure";
import { directiveSurfaceLicensed, actionDirectiveLicenseAt, actionMatchAt, selectedConsequentPrefixAt } from "../instruction-action-parser";
import { ACTION_SEQUENCE_MARKERS, relationHasGrammarFeature, resolveActionRelationSurface } from "../relation-terminology";
import { acceptsElidedRepeatDose, briefPhysicalRetentionDuration, licensesAdministrationDuration } from "../instruction-action-terminology";
import { evidenceAt } from "./evidence-history";
import { conditionalDirectiveBoundaryAt, precedingConditionHead, bareConditionOperand, intrinsicConditionCandidatesAt, intrinsicConditionMarkerAt, registeredGuardOwnsScalarLink, scalarCrossesMeasuredGuard, signTraits, selectSchema, SIGN_TRAIT_BITS, type HpsgConstructionSelection } from "./constructions";
import { nativeSourceMeaning, foldPhaseRow } from "./source-history";
import { CLOSED_PROCEDURE_TRAITS, preparedRecipientDomains, sealOrderedPrefix, refineLocalSequenceMember, procedureSequenceConstraint, procedureSequenceConstraintFromAtom,
  procedureSequenceMarkerConstraint, composeProcedureSequenceConstraint, completedProcedureScope, inertThenSiteArity, spansSitePair,
  procedureSequenceConstraintForSite, type ProcedureSequenceBoundary, type ProcedureSequenceConstraint,
  type ProcedureSequenceInputConstraint, type ProcedureSequenceMarkerConstraint } from "./procedure-sequence-domains";
import { procedureMethodInputConstraint, composeProcedureMethodConstraint, pendingMaterialParticipant, selectedMaterialParticipant, type MaterialValencePort,
  type ProcedureMethodInputConstraint, type ProcedureAtomConstraint } from "./procedure-method-domains";
import { independentActionTechnique, composeIndependentActionTechnique, type IndependentActionTechnique } from "./administration-technique";
import { EventTiming, AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, RouteCode, type AdviceArgument, type AdviceFrame, type BodySiteSpatialRelation, type FhirCoding, type ParseOptions, type TextRange } from "../types";
import { selectedBareMethodTime, matchesBareMethodTime, directPreparationNominal, directAvoidanceNominal, selectedBoundedAvoidanceNominal, selectedMaterialEvent, measuredWithAccompanimentDose, mealCounselAction, standaloneWarningArguments, closedProcedureTimeFrame, selectedLexicalActionDefinition, nominalContainsSelectedAmount, selectedActionDoseArgument, ownsProcedureIndication, selectedArgumentHeads, selectedMaterialAdvice, selectedLocatedMaterialProcedure, inheritedOrderedEvents, selectedActionOccurrences, selectedActionOwnsMethod, selectedElapsedManipulation, unannotatedCoordinatedArgument, lexicalMethodAmountOwner, selectedActionAttachment, selectedActionLocalDuration, selectedEventBindingClosed, intrinsicActionDirective, inheritedActionEvent, opaqueWorkflowArgument, selectedMeasuredAmountNominal, selectedDoseObjectEnd, coveredDoseComplementEnd, selectsCompleteSite, typedMeasuredSiteArgument, measuredSiteManner, type ExplicitProcedureNominalRoute } from "./action-binding";


import { hasDirectiveGovernor, hasOpenInstructionDirective, isFollowUpAction, selectedOpaqueActionEnd, selectedSignedActionContinuations } from "./action-directives";
import { avoidanceObject, nominalRepeatTarget, unmeasuredCleansingCadenceOwner, elapsedManipulationCadenceOwner, administrationMeasure, localAdministrationMeasureDelimiter, unboundAdministrationFlow, groundedProcedureSite, elapsedSiteProcedure, independentNominalDirective, standaloneProcedureCount, procedureDurationRange, procedureRecurrence, selectedActionElapsedComplement, selectedIndexedProcedureDuration, signedEventTime, governedCalendarArguments, measuredPendingWindow, incompleteWithholdingWindow, selectedWithholdingOccurrence, selectsHoldCalendar, selectedSignedNominalCalendar, selectedNegativeNecessityCalendar, commandRole, BoundaryRole, selectedProcedureEventCadenceOwner, directionalCareCadenceArgument, durationProcedure, selectedDirectiveClosure, unheadedAdviceAction, scopedModalAdvice, permissiveSafetyAdvice, selectedAdviceCadenceSource, localUnboundAdviceCadence, mergeCoordinationMarker, type NativeUnificationSource } from "./unification";
import { resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { argumentEventTiming, codingEquivalent, frameActionDefinition, terminalDirectionalClock } from "../instruction-graph-ownership";
import { instructionOccurrenceSpan } from "./instruction-occurrences";
import { unownedQuantifiedDirectionalEvent, alternateNegativeMealNominal, eventComplementCandidatesAt, eventConstituentLexicalRule, lexicalEventComplement, selectedActivityProductNominal, selectsWithoutActivity, type HpsgEventSelection } from "./event-constituents";
import { eventExpressionPartsAt, eventOffsetQuantityAt, licensesTrailingEventOffset, mealRelationFromToken, relatedEventTimingExpression } from "./event-lexicon";
import { MEAL_TIMING_BY_RELATION, terminalClockStop, parseClockToken, coordinationConnectorKind, EVENT_OFFSET_UNRESOLVED_CONNECTORS, normalizeTokenLower, pairedDoseSiteMarker, sequenceConnectorEnd } from "./lexical-classes";
import { closesCoordinatedIndication, measuredRepeatEventContinuation, pendingRepeatIndication, prnNominalOwnsOpaqueRange, prnNominalOwnsUnresolvedToken, prnAt, MEDICATION_PURPOSE_RULE } from "./rules/prn-rules";
import { hasIndependentEventTime, hasCadenceOrLimit, authoredOccurrenceMaximumAt, closedCadenceNominalEnd, closedClockChoiceOperand, cadenceBoundaryNominalAt, durationNominalAt, pendingOccurrenceExtent, boundedAuthoredActivity, relativeAdministrationIntervalSign, timeOfDayRule, weekdayNominalAt, closedWeekdayPositionTail } from "./rules/timing-rules";

const trailingEventMeasures = new WeakMap<HpsgClauseContext, Map<number, number>>();
/** The published Time may preserve the Event nominal but omit its displacement.
 * Ask for the original measure at the Method boundary or at the complete
 * authored Time endpoint. The later Event rule still checks attachment. */
function hasAuthoredEventMeasure(context: HpsgClauseContext | undefined, boundary: number,
  argument: AdviceFrame["args"][number]): boolean {
  const range = argument.span;
  if (!context || !range) return false;
  const leading = eventOffsetQuantityAt(context, boundary);
  const head = leading && context.tokens[leading.next];
  if (leading?.minutes !== undefined && head && head.sourceStart < range.start &&
      mealRelationFromToken(normalizeTokenLower(head)) === argument.relation) return true;
  let endings = trailingEventMeasures.get(context);
  if (!endings) {
    endings = new Map();
    trailingEventMeasures.set(context, endings);
    for (let at = 0; at < context.limit; at++) {
      const measure = eventOffsetQuantityAt(context, at);
      if (measure?.minutes === undefined || measure.next > context.limit ||
          !licensesTrailingEventOffset(measure)) continue;
      endings.set(context.tokens[measure.next - 1].sourceEnd, context.tokens[at].sourceStart);
    }
  }
  return (endings.get(range.end) ?? -1) > range.start;
}

/** A source-complete registered Event leaves a Method waiting for
 * one exact Time daughter, not an arbitrary untyped adjacent schedule. */
function hasSelectedEventNominal(context: HpsgClauseContext | undefined, boundary: number,
  argument: AdviceFrame["args"][number], target: readonly EventTiming[] | undefined, receivesAuthoredNeed = false): boolean {
  const range = argument.span, relation = argument.relation;
  const token = context?.tokens[boundary], first = context?.tokens[boundary + 1];
  if (!context || !token || !first || !range || argument.quantity || argument.conceptId ||
      argument.authoredPhrase || target?.length !== 1 || first.sourceStart !== range.start ||
      (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) ||
      mealRelationFromToken(normalizeTokenLower(token)) !== relation) return false;
  const { parts, members } = eventExpressionPartsAt(context, boundary + 1);
  const event = relatedEventTimingExpression(parts, relation);
  return !!event && event.timing === target[0] && members[event.length - 1]?.sourceEnd === range.end &&
    (receivesAuthoredNeed || !pendingMethodPredicate(context, range.end));
}

/** Read the actual registered Event at the selected Method's own
 * boundary. A headed Object, signed recipient, or material does not
 * itself become a Meal recipient in the compact read. */
function selectedMethodMealEvent(context: HpsgClauseContext | undefined, sign: HpsgSign,
  argument: AdviceArgument, receivesAuthoredNeed: boolean): boolean {
  if (!context || argument.relation !== AdviceRelation.With) return false;
  const port = selectedBareMethodTime(sign);
  if (!port || port.argument !== argument ||
      !receivesAuthoredNeed && pendingMethodPredicate(context, port.range.end)) return false;
  const last = exactSourceTokenIndex(context.tokens, "ends", port.range.end);
  if (last < sign.span.end) return false;
  for (const actual of eventComplementCandidatesAt(context, sign.span.end, undefined, last + 1)) {
    if (matchesBareMethodTime(port, actual)) return true;
  }
  return false;
}

/** Keep the original bare Method's recurring Time as a positive port
 * even when the same Method can receive a future prepared Amount. */
function selectedRecurringMethodEvent(context: HpsgClauseContext | undefined, sign: HpsgSign,
  argument: AdviceArgument, allowed: readonly EventTiming[] | undefined): string | undefined {
  if (!context || sign.span.start || !sign.synsem.head.method?.applicationVerb ||
      context.clinicalCache.authoredPredicateCandidate || argument.relation) return;
  const port = selectedBareMethodTime(sign), timing = argumentEventTiming(argument);
  if (!port || port.argument !== argument || !timing || !allowed || allowed.indexOf(timing) < 0) return;
  const last = exactSourceTokenIndex(context.tokens, "ends", port.range.end);
  if (last < sign.span.end) return;
  // The original outer sequence must be closed before this incomplete
  // Method receives its Time. An alternative or unrelated later regimen
  // cannot be validated by the local recurring position.
  const next = context.tokens[last + 1], terminal = afterSentenceBoundary(context, context.limit)
    ? context.limit - 1 : context.limit;
  const start = next && isSentenceBoundaryChar(context.state.input, next.sourceStart) ? last + 2 :
    context.clinicalCache.afterOvertSequence?.has(last + 2) ? last + 2 : undefined;
  if (start === undefined || start >= terminal) return;
  const source = context.tokens[start].sourceStart;
  const destination = context.tokens[terminal - 1].sourceEnd;
  if (!framesStartingAt(context, source).some(frame => frame.span.start === source &&
      frame.span.end === destination && selectedElapsedManipulation(frame))) return;
  for (const candidate of eventComplementCandidatesAt(context, sign.span.end, undefined, last + 1)) {
    const event = candidate.synsem.cont.eventSelections?.[0], daughter = event?.daughters[0];
    const selected = event?.timing?.arguments[0], schedule = event?.timing?.schedule;
    if (event?.kind !== "complement" || event.representation !== "schedule" || event.owner || event.condition ||
        event.administration || event.coordination || event.daughters.length !== 1 ||
        !daughter?.recurring || daughter.relation || daughter.quantity || daughter.unresolved ||
        daughter.nominal.kind !== "event" || daughter.nominal.event?.timing !== timing ||
        event.timing!.arguments.length !== 1 || schedule?.when?.length !== 1 || schedule.when[0] !== timing ||
        event.source.end !== port.range.end || selected?.role !== AdviceArgumentRole.Time ||
        selected.span?.start !== port.range.start || selected.span.end !== port.range.end ||
        selected.conceptId !== argument.conceptId || !codingEquivalent(selected.coding, argument.coding)) continue;
    return selectedEventTimeIdentity(event);
  }
}

/** An independently closed Method cannot also supply the still-open
 * operand of an immediately authored predicate. That native predicate
 * keeps its original source and competing attachment rights. */
function pendingMethodPredicate(context: HpsgClauseContext | undefined, end: number): boolean {
  if (!context) return false;
  let lo = 0, hi = context.limit;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (context.tokens[mid].sourceEnd < end) lo = mid + 1;
    else hi = mid;
  }
  return context.tokens[lo]?.sourceEnd === end && !!intrinsicConditionMarkerAt(context, lo + 1);
}

import { dependentRepeatLimit, isCadenceArgument, isIndicatedRepeatEvent, isRepeatOccurrence, isRepeatTime, modalRepeatCadence, repeatCourse } from "./cadence-argument";
import { affirmativeSequenceRepeat, elapsedRepeatHead, modalObjectRepeat, proceduralRepeatObject, selectedRepeatObjectMeasure, repeatCadenceNominal, selectedActionEnd, measuredRepeatMethod, singleMeasuredEventDaughter, completeIndicationManner, markedRepeatIndication, scopeSelectedSite, selectedDestinationSite, unmeasuredRepeat } from "./action-scope";
import { ownedClinicalSourceRanges, sourceLength } from "./chart";
import { selectedDirectiveDomains } from "./directive-domains";
import { activityEventNominalAt, unresolvedGovernedClockPoint, type HpsgClauseContext } from "./rule-context";
import type { HpsgMotherAcceptance, HpsgActiveConstraint, HpsgInstructionFeature, HpsgInstructionWithholdingDaughter, HpsgRestrictedProduction, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Port { start: number; end: number; origin: AdviceFrame; quantity?: { value: number; unit: string } }
interface Guard { start: number; end: number; low: number; high: number; delimiterEnd?: number }

function matchesGuardExtent(g: { sourceStart: number; sourceEnd: number }, port: Guard): boolean {
  return g.sourceStart === port.low && (g.sourceEnd === port.high || g.sourceEnd === port.delimiterEnd);
}

// The selected Action ports are fixed before guard resolution. Index
// their incoming implicit delimiters by the authored predicate end.
// Distinct connectors with the same port agree. Two different ports
// make this cut ambiguous even when another predicate is also available.
function sourceGroundedGuards(context: HpsgClauseContext, starts: Daughters,
  ports: readonly (Port | null | undefined)[]) {
  const after: number[] = [];
  const guards: (Guard | null)[] = [];
  function destination(end: number): number {
    if (ports[end]) return end;
    if (after[end] !== undefined) return after[end];
    let next = 0;
    for (const { sign } of starts[end] ?? []) {
      if (sign?.type !== "connector-sign" || !ports[sign.span.end]) continue;
      const { instructionRelationMarkers: links, coordinationMarker: marker } = sign.synsem.cont;
      if (links?.length !== 1 || links[0].kind !== AdviceRelation.Then || !links[0].implicit ||
          marker && !marker.implicit) continue;
      if (next && next !== sign.span.end) return after[end] = -1;
      next = sign.span.end;
    }
    return after[end] = next;
  }
  function select(start: number): Guard | undefined {
    let result: Guard | undefined, fallback: Guard | undefined, fallbackAmbiguous = false;
    for (const { sign } of starts[start] ?? []) {
      const g = sign?.synsem.valence.instructionCondition;
      if (!sign || !g?.predicate || g.alternative || g.restrictive || g.calendarDayCondition ||
          !(("coding" in g.predicate && g.predicate.coding) ||
            g.clinicalCondition?.kind === "state" && g.clinicalCondition.expected === true &&
            g.predicate.span?.end === g.sourceEnd) ||
          g.sourceStart !== context.tokens[start].sourceStart ||
          g.sourceEnd !== context.tokens[sign.span.end - 1].sourceEnd) continue;
      const next = destination(sign.span.end);
      if (next < 0) return;
      if (!next) continue;
      const selected: Guard = { start, end: next, low: g.sourceStart, high: g.sourceEnd,
        delimiterEnd: next > sign.span.end ? context.tokens[next - 1].sourceEnd : undefined };
      if ("coding" in g.predicate && g.predicate.coding) {
        if (result && result.end !== next) return;
        result = selected;
      } else {
        if (fallback && fallback.end !== next) fallbackAmbiguous = true;
        fallback = selected;
      }
    }
    if (result && fallback && fallback.end < result.end) return;
    return result ?? (fallbackAmbiguous ? undefined : fallback);
  }
  return (start: number): Guard | undefined => {
    if (guards[start] === undefined) guards[start] = select(start) ?? null;
    return guards[start] ?? undefined;
  };
}

// A predicate whose consequent already selects its own Action cannot
// be the complement of the preceding Duration or of another predicate.
// Each intervening delimiter is a separate dependency on the original
// recipient group. Preserve all readings inside both local operands.
export function withholdingBounds(context: HpsgClauseContext, starts: Daughters,
  begin: number, end: number, delimiter: (sign: HpsgSign) => boolean) {
  const { tokens, limit } = context;
  let ports: (Port | null | undefined)[] | undefined;
  for (let i = end; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    const v = sign?.synsem.valence;
    if (!sign || v?.instructionWithholding?.length !== 1 || v.instructionActions?.length !== 1 ||
        sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    const hold = v.instructionWithholding[0];
    if (hold.requiresNegation || hold.adviceOnly || hold.calendarAdviceOnly ||
        hold.target.hasUnconsumedSource || !hold.target.dose && !hold.target.when?.length &&
        !hold.target.timeOfDay?.length) continue;
    const origin = selectedActionOrigin(hold.frame);
    if (origin !== selectedActionOrigin(v.instructionActions[0]) || origin.span.start !== tokens[i].sourceStart ||
        origin.span.end !== tokens[sign.span.end - 1].sourceEnd) continue;
    const prior = (ports ??= [])[i];
    if (prior === undefined) ports[i] = { start: i, end: sign.span.end, origin };
    else if (prior && (prior.end !== sign.span.end || prior.origin !== origin)) ports[i] = null;
  }
  if (!ports) return;
  const guardAt = sourceGroundedGuards(context, starts, ports);
  // Index the next cut once per left edge. Equal lexical Action
  // occurrences at distinct offsets remain separate consequents.
  const bounds: number[] = [];
  let cursor = begin;
  for (let i = end; i < limit; i++) {
    const edge = starts[i]?.length === 1 && starts[i]![0].sign;
    if (!edge || !delimiter(edge)) continue;
    const guard = guardAt(edge.span.end);
    if (!guard) continue;
    const action = ports[guard.end];
    if (!action) continue;
    if (action.end < limit) {
      const row = starts[action.end];
      const next = row?.length === 1 && row[0].sign;
      if (!next || !delimiter(next) || next.span.end !== limit &&
          !starts[next.span.end]?.some(d => d.sign?.synsem.valence.instructionCondition?.clinicalCondition)) continue;
    }
    while (cursor < i) bounds[cursor++] = i;
    i = action.end - 1;
  }
  return bounds.length ? bounds : undefined;
}

function temporalSyntax(sign: HpsgSign): boolean {
  const event = sign.synsem.cont.eventSyntax;
  if (!event) return false;
  if (event.kind === "modifier" || event.kind === "connector") return true;
  if (event.kind === "nominal") return event.nominal.kind === "activity" || event.nominal.kind === "opaque";
  const heads = event.kind === "head" ? event.heads : event.kind === "phrase" ? event.selection.daughters : undefined;
  if (heads?.length !== 1) return false;
  const head = heads[0];
  return (head.relation === "before" || head.relation === "after") &&
    !head.unresolved && !head.quantity && !head.cadence && !head.recurring && !head.nominalRelation && !head.argumentRelation &&
    (event.kind !== "phrase" || event.selection.daughters[0].nominal.kind !== "qualified-meal");
}

/** A single condition may select several withholding Actions on a
 * complete measured directive. Their Objects and Durations belong to
 * the individual heads. Only the coordinated warning can choose the
 * actual recipients. */
function coordinatedRestrictions(context: HpsgClauseContext, starts: Daughters) {
  const { tokens, limit } = context;
  const head = starts[0]?.find(d => d.sign?.synsem.head.method)?.sign;
  const source = head?.synsem.valence.instructionActions;
  if (!head || source?.length !== 1) return;
  const owner = selectedActionOrigin(source[0]);
  if (owner.span.end >= tokens[limit - 1].sourceEnd || !owner.args.some(a => a.role === AdviceArgumentRole.Time)) return;
  const dose = starts[head.span.end]?.find(({ sign }) => sign?.synsem.head.dose?.actionBinding)?.sign;
  const binding = dose?.synsem.head.dose?.actionBinding;
  if (!binding || binding.preparation || selectedActionOrigin(binding.frame) !== owner) return;
  let pivot = head.span.end;
  while (pivot < limit && tokens[pivot - 1].sourceEnd < owner.span.end) pivot++;
  const boundary = starts[pivot]?.length === 1 && starts[pivot]![0].sign;
  if (!boundary || boundary.type !== "connector-sign" || tokens[pivot - 1].sourceEnd !== owner.span.end ||
      boundary.synsem.cont.instructionRelationMarkers?.length !== 1 ||
      !boundary.synsem.cont.instructionRelationMarkers[0].implicit) return;
  const start = boundary.span.end;
  if (!starts[start]?.some(d => d.sign?.synsem.valence.instructionCondition)) return;
  const ports: (Port | undefined)[] = [];
  const targets = new Map<AdviceFrame, string>();

  for (let i = start; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    const v = sign.synsem.valence, w = v.instructionWithholding?.[0];
    if (!v.instructionActions?.length) continue;
    if (v.instructionActions.length !== 1 || v.instructionWithholding?.length !== 1 || !w ||
        w.requiresNegation || w.adviceOnly || w.calendarAdviceOnly || w.target.when?.length !== 1 ||
        w.target.dose || w.target.site || w.target.quantifier || w.target.members || w.target.hasUnconsumedSource) return;
    const action = selectedActionOrigin(w.frame);
    if (action.span.start !== tokens[i].sourceStart || action !== selectedActionOrigin(v.instructionActions[0]) ||
        action.modality || action.polarity || action.args.some(a => a.role !== AdviceArgumentRole.Object &&
          a.role !== AdviceArgumentRole.Duration)) return;
    const prior = ports[i];
    if (prior && prior.origin !== action) return;
    if (tokens[sign.span.end - 1].sourceEnd === action.span.end) {
      ports[i] = { start: i, end: sign.span.end, origin: action };
      targets.set(action, w.target.when[0]);
    }
  }
  if (targets.size < 2) return;
  const guard = sourceGroundedGuards(context, starts, ports)(start);
  if (!guard) return;
  const predicates = new Set<NonNullable<HpsgSynsem["valence"]["instructionCondition"]>>();
  for (const { sign } of starts[start] ?? []) {
    const g = sign?.synsem.valence.instructionCondition;
    if (g && matchesGuardExtent(g, guard)) predicates.add(g);
  }
  let pos = guard.end, count = 0;
  for (;;) {
    const port = ports[pos];
    if (!port || port.end <= pos) return;
    count++;
    pos = port.end;
    const link = starts[pos]?.find(d => d.sign?.type === "connector-sign")?.sign;
    if (pos === limit || link?.span.end === limit && link.synsem.cont.instructionRelationMarkers?.[0].implicit) break;
    if (link?.synsem.cont.coordinationMarker?.coordination !== "conjunction" ||
        link.synsem.cont.coordinationMarker.implicit || link.span.end <= pos) return;
    pos = link.span.end;
  }
  if (targets.size !== count) return;
  const admits = (i: number, j: number) => {
    if (j <= pivot) return true;
    if (i < pivot) return !i && j >= pos;
    if (i === pivot) return j === pos;
    if (i < guard.end) return j <= guard.end || i === start && j === pos;
    return j <= pos;
  };
  return {
    admits, admitsStaged: admits,
    unrestricted: (i: number, j: number) => j <= pivot || i >= guard.end && j <= pos,
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (!u || u.pending) return false;
      const seen = new Set<AdviceFrame>();
      for (const { synsem: s } of u.members) {
        const actual = s.head.dose?.actionBinding;
        if (actual?.argument !== binding.argument || selectedActionOrigin(actual.frame) !== owner) return false;
        for (const scope of s.cont.scopedAdministrations ?? []) {
          const condition = scope.condition;
          if (!condition.predicateDaughter || !predicates.has(condition.predicateDaughter)) return false;
          for (const action of condition.boundWithholdingActions ?? []) {
            const origin = selectedActionOrigin(action), when = targets.get(origin);
            if (!when || seen.has(origin) || s.head.schedule?.when?.[0] !== when) return false;
            const target = s.cont.clinicalAdjunct?.conditionTarget;
            const bounded = origin.args.some(a => a.role === AdviceArgumentRole.Duration);
            if (bounded !== !!target?.durationBounded || bounded &&
                !target?.sourceActionRanges?.some(r => r.start === origin.span.start && r.end === origin.span.end)) return false;
            seen.add(origin);
          }
        }
      }
      return seen.size === targets.size;
    }
  };
}

// A native directive domain may begin with a typed guard; its selected
// Action and local Event are the ports. Both shared and separate conditions
// remain live. When the selected root cannot prove both authored directive
// occurrences and their local Events, chart.ts rewinds to its unrestricted agenda.
export function guardedDirectiveDomains(context: HpsgClauseContext, starts: Daughters, registered = false) {
  const { tokens, limit } = context;
  if (!tokens[0]) return;
  const restrictions = coordinatedRestrictions(context, starts);
  if (restrictions) return restrictions;
  const ports: (Port | undefined)[] = new Array(limit);
  const temporal = new Uint8Array(limit + 1);
  const measured: { start: number; end: number; value: number; unit: string }[] = [];
  const schedules: { start: number; end: number; period: number; unit: string }[] = [];
  for (let i = 0; i < limit; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence: v, cont: c, nonlocal } = sign.synsem;
      if (head.method?.doseReference || v.instructionReferences?.length ||
          nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length) return;
      const dose = head.dose;
      if (dose) {
        if (!dose.unit || dose.value === undefined || dose.range || dose.comparator || dose.defaulted ||
            dose.attachmentClass === "procedure") return;
        if (!measured.some(x => x.start === i && x.end === sign.span.end && x.value === dose.value && x.unit === dose.unit))
          measured.push({ start: i, end: sign.span.end, value: dose.value, unit: dose.unit });
      }
      const schedule = head.schedule;
      if (schedule && schedule.attachmentClass !== "procedure") {
        if (schedule.period === undefined || !schedule.periodUnit || schedule.frequency && schedule.frequency !== 1 ||
            schedule.when?.length || schedule.timeOfDay?.length) return;
        if (!schedules.some(x => x.start === i && x.end === sign.span.end && x.period === schedule.period && x.unit === schedule.periodUnit))
          schedules.push({ start: i, end: sign.span.end, period: schedule.period, unit: schedule.periodUnit });
      }
      // Only one measured successor with one cadence can discharge
      // this dependency. Once there are two, no later sign can undo it.
      if (measured.length > 1 || schedules.length > 1) return;
      const event = c.eventSyntax;
      // All lexical requests have already run. A registered Action adapter
      // can still be consulted while composing a Material, meal, measured
      // offset, modal or warning. Leave those productions on their agenda.
      if (registered && (v.instructionManners || v.instructionCondition?.clinicalGuard ||
          event && !temporalSyntax(sign) || v.instructionActions?.some(frame =>
            frame.force !== AdviceForce.Sequence || frame.modality || frame.polarity ||
            frame.args.some(arg => arg.role === AdviceArgumentRole.Activity
              ? arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After
              : arg.relation || arg.role !== AdviceArgumentRole.Site &&
                arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Container)))) return;
      if (event?.kind === "head" && event.heads.length === 1 && !event.heads[0].unresolved &&
          (event.heads[0].relation === "before" || event.heads[0].relation === "after")) temporal[i] = 1;
      const a = v.instructionActions, d = v.instructionDirectives;
      if (a?.length !== 1 || d?.length !== 1 || a[0].modality || a[0].polarity || !a[0].args.length ||
          d[0].dependent || d[0].complementRelation || a[0].span.start !== tokens[i].sourceStart ||
          d[0].head.start !== tokens[i].sourceStart ||
          !a[0].args.some(arg => !arg.relation && arg.span?.end === a[0].span.end)) continue;
      const origin = selectedActionOrigin(a[0]);
      let end = sign.span.end;
      while (end < limit && tokens[end].sourceEnd <= a[0].span.end) end++;
      if (tokens[end - 1].sourceEnd !== a[0].span.end) continue;
      const previous = ports[i];
      if (previous && previous.origin !== origin) return;
      const amounts = a[0].args.filter(arg => arg.role === "amount" && arg.span?.end === a[0].span.end);
      const quantity = amounts.length === 1 ? amounts[0].quantity : undefined;
      ports[i] = { start: i, end, origin,
        quantity: quantity?.value !== undefined && quantity.unit ? { value: quantity.value, unit: quantity.unit } : undefined };
    }
  }
  for (let i = 0; i < limit; i++) if (ports[i] && !temporal[ports[i]!.end] && !ports[i]!.quantity) ports[i] = undefined;
  const guardAt = sourceGroundedGuards(context, starts, ports);
  const firstGuard = guardAt(0);
  const left = ports[firstGuard?.end ?? 0];
  if (!left) return;
  let right: Port | undefined, rightGuard: Guard | undefined, seam = 0, seamEnd = 0;
  let chain: { port: Port; boundary: number }[] | undefined;
  let requireLocal = registered;
  let coordination: "conjunction" | "disjunction" | undefined;
  for (let i = left.end + 1; i < limit; i++) {
    const guard = firstGuard && guardAt(i);
    if (guard) {
      if (right && right.start !== guard.end) return;
      right = ports[guard.end];
      rightGuard = guard;
      if (!seam) seam = seamEnd = i;
    }
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "connector-sign" || sign.span.end >= limit) continue;
      const marker = sign.synsem.cont.coordinationMarker;
      const links = sign.synsem.cont.instructionRelationMarkers;
      // A sequence can also join two separately timed Actions.
      // Retain the lexical marker and its own scope at the join.
      if ((!marker || marker.implicit) && links?.length === 1 && links[0].kind === AdviceRelation.Then &&
          links[0].sourceRange.start === tokens[i].sourceStart &&
          links[0].sourceRange.end === tokens[sign.span.end - 1].sourceEnd && ports[sign.span.end]) {
        if (right && right.start !== sign.span.end) return;
        // A guard may itself include a delimiter immediately before
        // its Action. It cannot replace the link between the directives.
        if (rightGuard?.end === sign.span.end) continue;
        if (firstGuard || marker || !links[0].implicit) requireLocal = true;
        right = ports[sign.span.end];
        seam = i;
        seamEnd = sign.span.end;
        continue;
      }
      if (!marker || (marker.coordination !== "conjunction" && marker.coordination !== "disjunction") ||
          marker.implicit || !marker.sourceRange) continue;
      const g = guardAt(sign.span.end);
      const p = ports[g?.end ?? sign.span.end];
      if (!p) continue;
      if (marker.coordination === "disjunction" && !g) requireLocal = true;
      if (right && right.start !== p.start) {
        // A further conjunct must bring its own temporal selector. A
        // guard, a change of coordination or a shared Amount keeps the
        // ordinary scope competition.
        if (firstGuard || rightGuard || g || coordination !== "conjunction" ||
            marker.coordination !== coordination || p.quantity || right.quantity) return;
        chain ??= [{ port: left, boundary: 0 }, { port: right, boundary: seam }];
        const last = chain[chain.length - 1];
        if (last.port === p && last.boundary === i) continue;
        if (i <= last.port.end) return;
        chain.push({ port: p, boundary: i });
        continue;
      }
      right = p;
      coordination = marker.coordination;
      rightGuard = g;
      seam = i;
      seamEnd = sign.span.end;
    }
  }
  // Adjacent Actions need no invented marker. The completed Event
  // must end at the next independent head, never inside its argument.
  if (!right) for (let i = left.end; i < limit; i++) {
    if (!temporal[i]) continue;
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "event-complement-phrase" || !ports[sign.span.end] ||
          !sign.synsem.cont.eventSelections?.[0]?.timing) continue;
      if (right && right.start !== sign.span.end) return;
      right = ports[sign.span.end];
      seam = seamEnd = sign.span.end;
      requireLocal = true;
    }
  }
  if (!right || !seam || seam <= left.end) return;
  const successor = right, rightLow = tokens[successor.start].sourceStart;
  const measuredPort = successor.quantity, cadence = schedules[0];
  if (left.quantity || measured.length !== Number(!!measuredPort) || measuredPort && (!firstGuard || !rightGuard) ||
      measuredPort && (schedules.length !== 1 || cadence.start !== successor.end ||
        measured[0].start <= successor.start || measured[0].end !== successor.end ||
        measuredPort.value !== measured[0].value || measuredPort.unit !== measured[0].unit) ||
      !measuredPort && schedules.length) return;
  const leftHigh = tokens[seam].sourceStart;
  const localBoundary = new Uint8Array(limit + 1);
  localBoundary[limit] = 1;
  type Terminal = { cut: number; range: { start: number; end: number }; origin: AdviceFrame };
  let terminal: Terminal | undefined;
  let conflictingTerminal = false;
  // The boundary can license a local directive even without a
  // terminal reading. Retain that distinction and check every origin
  // once per tail start, independently of the number of Then signs.
  type Tail = AdviceFrame | "none" | "local" | "ambiguous";
  const tails: Tail[] = [];
  function terminalAt(start: number): Tail {
    if (tails[start] !== undefined) return tails[start];
    let origin: Tail = "none";
    for (const { sign } of starts[start] ?? []) {
      const directives = sign?.synsem.valence.instructionDirectives;
      if (!sign || !directives?.length) continue;
      if (origin === "none") origin = "local";
      if (sign.span.end !== limit || sign.synsem.head.dose || sign.synsem.head.schedule) continue;
      const frames = sign.synsem.valence.instructionActions;
      if (directives.length !== 1 || frames?.length !== 1 || directives[0].frame !== frames[0] ||
          directives[0].dependent || directives[0].complementRelation ||
          directives[0].head.start !== tokens[start].sourceStart ||
          frames[0].span.end !== tokens[limit - 1].sourceEnd) continue;
      const action = selectedActionOrigin(frames[0]);
      if (origin !== "local" && action !== origin) return tails[start] = "ambiguous";
      origin = action;
    }
    return tails[start] = origin;
  }
  if (!firstGuard) for (let i = successor.end + 1; i < limit; i++) {
    for (const { sign } of starts[i] ?? []) {
      const links = sign?.synsem.cont.instructionRelationMarkers;
      if (sign?.type === "connector-sign" && links?.length === 1 &&
          links[0].kind === AdviceRelation.Then && !links[0].implicit && sign.span.end < limit) {
        const origin = terminalAt(sign.span.end);
        if (origin === "none") continue;
        localBoundary[i] = localBoundary[sign.span.end] = 1;
        const range = links[0].sourceRange;
        if (coordination === "disjunction" || rightGuard || range.start !== tokens[i].sourceStart ||
            range.end !== tokens[sign.span.end - 1].sourceEnd) continue;
        if (origin === "local") continue;
        if (origin === "ambiguous" || terminal && (terminal.cut !== i || terminal.range.end !== range.end ||
            terminal.origin !== origin)) conflictingTerminal = true;
        else terminal = { cut: i, range, origin };
      }
    }
  }
  const closedTerminal = conflictingTerminal ? undefined : terminal;
  const sourceOwners = new WeakMap<AdviceFrame, WeakMap<object, AdviceFrame | 0 | false>>();
  const otherArguments = new WeakMap<AdviceFrame, Map<number, WeakMap<object, 1 | false>>>();
  const sourceFirstEvents = new WeakMap<object, NonNullable<HpsgSynsem["cont"]["eventSelections"]>[number]>();
  function selectedSourceOwner(sign: HpsgSign | NativeUnificationSource, owner: AdviceFrame): AdviceFrame | undefined {
    const meaning = nativeSourceMeaning(sign);
    if (!("producing" in meaning)) {
      const frames = meaning.valence.instructionActions;
      return frames && selectedActionOccurrences(frames).current(owner);
    }
    let rows = sourceOwners.get(owner);
    if (!rows) sourceOwners.set(owner, rows = new WeakMap());
    // Ask the same occurrence question as the concrete reading, without
    // realizing the compact row. Two refinements of one authored head
    // are different occurrences until the original operation selects one.
    const merge = (a: AdviceFrame | 0 | false, b: AdviceFrame | 0 | false): AdviceFrame | 0 | false =>
      a === owner || b === owner ? owner :
        a === false || b === false ? false : !a ? b : !b || a === b ? a : false;
    return foldPhaseRow("procedure" in meaning ? meaning.procedure.actions : meaning.actions, rows,
      (prior, frame) => selectedActionDescendsFrom(frame, owner) ? merge(prior ?? 0, frame) : prior ?? 0,
      merge) || undefined;
  }
  function ownsSelectedEvent(owner: AdviceFrame, event: HpsgEventSelection): boolean {
    const selected = event.owner;
    return !!selected && selectedActionDescendsFrom(owner, selected) && selectedEventBindingClosed(selected, event);
  }
  function matchesSelectedEvent(owner: AdviceFrame, event: HpsgEventSelection,
    extent: { low: number; high: number }): boolean {
    return event.source.start === extent.low && event.source.end === extent.high && ownsSelectedEvent(owner, event);
  }
  function localDaughterClosed(sign: HpsgSign | NativeUnificationSource, port: Port,
    observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    const meaning = nativeSourceMeaning(sign);
    const frames = "valence" in meaning ? meaning.valence.instructionActions : undefined;
    const count = "valence" in meaning ? frames?.length ?? 0 : "procedure" in meaning ? meaning.procedure.actions.length : meaning.actions.length;
    // Procedure Method and duration-Action constructors reject polarity and
    // modality; both retained source publishers also exclude Dose.
    if (count < 2 || "valence" in meaning && meaning.head.dose || frames?.some(f => f.polarity || f.modality)) return true;
    const actual = selectedSourceOwner(sign, port.origin);
    if (!actual || sign.span.end <= port.end || !temporal[port.end]) return true;
    const at = port.end;
    observe?.(() => starts[at], starts, String(at));
    const row = starts[at];
    let headEnd: number | undefined;
    for (const entry of row ?? []) {
      observe?.(() => entry.sign, entry, "sign");
      const syntax = entry.sign?.synsem.cont.eventSyntax;
      if (syntax?.kind === "head" && syntax.heads.length === 1 &&
          (syntax.heads[0].relation === "before" || syntax.heads[0].relation === "after")) {
        headEnd = entry.sign!.span.end;
        break;
      }
    }
    if (headEnd === undefined) {
      if (row) observe?.(() => row.length, row, "length");
      return true;
    }
    const argumentSource = tokens[headEnd]?.sourceStart;
    if (argumentSource === undefined) return true;
    if ("valence" in meaning) return !frames!.some(f => f !== actual && f.span.start === argumentSource);
    let positions = otherArguments.get(actual);
    if (!positions) otherArguments.set(actual, positions = new Map());
    let rows = positions.get(argumentSource);
    if (!rows) positions.set(argumentSource, rows = new WeakMap());
    return foldPhaseRow("procedure" in meaning ? meaning.procedure.actions : meaning.actions, rows, (_row, frame) =>
      frame !== actual && frame.span.start === argumentSource ? false : 1, (left, right) => left === false || right === false ? false : 1) !== false;
  }
  // The Event's Activity may be a lexical nominal or an Action
  // with its own filled complement. Demand each actual source range
  // from its owner before multiplying opposite directive readings.
  const conjuncts = !firstGuard && !rightGuard && coordination === "conjunction" && !measuredPort && !closedTerminal;
  const delimiter = conjuncts && starts[limit - 1]?.some(({ sign }) => sign?.type === "connector-sign" &&
    sign.span.end === limit && sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit);
  function argumentsOf(port: Port, end: number, exact: boolean) {
    if (measuredPort || closedTerminal || !temporal[port.end]) return;
    const events: { start: number; end: number; low: number; high: number; argument?: HpsgSynsem }[] = [];
    for (let i = port.end; i < end;) {
      const head = starts[i]?.find(x => x.sign?.type === "event-head-sign")?.sign;
      if (!head || !temporalSyntax(head)) return;
      let stop = head.span.end;
      while (stop < end && !temporal[stop]) stop++;
      // A complete Action can already own a local temporal qualifier.
      // Keep that dependency together when it is the only lexical extent.
      const selected = starts[head.span.end];
      if (stop < end && !selected?.some(x => x.sign?.span.end === stop) &&
          selected?.some(({ sign }) => sign?.span.end === end && sign.synsem.valence.instructionActions?.some(a =>
            a.args.some(arg => arg.role === AdviceArgumentRole.Activity && arg.span &&
              arg.span.start >= tokens[stop].sourceStart && arg.span.end === tokens[end - 1].sourceEnd)))) stop = end;
      if (stop > end) return;
      let argument: HpsgSynsem | undefined;
      if (exact) {
        // The delimiter belongs to the marked phrase, outside the
        // Activity. Only shorten the extent for a unique lexical owner.
        const extent = stop === limit && delimiter ? limit - 1 : stop;
        for (const { sign } of selected ?? []) {
          if (!sign || sign.span.end !== extent || !sign.synsem.valence.instructionActions?.length) continue;
          const actions = sign.synsem.valence.instructionActions;
          if (argument || actions.length !== 1 || actions[0].polarity || actions[0].modality ||
              !actions[0].args.length || actions[0].span.start !== tokens[head.span.end].sourceStart ||
              actions[0].span.end !== tokens[extent - 1].sourceEnd || sign.synsem.head.dose ||
              sign.synsem.head.schedule || sign.warnings?.length) {
            argument = undefined;
            break;
          }
          argument = sign.synsem;
        }
        if (!argument) {
          if (chain) return;
          exact = false;
        } else if (extent !== stop) end = stop = extent;
      }
      if (!argument && !starts[i]?.some(({ sign }) => sign?.type === "event-complement-phrase" &&
          sign.span.end === stop && sign.synsem.cont.eventSelections?.[0]?.daughters[0]?.nominal.kind === "activity") &&
          !selected?.some(({ sign }) => sign?.span.end === stop &&
            sign.synsem.valence.instructionActions?.some(a => !a.modality && !a.polarity && a.args.length &&
              a.span.start === tokens[head.span.end].sourceStart && a.span.end === tokens[stop - 1].sourceEnd))) return;
      events.push({ start: i, end: stop, low: tokens[i].sourceStart, high: tokens[stop - 1].sourceEnd, argument });
      i = stop;
    }
    if (!events.length) return;
    const ownedSources = new WeakMap<AdviceFrame, WeakMap<object, WeakMap<object, 1 | false>>>();
    return {
      events, exact,
      admits(start: number, end: number) {
        if (start > port.start && start < port.end && end > port.end) return false;
        for (const e of events) if (start > e.start && start < e.end && end > e.end ||
            end > e.start && end < e.end && start < e.start) return false;
        return true;
      },
      owns(sign: HpsgSign | NativeUnificationSource): boolean {
        const owner = selectedSourceOwner(sign, port.origin);
        if (!owner) return false;
        const meaning = nativeSourceMeaning(sign);
        if ("producing" in meaning) {
          const selectedEvents = "procedure" in meaning ? meaning.procedure.events : meaning.events;
          if (!selectedEvents) return false;
          let requirements = ownedSources.get(owner);
          if (!requirements) ownedSources.set(owner, requirements = new WeakMap());
          for (const event of events) {
            let rows = requirements.get(event);
            if (!rows) requirements.set(event, rows = new WeakMap());
            if (foldPhaseRow(selectedEvents, rows, (_row, selected) => matchesSelectedEvent(owner, selected, event)
              ? false : 1, (left, right) => left === false || right === false ? false : 1) !== false)
              return false;
          }
          return true;
        }
        const selected = meaning.cont.eventSelections;
        return events.every(x => selected?.some(e => matchesSelectedEvent(owner, e, x)));
      }
    };
  }
  const first = argumentsOf(left, seam, conjuncts);
  const second = first && argumentsOf(successor, chain?.[2].boundary ?? limit, first.exact);
  if (chain && !second?.exact) return;
  if (first && second?.exact) {
    // Each conjunction marks its following Action. Two open markers
    // cannot combine. A crossing therefore consumes one complete
    // marked member against the closed prefix. Local Site, Activity
    // and Action readings keep their own ordinary chart competition.
    const members = chain ?? [{ port: left, boundary: 0 }, { port: successor, boundary: seam }];
    const at = new Int32Array(limit), locals = [first, second];
    const selection: (typeof locals[number]["events"][number] | undefined)[] = new Array(limit);
    for (let i = 0; i < members.length; i++) {
      const { port, boundary } = members[i], end = members[i + 1]?.boundary ?? limit;
      const local = locals[i] ?? argumentsOf(port, end, true);
      if (!local) return;
      locals[i] = local;
      for (const event of local.events) selection.fill(event, event.start, event.end);
      at.fill(i, boundary, end);
    }
    const admitsGuardedChain = (l: HpsgSign | NativeUnificationSource, r: HpsgSign | NativeUnificationSource): boolean => {
        const left = nativeSourceMeaning(l), right = nativeSourceMeaning(r);
        const index = at[r.span.end - 1];
        if (at[l.span.start] === index) {
          const expected = selection[r.span.start];
          if (expected?.start !== r.span.start || l.span.start !== members[index].boundary) return true;
          const selectedEvents = "producing" in right
            ? "procedure" in right ? right.procedure.events : right.events : right.cont.eventSelections;
          const count = selectedEvents?.length;
          if (count !== 1) return false;
          const event = "producing" in right ? foldPhaseRow(selectedEvents!, sourceFirstEvents, (first, event) => first ?? event, (left, _right) => left) :
            right.cont.eventSelections![0];
          return event!.daughters.length === 1 && event!.daughters[0].nominal.actionSynsem === expected.argument;
        }
        const count = "producing" in right ? "procedure" in right ? right.procedure.actions.length : right.actions.length : right.valence.instructionActions?.length;
        const first = "producing" in right ? "procedure" in right ? right.procedure.firstAction : right.firstAction : right.valence.instructionActions?.[0];
        const events = "producing" in right ? "procedure" in right ? right.procedure.events?.length : right.events.length : right.cont.eventSelections?.length;
        if (r.span.start !== members[index].boundary || count !== 1 ||
            selectedActionOrigin(first!) !== members[index].port.origin ||
            events !== locals[index].events.length) return false;
        const prior = "producing" in left ? undefined : left.valence.instructionActions;
        const priorCount = "producing" in left ? "procedure" in left ? left.procedure.actions.length : left.actions.length : prior?.length;
        const last = "producing" in left ? "procedure" in left ? left.procedure.lastAction : left.lastAction : prior?.[index - 1];
        return priorCount === index && selectedActionOrigin(last!) === members[index - 1].port.origin;

    };
    return {
      admits(start: number, end: number) {
        const index = at[end - 1];
        if (at[start] === index) {
          const { boundary, port } = members[index];
          // Bind the incoming conjunction to the Action before it takes
          // an independent Activity. Keep both local Site projections.
          const a = selection[start], b = selection[end - 1];
          return !(start > boundary && start < port.end && end > port.end) &&
            !(a && start > a.start && end > a.end || b && end < b.end && start < b.start);
        }
        return !start && end === (members[index + 1]?.boundary ?? limit);
      },
      admitsDaughters: Object.assign(admitsGuardedChain, { native: admitsGuardedChain }),
      owns(root: HpsgSign) {
        const { valence, cont } = root.synsem;
        const actions = valence.instructionActions, links = valence.instructionCoordinations, events = cont.eventSelections;
        if (actions?.length !== members.length || links?.length !== members.length - 1 || !events) return false;
        const occurrences = selectedActionOccurrences(actions);
        let position = 0;
        for (let i = 0; i < members.length; i++) {
          const { port, boundary } = members[i];
          const action = actions[i];
          if (occurrences.current(port.origin) !== action) return false;
          for (const range of locals[i].events) {
            const event = events[position++];
            if (!event || event.daughters.length !== 1 || event.daughters[0].nominal.actionSynsem !== range.argument ||
                !matchesSelectedEvent(action, event, range)) return false;
          }
          if (!i) continue;
          const link = links[i - 1];
          if (link.implicit || link.coordination !== "conjunction" ||
              link.sourceRange.start !== tokens[boundary].sourceStart ||
              link.sourceRange.end !== tokens[port.start - 1].sourceEnd ||
              occurrences.current(link.left) !== actions[i - 1] ||
              occurrences.current(link.right) !== action) return false;
        }
        return position === events.length;
      }
    };
  }
  if (requireLocal && !second) return;
  const admitsGuardedDaughters = (l: HpsgSign | NativeUnificationSource, r: HpsgSign | NativeUnificationSource,
    _inventory?: Daughters, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
      const a = nativeSourceMeaning(l), b = nativeSourceMeaning(r);
      const leftSemantic = "producing" in a ? undefined : a;
      const rightSemantic = "producing" in b ? undefined : b;
      const terminal = "producing" in b ? b.terminal : b.cont.instructionRelationMarkers;
      // Independent selected directive domains stay independent until
      // the typed guard/connector join. This filters duplicate outer
      // readings before they form a Cartesian product, not local valence.
      const middle = l.span.end;
      if (second && l.span.start < seam && r.span.end > seamEnd) {
        if (middle === seam || middle === seamEnd) {
          if (!first!.owns(l) || !second.owns(r)) return false;
        } else if (!firstGuard || middle !== left.start || l.span.start !== 0) return false;
      }
      if (closedTerminal && l.span.start < closedTerminal.cut && r.span.end > closedTerminal.cut) {
        // Commit neither operand. Independently finish the earlier local
        // arguments before applying the same selected terminal relation.
        if (l.span.start !== left.start || r.span.end !== limit || middle !== closedTerminal.cut) return false;
      }
      // For two independently owned, closed temporally localized Actions,
      // this selected terminal Then is one relation, not two interpretations
      // depending on which side transports its lexical sign. A right-head
      // observer with outstanding valence keeps the ordinary local order.
      if (!firstGuard && !coordination && middle === seam && seamEnd > seam && l.span.start === left.start &&
          localBoundary[r.span.end] && terminal?.length === 1 &&
          terminal[0].kind === AdviceRelation.Then &&
          terminal[0].implicit &&
          terminal[0].sourceRange.start === tokens[seam].sourceStart &&
          terminal[0].sourceRange.end === tokens[seamEnd - 1].sourceEnd &&
          !!selectedSourceOwner(l, left.origin) &&
          !!selectedSourceOwner(r, successor.origin) &&
          !leftSemantic?.nonlocal?.scopeRequirements?.length && !rightSemantic?.nonlocal?.scopeRequirements?.length)
        return false;
      if (l.span.start < seam && localBoundary[r.span.end] && (middle === seam || middle === seamEnd))
        return localDaughterClosed(l, left, observe) && localDaughterClosed(r, successor, observe);
      if (firstGuard && l.span.start === 0 && middle === left.start && r.span.end === limit &&
          leftSemantic?.valence.instructionCondition?.sourceEnd === firstGuard.high) {
        const count = "valence" in b ? b.valence.instructionActions?.length :
          ("procedure" in b ? b.procedure.actions : b.actions).length;
        return count === undefined || count < 3 || localDaughterClosed(r, left, observe) && localDaughterClosed(r, successor, observe);
      }
      return true;

  };
  const domain = {
    admitsDaughters: Object.assign(admitsGuardedDaughters, { native: admitsGuardedDaughters }),
    admits(start: number, end: number): boolean {
      if (second) {
        if (!first!.admits(start, end) || !second.admits(start, end)) return false;
        // Guard attachment sees the complete argument list. A marked
        // right head can still select its own Site after the connector.
        if (start < left.start && end > left.start && end < seam ||
            start > left.start && start < seam && end > seam ||
            coordination && start < seam && end === seamEnd && seamEnd !== seam) return false;
      }
      if (closedTerminal && start < closedTerminal.cut && end > closedTerminal.cut &&
          (start !== left.start || end !== limit)) return false;
      if (end <= seamEnd || start >= seam) return true;
      return (start === 0 || start === left.start) && !!localBoundary[end];
    },
    owns(root: HpsgSign): boolean {
      const { valence: v, cont: c } = root.synsem;
      if (second && (!first!.owns(root) || !second.owns(root))) return false;
      const members = v.instructionActions, guards = v.instructionConditionAntecedents;
      if (!members || members.length < 2 || firstGuard &&
          !guards?.some(g => matchesGuardExtent(g, firstGuard))) return false;
      const occurrences = selectedActionOccurrences(members);
      const a = occurrences.current(left.origin), b = occurrences.current(successor.origin);
      if (!a || !b || a.span.end > leftHigh || b.span.start < rightLow ||
          !c.eventSelections?.some(e => e.source.end <= leftHigh && ownsSelectedEvent(a, e)) ||
          !measuredPort && !c.eventSelections.some(e => e.source.start >= rightLow && ownsSelectedEvent(b, e)))
        return false;
      if (closedTerminal && !c.instructionRelations?.some(edge => !edge.implicit && edge.kind === AdviceRelation.Then &&
          edge.sourceRange.start === closedTerminal.range.start && edge.sourceRange.end === closedTerminal.range.end &&
          edge.from.action === b && edge.to.action && selectedActionOrigin(edge.to.action) === closedTerminal.origin))
        return false;
      if (measuredPort) {
        const { dose, schedule } = root.synsem.head, guard = rightGuard!, prn = v.prn;
        const source = prn?.lookupRequest?.range ?? prn?.sourceRange;
        if (dose?.value !== measuredPort.value || dose.unit !== measuredPort.unit ||
            schedule?.period !== cadence.period || schedule.periodUnit !== cadence.unit ||
            !source || guard.low > source.start || source.end > (guard.delimiterEnd ?? guard.high) ||
            c.scopedAdministrations?.some(scope => scope.head.dose && scope.condition.frames.some(f =>
              selectedActionOrigin(f) === left.origin))) return false;
      }
      if (firstGuard && rightGuard && (!guards?.some(g => matchesGuardExtent(g, firstGuard) &&
          g.frames.some(f => occurrences.current(f) === a) &&
          !g.frames.some(f => occurrences.current(f) === b)) ||
          !measuredPort && !guards?.some(g => matchesGuardExtent(g, rightGuard!) &&
          g.frames.some(f => occurrences.current(f) === b) &&
          !g.frames.some(f => occurrences.current(f) === a)))) return false;
      if (!firstGuard && seam !== seamEnd && !coordination && !c.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
          edge.from.action && edge.to.action && occurrences.current(edge.from.action) === a &&
          occurrences.current(edge.to.action) === b)) return false;
      if (coordination && !v.instructionCoordinations?.some(edge => !edge.implicit &&
          edge.coordination === coordination && edge.sourceRange.start === tokens[seam].sourceStart &&
          occurrences.current(edge.left) === a && occurrences.current(edge.right) === b)) return false;
      return true;
    },
    compareRoots(candidate: HpsgSign, incumbent: HpsgSign): number {
      // Two complete roots with identical selected Action and guard
      // owners can differ in whether the local Event relation is typed,
      // or held inside an opaque Activity span. Compare the existing
      // same-owner grammar witnesses during the normal semantic fold.
      if (!firstGuard || candidate.synsem.head.dose || incumbent.synsem.head.dose) return 0;
      const candidateOwns = domain.owns(candidate), incumbentOwns = domain.owns(incumbent);
      if (candidateOwns !== incumbentOwns) return Number(candidateOwns) - Number(incumbentOwns);
      if (!candidateOwns) return 0;
      const a = candidate.synsem.valence, b = incumbent.synsem.valence;
      const actions = a.instructionActions, prior = b.instructionActions;
      const guards = a.instructionConditionAntecedents, old = b.instructionConditionAntecedents;
      if (actions?.length !== 2 || prior?.length !== 2 || !guards || guards.length !== old?.length) return 0;
      for (let i = 0; i < actions.length; i++) if (actions[i].span.start !== prior[i].span.start ||
          actions[i].span.end !== prior[i].span.end ||
          selectedActionOrigin(actions[i]) !== selectedActionOrigin(prior[i])) return 0;
      for (let i = 0; i < guards.length; i++) {
        const u = guards[i], v = old[i];
        if (u.sourceStart !== v.sourceStart || u.sourceEnd !== v.sourceEnd || u.frames.length !== v.frames.length)
          return 0;
        for (let j = 0; j < u.frames.length; j++)
          if (selectedActionOrigin(u.frames[j]) !== selectedActionOrigin(v.frames[j])) return 0;
      }
      const structured = (sign: HpsgSign, frames: readonly AdviceFrame[]) => {
        let n = 0;
        const events = sign.synsem.cont.eventSelections!;
        for (const frame of frames) {
          const origin = selectedActionOrigin(frame);
          let before = false, after = false;
          for (const arg of frame.args) {
            if (!arg.span || arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After) continue;
            for (const event of events) if (event.owner && selectedActionOrigin(event.owner) === origin &&
                event.source.start <= arg.span.start && arg.span.end <= event.source.end) {
              if (arg.relation === AdviceRelation.Before) before = true;
              else after = true;
              break;
            }
          }
          n += Number(before) + Number(after);
        }
        return n;
      };
      return structured(candidate, actions) - structured(incumbent, prior);
    }
  };
  return domain;
}

/** An explicit consequent binds the fronted predicate to its own
 * measured head. An independent sentence link can transport the
 * completed condition, but an interior Time cannot select a head on
 * its other side. Both attachments of the consequent marker stay live. */
function independentCondition(context: HpsgClauseContext, starts: Daughters,
  measured: (starts: Daughters, marker: HpsgSign) => AdviceFrame | undefined, head: number,
  independent: (at: number) => boolean | undefined) {
  const { limit, tokens } = context;
  let marker: HpsgSign | undefined, predicate = 0, cut = 0;
  for (let i = head - 1; i > 0; i--) {
    if (!independent(i)) continue;
    const row = starts[i + 1];
    if (!row?.length) return;
    for (const { sign } of row) {
      const guard = sign?.synsem.valence.instructionCondition;
      if (!sign || !guard?.predicate || guard.alternative || guard.restrictive || guard.antecedent ||
          guard.sourceStart !== tokens[i + 1].sourceStart ||
          guard.sourceEnd !== tokens[sign.span.end - 1].sourceEnd) return;
      const link = starts[sign.span.end]?.find(d => d.sign?.type === "connector-sign" && d.sign.span.end === head)?.sign;
      const relation = link?.synsem.cont.instructionRelationMarkers;
      if (!link || marker && marker !== link || link.synsem.cont.coordinationMarker ||
          relation?.length !== 1 || relation[0].kind !== AdviceRelation.Then || relation[0].implicit) return;
      marker = link;
    }
    cut = i;
    predicate = i + 1;
    break;
  }
  if (!marker) return;
  const consequent = marker.span.start;
  const owner = measured(starts, marker);
  if (!owner || owner.span.end !== tokens[limit - 1].sourceEnd) return;
  const method = starts[head]?.[0].sign, amount = method && starts[method.span.end]?.[0].sign;
  const argument = amount?.synsem.head.dose?.actionBinding?.argument;
  if (!argument) return;
  let priorAmount = false;
  for (let i = 0; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { valence, cont, nonlocal } = sign.synsem;
    if (sign.warnings?.length || nonlocal?.scopeRequirements?.length || valence.instructionReferences ||
        cont.coordinationMarker?.coordination === "disjunction" || cont.guard || cont.condition ||
        valence.instructionCondition && i !== predicate) return;
    if (i < cut && sign.span.end > cut || i < head && sign.span.end > head) return;
    if (i < cut && sign.synsem.head.dose?.unit) priorAmount = true;
    if (i > head && (sign.synsem.head.method || sign.synsem.head.dose && sign !== amount)) return;
    for (const frame of valence.instructionActions ?? [])
      if (i < cut ? frame.span.end > tokens[cut - 1].sourceEnd : selectedActionOrigin(frame) !== owner) return;
  }
  // An elided object without an earlier measure can still depend
  // on a dose outside its clause. It cannot close this boundary.
  if (!priorAmount) return;
  function admits(start: number, end: number) {
    if (end <= cut || start >= head) return true;
    if (start === 0) return end === predicate || end === limit;
    if (start === cut) return end === limit;
    return start >= predicate && (end <= head || end === limit && (start === predicate || start === consequent));
  }
  return {
    admits, admitsStaged: admits,
    unrestricted: (start: number, end: number) => end <= cut || start >= head,
    owns(root: HpsgSign) {
      const course = root.synsem.cont.utterance;
      if (!course || course.pending) return false;
      const last = course.members.length - 1, target = course.members[last];
      const binding = target?.synsem.head.dose?.actionBinding;
      return !!binding && binding.argument === argument && selectedActionOrigin(binding.frame) === owner &&
        target.sourceRange.start === tokens[predicate].sourceStart && target.sourceRange.end === owner.span.end &&
        course.links.some(link => link.kind === "independent" && link.to === last &&
          link.sourceRange.start === tokens[cut].sourceStart && link.sourceRange.end === tokens[predicate - 1].sourceEnd) &&
        !!target.synsem.valence.instructionConditionAntecedents?.some(g =>
          g.sourceStart === target.sourceRange.start && g.targetStart <= owner.span.start && g.targetEnd === owner.span.end);
    }
  };
}

/** A separate conditional action takes its own selector and guard.
 * Keep all readings on either side of the delimiter. Only the
 * complete governed action can attach across the delimiter, and
 * the final chart has to prove the selected predicate and owner. */
export function postposedConditionDomains(context: HpsgClauseContext, starts: Daughters,
  measured: (starts: Daughters, marker: HpsgSign) => AdviceFrame | undefined, preparedOnly = false) {
  const { limit, tokens } = context;
  const marker = (i: number) => {
    const cell = starts[i], sign = cell?.[0]?.sign;
    const links = sign?.synsem.cont.instructionRelationMarkers;
    return cell?.length === 1 && sign?.type === "connector-sign" && sign.span.end === i + 1 &&
      !sign.synsem.cont.coordinationMarker && links?.length === 1 && links[0].kind === AdviceRelation.Then &&
      links[0].implicit;
  };
  const boundary = (index: number) => starts[index]?.find(({ sign }) =>
    sign?.type === "connector-sign" && sign.span.end === index + 1 &&
    sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
    sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
    sign.synsem.cont.instructionRelationMarkers[0].implicit &&
    (!sign.synsem.cont.coordinationMarker ||
      sign.synsem.cont.coordinationMarker.coordination === "conjunction" && sign.synsem.cont.coordinationMarker.implicit)
  )?.sign;
  let end = marker(limit - 1) ? limit - 1 : limit;
  let successor: AdviceFrame | undefined;
  let condition: HpsgSign | undefined, action: AdviceFrame | undefined, pivot = -1, actionStart = -1;
  let delimited = false;
  const guards = new Set<NonNullable<HpsgSynsem["valence"]["instructionCondition"]>>();
  let position: HpsgInstructionWithholdingDaughter["target"] | undefined;
  for (let i = end - 1; i > 0; i--) {
    const entries = starts[i];
    if (!entries) continue;
    for (const { sign } of entries) {
      if (!sign) continue;
      const guard = sign.synsem.valence.instructionCondition;
      if (guard) {
        if (condition && condition.span.start !== i || sign.type !== "medication-guard-phrase" ||
            !guard.clinicalCondition || !guard.predicate || guard.alternative || guard.restrictive ||
            sign.span.end !== end || guard.sourceStart !== tokens[i].sourceStart ||
            guard.sourceEnd !== tokens[end - 1].sourceEnd) return;
        // A finding can also license a PRN. Retain both lexical
        // readings until the selected predicate proves its own scope.
        guards.add(guard);
        condition ??= sign;
      }
      if (!sign.synsem.valence.instructionActions?.length) continue;
      // A following Action with its own measured argument cannot
      // donate the Time of the preceding Hold. Keep its full agenda.
      if (!condition && !successor && sign.synsem.head.method) {
        if (preparedOnly) return;
        const link = boundary(i - 1);
        if (!link) return end === limit ?
          independentCondition(context, starts, measured, i, marker) : undefined;
        if (!(successor = measured(starts, link))) return;
        end = i - 1;
        i--;
        break;
      }
      const selected = sign.synsem.valence.instructionWithholding;
      if (!condition || selected?.length !== 1 || selected[0].requiresNegation ||
          selected[0].adviceOnly || selected[0].calendarAdviceOnly) return;
      const frame = selected[0].frame;
      if (frame.span.start !== tokens[i].sourceStart || frame.span.end !== tokens[condition.span.start - 1].sourceEnd ||
          action && selectedActionOrigin(action) !== selectedActionOrigin(frame)) return;
      action = frame;
      if (selected[0].target.timeOfDay?.length || selected[0].target.when?.length)
        position = selected[0].target;
    }
    if (action) {
      if (i < 2) return;
      actionStart = i;
      delimited = !!marker(i - 1);
      pivot = boundary(i - 1) ? i - 1 : i;
      break;
    }
  }
  if (!action || !condition || pivot < 1) return;
  const owner = selectedActionOrigin(action), guard = condition.synsem.valence.instructionCondition!;
  if (preparedOnly) {
    if (successor || position || !delimited || action.args.length || action.predicate.semanticClass !== "withhold-administration" ||
        action.modality || action.polarity || guard.prnReading || starts.some(row =>
          row?.some(({ sign }) => !sign || sign.warnings?.length || sign.synsem.cont.coordinationMarker))) return;
    const prefix = selectedDirectiveDomains(context, starts, pivot, "guarded-preparation");
    const preparation = prefix?.guardedPreparation;
    if (!prefix || !preparation) return;
    const receiver = prefix.final.origin, predicate = condition.span.start;
    return {
      heldDose: { selected: preparation.selected, delimiter: starts[pivot]![0].sign!,
        closing: end < limit ? starts[end]![0].sign : undefined,
        actionStart, predicate, guards, owner },
      // The guarded product supplies complete readings only. Partial
      // witnesses do not license a cut in ordinary chart competition.
      admits: (start: number, through: number) => through > pivot || prefix.admits(start, through),
      owns(root: HpsgSign) {
        const members = root.synsem.cont.utterance?.members;
        if (members && (members.length !== 1 || members[0].choice || members[0].allowance)) return false;
        const s = members?.[0]?.synsem ?? root.synsem, binding = s.head.dose?.actionBinding;
        const scopes = s.cont.scopedAdministrations, adj = s.cont.clinicalAdjunct;
        if (!s.cont.scopeClosed || !binding?.preparation || !binding.administration ||
            selectedActionOrigin(binding.frame) !== preparation.origin || selectedActionOrigin(binding.administration) !== receiver ||
            !s.valence.site?.actionOwner || selectedActionOrigin(s.valence.site.actionOwner) !== receiver ||
            !adj?.condition || adj.conditionTarget || adj.unresolved || scopes?.length !== 1) return false;
        const scope = scopes[0].condition, bound = scope.boundWithholdingActions;
        return scope.targetStart === owner.span.start && scope.targetEnd === owner.span.end &&
          !!scope.predicateDaughter && guards.has(scope.predicateDaughter) && bound?.length === 1 &&
          selectedActionOrigin(bound[0]) === owner && (s.valence.instructionActions?.indexOf(bound[0]) ?? -1) >= 0 &&
          prefix.owns(root, undefined, undefined, bound[0]);
      }
    };
  }
  // Prove the link with both the argument's source and the selected
  // weekday. A target absent from the regimen cannot discharge it.
  const time = action.args[action.args.length - 1], range = time?.span;
  if (time?.role !== AdviceArgumentRole.Time || !range) return;
  if (position) {
    const first = action.args[0];
    if (action.args.length !== 2 || first.role !== AdviceArgumentRole.Object &&
        !(first.role === AdviceArgumentRole.Time && first.span && first.span.end <= range.start &&
          position.timeOfDay?.length === 1 && first.normalized === position.timeOfDay[0]) ||
        position.dose || position.site || position.members || position.quantifier || position.hasUnconsumedSource) return;
  } else if (successor || action.args.length !== 1 || guards.size !== 1 || !guard.clinicalGuard) return;
  let point: HpsgSign | undefined;
  for (let i = actionStart + 1; i < condition.span.start; ++i) {
    if (tokens[i].sourceStart !== range.start) continue;
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "schedule-sign" || tokens[sign.span.end - 1].sourceEnd !== range.end ||
          sign.synsem.head.schedule?.dayOfWeek?.length !== 1 || sign.synsem.valence.temporal?.constraints?.length !== 1) continue;
      if (point) return;
      point = sign;
    }
  }
  if (!point) return;
  const day = point.synsem.head.schedule!.dayOfWeek![0];
  let support = false, choice = false;
  for (let i = 0; i < pivot; ++i) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    if (sign.span.end > pivot || sign.synsem.valence.instructionCondition ||
        sign.synsem.valence.instructionWithholding?.some(h => !position || !h.requiresNegation) || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    if (sign.synsem.cont.coordinationMarker?.coordination === "disjunction") choice = true;
    const days = sign.synsem.head.schedule?.dayOfWeek;
    if (days?.length === 1 && days[0] === day) support = true;
  }
  // A calendar can satisfy the weekday complement before a following
  // condition has taken scope. Prove its own valence independently,
  // then check the actual bound action in the final constituents.
  const calendar = selectedDirectiveDomains(context, starts, pivot, false, true);
  // A calendar can contain several independently timed projections.
  // Only its first head discharges the selected preparation and Site.
  const transfer = !position && preparedRecipientDomains(context, starts, pivot);
  const prepared = transfer && (calendar ? calendar.final.end === transfer.end &&
    calendar.final.origin === transfer.consumer && calendar.prior?.origin === transfer.preparer :
    transfer.end === pivot && transfer.consumer.span.end === tokens[pivot - 1].sourceEnd) ? transfer : undefined;
  // A measured recipient with an explicit calendar keeps an unmatched
  // weekday as an unresolved argument of its own signed restriction.
  if (!calendar && (choice || !prepared && !delimited && !position || !support && !prepared?.shared)) return;
  const predicateStart = condition.span.start;
  function within(start: number, through: number) {
    if (calendar && !calendar.admits(start, through)) return false;
    if (!prepared) return true;
    if (through <= prepared.end) return prepared.admits(start, through);
    return !start || start >= prepared.end;
  }
  function admits(start: number, through: number) {
    if (successor && through > end) return start >= end || !start;
    if (through <= pivot) return within(start, through);
    if (prepared && start >= pivot) {
      // The delimiter selects the whole conditional directive. Its
      // predicate already spans the complete lexical guard.
      if (start === pivot && pivot < actionStart) return through === end;
      if (through > predicateStart) return start === actionStart && through === end;
    }
    return start >= pivot || start === 0 && through >= end;
  }
  function owns(s: HpsgSynsem): boolean {
    const clinical = s.cont.clinicalAdjunct, target = clinical?.conditionTarget;
    if (!s.cont.scopeClosed || !s.head.dose || !clinical || clinical.unresolved || !calendar && prepared && !prepared.owns(s)) return false;
    if (position) {
      const schedule = s.head.schedule;
      if (!support || (schedule?.dayOfWeek?.indexOf(day) ?? -1) < 0 || !target?.condition ||
          target.excludedWeekdays?.length !== 1 || target.excludedWeekdays[0] !== day ||
          target.sourceActionRanges?.length !== 1 || target.sourceActionRanges[0].start !== owner.span.start ||
          target.sourceActionRanges[0].end !== owner.span.end) return false;
      const clocks = position.timeOfDay?.length;
      const selected: readonly string[] | undefined = clocks ? target.timeOfDay : target.when;
      const times = clocks ? schedule?.timeOfDay : schedule?.when;
      if (times?.length !== 1 || (selected?.indexOf(times[0]) ?? -1) < 0) return false;
    } else if (support) {
      if (!clinical.condition || target) return false;
    } else {
      // The selected day has no recipient. The complete restriction
      // must survive with exactly its own unallocated calendar selector.
      if (clinical.condition || !target?.condition || !target.allocationUnresolved || target.hasUnconsumedSource ||
          target.sourceActionRanges?.length !== 1 || target.sourceActionRanges[0].start !== owner.span.start ||
          target.sourceActionRanges[0].end !== owner.span.end ||
          target.excludedWeekdays?.length !== 1 || target.excludedWeekdays[0] !== day) return false;
    }
    const scopes = s.cont.scopedAdministrations;
    if (scopes?.length !== 1) return false;
    const scope = scopes[0].condition, bound = scope.boundWithholdingActions;
    const days = s.head.schedule?.dayOfWeek;
    return (!!position || days?.length === 1 && (days[0] === day) === support) &&
      scope.targetStart === owner.span.start && scope.targetEnd === owner.span.end &&
      !!scope.predicateDaughter && guards.has(scope.predicateDaughter) && bound?.length === 1 &&
      selectedActionOrigin(bound[0]) === owner && (s.valence.instructionActions?.indexOf(bound[0]) ?? -1) >= 0;
  }
  return {
    admits,
    admitsStaged: admits,
    admitsDaughters: prepared ? prepared.admitsDaughters : undefined,
    unrestricted: (start: number, through: number) =>
      !prepared && (start >= pivot || through <= pivot && (!calendar || calendar.unrestricted(start, through))),
    owns(root: HpsgSign) {
      const members = root.synsem.cont.utterance?.members;
      if (!members) return !successor && !calendar && owns(root.synsem);
      if (successor) {
        const head = members[members.length - 1].synsem;
        const binding = head.head.dose?.actionBinding;
        if (!binding || selectedActionOrigin(binding.frame) !== successor ||
            !head.valence.instructionActions?.some(a => selectedActionOrigin(a) === successor) ||
            head.cont.scopedAdministrations?.length) return false;
      }
      if (prepared && (!members.length || !prepared.owns(members[0].synsem))) return false;
      const member = members.find(m => owns(m.synsem));
      return !!member && (!calendar || calendar.owns(root, undefined, undefined,
        member.synsem.cont.scopedAdministrations![0].condition.boundWithholdingActions![0]));
    }
  };
}


/** The ordinary coordinate-actions operation reads these open facts. The
 * complete Action/Event/Site values, token annotations and every actual
 * proof stay on the existing correlated forest leaves and edges. */
/** The measured Amount has one selected preparation owner. A lexical
 * consuming Method contributes its own owner; this operation does not append
 * independent command prefixes or close the Method's remaining arguments. */
export interface PreparedTransferConstraint extends HpsgActiveConstraint {
  readonly kind: "prepared-transfer";
  readonly stage: "preparation" | "recipient" | "marked" | "administration";
  readonly type: HpsgSign["type"];
  readonly members: number;
  readonly features: number;
  readonly owned: number;
  readonly sourceWidth: number;
  readonly traits: number;
  readonly route: boolean;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly pendingStart?: number;
  readonly pendingEnd?: number;
  readonly continuable: boolean;
}

export interface PreparedConjunctionConstraint extends HpsgActiveConstraint {
  readonly kind: "conjunction-marker";
  readonly type: "connector-sign";
  readonly members: 0;
  readonly features: 0;
  readonly owned: number;
  readonly sourceWidth: number;
}

function preparedTransferState(stage: PreparedTransferConstraint["stage"], type: HpsgSign["type"],
  members: number, features: number, owned: number, traits: number, route: boolean,
  clause: HpsgSynsem["cont"]["clauseKind"], continuable: boolean, sourceWidth: number,
  pendingStart?: number, pendingEnd?: number): PreparedTransferConstraint {
  const key = ["prepared-transfer", stage, type, members, features, owned, traits, Number(route),
    clause, Number(continuable), sourceWidth, pendingStart, pendingEnd].join("|");
  return { kind: "prepared-transfer", stage, type, members, features, owned, traits, route, clause,
    continuable, sourceWidth, pendingStart, pendingEnd, key, countFreeKey: key };
}

export function preparedConjunctionConstraint(sign: HpsgSign): PreparedConjunctionConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, marker = cont.coordinationMarker;
  if (sign.type !== "connector-sign" || !marker?.sourceRange || marker.implicit ||
      marker.coordination !== "conjunction" || !onlyProcedureFields(head, []) ||
      !onlyProcedureFields(valence, []) || !onlyProcedureFields(cont, ["coordinationMarker"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  let owned = 0;
  for (const token of sign.tokens) owned += token.sourceEnd - token.sourceStart;
  const sourceWidth = sign.tokens.length;
  const key = "conjunction-marker|" + owned + "|" + sourceWidth;
  return { kind: "conjunction-marker", type: "connector-sign", members: 0, features: 0,
    owned, sourceWidth, key, countFreeKey: key };
}

export function preparedTransferConstraint(sign: HpsgSign): PreparedTransferConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const action = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  // One lexical head is the arity of this operation, not a limit on the
  // instruction graph. Independent command sequences have their own source.
  if (!action || valence.instructionActions!.length !== 1 || !directive ||
      valence.instructionDirectives!.length !== 1 || directive.frame !== action ||
      !onlyProcedureFields(directive, ["frame", "head"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) ||
      sign.selectedScheduleDaughters?.length || sign.choiceClockStops?.length ||
      sign.ownedScheduleDaughterStart !== undefined || sign.prohibitedAlternative ||
      sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.consumedTokenIndices.length !== sign.tokens.length) return;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.span.start + i) return;
  let stage: "preparation" | "recipient";
  const binding = head.dose?.actionBinding;
  if (binding?.preparation && !binding.administration &&
      selectedActionOrigin(binding.frame) === selectedActionOrigin(action) &&
      !head.method && onlyProcedureFields(head, ["dose"]) &&
      onlyProcedureFields(valence, ["instructionActions", "instructionAmounts", "instructionDirectives"])) {
    stage = "preparation";
    const amount = valence.instructionAmounts;
    if (amount?.length !== 1 || amount[0].dose.actionBinding?.argument !== binding.argument) return;
  } else if (sign.type === "method-sign" && head.method?.sourceRange && !head.dose &&
      onlyProcedureFields(head, ["method", "route"]) &&
      onlyProcedureFields(valence, ["instructionActions", "instructionDirectives", "instructionWithholding"]) &&
      action.span.start <= head.method.sourceRange.start && head.method.sourceRange.end <= action.span.end) {
    const pending = valence.instructionWithholding;
    if (pending && !dormantMethodWithholding(pending, action)) return;
    stage = "recipient";
  } else return;
  let owned = 0;
  for (const token of sign.tokens) owned += token.sourceEnd - token.sourceStart;
  const features = 1 + Number(!!head.dose) + Number(!!head.method) + Number(!!head.route) + Number(!!cont.clauseKind);
  const first = sign.tokens[0], last = sign.tokens[sign.tokens.length - 1];
  const pendingStart = action.span.start < first.sourceStart ? action.span.start : undefined;
  const pendingEnd = action.span.end > last.sourceEnd ? action.span.end : undefined;
  // The preparation is a closed selected Amount owner. The recipient may still
  // own later Site/Time material; those real extents remain in the common I.
  const continuable = action.force === AdviceForce.Sequence && !action.polarity && !action.modality &&
    (stage === "preparation"
      ? pendingStart === undefined && pendingEnd === undefined &&
        selectedActionOrigin(action).args.indexOf(binding!.argument) >= 0
      : head.method!.headClass === "administration" && selectedActionOwnsMethod(action, head.method!));
  return preparedTransferState(stage, sign.type, 1, features, owned, signTraits(sign), !!head.route,
    cont.clauseKind, continuable, sign.tokens.length, pendingStart, pendingEnd);
}

/** Source/feature totals are conservative ranking bounds. The native source
 * retains the actual scalar features and clinical ownership for exact rank. */
export function composePreparedTransferConstraint(left: PreparedTransferConstraint,
  right: PreparedTransferConstraint | PreparedConjunctionConstraint):
  PreparedTransferConstraint | undefined {
  const a = left;
  if (a.stage === "preparation" && right.kind === "conjunction-marker") {
    const b = right;
    return preparedTransferState("marked", "head-marker-phrase", a.members, a.features, a.owned + b.owned,
      a.traits | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["marked-action"], a.route, a.clause,
      a.continuable, a.sourceWidth + b.sourceWidth, a.pendingStart, a.pendingEnd);
  }
  if (a.stage !== "marked" || right.kind !== "prepared-transfer") return;
  const b = right;
  if (b.stage !== "recipient") return;
  const traits = (a.traits | b.traits) & ~(SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["marked-action"]);
  return preparedTransferState("administration", "coordination-phrase",
    a.members + b.members, a.features + b.features, a.owned + b.owned, traits, a.route || b.route,
    b.clause ?? a.clause, a.continuable && b.continuable, a.sourceWidth + b.sourceWidth, b.pendingStart, b.pendingEnd);
}

/** An unguarded scalar family retains its original construction roles and
 * the real owner arity: no Action, one administration, or the selected
 * preparation/recipient pair. Outstanding recipient extents remain in I;
 * completed Action history and values stay in the original native source. */
type DirectiveScope = "target" | "fronted" | "postposed";

interface BoundedEventMeasure {
  readonly kind: "demand" | "supply";
  readonly start: number;
  readonly end: number;
  readonly value: number;
  readonly unit: string;
  readonly compoundEventEnd?: number;
  readonly openCompoundRecipient?: true;
  readonly activityDisplacement?: true;
}
function withBoundedEventMeasure(value: ScalarUnificationConstraint, measure: BoundedEventMeasure): ScalarUnificationConstraint {
  const key = value.key + "|bounded-event:" +
    [measure.kind, measure.start, measure.end, measure.value, measure.unit].join(":") +
    (measure.compoundEventEnd === undefined ? "" : ":" + measure.compoundEventEnd + (measure.openCompoundRecipient ? "+" : "")) +
    (measure.activityDisplacement ? ":activity" : "");
  return { ...value, boundedEventMeasure: measure, key, countFreeKey: key };
}

/** A native authored Event can discharge an adjacent Method's two
 * open daughters: the original measure and the directional nominal.
 * No part of this receipt supplies an exact time or selects another owner. */
function compoundEventDemand(context: HpsgClauseContext, boundary: number,
  action: AdviceFrame, availableEnd: number): BoundedEventMeasure | undefined {
  const source = context.tokens[boundary];
  if (!source) return;
  let time: AdviceFrame["args"][number] | undefined, duration: AdviceFrame["args"][number] | undefined;
  let course: TextRange | undefined;
  for (const argument of action.args) {
    const span = argument.span;
    if (!span || span.end <= availableEnd) continue;
    if (argument.role === AdviceArgumentRole.Duration && !course &&
        argument.relation === AdviceRelation.For && span.end === action.span.end) {
      const start = exactSourceTokenIndex(context.tokens, "starts", span.start);
      const temporal = start >= boundary
        ? durationNominalAt(context.tokens, start, context.limit)?.synsem.valence.temporal?.durations : undefined;
      if (temporal?.length === 1 && temporal[0].kind === "duration" && temporal[0].relation === AdviceRelation.For &&
          temporal[0].sourceRange.start === span.start && temporal[0].sourceRange.end === span.end) {
        course = span;
        continue;
      }
    }
    if (argument.role === AdviceArgumentRole.Duration && !duration) duration = argument;
    else if ((argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Activity) && !time)
      time = argument;
    else return;
  }
  const timeRange = time?.span, durationRange = duration?.span;
  const measureStart = durationRange?.start ?? source.sourceStart;
  let measureToken = boundary;
  if (measureStart !== source.sourceStart) {
    measureToken = exactSourceTokenIndex(context.tokens, "starts", measureStart);
    if (measureToken < boundary || measureToken >= context.limit) return;
  }
  const measure = eventOffsetQuantityAt(context, measureToken);
  if (!measure || measure.minutes !== undefined && time?.role !== AdviceArgumentRole.Activity) return;
  const measureEnd = context.tokens[measure.next - 1].sourceEnd;
  if (durationRange && durationRange.end !== measureEnd) return;
  const quantity = duration?.quantity;
  if (quantity && (quantity.unit !== measure.unit || (quantity.range?.low ?? quantity.value) !== measure.value)) return;
  const leading = measureToken === boundary;
  const governor = context.tokens[leading ? measure.next : boundary];
  const nominal = context.tokens[(leading ? measure.next : boundary) + 1];
  if (!nominal || !governor) return;
  const registered = normalizeTokenLower(governor);
  const relation = mealRelationFromToken(registered);
  if (!time || !timeRange) {
    if (course) return;
    // The original Action may only attest the adjacent measure. An
    // actual native Event can extend it, never an independently typed
    // Course or another Action. The exact measure identity stays fixed.
    if (leading && durationRange?.start === source.sourceStart && measureEnd <= action.span.end &&
        (relation || EVENT_OFFSET_UNRESOLVED_CONNECTORS.has(registered)))
      return { kind: "demand", start: source.sourceStart, end: measureEnd, value: measure.value,
        unit: measure.unit, compoundEventEnd: action.span.end,
        openCompoundRecipient: measureEnd === action.span.end ? true : undefined };
    return;
  }
  const eventEnd = leading ? timeRange.end : measureEnd;
  // The later Course stays on the same Action but is not an Event
  // daughter. Its own registered qualifier must still close the Action.
  if (eventEnd !== action.span.end) {
    const boundary = exactSourceTokenIndex(context.tokens, "ends", eventEnd);
    if (!course || boundary < 0 || context.tokens[boundary + 1]?.sourceStart !== course.start) return;
  }
  const timeEnd = leading ? eventEnd : context.tokens[measureToken - 1]?.sourceEnd;
  if (!relation || timeRange.start !== nominal.sourceStart || timeRange.end !== timeEnd ||
      time.relation !== relation) return;
  return { kind: "demand", start: source.sourceStart, end: measureEnd, value: measure.value,
    unit: measure.unit, compoundEventEnd: eventEnd,
    activityDisplacement: measure.minutes !== undefined ? true : undefined };
}

interface LocalArgumentPort {
  /** The measured Method selects this Site before its following Manner. */
  readonly afterSite?: TextRange;
  readonly afterProduct?: { readonly range: TextRange; readonly concept: string };
  readonly governedObject?: TextRange;
  readonly followingProductActivity?: { readonly end: number; readonly identity: string };
  readonly activity?: AdviceArgument;
  readonly mode: "required" | "available" | "operand" | "attached";
  readonly role: AdviceArgumentRole;
  readonly owner: TextRange;
  readonly argument: TextRange;
}

// Index a frame's declared argument frontier once; wider alternatives
// read the same original argument without walking a growing source prefix.
const localArgumentPorts = new WeakMap<AdviceFrame, ReadonlyMap<number, AdviceFrame["args"][number] | false>>();
function localDeclaredArgumentAt(owner: AdviceFrame, start: number): AdviceFrame["args"][number] | false | undefined {
  let index = localArgumentPorts.get(owner);
  if (!index) {
    const entries = new Map<number, AdviceFrame["args"][number] | false>();
    for (const argument of owner.args) {
      const span = argument.span;
      if ((argument.role === AdviceArgumentRole.Manner || isSelectedProductPurpose(argument)) && span && span.end <= owner.span.end)
        entries.set(span.start, entries.has(span.start) ? false : argument);
    }
    index = entries;
    localArgumentPorts.set(owner, index);
  }
  return index.get(start);
}

function withLocalUnresolvedPoint(source: ScalarUnificationConstraint,
  role: NonNullable<ScalarUnificationConstraint["localUnresolvedPoint"]>["role"], range: TextRange): ScalarUnificationConstraint {
  const suffix = "|unresolved-local-point:" + role + ":" + range.start + ":" + range.end;
  return { ...source, key: source.key + suffix, countFreeKey: source.countFreeKey + suffix,
    localUnresolvedPoint: { role, source: range } };
}

function withLocalArgumentPort(source: ScalarUnificationConstraint, port: LocalArgumentPort): ScalarUnificationConstraint {
  const key = source.key + "|local-argument:" + port.mode + ":" + port.role + ":" +
    port.owner.start + ":" + port.owner.end + ":" + port.argument.start + ":" + port.argument.end +
    (port.afterSite ? ":site:" + port.afterSite.start + ":" + port.afterSite.end : "") +
    (port.afterProduct ? ":product:" + port.afterProduct.range.start + ":" + port.afterProduct.range.end +
      ":" + literalPortKey(port.afterProduct.concept) : "") +
    (port.governedObject ? ":object:" + port.governedObject.start + ":" + port.governedObject.end : "") +
    (port.followingProductActivity ? ":product-activity:" + port.followingProductActivity.identity : "") +
    (port.activity ? ":activity:" + port.activity.relation + ":" + port.activity.span!.start : "");
  return { ...source, localArgument: port, key, countFreeKey: key };
}

function withMaterialValence(source: ScalarUnificationConstraint, material: NonNullable<ScalarUnificationConstraint["materialValence"]>): ScalarUnificationConstraint {
  const key = source.key + "|material-valence:" + material.value.id + ":" + (material.amount ? material.amount.start + ":" + material.amount.end : "site");
  return { ...source, materialValence: material, key, countFreeKey: key };
}

function withMaterialAttachment(source: ScalarUnificationConstraint, role: AdviceArgumentRole, amount: TextRange): ScalarUnificationConstraint {
  const key = source.key + "|material-attachment:" + role + ":" + amount.start + ":" + amount.end;
  return { ...source, materialAttachment: { role, amount }, key, countFreeKey: key };
}

/** Several still-open arguments of one original measured Action may be
 * covered by one complete Event phrase. Independent measures, recipients,
 * modal/alternative readings and scope obligations retain their own ports. */
function openEventArguments(frame: AdviceFrame, end: number): boolean {
  let through = end;
  for (const argument of frame.args) {
    const span = argument.span;
    if (span && span.end <= end) continue;
    if (!span || span.start < through || argument.quantity || argument.asNeeded ||
        argument.conditionDomain || argument.administrationSiteReference || argument.administrationTargetCount ||
        argument.clockAlternatives || argument.relationAlternatives ||
        (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Time &&
         argument.role !== AdviceArgumentRole.MealState && argument.role !== AdviceArgumentRole.Activity)) return false;
    through = span.end;
  }
  return through === frame.span.end;
}

/** The receipt is a finite interface bit, not a list of valence
 * alternatives. The caller retains original Event features for materialization. */
type EventTail = "required" | "whole" | "conjunction" | "left-of-conjunction" | "right-of-conjunction";

function withEventTail(source: ScalarUnificationConstraint, eventTail: EventTail): ScalarUnificationConstraint {
  const key = source.key + "|event-tail:" + eventTail;
  return { ...source, eventTail, key, countFreeKey: key };
}

function markedEventTail(rule: HpsgConstructionSelection["construction"],
  left: EventTail, right: EventTail): EventTail | undefined {
  if (rule.kind !== "head-marker" || rule.operation !== "unify") return;
  if (rule.headSide === "left" && left === "whole" && right === "conjunction") return "left-of-conjunction";
  if (rule.headSide === "right" && left === "conjunction" && right === "whole") return "right-of-conjunction";
}

/** Read the same head-marker construction back from the original sign.
 * Only the connector may lie outside the unowned Event cover. */
function originalMarkedEventTail(sign: HpsgSign, context?: HpsgClauseContext): EventTail | undefined {
  const marker = sign.synsem.cont.coordinationMarker, range = marker?.sourceRange, rule = sign.construction;
  if (!context || marker?.coordination !== "conjunction" || !range || !sign.synsem.cont.eventSelections?.length ||
      rule?.kind !== "head-marker") return;
  if (rule.rightType === "connector-sign" && range.end === sign.tokens[sign.tokens.length - 1].sourceEnd) {
    const split = exactSourceTokenIndex(context.tokens, "starts", range.start) - sign.span.start;
    if (split > 0 && split < sign.tokens.length && fullUnownedEventTail(sign, context, 0, split))
      return markedEventTail(rule, "whole", "conjunction");
  } else if (rule.leftType === "connector-sign" && range.start === sign.tokens[0].sourceStart) {
    const split = exactSourceTokenIndex(context.tokens, "ends", range.end) + 1 - sign.span.start;
    if (split > 0 && split < sign.tokens.length && fullUnownedEventTail(sign, context, split))
      return markedEventTail(rule, "conjunction", "whole");
  }
}

/** No other constituent may ride on an Event by inheriting one trait.
 * Every token of the operand belongs to the original adjacent Event(s). */
function fullUnownedEventTail(sign: HpsgSign, context?: HpsgClauseContext, start = 0, end = sign.tokens.length): boolean {
  const events = sign.synsem.cont.eventSelections;
  if (!events?.length) return false;
  let nextStart = sign.tokens[start].sourceStart;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.owner || event.condition || event.initialActivity || event.kind !== "complement" ||
        event.source.start !== nextStart) return false;
    if (i === events.length - 1) return event.source.end === sign.tokens[end - 1].sourceEnd;
    if (!context) return false;
    const endToken = exactSourceTokenIndex(context.tokens, "ends", event.source.end);
    if (endToken < sign.span.start + start || endToken + 1 >= sign.span.start + end) return false;
    nextStart = context.tokens[endToken + 1].sourceStart;
  }
  return false;
}

export interface ScalarUnificationConstraint extends HpsgActiveConstraint {
  /** The original warning's procedural Repeat order, not an affirmative antecedent. */
  readonly signedBareRepeat?: "marked" | "cadence-open" | "closed";
  /** The plain target can receive a new marker; a leading one still needs its left operand. */
  readonly scopeCoordination?: "target" | "leading";
  /** The scheduled Repeat reaches the exact pending Need of a measured choice. */
  readonly pendingMeasuredNeedChoice?: true;
  /** A measured, headless original Need continues to its own Course. */
  readonly measuredNeedCourse?: { stage: "need" | "body" | "headed"; course?: TextRange };
  readonly proceduralRepeatObject?: true;
  readonly proceduralRepeatAmount?: "selected" | "timed" | "marked" | "attached";
  readonly proceduralElapsedComplement?: true;
  /** A closed signed local Need still accepts its own selected elapsed daughter. */
  readonly signedNeedTime?: true;
  /** A sourced medication limit may have an indication but no selected Amount. */
  readonly unmeasuredLimit?: true;
  /** Original PRN scope closed on this medication limit without an administration Amount. */
  readonly independentLimit?: true;
  readonly closedInstructionAdjunct?: "event" | "purpose" | "note" | "prohibition" | DetachedInstructionRole;
  readonly closedAdministrationStyle?: true;
  readonly attachedInstructionAdjunct?: ScalarUnificationConstraint["closedInstructionAdjunct"];
  readonly measuredNoteOwner?: TextRange;
  readonly requiredMeasuredNote?: { readonly amount: TextRange; readonly note: TextRange };
  readonly eventTail?: EventTail;
  /** The complete nominal procedure’s original, locally selected Object. */
  readonly closedProcedureObject?: TextRange;
  readonly nestedAdministration?: {
    readonly selectedManner?: true;
    readonly nominal?: TextRange;
    readonly siteEnd?: number;
    readonly relation?: HpsgEventSelection["daughters"][number]["relation"];
    readonly bound?: true;
    readonly measured: boolean;
    readonly source: TextRange;
    readonly actions: number;
    readonly schedule: boolean;
  };
  readonly governedOpaque?: TextRange;
  readonly governedActivity?: { readonly stage: "operand" | "selected"; readonly actions: number };
  readonly measuredHandlingAdvice?: true;
  /** The existing coordination still needs the actual liquid Swallow owner. */
  readonly leadingSwish?: true;
  readonly localArgument?: LocalArgumentPort;
  readonly productNominal?: { readonly range: TextRange; readonly concept: string };
  readonly productActivityIdentity?: string;
  readonly materialValence?: MaterialValencePort & { readonly amount?: TextRange };
  readonly materialAttachment?: { readonly role: AdviceArgumentRole; readonly amount: TextRange };
  readonly pendingActionOperator?: ActionOperator;
  /** The registered source still owes this exact authored coordinator. */
  readonly originalCoordinationMarker?: HpsgSynsem["cont"]["coordinationMarker"];
  readonly signedAlternative?: "governor" | "connector" | "list-connector" | "marked" | "right-marked" | "action" | "peer" | "explicit-peer" | "closed-action";
  readonly boundedEventMeasure?: BoundedEventMeasure;
  /** A bare cadence just selected by this measured Action permits only
   * the adjacent original unresolved bounded Event, not another owner. */
  readonly localBoundedCadence?: BoundedEventMeasure;
  readonly localProcedureActivity?: "open" | "bound" | "marked";
  readonly localPreparationMeal?: {
    role: "owner" | "operand" | "vehicle-owner" | "vehicle-operand";
    identity: string;
    vehicle?: { identity: string; end: number };
    eventOnly?: true;
  };
  /** true is a procedure-local receipt; only the original Event can also publish an independent predicate. */
  readonly frontedLocalActivity?: true | ScopePredicateConstraint;
  readonly localMaterialNeed?: "open" | "closed";
  readonly postposedMedicationAdvice?: "activity" | "duration" | "bound";
  readonly briefPhysicalRetention?: true;
  readonly preparationActivity?: "owner" | "operand";
  readonly lexicalMaterialActivity?: "owner" | "open-nominal";
  readonly measuredRelativeActivity?: true;
  readonly localProcedureScopeTarget?: true;
  /** The already bound cadence refines a target to its left. */
  readonly postposedLocalProcedureScopeTarget?: true;
  readonly bareModalAdvice?: true;
  readonly warningPredicateTarget?: true;
  readonly localNominalWarning?: true;
  readonly closedAvoidanceWarning?: TextRange;
  readonly localMeasuredAdviceTarget?: true;
  /** One selected unsigned peer may discharge its own Time, then receive the shared directive. */
  readonly measuredPeerTime?: true;
  readonly calendarExclusion?: true | "position";
  /** A resolved weekday-only restriction can carry its own local comma. */
  readonly weekdayExclusion?: "bare" | "marked";
  readonly courseQualifier?: true;
  readonly authoredDateBoundary?: true;
  readonly boundedRecurrence?: true;
  /** Direction of the registered sequence marker on the selected Amount-free Action. */
  readonly locatedMeasuredMedium?: TextRange;
  readonly sequencedDirective?: "explicit" | "terminal-cessation" | "guarded" | "guarded-coordination" | "leading-procedure" | "trailing";
  readonly selectedProcedureEventCadence?: true;
  readonly authoredProcedureWindow?: true;
  /** Source of the original independently coded qualitative Amount, never a procedure's measured medium. */
  readonly qualitativeDoseInstruction?: AdviceFrame["span"];
  readonly administrationMeasure?: "local" | "marked" | "trailing-marker" | "unheaded-amount";
  readonly positionedTime?: true;
  readonly frontedDoseDelimiter?: true;
  /** A complete registered clock interval, including an explicitly unresolved one. */
  readonly clockIntervalOperand?: true;
  readonly localUnresolvedPoint?: { role: "required" | "operand"; source: TextRange };
  /** The original disjunctive Time is either waiting for its other Clock or closed. */
  readonly clockChoiceOperand?: "open" | "closed";
  /** The registered disjunctive Clock edge, carried unchanged through a delimiter. */
  readonly clockChoiceLink?: TextRange;
  readonly clockArgumentGroup?: true;
  readonly directionalClockLinkSide?: "left" | "right";
  readonly objectClockRecipient?: "open" | "closed" | "marked";
  /** On a daughter: the source-complete original adjunct. On its signed
   * recipient: the local slots already consumed, never a positive PRN. */
  readonly localAdjunctSlots?: ProhibitionSlot;
  readonly repeatIndication?: "open" | "named";
  readonly localRepeatCourseEnd?: number;
  readonly localRepeatEventEnd?: number;
  /** Ends the selected Site+cadence Repeat before an independently authored peer. */
  readonly localSiteRepeatEnd?: number;
  readonly antecedentElapsedRepeatEnd?: number;
  readonly cappedElapsedRepeat?: { readonly end: number; readonly kind: RepeatFields.Count | RepeatFields.PeriodLimit };
  readonly independentSignedPeer?: true;
  /** Registered route of an open signed receiver or its source-complete daughter. */
  readonly signedRouteCode?: RouteCode;
  /** An original governed weekday joined to an individually sourced Clock. */
  readonly datedClockOperand?: "schedule" | "displaced";
  /** Orthogonal local Time facet still selectable on this measured prohibition. */
  readonly nextMeasuredQualifier?: "weekday" | "interval";
  readonly displacedClock?: "point" | "argument" | "link" | "open-point" | "open-argument" | "prefixed-argument" | "delimited" | "delimited-point" | "signed-recipient" | "signed-argument" | "selected";
  readonly clockRecipientScope?: "administration";
  /** Original implicit coordinator on a fronted Clock, still awaiting its left Action. */
  readonly prefixedClockBoundary?: ProcedureSequenceMarkerConstraint;
  readonly localProcedureAnchor?: true;
  readonly preparedContinuation?: "marked" | "joined";
  readonly pendingProcedureDuration?: AdviceArgument;
  readonly pendingProcedureAdjunctEnd?: number;
  /** Original Time valence: source, relation and selected value must match the receiving constituent. */
  readonly localTimeIdentity?: string;
  readonly localClockStop?: true;
  /** Original preparation Amount, scoped to its actual Destination boundary. */
  readonly preparedDestination?: { readonly stage: "head" | "nominal"; readonly owner: TextRange; readonly amount: TextRange };
  readonly pendingSiteHead?: AdviceFrame;
  /** The original positive, undosed Action selected both outstanding daughters. */
  readonly pendingSiteTime?: { readonly site: AdviceArgument; readonly time: AdviceArgument;
    readonly positions?: { readonly source: TextRange; readonly identity: string } };
  readonly amountOwner?: TextRange & {
    readonly siteHead?: AdviceFrame;
    readonly site: boolean; readonly measuredNominal?: true; readonly qualifiedWording?: TextRange; readonly indicatedAmount?: true; readonly priorComplement?: true; readonly argument: TextRange;
  };
  readonly expectsOwnAmount?: true;
  readonly measuredRepeatMethod?: true;
  readonly singleMeasuredActivity?: true;
  readonly selectedUnmeasuredEvent?: true;
  readonly openAmount?: TextRange;
  readonly selectedMethodNominal?: true;
  readonly explicitProcedureNominalRoute?: ExplicitProcedureNominalRoute;
  readonly applicationProduct?: { readonly object: TextRange } & (
    { readonly state: "owner" } | { readonly state: "product" | "bound"; readonly route: TextRange; readonly code: string });
  readonly localProcedureScope?: true;
  readonly scopedProcedureLink?: true;
  readonly outgoingScopedProcedureLink?: TextRange;
  /** Overt conjunction available to the registered scalar Site rule. */
  readonly siteCoordinator?: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>["coordination"];
  /** Non-default construction bound by this deduction, not its daughters. */
  readonly sourceOperation?: Exclude<HpsgConstructionSelection["construction"]["operation"],
    "compose-utterance" | "repeat-course" | "scope" | "unify">;
  /** The compatible source-backed relative must cover the complete selected Site. */
  readonly restrictedSiteDemand?: true;
  readonly restrictedSiteStart?: number;
  readonly immediate?: true;
  readonly markedImmediate?: true;
  readonly repeatAlternative?: true;
  readonly repeatModifier?: number;
  readonly repeatOrdinalDuration?: TextRange;
  /** Actual selected quantified Event can exactly close a Repeat's remaining Time. */
  /** A whole unmeasured conventional advice Action with its own postfix predicate. */
  readonly closedPostposedAdvice?: true;
  readonly measuredRepeatEvent?: {
    range: TextRange;
    continuation: NonNullable<ReturnType<typeof measuredRepeatEventContinuation>>;
  };
  readonly pendingRepeatEvent?: true;
  readonly measuredRepeatPosition?: "cadence" | "counted-cadence" | "position" | "related-position" |
    "meal-position" | "clock-position" | "positioned-cadence" | "positioned-amount" | "open-position-amount";
  /** Original nominal selected by a governor or supplied by a measured, scheduled daughter. */
  readonly repeatNominal?: TextRange;
  /** An actual provider-bound Amount and its original pending lexical extent. */
  readonly providerRepeatPosition?: { readonly end: number; readonly selected?: true };
  readonly competingRepeatPosition?: true;
  readonly elapsedPoint?: NativeElapsedPoint;
  readonly frontedElapsed?: NativeElapsedPoint;
  readonly elapsedDemand?: AdviceFrame["args"][number];
  readonly elapsedClosed?: true;
  readonly procedurePeriod?: "open" | "bound";
  readonly repeatSlots?: number;
  readonly wholeModalRepeatObject?: true;
  readonly courseResult?: TextRange;
  readonly pendingSignedResult?: TextRange;
  readonly pendingCourseResult?: TextRange;
  readonly directCourseResult?: true | "selected" | "pending-start" | "marked-start";
  readonly pendingMeasuredEndOwner?: number;
  readonly directiveScope?: DirectiveScope;
  readonly signedNegative?: true;
  /** Intrinsic Hold owns a named measured target without syntactic negation. */
  readonly measuredWithholdTarget?: true;
  readonly positionedWithholdTarget?: true;
  readonly positionedWithholdAlias?: true;
  readonly pendingWithholdClock?: true;
  readonly unboundWithholdTarget?: true;
  readonly withholdingFollowUpConjunction?: true;
  readonly activityDay?: "operand" | "selected";
  readonly treatmentInterruption?: { state: "local" | "condition-only" | "marked" | "coordinated" | "bound"; range: TextRange; withholding?: true };
  readonly localCalendarSlots?: number;
  readonly procedureCadence?: "owner" | "operand" | "bound" | "manner" | "count" | "indicated";
  readonly calendarHold?: "direct-target" | "direct-attached" | "open" | "closed" | "targeted" | "dated" | "fronted" | "unmarked" | "conditioned" | "marked" | "selected" | "attached";
  /** The original measured negative owns a resolved Clock or Window plus an open Calendar. */
  readonly signedCalendarPosition?: "window" | "clock";
  readonly calendarSequence?: true;
  readonly calendarSiteReference?: true;
  readonly calendarNominalStart?: number;
  readonly calendarDay?: "nominal" | "governed" | "delimited";
  readonly measuredProhibition?: ProhibitionSlot;
  readonly relativeTime?: true;
  readonly lexicalSiteTarget?: string;
  /** An authored side still requires its anatomical head from the original
   * coordination. This local operand carries only its own explicit Amount. */
  readonly lateralSite?: { readonly source: TextRange; readonly side: string; readonly measured: boolean };
  readonly siteSuppliesRoute?: true;
  readonly selectedProcedureSite?: "pending" | "closed";
  readonly scheduledLocalSite?: true;
  readonly localSiteCoordination?: "closed" | "marked-conjunct" | "marked-program-conjunct" | "marked-successor";
  /** Each member independently closed its local procedural Activity. The
   * conjunction's marker does not reopen any of those internal arguments. */
  readonly ownsProcedureActivities?: true;
  /** One measured owner with a local Activity can receive a closed step
   * or its final located application. An operand supplies no Dose. */
  readonly measuredProcedureStep?: "activity" | "site" | "operand" | "follow-up";
  readonly measuredSupportVolume?: true;
  readonly selectedTransferDestination?: true;
  /** The selected Time and independent advice retain their original
   * host role; local Actions do not themselves create another Amount. */
  readonly scheduledWithAdvice?: "administration" | "modifier";
  /** A closed prohibition followed by its own affirmative Action. Both
   * polarities stay on the original daughters; neither owns a medication. */
  readonly signedSequence?: true;
  readonly localSiteGovernor?: { readonly relation: AdviceRelation; readonly system?: string; readonly code: string };
  readonly siteBoundary?: ProcedureSequenceBoundary;
  readonly procedureSequence?: ProcedureSequenceConstraint;
  /** One measured administration preceded by a closed, unmeasured Action program. */
  readonly precedingProcedure?: true;
  readonly priorDurationCadence?: "local" | "marked";
  readonly measuredClinicalScope?: true;
  readonly declaredSafetyScope?: true;
  /** The original condition has already selected this authored finite pause. */
  readonly ownedBoundedWithholding?: TextRange;
  /** Terminal scope of this independently selected warning, never a Dose. */
  readonly terminalStandaloneWarning?: TextRange;
  readonly terminalCessation?: TextRange;
  readonly directiveCoordination?: "ancillary" | "marked-ancillary" | "marked-target" | "coordinated";
  readonly kind: "scalar-unification";
  readonly type: HpsgSign["type"];
  readonly traits: number;
  readonly route: boolean;
  readonly schedule: boolean;
  readonly prn: boolean;
  readonly cycle: boolean;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly members: number;
  /** The retained actual Action, if present, is neither Warning nor Caution. */
  readonly scopeOwner: boolean;
  /** The selected Dose retains an actual preparation owner distinct from its recipient. */
  readonly preparationBinding: boolean;
  /** Actual contiguous token count; invariant under source partition/materialization. */
  readonly sourceWidth: number;
  readonly pendingStart?: number;
  readonly pendingEnd?: number;
  readonly features: number;
  readonly owned: number;
  readonly followUp?: true;
  readonly independentAdvice?: true;
  readonly indicatedConsequent?: true;
}

function scalarConstraint(
  selection: HpsgSign["type"] | HpsgConstructionSelection, traits: number, route: boolean, schedule: boolean, prn: boolean, cycle: boolean,
  clause: HpsgSynsem["cont"]["clauseKind"], members: number, owned: number,
  scopeOwner: boolean, sourceWidth: number, preparationBinding: boolean,
  pendingStart?: number, pendingEnd?: number, directiveScope?: DirectiveScope, signedNegative?: true
): ScalarUnificationConstraint {
  const type = typeof selection === "string" ? selection : selection.motherType;
  const operation = typeof selection === "string" ? undefined : selection.construction.operation;
  // These special scalar equations have their own native deduction. Scope
  // is separately executed against the actual predicate Sign.
  const sourceOperation = operation !== "compose-utterance" && operation !== "repeat-course" &&
    operation !== "scope" && operation !== "unify" ? operation : undefined;
  // Registered scalar lexical sources have R <= T frame-free rows: an
  // invalid-fraction Amount can own one row on one token, and presentation
  // with strength adds one row with a nonempty source complement. Every
  // ordinary binary join adds at most one clock/meal row; bare PRN scope
  // adds none. For L nonempty leaves, R <= sum(T_i) + L - 1 <= 2*T - 1.
  // Derive that upper bound from actual source width, including on a
  // reclassified materialized source, so lexical partitions do not enter I.
  const instructionFeatureBound = 2 * sourceWidth - 1;
  // Scalar composition excludes two member-bearing daughters. The only
  // schema reading marked-action coordinates two Actions, so that bit is
  // not observable here. Actual marker presence/closure remains in the
  // original coupled source; syntactic marked and lexical marker still
  // select their original constructions.
  // Only the original Schedule/PRN leaf supplies a bare qualifier.
  // On a composed scalar retain its value, not the lexical admission port.
  if (type !== "schedule-sign" && type !== "prn-sign") traits &= ~SIGN_TRAIT_BITS["local-cadence-indication"];
  traits &= ~SIGN_TRAIT_BITS["marked-action"];
  const features = Number(!!(traits & SIGN_TRAIT_BITS["administration-head"])) +
    Number(!!(traits & SIGN_TRAIT_BITS.dose)) + Number(route) + Number(schedule) + Number(prn) +
    Number(cycle) + Number(!!clause) + Number(!!(traits & SIGN_TRAIT_BITS.site)) + members + instructionFeatureBound;
  const key = ["scalar-unification", type, traits, Number(route), Number(schedule), Number(prn), Number(cycle),
    clause, members, Number(scopeOwner), sourceWidth, Number(preparationBinding), pendingStart, pendingEnd, owned].join("|") +
    (directiveScope ? "|" + directiveScope + (signedNegative ? "-" : "+") : "") +
    (sourceOperation ? "|operation:" + sourceOperation : "");
  return { kind: "scalar-unification", type, sourceOperation, traits, route, schedule, prn, cycle, clause, members,
    scopeOwner, sourceWidth, preparationBinding, pendingStart, pendingEnd, directiveScope, signedNegative, features, owned, key, countFreeKey: key };
}

/** A closed preparation can select a modifier without inventing a
 * recipient. A completed transfer retains both original Action owners. */
export function preparedScalarUnificationConstraint(value: PreparedTransferConstraint): ScalarUnificationConstraint | undefined {
  if (!value.continuable || value.stage !== "preparation" && value.stage !== "administration") return;
  return scalarConstraint(value.type, value.traits, value.route, false, false, false,
    value.clause, value.members, value.owned, true, value.sourceWidth, true, value.pendingStart, value.pendingEnd);
}

function scalarPreparationRecipient(synsem: HpsgSynsem): AdviceFrame | undefined {
  const binding = synsem.head.dose?.actionBinding, method = synsem.head.method;
  const actions = synsem.valence.instructionActions, directives = synsem.valence.instructionDirectives;
  if (!binding?.preparation || !binding.administration || !method || actions?.length !== 2 ||
      directives?.length !== 2 || selectedActionOrigin(actions[0]) !== selectedActionOrigin(binding.frame) ||
      selectedActionOrigin(actions[1]) !== selectedActionOrigin(binding.administration) ||
      selectedActionOrigin(actions[0]) === selectedActionOrigin(actions[1]) ||
      !selectedActionOwnsMethod(actions[1], method) ||
      selectedActionOrigin(actions[0]).args.indexOf(binding.argument) < 0) return;
  for (let index = 0; index < actions.length; index++)
    if (selectedActionOrigin(directives[index].frame) !== selectedActionOrigin(actions[index]) ||
        actions[index].force !== AdviceForce.Sequence || actions[index].polarity || actions[index].modality) return;
  const links = synsem.valence.instructionCoordinations;
  if (links?.length === 1 && !links[0].implicit && links[0].coordination === "conjunction" &&
      selectedActionOrigin(links[0].left) === selectedActionOrigin(actions[0]) &&
      selectedActionOrigin(links[0].right) === selectedActionOrigin(actions[1])) return actions[1];
  if (links?.length || synsem.head.schedule || actions[1].args.length) return;
  // A closed bare use receives its own prepared Amount through the
  // selected ordered link. Neither its Actions nor the link are a cadence.
  const relations = synsem.cont.instructionRelations;
  const relation = relations?.length === 1 && relations[0];
  if (relation && relation.kind === AdviceRelation.Then && relation.sourceRange &&
      relation.from.action && relation.to.action &&
      selectedActionOrigin(relation.from.action) === selectedActionOrigin(actions[0]) &&
      selectedActionOrigin(relation.to.action) === selectedActionOrigin(actions[1]) &&
      relation.from.sourceRange?.end === actions[0].span.end &&
      relation.to.sourceRange?.start === actions[1].span.start &&
      actions[0].span.end <= relation.sourceRange.start && relation.sourceRange.end <= actions[1].span.start)
    return actions[1];
}

/** A measured, registered Activity supplies a Time argument, not an
 * independently executed Action. Its lexical instruction reading keeps
 * the actual two selected arguments until a recipient binds the Event. */
function activityReferenceDenotesNominal(nominal: HpsgEventSelection["daughters"][number]["nominal"]): boolean {
  // A lexical Activity may also be registered as a Method. Retain its original
  // D, including the nonfinite analysis; only an argument-free lexical alias
  // of this exact coded Activity can occupy the same timing interface.
  const action = nominal.actionSynsem;
  if (!action) return true;
  const range = nominal.argument?.span, method = action.head.method;
  const frames = action.valence.instructionActions, directives = action.valence.instructionDirectives;
  if (!range || !nominal.temporalActivity?.coding?.code || !method?.sourceRange ||
      method.sourceRange.start !== range.start || method.sourceRange.end !== range.end ||
      !onlyProcedureFields(action.head, ["method"]) || !onlyProcedureFields(action.cont, ["clauseKind"]) ||
      !onlyProcedureFields(action.valence, ["instructionActions", "instructionDirectives", "instructionWithholding"]) ||
      action.nonlocal && !onlyProcedureFields(action.nonlocal, []) ||
      frames?.length !== 1 || directives?.length !== 1) return false;
  const frame = frames[0], directive = directives[0];
  if (directive.frame !== frame || directive.activityForm !== "nonfinite" || frame.args.length ||
      frame.polarity || frame.modality || frame.span.start !== range.start || frame.span.end !== range.end) return false;
  for (const hold of action.valence.instructionWithholding ?? [])
    if (!hold.requiresNegation || hold.frame.span.start !== range.start || hold.frame.span.end !== range.end) return false;
  return true;
}

export function scalarActivityTime(synsem: HpsgSynsem): HpsgEventSelection | undefined {
  const events = synsem.cont.eventSelections;
  if (events?.length !== 1 || synsem.head.schedule?.activityTiming?.length !== 1) return;
  const event = events[0], timing = event.timing, daughter = event.daughters[0];
  if (!timing || timing.schedule.activityTiming?.length !== 1 || event.kind !== "complement" ||
      event.condition || event.initialActivity || event.daughters.length !== 1 ||
      daughter.nominal.kind !== "activity" || daughter.nominal.action || !activityReferenceDenotesNominal(daughter.nominal) ||
      !daughter.quantity || (daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After) ||
      timing.arguments.length !== 2) return;
  let activity = false, duration = false;
  for (const argument of timing.arguments) {
    if (argument.role === AdviceArgumentRole.Activity) activity = true;
    else if (argument.role === AdviceArgumentRole.Duration) duration = true;
    else return;
  }
  if (activity && duration) return event;
}

/** The selected Event can also carry a single authored, non-executable
 * Time. The frame is a rendering witness of that very Event, not a second
 * selected Action. Its text never becomes a scheduled trigger here. */
export function scalarAuthoredEventTime(synsem: HpsgSynsem): HpsgEventSelection | undefined {
  return localAuthoredTime(scalarAdviceEvent(synsem.cont.eventSelections));
}

function localAuthoredTime(event: HpsgEventSelection | undefined): HpsgEventSelection | undefined {
  if (!event) return;
  const instruction = event.instruction;
  const coordinated = event.kind === "coordination" && !!event.coordination && event.daughters.length > 1;
  if (!(event.kind === "complement" && event.daughters.length === 1 || coordinated) ||
      event.representation !== "instruction" || event.timing || event.condition || event.initialActivity ||
      event.arguments?.length !== 1 || instruction?.frames?.length !== 1 ||
      instruction.coding || instruction.attachment !== "administration") return;
  const daughter = event.daughters[0], arg = event.arguments[0], frame = instruction.frames[0];
  const samePositiveOwner = event.owner && !event.owner.polarity && !event.owner.modality &&
    frame.force === event.owner.force && selectedActionOrigin(frame) === selectedActionOrigin(event.owner);
  if (coordinated) {
    const components = arg.components;
    if (components?.length !== event.daughters.length * 2 - 1) return;
    for (let index = 0; index < event.daughters.length; index++) {
      const item = event.daughters[index], nominal = item.nominal, code = nominal.argument?.coding;
      const member = components[2 * index], connector = components[2 * index - 1];
      if (item.unresolved || item.quantity || nominal.kind !== "event" || nominal.action || nominal.actionSynsem ||
          !code || nominal.argument?.role !== AdviceArgumentRole.Time || member.coding?.code !== code.code ||
          member.coding?.system !== code.system || index > 0 && connector.text !== item.connector) return;
    }
  }
  if (daughter.nominal.action || daughter.nominal.actionSynsem || frame.force !== AdviceForce.Instruction && !samePositiveOwner ||
      frame.args.length !== 1 || frame.args[0] !== arg || arg.role !== AdviceArgumentRole.Time ||
      !arg.authoredPhrase || arg.span?.start !== event.source.start || arg.span.end !== event.source.end ||
      frame.span.start !== event.source.start || frame.span.end !== event.source.end) return;
  return event;
}

/** A negated or listed companion keeps its own clause scope. */
function isPositiveMealState(argument: AdviceFrame["args"][number]): boolean {
  if (argument.role === AdviceArgumentRole.MealState) return !!argument.conceptId &&
    (argument.relation === AdviceRelation.With || argument.relation === AdviceRelation.Before ||
      argument.relation === AdviceRelation.After || argument.relation === AdviceRelation.On);
  // An unregistered companion phrase stays verbatim advice; it never owns the dose.
  if (argument.role === AdviceArgumentRole.Object)
    return argument.relation === AdviceRelation.With && !argument.quantity;
  // A registered drink or vehicle taken with the dose is the same advice.
  return (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
    argument.relation === AdviceRelation.With && (!!argument.conceptId || isRegisteredList(argument));
}

/** A listed companion qualifies when every listed head is registered. */
function isRegisteredList(argument: AdviceFrame["args"][number]): boolean {
  if (!argument.components) return false;
  let heads = 0;
  for (const part of argument.components) {
    if (part.role !== "head") continue;
    if (!part.coding) return false;
    heads++;
  }
  return heads > 1;
}

/** The opaque-noun probe needs the shortest Amount; an adjacent companion
 * can follow any actual Amount ending, including a longer measured nominal. */
const lexicalAmountEndpoints = new WeakMap<ReadonlyMap<number, number>,
  { readonly direct: ReadonlySet<number>; throughTime?: ReadonlySet<number> }>();

function followsDoseAmount(context: HpsgClauseContext | undefined, start: number, throughTime = false): boolean {
  const amounts = context?.clinicalCache.lexicalAmountEnd;
  if (!context || !amounts) return false;
  const at = exactSourceTokenIndex(context.tokens, "starts", start), previous = context.tokens[at - 1]?.sourceEnd;
  if (previous === undefined) return false;
  let ends = lexicalAmountEndpoints.get(amounts);
  if (!ends) {
    const indexed = new Set<number>();
    const register = (end: number) => {
      indexed.add(end);
      const after = exactSourceTokenIndex(context.tokens, "ends", end) + 1;
      if (!after) return;
      for (const route of context.clinicalCache.routeLookahead?.get(after) ?? []) {
        if (route.span.start === after && route.synsem.head.route?.code &&
            !route.warnings?.length) indexed.add(context.tokens[route.span.end - 1].sourceEnd);
      }
    };
    for (const end of amounts.values()) register(end);
    const alternate = context.clinicalCache.lexicalAmountAlternativeEnds;
    if (alternate) for (const end of alternate) register(end);
    lexicalAmountEndpoints.set(amounts, ends = { direct: indexed });
  }
  if (ends.direct.has(previous)) return true;
  const times = context.clinicalCache.lexicalCompanionTimeEnds;
  if (!throughTime || !times) return false;
  if (!ends.throughTime) {
    // Every posted lexical edge advances to the right. One forward pass
    // transports reachability; an ambiguous prefix is never rewalked for
    // each companion or turned into a set of alternative derivations.
    const reachable = new Set<number>();
    for (let token = 1; token < context.tokens.length; token++) {
      const candidates = times.get(token);
      if (!candidates) continue;
      const boundary = context.tokens[token - 1].sourceEnd;
      if (!ends.direct.has(boundary) && !reachable.has(boundary)) continue;
      for (const end of candidates) reachable.add(context.tokens[end - 1].sourceEnd);
    }
    ends.throughTime = reachable;
  }
  return ends.throughTime.has(previous);
}

/** A registered companion can follow the original measured Method's
 * completed Site and Manner. Its cover is that same Action, not a prior
 * arbitrary Amount anywhere before an intersecting Event. */
function measuredSiteMannerBeforeEvent(context: HpsgClauseContext | undefined, source: TextRange): boolean {
  if (!context) return false;
  const at = exactSourceTokenIndex(context.tokens, "starts", source.start);
  const previous = context.tokens[at - 1]?.sourceEnd;
  if (previous === undefined) return false;
  let owner: AdviceFrame | undefined;
  for (const { frame, dose, attachmentClass } of coveringActionValences(context, source.start, source.end)) {
    const binding = dose?.actionBinding;
    if (attachmentClass !== "administration" || !binding || binding.preparation ||
        frame.span.end !== source.end || selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(frame)) continue;
    const selected = measuredSiteManner(frame, binding.argument, AdviceRelation.To);
    if (!selected || Math.max(selected.site.span.end, selected.manner.span.end) !== previous) continue;
    if (owner && selectedActionOrigin(owner) !== selectedActionOrigin(frame)) return false;
    owner = frame;
  }
  return !!owner;
}

/** The single selected advice row may coexist with actual schedule events. */
function scalarAdviceEvent(events: readonly HpsgEventSelection[] | undefined): HpsgEventSelection | undefined {
  let result: HpsgEventSelection | undefined;
  for (const event of events ?? []) {
    if (event.representation === "schedule" && event.timing && !event.condition) continue;
    if (result) return;
    result = event;
  }
  return result;
}

/** A registered qualified meal state is advice on the administration. It has
 * no Event timing of its own and keeps its authored instruction. */
export function scalarMealStateAdvice(synsem: HpsgSynsem,
  context: HpsgClauseContext | undefined): HpsgEventSelection | undefined {
  const events = synsem.cont.eventSelections;
  const event = scalarAdviceEvent(events);
  if (!event || event.representation !== "instruction" || event.timing || event.condition || event.initialActivity ||
      !event.daughters.length || event.arguments?.length !== 1 || !events) return;
  const instruction = event.instruction, arg = event.arguments[0];
  if (instruction?.attachment !== "administration" || instruction.frames?.length !== 1) return;
  const frame = instruction.frames[0];

  // An elided administration may already have selected a Quantity and Time.
  // Its next advice daughter can prove attachment from those actual features,
  // without requiring the Quantity to be its immediate lexical neighbour.
  const amounts = synsem.valence.temporal?.doseRanges, previous = events[events.length - 2];
  if (synsem.head.dose && !synsem.head.method && !synsem.head.dose.actionBinding &&
      !synsem.valence.instructionActions?.length && !event.owner && !event.administration &&
      previous?.representation === "schedule" && previous.timing && !previous.owner && !previous.condition &&
      events[events.length - 1] === event && amounts?.length === 1 &&
      amounts[0].end <= previous.source.start && previous.source.end <= event.source.start &&
      arg.span && arg.span.start >= event.source.start && arg.span.end === event.source.end &&
      arg.relation === AdviceRelation.With && isPositiveMealState(arg) &&
      (event.kind === "complement" || event.kind === "coordination" && isRegisteredList(arg)) &&
      synsem.valence.instructions?.length === 1 && synsem.valence.instructions[0] === instruction &&
      frame.args.length === 1 && equalStructuredValues(frame.args[0], arg)) {
    for (const daughter of event.daughters) {
      if (daughter.nominal.action || daughter.nominal.actionSynsem || daughter.quantity || daughter.unresolved ||
          daughter.relation !== arg.relation) return;
    }
    return event;
  }
  if (event.kind !== "complement" || event.daughters.length !== 1 ||
      event.daughters[0].nominal.action || event.daughters[0].nominal.actionSynsem ||
      !(isPositiveMealState(arg) ||
        (arg.role === AdviceArgumentRole.MealState || arg.role === AdviceArgumentRole.Substance && context &&
          !alternateNegativeMealNominal(context, event.daughters[0].nominal)) &&
        !!arg.conceptId && arg.relation === AdviceRelation.Without && !!context) ||
      // The registered lexical nominal may select its own relation; an
      // independently authored preposition is not required in that case.
      arg.relation === AdviceRelation.On && !(arg.span && (event.source.start < arg.span.start ||
        event.daughters[0].nominalRelation === arg.relation && event.daughters[0].nominal.argument?.relation === arg.relation &&
        arg.span.start === event.source.start && arg.span.end === event.source.end)) ||
      arg.role !== AdviceArgumentRole.MealState &&
        !followsDoseAmount(context, event.source.start, arg.relation === AdviceRelation.With && !!arg.conceptId) &&
        !(arg.relation === AdviceRelation.With && arg.role === AdviceArgumentRole.Substance && arg.conceptId && !arg.quantity &&
          measuredSiteMannerBeforeEvent(context, event.source)) ||
      // An unregistered phrase may be a preparation's own destination.
      arg.role === AdviceArgumentRole.Object && !(context && framesStartingAt(context, 0)
        .every(frame => frame.predicate.semanticClass === "administration"))) return;
  // A verb's frame may also name daughters outside the local governed phrase.
  let local = 0;
  for (const value of frame.args) {
    if ((arg.relation === AdviceRelation.On || arg.relation === AdviceRelation.Without) && value.span &&
        (value.span.end <= event.source.start || value.span.start >= event.source.end)) continue;
    if (++local > 1) return;
  }
  if (!local) return;
  return event;
}

/** The Event rule may select a registered role directly from its governing
 * Action, without projecting a second instruction frame. Its source-backed
 * nominal still supplies the exact existing argument; it is not a Clock. */
function scalarSelectedNominalEvent(synsem: HpsgSynsem, context: HpsgClauseContext | undefined): HpsgEventSelection | undefined {
  const event = scalarAdviceEvent(synsem.cont.eventSelections), daughter = event?.daughters[0];
  if (!context || event?.kind !== "complement" || event.daughters.length !== 1 || !daughter?.argumentRelation ||
      event.representation !== "instruction" || event.condition || event.timing || event.initialActivity ||
      event.instruction?.attachment !== "administration" || event.instruction.frames?.length ||
      daughter.quantity || daughter.unresolved || daughter.nominal.action || daughter.nominal.actionSynsem) return;
  const argument = daughter.nominal.argument, span = argument?.span, selected = event.arguments?.[0];
  if (!span || !argument.conceptId || argument.relation !== daughter.argumentRelation ||
      span.end !== event.source.end || span.start <= event.source.start || event.arguments?.length !== 1 ||
      selected?.conceptId !== argument.conceptId || selected.role !== argument.role ||
      selected.relation !== argument.relation || selected.span?.start !== span.start || selected.span.end !== span.end) return;
  const owner = soleActionArgumentOwner(context, argument);
  if (!owner || owner.polarity || owner.modality || owner.span.start > event.source.start ||
      owner.span.end < span.end || event.owner && selectedActionOrigin(event.owner) !== selectedActionOrigin(owner)) return;
  return event;
}

export function scalarAuthoredEvent(synsem: HpsgSynsem, context: HpsgClauseContext | undefined) {
  const events = synsem.cont.eventSelections;
  if (events?.length === 1 && qualifiedMealAlternative(events[0], false, context)) return events[0];
  return scalarAuthoredEventTime(synsem) ?? scalarMealStateAdvice(synsem, context) ?? scalarSelectedNominalEvent(synsem, context);
}

/** Match the concrete registered governor and original argument at this cut.
 * The measured Action remains open until that same Event is consumed. */
function hasSelectedNominalEvent(context: HpsgClauseContext, at: number, argument: AdviceArgument, ownerEnd: number): boolean {
  const words = context.clinicalCache.eventDaughters?.words;
  if (!argument.conceptId || !argument.relation || !words) return false;
  for (const head of words[at] ?? []) {
    if (head.synsem.cont.eventSyntax?.kind !== "head") continue;
    for (const noun of words[head.span.end] ?? []) {
      const nominal = noun.synsem.cont.eventSyntax;
      if (nominal?.kind !== "nominal") continue;
      const selection = nominal.nominal.argument;
      if (selection !== argument && (!selection || selection.role !== argument.role ||
          selection.conceptId !== argument.conceptId || selection.coding?.system !== argument.coding?.system ||
          selection.coding?.code !== argument.coding?.code)) continue;
      const result = lexicalEventComplement(context, head, noun);
      if (!result) continue;
      if (selection === argument && scalarSelectedNominalEvent(result.synsem, context)) return true;
      // A registered, non-executable Time is still a genuine complement.
      // Match the selected nominal's source and governor, not a Clock that
      // the provider did not declare.
      const authored = scalarAuthoredEventTime(result.synsem);
      if (authored && argument.role === AdviceArgumentRole.Time && argument.span &&
          argument.span.start === context.tokens[noun.span.start].sourceStart &&
          argument.span.end === context.tokens[noun.span.end - 1].sourceEnd &&
          argument.relation === authored.arguments![0].relation) return true;
      const args = result.synsem.cont.eventSelections?.[0]?.timing?.arguments;
      if (argument.span?.end === ownerEnd && args?.length === 1 && argument.role === AdviceArgumentRole.Time && args[0].normalized === argument.normalized) {
        const demand = timeArgumentIdentity([argument], 0);
        if (demand && demand === timeArgumentIdentity(args, 0)) return true;
      }
    }
  }
  return false;
}

/** A registered list can be advice on one Action without becoming a
 * schedule alternative. Observe only the selected original Action argument. */
function scalarOwnedAccompaniment(synsem: HpsgSynsem, owner: AdviceFrame | undefined): HpsgEventSelection | undefined {
  const event = scalarAdviceEvent(synsem.cont.eventSelections);
  if (!owner || !event) return;
  const instruction = event.instruction;
  const argument = event.arguments?.[0], frame = instruction?.frames?.[0];
  if (event.kind !== "coordination" || !event.coordination || event.representation !== "instruction" ||
      event.condition || event.timing || event.initialActivity || !event.owner ||
      selectedActionOrigin(event.owner) !== selectedActionOrigin(owner) ||
      instruction?.attachment !== "administration" || instruction.frames?.length !== 1 ||
      !frame || frame.args.length !== 1 || frame.args[0] !== argument ||
      !argument?.span || event.arguments?.length !== 1 || event.daughters.length < 2 ||
      (argument.relation !== AdviceRelation.With && argument.relation !== AdviceRelation.Without) ||
      !isRegisteredList(argument)) return;
  let owned = false;
  for (const arg of owner.args) {
    if (arg.span?.start === argument.span.start && arg.span?.end === argument.span.end &&
        arg.role === argument.role && arg.relation === argument.relation) { owned = true; break; }
  }
  if (!owned) return;
  for (const daughter of event.daughters) {
    const nominal = daughter.nominal;
    const arg = nominal.argument;
    if (daughter.relation !== argument.relation || daughter.unresolved || daughter.quantity ||
        nominal.action || nominal.actionSynsem || !arg?.conceptId ||
        (arg.role !== AdviceArgumentRole.Substance && arg.role !== AdviceArgumentRole.MealState &&
          arg.role !== AdviceArgumentRole.Material)) return;
  }
  return event;
}

/** Several separately bound local advice records on one current Action
 * are independent proof, not an extra recipient or one open modifier.
 * Every admitted record and its original projected row remain on SYNSEM. */
function scalarSelectedAdviceSet(synsem: HpsgSynsem, owner: AdviceFrame | undefined):
  ReadonlyMap<HpsgEventSelection, NonNullable<HpsgEventSelection["instruction"]>> | undefined {
  const events = synsem.cont.eventSelections;
  if (!events || events.length < 2) return;
  let result: Map<HpsgEventSelection, NonNullable<HpsgEventSelection["instruction"]>> | undefined;
  const owned = owner && new Set(owner.args);
  for (const event of events) {
    if (event.representation === "schedule") continue;
    const instruction = event.instruction, arg = event.arguments?.[0], frames = instruction?.frames;
    if (event.kind !== "complement" || event.representation !== "instruction" || event.owner !== owner ||
        event.condition || event.timing || event.initialActivity || event.daughters.length !== 1 ||
        event.daughters[0].nominal.action || event.daughters[0].nominal.actionSynsem ||
        event.daughters[0].unresolved || event.arguments?.length !== 1 || !arg ||
        !arg.span || arg.quantity || owned && !owned.has(arg) ||
        !(arg.conceptId && isPositiveMealState(arg) || localAuthoredTime(event)) ||
        arg.span.start < event.source.start || arg.span.end !== event.source.end ||
        instruction?.attachment !== "administration" || frames?.length !== 1 ||
        frames[0].args.length !== 1 || frames[0].args[0] !== arg ||
        !owner && (frames[0].polarity || frames[0].modality || frames[0].span.start !== event.source.start ||
          frames[0].span.end !== event.source.end)) return;
    (result ??= new Map()).set(event, instruction);
  }
  return result && result.size > 1 ? result : undefined;
}

/** A completed schedule Event has no hidden Action constructor. Retain its
 * actual Event/source record in D; only the selected administration may own it. */
function scalarScheduleEvents(synsem: HpsgSynsem, owner: AdviceFrame | undefined,
  authored: HpsgEventSelection | undefined,
  advice?: ReadonlyMap<HpsgEventSelection, NonNullable<HpsgEventSelection["instruction"]>>): boolean {
  const events = synsem.cont.eventSelections, syntax = synsem.cont.eventSyntax;
  if (!events?.length) return !syntax;
  if (!synsem.head.schedule && !authored && !advice || syntax && syntax.kind !== "phrase") return false;
  let selectedSyntax = !syntax;
  const activity = scalarActivityTime(synsem);
  for (const event of events) {
    if (event.owner && (!owner || selectedActionOrigin(event.owner) !== selectedActionOrigin(owner))) return false;
    if (event !== activity && event !== authored && !advice?.has(event)) {
      if (event.representation !== "schedule" || !event.timing || event.condition) return false;
      for (const daughter of event.daughters)
        if (daughter.nominal.kind !== "event" || daughter.nominal.action || daughter.nominal.actionSynsem) return false;
      for (const argument of event.timing.arguments ?? [])
        if (argument.role !== AdviceArgumentRole.Time) return false;
    }
    if (syntax?.kind === "phrase" && syntax.selection === event) selectedSyntax = true;
  }
  return selectedSyntax;
}

/** The existing scalar source bound counts the actual complete token
 * support. It bounds clinical ownership; it is not an assertion that every
 * character survives as an owned clinical field. */
function scalarSourceOwned(sign: HpsgSign, retainedAdjuncts = false): number | undefined {
  if (!sign.tokens.length || sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.fs.type !== sign.type || !sign.fs.features.SYNSEM) return;
  // Source retained for review need not claim executable tokens. Each
  // omission must be licensed twice on this very Sign: by its attached
  // authored Time or note evidence, and by the same Schedule's exact range.
  let retained: Map<number, number> | undefined;
  if (sign.consumedTokenIndices.length !== sign.tokens.length) {
    const ranges = sign.synsem.head.schedule?.sourceRanges, notes = sign.synsem.valence.instructions;
    if (!retainedAdjuncts || !ranges?.length) return;
    const scheduled = new Set<string>();
    for (const range of ranges) scheduled.add(range.start + ":" + range.end);
    for (const constraint of sign.synsem.valence.temporal?.constraints ?? []) {
      const span = unresolvedAuthoredTime(constraint);
      if (span && scheduled.has(span.start + ":" + span.end))
        (retained ??= new Map()).set(span.start, Math.max(span.end, retained?.get(span.start) ?? span.end));
    }
    for (const note of notes ?? []) {
      if (note.attachment !== "administration" || !note.text || note.frames?.length ||
          note.evidence?.length !== 1 || note.evidence[0].spans?.length !== 1) continue;
      const span = note.evidence[0].spans[0];
      if (span.text !== note.text || !scheduled.has(span.start + ":" + span.end)) continue;
      (retained ??= new Map()).set(span.start, Math.max(span.end, retained?.get(span.start) ?? span.end));
    }
    if (!retained) return;
  }
  let owned = 0, consumed = 0, previousEnd = -Infinity, retainedEnd = -Infinity;
  for (let index = 0; index < sign.tokens.length; index++) {
    const token = sign.tokens[index];
    if (token.index !== sign.span.start + index || token.sourceStart < previousEnd) return;
    if (retained) retainedEnd = Math.max(retainedEnd, retained.get(token.sourceStart) ?? -Infinity);
    if (sign.consumedTokenIndices[consumed] === token.index) consumed++;
    else if (token.sourceEnd > retainedEnd) return;
    owned += token.sourceEnd - token.sourceStart;
    previousEnd = token.sourceEnd;
  }
  return consumed === sign.consumedTokenIndices.length ? owned : undefined;
}

/** The original positive owner may still owe its Amount and ordered
 * scheduled qualifiers. A fixed Course is an extent of that same Action,
 * not another target or a licence to expose its half-built record. */
function pendingMeasuredCourse(action: AdviceFrame, end: number, bound: boolean,
  expectsAmount: boolean, expectsTime: boolean, selectedCourse: boolean,
  administrationDurationValence = false, expectsSite = false, context?: HpsgClauseContext): boolean {
  let amount: AdviceFrame["args"][number]["span"];
  let course: AdviceFrame["args"][number]["span"];
  let result: AdviceFrame["args"][number]["span"];
  let site: TextRange | undefined;
  let firstTime = Infinity, lastTime = 0, lastAuthoredTime = 0, authoredAmountEnd = 0;
  let authoredTime = false, explicitCourse = false, immediate = false;
  for (const argument of action.args) {
    const span = argument.span;
    if (!span) continue;
    if (argument.role === AdviceArgumentRole.Duration) {
      if (course || argument.relation !== undefined && argument.relation !== AdviceRelation.For ||
          span.end <= end && !selectedCourse || span.start < end && end < span.end) return false;
      course = span;
      explicitCourse = argument.relation === AdviceRelation.For;
      continue;
    }
    if (argument.role === AdviceArgumentRole.Time) {
      authoredTime = true;
      lastAuthoredTime = Math.max(lastAuthoredTime, span.end);
    }
    if (argument.role === AdviceArgumentRole.Amount) authoredAmountEnd = span.end;
    if (span.end <= end) continue;
    if (span.start < end || span.end > action.span.end) return false;
    switch (argument.role) {
      case AdviceArgumentRole.Amount:
        if (bound || amount || !expectsAmount) return false;
        amount = span;
        break;
      case AdviceArgumentRole.Site:
        if (site || !expectsSite || !argument.coding?.code) return false;
        site = span;
        break;
      case AdviceArgumentRole.Time:
        if (!expectsTime || span.start < lastTime) return false;
        immediate = !lastTime && argument.normalized === EventTiming.Immediate;
        firstTime = Math.min(firstTime, span.start);
        lastTime = span.end;
        break;
      case AdviceArgumentRole.Result:
        if (result || argument.relation !== AdviceRelation.Until) return false;
        result = span;
        break;
      case AdviceArgumentRole.MealState:
        // A qualified meal state is advice and occupies no target slot.
        if (!isPositiveMealState(argument) || !expectsAmount) return false;
        break;
      default: return false;
    }
  }
  if (site) {
    if (!course || site.end > course.start ||
        amount && amount.start < site.end && site.start < amount.end) return false;
    for (const argument of action.args) {
      const span = argument.span;
      if (argument.role === AdviceArgumentRole.Time && span && span.start < site.end && site.start < span.end)
        return false;
    }
  }
  // An executable occurrence measure is a schedule adjunct, not a Duration
  // argument of the lexical Action. Keep the selected Amount/Time owner
  // open for its real Count daughter; do not set the count from the envelope.
  const authoredEnd = Math.max(lastAuthoredTime, authoredAmountEnd, site?.end ?? 0);
  if (!course && !result && context && authoredAmountEnd &&
      authoredEnd >= end && authoredEnd < action.span.end &&
      (bound || !!amount && amount.end <= firstTime)) {
    const selectedEnd = exactSourceTokenIndex(context.tokens, "ends", authoredEnd);
    if (selectedEnd < 0) return false;
    return pendingOccurrenceExtent(context, selectedEnd + 1, action.span.end);
  }
  // A selected course can close the first Amount before a coordinated
  // Amount still inside this Action. The remaining extent stays open.
  if (context && course?.end === end && explicitCourse && selectedCourse && !result && bound &&
      authoredAmountEnd > 0 && authoredAmountEnd <= course.start && lastAuthoredTime <= course.start) {
    const at = exactSourceTokenIndex(context.tokens, "ends", end) + 1;
    const next = at > 0 && at + 1 < context.limit && context.tokens[at + 1];
    const amountEnd = next && context.clinicalCache.lexicalAmountEnd?.get(next.sourceStart);
    if (amountEnd && amountEnd <= action.span.end) {
      const marker = coordinationConnectorKind(normalizeTokenLower(context.tokens[at]));
      if (marker === "disjunction" || marker === "conjunction") return true;
    }
  }
  const extentEnd = result?.end ?? course?.end;
  return !!course && (explicitCourse || administrationDurationValence || authoredTime || selectedCourse) &&
    (extentEnd === action.span.end || administrationDurationValence && !result && extentEnd !== undefined && extentEnd < action.span.end) &&
    // An Immediate can cover the same measure as a selected administration
    // Duration. Leave both for the original measured daughter to bind.
    (lastTime <= course.start || administrationDurationValence && immediate && !result &&
      firstTime === course.start && lastTime === action.span.end && course.end < lastTime) &&
    (!result || course.end <= result.start) &&
    (bound || !!amount && amount.end <= Math.min(firstTime, course.start));
}

/** A literal native Object has been consumed by its own Method. It is
 * neither a measured Amount nor an open medication reference. Its
 * wording and identity stay on the original source. */
export function closedLiteralActionObject(sign: HpsgSign, context?: HpsgClauseContext,
  allowOpenTime = false): TextRange | undefined {
  const protectedEnd = context?.clinicalCache.lexicalPredicateEnd?.[sign.span.start];
  if (protectedEnd && sign.span.end <= protectedEnd) return;
  const { head, valence } = sign.synsem, method = head.method;
  const action = valence.instructionActions?.length === 1 ? valence.instructionActions[0] : undefined;
  const object = action?.args[0], end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (method?.headClass !== "procedure" || method.doseReference || head.dose ||
      !action || action.predicate.semanticClass !== "administration" ||
      action.force !== AdviceForce.Sequence || action.modality || action.polarity ||
      object?.role !== AdviceArgumentRole.Object || !object.span || object.relation ||
      object.medicationReferenceI18n || object.quantity || object.span.end > end ||
      action.span.start !== sign.tokens[0].sourceStart || !selectedActionOwnsMethod(action, method)) return;
  // The literal Object is already closed on the Method even when an
  // independently located Time still owes its actual daughter to that
  // Method. Do not treat the whole frame as the consumed Object.
  if (action.args.length === 1 && action.span.end !== object.span.end) return;
  let time: TextRange | undefined;
  for (let i = 1; i < action.args.length; i++) {
    const argument = action.args[i], range = argument.span;
    if (time || argument.role !== AdviceArgumentRole.Time || !range ||
        range.start < object.span.end || range.end !== action.span.end ||
        range.start >= range.end || !argument.normalized) return;
    time = range;
  }
  if (time && pendingMethodPredicate(context, time.end)) return;
  const amountEnd = context?.clinicalCache.lexicalAmountEnd?.get(object.span.start);
  if (amountEnd !== undefined && amountEnd <= object.span.end) return;
  const closure = selectedDirectiveClosure(sign);
  if (closure.heads.length !== 1 || !closure.closed && (!allowOpenTime || !time || time.start < end)) return;
  return object.span;
}

// Source observations of one live Method recur in several receiving ports.
// Its selected duration depends only on that original sign and lexical context.
const unmeasuredRuntimeReads = new WeakMap<HpsgClauseContext, WeakMap<HpsgSign, boolean>>();
function selectsUnmeasuredRuntime(sign: HpsgSign, context: HpsgClauseContext, pending: AdviceArgument): boolean {
  const method = sign.synsem.head.method;
  if (!method?.sourceRange || !pending.span || pending.span.start !== context.tokens[sign.span.end]?.sourceStart ||
      unmeasuredRuntimeArgument(sign.synsem) !== pending) return false;
  let reads = unmeasuredRuntimeReads.get(context);
  const known = reads?.get(sign);
  if (known !== undefined) return known;
  const duration = durationNominalAt(context.tokens, sign.span.end, context.limit);
  const argument = duration?.synsem.valence.temporal?.durations?.[0];
  const selected = !!duration && !!argument && argument.relation === pending.relation &&
    argument.sourceRange.start === pending.span.start && argument.sourceRange.end === pending.span.end &&
    bindAdministrationDuration(duration.synsem.head.schedule, duration.synsem.valence.temporal,
      { valence: method.durationValence, end: method.sourceRange.end, hasDose: false, asNeeded: false })?.administrationDuration !== undefined;
  if (!reads) unmeasuredRuntimeReads.set(context, reads = new WeakMap());
  reads.set(sign, selected);
  return selected;
}

/** A dimensional nominal can discharge the Method's selected Amount (its
 * numerator) or Duration (its runtime). The selected term can end before
 * the nominal, as in a rate; Adjacent still owns the actual combination. */
function pendingDimensionalArgument(sign: HpsgSign, context: HpsgClauseContext | undefined,
  action: AdviceFrame, end: number, targetDose: AdviceArgument["quantity"], unsigned: boolean): boolean {
  const argument = action.args.length === 1 ? action.args[0] : undefined;
  const range = argument?.span, selected = argument?.quantity;
  if (!selected || !range || range.start < end || range.end > action.span.end) return false;
  const amount = argument.role === AdviceArgumentRole.Amount && !argument.relation && selected === targetDose;
  if (!amount && (targetDose || !sign.synsem.head.method?.durationValence || argument.role !== AdviceArgumentRole.Duration ||
      argument.relation && argument.relation !== AdviceRelation.For || range.end !== action.span.end)) return false;
  const boundary = sign.span.end, candidates = context?.clinicalCache.quantityLookahead;
  if (!candidates) return false;
  // A rate marker may be included in a nominal published at its numeric
  // position. Inspect only the two actual neighboring lexical postings.
  for (let at = boundary; at <= boundary + 1; at++) {
    const candidatesAt = candidates.get(at);
    if (!candidatesAt) continue;
    for (const source of candidatesAt) {
      const quantity = source.synsem.head.dose?.clinicalQuantity;
      if (quantity?.status !== "resolved" || source.span.start !== boundary) continue;
      if (source.tokens[source.tokens.length - 1].sourceEnd !== action.span.end) {
        // The unbound rate can end before the Method's separately selected
        // treatment period. Retain its Method without treating the period
        // as infusion runtime, or the rate numerator as an administered dose.
        const method = sign.synsem.head.method;
        if (amount || !unsigned || action.modality || action.polarity || !context ||
            !method?.durationValence || !unboundAdministrationFlow(source.synsem.head.dose) ||
            argument.relation !== AdviceRelation.For || context.tokens[source.span.end]?.sourceStart !== range.start) continue;
        const nominal = durationNominalAt(context.tokens, source.span.end, context.limit);
        const schedule = nominal?.synsem.head.schedule, temporal = nominal?.synsem.valence.temporal;
        const period = temporal?.durations?.length === 1 ? temporal.durations[0] : undefined;
        if (period?.kind === "duration" && period.relation === argument.relation && period.introducer &&
            period.sourceRange.start === range.start && period.sourceRange.end === range.end &&
            schedule && schedule.duration === selected.value && schedule.durationUnit === selected.unit &&
            !schedule.durationComparator && schedule.durationMax === undefined &&
            !licensesAdministrationDuration(method.durationValence, period.introducer, schedule.durationUnit)) return true;
        continue;
      }
      const term = amount ? quantity.numerator : quantity.administrationDuration;
      if (term && "value" in term && term.value === selected.value &&
          (term.unit === selected.unit || amount && term.unit === getDoseQuantityUnit(selected)) &&
          (amount ? source.tokens[0].sourceStart === range.start && term.comparator === selected.comparator :
            source.tokens[0].sourceStart <= range.start)) return true;
    }
  }
  return false;
}

/** A measured Action may still owe its original anatomical recipient.
 * Certify the pending Amount/Site order without filling either slot. */
const elapsedStartEnds = new WeakMap<HpsgClauseContext, Map<number, number | undefined>>();
/** Observe the endpoint of the original elapsed-start daughter at this
 * already selected boundary. Reuse it across equivalent Action prefixes. */
function registeredElapsedStartEndAt(context: HpsgClauseContext, at: number): number | undefined {
  let ends = elapsedStartEnds.get(context);
  if (ends?.has(at)) return ends.get(at);
  const token = context.tokens[at];
  const source = token && relativeAdministrationIntervalSign(context, at, normalizeTokenLower(token));
  const end = source && selectedElapsedStart(source.synsem, "recipient")?.sourceRange.end;
  if (!ends) elapsedStartEnds.set(context, ends = new Map());
  ends.set(at, end);
  return end;
}

function isFixedElapsedStartArgument(argument: AdviceFrame["args"][number]): boolean {
  return isElapsedRepeatReference(argument) &&
    !argument.quantity?.range && !argument.quantity?.comparator && fixedElapsedStartUnit(argument.quantity?.unit);
}

function retainsPositiveSiteOwner(context: HpsgClauseContext | undefined, action: AdviceFrame,
  methodRange: TextRange): boolean {
  if (!context) return false;
  for (const owner of actionValencesEndingAtHead(context, methodRange.end)) {
    const signed = owner.frame, directive = intrinsicActionDirective(signed);
    if (signed.polarity !== AdvicePolarity.Negate || !directive?.explicit ||
        directive.head.start !== methodRange.start || signed.span.start >= action.span.start ||
        signed.span.end < action.span.end) continue;
    // The positive head is an inner reading of the actual signed source.
    // Its adjunction cannot claim Time outside that native dependency.
    return false;
  }
  return true;
}

/** The original whole interval can exhaust several lexical arguments
 * of one bare Method, without selecting its dormant negative recipient. */
export function selectedLiteralClockInterval(sign: HpsgSign, owner?: AdviceFrame): TextRange | undefined {
  const window = sign.synsem.head.schedule?.clockWindow;
  const constraints = sign.synsem.valence.temporal?.constraints;
  if (!window || constraints?.length !== 1) return;
  const selected = constraints[0], range = selected.sourceRange;
  if (selected.value.clockWindow !== window || selected.owner !== owner ||
      (owner ? selected.selectedScope !== "administration" :
        sign.type !== "schedule-sign" || range.start !== sign.tokens[0].sourceStart) ||
      range.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return range;
}

export function selectedBareMethodWindow(sign: HpsgSign, window: HpsgSign, context: HpsgClauseContext) {
  const { head, valence } = sign.synsem, method = head.method;
  const actions = valence.instructionActions, owner = actions?.length === 1 ? actions[0] : undefined;
  const range = selectedLiteralClockInterval(window);
  if (!range || sign.span.end !== window.span.start || sign.type !== "method-sign" ||
      !method?.sourceRange || method.headClass !== "administration" || method.doseReference || method.procedureHead ||
      head.dose || head.schedule || (head.route && (head.route.sourceRange?.start !== method.sourceRange.start ||
        head.route.sourceRange.end !== method.sourceRange.end)) || valence.site || valence.prn ||
      sign.selectedNominalDaughter || !owner || owner.polarity || owner.modality ||
      owner.force !== AdviceForce.Sequence || !owner.args.length ||
      owner.span.end !== range.end || !selectedActionOwnsMethod(owner, method)) return;
  let end = range.start;
  for (const argument of owner.args) {
    if (!argument.span || argument.span.start < end || argument.span.end > range.end || argument.quantity) return;
    end = argument.span.end;
  }
  if (end === range.end && retainsPositiveSiteOwner(context, owner, method.sourceRange)) return { owner, range };
}

const governedScalarClockRule = timeOfDayRule();
const governedScalarClocks = new WeakMap<HpsgClauseContext, Map<number, readonly HpsgSign[]>>();

function governedClocksAt(context: HpsgClauseContext, at: number) {
  let cache = governedScalarClocks.get(context);
  if (!cache) governedScalarClocks.set(context, cache = new Map());
  let clocks = cache.get(at);
  if (clocks === undefined) cache.set(at, clocks = governedScalarClockRule.match(context, at));
  return clocks;
}

/** The original Method may already select Amount and absolute Clock
 * before a locally governed Site. The Site is a separate construction:
 * keep the Action's full extent open until that actual daughter closes. */
export function* selectedMeasuredClockSite(context: HpsgClauseContext, sign: HpsgSign,
  action: AdviceFrame, methodRange: TextRange, target: HpsgInstructionWithholdingDaughter["target"]) {
  if (action.polarity || action.modality || action.args.length !== 2 || target.hasUnconsumedSource ||
      target.site || !target.dose || target.timeOfDay?.length !== 1) return;
  const amount = selectedActionDoseArgument(action);
  const clock = action.args[0] === amount ? action.args[1] : action.args[0];
  if (!amount?.span || amount.quantity !== target.dose || !clock.span ||
      !isClockTimeArgument(clock) || clock.normalized !== target.timeOfDay[0] ||
      amount.span.start < methodRange.end || amount.span.end > clock.span.start || clock.span.end >= action.span.end ||
      !retainsPositiveSiteOwner(context, action, methodRange)) return;
  const from = exactSourceTokenIndex(context.tokens, "ends", methodRange.end) + 1;
  if (!from || context.tokens[from]?.sourceStart !== amount.span.start) return;
  const after = exactSourceTokenIndex(context.tokens, "ends", amount.span.end) + 1;
  const high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  for (const point of governedClocksAt(context, after)) {
    const original = point.synsem.valence.temporal?.clocks?.[0];
    if (original?.values.length !== 1 || original.values[0] !== clock.normalized || original.sourceRange.end !== clock.span.end ||
        original.sourceRange.start < amount.span.end || high > original.sourceRange.end) continue;
    for (const daughter of selectedAnchoredSites(context, point.span.end)) {
      const site = daughter.synsem.valence.site;
      const end = daughter.tokens[daughter.tokens.length - 1].sourceEnd;
      if (!site?.locativeGovernor || !independentSite(site) || end > action.span.end) continue;
      if (end === action.span.end) { yield { point, daughter, relative: undefined }; continue; }
      for (const marker of selectedAnchoredSites(context, daughter.span.end)) {
        if (marker.type !== "site-relative-marker-sign") continue;
        for (const predicate of selectedAnchoredSites(context, marker.span.end))
          if (predicate.type === "site-predicate-sign" &&
              predicate.tokens[predicate.tokens.length - 1].sourceEnd === action.span.end)
            yield { point, daughter, relative: [marker, predicate] as const };
      }
    }
  }
  return;
}

/** Only a complete registered Time and its optional finite Course can
 * occupy an unrecorded suffix of the selected measured recipient. */
function boundedRecipientTimingSuffix(context: HpsgClauseContext, at: number, end: number): boolean {
  const courseEndsAt = (start: number) => {
    if (start >= context.limit) return false;
    const duration = durationNominalAt(context.tokens, start, context.limit)?.synsem.valence.temporal?.durations;
    return duration?.length === 1 && duration[0].kind === "duration" &&
      duration[0].relation === AdviceRelation.For && duration[0].sourceRange.end === end;
  };
  if (at >= context.limit) return false;
  if (courseEndsAt(at)) return true;
  if (hasIndependentEventTime(context, at, stop =>
    context.tokens[stop - 1].sourceEnd === end || courseEndsAt(stop))) return true;
  for (const clock of governedClocksAt(context, at)) {
    const schedule = clock.synsem.head.schedule, positions = clock.synsem.valence.temporal?.clocks;
    if (clock.span.start !== at || clock.warnings?.length || schedule?.timeOfDay?.length !== 1 ||
        schedule.when?.length || positions?.length !== 1 || positions[0].owner ||
        clock.synsem.cont.coordinationMarker) continue;
    const finish = context.tokens[clock.span.end - 1].sourceEnd;
    if (finish === end || finish < end && courseEndsAt(clock.span.end)) return true;
  }
  // A named external Activity has its own timing but no calendar time.
  // The same native Event can carry a displaced or bounded quantity; only
  // its complete positive, still-unowned daughter supplies this suffix.
  const quantity = eventOffsetQuantityAt(context, at);
  const measuredEnd = quantity && context.tokens[quantity.next - 1].sourceEnd;
  for (const phrase of eventComplementCandidatesAt(context, at, measuredEnd, "activity")) {
    if (!phrase.synsem.head.schedule?.activityTiming?.length ||
        context.tokens[phrase.span.end - 1].sourceEnd !== end && !courseEndsAt(phrase.span.end)) continue;
    const event = scalarActivityTime(phrase.synsem);
    if (event && !event.owner && !event.administration ||
        localProcedureActivity(phrase)?.localProcedureActivity === "open") return true;
  }
  return false;
}

/** A closed lexical anatomical nominal and the Method's original typed
 * Time keep their incidence even if no possible withholding target was
 * generated (notably registered anatomy without a code). */
function authoredTimedSitePort(context: HpsgClauseContext, at: number, action: AdviceFrame,
  methodRange: TextRange, application?: boolean, existingSite?: HpsgSynsem["valence"]["site"]):
  NonNullable<ScalarUnificationConstraint["pendingSiteTime"]> | undefined {
  if (action.polarity || action.modality || action.args.length < 2) return;
  const ordered = action.args.length > 2 && adjacentPositionIdentity(action.args, 1);
  if (action.args.length > 2 && !ordered) return;
  const [site, time] = action.args;
  if (site.role !== AdviceArgumentRole.Site || !site.span || time.role !== AdviceArgumentRole.Time || !time.span ||
      site.span.start < methodRange.end || site.span.end > time.span.start ||
      action.args[action.args.length - 1].span?.end !== action.span.end ||
      time.quantity || !isClockTimeArgument(time) && !argumentEventTiming(time)) return;
  const positions = ordered ? { source: { start: time.span.start, end: action.span.end }, identity: ordered } : undefined;
  if (positions) {
    if (!site.coding?.code || !retainsPositiveSiteOwner(context, action, methodRange) ||
        existingSite && (existingSite.actionOwner !== action || existingSite.range?.end !== site.span.end ||
          existingSite.coding?.code !== site.coding.code || existingSite.coding.system !== site.coding.system)) return;
    return { site, time, positions };
  }
  // An ungoverned coded Site on a positive Method can precede its
  // original named position even if Site lexical lookahead has no row yet.
  // The actual Site and temporal daughters still have to close separately.
  if (!application) {
    if (!site.relation && site.coding?.code && argumentEventTiming(time) &&
        retainsPositiveSiteOwner(context, action, methodRange)) return { site, time };
    return;
  }
  const direct = !time.relation || relationHasGrammarFeature(time.relation, "directTimeRealization");
  for (const daughter of selectedAnchoredSites(context, at)) {
    const nominated = daughter.synsem.valence.site;
    if (!nominated?.range || !independentSite(nominated) || nominated.range.end !== site.span.end ||
        nominated.range.start < site.span.start ||
        !(site.coding?.code && site.coding.code === nominated.coding?.code && site.coding.system === nominated.coding.system ||
          !site.coding && timedSiteNominal(nominated) === site.normalized)) continue;
    if (!direct && !eventComplementCandidatesAt(context, daughter.span.end).some(phrase => {
      const event = phrase.synsem.cont.eventSelections?.[0], selected = event?.daughters[0];
      const timing = event?.timing?.schedule.when;
      // The governed Event already realizes this exact Time as a direct
      // position. A direction-only clock bound has no such daughter.
      return event?.representation === "schedule" && !event.owner && !event.administration &&
        event.source.end === time.span!.end && event.daughters.length === 1 &&
        selected?.relation === time.relation && selected?.nominal.kind === "event" &&
        context.tokens[selected.nominal.start]?.sourceStart === time.span!.start &&
        timing?.length === 1 && timing[0] === argumentEventTiming(time);
    })) continue;
    if (retainsPositiveSiteOwner(context, action, methodRange)) return { site, time };
  }
}

/** The same original coded Sites must license the separately registered
 * closing Route. An incompatible route beside a Count cannot resurrect a
 * medication that the authored anatomical program did not select. */
function matchesOccurrenceRoute(
  context: HpsgClauseContext, after: number, extent: number,
  target: HpsgInstructionWithholdingDaughter["target"]
): boolean {
  let routeCode: string | undefined;
  for (const daughter of context.clinicalCache.routeLookahead?.get(after) ?? []) {
    const route = daughter.synsem.head.route;
    if (daughter.type !== "route-sign" || daughter.warnings?.length || !route?.code || route.productFormKey ||
        route.sourceRange?.start !== context.tokens[after]?.sourceStart || route.sourceRange?.end !== extent) continue;
    if (routeCode && routeCode !== route.code) return false;
    routeCode = route.code;
  }
  if (!routeCode) return false;
  // The target's selected coding must agree with its registered anatomical
  // definition before that definition's route hint can participate.
  const matches = (site: typeof target.site): boolean => {
    if (!site?.text || !site.coding?.code) return false;
    const definition = resolveBodySiteAnatomyDefinition(normalizeBodySiteKey(site.text), context.options?.siteCodeMap);
    return definition?.coding?.code === site.coding.code && definition.routeHint === routeCode &&
      (definition.coding.system ?? SNOMED_SYSTEM) === (site.coding.system ?? SNOMED_SYSTEM);
  };
  if (target.site && !matches(target.site)) return false;
  if (target.members?.length) return target.members.every(member => matches(member.site));
  return !!target.site;
}

function pendingSelectedSite(action: AdviceFrame, end: number, bound: boolean, expectsAmount: boolean,
  target: HpsgInstructionWithholdingDaughter["target"], context: HpsgClauseContext | undefined,
  methodRange: TextRange | undefined): boolean | NonNullable<ScalarUnificationConstraint["pendingSiteTime"]> {
  const { timeOfDay, when } = target;
  // Exact Clock obligations already use the existing signed grammar.
  // A new local Event can open only on the original affirmative owner.
  let positive: boolean | undefined;
  const affirmative = () => positive ??= !!methodRange && retainsPositiveSiteOwner(context, action, methodRange);
  let amount: TextRange | undefined, site: TextRange | undefined, rawSite = false;
  let selectedSite: AdviceArgument | undefined, selectedTime: AdviceArgument | undefined;
  let events: Set<string> | undefined, clocks: Set<string> | undefined;
  let timeStart = Infinity, timeEnd = -1;
  for (const argument of action.args) {
    const span = argument.span;
    if (!span || span.end <= end) continue;
    if (span.start < end || span.end > action.span.end) return false;
    if (argument.role === AdviceArgumentRole.Amount) {
      if (bound || amount || !expectsAmount || !argument.quantity) return false;
      amount = span;
    } else if (argument.role === AdviceArgumentRole.Site && !site) {
      site = span;
      rawSite = !argument.coding?.code;
      if (!bound && !expectsAmount && argument.coding?.code && argument.coding.code === target.site?.coding?.code &&
          argument.coding.system === target.site.coding.system) selectedSite = argument;
    } else if ((isFixedElapsedStartArgument(argument) || expectsAmount && affirmative() &&
        pendingRegisteredWeekday(argument, context)) && span.start >= timeEnd) {
      timeStart = Math.min(timeStart, span.start);
      timeEnd = span.end;
    } else if (argument.role === AdviceArgumentRole.Time && argument.normalized &&
        (!argument.relation || relationHasGrammarFeature(argument.relation, "directTimeRealization")) &&
        span.start >= timeEnd &&
        (timeOfDay?.length && (clocks ??= new Set(timeOfDay)).has(argument.normalized) ||
          when?.length && (events ??= new Set(when)).has(argument.normalized) && affirmative())) {
      selectedTime ??= argument;
      // This Time is already selected by the same Action. Keep the
      // complete unresolved extent; do not transfer its value to Site.
      timeStart = Math.min(timeStart, span.start);
      timeEnd = span.end;
    } else return false;
  }
  // A raw Site observation can cover the same trailing tokens as the
  // separately registered Time selected by this Action. Keep the entire
  // extent pending. The original relative Site and Time rules still have
  // to establish their actual boundaries; neither reading is discarded.
  const overlappingTail = rawSite && site && site.start < timeStart && site.end === timeEnd &&
    timeEnd === action.span.end;
  if (!site || timeEnd >= 0 && site.end > timeStart && timeEnd > site.start && !overlappingTail ||
      !bound && expectsAmount && (!amount || amount.end > timeStart || amount.end > site.start && site.end > amount.start)) return false;
  // An unmeasured Method can select this same typed anatomical phrase inside
  // a governed Activity; its bare lexical Site alone cannot close the Method.
  const unmeasured = !bound && !expectsAmount;
  if (unmeasured) {
    if (timeEnd >= 0) {
      // The original Action's Site and named Time remain available even
      // without an Amount. The selected target agrees on the actual coding;
      // both local daughters still have to close before this Action can end.
      if (action.polarity || action.modality || !selectedSite || !selectedTime || selectedTime.span!.start !== timeStart ||
          selectedTime.span!.end !== timeEnd || timeEnd !== action.span.end || !affirmative()) return false;
      return { site: selectedSite, time: selectedTime };
    } else if (rawSite || action.args.length !== 1 || site.end >= action.span.end) return false;
  }
  const argumentEnd = Math.max(site.end, timeEnd, amount?.end ?? -1);
  if (argumentEnd === action.span.end) return true;
  // The lexical Action's covering extent may include its elapsed start
  // without making the start a Site argument. Only the original timing
  // daughter can establish this outstanding suffix.
  if (!context || argumentEnd >= action.span.end) return false;
  const at = exactSourceTokenIndex(context.tokens, "ends", argumentEnd) + 1;
  if (at <= 0) return false;
  // A qualified recipient ends at its own locative daughter, not at the
  // selected nominal's coding. Retain the actual lexical port; the native
  // locate-site equation must still combine both source-owned Sites.
  if (!unmeasured && timeEnd < 0 && (registeredElapsedStartEndAt(context, at) === action.span.end ||
      expectsAmount && affirmative() && boundedRecipientTimingSuffix(context, at, action.span.end))) return true;
  if (site.end === argumentEnd && timeEnd < 0 && affirmative()) {
    for (const location of selectedAnchoredSites(context, at)) {
      if (!(signTraits(location) & SIGN_TRAIT_BITS["site-location"])) continue;
      const last = location.synsem.valence.site?.range?.end;
      if (!unmeasured && expectsAmount && !rawSite && last !== undefined && last < action.span.end &&
          coordinatedRightSiteTokens(context, location.span.end)) return true;
      if (last === action.span.end || !unmeasured && last !== undefined && last < action.span.end &&
          (boundedRecipientTimingSuffix(context, location.span.end, action.span.end) ||
           completePendingWeekdaySuffix(context, last, action.span.end))) return true;
    }
  }
  if (timeEnd < 0) return false;
  if (!affirmative()) return false;
  // A complete occurrence bound can extend the authored covering range
  // without changing the local Site or the last selected Time argument.
  if (expectsAmount && pendingOccurrenceExtent(context, at, action.span.end,
    after => matchesOccurrenceRoute(context, after, action.span.end, target))) return true;
  // A selected Event may leave a course suffix outside its argument.
  // Retain this exact outstanding headed duration on the same Action;
  // the original timing and course daughters must still discharge it.
  const course = durationNominalAt(context.tokens, at, context.limit)?.synsem.valence.temporal?.durations;
  return !!(course?.length === 1 && course[0].kind === "duration" && course[0].relation === AdviceRelation.For &&
    course[0].sourceRange.end === action.span.end);
}

// A closed Calendar restriction is a typed adjunct, never a new dose.
function calendarExclusionSource(source: ScalarUnificationConstraint, position = false): ScalarUnificationConstraint {
  const key = source.key + (position ? "|position-exclusion" : "|calendar-exclusion");
  return { ...source, key, countFreeKey: key, calendarExclusion: position ? "position" : true };
}

function weekdayExclusionSource(source: ScalarUnificationConstraint, weekdayExclusion: "bare" | "marked"): ScalarUnificationConstraint {
  const key = source.key + "|weekday-exclusion:" + weekdayExclusion;
  return { ...source, key, countFreeKey: key, weekdayExclusion };
}

// This is a bounded, typed Calendar adjunct source. An unresolved
// lexical reading retains provenance only; it supplies no exclusion value.
function withAmountOwner(source: ScalarUnificationConstraint,
  owner: NonNullable<ScalarUnificationConstraint["amountOwner"]>): ScalarUnificationConstraint {
  const { start, end, site, siteHead, argument, measuredNominal, indicatedAmount, qualifiedWording, priorComplement } = owner;
  const key = source.key + "|amount-owner:" + start + ":" + end + ":" + Number(site) +
    ((measuredNominal || indicatedAmount) ? ":" + argument.start + ":" + argument.end + (indicatedAmount ? ":indicated-amount" : ":measured-nominal") : priorComplement ? ":prior-complement" : "") +
    (qualifiedWording ? ":qualified-wording:" + argument.start + ":" + argument.end + ":" + qualifiedWording.start + ":" + qualifiedWording.end : "") +
    (siteHead ? siteHeadKey(siteHead) : "");
  return { ...source, key, countFreeKey: key, amountOwner: owner };
}

function withAdministrationMeasure(source: ScalarUnificationConstraint, status: NonNullable<ScalarUnificationConstraint["administrationMeasure"]>): ScalarUnificationConstraint {
  const key = source.key + "|administration-measure:" + status;
  return { ...source, key, countFreeKey: key, administrationMeasure: status };
}

function measuredCalendarRecipient(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return value.kind === "scalar-unification" && value.calendarHold === "closed" &&
    !!value.signedNegative && value.measuredProhibition === (ProhibitionSlot.Head | ProhibitionSlot.Time) &&
    value.members === 1 && signedConjunct(value);
}

function guardedCalendarRecipient(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return value.kind === "guarded-scalar" && value.calendarHold === "closed" &&
    value.directiveScope === "postposed" && value.signedNegative === true && value.members === 1;
}

/** A closed authored Site and positioned Time can remain on one
 * Method without licensing a missing Amount in the following advice. */
function undosedTimedSiteHost(value: ScalarUnificationConstraint): boolean {
  return positiveAdministrationRecipient(value) && !!value.positionedTime && value.schedule && !value.prn &&
    (value.traits & (SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marked)) === SIGN_TRAIT_BITS.site;
}

function boundedRecurrenceBody(source: ScalarUnificationConstraint): boolean {
  const measured = SIGN_TRAIT_BITS["administration-head"] | SIGN_TRAIT_BITS.dose;
  return source.members === 1 && source.scopeOwner && source.pendingStart === undefined &&
    source.pendingEnd === undefined && !source.signedNegative && !source.preparationBinding &&
    (source.traits & measured) === measured;
}

function boundedRecurrenceSource(source: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = source.key + "|bounded-recurrence";
  return { ...source, key, countFreeKey: key, boundedRecurrence: true };
}

function calendarDaySource(source: ScalarUnificationConstraint, day: "nominal" | "governed" | "delimited"): ScalarUnificationConstraint {
  const key = source.key + "|calendar-day:" + day;
  return { ...source, key, countFreeKey: key, calendarDay: day };
}

function positionedCalendarSource(source: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = source.key + "|positioned-time";
  return { ...source, key, countFreeKey: key, positionedTime: true };
}

export function localCalendarExclusion(calendar: HpsgSynsem["cont"]["clinicalAdjunct"]): boolean {
  if (!calendar || calendar.localRanges.length !== 1 || calendar.evidence.length !== 1) return false;
  const evidence = calendar.evidence[0];
  if (calendar.unresolved)
    return evidence.kind === "unresolved" && evidence.rule === "hpsg.lex.clinical.calendar-exclusion.unresolved" &&
      onlyProcedureFields(calendar, ["unresolved", "localRanges", "evidence"]);
  if (calendar.excludedPosition) {
    const { range } = calendar.excludedPosition, local = calendar.localRanges[0];
    return evidence.kind === "calendar-exclusion" && range.start === local.start && range.end === local.end &&
      onlyProcedureFields(calendar, ["excludedPosition", "localRanges", "evidence"]);
  }
  return !!(calendar.excludedDates?.length || calendar.excludedWeekdays?.length) &&
    onlyProcedureFields(calendar, ["excludedDates", "excludedWeekdays", "localRanges", "evidence"]) &&
    evidence.kind === "calendar-exclusion";
}

/** The pending Time reads the originally addressed registered nominal,
 * not a comma-separated encoding on the public AdviceArgument. */
function pendingRegisteredWeekday(argument: AdviceFrame["args"][number], context?: HpsgClauseContext): boolean {
  if (argument.role !== AdviceArgumentRole.Time) return false;
  if (argument.normalized) return isWeekdayTimeArgument(argument);
  if (!context || argument.relation !== AdviceRelation.On || !argument.span) return false;
  const { start, end } = argument.span, tokens = context.tokens;
  let low = 0, high = context.limit;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (tokens[middle].sourceStart < start) low = middle + 1;
    else high = middle;
  }
  if (tokens[low]?.sourceStart !== start) return false;
  const selected = weekdayNominalAt(context, low);
  return !!selected && !selected.alternative && selected.dayOfWeek.length > 1 &&
    tokens[selected.end - 1].sourceEnd === end;
}

/** A pending measured Time can be followed by one complete local Day
 * nominal. An arbitrary wider Action extent supplies no such evidence. */
function completePendingWeekdaySuffix(context: HpsgClauseContext, start: number, end: number): boolean {
  const before = exactSourceTokenIndex(context.tokens, "ends", start);
  const last = exactSourceTokenIndex(context.tokens, "ends", end);
  if (before < 0 || last <= before) return false;
  return closedWeekdayPositionTail(context, before + 1, last + 1);
}

function trailingOccurrenceAfterTime(context: HpsgClauseContext, timeEnd: number, actionEnd: number): boolean {
  const at = exactSourceTokenIndex(context.tokens, "ends", timeEnd);
  return at >= 0 && pendingOccurrenceExtent(context, at + 1, actionEnd);
}


/** Do not register a free-standing elapsed offer where the local
 * lexical owner actually asks for a cadence or a compound procedure. */
function hasSelectedElapsedOwner(context: HpsgClauseContext, point: NativeElapsedPoint): boolean {
  const frame = selectedActionValenceAt(context, point.range.start, point.range.end)?.frame;
  if (!frame || frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence ||
      frame.span.end !== point.range.end) return false;
  const head = exactSourceTokenIndex(context.tokens, "starts", frame.span.start);
  if (head < 0 || !context.clinicalCache.immediateSuccessors?.has(head)) return false;
  const repeat = frame.predicate.semanticClass === "repeat";
  if (repeat && (frame.args.length > 2 || frame.args.length === 2 &&
      frame.args[0].role !== AdviceArgumentRole.Amount)) return false;
  for (const argument of frame.args)
    if (isElapsedRepeatReference(argument) && elapsedPointSelects(point, argument)) return true;
  return false;
}

/** A closed measured-reference follow-up attaches its Amount to one dependent
 * Action. It may take a local clinical scope without becoming an executable
 * administration of its own. */
export function measuredFollowUpAction(sign: HpsgSign): AdviceFrame | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const dose = head.dose, actions = valence.instructionActions, directives = valence.instructionDirectives;
  const amounts = valence.instructionAmounts, references = valence.instructionReferences, binding = dose?.actionBinding;
  if (!dose || dose.attachmentClass !== "procedure" || head.method || head.route || head.schedule ||
      !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives", "instructionAmounts", "instructionReferences", "instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSelections"]) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      actions?.length !== 1 || directives?.length !== 1 || amounts?.length !== 1 || references?.length !== 1 ||
      amounts[0].dose !== dose || !binding?.argument) return;
  const action = actions[0], reference = references[0];
  if (!isMeasuredFollowUpAdministration(action) || action.predicate.semanticClass !== "administration" ||
      action.modality ||
      selectedActionOrigin(directives[0].frame) !== selectedActionOrigin(action) ||
      selectedActionOrigin(binding.frame) !== selectedActionOrigin(action) ||
      action.args.indexOf(binding.argument) < 0 ||
      selectedActionOrigin(reference.frame) !== selectedActionOrigin(action) ||
      reference.argument.quantity === undefined || !isFirstAdministrationReference(reference.argument) ||
      action.args.indexOf(reference.argument) < 0) return;
  // An instruction Event is local only when its row and arguments are the
  // ones selected on this original referenced Action, not a neighboring dose.
  const events = cont.eventSelections, rows = valence.instructions;
  if (events?.length || rows?.length) {
    if (events?.length !== 1 || rows?.length !== 1) return;
    const event = events[0];
    if (event.instruction !== rows[0] || !selectedMaterialEvent(event, action, true)) return;
  }
  return action;
}

const lastInteriorClauseBoundaries = new WeakMap<HpsgClauseContext["tokens"], number>();

function hasFollowingAuthoredClause(context: HpsgClauseContext | undefined, end: number): boolean {
  if (!context) return false;
  const { tokens } = context;
  let boundary = lastInteriorClauseBoundaries.get(tokens);
  if (boundary === undefined) {
    boundary = -1;
    for (let i = tokens.length - 2; i >= 0; i--) {
      const mark = tokens[i].original;
      if (mark === ";" || mark === "." || mark === ",") { boundary = i; break; }
    }
    lastInteriorClauseBoundaries.set(tokens, boundary);
  }
  return end <= boundary;
}

/** A unitless numeral inside the shared extent of the registered predicate
 * alternatives is not a free medication Amount. A real bound or dimensional
 * Amount keeps its own competing interpretation. */
export function ownsPredicateNumericOperand(sign: HpsgSign, context?: HpsgClauseContext): boolean {
  const end = context?.clinicalCache.lexicalPredicateEnd?.[sign.span.start];
  if (!end || sign.span.end > end) return false;
  const { head, valence } = sign.synsem, dose = head.dose;
  return !!dose && !dose.unit && !dose.actionBinding && !dose.clinicalQuantity &&
    !head.method && !valence.instructionActions?.length;
}

/** An amount and a fixed cardinality are original grammar daughters.
 * Keep the positive target open over their exact authored extent. Only
 * the quantity unifier can divide an amount with an actual period. */
function pendingAmountDivision(sign: HpsgSign, action: AdviceFrame, context: HpsgClauseContext): boolean {
  const boundary = sign.span.end;
  if (isPeriodAmount(sign.synsem))
    return periodDivisionClosesAction(context, boundary, action.span.end);
  if (sign.synsem.head.dose?.actionBinding && periodDivisionClosesAction(context, boundary, action.span.end) &&
      standaloneDivisionAmount(sign, action, context)) return true;
  for (const total of context.clinicalCache.quantityLookahead?.get(boundary) ?? [])
    if (isPeriodAmount(total.synsem) && periodDivisionClosesAction(context, total.span.end, action.span.end))
      return true;
  return false;
}

function periodDivisionClosesAction(context: HpsgClauseContext, boundary: number, end: number): boolean {
  if (selectedDivisionEnd(context, boundary, end)) return true;
  for (const route of context.clinicalCache.routeLookahead?.get(boundary) ?? [])
    if (route.synsem.head.route && selectedDivisionEnd(context, route.span.end, end)) return true;
  return false;
}

function selectedDivisionEnd(context: HpsgClauseContext, boundary: number, end: number): boolean {
  for (const count of context.clinicalCache.quantityLookahead?.get(boundary) ?? []) {
    const dose = count.synsem.head.dose;
    if (dose?.divisionCount === undefined || !dose.divisionInstruction) continue;
    const covered = count.tokens[count.tokens.length - 1]?.sourceEnd;
    if (covered === end) return true;
    for (const route of context.clinicalCache.routeLookahead?.get(count.span.end) ?? [])
      if (route.synsem.head.route && route.tokens[route.tokens.length - 1]?.sourceEnd === end) return true;
  }
  return false;
}

/** Without a period the fixed count remains an instruction. Require
 * the original bound Amount and the entire standalone Action so no
 * independent timing can be applied to the undivided total. */
function standaloneDivisionAmount(amount: HpsgSign, action: AdviceFrame, context: HpsgClauseContext): boolean {
  const { dose, schedule } = amount.synsem.head;
  const binding = dose?.actionBinding;
  if (!dose || !binding || binding.preparation || binding.administration || !dose.unit ||
      dose.defaulted || dose.clinicalQuantity || dose.unresolvedAmount || dose.divisionCount ||
      dose.attachmentClass === "procedure" || dose.value === undefined && !dose.range ||
      schedule || (amount.span.start > 0 && !afterSentenceBoundary(context, amount.span.start)) || action.polarity || action.modality ||
      selectedActionOrigin(binding.frame) !== selectedActionOrigin(action)) return false;
  // An exact period following the complete division belongs to the amount
  // iff the unifier can select that single period, not an independent count.
  if (action.args.some(a => a.role === AdviceArgumentRole.Time)) return false;
  const next = exactSourceTokenIndex(context.tokens, "ends", action.span.end) + 1;
  if (!next) return false;
  const endsMember = (at: number) => at === context.limit || afterSentenceBoundary(context, at + 1);
  if (endsMember(next)) return true;
  const cadence = cadenceBoundaryNominalAt(context, next);
  return !!cadence && endsMember(cadence.end) && !cadence.unresolved && cadence.eventStart === undefined &&
    !!cadence.schedule.periodUnit && (cadence.schedule.frequency ?? 1) === 1 &&
    cadence.schedule.frequencyMax === undefined && cadence.schedule.periodMax === undefined;
}

function isPeriodAmount(synsem: HpsgSynsem): boolean {
  const { dose, schedule } = synsem.head;
  const quantity = dose?.clinicalQuantity;
  if (!dose || !quantity || quantity.status === "unsupported" || quantity.dividedDoseCount !== undefined) return false;
  return !!quantity.dailyTotal || quantity.representation === "dose" &&
    !!dose.unit && (dose.value !== undefined || dose.range !== undefined) &&
    schedule?.frequency === 1 && schedule?.period !== undefined && !!schedule.periodUnit;
}

/** A relative Clock is an argument, not a free scheduled instant. Its
 * registered construction supplies the whole authored span on the actual
 * Clock point; the receiving unifier retains that point and selects its owner. */
export function completeRelativeClockOperand(sign: HpsgSign): boolean {
  const { temporal } = sign.synsem.valence;
  if (!temporal || !onlyProcedureFields(temporal, ["clocks"]) || temporal.clocks?.length !== 1) return false;
  const clock = temporal.clocks[0];
  if (clock.owner || clock.selectedScope || clock.values.length !== 1 || clock.arguments?.length !== 1 ||
      clock.relation !== AdviceRelation.Before && clock.relation !== AdviceRelation.After) return false;
  const point = clock.arguments[0], range = clock.sourceRange;
  return point.role === AdviceArgumentRole.Time && point.relation === clock.relation &&
    !!(point.quantity || point.authoredPhrase) && point.normalized === clock.values[0] &&
    point.span?.start === range.start && point.span.end === range.end &&
    range.start === sign.tokens[0].sourceStart && range.end === sign.tokens[sign.tokens.length - 1].sourceEnd;
}

function withClockChoiceEdge(state: ScalarUnificationConstraint, port: "open" | "closed", link?: TextRange): ScalarUnificationConstraint {
  const suffix = "|clock-choice:" + port + (link ? ":" + link.start + ":" + link.end : "");
  return { ...state, clockChoiceOperand: port, clockChoiceLink: link, key: state.key + suffix, countFreeKey: state.countFreeKey + suffix };
}

function clockSourceRole(source: ScalarUnificationConstraint, role: NonNullable<ScalarUnificationConstraint["displacedClock"]>) {
  const key = source.key + "|clock:" + role;
  return { ...source, displacedClock: role, key, countFreeKey: key };
}

function withPrefixedClockBoundary(value: ScalarUnificationConstraint, boundary: ProcedureSequenceMarkerConstraint): ScalarUnificationConstraint {
  const suffix = "|prefixed-clock-boundary:" + boundary.key;
  return { ...value, prefixedClockBoundary: boundary, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

function directionalGroupValue(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const suffix = "|directional-clock-group";
  return { ...value, clockArgumentGroup: true, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

function selectedObjectClockRecipient(sign: HpsgSign, options?: ParseOptions): ScalarUnificationConstraint | undefined {
  if (sign.type !== "head-complement-phrase") return;
  const { head, valence, cont, nonlocal } = sign.synsem;
  const action = valence.instructionActions?.[0], object = action?.args[0], directive = valence.instructionDirectives?.[0];
  if (!action || !object?.span || action.polarity || action.modality || action.force !== AdviceForce.Sequence ||
      action.args.length !== 1 || object.role !== AdviceArgumentRole.Object || object.quantity ||
      object.relation || object.medicationReferenceI18n || object.administrationSiteReference ||
      valence.instructionActions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      directive?.frame !== action || !selectedDirectiveClosure(sign).closed ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      action.span.start !== sign.tokens[0]?.sourceStart || directive.head.end > object.span.start ||
      object.span.end !== action.span.end || action.span.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd) return;
  const def = frameActionDefinition(action, options);
  if (!def?.procedural || def.argumentParser !== "object-time" || def.primaryAdministrationHead || def.administrationMethod) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const value = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, false, sign.tokens.length, false);
  return withObjectClockRecipient(value, "open");
}

function withObjectClockRecipient(value: ScalarUnificationConstraint,
  stage: NonNullable<ScalarUnificationConstraint["objectClockRecipient"]>): ScalarUnificationConstraint {
  const suffix = "|object-clock-recipient:" + stage;
  return { ...value, objectClockRecipient: stage, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

/** Observe only the original temporal nominal and its explicitly registered
 * connector. Whether it becomes a procedure argument is settled by unification. */
function observedClockPoint(sign: HpsgSign): "point" | "argument" | undefined {
  const { head, valence, cont } = sign.synsem;
  const clocks = valence.temporal?.clocks, schedule = head.schedule;
  const temporal = valence.temporal;
  if (!schedule?.timeOfDay?.length || !onlyProcedureFields(schedule, ["timeOfDay", "sourceRanges", "attachmentClass"]) ||
      !temporal || !clocks?.length || cont.coordinationMarker || head.dose || head.method ||
      valence.site || valence.prn || valence.instructionActions?.length) return;
  if (schedule.timeOfDay.length > 1) {
    // A registered lexical list is one source operand, not distinct
    // scheduling offers. Only its original, wholly conjunctive times qualify.
    if (!temporal.coordinationRanges?.length) return;
    const positions = unboundConjunctiveClockPositions(sign.synsem);
    if (positions?.[0].sourceRange.start === sign.tokens[0].sourceStart &&
        positions[positions.length - 1].sourceRange.end === sign.tokens[sign.tokens.length - 1].sourceEnd) return "point";
    return;
  }
  if (!onlyProcedureFields(temporal, ["clocks"]) || clocks.length !== 1) return;
  const clock = clocks[0], arg = clock.arguments?.[0];
  if (clock.owner || clock.selectedScope === "procedure" || clock.values.length !== 1 || clock.values[0] !== schedule.timeOfDay[0] ||
      clock.sourceRange.start !== sign.tokens[0].sourceStart || clock.sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !arg || clock.arguments?.length !== 1 || arg.role !== AdviceArgumentRole.Time || arg.normalized !== clock.values[0]) return;
  if (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After) return "argument";
  if (!clock.relation) return "point";
}

function continuedClockRole(left: ScalarUnificationConstraint, right: ScalarUnificationConstraint, result: ScalarUnificationConstraint) {
  if (result.members || left.members || right.members) return;
  const a = left.displacedClock, b = right.displacedClock;
  if (result.type === "head-marker-phrase") {
    const point = a === "link" ? b : b === "link" ? a : undefined;
    if (point === "point" || point === "argument") return point === "argument" ? "open-argument" : "open-point";
  } else if (result.type === "clause-sign") {
    const open = a === "open-argument" || a === "open-point" ? a : b;
    const point = a === open ? b : a;
    if ((open === "open-argument" || open === "open-point") && (point === "argument" || point === "point"))
      return open === "open-argument" || point === "argument" ? "argument" : "point";
  }
}

/** A selected qualitative direction with its own governed product can
 * be an administration without a numeric Amount, Site or Clock. */
export function hasSelectedQualifiedProduct(s: HpsgSynsem): boolean {
  const direction = s.valence.patientInstruction, owner = direction?.selectedBy, source = direction?.sourceRange;
  const material = s.head.route?.productFormKey && s.head.route.sourceRange;
  const action = s.valence.instructionActions?.[0], method = s.head.method;
  if (!source || !owner || !material || !action || !method || s.valence.instructionActions!.length !== 1 ||
      action.span.start !== owner.start || action.span.end !== owner.end || !selectedActionOwnsMethod(action, method)) return false;
  const manner = localDeclaredArgumentAt(action, source.start);
  if (!manner || manner.role !== AdviceArgumentRole.Manner || manner.span?.end !== source.end) return false;
  for (const argument of action.args)
    if (argument.role === AdviceArgumentRole.Material && !argument.relation &&
        argument.span?.start === material.start && argument.span.end === material.end) return true;
  return false;
}

/** Qualified Material and its patient wording originate on one selected
 * Action. Keep that original occurrence; no Amount or new Action is created. */
export function qualifiedMaterialManner(sign: HpsgSign, context?: HpsgClauseContext): LocalArgumentPort | undefined {
  const { head, valence } = sign.synsem, instruction = valence.patientInstruction;
  const owner = instruction?.selectedBy, source = instruction?.sourceRange, product = head.route?.sourceRange;
  if (!context || !owner || !source || !product || !head.route?.productFormKey) return;
  const action = valence.instructionActions?.[0];
  if (action) return hasSelectedQualifiedProduct(sign.synsem)
    ? { mode: "attached", role: AdviceArgumentRole.Manner, owner, argument: source } : undefined;
  if (source.start !== sign.tokens[0].sourceStart || product.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  for (const argument of actionArgumentsAt(context, product.start)) {
    if (argument.role !== AdviceArgumentRole.Material || argument.relation || argument.span?.end !== product.end) continue;
    const original = soleActionArgumentOwner(context, argument);
    if (original?.span.start === owner.start && original.span.end === owner.end)
      return { mode: "operand", role: AdviceArgumentRole.Manner, owner, argument: source };
  }
}

/** A Manner can intervene between the selected Method and its Site.
 * Both arguments belong to the same original Action. */
export function mannerBeforeSelectedSite(owner: AdviceFrame, site?: TextRange): AdviceArgument | undefined {
  if (owner.args.length !== 2 && owner.args.length !== 3) return;
  const initial = owner.args[0], product = measuredParticipantRole(initial.role) && !initial.relation && !initial.quantity;
  if (product && (owner.args.length !== 3 || !initial.span ||
      owner.args[1].role !== AdviceArgumentRole.Manner || !owner.args[1].span ||
      initial.span.end > owner.args[1].span.start)) return;
  const first = owner.args[product ? 1 : 0], second = owner.args[product ? 2 : 1], time = product ? undefined : owner.args[2];
  const manner = first.role === AdviceArgumentRole.Manner ? first : second;
  const recipient = manner === first ? second : first;
  if (manner.role !== AdviceArgumentRole.Manner || !manner.span ||
      recipient.role !== AdviceArgumentRole.Site || !recipient.span ||
      (time ? time.role !== AdviceArgumentRole.Time || !time.span || time.span.end !== owner.span.end ||
        recipient.span.end > time.span.start : recipient.span.end !== owner.span.end) ||
      manner.span.end > recipient.span.start ||
      site && (recipient.span.start !== site.start || recipient.span.end !== site.end)) return;
  return manner;
}

/** The original unmeasured Method owns its Manner and a provisional
 * opaque Object. Only an Event containing this exact nominal can
 * replace the Object with its full governed Activity. */
export function governedOpaqueArgument(frame: AdviceFrame, slot: AdviceArgumentRole.Manner | AdviceArgumentRole.Amount): TextRange | undefined {
  if (frame.args.length !== 2 || frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality) return;
  const first = frame.args[0], head = first.role === slot ? first : frame.args[1];
  const tail = first === head ? frame.args[1] : first;
  if (head.role === slot && head.span && tail.role === AdviceArgumentRole.Object &&
      tail.relation === AdviceRelation.Without && !tail.coding && !tail.codings?.length && !tail.conceptId &&
      !tail.quantity && tail.span && tail.span.start >= head.span.end && tail.span.end === frame.span.end) return tail.span;
}

/** A registered Method can select a Manner without a Dose. Its exact
 * daughter discharges that argument and leaves any Site and Time open. */
function unmeasuredMethodMannerPort(sign: HpsgSign, context?: HpsgClauseContext): LocalArgumentPort | undefined {
  const {head, valence} = sign.synsem, method = head.method;
  const actions = valence.instructionActions;
  if (head.dose || head.schedule || method?.headClass !== "administration" ||
      !method.procedureHead && (!method.verb || method.doseReference) || !method.sourceRange || actions?.length !== 1) return;
  const frame = actions[0], first = frame.args[0], governedObject = governedOpaqueArgument(frame, AdviceArgumentRole.Manner);
  // The registered Method and its own Product occupy one nominal
  // port. A named direct Object or a coded Material must already
  // cover that selected source; raw words cannot satisfy the port.
  const routeProduct = head.route?.productFormKey;
  const material = first?.role === AdviceArgumentRole.Material && first.conceptId && first.span &&
    method.sourceRange.end <= first.span.start;
  const openProduct = material && !routeProduct && method.sourceRange.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
    context?.tokens[sign.span.end]?.sourceStart === first.span!.start;
  const typedProduct = material && first.conceptId === routeProduct &&
    (sign.tokens[sign.tokens.length - 1].sourceEnd === first.span?.end ||
      sign.tokens[sign.tokens.length - 1].sourceEnd === frame.args[1]?.span?.end);
  const compound = method.productFormKey && method.lexicalHeadLength && method.lexicalHeadLength > 1 &&
    first?.role === AdviceArgumentRole.Object && first.span &&
    method.sourceRange.start < first.span.start && method.sourceRange.end === first.span.end;
  const manner = frame.args[1], mannerSpan = manner?.span;
  let named = !!((compound || typedProduct || openProduct) && first.span && !first.relation && !first.quantity &&
    manner?.role === AdviceArgumentRole.Manner && mannerSpan && first.span.end <= mannerSpan.start);
  for (let i = 2; named && i < frame.args.length; i++) {
    const argument = frame.args[i];
    named = !!(argument.span && argument.span.start >= mannerSpan!.end &&
      (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Time ||
        argument.role === AdviceArgumentRole.Duration));
  }
  if (named && context) {
    // An unowned suffix may still be a choice, a course endpoint or a
    // separate command. This receipt is only for the complete local
    // product wording, including its own selected Event or cadence.
    const ownerEnd = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", frame.span.end, sign.span.end);
    const cadenceEnd = frame.args.length === 2 && ownerEnd < context.limit
      ? closedCadenceNominalEnd(context, ownerEnd) : undefined;
    const end = cadenceEnd ?? ownerEnd;
    named = end >= context.limit || afterSentenceBoundary(context, end + 1);
  }
  const activity = named && frame.args.length === 3 ? frame.args[2] : undefined;
  const identity = activity && directionalActivityIdentity(activity);
  const followingProductActivity = identity ? { end: activity!.span!.end, identity } : undefined;
  const arg = named ? manner : frame.args.length === 1 || governedObject ? first : mannerBeforeSelectedSite(frame);
  // An initial Method can close its selected Manner and Site before a
  // separator. A contiguous following cadence belongs to the application.
  if (arg && !named && !governedObject && frame.args.length > 1 && !sign.span.start) {
    if (!context) return;
    const end = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", frame.span.end, sign.span.end);
    if (end >= context.limit || context.tokens[end].kind !== LexKind.Separator) return;
  }
  const span = arg?.span;
  if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      !arg || !span || arg.role !== AdviceArgumentRole.Manner || frame.args.length === 1 && span.end !== frame.span.end ||
      frame.span.start !== method.sourceRange.start || method.sourceRange.end > span.start ||
      !selectedActionOwnsMethod(frame, method)) return;
  if (named && openProduct)
    return { mode: "available", role: arg.role, owner: frame.span, argument: span, followingProductActivity,
      afterProduct: { range: first.span!, concept: first.conceptId! } };
  const nominal = sign.selectedNominalDaughter;
  const previous = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (context?.tokens[sign.span.end]?.sourceStart === span.start &&
      ((named ? first.span!.end : method.sourceRange.end) === previous ||
        nominal && nominal === first && nominal.span?.end === previous))
    return { mode: "required", role: arg.role, owner: frame.span, argument: span, governedObject, followingProductActivity };
  const rows = valence.instructionManners;
  if (rows?.length === 1 && rows[0].argument === arg &&
      selectedActionOrigin(rows[0].frame) === selectedActionOrigin(frame) &&
      span.end === sign.tokens[sign.tokens.length - 1].sourceEnd)
    return { mode: "attached", role: arg.role, owner: frame.span, argument: span, governedObject, followingProductActivity };
}

function siteAmountHead(action: AdviceFrame): AdviceFrame | undefined {
  const origin = selectedActionOrigin(action);
  return intrinsicActionDirective(origin)?.head ? origin : undefined;
}

function siteHeadKey(origin: AdviceFrame): string {
  return "|site-head:" + origin.span.start + ":" + intrinsicActionDirective(origin)!.head.end;
}

function withPendingSiteHead(value: ScalarUnificationConstraint, origin: AdviceFrame,
  pendingSiteTime?: ScalarUnificationConstraint["pendingSiteTime"]): ScalarUnificationConstraint {
  let suffix = siteHeadKey(origin);
  if (pendingSiteTime) {
    const { site, time } = pendingSiteTime;
    suffix += "|ordered-site-time:" + site.span!.start + ":" + site.span!.end + ":" +
      time.span!.start + ":" + time.span!.end + ":" + literalPortKey(site.coding?.system) + literalPortKey(site.coding?.code) + literalPortKey(time.normalized);
    if (pendingSiteTime.positions) suffix += "|" + pendingSiteTime.positions.identity;
  }
  return { ...value, pendingSiteHead: origin, ...(pendingSiteTime ? { pendingSiteTime } : {}), key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

export function ownedCadenceCourseOperand(value: ScalarUnificationConstraint): boolean {
  return value.type === "clause-sign" && value.members === 0 && value.procedureCadence === "operand" &&
    value.localCalendarSlots === LocalProcedureCalendar.Course;
}

/** Only the current Utterance receiver sees the marked schedule as an
 * adjunct. It retains the original mother type and never becomes a bare
 * Schedule daughter for another UNIFY operation. */
export function markedScheduleObservation(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const c = sign.construction;
  if (sign.type !== "utterance-adjunct-phrase" || c?.kind !== "head-marker" || c.operation !== "scope" ||
      c.headSide !== "right" || c.leftType !== "connector-sign" ||
      c.rightType !== "schedule-sign" && c.rightType !== "event-complement-phrase" && c.rightType !== "clause-sign" || sign.warnings?.length ||
      sign.selectedScheduleDaughters?.length || sign.consumedTokenIndices.length !== sign.tokens.length ||
      sign.span.end - sign.span.start !== sign.tokens.length) return;
  const { head, valence, cont } = sign.synsem, schedule = head.schedule;
  if (!schedule || !onlyProcedureFields(head, ["schedule"]) || !onlyProcedureFields(valence, ["temporal"]) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSyntax", "eventSelections"]) ||
      schedule.attachmentClass === "procedure") return;
  if (c.rightType === "clause-sign") {
    const duration = procedureDurationRange(sign.synsem);
    const recurrence = duration && procedureRecurrence(sign.synsem, duration);
    if (!duration || !recurrence || recurrence.start !== sign.tokens[1]?.sourceStart ||
        duration.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
        !onlyProcedureFields(cont, ["clauseKind"])) return;
    return readScalarConstraint(sign, false, context, true);
  }
  if (schedule.sourceRanges?.length !== 1) return;
  const range = schedule.sourceRanges[0];
  if (range.start < sign.tokens[0].sourceEnd || range.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  const time = valence.temporal;
  if (!time) return;
  if (c.rightType === "event-complement-phrase") {
    // The selected Event is the marked daughter's actual Schedule. Keep
    // its original anchor and owner; no daypart or delimiter is re-read.
    const event = cont.eventSelections?.[0], anchor = time.eventAnchors?.[0];
    if (!event || cont.eventSelections?.length !== 1 || cont.eventSyntax?.kind !== "phrase" ||
        cont.eventSyntax.selection !== event || event.representation !== "schedule" ||
        event.owner || event.administration || event.condition || event.initialActivity ||
        event.timing?.schedule !== schedule || event.timing.anchors !== time.eventAnchors ||
        event.source.start !== range.start || event.source.end !== range.end || event.end !== sign.span.end ||
        time.eventAnchors?.length !== 1 || !anchor || anchor.owner || anchor.administration ||
        anchor.selectedScope || anchor.onset || schedule.when?.length !== 1 || schedule.when[0] !== anchor.event ||
        range.start !== anchor.sourceRange.start || range.end !== anchor.sourceRange.end) return;
  } else if (!onlyProcedureFields(cont, ["clauseKind"]) ||
      !(time.clocks?.length === 1 && !time.clocks[0].owner && !time.clocks[0].selectedScope &&
        schedule.timeOfDay?.length === 1 && time.clocks[0].values[0] === schedule.timeOfDay[0] ||
        time.independentCadence && time.recurrenceRanges?.length === 1 && schedule.period !== undefined ||
        time.durations?.length === 1 && time.durations[0].kind === "duration" && schedule.duration !== undefined)) return;
  return readScalarConstraint(sign, false, context, true);
}

/** A finite Method with its own Site can finish at an expressly authored
 * Route after that Site. Observe the registered Route, not the verb's hint. */
function explicitProcedureNominalRoute(sign: HpsgSign, context?: HpsgClauseContext):
  ScalarUnificationConstraint["explicitProcedureNominalRoute"] {
  const { head, valence } = sign.synsem;
  const method = head.method, action = valence.instructionActions?.[0], site = action?.args[0];
  if (!context || head.dose || head.schedule || !method?.procedureHead || method.headClass !== "administration" ||
      method.doseReference || method.requiresPreparation || !action || !selectedActionOwnsMethod(action, method) ||
      action.force !== AdviceForce.Sequence || action.polarity || action.modality || valence.instructionActions?.length !== 1 ||
      action.args.length !== 1 || site?.role !== AdviceArgumentRole.Site || !site.coding?.code ||
      !site.span || site.span.end >= action.span.end || !frameActionDefinition(action, context.options)?.administrationMethod) return;
  const next = exactSourceTokenIndex(context.tokens, "ends", site.span.end) + 1;
  if (!next || next >= context.limit) return;
  let explicit: ScalarUnificationConstraint["explicitProcedureNominalRoute"];
  for (const sign of context.clinicalCache.routeLookahead?.get(next) ?? []) {
    const route = sign.synsem.head.route;
    if (sign.type !== "route-sign" || sign.span.start !== next || sign.warnings?.length || !route?.sourceRange ||
        route.sourceRange.end !== action.span.end || route.sourceRange.start !== context.tokens[next].sourceStart ||
        route.sourceRange.start < site.span.end || !route.code || route.productFormKey) continue;
    if (explicit && explicit.code !== route.code) return;
    explicit = { owner: selectedActionOrigin(action), site: site.span, route: route.sourceRange, code: route.code };
  }
  return explicit;
}

function withExplicitProcedureNominalRoute(value: ScalarUnificationConstraint,
  route: NonNullable<ScalarUnificationConstraint["explicitProcedureNominalRoute"]>): ScalarUnificationConstraint {
  const suffix = "|own-procedure-route:" + route.site.start + ":" + route.site.end + ":" + route.route.start + ":" + route.route.end + ":" + route.code;
  return { ...value, explicitProcedureNominalRoute: route, selectedMethodNominal: true,
    key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

type ApplicationProductPort = NonNullable<ScalarUnificationConstraint["applicationProduct"]>;

/** The qualified Object and registered Product route agree at one
 * original complement. An opaque application has no such witness. */
function applicationProductPort(sign: HpsgSign, context?: HpsgClauseContext): ApplicationProductPort | undefined {
  const { head, valence } = sign.synsem, method = head.method;
  if (head.dose || valence.site || sign.warnings?.length) return;
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const frame = valence.instructionActions?.[0], route = head.route, source = route?.sourceRange;
  if (!frame && !method && sign.type === "phrase-sign" && route?.productFormKey &&
      source && start < source.start && source.end === end)
    return { state: "product", object: { start, end }, route: source, code: route.code };
  const object = frame?.args[0];
  if (!frame || valence.instructionActions?.length !== 1 || !method?.applicationVerb ||
      method.headClass !== "administration" || method.doseReference || method.requiresPreparation ||
      frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence ||
      !selectedActionOwnsMethod(frame, method) || frame.span.start !== start ||
      frame.args.length !== 1 || object?.role !== AdviceArgumentRole.Object ||
      object.quantity || object.relation || object.medicationReferenceI18n ||
      !object.span || object.span.start >= object.span.end || frame.span.end !== object.span.end) return;
  if (route?.productFormKey && source && route.attachmentClass !== "procedure" &&
      object.span.start < source.start && source.end === object.span.end && source.end <= end)
    return { state: "bound", object: object.span, route: source, code: route.code };
  if (sign.type !== "method-sign" || head.schedule || route || !context ||
      context.tokens[sign.span.end]?.sourceStart !== object.span.start) return;
  return { state: "owner", object: object.span };
}

function withApplicationProduct(value: ScalarUnificationConstraint, port: ApplicationProductPort): ScalarUnificationConstraint {
  const key = value.key + "|application-product:" + port.state + ":" + port.object.start + ":" + port.object.end +
    (port.state === "owner" ? "" : ":" + port.route.start + ":" + literalPortKey(port.code));
  return { ...value, applicationProduct: port, key, countFreeKey: key };
}

/** A standalone or phased Method can take its own cadence. In a separate
 * sentence the procedure owns that cadence unless a Clock extends it. */
function selectedMethodNominal(sign: HpsgSign, context?: HpsgClauseContext): boolean {
  const { head, valence } = sign.synsem;
  if (!context || sign.type !== "method-sign" || head.method?.requiresPreparation ||
      head.method?.doseReference || head.dose || head.schedule || valence.instructionActions?.length !== 1) return false;
  const owner = valence.instructionActions[0], [nominal, time] = owner.args;
  if (!nominal?.span || owner.args.length > 2 || owner.force !== AdviceForce.Sequence ||
      selectedActionDoseArgument(owner) || nominal.quantity || nominal.relation ||
      nominal.span.start < sign.tokens[sign.tokens.length - 1].sourceEnd ||
      nominal.role !== AdviceArgumentRole.Site && nominal.role !== AdviceArgumentRole.Material) return false;
  if (!time) {
    if (!head.method?.procedureHead || nominal.role !== AdviceArgumentRole.Site || nominal.span.end !== owner.span.end) return false;
    const next = exactSourceTokenIndex(context.tokens, "ends", nominal.span.end) + 1;
    if (next <= 0 || next >= context.limit) return false;
    const at = closedCadenceNominalEnd(context, next);
    if (at === undefined) return false;
    if (!afterSentenceBoundary(context, sign.span.start) &&
        !(at + 1 < context.limit && afterSentenceBoundary(context, at + 1))) return true;
    return at < context.limit && governedClocksAt(context, at).some(clock =>
      clock.span.start === at && !clock.warnings?.length && !!clock.synsem.head.schedule?.timeOfDay?.length);
  }
  if (time.role !== AdviceArgumentRole.Time || time.relation !== AdviceRelation.On || !time.span ||
      time.span.start < nominal.span.end || time.span.end !== owner.span.end) return false;
  const first = exactSourceTokenIndex(context.tokens, "starts", time.span.start);
  return first >= 0 && context.tokens[first].sourceEnd < time.span.end;
}

/** The Action binding a measured scalar owns on this sign. A clause sign
 * composed without its governing Method retains the lexical binding that
 * lets the Method and Amount unify; that external binding is not a local
 * observation once the clause already carries its own Time or Event. */
export function localScalarActionBinding(sign: HpsgSign) {
  const binding = sign.synsem.head.dose?.actionBinding;
  if (!binding) return undefined;
  const { head, valence, cont } = sign.synsem;
  if (valence.instructionActions?.length || valence.instructionDirectives?.length ||
      valence.instructionWithholding?.length || valence.instructionConditionAntecedents?.length ||
      valence.instructionCoordinations?.length) return binding;
  if (binding.frame.span.start >= sign.tokens[0].sourceStart) return binding;
  return !head.schedule && !cont.eventSelections?.length ? binding : undefined;
}

/** The same measured Action owns this Amount before its actual registered
 * indication. Only the original adjunct may close the outstanding source. */
function measuredPurposeArgument(context: HpsgClauseContext | undefined, action: AdviceFrame) {
  if (!context || action.polarity || action.modality || action.force !== AdviceForce.Sequence || action.args.length !== 2) return;
  const [first, second] = action.args, amount = first.role === AdviceArgumentRole.Amount ? first : second;
  const reason = amount === first ? second : first;
  if (amount.role !== AdviceArgumentRole.Amount || !amount.quantity?.unit || !amount.span ||
      reason.role !== AdviceArgumentRole.Object || reason.relation !== AdviceRelation.For || !reason.span ||
      reason.span.end !== action.span.end || amount.span.end >= reason.span.start) return;
  const stop = exactSourceTokenIndex(context.tokens, "ends", amount.span.end);
  if (stop < 0 || context.tokens[stop + 2]?.sourceStart !== reason.span.start ||
      resolveActionRelationSurface(normalizeTokenLower(context.tokens[stop + 1])) !== AdviceRelation.For) return;
  const declared = resolveMedicationInstructionConcept(reason.text, context.options);
  if (declared && declared.role !== AdviceArgumentRole.Condition) return;
  return prnNominalOwnsOpaqueRange(context, stop + 1, reason.span) === reason.span.end ? amount : undefined;
}

function readScalarConstraint(sign: HpsgSign, guarded: boolean, context?: HpsgClauseContext,
  markedSchedule = false): ScalarUnificationConstraint | undefined {
  if (ownsPredicateNumericOperand(sign, context)) return;
  const { head, valence, cont, nonlocal } = sign.synsem;
  const markedAdjunctType = markedRepeatIndication(sign);
  const measuredFollowUp = measuredFollowUpAction(sign);
  if (!guarded && context && sign.type === "schedule-sign" &&
      !head.dose && !head.method && !head.route && !valence.site && !valence.prn &&
      !valence.instructionActions?.length && !cont.condition && !cont.coordinationMarker && !nonlocal) {
    const elapsedPoint = intrinsicElapsedPoint(sign.synsem);
    const repeat = elapsedPoint && context.clinicalCache.immediateSuccessors &&
      hasSelectedElapsedOwner(context, elapsedPoint);
    if (elapsedPoint) {
      const owned = scalarSourceOwned(sign);
      if (owned === undefined) return;
      const value = scalarConstraint(sign.type, signTraits(sign), false, true, false, false,
        cont.clauseKind, 0, owned, false, sign.tokens.length, false);
      const key = value.key + (repeat ? "|elapsed-point|" : "|fronted-elapsed|") + elapsedPoint.relation + "|" + elapsedPoint.measure.value +
        "|" + elapsedPoint.measure.unit + "|" + elapsedPoint.range.start + "|" + elapsedPoint.range.end + "|" + (elapsedPoint.timingReference ?? "");
      const elapsed = { ...value, ...(repeat ? { elapsedPoint } : { frontedElapsed: elapsedPoint }), key, countFreeKey: key };
      if (context.clinicalCache.immediateSuccessors &&
          (sign.span.end === context.limit || context.clinicalCache.repeatDaughters?.procedureAlternatives?.has(sign.span.end)) &&
          selectedActionElapsedComplement(sign)) {
        const local = key + "|procedure-elapsed";
        return { ...elapsed, proceduralElapsedComplement: true, key: local, countFreeKey: local };
      }
      return elapsed;
    }
    const period = head.schedule?.attachmentClass === "procedure" &&
      !valence.relativeInterval && !valence.temporal?.durations?.length &&
      valence.temporal?.constraints?.length === 1 && !valence.temporal.constraints[0].owner &&
      !!valence.temporal.constraints[0].argument &&
      (valence.temporal.constraints[0].value.treatmentStartOffsetDays !== undefined ||
       !!valence.temporal.constraints[0].value.relativeAdministrationInterval) &&
      onlyProcedureFields(head.schedule, ["sourceRanges", "attachmentClass"])
      ? valence.temporal.constraints[0] : undefined;
    if (period) {
      const owned = scalarSourceOwned(sign);
      if (owned === undefined) return;
      const value = scalarConstraint(sign.type, signTraits(sign), false, true, false, false,
        cont.clauseKind, 0, owned, false, sign.tokens.length, false);
      const key = value.key + "|procedure-period|" + period.sourceRange.start + "|" + period.sourceRange.end;
      return { ...value, procedurePeriod: "open", key, countFreeKey: key };
    }
  }
  const calendarExclusion = localCalendarExclusion(cont.clinicalAdjunct);
  const clinical = guarded && !!head.dose && !!cont.clinicalAdjunct?.condition &&
    !cont.clinicalAdjunct.withholding && !cont.clinicalAdjunct.conditionTarget && !cont.clinicalAdjunct.unresolved;
  if (!guarded && head.method?.headClass === "procedure" && !head.method.doseReference &&
      !head.dose && !head.schedule && !valence.site && !valence.prn &&
      !valence.instructionCondition && !valence.instructionCoordinations?.length &&
      !cont.coordinationMarker && !cont.instructionRelationMarkers?.length &&
      (!nonlocal || onlyProcedureFields(nonlocal, [])) &&
      onlyProcedureFields(head, ["method", "route"]) &&
      onlyProcedureFields(valence, ["instructionActions", "instructionDirectives"]) &&
      onlyProcedureFields(cont, ["clauseKind"]) &&
      valence.instructionActions?.length === 1 && valence.instructionDirectives?.length === 1 &&
      selectedActionOrigin(valence.instructionDirectives[0].frame) === selectedActionOrigin(valence.instructionActions[0])) {
    const act = valence.instructionActions[0], obj = act.args[0], adjunct = act.args[1];
    const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
    // The local Object may be complete while the same finite head is still
    // waiting for its one Event daughter. Keep the authored endpoint open;
    // neither a shortened Event nor the next directive can satisfy it.
    const ownsPendingActivity = act.args.length === 2 && obj?.span?.end === end &&
      adjunct.role === AdviceArgumentRole.Activity && !!adjunct.span &&
      (adjunct.relation === AdviceRelation.Before || adjunct.relation === AdviceRelation.After) &&
      end <= adjunct.span.start && adjunct.span.start < adjunct.span.end && adjunct.span.end === act.span.end;
    if ((act.args.length === 1 || ownsPendingActivity) && selectedLexicalActionDefinition(act)?.procedural &&
        selectedActionAttachment(act, undefined, head.method) === "procedure" &&
        valence.instructionDirectives[0].activityForm !== "nonfinite" && act.force === AdviceForce.Sequence &&
        !act.polarity && !act.modality && obj?.role === AdviceArgumentRole.Object &&
        !!obj.span && !obj.relation && !obj.quantity && !obj.medicationReferenceI18n &&
        obj.span.end <= end && act.span.start === sign.tokens[0].sourceStart &&
        selectedActionOwnsMethod(act, head.method) && (ownsPendingActivity
          ? selectedDirectiveClosure(sign).heads.length === 1 : selectedDirectiveClosure(sign).closed)) {
      const owned = scalarSourceOwned(sign);
      if (owned !== undefined) {
        const value = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
          cont.clauseKind, 1, owned, true, sign.tokens.length, false);
        const closedProcedureObject = !ownsPendingActivity && obj.span.end === end ? obj.span : undefined;
        const key = value.key + "|procedure-anchor" + (closedProcedureObject
          ? ":object:" + closedProcedureObject.start + ":" + closedProcedureObject.end : "");
        return procedureAdjunctExtent({ ...value, localProcedureAnchor: true, closedProcedureObject, key, countFreeKey: key },
          ownsPendingActivity ? adjunct.span!.end : undefined);
      }
    }
  }
  const activity = scalarActivityTime(sign.synsem);
  const unownedActivity = activity && !activity.owner && !activity.administration &&
    !head.method && !head.dose && !valence.instructionActions?.length;
  const localObject = closedLiteralActionObject(sign, context, true);
  const routeRange = head.route?.sourceRange, methodRange = head.method?.sourceRange;
  const objectRoute = !!(localObject && routeRange && methodRange && routeRange.start >= methodRange.start &&
    routeRange.end <= methodRange.end);
  const phase = civilPhaseIntervalDaughter(sign.synsem);
  const hasFrontedPhase = phase?.sourceRange.start === sign.tokens[0].sourceStart;
  const presentation = !guarded ? qualifiedMaterialManner(sign, context) : undefined;
  const mannerPort = presentation ?? (!guarded ? unmeasuredMethodMannerPort(sign, context) : undefined);
  // A lexical Manner alone is still an operand of its selected Method.
  // Leave it to selectedLocalArgumentOperand until that head is present.
  const mannerRow = sign.type === "instruction-sign" && valence.instructionManners?.[0];
  const selectedMannerOnly = mannerRow && !valence.instructionActions?.length &&
    (mannerRow.frame.args.length === 1 && mannerRow.frame.args[0] === mannerRow.argument ||
      mannerBeforeSelectedSite(mannerRow.frame) === mannerRow.argument) &&
    mannerRow.frame.span.start < sign.tokens[0].sourceStart;
  const unmeasuredManner = mannerPort?.mode === "attached" || !head.dose && !head.schedule &&
    !!valence.instructionManners?.length && !selectedMannerOnly &&
    !hasFollowingAuthoredClause(context, sign.span.end) &&
    valence.instructionManners.every(manner => manner.frame.predicate.semanticClass === "administration" &&
      manner.frame.args.every(argument => argument.role === AdviceArgumentRole.Manner ||
        argument.role === AdviceArgumentRole.Site));
  const mannerBinding = head.dose?.actionBinding;
  const mannerOwner = mannerBinding && (mannerBinding.administration ?? mannerBinding.frame);
  const measuredManner = !guarded && !!mannerOwner && !mannerBinding!.preparation &&
    !mannerOwner.polarity && !mannerOwner.modality && !!valence.instructionManners?.length &&
    valence.instructionManners.every(manner => selectedActionOrigin(manner.frame) === selectedActionOrigin(mannerOwner) &&
      manner.argument.role === AdviceArgumentRole.Manner && !!manner.argument.span &&
      manner.argument.span.start >= sign.tokens[0].sourceStart &&
      manner.argument.span.end <= sign.tokens[sign.tokens.length - 1].sourceEnd);
  // A directional Time on an unheaded Amount stays a bound on that
  // Amount. Its procedural scope excludes an exact due time; it is not
  // evidence of another Action. Require every supplied Clock to agree.
  const clocks = valence.temporal?.clocks;
  let measuredClockBounds = !!head.dose && !head.method && !valence.instructionActions?.length &&
    head.schedule?.attachmentClass === "procedure" && !!clocks?.length;
  if (measuredClockBounds) for (const clock of clocks!) {
    if (!unownedMeasuredClockBound(clock)) { measuredClockBounds = false; break; }
  }
  const measureDelimiter = !guarded && sign.type === "head-marker-phrase" &&
    (localAdministrationMeasureDelimiter(sign, true) ? "trailing-marker" :
      localAdministrationMeasureDelimiter(sign, false) ? "marked" : undefined);
  const binding = localScalarActionBinding(sign);
  const prepared = binding?.preparation ? scalarPreparationRecipient(sign.synsem) : undefined;
  const orderedPreparation = !!prepared && sign.type === "procedure-sequence-phrase" && !valence.instructionCoordinations?.length;
  const owned = scalarSourceOwned(sign, true);
  if (owned === undefined ||
      !onlyProcedureFields(head, ["method", "route", "dose", "schedule"]) ||
      !onlyProcedureFields(valence, guarded
        ? ["site", "prn", "temporal", "instructionActions", "instructionDirectives", "instructionAmounts", "instructionWithholding", "instructionCoordinations", "instructions", "instructionConditionAntecedents"]
      : ["site", "prn", "temporal", "instructionActions", "instructionDirectives", "instructionAmounts", "instructionWithholding", "instructionCoordinations", "instructions", ...(presentation ? ["patientInstruction"] : []), ...(unmeasuredManner || measuredManner ? ["instructionManners"] : []), ...(hasFrontedPhase || selectedElapsedStart(sign.synsem, "scalar") ? ["relativeInterval"] : []), ...(measuredFollowUp ? ["instructionReferences"] : [])]) ||
      !onlyProcedureFields(cont, guarded
        ? ["clauseKind", "coordinationMarker", "eventSyntax", "eventSelections", "scopeClosed", ...(clinical ? ["clinicalAdjunct"] : [])]
        : ["clauseKind", "coordinationMarker", "eventSyntax", "eventSelections", ...(measureDelimiter ? ["instructionRelationMarkers"] : []), ...(orderedPreparation ? ["instructionRelations"] : []), ...(calendarExclusion ? ["clinicalAdjunct"] : [])]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) ||
      head.dose?.attachmentClass === "procedure" && !measuredFollowUp || head.route?.attachmentClass === "procedure" && !objectRoute ||
      head.schedule?.attachmentClass === "procedure" && !unownedActivity && !measuredClockBounds ||
      valence.prn?.conditional ||
      sign.type === "utterance-adjunct-phrase" && !markedAdjunctType && !markedSchedule) return;
  const guards = valence.instructionConditionAntecedents;
  if (guarded) {
    if (!cont.scopeClosed || !clinical && !valence.prn?.enabled || !guards?.length) return;
    for (const guard of guards)
      if (!guard.predicate || guard.alternative || (clinical
        ? !guard.clinicalGuard || !guard.clinicalCondition
        : !guard.prnReading?.enabled || guard.clinicalGuard)) return;
  }
  const method = head.method, actions = valence.instructionActions, directives = valence.instructionDirectives;
  // selectedMethodScopePair promotes the procedural Method when its own
  // Action selects the Amount. Keep that original Method on the same
  // local owner through independent cadence and directional clocks.
  const localPreparation = !prepared && binding?.preparation === "amount" && !binding.administration &&
    (!method || method.procedureHead && method.headClass === "administration" &&
      selectedActionOwnsMethod(binding.frame, method)) &&
    actions?.length === 1 && actions[0] === binding.frame && directives?.length === 1 &&
    selectedActionOrigin(directives[0].frame) === selectedActionOrigin(actions[0]) &&
    actions[0].force === AdviceForce.Sequence && !actions[0].polarity && !actions[0].modality &&
    actions[0].args.indexOf(binding.argument) >= 0 && binding.argument.role === AdviceArgumentRole.Amount &&
    binding.argument.span && binding.argument.span.end <= sign.tokens[sign.tokens.length - 1].sourceEnd &&
    valence.instructionAmounts?.length === 1 && !valence.instructionCoordinations?.length;
  let openAmount: TextRange | undefined, requiredNote: ScalarUnificationConstraint["requiredMeasuredNote"];
  const openMethod = method && !localObject && !prepared && !binding && !mannerPort;
  const explicitMethodRoute = openMethod ? explicitProcedureNominalRoute(sign, context) : undefined;
  const nominal = openMethod && (explicitMethodRoute || selectedMethodNominal(sign, context));
  let expectsOwnAmount = openMethod && method.procedureHead && !nominal;
  const repeatedMethod = !guarded && openMethod && actions?.length === 1 && !actions[0].modality &&
    measuredRepeatMethod(actions[0], method, context?.options) &&
    actions[0].args.every(argument => argument.role !== AdviceArgumentRole.Amount);
  if (method && !localObject && (method.headClass !== "administration" ||
      expectsOwnAmount && !repeatedMethod && !lexicalMethodAmountOwner(sign, method, actions, context?.options))) return;
  let action: AdviceFrame | undefined;
  if (prepared) action = prepared;
  else if (localPreparation) action = binding!.frame;
  else if (actions?.length) {
    // The selected Method owns its arguments with or without modality.
    // Scope and finalization decide whether that reading is executable.
    if (actions.length !== 1 || (measuredFollowUp ? actions[0] !== measuredFollowUp : !method || !selectedActionOwnsMethod(actions[0], method)) ||
        directives?.length !== 1 || selectedActionOrigin(directives[0].frame) !== selectedActionOrigin(actions[0]) ||
        actions[0].polarity === AdvicePolarity.Negate || valence.instructionCoordinations?.length) return;
    action = actions[0];
  } else if (directives?.length || valence.instructionCoordinations?.length) return;
  const nextStart = context?.tokens[sign.span.end]?.sourceStart;
  const pendingLocalArgument = !guarded && binding && !binding.preparation && action && nextStart !== undefined &&
    selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)
    ? localDeclaredArgumentAt(action, nextStart) : undefined;
  if (pendingLocalArgument === false) return; // The original branch must refine the ambiguous argument before projecting it.
  const boundStyle = !guarded && binding && !binding.preparation && action && method &&
    selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)
    ? measuredSiteManner(action, binding.argument, AdviceRelation.To) : undefined;
  let requiresEventTail = false;
  let eventMeasure: BoundedEventMeasure | undefined;
  let pendingSiteTime = !guarded && context && (sign.type === "method-sign" ||
      sign.type === "head-complement-phrase" && valence.site && !head.schedule && action && action.args.length > 2) &&
    method?.headClass === "administration" && method.sourceRange && action && !head.dose
      ? authoredTimedSitePort(context, sign.span.end, action, method.sourceRange, method.applicationVerb, valence.site)
      : undefined;
  let pendingCourseResult: TextRange | undefined;
  let elapsedDemand: AdviceFrame["args"][number] | undefined;
  let pendingActivity: TextRange | undefined;
  let requiredUnresolvedPoint: TextRange | undefined;
  let selectedMethodTime: { identity: string; end: number } | undefined;
  // The installed lexical reader retains the positive owner's latent target.
  // A completed target needs no source completion and cannot select a clinical
  // withholding operation without negating this same administration Action.
  withholding: for (const hold of valence.instructionWithholding ?? []) {
    if (prepared || !action ||
        action.predicate.semanticClass !== "administration" &&
          (!method || method.headClass !== "administration" || method.procedureHead && !binding || method.doseReference) ||
        action.force === AdviceForce.Warning || action.force === AdviceForce.Caution ||
        !hold.requiresNegation || selectedActionOrigin(hold.frame) !== selectedActionOrigin(action)) return;
    // A latent recipient must not set allocation for multiple targets.
    // Keep a counted Site's original measured occurrence when the following
    // Amount is exactly the same authored argument on this Action's target.
    // The selected Site and Amount still discharge their own native ports.
    let countedEnd = Infinity;
    for (const argument of action.args) {
      if (argument.role !== AdviceArgumentRole.Site || (argument.administrationTargetCount ?? 1) === 1 ||
          argument.span?.end === action.span.end) continue;
      if (!argument.span) return;
      // A fused paired-distribution source still owes its own lexical
      // daughter and homograph resolution. Its Site cannot stand in for
      // an independently complete counted recipient in this equation.
      if (context) {
        const last = exactSourceTokenIndex(context.tokens, "ends", argument.span.end);
        if (last >= 0 && pairedDoseSiteMarker(context.tokens[last], argument.administrationTargetCount!)) return;
      }
      countedEnd = Math.min(countedEnd, argument.span.end);
    }
    if (countedEnd !== Infinity) {
      // The earliest recipient's following fields include every later
      // recipient's suffix. Check that original incidence only once.
      let measured = false;
      for (const later of action.args) {
        if (!later.span || later.span.start < countedEnd || later.role === AdviceArgumentRole.Time) continue;
        if (measured || later.role !== AdviceArgumentRole.Amount || later.relation ||
            !later.quantity?.unit || later.quantity !== hold.target.dose) return;
        measured = true;
      }
    }
    if (!hold.targetComplete) {
      // One measured Action may select several ordered Time arguments.
      // Its latent target stays open through the last selected endpoint.
      // The ordinary adjunct rule still owns coordination and agreement.
      const target = hold.targetSource, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
      if (!method || !target?.length || target[0].start !== action.span.start ||
          target[target.length - 1].end !== action.span.end || action.span.end <= end) return;
      if (!guarded && context && method.headClass === "administration" &&
          pendingAmountDivision(sign, action, context)) continue;
      // The unsigned Method's lexical withholding target is only latent.
      // Carry its original exposed Amount as a receiving requirement; it
      // cannot supply a prohibition or a completed dose on its own.
      const reasonAmount = !guarded && method.headClass === "administration" && !valence.site && !head.schedule &&
        !valence.prn && hold.target.dose ? measuredPurposeArgument(context, action) : undefined;
      if (reasonAmount?.span && reasonAmount.quantity === hold.target.dose &&
          (binding?.argument === reasonAmount && !binding.preparation && reasonAmount.span.end === end ||
            !head.dose && sign.type === "method-sign" && reasonAmount.span.start >= end)) {
        if (!head.dose) {
          openAmount = reasonAmount.span;
          expectsOwnAmount = true;
        }
        continue;
      }
      const qualified = !guarded && method.headClass === "administration" && !valence.site && !head.schedule &&
        !valence.prn && hold.target.dose && context?.clinicalCache.measuredWordingArguments ? selectedActionDoseArgument(action) : undefined;
      const wording = qualified && context?.clinicalCache.measuredWordingArguments?.get(qualified);
      if (qualified?.span && wording && hold.requiresNegation && !method.procedureHead && !action.polarity &&
          (binding?.argument === qualified && !binding.preparation && qualified.span.end === end ||
           !head.dose && sign.type === "method-sign" && qualified.span.start >= end)) {
        if (!head.dose) { openAmount = qualified.span; expectsOwnAmount = true; }
        else requiredNote = { amount: qualified.span, note: wording };
        continue;
      }
      const soleAmount = context?.clinicalCache.measuredAmountNominals && action.args.length === 1 ? action.args[0] : undefined;
      if (!guarded && (sign.type === "method-sign" && !head.dose ||
          sign.type === "head-complement-phrase" && method.durationValence &&
          unboundAdministrationFlow(head.dose)) && method.headClass === "administration" && !valence.site && !action.polarity && soleAmount?.role === AdviceArgumentRole.Amount &&
          !!soleAmount.quantity && soleAmount.quantity === hold.target.dose && !soleAmount.relation &&
          soleAmount.span && soleAmount.span.start >= end && soleAmount.span.end <= action.span.end &&
          context?.clinicalCache.measuredAmountNominals?.has(soleAmount)) {
        openAmount = soleAmount.span;
        expectsOwnAmount = true;
        continue;
      }
      if (!guarded && context && method.sourceRange && !valence.site &&
          !selectedMeasuredClockSite(context, sign, action, method.sourceRange, hold.target).next().done) continue;
      const expectsPendingTime = !!(hold.target.when?.length || hold.target.timeOfDay?.length ||
        hold.target.clockRanges?.length) || !!hold.target.dose && action.args.some(argument =>
        argument.span && argument.span.end > end && pendingRegisteredWeekday(argument, context));
      if (pendingMeasuredCourse(action, end, !!head.dose?.actionBinding, !!hold.target.dose,
          expectsPendingTime,
          !!(head.schedule?.duration || head.schedule?.administrationDuration || head.schedule?.administrationDurationRange),
          !!method.durationValence, !!hold.target.site, !guarded && !action.polarity ? context : undefined)) continue;
      let groupedRecipient = !!hold.target.members?.length;
      for (const member of hold.target.members ?? []) {
        if (!member.site) { groupedRecipient = false; break; }
      }
      if (pendingSiteTime) continue;
      if (boundStyle && hold.target.site && hold.target.dose && binding &&
          binding.argument.span!.end <= end &&
          (boundStyle.site.span.start >= end || boundStyle.manner.span.start >= end)) continue;
      if (hold.target.site || groupedRecipient) {
        const selected = pendingSelectedSite(action, end, !!head.dose?.actionBinding, !!hold.target.dose,
          hold.target, context, method.sourceRange);
        if (selected) {
          if (typeof selected !== "boolean") pendingSiteTime = selected;
          continue;
        }
      }
      if (!head.dose && (method.durationValence && !hold.target.dose && !action.args.length ||
          pendingDimensionalArgument(sign, context, action, end, hold.target.dose, !guarded))) continue;
      if (!guarded && context && binding && !binding.preparation && hold.target.dose &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) {
        const compound = compoundEventDemand(context, sign.span.end, action, end);
        if (compound) {
          eventMeasure = compound;
          continue;
        }
        const amount = binding.argument.span;
        if (amount && amount.end < end && !cont.eventSelections?.length) {
          const amountLast = exactSourceTokenIndex(context.tokens, "ends", amount.end);
          const opener = amountLast + 1;
          if (amountLast >= sign.span.start && opener < sign.span.end) {
            const unfinished = compoundEventDemand(context, opener, action, amount.end);
            // A lexical prefix may already contain the measure. That
            // prefix still owes the exact compound Event, so a bare
            // anchor cannot close its original timing in another phase.
            if (unfinished?.compoundEventEnd && unfinished.end === end && unfinished.compoundEventEnd > end) {
              eventMeasure = unfinished;
              continue;
            }
          }
        }
      }
      let pending: AdviceFrame["args"][number] | undefined;
      let pendingIndex = -1;
      const selectedAmount = !guarded && !head.dose && hold.target.dose
        ? selectedActionDoseArgument(action) : undefined;
      let pendingWeekdays = true;
      let pendingMealState = false;
      for (let i = 0; i < action.args.length; i++) {
        const argument = action.args[i], span = argument.span;
        if (!span || span.end <= end || argument === pendingLocalArgument ||
            sign.selectedNominalDaughter && mannerPort?.mode === "required" &&
            mannerPort.argument === span && mannerPort.role === argument.role) continue;
        // The original nominal daughter discharges the product and its
        // contained Amount together. Do not count them as two requirements.
        if (selectedAmount && span.start >= end && nominalContainsSelectedAmount(argument, selectedAmount)) continue;
        // A qualified meal state is advice on this measured administration.
        // Its adjunct daughter covers it without occupying a target slot.
        if (!pending && argument.relation !== AdviceRelation.On && isPositiveMealState(argument) && head.dose?.actionBinding &&
            hold.target.dose && span.start >= end) { pendingMealState = true; continue; }
        if (span.start < end || span.end > action.span.end || pending &&
            // The bound Amount may still owe this same Action’s Site before its Time.
            // A delimiter outside the Action changes neither requirement.
            (!head.dose || pending.role !== AdviceArgumentRole.Time &&
               !(pending.role === AdviceArgumentRole.Site && hold.target.dose && !action.polarity &&
                 binding && selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) ||
             argument.role !== AdviceArgumentRole.Time || pending.span!.end > span.start)) {
          if (!pending || guarded || !binding || binding.preparation || binding.argument.span?.end !== end ||
              !hold.target.dose || selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(action) ||
              !openEventArguments(action, end)) return;
          requiresEventTail = true;
          continue withholding;
        }
        if (!pending && !guarded && context && binding && !binding.preparation && hold.target.dose &&
            binding.argument.span?.end === end && selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action) &&
            hasSelectedNominalEvent(context, sign.span.end, argument, action.span.end)) continue;
        if (!pendingRegisteredWeekday(argument, context)) pendingWeekdays = false;
        pending = argument;
        pendingIndex = i;
      }
      // A governed recipient can exhaust the frame's authored arguments
      // before its ordinary Clock/Course daughters have combined. Both
      // original readings remain on the same Action until they do.
      if (!pending && !guarded && context && binding && !binding.preparation && hold.target.dose &&
          valence.site?.coding?.code && valence.site.locativeGovernor && method.sourceRange) {
        let ownedSite = false;
        for (const arg of action.args) {
          if (arg.role !== AdviceArgumentRole.Site || arg.coding?.code !== valence.site.coding.code ||
              arg.coding.system !== valence.site.coding.system ||
              arg.span?.end !== valence.site.range?.end || arg.relation !== valence.site.locativeGovernor) continue;
          ownedSite = true;
          break;
        }
        if (ownedSite && retainsPositiveSiteOwner(context, action, method.sourceRange) &&
            boundedRecipientTimingSuffix(context, sign.span.end, action.span.end)) continue;
      }
      // An Action's source extent also covers adjuncts that are not its
      // valence arguments. Once its actual Amount is bound, a longer
      // extent alone does not make the Amount or the Action unavailable
      // to the original adjacent unifier. Keep that extent open in I:
      // a receiver cannot close the member until the suffix is covered.
      if (!pending && head.dose?.actionBinding && !head.dose.actionBinding.preparation &&
          hold.target.dose &&
          selectedActionOrigin(head.dose.actionBinding.administration ?? head.dose.actionBinding.frame) === selectedActionOrigin(action) &&
          head.dose.actionBinding.argument.span?.end === end) continue;
      // Once the measured head has taken its Time, its remaining
      // companion needs the original Event. The Amount itself stays
      // open above for the Method's own nominal and manner daughters.
      if (!pending && pendingMealState) {
        requiresEventTail = true;
        continue withholding;
      }
      // The authored duration at the head of an uncodable bounded Event
      // is a source argument, not a treatment Course.
      if (!guarded && context && binding && !binding.preparation && hold.target.dose &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action) &&
          pending?.role === AdviceArgumentRole.Duration && pending.relation === AdviceRelation.Within &&
          pending.quantity && pending.span && pending.span.start === context.tokens[sign.span.end]?.sourceStart) {
        const measure = eventOffsetQuantityAt(context, sign.span.end);
        if (measure?.bound === "maximum" && measure.value === pending.quantity.value &&
            measure.unit === pending.quantity.unit && context.tokens[measure.next - 1]?.sourceEnd === pending.span.end) {
          eventMeasure = { kind: "demand", start: pending.span.start, end: pending.span.end,
            value: measure.value, unit: measure.unit };
          continue;
        }
      }
      // The actual measured Time remains the first open daughter when
      // the lexical Action extends through an independently registered Course.
      if (!guarded && context && binding && !binding.preparation && hold.target.dose &&
          binding.argument.span?.end === end && pending?.role === AdviceArgumentRole.Time &&
          pending.span && pending.span.end < action.span.end &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) {
        const displacement = eventOffsetQuantityAt(context, sign.span.end);
        if (displacement?.minutes !== undefined &&
            hasSelectedEventNominal(context, displacement.next, pending, hold.target.when)) {
          const boundary = exactSourceTokenIndex(context.tokens, "ends", pending.span.end);
          const course = boundary >= sign.span.end
            ? durationNominalAt(context.tokens, boundary + 1, context.limit)?.synsem.valence.temporal?.durations
            : undefined;
          if (course?.length === 1 && course[0].kind === "duration" && course[0].relation === AdviceRelation.For &&
              course[0].sourceRange.end === action.span.end) continue;
        }
      }
      if (pending?.span?.end !== action.span.end) {
        if (!guarded && context && binding && !binding.preparation && hold.target.dose &&
            pending?.role === AdviceArgumentRole.Time && pending.span && pending.span.end < action.span.end &&
            (hold.target.when?.length || hold.target.timeOfDay?.length) &&
            selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) {
          const local = cont.eventSelections?.length === 1 ? cont.eventSelections[0] : undefined;
          // The actual Event already closes one position on this Amount.
          // Retain the outstanding original Time port; its later local
          // constraints are not required to be a Day-only lexical suffix.
          // The scalar state remains open until native composition owns it.
          if (local?.representation === "schedule" && local.source.end === end && local.owner &&
              selectedActionOrigin(local.owner) === selectedActionOrigin(action) ||
              completePendingWeekdaySuffix(context, pending.span.end, action.span.end) ||
              trailingOccurrenceAfterTime(context, pending.span.end, action.span.end)) continue;
        }
        return;
      }
      if (!guarded && binding && !binding.preparation && binding.argument.span?.end === end &&
          !head.schedule && context?.clinicalCache.immediateSuccessors?.has(sign.span.start) &&
          isElapsedRepeatReference(pending) && !pending.quantity?.range && !pending.quantity?.comparator) {
        const endpoint = exactSourceTokenIndex(context.tokens, "ends", pending.span.end);
        if (endpoint >= sign.span.end) {
          const after = endpoint + 1;
          if (!hasOpenElapsedDependent(context, after)) {
            elapsedDemand = pending;
            continue;
          }
        }
      }
      // The measured Action still selects its own stopping Result. Keep
      // that exact demand separate from a pending Time or withheld dose.
      if (!guarded && binding && !binding.preparation && hold.target.dose && courseResultArgument(pending) &&
          pending.span.end === action.span.end && binding.argument.span?.end === end &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) {
        pendingCourseResult = pending.span;
        continue;
      }
      // The same selected administration has an authored elapsed-start
      // argument. Keep its measured Amount available while the native
      // adjunct binds that outstanding interval; do not close it here.
      if (!guarded && binding && !binding.preparation && hold.target.dose && isFixedElapsedStartArgument(pending) &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) continue;
      // A temporal Activity is the original Action's outstanding
      // complement, not a separate clock value or a withholding target.
      // Retain the measured owner; the adjoining Event must close the
      // authored extent through the original unification.
      if (!guarded && context && binding && !binding.preparation && hold.target.dose &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action) &&
          pending.role === AdviceArgumentRole.Activity && pending.span &&
          (pending.relation === AdviceRelation.Before || pending.relation === AdviceRelation.After) &&
          mealRelationFromToken(normalizeTokenLower(context.tokens[sign.span.end])) === pending.relation &&
          context.tokens[sign.span.end + 1]?.sourceStart === pending.span.start) {
        const last = exactSourceTokenIndex(context.tokens, "ends", pending.span.end);
        // A registered Activity closes at the nominated lexical boundary. Let its
        // original Event bind the measured Method even if another adjunct follows.
        if ((pending.coding?.code || pending.codings?.length) && last > sign.span.end && pending.span.end === action.span.end) {
          const selected = activityEventNominalAt(context, sign.span.end + 1);
          const coding = selected?.activity?.coding;
          if (selected?.end === last + 1 && coding?.code && (pending.coding?.code === coding.code &&
              pending.coding.system === coding.system || pending.codings?.some(value =>
                value.code === coding.code && value.system === coding.system))) continue;
        }
        if (!pending.conceptId && !pending.coding?.code && !pending.codings?.length && last > sign.span.end &&
            boundedAuthoredActivity(context, pending.relation, sign.span.end + 1, last + 1)) {
          pendingActivity = { start: context.tokens[sign.span.end].sourceStart, end: pending.span.end };
          continue;
        }
      }
      // An explicitly unresolved interval has no Clock value. The
      // original Time daughter still discharges its exact Action extent.
      const range = hold.clockWindowRange;
      const unresolvedWindow = pending.authoredPhrase && range && hold.target.hasUnconsumedSource &&
        pending.span?.start === range.start && pending.span.end === range.end;
      if (!guarded && context && binding && !binding.preparation && head.dose && !action.polarity && !action.modality &&
          pending.role === AdviceArgumentRole.Time && pending.authoredPhrase && !pending.normalized && pending.span?.end === action.span.end &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(action)) {
        const point = unresolvedGovernedClockPoint(context, sign.span.end, context.state.input);
        if (point && context.tokens[point.start].sourceStart === pending.span.start &&
            context.tokens[point.end - 1].sourceEnd === pending.span.end) {
          requiredUnresolvedPoint = pending.span;
          continue withholding;
        }
      }
      if (head.dose) {
        if (!head.dose.actionBinding || pending.role !== AdviceArgumentRole.Time ||
            !hold.target.when?.length && !hold.target.timeOfDay?.length &&
            !(hold.target.dose && (pendingWeekdays || hold.target.clockWindow || unresolvedWindow))) return;
      } else if (pending.role !== AdviceArgumentRole.Site) {
        // A positive Method still owns its measured complement before its
        // daughter arrives. The latent negative target names that same
        // quantity; it cannot require an additional Time to admit the Method.
        if (!guarded && pending.role === AdviceArgumentRole.Amount && !pending.relation &&
            pending.quantity && (pending.quantity === hold.target.dose ||
            pending === selectedAmount && equalStructuredValues(pending.quantity, hold.target.dose))) continue;
        // A positive Method can select an elapsed complement even when
        // its Action has no medication Amount. Test the registered daughter
        // with that Method's actual duration valence, not the latent target.
        if (!guarded && context && !hold.target.dose && sign.type === "method-sign" &&
            pending.role === AdviceArgumentRole.Duration && selectsUnmeasuredRuntime(sign, context, pending)) continue;
        if (guarded || pending.role !== AdviceArgumentRole.Time || hold.target.dose) return;
        const clock = pending.normalized && hold.target.timeOfDay?.length === 1 &&
          hold.target.timeOfDay[0] === pending.normalized;
        // An explicit Need after the exact Time keeps the native Method
        // open. Ordinary condition advice still has its own Action reading.
        const endOfTime = pending.span?.end;
        let receivesAuthoredNeed = false;
        if (context && endOfTime !== undefined && method.headClass === "administration" && !head.schedule) {
          const last = exactSourceTokenIndex(context.tokens, "ends", endOfTime);
          if (last >= sign.span.end && last + 1 < context.limit && intrinsicConditionMarkerAt(context, last + 1)) {
            for (const daughter of prnAt(context, last + 1)) {
              if (!daughter.synsem.valence.prn?.conditional || !daughter.synsem.valence.prn.authoredNeed) continue;
              receivesAuthoredNeed = true;
              break;
            }
          }
        }
        // A day part can be one member of a broader withholding target.
        // Only the original positive Method's selected Time is discharged.
        // An On event can close here only if the actual Time daughter
        // spans this boundary. An intervening Site still needs its Method.
        const dayPart = (pending.relation === AdviceRelation.In ||
          pending.relation === AdviceRelation.On && context && endOfTime !== undefined &&
          context.clinicalCache.lexicalCompanionTimeEnds?.get(sign.span.end)?.has(
            exactSourceTokenIndex(context.tokens, "ends", endOfTime) + 1)) &&
          endOfTime === action.span.end &&
          method.headClass === "administration" && !head.schedule && !pending.quantity &&
          argumentEventTiming(pending);
        const selectedDayPart = dayPart && hold.target.when && hold.target.when.indexOf(dayPart) >= 0 &&
          !pendingMethodPredicate(context, endOfTime);
        const recurring = !selectedDayPart && pending.span && !receivesAuthoredNeed
          ? selectedRecurringMethodEvent(context, sign, pending, hold.target.when) : undefined;
        if (!clock && !selectedDayPart && !recurring && !unresolvedWindow && (!hold.target.when?.length ||
            !(pending.relation === AdviceRelation.Before || pending.relation === AdviceRelation.After
              ? hasAuthoredEventMeasure(context, sign.span.end, pending) ||
                hasSelectedEventNominal(context, sign.span.end, pending, hold.target.when, receivesAuthoredNeed)
              : hold.target.when.length === 1 && hold.target.when[0] === EventTiming.Meal &&
                selectedMethodMealEvent(context, sign, pending, receivesAuthoredNeed)))) return;
        if (endOfTime !== undefined && method.headClass === "administration" && !head.schedule && !unresolvedWindow) {
          const identity = recurring ?? timeArgumentIdentity(action.args, pendingIndex);
          if (identity) selectedMethodTime = { identity, end: endOfTime };
        }
      }
    }
  }
  const measuredNominal = binding && !action ? selectedMeasuredAmountNominal(sign) : undefined;
  if (binding && !action && (sign.type === "dose-sign" || measuredNominal) && !binding.preparation && !binding.administration &&
      !method && !head.route && !head.schedule && !valence.site && !valence.prn &&
      (!valence.instructionAmounts || measuredNominal) && !guards && !cont.eventSyntax && !cont.eventSelections) {
    const amount = binding.argument, span = amount.span, frame = binding.frame;
    const first = sign.tokens[0].sourceStart, last = sign.tokens[sign.tokens.length - 1].sourceEnd;
    if (amount.role !== AdviceArgumentRole.Amount || !amount.quantity || !span ||
        (!measuredNominal && (span.start !== first || span.end !== last)) ||
        frame.span.start >= first || frame.polarity || frame.modality) return;
    let selectedSite: TextRange | undefined;
    for (const arg of frame.args) {
      if (arg.role !== AdviceArgumentRole.Site) continue;
      if (selectedSite || !arg.span || !typedMeasuredSiteArgument(arg) || arg.span.start < frame.span.start ||
          arg.span.end > span.start) return;
      selectedSite = arg.span;
    }
    // A lexical Amount can already name its owner even when that
    // Method has no preselected argument. Admit the immediate
    // complement against the actual Method extent, or the existing
    // pending Site-bearing owner. The original equation checks identity.
    const site = !!selectedSite, boundary = context?.tokens[sign.span.start - 1]?.sourceEnd;
    const priorComplement = !site && !measuredNominal && boundary !== undefined &&
      (selectedDoseObjectEnd(frame, amount) ?? coveredDoseComplementEnd(frame, amount, boundary)) === boundary;
    // A measured nominal can follow its own intervening flow. A Site
    // already selects the Amount through the Site-bearing head instead.
    const selectedIndication = !site && !priorComplement && !measuredNominal && measuredPurposeArgument(context, frame) === amount;
    const wording = !site && !priorComplement && !measuredNominal ? context?.clinicalCache.measuredWordingArguments?.get(amount) ?? undefined : undefined;
    if (measuredNominal ? boundary === undefined || measuredNominal.headEnd > boundary ||
        site && measuredNominal.headEnd !== boundary :
        site || priorComplement ? frame.span.end < span.end : !selectedIndication && !wording && frame.span.end !== boundary) return;
    const scalar = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 0, owned, false, sign.tokens.length, false);
    const siteHead = site ? siteAmountHead(frame) : undefined;
    return withAmountOwner(scalar, { ...frame.span, site, siteHead, argument: span,
      measuredNominal: measuredNominal ? true : undefined, qualifiedWording: wording, indicatedAmount: selectedIndication ? true : undefined, priorComplement: priorComplement ? true : undefined });
  }
  if (binding && (!action || binding.preparation && !prepared && !localPreparation ||
      selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(action))) return;
  for (const value of valence.instructionAmounts ?? []) {
    if (!head.dose) return;
    if (prepared || localPreparation) {
      const original = value.dose.actionBinding;
      if (!original || original.argument !== binding!.argument ||
          selectedActionOrigin(original.frame) !== selectedActionOrigin(binding!.frame)) return;
    } else if (value.dose !== head.dose) return;
  }
  const authoredTime = scalarAuthoredEvent(sign.synsem, context);
  const measuredProcedure = !guarded && method?.procedureHead && binding && !binding.preparation;
  const actualMaterial = localPreparation || measuredProcedure
    ? selectedMaterialEvent(scalarAdviceEvent(cont.eventSelections), action) : undefined;
  const measuredMaterial = measuredProcedure && actualMaterial && action &&
    measuredWithAccompanimentDose(action, actualMaterial)?.actionBinding?.argument === binding.argument;
  const materialEvent = measuredFollowUp ? cont.eventSelections?.[0] :
    localPreparation || measuredMaterial ? actualMaterial : undefined;
  const authoredAdvice = authoredTime ?? scalarOwnedAccompaniment(sign.synsem, action) ?? materialEvent;
  const selectedAdvice = authoredAdvice ? undefined : scalarSelectedAdviceSet(sign.synsem, action);
  if (!scalarScheduleEvents(sign.synsem, action, authoredAdvice, selectedAdvice)) return;
  let selectedAdviceRows: Set<NonNullable<HpsgEventSelection["instruction"]>> | undefined;
  if (selectedAdvice) selectedAdviceRows = new Set(selectedAdvice.values());

  const site = valence.site, group = site?.coordination;
  const firstSource = sign.tokens[0].sourceStart, lastSource = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (group) {
    const range = group.range;
    if (group.coordination !== "conjunction" || !range || range.start < firstSource || range.end > lastSource ||
        !group.targets.length) return;
    for (const target of group.targets)
      if (!target.coding?.code || !target.range || target.range.start < range.start || target.range.end > range.end) return;
  }
  if (site && (site.attachmentClass === "procedure" || site.preparationHeads?.length ||
      site.destination || site.restrictions?.length || site.lateralComplementRequired ||
      site.actionOwner && (!action || selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(action)))) return;
  // Clock/meal refinement can retain an authored row without adding an
  // Action. Such rows contribute rank while the existing head/owner proof
  // still excludes any row carrying another selected recipient.
  for (const instruction of valence.instructions ?? [])
    if (instruction.frames?.length && instruction !== authoredAdvice?.instruction && !selectedAdviceRows?.has(instruction) &&
        !((unmeasuredManner || measuredManner) && valence.instructionManners?.some(manner => manner.instruction === instruction))) return;
  const scopeOwner = !action || action.force !== AdviceForce.Warning && action.force !== AdviceForce.Caution;
  if (guarded) {
    const occurrences = actions?.length ? selectedActionOccurrences(actions) : undefined;
    // A prior unheaded guard can remain unframed after its actual Method
    // joins. A framed guard must still name this one current constructor
    // lineage; matching only a lexical origin would admit another reading.
    for (const guard of guards!) {
      if (guard.frames.length > (action ? 1 : 0)) return;
      for (const frame of guard.frames) if (occurrences?.current(frame) !== action) return;
    }
  }
  // A source with one selected recipient may retain that exact owner on Time.
  // A procedure or another Action still has its own production.
  const temporal = valence.temporal;
  for (const list of [temporal?.constraints, temporal?.clocks, temporal?.eventAnchors]) {
    if (!list) continue;
    for (const value of list)
      if (value.selectedScope === "procedure" && !(measuredClockBounds && list === clocks) || value.owner &&
          (!action || selectedActionOrigin(value.owner) !== selectedActionOrigin(action))) return;
  }
  const unheadedClock = !method && !head.route && !head.dose && !head.schedule && !site && !valence.prn &&
    !authoredTime && !calendarExclusion && !unmeasuredManner && sign.type !== "connector-sign";
  if (unheadedClock && !completeRelativeClockOperand(sign)) return;
  // A displacement coordinated with an exact Clock is its sibling, not an
  // independent relative argument of a new administration. Keep it a clock
  // operand only when the coordinated phrase closes or continues with a
  // connector; following material could give it its own course.
  const next = context?.tokens[sign.span.end];
  if (unheadedClock && context && sign.span.start >= 2 &&
      coordinationConnectorKind(normalizeTokenLower(context.tokens[sign.span.start - 1])) !== "unknown" &&
      parseClockToken(context.tokens[sign.span.start - 2]) &&
      next && next.kind !== LexKind.Punctuation && next.kind !== LexKind.Separator &&
      coordinationConnectorKind(normalizeTokenLower(next)) === "unknown") return;
  const previousEnd = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const pendingStart = action && action.span.start < sign.tokens[0].sourceStart ? action.span.start : undefined;
  const pendingEnd = action && action.span.end > previousEnd ? action.span.end : undefined;
  const scalarType = markedAdjunctType ?? sign.type;
  let result = scalarConstraint(scalarType, signTraits(sign), !!head.route, !!head.schedule, !!valence.prn,
    !!head.schedule?.repeatCycle, cont.clauseKind, prepared ? 2 : action ? 1 : 0, owned,
    scopeOwner, sign.tokens.length, !!binding?.preparation, pendingStart, pendingEnd);
  if (pendingEnd !== undefined && binding?.preparation === "amount" && binding.argument.span && !binding.administration &&
      action === binding.frame && action.args.some(arg => arg.role === AdviceArgumentRole.Destination &&
        arg.span?.end === pendingEnd))
    result = keepPreparedDestination(result, { stage: "head", owner: action.span, amount: binding.argument.span });
  if (!guarded && action && binding?.frame === action && !binding.preparation &&
      method?.supportVerb && selectedActionOwnsMethod(action, method) &&
      head.dose && !head.dose.defaulted && !head.dose.unresolvedAmount &&
      (head.dose.unit === "mL" || head.dose.unit === "L") && pendingStart === undefined && pendingEnd === undefined) {
    const key = result.key + "|transfer-volume";
    result = { ...result, measuredSupportVolume: true, key, countFreeKey: key };
  }
  if (pendingCourseResult) {
    const key = result.key + "|pending-course-result:" + pendingCourseResult.start + ":" + pendingCourseResult.end;
    result = { ...result, pendingCourseResult, key, countFreeKey: key };
  }
  if (pendingEnd && action && !head.dose && method && action.args.some(arg => arg.role === AdviceArgumentRole.Site)) {
    const origin = siteAmountHead(action);
    if (origin) result = withPendingSiteHead(result, origin, pendingSiteTime);
  }
  // A measured Method can select the same terminal participant as
  // a preparation. Keep the actual binding across intervening Events.
  const material = pendingEnd !== undefined && context && binding && (localPreparation ||
    !binding.preparation && method && action === binding.frame && !action.polarity && !action.modality &&
    action.force === AdviceForce.Sequence && selectedActionOwnsMethod(action, method) &&
    binding.argument.span?.end === previousEnd && action.args.indexOf(binding.argument) >= 0) &&
    pendingMaterialParticipant(context, binding.frame, previousEnd);
  if (material) result = withMaterialValence(result, { ...material, amount: binding!.argument.span! });
  if (materialEvent) result = withMaterialAttachment(result, materialEvent.arguments![0].role, binding!.argument.span!);
  const point = unheadedClock ? "argument" : observedClockPoint(sign);
  if (point) result = clockSourceRole(result, point);
  else if (sign.type === "connector-sign" && cont.coordinationMarker && !cont.coordinationMarker.implicit &&
      !head.method && !head.dose && !head.schedule && !action) result = clockSourceRole(result, "link");
  if (requiredUnresolvedPoint) return withLocalUnresolvedPoint(result, "required", requiredUnresolvedPoint);
  if (requiresEventTail) return withEventTail(result, "required");
  const eventOperand = !action && !site && !head.dose && !head.route && !valence.prn;
  if (eventOperand && cont.coordinationMarker) {
    const tail = originalMarkedEventTail(sign, context);
    if (tail) result = withEventTail(result, tail);
  } else if (eventOperand && fullUnownedEventTail(sign, context)) {
    result = withEventTail(result, "whole");
    const activity = scalarActivityTime(sign.synsem);
    if (activity && singleMeasuredEventDaughter(activity)) {
      const key = result.key + "|single-measured-activity";
      result = { ...result, key, countFreeKey: key, singleMeasuredActivity: true };
    }
  }
  if (selectedMethodTime)
    return procedureAdjunctExtent(withLocalTimeIdentity(result, selectedMethodTime.identity), selectedMethodTime.end);
  if (mannerPort) return withLocalArgumentPort(result, mannerPort);
  if (!action && !head.method && !head.dose && !head.schedule && !site &&
      sign.type === "phrase-sign" && head.route?.productFormKey) {
    const range = { start: sign.tokens[0].sourceStart, end: sign.tokens[sign.tokens.length - 1].sourceEnd };
    const productNominal = { range, concept: head.route.productFormKey };
    const key = result.key + "|product-nominal:" + literalPortKey(productNominal.concept) + ":" + range.start + ":" + range.end;
    result = { ...result, productNominal, key, countFreeKey: key };
  }
  // A lexical Method may accept a qualified nominal at its next declared
  // Manner. This is an offer, not a demand: independently valid readings of
  // its ordinary complements remain available.
  if (action && !binding && !expectsOwnAmount && method?.headClass === "administration" &&
      nextStart !== undefined && !head.schedule && !head.route && !valence.site) {
    const next = localDeclaredArgumentAt(action, nextStart);
    if (next && next.role === AdviceArgumentRole.Manner && next.span)
      for (const argument of action.args)
        if (argument.role === AdviceArgumentRole.Material && !argument.relation && argument.span &&
            argument.span.start >= next.span.end && argument.span.end <= action.span.end)
          return withLocalArgumentPort(result, { mode: "available", role: next.role, owner: action.span, argument: next.span });
  }
  if (boundStyle && action && previousEnd <= boundStyle.site.span.start &&
      boundStyle.site.span.end <= boundStyle.manner.span.start)
    return withLocalArgumentPort(result, { mode: "available", role: AdviceArgumentRole.Manner, owner: action.span,
      argument: boundStyle.manner.span, afterSite: boundStyle.site.span });
  if (pendingLocalArgument?.span && action)
    return withLocalArgumentPort(result, { mode: "required", role: pendingLocalArgument.role,
      owner: action.span, argument: pendingLocalArgument.span });
  if (pendingActivity && action)
    return withLocalArgumentPort(result, { mode: "required", role: AdviceArgumentRole.Activity,
      owner: action.span, argument: pendingActivity });
  const application = applicationProductPort(sign, context);
  if (application) result = withApplicationProduct(result, application);
  if (explicitMethodRoute) result = withExplicitProcedureNominalRoute(result, explicitMethodRoute);
  else if (nominal) {
    const key = result.key + "|method-nominal";
    result = { ...result, selectedMethodNominal: true, key, countFreeKey: key };
  }
  if (requiredNote) return awaitMeasuredNote(result, requiredNote.amount, requiredNote.note);
  if (expectsOwnAmount) {
    const amount = awaitingSelectedAmount(result, openAmount);
    if (!openAmount && repeatedMethod) {
      const key = amount.key + "|measured-repeat-head";
      return { ...amount, key, countFreeKey: key, measuredRepeatMethod: true };
    }
    return amount;
  }
  if (elapsedDemand) return withElapsedDemand(result, elapsedDemand);
  if (eventMeasure) result = withBoundedEventMeasure(result, eventMeasure);
  else if (context && !action && !cont.coordinationMarker) {
    const codedActivity = scalarActivityTime(sign.synsem);
    const measured = codedActivity ?? (!head.schedule ? authoredTime : undefined);
    if (measured && !measured.owner) {
      const daughter = measured.daughters[0], measure = daughter.quantity;
      const compound = !!codedActivity || measure?.minutes === undefined;
      if (measure && (compound || daughter.unresolved && measure.bound === "maximum") &&
          measure.next > daughter.start && (measure.next < daughter.end ||
            compound && measure.next === daughter.end && daughter.nominal.end < measure.next))
        result = withBoundedEventMeasure(result, { kind: "supply", start: measured.source.start,
          end: context.tokens[measure.next - 1].sourceEnd, value: measure.value, unit: measure.unit,
          compoundEventEnd: compound ? measured.source.end : undefined,
          activityDisplacement: codedActivity ? true : undefined });
    }
  }
  // The same scoped-advice port accepts a genuinely closed procedural
  // Method and its literal Object, without supplying an executable dose.
  if (localObject && !head.dose && !head.schedule && !valence.prn && pendingStart === undefined && pendingEnd === undefined) {
    result = localProcedureRecipient(result);
  }
  // A measured sister may already own a still-unconsumed clock. Keep the
  // exact lexical extent; no other outstanding argument can be discharged here.
  if (!guarded && action && pendingStart === undefined && pendingEnd !== undefined &&
      ownsLocalActionDose(sign.synsem, action, true) && signedPeerAdmission(sign, action, context)) {
    let amount = false, time = false, compatible = true;
    for (const arg of action.args) {
      const span = arg.span;
      if (!span) { compatible = false; break; }
      if (span.end <= previousEnd) {
        if (arg.role === AdviceArgumentRole.Amount && arg.quantity) amount = true;
      } else if (arg.role === AdviceArgumentRole.Time && span.start >= previousEnd && span.end === pendingEnd) time = true;
      else { compatible = false; break; }
    }
    if (compatible && amount && time) {
      const key = result.key + "|measured-peer-time";
      result = { ...result, key, countFreeKey: key, measuredPeerTime: true };
    }
  }
  if (!guarded && action && pendingStart === undefined && pendingEnd === undefined &&
      closedAdviceAmount(sign.synsem, action)) {
    const measuredPeerTime = signedPeerAdmission(sign, action, context) ? true : undefined;
    const key = result.key + (measuredPeerTime ? "|closed-advice-amount:peer" : "|closed-advice-amount");
    result = { ...result, localMeasuredAdviceTarget: true, measuredPeerTime, key, countFreeKey: key };
  }
  // A Site lexeme may itself supply a Route. This is a single grammatical
  // daughter, not an independently authored route looking for a recipient.
  if (sign.type === "site-sign" && site?.range && head.route?.sourceRange &&
      head.route.code === site.routeHint && !head.route.sourceRanges?.length && !head.route.productFormKey &&
      site.range.start === head.route.sourceRange.start && site.range.end === head.route.sourceRange.end &&
      site.range.start === firstSource && site.range.end === lastSource) {
    result = withSiteSuppliedRoute(result);
  }
  if (site?.spatialRelation && !site.coding && !action && !head.method && !head.dose && !site.coordination && site.range?.end === lastSource) {
    const selected = selectedSpatialTarget(site.spatialRelation);
    if (selected) result = withLexicalSiteTarget(result, selected);
  }
  if (site && !site.coding && !action && !head.method && !head.dose && !site.spatialRelation &&
      !site.coordination && !site.restrictions?.length && !site.locativeGovernor && !site.distributive &&
      site.source === "text" && site.text && site.lookupRequest?.sourceText && !site.lookupRequest.isProbe &&
      site.range?.end === lastSource && (site.nominalRange ?? site.range).start === firstSource)
    result = withLexicalSiteTarget(result, uncodedSiteTarget(site.text, site.nominalRange ?? site.range));
  if (site?.locativeGovernor && !action && !head.method && !head.dose && !site.coordination &&
      site.coding?.code && !site.locationOnly && site.range?.end === lastSource &&
      (site.nominalRange ?? site.range).start >= firstSource) {
    result = withSiteGovernor(result, site.locativeGovernor, site.coding.system, site.coding.code);
  }
  const markedDestination = sign.type === "head-marker-phrase" && sign.construction?.kind === "head-marker" &&
    sign.construction.headSide === "right" && sign.construction.operation === "unify" &&
    sign.construction.rightType === "site-sign";
  if (context && (sign.type === "site-sign" || markedDestination) && site?.range?.end === lastSource &&
      !result.members && !head.route && !site.actionOwner && !site.administrationOwner &&
      !site.coordination && !site.locationOnly && !site.restrictions?.length) {
    const previous = context.tokens[sign.span.start - 1];
    let selected: ScalarUnificationConstraint["preparedDestination"], conflict = false;
    for (const { frame, dose } of actionValencesEndingAtSource(context, lastSource)) {
      const binding = dose?.actionBinding;
      if (!previous || binding?.preparation !== "amount" || binding.frame !== frame ||
          binding.administration || !binding.argument.span || binding.argument.span.end > previous.sourceEnd || binding.argument.span.start >= firstSource ||
          frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence) continue;
      const observed = selectedDestinationSite(site, [frame], dose, undefined);
      if (observed?.owner !== frame || observed.argument.span?.end !== lastSource ||
          observed.argument.span.start < firstSource) continue;
      if (selected) { conflict = true; break; }
      selected = { stage: "nominal", owner: frame.span, amount: binding.argument.span };
    }
    if (selected && !conflict) result = keepPreparedDestination(result, selected);
  }
  if (!result.members) {
    const manner = sign.type === "prn-sign" && !head.schedule && completeIndicationManner(valence.prn);
    const event = !valence.prn && !valence.site && !cont.clinicalAdjunct &&
      cont.eventSelections?.length === 1 && cont.eventSelections[0];
    const route = sign.type === "route-sign" && !head.route?.productFormKey ? head.route : undefined;
    const routeSource = route?.sourceRange;
    const slot = manner && manner.span?.start === firstSource && manner.span.end === lastSource ? ProhibitionSlot.Need :
      event && signedEventTime(event) && event.source.start === firstSource && event.source.end === lastSource ? ProhibitionSlot.Time :
      routeSource?.start === firstSource && routeSource.end === lastSource ? ProhibitionSlot.Route : undefined;
    if (slot) {
      if (slot === ProhibitionSlot.Route && route) result = withSignedRoute(result, route.code);
      const prn = slot === ProhibitionSlot.Need ? valence.prn : undefined;
      const indication = prn?.authoredNeed && !prn.reasons?.length ? "open" :
        prn && !prn.authoredNeed && manner && manner.components?.some(part => part.role === "qualifier" && !!part.coding?.code)
          ? "named" : undefined;
      const suffix = "|local-adjunct:" + slot;
      result = withRepeatIndication({ ...result, localAdjunctSlots: slot,
        key: result.key + suffix, countFreeKey: result.countFreeKey + suffix }, indication);
    }
  }
  const timing = head.schedule;
  if (measureDelimiter) result = withAdministrationMeasure(result, measureDelimiter);
  else if (!guarded && administrationMeasure(sign.synsem) && !cont.coordinationMarker)
    result = withAdministrationMeasure(result, "local");
  else if (!guarded && !method && !action && head.dose?.clinicalQuantity?.representation === "rate-quantity" &&
      head.dose.clinicalQuantity.projectedDose && !head.dose.actionBinding)
    result = withAdministrationMeasure(result, "unheaded-amount");
  // Only a registered Calendar-governor construction owns the tokens
  // before its typed nominal. A generic connector can cover the same
  // tokens but cannot discharge that dependency on a signed selector.
  if (timing?.dayOfWeek?.length) {
    const governed = valence.temporal?.constraints?.some(constraint =>
      constraint.value.dayOfWeek?.length && constraint.value.sourceRanges?.[0] &&
      constraint.sourceRange.start === sign.tokens[0].sourceStart &&
      constraint.sourceRange.start < constraint.value.sourceRanges[0].start);
    if (governed || !action && !head.method && !head.dose && !site && !valence.prn)
      result = calendarDaySource(result, governed ? "governed" : "nominal");
  }
  if (!calendarExclusion && timing?.duration !== undefined && valence.temporal?.durations?.length === 1 &&
      valence.temporal.durations[0].kind === "duration" && !timing.timingReference && boundedRecurrenceBody(result))
    result = boundedRecurrenceSource(result);
  const intervalSource = (timing?.clockWindow || timing?.unresolvedClock) &&
    timing.sourceRanges?.length === 1 && timing.sourceRanges[0];
  if (intervalSource && sign.type === "schedule-sign" &&
      !result.members && !action && intervalSource.start === sign.tokens[0].sourceStart &&
      intervalSource.end === sign.tokens[sign.tokens.length - 1].sourceEnd) {
    const suffix = "|clock-interval";
    result = { ...result, clockIntervalOperand: true, key: result.key + suffix, countFreeKey: result.countFreeKey + suffix };
    const pendingPoint = context && timing?.unresolvedClock &&
      unresolvedGovernedClockPoint(context, sign.span.start, context.state.input);
    if (pendingPoint?.end === sign.span.end) result = withLocalUnresolvedPoint(result, "operand", intervalSource);

  }
  if (timing?.eventAlternatives && !result.members) {
    const choice = closedClockChoiceOperand(sign.synsem.head.schedule);
    if (choice && choice.start === firstSource && choice.end === lastSource) {
      const edges = sign.synsem.valence.temporal?.coordinationRanges;
      const link = edges?.length === 1 && edges[0].coordination === "disjunction" ? edges[0] : undefined;
      result = withClockChoiceEdge(result, "closed", link);
    }
  }
  // A single completed Event can have several selected nominals. Publish
  // the actual ordered Time requirement, not one special phrase-type name.
  const event = result.traits & SIGN_TRAIT_BITS["event-adjunct"] && cont.eventSelections?.length === 1
    ? cont.eventSelections[0] : undefined;
  if (!result.members && !result.route && !result.prn && event?.timing && !event.owner && !event.condition &&
      !event.initialActivity && event.source.start === firstSource && event.source.end === lastSource) {
    const identity = selectedEventTimeIdentity(event);
    if (identity) result = withLocalTimeIdentity(result, identity);
  }
  if (timing && (timing.timeOfDay?.length || timing.when?.length || timing.clockWindow || timing.eventWindow ||
      timing.calendarEvents?.length || timing.eventAlternatives?.length)) result = positionedCalendarSource(result);
  if (!result.members && context?.options?.instructionActionMap && context.clinicalCache.immediateSuccessors &&
      (timing?.eventAlternatives?.length ||
      event?.coordination === "disjunction")) result = competingRepeatPosition(result);
  if (!action && !site && !head.method && !head.dose && timing?.timeOfDay?.length && valence.temporal?.clocks?.length === 1) {
    const clock = valence.temporal.clocks[0];
    const identity = clock.arguments && timeArgumentIdentity(clock.arguments, 0, clock.values);
    if (identity) {
      result = withLocalTimeIdentity(result, identity);
      if (clock.sourceRange.end === lastSource && terminalClockStop(sign.tokens, clock.sourceRange))
        result = { ...result, localClockStop: true, key: result.key + "|clock-stop", countFreeKey: result.countFreeKey + "|clock-stop" };
    }
  }
  if (context && result.positionedTime && sign.type === "event-complement-phrase") {
    const anchor = frontedEventAtComma(sign.synsem, context.tokens[sign.span.end]);
    const next = context.tokens[sign.span.end + 1];
    // The implicit marker can precede a measured recipient. It cannot by
    // itself turn an Event already inside another command into a new clause.
    if (anchor && next) {
      for (const frame of framesStartingAt(context, next.sourceStart)) {
        if (!selectedActionDoseArgument(frame) || frame.polarity || frame.modality || !frontedEventAcceptsOwner(anchor, frame)) continue;
        const key = result.key + "|fronted-dose-delimiter";
        result = { ...result, frontedDoseDelimiter: true, key, countFreeKey: key };
        break;
      }
    }
  }
  if (calendarExclusion) {
    const calendar = cont.clinicalAdjunct!;
    const exclusion = calendarExclusionSource(result, !!calendar.excludedPosition);
    return sign.type === "clinical-adjunct-sign" && calendar.excludedWeekdays?.length && !calendar.excludedDates?.length
      ? weekdayExclusionSource(exclusion, "bare") : exclusion;
  }
  if (!head.method && !head.dose && !site && !valence.prn && !action &&
      head.schedule?.duration !== undefined && valence.temporal?.durations?.length === 1 &&
      valence.temporal.durations[0].kind === "duration" &&
      onlyProcedureFields(head.schedule, ["duration", "durationMax", "durationComparator", "durationUnit",
        "durationRange", "sourceRanges", "attachmentClass"])) {
    const key = result.key + "|course-qualifier";
    result = { ...result, key, countFreeKey: key, courseQualifier: true };
  }

  if (!head.method && !head.dose && !site && !valence.prn && !action && timing &&
      (timing.boundsStart || timing.boundsEnd) && !timing.calendarEvents?.length) {
    const bound = selectedProcedureDate(sign.synsem, timing);
    if (bound?.start === firstSource && bound.end === lastSource) {
      const key = result.key + "|authored-date-boundary";
      result = { ...result, key, countFreeKey: key, authoredDateBoundary: true };
    }
  }

  const link = cont.coordinationMarker;
  if (sign.type === "connector-sign" && explicitAlternativeMarker(link)) {
    const connector = signedAlternativeScope(result, "connector", link);
    if (!context?.clinicalCache.immediateSuccessors) return connector;
    const key = connector.key + "|alternative";
    return { ...connector, repeatAlternative: true, key, countFreeKey: key };
  }
  if (!head.dose && !head.method && !result.members && !result.prn && medicationLimit(head.schedule)) {
    result = withUnmeasuredLimit(result);
    if (context && head.schedule?.countMax !== undefined && !head.schedule.occurrenceCap &&
        selectedOccurrenceBoundRange(sign.synsem, "generic")?.end === lastSource && independentlyMeasuredElapsedRepeat(context))
      result = withRepeatModifier(result, RepeatFields.Count);
  }
  const timed = head.schedule?.when?.some(event => event === EventTiming.Immediate) ? immediateSource(result) : result;
  if (sign.type === "schedule-sign" && head.schedule && !clinical && (context?.clinicalCache.immediateSuccessors || context?.clinicalCache.localRepeatHeads)) {
    const schedule = head.schedule;
    const repeatModifier = (schedule.period || schedule.frequency ? RepeatFields.Cadence : 0) |
      (schedule.timeOfDay?.length || schedule.when?.length ? RepeatFields.Event : 0) |
      (schedule.dayOfWeek?.length ? RepeatFields.Day : 0) |
      (valence.temporal?.independentPhaseOrigin &&
        schedule.phaseStartReference === "treatment-day-start" && schedule.treatmentStartOffsetDays !== undefined ||
        schedule.calendarEvents?.length || schedule.boundsStart || schedule.boundsEnd ? RepeatFields.Origin : 0) |
      (schedule.duration ? RepeatFields.Course : 0) |
      (schedule.count || schedule.countMax ? RepeatFields.Count : 0) |
      (schedule.occurrenceCap ? RepeatFields.PeriodLimit : 0);
    if (repeatModifier) {
      const source = withRepeatModifier(timed, repeatModifier);
      const ordinal = repeatModifier === repeatCourseWindow && selectedIndexedProcedureDuration(sign.synsem);
      if (ordinal && ordinal.start === sign.tokens[0].sourceStart && ordinal.end === lastSource)
        return withRepeatOrdinalDuration(source, ordinal);
      if (repeatModifier === RepeatFields.Cadence && dailyPositionAntecedent(context) !== undefined &&
          procedureRecurrence(sign.synsem)) {
        const cadence = positionedRepeatCadence(schedule);
        if (cadence) return measuredRepeatPosition(source, cadence);
      }
      if (repeatModifier === RepeatFields.Event && repeatClockPosition(sign.synsem) &&
          dailyPositionAntecedent(context) !== undefined)
        return measuredRepeatPosition(source, "clock-position");
      return source;
    }
  }
  return clinical ? measuredClinicalScalar(timed) : timed;
}

/** A course boundary depends on its original Action. The registered
 * rule verifies the shared owner, course and exact daughters. */
export function directCourseResultRange(sign: HpsgSign): TextRange | undefined {
  if (sign.type !== "instruction-sign") return;
  const { head, valence, cont, nonlocal } = sign.synsem, bound = cont.clinicalAdjunct;
  if (!onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) ||
      valence.instructions && valence.instructions.length !== 1) return;
  const frames = valence.instructions?.[0].frames;
  if (frames?.length && (valence.instructions![0].attachment !== "administration" || frames.length !== 1 ||
      frames[0].args.length !== 1 ||
      !courseResultArgument(frames[0].args[0]) || frames[0].args[0].span.end !== frames[0].span.end ||
      frames[0].span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd)) return;
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (bound && (bound.courseEnd || bound.courseStart) && onlyProcedureFields(cont, ["clauseKind", "clinicalAdjunct"]) &&
      (bound.courseEnd ? onlyProcedureFields(bound, ["courseEnd", "unresolved", "localRanges", "evidence"]) :
        onlyProcedureFields(bound, ["courseStart", "localRanges", "evidence"])) &&
      bound.localRanges?.length === 1 && bound.localRanges[0].start === start && bound.localRanges[0].end === end)
    return bound.localRanges[0];
  if (evidenceAt(sign, 0)?.rule === "hpsg.lex.instruction.openEndedCourseCondition" &&
      valence.instructions?.length === 1 && onlyProcedureFields(cont, ["clauseKind"])) return { start, end };
}

function courseResultArgument(argument: AdviceArgument): argument is AdviceArgument & { span: TextRange } {
  return argument.role === AdviceArgumentRole.Result && argument.relation === AdviceRelation.Until && !!argument.span;
}

/** A complete lexical deadline may cover a still-open argument on its own
 * measured Method. A separate Action, signed target or qualified Object
 * cannot donate its extent to this boundary. */
function measuredEndingOwner(context: HpsgClauseContext, boundary: TextRange): number | undefined {
  let owner: AdviceFrame | undefined;
  for (const { frame, attachmentClass, dose } of actionValencesEndingAtSource(context, boundary.end)) {
    if (frame.span.start >= boundary.start) continue;
    const binding = dose?.actionBinding, amount = binding?.argument, span = amount?.span;
    if (attachmentClass !== "administration" || !dose || dose.defaulted || !binding || binding.preparation || binding.administration ||
        binding.nominal || !span || span.end > boundary.start || !amount?.quantity ||
        frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
        frame.args.indexOf(amount) < 0 || selectedActionOrigin(binding.frame) !== selectedActionOrigin(frame)) return;
    let covered = false;
    for (const argument of frame.args) {
      const at = argument.span;
      if (!at) return;
      if (at.end <= boundary.start) continue;
      if (argument.role === AdviceArgumentRole.Time && boundary.start <= at.start ||
          argument.role === AdviceArgumentRole.Object && at.start === span.start && !argument.relation &&
            !argument.quantity && unannotatedCoordinatedArgument(argument)) {
        if (at.end === boundary.end) covered = true;
      } else return;
    }
    if (!covered || owner && selectedActionOrigin(owner) !== selectedActionOrigin(frame)) return;
    owner = frame;
  }
  return owner?.span.start;
}

function courseResultConstraint(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  if (sign.type !== "instruction-sign") return;
  const range = directCourseResultRange(sign);
  const { valence, cont } = sign.synsem;
  if (range) {
    const owned = scalarSourceOwned(sign);
    if (owned === undefined) return;
    const selected = valence.instructions?.[0].frames?.[0]?.args[0].span;
    const value = retainCourseResult(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 0, owned, false, sign.tokens.length, false), selected ?? range,
      selected ? "selected" : cont.clinicalAdjunct?.courseStart && !cont.clinicalAdjunct.courseEnd ? "pending-start" : true);
    if (!context || selected || !cont.clinicalAdjunct?.unresolved || cont.clinicalAdjunct.courseEnd?.anchor !== "unresolved") return value;
    const owner = measuredEndingOwner(context, range);
    if (owner === undefined) return value;
    const key = value.key + "|measured-end-owner:" + owner;
    return { ...value, pendingMeasuredEndOwner: owner, key, countFreeKey: key };
  }
  if (evidenceAt(sign, 0)?.rule !== "hpsg.lex.action.resultComplement") return;
  const owned = scalarSourceOwned(sign), actions = valence.instructionActions;
  if (owned === undefined || actions?.length !== 1 || !sign.tokens[1]) return;
  const action = actions[0], start = sign.tokens[1].sourceStart;
  const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  let selected = false;
  for (const arg of action.args)
    if (courseResultArgument(arg) && arg.span.start === start && arg.span.end === end) {
      if (selected) return;
      selected = true;
    }
  if (!selected || action.span.end !== end) return;
  return retainCourseResult(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 0, owned, false, sign.tokens.length, false), { start, end });
}

function retainCourseResult<T extends ScalarUnificationConstraint | GuardedScalarConstraint>(source: T,
  range: TextRange, direct?: ScalarUnificationConstraint["directCourseResult"]): T {
  const port = direct === "pending-start" ? "|pending-course-start:" : direct === "marked-start" ? "|marked-course-start:" :
    direct === "selected" ? "|selected-course-result:" : direct ? "|direct-course-result:" : "|course-result:";
  const key = source.key + port + range.start + ":" + range.end;
  return { ...source, courseResult: range, directCourseResult: direct, key, countFreeKey: key };
}

function siteRelativeScalar(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const current = sign.type === "site-relative-marker-sign" && cont.siteRelativeMarker ? "siteRelativeMarker" :
    sign.type === "site-predicate-sign" && cont.sitePredicate ? "sitePredicate" :
    sign.type === "site-relative-clause" && cont.siteRestriction ? "siteRestriction" : undefined;
  if (!current || !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, []) ||
      !onlyProcedureFields(cont, [current]) || nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  return scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    undefined, 0, owned, true, sign.tokens.length, false);
}

function localProcedureActivity(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, event = cont.eventSelections?.[0];
  if (!event || sign.type !== "event-complement-phrase" && sign.type !== "event-coordination-phrase" ||
      !onlyProcedureFields(head, ["schedule"]) || !onlyProcedureFields(valence, ["instructions", "temporal"]) ||
      valence.temporal && !onlyProcedureFields(valence.temporal, []) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSelections", "eventSyntax"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) || cont.eventSelections?.length !== 1 ||
      cont.eventSyntax?.kind !== "phrase" || cont.eventSyntax.selection !== event ||
      (event.kind !== "complement" && event.kind !== "relation-coordination" && event.kind !== "coordination") ||
      event.owner || event.administration || event.condition || event.representation !== "instruction" ||
      event.initialActivity || !event.daughters.length ||
      valence.instructions?.length !== 1 || valence.instructions[0] !== event.instruction ||
      event.instruction.frames?.length || event.source.start !== sign.tokens[0].sourceStart ||
      event.source.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  const schedule = head.schedule;
  if (schedule) {
    if (schedule.attachmentClass !== "procedure" ||
        !onlyProcedureFields(schedule, ["attachmentClass", "activityTiming", "sourceRanges"]) ||
        !schedule.activityTiming?.length || !event.timing ||
        !equalStructuredValues(schedule.activityTiming, event.timing.schedule.activityTiming) ||
        schedule.sourceRanges?.length !== 1 || !equalStructuredValues(schedule.sourceRanges[0], event.source)) return;
  } else if (event.timing) return;
  const nominal = event.daughters[0].nominal;
  for (let i = 0; i < event.daughters.length; i++) {
    const role = event.daughters[i], noun = role.nominal;
    if (event.kind === "relation-coordination" && noun !== nominal || noun.kind !== "activity" ||
        role.timing && !schedule ||
        role.relation !== AdviceRelation.Before && role.relation !== AdviceRelation.After) return;
    // A bounded interval belongs to the local Activity, not the fluid
    // Amount or the administration's Course. Require the same Time limit
    // on the selected Event and the signed procedural schedule.
    if (role.quantity && (event.daughters.length !== 1 || role.quantity.bound !== "maximum" || role.quantity.minutes === undefined ||
        event.arguments?.[0]?.role !== AdviceArgumentRole.Duration ||
        event.arguments[0].relation !== AdviceRelation.Within ||
        schedule?.activityTiming?.length !== 1 || schedule.activityTiming[0].relation !== role.relation ||
        schedule.activityTiming[0].offsetMax !== role.quantity.minutes)) return;
    if (noun.temporalActivity && noun.argument?.role === AdviceArgumentRole.Activity) continue;
    // The Product equation certifies the complete local Activity. It does
    // not certify the receiving scope of an adjoining choice or predicate.
    const next = context?.tokens[sign.span.end];
    if (selectedActivityProductNominal(noun) && context && !context.clinicalCache.authoredPredicateCandidate &&
        event.coordination !== "disjunction" && (!next || coordinationConnectorKind(normalizeTokenLower(next)) !== "disjunction")) continue;
    // The Event production can select an entire unmeasured Action as its
    // Activity nominal, not only a lexical nonfinite or registered noun.
    const inner = noun.actionSynsem, directive = inner?.valence.instructionDirectives?.[0];
    const action = inner?.valence.instructionActions?.[0], argument = event.arguments?.[i];
    if (!inner || !directive || !action || inner.valence.instructionDirectives?.length !== 1 ||
        inner.valence.instructionActions?.length !== 1 || selectedActionOrigin(directive.frame) !== selectedActionOrigin(action) ||
        inner.head.dose || inner.head.schedule || inner.cont.condition || inner.cont.guard ||
        inner.valence.instructionCondition || argument?.role !== AdviceArgumentRole.Activity) return;
    if (directive.activityForm !== "nonfinite" &&
        (argument.relation !== role.relation || argument.span?.start !== action.span.start ||
         argument.span.end !== action.span.end || noun.action || noun.administrationRange ||
         action.modality || action.polarity || inner.valence.instructionReferences?.length ||
         inner.nonlocal?.scopeRequirements?.length || hasOpenInstructionDirective(inner))) return;
  }
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const scalar = scalarConstraint(sign.type, signTraits(sign), false, false, false, false, cont.clauseKind,
    0, owned, true, sign.tokens.length, false);
  const arguments_ = event.daughters.length === 1 ? event.arguments : undefined;
  const argument = arguments_?.length === 1 ? arguments_[0] : undefined;
  // The original Activity head may still own an argument beyond this
  // Event's source. Do not donate bare medication use from a longer
  // Action merely because the selected argument is unmeasured.
  const openNominal = context && argument?.span && argument.role === AdviceArgumentRole.Activity &&
    framesStartingAt(context, argument.span.start).some(frame => frame.args.some(arg =>
      arg.span && arg.span.end > event.source.end && (!!arg.quantity || isPreparedProductUse(argument))));
  const preparationActivity = argument?.role === AdviceArgumentRole.Activity &&
    (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After) &&
    isPreparedProductUse(argument) && !openNominal
    ? "operand" as const : undefined;
  const postposedMedicationAdvice = arguments_?.some(value => value.role === AdviceArgumentRole.Activity &&
    value.relation === AdviceRelation.After && value.conceptId === "medication-administration")
    ? "activity" as const : undefined;
  // A possible complement of a preceding preparation is still available
  // to a following procedure. Only the actual head selects its direction.
  const frontedLocalActivity = event.kind === "complement" && !!schedule && !!argument?.span &&
    !!nominal.temporalActivity && !nominal.action && !nominal.actionSynsem && !event.daughters[0].quantity &&
    !openNominal;
  const predicate = frontedLocalActivity && activityPredicate(sign, owned);
  const id = argument && directionalActivityIdentity(argument);
  const key = scalar.key + "|local-procedure-activity:" + event.daughters.length +
    (openNominal ? ":open-material-nominal" : "") + (preparationActivity ? ":consumption" : "") +
    (postposedMedicationAdvice ? ":medication-reference" : "") + (predicate ? ":fronted-predicate" : frontedLocalActivity ? ":fronted" : "") +
    (id ? "|product-activity:" + id : "");
  const activity = { ...scalar, key, countFreeKey: key, localProcedureActivity: "open" as const,
    ...(id ? { productActivityIdentity: id } : {}),
    frontedLocalActivity: predicate || (frontedLocalActivity ? true as const : undefined),
    preparationActivity, postposedMedicationAdvice, lexicalMaterialActivity: openNominal ? "open-nominal" as const : undefined };
  // One Event can be both procedure-local and a reference to another
  // source Action. Receiving the first role must not hide the second.
  return nominal.actionSynsem ? nestedAdministrationOperand(sign, activity) ?? activity : activity;
}

/** A selected Event whose instruction row is still governed by its
 * receiving Action. It supplies no standalone Action or schedule. */
function governedActivityOperand(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const syntax = cont.eventSyntax, event = cont.eventSelections?.[0];
  if (!event || syntax?.kind !== "phrase" || syntax.selection !== event || cont.eventSelections?.length !== 1 ||
      event.representation !== "instruction" || event.timing || event.owner || event.administration ||
      event.condition || event.initialActivity || !selectsWithoutActivity(event.daughters) ||
      !onlyProcedureFields(head, []) || !event.instruction && !onlyProcedureFields(valence, []) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSyntax", "eventSelections"]) ||
      event.start !== sign.span.start || event.end !== sign.span.end ||
      event.source.start !== sign.tokens[0].sourceStart || event.source.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  let actions = 0;
  for (const daughter of event.daughters) {
    if (daughter.unresolved || daughter.quantity || daughter.timing) return;
    if (daughter.nominal.kind === "activity") {
      if (!daughter.nominal.action || !daughter.nominal.actionSynsem) return;
      actions++;
    }
  }
  if (!actions) return;
  const argument = event.arguments?.[0];
  if (event.arguments?.length !== 1 || argument?.role !== AdviceArgumentRole.Activity ||
      argument.relation !== AdviceRelation.Without || argument.span?.end !== event.source.end) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  // A closed instructional Event remains available to the original
  // administration-adjunct port. Its Without form is another typed
  // observation for a selected local handling Manner, not a replacement.
  const closed = event.instruction ? closedInstructionOperand(sign) : undefined;
  if (event.instruction && closed?.closedInstructionAdjunct !== "event") return;
  const value = closed ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 0, owned, true, sign.tokens.length, false);
  const first = event.daughters[0].nominal;
  const opaque = first.kind === "opaque" && event.kind === "coordination" ? {
    start: sign.tokens[first.start - sign.span.start].sourceStart, end: sign.tokens[first.end - sign.span.start - 1].sourceEnd
  } : undefined;
  const governedOpaque = opaque && opaque.start === argument.span.start && opaque.end < argument.span.end ? opaque : undefined;
  const key = value.key + "|governed-activity:" + actions + (governedOpaque ? ":" + governedOpaque.start + ":" + governedOpaque.end : "");
  return { ...value, governedActivity: { stage: "operand", actions }, governedOpaque, key, countFreeKey: key };
}

/** Typed calendar eligibility supplied by an actual Day adjunct. Neither
 * the grammar registration nor the predicate value is reconstructed here. */
function activityDayConditionRange(sign: HpsgSign): TextRange | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, calendar = cont.clinicalAdjunct;
  if (sign.type !== "clinical-adjunct-sign" || !calendar?.calendarDayCondition ||
      !onlyProcedureFields(calendar, ["condition", "calendarDayCondition", "localRanges", "evidence"]) ||
      !equalStructuredValues(calendar.calendarDayCondition, calendar.condition) ||
      calendar.localRanges.length !== 1 || !onlyProcedureFields(head, []) ||
      !onlyProcedureFields(valence, []) || !onlyProcedureFields(cont, ["clauseKind", "clinicalAdjunct"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const range = calendar.localRanges[0];
  return range.start === sign.tokens[0].sourceStart && range.end === sign.tokens[sign.tokens.length - 1].sourceEnd
    ? range : undefined;
}

function activityDaySource(value: ScalarUnificationConstraint, activityDay: NonNullable<ScalarUnificationConstraint["activityDay"]>) {
  const key = value.key + "|activity-day:" + activityDay;
  return { ...value, activityDay, features: value.features + 1, key, countFreeKey: key };
}

function activityDayOperand(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  if (!activityDayConditionRange(sign)) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  return activityDaySource(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 0, owned, false, sign.tokens.length, false), "operand");
}

/** A trailing conditional Stop cannot close only its advice before an
 * open medication sequel. Certify its own explicit Amount, position or
 * cadence, and complete Course with the existing lexical producers. */
function hasBoundedConditionalStopSequel(context: HpsgClauseContext, predicate: HpsgSign): boolean {
  const { tokens, limit } = context;
  let marker = predicate.span.end;
  const edge = tokens[marker];
  if (edge && !conditionTargetToken(edge)) marker++;
  const start = sequenceConnectorEnd(tokens, marker);
  if (start === undefined) return true;
  if (start >= limit) return false;
  let amountEnd = explicitDoseLexicalEnd(tokens, start, context.options, limit);
  if (amountEnd === undefined) {
    const source = tokens[start].sourceStart;
    const action = selectedActionValenceAt(context, source, tokens[start].sourceEnd);
    const amount = action?.dose, binding = amount?.actionBinding;
    if (!action || action.frame.span.start !== source || action.frame.polarity || action.frame.modality ||
        action.attachmentClass !== "administration" || !amount?.unit || amount.defaulted || amount.unresolvedAmount ||
        !binding || binding.preparation || selectedActionOrigin(binding.frame) !== selectedActionOrigin(action.frame) ||
        !binding.argument.span) return false;
    const end = exactSourceTokenIndex(tokens, "ends", binding.argument.span.end);
    if (end < start) return false;
    amountEnd = end + 1;
  }
  const at = explicitRouteEnd(context, amountEnd, true) ?? explicitRouteEnd(context, amountEnd, false) ?? amountEnd;
  const complete = (end: number) => {
    const duration = durationNominalAt(tokens, end, limit);
    return !!duration?.synsem.head.schedule?.duration &&
      (duration.span.end === limit || hardConditionDelimiter(tokens[duration.span.end]) ||
       sequenceConnectorEnd(tokens, duration.span.end) !== undefined);
  };
  const cadence = closedCadenceNominalEnd(context, at);
  if (cadence !== undefined && complete(cadence)) return true;
  for (const sign of governedScalarClockRule.match(context, at))
    if (sign.synsem.head.schedule?.timeOfDay?.length && complete(sign.span.end)) return true;
  return false;
}

/** A completed clinical Stop carries its own elapsed argument. It is not a
 * dosage, a scoped withholding condition, or a second course duration. */
function localTreatmentInterruption(sign: HpsgSign, context: HpsgClauseContext | undefined): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, pause = cont.clinicalAdjunct?.treatmentPause;
  if (!pause || !context || !onlyProcedureFields(head, []) || !onlyProcedureFields(valence,
      ["instructionActions", "instructionDirectives", "instructionWithholding", "instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind", "clinicalAdjunct"]) ||
      !onlyProcedureFields(cont.clinicalAdjunct!, ["treatmentPause", "localRanges", "evidence"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) || sign.warnings?.length ||
      sign.selectedScheduleDaughters?.length || valence.instructionActions?.length !== 1) return;
  const owner = valence.instructionActions[0], original = pause.range;
  if (owner.force !== AdviceForce.Sequence || owner.modality || owner.polarity ||
      owner.span.start !== original.start || owner.span.end !== original.end ||
      sign.tokens[0]?.sourceStart !== original.start || sign.tokens[sign.tokens.length - 1]?.sourceEnd !== original.end ||
      !selectedDirectiveClosure(sign).closed) return;
  // An actual following clinical predicate only lets this finite Stop
  // supply its original scope. It is not an unconditional medication pause.
  let state: "local" | "condition-only" = "local";
  let next = sign.span.end;
  const delimiter = context.tokens[next];
  if (delimiter && !conditionTargetToken(delimiter) && !hardConditionDelimiter(delimiter)) next++;
  if (next < context.limit) {
    const predicates = intrinsicConditionCandidatesAt(context, next);
    let conditional = false;
    for (const predicate of predicates) {
      if (!predicate.synsem.valence.instructionCondition?.clinicalCondition) continue;
      conditional = true;
      if (hasBoundedConditionalStopSequel(context, predicate)) {
        state = "condition-only";
        break;
      }
    }
    if (conditional && state === "local") return;
  }
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  // The registered withholding target and its finite Duration belong to
  // this exact Action. Do not let an independently recognized Stop or a
  // physical retention become the recipient of a new medication predicate.
  const readings = valence.instructionWithholding, nominal = readings?.[0], duration = owner.args[0];
  const withholding = readings?.length === 1 && nominal && !Object.keys(nominal.target).length &&
    owner.args.length === 1 && duration.role === AdviceArgumentRole.Duration && duration.span?.end === original.end &&
    duration.quantity?.unit === "d" && duration.quantity.value === pause.durationDays &&
    !duration.quantity.range && !duration.quantity.comparator &&
    selectedWithholdingOccurrence(nominal, selectedActionOccurrences(valence.instructionActions), false) === owner;
  return interruptedCourse(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, false, sign.tokens.length, false), state, original, withholding ? true : undefined);
}

function interruptedCourse(value: ScalarUnificationConstraint, state: NonNullable<ScalarUnificationConstraint["treatmentInterruption"]>["state"],
  range: TextRange, withholding?: true): ScalarUnificationConstraint {
  const key = value.key + "|interruption:" + state + ":" + range.start + ":" + range.end +
    (withholding ? ":withholding" : "");
  return { ...value, treatmentInterruption: { state, range, withholding }, key, countFreeKey: key };
}

/** Identity of the Amount the original Method still owes, inside its selected Action. */
export function ownsOpenMeasuredAmount(head: { readonly openAmount?: TextRange; readonly pendingEnd?: number },
  argument: TextRange, ownerEnd: number): boolean {
  return head.openAmount?.start === argument.start && head.openAmount.end === argument.end && head.pendingEnd === ownerEnd;
}

function retainLateralSite(value: ScalarUnificationConstraint, lateralSite: NonNullable<ScalarUnificationConstraint["lateralSite"]>): ScalarUnificationConstraint {
  const key = value.key + "|lateral-site:" + lateralSite.source.start + ":" + lateralSite.source.end + ":" +
    lateralSite.side + ":" + Number(lateralSite.measured);
  return { ...value, lateralSite, key, countFreeKey: key };
}

function lateralSiteOperand(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const site = valence.site;
  if (!site?.lateralComplementRequired || !site.lateralComplement || !site.range ||
      site.coding || site.coordination || site.actionOwner || site.administrationOwner ||
      site.spatialRelation || site.restrictions?.length || site.attachmentClass === "procedure" ||
      sign.warnings?.length || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSyntax", "eventSelections"]) ||
      !onlyProcedureFields(head, ["dose", "schedule"]) || !onlyProcedureFields(valence, ["site", "temporal"])) return;
  const dose = head.dose;
  if (dose ? dose.defaulted || dose.attachmentClass === "procedure" || dose.actionBinding ||
      dose.value === undefined && !dose.range && !dose.clinicalQuantity ||
      valence.temporal?.doseRanges?.length !== 1 || valence.temporal.doseRanges[0].start < site.range.end :
      sign.type !== "site-sign" || !!head.schedule) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined || site.range.start !== sign.tokens[0]?.sourceStart ||
      site.range.end > sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return retainLateralSite(scalarConstraint(sign.type, signTraits(sign), false, !!head.schedule, false, false,
    cont.clauseKind, 0, owned, false, sign.tokens.length, false), {
      source: site.range, side: site.lateralComplement, measured: !!dose
    });
}

export function scalarUnificationConstraint(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  // Only a bare operator has no other selected arguments. A governed Amount
  // or named replacement target must use its own declared daughter ports.
  const adjustment = sign.synsem.cont.regimenAdjustment;
  if (sign.type === "adjustment-sign" && !sign.warnings?.length &&
      (adjustment === "replace" || adjustment === "add") &&
      onlyProcedureFields(sign.synsem.head, []) && onlyProcedureFields(sign.synsem.valence, []) &&
      onlyProcedureFields(sign.synsem.cont, ["regimenAdjustment"]) &&
      (!sign.synsem.nonlocal || onlyProcedureFields(sign.synsem.nonlocal, []))) {
    const owned = scalarSourceOwned(sign);
    if (owned !== undefined) return scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      undefined, 0, owned, false, sign.tokens.length, false);
  }
  const interruption = sign.synsem.cont.clinicalAdjunct?.treatmentPause && localTreatmentInterruption(sign, context);
  let result = interruption ?? measuredCalendarTarget(sign, context) ?? readScalarConstraint(sign, false, context) ??
    activityDayOperand(sign) ?? siteRelativeScalar(sign) ?? withholdingScopeTarget(sign) ??
    authoredRelativeDirectiveTime(sign) ?? governedActivityOperand(sign) ?? localProcedureActivity(sign, context) ??
    selectedProcedureSiteConstraint(sign, context) ?? courseResultConstraint(sign, context) ?? lateralSiteOperand(sign);
  const marker = sign.synsem.cont.coordinationMarker;
  // A marked schedule alone still needs its recipient. It does not
  // supply the leading marker of a medication condition target.
  if (result && (result.members || !result.schedule) && plainScopeTarget(sign.synsem)) {
    // Only a real explicit coordinator occupying the left source boundary
    // is an outstanding left dependency through a following head refinement.
    if (marker && !marker.implicit && marker.sourceRange &&
        marker.sourceRange.start === sign.tokens[0]?.sourceStart &&
        marker.sourceRange.end <= sign.tokens[sign.tokens.length - 1].sourceEnd)
      result = withScopeCoordination(result, "leading");
    // A prepared Amount has its own postposed indication port. It does
    // not introduce the general condition target of a leading marker.
    else if (!marker && result.members && !result.preparationBinding)
      result = withScopeCoordination(result, "target");
  }
  const value = result && marker && !marker.implicit && marker.sourceRange &&
    (result.type === "connector-sign" || !!(result.traits & SIGN_TRAIT_BITS.site))
    ? withSiteCoordinator(result, marker.coordination) : result;
  const source = eventConjunctionSource(sign, value);
  // The original Action operator introduces this pending marker. A
  // positioned Clock or Event has its own coordinator interpretation;
  // don't add an advice-host dependency to that temporal row.
  return source?.type === "connector-sign" ? retainOriginalCoordinationMarker(source, marker) : source;
}

function explicitAlternativeMarker(marker: HpsgSynsem["cont"]["coordinationMarker"]): boolean {
  return marker?.coordination === "disjunction" && !marker.implicit && !!marker.sourceRange;
}

function retainOriginalCoordinationMarker<T extends Pick<ScalarUnificationConstraint, "originalCoordinationMarker" | "key" | "countFreeKey">>(
  value: T, marker: HpsgSynsem["cont"]["coordinationMarker"]): T {
  if (!marker?.sourceRange || value.originalCoordinationMarker === marker) return value;
  const key = value.key + "|coordinator:" + marker.coordination + ":" + Number(!!marker.implicit) + ":" +
    marker.sourceRange.start + ":" + marker.sourceRange.end;
  return { ...value, originalCoordinationMarker: marker, key, countFreeKey: key };
}

/** Only the original coordinator may bridge two complete Event daughters. */
function eventConjunctionSource(sign: HpsgSign, value: ScalarUnificationConstraint | undefined): ScalarUnificationConstraint | undefined {
  const marker = sign.synsem.cont.coordinationMarker;
  return value && sign.type === "connector-sign" && marker?.coordination === "conjunction" &&
    marker.sourceRange?.start === sign.tokens[0].sourceStart &&
    marker.sourceRange.end === sign.tokens[sign.tokens.length - 1].sourceEnd ? withEventTail(value, "conjunction") : value;
}

function withScopeCoordination(value: ScalarUnificationConstraint,
  scopeCoordination: "target" | "leading"): ScalarUnificationConstraint {
  const key = value.key + "|scope-coordination:" + scopeCoordination;
  return { ...value, scopeCoordination, key, countFreeKey: key };
}

function withSiteCoordinator(value: ScalarUnificationConstraint, siteCoordinator: NonNullable<ScalarUnificationConstraint["siteCoordinator"]>): ScalarUnificationConstraint {
  const key = value.key + "|site-coordinator:" + siteCoordinator;
  return { ...value, siteCoordinator, key, countFreeKey: key };
}

/** Match ordered selected Time arguments, not displayed text. A Clock's supplied
 * values or a registered Event's original arguments witness the same valence. */
export function timeArgumentIdentity(args: readonly AdviceArgument[], start: number,
  values?: readonly string[]): string | undefined {
  if (args.length <= start || values && values.length !== args.length - start) return;
  // A recurring Event selects the entire quantified source, not merely
  // the nominal to the right of its governor. This key cannot match a bare
  // position, another range, an offset, or a differently anchored Event.
  if (!values && args.length === start + 1) {
    const a = args[start], timing = argumentEventTiming(a);
    if (a.authoredPhrase && !a.relation && !a.quantity && !a.components && a.span && timing)
      return recurringTimeIdentity(a.span, timing, a);
  }
  let identity = "";
  for (let i = start; i < args.length; i++) {
    const arg = args[i];
    if (arg.role !== AdviceArgumentRole.Time || !arg.span || !arg.normalized ||
        (values ? arg.relation !== AdviceRelation.On || arg.normalized !== values[i - start] :
          !arg.relation || arg.quantity || arg.relationAlternatives?.length ||
          arg.relation !== AdviceRelation.On && !argumentEventTiming(arg))) return;
    // The lexical Action can keep the registered concept's display while the
    // selected Event projects its FHIR timing. Their shared nominal, not
    // either representation, identifies the Event. Clocks still require
    // the actual clock value and never borrow a concept label.
    const nominal = !values && arg.conceptId && !isClockTimeArgument(arg)
      ? "event:" + literalPortKey(arg.conceptId) + literalPortKey(arg.coding?.system) + literalPortKey(arg.coding?.code)
      : "value:" + literalPortKey(arg.normalized);
    identity += arg.span.start + "/" + arg.span.end + "/" + literalPortKey(arg.relation) + nominal;
  }
  return identity;
}

/** An ungoverned sequence of the owner's already selected named positions.
 * Match the complete registered Event, not a grouped clock or alternative. */
function adjacentPositionIdentity(args: readonly AdviceArgument[], at: number): string | undefined {
  if (args.length - at < 2) return;
  let key = "adjacent-positions:", lastEnd = -1;
  for (let i = at; i < args.length; i++) {
    const arg = args[i], span = arg.span, event = argumentEventTiming(arg);
    if (arg.role !== AdviceArgumentRole.Time || !span || span.start < lastEnd ||
        arg.relation || arg.relationAlternatives?.length || !event || arg.quantity || arg.components ||
        arg.authoredPhrase) return;
    lastEnd = span.end;
    key += span.start + "/" + span.end + "/" + event + ";";
  }
  return key;
}

/** Source receipt shared by initial admission and by the composed member
 * proof. A quantified occurrence spans its determiner plus registered
 * position, while the nominal argument alone spans only the position. */
export function selectedEventTimeIdentity(event: HpsgEventSelection): string | undefined {
  if (!event.timing) return;
  const daughter = event.daughters.length === 1 && event.daughters[0];
  const anchor = daughter && daughter.recurring && event.timing.arguments.length === 1 &&
    event.timing.schedule.when?.length === 1 && event.timing.schedule.when[0];
  return anchor ? recurringTimeIdentity(event.source, anchor,
    daughter.nominal.lexicalPosition ? undefined : daughter.nominal.argument) : timeArgumentIdentity(event.timing.arguments, 0) ??
    (event.coordination === "conjunction" && event.timing.schedule.when?.length === event.timing.arguments.length
      ? adjacentPositionIdentity(event.timing.arguments, 0) : undefined);
}

function recurringTimeIdentity(span: TextRange, anchor: EventTiming, noun?: AdviceArgument): string {
  return "recurring:" + span.start + "/" + span.end + "/" + anchor +
    (noun?.conceptId ? "/" + literalPortKey(noun.conceptId) + literalPortKey(noun.coding?.system) + literalPortKey(noun.coding?.code) : "");
}

/** The registered Activity, relation and actual nominal span must
 * agree on both sides. An unquantified Activity is not a clock range. */
function directionalActivityIdentity(activity: AdviceArgument): string | undefined {
  const span = activity.span;
  if (activity.role !== AdviceArgumentRole.Activity || !span || !activity.conceptId || activity.quantity ||
      activity.relation !== AdviceRelation.Before && activity.relation !== AdviceRelation.After) return;
  let key = span.start + "/" + span.end + "/" + literalPortKey(activity.relation) +
    literalPortKey(activity.conceptId) + literalPortKey(activity.coding?.system) + literalPortKey(activity.coding?.code);
  // A registered nominal can contain its own coded qualifier. Do not
  // equate a modified Activity with the otherwise identical bare one.
  for (const part of activity.components ?? []) {
    if (part.role !== "qualifier" || !part.coding?.code) return;
    key += "/" + literalPortKey(part.coding.system) + literalPortKey(part.coding.code);
  }
  return key;
}

function withLocalTimeIdentity(value: ScalarUnificationConstraint, id: string): ScalarUnificationConstraint {
  const suffix = "|local-time:" + id;
  return { ...value, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix, localTimeIdentity: id };
}

/** Identity of the selected operator and its own anatomical complement, not
 * a coding for the (usually uncoded) whole spatial Site. An uncoded
 * registered target keeps its authored identity; a similar word at a different
 * argument span still cannot discharge this valence. */
function spatialSiteSelection(relation: string | undefined, relationCoding: FhirCoding | undefined,
  target: string | undefined, targetCoding: FhirCoding | undefined): string | undefined {
  if (!relation || !target) return;
  return "spatial:" + literalPortKey(relationCoding?.system) + literalPortKey(relationCoding?.code) +
    literalPortKey(relation) + literalPortKey(targetCoding?.system) + literalPortKey(targetCoding?.code) + literalPortKey(target);
}

function selectedSpatialTarget(value: BodySiteSpatialRelation | undefined): string | undefined {
  return value && spatialSiteSelection(value.relationText, value.relationCoding, value.targetText, value.targetCoding);
}

function selectedArgumentSpatialTarget(value: AdviceArgument): string | undefined {
  const components = value.components;
  if (value.coding || components?.length !== 2) return;
  const [head, qualifier] = components;
  return head.role === "head" && qualifier.role === "qualifier"
    ? spatialSiteSelection(qualifier.text, qualifier.coding, head.text, head.coding) : undefined;
}

function keepPreparedDestination(value: ScalarUnificationConstraint,
  preparedDestination: NonNullable<ScalarUnificationConstraint["preparedDestination"]>): ScalarUnificationConstraint {
  const { stage, owner, amount } = preparedDestination;
  const key = value.key + "|prepared-destination:" + stage + ":" + owner.start + ":" + owner.end + ":" + amount.start + ":" + amount.end;
  return { ...value, preparedDestination, key, countFreeKey: key };
}

function withSiteGovernor(value: ScalarUnificationConstraint, relation: AdviceRelation,
  system: string | undefined, code: string): ScalarUnificationConstraint {
  const key = value.key + "|site-governor:" + literalPortKey(relation) + literalPortKey(system) + literalPortKey(code);
  return { ...value, key, countFreeKey: key,
    localSiteGovernor: { relation, system, code } };
}

function withSiteSuppliedRoute(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const suffix = "|site-supplies-route";
  return { ...value, siteSuppliesRoute: true, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

function withLexicalSiteTarget(value: ScalarUnificationConstraint, target: string): ScalarUnificationConstraint {
  const suffix = "|lexical-site:" + target;
  return { ...value, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix, lexicalSiteTarget: target };
}

/** A registered anatomical lexeme and its exact source span remain identifiable without external coding. */
function uncodedSiteTarget(lexeme: string, span: TextRange): string {
  return "nominal:" + literalPortKey(lexeme) + span.start + "/" + span.end;
}

/** The independent Action's original Site valence carries its own selected
 * coding and extent. In particular, the same word's lexical Method cannot
 * promote this reading into a medication administration. */
function selectedProcedureSiteConstraint(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const action = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  if (!action || !directive || action.polarity ||
      valence.instructionActions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      selectedActionOrigin(directive.frame) !== selectedActionOrigin(action)) return;
  const method = sign.type === "method-sign" && head.method?.procedureHead && selectedActionOwnsMethod(action, head.method);
  const finiteProcedure = action.force === AdviceForce.Sequence && !action.modality;
  const rows = valence.instructions, row = rows?.length === 1 ? rows[0] : undefined;
  // The lexical instruction and the Action are the same owner of this
  // Time. This reading has no Method, so Time does not supply a schedule.
  const authoredHead = sign.type === "instruction-sign" && action.force === AdviceForce.Instruction && directive.explicit &&
    row?.attachment === "independent" && row.frames?.length === 1 && row.frames[0] === action;
  if ((!finiteProcedure && !authoredHead) || !onlyProcedureFields(head, method ? ["method", "route"] : []) ||
      !onlyProcedureFields(valence, authoredHead
        ? ["instructionActions", "instructionDirectives", "instructions"] : ["site", "instructionActions", "instructionDirectives"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
      !action.args.length || !action.args[0].span ||
      !intrinsicActionDirective(action) || hasDirectiveGovernor(valence.instructionActions)) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined || action.span.start !== sign.tokens[0].sourceStart) return;
  const high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (action.args[0].role !== AdviceArgumentRole.Site) {
    // Without a Site, the finite head can select the same original Time directly.
    // Do not turn a medication Method, a nonfinite Activity or an unfilled
    // non-temporal argument into an independent procedural recipient.
    if (sign.type !== "instruction-sign" && !method || valence.site || directive.activityForm === "nonfinite" ||
        high !== directive.head.end || !authoredHead && directive.head.start !== action.span.start ||
        action.args[0].span.start < high || action.args[action.args.length - 1].span?.end !== action.span.end) return;
    // A provider Time can name a complete instruction argument without
    // licensing a separate timing Event over part of that argument.
    const first = action.args[0];
    if (first.role === AdviceArgumentRole.Time && first.conceptId && !argumentEventTiming(first) && !isClockTimeArgument(first)) {
      const concept = context?.options?.instructionConceptMap && first.text
        ? resolveMedicationInstructionConcept(first.text, context.options) : undefined;
      if (concept?.role !== AdviceArgumentRole.Time || concept.code !== first.conceptId || concept.eventTiming === undefined) return;
    }
    const time = timeArgumentIdentity(action.args, 0);
    if (!time) return;
    const head = scalarConstraint(sign.type, signTraits(sign), !!sign.synsem.head.route, false, false, false,
      cont.clauseKind, 1, owned, true, sign.tokens.length, false);
    // Preserve this already nominated Event through the local recurrence
    // only on the leading affirmative conjunct. Alternative and guarded
    // program receiving must prove their own branches.
    const eventEnd = !method && context && !sign.span.start && action.args.length === 1 &&
      directionalCareCadenceArgument(action) === first ? exactSourceTokenIndex(context.tokens, "ends", action.span.end) : -1;
    const cadenceEnd = eventEnd >= sign.span.end && context ? closedCadenceNominalEnd(context, eventEnd + 1) : undefined;
    const key = head.key + "|local-procedure-anchor";
    const pending = context && hasTerminalMeasuredCadenceConjunct(context, cadenceEnd)
      ? procedureCadenceState({ ...head, localProcedureAnchor: true, key, countFreeKey: key }, "owner") : head;
    return procedureAdjunctExtent(withLocalTimeIdentity(pending, time), action.span.end);
  }
  if (!finiteProcedure) return;
  const range = action.args[0].span, targetCoding = action.args[0].coding, site = valence.site, origin = selectedActionOrigin(action);
  const spatial = selectedArgumentSpatialTarget(action.args[0]);
  const arg = action.args[0];
  const uncoded = !targetCoding && !spatial && !arg.relation && arg.conceptId && arg.normalized
    ? uncodedSiteTarget(arg.normalized, range) : undefined;
  const lexicalTarget = spatial ?? uncoded;
  const restricted = !targetCoding?.code && !lexicalTarget;
  const technique = independentActionTechnique(sign.synsem);
  if (!technique || technique.value) return;
  const boundary: ProcedureSequenceBoundary = {
    actionStart: action.span.start, actionEnd: action.span.end, originStart: origin.span.start, originEnd: origin.span.end,
    headStart: directive.head.start, headEnd: directive.head.end, activityForm: directive.activityForm,
    nonfinite: directive.activityForm === "nonfinite", cleansing: action.predicate.semanticClass === "cleanse", technique
  };
  // The elapsed-complement rule has already consumed both daughters.
  // Retain the original Site boundary for the next sequence or cadence.
  if (site && high === action.span.end && selectedDirectiveClosure(sign).closed &&
      (sign.type === "head-complement-phrase" && elapsedSiteProcedure(sign.synsem) === action ||
       selectedElapsedCareOwner(sign.synsem) === action))
    return procedureSiteScalar(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 1, owned, true, sign.tokens.length, false), "closed", boundary);
  let pendingAdjunct: number | undefined, pendingTime: string | undefined;
  let duration: AdviceArgument | undefined;
  const material = context && method && action.args[1] && selectedMaterialParticipant(context, action.args[1]);
  if (action.args.length > 1) {
    // The Site may close first, leaving the selected Action's own Activity
    // or exact Clock argument outstanding. The arguments remain on the head.
    const after = material ? 2 : 1;
    if (material && material.start < range.end) return;
    if (material) pendingAdjunct = material.end;
    pendingTime = timeArgumentIdentity(action.args, after);
    for (let i = after; i < action.args.length; i++) {
      const arg = action.args[i];
      if (pendingTime) {
        if (!arg.span || arg.span.start < (pendingAdjunct ?? range.end)) return;
        pendingAdjunct = arg.span.end;
        continue;
      }
      if (method && i === 1 && action.args.length === 2 && arg.role === AdviceArgumentRole.Duration &&
          arg.relation === AdviceRelation.After && arg.span && arg.span.start >= range.end &&
          arg.quantity && !arg.quantity.range && !arg.quantity.comparator) {
        duration = arg;
        pendingAdjunct = arg.span.end;
        continue;
      }
      const amountEnd = arg.span && context?.clinicalCache.lexicalAmountEnd?.get(arg.span.start);
      if (!arg.span || arg.span.start < range.end ||
          arg.role !== AdviceArgumentRole.Activity &&
            (arg.role !== AdviceArgumentRole.Time || amountEnd === undefined || amountEnd > arg.span.end) ||
          (arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After)) return;
      pendingAdjunct = Math.max(pendingAdjunct ?? 0, arg.span.end);
    }
    if (pendingAdjunct !== action.span.end) return;
  } else if (range.end !== action.span.end) return;
  if (!site) {
    // An untimed procedure before overt Then still needs its ordered
    // successor. Closing it as a standalone Method would let the preceding
    // administration consume the procedure as an ordinary adjunct.
    // A finite cleansing Method inside an ordered preparation can
    // select its own Site before a coordinated application. Keep the
    // original head for the Activity that follows the Site.
    const orderedSite = sign.span.start > 0 && boundary.cleansing && !boundary.nonfinite && action.args.length === 1 &&
      context?.clinicalCache.explicitConjunction && context.clinicalCache.explicitPhaseSequence &&
      !context.clinicalCache.beforeOvertSequence?.has(range.end);
    if (method && !orderedSite && !duration && !pendingTime &&
        (!material || context?.clinicalCache.beforeOvertSequence?.has(material.end))) return;
    if (sign.type !== "instruction-sign" && !method || high !== directive.head.end || range.start < high ||
        range.end <= high || directive.head.start !== action.span.start) return;
    let value = procedureSiteScalar(scalarConstraint(sign.type, signTraits(sign), !!sign.synsem.head.route, false, false, false,
      cont.clauseKind, 1, owned, true, sign.tokens.length, false, range.start, range.end), "pending", boundary);
    if (restricted) {
      const suffix = "|restricted-site-demand";
      value = { ...value, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix, restrictedSiteDemand: true };
    }
    if (material) value = withMaterialValence(value, material);
    if (lexicalTarget) value = withLexicalSiteTarget(value, lexicalTarget);
    if (pendingTime) value = withLocalTimeIdentity(value, pendingTime);
    if (duration) value = withElapsedDemand(value, duration, true);
    const governor = action.args[0].relation;
    if (!governor) return procedureAdjunctExtent(value, pendingAdjunct);
    if (!targetCoding?.code || !context || sign.span.end >= context.limit ||
        resolveActionRelationSurface(normalizeTokenLower(context.tokens[sign.span.end])) !== governor) return;
    return procedureAdjunctExtent(withSiteGovernor(value, governor, targetCoding.system, targetCoding.code), pendingAdjunct);
  }
  if (sign.type !== "clause-sign" || site.attachmentClass !== "procedure" ||
      site.locativeGovernor !== action.args[0].relation || site.coordination || site.preparationHeads?.length || site.destination || restricted !== Boolean(site.restrictions?.length) ||
      site.administrationOwner || site.treatmentLocus || site.distributive || site.administrationTargetCount ||
      site.lateralComplement || site.lateralComplementRequired ||
      !site.actionOwner || selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(action) ||
      !site.range || range.end !== high || (restricted ? !selectsCompleteSite(action, site) :
        site.coding?.system !== targetCoding?.system || site.coding?.code !== targetCoding?.code ||
        !targetCoding && selectedSpatialTarget(site.spatialRelation) !== spatial ||
        uncoded && (!site.lookupRequest || site.lookupRequest.isProbe || site.text !== arg.normalized) || site.range.end !== high || (site.nominalRange ?? site.range).start !== range.start) || !selectedDirectiveClosure(sign).closed) return;
  return procedureSiteScalar(scalarConstraint(sign.type, signTraits(sign), !!sign.synsem.head.route, false, false, false,
    cont.clauseKind, 1, owned, true, sign.tokens.length, false), "closed", boundary);
}

function scheduledLocatedProcedure(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|scheduled-local-site";
  return { ...value, scheduledLocalSite: true, key, countFreeKey: key };
}

function procedureAdjunctExtent(value: ScalarUnificationConstraint, extent: number | undefined): ScalarUnificationConstraint {
  if (extent === undefined) return value;
  const key = value.key + "|pending-procedure-adjunct:" + extent;
  return { ...value, key, countFreeKey: key, pendingProcedureAdjunctEnd: extent };
}

export function closedSelectedProcedureSite(sign: HpsgSign): boolean {
  const state = selectedProcedureSiteConstraint(sign);
  return state?.selectedProcedureSite === "closed" && state.pendingProcedureAdjunctEnd === undefined;
}

function procedureSiteScalar(value: ScalarUnificationConstraint,
  selectedProcedureSite: "pending" | "closed", siteBoundary: ProcedureSequenceBoundary): ScalarUnificationConstraint {
  const key = [value.key, "owned-site", selectedProcedureSite, siteBoundary.technique.key,
    siteBoundary.actionStart, siteBoundary.actionEnd, siteBoundary.originStart, siteBoundary.originEnd,
    siteBoundary.headStart, siteBoundary.headEnd, siteBoundary.activityForm, Number(siteBoundary.cleansing)].join("|");
  return { ...value, selectedProcedureSite, siteBoundary, key, countFreeKey: key };
}

/** The lexical relative Event is a Time argument, not a scheduled
 * trigger. Its original row keeps the relative wording in D. */
function authoredRelativeDirectiveTime(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const event = cont.eventSelections?.[0];
  if (sign.type !== "event-complement-phrase" ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSelections", "eventSyntax"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) || cont.eventSelections?.length !== 1 ||
      cont.eventSyntax?.kind !== "phrase" || cont.eventSyntax.selection !== event ||
      !event || event.kind !== "complement" || event.owner || event.administration || event.condition ||
      event.representation !== "instruction" || event.initialActivity || event.timing ||
      event.arguments?.length !== 1 || event.daughters.length !== 1 ||
      valence.instructions?.length !== 1 || valence.instructions[0] !== event.instruction ||
      event.instruction.frames?.length) return;
  const argument = event.arguments[0], daughter = event.daughters[0];
  if (argument.role !== AdviceArgumentRole.Time || argument.quantity || daughter.quantity ||
      daughter.nominal.kind !== "event" || daughter.nominal.action || daughter.nominal.actionSynsem ||
      (argument.relation !== AdviceRelation.Before && argument.relation !== AdviceRelation.After) ||
      daughter.relation !== argument.relation || argument.span?.end !== event.source.end ||
      event.source.start !== sign.tokens[0].sourceStart ||
      event.source.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const scalar = scalarConstraint(sign.type, signTraits(sign), false, false, false, false, cont.clauseKind,
    0, owned, true, sign.tokens.length, false);
  const key = scalar.key + "|relative-time";
  return { ...scalar, key, countFreeKey: key, relativeTime: true };
}

/** The unfilled argument must be the sole Time beyond this Action's
 * local extent. A second argument still needs its own selected daughter. */
function solePendingTimeArgument(action: AdviceFrame, end: number): AdviceArgument | undefined {
  let time: AdviceArgument | undefined;
  for (const argument of action.args) {
    const span = argument.span;
    if (!span || span.end <= end) continue;
    if (time || argument.role !== AdviceArgumentRole.Time || span.start < end ||
        span.end !== action.span.end) return;
    time = argument;
  }
  return time;
}

/** Terminal pending weekday when every argument after `end` is an
 * `on` weekday Time owned by this Action. */
function pendingSignedWeekdayTime(action: AdviceFrame, end: number): { terminal: AdviceArgument; count: number } | undefined {
  let terminal: AdviceArgument | undefined;
  let count = 0;
  for (const argument of action.args) {
    const span = argument.span;
    if (!span || span.end <= end) continue;
    if (argument.role !== AdviceArgumentRole.Time || argument.relation !== AdviceRelation.On ||
        !isWeekdayTimeArgument(argument) || span.start < end || span.end > action.span.end) return;
    if (span.end === action.span.end) terminal = argument;
    count++;
  }
  return terminal && count > 0 ? { terminal, count } : undefined;
}

/** A selected weekday may precede the Action's own Clock. A closed
 * measured Calendar can instead select a predicate. */
function measuredCalendarTarget(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  if (sign.type !== "clause-sign") return;
  const { head, valence, cont } = sign.synsem;
  const target = cont.clinicalAdjunct?.conditionTarget, holds = valence.instructionWithholding;
  const frame = valence.instructionActions?.[0];
  if (!target?.dose || !target.excludedWeekdays?.length || target.condition ||
      target.hasUnconsumedSource || target.allocationUnresolved || target.durationBounded || target.members ||
      target.sourceActionRanges?.length !== 1 || valence.instructionActions?.length !== 1 ||
      holds?.length !== 1 || holds[0].adviceOnly || !frame || cont.scopeClosed ||
      head.method || head.route || head.schedule || head.dose && head.dose.attachmentClass !== "procedure" || !context) return;
  const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const limit = !target.timeOfDay?.length && !target.clockLimit?.quantity ? target.clockLimit : undefined;
  const point = (target.timeOfDay?.length === 1 || limit) && frame.span.end > end
    ? solePendingTimeArgument(frame, end) : undefined;
  const signedDay = !target.clockLimit && !target.incompleteClockWindow;
  if (point) {
    const directive = valence.instructionDirectives?.length === 1 && valence.instructionDirectives[0];
    if (!isClockTimeArgument(point) || point.normalized !== (limit?.time ?? target.timeOfDay?.[0]) ||
        point.relation !== (limit?.relation ?? AdviceRelation.On) || frame.modality || holds[0].requiresNegation ||
        !directive || selectedActionOrigin(directive.frame) !== selectedActionOrigin(frame) ||
        !directive.explicit && !(limit && frame.force === AdviceForce.Sequence && !frame.polarity)) return;
  } else if (signedDay) {
    // A lexical Calendar may already be closed by the original clause
    // instead of consuming a separate daughter. It exposes the same port.
    if (frame.polarity !== AdvicePolarity.Negate || frame.force !== AdviceForce.Warning ||
        holds[0].requiresNegation || valence.instructionDirectives?.length !== 1 ||
        !valence.instructionDirectives[0].explicit ||
        !onlyProcedureFields(target, ["dose", "excludedWeekdays", "sourceActionRanges"]) ||
        !equalStructuredValues(holds[0].target.dose, target.dose) || !selectedDirectiveClosure(sign).closed) return;
  } else {
    let predicate = false;
    for (const condition of context.clinicalCache.conditionLookahead?.get(sign.span.end) ?? []) {
      if (!condition.synsem.valence.instructionCondition?.clinicalCondition) continue;
      if (hasSelectedConsequent(context, condition.span.end)) return;
      predicate = true;
    }
    if (!predicate) return;
  }
  const source = target.sourceActionRanges[0], owner = selectedActionOrigin(frame);
  if (source.start !== sign.tokens[0].sourceStart || !point && !selectedActionEnd(sign, frame) ||
      source.start !== frame.span.start || source.end !== frame.span.end || selectedActionOrigin(holds[0].frame) !== owner) return;
  let day = false;
  for (const time of valence.temporal?.constraints ?? [])
    if (time.owner && time.selectedScope === "procedure" && time.value.dayOfWeek?.length &&
        selectedActionOrigin(time.owner) === owner) { day = true; break; }
  if (!day) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const value = scalarConstraint(sign.type, signTraits(sign), false, false, false, false, cont.clauseKind,
    1, owned, true, sign.tokens.length, false, undefined, point?.span?.end, "target",
    frame.polarity === AdvicePolarity.Negate ? true : undefined);
  if (point) return pendingMeasuredClock(value, point, limit ? [limit.time] : target.timeOfDay!);
  return signedDay ? closedSignedCalendar(value) : calendarState(value, "dated");
}

function closedSignedCalendar(held: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = held.key + "|selected-signed-day";
  return { ...held, calendarHold: "closed", measuredProhibition: ProhibitionSlot.Head | ProhibitionSlot.Time, key, countFreeKey: key };
}

/** A complete signed target carries its own governed Calendar, even when no
 * punctuation separates it from the independently measured administration.
 * The original clause still owns the unresolved Window and its target. */
function signedMeasuredCalendarOperand(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  if (sign.type !== "clause-sign") return;
  const { head, valence, cont } = sign.synsem;
  const act = valence.instructionActions?.[0], hold = valence.instructionWithholding?.[0];
  if (!act || !hold?.clockWindowRange ||
      valence.instructionActions?.length !== 1 || valence.instructionWithholding?.length !== 1 ||
      head.dose || head.schedule || head.route || valence.instructionCondition || valence.prn ||
      cont.guard || cont.scopedAdministrations?.length || cont.clinicalAdjunct ||
      selectedActionOrigin(hold.frame) !== selectedActionOrigin(act) ||
      act.span.start !== sign.tokens[0].sourceStart ||
      act.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  const constraints = valence.temporal?.constraints;
  if (!constraints?.length) return;
  const owner = selectedActionOrigin(act);
  for (const constraint of constraints)
    if (!constraint.owner || selectedActionOrigin(constraint.owner) !== owner ||
        constraint.selectedScope !== "procedure" || !constraint.value.dayOfWeek?.length) return;
  const days = governedCalendarArguments(act, constraints);
  if (!days.length || !measuredPendingWindow(hold, days)) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const calendar = calendarState(scalarConstraint(sign.type, signTraits(sign),
    false, false, false, false, cont.clauseKind, 1, owned, true, sign.tokens.length, false), "direct-target");
  // The Calendar remains the measured recipient's target and the same
  // explicit negative Action can select a coordinated alternative.
  const directives = valence.instructionDirectives;
  return act.force === AdviceForce.Warning && act.polarity === AdvicePolarity.Negate &&
    directives?.length === 1 && directives[0].explicit && !directives[0].dependent &&
    !directives[0].complementRelation && selectedActionOrigin(directives[0].frame) === owner &&
    selectedDirectiveClosure(sign).closed ? signedAlternativeScope(calendar, "governor") : calendar;
}

function pendingMeasuredClock(target: ScalarUnificationConstraint, time: AdviceArgument, values: readonly string[]) {
  const id = timeArgumentIdentity([time], 0, values);
  const selected = id ? withLocalTimeIdentity(target, id) : target;
  const key = selected.key + "|withholding-clock";
  return { ...selected, calendarHold: "open", pendingWithholdClock: true, key, countFreeKey: key } as const;
}

/** The local daypart is already selected by this measured restriction.
 * Only the final Weekday remains open, including for a coded Site. */
function selectedMeasuredDaypart(action: AdviceFrame, target: HpsgInstructionWithholdingDaughter["target"], end: number): boolean {
  if (!target.when?.length || !target.clockRanges?.length ||
      action.args.length !== (target.site ? 4 : 3) ||
      !onlyProcedureFields(target, ["dose", "site", "when", "clockRanges"])) return false;
  const daypart = action.args.find(arg => arg.role === AdviceArgumentRole.Time && arg.span?.end === end);
  if (!daypart?.normalized || !target.when.some(value => value === daypart.normalized)) return false;
  if (!target.site) return true;
  const coding = target.site.coding;
  return !!coding?.code && action.args.some(arg => arg.role === AdviceArgumentRole.Site &&
    arg.coding?.code === coding.code && arg.coding?.system === coding.system && !!arg.span &&
    arg.span.end <= daypart.span!.start);
}

/** The original signed directive can receive a clinical predicate without
 * a Dose. Require its entire selected Action to be present in this source. */
function unboundWithholdingAction(action: AdviceFrame,
  hold: NonNullable<HpsgSynsem["valence"]["instructionWithholding"]>[number]): boolean {
  return !hold.requiresNegation && !hold.adviceOnly && !action.polarity && !action.modality &&
    hold.frame.predicate.semanticClass === "withhold-administration" && !Object.keys(hold.target).length &&
    selectedActionOrigin(hold.frame) === selectedActionOrigin(action);
}

/** The original coordination, not an adjacent follow-up or a disjunction,
 * already selects one unbound withholding and one finite positive advice. */
export function selectedWithholdingFollowUpGroup(sign: HpsgSign): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const frames = valence.instructionActions, edges = valence.instructionCoordinations;
  const directives = valence.instructionDirectives, holds = valence.instructionWithholding;
  if (sign.construction?.operation !== "coordinate-actions" || head.method || head.dose || head.schedule ||
      valence.prn || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      cont.utterance || cont.clinicalAdjunct || nonlocal?.scopeRequirements?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      frames?.length !== 2 || directives?.length !== 2 || holds?.length !== 1 || edges?.length !== 1) return false;
  const [hold, followUp] = frames, edge = edges[0];
  return directives[0].frame === hold && directives[1].frame === followUp &&
    !directives[0].dependent && !directives[1].dependent &&
    edge.coordination === "conjunction" && !edge.implicit && edge.left === hold && edge.right === followUp &&
    hold.span.start === sign.tokens[0]?.sourceStart && hold.span.end <= edge.sourceRange.start &&
    edge.sourceRange.end <= followUp.span.start && followUp.span.end === sign.tokens[sign.tokens.length - 1]?.sourceEnd &&
    unboundWithholdingAction(hold, holds[0]) && !followUp.polarity && !followUp.modality &&
    isFollowUpAction(followUp) && selectedDirectiveClosure(sign).closed;
}

function withholdingScopeTarget(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const actions = valence.instructionActions, directives = valence.instructionDirectives;
  const withholding = valence.instructionWithholding;
  if (actions?.length !== 1 || directives?.length !== 1 || withholding?.length !== 1 ||
      withholding[0].requiresNegation ||
      !onlyProcedureFields(head, []) ||
      !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives", "instructionWithholding", "instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const action = actions[0];
  const dose = withholding[0].target.dose;
  // With no Object the calendar is the only argument. Its withholding
  // reading must already belong to this exact selected action.
  const hold = withholding[0];
  if (closedBoundedProductAvoidance(sign)) {
    const source = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 1, owned, false, sign.tokens.length, false);
    return ownedAvoidanceWarning(retainIndependentAdvice(withDirectiveCoordination(source, "ancillary"), true), action.span);
  }
  const bare = sign.type === "instruction-sign" && action.args.length === 1 &&
    !hold.adviceOnly && hold.frame.predicate.semanticClass === "withhold-administration" &&
    !Object.keys(hold.target).length;
  const signedCalendar = selectedSignedNominalCalendar(sign);
  if (signedCalendar && selectedActionOrigin(directives[0].frame) === selectedActionOrigin(action)) {
    const open = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 1, owned, true, sign.tokens.length, false, undefined, signedCalendar.span!.end, "target", true);
    return calendarState(open, "targeted");
  }
  const typedCalendar = selectsHoldCalendar(sign);
  const compoundCalendar = typedCalendar && !!dose && (!!hold.target.timeOfDay?.length || !!hold.target.clockLimit || !!hold.target.clockWindow);
  const time = action.args[bare ? 0 : typedCalendar ? action.args.length - 1 : 1];
  const pendingCalendar = compoundCalendar
    ? action.args.find(argument => argument.role === AdviceArgumentRole.Time &&
        argument.span?.end === action.span.end && (argument.relation === AdviceRelation.On ||
          argument.relation === AdviceRelation.In && isWeekdayTimeArgument(argument) ||
          argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After))
    : time;
  const targeted = bare || (!dose || !!sign.span.start || compoundCalendar) && typedCalendar;
  // A local Clock on an explicitly measured restriction is still an
  // unfilled port of that same directive beside a prior administration.
  // The leading-token shortcut cannot establish its scope.
  const clockTarget = !!dose && !hold.adviceOnly && !!hold.target.timeOfDay?.length;

  const measuredAvoidance = !!dose && !hold.adviceOnly && action.force === AdviceForce.Warning &&
    !action.polarity && action.predicate.semanticClass === "avoidance";
  const directed = action.force === AdviceForce.Sequence && !action.polarity ||
    (clockTarget || compoundCalendar || measuredAvoidance) && action.force === AdviceForce.Warning &&
      (!action.polarity || action.polarity === AdvicePolarity.Negate);
  if ((dose && !sign.span.start || clockTarget || targeted) && directed && !action.modality &&
      (bare || typedCalendar || sign.type === "head-complement-phrase" && action.args.length === 2 &&
        action.args[0].role === AdviceArgumentRole.Object &&
        action.args[0].span?.end === sign.tokens[sign.tokens.length - 1].sourceEnd) &&
      pendingCalendar?.role === AdviceArgumentRole.Time &&
      (compoundCalendar || pendingCalendar.relation === AdviceRelation.On || pendingCalendar.relation === AdviceRelation.In && isWeekdayTimeArgument(pendingCalendar)) &&
      pendingCalendar.span && pendingCalendar.span.start >= sign.tokens[sign.tokens.length - 1].sourceEnd &&
      pendingCalendar.span.end === action.span.end &&
      selectedActionOrigin(hold.frame) === selectedActionOrigin(action) &&
      selectedActionOrigin(directives[0].frame) === selectedActionOrigin(action)) {
    const open = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 1, owned, true, sign.tokens.length, false, undefined, pendingCalendar.span.end, "target");
    if (targeted) {
      const calendar = calendarState(open, "targeted", undefined, !!hold.target.site && !dose ? pendingCalendar.span.start : undefined);
      // selectsHoldCalendar already witnesses the measured Amount and
      // the original Clock/Window, rather than inferring them from the Day.
      const signedCalendarPosition = compoundCalendar && directives[0].explicit && !directives[0].dependent &&
        !directives[0].complementRelation && action.force === AdviceForce.Warning && action.polarity === AdvicePolarity.Negate &&
        (hold.target.clockWindow ? "window" : hold.target.timeOfDay?.length === 1 ? "clock" : undefined);
      if (!signedCalendarPosition) return calendar;
      const key = calendar.key + "|pending-signed-calendar:" + signedCalendarPosition;
      return { ...calendar, signedCalendarPosition, key, countFreeKey: key };
    }
    if (clockTarget) return pendingMeasuredClock(open, pendingCalendar, hold.target.timeOfDay!);
    const key = open.key + "|calendar-hold";
    return { ...open, calendarHold: "open",
      key, countFreeKey: key };
  }
  const closed = selectedActionEnd(sign, action);
  const nominalSite = action.args[0];
  const followingSite = action.args.length === 2 ? action.args[1] : undefined;
  const wholeSiteNominal = action.args.length === 1 && nominalSite?.span?.end === action.span.end;
  const separateSite = dose?.value !== undefined && followingSite?.role === AdviceArgumentRole.Site &&
    followingSite.coding?.code === hold.target.site?.coding?.code &&
    followingSite.span?.end === action.span.end && nominalSite?.span &&
    nominalSite.span.end <= followingSite.span.start;
  // A closed medication noun can qualify the exact anatomy the
  // original withholding daughter selected. Neither the Site nor its
  // unit-only or measured Dose may be reapplied as an independent fact.
  const siteQualifiedDoseNoun = !!dose?.unit && onlyProcedureFields(dose, ["unit", "value"]) &&
    (dose.value === undefined || Number.isFinite(dose.value) && dose.value > 0) &&
    Boolean(hold.target.site?.coding?.code) && onlyProcedureFields(hold.target, ["dose", "site"]) &&
    !hold.adviceOnly && !hold.calendarAdviceOnly && closed &&
    hold.frame.predicate.semanticClass === "withhold-administration" &&
    selectedActionOrigin(hold.frame) === selectedActionOrigin(action) &&
    action.force === AdviceForce.Sequence && !action.polarity && !action.modality &&
    (nominalSite?.role === AdviceArgumentRole.Object || nominalSite?.role === AdviceArgumentRole.Theme) &&
    !nominalSite.relation && (wholeSiteNominal || separateSite) &&
    nominalSite.span && nominalSite.span.start >= directives[0].head.end;
  if (dose && !siteQualifiedDoseNoun) {
    // In an explicit prohibition the original comparative Amount remains
    // a signed argument. It can select its own Time without becoming an
    // exact Dose selector or an open calendar target.
    const comparableWarning = closed && sign.type === "instruction-sign" &&
      action.polarity === AdvicePolarity.Negate && action.force === AdviceForce.Warning &&
      directives[0].explicit && !directives[0].dependent;
    if (!dose.unit || dose.comparator && (!comparableWarning || dose.range) || action.modality ||
        selectedActionOrigin(hold.frame) !== selectedActionOrigin(action)) return;
    const sameSelectedQuantity = (quantity: AdviceArgument["quantity"]): boolean => {
      if (!quantity || quantity.unit !== dose.unit || quantity.comparator !== dose.comparator) return false;
      if (dose.range) return Number.isFinite(dose.range.low) && Number.isFinite(dose.range.high) &&
        quantity.range?.low === dose.range.low && quantity.range?.high === dose.range.high;
      return dose.value !== undefined && quantity.value === dose.value && !quantity.range;
    };
    const nominal = action.args[0];
    // The original withholding daughter can own the scalar selected
    // inside an otherwise uncoded Object. Its exact target is the source
    // authority; the review Action need not duplicate that Quantity.
    const selectedScalarNominal = !nominal?.conceptId && !nominal?.coding && !nominal?.relation && !nominal?.quantity &&
      !hold.calendarAdviceOnly && !hold.clockWindowRange && onlyProcedureFields(hold.target, ["dose"]) &&
      dose.value !== undefined && !dose.range && !dose.comparator;
    // A selected dose noun and a negative Action select the same typed
    // Amount port whether it is a single value or an authored interval.
    const typedNominal = (sign.type === "instruction-sign" || sign.type === "head-complement-phrase") &&
      hold.frame.predicate.semanticClass === "withhold-administration" && !hold.adviceOnly &&
      !action.polarity && action.force === AdviceForce.Sequence && action.args.length === 1 &&
      (nominal?.role === AdviceArgumentRole.Object || nominal?.role === AdviceArgumentRole.Theme) &&
      nominal.span?.end === action.span.end &&
      ((nominal.conceptId === "medication-dose" || nominal.conceptId === "product") &&
        sameSelectedQuantity(nominal.quantity) || selectedScalarNominal);
    let measuredNegative = false;
    if (sign.type === "instruction-sign" && action.polarity === AdvicePolarity.Negate &&
        action.force === AdviceForce.Warning)
      for (const arg of action.args)
        if (arg.role === AdviceArgumentRole.Amount && sameSelectedQuantity(arg.quantity)) { measuredNegative = true; break; }
    const directionalAdvice = closed && hold.adviceOnly && hold.target.timeOfDay?.length === 1 &&
      sign.type === "instruction-sign" && action.args.length === 2 && !action.polarity &&
      nominal.role === AdviceArgumentRole.Object && terminalDirectionalClock(action, time) &&
      time.normalized === hold.target.timeOfDay[0] &&
      (action.force === AdviceForce.Warning ||
        action.force === AdviceForce.Sequence && hold.frame.predicate.semanticClass === "withhold-administration");
    if (!typedNominal && !measuredNegative && !directionalAdvice) return;
  }
  const high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (selectedActionOrigin(directives[0].frame) !== selectedActionOrigin(action) ||
      action.span.start !== sign.tokens[0].sourceStart || !closed && action.span.end < high) return;
  let pendingEnd: number | undefined, pendingTime: AdviceArgument | undefined, pendingSignedDay = false;
  if (!closed) {
    pendingTime = solePendingTimeArgument(action, high);
    const pendingDays = !pendingTime ? pendingSignedWeekdayTime(action, high) : undefined;
    if (!pendingTime && !pendingDays) return;
    if (!pendingTime) pendingTime = pendingDays!.terminal;
    pendingEnd = action.span.end;
    pendingSignedDay = !!dose && action.polarity === AdvicePolarity.Negate &&
      action.force === AdviceForce.Warning && pendingTime.relation === AdviceRelation.On &&
      isWeekdayTimeArgument(pendingTime) && !hold.adviceOnly && !hold.target.hasUnconsumedSource &&
      ((pendingDays ? action.args.length === 1 + pendingDays.count : action.args.length === 2) &&
          onlyProcedureFields(hold.target, ["dose"]) ||
        !pendingDays && selectedMeasuredDaypart(action, hold.target, high));
    if (!pendingSignedDay && !withholding[0].target.when?.length &&
        !withholding[0].target.timeOfDay?.length) return;
  }
  const closure = selectedDirectiveClosure(sign);
  if (pendingEnd === undefined ? !closure.closed : closure.heads.length !== 1) return;
  const target = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, true, sign.tokens.length, false, undefined, pendingEnd, "target", action.polarity === AdvicePolarity.Negate ? true : undefined);
  if (pendingEnd === undefined && unboundWithholdingAction(action, hold)) {
    return withUnboundWithholdingTarget(target);
  }
  if (!dose || siteQualifiedDoseNoun) {
    // The same authored incomplete interval selected by the original
    // withholding equation can cross its real independent boundary.
    // The receiver still chooses a compatible measured standing owner.
    if (pendingEnd === undefined && !hold.adviceOnly && !hold.calendarAdviceOnly &&
        !action.modality && selectedActionOrigin(hold.frame) === selectedActionOrigin(action) &&
        hold.clockWindowRange?.end === high && incompleteWithholdingWindow(hold))
      return retainAuthoredProcedureWindow(target);
    if (pendingEnd !== undefined && pendingTime &&
        (pendingTime.relation === AdviceRelation.On && !hold.adviceOnly ||
          pendingTime.relation === AdviceRelation.Until && !!hold.adviceOnly) &&
        isClockTimeArgument(pendingTime) && !hold.requiresNegation &&
        !action.modality && hold.target.timeOfDay?.length)
      return pendingMeasuredClock(target, pendingTime, hold.target.timeOfDay);
    return withPositionedWithhold(target, pendingEnd === undefined &&
      !hold.adviceOnly && !hold.requiresNegation && !action.modality &&
      !!(hold.target.when?.length || hold.target.timeOfDay?.length));
  }
  if (pendingEnd !== undefined) {
    if (pendingSignedDay) {
      const key = target.key + "|pending-signed-day";
      return { ...target, calendarHold: "open", measuredProhibition: ProhibitionSlot.Head, key, countFreeKey: key };
    }
    if (!target.signedNegative || !pendingTime || !hold.target.timeOfDay?.length) return;
    return pendingMeasuredClock(target, pendingTime, hold.target.timeOfDay);
  }
  if (hold.frame.predicate.semanticClass === "withhold-administration" && !hold.adviceOnly && !action.polarity) {
    const key = target.key + "|measured-withhold-target";
    return { ...target, key, countFreeKey: key, measuredWithholdTarget: true, measuredProhibition: ProhibitionSlot.Head };
  }
  const key = target.key + "|measured-prohibition";
  return { ...target, key, countFreeKey: key, measuredProhibition: ProhibitionSlot.Head };
}

/** A closed ancillary command has an original Action and Directive,
 * but no Dose, Method, Event, or independent clinical receiver. It can
 * supply a conjunct of a selected signed target without becoming a dose. */
/** Signed projection begins at the actual complete explicit Directive.
 * The registered coordination equation, not this read, selects its peer. */
function explicitProhibitionSource(sign: HpsgSign, context: HpsgClauseContext | undefined,
  scalar?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  // A complete negative clause with no adjacent authored alternative
  // keeps its own ordinary receiver; this sparse lexical role is for the
  // connector immediately next to its original selected Directive.
  const next = context?.tokens[sign.span.end], peerStart = context?.tokens[sign.span.end + 1]?.sourceStart;
  const action = sign.synsem.valence.instructionActions?.[0];
  let observed = !!action && !!selectedSignedActionContinuations(context?.deps)?.firsts.has(selectedActionOrigin(action));
  const operator = next && coordinationConnectorKind(normalizeTokenLower(next));
  if (!observed && (!context || peerStart === undefined ||
      operator !== "disjunction" && operator !== "conjunction")) return;
  // The original construction still chooses and closes the actual peer.
  if (!observed) for (const peer of framesStartingAt(context!, peerStart!)) {
    if (peer.span.start === peerStart && ((operator === "disjunction" ||
        intrinsicActionDirective(peer)?.dependent || context!.clinicalCache.scopedSignedRoots?.has(sign.span.start) ||
        operator === "conjunction" && measuredProcedureWarning(action) && hasSignedLocalRoute(context!, peer)) &&
        acceptsInheritedNegation(peer, true) ||
        // A delimited conjunct already has an outer recipient (including
        // a fronted Clock). Its two explicit warnings coordinate there.
        (operator === "disjunction" || !peer.polarity || context!.tokens[sign.span.start - 1]?.kind !== LexKind.Separator) &&
        explicitIndependentDirective(peer))) {
      observed = true;
      break;
    }
  }
  if (!observed) return;
  const owned = completeExplicitProhibition(sign);
  if (owned === undefined) return;
  return signedAlternativeScope(scalar ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 1, owned, false, sign.tokens.length, false), "governor");
}

/** Projection observes a discharged selected Event, not a second potential
 * action or schedule. Positive and negative directive receivers use the
 * same native argument identity. */
function ownsLocalDirectiveEvents(events: HpsgSynsem["cont"]["eventSelections"],
  frame: AdviceFrame, directive: NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>[number] | undefined, end: number): boolean {
  if (!events?.length || !directive) return false;
  let argumentsByOwner: Set<AdviceArgument> | undefined;
  for (const event of events) {
    const args = event.arguments;
    if (event.representation !== "instruction" || event.owner !== frame || !args?.length ||
        event.administration || event.timing || event.condition || event.initialActivity ||
        event.source.start < directive.head.end || event.source.end > end) return false;
    if (args.length === 1 && events.length === 1) return frame.args.indexOf(args[0]) >= 0;
    const selected = argumentsByOwner ??= new Set(frame.args);
    for (const arg of args) if (!selected.has(arg)) return false;
  }
  return true;
}

/** The selected negative head exists independently of an OR or an Amount.
 * Its lexical directive must be complete on this very source occurrence. */
export function completeExplicitProhibition(sign: HpsgSign): number | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const frame = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  const first = sign.tokens[0], last = sign.tokens[sign.tokens.length - 1];
  if (!frame || !directive || !directive.explicit || directive.dependent || directive.complementRelation ||
      directive.unresolvedCoordinationTail || intrinsicActionDirective(frame)?.explicit !== true ||
      frame.force !== AdviceForce.Warning || frame.polarity !== AdvicePolarity.Negate ||
      !first || !last || frame.span.start !== first.sourceStart || frame.span.end !== last.sourceEnd ||
      valence.instructionActions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      selectedActionOrigin(directive.frame) !== selectedActionOrigin(frame) ||
      !onlyProcedureFields(head, ["method", "route"]) || head.method && head.method.headClass !== "procedure" ||
      !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives", "instructions", "instructionWithholding"]) ||
      !onlyProcedureFields(cont, ownsLocalDirectiveEvents(cont.eventSelections, frame, directive, last.sourceEnd)
        ? ["clauseKind", "eventSelections"] : ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      !selectedDirectiveClosure(sign).closed) return;
  // A negative Method can also project its own selected Site onto
  // the latent target without opening an independent restriction.
  const withholding = valence.instructionWithholding;
  if (withholding?.length && (withholding.length !== 1 || !localNegativeWithholding(withholding[0], frame))) return;
  // A provisional Object covering a separately signed, unresolved operand
  // is not one closed scope owner. Its original opaque coordinate survives.
  if (directive.directObjectCoordinations) for (const peer of directive.directObjectCoordinations)
    if (peer.signedPeer && frame.args.indexOf(peer.argument) >= 0) return;
  return scalarSourceOwned(sign);
}

function acceptsSignedClockArgument(sign: HpsgSign): boolean {
  // An independent negative necessity already owns its own calendar.
  return !sign.synsem.head.method && !sign.synsem.head.route && !selectedNegativeNecessityCalendar(sign);
}

/** A surfaced Point can select this signed Action; it has no executable
 * schedule and does not manufacture a withholding dose or a PRN receiver. */
export function signedClockArgumentOwner(sign: HpsgSign, scalar?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  if (!acceptsSignedClockArgument(sign)) return;
  const owned = completeExplicitProhibition(sign);
  if (owned === undefined) return;
  return clockSourceRole(scalar ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 1, owned, true, sign.tokens.length, false, undefined, undefined,
    "target", true), "signed-recipient");
}

/** Expose the exact original recurrence port while lexical sources still
 * cannot select their actual signed receiving Action. */
export function signedLocalCadenceSource(context: HpsgClauseContext, sign: HpsgSign): boolean {
  if (sign.type !== "schedule-sign") return false;
  const source = scalarScopeConstraint(sign, context.options, context);
  return source?.kind === "scalar-unification" && source.procedureCadence === "operand";
}

function signedAlternativeScope(value: ScalarUnificationConstraint,
  role: NonNullable<ScalarUnificationConstraint["signedAlternative"]>,
  marker?: HpsgSynsem["cont"]["coordinationMarker"]): ScalarUnificationConstraint {
  const key = value.key + "|signed-alternative:" + role;
  if (marker && !marker.implicit && marker.sourceRange) {
    const full = key + "|" + marker.coordination;
    return { ...value, key: full, countFreeKey: full, signedAlternative: role, pendingActionOperator: marker.coordination };
  }
  return { ...value, key, countFreeKey: key, signedAlternative: role };
}
function acceptsInheritedNegation(frame: AdviceFrame, coordinated = false): boolean {
  const directive = intrinsicActionDirective(frame);
  return !!directive && !directive.explicit && (coordinated || !directive.dependent) && !directive.complementRelation &&
    !frame.polarity && !frame.modality;
}

/** Sparse nomination only. The original coordination still proves
 * polarity, attachment and the actual Site or measured argument. */
export function signedModifierPeer(sign: HpsgSign, alternative: boolean, recurrence: boolean): boolean {
  const action = sign.synsem.valence.instructionActions?.[0];
  if (!action) return false;
  if (action.polarity === AdvicePolarity.Negate)
    return !!signedClockArgumentOwner(sign) || recurrence && alternative &&
      !!sign.synsem.valence.instructionWithholding?.[0]?.target.dose;
  return alternative && sign.type === "method-sign" && action.args.length === 1 &&
    action.args[0].role === AdviceArgumentRole.Site && acceptsInheritedNegation(action);
}

function explicitIndependentDirective(frame: AdviceFrame): boolean {
  const head = intrinsicActionDirective(frame);
  return !!head?.explicit && !head.dependent && !head.complementRelation &&
    (!frame.polarity && !frame.modality || frame.polarity === AdvicePolarity.Negate && frame.force === AdviceForce.Warning);
}

function explicitNegativeGovernor(frame: AdviceFrame): boolean {
  return frame.polarity === AdvicePolarity.Negate && intrinsicActionDirective(frame)?.explicit === true;
}

function measuredProcedureWarning(frame: AdviceFrame | undefined): boolean {
  return !!frame && explicitNegativeGovernor(frame) && frame.force === AdviceForce.Warning &&
    frame.predicate.semanticClass !== "administration" && frame.predicate.semanticClass !== "withhold-administration" &&
    frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity && arg.span);
}

/** A lexical peer with no selected dose can retain its authored Route
 * inside the already signed program. Ask the actual Route lexicon for
 * the same source/code the original signed Method will require. */
function hasSignedLocalRoute(context: HpsgClauseContext, frame: AdviceFrame): boolean {
  const head = intrinsicActionDirective(frame), route = frameActionDefinition(frame, context.options)?.verbRouteHint;
  if (!route || !head || head.head.start !== frame.span.start || head.head.end !== frame.span.end ||
      frame.args.length || !acceptsInheritedNegation(frame, true)) return false;
  const end = exactSourceTokenIndex(context.tokens, "ends", head.head.end);
  return end >= 0 && explicitRouteEnd(context, end + 1, false, route) !== undefined;
}

/** A peer is selected by the original negative governor and coordinator. */
function signedPeerAdmission(sign: HpsgSign, frame: AdviceFrame, context?: HpsgClauseContext) {
  const prior = context?.tokens[sign.span.start - 1];
  const list = selectedSignedActionContinuations(context?.deps);
  const certified = list?.peers.has(selectedActionOrigin(frame));
  const operator = prior && coordinationConnectorKind(normalizeTokenLower(prior));
  const optional = !!context?.clinicalCache.compatibleSignedIncoming?.has(sign.span.start);
  if (!context) return;
  const previous = context.tokens[sign.span.start - 2];
  const measuredRoute = operator === "conjunction" && previous &&
    actionValencesEndingAtSource(context, previous.sourceEnd).some(({ frame }) => measuredProcedureWarning(frame)) &&
    hasSignedLocalRoute(context, frame);
  const ordinary = operator === "disjunction" || operator === "conjunction" &&
    (intrinsicActionDirective(frame)?.dependent || measuredRoute);
  if (!certified && !ordinary && !optional) return;
  const directlyGoverned = previous && actionValencesEndingAtSource(context, previous.sourceEnd).some(({ frame }) =>
    explicitNegativeGovernor(frame));
  const ordinaryAdmission = ordinary && (directlyGoverned || context.clinicalCache.signedCoordinationIncoming?.has(sign.span.start) ||
    operator === "disjunction" && context.clinicalCache.signedModifierLinks?.incoming.has(sign.span.start));
  if (!certified && !ordinaryAdmission && !optional) return;
  return { role: directlyGoverned ? "action" as const : "peer" as const, certified, tail: list?.opaqueEnds.get(selectedActionOrigin(frame)),
    optional: !certified && !ordinaryAdmission && optional };
}

/** A complete Action may retain its literal arguments or local
 * preparation Amount under the same original signed coordination. */
function selectedProhibitionPeer(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const frame = sign.synsem.valence.instructionActions?.[0];
  const admission = frame && signedPeerAdmission(sign, frame, context);
  if (!admission) return;
  const { head, valence, cont, nonlocal } = sign.synsem;
  const localBinding = head.dose?.actionBinding;
  const localPreparation = admission.certified && localBinding?.preparation && !localBinding.administration &&
    selectedActionOrigin(localBinding.frame) === selectedActionOrigin(frame) &&
    localBinding.argument.role === AdviceArgumentRole.Amount && !!localBinding.argument.quantity &&
    frame.args.indexOf(localBinding.argument) >= 0;
  // A complete lexical administration can carry its own dormant
  // negation requirement. It is not an independent withholding effect.
  const pending = valence.instructionWithholding?.length === 1 && valence.instructionWithholding[0];
  const dormant = pending && pending.requiresNegation && pending.targetComplete && !pending.adviceOnly &&
    selectedActionOrigin(pending.frame) === selectedActionOrigin(frame) &&
    onlyProcedureFields(pending.target, []) && pending.targetSource?.length === 1 &&
    pending.targetSource[0].start === frame.span.start && pending.targetSource[0].end === frame.span.end;
  const frames = valence.instructionActions, heads = valence.instructionDirectives;
  const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const locallySelected = ownsLocalDirectiveEvents(cont.eventSelections, frame, heads?.[0], end);
  // The lexical Action can end before its own registered Result. Only
  // that actual outstanding argument allows an open peer; it cannot
  // inherit polarity before the ordinary Result complement closes it.
  let pendingResult: TextRange | undefined;
  if (frame.span.end > end && frames?.length === 1 && heads?.length === 1) {
    for (const argument of frame.args) {
      const range = argument.span;
      if (!range || range.end <= end) continue;
      if (pendingResult || range.start < end || range.end !== frame.span.end || !courseResultArgument(argument)) return;
      pendingResult = range;
    }
  }
  if (frames?.length !== 1 || heads?.length !== 1 || heads[0].explicit ||
      heads[0].complementRelation || heads[0].frame !== frames[0] || !acceptsInheritedNegation(frames[0], true) ||
      !onlyProcedureFields(head, localPreparation ? ["method", "route", "dose"] : ["method", "route"]) ||
      !onlyProcedureFields(valence, localPreparation ? ["instructionActions", "instructionDirectives", "instructions",
        "instructionAmounts", "temporal"] : dormant
        ? ["instructionActions", "instructionDirectives", "instructions", "instructionWithholding"]
        : ["instructionActions", "instructionDirectives", "instructions"]) ||
      !onlyProcedureFields(cont, locallySelected ? ["clauseKind", "eventSelections"] : ["clauseKind"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) ||
      !pendingResult && !selectedDirectiveClosure(sign).closed) return;
  const owned = scalarSourceOwned(sign), selectedFrame = frames[0];
  const { tail, certified } = admission;
  if (owned === undefined || selectedFrame.span.start !== sign.tokens[0].sourceStart ||
      selectedFrame.span.end !== end && !pendingResult && (!certified || !tail ||
        !equalStructuredValues(selectedOpaqueActionEnd(valence, heads[0], end), tail))) return;
  const base = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, false, sign.tokens.length, false);
  // The same registered verb property used by sharedWarningRoute.
  const selected = signedAlternativeScope(withSignedRoute(base, frameActionDefinition(frame, context?.options)?.verbRouteHint), admission.role);
  if (!pendingResult) {
    // Being an admissible finite peer does not erase the same original Action's
    // ordinary independent receipt; the selected directive decides its scope.
    const ancillary = admission.optional && ancillaryDirectiveOperand(sign, context?.options, context);
    const peer = ancillary ? signedAlternativeScope(withSignedRoute(ancillary, selected.signedRouteCode), admission.role) : selected;
    const duration = selectedFrame.args[selectedFrame.args.length - 1];
    if (duration?.role !== AdviceArgumentRole.Duration || duration.relation !== AdviceRelation.For ||
        !duration.quantity || !duration.span || duration.span.start < selectedFrame.span.start ||
        duration.span.end !== end || selectedFrame.args.some(arg => arg.role === AdviceArgumentRole.Time ||
          arg.role === AdviceArgumentRole.Condition || arg.role === AdviceArgumentRole.Amount)) return peer;
    const key = peer.key + "|signed-local-duration";
    return { ...peer, postposedMedicationAdvice: "duration", key, countFreeKey: key };
  }
  const key = selected.key + "|pending-signed-result:" + pendingResult.start + ":" + pendingResult.end;
  return { ...selected, key, countFreeKey: key, pendingSignedResult: pendingResult };
}

function independentBareSignedAction(frame: AdviceFrame): boolean {
  const semantic = frame.predicate.semanticClass;
  return frame.polarity === AdvicePolarity.Negate && !frame.args.length &&
    explicitIndependentDirective(frame) && semantic !== "administration" &&
    semantic !== "withhold-administration" && semantic !== "repeat" && semantic !== "stop";
}

function signedExplicitPeer(sign: HpsgSign, context: HpsgClauseContext | undefined,
  scalar?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const frame = valence.instructionActions?.length === 1 && valence.instructionActions[0];
  const connector = context?.tokens[sign.span.start - 1];
  const operator = connector && coordinationConnectorKind(normalizeTokenLower(connector));
  if (!frame || !explicitIndependentDirective(frame) || operator !== "disjunction" && operator !== "conjunction") return;
  // An ordinary measured administration can also coordinate a warning.
  // Only a signed governor selects the explicit peer through conjunction.
  const linked = context?.clinicalCache.signedModifierLinks?.incoming.has(sign.span.start);
  if (operator === "conjunction" && !(linked && frame.polarity === AdvicePolarity.Negate)) {
    const prior = context?.tokens[sign.span.start - 2];
    if (!context || !prior || !actionValencesEndingAtSource(context, prior.sourceEnd).some(({ frame }) => {
      if (explicitNegativeGovernor(frame)) return true;
      // A dependent conjunct can carry the signed list up to this
      // boundary. The explicit peer still owns its own polarity.
      return intrinsicActionDirective(frame)?.dependent && acceptsInheritedNegation(frame, true) &&
        context.clinicalCache.signedCoordinationIncoming?.has(exactSourceTokenIndex(context.tokens, "starts", frame.span.start));
    })) return;
  }
  if (frame.polarity === AdvicePolarity.Negate) {
    // A separately signed peer keeps its original measured source; the
    // marked left Action supplies neither its polarity nor its recurrence.
    if (operator === "disjunction" && linked &&
        scalar?.measuredProhibition && scalar.directiveScope === "target" && scalar.pendingEnd === undefined &&
        selectedDirectiveClosure(sign).closed)
      return signedAlternativeScope(scalar, "explicit-peer");
    const owned = completeExplicitProhibition(sign);
    if (owned === undefined) return;
    const peer = signedAlternativeScope(scalarConstraint(sign.type, signTraits(sign), false, false,
      false, false, cont.clauseKind, 1, owned, false, sign.tokens.length, false, undefined, undefined,
      "target", true), "explicit-peer");
    // Preserve both obligations on the same explicit peer. Its own
    // recurrence closes before coordination can select the full Action.
    if (linked && valence.instructionWithholding?.[0]?.target.site && acceptsSignedClockArgument(sign))
      return clockSourceRole(peer, "signed-recipient");
    return operator === "disjunction" && independentBareSignedAction(frame) ? withIndependentSignedPeer(peer) : peer;
  }
  if (!onlyProcedureFields(head, ["method", "route"]) || head.method && head.method.headClass !== "procedure" ||
      !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives", "instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      valence.instructionDirectives?.length !== 1 || valence.instructionDirectives[0].frame !== frame ||
      frame.span.start !== sign.tokens[0].sourceStart ||
      frame.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd || !selectedDirectiveClosure(sign).closed) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const selected = signedAlternativeScope(scalar ?? scalarConstraint(sign.type, signTraits(sign), false, false,
    false, false, cont.clauseKind, 1, owned, false, sign.tokens.length, false), "explicit-peer");
  return operator === "conjunction" && selectedBoundedAvoidanceNominal(frame)
    ? ownedAvoidanceWarning(selected, frame.span) : selected;
}

function signedAlternativePeer(value: ScalarUnificationConstraint): boolean {
  // An OR retained inside this operand cannot also mark its governor.
  if (value.originalCoordinationMarker && value.signedAlternative === "peer") return false;
  return value.signedAlternative === "explicit-peer" || !value.pendingSignedResult && !value.pendingSiteHead && value.selectedProcedureSite !== "pending" &&
    (value.signedAlternative === "action" || value.signedAlternative === "peer") || !!value.localMeasuredAdviceTarget && value.members === 1 && value.pendingEnd === undefined &&
    !value.directiveScope && !value.preparationBinding && value.scopeOwner;
}
function signedAlternativeGovernor(value: ScalarConstraintFields): boolean {
  return value.signedAlternative === "governor" || value.signedAlternative === "closed-action" ||
    !!value.measuredProhibition && !(value.measuredProhibition & ProhibitionSlot.Need) && !!value.signedNegative && value.members === 1 && value.pendingEnd === undefined;
}
/** A completed calendar restriction already has an ordinary AND
 * receiver. Do not nominate the same marker as its signed continuation;
 * the original OR remains available. */
function signedMarkerRoles(value: ScalarConstraintFields): number {
  return signedAlternativeGovernor(value) ? SignedAlternativeMarkerRole |
    (value.calendarHold !== "direct-target" ? DirectiveMarkerFromLeft : 0) : 0;
}

function composeSignedAlternative(a: IndependentActionInput, b: IndependentActionInput): ScalarUnificationConstraint | undefined {
  if (a.kind !== "scalar-unification") return;
  const marker = b.kind === "conjunction-marker" || b.kind === "scalar-unification" &&
    b.signedAlternative === "connector" ? b : undefined;
  if (marker && (signedMarkerRoles(a) &
      (marker.kind === "conjunction-marker" ? DirectiveMarkerFromLeft : SignedAlternativeMarkerRole))) {
    const mark = selectSchema(a.traits, marker.kind === "conjunction-marker"
      ? SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.marker : marker.traits);
    if (mark?.construction.kind !== "head-marker" || mark.construction.headSide !== "left") return;
    const operand = signedAlternativeScope(scalarConstraint(mark, a.traits | SIGN_TRAIT_BITS.marked,
      false, false, false, false, a.clause, a.members, a.owned + marker.owned, true,
      a.sourceWidth + marker.sourceWidth, false, undefined, undefined, "target", true), "marked");
    return a.calendarHold === "direct-target" ? calendarState(operand, "direct-target") : operand;
  }
  if (b.kind !== "scalar-unification") return;
  if (a.signedAlternative === "list-connector" && signedAlternativePeer(b)) {
    const mark = selectSchema(a.traits, b.traits);
    if (mark?.construction.kind !== "head-marker" || mark.construction.headSide !== "right") return;
    const marked = scalarConstraint(mark, b.traits | SIGN_TRAIT_BITS.marked,
      false, false, false, false, b.clause, b.members, a.owned + b.owned, true,
      a.sourceWidth + b.sourceWidth, false);
    const selected = signedAlternativeScope(withSignedRoute(marked, b.signedRouteCode), "right-marked");
    if (b.postposedMedicationAdvice !== "duration") return selected;
    const key = selected.key + "|signed-local-duration";
    return { ...selected, postposedMedicationAdvice: "duration", key, countFreeKey: key };
  }
  const leftGovernor = signedAlternativeGovernor(a);
  const rightMarked = leftGovernor && b.signedAlternative === "right-marked";
  if (!rightMarked && (a.signedAlternative !== "marked" || !signedAlternativePeer(b))) return;
  const marked = SIGN_TRAIT_BITS["marked-action"];
  const selected = selectSchema(a.traits | (rightMarked ? 0 : marked),
    b.traits | (rightMarked ? marked : 0), undefined, undefined, false);
  if (selected?.construction.operation !== "coordinate-actions") return;
  const cadencedPeer = b.signedAlternative === "peer" && b.procedureCadence === "bound";
  // The marked group keeps the measured peer's original administration
  // head for its local adjunct, but is not itself a positive Dose.
  let traits = (a.traits | b.traits) & ~(SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.dose |
    SIGN_TRAIT_BITS["administration-head"] | SIGN_TRAIT_BITS["method-specialization"]);
  if (cadencedPeer) traits |= b.traits & SIGN_TRAIT_BITS["administration-head"];
  const positivePeer = b.signedAlternative === "explicit-peer" && !b.signedNegative;
  const coordinated = withDirectiveCoordination(scalarConstraint(selected, traits,
    false, false, false, false, a.clause, a.members + b.members, a.owned + b.owned, true,
    a.sourceWidth + b.sourceWidth, false, undefined, undefined, positivePeer ? undefined : "target",
    positivePeer ? undefined : true), "coordinated");
  // An affirmative peer ends the negative group. An explicit negative
  // peer starts its own scope, but its original Action still receives the
  // next selected coordinator in the now complete signed group.
  if (positivePeer) {
    const advice = retainIndependentAdvice(coordinated, true);
    return b.closedAvoidanceWarning ? ownedAvoidanceWarning(advice, b.closedAvoidanceWarning) : advice;
  }
  // The selected measured peer is a conjunct just like an unmeasured peer.
  // The completed coordination can receive the next original coordinator.
  const signed = signedAlternativeScope(withSignedRoute(coordinated, b.signedRouteCode), "closed-action");
  const result = a.calendarHold === "direct-target" ? calendarState(signed, "direct-target") : signed;
  if (cadencedPeer) return procedureCadenceState(result, "bound");
  if (b.localMeasuredAdviceTarget) {
    const key = result.key + "|measured-prohibition:bare";
    return { ...result, key, countFreeKey: key, measuredProhibition: ProhibitionSlot.Head };
  }
  if (b.postposedMedicationAdvice === "duration") {
    const key = result.key + "|bound-medication-warning";
    return { ...result, postposedMedicationAdvice: "bound", key, countFreeKey: key };
  }
  if (!(b.traits & SIGN_TRAIT_BITS.dose) && !b.measuredProhibition &&
      (b.localAdjunctSlots ?? 0) & ProhibitionSlot.Cadence)
    return withSignedLocalAdjunctSlots(result, ProhibitionSlot.Cadence);
  return result;
}

/** A relative activity may select a product or site. Keep an activity
 * with its own material link on the Action/Method/Material production. */
function adjoiningProcedureActivity(context: HpsgClauseContext | undefined, end: number): boolean {
  const words = context?.clinicalCache.eventDaughters?.words;
  if (!words) return false;
  for (const link of words[end] ?? []) {
    const syntax = link.synsem.cont.eventSyntax;
    if (syntax?.kind !== "head" || syntax.heads.length !== 1) continue;
    const relation = syntax.heads[0].relation;
    if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) continue;
    for (const activity of words[link.span.end] ?? []) {
      if (activity.type !== "event-nominal-sign") continue;
      for (const complement of words[activity.span.end] ?? []) {
        const material = complement.synsem.cont.eventSyntax;
        if (material?.kind === "head" && material.heads[0]?.relation === AdviceRelation.With) return false;
      }
    }
    return true;
  }
  return false;
}

/** Non-ranking incidence proof shared by local care cadence readers.
 * The registered receiver still consumes the actual connective and independently measured daughter. */
function hasTerminalMeasuredCadenceConjunct(context: HpsgClauseContext, at?: number): boolean {
  const connector = at === undefined ? undefined : context.tokens[at];
  if (at === undefined || !connector || coordinationConnectorKind(normalizeTokenLower(connector)) !== "conjunction")
    return false;
  const successor = context.tokens[at + 1];
  if (!successor) return false;
  const terminal = afterSentenceBoundary(context, context.limit) ? context.limit - 1 : context.limit;
  for (const { frame, dose } of coveringActionValences(context, successor.sourceStart, successor.sourceEnd)) {
    const binding = dose?.actionBinding, amount = binding?.argument.span;
    if (frame.span.start !== successor.sourceStart || frame.polarity || frame.modality ||
        dose?.attachmentClass !== "administration" || binding?.frame !== frame || binding.preparation ||
        !amount || amount.start <= frame.span.start) continue;
    const end = exactSourceTokenIndex(context.tokens, "ends", amount.end);
    if (end > at && closedCadenceNominalEnd(context, end + 1) === terminal) return true;
  }
  return false;
}

function ancillaryDirectiveOperand(sign: HpsgSign, options?: ParseOptions, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const frame = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  const definition = frame && frameActionDefinition(frame, options);
  const sequence = frame?.force === AdviceForce.Sequence && frame.predicate.semanticClass !== "administration";
  // A selected local indication can precede a separate guarded instruction.
  // Only the closed dependent source is advice; its own recurrence, limit
  // and any not-yet-consumed original daughter remain with Repeat.
  const impliedActivity = definition?.argumentParserConfig?.implicitMatchedConcept;
  const terminalRepeat = sequence && frame.predicate.semanticClass === "repeat" && !frame.args.length && context &&
    sign.span.end > sign.span.start && frame.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
    (sign.span.end === context.tokens.length || afterSentenceBoundary(context, sign.span.end + 1)) &&
    !hasCadenceOrLimit(context, sign.span.end) && selectedDirectiveClosure(sign).closed;
  const guard = terminalRepeat ? precedingConditionHead(context!, sign.span.start) : -1;
  const treatmentFollowUp = sequence && (guard > 0 && prnNominalOwnsUnresolvedToken(context!, guard - 1) ||
    frame.predicate.semanticClass === "stop" && directive?.safetyScopeTarget && impliedActivity &&
      frame.args.length === 1 && frame.args[0].role === AdviceArgumentRole.Activity &&
      frame.args[0].conceptId === impliedActivity);
  const followUp = sequence && (isFollowUpAction(frame) ||
    !!treatmentFollowUp && !!context && conditionalDirectiveBoundaryAt(context, sign.span.start));
  // An undosed procedure can select this closed window even when the same
  // lexical definition also offers a different measured administration.
  const localClockWindow = sequence && !followUp && frame.args.length === 1 &&
    isSelectedAuthoredClockWindow(frame.args[0]) && frame.args[0].span?.end === frame.span.end;
  // A condition-capable verb can select a non-medication object instead.
  // Its registered medication effect stays unavailable absent its actual
  // withholding valence. Ordinary procedure Actions keep their existing port.
  const lexicalWarning = frame?.force === AdviceForce.Warning && !frame.args.length &&
    frame.predicate.semanticClass === "procedure" && definition?.procedural;
  // A Duration nominal can take local Time or Activity. Before an
  // overt sequence it can also complete the preceding administration.
  // The actual recipient and link are selected by the utterance.
  const cache = context?.clinicalCache;
  const duration = sequence && frame.args.length === 1 && durationProcedure(sign.synsem) === frame;
  const localProcedure = sequence && (frame.predicate.semanticClass === "prepare" &&
      (!frame.args.length || !cache?.explicitPhaseSequence && frame.args.some(arg =>
        arg.role === AdviceArgumentRole.Container && (arg.conceptId || arg.coding?.code))) ||
    duration && (sign.span.start === 0
      ? cache?.lexicalCompanionTimeEnds?.has(sign.span.end) || adjoiningProcedureActivity(context, sign.span.end)
      : cache?.beforeOvertSequence?.has(frame.span.end)))
    ? independentNominalDirective(sign.synsem, options) : undefined;
  const locatedMeasuredMedium = sequence && selectedLocatedMaterialProcedure(sign.synsem, frame);
  // This registered Action already selected both of its local operands.
  // Its Activity and measured Duration are not timing on the adjacent dose.
  const args = frame?.args, measure = args?.[0], event = args?.[1];
  const relativeProcedure = sequence && ownsProcedureDisplacement(selectedLexicalActionDefinition(frame) ?? definition) && args?.length === 2 &&
    measure?.role === AdviceArgumentRole.Duration && measure.quantity && measure.span &&
    event?.role === AdviceArgumentRole.Activity && event.span && measure.span.end <= event.span.start &&
    event.span.end === frame.span.end && (event.relation === AdviceRelation.Before || event.relation === AdviceRelation.After);
  const cadenceEnd = sequence && context && sign.span.end < context.limit
    ? closedCadenceNominalEnd(context, sign.span.end) : undefined;
  const localCleanse = cadenceEnd !== undefined ? unmeasuredCleansingCadenceOwner(sign.synsem, options) : undefined;
  const localElapsed = context && !sign.span.start && cadenceEnd !== undefined &&
    elapsedManipulationCadenceOwner(sign.synsem);
  const elapsedCadence = localElapsed && context && hasTerminalMeasuredCadenceConjunct(context, cadenceEnd) ? localElapsed : undefined;
  const independent = !!lexicalWarning || !!(sequence && !followUp &&
    (elapsedCadence || relativeProcedure || locatedMeasuredMedium || localProcedure || localClockWindow || localCleanse || definition?.argumentParserConfig?.medicationConditionEffect ||
      // A measured Duration keeps a material procedure in its sequence
      // so that it can still receive the next authored Action.
      selectedMaterialAdvice(sign.synsem, frame, options) &&
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.quantity)));
  // The registered warning directive may select an authored predicate
  // without offering any executable medication target.
  const selectedNominal = frame && directAvoidanceNominal(frame);
  const sourceEnd = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  // The original signed Action can already own a closed opaque coordinate
  // and its exact wording. Only a bare signed Action with no selected
  // arguments contributes this receipt. An Action that already owns a
  // nominal can still select a larger coordinated Object in the original
  // construction; do not close that different reading as opaque advice.
  const signedOpaque = sign.type === "coordination-phrase" && directive?.explicit && !directive.dependent &&
    frame?.polarity === AdvicePolarity.Negate && !frame.args.length && sourceEnd !== undefined &&
    !!selectedOpaqueActionEnd(valence, directive, sourceEnd);
  const warning = !!(directive?.explicit && (directive.safetyScopeTarget || signedOpaque) &&
    frame?.force === AdviceForce.Warning && !valence.instructionWithholding?.length &&
    frame.predicate.semanticClass !== "administration" && frame.predicate.semanticClass !== "withhold-administration" &&
    standaloneWarningArguments(frame));
  const safety = warning || !!(sequence && !followUp && directive?.safetyScopeTarget);
  if ((sign.type !== "instruction-sign" && !(sign.type === "head-complement-phrase" && (independent || followUp || safety)) &&
       !(locatedMeasuredMedium && sign.type === "head-adjunct-phrase") && !(signedOpaque && warning)) ||
      !frame || !directive || frame.force !== AdviceForce.Instruction && !independent && !followUp && !safety ||
      frame.polarity && !signedOpaque || frame.modality ||
      valence.instructionActions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      directive.frame !== frame || !onlyProcedureFields(head, []) ||
      !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives", "instructions"]) ||
      !onlyProcedureFields(cont, locatedMeasuredMedium ? ["clauseKind", "eventSelections"] : ["clauseKind"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined || !selectedDirectiveClosure(sign).closed ||
      frame.span.start !== sign.tokens[0].sourceStart || !signedOpaque && frame.span.end !== sourceEnd ||
      !warning && hasDirectiveGovernor(valence.instructionActions)) return;
  const source = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, false, sign.tokens.length, false);
  if (signedOpaque) return warningPredicateTarget(source);
  if (warning) {
    // A warning with an original direct nominal can take a guard or coordinate
    // with an independently headed action without passing on its force.
    const localCadence = avoidanceObject(frame);
    const bounded = selectedBoundedAvoidanceNominal(frame);
    const operand = selectedNominal || localCadence || bounded ? retainIndependentAdvice(withDirectiveCoordination(source, "ancillary"), true) : source;
    const target = warningPredicateTarget(operand, selectedNominal || directAvoidanceNominal(frame, true) ? "nominal" : undefined);
    // The very same registered closed Object also licenses its own
    // recurrence. Keep both original ports on this Warning, never a Dose.
    return localCadence ? procedureCadenceState(target, "owner") :
      bounded ? ownedAvoidanceWarning(target, frame.span) : target;
  }
  const value = withDirectiveCoordination(source, "ancillary");
  const original = retainDeclaredSafetyScope(retainIndependentAdvice(retainRegisteredFollowUp(value, followUp), independent),
    safety);
  if (safety && sequence && frame.predicate.semanticClass === "stop" && !frame.args.length)
    return withTerminalCessation(original, frame.span);
  if (relativeProcedure) {
    const key = original.key + "|owned-relative-procedure-activity";
    return { ...original, ownsProcedureActivities: true, localProcedureActivity: "bound", key, countFreeKey: key };
  }
  const medium = locatedMeasuredMedium ? locatedMeasuredMedium.span : undefined;
  const advice = medium ? { ...original, locatedMeasuredMedium: medium,
    key: original.key + "|located-measured-medium:" + medium.start + ":" + medium.end,
    countFreeKey: original.countFreeKey + "|located-measured-medium:" + medium.start + ":" + medium.end } : original;
  // Both the original scalar source and its current reader need the
  // same nominal and the same already occupied calendar positions.
  const briefRetention = definition && briefPhysicalRetentionDuration(definition, frame.args);
  if (briefRetention && briefRetention === selectedActionLocalDuration(frame)) {
    const key = advice.key + "|brief-physical-retention";
    return { ...advice, briefPhysicalRetention: true, key, countFreeKey: key };
  }
  if (localClockWindow) {
    const closed = procedureCadenceState(advice, "bound", LocalProcedureCalendar.Clock);
    return retainAuthoredProcedureWindow(closed);
  }
  const owner = localProcedure ?? localCleanse ?? elapsedCadence ?? independentNominalDirective(sign.synsem, options);
  if (!owner) {
    // The registered instruction selected a qualitative Amount, not a
    // separate measurable dose. The coded independent row belongs to this
    // exact unscoped action; an opaque provider Object does not supply it.
    const row = valence.instructions?.length === 1 && valence.instructions[0];
    const arg = frame.args.length === 1 && frame.args[0];
    if (frame.force === AdviceForce.Instruction && arg && arg.role === AdviceArgumentRole.Amount &&
        !arg.quantity && !arg.relation && row && row.attachment === "independent" && row.coding?.code &&
        row.frames?.length === 1 && row.frames[0] === frame) {
      return withQualitativeDoseInstruction(advice, frame.span);
    }
    return advice;
  }
  let slots = 0;
  if (followUp) for (const arg of owner.args) slots |= localCalendarArgument(arg);
  const scalar = procedureCadenceState(advice, "owner", slots);
  // Retain the same Action's ordered procedure reading, if declared.
  const ordered = duration && localProcedure && sign.span.start && context && procedureSequenceConstraint(context, sign);
  return ordered ? withSequenceMember(scalar, ordered) : scalar;
}

/** This port is a lexical Directive declaration, not an inferred effect of
 * a verb name or a dose. The original scope operation still selects the
 * clinical predicate and the actual affected Actions. */
function warningPredicateTarget(value: ScalarUnificationConstraint, activity?: "nominal" | "bound"): ScalarUnificationConstraint {
  const key = value.key + "|warning-predicate-target" + (activity ? "|nominal-warning:" + activity : "");
  return { ...value, key, countFreeKey: key, localProcedureScopeTarget: true, warningPredicateTarget: true,
    localNominalWarning: activity === "nominal" || undefined };
}

function ownedAvoidanceWarning(value: ScalarUnificationConstraint, span: TextRange): ScalarUnificationConstraint {
  const key = value.key + "|closed-avoidance:" + span.start + ":" + span.end;
  return { ...value, closedAvoidanceWarning: span, key, countFreeKey: key };
}

function retainDeclaredSafetyScope(value: ScalarUnificationConstraint, declared: boolean): ScalarUnificationConstraint {
  if (!declared || value.declaredSafetyScope) return value;
  const key = value.key + "|safety-scope";
  return { ...value, declaredSafetyScope: true, key, countFreeKey: key };
}

function retainAuthoredProcedureWindow(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|procedure-window";
  return { ...value, authoredProcedureWindow: true, key, countFreeKey: key };
}

function retainRegisteredFollowUp<T extends ScalarUnificationConstraint>(value: T, followUp: boolean): T {
  if (!followUp || value.followUp) return value;
  const key = value.key + "|registered-follow-up";
  return { ...value, followUp: true, key, countFreeKey: key };
}

function withIndependentSignedPeer(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const suffix = "|independent-signed-peer";
  return { ...value, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix, independentSignedPeer: true };
}

function withDirectiveCoordination(value: ScalarUnificationConstraint,
  role: NonNullable<ScalarUnificationConstraint["directiveCoordination"]>, operator?: ActionOperator): ScalarUnificationConstraint {
  const key = value.key + "|" + role + (operator ? "|" + operator : "");
  return { ...value, key, countFreeKey: key, directiveCoordination: role, pendingActionOperator: operator };
}

/** A registered instruction's evidence remains attached to the original
 * Action as it receives a separator or coordinator. */
function withQualitativeDoseInstruction(value: ScalarUnificationConstraint, span: AdviceFrame["span"]): ScalarUnificationConstraint {
  const key = value.key + "|qualitative-dose-instruction:" + span.start + ":" + span.end;
  return { ...value, qualitativeDoseInstruction: span, key, countFreeKey: key };
}

function markedQualitativeSequence(value: ScalarConstraintFields): boolean {
  return !!value.qualitativeDoseInstruction && !value.directiveCoordination && !!(value.traits & SIGN_TRAIT_BITS.marked);
}

function markedQualitativeConjunct(source: ScalarConstraintFields): boolean {
  return !!source.qualitativeDoseInstruction && source.directiveCoordination === "marked-ancillary" &&
    source.pendingActionOperator === "conjunction";
}

function signedConjunct(value: Pick<ScalarUnificationConstraint, "directiveScope" | "pendingEnd">): boolean {
  return value.directiveScope === "target" && value.pendingEnd === undefined;
}

/** The native coordinator already owns the selected Action identities.
 * Independently scoped procedural conjuncts keep each guarded frame on
 * its original support, not on a measured or shared predicate. */
function scopedProcedureJoin(a: IndependentActionInput, b: IndependentActionInput,
  sourceStart: number, rightStart: number, sourceEnd: number): ScalarUnificationConstraint | GuardedScalarConstraint | undefined {
  // An explicit lexical sequence marker may select an already scoped
  // Action exactly as it selects a plain procedure. Keep the guarded
  // daughter on its original edge, not a guard-free sparse substitute.
  if (a.kind === "procedure-sequence-marker" && a.scalar && b.kind === "guarded-scalar" &&
      b.localProcedureScope && !(b.traits & SIGN_TRAIT_BITS.marked)) {
    const marked = composeGuardedScalarConstraint(a.scalar, b, sourceStart, sourceEnd);
    if (marked?.type !== "head-marker-phrase" || !marked.localProcedureScope) return;
    const key = marked.key + "|sequenced-directive:explicit";
    return { ...marked, sequencedDirective: "explicit", key, countFreeKey: key };
  }
  if (b.kind === "guarded-scalar" && b.localProcedureScope && b.sequencedDirective === "explicit" &&
      (a.kind === "scalar-unification" || a.kind === "guarded-scalar") &&
      independentScopeOperand(a)) {
    return closedScopedProcedurePair(a, b);
  }
  // A completed unmeasured procedure may precede another Action's own
  // closed guard. Both original contributions remain on one advice graph.
  if (a.kind === "procedure-sequence" && a.members === 1 && completedProcedureScope(a) &&
      b.kind === "guarded-scalar" && b.members === 1 && b.localProcedureScope && b.followUp &&
      !b.scopedProcedureLink && !b.outgoingScopedProcedureLink && guardedSequenceAdvice(b)) {
    const prior = scalarConstraint(a.type, a.traits, false, false, false, false, "administration",
      a.members, a.owned, true, a.spanEnd - a.spanStart, false);
    return closedScopedProcedurePair(prior, b);
  }
  // Adjacent, independently saturated predicates retain their own targets in
  // scopedAdministrations. The inner Site is not a free Site of the exterior
  // procedure. The registered schema selects the join, not the lexical family.
  if (a.kind === "guarded-scalar" && b.kind === "guarded-scalar" && a.localProcedureScope && b.localProcedureScope &&
      !a.scopedProcedureLink && !a.outgoingScopedProcedureLink && !b.scopedProcedureLink && !b.outgoingScopedProcedureLink &&
      !a.schedule && !b.schedule && !a.route && !b.route && !a.prn && !b.prn && !a.cycle && !b.cycle &&
      !a.preparationBinding && !b.preparationBinding && !((a.traits | b.traits) & SIGN_TRAIT_BITS.dose) &&
      (a.type === "conditional-instruction-phrase" || a.type === "procedure-sequence-phrase") &&
      (b.type === "conditional-instruction-phrase" || b.type === "procedure-sequence-phrase")) {
    return closedScopedProcedurePair(a, b);
  }
  // The explicit marker and the already selected scope belong to the
  // procedural member. Only the other Action supplies a medication dose.
  const markedFirst = a.kind === "guarded-scalar" && a.localProcedureScope && a.outgoingScopedProcedureLink && !a.scopedProcedureLink;
  const markedLast = b.kind === "guarded-scalar" && b.localProcedureScope && b.scopedProcedureLink && !b.outgoingScopedProcedureLink;
  const measured = markedFirst ? b : markedLast ? a : undefined;
  // A bare Method inside an Activity cannot by itself supply a medication
  // alternative to the guarded Action. Keep the OR on the two actual scopes.
  const marker = markedFirst ? a : markedLast ? b : undefined;
  // A condition already closed on the calendar restriction stays on
  // that action when a separately marked Follow-up joins it.
  const followUp = a.kind === "guarded-scalar" && guardedCalendarRecipient(a) &&
    b.kind === "scalar-unification" && b.directiveCoordination === "marked-ancillary" &&
    b.pendingActionOperator === "conjunction" && b.followUp && b.members === 1 && !b.schedule && !b.prn;
  const recipient = followUp ? a :
    measured?.kind === "scalar-unification" && positiveAdministrationRecipient(measured) &&
    !(marker?.kind === "guarded-scalar" && marker.siteCoordinator === "disjunction" && measured.type === "method-sign") ? measured : undefined;
  if (recipient && (a.kind === "guarded-scalar" || a.kind === "scalar-unification") &&
      (b.kind === "guarded-scalar" || b.kind === "scalar-unification")) {
    const mark = SIGN_TRAIT_BITS["marked-action"];
    const schema = selectSchema(a.traits | (markedFirst ? mark : 0), b.traits | (markedLast || followUp ? mark : 0));
    if (schema?.construction.operation !== "coordinate-actions") return;
    const result = scalarConstraint(schema, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
      recipient.route, recipient.schedule, recipient.prn, recipient.cycle, recipient.clause,
      a.members + b.members, a.owned + b.owned, !followUp, a.sourceWidth + b.sourceWidth, false);
    return markedFirst ? retainProceduralAdministration(result) : result;
  }
  const rightMarker = actionOperatorSign(b);
  if (a.kind === "guarded-scalar" && a.localProcedureScope && !a.outgoingScopedProcedureLink &&
      rightMarker?.kind === "scalar-unification") {
    const marked = composeGuardedScalarConstraint(a, rightMarker, sourceStart, sourceEnd);
    if (marked?.type !== "head-marker-phrase" || !marked.localProcedureScope) return;
    const link = { start: rightStart, end: sourceEnd };
    const key = marked.key + "|next-scope:" + link.start + ":" + link.end;
    return { ...marked, key, countFreeKey: key, scopedProcedureLink: a.scopedProcedureLink,
      outgoingScopedProcedureLink: link };
  }
  if (b.kind !== "guarded-scalar" || !b.localProcedureScope) return;
  const leftMarker = actionOperatorSign(a);
  if (leftMarker?.kind === "scalar-unification" && !b.scopedProcedureLink) {
    const marked = composeGuardedScalarConstraint(leftMarker, b, sourceStart, sourceEnd);
    if (marked?.type !== "head-marker-phrase" || !marked.localProcedureScope) return;
    const link = b.outgoingScopedProcedureLink;
    const key = marked.key + "|separate-scope-link" + (link ? "|next-scope:" + link.start + ":" + link.end : "");
    const scoped = { ...marked, key, countFreeKey: key, scopedProcedureLink: true as const, outgoingScopedProcedureLink: link };
    const source = leftMarker.originalCoordinationMarker;
    return marked.followUp && source?.coordination === "conjunction" && !source.implicit
      ? retainOriginalCoordinationMarker(scoped, source) : scoped;
  }
  if (a.kind !== "guarded-scalar" || !a.localProcedureScope || a.scopedProcedureLink || a.outgoingScopedProcedureLink ||
      !b.scopedProcedureLink || b.outgoingScopedProcedureLink) return;
  const choice = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"]);
  if (choice?.construction.operation !== "coordinate-actions") return;
  const value = scalarConstraint(choice, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
    false, false, false, false, a.clause, a.members + b.members, a.owned + b.owned, false,
    a.sourceWidth + b.sourceWidth, false);
  return guardedScalarDescriptor(retainLocalProcedureScope(
    retainIndependentAdvice(withDirectiveCoordination(value, "coordinated"), true)));
}

/** The original sequence Unify retains the selected Action and guard in D.
 * Neither the scalar receiver nor its marker authors another relation. */
function closedScopedProcedurePair(a: ScalarConstraintFields, b: ScalarConstraintFields): GuardedScalarConstraint | undefined {
  const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
  if (schema?.construction.kind !== "procedure-sequence" || schema.construction.operation !== "unify") return;
  return guardedScalarDescriptor(retainLocalProcedureScope(retainIndependentAdvice(scalarConstraint(schema,
    CLOSED_PROCEDURE_TRAITS, false, false, false, false, a.clause, a.members + b.members, a.owned + b.owned,
    false, a.sourceWidth + b.sourceWidth, false), true)));
}

function receivesSharedSignedClock(value: ScalarConstraintFields): boolean {
  return value.signedAlternative === "closed-action" && value.directiveCoordination === "coordinated" &&
    !!value.signedNegative && !value.measuredProhibition && !value.displacedClock;
}
function receivesProhibitionModifier(value: ScalarConstraintFields): boolean {
  return value.directiveScope === "target" && !!value.signedNegative && value.pendingEnd === undefined &&
    !!value.measuredProhibition;
}

/** A modifier belongs to the measured signed Action in either order; the
 * native construction still has to select that owner, never a positive dose. */
function prohibitedModifier(left: ScalarConstraintFields, right: ScalarConstraintFields,
  target: ScalarConstraintFields, slot: ProhibitionSlot): ScalarUnificationConstraint | undefined {
  if ((target.measuredProhibition ?? 0) & slot) return;
  const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
  if (selected?.construction.operation !== "unify" || selected.motherType !== "clause-sign") return;
  const result = scalarConstraint(selected, target.traits, false, false, false, false,
    target.clause, target.members, left.owned + right.owned, target.scopeOwner, left.sourceWidth + right.sourceWidth,
    false, undefined, undefined, "target", true);
  if (receivesSharedSignedClock(target)) return clockSourceRole(signedAlternativeScope(result, "closed-action"), "signed-argument");
  if (target.displacedClock === "signed-recipient") return clockSourceRole(result, "signed-argument");
  const measuredProhibition = (target.measuredProhibition ?? ProhibitionSlot.Head) | slot;
  const key = result.key + "|measured-prohibition:" + measuredProhibition;
  const measured = { ...result, measuredProhibition, key, countFreeKey: key };
  return target.signedAlternative === "explicit-peer" ? signedAlternativeScope(measured, "explicit-peer") : measured;
}

/** Carry the existence of a selected Position, never a target allocation.
 * The original condition and recipient stay on the native value edges. */
/** This literal rendering belongs to the actual selected withholding
 * Action. Keep it on the new scoped route so an unmatched target remains
 * visible as well as having its exact original owner and scope. */
function positionedWithholdRendering(sign: HpsgSign): boolean {
  const action = sign.synsem.valence.instructionActions?.[0], rows = sign.synsem.valence.instructions;
  return !!action && rows?.length === 1 && rows[0].frames?.length === 1 &&
    onlyProcedureFields(rows[0], ["text", "frames"]) && rows[0].text === action.sourceText &&
    selectedActionOrigin(rows[0].frames[0]) === selectedActionOrigin(action);
}

export function positionedWithholdRenderingWitness(sign: HpsgSign): boolean {
  return positionedWithholdRendering(sign) && !!withholdingScopeTarget(sign)?.positionedWithholdTarget;
}

function alternatePositionedWithholdProof(sign: HpsgSign, witness: HpsgSign): boolean {
  const authored = sign.synsem.valence.instructionActions?.[0], original = witness.synsem.valence.instructionActions?.[0];
  if (!authored || !original || selectedActionOrigin(authored) !== selectedActionOrigin(original) ||
      witness.span.start !== sign.span.start || witness.span.end !== sign.span.end ||
      !equalStructuredValues(witness.consumedTokenIndices, sign.consumedTokenIndices) ||
      !equalStructuredValues(witness.synsem.head, sign.synsem.head) ||
      !equalStructuredValues(witness.synsem.cont, sign.synsem.cont) ||
      !equalStructuredValues(witness.synsem.nonlocal, sign.synsem.nonlocal) ||
      !equalStructuredValues(witness.warnings, sign.warnings)) return false;
  // The original Action and every other owned value are unchanged. Only
  // its own literal rendering is added; an independently authored row
  // could change the receipt and cannot be shared by this proof.
  for (const field of Object.keys(sign.synsem.valence) as (keyof typeof sign.synsem.valence)[])
    if (field !== "instructions" && !equalStructuredValues(sign.synsem.valence[field], witness.synsem.valence[field])) return false;
  for (const field of Object.keys(witness.synsem.valence) as (keyof typeof witness.synsem.valence)[])
    if (field !== "instructions" && !equalStructuredValues(sign.synsem.valence[field], witness.synsem.valence[field])) return false;
  return true;
}

function positionedWithholdAlias(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  if (value.positionedWithholdAlias) return value;
  const key = value.key + "|withhold-rendering-alias";
  return { ...value, positionedWithholdAlias: true, key, countFreeKey: key };
}

function withPositionedWithhold<T extends ScalarUnificationConstraint>(value: T, positioned: boolean): T {
  if (!positioned || value.positionedWithholdTarget) return value;
  const key = value.key + "|positioned-withhold";
  return { ...value, key, countFreeKey: key, positionedWithholdTarget: true };
}

function positiveAdministrationRecipient(value: ScalarUnificationConstraint): boolean {
  // A fully selected, local procedure may retain a Method without becoming
  // a recipient for an administration on the left.
  return !value.localProcedureAnchor && value.members === 1 && value.scopeOwner && !value.directiveScope && !value.preparationBinding &&
    !value.signedNegative && value.pendingStart === undefined && value.pendingEnd === undefined &&
    !!(value.traits & SIGN_TRAIT_BITS["administration-head"]);
}

function transportedProcedureActivity(value: ScalarUnificationConstraint, source: ScalarUnificationConstraint,
  peer?: ScalarUnificationConstraint, trailingMarker = false): ScalarUnificationConstraint {
  const owns = !!source.ownsProcedureActivities && (!peer || !!peer.ownsProcedureActivities);
  const bound = trailingMarker && source.localProcedureActivity === "bound";
  if (!owns && !bound) return value;
  const key = value.key + (owns ? "|owned-procedure-activities" : "") + (bound ? "|bound-procedure-activity" : "");
  return { ...value, ...(owns ? { ownsProcedureActivities: true as const } : {}),
    ...(bound ? { localProcedureActivity: "bound" as const } : {}), key, countFreeKey: key };
}

function directiveConjunction(input: IndependentActionInput) {
  if (input.kind === "conjunction-marker" || input.kind === "predicate-boundary" && input.sequence?.coordinates) return input;
}

type ActionOperator = NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>[number]["coordination"];
/** Both operands come from the selected lexical coordinationMarker. Sharing
 * the compact observation never substitutes an operator on its source sign. */
function actionOperator(value: IndependentActionInput): ActionOperator | undefined {
  // A single lexical occurrence may also be the registered predicate boundary.
  if (directiveConjunction(value)) return "conjunction";
  if (value.kind === "scalar-unification" && value.signedAlternative === "connector") return value.pendingActionOperator;
}
/** The scoped head-marker operation needs the selected marker sign itself,
 * not a conjunction surrogate for a registered disjunction. */
function actionOperatorSign(value: IndependentActionInput) {
  return value.kind === "scalar-unification" && actionOperator(value) ? value : directiveConjunction(value)?.scalar;
}
/** This finite positive Action has filled its own Site and every local
 * adjunct. In a coordination it is a procedure, not a medication Method. */
function finiteSiteConjunct(value: ScalarUnificationConstraint): boolean {
  return value.selectedProcedureSite === "closed" && !!value.siteBoundary && !value.siteBoundary.nonfinite &&
    value.pendingProcedureAdjunctEnd === undefined && value.members === 1 && !value.schedule && !value.prn &&
    !value.directiveScope && !(value.traits & SIGN_TRAIT_BITS.dose);
}
/** The sparse Site-only producer has neither Method nor Event columns.
 * A qualified original Site remains eligible through its scalar receiver. */
function siteOnlySequenceReceipt(context: HpsgClauseContext, value: ScalarUnificationConstraint,
  start: number, end: number): ProcedureSequenceConstraint | undefined {
  if (!finiteSiteConjunct(value) || value.route || value.siteSuppliesRoute ||
      (value.traits & SIGN_TRAIT_BITS["administration-head"]) ||
      value.localProcedureActivity || value.materialValence) return;
  return procedureSequenceConstraintForSite(context, value.siteBoundary!, value.type, start, end, value.owned);
}

function independentPositiveConjunct(term: ScalarUnificationConstraint): boolean {
  return !term.directiveScope && !term.signedNegative && !(term.traits & SIGN_TRAIT_BITS.dose) &&
    (!!term.ownsProcedureActivities || !!term.independentAdvice &&
      (term.directiveCoordination === "ancillary" || term.directiveCoordination === "coordinated"));
}

function unmeasuredFollowUpSource(value: ScalarUnificationConstraint): boolean {
  return !!value.followUp && value.members === 1 && !value.route && !value.directiveScope &&
    !value.signedNegative && !value.schedule && !value.prn && !(value.traits & SIGN_TRAIT_BITS.dose);
}

/** An overt alternative can mark a complete prohibition whose own
 * postposed condition is already bound to its single measured target. */
function guardedMeasuredAlternative(value: IndependentActionInput): value is GuardedScalarConstraint {
  return value.kind === "guarded-scalar" && value.type === "conditional-instruction-phrase" &&
    value.directiveScope === "postposed" && !!value.signedNegative && value.scopeOwner && value.members === 1 &&
    value.measuredProhibition === ProhibitionSlot.Head && !value.directiveCoordination && !value.preparationBinding &&
    !value.schedule && !value.prn && !value.cycle && value.pendingStart === undefined && value.pendingEnd === undefined;
}

function withUnboundWithholdingTarget(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|unbound-withhold";
  return { ...value, unboundWithholdTarget: true, key, countFreeKey: key };
}

function composeDirectiveCoordination(a: IndependentActionInput, b: IndependentActionInput, frontedScope = false):
  ScalarUnificationConstraint | GuardedScalarConstraint | undefined {
  const markerFirst = actionOperator(a), markerLast = actionOperator(b);
  const first = a.kind === "scalar-unification" ? a : undefined;
  const second = b.kind === "scalar-unification" ? b : undefined;
  if (markerFirst || markerLast) {
    const guarded = markerFirst === "disjunction" && guardedMeasuredAlternative(b) ? b : undefined;
    const source = guarded ?? (markerFirst ? second : first);
    // The ordered pair already owns its boundary. A further marker joins
    // the adjacent member, not both polarities as one directive.
    if (source?.kind === "scalar-unification" && source.signedSequence) return;
    if (!source || source.directiveCoordination && source.directiveCoordination !== "ancillary" &&
        source.directiveCoordination !== "coordinated" ||
        !guarded && !signedConjunct(source) && source.directiveCoordination !== "ancillary" &&
        !source.ownsProcedureActivities && (markerFirst || source.localProcedureActivity !== "bound") &&
        !(source.directiveCoordination === "coordinated" && source.independentAdvice && !source.directiveScope)) return;
    const marker = markerFirst ? a : b;
    const operator = markerFirst ?? markerLast;
    if (marker.kind !== "conjunction-marker" && marker.kind !== "predicate-boundary" && marker.kind !== "scalar-unification") return;
    if (operator === "disjunction" && source.kind === "scalar-unification" && !independentPositiveConjunct(source) &&
        !signedConjunct(source) && source.directiveCoordination !== "ancillary") return;
    const connector = marker.kind === "scalar-unification" ? marker.traits : SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.marker;
    const schema = selectSchema(markerFirst ? connector : source.traits, markerFirst ? source.traits : connector);
    if (schema?.construction.kind !== "head-marker" ||
        schema.construction.headSide !== (markerFirst ? "right" : "left")) return;
    const result = scalarConstraint(schema, source.traits | SIGN_TRAIT_BITS.marked, source.route,
      source.schedule, false, false, source.clause, source.members, source.owned + marker.owned,
      source.scopeOwner, source.sourceWidth + marker.sourceWidth, false, undefined, undefined,
      source.directiveScope, source.signedNegative);
    if (source.kind === "guarded-scalar")
      return guardedScalarDescriptor(withDirectiveCoordination({ ...result, measuredProhibition: source.measuredProhibition },
        "marked-target", operator));
    const cue = actionOperatorSign(marker);
    const marked = retainOriginalCoordinationMarker(
      withDirectiveCoordination(result, signedConjunct(source) ? "marked-target" : "marked-ancillary", operator),
      cue?.kind !== "scope-predicate" ? cue?.originalCoordinationMarker : undefined);
    const located = source.qualitativeDoseInstruction ? withQualitativeDoseInstruction(marked, source.qualitativeDoseInstruction) :
      source.kind === "scalar-unification" && source.independentSignedPeer && operator === "disjunction" ? withIndependentSignedPeer(marked) : marked;
    const positioned = withPositionedWithhold(located, !!source.positionedWithholdTarget);
    const scoped = retainRegisteredFollowUp(source.positionedWithholdAlias ? positionedWithholdAlias(positioned) : positioned, !!source.followUp);
    const advice = retainDeclaredSafetyScope(retainIndependentAdvice(scoped, !!source.independentAdvice), !!source.declaredSafetyScope);
    const retained = transportedProcedureActivity(advice, source, undefined, !!markerLast);
    return markerLast && source.unboundWithholdTarget && operator === "conjunction" && cue &&
      cue.kind !== "scope-predicate" && cue.originalCoordinationMarker?.sourceRange && !cue.originalCoordinationMarker.implicit
      ? withUnboundWithholdingTarget(retained) : retained;
  }
  if (!first || !second) return;
  const leftMarked = first.directiveCoordination === "marked-target" || first.directiveCoordination === "marked-ancillary";
  const rightMarked = second.directiveCoordination === "marked-target" || second.directiveCoordination === "marked-ancillary";
  if (leftMarked === rightMarked) return;
  const marked = leftMarked ? first : second, plain = leftMarked ? second : first;
  const target = marked.directiveCoordination === "marked-target" ? marked : plain;
  if (marked.pendingActionOperator === "disjunction" && !independentPositiveConjunct(plain) &&
      !signedConjunct(plain) && plain.directiveCoordination !== "ancillary") return;
  const procedureToAdmin = marked.pendingActionOperator !== "disjunction" && first === marked && marked.directiveCoordination === "marked-ancillary" &&
    (marked.localProcedureActivity === "bound" || marked.independentAdvice) && positiveAdministrationRecipient(plain);
  // The original OR can join two locally complete registered follow-ups.
  // Nothing on either Action can introduce another schedule or Dose.
  const followUpAlternatives = !leftMarked && marked.pendingActionOperator === "disjunction" &&
    marked.originalCoordinationMarker?.sourceRange && !marked.originalCoordinationMarker.implicit &&
    unmeasuredFollowUpSource(marked) && unmeasuredFollowUpSource(plain);
  const independent = marked.directiveCoordination === "marked-ancillary" &&
    (followUpAlternatives || marked.ownsProcedureActivities && plain.ownsProcedureActivities ||
     !!(marked.independentAdvice || plain.independentAdvice || marked.declaredSafetyScope || plain.declaredSafetyScope)) &&
    (first === marked && marked.pendingActionOperator === "conjunction" && marked.independentAdvice && finiteSiteConjunct(plain) ||
     plain.ownsProcedureActivities || plain.directiveCoordination === "ancillary" || plain.directiveCoordination === "coordinated" && !plain.directiveScope);
  // A local Activity can precede an administration across a trailing
  // marker. Only finite procedure owners can also form a procedure list.
  if (!procedureToAdmin && marked.localProcedureActivity === "bound" && !marked.ownsProcedureActivities) return;
  // An overt AND also joins two selected withholding targets of this
  // actual fronted native predicate. A later constituent with no recipient
  // cannot start an equivalent independent sub-run. Append only
  // the one authored marked Action to the completed left prefix: regrouping
  // it on the right repeats the same endpoints and clinical source ranges.
  // A fresh guard, disjunction, or open selector cannot use this receipt.
  const peerWithholding = frontedScope && marked === second && marked.members === 1 && marked.directiveCoordination === "marked-target" &&
    marked.pendingActionOperator === "conjunction" && marked.positionedWithholdTarget &&
    plain.positionedWithholdTarget && signedConjunct(plain) && !marked.positionedWithholdAlias && !plain.positionedWithholdAlias;
  if (!independent && !procedureToAdmin && !peerWithholding &&
      (marked.directiveCoordination === "marked-target" ? plain.directiveCoordination !== "ancillary" : !signedConjunct(plain))) return;
  const traits = (value: ScalarUnificationConstraint) => value.traits |
    (value === marked ? SIGN_TRAIT_BITS["marked-action"] : 0);
  const schema = selectSchema(traits(first), traits(second), undefined, undefined, false);
  if (schema?.construction.operation !== "coordinate-actions") return;
  if (procedureToAdmin) {
    return retainProceduralAdministration(scalarConstraint(schema, (first.traits | second.traits) & ~SIGN_TRAIT_BITS.marked,
      plain.route, plain.schedule || first.schedule, plain.prn, plain.cycle, plain.clause,
      first.members + second.members, first.owned + second.owned, true, first.sourceWidth + second.sourceWidth, false));
  }
  // An independently commanded conjunct stays positive even when its
  // sibling is signed. Its presence does not make that sibling independent.
  const hasIndependentAdvice = independent || marked.directiveCoordination === "marked-ancillary" &&
    !!marked.independentAdvice && signedConjunct(plain);
  const result = scalarConstraint(schema, (first.traits | second.traits) & ~SIGN_TRAIT_BITS.marked,
    target.route, target.schedule, false, false, target.clause, first.members + second.members,
    first.owned + second.owned, !independent, first.sourceWidth + second.sourceWidth, false,
    undefined, undefined, independent ? undefined : "target", target.signedNegative);
  const coordinated = withDirectiveCoordination(result, "coordinated");
  const positioned = withPositionedWithhold(coordinated, !independent && !!target.positionedWithholdTarget);
  const followUp = retainRegisteredFollowUp(positioned, !!(first.followUp || second.followUp));
  const advice = retainDeclaredSafetyScope(retainIndependentAdvice(followUp, hasIndependentAdvice),
    !!(first.declaredSafetyScope || second.declaredSafetyScope));
  const retained = transportedProcedureActivity(advice, first, second);
  const mark = marked.originalCoordinationMarker;
  // This is the same original authored pairing as the concrete
  // coordination above. No earlier administration is chosen here.
  if (first.unboundWithholdTarget && second.followUp && !second.signedNegative &&
      first.members === 1 && second.members === 1 && marked.pendingActionOperator === "conjunction" &&
      mark?.sourceRange && !mark.implicit && !retained.schedule && !(retained.traits & SIGN_TRAIT_BITS.dose)) {
    const key = retained.key + "|withholding-follow-up-conjunction";
    return { ...retained, withholdingFollowUpConjunction: true, key, countFreeKey: key };
  }
  return retained;
}

/** Only the actual closed, single-role directive can supply this argument.
 * A provisional head, a medication reference or a course Result cannot. */
export function selectedProcedureStep(context: HpsgClauseContext, sign: HpsgSign) {
  if (sign.type !== "instruction-sign") return;
  const closed = closedProcedureActionObservation(sign, "selected-step", context);
  if (!closed) return;
  const value = measuredProcedureStep(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 1, closed.owned, false, sign.tokens.length, false), "operand");
  if (sign.synsem.valence.instructionActions![0].args[0].role !== AdviceArgumentRole.Destination) return value;
  const key = value.key + "|transfer-destination";
  return { ...value, selectedTransferDestination: true as const, key, countFreeKey: key };
}

function measuredProcedureStep(value: ScalarUnificationConstraint, step: NonNullable<ScalarUnificationConstraint["measuredProcedureStep"]>) {
  const key = value.key + "|measured-procedure:" + step;
  return { ...value, measuredProcedureStep: step, key, countFreeKey: key };
}

function scheduledWithAdvice(result: ScalarUnificationConstraint,
  role: NonNullable<ScalarUnificationConstraint["scheduledWithAdvice"]> = "administration"): ScalarUnificationConstraint {
  const key = result.key + (role === "administration" ? "|scheduled-with-advice" : "|timed-modifier-with-advice");
  return { ...result, scheduledWithAdvice: role, key, countFreeKey: key };
}

function closedPositiveAdvice(value: ScalarConstraintFields, locallyOwned = false): boolean {
  return !!value.independentAdvice && (locallyOwned || !value.scopeOwner) && !value.directiveScope && !value.signedNegative &&
    !value.preparationBinding && !value.schedule && !value.prn && !value.cycle &&
    value.pendingEnd === undefined && value.pendingStart === undefined && !(value.traits & SIGN_TRAIT_BITS.dose);
}

export function boundProcedureAdvice(value: ScalarConstraintFields): boolean {
  return value.localProcedureActivity === "bound" && !!value.ownsProcedureActivities &&
    !!value.independentAdvice && value.directiveCoordination === "ancillary" && value.members === 1;
}

/** The selected ancillary Action (or signed group containing it) stays
 * outside medication quantity and cadence. The original construction
 * attaches the whole program, including its actual polarity and owners. */
function measuredActionWithIndependentAdvice(a: IndependentActionInput, b: IndependentActionInput):
  ScalarUnificationConstraint | undefined {
  if (a.kind === "scalar-unification" && a.measuredProcedureStep === "activity" && b.kind === "scalar-unification") {
    const site = b.members === 1 && b.scopeOwner && !b.directiveScope && !b.preparationBinding &&
      b.pendingEnd === undefined && b.pendingStart === undefined && !b.schedule && !b.prn && !b.signedNegative &&
      !!(b.traits & SIGN_TRAIT_BITS.site) && !(b.traits & SIGN_TRAIT_BITS.dose) &&
      (b.type === "head-complement-phrase" && b.scopeCoordination === "target" && !!(b.traits & SIGN_TRAIT_BITS["administration-head"]) ||
        b.selectedProcedureSite === "closed" && b.siteBoundary && !b.siteBoundary.nonfinite && b.pendingProcedureAdjunctEnd === undefined);
    // A terminal bounded warning is still local when its original AND
    // leaves a previous signed Action closed within the same daughter.
    const localWarning = b.closedAvoidanceWarning &&
      (b.members === 1 && b.directiveCoordination === "ancillary" && closedPositiveAdvice(b) ||
        b.directiveCoordination === "coordinated" && closedPositiveAdvice(b, true));
    if (!site && !localWarning && b.measuredProcedureStep !== "operand") return;
    const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (schema?.construction.kind !== "procedure-sequence" || schema.construction.operation !== "unify") return;
    const traits = site ? a.traits | SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.complement : a.traits;
    return measuredProcedureStep(scalarConstraint(schema, traits, a.route, a.schedule, false, false,
      a.clause, a.members + b.members, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), site ? "site" : "activity");
  }
  if (independentMeasuredRecipient(a) && a.measuredSupportVolume && a.schedule && !a.prn && !a.cycle && !a.signedNegative &&
      b.kind === "scalar-unification" && b.measuredProcedureStep === "operand" && b.selectedTransferDestination) {
    const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (schema?.construction.kind !== "procedure-sequence" || schema.construction.operation !== "unify") return;
    return measuredProcedureStep(scalarConstraint(schema, a.traits, a.route, a.schedule, false, false,
      a.clause, a.members + b.members, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), "activity");
  }
  // Only completeExplicitProhibition supplies this unmodified signed
  // Action. Its own negation cannot govern the preceding dose or cadence.
  if (b.kind === "scalar-unification" && b.displacedClock === "signed-recipient" &&
      b.signedNegative && b.members === 1 && signedConjunct(b) && !b.measuredProhibition &&
      a.kind === "scalar-unification") {
    const prohibited = a.members === 1 && receivesProhibitionModifier(a) &&
      a.measuredProhibition === (ProhibitionSlot.Head | ProhibitionSlot.Cadence);
    // Already appended advice does not consume another administration
    // slot. The very same measured source can accept an explicit sibling.
    if (prohibited || (a.scheduledWithAdvice === "administration" || independentMeasuredRecipient(a)) &&
        a.schedule && !a.prn && !a.cycle && !a.signedNegative) {
      const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
      if (schema?.construction.kind === "procedure-sequence" && schema.construction.operation === "unify") {
        const result = scalarConstraint(schema, a.traits | b.traits, a.route, a.schedule, false, false,
          a.clause, a.members + b.members, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false,
          undefined, undefined, prohibited ? "target" : undefined, prohibited || undefined);
        return prohibited ? result : scheduledWithAdvice(result);
      }
    }
  }
  // The same fully owned positive advice can contain one selected Action
  // or a closed local conjunction. Its Action count is not a Dose count.
  const localAdvice = b.kind === "scalar-unification" && closedPositiveAdvice(b);
  // A closed follow-up already owns its arguments. An elapsed interval does
  // not need to occupy a calendar slot to remain on that Action.
  // A fully selected signed conjunction is already an independent
  // instruction operand; it must not masquerade as affirmative advice.
  const signedConjunction = b.kind === "scalar-unification" && b.directiveCoordination === "coordinated" &&
    signedConjunct(b) && !b.measuredProhibition && !b.schedule && !b.positionedWithholdTarget && !b.preparationBinding;
  // Only the bare closed group gains this new admission. A signed
  // complement can still own cadence or a later clock even when the
  // coordination correctly exposes no positive Dose or schedule.
  const signedGroup = signedConjunction && b.kind === "scalar-unification" &&
    b.signedAlternative === "closed-action" && !b.prn &&
    !(b.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.complement));
  if (independentMeasuredRecipient(a) && b.kind === "scalar-unification" &&
      (signedGroup || (b.independentAdvice || b.followUp) && (b.members === 1 && b.directiveCoordination === "ancillary" ||
        b.directiveCoordination === "marked-ancillary" && b.pendingActionOperator !== "disjunction" &&
          (b.members === 1 || localAdvice) || signedConjunction))) {
    const marked = b.directiveCoordination === "marked-ancillary", schema = selectSchema(a.traits,
      b.traits | (marked ? SIGN_TRAIT_BITS["marked-action"] : 0), undefined, undefined, false);
    if (schema && (marked ? schema.construction.operation === "coordinate-actions" :
        schema.construction.kind === "procedure-sequence" && schema.construction.operation === "unify")) {
      const result = scalarConstraint(schema, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
        a.route, a.schedule, a.prn, a.cycle, a.clause, a.members + b.members, a.owned + b.owned,
        true, a.sourceWidth + b.sourceWidth, false);
      if (b.followUp && b.members === 1 && a.traits & SIGN_TRAIT_BITS.site)
        return measuredProcedureStep(result, "follow-up");
      if (boundProcedureAdvice(b) &&
          a.schedule && !a.prn && !a.cycle && !(a.traits & SIGN_TRAIT_BITS.site))
        return measuredProcedureStep(result, "activity");
      if ((localAdvice || signedGroup) && a.schedule && !a.prn && !a.cycle && !a.signedNegative) {
        return scheduledWithAdvice(result);
      }
      return result;
    }
  }
}

function pendingGovernedActivity(value: ScalarConstraintFields): TextRange | undefined {
  if (value.localArgument?.mode !== "attached") return;
  const range = value.localArgument.governedObject;
  return range && value.pendingEnd === range.end ? range : undefined;
}

function governedActivityReceiver(value: ScalarConstraintFields, ownedPrefix = false): boolean {
  return value.members === 1 && value.scopeOwner && value.pendingStart === undefined &&
    (value.pendingEnd === undefined || ownedPrefix) && !value.governedActivity && !value.preparationBinding &&
    (value.directiveScope === "target" && value.signedNegative ||
      !value.directiveScope && !value.signedNegative && (!!(value.traits & SIGN_TRAIT_BITS.dose) ||
        value.localArgument?.mode === "attached" && value.localArgument.role === AdviceArgumentRole.Manner));
}

/** The original ordered schema supplies the construction part of I.
 * Source endpoints discharge only a real outstanding lexical extent.
 * Original value/ownership/current equations still own their coupled facts. */
type ScalarConstraintFields = Omit<ScalarUnificationConstraint, "kind" | "key" | "countFreeKey">;

function withSignedRoute(value: ScalarUnificationConstraint, code?: RouteCode): ScalarUnificationConstraint {
  if (!code) return value;
  const suffix = "|signed-route:" + code;
  return { ...value, signedRouteCode: code, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

/** Cadence and Event both supply the same typed signed Time port. */
export function signedLocalAdjunctOperand(source: ScalarConstraintFields): ProhibitionSlot | 0 {
  if (source.members) return 0;
  return source.localAdjunctSlots ?? (source.procedureCadence === "operand" ? ProhibitionSlot.Time :
    source.courseQualifier ? ProhibitionSlot.Course : 0);
}

/** A coordinated signed root can keep its own selected Clock while a
 * following Event adds a separate clinical constraint. Both ports come
 * from the registered original head, not a new temporal reading. */
function positionedSignedGroup(value: ScalarConstraintFields): boolean {
  return value.members > 1 && value.signedAlternative === "closed-action" &&
    value.directiveCoordination === "coordinated" && !!value.signedNegative &&
    !!((value.measuredProhibition ?? 0) & ProhibitionSlot.Time);
}

/** The same finite unpublished slots drive daughter incidence and local
 * materialization. A Route requires the original signed Method's route;
 * the ordinary unification still validates its exact authored source. */
function signedLocalAdjunctsOpen(value: ScalarConstraintFields): number {
  if (value.prn || value.signedAlternative !== "action" && value.signedAlternative !== "peer" &&
      (value.signedAlternative !== "closed-action" || value.directiveCoordination !== "coordinated")) return 0;
  const selected = value.localAdjunctSlots ?? 0;
  const hasTime = (selected & ProhibitionSlot.Time) || positionedSignedGroup(value);
  const signedCadence = value.signedAlternative === "closed-action" && !!(selected & ProhibitionSlot.Cadence);
  const slots = ProhibitionSlot.Time | ProhibitionSlot.Need | (hasTime ? ProhibitionSlot.Course : 0) |
    (signedCadence && hasTime ? ProhibitionSlot.Day : 0) |
    (value.signedAlternative === "closed-action" && value.signedRouteCode ? ProhibitionSlot.Route : 0);
  return slots & ~selected;
}

function withSignedLocalAdjunctSlots(value: ScalarUnificationConstraint, slots: number): ScalarUnificationConstraint {
  const suffix = "|local-adjunct:" + slots;
  return { ...value, localAdjunctSlots: slots, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

function signedCadenceQualifier(owner: ScalarConstraintFields, source: ScalarConstraintFields): number {
  if (owner.signedAlternative !== "closed-action" || !((owner.localAdjunctSlots ?? 0) & ProhibitionSlot.Cadence) ||
      !receivesSharedSignedClock(owner) || source.members || source.prn || source.cycle || source.route) return 0;
  const remaining = signedLocalAdjunctsOpen(owner);
  if (source.datedClockOperand === "displaced" && remaining & ProhibitionSlot.Time)
    return ProhibitionSlot.Time | ProhibitionSlot.Day;
  if (source.clockIntervalOperand && source.positionedTime && remaining & ProhibitionSlot.Time) return ProhibitionSlot.Time;
  if (source.calendarDay === "governed" && remaining & ProhibitionSlot.Day) return ProhibitionSlot.Day;
  return 0;
}

function awaitMeasuredNote(source: ScalarUnificationConstraint, amount: TextRange, note: TextRange) {
  const key = source.key + "|measured-wording:" + amount.start + ":" + amount.end + ":" + note.start + ":" + note.end;
  return { ...source, key, countFreeKey: key, requiredMeasuredNote: { amount, note } };
}

function awaitingSelectedAmount(source: ScalarUnificationConstraint, amount?: TextRange): ScalarUnificationConstraint {
  const key = source.key + "|expects-own-amount" + (amount ? ":" + amount.start + ":" + amount.end : "");
  return { ...source, expectsOwnAmount: true, openAmount: amount, key, countFreeKey: key };
}

/** The registered lexical Method specialization already owns its product
 * complement. The same original local Amount can close either representation. */
export function ownsPriorAmountComplement(source: Pick<ScalarConstraintFields, "type" | "traits" | "pendingEnd">,
  end: number): boolean {
  return source.pendingEnd === end && (source.type === "head-complement-phrase" ||
    source.type === "phrase-sign" && !!(source.traits & SIGN_TRAIT_BITS["method-specialization"]));
}

function composeScalarConstraintFields(
  left: ScalarConstraintFields, right: ScalarConstraintFields, sourceStart: number, sourceEnd: number, independentlyLicensed = false
): ScalarUnificationConstraint | undefined {
  // The open preposed Site selects an independently authored Measure.
  // Once selected, only its own local Time can continue this operand.
  if (right.lateralSite) return;
  if (left.lateralSite) {
    if (right.members || !right.scopeOwner || right.directiveScope || right.route || right.prn ||
        right.pendingStart !== undefined || right.pendingEnd !== undefined ||
        right.traits & (SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS["administration-head"] |
          SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked)) return;
    const measured = !!(right.traits & SIGN_TRAIT_BITS.dose);
    if (left.lateralSite.measured ? measured || !right.schedule : !measured) return;
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (!selected || selected.construction.operation !== "unify" ||
        selected.construction.kind !== "generic" && selected.construction.kind !== "head-adjunct") return;
    const traits = left.traits | right.traits;
    const base = scalarConstraint(selected, traits & ~(SIGN_TRAIT_BITS["site-head"] | SIGN_TRAIT_BITS["site-location"]),
      false, left.schedule || right.schedule, false, left.cycle || right.cycle, left.clause ?? right.clause,
      0, left.owned + right.owned, false, left.sourceWidth + right.sourceWidth, false);
    return retainLateralSite(base, { ...left.lateralSite, measured: true });
  }
  // A closed, unmeasured handling Action can follow the measured Action.
  // The selected WITHOUT daughters stay local; they do not consume a dose,
  // and the registered adjacent schema retains the first Action's cadence.
  if (right.governedActivity?.stage === "selected" && right.members === 1 && right.scopeOwner &&
      right.localArgument?.mode === "attached" && right.localArgument.role === AdviceArgumentRole.Manner &&
      !(right.traits & SIGN_TRAIT_BITS.dose) && !right.schedule && !right.prn && !right.directiveScope &&
      left.members === 1 && left.scopeOwner && (left.traits & SIGN_TRAIT_BITS.dose) &&
      !left.signedNegative && !left.directiveScope && !left.preparationBinding &&
      left.pendingEnd === undefined && left.pendingStart === undefined) {
    const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (schema?.construction.kind === "procedure-sequence" && schema.construction.operation === "unify") {
      const value = scalarConstraint(schema, left.traits, left.route, left.schedule, left.prn, left.cycle, left.clause,
        2, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false);
      const key = value.key + "|measured-handling-advice";
      return { ...value, measuredHandlingAdvice: true, key, countFreeKey: key };
    }
  }
  // A bare cadence cannot supply the left Action of marked advice.
  // Its actual measured head still receives the cadence first.
  if (left.type === "schedule-sign" && right.directiveCoordination === "marked-ancillary" &&
      right.independentAdvice && right.members === 1) return;
  // The existing scalar operation still unifies the two actual Actions:
  // distinct occurrence origins cannot fill this typed source interval.
  if (left.pendingSignedResult) {
    const offered = right.courseResult, demand = left.pendingSignedResult, role = left.signedAlternative;
    if (!role || !offered || right.directCourseResult || right.members || right.pendingSignedResult ||
        offered.start !== demand.start || offered.end !== demand.end || sourceEnd !== demand.end) return;
    const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "unify") return;
    const result = scalarConstraint(schema, left.traits, left.route, left.schedule, left.prn, left.cycle,
      left.clause, 1, left.owned + right.owned, left.scopeOwner, left.sourceWidth + right.sourceWidth, false);
    return retainCourseResult(signedAlternativeScope(withSignedRoute(result, left.signedRouteCode), role), demand);
  }
  if (right.pendingSignedResult) return;
  if (right.eventTail === "required" || left.eventTail === "required" &&
      (left.pendingEnd !== sourceEnd || right.eventTail !== "whole")) return;
  // An authored elapsed point and an earlier Immediate are different
  // scheduling origins. They cannot both modify one measured head;
  // the existing Utterance relation joins the corresponding members.
  if (left.immediate && right.elapsedClosed || right.immediate && left.elapsedClosed) return;
  // The provisional lexical Method may close its original Amount port,
  // but cannot license a schedule, marker or unrelated recipient alone.
  const requiredNote = left.requiredMeasuredNote;
  if (right.requiredMeasuredNote || requiredNote && (right.closedInstructionAdjunct !== "note" ||
      right.measuredNoteOwner?.start !== requiredNote.amount.start || right.measuredNoteOwner.end !== requiredNote.amount.end ||
      requiredNote.note.end !== sourceEnd)) return;
  const openAmount = left.openAmount;
  const suppliesIndependentMeasure = !!openAmount && !left.schedule && !(left.traits & SIGN_TRAIT_BITS.dose) &&
    right.administrationMeasure === "local" && !!(right.traits & SIGN_TRAIT_BITS.dose) && sourceEnd <= openAmount.start;
  // The registered repeat Method may first close its own Event. The
  // enclosing original coordinator alone can supply an omitted Amount.
  const repeatEvent = left.measuredRepeatMethod && right.singleMeasuredActivity &&
    (left.pendingEnd === undefined || left.pendingEnd === sourceEnd);
  if (right.expectsOwnAmount || left.expectsOwnAmount && !right.amountOwner && !suppliesIndependentMeasure && !repeatEvent) return;
  // The lexical type also realizes dosing-by-symptom adjuncts. Only a
  // registered regimen operator selects a replacement Dose or cadence.
  if (right.type === "adjustment-sign" && right.traits & SIGN_TRAIT_BITS["regimen-adjustment-head"]) return;
  if (left.type === "adjustment-sign" && left.traits & SIGN_TRAIT_BITS["regimen-adjustment-head"]) {
    if (right.members || right.traits & SIGN_TRAIT_BITS["administration-head"] ||
        (!(right.traits & SIGN_TRAIT_BITS.dose) && !right.schedule)) return;
  }
  const earlier = left.boundedEventMeasure, later = right.boundedEventMeasure;
  if (earlier?.kind === "supply" && !earlier.compoundEventEnd || later?.kind === "demand") return;
  const demand = earlier?.kind === "demand" ? earlier : undefined;
  const supply = later?.kind === "supply" && (!later.compoundEventEnd || demand) ? later : undefined;
  if (supply && (demand?.start !== supply.start || demand.end !== supply.end ||
      demand.value !== supply.value || demand.unit !== supply.unit ||
      demand.activityDisplacement !== supply.activityDisplacement ||
      (demand.openCompoundRecipient
        ? supply.compoundEventEnd === undefined || supply.compoundEventEnd <= demand.end
        : demand.compoundEventEnd !== supply.compoundEventEnd))) return;
  if (demand && !supply && demand.end <= sourceEnd) return;
  if (left.procedurePeriod === "open") {
    if (right.members !== 1 || !right.scopeOwner || right.schedule || right.prn || right.route || right.cycle ||
        right.directiveScope || right.preparationBinding || right.signedNegative ||
        right.traits & SIGN_TRAIT_BITS.dose ||
        !(right.localProcedureActivity === "bound" || right.selectedProcedureSite === "closed" && right.siteBoundary)) return;
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (selected?.construction.operation !== "unify" ||
        !(selected.construction.kind === "generic" && selected.motherType === "clause-sign" ||
          selected.construction.kind === "head-adjunct" && selected.construction.headSide === "right")) return;
    const result = scalarConstraint(selected, right.traits, false, true, false, false,
      right.clause, 1, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false);
    const key = result.key + "|procedure-period-bound" +
      (right.localProcedureActivity === "bound" ? "|local-procedure-activity-bound" : "") +
      (right.ownsProcedureActivities ? "|owned-activities" : "");
    const bound: ScalarUnificationConstraint = { ...result, key, countFreeKey: key, procedurePeriod: "bound",
      ...(right.localProcedureActivity === "bound" ? { localProcedureActivity: "bound" as const } : {}),
      ...(right.localProcedureAnchor ? { localProcedureAnchor: right.localProcedureAnchor } : {}),
      ...(right.ownsProcedureActivities ? { ownsProcedureActivities: true } : {}) };
    return right.selectedProcedureSite === "closed" && right.siteBoundary
      ? procedureSiteScalar(bound, "closed", right.siteBoundary) : bound;
  }
  if (left.localUnresolvedPoint?.role === "required" &&
      (right.localUnresolvedPoint?.role !== "operand" ||
       left.localUnresolvedPoint.source.start !== right.localUnresolvedPoint.source.start ||
       left.localUnresolvedPoint.source.end !== right.localUnresolvedPoint.source.end)) return;
  if (right.procedurePeriod === "open") return;
  const timedProcedure = receivesTimedProcedureActivity(left);
  const signedProcedure = receivesSignedProcedureActivity(left);
  const nominalWarning = left.localNominalWarning;
  if (left.lexicalMaterialActivity === "owner" && right.lexicalMaterialActivity === "open-nominal") return;
  // An Event's temporal reading can supply exactly the Time already selected
  // by the procedure. The original unifier assigns it to the Action, not a dose.
  const productActivity = left.localArgument?.mode === "attached" && left.localArgument.followingProductActivity;
  const selectedProduct = productActivity && productActivity.end === sourceEnd &&
    productActivity.identity === right.productActivityIdentity;
  const selectedTimeEvent = left.selectedProcedureSite !== "pending" && left.members === 1 &&
    (selectedProduct || left.pendingProcedureAdjunctEnd === sourceEnd &&
      !!left.localTimeIdentity && left.localTimeIdentity === right.localTimeIdentity) &&
    !!(right.traits & SIGN_TRAIT_BITS["event-adjunct"]);
  const localConsumption = left.preparationActivity === "owner" && right.preparationActivity === "operand";
  if ((right.localProcedureActivity === "open" || selectedTimeEvent) &&
      (selectedTimeEvent || left.selectedProcedureSite === "closed" || left.localProcedureAnchor || left.localProcedureActivity === "bound" || timedProcedure || signedProcedure || localConsumption || nominalWarning)) {
    if (left.localTimeIdentity && !selectedTimeEvent || (left.pendingProcedureAdjunctEnd !== undefined && left.pendingProcedureAdjunctEnd !== sourceEnd)) return;
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (selected?.construction.operation !== "unify" || selected.construction.kind !== "head-adjunct" ||
        selected.construction.headSide !== "left") return;
    const scheduled = selectedTimeEvent && !!(left.traits & SIGN_TRAIT_BITS["administration-head"]);
    const result = scalarConstraint(selected, left.traits, left.route, scheduled || left.procedurePeriod === "bound" && left.schedule, false, false,
      left.clause, left.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false);
    if (nominalWarning) {
      // A local authored Event modifies the original warning, not the
      // warning's nominal or an executable medication schedule.
      const scoped = left.directiveCoordination ? withDirectiveCoordination(result, left.directiveCoordination) : result;
      return warningPredicateTarget(retainIndependentAdvice(scoped, !!left.independentAdvice), "bound");
    }
    // Preserve the selected prohibition as the owner of the Activity.
    if (signedProcedure) {
      const signed = left.signedAlternative ? signedAlternativeScope(result, left.signedAlternative) : result;
      const original = left.directiveCoordination ? withDirectiveCoordination(signed, left.directiveCoordination) : signed;
      if (right.postposedMedicationAdvice !== "activity") return original;
      const key = original.key + "|bound-medication-warning";
      return { ...original, postposedMedicationAdvice: "bound", key, countFreeKey: key };
    }
    // A Method's original Event is a schedule, not an ancillary Activity.
    if (scheduled) {
      // This mother has received the Action's last Time. It is no longer
      // a head marker, and keeps the position and ordinary scope ports.
      const traits = (left.traits & ~SIGN_TRAIT_BITS.marked) | SIGN_TRAIT_BITS.adjunct | SIGN_TRAIT_BITS.procedure;
      const timed = positionedCalendarSource(scalarConstraint(selected, traits, left.route, true, false, false,
        left.clause, left.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false));
      const located = left.selectedProcedureSite === "closed" && left.siteBoundary
        ? scheduledLocatedProcedure(procedureSiteScalar(timed, "closed", left.siteBoundary)) : timed;
      return left.scopeCoordination === "target" ? withScopeCoordination(located, "target") : located;
    }
    // A material or target can close an Action inside an Event. Only a
    // separately licensed directive owns the Activity at this level.
    const ownsProcedureActivities = selectedTimeEvent && !left.siteBoundary?.nonfinite || timedProcedure || !!left.ownsProcedureActivities || independentlyLicensed || localConsumption ||
      !!left.siteBoundary && !left.siteBoundary.nonfinite;
    const key = result.key + "|local-procedure-activity-bound" +
      (left.procedurePeriod === "bound" ? "|procedure-period-bound" : "") +
      (left.localProcedureAnchor || localConsumption ? "|bound-material" : "") + (ownsProcedureActivities ? "|owned-activities" : "");
    const bound: ScalarUnificationConstraint = { ...result, key, countFreeKey: key, localProcedureActivity: "bound",
      ...(left.procedurePeriod === "bound" ? { procedurePeriod: "bound" as const } : {}),
      localProcedureAnchor: left.localProcedureAnchor || (localConsumption ? true : undefined) };
    // A proven directional Event discharges only the Time that the original
    // procedural owner was waiting for. Its distinct cadence remains open.
    if (selectedTimeEvent && left.localProcedureAnchor && left.procedureCadence === "owner" && ownsProcedureActivities)
      return procedureCadenceState(retainIndependentAdvice(withDirectiveCoordination(
        { ...bound, ownsProcedureActivities: true }, "ancillary"), true), "owner");
    // The original finite directive has now received its own Site and Activity.
    // It can be coordinated as an Action without reinterpreting its Activity as another step.
    if ((timedProcedure || left.localProcedureAnchor && left.pendingProcedureAdjunctEnd === sourceEnd && ownsProcedureActivities) && !left.localProcedureScope && left.directiveCoordination === "ancillary")
      return retainIndependentAdvice(withDirectiveCoordination({ ...bound, ownsProcedureActivities: true }, "ancillary"), true);
    return ownsProcedureActivities ? { ...bound, ownsProcedureActivities: true } : bound;
  }
  if (right.localProcedureActivity === "open" && left.members === 1 && left.scopeOwner &&
      !left.directiveScope && !left.preparationBinding && !left.signedNegative &&
      !!(left.traits & SIGN_TRAIT_BITS["administration-head"]) &&
      (left.traits & SIGN_TRAIT_BITS.dose || left.traits & SIGN_TRAIT_BITS.site &&
        (left.siteCoordinator === "conjunction" || left.scopeCoordination === "target")) &&
      (left.pendingEnd === undefined || left.pendingEnd >= sourceEnd)) {
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (selected?.construction.operation !== "unify" || selected.construction.kind !== "head-adjunct" ||
        selected.construction.headSide !== "left") return;
    const result = scalarConstraint(selected, left.traits, left.route, left.schedule, left.prn,
      left.cycle, left.clause, 1, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false,
      left.pendingStart, left.pendingEnd !== undefined && left.pendingEnd > sourceEnd ? left.pendingEnd : undefined);
    const key = result.key + "|bound-measured-relative-activity";
    return { ...result, key, countFreeKey: key, measuredRelativeActivity: true };
  }
  const localHandling = left.localArgument?.mode === "attached" && left.localArgument.role === AdviceArgumentRole.Manner;
  if (right.governedActivity?.stage === "operand" && (!right.closedInstructionAdjunct || localHandling)) {
    const governed = pendingGovernedActivity(left), offered = right.governedOpaque;
    const opaque = governed && offered && offered.start === governed.start && offered.end === governed.end;
    if (!governedActivityReceiver(left, !!opaque)) return;
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (selected?.construction.operation !== "unify" || selected.construction.kind !== "head-adjunct" ||
        selected.construction.headSide !== "left") return;
    // Closing this relative does not turn an existing measured
    // administration into a procedure. A solely authored handling
    // Method can expose that port once its selected Manner closes.
    const traits = localHandling ? left.traits | SIGN_TRAIT_BITS.procedure : left.traits;
    const value = scalarConstraint(selected, traits, left.route, left.schedule, left.prn, left.cycle,
      left.clause, left.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false,
      undefined, undefined, left.directiveScope, left.signedNegative);
    const actions = right.governedActivity.actions;
    const key = value.key + "|selected-activity:" + actions;
    const result: ScalarUnificationConstraint = { ...value, governedActivity: { stage: "selected", actions }, key, countFreeKey: key };
    return left.localArgument?.mode === "attached" && left.localArgument.role === AdviceArgumentRole.Manner
      ? withLocalArgumentPort(result, left.localArgument) : result;
  }
  if (left.governedActivity?.stage === "operand" && !left.closedInstructionAdjunct) return;
  if (left.localProcedureAnchor && !left.localProcedureActivity ||
      right.localProcedureAnchor && !right.localProcedureActivity) return;
  // A preparation's selected Amount owns its local timing. A Route,
  // another Amount or a linker must instead satisfy its original recipient
  // or scope equation; none can be a modifier of this material occurrence.
  const preparation = left.preparationBinding && left.members === 1 ? right :
    right.preparationBinding && right.members === 1 ? left : undefined;
  const headDestination = left.preparedDestination, nominalDestination = right.preparedDestination;
  const ownPreparedDestination = headDestination?.stage === "head" && nominalDestination?.stage === "nominal" &&
    left.preparationBinding && left.members === 1 && left.pendingEnd === sourceEnd &&
    nominalDestination.owner.start === sourceStart && nominalDestination.owner.end === sourceEnd &&
    equalStructuredValues(headDestination.owner, nominalDestination.owner) &&
    equalStructuredValues(headDestination.amount, nominalDestination.amount);
  // A provider's Repeat Amount uses the same lexical binding carrier
  // as preparation. Its selected local note belongs to that same dose,
  // not to a preparation, recipient, or independently timed procedure.
  const ownRepeatManner = !!left.providerRepeatPosition?.selected &&
    right.closedAdministrationStyle && sourceEnd < left.providerRepeatPosition.end;
  if (preparation && (!(preparation.schedule || preparation.prn || preparation.lexicalSiteTarget ||
      ownPreparedDestination || ownRepeatManner || preparation.closedInstructionAdjunct === "event") || preparation.route || preparation.members ||
      preparation.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marker |
        (ownPreparedDestination ? 0 : SIGN_TRAIT_BITS.marked)))) return;
  const localClock = left.selectedProcedureSite === "closed" && left.pendingProcedureAdjunctEnd === sourceEnd &&
    !!left.localTimeIdentity && left.localTimeIdentity === right.localTimeIdentity && right.positionedTime;
  const localElapsed = left.selectedProcedureSite === "closed" && left.pendingProcedureAdjunctEnd === sourceEnd &&
    !!left.pendingProcedureDuration && !left.schedule && !!right.frontedElapsed &&
    elapsedPointSelects(right.frontedElapsed, left.pendingProcedureDuration);
  // A relative Time restrains an existing cadence; it cannot create one.
  // Its selected Point and coordination stay on the original daughter.
  const markedClock = right.displacedClock === "prefixed-argument";
  const clockArgument = left.schedule && (right.displacedClock === "argument" || markedClock) && right.schedule;
  if (left.selectedProcedureSite === "closed" && left.siteBoundary && (!left.pendingProcedureAdjunctEnd || localClock || localElapsed) &&
      (!!(right.traits & SIGN_TRAIT_BITS["local-cadence-indication"]) || localClock || localElapsed || clockArgument) && !right.selectedProcedureSite && !right.members && !right.route && !right.cycle &&
      !(right.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marker)) &&
      (!(right.traits & SIGN_TRAIT_BITS.marked) || markedClock) &&
      (clockArgument || right.type === "schedule-sign" && right.schedule && !left.schedule && !right.prn ||
       right.type === "prn-sign" && right.prn && !left.prn && !right.schedule)) {
    const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "unify" ||
        !(schema.construction.kind === "head-adjunct" && schema.construction.headSide === "left" ||
          (localClock || clockArgument) && schema.construction.kind === "generic" && schema.motherType === "clause-sign" ||
          localElapsed && schema.construction.kind === "head-complement" && schema.construction.headSide === "left")) return;
    const traits = left.traits;
    const value = scalarConstraint(schema, traits, false, left.schedule || right.schedule, left.prn || right.prn,
      false, left.clause, 1, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false);
    const closed = procedureSiteScalar(value, "closed", left.siteBoundary);
    if (!localElapsed && !left.scheduledLocalSite && !localClock && !clockArgument &&
        !(right.schedule && right.traits & SIGN_TRAIT_BITS["local-cadence-indication"])) return closed;
    return scheduledLocatedProcedure(closed);
  }
  if (left.selectedProcedureSite || right.selectedProcedureSite) {
    if (left.selectedProcedureSite !== "pending" || right.selectedProcedureSite ||
        right.members || !(right.traits & SIGN_TRAIT_BITS.site) || right.route && !right.siteSuppliesRoute || right.schedule ||
        (left.restrictedSiteDemand
          ? right.type !== "restricted-site-phrase" || right.sourceOperation !== "restrict-site" || left.pendingStart !== right.restrictedSiteStart
          : right.type !== "site-sign" && right.type !== "head-marker-phrase") || left.pendingEnd !== sourceEnd ||
        !left.siteBoundary || left.lexicalSiteTarget !== right.lexicalSiteTarget || left.localSiteGovernor?.relation !== right.localSiteGovernor?.relation ||
        left.localSiteGovernor?.system !== right.localSiteGovernor?.system ||
        left.localSiteGovernor?.code !== right.localSiteGovernor?.code) return;
    const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "unify" ||
        !(schema.motherType === "clause-sign" || (left.traits & SIGN_TRAIT_BITS["administration-head"]) &&
          (left.localTimeIdentity || left.materialValence || left.pendingProcedureDuration || left.siteBoundary.cleansing) &&
          schema.construction.kind === "head-complement" &&
          schema.construction.headSide === "left")) return;
    const traits = ((left.traits | right.traits | SIGN_TRAIT_BITS.procedure | SIGN_TRAIT_BITS["closed-action-site"]) &
      ~(SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["site-head"] |
        SIGN_TRAIT_BITS["site-location"] | SIGN_TRAIT_BITS["event-adjunct"]));
    const value = procedureSiteScalar(scalarConstraint(schema, traits, left.route || right.route, false, false, false, left.clause,
      1, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false), "closed", left.siteBoundary);
    const typed = !left.route && right.siteSuppliesRoute && schema.motherType === "clause-sign" ? withSiteSuppliedRoute(value) : value;
    const closed = procedureAdjunctExtent(left.localTimeIdentity ? withLocalTimeIdentity(typed, left.localTimeIdentity) : typed, left.pendingProcedureAdjunctEnd);
    if (left.pendingProcedureDuration) return withElapsedDemand(closed, left.pendingProcedureDuration, true);
    if (left.materialValence) return withMaterialValence(closed, left.materialValence);
    return left.signedAlternative && closed.pendingProcedureAdjunctEnd === undefined
      ? signedAlternativeScope(withSignedRoute(closed, left.signedRouteCode), left.signedAlternative) : closed;
  }
  if (left.calendarHold === "open" || left.calendarHold === "targeted" || left.calendarHold === "marked") {

    // Only the selected Time can carry its own unit stop past the Action.
    const stopped = left.pendingWithholdClock && right.localClockStop && left.localTimeIdentity &&
      left.localTimeIdentity === right.localTimeIdentity;
    if (left.pendingEnd !== sourceEnd && !stopped || right.members || !right.schedule || right.route || right.prn ||
        right.cycle || right.type !== "head-marker-phrase" && right.type !== "schedule-sign" && right.type !== "clause-sign") return;
    const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "unify" || schema.motherType !== "clause-sign") return;
    const traits = (left.traits & ~SIGN_TRAIT_BITS.marked) | SIGN_TRAIT_BITS.procedure | SIGN_TRAIT_BITS.adjunct;
    if (left.pendingWithholdClock) {
      if (!right.positionedTime || right.type !== "schedule-sign") return;
      // The local Clock closes an actual withholding directive, not a
      // clinical exclusion until an administration selects this target.
      const selected = scalarConstraint(schema, traits, false, false, false, false, left.clause,
        1, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false,
        undefined, undefined, "target", left.signedNegative);
      const key = selected.key + "|selected-withhold-clock";
      return { ...selected, measuredWithholdTarget: true, measuredProhibition: ProhibitionSlot.Head | ProhibitionSlot.Time,
        positionedWithholdTarget: true, key, countFreeKey: key };
    }
    if (left.signedNegative && left.measuredProhibition === ProhibitionSlot.Head) {
      if (right.calendarDay !== "governed") return;
      const held = scalarConstraint(schema, traits | SIGN_TRAIT_BITS["clinical-adjunct"],
        false, false, false, false, left.clause, 1, left.owned + right.owned, true,
        left.sourceWidth + right.sourceWidth, false, undefined, undefined, "target", true);
      return closedSignedCalendar(held);
    }
    const held = scalarConstraint(schema, traits | SIGN_TRAIT_BITS["clinical-adjunct"],
      false, false, false, false, left.clause, 1, left.owned + right.owned, true,
      left.sourceWidth + right.sourceWidth, false, undefined, undefined, "target");
    if (left.calendarHold === "targeted") return calendarState(held, "dated", undefined, left.calendarNominalStart);
    if (left.calendarHold === "marked") return calendarState(held, "selected", left.calendarSequence, left.calendarNominalStart);
    const key = held.key + "|calendar-hold";
    return { ...held, calendarHold: "closed", key, countFreeKey: key };
  }
  const qualified = signedCadenceQualifier(left, right);
  const adjunct = qualified || signedLocalAdjunctOperand(right);
  if (adjunct && (signedLocalAdjunctsOpen(left) & adjunct) &&
      (adjunct !== ProhibitionSlot.Route || left.signedRouteCode === right.signedRouteCode)) {
    const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (schema?.construction.operation === "unify" &&
        (schema.construction.kind === "generic" || schema.construction.kind === "head-adjunct" && schema.construction.headSide === "left")) {
      const value = scalarConstraint(schema, left.traits, left.route, left.schedule, false, left.cycle,
        left.clause, left.members, left.owned + right.owned, left.scopeOwner, left.sourceWidth + right.sourceWidth,
        false, undefined, undefined, left.directiveScope, left.signedNegative);
      const marked = signedAlternativeScope(withSignedRoute(value, left.signedRouteCode), left.signedAlternative!);
      const scope = left.directiveCoordination ? withDirectiveCoordination(marked, left.directiveCoordination) : marked;
      // A locally owned Event does not erase an already selected group Clock.
      const measuredProhibition = positionedSignedGroup(left)
        ? (left.measuredProhibition ?? 0) | (adjunct & ProhibitionSlot.Course) : undefined;
      const slots = (left.localAdjunctSlots ?? 0) | adjunct |
        (right.procedureCadence === "operand" && !right.localCalendarSlots ? ProhibitionSlot.Cadence : 0);
      const local = withSignedLocalAdjunctSlots(scope, slots);
      if (!measuredProhibition) return local;
      const suffix = "|measured-prohibition:" + measuredProhibition;
      return { ...local, measuredProhibition, key: local.key + suffix, countFreeKey: local.countFreeKey + suffix };
    }
  }
  // A measured peer with its own cadence can select both a weekday
  // and an interval, in either order. The original schema assigns each
  // qualifier's recipients; consuming a facet cannot reopen it.
  if (left.signedAlternative === "closed-action" && right.schedule && !right.members && !right.prn && !right.cycle) {
    const first = left.procedureCadence === "bound";
    const weekday = right.calendarDay === "governed" && right.type === "head-marker-phrase";
    const paired = first && right.datedClockOperand === "schedule";
    const choice = first && right.clockChoiceOperand === "closed";
    const groupClock = first && left.members > 1 && left.directiveCoordination === "coordinated" &&
      (choice || right.displacedClock === "point" && right.type === "schedule-sign");
    if (paired || groupClock || choice || weekday && (first || left.nextMeasuredQualifier === "weekday") ||
        right.clockIntervalOperand && (first || left.nextMeasuredQualifier === "interval")) {
      const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
      if (schema?.construction.operation !== "unify" || schema.construction.kind !== "head-adjunct" ||
          schema.construction.headSide !== "left") return;
      const traits = weekday || paired ? left.traits | SIGN_TRAIT_BITS["clinical-adjunct"] : left.traits;
      const scoped = scalarConstraint(schema, traits, false, false, false, false, left.clause,
        left.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false,
        undefined, undefined, "target", true);
      const nextMeasuredQualifier = first && !paired && !groupClock && !choice ? (weekday ? "interval" : "weekday") : undefined;
      const suffix = "|measured-prohibition:time" + (nextMeasuredQualifier ? "|next:" + nextMeasuredQualifier : "");
      const closed = signedAlternativeScope({ ...scoped, measuredProhibition: ProhibitionSlot.Head | ProhibitionSlot.Time, nextMeasuredQualifier,
        key: scoped.key + suffix, countFreeKey: scoped.countFreeKey + suffix }, "closed-action");
      return groupClock ? withDirectiveCoordination(closed, "coordinated") : closed;
    }
    if (first && left.directiveCoordination === "coordinated" && right.authoredDateBoundary) {
      const schema = selectSchema(left.traits, right.traits, undefined, undefined, false);
      if (schema?.construction.operation !== "unify") return;
      const scoped = scalarConstraint(schema, left.traits, false, false, false, false, left.clause,
        left.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false,
        undefined, undefined, "target", true);
      const key = scoped.key + "|measured-prohibition:date";
      return signedAlternativeScope(withDirectiveCoordination({ ...scoped, measuredProhibition: ProhibitionSlot.Head | ProhibitionSlot.Time,
        key, countFreeKey: key }, "coordinated"), "closed-action");
    }
  }
  if (receivesProhibitionModifier(left) && !right.members && !right.route && !right.cycle) {
    if (right.prn && !right.schedule && right.type === "prn-sign")
      return prohibitedModifier(left, right, left, ProhibitionSlot.Need);
    if (right.schedule && !right.prn && (right.type === "schedule-sign" || right.calendarDay &&
        (right.type === "head-marker-phrase" || right.type === "clause-sign"))) {
      // An independently selected cadence does not fill a weekday or a
      // clock. A single governed weekday+clock daughter occupies both.
      const slots = (right.calendarDay ? ProhibitionSlot.Day : 0) |
        (right.positionedTime ? ProhibitionSlot.Time : 0) |
        (right.courseQualifier ? ProhibitionSlot.Course : 0) |
        (right.traits & SIGN_TRAIT_BITS["local-cadence-indication"] ? ProhibitionSlot.Cadence : 0);
      return prohibitedModifier(left, right, left, slots || ProhibitionSlot.Time);
    }
  }
  if (left.directiveScope === "target" && left.pendingEnd === sourceEnd &&
      !right.directiveScope && !right.members && !right.route && !right.prn && !right.cycle &&
      (right.schedule || right.relativeTime) && right.traits & SIGN_TRAIT_BITS["event-adjunct"]) {
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (selected?.construction.kind !== "head-adjunct" || selected.construction.headSide !== "left") return;
    const traits = (left.traits | SIGN_TRAIT_BITS["event-adjunct"]) & ~SIGN_TRAIT_BITS.marked;
    return scalarConstraint(selected, traits, false, false, false, false, left.clause,
      1, left.owned + right.owned, left.scopeOwner, left.sourceWidth + right.sourceWidth,
      false, undefined, undefined, "target", left.signedNegative);
  }
  // A selected lexical Amount does not introduce another Action.
  // Its already-declared original owner must be the same pending Method;
  // final native unification verifies the actual Action identity.
  if (left.amountOwner) return;
  const amountOwner = right.amountOwner;
  // The same directive head cannot select a different lexical owner's
  // Amount. A leading marker can conceal the difference in source starts.
  if (amountOwner?.siteHead && left.pendingSiteHead &&
      amountOwner.siteHead.span.start !== left.pendingSiteHead.span.start &&
      !selectedArgumentHeads([left.pendingSiteHead])(amountOwner.siteHead)) return;
  const completesMeasuredOwner = openAmount && (amountOwner?.measuredNominal || amountOwner?.indicatedAmount || amountOwner?.qualifiedWording) && !amountOwner.site && !amountOwner.priorComplement &&
    ownsOpenMeasuredAmount(left, amountOwner.argument, amountOwner.end);
  if ((amountOwner?.indicatedAmount || amountOwner?.qualifiedWording) && !completesMeasuredOwner) return;
  if (amountOwner && (left.members !== 1 ||
      !(left.traits & SIGN_TRAIT_BITS["administration-head"]) || sourceStart !== amountOwner.start ||
      !completesMeasuredOwner && (left.traits & SIGN_TRAIT_BITS.dose ||
        (amountOwner.site ? !(left.traits & SIGN_TRAIT_BITS.site) || left.pendingEnd !== amountOwner.end :
          amountOwner.priorComplement ? !ownsPriorAmountComplement(left, amountOwner.end) :
          left.type !== "method-sign" || (amountOwner.measuredNominal
            ? left.pendingEnd !== undefined && left.pendingEnd !== amountOwner.end : left.pendingEnd !== undefined))))) return;
  if (right.indicatedConsequent) return;
  if (left.indicatedConsequent && (right.members !== 1 || right.prn || right.preparationBinding ||
      right.signedNegative || !right.scopeOwner || !(right.traits & SIGN_TRAIT_BITS.dose) ||
      !(right.traits & SIGN_TRAIT_BITS["administration-head"]) || right.directiveScope || right.relativeTime)) return;
  // An already attached guard is not another open directive slot. Its
  // original local Action can be the head selected by an overt marker.
  const markedScopeHead = left.directiveScope && !right.directiveScope && left.localProcedureScope &&
    left.directiveScope !== "target" && right.type === "connector-sign" && !right.members ? "left" :
    right.directiveScope && !left.directiveScope && right.localProcedureScope &&
    right.directiveScope !== "target" && left.type === "connector-sign" && !left.members ? "right" : undefined;
  if (left.relativeTime || right.relativeTime || (left.directiveScope || right.directiveScope) && !markedScopeHead ||
      left.members && right.members || (left.traits & SIGN_TRAIT_BITS["administration-head"]) &&
      (right.traits & SIGN_TRAIT_BITS["administration-head"])) return;
  const members = left.members || right.members;
  const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
  if (!selected || markedScopeHead && (selected.construction.kind !== "head-marker" ||
      selected.construction.headSide !== markedScopeHead)) return;
  // A native Schedule may carry its eligibility before the Amount/Method
  // closes. This is one selected dependency, not a new day or dose.
  const activityDay = right.activityDay === "operand";
  const selectedDay = right.activityDay === "selected";
  if (left.activityDay === "operand" ||
      (activityDay || selectedDay) && (left.signedNegative || left.pendingEnd !== undefined ||
        left.preparationBinding || selected.construction.operation !== "unify" ||
        selected.construction.headSide === "right" ||
        activityDay && (!left.schedule || !left.scopeOwner ||
          left.members > 1 || left.members === 1 && !(left.traits & SIGN_TRAIT_BITS.dose)) ||
        selectedDay && (right.members !== 0 || !right.schedule))) return;
  // A complete administration note can be internal to the same measured
  // Action. Its original right boundary remains pending until a later
  // daughter discharges it; the note cannot satisfy another selected slot.
  // A bare authored unit Amount also accepts its measured wording. With
  // no Action head the registered construction is scalar UNIFY, not a
  // headed adjunct. The note itself is never a route, Amount or Time.
  const literalNote = right.measuredNoteOwner?.start === sourceStart && !left.members && left.scopeOwner &&
    left.type === "dose-sign" && !!(left.traits & SIGN_TRAIT_BITS.dose) && !left.signedNegative &&
    selected.construction.kind === "generic" && selected.construction.operation === "unify";
  const frontedProhibition = left.closedInstructionAdjunct === "prohibition";
  const prohibition = frontedProhibition || right.closedInstructionAdjunct === "prohibition";
  const recipient = frontedProhibition ? right : left;
  if (prohibition && (recipient.members !== 1 || recipient.signedNegative ||
      recipient.pendingStart !== undefined || recipient.pendingEnd !== undefined ||
      !(recipient.scopeOwner || recipient.scopeCoordination === "target" && recipient.schedule) ||
      !(recipient.traits & SIGN_TRAIT_BITS.dose) || !(recipient.traits & SIGN_TRAIT_BITS["administration-head"]) ||
      selected.construction.kind !== "head-adjunct" ||
      selected.construction.headSide !== (frontedProhibition ? "right" : "left"))) return;
  if (!prohibition && (left.closedInstructionAdjunct || !literalNote && right.closedInstructionAdjunct &&
      (left.members !== 1 || !left.scopeOwner || left.signedNegative || left.pendingStart !== undefined ||
        (left.pendingEnd !== undefined && !(right.closedInstructionAdjunct === "note" && (left.pendingEnd >= sourceEnd || requiredNote) &&
          !left.materialValence && !left.localArgument && !left.pendingSiteHead)) || !(left.traits & SIGN_TRAIT_BITS.dose) ||
        !(ownRepeatManner && selected.construction.kind === "generic" && selected.construction.operation === "unify") &&
          (selected.construction.kind !== "head-adjunct" || selected.construction.headSide !== "left")))) return;
  const supplied = right.localArgument?.mode === "operand" ? right.localArgument : undefined;
  const required = left.localArgument?.mode === "required" || supplied && left.localArgument?.mode === "available" && !left.localArgument.afterSite && !left.localArgument.afterProduct
    ? left.localArgument : undefined;
  if (left.localArgument?.mode === "operand" || right.localArgument?.mode === "required") return;
  if (required || supplied) {
    if (!required || !supplied || required.role !== supplied.role ||
        required.owner.start !== supplied.owner.start || required.owner.end !== supplied.owner.end ||
        required.argument.start !== supplied.argument.start || required.argument.end !== supplied.argument.end ||
        selected.construction.operation !== "unify" || (selected.construction.kind !== "head-adjunct" &&
        !(supplied.role === AdviceArgumentRole.Manner && right.route && selected.construction.kind === "head-complement")) ||
        selected.construction.headSide !== "left") return;
  }
  const operation = selected.construction.operation;
  if (left.eventTail === "required" && (operation !== "unify" ||
      selected.construction.kind !== "head-adjunct" || selected.construction.headSide !== "left")) return;
  if (supply && (selected.construction.kind !== "head-adjunct" || selected.construction.headSide !== "left")) return;
  const markedWeekdays = right.type === "head-marker-phrase" && right.weekdayExclusion === "marked";
  const exclusion = right.calendarExclusion && (right.type === "clinical-adjunct-sign" || markedWeekdays);
  if (markedWeekdays && (!left.scopeOwner || left.signedNegative || left.directiveScope || left.preparationBinding ||
      !(left.traits & SIGN_TRAIT_BITS.dose) || left.pendingStart !== undefined || left.pendingEnd !== undefined)) return;
  // A dose-position exception selects a measured schedule. The
  // production owns allocation (including no matching position).
  // A local weekday or date on a positioned Time needs that same
  // measured owner unless a bounded recurrence already selects it.
  // A selected dose can take a day or date exception before its cadence.
  // A position exception still needs an existing schedule.
  const pendingCadence = (exclusion || left.calendarExclusion) && !left.schedule && !left.positionedTime &&
    !!(left.traits & SIGN_TRAIT_BITS.dose) && left.scopeOwner && !left.preparationBinding &&
    (left.members === 1 && selected.construction.kind === "head-adjunct" && selected.construction.headSide === "left" ||
     !left.members && (left.type === "dose-sign" || left.type === "clause-sign") && selected.construction.kind === "generic");
  if (exclusion) {
    if (!left.schedule && (!pendingCadence || right.calendarExclusion === "position" || markedWeekdays) ||
        left.calendarExclusion || operation !== "unify" ||
        selected.construction.headSide === "right") return;
    if (right.calendarExclusion === "position" || left.positionedTime && !left.boundedRecurrence) {
      if (left.members !== 1 && !measuredPreparationRecipient(left) ||
          !left.scopeOwner || !(left.traits & SIGN_TRAIT_BITS.dose) ||
          left.pendingEnd !== undefined && left.pendingEnd !== sourceEnd) return;
    }
  }
  // A later Time adjunct refines an already restricted head. An
  // unsaturated Calendar adjunct has no head for that Time to select.
  const carryExclusion = left.calendarExclusion && left.type !== "clinical-adjunct-sign" &&
    !right.calendarExclusion && (left.schedule ? right.courseQualifier :
      pendingCadence && right.schedule && right.type === "schedule-sign") &&
    !right.members && !(right.traits & SIGN_TRAIT_BITS.dose) &&
    operation === "unify" && selected.construction.headSide !== "right";
  if (left.calendarExclusion && !carryExclusion || right.calendarExclusion && !exclusion) return;

  // The registered anatomical head takes an adjacent selected locative Site.
  // It is the head, not its spatial target, that supplies the result's Route.
  if (operation === "locate-site" && !members) {
    if (left.sourceOperation === "locate-site") return;
    // A governed Site cannot locate itself. The same nominal may instead
    // supply a registered calendar complement to this administration.
    const target = left.localSiteGovernor, location = right.localSiteGovernor;
    if (target && location && target.code === location.code && target.system === location.system) return;
    return scalarConstraint(selected, left.traits & ~SIGN_TRAIT_BITS["site-location"],
      left.route, left.schedule, left.prn, left.cycle, left.clause, 0, left.owned + right.owned,
      left.scopeOwner, left.sourceWidth + right.sourceWidth, false);
  }
  const leftRelative = left.type === "site-relative-marker-sign" ||
    left.type === "site-predicate-sign" || left.type === "site-relative-clause";
  const rightRelative = right.type === "site-relative-marker-sign" ||
    right.type === "site-predicate-sign" || right.type === "site-relative-clause";
  if (leftRelative || rightRelative) {
    // Only the operations in the existing construction table can close a
    // relative marker or consume the resulting relative as a Site modifier.
    if (operation === "form-site-relative") {
      const body = scalarConstraint(selected, SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS["site-relative"],
        false, false, false, false, undefined, 0, left.owned + right.owned, true,
        left.sourceWidth + right.sourceWidth, false);
      return body;
    }
    if (operation !== "restrict-site" || selected.construction.headSide !== "left" || members) return;
    const body = scalarConstraint(selected, left.traits & ~SIGN_TRAIT_BITS["site-location"],
      left.route, left.schedule, left.prn, left.cycle, left.clause, 0, left.owned + right.owned,
      left.scopeOwner, left.sourceWidth + right.sourceWidth, false);
    const suffix = "|restricted-site-onset:" + sourceStart;
    return { ...body, key: body.key + suffix, countFreeKey: body.countFreeKey + suffix,
      restrictedSiteStart: sourceStart };
  }
  if (left.localProcedureActivity === "bound" && right.type === "connector-sign" &&
      operation === "unify" && selected.construction.kind === "head-marker" && selected.construction.headSide === "left") {
    const value = scalarConstraint(selected, left.traits | SIGN_TRAIT_BITS.marked,
      false, false, false, false, left.clause, left.members, left.owned + right.owned, true,
      left.sourceWidth + right.sourceWidth, false);
    const key = value.key + "|marked-procedure-activity";
    return { ...value, key, countFreeKey: key, localProcedureActivity: "marked" };
  }
  if (right.localProcedureActivity === "open" || left.localProcedureActivity === "open" ||
      operation !== "unify" || selected.motherType === "site-coordination-phrase" &&
        !left.siteCoordinator && !right.siteCoordinator) return;
  let traits = (left.traits | right.traits) & ~(SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked);
  if (selected.motherType !== "site-sign" && selected.motherType !== "restricted-site-phrase")
    traits &= ~(SIGN_TRAIT_BITS["site-head"] | SIGN_TRAIT_BITS["site-location"]);
  if (selected.construction.kind === "head-marker") traits |= SIGN_TRAIT_BITS.marked;
  if (traits & SIGN_TRAIT_BITS.dose) traits &= ~SIGN_TRAIT_BITS["regimen-adjustment-head"];
  if (members) traits &= ~SIGN_TRAIT_BITS["event-adjunct"];
  const owner = left.members ? left : right.members ? right : undefined;
  const pendingStart = owner?.pendingStart !== undefined && owner.pendingStart < sourceStart ? owner.pendingStart : undefined;
  const pendingEnd = owner?.pendingEnd !== undefined && owner.pendingEnd > sourceEnd ? owner.pendingEnd : undefined;
  if (members && pendingStart === undefined && pendingEnd === undefined) traits |= SIGN_TRAIT_BITS.procedure;
  // Retain the sole actual Action's force facts and the complete source
  // width. The instruction feature allowance is derived from that width,
  // so the same source has one bound across all lexical partitions.
  const scopeOwner = owner?.scopeOwner ?? true;
  const sourceWidth = left.sourceWidth + right.sourceWidth;
  let result = scalarConstraint(selected, traits, left.route || right.route, left.schedule || right.schedule,
    left.prn || right.prn, left.cycle || right.cycle, left.clause ?? right.clause, members, left.owned + right.owned,
    scopeOwner, sourceWidth, owner?.preparationBinding ?? false, pendingStart, pendingEnd);
  // A recurrence can take the original coordinator before it meets
  // the signed peer. Neither daughter supplies the missing governor.
  if (!members && left.procedureCadence === "operand" && right.signedAlternative === "connector" &&
      selected.construction.kind === "head-marker" && selected.construction.headSide === "left")
    result = retainOriginalCoordinationMarker(result, right.originalCoordinationMarker);
  if (!left.members && left.schedule && left.originalCoordinationMarker && !right.scopeOwner &&
      right.signedAlternative === "peer" && selected.construction.kind === "generic")
    result = retainOriginalCoordinationMarker(signedAlternativeScope(result, right.signedAlternative),
      left.originalCoordinationMarker);
  // Time and positive advice retain the marker the original ordinary
  // operation left outstanding. Consume exactly the same coordinator
  // merge as concrete unification, including on further Time refinement.
  if (!left.members && !left.prn && !left.route && !left.cycle && (left.schedule || left.originalCoordinationMarker) &&
      !(left.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"])) &&
      (right.scheduledWithAdvice === "modifier" || selected.construction.kind === "head-adjunct" &&
        left.schedule && left.positionedTime && right.directiveCoordination === "marked-ancillary" &&
        right.pendingActionOperator === "conjunction" && closedPositiveAdvice(right))) {
    const leftMarker = left.originalCoordinationMarker, rightMarker = right.originalCoordinationMarker;
    const marker = mergeCoordinationMarker(leftMarker, rightMarker);
    if (!marker && leftMarker && rightMarker) return;
    result = retainOriginalCoordinationMarker(scheduledWithAdvice(result, "modifier"), marker);
  }
  if (amountOwner?.qualifiedWording && completesMeasuredOwner)
    return awaitMeasuredNote(result, amountOwner.argument, amountOwner.qualifiedWording);
  if (suppliesIndependentMeasure && selected.construction.kind === "head-complement" && selected.construction.headSide === "left")
    return awaitingSelectedAmount(result, openAmount);
  if (!members && selected.construction.kind === "head-marker" && selected.construction.headSide === "right" &&
      nominalDestination?.stage === "nominal" && nominalDestination.owner.start < sourceStart &&
      nominalDestination.owner.end === sourceEnd)
    result = keepPreparedDestination(result, nominalDestination);
  if (headDestination?.stage === "head" && pendingEnd === headDestination.owner.end &&
      selected.construction.kind === "head-marker" && selected.construction.headSide === "left")
    result = keepPreparedDestination(result, headDestination);
  const procedureRoute = left.explicitProcedureNominalRoute;
  if (procedureRoute && selected.construction.headSide === "left" && !right.members &&
      sourceEnd <= procedureRoute.route.end && (right.route || right.traits & SIGN_TRAIT_BITS.site))
    result = withExplicitProcedureNominalRoute(result, procedureRoute);
  const application = left.applicationProduct, applicationComplement = right.applicationProduct;
  if (selected.construction.headSide === "left" &&
      selected.construction.kind === "head-complement" && application?.state === "owner" &&
      applicationComplement?.state === "product" &&
      application.object.start === applicationComplement.object.start && application.object.end === applicationComplement.object.end)
    result = withApplicationProduct(result, { ...applicationComplement, state: "bound" });
  else if (selected.construction.headSide === "left" &&
      selected.construction.kind === "head-adjunct" && !right.members && !right.prn && !right.route &&
      right.procedureCadence === "operand" && application?.state === "bound")
    result = withApplicationProduct(result, application);
  else if (!members && selected.construction.kind === "head-adjunct" && selected.construction.headSide === "left" &&
      !right.route && right.procedureCadence === "operand" && application?.state === "product")
    result = withApplicationProduct(result, application);
  if (owner?.pendingSiteHead && pendingEnd && members === 1 && !(traits & SIGN_TRAIT_BITS.dose))
    result = withPendingSiteHead(result, owner.pendingSiteHead, owner.pendingSiteTime);
  if (left.materialAttachment && !right.members && right.schedule && selected.construction.headSide === "left")
    result = withMaterialAttachment(result, left.materialAttachment.role, left.materialAttachment.amount);
  if (owner?.materialValence && pendingEnd === owner.materialValence.end && sourceEnd < owner.materialValence.start)
    result = withMaterialValence(result, owner.materialValence);
  // A prefix coordinator has no left operand inside the head it introduces.
  // A following unmarked modifier of the same single owner cannot supply it.
  // Do not propagate it through coordination, scope or a second owner.
  const { kind, headSide } = selected.construction;
  if (kind === "head-adjunct" && headSide === "left" && right.singleMeasuredActivity &&
      left.members === 1 && left.scopeOwner && !left.schedule && !left.prn && !left.signedNegative &&
      !left.preparationBinding && !left.directiveScope && left.traits & SIGN_TRAIT_BITS["administration-head"] &&
      !(left.traits & SIGN_TRAIT_BITS.dose) && pendingEnd === undefined && pendingStart === undefined) {
    const key = result.key + "|selected-unmeasured-event";
    result = { ...result, key, countFreeKey: key, selectedUnmeasuredEvent: true };
  }
  const retainsScope = headSide === "left" && (kind === "head-complement" || kind === "head-adjunct" || kind === "head-marker") &&
    left.members === 1 && !left.prn && !left.preparationBinding && !right.members && !right.prn && !right.scopeCoordination &&
    !(right.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"]));
  // A partial native adjunct can retain its governor. It cannot discharge the
  // complete selected Time or make the unfinished Action independently usable.
  if (retainsScope && left.localTimeIdentity && left.pendingProcedureAdjunctEnd !== undefined &&
      sourceEnd < left.pendingProcedureAdjunctEnd && right.localTimeIdentity &&
      right.traits & SIGN_TRAIT_BITS["event-adjunct"])
    result = procedureAdjunctExtent(withLocalTimeIdentity(result, left.localTimeIdentity), left.pendingProcedureAdjunctEnd);
  if (left.scopeCoordination === "leading" && (retainsScope ||
      kind === "head-marker" && headSide === "right" && left.type === "connector-sign" && right.scopeCoordination === "target"))
    result = withScopeCoordination(result, "leading");
  if (left.measuredPeerTime && (left.pendingEnd === undefined || left.pendingEnd === sourceEnd) &&
      right.schedule && !right.members && !right.cycle && !right.prn && !left.schedule && !left.prn &&
      selected.construction.kind === "head-adjunct" && selected.construction.headSide === "left" &&
      pendingEnd === undefined && pendingStart === undefined) {
    result = signedAlternativeScope(result, "peer");
    if (left.localMeasuredAdviceTarget && right.procedureCadence === "operand")
      result = procedureCadenceState(result, "bound");
  }
  if (!members) {
    const a = left.eventTail, b = right.eventTail, construction = selected.construction;
    if (a === "whole" && b === "whole" || operation === "unify" && construction.kind === "generic" &&
        (a === "left-of-conjunction" && b === "whole" || a === "whole" && b === "right-of-conjunction"))
      result = withEventTail(result, "whole");
    else if (a && b) {
      const tail = markedEventTail(construction, a, b);
      if (tail) result = withEventTail(result, tail);
    }
  }
  if (frontedProhibition || right.closedInstructionAdjunct) {
    const attached = frontedProhibition ? "prohibition" : right.closedInstructionAdjunct!;
    const key = result.key + "|attached-instruction-adjunct:" + attached;
    return { ...result, attachedInstructionAdjunct: attached, key, countFreeKey: key };
  }
  const waiting = left.localArgument;
  const product = right.productNominal;
  if (waiting?.mode === "available" && waiting.afterProduct && product &&
      waiting.afterProduct.concept === product.concept &&
      waiting.afterProduct.range.start === product.range.start && waiting.afterProduct.range.end === product.range.end &&
      selected.construction.kind === "head-complement" && selected.construction.headSide === "left")
    return withLocalArgumentPort(result, { ...waiting, mode: "required", afterProduct: undefined });
  if (required) return withLocalArgumentPort(result, { ...required, mode: "attached" });
  // A native source can acquire another selected modifier without losing
  // the measured recipient it already owns after a closed preparation.
  const headed = selected.construction.headSide === "right" ? right : left;
  const modifier = selected.construction.headSide === "right" ? left : right;
  if (headed.precedingProcedure && !!(modifier.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"])))
    return;
  if (headed.precedingProcedure && !modifier.members && result.members === headed.members &&
      (selected.construction.kind === "head-adjunct" || selected.construction.kind === "head-complement" ||
       selected.construction.kind === "head-marker"))
    result = retainProceduralAdministration(result);

  if (selected.construction.kind === "head-marker" && traits & SIGN_TRAIT_BITS.site) {
    const marker = left.siteCoordinator ?? right.siteCoordinator;
    if (marker && !(left.siteCoordinator && right.siteCoordinator)) result = withSiteCoordinator(result, marker);
  }
  if (demand && !supply) return withBoundedEventMeasure(result, demand);
  const open = earlier?.kind === "supply" && !later ? earlier :
    !earlier && !supply ? later : undefined;
  if (!members && open?.compoundEventEnd) return withBoundedEventMeasure(result, open);
  if (exclusion || carryExclusion) return calendarExclusionSource(result);
  // A completed measured Course offers the recurrence-level Calendar port.
  // An unbound position or an open local Time still uses its original slot.
  if (!owner?.signedNegative && boundedRecurrenceBody(result) && (left.boundedRecurrence ||
      left.schedule && right.courseQualifier && selected.construction.headSide === "left"))
    result = boundedRecurrenceSource(result);
  // A cadence that takes its own course remains one Time operand.
  // The unifier retains both source daughters. Record the discharged
  // course slot so another bound cannot grow a new recurrence reading.
  if (!members && left.procedureCadence === "operand" && right.courseQualifier &&
      !((left.localCalendarSlots ?? 0) & LocalProcedureCalendar.Course) &&
      (operation === "unify" || kind === "head-adjunct" && headSide === "left"))
    result = procedureCadenceState(result, "operand", LocalProcedureCalendar.Course);
  if (activityDay || selectedDay || left.activityDay === "selected") return activityDaySource(result, "selected");
  // A composed Schedule retains each independent temporal feature. Its
  // derived clause type must not hide the count and cadence from a consumer.
  if (!members && left.repeatModifier && right.repeatModifier &&
      !(left.repeatModifier & right.repeatModifier) &&
      boundedRepeatSchedule(left.repeatModifier | right.repeatModifier))
    return withRepeatModifier(result, left.repeatModifier | right.repeatModifier);
  // A generic marker retains a nominal Day, without claiming the
  // registered Calendar governor. A Clock can share that nominal.
  if (!members && result.schedule && !result.route && !result.prn && !result.cycle &&
      (left.calendarDay || right.calendarDay) && (left.positionedTime || right.positionedTime ||
        kind === "head-marker" && headSide === "right" && left.type === "connector-sign" && !left.schedule))
    result = calendarDaySource(result, "nominal");
  if (left.positionedTime || right.positionedTime) {
    result = positionedCalendarSource(result);
    if (!members && !(traits & (SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"])) &&
        // A selected Event argument belongs to its whole Event sign.
        // Only the original Clock identity survives a compound modifier.
        (left.localTimeIdentity ? left : right).type !== "event-complement-phrase" &&
        !!left.localTimeIdentity !== !!right.localTimeIdentity)
      result = withLocalTimeIdentity(result, (left.localTimeIdentity ?? right.localTimeIdentity)!);
  }
  if ((left.unmeasuredLimit || right.unmeasuredLimit) && !members && result.schedule && !result.prn &&
      !(traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"] | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.marker)))
    result = withUnmeasuredLimit(result);
  if (left.immediate || right.immediate) {
    result = immediateSource(result);
    if (members && right.immediate && right.traits & SIGN_TRAIT_BITS.marked)
      result = { ...result, markedImmediate: true, key: result.key + "|marked-immediate",
        countFreeKey: result.countFreeKey + "|marked-immediate" };
  }
  // A signed peer with an outstanding governed Site cannot coordinate
  // until its original Method and exact Site have unified.
  if (left.pendingSiteHead && left.signedAlternative && left.pendingEnd === sourceEnd &&
      kind === "head-complement" && headSide === "left" && right.localSiteGovernor && !right.members)
    result = signedAlternativeScope(withSignedRoute(result, left.signedRouteCode), left.signedAlternative);
  // Preserve the plain target on its original head, after the local
  // timing observations, in the same order as concrete classification.
  if (headed.scopeCoordination === "target" && !headed.preparationBinding && (retainsScope ||
      !(modifier.traits & (SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked)) &&
      (kind === "head-complement" || kind === "head-adjunct")))
    return withScopeCoordination(result, "target");
  return result;
}

/** Preserve the existing public scalar equation and its strict input kind.
 * The guarded continuation below shares its body without erasing a guard
 * from an actual semantic source or constructing a replacement Sign. */
export function composeScalarUnificationConstraint(
  left: ScalarUnificationConstraint, right: ScalarUnificationConstraint, sourceStart: number, sourceEnd: number, independentlyLicensed = false
): ScalarUnificationConstraint | undefined {
  return composeScalarConstraintFields(left, right, sourceStart, sourceEnd, independentlyLicensed);
}

/** An actual bare intrinsic predicate is an input of the original scope
 * operation. Its predicate, PRN lookup, source ranges and proof remain on
 * the original leaf transported by nativeScalarSource. This state contains
 * no selected target, semantic payload or closed scope witness. */
export interface ScopePredicateConstraint extends HpsgActiveConstraint {
  readonly kind: "scope-predicate";
  readonly localPredicate: boolean;
  readonly conditionalIndication?: true;
  readonly explicitNeed?: true;
  readonly clinicalNeed?: true;
  /** A coded or composite condition on an Action, distinct from its competing PRN reading. */
  readonly structuredCondition?: "partial" | "complete";
  readonly clinical?: true;
  /** The existing lexical guard declares an executable clinical predicate. */
  readonly executable?: true;
  readonly occurrenceAdvice?: true;
  /** The provider's predicate domain stays visible even on a competing PRN reading. */
  readonly medicationOccurrence?: true;
  readonly marked?: true;
  readonly type: HpsgSign["type"];
  readonly traits: number;
  readonly sourceWidth: number;
  readonly members: 0;
  readonly features: 0;
  readonly owned: number;
  readonly leadingDelimiter?: true;
  readonly periodConsequent?: true;
  readonly indicationCoordination?: "marked" | "coordinated";
}

/** This scalar result retains actual closed antecedents in D. Guard count,
 * predicate identity, source ranges and PRN reasons do not become I keys.
 * Ordinary scalar continuation and another scope remain available. */
export interface GuardedScalarConstraint extends Omit<ScalarUnificationConstraint, "kind"> {
  readonly kind: "guarded-scalar";
}

export type ScalarScopeConstraint =
  ScalarUnificationConstraint | ScopePredicateConstraint | GuardedScalarConstraint;

function withUnmeasuredLimit(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  return { ...value, unmeasuredLimit: true, key: value.key + "|indicated-limit", countFreeKey: value.countFreeKey + "|indicated-limit" };
}

function measuredClinicalScalar(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|measured-clinical";
  return { ...value, measuredClinicalScope: true, key, countFreeKey: key };
}

function guardedScalarDescriptor(value: ScalarUnificationConstraint): GuardedScalarConstraint {
  const key = "guarded:" + value.key;
  return { ...value, kind: "guarded-scalar", key, countFreeKey: key };
}

export function scopePredicateConstraint(sign: HpsgSign): ScopePredicateConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const predicate = valence.instructionCondition;
  const clinical = !!predicate?.clinicalCondition && !predicate.prnReading;
  const executable = clinical && !!predicate?.clinicalGuard;
  if (!predicate?.predicate || !clinical && !predicate.prnReading?.enabled ||
      predicate.clinicalGuard && !executable || predicate.alternative || !bareConditionOperand(sign) ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructionCondition"]) ||
      !onlyProcedureFields(cont, []) || nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const traits = signTraits(sign), sourceWidth = sign.tokens.length;
  const structuredCondition = clinical && ("operator" in predicate.predicate ||
    "coding" in predicate.predicate && !!predicate.predicate.coding)
    ? completeClinicalFinding(predicate.predicate) ? "complete" : "partial" : undefined;
  const clinicalNeed = clinical && "conceptId" in predicate.predicate && predicate.predicate.conceptId === "needed";
  const medicationOccurrence = isMedicationOccurrenceCondition(predicate.predicate);
  const occurrenceAdvice = clinical && !executable && medicationOccurrence;
  const localPredicate = sign.tokens[0].sourceStart <= predicate.sourceStart &&
    predicate.sourceStart < sign.tokens[sign.tokens.length - 1].sourceEnd;
  const key = ["scope-predicate", sign.type, traits, sourceWidth, owned, Number(clinical), Number(executable),
    Number(occurrenceAdvice), Number(medicationOccurrence), Number(localPredicate), Number(!!predicate.prnReading?.conditional), Number(!!predicate.prnReading?.authoredNeed), structuredCondition].join("|") + (clinicalNeed ? "|clinical-need" : "");
  return { kind: "scope-predicate", localPredicate, conditionalIndication: predicate.prnReading?.conditional ? true : undefined,
    structuredCondition,
    explicitNeed: predicate.prnReading?.authoredNeed ? true : undefined, clinical: clinical ? true : undefined,
    clinicalNeed: clinicalNeed ? true : undefined,
    executable: executable ? true : undefined, occurrenceAdvice: occurrenceAdvice ? true : undefined,
    medicationOccurrence: medicationOccurrence ? true : undefined, type: sign.type, traits, sourceWidth, members: 0, features: 0,
    owned, key, countFreeKey: key };
}

/** Classify the actual closed source directly. No temporary unguarded Sign
 * is manufactured and no antecedent/history is discarded to reuse a reader. */
export function guardedScalarConstraint(sign: HpsgSign, context?: HpsgClauseContext): GuardedScalarConstraint | undefined {
  const value = readScalarConstraint(sign, true, context);
  return value && guardedScalarDescriptor(value);
}

/** Read the exact selected non-executable Event and its source even when
 * its authored argument has not acquired a typed Activity role. */
export function closedInstructionEvent(sign: HpsgSign): HpsgEventSelection | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const items = valence.instructions, event = cont.eventSelections?.[0], syntax = cont.eventSyntax;
  if (items?.length !== 1 || !event || cont.eventSelections?.length !== 1 || syntax?.kind !== "phrase" ||
      syntax.selection !== event || !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind", "eventSyntax", "eventSelections"]) || nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const item = items[0], owned = scalarSourceOwned(sign);
  if (owned === undefined || item.attachment !== "administration" || event.representation !== "instruction" ||
      event.instruction !== item || event.owner || event.administration || event.timing || event.condition ||
      event.initialActivity || event.start !== sign.span.start || event.end !== sign.span.end ||
      event.source.start !== sign.tokens[0].sourceStart ||
      event.source.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return event;
}

/** The lexical Action and its own Manner still owe an Activity. Only
 * the nominal with the same amount range and relation can close it. */
function mannerBeforeActivity(sign: HpsgSign, context: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  if (sign.type !== "instruction-sign") return;
  const { head, valence, cont } = sign.synsem, actions = valence.instructionActions;
  if (actions?.length !== 1 || head.dose || head.method || head.route || head.schedule || valence.prn || valence.site) return;
  const action = actions[0];
  if (action.force !== AdviceForce.Sequence || action.modality || action.polarity || action.args.length !== 2) return;
  const [manner, activity] = action.args;
  if (manner.role !== AdviceArgumentRole.Manner || !manner.span ||
      activity.role !== AdviceArgumentRole.Activity || !activity.span ||
      activity.relation !== AdviceRelation.Before && activity.relation !== AdviceRelation.After ||
      manner.span.end >= activity.span.start || activity.span.end !== action.span.end) return;
  const row = valence.instructionManners?.[0], start = sign.tokens[0].sourceStart;
  if (row ? valence.instructionManners!.length !== 1 || row.frame !== action || row.argument !== manner || manner.span.start !== start ||
      manner.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd :
      valence.instructionDirectives?.[0]?.frame !== action || start !== action.span.start ||
      context.tokens[sign.span.end]?.sourceStart !== manner.span.start) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  return withLocalArgumentPort(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, row ? 0 : 1, owned, false, sign.tokens.length, false),
    { mode: row ? "operand" : "required", role: manner.role, owner: action.span, argument: manner.span, activity });
}

function openMeasuredEvent(value: ScalarUnificationConstraint): boolean {
  return !!value.nestedAdministration?.measured && !value.nestedAdministration.bound;
}

function nestedAdministrationOperand(sign: HpsgSign, existing?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  const event = closedInstructionEvent(sign);
  if (!event || event.kind !== "complement" || event.daughters.length !== 1) return;
  const daughter = event.daughters[0], nominal = daughter.nominal, inner = nominal.actionSynsem;
  if (!inner || (daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After) ||
      daughter.quantity || daughter.timing || daughter.unresolved) return;
  const dose = inner.head.dose, action = nominal.action, site = inner.valence.site;
  if (dose) {
    if (dose.defaulted || dose.attachmentClass === "procedure" ||
        !nominal.administrationRange && (!action || !dose.actionBinding || dose.actionBinding.preparation)) return;
  } else if (!action || !site?.actionOwner || selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(action) ||
      !inner.head.method || !selectedActionOwnsMethod(action, inner.head.method) || !selectsCompleteSite(action, site)) return;
  const owned = existing?.owned ?? scalarSourceOwned(sign);
  if (owned === undefined) return;
  const value = existing ?? closedInstructionOperand(sign) ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 0, owned, true, sign.tokens.length, false);
  const actions = nominal.action ? 1 : 0, schedule = !!inner.head.schedule;
  const nominalRange = nominal.administrationRange;
  // The Activity may include the dose's own Site. Its cadence still
  // belongs to the Event and cannot extend the nominal argument.
  const siteEnd = nominalRange && site?.range && site.range.start >= nominalRange.end ? site.range.end : undefined;
  const key = value.key + "|nested-administration:" + event.source.start + ":" + event.source.end +
    ":" + actions + ":" + Number(schedule) + ":" + Number(!!dose) +
    (nominalRange ? ":" + daughter.relation + ":" + nominalRange.start + ":" + nominalRange.end + ":" + (siteEnd ?? "") : "");
  return { ...value, nestedAdministration: { source: event.source, actions, schedule, measured: !!dose,
    nominal: nominalRange, siteEnd, relation: daughter.relation }, key, countFreeKey: key };
}

export function ownsAdministrationNote(sign: HpsgSign, context?: HpsgClauseContext): boolean {
  return !!sign.administrationNote && (context?.clinicalCache.noteOwnerEnd?.[sign.span.start] ?? 0) < sign.span.end;
}

/** The selected opaque administration row is an adjunct, not a second
 * administration. Its actual authored span is the entire dependency. */
export function closedAuthoredAdministrationAdjunct(sign: HpsgSign, rule = AUTHORED_PROHIBITION_RULE): TextRange | undefined {
  if (!sign.tokens.length || sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return;
  const {head, valence, cont, nonlocal} = sign.synsem, rows = valence.instructions;
  if (rows?.length !== 1 || rows[0].attachment !== "administration" || rows[0].frames?.length ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      rows[0].evidence?.length !== 1 || rows[0].evidence[0].rule !== rule ||
      rows[0].evidence[0].spans?.length !== 1) return;
  const span = rows[0].evidence[0].spans[0], offset = sign.construction?.kind === "head-marker" &&
    sign.construction.leftType === "connector-sign" ? 1 : 0;
  if (span.start === sign.tokens[offset]?.sourceStart &&
      span.end === sign.tokens[sign.tokens.length - 1].sourceEnd) return span;
}

export function closedAuthoredQualifiedMaterial(sign: HpsgSign): TextRange | undefined {
  return closedAuthoredAdministrationAdjunct(sign, AUTHORED_QUALIFIED_MATERIAL_RULE);
}

export type DetachedInstructionRole = "qualified-material" | "relation-advice";
export function isDetachedInstructionRole(role: ScalarUnificationConstraint["closedInstructionAdjunct"]): role is DetachedInstructionRole {
  return role === "qualified-material" || role === "relation-advice";
}

/** An original registered literal or completed Event has one closed
 * instruction row for the whole shared-governor choice. Its individual
 * relations are not executable clock anchors. */
export function detachedInstructionSource(sign: HpsgSign): { role: DetachedInstructionRole; range: TextRange } | undefined {
  const material = closedAuthoredQualifiedMaterial(sign);
  if (material) return { role: "qualified-material", range: material };
  const { head, valence, cont, nonlocal } = sign.synsem, rows = valence.instructions, row = rows?.[0];
  if (!row || rows?.length !== 1 || row.attachment !== "administration" || row.frames?.length ||
      !registeredRelationAlternativeCoding(row.coding) || nonlocal && !onlyProcedureFields(nonlocal, []) ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions"]) ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start || !sign.tokens.length) return;
  const event = cont.eventSelections?.[0];
  if (event ? event.kind !== "relation-coordination" || event.representation !== "instruction" ||
      event.instruction !== row || event.owner || event.administration || event.timing || event.condition ||
      cont.eventSelections!.length !== 1 || cont.eventSyntax?.kind !== "phrase" || cont.eventSyntax.selection !== event :
      sign.type !== "instruction-sign" || evidenceAt(sign, 0)?.rule !== "hpsg.lex.instruction" ||
      !onlyProcedureFields(cont, ["clauseKind"])) return;
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const range = event?.source ?? (row.evidence?.length === 1 && row.evidence[0].spans?.length === 1 ? row.evidence[0].spans[0] : undefined);
  if (range?.start !== start || range.end !== end) return;
  return { role: "relation-advice", range };
}

function closedInstructionOperand(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  // The original lexical production owns the whole administration adjunct.
  // It is either a selected purpose or an explicitly uncoded wording row.
  const detached = detachedInstructionSource(sign);
  const row = sign.synsem.valence.instructions?.[0], span = detached?.range ?? row?.evidence?.[0]?.spans?.[0];
  const selected = ownsAdministrationNote(sign, context) ? "note" :
    evidenceAt(sign, 0)?.rule === MEDICATION_PURPOSE_RULE ? "purpose" :
    closedAuthoredAdministrationAdjunct(sign) ? "prohibition" :
    detached?.role;
  if (selected && (detached?.role === "relation-advice" || sign.type === "instruction-sign") && row && span && !row.frames?.length &&
      sign.synsem.valence.instructions?.length === 1 && row.attachment === "administration" &&
      (span.start === sign.tokens[0].sourceStart || selected === "note" &&
        sign.administrationNote?.start === sign.tokens[0].sourceStart && span.start === sign.tokens[1]?.sourceStart) &&
      span.end === sign.tokens[sign.tokens.length - 1].sourceEnd) {
    const owned = scalarSourceOwned(sign);
    if (owned === undefined) return;
    const body = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      sign.synsem.cont.clauseKind, 0, owned, true, sign.tokens.length, false);
    const style = selected === "note" && context?.options?.instructionActionMap &&
      !!context.clinicalCache.immediateSuccessors && administrationStyleNominalEnd(context, sign.span.start) === sign.span.end;
    const measuredNoteOwner = sign.measuredNoteOwner;
    const key = body.key + "|closed-instruction-adjunct:" + selected + (style ? "|closed-style" : "") +
      (measuredNoteOwner ? ":amount:" + measuredNoteOwner.start + ":" + measuredNoteOwner.end : "");
    return { ...body, closedInstructionAdjunct: selected, measuredNoteOwner, closedAdministrationStyle: style || undefined, key, countFreeKey: key };
  }
  const event = closedInstructionEvent(sign);
  if (!event) return;
  const owned = scalarSourceOwned(sign)!;
  // A typed Activity can be observed as advice without guessing a
  // Time, calendar owner, or material from the rest of an opaque phrase.
  // Those other Event families stay on their respective typed ports.
  let activity = false;
  for (const daughter of event.daughters) {
    if (daughter.unresolved || daughter.quantity?.bound || !daughter.relation) return;
    if (daughter.nominal.kind === "activity" && daughter.nominal.action) activity = true;
  }
  if (!activity) return;
  const body = scalarConstraint(sign.type, signTraits(sign), false, false, false, false, sign.synsem.cont.clauseKind,
    0, owned, true, sign.tokens.length, false);
  const key = body.key + "|closed-instruction-adjunct";
  return { ...body, closedInstructionAdjunct: "event", key, countFreeKey: key };
}

/** The existing Manner daughter names both its exact slot and its
 * originating Action. It cannot be an independent Action or a Dose. */
export function selectedLocalArgumentOperand(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, rows = valence.instructionManners;
  if (sign.type !== "instruction-sign" || rows?.length !== 1 ||
      valence.instructions?.length !== 1 || valence.instructions[0] !== rows[0].instruction ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions", "instructionManners"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const { frame, argument } = rows[0], span = argument.span, owned = scalarSourceOwned(sign);
  if (owned === undefined || argument.role !== AdviceArgumentRole.Manner || !span || frame.polarity || frame.modality ||
      span.start !== sign.tokens[0].sourceStart ||
      span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return withLocalArgumentPort(scalarConstraint(sign.type, signTraits(sign), false, false, false,
    false, cont.clauseKind, 0, owned, true, sign.tokens.length, false),
    { mode: "operand", role: argument.role, owner: frame.span, argument: span });
}

/** The independent lexical instruction must cover precisely the qualified
 * Object that this measured Action originally selected. It may not donate an
 * interior Clock, invent a purpose or bind another Action's adjunct. */
function selectedProductPurposeOperand(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const row = valence.instructions?.[0], evidence = row?.evidence?.[0]?.spans;
  if (!context || sign.type !== "instruction-sign" || valence.instructions?.length !== 1 ||
      row?.attachment !== "administration" || row.frames?.length || !row.text || row.evidence?.length !== 1 ||
      evidence?.length !== 1 || !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, ["instructions"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) || nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const span = evidence[0];
  if (span.text !== row.text || span.start !== sign.tokens[0]?.sourceStart ||
      span.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd) return;
  let owner: AdviceFrame | undefined;
  for (const arg of actionArgumentsAt(context, span.start)) {
    if (!isSelectedProductPurpose(arg) || arg.span?.end !== span.end) continue;
    const frame = soleActionArgumentOwner(context, arg);
    if (!frame || frame.polarity || frame.modality || frame.span.start >= span.start) return;
    if (owner && owner !== frame) return;
    owner = frame;
  }
  const owned = owner && scalarSourceOwned(sign);
  if (!owner || owned === undefined) return;
  return withLocalArgumentPort(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 0, owned, true, sign.tokens.length, false),
    { mode: "operand", role: AdviceArgumentRole.Object, owner: owner.span, argument: span });
}

/** Match an authored Event to the Action's actual lexical argument.
 * A coincident text range is not enough, and cannot make a schedule. */
function selectedLocalActivityOperand(sign: HpsgSign, context: HpsgClauseContext | undefined): ScalarUnificationConstraint | undefined {
  if (!context) return;
  const event = closedInstructionEvent(sign);
  if (!event || event.kind !== "complement" || event.daughters.length !== 1) return;
  const daughter = event.daughters[0], nominal = daughter.nominal, argument = nominal.argument;
  const span = argument?.span;
  if (nominal.kind !== "activity" || nominal.action || nominal.temporalActivity || argument?.role !== AdviceArgumentRole.Activity ||
      !span || span.end !== event.source.end || daughter.quantity || daughter.unresolved ||
      (daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After) ||
      argument.relation !== daughter.relation) return;
  const owner = soleActionArgumentOwner(context, argument);
  if (!owner || owner.polarity || owner.modality || owner.span.start >= event.source.start ||
      owner.span.end !== event.source.end) return;
  return withLocalArgumentPort(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 0, scalarSourceOwned(sign)!, true, sign.tokens.length, false),
    { mode: "operand", role: argument.role, owner: owner.span, argument: event.source });
}

function localProcedureRecipient(value: ScalarUnificationConstraint, postposed = false): ScalarUnificationConstraint {
  const key = value.key + (postposed ? "|postposed-procedure-scope-target" : "|closed-procedure-scope-target");
  return postposed ? { ...value, postposedLocalProcedureScopeTarget: true, key, countFreeKey: key } :
    { ...value, localProcedureScopeTarget: true, key, countFreeKey: key };
}

/** An original measured Duration and qualitative medium can be fully
 * lexical on an undosed procedure. Its own Clock may sit on either side
 * of that Duration; none of these arguments can supply a second Dose. */
function selectedTimedMaterialPredicate(sign: HpsgSign, context: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const { head, valence, cont } = sign.synsem;
  const frame = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  if (sign.type !== "instruction-sign" || sign.warnings?.length || !frame || valence.instructionActions?.length !== 1 ||
      valence.instructionDirectives?.length !== 1 || directive?.frame !== frame || directive.dependent ||
      directive.activityForm === "nonfinite" || frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence ||
      !frameActionDefinition(frame, context.options)?.procedural || !onlyProcedureFields(head, []) ||
      !onlyProcedureFields(valence, ["instructionActions", "instructionDirectives"]) ||
      !onlyProcedureFields(cont, ["clauseKind"]) ||
      frame.span.start !== sign.tokens[0].sourceStart || frame.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !intrinsicConditionMarkerAt(context, sign.span.end) || !closedOperand(sign) ||
      !selectedDirectiveClosure(sign).closed) return;
  let duration = false, medium = false, clock = false;
  for (const arg of frame.args) {
    if (!arg.span || arg.span.start < directive.head.end || arg.span.end > frame.span.end ||
        arg.medicationReferenceI18n || arg.administrationSiteReference) return;
    if (!duration && arg.role === AdviceArgumentRole.Duration &&
        (arg.relation === undefined || arg.relation === AdviceRelation.For) && arg.quantity?.unit && !arg.quantity.range) duration = true;
    else if (!medium && (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
        arg.relation === AdviceRelation.With && !arg.quantity) medium = true;
    else if (!clock && isClockTimeArgument(arg)) clock = true;
    else return;
  }
  if (!duration || !medium) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  // The same lexical procedure is available to both the scope producer and
  // its current observer; no local argument is selected a second time.
  return localProcedureRecipient(scalarConstraint(sign.type, signTraits(sign),
    false, false, false, false, cont.clauseKind, 1, owned, false, sign.tokens.length, false), true);
}

/** The independent Action already proves ownership of its selected Events.
 * A condition can select that same complete Action with its whole arguments;
 * there is no requirement that its complement be a bare nominal. */
function originalProcedureRecipient(sign: HpsgSign, context?: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  if (!context) return;
  const { head, cont, valence } = sign.synsem;
  const open = !cont.scopeClosed && !cont.coordinationMarker && !valence.instructionCondition;
  const cadence = open && head.schedule && selectedAdviceCadenceSource(sign.synsem);
  const adviceCadence = cadence && localUnboundAdviceCadence(cadence.action, cadence.range) &&
    cadence.action.span.start === sign.tokens[0].sourceStart &&
    Math.max(cadence.action.span.end, cadence.range.end) === sign.tokens[sign.tokens.length - 1].sourceEnd && selectedDirectiveClosure(sign).closed;
  // The Immediate construction selects its own guarded Repeat, including
  // any following interval. Outside that construction a measured permission
  // can receive its local condition before attaching to the scheduled dose.
  const action = open && !head.schedule && unheadedAdviceAction(sign.synsem);
  const guardedRepeat = action && measuredModalRepeat(action) &&
    !context?.clinicalCache.immediateSuccessors?.has(sign.span.start) &&
    !!context?.clinicalCache.conditionLookahead?.get(sign.span.end)?.length;
  // The same lexical imperative can sit inside a longer permission. Only
  // the affirmative recipient at its actual registered guard may open this port.
  const counsel = action && mealCounselAction(action) && conditionalDirectiveBoundaryAt(context, sign.span.start);
  const localFollowUp = action && action.predicate.semanticClass === "communicate" && !action.polarity && !action.modality &&
    context.clinicalCache.repeatDaughters?.siteFollowUpBoundaries?.get(sign.span.start - 1) === sign.span.start;
  const modal = action && (guardedRepeat || scopedModalAdvice(action) || counsel || localFollowUp) && action;
  const endSource = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  const headAction = sign.type === "instruction-sign" && modal &&
    modal.span.start === sign.tokens[0]?.sourceStart && modal;
  // A fully owned Object, Site or Event does not make this lexical
  // Action ineligible for the original predicate. Open complements still
  // use their own receiving operations below.
  const lexicalAdvice = headAction && headAction.span.end === endSource && selectedDirectiveClosure(sign).closed;
  const bareAdvice = lexicalAdvice && !headAction.args.length && !localFollowUp;
  const selectedDirective = valence.instructionDirectives?.[0];
  const lexicalFollowUp = lexicalAdvice && isFollowUpAction(headAction) && selectedDirective?.explicit &&
    selectedDirective.frame === headAction && !selectedDirective.dependent && !selectedDirective.complementRelation &&
    sign.span.start > 0 && conditionalDirectiveBoundaryAt(context, sign.span.start - 1);
  const ownSafetyAdvice = lexicalAdvice && (guardedRepeat || counsel || localFollowUp || permissiveSafetyAdvice(headAction)) && closedOperand(sign) &&
    !valence.instructionWithholding?.length && !valence.instructionReferences?.length &&
    !selectedActionDoseArgument(headAction);
  // A lexical Action may nominate its Time before the Event daughter arrives.
  // Expose exactly that outstanding author-selected Time, not a closed Action.
  const nominal = action && action.args[0];
  const preparation = nominal && (sign.type === "instruction-sign" || sign.type === "head-complement-phrase") &&
    !sign.warnings?.length && action.args.length === 2 && directPreparationNominal(action, nominal, context.options) &&
    nominal.span!.end === endSource && action.span.start === sign.tokens[0]?.sourceStart &&
    selectedDirective?.frame === action && selectedDirective.head.end <= nominal.span!.start &&
    !selectedDirective.dependent && !selectedDirective.activityForm && valence.instructionDirectives?.length === 1 &&
    onlyProcedureFields(head, []) && onlyProcedureFields(cont, ["clauseKind"]) &&
    onlyProcedureFields(valence, ["instructionActions", "instructionDirectives"]) &&
    (!sign.synsem.nonlocal || onlyProcedureFields(sign.synsem.nonlocal, [])) && action;
  const pendingOwner = headAction || preparation;
  const pendingArgument = pendingOwner && endSource !== undefined && solePendingTimeArgument(pendingOwner, endSource);
  const pendingTime = pendingArgument && (!preparation || isClockTimeArgument(pendingArgument)) &&
    timeArgumentIdentity([pendingArgument], 0);
  const localEvent = modal && cont.eventSelections?.length === 1 && cont.eventSelections[0];
  const closedAdvice = modal && localEvent && localEvent.owner === modal && localEvent.representation === "instruction" &&
    localEvent.source.end === endSource && modal.span.end === endSource && selectedDirectiveClosure(sign).closed;
  if (!adviceCadence && !bareAdvice && !lexicalFollowUp && !ownSafetyAdvice && !pendingTime && !closedAdvice &&
      !unmeasuredProcedureRecipient(sign, context)) return;
  // Offer the predicate recipient only at an actual condition boundary.
  // An unguarded Action keeps its original coordination and Activity ports.
  const { start, end } = sign.span;
  if (!bareAdvice && !pendingTime && !closedAdvice && !adviceCadence && !context.clinicalCache.conditionLookahead?.get(end)?.length) {
    if (selectedMaterialActivityAnchor(sign)) return;
    // A selected ordered prefix can receive its predicate on the whole
    // sequence. Its first Action ends at the actual local delimiter.
    const ordered = context.clinicalCache.explicitPhaseSequence && context.tokens[end]?.kind === LexKind.Separator;
    // A delimited procedure owns its quantified material. Keep this
    // attachment available without opening another medication Amount.
    const material = start > 0 && context.tokens[start - 1].kind === LexKind.Separator &&
      valence.instructionActions?.[0]?.args.some(arg => arg.quantity &&
        (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material));
    if (!ordered && !material) {
      if (!start) return;
      const boundary = context.tokens[start - 1].kind === LexKind.Separator ? start - 1 : start;
      if (!conditionalDirectiveBoundaryAt(context, boundary)) return;
    }
  }
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const state = scalarConstraint(sign.type, signTraits(sign), !!head.route, !!adviceCadence, false,
    false, cont.clauseKind, 1, owned, false, sign.tokens.length, false);
  if (pendingTime && pendingOwner) {
    // A completed direct nominal does not consume its Action's outstanding
    // Time. Keep it an independent procedure at this original receiving port.
    const source = preparation ? procedureCadenceState(retainIndependentAdvice(withDirectiveCoordination(state,
      "ancillary"), true), "owner") : state;
    return procedureAdjunctExtent(withLocalTimeIdentity(source, pendingTime), pendingOwner.span.end);
  }
  const recipient = bareAdvice && !ownSafetyAdvice ? state
    : localProcedureRecipient(state, !!adviceCadence && cadence.range.end >= cadence.action.span.end);
  if (!bareAdvice) return retainRegisteredFollowUp(recipient, !!lexicalFollowUp);
  // The same saturated bare Action can close this scope directly or
  // take the original cadence refinement before closing it.
  const key = recipient.key + "|bare-modal-advice";
  return { ...recipient, key, countFreeKey: key, bareModalAdvice: true };
}

export function scalarScopeConstraint(sign: HpsgSign, options?: ParseOptions, context?: HpsgClauseContext): ScalarScopeConstraint | undefined {
  const scope = scopePredicateConstraint(sign) ?? guardedScalarConstraint(sign, context);
  if (scope) return scope;
  const recipient = sign.delimitedActivityRecipient;
  if (recipient && sign.synsem.valence.instructionActions?.[0] === recipient.frame &&
      !sign.construction && !sign.synsem.head.dose && !sign.synsem.head.schedule) {
    const owned = scalarSourceOwned(sign);
    if (owned !== undefined) {
      const scalar = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
        sign.synsem.cont.clauseKind, 1, owned, true, sign.tokens.length, false);
      const key = scalar.key + "|delimited-procedure-activity";
      const procedure = withDirectiveCoordination({ ...scalar, localProcedureAnchor: true, key, countFreeKey: key }, "ancillary");
      return procedureAdjunctExtent(procedure, recipient.end);
    }
  }
  const list = selectedSignedActionContinuations(context?.deps);
  const marker = sign.synsem.cont.coordinationMarker;
  const raw = sign.synsem.valence.instructionActions?.[0];
  if (sign.type === "connector-sign" && marker?.sourceRange && list?.markers.has(marker)) {
    const owned = scalarSourceOwned(sign);
    if (owned !== undefined) return signedAlternativeScope(scalarConstraint(sign.type,
      signTraits(sign), false, false, false, false, sign.synsem.cont.clauseKind, 0, owned, false,
      sign.tokens.length, false), marker.implicit ? "list-connector" : "connector", marker);
  }
  if (list && raw && list.firsts.has(selectedActionOrigin(raw))) {
    const leading = explicitProhibitionSource(sign, context);
    if (leading) return leading;
  }
  let scalar = scalarUnificationConstraint(sign, context);
  if (scalar?.positionedWithholdTarget && !sign.synsem.valence.instructions?.length &&
      context?.clinicalCache.positionedWithholdRenderings?.get(sign.span.start)?.some(witness =>
        alternatePositionedWithholdProof(sign, witness))) scalar = positionedWithholdAlias(scalar);
  if (scalar) {
    if (!scalar.members && sign.type === "schedule-sign" && standaloneProcedureCount(sign.synsem))
      return procedureCadenceState(scalar, "count");
    const prn = sign.synsem.valence.prn, manner = prn?.instructionArguments?.[0];
    if (sign.type === "prn-sign" && !scalar.members && scalar.prn && !scalar.schedule &&
        prn?.enabled && !prn.conditional && prn.instructionArguments?.length === 1 &&
        manner?.role === AdviceArgumentRole.Manner && manner.span && prn.sourceRange &&
        manner.span.start === prn.sourceRange.start && manner.span.end === prn.sourceRange.end)
      return procedureCadenceState(scalar, "manner");
    // Both the original source and its current query consume the same
    // recurrence operand, including when it also licenses a procedure.
    if (!scalar.members && scalar.schedule &&
        !sign.synsem.cont.eventSelections?.length && !sign.synsem.cont.instructionRelationMarkers?.length &&
        !sign.synsem.cont.clinicalAdjunct && !sign.synsem.valence.temporal?.constraints?.length) {
      // A left-headed marked recurrence has already taken its connector.
      // Read the outstanding marker without reopening the operand.
      const rule = sign.construction;
      const head = !marker ? sign.type : explicitAlternativeMarker(marker) &&
        rule?.kind === "head-marker" && rule.operation === "unify" && rule.headSide === "left" &&
        rule.rightType === "connector-sign" ? rule.leftType : undefined;
      if (head === "schedule-sign" || head === "clause-sign" && !scalar.prn && !scalar.route) {
        const course = procedureDurationRange(sign.synsem);
        if ((course || head === "schedule-sign") && procedureRecurrence(sign.synsem, course))
          return marker ? retainOriginalCoordinationMarker(scalar, marker)
            : procedureCadenceState(scalar, "operand", course ? LocalProcedureCalendar.Course : 0);
      }
    }
    // A Method with its entire authored complement is both a scalar
    // constituent and a permitted signed peer. Classification order must
    // not erase the second port when the first one also succeeds.
    // A selected measured manipulation may initially expose the same
    // numeric port as an administration. The signed list can receive its
    // original Action without reclassifying it as an executable dose.
    if (scalar.signedAlternative || scalar.expectsOwnAmount || scalar.members !== 1) return scalar;
    const explicitPeer = raw && signedExplicitPeer(sign, context, scalar);
    if (explicitPeer) return explicitPeer;
    if (scalar.pendingEnd !== undefined) {
      // An actual signed peer owns its declared result even when its
      // Method also offers a route. The open Method is not another dose.
      const peer = selectedProhibitionPeer(sign, context);
      if (peer?.pendingSignedResult) return peer;
      // An outstanding typed Site stays local to this same signed
      // participant. It gains the coordination port only after binding.
      if ((scalar.selectedProcedureSite === "pending" || scalar.pendingSiteHead &&
          context?.clinicalCache.signedModifierLinks?.incoming.has(sign.span.start)) && raw && acceptsInheritedNegation(raw)) {
        const sitePeer = signedPeerAdmission(sign, raw, context);
        if (sitePeer) return signedAlternativeScope(withSignedRoute(scalar,
          frameActionDefinition(raw, context?.options)?.verbRouteHint), sitePeer.role);
      }
      return scalar;
    }
    // A native scalar can also be the explicit signed coordinator's
    // original governor. Preserve its actual scalar roles and owner.
    const governor = raw?.polarity === AdvicePolarity.Negate ? explicitProhibitionSource(sign, context, scalar) : undefined;
    if (governor) return governor;
    const binding = sign.synsem.head.dose?.actionBinding;
    const measuredPeer = !scalar.localMeasuredAdviceTarget && raw &&
      acceptsInheritedNegation(raw) && binding && (!binding.preparation || !binding.administration) &&
      selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(raw) &&
      binding.argument.role === AdviceArgumentRole.Amount && !!binding.argument.quantity &&
      raw.args.indexOf(binding.argument) >= 0 &&
      (list?.peers.has(selectedActionOrigin(raw)) || signedPeerAdmission(sign, raw, context)?.role === "action") &&
      selectedDirectiveClosure(sign).closed;
    if (measuredPeer) return signedAlternativeScope(scalar, "peer");
    const peer = selectedProhibitionPeer(sign, context);
    if (peer?.signedAlternative)
      return signedAlternativeScope(withSignedRoute(scalar, peer.signedRouteCode), peer.signedAlternative);
    return raw?.polarity === AdvicePolarity.Negate && signedClockArgumentOwner(sign, scalar) ||
      timedReviewOnlyOperand(sign, context, scalar) || scalar;
  }
  return signedExplicitPeer(sign, context) ?? explicitProhibitionSource(sign, context) ??
    selectedProhibitionPeer(sign, context) ?? timedReviewOnlyOperand(sign, context) ??
    ancillaryDirectiveOperand(sign, options, context) ?? selectedLocalArgumentOperand(sign) ??
    selectedLocalActivityOperand(sign, context) ?? selectedProductPurposeOperand(sign, context) ?? nestedAdministrationOperand(sign) ?? closedInstructionOperand(sign, context) ??
    signedClockArgumentOwner(sign) ?? independentNominalOperand(sign, options, context) ??
    selectedObjectClockRecipient(sign, options) ?? originalProcedureRecipient(sign, context) ??
    (context ? selectedTimedMaterialPredicate(sign, context) : undefined);
}

/** Carry a closed local Time on the same unresolved product occurrence.
 * Its own head has no actual Amount, medication schedule or known Route. */
function timedReviewOnlyOperand(sign: HpsgSign, context?: HpsgClauseContext, scalar?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  if (!closedTimedReviewOnlyOperand(sign, context)) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const source = scalar ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 1, owned, false, sign.tokens.length, false);
  return retainIndependentAdvice(withDirectiveCoordination(source, "ancillary"), true);
}

/** A procedure owning a selected nominal has two different latent complements:
 * its own Need and its own Time. Other Action or sequence ports take precedence.
 * A local modifier does not become a medication-level PRN or a prescription cadence. */
function independentNominalOperand(sign: HpsgSign, options?: ParseOptions, context?: HpsgClauseContext, asSequence = false): ScalarUnificationConstraint | undefined {
  if ((sign.type === "instruction-sign" || sign.type === "clause-sign") &&
      onlyProcedureFields(sign.synsem.head, []) && onlyProcedureFields(sign.synsem.cont, ["clauseKind"]) &&
      onlyProcedureFields(sign.synsem.valence, ["instructionActions", "instructionDirectives", "temporal"]) &&
      selectedDirectiveClosure(sign).closed) {
    let frame = independentNominalDirective(sign.synsem, options, true);
    if (!frame && context && !sign.span.start) {
      const owner = elapsedManipulationCadenceOwner(sign.synsem, true);
      if (owner && hasTerminalMeasuredCadenceConjunct(context, sign.span.end)) frame = owner;
    }
    let selected: ProcedureSequenceConstraint | undefined;
    if (!frame && context && sign.synsem.valence.instructionActions?.length === 1) {
      const action = sign.synsem.valence.instructionActions[0];
      // An already closed Time belongs to this procedure even when its
      // other selected complement is a Site or Container, not an Object.
      // A following predicate still needs this exact timed recipient.
      if (closedProcedureTimeFrame(action, options) &&
          !(sign.span.end < context.limit && intrinsicConditionMarkerAt(context, sign.span.end))) {
        selected = procedureSequenceConstraint(context, sign, action);
        if (selected) frame = action;
      }
    }
    // The original nominal receiver also accepts a complete bare procedural
    // head. Its actual following cadence can close the same Action, rather
    // than becoming an anonymous medication schedule.
    const bareCadence = frame && !frame.args.length && context &&
      sign.span.end < context.limit && closedCadenceNominalEnd(context, sign.span.end) !== undefined;
    if (frame && (frame.args.length || bareCadence) && sign.synsem.valence.instructionDirectives?.length === 1 &&
        frame.span.start === sign.tokens[0].sourceStart && frame.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd) {
      // A sequence with its own nominal already has an original receiving equation.
      // Do not replace it with a different scalar identity.
      if (!context || !asSequence && procedureSequenceConstraint(context, sign)) return;
      const temporal = sign.synsem.valence.temporal;
      let slots = 0;
      if (temporal) {
        if (!temporal.constraints || !onlyProcedureFields(temporal, ["constraints"])) return;
        const args = temporal.constraints.length > 1 ? new Set(frame.args) : undefined;
        for (const constraint of temporal.constraints) {
          if (constraint.owner !== frame || constraint.selectedScope !== "procedure" || !constraint.argument ||
              !(args ? args.has(constraint.argument) : frame.args.indexOf(constraint.argument) >= 0)) return;
          if (constraint.value.dayOfWeek?.length) slots |= LocalProcedureCalendar.Day;
        }
      }
      const owned = scalarSourceOwned(sign);
      if (owned !== undefined) {
        const timed = !independentNominalDirective(sign.synsem, options);
        let manner = false;
        for (const arg of frame.args) {
          if (ownsProcedureIndication(frame, arg)) manner = true;
          else slots |= localCalendarArgument(arg);
        }
        const scalar = procedureCadenceState(retainIndependentAdvice(withDirectiveCoordination(scalarConstraint(sign.type,
          signTraits(sign), false, false, false, false, sign.synsem.cont.clauseKind, 1, owned, false,
          sign.tokens.length, false), "ancillary"), true), timed ? "bound" : manner ? "indicated" : "owner", slots);
        const sequence = !asSequence && !temporal && (selected ?? procedureSequenceConstraint(context, sign, frame));
        return sequence ? withSequenceMember(scalar, sequence) : scalar;
      }
    }
  }
}

function withSequenceMember(value: ScalarUnificationConstraint, sequence: ProcedureSequenceConstraint): ScalarUnificationConstraint {
  const port = "|" + sequence.key;
  return { ...value, procedureSequence: sequence, key: value.key + port, countFreeKey: value.countFreeKey + port };
}

const enum LocalProcedureCalendar { Day = 1, Clock = 2, Course = 4 }
function localCalendarArgument(argument: AdviceArgument) {
  return isClockTimeArgument(argument) ? LocalProcedureCalendar.Clock :
    isWeekdayTimeArgument(argument) ? LocalProcedureCalendar.Day : 0;
}
function localCalendarOperand(value: ScalarUnificationConstraint): LocalProcedureCalendar | 0 {
  return value.calendarDay === "governed" ? LocalProcedureCalendar.Day :
    value.displacedClock === "point" && value.positionedTime ? LocalProcedureCalendar.Clock : 0;
}
function withSelectedProcedureEventCadence(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|selected-medium-cadence";
  return { ...value, selectedProcedureEventCadence: true, key, countFreeKey: key };
}

function procedureCadenceState(value: ScalarUnificationConstraint,
  procedureCadence: NonNullable<ScalarUnificationConstraint["procedureCadence"]>, slots = 0): ScalarUnificationConstraint {
  const suffix = "|procedure-cadence:" + procedureCadence + (slots ? ":" + slots : "");
  return { ...value, procedureCadence, localCalendarSlots: slots || undefined, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

/** Named candidate roles for this descriptor union only. The registered
 * producer owns its role-bit namespace. These are not semantic acceptance
 * or a proof of exclusion from other original receiving operations. */
function independentAdviceOperand(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return !value.directiveScope && !(value.traits & SIGN_TRAIT_BITS.dose) &&
    (value.directiveCoordination === "ancillary" && (value.followUp || value.independentAdvice) ||
      value.directiveCoordination === "coordinated" && !!value.independentAdvice);
}

/** An independent nominal can select a local Event before or after its
 * own cadence. The adjacent medication schedule keeps its original owner. */
function receivesTimedProcedureActivity(value: ScalarConstraintFields): boolean {
  return value.members === 1 && !(value.traits & SIGN_TRAIT_BITS.dose) && !!value.independentAdvice &&
    (value.procedureCadence === "bound" || value.procedureCadence === "owner" && value.directiveCoordination === "ancillary");
}

/** The same original Event can be a procedure adjunct or the predicate
 * of an explicit prohibition. Only scope reads its condition traits. */
function activityPredicate(sign: HpsgSign, owned: number): ScopePredicateConstraint | undefined {
  if (!selectedActivityPredicatePort(sign)) return;
  const traits = signTraits(sign, true), sourceWidth = sign.tokens.length;
  const key = "activity-predicate:" + traits + ":" + sourceWidth + ":" + owned;
  return { kind: "scope-predicate", type: sign.type, traits, localPredicate: true,
    members: 0, features: 0, sourceWidth, owned, key, countFreeKey: key };
}

function receivesActivityCondition(value: ScalarConstraintFields): boolean {
  return value.members === 1 && signedConjunct(value) && !!value.signedNegative &&
    (value.displacedClock === "signed-recipient" || !!value.measuredProhibition);
}

function receivesFrontedLocalActivity(value: ScalarConstraintFields): boolean {
  return value.members === 1 && !value.schedule && !value.prn && !value.signedNegative && !value.directiveScope &&
    !value.signedAlternative && !value.localProcedureActivity && !value.preparationBinding &&
    value.pendingStart === undefined && value.pendingEnd === undefined &&
    !(value.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked)) &&
    (value.followUp && value.directiveCoordination === "ancillary" ||
      value.selectedProcedureSite === "closed" && !!value.siteBoundary && !value.siteBoundary.nonfinite &&
      value.pendingProcedureAdjunctEnd === undefined);
}

function receivesSignedProcedureActivity(value: ScalarConstraintFields): boolean {
  return value.signedAlternative === "governor" || value.signedAlternative === "closed-action" ||
    value.displacedClock === "signed-recipient";
}

function localProcedureScopeTarget(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  if (value.kind === "scalar-unification" && value.procedureSequence && completedProcedureScope(value.procedureSequence)) return true;
  return value.kind === "scalar-unification" && value.members === 1 &&
    value.pendingProcedureAdjunctEnd === undefined && !value.directiveScope &&
    // An already saturated procedural complement may publish the original
    // scope target directly, rather than via a separate Site/Activity join.
    (value.localProcedureAnchor && value.scopeCoordination === "target" &&
        value.pendingStart === undefined && value.pendingEnd === undefined ||
      value.selectedProcedureSite === "closed" || value.localProcedureActivity === "bound" || value.localProcedureScopeTarget === true ||
      value.preparationBinding && value.scopeOwner && !value.signedNegative &&
      value.pendingStart === undefined && value.pendingEnd === undefined && !!(value.traits & SIGN_TRAIT_BITS.dose));
}

/** A completed unmeasured procedure, including a Site or Activity that
 * closed compositionally. A measured preparation is a different host. */
export function independentScopeOperand(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return !(value.traits & (SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.dose)) && !value.preparationBinding &&
    (value.localProcedureScope === true || localProcedureScopeTarget(value));
}

/** The scalar unifier retains the exact prepared Amount and its selected
 * consuming Method as two Actions but one administration. */
export function measuredPreparationRecipient(value: ScalarConstraintFields): boolean {
  const required = SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"];
  return value.preparationBinding && value.members === 2 && value.scopeOwner && !value.directiveScope &&
    (value.traits & required) === required;
}

function declaredSingleSafetyTarget(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return !!value.declaredSafetyScope && value.directiveCoordination === "ancillary";
}

function witnessedFrontedTarget(context: HpsgClauseContext, start: number, body: number, end: number): boolean {
  const member = context.clinicalCache.frontedDirectiveAt?.[start];
  return member?.start === start && member.body === body && member.end === end;
}

/** A closed registered warning can select the predicate after a complete
 * measured Clock. Use the action's actual valence and argument extent,
 * not the warning verb, numeric text, or the earlier dose's unit. */
function frontedStandaloneWarning(
  context: HpsgClauseContext, start: number, predicateEnd: number, body: number
): number | undefined {
  if (!start || predicateEnd > body || body - predicateEnd > 1 ||
      predicateEnd !== body && !hasSelectedConsequent(context, predicateEnd)) return;
  const previous = context.tokens[start - 1], next = context.tokens[body];
  if (!previous || !next ||
      !actionValencesEndingAtSource(context, previous.sourceEnd).some(owner =>
        owner.attachmentClass === "administration" && owner.dose &&
        !owner.frame.polarity && !owner.frame.modality && owner.frame.args.some(arg =>
          arg.span?.end === previous.sourceEnd && isClockTimeArgument(arg)))) return;
  let chosen: AdviceFrame | undefined;
  for (const owner of coveringActionValences(context, next.sourceStart, next.sourceEnd)) {
    const frame = owner.frame, declaration = intrinsicActionDirective(frame);
    if (frame.span.start !== next.sourceStart || frame.polarity || frame.modality ||
        owner.dose || owner.attachmentClass === "administration" || frame.force !== AdviceForce.Warning ||
        !declaration?.explicit || declaration.dependent || !declaration.safetyScopeTarget ||
        !frame.args.length || !standaloneWarningArguments(frame)) continue;
    if (chosen && chosen !== frame) return;
    chosen = frame;
  }
  return chosen?.span.end;
}

function withTerminalStandaloneWarning<T extends ScalarUnificationConstraint | GuardedScalarConstraint>(
  source: T, range: TextRange
): T {
  const key = source.key + "|terminal-standalone-warning:" + range.start + ":" + range.end;
  return { ...source, terminalStandaloneWarning: range, key, countFreeKey: key };
}

function selectedFrontedWarning(
  context: HpsgClauseContext, start: number, body: number, end: number,
  predicate: ScopePredicateConstraint, target: ScalarScopeConstraint
): boolean {
  if (!predicate.clinical || !predicate.localPredicate || !predicate.structuredCondition ||
      predicate.leadingDelimiter || predicate.periodConsequent || target.kind !== "scalar-unification" ||
      !target.warningPredicateTarget || target.members !== 1 || target.schedule || target.prn || target.directiveScope ||
      end !== context.limit && !(end + 1 === context.limit && afterSentenceBoundary(context, end + 1))) return false;
  const predicateEnd = predicate.marked ? body - 1 : body;
  return frontedStandaloneWarning(context, start, predicateEnd, body) === context.tokens[end - 1].sourceEnd;
}

/** The scope reader already distinguishes an independent fronted predicate
 * from a qualifier on the preceding Action. Carry its exact consequent
 * incidence instead of consuming every Then after a closed predicate. */
function frontedConsequentMarker(context: HpsgClauseContext, start: number, predicateEnd: number, body: number): boolean {
  if (start === 0 || afterSentenceBoundary(context, start)) return true;
  const selected = context.clinicalCache.frontedDirectiveAt?.[start];
  if (selected?.start === start && selected.predicateBodyEnd === predicateEnd && selected.body === body) return true;
  const previous = context.tokens[start - 1], next = context.tokens[body];
  if (!previous || !next) return false;
  // A newly measured Action can have an embedded fronted predicate even
  // when there is no parallel clause partition. Observe both exact
  // registered Amount owners; the original Scope still selects its target.
  const prior = actionValencesEndingAtSource(context, previous.sourceEnd);
  if (!prior.some(owner => owner.attachmentClass === "administration" && owner.dose)) return false;
  for (const owner of coveringActionValences(context, next.sourceStart, next.sourceEnd))
    if (owner.frame.span.start === next.sourceStart && owner.attachmentClass === "administration" && owner.dose) return true;
  return false;
}

export function guardedSequenceAdvice(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  // A follow-up coordinated with a positioned Hold still needs the
  // selected recipient. It cannot close the group as free advice.
  return value.kind === "guarded-scalar" && (value.followUp || value.declaredSafetyScope) === true &&
    value.members > 0 && !value.positionedWithholdTarget && !value.prn && !value.schedule &&
    !value.signedNegative && !(value.traits & SIGN_TRAIT_BITS.dose);
}

function withTerminalCessation(value: ScalarUnificationConstraint, range: TextRange): ScalarUnificationConstraint {
  const key = value.key + "|terminal-cessation:" + range.start + ":" + range.end;
  return { ...value, key, countFreeKey: key, terminalCessation: range };
}

function markedSafetyOperand(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return !!value.declaredSafetyScope && value.members === 1 && !value.followUp && !value.prn &&
    !value.schedule && !value.signedNegative && (value.kind === "guarded-scalar" || declaredSingleSafetyTarget(value));
}

function timedAdministrationForNeed(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return value.members === 1 && value.scopeOwner && value.schedule && !!value.positionedTime && !value.prn &&
    !value.preparationBinding && !value.signedNegative && !value.directiveScope &&
    value.pendingStart === undefined && value.pendingEnd === undefined &&
    !!(value.traits & SIGN_TRAIT_BITS["administration-head"]) &&
    !(value.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.condition));
}

function nestedWithholdingTarget(value: ScalarScopeConstraint): boolean {
  return value.kind === "guarded-scalar" && value.directiveScope === "postposed" &&
    value.signedNegative === true && value.members === 1 && value.pendingEnd === undefined &&
    !value.schedule && !value.prn && !value.calendarHold;
}

export function scalarScopeReceivingRoles(value: ScalarScopeConstraint): {
  scopePredicate: boolean; scopeTarget: boolean; timedNeedTarget: boolean; preparedNeedTarget: boolean; scalarUnification: boolean;
} {
  const scopePredicate = value.kind === "scope-predicate";
  return {
    scopePredicate,
    timedNeedTarget: value.kind !== "scope-predicate" && timedAdministrationForNeed(value),
    scopeTarget: value.kind !== "scope-predicate" && (value.unmeasuredLimit || signedConjunct(value) && value.directiveCoordination !== "marked-target" ||
      independentAdviceOperand(value) || declaredSingleSafetyTarget(value) ||
      localProcedureScopeTarget(value) || value.scopeOwner && !value.preparationBinding &&
      !!(value.traits & SIGN_TRAIT_BITS.dose) && !!(value.traits & SIGN_TRAIT_BITS["scope-target"]) &&
      !(value.traits & SIGN_TRAIT_BITS.condition)),
    preparedNeedTarget: value.kind === "scalar-unification" && measuredPreparationRecipient(value) && !value.prn &&
      value.pendingStart === undefined && value.pendingEnd === undefined &&
      !!(value.traits & SIGN_TRAIT_BITS["scope-target"]) && !(value.traits & SIGN_TRAIT_BITS.condition),
    scalarUnification: !scopePredicate && !value.directiveScope && !value.relativeTime && !value.directiveCoordination &&
      !value.warningPredicateTarget
  };
}

/** Candidate for the original measured nonclinical PRN scope. Dose and
 * the scalar source proof establish the original administration branch:
 * no procedure/preparation binding or reference, no negative Action, and
 * scopeOwner excludes only the actual Warning/Caution forces. With one
 * member the selected Method owner or Amount binding keeps its lineage;
 * with zero members the original unbound Dose branch applies directly.
 *
 * Original C still selects the actual predicate and recipient. Successful
 * selection contains or clips that recipient within the target, retaining
 * predecessor/origin ownership and discharging its pending lexical extent.
 * Argument/directive refinement preserves the scalar member count. No C
 * result qualification or additional rejection is introduced here. Time-only
 * and wider Action scopes remain unfinished native families outside this
 * measured scalar induction; they are not assumed to have this head state. */
export function composeScopePredicateConstraint(
  left: ScalarScopeConstraint, right: ScalarScopeConstraint, sentenceInitial = false, isolatedTarget = false
): GuardedScalarConstraint | undefined {
  const leftPredicate = left.kind === "scope-predicate", rightPredicate = right.kind === "scope-predicate";
  if (leftPredicate === rightPredicate) return;
  const predicate = left.kind === "scope-predicate" ? left : right;
  const target = left.kind === "scope-predicate" ? right : left;
  if (predicate.kind !== "scope-predicate" || target.kind === "scope-predicate" ||
      predicate.indicationCoordination === "marked" ||
      predicate.leadingDelimiter && (predicate.clinical || leftPredicate || !target.unmeasuredLimit && (!target.members || !(target.traits & SIGN_TRAIT_BITS.dose)) ||
        target.directiveScope || target.signedNegative)) return;
  if (predicate.periodConsequent && (!leftPredicate || !(target.traits & SIGN_TRAIT_BITS.dose) ||
      target.preparationBinding || target.directiveScope || target.signedNegative ||
      target.pendingStart !== undefined || target.pendingEnd !== undefined)) return;
  // A guard selects its adjacent member. The closed ordered pair has two
  // polarities, so neither edge gives the predicate scope over both.
  if (target.kind === "scalar-unification" && target.signedSequence) return;
  const roles = scalarScopeReceivingRoles(target);
  const postposedProcedure = !leftPredicate && target.kind === "scalar-unification" && target.postposedLocalProcedureScopeTarget;
  const nestedDirective = leftPredicate && nestedWithholdingTarget(target);

  // The preparation does not acquire generalized guard scope. Only the
  // following nonclinical indication can qualify its closed recipient.
  if (target.unmeasuredLimit && !predicate.conditionalIndication) return;
  // A consequent comma alone does not prove fronted scope. A suffix
  // medication predicate can precede a separate alternative instruction.
  const localAntecedent = leftPredicate && predicate.clinical && predicate.localPredicate;
  const fronted = (sentenceInitial || isolatedTarget) && localAntecedent;
  const applicationNeed = !leftPredicate && predicate.explicitNeed && !predicate.clinical && !predicate.marked &&
    target.applicationProduct?.state === "bound" && target.schedule && !target.prn && !target.signedNegative &&
    target.pendingStart === undefined && target.pendingEnd === undefined && !target.preparationBinding;
  const finitePause = target.kind === "scalar-unification" &&
    target.treatmentInterruption?.state === (leftPredicate ? "local" : "condition-only") &&
    predicate.clinical && predicate.localPredicate && (predicate.structuredCondition === "complete" ||
      leftPredicate && predicate.executable && target.treatmentInterruption.withholding) &&
    !predicate.leadingDelimiter && !predicate.periodConsequent &&
    (leftPredicate ? fronted : !predicate.marked);
  if (!roles.scopeTarget && !finitePause && !postposedProcedure && !nestedDirective && !applicationNeed && !(roles.timedNeedTarget &&
      (predicate.explicitNeed || fronted && predicate.executable && !!(target.traits & SIGN_TRAIT_BITS["scope-target"]))) &&
      !(roles.preparedNeedTarget && !leftPredicate && !predicate.clinical &&
      !predicate.executable && !predicate.marked && !predicate.leadingDelimiter)) return;
  const directive = target.directiveScope === "target" || nestedDirective;
  const safety = (!leftPredicate || fronted) && declaredSingleSafetyTarget(target);
  const advice = independentAdviceOperand(target) || safety;
  const measuredAdvice = !!target.localMeasuredAdviceTarget && !!predicate.marked && !!predicate.occurrenceAdvice;
  // The original scope selects the closed positive Action(s). It does not
  // turn their occurrence predicate into a medication-level PRN.
  const frontedProcedure = fronted && target.kind === "scalar-unification" && independentPositiveConjunct(target);
  const procedure = finitePause || frontedProcedure || localProcedureScopeTarget(target) || postposedProcedure || measuredAdvice;
  // An exact standalone Follow-up reads a registered clinical predicate.
  // An opaque longer reading cannot take the authored alternative cue
  // away from the preceding medication's already typed predicate.
  // A registered local predicate selects this existing unmeasured member. It
  // does not turn its local cadence into an administration-level guard.
  const localSuffix = (sentenceInitial || !target.followUp) && !leftPredicate && !predicate.marked && predicate.clinical && predicate.localPredicate;
  const nominalNeed = !predicate.leadingDelimiter &&
    (leftPredicate ? predicate.clinical && (predicate.marked || fronted) && predicate.localPredicate :
      !predicate.marked && (!predicate.clinical || predicate.localPredicate)) &&
    target.kind === "scalar-unification" && target.members === 1 &&
    (target.independentAdvice || target.followUp && (isolatedTarget && leftPredicate || localSuffix)) &&
    (target.procedureCadence === "owner" || target.procedureCadence === "bound");
  // A marked predicate can take the next follow-up only when it starts a
  // command. A delimiter after the predicate alone also separates a
  // complete indicated dose from an independent follow-up.
  const localFollowUp = target.followUp && (fronted || localAntecedent &&
    (predicate.type === "conditional-sign" || predicate.structuredCondition && !predicate.marked) ||
    !leftPredicate && predicate.clinical && predicate.localPredicate && !predicate.marked && !predicate.leadingDelimiter &&
    target.kind === "scalar-unification" && target.members === 1 && target.procedureCadence === "owner" &&
    !target.schedule && !target.prn && !target.signedNegative);
  // An original Warning still owns its selected clinical predicate when
  // its nominal also offers the independent-advice coordination port.
  const localWarning = target.warningPredicateTarget && (localSuffix || fronted);
  if (advice && !nominalNeed && !safety && !predicate.executable && !frontedProcedure && !localFollowUp && !localWarning &&
      !(target.declaredSafetyScope && target.directiveCoordination === "coordinated")) return;
  if (target.warningPredicateTarget && !predicate.executable && !localWarning) return;
  const activity = predicate.type === "event-complement-phrase";
  if (activity && (!leftPredicate || !receivesActivityCondition(target))) return;
  if (!activity && !nominalNeed && (directive || advice || procedure ? !predicate.clinical : predicate.clinical && !predicate.executable)) return;
  const markerPrecedes = target.scopeCoordination === "leading" && predicate.localPredicate ? !leftPredicate : undefined;
  const scopePossible = conditionCanCloseMarker(!predicate.clinical, markerPrecedes);
  const selected = selectSchema(left.traits, right.traits, undefined, undefined, scopePossible);
  if (!selected || selected.construction.operation !== "scope" ||
      selected.construction.headSide !== (leftPredicate ? "right" : "left")) return;
  let traits = target.traits &
    ~(SIGN_TRAIT_BITS.condition | SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["marked-action"]);
  traits |= SIGN_TRAIT_BITS.adjunct;
  if (target.members) traits |= SIGN_TRAIT_BITS.procedure;
  if (measuredAdvice) traits &= ~(SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.complement);
  if (predicate.executable && !directive) traits |= SIGN_TRAIT_BITS["clinical-adjunct"];
  let original = scalarConstraint(selected, traits,
    target.route && !(procedure && target.siteSuppliesRoute && target.selectedProcedureSite === "closed"),
    target.schedule, target.prn || !directive && !advice && !procedure && !predicate.executable, target.cycle, target.clause, target.members,
    left.owned + right.owned, target.scopeOwner, left.sourceWidth + right.sourceWidth, target.preparationBinding,
    undefined, undefined, directive ? leftPredicate ? "fronted" : "postposed" : undefined,
    target.signedNegative);
  // Scope qualifies the same measured recipient; the preceding procedure
  // does not become a second administered amount or own the guard.
  if (target.unmeasuredLimit && predicate.conditionalIndication && original.prn && !target.members) {
    original = { ...original, key: original.key + "|scoped-limit", countFreeKey: original.countFreeKey + "|scoped-limit", independentLimit: true };
  }
  if (applicationNeed) original = withApplicationProduct(original, target.applicationProduct!);
  if (target.precedingProcedure) original = retainProceduralAdministration(original);
  // Guard attachment preserves the target's selected schedule. The
  // resulting current interface must retain the same position role.
  if (target.positionedTime) original = positionedCalendarSource(original);
  if (target.immediate) original = immediateSource(original);
  if (target.measuredProcedureStep === "follow-up") original = measuredProcedureStep(original, "follow-up");
  if (directive) {
    original = withPositionedWithhold(original, !!target.positionedWithholdTarget);
    if (target.displacedClock === "signed-argument") original = clockSourceRole(original, "signed-argument");
    if (target.signedAlternative === "closed-action") original = signedAlternativeScope(original, "closed-action");
  }
  if (directive && !leftPredicate && target.unboundWithholdTarget) {
    const key = original.key + "|unbound-withhold";
    original = { ...original, key, countFreeKey: key, unboundWithholdTarget: true };
  }
  if (directive && target.measuredWithholdTarget) {
    const key = original.key + "|measured-withhold-target";
    original = { ...original, key, countFreeKey: key, measuredWithholdTarget: true };
  }
  // A selected Need predicate preserves the unmeasured signed head’s local Time port.
  if (!leftPredicate && predicate.clinicalNeed && predicate.localPredicate && !predicate.marked &&
      target.displacedClock === "signed-recipient" && target.signedNegative && !target.measuredProhibition && target.members === 1 &&
      !target.schedule && !target.prn && !(target.traits & SIGN_TRAIT_BITS.dose) && target.pendingEnd === undefined) {
    const local = retainLocalProcedureScope(retainIndependentAdvice(original, true));
    const key = local.key + "|signed-need-time:open";
    return guardedScalarDescriptor({ ...local, signedNeedTime: true, key, countFreeKey: key });
  }
  // Scoping a measured prohibition keeps its signed Amount in either order.
  // The clinical predicate and directive remain the selected daughters.
  if (directive && target.measuredProhibition) {
    if (!leftPredicate && measuredCalendarRecipient(target))
      return guardedScalarDescriptor(closedSignedCalendar(original));
    const key = original.key + "|measured-prohibition:" + target.measuredProhibition;
    return guardedScalarDescriptor(retainRegisteredFollowUp(
      { ...original, key, countFreeKey: key, measuredProhibition: target.measuredProhibition }, !!target.followUp));
  }
  const scoped = !directive && !advice && !procedure && predicate.executable ? measuredClinicalScalar(original) : original;
  if (nominalNeed) return guardedScalarDescriptor(retainLocalProcedureScope(
    procedureCadenceState(retainRegisteredFollowUp(retainIndependentAdvice(scoped, !!target.independentAdvice), !!target.followUp),
      target.procedureCadence!, target.localCalendarSlots)));
  if (procedure) {
    const selected = retainRegisteredFollowUp(retainIndependentAdvice(scoped, true), !!target.followUp);
    const local = postposedProcedure && predicate.clinical && predicate.localPredicate &&
      !!predicate.structuredCondition && !predicate.marked && !predicate.leadingDelimiter &&
      target.members === 1 && !(target.traits & SIGN_TRAIT_BITS.dose) && !target.signedNegative &&
      !target.schedule && !target.prn && !target.route && !target.preparationBinding;
    if (finitePause) {
      const bounded = retainDeclaredSafetyScope(selected, true);
      const source = target.treatmentInterruption?.withholding && target.treatmentInterruption.range;
      if (!source) return guardedScalarDescriptor(bounded);
      const key = bounded.key + "|owned-bounded-withholding:" + source.start + ":" + source.end;
      return guardedScalarDescriptor({ ...bounded, ownedBoundedWithholding: source, key, countFreeKey: key });
    }
    return guardedScalarDescriptor(retainLocalProcedureScope(local ? withClosedPostposedAdvice(selected) : selected));
  }
  let received = retainRegisteredFollowUp(scoped, !!target.followUp);
  if (!leftPredicate && predicate.clinical && predicate.localPredicate && !!predicate.structuredCondition &&
      !predicate.marked && !predicate.leadingDelimiter && (safety || target.followUp) && !target.signedNegative &&
      target.members === 1 && !(target.traits & SIGN_TRAIT_BITS.dose) && !target.preparationBinding &&
      !target.directiveScope && !target.schedule && !target.prn && !target.route && !target.cycle &&
      target.pendingStart === undefined && target.pendingEnd === undefined) {
    received = withClosedPostposedAdvice(received);
  }
  // A fronted follow-up already exposes its original recipient/demand.
  // Only the newly closed postfix body needs the exposed local linker.
  if (!leftPredicate && (localFollowUp || directive && !!target.signedNegative && !!predicate.localPredicate) &&
      target.members > 0 && !(target.traits & SIGN_TRAIT_BITS.dose) &&
      !target.schedule && !target.prn && !target.preparationBinding)
    return guardedScalarDescriptor(retainLocalProcedureScope(retainIndependentAdvice(received, true)));
  return guardedScalarDescriptor(retainDeclaredSafetyScope(retainIndependentAdvice(received, !!advice &&
    (!!target.independentAdvice || !!safety)), !!safety));
}

function withClosedPostposedAdvice(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|closed-postposed-advice";
  return { ...value, key, countFreeKey: key, closedPostposedAdvice: true };
}
function retainLocalProcedureScope(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|scoped-local-procedure";
  return { ...value, key, countFreeKey: key, localProcedureScope: true };
}

function retainIndependentAdvice(value: ScalarUnificationConstraint, advice: boolean): ScalarUnificationConstraint {
  if (!advice || value.independentAdvice) return value;
  const key = value.key + "|independent-advice";
  return { ...value, independentAdvice: true, key, countFreeKey: key };
}

function signedSequence(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|signed-sequence";
  return { ...value, signedSequence: true, key, countFreeKey: key };
}

/** A daughter refining a local procedure without adding an Action retains
 * that procedure's closed scope; the same equation governs its receipt. */
export function inheritsLocalProcedureScope(
  left: ScalarUnificationConstraint | GuardedScalarConstraint,
  right: ScalarUnificationConstraint | GuardedScalarConstraint, members: number
): boolean {
  return !!(left.localProcedureScope && !right.members && left.members === members ||
    right.localProcedureScope && !left.members && right.members === members);
}

/** The same ordinary scalar schema equation receives a guarded source.
 * Its actual antecedents and PRN remain in D for C and all later receivers.
 * Source endpoints discharge only a real remaining owner extent, exactly
 * as on SG's unguarded scalar equation. Original instruction rows remain
 * in D, while their feature upper bound follows the actual source width.
 * Constructed sources continue without leaf reclassification. */
export function composeGuardedScalarConstraint(
  left: ScalarUnificationConstraint | GuardedScalarConstraint,
  right: ScalarUnificationConstraint | GuardedScalarConstraint,
  sourceStart: number, sourceEnd: number, independentlyLicensed = false
): GuardedScalarConstraint | undefined {
  if (left.kind !== "guarded-scalar" && right.kind !== "guarded-scalar") return;
  const value = composeScalarConstraintFields(left, right, sourceStart, sourceEnd, independentlyLicensed);
  if (!value) return;
  const scalar = left.measuredClinicalScope || right.measuredClinicalScope ? measuredClinicalScalar(value) : value;
  // This original scalar refinement cannot drop its single closed
  // Action's advice interface when a temporal daughter is observed.
  const original = retainRegisteredFollowUp(scalar, scalar.members === 1 && !!(left.followUp || right.followUp));
  const independent = !!(left.independentAdvice && !right.members && scalar.members === left.members ||
    right.independentAdvice && !left.members && scalar.members === right.members);
  const exactAdvice = retainIndependentAdvice(original,
    independent && !((left.traits | right.traits) & SIGN_TRAIT_BITS.dose));
  return guardedScalarDescriptor(inheritsLocalProcedureScope(left, right, scalar.members)
    ? retainLocalProcedureScope(exactAdvice) : exactAdvice);
}

/** One schema-only dispatch for the existing producer to bind. No role
 * bits, new producer identity or semantic execution are installed here. */
export function composeScalarScopeConstraint(
  left: ScalarScopeConstraint, right: ScalarScopeConstraint, sourceStart: number, sourceEnd: number, sentenceInitial = false, independentlyLicensed = false, isolatedTarget = false
): ScalarUnificationConstraint | GuardedScalarConstraint | undefined {
  if (left.kind === "scope-predicate" || right.kind === "scope-predicate") {
    return composeScopePredicateConstraint(left, right, sentenceInitial, isolatedTarget);
  }
  // A completed independent measured head and a later safety consequent
  // are distinct participants of the original procedure-sequence. The
  // head retains its Time and Amount; the guard stays with its signed Action.
  const standaloneWarning = right.kind === "guarded-scalar" && right.terminalStandaloneWarning;
  if ((closedSignedConsequent(right) || standaloneWarning) &&
      left.kind === "scalar-unification" && independentMeasuredRecipient(left)) {
    const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
    if (selected?.construction.kind === "procedure-sequence" && selected.construction.operation === "unify") {
      const bound = scalarConstraint(selected, left.traits, left.route, left.schedule, left.prn, left.cycle,
        left.clause, left.members + right.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false);
      return standaloneWarning ? withTerminalStandaloneWarning(bound, standaloneWarning) : bound;
    }
  }
  // An outward marker does not give an unbound CourseStart an owner
  // on its far side. If the right is a true independent member, its
  // marked form cannot consume this still-pending local CourseStart.
  if (left.directCourseResult === "pending-start" && left.members === 0 && right.members &&
      (left.type === "head-marker-phrase" || right.scopeCoordination === "leading")) return;
  const direct = right.directCourseResult;
  // A frame count is not a dosage count: an explicitly quantified regimen
  // may have no authored verb. Its own complete Dose and Schedule can
  // receive the same original lexical course boundary, not a target for
  // a different Action or a projected/marked result.
  const measuredWithoutMethod = (direct === true || direct === "pending-start") && right.type === "instruction-sign" &&
    right.clause === "administration" && methodlessScheduledDose(left);
  if (direct && (left.courseResult || !right.courseResult || left.members !== 1 && !measuredWithoutMethod ||
      !(left.traits & SIGN_TRAIT_BITS.dose) || !left.scopeOwner || left.preparationBinding || left.signedNegative ||
      direct === "selected" && (left.pendingCourseResult?.start !== right.courseResult.start ||
        left.pendingCourseResult.end !== right.courseResult.end) ||
      left.pendingEnd !== undefined && direct !== "selected" && !(sourceStart === right.pendingMeasuredEndOwner && left.pendingEnd === right.courseResult.end) ||
      left.directiveScope || left.traits & (SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked))) return;
  const result = left.kind === "guarded-scalar" || right.kind === "guarded-scalar"
    ? composeGuardedScalarConstraint(left, right, sourceStart, sourceEnd, independentlyLicensed)
    : composeScalarUnificationConstraint(left, right, sourceStart, sourceEnd, independentlyLicensed);
  if (result?.kind === "scalar-unification" && result.schedule &&
      left.kind === "scalar-unification" && !(left.traits & SIGN_TRAIT_BITS.dose)) {
    if (!left.schedule && (left.bareModalAdvice || localProcedureScopeTarget(left)) &&
        right.procedureCadence === "operand" && !right.localCalendarSlots) {
      // The same closed Action keeps its right predicate port. A predicate
      // already to its left can close on the Action before a trailing cadence.
      const scoped = localProcedureRecipient(result, true);
      if (!left.bareModalAdvice) return scoped;
      const key = scoped.key + "|bare-modal-advice";
      return { ...scoped, key, countFreeKey: key, bareModalAdvice: true };
    }
    if (left.postposedLocalProcedureScopeTarget && !right.members && right.positionedTime && right.localTimeIdentity)
      // Here the local Event finishes a previously bare Action after its
      // cadence, so either outside predicate can reach the completed target.
      return localProcedureRecipient(result, !left.bareModalAdvice);
  }
  if (result && direct && right.courseResult)
    // A complete owner can bind the marked adjunct locally. Its
    // already-consumed outward marker is not an Utterance receiver;
    // the original unmarked owner can still take the separate tail.
    return retainCourseResult(result, right.courseResult,
      direct === "pending-start" && right.type === "head-marker-phrase" ? "marked-start" : true);
  // A trailing coordinator can form an original head-marker while this
  // CourseStart still owes its measured owner. Preserve its exact range;
  // the marker has not discharged the pending original argument.
  if (result?.type === "head-marker-phrase" && left.directCourseResult === "pending-start" &&
      !left.members && left.courseResult && right.type === "connector-sign" && right.siteCoordinator)
    return retainCourseResult(result, left.courseResult, "pending-start");
  return result && right.courseResult && left.kind === "scalar-unification" &&
    left.type === "connector-sign" && !left.members && result.type === "head-marker-phrase"
    ? retainCourseResult(result, right.courseResult) : result;
}

/** The ordinary coordinate-actions operation reads these open facts. The
 * complete Action/Event/Site values, token annotations and every actual
 * proof stay on the existing correlated forest leaves and edges. */
export interface IndependentActionConstraint extends HpsgActiveConstraint {
  readonly kind: "independent-actions";
  readonly members: number;
  readonly type: HpsgSign["type"];
  readonly amountFree: boolean;
  readonly preparation: boolean;
  readonly activityAnchor?: ScalarUnificationConstraint;
  readonly site: boolean;
  /** The Site is an original selected argument of its current Action. */
  readonly groundedSite?: true;
  readonly treatment: boolean;
  readonly technique: IndependentActionTechnique;
  readonly incoming: boolean;
  readonly terminal: boolean;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly features: number;
  readonly owned: number;
  readonly commandRole: BoundaryRole;
  readonly eventsInherited: boolean;
  /** Existing selected intrinsic Duration alternative permission. */
  readonly durationProcedure: boolean;
}

export interface ImplicitThenConstraint extends HpsgActiveConstraint {
  readonly kind: "implicit-then-marker";
  readonly type: "connector-sign";
  readonly members: 0;
  readonly features: 0;
  readonly owned: 0;
  readonly sequence?: ProcedureSequenceMarkerConstraint;
  readonly calendarBoundary?: PredicateBoundaryConstraint;
  readonly sentencePeriod?: true;
}

/** A lexical Method or conjunction can participate in both original operations.
 * Keep both finite observations on that one source; classifier order must not
 * remove the ordinary administration or prepared-transfer reading. */
export type PreparedUnificationInput = (PreparedTransferConstraint | PreparedConjunctionConstraint) & {
  readonly measuredDuration?: true;
  readonly oralRinseAmount?: true;
  readonly scalar?: ScalarScopeConstraint;
};

type ProcedureActionInput = ProcedureActionConstraint & { readonly sequence?: ProcedureSequenceConstraint };

export interface PredicateBoundaryConstraint extends HpsgActiveConstraint {
  readonly kind: "predicate-boundary";
  readonly sequence?: ProcedureSequenceMarkerConstraint;
  readonly scalar?: ScalarScopeConstraint;
  readonly traits: number;
  readonly sourceWidth: number;
  readonly owned: number;
  readonly members: 0;
  readonly features: 0;
  readonly localDelimiter?: true;
}

/** An authored implicit coordination delimiter also has the marker scalar
 * reading of an overt conjunctive connector. Keep that reading beside the
 * boundary role so a following schedule modifier can join it without
 * taking away the delimiter's predicate-boundary use. */
function implicitDelimiterScalar(sign: HpsgSign): ScalarScopeConstraint | undefined {
  if (!implicitCoordinationDelimiter(sign) || sign.type !== "connector-sign") return;
  const synsem = { ...sign.synsem, cont: { ...sign.synsem.cont, instructionRelationMarkers: undefined } };
  return eventConjunctionSource(sign, readScalarConstraint({ ...sign, synsem }, false));
}

function predicateBoundaryConstraint(sign: HpsgSign): PredicateBoundaryConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, marker = cont.coordinationMarker;
  if (sign.type !== "connector-sign" || !marker?.implicit || marker.coordination !== "conjunction" ||
      !onlyProcedureFields(head, []) || !onlyProcedureFields(valence, []) ||
      !onlyProcedureFields(cont, ["coordinationMarker", "instructionRelationMarkers"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, [])) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const traits = signTraits(sign), sourceWidth = sign.tokens.length;
  const sequence = procedureSequenceMarkerConstraint(sign);
  const key = ["predicate-boundary", traits, sourceWidth, owned, sequence?.key].join("|");
  const localDelimiter = sign.tokens.length === 1 && sign.tokens[0].original === "," ? true : undefined;
  const scalar = implicitDelimiterScalar(sign);
  return { kind: "predicate-boundary", key, countFreeKey: key, traits, sourceWidth, owned, members: 0, features: 0,
    sequence, localDelimiter, scalar };
}

/** A position or Amount already selected by the original withholding Action.
 * Keep its open Calendar port; the selected daughter still has to compose. */
function admissibleFrontedCalendarAction(value: ScalarUnificationConstraint): boolean {
  return value.members === 1 && value.directiveScope === "target" && !value.schedule && !value.prn &&
    value.pendingEnd === undefined &&
    !!(value.positionedWithholdTarget ||
      value.signedNegative && value.measuredProhibition === ProhibitionSlot.Head);
}

function frontedWeekdayDaughter(value: ScalarUnificationConstraint): boolean {
  return !!value.calendarDay && value.schedule && !value.members && !value.route && !value.prn &&
    !(value.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"]));
}
function openWeekdayAction(value: ScalarUnificationConstraint): boolean {
  return value.members === 1 && value.directiveScope === "target" && !value.schedule && !value.prn &&
    value.pendingEnd === undefined && !value.calendarHold &&
    (value.type === "instruction-sign" || value.type === "head-complement-phrase" || value.type === "head-adjunct-phrase");
}

function calendarState(value: ScalarUnificationConstraint, calendarHold: NonNullable<ScalarUnificationConstraint["calendarHold"]>,
  calendarSequence?: true, calendarNominalStart?: number): ScalarUnificationConstraint {
  const calendarSiteReference = calendarNominalStart === undefined ? undefined : true;
  const key = value.key + "|calendar:" + calendarHold + (calendarSequence ? ":sequence" : "") +
    (calendarSiteReference ? ":site-reference:" + calendarNominalStart : "");
  return { ...value, calendarHold, calendarSequence, calendarSiteReference, calendarNominalStart, key, countFreeKey: key };
}
const HoldBoundary = 1 << 18, ScheduledDirectiveRecipient = 1 << 19;
const PreparedTransferRole = 4, PredicateBoundaryRole = 4096;
const SignedAlternativeMarkerRole = 1 << 25, SignedAlternativePeerRole = 1 << 26;
const LocalProcedureActivityRole = 1 << 23, LocalSiteCoordinationRole = 1 << 24;
export const SignedTimeScopeRole = 8192;
const GovernedActivityRole = 1 << 30, SignedRouteRole = 1 << 31;
const MeasuredSuccessor = 8;
const DirectiveMarkerFromLeft = 16384, DirectiveMarkerFromRight = 32768;
const NativeScopeRole = 64, PreparedNeedRole = 1 << 27, LocalMeasureDelimiter = 1 << 28, RepeatPredicateRole = 1 << 29;
const DirectiveConjunctLeft = 65536, DirectiveConjunctRight = 131072;

type IndependentActionInput = PredicateBoundaryConstraint | IndependentActionConstraint | MarkedIndependentActionConstraint | ImplicitThenConstraint |
  PreparedUnificationInput | ScalarScopeConstraint | ProcedureActionInput | ProcedureEventConstraint |
  ProcedureMethodInputConstraint | ProcedureAtomConstraint | ProcedureSequenceConstraint |
  (ProcedureSequenceMarkerConstraint & { readonly scalar?: ScalarUnificationConstraint });

function sharedPreparedInput(prepared: PreparedTransferConstraint | PreparedConjunctionConstraint,
  scalar: ScalarScopeConstraint | undefined): PreparedUnificationInput {
  if (!scalar) return prepared;
  const key = prepared.key + "|" + scalar.key;
  return { ...prepared, scalar, key, countFreeKey: key };
}

/** The completed Method/Material equation already proved the original
 * Activity governor's exact occurrence. Observe its local adjunct port
 * without materializing the Method or changing its sequence interface. */
export function materialActivityAnchor(active: HpsgActiveConstraint | undefined): ScalarUnificationConstraint | undefined {
  const source = active as ProcedureAtomConstraint | undefined;
  if (source?.kind !== "procedure-atom" || source.nonfinite || !source.sequence) return;
  const occurrence = source.sequence;
  const value = scalarConstraint(source.type, occurrence.traits, false, false, false, false,
    "administration", source.members, source.owned, true, occurrence.spanEnd - occurrence.spanStart, false);
  const key = value.key + "|material-activity-anchor";
  return { ...value, localProcedureAnchor: true, key, countFreeKey: key };
}

function scalarInput(active: IndependentActionInput): ScalarScopeConstraint | undefined {
  if (active.kind === "scalar-unification" || active.kind === "guarded-scalar" || active.kind === "scope-predicate") return active;
  if (active.kind === "prepared-transfer") return active.scalar ?? preparedScalarUnificationConstraint(active);
  if (active.kind === "conjunction-marker") return active.scalar;
  if (active.kind === "predicate-boundary") return active.scalar;
  if (active.kind === "independent-actions") return active.activityAnchor;
  if (active.kind === "procedure-atom") return materialActivityAnchor(active);
}

function sequenceInput(active: IndependentActionInput): ProcedureSequenceInputConstraint | undefined {
  if (active.kind === "procedure-sequence" || active.kind === "procedure-sequence-marker") return active;
  if (active.kind === "procedure-action" || active.kind === "implicit-then-marker" || active.kind === "predicate-boundary") return active.sequence;
  if (active.kind === "scalar-unification") return active.procedureSequence;
  if (active.kind === "procedure-atom") return procedureSequenceConstraintFromAtom(active);
}

/** Positive, unqualified terminal from the original procedure source. */
function bareSpitTerminal(value: ProcedureSequenceConstraint): boolean {
  return value.members === 1 && !value.events && !value.rows && value.method.kind === "absent-method" &&
    !value.markerSide && !!value.first.terminalRinse && value.technique.first === "spit";
}
function originalOralRinseAmount(value: PreparedUnificationInput): PreparedUnificationInput {
  const key = value.key + "|oral-rinse-amount";
  return { ...value, oralRinseAmount: true, key, countFreeKey: key };
}

function terminalRinseStep(value: ProcedureSequenceConstraint): boolean {
  return value.members === 1 && !value.events && !value.rows && value.method.kind === "absent-method" &&
    value.markerSide === "leading" && value.marker?.relation === AdviceRelation.Then &&
    !value.marker.coordinates && !value.marker.implicit && value.marker.sourceEnd <= value.sourceStart &&
    !!value.first.terminalRinse;
}

/** A closed procedure exposes its authored boundary to a measured peer.
 * An independent implicit boundary can retain a closed nominal as advice.
 * A leading explicit Then still belongs to the separate phase construction. */
function independentProcedureBoundary(value: ProcedureSequenceInputConstraint | undefined) {
  if (value?.kind !== "procedure-sequence" || value.method.kind !== "absent-method" || value.events || value.rows ||
      value.marker?.relation !== AdviceRelation.Then) return;
  if (value.markerSide === "trailing" && (value.siteMembers || value.serial) &&
      value.sourceEnd <= value.marker.sourceStart ||
      value.markerSide === "leading" && !value.siteMembers &&
      (value.marker.coordinates && value.serial || !value.marker.coordinates && value.marker.implicit &&
       value.members === 1 && value.first.localNominalAdvice) &&
      value.marker.sourceEnd <= value.sourceStart) return value.marker;
}

/** Follow-up Time is local to the selected nominal. A completed
 * appointment can precede an independent measured administration. */
export function timedFollowUp(value: IndependentActionInput): boolean {
  return value.kind === "scalar-unification" && !!value.followUp &&
    (value.procedureCadence === "bound" || value.procedureCadence === "owner" && !!value.localCalendarSlots) &&
    value.members === 1 && !value.directiveScope &&
    value.pendingEnd === undefined && value.pendingStart === undefined;
}

/** A closed unmeasured Action can take an authored sequence marker. It
 * does not license an unmarked next administration just by being complete. */
export function procedureSequenceHead(value: IndependentActionInput): value is ScalarUnificationConstraint | GuardedScalarConstraint {
  return (value.kind === "scalar-unification" || value.kind === "guarded-scalar" && value.localProcedureScope === true) &&
    // An independently timed or PRN procedure keeps its own recipient.
    // Its marker cannot move those qualifiers onto the following dose.
    !value.schedule && !value.prn &&
    !(value.procedureCadence === "bound" && value.procedureSequence?.singleDuration) &&
    value.members === 1 && !value.preparationBinding &&
    value.pendingStart === undefined && value.pendingEnd === undefined && value.pendingProcedureAdjunctEnd === undefined &&
    !value.directiveScope && !(value.traits & (SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.dose)) &&
    (independentAdviceOperand(value) || independentScopeOperand(value));
}

/** A closed prohibition is complete on its own target. An authored
 * boundary can introduce the next affirmative Action, but the signed
 * scope stays on this daughter and never reaches that successor. */
function closedSignedSequencePeer(value: IndependentActionInput | undefined): value is ScalarUnificationConstraint | GuardedScalarConstraint {
  // A guard already closed on the prohibition stays with that daughter.
  // A preceding ordered pair takes the next command as its last member.
  if (value?.kind === "scalar-unification" && value.signedSequence) return true;
  return (value?.kind === "scalar-unification" && signedConjunct(value) ||
      value?.kind === "guarded-scalar" && (value.directiveScope === "fronted" || value.directiveScope === "postposed") &&
        value.pendingEnd === undefined) && !!value.signedNegative &&
    value.members > 0 && !value.schedule && !value.prn && !value.cycle && !value.preparationBinding &&
    value.pendingStart === undefined && value.pendingProcedureAdjunctEnd === undefined &&
    !value.measuredProhibition && !value.positionedWithholdTarget && !value.unboundWithholdTarget &&
    !value.signedAlternative && !value.pendingActionOperator &&
    !(value.traits & (SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.dose));
}

/** The successor retains its own explicit or sentence-level boundary. */
function markedSequenceSuccessor(value: ProcedureSequenceInputConstraint | undefined): value is ProcedureSequenceConstraint {
  return value?.kind === "procedure-sequence" && value.markerSide === "leading" &&
    value.method.kind === "absent-method" && !value.events && !value.rows &&
    value.marker?.relation === AdviceRelation.Then && !value.marker.coordinates &&
    value.marker.sourceEnd <= value.sourceStart;
}

function localDurationCadenceOwner(value: IndependentActionInput | undefined): ProcedureSequenceConstraint | undefined {
  const sequence = value && sequenceInput(value);
  if (sequence?.kind === "procedure-sequence" && sequence.singleDuration && sequence.members === 1 &&
      sequence.directives === 1 && !sequence.events && !sequence.rows && !sequence.markerSide &&
      sequence.method.kind === "absent-method" && sequence.first.actionEnd === sequence.sourceEnd)
    return sequence;
}

/** A true local cadence may look across the authored conjunction only
 * to its own complete positive measured peer. A signed peer or the
 * beginning of an unresolved outer choice keeps its existing interface. */
function independentDurationSuccessor(context: HpsgClauseContext, start: number, end: number): boolean {
  const marker = context.tokens[end], next = context.tokens[end + 1];
  if (!marker || !next || coordinationConnectorKind(normalizeTokenLower(marker)) !== "conjunction" ||
      start > 0 && !afterSentenceBoundary(context, start) && !conditionalDirectiveBoundaryAt(context, start - 1)) return false;
  let selected: AdviceFrame | undefined;
  for (const member of coveringActionValences(context, next.sourceStart, next.sourceEnd)) {
    const frame = member.frame, dose = member.dose, binding = dose?.actionBinding, amount = binding?.argument.span;
    if (frame.span.start !== next.sourceStart || frame.polarity || frame.modality ||
        frame.force !== AdviceForce.Sequence || !member.definition?.administrationMethod ||
        !dose?.unit || dose.defaulted || dose.unresolvedAmount || !binding || binding.preparation || !amount ||
        selectedActionOrigin(binding.frame) !== selectedActionOrigin(frame)) continue;
    const last = exactSourceTokenIndex(context.tokens, "ends", amount.end);
    if (last < end + 1) continue;
    const complete = closedCadenceNominalEnd(context, last + 1) ?? last + 1;
    if (complete < context.limit && !afterSentenceBoundary(context, complete + 1)) continue;
    if (selected && selected !== frame) return false;
    selected = frame;
  }
  return !!selected;
}

function withPriorDurationCadence(value: ScalarUnificationConstraint,
  priorDurationCadence: "local" | "marked"): ScalarUnificationConstraint {
  const key = value.key + "|prior-duration-cadence:" + priorDurationCadence;
  return { ...value, priorDurationCadence, key, countFreeKey: key };
}

function retainProceduralAdministration(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|preceding-procedure";
  return { ...value, precedingProcedure: true, key, countFreeKey: key };
}

function closedSignedConsequent(value: IndependentActionInput): value is GuardedScalarConstraint {
  return value.kind === "guarded-scalar" && value.directiveScope === "fronted" &&
    value.scopeOwner && value.members > 0 && !value.measuredProhibition && !value.measuredWithholdTarget &&
    !value.preparationBinding && !value.schedule && !value.prn && !value.cycle &&
    value.pendingStart === undefined && value.pendingEnd === undefined;
}

function closedPostposedProhibition(value: IndependentActionInput):
  value is GuardedScalarConstraint & { directiveScope: "postposed"; signedNegative: true; members: 1 } {
  return value.kind === "guarded-scalar" && value.directiveScope === "postposed" &&
    !!value.signedNegative && !!value.measuredProhibition && value.members === 1 && value.scopeOwner &&
    !value.preparationBinding && !value.schedule && !value.prn &&
    value.pendingStart === undefined && value.pendingEnd === undefined;
}

export function closedSignedFiniteRepeatOpening(source: HpsgActiveConstraint | undefined): boolean {
  return !!source && closedPostposedProhibition(source as IndependentActionInput);
}

function localMeasuredRepeat(): number {
  return RepeatFields.Head | RepeatFields.MeasuredObject | RepeatFields.ScalarNominal | RepeatFields.Cadence;
}
function localMeasuredRepeatCount(): number {
  return localMeasuredRepeat() | RepeatFields.Count;
}

function localBareWarningRepeat(): number {
  return RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Bare |
    RepeatFields.Cadence | RepeatFields.Unscheduled;
}

function markedWarningCount(value: IndependentActionInput): boolean {
  if (value.kind !== "scalar-unification" || value.type !== "head-marker-phrase") return false;
  const mark = RepeatFields.Marked | RepeatFields.Sequence, fields = value.repeatSlots;
  return fields === (localMeasuredRepeatCount() | mark) ||
    fields === (localBareWarningRepeat() | RepeatFields.Count | mark);
}

function signedBareRepeatState(value: ScalarUnificationConstraint, signedBareRepeat: NonNullable<ScalarUnificationConstraint["signedBareRepeat"]>): ScalarUnificationConstraint {
  const key = value.key + "|signed-bare-repeat:" + signedBareRepeat;
  return { ...value, signedBareRepeat, key, countFreeKey: key };
}

function closedWarningSequel(value: IndependentActionInput):
  value is ScalarUnificationConstraint & { type: "clause-sign" | "head-marker-phrase"; members: 1 } {
  if (value.kind !== "scalar-unification" || value.members !== 1 ||
      value.preparationBinding || value.schedule || value.prn ||
      value.pendingStart !== undefined || value.pendingEnd !== undefined ||
      value.traits & SIGN_TRAIT_BITS.dose || value.directiveScope || value.signedNegative) return false;
  return value.type === "clause-sign" && !(value.traits & SIGN_TRAIT_BITS.marked) &&
    (value.repeatSlots === localMeasuredRepeat() || value.repeatSlots === localMeasuredRepeatCount() ||
      value.repeatSlots === localBareWarningRepeat()) ||
    !!(value.traits & SIGN_TRAIT_BITS.marked) && (markedWarningCount(value) || value.signedBareRepeat === "marked");
}

/** The registered short predicate stays on its selected prohibition.
 * The separately completed lexical Action has no dose that could donate an
 * affirmative antecedent. Their original unifier owns the resulting span. */
function closedSignedSequenceInputs(left: IndependentActionInput, right: IndependentActionInput) {
  if (closedPostposedProhibition(left) && closedWarningSequel(right)) return { left, right };
}
export function closedSignedSequencePair(left: IndependentActionInput, right: IndependentActionInput): boolean {
  return !!closedSignedSequenceInputs(left, right);
}
function composeClosedSignedSequence(first: IndependentActionInput, second: IndependentActionInput) {
  const inputs = closedSignedSequenceInputs(first, second);
  if (!inputs) return;
  const { left, right } = inputs;
  const selected = selectSchema(left.traits, right.traits, undefined, undefined, false);
  if (selected?.construction.kind !== "procedure-sequence" || selected.construction.operation !== "unify") return;
  const scope = scalarConstraint(selected, left.traits, false, false, false, false, left.clause,
    left.members + right.members, left.owned + right.owned, true, left.sourceWidth + right.sourceWidth, false);
  const retained = retainLocalProcedureScope(retainIndependentAdvice(scope, true));
  return guardedScalarDescriptor(right.signedBareRepeat === "marked" ? signedBareRepeatState(retained, "cadence-open") : retained);
}

export function closedSignedSequenceRoles(active?: HpsgActiveConstraint) {
  const value = active as IndependentActionInput | undefined;
  return {
    left: !value || closedPostposedProhibition(value) ? ScheduledDirectiveRecipient : 0,
    right: !value || closedWarningSequel(value) ? ScheduledDirectiveRecipient : 0
  };
}

function independentMeasuredRecipient(value: IndependentActionInput): value is ScalarUnificationConstraint | GuardedScalarConstraint {
  return (value.kind === "scalar-unification" || value.kind === "guarded-scalar") &&
    value.scopeOwner && value.members === 1 && !value.preparationBinding &&
    value.pendingStart === undefined && value.pendingEnd === undefined && !value.directiveScope &&
    !!(value.traits & SIGN_TRAIT_BITS.dose) && !!(value.traits & SIGN_TRAIT_BITS["administration-head"]);
}

/** A selected, scheduled Dose can be complete without a lexical Action. */
export function methodlessScheduledDose(value: IndependentActionInput): value is ScalarUnificationConstraint {
  return value.kind === "scalar-unification" && value.type === "clause-sign" &&
    value.scopeOwner && !value.members && !value.preparationBinding && value.schedule &&
    !value.prn && !value.cycle && !value.signedNegative && !value.directiveScope &&
    value.pendingStart === undefined && value.pendingEnd === undefined && !!(value.traits & SIGN_TRAIT_BITS.dose) &&
    !(value.traits & (SIGN_TRAIT_BITS["administration-head"] | SIGN_TRAIT_BITS.marked));
}

/** This already complete, independently located medication has no authored
 * Method to contribute a frame count. The explicit sequence receiver
 * needs the selected measured operand, not a nonzero Action count. */
function locatedBareMeasuredRecipient(value: IndependentActionInput): value is ScalarUnificationConstraint {
  return methodlessScheduledDose(value) && value.route && !!(value.traits & SIGN_TRAIT_BITS.site);
}

function localSiteCoordination(value: ScalarUnificationConstraint, phase: NonNullable<ScalarUnificationConstraint["localSiteCoordination"]>) {
  const key = value.key + "|local-site-coordination:" + phase;
  return { ...value, key, countFreeKey: key, localSiteCoordination: phase };
}

function unlocatedCleansingSequence(value: ProcedureSequenceInputConstraint | undefined): value is ProcedureSequenceConstraint {
  return value?.kind === "procedure-sequence" && value.members === 1 && !value.markerSide &&
    !value.siteMembers && value.first.cleansing && value.method.kind === "absent-method" && !value.events;
}

/** A registered conjunction retains the original Site owner. Only the
 * ongoing unlocated cleansing constituent can use this particular receiving
 * port; the existing native construction determines treatment inheritance. */
function composeLocalSiteCoordination(a: IndependentActionInput, b: IndependentActionInput): ScalarUnificationConstraint | undefined {
  const sequence = sequenceInput(b);
  // The original marker can select an already closed located program
  // just as it selects its first Action. The packed program keeps its
  // authored relations; the marker does not turn them into conjunctions.
  if (a.kind === "procedure-sequence" && a.members > 1 && a.ownerClosedSite && a.beginsWithSite &&
      completedProcedureScope(a) && b.kind === "conjunction-marker") {
    const schema = selectSchema(a.traits, b.scalar?.traits ?? (SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.marker));
    if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "left") return;
    return localSiteCoordination(scalarConstraint(schema, a.traits | SIGN_TRAIT_BITS.marked,
      false, false, false, false, undefined, a.members, a.owned + b.owned,
      true, a.spanEnd - a.spanStart + b.sourceWidth, false), "marked-program-conjunct");
  }
  if (a.kind !== "scalar-unification") return;
  if (a.localSiteCoordination === "marked-conjunct" || a.localSiteCoordination === "marked-program-conjunct") {
    if (sequence?.kind !== "procedure-sequence" ||
        !((a.localSiteCoordination === "marked-program-conjunct" && sequence.members === 1 &&
           completedProcedureScope(sequence)) || unlocatedCleansingSequence(sequence))) return;
    const schema = selectSchema(a.traits | SIGN_TRAIT_BITS["marked-action"], sequence.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "coordinate-actions") return;
    return localSiteCoordination(scalarConstraint(schema, (a.traits | sequence.traits) & ~SIGN_TRAIT_BITS.marked,
      false, false, false, false, a.clause, a.members + sequence.members, a.owned + sequence.owned,
      true, a.sourceWidth + sequence.spanEnd - sequence.spanStart, false), "closed");
  }
  if (a.localSiteCoordination === "marked-successor") {
    if (!independentMeasuredRecipient(b)) return;
    const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "unify" || schema.construction.kind !== "procedure-sequence") return;
    return retainProceduralAdministration(scalarConstraint(schema, b.traits | SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.complement,
      b.route, b.schedule, b.prn, b.cycle, b.clause, a.members + b.members, a.owned + b.owned,
      true, a.sourceWidth + b.sourceWidth, false));
  }
  const conjunction = b.kind === "conjunction-marker";
  const localActivity = a.ownsProcedureActivities &&
    (!a.directiveCoordination || a.directiveCoordination === "coordinated" || a.directiveCoordination === "ancillary");
  const successor = (a.localSiteCoordination === "closed" || localActivity) && sequence?.kind === "procedure-sequence-marker" &&
    sequence.relation === AdviceRelation.Then && !sequence.implicit;
  if (!conjunction && !successor ||
      a.localSiteCoordination !== "closed" && !successor && !(a.selectedProcedureSite === "closed" && a.siteBoundary?.cleansing &&
      a.pendingProcedureAdjunctEnd === undefined && !a.schedule && !a.prn)) return;
  const schema = selectSchema(a.traits, SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.marker, undefined, undefined, false);
  if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "left") return;
  const covered = conjunction ? b.sourceWidth : sequence!.spanEnd - sequence!.spanStart;
  return localSiteCoordination(scalarConstraint(schema, a.traits | SIGN_TRAIT_BITS.marked,
    false, false, false, false, a.clause, a.members, a.owned + b.owned,
    true, a.sourceWidth + covered, false), conjunction ? "marked-conjunct" : "marked-successor");
}

const SequenceMarker = 256, SingleMember = 512, UnprovedLeftSequence = 1024, UnprovedRightSequence = 2048,
  EarlierSitePair = 1 << 24;
function sequenceRoles(value: ProcedureSequenceInputConstraint | undefined): { left: number; right: number } {
  if (!value) return { left: 0, right: 0 };
  if (value.kind === "procedure-sequence-marker") return { left: SequenceMarker, right: SequenceMarker };
  const sites = inertThenSiteArity(value);
  // Same finite receiving relation as the native packed Then equation:
  // any single right member can attach; only an exact right pair can
  // preserve an earlier odd-position Site. Unknown interfaces keep the
  // original production, and original Site identities stay in the source.
  const l = (sites === undefined ? UnprovedLeftSequence : 0) | UnprovedRightSequence | SingleMember |
    (sites === undefined || sites % 2 ? EarlierSitePair : 0);
  const r = UnprovedLeftSequence | (sites === undefined ? UnprovedRightSequence : 0) | (value.members === 1 ? SingleMember : 0) |
    (spansSitePair(value) ? EarlierSitePair : 0);
  if (value.markerSide === "leading") return { left: 0, right: r };
  if (value.markerSide === "trailing") return { left: l, right: 0 };
  return { left: SequenceMarker | l, right: SequenceMarker | r };
}

export function anchoredSiteAssociation(production: object, end: number): import("./constraint-forest").ForestSourceAssociation {
  return {
    production,
    roles(active, original) {
      const value = sequenceInput(active as IndependentActionInput);
      if (value?.kind !== "procedure-sequence" || value.markerSide === "trailing" ||
          value.spanEnd !== end || inertThenSiteArity(value) === undefined) return original;
      return { left: original.left, right: original.right | UnprovedRightSequence };
    },
    retain(a, b) {
      const left = sequenceInput(a as IndependentActionInput), right = sequenceInput(b as IndependentActionInput);
      if (left?.kind !== "procedure-sequence" || right?.kind !== "procedure-sequence" ||
          left.spanStart >= end || right.spanEnd > end) return;
      const l = inertThenSiteArity(left), r = inertThenSiteArity(right);
      if (l === undefined || r === undefined) return;
      // An odd-position owner has an even number of selected Sites on
      // each side. Fold up to that owner, fold its even suffix, then join
      // those two actual daughters. Even totals need no second owner.
      if (left.spanStart === 0) return right.members === 1 || right.spanEnd === end && !!(l % 2) && !!r && !(r % 2);
      if (right.spanEnd === end) return left.members === 1;
    }
  };
}

function actionConstraint(type: HpsgSign["type"], members: number, site: boolean, incoming: boolean, terminal: boolean,
  clause: IndependentActionConstraint["clause"], owned: number, amountFree: boolean, preparation: boolean, treatment: boolean,
  technique: IndependentActionTechnique, commandRole: BoundaryRole, eventsInherited: boolean, durationProcedure: boolean, groundedSite = false): IndependentActionConstraint {
  const features = members * 2 + Number(site) + Number(!!clause);
  // Member/source rank is an actual coupled observation until the rank
  // fold discharges it. Neither key names a semantic payload or a proof.
  const key = ["independent-actions", type, members, groundedSite ? 2 : Number(site), Number(incoming), Number(terminal), clause, owned, Number(amountFree), Number(preparation), Number(treatment), technique.key, commandRole, Number(eventsInherited), Number(durationProcedure)].join("|");
  return { key, countFreeKey: key, kind: "independent-actions", type, members, site, incoming, terminal, clause, features, owned, amountFree, preparation, treatment, technique, commandRole, eventsInherited, durationProcedure, groundedSite: groundedSite || undefined };
}

function onlyProcedureFields(value: object, fields: readonly string[]): boolean {
  for (const name of Object.keys(value))
    if ((value as Record<string, unknown>)[name] !== undefined && fields.indexOf(name) < 0) return false;
  return true;
}

/** A selected Event's original binding owns its arguments and local row.
 * A source-located unframed row is a real instruction occurrence: disjoint
 * owners cannot merge or refine it when the next conjunction is attached. */
function closedActionEventRow(action: AdviceFrame, event: HpsgEventSelection,
  row: HpsgInstructionFeature): boolean {
  if (event.instruction !== row || !inheritedActionEvent(action, event)) return false;
  const span = instructionOccurrenceSpan(row);
  return !!span && span.start === event.source.start && span.end === event.source.end &&
    action.span.start <= span.start && span.end <= action.span.end;
}

/** Classify the actual local native proof once. An unresolved scope,
 * selected clock, guard, relative argument or unowned source remains a
 * typed native obligation; it is never admitted as an unknown wildcard. */
/** A closed, selected local material argument leaves the same procedure
 * Activity port open whether its original Method is retained or implicit. */
export function selectedMaterialActivityAnchor(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const owner = valence.instructionActions?.[0], event = cont.eventSelections?.[0];
  if (!owner || valence.instructionActions?.length !== 1 ||
      head.dose || head.schedule || valence.site || valence.prn || valence.instructionCondition ||
      cont.coordinationMarker || cont.instructionRelationMarkers?.length || nonlocal?.scopeRequirements?.length ||
      owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
      selectedActionAttachment(owner, undefined, head.method) !== "procedure" ||
      !selectedDirectiveClosure(sign).closed) return;
  const high = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  if (owner.span.end !== high) return;
  if (event) {
    const arg = event.arguments?.[0];
    if (event.owner !== owner || event.arguments?.length !== 1 || cont.eventSelections?.length !== 1 ||
        event.representation !== "instruction" || event.timing || event.condition ||
        !arg?.span || arg.span.end !== high ||
        (arg.role !== AdviceArgumentRole.Substance && arg.role !== AdviceArgumentRole.Material) ||
        arg.relation !== AdviceRelation.With || owner.args.length !== 1 || owner.args[0] !== arg) return;
  } else {
    if (sign.type !== "instruction-sign" || sign.construction || owner.span.start !== sign.tokens[0]?.sourceStart) return;
    if (selectedQualifiedMaterialEnd(owner) !== high) return;
  }
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const value = scalarConstraint(sign.type, signTraits(sign), false, false, false, false, cont.clauseKind,
    1, owned, true, sign.tokens.length, false);
  const key = value.key + (event ? "|procedure-anchor" : "|lexical-material-anchor");
  const anchor = { ...value, localProcedureAnchor: true as const, lexicalMaterialActivity: event ? undefined : "owner" as const, key, countFreeKey: key };
  // The original, fully closed Action is already eligible as an independent
  // operand. Its local Activity port is additional, not exclusive.
  const local = closedIndependentProcedure(sign)
    ? retainIndependentAdvice(withDirectiveCoordination(anchor, "ancillary"), true) : anchor;
  return head.method?.procedureHead && independentMaterialNeedOwner(event, owner)
    ? localMaterialNeedState(local, "open")
    : selectedProcedureEventCadenceOwner(sign.synsem) ? procedureCadenceState(local, "owner") : local;
}

/** An independently realized procedure publishes its own Action row,
 * not the separate instruction-only material row of an administration. */
function independentMaterialNeedOwner(event: HpsgEventSelection | undefined, owner: AdviceFrame): boolean {
  const row = event?.instruction, constituent = event?.daughters[0], actual = row?.frames?.[0], medium = owner.args[0];
  return !!medium && !!actual && row?.attachment === "independent" && row.frames?.length === 1 &&
    selectedActionOrigin(actual) === selectedActionOrigin(owner) && actual.args[0] === medium &&
    event?.owner === owner && event.representation === "instruction" && !event.timing && !event.condition &&
    event.daughters.length === 1 && event.arguments?.length === 1 && event.arguments[0] === medium &&
    !constituent?.quantity && !constituent?.unresolved && constituent?.relation === AdviceRelation.With &&
    (medium.role === AdviceArgumentRole.Material || medium.role === AdviceArgumentRole.Substance) &&
    !medium.quantity && medium.relation === AdviceRelation.With && medium.span?.end === event.source.end;
}

/** The already selected medium and explicit local Manner belong to
 * the same procedure. This is not a recurrence or medication PRN. */
function localMaterialNeedState(value: ScalarUnificationConstraint, stage: "open" | "closed"): ScalarUnificationConstraint {
  const key = value.key + "|local-material-need:" + stage;
  return { ...value, key, countFreeKey: key, localMaterialNeed: stage };
}

function completedMaterialNeed(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const { head, valence, cont } = sign.synsem, owner = valence.instructionActions?.[0];
  const event = cont.eventSelections?.length === 1 ? cont.eventSelections[0] : undefined;
  const manner = owner?.args[1];
  if (sign.type !== "head-adjunct-phrase" || !owner || valence.instructionActions?.length !== 1 ||
      !head.method?.procedureHead || !selectedActionOwnsMethod(owner, head.method) || head.dose || head.schedule ||
      valence.prn || valence.site || valence.instructionCondition || cont.condition || cont.coordinationMarker ||
      owner.args.length !== 2 || !independentMaterialNeedOwner(event, owner) ||
      !manner?.span || !ownsProcedureIndication(owner, manner) || manner.span.end !== owner.span.end ||
      owner.span.start !== sign.tokens[0]?.sourceStart || owner.span.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      !selectedDirectiveClosure(sign).closed) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  return localMaterialNeedState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, true, sign.tokens.length, false), "closed");
}

export function independentActionConstraint(sign: HpsgSign, options?: ParseOptions): IndependentActionConstraint | undefined {
  const source = independentActionSource(sign, "source");
  if (!source || source.members !== 1 || !source.amountFree || source.incoming || source.terminal) return source;
  const anchor = selectedMaterialActivityAnchor(sign);
  if (!anchor) return source;
  const key = source.key + "|" + anchor.key;
  return { ...source, key, countFreeKey: key, activityAnchor: anchor };
}

/** A real marked source has its own open leading relation. Its observation
 * shares native Action/source validation, but is not an admitted V9 state. */
export type MarkedIndependentActionConstraint = Omit<IndependentActionConstraint, "kind"> & {
  readonly kind: "marked-independent-actions";
};

export function markedIndependentActionConstraint(sign: HpsgSign): MarkedIndependentActionConstraint | undefined {
  if (sign.type !== "head-marker-phrase") return;
  const source = independentActionSource(sign, "marked");
  if (!source) return;
  return markedActionConstraint(source);
}

function markedActionConstraint(source: IndependentActionConstraint): MarkedIndependentActionConstraint {
  const value = actionConstraint("head-marker-phrase", source.members, source.site, false, false, source.clause,
    source.owned, source.amountFree, source.preparation, source.treatment, source.technique,
    source.commandRole, source.eventsInherited, source.durationProcedure, source.groundedSite);
  const key = "marked:" + value.key;
  return { ...value, kind: "marked-independent-actions", key, countFreeKey: key };
}

export function implicitThenConstraint(sign: HpsgSign): ImplicitThenConstraint | undefined {
  const s = sign.synsem, relations = s.cont.instructionRelationMarkers;
  if (sign.type !== "connector-sign" || sign.fs.type !== sign.type || !sign.fs.features.SYNSEM ||
      !sign.tokens.length || !onlyProcedureFields(s.head, []) || !onlyProcedureFields(s.valence, []) ||
      !onlyProcedureFields(s.cont, ["instructionRelationMarkers"]) ||
      s.nonlocal && !onlyProcedureFields(s.nonlocal, []) ||
      relations?.length !== 1 || relations[0].kind !== AdviceRelation.Then || !relations[0].implicit ||
      relations[0].sourceRange.start !== sign.tokens[0].sourceStart ||
      relations[0].sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.consumedTokenIndices.length !== sign.tokens.length) return;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.span.start + i) return;
  const range = relations[0].sourceRange;
  const sentencePeriod = sign.tokens.length === 1 && sign.tokens[0].original === "." ? true : undefined;
  const key = "implicit-then:" + sign.span.start + ":" + sign.span.end + ":" + range.start + ":" + range.end +
    (sentencePeriod ? ":period" : "");
  return { kind: "implicit-then-marker", type: "connector-sign", key, countFreeKey: key,
    members: 0, features: 0, owned: 0, sentencePeriod };
}

/** The original leading-marker operation keeps the current native source.
 * This declared family is separate from Action coordination. Other native
 * operations still require their own sufficient producing interface. */
export function leadingImplicitActionConstraint(source: IndependentActionConstraint): MarkedIndependentActionConstraint | undefined {
  if (source.incoming || source.terminal || source.members < 2 || !source.amountFree ||
      source.commandRole !== BoundaryRole.Open || !source.eventsInherited) return;
  return markedActionConstraint(source);
}

function withRepeatNominal(value: ScalarUnificationConstraint, nominal: TextRange): ScalarUnificationConstraint {
  const key = value.key + "|repeat-nominal:" + nominal.start + ":" + nominal.end;
  return { ...value, key, countFreeKey: key, repeatNominal: nominal };
}

function measuredNeedCourse<T extends ScalarUnificationConstraint | GuardedScalarConstraint>(
  value: T, stage: NonNullable<T["measuredNeedCourse"]>["stage"], nominal: TextRange, course?: TextRange): T {
  const key = value.key + "|measured-need-course:" + stage + ":" + nominal.start + ":" + nominal.end +
    ":" + (course?.start ?? "") + ":" + (course?.end ?? "");
  return { ...value, key, countFreeKey: key, measuredNeedCourse: { stage, course }, repeatNominal: nominal };
}

function withRepeatOrdinalDuration(value: ScalarUnificationConstraint, repeatOrdinalDuration: TextRange): ScalarUnificationConstraint {
  const key = value.key + "|repeat-ordinal:" + repeatOrdinalDuration.start + ":" + repeatOrdinalDuration.end;
  return { ...value, repeatOrdinalDuration, key, countFreeKey: key };
}

function withRepeatModifier(value: ScalarUnificationConstraint, repeatModifier: number): ScalarUnificationConstraint {
  const key = value.key + "|modifier:" + repeatModifier;
  return { ...value, repeatModifier, key, countFreeKey: key };
}

function providerRepeatPosition(value: ScalarUnificationConstraint, end: number, selected?: true): ScalarUnificationConstraint {
  const key = value.key + "|provider-repeat-position:" + end + ":" + Number(!!selected);
  return { ...value, providerRepeatPosition: { end, selected }, key, countFreeKey: key };
}

function competingRepeatPosition(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|competing-repeat-position";
  return { ...value, competingRepeatPosition: true, key, countFreeKey: key };
}

function measuredRepeatPosition(value: ScalarUnificationConstraint,
  measuredRepeatPosition: NonNullable<ScalarUnificationConstraint["measuredRepeatPosition"]>): ScalarUnificationConstraint {
  const key = value.key + "|measured-repeat-position:" + measuredRepeatPosition;
  return { ...value, measuredRepeatPosition, key, countFreeKey: key };
}

type DailyPositionAntecedent = { readonly end: number; readonly unit: string };
const dailyPositionAntecedents = new WeakMap<ReadonlySet<number>, DailyPositionAntecedent | false>();

/** Nominate a methodless positioned Repeat only after an actual
 * affirmative Immediate source. The original Utterance must still
 * select its compatible Amount and single predecessor. */
function dailyPositionAntecedent(context: HpsgClauseContext): DailyPositionAntecedent | undefined {
  const starts = context.clinicalCache.immediateSuccessors;
  if (!starts || !context.tokens.length) return;
  const known = dailyPositionAntecedents.get(starts);
  if (known !== undefined) return known || undefined;
  let selected: DailyPositionAntecedent | undefined;
  for (const frame of framesStartingAt(context, context.tokens[0].sourceStart)) {
    if (frame.predicate.semanticClass !== "administration" || frame.force !== AdviceForce.Sequence ||
        frame.polarity || frame.modality || frame.args.length !== 2) continue;
    const first = frame.args[0], second = frame.args[1];
    const amount = first.role === AdviceArgumentRole.Amount ? first : second;
    const time = first === amount ? second : first;
    if (amount.role !== AdviceArgumentRole.Amount || !amount.quantity?.unit ||
        time.role !== AdviceArgumentRole.Time ||
        (time.conceptId !== "immediacy" && argumentEventTiming(time) !== EventTiming.Immediate)) continue;
    if (selected && (selected.end !== frame.span.end || selected.unit !== amount.quantity.unit)) {
      dailyPositionAntecedents.set(starts, false);
      return;
    }
    selected = { end: frame.span.end, unit: amount.quantity.unit };
  }
  dailyPositionAntecedents.set(starts, selected ?? false);
  return selected;
}

/** The original Amount daughter must use the compatible unit before
 * this methodless positioned constituent can reach any public member. */
export function positionedRepeatAmountUnit(context: HpsgClauseContext, value: ScalarScopeConstraint,
  dose: HpsgSynsem["head"]["dose"]): boolean {
  if (value.kind !== "scalar-unification" || value.measuredRepeatPosition !== "positioned-amount") return true;
  const antecedent = dailyPositionAntecedent(context);
  return !!antecedent && !!dose?.unit && dose.unit === antecedent.unit;
}

function immediateSource(value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = value.key + "|immediate";
  return { ...value, immediate: true, key, countFreeKey: key };
}

// These roles index only original UNIFY incidences. The marker closes
// an Action; the selected medication source can consume it without owning its timing.
export const RepeatMarker = 1 << 20, RepeatAnchor = 1 << 21, RepeatModifier = 1 << 22;
export const enum RepeatFields {
  Head = 1, Marked = 2, Need = 4, Attached = 8, OpenAmount = 16,
  SelectAmount = 32, Measured = 64, Scheduled = 128, Timing = 256,
  Sequence = 512, Antecedent = 1024, MeasuredObject = 2048, Cadence = 4096, Event = 8192, Course = 16384, Count = 32768, Day = 65536, Bare = 131072, Peer = 262144, Elapsed = 524288, PeriodLimit = 1048576, ClosedInterval = 2097152, ScalarNominal = 4194304, OpenNominal = 8388608, Origin = 16777216, SelectedObject = 33554432, LeadingChoice = 67108864, FollowingChoice = 134217728, ModalCadence = 268435456, Unscheduled = 536870912, ScopedTime = 1073741824
}

const measuredRepeatAntecedent = RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.MeasuredObject;
const bareModalAlternativeHead = RepeatFields.Head | RepeatFields.ModalCadence | RepeatFields.LeadingChoice | RepeatFields.Bare;
const bareIntervalChoicePeer = RepeatFields.Head | RepeatFields.Bare | RepeatFields.Marked | RepeatFields.FollowingChoice;
const leadingNominalIntervalChoice = RepeatFields.Head | RepeatFields.MeasuredObject | RepeatFields.ScalarNominal |
  RepeatFields.LeadingChoice | RepeatFields.Need | RepeatFields.Cadence;
const repeatCadenceAndOffset = RepeatFields.Cadence | RepeatFields.Elapsed;
const repeatCourseWindow = RepeatFields.Origin | RepeatFields.Course;
const indicatedRepeatTiming = RepeatFields.Cadence | repeatCourseWindow;

/** Independent occurrence limits and courses refine an actual cadence.
 * Neither one alone supplies an interval or completes a measured successor. */
const elapsedTotal = RepeatFields.Elapsed | RepeatFields.Count;
const standaloneElapsedNominal = RepeatFields.SelectAmount | RepeatFields.Elapsed;

const independentElapsedNominals = new WeakMap<ReadonlyMap<number, number>, TextRange | false>();

/** Original lexical Repeat may select a wholly authored Amount as
 * its independent nominal. A counted time alone supplies no Amount.
 * Index once for the exact lexical Amount snapshot, not each association. */
function independentlyMeasuredElapsedRepeat(context: HpsgClauseContext): TextRange | undefined {
  const first = context.tokens[0], amounts = context.clinicalCache.lexicalAmountEnd;
  if (!first || !amounts) return;
  const known = independentElapsedNominals.get(amounts);
  if (known !== undefined) return known || undefined;
  let nominal: TextRange | undefined;
  for (const action of framesStartingAt(context, first.sourceStart)) {
    if (!affirmativeSequenceRepeat(action) || !elapsedRepeatHead(action)) continue;
    const span = action.args[0].span;
    if (!span || amounts.get(span.start) !== span.end) continue;
    if (nominal && (nominal.start !== span.start || nominal.end !== span.end)) {
      independentElapsedNominals.set(amounts, false);
      return;
    }
    nominal = span;
  }
  independentElapsedNominals.set(amounts, nominal ?? false);
  return nominal;
}

const repeatLimits = RepeatFields.Count | RepeatFields.Course | RepeatFields.PeriodLimit;
function boundedRepeatSchedule(fields: number): boolean {
  return !!(fields & RepeatFields.Cadence) && !!(fields & repeatLimits) &&
    !(fields & ~(RepeatFields.Cadence | repeatLimits));
}

// A local recurrence needs a measured recipient. Only an actual PRN
// administration can take the interval from the selected Repeat.
function unscheduledRepeatAnchor(a: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return (a.prn || !!a.localMeasuredAdviceTarget) && !a.schedule && !a.immediate && !!(a.traits & SIGN_TRAIT_BITS.dose) &&
    a.pendingEnd === undefined && !a.directiveScope && !a.preparationBinding && !a.signedNegative &&
    (a.members === 1 && a.scopeOwner || !a.members && a.type === "clause-sign");
}

function dependentRepeat(slots: number): boolean {
  return !!(slots & RepeatFields.Head) && !!(slots & RepeatFields.Antecedent) &&
    !(slots & (RepeatFields.OpenAmount | RepeatFields.Marked));
}

function modalStandingRecipient(a: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return a.schedule && !a.immediate && !!(a.traits & SIGN_TRAIT_BITS.dose) &&
    a.pendingStart === undefined && a.pendingEnd === undefined && a.members === 1 && !a.directiveScope && !a.signedNegative && !a.preparationBinding;
}

function completeModalObjectRepeat(value: ScalarUnificationConstraint | GuardedScalarConstraint, slots: number): boolean {
  return !!value.wholeModalRepeatObject && !!(slots & RepeatFields.ModalCadence) && !!(slots & (RepeatFields.Cadence | RepeatFields.Elapsed)) &&
    !(slots & RepeatFields.OpenAmount);
}

function withRepeatIndication(value: ScalarUnificationConstraint, indication?: ScalarUnificationConstraint["repeatIndication"]):
  ScalarUnificationConstraint {
  if (!indication) return value;
  const suffix = "|repeat-indication:" + indication;
  return { ...value, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix, repeatIndication: indication };
}

/** Both terminal continuations use the same closed local Repeat. */
function attachedLocalRepeat(source: ScalarUnificationConstraint | GuardedScalarConstraint): number | undefined {
  const slots = source.repeatSlots;
  if (slots && slots & RepeatFields.Attached && !(slots & RepeatFields.Peer) &&
      source.members === 2 && source.scopeOwner) return slots;
}

/** A local Course stays with the attached Action, not a new dose. */
function attachedIndicatedCourse(source: ScalarUnificationConstraint | GuardedScalarConstraint): number | undefined {
  return source.localRepeatCourseEnd !== undefined ? attachedLocalRepeat(source) : undefined;
}

function withLocalRepeatCourse(value: ScalarUnificationConstraint, end: number): ScalarUnificationConstraint {
  const key = value.key + "|local-repeat-course:" + end;
  return { ...value, localRepeatCourseEnd: end, key, countFreeKey: key };
}

function withLocalSiteRepeat(value: ScalarUnificationConstraint, end: number): ScalarUnificationConstraint {
  const suffix = "|local-site-repeat:" + end;
  return { ...value, localSiteRepeatEnd: end, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

function withAntecedentElapsedRepeat(value: ScalarUnificationConstraint, end: number): ScalarUnificationConstraint {
  const suffix = "|antecedent-elapsed-repeat:" + end;
  return { ...value, antecedentElapsedRepeatEnd: end, key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
}

function withCappedElapsedRepeat(value: ScalarUnificationConstraint, cap: NonNullable<ScalarUnificationConstraint["cappedElapsedRepeat"]>):
  ScalarUnificationConstraint {
  const key = value.key + "|elapsed-bound:" + cap.end + ":" + cap.kind;
  return { ...value, cappedElapsedRepeat: cap, key, countFreeKey: key };
}

function attachedElapsedRepeat(source: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return source.antecedentElapsedRepeatEnd !== undefined && (source.members === 1 || source.members === 2) && source.scopeOwner &&
    !!source.repeatSlots && !!(source.repeatSlots & RepeatFields.Attached) && !(source.repeatSlots & RepeatFields.Peer);
}

function attachedSiteRepeat(source: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  return source.localSiteRepeatEnd !== undefined && !!attachedLocalRepeat(source);
}

function repeatState(value: ScalarUnificationConstraint, repeatSlots: number, wholeModalRepeatObject?: true): ScalarUnificationConstraint {
  const key = value.key + "|repeat:" + repeatSlots + (wholeModalRepeatObject ? ":modal-object" : "");
  return { ...value, repeatSlots, wholeModalRepeatObject, key, countFreeKey: key };
}

function scheduledRepeatState(value: ScalarUnificationConstraint, context: HpsgClauseContext, end: number,
  precedingChoice = false): ScalarUnificationConstraint {
  const scheduled = repeatState(value, RepeatFields.Scheduled | (precedingChoice ? RepeatFields.FollowingChoice : 0));
  if (precedingChoice || !context.deps.measuredRepeatNeedChoice?.starts.has(end)) return scheduled;
  const key = scheduled.key + "|measured-need-choice";
  return { ...scheduled, pendingMeasuredNeedChoice: true, key, countFreeKey: key };
}

function closedElapsedRepeat(action: AdviceFrame, end: number): boolean {
  return elapsedRepeatHead(action) && action.args[action.args.length - 1].span?.end === end;
}

/** A selected named Activity and its actual elapsed daughter close a
 * local procedure, not an Amount. A trailing cap or Boolean peer still
 * needs its own scope; this complete-only witness cannot allocate it. */
function closedElapsedRepeatActivity(action: AdviceFrame, end: number, spanEnd: number,
  context: HpsgClauseContext): boolean {
  if (spanEnd !== context.limit && !afterSentenceBoundary(context, spanEnd + 1)) return false;
  const [nominal, offset] = action.args;
  return action.args.length === 2 && nominal.role === AdviceArgumentRole.Activity &&
    directRepeatNominal(action) === nominal && offset.span?.end === end && isElapsedRepeatReference(offset);
}

/** Counted cadence and elapsed point plus ceiling keep both local
 * arguments on the Repeat when a directive follows. */
function countedRepeatComplement(action: AdviceFrame): number {
  if (action.force !== AdviceForce.Sequence || action.modality) return 0;
  const args = action.args;
  const index = args[0]?.role === AdviceArgumentRole.Amount || args[0]?.role === AdviceArgumentRole.Object ? 1 : 0;
  const first = args[index], last = args[index + 1];
  if (!first || args.length > index + 2) return 0;
  if (dependentRepeatLimit(first, last) || last && isRepeatOccurrence(first) && isElapsedRepeatReference(last))
    return RepeatFields.Count;
  if (!last || !isCadenceArgument(first)) return 0;
  // A resolved count and interval can supply a separate scheduled
  // course. Only an indication makes that pair a dependent Repeat.
  if (isRepeatOccurrence(last)) return RepeatFields.Count | RepeatFields.Cadence;
  return dependentRepeatLimit(last) ? RepeatFields.Count : 0;
}

function withMeasuredRepeatEvent(value: ScalarUnificationConstraint, range: TextRange,
  continuation: NonNullable<ReturnType<typeof measuredRepeatEventContinuation>>): ScalarUnificationConstraint {
  const key = value.key + "|measured-repeat-event:" + range.start + ":" + range.end + ":" + continuation;
  return { ...value, measuredRepeatEvent: { range, continuation }, key, countFreeKey: key };
}

/** The caller has verified the original timed anatomical recipient. */
export function siteRepeatChoiceObservation(sign: HpsgSign): ScalarUnificationConstraint | undefined {
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  return repeatState(scalarConstraint(sign.type, signTraits(sign), false, true, false, false,
    sign.synsem.cont.clauseKind, 1, owned, false, sign.tokens.length, false),
    RepeatFields.Head | RepeatFields.Bare | RepeatFields.Antecedent | RepeatFields.Cadence | RepeatFields.ClosedInterval);
}

function qualifiedProceduralRepeat(state: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const key = state.key + "|procedure-repeat-object";
  return { ...state, proceduralRepeatObject: true, key, countFreeKey: key };
}

function retainProceduralRepeatAmount(state: ScalarUnificationConstraint,
  proceduralRepeatAmount: NonNullable<ScalarUnificationConstraint["proceduralRepeatAmount"]>): ScalarUnificationConstraint {
  const key = state.key + "|procedure-repeat-amount:" + proceduralRepeatAmount;
  return { ...state, proceduralRepeatAmount, key, countFreeKey: key };
}

function repeatActionSource(sign: HpsgSign, context: HpsgClauseContext): ScalarUnificationConstraint | undefined {
  const { head, valence, cont } = sign.synsem;
  const action = valence.instructionActions?.[0];
  if (action?.predicate.semanticClass !== "repeat" || action.polarity || sign.warnings?.length ||
      valence.instructionActions?.length !== 1 || head.method || head.schedule ||
      action.span.start !== sign.tokens[0]?.sourceStart) return;
  const immediate = context.clinicalCache.immediateSuccessors;
  const adjacent = immediate?.has(sign.span.start);
  // An initial permissive Repeat can own its cadence as advice without
  // importing a dose from the opposite side of an authored choice.
  const bareModal = !sign.span.start && !action.args.length && modalRepeat(action);
  const modalEnd = bareModal ? closedCadenceNominalEnd(context, sign.span.end) : undefined;
  const leadingModal = bareModal && (pendingRepeatIndication(context, sign.span.end) ||
    modalEnd !== undefined && repeatChoiceLink(context, modalEnd));
  const modal = adjacent && modalRepeat(action);
  const modalNominal = modal && modalRepeatNominal(action);
  const object = action.args.length === 1 && action.args[0];
  const range = object && object.span;
  // The finished modal clause selected a real Object, not a second
  // Amount. A provider's explicit denial wins over a matching dose form.
  const closedModalObject = modalRepeat(action) && !head.dose && object &&
    object.role === AdviceArgumentRole.Object && !object.relation && range &&
    range.end === action.span.end && action.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
    (sign.span.end === context.limit || hardConditionDelimiter(context.tokens[sign.span.end])) &&
    (selectedLexicalActionDefinition(action)?.acceptsAmount === false ||
      !selectedRepeatObjectMeasure(action) &&
      context.clinicalCache.lexicalAmountEnd?.get(range.start) !== range.end &&
      !context.clinicalCache.lexicalAmountAlternativeEnds?.has(range.end));
  const modalObject = !!closedModalObject || modalObjectRepeat(action);
  const nominalOpensModal = modalObject && action.args.length === 1;
  const modalTime = modalObject ? modalRepeatCadence(action) : undefined;
  const completeModal = modalObject && (!!modalTime || !!action.args[1] && isElapsedRepeatReference(action.args[1]));
  // A provider may bind the modal Amount as its Dose. Only that
  // same selected argument can remain local to the Repeat here.
  if (head.dose && (!modalNominal || head.dose.actionBinding?.frame !== action ||
      head.dose.actionBinding.argument !== action.args[0])) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  // An Amount or nominal Object alone does not resolve whether the
  // following cadence belongs to a separate administration.
  const open = action.args.length === 1 && !valence.prn &&
    (action.args[0].role === AdviceArgumentRole.Amount || action.args[0].role === AdviceArgumentRole.Object);
  const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const elapsedArgument = action.args[action.args.length - 1];
  if (elapsedArgument && !action.modality && action.force === AdviceForce.Sequence && !valence.prn &&
      elapsedArgument.span?.end === action.span.end && isElapsedRepeatReference(elapsedArgument) &&
      !elapsedArgument.quantity?.range && !elapsedArgument.quantity?.comparator &&
      context.clinicalCache.immediateSuccessors?.has(sign.span.start) &&
      (action.args.length === 1 || action.args.length === 2 &&
        action.args[0].role === AdviceArgumentRole.Amount && action.args[0].span?.end === end)) {
    const base = repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 1, owned, false, sign.tokens.length, false, undefined, action.span.end),
      RepeatFields.Head | RepeatFields.Antecedent);
    if (end < elapsedArgument.span.start) {
      const endpoint = exactSourceTokenIndex(context.tokens, "ends", elapsedArgument.span.end);
      if (endpoint >= sign.span.end && !hasOpenElapsedDependent(context, endpoint + 1))
        return withElapsedDemand(base, elapsedArgument);
    }
  }
  if (action.span.end !== end) {
    const nominal = adjacent && affirmativeSequenceRepeat(action) && repeatCadenceNominal(action);
    // The original lexical complement may expose only the closed direct
    // nominal even though its full frame contains a prospective Time.
    // Its right Event must cover the original remainder without shifting
    // the nominal. Nothing unmeasured or separately headed may consume it.
    if (nominal && nominal.span?.end === end && action.args.length > 1 &&
        action.args.every(argument => argument === nominal || argument.span && argument.span.start >= end &&
          (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Activity ||
            argument.role === AdviceArgumentRole.Duration)) &&
        action.span.end > end) {
      const pending = repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
        cont.clauseKind, 1, owned, false, sign.tokens.length, false, undefined, action.span.end),
        RepeatFields.Head | RepeatFields.Antecedent);
      const key = pending.key + "|pending-measured-repeat-event";
      return { ...pending, pendingRepeatEvent: true, key, countFreeKey: key };
    }
    const openNominal = action.args[0]?.span;
    const elapsed = action.args[1];
    const offered = openNominal && context.clinicalCache.repeatDaughters?.explicitElapsedNominals?.get(openNominal.start);
    if (offered && openNominal && offered.nominal.end === openNominal.end && openNominal.start >= end &&
        context.clinicalCache.lexicalAmountEnd?.get(openNominal.start) === openNominal.end &&
        affirmativeSequenceRepeat(action) && elapsedRepeatHead(action) && elapsed?.span?.end === action.span.end) {
      const source = repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
        cont.clauseKind, 1, owned, false, sign.tokens.length, false, undefined, action.span.end),
        RepeatFields.SelectAmount);
      return withRepeatNominal(source, openNominal);
    }
    // This shorter original head exposes the very same measured nominal.
    // Until its positioned recurrence closes, it cannot be an Amount by itself.
    const positionedNominal = nominal && nominal.span;
    const predecessor = positionedNominal ? dailyPositionAntecedent(context)?.end : undefined;
    if (positionedNominal && predecessor !== undefined && predecessor < positionedNominal.start && positionedNominal.start >= end &&
        context.clinicalCache.lexicalAmountEnd?.get(positionedNominal.start) === positionedNominal.end &&
        action.args.length > 1 && action.args.every(argument => argument === nominal ||
          argument.role === AdviceArgumentRole.Time && !!argument.span && argument.span.start >= positionedNominal.end) &&
        acceptsElidedRepeatDose(frameActionDefinition(action, context.options))) {
      const open = repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
        cont.clauseKind, 1, owned, false, sign.tokens.length, false, undefined, action.span.end), RepeatFields.SelectAmount);
      return measuredRepeatPosition(withRepeatNominal(open, positionedNominal), "open-position-amount");
    }
    const arg = action.args[0];
    if (!sign.span.start && elapsedRepeatHead(action) && arg?.span && end <= arg.span.start) {
      const nominal = independentlyMeasuredElapsedRepeat(context);
      if (nominal && nominal.start === arg.span.start && nominal.end === arg.span.end)
        return withRepeatNominal(repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
          cont.clauseKind, 1, owned, false, sign.tokens.length, false), standaloneElapsedNominal), nominal);
    }
    if (!open || action.modality || action.force !== AdviceForce.Sequence || !arg.span ||
        arg.span.start < end || arg.span.end !== action.span.end ||
        !acceptsElidedRepeatDose(frameActionDefinition(action, context.options))) return;
    return withRepeatNominal(repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
      cont.clauseKind, 1, owned, false, sign.tokens.length, false, undefined, arg.span.end), RepeatFields.SelectAmount), arg.span);
  }
  // A closed elapsed point can select an occurrence ceiling. The
  // ceiling cannot independently license a cadence or second Amount.
  // A new authored sentence with a closed clinical predicate can
  // retain an undosed Repeat as advice. It has no cadence/Amount port.
  if (!adjacent && !action.args.length && affirmativeSequenceRepeat(action) && !valence.prn &&
      afterSentenceBoundary(context, sign.span.start) &&
      intrinsicConditionCandidatesAt(context, sign.span.end).some(guard => {
        const condition = guard.synsem.valence.instructionCondition;
        const predicate = condition?.predicate;
        return (guard.span.end === context.limit || afterSentenceBoundary(context, guard.span.end + 1)) &&
          !condition?.prnReading && condition?.clinicalCondition?.kind === "state" &&
          !!predicate && "coding" in predicate && !!predicate.coding?.code;
      }))
    return localProcedureRecipient(scalarConstraint(sign.type, signTraits(sign), false, false,
      false, false, cont.clauseKind, 1, owned, false, sign.tokens.length, false), true);
  const elapsed = !valence.prn && (closedElapsedRepeat(action, end) ||
    closedElapsedRepeatActivity(action, end, sign.span.end, context));
  // A complete local event or an elapsed procedure Object can receive
  // its predicate without acquiring a medication occurrence limit.
  const selectedTime = adjacent && !elapsed && !valence.prn &&
    elapsedArgument?.span?.end === end && (action.args.length === 1 && isRepeatTime(elapsedArgument) ||
      action.args.length === 2 && elapsedRepeatHead(action));
  // Use the original nominal selector: a provider can place its
  // measured argument after the local Event or Course in valence.
  const timedNominal = adjacent && !valence.prn && action.args.length > 1 &&
    !elapsedRepeatHead(action) && nominalRepeatTarget(sign.synsem) === action;
  // After Immediate, the predicate can belong to Repeat itself.
  // A separate measured clause still needs its own PRN to inherit time.
  const localHead = sign.span.start && !adjacent && context.clinicalCache.localRepeatHeads?.has(sign.span.start);
  const nominal = localHead && context.clinicalCache.localProceduralRepeatNeeds?.has(sign.span.start) &&
    elapsed && !head.dose && action.args.length === 2 ? directRepeatNominal(action) : undefined;
  const namedProcedure = nominal?.span && (nominal.role === AdviceArgumentRole.Object ||
    nominal.role === AdviceArgumentRole.Activity && !!nominal.conceptId) &&
    context.clinicalCache.lexicalAmountEnd?.get(nominal.span.start) !== nominal.span.end &&
    !context.clinicalCache.lexicalAmountAlternativeEnds?.has(nominal.span.end) && !selectedRepeatObjectMeasure(action);
  const unscheduled = localHead &&
    ((!action.args.length || elapsed && action.args.length === 1) && unmeasuredRepeat(action) || namedProcedure);
  const span = open && action.args[0].span;
  const measured = span && context.clinicalCache.lexicalAmountEnd?.get(span.start) === span.end;
  // An open Object is not necessarily a count. Only the exact registered
  // bearer of one scalar may be discharged by a later cadence.
  const numeric = span && !measured && !action.args[0].conceptId && !action.args[0].coding &&
    exactRepeatScalar(context, span);
  // A Repeat may already own its whole Object. Its words are not a
  // separate medication Amount, even when an inner span is a measure.
  const selectedObject = !!span && !numeric && !measured && span.end === end &&
    action.args[0].role === AdviceArgumentRole.Object && directRepeatNominal(action) === action.args[0];
  // A selected Course does not fill the recurrence port of a bare
  // Repeat when an exact following recurrence still precedes a real OR.
  const alternatives = context.clinicalCache.repeatDaughters?.procedureAlternatives;
  const remainingCadence = adjacent && alternatives && affirmativeSequenceRepeat(action) && action.args.length === 1 &&
    repeatCourse(action.args[0]) && action.args[0].span?.end === end &&
    closedCadenceNominalEnd(context, sign.span.end);
  const courseOnly = remainingCadence && alternatives!.has(remainingCadence);
  const followingChoice = sign.span.start > 0 && !!immediate && repeatChoiceLink(context, sign.span.start - 1);
  const result = repeatState(scalarConstraint(sign.type, signTraits(sign), false, false, !!valence.prn, false,
    cont.clauseKind, 1, owned, false, sign.tokens.length, false), RepeatFields.Head |
      (leadingModal ? bareModalAlternativeHead : 0) |
      (adjacent ? countedRepeatComplement(action) : 0) |
      (timedNominal ? RepeatFields.Event | (action.args.some(repeatCourse) ? RepeatFields.Course : 0) : 0) |
      (modal && !action.args.length || nominalOpensModal || completeModal ? RepeatFields.ModalCadence : 0) |
      (modalTime ? RepeatFields.Cadence : 0) |
      (open && !modalNominal && !modalObject ? RepeatFields.OpenAmount : 0) |
      (numeric || measured ? RepeatFields.ScalarNominal : 0) | (selectedObject ? RepeatFields.SelectedObject : 0) |
      (span && open && !numeric && !measured && action.args[0].role === AdviceArgumentRole.Object
        ? RepeatFields.OpenNominal : 0) |
      (!sign.span.start && (repeatCadenceNominal(action) || !action.args.length && unmeasuredRepeat(action))
        ? RepeatFields.LeadingChoice : 0) |
      (followingChoice && (repeatCadenceNominal(action) || action.args.some(isCadenceArgument) ||
          !action.args.length && unmeasuredRepeat(action)) ? RepeatFields.FollowingChoice : 0) |
      (adjacent || unscheduled ? RepeatFields.Antecedent : 0) | (unscheduled ? RepeatFields.Unscheduled : 0) |
      (measured ? RepeatFields.MeasuredObject : 0) | (elapsed ? RepeatFields.Elapsed : selectedTime ? RepeatFields.ScopedTime : 0) |
      (courseOnly ? RepeatFields.Bare | RepeatFields.Course :
        !action.args.length && unmeasuredRepeat(action) ? RepeatFields.Bare : 0), modalObject ? true : undefined);
  // An actual locally measured elapsed Action may still need its final
  // occurrence daughter before the existing hard-stop sequence can close.
  const boundedElapsedAmount = adjacent && elapsed && affirmativeSequenceRepeat(action) &&
    action.args.length === 2 && !head.dose && acceptsElidedRepeatDose(frameActionDefinition(action, context.options)) &&
    afterSentenceBoundary(context, sign.span.start) && action.args[0].span;
  if (boundedElapsedAmount &&
      context.clinicalCache.lexicalAmountEnd?.get(boundedElapsedAmount.start) === boundedElapsedAmount.end) {
    const cap = terminalElapsedRepeatBound(context, sign.span.end);
    if (cap) return withCappedElapsedRepeat(result, cap);
  }
  if (adjacent && affirmativeSequenceRepeat(action) && !head.dose && !valence.prn &&
      action.args.length === 2 && action.args[0].role === AdviceArgumentRole.Site && action.args[0].coding?.code &&
      isCadenceArgument(action.args[1]) && terminalIndependentSignedRepeatPeer(context, sign.span.end))
    return withLocalSiteRepeat(result, end);
  // The original procedure may stand opposite the Immediate, without
  // inheriting its medication Amount across the disjunction.
  if (adjacent && affirmativeSequenceRepeat(action) && !head.dose) {
    let cadence = false, course = false;
    for (const argument of action.args) {
      cadence ||= isCadenceArgument(argument);
      course ||= repeatCourse(argument);
    }
    if (cadence && course) return withLocalRepeatCourse(result, end);
  }
  // The contained possible Amount belongs to this exact Object. It
  // can retain uncertainty beside a standing owner, but it supplies no
  // independent dose branch to an authored disjunction.
  const opaqueMeasure = sign.span.start > 0 && !repeatChoiceLink(context, sign.span.start - 1) &&
    !adjacent && !head.dose && !valence.prn && affirmativeSequenceRepeat(action) &&
    action.args[0]?.role === AdviceArgumentRole.Object && selectedRepeatObjectMeasure(action);
  if (opaqueMeasure && action.args.length >= 2 && action.args.length <= 3 &&
      isCadenceArgument(action.args[1]) && (action.args.length === 2 || repeatCourse(action.args[2])) &&
      action.args[action.args.length - 1].span?.end === end && action.span.end === end &&
      (sign.span.end === context.limit || hardConditionDelimiter(context.tokens[sign.span.end])))
    return retainProceduralRepeatAmount(repeatState(result,
      RepeatFields.Head | RepeatFields.Cadence | RepeatFields.FollowingChoice), "timed");
  if (opaqueMeasure && open && action.span.end === end)
    return retainProceduralRepeatAmount(result, "selected");
  const definition = open && selectedLexicalActionDefinition(action);
  const selectedAmount = action.args[0];
  if (!head.dose && affirmativeSequenceRepeat(action) && definition && definition.procedural &&
      definition.acceptsAmount && !definition.definesDose && selectedAmount.role === AdviceArgumentRole.Amount &&
      selectedAmount.quantity?.unit && !selectedAmount.relation && selectedAmount.span?.end === end &&
      action.span.end === end)
    return retainProceduralRepeatAmount(result, "selected");
  return selectedObject && (adjacent || followingChoice && immediate?.has(sign.span.start - 1)) &&
    proceduralRepeatObject(sign.synsem, action, context) ? qualifiedProceduralRepeat(result) : result;
}

function exactRepeatScalar(context: HpsgClauseContext, span: TextRange): boolean {
  const start = exactSourceTokenIndex(context.tokens, "starts", span.start);
  const end = exactSourceTokenIndex(context.tokens, "ends", span.end) + 1;
  if (start < 0 || end <= start) return false;
  const amount = plainClinicalNumberAt({ tokens: context.tokens, options: context.options, limit: end }, start);
  return amount?.numericIndex === end - 1;
}

/** A local guard, recurring bound or unfinished choice owns its
 * complete dependent. A point cannot close from just the first arm. */
function hasOpenElapsedDependent(context: HpsgClauseContext, start: number): boolean {
  if (start >= context.limit) return false;
  if (pendingRepeatIndication(context, start)) return true;
  let at = start;
  if (context.tokens[at].original === "," && ++at >= context.limit) return false;
  if (coordinationConnectorKind(normalizeTokenLower(context.tokens[at])) !== "unknown" ||
      cadenceBoundaryNominalAt(context, at, true)) return true;
  const course = durationNominalAt(context.tokens, at, context.limit);
  return !!course?.synsem.valence.temporal?.durations?.some(child =>
    child.kind === "duration" && child.relation === AdviceRelation.For);
}

function withElapsedDemand(value: ScalarUnificationConstraint, demand: AdviceFrame["args"][number], procedure = false): ScalarUnificationConstraint {
  const key = value.key + "|elapsed-demand|" + demand.relation + "|" + demand.quantity!.value +
    "|" + demand.quantity!.unit + "|" + demand.span!.start + "|" + demand.span!.end;
  return { ...value, ...(procedure ? { pendingProcedureDuration: demand } : { elapsedDemand: demand }), key, countFreeKey: key };
}

function initialBareRepeat(slots: number): boolean {
  return !!(slots & RepeatFields.LeadingChoice) && !!(slots & RepeatFields.Bare);
}

// A provider-bound Repeat already has its own Amount. It may take a
// predicate or local schedule without inventing a prior administration.
function repeatRecipient(slots: number, traits: number): boolean {
  return !!(slots & RepeatFields.Antecedent) ||
    !!(traits & SIGN_TRAIT_BITS.dose) && !!(slots & RepeatFields.Head) &&
    !!(slots & (RepeatFields.MeasuredObject | RepeatFields.Elapsed));
}

function repeatPredicateReceiver(slots: number, fronted: boolean, traits: number): boolean {
  return (repeatRecipient(slots, traits) ||
    !fronted && initialBareRepeat(slots) && !!(slots & RepeatFields.Cadence)) &&
    !(slots & (RepeatFields.Need | RepeatFields.Marked)) &&
    (!fronted || !!(slots & (RepeatFields.Elapsed | RepeatFields.Cadence | RepeatFields.ScopedTime)));
}

// The connector marks the independently selected peer. It does not grant
// the right action an immediate predecessor or an executable dose.
function markAncillaryPeer(a: ScalarUnificationConstraint, b: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  const schema = selectSchema(a.traits, b.traits);
  if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "right") return;
  const marked = withDirectiveCoordination(scalarConstraint(schema, b.traits | SIGN_TRAIT_BITS.marked,
    b.route, b.schedule, false, false, b.clause, b.members, a.owned + b.owned, b.scopeOwner,
    a.sourceWidth + b.sourceWidth, false), "marked-ancillary");
  if (!a.repeatAlternative) return marked;
  const key = marked.key + "|alternative";
  return { ...marked, key, countFreeKey: key, repeatAlternative: true };
}

function elapsedRepeatPeer(value: ScalarUnificationConstraint | GuardedScalarConstraint): boolean {
  const slots = value.repeatSlots;
  return value.kind === "scalar-unification" && value.members === 1 && value.pendingEnd === undefined &&
    !!slots && !!(slots & RepeatFields.Head) && !!(slots & RepeatFields.Elapsed) &&
    !(slots & (RepeatFields.Attached | RepeatFields.Marked | RepeatFields.OpenAmount | RepeatFields.Peer));
}

/** A lexical elapsed successor can retain its independent Time port
 * while the already observed complete procedural OR still awaits it. */
function elapsedRepeatChoiceCadence(source: ScalarUnificationConstraint | GuardedScalarConstraint,
  cadence: ScalarUnificationConstraint | GuardedScalarConstraint, context: HpsgClauseContext, end: number): boolean {
  return !!source.repeatSlots && dependentRepeat(source.repeatSlots) && elapsedRepeatPeer(source) &&
    cadence.type === "schedule-sign" && cadence.repeatModifier === RepeatFields.Cadence &&
    context.clinicalCache.repeatDaughters?.procedureAlternatives?.has(end) === true;
}

function repeatChoiceLink(context: HpsgClauseContext, at: number): boolean {
  return at < context.limit && coordinationConnectorKind(normalizeTokenLower(context.tokens[at])) === "disjunction";
}

const signedRepeatPeerBoundaries = new WeakMap<HpsgClauseContext, Map<number, boolean>>();

function terminalIndependentSignedRepeatPeer(context: HpsgClauseContext, at: number): boolean {
  if (at + 1 >= context.limit || !repeatChoiceLink(context, at)) return false;
  let boundaries = signedRepeatPeerBoundaries.get(context);
  if (!boundaries) signedRepeatPeerBoundaries.set(context, boundaries = new Map());
  const known = boundaries.get(at);
  if (known !== undefined) return known;
  // This is only an incidence bound from the original signed-peer
  // authority. The join still consumes the real marker and complete peer.
  const terminal = afterSentenceBoundary(context, context.limit) ? context.limit - 1 : context.limit;
  const end = context.tokens[terminal - 1].sourceEnd;
  const found = framesStartingAt(context, context.tokens[at + 1].sourceStart).some(frame =>
    frame.span.end === end && independentBareSignedAction(frame));
  boundaries.set(at, found);
  return found;
}

function localRepeatClock(context: HpsgClauseContext, start: number): { end: number; identity: string } | undefined {
  let selected: { end: number; identity: string } | undefined;
  for (const clock of governedClocksAt(context, start)) {
    if (clock.span.start !== start || clock.warnings?.length) continue;
    const positions = unboundConjunctiveClockPositions(clock.synsem);
    if (positions?.length !== 1 || !positions[0].arguments || !pendingRepeatIndication(context, clock.span.end)) continue;
    const identity = timeArgumentIdentity(positions[0].arguments, 0, positions[0].values);
    if (!identity || selected && (selected.end !== clock.span.end || selected.identity !== identity)) return undefined;
    selected = { end: clock.span.end, identity };
  }
  return selected;
}

/** The lexical maximum's exact endpoint leaves the existing Time+Need
 * operand available before it. This does not select either attachment. */
function terminalRepeatCount(context: HpsgClauseContext, at: number): boolean {
  if (at >= context.limit) return false;
  const cap = authoredOccurrenceMaximumAt(context, at);
  return !!cap && !cap.period && cap.headStart + cap.tokens.length === context.limit;
}

function terminalElapsedRepeatBound(context: HpsgClauseContext, start: number):
  ScalarUnificationConstraint["cappedElapsedRepeat"] {
  if (start >= context.limit) return;
  const cap = authoredOccurrenceMaximumAt(context, start);
  if (!cap || cap.headStart !== start) return;
  const end = start + cap.tokens.length;
  if (end === context.limit || end + 1 === context.limit && afterSentenceBoundary(context, context.limit))
    return { end, kind: cap.period ? RepeatFields.PeriodLimit : RepeatFields.Count };
}

function repeatJoin(a: IndependentActionInput, b: IndependentActionInput, context: HpsgClauseContext, rightEnd: number,
  start?: number, split?: number): ScalarUnificationConstraint | GuardedScalarConstraint | undefined {
  const end = context.tokens[rightEnd - 1].sourceEnd, terminal = rightEnd === context.limit;
  // Its selected Amount is an Action argument, not a Dose. The
  // original unification supplies only that Action's own local Time.
  if (a.kind === "scalar-unification" && a.proceduralRepeatAmount === "selected" &&
      b.kind === "scalar-unification" && b.type === "schedule-sign" && !b.members &&
      b.schedule && !b.route && !b.prn && !b.directiveScope &&
      b.procedureCadence === "operand" && !b.localCalendarSlots &&
      !(a.repeatSlots! & RepeatFields.Antecedent) &&
      (terminal || hardConditionDelimiter(context.tokens[rightEnd]))) {
    const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (selected?.construction.operation === "unify")
      return retainProceduralRepeatAmount(repeatState(scalarConstraint(selected, a.traits | b.traits, false, false,
        false, false, a.clause, 1, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
        RepeatFields.Head | RepeatFields.Cadence | RepeatFields.FollowingChoice), "timed");
  }
  const fronted = a.kind === "scope-predicate";
  const predicate = fronted ? a : b;
  const receiver = fronted ? b : a;
  if (!fronted && predicate.kind === "scope-predicate" && predicate.explicitNeed &&
      predicate.conditionalIndication && !predicate.clinical && !predicate.marked &&
      receiver.kind === "scalar-unification" && receiver.pendingMeasuredNeedChoice &&
      context.deps.measuredRepeatNeedChoice?.byEnd.has(end)) {
    const selected = selectSchema(receiver.traits, predicate.traits, undefined, undefined, true);
    if (selected?.construction.operation === "scope" && selected.construction.headSide === "left")
      return guardedScalarDescriptor(repeatState(scalarConstraint(selected, receiver.traits | SIGN_TRAIT_BITS.adjunct,
        false, true, true, false, receiver.clause, 1, receiver.owned + predicate.owned, true,
        receiver.sourceWidth + predicate.sourceWidth, false), RepeatFields.Scheduled | RepeatFields.Need | RepeatFields.FollowingChoice));
  }
  // The original Scope can select a complete measured elapsed Repeat
  // behind a comma. That marked predicate has no general scalar target.
  // The registered explicit Need can close on a bare modal Action before
  // its own adjacent cadence. An opaque predicate cannot open OR this way.
  const modalNeedCadence = !fronted && start === 0 && predicate.kind === "scope-predicate" &&
    receiver.kind === "scalar-unification" && receiver.repeatSlots === bareModalAlternativeHead &&
    predicate.explicitNeed && predicate.conditionalIndication && !predicate.clinical && !predicate.marked
    ? closedCadenceNominalEnd(context, rightEnd) : undefined;
  if (predicate.kind === "scope-predicate" && receiver.kind === "scalar-unification" && receiver.repeatSlots &&
      (!(predicate.leadingDelimiter && predicate.clinical) || !fronted &&
        !!(receiver.repeatSlots & RepeatFields.Elapsed) && dependentRepeat(receiver.repeatSlots)) &&
      (repeatPredicateReceiver(receiver.repeatSlots, fronted, receiver.traits) ||
       modalNeedCadence !== undefined && repeatChoiceLink(context, modalNeedCadence) ||
       !fronted && !(receiver.repeatSlots & (RepeatFields.Need | RepeatFields.Marked)) &&
         (receiver.repeatSlots & RepeatFields.FollowingChoice ||
          receiver.repeatSlots & RepeatFields.LeadingChoice && receiver.repeatSlots & RepeatFields.Cadence &&
          repeatChoiceLink(context, rightEnd))) &&
      !receiver.elapsedDemand) {
    const selected = selectSchema(fronted ? predicate.traits : receiver.traits,
      fronted ? receiver.traits : predicate.traits, undefined, undefined, true);
    if (selected?.construction.operation !== "scope" ||
        selected.construction.headSide !== (fronted ? "right" : "left")) return;
    const needEvent = !fronted && predicate.explicitNeed && predicate.conditionalIndication && !predicate.clinical &&
      !predicate.marked && context.deps.measuredRepeatNeedPosition?.get(end);
    if (needEvent && start !== undefined &&
        context.tokens[start].sourceStart === needEvent.repeatStart)
      return guardedScalarDescriptor(withMeasuredRepeatEvent(repeatState(
        scalarConstraint(selected, receiver.traits | SIGN_TRAIT_BITS.adjunct | SIGN_TRAIT_BITS.dose,
          false, false, true, false, receiver.clause, 1, receiver.owned + predicate.owned, true,
          receiver.sourceWidth + predicate.sourceWidth, false),
        RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Need), needEvent.event, "terminal"));
    return guardedScalarDescriptor(repeatState(scalarConstraint(selected, receiver.traits | SIGN_TRAIT_BITS.adjunct,
      false, false, false, false, receiver.clause, 1, receiver.owned + predicate.owned, false, receiver.sourceWidth + predicate.sourceWidth, false),
      (receiver.repeatSlots & ~RepeatFields.OpenAmount) | RepeatFields.Need));
  }
  if (a.kind === "scalar-unification" && a.signedAlternative === "connector" &&
      b.kind === "scalar-unification" && b.repeatSlots === (RepeatFields.Head | RepeatFields.Bare) &&
      !b.schedule && !b.prn && b.members === 1 && rightEnd < context.limit) {
    const cadenceEnd = closedCadenceNominalEnd(context, rightEnd);
    if (cadenceEnd === context.limit ||
        cadenceEnd === context.limit - 1 && afterSentenceBoundary(context, context.limit)) {
      // Keep the original OR-marked Action open for its own following cadence.
      const marked = markAncillaryPeer({ ...a, repeatAlternative: true }, b);
      if (marked) return repeatState(marked, bareIntervalChoicePeer);
    }
  }
  if (b.kind === "scalar-unification" && elapsedRepeatPeer(b)) {
    // A conjunction at an immediate antecedent uses its existing marked
    // successor port; a separate elapsed peer does not acquire that port.
    const marker = a.kind === "scalar-unification" && a.repeatAlternative && !a.members ? a :
      a.kind === "conjunction-marker" && a.scalar?.kind === "scalar-unification" &&
      !(b.repeatSlots! & RepeatFields.Antecedent) ? a.scalar : undefined;
    if (marker) return markAncillaryPeer(marker, b);
  }
  if (b.kind !== "scalar-unification" && b.kind !== "guarded-scalar") return;
  // Keep an intermediate bare cadence open for its indication. A
  // complete original alternative already owns its genuine other peer.
  const ownedBareChoice = RepeatFields.Bare | RepeatFields.Cadence | RepeatFields.Peer;
  if (b.repeatSlots && b.repeatSlots & RepeatFields.Bare && b.repeatSlots & RepeatFields.Cadence &&
      !(b.repeatSlots & (RepeatFields.Need | RepeatFields.Unscheduled)) &&
      (!terminal || (b.repeatSlots & ownedBareChoice) !== ownedBareChoice)) return;
  const closedSignedEarly = a.kind === "implicit-then-marker" && a.sequence?.implicit &&
    context.clinicalCache.repeatDaughters?.closedSignedEarlyRepeatStart === a.sequence.spanEnd &&
    b.repeatSlots === (RepeatFields.Head | RepeatFields.Bare | RepeatFields.Antecedent | RepeatFields.Unscheduled);
  const boundedElapsedSequence = a.kind === "implicit-then-marker" && a.sequence?.implicit &&
    b.repeatSlots === (RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Elapsed) && b.cappedElapsedRepeat &&
    split === a.sequence.spanEnd ? b.cappedElapsedRepeat : undefined;
  const sequence = a.kind === "procedure-sequence-marker" ? a : a.kind === "implicit-then-marker" &&
    b.repeatSlots && (closedSignedEarly || boundedElapsedSequence || b.repeatSlots & RepeatFields.Need ||
      b.repeatSlots & RepeatFields.OpenNominal && b.repeatSlots & RepeatFields.Cadence) ? a.sequence : undefined;
  // Do not close a prefix of an authored choice or a later directive.
  // Their original outlet must keep its own marked operation.
  const markedModalObject = terminal && b.repeatSlots && completeModalObjectRepeat(b, b.repeatSlots) &&
    b.repeatSlots & RepeatFields.Marked;
  if (!terminal && b.wholeModalRepeatObject && b.repeatSlots && !(b.repeatSlots & RepeatFields.Antecedent) &&
      (a.kind === "predicate-boundary" || a.kind === "procedure-sequence-marker" || a.kind === "implicit-then-marker"))
    return;
  const markedProceduralAmount = b.kind === "scalar-unification" && b.proceduralRepeatAmount === "timed" &&
    (a.kind === "predicate-boundary" && a.localDelimiter ||
      a.kind === "conjunction-marker" && actionOperator(a) === "conjunction");
  if (b.repeatSlots && b.repeatSlots & RepeatFields.Head &&
      !(b.repeatSlots & RepeatFields.Marked) && (!(b.repeatSlots & RepeatFields.OpenAmount) ||
        a.kind === "predicate-boundary" && b.repeatSlots & RepeatFields.SelectedObject)) {
    const width = a.kind === "predicate-boundary" || a.kind === "conjunction-marker" && (markedProceduralAmount || b.repeatSlots & RepeatFields.Antecedent)
      ? a.sourceWidth : sequence?.relation === AdviceRelation.Then && (b.repeatSlots & RepeatFields.Antecedent ||
          !sequence.implicit && b.repeatSlots === localMeasuredRepeatCount() && closedWarningSequel(b))
        ? sequence.spanEnd - sequence.spanStart : undefined;
    if (width !== undefined) {
      const marked = repeatState(scalarConstraint("head-marker-phrase", b.traits | SIGN_TRAIT_BITS.marked,
        false, false, b.prn, false, b.clause, b.members, a.owned + b.owned, false, width + b.sourceWidth, false),
        b.repeatSlots | RepeatFields.Marked | (sequence ? RepeatFields.Sequence : 0), b.wholeModalRepeatObject);
      const receipt = b.localRepeatCourseEnd !== undefined ? withLocalRepeatCourse(marked, b.localRepeatCourseEnd) : marked;
      if (markedProceduralAmount) return retainProceduralRepeatAmount(receipt, "marked");
      if (boundedElapsedSequence) return withCappedElapsedRepeat(receipt, boundedElapsedSequence);
      if (closedSignedEarly) return signedBareRepeatState(receipt, "marked");
      return b.localSiteRepeatEnd !== undefined ? withLocalSiteRepeat(receipt, b.localSiteRepeatEnd) : receipt;
    }
  }
  if (a.kind !== "scalar-unification" && a.kind !== "guarded-scalar") return;
  if (b.kind === "scalar-unification" && b.proceduralRepeatAmount === "marked" &&
      a.kind === "scalar-unification" && a.members === 1 && a.scopeOwner && a.schedule && !a.immediate &&
      a.traits & SIGN_TRAIT_BITS.dose && !a.signedNegative && !a.directiveScope &&
      !a.preparationBinding && a.pendingStart === undefined && a.pendingEnd === undefined) {
    const selected = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"], undefined, undefined, false);
    if (selected?.construction.operation === "coordinate-actions")
      return retainProceduralRepeatAmount(scalarConstraint(selected, a.traits, a.route, true, a.prn, a.cycle,
        a.clause, 2, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), "attached");
  }
  if (a.measuredRepeatPosition === "open-position-amount" && b.measuredRepeatPosition !== "positioned-amount") return;
  if (a.elapsedDemand) {
    if (!b.elapsedPoint || !elapsedPointSelects(b.elapsedPoint, a.elapsedDemand) ||
        a.pendingEnd !== end || hasOpenElapsedDependent(context, rightEnd)) return;
    const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (schema?.construction.operation !== "unify") return;
    const selected = scalarConstraint(schema, a.traits | b.traits, a.route, true, false, false,
      a.clause, 1, a.owned + b.owned, a.scopeOwner, a.sourceWidth + b.sourceWidth, false);
    const course = a.repeatSlots ? repeatState(selected, RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Elapsed) : selected;
    const key = course.key + "|closed-elapsed-point";
    return { ...course, elapsedClosed: true, key, countFreeKey: key };
  }
  if (a.repeatSlots === (leadingNominalIntervalChoice | RepeatFields.Peer) && a.members === 2 &&
      b.kind === "scalar-unification" && b.procedureCadence === "operand" && !b.members && start === 0 &&
      (terminal || rightEnd === context.limit - 1 && afterSentenceBoundary(context, context.limit))) {
    // The first cadence is already selected. The original scalar join
    // completes only the right bare Action after its authored OR marker.
    const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (selected?.construction.operation === "unify")
      return repeatState(scalarConstraint(selected, a.traits | b.traits, false, false, false, false,
        a.clause, 2, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
        a.repeatSlots | RepeatFields.ClosedInterval);
  }
  if (a.repeatSlots && a.repeatSlots & RepeatFields.Peer) return;
  // The already attached original elapsed Repeat preserves the first
  // Amount. Only the actual selected occurrence daughter can close it.
  if (start === 0 && split !== undefined && a.cappedElapsedRepeat?.end === rightEnd && attachedElapsedRepeat(a) &&
      a.antecedentElapsedRepeatEnd === context.tokens[split - 1].sourceEnd && b.kind === "scalar-unification" &&
      b.type === "schedule-sign" && b.repeatModifier === a.cappedElapsedRepeat.kind && !b.members && !b.prn && !b.directiveScope) {
    const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (selected?.construction.operation === "unify")
      return repeatState(scalarConstraint(selected, a.traits | b.traits, a.route, true, a.prn, false,
        a.clause, a.members, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false),
        a.repeatSlots! | a.cappedElapsedRepeat.kind);
  }
  // The original attached elapsed Action has already consumed the
  // antecedent Amount. Its explicitly coordinated Follow-up can close once
  // without re-opening the Repeat as a second independent schedule.
  if (attachedElapsedRepeat(a) && split !== undefined &&
      a.antecedentElapsedRepeatEnd === context.tokens[split - 1].sourceEnd &&
      (b.kind === "scalar-unification" || b.kind === "guarded-scalar") && b.followUp && b.members === 1 && !b.signedNegative &&
      (b.kind === "scalar-unification" ? a.members === 1 && b.directiveCoordination === "marked-ancillary" &&
        b.pendingActionOperator === "conjunction" : b.scopedProcedureLink && !b.outgoingScopedProcedureLink && b.localProcedureScope) &&
      b.originalCoordinationMarker?.coordination === "conjunction" &&
      b.originalCoordinationMarker?.sourceRange?.start === context.tokens[split].sourceStart &&
      !b.originalCoordinationMarker.implicit &&
      (terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1))) {
    const schema = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"], undefined, undefined, false);
    if (schema?.construction.operation !== "coordinate-actions") return;
    return repeatState(scalarConstraint(schema, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
      a.route, a.schedule, a.prn, a.cycle, a.clause, a.members + b.members,
      a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), a.repeatSlots! | RepeatFields.Peer);
  }
  // The completed Repeat keeps the Immediate above the authored OR.
  // Its signed peer cannot become the Repeat's dose or borrow its Site.
  if (a.repeatSlots && attachedSiteRepeat(a) && split !== undefined &&
      a.localSiteRepeatEnd === context.tokens[split - 1].sourceEnd &&
      b.kind === "scalar-unification" && b.independentSignedPeer &&
      b.originalCoordinationMarker?.sourceRange?.start === context.tokens[split].sourceStart &&
      b.directiveCoordination === "marked-target" && b.pendingActionOperator === "disjunction" &&
      b.members === 1 && b.signedNegative && !b.positionedWithholdTarget && !b.followUp &&
      (terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1))) {
    const schema = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"], undefined, undefined, false);
    if (schema?.construction.operation !== "coordinate-actions") return;
    return repeatState(scalarConstraint(schema, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
      a.route, a.schedule, a.prn, a.cycle, a.clause, a.members + b.members,
      a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), a.repeatSlots | RepeatFields.Peer);
  }
  // Preserve the original composite temporal daughter when its own
  // Manner closes it. The registered complement, not this port, selects
  // whether the complete Time belongs to the Repeat or an administration.
  const slots = a.repeatSlots ?? 0;
  // A closed local interval and its generic Need already belong to the
  // Repeat. Its separately authored named indication remains on that
  // Action; it cannot open the antecedent's PRN or introduce an Amount.
  if ((terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1)) &&
      a.kind === "scalar-unification" && !a.scopeOwner && !a.schedule && a.prn &&
      a.members === 1 && a.repeatIndication === "open" && dependentRepeat(slots) &&
      (slots & (RepeatFields.Cadence | RepeatFields.Need)) === (RepeatFields.Cadence | RepeatFields.Need) &&
      b.kind === "scalar-unification" && b.type === "prn-sign" && b.repeatIndication === "named" &&
      b.localAdjunctSlots === ProhibitionSlot.Need && !b.members && !b.schedule) {
    const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (selected?.construction.operation === "unify")
      return repeatState(scalarConstraint(selected, a.traits, false, false, true, false,
        a.clause, 1, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false), slots, a.wholeModalRepeatObject);
  }
  const localOrdinal = b.kind === "scalar-unification" && b.repeatOrdinalDuration &&
    b.repeatModifier === repeatCourseWindow && afterSentenceBoundary(context, rightEnd + 1);
  const leadingModalChoice = start === 0 && (slots & ~RepeatFields.Need) === bareModalAlternativeHead &&
    repeatChoiceLink(context, rightEnd);
  const leadingNonDoseNominal = start === 0 && slots === (RepeatFields.Head | RepeatFields.OpenAmount |
    RepeatFields.MeasuredObject | RepeatFields.ScalarNominal | RepeatFields.LeadingChoice) &&
    !(a.traits & SIGN_TRAIT_BITS.dose) && repeatChoiceLink(context, rightEnd);
  const mannerTime = b.kind === "scalar-unification" && b.type === "clause-sign" && b.schedule && b.prn &&
    !b.members && !b.directiveScope && (terminal || localOrdinal || leadingModalChoice || leadingNonDoseNominal || b.repeatModifier === RepeatFields.Cadence &&
      slots === (RepeatFields.Head | RepeatFields.Bare | RepeatFields.FollowingChoice) &&
      terminalRepeatCount(context, rightEnd)) ? b.repeatModifier ?? 0 : 0;
  const window = !!(mannerTime & RepeatFields.Origin) && !(mannerTime & ~repeatCourseWindow) &&
    (slots & (RepeatFields.Cadence | RepeatFields.Antecedent)) === (RepeatFields.Cadence | RepeatFields.Antecedent) &&
    slots & (RepeatFields.ScalarNominal | RepeatFields.OpenNominal);
  const bareTiming = (mannerTime === RepeatFields.Cadence || mannerTime === (RepeatFields.Cadence | RepeatFields.Course)) &&
    !!(slots & RepeatFields.Bare) && (leadingModalChoice || !!(slots & (RepeatFields.Antecedent | RepeatFields.FollowingChoice))) &&
    !(slots & (RepeatFields.Cadence | RepeatFields.Unscheduled));
  if ((window || bareTiming || leadingNonDoseNominal && mannerTime === RepeatFields.Cadence) &&
      !(slots & (repeatCourseWindow | RepeatFields.Need | RepeatFields.Marked))) {
    const schema = selectSchema(a.traits, b.traits, undefined, undefined, true);
    if (schema?.construction.operation !== "unify") return;
    const bound = repeatState(scalarConstraint(schema, a.traits, false, false, true, false,
      a.clause, 1, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
      (leadingNonDoseNominal ? slots & ~RepeatFields.OpenAmount : slots) | mannerTime | RepeatFields.Need);
    // Interior stopped programs already enter the Utterance through
    // their delimiter. Only a final unmarked member needs this receipt.
    return terminal && window && b.repeatOrdinalDuration
      ? withRepeatOrdinalDuration(bound, b.repeatOrdinalDuration) : bound;
  }
  if (a.repeatSlots === leadingNominalIntervalChoice && b.kind === "scalar-unification" &&
      b.repeatSlots === bareIntervalChoicePeer && start === 0) {
    const selected = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"], undefined, undefined, false);
    if (selected?.construction.operation === "coordinate-actions")
      return repeatState(scalarConstraint(selected, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
        false, false, false, false, a.clause, 2, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
        leadingNominalIntervalChoice | RepeatFields.Peer);
  }
  if (a.repeatSlots && b.kind === "scalar-unification" &&
      b.directiveCoordination === "marked-ancillary" && b.members === 1 &&
      (dependentRepeat(a.repeatSlots) || b.repeatAlternative && a.repeatSlots & RepeatFields.FollowingChoice &&
        a.repeatSlots & RepeatFields.Cadence && a.repeatSlots & RepeatFields.Need && !(a.repeatSlots & RepeatFields.Marked))) {
    const schema = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"], undefined, undefined, false);
    if (schema?.construction.operation !== "coordinate-actions") return;
    return repeatState(scalarConstraint(schema, (a.traits | b.traits) & ~SIGN_TRAIT_BITS.marked,
      false, false, a.prn, false, a.clause, 2, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
      a.repeatSlots | RepeatFields.Peer);
  }
  // Each adjunct spends a distinct slot. The original native join
  // owns the argument values and all alternative attachment orders.
  // A leading procedural Repeat can take its own cadence before OR
  // without borrowing an immediate antecedent from the other branch.
  const timedObjectChoice = a.kind === "scalar-unification" && a.proceduralRepeatObject &&
    (terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1));
  const choice = elapsedRepeatChoiceCadence(a, b, context, rightEnd) ||
    !!a.repeatSlots && !!(a.repeatSlots & (RepeatFields.LeadingChoice | RepeatFields.FollowingChoice)) &&
    b.procedureCadence === "operand" &&
    (a.repeatSlots & RepeatFields.FollowingChoice ? a.repeatSlots & RepeatFields.Need ||
      timedObjectChoice || pendingRepeatIndication(context, rightEnd) :
     !terminal && (!(a.repeatSlots & RepeatFields.Bare) && repeatChoiceLink(context, rightEnd) ||
       context.clinicalCache.conditionLookahead?.get(rightEnd)?.some(guard => repeatChoiceLink(context, guard.span.end))));
  // The original OR can take the same cadence and relative Time either
  // as successive daughters or as their registered scalar constituent.
  const localAlternative = context.clinicalCache.repeatDaughters?.procedureAlternatives?.has(rightEnd);
  const nominalCadence = RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.SelectedObject | RepeatFields.Cadence;
  const bareAntecedent = RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Bare;
  const localProcedureObject = (slots & ~RepeatFields.OpenNominal) === nominalCadence;
  const localBare = localAlternative && (slots & ~RepeatFields.Cadence) === bareAntecedent;
  const postCadenceElapsed = (slots === (measuredRepeatAntecedent | RepeatFields.Cadence) || localProcedureObject ||
    localBare && !!(slots & RepeatFields.Cadence)) &&
    b.kind === "scalar-unification" && (b.frontedElapsed || b.elapsedPoint) && localAlternative;
  // A provider's independently measured Repeat already owns its local
  // predicate. Selecting its last elapsed daughter cannot drop that scope
  // before the same administration receives a finite occurrence bound.
  const independentGuardedElapsed = a.kind === "guarded-scalar" &&
    slots === (RepeatFields.Head | RepeatFields.MeasuredObject | RepeatFields.Need) &&
    a.members === 1 && !!(a.traits & SIGN_TRAIT_BITS.dose) && !a.schedule &&
    b.kind === "scalar-unification" && (b.frontedElapsed || b.elapsedPoint) && !b.members && !b.prn;
  const modalCadence = terminal && !!a.wholeModalRepeatObject &&
    b.procedureCadence === "operand" && b.schedule && !b.members && !b.prn && !b.directiveScope;
  if (a.proceduralRepeatObject && b.proceduralElapsedComplement &&
      a.repeatSlots === (RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Cadence |
        RepeatFields.OpenNominal | RepeatFields.SelectedObject)) {
    const selected = selectSchema(a.traits, b.traits);
    if (selected?.construction.operation === "unify")
      return repeatState(scalarConstraint(selected, a.traits | b.traits, false, false, false, false,
        a.clause, 1, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false), a.repeatSlots | RepeatFields.Elapsed);
  }
  const fields = b.repeatModifier ?? (modalCadence ? RepeatFields.Cadence |
    ((b.localCalendarSlots ?? 0) & LocalProcedureCalendar.Course ? RepeatFields.Course : 0) :
      postCadenceElapsed || independentGuardedElapsed ? RepeatFields.Elapsed : choice ? RepeatFields.Cadence : RepeatFields.Timing);
  const compoundElapsed = fields === repeatCadenceAndOffset &&
    (slots === measuredRepeatAntecedent || localBare && !(slots & RepeatFields.Cadence)) &&
    b.type === "clause-sign" && !b.members && !b.prn && !b.directiveScope;
  // A limit and cadence together close the repeat. Do not admit a
  // partial schedule ahead of an unbound continuation.
  // With an explicit measured Object the interval belongs to the Repeat,
  // while the count can still limit the originating dose. Keep the two
  // attachments distinct instead of consuming the entire phrase as bare.
  const bareModifier = !!a.repeatSlots && (fields === RepeatFields.Cadence ||
    (!(a.repeatSlots & RepeatFields.MeasuredObject) || !(fields & RepeatFields.Count)) && boundedRepeatSchedule(fields) ||
    (fields === RepeatFields.Count || fields === RepeatFields.Course || fields === RepeatFields.PeriodLimit) && !(a.repeatSlots & repeatLimits) &&
    (!!(a.repeatSlots & RepeatFields.Cadence) || !terminal));
  // A selected Object may observe a local cadence without becoming an
  // Amount. Keep the pending ownership until its actual later receiver.
  // A bare original Repeat selects the whole authored cadence/calendar
  // before its own postposed Manner. Do not exchange those daughters.
  const bareLocalWindow = (slots & (RepeatFields.Bare | RepeatFields.Antecedent)) === (RepeatFields.Bare | RepeatFields.Antecedent) &&
    !(slots & (indicatedRepeatTiming | RepeatFields.Unscheduled | RepeatFields.Need)) &&
    (fields & (RepeatFields.Cadence | RepeatFields.Origin)) === (RepeatFields.Cadence | RepeatFields.Origin) &&
    !(fields & ~indicatedRepeatTiming) && pendingRepeatIndication(context, rightEnd);
  // With no selected nominal the original authored cadence is already
  // on this Repeat. Preserve its local onset while an exact Clock daughter
  // still precedes its indication. A raw clock cannot establish a new dose.
  const bareCadence = RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Bare | RepeatFields.Cadence;
  const bareOrigin = slots === bareCadence && fields === RepeatFields.Origin && localRepeatClock(context, rightEnd);
  const selectedClock = slots === (bareCadence | RepeatFields.Origin) && fields === RepeatFields.Event &&
    b.kind === "scalar-unification" && b.displacedClock === "point" && localRepeatClock(context, rightEnd - b.sourceWidth);
  const bareClock = selectedClock && b.kind === "scalar-unification" &&
    selectedClock.end === rightEnd && selectedClock.identity === b.localTimeIdentity;
  const nominalModifier = (!!(slots & RepeatFields.OpenNominal) || bareLocalWindow || bareOrigin || bareClock) &&
    !!fields && !(fields & ~(RepeatFields.Cadence | RepeatFields.Course | RepeatFields.Day | RepeatFields.Origin | RepeatFields.Event));
  const completeEvent = b.repeatModifier === RepeatFields.Event && !b.members &&
    (b.eventTail === "whole" || b.localProcedureActivity === "open");
  // This actual suffix closes the measured guard already admitted above.
  // It does not make a dependent Repeat's preceding Event executable.
  const needEvent = a.kind === "guarded-scalar" && a.measuredRepeatEvent?.continuation === "terminal" &&
    a.measuredRepeatEvent.range.end === end &&
    context.tokens[rightEnd - b.sourceWidth]?.sourceStart === a.measuredRepeatEvent.range.start;
  if (needEvent && completeEvent) {
    const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (selected?.construction.operation === "unify")
      return scheduledRepeatState(scalarConstraint(selected, a.traits | b.traits, false, true, true, false,
        a.clause, 1, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), context, rightEnd);
  }
  const measuredEvent = completeEvent && b.measuredRepeatEvent?.range.end === end && b.measuredRepeatEvent.continuation;
  const bareMeasuredEvent = measuredEvent === "indication" && a.repeatSlots !== undefined &&
    (a.repeatSlots & (RepeatFields.Bare | RepeatFields.Antecedent)) === (RepeatFields.Bare | RepeatFields.Antecedent);
  const pendingMeasuredEvent = a.kind === "scalar-unification" && a.pendingRepeatEvent;
  if (pendingMeasuredEvent && (!measuredEvent || a.pendingEnd !== end)) return;
  const initial = !!a.repeatSlots && initialBareRepeat(a.repeatSlots) &&
    (fields === RepeatFields.Cadence && pendingRepeatIndication(context, rightEnd) ||
     fields === RepeatFields.Count && a.repeatSlots & RepeatFields.Need && a.repeatSlots & RepeatFields.Cadence);
  // The original measured lexical Object can own its adjacent recurrence
  // without becoming an administered Amount. Its separate Dose reading is
  // still an alternative, and an affirmative predecessor keeps its port.
  const localNominalCadence = b.type === "schedule-sign" &&
    (a.repeatSlots === (RepeatFields.Head | RepeatFields.OpenAmount | RepeatFields.MeasuredObject | RepeatFields.ScalarNominal) &&
      fields === RepeatFields.Cadence || a.repeatSlots === localMeasuredRepeat() && fields === RepeatFields.Count &&
        start !== undefined && context.clinicalCache.repeatDaughters?.closedSignedFiniteStart === start &&
        (terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1)));
  if (a.repeatSlots && (repeatRecipient(a.repeatSlots, a.traits) || initial || localNominalCadence || modalCadence ||
      (choice || leadingModalChoice) && fields === RepeatFields.Cadence) &&
      (choice || (localBare || localProcedureObject) && postCadenceElapsed || localBare && compoundElapsed ||
        nominalModifier || bareMeasuredEvent || pendingMeasuredEvent || a.repeatSlots & RepeatFields.Event &&
        (fields === RepeatFields.Cadence || fields === (RepeatFields.Cadence | RepeatFields.Course)) ||
        a.repeatSlots & RepeatFields.ModalCadence && (fields === RepeatFields.Cadence ||
          modalCadence && fields === (RepeatFields.Cadence | RepeatFields.Course) ||
          a.repeatSlots & RepeatFields.Cadence && fields === RepeatFields.Count) ||
        a.repeatSlots & (RepeatFields.MeasuredObject | RepeatFields.Need | RepeatFields.ScalarNominal) ||
        a.repeatSlots & RepeatFields.Bare && bareModifier ||
        a.repeatSlots & RepeatFields.Elapsed && (fields === RepeatFields.Count || fields === RepeatFields.PeriodLimit)) &&
      !(a.repeatSlots & (RepeatFields.Marked | fields)) &&
      (completeEvent || b.schedule && (b.type === "schedule-sign" || compoundElapsed || modalCadence && b.type === "clause-sign" ||
        bareModifier && !!b.repeatModifier && !b.members && !b.directiveScope && !b.prn &&
          (b.type === "head-marker-phrase" || b.type === "clause-sign") ||
        nominalModifier && b.type === "clause-sign" &&
        !!b.repeatModifier && !b.members && !b.prn && !b.directiveScope))) {
    const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
    if (selected?.construction.operation !== "unify") return;
    // A following indication, continuation or recipient can still own the interval.
    // Only the complete clause can inherit an immediate predecessor's dose here.
    // Once the actual nominal has selected its cadence, its quantity
    // still belongs to that Object; it is no longer another Amount port.
    const closedCadence = fields & RepeatFields.Cadence && a.repeatSlots & (RepeatFields.ScalarNominal | RepeatFields.OpenNominal);
    const closedNominalEvent = measuredEvent && measuredEvent !== "indication" &&
      !!(a.repeatSlots & (RepeatFields.OpenNominal | RepeatFields.ScalarNominal | RepeatFields.MeasuredObject) || pendingMeasuredEvent);
    const slots = (a.repeatSlots & ~(closedCadence || closedNominalEvent ? RepeatFields.OpenAmount : 0)) | fields;
    const bare = RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Bare | RepeatFields.Cadence;
    // A separately offered final delimiter is outside the selected
    // interval. It cannot keep the actual bare Repeat's cadence open.
    const atSourceEnd = terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1);
    const closed = (atSourceEnd && slots === bare) || slots === (bare | RepeatFields.Count) ||
      slots === (bare | RepeatFields.Course) || slots === (bare | RepeatFields.PeriodLimit);
    const result = withRepeatIndication(repeatState(scalarConstraint(selected, a.traits | b.traits, false, false, a.prn, false,
      a.clause, 1, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
      closed ? slots | RepeatFields.ClosedInterval : slots, a.wholeModalRepeatObject),
      fields === RepeatFields.Cadence ? a.repeatIndication : undefined);
    return independentGuardedElapsed ? guardedScalarDescriptor(result) :
      a.proceduralRepeatObject && fields === RepeatFields.Cadence ? qualifiedProceduralRepeat(result) : result;
  }
  if (a.repeatSlots === RepeatFields.SelectAmount && b.kind === "guarded-scalar" &&
      b.measuredNeedCourse?.stage === "body" && a.repeatNominal && b.repeatNominal &&
      start !== undefined && context.clinicalCache.repeatDaughters?.immediateRepeatCourseStarts?.has(start) &&
      a.repeatNominal.start === b.repeatNominal.start && a.repeatNominal.end === b.repeatNominal.end &&
      (terminal || rightEnd + 1 === context.limit && afterSentenceBoundary(context, rightEnd + 1))) {
    const selected = selectSchema(a.traits, b.traits);
    if (selected?.construction.operation !== "unify") return;
    return measuredNeedCourse(guardedScalarDescriptor(scalarConstraint(selected, b.traits | a.traits, false,
      true, true, false, b.clause, 1, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false)),
      "headed", b.repeatNominal, b.measuredNeedCourse.course);
  }
  if (a.repeatSlots === RepeatFields.SelectAmount && b.kind === "scalar-unification" &&
      a.repeatNominal && b.repeatNominal && a.repeatNominal.start === b.repeatNominal.start &&
      a.repeatNominal.end === b.repeatNominal.end && b.schedule && !b.members) {
    if (b.measuredRepeatPosition === "positioned-amount") {
      const antecedent = dailyPositionAntecedent(context)?.end;
      if (antecedent === undefined || antecedent >= a.repeatNominal.start) return;
    }
    const selected = selectSchema(a.traits, b.traits);
    if (selected?.construction.operation !== "unify") return;
    const measured = context.clinicalCache.repeatDaughters?.explicitElapsedNominals?.get(a.repeatNominal.start);
    const choice = measured && measured.pointEnd === rightEnd && !terminal && b.repeatModifier === RepeatFields.Elapsed;
    return scheduledRepeatState(scalarConstraint(selected, a.traits | b.traits, false, true, false, false,
      a.clause, 1, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), context, rightEnd, !!choice);
  }
  if (a.repeatSlots === RepeatFields.SelectAmount && b.type === "dose-sign" && a.pendingEnd === end && !b.members)
    return repeatState(scalarConstraint("head-complement-phrase", a.traits | b.traits, false, false, false, false,
      a.clause, 1, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), RepeatFields.Measured);
  if (a.repeatSlots === RepeatFields.Measured && b.schedule &&
      (b.type === "schedule-sign" || !!b.repeatModifier && boundedRepeatSchedule(b.repeatModifier)))
    return scheduledRepeatState(scalarConstraint("clause-sign", a.traits | b.traits, false, true, false, false,
      a.clause, 1, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false), context, rightEnd);
  if (a.repeatSlots && a.repeatSlots & RepeatFields.Head && !(a.repeatSlots & (RepeatFields.Marked | RepeatFields.Need)) && b.type === "prn-sign" && b.prn) {
    const local = withRepeatIndication(repeatState(scalarConstraint("clause-sign", a.traits | b.traits, false, false, true, false,
      a.clause, 1, a.owned + b.owned, false, a.sourceWidth + b.sourceWidth, false),
      (a.repeatSlots & ~RepeatFields.OpenAmount) | RepeatFields.Need), b.repeatIndication);
    return a.localRepeatCourseEnd ? withLocalRepeatCourse(local, end) : local;
  }
  if (b.repeatSlots && (b.repeatSlots & RepeatFields.Marked || dependentRepeat(b.repeatSlots)) && !a.repeatSlots &&
      (b.repeatSlots & RepeatFields.Unscheduled
        ? unscheduledRepeatAnchor(a) && (a.prn ? b.repeatSlots & (RepeatFields.Cadence | RepeatFields.Elapsed) :
          b.repeatSlots & RepeatFields.Sequence && b.repeatSlots & RepeatFields.Need && b.repeatSlots & RepeatFields.Cadence)
        : a.immediate && a.traits & SIGN_TRAIT_BITS.dose && a.pendingEnd === undefined && a.members <= 1 ||
          markedModalObject && modalStandingRecipient(a))) {
    const sequence = !(b.repeatSlots & RepeatFields.Marked) || !!(b.repeatSlots & RepeatFields.Sequence);
    const coordinate = !!a.members && !sequence;
    const markedLeft = a.markedImmediate && !(b.repeatSlots & RepeatFields.Marked);
    const schema = coordinate ? selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"], undefined, undefined, false) :
      markedLeft
        ? selectSchema(a.traits | SIGN_TRAIT_BITS["marked-action"], b.traits, undefined, undefined, false) : undefined;
    if ((coordinate || markedLeft) &&
        schema?.construction.operation !== "coordinate-actions") return;
    const attached = repeatState(scalarConstraint(schema ?? "clause-sign",
      a.traits | b.traits, a.route, !!a.immediate || !!markedModalObject && a.schedule || a.prn && !!(b.repeatSlots & RepeatFields.Cadence), a.prn, false,
      a.clause, a.members + b.members, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false),
      RepeatFields.Attached | (b.repeatSlots & RepeatFields.Peer) | (sequence ? RepeatFields.Sequence : 0));
    const elapsed = a.immediate && !a.signedNegative && !a.directiveScope && b.repeatSlots & RepeatFields.Elapsed &&
      !(b.repeatSlots & (RepeatFields.Peer | RepeatFields.Need | repeatLimits))
      ? withAntecedentElapsedRepeat(attached, end) : attached;
    const local = a.immediate && b.repeatSlots & RepeatFields.Need && b.localRepeatCourseEnd !== undefined
      ? withLocalRepeatCourse(elapsed, b.localRepeatCourseEnd) : elapsed;
    const indexed = start && a.immediate && b.repeatOrdinalDuration && b.repeatSlots & RepeatFields.Need
      ? withRepeatOrdinalDuration(local, b.repeatOrdinalDuration) : local;
    const result = a.immediate && b.localSiteRepeatEnd !== undefined ? withLocalSiteRepeat(indexed, b.localSiteRepeatEnd) : indexed;
    if (a.immediate && b.cappedElapsedRepeat && sequence && !a.signedNegative && !a.directiveScope &&
        b.repeatSlots === (RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Elapsed |
          RepeatFields.Marked | RepeatFields.Sequence))
      return withCappedElapsedRepeat(result, b.cappedElapsedRepeat);
    // A separately measured command may follow the complete local Event.
    // Retain the endpoint of this exact Immediate + Event-bearing Repeat
    // without granting a new dose, cadence, or any interior boundary.
    if (a.immediate && a.scopeOwner && a.members === 1 && !a.prn && !a.signedNegative &&
        !a.directiveScope && !a.preparationBinding && b.members === 1 && !b.signedNegative &&
        (b.repeatSlots & ~RepeatFields.Marked) === (RepeatFields.Head | RepeatFields.Antecedent | RepeatFields.Event)) {
      const suffix = "|local-repeat-event:" + end;
      return { ...result, localRepeatEventEnd: end, key: result.key + suffix, countFreeKey: result.countFreeKey + suffix };
    }
    return result;
  }
}

/** The new preparation port is relevant only if the next registered
 * governor can take its local Activity. Its eventual lexical/constructed
 * nominal is still selected exclusively by the original Event operation. */
function localConsumptionCandidate(context: HpsgClauseContext, at: number): boolean {
  const heads = context.clinicalCache.eventDaughters?.words[at] ??
    eventConstituentLexicalRule().match(context, at);
  return heads.some(sign => {
    const syntax = sign.synsem.cont.eventSyntax;
    return syntax?.kind === "head" && syntax.heads.length === 1 &&
      (syntax.heads[0].relation === AdviceRelation.Before || syntax.heads[0].relation === AdviceRelation.After);
  });
}

export function localPreparationActivityOwner(sign: HpsgSign, context: HpsgClauseContext | undefined,
  existing?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  const { head, valence, cont } = sign.synsem, frame = valence.instructionActions?.[0];
  if (!frame || valence.instructionActions?.length !== 1 || frame.predicate.semanticClass !== "prepare" ||
      frame.polarity || frame.modality || frame.force !== AdviceForce.Sequence || head.schedule || valence.prn ||
      valence.site || valence.instructionCondition || cont.guard || cont.condition || cont.utterance ||
      !context || !frameActionDefinition(frame, context.options)?.procedural || !selectedDirectiveClosure(sign).closed ||
      frame.span.start !== sign.tokens[0].sourceStart || frame.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd)
    return;
  const final = frame.args.find(arg => (arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Substance) &&
    (arg.relation === AdviceRelation.In || arg.relation === AdviceRelation.With || arg.relation === AdviceRelation.Without) && arg.span?.end === frame.span.end);
  const dose = head.dose?.actionBinding;
  if (!final || head.dose && (!dose?.preparation || dose.administration || dose.frame !== frame)) return;
  if (!localConsumptionCandidate(context, sign.span.end)) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const scalar = existing ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false, cont.clauseKind,
    1, owned, true, sign.tokens.length, false);
  const key = scalar.key + "|prepared-local-activity";
  return { ...scalar, preparationActivity: "owner", key, countFreeKey: key };
}

/** The lexical frame can name its Time before its actual Event closes.
 * The prefix still owns only the Object, not those future Time tokens. */
function localPreparationMealOwner(sign: HpsgSign, options?: ParseOptions): ScalarUnificationConstraint | undefined {
  if (sign.type !== "instruction-sign" && sign.type !== "head-complement-phrase") return;
  const { head, valence, cont } = sign.synsem, action = valence.instructionActions?.[0];
  if (valence.instructionActions?.length !== 1 || action?.predicate.semanticClass !== "prepare" || action.args.length < 2) return;
  const directive = intrinsicActionDirective(action), object = action.args[0];
  const def = frameActionDefinition(action, options), edge = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
  if (!directive || !def?.procedural || def.argumentParser !== "object-amount-material" || def.definesDose ||
      def.primaryAdministrationHead || def.administrationMethod ||
      action.force !== AdviceForce.Sequence || action.polarity || action.modality || directive.dependent ||
      directive.activityForm === "nonfinite" || head.dose || head.method || head.schedule ||
      valence.prn || valence.site || valence.instructionCondition || cont.guard || cont.condition ||
      cont.coordinationMarker || cont.eventSelections?.length || object?.role !== AdviceArgumentRole.Object ||
      !object.span || object.quantity || object.relation || object.span.end !== edge ||
      sign.tokens[0]?.sourceStart !== action.span.start || action.span.end <= object.span.end) return;
  const meals = MEAL_TIMING_BY_RELATION.get("with");
  let identity = "", end = object.span.end;
  let vehicle: { identity: string; end: number } | undefined;
  for (let i = 1; i < action.args.length; i++) {
    const arg = action.args[i], event = argumentEventTiming(arg), range = arg.span;
    if (identity && i === action.args.length - 1 && range && end < range.start) {
      const material = preparationVehicleIdentity(arg);
      if (material) {
        vehicle = { identity: material, end: range.end };
        break;
      }
    }
    if (arg.role !== AdviceArgumentRole.Time || arg.relation !== AdviceRelation.With || arg.quantity ||
        !range || range.start < end || !event || !meals?.has(event)) return;
    identity += range.start + "/" + range.end + "/" + event + ";";
    end = range.end;
  }
  if (!identity || (vehicle?.end ?? end) !== action.span.end) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  return localPreparationMealPort(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, true, sign.tokens.length, false, undefined, end), "owner", identity, vehicle);
}

function localPreparationMealPort(value: ScalarUnificationConstraint,
  role: NonNullable<ScalarUnificationConstraint["localPreparationMeal"]>["role"], identity: string,
  vehicle?: { identity: string; end: number }): ScalarUnificationConstraint {
  const key = value.key + "|local-preparation-meal:" + role + ":" + identity +
    (vehicle ? "|vehicle:" + vehicle.identity : "");
  return { ...value, key, countFreeKey: key, localPreparationMeal: { role, identity, vehicle } };
}

/** Match the declared selected Material, not an adjacent text guess. */
function preparationVehicleIdentity(argument: AdviceArgument): string | undefined {
  const span = argument.span;
  if (!span || argument.role !== AdviceArgumentRole.Material || argument.relation !== AdviceRelation.In ||
      argument.quantity || !argument.normalized) return;
  return span.start + "/" + span.end + "/" + literalPortKey(argument.normalized);
}

function localPreparationVehicleOperand(sign: HpsgSign, value?: ScalarUnificationConstraint): ScalarUnificationConstraint | undefined {
  if (sign.type !== "event-complement-phrase" ||
      sign.synsem.cont.eventSelections?.[0]?.arguments?.[0]?.relation !== AdviceRelation.In) return;
  const event = closedInstructionEvent(sign), argument = event?.arguments?.[0];
  if (!event || !argument || event.daughters.length !== 1 || event.arguments?.length !== 1 ||
      event.daughters[0].argumentRelation !== AdviceRelation.In || event.daughters[0].quantity ||
      event.daughters[0].nominal.action || event.daughters[0].nominal.actionSynsem ||
      argument.span?.end !== event.source.end) return;
  const identity = preparationVehicleIdentity(argument);
  if (!identity) return;
  const operand = value ?? scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 0, scalarSourceOwned(sign)!, true, sign.tokens.length, false);
  const local = localPreparationMealPort(operand, "vehicle-operand", identity);
  if (value) return local;
  const key = local.key + "|event-only";
  return { ...local, key, countFreeKey: key,
    localPreparationMeal: { ...local.localPreparationMeal!, eventOnly: true } };
}

/** Only the complete With-Meal Event exposes this receipt, never a
 * partial meal word or a longer Material such as breakfast cereal. */
function localPreparationMealOperand(sign: HpsgSign, context: HpsgClauseContext | undefined,
  value: ScalarUnificationConstraint): ScalarUnificationConstraint {
  const { head, valence, cont } = sign.synsem, event = cont.eventSelections?.[0];
  if (!context || !head.schedule || value.members || !event || cont.eventSelections?.length !== 1) return value;
  const args = event.timing?.arguments, meals = MEAL_TIMING_BY_RELATION.get("with");
  if (!meals ||
      cont.eventSyntax?.kind !== "phrase" || cont.eventSyntax.selection !== event ||
      event.representation !== "schedule" || event.owner || event.administration || event.inheritedAdministration ||
      event.condition || event.initialActivity || valence.prn || head.dose || head.method ||
      !onlyProcedureFields(head.schedule, ["when", "eventAlternatives", "sourceRanges"]) ||
      event.source.start !== sign.tokens[0]?.sourceStart || event.source.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      args?.length !== 1 || args[0].role !== AdviceArgumentRole.Time || args[0].relation !== AdviceRelation.With ||
      args[0].quantity || args[0].span?.end !== event.source.end ||
      (event.kind === "complement" ? event.daughters.length !== 1 :
        event.kind !== "coordination" || event.coordination !== "disjunction" || event.daughters.length < 2)) return value;
  let identity = "";
  for (const daughter of event.daughters) {
    const nominal = daughter.nominal, timing = nominal.event?.timing;
    if (daughter.relation !== AdviceRelation.With || daughter.quantity || daughter.unresolved || daughter.recurring ||
        nominal.action || nominal.actionSynsem || nominal.kind !== "event" || !timing || !meals.has(timing)) return value;
    const first = context.tokens[nominal.start], last = context.tokens[nominal.end - 1];
    if (!first || !last || first.sourceStart < event.source.start || last.sourceEnd > event.source.end) return value;
    identity += first.sourceStart + "/" + last.sourceEnd + "/" + timing + ";";
  }
  return localPreparationMealPort(value, "operand", identity);
}

function independentActionInput(sign: HpsgSign, options: ParseOptions | undefined, context?: HpsgClauseContext): IndependentActionInput | undefined {
  // Only a leading opaque nominal can select the adjacent prohibition
  // as a condition. Interior nominals have no independent temporal head.
  if (sign.type === "event-complement-phrase" && sign.synsem.cont.eventSyntax?.kind === "phrase" &&
      sign.synsem.cont.eventSyntax.selection.representation === "condition") {
    const owned = scalarSourceOwned(sign);
    const predicate = owned === undefined ? undefined : activityPredicate(sign, owned);
    if (predicate) return predicate;
  }
  const pendingMeal = localPreparationMealOwner(sign, options);
  if (pendingMeal) return pendingMeal;
  const raw = scalarScopeConstraint(sign, options, context);
  const vehicle = !raw || raw.kind === "scalar-unification" ? localPreparationVehicleOperand(sign, raw) : undefined;
  const observed = vehicle ?? (raw?.kind === "scalar-unification" ? localPreparationMealOperand(sign, context, raw) : raw);
  const localPreparation = (!observed || observed.kind === "scalar-unification")
    ? localPreparationActivityOwner(sign, context, observed) : undefined;
  const scalar = localPreparation ?? observed;
  if (scalar?.kind === "scalar-unification" && (scalar.signedAlternative === "list-connector" ||
      scalar.signedAlternative === "connector" && sign.synsem.cont.coordinationMarker &&
      selectedSignedActionContinuations(context?.deps)?.markers.has(sign.synsem.cont.coordinationMarker))) return scalar;
  const preparation = preparedTransferConstraint(sign);
  if (preparation) {
    // A directly selected signed peer already has its actual governing
    // Action. Its dormant lexical withholding reading preserves that
    // original port; it cannot offer an independent prepared transfer
    // from the unsigned interior of that same governing Action.
    if (preparation.stage === "recipient" && scalar?.kind === "scalar-unification" &&
        scalar.signedAlternative === "action" && sign.synsem.valence.instructionWithholding?.[0]?.requiresNegation)
      return scalar;
    // A provider can bind the selected Amount directly to a Repeat.
    // Preserve its transfer reading alongside the elapsed successor.
    if (context && preparation.stage === "preparation" && preparation.continuable &&
        scalar?.kind === "scalar-unification") {
      const frame = sign.synsem.valence.instructionActions![0];
      // An elapsed Repeat owns its measured argument and delay. Select
      // that binding before a generic preparation with a final Duration.
      if (frame.predicate.semanticClass === "repeat" &&
          frame.args[0] === sign.synsem.head.dose?.actionBinding?.argument) {
        const adjacent = !!context.clinicalCache.immediateSuccessors?.has(sign.span.start);
        if (frame.args.length === 2 &&
            closedElapsedRepeat(frame, sign.tokens[sign.tokens.length - 1].sourceEnd))
          return sharedPreparedInput(preparation, repeatState(scalar,
            RepeatFields.Head | RepeatFields.Elapsed | (adjacent ? RepeatFields.Antecedent : 0)));
        if (frame.args.length === 1 && (!adjacent || !frame.modality))
          return sharedPreparedInput(preparation, repeatState(scalar,
            RepeatFields.Head | RepeatFields.MeasuredObject | (adjacent ? RepeatFields.Antecedent : 0)));
      }
      const input = sharedPreparedInput(preparation, scalar);
      const last = frame.args[frame.args.length - 1];
      const elapsed = last?.role === AdviceArgumentRole.Duration && !!last.quantity &&
        last.span?.end === frame.span.end && frame.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd;
      const amount = sign.synsem.head.dose?.actionBinding?.argument;
      const rinse = frame.predicate.lemma === "swish" && sign.synsem.head.dose?.unit === "mL" &&
        frame.args[0] === amount && (frame.args.length === 1 || elapsed && frame.args.length === 2);
      if (elapsed) {
        const key = input.key + "|duration";
        const measured = { ...input, measuredDuration: true as const, key, countFreeKey: key };
        return rinse ? originalOralRinseAmount(measured) : measured;
      }
      if (rinse) return originalOralRinseAmount(input);
    }
    return sharedPreparedInput(preparation, scalar);
  }
  const conjunction = preparedConjunctionConstraint(sign);
  if (conjunction) return sharedPreparedInput(conjunction, scalar);
  if (observed) return scalar;
  const boundary = predicateBoundaryConstraint(sign);
  if (boundary) return boundary;
  const preceding = context && sign.span.start > 0 &&
    resolveActionRelationSurface(normalizeTokenLower(context.tokens[sign.span.start - 1]));
  if (preceding === AdviceRelation.Before || preceding === AdviceRelation.After) {
    const materialNeed = completedMaterialNeed(sign);
    if (materialNeed) return materialNeed;
  }
  const source = independentActionConstraint(sign, options);
  if (source) return source;
  const anchor = selectedMaterialActivityAnchor(sign);
  if (anchor) return anchor;
  const local = selectedProcedureEventCadenceOwner(sign.synsem, true);
  if (local && local.span.start === sign.tokens[0]?.sourceStart &&
      local.span.end === sign.tokens[sign.tokens.length - 1]?.sourceEnd && selectedDirectiveClosure(sign).closed) {
    const owned = scalarSourceOwned(sign);
    if (owned !== undefined) return withSelectedProcedureEventCadence(procedureCadenceState(retainIndependentAdvice(
      withDirectiveCoordination(scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
        sign.synsem.cont.clauseKind, 1, owned, true, sign.tokens.length, false), "ancillary"), true), "bound"));
  }
  const marker = implicitThenConstraint(sign);
  if (marker) return marker;
  const marked = markedIndependentActionConstraint(sign);
  if (marked && marked.members >= 2 && marked.amountFree && marked.commandRole === BoundaryRole.Open &&
      marked.eventsInherited) return marked;
  // The unbound Procedure Action and Event retain their original sufficient
  // observations on this same shared declaration.
  return procedureEventInputConstraint(sign);
}

/** Observe a real Amount-bearing member through the same native Action
 * checks. This is a current shape predicate, not V9 admission or a rank
 * certificate: the Amount can own source outside the Action spans. */
export function measuredIndependentActionSource(sign: HpsgSign): boolean {
  return sign.type === "clause-sign" && independentActionSource(sign, "measured") === true;
}

function independentActionSource(sign: HpsgSign, form: "source" | "marked"): IndependentActionConstraint | undefined;
function independentActionSource(sign: HpsgSign, form: "measured"): boolean | undefined;
function independentActionSource(
  sign: HpsgSign, form: "source" | "marked" | "measured"
): IndependentActionConstraint | boolean | undefined {
  const { head, valence: v, cont: c, nonlocal } = sign.synsem;
  const leading = form === "marked", measured = form === "measured";
  if (measured && (!head.dose?.unit || head.dose.value === undefined && !head.dose.range ||
      !onlyProcedureFields(head.dose, ["unit", "value", "range", "comparator"]) ||
      v.temporal && !onlyProcedureFields(v.temporal, ["doseRanges"]))) return;
  if (sign.fs.type !== sign.type || !sign.fs.features.SYNSEM || !sign.tokens.length || c.clauseKind !== "administration" ||
      !onlyProcedureFields(head, measured ? ["dose"] : []) ||
      !onlyProcedureFields(v, measured
        ? ["site", "instructions", "instructionActions", "instructionDirectives", "instructionCoordinations", "temporal"]
        : ["site", "instructions", "instructionActions", "instructionDirectives", "instructionCoordinations"]) ||
      !onlyProcedureFields(c, measured
        ? ["clauseKind", "eventSelections", "instructionRelations", "administrationTechnique"]
        : ["clauseKind", "eventSelections", "coordinationMarker", "instructionRelationMarkers", "administrationTechnique"]) ||
      nonlocal && !onlyProcedureFields(nonlocal, []) || sign.selectedScheduleDaughters?.length ||
      sign.ownedScheduleDaughterStart !== undefined || sign.choiceClockStops?.length || sign.prohibitedAlternative || sign.warnings?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      sign.tokens.length !== sign.consumedTokenIndices.length) return;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.span.start + i) return;
  const actions = v.instructionActions, events = c.eventSelections, directives = v.instructionDirectives;
  if (!actions?.length || events?.length !== actions.length || directives?.length !== actions.length ||
      v.instructions?.length !== actions.length) return;
  const closure = selectedDirectiveClosure(sign);
  if (!closure.closed || closure.heads.length !== directives.length ||
      hasOpenInstructionDirective(sign.synsem) || hasDirectiveGovernor(actions)) return;
  const occurrences = selectedActionOccurrences(actions);
  const low = sign.tokens[0].sourceStart, high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  let amountFree = true, preparation = true;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i], event = events[i], directive = directives[i];
    const origin = selectedActionOrigin(action);
    if (action.predicate.semanticClass !== "prepare" && action.predicate.semanticClass !== "prepare_device") preparation = false;
    let bareCleansing = action.predicate.semanticClass === "cleanse";
    for (const argument of action.args) {
      // Object/Theme can supply a medication antecedent to a different
      // Action. Such groups still need their material-reference interface.
      if (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) return;
      if (argument.role === AdviceArgumentRole.Amount) amountFree = false;
      if (argument.role === AdviceArgumentRole.Site ||
          argument.role === AdviceArgumentRole.Amount && argument.quantity) bareCleansing = false;
    }
    // A bare cleansing Action can extend an earlier treatment Site's
    // preparationHeads. Its interface remains open to that constructor.
    if (bareCleansing) return;
    if (action.force !== AdviceForce.Sequence || action.polarity || action.modality || !action.args.length ||
        intrinsicActionDirective(action)?.terminalMethodManner ||
        action.span.start < low || action.span.end > high || action.span.start >= action.span.end ||
        origin.span.start < action.span.start || origin.span.end > action.span.end ||
        i && actions[i - 1].span.end > action.span.start ||
        event.owner !== action || event.representation !== "instruction" ||
        event.daughters.length !== 1 ||
        !event.daughters[0].nominal.actionSynsem && !closedActionEventRow(action, event, v.instructions![i]) ||
        event.condition || event.timing ||
        event.source.start < action.span.start || event.source.end > action.span.end ||
        event.instruction !== v.instructions[i] || directive.frame !== action ||
        directive.dependent || directive.complementRelation || directive.pendingCalendar || directive.safetyScopeTarget ||
        directive.independentRightBoundary || !onlyProcedureFields(directive, ["frame", "head"]) ||
        directive.head.start !== action.span.start || directive.head.end <= directive.head.start ||
        directive.head.end > action.span.end) return;
  }
  // Every row retains its own native occurrence witness. Framed rows
  // keep their local Action source; unframed Event rows use the exact
  // source already discharged on this selected owner.
  for (let i = 0; i < v.instructions!.length; i++) {
    const row = v.instructions![i], owner = actions[i];
    if (!row.frames?.length) {
      if (!closedActionEventRow(owner, events[i], row)) return;
      continue;
    }
    for (const frame of row.frames) {
      const origin = selectedActionOrigin(frame);
      if (occurrences.current(frame) || frame.span.start >= frame.span.end ||
          origin.span.start >= origin.span.end ||
          frame.span.start < owner.span.start || frame.span.end > owner.span.end ||
          origin.span.start < owner.span.start || origin.span.end > owner.span.end) return;
    }
  }
  const links = v.instructionCoordinations ?? [];
  if (links.length !== actions.length - 1) return;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (link.implicit || link.coordination !== "conjunction" ||
        occurrences.current(link.left) !== actions[i] || occurrences.current(link.right) !== actions[i + 1] ||
        link.sourceRange.start < actions[i].span.end || link.sourceRange.end > actions[i + 1].span.start) return;
  }
  const marker = c.coordinationMarker, tails = c.instructionRelationMarkers;
  if (measured) {
    if (marker || tails?.length) return;
  } else if (leading) {
    if (marker || tails?.length !== 1 || !tails[0].implicit || tails[0].kind !== AdviceRelation.Then ||
        tails[0].sourceRange.start < low || tails[0].sourceRange.end > actions[0].span.start) return;
  } else {
    if (marker && (marker.implicit || marker.coordination !== "conjunction" || !marker.sourceRange ||
        marker.sourceRange.start < low || marker.sourceRange.end > actions[0].span.start)) return;
    if (tails?.length && (tails.length !== 1 || !tails[0].implicit || tails[0].kind !== AdviceRelation.Then ||
        tails[0].sourceRange.start < actions[actions.length - 1].span.end || tails[0].sourceRange.end > high)) return;
  }
  const site = v.site;
  if (site && (!site.actionOwner || !occurrences.current(site.actionOwner) || site.attachmentClass !== "procedure" ||
      !site.range || site.coordination || site.administrationOwner || site.destination || site.restrictions?.length ||
      site.distributive || site.administrationTargetCount || site.lateralComplement || site.lateralComplementRequired)) return;
  // A receiver reads the stored Site owner as well as its current Action.
  // Its selected complement must be local before that source slot is closed.
  if (site) {
    const owner = occurrences.current(site.actionOwner!)!;
    if (site.range!.start >= site.range!.end || site.range!.start < owner.span.start ||
        site.range!.end > owner.span.end || site.preparationHeads?.length ||
        scopeSelectedSite(site, actions, undefined, undefined) !== site) return;
    for (const argument of site.actionOwner!.args)
      if (argument.span && (argument.span.start < low || argument.span.end > high)) return;
  }
  if (measured) {
    // The native scope discharges one leading marker from the scalar Dose
    // endpoint to this actual first Action. Observe that closed local edge;
    // never erase it or admit arbitrary inherited relations as V9 content.
    const relations = c.instructionRelations, doses = v.temporal?.doseRanges;
    if (actions.length < 2 || !amountFree || relations?.length !== 1 || !doses?.length) return;
    const relation = relations[0], first = actions[0], origin = selectedActionOrigin(first);
    if (relation.kind !== AdviceRelation.Then || !relation.implicit ||
        !onlyProcedureFields(relation, ["kind", "from", "to", "sourceRange", "implicit"]) ||
        relation.from.administration !== true || !onlyProcedureFields(relation.from, ["sourceRange", "administration"]) ||
        relation.to.action !== first || !onlyProcedureFields(relation.to, ["sourceRange", "action"]) ||
        relation.to.sourceRange.start !== origin.span.start || relation.to.sourceRange.end !== origin.span.end ||
        relation.to.sourceRange.start >= relation.to.sourceRange.end ||
        relation.sourceRange.start >= relation.sourceRange.end ||
        relation.from.sourceRange.end > relation.sourceRange.start ||
        relation.sourceRange.end > relation.to.sourceRange.start) return;
    let ownsFrom = false;
    for (const dose of doses) {
      if (dose.start < low || dose.start >= dose.end || dose.end > relation.sourceRange.start) return;
      if (dose.start === relation.from.sourceRange.start && dose.end === relation.from.sourceRange.end) ownsFrom = true;
    }
    return ownsFrom;
  }
  const owned = sourceLength(ownedClinicalSourceRanges(sign), sign.tokens);
  const actionSource = sourceLength(actions.map(action => action.span), sign.tokens);
  // Site alternatives cannot change source rank after their complete
  // Action/Event already owns exactly the same authored local material.
  if (owned !== actionSource) return;
  const technique = independentActionTechnique(sign.synsem);
  if (!technique) return;
  return actionConstraint(sign.type, actions.length, !!site, !!marker, !leading && !!tails?.length, c.clauseKind, owned, amountFree, preparation,
    !!site?.treatmentLocus, technique, commandRole(sign, false), inheritedOrderedEvents(actions, events), !!durationProcedure(sign.synsem), !!site && groundedProcedureSite(sign.synsem, site));
}

/** The original head-adjunct operation has two different native inputs.
 * These states describe source obligations, not replacement semantic Signs. */
export interface ProcedureActionConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-action";
  readonly scopeTraits: number;
  readonly sourceWidth: number;
  readonly members: 1;
  readonly features: 2;
  readonly owned: number;
  readonly preparation: boolean;
  readonly technique: IndependentActionTechnique;
  readonly commandRole: BoundaryRole;
  readonly durationProcedure: boolean;
}

export interface ProcedureEventConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-event";
  readonly members: 0;
  readonly features: 2;
  readonly owned: number;
}

export type ProcedureEventInputConstraint = ProcedureActionConstraint | ProcedureEventConstraint;

function completeProcedureOccurrence(sign: HpsgSign): boolean {
  if (sign.fs.type !== sign.type || !sign.fs.features.SYNSEM || !sign.tokens.length ||
      sign.synsem.cont.clauseKind !== "administration" ||
      !onlyProcedureFields(sign.synsem.head, []) ||
      sign.synsem.nonlocal && !onlyProcedureFields(sign.synsem.nonlocal, []) ||
      sign.selectedScheduleDaughters?.length || sign.ownedScheduleDaughterStart !== undefined ||
      sign.choiceClockStops?.length || sign.prohibitedAlternative || sign.warnings?.length ||
      sign.siteTokenIndices?.length || sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.consumedTokenIndices.length !== sign.tokens.length) return false;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.span.start + i)
      return false;
  return true;
}

/** Observe one actual closed, positive native Action occurrence. The
 * original duration Action/Event producer and the argumentless sequence
 * leaf share these source and closure predicates, but keep distinct argument
 * obligations and producing roles. No row, Event or semantic head is supplied. */
export function closedProcedureActionObservation(sign: HpsgSign, argumentShape: "duration" | "empty" | "closed-arguments" | "selected-step",
  context?: HpsgClauseContext, localNominal?: AdviceFrame):
  (Pick<ProcedureActionConstraint, "features" | "owned" | "technique"> & { countedDevice?: true }) | undefined {
  const { valence: v, cont: c } = sign.synsem;
  if ((sign.type !== "instruction-sign" && !(localNominal && sign.type === "clause-sign")) || !completeProcedureOccurrence(sign) ||
      !onlyProcedureFields(v, ["instructionActions", "instructionDirectives"]) ||
      !onlyProcedureFields(c, ["clauseKind"]) ||
      v.instructionActions?.length !== 1 || v.instructionDirectives?.length !== 1) return;
  const action = v.instructionActions[0], directive = v.instructionDirectives[0];
  const low = sign.tokens[0].sourceStart, high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const origin = selectedActionOrigin(action);
  if (action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
      argumentShape !== "closed-arguments" && action.predicate.semanticClass === "cleanse" ||
      action.predicate.semanticClass === "repeat" ||
      (argumentShape === "duration" && !action.args.length || argumentShape === "empty" && action.args.length !== 0) ||
      intrinsicActionDirective(action)?.terminalMethodManner ||
      action.span.start !== low || action.span.end !== high || low >= high ||
      origin.span.start < low || origin.span.end > high ||
      directive.frame !== action || !onlyProcedureFields(directive, ["frame", "head"]) ||
      directive.head.start !== low || directive.head.end <= low || directive.head.end > high ||
      hasOpenInstructionDirective(sign.synsem) || hasDirectiveGovernor(v.instructionActions)) return;
  if (argumentShape === "selected-step") {
    if (!context) return;
    const arg = action.args[0];
    if (action.args.length !== 1 || !arg?.normalized || !arg.span || arg.span.end !== action.span.end ||
        arg.quantity || arg.medicationReferenceI18n || arg.administrationSiteReference ||
        !(arg.role === AdviceArgumentRole.Destination && arg.relation === AdviceRelation.Into ||
          arg.role === AdviceArgumentRole.Result && !arg.relation)) return;
    const def = frameActionDefinition(action, context.options);
    if (!def?.procedural || def.primaryAdministrationHead) return;
  }
  // A preparation provider may select a counted local argument without
  // claiming that quantity as a medication Amount. Expose the original
  // procedural boundary; the dosage head remains absent on this leaf.
  const definition = argumentShape === "closed-arguments" && context && frameActionDefinition(action, context.options);
  const localDeviceAmount = definition && definition.semanticClass === "prepare_device" &&
    definition.procedural && definition.acceptsAmount && !definition.definesDose && !definition.primaryAdministrationHead;
  let counted = false;
  let resultTarget: TextRange | undefined;
  for (const argument of action.args) {
    if (!argument.span || argument.span.start < low || argument.span.end > high ||
        argument.span.start >= argument.span.end) return;
    if (argumentShape === "selected-step") continue;
    if (argumentShape === "closed-arguments") {
      if (localDeviceAmount && argument.role === AdviceArgumentRole.Amount && argument.quantity?.unit && !counted) {
        counted = true;
        continue;
      }
      if (localNominal === action && (ownsProcedureIndication(action, argument) ||
          isCadenceArgument(argument) || isIndicatedRepeatEvent(argument) ||
          argument.role === AdviceArgumentRole.Object && argument.relation &&
          !argument.quantity && !argument.medicationReferenceI18n && !argument.administrationSiteReference)) continue;
      // Read local measured and nominal complements, not a reference
      // whose actual antecedent may lie in the other sequence member.
      if (argument.role === AdviceArgumentRole.Object && context) {
        const definition = frameActionDefinition(action, context.options);
        const amount = context.clinicalCache.lexicalAmountEnd?.get(argument.span.start);
        if (definition?.procedural && !definition.primaryAdministrationHead &&
            !argument.relation && !argument.medicationReferenceI18n && !argument.administrationSiteReference &&
            !argument.quantity && (amount === undefined || amount > argument.span.end)) {
          resultTarget = argument.span;
          continue;
        }
      }
      // A native result predicate of an already selected local nominal
      // is part of this Action, not a Time or a pending external argument.
      if (argument.role === AdviceArgumentRole.Result && resultTarget &&
          resultTarget.end <= argument.span.start && argument.normalized && !argument.relation &&
          !argument.medicationReferenceI18n && !argument.administrationSiteReference && !argument.quantity) continue;
      // This closed Manner completes the already declared, unlocated
      // cleansing continuation of a selected Site. A preparation's Manner
      // belongs to its original measured-advice or prepared-use receiver.
      if (action.args.length === 1 && argument.role === AdviceArgumentRole.Manner &&
          unlocatedCleansingAction(action) && !argument.quantity && !argument.relation && (argument.conceptId || argument.coding?.code) &&
          argument.span.start >= directive.head.end && argument.span.end === action.span.end) continue;
      if (argument.role === AdviceArgumentRole.Container || argument.role === AdviceArgumentRole.Site)
        resultTarget = argument.span;
      if (argument.role !== AdviceArgumentRole.Container && argument.role !== AdviceArgumentRole.Site &&
          argument.role !== AdviceArgumentRole.Material && argument.role !== AdviceArgumentRole.Substance &&
          (argument.role !== AdviceArgumentRole.Duration || !argument.quantity)) return;
    } else if (argument.role !== AdviceArgumentRole.Duration || !argument.quantity) return;
  }
  const closure = selectedDirectiveClosure(sign);
  if (!closure.closed || closure.heads.length !== 1) return;
  const technique = independentActionTechnique(sign.synsem);
  if (!technique) return;
  const owned = sourceLength(ownedClinicalSourceRanges(sign), sign.tokens);
  // Bound lexical complements can be real owned arguments without counting
  // toward clinical source rank (for example a preparation vessel). Keep
  // their exact original score rather than treating the Action hull as rank.
  if (argumentShape !== "closed-arguments" && argumentShape !== "selected-step" && owned !== sourceLength([action.span], sign.tokens)) return;
  return { features: 2, owned, technique, countedDevice: counted ? true : undefined };
}

/** The existing Action/opaque-Event declaration still requires a nonempty
 * Duration argument. A zero-argument native procedure does not acquire its
 * role or its output prediction merely by sharing the closed leaf checks. */
export function procedureActionConstraint(sign: HpsgSign): ProcedureActionConstraint | undefined {
  const observed = closedProcedureActionObservation(sign, "duration");
  if (!observed) return;
  const { features, owned, technique } = observed;
  const action = sign.synsem.valence.instructionActions![0];
  const preparation = action.predicate.semanticClass === "prepare" || action.predicate.semanticClass === "prepare_device";
  const boundary = commandRole(sign, false), duration = !!durationProcedure(sign.synsem);
  // Keep the original closed head's scope port alongside its Event port.
  const scopeTraits = signTraits(sign), sourceWidth = sign.tokens.length;
  const key = ["procedure-action", owned, Number(preparation), technique.key, boundary, Number(duration), scopeTraits, sourceWidth].join("|");
  return { kind: "procedure-action", members: 1, features, owned, preparation, technique, commandRole: boundary,
    durationProcedure: duration, scopeTraits, sourceWidth, key, countFreeKey: key };
}

/** The row and Event must be the same actual native occurrence. An equal
 * row from another lexical witness is not an interchangeable daughter. */
export function procedureEventConstraint(sign: HpsgSign): ProcedureEventConstraint | undefined {
  const { valence: v, cont: c } = sign.synsem;
  if (sign.type !== "event-complement-phrase" || !completeProcedureOccurrence(sign) ||
      !onlyProcedureFields(v, ["instructions"]) ||
      !onlyProcedureFields(c, ["clauseKind", "eventSyntax", "eventSelections"]) ||
      v.instructions?.length !== 1 || c.eventSelections?.length !== 1 || c.eventSyntax?.kind !== "phrase") return;
  const event = c.eventSelections[0], row = v.instructions[0];
  const low = sign.tokens[0].sourceStart, high = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (c.eventSyntax.selection !== event || event.kind !== "complement" || event.owner ||
      !onlyProcedureFields(event, ["kind", "start", "end", "daughters", "source", "sourceText", "representation", "arguments", "instruction"]) ||
      event.start !== sign.span.start || event.end !== sign.span.end || event.source.start !== low || event.source.end !== high ||
      event.representation !== "instruction" || event.instruction !== row || !opaqueWorkflowArgument(event) ||
      row.frames?.length || row.i18n || row.attachment !== "administration") return;
  const daughter = event.daughters[0], nominal = daughter.nominal, argument = event.arguments![0];
  if ((daughter.relation !== AdviceRelation.Before && daughter.relation !== AdviceRelation.After) ||
      daughter.quantity || daughter.timing ||
      !onlyProcedureFields(nominal, ["kind", "start", "end", "lead", "specificity", "adjuncts"]) ||
      argument.quantity || !argument.span || argument.span.start !== low || argument.span.end !== high) return;
  const span = instructionOccurrenceSpan(row);
  if (!span || span.start !== low || span.end !== high) return;
  const owned = sourceLength(ownedClinicalSourceRanges(sign), sign.tokens);
  if (owned !== sourceLength([event.source], sign.tokens)) return;
  const key = "procedure-event|" + owned;
  return { kind: "procedure-event", members: 0, features: 2, owned, key, countFreeKey: key };
}

export function procedureEventInputConstraint(sign: HpsgSign): ProcedureEventInputConstraint | undefined {
  return procedureActionConstraint(sign) ?? procedureEventConstraint(sign);
}

/** One actual Action and one source-located row: no Action/Event list is
 * enumerated by this pure interface equation. The original binder owns D. */
export function composeProcedureEventConstraint(left: HpsgActiveConstraint, right: HpsgActiveConstraint):
  IndependentActionConstraint | undefined {
  const a = left as ProcedureEventInputConstraint, b = right as ProcedureEventInputConstraint;
  if (a.kind !== "procedure-action" || b.kind !== "procedure-event") return;
  return actionConstraint("head-adjunct-phrase", 1, false, false, false, "administration",
    a.owned + b.owned, true, a.preparation, false, a.technique, a.commandRole, true, a.durationProcedure);
}

/** A registered directive following the original predicate can own it.
 * A comma-separated predicate cannot close back onto the preceding dose
 * over an overt consequent boundary. Use the same declared action and
 * consequent-prefix readers as the predicate grammar. */
export function indicationSelectsConsequent(context: HpsgClauseContext, boundary: HpsgSign): boolean {
  return !!predicateBoundaryConstraint(boundary)?.localDelimiter && hasSelectedConsequent(context, boundary.span.end);
}

function hasSelectedConsequent(context: HpsgClauseContext, end: number): boolean {
  const tokens = context.tokens, edge = tokens[end];
  if (!edge || end >= context.limit) return false;
  const link = normalizeTokenLower(edge);
  const boundary = edge.original === "," || ACTION_SEQUENCE_MARKERS.has(link);
  const head = end + Number(boundary);
  const next = tokens[head];
  if (!next || head >= context.limit) return false;
  const match = actionMatchAt(tokens, head, context.options);
  if (!match || actionDirectiveLicenseAt(tokens, head) === false) return false;
  const prefix = selectedConsequentPrefixAt(tokens, head, tokens[end - 1].sourceEnd, context.options);
  return boundary && prefix.start <= end || !!framesStartingAt(context, next.sourceStart).length;
}

/** The same finite Action may be nominated as the grammatical Activity of
 * an earlier governor. A material argument closes its local valence; it does
 * not itself give that embedded occurrence an independent directive scope. */
function independentActivityAnchor(context: HpsgClauseContext, start: number, split: number): boolean {
  const nomination = context.clinicalCache.activityNomineeAt?.get(start);
  if (nomination?.candidate?.span.end !== split ||
      !context.clinicalCache.localProcedureArguments?.get(nomination.head.span.start)) return true;
  return directiveSurfaceLicensed(context.tokens, start, at => conditionalDirectiveBoundaryAt(context, at));
}

/** Existing native factor declaration. compose receives only open
 * constraints. Realization still invokes the registered ordinary rule on
 * its selected actual daughter edge; it never constructs from this key. */
// MUST_REMOVE_BEFORE_033_MERGE: Principal/Semantic own completing the
// native Action/Event source induction for this sufficient interface. The
// technique contradiction49199 is corrected by the shared native operation.
/** A local counted device preparation already contributes its sequence
 * role. Expose the procedure's existing temporal adjunct port separately,
 * so its own Activity cannot become a dose or replace another Action. */
function countedDeviceActivityAnchor(context: HpsgClauseContext, sign: HpsgSign): ScalarUnificationConstraint | undefined {
  if (sign.synsem.valence.instructionActions?.[0]?.predicate.semanticClass !== "prepare_device") return;
  const original = closedProcedureActionObservation(sign, "closed-arguments", context);
  if (!original?.countedDevice) return;
  const value = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    sign.synsem.cont.clauseKind, 1, original.owned, true, sign.tokens.length, false);
  const key = value.key + "|counted-device-activity-anchor";
  return { ...value, localProcedureAnchor: true, key, countFreeKey: key };
}

/** Only the original undosed procedure with its complete registered
 * Object can accept this additional local directional Activity. */
function selectedObjectActivityOwner(sign: HpsgSign, options?: ParseOptions): ScalarUnificationConstraint | undefined {
  const { head, valence, cont } = sign.synsem, action = valence.instructionActions?.[0];
  const directive = action && intrinsicActionDirective(action), object = action?.args[0];
  if (sign.type !== "instruction-sign" || sign.construction || !action || action.force !== AdviceForce.Sequence ||
      action.polarity || action.modality || action.args.length !== 1 || valence.instructionActions?.length !== 1 ||
      !directive || directive.dependent || directive.activityForm === "nonfinite" || !object?.span ||
      object.role !== AdviceArgumentRole.Object || object.relation || object.quantity ||
      (!object.conceptId && !object.coding?.code) || object.span.end !== action.span.end ||
      action.span.start !== sign.tokens[0]?.sourceStart || action.span.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      head.method || head.dose || head.schedule || valence.site || valence.prn || valence.instructionCondition ||
      cont.coordinationMarker || cont.guard || cont.condition || !selectedDirectiveClosure(sign).closed) return;
  const definition = frameActionDefinition(action, options);
  if (!definition?.procedural || definition.primaryAdministrationHead || definition.administrationMethod ||
      definition.definesDose || definition.acceptsAmount || selectedActionDoseArgument(action)) return;
  const owned = scalarSourceOwned(sign);
  if (owned === undefined) return;
  const value = scalarConstraint(sign.type, signTraits(sign), false, false, false, false,
    cont.clauseKind, 1, owned, true, sign.tokens.length, false);
  const key = value.key + "|local-object-activity-owner";
  return { ...value, localProcedureAnchor: true, key, countFreeKey: key };
}

export function independentActionProduction(): HpsgRestrictedProduction<HpsgClauseContext> {
  const input = (context: HpsgClauseContext, sign: HpsgSign): IndependentActionInput | undefined => {
    let value = independentActionInput(sign, context.options, context) ?? procedureMethodInputConstraint(context, sign) ??
      signedMeasuredCalendarOperand(sign) ?? mannerBeforeActivity(sign, context);
    if (value?.kind === "scalar-unification" && value.members === 1 && value.pendingEnd !== undefined &&
        context.options?.instructionActionMap && context.clinicalCache.immediateSuccessors?.has(sign.span.start)) {
      const binding = measuredRepeatBinding(sign.synsem), arg = binding?.argument;
      const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
      if (binding && !binding.frame.modality && frameActionDefinition(binding.frame, context.options)?.definesDose &&
          arg?.role === AdviceArgumentRole.Amount && arg.span?.end === end &&
          context.clinicalCache.lexicalAmountEnd?.get(arg.span.start) === end && end < value.pendingEnd)
        value = providerRepeatPosition(value, value.pendingEnd);
    }
    // An unowned Event can also fill a recurrence adjunct when its original
    // producer is a procedure Activity. Preserve that independent port.
    if (value?.kind === "scalar-unification" && context.clinicalCache.immediateSuccessors &&
        !value.members && !value.prn && !value.repeatModifier &&
        (value.eventTail === "whole" || value.localProcedureActivity === "open") &&
        sign.synsem.cont.eventSelections?.length === 1 && fullUnownedEventTail(sign, context)) {
      const event = sign.synsem.cont.eventSelections[0];
      const continuation = unownedQuantifiedDirectionalEvent(event) && measuredRepeatEventContinuation(context, sign.span.end);
      const modifier = withRepeatModifier(value, RepeatFields.Event);
      if (continuation) return withMeasuredRepeatEvent(modifier, event.source, continuation);
      const position = repeatEventPosition(event);
      return position && dailyPositionAntecedent(context) !== undefined
        ? measuredRepeatPosition(modifier, position) : modifier;
    }
    if (value?.kind === "scalar-unification") {
      const sequence = siteOnlySequenceReceipt(context, value, sign.span.start, sign.span.end);
      if (sequence) return { ...value, procedureSequence: sequence };
    }
    if (value?.kind === "implicit-then-marker") {
      const sequence = procedureSequenceMarkerConstraint(sign);
      const width = scalarSourceOwned(sign);
      if (sequence || width !== undefined) {
        const key = value.key + (sequence ? "|" + sequence.key : "");
        return { ...value, sequence, key, countFreeKey: key,
          calendarBoundary: width === undefined ? undefined : {
            kind: "predicate-boundary", key, traits: signTraits(sign), sourceWidth: sign.tokens.length,
            owned: width, members: 0, features: 0
          } };
      }
    }
    // Preserve every existing native producer choice. Only a still
    // unclassified actual leaf can enter the separate sequence-only ingress.
    if (!value) {
      const marker = procedureSequenceMarkerConstraint(sign);
      if (marker) {
        const owned = !marker.implicit && marker.relation === AdviceRelation.Then ? scalarSourceOwned(sign) : undefined;
        if (owned === undefined) return marker;
        // The sparse marker stores no scalar ownership. Publish its other
        // existing interface from the very same lexical Sign.
        const scalar = scalarConstraint(sign.type, marker.traits, false, false, false, false, sign.synsem.cont.clauseKind,
          0, owned, false, sign.tokens.length, false);
        const key = marker.key + "|" + scalar.key;
        return { ...marker, scalar, key, countFreeKey: key };
      }
      const sequence = procedureSequenceConstraint(context, sign);
      const preparation = localPreparationActivityOwner(sign, context);
      if (!sequence) return repeatActionSource(sign, context) ?? selectedProcedureStep(context, sign) ?? preparation;
      const singleton = sequence.members === 1 && !sequence.markerSide && !sequence.events;
      const activity = singleton && countedDeviceActivityAnchor(context, sign);
      const nominal = singleton && !activity && independentNominalOperand(sign, context.options, context, true);
      const local = activity || nominal && nominal.procedureCadence === "owner" && nominal;
      const object = singleton && selectedObjectActivityOwner(sign, context.options) || undefined;
      if (!local && !preparation && !object) return sequence;
      const key = sequence.key + (local ? "|" + local.key : "") + (preparation ? "|" + preparation.key : "") +
        (object ? "|" + object.key : "");
      return { ...sequence, localNeed: local || undefined, localPreparationActivity: preparation,
        localObjectActivity: object, key, countFreeKey: key };
    }
    if (value.kind === "procedure-action") {
      const sequence = procedureSequenceConstraint(context, sign);
      if (sequence) {
        const key = value.key + "|" + sequence.key;
        return { ...value, sequence, key, countFreeKey: key };
      }
    }
    return value;
  };
  function repeatRoles(state: ScalarUnificationConstraint | GuardedScalarConstraint, slots: number) {
    return {
      left: (attachedIndicatedCourse(state) ? ScheduledDirectiveRecipient : 0) |
        (attachedSiteRepeat(state) || attachedElapsedRepeat(state) ? DirectiveConjunctLeft |
          (state.cappedElapsedRepeat ? RepeatModifier : 0) : 0) || (state.pendingMeasuredNeedChoice ? RepeatModifier :
        slots === RepeatFields.SelectAmount || slots === standaloneElapsedNominal || slots === RepeatFields.Measured ||
        slots & RepeatFields.Head && !(slots & RepeatFields.Marked) ? RepeatModifier | DirectiveConjunctLeft : 0),
      right: !(slots & RepeatFields.Head) ? 0 : slots & RepeatFields.Marked
            ? RepeatAnchor | (slots === bareIntervalChoicePeer ? DirectiveConjunctLeft : 0) |
              (completeModalObjectRepeat(state, slots) || closedWarningSequel(state) ||
                state.kind === "scalar-unification" && state.proceduralRepeatAmount === "marked" ? ScheduledDirectiveRecipient : 0)
            : RepeatMarker | (closedWarningSequel(state) ? ScheduledDirectiveRecipient : 0) |
              (elapsedRepeatPeer(state) || slots === (RepeatFields.Head | RepeatFields.Bare) ? DirectiveMarkerFromRight : 0) |
              (dependentRepeat(slots) ? RepeatAnchor : 0) |
              (state.kind === "scalar-unification" && repeatPredicateReceiver(slots, true, state.traits) ? RepeatPredicateRole : 0)
    };
  }
  return {
    nativeConstraintEdges: () => true,
    daughterRoles(active) {
      const state = active as IndependentActionInput;
      if (state.kind === "scalar-unification" && state.localMaterialNeed === "closed")
        return { left: 0, right: 0 };
      if (state.kind === "scalar-unification" && (state.localPreparationMeal?.role === "owner" ||
          state.localPreparationMeal?.role === "vehicle-owner"))
        return { left: LocalProcedureActivityRole, right: 0 };
      if (state.kind === "scalar-unification" && state.localPreparationMeal?.eventOnly)
        return { left: 0, right: LocalProcedureActivityRole };
      if (state.kind === "scalar-unification" && state.measuredProcedureStep === "operand")
        return { left: 0, right: MeasuredSuccessor };
      const sparse = sequenceRoles(sequenceInput(state));
      if (state.kind === "procedure-sequence-marker" && state.relation === AdviceRelation.Then)
        return { left: sparse.left | RepeatMarker | (state.implicit ? LocalMeasureDelimiter : state.scalar ? DirectiveMarkerFromLeft : 0),
          right: sparse.right | (state.implicit ? LocalMeasureDelimiter : LocalSiteCoordinationRole | PredicateBoundaryRole) };
      if (state.kind === "procedure-sequence" && terminalRinseStep(state))
        return { left: 0, right: sparse.right | PreparedTransferRole };
      if (state.kind === "procedure-sequence" && independentProcedureBoundary(state))
        return state.markerSide === "leading" ? { left: sparse.left, right: sparse.right | MeasuredSuccessor } :
          { left: sparse.left | (state.localNeed ? SignedTimeScopeRole | NativeScopeRole | LocalProcedureActivityRole : 0) | MeasuredSuccessor, right: sparse.right | (state.localNeed ? NativeScopeRole : 0) };
      if (state.kind === "procedure-sequence" && state.members === 1 && !state.markerSide && !state.events)
        return { left: sparse.left | (state.localNeed ? SignedTimeScopeRole | LocalProcedureActivityRole : 0) |
            (state.localPreparationActivity || state.localObjectActivity ? LocalProcedureActivityRole : 0) |
            (state.localNeed || completedProcedureScope(state) ? NativeScopeRole : 0) | 32,
          right: sparse.right | (state.localNeed || completedProcedureScope(state) ? NativeScopeRole : 0) |
            (unlocatedCleansingSequence(state) || completedProcedureScope(state) ? LocalSiteCoordinationRole : 0) |
            (bareSpitTerminal(state) ? MeasuredSuccessor : 0) };
      if (state.kind === "procedure-sequence" && completedProcedureScope(state))
        return { left: sparse.left, right: sparse.right | NativeScopeRole };
      if (state.kind === "procedure-sequence" || state.kind === "procedure-sequence-marker") return sparse;
      if (state.kind === "procedure-method") return { left: 128, right: 0 };
      if (state.kind === "procedure-material") return { left: 0, right: 128 };
      if (state.kind === "procedure-atom")
        return { left: sparse.left | (!state.nonfinite && state.sequence ? LocalProcedureActivityRole : 0), right: sparse.right };
      if (state.kind === "procedure-action") return { left: 16 | sparse.left |
          (localDurationCadenceOwner(state) ? 32 : 0),
        right: sparse.right | 64 | (unlocatedCleansingSequence(state.sequence) ? LocalSiteCoordinationRole : 0) };
      if (state.kind === "procedure-event") return { left: 0, right: 16 };
      if (state.kind === "predicate-boundary") {
        const scalarRole = state.scalar && scalarScopeReceivingRoles(state.scalar).scalarUnification ? 32 : 0;
        return { left: RepeatMarker | HoldBoundary | sparse.left | (state.localDelimiter ? PredicateBoundaryRole : 0) |
          (state.sequence?.implicit ? LocalMeasureDelimiter : 0) | scalarRole | (actionOperator(state) ? DirectiveMarkerFromRight : 0),
          right: PredicateBoundaryRole | sparse.right | (state.sequence?.implicit ? LocalMeasureDelimiter : 0) |
            (actionOperator(state) ? DirectiveMarkerFromLeft : 0) };
      }
      const input = scalarInput(state), receiving = input && scalarScopeReceivingRoles(input);
      const scalar = (receiving?.scalarUnification ? 32 : 0) |
        (receiving?.scopePredicate || receiving?.scopeTarget || receiving?.timedNeedTarget ||
          state.kind === "scalar-unification" && state.applicationProduct?.state === "bound" && state.schedule
          ? NativeScopeRole : 0);
      if (state.kind === "scope-predicate") {
        if (state.type === "event-complement-phrase") return { left: LocalProcedureActivityRole, right: 0 };
        if (state.indicationCoordination === "marked") return { left: 0, right: scalar };
        if (state.leadingDelimiter && state.clinical) return { left: 0, right: RepeatModifier };
        return { left: scalar | RepeatPredicateRole | (!state.marked ? PredicateBoundaryRole : 0),
          right: state.leadingDelimiter ? scalar | RepeatModifier : state.marked ? 0 : scalar | RepeatModifier |
            (state.structuredCondition === "complete" && state.localPredicate ? PredicateBoundaryRole : 0) |
            (!state.clinical ? PredicateBoundaryRole | PreparedNeedRole |
              (!state.indicationCoordination ? DirectiveMarkerFromRight : 0) : 0) };
      }
      if (state.kind === "scalar-unification" || state.kind === "guarded-scalar") {
        if (state.measuredNeedCourse?.stage === "headed") return { left: 0, right: 0 };
        if (state.kind === "scalar-unification" && state.priorDurationCadence)
          return state.priorDurationCadence === "local"
            ? { left: DirectiveMarkerFromLeft, right: 0 } : { left: DirectiveConjunctRight | 32, right: 0 };
        if (state.kind === "guarded-scalar" && state.localProcedureScope && state.sequencedDirective === "explicit")
          return { left: 0, right: DirectiveConjunctLeft };
        if (isDetachedInstructionRole(state.closedInstructionAdjunct))
          return { left: 0, right: scalar | (state.type !== "head-marker-phrase" ? LocalMeasureDelimiter : 0) };
        if (state.closedInstructionAdjunct === "prohibition")
          return { left: scalar | (state.type === "instruction-sign" ? LocalMeasureDelimiter : 0), right: scalar };
        if (state.objectClockRecipient === "marked") return { left: DirectiveConjunctRight, right: 0 };
        if (state.pendingSignedResult) return { left: 32, right: 0 };
        const governedOperand = state.governedActivity?.stage === "operand" ? GovernedActivityRole : 0;
        if (governedOperand && !state.closedInstructionAdjunct) return { left: 0, right: governedOperand };
        if (state.signedAlternative === "governor") return { left: signedMarkerRoles(state) | LocalProcedureActivityRole,
          right: state.calendarHold === "direct-target" ? ScheduledDirectiveRecipient : 0 };
        if (state.signedAlternative === "marked") return { left: SignedAlternativePeerRole, right: 0 };
        if (state.signedAlternative === "list-connector") return { left: SignedAlternativePeerRole, right: 0 };
        if (state.signedAlternative === "right-marked") return { left: 0, right: SignedAlternativeMarkerRole };
        if (state.localProcedureAnchor && !state.localProcedureActivity) return {
          left: LocalProcedureActivityRole | (state.procedureCadence === "owner" || state.localMaterialNeed === "open" ? SignedTimeScopeRole : 0) | (state.independentAdvice ? DirectiveMarkerFromLeft | DirectiveConjunctLeft : 0),
          right: (receiving?.scopeTarget ? 64 : 0) | (state.independentAdvice ? DirectiveMarkerFromRight | DirectiveConjunctRight : 0) };
        if (state.kind === "scalar-unification" && state.localArgument?.mode === "attached" &&
            state.localArgument.followingProductActivity)
          return { left: LocalProcedureActivityRole | 32, right: 0 };
        if (state.kind === "scalar-unification" && state.localArgument?.activity) {
          if (state.localArgument.mode === "attached") return { left: LocalProcedureActivityRole, right: 0 };
          return state.localArgument.mode === "required" ? { left: 32, right: 0 } : { left: 0, right: 32 };
        }
        if (state.kind === "scalar-unification" && state.nestedAdministration?.selectedManner)
          return { left: 0, right: 0 };
        if (state.procedurePeriod === "open") return { left: 32, right: 0 };
        if (state.preparedContinuation === "marked") return { left: 0, right: PreparedTransferRole };
        if (state.elapsedPoint) return { left: 0, right: RepeatModifier };
        if (state.elapsedDemand) return { left: RepeatModifier, right: 0 };
        if (state.repeatSlots) return repeatRoles(state, state.repeatSlots);
        if (state.scopedProcedureLink) return { left: state.outgoingScopedProcedureLink ? 0 : DirectiveMarkerFromRight,
          right: DirectiveConjunctLeft | (!state.outgoingScopedProcedureLink ? 32 : 0) };
        if (state.kind === "guarded-scalar" && state.localProcedureScope && state.sequencedDirective === "trailing")
          return { left: MeasuredSuccessor, right: 0 };
        if (state.kind === "guarded-scalar" && state.localProcedureScope)
          return { left: (procedureSequenceHead(state) ? SequenceMarker : 0) | scalar | DirectiveConjunctLeft | DirectiveMarkerFromLeft | (state.procedureCadence || state.signedNeedTime ? SignedTimeScopeRole : 0) |
            (receivesTimedProcedureActivity(state) ? LocalProcedureActivityRole : 0),
            right: (nestedWithholdingTarget(state) ? NativeScopeRole : 0) | scalar | DirectiveMarkerFromLeft | DirectiveMarkerFromRight };
        if (state.treatmentInterruption) {
          const pause = state.treatmentInterruption.state;
          return pause === "condition-only" ? { left: NativeScopeRole, right: 0 } :
            { left: 0, right: pause === "local" ? RepeatMarker | NativeScopeRole :
              pause !== "bound" ? ScheduledDirectiveRecipient : 0 };
        }
        if (state.calendarHold === "fronted") return { left: NativeScopeRole, right: HoldBoundary };
        if (state.calendarDay === "delimited") return { left: SignedTimeScopeRole, right: 0 };
        if (state.calendarHold === "targeted") return { left: SignedTimeScopeRole, right: HoldBoundary };
        if (state.calendarHold === "dated") return { left: scalar | ScheduledDirectiveRecipient, right: 0 };
        if (state.calendarHold === "direct-target" && state.signedAlternative !== "closed-action") return { left: 0, right: ScheduledDirectiveRecipient };
        if (state.calendarHold === "conditioned" || state.calendarHold === "unmarked") return { left: 0, right: 0 };
        if (state.calendarHold === "marked") return { left: SignedTimeScopeRole, right: 0 };
        if (state.calendarHold === "selected") return { left: 0, right: state.calendarSiteReference ? 0 : ScheduledDirectiveRecipient };
        if (state.calendarHold === "attached" || state.calendarHold === "direct-attached") return { left: 0, right: 0 };
        // An open Time selects its Event. A measured prohibition can instead
        // bind a schedule to its own signed Action.
        // Bare guarded and measured operands never enter that join.
        const pendingTime = state.directiveScope === "target" && (state.pendingEnd !== undefined || state.measuredProhibition ||
          state.signedAlternative === "closed-action" && (state.procedureCadence === "bound" ||
            !!((state.localAdjunctSlots ?? 0) & ProhibitionSlot.Cadence) &&
            !!(signedLocalAdjunctsOpen(state) & (ProhibitionSlot.Time | ProhibitionSlot.Day))));
        const marked = state.directiveCoordination === "marked-ancillary" || state.directiveCoordination === "marked-target";
        const plain = !marked && (state.kind === "scalar-unification" &&
            (signedConjunct(state) || state.ownsProcedureActivities || state.localProcedureActivity === "bound") ||
          state.directiveCoordination === "ancillary" || state.directiveCoordination === "coordinated" &&
          state.independentAdvice && !state.directiveScope);
        // A signed Action can receive a clock without surrendering its
        // existing Activity, scope and coordination roles.
        const signedClock = state.displacedClock === "signed-recipient" ? SignedTimeScopeRole : 0;
        if (state.displacedClock === "delimited-point") return { left: SignedTimeScopeRole, right: 0 };
        if (state.displacedClock === "delimited") return { left: scalar | SignedTimeScopeRole, right: 0 };
        const openAdjuncts = signedLocalAdjunctsOpen(state);
        const signedRoute = openAdjuncts & ProhibitionSlot.Route ? SignedRouteRole : 0;
        // Route incidence must not open Time/Need on unrelated signed groups.
        // Their existing roles remain unchanged unless that Route was selected.
        const signedAfterRoute = !!((state.localAdjunctSlots ?? 0) & ProhibitionSlot.Route) &&
          !!(openAdjuncts & (ProhibitionSlot.Time | ProhibitionSlot.Need));
        const activityGovernor = governedActivityReceiver(state, !!pendingGovernedActivity(state));
        const guardedSequel = guardedSequenceAdvice(state);
        const forwards = state.kind === "scalar-unification" && state.frontedLocalActivity ? LocalProcedureActivityRole : 0;
        const receivesFronted = state.kind === "scalar-unification" &&
          (receivesFrontedLocalActivity(state) || receivesActivityCondition(state)) ? LocalProcedureActivityRole : 0;
        const onsite = state.localSiteCoordination === "marked-successor" ? MeasuredSuccessor :
          state.localSiteCoordination || state.kind === "scalar-unification" && state.ownsProcedureActivities && !marked ||
          state.selectedProcedureSite === "closed" && state.siteBoundary?.cleansing &&
          state.pendingProcedureAdjunctEnd === undefined && !state.schedule && !state.prn ? LocalSiteCoordinationRole : 0;
        const indicatedLead = state.kind === "scalar-unification" && state.type === "prn-sign" && state.prn && !state.members &&
          !(state.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.marker)) ? LocalSiteCoordinationRole : 0;
        // An unheaded typed Schedule can be the original head of a local
        // marker construction. The consequent still selects the marked adjunct.
        const temporalHead = state.kind === "scalar-unification" && state.schedule && !state.members &&
          !state.directiveScope && state.type === "schedule-sign" &&
          !(state.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"] | SIGN_TRAIT_BITS.marked));
        // The fronted Event has a local delimiter port, not a free-standing
        // predicate or an overt coordinator that can select another Amount.
        const eventDelimiter = state.kind === "scalar-unification" && state.frontedDoseDelimiter && !state.members &&
          !state.directiveScope && !(state.traits & SIGN_TRAIT_BITS.marked);
        const appointment = state.sequencedDirective === "trailing" ? MeasuredSuccessor : timedFollowUp(state) ? MeasuredSuccessor |
          (state.traits & SIGN_TRAIT_BITS.marked ? 0 : SequenceMarker) : procedureSequenceHead(state) ? SequenceMarker :
          closedSignedSequencePeer(state) ? UnprovedLeftSequence : 0;
        // A marked independent Action admits a scalar host on its left;
        // a measured host already advertises ordinary scalar unification.
        const markedAdvice = state.directiveCoordination === "marked-ancillary" && (state.independentAdvice || state.followUp);
        const qualitativePort = !state.qualitativeDoseInstruction ? 0 :
          markedQualitativeSequence(state) || markedQualitativeConjunct(state) ? MeasuredSuccessor :
          state.traits & SIGN_TRAIT_BITS.marked ? 0 : LocalMeasureDelimiter;
        return { left: forwards | signedClock | (closedPostposedProhibition(state) ? ScheduledDirectiveRecipient : 0) | (guardedCalendarRecipient(state) ? DirectiveConjunctLeft : 0) | (measuredCalendarRecipient(state) ? ScheduledDirectiveRecipient | SequenceMarker : 0) |
            (state.measuredProcedureStep === "activity" || independentMeasuredRecipient(state) ? MeasuredSuccessor : 0) | (state.signedAlternative === "connector" ? DirectiveMarkerFromRight : 0) | (temporalHead || state.calendarDay === "governed" ? PredicateBoundaryRole : 0) | (eventDelimiter ? LocalMeasureDelimiter : 0) | (state.materialValence ? 128 : 0) | onsite | appointment | indicatedLead | (state.displacedClock === "argument" ? PredicateBoundaryRole : state.displacedClock === "point" ? PredicateBoundaryRole | SignedTimeScopeRole : 0) |
            (receiving?.preparedNeedTarget ? PreparedNeedRole : 0) |
            (state.kind === "scalar-unification" ? signedMarkerRoles(state) : 0) |
            (independentScopeOperand(state) ? DirectiveConjunctLeft : 0) |
            (state.kind === "guarded-scalar" && state.closedPostposedAdvice ? ScheduledDirectiveRecipient : 0) |
            (activityGovernor ? GovernedActivityRole : 0) |
            (state.kind === "scalar-unification" && state.postposedLocalProcedureScopeTarget ? NativeScopeRole : 0) | scalar | sparse.left | (state.administrationMeasure === "local" ? LocalMeasureDelimiter : 0) | (state.localProcedureAnchor || state.preparationActivity === "owner" || receivesTimedProcedureActivity(state) || receivesSignedProcedureActivity(state) || state.localNominalWarning ? LocalProcedureActivityRole : 0) | (state.repeatAlternative && !state.members ? DirectiveMarkerFromRight : 0) | (state.immediate && state.traits & SIGN_TRAIT_BITS.dose || unscheduledRepeatAnchor(state) ? RepeatAnchor : 0) | ((state.members === 1 || !state.members && state.scopeOwner) && state.schedule && state.traits & SIGN_TRAIT_BITS.dose ? ScheduledDirectiveRecipient : 0) | (state.kind === "scalar-unification" && frontedWeekdayDaughter(state) || pendingTime || state.procedureCadence === "owner" || state.procedureCadence === "indicated" || state.procedureCadence === "bound" && (state.independentAdvice || state.followUp) || signedAfterRoute ? SignedTimeScopeRole : 0) | signedRoute |
            (plain ? DirectiveMarkerFromLeft | DirectiveConjunctLeft : marked ? DirectiveConjunctRight : 0),
          right: governedOperand | receivesFronted | qualitativePort | signedClock | (state.weekdayExclusion === "bare" ? PredicateBoundaryRole : 0) | (state.postposedMedicationAdvice === "bound" ? 32 : 0) | (nestedWithholdingTarget(state) ? NativeScopeRole : 0) | (guardedMeasuredAlternative(state) ? DirectiveMarkerFromRight : 0) |
            (state.signedAlternative === "connector" ? DirectiveMarkerFromLeft : 0) | (state.positionedWithholdTarget && !state.measuredWithholdTarget ||
              state.kind === "scalar-unification" && (admissibleFrontedCalendarAction(state) || openWeekdayAction(state)) ? SignedTimeScopeRole : 0) | (state.selectedProcedureEventCadence || state.authoredProcedureWindow || markedSafetyOperand(state) || guardedSequel ? SequenceMarker : 0) | (state.sequencedDirective && state.sequencedDirective !== "trailing" ? ScheduledDirectiveRecipient | RepeatModifier : 0) | (markedAdvice ? 32 : 0) | scalar | sparse.right | (state.kind === "guarded-scalar" && state.terminalStandaloneWarning || closedSignedConsequent(state) || closedWarningSequel(state) || guardedSequel || state.calendarHold === "direct-target" ? ScheduledDirectiveRecipient : 0) | (state.kind === "scalar-unification" && (receivesSharedSignedClock(state) || receivesProhibitionModifier(state) &&
            !((state.measuredProhibition ?? 0) & ProhibitionSlot.Time)) ? SignedTimeScopeRole : 0) | (independentMeasuredRecipient(state) || locatedBareMeasuredRecipient(state) ? MeasuredSuccessor : 0) | (state.administrationMeasure === "local" || boundProcedureAdvice(state) ||
            state.briefPhysicalRetention && state.type === "instruction-sign" ? LocalMeasureDelimiter : 0) | (state.signedAlternative === "connector" ? SignedAlternativeMarkerRole :
            state.kind === "scalar-unification" && signedAlternativePeer(state) ? SignedAlternativePeerRole : 0) |
            (state.localProcedureActivity === "open" || state.kind === "scalar-unification" &&
              (openMeasuredEvent(state) || state.localPreparationMeal?.role === "operand" ||
                state.localPreparationMeal?.role === "vehicle-operand") ? LocalProcedureActivityRole : 0) | (state.selectedProcedureSite === "closed" ? DirectiveMarkerFromRight : 0) | (state.type === "prn-sign" || state.type === "dose-sign" || state.type === "schedule-sign" || state.repeatModifier || state.repeatNominal && state.measuredNeedCourse?.stage !== "need" ? RepeatModifier : 0) | (plain ? DirectiveMarkerFromRight | DirectiveConjunctRight : marked ? DirectiveConjunctLeft :
              state.kind === "scalar-unification" && (positiveAdministrationRecipient(state) || finiteSiteConjunct(state)) ? DirectiveConjunctRight : 0) |
            (!state.members && state.localAdjunctSlots === ProhibitionSlot.Route ? SignedRouteRole : 0) |
            (!state.members && (state.relativeTime || state.prn && state.type === "prn-sign" || state.schedule &&
            (state.type === "schedule-sign" || state.type === "clause-sign" || state.type === "head-marker-phrase" || state.traits & SIGN_TRAIT_BITS["event-adjunct"])) ? SignedTimeScopeRole : 0) };
      }
      if (state.kind === "conjunction-marker")
        return { left: RepeatMarker | scalar | DirectiveMarkerFromRight,
          right: PreparedTransferRole | scalar | DirectiveMarkerFromLeft | LocalSiteCoordinationRole };
      if (state.kind === "prepared-transfer") {
        const repeat = state.scalar?.kind === "scalar-unification" && state.scalar.repeatSlots
          ? repeatRoles(state.scalar, state.scalar.repeatSlots) : undefined;
        return {
          left: (repeat?.left ?? 0) | (state.stage === "preparation" ? PreparedTransferRole : state.stage === "marked" ? MeasuredSuccessor : 0) | scalar |
            (state.scalar?.kind === "scalar-unification" && state.scalar.preparationActivity === "owner" ? LocalProcedureActivityRole : 0),
          right: (repeat?.right ?? 0) | (state.stage === "recipient" ? MeasuredSuccessor : 0) | scalar |
            (state.scalar?.kind === "scalar-unification" && signedAlternativePeer(state.scalar) ? SignedAlternativePeerRole : 0)
        };
      }
      if (state.kind === "implicit-then-marker") return { left: 2 | sparse.left | (state.calendarBoundary ? HoldBoundary : 0) |
        (state.sequence ? LocalMeasureDelimiter | RepeatMarker : 0),
        right: sparse.right | (state.sequence?.implicit ? LocalMeasureDelimiter : 0) |
          (state.sentencePeriod ? PredicateBoundaryRole : 0) };
      if (state.kind === "marked-independent-actions") return { left: 0, right: 0 };
      const marked = !state.incoming && !state.terminal && state.members >= 2 && state.amountFree &&
        state.commandRole === BoundaryRole.Open && state.eventsInherited;
      return { left: (!state.incoming && !state.terminal ? 1 : 0) |
          (state.activityAnchor ? LocalProcedureActivityRole : 0),
        right: (state.incoming ? 1 : 0) | (marked ? 2 : 0) |
          (state.preparation && state.activityAnchor ? PredicateBoundaryRole | PreparedTransferRole : 0) };
    },
    ranking: {
      memberFeatures(context, signs, retain) {
        const tokens = context.tokens;
        const width = tokens.length ? tokens[tokens.length - 1].sourceEnd - tokens[0].sourceStart : 0;
        // The current scalar union has at most 2*T+9 features. A real
        // Action occupies a nonempty disjoint integer source range, so
        // its native input has at most 2*width+2 features. Constructed
        // nodes retain their exact original featureBound below.
        const maximum = Math.max(2 * tokens.length + 9, 2 * width + 2);
        let eligible = 0;
        for (const sign of signs) if (input(context, sign) !== undefined) {
          eligible++;
          if (!retain) return maximum;
        }
        if (!retain) return undefined;
        const bound = eligible ? maximum : undefined;
        const source = {
          get bound() { return eligible ? maximum : undefined; },
          publish(previous: HpsgSign | undefined, next: HpsgSign | undefined): void {
            if (previous === next) return;
            if (previous && input(context, previous) !== undefined) eligible--;
            if (next && input(context, next) !== undefined) eligible++;
          }
        };
        retain(from => {
          if (source.bound !== bound) return false;
          if (bound !== undefined) return true;
          for (let index = from; index < signs.length; index++)
            if (input(context, signs[index]) !== undefined) return false;
          return true;
        }, source);
        return bound;
      },
      sameMemberRankInput(prior, next, context) {
        return (input(context, prior) !== undefined) === (input(context, next) !== undefined);
      },
      memberCount: active => (active as IndependentActionInput).members,
      featureBound: active => (active as IndependentActionInput).features,
      ownedSourceBound: active => (active as IndependentActionInput).owned,
      scoreIncrement: 1,
      // This is a lower bound: consuming a preparation also adds its original
      // preparation-use proof. Exact native ranking reads the retained history.
      evidenceIncrement: 1
    },
    classify(context, sign) { return input(context, sign); },
    compose(context, left, right, start, _split, end, packed) {
      const a = left as IndependentActionInput, b = right as IndependentActionInput;
      // An opaque predicate has no adjunct reading. A known temporal
      // nominal retains both readings until the right head selects one.
      if (a.kind === "scope-predicate" && a.type === "event-complement-phrase")
        return b.kind === "scalar-unification" ? composeScopePredicateConstraint(a, b) : undefined;
      if (a.kind === "guarded-scalar" && a.signedNeedTime &&
          b.kind === "scalar-unification" && b.proceduralElapsedComplement &&
          !b.members && !b.prn && !b.directiveScope) {
        const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.operation !== "unify") return;
        const value = scalarConstraint(selected, a.traits, a.route, false, false, false,
          a.clause, a.members, a.owned + b.owned, true, end - start, false,
          undefined, undefined, a.directiveScope, true);
        const local = retainLocalProcedureScope(retainIndependentAdvice(value, true));
        return guardedScalarDescriptor(local);
      }
      // Only the closed original liquid action can receive this neutral
      // authored prep. The actual selected Action and Amount are checked
      // by the native source reducer before either reading is published.
      if (!start && (end === context.limit || end + 1 === context.limit && afterSentenceBoundary(context, end + 1)) &&
          a.kind === "procedure-sequence" && a.members === 1 &&
          !a.markerSide && a.neutral && a.technique.first === "swish" &&
          a.first.actionEnd === a.first.headEnd && b.kind === "scalar-unification" &&
          b.type === "head-marker-phrase" && b.scopeCoordination === "leading" &&
          independentMeasuredRecipient(b) && !b.signedNegative) {
        const schema = selectSchema(a.traits, b.traits | SIGN_TRAIT_BITS["marked-action"]);
        if (schema?.construction.operation === "coordinate-actions") {
          const traits = b.traits & ~(SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["marked-action"]);
          const closed = scalarConstraint(schema, traits, b.route, b.schedule, b.prn, b.cycle,
            b.clause, 2, a.owned + b.owned, true, end - start, false);
          const key = closed.key + "|leading-swish";
          return retainProceduralAdministration({ ...closed, leadingSwish: true, key, countFreeKey: key });
        }
      }
      if (a.kind === "scalar-unification" && (a.localPreparationMeal?.role === "owner" ||
          a.localPreparationMeal?.role === "vehicle-owner")) {
        // The new source is only the original open owner. A short meal
        // cannot complete a longer choice; neither can a foreign vehicle.
        const operand = a.localPreparationMeal.role === "owner" ? "operand" : "vehicle-operand";
        if (b.kind !== "scalar-unification" || b.localPreparationMeal?.role !== operand ||
            a.localPreparationMeal.identity !== b.localPreparationMeal.identity ||
            a.pendingEnd !== context.tokens[end - 1].sourceEnd) return;
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.construction.kind !== "head-adjunct" ||
            schema.construction.headSide !== "left") return;
        const vehicle = a.localPreparationMeal.vehicle;
        const bound = scalarConstraint(schema, a.traits, false, false, false, false,
          a.clause, 1, a.owned + b.owned, true, end - start, false, undefined, vehicle?.end);
        if (vehicle) return localPreparationMealPort(bound, "vehicle-owner", vehicle.identity);
        const key = bound.key + "|closed-local-preparation-meal";
        return { ...bound, key, countFreeKey: key, localProcedureActivity: "bound", ownsProcedureActivities: true };
      }
      if (b.kind === "scalar-unification" && b.localPreparationMeal?.eventOnly) return;
      // The original duration Action can select its own cadence before
      // an overt conjunction recruits a distinct measured Action. Carry
      // this receipt through those same three original constructions;
      // never combine their schedules or license a second Dose.
      const durationOwner = context.clinicalCache.explicitConjunction &&
        b.kind === "scalar-unification" && b.type === "schedule-sign" && b.procedureCadence === "operand" &&
        !b.localCalendarSlots && !b.members && b.schedule && !b.prn && !b.route && !b.cycle && localDurationCadenceOwner(a);
      if (durationOwner && durationOwner.sourceEnd === context.tokens[_split - 1].sourceEnd &&
          b.kind === "scalar-unification" && independentDurationSuccessor(context, start, end)) {
        const original = selectSchema(durationOwner.traits, b.traits, undefined, undefined, false);
        if (original?.construction.operation === "unify" &&
            (original.construction.kind === "generic" || original.construction.kind === "head-adjunct")) {
          const traits = durationOwner.traits | SIGN_TRAIT_BITS.adjunct;
          return withPriorDurationCadence(scalarConstraint(original, traits,
            false, true, false, false, b.clause, 1, durationOwner.owned + b.owned, false, end - start, false), "local");
        }
      }
      if (a.kind === "scalar-unification" && a.priorDurationCadence === "local") {
        const operand = actionOperatorSign(b);
        if (!operand || operand.kind === "scope-predicate") return;
        const marker = operand.originalCoordinationMarker;
        if (!marker || marker.implicit || marker.coordination !== "conjunction" ||
            !marker.sourceRange || marker.sourceRange.start !== context.tokens[_split].sourceStart) return;
        const original = selectSchema(a.traits, operand.traits, undefined, undefined, false);
        if (original?.construction.operation === "unify" &&
            original.construction.kind === "head-marker" && original.construction.headSide === "left")
          return withPriorDurationCadence(scalarConstraint(original, a.traits | SIGN_TRAIT_BITS.marked,
            false, true, false, false, a.clause, 1, a.owned + operand.owned, false, end - start, false), "marked");
        return;
      }
      if (a.kind === "scalar-unification" && a.priorDurationCadence === "marked") {
        if (!independentMeasuredRecipient(b) || b.kind !== "scalar-unification" || b.schedule || b.prn || b.signedNegative)
          return;
        const original = selectSchema(a.traits | SIGN_TRAIT_BITS["marked-action"], b.traits, undefined, undefined, false);
        if (original?.construction.operation !== "coordinate-actions") return;
        return retainProceduralAdministration(scalarConstraint(original, b.traits, b.route, false, false, false, b.clause,
          2, a.owned + b.owned, true, end - start, false));
      }
      if (a.kind === "predicate-boundary" && a.localDelimiter &&
          b.kind === "scalar-unification" && b.weekdayExclusion === "bare") {
        const selection = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (selection?.construction.operation !== "unify" || selection.construction.kind !== "head-marker" ||
            selection.construction.headSide !== "right") return;
        // The native marker selects the already resolved Calendar. It
        // changes neither its owner domain nor any counted occurrences.
        const marked = scalarConstraint(selection, b.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
          b.clause, 0, a.owned + b.owned, b.scopeOwner, end - start, false);
        return weekdayExclusionSource(calendarExclusionSource(marked), "marked");
      }
      // A known temporal Activity can also open a new sentence. Within an
      // administration its ordinary attachment must remain available.
      if (a.kind === "scalar-unification" && a.frontedLocalActivity && a.frontedLocalActivity !== true &&
          b.kind === "scalar-unification" && receivesActivityCondition(b))
        return composeScopePredicateConstraint(a.frontedLocalActivity, b);
      // The actual right-hand advice owns this Activity; no clinical
      // schedule or new medication is created by the fronted constituent.
      if (a.kind === "scalar-unification" && a.frontedLocalActivity && b.kind === "scalar-unification" &&
          receivesFrontedLocalActivity(b)) {
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.construction.kind !== "head-adjunct" ||
            schema.construction.headSide !== "right") return;
        const bound = scalarConstraint(schema, b.traits, b.route, false, false, false,
          b.clause, 1, a.owned + b.owned, b.scopeOwner, end - start, false);
        const key = bound.key + "|fronted-local-activity";
        const local: ScalarUnificationConstraint = { ...bound, key, countFreeKey: key,
          localProcedureActivity: "bound", ownsProcedureActivities: true };
        return b.followUp ? retainIndependentAdvice(withDirectiveCoordination(local, "ancillary"), true) : local;
      }
      if (a.kind === "scalar-unification" && a.localMaterialNeed === "open" &&
          b.kind === "scalar-unification" && b.procedureCadence === "manner") {
        const governor = start > 0 && resolveActionRelationSurface(normalizeTokenLower(context.tokens[start - 1]));
        if (governor !== AdviceRelation.Before && governor !== AdviceRelation.After) return;
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.construction.kind !== "head-adjunct" ||
            schema.construction.headSide !== "left") return;
        return localMaterialNeedState(scalarConstraint(schema, a.traits, false, false, false, false,
          a.clause, 1, a.owned + b.owned, true, end - start, false), "closed");
      }
      if (a.kind === "scalar-unification" && a.objectClockRecipient === "open" && b.kind === "scalar-unification" && b.clockArgumentGroup) {
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.motherType !== "clause-sign") return;
        const local = scalarConstraint(schema, a.traits, false, false, false, false, a.clause,
          1, a.owned + b.owned, false, end - start, false);
        const advice = procedureCadenceState(retainIndependentAdvice(withDirectiveCoordination(local, "ancillary"), true),
          "bound", LocalProcedureCalendar.Clock);
        return withObjectClockRecipient(advice, "closed");
      }
      // A leading Clock link followed by another directional operand
      // extends the same original group. Bind it as a Time daughter before
      // joining the Object; otherwise refining each partial Object repeats
      // the exact same ordered clock arguments and connective.
      if (a.kind === "scalar-unification" && a.objectClockRecipient === "closed" &&
          b.kind === "scalar-unification" && b.displacedClock === "open-argument" &&
          b.directionalClockLinkSide === "left") return;
      if (a.kind === "scalar-unification" && a.objectClockRecipient === "closed" &&
          b.kind === "procedure-sequence-marker" && !b.implicit && b.relation === AdviceRelation.Then) {
        const schema = selectSchema(a.traits, b.traits);
        if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "left") return;
        const marked = scalarConstraint(schema, a.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
          a.clause, 1, a.owned + b.owned, false, end - start, false);
        return withObjectClockRecipient(marked, "marked");
      }
      if (a.kind === "scalar-unification" && a.objectClockRecipient === "marked" &&
          b.kind === "scalar-unification" && independentAdviceOperand(b) && b.members === 1 &&
          !b.schedule && !b.prn && !b.scopeOwner && !b.directiveScope && !b.signedNegative &&
          b.pendingStart === undefined && b.pendingEnd === undefined) {
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.construction.kind !== "procedure-sequence") return;
        const ordered = scalarConstraint(schema, a.traits & ~SIGN_TRAIT_BITS.marked, false, false, false, false,
          a.clause, 2, a.owned + b.owned, false, end - start, false);
        return retainIndependentAdvice(withDirectiveCoordination(ordered, "coordinated"), true);
      }
      if (a.kind === "scalar-unification" && a.objectClockRecipient === "open" ||
          b.kind === "scalar-unification" && b.objectClockRecipient === "open") return;
      if (!start && a.kind === "prepared-transfer" && a.stage === "marked" && a.oralRinseAmount &&
          b.kind === "procedure-sequence" && bareSpitTerminal(b)) {
        // Only a complete single source closes this disposition. An
        // outstanding predicate or another instruction is not its cadence.
        const closed = closedCadenceNominalEnd(context, end) ?? end;
        if (closed !== context.limit &&
            (closed + 1 !== context.limit || !afterSentenceBoundary(context, closed + 1))) return;
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "coordinate-actions") return;
        const traits = a.traits & ~(SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["marked-action"]);
        return measuredProcedureStep(scalarConstraint(schema, traits, a.route, false, false, false,
          a.clause, a.members + b.members, a.owned + b.owned, true, end - start, false), "activity");
      }
      if (a.kind === "prepared-transfer" && a.measuredDuration && b.kind === "procedure-sequence" && terminalRinseStep(b)) {
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.kind !== "procedure-sequence" || schema.construction.operation !== "unify") return;
        return measuredProcedureStep(scalarConstraint(schema, a.traits, a.route, false, false, false,
          a.clause, a.members + b.members, a.owned + b.owned, true, end - start, false), "activity");
      }
      // The closed Activity remains on the signed Action after the
      // adjacent owner is selected. Reuse the original binary unifier.
      if (!start && end === context.limit && a.kind === "scalar-unification" && b.kind === "scalar-unification" &&
          b.postposedMedicationAdvice === "bound" && a.members === 1 && a.scopeOwner && a.schedule &&
          !a.signedNegative && !a.directiveScope && !a.prn && !a.preparationBinding &&
          a.pendingEnd === undefined && a.pendingStart === undefined &&
          !!(a.traits & SIGN_TRAIT_BITS.dose) && !!(a.traits & SIGN_TRAIT_BITS["administration-head"])) {
        const shape = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (shape?.construction.operation === "unify" && shape.construction.kind === "procedure-sequence")
          return scalarConstraint(shape, a.traits, a.route, a.schedule, false, a.cycle, a.clause, a.members + b.members,
            a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false);
      }
      const prefix = a.kind === "scalar-unification" ? a.localArgument : undefined;
      const manner = b.kind === "scalar-unification" ? b.localArgument : undefined;
      if (manner?.activity || prefix?.activity && prefix.mode !== "attached") {
        if (a.kind !== "scalar-unification" || b.kind !== "scalar-unification" ||
            !manner?.activity || !prefix?.activity || prefix.mode !== "required" || manner.mode !== "operand" ||
            prefix.activity !== manner.activity || prefix.owner !== manner.owner || prefix.argument !== manner.argument) return;
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.construction.kind !== "generic") return;
        return withLocalArgumentPort(scalarConstraint(schema, a.traits | b.traits, false, false, false, false,
          "administration", 1, a.owned + b.owned, false, end - start, false), { ...prefix, mode: "attached" });
      }
      if (prefix?.activity) {
        const event = b.kind === "scalar-unification" && b.nestedAdministration;
        if (!event || event.bound || !event.nominal || !event.measured || event.relation !== prefix.activity.relation ||
            event.nominal.start !== prefix.activity.span?.start ||
            event.nominal.end !== prefix.activity.span.end && event.siteEnd !== prefix.activity.span.end) return;
      }
      if (b.kind === "scalar-unification" && b.measuredProcedureStep === "operand")
        return measuredActionWithIndependentAdvice(a, b);
      const position = b.kind === "scalar-unification" && localCalendarOperand(b);
      // This member has both its sequence interface and its local adjunct
      // interface. Use the latter only for an actual selected Need or Time.
      if (a.kind === "procedure-sequence" && a.localNeed && b.kind === "scope-predicate")
        return composeScopePredicateConstraint(a.localNeed, b);
      // The same fully selected Procedure that receives a fronted
      // predicate retains its own authored postfix condition.
      if (a.kind === "procedure-sequence" && completedProcedureScope(a) && b.kind === "scope-predicate" &&
          b.clinical && b.localPredicate && b.structuredCondition && !b.marked && !b.leadingDelimiter) {
        const target = withSequenceMember(scalarConstraint(a.type, a.traits, false, false, false, false, "administration",
          a.members, a.owned, true, a.spanEnd - a.spanStart, false), a);
        return composeScopePredicateConstraint(target, b);
      }
      if (a.kind === "scope-predicate" && b.kind === "procedure-sequence" && completedProcedureScope(b)) {
        const target = withSequenceMember(scalarConstraint(b.type, b.traits, false, false, false, false, "administration",
          b.members, b.owned, true, b.spanEnd - b.spanStart, false), b);
        return composeScopePredicateConstraint(a, target, start === 0 || afterSentenceBoundary(context, start),
          witnessedFrontedTarget(context, start, _split, end));
      }
      if (a.kind === "scope-predicate" && b.kind === "procedure-sequence" && b.localNeed)
        return composeScopePredicateConstraint(a, b.localNeed, start === 0 || afterSentenceBoundary(context, start));
      // The shared sparse sequence retains its normal sequence roles.
      // Only the actual nested consumption uses this local Activity port.
      if (a.kind === "procedure-sequence" && a.localPreparationActivity && b.kind === "scalar-unification" &&
          b.preparationActivity === "operand" && !a.markerSide && a.sourceEnd === context.tokens[_split - 1].sourceEnd)
        return composeScalarConstraintFields(a.localPreparationActivity, b, a.sourceStart, context.tokens[end - 1].sourceEnd,
          independentActivityAnchor(context, start, _split));
      if (a.kind === "procedure-sequence" && a.localObjectActivity && b.kind === "scalar-unification" &&
          b.localProcedureActivity === "open" && !a.markerSide && a.members === 1 && !a.events &&
          a.sourceEnd === context.tokens[_split - 1].sourceEnd)
        return composeScalarConstraintFields(a.localObjectActivity, b, a.sourceStart, context.tokens[end - 1].sourceEnd,
          independentActivityAnchor(context, start, _split));
      // The sequence and the Event must use the same selected local nominal.
      if (a.kind === "procedure-sequence" && a.localNeed && b.kind === "scalar-unification" &&
          b.localProcedureActivity === "open" && !a.markerSide && a.members === 1 && !a.events &&
          a.sourceEnd === context.tokens[_split - 1].sourceEnd) {
        return composeScalarConstraintFields(a.localNeed, b, a.sourceStart, context.tokens[end - 1].sourceEnd,
          !!a.localNeed.localProcedureAnchor && independentActivityAnchor(context, start, _split));
      }
      const receiver = a.kind === "procedure-sequence" ? b.kind === "scalar-unification" &&
        (b.procedureCadence || position) && a.localNeed || undefined : a;
      if ((receiver?.kind === "scalar-unification" || receiver?.kind === "guarded-scalar" && receiver.localProcedureScope) &&
          !(receiver.traits & SIGN_TRAIT_BITS.marked) && b.kind === "scalar-unification" &&
          ((receiver.procedureCadence === "owner" || receiver.procedureCadence === "indicated") &&
            (b.procedureCadence === "operand" || b.procedureCadence === "count" ||
              b.procedureCadence === "manner" && receiver.procedureCadence === "owner") ||
           position && (receiver.independentAdvice || receiver.followUp) && (receiver.procedureCadence === "owner" ||
             receiver.procedureCadence === "indicated" || receiver.procedureCadence === "bound") &&
             !((receiver.localCalendarSlots ?? 0) & position))) {
        if (receiver.pendingProcedureAdjunctEnd !== undefined && receiver.localTimeIdentity &&
            (!position || receiver.localTimeIdentity !== b.localTimeIdentity ||
             receiver.pendingProcedureAdjunctEnd !== context.tokens[end - 1].sourceEnd)) return;
        const schema = selectSchema(receiver.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.motherType !== "clause-sign") return;
        const local = withDirectiveCoordination(scalarConstraint(schema, receiver.traits,
          false, false, false, false, receiver.clause, 1, receiver.owned + b.owned, false,
          receiver.sourceWidth + b.sourceWidth, false), "ancillary");
        const advice = retainRegisteredFollowUp(retainIndependentAdvice(local, !!receiver.independentAdvice), !!receiver.followUp);
        const bound = procedureCadenceState(advice,
          position ? receiver.procedureCadence! : b.procedureCadence === "manner" ? "indicated" : "bound",
          (receiver.localCalendarSlots ?? 0) | (position || 0));
        const localTime = receiver.localProcedureAnchor && receiver.procedureCadence === "owner" &&
          b.procedureCadence === "operand" && !b.localCalendarSlots ? withSelectedProcedureEventCadence(bound) : bound;
        const result = receiver.warningPredicateTarget ? warningPredicateTarget(localTime) : localTime;
        if (receiver.kind === "guarded-scalar") return guardedScalarDescriptor(retainLocalProcedureScope(result));
        const seq = a.kind === "procedure-sequence" ? a : receiver.procedureSequence;
        // A point clock is discharged into the Action. A selected day can
        // retain a separate Temporal constraint; that must not project away.
        const closedTime = !position || position === LocalProcedureCalendar.Clock &&
          !((receiver.localCalendarSlots ?? 0) & LocalProcedureCalendar.Day);
        const refined = closedTime && seq && refineLocalSequenceMember(seq, result.type, result.traits, end, context.tokens[end - 1].sourceEnd);
        return refined ? withSequenceMember(result, refined) : result;
      }
      const measureBoundary = (value: IndependentActionInput) =>
        value.kind === "procedure-sequence-marker" ? value :
          value.kind === "implicit-then-marker" || value.kind === "predicate-boundary" ? value.sequence : undefined;
      const measureDelimiter = measureBoundary(a), trailingMeasureDelimiter = measureBoundary(b);
      // The explicit authored boundary introduces the selected undecided
      // wording. It cannot make a Time/Amount from inside that opaque row.
      if (measureDelimiter?.implicit && measureDelimiter.relation === AdviceRelation.Then &&
          b.kind === "scalar-unification" && b.type !== "head-marker-phrase" && isDetachedInstructionRole(b.closedInstructionAdjunct)) {
        const mark = selectSchema(measureDelimiter.traits, b.traits);
        if (mark?.construction.kind !== "head-marker" || mark.construction.headSide !== "right") return;
        const held = scalarConstraint(mark, b.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
          b.clause, 0, measureDelimiter.owned + b.owned, false, end - start, false);
        const key = held.key + "|marked-" + b.closedInstructionAdjunct;
        return { ...held, closedInstructionAdjunct: b.closedInstructionAdjunct, key, countFreeKey: key };
      }
      if (a.kind === "scalar-unification" && a.type === "instruction-sign" &&
          a.closedInstructionAdjunct === "prohibition" && trailingMeasureDelimiter?.implicit &&
          !trailingMeasureDelimiter.coordinates && trailingMeasureDelimiter.relation === AdviceRelation.Then) {
        const mark = selectSchema(a.traits, trailingMeasureDelimiter.traits);
        if (mark?.construction.kind !== "head-marker" || mark.construction.headSide !== "left") return;
        const held = scalarConstraint(mark, a.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
          a.clause, 0, a.owned + trailingMeasureDelimiter.owned, false, end - start, false);
        const key = held.key + "|marked-authored-prohibition";
        return { ...held, closedInstructionAdjunct: "prohibition" as const, key, countFreeKey: key };
      }
      // A following delimiter keeps the measure pending until its actual
      // Amount arrives. A Method alone does not discharge that boundary.
      if (b.kind === "scalar-unification" && b.administrationMeasure === "trailing-marker") return;
      if (a.kind === "scalar-unification" && a.administrationMeasure === "trailing-marker") {
        if (b.kind !== "scalar-unification" || !(b.traits & SIGN_TRAIT_BITS.dose)) return;
        const owner = b.amountOwner;
        // An Amount that already names its Method keeps that requirement
        // through its adjacent flow. Its enclosing Method still has to
        // discharge the same original, independently selected nominal.
        if (owner && (!owner.measuredNominal || owner.site || owner.priorComplement)) return;
        const pending = { ...a, traits: a.traits & ~SIGN_TRAIT_BITS.marked };
        const selected = composeScalarUnificationConstraint(pending, owner ? { ...b, amountOwner: undefined } : b,
          context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd);
        if (!selected || selected.members) return selected;
        return withAdministrationMeasure(owner ? withAmountOwner(selected, owner) : selected, "unheaded-amount");
      }
      if (a.kind === "scalar-unification" && a.administrationMeasure === "unheaded-amount" &&
          b.kind === "scalar-unification" && !b.members && !b.amountOwner) {
        const owner = a.amountOwner;
        const selected = composeScalarUnificationConstraint(owner ? { ...a, amountOwner: undefined } : a, b,
          context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd);
        return selected && withAdministrationMeasure(owner ? withAmountOwner(selected, owner) : selected, "unheaded-amount");
      }
      if (a.kind === "scalar-unification" && a.administrationMeasure === "local" &&
          trailingMeasureDelimiter?.implicit && trailingMeasureDelimiter.relation === AdviceRelation.Then) {
        const delimiter = context.tokens[_split]?.original;
        if (delimiter !== "," && delimiter !== ";") return;
        const selected = selectSchema(a.traits, trailingMeasureDelimiter.traits, undefined, undefined, false);
        if (selected?.construction.kind !== "head-marker" || selected.construction.headSide !== "left") return;
        return withAdministrationMeasure(scalarConstraint(selected, a.traits | SIGN_TRAIT_BITS.marked,
          a.route, a.schedule, a.prn, a.cycle, a.clause, 0, a.owned, false, end - start, false), "trailing-marker");
      }
      if (a.kind === "implicit-then-marker" && measureDelimiter?.implicit && measureDelimiter.relation === AdviceRelation.Then &&
          b.kind === "scalar-unification" && (boundProcedureAdvice(b) ||
            b.briefPhysicalRetention && !measureDelimiter.coordinates) && !(b.traits & SIGN_TRAIT_BITS.marked)) {
        const schema = selectSchema(measureDelimiter.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.kind === "head-marker" && schema.construction.headSide === "right") {
          const source = scalarConstraint(schema, b.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
            b.clause, 1, b.owned + measureDelimiter.owned, !b.briefPhysicalRetention, end - start, false);
          if (b.briefPhysicalRetention) {
            // The actual separator marks this closed procedure, not a dose
            // target or a transferred Activity. Keep the same ancillary port.
            const key = source.key + "|marked-brief-physical-retention";
            return retainIndependentAdvice(withDirectiveCoordination({
              ...source, briefPhysicalRetention: true, key, countFreeKey: key
            }, "ancillary"), true);
          }
          const key = source.key + "|marked-procedure-activity";
          return retainIndependentAdvice(withDirectiveCoordination({ ...source, key, countFreeKey: key,
            ownsProcedureActivities: true, localProcedureActivity: "bound" }, "ancillary"), true);
        }
      }
      const pause = b.kind === "scalar-unification" ? b.treatmentInterruption : undefined;
      if (pause && b.kind === "scalar-unification" && a.kind !== "scope-predicate") {
        if (pause.state === "local" && measureDelimiter?.relation === AdviceRelation.Then &&
            measureDelimiter.sourceEnd <= pause.range.start) {
          const schema = selectSchema(measureDelimiter.traits, b.traits, undefined, undefined, false);
          if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "right") return;
          let owned = b.owned;
          for (let i = start; i < _split; i++) owned += context.tokens[i].sourceEnd - context.tokens[i].sourceStart;
          return interruptedCourse(scalarConstraint(schema, b.traits | SIGN_TRAIT_BITS.marked,
            false, false, false, false, b.clause, 1, owned, false, end - start, false),
            measureDelimiter.coordinates ? "coordinated" : "marked", pause.range);
        }
        if ((pause.state === "marked" || pause.state === "coordinated") && a.kind === "scalar-unification" && !a.treatmentInterruption &&
            a.scopeOwner && a.schedule && !a.preparationBinding && !a.signedNegative &&
            a.pendingEnd === undefined && (a.traits & SIGN_TRAIT_BITS.dose)) {
          // An overt Method contributes one Action; a measured but verbless
          // administration instead supplies the original Then source directly.
          const method = !!(a.traits & SIGN_TRAIT_BITS["administration-head"]);
          if (method ? a.members !== 1 : a.members !== 0) return;
          const coordinated = pause.state === "coordinated";
          // Scalar keys omit the marked-Action bit; this actual paired
          // coordination marker makes it observable for the original rule.
          const traits = coordinated ? b.traits | SIGN_TRAIT_BITS["marked-action"] : b.traits;
          const schema = selectSchema(a.traits, traits, undefined, undefined, false);
          const construction = method ? (coordinated ? "coordination" : "procedure-sequence") : "generic";
          if (schema?.construction.kind !== construction ||
              schema.construction.operation !== (construction === "coordination" ? "coordinate-actions" : "unify")) return;
          const consumed = SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS["marked-action"];
          return interruptedCourse(scalarConstraint(schema, a.traits | (b.traits & ~consumed),
            a.route, a.schedule, a.prn, a.cycle, a.clause, a.members + b.members, a.owned + b.owned,
            true, end - start, false), "bound", pause.range);
        }
        return;
      }
      if (measureDelimiter?.implicit && measureDelimiter.relation === AdviceRelation.Then &&
          b.kind === "scalar-unification" && b.administrationMeasure === "local") {
        const delimiter = context.tokens[start]?.original;
        if (delimiter !== "," && delimiter !== ";") return;
        const selected = selectSchema(measureDelimiter.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.kind !== "head-marker" || selected.construction.headSide !== "right") return;
        // Keep this as local measured valence. Its original native
        // construction checks the target before consuming the delimiter.
        return withAdministrationMeasure(scalarConstraint(selected, b.traits | SIGN_TRAIT_BITS.marked,
          b.route, b.schedule, b.prn, b.cycle, b.clause, 0, b.owned, false,
          b.sourceWidth + measureDelimiter.spanEnd - measureDelimiter.spanStart, false), "marked");
      }

      const qualitative = b.kind === "scalar-unification" && !(b.traits & SIGN_TRAIT_BITS.marked) && measureDelimiter?.implicit && !measureDelimiter.coordinates
        ? b.qualitativeDoseInstruction : undefined;
      const localWindow = b.kind === "scalar-unification" && b.authoredProcedureWindow &&
        measureDelimiter?.implicit && !measureDelimiter.coordinates && afterSentenceBoundary(context, _split);
      const cessationLink = measureDelimiter?.relation === AdviceRelation.Then &&
        (b.kind === "scalar-unification" || b.kind === "guarded-scalar") && b.terminalCessation &&
        (!measureDelimiter.implicit || !measureDelimiter.coordinates && afterSentenceBoundary(context, _split)) &&
        measureDelimiter.sourceEnd <= b.terminalCessation.start ? b.terminalCessation : undefined;
      const existingSequence = measureDelimiter?.relation === AdviceRelation.Then &&
        (b.kind === "scalar-unification" || b.kind === "guarded-scalar") &&
        (cessationLink || !measureDelimiter.implicit && markedSafetyOperand(b) ||
          b.selectedProcedureEventCadence || localWindow || guardedSequenceAdvice(b));
      if (measureDelimiter?.relation === AdviceRelation.Then &&
          (b.kind === "scalar-unification" || b.kind === "guarded-scalar") && (qualitative || existingSequence)) {
        const mark = selectSchema(measureDelimiter.traits, b.traits);
        if (mark?.construction.kind !== "head-marker" || mark.construction.headSide !== "right") return;
        const body = scalarConstraint(mark.motherType, b.traits | SIGN_TRAIT_BITS.marked, false, false,
          false, false, b.clause, b.members, measureDelimiter.owned + b.owned, false, end - start, false);
        // Keep the marker's registered operation: coordinating two complete
        // Actions is not the same construction as a procedural sequence.
        const sequencedDirective: NonNullable<ScalarUnificationConstraint["sequencedDirective"]> =
          cessationLink ? measureDelimiter.implicit ? "terminal-cessation" : "explicit" :
            (b.selectedProcedureEventCadence || localWindow) ? "leading-procedure" :
            !guardedSequenceAdvice(b) ? "explicit" : measureDelimiter.coordinates ? "guarded-coordination" : "guarded";
        const key = body.key + (existingSequence ? "|sequenced-directive:" + sequencedDirective : "");
        // A local Rinse selects its own medium and cadence; the standalone
        // qualitative instruction selects an Amount with no measure. Carry
        // each actual daughter's evidence, not a priority between them.
        let result = existingSequence ? { ...body, sequencedDirective, key, countFreeKey: key } : body;
        if (b.closedPostposedAdvice && sequencedDirective === "guarded" && measureDelimiter.implicit &&
            afterSentenceBoundary(context, _split)) result = withClosedPostposedAdvice(result);
        return retainRegisteredFollowUp(cessationLink ? withTerminalCessation(result, cessationLink) :
          qualitative ? withQualitativeDoseInstruction(result, qualitative) : result, !!b.followUp);
      }
      // The delimiter has already selected the second independently
      // guarded advice occurrence. Neither scope belongs to its peer.
      if (start === 0 && a.kind === "guarded-scalar" && a.closedPostposedAdvice && b.kind === "scalar-unification" &&
          b.sequencedDirective === "guarded" && b.closedPostposedAdvice)
        return closedScopedProcedurePair(a, b);
      const qualifiedConjunct = b.kind === "scalar-unification" && markedQualitativeConjunct(b);
      const qualitativePeer = b.kind === "scalar-unification" && (qualifiedConjunct || markedQualitativeSequence(b));
      // A locally selected clinical indication can also close the earlier
      // measured Action. The sequel's independent predicate stays on its
      // original advice rather than adding another indication to that dose.
      const independentlyIndicated = a.kind === "guarded-scalar" && !!a.prn && !a.measuredClinicalScope &&
        !a.signedNegative && independentMeasuredRecipient(a);
      if ((a.kind === "scalar-unification" && b.kind === "scalar-unification" &&
          (qualitativePeer || b.sequencedDirective && b.sequencedDirective !== "trailing")) ||
          (a.kind === "scalar-unification" || independentlyIndicated) &&
          b.kind === "guarded-scalar" && guardedSequenceAdvice(b)) {
        // A course endpoint still needs its dose. It cannot host a sequenced
        // instruction before that measured recipient has selected it.
        const attachedBareCourse = a.directCourseResult === true && methodlessScheduledDose(a);
        if (a.directCourseResult && !a.members && !attachedBareCourse) return;
        const slots = a.kind === "scalar-unification" ? a.repeatSlots : undefined;
        const counted = slots && b.sequencedDirective === "explicit" &&
          dependentRepeat(slots) && slots & RepeatFields.Count && !(slots & RepeatFields.Peer) &&
          (!(slots & RepeatFields.Cadence) || slots & RepeatFields.Need);
        const indicatedSlots = a.kind === "scalar-unification" ? attachedIndicatedCourse(a) : undefined;
        const indicatedCessation = indicatedSlots && a.localRepeatCourseEnd === context.tokens[_split - 1].sourceEnd &&
          b.terminalCessation?.end === context.tokens[end - 1].sourceEnd &&
          (end === context.limit || end + 1 === context.limit && afterSentenceBoundary(context, end + 1))
          ? b.terminalCessation : undefined;
        const interval = a.members === 1 && slots && (counted || slots & RepeatFields.ClosedInterval) &&
          !(slots & (RepeatFields.Marked | RepeatFields.Attached)) ? slots : undefined;
        const coordinated = qualifiedConjunct || b.sequencedDirective === "guarded-coordination";
        const guarded = b.sequencedDirective === "guarded-coordination" || b.sequencedDirective === "guarded" || b.kind === "guarded-scalar";
        const standing = (guarded && a.schedule || qualitativePeer) && !a.directiveScope;
        // The signed calendar remains on its own Action. Only the
        // registered Follow-up carries the separate local predicate.
        const calendar = a.kind === "scalar-unification" && b.followUp && (measuredCalendarRecipient(a) ||
          a.calendarHold === "dated" && signedConjunct(a));
        if (calendar && a.kind === "scalar-unification" && b.kind === "scalar-unification" && coordinated)
          return composeDirectiveCoordination(a, withDirectiveCoordination(b, "marked-ancillary"));
        // A bare Stop marks advice on the completed measured regimen; it
        // supplies neither a finite Course nor a treatment pause.
        const cessation = a.kind === "scalar-unification" && !coordinated && (b.sequencedDirective === "explicit" || b.sequencedDirective === "terminal-cessation") &&
          b.terminalCessation?.end === context.tokens[end - 1].sourceEnd &&
          (end === context.limit || (end + 1 === context.limit || a.directCourseResult === true) && afterSentenceBoundary(context, end + 1)) &&
          (independentMeasuredRecipient(a) || attachedBareCourse) && a.schedule && !a.signedNegative ? b.terminalCessation : undefined;
        const scopedSiteFollowUp = !coordinated && guarded && b.followUp && a.kind === "scalar-unification" &&
          undosedTimedSiteHost(a);
        if (calendar || interval || cessation || indicatedCessation || scopedSiteFollowUp ||
            (guarded || b.sequencedDirective === "leading-procedure") && independentMeasuredRecipient(a) ||
            a.kind === "scalar-unification" && (a.boundedRecurrence || standing) && boundedRecurrenceBody(a)) {
          const schema = selectSchema(a.traits, coordinated ? b.traits | SIGN_TRAIT_BITS["marked-action"] : b.traits);
          if (schema?.construction.kind !== (coordinated ? "coordination" : cessation && attachedBareCourse ? "generic" : "procedure-sequence") ||
              schema.construction.operation !== (coordinated ? "coordinate-actions" : "unify")) return;
          // A lexical Repeat can close its own sequel before the originating
          // Dose supplies its Amount. The contrasting measured phrase owns it already.
          const phrase = scalarConstraint(schema, interval ? a.traits | b.traits : a.traits,
            a.route, a.schedule, a.prn, a.cycle, a.clause, a.members + b.members, a.owned + b.owned,
            !interval, a.sourceWidth + b.sourceWidth, false);
          // A measured Site belongs to the administration before the
          // marker. The guarded follow-up has no new dose or Site.
          if (!scopedSiteFollowUp && !interval && !calendar && guarded && b.followUp && a.traits & SIGN_TRAIT_BITS.site)
            return measuredProcedureStep(phrase, "follow-up");
          return interval ? repeatState(phrase, interval) :
            indicatedCessation && indicatedSlots ? repeatState(withTerminalCessation(phrase, indicatedCessation), indicatedSlots | RepeatFields.Peer) :
            cessation ? withTerminalCessation(phrase, cessation) : phrase;
        }
      }
      // A cadence on the measured successor of Immediate belongs to the
      // prepared transfer. A standalone Repeat selects its own schedule.
      // A complete marked OR peer selects the retained elapsed Repeat
      // view of that same Amount. An interior peer can still own further
      // coordinated Actions; it cannot close this choice while open.
      if (a.kind === "prepared-transfer" && a.scalar?.kind === "scalar-unification" && a.scalar.repeatSlots &&
          (b.kind === "scope-predicate" || b.kind === "scalar-unification" &&
            (b.repeatModifier === RepeatFields.Count || b.repeatModifier === RepeatFields.PeriodLimit ||
             elapsedRepeatChoiceCadence(a.scalar, b, context, end) ||
             end === context.limit && b.directiveCoordination === "marked-ancillary" &&
               b.repeatAlternative && b.members === 1 && elapsedRepeatPeer(a.scalar) &&
               dependentRepeat(a.scalar.repeatSlots) ||
             b.repeatModifier === repeatCadenceAndOffset && a.scalar.repeatSlots === measuredRepeatAntecedent ||
             b.schedule && b.type === "schedule-sign" && !!(a.scalar.repeatSlots & RepeatFields.MeasuredObject) &&
               (!(a.scalar.repeatSlots & RepeatFields.Antecedent && b.repeatModifier === RepeatFields.Cadence) ||
                a.scalar.repeatSlots === measuredRepeatAntecedent &&
                (context.clinicalCache.repeatDaughters?.elapsedAlternativeStarts?.has(end) ||
                  context.clinicalCache.repeatDaughters?.procedureAlternatives?.has(end)))))) {
        return repeatJoin(a.scalar, b, context, end);
      }
      if (b.kind === "prepared-transfer" && b.scalar?.kind === "scalar-unification" && b.scalar.repeatSlots &&
          (a.kind === "conjunction-marker" || a.kind === "predicate-boundary" ||
           a.kind === "scope-predicate" ||
           a.kind === "scalar-unification" && a.immediate)) return repeatJoin(a, b.scalar, context, end);
      const terminalSignedSequel = end === context.limit || end + 1 === context.limit && afterSentenceBoundary(context, end + 1);
      const bareWarningRepeat = b.kind === "scalar-unification" && b.repeatSlots === localBareWarningRepeat();
      // The just-marked local Repeat still owns its original cadence.
      // An interior warning does not prove a bare Repeat has no external dose.
      if ((!start && b.kind === "scalar-unification" && b.signedBareRepeat === "marked") ||
          ((!(markedWarningCount(b) || bareWarningRepeat) || !start) && terminalSignedSequel)) {
        const signedSequence = composeClosedSignedSequence(a, b);
        if (signedSequence) return signedSequence;
      }
      if (a.kind === "guarded-scalar" && a.signedBareRepeat === "cadence-open" && terminalSignedSequel &&
          b.kind === "scalar-unification" && b.procedureCadence === "operand" && !b.members && !b.prn && !b.directiveScope &&
          (!b.localCalendarSlots || b.localCalendarSlots === LocalProcedureCalendar.Course)) {
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.motherType !== "clause-sign") return;
        const local = scalarConstraint(schema, a.traits, false, false, false, false,
          a.clause, a.members, a.owned + b.owned, a.scopeOwner, a.sourceWidth + b.sourceWidth, false);
        return guardedScalarDescriptor(signedBareRepeatState(retainLocalProcedureScope(retainIndependentAdvice(local, true)), "closed"));
      }
      if ((a.kind === "scalar-unification" || a.kind === "guarded-scalar") && (a.repeatSlots || a.elapsedDemand) ||
          (b.kind === "scalar-unification" || b.kind === "guarded-scalar") && b.repeatSlots) {
        if (!start && a.kind === "scalar-unification" &&
            a.repeatSlots === standaloneElapsedNominal && a.repeatNominal && b.kind === "scalar-unification" &&
            b.repeatModifier === elapsedTotal && b.repeatNominal && a.repeatNominal.start === b.repeatNominal.start &&
            a.repeatNominal.end === b.repeatNominal.end &&
            !b.members && b.schedule && !b.prn && !b.directiveScope)
          return composeScalarUnificationConstraint(a, b, context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd);
        return repeatJoin(a, b, context, end, start, _split);
      }
      if (a.kind === "scope-predicate" && a.clinical && a.marked && b.kind === "procedure-action") {
        const target = scalarConstraint("instruction-sign", b.scopeTraits, false, false, false, false,
          "administration", 1, b.owned, true, b.sourceWidth, false);
        return composeScopePredicateConstraint(a, { ...target, localProcedureScopeTarget: true });
      }
      const nested = b.kind === "scalar-unification" ? b.nestedAdministration : undefined;
      if (b.kind === "scalar-unification" && nested && nested.source.end === context.tokens[end - 1].sourceEnd &&
          (a.kind === "procedure-sequence" && a.members === 1 && !a.markerSide && !a.events && a.sourceEnd <= nested.source.start ||
           a.kind === "scalar-unification" && prefix?.activity ||
           // A single closed nominal procedure can select the measured
           // Before/After Event directly, without a Site or local cadence.
           a.kind === "scalar-unification" && a.procedureCadence === "owner" &&
             receivesTimedProcedureActivity(a) && openMeasuredEvent(b) &&
             nested.source.start === context.tokens[_split].sourceStart ||
           // An already saturated procedural Object can also govern an
           // adjacent bare authored Amount with its own complete cadence.
           a.kind === "scalar-unification" && a.members === 1 && a.localProcedureAnchor &&
             a.closedProcedureObject?.end === context.tokens[_split - 1].sourceEnd &&
             openMeasuredEvent(b) && !nested.actions && nested.schedule && !!nested.nominal &&
             nested.source.start === context.tokens[_split].sourceStart ||
           a.kind === "scalar-unification" && a.selectedProcedureSite === "closed" && !a.localTimeIdentity &&
             (a.pendingProcedureAdjunctEnd === undefined
               // A complete selected finite procedure can govern its adjacent
               // before/after Event without an outstanding lexical adjunct.
               ? a.members === 1 && a.siteBoundary && !a.siteBoundary.nonfinite &&
                 a.siteBoundary.actionEnd === context.tokens[_split - 1].sourceEnd
               : a.pendingProcedureAdjunctEnd > nested.source.start && a.pendingProcedureAdjunctEnd <= nested.source.end))) {
        const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.operation !== "unify" || selected.construction.kind !== "head-adjunct" ||
            selected.construction.headSide !== "left") return;
        // Carry the original activity receipt as well: an explicit Then can
        // still introduce its own Action rather than bind this nested one.
        const activity = a.kind === "scalar-unification" && b.localProcedureActivity === "open"
          ? composeScalarConstraintFields(a, b, context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd, true) : undefined;
        const value = activity ?? scalarConstraint(selected, nested.measured ? a.traits | SIGN_TRAIT_BITS.dose : a.traits,
          false, nested.schedule, false, false, "administration", a.members + nested.actions, a.owned + b.owned,
          true, end - start, false);
        const selectedManner = prefix?.activity ? true : undefined;
        const key = value.key + "|nested-administration-bound:" + nested.source.start + ":" + nested.source.end +
          (selectedManner ? ":manner" : "");
        return { ...value, nestedAdministration: { ...nested, bound: true, selectedManner }, key, countFreeKey: key };
      }
      if (a.kind === "scalar-unification" && a.type === "prn-sign" && a.prn && !a.members &&
          !(a.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.marker)) &&
          b.kind === "procedure-sequence-marker" && b.relation === AdviceRelation.Then && !b.implicit) {
        if (afterSentenceBoundary(context, start)) {
          const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
          if (selected?.construction.kind === "head-marker" && selected.construction.headSide === "left") {
            const marked = scalarConstraint(selected, a.traits | SIGN_TRAIT_BITS.marked,
              false, false, true, false, a.clause, 0, a.owned + b.owned, true,
              a.sourceWidth + b.spanEnd - b.spanStart, false);
            const key = marked.key + "|indicated-consequent";
            return { ...marked, indicatedConsequent: true, key, countFreeKey: key };
          }
        }
      }
      // The already selected Event remains a procedure-local dependency
      // when a separate measured daughter occupies the original right port.
      // The unifier, not this receipt, decides which administration is primary.
      if (a.kind === "scalar-unification" && a.nestedAdministration?.bound && independentMeasuredRecipient(b) &&
          a.nestedAdministration.source.end === context.tokens[_split - 1].sourceEnd) {
        const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.operation === "unify" && selected.construction.kind === "procedure-sequence")
          return retainProceduralAdministration(scalarConstraint(selected, b.traits,
            b.route, b.schedule, b.prn, b.cycle, b.clause, a.members + b.members, a.owned + b.owned,
            true, end - start, false));
      }
      const procedure = composeProcedureEventConstraint(a, b);
      if (procedure) return procedure;
      if (a.kind === "scalar-unification" && a.materialValence && b.kind === "procedure-material") {
        const participant = a.materialValence;
        if (participant.value !== b.participant || participant.start !== b.argumentStart ||
            participant.end !== b.argumentEnd ||
            (participant.amount ? a.pendingEnd !== b.sourceEnd : a.selectedProcedureSite !== "closed" || !a.siteBoundary) ||
            b.spanStart !== _split || b.spanEnd !== end) return;
        const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.operation !== "unify" || selected.construction.kind !== "head-adjunct" ||
            selected.construction.headSide !== "left") return;
        const result = scalarConstraint(selected, a.traits | SIGN_TRAIT_BITS.adjunct | SIGN_TRAIT_BITS.procedure,
          a.route, a.schedule, a.prn, a.cycle, a.clause, a.members, a.owned + b.owned, a.scopeOwner,
          end - start, a.preparationBinding, a.pendingStart);
        if (!participant.amount && a.siteBoundary) {
          const located = procedureSiteScalar(result, "closed", a.siteBoundary);
          return a.pendingProcedureAdjunctEnd !== undefined && a.pendingProcedureAdjunctEnd > b.argumentEnd
            ? procedureAdjunctExtent(a.localTimeIdentity ? withLocalTimeIdentity(located, a.localTimeIdentity) : located,
                a.pendingProcedureAdjunctEnd) : located;
        }
        if (a.preparationBinding && participant.amount) return withMaterialAttachment(result, b.role, participant.amount);
        const timed = a.positionedTime ? positionedCalendarSource(result) : result;
        return a.scopeCoordination ? withScopeCoordination(timed, a.scopeCoordination) : timed;
      }
      const method = composeProcedureMethodConstraint(a, b);
      if (method) return method;
      const localSite = composeLocalSiteCoordination(a, b);
      if (localSite) return localSite;
      const leftSequence = sequenceInput(a), rightSequence = sequenceInput(b);
      const appointment = (a.kind === "scalar-unification" || a.kind === "guarded-scalar") &&
        (timedFollowUp(a) || a.sequencedDirective === "trailing") ? a : undefined;
      if (rightSequence?.kind === "procedure-sequence-marker" && procedureSequenceHead(a) &&
          (rightSequence.relation === AdviceRelation.Then && (!rightSequence.implicit || a.selectedProcedureEventCadence) ||
           rightSequence.relation === AdviceRelation.Before && !rightSequence.implicit && a.kind === "scalar-unification" &&
           a.locatedMeasuredMedium && a.locatedMeasuredMedium.end <= rightSequence.sourceStart)) {
        const schema = selectSchema(a.traits, rightSequence.traits);
        if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "left") return;
        const marked = scalarConstraint(schema, a.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
          a.clause, a.members, a.owned + rightSequence.owned, false, end - start, false);
        const retained = a.kind === "guarded-scalar" ? guardedScalarDescriptor(retainLocalProcedureScope(marked)) : marked;
        const before = rightSequence.relation === AdviceRelation.Before ? a.locatedMeasuredMedium : undefined;
        const key = retained.key + "|sequenced-directive:trailing" +
          (before ? "|located-measured-medium-before:" + before.start + ":" + before.end : "");
        return { ...retained, sequencedDirective: "trailing", locatedMeasuredMedium: before, key, countFreeKey: key };
      }
      if (appointment && rightSequence?.kind === "procedure-sequence-marker" && rightSequence.implicit &&
          rightSequence.relation === AdviceRelation.Then && !(appointment.traits & SIGN_TRAIT_BITS.marked)) {
        const schema = selectSchema(appointment.traits, rightSequence.traits, undefined, undefined, false);
        if (schema?.construction.kind !== "head-marker" || schema.construction.headSide !== "left") return;
        const marked = scalarConstraint(schema, appointment.traits | SIGN_TRAIT_BITS.marked, false, false, false, false,
          appointment.clause, appointment.members, appointment.owned + rightSequence.owned, false, end - start, false);
        return procedureCadenceState(retainRegisteredFollowUp(marked, true), appointment.procedureCadence!, appointment.localCalendarSlots);
      }
      const first = !!appointment || leftSequence?.kind === "procedure-sequence" && leftSequence.markerSide === "trailing";
      const sequence = first ? leftSequence : rightSequence?.kind === "procedure-sequence" &&
        rightSequence.markerSide === "leading" ? rightSequence : undefined;
      // The recipient owns the Clock; its original prefix coordinator stays
      // available for the completed follow-up on the other side.
      const fronted = appointment && !(appointment.traits & SIGN_TRAIT_BITS.marked) &&
        b.kind === "scalar-unification" && b.displacedClock !== "prefixed-argument" &&
        b.prefixedClockBoundary?.sourceStart === context.tokens[_split].sourceStart ? b.prefixedClockBoundary : undefined;
      const marker = fronted ?? independentProcedureBoundary(sequence), measured = first ? b : a;
      // The selected scalar retains its recipient argument and can be
      // adjacent. A sparse program needs its own boundary witness.
      const proceduralPeer = appointment ?? (marker && (first ?
        marker.sourceEnd <= context.tokens[_split].sourceStart : context.tokens[_split - 1].sourceEnd <= marker.sourceStart)
        ? sequence : undefined);
      // A local nominal with its own closed Object stays advice after
      // the selected medication. An independent source delimiter is not
      // an implicit coordinator and cannot discharge a missing Amount.
      const nominalAdvice = !first && marker?.implicit && !marker.coordinates;
      const scopedMeasured = nominalAdvice && measured.kind === "scalar-unification" &&
        measured.scopeCoordination === "target" && measured.schedule && measured.members === 1 &&
        !measured.directiveScope && !measured.preparationBinding && !measured.signedNegative &&
        measured.pendingStart === undefined && measured.pendingEnd === undefined &&
        (measured.traits & SIGN_TRAIT_BITS.dose) !== 0 && (measured.traits & SIGN_TRAIT_BITS["administration-head"]) !== 0
        ? measured : undefined;
      // A methodless measured clause is the original generic Unify
      // daughter, not a lighter version of the overt Method construction.
      const bare = first && marker && !marker.implicit && !marker.coordinates &&
        locatedBareMeasuredRecipient(measured);
      const selectedRecipient = independentMeasuredRecipient(measured) || bare ? measured : scopedMeasured;
      if (proceduralPeer && selectedRecipient) {
        const measured = selectedRecipient;
        const procedureTraits = proceduralPeer.traits | (marker?.coordinates && !fronted ? SIGN_TRAIT_BITS["marked-action"] : 0);
        const measuredTraits = measured.traits | (fronted ? SIGN_TRAIT_BITS["marked-action"] : 0);
        const original = selectSchema(first ? procedureTraits : measuredTraits, first ? measuredTraits : procedureTraits,
          undefined, undefined, false);
        if (original && (marker?.coordinates ? original.construction.operation === "coordinate-actions" :
            (original.construction.kind === "procedure-sequence" || bare && original.construction.kind === "generic") &&
            original.construction.operation === "unify")) {
          const traits = proceduralPeer.kind === "procedure-sequence" && proceduralPeer.ownerClosedSite
            ? measured.traits | SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.complement : measured.traits;
          const result = scalarConstraint(original, traits, measured.route, measured.schedule, measured.prn, measured.cycle,
            measured.clause, proceduralPeer.members + measured.members, proceduralPeer.owned + measured.owned, true, end - start, false);
          return first ? retainProceduralAdministration(result) : result;
        }
      }
      // An earlier member already takes each following sentence separately.
      // Only a source-initial prohibition has no such host for its successor.
      if (!start && closedSignedSequencePeer(a) && markedSequenceSuccessor(rightSequence)) {
        const schema = selectSchema(a.traits, rightSequence.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.construction.kind !== "procedure-sequence") return;
        const ordered = scalarConstraint(schema, a.traits, false, false, false, false, a.clause,
          a.members + rightSequence.members, a.owned + rightSequence.owned, false, end - start, false);
        return signedSequence(retainIndependentAdvice(withDirectiveCoordination(ordered, "coordinated"), true));
      }
      if (leftSequence && rightSequence) {
        const sequence = composeProcedureSequenceConstraint(context, leftSequence, rightSequence, packed);
        if (sequence) {
          // An implicit delimiter can expose both ports of one nominal.
          // Keep the original coordination on the very same ordered step.
          if (a.kind === "predicate-boundary" && b.kind === "scalar-unification" && b.procedureCadence === "owner") {
            const marked = composeDirectiveCoordination(a, b);
            if (marked?.kind === "scalar-unification") return withSequenceMember(marked, sequence);
          }
          return sequence;
        }
        if (a.kind !== "implicit-then-marker" && a.kind !== "predicate-boundary" && b.kind !== "predicate-boundary") return;
      }
      if (a.kind === "prepared-transfer" &&
          (a.stage === "preparation" && b.kind === "conjunction-marker" ||
           a.stage === "marked" && b.kind === "prepared-transfer" && b.stage === "recipient")) {
        const selected = composePreparedTransferConstraint(a, b);
        return selected?.stage === "marked" && a.oralRinseAmount ? originalOralRinseAmount(selected) : selected;
      }
      // The independent material Action is already closed by its lexical
      // owner. A delimiter can mark it for the preceding preparation alone.
      // The material step can precede an overt sequence of coordinated
      // recipients. A standalone delay still belongs to its own procedure.
      const material = b.kind === "independent-actions" && b.preparation && b.activityAnchor &&
        context.clinicalCache.explicitConjunction &&
        context.clinicalCache.beforeOvertSequence?.has(context.tokens[end - 1].sourceEnd)
        ? b.activityAnchor : undefined;
      if (material && a.kind === "predicate-boundary" && a.localDelimiter && a.scalar?.kind === "scalar-unification") {
        const selected = selectSchema(a.scalar.traits, material.traits, undefined, undefined, false);
        if (selected?.construction.kind !== "head-marker" || selected.construction.headSide !== "right") return;
        const base = scalarConstraint(selected, material.traits | SIGN_TRAIT_BITS.marked,
          false, false, false, false, material.clause, 1, a.owned + material.owned, true,
          a.sourceWidth + material.sourceWidth, false);
        const key = base.key + "|prepared-cont:marked";
        return { ...base, preparedContinuation: "marked" as const, key, countFreeKey: key };
      }
      if (a.kind === "prepared-transfer" && a.stage === "preparation" && a.continuable &&
          a.scalar?.kind === "scalar-unification") {
        const marked = b.kind === "scalar-unification" && b.preparedContinuation === "marked";
        const step = marked ? b : material;
        if (step) {
          // Scalar traits omit marked-action. Only the original head-marker
          // above supplies that coordinate-actions license.
          const traits = marked ? step.traits | SIGN_TRAIT_BITS["marked-action"] : step.traits;
          const selected = selectSchema(a.scalar.traits, traits, undefined, undefined, false);
          if (!selected || (marked ? selected.construction.operation !== "coordinate-actions" :
              selected.construction.kind !== "procedure-sequence" || selected.construction.operation !== "unify")) return;
          const base = scalarConstraint(selected, (a.scalar.traits | step.traits) & ~SIGN_TRAIT_BITS.marked,
            a.scalar.route, false, false, false, a.scalar.clause, a.scalar.members + step.members,
            a.owned + step.owned, true, a.sourceWidth + step.sourceWidth, true);
          const key = base.key + "|prepared-cont:joined";
          return { ...base, preparedContinuation: "joined" as const, key, countFreeKey: key };
        }
      }
      // A coded local finding has the same authored comma inlet as an
      // indication. Its marked form is reserved for the measured Repeat
      // receiver above; an opaque tail cannot swallow an independent head.
      if (a.kind === "predicate-boundary" && b.kind === "scope-predicate" && !b.marked &&
          (!b.clinical || b.structuredCondition === "complete" && b.localPredicate) &&
          a.localDelimiter && !hasSelectedConsequent(context, end)) {
        const selected = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.kind !== "head-marker" || selected.construction.headSide !== "right") return;
        const traits = b.traits | SIGN_TRAIT_BITS.marked, owned = a.owned + b.owned;
        const sourceWidth = a.sourceWidth + b.sourceWidth;
        const key = "leading-scope-predicate:" + b.key + ":" + owned;
        return { ...b, type: selected.motherType, traits, marked: true, leadingDelimiter: true,
          sourceWidth, owned, key, countFreeKey: key };
      }
      if (a.kind === "conjunction-marker" && a.scalar && b.kind === "scope-predicate" && !b.marked &&
          !b.clinical && !b.leadingDelimiter && !b.indicationCoordination) {
        const selected = selectSchema(a.scalar.traits, b.traits, undefined, undefined, false);
        if (selected?.construction.kind !== "head-marker" || selected.construction.headSide !== "right") return;
        const traits = b.traits | SIGN_TRAIT_BITS.marked, owned = a.owned + b.owned;
        const sourceWidth = a.sourceWidth + b.sourceWidth;
        const key = "marked-indication-predicate:" + b.key + ":" + owned;
        return { ...b, type: selected.motherType, traits, marked: true, indicationCoordination: "marked",
          sourceWidth, owned, key, countFreeKey: key };
      }
      if (a.kind === "scope-predicate" && !a.marked && !a.clinical && !a.leadingDelimiter && !a.indicationCoordination &&
          b.kind === "scope-predicate" && b.indicationCoordination === "marked" &&
          closesCoordinatedIndication(context, start, end)) {
        const owned = a.owned + b.owned, sourceWidth = a.sourceWidth + b.sourceWidth;
        const key = "coordinated-indication-predicate:" + a.key + ":" + sourceWidth + ":" + owned;
        return { ...a, type: "coordination-phrase", indicationCoordination: "coordinated",
          sourceWidth, owned, key, countFreeKey: key };
      }
      // A selected local consequent delimiter can close either predicate
      // reading, without converting an indication into a restrictive guard.
      const explicitConsequent = b.kind === "procedure-sequence-marker" && b.relation === AdviceRelation.Then && !b.implicit;
      const periodConsequent = a.kind === "scope-predicate" && !a.marked && a.executable && a.localPredicate &&
        b.kind === "implicit-then-marker" && b.sentencePeriod && b.sequence && context.tokens[end] &&
        frontedConsequentMarker(context, start, _split, end) &&
        intrinsicConditionCandidatesAt(context, start).some(guard => guard.span.end === _split &&
          guard.synsem.valence.instructionCondition?.clinicalCondition?.kind === "measurement" &&
          scopePredicateConstraint(guard)?.key === a.key) ? b.sequence : undefined;
      if (a.kind === "scope-predicate" && !a.marked &&
          (periodConsequent || (b.kind === "predicate-boundary" || explicitConsequent && frontedConsequentMarker(context, start, _split, end)) &&
            (a.clinical || !a.medicationOccurrence && (b.kind === "procedure-sequence-marker" || b.localDelimiter) &&
              (a.conditionalIndication || hasSelectedConsequent(context, end))))) {
        const mark = selectSchema(a.traits, periodConsequent ? periodConsequent.traits :
          (b as PredicateBoundaryConstraint | ProcedureSequenceMarkerConstraint).traits, undefined, undefined, false);
        if (mark?.construction.kind !== "head-marker" || mark.construction.headSide !== "left") return;
        const traits = a.traits | SIGN_TRAIT_BITS.marked;
        let owned = a.owned + b.owned;
        if (explicitConsequent || periodConsequent) for (let i = _split; i < end; i++)
          owned += context.tokens[i].sourceEnd - context.tokens[i].sourceStart;
        const sourceWidth = a.sourceWidth + end - _split;
        const key = ["marked-scope-predicate", mark.motherType, traits, sourceWidth, owned, Number(!!a.clinical),
          Number(!!a.executable), Number(!!a.occurrenceAdvice), Number(a.localPredicate), Number(!!a.conditionalIndication)].join("|") +
          (periodConsequent ? "|period-consequent" : "");
        return { ...a, type: mark.motherType, traits, marked: true, sourceWidth, owned, key, countFreeKey: key,
          periodConsequent: periodConsequent ? true : undefined };
      }
      // A selected weekday can close directly against the preceding
      // administration. A following predicate still owns its dated reading.
      if (a.kind === "scalar-unification" && a.calendarHold === "marked" &&
          a.calendarNominalStart !== undefined && context.tokens[_split].sourceStart < a.calendarNominalStart &&
          b.kind === "scalar-unification" && b.calendarDay !== "governed") return;
      if (a.kind === "scalar-unification" && a.calendarHold === "targeted" &&
          !context.clinicalCache.conditionLookahead?.get(end)?.some(sign =>
            sign.synsem.valence.instructionCondition?.clinicalCondition)) {
        // The same resolved Calendar is also a possible left disjunct.
        // That original connector and the explicit signed Action own this
        // continuation; the outside standing administration does not.
        const marker = a.signedCalendarPosition && context.clinicalCache.signedCoordinationSources?.get(end);
        if (marker && marker.span.start === end && marker.synsem.cont.coordinationMarker?.coordination === "disjunction" &&
            b.kind === "scalar-unification" && a.pendingEnd === context.tokens[end - 1].sourceEnd &&
            (a.signedCalendarPosition === "window" ? b.calendarDay === "governed" :
              b.datedClockOperand || b.calendarDay === "governed")) {
          const dated = composeScalarUnificationConstraint(a, b, context.tokens[start].sourceStart, a.pendingEnd);
          if (dated?.calendarHold === "dated")
            return signedAlternativeScope(calendarState(dated, "direct-target"), "governor");
        }
        // A named recipient closes its governed Calendar before the original
        // outer marker selects the warning. Do not turn it into a scalar recipient.
        if (a.calendarSiteReference && b.kind === "scalar-unification" && b.calendarDay === "governed" &&
            a.pendingEnd === context.tokens[end - 1].sourceEnd)
          return composeScalarUnificationConstraint(a, b, context.tokens[start].sourceStart, a.pendingEnd);
        // The original Hold still owns its governed weekday before a
        // marked Follow-up. The marker and guard must close separately.
        if (!start && end + 1 < context.limit && !a.calendarSiteReference &&
            b.kind === "scalar-unification" && b.calendarDay === "governed" &&
            a.pendingEnd === context.tokens[end - 1].sourceEnd &&
            framesStartingAt(context, context.tokens[end + 1].sourceStart).some(isFollowUpAction))
          return composeScalarUnificationConstraint(a, b, context.tokens[start].sourceStart, a.pendingEnd);
        // A selected anatomical target closes on its own actual Day
        // daughter. It stays in the Utterance recipient path, never the
        // scalar scheduled recipient (which cannot select a Site sibling).
        if (a.calendarSiteReference && b.kind === "scalar-unification" &&
            (b.calendarDay === "governed" || b.calendarDay === "nominal") && b.schedule && !b.members &&
            a.pendingEnd === context.tokens[end - 1].sourceEnd) {
          const dated = composeScalarUnificationConstraint(a, b, context.tokens[start].sourceStart, a.pendingEnd);
          return dated?.calendarHold === "dated"
            ? calendarState(dated, "unmarked", undefined, a.calendarNominalStart) : undefined;
        }
        // A positioned Calendar has already selected both the Day and
        // the Time. Only a bare weekday tail still needs nominal closure.
        if (!start || end !== context.limit && !(end + 1 === context.limit && afterSentenceBoundary(context, end + 1)) ||
            a.calendarSiteReference || b.kind !== "scalar-unification" ||
            !b.schedule || b.members || a.pendingEnd !== context.tokens[end - 1].sourceEnd ||
            !(b.positionedTime && b.calendarDay) && !closedWeekdayPositionTail(context, _split, end)) return;
        const dated = composeScalarUnificationConstraint(a, b, context.tokens[start].sourceStart, a.pendingEnd);
        return dated?.calendarHold === "dated" ? calendarState(dated, "unmarked") : undefined;
      }
      if (a.kind === "scalar-unification" && (a.calendarHold === "dated" || a.calendarHold === "fronted") &&
          b.kind === "scope-predicate") {
        if (!b.clinical || b.marked) return;
        const guarded = composeScopePredicateConstraint(a, b);
        if (!guarded) return;
        const key = guarded.key + "|calendar:conditioned";
        return { ...guarded, calendarHold: "conditioned", key, countFreeKey: key } as GuardedScalarConstraint;
      }
      const calendarBoundary = a.kind === "predicate-boundary" ? a :
        a.kind === "implicit-then-marker" ? a.calendarBoundary : undefined;
      // Day and its own delimiter are already typed. Preserve the open
      // Calendar port until the actual Action arrives, irrespective of its
      // lexical head class or whether it specifies an Amount.
      if (a.kind === "scalar-unification" && a.calendarDay === "governed" && !a.members &&
          b.kind === "predicate-boundary" && b.localDelimiter && b.scalar?.kind === "scalar-unification" &&
          end < context.limit) {
        const day = composeScalarUnificationConstraint(a, b.scalar, context.tokens[start].sourceStart,
          context.tokens[end - 1].sourceEnd);
        if (day?.type === "head-marker-phrase") return calendarDaySource(day, "delimited");
      }
      if (a.kind === "scalar-unification" && b.kind === "scalar-unification" &&
          (a.calendarDay === "delimited" ? admissibleFrontedCalendarAction(b) :
            frontedWeekdayDaughter(a) && openWeekdayAction(b) &&
            (end === context.limit || end + 1 === context.limit && afterSentenceBoundary(context, end + 1)))) {
        const schema = selectSchema(a.traits, b.traits, undefined, undefined, false);
        if (schema?.construction.operation !== "unify" || schema.motherType !== "clause-sign") return;
        return calendarState(scalarConstraint(schema, b.traits | SIGN_TRAIT_BITS.adjunct | SIGN_TRAIT_BITS["clinical-adjunct"],
          false, false, false, false, b.clause, 1, a.owned + b.owned, true, end - start, false,
          undefined, undefined, "target", b.signedNegative), "fronted");
      }
      const frontedCalendarSeparator = a.kind === "implicit-then-marker" ||
        a.kind === "predicate-boundary" && a.localDelimiter && a.sequence?.implicit;
      if (calendarBoundary && b.kind === "scalar-unification" &&
          (b.calendarHold === "targeted" || b.calendarHold === "fronted" && frontedCalendarSeparator)) {
        const schema = selectSchema(calendarBoundary.traits, b.traits, undefined, undefined, false);
        if (schema?.motherType !== "head-marker-phrase") return;
        return calendarState(scalarConstraint(schema, b.traits | SIGN_TRAIT_BITS.marked,
          false, false, false, false, b.clause, 1, calendarBoundary.owned + b.owned, true,
          calendarBoundary.sourceWidth + b.sourceWidth, false, undefined, b.pendingEnd, "target"),
          b.calendarHold === "fronted" ? "selected" : "marked",
          (a.kind === "implicit-then-marker" || b.calendarHold === "fronted" && frontedCalendarSeparator) ? true : undefined,
          b.calendarNominalStart);
      }
      if (b.kind === "scalar-unification" && (b.calendarHold === "selected" || b.calendarHold === "direct-target") &&
          a.kind === "scalar-unification") {
        const direct = b.calendarHold === "direct-target";
        if (b.calendarSiteReference || a.members !== 1 || !a.schedule || !a.scopeOwner || a.pendingEnd !== undefined ||
            a.preparationBinding || direct && a.directiveScope || !(a.traits & SIGN_TRAIT_BITS.dose) ||
            !(a.traits & SIGN_TRAIT_BITS["administration-head"])) return;
        // The original schema selects a direct or explicitly sequenced pair
        // as is. Only the marked coordination contributes a marked Action.
        const sequence = direct || b.calendarSequence;
        const traits = sequence ? b.traits : b.traits | SIGN_TRAIT_BITS["marked-action"];
        const schema = selectSchema(a.traits, traits, undefined, undefined, false);
        if (!schema || (sequence ? schema.construction.kind !== "procedure-sequence" ||
            schema.construction.operation !== "unify" : schema.construction.operation !== "coordinate-actions")) return;
        return calendarState(scalarConstraint(schema, a.traits | b.traits, a.route, true, a.prn, a.cycle,
          a.clause, a.members + b.members, a.owned + b.owned, true, a.sourceWidth + b.sourceWidth, false),
          direct ? "direct-attached" : "attached", b.calendarSequence);
      }
      // For independently closed guarded clauses under the same overt
      // conjunction, append the next guarded clause to the left prefix.
      // A right-hand group would repeat the same links and scope owners:
      // the original operation cannot expand a guard over an explicitly
      // guarded sister. No dependent, OR, or open local argument is folded.
      if (a.kind === "conjunction-marker" && b.kind === "guarded-scalar" &&
          b.localProcedureScope && b.directiveCoordination === "coordinated" &&
          !b.scopedProcedureLink && !b.outgoingScopedProcedureLink) return;
      const scoped = scopedProcedureJoin(a, b,
        context.tokens[start].sourceStart, context.tokens[_split].sourceStart, context.tokens[end - 1].sourceEnd);
      if (scoped) return scoped;
      if (a.kind === "scalar-unification" && a.repeatAlternative && !a.members &&
          b.kind === "scalar-unification" && (b.directiveCoordination === "ancillary" || b.selectedProcedureSite === "closed") && b.members === 1)
        return markAncillaryPeer(a, b);
      // A preparation source may retain a second, independently
      // certified signed port. The original transfer remains available.
      const signedLeft = a.kind === "prepared-transfer" && a.scalar ? a.scalar : a;
      const signedRight = b.kind === "prepared-transfer" && b.scalar ? b.scalar : b;
      const signed = composeSignedAlternative(signedLeft, signedRight);
      if (signed) return signed;
      // A marker, even when carried by the preceding Action's Site, cannot
      // discharge the signed peer. Its actual Directive supplies polarity
      // through the registered coordination above.
      if (signedLeft.kind === "scalar-unification" && signedRight.kind === "scalar-unification" &&
          ((signedLeft.signedAlternative === "connector" || signedLeft.siteCoordinator && !signedLeft.members) &&
            (signedRight.signedAlternative === "action" || signedRight.signedAlternative === "peer") ||
           signedRight.signedAlternative === "connector" && (signedLeft.signedAlternative === "action" || signedLeft.signedAlternative === "peer"))) return;
      const advised = measuredActionWithIndependentAdvice(a, b);
      if (advised) return advised;
      // Ordinary head-marker unification has a single unresolved marker.
      // A new explicit marker cannot be the same occurrence as one already
      // open on the disjoint daughter. Specific signed composition ran above.
      if (actionOperator(a) && b.kind === "scalar-unification" && b.directiveCoordination === "marked-ancillary" ||
          actionOperator(b) && a.kind === "scalar-unification" && a.directiveCoordination === "marked-ancillary") return;
      const coordination = composeDirectiveCoordination(a, b, context.clinicalCache.scopedSignedRoots?.has(start));
      if (coordination) return coordination;
      const leftScalar = scalarInput(a), rightScalar = scalarInput(b);
      // An explicitly selected sublingual Route can close the original
      // single tablet's own in-situ dissolution. It is not a material
      // preposition and does not supply an independently measured owner.
      if (a.kind === "prepared-transfer" && a.stage === "preparation" && a.continuable &&
          !a.route && b.kind === "scalar-unification" && b.type === "route-sign" && b.route &&
          leftScalar?.kind === "scalar-unification" && (start === 0 || afterSentenceBoundary(context, start))) {
        const terminal = (boundary: number) => boundary === context.limit ||
          boundary + 1 === context.limit && afterSentenceBoundary(context, context.limit);
        const hasLocalNeed = !terminal(end) && prnAt(context, end).some(sign => {
          const { prn, instructionCondition } = sign.synsem.valence;
          return sign.type === "prn-sign" && terminal(sign.span.end) && !!prn?.enabled && !prn.conditional &&
            prn.sourceRange?.start === context.tokens[end].sourceStart &&
            prn.sourceRange.end === context.tokens[sign.span.end - 1].sourceEnd && !instructionCondition?.clinicalGuard;
        });
        const original = selectedActionValenceAt(context, context.tokens[start].sourceStart,
          context.tokens[start].sourceEnd);
        const action = original?.frame;
        const dose = original?.dose, amount = dose?.actionBinding?.argument;
        const route = context.clinicalCache.routeLookahead?.get(_split)?.filter(sign =>
          sign.type === "route-sign" && sign.span.end === end);
        if ((terminal(end) || hasLocalNeed) && action && !action.polarity && !action.modality && dose?.unit === "tab" &&
            dose.actionBinding?.preparation && amount?.span &&
            amount.span.end === context.tokens[_split - 1].sourceEnd &&
            action.args.every(arg => arg === amount || arg.role === AdviceArgumentRole.Object &&
              equalStructuredValues(arg.span, amount.span)) &&
            route?.length && route.every(sign => {
              const actual = sign.synsem.head.route;
              return actual?.code === RouteCode["Sublingual route"] && !actual.productFormKey &&
                actual.sourceRange?.start === context.tokens[_split].sourceStart &&
                actual.sourceRange.end === context.tokens[end - 1].sourceEnd && !sign.warnings?.length;
            })) {
          const selected = selectSchema(leftScalar.traits, b.traits, undefined, undefined, false);
          if (selected?.construction.operation === "unify" && selected.motherType === "clause-sign")
            return scalarConstraint(selected, leftScalar.traits | b.traits, true, false, false, false,
              leftScalar.clause ?? b.clause, 1, a.owned + b.owned, true, end - start, true);
        }
      }

      // The same original Action can take a following recurrence or a
      // preceding Point. Neither becomes a scheduling point for a dose.
      if (a.kind === "scalar-unification" && a.displacedClock === "signed-recipient" &&
          b.kind === "scalar-unification" && b.procedureCadence === "operand") {
        // The generic signed argument also represents a fronted Clock.
        // Preserve the actual recurrence proof at the receiving boundary.
        const closed = prohibitedModifier(a, b, a, ProhibitionSlot.Time);
        if (!closed) return;
        const followed = context.clinicalCache.signedModifierLinks?.governors.get(end)?.has(start);
        const role = followed ? "governor" : a.signedAlternative;
        return procedureCadenceState(role ? signedAlternativeScope(closed, role) : closed, "bound");
      }
      if (a.kind === "scalar-unification" && a.displacedClock === "point" &&
          b.kind === "scalar-unification" && (receivesProhibitionModifier(b) || b.displacedClock === "signed-recipient" || receivesSharedSignedClock(b)))
        return prohibitedModifier(a, b, b, ProhibitionSlot.Time);
      if (a.kind === "scalar-unification" && (a.displacedClock === "delimited" || a.displacedClock === "delimited-point")) {
        if (b.kind !== "scalar-unification" || (b.members !== 1 && !receivesSharedSignedClock(b)) || !b.scopeOwner) return;
        if (receivesProhibitionModifier(b) || a.displacedClock === "delimited-point" && (b.displacedClock === "signed-recipient" || receivesSharedSignedClock(b)))
          return prohibitedModifier(a, b, b, ProhibitionSlot.Time);
        if (a.displacedClock === "delimited-point" || b.directiveScope || !(b.traits & SIGN_TRAIT_BITS["administration-head"])) return;
        // Genuine OR must be distributed by its original Utterance receiver.
        if (a.clockRecipientScope && (a.clockChoiceOperand === "closed" ||
            !(b.traits & SIGN_TRAIT_BITS.dose) || b.preparationBinding)) return;
      }
      if (a.kind === "scalar-unification" && (a.displacedClock === "argument" || a.displacedClock === "point") && b.kind === "predicate-boundary") {
        const next = end < context.limit && context.tokens[end];
        if (!b.localDelimiter || b.scalar?.kind !== "scalar-unification" || !next) return;
        const targets = framesStartingAt(context, next.sourceStart);
        const signed = a.displacedClock === "point" && targets.some(frame => frame.polarity === AdvicePolarity.Negate);
        // A closed absolute point (or typed group of points) can use the
        // same original delimiter before a separately authored Amount.
        const measured = a.displacedClock === "point" && a.positionedTime &&
          targets.some(frame => !frame.polarity && !frame.modality && !!selectedActionDoseArgument(frame));
        if (!targets.length || a.displacedClock === "point" && !signed && !measured) return;
        const closed = composeScalarUnificationConstraint(a, b.scalar, context.tokens[start].sourceStart,
          context.tokens[end - 1].sourceEnd);
        if (closed?.type !== "head-marker-phrase") return;
        let value = clockSourceRole(closed, a.displacedClock === "point" && signed ? "delimited-point" : "delimited");
        if (measured && !signed) {
          const suffix = "|administration-clock";
          value = { ...value, clockRecipientScope: "administration", key: value.key + suffix, countFreeKey: value.countFreeKey + suffix };
        }
        if (a.clockChoiceOperand !== "closed") return value;
        return withClockChoiceEdge(value, "closed", a.clockChoiceLink);
      }

      if (a.kind === "predicate-boundary" && a.localDelimiter && a.scalar?.kind === "scalar-unification" &&
          b.kind === "scalar-unification" && b.displacedClock === "argument") {
        const marked = composeScalarUnificationConstraint(a.scalar, b, context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd);
        if (marked?.type === "head-marker-phrase") {
          const value = clockSourceRole(marked, "prefixed-argument"), boundary = a.sequence;
          return boundary?.implicit && boundary.coordinates ? withPrefixedClockBoundary(value, boundary) : value;
        }
      }
      if (a.kind === "predicate-boundary" &&
          !(b.kind === "scalar-unification" && b.schedule && b.members === 0 &&
            !(b.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS["administration-head"] | SIGN_TRAIT_BITS.marked)) &&
            !b.directiveScope)) return;
      if (leftScalar && rightScalar) {
        const frontedWarning = leftScalar.kind === "scope-predicate" &&
          selectedFrontedWarning(context, start, _split, end, leftScalar, rightScalar);
        if (rightScalar.kind === "scalar-unification" && rightScalar.localProcedureScopeTarget &&
            leftScalar.kind === "scope-predicate" && !leftScalar.marked &&
            !(leftScalar.clinical && leftScalar.localPredicate &&
              (start === 0 || frontedWarning || witnessedFrontedTarget(context, start, _split, end)))) return;
        // Each independent command already owns the complete recurrence
        // up to the next label. It cannot join that label as one adjunct.
        const series = context.clinicalCache.periodSeries;
        if (series?.kind === "independent" && series.local && series.starts.has(_split) &&
            leftScalar.kind !== "scope-predicate" && rightScalar.kind !== "scope-predicate" &&
            leftScalar.schedule && rightScalar.schedule && !leftScalar.members &&
            !(leftScalar.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marker | SIGN_TRAIT_BITS.marked))) return;
        if (leftScalar.kind === "scalar-unification" && !leftScalar.members &&
            (leftScalar.type === "dose-sign" && rightScalar.kind === "scalar-unification" &&
              rightScalar.type === "connector-sign" && registeredGuardOwnsScalarLink(context, start, end) ||
             leftScalar.type === "connector-sign" && rightScalar.kind === "guarded-scalar" &&
              rightScalar.measuredClinicalScope && registeredGuardOwnsScalarLink(context, start, _split)))
          return;
        if (leftScalar.kind === "scalar-unification" && !leftScalar.members &&
            !(leftScalar.traits & SIGN_TRAIT_BITS["administration-head"]) &&
            rightScalar.kind === "scalar-unification" && rightScalar.scopeOwner &&
            rightScalar.traits & SIGN_TRAIT_BITS.dose && !rightScalar.preparationBinding &&
            scalarCrossesMeasuredGuard(context, start, _split, end))
          return;
        if (leftScalar.kind === "scalar-unification" && leftScalar.type === "prn-sign" && leftScalar.prn &&
            !leftScalar.members && !(leftScalar.traits & (SIGN_TRAIT_BITS.dose | SIGN_TRAIT_BITS.marked | SIGN_TRAIT_BITS.marker)) &&
            rightScalar.kind === "scalar-unification" && rightScalar.type === "head-marker-phrase" && rightScalar.prn &&
            !rightScalar.members && !(rightScalar.traits & SIGN_TRAIT_BITS.dose) && !!(rightScalar.traits & SIGN_TRAIT_BITS.marked) &&
            closesCoordinatedIndication(context, start, end)) {
          return scalarConstraint("coordination-phrase", leftScalar.traits, false, false, true, false,
            leftScalar.clause, 0, leftScalar.owned + rightScalar.owned, false,
            leftScalar.sourceWidth + rightScalar.sourceWidth, false);
        }
        // A bare site inside a signed disjunction belongs to that
        // prohibition, not to a new positive administration.
        if (rightScalar.kind === "scalar-unification" && rightScalar.localProcedureActivity === "open" &&
            leftScalar.kind === "scalar-unification" && leftScalar.traits & SIGN_TRAIT_BITS.site &&
            !(leftScalar.traits & SIGN_TRAIT_BITS.dose) && context.clinicalCache.signedCoordinationIncoming?.has(start)) return;
        const condition = leftScalar.kind === "scope-predicate" ? leftScalar :
          rightScalar.kind === "scope-predicate" ? rightScalar : undefined;
        if (condition && (leftScalar.kind !== "scope-predicate" && leftScalar.unmeasuredLimit ||
            rightScalar.kind !== "scope-predicate" && rightScalar.unmeasuredLimit) &&
            !initialConditionTarget(leftScalar === condition ? start : _split, leftScalar === condition ? _split : start,
              !!condition.conditionalIndication, context.tokens)) return;
        // A new command can stand alone. A locally delimited follow-up
        // still has its prior recipient and must retain that attachment.
        const initial = leftScalar.kind === "scope-predicate"
          ? start === 0 || afterSentenceBoundary(context, start)
          : rightScalar.kind === "scope-predicate" && (start === 0 ||
            isSentenceBoundaryChar(context.state.input, context.tokens[start - 1].sourceStart));
        let scalarLeft = leftScalar;
        // Only an actual complete Event can exercise the selected cadence
        // owner's port. A continuing temporal conjunction remains with its
        // authored coordinator, not a second execution of this Amount.
        if (leftScalar.kind === "scalar-unification" && leftScalar.localBoundedCadence &&
            rightScalar.kind === "scalar-unification" && rightScalar.type === "event-complement-phrase" &&
            rightScalar.eventTail === "whole" && rightScalar.boundedEventMeasure?.kind === "supply" &&
            !rightScalar.boundedEventMeasure.compoundEventEnd && !rightScalar.schedule && !rightScalar.members &&
            leftScalar.localBoundedCadence.start === context.tokens[_split].sourceStart &&
            (end === context.limit || isSentenceBoundaryChar(context.state.input, context.tokens[end].sourceStart)))
          scalarLeft = withBoundedEventMeasure(leftScalar, leftScalar.localBoundedCadence);
        const result = composeScalarScopeConstraint(scalarLeft, rightScalar,
          context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd,
          initial,
          leftScalar.kind !== "scope-predicate" && !!leftScalar.localProcedureAnchor &&
          rightScalar.kind !== "scope-predicate" && rightScalar.localProcedureActivity === "open" &&
          independentActivityAnchor(context, start, _split),
          leftScalar.kind === "scope-predicate" && (frontedWarning || witnessedFrontedTarget(context, start, _split, end) ||
            !initial && rightScalar.kind !== "scope-predicate" && rightScalar.followUp &&
            directiveSurfaceLicensed(context.tokens, start)));
        if (result?.kind === "scalar-unification" && leftScalar.kind === "scalar-unification" &&
            leftScalar.displacedClock === "signed-recipient" && rightScalar.kind === "scalar-unification" &&
            rightScalar.localProcedureActivity === "open" && context.clinicalCache.signedModifierLinks?.governors.get(end)?.has(start))
          return signedAlternativeScope(result, "governor");
        if (result?.kind === "guarded-scalar" && !result.members && result.prn && !result.directiveScope &&
            !result.signedNegative && !result.route && !result.cycle && !result.preparationBinding) {
          if (!result.schedule && leftScalar.kind === "scalar-unification" &&
              leftScalar.type === "dose-sign" && !leftScalar.schedule && rightScalar.kind === "scope-predicate" &&
              rightScalar.explicitNeed && rightScalar.conditionalIndication && !rightScalar.clinical && !rightScalar.marked &&
              context.clinicalCache.lexicalAmountEnd?.get(context.tokens[start].sourceStart) === context.tokens[_split - 1].sourceEnd)
            return measuredNeedCourse(result, "need",
              { start: context.tokens[start].sourceStart, end: context.tokens[_split - 1].sourceEnd });
          if (result.schedule && leftScalar.kind === "guarded-scalar" && leftScalar.repeatNominal &&
              leftScalar.measuredNeedCourse?.stage === "need" && rightScalar.kind === "scalar-unification" &&
              rightScalar.courseQualifier)
            return measuredNeedCourse(result, "body", leftScalar.repeatNominal,
              { start: context.tokens[_split].sourceStart, end: context.tokens[end - 1].sourceEnd });
        }
        // After the original join selects a bare cadence on one measured
        // owner, expose a single optional receiving port at the immediately
        // adjacent measure. Until a full original Event exercises it, the
        // Action has not acquired a new argument or scheduling constraint.
        if (result?.kind === "scalar-unification" && result.type === "head-adjunct-phrase" &&
            independentMeasuredRecipient(result) && leftScalar.kind === "scalar-unification" &&
            independentMeasuredRecipient(leftScalar) && !leftScalar.schedule && !leftScalar.prn &&
            !leftScalar.signedNegative && !leftScalar.boundedEventMeasure &&
            rightScalar.kind === "scalar-unification" && rightScalar.type === "schedule-sign" &&
            rightScalar.procedureCadence === "operand" && !rightScalar.localCalendarSlots &&
            end < context.limit && resolveActionRelationSurface(normalizeTokenLower(context.tokens[end])) === AdviceRelation.Within) {
          const quantity = eventOffsetQuantityAt(context, end);
          if (quantity?.bound === "maximum" && quantity.minutes !== undefined) {
            const start = context.tokens[end].sourceStart;
            const through = context.tokens[quantity.next - 1].sourceEnd;
            const key = result.key + "|local-bounded-cadence:" + start + ":" + through;
            return { ...result, key, countFreeKey: key, localBoundedCadence: {
              kind: "demand", start, end: through, value: quantity.value, unit: quantity.unit
            } };
          }
        }
        if (frontedWarning && result?.kind === "guarded-scalar" && result.localProcedureScope) {
          return withTerminalStandaloneWarning(result, { start: context.tokens[start].sourceStart,
            end: context.tokens[end - 1].sourceEnd });
        }
        if (result?.kind === "scalar-unification" && !result.members && result.schedule &&
            leftScalar.kind !== "scope-predicate" && rightScalar.kind !== "scope-predicate" &&
            (leftScalar.competingRepeatPosition || rightScalar.competingRepeatPosition))
          return competingRepeatPosition(result);
        if (result?.kind === "scalar-unification" && result.members === 1 && result.schedule &&
            (result.positionedTime || result.attachedInstructionAdjunct === "note") &&
            !result.directiveScope && !result.cycle && leftScalar.kind === "scalar-unification" &&
            rightScalar.kind === "scalar-unification" && !rightScalar.members && !rightScalar.competingRepeatPosition &&
            leftScalar.providerRepeatPosition) {
          const source = leftScalar.providerRepeatPosition;
          const boundary = context.tokens[end - 1].sourceEnd;
          const ready = source.selected || rightScalar.positionedTime;
          const retainsManner = source.selected && rightScalar.closedAdministrationStyle && result.attachedInstructionAdjunct === "note";
          if (ready && boundary <= source.end && (rightScalar.schedule || rightScalar.type === "prn-sign" || retainsManner)) {
            if (result.prn && boundary === source.end && result.pendingEnd === undefined)
              return repeatState(result, RepeatFields.Scheduled);
            if (!result.prn) return providerRepeatPosition(retainsManner && !result.positionedTime
              ? positionedCalendarSource(result) : result, source.end, true);
          }
        }
        if (result?.kind === "scalar-unification" && result.type === "clause-sign" && result.schedule && !result.members &&
            !result.cycle && leftScalar.kind === "scalar-unification" && rightScalar.kind === "scalar-unification") {
          const aWindow = leftScalar.repeatModifier, bWindow = rightScalar.repeatModifier;
          // Need + cadence is the original local daughter in this order
          // as well as the directly attached cadence before the choice.
          if ((bWindow === RepeatFields.Cadence || !bWindow && rightScalar.procedureCadence === "operand") &&
              leftScalar.procedureCadence === "manner" && result.prn && !aWindow && repeatChoiceLink(context, end))
            return withRepeatModifier(result, RepeatFields.Cadence);
          if (aWindow && bWindow && !(aWindow & bWindow)) {
            const parts = aWindow | bWindow;
            if ((parts & RepeatFields.Origin) && !(parts & ~indicatedRepeatTiming) &&
                (end === context.limit && result.prn || !result.prn && pendingRepeatIndication(context, end)))
              return withRepeatModifier(result, parts);
          }
          if (aWindow && !(aWindow & ~indicatedRepeatTiming) && !leftScalar.prn &&
              result.prn && rightScalar.procedureCadence === "manner") {
            const ordinal = leftScalar.repeatOrdinalDuration;
            if (ordinal && ordinal.end === context.tokens[_split - 1].sourceEnd &&
                (end === context.limit || afterSentenceBoundary(context, end + 1)))
              return withRepeatOrdinalDuration(withRepeatModifier(result, aWindow), ordinal);
            if (end === context.limit || aWindow === RepeatFields.Cadence && terminalRepeatCount(context, end))
              return withRepeatModifier(result, aWindow);
          }
        }
        if (result?.kind === "scalar-unification" && result.type === "clause-sign" && !result.members &&
            !result.prn && !result.cycle && leftScalar.kind === "scalar-unification" && rightScalar.kind === "scalar-unification") {
          const elapsed = rightScalar.frontedElapsed || rightScalar.elapsedPoint;
          const pointAmount = context.clinicalCache.repeatDaughters?.explicitElapsedNominals?.get(context.tokens[start].sourceStart);
          if (pointAmount && elapsed && result.schedule && end === pointAmount.pointEnd &&
              leftScalar.type === "dose-sign" && !leftScalar.schedule &&
              pointAmount.amountEnd === context.tokens[_split - 1].sourceEnd &&
              context.clinicalCache.lexicalAmountEnd?.get(pointAmount.nominal.start) === pointAmount.nominal.end)
            return withRepeatModifier(withRepeatNominal(result, pointAmount.nominal), RepeatFields.Elapsed);
          const leftFields = leftScalar.repeatModifier;
          // The recurrence branch consumes a selected cadence operand. An
          // independently authored Amount has no such operand; its proof
          // starts at the exact lexical nominal or the pure elapsed point.
          if (elapsed && leftFields === RepeatFields.Cadence && leftScalar.procedureCadence === "operand" &&
              context.clinicalCache.repeatDaughters?.procedureAlternatives?.has(end))
            return withRepeatModifier(result, repeatCadenceAndOffset);
          const finite = rightScalar.repeatModifier === RepeatFields.Count;
          const elapsedCount = finite && (leftScalar.frontedElapsed || leftScalar.elapsedPoint) && !leftScalar.members;
          const amountElapsed = finite && leftFields === RepeatFields.Elapsed && leftScalar.repeatNominal;
          const bareAmount = leftFields !== RepeatFields.Cadence && leftScalar.type === "dose-sign" && !leftScalar.schedule &&
            (elapsed || rightScalar.repeatModifier === elapsedTotal);
          if (result.schedule && start && (elapsedCount || bareAmount || amountElapsed)) {
            const nominal = independentlyMeasuredElapsedRepeat(context);
            if (nominal) {
              if (elapsedCount) return withRepeatModifier(result, elapsedTotal);
              const startsAtAmount = bareAmount && nominal.start === context.tokens[start].sourceStart &&
                nominal.end === context.tokens[_split - 1].sourceEnd;
              if (startsAtAmount || amountElapsed && amountElapsed.start === nominal.start && amountElapsed.end === nominal.end)
                return withRepeatModifier(withRepeatNominal(result, nominal),
                  elapsed ? RepeatFields.Elapsed : elapsedTotal);
            }
          }
          const clock = leftScalar.calendarDay === "governed" ? rightScalar : rightScalar.calendarDay === "governed" ? leftScalar : undefined;
          if (clock?.displacedClock === "argument" && (clock.type === "schedule-sign" ||
              clock.type === "event-complement-phrase") || clock?.type === "schedule-sign" &&
              clock.displacedClock === "point" && clock.localTimeIdentity) {
            const datedClockOperand = clock.type === "event-complement-phrase" ? "displaced" : "schedule";
            const suffix = datedClockOperand === "schedule" ? "|dated-clock" : "|dated-displaced-clock";
            return { ...result, datedClockOperand, key: result.key + suffix, countFreeKey: result.countFreeKey + suffix };
          }
        }
        // The existing scalar join selects the complete recurrence. Expose
        // its exact daily position only to the already selected Repeat Amount.
        if (result?.kind === "scalar-unification" && result.type === "clause-sign" && result.schedule &&
            !result.members && !result.prn && !result.route && leftScalar.kind === "scalar-unification" &&
            rightScalar.kind === "scalar-unification") {
          const first = leftScalar.measuredRepeatPosition, second = rightScalar.measuredRepeatPosition;
          if (first === "cadence" && second === "position" ||
              (first === "position" || first === "related-position" || first === "clock-position") && second === "cadence" ||
              first === "meal-position" && (second === "cadence" || second === "counted-cadence"))
            return measuredRepeatPosition(result, "positioned-cadence");
        }
        if (result?.kind === "scalar-unification" && !result.members && !result.route && !result.prn &&
            leftScalar.kind === "scalar-unification" && leftScalar.type === "dose-sign" && !leftScalar.members &&
            rightScalar.kind === "scalar-unification" && !rightScalar.members &&
            (rightScalar.repeatModifier && boundedRepeatSchedule(rightScalar.repeatModifier) ||
             rightScalar.measuredRepeatPosition === "positioned-cadence") && !leftScalar.schedule &&
            context.clinicalCache.lexicalAmountEnd?.get(context.tokens[start].sourceStart) === context.tokens[_split - 1].sourceEnd) {
          // The governor selects this Amount, not the entire surrounding Schedule.
          const nominal = withRepeatNominal(result,
            { start: context.tokens[start].sourceStart, end: context.tokens[_split - 1].sourceEnd });
          return rightScalar.measuredRepeatPosition === "positioned-cadence"
            ? measuredRepeatPosition(nominal, "positioned-amount") : nominal;
        }
        if (result?.kind === "scalar-unification" && result.type === "head-marker-phrase" &&
            a.kind === "predicate-boundary" && a.localDelimiter && rightScalar.kind === "scalar-unification" &&
            rightScalar.type === "schedule-sign" && !rightScalar.members && rightScalar.repeatModifier)
          return withRepeatModifier(result, rightScalar.repeatModifier);
        if (result?.kind === "scalar-unification" && leftScalar.kind === "scalar-unification" &&
            leftScalar.displacedClock === "prefixed-argument" && leftScalar.prefixedClockBoundary &&
            rightScalar.kind === "scalar-unification" && independentMeasuredRecipient(rightScalar) &&
            result.type === "head-adjunct-phrase")
          return withPrefixedClockBoundary(result, leftScalar.prefixedClockBoundary);
        if (result?.kind === "scalar-unification" && leftScalar.kind === "scalar-unification" &&
            (leftScalar.displacedClock === "delimited" || leftScalar.displacedClock === "argument" &&
             rightScalar.kind === "scalar-unification" && rightScalar.members === 1 && rightScalar.scopeOwner &&
             (rightScalar.traits & SIGN_TRAIT_BITS.dose) && (rightScalar.traits & SIGN_TRAIT_BITS["administration-head"]) &&
             !rightScalar.directiveScope && !rightScalar.preparationBinding && !rightScalar.signedAlternative &&
             result.type === "head-adjunct-phrase")) {
          const selected = clockSourceRole(result, "selected");
          if (!leftScalar.clockRecipientScope) return selected;
          const suffix = "|administration-clock";
          return { ...selected, clockRecipientScope: leftScalar.clockRecipientScope,
            key: selected.key + suffix, countFreeKey: selected.countFreeKey + suffix };
        }
        if (result?.kind === "scalar-unification" && leftScalar.kind === "scalar-unification" && rightScalar.kind === "scalar-unification" &&
            leftScalar.displacedClock && rightScalar.displacedClock) {
          const role = continuedClockRole(leftScalar, rightScalar, result);
          if (role) {
            let clockResult = clockSourceRole(result, role);
            if (role === "open-argument") {
              const side = leftScalar.displacedClock === "link" ? "left" : "right";
              const key = clockResult.key + "|clock-link-side:" + side;
              clockResult = { ...clockResult, directionalClockLinkSide: side, key, countFreeKey: key };
            }
            const original = role === "argument" && (leftScalar.displacedClock === "open-argument" ||
              rightScalar.displacedClock === "open-argument") ? directionalGroupValue(clockResult) : clockResult;
            // Keep the disjunctive linker on its own actual Clock daughter.
            // A lexical list denotes a single operand; a structural OR closes
            // only after its other real position has been joined.
            const open = (role === "open-point" || role === "open-argument") && (leftScalar.signedAlternative === "connector" ||
              rightScalar.signedAlternative === "connector");
            const closed = (role === "point" || role === "argument") && (leftScalar.clockChoiceOperand === "open" ||
              rightScalar.clockChoiceOperand === "open");
            if (open || closed) {
              const marker = open && (leftScalar.originalCoordinationMarker ?? rightScalar.originalCoordinationMarker);
              const link = marker && !marker.implicit && marker.coordination === "disjunction" ? marker.sourceRange :
                closed ? leftScalar.clockChoiceLink ?? rightScalar.clockChoiceLink : undefined;
              return withClockChoiceEdge(original, open ? "open" : "closed", link);
            }
            return original;
          }
        }
        if (result?.kind === "scalar-unification") {
          const manner = leftScalar.kind === "scalar-unification" && leftScalar.localArgument;
          if (manner && manner.mode === "available" && manner.afterSite &&
              rightScalar.kind === "scalar-unification" && !!(rightScalar.traits & SIGN_TRAIT_BITS.site) &&
              result.type === "head-complement-phrase" && result.traits & SIGN_TRAIT_BITS.dose &&
              context.tokens[_split].sourceStart <= manner.afterSite.start &&
              context.tokens[end - 1].sourceEnd === manner.afterSite.end &&
              context.tokens[end]?.sourceStart === manner.argument.start)
            return withLocalArgumentPort(result, { ...manner, mode: "required", afterSite: undefined });
          const sequence = siteOnlySequenceReceipt(context, result, start, end);
          if (sequence) return { ...result, procedureSequence: sequence };
        }
        return result;
      }
      if (a.kind === "implicit-then-marker" && b.kind === "independent-actions")
        return leadingImplicitActionConstraint(b);
      if (a.kind !== "independent-actions" || b.kind !== "independent-actions" ||
          a.incoming || a.terminal || !b.incoming || a.site && b.site && !(a.groundedSite && b.groundedSite) || a.clause !== b.clause) return;
      return actionConstraint("coordination-phrase", a.members + b.members, a.site || b.site, false, b.terminal, a.clause, a.owned + b.owned,
        a.amountFree && b.amountFree, a.preparation && b.preparation, b.site ? b.treatment : a.treatment,
        composeIndependentActionTechnique(a.technique, b.technique, a.members, b.members),
        a.commandRole | b.commandRole, a.eventsInherited && b.eventsInherited, false, b.site ? b.groundedSite : a.groundedSite);
    }
  };
}

/** Seal the continuation interface of separately closed procedure scopes.
 * Local ambiguities still compete; only an exterior association proved
 * redundant by the original scope and conjunction roles is absent. */
export function scopedLocalCoverage(context: HpsgClauseContext,
  starts: readonly (readonly { sign?: HpsgSign }[] | undefined)[],
  production: HpsgRestrictedProduction<HpsgClauseContext>, origin = 0): ReturnType<typeof sealOrderedPrefix> | undefined {
  const { limit } = context;
  type Term = ReturnType<typeof production.classify>;
  type Candidate = { active: NonNullable<Term>; end: number };
  const classified: Array<Candidate[] | undefined> = [];
  function candidates(start: number): Candidate[] {
    let row = classified[start];
    if (!row) {
      classified[start] = row = [];
      for (const { sign } of starts[start] ?? []) {
        if (!sign) continue;
        const active = production.classify(context, sign, 0);
        if (active) row.push({ active, end: sign.span.end });
      }
    }
    return row;
  }
  function unique(start: number, accepts: (value: NonNullable<Term>) => boolean): Candidate | undefined {
    let one: Candidate | undefined;
    for (const entry of candidates(start)) {
      if (!accepts(entry.active)) continue;
      if (one && (one.end !== entry.end || one.active.key !== entry.active.key)) return;
      one = entry;
    }
    return one;
  }
  type Scalar = ScalarUnificationConstraint;
  const scalar = (t: NonNullable<Term>) => t as Scalar;
  const cells: Array<{ start: number; end: number; linkEnd: number }> = [];
  let material: boolean | undefined;
  let operator: "conjunction" | "disjunction" | "sequence" | undefined;
  let prefix: NonNullable<Term> | undefined, separator: Candidate | undefined;
  let scopePrefix: NonNullable<Term> | undefined, adjacentScopes = false;
  let start = origin;
  while (start < limit) {
    const predicates: Candidate[] = [];
    const indexed = context.clinicalCache.frontedDirectiveAt?.[start];
    const member = indexed?.start === start ? indexed : undefined;
    let guardEnd = member?.predicateBodyEnd ?? -1;
    for (const candidate of candidates(start)) if ((candidate.active as ScalarScopeConstraint).kind === "scope-predicate") {
      // The partition has witnessed a longer ungrounded state reading on
      // the terminal cell. It stays inside that cell, but exhausts the text:
      // no following Action remains for it to select as a fronted predicate.
      if (member && candidate.end === limit && member.end === limit && candidate.end > guardEnd) continue;
      if (guardEnd >= 0 && candidate.end !== guardEnd) return;
      guardEnd = candidate.end;
      predicates.push(candidate);
    }
    const localMaterial = !predicates.length;
    if (origin && !localMaterial || material !== undefined && localMaterial !== material) return;
    material = localMaterial;
    const boundary = !localMaterial
      ? unique(guardEnd, t => (t as PredicateBoundaryConstraint).kind === "predicate-boundary") : undefined;
    const stop = boundary?.end ?? (localMaterial ? start : guardEnd);
    const targetEnd = !localMaterial && member?.body === stop ? member.end : undefined;
    if (!localMaterial && !boundary && targetEnd === undefined) return;
    // Read the unique declared endpoint of each strictly local incidence.
    // No special lexical name or fixed number of daughters is assumed. A
    // dependent or differently partitioned reading leaves the cover open.
    let body: Candidate | undefined, firstSeed: Candidate | undefined, alternatives: Candidate[] | undefined;
    for (const seed of candidates(stop)) {
      const state = seed.active as IndependentActionInput;
      const whole = state.kind === "procedure-sequence" && seed.end === targetEnd && completedProcedureScope(state);
      if (!whole && (state.kind !== "scalar-unification" || state.members !== 1 ||
          localMaterial && !state.localProcedureAnchor)) continue;
      if (firstSeed) {
        if (targetEnd === undefined && firstSeed.end !== seed.end) return;
        if (firstSeed.end === seed.end && firstSeed.active.key === seed.active.key) continue;
        if (targetEnd === undefined) return;
      } else firstSeed = seed;
      let current = seed;
      while (!whole && current.end < (targetEnd ?? limit)) {
        const possible = production.daughterRoles?.(current.active).left;
        if (!possible) return;
        let next: Candidate | undefined;
        for (const daughter of candidates(current.end)) {
          const role = production.daughterRoles?.(daughter.active).right;
          if (!role || !(possible & role) || scalar(daughter.active).kind !== "scalar-unification" ||
              scalar(daughter.active).members !== 0 || scalar(daughter.active).type === "connector-sign") continue;
          const joined = production.compose(context, current.active, daughter.active, stop, current.end, daughter.end, true);
          if (!joined || scalar(joined).kind !== "scalar-unification" || scalar(joined).members !== 1) continue;
          if (next && (next.end !== daughter.end || next.active.key !== joined.key)) return;
          next = { active: joined, end: daughter.end };
        }
        if (!next) break;
        current = next;
      }
      // An internal lexical head may end before the nominal selected by the
      // same Action. Its derivations remain inside the cell; it cannot close
      // the witnessed outer target with an unfulfilled local valence.
      if (targetEnd !== undefined && current.end !== targetEnd) {
        const incomplete = scalar(current.active);
        if (current.end < targetEnd && incomplete.pendingEnd === context.tokens[targetEnd - 1].sourceEnd) continue;
        return;
      }
      if (!body) body = current;
      else if (body.end !== current.end) return;
      else if (body.active.key !== current.active.key) {
        // Different lexical and phrasal heads can describe the same
        // registered Action. Do not pick a derivation or equate the signs:
        // below, every one must close to the same exterior scope interface.
        (alternatives ??= []).push(current);
      }
    }
    if (!body) return;
    const closed = body.active;
    const end = body.end;
    const complete = localMaterial && scalar(closed).localProcedureAnchor && scalar(closed).independentAdvice &&
      scalar(closed).directiveCoordination === "ancillary";
    let local = localMaterial && scalar(closed).localProcedureAnchor &&
      (scalar(closed).localProcedureActivity === "bound" || complete);
    if (localMaterial && separator && operator === "sequence" && scalar(closed).localProcedureActivity !== "bound") return;
    if (localMaterial && operator !== "sequence" && separator && prefix) {
      // Only seal a prefix the original registered marked and coordinate
      // operations can actually carry. A lexical Method on a local Action
      // must not turn that prefix into a medication administration.
      const boundary = cells[cells.length - 1].end;
      const marked = production.compose(context, prefix, separator.active, origin, boundary, start, true);
      const joined = marked && production.compose(context, marked, closed, origin, start, end, true);
      if (!complete || !joined || scalar(joined).directiveCoordination !== "coordinated" ||
          !scalar(joined).independentAdvice || scalar(joined).scopeOwner) return;
      prefix = joined;
    } else prefix = closed;
    let frontedScope = false, localScope: NonNullable<Term> | undefined, differs = false;
    const witnessed = alternatives && new Uint8Array(alternatives.length + 1);
    let unwitnessed = witnessed?.length ?? 0;
    for (const predicate of predicates) {
      const marked = boundary ? production.compose(context, predicate.active, boundary.active, start, guardEnd, stop, true) : predicate.active;
      if (!marked) continue;
      if ((marked as ScalarScopeConstraint).kind !== "scope-predicate") return;
      for (let i = 0; i <= (alternatives?.length ?? 0); i++) {
        const target = i === 0 ? body : alternatives![i - 1];
        const scope = production.compose(context, marked, target.active, start, stop, end, true);
        if (scope && !(scope as ScalarScopeConstraint & { localProcedureScope?: true }).localProcedureScope) return;
        local ||= !!scope;
        if (scope && (marked as ScopePredicateConstraint).clinical && (marked as ScopePredicateConstraint).localPredicate) {
          frontedScope = true;
          if (witnessed && !witnessed[i]) {
            witnessed[i] = 1;
            unwitnessed--;
          }
          if (localScope && localScope.key !== scope.key) differs = true;
          localScope = scope;
        }
      }
    }
    if (witnessed && (differs || unwitnessed)) return;
    if (!local) return;
    // For an unmarked join, both the current scope and the accumulating
    // exterior interface must be proved by this same native production.
    // Local competing readings remain in the chart.
    if (adjacentScopes) {
      if (differs || !localScope || !scopePrefix) return;
      const joined = production.compose(context, scopePrefix, localScope, origin, start, end, true);
      if (!joined || !(joined as GuardedScalarConstraint).localProcedureScope) return;
      scopePrefix = joined;
    } else scopePrefix = differs ? undefined : localScope;
    if (!start && frontedScope && boundary && end < limit && scalar(closed).independentAdvice &&
        unique(end, t => !!actionOperator(t as IndependentActionInput))) {
      // Keep both original derivations: scope a completed group, or attach
      // the next selected directive to a guarded prefix. Only the *inside*
      // of the unguarded group uses its existing local proof. Nothing here
      // decides which predicate, frame or operator is selected.
      for (let p = start; p < stop; p++)
        for (const { sign } of starts[p] ?? []) if (!sign || sign.span.end > stop || sign.warnings?.length ||
            sign.synsem.nonlocal?.scopeRequirements?.length) return;
      const inside = scopedLocalCoverage(context, starts, production, stop);
      if (inside) {
        const admits = (from: number, to: number) => from < stop || inside(from, to);
        const outerSplits: Array<readonly number[] | undefined> = [];
        for (let to = end + 1; to <= limit; to++) {
          const splits = inside.sealed.splits(stop, to);
          if (splits) outerSplits[to] = [stop, ...splits];
        }
        return Object.assign(admits, { sealed: { admits,
          end: (from: number) => from < stop ? limit : inside.sealed.end(from),
          splits: (from: number, to: number) => from < stop ? outerSplits[to] : inside.sealed.splits(from, to)
        } });
      }
    }
    let linkEnd = end;
    const next = end < limit && frontedScope && scopePrefix ? candidates(end) : undefined;
    let adjacent = !!next?.length;
    if (next) for (const entry of next) if ((entry.active as ScalarScopeConstraint).kind !== "scope-predicate") {
      adjacent = false;
      break;
    }
    if (adjacentScopes && end < limit && !adjacent || adjacent && operator !== undefined) return;
    adjacentScopes = adjacent;
    if (end < limit && !adjacent) {
      const link = unique(end, t => {
        const link = t as PreparedConjunctionConstraint | ImplicitThenConstraint | ProcedureSequenceMarkerConstraint;
        if (actionOperator(t as IndependentActionInput)) return !localMaterial || !!complete;
        if (!localMaterial) return false;
        return link.kind === "implicit-then-marker" ||
          link.kind === "procedure-sequence-marker" && !link.implicit && link.relation === AdviceRelation.Then;
      });
      if (!link || link.end <= end) return;
      const kind = actionOperator(link.active as IndependentActionInput) ?? "sequence";
      // actionDirectiveDaughters records each original explicit operator on
      // its nearest left/right directive heads. With unique closed local
      // operands and no cross-cell scope, rebracketing preserves those exact
      // edges, including mixed AND/OR. Sequence uses a different operation.
      if (localMaterial && (operator !== undefined && (operator === "sequence") !== (kind === "sequence") ||
          kind === "sequence" && scalar(closed).localProcedureActivity !== "bound")) return;
      operator = kind;
      separator = link;
      linkEnd = link.end;
    }
    for (let i = start; i < linkEnd; i++)
      for (const { sign } of starts[i] ?? []) if (!sign || sign.warnings?.length ||
          sign.span.end > (i < end ? end : linkEnd) || sign.synsem.nonlocal?.scopeRequirements?.length ||
          sign.synsem.head.dose || sign.synsem.head.schedule && sign.synsem.head.schedule.attachmentClass !== "procedure" ||
          sign.synsem.valence.prn || sign.synsem.valence.instructionReferences?.length ||
          (localMaterial || i !== start) && sign.synsem.valence.instructionCondition ||
          localMaterial && (sign.synsem.cont.coordinationMarker && (i < end || sign.synsem.cont.coordinationMarker.coordination !== operator) || sign.synsem.cont.guard ||
            sign.synsem.cont.clinicalAdjunct || sign.synsem.cont.condition)) return;
    cells.push({ start, end, linkEnd });
    start = linkEnd;
  }
  if (cells.length < 2) return;
  const ends = new Int32Array(limit);
  const splits: number[][] = [];
  for (let i = 0; i < cells.length; i++) {
    const { start, end, linkEnd } = cells[i];
    const prior = cells[i - 1];
    if (i) splits[end] = prior.end === start ? [start] : [prior.end, start];
    if (linkEnd !== end) splits[linkEnd] = [end];
    for (let p = start; p < end; p++) ends[p] = p === start ? linkEnd : end;
    // A terminal delimiter has no following local body. Its closure
    // stays on the full prefix split already recorded at linkEnd.
    const nextEnd = cells[i + 1]?.end ?? linkEnd;
    for (let p = end; p < linkEnd; p++) ends[p] = nextEnd;
  }
  return sealOrderedPrefix(limit, ends, splits, undefined, origin);
}
