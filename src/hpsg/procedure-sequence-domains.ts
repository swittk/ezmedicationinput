import { dormantMethodWithholding } from "./withholding-source";
import { argumentEventTiming, codingEquivalent } from "../instruction-graph-ownership";
import { selectedActionOrigin } from "../action-origin";
import { coordinationConnectorKind } from "./lexical-classes";
import { closedRoot, uniqueIndependentMaximum } from "./chart";
import { associativeProcedureMethod } from "./procedure-method-interface";
import { selectedRinseRetention, terminalRinseAction, inertProcedureSequenceTechnique, neutralProcedureTechniqueEdge } from "./administration-technique";
import { durationProcedure } from "./unification";
import type { NativeUnificationSource } from "./unification";
import { nativeSourceMeaning, nativeSourceIdentity } from "./source-history";
import { hasAdviceArgumentFacts, registeredMedicationMaterialReference } from "../advice";
import { orderedRightOperands } from "./selected-operands";
import { compileDaughterPlan, registeredNativeDaughter } from "./daughter-relation";
import { selectedUtteranceClauseSigns } from "./utterance-model";
import { calendarPositions, positionTimeAt, composeCalendarPositions, governedWeekdays, governedWeekdayOperand, governedWeekdayTimeOperand, standaloneWithholdingCalendar } from "./calendar-position-domains";
import { crossesDeclaredProcedureMaterial, EVENT_CONSTITUENT_PHRASE_RULE, isCalendarGovernor, selectedLeadingEventDisplacement } from "./event-constituents";
import { selectedUnitPeriod } from "./quantity-lexicon";
import { selectCalendarRestriction } from "./calendar-restriction";
import { acceptsElidedRepeatDose, getMedicationInstructionAction, resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { ownsSealedIndication } from "./sealed-indication";
import { selectedEventInterval } from "./directive-domains";
import { affirmativeSequenceRepeat, implicitCoordinationDelimiter, unlocatedCleansingAction } from "./action-scope";
import { coordinatedActionSign, selectedTimeDaughter, completeIndication, retainsPlacedUtteranceLink, markedAdjunctRule, independentlyTimedAction, postposedNeed, terminalDelimiter, utteranceLink, selectedLocalProcedureIndication, eventCalendarTargetMatches, simpleNamedPosition } from "./utterance";
import { completeClosedNativeProduct, joinIndependentOperands, joinLinkedOperands } from "./closed-native-product";
import { equalSynsemMeaning } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame } from "../types";
import { hasSeparatePreparationMaterial, elapsedPreparationPause, selectedMeasuredComplement, selectedTimeAction, selectActionArguments, publishSelectedActionOccurrences, unannotatedCoordinatedArgument, directIngestionObject, intrinsicActionDirective, selectedActionOwnsMethod, selectedPreparedUseImmediateArgument, selectedReciprocalPreparation, selectedResultativePreparation, selectedSiteOwnerView, selectedLexicalActionDefinition, ownsProcedureSite } from "./action-binding";
import { prepareInstructionCandidates } from "./procedural-context";
import { procedureRecurrence, selectedDirectiveClosure, selectsHoldCalendar, selectedBareWithholdingTime } from "./unification";
import { exactSourceTokenIndex } from "./source-ranges";
import { frameActionDefinition } from "../instruction-graph-ownership";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgActiveConstraint, HpsgInstructionDirective, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign, HpsgSynsem, HpsgType } from "./signature";
import { selectSchema, signTraits, SIGN_TRAIT_BITS } from "./constructions";
import { anchoredSiteAssociation, scopePredicateConstraint, closedLiteralActionObject, closedProcedureActionObservation, procedureActionConstraint } from "./guarded-directive-domains";
import {
  composeProcedureSequenceTechnique, procedureSequenceLeafTechnique,
  type IndependentActionTechnique, type ProcedureSequenceTechnique
} from "./administration-technique";
import { procedureMethodInterfaceIndex, type ProcedureAtomConstraint } from "./procedure-method-domains";
import type { ProcedureMethodInterface } from "./procedure-method-interface";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Step { start: number; end: number; origin: AdviceFrame; cadence?: HpsgSign; link?: HpsgSign }

/** An unpositioned administration and an unmeasured Repeat can share the
 * Repeat's original cadence. Unlike a measured or time-anchored sequel,
 * this registered coordination closes one scalar, not two phases. */
export function unanchoredRepeatCadence(context: HpsgClauseContext, starts: Inventory, end: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const pick = (at: number, matches: (s: HpsgSign) => boolean) => sole(starts[at], s => s.span.end <= end && matches(s));
  const method = pick(0, s => s.type === "method-sign" && s.synsem.head.method?.headClass === "administration");
  const owner = method?.synsem.valence.instructionActions?.[0], head = method?.synsem.head.method;
  if (!method || !head || !owner || method.synsem.valence.instructionActions?.length !== 1 ||
      owner.force !== AdviceForce.Sequence || owner.modality || owner.polarity || head.doseReference ||
      !selectedActionOwnsMethod(owner, head) || !owner.args.length || owner.args.length > 2) return;
  const [arg, runtime] = owner.args;
  if (arg.role !== AdviceArgumentRole.Amount || !arg.quantity || arg.quantity.comparator || !arg.span) return;
  const { quantity, span } = arg;
  const amount = pick(method.span.end, s => {
    const dose = s.synsem.head.dose, numeric = dose?.clinicalQuantity;
    if (s.type !== "dose-sign" || !dose?.unit || dose.value === undefined || dose.comparator ||
        dose.range || dose.defaulted || dose.unresolvedAmount) return false;
    const duration = numeric?.administrationDuration;
    if (runtime && (runtime.role !== AdviceArgumentRole.Duration || !head.durationValence ||
        runtime.span?.end !== s.tokens[s.tokens.length - 1].sourceEnd || !runtime.quantity ||
        runtime.quantity.comparator || !duration || duration.value !== runtime.quantity.value ||
        duration.unit !== runtime.quantity.unit)) return false;
    const bound = dose.actionBinding;
    return bound ? bound.argument === arg && !bound.preparation && selectedActionOrigin(bound.frame) === selectedActionOrigin(owner) :
      numeric?.status === "resolved" && numeric.representation === "dose-with-rate-ratio" &&
      !!duration && !duration.comparator && !numeric.rateNumerator && !numeric.carrierVolume &&
      span.start === s.tokens[0].sourceStart && numeric.projectedDose?.value === quantity.value &&
      numeric.projectedDose?.unit === quantity.unit;
  });
  const marker = amount && pick(amount.span.end, s => s.type === "connector-sign" && implicitCoordinationDelimiter(s));
  const bare = marker && pick(marker.span.end, s => {
    const frames = s.synsem.valence.instructionActions;
    return s.type === "instruction-sign" && !s.synsem.head.dose && !s.synsem.head.method &&
      frames?.length === 1 && affirmativeSequenceRepeat(frames[0]) && !frames[0].args.length &&
      acceptsElidedRepeatDose(frameActionDefinition(frames[0], context.options));
  });
  if (!amount || !marker || !bare) return;
  const cadence = pick(bare.span.end, s => s.type === "schedule-sign" && s.span.end === end && !!procedureRecurrence(s.synsem));
  if (!cadence) return;
  const join = (a: HpsgSign, b: HpsgSign) => registeredNativeDaughter(adjacent, context, a, b);
  const host = join(method, amount), right = join(bare, cadence), marked = right && join(marker, right);
  const result = host && marked && join(host, marked), edge = result?.synsem.valence.instructionCoordinations;
  const recurrence = result?.synsem.valence.temporal?.recurrenceRanges;
  if (result && !result.synsem.cont.utterance && result.synsem.head.method === head &&
      result.synsem.head.dose === amount.synsem.head.dose && result.consumedTokenIndices.length === end &&
      edge?.length === 1 && edge[0].implicit && edge[0].coordination === "conjunction" &&
      edge[0].left === owner && edge[0].right === bare.synsem.valence.instructionActions![0] &&
      edge[0].sourceRange === marker.synsem.cont.coordinationMarker?.sourceRange &&
      recurrence?.length === 1 && recurrence[0] === cadence.synsem.valence.temporal?.recurrenceRanges?.[0] &&
      selectedDirectiveClosure(result).closed) return result;
}

function programLink(row: Inventory[number]): HpsgSign | undefined {
  const sign = row?.length === 1 ? row[0].sign : undefined;
  const markers = sign?.synsem.cont.instructionRelationMarkers;
  return sign?.type === "connector-sign" && !sign.synsem.cont.coordinationMarker && markers?.length === 1 &&
    markers[0].kind === AdviceRelation.Then ? sign : undefined;
}

/** The Action already selects this terminal argument. A separate
 * cadence past the end of the Action still requires scope resolution. */
function localTime(frame: AdviceFrame) {
  const [object, time] = frame.args;
  return frame.args.length === 2 && object.role === AdviceArgumentRole.Object && !object.relation &&
    object.span && time.role === AdviceArgumentRole.Time && time.span && time.span.start >= object.span.end &&
    time.span.end === frame.span.end ? time : undefined;
}

function independent(sign: HpsgSign, owner?: AdviceFrame): boolean {
  const { head, valence: v, cont: c, nonlocal } = sign.synsem;
  const frame = v.instructionActions?.[0], method = head.method, route = head.route;
  // A short Method and its direct complement select the same signed
  // occurrence. The support port can refer only to that same head.
  const time = owner && localTime(owner);
  const projected = !!method && !!frame &&
    v.instructionActions?.length === 1 && (frame.args.length === 1 || !!time) && frame.args[0].role === AdviceArgumentRole.Object &&
    !frame.args[0].relation && (!!time || frame.args[0].span?.end === frame.span.end) && selectedActionOwnsMethod(frame, method) &&
    !!method.sourceRange && equalStructuredValues(method.sourceRange, intrinsicActionDirective(frame)?.head);
  const implied = method?.procedureHead || projected ? method?.sourceRange : sign.type === "site-sign" ? v.site?.range : undefined;
  const ranges = head.schedule?.sourceRanges;
  const local = owner && time && ranges?.length === 1 && ranges[0].start >= owner.args[0].span!.end &&
    ranges[0].end === owner.span.end && (head.schedule?.timeOfDay?.length === 1 &&
      v.temporal?.clocks?.length === 1 || head.schedule?.when?.length === 1 && v.temporal?.eventAnchors?.length === 1);
  return Boolean(!head.dose && (!head.schedule || local) && (!method || method.headClass === "procedure" || method.procedureHead || projected) &&
    !head.method?.doseReference && (!route || route.sourceRange && implied && !route.productFormKey && !route.sourceRanges?.length &&
      route.sourceRange.start === implied.start && route.sourceRange.end === implied.end) &&
    !v.instructionAmounts?.length && (!v.instructionSupports?.length ||
      projected && v.instructionSupports.length === 1 && v.instructionSupports[0].frame === frame &&
      equalStructuredValues(v.instructionSupports[0].sourceRange, method?.sourceRange)) &&
    !v.prn && !v.instructionReferences?.length && !v.instructionCondition &&
    !v.instructionConditionAntecedents?.length && !v.instructionWithholding?.length && !v.relativeInterval &&
    !c.guard && !c.condition && !c.clinicalAdjunct && !c.scopedAdministrations?.length && !c.utterance &&
    !sign.selectedScheduleDaughters?.length && !nonlocal?.scopeRequirements?.length);
}

/** A local elapsed measure may also have a schedule reading. Outside that
 * bound complement, a competing dose, site, guard or clock needs its own chart. */
function closedProcedureStep(starts: Inventory, start: number, end: number, frame: AdviceFrame, first: boolean): boolean {
  let elapsedEnd = start;
  for (let i = start; i < end; i++) {
    const row = starts[i];
    if (!row) continue;
    for (const { sign } of row) {
      const argument = sign?.synsem.valence.nominalArgument;
      if (sign?.type === "procedure-duration-sign" && argument?.role === AdviceArgumentRole.Duration &&
          argument.quantity && frame.args.indexOf(argument) >= 0) elapsedEnd = sign.span.end;
    }
    for (const { sign } of row) {
      if (!sign) continue;
      const { head, valence, cont, nonlocal } = sign.synsem;
      if (sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
          head.method?.doseReference ||
          valence.site || valence.prn || valence.instructionCondition ||
          valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.modality || w.frame.polarity) ||
          cont.guard || cont.condition || cont.clinicalAdjunct ||
          cont.eventSelections?.some(e => !first || e.representation !== "instruction" || e.kind !== "complement" || e.daughters.length !== 1) ||
          cont.coordinationMarker || cont.eventSyntax?.kind === "connector" ||
          nonlocal?.scopeRequirements?.length || valence.instructionActions?.some(f =>
            selectedActionOrigin(f) !== selectedActionOrigin(frame))) return false;
      const route = head.route;
      if (route && !(head.method?.sourceRange && equalStructuredValues(route.sourceRange, head.method.sourceRange)) &&
          !(first && i === start && route.productFormKey && row.some(({ sign: method }) => method?.type === "method-sign" &&
            method.synsem.head.route?.code === route.code && equalStructuredValues(method.synsem.head.route.sourceRange, route.sourceRange))))
        return false;
      if (head.dose || head.schedule) {
        if (head.dose?.unit || head.dose?.actionBinding) return false;
        if (sign.span.end > elapsedEnd) {
          const duration = valence.temporal?.durations?.[0];
          if (duration?.kind !== "duration" || duration.relation !== AdviceRelation.For || duration.selectedScope ||
              !starts[i + 1]?.some(({ sign: measure }) => {
                const arg = measure?.synsem.valence.nominalArgument;
                return measure?.type === "procedure-duration-sign" && measure.span.end === sign.span.end &&
                  arg?.role === AdviceArgumentRole.Duration && arg.quantity && frame.args.indexOf(arg) >= 0;
              })) return false;
        }
      }
    }
  }
  return true;
}

interface PrecededProcedure {
  start: number;
  end: number;
  origin: AdviceFrame;
  before: HpsgSign;
}

/** A sequence marker may select the next procedural Method. That signed
 * procedure can then take the following support boundary before the full
 * cadence attaches to the preceding program. */
function markedSupportRecipient(starts: Inventory, combineAdjacent: ProcedurePartners["combine"],
  tail: PrecededProcedure, boundary: HpsgSign): HpsgSign | undefined {
  let method: HpsgSign | undefined;
  for (const { sign } of starts[tail.start] ?? []) {
    if (sign?.type !== "method-sign" || sign.synsem.valence.instructionActions?.length !== 1 ||
        selectedActionOrigin(sign.synsem.valence.instructionActions[0]) !== tail.origin) continue;
    if (method || !sign.synsem.head.method?.procedureHead) return;
    method = sign;
  }
  if (!method) return;
  let marked = combineAdjacent(tail.before, method);
  if (!marked) return;
  if (method.span.end < tail.end) {
    let complement: HpsgSign | undefined;
    for (const { sign } of starts[method.span.end] ?? []) {
      if (sign?.type !== "instruction-sign" || sign.span.end !== tail.end) continue;
      if (complement) return;
      complement = sign;
    }
    if (!complement) return;
    marked = combineAdjacent(marked, complement);
    if (!marked) return;
  }
  return combineAdjacent(marked, boundary);
}

/** A physical Duration remains with its own procedure. If a bare support
 * Method follows, its counted cadence can attach to the entire sequence. */
export function scheduledProcedureRoot(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  if (!starts[0]?.some(({ sign }) => sign?.type === "method-sign" && sign.synsem.head.method?.procedureHead)) return;
  const { actions, hasDurationNominal } = prepareInstructionCandidates(context);
  if (!hasDurationNominal) return;
  const last = actions[actions.length - 1];
  if (actions.length < 2 || last.frame.modality || last.frame.polarity || last.dose) return;
  const { tokens } = context, selected: AdviceFrame[] = [];
  const terminal = sole(starts[context.limit - 1], terminalDelimiter);
  const limit = terminal?.span.start ?? context.limit;
  let onset = limit;
  while (onset && tokens[onset - 1].sourceEnd > last.frame.span.end) onset--;
  if (!onset || tokens[onset - 1].sourceEnd !== last.frame.span.end) return;
  let cadence: HpsgSign | undefined;
  if (onset < limit) for (const { sign } of starts[onset] ?? []) {
    const s = sign?.synsem.head.schedule;
    if (sign?.type !== "schedule-sign" || sign.span.end !== limit || !s?.frequency || !s.period) continue;
    if (cadence || !s.sourceRanges?.length || Object.keys(s).some(k => s[k as keyof typeof s] !== undefined &&
      k !== "frequency" && k !== "period" && k !== "periodUnit" && k !== "sourceRanges" && k !== "timingCode")) return;
    cadence = sign;
  }
  if (onset < limit && (!cadence || last.frame.args.length)) return;
  for (let i = onset; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont } = sign.synsem;
    if (head.method || head.dose?.unit || valence.site || valence.prn || valence.instructionCondition ||
        cont.guard || cont.coordinationMarker || valence.instructionActions?.length || cont.eventSelections?.length) return;
  }
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  const members: HpsgSign[] = [];
  let start = 0;
  let previous: PrecededProcedure | undefined;
  for (const action of actions) {
    let before: HpsgSign | undefined;
    const frame = action.frame, first = !members.length, support = action === last ? cadence : undefined;
    if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality || action.dose ||
        !support && (!action.definition?.procedural || !frame.args.length)) return;
    if (tokens[start]?.sourceStart !== frame.span.start) {
      const marker = programLink(starts[start]);
      if (!marker || first || tokens[marker.span.end]?.sourceStart !== frame.span.start) return;
      before = marker;
      start = marker.span.end;
    }
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < frame.span.end) end++;
    if (tokens[end - 1]?.sourceEnd !== frame.span.end || !closedProcedureStep(starts, start, end, frame, first)) return;
    let step: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) {
      if (!sign || sign.synsem.valence.instructionActions?.length !== 1 ||
          selectedActionOrigin(sign.synsem.valence.instructionActions[0]) !== selectedActionOrigin(frame)) continue;
      if (first || support) {
        if (sign.type !== "method-sign") continue;
        const method = sign.synsem.head.method;
        if (!method || (support ? !method.supportVerb || sign.span.end !== end :
          !method.procedureHead || method.supportVerb || method.headClass !== "administration")) return;
      } else if (sign.type !== "instruction-sign" || sign.span.end !== end ||
          sign.consumedTokenIndices.length !== end - start) continue;
      if (step) return;
      step = sign;
    }
    if (!step) return;
    if (step.span.end < end) {
      let argument: HpsgSign | undefined;
      for (const { sign } of starts[step.span.end] ?? []) {
        const events = sign?.synsem.cont.eventSelections;
        if (sign?.span.end !== end || events?.length !== 1 || events[0].representation !== "instruction") continue;
        if (argument) return;
        argument = sign;
      }
      if (!argument) return;
      step = combineAdjacent(step, argument);
      if (!step) return;
    }
    const local = step.synsem.valence.instructionActions;
    if (local?.length !== 1 || step.span.end !== end || selectedActionOrigin(local[0]) !== selectedActionOrigin(frame)) return;
    selected.push(local[0]);
    // The terminal closes the last local procedure unless there is an
    // independent cadence to close at the utterance level.
    if (terminal && !cadence && action === last) {
      step = combineAdjacent(step, terminal);
      if (!step) return;
    }
    if (support) {
      // Resolve the support boundary against its actual left neighbor.
      // A following counted cadence belongs to the closed program, never
      // to an elapsed argument on an earlier procedure.
      const tail = members.pop();
      if (!tail) return;
      const recipient = !before ? tail : previous
        ? markedSupportRecipient(starts, combineAdjacent, previous, before)
        : combineAdjacent(tail, before);
      const supported = recipient && combineAdjacent(recipient, step);
      step = supported && combineAdjacent(supported, support);
    } else if (before) {
      if (action === actions[actions.length - 2])
        previous = { start, end, origin: selectedActionOrigin(frame), before };
      step = combineAdjacent(before, step);
    }
    if (!step) return;
    members.push(step);
    start = end;
  }
  if (start !== onset) return;
  const final = joinIndependentOperands(members, (left, _, right) => combineAdjacent(left, right));
  const s = final?.synsem, frames = s?.valence.instructionActions;
  if (!final || !s?.head.method || s.cont.utterance || s.head.dose || frames?.length !== selected.length ||
      !selectedActionOwnsMethod(selected[0], s.head.method) || !equalStructuredValues(s.head.schedule, cadence?.synsem.head.schedule) ||
      frames.some((f, i) => selectedActionOrigin(f) !== selectedActionOrigin(selected[i]) ||
        !equalStructuredValues(f.args, selected[i].args)) || !selectedDirectiveClosure(final).closed) return;
  return terminal && cadence ? orderedRightOperands(utterance, context, "port").combine(final, terminal) : final;
}

/** Explicitly empty nonlocal projection and absence expose no dependency. */
function emptyNonlocal(s: HpsgSynsem): boolean {
  const value = s.nonlocal;
  if (!value) return false;
  for (const key in value) if (value[key as keyof typeof value] !== undefined) return false;
  return true;
}

function procedureEventView(sem: HpsgSynsem): HpsgSynsem {
  const actions = sem.valence.instructionActions, instructions = sem.valence.instructions;
  const action = actions?.length === 1 ? actions[0] : undefined;
  const selected = !action || !instructions ? instructions : instructions.filter(instruction =>
    instruction.attachment !== "independent" || instruction.text !== action.sourceText ||
    instruction.frames?.length !== 1 || !equalStructuredValues(instruction.frames[0], action) ||
    Object.keys(instruction).some(key => key !== "text" && key !== "attachment" && key !== "frames"));
  // Compare native closed carrier views only. A verbatim shadow of the
  // selected Action does not provide a second utterance or application.
  return { ...sem, valence: { ...sem.valence, site: undefined,
    instructions: selected?.length ? selected : undefined },
    nonlocal: emptyNonlocal(sem) ? undefined : sem.nonlocal };
}

/** An ordered cover leaves local source spans intact. Only the certified
 * exterior prefix receives the authored link splits. */
export function sealOrderedPrefix(limit: number, localEnd: Int32Array,
  splits: readonly (readonly number[] | undefined)[], prefix?: Uint8Array, origin = 0) {
  const admits = (start: number, end: number) => end <= localEnd[start] ||
    start === origin && (!prefix || !!prefix[end]);
  return Object.assign(admits, { sealed: { admits, end: (start: number) => start === origin ? limit : localEnd[start],
    splits: (start: number, end: number) => start === origin ? splits[end] : undefined } });
}

// Find a completed, source-local initial predicate without choosing between
// its readings. No lexical entry may cross this exterior operand. Only the
// original adjacent production can discharge its optional boundary.
function serialPrefixEnd(context: HpsgClauseContext, starts: Inventory, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const native = adjacent.restricted, first = starts[0];
  if (!native || !first?.length) return 0;
  let end = 0;
  const predicates = [];
  for (const { sign } of first) {
    const predicate = sign && scopePredicateConstraint(sign);
    if (!sign || !predicate || sign.warnings?.length || !sign.consumedTokenIndices.length || end && end !== sign.span.end) return 0;
    predicates.push(predicate);
    end = sign.span.end;
  }
  for (let i = 1; i < end; i++) if (starts[i]?.length) return 0;
  const boundary = starts[end];
  if (boundary?.length !== 1 || !boundary[0].sign) return end;
  const marker = boundary[0].sign;
  if (!(signTraits(marker) & SIGN_TRAIT_BITS.marker)) return end;
  // The registered binder, not the producer's name, decides whether
  // this original marker closes every reading of the same predicate.
  const b = native.classify(context, marker, 0);
  if (!b) return end;
  for (const predicate of predicates) {
    const marked = native.compose(context, predicate, b, 0, end, marker.span.end, true);
    if (!marked || !("kind" in marked) || marked.kind !== "scope-predicate") return 0;
  }
  for (let i = end + 1; i < marker.span.end; i++) if (starts[i]?.length) return 0;
  return marker.span.end;
}

/** A complete native dependency cover for ordered local proof columns.
 * A local lexical alias can be shorter, but may only name the identical
 * selected Action and cannot contribute an independent open field. Only
 * the authored Then incidence crosses a certified cell. Intermediate
 * chains therefore have one continuation interface, their left prefix.
 * Unproved covers retain ordinary native competition. */
export function serialProcedureCoverage(context: HpsgClauseContext, starts: Inventory,
  closedTail: (start: number, end: number) => boolean, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const { limit } = context;
  const steps: { start: number; end: number; frame: AdviceFrame; link?: ProcedureSequenceMarkerConstraint }[] = [];
  const localEnd = new Int32Array(limit), prefix = new Uint8Array(limit + 1);
  const origin = serialPrefixEnd(context, starts, adjacent);
  let at = origin, terminal = false, tailStart: number | undefined;
  while (at < limit) {
    const row = starts[at];
    if (!row) return;
    let selected: HpsgSign | undefined;
    for (const { sign } of row) {
      if (!sign || !procedureSequenceConstraint(context, sign)?.serial) continue;
      if (selected) return;
      selected = sign;
    }
    if (!selected) {
      if (origin || steps.length < 2 || !closedTail(at, limit)) return;
      tailStart = at;
      break;
    }
    const end = selected.span.end, frame = selected.synsem.valence.instructionActions![0];
    if (frame.span.start !== selected.tokens[0].sourceStart ||
        frame.span.end !== selected.tokens[selected.tokens.length - 1].sourceEnd) return;
    // Every lexical alias is local and preserves the same exact argument
    // records. A genuine alternative or any outward port keeps the full graph.
    for (let i = at; i < end; i++) {
      for (const { sign } of starts[i] ?? []) {
        if (!sign || sign === selected) continue;
        const { head, valence, cont, nonlocal } = sign.synsem;
        const action = valence.instructionActions?.[0];
        if (i !== at || sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
            !action || valence.instructionActions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
            !equalStructuredValues(action, frame) || nonlocal && !emptyNonlocal(sign.synsem) ||
            !onlyProcedureSourceFields(head, ["method", "route"]) ||
            !onlyProcedureSourceFields(valence, ["instructionActions", "instructionDirectives"]) ||
            !onlyProcedureSourceFields(cont, ["clauseKind"])) return;
        if (head.method &&
            (!head.method.procedureHead || !selectedActionOwnsMethod(action, head.method) ||
             head.route && !equalStructuredValues(head.route.sourceRange, head.method.sourceRange))) return;
        if (!head.method && head.route) return;
      }
      localEnd[i] = end;
    }
    const step = { start: at, end, frame, link: undefined as ProcedureSequenceMarkerConstraint | undefined };
    steps.push(step);
    prefix[end] = 1;
    if (end === limit) break;
    const next = programLink(starts[end]);
    if (!next) return;
    if (next.span.end === limit && terminalDelimiter(next)) {
      terminal = true;
      prefix[limit] = 1;
      localEnd[end] = limit;
      break;
    }
    const link = procedureSequenceMarkerConstraint(next);
    if (!link || link.implicit || link.relation !== AdviceRelation.Then) return;
    for (let i = end + 1; i < next.span.end; i++)
      if (starts[i]?.some(entry => !!entry.sign)) return;
    step.link = link;
    prefix[next.span.end] = 1;
    at = next.span.end;
  }
  if (steps.length < 2) return;
  for (let i = 1; i < steps.length; i++) {
    const prior = steps[i - 1], next = steps[i];
    for (let p = prior.end; p < next.start; p++) localEnd[p] = next.end;
    localEnd[prior.start] = next.start;
  }
  if (terminal) localEnd[steps[steps.length - 1].start] = limit;
  const splits: number[][] = [];
  for (let i = 1; i < steps.length; i++) {
    const left = steps[i - 1], right = steps[i];
    // The selected marker may initially attach to either daughter.
    splits[right.end] = [left.end, right.start];
    if (right.link) splits[right.link.spanEnd] = [right.end];
  }
  if (terminal) {
    const last = steps[steps.length - 1], prior = steps[steps.length - 2];
    splits[limit] = [prior.end, last.start, last.end];
  }
  if (tailStart !== undefined) {
    // The selected preparation Actions only publish their authored Then
    // links. The exterior has its own complete grounded support. Keep
    // every interior split of that region and both marker attachments;
    // only the equivalent bracketings of the serial prefix are sealed.
    const last = steps[steps.length - 1];
    localEnd[last.start] = tailStart;
    localEnd.fill(limit, last.end);
    prefix.fill(1, tailStart + 1);
  }
  if (!origin) return sealOrderedPrefix(limit, localEnd, splits, prefix);
  // Keep all guard targets (every source prefix) and all ordinary ways
  // of continuing a scoped prefix. The unguarded serial suffixes have
  // the same single continuation port as when parsed independently.
  localEnd.fill(origin, 0, origin);
  const body = sealOrderedPrefix(limit, localEnd, splits, prefix, origin);
  const admits = (a: number, b: number) => a === 0 || body(a, b);
  return Object.assign(admits, { sealed: { admits, end: (a: number) => a ? body.sealed.end(a) : limit,
    splits: (a: number, b: number) => a === 0 ? undefined : body.sealed.splits(a, b) } });
}

/** Certificate for a sequence of original closed Actions with a registered
 * optional reentrant Site. Every local source remains on its original edge;
 * the only exterior dependency a section may carry is its aggregate Site.
 * Additional competing heads, open references and treatment targets keep the
 * unrestricted native chart. */
export function anchoredSiteCoverage(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, closedTail: (start: number, end: number) => boolean) {
  if (!adjacent.restricted || (starts[0]?.length ?? 0) !== 2) return;
  const steps: { start: number; end: number; after: number }[] = [];
  const native = adjacent.restricted;
  let at = 0;
  while (at < context.limit) {
    let whole: HpsgSign | undefined, governor: HpsgSign | undefined;
    let governorState: HpsgActiveConstraint | undefined;
    for (const { sign } of starts[at] ?? []) {
      if (!sign) return;
      const s = sign.synsem;
      if (sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
          s.nonlocal && !emptyNonlocal(s) || !onlyProcedureSourceFields(s.head, []) ||
          !onlyProcedureSourceFields(s.cont, ["clauseKind"]) ||
          !onlyProcedureSourceFields(s.valence, ["instructionActions", "instructionDirectives"])) break;
      const state = native.classify(context, sign, 0);
      if (state && "kind" in state && state.kind === "procedure-sequence" && inertThenSiteArity(state as ProcedureSequenceConstraint) === 0) {
        if (whole) return;
        whole = sign;
      } else if (state && "selectedProcedureSite" in state && state.selectedProcedureSite === "pending") {
        if (governor) return;
        governor = sign;
        governorState = state;
      } else break;
    }
    if (!whole || !governor) break;
    if ((starts[at]?.length ?? 0) !== 2 || governor.span.end >= whole.span.end) return;
    const frame = whole.synsem.valence.instructionActions?.[0], other = governor.synsem.valence.instructionActions?.[0];
    if (!frame || !other || selectedActionOrigin(frame) !== selectedActionOrigin(other) ||
        frame.args.length !== 1 || frame.args[0].role !== AdviceArgumentRole.Site ||
        frame.span.start !== context.tokens[at].sourceStart || frame.span.end !== context.tokens[whole.span.end - 1].sourceEnd) return;
    const complement = starts[governor.span.end], nominal = complement?.length === 1 && complement[0].sign;
    const sem = nominal && nominal.synsem, site = sem && sem.valence.site;
    if (!nominal || !sem || !site || nominal.span.end !== whole.span.end || !ownsProcedureSite(frame.args[0], site) ||
        site.administrationOwner || site.treatmentLocus || site.destination || site.restrictions?.length || site.coordination ||
        sem.nonlocal && !emptyNonlocal(sem) || nominal.warnings?.length || nominal.selectedScheduleDaughters?.length ||
        !onlyProcedureSourceFields(sem.valence, ["site"]) || !onlyProcedureSourceFields(sem.head, []) ||
        !onlyProcedureSourceFields(sem.cont, ["clauseKind"])) return;
    const b = native.classify(context, nominal, 0);
    const selected = governorState && b && native.compose(context, governorState, b, at, governor.span.end, nominal.span.end, true);
    const section = selected && "procedureSequence" in selected ? selected.procedureSequence as ProcedureSequenceConstraint | undefined : undefined;
    if (!section || inertThenSiteArity(section) !== 1) return;
    for (let index = at + 1; index < whole.span.end; index++)
      if (index !== governor.span.end && starts[index]?.length) return;
    const link = programLink(starts[whole.span.end]), marker = link && procedureSequenceMarkerConstraint(link);
    if (!link || !marker || marker.implicit || marker.relation !== AdviceRelation.Then) return;
    for (let index = whole.span.end + 1; index < link.span.end; index++) if (starts[index]?.length) return;
    steps.push({ start: at, end: whole.span.end, after: link.span.end });
    at = link.span.end;
  }
  if (steps.length < 2 || at >= context.limit || !closedTail(at, context.limit)) return;
  const localEnd = new Int32Array(context.limit), terminal = steps[steps.length - 1].end;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    localEnd.fill(step.end, step.start, step.end);
    localEnd[step.start] = step.after;
    localEnd.fill(steps[i + 1]?.end ?? context.limit, step.end, step.after);
  }
  localEnd.fill(context.limit, at);
  const admits = (s: number, e: number) => s === 0 || e <= localEnd[s] || e === terminal;
  return Object.assign(admits, { sealed: { admits, end: () => context.limit,
    association: anchoredSiteAssociation(native, terminal) } });
}

function onlyProcedureSourceFields(value: object, allowed: readonly string[]): boolean {
  for (const key in value)
    if ((value as Record<string, unknown>)[key] !== undefined && allowed.indexOf(key) < 0) return false;
  return true;
}

/** A measured oral preparation may still own its terminal disposition
 * through independently authored physical retention. Reuse the registered
 * local Action/technique equation for every actual link. */
function selectedMeasuredRinseTechnique(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const source = selectedPreparation(starts, 0);
  const measure = source?.synsem.head.dose, binding = measure?.actionBinding;
  const owner = binding && selectedActionOrigin(binding.frame);
  if (!source || measure?.unit !== "mL" || !owner || !binding || binding.administration ||
      owner.polarity || owner.modality || owner.predicate.lemma !== "swish" ||
      !owner.args.some(argument => argument === binding.argument)) return;
  const plan = orderedRightOperands(adjacent, context, "port");
  let local = source;
  // The original lexical preparation may cover the Clock as an
  // Action Time without selecting an executable schedule. Complete the
  // actual Amount and timing daughter first, then demand the same clock
  // through each original physical-part/terminal equation.
  if (owner.args.length !== 1 || starts[source.span.end]?.some(({ sign }) => sign?.type === "schedule-sign")) {
    const nominalHead = sole(starts[0], sign => sign.type === "instruction-sign" &&
      !sign.synsem.head.dose && !sign.synsem.head.schedule &&
      sign.synsem.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(sign.synsem.valence.instructionActions[0]) === owner);
    const amount = nominalHead && sole(starts[nominalHead.span.end], sign => {
      const span = binding.argument.span;
      return sign.type === "dose-sign" && !!span && sign.synsem.head.dose?.unit === measure.unit &&
        sign.tokens[0].sourceStart === span.start && sign.tokens[sign.tokens.length - 1].sourceEnd === span.end;
    });
    const measured = amount && plan.combine(nominalHead!, amount);
    if (!amount || !measured || measured.synsem.head.dose?.actionBinding?.argument !== binding.argument) return;
    const timing = sole(starts[measured.span.end], sign => {
      const { head, valence, cont } = sign.synsem, schedule = head.schedule, temporal = valence.temporal;
      if (sign.type !== "schedule-sign" || !schedule || !temporal || schedule.duration ||
          schedule.when?.length || schedule.dayOfWeek?.length || schedule.eventAlternatives?.length ||
          schedule.timingReference || cont.coordinationMarker || valence.prn || valence.instructionCondition ||
          schedule.sourceRanges?.length !== 1 || schedule.sourceRanges[0].start !== sign.tokens[0].sourceStart ||
          schedule.sourceRanges[0].end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return false;
      if (owner.args.length === 1) return !schedule.timeOfDay?.length &&
        !!temporal.independentCadence && !!schedule.frequency && !!schedule.periodUnit;
      if (owner.args.length !== 2 || schedule.frequency || schedule.timeOfDay?.length !== 1 ||
          temporal.clocks?.length !== 1 || temporal.clocks[0].arguments?.length !== 1) return false;
      const authored = owner.args[0] === binding.argument ? owner.args[1] : owner.args[0];
      return authored.role === AdviceArgumentRole.Time && !!authored.span &&
        equalStructuredValues(authored.span, temporal.clocks[0].arguments[0].span);
    });
    const scheduled = timing && plan.combine(measured, timing);
    if (!timing || !scheduled || !ownsPreparedTiming(timing, scheduled.synsem) ||
        scheduled.synsem.head.dose?.actionBinding?.argument !== binding.argument) return;
    local = scheduled;
  } else if (source.synsem.head.schedule) return;
  const retainedSchedule = local.synsem.head.schedule;
  let witnessedRetention = false;
  while (local.span.end < context.limit) {
    const edge = sole(starts[local.span.end], sign => {
      const link = utteranceLink(sign);
      return sign.type === "connector-sign" && !!link && !link.implicit && !link.condition &&
        (link.kind === "sequence" || link.kind === "coordination");
    });
    if (!edge) return;
    const step = sole(starts[edge.span.end], sign => {
      const { head, valence, cont, nonlocal } = sign.synsem;
      const action = valence.instructionActions?.[0];
      return sign.type === "instruction-sign" && valence.instructionActions?.length === 1 &&
        !!action && (selectedRinseRetention(action) || terminalRinseAction(action)) &&
        action.span.start === sign.tokens[0].sourceStart &&
        action.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
        sign.consumedTokenIndices.length === sign.span.end - sign.span.start &&
        !sign.warnings?.length && !head.dose && !head.method && !head.schedule &&
        !cont.guard && !valence.prn && !valence.instructionCondition &&
        !nonlocal?.scopeRequirements?.length && selectedDirectiveClosure(sign).closed;
    });
    const action = step?.synsem.valence.instructionActions?.[0], terminal = action && terminalRinseAction(action);
    // Plain Swish → terminal disposition already has a richer original
    // Method/Route receiver. This source witnesses a physical bridge only.
    if (!step || !action || terminal && !witnessedRetention) return;
    const marked = plan.combine(edge, step), next = marked && plan.combine(local, marked);
    const technique = next?.synsem.cont.administrationTechnique;
    const actual = next?.synsem.head.dose?.actionBinding;
    if (!next || !technique || actual?.argument !== binding.argument ||
        !equalStructuredValues(next.synsem.head.schedule, retainedSchedule) ||
        selectedActionOrigin(technique.head) !== owner ||
        next.synsem.valence.instructionActions?.length !== local.synsem.valence.instructionActions!.length + 1) return;
    if (terminal) {
      if (technique.kind !== "swish-spit" && technique.kind !== "swish-swallow" ||
          selectedActionOrigin(technique.complement) !== selectedActionOrigin(action)) return;
      if (next.span.end === context.limit) return next;
      const final = sole(starts[next.span.end], sign => terminalDelimiter(sign) && sign.span.end === context.limit);
      return final && orderedRightOperands(utterance, context, "port").combine(next, final);
    }
    if (technique.kind !== "oral-rinse-pending") return;
    witnessedRetention = true;
    local = next;
  }
}

/** Closed actions expose only their real sequence links. Resolve all
 * local valence before connecting the independently authored steps. */
export function procedureSequenceDomains(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance?: HpsgPhraseRule<HpsgClauseContext>, native = false) {
  const { tokens, limit } = context, steps: Step[] = [];
  if (native && utterance) {
    const duration = scheduledProcedureRoot(context, starts, adjacent, utterance);
    if (duration) return duration;
    const technique = selectedMeasuredRinseTechnique(context, starts, adjacent, utterance);
    if (technique) return technique;
  }
  if (native && utterance && (context.clinicalCache.explicitConjunction || context.clinicalCache.supportActivities?.size ||
      starts[0]?.some(({ sign }) => {
        const frame = sign?.synsem.valence.instructionActions?.[0], site = frame?.args[0];
        return sign?.synsem.head.method?.procedureHead && frame && site?.role === AdviceArgumentRole.Site &&
          site.span && site.span.end < frame.span.end;
      }))) {
    const product = closedCoordinatedProcedures(context, starts, adjacent, utterance);
    if (product) return product;
  }
  let mixedMethods = false, timed = false, localModifiers = false;
  let markedAction: AdviceFrame | undefined;
  let trailing: HpsgSign | undefined;
  for (let start = 0; start < limit;) {
    let origin: AdviceFrame | undefined, extent = 0;
    for (const { sign } of starts[start] ?? []) {
      const a = sign?.synsem.valence.instructionActions;
      if (!sign || a?.length !== 1 || a[0].span.start !== tokens[start].sourceStart ||
          a[0].modality || a[0].polarity || a[0].force !== AdviceForce.Sequence) return;
      const owner = selectedActionOrigin(a[0]);
      if (!a[0].args.length) {
        if (owner.args.length || !origin && !frameActionDefinition(owner, context.options)?.procedural) return;
        localModifiers = true;
      }
      if (origin && (origin !== owner || extent !== a[0].span.end)) return;
      const method = sign.synsem.head.method;
      if (method && !method.procedureHead && method.headClass === "administration") mixedMethods = true;
      origin = owner;
      extent = a[0].span.end;
    }
    if (!origin || markedAction && markedAction !== origin) return;
    markedAction = undefined;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < extent) end++;
    if (tokens[end - 1].sourceEnd !== extent) return;
    let cadence: HpsgSign | undefined;
    if (utterance && origin.predicate.semanticClass === "administration" && origin.args.length === 1 &&
        (origin.args[0].role === AdviceArgumentRole.Object || origin.args[0].role === AdviceArgumentRole.Amount)) {
      for (const { sign } of starts[end] ?? []) {
        if (!sign || !sign.synsem.valence.temporal?.independentCadence ||
            sign.span.end !== limit && !starts[sign.span.end]?.some(d => d.sign && utteranceLink(d.sign))) continue;
        const ranges = sign.synsem.head.schedule?.sourceRanges;
        if (cadence || ranges?.length !== 1 || ranges[0].start !== tokens[end].sourceStart ||
            ranges[0].end !== tokens[sign.span.end - 1].sourceEnd) return;
        cadence = sign;
      }
    }
    if (steps.length && !!cadence !== timed) return;
    if (cadence) { timed = true; end = cadence.span.end; }
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > end || sign.synsem.cont.instructionRelationMarkers?.length) return;
      if (timed) {
        const v = sign.synsem.valence;
        if (v.instructionCondition || v.prn || v.instructionReferences?.length || sign.synsem.cont.guard ||
            sign.synsem.nonlocal?.scopeRequirements?.length || sign.warnings?.length ||
            v.instructionActions?.some(a => selectedActionOrigin(a) !== origin)) return;
        continue;
      }
      if (!independent(sign, origin)) return;
      if (i !== start && sign.type === "site-sign" && sign.synsem.head.route) {
        const local = sign.synsem.valence.site;
        if (!local?.range || !origin.args.some(arg => arg.role === AdviceArgumentRole.Site &&
            arg.span && arg.span.start <= local.range!.start && arg.span.end === local.range!.end &&
            arg.coding?.code === local.coding?.code && arg.coding?.system === local.coding?.system)) return;
      }
      if (i !== start && sign.synsem.valence.instructionActions?.length) {
        // A Manner can expose its own Action again. Require both
        // the exact selected argument and its overt instruction.
        const v = sign.synsem.valence, m = v.instructionManners?.[0];
        if (!m || v.instructionManners?.length !== 1 || v.instructionActions?.length !== 1 ||
            selectedActionOrigin(v.instructionActions[0]) !== origin || selectedActionOrigin(m.frame) !== origin ||
            origin.args[0] !== m.argument || !v.instructions || v.instructions.indexOf(m.instruction) < 0) return;
        localModifiers = true;
      }
    }
    // A marker and its following instruction can form a lexical
    // constituent too. That view must still point to the next actual
    // Action. Keep its explicit link, including attached punctuation.
    let marker: HpsgSign | undefined, eventLink: "coordination" | "alternative" | undefined;
    const scopedLink = !!utterance && native && !!localTime(origin);
    if (end < limit) {
      for (const { sign } of starts[end] ?? []) {
        if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
        if (sign.type === "instruction-sign" && sign.synsem.valence.instructionActions?.length === 1) {
          if (markedAction || sign.synsem.valence.instructionCondition || sign.synsem.valence.prn ||
              sign.synsem.head.dose || sign.synsem.head.schedule || sign.synsem.cont.guard) return;
          markedAction = selectedActionOrigin(sign.synsem.valence.instructionActions[0]);
          continue;
        }
        if ((timed || scopedLink) && sign.type === "event-coordinator-sign") {
          const syntax = sign.synsem.cont.eventSyntax;
          if (sign.span.end !== end + 1 || syntax?.kind !== "connector") return;
          const relation = coordinationConnectorKind(syntax.connector);
          if (relation === "conjunction") eventLink = "coordination";
          else if (relation === "disjunction") eventLink = "alternative";
          else if (!timed) return;
          continue;
        }
        const link = utteranceLink(sign);
        const explicit = scopedLink && link && !link.implicit &&
          (link.kind === "coordination" || link.kind === "alternative") && sign.type === "connector-sign";
        if (!link || link.condition || !timed && !explicit &&
            (!sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.coordinationMarker &&
              !implicitCoordinationDelimiter(sign))) return;
        if (marker) {
          if (!explicit || !equalStructuredValues(utteranceLink(marker), link)) return;
          continue;
        }
        marker = sign;
      }
      if (!marker || scopedLink && eventLink && utteranceLink(marker)?.kind !== eventLink) return;
      for (let i = end + 1; i < marker.span.end; i++) for (const { sign } of starts[i] ?? [])
        if (!sign || sign.span.end !== marker.span.end || utteranceLink(sign)?.kind !== utteranceLink(marker)?.kind) return;
      if (markedAction && markedAction.span.start !== tokens[marker.span.end]?.sourceStart) return;
      if (marker.span.end === limit) trailing = marker;
    }
    steps.push({ start, end, origin, cadence, link: trailing ? undefined : marker });
    start = marker?.span.end ?? end;
  }
  if (steps.length < 2 || timed && trailing && !terminalDelimiter(trailing)) return;

  const domain = new Int32Array(limit), ends = new Uint8Array(limit + 1);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    domain.fill(step.end, step.start, step.end);
    ends[step.end] = 1;
    if (step.link) ends[step.link.span.end] = 1;
  }
  ends[limit] = 1;
  const reduce: typeof joinIndependentOperands = (members, attach) =>
    joinLinkedOperands(members, i => {
      const marker = steps[i].link, link = marker && utteranceLink(marker);
      return link?.kind === "independent" ? undefined : link?.kind;
    }, attach);
  const independentBoundaries = !!utterance && steps.every(step =>
    !step.link || step.link.synsem.cont.instructionRelationMarkers?.[0]?.implicit === true);
  // With an uncomplemented procedure or a Manner, only one signed
  // Site can fill the shared administration slot. Other complements
  // and explicit links can introduce independent scope decisions.
  if (localModifiers) {
    if (!independentBoundaries || timed || mixedMethods || trailing && !terminalDelimiter(trailing)) return;
    let hasArgument = false, site = false;
    for (let i = 0; i < steps.length; i++) {
      const { args } = steps[i].origin;
      if (!args.length) continue;
      if (args.length !== 1 || args[0].relation) return;
      hasArgument = true;
      if (args[0].role === AdviceArgumentRole.Manner) continue;
      if (args[0].role !== AdviceArgumentRole.Site || site) return;
      site = true;
    }
    if (!hasArgument) return;
  }
  const admission = { separated: true };
  // Once a projected Time has been chosen, validate that exact source
  // and owner again on the mother before accepting the product.
  const projected = steps.some(step => localTime(step.origin));
  let entireChoice = steps.length >= 2;
  for (let i = 0; entireChoice && i + 1 < steps.length; i++) {
    const marker = steps[i].link;
    entireChoice = !!marker && utteranceLink(marker)?.kind === "alternative";
  }
  const independentlyProjected = !!utterance && !localModifiers &&
    (!trailing || terminalDelimiter(trailing)) && steps.every(step => {
      const link = step.link && utteranceLink(step.link);
      return !!localTime(step.origin) && (!step.link || link && !link.condition &&
        (link.kind === "sequence" || link.kind === "independent" || link.kind === "coordination" ||
          entireChoice && link.kind === "alternative"));
    });
  // All candidate rows were checked inside their actual Action interval.
  // A local nominal argument has no remaining external selector. Complete
  // these source-local cells before considering their common ordered link;
  // a target, reference or scope with another owner must stay open.
  const ownedLocalArguments = native && !!utterance && !timed && !projected && !localModifiers && !mixedMethods &&
    (!trailing || terminalDelimiter(trailing)) && steps.every(({ start, end, origin, link }) => {
      if (link && (link.synsem.cont.coordinationMarker || link.synsem.cont.instructionRelationMarkers?.length !== 1 ||
          link.synsem.cont.instructionRelationMarkers[0].kind !== AdviceRelation.Then)) return false;
      const arg = origin.args.length === 1 ? origin.args[0] : undefined;
      return !!arg?.span && !arg.relation && !arg.quantity && !!arg.coding?.code &&
        (arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Container) &&
        origin.span.start === tokens[start].sourceStart && origin.span.end === tokens[end - 1].sourceEnd &&
        origin.span.start <= arg.span.start && arg.span.end === origin.span.end &&
        !!frameActionDefinition(origin, context.options)?.procedural;
    });
  const daughters = projected || localModifiers ? new WeakMap<HpsgSign, { left: HpsgSign; right: HpsgSign }>() : undefined;
  let selectedSteps: HpsgSign[] | undefined;
  let certifiedCourse: HpsgSign | undefined;
  let certifiedLocalMethods: readonly HpsgSign[] | undefined;
  const domains = {
    retainDaughters: daughters ? (sign: HpsgSign, left: HpsgSign, right: HpsgSign) => {
      if (admission.separated && (sign.synsem.head.schedule || sign.synsem.cont.eventSelections?.length ||
          localModifiers && (sign.synsem.valence.instructionManners?.length || sign.synsem.valence.site?.nominalRange)))
        daughters.set(sign, { left, right });
    } : undefined,
    admitsStaged: timed || independentlyProjected ? (start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]) => {
      observe?.(() => admission.separated, admission, "separated");
      return !admission.separated || end <= domain[start];
    } : undefined,
    completeProduct(inventory: Inventory, unique: (signs: HpsgSign[]) => HpsgSign | undefined) {
      const previous = admission.separated;
      admission.separated = false;
      // Publish the original scope field before any nested selection.
      context.writeLiveProperty?.(admission, "separated", previous, false);
      const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
      const combineUtterance = utterance && orderedRightOperands(utterance, context, "ordinal").combine;
      if (timed && utterance) {
        certifiedCourse = completeClosedNativeProduct(steps, inventory, (sign, step) =>
          independentlyTimedAction(sign) && selectedActionOrigin(sign.synsem.valence.instructionActions![0]) === step.origin &&
          equalStructuredValues(sign.synsem.head.schedule, step.cadence!.synsem.head.schedule),
          unique, (a, b) => combineUtterance!(a, b), reduce);
        if (certifiedCourse && trailing) certifiedCourse = combineUtterance!(certifiedCourse, trailing);
        return certifiedCourse;
      }
      const terminals: HpsgSign[] = [], administered: HpsgSign[] = [];
      let needsNativeCarrier = false, siteOwner = -1;
      let carrier: HpsgSign | undefined, position = -1, loss = Infinity, extra = Infinity, routed = false;
      const localView = (sem: HpsgSynsem): HpsgSynsem => ({
        ...sem, valence: { ...sem.valence, site: undefined },
        nonlocal: emptyNonlocal(sem) ? undefined : sem.nonlocal
      });
      let closedTail = false;
      for (const step of steps) {
        const alternatives: HpsgSign[] = [], carrierViews: HpsgSign[] = [];
        for (const { sign } of inventory[step.start] ?? []) {
          if (!sign || sign.span.end !== step.end || !independent(sign, step.origin) ||
              sign.consumedTokenIndices.length !== step.end - step.start || !selectedDirectiveClosure(sign).closed ||
              sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.instructionRelations?.length) continue;
          const frames = sign.synsem.valence.instructionActions;
          if (frames?.length !== 1 || selectedActionOrigin(frames[0]) !== step.origin) continue;
          (sign.synsem.head.method ? carrierViews : alternatives).push(sign);
        }
        const time = localTime(step.origin);
        // The terminal delimiter can be selected on the last marked
        // constituent even when a combined schedule cannot take it.
        if (time && trailing && step.end === trailing.span.start) {
          const link = steps[terminals.length - 1].link!;
          let winner: HpsgSign | undefined;
          for (const local of [...carrierViews, ...alternatives]) {
            const marked = combineAdjacent(link, local);
            const complete = marked && combineAdjacent(marked, trailing);
            if (!complete) continue;
            if (winner) return;
            winner = complete;
          }
          if (!winner) return;
          terminals.push(winner);
          closedTail = true;
          continue;
        }
        if (time) {
          if (!carrierViews.length && independentlyProjected && time.span) {
            const object = step.origin.args[0].span!;
            for (const { sign: head } of inventory[step.start] ?? []) {
              const action = head?.synsem.valence.instructionActions?.[0];
              if (!head?.synsem.head.method || !action || selectedActionOrigin(action) !== step.origin ||
                  head.tokens[head.tokens.length - 1].sourceEnd !== object.end) continue;
              for (const { sign: local } of inventory[head.span.end] ?? []) {
                const event = local?.synsem.cont.eventSelections?.[0];
                if (!local || local.span.end !== step.end || !event || event.owner ||
                    event.source.start < object.end || event.source.end !== time.span.end) continue;
                const selected = combineAdjacent(head, local);
                if (selected && selectedDirectiveClosure(selected).closed) carrierViews.push(selected);
              }
            }
          }
          const selected = unique(carrierViews);
          const sem = selected?.synsem, clock = sem?.valence.temporal?.clocks?.[0];
          const events = sem?.cont.eventSelections;
          if (!selected || !sem || sem.head.method?.headClass !== "procedure" ||
              !equalStructuredValues(sem.head.method.sourceRange, intrinsicActionDirective(step.origin)?.head)) return;
          // Clock and Event sources outrank a verbatim instruction
          // with the same Action. A second reading can still own the
          // same clock while leaving the Method slot to another head.
          if (events?.length) {
            const event = events[0];
            if (events.length !== 1 || !event.owner || selectedActionOrigin(event.owner) !== step.origin ||
                event.source.start < step.origin.args[0].span!.end || event.source.end !== step.origin.span.end ||
                event.representation !== "instruction" || sem.head.schedule || clock) return;
            terminals.push(selected);
            continue;
          }
          if (clock) {
            if (!clock.owner || selectedActionOrigin(clock.owner) !== step.origin ||
                clock.selectedScope !== "procedure" || clock.arguments?.length !== 1 ||
                !equalStructuredValues(clock.arguments[0], time) ||
                !equalStructuredValues(sem.head.schedule?.sourceRanges?.[0], clock.sourceRange) ||
                !equalStructuredValues(sem.head.schedule?.timeOfDay, clock.values) ||
                sem.head.schedule?.attachmentClass !== "procedure") return;
            for (const other of alternatives) {
              if (!equalStructuredValues(other.synsem.valence.instructionActions, sem.valence.instructionActions) ||
                  other.synsem.head.schedule && !equalStructuredValues(other.synsem.head.schedule, sem.head.schedule)) return;
            }
            const scoped = alternatives.filter(t => !!t.synsem.head.schedule);
            if (!scoped.length) {
              terminals.push(selected);
              continue;
            }
            alternatives.length = 0;
            alternatives.push(...scoped);
          } else {
            const anchor = sem.valence.temporal?.eventAnchors;
            if (sem.head.schedule || anchor?.length !== 1 || !anchor[0].owner ||
                selectedActionOrigin(anchor[0].owner) !== step.origin) return;
          }
        }
        const manner = localModifiers && step.origin.args[0]?.role === AdviceArgumentRole.Manner;
        // The lexical whole has the same argument but omits its overt
        // instruction. Keep the local proof that selected both daughters.
        let witness = unique(manner ? alternatives.filter(s =>
          s.synsem.valence.instructionManners?.[0]?.argument === step.origin.args[0]) : alternatives);
        if (manner && (!witness || alternatives.some(s => s.warnings?.length ||
            !equalStructuredValues(s.synsem.valence.instructionActions, witness!.synsem.valence.instructionActions) ||
            s.score > witness!.score))) return;
        if (!witness) {
          // A duplicate lexical view can already carry the same complete
          // Action without exposing its selected local Site in SYNSEM.
          // Keep the actual Site carrier, but never invent a new one.
          const signed = alternatives.filter(sign => !!sign.synsem.valence.site);
          const typed = unique(signed);
          if (!typed || !typed.synsem.valence.site?.actionOwner) return;
          const sem = typed.synsem;
          const local = sem.valence.site;
          const frame = sem.valence.instructionActions![0];
          const range = local!.range;
          if (!range || local!.treatmentLocus || local!.administrationOwner || local!.coordination ||
              local!.destination || local!.restrictions?.length || local!.actionOwner !== frame) return;
          const carried = frame.args.some(a => ownsProcedureSite(a, local!));
          if (!carried) return;
          const projected = localView(sem);
          for (const option of alternatives) {
            if (option === typed) continue;
            if (option.synsem.valence.site || option.warnings?.length) return;
            if (equalSynsemMeaning(localView(option.synsem), projected)) continue;
            if (!independentBoundaries ||
                !equalSynsemMeaning(procedureEventView(option.synsem), procedureEventView(sem))) return;
            needsNativeCarrier = true;
          }
          if (!frame.args.some(a => equalStructuredValues(a.span, local?.range) && ownsProcedureSite(a, local!))) {
            if (!independentBoundaries) return;
            needsNativeCarrier = true;
          }
          witness = typed;
        }
        const selected = witness.synsem.valence.instructionActions![0];
        // A procedural Method carrier cannot supply Time/Amount here. It
        // can be dropped only if the same native Action and all authored
        // arguments are retained by the complete methodless constituent.
        for (const view of carrierViews) {
          const frame = view.synsem.valence.instructionActions![0];
          if (frame.span.end !== selected.span.end ||
              !equalStructuredValues(frame.predicate, selected.predicate) ||
              !equalStructuredValues(frame.args, selected.args)) return;
          if (view.synsem.cont.eventSelections?.length) {
            if (!independentBoundaries ||
                !equalStructuredValues(view.synsem.cont.eventSelections, witness.synsem.cont.eventSelections)) return;
            needsNativeCarrier = true;
          }
        }
        const view = independentBoundaries ? unique(carrierViews) : undefined;
        const carrierSite = view?.synsem.valence.site;
        if (view?.synsem.head.method?.headClass === "administration" &&
            view.synsem.head.method.procedureHead && carrierSite?.range &&
            !carrierSite.administrationOwner && !carrierSite.treatmentLocus && !carrierSite.coordination &&
            !carrierSite.destination && !carrierSite.restrictions?.length &&
            (!carrierSite.actionOwner || selectedActionOrigin(carrierSite.actionOwner) === step.origin) &&
            selected.args.some(arg => ownsProcedureSite(arg, carrierSite))) administered.push(view);
        if (localModifiers) {
          if (!terminals.length && !selected.args.length && view?.synsem.head.method?.headClass === "administration" &&
              view.synsem.head.method.procedureHead && selectedActionOwnsMethod(selected, view.synsem.head.method) &&
              view.score > witness.score) {
            // A bare opening Method can still be the primary head if
            // no later explicit complement needs that slot.
            carrier = view;
            position = 0;
          }
          if (selected.args[0]?.role === AdviceArgumentRole.Site && carrierViews.length) {
            siteOwner = terminals.length;
            if (!view || administered[0] !== view || !carrierSite?.actionOwner) return;
            witness = view;
          } else if (manner && carrierViews.length) {
            if (!view || view.synsem.head.method?.headClass !== "procedure" ||
                !selectedActionOwnsMethod(selected, view.synsem.head.method) ||
                view.synsem.valence.instructionManners?.[0]?.argument !== step.origin.args[0] ||
                view.score <= witness.score) return;
            witness = view;
          }
        }
        // Every optional Method spends one instruction to fill shared
        // Method and possibly Route slots. Keep the best single delta
        // for slots that are still free after all required carriers.
        if (mixedMethods && carrierViews.length) {
          if (carrierViews.length !== 1 || !time && selected.args.length !== 1 ||
              selected.args[0].role !== AdviceArgumentRole.Object || selected.args[0].relation) return;
          const option = carrierViews[0], method = option.synsem.head.method!;
          if (method.headClass !== "procedure" || witness.synsem.valence.instructions?.length !== 1 ||
              option.synsem.valence.instructions || option.synsem.valence.site || witness.synsem.valence.site ||
              !method.sourceRange || !equalStructuredValues(method.sourceRange, intrinsicActionDirective(selected)?.head)) return;
          const penalty = witness.score - option.score, delta = option.evidence.length - witness.evidence.length;
          const route = !!option.synsem.head.route;
          // The agenda visits a ready left daughter before a marked
          // right one. A pending prefix (or a left marker deduction)
          // is later than the right daughter. Preserve that tie order.
          const readyLeft = terminals.length === 1 && localTime(steps[0].origin);
          const preferRight = !readyLeft;
          const cheaper = penalty < loss || penalty === loss && (delta < extra || delta === extra && preferRight);
          if ((route || penalty < 0) && (route && !routed || route === routed && cheaper)) {
            carrier = option;
            position = terminals.length;
            loss = penalty;
            extra = delta;
            routed = route;
          }
        }
        const site = witness.synsem.valence.site;
        if (!site) { terminals.push(witness); continue; }
        const frame = witness.synsem.valence.instructionActions![0];
        if (!site.range || site.administrationOwner || site.treatmentLocus || site.coordination || site.restrictions?.length ||
            site.actionOwner && selectedActionOrigin(site.actionOwner) !== step.origin ||
            !frame.args.some(arg => ownsProcedureSite(arg, site) &&
              (independentBoundaries || equalStructuredValues(arg.span, site.range)))) return;
        terminals.push(witness);
      }
      // A proved local Method and its Event have no shared receiver at
      // the original closed boundary. Select the existing utterance
      // product, not every binary bracketing of each intervening interval.
      if (combineUtterance && independentlyProjected && !closedTail &&
          (!trailing || terminalDelimiter(trailing)) && terminals.every((sign, i) =>
            !!localTime(steps[i].origin) && !!closedLiteralActionObject(sign, context) &&
            sign.synsem.cont.eventSelections?.length === 1 &&
            sign.synsem.cont.eventSelections[0].owner === sign.synsem.valence.instructionActions?.[0])) {
        const selected = terminals.slice();
        const product = reduce(terminals, (left, i, right) => {
          const marked = combineUtterance(steps[i - 1].link!, right);
          return marked && combineUtterance(left, marked);
        });
        certifiedCourse = product && (trailing ? combineUtterance(product, trailing) : product);
        if (certifiedCourse) certifiedLocalMethods = selected;
        return certifiedCourse;
      }
      if (utterance && independentBoundaries && needsNativeCarrier && administered.length === steps.length) {
        const compound = joinIndependentOperands(administered, (left, i, right) => {
          const marked = combineUtterance!(steps[i - 1].link!, right);
          return marked && combineUtterance!(left, marked);
        });
        if (!compound) return;
        certifiedCourse = trailing ? combineUtterance!(compound, trailing) : compound;
        return certifiedCourse;
      }
      // Shadow equality only licenses the proved independent carrier
      // interface. It is not a new merge rule for dependent procedures.
      if (needsNativeCarrier && siteOwner < 0) return;
      if (carrier && !terminals.some(t => routed ? t.synsem.head.route : t.synsem.head.method)) terminals[position] = carrier;
      if (projected || localModifiers) selectedSteps = terminals.slice();
      const last = terminals.length - 1;
      const nominal = siteOwner >= 0 && terminals[siteOwner].synsem.valence.site?.nominalRange;
      // An article widens the selected Site beyond its anatomical
      // nucleus. Close that constituent before attaching the head.
      if (nominal) {
        const link = steps[siteOwner].link ?? trailing;
        if (link) {
          const pair = daughters?.get(terminals[siteOwner]);
          const object = pair && combineAdjacent(pair.right, link);
          const head = pair && object && combineAdjacent(pair.left, object);
          if (!head) return;
          terminals[siteOwner] = head;
          if (link === trailing) closedTail = true;
        }
      }
      // A selected clock can prevent its left neighbor taking a marker.
      // Apply that marker to the winning head before its own temporal
      // daughter. No alternative pairing or lexical search is needed.
      let ownsTime = false;
      for (let i = 1; i < terminals.length; i++) {
        const previous = terminals[i - 1].synsem;
        if (previous.head.schedule || previous.cont.eventSelections?.length) ownsTime = true;
        const link = steps[i - 1].link!;
        // After a primary Site, mark the next Action on its own head.
        // A preceding Manner can also finish after the right head has
        // taken the marker. The article case consumed that link above.
        if (nominal && i === siteOwner + 1) continue;
        const rightManner = localModifiers && terminals[i].synsem.valence.instructionManners?.length &&
          (previous.valence.instructionManners?.length || previous.head.method?.headClass === "administration");
        if (!ownsTime && !rightManner && (siteOwner < 0 || i <= siteOwner) || closedTail && i === last) continue;
        if (!link.synsem.cont.instructionRelationMarkers?.[0]?.implicit && !(inventory[link.span.start] ?? []).some(d => d.sign?.type === "instruction-sign")) continue;
        const local = terminals[i], sem = local.synsem;
        const pair = daughters?.get(local);
        let marked: HpsgSign | undefined;
        if (pair) {
          const onset = combineAdjacent(link, pair.left);
          marked = onset && combineAdjacent(onset, pair.right);
        } else marked = combineAdjacent(link, local);
        if (!marked || !equalStructuredValues(marked.synsem.head.schedule, sem.head.schedule) ||
            !equalStructuredValues(marked.synsem.cont.eventSelections, sem.cont.eventSelections) ||
            !equalStructuredValues(marked.synsem.valence.instructionActions, sem.valence.instructionActions)) return;
        terminals[i] = marked;
      }
      const terminalSite = !nominal && siteOwner >= 0 && trailing;
      if (!terminalSite && localModifiers && trailing && !closedTail && (siteOwner >= 0 ||
          terminals[last].synsem.valence.instructionManners?.length && terminals[0].synsem.head.method?.headClass !== "procedure")) {
        const closed = combineAdjacent(terminals[last], trailing);
        if (!closed) return;
        terminals[last] = closed;
        closedTail = true;
      }
      // Keep the terminal delimiter outside a Site-bearing procedure.
      // Closing a single step as an Utterance would hide its administration
      // Method from the adjacent steps of that same procedure.
      const root = joinIndependentOperands(terminals, (left, i, right) => {
        if (left.span.end === right.span.start) return combineAdjacent(left, right);
        const marked = combineAdjacent(left, steps[i - 1].link!);
        return marked && combineAdjacent(marked, right);
      });
      if (!root) return;
      if (terminalSite) return combineUtterance!(root, terminalSite);
      return trailing && !closedTail ? combineAdjacent(root, trailing) : root;
    },
    admits(start: number, end: number): boolean {
      return end <= domain[start] || !admission.separated && (timed || !start && !!ends[end] || domain[start] === 0);
    },
    unrestricted(start: number, end: number): boolean { return end <= domain[start]; },
    owns(sign: HpsgSign): boolean {
      const course = sign.synsem.cont.utterance;
      if (timed && (!course || sign !== certifiedCourse)) return false;
      if (course && sign === certifiedCourse) {
        if (course.pending || course.members.length !== steps.length || course.links.length !== steps.length - 1) return false;
        const choiceGroup = certifiedLocalMethods && entireChoice ? course.members[0].choice?.groupId : undefined;
        if (certifiedLocalMethods && entireChoice && !choiceGroup) return false;
        const choiceBranches = choiceGroup ? new Set<string>() : undefined;
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i], member = course.members[i], actions = member.synsem.valence.instructionActions;
          if (certifiedLocalMethods) {
            const source = certifiedLocalMethods[i];
            if (member.authored === false || member.allowance || actions?.length !== 1 ||
                selectedActionOrigin(actions[0]) !== step.origin || !equalSynsemMeaning(member.synsem, source.synsem) ||
                !choiceBranches && member.choice) return false;
            if (choiceBranches) {
              const choice = member.choice;
              if (!choice || choice.groupId !== choiceGroup || !choice.branchId || choiceBranches.has(choice.branchId)) return false;
              choiceBranches.add(choice.branchId);
            }
            if (i) {
              const link = course.links[i - 1], marker = utteranceLink(steps[i - 1].link!)!;
              if (link.kind !== marker.kind || link.from !== i - 1 || link.to !== i || link.condition ||
                  !equalStructuredValues(link.sourceRange, marker.sourceRange)) return false;
            }
            continue;
          }
          if (timed) {
            if (member.authored === false || member.allowance || actions?.length !== 1 ||
                selectedActionOrigin(actions[0]) !== step.origin ||
                !equalStructuredValues(member.synsem.head.schedule, step.cadence!.synsem.head.schedule)) return false;
            if (i) {
              const link = course.links[i - 1], marker = utteranceLink(steps[i - 1].link!)!;
              if (link.kind !== marker.kind || link.from !== i - 1 || link.to !== i || link.condition ||
                  !equalStructuredValues(link.sourceRange, marker.sourceRange)) return false;
            }
            continue;
          }
          if (member.authored === false || member.choice || member.allowance || actions?.length !== 1 ||
              selectedActionOrigin(actions[0]) !== step.origin || actions[0].span.end !== tokens[step.end - 1].sourceEnd ||
              !member.synsem.head.method?.procedureHead || !member.synsem.valence.site) return false;
          if (!i) continue;
          const relation = course.links[i - 1], marker = steps[i - 1].link!.synsem.cont.instructionRelationMarkers![0];
          if (relation.kind !== (marker.implicit ? "independent" : "sequence") || !relation.phaseBoundary ||
              relation.from !== i - 1 || relation.to !== i || relation.implicit !== marker.implicit ||
              relation.condition || relation.recipientDomain || !equalStructuredValues(relation.sourceRange, marker.sourceRange)) return false;
        }
        return true;
      }
      const a = sign.synsem.valence.instructionActions, edges = sign.synsem.cont.instructionRelations;
      if (a?.length !== steps.length || edges?.length !== steps.length - 1 ||
          sign.synsem.head.dose || sign.synsem.valence.prn) return false;
      const schedule = sign.synsem.head.schedule, clocks = sign.synsem.valence.temporal?.clocks;
      const events = sign.synsem.cont.eventSelections;
      let at = 0, eventIndex = 0;
      for (let i = 0; i < steps.length; i++) {
        if (selectedActionOrigin(a[i]) !== steps[i].origin || a[i].span.end !== tokens[steps[i].end - 1].sourceEnd) return false;
        const source = selectedSteps?.[i].synsem;
        if (localModifiers && source) {
          const selected = source.valence.instructionActions![0];
          if (!equalStructuredValues(a[i].args, selected.args)) return false;
          if (source.head.method?.headClass === "administration") {
            if (!sign.synsem.head.method || !selectedActionOwnsMethod(a[i], sign.synsem.head.method)) return false;
            const site = sign.synsem.valence.site;
            if (source.valence.site && (!site?.actionOwner || selectedActionOrigin(site.actionOwner) !== steps[i].origin ||
                !ownsProcedureSite(selected.args[0], site))) return false;
          }
        }
        if (source?.head.schedule) {
          const clock = clocks?.[at], expected = source.valence.temporal?.clocks?.[0];
          if (!clock?.owner || !expected || selectedActionOrigin(clock.owner) !== steps[i].origin ||
              clock.selectedScope !== "procedure" || !equalStructuredValues(clock.arguments, expected.arguments) ||
              !equalStructuredValues(clock.values, expected.values) ||
              !equalStructuredValues(schedule?.sourceRanges?.[at], expected.sourceRange)) return false;
          at++;
        }
        for (const expected of source?.cont.eventSelections ?? []) {
          const event = events?.[eventIndex++];
          if (!event?.owner || selectedActionOrigin(event.owner) !== steps[i].origin ||
              event.representation !== expected.representation || !equalStructuredValues(event.source, expected.source)) return false;
        }
        if (!i) continue;
        const edge = edges[i - 1], anchor = steps[i - 1].link!.synsem.cont.instructionRelationMarkers![0];
        if (edge.implicit !== anchor.implicit || edge.kind !== AdviceRelation.Then || edge.sourceRange !== anchor.sourceRange ||
            edge.from.action !== a[i - 1] || edge.to.action !== a[i]) return false;
      }
      if (selectedSteps && (at !== (clocks?.length ?? 0) || eventIndex !== (events?.length ?? 0))) return false;
      return at ? at === schedule?.sourceRanges?.length &&
        schedule.attachmentClass === "procedure" : !schedule;
    }
  };
  // If the original local Action and Event closure is already proved
  // from lexical incidences, do not prepare a second global chart for
  // those same independent cells. The native chart reuses this product.
  if (ownedLocalArguments || native && localModifiers) {
    const inventory = starts.slice();
    const combine = orderedRightOperands(adjacent, context, "ordinal").combine;
    let complete = true;
    for (const step of steps) {
      const source = starts[step.start]!, argument = step.origin.args[0];
      const row = source.slice();
      let available = false;
      for (const { sign } of source) {
        if (!sign || selectedActionOrigin(sign.synsem.valence.instructionActions![0]) !== step.origin) continue;
        if (sign.span.end === step.end) {
          if (selectedDirectiveClosure(sign).closed) available = true;
          continue;
        }
        let daughter: HpsgSign | undefined;
        for (const { sign: possible } of starts[sign.span.end] ?? []) {
          if (!possible || possible.span.end !== step.end) continue;
          const { site, nominalArgument } = possible.synsem.valence;
          const manner = possible.synsem.valence.instructionManners?.[0];
          if (!argument || !(site && ownsProcedureSite(argument, site) ||
              manner && manner.argument === argument && selectedActionOrigin(manner.frame) === step.origin || nominalArgument &&
              nominalArgument.role === argument.role && equalStructuredValues(nominalArgument.coding, argument.coding) &&
              equalStructuredValues(nominalArgument.span, argument.span))) continue;
          if (daughter) { daughter = undefined; break; }
          daughter = possible;
        }
        if (!daughter) continue;
        const result = combine(sign, daughter);
        if (!result || !independent(result, step.origin) || !selectedDirectiveClosure(result).closed ||
            result.synsem.valence.instructionActions?.length !== 1 ||
            selectedActionOrigin(result.synsem.valence.instructionActions[0]) !== step.origin ||
            !equalStructuredValues(result.synsem.valence.instructionActions[0].args, step.origin.args)) continue;
        domains.retainDaughters?.(result, sign, daughter);
        row.push({ sign: result });
        available = true;
      }
      if (!available) { complete = false; break; }
      inventory[step.start] = row;
    }
    if (complete) {
      const root = domains.completeProduct(inventory, uniqueIndependentMaximum);
      if (root && domains.owns(root)) {
        const course = root === certifiedCourse ? root.synsem.cont.utterance : undefined;
        const actions = root.synsem.valence.instructionActions;
        let own = true;
        for (let i = 0; i < steps.length; i++) {
          const original = steps[i].origin;
          const selected = course ? course.members[i].synsem.valence.instructionActions?.[0] : actions?.[i];
          if (!selected || selectedActionOrigin(selected) !== original ||
              !equalStructuredValues(selected.args, original.args)) {
            own = false;
            break;
          }
        }
        if (own) return root;
      }
      admission.separated = true;
      certifiedCourse = undefined;
      selectedSteps = undefined;
    }
  }
  if (independentlyProjected) {
    const product = domains.completeProduct(starts, uniqueIndependentMaximum);
    if (product && certifiedLocalMethods && domains.owns(product)) return product;
    // No proof was published. The normal native dependency domains are
    // unchanged, including their pending local source obligations.
    admission.separated = true;
    certifiedCourse = undefined;
    certifiedLocalMethods = undefined;
    selectedSteps = undefined;
  }
  return domains;
}

type PreparationBinding = NonNullable<NonNullable<HpsgSynsem["head"]["dose"]>["actionBinding"]>;
interface PreparedProcedureReceipt {
  start: number;
  end: number;
  preparer: AdviceFrame;
  consumer: AdviceFrame;
  binding: PreparationBinding;
  measured?: HpsgSign;
  instructionOnly?: boolean;
  extendedAmount?: HpsgSign;
  edge?: HpsgSign;
  route: HpsgSynsem["head"]["route"];
  times: HpsgSign[];
  need?: HpsgSign;
}

function ownsPreparedProcedure(sem: HpsgSynsem, receipt: PreparedProcedureReceipt): boolean {
  const {preparer, consumer, binding, route} = receipt;
  const actions = sem.valence.instructionActions, assigned = sem.head.dose?.actionBinding, actualRoute = sem.head.route;
  const retainsRoute = route ? !!actualRoute && actualRoute.code === route.code &&
    (equalStructuredValues(actualRoute.sourceRange, route.sourceRange) ||
      actualRoute.sourceRanges?.some(span => equalStructuredValues(span, route.sourceRange))) : !actualRoute;
  if (!assigned || actions?.length !== 2 || !retainsRoute ||
      selectedActionOrigin(actions[0]) !== preparer || selectedActionOrigin(actions[1]) !== consumer) return false;
  const measured = receipt.measured?.synsem.head.dose;
  if (measured || receipt.instructionOnly) {
    if (!receipt.edge) return false;
    const links = sem.cont.instructionRelations, relation = links?.[0];
    const marker = receipt.edge.synsem.cont.instructionRelationMarkers?.[0];
    // A unit extension still belongs to the preparer. Its relation
    // may point to the measured range instead of the Action itself.
    const from = relation?.from, extended = receipt.extendedAmount;
    const source = from?.action ? selectedActionOrigin(from.action) === preparer :
      extended && from?.administration && from.sourceRange?.start === extended.tokens[0].sourceStart &&
      from.sourceRange.end === extended.tokens[extended.tokens.length - 1].sourceEnd;
    if (marker ? links?.length !== 1 || !relation || relation.kind !== AdviceRelation.Then ||
        !equalStructuredValues(relation.sourceRange, marker.sourceRange) ||
        !source || !relation.to.action || selectedActionOrigin(relation.to.action) !== consumer :
        links?.length || receipt.edge.synsem.cont.coordinationMarker?.coordination !== "conjunction") return false;
    if (actions[0].args.indexOf(binding.argument) < 0 || assigned.administration) return false;
    if (!measured) {
      if (!marker?.implicit || !relation?.implicit || assigned.preparation !== binding.preparation ||
          selectedActionOrigin(assigned.frame) !== preparer || assigned.argument !== binding.argument ||
          actions[1].args.length) return false;
    } else if (assigned.preparation || selectedActionOrigin(assigned.frame) !== consumer ||
        assigned.argument !== measured.actionBinding!.argument || actions[1].args.indexOf(assigned.argument) < 0 ||
        sem.head.dose?.unit !== measured.unit || sem.head.dose?.value !== measured.value) return false;
  } else if (!assigned.administration || selectedActionOrigin(assigned.frame) !== preparer ||
      assigned.argument !== binding.argument || selectedActionOrigin(assigned.administration) !== consumer) return false;
  return !!(
    receipt.times.every(time => ownsPreparedTiming(time, sem) || ownsPreparationImmediacy(time, sem, actions[1])) &&
    ownsSealedIndication(receipt.need, sem));
}

/** An authored Immediate can be relative to the preparation rather than
 * a second recurrence. Require its actual selected recipient argument. */
function ownsPreparationImmediacy(time: HpsgSign, reading: HpsgSynsem, consumer?: AdviceFrame): boolean {
  const schedule = time.synsem.head.schedule;
  const source = schedule?.sourceRanges?.[0];
  if (schedule?.when?.length !== 1 || schedule.when[0] !== EventTiming.Immediate ||
      schedule.sourceRanges?.length !== 1 || !source) return false;
  return !!selectedPreparedUseImmediateArgument(reading.head.dose, consumer, source, false, reading.head.schedule);
}

function preparedTimeOperand(sign: HpsgSign): boolean {
  if (sign.type === "schedule-sign") return true;
  const syntax = sign.synsem.cont.eventSyntax;
  if (sign.type !== "event-complement-phrase" || syntax?.kind !== "phrase" ||
      syntax.selection.representation !== "schedule") return false;
  for (const daughter of syntax.selection.daughters)
    if (daughter.nominal.kind === "opaque") return false;
  return true;
}

function overtTimedConsumption(action: AdviceFrame): boolean {
  if (action.predicate.semanticClass !== "ingest" || !action.args.length) return false;
  for (const argument of action.args)
    if (argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Duration) return false;
  return true;
}

/** Original consuming Manner may precede its own material and Clock. */
function qualifiedIngestionManner(action: AdviceFrame): boolean {
  if (action.predicate.semanticClass !== "ingest" || action.args[0]?.role !== AdviceArgumentRole.Manner) return false;
  let prior = action.span.start, foundMaterial = false, foundClock = false;
  for (let i = 0; i < action.args.length; i++) {
    const arg = action.args[i];
    if (!arg.span || arg.span.start < prior || arg.span.end > action.span.end || arg.quantity || foundClock) return false;
    prior = arg.span.end;
    if (!i) continue;
    if (arg.role === AdviceArgumentRole.Time && arg.normalized) foundClock = true;
    else if (!foundMaterial && arg.relation === AdviceRelation.With &&
        (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material)) foundMaterial = true;
    else return false;
  }
  return prior === action.span.end;
}

function selectedIngestionQualifier(sign: HpsgSign, owner: AdviceFrame) {
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  const manner = sign.synsem.valence.instructionManners?.[0], event = sign.synsem.cont.eventSelections?.[0];
  if (manner && sign.synsem.valence.instructionManners?.length === 1 &&
      selectedActionOrigin(manner.frame) === owner && manner.argument.span?.start === start &&
      manner.argument.span.end === end && owner.args.indexOf(manner.argument) >= 0) return manner.argument;
  if (event?.representation === "instruction" && event.daughters.length === 1 &&
      event.daughters[0].relation === "with" &&
      (event.daughters[0].nominal.kind === "substance" || event.daughters[0].nominal.kind === "material"))
    return owner.args.find(arg => arg.relation === AdviceRelation.With &&
      (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
      arg.span && start <= arg.span.start && arg.span.end === end);
}

function exactPreparedClock(sign: HpsgSign) {
  const timing = sign.synsem.head.schedule, clocks = sign.synsem.valence.temporal?.clocks;
  if (sign.type === "schedule-sign" && timing?.timeOfDay?.length === 1 && clocks?.length === 1 &&
      clocks[0].values.length === 1 && clocks[0].values[0] === timing.timeOfDay[0] &&
      onlyProcedureSourceFields(timing, ["timeOfDay", "sourceRanges"]) && timing.sourceRanges?.length === 1)
    return clocks[0];
}

function ownsPreparedTiming(time: HpsgSign, reading: HpsgSynsem): boolean {
  const expected = time.synsem.head.schedule, actual = reading.head.schedule;
  return !!(expected?.sourceRanges?.length && actual && Object.keys(expected).every(key => {
    if (key === "sourceRanges") return expected.sourceRanges!.every(range =>
      actual.sourceRanges?.some(selected => equalStructuredValues(selected, range)));
    const field = key as keyof typeof expected;
    return expected[field] === undefined || equalStructuredValues(expected[field], actual[field]);
  }));
}

type ProcedurePartners = ReturnType<typeof orderedRightOperands<HpsgClauseContext>>;

/** The prepared recipient must select its whole original Clock constituent
 * before the transfer can discharge its Course. Reuse the registered
 * conjunction rather than interpreting its lexical markers as new actions. */
function selectedPreparedClockList(context: HpsgClauseContext, starts: Inventory,
  consumer: AdviceFrame, start: number, end: number, getPlan: () => ProcedurePartners) {
  if (consumer.span.end !== context.tokens[end - 1].sourceEnd) return;
  let course: AdviceFrame["args"][number] | undefined;
  const remaining = new Map<number, AdviceFrame["args"][number]>();
  for (const arg of consumer.args) {
    if (arg.role === AdviceArgumentRole.Duration) {
      if (course || arg.span?.end !== consumer.span.end) return;
      course = arg;
      continue;
    }
    if (arg.role !== AdviceArgumentRole.Time || !arg.span || !arg.normalized ||
        remaining.has(arg.span.start)) return;
    remaining.set(arg.span.start, arg);
  }
  if (!course || remaining.size < 2) return;
  const immediate = sole(starts[start], s => s.type === "schedule-sign" &&
    s.synsem.head.schedule?.when?.length === 1 && s.synsem.head.schedule.when[0] === EventTiming.Immediate);
  if (immediate) start = immediate.span.end;
  const clock = (at: number) => sole(starts[at], s => {
    const schedule = s.synsem.head.schedule, clocks = s.synsem.valence.temporal?.clocks;
    return s.type === "schedule-sign" && !!schedule?.timeOfDay?.length && clocks?.length === 1 &&
      clocks[0].values === schedule.timeOfDay && clocks[0].arguments?.length === schedule.timeOfDay.length &&
      onlyProcedureSourceFields(schedule, ["timeOfDay", "sourceRanges"]) && s.span.end < end;
  });
  const links = new Map<number, { end: number; implicit?: boolean }>();
  const consume = (point: HpsgSign) => {
    let previous: number | undefined;
    const args = point.synsem.valence.temporal!.clocks![0].arguments!;
    for (const arg of args) {
      if (!arg.span) return false;
      const owner = remaining.get(arg.span.start);
      if (!owner || owner.normalized !== arg.normalized || owner.span!.end !== arg.span.end) return false;
      if (previous !== undefined) {
        const from = exactSourceTokenIndex(context.tokens, "ends", previous);
        const to = exactSourceTokenIndex(context.tokens, "starts", arg.span.start);
        // A lexical multi-Clock operand has already consumed the
        // inter-argument separator. Only that complete implicit alias
        // is subsumed; an independently authored link never is.
        if (from >= point.span.start && from + 1 < to && to < point.span.end)
          links.set(from + 1, { end: to, implicit: true });
      }
      previous = arg.span.end;
      remaining.delete(arg.span.start);
    }
    return true;
  };
  const first = clock(start);
  if (!first || !consume(first)) return;
  const operands = [first], coordinators: HpsgSign[] = [];
  let stop = first.span.end;
  while (stop < end) {
    const link = sole(starts[stop], s => s.type === "connector-sign" &&
      s.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
      !!s.synsem.cont.coordinationMarker.sourceRange && !s.synsem.cont.instructionRelationMarkers?.length);
    if (!link) break;
    const next = clock(link.span.end);
    if (!next || !consume(next)) return;
    coordinators.push(link);
    operands.push(next);
    for (let i = link.span.start; i < link.span.end; i++) links.set(i, { end: link.span.end });
    stop = next.span.end;
  }
  if (!links.size) return;
  // The only non-clock Time is the authored Immediate, if any. The
  // regular qualifier path below checks its actual use on the recipient.
  if (remaining.size > 1) return;
  for (const arg of remaining.values()) {
    const at = exactSourceTokenIndex(context.tokens, "starts", arg.span!.start);
    if (!starts[at]?.some(({sign}) => sign?.synsem.head.schedule?.when?.length === 1 &&
        sign.synsem.head.schedule.when[0] === EventTiming.Immediate &&
        sign.tokens[sign.tokens.length - 1].sourceEnd === arg.span!.end)) return;
  }
  const expected: string[] = [], ranges: NonNullable<NonNullable<HpsgSynsem["head"]["schedule"]>["sourceRanges"]> = [];
  for (const point of operands) {
    const time = point.synsem.head.schedule!;
    if (!time.sourceRanges?.length) return;
    for (const clock of time.timeOfDay!) expected.push(clock);
    for (const range of time.sourceRanges) ranges.push(range);
  }
  const { combine } = getPlan();
  // Pure absolute Clock operands only concatenate their time and
  // source sequences under conjunction. Their boundaries are fixed by
  // the original Clock daughters, not by independent Action ranking.
  const sign = joinIndependentOperands(operands, (left, next, right) => {
    const link = coordinators[next - 1], marked = combine(link, right);
    return marked && combine(left, marked);
  });
  const actual = sign?.synsem.head.schedule;
  if (!sign || sign.span.start !== start || sign.span.end !== stop ||
      sign.consumedTokenIndices.length !== stop - start || sign.synsem.cont.utterance ||
      !actual?.sourceRanges?.length || !onlyProcedureSourceFields(actual, ["timeOfDay", "sourceRanges", "attachmentClass"]) ||
      !equalStructuredValues(actual.timeOfDay, expected)) return;
  const selected = new Map(actual.sourceRanges.map(range => [range.start, range.end]));
  if (ranges.length !== selected.size || ranges.some(range => selected.get(range.start) !== range.end)) return;
  return { sign, links };
}

function appendPreparedQualifiers(context: HpsgClauseContext, plan: ProcedurePartners, starts: Inventory,
  local: HpsgSign, end: number, times: HpsgSign[], need: HpsgSign | undefined,
  qualifiedConsumer?: AdviceFrame, clockList?: HpsgSign): HpsgSign | undefined {
  while (local.span.end < end) {
    let best: HpsgSign | undefined, selected: HpsgSign | undefined, selectedTime = false;
    // postposedNeed has already required the unique lexical indication.
    // Only it and actual schedule daughters can extend the prepared head.
    const clocks = clockList?.span.start === local.span.end ? clockList : undefined;
    const right = clocks ? [{ sign: clocks }] : plan(local, starts[local.span.end]);
    const displacement = local.synsem.head.dose?.actionBinding?.administration &&
      selectedLeadingEventDisplacement(context, starts, local.span.end, end);
    const candidates = displacement ? [...right, { sign: displacement }] : right;
    for (const { sign } of candidates) {
      const schedule = sign.synsem.head.schedule;
      const time = !!((sign === clocks || preparedTimeOperand(sign)) && schedule?.sourceRanges?.length &&
        !schedule.timingReference && !schedule.eventAlternatives?.length);
      const qualifier = qualifiedConsumer && !time && sign !== need && selectedIngestionQualifier(sign, qualifiedConsumer);
      if (sign.span.end > end || sign !== need && !time && !qualifier) continue;
      const next = plan.combine(local, sign);
      if (!next || !(sign === need ? ownsSealedIndication(need, next.synsem) :
          qualifier && qualifiedConsumer ? next.synsem.valence.instructionActions?.some(action =>
            selectedActionOrigin(action) === qualifiedConsumer && action.args.indexOf(qualifier) >= 0) :
          ownsPreparedTiming(sign, next.synsem) ||
          ownsPreparationImmediacy(sign, next.synsem, next.synsem.valence.instructionActions?.[1]))) continue;
      if (best && (best.span.end !== next.span.end || !equalSynsemMeaning(best.synsem, next.synsem))) return;
      if (!best || next.score > best.score) { best = next; selected = sign; selectedTime = time && sign !== need; }
    }
    if (!best || !selected) return;
    if (selectedTime) times.push(selected);
    local = best;
  }
  return local;
}

/** Amount-only and complete lexical views can expose the same frame.
 * An undischarged view is not a second preparation when the exact
 * original Amount and Action both close on their actual daughter. */
function selectedPreparation(starts: Inventory, leading: number): HpsgSign | undefined {
  let first: HpsgSign | undefined, original: PreparationBinding | undefined;
  let closed: HpsgSign | undefined, multiple = false;
  for (const { sign } of starts[leading] ?? []) {
    const binding = sign?.synsem.head.dose?.actionBinding;
    if (!sign || !binding?.preparation || sign.synsem.valence.instructionActions?.length !== 1) continue;
    if (original && (selectedActionOrigin(binding.frame) !== selectedActionOrigin(original.frame) ||
        binding.argument !== original.argument)) return;
    if (first) multiple = true;
    else { first = sign; original = binding; }
    if (!selectedDirectiveClosure(sign).closed) continue;
    if (closed) return;
    closed = sign;
  }
  return closed ?? (multiple ? undefined : first);
}

export function selectedPreparedMethod(starts: Inventory, at: number) {
  return sole(starts[at], sign => sign.type === "method-sign" &&
    sign.synsem.head.method?.headClass === "administration" && sign.synsem.valence.instructionActions?.length === 1);
}

/** Both a conditional Event choice and a sequence of measured procedures
 * must select one signed transfer. Keep the actual endpoints and marker
 * together so an alternative cannot substitute an equal Amount. */
export function preparedTransfer(context: HpsgClauseContext, starts: Inventory, leading: number,
  adjacent?: HpsgPhraseRule<HpsgClauseContext>, preparation = selectedPreparation(starts, leading)) {
  const dose = preparation?.synsem.head.dose, binding = dose?.actionBinding;
  if (!preparation || !dose?.unit || !binding) return;
  const preparer = selectedActionOrigin(binding.frame);
  let extendedAmount: HpsgSign | undefined;
  const then = (sign: HpsgSign) => {
    const markers = sign.synsem.cont.instructionRelationMarkers;
    return sign.type === "connector-sign" && markers?.length === 1 && markers[0].kind === AdviceRelation.Then &&
      (!sign.synsem.cont.coordinationMarker || implicitCoordinationDelimiter(sign));
  };
  let row = starts[preparation.span.end], sequence = sole(row, then);
  let priorCadence: HpsgSign | undefined;
  let priorClock: HpsgSign | undefined;
  // The preparer's own declared cadence is part of the original source
  // argument before Then. Close it on the same Amount rather than
  // testing the marker against the shorter untimed lexical view.
  if (!sequence && adjacent && !binding.administration && selectedDirectiveClosure(preparation).closed &&
      !preparation.synsem.head.schedule) {
    const cadence = sole(row, sign => {
      const temporal = sign.synsem.valence.temporal, timing = sign.synsem.head.schedule;
      return sign.type === "schedule-sign" && !!temporal?.independentCadence && !!timing?.period &&
        !!timing.periodUnit && !!timing.sourceRanges?.length &&
        !timing.when?.length && !timing.timeOfDay?.length && !timing.dayOfWeek?.length &&
        !timing.duration && !timing.timingReference && !timing.eventAlternatives?.length;
    });
    const edge = cadence && sole(starts[cadence.span.end], sign => then(sign) && !sign.synsem.cont.instructionRelationMarkers![0].implicit);
    if (edge && cadence) {
      const recipient = selectedPreparedMethod(starts, edge.span.end);
      const owner = recipient?.synsem.valence.instructionActions?.[0];
      if (recipient && owner && !owner.args.some(a => a.role === AdviceArgumentRole.Amount)) {
        const local = orderedRightOperands(adjacent, context, "port").combine(preparation, cadence);
        const actual = local?.synsem.head.dose?.actionBinding;
        if (local && equalStructuredValues(local.warnings ?? [], cadence.warnings ?? []) &&
            actual && !actual.administration &&
            actual.argument === binding.argument && selectedActionOrigin(actual.frame) === preparer &&
            ownsPreparedTiming(cadence, local.synsem)) {
          preparation = local;
          priorCadence = cadence;
          row = starts[cadence.span.end];
          sequence = edge;
        }
      }
    }
  }
  // A period can complete the exact same signed unit before the
  // overt conjunction. Keep the longer Amount on the preparer's
  // side of that link and retain the authored token in the chart.
  if (sequence) {
    const preparationEnd = preparation.span.end, next = preparationEnd + 1;
    const inner = next < sequence.span.end ? programLink(starts[next]) : undefined;
    if (inner?.span.end === sequence.span.end || sequence.synsem.cont.instructionRelationMarkers?.[0].implicit &&
        next === sequence.span.end && starts[next]?.some(d => d.sign?.synsem.cont.coordinationMarker?.coordination === "conjunction")) {
      const token = preparation.tokens.find(t => t.sourceStart === binding.argument.span?.start);
      const amount = token && sole(starts[token.index], s => s.type === "dose-sign" &&
        s.span.end === preparationEnd && s.synsem.head.dose?.actionBinding?.argument === binding.argument);
      const dotted = token && amount && sole(starts[token.index], s => s.type === "dose-sign" &&
        s.span.end === next && !s.synsem.head.dose?.actionBinding && selectedUnitPeriod(s, dose.unit,
          context.tokens[preparationEnd - 1].sourceEnd, context.tokens[next - 1].sourceEnd));
      if (dotted && equalStructuredValues(dotted.synsem.head.dose,
          { ...amount.synsem.head.dose, actionBinding: undefined })) {
        extendedAmount = dotted;
        row = starts[next];
        sequence = inner;
      }
    }
  }
  if (!sequence && adjacent && !binding.administration && !preparation.synsem.head.schedule) {
    // Keep the preparer's authored Clock distinct from the recipient's. Both
    // original timed heads must close before a prepared Dose can cross Then.
    const time = sole(row, sign => !!exactPreparedClock(sign));
    const edge = time && sole(starts[time.span.end], sign => then(sign) &&
      !sign.synsem.cont.instructionRelationMarkers![0].implicit);
    const recipient = edge && selectedPreparedMethod(starts, edge.span.end);
    const owner = recipient?.synsem.valence.instructionActions?.[0];
    const successor = recipient && sole(starts[recipient.span.end], sign => !!exactPreparedClock(sign));
    const clock = time && exactPreparedClock(time);
    if (clock && time && edge && owner && successor && owner.predicate.semanticClass === "ingest" &&
        owner.args.length === 1 && owner.args[0].role === AdviceArgumentRole.Time &&
        owner.args[0].normalized === exactPreparedClock(successor)!.values[0] &&
        preparer.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.normalized === clock.values[0] &&
          arg.span && clock.sourceRange.start <= arg.span.start && arg.span.end === clock.sourceRange.end)) {
      const local = orderedRightOperands(adjacent, context, "port").combine(preparation, time);
      const actual = local?.synsem.head.dose?.actionBinding;
      if (local && !local.warnings?.length && actual && !actual.administration &&
          actual.argument === binding.argument && selectedActionOrigin(actual.frame) === preparer &&
          selectedDirectiveClosure(local).closed && ownsPreparedTiming(time, local.synsem)) {
        preparation = local;
        priorClock = time;
        row = starts[time.span.end];
        sequence = edge;
      }
    }
  }
  const edge = sequence ?? sole(row, sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
    !sign.synsem.cont.coordinationMarker.implicit && !sign.synsem.cont.instructionRelationMarkers?.length);
  if (!edge) return;
  const head = selectedPreparedMethod(starts, edge.span.end);
  if (!head) return;
  const consumer = selectedActionOrigin(head.synsem.valence.instructionActions![0]);
  if (preparer.force !== AdviceForce.Sequence || preparer.polarity || preparer.modality ||
      consumer.force !== AdviceForce.Sequence || consumer.polarity || consumer.modality ||
      consumer.span.start !== context.tokens[head.span.start].sourceStart || head.synsem.head.method?.supportVerb) return;
  return { preparation, dose, binding, preparer, edge, sequence, head, consumer, extendedAmount, priorCadence, priorClock };
}

/** A postposed argument sees the complete prepared recipient. Its
 * destination stays inside the transfer. The recipient selects its own
 * Site and any authored clock, event and calendar before attachment. */
export function preparedRecipientDomains(context: HpsgClauseContext, starts: Inventory, limit: number,
  transfer = preparedTransfer(context, starts, 0)) {
  if (!transfer || transfer.binding.administration || transfer.dose.unresolvedAmount) return;
  const { preparation, edge, head, consumer, preparer, binding } = transfer;
  const site = sole(starts[head.span.end], s => !!s.synsem.valence.site?.range);
  const selected = site?.synsem.valence.site;
  const argument = consumer.args.find(a => a.role === AdviceArgumentRole.Site);
  if (!site || !selected?.range || !argument?.span || argument.span.end !== selected.range.end && argument.span.end !== consumer.span.end ||
      argument.span.start > selected.range.start || argument.span.start < context.tokens[site.span.start].sourceStart ||
      site.span.end > limit ||
      consumer.args.some(a => a !== argument && a.role !== AdviceArgumentRole.Time)) return;
  const body = site.span.end;
  const time = sole(starts[body], s => s.span.end <= limit &&
    !!(s.synsem.head.schedule?.when?.length || s.synsem.head.schedule?.timeOfDay?.length));
  const at = time?.span.end ?? body;
  const days = governedWeekdays(starts, at, limit);
  const points = time && days && days.last < limit && limit < context.limit &&
    consumer.span.end === context.tokens[limit - 1].sourceEnd ?
    calendarPositions(context, starts, body, {
      requireDisjoint: false, allowExtension: false, administration: true
    }, limit) : undefined;
  // Equal Days on coordinated Times can project a single Schedule.
  // Keep each Time with its own signed Day before joining the next
  // marked position. A disjunction or a leading Day remains open.
  const shared = points?.shared && points.members[0].time === time && points.members[0].end === days?.last &&
    points.members[points.members.length - 1].end === limit &&
    points.members.every(m => m.day === points.members[0].day && m.time.span.end < m.daySign.span.start)
    ? points.members : undefined;
  const end = shared ? limit : days?.last ?? at;
  const joins = shared && new Map<number, number>();
  const completed = shared && new Set<number>();
  if (shared && completed && joins) for (let i = 0; i < shared.length; i++) {
    const member = shared[i];
    joins.set(member.time.span.end, member.end);
    completed.add(member.end);
    if (i) {
      joins.set(member.time.span.start, member.end);
      joins.set(shared[i - 1].end, member.end);
    }
  }
  if (consumer.span.end < context.tokens[end - 1].sourceEnd) return;
  for (let i = 0; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    if (sign.span.end > end && !(sign.type === "instruction-sign" && i === head.span.start &&
        sign.synsem.valence.instructionActions?.length === 1 &&
        context.tokens[sign.span.end - 1]?.sourceEnd === consumer.span.end)) return;
    const { head: local, valence } = sign.synsem;
    if (valence.prn || valence.instructionCondition || valence.instructionWithholding?.length ||
        local.dose && sign.span.end > preparation.span.end || local.schedule && i < body) return;
    for (const action of valence.instructionActions ?? []) {
      const origin = selectedActionOrigin(action);
      if (origin !== preparer && origin !== consumer) return;
    }
  }
  function recipientRow(at: number, observe: HpsgMotherAcceptance["observeLive"]): Inventory[number] {
    observe?.(() => starts[at], starts, String(at));
    return starts[at];
  }
  const admitsRecipientDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
    _inventory?: Inventory, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
    if (left.span.start === head.span.start && left.span.end === head.span.end) return nativeSourceIdentity(left) === nativeSourceIdentity(head);
    if (right.span.start === head.span.start && right.span.end === end) {
      const meaning = nativeSourceMeaning(right);
      const site = "procedure" in meaning ? undefined : "producing" in meaning ? meaning.site : meaning.valence.site;
      return !!site?.actionOwner && selectedActionOrigin(site.actionOwner) === consumer &&
        equalStructuredValues(site.range, selected.range) && !!("procedure" in meaning ? meaning.procedure.head : meaning.head)?.schedule;
    }
    // If a separate lexical Site realizes the same Destination,
    // require its attachment before exposing the transfer edge.
    if (nativeSourceIdentity(right) !== nativeSourceIdentity(edge) || nativeSourceIdentity(left) !== nativeSourceIdentity(preparation)) return true;
    const destination = preparer.args.find(a => a.role === AdviceArgumentRole.Destination);
    if (!destination?.span || !destination.coding?.code) return true;
    const row = recipientRow(preparation.span.start, observe);
    if (row) observe?.(() => row.length, row, "length");
    for (const entry of row ?? []) {
      observe?.(() => entry.sign, entry, "sign");
      const sign = entry.sign;
      if (!sign || sign.span.end >= preparation.span.end || sign.type !== "instruction-sign" ||
          sign.synsem.valence.instructionActions?.[0] !== preparer) continue;
      const amount = sole(recipientRow(sign.span.end, observe), s => s.type === "dose-sign" &&
        s.synsem.head.dose?.actionBinding === binding, observe);
      if (!amount) continue;
      const nominal = sole(recipientRow(amount.span.end, observe), s => s.type === "site-sign" &&
        s.span.end === preparation.span.end, observe)?.synsem.valence.site;
      if (nominal?.locativeGovernor === destination.relation && nominal?.range &&
          nominal.range.start >= destination.span.start && nominal.range.end === destination.span.end &&
          nominal.coding?.system === destination.coding.system && nominal.coding?.code === destination.coding.code)
        return false;
    }
    return true;
  };
  return {
    end, consumer, preparer, shared,
    assembleSingle(adjacent: HpsgPhraseRule<HpsgClauseContext>) {
      if (days || shared || end !== limit || consumer.span.end !== context.tokens[end - 1].sourceEnd) return;
      const combine = orderedRightOperands(adjacent, context, "port").combine;
      let local = combine(head, site);
      if (local && time) local = combine(local, time);
      if (!local) return;
      const marked = combine(edge, local), root = marked && combine(preparation, marked);
      if (root && root.span.start === preparation.span.start && root.span.end === end &&
          root.consumedTokenIndices.length === end - root.span.start && !root.warnings?.length &&
          !root.synsem.cont.utterance && this.owns(root.synsem)) return root;
    },
    // The complete recipient must expose the selected Method and
    // Site before the transfer. A bare instruction cannot recover
    // either argument by attaching a later Time or restriction.
    admitsDaughters: shared ? Object.assign(admitsRecipientDaughters, { native: admitsRecipientDaughters }) : undefined,

    admits(start: number, through: number) {
      if (through <= edge.span.start) return !shared || !start;
      if (joins && completed) {
        // The consumer first takes its own Site, then the first Time
        // and its Day. Later marked Times already carry their Day.
        if (!start) return through === head.span.start || through === end;
        if (start === head.span.start) return through === body || through === at || completed.has(through);
        return joins.get(start) === through;
      }
      if (!start) return through === body || through === at || through === end;
      if (start < edge.span.start) return false;
      if (start < body) return through <= body;
      return through <= at || !!days && start >= days.firstDay || start === at && through === end ||
        start === body && through === end;
    },
    owns(s: HpsgSynsem) {
      const amount = s.head.dose?.actionBinding, actual = s.valence.site;
      return !!amount?.administration && amount.argument === binding.argument &&
        selectedActionOrigin(amount.frame) === preparer && selectedActionOrigin(amount.administration) === consumer &&
        !!actual?.actionOwner && selectedActionOrigin(actual.actionOwner) === consumer &&
        equalStructuredValues(actual.range, selected.range) && equalStructuredValues(actual.coding, selected.coding) &&
        (shared ? shared.every(m => {
          const temporal = s.valence.temporal;
          const source = m.when ? temporal?.eventAnchors : temporal?.clocks;
          return s.head.schedule?.dayOfWeek?.[0] === m.day &&
            (m.when ? (s.head.schedule.when?.indexOf(m.when) ?? -1) >= 0 :
              !!m.clock && (s.head.schedule.timeOfDay?.indexOf(m.clock) ?? -1) >= 0) &&
            source?.some(t => t.sourceRange.start === m.timeRange.start && t.sourceRange.end === m.timeRange.end);
        }) : !time || ownsPreparedTiming(time, s));
    }
  };
}

/** A duration or indication on a measured procedure takes the
 * complete recipient, including its Site and any authored schedule. */
function preparedRecipientModifiers(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>) {
  const recipient = preparedRecipientDomains(context, starts, context.limit, transfer);
  if (!recipient) return;
  const { consumer, end } = recipient;
  const need = sole(starts[end], s => !!(s.synsem.valence.instructionCondition?.prnReading || s.synsem.valence.prn));
  const duration = sole(starts[end], s => !!s.synsem.head.schedule?.duration);
  const modifier = need ?? duration;
  if (!modifier || need && duration || modifier.warnings?.length) return;
  const stop = modifier.span.end;
  if (consumer.span.end !== context.tokens[end - 1].sourceEnd &&
      consumer.span.end !== context.tokens[stop - 1].sourceEnd) return;
  const terminal = sole(starts[stop], terminalDelimiter);
  const marker = sole(starts[stop], s => s.synsem.cont.instructionRelationMarkers?.length === 1 &&
    s.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
    !s.synsem.cont.instructionRelationMarkers[0].implicit);
  const next = marker && sole(starts[marker.span.end], s => !!s.synsem.head.method &&
    s.synsem.valence.instructionActions?.length === 1);
  const owner = next && selectedActionOrigin(next.synsem.valence.instructionActions![0]);
  const last = sole(starts[context.limit - 1], terminalDelimiter)?.span.start ?? context.limit;
  if ((terminal?.span.end ?? stop) !== context.limit && (!owner || owner.span.end !== context.tokens[last - 1].sourceEnd ||
      owner.args.some(a => a.role !== AdviceArgumentRole.Site) || owner.modality || owner.polarity)) return;
  const admits = (start: number, through: number) => {
    if (through <= end) return recipient.admits(start, through);
    if (start >= end) return through <= stop || !!owner && start >= stop;
    return !start && (through === stop || through === last || through === context.limit);
  };
  return {
    admits,
    unrestricted: admits,
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (u && (u.pending || u.members.length !== 1)) return false;
      const actual = u ? u.members[0].synsem : root.synsem;
      return (!owner || !!actual.valence.instructionActions?.some(a => selectedActionOrigin(a) === owner)) &&
        recipient.owns(actual) && ownsSealedIndication(need, actual) &&
        (!duration || ownsPreparedTiming(duration, actual));
    }
  };
}

export function sole(row: Inventory[number], accepts: (sign: HpsgSign) => boolean,
  observe?: HpsgMotherAcceptance["observeLive"]): HpsgSign | undefined {
  let result: HpsgSign | undefined;
  if (row) observe?.(() => row.length, row, "length");
  for (const entry of row ?? []) {
    observe?.(() => entry.sign, entry, "sign");
    const sign = entry.sign;
    if (!sign || !accepts(sign)) continue;
    if (result) return;
    result = sign;
  }
  return result;
}

function withholdingHead(row: Inventory[number]) {
  return sole(row, sign => sign.type === "head-complement-phrase" && sign.synsem.valence.instructionWithholding?.length === 1);
}

/** One separately governed instruction can follow a complete
 * condition. Keep every lexical projection of its actual Action.
 * No part of the instruction can become another dose or Time. */
export function terminalInstruction(context: HpsgClauseContext, starts: Inventory, edge: HpsgSign) {
  const from = edge.span.end;
  const end = sole(starts[context.limit - 1], terminalDelimiter)?.span.start ?? context.limit;
  if (from >= end) return;
  let owner: AdviceFrame | undefined, complete = false;
  for (let i = from; i < end; i++) for (const { sign } of starts[i] ?? []) {
    // A preferred lexical duplicate retires its predecessor in place.
    if (!sign) continue;
    if (sign.span.end > end || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    const { head, valence } = sign.synsem;
    if (head.method || head.dose || head.schedule || valence.prn || valence.site || valence.instructionCondition ||
        valence.instructionWithholding?.length || valence.instructionReferences?.length) return;
    for (const action of valence.instructionActions ?? []) {
      const origin = selectedActionOrigin(action);
      if (owner && owner !== origin || origin.force !== AdviceForce.Sequence || origin.polarity || origin.modality ||
          origin.span.start !== context.tokens[from].sourceStart || origin.span.end !== context.tokens[end - 1].sourceEnd ||
          origin.args.some(a => a.role !== AdviceArgumentRole.Object)) return;
      owner = origin;
      if (i === from && sign.span.end === end) complete = true;
    }
  }
  return complete && owner ? { owner, end } : undefined;
}

function terminalRestriction(context: HpsgClauseContext, starts: Inventory, hold: HpsgSign) {
  const predicate = sole(starts[hold.span.end], sign => !!sign.synsem.valence.instructionCondition?.clinicalGuard);
  if (!predicate) return;
  const guard = predicate.synsem.valence.instructionCondition!;
  const restriction = hold.synsem.valence.instructionWithholding![0];
  if (!guard.clinicalCondition || guard.alternative || !restriction.target.when?.length ||
      restriction.requiresNegation || restriction.adviceOnly || restriction.calendarAdviceOnly) return;
  const closing = sole(starts[predicate.span.end], terminalDelimiter);
  const follow = closing && closing.span.end < context.limit ? terminalInstruction(context, starts, closing) : undefined;
  if (follow || (closing?.span.end ?? predicate.span.end) === context.limit)
    return { predicate, closing, guard, restriction, follow };
}

/** The signed Amount and both Action origins must survive on every
 * recipient. Only one can own the selected withholding predicate. */
function ownsPreparedRestriction(root: HpsgSign, transfer: NonNullable<ReturnType<typeof preparedTransfer>>,
  terminal: NonNullable<ReturnType<typeof terminalRestriction>>, accepts: (sem: HpsgSynsem, index: number) => boolean): boolean {
  const course = root.synsem.cont.utterance;
  if (!course || course.pending || root.warnings?.length) return false;
  const members = course.members;
  const { guard, restriction } = terminal;
  let matched = false;
  for (let i = 0; i < members.length; i++) {
    const sem = members[i].synsem, assigned = sem.head.dose?.actionBinding;
    if (!assigned?.administration || assigned.argument !== transfer.binding.argument ||
        selectedActionOrigin(assigned.frame) !== transfer.preparer || selectedActionOrigin(assigned.administration) !== transfer.consumer ||
        !accepts(sem, i)) return false;
    const scopes = sem.cont.scopedAdministrations, effect = sem.cont.clinicalAdjunct?.condition;
    if (terminal.follow) {
      let count = 0;
      for (const action of sem.valence.instructionActions ?? [])
        if (selectedActionOrigin(action) === terminal.follow.owner) count++;
      if (count !== (effect ? 1 : 0)) return false;
    }
    if (!effect) {
      if (scopes?.length) return false;
      continue;
    }
    const selected = scopes?.[0]?.condition;
    if (matched || scopes?.length !== 1 || selected?.predicateDaughter !== guard ||
        selected.boundWithholdingActions?.length !== 1 ||
        selectedActionOrigin(selected.boundWithholdingActions[0]) !== selectedActionOrigin(restriction.frame)) return false;
    matched = true;
  }
  return matched;
}

/** An initial transfer governs the whole Time argument. A trailing
 * guard selects that measured program, not an interior Time or weekday.
 * Keep every local reading, including both attachments of the calendar. */
function preparedTimingDomains(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>) {
  const { head, binding, consumer } = transfer;
  const body = head.span.end;
  if (binding.administration || transfer.dose.unresolvedAmount ||
      consumer.args.some(a => a.role === AdviceArgumentRole.Amount) ||
      !starts[body]?.some(({ sign }) => sign?.synsem.head.schedule?.when?.length)) return;
  let calendar: number | undefined;
  for (let i = body; i < context.limit; i++) {
    const hold = withholdingHead(starts[i]);
    if (!hold) {
      for (const { sign } of starts[i] ?? []) {
        if (!sign || sign.synsem.head.dose || sign.synsem.valence.instructionActions?.length ||
            sign.synsem.valence.instructionCondition) return;
        if (calendar === undefined && sign.synsem.head.schedule?.dayOfWeek?.length)
          calendar = starts[i - 1]?.some(({ sign: prior }) =>
            prior?.span.end === i && isCalendarGovernor(prior.synsem.cont.eventSyntax)) ? i - 1 : i;
      }
      continue;
    }
    const terminal = terminalRestriction(context, starts, hold);
    if (!terminal) return;
    const marker = sole(starts[i - 1], sign => sign.span.end === i && terminalDelimiter(sign));
    const boundary = marker?.span.start ?? i, timeEnd = calendar ?? boundary;
    // The calendar governor takes the full vector of selected days.
    // Keep all internal readings of the preparation and Time, including
    // competing material attachments and both positions of the calendar.
    const days = governedWeekdays(starts, timeEnd, boundary);
    const firstDay = days?.last === boundary ? days.firstDay : undefined;
    // A material cannot attach across the link to a second Action.
    // Each complete head can receive that link. The two withholding
    // realizations also compete for the whole predicate.
    const edge = transfer.edge.span.start;
    const local = (start: number, end: number) =>
      end <= edge || start >= edge && end <= body ||
      start >= body && end <= timeEnd || firstDay === undefined && start >= timeEnd && end <= boundary;
    return {
      unrestricted: local,
      admits(start: number, end: number) {
        const guardEnd = terminal.predicate.span.end;
        // A following instruction has its own Action but no separate
        // dose. Attach it inside the condition before selecting the
        // recipient, retaining every lexical projection of each head.
        if (terminal.follow && start >= guardEnd) return end <= terminal.follow.end;
        const stop = terminal.follow?.end ?? guardEnd;
        if (start >= boundary) return start === i && end === guardEnd ||
          (start === boundary || start === i) && end === stop;
        return local(start, end) || start === firstDay && end <= boundary ||
          start === timeEnd && end === boundary ||
          !start && (end === transfer.edge.span.end || end === body || end === timeEnd || end === boundary ||
            end >= stop) ||
          start === body && end === boundary;
      },
      owns(root: HpsgSign) {
        return ownsPreparedRestriction(root, transfer, terminal, sem => !!sem.head.schedule?.when?.length);
      }
    };
  }
}

/** Bind the measured preparation to its consumer before the Time
 * alternatives inherit that head. An exclusion belongs to its own
 * position. Only the complete choice can select a shared Duration. */
function preparedTimeChoice(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const { preparation, dose, binding, preparer, edge, sequence, head, consumer } = transfer;
  if (binding.administration || dose.unresolvedAmount) return;
  const site = sole(starts[head.span.end], s => !!s.synsem.valence.site?.range);
  const positions: { time: HpsgSign; site?: HpsgSign; exclusion?: HpsgSign; marker?: HpsgSign }[] = [];
  let at = site?.span.end ?? head.span.end, marker: HpsgSign | undefined;
  for (;;) {
    // A repeated Site and its Time form one local operand. An
    // elided Site instead reuses the original consumer's argument.
    const recipient: HpsgSign | undefined = marker && site && sole(starts[at], s => !!s.synsem.valence.site?.range);
    if (recipient) at = recipient.span.end;
    const time = sole(starts[at], s => !!(s.synsem.head.schedule?.timeOfDay?.length || s.synsem.head.schedule?.when?.length));
    if (!time || time.span.end <= at || !selectedTimeDaughter(starts, time)) return;
    const exclusion = sole(starts[time.span.end], s => !!s.synsem.cont.clinicalAdjunct?.excludedWeekdays?.length);
    if (exclusion && exclusion.warnings?.length) return;
    positions.push({ time, exclusion, marker, site: recipient });
    at = exclusion?.span.end ?? time.span.end;
    marker = sole(starts[at], s => {
      const link = s.synsem.cont.coordinationMarker;
      return !!link && !link.implicit && (link.coordination === "disjunction" ||
        !!recipient && link.coordination === "conjunction");
    });
    if (!marker) break;
    at = marker.span.end;
  }
  if (positions.length < 2) return;
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  const combineUtterance = orderedRightOperands(utterance, context, "ordinal").combine;
  const duration = sole(starts[at], s => !!s.synsem.head.schedule?.duration);
  const stop = duration?.span.end ?? at;
  const terminalMark = sole(starts[stop], terminalDelimiter);
  if ((terminalMark?.span.end ?? stop) === context.limit) {
    // A consuming Action with a selected course must first witness
    // the opening Time. That argument remains open until the last link.
    const bound = !site && duration && consumer.args.some(a => a.role === AdviceArgumentRole.Duration);
    const local = bound ? combineAdjacent(head, positions[0].time) : head;
    const marked = combineAdjacent(preparation, edge);
    let product: HpsgSign | undefined = marked && local && combineAdjacent(marked, local);
    if (site && product) product = combineAdjacent(product, site);
    if (!product) return;
    const route = product.synsem.head.route;
    for (const position of positions) {
      const { time, exclusion, marker } = position;
      let branch: HpsgSign | undefined = position.site ? combineAdjacent(position.site, time) :
        marker ? time : bound ? product : combineAdjacent(product, time);
      if (branch && exclusion) branch = combineAdjacent(branch, exclusion);
      if (!branch) return;
      if (marker) {
        const next = combineUtterance(marker, branch);
        product = next && combineUtterance(product, next);
        if (!product) return;
      } else product = branch;
    }
    if (duration) product = combineUtterance(product, duration);
    if (product && terminalMark) product = combineUtterance(product, terminalMark);
    const choices = product?.synsem.cont.utterance;
    if (!product || product.warnings?.length || !choices || choices.pending ||
        choices.members.length !== positions.length || choices.links.length !== positions.length - 1 ||
        product.consumedTokenIndices.length !== context.limit) return;
    const group = choices.members[0].choice, branches = new Set<string>();
    const receipt = { start: 0, end: stop, edge, preparer, consumer, binding, route };
    for (let i = 0; i < positions.length; i++) {
      const { time, exclusion } = positions[i], { synsem: sem, choice } = choices.members[i];
      if (!group || !choice || choice.groupId !== group.groupId || choice.nested) return;
      if (i) {
        const link = choices.links[i - 1], marker = positions[i].marker!.synsem.cont.coordinationMarker!;
        const joined = marker.coordination === "conjunction";
        if (link.implicit || link.kind !== (joined ? "coordination" : "alternative") ||
            !equalStructuredValues(link.sourceRange, marker.sourceRange)) return;
        if (joined ? choice.branchId !== choices.members[i - 1].choice?.branchId : branches.has(choice.branchId)) return;
      }
      branches.add(choice.branchId);
      if (!ownsPreparedProcedure(sem, { ...receipt, times: [time] })) return;
      if (duration && !ownsPreparedTiming(duration, sem)) return;
      if (!equalStructuredValues((positions[i].site ?? site)?.synsem.valence.site?.range, sem.valence.site?.range) ||
          !equalStructuredValues(exclusion?.synsem.cont.clinicalAdjunct?.excludedWeekdays,
            sem.cont.clinicalAdjunct?.excludedWeekdays)) return;
    }
    return product;
  }
  // A single Time argument can span several Event alternatives.
  // The restriction must name exactly one of the projected positions.
  if (site || duration || !sequence || sequence.synsem.cont.instructionRelationMarkers![0].implicit ||
      consumer.args.length !== 1) return;
  const argument = consumer.args[0], left = positions[0].time, right = positions[positions.length - 1].time;
  if (argument.role !== AdviceArgumentRole.Time || !argument.span || argument.quantity ||
      argument.span.end !== consumer.span.end || consumer.span.end !== context.tokens[right.span.end - 1].sourceEnd ||
      !selectedEventInterval(starts, consumer, head.span.start, left.span.start, left.span.end, right.span.end)) return;
  for (const { time, marker, exclusion } of positions) {
    const events = time.synsem.cont.eventSelections, event = events?.[0], point = event?.daughters[0];
    if (exclusion || time.type !== "event-complement-phrase" || time.synsem.head.schedule?.when?.length !== 1 ||
        events?.length !== 1 || !event || event.kind !== "complement" || event.representation !== "schedule" ||
        event.owner || event.daughters.length !== 1 || !point?.nominal.event || point.quantity || point.cadence ||
        point.recurring || point.start !== time.span.start || point.end !== time.span.end) return;
    if (marker) {
      if (!starts[marker.span.start]?.some(({ sign }) => {
        const syntax = sign?.synsem.cont.eventSyntax;
        return syntax?.kind === "connector" && syntax.coordination === "disjunction" && sign?.span.end === time.span.start;
      })) return;
    } else if (context.tokens[point.nominal.start].sourceStart !== argument.span.start) return;
  }
  const delimiter = sole(starts[right.span.end], sign => !!sign.synsem.cont.coordinationMarker?.implicit && terminalDelimiter(sign));
  const hold = delimiter && withholdingHead(starts[delimiter.span.end]);
  if (!delimiter || !hold) return;
  const terminal = terminalRestriction(context, starts, hold);
  if (!terminal || terminal.follow) return;
  const { predicate, closing } = terminal;
  const first = combineAdjacent(preparation, edge);
  const product = first && combineAdjacent(first, head);
  const time = product && combineAdjacent(product, left);
  if (!time || !ownsPreparedProcedure(time.synsem, { start: 0, end: left.span.end, edge, binding, preparer,
      consumer, route: head.synsem.head.route, times: [left] })) return;
  // A provisional Time spanning the choice is exhausted by its
  // signed Events. Discharge it before projecting each local reading.
  const actions = time.synsem.valence.instructionActions!;
  const owner = actions[1];
  if (!unannotatedCoordinatedArgument(argument) || owner.args.length !== 1 || owner.args[0] !== argument) return;
  const opening = left.synsem.cont.eventSelections![0].timing?.arguments;
  if (opening?.length !== 1 || !opening[0].span || opening[0].role !== AdviceArgumentRole.Time) return;
  const base = selectActionArguments(owner, [argument]);
  const span = { start: owner.span.start, end: opening[0].span.end };
  const selected = selectedTimeAction(owner, base, { ...base, args: [opening[0]], span,
    sourceText: context.state.input.slice(span.start, span.end) }, opening[0], [argument]);
  const indices: number[] = [];
  for (let i = time.span.start; i < right.span.end; i++) indices.push(context.tokens[i].index);
  let choice = coordinatedActionSign(time, publishSelectedActionOccurrences(time.synsem,
    time.synsem.head.method, [actions[0], selected]), indices);
  for (let i = 1; i < positions.length; i++) {
    const position = positions[i];
    const next = combineUtterance(position.marker!, position.time);
    const group = next && combineUtterance(choice, next);
    if (!group) return;
    choice = group;
  }
  const held = choice && combineAdjacent(hold, predicate);
  const condition = held && compileDaughterPlan(markedAdjunctRule(), context).combine(delimiter, held, undefined, "port");
  const scoped = choice && condition && combineUtterance(choice, condition);
  const root = scoped && closing ? combineUtterance(scoped, closing) : scoped;
  const value = root?.synsem.cont.utterance;
  if (!root || root.warnings?.length || root.span.end !== context.limit || root.consumedTokenIndices.length !== context.limit ||
      !value || value.members.length !== positions.length || value.pending || value.links.length !== positions.length - 1 ||
      value.links.some(link => link.kind !== "alternative" || link.implicit) || value.adjuncts?.length !== 1) return;
  const group = value.members[0].choice, branches = new Set<string>();
  for (const { choice } of value.members) {
    if (!group || !choice || choice.groupId !== group.groupId || choice.nested || branches.has(choice.branchId)) return;
    branches.add(choice.branchId);
  }
  return ownsPreparedRestriction(root, transfer, terminal,
    (sem, i) => ownsPreparedTiming(positions[i].time, sem)) ? root : undefined;

}

/** A measured head may already have selected its final argument.
 * Otherwise its actual Amount and the governed Material nominal have
 * to close on that same Action before the link is available. */
function signedPreparation(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const { preparation, edge, binding, preparer, priorCadence } = transfer;
  if (preparation.span.end !== edge.span.start) return;
  if (priorCadence) return preparation;
  const actions = preparation.synsem.valence.instructionActions!;
  if (binding.argument.span?.end === context.tokens[edge.span.start - 1].sourceEnd ||
      preparation.synsem.cont.eventSelections?.some(e => e.representation === "instruction" &&
        e.end === edge.span.start && e.owner === actions[0] && e.daughters.length === 1 &&
        (e.daughters[0].nominal.kind === "substance" || e.daughters[0].nominal.kind === "material")))
    return preparation;
  const action = sole(starts[preparation.span.start], s => s.type === "instruction-sign" && s.span.end < edge.span.start &&
    s.synsem.valence.instructionActions?.[0] === preparer);
  const amount = action && sole(starts[action.span.end], s => s.type === "dose-sign" &&
    s.synsem.head.dose?.actionBinding?.argument === binding.argument);
  const governor = amount && sole(starts[amount.span.end], s => s.type === "event-head-sign");
  // An Action can already own its complete governed Substance. A
  // locative homograph on the governor need not be a separate Event.
  const amountEnd = binding.argument.span?.end;
  if (!governor && amountEnd !== undefined && preparation.type === "instruction-sign" &&
      preparer.span.end === context.tokens[edge.span.start - 1].sourceEnd &&
      actions[0].args.some(a => a.role === AdviceArgumentRole.Substance && a.relation === AdviceRelation.In &&
        a.span?.end === preparer.span.end && a.span.start >= amountEnd &&
        preparer.args.indexOf(a) >= 0)) return preparation;
  const nominal = governor && sole(starts[governor.span.end], s => {
    const syntax = s.synsem.cont.eventSyntax;
    return syntax?.kind === "nominal" && s.span.end === edge.span.start && !!syntax.nominal.argument &&
      preparer.args.indexOf(syntax.nominal.argument) >= 0 &&
      (syntax.nominal.kind === "substance" || syntax.nominal.kind === "material");
  });
  if (!action || !amount || !governor || !nominal) return;
  const vehicle = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine(governor, nominal);
  if (!vehicle) return;
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  const measured = combineAdjacent(action, amount);
  const signed = measured && combineAdjacent(measured, vehicle);
  if (signed && !signed.warnings?.length) return signed;
}

/** The consumer can select a single prepared Calendar/Daypart
 * argument after already bound local objects such as its Site. */
function selectedPreparedCalendarTime(context: HpsgClauseContext, starts: Inventory, owner: AdviceFrame,
  start: number, end: number, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  if (start >= end) return;
  let selected: AdviceFrame["args"][number] | undefined;
  for (const argument of owner.args) {
    if (argument.role !== AdviceArgumentRole.Time) {
      if (!argument.span || argument.span.end > context.tokens[start].sourceStart) return;
      continue;
    }
    if (selected || !argument.span || argument.span.end !== owner.span.end) return;
    selected = argument;
  }
  const phrase = selected?.span &&
    governedWeekdayTimeOperand(context, starts, start, end, selected.span, selected.normalized, adjacent);
  if (phrase && selected) return { selected, phrase };
}

/** Recover one original Event list before the consuming Method binds it.
 * Each original connector and its exact next complete Event are retained. */
function preparedEventOperands(context: HpsgClauseContext, starts: Inventory, first: HpsgSign, end: number) {
  const members = [first];
  const connectors: HpsgSign[] = [];
  let combine: ProcedurePartners["combine"] | undefined;
  const combineEvent: ProcedurePartners["combine"] = (left, right) =>
    (combine ??= orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine)(left, right);
  let at = first.span.end, kind: "conjunction" | "disjunction" | undefined;
  // A separator belongs to a Time list only when it has a signed
  // Event connector, the following member is another Time and the
  // selected Action owns the entire list. Retain the final overt
  // relation, including an overt coordinator after a separator.
  while (at < end) {
    const marker = sole(starts[at], s => !!s.synsem.cont.coordinationMarker);
    if (!marker) break;
    const coordination = marker.synsem.cont.coordinationMarker!;
    const implicit = implicitCoordinationDelimiter(marker);
    if (coordination.implicit && !implicit) return;
    const next = sole(starts[marker.span.end], s => s.synsem.head.schedule?.when?.length === 1);
    if (implicit && !next) break;
    if (!next || next.span.end <= at) return;
    const relation = coordination.coordination;
    if (relation !== "conjunction" && relation !== "disjunction") return;
    if (kind && (implicit || relation !== kind)) return;
    let link = sole(starts[at], s => s.type === "event-coordinator-sign");
    if (link && link.span.end < marker.span.end) {
      const last = sole(starts[link.span.end], s => s.type === "event-coordinator-sign" && s.span.end === marker.span.end);
      link = last && combineEvent(link, last);
    }
    const syntax = link?.synsem.cont.eventSyntax;
    if (!link || link.warnings?.length || link.span.end !== marker.span.end ||
        syntax?.kind !== "connector" || syntax.coordination !== relation) return;
    if (!implicit) kind = relation;
    members.push(next);
    connectors.push(link);
    at = next.span.end;
  }
  if (!kind && connectors.length) kind = "conjunction";
  return { members, connectors, at, kind, combineEvent };
}

function preparedEventPhrase(starts: Inventory, operands: NonNullable<ReturnType<typeof preparedEventOperands>>) {
  const { members, connectors, combineEvent } = operands;
  const part = (sign: HpsgSign) => sign.type === "event-complement-phrase" ? sign : selectedEventPart(starts, sign);
  let phrase = part(members[0]);
  for (let i = 1; phrase && i < members.length; i++) {
    const next = part(members[i]);
    phrase = next && extendSelectedTime(combineEvent, phrase, connectors[i - 1], next);
  }
  return phrase;
}

/** A measured directional Event selects its complete list before it
 * modifies the prepared recipient. The same recipient must already own
 * the preparation when the Activity is interpreted as an instruction. */
function measuredIngestionEvent(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, end: number) {
  const { preparation, binding, preparer, edge, head, consumer } = transfer;
  const immediate = (at: number) => sole(starts[at], s => s.synsem.head.schedule?.when?.length === 1 &&
    s.synsem.head.schedule.when[0] === EventTiming.Immediate);
  const early = immediate(head.span.end);
  const measure = sole(starts[early?.span.end ?? head.span.end], s => s.synsem.cont.eventSyntax?.kind === "measure");
  const syntax = measure?.synsem.cont.eventSyntax;
  if (!measure || syntax?.kind !== "measure" || syntax.quantity.minutes === undefined) return;
  const events = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal");
  const plan = orderedRightOperands(adjacent, context, "ordinal");
  const marked = plan.combine(preparation, edge);
  const recipient = marked && plan.combine(marked, head);
  if (!recipient?.synsem.head.dose?.actionBinding?.administration) return;
  let selected: { root: HpsgSign; measured?: HpsgSign; owns(s: HpsgSynsem): boolean } | undefined;
  for (const { sign: first } of events(measure, starts[measure.span.end])) {
    if (first.synsem.cont.eventSelections?.length !== 1) continue;
    const operands = preparedEventOperands(context, starts, first, end);
    if (!operands || operands.kind === "disjunction") continue;
    const phrase = preparedEventPhrase(starts, operands);
    const full = phrase && events.combine(measure, phrase);
    const event = full?.synsem.cont.eventSelections?.[0];
    if (!full || !event || event.daughters.length !== operands.members.length ||
        !event.daughters.every(d => d.quantity === syntax.quantity && !d.unresolved)) continue;
    const activity = event.daughters.length === 1 && event.daughters[0].nominal.temporalActivity;
    if (!activity && (event.daughters.length < 2 || !event.daughters.every(d => d.nominal.event))) continue;
    const late = !early ? immediate(full.span.end) : undefined;
    const at = late?.span.end ?? full.span.end;
    const cadence = at < end ? sole(starts[at], s => s.span.end === end &&
      !!s.synsem.valence.temporal?.independentCadence && !!s.synsem.head.schedule?.frequency) : undefined;
    if ((cadence?.span.end ?? at) !== end || activity && !cadence) continue;
    let local: HpsgSign | undefined = recipient;
    for (const sign of [early, full, late, cadence]) if (local && sign) local = plan.combine(local, sign);
    if (!local || local.warnings?.length || local.synsem.nonlocal?.scopeRequirements?.length) continue;
    const times = cadence ? [cadence] : [];
    const receipt = { start: preparation.span.start, end, preparer, consumer, binding, edge,
      route: head.synsem.head.route, times };
    const owns = (s: HpsgSynsem) => {
      const use = s.valence.instructionActions?.[1], time = early ?? late;
      return ownsPreparedProcedure(s, receipt) && !!use && (!time || ownsPreparationImmediacy(time, s, use)) &&
        !s.head.schedule?.when?.some(anchor => anchor === EventTiming.Immediate) &&
        s.cont.eventSelections?.some(e => e.start === measure.span.start && e.end === full.span.end &&
          e.owner && selectedActionOrigin(e.owner) === consumer && e.daughters.length === event.daughters.length &&
          e.representation === (activity ? "instruction" : "schedule")) === true;
    };
    if (!owns(local.synsem)) continue;
    if (selected && !equalSynsemMeaning(selected.root.synsem, local.synsem)) return;
    if (!selected || local.score > selected.root.score) selected = { root: local, owns };
  }
  return selected;
}

/** A prepared Method may select a material reference before its Event.
 * An untyped prefix inside that Event is discharged by bindEvent and
 * cannot simultaneously refer to the preparer. */
function preparedIngestion(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>, end = context.limit) {
  const start = transfer.preparation.span.start;
  const { preparer, consumer, binding, edge, head, priorCadence } = transfer;
  if (binding.administration || transfer.dose.unresolvedAmount) return;
  if (consumer.predicate.semanticClass === "ingest" && !priorCadence) {
    const measured = measuredIngestionEvent(context, starts, transfer, adjacent, end);
    if (measured) return measured;
  }
  const overt = sole(starts[head.span.start], s => {
    const method = s.synsem.head.method, actions = s.synsem.valence.instructionActions;
    if (!method || actions?.length !== 1 || selectedActionOrigin(actions[0]) !== consumer) return false;
    if (method.requiresPreparation) return true;
    return s.type === "head-complement-phrase" && consumer.predicate.semanticClass === "ingest" &&
      actions[0].args.some(a => a.role === AdviceArgumentRole.Object &&
        a.span?.end === context.tokens[s.span.end - 1].sourceEnd && !!registeredMedicationMaterialReference(a));
  });
  // An implicit sequence can select the closed Instruction of the same
  // consuming Action. Its Amount stays entirely on the preparation.
  const instruction = !overt && !priorCadence && !consumer.args.length && head.span.end === end &&
    consumer.predicate.semanticClass === "ingest" && edge.synsem.cont.instructionRelationMarkers?.[0]?.implicit &&
    selectedDirectiveClosure(transfer.preparation).closed
    ? sole(starts[head.span.start], s => s.type === "instruction-sign" && s.span.end === head.span.end &&
      s.synsem.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(s.synsem.valence.instructionActions[0]) === consumer && selectedDirectiveClosure(s).closed)
    : undefined;
  const reference = instruction ?? overt ?? head;
  const object = overt?.synsem.valence.instructionActions![0].args.find(a => a.role === AdviceArgumentRole.Object);
  const body = reference.span.end;
  if (overt && (!object?.span || object.span.end !== context.tokens[body - 1].sourceEnd)) return;
  const first = sole(starts[body], s => s.type === "event-complement-phrase" && s.synsem.head.schedule?.when?.length === 1) ??
    sole(starts[body], sign => {
      if (sign.type !== "schedule-sign" || sign.synsem.head.schedule?.when?.length !== 1 ||
          !selectedEventPart(starts, sign)) return false;
      // A bare position is also a daughter of the original selected
      // multi-Time consumer, even without a separate cadence on its preparation.
      const lead = consumer.args[0];
      return !!priorCadence || consumer.args.length >= 2 && lead?.role === AdviceArgumentRole.Time &&
        lead.span?.start === context.tokens[body].sourceStart &&
        lead.span?.end === context.tokens[sign.span.end - 1].sourceEnd;
    });
  // Every weekday and its shared Daypart are one actual Time argument.
  const ownedCalendar = !first && consumer.args.length === 1
    ? selectedPreparedCalendarTime(context, starts, consumer, body, end, adjacent) : undefined;
  const calendar = ownedCalendar?.phrase, selected = ownedCalendar?.selected;
  const bareTimedRecipient = !!priorCadence && !object && !consumer.args.length && consumer.predicate.semanticClass === "ingest";
  if (!instruction && !first && !calendar && !bareTimedRecipient &&
      (!object || !directIngestionObject(reference.type, reference.tokens[reference.tokens.length - 1].sourceEnd,
        reference.synsem.head.schedule, consumer))) return;
  const operands = first && preparedEventOperands(context, starts, first, end);
  if (first && !operands) return;
  const members = operands?.members ?? [], kind = operands?.kind;
  let at = calendar?.span.end ?? operands?.at ?? body;
  if (!overt) {
    if (consumer.predicate.semanticClass !== "ingest") return;
    for (const arg of consumer.args) {
      if (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration) continue;
      if (arg.role !== AdviceArgumentRole.Object || arg.authoredPhrase || arg.sourceId || arg.sourceExtensions?.length ||
          hasAdviceArgumentFacts(arg) || arg.span?.start !== context.tokens[body].sourceStart ||
          registeredMedicationMaterialReference(arg) || !members.some(member => {
            const part = member.synsem.cont.eventSelections?.[0]?.daughters[0];
            return part?.nominal.event && part.nominal.start > member.span.start &&
              arg.span!.end === context.tokens[part.nominal.start - 1].sourceEnd;
          })) return;
    }
  }
  const timeEnd = at;
  let followingCalendar: HpsgSign | undefined;
  if (first && (members.length === 1 || kind === "conjunction") && consumer.args.length > 1 &&
      consumer.args.every(a => a.role === AdviceArgumentRole.Time && !!a.span)) {
    const closed = exactSourceTokenIndex(context.tokens, "ends", consumer.span.end) + 1;
    if (closed > at && closed <= end) {
      if (members.length === 1)
        followingCalendar = governedWeekdayOperand(context, starts, at, closed, adjacent);
      else {
        // Bare weekdays already selected by this consumer can close the
        // conjunction, but no unowned Calendar or OR arm can donate a Day.
        const tail = consumer.args.filter(a => a.span!.start >= context.tokens[at].sourceStart);
        if (tail.length) {
          const calendar = governedWeekdayOperand(context, starts, at, closed, adjacent, true);
          const days = calendar?.synsem.head.schedule, ranges = days?.sourceRanges;
          if (days?.dayOfWeek?.length === tail.length && ranges?.length === tail.length &&
              ranges.every((range, index) => equalStructuredValues(tail[index].span, range)))
            followingCalendar = calendar;
        } else {
          // A governed Calendar is an original exterior daughter of the
          // closed Time conjunction, not another lexical Action argument.
          followingCalendar = governedWeekdayOperand(context, starts, at, closed, adjacent);
        }
      }
      if (followingCalendar) at = followingCalendar.span.end;
    }
  }
  const duration = sole(starts[at], s => s.type === "schedule-sign" && !!s.synsem.head.schedule?.duration);
  const stop = duration?.span.end ?? at;
  const closing = stop < end ? sole(starts[stop], terminalDelimiter) : undefined;
  if ((closing?.span.end ?? stop) !== end || consumer.span.end !== context.tokens[stop - 1].sourceEnd) return;
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.span.end > end || sign !== priorCadence && sign.warnings?.length ||
        sign.synsem.nonlocal?.scopeRequirements?.length) return;
    const { head: h, valence: v } = sign.synsem;
    if (v.instructionCondition || v.prn || v.instructionWithholding?.length &&
        (sign !== head || !dormantMethodWithholding(v.instructionWithholding, v.instructionActions![0])) ||
        h.dose?.actionBinding && h.dose.actionBinding.argument !== binding.argument &&
          h.dose.actionBinding.frame !== binding.frame) return;
    for (const action of v.instructionActions ?? []) {
      const origin = selectedActionOrigin(action);
      if (origin !== preparer && origin !== consumer) return;
    }
  }
  const times = duration ? [duration] : [];
  if (priorCadence) times.unshift(priorCadence);
  if (calendar) times.unshift(calendar);
  if (followingCalendar) times.unshift(followingCalendar);
  const receipt: PreparedProcedureReceipt = { start, end, edge, preparer, consumer, binding, times,
    route: reference.synsem.head.route, instructionOnly: !!instruction };
  const source = instruction ? transfer.preparation : signedPreparation(context, starts, transfer, adjacent);
  if (!source) return;
  const phrase = calendar ?? (operands && preparedEventPhrase(starts, operands));
  if (first && !phrase) return;
  // Without an explicit reference, the consuming Method can
  // discharge its own Duration. An overt Object binds first.
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  let full: HpsgSign | undefined;
  if (instruction) {
    const marked = combineAdjacent(edge, instruction);
    full = marked && combineAdjacent(source, marked);
  } else {
    const marked = combineAdjacent(source, edge);
    let use = marked && (phrase ? combineAdjacent(reference, phrase) : reference);
    if (use && !overt && duration) use = combineAdjacent(use, duration);
    full = marked && use && combineAdjacent(marked, use);
  }
  if (full && followingCalendar) full = combineAdjacent(full, followingCalendar);
  if (full && overt && duration) full = combineAdjacent(full, duration);
  const root = full && closing ? orderedRightOperands(utterance, context, "ordinal").combine(full, closing) : full;
  // The existing cadence advisory is carried with its actual source,
  // never suppressed or used to license a different warned daughter.
  if (!root || !equalStructuredValues(root.warnings ?? [], priorCadence?.warnings ?? []) ||
      root.span.start !== start || root.span.end !== end || root.consumedTokenIndices.length !== end - start) return;
  const u = root.synsem.cont.utterance;
  if (u && (u.pending || u.members.length !== 1)) return;
  const s = u ? u.members[0].synsem : root.synsem;
  const owns = (s: HpsgSynsem) => {
    const ref = s.head.method?.doseReference, time = s.head.schedule;
    if (object) {
      if (!ref || ref.argument !== object || selectedActionOrigin(ref.frame) !== consumer) return false;
    } else if (ref || s.valence.instructionActions?.[1]?.args.some(a => a.role === AdviceArgumentRole.Object)) return false;
    if (calendar) {
      const authored = s.valence.instructionActions?.[1]?.args;
      return !!selected && !!authored && authored.indexOf(selected) >= 0 && ownsPreparedProcedure(s, receipt);
    }
    if (!first) return (bareTimedRecipient && !!time && !time.when?.length && !time.timeOfDay?.length ||
        !time || !!duration && !time.when && !time.period && !time.frequency) && ownsPreparedProcedure(s, receipt);
    const recurrence = priorCadence?.synsem.head.schedule ?? first.synsem.head.schedule!;
    const event = s.cont.eventSelections?.find(e => e.start === body && e.end === timeEnd &&
      e.coordination === kind && e.owner && selectedActionOrigin(e.owner) === consumer);
    if (!time || time.period !== recurrence.period || time.periodUnit !== recurrence.periodUnit ||
        !time.sourceRanges?.some(r => r.start === context.tokens[body].sourceStart &&
          r.end === context.tokens[timeEnd - 1].sourceEnd) ||
        !event || event.daughters.length !== members.length) return false;
    const alternatives = kind === "disjunction";
    if ((alternatives ? time.eventAlternatives : time.when)?.length !== members.length) return false;
    for (let i = 0; i < members.length; i++) {
      const item = members[i], daughter = event.daughters[i];
      if (daughter.start !== item.span.start || daughter.end !== item.span.end) return false;
      const when = item.synsem.head.schedule!.when!;
      if (alternatives ? !equalStructuredValues(time.eventAlternatives![i], { when }) :
          time.when![i] !== when[0]) return false;
    }
    return ownsPreparedProcedure(s, receipt);
  };
  if (owns(s)) return { root, owns, measured: undefined };
}

/** A completed prepared consumer can receive an original marked Calendar
 * exclusion. The Hold is a distinct Action; neither its Day nor its
 * condition may be taken as an unqualified recipient Time. */
export function selectedMarkedWeekdayHold(context: HpsgClauseContext, starts: Inventory, stop: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, authoredClockPair = false) {
  if (!stop || stop >= context.limit - 1) return;
  const edge = sole(starts[stop], sign => terminalDelimiter(sign) && (!!sign.synsem.cont.coordinationMarker?.implicit ||
    authoredClockPair && !!sign.synsem.cont.instructionRelationMarkers?.some(link => link.kind === "then" && link.implicit)));
  if (!edge) return;
  const hold = withholdingHead(starts[edge.span.end]);
  if (!hold || !selectsHoldCalendar(hold) || hold.warnings?.length) return;
  const held = hold.synsem.valence.instructionWithholding![0];
  if (!(held.target.when?.length || authoredClockPair && held.target.quantifier === "both") || held.target.dose || held.target.timeOfDay || held.target.clockLimit || held.target.site) return;
  const days = governedWeekdays(starts, hold.span.end, context.limit);
  if (!days) return;
  const day = sole(starts[days.firstDay], candidate => candidate.span.end === days.last &&
    candidate.synsem.head.schedule?.dayOfWeek?.length === 1);
  const weekday = day?.synsem.head.schedule?.dayOfWeek?.[0];
  if (!day || !weekday) return;
  const closing = days.last < context.limit ? sole(starts[days.last], terminalDelimiter) : undefined;
  if ((closing?.span.end ?? days.last) !== context.limit) return;
  const calendar = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine(days.governor, day);
  const selected = calendar && orderedRightOperands(adjacent, context, "ordinal").combine(hold, calendar);
  const attached = selected?.synsem.valence.instructionWithholding;
  if (!selected || attached?.length !== 1 ||
      selectedActionOrigin(attached[0].frame) !== selectedActionOrigin(held.frame)) return;
  const marked = compileDaughterPlan(markedAdjunctRule(), context).combine(edge, selected, undefined, "port");
  if (marked) return { marked, closing, weekday, owner: selectedActionOrigin(held.frame) };
}

export function applyPreparedWeekdayHold(context: HpsgClauseContext, source: HpsgSign,
  hold: NonNullable<ReturnType<typeof selectedMarkedWeekdayHold>>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const join = orderedRightOperands(utterance, context, "ordinal").combine;
  const joined = join(source, hold.marked);
  return joined && hold.closing ? join(joined, hold.closing) : joined;
}

function preparedCalendarRestriction(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const stop = exactSourceTokenIndex(context.tokens, "ends", transfer.consumer.span.end) + 1;
  const hold = selectedMarkedWeekdayHold(context, starts, stop, adjacent);
  const prepared = hold && preparedIngestion(context, starts, transfer, adjacent, utterance, stop);
  const before = prepared?.root.synsem.head.schedule;
  if (!hold || !prepared || !before) return;
  const positions = before.when ?? before.eventAlternatives?.map(event => event.when?.length === 1 ? event.when[0] : undefined);
  if (!positions?.length || positions.some(point => !point) ||
      (before.dayOfWeek?.length ? before.dayOfWeek.indexOf(hold.weekday) < 0 :
        !transfer.priorCadence || before.period !== 1 || before.periodUnit !== "d")) return;
  const result = applyPreparedWeekdayHold(context, prepared.root, hold, utterance);
  const u = result?.synsem.cont.utterance;
  if (positions.length > 1) {
    // Only the original marked receiver decides which member a weekday
    // restriction selects. Its completed group must retain local cadence
    // and every real choice relation, with one original withholding owner.
    if (!transfer.priorCadence || !transfer.preparer.args.some(arg =>
          (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
          !!arg.relation && !!arg.span && (arg.coding?.code || arg.conceptId)) ||
        !result || result.warnings?.length || !closedRoot(result, context.limit) ||
        !u || u.pending || u.members.length !== positions.length || u.links.length + 1 !== positions.length) return;
    const choice = before.eventAlternatives?.length ? u.members[0].choice : undefined;
    if (before.eventAlternatives?.length && !choice ||
        u.links.some(link => link.kind !== (choice ? "alternative" : "coordination"))) return;
    const branches = new Set<string>();
    const signed = hold.marked.synsem;
    const adjunct = signed.cont.clinicalAdjunct, target = adjunct?.conditionTarget;
    if (!adjunct || !target) return;
    // The projected row already excludes the Day. Check its original
    // position independently, then compare the selected Day complement.
    const positionTarget = { ...target, excludedWeekdays: undefined };
    const original = prepared.root.synsem;
    const excluded = [hold.weekday];
    const remaining = selectCalendarRestriction(before, { ...adjunct, excludedWeekdays: excluded },
      original.valence.temporal?.constraints)?.dayOfWeek;
    let held = 0;
    for (let i = 0; i < u.members.length; i++) {
      const row = u.members[i], s = row.synsem, time = s.head.schedule, amount = s.head.dose;
      const binding = amount?.actionBinding, actions = s.valence.instructionActions;
      const scope = s.cont.clinicalAdjunct;
      const selected = eventCalendarTargetMatches(positionTarget, row, false, signed);
      const signedAction = actions?.[2];
      if (row.allowance || (choice ? !row.choice || row.choice.groupId !== choice.groupId ||
        branches.has(row.choice.branchId) : !!row.choice)) return;
      if (row.choice) branches.add(row.choice.branchId);
      if (!binding?.administration || binding.argument !== transfer.binding.argument ||
          selectedActionOrigin(binding.frame) !== transfer.preparer ||
          selectedActionOrigin(binding.administration) !== transfer.consumer ||
          !amount || amount.value !== transfer.dose.value || amount.unit !== transfer.dose.unit ||
          !equalStructuredValues(amount.range, transfer.dose.range) ||
          !time || time.when?.length !== 1 || time.when[0] !== positions[i] ||
          time.period !== before.period || time.periodUnit !== before.periodUnit || time.frequency !== 1 ||
          !equalStructuredValues(time.dayOfWeek, selected ? remaining : before.dayOfWeek) ||
          !equalStructuredValues(time.sourceRanges, before.sourceRanges) ||
          !equalStructuredValues(s.head.route, original.head.route) ||
          !equalStructuredValues(s.valence.site, original.valence.site) ||
          !equalStructuredValues(scope?.excludedWeekdays, selected ? excluded : undefined) ||
          !actions || actions.length !== (signedAction ? 3 : 2) ||
          selectedActionOrigin(actions[0]) !== transfer.preparer || selectedActionOrigin(actions[1]) !== transfer.consumer ||
          (selected && !signedAction || signedAction && (selectedActionOrigin(signedAction) !== hold.owner ||
            !equalStructuredValues(scope?.conditionTarget, target)))) return;
      if (selected) held++;
    }
    return held === 1 ? result : undefined;
  }
  if (before.when?.length !== 1 || !before.dayOfWeek?.length) return;
  const actual = u?.members[0]?.synsem, binding = actual?.head.dose?.actionBinding;
  if (!result || result.warnings?.length || result.consumedTokenIndices.length !== context.limit ||
      !u || u.pending || u.members.length !== 1 || !actual || !binding?.administration ||
      binding.argument !== transfer.binding.argument || selectedActionOrigin(binding.frame) !== transfer.preparer ||
      selectedActionOrigin(binding.administration) !== transfer.consumer ||
      actual.cont.clinicalAdjunct?.excludedWeekdays?.length !== 1 ||
      actual.cont.clinicalAdjunct.excludedWeekdays[0] !== hold.weekday ||
      actual.valence.instructionActions?.length !== 3 ||
      selectedActionOrigin(actual.valence.instructionActions[2]) !== hold.owner) return;
  return result;
}

/** A selected Hold only reaches its original matching Daypart. Reuse the
 * already closed preparation and the ordinary conditional Utterance receiver. */
function preparedSelectedDaypartRestriction(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const {limit, tokens} = context, stop = exactSourceTokenIndex(tokens, "ends", transfer.consumer.span.end) + 1;
  if (stop <= transfer.head.span.end || stop >= limit - 1) return;
  const marker = sole(starts[stop], terminalDelimiter), start = marker?.span.end ?? stop;
  const terminal = sole(starts[limit - 1], sign => sign.span.end === limit && terminalDelimiter(sign));
  const end = terminal?.span.start ?? limit;
  const adjacentPlan = orderedRightOperands(adjacent, context, "ordinal");
  const join = orderedRightOperands(utterance, context, "ordinal").combine;
  let prepared: ReturnType<typeof preparedIngestion>, result: HpsgSign | undefined;
  let asked = false;
  for (const { sign } of starts[start] ?? []) {
    const held = sign?.synsem.valence.instructionWithholding, hold = held?.[0], target = hold?.target;
    if (!sign || sign.span.end >= end || held?.length !== 1 || !hold || hold.adviceOnly ||
        sign.warnings?.length || !target || !(target.when?.length === 1 && Object.keys(target).length === 1 ||
          simpleNamedPosition(target)) ||
        target.excludedDates?.length || target.excludedWeekdays?.length || target.timeOfDay?.length ||
        target.condition || target.durationBounded ||
        hold.frame.span.start !== tokens[start].sourceStart) continue;
    const tail = terminalRestriction(context, starts, sign);
    const guard = hold.frame.span.end === tokens[sign.span.end - 1].sourceEnd ? sole(starts[sign.span.end], g =>
      g.type === "medication-guard-phrase" && (g.span.end === end || !!tail?.follow && tail.predicate === g) &&
      !!g.synsem.valence.instructionCondition?.clinicalCondition &&
      g.synsem.valence.instructionCondition.relation === AdviceRelation.If) : undefined;
    const condition = guard?.synsem.valence.instructionCondition?.clinicalCondition;
    const day = !guard && target.when?.length === 1 && Object.keys(target).length === 1 &&
      selectsHoldCalendar(sign) && (sole(starts[sign.span.end], source =>
        source.type === "schedule-sign" && source.span.end === end &&
        source.synsem.head.schedule?.dayOfWeek?.length === 1) ??
        governedWeekdayOperand(context, starts, sign.span.end, end, adjacent));
    const weekdays = day ? day.synsem.head.schedule?.dayOfWeek : undefined;
    const weekday = weekdays?.length === 1 ? weekdays[0] : undefined;
    const operand = guard || day;
    const scoped = operand && adjacentPlan.combine(sign, operand);
    if (!scoped) continue;
    if (guard) {
      const selected = scoped.synsem.valence.instructionConditionAntecedents;
      if (!condition || selected?.length !== 1 || selected[0].frames?.length !== 1 ||
          selectedActionOrigin(selected[0].frames[0]) !== selectedActionOrigin(hold.frame) ||
          !equalStructuredValues(selected[0].clinicalCondition, condition)) continue;
    } else {
      // The bare and governed Day both need the same original signed
      // Calendar receiver as the marked form. It cannot qualify the
      // preceding Drink or become a second Time for its other position.
      const clinical = scoped.synsem.cont.clinicalAdjunct;
      const actual = scoped.synsem.valence.instructionWithholding;
      // A governed Calendar owns the governor as well as the nominal.
      const selectedRange = day && day.type === "head-marker-phrase" ?
        [{ start: tokens[day.span.start].sourceStart, end: tokens[day.span.end - 1].sourceEnd }] :
        day ? day.synsem.head.schedule?.sourceRanges : undefined;
      if (!day || !weekday || !clinical?.conditionTarget || actual?.length !== 1 ||
          selectedActionOrigin(actual[0].frame) !== selectedActionOrigin(hold.frame) ||
          !equalStructuredValues(clinical.conditionTarget.when, target.when) ||
          !equalStructuredValues(clinical.conditionTarget.excludedWeekdays, [weekday]) ||
          !equalStructuredValues(clinical.localRanges, selectedRange)) continue;
    }
    if (!asked) {
      asked = true;
      prepared = preparedIngestion(context, starts, transfer, adjacent, utterance, stop);
    }
    const before = prepared?.root.synsem.head.schedule;
    if (!prepared || !before?.when || before.when.length < 2 || !before.dayOfWeek?.length) return;
    const remaining = weekday && before.dayOfWeek.indexOf(weekday) >= 0
      ? before.dayOfWeek.filter(day => day !== weekday) : undefined;
    if (weekday && !remaining?.length) continue;
    let restriction = scoped;
    const follow = guard && tail?.follow && tail.predicate === guard ? tail.follow : undefined;
    if (follow && tail?.closing) {
      const close = tail.closing;
      let selected: HpsgSign | undefined, ambiguous = false;
      // The original marked follow-up closes its own Action before
      // entering the same guarded source, never the morning recipient.
      for (const { sign: local } of starts[close.span.end] ?? []) {
        const actual = local?.synsem.valence.instructionActions;
        if (!local || local.span.end !== follow.end || actual?.length !== 1 ||
            selectedActionOrigin(actual[0]) !== follow.owner) continue;
        const marked = adjacentPlan.combine(close, local);
        const closed = marked && adjacentPlan.combine(scoped, marked);
        if (!closed) continue;
        if (selected && !equalStructuredValues(selected.synsem, closed.synsem)) { ambiguous = true; break; }
        selected ??= closed;
      }
      if (!selected || ambiguous) continue;
      restriction = selected;
    }
    const body = marker ? compileDaughterPlan(markedAdjunctRule(), context).combine(marker, restriction, undefined, "port") : restriction;
    const combined = body && join(prepared.root, body);
    const complete = terminal && combined ? join(combined, terminal) : combined;
    const reading = complete?.synsem.cont.utterance;
    if (!complete || complete.span.end !== limit || complete.consumedTokenIndices.length !== limit ||
        complete.warnings?.length || !reading || reading.pending || reading.members.length !== before.when.length) continue;
    let matchingPositions = 0;
    const owns = reading.members.every((row, index) => {
      const value = row.synsem, dose = value.head.dose, time = value.head.schedule, binding = dose?.actionBinding;
      const actions = value.valence.instructionActions;
      const heldHere = eventCalendarTargetMatches(target, row, false, scoped.synsem);
      if (heldHere) matchingPositions++;
      const adjunct = value.cont.clinicalAdjunct, actual = adjunct?.condition;
      return !row.choice && !row.allowance && !!dose && !!binding?.administration &&
        binding.argument === transfer.binding.argument && selectedActionOrigin(binding.frame) === transfer.preparer &&
        selectedActionOrigin(binding.administration) === transfer.consumer &&
        dose.unit === transfer.dose.unit && dose.value === transfer.dose.value &&
        equalStructuredValues(dose.range, transfer.dose.range) &&
        time?.when?.length === 1 && time.when[0] === before.when![index] &&
        equalStructuredValues(time.dayOfWeek, heldHere && remaining ? remaining : before.dayOfWeek) &&
        time.period === before.period && time.periodUnit === before.periodUnit &&
        equalStructuredValues(time.duration, before.duration) &&
        equalStructuredValues(value.head.route, prepared!.root.synsem.head.route) &&
        !value.valence.prn && actions?.length === (heldHere ? 3 + (follow ? 1 : 0) : 2) &&
        selectedActionOrigin(actions[0]) === transfer.preparer && selectedActionOrigin(actions[1]) === transfer.consumer &&
        (heldHere ? selectedActionOrigin(actions[2]) === selectedActionOrigin(hold.frame) &&
          (weekday ? !actual && equalStructuredValues(adjunct?.excludedWeekdays, [weekday]) &&
            equalStructuredValues(adjunct?.conditionTarget?.when, target.when) &&
            equalStructuredValues(adjunct?.conditionTarget?.excludedWeekdays, [weekday])
            : actual?.kind === "not" && equalStructuredValues(actual.condition, condition))
          : !actual && (!weekday || !adjunct?.excludedWeekdays?.length));
    });
    if (!owns || matchingPositions !== 1 || follow && (!tail || !ownsPreparedRestriction(complete, transfer, tail, () => true))) continue;
    // Lexical variants of the same full selected Hold can reach this
    // exact owner through two original Action heads. Both have already
    // proved the same full clinical scope; retain the ordinary score.
    if (!result || result.score < complete.score) result = complete;
  }
  return result;
}

/** The preparer supplies a measured Amount. An administration may select
 * its own quantity first. Recurrence and indication qualify the same
 * Action in either order. A following count limits that Action. */
function indicatedTransfer(context: HpsgClauseContext, starts: Inventory,
  transfer: NonNullable<ReturnType<typeof preparedTransfer>>,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>, end: number) {
  const { binding, head, edge, preparer, consumer } = transfer;
  const start = transfer.preparation.span.start;
  if (binding.administration || transfer.dose.unresolvedAmount) return;
  const measured = sole(starts[head.span.end], s => s.type === "dose-sign" &&
    !!s.synsem.head.dose?.actionBinding);
  const own = measured?.synsem.head.dose?.actionBinding;
  if (own && (own.preparation || own.administration || selectedActionOrigin(own.frame) !== consumer ||
      consumer.args.indexOf(own.argument) < 0)) return;
  const after = measured?.span.end ?? head.span.end;
  const route = sole(starts[after], s => s.type === "route-sign" && !!s.synsem.head.route?.sourceRange);
  const body = route?.span.end ?? after;
  const time = sole(starts[body], s => !!s.synsem.head.schedule?.sourceRanges?.length);
  const temporal = time?.synsem.head.schedule;
  const interval = !!temporal?.period && !temporal.when && !temporal.timeOfDay &&
    !temporal.dayOfWeek && !temporal.frequency && !!time?.synsem.valence.temporal?.independentCadence;
  if (time && !(temporal?.when || temporal?.frequency || temporal?.dayOfWeek || temporal?.timeOfDay || interval)) return;
  const link = time && sole(starts[time.span.end], s => s.synsem.cont.coordinationMarker?.coordination === "conjunction");
  const other = link && sole(starts[link.span.end], s => !!s.synsem.head.schedule?.when);
  const at = other?.span.end ?? time?.span.end ?? body;
  const candidate = sole(starts[at], s => !!(s.synsem.valence.prn || s.synsem.valence.instructionCondition?.prnReading));
  if (!candidate) return;
  const indicationEnd = candidate.span.end;
  const later = !time ? sole(starts[indicationEnd], s => !!s.synsem.valence.temporal?.independentCadence &&
    !!s.synsem.head.schedule?.period && !!s.synsem.head.schedule.sourceRanges?.length) : undefined;
  const stop = later?.span.end ?? indicationEnd;
  const delimiter = sole(starts[stop], implicitCoordinationDelimiter);
  const max = sole(starts[delimiter?.span.end ?? stop], s => !!s.synsem.head.schedule?.countMax);
  if ((max?.span.end ?? stop) !== end || max &&
      !max.synsem.valence.temporal?.constraints?.some(c => c.value.countMax === max.synsem.head.schedule!.countMax &&
        c.sourceRange === max.synsem.head.schedule!.sourceRanges?.[0])) return;
  const need = postposedNeed(starts, at, false, delimiter || later ? undefined : max);
  if (!need) return;
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    const {head: h, valence: v} = sign.synsem;
    for (const action of v.instructionActions ?? []) {
      const origin = selectedActionOrigin(action);
      if (origin !== preparer && origin !== consumer) return;
    }
    if (h.dose?.actionBinding && sign !== measured &&
        h.dose.actionBinding.argument !== binding.argument || h.schedule && i < body ||
        v.prn && (i < at || sign.span.end > indicationEnd) ||
        v.instructionCondition && i !== at) return;
  }
  const times = time && !other ? [time] : [];
  if (later) times.push(later);
  if (max) times.push(max);
  const receipt = { start, end, edge, preparer, consumer, binding, measured, times, need,
    extendedAmount: transfer.extendedAmount,
    route: route?.synsem.head.route ?? head.synsem.head.route };
  // The explicit recipient selects its own Amount and local qualifiers;
  // the preparation supplies its Amount only through the original Action link.
  const combine = orderedRightOperands(adjacent, context, "port").combine;
  let recipient: HpsgSign | undefined = head;
  for (const operand of [measured, route, time, link, other, need, later]) {
    if (operand) recipient = combine(recipient, operand);
    if (!recipient) return;
  }
  const marked = combine(edge, recipient);
  let root = marked && combine(transfer.preparation, marked);
  if (root && max) {
    if (delimiter) {
      const limit = compileDaughterPlan(markedAdjunctRule(), context).combine(delimiter, max, undefined, "port");
      root = limit && compileDaughterPlan(utterance, context).combine(root, limit, undefined, "port");
    } else root = combine(root, max);
  }
  if (!root || root.warnings?.length || !closedRoot(root, end, start)) return;
  const u = root.synsem.cont.utterance;
  if (u && (u.pending || u.members.length !== 1)) return;
  const s = u ? u.members[0].synsem : root.synsem;
  const owns = (s: HpsgSynsem) => {
    if (!ownsPreparedProcedure(s, receipt)) return false;
    if (!other || !time || !temporal) return true;
    const actual = s.head.schedule, right = other.synsem.head.schedule;
    return !!temporal.when && !!right?.when && !!actual &&
      actual.period === temporal.period && actual.periodUnit === temporal.periodUnit &&
      equalStructuredValues(actual.when, temporal.when.concat(right.when)) &&
      !!actual.sourceRanges?.some(r => r.start === context.tokens[body].sourceStart &&
        r.end === context.tokens[at - 1].sourceEnd) &&
      !!s.cont.eventSelections?.some(e => e.start === body && e.end === at && e.coordination === "conjunction" &&
        e.daughters.length === 2 && e.daughters[0].end === time.span.end &&
        e.daughters[1].start === other.span.start);
  };
  if (owns(s)) return { root, measured, owns };
}

/** A proved preparer and consumer close their local transfer before
 * the next lexical program boundary. No earlier preparation can supply
 * the next consumer's Amount across that boundary. */
/** An independently signed preparation can itself own the authored
 * timing. The same qualifying daughters are used even when no consuming
 * Method was written; this does not synthesize a consumer. */
function locallyTimedPreparation(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  let selected: HpsgSign | undefined;
  let plan: ProcedurePartners | undefined;
  for (const { sign } of starts[0] ?? []) {
    const sem = sign?.synsem, binding = sem?.head.dose?.actionBinding;
    const frame = sem?.valence.instructionActions?.[0];
    if (!sign || !binding?.preparation || binding.administration || !frame ||
        sign.span.end >= context.limit || sign.warnings?.length || sem?.valence.instructionActions?.length !== 1 ||
        frame !== binding.frame || frame.polarity || frame.modality ||
        !binding.argument.span || binding.argument.span.end > sign.tokens[sign.tokens.length - 1].sourceEnd) continue;
    // A lexical preparation can contain an opaque Object around its known
    // Amount. An attested constituent inside that undischarged nominal can
    // independently refine its meaning; the time suffix proves no uniqueness.
    const amountRange = binding.argument.span;
    if (frame.args.some(arg => arg !== binding.argument && arg.span?.start === amountRange.start &&
        arg.span.end > amountRange.end && (arg.role === AdviceArgumentRole.Object ||
        arg.role === AdviceArgumentRole.Theme))) continue;
    let local = true;
    let cadenceEnd = 0, cadenceCount: number | undefined;
    for (let i = sign.span.end; local && i < context.limit; i++) for (const { sign: lexical } of starts[i] ?? []) {
      const timing = lexical?.synsem.head.schedule, temporal = lexical?.synsem.valence.temporal;
      if (lexical && timing?.frequency !== undefined && temporal?.independentCadence &&
          lexical.span.end > cadenceEnd) {
        cadenceEnd = lexical.span.end;
        cadenceCount = timing.frequency;
      }
      const dose = lexical?.synsem.head.dose;
      // A bare numeral inside the exact declared cadence is an alias
      // for its count. A named or separately signed Dose is never local
      // merely because its number happens to match that frequency.
      const countAlias = lexical && dose && !dose.defaulted && !dose.actionBinding && !dose.unit && !dose.range &&
        !dose.clinicalQuantity && !dose.comparator && !dose.unresolvedAmount &&
        dose.value === cadenceCount && lexical.span.end < cadenceEnd;
      if (!lexical || lexical.warnings?.length || lexical.synsem.nonlocal?.scopeRequirements?.length ||
          dose && !countAlias || lexical.synsem.head.method ||
          lexical.synsem.valence.instructionActions?.length || lexical.synsem.valence.instructionCondition ||
          lexical.synsem.valence.instructionReferences?.length) { local = false; break; }
    }
    if (!local) continue;
    const times: HpsgSign[] = [];
    const complete = appendPreparedQualifiers(context, plan ??= orderedRightOperands(adjacent, context, "port"),
      starts, sign, context.limit, times, undefined);
    const actual = complete?.synsem.head.dose?.actionBinding;
    if (!complete || complete.span.end !== context.limit || complete.consumedTokenIndices.length !== context.limit ||
        !actual?.preparation || actual.administration || actual.argument !== binding.argument ||
        selectedActionOrigin(actual.frame) !== selectedActionOrigin(frame) ||
        complete.synsem.valence.instructionActions?.length !== 1 || !times.length) continue;
    let provesTiming = true;
    for (const time of times)
      if (!ownsPreparedTiming(time, complete.synsem)) { provesTiming = false; break; }
    if (!provesTiming) continue;
    if (selected && !equalSynsemMeaning(selected.synsem, complete.synsem)) return;
    if (!selected || complete.score > selected.score) selected = complete;
  }
  return selected;
}

/** Prepared use can be unmarked when the actual adjacent qualified Method
 * accepts the preparer's exact Amount. Unify the two closed constituents;
 * an independent, untimed or competing recipient keeps its chart reading. */
function adjacentTimedPreparedUse(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const preparation = selectedPreparation(starts, 0);
  const binding = preparation?.synsem.head.dose?.actionBinding;
  if (!preparation || !binding || binding.administration ||
      preparation.synsem.head.dose?.unresolvedAmount || preparation.warnings?.length) return;
  const preparer = selectedActionOrigin(binding.frame);
  let head = selectedPreparedMethod(starts, preparation.span.end);
  const priorTime = head ? undefined : sole(starts[preparation.span.end], sign =>
    preparedTimeOperand(sign) && sign.synsem.valence.temporal?.independentCadence !== undefined &&
    !!selectedPreparedMethod(starts, sign.span.end));
  if (priorTime) head = selectedPreparedMethod(starts, priorTime.span.end);
  if (!head || head.span.end >= context.limit || head.synsem.head.method?.supportVerb || head.warnings?.length) return;
  const consumer = selectedActionOrigin(head.synsem.valence.instructionActions![0]);
  if (preparer.force !== AdviceForce.Sequence || preparer.polarity || preparer.modality ||
      consumer.force !== AdviceForce.Sequence || consumer.polarity || consumer.modality) return;
  const plan = orderedRightOperands(adjacent, context, "port");
  const times: HpsgSign[] = [];
  const use = appendPreparedQualifiers(context, plan, starts, head, context.limit, times, undefined);
  if (!use || !times.length || use.warnings?.length) return;
  const source = priorTime ? plan.combine(preparation, priorTime) : preparation;
  if (!source || priorTime && !ownsPreparedTiming(priorTime, source.synsem)) return;
  if (priorTime) times.unshift(priorTime);
  const root = plan.combine(source, use);
  if (!root || root.warnings?.length || root.span.start !== 0 || root.span.end !== context.limit ||
      root.consumedTokenIndices.length !== context.limit || root.synsem.nonlocal?.scopeRequirements?.length ||
      root.synsem.cont.utterance) return;
  const receipt = { start: 0, end: context.limit, preparer, consumer, binding, route: use.synsem.head.route, times };
  if (ownsPreparedProcedure(root.synsem, receipt)) return root;
}

/** Keep the original Event list on the selected application Site.
 * Its registered connector decides whether the positions are jointly
 * scheduled or alternatives; neither is another prepared Amount. */
function selectedPreparedApplicationEvents(context: HpsgClauseContext, starts: Inventory,
  head: HpsgSign, owner: AdviceFrame, stop: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, plan: ProcedurePartners, jointTransfer: boolean) {
  const first = sole(starts[head.span.end], sign => sign.type === "event-complement-phrase" &&
    sign.synsem.head.schedule?.when?.length === 1);
  const operands = first && preparedEventOperands(context, starts, first, stop);
  if (!operands || !operands.kind || operands.kind === "conjunction" && !jointTransfer || operands.members.length < 2) return;
  const phrase = preparedEventPhrase(starts, operands);
  const selection = phrase?.synsem.cont.eventSelections?.[0];
  if (!phrase || !selection || selection.coordination !== operands.kind || selection.representation !== "schedule" ||
      selection.owner || selection.condition ||
      (operands.kind === "disjunction" ? !phrase.synsem.head.schedule?.eventAlternatives?.length :
        !phrase.synsem.head.schedule?.when?.length)) return;
  const weekdays = phrase.span.end < stop
    ? governedWeekdayOperand(context, starts, phrase.span.end, stop, adjacent) : undefined;
  if (phrase.span.end < stop && !weekdays) return;
  const local = plan.combine(head, phrase);
  const result = local && (weekdays ? plan.combine(local, weekdays) : local);
  if (!result || result.span.end !== stop || !ownsPreparedTiming(phrase, result.synsem) ||
      weekdays && !ownsPreparedTiming(weekdays, result.synsem) ||
      !result.synsem.cont.eventSelections?.some(event => event.owner && selectedActionOrigin(event.owner) === owner &&
        event.coordination === selection.coordination && event.representation === selection.representation &&
        event.start === selection.start && event.end === selection.end &&
        event.daughters.length === selection.daughters.length)) return;
  return result;
}

/** Complete one registered sequence with each local clause still selected. */
function joinPreparedSiteCadence(context: HpsgClauseContext, left: HpsgSign,
  owns: (value: HpsgSynsem) => boolean, connector: HpsgSign, body: HpsgSign,
  closing: HpsgSign | undefined, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const join = orderedRightOperands(utterance, context, "port").combine;
  const pending = join(connector, body);
  const joined = pending && join(left, pending);
  const complete = joined && closing ? join(joined, closing) : joined;
  const u = complete?.synsem.cont.utterance, edge = u?.links[0];
  const marker = connector.synsem.cont.instructionRelationMarkers![0];
  if (complete && u && !u.pending && u.members.length === 2 && u.members.every(m => !m.choice && !m.allowance) &&
      u.links.length === 1 && edge?.kind === "sequence" && edge.phaseBoundary && !edge.implicit &&
      equalStructuredValues(edge.sourceRange, marker.sourceRange) && owns(u.members[0].synsem) &&
      equalSynsemMeaning(u.members[1].synsem, body.synsem) &&
      closedRoot(complete, context.limit) && !complete.warnings?.length) return complete;
}

/** The measured preparation has one distinct selected consumer. A
 * declared treatment locus must first close on its own cleansing Action,
 * then select that actual application; only the original transfer reads
 * the preparation's Amount. */
function preparedTreatmentLocusProduct(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const { tokens, limit } = context;
  const selected = prepareInstructionCandidates(context).actions;
  let source: (typeof selected)[number] | undefined;
  for (const action of selected) {
    if (!action.dose?.actionBinding?.preparation) continue;
    // This relation transfers one existing Amount. Separate prepared
    // programs compete as their own registered utterance members.
    if (source) return;
    source = action;
  }
  const binding = source?.dose?.actionBinding;
  if (!source || !binding || binding.administration || !source.frame.args.some(a =>
      a.role === AdviceArgumentRole.Destination && !!a.span)) return;
  const start = exactSourceTokenIndex(tokens, "starts", source.frame.span.start);
  const preparation = selectedPreparation(starts, start), origin = selectedActionOrigin(binding.frame);
  if (!preparation || preparation.synsem.head.dose?.actionBinding?.argument !== binding.argument ||
      preparation.span.end >= limit) return;
  const marker = (at: number) => sole(starts[at], s => s.type === "connector-sign" &&
    s.synsem.cont.instructionRelationMarkers?.length === 1 &&
    s.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then && !s.synsem.cont.coordinationMarker);
  const incident = marker(preparation.span.end);
  if (!incident) return;
  const cleanAt = incident.span.end, left = sole(starts[cleanAt], s => s.type === "instruction-sign" &&
    s.span.end === cleanAt + 1 && s.synsem.valence.instructionActions?.length === 1 &&
    s.synsem.valence.instructionActions[0].predicate.semanticClass === "cleanse");
  const cleanser = left?.synsem.valence.instructionActions?.[0];
  const argument = cleanser?.args[0];
  if (!left || !cleanser || cleanser.args.length !== 1 || cleanser.polarity || cleanser.modality ||
      cleanser.force !== AdviceForce.Sequence || argument?.role !== AdviceArgumentRole.Site || !argument.span) return;
  let eventPlan: ProcedurePartners | undefined;
  const plan = orderedRightOperands(adjacent, context, "port");
  const localSite = (at: number, argument: AdviceFrame["args"][number], treatment: boolean) => {
    const article = sole(starts[at], s => s.synsem.cont.eventSyntax?.kind === "modifier" && !!s.synsem.cont.eventSyntax.article);
    const noun = sole(starts[article?.span.end ?? at], s => s.type === "site-sign" && !!s.synsem.valence.site?.range &&
      (!treatment || !!s.synsem.valence.site.treatmentLocus) &&
      s.synsem.valence.site.range.end === argument.span?.end);
    const constituent = noun && article
      ? (eventPlan ??= orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "port")).combine(article, noun)
      : noun;
    const site = constituent?.synsem.valence.site;
    if (site && ownsProcedureSite(argument, site)) return constituent;
  };
  const anatomical = localSite(left.span.end, argument, true);
  const site = anatomical?.synsem.valence.site;
  const clean = anatomical && plan.combine(left, anatomical);
  if (!clean || !site || clean.consumedTokenIndices.length !== clean.span.end - cleanAt ||
      !clean.synsem.valence.site?.actionOwner || selectedActionOrigin(clean.synsem.valence.site.actionOwner) !== selectedActionOrigin(cleanser)) return;
  const edge = marker(clean.span.end);
  const apply = edge && sole(starts[edge.span.end], s => s.type === "method-sign" && !!s.synsem.head.method?.applicationVerb);
  const consumer = apply?.synsem.valence.instructionActions?.[0], closing = sole(starts[limit - 1], terminalDelimiter);
  const end = closing?.span.start ?? limit;
  const amount = consumer?.args.find(a => a.role === AdviceArgumentRole.Amount);
  if (!edge || !apply || !consumer || consumer.polarity || consumer.modality ||
      consumer.force !== AdviceForce.Sequence || consumer.args.some(a =>
        !a.span || a !== amount && a.role !== AdviceArgumentRole.Manner)) return;
  // An application with its own Amount selects the very same locus,
  // but its dose is already saturated before the preparation attaches.
  let head = apply;
  if (amount) {
    const dose = sole(starts[apply.span.end], s => {
      const b = s.synsem.head.dose?.actionBinding;
      return s.type === "dose-sign" && b?.argument === amount && !b.preparation &&
        selectedActionOrigin(b.frame) === selectedActionOrigin(consumer);
    });
    const measured = dose && plan.combine(apply, dose);
    if (!measured || measured.synsem.head.dose?.actionBinding?.argument !== amount) return;
    head = measured;
  }
  const times: HpsgSign[] = [];
  const use = appendPreparedQualifiers(context, plan, starts, head, end, times, undefined, selectedActionOrigin(consumer));
  if (!use || !times.length || !use.synsem.valence.temporal?.recurrenceRanges?.length || !selectedDirectiveClosure(use).closed) return;
  const marked = plan.combine(clean, edge);
  const receiver = marked && plan.combine(marked, use);
  const selectedSite = receiver?.synsem.valence.site;
  if (!receiver || !selectedSite?.administrationOwner || selectedActionOrigin(selectedSite.administrationOwner) !== selectedActionOrigin(consumer) ||
      !equalStructuredValues(selectedSite.range, site.range) || !equalStructuredValues(selectedSite.coding, site.coding) ||
      receiver.consumedTokenIndices.length !== end - cleanAt) return;
  const join = orderedRightOperands(utterance, context, "port").combine;
  let root: HpsgSign | undefined;
  if (amount) {
    const lead = plan.combine(preparation, incident);
    root = lead && plan.combine(lead, receiver);
  } else {
    const pending = join(incident, receiver);
    const joined = pending && join(preparation, pending);
    const u = joined?.synsem.cont.utterance;
    if (!u || u.pending || u.members.length !== 1 || u.links.length || u.adjuncts?.length) return;
    root = selectedUtteranceClauseSigns(joined)?.[0];
  }
  if (!root) return;
  const prefix: { sign: HpsgSign; edge: HpsgSign }[] = [];
  let localMethod = false;
  for (let at = 0; at < preparation.span.start;) {
    let member: HpsgSign | undefined, edge: HpsgSign | undefined;
    // A final procedural Method owns its local Site. Keep the
    // headed reading so the whole ordered prefix can be scoped
    // against the separately bound application.
    const readings = starts[at];
    const method = prefix.length ? sole(readings, s => s.type === "method-sign" &&
      !!s.synsem.head.method?.procedureHead && s.synsem.valence.instructionActions?.length === 1 &&
      s.synsem.valence.instructionActions[0].args.some(a => a.role === AdviceArgumentRole.Site)) : undefined;
    for (const { sign } of readings ?? []) {
      const a = sign?.synsem.valence.instructionActions?.[0];
      if (!sign || !a || sign.synsem.head.dose || sign.warnings?.length || sign.span.end >= preparation.span.start ||
          a.polarity || a.modality || a.force !== AdviceForce.Sequence ||
          sign.synsem.valence.instructionActions?.length !== 1 ||
          (method ? sign !== method : sign.type !== "instruction-sign" && sign.type !== "head-complement-phrase")) continue;
      let source: HpsgSign | undefined = sign;
      const siteArgument = a.args.find(arg => arg.role === AdviceArgumentRole.Site);
      if (siteArgument?.span && siteArgument.span.end > sign.tokens[sign.tokens.length - 1].sourceEnd) {
        // A complete lexical instruction already owns its object.
        // Its local Site must not compete with the later treatment Site.
        if (!method && readings?.some(({ sign: full }) => full?.type === "instruction-sign" &&
            full.tokens[full.tokens.length - 1].sourceEnd === siteArgument.span!.end &&
            full.synsem.valence.instructionActions?.length === 1 &&
            selectedActionOrigin(full.synsem.valence.instructionActions[0]) === selectedActionOrigin(a) &&
            selectedDirectiveClosure(full).closed)) continue;
        const site = localSite(sign.span.end, siteArgument, false);
        source = site && plan.combine(sign, site);
      }
      if (!source || a.args.some(arg => arg.role !== AdviceArgumentRole.Activity && arg.span &&
          arg.span.end > source!.tokens[source!.tokens.length - 1].sourceEnd)) continue;
      const at = source.span.end;
      const head = sole(starts[at], s => s.type === "event-head-sign");
      const phrase = sole(starts[at], s => s.type === "event-complement-phrase");
      const activity = selectedActivity(head, phrase);
      const local = activity ? plan.combine(source, activity.phrase) : method ? source : undefined;
      const link = local && marker(local.span.end), timing = local?.synsem.head.schedule;
      if (!local || !link || link.span.end > preparation.span.start || local.synsem.head.dose ||
          timing && (timing.attachmentClass !== "procedure" || timing.activityTiming?.length !== 1 ||
            !onlyProcedureSourceFields(timing, ["attachmentClass", "activityTiming", "sourceRanges"])) ||
          local.consumedTokenIndices.length !== local.span.end - sign.span.start ||
          !selectedDirectiveClosure(local).closed ||
          method && (link.span.end !== preparation.span.start || !local.synsem.valence.site?.actionOwner ||
            selectedActionOrigin(local.synsem.valence.site.actionOwner) !== selectedActionOrigin(a)) ||
          activity && !local.synsem.cont.eventSelections?.some(x => x.owner && selectedActionOrigin(x.owner) === selectedActionOrigin(a) &&
            x.source.start === activity.event.source.start && x.source.end === activity.event.source.end)) continue;
      if (member && (link !== edge || !equalStructuredValues(member.synsem.valence.site, local.synsem.valence.site) ||
          !equalSynsemMeaning(procedureEventView(member.synsem), procedureEventView(local.synsem)))) return;
      if (!member || local.score > member.score) { member = local; edge = link; }
    }
    if (!member || !edge) return;
    localMethod = !!method;
    prefix.push({ sign: member, edge });
    at = edge.span.end;
  }
  if (localMethod) {
    const body = joinIndependentOperands(prefix.map(p => p.sign), (left, i, right) => {
      const marked = plan.combine(left, prefix[i - 1].edge);
      return marked && plan.combine(marked, right);
    });
    // Scope the local procedure on the complete source, including
    // any terminal punctuation owned by the following recipient.
    const complete = closing ? join(root, closing) : root;
    const tail = complete && join(prefix[prefix.length - 1].edge, complete);
    const linked = body && tail && join(body, tail);
    const selected = selectedUtteranceClauseSigns(linked);
    if (!linked || selected?.length !== 1) return;
    root = linked;
  } else for (let i = prefix.length - 1; i >= 0; i--) {
    const part = prefix[i], lead = plan.combine(part.sign, part.edge);
    root = lead && plan.combine(lead, root);
    if (!root) return;
  }
  const before = root.synsem, b = before.head.dose?.actionBinding;
  const result = closing && !localMethod ? join(root, closing) : root;
  const occurrence = before.valence.instructionActions;
  const transfer = occurrence?.[prefix.length];
  if (!transfer || selectedActionOrigin(transfer) !== origin || transfer.args.indexOf(binding.argument) < 0) return;
  if (!result || result.warnings?.length || !closedRoot(result, limit) ||
      !b || selectedActionOrigin(b.administration ?? b.frame) !== selectedActionOrigin(consumer) ||
      selectedActionOrigin(b.frame) !== (amount ? selectedActionOrigin(consumer) : origin) ||
      b.argument !== (amount ?? binding.argument) ||
      !equalStructuredValues(before.valence.site?.range, site.range) ||
      !equalStructuredValues(before.valence.site?.coding, site.coding) ||
      !occurrence || occurrence.length !== prefix.length + 3 ||
      selectedActionOrigin(occurrence[occurrence.length - 2]) !== selectedActionOrigin(cleanser) ||
      !times.every(t => ownsPreparedTiming(t, before))) return;
  return result;
}

/** The complete local application takes its own Site and authored Time.
 * A closed support Action does not become the preparer's or the
 * application's site. The original reciprocal preparation equation
 * decides whether it can intervene between the selected endpoints. */
export function preparedApplicationProduct(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
  measuredAt: (start: number, end: number) => { end: number; assemble(): HpsgSign | undefined } | undefined,
  cadencedAt?: (marker: HpsgSign, end: number) => HpsgSign | undefined,
  closedSiteAt?: (start: number, end: number) => HpsgSign | undefined,
  locatedAt?: (method: HpsgSign, end: number) => HpsgSign | undefined) {
  return explicitlyLocatedPreparedApplication(context, starts, adjacent, utterance, measuredAt, cadencedAt, 0, locatedAt) ??
    preparedSignedProcedure(context, starts, adjacent, utterance) ??
    preparedTreatmentLocusProduct(context, starts, adjacent, utterance) ??
    (closedSiteAt && preparedCleansingAlternative(context, starts, adjacent, utterance, closedSiteAt));
}

/** A complete preparation can precede an independently authored signed
 * procedure. The marked predicate does not consume its measure or schedule. */
function preparedSignedProcedure(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const preparation = selectedPreparation(starts, 0), dose = preparation?.synsem.head.dose;
  const binding = dose?.actionBinding, owner = binding && selectedActionOrigin(binding.frame);
  if (!preparation || !dose || !binding || !owner || binding.administration || dose.unresolvedAmount ||
      preparation.warnings?.length || preparation.synsem.head.method || preparation.synsem.head.schedule ||
      preparation.synsem.valence.prn || owner.polarity || owner.modality ||
      !selectedDirectiveClosure(preparation).closed) return;
  const edge = sole(starts[preparation.span.end], sign => {
    const m = sign.synsem.cont.coordinationMarker;
    return sign.type === "connector-sign" && m?.coordination === "conjunction" &&
      !m.implicit && !!m.sourceRange && !sign.synsem.cont.instructionRelationMarkers?.length;
  });
  if (!edge) return;
  const delimiter = sole(starts[context.limit - 1], terminalDelimiter), stop = delimiter?.span.start ?? context.limit;
  const join = orderedRightOperands(adjacent, context, "port").combine;
  function independentSigned(sign: HpsgSign) {
    const { head, valence, cont, nonlocal } = sign.synsem, action = valence.instructionActions?.[0];
    const directive = action && intrinsicActionDirective(action);
    return !sign.warnings?.length && !head.method && !head.dose && !head.schedule && !valence.prn &&
      !cont.guard && !cont.condition && !cont.utterance && !cont.clinicalAdjunct && !nonlocal?.scopeRequirements?.length &&
      !valence.instructionCondition && !valence.instructionConditionAntecedents?.length && valence.instructionActions?.length === 1 &&
      action?.polarity === AdvicePolarity.Negate && !action.modality && !!directive?.explicit && !directive.dependent && !directive.complementRelation && !directive.unresolvedCoordinationTail &&
      action.span.start === sign.tokens[0].sourceStart &&
      (!valence.instructionWithholding?.length || valence.instructionWithholding.length === 1 &&
        selectedActionOrigin(valence.instructionWithholding[0].frame) === selectedActionOrigin(action)) ? action : undefined;
  }
  let warning: HpsgSign | undefined;
  for (const { sign } of starts[edge.span.end] ?? []) {
    const authored = sign?.type === "instruction-sign" && independentSigned(sign);
    if (!sign || !authored || sign.span.end > stop ||
        authored.span.end !== context.tokens[stop - 1].sourceEnd) continue;
    const event = sign.span.end < stop && sole(starts[sign.span.end], candidate =>
      candidate.span.end === stop && preparedTimeOperand(candidate));
    const closed = event ? join(sign, event) : sign;
    const action = closed && independentSigned(closed);
    if (!closed || !action || closed.span.end !== stop ||
        closed.consumedTokenIndices.length !== stop - edge.span.end ||
        selectedActionOrigin(action) !== selectedActionOrigin(authored) || !selectedDirectiveClosure(closed).closed) continue;
    if (warning && !equalSynsemMeaning(warning.synsem, closed.synsem)) return;
    warning ??= closed;
  }
  if (!warning) return;
  const source = warning.synsem.valence.instructionActions![0], marker = edge.synsem.cont.coordinationMarker!;
  const marked = join(edge, warning), body = marked && join(preparation, marked);
  const root = body && delimiter ? registeredNativeDaughter(utterance, context, body, delimiter) : body;
  if (!root || !closedRoot(root, context.limit) || root.warnings?.length) return;
  const candidate = root.synsem.cont.utterance;
  const actual = candidate?.members.length === 1 && !candidate.pending && !candidate.links.length
    ? candidate.members[0].synsem : !candidate ? root.synsem : undefined;
  const actions = actual?.valence.instructionActions, link = actual?.valence.instructionCoordinations?.[0];
  if (!actual || actual.head.dose?.actionBinding !== binding || actual.head.schedule ||
      actual.head.method || actual.valence.prn || actions?.length !== 2 ||
      selectedActionOrigin(actions[0]) !== owner || selectedActionOrigin(actions[1]) !== selectedActionOrigin(source) ||
      actions[1].polarity !== source.polarity || !equalStructuredValues(actions[1].args, source.args) ||
      actual.valence.instructionCoordinations?.length !== 1 || !link || link.sourceRange !== marker.sourceRange ||
      link.coordination !== marker.coordination || link.implicit || link.left !== actions[0] || link.right !== actions[1]) return;
  const before = warning.synsem.valence.instructionWithholding, after = actual.valence.instructionWithholding;
  if ((before?.length ?? 0) !== (after?.length ?? 0) || before?.some((scope, i) =>
      selectedActionOrigin(after![i].frame) !== selectedActionOrigin(scope.frame) ||
      after![i].requiresNegation !== scope.requiresNegation ||
      !equalStructuredValues(after![i].target, scope.target))) return;
  return root;
}

/** A closed procedure choice is not itself a prepared recipient. The native
 * right operand first selects its own timed use; only that whole proven
 * operand can select the earlier preparation without acquiring its Amount. */
function preparedCleansingAlternative(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
  closedSiteAt: (start: number, end: number) => HpsgSign | undefined) {
  const prep = selectedPreparation(starts, 0), dose = prep?.synsem.head.dose, binding = dose?.actionBinding;
  if (!prep || !dose || !binding?.preparation || binding.administration || dose.unresolvedAmount ||
      prep.warnings?.length || !selectedDirectiveClosure(prep).closed ||
      !binding.frame.args.some(a => a.role === AdviceArgumentRole.Destination && a.span)) return;
  const leading = sole(starts[prep.span.end], terminalDelimiter);
  if (!leading) return;
  const closing = sole(starts[context.limit - 1], terminalDelimiter), stop = closing?.span.start ?? context.limit;
  const plan = orderedRightOperands(adjacent, context, "port");
  const exterior = orderedRightOperands(utterance, context, "port");
  const start = leading.span.end;
  let marker: HpsgSign | undefined, siteEdge: HpsgSign | undefined;
  for (let i = start + 1; i < stop; i++) {
    const boundary = sole(starts[i], terminalDelimiter);
    if (boundary) { siteEdge = boundary; break; }
    const choice = sole(starts[i], sign => {
      const mark = sign.synsem.cont.coordinationMarker;
      return !!mark?.sourceRange && !mark.implicit && mark.coordination === "disjunction";
    });
    if (!choice) continue;
    if (marker) return;
    marker = choice;
  }
  if (!marker || !siteEdge || marker.span.end >= siteEdge.span.start || siteEdge.span.end >= stop) return;
  const left = closedSiteAt(start, marker.span.start), right = closedSiteAt(marker.span.end, siteEdge.span.start);
  function selectedSite(sign: HpsgSign | undefined, end: number) {
    const frame = sign?.synsem.valence.instructionActions?.[0];
    const site = frame?.args[0], selected = sign && selectedSiteOwnerView(sign.synsem.valence);
    if (!sign || sign.span.end !== end || sign.warnings?.length || sign.synsem.head.dose ||
        sign.synsem.head.schedule || sign.synsem.valence.instructionActions?.length !== 1 ||
        frame?.predicate.semanticClass !== "cleanse" || frame.force !== AdviceForce.Sequence ||
        frame.args.length !== 1 || frame.polarity || frame.modality ||
        site?.role !== AdviceArgumentRole.Site || !site.span || !selected?.ownerAtTail ||
        !(selected.site?.coding || selected.site?.treatmentLocus && selected.site?.range) ||
        !selectedDirectiveClosure(sign).closed) return;
    return frame;
  }
  const first = selectedSite(left, marker.span.start), second = selectedSite(right, siteEdge.span.start);
  if (!left || !right || !first || !second || first.predicate.lemma === second.predicate.lemma) return;
  const linked = plan.combine(marker, right);
  const choice = linked && plan.combine(left, linked);
  const source = marker.synsem.cont.coordinationMarker!.sourceRange;
  const actual = choice?.synsem.valence.instructionCoordinations;
  if (!choice || actual?.length !== 1 || actual[0].coordination !== "disjunction" ||
      !equalStructuredValues(actual[0].sourceRange, source)) return;
  const method = selectedPreparedMethod(starts, siteEdge.span.end);
  const recipient = method?.synsem.valence.instructionActions?.[0];
  if (!method?.synsem.head.method?.supportVerb || !recipient || recipient.polarity || recipient.modality ||
      recipient.args.some(a => a.role === AdviceArgumentRole.Amount)) return;
  const times: HpsgSign[] = [];
  const use = appendPreparedQualifiers(context, plan, starts, method, stop, times, undefined);
  if (!use || !times.length || use.synsem.head.dose || !use.synsem.head.schedule || use.warnings?.length) return;
  const edge = plan.combine(choice, siteEdge);
  const rightClosed = edge && plan.combine(edge, use);
  const marked = rightClosed && exterior.combine(leading, rightClosed);
  const root = marked && exterior.combine(prep, marked);
  const complete = root && closing ? exterior.combine(root, closing) : root;
  const body = complete?.synsem.cont.utterance;
  const frames = complete?.synsem.valence.instructionActions, result = complete?.synsem.head.dose?.actionBinding;
  const group = complete?.synsem.valence.instructionCoordinations;
  if (!complete || !closedRoot(complete, context.limit) || complete.warnings?.length ||
      !body || body.pending || body.members.length !== 1 || body.links.length ||
      result?.argument !== binding.argument || result.preparation !== binding.preparation ||
      result.administration && selectedActionOrigin(result.administration) !== selectedActionOrigin(recipient) ||
      frames?.length !== 4 || group?.length !== 1 || group[0].coordination !== "disjunction" ||
      selectedActionOrigin(group[0].left) !== selectedActionOrigin(first) ||
      selectedActionOrigin(group[0].right) !== selectedActionOrigin(second) ||
      !equalStructuredValues(group[0].sourceRange, source) ||
      !equalStructuredValues(frames[1].args, first.args) || !equalStructuredValues(frames[2].args, second.args) ||
      !equalStructuredValues(complete.synsem.head.schedule, use.synsem.head.schedule)) return;
  const expected = [binding.frame, first, second, recipient];
  for (let i = 0; i < expected.length; i++)
    if (selectedActionOrigin(frames[i]) !== selectedActionOrigin(expected[i])) return;
  return complete;
}

/** Only the actual selected coded anatomical destination licenses
 * transferring a preparation across a new schedule domain. */
function ownsLocatedPreparationRoute(context: HpsgClauseContext, starts: Inventory,
  preparation: HpsgSign, original: AdviceFrame, recipient: HpsgSynsem["valence"]["site"]) {
  return recipient?.routeHint !== undefined && original.args.some(argument => {
    if (argument.role !== AdviceArgumentRole.Destination || !argument.span || !argument.coding?.code) return false;
    const begin = exactSourceTokenIndex(context.tokens, "starts", argument.span.start);
    const last = exactSourceTokenIndex(context.tokens, "ends", argument.span.end);
    if (begin < preparation.span.start || last < begin || last >= preparation.span.end) return false;
    for (let at = begin; at <= last; at++) {
      for (const { sign } of starts[at] ?? []) {
        const site = sign?.synsem.valence.site;
        if (sign?.type === "site-sign" && sign.span.end === last + 1 && site?.range?.end === argument.span.end &&
            !site.locationOnly && !site.lookupRequest?.isProbe && site.routeHint === recipient.routeHint &&
            codingEquivalent(argument.coding, site.coding)) return true;
      }
    }
    return false;
  });
}

export function explicitlyLocatedPreparedApplication(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
  measuredAt: (start: number, end: number) => { end: number; assemble(): HpsgSign | undefined } | undefined,
  cadencedAt?: (marker: HpsgSign, end: number) => HpsgSign | undefined, leading = 0,
  locatedAt?: (method: HpsgSign, end: number) => HpsgSign | undefined) {
  const closing = sole(starts[context.limit - 1], terminalDelimiter);
  let stop = closing?.span.start ?? context.limit;
  const step = (at: number) => sole(starts[at], sign => {
    const { head, valence: v, cont, nonlocal } = sign.synsem, frame = v.instructionActions?.[0];
    return sign.type === "instruction-sign" && !!frame && v.instructionActions?.length === 1 &&
      frame.force === AdviceForce.Sequence && !frame.polarity && !frame.modality &&
      !head.dose && !head.method && !head.schedule && !v.instructionCondition && !v.instructionReferences?.length &&
      !v.prn && !cont.instructionRelationMarkers?.length && !cont.coordinationMarker &&
      !nonlocal?.scopeRequirements?.length && !sign.warnings?.length && selectedDirectiveClosure(sign).closed &&
      frame.span.start === sign.tokens[0].sourceStart && frame.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd;
  });
  const marker = (at: number) => sole(starts[at], sign => sign.type === "connector-sign" &&
    sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
    sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then && !sign.warnings?.length);
  let preparation = selectedPreparation(starts, leading);
  const lead = preparation ? undefined : step(leading), leadLink = lead && marker(lead.span.end);
  if (leadLink) preparation = selectedPreparation(starts, leadLink.span.end);
  const binding = preparation?.synsem.head.dose?.actionBinding;
  if (!preparation || !binding || binding.administration || !selectedDirectiveClosure(preparation).closed) return;
  const original = selectedActionOrigin(binding.frame), prepArgument = binding.argument;
  const plan = orderedRightOperands(adjacent, context, "port");
  // The registered material reference is the longer consuming Method.
  // It stays open until the original measured preparation selects it.
  const transfer = !lead && !binding.administration
    ? preparedTransfer(context, starts, leading, undefined, preparation) : undefined;
  const referenceHead = transfer && sole(starts[transfer.head.span.start], sign => {
    const method = sign.synsem.head.method, frame = sign.synsem.valence.instructionActions?.[0];
    const argument = frame?.args[0];
    return sign.type === "head-complement-phrase" && !sign.warnings?.length &&
      !!method?.requiresPreparation && !!method.applicationVerb &&
      !!frame && selectedActionOrigin(frame) === transfer.consumer &&
      argument?.role === AdviceArgumentRole.Object && !!argument.span &&
      argument.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
      !!registeredMedicationMaterialReference(argument);
  });
  let link = marker(preparation.span.end) ?? (referenceHead ? transfer?.edge : undefined);
  // A complete independent prelude can precede a located preparation
  // whose own recurrence closes before its explicitly authored Then.
  const selected = !link && lead && leadLink && terminalDelimiter(leadLink) &&
    preparedTransfer(context, starts, preparation.span.start, adjacent, preparation);
  const timed = selected && selected.priorCadence && selected.sequence &&
    !selected.sequence.synsem.cont.instructionRelationMarkers?.[0]?.implicit
    ? { transfer: selected, cadence: selected.priorCadence, sequence: selected.sequence } : undefined;
  if (timed) {
    preparation = timed.transfer.preparation;
    link = timed.sequence;
  }
  const support: { action: AdviceFrame; sign: HpsgSign; link: HpsgSign }[] = [];
  let sequel: { link: HpsgSign; body: HpsgSign } | undefined;
  while (link && link.span.end < stop) {
    if (referenceHead && link === transfer?.edge) break;
    const sign = step(link.span.end);
    if (!sign) break;
    const nextLink = marker(sign.span.end);
    // A terminal delimiter cannot introduce another preparation step.
    if (!nextLink || nextLink.span.end >= stop) break;
    if (!support.length && (!lead || lead.synsem.valence.instructionActions![0].predicate.semanticClass === "prepare") &&
        link.synsem.cont.instructionRelationMarkers![0].implicit &&
        !nextLink.synsem.cont.instructionRelationMarkers![0].implicit &&
        starts[link.span.end]?.some(({ sign: head }) => head?.type === "method-sign" && !!head.synsem.head.method?.applicationVerb)) {
      const body = cadencedAt?.(nextLink, stop);
      if (body?.span.end === stop && (!lead || !!body.synsem.valence.prn?.enabled)) {
        sequel = { link: nextLink, body };
        stop = sign.span.end;
        break;
      }
    }
    support.push({ action: selectedActionOrigin(sign.synsem.valence.instructionActions![0]), sign, link });
    link = nextLink;
  }
  if (!link || link.span.end >= stop) return;
  const start = link.span.end;
  const reference = link === transfer?.edge ? referenceHead : undefined;
  const referenceArgument = reference?.synsem.valence.instructionActions?.[0]?.args[0];
  const method = reference ?? sole(starts[start], sign => sign.type === "method-sign" && !!sign.synsem.head.method?.applicationVerb);
  const authored = method?.synsem.valence.instructionActions?.[0];
  if (!method || !authored) return;
  const consumer = selectedActionOrigin(authored);
  if (consumer.polarity || consumer.modality || consumer.force !== AdviceForce.Sequence) return;
  const ownAmount = consumer.args.find(arg => arg.role === AdviceArgumentRole.Amount);
  const measured = ownAmount && measuredAt(start, stop);
  const site = ownAmount ? undefined : sole(starts[method.span.end], sign => !!sign.synsem.valence.site?.range);
  const useHead = site ? plan.combine(method, site) : undefined;
  let locatedUse: HpsgSign | undefined;
  const completeLocatedUse = () => locatedUse = locatedAt?.(method, stop);
  const completeUse = !useHead && measured?.end !== stop ? completeLocatedUse() : undefined;
  // A new standing Event list can consume the preparation through
  // an actual coded destination on the same treatment route, not an
  // opaque receptacle that might be disposal. Keep the already licensed
  // explicit alternatives on their own original selection.
  const jointTransfer = ownsLocatedPreparationRoute(context, starts, preparation, original, useHead?.synsem.valence.site ?? completeUse?.synsem.valence.site);
  if (reference && !jointTransfer) return;
  const preparedDose = preparation.synsem.head.dose!;
  if (timed && !jointTransfer) return;
  function locusOf(use: HpsgSign) {
    const locus = selectedSiteOwnerView(use.synsem.valence);
    if (!locus.site || !locus.tail || !locus.ownerAtTail || selectedActionOrigin(locus.tail) !== consumer) return;
    const amount = use.synsem.head.dose;
    const ownMeasured = !!ownAmount && amount?.actionBinding?.argument === ownAmount;
    // The newly complete local order must not admit a prepared dose
    // through a different or opaque destination.
    const canTransfer = use === locatedUse
      ? ownsLocatedPreparationRoute(context, starts, preparation!, original, locus.site) : jointTransfer;
    if (use === locatedUse && !ownMeasured && !canTransfer) return;
    for (const { action } of support)
      if (!selectedReciprocalPreparation(action, locus.tail, locus.site, amount) &&
          !((canTransfer || ownMeasured) && selectedResultativePreparation(action))) return;
    return locus.site;
  }
  function bindUse(use: HpsgSign, precedent: HpsgSign, edge: HpsgSign) {
    if (timed) {
      // The original local prelude joins first; that whole recipient is
      // what the registered sequence combines with the located Use.
      if (!lead || !leadLink || support.length || ownAmount) return;
      const join = orderedRightOperands(utterance, context, "port").combine;
      const base = join(leadLink, precedent);
      const preceding = base && join(lead, base);
      const next = join(edge, use);
      const program = preceding && next && join(preceding, next);
      const bodies = program?.synsem.cont.utterance;
      if (!program || !bodies || bodies.pending || bodies.members.length !== 1 || bodies.links.length ||
          bodies.adjuncts?.length) return;
      const root = selectedUtteranceClauseSigns(program)?.[0];
      if (root && ownsPreparedTiming(timed.cadence, root.synsem)) return root;
      return;
    }
    // An intervening procedure carries the preparation on its original
    // registered link; it does not contribute another Amount.
    let left = precedent;
    for (const member of support) {
      const marked = plan.combine(member.link, member.sign);
      const result = marked && plan.combine(left, marked);
      const transported = result?.synsem.head.dose?.actionBinding;
      if (!result || transported?.argument !== prepArgument || transported.administration) return;
      left = result;
    }
    const marked = plan.combine(edge, use);
    let root = marked && plan.combine(left, marked);
    if (!root && reference && edge === transfer?.edge) {
      const following = plan.combine(left, edge);
      root = following && plan.combine(following, use);
    }
    if (!root && !support.length && (!lead || sequel) && edge.synsem.cont.instructionRelationMarkers?.[0]?.implicit &&
        original.args.some(argument => argument.role === AdviceArgumentRole.Destination && !!argument.span)) {
      const join = orderedRightOperands(utterance, context, "port").combine;
      const pending = join(edge, use);
      const linked = pending && join(left, pending), value = linked?.synsem.cont.utterance;
      if (value && !value.pending && value.members.length === 1 && !value.links.length && !value.adjuncts?.length)
        root = selectedUtteranceClauseSigns(linked)?.[0];
    }
    if (root && lead && leadLink) {
      const head = plan.combine(lead, leadLink);
      const tail = plan.combine(leadLink, root);
      root = (head && plan.combine(head, root)) ?? (tail && plan.combine(lead, tail));
    }
    return root;
  }
  if (!ownAmount && useHead) {
    const precedent = preparation, edge = link;
    const calendar = preparedCalendarCourse(context, starts, useHead, consumer, precedent, preparedDose,
      local => locusOf(local) ? bindUse(local, precedent, edge) : undefined, adjacent, utterance);
    if (calendar) return calendar;
  }
  const cutoff = useHead ? exactSourceTokenIndex(context.tokens, "ends", consumer.span.end) + 1 : 0;
  const hold = cutoff && cutoff < stop ? selectedMarkedWeekdayHold(context, starts, cutoff, adjacent) : undefined;
  const signedPositions = hold && useHead &&
    selectedPreparedApplicationEvents(context, starts, useHead, consumer, cutoff, adjacent, plan, jointTransfer);
  const events = signedPositions?.synsem.head.schedule?.eventAlternatives;
  if (signedPositions) stop = cutoff;
  const times: HpsgSign[] = [];
  const calendar = useHead && useHead.span.end < stop
    ? selectedPreparedCalendarTime(context, starts, consumer, useHead.span.end, stop, adjacent) : undefined;
  const use = signedPositions ?? (measured?.end === stop ? measured.assemble() :
    useHead ? calendar ? plan.combine(useHead, calendar.phrase) :
      selectedPreparedApplicationEvents(context, starts, useHead, consumer, stop, adjacent, plan, jointTransfer) ??
        appendPreparedQualifiers(context, plan, starts, useHead, stop, times, undefined) ??
          completeLocatedUse() : completeUse);
  if (!use || use.span.end !== stop || use.synsem.cont.utterance ||
      calendar && !ownsPreparedTiming(calendar.phrase, use.synsem)) return;
  const useEvidence = use, useMeaning = useEvidence.synsem;
  const siteWitness = locusOf(use);
  if (!siteWitness) return;
  const authoredSite = siteWitness, root = bindUse(use, preparation, link);
  if (!root || root.span.start !== leading || root.span.end !== stop || root.consumedTokenIndices.length !== stop - leading ||
      root.synsem.cont.utterance || root.warnings?.length || root.synsem.nonlocal?.scopeRequirements?.length) return;
  const leadOwner = lead && selectedActionOrigin(lead.synsem.valence.instructionActions![0]);
  const recipientDose = ownAmount ? useMeaning.head.dose : preparedDose;
  function owns(value: HpsgSynsem, projected?: { when: readonly EventTiming[]; held?: AdviceFrame }) {
    const dose = value.head.dose, amount = dose?.actionBinding, actual = selectedSiteOwnerView(value.valence);
    const actualSite = projected ? value.valence.site : actual.site;
    const ownsSite = projected ? actualSite?.actionOwner && selectedActionOrigin(actualSite.actionOwner) === consumer : actual.ownerAtTail;
    const actions = value.valence.instructionActions;
    if (!dose || !amount || !recipientDose || !ownsSite || !actions ||
        !equalStructuredValues(actualSite?.range, authoredSite.range) ||
        !equalStructuredValues(actualSite?.coding, authoredSite.coding) ||
        dose.value !== recipientDose.value || dose.unit !== recipientDose.unit ||
        (projected ? !equalStructuredValues(value.head.schedule?.when, projected.when) :
          useMeaning.head.schedule ? !ownsPreparedTiming(useEvidence, value) : !!value.head.schedule) ||
        actions.length !== support.length + (leadOwner ? 3 : 2) + (projected?.held ? 1 : 0)) return false;
    let pos = 0;
    if (leadOwner && selectedActionOrigin(actions[pos++]) !== leadOwner) return false;
    const prep = actions[pos++];
    if (selectedActionOrigin(prep) !== original || prep.args.indexOf(prepArgument) < 0) return false;
    for (const { action } of support) if (selectedActionOrigin(actions[pos++]) !== action) return false;
    if (selectedActionOrigin(actions[pos]) !== consumer ||
        referenceArgument && (value.head.method?.doseReference?.argument !== referenceArgument ||
          !actions[pos].args.some(a => a.role === AdviceArgumentRole.Object &&
            equalStructuredValues(a.span, referenceArgument.span) && !!registeredMedicationMaterialReference(a))) ||
        calendar && actions[pos].args.indexOf(calendar.selected) < 0 ||
        projected?.held && selectedActionOrigin(actions[pos + 1]) !== projected.held) return false;
    return ownAmount ? !amount.preparation && selectedActionOrigin(amount.frame) === consumer &&
      amount.argument === useMeaning.head.dose?.actionBinding?.argument :
      !!amount.administration && amount.argument === prepArgument && selectedActionOrigin(amount.administration) === consumer;
  }
  if (!owns(root.synsem)) return;
  if (sequel) {
    if (sequel.body.synsem.valence.prn?.enabled) {
      const marked = plan.combine(sequel.link, sequel.body);
      const joined = marked && plan.combine(root, marked);
      const local = joined && selectedLocalProcedureIndication(joined, context);
      const original = root.synsem.head.dose?.actionBinding, bound = local?.synsem.head.dose?.actionBinding;
      if (local && original?.argument === bound?.argument && original?.administration === bound?.administration) {
        const join = orderedRightOperands(utterance, context, "port").combine;
        const complete = closing ? join(local, closing) : local;
        if (complete && closedRoot(complete, context.limit) && !complete.warnings?.length) return complete;
      }
    }
    // An earlier preparation step cannot collapse two different Sites.
    const target = sequel.body.synsem.valence.site;
    if (!lead || authoredSite.coding?.code && target?.range &&
        (target.treatmentLocus || target.coding?.code && !codingEquivalent(authoredSite.coding, target.coding)))
      return joinPreparedSiteCadence(context, root, owns, sequel.link, sequel.body, closing, utterance);
    return;
  }
  if (signedPositions && hold) {
    const result = applyPreparedWeekdayHold(context, root, hold, utterance);
    const u = result?.synsem.cont.utterance;
    if (!result || result.warnings?.length || !closedRoot(result, context.limit, leading) || !u || u.pending) return;
    if (!events) {
      const schedule = root.synsem.head.schedule, positions = schedule?.when, days = schedule?.dayOfWeek;
      const target = hold.marked.synsem.cont.clinicalAdjunct?.conditionTarget;
      if (!positions?.length || !days || days.indexOf(hold.weekday) < 0 || !target ||
          !equalStructuredValues(target.excludedWeekdays, [hold.weekday])) return;
      const remaining = days.filter(day => day !== hold.weekday);
      if (!remaining.length || u.members.length !== positions.length) return;
      let matched = false;
      for (let i = 0; i < positions.length; i++) {
        const member = u.members[i], value = member.synsem, when = [positions[i]];
        const local = value.head.schedule;
        const held = eventCalendarTargetMatches(target, member, false, hold.marked.synsem);
        const adjunct = value.cont.clinicalAdjunct;
        const last = value.valence.instructionActions?.find(action => selectedActionOrigin(action) === hold.owner);
        if (member.choice || member.allowance || !owns(value, { when, held: last ? hold.owner : undefined }) ||
            !equalStructuredValues(local, { ...schedule, when, dayOfWeek: held ? remaining : days }) ||
            adjunct?.condition || adjunct?.calendarDayCondition ||
            (held ? matched || !last || !equalStructuredValues(adjunct?.excludedWeekdays, [hold.weekday]) :
              !!adjunct?.excludedWeekdays?.length)) return;
        matched ||= held;
      }
      if (matched) return result;
      return;
    }
    const branches = new Set<string>();
    if (u.members.length !== events.length) return;
    const group = u.members[0].choice?.groupId;
    let selected = false;
    for (let i = 0; i < events.length; i++) {
      const when = events[i].when, member = u.members[i], choice = member.choice;
      const excluded = member.synsem.cont.clinicalAdjunct?.excludedWeekdays;
      const bound = !!excluded?.length;
      if (!when || !group || !choice || choice.nested || choice.groupId !== group || branches.has(choice.branchId) ||
          !owns(member.synsem, { when, held: bound ? hold.owner : undefined }) ||
          bound && (selected || excluded.length !== 1 || excluded[0] !== hold.weekday)) return;
      if (bound) selected = true;
      branches.add(choice.branchId);
    }
    if (selected) return result;
    return;
  }
  if (!closing) return root;
  const finished = orderedRightOperands(utterance, context, "port").combine(root, closing);
  const members = finished?.synsem.cont.utterance;
  if (finished && closedRoot(finished, context.limit, leading) && (!members || !members.pending && members.members.length === 1) &&
      owns(members?.members[0].synsem ?? finished.synsem)) return finished;
}

/** Both transfer orders select the same scope: first close the real
 * Clock+Day on the consuming Method, then transfer the Amount before
 * the original Calendar product carries its local positions or its
 * authored alternative with one shared Course. */
function preparedCalendarCourse(context: HpsgClauseContext, starts: Inventory, head: HpsgSign,
  consumer: AdviceFrame, preparation: HpsgSign, amount: NonNullable<HpsgSynsem["head"]["dose"]>, bind: (local: HpsgSign) => HpsgSign | undefined,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const last = context.limit - 1;
  const closing = sole(starts[last], sign => sign.span.end === context.limit && terminalDelimiter(sign));
  // The exact selected consumer closes at the terminal boundary. An
  // earlier prepared course in a longer program is not this terminal
  // product; don't read its Calendar candidates again to discover that.
  const site = head.synsem.valence.site;
  const end = closing?.span.start ?? context.limit;
  const authoredEnd = consumer.span.end === context.tokens[end - 1]?.sourceEnd ? end :
    site ? exactSourceTokenIndex(context.tokens, "ends", consumer.span.end) + 1 : 0;
  const times = consumer.args.filter(a => a.role === AdviceArgumentRole.Time && !!a.span);
  const duration = consumer.args.find(a => a.role === AdviceArgumentRole.Duration);
  if (!times.length || !duration && !site || consumer.args.length !== times.length + Number(!!duration) + Number(!!site)) return;
  if (site && (!site.actionOwner || selectedActionOrigin(site.actionOwner) !== consumer)) return;
  if (!authoredEnd) return;
  const originalPreparation = amount.actionBinding && selectedActionOrigin(amount.actionBinding.frame);
  const originalLocation = () => !!originalPreparation &&
    ownsLocatedPreparationRoute(context, starts, preparation, originalPreparation, site);
  const locatedExtension = authoredEnd < end && originalLocation();
  const need = locatedExtension && selectedPreparedCalendarIndication(context, starts, authoredEnd, end);
  const guard = locatedExtension && !need && preparedWeekdayPredicate(context, starts, authoredEnd, end, adjacent);
  if (authoredEnd !== end && !guard && !need) return;
  const localContext = guard || need ? { ...context, limit: authoredEnd } : context;
  const positions = calendarPositions(localContext, starts, head.span.end, {
    requireDisjoint: true, allowExtension: true, administration: true, sharedGovernor: true,
    preparedTimes: times.map(a => a.span!), terminalBoundary: true
  });
  const course = positions?.duration;
  const source = course?.synsem.valence.temporal?.durations?.[0]?.sourceRange;
  if (!positions || positions.shared || positions.mixed || positions.indication && !originalLocation()) return;
  const orderedSites = !!site && !positions.alternative && !duration && !course &&
    positions.members.some(position => !!position.clock) && positions.members.some(position => !!position.when) &&
    positions.members.slice(0, -1).every(position => {
      const link = position.link?.synsem.cont.coordinationMarker;
      return link?.coordination === "conjunction" && !link.implicit;
    });
  const localChoice = !!site && positions.alternative && !duration && !course && (guard || originalLocation());
  if (!orderedSites && !localChoice && (!positions.alternative || !course || !source ||
      duration && (duration.span?.start !== source.start || duration.span.end !== source.end))) return;
  let opening: HpsgSign | undefined;
  const result = composeCalendarPositions(localContext, starts, head, positions, amount, adjacent,
    EVENT_CONSTITUENT_PHRASE_RULE, utterance, local => opening = bind(local));
  const original = opening?.synsem.valence.instructionActions, binding = amount.actionBinding;
  // The registered opening can include an independently authored support
  // Action before the measured source. Close the complete received group.
  if (!opening || !result || result.warnings?.length ||
      !closedRoot(result, localContext.limit, opening.span.start) || !original?.length || !binding) return;
  for (const { synsem } of result.synsem.cont.utterance!.members) {
    const selected = synsem.head.dose?.actionBinding, actual = synsem.valence.instructionActions;
    if (positions.indication && !ownsSealedIndication(positions.indication, synsem) ||
        !selected?.administration || selected.argument !== binding.argument ||
        selectedActionOrigin(selected.administration) !== consumer || selectedActionOrigin(selected.frame) !== selectedActionOrigin(binding.frame) ||
        actual?.length !== original.length) return;
    for (let i = 0; i < actual.length; i++) {
      if (selectedActionOrigin(actual[i]) !== selectedActionOrigin(original[i])) return;
    }
    const local = synsem.valence.site;
    if (site && (!local?.actionOwner || selectedActionOrigin(local.actionOwner) !== consumer ||
        !equalStructuredValues(local.range, site.range) || !equalStructuredValues(local.coding, site.coding))) return;
  }
  return guard ? closePreparedWeekdayPredicate(context, utterance, result, guard, closing) :
    need ? closePreparedCalendarIndication(context, utterance, result, need, closing) : result;
}

/** The selected predicate is an actual lexical Need source, not a
 * timing word or an independently scoped warning. */
function selectedPreparedCalendarIndication(context: HpsgClauseContext, starts: Inventory, at: number, end: number) {
  if (!at || at >= end) return;
  return sole(starts[at], sign => {
    if (sign.span.end !== end || sign.warnings?.length) return false;
    if (completeIndication(sign)) return !sign.synsem.valence.prn?.conditional;
    const guard = sign.synsem.valence.instructionCondition;
    const need = guard?.prnReading;
    return sign.type === "medication-guard-phrase" && !!need?.enabled && !guard?.alternative &&
      need.sourceRange?.start === context.tokens[at].sourceStart && need.sourceRange.end === context.tokens[end - 1].sourceEnd;
  });
}

/** A qualifier selects already positioned recipients through the same
 * Utterance operation. Preserve exact prepared ownership, existing actors
 * and original position links regardless of the qualifier's own valence. */
function closePreparedCalendarAdjunct(context: HpsgClauseContext, utterance: HpsgPhraseRule<HpsgClauseContext>,
  local: HpsgSign, adjunct: HpsgSign, closing: HpsgSign | undefined) {
  const before = local.synsem.cont.utterance;
  if (!before || before.pending) return;
  const join = orderedRightOperands(utterance, context, "ordinal").combine;
  const combined = join(local, adjunct);
  const closed = combined && closing ? join(combined, closing) : combined;
  const after = closed?.synsem.cont.utterance;
  if (!closed || closed.warnings?.length || !closedRoot(closed, context.limit, local.span.start) ||
      !after || after.pending || before.members.length !== after.members.length || before.links.length !== after.links.length) return;
  for (let i = 0; i < before.links.length; i++)
    if (!retainsPlacedUtteranceLink(after.links[i], before.links[i], 0, after.members)) return;
  for (let i = 0; i < before.members.length; i++) {
    const original = before.members[i], selected = after.members[i], l = original.synsem, r = selected.synsem;
    const old = l.valence.instructionActions, next = r.valence.instructionActions;
    if (!old || !next || next.length < old.length ||
        l.head.dose?.actionBinding?.argument !== r.head.dose?.actionBinding?.argument ||
        l.head.dose?.actionBinding?.administration !== r.head.dose?.actionBinding?.administration ||
        !equalStructuredValues(l.head.schedule, r.head.schedule) ||
        !equalStructuredValues(l.valence.site, r.valence.site) || !equalStructuredValues(original.choice, selected.choice)) return;
    for (let j = 0; j < old.length; j++) if (selectedActionOrigin(old[j]) !== selectedActionOrigin(next[j])) return;
  }
  return { closed, before: before.members, after: after.members };
}

function closePreparedCalendarIndication(context: HpsgClauseContext, utterance: HpsgPhraseRule<HpsgClauseContext>,
  local: HpsgSign, need: HpsgSign, closing?: HpsgSign) {
  const proof = closePreparedCalendarAdjunct(context, utterance, local, need, closing);
  if (!proof) return;
  for (let i = 0; i < proof.after.length; i++) {
    const actual = proof.after[i].synsem;
    if (!ownsSealedIndication(need, actual) ||
        actual.valence.instructionActions?.length !== proof.before[i].synsem.valence.instructionActions?.length) return;
  }
  return proof.closed;
}

/** Close the same signed Day and guard daughters before asking the
 * registered receiver to refine a completed local calendar program. */
function preparedWeekdayPredicate(context: HpsgClauseContext, starts: Inventory, at: number, end: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const marker = sole(starts[at], terminalDelimiter);
  const start = marker?.span.end ?? at;
  let cut: number | undefined;
  for (const { sign } of starts[start] ?? []) {
    const day = sign && selectedBareWithholdingTime(sign);
    if (!day?.span || sign?.warnings?.length) continue;
    const ownEnd = exactSourceTokenIndex(context.tokens, "ends", day.span.end) + 1;
    if (!ownEnd || ownEnd >= end || cut !== undefined && cut !== ownEnd) return;
    cut = ownEnd;
  }
  if (!cut) return;
  const guard = sole(starts[cut], sign => sign.span.end === end && sign.type === "medication-guard-phrase" &&
    !!sign.synsem.valence.instructionCondition?.clinicalCondition && sign.synsem.valence.instructionCondition.relation === AdviceRelation.If);
  const targeted = guard && standaloneWithholdingCalendar(context, starts, start, cut, adjacent);
  const named = targeted?.synsem.cont.clinicalAdjunct?.conditionTarget?.excludedWeekdays;
  const frame = targeted?.synsem.valence.instructionActions?.[0];
  if (!guard || !targeted || !frame || named?.length !== 1) return;
  const scoped = registeredNativeDaughter(adjacent, context, targeted, guard);
  const clinical = scoped?.synsem.cont.clinicalAdjunct, owner = selectedActionOrigin(frame);
  if (!scoped || clinical?.condition?.kind !== "not" || clinical.withholding?.frames.length !== 1 ||
      selectedActionOrigin(clinical.withholding.frames[0]) !== owner ||
      !equalStructuredValues(clinical.condition.condition, guard.synsem.valence.instructionCondition?.clinicalCondition) ||
      !equalStructuredValues(clinical.conditionTarget?.excludedWeekdays, named)) return;
  return { marker, scoped, owner, weekday: named[0], predicate: clinical.condition };
}

function closePreparedWeekdayPredicate(context: HpsgClauseContext, utterance: HpsgPhraseRule<HpsgClauseContext>, local: HpsgSign,
  guard: NonNullable<ReturnType<typeof preparedWeekdayPredicate>>, closing: HpsgSign | undefined) {
  const right = guard.marker ? compileDaughterPlan(markedAdjunctRule(), context)
    .combine(guard.marker, guard.scoped, undefined, "port") : guard.scoped;
  const proof = right && closePreparedCalendarAdjunct(context, utterance, local, right, closing);
  if (!proof) return;
  const { before, after } = proof;
  let restricted = 0;
  const targetedHere = (value: HpsgSynsem) => (value.head.schedule?.dayOfWeek?.indexOf(guard.weekday) ?? -1) >= 0;
  const matched = before.some(({ synsem }) => targetedHere(synsem));
  for (let i = 0; i < after.length; i++) {
    const source = before[i].synsem, value = after[i].synsem;
    const prior = source.valence.instructionActions!, actions = value.valence.instructionActions!;
    const added = actions.length - prior.length;
    if (added > 1 || added && selectedActionOrigin(actions[prior.length]) !== guard.owner) return;
    const clinical = value.cont.clinicalAdjunct;
    if (matched && targetedHere(source)) {
      if (!added || !equalStructuredValues(clinical?.condition, guard.predicate)) return;
      restricted++;
    } else {
      if (clinical?.condition) return;
      const target = clinical?.conditionTarget;
      if (target) {
        if (matched || !added || !target.allocationUnresolved ||
            !equalStructuredValues(target.condition, guard.predicate)) return;
        restricted++;
      }
    }
  }
  if (restricted === 1) return proof.closed;
}

/** A measured preparation can have intervening closed procedural Actions
 * before its final consumption direction. The lexical Amount and vehicle
 * belong to the preparer throughout; each step retains its original arguments. */
function preparedActionSequence(context: HpsgClauseContext, starts: Inventory, prep: HpsgSign,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
  const binding = prep.synsem.head.dose?.actionBinding, owner = binding?.frame;
  if (!binding?.preparation || binding.administration || !owner || owner.force !== AdviceForce.Sequence ||
      owner.polarity || owner.modality || !selectedDirectiveClosure(prep).closed ||
      !hasSeparatePreparationMaterial(owner, binding.argument)) return;
  const terminal = sole(starts[context.limit - 1], terminalDelimiter);
  const end = terminal?.span.start ?? context.limit;
  const members = [owner], plan = orderedRightOperands(adjacent, context, "ordinal");
  let local = prep;
  while (local.span.end < end) {
    const link = sole(starts[local.span.end], s => s.type === "connector-sign" &&
      (s.synsem.cont.coordinationMarker?.coordination === "conjunction" ||
       !!s.synsem.cont.instructionRelationMarkers?.some(m => m.kind === AdviceRelation.Then)));
    if (!link || link.span.end >= end) return;
    const next = sole(starts[link.span.end], s => {
      const sem = s.synsem, actors = sem.valence.instructionActions, frame = actors?.[0];
      if (s.type !== "instruction-sign" || !frame || actors!.length !== 1 || frame.polarity || frame.modality ||
          frame.force !== AdviceForce.Sequence || frame.span.start !== context.tokens[s.span.start].sourceStart ||
          frame.span.end !== context.tokens[s.span.end - 1].sourceEnd || s.span.end > end ||
          sem.head.dose || sem.head.method || sem.head.schedule || sem.valence.prn || sem.cont.guard ||
          !selectedDirectiveClosure(s).closed) return false;
      if (s.span.end === end) return members.length > 1 && frame.predicate.semanticClass === "ingest" &&
        !frame.args.length && !!selectedPreparedMethod(starts, link.span.end);
      const definition = frameActionDefinition(frame, context.options);
      return !!definition?.procedural && !definition.administrationMethod && !definition.primaryAdministrationHead &&
        (frame.predicate.semanticClass === "prepare" && !frame.args.length || elapsedPreparationPause(frame));
    });
    if (!next) return;
    const frame = next.synsem.valence.instructionActions![0];
    const method = next.span.end === end && prep.synsem.head.dose?.attachmentClass === "procedure"
      ? selectedPreparedMethod(starts, link.span.end) : undefined;
    if (method && selectedActionOrigin(method.synsem.valence.instructionActions![0]) !== selectedActionOrigin(frame)) return;
    const edge = plan.combine(link, method ?? next), composed = edge && plan.combine(local, edge);
    if (!composed || composed.warnings?.length || composed.span.end !== next.span.end ||
        composed.synsem.head.dose?.actionBinding?.argument !== binding.argument) return;
    members.push(frame); local = composed;
  }
  const result = terminal ? registeredNativeDaughter(utterance, context, local, terminal) : local;
  const program = result?.synsem.cont.utterance;
  if (program && (program.members.length !== 1 || program.pending || program.members[0].choice)) return;
  const sem = program?.members[0].synsem ?? result?.synsem;
  const actual = sem?.head.dose?.actionBinding, rows = sem?.valence.instructionActions;
  const consumes = prep.synsem.head.dose?.attachmentClass === "procedure";
  if (!result || !sem || members.length < 3 || !actual || (consumes ? !actual.administration ||
      selectedActionOrigin(actual.administration) !== selectedActionOrigin(members[members.length - 1]) : !!actual.administration) ||
      actual.argument !== binding.argument ||
      selectedActionOrigin(actual.frame) !== selectedActionOrigin(owner) || rows?.length !== members.length ||
      !closedRoot(result, context.limit) || result.consumedTokenIndices.length !== context.limit || result.warnings?.length ||
      !rows.every((row, i) => selectedActionOrigin(row) === selectedActionOrigin(members[i]) &&
        equalStructuredValues(row.args, members[i].args))) return;
  return result;
}

/** The separator introduces the vehicle step. Its unmeasured Material
 * closes on that step before the same Amount reaches the consuming head. */
function measuredVehicleTransfer(context: HpsgClauseContext, starts: Inventory,
  source: HpsgSign, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const binding = source.synsem.head.dose?.actionBinding;
  if (!binding?.preparation || binding.administration || !source.synsem.head.dose?.unit ||
      binding.frame.force !== AdviceForce.Sequence || binding.frame.polarity || binding.frame.modality) return;
  const ordered = (s: HpsgSign) => s.type === "connector-sign" &&
    (s.synsem.cont.coordinationMarker?.coordination === "conjunction" ||
      s.synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Then);
  const edge = sole(starts[source.span.end], ordered);
  const plan = orderedRightOperands(adjacent, context, "ordinal");
  let selected: HpsgSign | undefined;
  for (const { sign: step } of plan(edge ?? source, starts[edge?.span.end ?? source.span.end])) {
    const mixer = step.synsem.valence.instructionActions?.[0];
    if (mixer?.predicate.semanticClass !== "prepare" || mixer.force !== AdviceForce.Sequence || mixer.polarity || mixer.modality ||
        step.synsem.head.dose || step.synsem.head.schedule || !mixer.args.length ||
        !mixer.args.every(a => !a.quantity && (a.role === AdviceArgumentRole.Substance ||
          a.role === AdviceArgumentRole.Material))) continue;
    const link = sole(starts[step.span.end], ordered);
    const head = link && selectedPreparedMethod(starts, link.span.end);
    const use = head?.synsem.valence.instructionActions?.[0];
    if (!head || !link || use?.predicate.semanticClass !== "ingest" || use.force !== AdviceForce.Sequence ||
        use.polarity || use.modality || use.args.some(a => a.role !== AdviceArgumentRole.Time)) continue;
    const marked = edge ? plan.combine(edge, step) : step;
    const carried = marked && plan.combine(source, marked);
    const pending = carried && plan.combine(carried, link);
    const recipient = pending && plan.combine(pending, head);
    if (!recipient) continue;
    const times: HpsgSign[] = [];
    const local = appendPreparedQualifiers(context, plan, starts, recipient, context.limit, times, undefined);
    const amount = local?.synsem.head.dose?.actionBinding, actions = local?.synsem.valence.instructionActions;
    if (!local || local.warnings?.length || !closedRoot(local, context.limit) || actions?.length !== 3 ||
        !amount?.administration || amount.argument !== binding.argument ||
        selectedActionOrigin(amount.frame) !== selectedActionOrigin(binding.frame) ||
        selectedActionOrigin(actions[0]) !== selectedActionOrigin(binding.frame) || actions[0].args.indexOf(binding.argument) < 0 ||
        selectedActionOrigin(amount.administration) !== selectedActionOrigin(use) ||
        selectedActionOrigin(actions[1]) !== selectedActionOrigin(mixer) ||
        !mixer.args.every(arg => actions[1].args.indexOf(arg) >= 0) ||
        selectedActionOrigin(actions[2]) !== selectedActionOrigin(use) ||
        !times.every(t => ownsPreparedTiming(t, local.synsem) || ownsPreparationImmediacy(t, local.synsem, actions[2]))) continue;
    if (selected && !equalSynsemMeaning(selected.synsem, local.synsem)) return;
    if (!selected || local.score > selected.score) selected = local;
  }
  return selected;
}

/** Select one original measured preparation and the registered consuming
 * Calendar product at the same local boundary, wherever that product occurs. */
export function linkedPreparedCalendarProgram(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>, leading: number,
  transfer = preparedTransfer(context, starts, leading, adjacent), independent = false) {
  if (!transfer || transfer.priorCadence || !transfer.consumer.args.some(arg =>
      arg.role === AdviceArgumentRole.Duration || arg.role === AdviceArgumentRole.Site)) return;
  const plan = orderedRightOperands(adjacent, context, "port");
  const site = sole(starts[transfer.head.span.end], sign => sign.type === "site-sign" && !!sign.synsem.valence.site?.range);
  const head = site ? plan.combine(transfer.head, site) : transfer.head;
  if (head && (!independent || ownsLocatedPreparationRoute(context, starts, transfer.preparation, transfer.preparer,
      head.synsem.valence.site))) return preparedCalendarCourse(context, starts, head, transfer.consumer, transfer.preparation,
    transfer.dose, local => {
      const marked = plan.combine(transfer.preparation, transfer.edge);
      return marked && plan.combine(marked, local);
    }, adjacent, utterance);
}

export function preparedProcedureProduct(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
  measuredAt: (start: number, end: number) => { end: number; assemble(): HpsgSign | undefined } | undefined,
  cadencedAt?: (marker: HpsgSign, end: number) => HpsgSign | undefined) {
  let qualifiers: ProcedurePartners | undefined;
  let leading = 0, trailing: HpsgSign | undefined;
  const source = selectedPreparation(starts, 0);
  if (source?.synsem.head.dose?.actionBinding?.frame.predicate.semanticClass === "measure") {
    const chain = measuredVehicleTransfer(context, starts, source, adjacent);
    if (chain) return chain;
  }
  const sequence = source && preparedActionSequence(context, starts, source, adjacent, utterance);
  if (sequence) return sequence;
  const opening = source && preparedTransfer(context, starts, 0, adjacent, source);

  const initial = opening?.priorCadence ? undefined : opening;
  if (initial) {
    // An exterior connective needs the already closed prepared recipient,
    // not the preparer and a partial procedural lookalike on either side.
    const end = exactSourceTokenIndex(context.tokens, "ends", initial.consumer.span.end) + 1;
    const link = cadencedAt && end > initial.head.span.end && end < context.limit &&
      initial.consumer.args[0]?.role === AdviceArgumentRole.Site ?
      sole(starts[end], sign => sign.type === "connector-sign" &&
        sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
        sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
        !sign.synsem.cont.instructionRelationMarkers[0].implicit) : undefined;
    if (link) {
      const closing = sole(starts[context.limit - 1], terminalDelimiter);
      const body = cadencedAt?.(link, closing?.span.start ?? context.limit);
      const selected = body && preparedRecipientDomains(context, starts, end, initial);
      const local = selected?.assembleSingle(adjacent);
      const joined = body && selected && local &&
        joinPreparedSiteCadence(context, local, selected.owns, link, body, closing, utterance);
      if (joined) return joined;
    }
    const calendar = linkedPreparedCalendarProgram(context, starts, adjacent, utterance, 0, initial);
    if (calendar) return calendar;
    const times = initial.consumer.args;
    if (times.length >= 2 && times.every(a => a.role === AdviceArgumentRole.Time && !!a.span)) {
      const closing = sole(starts[context.limit - 1], terminalDelimiter);
      const end = closing?.span.start ?? context.limit;
      const authoredEnd = exactSourceTokenIndex(context.tokens, "ends", initial.consumer.span.end) + 1;
      const need = authoredEnd < end && selectedPreparedCalendarIndication(context, starts, authoredEnd, end);
      const localContext = need ? { ...context, limit: authoredEnd } : context;
      const positions = calendarPositions(localContext, starts, initial.head.span.end, {
        requireDisjoint: true, allowExtension: true, administration: true, sharedGovernor: true,
        preparedTimes: times.map(a => a.span!), terminalBoundary: true
      });
      if (positions && !positions.shared && (!positions.extension || positions.indication && !positions.duration)) {
        const plan = orderedRightOperands(adjacent, context, "ordinal");
        const marked = plan.combine(initial.preparation, initial.edge);
        const local = marked && plan.combine(marked, initial.head);
        const actual = local?.synsem.head.dose;
        const calendar = local && actual?.actionBinding?.administration &&
          composeCalendarPositions(localContext, starts, local, positions, actual, adjacent, EVENT_CONSTITUENT_PHRASE_RULE, utterance);
        if (calendar && calendar.synsem.cont.utterance?.members.every(x => ownsPreparedProcedure(x.synsem, {
          start: 0, end: context.limit, binding: initial.binding, preparer: initial.preparer, consumer: initial.consumer,
          edge: initial.edge, route: initial.head.synsem.head.route, times: [], need: positions.indication
        }))) {
          const complete = need ? closePreparedCalendarIndication(context, utterance, calendar, need, closing) : calendar;
          if (complete) return complete;
        }
      }
    }
    const first = member(initial, context.limit);
    if (first) return first.root;
    const closing = sole(starts[context.limit - 1], sign => sign.span.end === context.limit && terminalDelimiter(sign));
    if (closing) {
      const part = member(initial, closing.span.start, closing);
      if (part) {
        const finished = orderedRightOperands(utterance, context, "ordinal").combine(part.root, closing);
        const u = finished?.synsem.cont.utterance;
        if (finished && !finished.warnings?.length && closedRoot(finished, context.limit) &&
            (!u || !u.pending && u.members.length === 1) &&
            part.owns(u ? u.members[0].synsem : finished.synsem)) return finished;
      }
    }
    const restricted = preparedCalendarRestriction(context, starts, initial, adjacent, utterance);
    if (restricted) return restricted;
    const daypartRestriction = preparedSelectedDaypartRestriction(context, starts, initial, adjacent, utterance);
    if (daypartRestriction) return daypartRestriction;
    const choice = preparedTimeChoice(context, starts, initial, adjacent, utterance);
    if (choice) return choice;
    const modified = preparedRecipientModifiers(context, starts, initial);
    if (modified) return modified;
    const timing = preparedTimingDomains(context, starts, initial);
    if (timing) return timing;
  } else {
    if (opening?.priorCadence) {
      const closed = preparedIngestion(context, starts, opening, adjacent, utterance);
      if (closed) return closed.root;
      const restricted = preparedCalendarRestriction(context, starts, opening, adjacent, utterance);
      if (restricted) return restricted;
    }
    const local = adjacentTimedPreparedUse(context, starts, adjacent) ?? locallyTimedPreparation(context, starts, adjacent);
    if (local) return local;
    if (!starts[0]?.some(d => d.sign?.synsem.head.method?.headClass === "administration") ||
        !prepareInstructionCandidates(context).actions.some(action => action.dose?.actionBinding?.preparation)) return;
  }
  let hasTransfer = false;
  const operands: HpsgSign[] = [], links: HpsgSign[] = [];
  const receipts: { start: number; end: number; measured?: HpsgSign;
    owns(s: HpsgSynsem): boolean }[] = [];

  for (let at = 1; at <= context.limit; at++) {
    const row = at < context.limit ? starts[at] : undefined;
    const connector = row?.length === 1 ? row[0].sign : undefined;
    let delimiter = implicitCoordinationDelimiter(connector) ? connector : programLink(row);
    if (!delimiter && row && row.length > 1) {
      // An Event-list reading of the punctuation supplies no valid Time
      // daughter before a proved next measured preparation. Keep the
      // original complete Then rather than an alias inside it.
      const sequence = sole(row, sign => sign.type === "connector-sign" &&
        sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
        sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
        !sign.synsem.cont.instructionRelationMarkers[0].implicit && !sign.synsem.cont.coordinationMarker);
      if (sequence && preparedTransfer(context, starts, sequence.span.end) &&
          row.every(({ sign }) => sign === sequence || sign?.type === "event-coordinator-sign" &&
            sign.span.end < sequence.span.end && sign.synsem.cont.eventSyntax?.kind === "connector" &&
            onlyProcedureSourceFields(sign.synsem.cont, ["eventSyntax"]) &&
            onlyProcedureSourceFields(sign.synsem.head, []) && onlyProcedureSourceFields(sign.synsem.valence, [])))
        delimiter = sequence;
    }
    if (at < context.limit && !delimiter) continue;
    // A selected sequence edge may be inside the operand. Check its
    // actual owners below before using an outer program boundary.
    if (delimiter && !delimiter.synsem.cont.instructionRelationMarkers![0].implicit &&
        !preparedTransfer(context, starts, delimiter.span.end)) continue;
    if (!links.length && (!delimiter || delimiter.span.end === context.limit)) return;
    const transfer = leading ? preparedTransfer(context, starts, leading) : initial;
    // A complete measured command may precede or follow a preparation.
    // It must close on its own side of each independent program edge.
    if (!transfer) {
      if (links.length && implicitCoordinationDelimiter(links[links.length - 1]) ||
          delimiter && delimiter.span.end < context.limit && implicitCoordinationDelimiter(delimiter)) return;
      const reading = measuredAt(leading, at);
      const member = reading?.end === at ? reading.assemble() : undefined;
      if (!member || member.synsem.cont.utterance || member.warnings?.length ||
          !member.synsem.head.dose?.actionBinding || member.synsem.head.dose.actionBinding.preparation) return;
      operands.push(member);
      receipts.push({ start: leading, end: at, owns: value => equalSynsemMeaning(value, member.synsem) });
    } else {
      if (transfer.head.span.end > at) return;
      const local = member(transfer, at, delimiter);
      if (!local) return;
      hasTransfer = true;
      operands.push(local.root);
      receipts.push({ start: leading, end: at, measured: local.measured, owns: local.owns });
    }
    if (!delimiter) break;
    leading = delimiter.span.end;
    if (leading === context.limit) { trailing = delimiter; break; }
    links.push(delimiter);
    at = leading - 1; // Its lexical aliases end at the same selected boundary.
  }

  function member(transfer: NonNullable<ReturnType<typeof preparedTransfer>>, end: number,
    delimiter?: HpsgSign) {
    return preparedIngestion(context, starts, transfer, adjacent, utterance, end) ??
      selectedMember(transfer, end, delimiter) ??
      indicatedTransfer(context, starts, transfer, adjacent, utterance, end);
  }

  function selectedMember(transfer: NonNullable<ReturnType<typeof preparedTransfer>>, at: number,
    delimiter: HpsgSign | undefined) {
    const { preparation, binding, preparer, edge, sequence, head, consumer, priorClock } = transfer;
    // A distinct measured recipient selects its own overt Amount. The
    // preparer's Amount remains an argument of the preparer alone.
    const amount = consumer.args.find(a => a.role === AdviceArgumentRole.Amount);
    let measured: HpsgSign | undefined;
    const paths = head.span.end < at ? starts[head.span.end]?.filter(({sign}) => sign?.type === "route-sign" &&
      sign.span.end <= at && sign.synsem.head.route?.sourceRange) : undefined;
    const route = paths?.length === 1 ? paths[0].sign : undefined;
    if (paths && paths.length > 1) return;
    const selectedRoute = route?.synsem.head.route ?? head.synsem.head.route;
    const suffixStart = route?.span.end ?? head.span.end;
    // The selected Time can be one "weekdays + daypart" or the original
    // daypart followed by each weekday. Close the actual routed Method
    // before transferring the prepared product; neither ordering is a
    // sequence of independent patients or a new dose on the weekday list.
    if (!amount && !binding.administration && selectedRoute &&
        consumer.args.some(a => a.role === AdviceArgumentRole.Time) &&
        consumer.args.every(a => a.role === AdviceArgumentRole.Time ||
          a.role === AdviceArgumentRole.Object && !!route && !!a.span &&
          a.span.start === route.tokens[0].sourceStart && a.span.end === route.tokens[route.tokens.length - 1].sourceEnd)) {
      const combine = orderedRightOperands(adjacent, context, "ordinal").combine;
      const routed = route ? combine(head, route) : head;
      const selected = routed && selectedPreparedCalendarTime(context, starts, consumer, suffixStart, at, adjacent);
      let method: HpsgSign | undefined, times: HpsgSign[] = [];
      if (routed && selected?.phrase.span.end === at) {
        method = combine(routed, selected.phrase); times = [selected.phrase];
      } else if (routed) {
        const pos = positionTimeAt(starts, suffixStart), start = pos?.time.span.end;
        const day = start && start < at ? governedWeekdayOperand(context, starts, start, at, adjacent) : undefined;
        const anchors = consumer.args.filter(a => a.role === AdviceArgumentRole.Time);
        const days = day?.synsem.head.schedule?.dayOfWeek, ranges = day?.synsem.head.schedule?.sourceRanges;
        if (pos?.when && day && days && ranges?.length === days.length && anchors.length === days.length + 1 &&
            anchors[0].span && anchors[0].span.start >= context.tokens[suffixStart].sourceStart &&
            anchors[0].span.end === pos.time.tokens[pos.time.tokens.length - 1].sourceEnd &&
            (anchors[0].normalized === pos.when || argumentEventTiming(anchors[0]) === pos.when) &&
            days.every((day, i) => anchors[i + 1].normalized === day && anchors[i + 1].span &&
              anchors[i + 1].span!.start >= ranges[i].start && anchors[i + 1].span!.end === ranges[i].end)) {
          const timed = combine(routed, pos.time);
          method = timed && combine(timed, day); times = [pos.time, day];
        }
      }
      if (method) {
        const marked = combine(preparation, edge), left = marked && combine(marked, method);
        const right = !left && combine(edge, method), root = left ?? (right && combine(preparation, right));
        const receipt = { start: leading, end: at, preparer, consumer, binding, edge, route: selectedRoute, times };
        const owns = (value: HpsgSynsem) => ownsPreparedProcedure(value, receipt);
        if (root && !root.warnings?.length && root.consumedTokenIndices.length === at - leading &&
            owns(root.synsem)) return { root, measured: undefined, owns };
      }
    }
    const localManner = sequence && !binding.administration && !priorClock && qualifiedIngestionManner(consumer);
    const implicitAmount = !amount && sequence && consumer.args.length === 0 && !binding.administration &&
      sole(starts[suffixStart], s => s.type === "schedule-sign" && s.span.end <= at &&
        !!s.synsem.valence.temporal?.independentCadence && !!s.synsem.head.schedule?.sourceRanges?.length);
    if (amount) {
      if (!sequence || consumer.args.length !== 1 || !amount.span || !amount.quantity) return;
      const sign = starts[head.span.end]?.find(entry => entry.sign?.span.end === at)?.sign;
      const actual = sign?.synsem.head.dose, source = actual?.actionBinding;
      if (!sign || sign.type !== "dose-sign" || sign.span.end !== at || !source || source.preparation ||
          source.administration || selectedActionOrigin(source.frame) !== consumer || source.argument !== amount ||
          !actual?.unit || amount.quantity.unit !== actual.unit || amount.quantity.value !== actual.value ||
          amount.span.start !== sign.tokens[0].sourceStart || amount.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd)
        return;
      measured = sign;
    } else if (sequence && !implicitAmount && !localManner && !overtTimedConsumption(consumer)) return;
    const getQualifiers = () => qualifiers ??= orderedRightOperands(adjacent, context, "port");
    const clocks = !route && !measured && !localManner && !priorClock
      ? selectedPreparedClockList(context, starts, consumer, suffixStart, at, getQualifiers) : undefined;
    let need: HpsgSign | undefined;
    let localClockLinks: Map<number, number> | undefined;
    for (let pos = leading; pos < at; pos++) for (const {sign} of starts[pos] ?? []) {
      if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
      if (sign.span.end > at) {
        // An unbound lexical variant can include the delimiter in its
        // unit. The signed Amount on this Action ends before that edge.
        if (!delimiter || !measured || sign.type !== "dose-sign" || pos !== measured.span.start ||
            sign.span.end !== delimiter.span.end || sign.synsem.head.dose?.actionBinding ||
            !selectedUnitPeriod(sign, measured.synsem.head.dose?.unit, context.tokens[at - 1].sourceEnd,
              context.tokens[sign.span.end - 1].sourceEnd) ||
            !equalStructuredValues(sign.synsem.head.dose,
              { ...measured.synsem.head.dose, actionBinding: undefined })) return;
        continue;
      }
      const {head: local, valence, cont} = sign.synsem;
      if (pos >= suffixStart && local.schedule?.timeOfDay && valence.temporal?.coordinationRanges) {
        for (const link of valence.temporal.coordinationRanges) {
          if (link.coordination === "conjunction" && link.start >= sign.tokens[0].sourceStart &&
              link.end <= sign.tokens[sign.tokens.length - 1].sourceEnd && link.end <= consumer.span.end)
            (localClockLinks ??= new Map()).set(link.start, link.end);
        }
      }
      const coordinator = cont.coordinationMarker, selectedClockLink = clocks?.links.get(pos);
      const selectedImplicitClockLink = selectedClockLink?.implicit && implicitCoordinationDelimiter(sign);
      if (sign.type === "connector-sign" && coordinator?.coordination === "conjunction" &&
          coordinator.sourceRange && (localClockLinks?.get(coordinator.sourceRange.start) === coordinator.sourceRange.end ||
            selectedClockLink?.end === sign.span.end && (!selectedClockLink.implicit || selectedImplicitClockLink)) &&
          onlyProcedureSourceFields(local, []) && onlyProcedureSourceFields(valence, []) &&
          onlyProcedureSourceFields(cont, selectedImplicitClockLink ? ["coordinationMarker", "instructionRelationMarkers"] :
            ["coordinationMarker"])) continue;
      const marker = edge.synsem.cont.instructionRelationMarkers?.[0];
      const nested = cont.instructionRelationMarkers?.[0];
      if (marker && nested && sign.type === "connector-sign" && cont.instructionRelationMarkers?.length === 1 &&
          pos > edge.span.start && sign.span.end === edge.span.end && nested.kind === marker.kind &&
          !!nested.implicit === !!marker.implicit && nested.sourceRange.end === marker.sourceRange.end &&
          nested.sourceRange.start >= marker.sourceRange.start && !cont.coordinationMarker &&
          onlyProcedureSourceFields(local, []) && onlyProcedureSourceFields(valence, []) &&
          onlyProcedureSourceFields(cont, ["instructionRelationMarkers"])) continue;
      if (need && pos > need.span.start && sign.span.end <= need.span.end) continue;
      if (pos >= suffixStart && (valence.prn || valence.instructionCondition)) {
        const indication = need?.span.start === pos ? need : postposedNeed(starts, pos);
        if (!indication || indication.span.end > at || sign.span.end > indication.span.end ||
            need && need !== indication) return;
        need = indication;
        continue;
      }
      const localAmount = local.dose?.actionBinding;
      // A known local Material can also be a numeric-unit homograph.
      // Its exact selected preparer argument owns that entire source.
      const localInstrument = !localAmount && !!local.dose?.unit && sign.span.end <= preparation.span.end &&
        preparer.args.some(arg => arg.role === AdviceArgumentRole.Material && arg.relation === AdviceRelation.With &&
          arg.span?.start === sign.tokens[0].sourceStart && arg.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd);
      // The lexical quantity can precede or follow its noun. Only the
      // selected preparer's own argument can discharge this reading.
      const localQuantity = !localAmount && !!local.dose?.unit && sign.span.end <= preparation.span.end &&
        preparer.args.some(arg => {
          const span = arg.span;
          const materialDestination = (priorClock || localManner) && arg.role === AdviceArgumentRole.Destination &&
            arg.relation === AdviceRelation.In && arg.quantity?.value === local.dose!.value &&
            arg.quantity?.unit === local.dose!.unit && !arg.quantity?.range && !local.dose!.range;
          if (!span || !materialDestination && !selectedMeasuredComplement(preparer, arg, local.dose!)) return false;
          const first = sign.tokens[0].sourceStart, last = sign.tokens[sign.tokens.length - 1].sourceEnd;
          if (first < span.start || last > span.end) return false;
          if ((measured || implicitAmount || priorClock || localManner) &&
              (arg.role === AdviceArgumentRole.Substance || materialDestination) &&
              arg.relation === AdviceRelation.In && first === span.start) return true;
          return binding.preparation === "theme" && sign.type === "dose-sign" &&
            (first === span.start || last === span.end) &&
            (arg === binding.argument || arg.role === AdviceArgumentRole.Substance &&
              arg.relation === AdviceRelation.With && !!binding.argument.span && span.start >= binding.argument.span.end);
        });
      const ownedPrepClock = priorClock && priorClock.span.start <= pos && sign.span.end === priorClock.span.end &&
        exactPreparedClock(sign)?.values[0] === exactPreparedClock(priorClock)!.values[0];
      if (local.schedule && !ownedPrepClock && (pos < suffixStart || !preparedTimeOperand(sign)) ||
          local.dose?.unit && !localInstrument && !localQuantity && sign !== measured && (!localAmount || localAmount.argument !== binding.argument ||
          selectedActionOrigin(localAmount.frame) !== preparer) ||
          valence.prn || valence.instructionCondition || valence.instructionReferences?.length ||
          valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.polarity || w.frame.modality) ||
          valence.relativeInterval || valence.instructionSiteEllipsis || cont.guard || cont.condition ||
          cont.scopedAdministrations?.length || sign !== edge && (cont.coordinationMarker || cont.instructionRelationMarkers?.length)) return;
      for (const f of valence.instructionActions ?? []) {
        const origin = selectedActionOrigin(f);
        if (origin !== preparer && origin !== consumer || f.span.start < context.tokens[leading].sourceStart ||
            f.span.end > context.tokens[at - 1].sourceEnd) return;
        for (const arg of f.args) if (arg.span && (arg.span.start < f.span.start || arg.span.end > f.span.end)) return;
      }
    }
    const plan = getQualifiers();
    const recipient = measured ? plan.combine(head, measured) : head;
    if (!recipient) return;
    const pending = plan.combine(preparation, edge);
    const boundHead = pending && plan.combine(pending, recipient);
    const pendingHead = plan.combine(edge, recipient);
    const linkedHead = pendingHead && plan.combine(preparation, pendingHead);
    // The two attachments are real proofs. A Route and subsequent
    // qualifiers need one reading per observed support, in source order.
    const heads = [];
    if (boundHead) heads.push({ sign: boundHead });
    if (linkedHead) heads.push({ sign: linkedHead });
    const options = route ? plan(route, heads, true) : plan.representatives(heads, true);
    const selection: { current?: { sign: HpsgSign; receipt: PreparedProcedureReceipt } } = {};
    function retains(option: HpsgSign | undefined, times: HpsgSign[]) {
      const sem = option?.synsem;
      if (!option || !sem || option.span.start !== leading || option.span.end !== at ||
          option.consumedTokenIndices.length !== at - leading || sem.cont.utterance ||
          sem.nonlocal?.scopeRequirements?.length) return true;
      const receipt = { start: leading, end: at, preparer, consumer, binding, edge, measured, route: selectedRoute, times, need };
      if (!ownsPreparedProcedure(sem, receipt)) return true;
      if (priorClock) {
        const clock = exactPreparedClock(priorClock)!;
        if (!sem.valence.instructionActions![0].args.some(arg => arg.role === AdviceArgumentRole.Time &&
              arg.normalized === clock.values[0] && arg.span && clock.sourceRange.start <= arg.span.start &&
              arg.span.end <= clock.sourceRange.end) ||
            !times.some(time => time.span.start >= head.span.end && !!exactPreparedClock(time))) return true;
      }
      const prior = selection.current;
      if (prior && !equalSynsemMeaning(prior.sign.synsem, sem)) return false;
      if (!prior || option.score > prior.sign.score) selection.current = { sign: option, receipt };
      return true;
    }
    for (const { sign } of options) {
      const base = route ? plan.combine(sign, route) : sign;
      if (!base) continue;
      const times: HpsgSign[] = [];
      if (!retains(appendPreparedQualifiers(context, plan, starts, base, at, times, need, undefined, clocks?.sign), times)) return;
    }
    // The explicit Route and its complete cadence are one original
    // consuming daughter before the implicit boundary transfers Amount.
    if (route && implicitAmount && implicitAmount.span.end === at && implicitCoordinationDelimiter(edge) &&
        !measured && !need && !crossesDeclaredProcedureMaterial(context, starts, preparation, edge)) {
      let originalPending = pending;
      if (!originalPending) {
        const actual = preparation.synsem.cont.eventSelections?.[0], instrument = actual?.arguments?.[0];
        const original = binding.frame;
        if (actual?.owner === original && instrument?.role === AdviceArgumentRole.Material &&
            instrument.relation === AdviceRelation.With && !instrument.quantity && actual.arguments?.length === 1 &&
            actual.end === preparation.span.end && original.predicate.semanticClass === "measure") {
          const lexical = sole(starts[preparation.span.start], sign => {
            const owner = sign.synsem.valence.instructionActions?.[0];
            return sign.type === "instruction-sign" && !sign.synsem.head.dose && !!owner &&
              selectedActionOrigin(owner) === preparer;
          });
          const amount = lexical && sole(starts[lexical.span.end], sign => sign.type === "dose-sign" &&
            sign.span.end === actual.start && sign.synsem.head.dose?.actionBinding?.argument === binding.argument);
          const event = amount && sole(starts[amount.span.end], sign => sign.type === "event-complement-phrase" &&
            sign.span.end === preparation.span.end && sign.synsem.cont.eventSelections?.some(e => !e.owner &&
              e.source === actual.source && e.daughters === actual.daughters) === true);
          const marked = event && plan.combine(event, edge);
          const qualified = amount && marked && plan.combine(amount, marked);
          const closed = lexical && qualified && plan.combine(lexical, qualified);
          if (closed?.synsem.head.dose?.actionBinding?.argument === binding.argument &&
              closed.synsem.cont.eventSelections?.some(e => e.daughters === actual.daughters &&
                !!e.owner && selectedActionOrigin(e.owner) === preparer)) originalPending = closed;
        }
      }
      const adjunct = plan.combine(route, implicitAmount);
      const local = adjunct && plan.combine(recipient, adjunct);
      if (local && local.synsem.valence.instructionActions?.[0] === head.synsem.valence.instructionActions?.[0] &&
          local.synsem.head.route?.code === selectedRoute?.code && !local.synsem.head.dose) {
        const marked = plan.combine(edge, local);
        if (!retains(originalPending && plan.combine(originalPending, local), [implicitAmount]) ||
            !retains(marked && plan.combine(preparation, marked), [implicitAmount])) return;
      }
    }
    // An open consuming Method may need to discharge its own Time and
    // Course daughters before either registered marked transfer can bind.
    if ((localManner || !boundHead && !linkedHead) && !measured && !route && !need) {
      const times: HpsgSign[] = [];
      const local = appendPreparedQualifiers(context, plan, starts, recipient, at, times, undefined,
        localManner ? consumer : undefined, clocks?.sign);
      if (local && (times.length || localManner) && (!localManner || selectedDirectiveClosure(local).closed)) {
        const marked = plan.combine(edge, local);
        if (!retains(pending && plan.combine(pending, local), times) ||
            !retains(marked && plan.combine(preparation, marked), times)) return;
      }
    }
    const selected = selection.current;
    if (!selected) return;
    return { root: selected.sign, measured: selected.receipt.measured,
      owns: (value: HpsgSynsem) => ownsPreparedProcedure(value, selected.receipt) };
  }
  if (!hasTransfer || operands.length < 2 || links.length + 1 !== operands.length) return;
  const combineUtterance = orderedRightOperands(utterance, context, "ordinal").combine;
  const course = joinIndependentOperands(operands, (left, firstRight, right) => {
    const marked = combineUtterance(links[firstRight - 1], right);
    return marked && combineUtterance(left, marked);
  });
  const result = course && trailing ? combineUtterance(course, trailing) : course;
  const projection = result?.synsem.cont.utterance;
  if (!result || !projection || projection.pending || projection.members.length !== receipts.length ||
      projection.links.length !== links.length) return;
  for (let i = 0; i < receipts.length; i++) {
    const receipt = receipts[i], {start, end} = receipt, member = projection.members[i];
    if (member.authored === false || member.choice || member.allowance || !receipt.owns(member.synsem) ||
        member.sourceRange.start !== context.tokens[start].sourceStart ||
        member.sourceRange.end !== context.tokens[end - 1].sourceEnd && !(i === receipts.length - 1 &&
          trailing && member.sourceRange.end === context.tokens[trailing.span.end - 1].sourceEnd)) return;
    if (!i) continue;
    const edge = projection.links[i - 1], marker = links[i - 1].synsem.cont.instructionRelationMarkers![0];
    if ((implicitCoordinationDelimiter(links[i - 1])
          ? !receipt.measured || !receipts[i - 1].measured || edge.kind !== "coordination"
          : edge.kind !== (marker.implicit ? "independent" : "sequence") || !edge.phaseBoundary) ||
        !!edge.implicit !== !!marker.implicit || edge.condition || edge.recipientDomain ||
        edge.from !== i - 1 || edge.to !== i || !equalStructuredValues(edge.sourceRange, marker.sourceRange)) return;
  }
  return result;
}

/** A declared attributive head can share an imperative spelling. Its
 * determined WITH argument and native full nominal license only this
 * local use; no actual boundary may license the interior directive. */
function coveredAttributiveAction(context: HpsgClauseContext, starts: Inventory, sign: HpsgSign,
  owner: AdviceFrame, start: number, end: number): boolean {
  const actions = sign.synsem.valence.instructionActions;
  if (actions?.length !== 1 || sign.synsem.head.method) return false;
  const action = selectedActionOrigin(actions[0]);
  const declared = intrinsicActionDirective(action);
  if (!declared || declared.explicit || action.polarity || action.modality) return false;
  const surface = context.state.input.slice(declared.head.start, declared.head.end);
  if (!resolveMedicationInstructionAction(surface, context.options)?.materialModifier) return false;
  const { tokens } = context;
  const article = sign.span.start - 1;
  if (article <= start || action.span.start !== tokens[sign.span.start].sourceStart ||
      !starts[article]?.some(({sign: part}) => part?.span.end === sign.span.start &&
        part.synsem.cont.eventSyntax?.kind === "modifier" && part.synsem.cont.eventSyntax.article) ||
      !starts[article]?.some(({sign: part}) => part?.span.end === end && part.type === "event-nominal-sign")) return false;
  return owner.args.some(arg => arg.relation === AdviceRelation.With &&
    (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Material ||
      arg.role === AdviceArgumentRole.Substance) &&
    arg.span?.start === tokens[article].sourceStart && arg.span.end === tokens[end - 1].sourceEnd &&
    action.span.end === arg.span.end);
}

export function selectedActivity(head: HpsgSign | undefined, phrase: HpsgSign | undefined) {
  if (head?.type !== "event-head-sign" || phrase?.type !== "event-complement-phrase" ||
      phrase.warnings?.length) return;
  const syntax = head.synsem.cont.eventSyntax, events = phrase.synsem.cont.eventSelections;
  if (syntax?.kind !== "head" || syntax.heads.length !== 1 ||
      events?.length !== 1 || events[0].daughters.length !== 1) return;
  const daughter = events[0].daughters[0], nominal = daughter.nominal;
  if (nominal.kind !== "activity" || nominal.start !== head.span.end || nominal.end !== phrase.span.end ||
      daughter.relation !== syntax.heads[0].relation || nominal.argument?.role !== AdviceArgumentRole.Activity ||
      !nominal.argument.codings?.length) return;
  return { head, phrase, nominal, event: events[0], codings: nominal.argument.codings };
}

/** A selected Activity can end at a conjunction as well as a sequence
 * delimiter. A bare Method there must be the same coded nominal. */
export function incidentActivity(context: HpsgClauseContext, starts: Inventory, start: number) {
  let head: HpsgSign | undefined, phrase: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    if (!sign) return;
    if (sign.type === "event-head-sign" && !head) head = sign;
    else if (sign.type === "event-complement-phrase" && !phrase) phrase = sign;
    else if (sign.type !== "instruction-sign" || !sign.synsem.valence.patientInstruction) return;
  }
  const activity = selectedActivity(head, phrase);
  if (!activity || activity.event.owner || !activity.event.timing ||
      activity.event.representation !== "instruction") return;
  const { nominal } = activity;
  for (const { sign } of starts[nominal.start] ?? []) {
    if (!sign || sign.span.end !== nominal.end) return;
    if (sign.type === "event-nominal-sign" || sign.type === "event-modifier-sign") continue;
    const syntax = context.clinicalCache.supportActivities?.get(sign)?.synsem.cont.eventSyntax;
    if (syntax?.kind !== "nominal" || syntax.nominal !== nominal) return;
  }
  return activity;
}

/** The repeated temporal governor published the original Event and its
 * entire Time argument. Only the finite Action that already selected that
 * exact argument may receive it when a lexical prefix also supplies Time. */
function authoredConjunctTime(time: HpsgSign, owner: AdviceFrame | undefined): boolean {
  const selections = time.synsem.cont.eventSelections, event = selections?.[0], actual = event?.timing?.arguments;
  const arg = actual?.[0];
  if (!owner || time.type !== "event-complement-phrase" || time.warnings?.length ||
      time.selectedScheduleDaughters || time.synsem.nonlocal?.scopeRequirements?.length ||
      selections?.length !== 1 || event?.owner || event?.kind !== "complement" || event.coordination ||
      event.representation !== "schedule" || event.start !== time.span.start || event.end !== time.span.end ||
      actual?.length !== 1 || arg?.role !== AdviceArgumentRole.Time || !arg.span || !arg.relation ||
      event.daughters.length !== 1 || !event.daughters[0].nominal.event || event.daughters[0].quantity ||
      time.synsem.head.schedule?.when?.length !== 1 || arg.normalized !== time.synsem.head.schedule.when[0]) return false;
  const chosen = arg.span;
  return owner.args.some(other => other.role === AdviceArgumentRole.Time && other.relation === arg.relation &&
    other.normalized === arg.normalized && (!other.conceptId || other.conceptId === arg.conceptId) &&
    other.span?.start === chosen.start && other.span.end === chosen.end);
}

export function selectedEventPart(starts: Inventory, time: HpsgSign, owner?: AdviceFrame): HpsgSign | undefined {
  if (!time.synsem.head.schedule?.when?.length ||
      !selectedTimeDaughter(starts, time) && !authoredConjunctTime(time, owner)) return;
  if (time.type === "event-complement-phrase") return time;
  return starts[time.span.start]?.find(d => d.sign?.type === "event-nominal-sign" &&
    d.sign.span.end === time.span.end)?.sign;
}

function extendSelectedTime(combineEvent: ProcedurePartners["combine"], phrase: HpsgSign, marker: HpsgSign, next: HpsgSign) {
  const tail = combineEvent(marker, next);
  const group = tail && combineEvent(phrase, tail);
  if (group && !group.warnings?.length) return group;
}

/** Extend a Time only through the owner's selected conjuncts.
 * The caller closes the domain on its own right boundary. */
export function coordinatedTime(context: HpsgClauseContext, starts: Inventory, first: HpsgSign, owner: AdviceFrame, end = owner.span.end) {
  if (owner.polarity || owner.modality || end > owner.span.end) return;
  const group = conjunctiveTimePrefix(context, starts, first, end, owner);
  if (group && context.tokens[group.span.end - 1].sourceEnd === end) return group;
}

/** Only originated Event daughters can supply a complete conjunction.
 * An enclosing measured Method can establish owner after this local group. */
export function conjunctiveTimePrefix(context: HpsgClauseContext, starts: Inventory, first: HpsgSign, end: number, owner?: AdviceFrame) {
  if (end <= context.tokens[first.span.end - 1].sourceEnd ||
      !starts[first.span.end]?.some(d => d.sign?.type === "event-coordinator-sign")) return;
  let phrase = first;
  const combineEvent = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine;
  while (context.tokens[phrase.span.end - 1].sourceEnd < end) {
    const marker = starts[phrase.span.end]?.find(d => d.sign?.type === "event-coordinator-sign")?.sign;
    const link = marker?.synsem.cont.eventSyntax;
    if (!marker) break;
    if (link?.kind !== "connector" || link.coordination !== "conjunction") return;
    const point = starts[marker.span.end]?.find(d => d.sign?.synsem.head.schedule?.when?.length)?.sign;
    const next = point && selectedEventPart(starts, point, owner);
    const group = next && extendSelectedTime(combineEvent, phrase, marker, next);
    if (!group?.synsem.head.schedule?.when?.length ||
        context.tokens[group.span.end - 1].sourceEnd > end) return;
    phrase = group;
  }
  if (phrase !== first) return phrase;
}


/** Use the actual bound Amount and each nominal selected by the same
 * Method before attaching a procedure or selecting a restricted Time. */
export function measuredSupport(context: HpsgClauseContext, starts: Inventory, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  method: HpsgSign, owner: AdviceFrame, end: number) {
  const { tokens } = context;
  const dose = sole(starts[method.span.end], s => !!s.synsem.head.dose?.unit);
  const binding = dose?.synsem.head.dose?.actionBinding;
  if (!dose || !binding || binding.preparation || selectedActionOrigin(binding.frame) !== owner) return;
  const first = sole(starts[dose.span.end], s => s.type === "event-complement-phrase" && !!s.synsem.head.schedule?.when);
  if (!first) return;
  const time = first.span.end === end ? first : coordinatedTime(context, starts, first, owner);
  if (!time || time.span.end !== end) return;
  for (let i = 0; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont, nonlocal } = sign.synsem;
    if (sign.span.end > end || sign.warnings?.length || nonlocal?.scopeRequirements?.length ||
        head.route && sign !== method || head.dose && sign !== dose || head.method && sign !== method ||
        valence.site || valence.prn || valence.instructionCondition || cont.guard || cont.condition || cont.clinicalAdjunct ||
        cont.instructionRelationMarkers?.length || cont.coordinationMarker && cont.coordinationMarker.coordination !== "conjunction" ||
        valence.instructionActions?.some(a => selectedActionOrigin(a) !== owner) ||
        head.schedule && (i < dose.span.end || !head.schedule.when?.length)) return;
  }
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  const measured = combineAdjacent(method, dose);
  const term = measured && combineAdjacent(measured, time);
  const selections = term?.synsem.cont.eventSelections, event = selections?.[0];
  if (!term || selections?.length !== 1 || !event?.owner || selectedActionOrigin(event.owner) !== owner ||
      event.representation !== "schedule" || event.start !== dose.span.end || event.end !== end ||
      term.synsem.head.dose?.actionBinding?.argument !== binding.argument ||
      term.synsem.head.dose?.actionBinding?.frame !== event.owner || !selectedDirectiveClosure(term).closed) return;
  let n = 0;
  for (const arg of owner.args) {
    if (arg.role === AdviceArgumentRole.Amount) continue;
    // The provisional Object can end at the recurrence governor.
    // Its entire source must belong to the signed Amount and governor.
    if (arg.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(arg) &&
        !arg.authoredPhrase && !arg.sourceId && !arg.sourceExtensions?.length && arg.span &&
        arg.span.start === binding.argument.span?.start && event.daughters[0]?.recurring &&
        arg.span.end === tokens[event.daughters[0].nominal.start - 1].sourceEnd &&
        !context.state.input.slice(binding.argument.span.end, tokens[event.start].sourceStart).trim()) continue;
    const nominal = event.daughters[n++]?.nominal;
    if (arg.role !== AdviceArgumentRole.Time || !nominal || !arg.span ||
        tokens[nominal.start].sourceStart !== arg.span.start || tokens[nominal.end - 1].sourceEnd !== arg.span.end) return;
  }
  if (n === event.daughters.length && term.synsem.head.schedule?.when?.length === n) return term;
}

function closedCoordinatedProcedures(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const { tokens, limit } = context;
  const terms: HpsgSign[] = [], markers: HpsgSign[] = [], frames: AdviceFrame[] = [];
  let trailing: HpsgSign | undefined, explicit = false, implicit = false;
  let complements: ProcedurePartners | undefined;
  let dualDelimiter = false, routed = false, alternative = false;
  // A Method can share its lexical occurrence with a product form.
  // Only the same Route with an independent overt confirmation can
  // discharge that projection in a directed procedure.
  const product = sole(starts[0], s => s.type === "phrase-sign" && !!s.synsem.head.route?.productFormKey);
  // A marked head can take its own Manner and then its local Activity.
  // Retain the selected daughters in source order for that deduction.
  const manners: { head: HpsgSign; modifier: HpsgSign; activity?: HpsgSign }[] = [];
  let hasActivity = false, measured: HpsgSign | undefined, safety: HpsgSign | undefined;
  const support = context.clinicalCache.supportActivities?.size;
  function closeStep(start: number, end: number, origin: AdviceFrame) {
    let local: HpsgSign | undefined;
    for (const {sign} of starts[start] ?? []) {
      const actions = sign?.synsem.valence.instructionActions;
      if (sign?.span.end !== end || actions?.length !== 1 ||
          !equalStructuredValues(actions[0].args, origin.args) ||
          sign.consumedTokenIndices.length !== end - start || !selectedDirectiveClosure(sign).closed) continue;
      if (!origin.args.length && sign.type === "method-sign") continue;
      if (local && !equalSynsemMeaning(local.synsem, sign.synsem) &&
          !(hasActivity && !local.synsem.valence.site && !sign.synsem.valence.site &&
            equalSynsemMeaning(procedureEventView(local.synsem), procedureEventView(sign.synsem)))) return;
      if (!local || sign.score > local.score) local = sign;
    }
    const method = starts[start]?.find(({sign}) => sign?.type === "method-sign" &&
      sign.synsem.head.method?.procedureHead && sign.synsem.valence.instructionActions?.length === 1)?.sign;
    let assembled = method ?? starts[start]?.find(({sign}) => sign?.type === "instruction-sign" &&
      sign.span.end < end && sign.synsem.valence.instructionActions?.length === 1)?.sign;
    // A selected Destination is internal to the transfer. An
    // independent Site projection must not displace an authored Site.
    if (hasActivity && local && origin.args.some(a => a.role === AdviceArgumentRole.Destination)) assembled = undefined;
    while (assembled && assembled.span.end < end) {
      const left: HpsgSign = assembled;
      let next: HpsgSign | undefined;
      const plan = complements ??= orderedRightOperands(adjacent, context, "port");
      // This production selects the last equivalent local completion.
      // Offer that support first, including within an equal port.
      const row = starts[left.span.end]?.slice().reverse();
      for (const { sign } of plan(left, row)) {
        const manner = sign.synsem.valence.instructionManners?.[0];
        const own = manner && selectedActionOrigin(manner.frame) === origin &&
          origin.args.indexOf(manner.argument) >= 0;
        if (sign.span.end > end || sign.synsem.valence.instructionActions?.length && !own ||
            !own && sign.type !== "site-sign" && sign.type !== "route-sign" && sign.type !== "event-complement-phrase") continue;
        if (sign.type === "event-complement-phrase" && sign.span.end !== end) continue;
        const candidate = plan.combine(left, sign);
        if (!candidate) continue;
        if (next && !equalSynsemMeaning(next.synsem, candidate.synsem)) return;
        if (support && own && !next) manners[terms.length] = { head: left, modifier: sign };
        next ??= candidate;
      }
      assembled = next;
    }
    const selected = assembled?.synsem.valence.instructionActions;
    if (origin.args.length && assembled?.span.end === end && selected?.length === 1 && selectedActionOrigin(selected[0]) === origin &&
        equalStructuredValues(selected[0].args, origin.args) && selectedDirectiveClosure(assembled).closed) local = assembled;
    if (!local || method && origin.args.length && !local.synsem.head.method &&
        !(hasActivity && method.synsem.head.method?.headClass === "procedure" &&
          origin.args.some(a => a.role === AdviceArgumentRole.Result))) return;
    for (let i = start; i < end; i++) for (const {sign} of starts[i] ?? []) {
      if (!sign) continue;
      const route = sign.synsem.head.route, chosen = local.synsem.head.route;
      const explicitRoute = sign.type === "route-sign" && route?.sourceRange && !route.productFormKey &&
        chosen && chosen.code === route.code && (equalStructuredValues(chosen.sourceRange, route.sourceRange) ||
          chosen.sourceRanges?.some(range => equalStructuredValues(range, route.sourceRange)));
      if (explicitRoute && !start) routed = true;
      if (sign === product && !i && route?.sourceRange && method && chosen?.code === route.code &&
          method.span.end === sign.span.end && equalStructuredValues(route.sourceRange, method.synsem.head.method?.sourceRange)) continue;
      // An inner form or anatomical projection can discharge only
      // its complete, signed argument. No external Route is consumed.
      if (sign.warnings?.length || sign.span.end > end || sign.synsem.nonlocal?.scopeRequirements?.length) return;
      const inner = sign.synsem.valence.instructionActions?.[0];
      if (hasActivity && i > start) {
        if (route && sign.type === "phrase-sign" && route.productFormKey &&
            origin.args.some(a => a.role === AdviceArgumentRole.Result && a.span?.start === tokens[i].sourceStart &&
              a.span.end === tokens[sign.span.end - 1].sourceEnd)) continue;
        if (safety && sign.type === "route-sign" && starts[i]?.some(d => d.sign?.synsem.valence.site &&
            d.sign.synsem.head.route?.code === route?.code && origin.args.some(a => ownsProcedureSite(a, d.sign!.synsem.valence.site!)))) continue;
        if (inner && independent(sign) && !inner.polarity && !inner.modality &&
            inner.predicate.lemma === origin.predicate.lemma && inner.span.end === origin.span.end &&
            equalStructuredValues(inner.args, origin.args) && (safety || method && sign.span.end <= method.span.end)) continue;
      }
      if (!explicitRoute && !independent(sign) ||
          sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.coordinationMarker ||
          i > start && sign.synsem.valence.instructionActions?.length &&
            !sign.synsem.valence.instructionManners?.some(manner => selectedActionOrigin(manner.frame) === origin &&
              origin.args.indexOf(manner.argument) >= 0) &&
            !coveredAttributiveAction(context, starts, sign, origin, start, end)) return;
    }
    return local;
  }

  for (let start = 0; start < limit;) {
    let origin: AdviceFrame | undefined, end = start, local: HpsgSign | undefined;
    for (const {sign} of starts[start] ?? []) {
      const actions = sign?.synsem.valence.instructionActions;
      if (!sign) continue;
      if (!independent(sign)) {
        if (!start && sign === product) continue;
        if (start || !support || measured || !sign.synsem.head.method?.supportVerb || actions?.length !== 1) return;
        measured = sign;
      }
      if (!actions?.length) continue;
      if (actions.length !== 1) return;
      const frame = selectedActionOrigin(actions[0]);
      if (hasActivity && !safety && frame.force === AdviceForce.Warning && frame.polarity === AdvicePolarity.Negate &&
          sign.span.end === limit && sign.type === "instruction-sign" && !frame.modality) safety = sign;
      if (frame.modality || safety !== sign && (frame.force !== AdviceForce.Sequence || frame.polarity) ||
          frame.span.start !== tokens[start].sourceStart ||
          origin && origin !== frame) return;
      origin = frame;
    }
    if (!origin) return;
    while (end < limit && tokens[end].sourceEnd <= origin.span.end) end++;
    if (end === start || tokens[end - 1].sourceEnd !== origin.span.end) return;
    if (!start && measured) {
      measured = measuredSupport(context, starts, adjacent, measured, origin, end);
      if (!measured) return;
      local = measured;
    } else {
      local = closeStep(start, end, origin);
      if (!local) return;
    }
    const activity = support && end < limit && incidentActivity(context, starts, end);
    if (activity) {
      const term = (complements ??= orderedRightOperands(adjacent, context, "port")).combine(local, activity.phrase);
      const event = term?.synsem.cont.eventSelections?.find(e => e.start === end);
      if (!term || !event?.owner || selectedActionOrigin(event.owner) !== origin ||
          event.daughters[0]?.nominal !== activity.nominal || event.representation !== "instruction" ||
          !selectedDirectiveClosure(term).closed) return;
      if (manners[terms.length]) manners[terms.length].activity = activity.phrase;
      local = term;
      end = local.span.end;
      hasActivity = true;
    }
    terms.push(local); frames.push(origin);
    if (end === limit) break;
    let marker: HpsgSign | undefined;
    for (const {sign} of starts[end] ?? []) {
      if (!sign || sign.span.end !== end + 1) return;
      if (sign.type === "event-coordinator-sign" && sign.synsem.cont.eventSyntax?.kind === "connector" &&
          sign.synsem.cont.eventSyntax.coordination === "conjunction") continue;
      if (marker || sign.type !== "connector-sign") return;
      const coord = sign.synsem.cont.coordinationMarker;
      if (coord && !coord.implicit && !sign.synsem.cont.instructionRelationMarkers?.length) {
        if (explicit && alternative !== (coord.coordination === "disjunction")) return;
        alternative = coord.coordination === "disjunction";
        explicit = true;
      } else if (sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
          sign.synsem.cont.instructionRelationMarkers[0].implicit &&
          sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then && !coord) implicit = true;
      else if (support && implicitCoordinationDelimiter(sign)) dualDelimiter = implicit = true;
      else return;
      marker = sign;
    }
    if (!marker) return;
    if (marker.span.end === limit) {
      if (!marker.synsem.cont.instructionRelationMarkers?.[0]?.implicit) return;
      trailing = marker;
    } else markers.push(marker);
    start = marker.span.end;
  }
  if (frames.length < 2 || markers.length !== frames.length - 1) return;

  const primary = terms[0].synsem;
  // A subsequent instruction may select both a Site and an Activity.
  // They must belong to that same Action and leave the primary Site intact.
  const localActivity = hasActivity && explicit && !measured && !safety;
  const directed = primary.head.method?.headClass === "administration" && (primary.head.route || localActivity) &&
    primary.valence.site?.actionOwner && terms.slice(1).every(({ synsem }) => {
      const { site } = synsem.valence, method = synsem.head.method;
      if (!site) return !method || method.headClass === "procedure";
      return localActivity && !method && site.actionOwner && synsem.cont.eventSelections?.some(e => e.owner === site.actionOwner);
    });
  const directedSequence = directed && !measured && !safety && (routed || localActivity);
  if (product && !routed) return;
  if (!directedSequence && (alternative || !implicit || (hasActivity ? explicit : !explicit || measured || safety))) return;
  let carrier: HpsgSign | undefined;
  if (hasActivity) for (const term of terms) {
    if (!term.synsem.valence.site || !term.synsem.head.method?.procedureHead) continue;
    if (carrier) return;
    carrier = term;
  }
  // A procedure with its own selected Manner and Activity can be the
  // only Method in an unmeasured sequence, without a treatment Site.
  const mannerProgram = hasActivity && !carrier && !measured && !safety;
  if (mannerProgram) {
    for (let i = 0; i < terms.length; i++) {
      const term = terms[i], { head, valence, cont } = term.synsem;
      const frame = valence.instructionActions?.[0], args = frames[i].args;
      if (!frame || valence.site || head.route || head.dose || valence.prn) return;
      if (!args.length) {
        if (!frameActionDefinition(frames[i], context.options)?.procedural || head.method || head.schedule) return;
        continue;
      }
      const manner = valence.instructionManners?.[0];
      if (args.length !== 1 || args[0].role !== AdviceArgumentRole.Manner || !manners[i] ||
          !manner || manner.frame !== frame || manner.argument !== args[0] ||
          !valence.instructions || valence.instructions.indexOf(manner.instruction) < 0) return;
      if (head.method) {
        if (carrier || head.method.headClass !== "procedure" || !head.method.procedureHead ||
            !selectedActionOwnsMethod(frame, head.method) || !manners[i].activity ||
            cont.eventSelections?.length !== 1 || cont.eventSelections[0].owner !== frame) return;
        carrier = term;
      } else if (head.schedule || cont.eventSelections?.length) return;
    }
  } else if (dualDelimiter || !directed && frames.some(frame => !frame.args.length)) return;
  if (hasActivity && !carrier) return;
  const combineAdjacent = (complements ??= orderedRightOperands(adjacent, context, "port")).combine;
  const combineUtterance = orderedRightOperands(utterance, context, "ordinal").combine;
  let closedTail = false;
  // Shared Method, Site and instruction Activity are inherited from
  // the prefix. The Site-bearing Method closes on the left marker
  // until a measured Method has already bound the administration.
  function attach(a: HpsgSign, j: number, b: HpsgSign) {
    const marker = markers[j - 1];
    if (b === safety) {
      const adjunct = compileDaughterPlan(markedAdjunctRule(), context).combine(marker, b, undefined, "port");
      return adjunct && combineUtterance(a, adjunct);
    }
    if (mannerProgram && manners[j]) {
      const { head, modifier, activity } = manners[j];
      const onset = combineAdjacent(marker, head);
      let marked = onset && combineAdjacent(onset, modifier);
      if (marked && activity) marked = combineAdjacent(marked, activity);
      if (marked && b === carrier && trailing && j + 1 === terms.length) {
        marked = combineAdjacent(marked, trailing);
        closedTail = true;
      }
      return marked && combineAdjacent(a, marked);
    }
    if (mannerProgram || marker.synsem.cont.coordinationMarker && !directedSequence || b === carrier && !measured) {
      const marked = combineAdjacent(a, marker);
      return marked && combineAdjacent(marked, b);
    }
    const combine = directed || hasActivity ? combineAdjacent : combineUtterance;
    const marked = combine(marker, b);
    return marked && combine(a, marked);
  }
  let joined: HpsgSign | undefined;
  if (hasActivity && !directedSequence) {
    joined = terms[0];
    for (let i = 1; joined && i < terms.length; i++) joined = attach(joined, i, terms[i]);
  } else joined = joinLinkedOperands(terms, i => markers[i].synsem.cont.coordinationMarker?.coordination, attach);
  const terminal = hasActivity && !measured && !safety && carrier?.synsem.head.method?.headClass === "procedure"
    ? combineAdjacent : combineUtterance;
  const root = joined && trailing && !closedTail ? terminal(joined, trailing) : joined;
  const course = root?.synsem.cont.utterance;
  if (!root || course?.pending || root.span.end !== limit ||
      (course ? course.members.length !== course.links.length + 1 : !directed && !hasActivity)) return;
  const actions: AdviceFrame[] = [], localEdges: NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>[number][] = [];
  const single = (directed || hasActivity) && (!course || course.members.length === 1) ?
    course?.members[0].synsem ?? root.synsem : undefined;
  if (hasActivity) {
    if (!single || !carrier || !equalStructuredValues(single.head.method, (measured ?? carrier).synsem.head.method) ||
        !equalStructuredValues(single.head.dose, measured?.synsem.head.dose) ||
        measured && !equalStructuredValues(single.head.schedule, measured.synsem.head.schedule) ||
        mannerProgram && !equalStructuredValues(single.head.schedule, carrier.synsem.head.schedule) ||
        !equalStructuredValues(single.valence.site?.range, carrier.synsem.valence.site?.range) ||
        single.head.route?.code !== carrier.synsem.head.route?.code ||
        single.cont.instructionRelationMarkers?.length && (!trailing ||
          !equalStructuredValues(single.cont.instructionRelationMarkers, trailing.synsem.cont.instructionRelationMarkers)) ||
        single.cont.coordinationMarker) return;
    let n = 0;
    for (const term of terms) for (const event of term.synsem.cont.eventSelections ?? []) {
      const actual = single.cont.eventSelections?.[n++];
      if (!event.owner || !actual?.owner || selectedActionOrigin(actual.owner) !== selectedActionOrigin(event.owner) ||
          actual.start !== event.start || actual.end !== event.end ||
          !equalStructuredValues(event.daughters, actual.daughters)) return;
    }
    if (n !== single.cont.eventSelections?.length) return;
  } else if (single) {
    const owner = single.valence.site?.actionOwner;
    if (!owner || selectedActionOrigin(owner) !== frames[0] || single.head.dose || single.head.schedule ||
        !equalStructuredValues(single.head.method, primary.head.method) ||
        !equalStructuredValues(single.head.route, primary.head.route) ||
        !equalStructuredValues(single.valence.site?.range, primary.valence.site?.range) ||
        !owner.args.some(arg => ownsProcedureSite(arg, single.valence.site!))) return;
  }
  if (single) {
    for (const action of single.valence.instructionActions ?? []) actions.push(action);
    for (const edge of single.valence.instructionCoordinations ?? []) localEdges.push(edge);
  } else for (const member of course!.members) {
    const a = actions.length, selected = member.synsem.valence.instructionActions, head = member.synsem.head;
    const actual = terms[a]?.synsem.head, last = a + (selected?.length ?? 0) - 1;
    if (member.authored === false || member.choice || member.allowance ||
        !selected?.length || !head.method?.procedureHead || !head.route || head.dose || head.schedule ||
        !equalStructuredValues(head.method, actual?.method) || !equalStructuredValues(head.route, actual?.route) ||
        member.sourceRange.start !== frames[a]?.span.start ||
        member.sourceRange.end !== frames[last]?.span.end &&
          !(last === frames.length - 1 && trailing && member.sourceRange.end === tokens[limit - 1].sourceEnd)) return;
    for (const action of selected) actions.push(action);
    for (const edge of member.synsem.valence.instructionCoordinations ?? []) localEdges.push(edge);
  }
  if (actions.length !== frames.length) return;
  const outerEdges = course?.links ?? [];
  const sequence = single?.cont.instructionRelations;
  let internal = 0, external = 0, next = 0;
  for (let i = 0; i < frames.length; i++) {
    const selected = terms[i].synsem.valence.instructionActions?.[0];
    if (selectedActionOrigin(actions[i]) !== frames[i] ||
        !equalStructuredValues(actions[i].args, hasActivity ? selected?.args : frames[i].args) ||
        actions[i].polarity !== frames[i].polarity) return;
    if (!i || terms[i] === safety) continue;
    const marker = markers[i - 1], conjunction = marker.synsem.cont.coordinationMarker;
    if (conjunction) {
      const edge = localEdges[internal++];
      if (!edge || !!edge.implicit !== !!conjunction.implicit || edge.coordination !== conjunction.coordination ||
          !equalStructuredValues(edge.sourceRange, conjunction.sourceRange) ||
          selectedActionOrigin(edge.left) !== frames[i - 1] ||
          selectedActionOrigin(edge.right) !== frames[i]) return;
      if (!conjunction.implicit) continue;
      // A comma can declare both coordination and an implicit Then.
      // Verify both native edges against the same two occurrences.
      if (!sequence || !implicitCoordinationDelimiter(marker)) return;
    }
    if (sequence) {
      const edge = sequence[next++], declared = marker.synsem.cont.instructionRelationMarkers![0];
      if (!edge || !edge.implicit || edge.kind !== declared.kind || !edge.from.action || !edge.to.action ||
          selectedActionOrigin(edge.from.action) !== frames[i - 1] ||
          selectedActionOrigin(edge.to.action) !== frames[i] ||
          !equalStructuredValues(edge.sourceRange, declared.sourceRange)) return;
    } else {
      const edge = outerEdges[external++], declared = marker.synsem.cont.instructionRelationMarkers![0];
      if (!edge || edge.implicit !== declared.implicit || edge.kind !== "independent" || !edge.phaseBoundary ||
          edge.condition || edge.recipientDomain || edge.from !== external - 1 || edge.to !== external ||
          !equalStructuredValues(edge.sourceRange, declared.sourceRange)) return;
    }
  }
  return internal === localEdges.length && external === outerEdges.length && next === (sequence?.length ?? 0) ? root : undefined;
}


/** Native sparse procedures have one Directive per Action, but only a
 * completed local Method/material Event contributes an instruction row.
 * These are scalar observations of the original producer; they never hold
 * a manufactured Sign, a flattened prefix or an alternative semantic row. */
export interface ProcedureSequenceBoundary {
  readonly actionStart: number;
  readonly actionEnd: number;
  readonly originStart: number;
  readonly originEnd: number;
  readonly headStart: number;
  readonly headEnd: number;
  readonly activityForm: HpsgInstructionDirective["activityForm"];
  readonly nonfinite: boolean;
  readonly cleansing: boolean;
  readonly terminalRinse?: boolean;
  readonly localNominalAdvice?: true;
  /** Original singleton boundary observation. The selected path and its
   * positions are carried separately by the whole producing interface. */
  readonly technique: IndependentActionTechnique;
}

export interface ProcedureSequenceConstraint extends HpsgActiveConstraint {
  /** The same closed, unmeasured member can receive Need without losing its sequence ports. */
  readonly localNeed?: import("./guarded-directive-domains").ScalarUnificationConstraint;
  /** The closed preparation also owns one independently nominated local Activity. */
  readonly localPreparationActivity?: import("./guarded-directive-domains").ScalarUnificationConstraint;
  /** A complete procedure Object can keep its own local Event without opening Need. */
  readonly localObjectActivity?: import("./guarded-directive-domains").ScalarUnificationConstraint;
  readonly kind: "procedure-sequence";
  readonly type: HpsgType;
  readonly traits: number;
  readonly members: number;
  readonly directives: number;
  readonly rows: number;
  readonly events: number;
  readonly relations: number;
  readonly features: number;
  readonly owned: number;
  readonly method: ProcedureMethodInterface;
  readonly ownerClosedSite?: true;
  readonly siteMembers?: true;
  /** Exact observable Site classes: 0, 1, 2, odd-many or even-many.
   * Undefined keeps interacting techniques or links open. */
  readonly siteArity?: SiteArity;
  readonly beginsWithSite?: true;
  readonly endsWithSite?: true;
  readonly technique: ProcedureSequenceTechnique;
  /** A positive preparation head may open an independent scope. */
  readonly preparationOnly?: true;
  /** The one selected duration Action retains its alternative role. */
  readonly singleDuration?: true;
  /** The native body is an associative list of independent positive Actions.
   * An exterior marker is not part of this proof until its join. */
  readonly serial?: true;
  /** Every internal edge has an associative Method and no technique effect. */
  readonly neutral?: true;
  /** Complete token support, including an attached exterior marker. */
  readonly spanStart: number;
  readonly spanEnd: number;
  /** Closed body source support, excluding an exterior marker. */
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly first: ProcedureSequenceBoundary;
  readonly last: ProcedureSequenceBoundary;
  readonly markerSide?: "leading" | "trailing";
  readonly marker?: ProcedureSequenceMarkerConstraint;
}

export interface ProcedureSequenceMarkerConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-sequence-marker";
  readonly type: "connector-sign";
  readonly traits: number;
  readonly members: 0;
  readonly rows: 0;
  readonly features: 0;
  readonly owned: 0;
  readonly relation: AdviceRelation.Before | AdviceRelation.After | AdviceRelation.Then;
  readonly implicit?: true;
  /** The same marker also marks an original action conjunct. */
  readonly coordinates?: true;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
}

export type ProcedureSequenceInputConstraint = ProcedureSequenceConstraint | ProcedureSequenceMarkerConstraint;

export const CLOSED_PROCEDURE_TRAITS = SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS["instruction-action"] |
  SIGN_TRAIT_BITS.procedure | SIGN_TRAIT_BITS["scope-target"];

function sparseProcedureTraits(method: ProcedureMethodInterface, rows: number, marked = false, site = false): number {
  let traits = CLOSED_PROCEDURE_TRAITS;
  if (rows) traits |= SIGN_TRAIT_BITS.adjunct;
  if (site) traits |= SIGN_TRAIT_BITS.site | SIGN_TRAIT_BITS.complement;
  if (method.kind === "method-fields") {
    traits |= SIGN_TRAIT_BITS["administration-head"];
    if (method.fields.productFormKey) traits |= SIGN_TRAIT_BITS["method-specialization"];
  }
  if (marked) traits |= SIGN_TRAIT_BITS.marked;
  return traits;
}

function sparseBoundaryKey(value: ProcedureSequenceBoundary): string {
  return [value.actionStart, value.actionEnd, value.originStart, value.originEnd,
    value.headStart, value.headEnd, value.activityForm, Number(value.nonfinite),
    Number(value.cleansing), Number(!!value.terminalRinse), value.technique.key, Number(!!value.localNominalAdvice)].join(":");
}

// The receiving production distinguishes zero, one, an exact pair,
// and parity beyond the pair. These classes are closed under addition:
// no later join can make a many-Site operand an exact pair again.
// The identity of a surviving Site remains on its original source.
type SiteArity = 0 | 1 | 2 | 3 | 4;

function joinedSiteArity(left: SiteArity, right: SiteArity): SiteArity {
  const sum = left + right;
  return sum <= 2 ? sum as SiteArity : sum % 2 ? 3 : 4;
}

export function completedProcedureScope(value: ProcedureSequenceConstraint): boolean {
  // The scalar Scope interface reads the original action and relation
  // columns. An open marker, Method or embedded Event needs its own ports.
  const closedHead = value.members === 1 && value.directives === 1 && !!value.neutral && !value.first.nonfinite &&
    value.sourceStart === value.first.actionStart && value.sourceEnd === value.first.actionEnd;
  return (value.type === "procedure-sequence-phrase" || closedHead) && !value.markerSide && !value.rows && !value.events &&
    value.method.kind === "absent-method" && !!(value.traits & SIGN_TRAIT_BITS["scope-target"]);
}

/** The packed Then equation is unary-indexable where neither endpoint
 * can form a crossing technique and both original Method domains are
 * absent. Other feature combinations need the full binary equation. */
export function inertThenSiteArity(value: ProcedureSequenceConstraint): SiteArity | undefined {
  const count = value.siteArity;
  if (count === undefined || count < 2 && !value.neutral ||
      value.marker && value.marker.relation !== AdviceRelation.Then ||
      value.method.kind !== "absent-method" || !inertProcedureSequenceTechnique(value.technique)) return;
  return count;
}
export function spansSitePair(value: ProcedureSequenceConstraint): boolean {
  return value.siteArity === 2 && !!value.beginsWithSite && !!value.endsWithSite;
}

type ProcedureSequenceFields = Omit<ProcedureSequenceConstraint, "kind" | "key" | "countFreeKey">;
function sparseProcedureConstraint(fields: ProcedureSequenceFields): ProcedureSequenceConstraint {
  const key = ["procedure-sequence", fields.type, fields.traits, fields.members, fields.directives,
    fields.rows, fields.events, fields.relations, fields.features, fields.owned, fields.method.key, fields.technique.key,
    Number(!!fields.ownerClosedSite), Number(!!fields.siteMembers), fields.siteArity,
    Number(!!fields.beginsWithSite), Number(!!fields.endsWithSite),
    fields.spanStart, fields.spanEnd, fields.sourceStart, fields.sourceEnd, Number(!!fields.preparationOnly), Number(!!fields.singleDuration), Number(!!fields.serial),
    sparseBoundaryKey(fields.first), sparseBoundaryKey(fields.last), Number(!!fields.neutral), fields.markerSide, fields.marker?.key].join("|");
  return { ...fields, kind: "procedure-sequence", key, countFreeKey: key };
}

/** Reuse the original native closure/source observation. A duration
 * Action retains its existing declaration; an argumentless complete Action
 * enters this sequence declaration only. Both actual leaves have no row,
 * Event or scope and retain their original Directive, without a verb filter. */
export function procedureSequenceConstraint(context: HpsgClauseContext, sign: HpsgSign, localNominal?: AdviceFrame):
  ProcedureSequenceConstraint | undefined {
  let action = procedureActionConstraint(sign) ?? closedProcedureActionObservation(sign, "empty");
  if (!action) {
    const observed = closedProcedureActionObservation(sign, "closed-arguments", context, localNominal);
    const frame = observed && sign.synsem.valence.instructionActions![0];
    const definition = frame && frameActionDefinition(frame, context.options);
    if (!observed || !definition?.procedural || definition.primaryAdministrationHead) return;
    action = observed;
  }
  const technique = procedureSequenceLeafTechnique(action.technique);
  if (!technique) return;
  const frame = sign.synsem.valence.instructionActions![0];
  const directive = sign.synsem.valence.instructionDirectives![0];
  const origin = selectedActionOrigin(frame);
  if (origin.span.start >= origin.span.end) return;
  const method = procedureMethodInterfaceIndex(context).native(undefined);
  const traits = signTraits(sign);
  if (traits !== sparseProcedureTraits(method, 0)) return;
  const argument = frame.args.length === 1 ? frame.args[0] : undefined;
  // The extra source port belongs to a caller-selected lexical definition
  // and its complete uncoded Object. The stock head keeps its existing
  // Time, ordering, and follow-on receivers, even when its code collides.
  const selected = context.options?.instructionActionMap && selectedLexicalActionDefinition(frame);
  const localNominalAdvice = selected && selected !== getMedicationInstructionAction(selected.code) &&
    argument?.role === AdviceArgumentRole.Object && argument.span?.end === frame.span.end &&
    !hasAdviceArgumentFacts(argument) && !argument.medicationReferenceI18n && !argument.administrationSiteReference ? true : undefined;
  const boundary: ProcedureSequenceBoundary = {
    actionStart: frame.span.start, actionEnd: frame.span.end,
    originStart: origin.span.start, originEnd: origin.span.end,
    headStart: directive.head.start, headEnd: directive.head.end, activityForm: directive.activityForm,
    nonfinite: false, cleansing: unlocatedCleansingAction(frame), terminalRinse: terminalRinseAction(frame), localNominalAdvice, technique: action.technique
  };
  return sparseProcedureConstraint({
    type: sign.type, traits, members: 1, directives: 1, rows: 0, events: 0, relations: 0,
    features: action.features, owned: action.owned, method, technique, siteArity: 0,
    preparationOnly: frame.predicate.semanticClass === "prepare" || frame.predicate.semanticClass === "prepare_device" ? true : undefined,
    singleDuration: durationProcedure(sign.synsem) ? true : undefined,
    serial: inertProcedureSequenceTechnique(technique) ? true : undefined, neutral: true,
    spanStart: sign.span.start, spanEnd: sign.span.end,
    sourceStart: sign.tokens[0].sourceStart, sourceEnd: sign.tokens[sign.tokens.length - 1].sourceEnd,
    first: boundary, last: boundary
  });
}

/** A local bound argument extends only the frontier of this original
 * member. Its source origin, owned head and technique do not move. */
export function refineLocalSequenceMember(source: ProcedureSequenceConstraint, type: HpsgType, traits: number,
  spanEnd: number, sourceEnd: number): ProcedureSequenceConstraint | undefined {
  if (source.members !== 1 || source.rows || source.events || source.markerSide ||
      source.traits !== traits || source.method.kind !== "absent-method" ||
      !inertProcedureSequenceTechnique(source.technique)) return;
  const boundary = { ...source.first, actionEnd: sourceEnd };
  return sparseProcedureConstraint({ ...source, localNeed: undefined, type, spanEnd, sourceEnd,
    first: boundary, last: boundary });
}

/** The Method producer already proved the original one-time Action/Event
 * binding. Its bounded fields are transferred without reading or flattening
 * the completed source. The local row remains separate from its owner. */
export function procedureSequenceConstraintFromAtom(atom: ProcedureAtomConstraint):
  ProcedureSequenceConstraint | undefined {
  const occurrence = atom.sequence;
  if (!occurrence || occurrence.traits !== sparseProcedureTraits(occurrence.method, 1) ||
      occurrence.actionStart !== occurrence.sourceStart || occurrence.actionEnd !== occurrence.sourceEnd) return;
  const technique = procedureSequenceLeafTechnique(occurrence.technique);
  if (!technique) return;
  const boundary: ProcedureSequenceBoundary = {
    actionStart: occurrence.actionStart, actionEnd: occurrence.actionEnd, originStart: occurrence.originStart, originEnd: occurrence.originEnd,
    headStart: occurrence.headStart, headEnd: occurrence.headEnd, activityForm: occurrence.activityForm,
    nonfinite: atom.nonfinite, cleansing: atom.cleansing, technique: occurrence.technique
  };
  return sparseProcedureConstraint({
    type: atom.type, traits: occurrence.traits, members: 1, directives: 1, rows: 1, events: 1, relations: 0,
    features: atom.features, owned: atom.owned, method: occurrence.method, technique, neutral: true,
    spanStart: occurrence.spanStart, spanEnd: occurrence.spanEnd, sourceStart: occurrence.sourceStart, sourceEnd: occurrence.sourceEnd,
    first: boundary, last: boundary
  });
}

/** The Site was closed by the original adjacent equation on the actual
 * Action and nominal. Only its aggregate presence is an outward rank/role
 * observation; the actual Site owner stays on the original source. */
export function procedureSequenceConstraintForSite(context: HpsgClauseContext, boundary: ProcedureSequenceBoundary, type: HpsgType,
  spanStart: number, spanEnd: number, owned: number): ProcedureSequenceConstraint | undefined {
  // This zero-row projection represents only the selected Action. A local
  // qualifier outside that Action needs its own scheduling/indication row.
  if (context.tokens[spanEnd - 1].sourceEnd !== boundary.actionEnd) return;
  const technique = procedureSequenceLeafTechnique(boundary.technique);
  if (!technique) return;
  const method = procedureMethodInterfaceIndex(context).native(undefined);
  return sparseProcedureConstraint({
    type, traits: sparseProcedureTraits(method, 0, false, true),
    members: 1, directives: 1, rows: 0, events: 0, relations: 0, features: 3, owned,
    method, ownerClosedSite: true, siteMembers: true, siteArity: 1,
    beginsWithSite: true, endsWithSite: true, technique, neutral: true,
    spanStart, spanEnd, sourceStart: boundary.actionStart, sourceEnd: boundary.actionEnd,
    first: boundary, last: boundary
  });
}

function onlySparseProcedureFields(value: object, fields: readonly string[]): boolean {
  for (const field of Object.keys(value))
    if ((value as Record<string, unknown>)[field] !== undefined && fields.indexOf(field) < 0) return false;
  return true;
}

/** Observe an actual lexical connector, never a manufactured relation token.
 * The lexical producer has already resolved terminology/provider aliases;
 * this predicate reads its typed relation and exact authored support only. */
export function procedureSequenceMarkerConstraint(sign: HpsgSign): ProcedureSequenceMarkerConstraint | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const markers = cont.instructionRelationMarkers, conjunction = cont.coordinationMarker;
  if (conjunction && (!conjunction.implicit || conjunction.coordination !== "conjunction" ||
      !onlySparseProcedureFields(conjunction, ["coordination", "sourceRange", "implicit"]) ||
      markers?.length !== 1 || !markers[0].implicit ||
      markers[0].sourceRange.start !== conjunction.sourceRange?.start ||
      markers[0].sourceRange.end !== conjunction.sourceRange?.end)) return;
  if (sign.type !== "connector-sign" || sign.construction || sign.fs.type !== sign.type ||
      !sign.fs.features.SYNSEM || !sign.tokens.length ||
      !onlySparseProcedureFields(head, []) || !onlySparseProcedureFields(valence, []) ||
      !onlySparseProcedureFields(cont, ["instructionRelationMarkers", "coordinationMarker"]) ||
      nonlocal && !onlySparseProcedureFields(nonlocal, []) ||
      markers?.length !== 1 || markers[0].implicit && markers[0].kind !== AdviceRelation.Then ||
      markers[0].kind !== AdviceRelation.Before && markers[0].kind !== AdviceRelation.After && markers[0].kind !== AdviceRelation.Then ||
      !onlySparseProcedureFields(markers[0], ["kind", "sourceRange", "implicit"]) ||
      sign.warnings?.length || sign.selectedScheduleDaughters?.length || sign.ownedScheduleDaughterStart !== undefined ||
      sign.choiceClockStops?.length || sign.prohibitedAlternative || sign.siteTokenIndices?.length ||
      !markers[0].implicit && (sign.evidence.length !== 1 || sign.evidence[0].lexicalCategory !== "connector") ||
      sign.tokens.length !== sign.span.end - sign.span.start || sign.consumedTokenIndices.length !== sign.tokens.length) return;
  for (let index = 0; index < sign.tokens.length; index++)
    if (sign.tokens[index].index !== sign.span.start + index ||
        sign.consumedTokenIndices[index] !== sign.span.start + index) return;
  const marker = markers[0], source = marker.sourceRange, relation = marker.kind;
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After && relation !== AdviceRelation.Then) return;
  if (source.start !== sign.tokens[0].sourceStart || source.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      source.start >= source.end) return;
  const traits = signTraits(sign);
  if (traits !== (SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.marker)) return;
  const key = ["procedure-sequence-marker", traits, marker.kind, Number(!!marker.implicit), Number(!!conjunction),
    sign.span.start, sign.span.end, source.start, source.end].join("|");
  return { kind: "procedure-sequence-marker", type: "connector-sign", traits,
    members: 0, rows: 0, features: 0, owned: 0, relation, implicit: marker.implicit ? true : undefined,
    coordinates: conjunction ? true : undefined, spanStart: sign.span.start, spanEnd: sign.span.end, sourceStart: source.start, sourceEnd: source.end,
    key, countFreeKey: key };
}

/** The original selector is used in its original order. This family proves
 * empty condition/coordination fields at its leaves and preserves them;
 * scope and coordinate-actions therefore cannot require omitted Sign guards.
 * Undefined leaves an undeclared native obligation open. It is not a new
 * grammatical refusal of the original construction. */
export function composeProcedureSequenceConstraint(context: HpsgClauseContext,
  left: ProcedureSequenceInputConstraint, right: ProcedureSequenceInputConstraint, packed?: true):
  ProcedureSequenceConstraint | undefined {
  if (left.spanEnd !== right.spanStart) return;
  const selection = selectSchema(left.traits, right.traits, undefined, undefined, false);
  if (!selection || selection.construction.operation !== "unify") return;
  if (left.kind === "procedure-sequence-marker" || right.kind === "procedure-sequence-marker") {
    if (left.kind === "procedure-sequence-marker" && right.kind === "procedure-sequence-marker") return;
    const leading = left.kind === "procedure-sequence-marker";
    const marker = left.kind === "procedure-sequence-marker" ? left :
      right.kind === "procedure-sequence-marker" ? right : undefined;
    const body = left.kind === "procedure-sequence" ? left :
      right.kind === "procedure-sequence" ? right : undefined;
    if (!marker || !body || body.marker || body.markerSide ||
        selection.construction.kind !== "head-marker" || selection.motherType !== "head-marker-phrase" ||
        selection.construction.headSide !== (leading ? "right" : "left") ||
        (leading ? marker.sourceEnd > body.sourceStart : body.sourceEnd > marker.sourceStart)) return;
    if (marker.implicit && (body.method.kind !== "absent-method" || body.events ||
        !leading && marker.spanEnd === context.limit)) return;
    return sparseProcedureConstraint({
      // The marker still needs its other operand. The body's stand-alone
      // scope/cadence receipt cannot certify this open mother as complete.
      ...body, localNeed: undefined, type: selection.motherType, traits: sparseProcedureTraits(body.method, body.rows, true, !!body.ownerClosedSite),
      spanStart: left.spanStart, spanEnd: right.spanEnd, markerSide: leading ? "leading" : "trailing", marker
    });
  }
  if (selection.construction.kind !== "procedure-sequence" ||
      selection.motherType !== "procedure-sequence-phrase" || selection.construction.headSide) return;
  // Only the boundary between these two completed bodies is discharged.
  // Leading-left/trailing-right or two unresolved markers are other native
  // operations, not permissions to invent or drop a relation column.
  const marker = left.markerSide === "trailing" && !right.marker && !right.markerSide ? left.marker :
    right.markerSide === "leading" && !left.marker && !left.markerSide ? right.marker : undefined;
  if (!marker || left.sourceEnd > marker.sourceStart || marker.sourceEnd > right.sourceStart ||
      left.last.originEnd > marker.sourceStart || marker.sourceEnd > right.first.originStart ||
      left.sourceEnd > right.sourceStart) return;
  const siteMembers = left.siteMembers || right.siteMembers;
  if (marker.implicit && (left.method.kind !== "absent-method" || right.method.kind !== "absent-method" ||
      left.events || right.events || !siteMembers && (left.preparationOnly || right.preparationOnly))) return;
  const anySite = left.ownerClosedSite || right.ownerClosedSite;
  const separateSites = left.ownerClosedSite && right.ownerClosedSite;
  if (anySite && (left.method.kind !== "absent-method" || right.method.kind !== "absent-method" ||
      left.events || right.events || separateSites && marker.relation !== AdviceRelation.Then)) return;
  const ownerClosedSite = anySite && !separateSites ? true : undefined;
  const serial = !anySite && left.serial && right.serial && marker.relation === AdviceRelation.Then;
  // Record the proof on the actual production. The packed graph may
  // share its association; explicitly requested constructions stay valid.
  const neutralTechnique = neutralProcedureTechniqueEdge(left.technique, right.technique, marker.relation);
  const neutral = !separateSites && left.neutral && right.neutral && neutralTechnique &&
    associativeProcedureMethod(left.method, right.method);
  const siteArity = left.siteArity !== undefined && right.siteArity !== undefined &&
    marker.relation === AdviceRelation.Then && neutralTechnique ? joinedSiteArity(left.siteArity, right.siteArity) : undefined;
  if (packed && right.members !== 1) {
    if (siteArity && siteArity > 1) {
      // Each pair of closed Sites has different actual owners. Their
      // Then equation retains neither aggregate when joined, and one
      // aggregate if just one daughter has it. Thus an even run has no
      // aggregate; an odd run can retain exactly its odd-position ports.
      // A single rightmost Action retains its own eligible port. The
      // only additional split needed keeps any earlier eligible port by
      // cancelling the last two Sites together, with their actual
      // intervening zero-Site Actions and the authored ordered links.
      // A Site-specific later recipient still sees every such owner.
      if (!(siteArity % 2 && spansSitePair(right))) return;
    } else if (serial || neutral) {
      // The closed neutral relation retains the same source columns and
      // dependencies across associations. Explicit deduction still accepts
      // every association; packed construction need not allocate them.
      return;
    }
  }
  // This is the original explicit-edge technique operation, including its
  // retained left-path priority and After's temporal orientation. The result
  // records bounded positions in the actual unchanged Action columns.
  const technique = composeProcedureSequenceTechnique(left.technique, right.technique,
    left.members, right.members, marker.relation);
  const method = procedureMethodInterfaceIndex(context).compose(left.method, right.method);
  if (!method) return;
  const members = left.members + right.members, rows = left.rows + right.rows;
  return sparseProcedureConstraint({
    type: selection.motherType, traits: sparseProcedureTraits(method, rows, false, !!ownerClosedSite),
    ownerClosedSite, siteMembers, siteArity,
    beginsWithSite: siteArity !== undefined && siteArity <= 2 ? left.beginsWithSite : undefined,
    endsWithSite: siteArity !== undefined && siteArity <= 2 ? right.endsWithSite : undefined,
    members, directives: left.directives + right.directives, rows, events: left.events + right.events,
    relations: left.relations + right.relations + 1,
    features: members + rows + Number(method.kind === "method-fields") + 1,
    owned: left.owned + right.owned, method, technique,
    preparationOnly: left.preparationOnly && right.preparationOnly,
    serial: serial ? true : undefined, neutral: neutral ? true : undefined,
    spanStart: left.spanStart, spanEnd: right.spanEnd, sourceStart: left.sourceStart, sourceEnd: right.sourceEnd,
    first: left.first, last: right.last
  });
}
