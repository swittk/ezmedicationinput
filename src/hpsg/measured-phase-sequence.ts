import { selectedDirectionalNominals } from "./directional-event-product";
import { sole } from "./procedure-sequence-domains";
import { selectedMeasuredAmountNominal } from "./action-binding";
import { selectedActionOrigin } from "../action-origin";
import { previousTimeOfAmount } from "../instruction-action-parser";
import { disjointBodySiteSelections } from "../body-site-selection";
import { registeredNativeDaughter } from "./daughter-relation";
import { nativeSourceMeaning } from "./source-history";
import type { NativeUnificationSource } from "./unification";
import { intrinsicElapsedPoint, singleDurationComplement, relativeDayOffset, selectedRelativePhaseInterval, type NativeElapsedPoint } from "./duration-valence";
import { ownsSealedIndication } from "./sealed-indication";
import { orderedRightOperands, sharedDaughterViews } from "./selected-operands";
import { hardConditionDelimiter, implicitCoordinationDelimiter, nominalRepeat, predicateSelectsRepeat, unboundConjunctiveClockPositions } from "./action-scope";
import { hasAdviceArgumentFacts } from "../advice";
import { AdviceArgumentRole, AdviceRelation, EventTiming, type TextRange } from "../types";
import { equalStructuredValues } from "../stable-structure";
import { joinIndependentOperands, orderedIntervals } from "./closed-native-product";
import { ownedClinicalSourceRanges, sourceLength } from "./chart";
import { INSTRUCTION_LEADING_SEPARATORS, MEAL_TIMING_BY_RELATION } from "./lexical-classes";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventMeasureArgument, isCalendarGovernor, sharedDisplacementTarget, selectedLeadingEventDisplacement } from "./event-constituents";
import { coordinatedClockAdjustment, continuedMeasureSource, datedReplacementPair, defersScheduleAtBoundary, inheritedPosition, admitsSequenceCadence, blocksTimeInheritance, postposedNeed, regimenAdjustmentObservation, sameConditionMarkerPrefix, terminalDelimiter, utteranceLink } from "./utterance";
import type { HpsgUtteranceMember } from "./utterance-model";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgInstructionConditionDaughter, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Lexicon = readonly (readonly { readonly sign?: HpsgSign }[] | undefined)[];
type Production = HpsgPhraseRule<HpsgClauseContext>;

function openScope(sign: HpsgSign): boolean {
  const { cont, valence, nonlocal } = sign.synsem;
  return !!(sign.warnings?.length || nonlocal?.scopeRequirements?.length || cont.guard || cont.condition ||
    cont.utterance || valence.instructionCondition || valence.prn || valence.instructionSiteEllipsis);
}

function openScopeOutsideCondition(sign: HpsgSign): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem;
  return Boolean(sign.warnings?.length || sign.selectedScheduleDaughters || nonlocal?.scopeRequirements?.length ||
    Object.keys(head).length || Object.keys(valence).some(key => key !== "instructionCondition") ||
    Object.keys(cont).length);
}

function civilInterval(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !!s.head.schedule?.sourceRanges?.length &&
    (!!selectedRelativePhaseInterval(s) || relativeDayOffset(s.head.schedule) !== undefined &&
      !!s.valence.temporal?.durations?.some(d => d.kind === "relative-interval" && d.relation === AdviceRelation.After));
}

function phaseConnector(starts: Lexicon, sign: HpsgSign): "parallel" | "sequence" | undefined {
  if (sign.type !== "connector-sign" || openScope(sign)) return;
  const { coordinationMarker: marker, instructionRelationMarkers: relation } = sign.synsem.cont;
  if (marker?.coordination === "conjunction" && !marker.implicit && !relation?.length) return "parallel";
  if (relation?.length !== 1 || relation[0].kind !== AdviceRelation.Then) return;
  if (!relation[0].implicit && !marker) return "sequence";
  if (!relation[0].implicit || !marker?.implicit || marker.coordination !== "conjunction") return;
  for (const { sign: right } of starts[sign.span.end] ?? [])
    if (right && civilInterval(right)) return "sequence";
}

/** The registered lexical daughter owns the temporal wording, not a new
 * frequency or an endpoint. A full Action/Time mother must still select it. */
function sourceOnlyTime(sign: HpsgSign): boolean {
  if (sign.type !== "schedule-sign") return false;
  const { head, valence, cont, nonlocal } = sign.synsem;
  return !!head.schedule?.sourceRanges?.length && Object.keys(head).length === 1 &&
    Object.keys(head.schedule).length === 1 && !Object.keys(valence).length &&
    cont.clauseKind === "administration" && Object.keys(cont).length === 1 &&
    !sign.warnings?.length && !nonlocal?.scopeRequirements?.length;
}

function explicitLinks(context: HpsgClauseContext, starts: Lexicon, parallel: boolean, from: number): HpsgSign[] | undefined {
  const { limit } = context;
  const links: HpsgSign[] = [], kind = parallel ? "parallel" : "sequence";
  for (let start = from + 1; start < limit - 1; start++) {
    for (const { sign } of starts[start] ?? []) {
      if (!sign || phaseConnector(starts, sign) !== kind) continue;
      const previous = links[links.length - 1];
      // A terminal marker has no right phase at a final punctuation
      // daughter either. Its coextensive original temporal adjunct can
      // finish the preceding reference; do not consume a real successor.
      if (!parallel && previous && sign.span.end + 1 === limit) {
        const trailing = starts[sign.span.end];
        if (trailing?.length && trailing.every(e => e.sign?.span.end === limit && terminalDelimiter(e.sign)) &&
            starts[start]?.some(e => e.sign?.span.end === sign.span.end && sourceOnlyTime(e.sign))) continue;
      }
      if (previous && start < previous.span.end) {
        // A Then and its separator-prefixed spelling license the same
        // boundary. Only the latter can own the full connector interval.
        if (parallel || previous.span.end !== sign.span.end || previous.span.start === start) return;
        for (let j = previous.span.start; j < start; j++)
          if (!INSTRUCTION_LEADING_SEPARATORS.has(context.tokens[j].original)) return;
        continue;
      }
      links.push(sign);
    }
  }
  if (!links.length) return;
  return links;
}

/** A measured continuation either owns its administering Method or selects it
 * from the preceding dated infusion. In either case only the complete original
 * transition can bind both local runtimes; a guard does not start a Clock. */
export function datedRuntimePhase(context: HpsgClauseContext, starts: Lexicon, adjacent: Production, utterance: Production,
  complete: (context: HpsgClauseContext, starts: Lexicon, head: HpsgSign, end: number) => HpsgSign | undefined) {
  if (!context.dateSpans.length) return;
  function measuredAt(at: number) {
    const method = sole(starts[at], s => s.type === "method-sign" && !!s.synsem.head.method?.durationValence);
    const frame = method?.synsem.valence.instructionActions?.[0];
    if (!method || method.synsem.head.method?.headClass !== "administration" || !frame || frame.polarity || frame.modality) return;
    const amount = sole(starts[method.span.end], s => {
      const q = s.synsem.head.dose?.clinicalQuantity;
      return s.type === "dose-sign" && q?.status === "resolved" && q.representation === "dose-with-rate-ratio" &&
        !!q.administrationDuration && !q.administrationDuration.comparator && !q.rateNumerator && !q.carrierVolume;
    });
    if (!amount) return;
    const measured = registeredNativeDaughter(adjacent, context, method, amount);
    if (measured?.synsem.head.dose?.clinicalQuantity === amount.synsem.head.dose?.clinicalQuantity) return measured;
  }
  const initial = measuredAt(0);
  if (!initial) return;
  const edges = explicitLinks(context, starts, false, 0);
  if (edges?.length !== 1 || edges[0].synsem.cont.instructionRelationMarkers?.[0]?.implicit) return;
  const link = edges[0], at = link.span.start;
  const first = complete(context, starts, initial, at), saved = first?.synsem.head;
  if (!first || openScope(first) || first.span.end !== at || !saved?.schedule?.boundsStart || !saved.schedule.timeOfDay?.length ||
      saved.dose?.clinicalQuantity !== initial.synsem.head.dose?.clinicalQuantity) return;
  // An expressly headed, whole second runtime is a complete administration
  // before sequencing; no clock or quantity may be donated by the predecessor.
  const headed = measuredAt(link.span.end);
  let timed = headed;
  if (headed) {
    if (headed.span.end !== context.limit) return;
  } else {
    const date = sole(starts[link.span.end], s => !!s.synsem.head.schedule?.boundsStart &&
      !s.synsem.head.dose && !s.synsem.head.method && !s.synsem.cont.utterance);
    const dose = sole(starts[date?.span.end ?? link.span.end], s => s.type === "dose-sign" && !!s.synsem.head.dose?.unit &&
      s.synsem.head.dose.value !== undefined && !s.synsem.head.dose.actionBinding && !s.synsem.head.dose.unresolvedAmount);
    timed = date && dose ? registeredNativeDaughter(adjacent, context, date, dose) : dose;
    if (!dose || timed?.synsem.head.dose !== dose.synsem.head.dose) return;
  }
  const right = timed && complete(context, starts, timed, context.limit);
  const local = right?.synsem, runtime = local?.valence.temporal?.durations;
  if (!right || openScope(right) || right.span.end !== context.limit || !local?.head.dose || !local.head.schedule) return;
  if (!headed) {
    // Only disjoint, ordered authored dates certify an inherited recipient.
    // Same-day ranges, reversed dates and competing windows remain in the chart.
    if (runtime?.length !== 1 || !local.head.schedule.timeOfDay?.length || !local.head.schedule.boundsStart ||
        saved.schedule.boundsStart >= local.head.schedule.boundsStart ||
        local.head.schedule.boundsEnd && local.head.schedule.boundsEnd < local.head.schedule.boundsStart) return;
  }
  const marked = registeredNativeDaughter(utterance, context, link, right);
  const full = marked && registeredNativeDaughter(utterance, context, first, marked);
  const body = full?.synsem.cont.utterance, edge = body?.links[0];
  if (!full || full.span.start || full.span.end !== context.limit || full.consumedTokenIndices.length !== context.limit ||
      full.warnings?.length || body?.pending || body?.members.length !== 2 || body.links.length !== 1 ||
      !edge?.phaseBoundary || edge.implicit || edge.kind !== "sequence" || edge.from !== 0 || edge.to !== 1 ||
      !equalStructuredValues(edge.sourceRange, link.synsem.cont.instructionRelationMarkers![0].sourceRange)) return;
  const retained = body.members[0].synsem.head, next = body.members[1].synsem;
  const selected = next.valence.temporal?.durations?.[0], nextQ = next.head.dose?.clinicalQuantity;
  if (retained.dose?.clinicalQuantity !== saved.dose?.clinicalQuantity || retained.method !== saved.method ||
      next.head.dose?.value !== local.head.dose.value || next.head.dose?.unit !== local.head.dose.unit ||
      !nextQ?.administrationDuration || nextQ.administrationDuration.comparator ||
      !equalStructuredValues(retained.schedule?.sourceRanges, saved.schedule.sourceRanges) ||
      !equalStructuredValues(next.head.schedule?.sourceRanges, local.head.schedule.sourceRanges) ||
      !equalStructuredValues(next.head.schedule?.timeOfDay, local.head.schedule.timeOfDay) ||
      next.head.schedule?.boundsStart !== local.head.schedule.boundsStart ||
      next.head.schedule?.boundsEnd !== local.head.schedule.boundsEnd) return;
  if (headed) {
    if (next.head.method !== local.head.method || nextQ !== local.head.dose.clinicalQuantity ||
        next.head.schedule?.count !== 1 || retained.schedule?.count !== 1) return;
  } else if (next.head.method !== saved.method || nextQ.administrationDuration.value !== local.head.schedule.duration ||
      nextQ.administrationDuration.unit !== local.head.schedule.durationUnit || selected?.selectedScope !== "administration" ||
      !equalStructuredValues(selected.sourceRange, runtime![0].sourceRange)) return;
  return full;
}

interface PhaseExtent {
  start: number;
  end: number;
  onset?: HpsgSign;
  priorPoint?: NativeElapsedPoint;
  prefix?: HpsgSign;
  modifier?: HpsgSign;
  allowance?: HpsgSign;
  replacement?: HpsgSign;
  cadenceChange?: HpsgSign;
  reference?: HpsgSign;
  exception?: HpsgSign;
  indicated?: HpsgSign;
  need?: HpsgSign;
  terminalGuard?: HpsgSign;
  openNeed?: { start: number; end: number; readings: HpsgSign[]; markers?: Set<HpsgSign>; typed: boolean };
  alternatives?: HpsgSign[];
  weekdayChoice?: HpsgSign;
  amount?: HpsgSign;
  amounts?: readonly HpsgSign[];
  markedTimes?: ReadonlyMap<number, HpsgSign[]>;
  positionMarkers?: ReadonlyMap<number, HpsgSign[]>;
  method?: HpsgSign;
  routes: HpsgSign[];
  sites: HpsgSign[];
  timings: HpsgSign[];
  bounds: HpsgSign[];
}

const referenceQualifierFields: ReadonlySet<string> = new Set([
  "frequency", "frequencyMax", "frequencyWithinDay", "period", "periodMax", "periodUnit", "timingCode",
  "dayOfWeek", "dayOfMonth", "weekdayOrdinal", "calendarEvents", "repeatCycle", "cycleDayConstraint", "sourceRanges"
]);
function referenceQualifier(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  const schedule = head.schedule;
  if (!schedule?.sourceRanges?.length || head.dose || head.method || head.route ||
      valence.site || valence.prn || valence.instructionActions?.length ||
      cont.coordinationMarker || cont.clinicalAdjunct || cont.eventSelections?.length) return false;
  for (const key in schedule) if (!referenceQualifierFields.has(key)) return false;
  return schedule.frequency !== undefined || schedule.period !== undefined ||
    !!schedule.dayOfWeek?.length || !!schedule.dayOfMonth?.length || !!schedule.calendarEvents?.length;
}

function calendarPosition(sign: HpsgSign): boolean {
  const schedule = sign.synsem.head.schedule;
  return !!(schedule?.dayOfWeek?.length || schedule?.dayOfMonth?.length);
}

function clockPosition(sign: HpsgSign): boolean {
  return sign.synsem.head.schedule?.timeOfDay?.length === 1 && sign.synsem.valence.temporal?.clocks?.length === 1;
}

/** A fixed administered amount and the runtime selected by its lexical
 * constituent are one measured daughter, not a second Course. The phase
 * rule must still close both the measured owner and its timing reference. */
function measuredRuntimeSource(sign: HpsgSign, method: HpsgSign | undefined) {
  const dose = sign.synsem.head.dose, q = dose?.clinicalQuantity, runtime = q?.administrationDuration;
  const range = sign.synsem.head.schedule?.sourceRanges?.[0];
  if (method?.span.end !== sign.span.start || !runtime || !range || !q || !dose || sign.synsem.head.route ||
      !method.synsem.head.method?.durationValence || q.representation !== "dose-with-rate-ratio" ||
      q.status !== "resolved" || !q.projectedDose || dose.value !== q.projectedDose.value || dose.unit !== q.projectedDose.unit ||
      q.denominators.length !== 1 || q.denominators[0].dimension !== "time" || q.denominators[0].value !== runtime.value ||
      q.denominators[0].unit !== runtime.unit || runtime.comparator || q.rateNumerator || q.carrierVolume ||
      range.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) return;
  return { range, runtime };
}

function phaseExtent(starts: Lexicon, start: number, end: number, last: boolean, parallel: boolean, dated = false,
  admitsMeasured?: (method: HpsgSign, amount: HpsgSign) => boolean,
  afterClosedMixedPhase = false): PhaseExtent | undefined {
  let replacement: HpsgSign | undefined, reference: HpsgSign | undefined, alternatives: HpsgSign[] | undefined;
  let replacementAmount: HpsgSign | undefined;
  let weekdayChoice: HpsgSign | undefined;
  let indicated: HpsgSign | undefined, exception: HpsgSign | undefined, need: HpsgSign | undefined;
  let onset: HpsgSign | undefined, allowance: HpsgSign | undefined;
  let priorPoint: NativeElapsedPoint | undefined;
  let opaqueNeedEnd: number | undefined;
  let openNeed: PhaseExtent["openNeed"];
  let terminalGuard: HpsgSign | undefined;
  let amount: HpsgSign | undefined, method: HpsgSign | undefined;
  let amounts: HpsgSign[] | undefined;
  const timings: HpsgSign[] = [], bounds: HpsgSign[] = [], routes: HpsgSign[] = [], sites: HpsgSign[] = [];
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont } = sign.synsem;
    // The original selector owns its linker, and the adjacent dimensional
    // Amount owns its whole nominal. Interior readings (including a Site
    // spanning the linker and qualifier) may compete locally, but cannot
    // introduce a second phase daughter inside this proved replacement.
    if (replacementAmount && i > start && sign !== replacementAmount &&
        sign.span.end <= replacementAmount.span.end) continue;
    if (exception && i > exception.span.start && sign.span.end <= exception.span.end &&
        blocksTimeInheritance(exception.synsem) &&
        (valence.instructionCondition || valence.prn || head.schedule || cont.eventSyntax)) continue;
    if (reference && i >= reference.span.end && (valence.instructionCondition || valence.prn)) {
      // A condition can precede or follow this recipient's Course.
      // Keep both native attachments. The winner must own the selected
      // indication and the independent duration in this same phase.
      const candidate = indicated?.span.start === i ? indicated : postposedNeed(starts, i, false, end);
      if (!candidate || indicated && candidate !== indicated ||
          !last && candidate.span.end === end && !bounds.some(bound => bound.span.end === i)) return;
      indicated = candidate;
      continue;
    }
    if (need && i > need.span.start && sign.span.end <= need.span.end) continue;
    if (terminalGuard && (i === terminalGuard.span.start && sameConditionMarkerPrefix(sign, terminalGuard) ||
        i > terminalGuard.span.start && sign.span.end <= terminalGuard.span.end)) continue;
    if (openNeed && i === openNeed.start &&
        (openNeed.readings.indexOf(sign) >= 0 || openNeed.markers?.has(sign))) continue;
    if (!parallel && (amounts || amount && method) && !reference && (valence.prn || valence.instructionCondition)) {
      let candidate = need?.span.start === i ? need : postposedNeed(starts, i);
      if (!candidate) {
        // The native proof accepts a longer opaque fallback only when
        // the shorter signed finding and the written Course exhaust
        // this local body. An independent terminal delimiter is outside.
        const contentEnd = last && starts[end - 1]?.some(({ sign: dot }) =>
          dot?.span.end === end && terminalDelimiter(dot)) ? end - 1 : end;
        candidate = postposedNeed(starts, i, false, contentEnd);
        if (candidate && candidate.span.end < contentEnd) opaqueNeedEnd = contentEnd;
      }
      if (!candidate) {
        // Keep the complete native alternatives in the local phase chart.
        // Neither signed extent can supply a following measured head.
        if (openNeed || need || i === start) return;
        const contentEnd = last && starts[end - 1]?.some(({ sign: dot }) =>
          dot?.span.end === end && terminalDelimiter(dot)) ? end - 1 : end;
        const condition = sign.synsem.valence.instructionCondition;
        if (condition?.clinicalGuard && condition.clinicalCondition && !condition.prnReading && !condition.alternative &&
            !condition.calendarDayCondition && !condition.predicateTiming &&
            sign.type === "medication-guard-phrase" && sign.span.end === contentEnd && !openScopeOutsideCondition(sign) &&
            starts[i]?.every(({ sign: other }) => other === sign || sameConditionMarkerPrefix(other, sign))) {
          if (!amounts) amounts = [amount!];
          terminalGuard = sign;
          continue;
        }
        const readings: HpsgSign[] = [];
        let markers: Set<HpsgSign> | undefined;
        let short = false, full = false, typed = false;
        for (const { sign: guard } of starts[i] ?? []) {
          if (guard && sameConditionMarkerPrefix(guard, sign)) {
            (markers ??= new Set()).add(guard);
            continue;
          }
          const value = guard?.synsem.valence.instructionCondition;
          if (!guard || guard.type !== "medication-guard-phrase" ||
              value?.clinicalCondition?.kind !== "state" ||
              value.relation !== AdviceRelation.If && value.relation !== AdviceRelation.When ||
              guard.span.end > contentEnd || guard.warnings?.length || guard.synsem.nonlocal?.scopeRequirements?.length ||
              guard.synsem.cont.utterance || guard.synsem.cont.coordinationMarker ||
              guard.synsem.head.method || guard.synsem.head.dose || guard.synsem.head.schedule ||
              guard.synsem.valence.instructionActions?.length || guard.synsem.valence.instructionReferences?.length) return;
          if (guard.span.end === contentEnd) {
            // A signed long predicate can denote an independent clinical
            // condition. A shorter dose+course proof cannot discharge it.
            const predicate = value.predicate;
            if (!predicate || "operator" in predicate || predicate.measurement || predicate.aspect ||
                value.clinicalGuard || value.calendarDayCondition || value.prnReading || value.predicateTiming) return;
            typed = !!value.clinicalCondition.finding || hasAdviceArgumentFacts(predicate);
            full = true;
          } else if (value.prnReading && starts[guard.span.end]?.some(({ sign: bound }) =>
              bound?.span.end === contentEnd && bound.synsem.head.schedule?.duration &&
              bound.synsem.head.schedule.sourceRanges?.length)) short = true;
          else return;
          readings.push(guard);
        }
        if (!short || !full) return;
        if (!amounts) amounts = [amount!];
        openNeed = { start: i, end: contentEnd, readings, markers, typed };
        continue;
      }
      if (candidate.span.end > end || sign.span.end > candidate.span.end && sign.span.end !== opaqueNeedEnd ||
          need && candidate !== need) return;
      if (!amounts) amounts = [amount!];
      need = candidate;
      continue;
    }
    if (sign.span.end > end || openScope(sign) || valence.instructionReferences?.length ||
        valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.polarity || w.frame.modality) ||
        cont.scopedAdministrations?.length) return;
    const adjunct = cont.clinicalAdjunct;
    // The excluded position has its own nominal. A Time wholly inside
    // that nominal competes locally, without requiring a second dose.
    if (adjunct) {
      if (!reference || parallel || exception || sign.type !== "clinical-adjunct-sign" ||
          !adjunct.excludedPosition || adjunct.evidence.length !== 1 || adjunct.localRanges.length !== 1 ||
          !equalStructuredValues(adjunct.localRanges[0], adjunct.excludedPosition.range) ||
          adjunct.evidence[0].kind !== "calendar-exclusion" || reference.span.end > i) return;
      exception = sign;
    }
    if (cont.regimenAdjustment) {
      if (parallel || !start || i !== start || replacement || cont.regimenAdjustment !== "replace-target" ||
          !head.schedule?.sourceRanges?.length) return;
      replacement = sign;
      for (const { sign: candidate } of starts[sign.span.end] ?? []) {
        const dose = candidate?.synsem.head.dose;
        if (candidate?.type !== "dose-sign" || candidate.span.end > end ||
            !dose?.unit || dose.unresolvedAmount || dose.clinicalQuantity || dose.actionBinding) continue;
        if (replacementAmount && replacementAmount !== candidate) {
          replacementAmount = undefined;
          break;
        }
        replacementAmount = candidate;
      }
    }
    // An onset selects its local measured recipient. A predecessor-dependent
    // onset keeps its signed duration until the ordinary sequence binds it.
    if (!parallel && start && i === start) {
      const point = intrinsicElapsedPoint(sign.synsem);
      if (point?.timingReference === "previous" || civilInterval(sign) || valence.temporal?.independentPhaseOrigin &&
          head.schedule?.phaseStartReference === "treatment-day-start" &&
          head.schedule.treatmentStartOffsetDays !== undefined && head.schedule.sourceRanges?.length) {
        if (onset) return;
        onset = sign;
        if (point?.timingReference === "previous") priorPoint = point;
      }
    }
    if (head.schedule?.timingReference === "previous") {
      if (parallel || !start && (!amount || amount.synsem.head.dose?.unit) ||
          reference || !head.schedule.sourceRanges?.length) return;
      reference = sign;
    }
    if (cont.coordinationMarker?.coordination === "disjunction") {
      // An overt alternative between two signed Clocks does not
      // require an Event lexeme elsewhere in the prescription. The
      // measured production still selects both positions and their
      // actual coordinator under the governing Amount.
      const prior = timings[timings.length - 1];
      const clocks = amount && !reference && !replacement && sign.type === "connector-sign" &&
        !cont.coordinationMarker.implicit && prior?.span.end === i && clockPosition(prior) &&
        starts[sign.span.end]?.some(entry => entry.sign && entry.sign.span.end <= end && clockPosition(entry.sign));
      if (parallel || !clocks && !starts[i]?.some(entry => {
        const event = entry.sign?.synsem.cont.eventSyntax;
        return event?.kind === "connector" && event.coordination === "disjunction" && entry.sign!.span.end === sign.span.end;
      })) return;
      if (reference && last && timings.some(day => day.span.end === i && day.synsem.head.schedule?.dayOfWeek?.length) &&
          starts[sign.span.end]?.some(d => d.sign?.span.end === end && d.sign.synsem.head.schedule?.dayOfWeek?.length)) {
        if (weekdayChoice || sign.synsem.cont.coordinationMarker?.implicit) return;
        weekdayChoice = sign;
      } else (alternatives ??= []).push(sign);
    }
    if (sign.type === "route-sign" && head.route?.sourceRange) routes.push(sign);
    // The initial target can be shared by following cadences. A Route's
    // own anatomical noun, e.g. “by mouth”, does not introduce a target.
    if (valence.site && !(reference && reference.span.start <= i && sign.span.end <= reference.span.end) &&
        !routes.some(r => r.span.start <= i && sign.span.end <= r.span.end)) {
      if (start && !parallel || sign.type !== "site-sign" || !valence.site.coding?.code || !valence.site.range ||
          valence.site.coordination || valence.site.lateralComplementRequired) return;
      sites.push(sign);
    }
    if (valence.instructionActions?.length) {
      if (i !== (onset?.span.end ?? start) || sign.type !== "method-sign" || valence.instructionActions.length !== 1 ||
          head.method?.headClass !== "administration" || valence.instructionActions[0].polarity ||
          valence.instructionActions[0].modality || method && method !== sign) return;
      method = sign;
    }
    const scalar = !parallel && method && sign.type === "dose-sign" && head.dose && !head.dose.unit
      ? head.dose.actionBinding : undefined;
    const scalarOwner = scalar && method?.synsem.valence.instructionActions?.[0];
    const selectedTime = scalar && previousTimeOfAmount(scalar.argument);
    const referencedAmount = scalar && scalarOwner && scalar.argument.role === AdviceArgumentRole.Amount &&
      scalarOwner === scalar.frame && scalarOwner.args.indexOf(scalar.argument) >= 0 &&
      selectedTime && scalarOwner.args.indexOf(selectedTime) >= 0;
    if (sign.type === "dose-sign" && head.dose && (head.dose.unit || referencedAmount)) {
      if (head.dose.actionBinding?.preparation || head.dose.unresolvedAmount || head.dose.clinicalQuantity &&
          !measuredRuntimeSource(sign, method)) return;
      const prior = amounts?.[amounts.length - 1] ?? amount;
      if (!prior) amount = sign;
      else if (prior.span.end === sign.span.end) {
        if (prior.synsem.head.dose!.unit !== head.dose.unit) return;
        if (i === prior.span.start && sign !== prior) {
          if (!method || method.span.end !== i || !admitsMeasured || amounts) return;
          const hasPrior = admitsMeasured(method, prior), hasCurrent = admitsMeasured(method, sign);
          if (hasPrior === hasCurrent) return;
          if (hasCurrent) amount = sign;
        }
      } else {
        if (parallel || sign.span.start < prior.span.end || reference || replacement) return;
        (amounts ??= [amount!]).push(sign);
      }
    }
    const schedule = head.schedule;
    // A nominal inside a target selector is a local competitor. It
    // imposes no second time requirement on the resulting administration.
    if (!schedule?.sourceRanges?.length || exception && sign.span.end <= exception.span.end ||
        replacement && replacement !== sign && sign.span.end <= replacement.span.end) continue;
    if (schedule.duration !== undefined || schedule.boundsEnd || dated && schedule.boundsStart) {
      const owned = amount && i > amount.span.start && sign.span.end === amount.span.end &&
        measuredRuntimeSource(amount, method);
      // Do not treat the interior bare time measure of that exact lexical
      // runtime as a new end date. Other units or independent ranges remain.
      const range = schedule.sourceRanges[0], span = sign.synsem.valence.temporal?.durations?.[0];
      if (!(owned && schedule.duration === owned.runtime.value && schedule.durationUnit === owned.runtime.unit &&
          span?.kind === "duration" && !span.relation && span.sourceRange.start === range.start &&
          owned.range.start < range.start && range.end === owned.range.end)) bounds.push(sign);
    }
    if (!parallel && schedule.count !== undefined && sign.span.end === end &&
        Object.keys(schedule).every(key => key === "count" || key === "countMax" || key === "sourceRanges")) {
      if (allowance) return;
      allowance = sign;
    }
    if (sign === reference || schedule.period || schedule.frequency || schedule.when ||
        schedule.timeOfDay || schedule.dayOfWeek || schedule.dayOfMonth) timings.push(sign);
  }
  if (amount && !amount.synsem.head.dose?.unit && !reference) return;
  if (parallel) {
    if (!sites.length || !amount) return;
    const daughters = [amount, ...sites, ...routes, ...timings, ...bounds];
    if (method) daughters.push(method);
    for (let i = start; i < end; i++)
      if (!daughters.some(d => d.span.start <= i && i < d.span.end)) return;
  } else if (!start && (!amount || !timings.length)) return;
  if (onset && (!method || !amount || amounts || reference || replacement || method.span.end !== amount.span.start ||
      (!priorPoint && civilInterval(onset) ? !timings.length || !!alternatives || !!routes.length || !!need || !!allowance :
        !!timings.length || !!bounds.length || amount.span.end !== end && !(priorPoint && last &&
          starts[amount.span.end]?.some(({ sign }) => sign?.span.end === end && terminalDelimiter(sign)))))) return;
  if (!parallel && !onset && (!amount || !timings.length)) {
    if (!start || method || routes.length || sites.length || !amount && !timings.length) return;
    // The overt daughters must exhaust an elliptical phase. A separate
    // direction, head or target can change the antecedent it selects.
    // A unitless Amount with an independent cadence can inherit its
    // unit. A homographic frequency does not prove the whole prior
    // Amount was elided. Leave both attachments in competition.
    if (!amount && starts[start]?.some(({ sign }) =>
        sign?.type === "dose-sign" && sign.synsem.head.dose?.value !== undefined &&
        !sign.synsem.head.dose.unit && timings.some(t => t.span.start === sign.span.end))) return;
    const daughters = amount ? [amount, ...bounds] : [...timings, ...bounds];
    const coveredEnd = afterClosedMixedPhase && amount?.span.end === end - 1 &&
      starts[end - 1]?.some(({ sign }) => sign?.span.end === end && terminalDelimiter(sign)) ? end - 1 : end;
    for (let i = start; i < coveredEnd; i++)
      if (!daughters.some(d => d.span.start <= i && i < d.span.end)) return;
  }
  // A homograph entirely inside the selected anatomical target (OD, for
  // example) competes in the local chart. It adds no separate Time obligation.
  const independentTimings = parallel ? timings.filter(t =>
    !sites.some(site => site.span.start <= t.span.start && t.span.end <= site.span.end)) : timings;
  let markedTimes: Map<number, HpsgSign[]> | undefined, positionMarkers: Map<number, HpsgSign[]> | undefined;
  if (amounts) {
    markedTimes = new Map();
    positionMarkers = new Map();
    for (let at = start; at < end; at++) for (const { sign } of starts[at] ?? []) {
      const marker = sign?.synsem.cont.coordinationMarker;
      if (!sign || !marker ||
          marker.coordination !== "conjunction" && marker.coordination !== "disjunction") continue;
      const relations = sign.synsem.cont.instructionRelationMarkers;
      if (marker.implicit && marker.coordination === "disjunction") continue;
      // One lexical boundary can offer both local coordination and an
      // implicit transition. Only the native completed intra-phase link
      // may settle that choice, not the alternate lexical encoding.
      if (relations?.length && (!marker.implicit || marker.coordination !== "conjunction" ||
          relations.length !== 1 || !relations[0].implicit || relations[0].kind !== "then" ||
          !equalStructuredValues(marker.sourceRange, relations[0].sourceRange))) continue;
      const prior = positionMarkers.get(sign.span.end);
      if (prior) prior.push(sign);
      else positionMarkers.set(sign.span.end, [sign]);
    }
    for (const timing of independentTimings) {
      const at = timing.span.start, prior = markedTimes.get(at);
      if (prior) prior.push(timing);
      else markedTimes.set(at, [timing]);
    }
  }
  return { start, end, onset, priorPoint, allowance, replacement, reference, exception, indicated, need, terminalGuard, openNeed, alternatives, weekdayChoice, amount, amounts, markedTimes, positionMarkers, method,
    routes, sites, timings: independentTimings, bounds };
}

