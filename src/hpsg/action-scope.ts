import { preserveSelectedActionOrigin, selectedActionDescendsFrom, selectedActionOrigin } from "../action-origin";
import { nativeCombinationStrategies } from "./native-combination-registry";
import type { HpsgUnificationContext, NativeUnificationSource } from "./unification";
import { JoinedCoverage, JoinedVector, SourceCursor, foldPhaseRow, nativeSourceMeaning, sourceLast, type PhaseList, type SourceToken } from "./source-history";
import type { ProcedureSequenceSource } from "./procedure-sequence-source";
import { framesStartingAt } from "./procedural-context";
import type { HpsgClauseContext } from "./rule-context";
import { completeConditionInput, conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { initialConditionTarget, medicationLimit, conditionCanCloseMarker, markerPrecedesPredicate, coversConditionTarget, conditionSourceCanSeparate, conditionTargetToken, hardConditionDelimiter, nonlocalConditionTarget, selectedFinalArgumentPeriod } from "./condition-source";
import { selectedSourceTokens } from "./source-ranges";
export { conditionTargetToken, hardConditionDelimiter } from "./condition-source";
import { dottedDoseUnitAt, type QuantityLexicalContext } from "./quantity-lexicon";
import { isClockTimeArgument } from "../action-complements";
import { closedCadenceNominalEnd, hasCadenceOrLimit } from "./rules/timing-rules";
import { boundedRepeatActivity, isCadenceArgument, isLocalRepeatEvent, isIndicatedRepeatEvent, isRepeatOccurrence, modalRepeatCadence, isRepeatTime, repeatCourse } from "./cadence-argument";
import { acceptsElidedRepeatDose, isRepeatedAdministrationAction } from "../instruction-action-terminology";
import { frameActionDefinition } from "../instruction-graph-ownership";
import { getMedicationInstructionConcept, isMedicationOccurrenceCondition, isMedicationDosageFormConcept, isDirectElapsedRepeat, modalRepeatNominal, repeatMedicationReference, repeatObject, isElapsedRepeatReference, modalRepeat, selectsRepeatDose, isMeasuredFollowUpAdministration, isFirstAdministrationReference, isPreparedProductUse } from "../instruction-concept-terminology";
import { hasDayOfWeekMeaning, hasEventTimingMeaning, hasTimingAbbreviationMeaning, hasTokenWordClass, TokenWordClass } from "../lexer/meaning";
import { LexKind } from "../lexer/token-types";
import { actionMatchAt } from "../instruction-action-parser";
import { clinicalDurationAt, TIMED_COUNSEL_OBJECTS, normalizeTokenLower, coordinationConnectorKind, sequenceConnectorEnd, guardConsequentPrefixAt, NON_OCULAR_DOSE_UNITS, OCULAR_ROUTE_CODES } from "./lexical-classes";
import { closesDirectiveScope, isFollowUpAction } from "./action-directives";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { registeredActivityPredicatePort, type HpsgEventComplement, type HpsgEventSelection } from "./event-constituents";
import type { HpsgConditionFeature, HpsgScheduleConstraintDaughter } from "./signature";
import { namedDailyEventCount } from "../timing-summary";
import { equalStructuredValues } from "../stable-structure";
import { hasAdviceArgumentFacts, registeredMedicationMaterialReference } from "../advice";
import { relationHasSemanticClass, resolveActionRelationSurface } from "../relation-terminology";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit, type AdviceFrame, type AdviceArgument, type ParseOptions, type TextRange } from "../types";
import { originOwnsSourceRange, refineSelectedEvent, ActionArgumentIndex, selectedRelativeClockChoice, ownsProcedureIndication, selectedProcedureAmount, measuredRepeatActivity, selectedPrnRepeatMaterial, selectedPrnRepeatTime, selectsCompleteSite, isMaterialQuantity, publishSelectedActionOccurrences, methodOwnerPosition, selectedActionOwnsMethod, selectedActionAttachment, selectedActionLocalDuration, intrinsicActionDirective, selectedPositionedReferenceAdvice, selectedActionOccurrences, complementaryMeasuredScheduleEvent, selectedEventRecipient, selectedPreparedUseImmediateArgument } from "./action-binding";
import type { HpsgClockDaughter, HpsgInstructionAmount, HpsgInstructionReference, HpsgDoseFeature, HpsgMethodFeature, HpsgScheduleFeature, HpsgSiteFeature, HpsgRouteFeature, HpsgSign, HpsgSynsem } from "./signature";

/** A postfix condition selects the last independently signed group.
 * Members with inherited polarity remain under their own governor. */
export function signedPostfixIndex(actions: readonly AdviceFrame[]): number {
  for (let i = actions.length - 1; i > 0; i--) {
    const current = actions[i];
    if (current.polaritySource === "shared") continue;
    return current.polarity === AdvicePolarity.Negate && actions[i - 1].polarity === AdvicePolarity.Negate &&
      intrinsicActionDirective(current)?.explicit ? i : 0;
  }
  return 0;
}

/** A refinement keeps the coordination selected by its lexical heads. */
export function selectedActionLink(synsem: HpsgSynsem, left: AdviceFrame, right: AdviceFrame) {
  for (const edge of synsem.valence.instructionCoordinations ?? []) {
    if (selectedActionOrigin(edge.left) === selectedActionOrigin(left) &&
        selectedActionOrigin(edge.right) === selectedActionOrigin(right)) return edge;
  }
}

/** The last Amount remains a complement of the negative directive.
 * A predicate can select the complete signed list without sharing that
 * Amount across its members or authorizing a separate administration. */
export function sharedProhibitionAmount(
  target: HpsgSynsem, frames = target.valence.instructionActions
): AdviceFrame | undefined {
  const dose = target.head.dose, binding = dose?.actionBinding;
  if (!dose || !binding || dose.attachmentClass !== "procedure" || !frames || frames.length < 2) return undefined;
  const owner = frames[frames.length - 1];
  if (owner !== binding.frame || owner.polaritySource !== "shared" ||
      owner.args.indexOf(binding.argument) < 0 ||
      !target.valence.instructionAmounts?.some(amount => amount.dose === dose)) return undefined;
  for (let i = 0; i < frames.length; ++i) {
    if (frames[i].polarity !== AdvicePolarity.Negate) return undefined;
    if (i) {
      const link = selectedActionLink(target, frames[i - 1], frames[i]);
      if (!link || link.implicit || link.coordination !== "disjunction") return undefined;
    }
  }
  return owner;
}

/** The authored Need is an actual selected Manner, not a conditional
 * predicate label or an unfilled positive administration PRN. */
export function completeIndicationManner(prn: HpsgSynsem["valence"]["prn"]) {
  if (!prn?.enabled || prn.conditional || prn.instructionArguments?.length !== 1 || !prn.sourceRange) return;
  const manner = prn.instructionArguments[0];
  if (manner.role === AdviceArgumentRole.Manner && manner.span?.start === prn.sourceRange.start &&
      manner.span.end === prn.sourceRange.end) return manner;
}

/** A measured prohibition can select its own indication after a cadence.
 * Use the actual directive and temporal daughters on either side of a join. */
export function prohibitedCadenceBefore(
  action: AdviceFrame, directive: HpsgSynsem, timing: HpsgSynsem, indicationStart: number
): boolean {
  if (action.polarity !== AdvicePolarity.Negate || action.span.end > indicationStart ||
      !action.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity) ||
      !directive.valence.instructionDirectives?.some(d => d.explicit &&
        selectedActionOrigin(d.frame) === selectedActionOrigin(action))) return false;
  return action.args.some(isCadenceArgument) || !!timing.valence.temporal?.recurrenceRanges?.some(range =>
    action.span.end <= range.start && range.end <= indicationStart);
}

/** A positive, non-modal Repeat still takes its authored sequence daughters. */
export function affirmativeSequenceRepeat(frame: AdviceFrame): boolean {
  return frame.predicate.semanticClass === "repeat" && frame.force === AdviceForce.Sequence &&
    !frame.polarity && !frame.modality;
}

/** A complete affirmative Repeat with an elapsed complement. Its
 * direct nominal may be a measured Amount or a procedure Object. */
export function elapsedRepeatHead(first: AdviceFrame): boolean {
  const args = first.args;
  return first.predicate.semanticClass === "repeat" && first.polarity !== AdvicePolarity.Negate &&
    (first.force === AdviceForce.Sequence || modalRepeat(first)) &&
    (args.length === 1 || args.length === 2 && (repeatObject(args[0]) || args[0].role === AdviceArgumentRole.Amount)) &&
    isElapsedRepeatReference(args[args.length - 1]);
}

/** An affirmative Repeat can select a following recurrence before the
 * alternative marker. A separate indication has its own construction. */
export function pendingRepeatCadence(s: HpsgSynsem, first: AdviceFrame, end: number): boolean {
  if (first.predicate.semanticClass !== "repeat" || first.force !== AdviceForce.Sequence ||
      first.polarity === AdvicePolarity.Negate || s.valence.prn || s.cont.scopedAdministrations?.length) return false;
  const args = first.args, last = args[args.length - 1];
  const count = last && (repeatCourse(last) || isElapsedRepeatReference(last)) ? args.length - 1 : args.length;
  return (count === 0 || count === 1 && (args[0].role === AdviceArgumentRole.Amount || repeatObject(args[0]))) &&
    !!s.valence.temporal?.recurrenceRanges?.some(range => first.span.end <= range.start && range.end <= end);
}

/** A procedure on the other side of the connector cannot supply a new
 * dose point. The first operand may still have its local Time to fill. */
export function timedRepeatWithProcedure(
  synsem: HpsgSynsem, allowConjunction = false, coordinationOwner: HpsgSynsem = synsem
): AdviceFrame | undefined {
  const actions = synsem.valence.instructionActions;
  if (actions?.length !== 2) return;
  const [first, other] = actions;
  const elapsed = elapsedRepeatHead(first);
  if (!elapsed && !(first.predicate.semanticClass === "repeat" &&
      first.polarity !== AdvicePolarity.Negate && first.force === AdviceForce.Sequence &&
      first.args.some(isCadenceArgument))) return;
  const link = selectedActionLink(coordinationOwner, first, other);
  if (link && (link.coordination === "disjunction" || elapsed && allowConjunction && !link.implicit && link.coordination === "conjunction") &&
      procedureOperand(synsem, other)) return first;
}

export function procedureOperand(s: HpsgSynsem, other: AdviceFrame): boolean {
  return !!(s.head.method?.procedureHead || selectedActionAttachment(other, s.head.dose, s.head.method) === "procedure") &&
    !other.args.some(arg => arg.role === AdviceArgumentRole.Amount);
}

/** A lexical Repeat may bind its own Amount without a separate
 * administration Method. A point or Activity can precede Amount in
 * valence order. Follow the selected argument by identity. */
export function measuredRepeatBinding(target: HpsgSynsem) {
  const binding = target.head.dose?.actionBinding;
  if (!binding || binding.administration) return;
  const action = binding.frame;
  if (action.force === AdviceForce.Sequence && action.polarity !== AdvicePolarity.Negate &&
      action.predicate.semanticClass === "repeat" && action.args.indexOf(binding.argument) >= 0) return binding;
}

export function hasIndependentAnchors(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule?.when?.length || schedule?.timeOfDay?.length || schedule?.activityTiming?.length ||
    schedule?.dayOfWeek?.length || schedule?.dayOfMonth?.length || schedule?.calendarEvents?.length);
}
export function hasAnchors(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule?.eventAlternatives?.length) || hasIndependentAnchors(schedule);
}

/** Classification of an authored daily cadence, before any Time joins it. */
export function positionedRepeatCadence(schedule: HpsgScheduleFeature): "cadence" | "counted-cadence" | undefined {
  if (schedule.frequencyMax !== undefined || schedule.periodMax !== undefined) return;
  const day = schedule.period === 1 && schedule.periodUnit === FhirPeriodUnit.Day;
  if ((schedule.frequency === undefined || schedule.frequency === 1) &&
      (day || schedule.period === 24 && schedule.periodUnit === FhirPeriodUnit.Hour)) return "cadence";
  if (day && schedule.frequency !== undefined && schedule.frequency > 1) return "counted-cadence";
}

export function repeatEventPosition(event: HpsgEventSelection): "position" | "related-position" | "meal-position" | undefined {
  const daughter = event.daughters[0], positions = event.timing?.schedule.when;
  if (event.kind !== "complement" || event.daughters.length !== 1 ||
      daughter.nominal.kind !== "event" || daughter.quantity || daughter.cadence || daughter.recurring ||
      positions?.length !== 1) return;
  if (daughter.nominal.event?.timing === EventTiming.Meal) return "meal-position";
  if (namedDailyEventCount(positions) === 1) return daughter.relation ? "related-position" : "position";
}

export function repeatClockPosition(value: HpsgSynsem): TextRange | undefined {
  const clocks = value.valence.temporal?.clocks;
  if (clocks?.length !== 1) return;
  const clock = clocks[0];
  if (!clock.relation && clock.values.length === 1 && clock.arguments?.length === 1 && clock.selectedScope !== "procedure")
    return clock.sourceRange;
}

/** A fixed interval without a separate event or local anchor can
 * measure the separation from an earlier Immediate administration. */
export function fixedRepeatInterval(s: HpsgSynsem): boolean {
  const time = s.head.schedule;
  return !!time?.period && !time.relativeAdministrationInterval && !time.eventWindow &&
    !hasAnchors(time) &&
    (time.periodUnit === FhirPeriodUnit.Hour || time.periodUnit === FhirPeriodUnit.Minute ||
     time.periodUnit === FhirPeriodUnit.Second) && !!s.valence.temporal?.independentCadence;
}

/** An overt medication measure can close its own recurrence
 * before a separate procedure. Every range must belong to this
 * occurrence. A limit or an embedded measure alone is not a Dose. */
export function measuredRepeatBoundary(s: HpsgSynsem, frame: AdviceFrame, options?: ParseOptions): number | undefined {
  const { dose, schedule } = s.head, { temporal, prn } = s.valence;
  if (frame.predicate.semanticClass !== "repeat" || frame.force !== AdviceForce.Sequence ||
      frame.polarity === AdvicePolarity.Negate || frame.modality || frame.args.length !== 1 ||
      !dose?.unit || dose.defaulted || dose.occurrenceMaximum || dose.attachmentClass === "procedure" ||
      !schedule?.period || schedule.attachmentClass === "procedure" || prn || s.valence.relativeInterval ||
      !temporal?.independentCadence || temporal.recurrenceRanges?.length !== 1 ||
      options?.instructionActionMap && !acceptsElidedRepeatDose(frameActionDefinition(frame, options))) return;
  // A dose-defining action selects the actual Amount argument. A free
  // nominal instead has to match the separate Dose daughter exactly.
  const arg = frame.args[0], amount = arg.span, ranges = temporal.doseRanges;
  if (!amount || amount.end !== frame.span.end) return;
  if (dose.actionBinding) {
    const binding = measuredRepeatBinding(s);
    if (binding?.frame !== frame || binding.argument !== arg || arg.role !== AdviceArgumentRole.Amount) return;
  } else if (ranges?.length !== 1 || amount.start !== ranges[0].start || amount.end !== ranges[0].end) return;
  const cadence = temporal.recurrenceRanges[0];
  const count = temporal.constraints?.length === 1 ? temporal.constraints[0] : undefined;
  const bound = schedule.duration ? temporal.durations?.[0]?.sourceRange :
    count && !count.owner && (count.value.count || count.value.countMax || count.value.occurrenceCap) ? count.sourceRange : undefined;
  if (frame.span.end > cadence.start) return;
  if (!bound) {
    // An independent interval needs no count or course to precede an
    // overt sequel. The time of an alternative or a coded Object
    // cannot stand in for that closed medication recurrence.
    if ((dose.actionBinding || !hasAdviceArgumentFacts(arg)) && !schedule.duration &&
        !temporal.constraints?.length && !temporal.durations?.length && fixedRepeatInterval(s) &&
        !s.valence.instructionCoordinations?.some(edge => edge.coordination === "disjunction")) return cadence.end;
    return;
  }
  if (frame.span.end > bound.start || cadence.end > bound.start && bound.end > cadence.start) return;
  return Math.max(bound.end, cadence.end);
}

/** An independently dose-defining Repeat can carry its own indicated
 * schedule. Both the condition and the recurrence close before OR. */
export function measuredPrnRepeatCadence(s: HpsgSynsem, first: AdviceFrame, end: number): boolean {
  const indication = s.valence.prn?.sourceRange, ranges = s.valence.temporal?.recurrenceRanges;
  if (!indication || indication.end > end || ranges?.length !== 1 || ranges[0].end > end ||
      first.span.end > ranges[0].start || first.span.end > indication.start) return false;
  const measured = measuredRepeatBinding(s);
  if (!measured || selectedActionOrigin(measured.frame) !== selectedActionOrigin(first)) return false;
  return !!s.valence.instructionConditionAntecedents?.some(guard => guard.prnReading &&
    guard.frames.length === 1 && selectedActionOrigin(guard.frames[0]) === selectedActionOrigin(first) &&
    guard.targetStart === first.span.start && guard.targetEnd <= guard.sourceStart &&
    guard.sourceStart === indication.start && guard.sourceEnd === indication.end) ||
    !!s.valence.prn?.instructionArguments?.some(arg => arg.role === AdviceArgumentRole.Manner &&
      arg.span?.start === indication.start && arg.span.end === indication.end);
}

/** Original fronted Event whose local comma may separate it from a measured
 * recipient. The marker construction still validates the delimiter's roles. */
export function frontedEventAtComma(s: HpsgSynsem, edge: SourceToken | undefined) {
  if (edge?.original !== "," || s.head.method || s.head.dose || s.valence.instructionActions?.length) return;
  const anchors = s.valence.temporal?.eventAnchors, when = s.head.schedule?.when;
  const events = s.cont.eventSelections;
  if (anchors?.length === 1 && when?.length === 1 && anchors[0].event === when[0] &&
      events?.length === 1 && events[0].representation === "schedule" && anchors[0].sourceRange.end <= edge.sourceStart)
    return anchors[0];
}

export function frontedEventAcceptsOwner(anchor: NonNullable<ReturnType<typeof frontedEventAtComma>>, frame: AdviceFrame) {
  return !anchor.owner || selectedActionOrigin(anchor.owner) === selectedActionOrigin(frame);
}

/** The two implicit delimiter views must come from the same daughter.
 * A real order relation or explicit conjunction still joins its own heads. */
export function implicitCoordinationDelimiter(sign: HpsgConditionInput | undefined): boolean {
  return !!sign && !!implicitCoordinationRange(sign.synsem.cont);
}
export function implicitCoordinationRange(cont: HpsgSynsem["cont"]): TextRange | undefined {
  const marker = cont.coordinationMarker, links = cont.instructionRelationMarkers;
  if (marker?.implicit && marker.coordination === "conjunction" && marker.sourceRange &&
      links?.length === 1 && links[0].implicit && links[0].kind === AdviceRelation.Then &&
      marker.sourceRange.start === links[0].sourceRange.start && marker.sourceRange.end === links[0].sourceRange.end)
    return marker.sourceRange;
}

/** A closed postposed marked indication (for example ", PRN") that can
 * modify its preceding Repeat instruction on the right side of the
 * authored connector. */
export function markedRepeatIndication(sign: HpsgSign): "prn-sign" | undefined {
  if (sign.type !== "utterance-adjunct-phrase" || sign.warnings?.length ||
      sign.selectedScheduleDaughters?.length) return;
  const c = sign.construction;
  if (c?.kind !== "head-marker" || c.operation !== "scope" || c.headSide !== "right" ||
      c.leftType !== "connector-sign" || c.rightType !== "prn-sign") return;
  const { head, valence, cont, nonlocal } = sign.synsem;
  if (head.method || head.dose || head.route || valence.site || valence.instructionActions?.length ||
      cont.utterance || cont.condition || cont.guard || cont.clinicalAdjunct ||
      cont.coordinationMarker || cont.instructionRelationMarkers?.length ||
      nonlocal?.scopeRequirements?.length) return;
  if (sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.consumedTokenIndices.length !== sign.tokens.length) return;
  const prn = valence.prn;
  if (!prn?.enabled || prn.conditional || !prn.sourceRange ||
      prn.sourceRange.start < sign.tokens[0].sourceStart ||
      prn.sourceRange.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return "prn-sign";
}

/** An administration followed by its indication has closed its direct
 * Amount slot. A later unbound comparative occurrence count limits that
 * administration. A preposed indication leaves the slot available. */
export function indicationBeforeOccurrenceLimit(
  method: HpsgMethodFeature | undefined, prn: HpsgSynsem["valence"]["prn"], limit: TextRange
): boolean {
  return !!(method?.headClass === "administration" && method.sourceRange && prn?.enabled && prn.sourceRange &&
    method.sourceRange.end <= prn.sourceRange.start && prn.sourceRange.end <= limit.start);
}

/** A postposed indication cannot use an earlier Amount when Repeat
 * supplies its own dose and a selected cadence, clock or event.
 * A ceiling alone and a relative delay supply no such schedule. */
export function indicatedScheduledRepeat(s: HpsgSynsem, action: AdviceFrame, edge: number, options?: ParseOptions): boolean {
  if (action.predicate.semanticClass !== "repeat" || action.force !== AdviceForce.Sequence ||
      action.polarity === AdvicePolarity.Negate || action.modality || action.span.end > edge ||
      !action.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity?.unit) ||
      !frameActionDefinition(action, options)?.definesDose || boundedRepeatActivity(action)) return false;
  return action.args.some(arg => isIndicatedRepeatEvent(arg) && !isRepeatOccurrence(arg) &&
      (arg.relation || arg.normalized || arg.role === AdviceArgumentRole.Activity)) ||
    !!s.cont.eventSelections?.some(event => event.timing && event.source.start >= action.span.start &&
      event.source.end <= edge && (!event.owner || selectedActionOrigin(event.owner) === selectedActionOrigin(action))) ||
    !!s.valence.temporal?.clocks?.some(clock => clock.selectedScope !== "procedure" &&
      action.span.end <= clock.sourceRange.start && clock.sourceRange.end <= edge &&
      (!clock.owner || selectedActionOrigin(clock.owner) === selectedActionOrigin(action))) ||
    !!s.valence.temporal?.recurrenceRanges?.some(time => action.span.end <= time.start && time.end <= edge);
}

/** A suffix predicate must select the actual Repeat occurrence.
 * A guard on the nominal alone cannot license another Dose. A later
 * Time complement may extend the target beyond the predicate. */
export function predicateSelectsRepeat(
  frame: AdviceFrame, condition: Pick<HpsgConditionFeature, "frames" | "targetStart" | "targetEnd" | "sourceStart" | "relation">
): boolean {
  return frame.predicate.semanticClass === "repeat" && frame.polarity !== AdvicePolarity.Negate &&
    condition.frames.length === 1 && condition.targetStart === frame.span.start &&
    condition.targetEnd === frame.span.end && condition.targetStart < condition.sourceStart &&
    (condition.relation === AdviceRelation.If || condition.relation === AdviceRelation.When) &&
    selectedActionOrigin(condition.frames[0]) === selectedActionOrigin(frame);
}

/** A postposed indication belongs to the measured Repeat selected by
 * its own predicate. A different PRN on the preceding dose stays separate. */
export function postposedRepeatIndication(
  target: HpsgSynsem, action: AdviceFrame, indication?: TextRange
): boolean {
  const guards = target.valence.instructionConditionAntecedents;
  if (!guards?.length || !isDirectElapsedRepeat(action)) return false;
  for (const guard of guards) {
    if (!guard.prnReading || guard.frames.length !== 1 ||
        indication && (guard.sourceStart !== indication.start || guard.sourceEnd !== indication.end)) continue;
    // A Time daughter can extend a Repeat past its local predicate.
    // The Amount and Duration still delimit the same predicate slot.
    if (guard.targetEnd > guard.sourceStart) {
      const [amount, time] = action.args;
      if (!amount.span || !time.span || amount.span.end > guard.sourceStart ||
          guard.sourceEnd > time.span.start) continue;
    }
    if (selectedActionOrigin(guard.frames[0]) === selectedActionOrigin(action)) return true;
  }
  return false;
}

/** A Time or elapsed Duration alone does not turn Repeat into a selecting Dose head. */
export function unmeasuredRepeat(frame: AdviceFrame): boolean {
  return frame.predicate.semanticClass === "repeat" && frame.force === AdviceForce.Sequence &&
    frame.polarity !== AdvicePolarity.Negate && frame.args.every(arg =>
      arg.role === AdviceArgumentRole.Time || isElapsedRepeatReference(arg));
}

/** A completed procedure after a separately selected recurring administration
 * remains that administration's instruction. The overt sequence and complete
 * adjacent daughters supply the license; no inherited source scan is needed. */
export function recurringProcedureDaughters(
  left: HpsgConditionInput, right: HpsgConditionInput, leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  if (left.span.end !== right.span.start ||
      !(leftSynsem.cont.instructionRelationMarkers?.length || rightSynsem.cont.instructionRelationMarkers?.length) ||
      !(leftSynsem.valence.temporal?.recurrenceRanges?.length || rightSynsem.valence.temporal?.recurrenceRanges?.length)) return undefined;
  const sequences = [...(leftSynsem.cont.instructionRelationMarkers ?? []),
    ...(rightSynsem.cont.instructionRelationMarkers ?? [])].filter(marker =>
      marker.kind === AdviceRelation.Then && !marker.implicit);
  if (!sequences.length) return undefined;
  // Only an actual explicit sequence with recurrence needs the complete-cover proof.
  for (const daughter of [left, right]) {
    const coverage = conditionInputCoverage(daughter);
    if (coverage instanceof JoinedCoverage && coverage.ascending) {
      if (coverage.length !== daughter.span.end - daughter.span.start) return undefined;
    } else {
      const consumed = new Set<number>(), cursor = new SourceCursor(coverage);
      for (let index = cursor.next(); index !== undefined; index = cursor.next()) consumed.add(index);
      if (consumed.size !== daughter.span.end - daughter.span.start) return undefined;
    }
  }
  const recurrences = [...(leftSynsem.valence.temporal?.recurrenceRanges ?? []),
    ...(rightSynsem.valence.temporal?.recurrenceRanges ?? [])];
  const actions = [...(leftSynsem.valence.instructionActions ?? []), ...(rightSynsem.valence.instructionActions ?? [])];
  const sourceStart = conditionInputToken(left.tokens, 0)?.sourceStart;
  const sourceEnd = conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd;
  if (sourceStart === undefined || sourceEnd === undefined) return undefined;
  const scope = (synsem: HpsgSynsem): HpsgSynsem => {
    const method = synsem.head.method;
    if (!method?.procedureHead || method.headClass === "procedure" || method.doseReference || !method.sourceRange) return synsem;
    const sources = method.sourceRanges ?? [method.sourceRange];
    const owner = actions.find(action => sources.every(source =>
      action.span.start <= source.start && source.end <= action.span.end));
    if (!owner || sourceStart > owner.span.start || sourceEnd < owner.span.end ||
        owner.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)) return synsem;
    const preceded = sequences.some(marker => sources.every(source => marker.sourceRange.end <= source.start) &&
      recurrences.some(range => range.end <= marker.sourceRange.start));
    if (!preceded) return synsem;
    return { ...synsem, head: { ...synsem.head, method: { ...method, headClass: "procedure" } } };
  };
  const selectedLeft = scope(leftSynsem), selectedRight = scope(rightSynsem);
  return selectedLeft === leftSynsem && selectedRight === rightSynsem ? undefined
    : { left: selectedLeft, right: selectedRight };
}

/** A located action remains open to its own cadence or condition.
 * Only a complete source edge or a sequence into a further verbal
 * instruction closes that possibility. */
function closedApplication(action: AdviceFrame, tokens: HpsgSign["tokens"] | undefined): boolean {
  if (!tokens?.length) return false;
  const end = action.span.end;
  if (tokens[tokens.length - 1].sourceEnd === end) return true;
  let lo = 0, hi = tokens.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (tokens[mid].sourceEnd < end) lo = mid + 1;
    else hi = mid;
  }
  if (tokens[lo]?.sourceEnd !== end || lo + 1 >= tokens.length) return false;
  const next = sequenceConnectorEnd(tokens, lo + 1);
  return next !== undefined && hasTokenWordClass(tokens[next], TokenWordClass.WorkflowInstruction) &&
    hasTokenWordClass(tokens[next], TokenWordClass.AdministrationVerb);
}

/** An unmeasured selected head cannot acquire another head's measured daughter.
 * An explicit preparation/reference construction names the consuming head. */
export function selectedMethodScopePair(
  method: HpsgMethodFeature | undefined,
  leftDose: HpsgDoseFeature | undefined,
  rightDose: HpsgDoseFeature | undefined,
  actions: readonly AdviceFrame[] | undefined,
  otherMethod?: HpsgMethodFeature, sourceTokens?: HpsgSign["tokens"]
): HpsgMethodFeature | undefined {
  if (!method?.sourceRange || !actions?.length) return method;
  const position = methodOwnerPosition(actions, method);
  const action = position >= 0 ? actions[position] : undefined;
  const actionOrigin = action ? selectedActionOrigin(action) : undefined;
  if (!action) {
    const ranges = method.sourceRanges;
    const single = method.sourceRange;
    for (let i = 0; i < actions.length; i++) {
      const args = actions[i].args;
      for (let j = 0; j < args.length; j++) {
        const argument = args[j];
        if (argument.role !== AdviceArgumentRole.Activity || !argument.span) continue;
        const aStart = argument.span.start, aEnd = argument.span.end;
        if (ranges) {
          let allCovered = true;
          for (let k = 0; k < ranges.length; k++) {
            const s = ranges[k];
            if (!s || !(aStart <= s.start && s.end <= aEnd)) { allCovered = false; break; }
          }
          if (allCovered) return { ...method, headClass: "procedure" };
        } else if (aStart <= single.start && single.end <= aEnd) {
          return { ...method, headClass: "procedure" };
        }
      }
    }
    return method;
  }
  const b0 = leftDose?.actionBinding;
  const b1 = rightDose?.actionBinding;
  // The selected directive owns polarity. A lexical Amount binding may still
  // name the original affirmative head beneath that completed warning.
  if (action.polarity === AdvicePolarity.Negate || action.force === AdviceForce.Warning ||
      action.force === AdviceForce.Caution) {
    // A completed warning keeps its own method on the action. It cannot occupy
    // the primary slot of a different selected affirmative Amount owner.
    for (let bi = 0; bi < 2; bi++) {
      const binding = bi === 0 ? b0 : b1;
      if (!binding) continue;
      const owner = selectedActionOrigin(binding.administration ?? binding.frame);
      if (owner === actionOrigin) continue;
      for (let i = 0; i < actions.length; i++) {
        const frame = actions[i];
        if (selectedActionOrigin(frame) === owner && frame.polarity !== AdvicePolarity.Negate &&
            frame.force !== AdviceForce.Warning && frame.force !== AdviceForce.Caution) return undefined;
      }
    }
    return method.headClass === "procedure" ? method : { ...method, headClass: "procedure" };
  }
  const hasBinding = Boolean(b0 || b1);
  if (action.predicate.semanticClass === "ingest") {
    // A registered manner modifies the sole selected ingestion head. An
    // unbound Amount has no competing authored head from which to take it.
    if (!hasBinding &&
        ((leftDose && leftDose.attachmentClass !== "procedure") ||
         (rightDose && rightDose.attachmentClass !== "procedure")) &&
        action.args.length) {
      let allManner = true;
      for (let i = 0; i < action.args.length; i++) {
        const argument = action.args[i];
        if (argument.role !== AdviceArgumentRole.Manner || !(argument.coding?.code || argument.conceptId)) {
          allManner = false;
          break;
        }
      }
      if (allManner) {
        let sameOwner = true;
        for (let i = 0; i < actions.length; i++) {
          if (selectedActionOrigin(actions[i]) !== actionOrigin) { sameOwner = false; break; }
        }
        if (sameOwner)
          return method.headClass === "administration" ? method : { ...method, headClass: "administration" };
      }
    }
    // An uncoded registered reference is bound only by the actual selected
    // earlier medication Amount, with no intervening distinct material.
    let reference: AdviceArgument | undefined;
    if (!method.doseReference) {
      for (let i = 0; i < action.args.length; i++) {
        if (registeredMedicationMaterialReference(action.args[i])) { reference = action.args[i]; break; }
      }
    }
    const firstBinding = b0 || b1;
    const owner = firstBinding && (firstBinding.administration ?? firstBinding.frame);
    if (reference && owner && (!firstBinding.preparation || firstBinding.administration) &&
        owner.polarity !== AdvicePolarity.Negate && owner.force !== AdviceForce.Warning &&
        owner.force !== AdviceForce.Caution && owner.span.end <= action.span.start) {
      const ownerOrigin = selectedActionOrigin(owner);
      const secondMatches = !b0 || !b1 || selectedActionOrigin(b1.administration ?? b1.frame) === ownerOrigin;
      if (secondMatches) {
        let ownerInActions = false;
        for (let i = 0; i < actions.length; i++) {
          if (selectedActionOrigin(actions[i]) === ownerOrigin) { ownerInActions = true; break; }
        }
        if (ownerInActions) {
          let argsValid = true;
          for (let i = 0; i < action.args.length; i++) {
            const argument = action.args[i];
            if (argument !== reference && argument.role !== AdviceArgumentRole.Time &&
                argument.role !== AdviceArgumentRole.Manner) { argsValid = false; break; }
          }
          if (argsValid) {
            let blocked = false;
            for (let i = 0; i < actions.length && !blocked; i++) {
              const frame = actions[i];
              if (frame === action || selectedActionOrigin(frame) === ownerOrigin ||
                  !(owner.span.end <= frame.span.start && frame.span.end <= action.span.start)) continue;
              const fArgs = frame.args;
              for (let j = 0; j < fArgs.length; j++) {
                const role = fArgs[j].role;
                if ((role === AdviceArgumentRole.Object || role === AdviceArgumentRole.Theme ||
                     role === AdviceArgumentRole.Material || role === AdviceArgumentRole.Substance ||
                     role === AdviceArgumentRole.Site || role === AdviceArgumentRole.Amount) &&
                    !registeredMedicationMaterialReference(fArgs[j])) {
                  blocked = true;
                  break;
                }
              }
            }
            if (!blocked) {
              return { ...method,
                headClass: "administration",
                doseReference: { frame: action, argument: reference }
              };
            }
          }
        }
      }
    }
  }
  if ((b0 && selectedActionOwnsMethod(b0.administration ?? b0.frame, method)) ||
      (b1 && selectedActionOwnsMethod(b1.administration ?? b1.frame, method)))
    return method.headClass === "administration" ? method : { ...method, headClass: "administration" };
  // A generic Method with its own measured Amount and selected Time
  // is already an administration. A later, independently located
  // application can fill its own Site without replacing that Method.
  if (method.applicationVerb && !method.doseReference && otherMethod?.supportVerb &&
      otherMethod.headClass === "administration" && position > 0 && b0 && !rightDose &&
      !b0.preparation && !b0.administration && !leftDose?.defaulted && leftDose?.attachmentClass !== "procedure" &&
      action.force === AdviceForce.Sequence && !action.modality && action.args.length === 1 &&
      action.args[0].role === AdviceArgumentRole.Site && action.args[0].span) {
    const owner = b0.frame;
    if (owner.predicate.semanticClass === "administration" && owner.force === AdviceForce.Sequence &&
        !owner.polarity && !owner.modality && owner.span.end <= action.span.start && actions.indexOf(owner) >= 0 &&
        selectedActionOwnsMethod(owner, otherMethod) && b0.argument.role === AdviceArgumentRole.Amount &&
        b0.argument.quantity && owner.args.indexOf(b0.argument) >= 0 &&
        owner.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span && arg.span.end <= owner.span.end) &&
        closedApplication(action, sourceTokens))
      return method.headClass === "procedure" ? method : { ...method, headClass: "procedure" };
  }
  // An actual affirmative administration keeps its method even when a
  // different selected procedure owns the only measured Amount.
  if (method.headClass === "administration" && action.predicate.semanticClass === "administration") return method;
  const repeatedAdministration = action.predicate.semanticClass === "administration" &&
    ((b0 && b0.frame.predicate.lemma === action.predicate.lemma &&
      b0.frame.predicate.semanticClass === action.predicate.semanticClass) ||
     (b1 && b1.frame.predicate.lemma === action.predicate.lemma &&
      b1.frame.predicate.semanticClass === action.predicate.semanticClass));
  if (repeatedAdministration || method.doseReference) return method;
  for (let i = 0; i < action.args.length; i++) {
    if (action.args[i].role === AdviceArgumentRole.Amount && action.args[i].quantity) return method;
  }
  if ((leftDose || rightDose) && !hasBinding && action.predicate.semanticClass !== "administration")
    return method.headClass === "procedure" ? method : { ...method, headClass: "procedure" };
  for (let bi = 0; bi < 2; bi++) {
    const binding = bi === 0 ? b0 : b1;
    if (!binding) continue;
    const bOrigin = selectedActionOrigin(binding.frame);
    if (bOrigin === actionOrigin) continue;
    for (let i = 0; i < actions.length; i++) {
      if (selectedActionOrigin(actions[i]) === bOrigin) {
        return method.headClass === "procedure" ? method : { ...method, headClass: "procedure" };
      }
    }
  }
  return method;
}

function selectAmountMethod(
  member: HpsgInstructionAmount, leftMethod: HpsgMethodFeature | undefined,
  rightMethod: HpsgMethodFeature | undefined
): HpsgInstructionAmount {
  const binding = member.dose.actionBinding!;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  const method = leftMethod && selectedActionOwnsMethod(owner, leftMethod)
    ? leftMethod
    : rightMethod && selectedActionOwnsMethod(owner, rightMethod)
      ? rightMethod
      : undefined;
  if (!method || method === member.method) return member;
  let sources: TextRange[] | undefined;
  const methodSources = method.sourceRanges;
  if (methodSources) {
    for (let s = 0; s < methodSources.length; s++) {
      const range = methodSources[s];
      if (owner.span.start <= range.start && range.end <= owner.span.end) {
        (sources ??= []).push(range);
      }
    }
  } else if (method.sourceRange && owner.span.start <= method.sourceRange.start &&
      method.sourceRange.end <= owner.span.end) {
    sources = [method.sourceRange];
  }
  const nextMethod = sources?.length
    ? Object.assign({}, method, { sourceRange: sources[0], sourceRanges: sources })
    : method;
  return { ...member, method: nextMethod };
}

/** Preserve actual measured daughters across association; never rebuild a dose
 * from action arguments after a competing head has occupied the canonical slot. */
export function mergeInstructionAmounts(left: HpsgSynsem, right: HpsgSynsem, native = false): readonly HpsgInstructionAmount[] | undefined {
  const leftAmounts = left.valence.instructionAmounts, rightAmounts = right.valence.instructionAmounts;
  const leftDose = left.head.dose, rightDose = right.head.dose;
  if (!leftAmounts?.length && !rightAmounts?.length && !leftDose?.actionBinding && !rightDose?.actionBinding)
    return undefined;
  const leftMethod = left.head.method, rightMethod = right.head.method;
  // An inherited measured daughter already contains every bound operand
  // if both heads supply only that very Dose. Different wrappers, even
  // with the same numeric value, require the normal owner reconciliation.
  if (native) {
    const inherited = !rightAmounts?.length ? leftAmounts : !leftAmounts?.length ? rightAmounts : undefined;
    if (inherited?.length === 1) {
      const member = inherited[0];
      if (member.dose.actionBinding && (!leftDose?.actionBinding || leftDose === member.dose) &&
          (!rightDose?.actionBinding || rightDose === member.dose)) {
        const projected = selectAmountMethod(member, leftMethod, rightMethod);
        return member === projected ? inherited : [projected];
      }
    }
  }
  const result: HpsgInstructionAmount[] = [];
  const positions = new ActionArgumentIndex();
  const add = (member: HpsgInstructionAmount) => {
    const binding = member.dose.actionBinding;
    if (!binding) return;
    const index = positions.add(selectedActionOrigin(binding.frame), binding.argument, result.length);
    if (index === undefined) result.push(member);
    else if (member.dose !== result[index].dose) result[index] = {
      dose: binding.administration || !result[index].dose.actionBinding?.administration ? member.dose : result[index].dose,
      method: member.method ?? result[index].method
    };
  };
  if (leftAmounts) for (let i = 0; i < leftAmounts.length; i++) add(leftAmounts[i]);
  if (rightAmounts) for (let i = 0; i < rightAmounts.length; i++) add(rightAmounts[i]);
  if (leftDose?.actionBinding) add({ dose: leftDose });
  if (rightDose?.actionBinding) add({ dose: rightDose });
  if (!result.length) return undefined;
  if (!leftMethod && !rightMethod) return result;
  for (let i = 0; i < result.length; i++)
    result[i] = selectAmountMethod(result[i], leftMethod, rightMethod);
  return result;
}

/** An affirmative Repeat selecting its own procedural nominal. A
 * medication reference can instead depend on a prior administration. */
export function repeatCadenceNominal(action: AdviceFrame): AdviceArgument | undefined {
  if (action.predicate.semanticClass !== "repeat" || action.force !== AdviceForce.Sequence ||
      action.polarity === AdvicePolarity.Negate || action.modality) return;
  // An explicitly referenced dose can select a local recurrence.
  // Its antecedent is still required to determine the Amount.
  const first = action.args[0];
  if (first?.span && !first.relation &&
      (first.role === AdviceArgumentRole.Object || repeatMedicationReference(first) ||
       first.role === AdviceArgumentRole.Activity && !first.quantity && first.conceptId)) return first;
  const amount = selectedProcedureAmount(action);
  if (amount?.span && !amount.relation) return amount;
  // Filling the whole direct Object from its own measure preserves
  // the Repeat's nominal valence. A separate Dose binding does not.
  if (first?.role === AdviceArgumentRole.Amount && first.quantity?.unit && first.span && !first.relation) {
    const direct = selectedActionOrigin(action).args[0];
    if (direct?.role === AdviceArgumentRole.Object && direct.span?.start === first.span.start &&
        direct.span.end === first.span.end) return first;
  }
}

export function directRepeatNominal(action: AdviceFrame): AdviceArgument | undefined {
  const object = repeatCadenceNominal(action);
  if (object && (object.role === AdviceArgumentRole.Amount || !repeatMedicationReference(object))) return object;
}

export function nominalRepeat(action: AdviceFrame): boolean {
  return !!directRepeatNominal(action);
}

export function timedNominalRepeat(action: AdviceFrame): boolean {
  return !!repeatCadenceNominal(action) && action.args.some(isCadenceArgument);
}

/** A separately named procedural Object cannot introduce a medication dose.
 * Reuse the selected original nominal and measure when carrying its local Time. */
export function proceduralRepeatObject(value: HpsgSynsem, frame: AdviceFrame, context: HpsgClauseContext): boolean {
  const object = frame.args[0], range = object?.span;
  if (value.head.dose || value.head.method || !affirmativeSequenceRepeat(frame) ||
      object?.role !== AdviceArgumentRole.Object || !range || directRepeatNominal(frame) !== object ||
      selectedRepeatObjectMeasure(frame) || !procedureOperand(value, frame) ||
      context.clinicalCache.lexicalAmountEnd?.get(range.start) === range.end ||
      context.clinicalCache.lexicalAmountAlternativeEnds?.has(range.end)) return false;
  return !framesStartingAt(context, context.tokens[0].sourceStart).some(a => !!a.polarity || !!a.modality);
}

/** A lexical measure proves uncertainty only while it is still
 * contained in the Object of this selected Repeat occurrence. */
export function selectedRepeatObjectMeasure(action: AdviceFrame): TextRange | undefined {
  if (action.predicate.semanticClass !== "repeat" || !action.args[0] || !repeatObject(action.args[0])) return;
  const object = action.args[0].span, measure = intrinsicActionDirective(action)?.possibleRepeatAmount?.span;
  if (object && measure && object.start <= measure.start && measure.end <= object.end) return measure;
}

/** A whole registered nominal, including a non-drug Object, retains its
 * optional Time. A contained measurement identifies no new administration. */
export function modalObjectRepeat(action: AdviceFrame): boolean {
  const noun = action.args[0];
  return modalRepeat(action) && !!noun?.span && repeatObject(noun) && !noun.relation &&
    (!!noun.coding?.code || !!selectedRepeatObjectMeasure(action));
}

/** Only a complete lexical counsel Object can discharge the apparent
 * medication reference. A word inside an unknown product is insufficient. */
export function timedCounselObject(action: AdviceFrame, sign: HpsgSign): boolean {
  const objects = TIMED_COUNSEL_OBJECTS.get(action.predicate.lemma);
  if (!objects || action.args.length !== 2) return false;
  const object = action.args[0].span, time = action.args[1].span;
  if (!object || !time || object.end > time.start) return false;
  return sign.tokens.some(token => token.sourceStart === object.start && token.sourceEnd === object.end &&
    objects.has(normalizeTokenLower(token)));
}

/** This finite administration visibly names an unidentified Object and its
 * own Time. A preceding Amount cannot discharge this source's quantity. */
export function reviewOnlyTimedMedication(action: AdviceFrame): AdviceArgument | undefined {
  if (action.predicate.semanticClass === "administration" && action.force === AdviceForce.Sequence &&
      action.polarity !== AdvicePolarity.Negate && action.args[0]?.role === AdviceArgumentRole.Object &&
      action.args[1]?.role === AdviceArgumentRole.Time && !hasAdviceArgumentFacts(action.args[0]))
    return action.args[1];
}

/** Repeat can select an earlier measured administration without restating
 * its Amount. A direct reference on a single member remains open.
 * Never copy the Dose into the action's argument list or schedule. */
export function selectedReviewOnlyFollowUp(
  sign: HpsgSign, actions: readonly AdviceFrame[], options?: ParseOptions
): true | undefined {
  const { synsem } = sign;
  const dose = synsem.head.dose, binding = dose?.actionBinding;
  if (!dose || dose.attachmentClass === "procedure" || actions.length < (binding ? 2 : 1)) return undefined;
  const occurrences = selectedActionOccurrences(actions);
  const primary = binding && occurrences.current(binding.administration ?? binding.frame);
  if (binding && !primary) return undefined;
  for (const action of actions) {
    if (action === primary || binding && action.args.indexOf(binding.argument) >= 0) continue;
    if (primary && isMeasuredFollowUpAdministration(action)) return true;
    // A meal adjunct on a medication reference and resumption at the
    // usual regimen time after withholding do not select a new product.
    // Keep the quantity open for an actual unknown object, even if modal.
    const reviewTime = reviewOnlyTimedMedication(action);
    if (reviewTime) {
      const prior = binding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
      if (!prior || prior.end > action.span.start) continue;
      if (timedCounselObject(action, sign)) continue;
      if (reviewTime.relation === AdviceRelation.With && registeredMedicationMaterialReference(action.args[0])) continue;
      if (reviewTime.conceptId === "usual-regimen-time" && actions.some(previous =>
          previous.predicate.semanticClass === "withhold-administration" &&
          selectedActionLink(synsem, previous, action)?.coordination === "conjunction")) continue;
      return true;
    }
    if (dose.defaulted || action.predicate.semanticClass !== "repeat" ||
        action.polarity === AdvicePolarity.Negate) continue;
    const modal = modalRepeat(action);
    if (!modal && action.force !== AdviceForce.Sequence) continue;
    const prnTime = selectedPrnRepeatTime(action) ?? selectedPrnRepeatMaterial(action);
    if (prnTime && (action.args[0] === prnTime || action.args[1] === prnTime && action.args[0].role === AdviceArgumentRole.Manner ||
        action.args[0].role === AdviceArgumentRole.Amount ||
        repeatMedicationReference(action.args[0]))) {
      const prior = binding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
      if (prior && prior.end <= action.span.start) return true;
    }
    // A PRN cadence with its own total count can bound a shared
    // Amount. It cannot settle an independent local PRN Repeat above,
    // or turn one Immediate opportunity into repeated administrations.
    if (synsem.valence.prn?.enabled && synsem.head.schedule?.countMax !== undefined &&
        synsem.head.schedule.when?.[0] !== EventTiming.Immediate) continue;
    const choice = !modal && action.args.some(isCadenceArgument) &&
      synsem.valence.instructionCoordinations?.some(edge => edge.coordination === "disjunction" &&
        occurrences.current(edge.left) === action);
    // A disjoined Repeat can have both an elapsed complement and
    // a cadence. The first of them closes its optional direct nominal.
    const cadence = modal ? modalRepeatCadence(action) : choice &&
      action.args.find(arg => isCadenceArgument(arg) || isElapsedRepeatReference(arg));
    if (modalRepeatNominal(action)) {
      const prior = binding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
      if (prior && prior.end <= action.span.start) return true;
    }
    const scope = synsem.cont.scopedAdministrations?.find(scope => scope.condition.frames.length === 1 &&
      occurrences.current(scope.condition.frames[0]) === action);
    const guarded = scope && action.force === AdviceForce.Sequence &&
      scope.condition.targetEnd <= scope.condition.sourceStart && predicateSelectsRepeat(action, scope.condition);
    // A measured product of unknown identity remains an Object.
    // Its quantity cannot discharge a full supply calculation, nor
    // does it independently license a second administration.
    const prior = binding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
    // Only a dose-eligible Repeat can select the prior Amount through
    // a qualified Site and its own interval. Keep the optional quantity
    // open without scheduling the preceding Immediate again.
    const site = action.args[0], time = prnTime ?? action.args[1];
    if (prior && prior.end <= action.span.start && site?.role === AdviceArgumentRole.Site && site.coding?.code &&
        time && isCadenceArgument(time) && (guarded || prnTime === time || choice && cadence === time ||
          scope && time.span && scope.condition.sourceEnd <= time.span.start &&
          predicateSelectsRepeat(action, scope.condition)) &&
        (!options?.instructionActionMap || acceptsElidedRepeatDose(frameActionDefinition(action, options)))) return true;
    // A coded head inside a single qualified reference establishes
    // a dosage obligation, never the identity of the whole Object.
    const object = action.args[0], parts = object?.components;
    if (prior && prior.end <= action.span.start && action.args.length === 1 &&
        object.role === AdviceArgumentRole.Object && !object.coding && !object.relation &&
        parts?.length === 2 && parts[0].role === "head" && parts[1].role === "qualifier" &&
        !parts[1].coding && parts[0].coding?.code) {
      const head = getMedicationInstructionConcept(parts[0].coding.code, parts[0].coding.system);
      if (head && (head.code === "medication-dose" || isMedicationDosageFormConcept(head.code))) return true;
    }
    const embedded = prior && prior.end <= action.span.start &&
      (selectedProcedureAmount(action) || selectedRepeatObjectMeasure(action));
    // A measured relative Event qualifies the follow-up, never the
    // supplied quantity. The Duration belongs to its actual Activity,
    // not an elapsed interval since the preceding administration.
    if (prior && prior.end <= action.span.start && synsem.cont.eventSelections?.length) {
      for (const event of synsem.cont.eventSelections) {
        const args = event.arguments;
        if (!event.owner || occurrences.current(event.owner) !== action || !args?.length ||
            !measuredRepeatActivity(action, event)) continue;
        // Without a direct nominal, the selected Event and its own
        // indication still qualify a repeat of the preceding dose.
        if (embedded || action.args.some(arg => repeatMedicationReference(arg) ||
            arg.role === AdviceArgumentRole.Amount && arg.quantity?.unit && !arg.relation) ||
            action.args.every(arg => args.indexOf(arg) >= 0 || ownsProcedureIndication(action, arg))) return true;
      }
    }
    // A point or cadence on the referenced dose gives the follow-up
    // its own Time. The prior Amount alone cannot settle its supply.
    if (prior && prior.end <= action.span.start && action.args[0] &&
        repeatMedicationReference(action.args[0]) &&
        (timedNominalRepeat(action) || action.args.some(isIndicatedRepeatEvent))) return true;
    // A count and a course do not locate the repeated doses in
    // time. A distinct procedure Object need not consume medicine.
    if (prior && prior.end <= action.span.start && action.args.some(isRepeatOccurrence) &&
        (embedded || object?.role === AdviceArgumentRole.Amount || isRepeatOccurrence(object))) return true;
    // A bare follow-up can select an unresolved date, a dated point
    // or an unresolved count. An elapsed reference or an indication
    // still leaves the quantity of that follow-up open.
    if (prior && prior.end <= action.span.start && action.args[0]?.role === AdviceArgumentRole.Time &&
        action.args.every(arg => arg.role === AdviceArgumentRole.Time || repeatCourse(arg) ||
          isElapsedRepeatReference(arg) || arg.role === AdviceArgumentRole.Manner && ownsProcedureIndication(action, arg)) &&
        action.args.some(arg => arg.authoredPhrase && isLocalRepeatEvent(arg) &&
          (!arg.normalized || action.args.some(other => other !== arg && isLocalRepeatEvent(other))))) return true;
    const nominal = prior && prior.end <= action.span.start && directRepeatNominal(action);
    if (nominal && (embedded || nominal.role === AdviceArgumentRole.Amount) &&
        (action.args.some(isCadenceArgument) || action.args.some(isLocalRepeatEvent) ||
          action.args.length === 2 && ownsProcedureIndication(action, action.args[1]))) return true;
    const possibleAmount = !!embedded && (action.args.length === 1 || !!cadence || !!prnTime ||
      action.args.length === 2 && (isElapsedRepeatReference(action.args[1]) || guarded && isRepeatTime(action.args[1])));
    if (possibleAmount && (prnTime || modal && action.args.length === 1 ||
        action.args.length > 1 && synsem.head.schedule?.when?.[0] === EventTiming.Immediate)) return true;
    // The same selected conjunction or Then edge licenses a dependent
    // nominal with or without an overt time daughter.
    const direct = prior && prior.end <= action.span.start && (possibleAmount && action.args.length === 1 ||
      guarded && (!action.args.length || action.args.length === 1 &&
        (action.args[0].role === AdviceArgumentRole.Amount && action.args[0].quantity?.unit ||
         repeatMedicationReference(action.args[0]))));
    if (direct && !primary && synsem.head.schedule?.when?.[0] === EventTiming.Immediate && actions[0] === action) return true;
    // A course bound follows its point. It does not replace the
    // selected Time that licenses the dependent Amount or reference.
    const argument = cadence || scope && (action.args.find(isCadenceArgument) ||
      action.args.find(isLocalRepeatEvent)) || action.args[action.args.length - 1];
    // A course before a cadence closes the same direct nominal. It
    // cannot itself establish a second scheduled administration.
    const boundary = choice && argument ? action.args.indexOf(argument) : -1;
    const complement = boundary > 0 && repeatCourse(action.args[boundary - 1])
      ? action.args[boundary - 1] : argument;
    if (!direct && (!argument || !selectsRepeatDose(action, possibleAmount || !!scope?.head.dose, complement) ||
        !(isElapsedRepeatReference(argument) || (modal || choice || scope) && isRepeatTime(argument)))) continue;
    // The Immediate Amount is an actual antecedent even when its verb
    // is omitted. An elapsed Repeat can select it without a THEN edge.
    // A modal or an alternative follow-up keeps that amount independent.
    if (synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
        (modal || choice || !binding && elapsedRepeatHead(action)) &&
        (!primary || actions[0] === primary) && actions[primary ? 1 : 0] === action &&
        !synsem.valence.instructionCoordinations?.some(edge => edge.coordination === "disjunction" &&
          occurrences.current(edge.right) === action)) {
      const prior = binding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
      if (prior && prior.end <= action.span.start) return true;
    }
    // An independent sequence already has a second measured member.
    // A local repeat on this same administration has no separate point,
    // whether a guard is present or the Amount reference stayed open.
    if (primary) for (const edge of synsem.valence.instructionCoordinations ?? []) {
      if (edge.coordination === "conjunction" && occurrences.current(edge.left) === primary &&
          occurrences.current(edge.right) === action) return true;
    }
    for (const edge of synsem.cont.instructionRelations ?? []) {
      if (edge.kind !== AdviceRelation.Then || !edge.to.action ||
          occurrences.current(edge.to.action) !== action) continue;
      if (primary ? edge.from.action && occurrences.current(edge.from.action) === primary
          : edge.from.administration) return true;
    }
  }
  return undefined;
}