/** Multiple measured positions retain their own quantities, local
 * selector and extent. The phase shares only its authored course. No
 * proof can consume a choice or role that reaches outside this body. */
function phasePositionsOwned(
  part: PhaseExtent, members: readonly HpsgUtteranceMember[], start: number, stop: number,
  selectedTimes?: readonly (readonly HpsgSign[])[], terminalNeed = false
): boolean {
  const amounts = part.amounts;
  if (!amounts) return false;
  const guard = part.terminalGuard?.synsem.valence.instructionCondition;
  const selected: HpsgUtteranceMember[] = [];
  for (let i = start; i < stop; i++) {
    const member = members[i];
    if (member.daughters) for (const daughter of member.daughters) selected.push(daughter);
    else selected.push(member);
  }
  let pos = 0;
  for (let i = 0; i < amounts.length; i++) {
    const expected = amounts[i], begin = pos, first = selected[pos];
    if (!first) return false;
    const times = selectedTimes?.[i], group = first.choice?.groupId;
    if (group && !times || times && times.length > 1 && !group) return false;
    pos += times?.length ?? 1;
    for (let current = begin; current < pos; current++) {
      const member = selected[current];
      if (!member || member.choice?.groupId !== group) return false;
      const { head, valence, cont, nonlocal } = member.synsem;
      const expectedGuard = guard && i + 1 === amounts.length && current + 1 === pos ? guard.clinicalCondition : undefined;
      if (guard && !equalStructuredValues(cont.clinicalAdjunct?.condition, expectedGuard)) return false;
      if (member.authored === false || member.allowance ||
          nonlocal?.scopeRequirements?.length || valence.instructionReferences?.length || !ownsSealedIndication(
            terminalNeed && i + 1 < amounts.length ? undefined : part.need ?? part.indicated, member.synsem) ||
          valence.instructionCondition || cont.scopedAdministrations?.length || cont.guard || cont.condition ||
          !head.schedule || !head.dose) return false;
      const wanted = expected.synsem.head.dose!;
      if (wanted.unit !== head.dose.unit || wanted.value !== head.dose.value ||
          wanted.comparator !== head.dose.comparator || !equalStructuredValues(wanted.range, head.dose.range)) return false;
      // An inherited position may carry the actual Action-to-Amount
      // binding, or the signed Amount itself with no Action frame.
      // Identical numeric quantities cannot substitute for either.
      const donor = first.synsem.head.dose?.actionBinding, binding = head.dose.actionBinding;
      if (member !== first && (donor || binding)) {
        if (!donor?.argument || !binding || binding.argument !== donor.argument ||
            selectedActionOrigin(binding.frame) !== selectedActionOrigin(donor.frame)) return false;
      } else {
        const matches = expected.synsem.valence.temporal?.doseRanges;
        if (!matches?.length || !matches.every(range => valence.temporal?.doseRanges?.some(actual =>
            range.start === actual.start && range.end === actual.end))) return false;
      }
      const time = times?.[current - begin];
      if (time ? !ownsTime(time, member.synsem) :
          !part.markedTimes?.get(expected.span.end)?.some(candidate =>
            candidate.span.end <= (amounts[i + 1]?.span.start ?? part.end) && ownsTime(candidate, member.synsem))) return false;
    }
  }
  if (pos !== selected.length) return false;
  if (part.method && !members[start].synsem.valence.instructionActions?.some(action =>
      selectedActionOrigin(action) === selectedActionOrigin(part.method!.synsem.valence.instructionActions![0]))) return false;
  for (const bound of part.bounds) {
    let found = false;
    for (let i = start; i < stop; i++) {
      const member = members[i].synsem, schedule = member.head.schedule;
      if (schedule?.duration === bound.synsem.head.schedule?.duration &&
          schedule?.durationUnit === bound.synsem.head.schedule?.durationUnit && ownsTime(bound, member)) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

/** The same weekday list can be governed by the measured Action
 * or by a selected preposition after a reference. */
function hasUnresolvedReferenceTail(part: PhaseExtent): boolean {
  return !!part.reference && !!part.exception &&
    part.reference.span.end === part.exception.span.start && part.exception.span.end === part.end &&
    blocksTimeInheritance(part.exception.synsem);
}

function weekdayEnd(starts: Lexicon, part: PhaseExtent, at: number): number {
  const governor = starts[at]?.find(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax))?.sign;
  let end = at;
  for (const day of part.timings) {
    if (day.span.start < at || !day.synsem.head.schedule?.dayOfWeek?.length) continue;
    if (day.span.start > end && day.span.start !== governor?.span.end &&
        !starts[end]?.some(d => d.sign?.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
          d.sign.span.end === day.span.start)) break;
    if (day.span.end > end) end = day.span.end;
  }
  return end;
}

// Each coordinated directional head selects the full list of bare
// temporal nominals. A separately headed Event starts a new dependency.
function governedEventEnd(starts: Lexicon, phrase: HpsgSign, limit: number): number {
  let end = phrase.span.end;
  const syntax = phrase.synsem.cont.eventSyntax;
  const meals = MEAL_TIMING_BY_RELATION.get("with");
  if (syntax?.kind !== "phrase" || syntax.selection.daughters.length !== 1) return end;
  const first = syntax.selection.daughters[0].nominal.event;
  if (!first || !meals?.has(first.timing)) return end;
  while (end < limit) {
    const link = starts[end]?.find(d => {
      const event = d.sign?.synsem.cont.eventSyntax;
      return event?.kind === "connector" && event.coordination === "conjunction";
    })?.sign;
    if (!link) break;
    const noun = starts[link.span.end]?.find(d => {
      const event = d.sign?.synsem.cont.eventSyntax;
      return event?.kind === "nominal" && event.nominal.event && meals.has(event.nominal.event.timing);
    })?.sign;
    if (!noun || noun.span.end > limit) break;
    end = noun.span.end;
  }
  return end;
}

function ownsTime(sign: HpsgSign, reading: HpsgSynsem): boolean {
  return sign.synsem.head.schedule!.sourceRanges!.every(r =>
    reading.head.schedule?.sourceRanges?.some(a => a.start <= r.start && a.end >= r.end));
}

function phaseReading(part: PhaseExtent, synsem: HpsgSynsem, previous?: HpsgSynsem, parallel = false,
    group?: readonly HpsgUtteranceMember[], groupedAlternative = false, sharedReferenceAllowance = false,
    openReference?: HpsgSign): boolean {
  const governor = group?.[0].synsem ?? synsem;
  if (part.modifier) {
    const guard = part.modifier.synsem.valence.instructionConditionAntecedents?.[0];
    const actual = synsem.valence.instructionConditionAntecedents;
    if (!guard || actual?.length !== 1 || actual[0].sourceStart !== guard.sourceStart ||
        actual[0].sourceEnd !== guard.sourceEnd || !synsem.valence.instructionActions?.some(frame =>
          selectedActionOrigin(frame) === selectedActionOrigin(guard.frames[0]) &&
          predicateSelectsRepeat(frame, actual[0]))) return false;
  }
  if (part.cadenceChange && previous) {
    const own = part.cadenceChange.synsem.head.schedule, actual = synsem.head.schedule;
    if (!own || !actual || actual.timeOfDay?.length || actual.when?.length ||
        actual.frequency !== own.frequency || actual.period !== own.period || actual.periodUnit !== own.periodUnit ||
        !equalStructuredValues(actual.sourceRanges, own.sourceRanges)) return false;
  }
  if (part.indicated && !ownsSealedIndication(part.need ?? part.indicated, synsem)) return false;
  if (part.exception) {
    const actual = synsem.cont.clinicalAdjunct;
    const expected = part.exception.synsem.cont.clinicalAdjunct!;
    // The native rule can apply an exclusion or carry its original
    // selector forward. Only a selector that itself vetoes inheritance
    // proves a still-unresolved reference. No donated time may escape.
    if (!actual || actual.evidence.indexOf(expected.evidence[0]) < 0) return false;
    if (actual.excludedPosition) {
      const timing = synsem.head.schedule;
      if (actual.excludedPosition !== expected.excludedPosition || timing?.timingReference &&
          (!part.reference || openReference !== part.reference && !blocksTimeInheritance(synsem) ||
            timing.when?.length || timing.timeOfDay?.length)) return false;
    }
  }
  const { dose, schedule } = synsem.head, wanted = part.amount?.synsem.head.dose;
  const ranges = part.amount?.synsem.valence.temporal?.doseRanges;
  if (synsem.cont.utterance || synsem.cont.coordinationMarker || synsem.nonlocal?.scopeRequirements?.length ||
      !schedule && (part.timings.length || part.bounds.length)) return false;
  if (part.reference && part.allowance && !sharedReferenceAllowance) {
    const bound = part.allowance.synsem.head.schedule!;
    if (!schedule || schedule.count !== bound.count || schedule.countMax !== bound.countMax ||
        !ownsTime(part.allowance, synsem)) return false;
  }
  if (!groupedAlternative && part.alternatives?.some(link => !synsem.cont.eventSelections?.some(event =>
      event.start < link.span.start && event.end > link.span.end))) return false;
  if (wanted) {
    const resolved = dose && part.reference && !wanted.unit && continuedMeasureSource(dose);
    if (wanted.clinicalQuantity && (dose?.clinicalQuantity !== wanted.clinicalQuantity &&
        !equalStructuredValues(dose?.clinicalQuantity, wanted.clinicalQuantity))) return false;
    if (!dose || (dose.unit !== wanted.unit || !wanted.unit && dose.unresolvedAmount !== wanted.unresolvedAmount) &&
        (!resolved || !wanted.actionBinding || resolved.local.actionBinding?.argument !== wanted.actionBinding.argument) ||
        dose.value !== wanted.value || dose.comparator !== wanted.comparator ||
        !equalStructuredValues(dose.range, wanted.range) || !ranges?.length ||
        !ranges.every(r => (synsem.valence.temporal?.doseRanges ?? governor.valence.temporal?.doseRanges)?.some(a => a.start === r.start && a.end === r.end))) return false;
  } else if (dose !== previous?.head.dose || synsem.valence.site !== previous?.valence.site ||
      previous && (synsem.head.method !== previous.head.method || synsem.head.route !== previous.head.route)) return false;
  if (part.onset) {
    if (!ownsTime(part.onset, synsem)) return false;
    const elapsed = part.priorPoint;
    if (elapsed) {
      const daughter = singleDurationComplement(synsem.valence.temporal, "relative-interval");
      if (!daughter?.timingReference || !equalStructuredValues(daughter.sourceRange, elapsed.range) ||
          !equalStructuredValues(schedule?.relativeAdministrationInterval, elapsed.measure)) return false;
    } else if (civilInterval(part.onset)) {
      const syn = part.onset.synsem;
      const days = relativeDayOffset(syn.head.schedule);
      if (days !== undefined ? !(schedule?.phaseStartReference === "treatment-day-start" &&
          schedule.treatmentStartOffsetDays === days && synsem.valence.temporal?.dayOnset) :
          selectedRelativePhaseInterval(synsem)?.daughter.phaseOrigin !== "treatment-start" ||
          !equalStructuredValues(schedule?.relativeAdministrationInterval, syn.head.schedule!.relativeAdministrationInterval)) return false;
    } else if (schedule?.phaseStartReference !== "treatment-day-start" ||
        schedule.treatmentStartOffsetDays !== part.onset.synsem.head.schedule!.treatmentStartOffsetDays) return false;
  }
  if (!parallel && !part.timings.length && !part.priorPoint && previous) {
    const antecedent = previous.head.schedule;
    if (!antecedent || !antecedent.frequency && !antecedent.period && !antecedent.when?.length &&
        !antecedent.timeOfDay?.length && !antecedent.dayOfWeek?.length && !antecedent.dayOfMonth?.length) return false;
    for (const key of ["frequency", "frequencyMax", "period", "periodMax", "periodUnit", "when",
      "timeOfDay", "dayOfWeek", "dayOfMonth", "weekdayOrdinal", "offset"] as const)
      if (!equalStructuredValues(antecedent[key], schedule?.[key])) return false;
  }
  if (part.sites.length) {
    const selected = synsem.valence.site;
    if (!selected?.range || !part.sites.every(s => {
      const range = s.synsem.valence.site!.range!;
      return selected.range!.start <= range.start && range.end <= selected.range!.end;
    }) || !part.sites.some(s => s.synsem.valence.site!.coding?.code === selected.coding?.code &&
      equalStructuredValues(s.synsem.valence.site!.range, selected.range))) return false;
  }
  if (part.method && (!(synsem.valence.instructionActions ?? governor.valence.instructionActions)?.some(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(part.method!.synsem.valence.instructionActions![0])) ||
      part.method.synsem.head.method?.verb !== synsem.head.method?.verb)) return false;
  if (!part.routes.every(sign => {
    const route = sign.synsem.head.route!, selected = synsem.head.route;
    return route.code === selected?.code && (equalStructuredValues(route.sourceRange, selected.sourceRange) ||
      selected.sourceRanges?.some(r => equalStructuredValues(route.sourceRange, r)));
  })) return false;
  return (!part.timings.length || part.timings.some(sign => ownsTime(sign, synsem))) &&
    part.timings.every(sign => ownsTime(sign, synsem) || group?.some(m => ownsTime(sign, m.synsem)) ||
      part.bounds.some(bound => bound.span.start <= sign.span.start && sign.span.end <= bound.span.end)) &&
    part.bounds.every(sign => ownsTime(sign, synsem) && schedule?.duration === sign.synsem.head.schedule!.duration &&
      schedule?.durationUnit === sign.synsem.head.schedule!.durationUnit &&
      (sign.synsem.head.schedule!.boundsEnd === undefined || schedule?.boundsEnd === sign.synsem.head.schedule!.boundsEnd) &&
      (sign.synsem.head.schedule!.boundsStart === undefined || schedule?.boundsStart === sign.synsem.head.schedule!.boundsStart));
}

/** A named replacement and a separately displaced Event must agree on
 * their one anchor. A disagreement leaves the Time unresolved. Preserve
 * the complete lexical inventory on both sides for independent readings. */
function conflictingTarget(starts: Lexicon, parts: PhaseExtent[], limit: number) {
  for (let phase = 1; phase < parts.length; phase++) {
    const part = parts[phase], target = part.replacement, amount = part.amount;
    const named = target?.synsem.head.schedule?.when;
    if (!amount || !target || named?.length !== 1 || target.span.end !== amount.span.start ||
        part.alternatives || part.reference || part.routes.length) continue;
    const end = amount.span.end;
    // The prefix must also outrank a disjoint fragment starting at
    // this phase. The leading marker has no independent left operand.
    if (end <= limit - part.start) continue;
    const measure = starts[end]?.find(d => d.sign?.synsem.cont.eventSyntax?.kind === "measure")?.sign;
    if (!measure) continue;
    const event = part.timings.find(d => d.span.start === measure.span.end && d.type === "event-complement-phrase");
    const selected = event?.synsem.cont.eventSelections;
    const when = event?.synsem.head.schedule?.when;
    if (!event || selected?.length !== 1 || selected[0].daughters.length !== 1 ||
        selected[0].representation !== "schedule" || when?.length !== 1 || when[0] === named[0] ||
        event.span.end !== part.end && !part.bounds.some(b => b.span.start === event.span.end && b.span.end === part.end) ||
        part.timings.some(d => d !== target && d !== event &&
          (d.span.start <= event.span.start || d.span.end > event.span.end))) continue;
    return { phase, prefix: { ...part, end, timings: [target], bounds: [] } };
  }
}

/** Different lexical routes to a complete measured phase remain in the main
 * chart. Cross the explicit sequence boundary with the actual local readings;
 * a joint maximum in each independent interval also permits a direct product. */
export function measuredPhaseDomains(context: HpsgClauseContext, starts: Lexicon,
  utterance?: Production, adjacent?: Production, scopeStart = 0) {
  let conjunction = !!context.clinicalCache.explicitConjunction, sequence = !!context.clinicalCache.explicitPhaseSequence;
  if ((conjunction || sequence) && (scopeStart || context.limit < context.tokens.length)) {
    conjunction = sequence = false;
    // Derive local flags from the same registered connectors consumed by
    // the phase graph. A coordinator outside this operand cannot choose
    // its phase topology, including when it belongs to a local predicate.
    for (let at = scopeStart + 1; at < context.limit - 1 && !(conjunction && sequence); at++) {
      for (const { sign } of starts[at] ?? []) {
        if (!sign || sign.span.end >= context.limit) continue;
        const kind = phaseConnector(starts, sign);
        conjunction ||= kind === "parallel";
        sequence ||= kind === "sequence";
      }
    }
  }
  // Explicit coordination can occur inside one Method's selected Time
  // or between independent measured instructions. Try the former only
  // through the same exact signed-product proof as an ordinary phase.
  if (utterance && adjacent && !sequence && conjunction) {
    const local = measuredPhaseProduct(context, starts, utterance, adjacent, scopeStart, true, conjunction, !!sequence);
    if (local?.product) return local;
  }
  return measuredPhaseProduct(context, starts, utterance, adjacent, scopeStart, false, !!conjunction, !!sequence);
}

/** A postposed condition is local only when the original relation binds
 * its exact authored source and the measured Action in this operand. */
export function closedMeasuredCondition(context: HpsgClauseContext, starts: Lexicon, adjacent: Production,
  utterance: Production, start: number): HpsgSign | undefined {
  const end = context.limit;
  let at: number | undefined, marked: HpsgInstructionConditionDaughter | undefined;
  let endings: Uint8Array | undefined;
  for (let i = start + 1; i < end; i++) {
    for (const { sign } of starts[i] ?? []) {
      const condition = sign?.synsem.valence.instructionCondition;
      if (!sign || !condition) continue;
      if (sign.span.end > end) return;
      if (sign.span.end !== end || !condition.prnReading && !(condition.clinicalGuard && condition.clinicalCondition)) continue;
      if (at === undefined) {
        at = i;
        marked = condition;
      } else if (at !== i) {
        // A shorter lexical marker inside the full marked predicate is
        // not another recipient. A genuinely distinct antecedent stays open.
        const predicate = marked?.predicate;
        if (!marked || !predicate?.span || condition.sourceStart >= predicate.span.start ||
            condition.sourceEnd !== marked.sourceEnd || !equalStructuredValues(condition.predicate, predicate)) return;
        if (condition.relation !== marked.relation || condition.restrictive !== marked.restrictive) {
          // A genuinely different suffix may compete only if its complete
          // left operand can reach this source boundary. The original
          // measured product cannot end where no lexical support ends.
          if (!endings) {
            endings = new Uint8Array(end - start);
            for (let source = start; source < end; source++) {
              for (const { sign: leaf } of starts[source] ?? []) {
                if (leaf && leaf.span.end < end) endings[leaf.span.end - start] = 1;
              }
            }
          }
          if (endings[i - start]) return;
        }
      }
    }
  }
  if (at === undefined) return;
  const prefix = measuredPhaseDomains({ ...context, limit: at }, starts, utterance, adjacent, start)?.product;
  const binding = prefix?.synsem.head.dose?.actionBinding;
  if (!prefix || prefix.span.start !== start || prefix.span.end !== at ||
      !binding || prefix.synsem.cont.utterance || prefix.synsem.valence.instructionConditionAntecedents?.length ||
      prefix.synsem.valence.prn || prefix.synsem.nonlocal?.scopeRequirements?.length) return;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  let selected: HpsgSign | undefined, received = false;
  const native = [orderedRightOperands(adjacent, context, "port"), orderedRightOperands(utterance, context, "port")];
  for (const receive of native) for (const { sign } of receive(prefix, starts[at])) {
    if (sign.span.end !== end) continue;
    const complete = receive.combine(prefix, sign);
    if (!complete || complete.span.end !== end || complete.consumedTokenIndices.length !== end - start ||
        complete.warnings?.length || complete.synsem.nonlocal?.scopeRequirements?.length) continue;
    if (selected && !equalStructuredValues(selected.synsem, complete.synsem)) return;
    if (!selected || complete.score > selected.score) selected = complete;
    const condition = sign.synsem.valence.instructionCondition;
    if (condition?.prnReading && ownsSealedIndication(sign, complete.synsem)) received = true;
    if (!condition?.clinicalGuard || !condition.clinicalCondition) continue;
    const adjunct = complete.synsem.cont.clinicalAdjunct;
    if (adjunct?.localRanges.length !== 1 || adjunct.localRanges[0].start !== condition.sourceStart ||
        adjunct.localRanges[0].end !== condition.sourceEnd ||
        !equalStructuredValues(adjunct.condition, condition.clinicalCondition)) continue;
    const antecedents = complete.synsem.valence.instructionConditionAntecedents;
    if (antecedents?.length !== 1) continue;
    const actual = antecedents[0];
    if (actual.sourceStart === condition.sourceStart && actual.sourceEnd === condition.sourceEnd &&
        actual.relation === condition.relation && actual.restrictive === condition.restrictive &&
        actual.frames.length === 1 && selectedActionOrigin(actual.frames[0]) === owner &&
        equalStructuredValues(actual.predicate, condition.predicate)) received = true;
  }
  return received ? selected : undefined;
}

function measuredPhaseProduct(context: HpsgClauseContext, starts: Lexicon,
  utterance: Production | undefined, adjacent: Production | undefined, scopeStart: number, localSelection: boolean, conjunction: boolean, sequence: boolean) {
  // An implicit Then alone cannot own a phase. The following
  // signed interval must close on its own measured recipient and
  // survive the actual sequence rule before narrowing the domain.
  let continuation = sequence;
  for (let at = scopeStart; !continuation && at < context.limit; at++)
    for (const { sign } of starts[at] ?? [])
      if (sign && sign.span.end <= context.limit && sign.synsem.head.schedule?.relativeAdministrationInterval && civilInterval(sign)) {
        continuation = true;
        break;
      }
  // A complete single recipient is the zero-link case of the same
  // ordered product. It still has to own every original typed daughter.
  if (localSelection && continuation) return;
  const single = !continuation && (localSelection || !conjunction);
  if (single && (!utterance || !adjacent || !starts[scopeStart]?.some(({ sign }) =>
      sign?.synsem.head.method?.headClass === "administration"))) return;
  const parallel = !single && !continuation;
  const selectedLinks = single ? [] : explicitLinks(context, starts, parallel, scopeStart);
  if (!selectedLinks) return;
  const links = selectedLinks;
  const parts: PhaseExtent[] = [], localEnd: number[] = [], markedEnd: number[] = [];
  function signedLocalSchedule(sign: HpsgSign): boolean {
    const schedule = sign.synsem.head.schedule;
    if (!schedule || schedule.duration || schedule.dayOfWeek?.length ||
        schedule.timingReference || schedule.eventAlternatives?.length) return false;
    // A measured head may select an explicit cadence without an end.
    // The utterance link still decides whether the positions share a
    // day or retain an unresolved transition between separate phases.
    if (schedule.period) {
      if (!schedule.periodUnit || !schedule.sourceRanges?.length || schedule.timeOfDay?.length) return false;
      if (!schedule.when?.length) return true;
      // A recurring Event contributes its own cadence and anchor
      // together. The selected daughter must supply the entire Time.
      const event = sign.synsem.cont.eventSyntax;
      return schedule.when.length === 1 && schedule.sourceRanges.length === 1 &&
        event?.kind === "phrase" && event.selection.representation === "schedule" &&
        event.selection.daughters.length === 1 && !!event.selection.daughters[0].recurring;
    }
    const clocks = sign.synsem.valence.temporal?.clocks;
    if (schedule.timeOfDay && schedule.timeOfDay.length > 1 && !schedule.when?.length &&
        !schedule.clockWindow && clocks?.length === 1)
      return equalStructuredValues(clocks[0].values, schedule.timeOfDay);
    return clockPosition(sign) && !schedule.when?.length ||
      !schedule.timeOfDay?.length && schedule.when?.length === 1 && schedule.sourceRanges?.length === 1;
  }
  // A measured governor can select one complete coordinated Event
  // list. The Event grammar owns the head, scalar displacement, nominal
  // ellipsis and every link; do not enumerate those views again as doses.
  type SignedRow = { sign: HpsgSign }[];
  let timeRows: WeakMap<ReadonlySet<HpsgSign>, Map<number, SignedRow>> | undefined;
  let coordinatedDisplacement: HpsgSign | undefined, selectedDisplacement: HpsgSign | undefined;
  const eventCalendars = new WeakMap<PhaseExtent, HpsgSign>();
  const localEventProducts = new WeakMap<PhaseExtent, HpsgSign | false>();
  type Partners = ReturnType<typeof orderedRightOperands<HpsgClauseContext>>;
  const plans = new Map<Production, Partners>();
  function partners(rule: Production) {
    let plan = plans.get(rule);
    if (!plan) plans.set(rule, plan = orderedRightOperands(rule, context, "port"));
    return plan;
  }
  function composeLocalEvent(left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
    return partners(EVENT_CONSTITUENT_PHRASE_RULE).combine(left, right);
  }
  function localEventProduct(part: PhaseExtent): HpsgSign | undefined {
    const known = localEventProducts.get(part);
    if (known !== undefined) return known || undefined;
    const result = buildLocalEventProduct(part);
    localEventProducts.set(part, result ?? false);
    return result;
  }
  type ClockWithDisplacement = { clock: HpsgSign; event: HpsgSign };
  let clockDisplacements: Map<number, ClockWithDisplacement | false> | undefined;
  function displacementAfterClock(at: number): ClockWithDisplacement | undefined {
    const prior = clockDisplacements?.get(at);
    if (prior !== undefined) return prior || undefined;
    const clock = sole(starts[at], s => clockPosition(s) && signedLocalSchedule(s) && !openScope(s));
    const marker = clock && sole(starts[clock.span.end], s => phaseConnector(starts, s) === "parallel");
    const event = marker && selectedLeadingEventDisplacement(context, starts, marker.span.end, context.limit);
    const pair = clock && event ? { clock, event } : undefined;
    (clockDisplacements ??= new Map()).set(at, pair ?? false);
    return pair;
  }
  function buildLocalEventProduct(part: PhaseExtent): HpsgSign | undefined {
    if (!part.amount || part.amounts || part.routes.length) return;
    // The same Course may be published with and without its overt governor.
    // The ungoverned interior is not a second bound of this local Event.
    let bound: HpsgSign | undefined;
    for (const candidate of part.bounds)
      if (!bound || candidate.span.start < bound.span.start) bound = candidate;
    if (bound && part.bounds.length > 1) {
      const own = bound.synsem.head.schedule, ports = bound.synsem.valence.temporal?.durations;
      if (own?.duration === undefined || ports?.length !== 1 || ports[0].relation !== AdviceRelation.For) return;
      for (const candidate of part.bounds) {
        if (candidate === bound) continue;
        const other = candidate.synsem.head.schedule, interior = candidate.synsem.valence.temporal?.durations;
        if (candidate.span.start !== bound.span.start + 1 || candidate.span.end !== bound.span.end ||
            !other || !equalStructuredValues({ ...other, sourceRanges: undefined }, { ...own, sourceRanges: undefined }) ||
            interior?.length !== 1 || interior[0].relation ||
            interior[0].sourceRange.end !== ports[0].sourceRange.end) return;
      }
    }
    const start = part.amount.span.end;
    const end = bound?.span.start ?? (starts[part.end - 1]?.some(({ sign }) =>
      sign?.span.end === part.end && terminalDelimiter(sign)) ? part.end - 1 : part.end);
    const links = part.alternatives;
    if (links?.length) {
      const whole = closedEventHeadList(start, end, links);
      if (whole) return whole;
      // A phase's source interval can contain other registered Time
      // daughters as well. Its Event choice still closes at its own edge;
      // the same native measured receiver selects the remaining daughters.
      let first = start, last = end;
      const daysEnd = weekdayEnd(starts, part, start);
      // A complete Calendar beside an Event is another daughter of the same
      // measured head. The weekday list is not the beginning of a meal Event.
      const calendar = adjacent && daysEnd > start && daysEnd < links[0].span.start
        ? governedCalendar(adjacent, new Set(part.timings), start, daysEnd, true) : undefined;
      if (calendar) first = daysEnd;
      const left = links[0].span.start, right = links[links.length - 1].span.end;
      for (const time of part.timings) {
        const schedule = time.synsem.head.schedule;
        if (!schedule || schedule.when?.length || !signedLocalSchedule(time)) continue;
        if (time.span.start <= first && first < time.span.end && time.span.end <= left) first = time.span.end;
      }
      for (let i = part.timings.length - 1; i >= 0; i--) {
        const time = part.timings[i], schedule = time.synsem.head.schedule;
        if (!schedule || schedule.when?.length || !signedLocalSchedule(time)) continue;
        if (right < time.span.start && time.span.start < last && last <= time.span.end) last = time.span.start;
      }
      if (first > start || last < end) {
        const selected = closedEventHeadList(first, last, links);
        if (selected) {
          if (calendar && first === daysEnd) eventCalendars.set(part, calendar);
          return selected;
        }
      }
    }
    if (adjacent && !links?.length && part.method && part.timings.some(clockPosition)) {
      // The first position may itself be a registered displaced Event rather
      // than a lexical schedule. Offer that original daughter to the same
      // coordinated Time receiver used for a simple Event and a literal Clock.
      const event = selectedLeadingEventDisplacement(context, starts, start, end);
      const reverse = event ? undefined : displacementAfterClock(start);
      const first = event ?? reverse?.clock;
      const shifted = event ?? reverse?.event;
      if (first && shifted && first.span.end < end && shifted.span.end <= end) {
        const positions = extendLocalSchedule(adjacent, new Set(part.timings), first, end, undefined, shifted);
        const before = shifted.synsem.head.schedule, after = positions?.synsem.head.schedule;
        if (positions?.span.end === end && after?.timeOfDay?.length && after.offset === before?.offset &&
            equalStructuredValues(after.when, before?.when)) {
          if (single) coordinatedDisplacement = positions;
          return positions;
        }
      }
    }
    return buildLocalEventProductAt(start, end);
  }
  function buildLocalEventProductAt(start: number, end: number): HpsgSign | undefined {
    let ambiguous = false;
    const hasKind = (i: number, kind: NonNullable<HpsgSynsem["cont"]["eventSyntax"]>["kind"]): HpsgSign | undefined => {
      let selected: HpsgSign | undefined;
      for (const {sign} of starts[i] ?? []) {
        if (!sign || sign.span.end > end || sign.synsem.cont.eventSyntax?.kind !== kind) continue;
        if (selected) { ambiguous = true; return; }
        selected = sign;
      }
      return selected;
    };
    const measure = hasKind(start, "measure");
    const head = hasKind(measure?.span.end ?? start, "head");
    if (!head || ambiguous) return;
    if (measure) {
      // A shorter lexical prefix cannot compete unless its registered
      // Event also has an adjacent constituent to receive it.
      const bare = hasKind(start, "head");
      if (ambiguous) return;
      const nominal = bare && hasKind(bare.span.end, "nominal");
      if (ambiguous) return;
      const competing = bare && nominal && composeLocalEvent(bare, nominal);
      if (competing?.synsem.cont.eventSyntax?.kind === "phrase" &&
          competing.synsem.cont.eventSyntax.selection.representation === "schedule") return;
    }
    const first = hasKind(head.span.end, "nominal");
    if (!first || ambiguous || !measure && first.span.end === end) return;
    // A lexical complement already owns its head and nominal. Apply
    // a scalar displacement to that selected phrase, or extend the
    // selected prefix with nominal daughters of its actual connector.
    const phrase = hasKind(head.span.start, "phrase");
    if (ambiguous) return;
    let current: HpsgSign | undefined;
    if (phrase?.span.end === first.span.end && (!measure || phrase.span.end === end)) {
      current = measure ? composeLocalEvent(measure, phrase) : phrase;
    } else {
      const governor = measure ? composeLocalEvent(measure, head) : head;
      current = governor && composeLocalEvent(governor, first);
    }
    const typed = (sign: HpsgSign | undefined, count: number) => {
      const syntax = sign?.synsem.cont.eventSyntax, schedule = sign?.synsem.head.schedule;
      return syntax?.kind === "phrase" && syntax.selection.representation === "schedule" &&
        syntax.selection.daughters.length === count && syntax.selection.daughters.every(d => !!d.nominal.event && !d.unresolved) &&
        schedule?.when?.length === count && !schedule.eventAlternatives?.length;
    };
    let count = 1;
    if (!typed(current, count)) return;
    const plan = partners(EVENT_CONSTITUENT_PHRASE_RULE);
    while (current && current.span.end < end) {
      let link = hasKind(current.span.end, "connector");
      if (!link) return;
      const next = hasKind(link.span.end, "connector");
      if (ambiguous) return;
      if (next) link = composeLocalEvent(link, next);
      if (link?.synsem.cont.eventSyntax?.kind !== "connector" || link.synsem.cont.eventSyntax.coordination !== "conjunction") return;
      // The registered Event marker accepts a bare nominal or an
      // independently headed Event. Only its actual typed mother knows
      // whether they extend the same schedule or leave distinct readings.
      let selected: HpsgSign | undefined;
      for (const { sign } of plan(link, starts[link.span.end])) {
        if (sign.span.end > end) continue;
        const marked = plan.combine(link, sign);
        const complete = marked && plan.combine(current, marked);
        if (!complete || !typed(complete, count + 1)) continue;
        if (selected && !equalStructuredValues(selected.synsem, complete.synsem)) return;
        if (!selected || complete.score > selected.score) selected = complete;
      }
      if (!selected) return;
      current = selected;
      count++;
    }
    return (measure || count > 1) && current?.span.end === end ? current : undefined;
  }

  // A separately stated Clock and a single-day origin are arguments of the
  // same new measured infusion. Do not use the prior clocks as replacements.
  function datedRuntimeClock(part: PhaseExtent) {
    if (!part.start || !part.method || !part.amount || !measuredRuntimeSource(part.amount, part.method) ||
        part.reference || part.need || part.bounds.length || part.allowance || part.routes.length ||
        part.sites.length || part.alternatives || part.modifier || part.terminalGuard) return;
    let pair: readonly [HpsgSign, HpsgSign] | undefined;
    const at = part.amount.span.end;
    const end = starts[part.end - 1]?.some(({ sign }) => sign?.span.end === part.end && terminalDelimiter(sign)) ?
      part.end - 1 : part.end;
    for (const clock of part.timings) {
      if (!clockPosition(clock) || !signedLocalSchedule(clock)) continue;
      const before = clock.span.end === end && clock.span.start > at;
      if (!before && !(clock.span.start === at && clock.span.end < end)) continue;
      const origin = before ? selectSingleDayOrigin(at, clock.span.start) : selectSingleDayOrigin(clock.span.end, end);
      if (!origin) continue;
      if (pair) return;
      pair = before ? [origin, clock] : [clock, origin];
    }
    return pair;
  }
  let nextDaySuccessor: { part: PhaseExtent; onset: HpsgSign } | undefined;
  function closedPointPhase(part: PhaseExtent, allowInherited = false, followsBoundedPhase = false): boolean {
    if (!part.amount || part.reference || part.replacement || part.exception || part.indicated ||
        part.alternatives?.length && !part.bounds.length || part.weekdayChoice || part.sites.length) return false;
    const dose = part.amount.synsem.head.dose?.actionBinding;
    if (part.method) {
      const head = part.method.synsem.valence.instructionActions?.[0];
      if (!head || (dose ? dose.preparation || selectedActionOrigin(dose.frame) !== selectedActionOrigin(head) :
          !measuredRuntimeSource(part.amount, part.method))) return false;
    } else if (!allowInherited || !part.start || dose || part.amount.span.start !== part.start ||
        !part.amount.synsem.head.dose?.unit || part.amount.synsem.head.dose.unresolvedAmount ||
        !part.bounds.length && !followsBoundedPhase && nextDaySuccessor?.part !== part || part.onset || part.modifier || part.allowance ||
        part.need || part.openNeed || part.terminalGuard) return false;
    if (part.allowance) return !part.bounds.length && !part.routes.length && !part.alternatives &&
      part.timings.some(time => time.span.end === part.allowance!.span.start);
    if (part.onset || part.modifier || datedRuntimeClock(part)) return true;
    const atEnd = (at: number) => at === part.end || starts[at]?.some(({ sign: end }) =>
      end?.span.end === part.end && terminalDelimiter(end));
    if (followsBoundedPhase && !part.timings.length) return !!atEnd(part.amount.span.end);
    const local = localEventProduct(part);
    if (local && (part.bounds.length
      ? part.bounds.some(bound => bound.span.start === local.span.end && atEnd(bound.span.end))
      : atEnd(local.span.end))) return true;
    return part.timings.some(sign => (signedLocalSchedule(sign) || calendarPosition(sign)) && (part.bounds.length
      ? part.bounds.some(bound => bound.span.start === sign.span.end && atEnd(bound.span.end))
      : atEnd(sign.span.end)));
  }
  // A repeated imperative can select its own independently measured
  // Clock. Keep all the native heads and the actual links for the
  // named change, including the ordinary shared-Course competition.
  function openingPositions(end: number) {
    const markers = explicitLinks(context, starts, true, scopeStart)?.filter(sign => sign.span.start < end);
    if (!markers?.length) return;
    const positions: PhaseExtent[] = [];
    let at = scopeStart;
    for (let i = 0; i <= markers.length; i++) {
      const marker = markers[i], stop = marker?.span.start ?? end;
      const position = phaseExtent(starts, at, stop, false, false);
      if (!position || position.amounts || position.alternatives || position.routes.length ||
          !closedPointPhase(position) || !position.timings.some(t => t.synsem.valence.temporal?.clocks?.length) ||
          !position.timings.every(t => signedLocalSchedule(t))) return;
      const prior = positions[0];
      if (prior && (prior.method!.synsem.head.method?.verb !== position.method!.synsem.head.method?.verb ||
          prior.amount!.synsem.head.dose!.unit !== position.amount!.synsem.head.dose!.unit)) return;
      positions.push(position);
      if (marker) at = marker.span.end;
    }
    const bound = positions[positions.length - 1].bounds.find(b => b.span.end === end);
    const schedule = bound?.synsem.head.schedule;
    if (!bound || !schedule?.duration || positions.some(p => p.bounds.some(b =>
        b.synsem.head.schedule?.duration !== schedule.duration ||
        b.synsem.head.schedule?.durationUnit !== schedule.durationUnit))) return;
    return { positions, markers, bound };
  }
  // A postposed predicate can select a local measured Repeat, including
  // its own cadence. Only a complete native predicate and its exact target
  // can discharge the guard before the next measured phase.
  function guardedModifier(start: number, end: number): PhaseExtent | undefined {
    if (!adjacent || !utterance) return;
    let marker: HpsgSign | undefined, repeat: HpsgSign | undefined;
    for (let i = start + 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || !implicitCoordinationDelimiter(sign)) continue;
      for (const { sign: candidate } of starts[sign.span.end] ?? []) {
        const actions = candidate?.synsem.valence.instructionActions;
        if (!candidate || candidate.type !== "instruction-sign" || actions?.length !== 1 ||
            !nominalRepeat(actions[0]) || actions[0].span.end !== context.tokens[candidate.span.end - 1].sourceEnd ||
            candidate.span.end >= end || candidate.warnings?.length) continue;
        if (repeat) return;
        marker = sign;
        repeat = candidate;
      }
    }
    if (!marker || !repeat) return;
    const part = phaseExtent(starts, start, marker.span.start, false, false);
    if (!part || part.amounts || part.bounds.length || part.allowance || part.alternatives ||
        !closedPointPhase(part)) return;
    const plan = partners(adjacent);
    let timed: HpsgSign | undefined;
    for (const { sign } of plan(repeat, starts[repeat.span.end])) {
      if (!sign.synsem.valence.temporal?.independentCadence || !signedLocalSchedule(sign) ||
          sign.span.end >= end) continue;
      const candidate = plan.combine(repeat, sign);
      if (!candidate) continue;
      if (timed) return;
      timed = candidate;
    }
    if (!timed) return;
    let modifier: HpsgSign | undefined;
    for (const { sign } of plan(timed, starts[timed.span.end])) {
      const condition = sign.synsem.valence.instructionCondition;
      if (sign.span.end !== end || !condition?.predicate || !condition.clinicalCondition ||
          condition.alternative || condition.calendarDayCondition || condition.predicateTiming ||
          openScopeOutsideCondition(sign)) continue;
      const target = plan.combine(timed, sign);
      const frame = target?.synsem.valence.instructionActions?.[0];
      const scope = target?.synsem.valence.instructionConditionAntecedents;
      if (!target || !frame || scope?.length !== 1 || !predicateSelectsRepeat(frame, scope[0]) ||
          scope[0].sourceStart !== condition.sourceStart || scope[0].sourceEnd !== condition.sourceEnd ||
          !frame.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity?.unit)) continue;
      const marked = plan.combine(marker, target);
      if (!marked) continue;
      if (modifier && modifier.score === marked.score && !equalStructuredValues(modifier.synsem, marked.synsem)) return;
      if (!modifier || modifier.score < marked.score) modifier = marked;
    }
    if (modifier) return { ...part, end, modifier };
  }
  // A dated alternative can be an entire measured predicate. Keep the
  // standing predecessor out of the OR only if *all* its right recipients
  // close with independent starts, amounts and recurrences. No open
  // replacement may supply Time or a predicate to a following transition.
  let alternativesAt: number | undefined;
  if (!parallel && links.length && !links[links.length - 1].synsem.cont.instructionRelationMarkers?.[0]?.implicit) {
    const last = links[links.length - 1], start = last.span.end;
    let dated = false;
    for (let i = start; i < context.limit; i++) for (const { sign } of starts[i] ?? []) {
      if (sign?.synsem.head.schedule?.boundsStart) dated = true;
      const marker = sign?.synsem.cont.coordinationMarker;
      if (!dated || sign?.type !== "connector-sign" || marker?.coordination !== "disjunction" ||
          marker.implicit || openScope(sign) || i <= links[links.length - 1].span.end ||
          !starts[sign.span.end]?.some(d => d.sign?.synsem.head.method?.headClass === "administration")) continue;
      alternativesAt ??= links.length;
      links.push(sign);
      dated = false;
    }
    if (!dated && alternativesAt !== undefined) {
      links.length = alternativesAt;
      alternativesAt = undefined;
    }
  }
  // Distinct Amounts over one extent remain different if the original
  // Method can take both. Only its real registered join can exclude one.
  // Equal lexical Amount extents can belong to different Action readings.
  // Here the original headed attach, not the coincident unit or span,
  // distinguishes which Amount can precede the selected timing constituents.
  const admitsSelectedMeasure = adjacent ? (method: HpsgSign, dose: HpsgSign) =>
    (context.clinicalCache.scalarTimeReference || !!displacementAfterClock(dose.span.end)) &&
      !!registeredNativeDaughter(adjacent, context, method, dose) : undefined;
  let opening: ReturnType<typeof openingPositions>;
  let selectedClockChange = false;
  let datedPeer: PhaseExtent | undefined, datedEdge: HpsgSign | undefined;
  const transition = links[0]?.synsem.cont.instructionRelationMarkers?.[0];
  const mixedThen = !scopeStart && !parallel && links.length === 1 &&
    transition?.kind === "then" && !transition.implicit;
  let afterClosedMixedPhase = false;
  for (let i = 0; i <= links.length; i++) {
    const previous = links[i - 1], start = previous?.span.end ?? scopeStart;
    let end = links[i]?.span.start ?? context.limit;
    const dated = alternativesAt !== undefined && i >= alternativesAt;
    // Only a vacuous native marker can precede the first choice
    // head. It still has to combine with its own complete operand.
    const marker = i === alternativesAt && starts[start]?.length === 1 ? starts[start]?.[0].sign : undefined;
    const prefix = marker?.type === "connector-sign" && !openScope(marker) && !Object.keys(marker.synsem.cont).length &&
      !Object.keys(marker.synsem.valence).length && !Object.keys(marker.synsem.head).length ? marker : undefined;
    let part = datedPeer?.start === start ? datedPeer : phaseExtent(starts, prefix?.span.end ?? start, end,
      i === links.length, parallel, dated, admitsSelectedMeasure, afterClosedMixedPhase);
    // A named change ends at an independent, separately dated administration.
    // A delimiter by itself cannot close the change or supply the next onset.
    if (!part && opening && adjacent && utterance && i === 1 && links.length === 1 && context.dateSpans.length &&
        starts[start]?.some(({ sign }) => sign?.synsem.cont.regimenAdjustment === "replace-target")) {
      for (let at = start + 1; at < end; at++) for (const { sign } of starts[at] ?? []) {
        const edge = sign && utteranceLink(sign);
        if (!sign || !edge?.implicit || edge.kind !== "independent" ||
            sign.synsem.cont.instructionRelationMarkers?.[0]?.kind !== AdviceRelation.Then ||
            !starts[sign.span.end]?.some(({ sign: head }) => head?.type === "method-sign" &&
              head.synsem.head.method?.headClass === "administration")) continue;
        if (datedEdge) return;
        datedEdge = sign;
      }
      if (datedEdge) {
        const later = phaseExtent(starts, datedEdge.span.end, end, true, false), clock = later && terminalClockOperands(later);
        const before = phaseExtent(starts, start, datedEdge.span.start, false, false);
        if (!later || !clock?.[0].synsem.head.schedule?.calendarEvents || !before?.replacement ||
            !clockPosition(before.replacement) || !before.bounds.length) return;
        datedPeer = later;
        links.push(datedEdge);
        end = datedEdge.span.start;
        part = before;
      }
    }
    if (!part && i > 0 && i === links.length && !parallel && !dated && adjacent &&
        previous?.synsem.cont.instructionRelationMarkers?.length === 1 &&
        !previous.synsem.cont.instructionRelationMarkers[0].implicit) {
      // A genuine untargeted change can govern a cadence without a new
      // Amount. Keep its own typed operand; the sequence production alone
      // decides whether a preceding positive administration can lend a dose.
      for (const { sign: change } of starts[start] ?? []) {
        if (!change || change.synsem.cont.regimenAdjustment !== "replace" ||
            !regimenAdjustmentObservation(change)) continue;
        if (starts[start]?.some(entry => entry.sign && entry.sign !== change &&
            (entry.sign.synsem.head.method || entry.sign.synsem.head.dose || entry.sign.synsem.cont.regimenAdjustment ||
             entry.sign.synsem.valence.instructionCondition || entry.sign.synsem.valence.instructionActions?.length))) return;
        const next = phaseExtent(starts, change.span.end, end, true, false);
        if (!next || next.method || next.amount || next.onset || next.need || next.alternatives ||
            next.routes.length || next.sites.length || next.timings.length !== 1) continue;
        const time = next.timings[0], timing = time.synsem.head.schedule;
        if (time.span.start !== change.span.end || !timing?.frequency || !timing.period ||
            !signedLocalSchedule(time) || timing.when || timing.timeOfDay) continue;
        for (const bound of next.bounds) {
          if (bound.span.start !== time.span.end || bound.span.end !== end || !bound.synsem.head.schedule?.duration) continue;
          const original = registeredNativeDaughter(adjacent, context, change, time);
          const selected = original && registeredNativeDaughter(adjacent, context, original, bound);
          if (!selected || selected.synsem.head.dose || selected.synsem.head.method ||
              selected.synsem.cont.regimenAdjustment !== "replace" || !phaseReading(next, selected.synsem) ||
              selected.consumedTokenIndices.length !== end - start) continue;
          if (part) return;
          part = { ...next, start, cadenceChange: selected };
        }
      }
    }
    if (dated) {
      if (part && prefix) part = { ...part, start, prefix };
      if (!part || !closedPointPhase(part) || !part.bounds.some(sign => sign.synsem.head.schedule?.boundsStart) ||
          part.onset || part.amounts || part.modifier || part.allowance || part.alternatives || part.need) return;
    }
    if (!part && !parallel && links[i]) part = guardedModifier(start, end);
    if (!part && !parallel && !i && conjunction) {
      opening = openingPositions(end);
      if (opening) part = { ...opening.positions[0], end, bounds: [opening.bound] };
    }
    if (!part) return;
    // When an actual choice of displacement measures already belongs to one
    // conjunctive Event, its internal measure words are not extra Courses.
    // Let the same registered Event producer used by the standalone dose
    // receive them before offering this predecessor to a named adjustment.
    if (!i && mixedThen && adjacent && part.method && part.amount && !part.amounts &&
        part.alternatives?.length && !part.need && !part.terminalGuard &&
        starts[links[0].span.end]?.some(v => v.sign?.synsem.cont.regimenAdjustment === "replace-target")) {
      const offsets = eventMeasureArgument(context, starts, part.amount.span.end);
      if (offsets?.synsem.cont.eventSyntax?.kind === "measure-choice") {
        const group = selectedDirectionalNominals(starts, offsets.span.end, end, composeLocalEvent);
        const event = group && !group.reviewMarker && group.selected.coordination === "conjunction" &&
          composeLocalEvent(offsets, group.coordinated);
        const reading = event && event.synsem.cont.eventSelections?.[0];
        const course = event && part.bounds.find(s => s.span.start === event.span.end && s.span.end === end &&
          singleDurationComplement(s.synsem.valence.temporal, "duration")?.relation === AdviceRelation.For);
        const target = sole(starts[links[0].span.end], s => s.synsem.cont.regimenAdjustment === "replace-target");
        const wanted = target?.synsem.head.schedule?.when;
        if (event && course && reading && reading.representation === "schedule" && !reading.owner &&
            wanted?.length === 1 && sharedDisplacementTarget(reading, wanted[0]) !== undefined &&
            part.bounds.every(s => s.span.start >= event.span.start && s.span.end <= event.span.end ||
              s.span.start >= course.span.start && s.span.end === course.span.end && s.synsem.head.schedule?.duration === course.synsem.head.schedule?.duration) &&
            part.timings.every(s => s.span.start >= event.span.start && s.span.end <= event.span.end)) {
          part = { ...part, bounds: [course], timings: [event] };
          localEventProducts.set(part, event);
        }
      }
    }
    // A signed reference can relate separately measured weekday phases
    // even when the transition date remains open.
    if (!parallel && i) {
      const donor = parts[i - 1];
      const selector = part.replacement, wanted = selector?.synsem.head.schedule?.timeOfDay;
      const governor = donor.amount?.synsem.head.dose?.actionBinding, action = donor.method?.synsem.valence.instructionActions?.[0];
      if (links.length === 1 && selector && clockPosition(selector) && part.bounds.length &&
          equalStructuredValues(selector.synsem.valence.temporal!.clocks![0].values, wanted) && governor && action &&
          !action.polarity && !action.modality && !governor.preparation &&
          selectedActionOrigin(governor.frame) === selectedActionOrigin(action) && !donor.amounts && !donor.reference && !donor.replacement && !donor.terminalGuard &&
          !donor.need && !donor.modifier && !donor.exception && !donor.sites.length && !donor.routes.length &&
          donor.timings.some(time => clockPosition(time) && equalStructuredValues(time.synsem.head.schedule?.timeOfDay, wanted)))
        selectedClockChange = true;
      // An overt Then and a locally measured, headless NEXT can close an
      // otherwise unbounded sequence. Leave the usual proof in control until
      // the original join actually counts the predecessor's separate positions.
      if (mixedThen && conjunction && donor.method && !donor.bounds.length && !donor.allowance &&
          !donor.amounts && !donor.alternatives && !donor.need && !donor.terminalGuard &&
          !part.method && !part.bounds.length && !part.routes.length && part.amount?.span.start === part.start) {
        const onset = sole(starts[part.amount.span.end], sign => {
          const t = sign.synsem.valence.temporal;
          return !!t?.dayOnset && !!t.singleDayOnset && !t.independentPhaseOrigin &&
            sign.synsem.head.schedule?.phaseStartReference === "treatment-day-start" &&
            (sign.span.end === part.end || !!starts[sign.span.end]?.some(({ sign: dot }) =>
              dot?.span.end === part.end && terminalDelimiter(dot)));
        });
        if (onset) nextDaySuccessor = { part, onset };
      }
      const unresolvedPredecessor = part.reference && hasUnresolvedReferenceTail(donor);
      if (!selectedClockChange && !donor.bounds.length && !donor.allowance && !donor.need && !donor.terminalGuard && !unresolvedPredecessor &&
          !(part.reference && donor.method && donor.amount && donor.timings.some(d => d.synsem.head.schedule?.dayOfWeek?.length)) &&
          !(closedPointPhase(donor) && closedPointPhase(part, nextDaySuccessor?.part === part))) return;
    }
    const sourceStart = context.tokens[start].sourceStart, sourceEnd = context.tokens[end - 1].sourceEnd;
    for (const { sign } of starts[part.method?.span.start ?? start] ?? []) for (const frame of sign?.synsem.valence.instructionActions ?? []) {
      if (frame.span.start < sourceStart || !parallel && frame.span.end > sourceEnd) return;
      for (const a of frame.args) if (a.span && (a.span.start < sourceStart || a.span.end > sourceEnd)) {
        // A provisional object/location can span both overt recipients. Keep
        // its lexical Action in the chart. Registered arguments and separately
        // measured quantities still require their unrestricted competition.
        const amount = part.amount?.synsem.head.dose?.actionBinding?.argument;
        // An opaque Activity can itself contain the coordinator and the next
        // measured target. A local, governed Activity keeps its competition.
        const span = a.span;
        const crossesLink = a.role === AdviceArgumentRole.Activity && !a.quantity && !a.i18n &&
          !a.relationAlternatives?.length && !a.sourceRelationCoding && links.some(link => {
            const range = link.synsem.cont.coordinationMarker?.sourceRange;
            return range && span.start < range.start && range.end < span.end;
          });
        if (!parallel || a.coding || a.codings?.length || a.conceptId || a.components?.length ||
            a.quantity && !(a.role === AdviceArgumentRole.Object && amount?.span?.start === a.span.start &&
              equalStructuredValues(a.quantity, amount.quantity)) ||
            a.role !== AdviceArgumentRole.Object && a.role !== AdviceArgumentRole.Site &&
            a.role !== AdviceArgumentRole.Time && !crossesLink) return;
      }
    }
    if (parallel && i && !part.sites.some(current => parts[i - 1].sites.some(prior =>
        disjointBodySiteSelections(current.synsem.valence.site!, prior.synsem.valence.site!, "measured")))) return;
    if (!i && mixedThen && !opening && !part.alternatives?.length && closedPointPhase(part) &&
        part.bounds.some(sign => !!sign.synsem.head.schedule?.duration) &&
        part.timings.some(sign => !!sign.synsem.head.schedule?.timeOfDay?.length) &&
        part.timings.some(sign => !!sign.synsem.head.schedule?.when?.length)) afterClosedMixedPhase = true;
    parts.push(part);
    for (let j = start; j < end; j++) localEnd[j] = end;
    if (previous) {
      for (let j = previous.span.start; j < start; j++) localEnd[j] = start;
      if (parallel) markedEnd[previous.span.start] = end;
    }
  }
  // A targeted replacement or anaphor is ranked against its actual
  // predecessor. Keep all competing local readings in the native chart.
  const dependent = parts.some(p => p.replacement || p.reference);
  if (opening && !dependent) return;
  const multi = parts.some(part => !!part.amounts);
  const openLocalNeeds = !parallel && !dependent &&
    parts.some(part => part.openNeed) &&
    parts.every(part => part.amounts && part.method && !part.routes.length && (part.bounds.length || part.need || part.terminalGuard));
  if (parts.some(part => part.openNeed) && !openLocalNeeds) return;
  const typedLocalNeeds = parts.some(part => part.openNeed?.typed);
  const openConditionReceivers = new Set<PhaseExtent>();
  if (typedLocalNeeds || parts.some(part => part.terminalGuard)) {
    for (let i = 0; i < links.length; i++)
      if ((parts[i].openNeed || parts[i].terminalGuard) && !links[i].tokens.some(hardConditionDelimiter))
        openConditionReceivers.add(parts[i + 1]);
  }
  if (multi) {
    if (parallel || dependent && parts.some((part, i) => part.replacement ||
        part.reference && (i !== parts.length - 1 || !part.method || !part.amount ||
          part.timings.length !== 1 || part.bounds.length || part.indicated || part.exception ||
          part.sites.length || part.alternatives))) return;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part.amounts) continue;
      if (!part.bounds.length && !part.terminalGuard && !part.need && (!parts[i + 1]?.reference || part.alternatives) ||
          part.indicated || part.exception || part.weekdayChoice || part.sites.length) return;
      // A subsequent phase can supply its own Amounts, positions and
      // Course while inheriting only the governing Method. There is no
      // argument slot for a second head, indication or choice here.
      if (!part.method && (!part.start || !parts[0].method || part.amount?.span.start !== part.start ||
          part.need || part.alternatives || part.amounts.some(amount => amount.synsem.head.dose?.actionBinding))) return;
    }
  }
  const tailChoiceReference = parts.length > 1 && parts[parts.length - 1].reference &&
    parts.every((part, i) => !part.replacement && (i === parts.length - 1 || !part.reference));
  const replacements = parts.some(p => p.replacement);
  const localChoice = (!dependent || !!tailChoiceReference || replacements) && parts.some(part => part.alternatives?.length);
  if (dependent ? parts.some(p => !p.amount || !p.timings.length) :
      parts.some((p, i) => p.alternatives && !p.amounts && !closedPointPhase(p, i !== 0))) return;
  // Retain the native competition between a Time combined inside
  // the last reference and a shared adjunct of the selected positions.
  const tail = parts[parts.length - 1], scope: boolean[] = [];
  if (tail.reference && tail.amount && !tail.weekdayChoice) {
    // A final indication or exception takes an already timed recipient.
    if (!tail.exception && !tail.indicated) scope[tail.amount.span.end] = true;
    for (const time of tail.timings) if (time.span.end < tail.end) scope[time.span.end] = true;
    if (tail.indicated) scope[tail.indicated.span.start] = true;
  }
  // The amount and its actual governor have already selected each
  // other. Resolve governed Calendar and Event daughters locally before
  // attaching them to the measured predicate.
  const until: number[] = [], from: number[] = [], complement: number[] = [];
  // Complete the measured operands before accepting a cross-member
  // attachment. Leave both the final Course and its full position open
  // to sharing. These same limits also govern exact valence requests.
  if (opening) for (const position of opening.positions) {
    for (let i = position.start + 1; i < position.end; i++) {
      until[i] = position.end;
      if (i !== opening.bound.span.start) from[i] = position.start;
    }
  }
  if (tail.reference) {
    // A weekday complement of a Calendar governor can take a following
    // Time locally. Its first weekday alone does not close the list.
    const at = tail.reference.span.end;
    const end = weekdayEnd(starts, tail, at);
    for (let i = at + 1; i < end; i++) from[i] = at;
    // A plain Calendar following the reference filters every position
    // of the adjusted dose. Keep the actual shared-adjunct derivation.
    // A separate cadence or weekday choice still competes locally.
    if (end > at && !tail.weekdayChoice && parts[parts.length - 2]?.replacement &&
        tail.amount?.span.end === tail.reference.span.start &&
        starts[at]?.some(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax))) {
      for (let i = tail.start; i < at; i++) {
        scope[i] = false;
        until[i] = at;
      }
    }
  }
  // A Course is obligatory on its own measured administration.
  // A procedural duration over the very same tokens consumes the
  // complement without supplying that schedule field. Defer the
  // competing nominal before it can multiply later phase readings.
  const courseEnd: number[] = [];
  if (dependent) for (const part of parts) {
    const amount = part.amount!, method = part.method;
    const binding = amount.synsem.head.dose?.actionBinding;
    if (!method || method.span.end !== amount.span.start || !binding ||
        selectedActionOrigin(binding.frame) !== selectedActionOrigin(method.synsem.valence.instructionActions![0])) continue;
    if (!(opening && part === parts[0]) && method.synsem.head.method?.headClass === "administration" && !binding.preparation)
      for (const bound of part.bounds) courseEnd[bound.span.start] = bound.span.end;
    until[amount.span.start] = amount.span.end;
    for (const cadence of part.timings) {
      // A counted cadence selects the entire governed weekday list.
      // Individual days cannot take the subsequent Course independently.
      if (!cadence.synsem.head.schedule?.frequency) continue;
      const start = cadence.span.end;
      if (!starts[start]?.some(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax))) continue;
      const stop = weekdayEnd(starts, part, start);
      for (let i = start + 1; i < stop; i++) {
        from[i] = start;
        until[i] = stop;
      }
    }
    const calendar = weekdayEnd(starts, part, amount.span.end);
    if (calendar > amount.span.end && part.timings.some(time => time.span.start >= calendar)) {
      for (let i = amount.span.end; i < calendar; i++) until[i] = calendar;
      for (let i = amount.span.end + 1; i < calendar; i++) from[i] = amount.span.end;
    }
    // A measured head can share the next coordinated head's actual
    // complement. Keep both local attachments of a complete Event.
    let next = part.end, stop = 0, list = 0, listEnd = 0;
    for (let i = part.end - 1; i >= calendar; i--) {
      const measure = starts[i]?.find(d => d.sign?.synsem.cont.eventSyntax?.kind === "measure")?.sign;
      if (!measure || starts[i]?.some(d => d.sign?.synsem.head.schedule?.duration !== undefined)) continue;
      const pivot = measure.span.end;
      const head = starts[pivot]?.find(d => {
        const e = d.sign?.synsem.cont.eventSyntax;
        return e?.kind === "head" && e.heads.length === 1 &&
          (e.heads[0].relation === "before" || e.heads[0].relation === "after");
      })?.sign;
      if (!head) continue;
      const phrase = starts[pivot]?.find(d => d.sign?.type === "event-complement-phrase" &&
        d.sign.synsem.head.schedule?.when?.length)?.sign;
      if (phrase) {
        stop = phrase.span.end;
        list = head.span.end;
        listEnd = governedEventEnd(starts, phrase, part.end);
      }
      else if (!stop || !starts[head.span.end]?.some(d => d.sign?.synsem.cont.eventSyntax?.kind === "connector" &&
          d.sign.span.end === next)) continue;
      if (!phrase && listEnd > stop) {
        // The heads coordinate before selecting their shared nominal.
        // Neither a lone right head nor a strict sublist can take the Course.
        for (let j = head.span.end; j < list; j++) until[j] = list;
        for (let j = list; j < listEnd; j++) {
          until[j] = listEnd;
          if (j > list) from[j] = list;
        }
        stop = listEnd;
      }
      next = i;
      until[pivot] = phrase?.span.end ?? head.span.end;
      complement[i] = stop;
    }
    for (let i = calendar; i < part.end; i++) {
      const end = complement[i];
      if (!end) continue;
      for (let j = i + 1; j < end; j++) if (from[j] === undefined) from[j] = i;
      i = end - 1;
    }
  }
  // An explicit count can limit the selected reference without creating
  // a second group of local Event constituents.
  const counted = parts.some(part => part.allowance && !part.reference);
  if (counted && !selectedClockChange && (dependent || multi || localChoice)) return;
  // A final bare reference has no competing local Time or Course.
  // Resolve it only against a closed measured predecessor. Keep the
  // ordinary scope competition for later modifiers and replacements.
  // The reference supplies Time, not a Course. Admit a truly separate
  // finite bound only when its original daughter makes the tail complete.
  function selectReferenceBound(part: PhaseExtent): HpsgSign | undefined {
    if (!part.reference) return;
    if (part.allowance) return !part.bounds.length && part.allowance.span.start === part.reference.span.end
      ? part.allowance : undefined;
    if (!part.bounds.length) return;
    let exceptionBoundStart: number | undefined;
    if (part.exception && part.exception.span.start >= part.reference.span.end) {
      let pos = part.reference.span.end;
      while (pos < part.exception.span.start) {
        const next = part.timings.find(t =>
          t !== part.reference && referenceQualifier(t) &&
          t.span.start === pos && t.span.end <= part.exception!.span.start);
        if (!next) break;
        pos = next.span.end;
      }
      if (pos === part.exception.span.start) exceptionBoundStart = part.exception.span.end;
    }
    let selectedBound: HpsgSign | undefined;
    for (const bound of part.bounds) {
      if (bound.span.start !== part.reference.span.end && bound.span.start !== exceptionBoundStart) continue;
      if (selectedBound && selectedBound !== bound) return;
      selectedBound = bound;
    }
    if (!selectedBound) return;
    const { sourceRanges: _source, ...selected } = selectedBound.synsem.head.schedule!;
    // Contained spellings of the same typed bound do not create another
    // Course. A different value or another owner still requires the chart.
    for (const bound of part.bounds) {
      if (bound === selectedBound) continue;
      const { sourceRanges: _otherSource, ...alternative } = bound.synsem.head.schedule!;
      if (bound.span.start < selectedBound.span.start || bound.span.end !== selectedBound.span.end ||
          !equalStructuredValues(selected, alternative)) return;
    }
    return selectedBound;
  }
  const referenceBounds = parts.map(selectReferenceBound);
  /** A resolved exception precedes this phase's own finite Course.
   * An independently selected indication after that bound is a property
   * of the new Amount, not of the excluded timing position. */
  function indicationAfterResolvedException(part: PhaseExtent, bound?: HpsgSign): HpsgSign | undefined {
    const excluded = part.exception?.synsem.cont.clinicalAdjunct?.excludedPosition;
    const selected = part.indicated;
    if (!excluded || (!excluded.timeOfDay && !excluded.when.length) || !bound || !selected ||
        part.exception!.span.end !== bound.span.start || bound.span.end !== selected.span.start ||
        selected.span.end !== part.end) return;
    return selected;
  }
  function selectSingleDayOrigin(at: number, end: number): HpsgSign | undefined {
    let origin: HpsgSign | undefined;
    for (const { sign } of starts[at] ?? []) {
      if (!sign || sign.span.end !== end) continue;
      const { head, valence, cont } = sign.synsem, onset = valence.temporal?.dayOnset;
      if (!onset || onset.event || !valence.temporal?.singleDayOnset || valence.temporal.independentPhaseOrigin ||
          head.schedule?.phaseStartReference !== "treatment-day-start" ||
          head.schedule.treatmentStartOffsetDays === undefined || head.dose || head.method || head.route ||
          cont.utterance || cont.coordinationMarker || valence.instructionActions?.length) continue;
      let otherTime = false;
      for (const key in head.schedule) {
        if (key === "phaseStartReference" || key === "treatmentStartOffsetDays" || key === "sourceRanges") continue;
        otherTime = true;
        break;
      }
      if (otherTime) continue;
      if (origin && origin !== sign) return;
      origin = sign;
    }
    return origin;
  }
  const referenceOrigins = parts.map(part => part.amount && part.reference && part.amount.span.end < part.reference.span.start
    ? selectSingleDayOrigin(part.amount.span.end, part.reference.span.start) : undefined);
  const isBoundReferencePhase = (part: PhaseExtent, refBound: HpsgSign | undefined, refOrigin: HpsgSign | undefined): boolean => {
    const qualifiers = part.reference && part.timings.every(time => time === part.reference || referenceQualifier(time));
    const refEnd = refBound?.span.end ?? part.reference?.span.end;
    const refComplete = refEnd === part.end || refEnd !== undefined &&
      starts[refEnd]?.some(({ sign }) => sign?.span.end === part.end && terminalDelimiter(sign));
    return !!(part.reference && qualifiers && part.amount &&
      (part.method ? part.method.span.start === part.start && part.method.span.end === part.amount.span.start
        : !part.amount.synsem.head.dose?.actionBinding && part.amount.span.start === part.start) &&
      (part.amount.span.end <= part.reference.span.start || refOrigin) &&
      (refComplete || part.timings.length > 1 || !!part.exception) &&
      (!(part.bounds.length || part.allowance) || refBound) &&
      (!part.indicated || indicationAfterResolvedException(part, refBound)));
  };
  const boundReferencePhases = parts.map((part, i) => isBoundReferencePhase(part, referenceBounds[i], referenceOrigins[i]));
  const boundTailReference = !parallel && !multi && !opening && boundReferencePhases.some(Boolean) &&
    parts.every((part, i) => part === tail
      ? boundReferencePhases[i] || closedPointPhase(part)
      : part.bounds.length && (closedPointPhase(part) || !!part.replacement || boundReferencePhases[i]) ||
        hasUnresolvedReferenceTail(part) && boundReferencePhases[i]);
  // After a named change, the next measured Action can refer to the
  // preceding positions while selecting two independent weekday choices.
  const replacementWeekdayReference = !!(tail.reference && tail.weekdayChoice && tail.method && tail.amount &&
    !tail.routes.length && !tail.sites.length && !tail.bounds.length && !tail.need &&
    !tail.terminalGuard && !tail.allowance && !tail.exception && !tail.indicated && !tail.alternatives?.length &&
    parts[parts.length - 2]?.replacement);
  // A selector can target one position of a coordinated, independently
  // measured opening. Each complete position must select its own clock;
  // a clock occurring only inside the adjustment cannot supply a match.
  // An explicitly headed later administration selects its own point. Keep the
  // original lexical day/clock and clock/course daughters, not a previous-Time
  // projection or a clock occurring only in the named change.
  function terminalClockOperands(part: PhaseExtent): readonly [HpsgSign, HpsgSign] | undefined {
    if (!part.method || !part.amount || part.method.span.end !== part.amount.span.start ||
        !closedPointPhase(part) || part.reference || part.need || part.terminalGuard || part.modifier ||
        part.allowance || part.routes.length || part.sites.length || part.alternatives || part.onset) return;
    const at = part.amount.span.end, end = starts[part.end - 1]?.some(({ sign }) =>
      sign?.span.end === part.end && terminalDelimiter(sign)) ? part.end - 1 : part.end;
    let found: readonly [HpsgSign, HpsgSign] | undefined;
    for (const { sign: first } of starts[at] ?? []) {
      if (!first || first.span.end >= end) continue;
      const clock = clockPosition(first) && signedLocalSchedule(first);
      const day = referenceQualifier(first) && first.synsem.head.schedule?.calendarEvents?.length === 1;
      if (!clock && !day) continue;
      for (const { sign: second } of starts[first.span.end] ?? []) {
        if (!second || second.span.end !== end || !(clock && part.bounds.indexOf(second) >= 0 &&
            second.synsem.head.schedule?.duration || day && clockPosition(second) && signedLocalSchedule(second))) continue;
        if (found) return;
        found = [first, second];
      }
    }
    return found;
  }
  const openingTarget = opening && parts[1]?.replacement;
  const laterClock = openingTarget && parts.length === 3 && terminalClockOperands(tail);
  const datedClockSource = laterClock && laterClock[0].synsem.head.schedule?.calendarEvents && laterClock[0];
  const closedClockOpening = !!(openingTarget && clockPosition(openingTarget) && parts[1].amount && parts[1].bounds.length &&
    (parts.length === 2 || laterClock || parts.length === 3 && boundReferencePhases[2] && tail.method && !tail.bounds.length &&
      tail.timings.length === 1 && tail.timings[0] === tail.reference));
  const boundedReplacement = replacements && !parallel && !multi && (!opening || closedClockOpening) &&
    parts.every((part, i) => !i && closedClockOpening || part.bounds.length && (closedPointPhase(part) || !!part.replacement) ||
      part === tail && !!part.replacement ||
      part === tail && (laterClock || replacementWeekdayReference || (!!boundTailReference || closedClockOpening) && boundReferencePhases[i]));
  const cadenceChange = parts.length === 2 && tail.cadenceChange && parts[0].bounds.length &&
    parts[0].method && parts[0].amount && !parts[0].alternatives && !parts[0].need &&
    parts[0].timings.every(t => !!unboundConjunctiveClockPositions(t.synsem));
  if (tail.cadenceChange && !cadenceChange) return;
  const pointOnly = !parallel && !dependent && !multi && parts.every((part, i) =>
    part === tail && !!cadenceChange || closedPointPhase(part, i !== 0));
  // The finite mixed-position phase supplies only the Method to an
  // independently measured successor. Leave its open head for the original
  // Then; the resulting successor must retain its own Time or no Time.
  const boundedHeadless = afterClosedMixedPhase && !pointOnly && !dependent && !multi &&
    !tail.method && !tail.bounds.length && !tail.routes.length && closedPointPhase(tail, true, true);
  // A caller requesting a source-local proved product cannot reuse this
  // reader's wider span restrictions for the enclosing clause.
  // A single measured owner can close its authored indication through
  // the same qualified phase production as a linked phase. Its outer
  // boundary is closed only when that original proof owns the need.
  const localNeed = single ? parts[0].need : undefined;
  const localMeasuredReference = boundTailReference && !!tail.amount &&
    !!tail.amount.synsem.head.dose?.actionBinding && !tail.amount.synsem.head.dose.unit &&
    !!previousTimeOfAmount(tail.amount.synsem.head.dose.actionBinding.argument);
  if (scopeStart && !pointOnly && !localNeed && !localMeasuredReference) return;
  if (alternativesAt !== undefined && (!pointOnly || localChoice || counted)) return;
  // Each alternative or administration can close its own temporal
  // coordination before it participates in any higher-scope relation.
  /** A coordinated weekday list is one local Calendar. Its original
   * conjunctions join typed weekdays with or without a governor. A
   * connector selecting the next Amount stays outside the Calendar. */
  function governedCalendar(adjacent: Production, schedules: ReadonlySet<HpsgSign>,
    start: number, end: number, adjacentDays = false): HpsgSign | undefined {
    // A full lexical selector already includes its introducing governor.
    // Keep it among the signed candidates. Rebuilding a shorter nominal
    // under the same governor would lose part of its source support.
    let head: HpsgSign | undefined, days: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) {
      if (sign?.span.end === end && schedules.has(sign) && calendarPosition(sign)) {
        if (!adjacentDays || !referenceQualifier(sign) || days) return;
        days = sign;
      } else if (adjacentDays && sign && schedules.has(sign) && sign.span.end < end &&
          referenceQualifier(sign) && sign.synsem.head.schedule?.dayOfWeek?.length === 1) {
        if (days) return;
        days = sign;
      }
      if (!sign || !isCalendarGovernor(sign.synsem.cont.eventSyntax)) continue;
      if (head) return;
      head = sign;
    }
    if (days?.span.end === end) return days;
    // A lexical weekday (including its governor) may already be a complete
    // first daughter. Only the registered join can license an adjacent day.
    if (days) head = undefined;
    let at = days?.span.end ?? head?.span.end ?? start;
    const nominalDays = head ? undefined : new Set<string>(days?.synsem.head.schedule?.dayOfWeek);
    while (at < end) {
      let connector: HpsgSign | undefined;
      if (days) {
        for (const { sign } of starts[at] ?? []) {
          const link = sign?.synsem.cont.coordinationMarker;
          if (!sign || !link || link.implicit || link.coordination !== "conjunction") continue;
          if (connector) return;
          connector = sign;
        }
        if (!connector && !adjacentDays) return;
        if (connector) at = connector.span.end;
      }
      let day: HpsgSign | undefined;
      for (const { sign } of starts[at] ?? []) if (sign && schedules.has(sign) &&
          sign.span.end <= end && sign.synsem.head.schedule?.dayOfWeek?.length === 1) {
        if (day) return;
        day = sign;
      }
      if (!day) return;
      if (nominalDays) {
        const value = day.synsem.head.schedule!.dayOfWeek![0];
        if (nominalDays.has(value)) return;
        nominalDays.add(value);
      }
      const operand = connector ? registeredNativeDaughter(adjacent, context, connector, day) : day;
      days = days && operand ? registeredNativeDaughter(adjacent, context, days, operand) : operand;
      if (!days || days.span.end <= at || !ownsTime(day, days.synsem)) return;
      at = days.span.end;
    }
    if (!days || at !== end) return;
    if (head) return registeredNativeDaughter(EVENT_CONSTITUENT_PHRASE_RULE, context, head, days);
    const witnessed = days.synsem.head.schedule?.dayOfWeek;
    if (!nominalDays || nominalDays.size < 2 || witnessed?.length !== nominalDays.size) return;
    for (const day of witnessed) if (!nominalDays.has(day)) return;
    return days;
  }

  // Select the authored schedule domain first. An equal lexical reading
  // outside this phase cannot displace a witness inside it.
  function positions(schedules: ReadonlySet<HpsgSign>, at: number) {
    timeRows ??= new WeakMap();
    let rows = timeRows.get(schedules);
    if (!rows) timeRows.set(schedules, rows = new Map());
    let result = rows.get(at);
    if (!result) {
      rows.set(at, result = []);
      for (const { sign } of starts[at] ?? [])
        if (sign && schedules.has(sign) && signedLocalSchedule(sign)) result.push({ sign });
    }
    return result;
  }
  // Closed Times can reach only their own end. A later endpoint
  // requires a clock/calendar extension, a conjunction, or a choice
  // beginning at this Time's edge. Keep the possible extensions once,
  // ordered by lower bound, without expanding them against every exit.
  function timeCandidates(times: readonly HpsgSign[], alternatives?: readonly HpsgSign[], interposed?: HpsgSign) {
    type Candidate = { time: HpsgSign; ordinal: number };
    const exact = new Map<number, Candidate[]>(), open: Candidate[] = [];
    const choices = new Set<number>();
    if (alternatives) for (const link of alternatives) choices.add(link.span.start);
    for (let ordinal = 0; ordinal < times.length; ordinal++) {
      const time = times[ordinal];
      if (!signedLocalSchedule(time)) continue;
      const edge = time.span.end, candidate = { time, ordinal }, row = exact.get(edge);
      if (row) row.push(candidate);
      else exact.set(edge, [candidate]);
      const event = time.synsem.cont.eventSyntax;
      const clock = !!time.synsem.valence.temporal?.clocks?.length;
      const anchored = event?.kind === "phrase" && event.selection.representation === "schedule";
      if (interposed?.span.start === edge || choices.has(edge) || (clock || anchored) && starts[edge]?.some(({ sign }) => {
        const syntax = sign?.synsem.cont.eventSyntax, marker = sign?.synsem.cont.coordinationMarker;
        return anchored && syntax?.kind === "connector" && syntax.coordination === "conjunction" ||
          marker?.coordination === "conjunction" && !marker.implicit || clock && isCalendarGovernor(syntax);
      })) open.push(candidate);
    }
    open.sort((a, b) => a.time.span.end - b.time.span.end);
    return (end: number) => {
      const candidates = exact.get(end)?.slice() ?? [];
      for (const candidate of open) {
        if (candidate.time.span.end >= end) break;
        candidates.push(candidate);
      }
      return candidates.sort((a, b) => a.ordinal - b.ordinal).map(entry => entry.time);
    };
  }
  /** A genuine shared Event nominal discharges the head list before the
   * complete Time can leave its phase. Each node is a result of the
   * original Event rule; a competing source reading is not discarded. */
  function closedEventHeadList(start: number, end: number,
    links: readonly HpsgSign[] | undefined): HpsgSign | undefined {
    const plan = partners(EVENT_CONSTITUENT_PHRASE_RULE);
    const select = (at: number, stop: number, kind: "head" | "measure" | "nominal") => {
      let found: HpsgSign | undefined;
      for (const { sign } of starts[at] ?? []) {
        if (!sign || sign.span.end !== stop || sign.synsem.cont.eventSyntax?.kind !== kind) continue;
        if (found) return;
        found = sign;
      }
      return found;
    };
    // A discovered conjunction and its final receiver use the same typed
    // head postings. Narrower callers request only their exact endpoint.
    const indexed = links ? undefined : new Map<number, Map<number, HpsgSign | null>>();
    function heads(at: number, stop: number): Map<number, HpsgSign | null> {
      const known = indexed?.get(at);
      if (known) return known;
      const postings = new Map<number, HpsgSign | null>();
      const offer = (value: HpsgSign) => {
        const end = value.span.end, prior = postings.get(end);
        if (prior === null) return;
        if (prior && (!equalStructuredValues(prior.synsem, value.synsem) ||
            plan.left(prior) !== plan.left(value) || plan.right(prior) !== plan.right(value)))
          postings.set(end, null);
        else if (!prior || prior.score < value.score) postings.set(end, value);
      };
      for (const { sign } of starts[at] ?? []) {
        if (!sign || sign.span.end > stop) continue;
        const syntax = sign.synsem.cont.eventSyntax;
        if (syntax?.kind === "head") offer(sign);
        else if (syntax?.kind === "measure") {
          for (const { sign: relation } of plan(sign, starts[sign.span.end])) {
            if (relation.span.end > stop || relation.synsem.cont.eventSyntax?.kind !== "head") continue;
            const value = plan.combine(sign, relation);
            if (value?.synsem.cont.eventSyntax?.kind === "head") offer(value);
          }
        }
      }
      if (stop === end) indexed?.set(at, postings);
      return postings;
    }
    // The right-hand nominal may be a conjunction in its own domain.
    // Finish that registered Event operand before the head alternatives
    // see it. A local nominal with another viable receiving view stays open.
    function commonNominal(at: number): HpsgSign | undefined {
      const direct = select(at, end, "nominal");
      if (direct) return direct;
      let right: HpsgSign | undefined;
      for (const { sign } of starts[at] ?? []) {
        const syntax = sign?.synsem.cont.eventSyntax;
        if (!sign || sign.span.end >= end || syntax?.kind !== "nominal" ||
            !syntax.nominal.event && syntax.nominal.kind !== "qualified-meal") continue;
        if (right) return;
        right = sign;
      }
      if (!right) return;
      while (right.span.end < end) {
        let next: HpsgSign | undefined;
        for (const { sign: edge } of starts[right.span.end] ?? []) {
          const syntax = edge?.synsem.cont.eventSyntax;
          if (!edge || syntax?.kind !== "connector" || syntax.coordination !== "conjunction") continue;
          for (const { sign: noun } of plan(edge, starts[edge.span.end])) {
            const reading = noun.synsem.cont.eventSyntax;
            if (noun.span.end > end || reading?.kind !== "nominal" ||
                !reading.nominal.event && reading.nominal.kind !== "qualified-meal") continue;
            const tail = plan.combine(edge, noun);
            const joined = tail && plan.combine(right, tail);
            const result = joined?.synsem.cont.eventSyntax;
            if (!joined || result?.kind !== "phrase" || result.selection.kind !== "coordination" ||
                result.selection.coordination !== "conjunction" ||
                !result.selection.daughters.every(d => d.bare && !d.relation && !d.quantity)) continue;
            if (next && (!equalStructuredValues(next.synsem, joined.synsem) ||
                plan.right(next) !== plan.right(joined))) return;
            if (!next || next.score < joined.score) next = joined;
          }
        }
        if (!next) return;
        right = next;
      }
      return right;
    }
    // The phase reader already has signed disjunction boundaries. For
    // additive offsets discover only links that an actual Event head can
    // reach on each side; a connector between meal nominals is not such a link.
    const mode = links ? "disjunction" : "conjunction";
    if (!links) {
      const found: HpsgSign[] = [];
      let at = start;
      for (;;) {
        let marker: HpsgSign | undefined;
        for (const [cut, head] of heads(at, end)) if (head && cut < end) {
          for (const { sign } of starts[cut] ?? []) {
            const syntax = sign?.synsem.cont.eventSyntax;
            if (!sign || syntax?.kind !== "connector" || syntax.coordination !== mode ||
                sign.span.end <= cut || !heads(sign.span.end, end).size) continue;
            if (marker) return;
            marker = sign;
          }
        }
        if (!marker) break;
        found.push(marker);
        at = marker.span.end;
      }
      if (!found.length) return;
      links = found;
    }
    const first = heads(start, links[0].span.start).get(links[0].span.start);
    if (!first) return;
    const operands = [first], edges: HpsgSign[] = [];
    for (let i = 0; i < links.length; i++) {
      const source = links[i], next = links[i + 1];
      let edge: HpsgSign | undefined;
      for (const { sign } of starts[source.span.start] ?? []) {
        const syntax = sign?.synsem.cont.eventSyntax;
        if (sign?.span.end !== source.span.end || syntax?.kind !== "connector" ||
            syntax.coordination !== mode) continue;
        if (edge) return;
        edge = sign;
      }
      if (!edge) return;
      edges.push(edge);
      if (next) {
        const value = heads(source.span.end, next.span.start).get(next.span.start);
        if (!value) return;
        operands.push(value);
        continue;
      }
      // Join against actual head endpoints, not the unoccupied positions
      // between them. The native nominal fixes every branch in this list.
      let final: HpsgSign | undefined, nominal: HpsgSign | undefined;
      for (const [cut, value] of heads(source.span.end, end)) {
        if (!value || cut >= end) continue;
        const noun = commonNominal(cut);
        if (!noun) continue;
        if (final) return;
        final = value;
        nominal = noun;
      }
      if (!final || !nominal) return;
      operands.push(final);
      // Keep the same signed connector and original operand order, without
      // rebuilding the full head prefix for each temporal position.
      const grouped = joinIndependentOperands(operands, (left, split, right) => {
        const tail = plan.combine(edges[split - 1], right);
        return tail && plan.combine(left, tail);
      });
      const complete = grouped && plan.combine(grouped, nominal);
      const syntax = complete?.synsem.cont.eventSyntax;
      if (mode === "conjunction") return syntax?.kind === "positions" &&
        syntax.modifiers.length === links.length + 1 && syntax.links.length === links.length &&
        syntax.links.every((range, j) => range.start === context.tokens[edges[j].span.start].sourceStart &&
          range.end === context.tokens[edges[j].span.end - 1].sourceEnd) ? complete : undefined;
      return syntax?.kind === "phrase" && syntax.selection.representation === "schedule" &&
        syntax.selection.coordination === "disjunction" &&
        complete?.synsem.head.schedule?.eventAlternatives?.length === links.length + 1 ? complete : undefined;
    }
    return;
  }

  // A selected Time is still observed by these same four receiving roles
  // below. Equal values alone do not prove interchangeable source support.
  function sameTimePorts(adjacent: Production, left: HpsgSign, right: HpsgSign): boolean {
    if (!utterance) return false;
    const attach = partners(adjacent), coordinate = partners(utterance);
    return attach.left(left) === attach.left(right) && attach.right(left) === attach.right(right) &&
      coordinate.right(left) === coordinate.right(right) &&
      partners(EVENT_CONSTITUENT_PHRASE_RULE).left(left) === partners(EVENT_CONSTITUENT_PHRASE_RULE).left(right);
  }

  function extendLocalSchedule(adjacent: Production, schedules: ReadonlySet<HpsgSign>,
    sign: HpsgSign, end: number, interposed?: HpsgSign, displaced?: HpsgSign): HpsgSign | undefined {
    let daughter = sign;
    if (interposed?.span.start === daughter.span.end && interposed.span.end < end) {
      const plan = partners(adjacent), marked = plan.combine(daughter, interposed);
      if (!marked || !ownsTime(daughter, marked.synsem) ||
          !ownsSealedIndication(interposed, marked.synsem)) return;
      let selected: HpsgSign | undefined;
      for (const { sign: time } of plan(marked, positions(schedules, marked.span.end))) {
        if (time.span.end > end || !signedLocalSchedule(time)) continue;
        const complete = plan.combine(marked, time);
        if (!complete || !ownsTime(time, complete.synsem) ||
            !ownsTime(daughter, complete.synsem) || !ownsSealedIndication(interposed, complete.synsem)) continue;
        if (selected && (selected.span.end !== complete.span.end ||
            !equalStructuredValues(selected.synsem, complete.synsem) ||
            !sameTimePorts(adjacent, selected, complete))) return;
        if (!selected || selected.score < complete.score) selected = complete;
      }
      if (!selected) return;
      daughter = selected;
    }
    const event = daughter.synsem.cont.eventSyntax;
    const selectedEvent = event?.kind === "phrase" && event.selection.representation === "schedule";
    const selectedClock = !!daughter.synsem.valence.temporal?.clocks?.length;
    if (selectedEvent || selectedClock) {
      while (daughter.span.end < end) {
        let linked: HpsgSign | undefined;
        // Event lists and measured Clocks have different relations. A
        // connector can supply either role. Compare tied mothers at their
        // original source ordinals even when their rules are different.
        const leftSyntax = daughter.synsem.cont.eventSyntax;
        const eventLeft = leftSyntax?.kind === "phrase" && leftSyntax.selection.representation === "schedule";
        let bestLeft = 0, bestRight = 0;
        for (const rule of eventLeft ? [EVENT_CONSTITUENT_PHRASE_RULE, adjacent] : [adjacent]) {
          const plan = partners(rule), eventOnly = rule === EVENT_CONSTITUENT_PHRASE_RULE;
          for (const left of plan.representatives(starts[daughter.span.end], true)) {
            const connector = left.sign;
            const syntax = connector.synsem.cont.eventSyntax, marker = connector.synsem.cont.coordinationMarker;
            if (eventOnly ? syntax?.kind !== "connector" || syntax.coordination !== "conjunction" :
                marker?.coordination !== "conjunction" || marker.implicit && !selectedClock) continue;
            const row = positions(schedules, connector.span.end);
            const eligible = !eventOnly && displaced?.span.start === connector.span.end ?
              [...row, { sign: displaced }] : row;
            for (const right of plan(connector, eligible)) {
              const position = right.sign;
              if (position.span.end > end) continue;
              const syntax = position.synsem.cont.eventSyntax;
              const eventRight = syntax?.kind === "phrase" && syntax.selection.representation === "schedule";
              if (eventOnly !== (eventLeft && eventRight) ||
                  !eventRight && !position.synsem.valence.temporal?.clocks?.length &&
                  !(selectedClock && position.synsem.valence.temporal?.eventAnchors?.length === 1 &&
                    signedLocalSchedule(position))) continue;
              const tail = plan.combine(connector, position);
              const combined = tail && plan.combine(daughter, tail);
              if (!combined) continue;
              const event = combined.synsem.cont.eventSyntax;
              if (eventOnly ? event?.kind !== "phrase" || event.selection.representation !== "schedule" :
                  combined.synsem.cont.coordinationMarker ||
                  !combined.synsem.valence.temporal?.coordinationRanges?.some(r =>
                    r.start === marker!.sourceRange?.start && r.end === marker!.sourceRange?.end) ||
                  combined.synsem.valence.temporal.clocks?.length !==
                    (daughter.synsem.valence.temporal?.clocks?.length ?? 0) +
                    (position.synsem.valence.temporal?.clocks?.length ?? 0) ||
                  !ownsTime(daughter, combined.synsem) || !ownsTime(position, combined.synsem)) continue;
              if (linked && (linked.span.end !== combined.span.end ||
                  !equalStructuredValues(linked.synsem, combined.synsem))) return;
              if (!linked || combined.score > linked.score || combined.score === linked.score &&
                  (left.ordinal < bestLeft || left.ordinal === bestLeft && right.ordinal < bestRight)) {
                linked = combined;
                bestLeft = left.ordinal;
                bestRight = right.ordinal;
              }
            }
          }
        }
        if (!linked) break;
        daughter = linked;
      }
    }
    if (daughter.span.end < end && selectedClock) {
      const calendar = governedCalendar(adjacent, schedules, daughter.span.end, end);
      if (calendar) {
        const timed = registeredNativeDaughter(adjacent, context, daughter, calendar);
        if (timed && ownsTime(daughter, timed.synsem) && ownsTime(calendar, timed.synsem)) return timed;
      }
    }
    return daughter;
  }
  /** Each overt Amount owns its actual timed conjunct. Reuse the
   * ordinary measured head, marker, and scope productions while sealing
   * the entire locally bounded phase, not a product of its encodings. */
  const inherited = new Set<HpsgSign>();
  for (let i = 1; i < parts.length; i++) if (parts[i].amounts && !parts[i].method) inherited.add(links[i - 1]);
  const selectedPhaseTimes = new Map<PhaseExtent, readonly (readonly HpsgSign[])[]>();

  function localTimedChoice(measured: HpsgSign, initial: HpsgSign, markers: readonly HpsgSign[],
    schedules: ReadonlySet<HpsgSign>, end: number): { sign: HpsgSign; times: readonly HpsgSign[] } | undefined {
    if (!utterance || !adjacent) return;
    let group = registeredNativeDaughter(adjacent, context, measured, initial);
    if (!group) return;
    const times = [initial];
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i], next = markers[i + 1], at = next?.span.start ?? end;
      let selected: HpsgSign | undefined, selectedTime: HpsgSign | undefined;
      const plan = partners(utterance);
      for (const { sign } of plan.representatives(positions(schedules, marker.span.end), false)) {
        if (sign.span.end > at) continue;
        const scope = extendLocalSchedule(adjacent, schedules, sign, at);
        if (!scope || scope.span.end !== at) continue;
        const marked = plan.combine(marker, scope);
        const joined = marked && plan.combine(group, marked);
        const members = joined?.synsem.cont.utterance?.members;
        if (!joined || !members || members.length !== i + 2 ||
            !members.every(member => member.choice && member.choice.groupId === members[0].choice?.groupId) ||
            !ownsTime(scope, members[members.length - 1].synsem)) continue;
        if (selected && !equalStructuredValues(selected.synsem, joined.synsem)) return;
        if (!selected || joined.score > selected.score) { selected = joined; selectedTime = scope; }
      }
      if (!selected || !selectedTime) return;
      group = selected;
      times.push(selectedTime);
    }
    return { sign: group, times };
  }

  // A complete registered predicate remains a separate native reading.
  // Test it against both targets the phase can expose. A declined probe
  // is meaningful only after the actual recipients have been witnessed.
  interface ConditionCompetition { admissible: boolean; terminal: boolean; whole: boolean }
  interface PhaseRecipients { prefixes: HpsgSign[]; whole?: HpsgSign }
  const phaseRecipients = new Map<PhaseExtent, PhaseRecipients>();
  function conditionProbe(rule: Production, left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
    return partners(rule).combine(left, right);
  }

  function coordinatedPhaseOperand(part: PhaseExtent, transition: HpsgSign | undefined,
    prior?: HpsgSign, incoming?: HpsgSign, observe?: ConditionCompetition, recipients?: PhaseRecipients): HpsgSign | undefined {
    if (!utterance || !adjacent || !part.amounts || part.routes.length || part.sites.length) return;
    const amounts = part.amounts;
    const terminal = !transition;
    const terminates = (sign: HpsgSign) => sign.span.end === part.end || terminal &&
      starts[sign.span.end]?.some(({ sign: dot }) => dot?.span.end === part.end && terminalDelimiter(dot));
    // An authored PRN adjunct may be inside the selected Time scope,
    // not before or after the terminal Course. The same native
    // constructor must bind it and the following Time at their sources
    // before the ordinary whole-phase ownership proof can succeed.
    const authored = part.need, prn = authored?.synsem.valence.prn;
    const interposed = authored && amounts.length === 1 && prn?.enabled &&
      !authored.synsem.valence.instructionCondition && part.timings.some(time =>
        time.span.start === authored.span.end && signedLocalSchedule(time)) &&
      part.bounds.some(bound => authored.span.end < bound.span.start && terminates(bound)) ? authored : undefined;
    const need = interposed ? undefined : authored;
    // A signed sequence relation can end the donor's last timed
    // position even if the start date of the following phase is open.
    // Only the phase join consumes that relation.
    const boundary = !part.bounds.length && !need && !part.terminalGuard && transition?.span.start === part.end ? transition : undefined;
    const conditionOnly = need && terminates(need) &&
      (observe && !need.synsem.valence.instructionCondition?.prnReading || !part.bounds.length && amounts.length === 1)
      ? need : undefined;
    const completedBounds = part.terminalGuard ? [part.terminalGuard] : conditionOnly ? [conditionOnly] : part.bounds.filter(bound => !need ? terminates(bound) :
      need.span.end === bound.span.start && terminates(bound) ||
      bound.span.end === need.span.start && terminates(need));
    const preferSame = (prior: HpsgSign | undefined, actual: HpsgSign): HpsgSign | undefined => {
      if (prior && (prior.span.end !== actual.span.end || !equalStructuredValues(prior.synsem, actual.synsem))) return;
      return prior && prior.score >= actual.score ? prior : actual;
    };
    let local: HpsgSign | undefined, connector = incoming;
    let lastPosition: { prefix: HpsgSign; link: HpsgSign; recipient: HpsgSign } | undefined;
    // An inherited Action selects positions in source order. Discharge
    // the open link at the Amount edge, then let its utterance select
    // the local Time and Course before attaching to its antecedent.
    const linked = !!prior || !!transition && !need && !part.alternatives && inherited.has(transition);
    let locallyBound = false, hasCompositePosition = false;
    const compositeTime = (sign: HpsgSign): boolean =>
      (sign.synsem.head.schedule?.timeOfDay?.length ?? 0) + (sign.synsem.head.schedule?.when?.length ?? 0) > 1;
    const schedules = new Set(part.timings), selectedTimes: (readonly HpsgSign[])[] = [];
    // Both Amounts and alternative markers arrive in source order. A subsequent
    // Amount cannot select an alternative inside an earlier position.
    const alternatives = part.alternatives;
    let firstLink = 0;
    for (let i = 0; i < amounts.length; i++) {
      const amount = amounts[i], next = amounts[i + 1];
      const measured = i || !part.method ? amount : registeredNativeDaughter(adjacent, context, part.method, amount);
      let open: HpsgSign | undefined;
      if (!measured) return;
      if (!i && recipients) {
        if (part.method) recipients.prefixes.push(part.method);
        recipients.prefixes.push(measured);
      }
      let selected: HpsgSign | undefined, selectedConnector: HpsgSign | undefined, selectedScope: readonly HpsgSign[] | undefined;
      // The normal temporal production applies to the full local
      // Time list. Its end is an actual signed connector or course,
      // never a guessed punctuation split or an unrelated Amount.
      while (alternatives && firstLink < alternatives.length &&
          alternatives[firstLink].span.start < measured.span.end) firstLink++;
      const exits = next ? part.positionMarkers?.get(next.span.start) ?? [] :
        boundary ? [boundary] : completedBounds;
      const ends = new Map<number, { row: { sign: HpsgSign }[]; seen?: Set<HpsgSign> }>();
      for (const exit of exits) {
        const end = !next && need?.span.end === exit.span.start ? need.span.start : exit.span.start;
        const group = ends.get(end);
        if (!group) { ends.set(end, { row: [{ sign: exit }] }); continue; }
        if (group.row[0].sign === exit) continue;
        if (group.seen?.has(exit)) continue;
        (group.seen ??= new Set()).add(exit);
        group.row.push({ sign: exit });
      }
      const attach = partners(adjacent), coordinate = partners(utterance);
      const times = sharedDaughterViews(part.markedTimes?.get(measured.span.end) ?? [],
        [attach.left, attach.right, coordinate.right, partners(EVENT_CONSTITUENT_PHRASE_RULE).left]);
      const candidates = timeCandidates(times, alternatives, interposed);
      const positions = (end: number): readonly HpsgSign[] => {
        const lexical = candidates(end);
        if (part.alternatives?.length) return lexical;
        const bound = buildLocalEventProductAt(measured.span.end, end);
        // Competing sources still go through the same native admission
        // and semantic agreement check for the entire measured member.
        if (bound) {
          for (const candidate of lexical) if (candidate === bound) return lexical;
          lexical.push(bound);
        }
        return lexical;
      };
      for (const [end, { row }] of ends) for (const time of positions(end)) {
        const choices: HpsgSign[] = [];
        if (alternatives) for (let j = firstLink; j < alternatives.length; j++) {
          const marker = alternatives[j];
          if (marker.span.start >= end) break;
          if (marker.span.start >= time.span.end && marker.span.end < end) choices.push(marker);
        }
        let edge = choices[0]?.span.start ?? end;
        let scope = extendLocalSchedule(adjacent, schedules, time, edge, interposed);
        if (!scope) return;
        if (scope.span.end !== edge && interposed && choices.length) {
          let widened: HpsgSign | undefined;
          for (const { sign: mark } of starts[scope.span.end] ?? []) {
            if (!mark || mark.synsem.cont.coordinationMarker?.coordination !== "conjunction" ||
                mark.synsem.cont.coordinationMarker.implicit || mark.span.end >= edge) continue;
            const group = closedEventHeadList(mark.span.end, end, choices);
            const signed = group && attach.combine(scope, mark);
            const complete = signed && group && attach.combine(signed, group);
            if (!complete?.synsem.head.schedule?.eventAlternatives?.length) continue;
            if (widened && (!equalStructuredValues(widened.synsem, complete.synsem) ||
                !sameTimePorts(adjacent, widened, complete))) return;
            if (!widened || widened.score < complete.score) widened = complete;
          }
          if (widened) {
            scope = widened;
            edge = end;
            choices.length = 0;
          }
        }
        if (scope.span.end !== edge || interposed && !ownsSealedIndication(interposed, scope.synsem)) continue;
        const marker = linked && connector && !defersScheduleAtBoundary(scope, !!connector.synsem.cont.coordinationMarker)
          ? connector : undefined;
        const marked = marker && (open ??= conditionProbe(utterance, marker, measured));
        if (marker && !marked) return;
        const localBound = !next && !boundary && !need && !part.alternatives?.length &&
          (!!marked || !part.method || hasCompositePosition || compositeTime(scope));
        const localChoice = choices.length ? localTimedChoice(measured, scope, choices, schedules, end) : undefined;
        const scopedTimes = localChoice?.times ?? [scope];
        const accept = (joined: HpsgSign | undefined, stop: number, crossing?: HpsgSign): boolean => {
          if (!joined || joined.span.end !== stop || !ownsTime(scope,
              joined.synsem.cont.utterance?.members[0].synsem ?? joined.synsem)) return true;
          if (!i && recipients) recipients.prefixes.push(joined);
          const admitted = preferSame(selected, joined);
          if (!admitted || selectedConnector && selectedConnector !== crossing) return false;
          if (admitted !== selected) {
            selectedScope = scopedTimes;
            locallyBound = localBound;
          }
          selected = admitted;
          selectedConnector = crossing;
          return true;
        };
        if (!localBound || marked) {
          const joined = choices.length ? localChoice?.sign :
            marked ? conditionProbe(utterance, marked, scope) : conditionProbe(adjacent, measured, scope);
          if (!localBound) {
            if (!accept(joined, end, next ? row[0].sign : undefined)) return;
            // Every different marker in this row would receive the same
            // successful local reading. It still changes the actual
            // outgoing link, so abstain rather than elect a marker.
            if (next && joined && joined.span.end === end &&
                ownsTime(scope, joined.synsem.cont.utterance?.members[0].synsem ?? joined.synsem) &&
                row.length > 1) return;
            continue;
          }
          if (!joined) continue;
          for (const { sign: exit } of coordinate(joined, row))
            if (!accept(coordinate.combine(joined, exit), exit.span.end)) return;
        } else {
          for (const { sign: exit } of attach(scope, row)) {
            const selectedTime = attach.combine(scope, exit);
            const joined = selectedTime && attach.combine(measured, selectedTime);
            if (!accept(joined, exit.span.end)) return;
          }
        }
      }
      if (!selected || !selectedScope) return;
      if (observe && !next && need && selected.span.end === need.span.start) {
        observe.terminal = true;
        if (conditionProbe(adjacent, selected, need) || conditionProbe(utterance, selected, need))
          observe.admissible = true;
      }
      selectedTimes.push(selectedScope);
      if (compositeTime(selectedScope[0])) hasCompositePosition = true;
      if (!local) {
        if (prior && incoming) {
          const tail = selected.synsem.cont.utterance?.pending ? selected : registeredNativeDaughter(utterance, context, incoming, selected);
          local = tail && inheritedPosition(prior, incoming, tail);
        } else local = selected;
        if (!local) return;
      } else {
        if (!connector) return;
        // An inherited position may be folded into its sibling here.
        // Close its source before that operation consumes the two edges.
        if (terminal && !part.method && !next && selected.span.end < part.end) {
          const dot = starts[selected.span.end]?.find(({ sign }) => sign?.span.end === part.end && terminalDelimiter(sign))?.sign;
          if (!dot) return;
          selected = registeredNativeDaughter(utterance, context, selected, dot);
          if (!selected) return;
        }
        if (!next && !observe && (part.terminalGuard?.span.start === selected.span.end ||
            part.openNeed?.typed && need?.synsem.valence.instructionCondition?.prnReading && selected.span.end === need.span.start) &&
            !selected.synsem.cont.utterance &&
            connector.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
            !connector.synsem.cont.coordinationMarker.implicit)
          lastPosition = { prefix: local, link: connector, recipient: selected };
        const tail = selected.synsem.cont.utterance?.pending ? selected : registeredNativeDaughter(utterance, context, connector, selected);
        local = tail && registeredNativeDaughter(utterance, context, local, tail);
        if (!local) return;
      }
      connector = selectedConnector;
    }
    if (!local) return;
    if (recipients) recipients.whole = local;
    if (locallyBound || boundary) {
      const course = local.synsem.cont.utterance;
      if (!course || course.pending || !terminates(local) ||
          !phasePositionsOwned(part, course.members, 0, course.members.length, selectedTimes)) return;
      selectedPhaseTimes.set(part, selectedTimes);
      return local;
    }
    let result: HpsgSign | undefined;
    for (const bound of completedBounds) {
      const before = need?.span.end === bound.span.start;
      const first = before ? need : bound;
      const second = before ? bound : conditionOnly ? undefined : need;
      if (first.span.start !== local.span.end) continue;
      let middle: HpsgSign | undefined;
      if (part.terminalGuard) {
        const expected = first.synsem.valence.instructionCondition?.clinicalCondition;
        if (!expected || !lastPosition) continue;
        const { prefix, link, recipient } = lastPosition;
        let selected = conditionProbe(adjacent, recipient, first);
        const staged = conditionProbe(utterance, recipient, first);
        if (staged) {
          selected = preferSame(selected, staged);
          if (!selected) return;
        }
        const adjunct = selected?.synsem.cont.clinicalAdjunct;
        const authored = first.synsem.valence.instructionCondition;
        if (!selected || !authored || !equalStructuredValues(adjunct?.condition, expected) ||
            !adjunct?.localRanges.some(range => range.start === authored.sourceStart && range.end === authored.sourceEnd))
          continue;
        const marked = conditionProbe(utterance, link, selected);
        middle = marked && conditionProbe(utterance, prefix, marked);
        if (!middle) continue;
        // Probe the whole phase as well as the terminal position.
        // A distinct licensed recipient is not an independent product.
        for (const rule of [adjacent, utterance]) {
          const whole = conditionProbe(rule, local, first);
          if (!whole) continue;
          middle = preferSame(middle, whole);
          if (!middle) return;
        }
      } else {
        middle = observe ? conditionProbe(utterance, local, first) : registeredNativeDaughter(utterance, context, local, first);
        if (!observe && (interposed || conditionOnly === need && need && amounts.length === 1 && !part.bounds.length)) {
          const plain = conditionProbe(adjacent, local, first);
          if (plain) {
            middle = preferSame(middle, plain);
            if (!middle) return;
          }
        }
      }
      let terminalNeed = false;
      // A postposed finding can select the last measured position even
      // when it cannot take the coordination. Attach it to the actual
      // timed recipient before marking, leaving the Course outside.
      if (!middle && lastPosition && before && !conditionProbe(adjacent, local, first)) {
        const { prefix, link, recipient } = lastPosition;
        const indicated = conditionProbe(adjacent, recipient, first);
        if (!indicated || !ownsSealedIndication(first, indicated.synsem)) continue;
        const marked = conditionProbe(utterance, link, indicated);
        middle = marked && conditionProbe(utterance, prefix, marked);
        terminalNeed = true;
      }
      if (observe) {
        observe.whole = true;
        if (middle || conditionProbe(adjacent, local, first)) observe.admissible = true;
      }
      const complete = middle && second ? registeredNativeDaughter(utterance, context, middle, second) : middle;
      const course = complete?.synsem.cont.utterance;
      if (!complete) continue;
      if (!course) {
        if ((!interposed && (!need || conditionOnly !== need || part.bounds.length)) ||
            amounts.length !== 1 || observe || selectedTimes[0]?.length !== 1 || !terminates(complete) ||
            !ownsSealedIndication(interposed ?? need, complete.synsem) || !phaseReading(part, complete.synsem)) continue;
      } else if (course.pending ||
          !phasePositionsOwned(part, course.members, 0, course.members.length, selectedTimes, terminalNeed)) continue;
      result = preferSame(result, complete);
      if (!result) return;
    }
    if (result) selectedPhaseTimes.set(part, selectedTimes);
    return result;
  }

  function joinPhases(operands: HpsgSign[], rule: Production, admit?: HpsgMotherAcceptance) {
    // Each posterior interval needs its actual preceding recurrence before
    // the next interval can bind. These are ordered dependencies, not
    // independently closed operands that permit reassociation.
    let ordered = !!boundedReplacement;
    for (const part of parts) if (part.priorPoint) { ordered = true; break; }
    if (ordered) {
      let current: HpsgSign | undefined = operands[0];
      for (let i = 1; i < operands.length && current; i++) {
        const next = registeredNativeDaughter(rule, context, links[i - 1], operands[i]);
        current = next && registeredNativeDaughter(rule, context, current, next,
          admit && i === operands.length - 1 ? admit : undefined);
      }
      return current;
    }
    return joinIndependentOperands(operands, (left, j, right) => {
      const marked = registeredNativeDaughter(rule, context, links[j - 1], right);
      return marked && registeredNativeDaughter(rule, context, left, marked,
        admit && left.span.start === operands[0].span.start && marked.span.end === context.limit ? admit : undefined);
    });
  }

  function closePhaseProduct(operands: HpsgSign[], rule: Production, finalDelimiter?: HpsgSign,
    admit?: HpsgMotherAcceptance): HpsgSign | undefined {
    const subjects: Pick<HpsgUtteranceMember, "synsem" | "sourceRange" | "choice">[] | undefined =
      openLocalNeeds || parts.some(part => part.terminalGuard) ? [] : undefined;
    if (subjects) for (let i = 0; i < operands.length; i++) {
      const operand = operands[i], local = operand.synsem.cont.utterance;
      if (local) {
        for (const member of local.members) subjects.push(member);
      } else {
        const part = parts[i];
        if (part.amounts?.length !== 1 || !part.need || !ownsSealedIndication(part.need, operand.synsem)) return;
        subjects.push({ synsem: operand.synsem, sourceRange: {
          start: operand.tokens[0].sourceStart, end: operand.tokens[operand.tokens.length - 1].sourceEnd
        } });
      }
    }
    const course = joinPhases(operands, rule, finalDelimiter ? undefined : admit);
    const closed = course && finalDelimiter ? registeredNativeDaughter(rule, context, course, finalDelimiter, admit) : course;
    if (subjects && closed) {
      const actual = closed.synsem.cont.utterance?.members;
      if (!actual || actual.length !== subjects.length) return;
      for (let i = 0; i < actual.length; i++)
        if (actual[i].sourceRange.start !== subjects[i].sourceRange.start ||
            actual[i].sourceRange.end !== subjects[i].sourceRange.end && !(finalDelimiter && i === actual.length - 1 &&
              actual[i].sourceRange.end === context.tokens[finalDelimiter.span.end - 1].sourceEnd) ||
            !equalStructuredValues(actual[i].choice, subjects[i].choice) ||
            !equalStructuredValues(actual[i].synsem.valence.prn, subjects[i].synsem.valence.prn) ||
            !equalStructuredValues(actual[i].synsem.cont.clinicalAdjunct?.condition,
              subjects[i].synsem.cont.clinicalAdjunct?.condition)) return;
    }
    return closed;
  }

  function qualifiedPhaseOperand(part: PhaseExtent, transition: HpsgSign | undefined): HpsgSign | undefined {
    if (!part.openNeed) {
      const observed: PhaseRecipients | undefined = openConditionReceivers.has(part) ? { prefixes: [] } : undefined;
      const result = coordinatedPhaseOperand(part, transition, undefined, undefined, undefined, observed);
      if (result && observed) phaseRecipients.set(part, observed);
      return result;
    }
    let selected: HpsgSign | undefined;
    for (const guard of part.openNeed.readings) {
      if (!guard.synsem.valence.instructionCondition?.prnReading) {
        if (part.openNeed.typed) {
          const consequence = { admissible: false, terminal: false, whole: false };
          coordinatedPhaseOperand({ ...part, need: guard }, transition, undefined, undefined, consequence);
          if (consequence.admissible || !consequence.terminal || !consequence.whole) return;
        }
        continue;
      }
      const observed: PhaseRecipients | undefined = openConditionReceivers.has(part) ? { prefixes: [] } : undefined;
      const local = coordinatedPhaseOperand({ ...part, need: guard }, transition, undefined, undefined, undefined, observed);
      // The local proof checked the exact indication on each selected
      // position, including absence on any unlicensed earlier recipients.
      if (!local) continue;
      if (selected && !equalStructuredValues(selected.synsem, local.synsem)) return;
      if (!selected || selected.score < local.score) {
        selected = local;
        if (observed) phaseRecipients.set(part, observed);
      }
    }
    return selected;
  }

  // A weak separator does not establish independence. Present each
  // condition reading, including one extended by a local Course, to the
  // actual native receivers behind the signed connector before closing it.
  function crossesConditionBoundary(
    ordinary: Production, staged: Production, prior: PhaseExtent, boundary: HpsgSign,
    receivers: PhaseRecipients, complete: HpsgSign
  ): boolean {
    if ((!prior.openNeed && !prior.terminalGuard) || !receivers.whole) return true;
    const rules = [partners(ordinary), partners(staged)];
    const guards: SignedRow = [], courses = new Map<number, SignedRow>();
    const readings = prior.openNeed?.readings ?? (prior.terminalGuard ? [prior.terminalGuard] : []);
    for (const sign of prior.bounds) if (sign.span.end === boundary.span.start) {
      const row = courses.get(sign.span.start);
      if (row) row.push({ sign });
      else courses.set(sign.span.start, [{ sign }]);
    }
    for (const guard of sharedDaughterViews(readings, [rules[0].left, rules[1].left])) {
      if (guard.span.end === boundary.span.start) { guards.push({ sign: guard }); continue; }
      for (const plan of rules) for (const { sign } of plan(guard, courses.get(guard.span.end))) {
        const extended = plan.combine(guard, sign);
        if (extended) guards.push({ sign: extended });
      }
    }
    if (!guards.length) return true;
    const targets: SignedRow = [];
    for (const sign of [...receivers.prefixes, receivers.whole, complete]) {
      if (sign.span.start !== boundary.span.end) return true;
      targets.push({ sign });
    }
    for (const plan of rules) for (const { sign } of plan(boundary, targets)) {
      const marked = plan.combine(boundary, sign);
      if (!marked) continue;
      for (const probe of rules) for (const entry of probe(marked, guards, true))
        if (probe.combine(entry.sign, marked)) return true;
    }
    return false;
  }

  const countedTimes = new Map<PhaseExtent, readonly HpsgSign[]>();
  // Each Event retains its own displacement, even when a trailing
  // count scopes over several positions of the same measured Action.
  // Combine the marked final Event with the count before attaching it.
  function countedPositions(part: PhaseExtent, measured: HpsgSign, allowance: HpsgSign,
    attach: Production, coordinate: Production): HpsgSign | undefined {
    const events = partners(EVENT_CONSTITUENT_PHRASE_RULE);
    const join = partners(coordinate);
    const times: HpsgSign[] = [];
    let group: HpsgSign | undefined, at = measured.span.end;
    while (at < allowance.span.start) {
      let marker: HpsgSign | undefined;
      if (group) {
        for (const { sign } of join.representatives(starts[at], true)) {
          const link = sign.synsem.cont.coordinationMarker;
          if (link?.coordination !== "conjunction" || link.implicit) continue;
          if (marker) return;
          marker = sign;
        }
        if (!marker) return;
        at = marker.span.end;
      }
      let measure: HpsgSign | undefined, time: HpsgSign | undefined;
      for (const { sign } of events.representatives(starts[at], true)) {
        if (sign.synsem.cont.eventSyntax?.kind !== "measure") continue;
        if (measure) return;
        measure = sign;
      }
      const row = starts[measure?.span.end ?? at];
      for (const { sign } of measure ? events(measure, row) : events.representatives(row, false)) {
        const event = sign.synsem.cont.eventSyntax;
        if (event?.kind !== "phrase" || event.selection.representation !== "schedule" ||
            event.selection.daughters.length !== 1 || !event.selection.daughters[0].nominal.event ||
            event.selection.daughters[0].unresolved || sign.span.end > allowance.span.start) continue;
        const value = measure ? events.combine(measure, sign) : sign;
        if (!value) continue;
        if (time) return;
        time = value;
      }
      if (!time?.synsem.head.schedule?.when?.length || !time.synsem.head.schedule.sourceRanges?.length ||
          time.span.end <= at) return;
      times.push(time);
      at = time.span.end;
      if (!group) group = partners(attach).combine(measured, time);
      else {
        let marked = join.combine(marker!, time);
        if (marked && at === allowance.span.start) marked = join.combine(marked, allowance);
        group = marked && join.combine(group, marked);
      }
      if (!group) return;
    }
    // Lexical Event readings and their contained nominal readings
    // arrive in source order. Check coverage once at their own slot.
    if (!group || times.length < 2) return;
    let i = 0;
    for (const time of part.timings) {
      while (i < times.length && times[i].span.end <= time.span.start) i++;
      if (i === times.length || times[i].span.start > time.span.start || !ownsTime(time, times[i].synsem)) return;
    }
    countedTimes.set(part, times);
    return group;
  }

  function closedReplacement(part: PhaseExtent, adjacent: Production, antecedent?: HpsgSign): HpsgSign | undefined {
    const selector = part.replacement, amount = part.amount;
    if (!selector || !amount || selector.span.end !== amount.span.start || part.alternatives ||
        part.indicated || part.exception || part.reference || part.sites.length || part.routes.length) return;
    const plan = partners(adjacent);
    const local = plan.combine(selector, amount);
    if (!local) return;
    const target = selector.synsem.head.schedule?.when;
    const prior = antecedent?.synsem, branches = prior?.head.schedule?.eventAlternatives;
    // The changed Event can own a new Calendar of its own. Prove its
    // selected anchor against the measured predecessor's actual options.
    let selectedEvent = false;
    const binding = prior?.head.dose?.actionBinding;
    if (binding && !binding.preparation && target?.length === 1 && branches &&
        prior.cont.eventSelections?.some(event => event.representation === "schedule" && event.owner &&
          selectedActionOrigin(event.owner) === selectedActionOrigin(binding.administration ?? binding.frame) &&
          event.timing?.schedule.eventAlternatives === branches)) {
      let matches = 0;
      for (const branch of branches) if ((branch.when?.indexOf(target[0]) ?? -1) >= 0) matches++;
      selectedEvent = matches === 1;
    } else if (binding && !binding.preparation && target?.length === 1 && prior?.head.schedule?.when?.length === 1 &&
        prior.head.schedule.when[0] === target[0]) {
      const events = prior.cont.eventSelections, event = events?.length === 1 && events[0];
      selectedEvent = !!event && event.representation === "schedule" && event.daughters.length === 1 &&
        !!event.owner && selectedActionOrigin(event.owner) === selectedActionOrigin(binding.administration ?? binding.frame) &&
        event.timing?.schedule.when?.length === 1 && event.timing.schedule.when[0] === target[0];
    }
    // A final explicit replacement need not author a new Course. It
    // still closes through its original selector+Amount production.
    if (!part.bounds.length && (local.span.end === part.end || starts[local.span.end]?.some(({ sign }) =>
          sign?.span.end === part.end && terminalDelimiter(sign))) &&
        local.consumedTokenIndices.length === local.span.end - part.start &&
        local.synsem.cont.regimenAdjustment === "replace-target" && phaseReading(part, local.synsem)) return local;
    let result: HpsgSign | undefined;
    for (const bound of part.bounds) {
      if (bound.span.end !== part.end && !(closedClockOpening && part === tail && starts[bound.span.end]?.some(({ sign }) =>
          sign?.span.end === part.end && terminalDelimiter(sign)))) continue;
      let time = localEventProduct(part);
      if (!time && target?.length === 1 && local.span.end < bound.span.start) {
        const immediate = sole(starts[local.span.end], sign => {
          const syntax = sign.synsem.cont.eventSyntax;
          return syntax?.kind === "nominal" && syntax.nominal.event?.timing === EventTiming.Immediate;
        });
        const event = immediate && sole(starts[immediate.span.end], sign =>
          sign.span.end === bound.span.start && sign.synsem.cont.eventSyntax?.kind === "phrase");
        const qualified = immediate && event && composeLocalEvent(immediate, event);
        const selected = qualified?.synsem.cont.eventSelections?.[0];
        if (qualified && selected?.daughters.length === 1 && selected.daughters[0].immediateSource &&
            selected.representation === "schedule" && qualified.synsem.head.schedule?.offset === 0 &&
            equalStructuredValues(qualified.synsem.head.schedule?.when, target)) time = qualified;
      }
      // A selected target can carry its own cadence before the finite Course.
      // Only a complete original, contiguous temporal daughter can fill this gap.
      if (!time && (selectedClockChange || selectedEvent) && local.span.end < bound.span.start) {
        if (selectedEvent) time = governedCalendar(adjacent, new Set(part.timings), local.span.end, bound.span.start, true);
        for (const candidate of part.timings) {
          if (candidate.span.start !== local.span.end || candidate.span.end !== bound.span.start ||
              !referenceQualifier(candidate) || !selectedClockChange && !candidate.synsem.head.schedule?.dayOfWeek?.length) continue;
          if (time && !equalStructuredValues(time.synsem, candidate.synsem)) return;
          time = candidate;
        }
      }
      if (time && time.span.end !== bound.span.start || !time && local.span.end !== bound.span.start) continue;
      const timed = time && plan.combine(local, time);
      if (time && (!timed || !ownsTime(time, timed.synsem))) continue;
      const value = plan.combine(timed ?? local, bound);
      if (!value || value.consumedTokenIndices.length !== bound.span.end - part.start ||
          value.synsem.cont.regimenAdjustment !== "replace-target" || !phaseReading(part, value.synsem)) continue;
      if (result && !equalStructuredValues(result.synsem, value.synsem)) return;
      if (!result || result.score < value.score) result = value;
    }
    return result;
  }
  function signedPointProduct(admit: HpsgMotherAcceptance): HpsgSign | undefined {
    if (!utterance || !adjacent ||
        !pointOnly && !multi && !boundTailReference && !boundedReplacement && !localNeed && !boundedHeadless) return;
    const operands: HpsgSign[] = [];
    let finalDelimiter: HpsgSign | undefined;
    let waitingForMethod = false;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === 0 && opening && closedClockOpening) {
        let group: HpsgSign | undefined;
        for (let j = 0; j < opening.positions.length; j++) {
          const position = opening.positions[j];
          const member = measuredPhaseDomains({ ...context, limit: position.end }, starts, utterance, adjacent, position.start)?.product;
          if (!member || member.synsem.cont.utterance || !phaseReading(position, member.synsem)) return;
          if (!group) group = member;
          else {
            const marked = registeredNativeDaughter(utterance, context, opening.markers[j - 1], member);
            group = marked && registeredNativeDaughter(utterance, context, group, marked);
            if (!group) return;
          }
        }
        if (!group) return;
        operands.push(group);
        continue;
      }
      if (part.amounts) {
        const member = part.method ? qualifiedPhaseOperand(part, links[i]) :
          coordinatedPhaseOperand(part, links[i], operands[i - 1], links[i - 1]);
        if (!member) return;
        const boundary = links[i - 1];
        if (boundary && openConditionReceivers.has(part)) {
          const receivers = phaseRecipients.get(part);
          if (!receivers?.prefixes.length || !receivers.whole ||
              crossesConditionBoundary(adjacent, utterance, parts[i - 1], boundary, receivers, member)) return;
        }
        if (member.span.end !== part.end) {
          finalDelimiter = starts[member.span.end]?.find(({ sign }) =>
            sign?.span.end === part.end && terminalDelimiter(sign))?.sign;
          if (!finalDelimiter) return;
        } else finalDelimiter = undefined;
        operands.push(member);
        continue;
      }
      if (part.cadenceChange) { operands.push(part.cadenceChange); continue; }
      if (part.replacement) {
        const change = part === tail && finalEventChange ? finalEventChange : closedReplacement(part, adjacent, operands[i - 1]);
        if (!change) return;
        operands.push(change);
        finalDelimiter = change.span.end === part.end ? undefined : starts[change.span.end]?.find(({ sign }) =>
          sign?.span.end === part.end && terminalDelimiter(sign))?.sign;
        continue;
      }
      const afterBound = boundedHeadless && i === 1;
      if (!part.reference && !afterBound && !closedPointPhase(part, pointOnly && i !== 0)) return;
      const head = part.method;
      let amount = part.amount!;
      if (head && head.span.end < amount.span.start) {
        // The measured daughter can be a product phrase over this very
        // Amount. Use the registered mother, never skip intervening tokens.
        const binding = amount.synsem.head.dose?.actionBinding;
        if (!binding) return;
        let phrase: HpsgSign | undefined;
        for (const { sign } of starts[head.span.end] ?? []) {
          if (sign?.span.end !== amount.span.end) continue;
          const original = sign.synsem.head.dose?.actionBinding;
          if (original?.argument !== binding.argument ||
              selectedActionOrigin(original.frame) !== selectedActionOrigin(binding.frame) ||
              !selectedMeasuredAmountNominal(sign)) continue;
          if (phrase && phrase !== sign) return;
          phrase = sign;
        }
        if (!phrase) return;
        amount = phrase;
      }
      if (head ? head.span.end !== amount.span.start : !pointOnly && !afterBound && (!boundTailReference || !boundReferencePhases[i])) return;
      let measured = head ? registeredNativeDaughter(adjacent, context, head, amount) : amount;
      if (!measured) return;
      if (part.allowance && !part.reference) {
        const grouped = countedPositions(part, measured, part.allowance, adjacent, utterance);
        if (!grouped || grouped.span.end !== part.end) return;
        operands.push(grouped);
        continue;
      }
      if (part.onset && (part.priorPoint || !civilInterval(part.onset))) {
        const located = partners(adjacent).combine(part.onset, measured);
        if (!located || !phaseReading(part, located.synsem)) return;
        if (located.span.end !== part.end) {
          finalDelimiter = i === parts.length - 1 ? starts[located.span.end]?.find(({ sign }) =>
            sign?.span.end === part.end && terminalDelimiter(sign))?.sign : undefined;
          if (!finalDelimiter) return;
        }
        operands.push(located);
        continue;
      }
      if (part.routes.length) {
        let routeBound: HpsgSign | undefined;
        const plan = partners(adjacent);
        for (const { sign: route } of plan(measured, part.routes.map(sign => ({ sign })))) {
          if (route.span.start !== measured.span.end) continue;
          const candidate = plan.combine(measured, route);
          if (!candidate) continue;
          if (routeBound && !equalStructuredValues(routeBound.synsem, candidate.synsem)) return;
          if (!routeBound || candidate.score > routeBound.score) routeBound = candidate;
        }
        if (!routeBound) return;
        measured = routeBound;
      }
      const calendarClock = part === tail && datedClockSource ? laterClock : undefined;
      const ownDateClock = calendarClock || !part.reference && datedRuntimeClock(part);
      if (ownDateClock) {
        const [first, second] = ownDateClock;
        const local = registeredNativeDaughter(adjacent, context, measured, first);
        const dated = local && registeredNativeDaughter(adjacent, context, local, second);
        if (!dated || !ownsTime(first, dated.synsem) || !ownsTime(second, dated.synsem) ||
            (calendarClock ? !equalStructuredValues(first.synsem.head.schedule?.calendarEvents, dated.synsem.head.schedule?.calendarEvents) :
              !dated.synsem.valence.temporal?.singleDayOnset) || !phaseReading(part, dated.synsem)) return;
        finalDelimiter = dated.span.end === part.end ? undefined : starts[dated.span.end]?.find(({ sign }) =>
          sign?.span.end === part.end && terminalDelimiter(sign))?.sign;
        if (dated.span.end !== part.end && !finalDelimiter) return;
        operands.push(dated);
        continue;
      }
      if (part.reference) {
        const time = part.reference;
        const refOrigin = referenceOrigins[i], refBound = referenceBounds[i];
        if (boundTailReference && boundReferencePhases[i] && refOrigin) {
          const located = registeredNativeDaughter(adjacent, context, measured, refOrigin);
          if (!located || !ownsTime(refOrigin, located.synsem) ||
              located.synsem.head.schedule?.phaseStartReference !== "treatment-day-start") return;
          measured = located;
        }
        let referring: HpsgSign | undefined = measured;
        const indicated = indicationAfterResolvedException(part, refBound);
        const allowed = new Set(part.timings);
        const plan = partners(adjacent);
        let calendarEnd = 0;
        const weekdayMarker = replacementWeekdayReference && part === tail ? part.weekdayChoice : undefined;
        // The left Calendar cannot look past its overt alternative.
        const choiceStart = weekdayMarker?.span.start ?? part.end;
        let selectedWeekdayChoice: HpsgSign | undefined;
        for (const qualifier of part.timings)
          if (qualifier.span.end <= choiceStart && calendarPosition(qualifier))
            calendarEnd = Math.max(calendarEnd, qualifier.span.end);
        while (referring.span.end < part.end) {
          const at = referring.span.end;
          const offer = (right: HpsgSign) => {
            if (right.span.start !== at || right.span.end <= at || right.span.end > part.end) return;
            const selected = plan.combine(referring!, right);
            return selected?.span.end === right.span.end && ownsTime(right, selected.synsem) ? selected : undefined;
          };
          if (at === time.span.start) referring = offer(time);
          else if (refBound?.span.start === at) referring = offer(refBound);
          else if (weekdayMarker?.span.start === at) {
            const join = partners(utterance);
            let selected: HpsgSign | undefined;
            for (const { sign: right } of join(weekdayMarker, starts[weekdayMarker.span.end])) {
              if (!allowed.has(right) || right.span.end !== part.end ||
                  right.synsem.head.schedule?.dayOfWeek?.length !== 1) continue;
              const marked = join.combine(weekdayMarker, right);
              const candidate = marked && join.combine(referring, marked);
              const members = candidate?.synsem.cont.utterance?.members;
              if (!candidate || members?.length !== 2 || !members[0].choice ||
                  members[0].choice.groupId !== members[1].choice?.groupId ||
                  !ownsTime(right, members[1].synsem) ||
                  !members.every(member => phaseReading(part, member.synsem, undefined, false, members, false, false, time)))
                continue;
              if (selected && !equalStructuredValues(selected.synsem, candidate.synsem)) return;
              if (!selected || selected.score < candidate.score) selected = candidate;
            }
            selectedWeekdayChoice = referring = selected;
          } else if (indicated?.span.start === at) {
            const selected = plan.combine(referring, indicated);
            if (!selected || selected.span.end !== indicated.span.end ||
                !ownsSealedIndication(indicated, selected.synsem)) return;
            referring = selected;
          } else if (part.exception?.span.start === at) {
            const actual = part.exception, evidence = actual.synsem.cont.clinicalAdjunct!.evidence[0];
            const selected = plan.combine(referring, actual);
            if (selected?.span.end !== actual.span.end) return;
            let retained = false;
            for (const premise of selected.synsem.cont.clinicalAdjunct?.evidence ?? [])
              if (premise === evidence) { retained = true; break; }
            if (!retained) return;
            referring = selected;
          } else {
            const row = starts[at];
            let selected: HpsgSign | undefined;
            for (const { sign: right } of plan(referring, row)) {
              // A source-only temporal adjunct may close a reference on
              // its already explicit transition. It contributes no new
              // schedule, but its original daughter is needed at the join.
              const relation = links[i - 1]?.synsem.cont.instructionRelationMarkers?.[0];
              const restated = at === time.span.end && part === tail && relation && !relation.implicit &&
                sourceOnlyTime(right) && (right.span.end === part.end || starts[right.span.end]?.some(e =>
                  e.sign?.span.end === part.end && terminalDelimiter(e.sign)));
              if (!restated && (!allowed.has(right) || !referenceQualifier(right))) continue;
              const candidate = offer(right);
              if (!candidate) continue;
              if (selected && (selected.span.end !== candidate.span.end ||
                  !equalStructuredValues(selected.synsem, candidate.synsem))) return;
              selected ??= candidate;
            }
            if (!selected && calendarEnd > at && row?.some(({ sign }) => isCalendarGovernor(sign?.synsem.cont.eventSyntax))) {
              const calendar = governedCalendar(adjacent, allowed, at, calendarEnd);
              if (calendar) selected = offer(calendar);
            }
            if (!selected && row?.some(({ sign }) => sign?.span.end === part.end && terminalDelimiter(sign))) break;
            referring = selected;
          }
          if (!referring) return;
        }
        // This local daughter must still owe its original reference
        // while the exception waits for the selected preceding positions.
        if (!referring || (referring !== selectedWeekdayChoice &&
            !phaseReading(part, referring.synsem, undefined, false, undefined, false, false, time))) return;
        finalDelimiter = referring.span.end === part.end ? undefined : starts[referring.span.end]?.find(({ sign }) =>
          sign?.span.end === part.end && terminalDelimiter(sign))?.sign;
        if (referring.span.end !== part.end && !finalDelimiter) return;
        operands.push(referring);
        continue;
      }
      const schedules = new Set(part.timings), bounds = new Set(part.bounds);
      // The calendar selector has its own right edge. A following Course
      // or terminal mark cannot be another daughter of its governor.
      let calendarStop = 0;
      for (const time of schedules) if (calendarPosition(time))
        calendarStop = Math.max(calendarStop, time.span.end);
      let member = measured, sawSchedule = false;
      const local = localEventProduct(part);
      // Distinct offsets use the registered Utterance receiver: a single
      // scalar schedule cannot assign both quantities to their own positions.
      if (!local && i === 0 && parts[1]?.replacement && !part.alternatives && !part.sites.length &&
          !part.routes.length && !part.need && !part.allowance && !part.terminalGuard) {
        const bound = part.bounds.find(b => b.span.end === part.end &&
          singleDurationComplement(b.synsem.valence.temporal, "duration")?.relation === AdviceRelation.For);
        if (bound && calendarStop > measured.span.end) {
          const event = sole(starts[calendarStop], sign => {
            const selection = sign.synsem.cont.eventSelections;
            return sign.span.end === bound.span.start && selection?.length === 1 && !selection[0].owner &&
              selection[0].representation === "schedule" && selection[0].daughters.length === 1 &&
              !!selection[0].daughters[0].nominal.event && !selection[0].daughters[0].unresolved;
          });
          const calendar = event && governedCalendar(adjacent, schedules, measured.span.end, calendarStop, true);
          if (calendar) eventCalendars.set(part, calendar);
        }
        const positions = bound && closedEventHeadList(measured.span.end, bound.span.start, undefined);
        if (bound && positions) {
          const group = registeredNativeDaughter(utterance, context, measured, positions);
          const result = group && registeredNativeDaughter(utterance, context, group, bound);
          const members = result?.synsem.cont.utterance?.members, syntax = positions.synsem.cont.eventSyntax;
          if (!result || !members || !measured.synsem.head.dose?.actionBinding ||
              syntax?.kind !== "positions" || members.length !== syntax.modifiers.length ||
              !members.every((m, j) => m.synsem.head.dose?.actionBinding?.argument === measured.synsem.head.dose?.actionBinding?.argument &&
                m.synsem.head.schedule?.offset === syntax.modifiers[j].head.schedule?.offset &&
                equalStructuredValues(m.synsem.head.schedule?.when, syntax.modifiers[j].head.schedule?.when) &&
                ownsTime(bound, m.synsem))) return;
          operands.push(result);
          continue;
        }
      }
      const markers = local?.synsem.head.schedule?.eventAlternatives?.length ? undefined : part.alternatives;
      if (markers?.length) {
        // A source-complete choice can retain its native group rather
        // than re-opening it at each later phase boundary. Use the same
        // alternative production and the actual signed trailing bound.
        const end = (at: number) => at === part.end || i === parts.length - 1 &&
          !!starts[at]?.some(({ sign }) => sign?.span.end === part.end && terminalDelimiter(sign));
        const first = markers[0], attach = partners(adjacent), coordinate = partners(utterance);
        const courses = new Map<number, SignedRow>();
        for (const sign of bounds) if (end(sign.span.end)) {
          const row = courses.get(sign.span.start);
          if (row) row.push({ sign });
          else courses.set(sign.span.start, [{ sign }]);
        }
        let group: HpsgSign | undefined;
        for (const { sign } of attach.representatives(positions(schedules, measured.span.end), false)) {
          if (sign.span.end > first.span.start) continue;
          const local = extendLocalSchedule(adjacent, schedules, sign, first.span.start);
          if (!local) return;
          if (local.span.end !== first.span.start) continue;
          const initial = attach.combine(measured, local);
          if (!initial) continue;
          if (group && !equalStructuredValues(group.synsem, initial.synsem)) return;
          if (!group || initial.score > group.score) group = initial;
        }
        if (!group) return;
        for (let j = 0; j < markers.length; j++) {
          const connector = markers[j], nextMarker = markers[j + 1];
          let selected: HpsgSign | undefined;
          const row = positions(schedules, connector.span.end);
          const candidates = nextMarker ? coordinate.representatives(row, false) : attach.representatives(row, true);
          for (const { sign } of candidates) {
            const position = extendLocalSchedule(adjacent, schedules, sign, nextMarker?.span.start ?? part.end);
            if (!position) return;
            let operand: HpsgSign | undefined;
            if (nextMarker) {
              if (position.span.end !== nextMarker.span.start) continue;
              operand = position;
            } else for (const { sign: limit } of attach(position, courses.get(position.span.end))) {
              const bounded = attach.combine(position, limit);
              if (!bounded?.synsem.head.schedule?.duration) continue;
              if (operand && !equalStructuredValues(operand.synsem, bounded.synsem)) return;
              if (!operand || bounded.score > operand.score) operand = bounded;
            }
            if (!operand) continue;
            const marked = coordinate.combine(connector, operand);
            const joined = marked && coordinate.combine(group, marked);
            const positions = joined?.synsem.cont.utterance?.members;
            if (!joined || !positions || positions.length !== j + 2 ||
                !positions.every(m => m.choice && (nextMarker || m.synsem.head.schedule?.duration))) continue;
            if (selected && !equalStructuredValues(selected.synsem, joined.synsem)) return;
            if (!selected || joined.score > selected.score) selected = joined;
          }
          if (!selected) return;
          group = selected;
        }
        member = group;
        sawSchedule = true;
      }
      while (member.span.end < part.end) {
        if (local && local.span.start === member.span.end) {
          const selected = partners(adjacent).combine(member, local);
          const before = local.synsem.head.schedule, after = selected?.synsem.head.schedule;
          if (!selected || !ownsTime(local, selected.synsem) ||
              !equalStructuredValues(after?.when, before?.when) || after?.offset !== before?.offset ||
              !equalStructuredValues(after?.eventAlternatives, before?.eventAlternatives)) return;
          if (local === coordinatedDisplacement) selectedDisplacement = selected;
          member = selected;
          sawSchedule = true;
          continue;
        }
        let next: HpsgSign | undefined, completeBound = false;
        if (member.span.end < calendarStop) {
          const attached = eventCalendars.get(part);
          const calendar = attached?.span.start === member.span.end && attached.span.end === calendarStop
            ? attached : governedCalendar(adjacent, schedules, member.span.end, calendarStop);
          if (calendar) {
            next = registeredNativeDaughter(adjacent, context, member, calendar);
            if (!next || !ownsTime(calendar, next.synsem) ||
                !equalStructuredValues(next.synsem.head.schedule?.dayOfWeek, calendar.synsem.head.schedule?.dayOfWeek)) return;
          }
        }
        const available: HpsgSign[] = [];
        for (const { sign } of starts[member.span.end] ?? []) {
          if (!sign || sign.span.end > part.end) continue;
          if (i === parts.length - 1 && sign.span.end === part.end && terminalDelimiter(sign)) {
            finalDelimiter = sign;
            continue;
          }
          const bound = bounds.has(sign);
          const calendar = sign.span.end === calendarStop && calendarPosition(sign);
          if (bound ? !sawSchedule : !schedules.has(sign) || !calendar && !signedLocalSchedule(sign)) continue;
          available.push(sign);
        }
        const plan = partners(adjacent), candidates: SignedRow = [];
        for (const sign of sharedDaughterViews(available,
            [plan.right, plan.left, partners(EVENT_CONSTITUENT_PHRASE_RULE).left])) {
          const bound = bounds.has(sign);
          const calendar = sign.span.end === calendarStop && calendarPosition(sign);
          const daughter = bound || calendar ? sign : extendLocalSchedule(adjacent, schedules, sign,
            calendarStop > sign.span.end ? calendarStop : part.end);
          if (!daughter) return;
          candidates.push({ sign: daughter });
        }
        for (const { sign: daughter } of plan(member, candidates)) {
          const bound = bounds.has(daughter);
          const candidate = plan.combine(member, daughter);
          if (!candidate || bound && !candidate.synsem.head.schedule?.duration &&
              !candidate.synsem.head.schedule?.boundsEnd && !candidate.synsem.head.schedule?.boundsStart) continue;
          if (next && (next.span.end !== candidate.span.end || !equalStructuredValues(next.synsem, candidate.synsem))) return;
          if (!next || candidate.score > next.score) { next = candidate; completeBound = bound; }
        }
        if (!next) break;
        member = next;
        finalDelimiter = undefined;
        if (!completeBound) sawSchedule = true;
        if (completeBound) {
          if (i === parts.length - 1 && member.span.end < part.end)
            finalDelimiter = starts[member.span.end]?.find(({ sign }) =>
              sign?.span.end === part.end && terminalDelimiter(sign))?.sign;
          break;
        }
      }
      if (part.modifier) {
        if (member.span.end !== part.modifier.span.start) return;
        const selected = partners(adjacent).combine(member, part.modifier);
        if (!selected) return;
        member = selected;
      }
      if (part.onset) {
        const selected = partners(adjacent).combine(part.onset, member);
        if (!selected || !ownsTime(part.onset, selected.synsem)) return;
        member = selected;
      }
      if (part.prefix) {
        const selected = partners(adjacent).combine(part.prefix, member);
        if (!selected) return;
        member = selected;
      }
      if (!sawSchedule && !(afterBound && !part.timings.length && !member.synsem.head.schedule) ||
          !part.onset && !member.synsem.cont.utterance && !phaseReading(part, member.synsem) ||
          !(member.span.end === part.end || i === parts.length - 1 && finalDelimiter) ||
          member.consumedTokenIndices.length !== member.span.end - part.start) return;
      // A closed choice can keep its Method port open until the
      // enclosing native sequence binds it. Subsequent headless phases
      // in that run cannot pre-select a Method the local member does not
      // yet have. The whole-product verifier checks every actual donor.
      if (head || part.reference) waitingForMethod = false;
      else if (part.alternatives?.length && member.synsem.cont.utterance) waitingForMethod = true;
      if (!head && !part.reference && !member.synsem.cont.utterance && !waitingForMethod && !afterBound) {
        const prior = operands[i - 1], marker = links[i - 1];
        if (!prior || !marker) return;
        const pending = registeredNativeDaughter(utterance, context, marker, member);
        const resolved = pending && inheritedPosition(prior, marker, pending, true);
        if (!resolved || !phaseReading(part, resolved.synsem, prior.synsem)) return;
        member = resolved;
      }
      operands.push(member);
    }
    if (alternativesAt !== undefined) {
      // Close the alternative operands under their own links before
      // the sequence rule can assign any phase or branch membership.
      const first = alternativesAt;
      const group = joinIndependentOperands(operands.splice(first), (left, j, right) => {
        const marked = registeredNativeDaughter(utterance, context, links[first + j - 1], right);
        return marked && registeredNativeDaughter(utterance, context, left, marked);
      });
      if (!group) return;
      operands.push(group);
    }
    const clockMatch = closedClockOpening ? coordinatedClockAdjustment(operands[0], operands[1].synsem) : undefined;
    if (closedClockOpening && clockMatch === undefined) return;
    if (clockMatch === false) {
      // Keep a later previous-time reference with the change that it actually
      // refers to. Only the original registered join may leave that scope unresolved.
      let body: HpsgSign | undefined = operands[1];
      if (operands.length === 3) {
        const marked = registeredNativeDaughter(utterance, context, links[1], operands[2]);
        body = marked && registeredNativeDaughter(utterance, context, body, marked);
      }
      if (body && finalDelimiter) body = registeredNativeDaughter(utterance, context, body, finalDelimiter);
      const marked = body && registeredNativeDaughter(utterance, context, links[0], body);
      return marked && registeredNativeDaughter(utterance, context, operands[0], marked, admit);
    }
    return closePhaseProduct(operands, utterance, finalDelimiter, admit);
  }
  function unambiguousTemporalRoles(part: PhaseExtent): boolean {
    const plan = localSelection ? partners(EVENT_CONSTITUENT_PHRASE_RULE) : undefined;
    function immediate(sign: HpsgSign): boolean {
      const syntax = sign.synsem.cont.eventSyntax;
      return syntax?.kind === "nominal" && syntax.nominal.event?.timing === EventTiming.Immediate;
    }
    for (let at = part.amount!.span.end; at < part.end; at++) {
      for (const { sign } of starts[at] ?? []) {
        const syntax = sign?.synsem.cont.eventSyntax;
        if (!sign || sign.span.end > part.end || !syntax) continue;
        // A coded nominal occupying the same position is still a
        // competing native argument, not a second inferred schedule.
        if (syntax.kind === "phrase" && syntax.selection.representation !== "schedule") {
          for (const { nominal } of syntax.selection.daughters) {
            const argument = nominal.argument;
            if (nominal.temporalActivity || argument?.conceptId || argument?.coding?.code ||
                argument?.codings?.length) return false;
          }
        }
        // An authored immediate occurrence can compete with an adjunct
        // to its neighbor. Ask the actual Event recipient before closure.
        if (!plan || sign.span.end === part.end || !immediate(sign) && syntax.kind !== "phrase") continue;
        for (const { sign: next } of plan(sign, starts[sign.span.end])) {
          if (next.span.end > part.end ||
              !(immediate(sign) ? next.synsem.cont.eventSyntax?.kind === "phrase" : immediate(next))) continue;
          const linked = plan.combine(sign, next)?.synsem.cont.eventSyntax;
          if (linked?.kind === "phrase" && linked.selection.daughters.some(d => d.immediateSource)) return false;
        }
      }
    }
    return true;
  }
  function closedTemporalGroup(part: PhaseExtent): boolean {
    let first = Infinity, end = 0, widest = 0;
    for (const sign of part.timings) {
      const schedule = sign.synsem.head.schedule!;
      if (!schedule.when?.length && !schedule.timeOfDay?.length &&
          !schedule.dayOfWeek?.length && !schedule.dayOfMonth?.length) continue;
      if (sign.span.start < first) { first = sign.span.start; widest = 0; }
      if (sign.span.start === first) widest = Math.max(widest, sign.span.end);
      end = Math.max(end, sign.span.end);
    }
    if (widest === end) return true;
    if (part.method && part.amount?.span.end === first && !part.alternatives &&
        part.timings.every(time => !time.synsem.cont.eventSyntax && !!unboundConjunctiveClockPositions(time.synsem))) {
      let previous: HpsgSign | undefined, at = first;
      for (const time of part.timings) {
        const clock = unboundConjunctiveClockPositions(time.synsem);
        if (clock?.length !== 1) break;
        if (previous && time.span.start < at) {
          // An overt Clock introducer and its inner bare point may
          // name the same value, but not two different original spans.
          const prior = previous.synsem.valence.temporal!.clocks![0];
          if (time.span.end !== at || !equalStructuredValues(clock[0].values, prior.values) ||
              clock[0].arguments!.length !== prior.arguments!.length ||
              !clock[0].arguments!.every((a, i) => equalStructuredValues(a.span, prior.arguments![i].span)))
            return false;
          continue;
        }
        if (time.span.start !== at) break;
        previous = time;
        at = time.span.end;
      }
      if (at === end) return true;
    }
    // Adjacent positional words alone do not prove separate operands:
    // a registered Event may govern all of them. Require its complete
    // original relation before allowing the enclosing recipient to close.
    const local = localEventProduct(part);
    return !!local && local.span.start <= first && end <= local.span.end;
  }
  // An explicit local connective lets the native scalar product prove
  // the selected temporal arguments together. The resulting complete
  // member still has to own every source; one lexical Time shape is not
  // a prerequisite for a valid mixed temporal group.
  const unresolvedReference = single && boundTailReference && tail.amount && !tail.amount.synsem.head.dose?.unit &&
    tail.timings.length === 1 && tail.timings[0] === tail.reference;
  if (single && (!pointOnly && !localNeed && !unresolvedReference || localChoice || counted || parts[0].modifier || parts[0].onset ||
      parts[0].openNeed || parts[0].terminalGuard || !unambiguousTemporalRoles(parts[0]) ||
      !localSelection && !unresolvedReference && !closedTemporalGroup(parts[0]))) return;
  const conflict = dependent ? conflictingTarget(starts, parts, context.limit) : undefined;
  // An explicit Then keeps its original boundary. Continuation Time
  // resolves on the complete ordered links, so it need not copy every
  // intermediate prefix. A replacement or an elliptical head requires
  // its predecessor first. Keep the final shared adjunct's entire left
  // context too. Each marker introduces just one right interval.
  const joins: Set<number>[] = [];
  if (!parallel) {
    const admit = (left: number, split: number, stop: number) => {
      const end = parts[stop - 1].end;
      markedEnd[links[split - 1].span.start] = end;
      (joins[parts[left].start] ??= new Set()).add(end);
      return true;
    };
    let base = 0;
    for (let i = 1; i <= parts.length; i++) {
      if (i < parts.length && !parts[i].replacement && parts[i].method &&
          !(i === parts.length - 1 && tail.reference)) continue;
      // After a dependent step, slot zero represents the proved prefix.
      orderedIntervals(i - base, (a, b, c) => admit(a ? base + a : 0, base + b, base + c));
      if (i < parts.length) admit(0, i, i + 1);
      base = i;
    }
  }
  function ownsNativeLocalNeedPart(part: PhaseExtent, members: readonly HpsgUtteranceMember[]): boolean {
    if (!members.length || members.some(m => m.authored === false || m.allowance ||
        m.synsem.nonlocal?.scopeRequirements?.length || m.synsem.valence.instructionReferences?.length ||
        !m.synsem.head.dose || !m.synsem.head.schedule)) return false;
    const first = members[0].sourceRange.start, last = members[members.length - 1].sourceRange.end;
    if (first !== context.tokens[part.start].sourceStart || last !== context.tokens[part.end - 1].sourceEnd &&
        !(part.end === context.limit && starts[part.end - 1]?.some(({ sign: dot }) =>
          dot?.span.end === part.end && terminalDelimiter(dot)) && last === context.tokens[part.end - 2].sourceEnd)) return false;
    // Use the actual typed Amount owners and Time ranges. Only after
    // these ports are closed may a following explicit phase link observe the result.
    for (const a of part.amounts ?? []) {
      const expected = a.synsem.head.dose;
      if (!members.some(m => m.synsem.head.dose?.value === expected?.value &&
          m.synsem.head.dose?.unit === expected?.unit &&
          a.synsem.valence.temporal?.doseRanges?.every(r =>
            m.synsem.valence.temporal?.doseRanges?.some(other => equalStructuredValues(r, other))))) return false;
    }
    for (const time of part.timings) if (!members.some(m => ownsTime(time, m.synsem))) return false;
    return true;
  }
  const admitsCourseDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean => {
    if (right.type !== "procedure-duration-sign" || courseEnd[right.span.start] !== right.span.end) return true;
    const meaning = nativeSourceMeaning(left);
    return !("procedure" in meaning ? meaning.procedure.head : meaning.head)?.dose?.actionBinding;
  };
  // The existing replacement rule already binds its selected Time slot,
  // new Amount and Course. The antecedent still has to win in its own
  // chart: a lexical daypart alone cannot identify which meal to replace.
  const finalEventChange = utterance && adjacent && !parallel && !multi && parts.length === 2 &&
    parts[0].method && parts[0].amount && (selectedClockChange || parts[0].bounds.length && !parts[0].alternatives?.length &&
    tail.replacement?.synsem.head.schedule?.when?.length === 1) && tail.bounds.length
    ? closedReplacement(tail, adjacent) : undefined;
  const localRecipients = !dependent || !!finalEventChange;
  let local = !!utterance && localRecipients;
  const domain = {
    rankedPartition: !!opening || !!finalEventChange,
    localOperandSpans: finalEventChange ? parts : undefined,
    admitsDaughters: courseEnd.length ? Object.assign(admitsCourseDaughters, { native: admitsCourseDaughters }) : undefined,

    coversArguments: conflict && ((root: HpsgSign) =>
      root.span.start === 0 && root.span.end === conflict.prefix.end && root.consumedTokenIndices.length === root.span.end),
    admits(start: number, end: number): boolean {
      if (conflict && end === conflict.prefix.end && (start === 0 || start === links[conflict.phase - 1].span.start))
        return true;
      // Conjuncts can share a trailing Time. Every right-hand marked prefix
      // and every complete left prefix can still take that actual adjunct.
      if (until[start] !== undefined && end > until[start] || from[end] !== undefined && start < from[end]) return false;
      if (scope[end] && (start === 0 || start === links[links.length - 1]?.span.start)) return true;
      if (parallel) return end <= localEnd[start] || start === 0 || !!markedEnd[start];
      return end <= localEnd[start] || !local && (markedEnd[start] === end || !!joins[start]?.has(end));
    },
    unrestricted(start: number, end: number): boolean {
      if (end > localEnd[start]) return false;
      // A request can span a gap. Every internal daughter of that
      // request must remain available, including both boundary tokens.
      if (dependent) for (let i = start; i < end; i++) {
        if (until[i] !== undefined && until[i] < end || from[i + 1] !== undefined && from[i + 1] > start ||
            i > start && courseEnd[i] !== undefined && courseEnd[i] <= end) return false;
      }
      return true;
    },
    completeProduct: utterance && !parallel && localRecipients && (!multi || openLocalNeeds) ? (inventory: Lexicon,
      uniqueMaximum: (signs: HpsgSign[]) => HpsgSign | undefined,
      rankOperand?: (signs: HpsgSign[], end: number) => HpsgSign | undefined) => {
      local = false;
      const operands: HpsgSign[] = [];
      const fullSources: { sign: HpsgSign; width: number }[] = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i], alternatives: HpsgSign[] = [];
        if (part.replacement && finalEventChange) alternatives.push(finalEventChange);
        const tail = openLocalNeeds && i === parts.length - 1
          ? starts[part.end - 1]?.find(({sign}) => sign?.span.end === part.end && terminalDelimiter(sign))?.sign : undefined;
        for (const { sign } of inventory[part.start] ?? []) {
          if (!sign || sign.consumedTokenIndices.length !== sign.span.end - part.start) continue;
          if (sign.span.end === part.end) alternatives.push(sign);
          else if (tail && sign.span.end === tail.span.start) {
            const complete = registeredNativeDaughter(utterance, context, sign, tail);
            if (complete?.span.end === part.end && complete.consumedTokenIndices.length === part.end - part.start)
              alternatives.push(complete);
          }
        }
        if (!alternatives.length && part.openNeed) {
          const native = qualifiedPhaseOperand(part, links[i]);
          const witness = native && tail && native.span.end === tail.span.start ? registeredNativeDaughter(utterance, context, native, tail) : native;
          if (witness?.span.end === part.end && witness.consumedTokenIndices.length === part.end - part.start)
            alternatives.push(witness);
        }
        // A different phase can supply inherited values but cannot own a
        // missing word here. Rank the full-source tier first when it exists.
        // All tied clinical readings still compete on the native rank.
        let candidates = alternatives, width = 0, selectedFullSource = false;
        if (alternatives.length > 1 && !alternatives.some(sign =>
            sign.synsem.head.dose?.actionBinding?.preparation ||
            sign.synsem.cont.eventSelections?.some(event => event.daughters.some(d => d.nominal.kind === "activity")))) {
          for (const token of alternatives[0].tokens) width += token.sourceEnd - token.sourceStart;
          const full = alternatives.filter(sign => sourceLength(ownedClinicalSourceRanges(sign), sign.tokens) === width);
          if (full.length) { candidates = full; selectedFullSource = full.length < alternatives.length; }
        }
        if (openLocalNeeds && i < links.length)
          candidates = candidates.filter(sign => admitsSequenceCadence(sign, context));
        const member = uniqueMaximum(candidates);
        if (!member && rankOperand && selectedClockChange && i === 0 && finalEventChange && candidates.length) {
          // Two derivations can own the same displaced Event and independent Clock.
          // Rank complete native joins, not isolated left shapes or a guessed tie.
          const ranked: HpsgSign[] = [];
          for (const candidate of candidates) {
            if (!candidate.synsem.head.schedule?.eventAlternatives?.length ||
                !phaseReading(part, candidate.synsem)) return;
            const complete = closePhaseProduct([candidate, finalEventChange], utterance);
            if (!complete || !domain.owns(complete) || selectedFullSource &&
                sourceLength(ownedClinicalSourceRanges(complete), candidate.tokens) !== width) return;
            ranked.push(complete);
          }
          // A different complete reading of the lexical replacement remains
          // exterior competition. Only the original, single selected right can close.
          const right = parts[1];
          for (const { sign } of inventory[right.start] ?? []) if (sign?.span.end === right.end &&
              sign.consumedTokenIndices.length === right.end - right.start &&
              !equalStructuredValues(sign.synsem, finalEventChange.synsem)) return;
          return rankOperand(ranked, context.limit);
        }
        if (!member || part.replacement && finalEventChange && !equalStructuredValues(member.synsem, finalEventChange.synsem) ||
            (openLocalNeeds ? !member.synsem.cont.utterance ||
            !ownsNativeLocalNeedPart(part, member.synsem.cont.utterance.members) : !phaseReading(part, member.synsem))) return;
        if (selectedFullSource) fullSources.push({ sign: member, width });
        operands.push(member);
      }
      const course = closePhaseProduct(operands, utterance);
      if (course && fullSources.length) {
        const ranges = ownedClinicalSourceRanges(course);
        if (!fullSources.every(({ sign, width }) => sourceLength(ranges, sign.tokens) === width)) return;
      }
      return course;
    } : undefined,
    owns(root: Pick<HpsgSign, "span" | "synsem">): boolean {
      if (single) {
        if (root.span.start !== scopeStart || root.span.end !== context.limit) return false;
        const course = root.synsem.cont.utterance, part = parts[0];
        if (course && (course.pending || course.links.length || course.adjuncts?.length || course.members.length !== 1)) return false;
        const recipient = course?.members[0].synsem ?? root.synsem;
        if (unresolvedReference && (recipient.head.schedule?.timingReference !== "previous" ||
            recipient.head.dose?.actionBinding?.argument !== part.amount?.synsem.head.dose?.actionBinding?.argument)) return false;
        return phaseReading(part, recipient) && (!localNeed || ownsSealedIndication(localNeed, recipient));
      }
      const course = root.synsem.cont.utterance;
      if (!course || course.pending) return false;
      if (closedClockOpening && opening && !course.adjuncts?.length) {
        const n = opening.positions.length, successor = !!laterClock;
        const lastToken = (successor ? parts[1].end : context.limit) - 1;
        const noteStart = context.tokens[links[0].span.start].sourceStart, noteEnd = context.tokens[lastToken].sourceEnd;
        const dot = !successor && starts[lastToken]?.some(({ sign }) => sign?.span.end === context.limit && terminalDelimiter(sign));
        const bodyEnd = dot && context.tokens[lastToken - 1]?.sourceEnd;
        const note = course.members[n - 1]?.synsem.cont.clinicalAdjunct;
        const later = course.members[n], edge = course.links[n - 1];
        if (course.members.length === n + Number(successor) &&
            course.links.length === opening.markers.length + Number(successor) &&
            root.span.start === scopeStart && root.span.end === context.limit && note?.unresolved &&
            note.evidence.some(e => e.rule === "hpsg.cx.regimen.unresolved-position" &&
              e.ranges.length === 1 && e.ranges[0].start === noteStart && (e.ranges[0].end === noteEnd || e.ranges[0].end === bodyEnd)) &&
            opening.positions.every((position, i) => {
              const m = course.members[i];
              return !m.phase && m.authored !== false && !m.choice && !m.allowance &&
                m.sourceRange.start === context.tokens[position.start].sourceStart && phaseReading(position, m.synsem);
            }) && opening.markers.every((marker, i) => {
              const l = course.links[i];
              return l.from === i && l.to === i + 1 && l.kind === "coordination" && !l.implicit &&
                equalStructuredValues(l.sourceRange, marker.synsem.cont.coordinationMarker?.sourceRange);
            }) && (!laterClock || later.phase === 1 && !later.choice && !later.allowance && later.authored !== false &&
              later.sourceRange.start === context.tokens[tail.start].sourceStart && phaseReading(tail, later.synsem) &&
              (datedClockSource ? ownsTime(datedClockSource, later.synsem) && equalStructuredValues(datedClockSource.synsem.head.schedule?.calendarEvents,
                later.synsem.head.schedule?.calendarEvents) : !!later.synsem.head.schedule?.unresolvedPhaseStart &&
                  equalStructuredValues(later.synsem.head.schedule.unresolvedPhaseStart, edge.sourceRange) &&
                  !datedEdge && laterClock.every(time => ownsTime(time, later.synsem))) && edge.from === n - 1 && edge.to === n &&
              edge.phaseBoundary && (datedEdge ? edge.kind === "independent" && edge.implicit : edge.kind === "sequence" && !edge.implicit) && !edge.condition &&
              equalStructuredValues(edge.sourceRange, links[1].synsem.cont.instructionRelationMarkers?.[0].sourceRange))) return true;
      }
      if (openLocalNeeds) {
        let at = 0, edge = 0;
        for (let i = 0; i < parts.length; i++) {
          const begin = at;
          while (at < course.members.length && course.members[at].phase === i) at++;
          if (!ownsNativeLocalNeedPart(parts[i], course.members.slice(begin, at))) return false;
        }
        for (const link of course.links) {
          const a = course.members[link.from].phase, b = course.members[link.to].phase;
          if (a === b) continue;
          if (a !== edge || b !== edge + 1 || link.kind !== "sequence" || !link.phaseBoundary ||
              link.condition || link.recipientDomain || !equalStructuredValues(link.sourceRange,
                links[edge].synsem.cont.instructionRelationMarkers![0].sourceRange)) return false;
          edge++;
        }
        return at === course.members.length && edge === links.length;
      }

      for (const adjunct of course.adjuncts ?? []) {
        const { from, to, synsem, sourceRange } = adjunct;
        const ranges = synsem.head.schedule?.sourceRanges;
        if (!tail.reference || adjunct.alternativeGroup || from > to || to !== course.members.length - 1 ||
            course.members[from]?.phase !== links.length || course.members[to]?.phase !== links.length ||
            sourceRange.start < context.tokens[tail.start].sourceStart ||
            sourceRange.end > context.tokens[tail.end - 1].sourceEnd || !ranges?.length) return false;
        // An open adjunct boundary cannot stand in for a selected Time.
        // Require every recipient to already own this entire argument.
        for (let i = from; i <= to; i++) {
          const selected = course.members[i].synsem.head.schedule?.sourceRanges;
          if (!selected || !ranges.every(r => selected.some(a => a.start <= r.start && a.end >= r.end))) return false;
        }
      }
      if (multi) {
        let first = 0, edge = 0;
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i], start = first;
          while (first < course.members.length && course.members[first].phase === i) first++;
          if (first === start || course.members[start].sourceRange.start !== context.tokens[part.start].sourceStart)
            return false;
          // A local Time may already have folded equal Amounts into
          // timed daughters. The resulting administration itself must
          // inherit the exact preceding Method, never a lookalike verb.
          if (part.amounts && !part.method) {
            const method = course.members[start - 1]?.synsem.head.method;
            if (!method) return false;
            for (let j = start; j < first; j++) {
              const member = course.members[j];
              // A fold unifies both heads. Check the actual donor on
              // every original position as well as the unified value.
              if (member.daughters?.length) {
                if (!equalStructuredValues(member.synsem.head.method, method) ||
                    member.daughters.some(d => d.synsem.head.method !== method)) return false;
              } else if (member.synsem.head.method !== method) return false;
            }
          }
          if (part.amounts ? !phasePositionsOwned(part, course.members, start, first, selectedPhaseTimes.get(part))
            : first !== start + 1 || !phaseReading(part, course.members[start].synsem)) return false;
        }
        if (first !== course.members.length) return false;
        for (const link of course.links) {
          const left = course.members[link.from], right = course.members[link.to];
          if (link.condition || link.recipientDomain || !left || !right) return false;
          if (left.phase === right.phase && !link.phaseBoundary) {
            if (link.kind === "coordination") continue;
            if (link.kind === "alternative" && left.choice?.groupId &&
                left.choice.groupId === right.choice?.groupId &&
                parts[left.phase].alternatives?.some(marker =>
                  equalStructuredValues(marker.synsem.cont.coordinationMarker?.sourceRange, link.sourceRange))) continue;
          }
          if (link.kind !== "sequence" || !link.phaseBoundary || left.phase !== edge || right.phase !== edge + 1 ||
              !equalStructuredValues(link.sourceRange, links[edge]?.synsem.cont.instructionRelationMarkers![0].sourceRange))
            return false;
          edge++;
        }
        return edge === links.length;
      }
      if (dependent || localChoice || counted) {
        const partial = conflict && root.span.end === conflict.prefix.end ? conflict : undefined;
        // The grammar can project one signed phase to several positions
        // and retain earlier administrations at a targeted change. Only
        // authored positions introduce a new source obligation.
        let last = -1;
        const members = course.members;
        for (let pos = 0; pos < members.length;) {
          const member = members[pos++];
          const i = member.phase, part = partial?.phase === i ? partial.prefix : parts[i];
          if (!part) return false;
          if (!i && opening) {
            if (pos !== 1) return false;
            for (let j = 0; j < opening.positions.length; j++) {
              const position = opening.positions[j], actual = members[j];
              if (!actual || actual.phase || actual.authored === false || actual.choice || actual.allowance ||
                  actual.sourceRange.start !== context.tokens[position.start].sourceStart ||
                  actual.sourceRange.end !== context.tokens[position.end - 1].sourceEnd ||
                  !phaseReading(position, actual.synsem)) return false;
            }
            pos = opening.positions.length;
            last = i;
            continue;
          }
          if (member.authored === false) {
            if (!part.replacement) return false;
            continue;
          }
          if (i < last || i > last + 1 || member.sourceRange.start !== context.tokens[part.start].sourceStart) return false;
          // Coordinated positions share the actual signed Amount. Each
          // position still owns its distinct Time and the common bound.
          const first = pos - 1;
          const referenceAllowance = part.reference && part.allowance && member.allowance?.sameAdministration
            ? member.allowance : undefined;
          if (referenceAllowance) {
            while (pos < members.length && members[pos].phase === i && members[pos].authored !== false &&
                members[pos].allowance?.groupId === referenceAllowance.groupId) pos++;
          } else if (member.administrationGroup) {
            while (pos < members.length && members[pos].phase === i &&
                members[pos].authored !== false && members[pos].administrationGroup === member.administrationGroup) pos++;
          }
          // A weekday choice completes inside this phase. Each branch
          // keeps its own Calendar and the same measured Action.
          if (part.weekdayChoice || localChoice && part.alternatives?.length && member.choice) {
            const binding = member.synsem.head.dose?.actionBinding;
            const method = !binding && !part.method && i > 0 && part.alternatives?.length && part.amount &&
              !part.amount.synsem.head.dose?.actionBinding && pointOnly
              ? members[first - 1]?.synsem.head.method : undefined;
            if (!member.choice || (!binding?.argument &&
                (!method || member.synsem.head.method !== method))) return false;
            while (pos < members.length && members[pos].phase === i) {
              const peer = members[pos++], selected = peer.synsem.head.dose?.actionBinding;
              if (peer.authored === false || peer.choice?.groupId !== member.choice.groupId ||
                  (binding ? selected?.argument !== binding.argument ||
                    selectedActionOrigin(selected.frame) !== selectedActionOrigin(binding.frame)
                    : selected || peer.synsem.head.method !== method)) return false;
            }
          }
          if (localChoice && pointOnly && i > 0 && !part.method && !part.reference) {
            const prior = members[first - 1], method = prior?.synsem.head.method;
            const unit = part.amount?.synsem.head.dose?.unit;
            // The existing native link can only certify omission here
            // when both sides select the same registered presentation.
            // A change of unit is not evidence for borrowing the Method.
            if (!prior || !method || !unit || prior.synsem.head.dose?.unit !== unit) return false;
            for (let j = first - 2; j >= 0 && members[j].phase === prior.phase; j--)
              if (members[j].synsem.head.method !== method || members[j].synsem.head.dose?.unit !== unit) return false;
            for (let j = first; j < pos; j++)
              if (members[j].synsem.head.method !== method) return false;
          }
          const end = members[pos - 1].sourceRange.end;
          if (end !== context.tokens[part.end - 1].sourceEnd && !(part.end === context.limit && part.end > part.start + 1 &&
              end === context.tokens[part.end - 2].sourceEnd && starts[part.end - 1]?.some(({ sign }) =>
                sign && sign.span.end === part.end && terminalDelimiter(sign)))) return false;
          const group = pos > first + 1 ? members.slice(first, pos) : undefined;
          const times = countedTimes.get(part);
          if (part.allowance && !part.reference) {
            const expected = part.allowance.synsem.head.schedule!, binding = part.amount?.synsem.head.dose?.actionBinding;
            const localCount = selectedClockChange && i === 0 && !group && !member.choice &&
              !member.administrationGroup && member.synsem.head.dose?.actionBinding?.argument === binding?.argument &&
              !!binding && member.synsem.head.schedule?.count === expected.count &&
              member.synsem.head.schedule?.countMax === expected.countMax && ownsTime(part.allowance, member.synsem);
            if (!localCount && (!group || times?.length !== group.length || !binding || !member.administrationGroup ||
                !group.some(m => ownsTime(part.allowance!, m.synsem)) ||
                !group.every(m => m.allowance?.sameAdministration && m.allowance.groupId === member.administrationGroup &&
                  m.allowance.count === expected.count && m.allowance.countMax === expected.countMax &&
                  m.synsem.head.dose?.actionBinding?.argument === binding.argument))) return false;
          }
          const groupedAlternative = localChoice && !!group?.every(m => m.choice);
          let sharedReferenceAllowance = false;
          if (referenceAllowance && group && part.allowance) {
            const source = part.allowance, bound = source.synsem.head.schedule!;
            const selected = member.synsem.head.dose?.actionBinding;
            // One authored bound is shared by the actual projections of
            // this Action, not reintroduced on each inherited Time.
            if (!selected || selected.argument !== part.amount?.synsem.head.dose?.actionBinding?.argument) return false;
            for (const position of group) {
              const allowance = position.allowance, binding = position.synsem.head.dose?.actionBinding;
              if (!allowance?.sameAdministration || allowance.groupId !== referenceAllowance.groupId ||
                  allowance.count !== bound.count || allowance.countMax !== bound.countMax ||
                  binding?.argument !== selected.argument ||
                  selectedActionOrigin(binding.frame) !== selectedActionOrigin(selected.frame) ||
                  !ownsTime(source, position.synsem)) return false;
            }
            sharedReferenceAllowance = true;
          }
          for (let j = first; j < pos; j++) {
            const position = members[j], time = times?.[j - first];
            if (time && (!equalStructuredValues(position.synsem.head.schedule?.when, time.synsem.head.schedule?.when) ||
                position.synsem.head.schedule?.offset !== time.synsem.head.schedule?.offset)) return false;
            if (position.sourceRange.start < member.sourceRange.start || position.sourceRange.end > end ||
                !phaseReading(time ? { ...part, timings: [time] } : part, position.synsem, undefined, false, group,
                  groupedAlternative, sharedReferenceAllowance)) return false;
          }
          last = i;
        }
        // An authored Event can already own the alternatives. Otherwise
        // only links from the same phase can cover a local marker.
        let pending: Map<PhaseExtent, TextRange[]> | undefined;
        for (const part of parts) if (part.alternatives?.length && (!partial || part.start < root.span.end))
          (pending ??= new Map()).set(part, []);
        if (pending) {
          for (const member of members) if (member.authored !== false &&
              member.synsem.head.schedule?.eventAlternatives?.length) pending.delete(parts[member.phase]);
          for (const link of course.links) if (link.kind === "alternative" && (link.implicit || localChoice))
            pending.get(parts[members[link.from].phase])?.push(link.sourceRange);
          const start = (m: HpsgSign) => context.tokens[m.span.start].sourceStart;
          for (const [part, ranges] of pending) {
            if (!ranges.length) return false;
            // A single link that starts early enough must also reach
            // the end. Overlapping links cannot supply it jointly.
            const markers = part.alternatives!;
            const ordered = markers.length > 1 ? markers.slice().sort((a, b) => start(a) - start(b)) : markers;
            if (ranges.length > 1) ranges.sort((a, b) => a.start - b.start);
            let next = 0, end = -Infinity;
            for (const marker of ordered) {
              while (next < ranges.length && ranges[next].start <= start(marker))
                end = Math.max(end, ranges[next++].end);
              if (end < context.tokens[marker.span.end - 1].sourceEnd) return false;
            }
          }
        }
        let edge = 0;
        const connected = opening && new Set<number>();
        for (const link of course.links) {
          if (link.condition || link.recipientDomain) return false;
          const from = course.members[link.from].phase, to = course.members[link.to].phase;
          if (from === to && !link.phaseBoundary) {
            if (!from && opening) {
              if (link.kind !== "coordination" || link.implicit || link.to !== link.from + 1 || connected!.has(link.from) ||
                  !equalStructuredValues(link.sourceRange, opening.markers[link.from]?.synsem.cont.coordinationMarker?.sourceRange)) return false;
              connected!.add(link.from);
              continue;
            }
            const marker = parts[from].weekdayChoice?.synsem.cont.coordinationMarker;
            if (marker && link.kind === "alternative" && !link.implicit &&
                members[link.from].choice?.branchId !== members[link.to].choice?.branchId &&
                equalStructuredValues(marker.sourceRange, link.sourceRange)) continue;
            if (link.implicit && (link.kind === "alternative" || link.kind === "coordination")) continue;
            if (localChoice && link.kind === "alternative" && parts[from].alternatives?.some(mark =>
                equalStructuredValues(mark.synsem.cont.coordinationMarker?.sourceRange, link.sourceRange))) continue;
            const group = members[link.from].administrationGroup;
            if (link.kind === "coordination" && group && link.to === link.from + 1 &&
                group === members[link.to].administrationGroup) continue;
          }
          const independentDate = datedEdge && links[edge] === datedEdge;
          if (from !== edge || to !== edge + 1 || (independentDate ? link.kind !== "independent" || !link.implicit :
              link.kind !== "sequence") || !link.phaseBoundary ||
              !!link.replacedPosition !== !!parts[to].replacement ||
              !equalStructuredValues(link.sourceRange, links[edge].synsem.cont.instructionRelationMarkers![0].sourceRange)) return false;
          edge++;
        }
        return last === (partial?.phase ?? links.length) && edge === last &&
          (!opening || connected!.size === opening.markers.length);
      }
      if (alternativesAt !== undefined) {
        const standing = course.members[alternativesAt - 1];
        if (course.members.length !== parts.length || !standing || standing.choice || course.adjuncts?.length) return false;
        const branches = new Set<string>(), group = course.members[alternativesAt].choice?.groupId;
        for (let i = alternativesAt; i < parts.length; i++) {
          const actual = course.members[i], choice = actual.choice;
          if (!choice || choice.groupId !== group || branches.has(choice.branchId) ||
              actual.phase !== standing.phase + 1 || i > alternativesAt &&
              !datedReplacementPair(standing, course.members[i - 1], actual, context)) return false;
          branches.add(choice.branchId);
        }
      }
      // A bare reference after an unresolved exception retains the
      // authored Amount, but may not publish a fallback position from a
      // different phase. A new independently authored Time is separate.
      if (course.members.length !== parts.length) return false;
      for (let i = 1; i < parts.length; i++) if (parts[i].reference && parts[i].timings.length === 1 &&
          hasUnresolvedReferenceTail(parts[i - 1])) {
        const selected = course.members[i].synsem.head.schedule;
        if (selected?.timingReference !== "previous" || selected.when?.length || selected.timeOfDay?.length ||
            selected.calendarEvents?.length || selected.period || selected.frequency) return false;
      }
      return course.members.every((m, i) => m.sourceRange.start === context.tokens[parts[i].start].sourceStart &&
          m.sourceRange.end === context.tokens[parts[i].end - 1].sourceEnd &&
          (boundedHeadless && i === 1 && !tail.timings.length ?
            !m.synsem.head.schedule && phaseReading(tail, m.synsem) :
            phaseReading(parts[i], m.synsem, i ? course.members[i - 1].synsem : undefined, parallel))) &&
        course.links.length === links.length && course.links.every((link, i) => alternativesAt !== undefined && i >= alternativesAt ?
          link.kind === "alternative" && !link.implicit && !link.phaseBoundary && !link.condition && !link.recipientDomain &&
          link.from === i && link.to === i + 1 && equalStructuredValues(link.sourceRange, links[i].synsem.cont.coordinationMarker!.sourceRange) :
          (parallel ?
          link.kind === "coordination" && !link.phaseBoundary && !link.implicit &&
            disjointBodySiteSelections(course.members[i].synsem.valence.site!, course.members[i + 1].synsem.valence.site!, "measured") :
          link.kind === "sequence" && (pointOnly && !parts[i].bounds.length || link.phaseBoundary)) && !link.condition && !link.recipientDomain && link.from === i && link.to === i + 1 &&
          equalStructuredValues(link.sourceRange, parallel ? links[i].synsem.cont.coordinationMarker!.sourceRange :
            links[i].synsem.cont.instructionRelationMarkers![0].sourceRange));
    }
  };
  // The whole-course constraint observes only the signed meaning and span.
  // Reject a wrong recipient or phase link before building the mother's
  // feature structure. A rule can also return a sign without proposing it.
  let admitted: HpsgSynsem | undefined;
  const selected = signedPointProduct((_type, start, end, synsem) => {
    if (end !== context.limit || !domain.owns({ span: { start, end }, synsem })) return false;
    admitted = synsem;
    return true;
  });
  const product = selected?.span.end === context.limit &&
    (admitted === selected.synsem || domain.owns(selected)) ? selected : undefined;
  if (nextDaySuccessor) {
    const body = product?.synsem.cont.utterance, members = body?.members, link = body?.links[0];
    const prior = members?.[0]?.synsem, next = members?.[1]?.synsem;
    if (!body || body.pending || members?.length !== 2 || body.links.length !== 1 ||
        !link?.phaseBoundary || link.kind !== "sequence" || link.implicit || link.from !== 0 || link.to !== 1 ||
        link.condition || prior?.head.dose?.actionBinding?.argument !== parts[0].amount?.synsem.head.dose?.actionBinding?.argument ||
        !prior?.head.schedule?.count || prior.head.schedule.count < 2 ||
        next?.head.schedule?.count !== 1 || next.head.schedule.phaseStartReference !== "previous-phase-next-day" ||
        !ownsTime(nextDaySuccessor.onset, next) ||
        next.valence.temporal?.dayOnset?.sourceRange !== nextDaySuccessor.onset.synsem.valence.temporal?.dayOnset?.sourceRange) return;
  }
  // A clinical runtime is not a generic scalar or an independent Course.
  // Only the complete registered pair may use this new local reading.
  const timedQuantity = parts.some(part => !!part.amount?.synsem.head.dose?.clinicalQuantity);
  if (timedQuantity) {
    if (!product || parts.length !== 2 || !tail.amount?.synsem.head.dose?.clinicalQuantity ||
        !parts[0].method || !parts[0].amount || !parts[0].bounds.length || parts[0].alternatives || parts[0].need) return;
    if (!tail.reference) {
      // Only the original sequence can turn the local single-day onset into
      // the next phase's origin. The literal Clock remains this member's own.
      const pair = datedRuntimeClock(tail);
      const later = product.synsem.cont.utterance?.members[1]?.synsem;
      if (!pair || !later || later.head.schedule?.phaseStartReference !== "previous-phase-next-day" ||
          !ownsTime(pair[0], later) || !ownsTime(pair[1], later) || later.head.schedule.count !== 1 ||
          !equalStructuredValues(later.head.schedule.timeOfDay, (clockPosition(pair[0]) ? pair[0] : pair[1]).synsem.head.schedule?.timeOfDay)) return;
    }
  }
  if (!product && (laterClock || single || cadenceChange || parts.some(p => p.amount && !p.amount.synsem.head.dose?.unit))) return;
  if (parts.some(part => part.terminalGuard || part.modifier) && !product) return;
  // A distinct typed predicate first requires a complete native proof.
  // A missing or competing local witness must not narrow ordinary scope.
  if (!product && (alternativesAt !== undefined || typedLocalNeeds || links.some(link => link.synsem.cont.instructionRelationMarkers?.[0]?.implicit) ||
      parts.some(p => p.onset && (p.priorPoint || civilInterval(p.onset)) ||
      p.bounds.some(b => b.synsem.head.schedule?.boundsEnd)))) return;
  // An unresolved local choice has not proved any narrower access.
  if ((localChoice || multi || counted) && !product && !openLocalNeeds && !(selectedClockChange && finalEventChange)) return;
  return { ...domain, product, openLocalNeeds, selectedDisplacement };
}