export function mergeInstructionReferences(
  left: readonly HpsgInstructionReference[] | undefined, right: readonly HpsgInstructionReference[] | undefined
): readonly HpsgInstructionReference[] | undefined {
  if (!left?.length) return right;
  if (!right?.length) return left;
  const result = left.slice();
  const seen = new ActionArgumentIndex();
  for (const prior of left) seen.add(selectedActionOrigin(prior.frame), prior.argument);
  for (const reference of right) {
    if (seen.add(selectedActionOrigin(reference.frame), reference.argument) === undefined) result.push(reference);
  }
  return result;
}

function selectedConditionReferences(target: HpsgSynsem, frames: readonly AdviceFrame[]): Set<AdviceFrame> | undefined {
  const references = target.valence.instructionReferences;
  if (!references?.length || !frames.length) return;
  const occurrences = selectedActionOccurrences(frames);
  let owners: Set<AdviceFrame> | undefined;
  for (const reference of references) {
    const owner = occurrences.current(reference.frame);
    if (owner) (owners ??= new Set()).add(owner);
  }
  return owners;
}

/** A selected Activity referring to administration binds to one actual earlier
 * measured head. Ambiguous multiple administrations retain their open valence. */
export function referencedAdministrationDaughter(
  left: HpsgSynsem, right: HpsgSynsem, amounts: readonly HpsgInstructionAmount[] | undefined,
  actions: readonly AdviceFrame[] | undefined
): HpsgInstructionAmount | undefined {
  if (!amounts || amounts.length < 2 || !actions?.length) return undefined;
  const references: AdministrationReference[] = [];
  for (const source of [left, right]) {
    for (const reference of source.valence.instructionReferences ?? [])
      references.push({ source: reference.sourceRange, owner: reference.frame });
    for (const event of source.cont.eventSelections ?? [])
      for (const argument of event.arguments ?? event.timing?.arguments ?? []) {
        const coding = argument.coding;
        if (argument.role === AdviceArgumentRole.Activity && argument.relation === "after" && argument.span &&
            (argument.conceptId === "medication-administration" ||
              coding?.system === "http://snomed.info/sct" && coding.code === "18629005"))
          references.push({ source: argument.span, owner: event.owner });
      }
  }
  if (!references.length) return;
  const first = new Map<AdviceFrame, AdviceFrame>();
  for (const frame of actions) {
    const origin = selectedActionOrigin(frame);
    if (!first.has(origin)) first.set(origin, frame);
  }
  // An owner has to carry an Amount itself. Earlier eligible Amounts
  // are occurrences, so a second one from the same origin is ambiguous.
  const measured = new Set<AdviceFrame>();
  const prior = new Map<AdviceFrame, HpsgInstructionAmount | null>();
  for (const member of amounts) {
    const binding = member.dose.actionBinding!;
    const owner = selectedActionOrigin(binding.administration ?? binding.frame);
    measured.add(owner);
    if (member.method && owner.polarity !== AdvicePolarity.Negate && first.has(owner))
      prior.set(owner, prior.has(owner) ? null : member);
  }
  // Only zero, one, or multiple predecessors are observable. Keep the
  // three owners with earliest ends. One can be the reference
  // owner itself, which does not count toward the other two.
  const earliest: AdviceFrame[] = [];
  for (const owner of prior.keys()) {
    let at = earliest.length;
    while (at && earliest[at - 1].span.end > owner.span.end) at--;
    if (at < 3) {
      earliest.splice(at, 0, owner);
      if (earliest.length > 3) earliest.pop();
    }
  }
  if (!earliest.length) return;
  const implicit = references.filter(reference => !reference.owner);
  if (implicit.length) selectActivityOwners(implicit, actions);
  for (const reference of references) {
    const owner = reference.owner ? first.get(selectedActionOrigin(reference.owner)) : reference.selected;
    if (!owner || owner.polarity === AdvicePolarity.Negate) continue;
    const origin = selectedActionOrigin(owner);
    if (!measured.has(origin)) continue;
    let chosen: HpsgInstructionAmount | null | undefined;
    for (const other of earliest) {
      if (other === origin || other.span.end > origin.span.start) continue;
      if (chosen) { chosen = null; break; }
      chosen = prior.get(other);
      if (!chosen) break;
    }
    if (chosen) return chosen;
  }
}

interface AdministrationReference {
  source: TextRange;
  owner?: AdviceFrame;
  selected?: AdviceFrame;
}

/** An Event without a named owner selects the first Action having an
 * Activity wholly inside its source. Sweep starts from right to left.
 * Each subtree records the least eligible end in declaration order.
 * Crossing and duplicate intervals never require enumerating matches. */
function selectActivityOwners(references: AdministrationReference[], actions: readonly AdviceFrame[]) {
  const spans: { start: number; end: number; index: number }[] = [];
  for (let index = 0; index < actions.length; index++) for (const argument of actions[index].args) {
    if (argument.role === AdviceArgumentRole.Activity && argument.span &&
        (argument.conceptId === "medication-administration" ||
          argument.coding?.code === "18629005" && argument.coding.system === "http://snomed.info/sct"))
      spans.push({ start: argument.span.start, end: argument.span.end, index });
  }
  if (!spans.length) return;
  spans.sort((a, b) => b.start - a.start);
  references.sort((a, b) => b.source.start - a.source.start);
  let width = 1;
  while (width < actions.length) width *= 2;
  const ends = new Array<number>(2 * width).fill(Infinity);
  let i = 0;
  for (const reference of references) {
    const { start, end } = reference.source;
    while (i < spans.length && spans[i].start >= start) {
      const span = spans[i++];
      for (let node = width + span.index; node && span.end < ends[node]; node = Math.floor(node / 2))
        ends[node] = span.end;
    }
    if (ends[1] > end) continue;
    let node = 1;
    while (node < width) {
      node *= 2;
      if (ends[node] > end) node++;
    }
    reference.selected = actions[node - width];
  }
}

export interface SelectedActionScope {
  owner?: AdviceFrame;
  argument?: AdviceArgument;
  attachmentClass: "administration" | "procedure";
}

/** Read the selected Action's own local argument; a covering lexical
 * envelope is not an argument or a second owner. */
function selectedScopeArgument(source: TextRange, action: AdviceFrame,
  role?: AdviceArgumentRole, previous?: AdviceArgument): AdviceArgument | undefined {
  let selected = previous;
  for (const candidate of action.args) {
    if (role && candidate.role !== role) continue;
    const span = candidate.span;
    if (!span || span.start >= source.end || source.start >= span.end) continue;
    if (!selected?.span || span.end - span.start < selected.span.end - selected.span.start)
      selected = candidate;
  }
  return selected;
}

/** Resolve an unbound local complement, or carry its named selected owner. */
export function selectedActionScope(
  sourceRange: TextRange, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  expectedOwner?: AdviceFrame, role?: AdviceArgumentRole
): SelectedActionScope {
  if (expectedOwner) return selectedDaughterScope(sourceRange, actions, dose, method, expectedOwner, role);
  let owner: AdviceFrame | undefined, argument: AdviceArgument | undefined;
  for (const action of actions ?? []) {
    const selected = selectedScopeArgument(sourceRange, action, role, argument);
    if (selected !== argument) { owner = action; argument = selected; }
  }
  return owner ? { owner, argument, attachmentClass: selectedActionAttachment(owner, dose, method, argument) }
    : { attachmentClass: "administration" };
}

/** Site, Calendar and direct anchor daughters arrive with their exact
 * selected owner. Carry it through its actual refinement, without
 * searching other readings of the same head. */
function selectedDaughterScope(
  source: TextRange, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  selectedOwner: AdviceFrame | undefined, role?: AdviceArgumentRole
): SelectedActionScope {
  if (!selectedOwner) return selectedActionScope(source, actions, dose, method, undefined, role);
  const owner = actions && selectedActionOccurrences(actions).current(selectedOwner);
  if (!owner) return { attachmentClass: "procedure" };
  const argument = selectedScopeArgument(source, owner, role);
  return { owner, argument, attachmentClass: selectedActionAttachment(owner, dose, method, argument) };
}

/** A calendar/bound contribution selects an actual complete complement at its
 * mother. Partial overlaps do not manufacture an argument boundary. */
export function selectScheduleConstraintDaughters(
  constraints: HpsgScheduleConstraintDaughter[] | undefined, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): HpsgScheduleConstraintDaughter[] | undefined {
  if (!constraints) return undefined;
  return mapEventValues(constraints, constraint => {
    const scope = selectedDaughterScope(constraint.sourceRange, actions, dose, method, constraint.owner);
    const argument = scope.argument?.span, source = constraint.sourceRange;
    const completeArgument = argument && (argument.start <= source.start && source.end <= argument.end ||
      source.start <= argument.start && argument.end <= source.end);
    if (!constraint.owner && !completeArgument) return constraint;
    let selectedScope = scope.attachmentClass;
    // Method capability permits a procedural head to administer a measured
    // product; it does not make an unmeasured Site action's own For/count
    // complement an additional medication schedule. The complete selected
    // argument supplies the local license. An actual Amount or Dose owner
    // retains administration scope, including a refined same-source binding.
    if (selectedScope === "administration" && completeArgument && constraint.argument &&
        (constraint.value.count !== undefined || constraint.value.countMax !== undefined ||
          constraint.value.occurrenceCap !== undefined) &&
        scope.owner && scope.argument?.relation === AdviceRelation.For &&
        method?.procedureHead && !method.doseReference && selectedActionOwnsMethod(scope.owner, method)) {
      const binding = dose?.actionBinding;
      const doseOwner = binding?.administration ?? binding?.frame;
      let measured = Boolean(doseOwner &&
        selectedActionOrigin(doseOwner) === selectedActionOrigin(scope.owner));
      let site = false;
      for (const value of scope.owner.args) {
        if (value.role === AdviceArgumentRole.Amount && value.quantity) measured = true;
        if (value.role === AdviceArgumentRole.Site) site = true;
      }
      if (site && !measured) selectedScope = "procedure";
    }
    const owner = scope.owner ?? constraint.owner;
    return constraint.owner === owner && constraint.selectedScope === selectedScope
      ? constraint : { ...constraint, owner, selectedScope };
  });
}

/** Project only the actual bound/calendar daughters selected for administration.
 * Identical independently selected values remain available to the main schedule. */
export function scopeScheduleConstraints(
  schedule: HpsgScheduleFeature | undefined, constraints: readonly HpsgScheduleConstraintDaughter[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule || !constraints?.length) return schedule;
  // Procedure constraints can only remove these schedule values. Source ranges
  // are adjusted only after a value was removed, so an unrelated schedule is
  // already the exact result and needs no partition arrays.
  const sourceCadence = schedule.period !== undefined && schedule.periodUnit !== undefined &&
    Boolean(schedule.sourceRanges?.length);
  if (!schedule.dayOfWeek?.length && schedule.count === undefined &&
      schedule.countMax === undefined && schedule.occurrenceCap === undefined &&
      schedule.maxDosePerPeriod === undefined && !sourceCadence && !schedule.clockWindow) return schedule;
  const local = constraints.filter(value => value.selectedScope === "procedure");
  if (!local.length) return schedule;
  const admitted = constraints.filter(value => value.selectedScope !== "procedure");
  let selected = schedule;
  if (schedule.dayOfWeek?.length) {
    const days = schedule.dayOfWeek.filter(day =>
      !local.some(value => value.value.dayOfWeek?.indexOf(day) !== undefined && value.value.dayOfWeek.indexOf(day) >= 0) ||
      admitted.some(value => value.value.dayOfWeek?.indexOf(day) !== undefined && value.value.dayOfWeek.indexOf(day) >= 0));
    if (days.length !== schedule.dayOfWeek.length) {
      selected = { ...schedule };
      selected.dayOfWeek = days.length ? days : undefined;
    }
  }
  // An actual selected local daughter owns its complete cadence contribution.
  // Independently authored cadence keeps its own source or admitted daughter.
  const localCadence = sourceCadence &&
    // A list of constraints can share its first daughter's recurrence.
    // Every contributing range must be local, but the coordinated members
    // need not each repeat the period of their shared head.
    schedule.sourceRanges!.every(range => local.some(member => sameRange(member.sourceRange, range))) &&
    local.find(member =>
      schedule.sourceRanges!.some(range => sameRange(member.sourceRange, range)) &&
      member.value.frequency === schedule.frequency && member.value.frequencyMax === schedule.frequencyMax &&
      member.value.period === schedule.period && member.value.periodMax === schedule.periodMax &&
      member.value.periodUnit === schedule.periodUnit);
  if (localCadence && !admitted.some(member =>
      member.value.frequency === schedule.frequency && member.value.frequencyMax === schedule.frequencyMax &&
      member.value.period === schedule.period && member.value.periodMax === schedule.periodMax &&
      member.value.periodUnit === schedule.periodUnit)) {
    if (selected === schedule) selected = { ...schedule };
    selected.frequency = undefined;
    selected.frequencyMax = undefined;
    selected.period = undefined;
    selected.periodMax = undefined;
    selected.periodUnit = undefined;
  }
  for (const field of ["count", "countMax", "occurrenceCap", "maxDosePerPeriod", "clockWindow"] as const) {
    const value = schedule[field];
    if (value !== undefined && local.some(member => equalStructuredValues(member.value[field], value)) &&
        !admitted.some(member => equalStructuredValues(member.value[field], value))) {
      if (selected === schedule) selected = { ...schedule };
      selected[field] = undefined;
    }
  }
  if (selected === schedule) return schedule;
  const ranges = schedule.sourceRanges?.filter(range =>
    !local.some(member => sameRange(member.sourceRange, range)) ||
    admitted.some(member => sameRange(member.sourceRange, range)));
  selected.sourceRanges = ranges?.length ? ranges : undefined;
  return Object.keys(selected).some(key => ["sourceRanges", "attachmentClass", "timingCode"].indexOf(key) < 0 &&
    selected[key as keyof HpsgScheduleFeature] !== undefined) ? selected : undefined;
}

/** A selected lexical anchor can supply its own Time nominal. */
export function bareEventTime(
  anchor: EventAnchor | undefined, sourceText: (start: number, end: number) => string
): AdviceArgument | undefined {
  if (!anchor?.bare || anchor.nominalEvent !== anchor.event) return;
  const span = anchor.sourceRange;
  return anchor.lexicalArgument ?? {
    role: AdviceArgumentRole.Time, text: sourceText(span.start, span.end), normalized: anchor.event, span
  };
}

/** A terminal Until governs a point, not another occurrence of the
 * independently scheduled dose. Discharge the actual marker and retain
 * the lexical Clock or bare Event on the same selected Action. */
export function selectTerminalTimeArgument(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
  sourceText?: (start: number, end: number) => string, tokens?: HpsgSign["tokens"]
): HpsgSynsem {
  const links = synsem.cont.instructionRelationMarkers, marker = links?.[0];
  const { method, dose } = left.synsem.head, binding = dose?.actionBinding;
  const actions = synsem.valence.instructionActions, temporal = synsem.valence.temporal;
  if (!marker || links!.length !== 1 || marker.kind !== AdviceRelation.Until || marker.implicit ||
      !sourceText || !tokens || left.span.end !== right.span.start || right.span.end !== tokens.length ||
      !left.synsem.valence.temporal?.independentCadence || !method || !binding || binding.preparation ||
      actions?.length !== 1 || !temporal || right.synsem.head.dose || right.synsem.head.method ||
      right.synsem.cont.eventSelections?.length) return synsem;
  const owner = actions[0], end = tokens.length - 1;
  if (owner.relation || owner.span.end > marker.sourceRange.start ||
      selectedActionOrigin(owner) !== selectedActionOrigin(binding.frame) ||
      owner.args.indexOf(binding.argument) < 0 || !selectedActionOwnsMethod(owner, method) ||
      selectedActionAttachment(owner, dose, method) !== "administration") return synsem;
  const clock = temporal.clocks?.length === 1 ? temporal.clocks[0] : undefined;
  const anchor = temporal.eventAnchors?.length === 1 ? temporal.eventAnchors[0] : undefined;
  const point = clock ?? anchor, range = point?.sourceRange;
  if (!point || !range || point.owner || point.relation || clock && anchor ||
      tokens[right.span.start - 1]?.sourceStart !== marker.sourceRange.start ||
      tokens[right.span.start - 1].sourceEnd !== marker.sourceRange.end ||
      range.start !== tokens[right.span.start].sourceStart || range.end !== tokens[end].sourceEnd ||
      !right.synsem.head.schedule?.sourceRanges?.every(value => sameRange(value, range))) return synsem;
  const nominal = clock?.arguments?.length === 1 ? clock.arguments[0] : bareEventTime(anchor, sourceText);
  if (nominal?.role !== AdviceArgumentRole.Time || nominal.relation || !nominal.span ||
      !sameRange(nominal.span, range)) return synsem;
  const argument = { ...nominal, relation: marker.kind };
  const span = { start: owner.span.start, end: range.end };
  const frame = preserveSelectedActionOrigin(owner, { ...owner, relation: marker.kind,
    args: owner.args.concat(argument), sourceText: sourceText(span.start, span.end), span });
  const scoped = clock ? { ...temporal, clocks: [{ ...clock, owner: frame, arguments: [argument],
    relation: marker.kind, selectedScope: "procedure" as const }] } :
    { ...temporal, eventAnchors: [{ ...anchor!, owner: frame, lexicalArgument: argument,
      selectedScope: "procedure" as const }] };
  return publishSelectedActionOccurrences({ ...synsem,
    head: { ...synsem.head, schedule: left.synsem.head.schedule },
    valence: { ...synsem.valence, temporal: scoped },
    cont: { ...synsem.cont, instructionRelationMarkers: undefined } }, method, [frame]);
}

/** A shared relational head selects a bare coordinated Clock complement.
 * An overt clock lead, approximation, Amount or independent directive on
 * the right has its own interpretation. Keep the second point's own span. */
export function coordinatedClockHead(
  head: HpsgClockDaughter, next: HpsgClockDaughter, link: TextRange
): AdviceArgument | undefined {
  if (head.relation !== AdviceRelation.Before && head.relation !== AdviceRelation.After ||
      head.sourceRange.end > link.start || link.end > next.sourceRange.start ||
      next.relation || next.owner || !next.arguments?.length || next.values.length !== next.arguments.length) return;
  const points = next.arguments, governor = head.arguments?.[0];
  if (governor && governor.relation === head.relation &&
      points[0].span?.start === next.sourceRange.start && points[points.length - 1].span?.end === next.sourceRange.end &&
      points.every((point, i) => point.role === AdviceArgumentRole.Time && !hasAdviceArgumentFacts(point) &&
        point.normalized === next.values[i])) return governor;
}

export function sharedRelativeClockComplements(
  clocks: HpsgClockDaughter[], left: HpsgSynsem, right: HpsgSynsem
): HpsgClockDaughter[] {
  if (clocks.length < 2 || right.head.dose || right.head.method || right.valence.instructionActions?.length ||
      left.cont.coordinationMarker && right.cont.coordinationMarker) return clocks;
  const link = left.cont.coordinationMarker ?? right.cont.coordinationMarker;
  if (!link?.sourceRange || link.implicit ||
      link.coordination !== "disjunction" && link.coordination !== "conjunction") return clocks;
  for (let i = 1; i < clocks.length; i++) {
    const head = clocks[i - 1], next = clocks[i], relation = head.relation;
    const governor = coordinatedClockHead(head, next, link.sourceRange);
    if (!governor) continue;
    const result = clocks.slice();
    result[i] = { ...next, relation, arguments: next.arguments!.map(point => ({ ...point, relation,
      ...(governor.quantity ? { quantity: governor.quantity } : {}) })) };
    return result;
  }
  return clocks;
}

/** Convert actual ordered Clock daughters and their explicit internal links
 * into disjunctive windows, without choosing an Action or a schedule. */
export function relativeClockOptions(
  clocks: readonly HpsgClockDaughter[], marker: HpsgSynsem["cont"]["coordinationMarker"],
  links: NonNullable<HpsgSynsem["valence"]["temporal"]>["coordinationRanges"]
): AdviceArgument["clockAlternatives"] {
  if (clocks.length < 2 || (!marker || marker.coordination !== "disjunction") && !links?.length) return;
  const options: NonNullable<AdviceArgument["clockAlternatives"]> = [];
  let nextLink = 0;
  for (let i = 0; i < clocks.length; i++) {
    const clock = clocks[i], range = clock.sourceRange, relation = clock.relation;
    if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After ||
        !clock.arguments?.length || clock.arguments.length !== clock.values.length) return;
    const limits: NonNullable<AdviceArgument["clockAlternatives"]> = [];
    for (let j = 0; j < clock.values.length; j++) {
      const arg = clock.arguments[j];
      if (arg.role !== AdviceArgumentRole.Time || arg.relation !== relation || arg.normalized !== clock.values[j]) return;
      limits.push({ relation, time: clock.values[j], ...(arg.quantity ? { quantity: arg.quantity } : {}) });
    }
    if (i) {
      const previous = clocks[i - 1].sourceRange;
      while (links && nextLink < links.length && links[nextLink].start < previous.end) nextLink++;
      const closed = links?.[nextLink];
      const boundary = marker?.sourceRange;
      const edge = boundary && previous.end <= boundary.start && boundary.end <= range.start ? marker :
        closed && closed.end <= range.start ? closed : undefined;
      if (!edge || edge.implicit) return;
      if (edge.coordination === "conjunction") {
        (options[options.length - 1].and ??= []).push(...limits);
        continue;
      }
      if (edge.coordination !== "disjunction") return;
    }
    // Multiple points of a single lexical Clock are conjunctive.
    options.push(limits.length === 1 ? limits[0] : { ...limits[0], and: limits.slice(1) });
  }
  return options.length > 1 ? options : undefined;
}

/** Only actual relative Clock daughters of one selected Action can form
 * a choice. Use the current marker and the links discharged in its two
 * daughters, so conjunctions stay inside their own alternative regardless
 * of which side of the OR was built first. */
function relativeClockChoice(
  clocks: readonly HpsgClockDaughter[], action: AdviceFrame,
  marker: HpsgSynsem["cont"]["coordinationMarker"],
  links: NonNullable<HpsgSynsem["valence"]["temporal"]>["coordinationRanges"],
  sourceText: (start: number, end: number) => string
): AdviceFrame | undefined {
  if ((!marker?.sourceRange || marker.implicit || marker.coordination !== "disjunction") &&
      !links?.some(edge => edge.coordination === "disjunction")) return;
  const span = { start: clocks[0].sourceRange.start, end: clocks[clocks.length - 1].sourceRange.end };
  // A provisional lexical Time can already cover the whole list. Its
  // signed arguments replace that one slot only after every link closes.
  const covering = action.args.find(arg => arg.role === AdviceArgumentRole.Time &&
    arg.relation === clocks[0].relation && !arg.clockAlternatives && !arg.authoredPhrase &&
    !hasAdviceArgumentFacts({ ...arg, relation: undefined }) && arg.span && span.start <= arg.span.start &&
    arg.span.start < clocks[0].sourceRange.end && arg.span.end === span.end);
  const first = action.args.findIndex(arg => arg === covering || arg === clocks[0].arguments?.[0] ||
    arg.clockAlternatives && arg.span?.start === span.start);
  if (first < 0) return;
  let cursor = first;
  for (let i = 0; i < clocks.length; i++) {
    const clock = clocks[i], range = clock.sourceRange, part = action.args[cursor];
    if (!part || !clock.arguments?.length || clock.arguments.length !== clock.values.length ||
        clock.relation !== AdviceRelation.Before && clock.relation !== AdviceRelation.After) return;
    if (part === covering) {
      if (i === clocks.length - 1) cursor++;
    } else if (part === clock.arguments[0]) {
      if (!clock.arguments.every((point, j) => point === action.args[cursor + j])) return;
      cursor += clock.arguments.length;
    }
    else if (part.clockAlternatives && part.span && part.span.start <= range.start && range.end <= part.span.end) {
      if (range.end === part.span.end) cursor++;
    } else return;
  }
  const options = relativeClockOptions(clocks, marker, links);
  if (!options) return;
  const args = action.args.slice();
  args.splice(first, cursor - first, { role: AdviceArgumentRole.Time, span, authoredPhrase: true,
    clockAlternatives: options, text: sourceText(span.start, span.end) });
  return preserveSelectedActionOrigin(action, { ...action, args });
}

/** A list of exact Clock points without its own recipient. All positions
 * must belong to these daughters, including each point of a lexical list. */
export function unboundClockPositions(s: HpsgSynsem, recipient?: AdviceFrame): HpsgClockDaughter[] | undefined {
  const temporal = s.valence.temporal, clocks = temporal?.clocks, times = s.head.schedule?.timeOfDay;
  const actions = s.valence.instructionActions;
  if (!clocks?.length || !times?.length || s.head.method || s.cont.utterance || temporal?.eventAnchors?.length ||
      (recipient ? actions?.length !== 1 || actions[0] !== recipient : s.head.dose || actions?.length)) return;
  let at = 0;
  for (const clock of clocks) {
    if (clock.owner || clock.relation || clock.selectedScope === "procedure" ||
        !clock.arguments?.length || clock.arguments.length !== clock.values.length) return;
    for (let i = 0; i < clock.values.length; i++) {
      const arg = clock.arguments[i];
      if (!arg.span || arg.role !== AdviceArgumentRole.Time || arg.quantity ||
          arg.relation && arg.relation !== AdviceRelation.On ||
          arg.normalized !== clock.values[i] || clock.values[i] !== times[at++]) return;
    }
  }
  return at === times.length ? clocks : undefined;
}

/** A complete exact-Time operand, without other schedule restrictions.
 * Both the native receiving projection and concrete unification read this. */
export function unboundConjunctiveClockPositions(s: HpsgSynsem) {
  const timing = s.head.schedule, temporal = s.valence.temporal;
  if (!timing || !temporal || s.valence.prn || s.valence.site ||
      s.head.route || s.cont.condition || s.cont.clinicalAdjunct) return;
  for (const key in timing) if (key !== "timeOfDay" && key !== "sourceRanges" && key !== "attachmentClass" &&
      timing[key as keyof typeof timing] !== undefined) return;
  for (const key in temporal) if (key !== "clocks" && key !== "coordinationRanges" &&
      temporal[key as keyof typeof temporal] !== undefined) return;
  for (const edge of temporal.coordinationRanges ?? []) if (edge.coordination !== "conjunction") return;
  return unboundClockPositions(s);
}

/** Members of an actually coordinated prohibition, selected by the same
 * explicit negative head. A separately signed action cannot borrow its
 * clock. The original coordination is preserved, not resynthesized. */
export function sharedSignedClockRecipients(target: HpsgSynsem, actions: AdviceFrame[],
  edges = target.valence.instructionCoordinations): boolean {
  // Directive unification carries the joint edges on its left daughter;
  // Utterance supplies them on the signed Action daughter itself.
  const heads = target.valence.instructionDirectives;
  if (!edges || edges.length !== actions.length - 1 || heads?.length !== actions.length ||
      actions.length < 2 || target.head.dose || target.head.method ||
      target.valence.instructionWithholding?.length || target.valence.instructionCondition) return false;
  const index = new Map<AdviceFrame, number>();
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i], original = selectedActionOrigin(action);
    if (index.has(original) || action.polarity !== AdvicePolarity.Negate || action.force !== AdviceForce.Warning ||
        !!i !== (action.polaritySource === "shared")) return false;
    index.set(original, i);
  }
  const headMembers = new Set<number>(), links = new Set<number>();
  for (const h of heads) {
    const at = index.get(selectedActionOrigin(h.frame));
    if (at === undefined || headMembers.has(at) || !!h.explicit !== (at === 0) ||
        h.dependent || h.complementRelation || h.unresolvedCoordinationTail) return false;
    headMembers.add(at);
  }
  for (const edge of edges) {
    const at = index.get(selectedActionOrigin(edge.right));
    if (!at || links.has(at) || index.get(selectedActionOrigin(edge.left)) !== at - 1 ||
        edge.implicit || edge.coordination !== "disjunction") return false;
    links.add(at);
  }
  return true;
}

/** Only the adjacent, selected negative directive can consume these complete
 * exact Time arguments. A true intervening instruction or an unresolved
 * choice never becomes an independent medication schedule. */
export function bindFrontedSignedClockPositions(
  time: HpsgSynsem, target: HpsgSynsem, actions: AdviceFrame[] | undefined,
  sourceText: ((start: number, end: number) => string) | undefined,
  headDelimiter?: TextRange
): AdviceFrame[] | undefined {
  const owner = actions?.[0];
  if (!actions || !owner || !sourceText || owner.polarity !== AdvicePolarity.Negate || target.head.dose || target.head.method ||
      !target.valence.instructionDirectives?.some(d => d.explicit && d.frame === owner) ||
      target.valence.temporal?.clocks?.length) return actions;
  if (actions.length > 1) {
    if (!sharedSignedClockRecipients(target, actions, target.valence.instructionCoordinations ?? time.valence.instructionCoordinations)) return actions;
    for (const action of actions) for (const arg of action.args) if (arg.role === AdviceArgumentRole.Time) return actions;
  }
  const points = unboundConjunctiveClockPositions(time);
  if (!points?.length) return actions;
  const first = points[0].sourceRange.start, end = points[points.length - 1].sourceRange.end;
  if (end > owner.span.start || owner.args.some(arg => arg.span && arg.span.start < end)) return actions;
  const timeDelimiter = implicitCoordinationRange(time.cont);
  if ((time.cont.coordinationMarker || time.cont.instructionRelationMarkers?.length) && !timeDelimiter ||
      timeDelimiter && headDelimiter && !sameRange(timeDelimiter, headDelimiter)) return actions;
  const delimiter = timeDelimiter ?? headDelimiter;
  if (delimiter) {
    if (delimiter.start < end || delimiter.end > owner.span.start ||
        sourceText(end, delimiter.start).trim() || sourceText(delimiter.end, owner.span.start).trim()) return actions;
  } else if (sourceText(end, owner.span.start).trim()) return actions;
  const args = owner.args.slice();
  for (const point of points) for (const arg of point.arguments!) args.push(arg);
  const span = { start: first, end: owner.span.end };
  const bound = [preserveSelectedActionOrigin(owner, { ...owner, span, args, sourceText: sourceText(first, span.end) })];
  for (let i = 1; i < actions.length; i++) {
    const peer = actions[i], own = peer.args.slice();
    for (const point of points) for (const arg of point.arguments!) own.push(arg);
    bound.push(preserveSelectedActionOrigin(peer, { ...peer, args: own }));
  }
  return bound;
}

/** The selected OR joins two complete clock operands. A lexical list
 * within either operand remains a conjunction. */
export function clockPositionChoice(s: HpsgSynsem) {
  const marker = s.cont.coordinationMarker;
  if (marker?.coordination !== "disjunction" || marker.implicit || !marker.sourceRange) return;
  const clocks = unboundClockPositions(s);
  if (!clocks || s.valence.temporal?.coordinationRanges?.some(edge => edge.coordination === "disjunction")) return;
  const link = marker.sourceRange;
  const split = clocks.findIndex(point => link.end <= point.sourceRange.start);
  if (split <= 0) return;
  const relation = nativeCombinationStrategies.scheduledPositionRelation.run(
    clocks[split - 1].sourceRange, clocks[split].sourceRange, marker);
  if (relation?.kind !== "choose") return;
  return { clocks, link: relation.range, split };
}

/** A relative Clock discharges the unique selected head's Time valence.
 * Its actual argument remains the same across different binary associations. */
export function bindSelectedRelativeClockDaughters(
  clocks: HpsgClockDaughter[] | undefined, actions: AdviceFrame[] | undefined,
  method: HpsgMethodFeature | undefined, sourceText?: (start: number, end: number) => string,
  left?: HpsgSynsem["cont"], right?: HpsgSynsem["cont"],
  links?: NonNullable<HpsgSynsem["valence"]["temporal"]>["coordinationRanges"],
  fronted = false
): AdviceFrame[] | undefined {
  if (!clocks?.some(clock => clock.relation === "before" || clock.relation === "after") ||
      !actions?.length || method && actions.length !== 1) return actions;
  const boundaries = [...(left?.instructionRelationMarkers ?? []), ...(right?.instructionRelationMarkers ?? []),
    ...(left?.instructionRelations ?? []), ...(right?.instructionRelations ?? [])];
  const separates = (from: number, to: number) => boundaries.some(boundary =>
    boundary.kind === AdviceRelation.Then && !boundary.implicit &&
    from <= boundary.sourceRange.start && boundary.sourceRange.end <= to);
  let selected = actions;
  for (const clock of clocks) {
    if (clock.owner || clock.relation !== "before" && clock.relation !== "after") continue;
    // A registered Action supplies its own head when there is no Method carrier.
    const heads = selected.map(action => method
      ? selectedActionOwnsMethod(action, method) ? method.sourceRange : undefined
      : intrinsicActionDirective(action)?.head);
    const candidates: number[] = [];
    heads.forEach((head, index) => {
      if (head && (head.end <= clock.sourceRange.start &&
          (method || !separates(head.end, clock.sourceRange.start)) ||
          fronted && clock.sourceRange.end <= head.start && !separates(clock.sourceRange.end, head.start)))
        candidates.push(index);
    });
    if (candidates.length !== 1) continue;
    const index = candidates[0], owner = selected[index];
    // A later explicit sequence may be composed before this Time complement.
    // Its selected boundary must keep every other actual head beyond the Clock.
    if (selected.length > 1 && !heads.every((head, other) => other === index || head &&
        clock.sourceRange.end <= head.start && separates(clock.sourceRange.end, head.start))) continue;
    let args = owner.args, end = owner.span.end;
    for (const argument of clock.arguments ?? []) {
      const span = argument.span;
      if (argument.role !== AdviceArgumentRole.Time || argument.relation !== clock.relation ||
          !span || span.start < clock.sourceRange.start || span.end > clock.sourceRange.end) continue;
      const index = args.findIndex(value => value.span && value.span.start < span.end && span.start < value.span.end);
      if (index >= 0) {
        // A lexical Action may already carry the point at the right edge
        // of the selected measure. The whole Time discharges that same slot.
        const point = args[index];
        if (!argument.quantity || point.quantity || point.clockAlternatives || point.relationAlternatives ||
            point.role !== argument.role || point.relation !== argument.relation || !point.normalized ||
            point.normalized !== argument.normalized || point.span!.end !== span.end || point.span!.start <= span.start ||
            args.some((other, j) => j !== index && other.span && other.span.start < span.end && span.start < other.span.end))
          continue;
        if (args === owner.args) args = args.slice();
        args[index] = argument;
      } else {
        if (args === owner.args) args = args.slice();
        args.push(argument);
      }
      end = Math.max(end, clock.sourceRange.end);
    }
    if (args === owner.args) continue;
    const span = { start: fronted ? Math.min(owner.span.start, clock.sourceRange.start) : owner.span.start, end };
    if (selected === actions) selected = actions.slice();
    selected[index] = preserveSelectedActionOrigin(owner, {
      ...owner, args, span, sourceText: sourceText?.(span.start, span.end) ?? owner.sourceText
    });
  }
  const marker = left?.coordinationMarker ?? right?.coordinationMarker;
  if (sourceText && clocks.length > 1 && (marker || links?.length) && !(left?.coordinationMarker && right?.coordinationMarker)) {
    for (let index = 0; index < selected.length; index++) {
      const choice = relativeClockChoice(clocks, selected[index], marker, links, sourceText);
      if (!choice) continue;
      if (selected === actions) selected = actions.slice();
      selected[index] = choice;
      break;
    }
  }
  return selected;
}

/** A Clock inside the selected withholding Object is a target, not a new
 * administration time. Keep its actual Clock arguments and current Action. */
function selectedWithholdingClockOwner(
  clock: HpsgClockDaughter, actions: readonly AdviceFrame[] | undefined,
  withholding: HpsgSynsem["valence"]["instructionWithholding"]
): AdviceFrame | undefined {
  if (!withholding?.length || !actions?.length) return undefined;
  let selected: AdviceFrame | undefined;
  for (const daughter of withholding) {
    if (daughter.adviceOnly || !daughter.target.timeOfDay?.length ||
        !clock.values.every(value => daughter.target.timeOfDay!.indexOf(value) >= 0)) continue;
    const owner = actions.find(action => selectedActionOrigin(action) === selectedActionOrigin(daughter.frame));
    if (owner?.predicate.semanticClass !== "withhold-administration" || !owner.args.some(argument =>
        argument.role === AdviceArgumentRole.Object && argument.span &&
        argument.span.start <= clock.sourceRange.start && clock.sourceRange.end <= argument.span.end)) continue;
    if (selected && selected !== owner) return undefined;
    selected = owner;
  }
  return selected;
}

/** Scope is selected from actual daughters, never from other lexical candidates. */
export function selectClockDaughters(
  clocks: HpsgClockDaughter[] | undefined, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  withholding?: HpsgSynsem["valence"]["instructionWithholding"]
): HpsgClockDaughter[] | undefined {
  if (!clocks?.length) return clocks;
  return mapEventValues(clocks, clock => {
    const selected = selectedActionScope(clock.sourceRange, actions, dose, method, undefined, AdviceArgumentRole.Time);
    const targetOwner = !selected.owner ? selectedWithholdingClockOwner(clock, actions, withholding) : undefined;
    const owner = targetOwner ?? selected.owner;
    // A directional clock on an unheaded Amount is still a constraint,
    // even when there is no overt Action to bind its Time argument.
    const relative = (clock.relation === "before" || clock.relation === "after") &&
      (selected.argument?.role === AdviceArgumentRole.Time &&
        (selected.argument.relation === clock.relation ||
          selectedRelativeClockChoice(selected.argument, clocks)) ||
       !owner && dose && clock.arguments?.some(value =>
         value.role === AdviceArgumentRole.Time && value.relation === clock.relation));
    const selectedScope = targetOwner || relative ? "procedure" : selected.attachmentClass;
    if (clock.owner === owner && clock.selectedScope === selectedScope) return clock;
    return { ...clock, owner, selectedScope };
  });
}

/** Directional points name a bound, not an exact administration hour. */
export function unownedRelativeClock(clock: HpsgClockDaughter): boolean {
  return !clock.owner && (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After);
}

/** A selected local bound is carried as an instruction by an unheaded
 * Amount, not as an exact time to execute. */
export function unownedMeasuredClockBound(clock: HpsgClockDaughter): boolean {
  return clock.selectedScope === "procedure" && unownedRelativeClock(clock);
}

/** A clock value remains tied to its own lexical daughter when schedules merge. */
export function scopeClockSchedule(
  schedule: HpsgScheduleFeature | undefined, clocks: readonly HpsgClockDaughter[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule?.timeOfDay?.length || !clocks?.length) return schedule;
  const contributed = new Set<string>(), admitted = new Set<string>();
  for (const clock of clocks) for (const value of clock.values) {
    contributed.add(value);
    if (clock.selectedScope !== "procedure" && !unownedRelativeClock(clock)) admitted.add(value);
  }
  const values = schedule.timeOfDay.filter(value => !contributed.has(value) || admitted.has(value));
  if (values.length === schedule.timeOfDay.length)
    return schedule.attachmentClass === "procedure" && values.some(value => admitted.has(value))
      ? { ...schedule, attachmentClass: "administration" } : schedule;
  const otherMeaning = Object.keys(schedule).some(key =>
    ["timeOfDay", "attachmentClass", "sourceRanges", "timingCode"].indexOf(key) < 0 &&
    schedule[key as keyof HpsgScheduleFeature] !== undefined);
  if (!values.length && !otherMeaning)
    return schedule.attachmentClass === "procedure" ? schedule : { ...schedule, attachmentClass: "procedure" };
  // The Clock no longer contributes these values. Retaining its envelope
  // here would make an independently scoped cadence look shared.
  const ranges = schedule.sourceRanges?.filter(range => !clocks.some(clock =>
    clock.selectedScope === "procedure" && sameRange(range, clock.sourceRange) &&
    clock.values.every(value => !admitted.has(value))));
  return { ...schedule, timeOfDay: values.length ? values : undefined,
    sourceRanges: ranges?.length ? ranges : undefined, attachmentClass: "administration" };
}


/** Only a bare, unresolved lexical Site can serve as a lookup for a Destination. */
export function provisionalDestinationSite(site: HpsgSiteFeature): boolean {
  return !site.actionOwner && !site.administrationOwner && !site.coding && site.source === "text" &&
    !site.coordination && !site.restrictions?.length && !site.spatialRelation && !site.administrationTargetCount;
}

/** The selected original Destination can reuse a lookup without gaining a
 * patient Site. A matching anatomical nominal keeps that same Action owner. */
export function selectedDestinationSite(site: HpsgSiteFeature, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined
): { readonly kind: "coded" | "lookup"; readonly owner: AdviceFrame; readonly argument: AdviceArgument } | undefined {
  const range = site.range;
  if (site.actionOwner || !range || !(site.coding?.code || provisionalDestinationSite(site))) return;
  const { owner, argument } = selectedActionScope(range, actions, dose, method, undefined, AdviceArgumentRole.Destination);
  // A determiner or trailing punctuation may extend the selected Argument
  // around the complete nominal, but containment alone is not a match.
  if (!owner || !argument?.span || argument.span.start > range.start ||
      range.end !== argument.span.end && !(range.end < argument.span.end &&
        argument.span.start < range.start && argument.text === site.text &&
        argument.text.length === range.end - range.start)) return;
  if (site.coding?.code && argument.coding?.code === site.coding.code &&
      argument.coding.system === site.coding.system) return { kind: "coded", owner, argument };
  if (!site.coding && !argument.coding && relationHasSemanticClass(argument.relation, "locative"))
    return { kind: "lookup", owner, argument };
  // The original transferred product can own the complete possessed
  // Destination. Only the consuming application can own its patient Site.
  if (site.coding?.code && !argument.coding && !argument.codings?.length && !argument.conceptId &&
      !site.administrationOwner && !site.coordination && !site.spatialRelation && !site.restrictions?.length &&
      site.source === "text" && range.end === argument.span.end && site.locativeGovernor &&
      site.locativeGovernor === argument.relation && method?.applicationVerb && method.doseReference &&
      dose?.actionBinding?.preparation === "amount" && dose.actionBinding.frame === owner &&
      dose.actionBinding.administration === method.doseReference.frame)
    return { kind: "coded", owner, argument };
}

/** A recipient remains local until its actual selected administration head owns it. */
export function scopeSelectedSite(
  site: HpsgSiteFeature | undefined, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  route?: HpsgRouteFeature
): HpsgSiteFeature | undefined {
  if (!site) return site;
  // Recipient ownership is established only when the Site and its actual
  // Action compose. Other intrinsic lexical candidates own no selected Site.
  if (!site.actionOwner && site.range) {
    const recipient = selectedActionScope(site.range, actions, dose, method, undefined, AdviceArgumentRole.Site);
    if (recipient.owner && recipient.argument?.span)
      site = Object.assign({}, site, { actionOwner: recipient.owner });
    else if (site.attachmentClass === "administration" && method?.headClass === "administration" &&
        actions && (site.restrictions?.length || site.coordination)) {
      for (const frame of actions) {
        if (selectsCompleteSite(frame, site) && selectedActionOwnsMethod(frame, method)) {
          site = { ...site, actionOwner: frame };
          break;
        }
      }
    }
  }
  // A selected Material or an intrinsically declared Object owns this nominal.
  // A provisional raw Object does not discharge a complete lexical Site.
  if (site.range && actions) for (const action of actions) for (const argument of action.args) {
    if ((argument.role === AdviceArgumentRole.Material ||
         argument.role === AdviceArgumentRole.Object &&
         intrinsicActionDirective(action)?.directObjectRole === AdviceArgumentRole.Object &&
         (!site.actionOwner || selectedActionOrigin(site.actionOwner) === selectedActionOrigin(action))) &&
        argument.span && sameRange(site.range, argument.span)) return undefined;
    if ((argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Container) &&
        relationHasSemanticClass(argument.relation, "locative") && argument.span &&
        argument.span.start <= site.range.start && site.range.end === argument.span.end &&
        (!site.actionOwner || selectedActionOrigin(site.actionOwner) === selectedActionOrigin(action))) return undefined;
  }
  const destination = selectedDestinationSite(site, actions, dose, method);
  const provisional = destination?.kind === "lookup" ? destination.argument : undefined;
  if (destination?.kind === "coded") site = { ...site, actionOwner: destination.owner };
  // Rebind to the actual selected argument after refinement. A separately
  // selected recipient takes precedence and clears an earlier provisional link.
  if (site.destination !== provisional) {
    site = { ...site, destination: provisional };
  }
  if (!site.actionOwner) return scopeSelectedSiteRoute(site, route);
  const sourceRange = site.range ?? site.actionOwner.args.find(argument =>
    argument.role === AdviceArgumentRole.Site)?.span ?? site.actionOwner.span;
  const scope = selectedDaughterScope(sourceRange, actions, dose, method, site.administrationOwner ?? site.actionOwner);
  return site.attachmentClass === scope.attachmentClass ? site : Object.assign({}, site, { attachmentClass: scope.attachmentClass });
}

/** Route and Site from one lexical daughter share its selected scope. The
 * Action/Amount owner selection is already complete before this final tail. */
export function scopeSelectedSiteRoute(
  site: HpsgSiteFeature | undefined, route: HpsgRouteFeature | undefined
): HpsgSiteFeature | undefined {
  if (!site || site.actionOwner) return site;
  const attachmentClass = route?.attachmentClass;
  if (!attachmentClass || attachmentClass === site.attachmentClass ||
      attachmentClass === "administration" && site.attachmentClass !== "procedure" ||
      !site.range || !route?.sourceRange || !sameRange(site.range, route.sourceRange)) return site;
  return Object.assign({}, site, { attachmentClass });
}

/** A route supplied by a lexical method or Site keeps that daughter's scope. */
export function scopeSelectedRoute(
  route: HpsgRouteFeature | undefined, method: HpsgMethodFeature | undefined,
  site: HpsgSiteFeature | undefined, actions?: readonly AdviceFrame[], dose?: HpsgDoseFeature
): HpsgRouteFeature | undefined {
  if (!route?.sourceRange) return route;
  // A selected locative nominal owns its immediately adjacent governor. Its
  // alternative lexical route reading is not another administration fact.
  for (const action of actions ?? []) for (const argument of action.args) {
    if ((argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Container &&
          argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.Material &&
          !isMaterialQuantity(action, argument)) ||
        !relationHasSemanticClass(argument.relation, "locative") || !argument.span ||
        action.span.start > route.sourceRange.start || route.sourceRange.end > argument.span.start ||
        argument.span.end > action.span.end || !action.sourceText ||
        action.sourceText.length !== action.span.end - action.span.start) continue;
    if (!action.sourceText.slice(route.sourceRange.end - action.span.start,
        argument.span.start - action.span.start).trim()) return undefined;
  }
  const overlaps = (span: TextRange | undefined) => span &&
    span.start < route.sourceRange!.end && route.sourceRange!.start < span.end;
  const activity = selectedActionScope(route.sourceRange, actions, dose, method, undefined, AdviceArgumentRole.Activity);
  const activityOwns = activity.argument?.span && activity.argument.span.start <= route.sourceRange.start &&
    route.sourceRange.end <= activity.argument.span.end;
  const nominal = selectedActionScope(route.sourceRange, actions, dose, method);
  const nominalOwns = nominal.argument?.span && nominal.argument.span.start <= route.sourceRange.start &&
    route.sourceRange.end <= nominal.argument.span.end;
  const attachmentClass = activityOwns ? activity.attachmentClass :
    overlaps(method?.sourceRange) ? method?.headClass :
    site?.actionOwner && overlaps(site.range) ? site.attachmentClass :
    nominalOwns ? nominal.attachmentClass : undefined;
  return attachmentClass && route.attachmentClass !== attachmentClass ? Object.assign({}, route, { attachmentClass }) : route;
}


interface TreatmentSiteSelection {
  continuing?: AdviceFrame[];
  application?: AdviceFrame;
}

const procedureMethodOwners = new WeakMap<TextRange, WeakMap<object, AdviceFrame | false>>();
const continuingTreatmentRows = new WeakMap<AdviceFrame, WeakMap<object, number | false>>();

export function unlocatedCleansingAction(action: AdviceFrame): boolean {
  if (action.predicate.semanticClass !== "cleanse" || action.polarity === AdvicePolarity.Negate) return false;
  for (const argument of action.args)
    if (argument.role === AdviceArgumentRole.Site ||
        argument.role === AdviceArgumentRole.Amount && argument.quantity) return false;
  return true;
}

function continuingTreatmentAction(action: AdviceFrame, origin: AdviceFrame): 0 | 1 | false {
  if (selectedActionOrigin(action) === origin) return 0;
  return unlocatedCleansingAction(action) ? 1 : false;
}


/** The declaration retains ordered, disjoint Action origins. Descend only
 * into the source branch containing the first Method range, then apply the
 * original ownership predicate. A new first Method never visits its retained
 * suffix; an unchanged range reuses its already observed source branch. */
function firstProcedureMethodOwner(source: ProcedureSequenceSource): AdviceFrame | undefined {
  const range = source.method?.firstRange;
  if (!range) return;
  let rows = procedureMethodOwners.get(range);
  if (!rows) procedureMethodOwners.set(range, rows = new WeakMap());
  const pending: object[] = [];
  let node: PhaseList<AdviceFrame> = source.actions, owner: AdviceFrame | false = false;
  for (;;) {
    const prior = rows.get(node);
    if (prior !== undefined) { owner = prior; break; }
    pending.push(node);
    if (node instanceof JoinedVector) {
      const last = sourceLast(node.left);
      node = !last || range.start >= selectedActionOrigin(last).span.end ? node.right : node.left;
      continue;
    }
    for (const action of node) {
      if (originOwnsSourceRange(selectedActionOrigin(action), range)) { owner = action; break; }
    }
    break;
  }
  for (const branch of pending) rows.set(branch, owner);
  return owner || undefined;
}

/** The native constructor and its admission observer read the same actual
 * source operands. A retained source supplies its certified closed fields,
 * not an array-shaped substitute Sign. */
function selectedTreatmentSiteDaughters(
  left: HpsgConditionInput | NativeUnificationSource, right: HpsgConditionInput | NativeUnificationSource,
  leftSynsem?: HpsgSynsem, rightSynsem?: HpsgSynsem, collect = false
): TreatmentSiteSelection | undefined {
  const leftMeaning = "synsem" in left ? leftSynsem ?? left.synsem : nativeSourceMeaning(left);
  const rightMeaning = "synsem" in right ? rightSynsem ?? right.synsem : nativeSourceMeaning(right);
  // The sparse procedure declaration has no treatment Site. It can still be
  // the actual right continuation of a Site carried by the other daughter.
  if ("procedure" in leftMeaning) return;
  const a = "producing" in leftMeaning ? undefined : leftMeaning;
  const b = "valence" in rightMeaning ? rightMeaning : undefined;
  const l = "producing" in leftMeaning ? leftMeaning : undefined;
  const r = "actions" in rightMeaning ? rightMeaning : undefined;
  const procedure = "procedure" in rightMeaning ? rightMeaning : undefined;
  const site = a ? a.valence.site : l!.site;
  // Only an action actually carried across the chosen preparation may
  // transfer its locus; an alternative can omit that local action.
  const link = a?.cont.coordinationMarker ?? l?.incoming ?? b?.cont.coordinationMarker ?? r?.incoming;
  if (link?.coordination === "disjunction") return;
  const rightSite = b ? b.valence.site : r?.site;
  const method = b ? b.head.method : procedure ? procedure.procedure.method?.fields : r!.head.method;
  const leftActions = a ? a.valence.instructionActions : l!.actions;
  const rightActions = b ? b.valence.instructionActions : procedure ? procedure.procedure.actions : r!.actions;
  if (left.span.end !== right.span.start || !site?.treatmentLocus || !site.actionOwner ||
      site.administrationOwner || rightSite ||
      a?.nonlocal?.scopeRequirements?.length || a?.cont.scopeClosed) return;
  const origin = selectedActionOrigin(site.actionOwner);
  if (origin.predicate.semanticClass !== "cleanse" || origin.polarity === AdvicePolarity.Negate ||
      !leftActions) return;
  // The source certificate and native publication keep this exact Site owner
  // on its current Action. Ordinary operands retain their original lookup.
  if (a) {
    let owns = false;
    for (const action of a.valence.instructionActions ?? []) {
      if (selectedActionOrigin(action) === origin) { owns = true; break; }
    }
    if (!owns) return;
  }
  if (!method?.applicationVerb || !method.sourceRange) {
    if (!rightActions?.length) return;
    if (!collect && "producing" in rightMeaning) {
      let rows = continuingTreatmentRows.get(origin);
      if (!rows) continuingTreatmentRows.set(origin, rows = new WeakMap());
      const count = foldPhaseRow(rightActions, rows, (prior, action) => {
        const step = continuingTreatmentAction(action, origin);
        return step === false ? false : (prior || 0) + step;
      }, (left, right) => left === false || right === false ? false : left + right);
      return count ? { continuing: undefined } : undefined;
    }
    const continuing = collect ? [] as AdviceFrame[] : undefined;
    const array = rightActions instanceof JoinedVector ? undefined : rightActions;
    const reader = array ? undefined : new SourceCursor(rightActions);
    let count = 0;
    for (let i = 0; i < rightActions.length; i++) {
      const action = array ? array[i] : reader!.next()!;
      const step = continuingTreatmentAction(action, origin);
      if (step === false) return;
      if (!step) continue;
      count++;
      if (continuing) continuing.push(action);
    }
    return count ? { continuing } : undefined;
  }
  let application: AdviceFrame | undefined;
  if (procedure) application = firstProcedureMethodOwner(procedure.procedure);
  else if (rightActions) {
    const array = rightActions instanceof JoinedVector ? undefined : rightActions;
    const reader = array ? undefined : new SourceCursor(rightActions);
    for (let i = 0; i < rightActions.length; i++) {
      const action = array ? array[i] : reader!.next()!;
      if (selectedActionOwnsMethod(action, method)) { application = action; break; }
    }
  }
  if (!application || application.polarity === AdvicePolarity.Negate ||
      application.args.some(argument => argument.role === AdviceArgumentRole.Site)) return;
  if (l) {
    // Every retained source Action owns an Event. In the original loop below
    // any distinct later Action therefore fails the Event condition. Ordered
    // source endpoints answer that same question without scanning a prefix.
    const last = l.lastAction;
    if (selectedActionOrigin(last) !== origin && last.span.start >= origin.span.end) return;
  } else {
    // A sequenced container preparation keeps its own participant.
    for (const action of a!.valence.instructionActions!) {
      const head = selectedActionOrigin(action);
      if (head === origin || action.span.start < origin.span.end ||
          site.preparationHeads?.some(prior => selectedActionOrigin(prior) === head)) continue;
      const sequence = a!.cont.instructionRelationMarkers ?? b?.cont.instructionRelationMarkers ??
        r?.terminal ?? procedure?.terminal;
      const rightSchedule = b ? b.head.schedule : procedure ? procedure.procedure.head?.schedule : r!.head.schedule;
      if (!(link?.coordination === "conjunction" && !link.implicit ||
            !link && sequence?.length === 1 && sequence[0].kind === AdviceRelation.Then && !sequence[0].implicit) ||
          origin.modality || application.modality || a!.head.dose || a!.head.schedule ||
          a!.valence.prn || a!.cont.eventSelections?.length || a!.cont.condition ||
          a!.cont.guard || rightSchedule?.sourceRanges?.some(range => range.start < method.sourceRange!.start) ||
          action.predicate.semanticClass !== "prepare" || action.force !== AdviceForce.Sequence ||
          action.polarity || action.modality || action.args.length !== 1 ||
          action.args[0].role !== AdviceArgumentRole.Container || !action.args[0].span || action.args[0].quantity ||
          !a!.cont.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
            !edge.implicit && edge.from.action && selectedActionOrigin(edge.from.action) === origin &&
            edge.to.action && selectedActionOrigin(edge.to.action) === head)) return;
    }
  }
  return { application };
}

export function hasTreatmentSiteDaughters(
  left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource
): boolean {
  return selectedTreatmentSiteDaughters(left, right) !== undefined;
}

/** A declared treatment locus is an open recipient of the following actual
 * application head. Both selected daughters are required; no later head scan. */
export function bindTreatmentSiteDaughters(
  left: HpsgConditionInput, right: HpsgConditionInput, leftSynsem = left.synsem, rightSynsem = right.synsem
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const selected = selectedTreatmentSiteDaughters(left, right, leftSynsem, rightSynsem, true);
  if (!selected) return;
  const site = leftSynsem.valence.site!;
  if (!selected.application)
    return { left: { ...leftSynsem, valence: { ...leftSynsem.valence, site: { ...site,
      preparationHeads: [...(site.preparationHeads ?? []), ...selected.continuing!] } } }, right: rightSynsem };
  const localMethod = leftSynsem.head.method && selectedActionOwnsMethod(site.actionOwner!, leftSynsem.head.method)
    ? { ...leftSynsem.head.method, headClass: "procedure" as const } : leftSynsem.head.method;
  return { left: { ...leftSynsem, head: { ...leftSynsem.head, method: localMethod },
    valence: { ...leftSynsem.valence, site: { ...site, administrationOwner: selected.application,
      attachmentClass: "administration" } } }, right: rightSynsem };
}

function sameRange(left: TextRange, right: TextRange): boolean {
  return left.start === right.start && left.end === right.end;
}

/** Preserve the order and storage of unchanged selected contributions. */
function mapEventValues<T>(values: T[] | undefined, select: (value: T) => T | undefined): T[] | undefined;
function mapEventValues<T>(values: readonly T[] | undefined, select: (value: T) => T | undefined): readonly T[] | undefined;
function mapEventValues<T>(values: readonly T[] | undefined, select: (value: T) => T | undefined): readonly T[] | undefined {
  let result: T[] | undefined;
  if (values) for (let index = 0; index < values.length; index++) {
    const value = select(values[index]);
    if (!result && value !== values[index]) result = values.slice(0, index);
    if (result && value !== undefined) result.push(value);
  }
  return result ?? values;
}

function sameEventAdministration(
  left: HpsgEventSelection["administration"], right: HpsgEventSelection["administration"]
): boolean {
  return left === right || Boolean(left && right && sameRange(left.head, right.head) &&
    (left.refines === right.refines || left.refines && right.refines && sameRange(left.refines, right.refines)));
}

/** Recompose only the selected event daughters at their action mother.
 * Unrelated clocks, cadence, bounds and source facts remain owned by their daughters. */
/** A preposed condition can select an Activity schedule even without
 * a single Action owner. Only the actual reentrant schedule and source
 * close that dependency. The Event remains available to projection and
 * ranking, but cannot acquire a recipient in an unrelated conjunct. */
export function scopedActivityTiming(
  scope: NonNullable<HpsgSynsem["cont"]["scopedAdministrations"]>[number],
  event: HpsgEventSelection
): boolean {
  const schedule = scope.head.schedule, activity = event.timing?.schedule.activityTiming;
  if (!schedule || event.owner || event.administration || event.inheritedAdministration ||
      event.initialActivity || event.condition || event.daughters.length !== 1 ||
      event.daughters[0].quantity || event.daughters[0].recurring ||
      activity?.length !== 1 || schedule.activityTiming?.length !== 1 ||
      schedule.activityTiming[0] !== activity[0] || schedule.sourceRanges?.length !== 1 ||
      schedule.sourceRanges[0] !== event.source) return false;
  const guard = scope.condition;
  return guard.frames.length > 0 && guard.sourceEnd <= guard.targetStart &&
    guard.targetStart <= event.source.start && event.source.end <= guard.targetEnd;
}

function selectedInnerTiming(source: HpsgSynsem, event: HpsgEventSelection): boolean {
  if (!source.cont.scopedAdministrations || event.owner || !event.timing?.schedule.activityTiming) return false;
  for (const scope of source.cont.scopedAdministrations) if (scopedActivityTiming(scope, event)) return true;
  return false;
}

function eventScheduleAtMother(
  source: HpsgSynsem, previous: readonly HpsgEventSelection[], selected: readonly HpsgEventSelection[]
): HpsgScheduleFeature | undefined {
  const owned = previous.filter(event => event.timing);
  const admitted = selected.filter(event => event.timing && event.representation === "schedule" &&
    !selectedInnerTiming(source, event));
  let schedule: HpsgScheduleFeature = source.head.schedule ?? {};
  const assign = <K extends keyof HpsgScheduleFeature>(key: K, value: HpsgScheduleFeature[K]) => {
    if (schedule[key] === value) return;
    if (schedule === source.head.schedule) schedule = { ...schedule };
    schedule[key] = value;
  };
  if (admitted.length) assign("attachmentClass", "administration");
  let when = mapEventValues(schedule.when, value =>
    admitted.some(event => (event.timing!.schedule.when?.indexOf(value) ?? -1) >= 0) ||
    !owned.some(event => (event.timing!.schedule.when?.indexOf(value) ?? -1) >= 0) ||
    source.valence.temporal?.eventAnchors?.some(anchor => anchor.event === value &&
      !owned.some(event => event.timing!.anchors?.some(candidate =>
        candidate.event === anchor.event && sameRange(candidate.sourceRange, anchor.sourceRange)))) ? value : undefined);
  for (const event of admitted) for (const value of event.timing!.schedule.when ?? [])
    if ((when?.indexOf(value) ?? -1) < 0) {
      if (when === schedule.when) when = when?.slice();
      (when ??= []).push(value);
    }
  assign("when", when?.length ? when : undefined);
  let activities = mapEventValues(schedule.activityTiming, value =>
    admitted.some(event => (event.timing!.schedule.activityTiming?.indexOf(value) ?? -1) >= 0) ||
    !owned.some(event => (event.timing!.schedule.activityTiming?.indexOf(value) ?? -1) >= 0) ? value : undefined);
  for (const event of admitted) for (const value of event.timing!.schedule.activityTiming ?? [])
    if ((activities?.indexOf(value) ?? -1) < 0) {
      if (activities === schedule.activityTiming) activities = activities?.slice();
      (activities ??= []).push(value);
    }
  assign("activityTiming", activities?.length ? activities : undefined);
  if (owned.some(event => event.timing!.schedule.eventAlternatives === schedule.eventAlternatives))
    assign("eventAlternatives", admitted.find(event => event.timing!.schedule.eventAlternatives)?.timing!.schedule.eventAlternatives);
  for (const key of ["offset", "offsetMin", "offsetMax"] as const) {
    if (owned.some(event => event.timing!.schedule[key] !== undefined &&
        event.timing!.schedule[key] === schedule[key]))
      assign(key, admitted.find(event => event.timing!.schedule[key] !== undefined)?.timing!.schedule[key]);
  }
  const independentRecurrence = source.valence.temporal?.recurrenceRanges?.some(range =>
    !owned.some(event => sameRange(event.source, range)));
  if (!independentRecurrence) for (const key of ["frequency", "period", "periodUnit", "timingCode"] as const) {
    if (owned.some(event => event.timing!.schedule[key] !== undefined &&
        event.timing!.schedule[key] === schedule[key])) {
      const contribution = admitted.find(event => event.timing!.schedule[key] !== undefined)?.timing!.schedule;
      if (key === "frequency") assign(key, contribution?.frequency);
      else if (key === "period") assign(key, contribution?.period);
      else if (key === "periodUnit") assign(key, contribution?.periodUnit);
      else assign(key, contribution?.timingCode);
    }
  }
  let ranges = mapEventValues(schedule.sourceRanges, range =>
    admitted.some(event => sameRange(event.source, range)) ||
    !owned.some(event => sameRange(event.source, range)) ? range : undefined);
  for (const event of admitted) if (!ranges?.some(range => sameRange(range, event.source))) {
    if (ranges === schedule.sourceRanges) ranges = ranges?.slice();
    (ranges ??= []).push(event.source);
  }
  assign("sourceRanges", ranges?.length ? ranges : undefined);
  if (!Object.keys(schedule).some(key => key !== "sourceRanges" && key !== "attachmentClass" &&
      schedule[key as keyof HpsgScheduleFeature] !== undefined)) return undefined;
  return schedule;
}

/** Exact event alternatives are selected by the actual action/dose mother,
 * including the actual condition mother. There is no source-program lookup. */
function daughterHasAdministration(daughter: HpsgSynsem | undefined, eventSource: TextRange): boolean {
  if (!daughter) return false;
  if (daughter.head.route && daughter.head.route.attachmentClass !== "procedure") return true;
  const temporal = daughter.valence.temporal;
  if (temporal?.recurrenceRanges?.length) return true;
  const clocks = temporal?.clocks;
  if (clocks) for (let i = 0; i < clocks.length; i++) {
    const clock = clocks[i];
    if (clock.selectedScope !== "procedure" &&
        !(eventSource.start <= clock.sourceRange.start && clock.sourceRange.end <= eventSource.end)) {
      return true;
    }
  }
  return false;
}

function daughterHasPrecedingRecurrence(
  daughter: HpsgSynsem | undefined, ownerStart: number, eventStart: number
): boolean {
  const ranges = daughter?.valence.temporal?.recurrenceRanges;
  if (!ranges) return false;
  for (let i = 0; i < ranges.length; i++) {
    const range = ranges[i];
    if (ownerStart <= range.start && range.end <= eventStart) return true;
  }
  return false;
}

/** A use of the prepared product is the preparation's own complement.
 * An external activity (such as dialysis) remains a schedule anchor. The
 * same material daughter must close immediately before the use relation. */
export function preparedMaterialUse(owner: AdviceFrame, event: HpsgEventSelection): boolean {
  const args = event.timing?.arguments;
  if (event.inheritedAdministration || event.daughters.length !== 1 || !args || args.length !== 1 ||
      args[0].relation !== AdviceRelation.Before || args[0].role !== AdviceArgumentRole.Activity ||
      event.daughters[0].quantity || event.daughters[0].nominal.action ||
      event.daughters[0].nominal.administrationRange ||
      !isPreparedProductUse(args[0])) return false;
  // A qualitative Amount can be incorporated in the lexical material
  // instead of a free Event. Require that actual material to close the
  // selected preparation and keep an already discharged use on its head.
  const origin = selectedActionOrigin(owner);
  for (const arg of owner.args) {
    if ((arg.role !== AdviceArgumentRole.Substance && arg.role !== AdviceArgumentRole.Material) ||
        (arg.relation !== AdviceRelation.In && arg.relation !== AdviceRelation.With) ||
        !arg.span || arg.span.end > event.source.start) continue;
    if (arg.span.end === owner.span.end || arg.span.end === origin.span.end && owner.args.indexOf(args[0]) >= 0)
      return true;
  }
  return false;
}

/** Binding and scope realization consult the same named Event
 * recipient. Unowned Event valence still selects a local argument. */
function selectedEventScope(
  event: HpsgEventSelection, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  condition: HpsgConditionFeature | undefined, paired?: ReturnType<typeof complementaryMeasuredScheduleEvent>
): SelectedActionScope & { carriedEvent?: HpsgEventSelection } {
  if (!event.owner) return selectedActionScope(event.source, actions, dose, method);
  const receipt = actions && selectedEventRecipient(event, actions, condition, undefined, paired);
  const owner = receipt && actions?.[receipt.index];
  if (!owner || !receipt) return { attachmentClass: "procedure" };
  const argument = selectedScopeArgument(event.source, owner);
  return { owner, argument, attachmentClass: selectedActionAttachment(owner, dose, method, argument),
    ...(receipt.source !== event ? { carriedEvent: receipt.source } : {}) };
}

export function selectEventDaughters(
  source: HpsgSynsem, actions: readonly AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined, method: HpsgMethodFeature | undefined,
  condition?: HpsgConditionFeature, sibling?: HpsgSynsem, localTimes?: AdviceArgument[],
  context?: HpsgUnificationContext, paired?: ReturnType<typeof complementaryMeasuredScheduleEvent>
): HpsgSynsem {
  const events = source.cont.eventSelections;
  if (!events?.length) return source;
  let hasTiming = false;
  for (let i = 0; i < events.length; i++) {
    if (events[i].timing) { hasTiming = true; break; }
  }
  if (!hasTiming) return source;
  let selected: HpsgEventSelection[] | undefined;
  const binding = dose?.actionBinding;
  for (let idx = 0; idx < events.length; idx++) {
    const previousEvent = events[idx];
    let event = previousEvent;
    if (!event.timing || selectedInnerTiming(source, event)) {
      if (selected) selected[idx] = event;
      continue;
    }
    let scopeActions = actions;
    const selectedCondition = condition ?? previousEvent.condition;
    let scope = selectedEventScope(event, scopeActions, dose, method, selectedCondition, paired);
    // A selected support has been discharged from the list of
    // independent Actions. Its Time still belongs to that same
    // occurrence when a later adjunct closes over the application.
    if (!scope.owner && event.owner && event.representation === "schedule" &&
        method?.sourceRanges && actions && source.valence.instructionSupports?.length === 1) {
      const support = source.valence.instructionSupports[0];
      const target = support.administration && selectedActionOccurrences(actions).current(support.administration);
      if (target && target === source.valence.site?.actionOwner && selectedActionOwnsMethod(target, method) &&
          selectedActionOrigin(support.frame) === selectedActionOrigin(event.owner) &&
          selectedActionOwnsMethod(support.frame, method)) {
        scopeActions = [support.frame];
        scope = selectedEventScope(event, scopeActions, dose, method, selectedCondition);
      }
    }
    if (scope.carriedEvent) event = scope.carriedEvent;
    // A local Immediate and its contiguous directional Activity form
    // one temporal argument. An unbound anchor cannot instead supply a
    // medication time across the procedure that owns Immediate.
    if (!scope.owner && !event.owner && !event.administration && !event.inheritedAdministration &&
        !event.initialActivity && actions && event.kind === "complement" &&
        event.daughters.length === 1 && !event.daughters[0].quantity &&
        (event.daughters[0].relation === AdviceRelation.Before ||
          event.daughters[0].relation === AdviceRelation.After) &&
        event.timing?.arguments.length === 1 && event.timing.arguments[0].role === AdviceArgumentRole.Activity) {
      for (const candidate of actions) {
        if (candidate.span.end !== event.source.start) continue;
        const immediate = candidate.args.find(arg => arg.role === AdviceArgumentRole.Time &&
          arg.conceptId === "immediacy" && arg.span?.end === event.source.start);
        if (immediate && selectedActionAttachment(candidate, dose, method, immediate) === "procedure") {
          scope = { owner: candidate, attachmentClass: "procedure" };
          break;
        }
      }
    }
    const owner = scope.owner;
    // The same selected prepared consumer may own Immediate as a local
    // argument while its actual Event child supplies the executable trigger.
    // Numeric zero and unrelated same-origin frames have no such license.
    if (event.immediateBase?.timing && owner && actions && binding?.preparation &&
        binding.administration && selectedActionOccurrences(actions).current(binding.administration) === owner) {
      let inherited: AdviceArgument[] | undefined;
      let localImmediate = false, compatible = true;
      for (const daughter of event.daughters) {
        if (!daughter.immediateSource) continue;
        const argument = selectedPreparedUseImmediateArgument(dose, owner, daughter.immediateSource,
            Boolean(source.valence.prn?.enabled || sibling?.valence.prn?.enabled),
            source.head.schedule, sibling?.head.schedule);
        if (!argument) {
          compatible = false; break;
        }
        if (localTimes && argument.relation) (inherited ??= []).push(argument);
        localImmediate = true;
      }
      if (localImmediate && compatible) {
        event = event.immediateBase;
        if (inherited) localTimes!.push(...inherited);
      }
    }
    const ownerOrigin = owner ? selectedActionOrigin(owner) : undefined;
    // Reuse the selected Action occurrence of the original condition.
    // A rival timing or Material branch of its lexical head owns no guard here.
    let conditional = false;
    if (owner && selectedCondition?.frames.length && scopeActions) {
      const occurrences = selectedActionOccurrences(scopeActions);
      conditional = selectedCondition.frames.some(frame => occurrences.current(frame) === owner);
    }
    let isInstruction = conditional || scope.attachmentClass === "procedure" ||
      selectedPositionedReferenceAdvice(event, actions, dose ?? sibling?.head.dose, method ?? sibling?.head.method);
    if (!isInstruction && ownerOrigin && binding?.preparation && binding.administration &&
        ownerOrigin === selectedActionOrigin(binding.administration)) {
      for (let i = 0; i < event.daughters.length; i++) {
        const d = event.daughters[i];
        if (d.quantity && d.nominal.temporalActivity) { isInstruction = true; break; }
      }
    }
    if (!isInstruction && event.timing!.schedule.activityTiming?.length) {
      if (!owner) {
        const availableAdministration = Boolean(
          event.inheritedAdministration ||
          dose && dose.attachmentClass !== "procedure" ||
          method && method.headClass !== "procedure" ||
          daughterHasAdministration(source, event.source) ||
          daughterHasAdministration(sibling, event.source)
        );
        if (!availableAdministration) isInstruction = true;
      } else if (binding?.preparation === "amount" && !binding.administration &&
          selectedActionOrigin(binding.frame) === ownerOrigin && owner.args.indexOf(binding.argument) >= 0 &&
          preparedMaterialUse(owner, event)) {
        isInstruction = true;
      } else if (!event.inheritedAdministration && scope.argument?.role === AdviceArgumentRole.Activity &&
          method?.procedureHead && !method.doseReference &&
          selectedActionOwnsMethod(owner, method) &&
          !(binding && selectedActionOrigin(binding.administration ?? binding.frame) === ownerOrigin)) {
        let hasAmount = false;
        for (let i = 0; i < owner.args.length; i++) {
          const arg = owner.args[i];
          if (arg.role === AdviceArgumentRole.Amount && arg.quantity) { hasAmount = true; break; }
        }
        // A complete Activity of an unmeasured procedure remains local to that
        // selected head. A lexical method/route alone is not a medication dose.
        if (!hasAmount) isInstruction = true;
      }
    }
    // A selected locative Time remains the unmeasured procedure's complement.
    // Actual Amount, Site or independent cadence supplies a regimen license;
    // a lexical method's administration capability alone does not.
    const localArgument = scope.argument;
    if (!isInstruction && owner && localArgument?.role === AdviceArgumentRole.Time &&
        localArgument.relation === AdviceRelation.In && localArgument.span && !localArgument.quantity &&
        method?.procedureHead && !method.doseReference && !dose &&
        selectedActionOwnsMethod(owner, method) &&
        event.daughters.length === 1 && !event.daughters[0].quantity) {
      let selectedTime = false;
      for (let i = 0; i < event.timing!.arguments.length; i++) {
        const argument = event.timing!.arguments[i];
        if (argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.In &&
            argument.span && sameRange(argument.span, localArgument.span)) {
          selectedTime = true;
          break;
        }
      }
      let hasRegimenLicense = false;
      if (selectedTime) {
        for (let i = 0; i < owner.args.length; i++) {
          const argument = owner.args[i];
          if (argument.role === AdviceArgumentRole.Site ||
              argument.role === AdviceArgumentRole.Amount && argument.quantity) {
            hasRegimenLicense = true;
            break;
          }
        }
        for (let i = 0; i < 2 && !hasRegimenLicense; i++) {
          const daughter = i === 0 ? source : sibling;
          if (daughter?.valence.site?.actionOwner &&
              selectedActionOrigin(daughter.valence.site.actionOwner) === ownerOrigin) {
            hasRegimenLicense = true;
            break;
          }
          const ranges = daughter?.valence.temporal?.recurrenceRanges;
          for (let j = 0; ranges && j < ranges.length; j++) {
            if (!sameRange(ranges[j], event.source)) { hasRegimenLicense = true; break; }
          }
        }
        if (!hasRegimenLicense) isInstruction = true;
      }
    }
    if (!isInstruction && owner && selectedActionLocalDuration(owner)) {
      // Duration measures the procedure. A calendared Event on the same
      // selected administration and its own Amount times the administration.
      // A preparation's Amount cannot license a different head's schedule.
      const measuredAdministration = event.timing!.schedule.when?.length &&
        method?.headClass === "administration" && selectedActionOwnsMethod(owner, method) &&
        binding && !binding.preparation && selectedActionOrigin(binding.frame) === ownerOrigin;
      if (!measuredAdministration &&
          !daughterHasPrecedingRecurrence(source, ownerOrigin!.span.start, event.source.start) &&
          !daughterHasPrecedingRecurrence(sibling, ownerOrigin!.span.start, event.source.start)) {
        isInstruction = true;
      }
    }
    const representation = isInstruction ? "instruction" : "schedule";
    const administrationSelected = representation === "schedule" && ownerOrigin
      ? Boolean(event.administration && sameRange(event.administration.head, ownerOrigin.span)) : !event.administration;
    if (event === previousEvent && event.representation === representation && administrationSelected &&
        (!conditional || event.condition === selectedCondition) &&
        (!ownerOrigin && !event.owner || ownerOrigin && event.owner &&
          (ownerOrigin === event.owner || ownerOrigin === selectedActionOrigin(event.owner)))) {
      if (selected) selected[idx] = event;
      continue;
    }
    if (!selected) {
      selected = new Array<HpsgEventSelection>(events.length);
      for (let k = 0; k < idx; k++) selected[k] = events[k];
    }
    const change: Pick<HpsgEventSelection, "owner" | "representation" | "arguments" | "instruction" | "administration"> &
      Partial<Pick<HpsgEventSelection, "condition" | "inheritedAdministration">> = {
      owner: owner ?? event.owner,
      representation,
      arguments: representation === "instruction" ? event.timing!.arguments : undefined,
      instruction: representation === "instruction" ? event.instruction ?? event.timing!.instruction : undefined,
      administration: representation === "schedule" && ownerOrigin ? { head: ownerOrigin.span } : undefined
    };
    if (event !== previousEvent) {
      if (previousEvent.condition) change.condition = previousEvent.condition;
      if (previousEvent.inheritedAdministration) change.inheritedAdministration = true;
    }
    if (conditional) change.condition = selectedCondition;
    selected[idx] = context ? refineSelectedEvent(context, event, change) : Object.assign({}, event, change);
  }
  if (!selected) return source;
  let instructions: NonNullable<HpsgSynsem["valence"]["instructions"]> | undefined;
  const origInstructions = source.valence.instructions;
  if (origInstructions) {
    instructions = [];
    for (let i = 0; i < origInstructions.length; i++) {
      const row = origInstructions[i];
      let removed = false;
      for (let j = 0; j < events.length; j++) {
        if (selected[j] !== events[j] && events[j].instruction === row) { removed = true; break; }
      }
      if (!removed) instructions.push(row);
    }
  }
  for (let index = 0; index < selected.length; index++) {
    const instruction = selected[index].instruction;
    if (selected[index] !== events[index] && instruction) {
      if (!instructions) instructions = [instruction];
      else if (instructions.indexOf(instruction) === -1) instructions.push(instruction);
    }
  }
  const temporal = source.valence.temporal;
  const origAnchors = temporal?.eventAnchors;
  let anchors: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]> | undefined;
  if (origAnchors?.length) {
    let anchorsChanged = false;
    const mapped: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]> = [];
    for (let i = 0; i < origAnchors.length; i++) {
      const anchor = origAnchors[i];
      let matchIdx = -1;
      for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        if (!sameEventAdministration(ev.administration, anchor.administration)) continue;
        const evAnchors = ev.timing?.anchors;
        if (!evAnchors) continue;
        for (let k = 0; k < evAnchors.length; k++) {
          if (evAnchors[k].event === anchor.event && sameRange(evAnchors[k].sourceRange, anchor.sourceRange)) {
            matchIdx = j;
            break;
          }
        }
        if (matchIdx >= 0) break;
      }
      if (matchIdx < 0) { mapped.push(anchor); continue; }
      const ev = selected[matchIdx];
      if (ev.representation !== "schedule") { anchorsChanged = true; continue; }
      // A selected child supplies its own actual anchors, including the
      // narrower phrase range. The append below transports those same facts.
      if (ev.timing !== events[matchIdx].timing) { anchorsChanged = true; continue; }
      if (sameEventAdministration(anchor.administration, ev.administration)) {
        mapped.push(anchor);
      } else {
        anchorsChanged = true;
        mapped.push(Object.assign({}, anchor, { administration: ev.administration }));
      }
    }
    anchors = anchorsChanged ? (mapped.length ? mapped : undefined) : origAnchors;
  }
  for (let i = 0; i < selected.length; i++) {
    const event = selected[i];
    if (event.representation !== "schedule" || !event.timing?.anchors?.length) continue;
    const evAnchors = event.timing.anchors;
    for (let j = 0; j < evAnchors.length; j++) {
      const anchor = evAnchors[j];
      let exists = false;
      if (anchors) {
        for (let k = 0; k < anchors.length; k++) {
          const val = anchors[k];
          if (val.event === anchor.event && sameRange(val.sourceRange, anchor.sourceRange) &&
              sameEventAdministration(val.administration, event.administration)) {
            exists = true;
            break;
          }
        }
      }
      if (exists) continue;
      if (anchors === origAnchors) anchors = anchors?.slice();
      (anchors ??= []).push(event.administration ? Object.assign({}, anchor, { administration: event.administration }) : anchor);
    }
  }
  let recurrenceRanges = temporal?.recurrenceRanges;
  if (recurrenceRanges?.length) {
    let recChanged = false;
    const keptRec: TextRange[] = [];
    for (let i = 0; i < recurrenceRanges.length; i++) {
      const range = recurrenceRanges[i];
      let drop = false, currentRange = range;
      for (let j = 0; j < selected.length; j++) {
        const ev = selected[j], previous = events[j];
        if (ev.representation === "instruction" && ev.timing &&
            (sameRange(ev.source, range) || sameRange(previous.source, range))) { drop = true; break; }
        if (ev.timing !== previous.timing && sameRange(previous.source, range)) {
          if (ev.daughters.some(daughter => daughter.recurring)) currentRange = ev.source;
          else drop = true;
          break;
        }
      }
      if (drop || currentRange !== range) recChanged = true;
      if (!drop) keptRec.push(currentRange);
    }
    if (recChanged) recurrenceRanges = keptRec;
  }
  // The selected consuming head can promote a previously procedural
  // Event with its own cadence and alternatives, before there is any
  // independent schedule on this daughter.
  const promoted = !source.head.schedule && binding?.preparation && binding.administration &&
    method?.doseReference && selected.length === 1 && selected[0].representation === "schedule" &&
    events[0].representation === "instruction" && selected[0].owner &&
    selectedActionOrigin(selected[0].owner) === selectedActionOrigin(binding.administration) &&
    !selectedInnerTiming(source, selected[0]) ? selected[0] : undefined;
  if (promoted?.timing && !recurrenceRanges?.length && promoted.daughters.some(d => d.recurring))
    recurrenceRanges = [promoted.source];
  const syntax = source.cont.eventSyntax;
  const valence = Object.assign({}, source.valence, {
    instructions: instructions?.length ? instructions : undefined
  });
  if (temporal || anchors?.length) {
    valence.temporal = Object.assign({}, temporal, {
      eventAnchors: anchors?.length ? anchors : undefined,
      recurrenceRanges
    });
  }
  const cont = Object.assign({}, source.cont, { eventSelections: selected });
  if (syntax?.kind === "phrase") {
    let matchedSel = syntax.selection;
    for (let i = 0; i < selected.length; i++) {
      if (events[i] === syntax.selection || events[i].source === syntax.selection.source) {
        matchedSel = selected[i]; break;
      }
    }
    cont.eventSyntax = Object.assign({}, syntax, { selection: matchedSel });
  }
  return Object.assign({}, source, {
    head: Object.assign({}, source.head, { schedule: promoted?.timing
      ? { ...promoted.timing.schedule, attachmentClass: "administration" as const }
      : eventScheduleAtMother(source, events, selected) }),
    valence,
    cont
  });
}

/** The declaration belongs to the selected lexical directive. Other actions
 * may share its code or display without sharing its conditional scope. */
export function isSafetyScopeTarget(frame: AdviceFrame): boolean {
  return frame.polarity === AdvicePolarity.Negate ||
    frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution ||
    intrinsicActionDirective(frame)?.safetyScopeTarget === true;
}

/** An independent predicate port is published by the original Event.
 * The same signed daughter, not an enclosing phrase with a copied Event,
 * must still occupy both the original token and source boundaries. */
export function selectedActivityPredicatePort(sign: HpsgConditionInput) {
  const syntax = sign.synsem.cont.eventSyntax;
  if (syntax?.kind !== "phrase") return;
  const event = syntax.selection;
  if (sign.type === "event-complement-phrase" &&
      event.start === sign.span.start && event.end === sign.span.end &&
      conditionInputToken(sign.tokens, 0)?.sourceStart === event.source.start &&
      conditionInputToken(sign.tokens, sign.tokens.length - 1)?.sourceEnd === event.source.end)
    return registeredActivityPredicatePort(event);
}

/** A closed fronted Activity and its actual following procedural head form a
 * condition. The original event and action remain the construction daughters. */
export function selectedActivityCondition(
  eventSign: HpsgConditionInput, targetSign: HpsgConditionInput,
  sourceText?: (start: number, end: number) => string
): HpsgConditionFeature | undefined {
  const syntax = eventSign.synsem.cont.eventSyntax;
  if (syntax?.kind !== "phrase" || syntax.selection.daughters.length !== 1) return undefined;
  const event = syntax.selection, daughter = event.daughters[0];
  const port = selectedActivityPredicatePort(eventSign), open = event.representation === "condition";
  if (open && port !== "opaque") return undefined;
  if ((!daughter.nominal.temporalActivity && !open) || daughter.quantity ||
      (daughter.relation !== "before" && daughter.relation !== "after")) return undefined;
  const actions = targetSign.synsem.valence.instructionActions;
  const nominal = conditionInputToken(eventSign.tokens, daughter.nominal.start - eventSign.span.start);
  const source = open && nominal ? { start: nominal.sourceStart, end: event.source.end }
    : event.timing?.arguments[0]?.span ?? daughter.nominal.argument?.span;
  const first = conditionInputToken(targetSign.tokens, 0),
    last = conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1);
  if (!source || !first || !last || event.source.end > first.sourceStart) return undefined;
  const argument = event.timing?.arguments[0] ?? daughter.nominal.argument;
  // A prebound predicate stays with its original occurrence. An unrelated
  // Action presenting the same Activity text/range has no such authority.
  const recipient = event.owner && actions ? selectedEventRecipient(event, actions) : undefined;
  if (event.owner && !recipient) return;
  const local = recipient ? actions![recipient.index] : !open && argument?.role === AdviceArgumentRole.Activity
    ? actions?.find(frame => frame.args.indexOf(argument) >= 0) : undefined;
  if (!local && !port) return;
  const owner = local ?? actions?.find(frame => {
    const directive = intrinsicActionDirective(frame);
    // A bare following action cannot steal an earlier head's Activity.
    // Only the adjacent explicit prohibition licenses a still-opaque noun.
    return frame.span.start === first.sourceStart && frame.span.end <= last.sourceEnd &&
      directive?.explicit && directive.head.start > frame.span.start &&
      (!open || frame.polarity === AdvicePolarity.Negate && !directive.dependent &&
        eventSign.span.end === targetSign.span.start);
  });
  if (!owner || typeof port === "object" && selectedActionOrigin(owner) !== port.subsequent) return undefined;
  const scope = selectedActionScope(event.source, actions, targetSign.synsem.head.dose,
    targetSign.synsem.head.method, owner);
  if (scope.attachmentClass !== "procedure") return undefined;
  const text = open ? event.sourceText : event.timing?.instruction.text ?? event.instruction?.text;
  if (!text) return undefined;
  const timing = open
    ? { role: AdviceArgumentRole.Activity, text: event.sourceText.slice(source.start - event.source.start) }
    : argument!;
  return { relation: daughter.relation as HpsgConditionFeature["relation"], text,
    fullText: sourceText?.(event.source.start, last.sourceEnd) ?? text + " " + owner.sourceText,
    sourceStart: event.source.start, sourceEnd: event.source.end,
    targetStart: first.sourceStart, targetEnd: last.sourceEnd, frames: [owner],
    safety: isSafetyScopeTarget(owner),
    predicateTiming: { ...timing, relation: daughter.relation as HpsgConditionFeature["relation"], span: source }
  };
}


/** Ocular abbreviations compete with cadence only after actual route/quantity
 * daughters are selected. An explicit ocular route remains a distinct license. */
export function selectedSiteAcceptsDose(
  site: HpsgSiteFeature | undefined, dose: HpsgDoseFeature | undefined,
  route: HpsgRouteFeature | undefined
): boolean {
  if (!site || site.attachmentClass === "procedure" || site.source !== "abbreviation" ||
      !site.routeHint || !OCULAR_ROUTE_CODES.has(site.routeHint) || !dose?.unit ||
      !NON_OCULAR_DOSE_UNITS.has(dose.unit)) return true;
  const source = route?.sourceRange, nominal = site.range;
  const explicitRoute = source && nominal && (source.end <= nominal.start || nominal.end <= source.start);
  return Boolean(route && OCULAR_ROUTE_CODES.has(route.code) && explicitRoute);
}

type EventAnchor = NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]>[number];
export function selectDirectEventAnchors(
  anchors: EventAnchor[] | undefined, events: readonly HpsgEventSelection[] | undefined,
  actions: readonly AdviceFrame[] | undefined, dose: HpsgDoseFeature | undefined,
  method: HpsgMethodFeature | undefined
): EventAnchor[] | undefined {
  return mapEventValues(anchors, anchor => {
    // The closed main-chart phrase already selected its exact representation.
    if (events?.some(event => event.timing?.anchors?.some(value =>
        value.event === anchor.event && sameRange(value.sourceRange, anchor.sourceRange)))) return anchor;
    const scope = selectedDaughterScope(anchor.sourceRange, actions, dose, method, anchor.owner);
    const owner = scope.owner ?? anchor.owner;
    return anchor.owner === owner && anchor.selectedScope === scope.attachmentClass ? anchor
      : Object.assign({}, anchor, { owner, selectedScope: scope.attachmentClass });
  });
}

/** A complete recurring Event selected by a procedure remains that head's
 * typed cadence, rather than an independent medication schedule. */
export function selectDirectEventCadence(
  source: HpsgSynsem, anchors: readonly EventAnchor[] | undefined
): HpsgScheduleConstraintDaughter | undefined {
  const schedule = source.head.schedule, temporal = source.valence.temporal;
  if (schedule?.when?.length !== 1 || !schedule.sourceRanges?.length ||
      !temporal?.recurrenceRanges?.length || temporal.countCadences?.length ||
      temporal.weeklySelectorFrequency) return undefined;
  const cadenceFields = ["when", "frequency", "frequencyMax", "period", "periodMax",
    "periodUnit", "timingCode", "sourceRanges", "attachmentClass"];
  if (Object.keys(schedule).some(field => cadenceFields.indexOf(field) < 0 &&
      schedule[field as keyof HpsgScheduleFeature] !== undefined)) return undefined;
  for (const anchor of anchors ?? []) {
    if (anchor.event !== schedule.when[0] || anchor.selectedScope !== "procedure" || !anchor.owner ||
        !schedule.sourceRanges.every(range => sameRange(range, anchor.sourceRange)) ||
        !temporal.recurrenceRanges.every(range => sameRange(range, anchor.sourceRange))) continue;
    const argument = anchor.owner.args.find(value => value.role === AdviceArgumentRole.Time &&
      !value.quantity && !value.relation && value.normalized === anchor.event &&
      value.span && sameRange(value.span, anchor.sourceRange));
    if (argument) return { sourceRange: anchor.sourceRange, argument, value: schedule,
      owner: anchor.owner, selectedScope: "procedure" };
  }
  return undefined;
}

export function scopeDirectEventSchedule(
  schedule: HpsgScheduleFeature | undefined, anchors: readonly EventAnchor[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule?.when?.length || !anchors?.length) return schedule;
  const when = schedule.when.filter(value => !anchors.some(anchor => anchor.event === value) ||
    anchors.some(anchor => anchor.event === value && anchor.selectedScope !== "procedure"));
  if (when.length === schedule.when.length) return schedule;
  const other = Object.keys(schedule).some(key =>
    ["when", "sourceRanges", "attachmentClass", "timingCode"].indexOf(key) < 0 &&
    schedule[key as keyof HpsgScheduleFeature] !== undefined);
  return !when.length && !other ? undefined : Object.assign({}, schedule, { when: when.length ? when : undefined });
}

/** The selected connector and the actual Amount must identify the same
 * administration. Only a fronted predicate can select an implicit conjunction. */
export function boundProcedureLink(
  target: HpsgSynsem, frames: readonly AdviceFrame[], preposed = false,
  view?: HpsgInstructionRelationView, alternative = false
): TextRange | undefined {
  if (frames.length !== 2 || target.valence.instructionActions?.length !== 2 ||
      target.cont.scopedAdministrations?.length) return;
  const [left, right] = frames;
  const links = target.valence.instructionCoordinations, relations = target.cont.instructionRelations;
  const binding = target.head.dose?.actionBinding;
  const trailing = alternative && binding && (binding.administration ?? binding.frame) === left;
  const preparation = trailing ? right : left, administration = trailing ? left : right;
  const sequence = !links?.length && (view?.relationSlots ?? relations?.length) === 1
    ? view ? view.relationAtSlot(0) : relations![0] : undefined;
  const edge = links?.length === 1 && links[0].coordination === (alternative ? "disjunction" : "conjunction") &&
      (preposed || !links[0].implicit) && links[0].left === left && links[0].right === right
    ? links[0] : sequence?.kind === AdviceRelation.Then && !sequence.implicit &&
      !alternative && sequence.from.action === left && sequence.to.action === right
    ? sequence : undefined;
  return edge && binding && !binding.preparation &&
    left.span.end <= edge.sourceRange.start && edge.sourceRange.end <= right.span.start &&
    preparation.force === AdviceForce.Sequence && !preparation.polarity && !preparation.modality &&
    administration === (binding.administration ?? binding.frame) && !administration.polarity && !administration.modality &&
    administration.args.indexOf(binding.argument) >= 0 &&
    target.head.method && selectedActionOwnsMethod(administration, target.head.method)
    ? edge.sourceRange : undefined;
}

export function procedureAdministrationConjunction(target: HpsgSynsem, frames: readonly AdviceFrame[]): boolean {
  if (!target.valence.instructionCoordinations?.length || !boundProcedureLink(target, frames)) return false;
  const procedure = frames[0];
  return procedure.predicate.semanticClass === "prepare" && !procedure.args.some(argument => argument.quantity) ||
    selectedActionAttachment(procedure, target.head.dose, target.head.method) === "procedure" &&
    procedure.args.some(isCadenceArgument) &&
    !procedure.args.some(argument => argument.role === AdviceArgumentRole.Amount);
}

function registeredQualitativeMeal({ nominal }: HpsgEventComplement): boolean {
  return nominal.kind === "qualified-meal" && nominal.argument?.role === AdviceArgumentRole.MealState &&
    !!nominal.argument.conceptId && !nominal.event && !nominal.modifiedMealState && !nominal.qualifiedEventHead;
}

function completeAdvicePosition(daughter: HpsgEventComplement): boolean {
  const { nominal, quantity } = daughter;
  return !nominal.action && !nominal.actionSynsem && !daughter.unresolved && !daughter.recurring &&
    !daughter.cadence && !daughter.immediateSource &&
    (!quantity || quantity.minutes !== undefined && !quantity.bound && !quantity.comparator);
}

/** A registered qualitative meal and its alternative Event form one
 * authored instruction. Neither branch supplies a definite anchor. */
export function qualifiedMealAlternative(event: HpsgEventSelection, independentCadence: boolean,
  context?: QuantityLexicalContext): boolean {
  if (event.kind !== "coordination" || event.coordination !== "disjunction" ||
      event.representation !== "instruction" || event.timing || event.condition || event.initialActivity ||
      event.instruction?.attachment !== "administration" || event.instruction.coding ||
      event.instruction.text !== event.sourceText || event.daughters.length < 2) return false;
  let meal = false, coded = false, independent = false;
  for (const daughter of event.daughters) {
    if (!completeAdvicePosition(daughter)) return false;
    if (registeredQualitativeMeal(daughter)) {
      meal = true;
      if (daughter.nominal.argument?.coding) coded = true;
    } else if (!daughter.nominal.event) return false;
    else if (!daughter.bare) independent = true;
  }
  // An independently scheduled dose can take the whole choice as
  // advice. A trailing cadence can instead complete a separately
  // governed Event opposite a coded meal, unlike an elliptical nominal.
  if (!meal || !coded || !independent) return meal;
  return independentCadence || !!context && closedCadenceNominalEnd(context, event.end) === undefined;
}

/** An unresolved Event keeps its actual temporal daughters and governing Action.
 * Only the measured administration that owns that Event depends on its pending
 * Time. A later reference, procedure or negative Action cannot suspend another
 * head's independently selected cadence. */
export function selectedUnresolvedEventTiming(
  sign: HpsgSign, actions: readonly AdviceFrame[]
): HpsgEventSelection | undefined {
  const { synsem } = sign, { dose, method } = synsem.head;
  const binding = dose?.actionBinding;
  if (!binding || dose?.attachmentClass === "procedure") return;
  const primary = binding.preparation ? binding.administration : binding.frame;
  if (!primary) return;
  const occurrences = selectedActionOccurrences(actions), administration = occurrences.current(primary);
  if (!administration) return;
  for (const event of synsem.cont.eventSelections ?? []) {
    if (!event.owner || event.condition || event.timing || event.representation !== "instruction" ||
        event.instruction?.coding) continue;
    const owner = occurrences.current(event.owner);
    if (!owner || owner !== administration && !(event.administration?.head === selectedActionOrigin(owner).span &&
        event.administration.refines === selectedActionOrigin(administration).span)) continue;
    const time = event.arguments?.find(argument => argument.role === AdviceArgumentRole.Time ||
      argument.role === AdviceArgumentRole.MealState);
    if (!time || selectedActionAttachment(administration, dose, method, time) !== "administration" ||
        qualifiedMealAlternative(event, !!synsem.head.schedule?.frequency)) continue;
    // An exact bounded Time can be authored even when the nominal is
    // uncoded. Preserve the cadence for review without inventing an
    // unrestricted executable time for that selected administration.
    if (time.authoredPhrase && time.span?.start === event.source.start && time.span.end === event.source.end) {
      // An exact measure on a registered qualitative meal describes
      // the advice itself. It does not require a scheduled meal anchor.
      const only = event.daughters.length === 1 ? event.daughters[0] : undefined;
      if (only?.quantity && registeredQualitativeMeal(only) && completeAdvicePosition(only) &&
          (only.relation === AdviceRelation.Before || only.relation === AdviceRelation.After)) continue;
      for (const daughter of event.daughters) {
        const measure = daughter.quantity;
        if (measure && (measure.minutes === undefined || daughter.unresolved && measure.bound === "maximum")) return event;
      }
    }
    // A closed qualitative argument (e.g. a registered meal state) conveys
    // the direction itself; it need not supply a clock for a separate cadence.
    // Only an unresolved temporal obligation can suspend that cadence.
    if (event.daughters.some(daughter => !daughter.nominalRelation &&
        (daughter.nominal.event || daughter.nominal.modifiedMealState ||
          daughter.nominal.argument?.role === AdviceArgumentRole.MealState &&
          (time.role === AdviceArgumentRole.Time || daughter.quantity || daughter.recurring ||
            daughter.cadence || daughter.unresolved || daughter.immediateSource)) &&
        (daughter.relation === "before" || daughter.relation === "after" || daughter.relation === "with" ||
          daughter.recurring || daughter.quantity && daughter.relation !== "without"))) return event;
  }
  return;
}

/** The original Action keeps its selected Method and Amount. This
 * applies to dosing, manipulation and preparation before any signed scope. */
export function ownsLocalActionDose(target: HpsgSynsem, frame: AdviceFrame, localPreparation = false): boolean {
  const { head, cont, valence } = target, dose = head.dose, binding = dose?.actionBinding;
  const method = head.method;
  return !!binding && (!binding.preparation || localPreparation && binding.preparation === "amount" && !binding.administration) &&
    !dose?.defaulted && !frame.polarity && !frame.modality &&
    selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(frame) &&
    (method?.headClass !== "administration" || selectedActionOwnsMethod(frame, method)) &&
    !head.schedule && !valence.prn && !cont.utterance && !cont.eventSelections?.length &&
    !valence.instructionConditionAntecedents?.length;
}

/** An isolated authored Amount can remain on its advice Action, without
 * introducing any new standing cadence or inheriting an adjacent dose. */
export function closedAdviceAmount(target: HpsgSynsem, frame: AdviceFrame): boolean {
  const arg = frame.args[0];
  return frame.args.length === 1 && arg.role === AdviceArgumentRole.Amount && !!arg.quantity &&
    frame.predicate.semanticClass === "administration" && ownsLocalActionDose(target, frame);
}

export function amountIsPredicateScopedAdvice(target: HpsgSynsem, frames: readonly AdviceFrame[],
  predicate: HpsgSynsem["valence"]["instructionCondition"]): boolean {
  return !!predicate?.clinicalCondition && !predicate.clinicalGuard && !predicate.prnReading &&
    !predicate.alternative && isMedicationOccurrenceCondition(predicate.predicate) &&
    frames.length === 1 && predicate.sourceEnd <= frames[0].span.start && closedAdviceAmount(target, frames[0]);
}

/** The bound Amount already selected its original medication occurrence.
 * An unrelated same-origin refinement cannot become that occurrence by
 * matching the displayed quantity, a lexical Method or an Event value. */
function conditionDoseRecipient(dose: HpsgSynsem["head"]["dose"], frames: readonly AdviceFrame[]) {
  const binding = dose?.actionBinding;
  return binding && selectedActionOccurrences(frames).current(binding.administration ?? binding.frame);
}

/** The actual complete head determines whether this predicate is a dose guard
 * or an instruction condition. A reference Time keeps its measured follow-up local. */
export function conditionTargetIsAdministration(
  target: HpsgSynsem, frames: readonly AdviceFrame[], preposed = false,
  predicate?: HpsgSynsem["valence"]["instructionCondition"]
): boolean {
  if (preposed && amountIsPredicateScopedAdvice(target, frames, predicate)) return false;
  const referenced = selectedConditionReferences(target, frames);
  if (frames.some(frame => frame.polarity === AdvicePolarity.Negate ||
      frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution || referenced?.has(frame))) return false;
  const dose = target.head.dose, binding = dose?.actionBinding;
  const method = target.head.method, schedule = target.head.schedule;
  if (binding?.preparation && !binding.administration && binding.frame.predicate.semanticClass === "prepare") return false;
  // An indication can select one administration across the two bound
  // heads. The preparation owns this Amount and the consumer owns the
  // Method. A local Immediate must close on the consumer before PRN
  // takes shared scope. A lexical guard still selects its own target.
  if (predicate?.prnReading && !predicate.clinicalGuard &&
      dose && dose.attachmentClass !== "procedure" && binding?.preparation && binding.administration &&
      (schedule?.when?.indexOf(EventTiming.Immediate) ?? -1) < 0 &&
      frames.length === 2 && frames[0] === binding.frame && frames[1] === binding.administration &&
      frames[0].args.indexOf(binding.argument) >= 0 && !frames[0].modality && !frames[1].modality &&
      method?.headClass === "administration" && selectedActionOwnsMethod(frames[1], method)) return true;
  if (dose && dose.attachmentClass !== "procedure") {
    if (binding) {
      const recipient = conditionDoseRecipient(dose, frames);
      // Do not reselect a bound Amount from Method or Schedule below.
      // A preposed scope over a true procedure/medication link remains
      // the independently licensed multi-head construction.
      return !!recipient && frames.every(frame => frame === recipient) ||
        preposed && !target.valence.instructionConditionAntecedents?.length &&
          (procedureAdministrationConjunction(target, frames) ||
           !!boundProcedureLink(target, frames, true) &&
           selectedActionAttachment(frames[0], dose, method) === "procedure" &&
           !frames[0].args.some(arg => arg.role === AdviceArgumentRole.Amount));
    }
    if (!frames.length || method?.headClass !== "procedure" &&
        method && frames.some(frame => selectedActionOwnsMethod(frame, method))) return true;
  }
  // A selected administration schedule can be a conditional daughter before
  // coordination supplies its omitted medication head and amount. This closes
  // only its authored timing; no dose or method is inferred here.
  if (!method && !frames.length && schedule && schedule.attachmentClass !== "procedure" &&
      schedule.sourceRanges?.length)
    return Boolean(schedule.frequency !== undefined || schedule.period !== undefined ||
      predicate?.prnReading?.conditional && medicationLimit(schedule) ||
      schedule.timeOfDay?.length || schedule.when?.length || schedule.activityTiming?.length);
  // A selected directive can carry a measured administration even when the
  // Method/Dose daughters were not selected. Its own independent cadence
  // cannot become a separate regimen just to license a procedural condition.
  if (!method && !dose && frames.length === 1 && schedule && schedule.attachmentClass !== "procedure" &&
      target.valence.temporal?.independentCadence && frames[0].predicate.semanticClass === "administration" &&
      frames[0].args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) &&
      target.valence.instructionDirectives?.some(directive =>
        selectedActionDescendsFrom(frames[0], directive.frame))) return true;
  if (!method || method.headClass === "procedure" || frames.length > 1 ||
      frames.length && !selectedActionOwnsMethod(frames[0], method)) return false;
  // The selected medication-reference head remains an administration target;
  // its actual Object is still owned by that same positive head.
  const reference = method.doseReference;
  if (method.headClass === "administration" && reference && frames.length === 1 &&
      selectedActionDescendsFrom(frames[0], reference.frame) &&
      frames[0].args.indexOf(reference.argument) >= 0) return true;
  const localAccompaniment = frames.some(frame => frame.args.some(argument =>
    (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Substance ||
      argument.role === AdviceArgumentRole.Material) && argument.relation === "with"));
  // A selected qualitative Amount licenses the administration without
  // inventing a numeric dose. Its actual instruction daughter owns the same
  // argument source; a provisional frame argument alone is not sufficient.
  const qualitativeAmount = frames.length === 1 && frames[0].args.some(argument =>
    argument.role === AdviceArgumentRole.Amount && !argument.quantity && argument.span &&
    target.valence.instructions?.some(instruction => instruction.attachment === "administration" &&
      instruction.frames?.some(selected => selected.args.some(amount =>
        amount.role === AdviceArgumentRole.Amount && !amount.quantity && amount.span &&
        sameRange(amount.span, argument.span!) &&
        Boolean(amount.conceptId || amount.coding?.code || amount.codings?.length)))));
  return !localAccompaniment && Boolean(
    method.headClass === "administration" && frames.length === 1 &&
      frames[0].predicate.semanticClass === "administration" && (!frames[0].args.length || qualitativeAmount) ||
    target.valence.site && method.applicationVerb || schedule &&
      (schedule.frequency !== undefined || schedule.period !== undefined || schedule.timeOfDay?.length ||
        schedule.when?.length || schedule.activityTiming?.length));
}

/** A measured-reference follow-up keeps its dependent administration Action
 * and Amount. Its own closed predicate scopes that Action locally instead of
 * turning the preceding administration into a PRN or guarded dose. */
export function measuredReferenceFollowUpTarget(
  target: HpsgSynsem, frames: readonly AdviceFrame[]
): boolean {
  if (frames.length !== 1 || target.head.method) return false;
  const frame = frames[0], dose = target.head.dose, binding = dose?.actionBinding;
  return !!dose && dose.attachmentClass === "procedure" && !!binding && !binding.preparation &&
    conditionDoseRecipient(dose, frames) === frame &&
    isMeasuredFollowUpAdministration(frame) && frame.args.indexOf(binding.argument) >= 0 &&
    !!target.valence.instructionReferences?.some(reference =>
      reference.argument.quantity !== undefined && isFirstAdministrationReference(reference.argument) &&
      selectedActionDescendsFrom(frame, reference.frame) &&
      frame.args.indexOf(reference.argument) >= 0);
}

/** A complete unframed consequent can be lexical, or own a separate
 * timing suffix. Require actual coverage without a second semantic
 * owner. Neither shape supplies an omitted medication head. */
export function selectedOpaqueConditionTarget(target: HpsgConditionInput) {
  const { head, valence, cont } = target.synsem;
  const instructions = valence.instructions, schedule = head.schedule;
  if (head.method || head.route || head.dose || instructions?.length !== 1 ||
      (schedule ? !schedule.sourceRanges?.length : target.type !== "instruction-sign" || valence.temporal)) return undefined;
  const instruction = instructions[0];
  if (!instruction.text || instruction.coding || instruction.i18n ||
      instruction.frames?.length || instruction.unresolvedMaximum || instruction.textualMaximum) return undefined;
  for (const key of Object.keys(valence) as (keyof typeof valence)[])
    if (key !== "instructions" && key !== "temporal" && valence[key] !== undefined) return undefined;
  for (const key of Object.keys(cont) as (keyof typeof cont)[])
    if (key !== "clauseKind" && cont[key] !== undefined) return undefined;
  if (target.synsem.nonlocal?.scopeRequirements?.length || !completeConditionInput(target)) return undefined;
  let first: HpsgSign["tokens"][number] | undefined, last: HpsgSign["tokens"][number] | undefined;
  const cursor = new SourceCursor(target.tokens);
  for (let token = cursor.next(); token; token = cursor.next()) {
    if (!conditionTargetToken(token)) continue;
    first ??= token;
    last = token;
  }
  if (!first || !last) return undefined;
  const ranges: TextRange[] = [];
  let start = Infinity, end = -Infinity;
  for (const evidence of instruction.evidence ?? []) for (const range of evidence.spans) {
    ranges.push(range);
    start = Math.min(start, range.start);
    end = Math.max(end, range.end);
  }
  if (!ranges.length || start !== first.sourceStart) return undefined;
  if (schedule?.sourceRanges?.some(range => range.start < end || range.end > last!.sourceEnd)) return undefined;
  if (schedule?.sourceRanges) ranges.push(...schedule.sourceRanges);
  const support = new SourceCursor(target.tokens);
  for (let token = support.next(); token; token = support.next()) {
    if (!conditionTargetToken(token)) continue;
    let covered = false;
    for (const range of ranges) if (range.start <= token.sourceStart && token.sourceEnd <= range.end) {
      covered = true; break;
    }
    if (!covered) return undefined;
  }
  return instruction;
}

export function measuredRepeatMethod(owner: AdviceFrame, method: HpsgMethodFeature, options?: ParseOptions): boolean {
  return method.headClass === "administration" && owner.force === AdviceForce.Sequence &&
    owner.polarity !== AdvicePolarity.Negate && selectedActionOwnsMethod(owner, method) &&
    isRepeatedAdministrationAction(frameActionDefinition(owner, options));
}

export function singleMeasuredEventDaughter(event: HpsgEventSelection): boolean {
  return !!event.timing && !event.condition && event.daughters.length === 1 &&
    !!event.daughters[0].quantity && !event.daughters[0].recurring;
}

/** A registered Repeat selects its own measured Event. The same action
 * occurrence has to govern the Method and the actual Event daughter. */
export function measuredRepeat(s: HpsgSynsem, options?: ParseOptions): AdviceFrame | undefined {
  const events = s.cont.eventSelections, method = s.head.method;
  if (events?.length !== 1 || !method) return;
  const event = events[0], owner = event.owner;
  return owner && measuredRepeatMethod(owner, method, options) && singleMeasuredEventDaughter(event) ? owner : undefined;
}

type GuardScopes = NonNullable<HpsgSynsem["cont"]["scopedAdministrations"]>;
type Occurrences = ReturnType<typeof selectedActionOccurrences>;

function currentRecipients(condition: HpsgConditionFeature, occurrences: Occurrences) {
  const recipients = new Set<AdviceFrame>();
  for (const frame of condition.frames) {
    const current = occurrences.current(frame);
    if (current) recipients.add(current);
  }
  return recipients;
}

/** The furthest start (or earliest end) outside the selected recipients
 * witnesses an intervening action. Every skipped action must be an
 * explicit recipient, even if the lexical inventory repeats a frame. */
function separatesRecipients(scopes: GuardScopes, actions: AdviceFrame[]) {
  const occurrences = selectedActionOccurrences(actions);
  const positions = [];
  for (const frame of new Set(actions)) positions.push({ frame, start: frame.span.start, end: frame.span.end });
  const latest = positions.slice().sort((a, b) => b.start - a.start);
  const earliest = positions.sort((a, b) => a.end - b.end);
  for (const { condition } of scopes) {
    if (!condition.predicate || !condition.frames.length) continue;
    const before = condition.targetEnd <= condition.sourceStart;
    const after = condition.sourceEnd <= condition.targetStart;
    if (!before && !after) continue;
    const owners = currentRecipients(condition, occurrences);
    if (!owners.size) continue;
    if (before) for (const { frame, start } of latest) {
      if (start < condition.sourceEnd) break;
      if (!owners.has(frame)) return true;
    }
    if (after) for (const { frame, end } of earliest) {
      if (end > condition.sourceStart) break;
      if (!owners.has(frame)) return true;
    }
  }
  return false;
}

interface GuardWitness {
  start: number;
  owners: ReadonlySet<AdviceFrame>;
}
interface RecipientGuards {
  witnesses: GuardWitness[];
  excluding?: Map<AdviceFrame, number>;
}
const guardRecipients = new WeakMap<GuardScopes, WeakMap<Occurrences, Map<AdviceFrame, RecipientGuards>>>();

/** Project only the preposed guards of each actual selected recipient.
 * Resolve predecessors before indexing. No marker or admission decision
 * is stored here. */
function preposedGuards(scopes: GuardScopes, occurrences: Occurrences) {
  let readings = guardRecipients.get(scopes);
  if (!readings) guardRecipients.set(scopes, readings = new WeakMap());
  const prior = readings.get(occurrences);
  if (prior) return prior;
  const byRecipient = new Map<AdviceFrame, RecipientGuards>();
  const candidates = [];
  for (const { condition } of scopes) {
    const owners = currentRecipients(condition, occurrences);
    if (owners.size) candidates.push({ start: condition.sourceStart, end: condition.sourceEnd, owners });
  }
  candidates.sort((a, b) => b.start - a.start);
  for (const witness of candidates) {
    for (const owner of witness.owners) {
      if (witness.end > owner.span.start) continue;
      let row = byRecipient.get(owner);
      if (!row) byRecipient.set(owner, row = { witnesses: [] });
      row.witnesses.push(witness);
    }
  }
  readings.set(occurrences, byRecipient);
  return byRecipient;
}

/** An overt intervening guard closes its own recipient. The latest
 * such guard decides unless it also selects the left conjunct. Only
 * actual co-owners can require an earlier witness. */
export function independentlyGuardedConjunct(
  scopes: GuardScopes, occurrences: Occurrences,
  range: TextRange, left: AdviceFrame, right: AdviceFrame
): boolean {
  if (left.span.end > range.start) return false;
  const row = preposedGuards(scopes, occurrences).get(right);
  if (!row || range.end > row.witnesses[0].start) return false;
  if (!row.witnesses[0].owners.has(left)) return true;
  let last = row.excluding?.get(left);
  if (last === undefined) {
    last = -Infinity;
    for (const witness of row.witnesses) if (!witness.owners.has(left)) {
      last = witness.start;
      break;
    }
    (row.excluding ??= new Map()).set(left, last);
  }
  return range.end <= last;
}

/** A complete calendar prohibition and an independent follow-up have
 * distinct recipients. A trailing predicate on the follow-up cannot
 * make the preceding prohibition conditional. An overt AND/OR retains
 * its own coordination reading. */
function calendarFollowUp(target: HpsgSynsem, end: number): boolean {
  const clinical = target.cont.clinicalAdjunct, selected = clinical?.conditionTarget;
  const actions = target.valence.instructionActions;
  if (!selected || !actions || !target.valence.instructionWithholding ||
      selected.members || selected.hasUnconsumedSource || selected.condition || selected.durationBounded ||
      selected.allocationUnresolved || clinical?.condition || clinical?.calendarDayCondition || clinical?.unresolved ||
      !(selected.excludedWeekdays?.length || selected.excludedDates?.length)) return false;
  const current = selectedActionOccurrences(actions);
  for (const withheld of target.valence.instructionWithholding) {
    if (withheld.adviceOnly) continue;
    const left = current.current(withheld.frame);
    if (!left || !selected.sourceActionRanges?.some(r => r.start === left.span.start && r.end === left.span.end))
      continue;
    for (const after of actions) {
      if (left.span.end > after.span.start || after.span.end !== end || !isFollowUpAction(after)) continue;
      if (target.valence.instructionCoordinations?.some(edge => edge.implicit &&
          current.current(edge.left) === left && current.current(edge.right) === after) ||
          target.cont.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
            edge.from.action && edge.to.action &&
            current.current(edge.from.action) === left && current.current(edge.to.action) === after)) return true;
    }
  }
  return false;
}

// A medication indication can share wording with an instruction
// predicate. The registered predicate and a clinical guard each have
// their own license. A plain indication requires an administration
// unless the directive licenses an independent cadence below.
export function unguardedIndication(daughter: NonNullable<HpsgSynsem["valence"]["instructionCondition"]>): boolean {
  const p = daughter.predicate;
  return !!daughter.prnReading && !daughter.clinicalGuard && !(p && !("operator" in p) && p.conceptId);
}

export function permitsIndicationCadence(frame: AdviceFrame): boolean {
  return frame.predicate.semanticClass === "repeat" || frame.polarity === AdvicePolarity.Negate;
}

/** Each leaf of a complete registered finding needs its own typed evidence. */
export function completeClinicalFinding(finding: NonNullable<HpsgConditionFeature["predicate"]>): boolean {
  if (!("operator" in finding)) return !!finding.measurement || hasAdviceArgumentFacts(finding);
  if (finding.operands.length < (finding.operator === "not" ? 1 : 2)) return false;
  for (const operand of finding.operands) if (!completeClinicalFinding(operand)) return false;
  return true;
}

// Keep a selected, explicitly marked state in its author's words. An
// uncoded predicate cannot consume a dose, timing or separate directive.
function uncodedClockState(tokens: HpsgSign["tokens"], start: number, end: number, options?: ParseOptions): boolean {
  if (start >= end) return false;
  for (let i = start; i < end; i++) {
    const token = tokens[i];
    if (token.kind !== LexKind.Word || hasDayOfWeekMeaning(token) ||
        hasTimingAbbreviationMeaning(token) || hasEventTimingMeaning(token) ||
        actionMatchAt(tokens, i, options) || hasCadenceOrLimit({ tokens, options }, i)) return false;
  }
  return true;
}

/** A fronted predicate can govern a closed explicit Action sequence
 * without copying its final member's Amount to the earlier Actions. */
export function selectedGuardedSequence(
  sign: HpsgConditionInput, frames: readonly AdviceFrame[],
  daughter: HpsgSynsem["valence"]["instructionCondition"],
  sourceTokens?: HpsgSign["tokens"], options?: ParseOptions
): boolean {
  const target = sign.synsem;
  const binding = target.head.dose?.actionBinding, relations = target.cont.instructionRelations;
  if (!binding || !daughter || daughter.alternative || !daughter.clinicalCondition ||
      !daughter.clinicalGuard && !(daughter.clinicalCondition.kind === "state" && daughter.clinicalCondition.finding) ||
      frames.length < 2 || !relations?.length || target.cont.scopedAdministrations?.length ||
      target.valence.instructionConditionAntecedents?.length || !sourceTokens ||
      frames.some(frame => frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality)) return false;
  // Until an authored boundary, an additional selected lexical Action can
  // still extend this consequent. Do not seal the predicate on a prefix.
  for (let i = sign.span.end; i < sourceTokens.length; i++) {
    if (hardConditionDelimiter(sourceTokens[i])) break;
    if (actionMatchAt(sourceTokens, i, options)) return false;
  }
  const actual = selectedActionOrigin(binding.administration ?? binding.frame);
  if (selectedActionOrigin(frames[frames.length - 1]) !== actual) return false;
  const successors = new Map<AdviceFrame, AdviceFrame>();
  for (const edge of relations) {
    if (edge.kind !== AdviceRelation.Then || edge.implicit || !edge.from.action || !edge.to.action ||
        edge.from.action.span.end > edge.sourceRange.start || edge.sourceRange.end > edge.to.action.span.start) continue;
    successors.set(selectedActionOrigin(edge.from.action), selectedActionOrigin(edge.to.action));
  }
  for (let i = 1; i < frames.length; i++)
    if (successors.get(selectedActionOrigin(frames[i - 1])) !== selectedActionOrigin(frames[i])) return false;
  return true;
}

/** A directional Time is an argument of this Action. Its registered
 * unit can own the following stop without extending the Action span. */
export function selectedDirectionalStop(action: AdviceFrame, unit: HpsgSign["tokens"][number] | undefined,
  stop: HpsgSign["tokens"][number]): boolean {
  return unit?.clockSuffixLength === 2 && stop.original === "." && action.span.end === unit.sourceEnd &&
    action.args.some(arg => isClockTimeArgument(arg) && arg.span?.end === unit.sourceEnd &&
      arg.span.start < unit.sourceStart && (arg.relation === AdviceRelation.On || arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After));
}

export function selectedActionEnd(sign: HpsgSign, action: AdviceFrame): boolean {
  const tokens = sign.tokens, last = tokens[tokens.length - 1];
  return action.span.end === last.sourceEnd || !!sign.synsem.valence.instructionWithholding?.length &&
    selectedDirectionalStop(action, tokens[tokens.length - 2], last);
}

export function selectedInstructionCondition(
  conditionSign: HpsgConditionInput, targetSign: HpsgConditionInput,
  sourceText?: (start: number, end: number) => string, sourceTokens?: HpsgSign["tokens"],
  options?: ParseOptions,
  phaseMarker?: HpsgSign
): HpsgConditionFeature | undefined {
  const daughter = conditionSign.synsem.valence.instructionCondition;
  if (!daughter || targetSign.synsem.valence.instructionCondition) return undefined;
  // Competing indications stay on their respective commands. A fronted
  // clinical guard can still select a command with its own trailing PRN.
  if (daughter.prnReading?.conditional && !daughter.clinicalGuard &&
      conditionSign.span.start > 0 && conditionSign.span.end <= targetSign.span.start &&
      targetSign.type === "conditional-instruction-phrase" && targetSign.synsem.valence.prn &&
      sourceTokens && !hardConditionDelimiter(sourceTokens[conditionSign.span.start - 1])) return undefined;
  if ((!sourceTokens || conditionSourceCanSeparate(sourceTokens)) && nonlocalConditionTarget(targetSign)) return undefined;
  if (!daughter.predicate) {
    // Outside an antecedent-bearing guard an anaphoric alternative can
    // govern communication, but it cannot license a medication choice.
    const prior = conditionSign.synsem, target = targetSign.synsem;
    const actions = target.valence.instructionActions;
    if (!daughter.alternative || daughter.antecedent || !prior.head.dose?.actionBinding || !prior.head.schedule ||
        prior.valence.instructionConditionAntecedents?.length || prior.cont.clinicalAdjunct?.condition ||
        prior.valence.prn || target.head.dose || target.head.method || target.head.schedule || target.valence.prn ||
        target.cont.scopedAdministrations?.length || target.cont.clinicalAdjunct || actions?.length !== 1 ||
        actions[0].predicate.semanticClass !== "communicate" && actions[0].predicate.semanticClass !== "medical_advice" ||
        actions[0].span.start !== conditionInputToken(targetSign.tokens, 0)?.sourceStart ||
        actions[0].span.end !== conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)?.sourceEnd) return undefined;
  }
  // A fronted indication after a command boundary can select its
  // own limit without borrowing the preceding Amount. A unit
  // abbreviation still allows the first head to take a postfix PRN.
  const { dose: nominal, method } = targetSign.synsem.head;
  const start = conditionSign.span.start;
  const initial = initialConditionTarget(start, targetSign.span.start, !!daughter.prnReading?.conditional, sourceTokens);
  if (initial && nominal?.occurrenceMaximum && !nominal.actionBinding && !method) return undefined;
  let firstMember: HpsgSign["tokens"][number] | undefined, lastMember: HpsgSign["tokens"][number] | undefined;
  let suffixClockStart = -Infinity, tokenIndex = 0;
  const memberSource = new SourceCursor(targetSign.tokens);
  for (let token = memberSource.next(); token; token = memberSource.next(), tokenIndex++) {
    if (conditionTargetToken(token)) {
      firstMember ??= token;
      lastMember = token;
    }
    if (token.clockSuffixLength && tokenIndex + token.clockSuffixLength === targetSign.tokens.length)
      suffixClockStart = Math.max(suffixClockStart, token.sourceStart);
  }
  // A signed or measured action owns the period of its selected clock unit.
  // A trailing finding can close that instruction. A predicate with
  // a following consequent belongs to that consequent instead.
  const endToken = conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)!;
  const finding = daughter.predicate;
  const boundary = conditionSign.span.end;
  const following = sourceTokens?.[boundary];
  const period = endToken?.original === "." && endToken.sourceEnd <= daughter.sourceStart;
  const terminalPeriod = period && !!sourceTokens && (!following || hardConditionDelimiter(following));
  // An overt conjunction before a registered action starts the next
  // conjunct. A bare action may instead be this condition's consequent.
  const beforeAction = period && sourceTokens && following &&
    coordinationConnectorKind(normalizeTokenLower(following)) === "conjunction" &&
    boundary + 1 < sourceTokens.length && actionMatchAt(sourceTokens, boundary + 1, options);
  const closedFinding = (terminalPeriod || beforeAction) && finding && (completeClinicalFinding(finding) ||
    daughter.clinicalCondition && sourceTokens &&
    uncodedClockState(sourceTokens, conditionSign.span.start + 1, boundary, options));
  // A selected directional Time can be internal to the Action.
  // Its suffix belongs to that action even without a Schedule daughter.
  const unit = conditionInputToken(targetSign.tokens, targetSign.tokens.length - 2);
  const directedClock = closedFinding && targetSign.synsem.valence.instructionActions?.some(action =>
    selectedDirectionalStop(action, unit, endToken));
  const boundaryClocks = targetSign.choiceClockStops ?? targetSign.synsem.valence.temporal?.clocks;
  const clockPeriod = closedFinding &&
    boundaryClocks?.some(clock => clock.owner &&
      (targetSign.synsem.valence.instructionWithholding?.some(member => member.frame === clock.owner ||
         member.target.dose && member.target.timeOfDay?.length === 1 && clock.values.length === 1 &&
         member.target.timeOfDay[0] === clock.values[0] && selectedActionOrigin(member.frame) === selectedActionOrigin(clock.owner!)) ||
       targetSign.synsem.head.dose?.actionBinding && targetSign.synsem.valence.instructionActions?.length === 1 &&
       (daughter.clinicalGuard || daughter.prnReading?.conditional) &&
       conditionTargetIsAdministration(targetSign.synsem, [clock.owner], false, daughter)) &&
      clock.sourceRange.end === endToken.sourceEnd && clock.sourceRange.start < suffixClockStart);
  // A selected Amount or recurrence can own its abbreviated unit's
  // period immediately before a postfix PRN and its cadence or maximum.
  const binding = targetSign.synsem.head.dose?.actionBinding;
  const amount = binding?.argument;
  const quantity = conditionInputToken(targetSign.tokens, targetSign.tokens.length - 3);
  const quantityPeriod = endToken?.original === "." && endToken.sourceEnd <= daughter.sourceStart &&
    daughter.prnReading?.conditional && binding && !binding.preparation && amount?.quantity?.unit &&
    (amount.span?.end === endToken.sourceEnd &&
      quantity && unit && dottedDoseUnitAt([quantity, unit, endToken], 1) === amount.quantity.unit ||
      unit?.dottedCanonical &&
      targetSign.synsem.valence.temporal?.recurrenceRanges?.some(range => range.end === endToken.sourceEnd)) &&
    (terminalPeriod || sourceTokens && hasCadenceOrLimit({ tokens: sourceTokens, options }, boundary));
  const first = firstMember, last = quantityPeriod || directedClock || clockPeriod || terminalPeriod && selectedFinalArgumentPeriod(targetSign)
    ? endToken : lastMember;
  if (!first || !last || !(daughter.sourceEnd <= first.sourceStart || last.sourceEnd <= daughter.sourceStart)) return undefined;
  if (sourceTokens && last.sourceEnd <= daughter.sourceStart && daughter.relation === AdviceRelation.If &&
      !daughter.alternative && daughter.clinicalGuard && daughter.clinicalCondition?.kind === "measurement") {
    const prior = sourceTokens[boundary - 1];
    const next = sourceTokens[boundary];
    // An overt consequent delimiter followed immediately by a registered
    // administration head closes this measured guard toward that head,
    // not backward onto the complete earlier timed course.
    const link = next && /^[,:]$/u.test(next.original) ? boundary : prior && /^[,:]$/u.test(prior.original) ? boundary - 1 : -1;
    const followingAction = link >= 0 && actionMatchAt(sourceTokens, link + 1, options)?.definition;
    if (followingAction && daughter.sourceEnd <= sourceTokens[link].sourceStart &&
        (followingAction.primaryAdministrationHead || followingAction.definesDose &&
          followingAction.administrationMethod)) {
      for (const frame of targetSign.synsem.valence.instructionActions ?? []) {
        let measured = false, course = false;
        for (const arg of frame.args) {
          if (arg.role === AdviceArgumentRole.Amount && arg.quantity) measured = true;
          if (arg.role === AdviceArgumentRole.Duration && arg.span) course = true;
          if (measured && course) return undefined;
        }
      }
    }
  }
  // An alternative marker introduces its following consequent. Its selected
  // antecedent can precede it; that does not make an earlier dose its target.
  if (daughter.alternative && daughter.sourceEnd > first.sourceStart) return undefined;
  // An explicit coordinator on the condition daughter still needs its other
  // conjunct. A linker before a fronted predicate belongs to the whole
  // guarded constituent. Scope must close inside that linker first.
  const conditionMarker = conditionSign.synsem.cont.coordinationMarker;
  if (conditionMarker && !conditionMarker.implicit && conditionMarker.sourceRange &&
      (conditionMarker.sourceRange.end <= daughter.sourceStart &&
        (last.sourceEnd <= conditionMarker.sourceRange.start || daughter.sourceEnd <= first.sourceStart) ||
       // An open choice after a measured Repeat's predicate belongs
       // to the guarded action. Close the predicate inside that choice.
       daughter.sourceEnd <= conditionMarker.sourceRange.start &&
        (conditionMarker.sourceRange.end <= first.sourceStart ||
          last.sourceEnd <= daughter.sourceStart && daughter.prnReading &&
          conditionMarker.coordination === "disjunction" &&
          (targetSign.synsem.valence.instructionActions?.some(isDirectElapsedRepeat) ||
            targetSign.synsem.valence.instructionActions?.some(action =>
              action.predicate.semanticClass === "repeat" && action.polarity !== AdvicePolarity.Negate &&
              (action.args.some(isCadenceArgument) || targetSign.synsem.valence.temporal?.independentCadence))))))
    return undefined;
  const marker = targetSign.synsem.cont.coordinationMarker;
  // A postposed indication can conjoin with a schedule or alternate
  // with an earlier indication. The selected scope must still unify
  // both indications with the same administration.
  if (marker) {
    const range = marker.sourceRange;
    if (!conditionCanCloseMarker(!!daughter.prnReading, markerPrecedesPredicate(range?.end ?? null, daughter.sourceStart)) ||
        !range || last.sourceEnd !== range.end) return undefined;
    const partner = marker.coordination === "conjunction"
      ? targetSign.synsem.head.schedule?.sourceRanges?.some(r =>
          first.sourceStart <= r.start && r.end <= range.start)
      : marker.coordination === "disjunction" && !marker.implicit && !daughter.clinicalGuard &&
        targetSign.synsem.head.dose?.actionBinding && targetSign.synsem.valence.prn?.enabled;
    if (!partner) return undefined;
  }
  const conditionBinding = conditionSign.synsem.head.dose?.actionBinding;
  if (daughter.alternative && conditionBinding) {
    const owner = conditionBinding.administration ?? conditionBinding.frame;
    // The alternative's selected positive administration is its consequent,
    // not part of the predicate daughter selecting a later warning instead.
    // An earlier administration in the antecedent remains available normally.
    if (owner.polarity !== AdvicePolarity.Negate && daughter.sourceEnd <= owner.span.start &&
        owner.span.end <= first.sourceStart && conditionSign.synsem.valence.instructionActions?.some(frame =>
          selectedActionOrigin(frame) === selectedActionOrigin(owner))) return undefined;
  }
  const gapStart = daughter.sourceEnd <= first.sourceStart ? daughter.sourceEnd : last.sourceEnd;
  const gapEnd = daughter.sourceEnd <= first.sourceStart ? first.sourceStart : daughter.sourceStart;
  // A fronted measurement may end in a period before its consequent.
  // Require a measured administration or a single selected directive.
  // A closed command's postfix condition cannot cross to the next sentence.
  let measurementPeriod = false;
  for (let side = 0; side < 2; side++) {
    const cursor = new SourceCursor(side ? targetSign.tokens : conditionSign.tokens);
    for (let token = cursor.next(); token; token = cursor.next()) {
      if (token.sourceStart < gapStart || token.sourceEnd > gapEnd || !hardConditionDelimiter(token)) continue;
      if (measurementPeriod || token.original !== "." || daughter.alternative || !daughter.clinicalGuard ||
          daughter.clinicalCondition?.kind !== "measurement" || daughter.sourceEnd > first.sourceStart ||
          conditionSign.span.start !== 0 ||
          conditionInputToken(conditionSign.tokens, conditionSign.tokens.length - 1) !== token) return undefined;
      measurementPeriod = true;
    }
  }
  // A complete separate sentence cannot become this condition's target merely
  // because it was composed with the adjacent instruction earlier in the chart.
  if (nonlocalConditionTarget(targetSign, last.sourceEnd, !!terminalPeriod)) return undefined;
  const actions = targetSign.synsem.valence.instructionActions ?? [];
  const coordinations = targetSign.synsem.valence.instructionCoordinations;
  const directives = targetSign.synsem.valence.instructionDirectives;
  // An open sequence before every selected head still needs its left
  // operand. Close the postfix predicate on the right daughter first,
  // keeping the sequence and any preceding advice outside that target.
  if (last.sourceEnd <= daughter.sourceStart && actions.length &&
      targetSign.synsem.cont.instructionRelationMarkers?.some(boundary =>
        boundary.kind === AdviceRelation.Then && !boundary.implicit &&
        first.sourceStart < boundary.sourceRange.end &&
        actions.every(frame => boundary.sourceRange.end <= frame.span.start))) return undefined;
  // A THEN at the right boundary leaves the following predicate
  // outside this target. It selects the consequent before sequencing.
  if (last.sourceEnd <= daughter.sourceStart) {
    for (const boundary of targetSign.synsem.cont.instructionRelationMarkers ?? [])
      if (boundary.kind === AdviceRelation.Then && !boundary.implicit &&
          boundary.sourceRange.end === last.sourceEnd && first.sourceStart < boundary.sourceRange.start) return undefined;
    for (const boundary of conditionSign.synsem.cont.instructionRelationMarkers ?? [])
      if (boundary.kind === AdviceRelation.Then && !boundary.implicit &&
          last.sourceEnd <= boundary.sourceRange.start && boundary.sourceRange.end <= daughter.sourceStart) return undefined;
  }
  if (last.sourceEnd <= daughter.sourceStart && actions.length > 1 && daughter.predicate &&
      !daughter.alternative && calendarFollowUp(targetSign.synsem, last.sourceEnd)) return undefined;
  // A later postfix predicate cannot widen over a closed earlier
  // coordinate. Close it on its own target before coordinating the two.
  if (last.sourceEnd <= daughter.sourceStart && actions.length > 1 &&
      coordinations?.length && directives?.length &&
      (targetSign.synsem.valence.instructionConditionAntecedents?.length ||
       directives.some(value => value.unresolvedCoordinationTail?.closed))) {
    const occurrences = selectedActionOccurrences(actions);
    const currentDirectives = new Map<AdviceFrame, typeof directives[number]>();
    for (const directive of directives) {
      const owner = occurrences.current(directive.frame);
      if (owner) currentDirectives.set(owner, directive);
    }
    for (const edge of coordinations) {
      const from = occurrences.current(edge.left), to = occurrences.current(edge.right);
      if (!from || !to) continue;
      const after = currentDirectives.get(to);
      if (after && closesDirectiveScope(edge, currentDirectives.get(from), after,
          targetSign.synsem, targetSign.synsem, targetSign.tokens, daughter)) return undefined;
    }
  }
  const opaqueTarget = sourceText && selectedOpaqueConditionTarget(targetSign);
  if (opaqueTarget && !targetSign.synsem.head.schedule) {
    // An opaque lexical prefix may overlap a separate temporal phrase.
    // It can close the guard only at a witnessed source boundary.
    const end = targetSign.span.end;
    if (sourceTokens?.[end - 1]?.sourceEnd !== last.sourceEnd ||
        end < sourceTokens.length && !/^[;.!?]$/u.test(sourceTokens[end].original)) return undefined;
  }
  if (!actions.length && !targetSign.synsem.head.dose) {
    // The medication limit itself supplies the consequent in
    // either order. A bare procedure clock still cannot be a PRN target.
    const indicatedLimit = initial && !!daughter.prnReading?.conditional &&
      medicationLimit(targetSign.synsem.head.schedule);
    const preposed = daughter.sourceEnd <= first.sourceStart;
    const link = phaseMarker?.synsem.cont.instructionRelationMarkers?.find(row =>
      row.kind === AdviceRelation.Then && !row.implicit);
    const scheduleSources = targetSign.synsem.head.schedule?.sourceRanges;
    const localPhase = !!link && phaseMarker!.span.end === targetSign.span.start &&
      link.sourceRange.end <= first.sourceStart && last.sourceEnd <= daughter.sourceStart &&
      !daughter.alternative && (daughter.clinicalGuard || daughter.prnReading?.enabled) &&
      !!scheduleSources?.length && coversConditionTarget(targetSign.tokens, scheduleSources);
    if (!opaqueTarget && !conditionTargetIsAdministration(targetSign.synsem, actions, preposed,
        indicatedLimit ? daughter : undefined) ||
        !preposed && !indicatedLimit && !localPhase) return undefined;
    // With no overt medication head, an actual consequent delimiter separates
    // its timing from an event still inside the predicate ("if fever after dinner").
    let consequent = indicatedLimit || localPhase;
    for (let side = 0; side < 2 && !consequent; side++) {
      const sign = side ? targetSign : conditionSign;
      const cursor = new SourceCursor(sign.tokens);
      for (let token = cursor.next(); token; token = cursor.next())
        if (/^[,:]$/u.test(token.original) &&
            daughter.sourceEnd <= token.sourceStart && token.sourceEnd <= first.sourceStart) {
          consequent = true; break;
        }
      if (!consequent) for (const marker of sign.synsem.cont.instructionRelationMarkers ?? [])
        if (!marker.implicit && marker.kind === "then" && daughter.sourceEnd <= marker.sourceRange.start &&
            marker.sourceRange.end <= first.sourceStart) { consequent = true; break; }
    }
    if (!consequent) return undefined;
  }
  const nested = targetSign.synsem.cont.scopedAdministrations;
  const owned: TextRange[] | undefined = nested?.length ? actions.map(frame => frame.span) : undefined;
  const postfixTime = daughter.relation === AdviceRelation.When && !daughter.clinicalGuard &&
    !daughter.prnReading && last.sourceEnd <= daughter.sourceStart;
  const relations = targetSign.synsem.cont.instructionRelations;
  if (actions.length > 1 && relations?.length && (postfixTime || owned)) {
    const occurrences = selectedActionOccurrences(actions);
    for (const edge of relations) {
      if (edge.kind !== AdviceRelation.Then || edge.implicit || !edge.from.action || !edge.to.action) continue;
      const from = occurrences.current(edge.from.action), to = occurrences.current(edge.to.action);
      if (!from || !to || from === to || from.span.end > edge.sourceRange.start ||
          edge.sourceRange.end > to.span.start) continue;
      // Close a trailing temporal predicate on the successor before sequencing.
      // The completed edge then belongs to the constituent under an outer guard.
      if (postfixTime && to.span.end === last.sourceEnd) return undefined;
      owned?.push(edge.sourceRange);
    }
  }
  if (nested?.length && owned) {
    // A closed conditional can be a target daughter again only as that complete
    // constituent. An unattached connective beside it has no head/complement
    // owner and must first compose in the predicate or action grammar.
    const { head, valence, cont } = targetSign.synsem;
    // A predicate already attached between distinct selected actions
    // separates their recipients. A second postfix condition cannot
    // reach back across it. Fronted guards and nested predicates on a
    // single action still compose normally.
    if (actions.length > 1 && daughter.predicate && !daughter.alternative &&
        last.sourceEnd <= daughter.sourceStart && separatesRecipients(nested, actions)) return undefined;
    // A coordinate that starts with its own preposed condition is
    // a sibling, not an additional recipient of this fronted predicate.
    // Consecutive guards of one action still compose as nested scopes.
    if (!head.dose && daughter.sourceEnd <= first.sourceStart &&
        actions.length > 1 && coordinations?.length) {
      const occurrences = selectedActionOccurrences(actions);
      for (const edge of coordinations) {
        if (edge.implicit) continue;
        const left = occurrences.current(edge.left), right = occurrences.current(edge.right);
        if (left && right && independentlyGuardedConjunct(nested, occurrences, edge.sourceRange, left, right))
          return undefined;
      }
    }
    for (const scope of nested) owned.push(
      { start: scope.condition.sourceStart, end: scope.condition.sourceEnd },
      { start: scope.condition.targetStart, end: scope.condition.targetEnd });
    owned.push(...head.schedule?.sourceRanges ?? [], ...head.method?.sourceRanges ?? [],
      ...valence.temporal?.doseRanges ?? [], ...valence.temporal?.recurrenceRanges ?? [],
      ...cont.eventSelections?.map(event => event.source) ?? [],
      ...valence.instructionCoordinations?.map(value => value.sourceRange) ?? []);
    if (head.method?.sourceRange) owned.push(head.method.sourceRange);
    if (head.route?.sourceRange) owned.push(head.route.sourceRange);
    if (valence.site?.range) owned.push(valence.site.range);
    if (valence.prn?.sourceRange) owned.push(valence.prn.sourceRange);
    if (!coversConditionTarget(targetSign.tokens, owned)) return undefined;
  }
  // A positive administration can already have closed a governed WITHOUT
  // Activity into a negative warning. It stays on the selected target sign,
  // but it is not another recipient of the preposed medication guard.
  let complements: Set<AdviceFrame> | undefined;
  if (binding && daughter.clinicalGuard && daughter.sourceEnd <= first.sourceStart &&
      actions.length > 1 && directives?.length) {
    const owner = binding.administration ?? binding.frame;
    if (actions.indexOf(owner) >= 0 && conditionTargetIsAdministration(targetSign.synsem, [owner])) {
      for (const directive of directives) {
        const frame = directive.frame, source = directive.complementSource;
        if (directive.complementRelation !== AdviceRelation.Without || !source ||
            frame.polarity !== AdvicePolarity.Negate || frame.force !== AdviceForce.Warning ||
            owner.span.end > source.start || source.start > frame.span.start || frame.span.end > source.end)
          continue;
        if (!complements) complements = new Set<AdviceFrame>();
        complements.add(frame);
      }
    }
  }
  const frames: AdviceFrame[] = [];
  for (const frame of actions) {
    if (complements?.has(frame)) continue;
    if (first.sourceStart <= frame.span.start && frame.span.end <= last.sourceEnd) { frames.push(frame); continue; }
    // The selected condition head may overlap an opaque lexical object candidate.
    // The actual Method and Amount daughters own only their completed arguments;
    // the condition's own tokens discharge that competing candidate extent.
    const method = targetSign.synsem.head.method;
    const before = frame.span.start < first.sourceStart;
    const after = last.sourceEnd < frame.span.end;
    // A selected head's overt directive prefix cannot become a separate
    // incomplete predicate while its verbal complement becomes the target.
    if (before && intrinsicActionDirective(frame)?.explicit) return undefined;
    if (!method || !selectedActionOwnsMethod(frame, method) ||
        before && !(daughter.sourceStart <= frame.span.start && frame.span.start < daughter.sourceEnd &&
          daughter.sourceEnd <= first.sourceStart) ||
        after && !(last.sourceEnd <= daughter.sourceStart && daughter.sourceStart < frame.span.end &&
          frame.span.end <= daughter.sourceEnd)) return undefined;
    const span = { start: Math.max(frame.span.start, first.sourceStart), end: Math.min(frame.span.end, last.sourceEnd) };
    const args = frame.args.filter(argument => !argument.span ||
      span.start <= argument.span.start && argument.span.end <= span.end);
    frames.push(preserveSelectedActionOrigin(frame, { ...frame, args, span,
      sourceText: sourceText?.(span.start, span.end) ??
        frame.sourceText.slice(span.start - frame.span.start, span.end - frame.span.start) }));
  }
  const measuredRecipient = conditionDoseRecipient(nominal, frames);
  const referenced = selectedConditionReferences(targetSign.synsem, frames);
  if (binding && !measuredRecipient && !referenced?.size) return undefined;
  // One selected amount has one administration owner. A separately composed
  // procedure cannot make that amount part of its own postfix condition.
  const administration = !opaqueTarget && conditionTargetIsAdministration(
    targetSign.synsem, frames, daughter.sourceEnd <= first.sourceStart, daughter);
  const localFollowUp = !administration && measuredReferenceFollowUpTarget(targetSign.synsem, frames);
  const sequencedConsequent = daughter.sourceEnd <= first.sourceStart &&
    selectedGuardedSequence(targetSign, frames, daughter, sourceTokens, options);
  if (binding && !administration && !sequencedConsequent && !sharedProhibitionAmount(targetSign.synsem, frames)) {
    for (const frame of frames)
      if (frame !== measuredRecipient && !referenced?.has(frame)) return undefined;
  }
  const prn = targetSign.synsem.valence.prn;
  if (!administration && prn?.sourceRange && !prn.conditional && frames.length &&
      frames.every(frame => prn.sourceRange!.end <= frame.span.start)) return undefined;
  if (measurementPeriod && !(administration && targetSign.synsem.head.dose ||
      !administration && !opaqueTarget && frames.length === 1 && directives?.length)) return undefined;
  if (administration && !daughter.clinicalGuard && !daughter.prnReading && !sequencedConsequent) return undefined;
  // A bare lexical indication and a complete following cadence
  // occupy separate slots on Repeat. Never split a longer proposition,
  // an observation with its own count or a registered predicate.
  const atom = daughter.predicate;
  const repeat = frames.length === 1 && frames[0].predicate.semanticClass === "repeat" &&
    frames[0].force === AdviceForce.Sequence && frames[0].polarity !== AdvicePolarity.Negate;
  const opaque = repeat && !administration && !daughter.predicateTiming && last.sourceEnd <= daughter.sourceStart &&
    atom && !("operator" in atom) && !atom.aspect && !atom.measurement && !hasAdviceArgumentFacts(atom) && atom.span;
  let lexical: HpsgSign["tokens"][number] | undefined;
  if (opaque) {
    const cursor = new SourceCursor(conditionSign.tokens);
    for (let token = cursor.next(); token; token = cursor.next()) if (token.sourceStart === opaque.start) {
      lexical = token; break;
    }
  }
  if (lexical && opaque && lexical.sourceEnd < opaque.end && sourceTokens) {
    const end = closedCadenceNominalEnd({ tokens: sourceTokens, options }, lexical.index + 1);
    if (end && sourceTokens[end - 1].sourceEnd === opaque.end) return undefined;
  }
  // A PRN nominal reading closes only an administration target. The complete
  // procedural predicate daughter retains an instruction condition's own
  // complements, including a duration after a recognized symptom or aspect.
  if (!administration && !localFollowUp && unguardedIndication(daughter)) {
    // A complete coded symptom can end before an independent recurrence
    // on a repeat or prohibition. A bare duration still belongs to the
    // predicate. The actual cadence sign must unify with the same action.
    const frame = frames.length === 1 ? frames[0] : undefined;
    if (!frame || last.sourceEnd > daughter.sourceStart ||
        !permitsIndicationCadence(frame) ||
        !daughter.predicate || "operator" in daughter.predicate || !sourceTokens) return undefined;
    const start = conditionSign.span.end, next = sourceTokens[start];
    if (!next) return undefined;
    const context = { tokens: sourceTokens, options };
    // An unregistered indication can delimit the same recurring
    // Repeat. Keep the actual predicate and require a closed cadence.
    const recurring = closedCadenceNominalEnd(context, start) !== undefined;
    if (!daughter.predicate.coding?.code && !(recurring && lexical && opaque && lexical.sourceEnd === opaque.end))
      return undefined;
    if (!recurring) {
      const relation = resolveActionRelationSurface(normalizeTokenLower(next), ["temporal"]);
      if (relation !== AdviceRelation.After && relation !== AdviceRelation.In) return undefined;
      const duration = clinicalDurationAt(context, start + 1, true);
      if (!duration || duration.maximum !== undefined || duration.comparator) return undefined;
    }
  }
  let delimiter = daughter.sourceEnd;
  if (daughter.sourceEnd <= first.sourceStart) for (let side = 0; side < 2; side++) {
    const cursor = new SourceCursor(side ? targetSign.tokens : conditionSign.tokens);
    for (let token = cursor.next(); token; token = cursor.next())
      if ((/^[,:]$/u.test(token.original) || measurementPeriod && token.original === ".") &&
          daughter.sourceEnd <= token.sourceStart && token.sourceEnd <= first.sourceStart)
        delimiter = Math.max(delimiter, token.sourceEnd);
  }
  const text = delimiter > daughter.sourceEnd
    ? sourceText?.(daughter.sourceStart, delimiter) ?? daughter.text : daughter.text;
  const safety = frames.some(isSafetyScopeTarget);
  return { relation: daughter.relation, text,
    fullText: sourceText?.(Math.min(first.sourceStart, daughter.sourceStart), Math.max(last.sourceEnd, daughter.sourceEnd)) ??
      daughter.text + " " + frames.map(frame => frame.sourceText).join(" "),
    sourceStart: daughter.sourceStart, sourceEnd: delimiter,
    predicateDaughter: daughter,
    targetStart: first.sourceStart, targetEnd: last.sourceEnd, frames, safety,
    ...(daughter.predicate ? { predicate: daughter.predicate } : {}),
    ...(daughter.predicateTiming ? { predicateTiming: daughter.predicateTiming } : {}) };
}

/** The actual measured procedure and its disposal sequel retain their explicit
 * sequence; an intervening indication does not select the disposal alone. */
export function selectedProcedurePrnDaughtersCompatible(
  mother: HpsgSynsem, left: HpsgConditionInput, right: HpsgConditionInput,
  sourceText?: (start: number, end: number) => string
): boolean {
  // An indication between separately measured actions cannot transfer
  // the earlier dose's cadence and trigger to the later action. Keep
  // their distinct administration slots for utterance composition.
  let selectedSource: ReturnType<typeof selectedSourceTokens> | undefined;
  let sourceTokens: JoinedVector<HpsgSign["tokens"][number]> | undefined;
  const indication = mother.valence.prn?.sourceRange;
  const prior = left.synsem.head.dose, next = right.synsem.head.dose;
  if (indication && prior?.actionBinding && next?.actionBinding &&
      prior.attachmentClass !== "procedure" && next.attachmentClass !== "procedure" &&
      !prior.defaulted && !next.defaulted) {
    const first = prior.actionBinding, second = next.actionBinding;
    if (first.frame.predicate.semanticClass !== "prepare" && first.argument.span && second.argument.span &&
        first.argument.span.end <= indication.start && indication.end <= second.argument.span.start &&
        first.frame.span.end <= indication.start && indication.end <= second.frame.span.start &&
        selectedActionOrigin(first.frame) !== selectedActionOrigin(second.frame)) return false;
  }
  for (const antecedent of mother.valence.instructionConditionAntecedents ?? []) {
    // An immediately adjacent imperative licenses the consequent of the
    // selected guard, including a safety instruction after an ordinary IF.
    // Closing the guard backward would leave that head unguarded. A
    // delimiter remains a separate boundary.
    const prn = antecedent.prnReading?.conditional &&
      mother.valence.prn?.sourceRange?.start === antecedent.sourceStart;
    // A symptom count is a predicate on the action. The Repeat's
    // direct nominal alone cannot discharge it as an administration.
    // A provider-bound administration has its own frame in the target.
    if (prn && antecedent.prnReading?.observedFrequency && !antecedent.frames.length &&
        antecedent.targetEnd <= antecedent.sourceStart && indication?.end === antecedent.sourceEnd) {
      for (const action of mother.valence.instructionActions ?? []) {
        if (directRepeatNominal(action)?.span?.start === antecedent.targetStart &&
            action.span.end <= antecedent.targetEnd) return false;
      }
    }
    const repeatGuard = antecedent.prnReading?.conditional && mother.valence.prn && prior &&
      left.synsem.head.schedule?.when?.[0] === EventTiming.Immediate;
    const clinicalIf = antecedent.relation === AdviceRelation.If && antecedent.clinicalCondition;
    if (antecedent.targetEnd <= antecedent.sourceStart && (prn || clinicalIf || repeatGuard)) {
      for (const directive of mother.valence.instructionDirectives ?? []) {
        if (directive.head.start <= antecedent.sourceEnd ||
            directive.frame.polarity === AdvicePolarity.Negate ||
            !prn && !directive.safetyScopeTarget &&
              !(repeatGuard && directive.frame.predicate.semanticClass === "repeat")) continue;
        const tokens = sourceTokens ??= new JoinedVector(left.tokens, right.tokens);
        const cursor = new SourceCursor(tokens);
        let head = 0, token = cursor.next();
        while (token !== undefined && token.sourceStart !== directive.head.start) {
          head++;
          token = cursor.next();
        }
        if (!token || head < 1) continue;
        const consequent = guardConsequentPrefixAt(tokens, head, antecedent.sourceEnd);
        const start = consequent.start;
        if (!consequent.explicitConsequent || !consequent.prefix ||
            start !== head - consequent.prefix.parts.length) continue;
        const before = conditionInputToken(tokens, start - 1);
        const at = conditionInputToken(tokens, start);
        // A predicate can include the space up to its consequent.
        // In either representation the same adjacent tokens meet at
        // this boundary; an intervening delimiter remains separate.
        if (before?.sourceEnd === antecedent.sourceEnd ||
            at?.sourceStart === antecedent.sourceEnd && antecedent.predicate &&
            !("operator" in antecedent.predicate) && before?.sourceEnd === antecedent.predicate.span?.end) return false;
      }
    }
    const marker = antecedent.consequentMarker;
    if (!marker || antecedent.clinicalGuard || antecedent.sourceEnd > antecedent.targetStart ||
        !antecedent.frames.some(frame => frame.predicate.semanticClass === "expel" &&
          frame.polarity !== AdvicePolarity.Negate)) continue;
    for (const frame of mother.valence.instructionActions ?? []) {
      if (frame.predicate.semanticClass !== "cleanse" || frame.polarity === AdvicePolarity.Negate ||
          frame.span.end > antecedent.sourceStart) continue;
      const head = intrinsicActionDirective(frame)?.head;
      const amount = frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity);
      const duration = frame.args.find(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity);
      if (!head || !amount?.span || !duration?.span) continue;
      const selected = selectedSource ??= selectedSourceTokens([left, right]);
      if (!selected(head) || !selected(amount.span) || !selected(duration.span)) continue;
      let end = frame.span.end;
      const binding = mother.head.dose?.actionBinding;
      if (binding?.argument === amount &&
          selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(frame) &&
          mother.valence.temporal?.independentFrequency) {
        // This measured procedure's selected recurrence remains part of its
        // extent when authored after its intrinsic Duration complement.
        for (const range of mother.valence.temporal.recurrenceRanges ?? []) {
          if (end <= range.start && range.end <= antecedent.sourceStart && selected(range) &&
              mother.head.schedule?.sourceRanges?.some(source =>
                source.start === range.start && source.end === range.end) &&
              sourceText?.(end, range.start).trim() === "") end = range.end;
        }
      }
      for (const event of mother.cont.eventSelections ?? []) {
        if (event.owner && selectedActionOrigin(event.owner) === selectedActionOrigin(frame) &&
            end <= event.source.start && event.source.end <= antecedent.sourceStart &&
            sourceText?.(end, event.source.start).trim() === "") end = event.source.end;
      }
      if (sourceText?.(end, antecedent.sourceStart).trim() === "") return false;
    }
  }
  return true;
}

/** A conditional PRN nominal cannot escape a selected neighboring instruction
 * and turn an unrelated standing administration into an as-needed dose. */
export function selectedPrnTargetCompatible(
  owner: HpsgSynsem, target: HpsgSynsem,
  sourceText?: (start: number, end: number) => string
): boolean {
  const selectedMethod = target.head.method;
  const method = selectedMethod?.sourceRange;
  const independentMethod = method && selectedMethod?.headClass !== "procedure" &&
    !target.valence.instructionActions?.some(frame => selectedActionOwnsMethod(frame, selectedMethod!) &&
      (frame.polarity === AdvicePolarity.Negate || frame.force === AdviceForce.Warning ||
        frame.force === AdviceForce.Caution));
  if (independentMethod && owner.valence.instructionConditionAntecedents?.some(condition => {
    const predicate = condition.predicate;
    return condition.prnReading?.conditional && condition.targetEnd <= condition.sourceStart &&
      condition.sourceEnd <= method!.start && predicate && !("operator" in predicate) &&
      !predicate.coding && !predicate.codings?.length && !predicate.conceptId && !predicate.i18n &&
      condition.frames.some(frame => frame.polarity === AdvicePolarity.Negate ||
        frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution) &&
      sourceText?.(condition.sourceEnd, method!.start).trim() === "";
  })) return false;
  const prn = owner.valence.prn;
  if (!prn?.sourceRange) return true;
  const source = prn.sourceRange;
  if (!prn.conditional) {
    // A forward conditional target still carries its selected antecedent.
    // An adjacent preceding warning cannot join that partial reading as an
    // unrelated instruction while its own conditional complement becomes PRN.
    const closed = owner.valence.instructionConditionAntecedents?.some(condition =>
      condition.prnReading?.conditional && condition.sourceStart === source.start &&
      condition.sourceEnd <= condition.targetStart);
    if (!closed) return true;
    return !target.valence.instructionActions?.some(frame =>
      frame.span.end <= source.start &&
      (frame.polarity === AdvicePolarity.Negate || frame.force === AdviceForce.Warning ||
        frame.force === AdviceForce.Caution) &&
      sourceText?.(frame.span.end, source.start).trim() === "");
  }
  // The selected administration already contains this complete indication.
  // A following independent procedure does not become its new PRN target.
  if (owner.valence.instructionActions?.some(frame =>
      frame.span.start <= source.start && source.end <= frame.span.end &&
      conditionTargetIsAdministration(owner, [frame]))) return true;
  const actions = target.valence.instructionActions;
  if (!actions?.length) return true;
  let adjacent: AdviceFrame | undefined;
  for (const frame of actions) {
    if (frame.span.end <= source.start && (!adjacent || adjacent.span.end < frame.span.end)) adjacent = frame;
  }
  if (!adjacent) for (const frame of actions) {
    if (source.end <= frame.span.start && (!adjacent || frame.span.start < adjacent.span.start)) adjacent = frame;
  }
  if (!adjacent) return true;
  return conditionTargetIsAdministration(target, [adjacent]);
}
