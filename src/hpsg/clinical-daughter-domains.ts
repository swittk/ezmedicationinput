import { selectedActionOrigin, selectedActionDescendsFrom, selectedQualifiedMaterialEnd } from "../action-origin";
import { registeredNativeDaughter, sameRegisteredDaughterProduction, type HpsgProductionIdentity } from "./daughter-relation";
import { evidenceLength } from "./evidence-history";
import { foldPhaseRow, SourceCursor, nativeSourceMeaning } from "./source-history";
import { dailyCountFromPositions, fillLateralSite, retainsScheduleContribution } from "./unification";
import type { IndependentActionSource, NativeProcedureSequenceSource, NativeUnificationSource } from "./unification";
import { completeExplicitProhibition, directCourseResultRange, indicationSelectsConsequent, withholdingBounds } from "./guarded-directive-domains";
import { coordinatedClockHead, preparedMaterialUse, unboundConjunctiveClockPositions } from "./action-scope";
import { coordinatedTime, selectedEventPart, sole, terminalInstruction } from "./procedure-sequence-domains";
import { displacedTime } from "./calendar-position-domains";
import { orderedRightOperands } from "./selected-operands";
import { joinIndependentOperands } from "./closed-native-product";
import { licensesTrailingEventOffset } from "./event-lexicon";
import { type HpsgEventNominal, type HpsgEventSelection, admittedActivity, measuredClockOf, EVENT_CONSTITUENT_PHRASE_RULE, isCalendarGovernor, openEventDisplacement, sharedDaypartMeal, timedAccompaniment } from "./event-constituents";
import { administrationRoutePort, anatomicalRecipientParts, completeIndication, closedCourseDurationAt, eventCalendarTargetMatches, closedMeasurementDaughter, markedAdjunctRule, parallelPositions, parallelMeasuredChoice, postposedNeed, scalarCountAt, selectedRouteDaughter, selectedTimeDaughter, realizesWeekdayReference, selectsAnatomicalSite, terminalDelimiter } from "./utterance";
import { isPerDoseMarker, mealTimingForRelation, normalizeTokenLower } from "./lexical-classes";
import { timeOfDayRule } from "./rules/timing-rules";
import { LexKind } from "../lexer/token-types";
import { uniqueIndependentMaximum, type HpsgChartProvisional } from "./chart";
import { selectedMeasuredAmountNominal, unannotatedCoordinatedArgument, sourceEventMatches, sourceHasActionOrigin, retainedEvents } from "./action-binding";
import { equalEventComplement } from "./native-relation-admission";
import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import { AdviceForce, AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type AdviceArgument, type CanonicalClinicalAdjuncts, type RouteCode } from "../types";
import type { HpsgClauseContext, PendingActivity } from "./rule-context";
import type { CanonicalChoice } from "../canonical/course";
import type { HpsgMotherAcceptance, HpsgPhraseRule, HpsgScheduleConstraintDaughter, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
type NativeClinicalDaughter = HpsgSign | NativeUnificationSource;
type RetainedClinicalSource = IndependentActionSource | NativeProcedureSequenceSource;

/** A list of clocks may qualify a single Site and Action. The lexical
 * reference and the bound reference must both retain exactly those
 * members. A different selector on any member changes the dependency. */
function sharedSiteClocks(target: NonNullable<CanonicalClinicalAdjuncts["conditionTarget"]>): boolean {
  const { site, sourceActionRanges, timeOfDay, members } = target;
  return !!site && !!timeOfDay?.length && members?.length === timeOfDay.length &&
    new Set(timeOfDay).size === timeOfDay.length &&
    equalStructuredValues(target, { site, sourceActionRanges, timeOfDay, members }) &&
    members.every((part, index) => equalStructuredValues(part,
      { site, sourceActionRanges, timeOfDay: [timeOfDay[index]] }));
}

interface Slot {
  start: number;
  end: number;
  readings: HpsgSign[];
}

/** A selected Action may acquire new Time arguments. Its Amount must
 * retain the actual argument and Action occurrence, not another signed or
 * timed refinement of the same lexical origin. Once the preparation chooses
 * a consuming Action, its original recipient must also survive composition. */
function realizesAmount(dose: NonNullable<HpsgSynsem["head"]["dose"]>, selected: HpsgSynsem["head"]["dose"]): boolean {
  return dose === selected || !!selected && Object.keys(dose).every(key => key === "actionBinding" ||
    dose[key as keyof typeof dose] === undefined ||
    equalStructuredValues(dose[key as keyof typeof dose], selected[key as keyof typeof dose])) &&
    (!dose.actionBinding || !!selected.actionBinding &&
      dose.actionBinding.argument === selected.actionBinding.argument &&
      selectedActionDescendsFrom(selected.actionBinding.frame, dose.actionBinding.frame) &&
      (!dose.actionBinding.administration || !!selected.actionBinding.administration &&
        selectedActionDescendsFrom(selected.actionBinding.administration, dose.actionBinding.administration)));
}

/** A selected exclusion subtracts a day from the active recurrence.
 * Its lexical weekday still has to be present at the same source. */
function realizesWeekdays(schedule: NonNullable<HpsgSynsem["head"]["schedule"]>, actual: HpsgSynsem): boolean {
  const active = actual.head.schedule?.dayOfWeek;
  return !!active && !!schedule.dayOfWeek?.every(day => active.indexOf(day) >= 0 ||
    actual.cont.clinicalAdjunct?.excludedWeekdays?.some(d => d === day) &&
    actual.valence.temporal?.constraints?.some(c => c.value.dayOfWeek?.some(d => d === day) &&
      schedule.sourceRanges?.some(r => c.sourceRange.start <= r.start && r.end <= c.sourceRange.end)));
}

function realizes(context: HpsgClauseContext, reading: HpsgSynsem, actual: HpsgSynsem | NativeUnificationSource, owner: AdviceFrame | undefined,
  local: boolean, requireTypedNominal: boolean, jointField?: "timeOfDay" | "dayOfWeek", timePosition?: number,
  site = reading.valence.site): boolean {
  if ("producing" in actual) {
    if (actual.nativeSign)
      return realizes(context, reading, actual.nativeSign.synsem, owner, local, requireTypedNominal, jointField, timePosition, site);
    if ("semantic" in actual)
      return realizes(context, reading, actual.semantic, owner, local, requireTypedNominal, jointField, timePosition, site);
  }
  const source = "producing" in actual ? actual : undefined;
  const synsem = "producing" in actual ? undefined : actual;
  const head = "procedure" in actual ? actual.procedure.head : actual.head;
  const selectedMethod = "procedure" in actual ? actual.procedure.method?.fields : actual.head.method;
  const selectedSite = source ? "procedure" in source ? undefined : source.site : synsem!.valence.site;
  const temporal = synsem?.valence.temporal;
  const clinical = synsem?.cont.clinicalAdjunct;
  // These retained publishers have no Schedule or clinical exclusions.
  // A Procedure can retain a real Method, whose original scalar fields remain
  // separate from its unpublished head and source-range vector.
  if (source && (reading.head.method && reading.head.method.verb !== selectedMethod?.verb ||
      reading.head.dose && !realizesAmount(reading.head.dose, head?.dose) ||
      reading.head.schedule || reading.cont.clinicalAdjunct?.excludedDates?.length ||
      reading.cont.clinicalAdjunct?.excludedWeekdays?.length)) return false;
  const event = reading.cont.eventSelections?.[0];
  // On selection by an administration head the very same Activity
  // becomes a schedule. Require the owner, complement and offset.
  const activity = local && owner && event?.representation === "instruction" &&
    reading.head.schedule?.activityTiming?.length === 1 && head?.schedule?.attachmentClass === "administration";
  let containingEvent: HpsgEventSelection | undefined;
  if (event) {
    const accepts = (selected: HpsgEventSelection) => {
      if (event.kind === "coordination" && event.coordination === "conjunction" &&
          event.representation === "schedule" && event.daughters.length > 1)
        return selected.kind === event.kind && selected.coordination === event.coordination &&
          selected.representation === event.representation && selected.start === event.start && selected.end === event.end &&
          !!selected.owner && selectedActionOrigin(selected.owner) === owner &&
          selected.daughters.length === event.daughters.length && selected.daughters.every((child, i) =>
            child.nominal.kind === "event" && equalEventComplement(child, event.daughters[i]));
      if (selected.start !== event.start || selected.end !== event.end ||
          (activity ? selected.representation !== "schedule" || !selected.owner || selectedActionOrigin(selected.owner) !== owner :
            selected.representation !== event.representation) ||
          selected.daughters.length !== 1 || !local && (!selected.owner || selectedActionOrigin(selected.owner) !== owner))
        return false;
      const daughter = event.daughters[0], found = selected.daughters[0];
      if (equalEventComplement(found, daughter)) return !requireTypedNominal || found.nominal.kind !== "opaque";
      // The same governor can select a more specific operand within this slot.
      return daughter.nominal.kind === "opaque" && found.nominal.kind !== "opaque" &&
        found.start === daughter.start && found.end === daughter.end && found.relation === daughter.relation &&
        found.connector === daughter.connector && found.nominal.start === daughter.nominal.start &&
        found.nominal.end === daughter.nominal.end && found.quantity === daughter.quantity &&
        found.recurring === daughter.recurring && found.nominalRelation === daughter.nominalRelation &&
        found.argumentRelation === daughter.argumentRelation;
    };
    if (!(source ? sourceEventMatches(source, event.start, event.end, accepts) :
        synsem!.cont.eventSelections?.some(accepts))) {
      // The original native Event equation may expand this exact
      // complement within the same selected conjunctive timing. It
      // cannot acquire a different owner or discharge another choice.
      if (!synsem || !owner || event.kind !== "complement" || event.daughters.length !== 1 ||
          event.representation !== "schedule" || !event.timing) return false;
      const original = event.daughters[0];
      for (const selected of synsem.cont.eventSelections ?? []) {
        if (selected.kind !== "coordination" || selected.coordination !== "conjunction" ||
            selected.representation !== "schedule" || !selected.owner ||
            selectedActionOrigin(selected.owner) !== owner || selected.start > event.start || selected.end < event.end) continue;
        for (const daughter of selected.daughters) {
          if (!equalEventComplement(original, daughter) || requireTypedNominal && daughter.nominal.kind === "opaque") continue;
          containingEvent = selected;
          break;
        }
        if (containingEvent) break;
      }
      if (!containingEvent) return false;
    }
  }
  const { method, dose, route, schedule } = reading.head;
  if (method && (method.verb !== selectedMethod?.verb ||
      !equalStructuredValues(method.sourceRange, selectedMethod?.sourceRange) ||
      !(source ? sourceHasActionOrigin(source, owner) :
        synsem!.valence.instructionActions?.some(action => selectedActionOrigin(action) === owner)))) return false;
  if (dose && (!realizesAmount(dose, head?.dose) ||
      !reading.valence.temporal?.doseRanges?.every(source => temporal?.doseRanges?.some(r =>
        r.start === source.start && r.end === source.end)))) return false;
  if (route) {
    const selected = head?.route, origin = route.sourceRange;
    if (!selected || route.productFormKey && route.productFormKey !== selected.productFormKey ||
        origin && !equalStructuredValues(origin, selected.sourceRange) &&
          !selected.sourceRanges?.some(range => equalStructuredValues(range, origin))) return false;
    // A retained lexical Route can be refined by its co-selected daughter.
    // Use the very relation used by native route unification. A different
    // occurrence or a competing unmerged reading is not such a witness.
    if (route.code !== selected.code && (!origin || !selected.sourceRanges ||
        (route.attachmentClass ?? "administration") !== (selected.attachmentClass ?? "administration") ||
        !context.deps.isCompatibleRouteRefinement(route.code, selected.code))) return false;
  }
  if (site && (!equalStructuredValues(site.range, selectedSite?.range) ||
      !equalStructuredValues(site.coding, selectedSite?.coding) ||
      !equalStructuredValues(site.spatialRelation, selectedSite?.spatialRelation))) return false;
  const exclusion = reading.cont.clinicalAdjunct;
  if (exclusion && (exclusion.excludedDates?.length || exclusion.excludedWeekdays?.length)) {
    const held = clinical;
    if (!held || !equalStructuredValues(exclusion.excludedDates, held.excludedDates) ||
        !equalStructuredValues(exclusion.excludedWeekdays, held.excludedWeekdays) ||
        !exclusion.localRanges.every(r => held.localRanges.some(v => v.start === r.start && v.end === r.end))) return false;
  }
  const selected = head?.schedule;
  if (!schedule) return true;
  if (!selected) return false;
  if (containingEvent) {
    // The complete Event can publish one enclosing source range. Its
    // original daughter and native active projection still have to agree.
    const { sourceRanges, ...authored } = schedule;
    for (const range of sourceRanges ?? []) {
      let covered = false;
      for (const actual of selected.sourceRanges ?? []) {
        if (actual.start > range.start || range.end > actual.end || actual.start > containingEvent.source.start ||
            containingEvent.source.end > actual.end) continue;
        covered = true;
        break;
      }
      if (!covered) return false;
    }
    if (timePosition !== undefined || !retainsScheduleContribution(selected, authored)) return false;
    return true;
  }
  if (Object.keys(schedule).every(key =>
    activity && key === "attachmentClass" || schedule[key as keyof typeof schedule] === undefined ||
    (jointField === "dayOfWeek" && key === "dayOfWeek" ? (!!synsem && realizesWeekdays(schedule, synsem)) :
      timePosition !== undefined && key === "timeOfDay" ?
      selected.timeOfDay?.length === 1 && selected.timeOfDay[0] === schedule.timeOfDay![timePosition] :
      jointField === "timeOfDay" && key === "timeOfDay" ? schedule.timeOfDay!.every(t =>
      selected.timeOfDay && selected.timeOfDay.indexOf(t) >= 0) :
      key === "sourceRanges" ? schedule.sourceRanges!.every(r =>
      selected.sourceRanges?.some(source => r.start === source.start && r.end === source.end)) :
      equalStructuredValues(selected[key as keyof typeof schedule], schedule[key as keyof typeof schedule])))) return true;
  // An authored constraint can be one selected daughter of the finished
  // Schedule rather than its entire field value. Only the original scoped
  // source and Action can prove that other selected daughters extended it.
  // The same native equation verifies that it still contributes actively.
  const authored = reading.valence.temporal?.constraints;
  if (!owner || timePosition !== undefined || !authored?.length || !temporal?.constraints?.length) return false;
  const matches = (actual: HpsgScheduleConstraintDaughter, expected: HpsgScheduleConstraintDaughter) =>
    !!actual.owner && selectedActionOrigin(actual.owner) === owner && !!actual.selectedScope &&
    (!expected.selectedScope || expected.selectedScope === actual.selectedScope) &&
    actual.sourceRange.start === expected.sourceRange.start && actual.sourceRange.end === expected.sourceRange.end &&
    actual.occurrenceScope === expected.occurrenceScope &&
    (!expected.argument || equalStructuredValues(actual.argument, expected.argument)) &&
    equalStructuredValues(actual.value, expected.value);
  const constraints = temporal.constraints;
  if (authored.length === 1) {
    for (const actual of constraints)
      if (matches(actual, authored[0])) return retainsScheduleContribution(selected, schedule);
    return false;
  }
  // Index only a compound authored constraint. A distinct same-source
  // value must not satisfy this receipt, even if its fingerprint collides.
  const key = (c: HpsgScheduleConstraintDaughter) =>
    c.sourceRange.start + ":" + c.sourceRange.end + ":" + hashStructuredValue(c.value);
  const bySource = new Map<string, HpsgScheduleConstraintDaughter[]>();
  for (const actual of constraints) {
    if (!actual.owner || selectedActionOrigin(actual.owner) !== owner) continue;
    const slot = key(actual), row = bySource.get(slot);
    if (row) row.push(actual);
    else bySource.set(slot, [actual]);
  }
  for (const expected of authored) {
    let retained = false;
    for (const actual of bySource.get(key(expected)) ?? []) {
      if (!matches(actual, expected)) continue;
      retained = true;
      break;
    }
    if (!retained) return false;
  }
  return retainsScheduleContribution(selected, schedule);
}

export { realizes as realizesClinicalDaughter, realizesAmount as realizesClinicalAmount };

/** A count contained in a complete frequency is not a second
 * administration. Keep the numeric reading open if it has its own
 * binding, unit or quantity constraints, or the ranges disagree. */
function frequencyCount(count: HpsgSign, cadence: HpsgSign): boolean {
  const n = count.synsem.head.dose, value = count.synsem.valence.temporal?.doseRanges;
  const t = cadence.synsem.valence.temporal, range = t?.recurrenceRanges;
  return !!n?.value && !n.unit && !n.actionBinding && !n.range && !n.comparator &&
    !n.clinicalQuantity && !n.unresolvedAmount && !n.defaulted && !count.warnings?.length &&
    cadence.type === "schedule-sign" && !!t?.independentFrequency && !!t.independentCadence &&
    cadence.synsem.head.schedule?.frequency === n.value && value?.length === 1 &&
    range?.length === 1 && range[0].start <= value[0].start && range[0].end >= value[0].end &&
    count.span.start >= cadence.span.start && count.span.end <= cadence.span.end &&
    count.consumedTokenIndices.length < cadence.consumedTokenIndices.length;
}

function amountIntroducer(sign: HpsgSign): boolean {
  return sign.type === "connector-sign" && !sign.warnings?.length &&
    sign.consumedTokenIndices.length === 1 && !sign.synsem.cont.instructionRelationMarkers?.length;
}

function bindsAmount(owner: AdviceFrame, at: number, amount: HpsgSign): boolean {
  const binding = amount.synsem.head.dose?.actionBinding;
  return amount.span.start === at && !!binding && selectedActionOrigin(binding.frame) === owner &&
    binding.argument?.span?.start === amount.tokens[0].sourceStart &&
    binding.argument.span.end === amount.tokens[amount.tokens.length - 1].sourceEnd;
}

/** Factor adjacent joins at complete, source-disjoint clinical daughters.
 * All local lexical and phrasal readings compete. A cross-slot join must
 * carry the selected daughter, and the complete medication must realize
 * every source on its actual head. The ordinary agenda handles open scopes. */
export function clinicalDaughterDomains(context: HpsgClauseContext, starts: Daughters,
  elapsed?: HpsgPhraseRule<HpsgClauseContext>) {
  const { limit } = context;
  // An explicit Method can also project one whole instruction over its
  // own arguments. Use the individual daughters only if that same frame
  // and its selected amount survive with at least the lexical score.
  let cover: HpsgSign | undefined, clockCount = 0, pendingClock = false;
  let continuation: { marker: HpsgSign; action: HpsgSign; owner: AdviceFrame; stop?: HpsgSign } | undefined;
  const procedure = elapsed && starts[0]?.find(({ sign }) =>
    sign?.type === "method-sign" && sign.synsem.head.method?.procedureHead)?.sign;
  const frame = procedure?.synsem.valence.instructionActions?.[0];
  let owner: AdviceFrame | undefined, amount: HpsgSign | undefined;
  let introducedAt: number | undefined;
  const slots: Slot[] = [], interior: (Slot | undefined)[] = [], entry: (Slot | undefined)[] = [];
  if (!starts[0]?.some(({ sign }) => sign?.synsem.head.method?.sourceRange)) return;
  for (let start = 0; start < limit;) {
    const row = starts[start];
    if (!row?.length) return;
    let end = start;
    let link: HpsgSign | undefined;
    for (const { sign } of row) {
      if (!sign) continue;
      if (frame && !start && sign.type === "instruction-sign" && sign.span.end > procedure!.span.end &&
          sign.synsem.valence.instructionActions?.length === 1 && sign.synsem.valence.instructionActions[0] === frame &&
          sign.synsem.head.dose?.actionBinding?.frame === frame &&
          sign.tokens[sign.tokens.length - 1].sourceEnd === frame.span.end) {
        if (cover || sign.warnings?.length || sign.synsem.head.schedule || sign.selectedScheduleDaughters?.length) return;
        cover = sign;
        continue;
      }
      if (clockCount && !pendingClock && sign.type === "connector-sign" &&
          sign.synsem.cont.coordinationMarker && !sign.synsem.cont.coordinationMarker.implicit) {
        if (link && link.span.end === sign.span.end) return;
        if (!link || link.span.end < sign.span.end) link = sign;
      }
      if (sign.span.end > end) end = sign.span.end;
    }
    // A closed Time may precede an independent directive with no
    // competing dose or schedule. Its edge is outside the Time list.
    if (clockCount && !pendingClock && !link) {
      const marker = sole(row, sign => sign.type === "connector-sign" && sign.span.end === end &&
        sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
        sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
        !sign.synsem.cont.instructionRelationMarkers[0].implicit);
      if (marker) {
        if (marker.warnings?.length || marker.consumedTokenIndices.length !== end - start) return;
        for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
          if (!sign || sign === marker) continue;
          if (sign.span.end > end || sign.type !== "connector-sign" &&
              sign.synsem.cont.eventSyntax?.kind !== "connector") return;
        }
        const tail = terminalInstruction(context, starts, marker);
        if (!tail) return;
        const action = sole(starts[end], sign => sign.type === "instruction-sign" && sign.span.end === tail.end &&
          sign.synsem.valence.instructionActions?.length === 1 && sign.synsem.valence.instructionActions[0] === tail.owner);
        if (!action || action.consumedTokenIndices.length !== tail.end - end || !atClauseEnd(starts, tail.end, limit)) return;
        continuation = { marker, action, owner: tail.owner, stop: sole(starts[tail.end], terminalDelimiter) };
        break;
      }
    }
    if (link) end = link.span.end;
    const readings: HpsgSign[] = [];
    for (const { sign } of row) {
      if (!sign || sign.span.end !== end) continue;
      const { head, cont, valence } = sign.synsem;
      const event = cont.eventSelections?.[0];
      if (event) {
        if (cont.eventSelections!.length !== 1 || event.kind !== "complement" || event.daughters.length !== 1 ||
            event.owner || !event.representation || event.start !== start || event.end !== end) return;
      } else if (head.method) {
        const frame = valence.instructionDirectives?.[0]?.frame;
        if (!frame || !head.method.sourceRange || owner && owner !== selectedActionOrigin(frame)) return;
        owner = selectedActionOrigin(frame);
      } else if (head.dose) {
        if (!head.dose.unit || head.dose.clinicalQuantity || head.dose.unresolvedAmount || amount && amount !== sign) return;
        amount = sign;
      } else if (sign === link) {
        pendingClock = true;
      } else if (frame && sign.type === "procedure-duration-sign") {
        const arg = valence.nominalArgument;
        if (arg?.role !== AdviceArgumentRole.Duration || !arg.quantity || frame.args.indexOf(arg) < 0) return;
      } else if (frame && valence.temporal?.clocks?.length === 1 &&
          (valence.temporal.clocks[0].relation || pendingClock)) {
        const point = valence.temporal.clocks[0];
        if (point.relation && point.relation !== AdviceRelation.Before && point.relation !== AdviceRelation.After ||
            point.owner || !point.arguments?.length || clockCount && !pendingClock) return;
        clockCount++;
        pendingClock = false;
      } else if (!head.route && !valence.site && !head.schedule?.sourceRanges?.length) continue;
      // A directional Time still needs the modifier to its left.
      // Its homographic schedule cannot close a separate lexical slot.
      if (head.schedule?.when?.[0] === EventTiming.Immediate && displacedTime(starts, start)) return;
      if (sign.warnings?.length || sign.consumedTokenIndices.length !== end - start) return;
      readings.push(sign);
    }
    // A neutral introducer is a real daughter. It can join only the same
    // governor's immediately following measured Amount, never a free noun.
    if (!readings.length && owner && !amount && introducedAt === undefined &&
        end === start + 1 && isPerDoseMarker(normalizeTokenLower(context.tokens[start]))) {
      for (const { sign } of row) {
        if (!sign || sign.synsem.cont.eventSyntax?.kind === "modifier") continue;
        if (!amountIntroducer(sign)) return;
        readings.push(sign);
      }
      introducedAt = end;
    }
    if (!readings.length) return;
    const slot = { start, end, readings };
    entry[start] = slot;
    slots.push(slot);
    for (let i = start; i < end; i++) {
      if (i !== start) interior[i] = slot;
      for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const { head, valence, cont, nonlocal } = sign.synsem;
        // A lexical cover can span both operands. Its single reading cannot
        // certify the phrasal alternatives licensed by an overt coordinator.
        if (!link && (cont.eventSyntax?.kind === "connector" || cont.coordinationMarker && !cont.coordinationMarker.implicit)) return;
        // A residual instruction can cover a marker and the introducer
        // of a following clock. Only the complete Clock owns its point.
        if (link && sign.span.end > end && sign.type === "instruction-sign" && valence.patientInstruction &&
            !valence.instructionActions?.length && starts[end]?.some(d => d.sign?.synsem.valence.temporal?.clocks?.length &&
              d.sign.span.end > sign.span.end)) continue;
        if (sign !== cover && sign.span.end > end || cont.guard || cont.condition || valence.prn || valence.instructionCondition ||
            valence.instructionSiteEllipsis || nonlocal?.scopeRequirements?.length ||
            valence.instructionActions?.some(frame => selectedActionOrigin(frame) !== owner) ||
            i !== start && (head.method || head.dose?.unit)) return;
      }
    }
    start = end;
  }
  if (!owner || !amount || slots.length < 2 || pendingClock ||
      (clockCount || cover) && (frame !== owner || owner.polarity || owner.modality ||
        !clockCount || amount.synsem.head.dose?.actionBinding?.frame !== owner)) return;
  if (introducedAt !== undefined && !bindsAmount(owner, introducedAt, amount)) return;
  const governor = owner;
  function owns(root: HpsgSign, requireTypedNominal: boolean): boolean {
    const course = root.synsem.cont.utterance;
    if (course && course.members.length !== 1) return false;
    const actual = course?.members[0].synsem ?? root.synsem;
    let position = 0;
    const temporal = actual.valence.temporal;
    const selected = actual.valence.instructionActions?.[0];
    if (clockCount && (!selected || selectedActionOrigin(selected) !== governor ||
        temporal?.clocks?.length !== clockCount || (temporal.coordinationRanges?.length ?? 0) !== clockCount - 1 ||
        actual.cont.coordinationMarker || actual.head.schedule?.timeOfDay?.length)) return false;
    if (continuation) {
      const actions = actual.valence.instructionActions, edges = actual.cont.instructionRelations;
      if (actions?.length !== 2 || selectedActionOrigin(actions[1]) !== continuation.owner ||
          edges?.length !== 1 || edges[0].kind !== AdviceRelation.Then ||
          edges[0].from.action !== selected || edges[0].to.action !== actions[1]) return false;
    }
    return slots.every(slot => slot.readings.some(r => {
      if (r.type === "procedure-duration-sign")
        return !!selected?.args.some(arg => arg === r.synsem.valence.nominalArgument);
      if (clockCount && r.synsem.cont.coordinationMarker) {
        const marker = r.synsem.cont.coordinationMarker, edge = temporal!.coordinationRanges?.[position - 1];
        return !!edge && edge.coordination === marker.coordination && marker.sourceRange?.start === edge.start &&
          marker.sourceRange.end === edge.end;
      }
      if (clockCount && r.synsem.valence.temporal?.clocks?.length) {
        const point = temporal!.clocks![position++], supplied = r.synsem.valence.temporal.clocks[0];
        // The ordinary coordination rule can share a single relative
        // governor across a bare second Clock. Check its actual edge.
        const edge = temporal!.coordinationRanges?.[position - 2];
        const relation = supplied.relation ?? (edge &&
          coordinatedClockHead(temporal!.clocks![position - 2], supplied, edge)?.relation);
        return !!relation && point.selectedScope === "procedure" && point.owner === selected && point.relation === relation &&
          equalStructuredValues(point.sourceRange, supplied.sourceRange) && equalStructuredValues(point.values, supplied.values);
      }
      return realizes(context, r.synsem, actual, governor, false, requireTypedNominal);
    }));
  }
  function completed(sign: NativeClinicalDaughter): boolean {
    const slot = entry[sign.span.start];
    return !slot || slot.end !== sign.span.end ||
      slot.readings.some(r => realizes(context, r.synsem, nativeSourceMeaning(sign), governor, true, false));
  }
  function admitsDaughters(left: NativeClinicalDaughter, right: NativeClinicalDaughter, _inventory?: Daughters,
    _observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    if ("producing" in left && left.nativeSign) left = left.nativeSign;
    if ("producing" in right && right.nativeSign) right = right.nativeSign;
    return completed(left) && completed(right);
  }
  return {
    complete(rule: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
      // Check all competing lexical readings before constructing any
      // prefix. A later ambiguous slot invalidates this whole proof.
      for (const slot of slots) {
        if (slot.readings.length !== 1) return;
        const reading = slot.readings[0];
        const outer = reading.synsem, event = outer.cont.eventSelections?.[0];
        const nominal = event?.daughters[0].nominal;
        for (let i = slot.start + 1; i < slot.end; i++) for (const { sign } of starts[i] ?? []) {
          if (!sign) continue;
          const { head, valence, cont } = sign.synsem;
          const syntax = cont.eventSyntax;
          // A product noun is licensed inside its own measured dose. Independent
          // anatomy and measured offsets need their own native attachment.
          if (head.route?.sourceRange && !(outer.head.dose && head.route.productFormKey) ||
              valence.site && !outer.valence.site || head.dose?.unit || head.method ||
              syntax?.kind === "measure" && !outer.head.schedule) return;
          if (head.schedule && !outer.head.schedule && (!nominal || nominal.start !== i ||
              sign.span.end !== nominal.end || event?.representation !== "schedule")) return;
          if (nominal?.kind === "opaque" && (syntax?.kind === "connector" || syntax?.kind === "head" ||
              syntax?.kind === "nominal" && syntax.nominal.kind !== "opaque" &&
              (sign.span.end !== nominal.end || syntax.nominal.kind !== "material" && syntax.nominal.kind !== "substance")))
            return;
        }
      }
      let root: HpsgSign | undefined;
      for (const slot of slots) {
        const reading = slot.readings[0];
        const combine = reading.type === "procedure-duration-sign" ? elapsed! : rule;
        root = root ? registeredNativeDaughter(combine, context, root, reading) : reading;
        if (!root) return;
        if (cover && root.span.end >= cover.span.end) {
          const dose = root.synsem.head.dose;
          // A bare attachment has the default administration class in unification.
          if (root.span.end !== cover.span.end || root.score <= cover.score || !dose ||
              !realizesAmount(cover.synsem.head.dose!, { ...dose, attachmentClass: dose.attachmentClass ?? "administration" })) return;
          cover = undefined;
        }
      }
      if (root && continuation) {
        const { marker, action, stop } = continuation;
        const step = stop ? registeredNativeDaughter(rule, context, action, stop) : action;
        const tail = step && registeredNativeDaughter(rule, context, marker, step);
        root = tail && registeredNativeDaughter(rule, context, root, tail);
      }
      return root && owns(root, false) ? root : undefined;
    },
    admits(start: number, end: number): boolean {
      const low = interior[start], high = interior[end];
      return (!low || end <= low.end) && (!high || start >= high.start) &&
        (!start || low !== undefined || high !== undefined || entry[start]?.end === end);
    },
    admitsDaughters: Object.assign(admitsDaughters, { native: admitsDaughters }),
    owns(root: HpsgSign): boolean {
      return owns(root, true);
    }
  };
}

/** An outer alternative may enclose both positions. Their own
 * disjunction has to occur on the same path through that choice. */
function oppositeBranches(left: CanonicalChoice | undefined, right: CanonicalChoice | undefined): boolean {
  while (left && right && left.groupId === right.groupId) {
    if (left.branchId !== right.branchId) return true;
    left = left.nested;
    right = right.nested;
  }
  return false;
}

/** A procedure can precede a separately measured group. Its prepared
 * Amount belongs to an earlier Action. The final support Method selects
 * the only cadence, and the immediately preceding recipient can take
 * either side of that support boundary. All other steps retain their
 * own arguments and the signed sequence edge entering each Action. */
function scheduledProcedureScope(context: HpsgClauseContext, starts: Daughters, stop: number) {
  const { tokens } = context;
  const local = new Int32Array(stop), marked = new Int32Array(stop);
  const edges: HpsgSign[] = [];
  const owners: AdviceFrame[] = [];
  let amount: AdviceFrame | undefined, support: HpsgSign | undefined, time: HpsgSign | undefined;
  let recipient = false;
  for (let start = 0; start < stop;) {
    let owner: AdviceFrame | undefined, method: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) {
      if (sign?.type === "event-nominal-sign" && !sign.synsem.valence.instructionActions) continue;
      const frames = sign?.synsem.valence.instructionActions;
      if (!sign || frames?.length !== 1) return;
      const origin = selectedActionOrigin(frames[0]);
      if (owner && owner !== origin || origin.span.start !== tokens[start].sourceStart ||
          origin.force !== AdviceForce.Sequence || origin.polarity || origin.modality) return;
      owner = origin;
      if (sign.synsem.head.method) {
        if (method) return;
        method = sign;
      }
    }
    if (!owner) return;
    let end = start + 1;
    while (end < stop && tokens[end - 1].sourceEnd < owner.span.end) end++;
    if (end >= stop || tokens[end - 1].sourceEnd !== owner.span.end) return;
    const head = method?.synsem.head.method;
    let event: HpsgSign | undefined;
    if (head?.supportVerb) {
      if (owner.args.length || !method || method.span.end !== end) return;
      support = method;
      const row = starts[end], cadence = row?.length === 1 ? row[0].sign : undefined;
      if (cadence?.type !== "schedule-sign" || !cadence.synsem.valence.temporal?.independentCadence ||
          !cadence.synsem.head.schedule?.frequency || !cadence.synsem.head.schedule.period) return;
      time = cadence;
      end = cadence.span.end;
    } else {
      if (!owner.args.length || head && !head.procedureHead) return;
      recipient = !!head?.procedureHead;
      for (const { sign } of starts[end] ?? []) if (sign?.type === "event-complement-phrase") {
        const selection = sign.synsem.cont.eventSelections;
        if (event || selection?.length !== 1 || selection[0].representation !== "instruction" ||
            selection[0].daughters.length !== 1 || selection[0].owner) return;
        event = sign;
      }
      if (event) end = event.span.end;
    }
    const row = starts[end], edge = row?.length === 1 ? row[0].sign : undefined;
    const markers = edge?.synsem.cont.instructionRelationMarkers;
    if (!edge || edge.type !== "connector-sign" || edge.synsem.cont.coordinationMarker ||
        markers?.length !== 1 || markers[0].kind !== AdviceRelation.Then || edge.span.end > stop ||
        !!support !== (edge.span.end === stop) || support && !markers[0].implicit) return;
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length) return;
      const { head: h, valence: v, cont: c, nonlocal } = sign.synsem;
      if (v.prn || v.instructionCondition || v.instructionReferences?.length || v.relativeInterval ||
          v.instructionWithholding?.some(w => !w.requiresNegation || w.frame.polarity || w.frame.modality) ||
          c.coordinationMarker || c.instructionRelationMarkers?.length || c.guard || c.clinicalAdjunct || c.condition ||
          c.scopedAdministrations?.length || nonlocal?.scopeRequirements?.length || h.method?.doseReference ||
          h.schedule && sign !== event && !support || i !== start && v.instructionActions?.length &&
            !(event && i >= event.span.start && h.method?.supportVerb)) return;
      if (h.dose) {
        const binding = h.dose.actionBinding;
        if (binding?.preparation !== "amount" || binding.administration ||
            selectedActionOrigin(binding.frame) !== owner || amount && amount !== owner) return;
        amount = owner;
      }
    }
    local.fill(end, start, end);
    if (edges.length) marked[edges[edges.length - 1].span.start] = end;
    owners.push(owner);
    edges.push(edge);
    start = edge.span.end;
  }
  if (!support || !time) return;
  const boundary = edges[edges.length - 1], link = edges[edges.length - 2];
  const tail = recipient && edges[edges.length - 3];
  const entry = tail ? tail.span.start : link?.span.start;
  const cadence = time, preparer = amount;
  function owns(s: HpsgSynsem) {
    const binding = s.head.dose?.actionBinding, actions = s.valence.instructionActions;
    return (preparer ? binding?.preparation === "amount" && selectedActionOrigin(binding.frame) === preparer :
      !s.head.dose) &&
      actions?.length === owners.length && actions.every((f, i) => selectedActionOrigin(f) === owners[i]) &&
      realizes(context, cadence.synsem, s, owners[owners.length - 1], true, true);
  }
  function admits(start: number, end: number) {
    if (end > stop) return !start || start === boundary.span.start;
    // A final procedural Method and its support form one recipient.
    // The incoming sequence edge belongs to that full constituent.
    if (tail && !start && end === link.span.start) return false;
    if (end <= local[start] || marked[start] === end) return true;
    if (!tail && start === entry && end <= boundary.span.start) return true;
    if (tail && start === entry && (end === link.span.end || end === boundary.span.start ||
        end < link.span.start && end > tail.span.end)) return true;
    if (tail && start > tail.span.end && start < link.span.start && end === link.span.end) return true;
    return !start && (end === boundary.span.start || !!marked[end]);
  }
  return { boundary, admits, owns };
}

interface Administration {
  postposed?: HpsgSign;
  instruction?: HpsgSign;
  start: number;
  end: number;
  daughters: HpsgSign[];
  owner?: AdviceFrame;
  alternateAmounts?: HpsgSign[];
  siteGroup?: { sites: HpsgSign[]; coordination: "conjunction" | "disjunction" };
  marker?: HpsgSign;
  link?: Boundary;
  time?: HpsgSign;
  programEnd?: number;
  antecedent?: Administration;
  eventGovernor?: HpsgSign;
  adjacentMeals?: { direction: "before" | "after"; nominals: HpsgEventNominal[] };
  activityOperand?: PendingActivity;
  openSite?: boolean;
  accompaniment?: HpsgSign;
  competing?: HpsgSign[];
  prohibition?: readonly number[];
  sharedSchedule?: boolean;
  calendarList?: { first: HpsgSign; end: number };
  eventList?: readonly HpsgSign[];
  groupBound?: HpsgSign;
  sharedBound?: HpsgSign;
  prn?: HpsgSign;
}

/** Punctuation and an overt conjunction can link the same measured
 * weekday list. A final remaining-day reference needs every named Day
 * as its antecedent. Otherwise require an explicit Calendar governor
 * on each Amount, leaving bare Day attachment to the ordinary chart. */
function measuredWeekdayList(starts: Daughters, members: Administration[]): boolean {
  const last = members[members.length - 1];
  const remainder = last.time?.synsem.head.schedule?.timingReference === "previous-weekday-complement";
  return members.every((m, i) => {
    if (i && m.link !== "coordination" && !(m.link === "adjacent" && m.marker?.synsem.cont.coordinationMarker?.implicit))
      return false;
    const time = m.time;
    if (!time || m.prn || m.groupBound || openArgument(m) || m.owner?.polarity || m.owner?.modality ||
        !m.daughters.some(d => d.synsem.head.dose?.unit) ||
        m.daughters.some(d => d.synsem.head.schedule && d !== time)) return false;
    if (remainder && m === last) return true;
    return !!time.synsem.head.schedule?.dayOfWeek?.length && (remainder ||
      m.daughters.some(d => d.type === "connector-sign" && d.span.end === time.span.start &&
        starts[d.span.start]?.some(row => row.sign?.span.end === time.span.start &&
          isCalendarGovernor(row.sign.synsem.cont.eventSyntax))));
  });
}

function openArgument(m?: Administration) {
  return !!(m?.openSite || m?.accompaniment);
}

/** The selected Method has just its own complete, original Amount. */
function standaloneAmount(member: Administration): boolean {
  if (!member.owner || member.daughters.length !== 2 || member.owner.args.length !== 1) return false;
  const [method, amount] = member.daughters, binding = amount.synsem.head.dose?.actionBinding;
  return !!method.synsem.head.method && !!binding && !binding.preparation && binding.argument === member.owner.args[0] &&
    bindsAmount(member.owner, method.span.end, amount);
}

/** A nominal can select either a Time or a Substance on the same
 * Action. Keep its actual lexical alternative, including its governor. */
function accompanyingArgument(starts: Daughters, time: HpsgSign) {
  const source = time.synsem.cont.eventSelections?.[0];
  if (source?.representation !== "schedule" || source.daughters.length !== 1 ||
      source.daughters[0].relation !== AdviceRelation.With) return;
  const nominal = source.daughters[0].nominal;
  let other: HpsgSign | undefined;
  for (const { sign } of starts[time.span.start] ?? []) {
    if (!sign || sign.span.end !== time.span.end || sign.type !== "event-complement-phrase") continue;
    const event = sign.synsem.cont.eventSelections?.[0];
    if (event?.representation !== "instruction" || event.owner || event.daughters.length !== 1) continue;
    const found = event.daughters[0];
    if (found.relation !== AdviceRelation.With || found.nominal.start !== nominal.start || found.nominal.end !== nominal.end ||
        found.nominal.kind !== "substance" && found.nominal.kind !== "material") continue;
    if (other) return;
    other = sign;
  }
  return other;
}

export function ownsAccompaniment(context: HpsgClauseContext, member: ClinicalMemberInput, d: HpsgSign, actual: HpsgSynsem | NativeUnificationSource): boolean {
  const other = member.accompaniment;
  return !!other && member.time === d && other.span.start === d.span.start && !!member.owner &&
    realizes(context, other.synsem, actual, member.owner, false, true);
}

type Boundary = "coordination" | "alternative" | "independent" | "sequence" | "adjacent";

/** A directional Event consumes its adjacent modifier before the
 * measured operand can close. Both projections require the very
 * same native Event constituent, including in the final conjunct. */
function modifiedTime(context: HpsgClauseContext, starts: Daughters, time: HpsgSign) {
  if (time.synsem.head.schedule?.when?.[0] !== EventTiming.Immediate) return time;
  const edge = displacedTime(starts, time.span.start);
  if (!edge) return time;
  const combine = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine;
  const selected = combine(edge.modifier, edge.phrase);
  return selected?.synsem.head.schedule?.when?.length ? selected : undefined;
}

/** A bare numeral can also be part of a measured Event. Ask the
 * ordinary Event construction to discharge that argument. Competing
 * head or nominal selections stay on the agenda. */
function measuredActivity(context: HpsgClauseContext, starts: Daughters, measure: HpsgSign) {
  const rule = EVENT_CONSTITUENT_PHRASE_RULE;
  const right = orderedRightOperands(rule, context, "port");
  let result: HpsgSign | undefined;
  for (const { sign } of right(measure, starts[measure.span.end])) {
    const head = right.combine(measure, sign);
    if (!head) continue;
    if (measuredClockOf(head)) {
      if (result && !equalStructuredValues(result.synsem, head.synsem)) return;
      result = head;
      continue;
    }
    if (sign.type !== "event-head-sign") continue;
    for (const { sign: noun } of right(head, starts[head.span.end])) {
      if (noun.synsem.cont.eventSyntax?.kind !== "nominal") continue;
      const phrase = right.combine(head, noun);
      if (!phrase) continue;
      if (result || !phrase.synsem.head.schedule?.activityTiming) return;
      result = phrase;
    }
  }
  return result;
}

/** A following administration can close the preceding Event list only
 * when its own selected Site or bound Amount precedes its own Time. */
function independentlyTimedAction(context: HpsgClauseContext, starts: Daughters, at: number): boolean {
  for (const { sign } of starts[at] ?? []) {
    if (sign?.synsem.head.method?.headClass !== "administration" ||
        sign.synsem.valence.instructionActions?.length !== 1) continue;
    const frame = sign.synsem.valence.instructionActions[0];
    if (frame.polarity || frame.modality || frame.span.start !== context.tokens[at].sourceStart) continue;
    const argument = frame.args.find(a => a.role === AdviceArgumentRole.Site)?.span ??
      frame.args.find(a => a.role === AdviceArgumentRole.Amount && a.span &&
        starts[sign.span.end]?.some(({ sign: amount }) => {
          const dose = amount?.synsem.head.dose, binding = dose?.actionBinding;
          return amount && dose?.unit && binding && !binding.preparation &&
            selectedActionOrigin(binding.frame) === selectedActionOrigin(frame) &&
            context.tokens[amount.span.start].sourceStart === a.span!.start &&
            context.tokens[amount.span.end - 1].sourceEnd === a.span!.end;
        }))?.span;
    if (!argument) continue;
    const time = frame.args.find(a => a.role === AdviceArgumentRole.Time && a.span && a.span.start >= argument.end)?.span;
    if (!time) continue;
    for (let i = sign.span.end; i < context.limit && context.tokens[i].sourceStart < time.end; i++) {
      if (context.tokens[i].sourceStart < argument.end) continue;
      for (const { sign: point } of starts[i] ?? []) {
        if (!point) continue;
        const schedule = point.synsem.head.schedule;
        if (!schedule?.when?.length && !schedule?.timeOfDay?.length) continue;
        if (context.tokens[point.span.end - 1].sourceEnd === time.end) return true;
      }
    }
  }
  return false;
}

/** Retain the governor on every conjunct. A bare evening or meal
 * can be a nominal under the same governor as the preceding position. */
function coordinatedActionTime(context: HpsgClauseContext, starts: Daughters, first: HpsgSign,
  owner: AdviceFrame, measured = false): HpsgSign | undefined {
  // Bare consecutive dayparts have no linking token. Retain a following
  // preposed Event for its own administration, even at a zero-width link.
  if (measured && !owner.polarity && !owner.modality && first.type === "schedule-sign") {
    const next = starts[first.span.end]?.find(d => d.sign?.synsem.head.schedule?.when?.length)?.sign;
    if (next?.type === "schedule-sign" && !starts[next.span.end]?.some(d => d.sign?.synsem.head.method)) {
      const left = selectedEventPart(starts, first), right = selectedEventPart(starts, next);
      if (left && right) {
        const combine = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine;
        const pair = combine(left, right);
        if (pair?.synsem.head.schedule?.when?.length === 2 && !pair.warnings?.length) return pair;
      }
    }
  }
  const initial = selectedEventPart(starts, first);
  const phrase = initial && coordinatedTime(context, starts, initial, owner);
  if (phrase && independentlyTimedAction(context, starts, phrase.span.end)) return phrase;
}

// A coordinated Event can select its Calendar after the Action
// has selected each Time nominal. Follow those arguments in order,
// retaining the lexical daughters for projection and the coordinated
// phrase for actual unification.
function calendarEvents(context: HpsgClauseContext, starts: Daughters, first: HpsgSign,
  args: AdviceFrame["args"]): HpsgSign[] | undefined {
  if (first.type !== "event-complement-phrase" ||
      !starts[first.span.end]?.some(d => d.sign?.type === "event-coordinator-sign")) return;
  const parts: HpsgSign[] = [];
  let position = first;
  for (const arg of args) {
    if (arg.role !== AdviceArgumentRole.Time) continue;
    if (parts.length) {
      const marker = starts[position.span.end]?.find(d => d.sign?.type === "event-coordinator-sign")?.sign;
      const syntax = marker?.synsem.cont.eventSyntax;
      if (!marker || syntax?.kind !== "connector" || syntax.coordination !== "conjunction") return;
      const next = starts[marker.span.end]?.find(d => d.sign?.type === "event-complement-phrase")?.sign;
      if (!next) return;
      parts.push(marker);
      position = next;
    }
    if (!arg.span || !selectedTimeDaughter(starts, position)) return;
    const nominal = position.synsem.cont.eventSelections![0].daughters[0].nominal;
    if (arg.span.start !== context.tokens[nominal.start].sourceStart ||
        arg.span.end !== context.tokens[nominal.end - 1].sourceEnd) return;
    parts.push(position);
  }
  const end = position.span.end;
  if (parts.length > 1 && starts[end]?.some(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax)) &&
      starts[end + 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek)) return parts;
}

// A single Clock can already realize every selected Time. Only
// then may a separate governed Calendar supply its own weekdays.
function allClockArguments(time: HpsgSign, args: AdviceFrame["args"]): boolean {
  const clocks = time.synsem.valence.temporal?.clocks;
  const slots = clocks?.length === 1 && clocks[0].arguments;
  if (!slots || slots.length < 2 || slots.length !== time.synsem.head.schedule?.timeOfDay?.length) return false;
  let i = 0;
  for (const arg of args) if (arg.role === AdviceArgumentRole.Time) {
    const slot = slots[i++];
    if (!arg.span || !slot?.span || slot.span.start !== arg.span.start || slot.span.end !== arg.span.end ||
        slot.normalized !== arg.normalized) return false;
  }
  return i === slots.length;
}

function accompaniesTime(first: HpsgSign, next: HpsgSign): boolean {
  const left = first.synsem.cont.eventSelections, right = next.synsem.cont.eventSelections;
  return left?.length === 1 && right?.length === 1 && timedAccompaniment(left[0], right[0]);
}

export function atClauseEnd(starts: Daughters, end: number, limit: number): boolean {
  return end === limit || !!starts[end]?.length &&
    starts[end]!.every(row => row.sign && terminalDelimiter(row.sign) && row.sign.span.end === limit);
}

export type ClinicalMemberInput = Readonly<Pick<Administration,
  "start" | "end" | "owner" | "marker" | "link" | "time" | "openSite" | "accompaniment" | "groupBound" | "prn" | "prohibition" | "sharedSchedule" | "calendarList" | "eventList" | "eventGovernor">> & {
  readonly daughters: readonly HpsgSign[];
  /** Alternative readings of a boundary stay live beside the signed operand. */
  readonly competing?: readonly HpsgSign[];
  readonly antecedent?: ClinicalMemberInput;
};

/** Inside a measured prohibition, an Amount, a cadence, a coordinated
 * Clock and an Event can have many local readings. They all depend on
 * the same negative predicate. Retain the actual temporal daughters and
 * the right edge up to which each can compose independently. */
function prohibitedMember(context: HpsgClauseContext, starts: Daughters, marker: HpsgSign | undefined,
  sign: HpsgSign): Administration | undefined {
  const { instructionActions, instructionDirectives } = sign.synsem.valence;
  let owner = sign.prohibitedAlternative ?? instructionActions?.[0];
  if (!owner || !sign.prohibitedAlternative && (owner.polarity !== AdvicePolarity.Negate ||
      !instructionDirectives?.some(d => d.explicit && d.frame === owner))) return;
  const start = sign.span.start;
  let end = start;
  const measured = (frame: AdviceFrame) => frame.args.some(a =>
    a.role === AdviceArgumentRole.Amount && a.quantity && a.span);
  // The negative predicate and its measured alternative can have
  // separate lexical signs. Keep the Action binding that supplies
  // the Amount rather than treating the alternative as a fresh dose.
  let limit = sign.span.end;
  let preceding: HpsgSign | undefined;
  if (!measured(owner)) {
    // A separate frequency can close the negative head before its
    // measured alternative. It stays on that first Action.
    preceding = starts[sign.span.end]?.find(d => d.sign?.synsem.head.schedule?.frequency)?.sign;
    const link = starts[preceding?.span.end ?? sign.span.end]?.find(d => d.sign?.type === "connector-sign" &&
      memberBoundary(d.sign) === "alternative")?.sign;
    const next = link && starts[link.span.end]?.find(d => d.sign?.synsem.head.method)?.sign;
    const action = next?.synsem.valence.instructionActions?.[0];
    if (!next || !action || action.polarity || !measured(action)) return;
    const amount = starts[next.span.end]?.find(d => {
      const binding = d.sign?.synsem.head.dose?.actionBinding;
      return binding && selectedActionOrigin(binding.frame) === selectedActionOrigin(action);
    })?.sign;
    if (!amount) return;
    limit = amount.span.end;
    owner = action;
  }
  while (end < limit && context.tokens[end].sourceStart < owner.span.end) end++;
  // A signed Action can already own its temporal arguments. Its
  // selected Schedule slots still have to compose with that actual
  // head before the trailing condition selects its scope.
  if (end === sign.span.end && !sign.prohibitedAlternative) {
    let last = end;
    for (const slot of sign.selectedScheduleDaughters ?? []) {
      if (slot.span.end > context.limit || !owner.args.some(a =>
          a.role === AdviceArgumentRole.Time && a.span && a.span.start >= slot.sourceRange.start &&
          a.span.end <= slot.sourceRange.end)) return;
      // A calendar can already lie inside the signed head, as when
      // the same Action owns a preceding clock range. Count it once.
      if (slot.span.start === last) last = slot.span.end;
      else if (slot.span.start < start || slot.span.end > end) return;
    }
    // A selected Time can itself carry coordinated qualifiers. Its
    // lexical slot starts the list, the signed arguments give its extent.
    const selectedTime = last > end;
    if (owner.args.some(a => a.role === AdviceArgumentRole.Time && a.span?.end === owner.span.end))
      while (last < context.limit && context.tokens[last].sourceStart < owner.span.end) last++;
    // A signed measure owns its Time up to a disjunction or a
    // separately bound administration. Leave the link and the right
    // operand outside this dependency for polarity and guard selection.
    if (context.tokens[last - 1].sourceEnd === owner.span.end &&
        (starts[last]?.some(d => d.sign?.synsem.valence.instructionCondition ||
          d.sign?.type === "connector-sign" && (memberBoundary(d.sign) === "alternative" ||
            followingMeasuredAction(starts, d.sign))) ||
         selectedTime && (last === context.limit || starts[last]?.some(({ sign: tail }) =>
           tail?.span.end === context.limit && terminalDelimiter(tail)))))
      return { start, end: last, marker, link: marker && memberBoundary(marker), owner, daughters: [sign],
        prohibition: Array(last - start).fill(last) };
  }
  if (end <= start || context.tokens[end - 1].sourceEnd !== owner.span.end) return;
  const daughters = [sign], through: number[] = [];
  if (preceding) {
    daughters.push(preceding);
    while (through.length < preceding.span.end - start) through.push(preceding.span.end);
  }
  function seal() {
    while (through.length < end - start) through.push(end);
  }
  const cadence = starts[end]?.find(d => d.sign?.synsem.head.schedule?.frequency)?.sign;
  if (!cadence) return;
  daughters.push(cadence);
  end = cadence.span.end;
  seal();
  // Consecutive temporal daughters keep the same negative governor.
  // Retain each nominal for the ownership proof. The coordination
  // rules decide whether these positions accumulate or remain a choice.
  function positions(field: "timeOfDay" | "dayOfWeek"): boolean {
    const first = end;
    for (;;) {
      const link = starts[end]?.find(d => d.sign?.type === "connector-sign" && d.sign.synsem.cont.coordinationMarker)?.sign;
      const position = link && starts[link.span.end]?.find(d => d.sign?.synsem.head.schedule?.[field]?.length)?.sign;
      if (!position) break;
      daughters.push(position);
      end = position.span.end;
    }
    return end > first;
  }
  let timed = false;
  while (end < context.limit) {
    let adjunct: HpsgSign | undefined;
    for (const { sign: d } of starts[end] ?? []) if (d?.synsem.head.schedule &&
        (!adjunct || d.span.end > adjunct.span.end)) adjunct = d;
    if (adjunct) {
      daughters.push(adjunct);
      end = adjunct.span.end;
    }
    let choice = false;
    if (adjunct?.synsem.head.schedule?.timeOfDay?.length) {
      timed = true;
      choice = positions("timeOfDay");
    }
    // A weekday can qualify a single Clock jointly. A choice first
    // closes its own list and then selects the common Calendar.
    if (!adjunct || !choice && adjunct.synsem.head.schedule?.timeOfDay?.length) {
      const prep = starts[end]?.find(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax))?.sign;
      const day = prep && starts[prep.span.end]?.find(d => d.sign?.synsem.head.schedule?.dayOfWeek?.length)?.sign;
      if (day) {
        daughters.push(day);
        end = day.span.end;
      } else if (!adjunct) break;
    }
    // Calendar and Clock can jointly fill the same Time argument
    // in either order. Keep both readings of the modifier available.
    const prior = daughters[daughters.length - 1].synsem.head.schedule;
    // A weekday and a clock both qualify the signed cadence. The
    // selected negative action must own each retained Time argument.
    if (prior?.dayOfWeek?.length) {
      timed = true;
      choice = positions("dayOfWeek") || choice;
    }
    if (!choice && starts[end]?.some(({ sign }) => {
      const next = sign?.synsem.head.schedule;
      return prior?.dayOfWeek?.length && next?.timeOfDay?.length ||
        prior?.timeOfDay?.length && next?.dayOfWeek?.length;
    })) continue;
    seal();
    // A following modifier can still select the coordinated predicate
    // or the entire administration. Close only through its Clock list.
    if (choice && limit > sign.span.end) break;
  }
  if (!timed || end < sign.span.end) return;
  return { start, end, marker, link: marker && memberBoundary(marker), owner, daughters, prohibition: through };
}

/** Positive lexical incidences for the signed member relation. A local
 * binding survives an open suffix, missing neighbour or unresolved link.
 * There is no negative inference from a gap. Use only signs already on
 * the agenda, including any registered readings. */
export function clinicalMemberInputs(context: HpsgClauseContext, starts: Daughters): readonly ClinicalMemberInput[] {
  const inputs: Administration[] = [];
  let eventHeads: Map<number, HpsgSign> | undefined;
  const incoming: (HpsgSign | null | undefined)[] = [];
  for (let at = 0; at < context.limit;) {
    if (!starts[at]?.some(({ sign }) => sign?.synsem.head.method || sign?.synsem.head.dose?.unit)) {
      // A marker can have an unresolved left neighbour. Retain its
      // actual right edge without inferring a recipient across a gap.
      let warning: Administration | undefined;
      for (const { sign } of starts[at] ?? []) {
        const syntax = sign?.synsem.cont.eventSyntax;
        if (sign && syntax?.kind === "head" && syntax.heads.some(h => h.relation === "before" || h.relation === "after"))
          (eventHeads ??= new Map()).set(sign.span.end, sign);
        if (sign?.type === "instruction-sign" && (incoming[at] || at === 0 ||
            // The preceding member itself supplies the left boundary
            // of an adjacent explicit negative directive.
            incoming[at] === undefined && inputs[inputs.length - 1]?.end === at &&
              (!sign.prohibitedAlternative || !starts[at]?.some(d => d.sign?.type === "connector-sign" && memberBoundary(d.sign))))) {
          warning = prohibitedMember(context, starts, incoming[at] ?? undefined, sign);
          if (warning) break;
        }
        if (sign?.type !== "connector-sign" || !memberBoundary(sign)) continue;
        const end = sign.span.end;
        incoming[end] = incoming[end] === undefined ? sign : null;
      }
      if (warning) {
        inputs.push(warning);
        at = warning.end;
      } else at++;
      continue;
    }
    const before = inputs.length;
    lexicalArguments(context, starts, at, undefined, inputs);
    const first = inputs[before], marker = incoming[at];
    if (first?.owner && eventHeads) first.eventGovernor = eventHeads.get(at);
    if (first && marker) {
      first.marker = marker;
      first.link = memberBoundary(marker);
    }
    at = first ? inputs[inputs.length - 1].end : at + 1;
  }
  return inputs;
}

/** An unbound numeral has a Dose range, but no selected argument or
 * Time. The ordinary chart can still rank it against a sealed sequence
 * whose signed Methods each have their own explicit Amount. */
function unboundNumeral(sign: HpsgSign, limit: number): boolean {
  const { head, valence } = sign.synsem;
  const dose = head.dose;
  return sign.type === "dose-sign" && sign.span.end === limit && !!dose &&
    !dose.unit && !dose.range && !dose.comparator && !dose.unresolvedAmount &&
    !dose.clinicalQuantity && !dose.actionBinding && !head.schedule &&
    !valence.prn && !!valence.temporal?.doseRanges?.length;
}

function followingMeasuredAction(starts: Daughters, marker: HpsgSign): boolean {
  const link = memberBoundary(marker);
  if (link !== "coordination" && link !== "sequence") return false;
  for (const { sign } of starts[marker.span.end] ?? []) {
    if (sign?.synsem.head.method?.headClass !== "administration" ||
        sign.synsem.valence.instructionActions?.length !== 1) continue;
    const frame = sign.synsem.valence.instructionActions[0];
    if (frame.polarity || frame.modality) continue;
    for (const { sign: dose } of starts[sign.span.end] ?? [])
      if (dose?.synsem.head.dose?.unit && bindsAmount(selectedActionOrigin(frame), sign.span.end, dose)) return true;
  }
  return false;
}

/** A selected course can have its own conditional Hold before a new
 * measured command. Each lexical predicate is still live, but a Then
 * governed by a separate measured Action cannot mark the earlier Hold
 * or its Time. Its left operand needs the whole signed withholding. */
function measuredSequenceAfterHold(context: HpsgClauseContext, starts: Daughters, at: number, members: Administration[]) {
  const bound = closedCourseDurationAt(context, starts, at, members[members.length - 1].time?.synsem.cont.eventSelections?.[0]);
  if (!bound) return;
  const start = bound.span.end, predicates = starts[start], first = predicates?.[0].sign;
  if (!first || !predicates?.every(({ sign }) => sign?.type === "medication-guard-phrase" &&
      sign.span.end === first.span.end && !!sign.synsem.valence.instructionCondition?.clinicalCondition)) return;
  // Both a marked Action and the corresponding separate introducer
  // can project the command. Require the same end in every reading.
  let edge = -1, lastHead = first.span.end;
  for (let i = first.span.end; i <= lastHead; i++) {
    if (!starts[i]?.length) return;
    for (const { sign } of starts[i]!) {
      if (!sign || sign.warnings?.length) return;
      if (i === first.span.end && sign.type === "connector-sign" && !memberBoundary(sign)) {
        lastHead = sign.span.end;
        continue;
      }
      const holds = sign.synsem.valence.instructionWithholding, hold = holds?.[0];
      const when = hold?.target.when, action = hold?.frame;
      if (sign.type !== "instruction-sign" || !holds || holds.length !== 1 || !hold || !action ||
          hold.adviceOnly || hold.calendarAdviceOnly || hold.requiresNegation ||
          action.predicate.semanticClass !== "withhold-administration" ||
          !when || when.length !== 1 || !equalStructuredValues(hold.target, { when }) ||
          !members.some(m => equalStructuredValues(m.time?.synsem.head.schedule?.when, when)) ||
          action.args.length !== 1 || action.args[0].role !== AdviceArgumentRole.Time ||
          action.args[0].span?.end !== action.span.end) return;
      let last = sign.span.end;
      while (last < context.limit && context.tokens[last].sourceStart < action.span.end) last++;
      if (context.tokens[last - 1].sourceEnd !== action.span.end || edge !== -1 && edge !== last) return;
      edge = last;
    }
  }
  const row = starts[edge], marker = row?.length === 1 && row[0].sign;
  if (!marker || marker.type !== "connector-sign" || memberBoundary(marker) !== "sequence" ||
      !followingMeasuredAction(starts, marker)) return;
  const heads = starts[marker.span.end], head = heads?.length === 1 && heads[0].sign;
  if (!head || head.type !== "method-sign" || starts[head.span.end]?.length !== 1) return;
  // No alternative may absorb the sequence marker or introduce a new
  // clinical head inside the signed predicate or its selected Time.
  for (let i = start; i < edge; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.span.end > edge || i > lastHead && sign.type !== "schedule-sign" &&
        !sign.synsem.cont.eventSyntax) return;
  }
  return { edge, terminalOnset: measuredDayOnset(context, starts, head, starts[head.span.end]![0].sign!) };
}

/** A single temporal daughter can finish the independent successor.
 * Its provisional Object spans just the nominal of this preposition.
 * No competing role may cross that boundary. Keep all local derivations
 * of the measured Action and the complete onset in their original order. */
function measuredDayOnset(context: HpsgClauseContext, starts: Daughters, head: HpsgSign, amount: HpsgSign): boolean {
  const at = amount.span.end, { tokens, limit } = context;
  const action = head.synsem.valence.instructionActions![0];
  const binding = amount.synsem.head.dose?.actionBinding;
  const nominal = action.args.find(a => a.role === AdviceArgumentRole.Object);
  if (at + 1 >= limit || action.span.end !== tokens[limit - 1].sourceEnd || action.args.length !== 2 ||
      head.synsem.head.method?.procedureHead || head.synsem.head.method?.doseReference ||
      !binding || !action.args.some(a => a === binding.argument) || binding.preparation ||
      !nominal?.relation || nominal.quantity || !unannotatedCoordinatedArgument(nominal) ||
      nominal.span?.start !== tokens[at + 1].sourceStart || nominal.span.end !== action.span.end) return false;
  let onset = false, governor = false;
  for (let i = at; i < limit; ++i) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return false;
    const temporal = sign.synsem.valence.temporal;
    if (i === at && sign.type === "schedule-sign" && sign.span.end === limit &&
        temporal?.singleDayOnset && temporal.dayOnset && !temporal.dayOnset.event &&
        temporal.dayOnset.sourceRange.start === tokens[at].sourceStart &&
        temporal.dayOnset.sourceRange.end === action.span.end) {
      if (onset) return false;
      onset = true;
    } else if (i === at) {
      if (sign.span.end !== i + 1) return false;
      if (sign.type === "connector-sign" && !memberBoundary(sign)) continue;
      const syntax = sign.synsem.cont.eventSyntax;
      if (syntax?.kind !== "head" || syntax.heads.length !== 1 ||
          syntax.heads[0].argumentRelation !== nominal.relation) return false;
      governor = true;
    } else if (sign.type !== "event-modifier-sign") return false;
  }
  return onset && governor;
}

function memberBoundary(sign: HpsgSign): Boundary | undefined {
  const link = sign.synsem.cont.coordinationMarker;
  if (link?.sourceRange && !link.implicit)
    return link.coordination === "disjunction" ? "alternative" : "coordination";
  const actions = sign.synsem.cont.instructionRelationMarkers;
  if (actions?.length === 1 && actions[0].kind === AdviceRelation.Then)
    return !actions[0].implicit ? "sequence" : link?.implicit ? "adjacent" : "independent";
}

function retainedAdviceOnly(sign: HpsgSign): boolean {
  const s = sign.synsem;
  const scopes = s.cont.scopedAdministrations, actions = s.valence.instructionActions;
  return !s.cont.clinicalAdjunct && !s.head.method && !s.head.dose && !s.head.schedule &&
    scopes?.length === 1 && !scopes[0].condition.boundWithholdingActions?.length &&
    actions?.length === 1 && scopes[0].condition.frames.length === 1 &&
    selectedActionOrigin(scopes[0].condition.frames[0]) === selectedActionOrigin(actions[0]) &&
    !s.valence.instructionCondition && !s.valence.prn && !s.cont.eventSelections?.length &&
    !s.nonlocal?.scopeRequirements?.length;
}

/** Free text can have an explicit administration attachment without an
 * Action of its own. Keep the full lexical sign and require that no
 * competing daughter can start within its source range. */
function localInstruction(starts: Daughters, at: number, beforeTime = false): HpsgSign | undefined {
  const row = starts[at];
  const sign = row?.length === 1 ? row[0].sign :
    beforeTime ? row?.find(d => d.sign?.type === "instruction-sign")?.sign : undefined;
  if (sign && row?.some(({ sign: other }) => other !== sign &&
      (other?.synsem.cont.eventSyntax?.kind !== "modifier" || other.span.end !== sign.span.end))) return;
  if (!sign || !opaqueLocalInstruction(sign, at)) return;
  for (let i = at + 1; i < sign.span.end; i++) if (starts[i]?.length) return;
  return sign;
}

function opaqueLocalInstruction(sign: HpsgSign, at: number): boolean {
  if (sign.type !== "instruction-sign" || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - at || sign.synsem.nonlocal?.scopeRequirements?.length) return false;
  const { head, valence, cont } = sign.synsem;
  const instructions = valence.instructions, text = instructions?.[0];
  return instructions?.length === 1 && !!text?.text && text.attachment === "administration" &&
    !text.frames?.length && !!text.evidence?.length && equalStructuredValues(head, {}) &&
    equalStructuredValues(valence, { instructions }) && equalStructuredValues(cont, { clauseKind: cont.clauseKind }) &&
    equalStructuredValues(text, { text: text.text, attachment: text.attachment, evidence: text.evidence,
      frames: text.frames });
}

function courseBoundary(sign: HpsgSign) {
  const clinical = sign.synsem.cont.clinicalAdjunct;
  return clinical?.courseStart ?? clinical?.courseEnd;
}

/** A local course boundary owns its actual lexical head. A connector
 * for just that head is neither another Argument nor an exterior edge. */
function boundaryHead(rival: HpsgSign, boundary: HpsgSign): boolean {
  if (rival.type !== "connector-sign" || rival.tokens.length !== 1 || rival.tokens[0] !== boundary.tokens[0] ||
      rival.span.end >= boundary.span.end || rival.warnings?.length) return false;
  const { head, valence, cont, nonlocal } = rival.synsem;
  if (!equalStructuredValues(head, {}) || !equalStructuredValues(valence, {}) ||
      nonlocal && !equalStructuredValues(nonlocal, {})) return false;
  if (equalStructuredValues(cont, {})) return true;
  const markers = cont.instructionRelationMarkers, marker = markers?.[0], token = rival.tokens[0];
  return boundary.synsem.cont.clinicalAdjunct?.courseEnd?.anchor === "coded-event" &&
    markers?.length === 1 && marker?.kind === AdviceRelation.Until && !marker.implicit &&
    marker.sourceRange.start === token.sourceStart && marker.sourceRange.end === token.sourceEnd &&
    equalStructuredValues(cont, { instructionRelationMarkers: markers });
}

/** Keep the complete original sign available to the local measured
 * receiver; never let a covered lexical head stand for its whole bound. */
function localCourseBoundary(starts: Daughters, at: number, closesMember: (end: number) => boolean): HpsgSign | undefined {
  const sign = sole(starts[at], candidate => !!courseBoundary(candidate) &&
    candidate.span.start === at && candidate.consumedTokenIndices.length === candidate.span.end - at &&
    !!directCourseResultRange(candidate));
  if (!sign || !closesMember(sign.span.end)) return;
  // A coextensive opaque instruction is a view of the same adjunct.
  // A separately licensed daughter at this edge keeps ordinary selection.
  for (const { sign: rival } of starts[at] ?? []) {
    if (!rival || rival === sign) continue;
    if (!boundaryHead(rival, sign) &&
        (rival.span.end !== sign.span.end || !opaqueLocalInstruction(rival, at))) return;
  }
  return sign;
}

function ownsLocalCourseBoundary(original: HpsgSign, selected: HpsgSynsem): boolean {
  const bound = original.synsem.cont.clinicalAdjunct;
  const actual = selected.cont.clinicalAdjunct;
  return !!bound && !!actual && (bound.courseStart
    ? actual.courseStart === bound.courseStart : !!bound.courseEnd && actual.courseEnd === bound.courseEnd) &&
    actual.localRanges.some(range => equalStructuredValues(range, bound.localRanges[0]));
}

/** A marked conditional following a measured command can select its
 * own predicate before another independent command begins. The native
 * condition, its target Action and the link must all be local. Keep an
 * explicit selector (e.g. a different time or site) on the outer rule. */
function postposedModifier(context: HpsgClauseContext, starts: Daughters, edge: HpsgSign | undefined,
  unify: HpsgPhraseRule<HpsgClauseContext>, previous: boolean,
  predicates: (action: HpsgSign) => readonly { sign: HpsgSign }[]) {
  if (!edge) return;
  const choices: HpsgSign[] = [];
  for (const { sign: action } of starts[edge.span.end] ?? []) {
    if (action?.synsem.valence.instructionActions?.length !== 1) continue;
    for (const { sign: guard } of predicates(action)) {
      if (!guard?.synsem.valence.instructionCondition?.clinicalCondition) continue;
      const last = guard.span.end;
      if (!starts[last]?.some(d => d.sign && memberBoundary(d.sign) === "independent") &&
          !(previous && atClauseEnd(starts, last, context.limit))) continue;
      const scoped = registeredNativeDaughter(unify, context, action, guard);
      if (!scoped) continue;
      const signed = registeredNativeDaughter(markedAdjunctRule(), context, edge, scoped);
      if (!signed) continue;
      const { cont, valence } = signed.synsem;
      const condition = cont.scopedAdministrations?.[0]?.condition;
      if (!condition?.predicateDaughter?.clinicalCondition || cont.scopedAdministrations?.length !== 1 ||
          condition.sourceStart !== context.tokens[guard.span.start].sourceStart ||
          condition.sourceEnd !== context.tokens[guard.span.end - 1].sourceEnd ||
          condition.targetStart !== context.tokens[action.span.start].sourceStart ||
          condition.targetEnd !== context.tokens[action.span.end - 1].sourceEnd ||
          signed.consumedTokenIndices.length !== signed.span.end - edge.span.start ||
          signed.synsem.nonlocal?.scopeRequirements?.length || valence.prn || valence.instructionActions?.length !== 1)
        return;
      const target = cont.clinicalAdjunct?.conditionTarget;
      const bound = condition.boundWithholdingActions;
      if (target) {
        if (!cont.clinicalAdjunct?.condition || bound?.length !== 1 ||
            selectedActionOrigin(bound[0]) !== selectedActionOrigin(valence.instructionActions[0]) ||
            !equalStructuredValues(target, { sourceActionRanges: [{ start: condition.targetStart, end: condition.targetEnd }] }))
          return;
      // The implicit link can add a program boundary. Establish the
      // absence of a medication target on the actual unmarked daughter.
      } else if (!condition.safety || !retainedAdviceOnly(scoped)) return;
      if (choices.length && !sameLocalCondition(choices[0], signed.synsem)) return;
      choices.push(signed);
    }
  }
  return choices.length ? uniqueIndependentMaximum(choices) : undefined;
}

function sameLocalCondition(modifier: HpsgSign, actual: HpsgSynsem): boolean {
  const expected = modifier.synsem.cont.scopedAdministrations![0].condition;
  const scope = actual.cont.scopedAdministrations;
  if (scope?.length !== 1) return false;
  const selected = scope[0].condition;
  return selected.targetStart === expected.targetStart && selected.targetEnd === expected.targetEnd &&
    selected.sourceStart === expected.sourceStart && selected.sourceEnd === expected.sourceEnd &&
    selected.frames.length === 1 && expected.frames.length === 1 &&
    selectedActionOrigin(selected.frames[0]) === selectedActionOrigin(expected.frames[0]) &&
    equalStructuredValues(selected.predicate, expected.predicate) &&
    equalStructuredValues(selected.predicateDaughter?.clinicalCondition, expected.predicateDaughter?.clinicalCondition) &&
    equalStructuredValues(selected.boundWithholdingActions, expected.boundWithholdingActions);
}

/** An overt measured Action followed by bare alternative Clocks owns
 * the shared Amount. Keep the postposed Need outside its clock list
 * until the utterance has resolved the actual incoming link. */
function clockChoiceNeed(starts: Daughters, members: readonly Administration[], at: number, limit: number) {
  const last = members[members.length - 1], donor = last.antecedent;
  if (!donor || at >= limit || !donor.owner || !donor.daughters.some(d => d.synsem.valence.site?.coding?.code)) return;
  // Read either registered postfix Need, rather than its language's
  // surface connector. Only the original Utterance scope may assign it.
  const need = sole(starts[at], sign => {
    const condition = sign.synsem.valence.instructionCondition, prn = sign.synsem.valence.prn;
    if (condition) return !!condition.prnReading?.conditional && !condition.clinicalGuard &&
      !!condition.predicate && condition.relation === AdviceRelation.When && !condition.alternative;
    return sign.type === "prn-sign" && !!prn?.enabled && !prn.conditional && !!prn.authoredNeed;
  });
  const condition = need?.synsem.valence.instructionCondition;
  const range = condition?.prnReading?.sourceRange ?? need?.synsem.valence.prn?.sourceRange;
  if (!need || !range || !atClauseEnd(starts, need.span.end, limit) ||
      range.start !== need.tokens[0].sourceStart || range.end !== need.tokens[need.tokens.length - 1].sourceEnd)
    return;
  for (const { sign } of starts[at] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    if (sign === need || sign.type === "connector-sign" && !sign.synsem.cont.coordinationMarker) continue;
    if (!condition || sign.type !== "medication-guard-phrase" || sign.span.end !== need.span.end ||
        sign.synsem.valence.instructionCondition?.relation !== condition.relation) return;
  }
  let found = false;
  for (const member of members) {
    const { owner, time, daughters, antecedent, link } = member;
    if (!time || time.synsem.head.schedule?.timeOfDay?.length !== 1 ||
        time.synsem.valence.temporal?.clocks?.length !== 1 || time.synsem.valence.temporal.clocks[0].relation ||
        member.prn || member.groupBound || member.postposed || member.accompaniment || openArgument(member) ||
        time !== daughters[daughters.length - 1]) return;
    if (found) {
      if (link !== "alternative" || antecedent !== donor || owner || daughters.length !== 1) return;
    } else {
      if (antecedent || !owner || owner.polarity || owner.modality || owner.force !== AdviceForce.Sequence ||
          link && link !== "adjacent" && link !== "coordination" && link !== "alternative" ||
          !daughters[0].synsem.head.method || !daughters.some(d => d.synsem.head.dose?.actionBinding) ||
          daughters.some(d => d !== time && !d.synsem.head.method && !d.synsem.head.dose && !d.synsem.valence.site)) return;
      if (member === donor) found = true;
    }
  }
  return found ? need : undefined;
}

/** A selected Site can occupy the same lexical entrance as a Method.
 * Match the actual neighboring Amount, not a surface name for the Site. */
function siteMeasureEntrance(starts: Daughters, start: number): HpsgSign | undefined {
  let site: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    if (!sign?.synsem.valence.site?.range || sign.synsem.head.dose ||
        !starts[sign.span.end]?.some(({ sign: next }) => next?.synsem.head.dose?.unit &&
          !next.synsem.head.dose.actionBinding?.preparation)) continue;
    if (site) return;
    site = sign;
  }
  return site;
}

/** A bare Amount inside its same governed measured nominal is not a
 * second reading. The complete constituent must retain the very same
 * Amount of the original positive Action, at its original source span. */
function sameMeasuredNominalAmount(amount: HpsgSign, nominal: HpsgSign, owner: AdviceFrame): boolean {
  const proof = selectedMeasuredAmountNominal(nominal);
  const direct = amount.synsem.head.dose?.actionBinding, selected = nominal.synsem.head.dose?.actionBinding;
  const range = direct?.argument.span;
  return !!proof && amount.type === "dose-sign" && amount.span.start === nominal.span.start &&
    amount.span.end < nominal.span.end && !!direct && !direct.preparation && !direct.administration &&
    direct.argument === selected?.argument && selectedActionOrigin(direct.frame) === owner &&
    selectedActionOrigin(selected.frame) === owner &&
    !!range && range.start === amount.tokens[0]?.sourceStart &&
    range.end === amount.tokens[amount.tokens.length - 1]?.sourceEnd &&
    !amount.warnings?.length && !nominal.warnings?.length && !amount.synsem.nonlocal?.scopeRequirements?.length &&
    !nominal.synsem.nonlocal?.scopeRequirements?.length && !nominal.synsem.cont.guard &&
    !nominal.synsem.cont.condition && !nominal.synsem.head.schedule && !nominal.synsem.valence.site;
}

/** A lexical instruction view may cover the same positive Action and
 * measured Object as its original Method/Amount daughters. Only their
 * shared native governor and whole selected Object certify equivalence. */
/** Find an exact typed relative Event using the original local
 * registered relation. Distinct coextensive results remain competing. */
function localActivityDaughter(starts: Daughters, start: number,
  combine: (left: HpsgSign, right: HpsgSign) => HpsgSign | undefined): HpsgSign | undefined | null {
  let selected: HpsgSign | undefined;
  for (const { sign: head } of starts[start] ?? []) {
    if (!head || head.synsem.cont.eventSyntax?.kind !== "head") continue;
    for (const { sign: nominal } of starts[head.span.end] ?? []) {
      if (nominal?.synsem.cont.eventSyntax?.kind !== "nominal") continue;
      const candidate = combine(head, nominal), events = candidate?.synsem.cont.eventSelections;
      if (!candidate || candidate.consumedTokenIndices.length !== candidate.span.end - start ||
          candidate.synsem.head.schedule?.activityTiming?.length !== 1 ||
          events?.length !== 1 || events[0].owner || events[0].daughters.length !== 1 ||
          events[0].daughters[0].unresolved || !events[0].daughters[0].nominal.temporalActivity) continue;
      if (selected && (!equalStructuredValues(selected.synsem.head.schedule, candidate.synsem.head.schedule) ||
          selected.span.end !== candidate.span.end)) return null;
      selected ??= candidate;
    }
  }
  return selected;
}

function sameMeasuredInstructionBody(instruction: HpsgSign, method: HpsgSign,
  starts: Daughters, owner: AdviceFrame,
  combine: (left: HpsgSign, right: HpsgSign) => HpsgSign | undefined): boolean {
  const { head, valence, cont, nonlocal } = instruction.synsem, actions = valence.instructionActions;
  if (instruction === method || instruction.type !== "instruction-sign" || method.type !== "method-sign" ||
      instruction.span.start !== method.span.start || instruction.span.end <= method.span.end ||
      instruction.warnings?.length || instruction.selectedScheduleDaughters?.length ||
      nonlocal && Object.keys(nonlocal).length || Object.keys(head).length ||
      actions?.length !== 1 || selectedActionOrigin(actions[0]) !== owner ||
      actions[0].polarity || actions[0].modality ||
      Object.keys(valence).some(k => k !== "instructionActions" && k !== "instructionDirectives" && k !== "instructions") ||
      Object.keys(cont).some(k => k !== "clauseKind")) return false;
  const rendering = valence.instructions;
  if (rendering?.length) {
    const frame = actions[0], view = rendering[0], ranges = view.evidence?.[0]?.spans;
    if (rendering.length !== 1 || view.attachment !== "independent" ||
        view.frames?.length !== 1 || selectedActionOrigin(view.frames[0]) !== owner ||
        view.evidence?.length !== 1 || ranges?.length !== 1 ||
        ranges[0].start !== frame.span.start || ranges[0].end !== frame.span.end) return false;
  }
  for (const { sign: nominal } of starts[method.span.end] ?? []) {
    if (!nominal || nominal.span.end > instruction.span.end || !selectedMeasuredAmountNominal(nominal)) continue;
    const binding = nominal.synsem.head.dose?.actionBinding;
    if (!binding || selectedActionOrigin(binding.frame) !== owner ||
        actions[0].args.indexOf(binding.argument) < 0 || !binding.nominal ||
        actions[0].args.indexOf(binding.nominal) < 0) continue;
    if (nominal.span.end === instruction.span.end) return true;
    // The instruction view can also span the same local relative Event.
    // Its verb nominal is an actual Argument of this same positive Action.
    const timing = localActivityDaughter(starts, nominal.span.end, combine);
    const event = timing?.synsem.cont.eventSelections?.[0]?.daughters[0];
    if (!timing || timing.span.end !== instruction.span.end || !event?.nominal.argument?.span) continue;
    const target = event.nominal.argument.span;
    if (actions[0].args.some(argument => argument.role === AdviceArgumentRole.Activity &&
        argument.relation === event.relation && argument.span?.start === target.start &&
        argument.span.end === target.end)) return true;
  }
  return false;
}

/** A marked distributive Amount retains its own interior selected
 * quantity, not a same-valued sibling of another governing Action. */
export function sameDistributiveAmount(marked: HpsgSign, interior: HpsgSign): boolean {
  const dose = marked.synsem.head.dose, bound = dose?.actionBinding, inner = interior.synsem.head.dose?.actionBinding;
  return marked.type === "head-marker-phrase" && dose?.allocation === "per-target" && !!bound && !!inner &&
    marked.span.start < interior.span.start && marked.span.end === interior.span.end &&
    bound.argument === inner.argument && bound.frame === inner.frame;
}

function lexicalArguments(context: HpsgClauseContext, starts: Daughters, begin: number,
  unify?: HpsgPhraseRule<HpsgClauseContext>, inputs?: Administration[], allowSingle = false, limit = context.limit,
  positionedClocks?: ReturnType<typeof timeOfDayRule>) {
  const members: Administration[] = [];
  let selectedMedium = false, markedAmount = false;
  let dated = false, indicated = false, independentCadence = false, bounded: boolean | undefined, calendar: boolean | undefined;
  let mixed = false, groupedCalendar = false, partition = false, sharedAmount = false;
  let openCourse: HpsgSign | undefined, selectedJuxtaposedClock = false, closedClockContinuation: HpsgSign | undefined;
  let at = begin, marker: HpsgSign | undefined, relation: Boundary | undefined;
  let competingOpaque: HpsgSign[] | undefined;
  let unanchoredSite = false;
  let event: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>["combine"] | undefined;
  function eventMother(left: HpsgSign, right: HpsgSign) {
    return (event ??= orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine)(left, right);
  }
  let right: ReturnType<typeof orderedRightOperands<HpsgClauseContext>> | undefined;
  function predicates(action: HpsgSign) {
    return (right ??= orderedRightOperands(unify!, context, "port"))(action, starts[action.span.end]);
  }
  function preposedTime(start: number): boolean {
    if (!unify) return false;
    for (const { sign } of starts[start] ?? []) {
      if (!sign?.synsem.head.schedule?.when?.length || !starts[sign.span.end]?.some(d =>
          d.sign?.synsem.head.method?.headClass === "administration")) continue;
      if (selectedTimeDaughter(starts, sign)) return true;
    }
    return false;
  }
  // A remaining-day nominal can precede the Method of the next dose.
  // It cannot extend the named Days that supply its antecedent.
  function frontedRemainder(sign: HpsgSign | undefined): boolean {
    return !!unify && !inputs && sign?.synsem.head.schedule?.timingReference === "previous-weekday-complement" &&
      !!starts[sign.span.end]?.some(row => row.sign?.synsem.head.method);
  }
  function opensMember(start: number): boolean {
    return !!starts[start]?.some(({ sign }) => sign?.synsem.head.method || sign?.synsem.head.dose?.unit ||
      frontedRemainder(sign)) || !!unify && !inputs && !!siteMeasureEntrance(starts, start);
  }
  for (;;) {
    const member: Administration = { start: at, end: at, marker, link: relation, daughters: [] };
    let dose: HpsgSign | undefined, time: HpsgSign | undefined, homograph: HpsgSign | undefined;
    let date = false;
    let medium: HpsgSign | undefined;
    let duration = false, days = false, site = false, route = false, localDay = false;
    let cadence: HpsgSign | undefined, exclusion: HpsgSign | undefined;
    const priorExclusion = inputs && members.length && members[members.length - 1].daughters.some(d => d.synsem.cont.clinicalAdjunct);
    const priorCalendar = calendar || priorExclusion && relation === "coordination";
    while (at < limit) {
      const row = starts[at];
      // An unanalysed suffix has no local daughter to bind. Keep an
      // already closed independent interval in the ordinary competition.
      if (!row) {
        if (relation === "independent") break;
        return;
      }
      let actual: HpsgSign | undefined;
      for (const { sign } of row) {
        if (!sign) continue;
        const { head, valence } = sign.synsem;
        const adjunct = inputs && sign.type === "clinical-adjunct-sign" ? sign.synsem.cont.clinicalAdjunct : undefined;
        if (!head.method && !head.dose && !head.route && !head.schedule && !valence.site && !valence.prn &&
            !(adjunct?.excludedWeekdays?.length || adjunct?.excludedDates?.length)) continue;
        if (dose && member.owner && head.dose && row.some(d => d.sign && frequencyCount(sign, d.sign))) continue;
        // A unitless numeral can start a signed Clock or the Course
        // after an elliptical Time. Keep the competing Amount open.
        if (inputs && head.dose && !head.dose.unit && !head.dose.actionBinding && !head.dose.clinicalQuantity &&
            row.some(({ sign: d }) => d && d.span.end > sign.span.end && (d.synsem.head.schedule?.timeOfDay?.length ||
              time && !dose && relation === "alternative" && d.synsem.head.schedule?.duration))) {
          (member.competing ??= []).push(sign);
          continue;
        }
        // A cadence or an alternative Event can contain a shorter
        // projection. The Event factor requires the full signed nominal.
        // Leave competing readings of equal extent unresolved.
        if (actual?.synsem.head.schedule && head.schedule && actual.span.end !== sign.span.end) {
          const a = actual.synsem.head.schedule, b = head.schedule;
          const event = inputs && relation === "alternative" && !member.daughters.length &&
            a.when?.length === 1 && b.when?.length === 1;
          if (!event && (!a.frequency || a.frequency !== b.frequency || a.period !== b.period || a.periodUnit !== b.periodUnit)) return;
          if (actual.span.end < sign.span.end) actual = sign;
          continue;
        }
        // A Site may be homographic with a frequency. Keep its cadence
        // reading open unless another signed frequency excludes it.
        if (actual?.span.end === sign.span.end &&
            (valence.site && actual.synsem.head.schedule || head.schedule && actual.synsem.valence.site)) {
          if (homograph) return;
          homograph = valence.site ? actual : sign;
          if (valence.site) actual = sign;
          continue;
        }
        // A unitless numeral can be the start of the Action's own
        // Duration. Require its signed quantity and complete extent.
        if (actual && time && dose && member.owner && head.schedule?.duration && actual.synsem.head.dose &&
            starts[sign.span.end]?.some(r => r.sign?.synsem.valence.instructionCondition?.prnReading) &&
            selectedCourseDuration(context, starts, time, member.owner) === sign) actual = undefined;
        if (actual && member.owner && !dose) {
          if (sameMeasuredNominalAmount(actual, sign, member.owner)) { actual = sign; continue; }
          if (sameMeasuredNominalAmount(sign, actual, member.owner)) continue;
        }
        if (actual) return;
        actual = sign;
      }
      // A typed local Activity is often an Event head and a nominal on
      // separate native rows. Observe their original registered mother,
      // not a new temporal reading or an unbounded constituent search.
      if (!actual && unify && dose && member.owner) {
        const local = localActivityDaughter(starts, at, eventMother);
        if (local === null) return;
        actual = local;
      }
      // A measured Action can select a governed nominal itself.
      // Require the actual argument and a single instruction reading.
      if (!actual && unify && dose && member.owner && !medium) {
        for (const { sign } of row) {
          if (sign?.type !== "event-complement-phrase") continue;
          const events = sign.synsem.cont.eventSelections;
          if (events?.length !== 1) continue;
          const event = events[0];
          if (event.owner || event.representation !== "instruction" || event.daughters.length !== 1) continue;
          const { nominal, relation } = event.daughters[0];
          if (relation !== AdviceRelation.With || nominal.kind !== "substance" && nominal.kind !== "material" ||
              !nominal.argument || member.owner.args.indexOf(nominal.argument) < 0) continue;
          if (medium) return;
          medium = actual = sign;
        }
      }
      if (positionedClocks && dose?.synsem.head.dose?.unit && !time && actual?.synsem.head.schedule?.timeOfDay) {
        const selected = sole(positionedClocks.match(context, at).map(sign => ({ sign })), sign =>
          sign.span.end > actual!.span.end && !!sign.synsem.head.schedule?.timeOfDay &&
          sign.synsem.head.schedule.timeOfDay.length > actual!.synsem.head.schedule!.timeOfDay!.length);
        if (selected && selected.span.end <= limit) {
          actual = selected;
          selectedJuxtaposedClock = true;
        }
      }
      if (unify && dose && !time && actual?.synsem.head.schedule?.when) {
        actual = modifiedTime(context, starts, actual);
        if (!actual) return;
      }
      const offset = (unify || inputs) && dose && !time && (!actual || actual.synsem.head.dose && !actual.synsem.head.dose.unit) &&
        sole(row, sign => sign.type === "event-measure-sign");
      if (offset) {
        // The registered Time measure is present whether or not the numeral
        // is also a candidate Dose. Require the actual governor and nominal.
        let measured = unify ? measuredActivity(context, starts, offset) : undefined;
        if (member.owner) for (const { sign } of starts[offset.span.end] ?? []) {
          if (sign?.type !== "event-complement-phrase") continue;
          const event = sign.synsem.cont.eventSelections?.[0];
          if (event?.daughters.length !== 1) continue;
          const {nominal, relation} = event.daughters[0];
          const start = context.tokens[nominal.start].sourceStart, end = context.tokens[nominal.end - 1].sourceEnd;
          let owned = false;
          for (const arg of member.owner.args) {
            if (arg.span?.start !== start || arg.span.end !== end ||
                arg.role !== AdviceArgumentRole.Time && !(arg.role === AdviceArgumentRole.Activity &&
                  nominal.argument?.role === arg.role && nominal.argument.conceptId === arg.conceptId &&
                  arg.relation === relation)) continue;
            owned = true;
            break;
          }
          if (!owned) continue;
          const phrase = eventMother(offset, sign);
          // The registered mother consumes the same original measured daughter,
          // whether its Event is an ordinary calendar anchor or a named Activity.
          const measure = offset.synsem.cont.eventSyntax;
          if (!phrase?.synsem.head.schedule || measure?.kind !== "measure" ||
              phrase.synsem.cont.eventSelections?.[0]?.daughters[0]?.quantity !== measure.quantity) continue;
          if (measured && !equalStructuredValues(measured.synsem, phrase.synsem)) return;
          measured ??= phrase;
        }
        if (measured) actual = measured;
      }
      // Within a choice the last measured Day can take a Course
      // before or after it joins the alternatives. Keep both edges
      // live. Additive lists retain their normal parallel bounds.
      if (!time && days && dose && !bounded && !duration && !partition &&
          (mixed || relation === "alternative") && actual?.synsem.head.schedule?.duration) {
        time = member.daughters.find(d => d.synsem.head.schedule?.dayOfWeek?.length);
        if (time) openCourse = actual;
      }
      if (relation === "independent" && dose && member.owner && (time || cadence) &&
          actual && row.length === 1 && unboundNumeral(actual, limit)) break;
      if (days && dose && !time && frontedRemainder(actual)) break;
      if (time && dose && site && member.owner && preposedTime(at)) break;
      if (time && (dose || (inputs || time.type === "event-coordination-phrase") && site && member.owner) &&
          (actual?.synsem.head.method || actual?.synsem.head.dose?.unit)) break;
      // A counted recurrence alone can fill Time. When a governed
      // Event follows, retain the recurrence separately in both the
      // dependency inventory and the measured operand.
      const prior = cadence ?? time;
      if ((unify || inputs) && member.owner && dose && !(cadence && time) &&
          prior?.synsem.valence.temporal?.independentCadence && actual?.synsem.head.schedule?.when &&
          prior.span.end === actual.span.start) {
        const other = accompanyingArgument(starts, actual);
        if (other) {
          member.accompaniment = other;
          cadence = prior;
          time = undefined;
        }
      }
      // Once an independent Measure and Time are present a new temporal
      // dimension may scope over the entire coordination. Keep its own
      // lexical and phrasal readings on the agenda. A repeated local
      // bound (or weekday) belongs to the same slot as its predecessors.
      if (time && marker && (relation === "coordination" || relation === "alternative")) {
        // This Time may still be the local Substance. Resolve both
        // readings before admitting a common temporal modifier.
        if (actual && accompaniesTime(time, actual)) return;
        const schedule = actual?.synsem.head.schedule;
        // The same signed Action may own a With nominal and its
        // counted cadence on either side of a coordinator. Keep both
        // nominal roles open through the measured operand.
        if (dose && member.owner && actual?.synsem.valence.temporal?.independentCadence &&
            !cadence && time.span.end === actual.span.start && (atClauseEnd(starts, actual.span.end, limit) ||
              starts[actual.span.end]?.some(({ sign }) => sign?.type === "connector-sign" &&
                memberBoundary(sign) === relation && opensMember(sign.span.end))))
          member.accompaniment = accompanyingArgument(starts, time);
        // A fronted position can take the weekday selected by its own
        // Site command. Leave any unselected final Calendar open.
        const frontedSite = !priorCalendar && unify && relation === "coordination" && !dose && site &&
          member.daughters[0] === time && member.owner;
        if (frontedSite && schedule?.dayOfWeek) {
          const ranges = schedule.sourceRanges, days = schedule.dayOfWeek;
          if (ranges?.length !== 1 || days.length !== 1 || !frontedSite.args.some(a =>
              a.role === AdviceArgumentRole.Time && a.normalized === days[0] &&
              a.span?.start === ranges[0].start && a.span.end === ranges[0].end)) return;
          localDay = groupedCalendar = true;
        }
        // A right-edge Course can close a complete coordination at
        // a phase boundary. It is not a daughter of the last dose.
        if (actual && schedule?.duration && !bounded && !duration &&
            (partition || opensMember(actual.span.end) || starts[actual.span.end]?.some(({ sign }) =>
              sign?.synsem.cont.instructionRelationMarkers?.[0].kind === AdviceRelation.Then &&
              opensMember(sign.span.end)))) member.groupBound = actual;
        else if (schedule && !(member.accompaniment || (priorCalendar || localDay) && schedule.dayOfWeek || bounded && schedule.duration) ||
            !priorCalendar && !frontedSite && !actual && starts[at + 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek) ||
            actual?.synsem.valence.prn && !member.owner && !independentCadence) break;
      }
      // A separate weekday introducer is consumed by the same native
      // adjacency production. It cannot stand for a competing link.
      if (!actual && starts[at + 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek))
        actual = row.find(d => d.sign?.type === "connector-sign" && d.sign.span.end === at + 1 &&
          !d.sign.synsem.cont.coordinationMarker && !d.sign.synsem.cont.instructionRelationMarkers)?.sign;
      // Give the neutral marker the same local Amount port in a member
      // as in an isolated directive. A discourse link cannot fill it.
      if (!actual && member.owner && !dose && isPerDoseMarker(normalizeTokenLower(context.tokens[at]))) {
        const owner = member.owner;
        if (!starts[at + 1]?.some(({ sign }) => sign && bindsAmount(owner, at + 1, sign))) return;
        for (const { sign } of row) {
          if (!sign || sign.synsem.cont.eventSyntax?.kind === "modifier") continue;
          if (actual || !amountIntroducer(sign) || sign.span.end !== at + 1) return;
          actual = sign;
        }
      }
      // A complete, unanalysed instruction may intervene between the
      // Action's selected Amount and its own signed Time. A coextensive
      // modifier has no Event nominal to its right at the same position.
      if (!actual && unify && !begin && !inputs && member.owner && dose && !time && !member.instruction &&
          (!relation || relation === "independent")) {
        const item = localInstruction(starts, at, true);
        if (item && starts[item.span.end]?.some(d => d.sign?.synsem.head.schedule)) {
          member.instruction = item;
          member.daughters.push(item);
          at = item.span.end;
          continue;
        }
      }
      // A timed Action can close on its own signed indication. Require
      // all its siblings to supply the same slot before accepting it.
      if (!actual && member.owner && time && dose && !member.prn && (indicated || !members.length)) {
        const need = postposedNeed(starts, at, true);
        if (need && (indicated || need.span.end < limit)) {
          indicated = true;
          member.daughters.push(need);
          member.prn = need;
          at = need.span.end;
          break;
        }
      }
      if (!actual) break;
      const { head, valence, cont } = actual.synsem;
      const measuredClock = offset && measuredClockOf(actual);
      const event = cont.eventSelections?.[0];
      const activity = (unify || inputs) && member.owner && event?.representation === "instruction" && event.daughters.length === 1 &&
        event.daughters[0].nominal.kind === "activity" && event.daughters[0].nominal.temporalActivity &&
        head.schedule?.activityTiming?.length === 1 && event.daughters[0].nominal;
      if (head.method) {
        const action = valence.instructionActions?.[0];
        if (member.owner || !action || valence.instructionActions!.length !== 1 ||
            head.method.headClass !== "administration" || head.method.procedureHead || !head.method.sourceRange) return;
        member.owner = selectedActionOrigin(action);
      } else if (head.dose) {
        const d = head.dose;
        if (dose || !d.unit || d.clinicalQuantity || d.unresolvedAmount || d.actionBinding?.preparation ||
            !valence.temporal?.doseRanges?.length) return;
        dose = actual;
        if (inputs && calendar && member.owner && actual.span.end < limit &&
            (relation === "coordination" || relation === "alternative")) {
          for (const { sign } of starts[actual.span.end] ?? []) {
            if (!sign || !isCalendarGovernor(sign.synsem.cont.eventSyntax)) continue;
            context.clinicalCache.openCalendar = { owner: member.owner, governor: sign };
            break;
          }
        }
      } else if (!head.schedule && measuredClock) {
        if (time) return;
        time = actual;
      } else if (head.schedule) {
        if (!head.schedule.sourceRanges?.length ||
            event && (cont.eventSelections!.length !== 1 || event.kind !== "complement" ||
              event.daughters.length !== 1 || !activity && event.representation !== "schedule" || event.owner)) return;
        const sched = head.schedule;
        if (sched.duration !== undefined) {
          if (duration) return;
          duration = !member.groupBound;
        } else if (sched.calendarEvents?.length) {
          // A calendar occurrence can restrict an independently timed
          // Action. A bare Date can still take the whole marked phrase.
          if (!unify || date) return;
          dated = date = true;
        } else if (sched.dayOfWeek) {
          if (days) return;
          days = true;
        } else if (sched.timingReference === "previous-weekday-complement" && !days && !time && members.length &&
            (dose && !member.owner && marker && relation === "coordination" && calendar ||
              unify && !inputs && (relation === "adjacent" || relation === "coordination") &&
              members[members.length - 1].time?.synsem.head.schedule?.dayOfWeek?.length &&
              (dose || !member.daughters.length && frontedRemainder(actual)))) {
          days = true;
          time = actual;
        } else if (activity && time && !cadence && member.owner && dose &&
            time.span.end === actual.span.start && time.synsem.valence.temporal?.independentCadence &&
            !time.synsem.head.schedule?.when?.length && !time.synsem.head.schedule?.timeOfDay?.length) {
          // A closed relative Activity is the position, not a second
          // cadence. Keep both exact source ports for the same Amount.
          cadence = time;
          time = actual;
        } else if ((inputs || unify && time) && !activity && !sched.when && !sched.timeOfDay &&
            (sched.period || sched.frequency)) {
          if (time && !member.accompaniment) member.accompaniment = accompanyingArgument(starts, time);
          const localActivity = time?.synsem.head.schedule?.activityTiming?.length === 1 &&
            time.synsem.cont.eventSelections?.length === 1 && !!member.owner && !!dose &&
            time.span.end === actual.span.start && valence.temporal?.independentCadence;
          // A juxtaposed Amount carries its own Clock. Its trailing
          // cadence is a separate daughter, never a second Clock on
          // the preceding Amount.
          const localClock = relation === "adjacent" && !member.owner && dose && !site &&
            time?.synsem.head.schedule?.timeOfDay?.length === 1 && time.span.end === actual.span.start &&
            valence.temporal?.independentCadence && atClauseEnd(starts, actual.span.end, limit);
          if (!inputs && !member.accompaniment && !localActivity && !localClock) return;
          // A signed recurrence and a separate time can co-occur on the
          // same measured head. Require both in the selected schedule.
          if (cadence) return;
          cadence = actual;
        } else if (!time && (activity || sched.when || sched.timeOfDay || sched.period || sched.frequency)) time = actual;
        else return;
      } else if (valence.prn) {
        // A final indication can modify the entire coordination of
        // elliptical Amounts. Leave that competition open unless an
        // independent recurrence or indication already closes it.
        if (member.prn || valence.prn.conditional || !completeIndication(actual) ||
            marker && !member.owner && relation !== "alternative" && !independentCadence) return;
        member.prn = actual;
      } else if (valence.site) {
        if (site || !valence.site.range) return;
        site = true;
        // The governor and the Site can each select a free marker.
        // Leave these local readings live, even when other operands
        // have already saturated all their dependencies.
        if ((unify || inputs) && !dose && row.some(d => d.sign?.type === "connector-sign" && d.sign.span.end < actual!.span.end))
          member.openSite = true;
      } else if (inputs && cont.clinicalAdjunct) {
        // A single trailing exclusion can qualify all preceding times.
        // Keep it outside the local argument unless both positions own one.
        if (marker && time && !priorExclusion && !(calendar && relation === "coordination")) break;
        if (exclusion || cont.clinicalAdjunct.unresolved || cont.clinicalAdjunct.localRanges.length !== 1) return;
        exclusion = actual;
      } else if (actual !== medium && actual.type !== "connector-sign") {
        if (route || !head.route?.sourceRange) return;
        route = true;
      }
      const end = actual.span.end;
      if (actual.consumedTokenIndices.length !== end - at) return;
      const clocks = (inputs || positionedClocks) && head.schedule?.timeOfDay && head.schedule.timeOfDay.length > 1
        ? valence.temporal?.clocks?.[0]?.arguments : undefined;
      let clock = 0;
      let excludedDate: HpsgSign | undefined;
      for (let i = at; i < end; i++) for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const s = sign.synsem;
        // A complete frequency range already selects the link and
        // its upper count. A separate Action still owns its own link.
        if (head.schedule?.frequencyMax && head.schedule.frequency && i > at && sign.span.end < end &&
            (sign.type === "event-coordinator-sign" || sign.type === "connector-sign") &&
            (s.cont.coordinationMarker?.coordination === "disjunction" ||
              s.cont.eventSyntax?.kind === "connector" && s.cont.eventSyntax.coordination === "disjunction") &&
            !sign.warnings?.length && !sign.selectedScheduleDaughters?.length &&
            !s.nonlocal?.scopeRequirements?.length && !s.valence.instructionActions?.length &&
            starts[sign.span.end]?.some(d => d.sign?.span.end === end &&
              d.sign.synsem.head.schedule?.frequency === head.schedule!.frequencyMax! &&
              d.sign.synsem.head.schedule.period === head.schedule!.period &&
              d.sign.synsem.head.schedule.periodUnit === head.schedule!.periodUnit)) continue;
        // An inner verb can spell the coded nominal itself. The bare
        // patient text through a following coordinator cannot realize
        // its signed right operand. Preserve all other readings.
        if (offset && inputs && head.schedule?.offset !== undefined && i === at && sign.span.end <= offset.span.end &&
            s.head.dose && !s.head.dose.unit && !s.head.dose.actionBinding && !s.head.dose.clinicalQuantity &&
            !sign.warnings?.length && !sign.selectedScheduleDaughters?.length && !s.nonlocal?.scopeRequirements?.length) continue;
        if (activity && !sign.warnings?.length && !sign.selectedScheduleDaughters?.length &&
            !s.nonlocal?.scopeRequirements?.length) {
          if (offset && i === at && s.head.dose && !s.head.dose.unit && !s.head.dose.actionBinding &&
              sign.span.end <= offset.span.end) continue;
          if (i === activity.start && sign.span.end === activity.end && s.head.method &&
              s.valence.instructionActions?.length === 1) {
            const method = s.valence.instructionActions[0];
            // Parallel Activity daughters can be followed by a common
            // Course. A homographic Method may select that same span.
            const paired = members[members.length - 1]?.time?.synsem.head.schedule?.activityTiming;
            const course = paired && method.args.length === 1 && method.args[0].role === AdviceArgumentRole.Duration &&
              starts[end]?.some(d => d.sign?.synsem.head.schedule?.duration &&
                d.sign.synsem.head.schedule.sourceRanges?.some(r => equalStructuredValues(r, method.args[0].span)));
            if ((!method.args.length || course) && !method.modality && !method.polarity &&
                activity.argument?.codings?.some(c => c.code &&
                  method.predicate.codings?.some(m => c.system === m.system && c.code === m.code))) continue;
          }
          if (sign.type === "instruction-sign" && s.valence.patientInstruction &&
              starts[end]?.some(d => d.sign?.synsem.cont.coordinationMarker &&
                d.sign.span.end === sign.span.end) && Object.keys(s.valence).length === 1) continue;
        }
        // A punctuation reading strictly inside the selected Date
        // cannot link this administration to the next one.
        if (actual === exclusion && i > at) {
          const dates = s.head.schedule?.calendarEvents;
          if (sign.span.end === end && dates?.length && dates.every(d =>
              (cont.clinicalAdjunct?.excludedDates?.indexOf(d.isoDate) ?? -1) >= 0)) excludedDate = sign;
          if (excludedDate && i > excludedDate.span.start && sign.span.end < end &&
              !sign.warnings?.length && !s.nonlocal?.scopeRequirements?.length &&
              (sign.type === "event-coordinator-sign" || sign.type === "connector-sign" &&
                s.cont.coordinationMarker?.implicit)) continue;
        }
        // A wider constituent can consume a following marker. In
        // the input relation this is a competing incidence, not a
        // reason to discard the local daughter or close the marker.
        if (inputs && sign !== actual && (sign.span.end > end ||
            s.valence.instructionActions?.some(frame => frame.span.end > context.tokens[end - 1].sourceEnd))) {
          (member.competing ??= []).push(sign);
          continue;
        }
        // A relative Site predicate can reach into the following
        // Amount. It cannot also consume that measured head's numeral.
        if ((unify || inputs) && valence.site && s.cont.sitePredicate && sign.span.end > end && member.owner &&
            !sign.warnings?.length && !sign.selectedScheduleDaughters?.length && !s.nonlocal?.scopeRequirements?.length &&
            starts[end]?.some(({ sign: next }) => {
              if (!next || sign.span.end >= next.span.end) return false;
              // A Site predicate can overlap the following Event governor.
              // Both the actual Site and the governed Time must be selected.
              if (members[members.length - 1]?.time?.type === "event-coordination-phrase" &&
                  next.type === "event-complement-phrase" && next.synsem.head.schedule?.when?.length &&
                  member.owner!.args.some(a => a.role === AdviceArgumentRole.Site &&
                    a.span?.end === valence.site!.range!.end)) {
                const nominal = next.synsem.cont.eventSelections?.[0]?.daughters[0]?.nominal;
                if (nominal?.kind === "event" && nominal.start === sign.span.end &&
                    member.owner!.args.some(a => a.role === AdviceArgumentRole.Time &&
                      a.span?.start === context.tokens[nominal.start].sourceStart &&
                      a.span.end === context.tokens[nominal.end - 1].sourceEnd)) return true;
              }
              const dose = next.synsem.head.dose;
              return dose?.unit && dose.actionBinding &&
                selectedActionOrigin(dose.actionBinding.frame) === member.owner;
            })) continue;
        // A signed Route can contain a locative nominal. Require
        // agreement with the measured Method and hold only the
        // shorter Site, keeping the entire Route on that Action.
        const routeNominal = i > at && sign.span.end === end && sign.type === "site-sign" &&
          s.valence.site && head.route?.sourceRange && head.route.code && member.owner &&
          (inputs && member.daughters.some(d => d.synsem.head.method && d.synsem.head.route?.code === head.route!.code) ||
           dose && sign.synsem.valence.site?.routeHint === head.route.code &&
           s.valence.site.range?.end === head.route.sourceRange.end && s.valence.site.range.start > head.route.sourceRange.start);
        // Follow the actual argument spans of a signed Clock list.
        // A numeral belongs inside its Time and a coordinator between
        // Times stays within the same local schedule.
        if (clocks && i > at && sign.span.end <= end && !sign.warnings?.length &&
            !sign.selectedScheduleDaughters?.length && !s.nonlocal?.scopeRequirements?.length) {
          const from = context.tokens[i].sourceStart, to = context.tokens[sign.span.end - 1].sourceEnd;
          while (clock < clocks.length && (clocks[clock].span?.end ?? Infinity) <= from) clock++;
          const span = clocks[clock]?.span;
          if (span && span.start === from && to <= span.end && s.head.dose && !s.head.dose.unit &&
              !s.head.dose.actionBinding && !s.head.dose.clinicalQuantity) continue;
          if (clock && span && to <= span.start && (s.cont.coordinationMarker?.coordination === "conjunction" ||
              sign.type === "event-coordinator-sign")) continue;
        }
        // Duration numerals and the unit constituent of a fractional
        // Amount are not further independently measured administrations.
        // A distributive Amount can contain the very same selected
        // quantity. Require both the argument and its governing Action.
        if (sign !== actual && member.owner && head.dose && s.head.dose &&
            sameMeasuredNominalAmount(sign, actual, member.owner)) continue;
        const inner = s.head.dose?.actionBinding;
        const shared = !!(unify && !inputs && sameDistributiveAmount(actual, sign));
        if (shared) markedAmount = true;
        // A complete original frequency owns its embedded count even
        // when this marked Site/Amount arm takes its Method from the
        // preceding arm. Require the exact closed pair; an exterior
        // program still needs its own unpartitioned alternative proof.
        const rightBoundary = actual.span.end;
        const markedSiteAmount = !begin && limit === context.tokens.length && members.length === 1 &&
          (rightBoundary === limit || rightBoundary + 1 === limit &&
            !!sole(starts[rightBoundary], s => s.span.end === limit && terminalDelimiter(s))) &&
          site && relation === "alternative" && members[0]?.owner &&
          marker?.synsem.cont.coordinationMarker?.coordination === "disjunction" &&
          !marker.synsem.cont.coordinationMarker.implicit;
        if (sign !== actual && s.head.dose && !(head.schedule?.timeOfDay && member.competing &&
            member.competing.indexOf(sign) >= 0 || head.schedule?.duration && !s.head.dose.unit ||
            dose && (member.owner || markedSiteAmount) && frequencyCount(sign, actual) ||
            head.dose?.unit && (!inner || shared) && s.head.dose.unit === head.dose.unit &&
            sign.span.end === end && i > at)) return;
        if (i === at && member.owner && sameMeasuredInstructionBody(sign, actual, starts, member.owner, eventMother)) continue;
        // The original lateral nominal and following typed Event can
        // cover an interior opaque projection together. Neither an
        // independent Action nor a wider unknown suffix is that view.
        if (!inputs && unify && i > at && i < end && sign.span.end > end &&
            relation === "coordination" && !marker?.synsem.cont.coordinationMarker?.implicit &&
            dose?.synsem.head.dose?.unit && valence.site?.lateralComplement && !valence.site.coding &&
            sign.type === "instruction-sign" && s.valence.instructions?.length === 1 &&
            s.valence.instructions[0].attachment === "administration" && !s.valence.instructions[0].frames?.length &&
            Object.keys(s.valence).length === 1 && !Object.keys(s.head).length &&
            s.cont.clauseKind === "administration" && Object.keys(s.cont).length === 1 &&
            !sign.warnings?.length && !sign.selectedScheduleDaughters?.length && !s.nonlocal?.scopeRequirements?.length) {
          const previous = members[members.length - 1];
          const prior = previous?.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site;
          const unit = previous?.daughters.find(d => d.synsem.head.dose)?.synsem.head.dose?.unit;
          if (prior && unit === dose.synsem.head.dose?.unit && fillLateralSite(valence.site, prior, context.options) &&
              starts[end]?.some(({ sign: event }) => event && event.span.end >= sign.span.end &&
                event.synsem.head.schedule?.when?.length === 1 && selectedTimeDaughter(starts, event))) continue;
        }
        if (sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
            s.nonlocal?.scopeRequirements?.length || s.cont.coordinationMarker || s.cont.eventSyntax?.kind === "connector" ||
            s.cont.guard || s.cont.condition || s.valence.prn && !valence.prn || s.valence.instructionCondition ||
            sign !== actual && (s.head.method || s.valence.instructionActions?.length ||
              s.head.schedule && !head.schedule && sign !== homograph &&
                !(measuredClock && i === offset.span.end && sign.span.end === end && s.valence.temporal?.clocks?.length === 1 &&
                  s.valence.temporal.clocks[0].relation === measuredClock.relation &&
                  equalStructuredValues(s.valence.temporal.clocks[0].values, measuredClock.values)) && !(actual === exclusion && i > at &&
                sign.span.end === end && (s.head.schedule.dayOfWeek?.length || s.head.schedule.calendarEvents?.length &&
                  s.head.schedule.calendarEvents.every(event =>
                    (cont.clinicalAdjunct?.excludedDates?.indexOf(event.isoDate) ?? -1) >= 0))) ||
              !routeNominal && !valence.site && (s.valence.site || s.head.route && !head.dose))) return;
      }
      at = end;
      if (member.groupBound) break;
      if (actual === time && (site || dose) && member.owner) {
        const group = coordinatedActionTime(context, starts, time, member.owner, !!(unify && site && dose));
        if (group) {
          actual = time = group;
          at = group.span.end;
        }
      }
      // Close a governed list inside the argument with its real
      // coordinator. An alternative is still a separate choice.
      const args = dose && time && relation !== "alternative" ? member.owner?.args : undefined;
      const ordered = inputs && args;
      if (actual === time && args && (unify || inputs)) {
        const group = calendarEvents(context, starts, actual, args);
        if (group) {
          member.eventList = group;
          if (inputs) {
            for (let i = 0; i < group.length - 1; i++) member.daughters.push(group[i]);
            actual = group[group.length - 1];
          } else {
            let selected: HpsgSign = actual;
            for (let i = 1; i < group.length; i += 2) {
              const tail = eventMother(group[i], group[i + 1]);
              const phrase: HpsgSign | undefined = tail && eventMother(selected, tail);
              if (!phrase?.synsem.head.schedule?.when?.length || phrase.warnings?.length) return;
              selected = phrase;
            }
            time = actual = selected;
          }
          at = actual.span.end;
        }
      }
      // A bare weekday argument may borrow the measured head on
      // the other side of OR. Its own conjunction stays inside the
      // argument just as it would with an overt Amount.
      const borrowedDay = !time && calendar && days && relation === "alternative" &&
        (member.daughters.length === 0 || member.daughters.length === 1 &&
          member.daughters[0].type === "connector-sign");
      if (head.schedule?.dayOfWeek && (unify || ordered || inputs &&
          (dose && !time || time && relation === "alternative" || borrowedDay))) {
        const complete = member.eventList || ordered && time && time.span.end + 1 === actual.span.start &&
          starts[time.span.end]?.some(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax)) &&
          allClockArguments(time, ordered);
        let cursor = 0;
        for (;;) {
          // Bare adjacent Days can be one selected calendar just as
          // overtly conjoined Days can. Offer the actual nominal to the
          // registered Day composition only when no competing row exists.
          const bare = unify && dose && starts[at]?.length === 1 ? starts[at]![0].sign : undefined;
          if (bare?.type === "schedule-sign" && bare.span.start === at && bare.span.end === at + 1 &&
              !bare.synsem.head.method && !bare.synsem.head.dose && !bare.synsem.head.route &&
              bare.span.end <= limit && !bare.warnings?.length && !bare.selectedScheduleDaughters?.length &&
              !bare.synsem.nonlocal?.scopeRequirements?.length && bare.synsem.head.schedule?.dayOfWeek?.length === 1 &&
              bare.synsem.valence.temporal?.constraints?.length === 1 && !bare.synsem.valence.temporal.constraints[0].owner) {
            const grouped: HpsgSign | undefined = registeredNativeDaughter(unify!, context, actual, bare);
            if (!grouped?.synsem.head.schedule?.dayOfWeek || grouped.synsem.cont.coordinationMarker) break;
            groupedCalendar = true;
            actual = grouped;
            at = grouped.span.end;
            continue;
          }
          const marker = starts[at]?.find(d => d.sign?.type === "connector-sign" &&
            d.sign.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
          if (!marker || marker.warnings?.length || starts[at]?.some(({ sign }) => sign && sign !== marker &&
              (sign.type !== "event-coordinator-sign" || sign.span.end !== marker.span.end))) break;
          const row = starts[marker.span.end], next = row?.length === 1 && row[0].sign;
          if (!next || next.type !== "schedule-sign" || next.warnings?.length ||
              !next.synsem.head.schedule?.dayOfWeek?.length || next.span.end !== marker.span.end + 1) break;
          // A separator may also open a new phase. An actual lexical
          // head can instead select both of these separate Day arguments;
          // without both original incidences leave the separator open.
          const competingLinks = marker.synsem.cont.instructionRelationMarkers;
          if (competingLinks?.length) {
            const selectsDay = (d: HpsgSign) => {
              const day = d.synsem.head.schedule?.dayOfWeek, range = d.synsem.head.schedule?.sourceRanges;
              return day?.length === 1 && range?.length === 1 && member.owner?.args.some(a =>
                a.role === AdviceArgumentRole.Time && a.relation === AdviceRelation.On &&
                a.normalized === day[0] && a.span?.start === range[0].start && a.span.end === range[0].end);
            };
            if (!unify || !dose || !marker.synsem.cont.coordinationMarker?.implicit ||
                !competingLinks.every(link => link.implicit) || !selectsDay(actual) || !selectsDay(next)) break;
          }
          if (next.selectedScheduleDaughters?.length ||
              next.synsem.nonlocal?.scopeRequirements?.length || next.synsem.valence.temporal?.constraints?.some(c => c.owner)) break;
          if (!unify) {
            // A preceding Event or Clock can already have selected
            // this Calendar. Keep each additional nominal with the
            // same measured Action only on its actual Time argument.
            if (ordered && !complete) {
              const start = context.tokens[next.span.start].sourceStart;
              while (cursor < ordered.length && (ordered[cursor].role !== AdviceArgumentRole.Time ||
                  (ordered[cursor].span?.start ?? -1) < start)) cursor++;
              const day = ordered[cursor++];
              if (!day?.span || day.span.start !== start || day.span.end !== context.tokens[next.span.end - 1].sourceEnd ||
                  day.relation !== AdviceRelation.On || day.normalized !== next.synsem.head.schedule.dayOfWeek[0]) break;
            }
            // Keep the nominal and marker as actual signed daughters.
            // A following clock may attach inside that coordination.
            if (member.calendarList?.end === actual.span.end) member.calendarList.end = next.span.end;
            else member.calendarList = { first: actual, end: next.span.end };
            member.daughters.push(actual, marker);
            actual = next;
            at = next.span.end;
            continue;
          }
          const pending: HpsgSign | undefined = registeredNativeDaughter(unify, context, actual, marker);
          const grouped: HpsgSign | undefined = pending && registeredNativeDaughter(unify, context, pending, next);
          if (!grouped || !grouped.synsem.head.schedule?.dayOfWeek || grouped.synsem.cont.coordinationMarker) return;
          groupedCalendar = true;
          actual = grouped;
          at = grouped.span.end;
        }
      }
      member.daughters.push(actual);
      // A Day can borrow its measured head with or without the
      // Calendar governor. A separately authored Time remains local.
      if (borrowedDay && actual.synsem.head.schedule?.dayOfWeek) {
        // A following signed Clock belongs to the same local Day.
        // Keep both daughters before projecting the shared Amount.
        if (inputs && starts[at]?.some(({ sign }) => sign?.synsem.head.schedule?.timeOfDay?.length ||
            sign?.synsem.head.schedule?.when?.length)) continue;
        const previous = members[members.length - 1];
        // An alternative Day with no local Time shares the preceding
        // temporal predicate. Its own signed scope is a Calendar, not a
        // second independently selected Time.
        if (inputs && !previous.time?.synsem.head.schedule?.dayOfWeek) return;
        member.antecedent = previous.antecedent ?? previous;
        if (!member.antecedent.daughters.some(d => d.synsem.head.dose?.unit)) return;
        time = member.calendarList?.first ?? actual;
        if (previous.time?.synsem.head.schedule?.dayOfWeek || member.daughters.length > 1) sharedAmount = true;
        break;
      }
    }
    // A second signed Time can supply its own Calendar but share the
    // preceding Amount. Additive Times on a single Calendar can instead
    // fill one schedule, so only project a separate conjunct if each
    // position has its own signed Calendar.
    const pairedCalendars = inputs && relation === "coordination" &&
      (priorCalendar && (days || exclusion) || priorExclusion && (time?.synsem.valence.temporal?.clocks?.length ||
        members[members.length - 1].time?.synsem.valence.temporal?.clocks?.length));
    if (time && !member.antecedent && !dose && !member.owner &&
        (relation === "alternative" || pairedCalendars) &&
        (time.synsem.head.schedule?.timeOfDay?.length || time.synsem.head.schedule?.when?.length)) {
      const previous = members[members.length - 1];
      if (pairedCalendars && days && calendar) {
        const local = member.daughters.find(d => d.synsem.head.schedule?.dayOfWeek)?.synsem.head.schedule?.dayOfWeek;
        const prior = previous.daughters.find(d => d.synsem.head.schedule?.dayOfWeek)?.synsem.head.schedule?.dayOfWeek;
        if (!local?.length || !prior?.length) return;
        if (local.some(day => prior.indexOf(day) >= 0)) {
          if (local.length !== 1 || prior.length !== 1 || !previous.time?.synsem.valence.temporal?.clocks?.length ||
              !time.synsem.valence.temporal?.clocks?.length) return;
          member.sharedSchedule = true;
        }
      }
      member.antecedent = previous.antecedent ?? previous;
      if (!member.antecedent.daughters.some(d => d.synsem.head.dose?.unit)) return;
      sharedAmount = true;
    }
    // Recurrence or weekday alone can license a measured position.
    // Resolve these after a possible local Clock or Event.
    if (!time && dose) time = cadence ?? (days ? member.daughters.find(d => d.synsem.head.schedule?.dayOfWeek?.length) : undefined);
    // Without an explicit Time, an independent Method may have discharged
    // its only Amount. A Site with a still-open Time keeps its normal joins.
    const boundary = !time && unify && !inputs && (relation === "independent" || !relation) && standaloneAmount(member) &&
      (atClauseEnd(starts, at, limit) || !!sole(starts[at], s => terminalDelimiter(s) && memberBoundary(s) === "independent"));
    if (!time && !boundary) {
      if (!unify || !dose || !site || openArgument(member)) return;
      unanchoredSite = true;
    }
    if (!member.antecedent && !dose && !(site && member.owner)) return;
    if (homograph) {
      if (!time) return;
      const a = homograph.synsem.head.schedule!, b = time.synsem.head.schedule!;
      if (!a.frequency || !b.period || a.period === b.period && a.periodUnit === b.periodUnit &&
          (!b.frequency || a.frequency === b.frequency)) return;
    }
    // Alternative times can share an amount without sharing a weekday.
    // Preserve the authored calendar on its own signed operand.
    const independentTime = inputs && relation === "alternative" && member.antecedent &&
      (time?.synsem.valence.temporal?.clocks?.length || time?.synsem.valence.temporal?.eventAnchors?.length) &&
      (member.antecedent.time?.synsem.valence.temporal?.clocks?.length ||
        member.antecedent.time?.synsem.valence.temporal?.eventAnchors?.length);
    // A single trailing bound or day can range over the full coordination.
    if (bounded !== undefined && duration !== bounded ||
        calendar !== undefined && days !== calendar && !independentTime && !pairedCalendars && !localDay) return;
    bounded = duration; calendar = days;
    const binding = dose?.synsem.head.dose!.actionBinding;
    if (dose && (binding ? selectedActionOrigin(binding.frame) !== member.owner : member.owner)) return;
    if (unify && !begin && !inputs && member.owner && (!relation || relation === "independent")) {
      const edge = starts[at]?.find(d => d.sign?.synsem.cont.coordinationMarker?.implicit && terminalDelimiter(d.sign))?.sign;
      const post = postposedModifier(context, starts, edge, unify, !!relation, predicates) ?? localInstruction(starts, at) ??
        (member.link === "independent" && time && binding ? localCourseBoundary(starts, at, end =>
          atClauseEnd(starts, end, limit) || !!sole(starts[end], sign =>
            memberBoundary(sign) === "independent" && opensMember(sign.span.end))) : undefined);
      if (post) {
        member.postposed = post;
        at = post.span.end;
      }
    }
    member.end = at;
    // A lexical Substance is a separate argument. An ambiguous
    // Event also has a timing reading and its own attachment rank.
    if (medium && member.accompaniment) return;
    if (medium) {
      selectedMedium = true;
      member.accompaniment = medium;
    }
    member.time = time;
    if (competingOpaque) {
      // The opening Site and the actual Amount consume exactly that
      // opaque alternative's source. A typed local cadence then closes
      // the member. Neither reading exports an unresolved dependency.
      if (!dose || openArgument(member)) return;
      for (const rival of competingOpaque) {
        const literal = rival.synsem.valence.instructions?.[0]?.evidence?.[0]?.spans;
        if (literal?.length !== 1 || literal[0].start !== context.tokens[member.start].sourceStart ||
            literal[0].end !== dose.tokens[dose.tokens.length - 1].sourceEnd ||
            dose.span.end !== rival.span.end) return;
      }
      competingOpaque = undefined;
    }
    members.push(member);
    inputs?.push(member);
    if (allowSingle && at === limit) break;
    if (member.prn || member.daughters.some(d => d.synsem.valence.temporal?.recurrenceRanges?.length ||
        d.synsem.head.schedule?.frequency)) independentCadence = true;
    // A Clock-only conjunction can complete this member, not start
    // another measured operand. Accept the original scalar equations
    // only at a fully closed right edge, never install a partial domain.
    if (unify && allowSingle && !inputs && !positionedClocks && !begin && !mixed &&
        members.length === 2 && site && dose && time === member.daughters[member.daughters.length - 1] &&
        time && unboundConjunctiveClockPositions(time.synsem)) {
      const cadenceAt = (at: number) => sole(starts[at], d => {
        const f = d.synsem.head.schedule;
        return d.type === "schedule-sign" && f?.frequency !== undefined && !!f.period && !!f.periodUnit &&
          Object.keys(f).every(key => key === "frequency" || key === "period" || key === "periodUnit" || key === "sourceRanges") &&
          !d.warnings?.length;
      });
      const priorCadence = cadenceAt(at);
      let local: HpsgSign | undefined, stop = priorCadence?.span.end ?? at;
      for (;;) {
        const edge = sole(starts[stop], d => d.type === "connector-sign" &&
          d.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
          !d.synsem.cont.coordinationMarker.implicit);
        if (!edge || opensMember(edge.span.end) || preposedTime(edge.span.end)) break;
        const next = sole(starts[edge.span.end], d => !!unboundConjunctiveClockPositions(d.synsem));
        let current = next && (local ?? assembleMeasuredClockMember(context, unify, member));
        if (current && !local && priorCadence)
          current = registeredNativeDaughter(unify, context, current, priorCadence);
        if (!next || !current) break;
        // Preserve the original daughter order: the new Clock attaches
        // to the marked, already measured recipient, not to a new Arm.
        const marked = registeredNativeDaughter(unify, context, current, edge);
        const joined = marked && registeredNativeDaughter(unify, context, marked, next);
        const recurrence = joined?.synsem.head.schedule;
        const earlier = current.synsem.head.schedule!;
        // The native daily equation derives frequency from its selected
        // Clock positions. Its recurrence argument remains the same.
        const before = current.synsem.valence.temporal, after = joined?.synsem.valence.temporal;
        const retained = recurrence && dailyCountFromPositions(earlier, before) &&
          dailyCountFromPositions(recurrence, after) && equalStructuredValues(before?.recurrenceRanges, after?.recurrenceRanges)
          ? { ...earlier, frequency: recurrence.frequency } : earlier;
        if (!joined || !recurrence || joined.span.end !== next.span.end ||
            joined.consumedTokenIndices.length !== next.span.end - member.start ||
            joined.warnings?.length || !realizesAmount(dose.synsem.head.dose!, joined.synsem.head.dose) ||
            joined.synsem.valence.site?.range !== current.synsem.valence.site?.range ||
            !retainsScheduleContribution(recurrence, retained) ||
            !retainsScheduleContribution(recurrence, next.synsem.head.schedule!)) break;
        local = joined;
        stop = joined.span.end;
      }
      if (local) {
        const cadence = priorCadence ? undefined : cadenceAt(stop);
        const end = cadence?.span.end ?? stop;
        if (atClauseEnd(starts, end, limit)) {
          const whole = cadence ? registeredNativeDaughter(unify, context, local, cadence) : local;
          if (whole && whole.span.end === end && whole.consumedTokenIndices.length === end - member.start &&
              !whole.warnings?.length && whole.synsem.valence.site?.range === local.synsem.valence.site?.range &&
              realizesAmount(dose.synsem.head.dose!, whole.synsem.head.dose) &&
              equalStructuredValues(local.synsem.head.schedule?.timeOfDay, whole.synsem.head.schedule?.timeOfDay)) {
            member.end = at = end;
            closedClockContinuation = whole;
            break;
          }
        }
      }
    }
    const measuredSite = dose && site && member.owner;
    marker = undefined;
    for (const { sign } of starts[at] ?? []) {
      if (!sign || sign.type !== "connector-sign") continue;
      const kind = memberBoundary(sign);
      // No right operand can follow a final open marker.
      if (relation === "independent" && sign.span.end === limit && !terminalDelimiter(sign)) continue;
      if (!kind || kind !== "coordination" && kind !== "alternative" && !opensMember(sign.span.end) &&
          !(measuredSite && preposedTime(sign.span.end))) continue;
      if (inputs && !opensMember(sign.span.end) && starts[at]?.some(({ sign: other }) =>
          other?.type === "connector-sign" && other.span.end > sign.span.end &&
          memberBoundary(other) && opensMember(other.span.end))) continue;
      if (kind === "sequence" || kind === "independent" || kind === "adjacent") {
        // Each independent operand establishes its own parallel slots.
        bounded = calendar = undefined;
        independentCadence = false;
      } else if (member.groupBound) return;
      if (marker) return;
      if (relation && kind !== relation) {
        if (kind !== "coordination" && kind !== "alternative" ||
            relation !== "coordination" && relation !== "alternative") {
          partition = true;
        }
        mixed = true;
      }
      marker = sign;
      relation = kind;
    }
    if (!marker) {
      if (time?.synsem.head.schedule?.activityTiming && starts[at]?.some(d =>
          d.sign?.synsem.valence.instructionActions?.length)) {
        // A separate negative directive can follow parallel timed
        // applications without taking the final Activity as its own.
        if (!members[members.length - 2]?.time?.synsem.head.schedule?.activityTiming ||
            !starts[at]?.some(d => d.sign?.synsem.valence.instructionActions?.some(a =>
              a.polarity === AdvicePolarity.Negate))) return;
      }
      if (at === limit || !opensMember(at) && !(measuredSite && preposedTime(at))) break;
      if (relation && relation !== "adjacent") {
        bounded = calendar = undefined;
        independentCadence = false;
        mixed = partition = true;
      }
      relation = "adjacent";
      continue;
    }
    for (const { sign } of starts[at]!) if (sign && sign !== marker &&
        (sign.span.end !== marker.span.end || sign.type !== "event-coordinator-sign")) {
      if (unify && !inputs && relation === "independent" && sign.type === "instruction-sign" &&
          sign.span.end > marker.span.end && siteMeasureEntrance(starts, marker.span.end)) {
        const s = sign.synsem, text = s.valence.instructions?.[0];
        if (text?.attachment === "administration" && !text.frames?.length &&
            !Object.keys(s.head).length && Object.keys(s.valence).length === 1 &&
            s.cont.clauseKind === "administration" && Object.keys(s.cont).length === 1 &&
            !sign.warnings?.length && !s.nonlocal?.scopeRequirements?.length) {
          (competingOpaque ??= []).push(sign);
          continue;
        }
      }
      if (!inputs || sign.span.end >= marker.span.end) return;
      (member.competing ??= []).push(sign);
    }
    at = marker.span.end;
  }
  // An untimed measured Site alone does not establish the scope of a later
  // Time. A dependent nominal, unlike an independent measured operand,
  // supplies a registered join whose original source must survive.
  if (inputs || competingOpaque) return;
  if (unanchoredSite) {
    let previous: HpsgSynsem["valence"]["site"], witnessed = false;
    for (const member of members) {
      let recipient: HpsgSynsem["valence"]["site"];
      for (const daughter of member.daughters) if (daughter.synsem.valence.site) {
        recipient = daughter.synsem.valence.site;
        break;
      }
      if (member.link === "coordination" && previous && recipient?.lateralComplementRequired &&
          fillLateralSite(recipient, previous, context.options)) {
        witnessed = true;
        break;
      }
      previous = recipient;
    }
    if (!witnessed) return;
  }
  // A competing Time still needs the full attachment ranking when
  // another member already selects the Substance lexically.
  if (selectedMedium && members.some(m => m.accompaniment && m.accompaniment.span.start === m.time?.span.start)) return;
  // Each measured Action must carry its own indication. A single
  // trailing need or one crossing an explicit sequence can have wider scope.
  if (indicated && (begin || mixed || at !== limit || relation === "sequence" ||
      members.some(m => !m.prn?.synsem.valence.instructionCondition || !m.owner || openArgument(m)))) return;
  if (!relation && (!allowSingle || members.length !== 1)) return;
  // A single measured head keeps its existing argument competition.
  if (sharedAmount && !members.some((m, i) => i && m.daughters.some(d => d.synsem.head.dose?.unit))) return;
  const elided = mixed && members.some(m => m.antecedent);
  if (elided && members.some(m => openArgument(m) && !m.antecedent)) return;
  const competingChoices = elided && members.some(m => m.link === "alternative" && !m.antecedent);
  const finalCourse = openCourse?.span.start === at ? openCourse : undefined;
  // A borrowed Amount and a separately measured alternative can
  // share the same choice or occupy different levels. A further
  // predicate can still change which branches a Course governs.
  if (competingChoices && (!sharedAmount || begin || !atClauseEnd(starts, at, limit) &&
      !(finalCourse && atClauseEnd(starts, finalCourse.span.end, limit)))) return;
  const openAttachments = sharedAmount || !!finalCourse;
  const sourceClosed = atClauseEnd(starts, at, limit);
  const adjacentList = (partition || relation === "adjacent") && unify && !begin && !openAttachments;
  const weekdayList = adjacentList && sourceClosed && measuredWeekdayList(starts, members);
  // A single Method can govern adjacent measured Clocks and an overt
  // conjunct in the same list. Preserve each original link and require
  // a separate Amount followed by its own Clock at every position.
  const firstOwner = members[0].owner;
  const clockList = adjacentList && firstOwner && !firstOwner.polarity && !firstOwner.modality &&
    members.every((m, i) => {
      if (i && (m.owner || m.link !== "coordination" && m.link !== "adjacent")) return false;
      const index = i ? 0 : 1, time = m.time;
      return time?.synsem.head.schedule?.timeOfDay?.length === 1 && m.daughters[index]?.synsem.head.dose?.unit &&
        m.daughters[index + 1] === time && !m.postposed && !m.prn && !m.antecedent && !openArgument(m) &&
        (m.daughters.length === index + 2 || i === members.length - 1 && m.daughters.length === index + 3 &&
          m.daughters[index + 2].synsem.valence.temporal?.independentCadence);
    });
  if (weekdayList || clockList) mixed = partition = false;
  // Coordinating a Calendar calls for the actual governing Event on
  // each parallel list, including the ones with just one Day. A free
  // marker is still available to the agenda if the head cannot close.
  const sharedCalendar = relation === "alternative" && !mixed && members.some(m => m.antecedent &&
    m.time?.synsem.head.schedule?.dayOfWeek);
  if (groupedCalendar || unify && !begin && (weekdayList || openAttachments || sharedCalendar || elided && at < limit &&
      closedCourseDurationAt(context, starts, at)?.span.end === limit)) for (const { daughters } of members) {
    for (let i = 1; i < daughters.length; i++) {
      const list = daughters[i], intro = daughters[i - 1];
      if (!list.synsem.head.schedule?.dayOfWeek || intro.type !== "connector-sign") continue;
      for (const { sign } of starts[intro.span.start] ?? []) {
        const syntax = sign?.synsem.cont.eventSyntax;
        if (!sign || sign.span.end !== intro.span.end || syntax?.kind !== "head" ||
            syntax.heads.length !== 1 || syntax.heads[0].argumentRelation !== AdviceRelation.On) continue;
        const marked = eventMother(sign, list);
        if (!marked?.synsem.head.schedule?.dayOfWeek) return;
        daughters.splice(i - 1, 2, marked);
        break;
      }
      break;
    }
  }
  const phases = relation === "independent" || relation === "sequence";
  // The following Action selects its own fronted position. An
  // explicit conjunction also licenses separate positive Site commands
  // without an Amount. No measured donor can cross that boundary.
  const fronted = !!unify && members.some(m => m.owner && m.daughters[0] === m.time && preposedTime(m.start));
  const separateSites = relation === "coordination";
  if (fronted && (begin || mixed || !atClauseEnd(starts, at, limit) ||
      at < limit && starts[at]!.length !== 1 || members.some(m => {
        if (!m.owner || m.owner.modality || m.owner.polarity || m.prn || openArgument(m) ||
            !m.time?.synsem.head.schedule?.when?.length) return true;
        const site = m.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site?.range;
        if (!site || m.daughters.some(d => d !== m.time && d.synsem.head.schedule &&
            !(separateSites && d.synsem.head.schedule.dayOfWeek))) return true;
        if (separateSites) return m.daughters.some(d => d.synsem.head.dose) ||
          !m.owner.args.some(a => a.role === AdviceArgumentRole.Site && a.span?.end === site.end);
        return m.link && m.link !== "adjacent" && m.link !== "independent" ||
          !m.daughters.some(d => d.synsem.head.dose?.actionBinding);
      }))) return;
  // A marker between closed, separately measured commands only reads
  // the two facing members. No argument, modifier or choice can cross
  // it. The native rule can therefore join independent intervals in
  // source order without repeatedly materializing the whole prefix.
  const independent = !!unify && relation === "independent" && !begin && !mixed &&
    !openAttachments &&
    members.every((m, i) => m.owner && !m.owner.polarity && !m.owner.modality &&
      (!i || m.marker && m.link === "independent") && !m.prn && !m.antecedent && !openArgument(m) &&
      !m.groupBound && (m.time || sourceClosed && standaloneAmount(m)) && m.daughters.some(d => d.synsem.head.dose?.actionBinding) &&
      m.daughters.every(d => !d.synsem.head.schedule ||
        (d === m.time || d.synsem.head.schedule.calendarEvents?.length) &&
        (!d.synsem.head.schedule.activityTiming || sourceClosed && d === m.time && selectedActivityTiming(m)) &&
        !d.synsem.valence.temporal?.constraints?.length));
  // An intervening administration instruction is local only if each
  // independent member binds its own Amount and the Event's nominal
  // to its own Action. Clock attachment, extra governors and shared
  // selectors still compete on the chart.
  const intervening = members.some(m => m.instruction);
  if (intervening) {
    if (!independent || !atClauseEnd(starts, at, limit)) return;
    for (const { owner, daughters, instruction, time, postposed } of members) {
      if (!owner || !time || postposed || !daughters[0].synsem.head.method ||
          !daughters[1]?.synsem.head.dose?.actionBinding ||
          daughters[2] !== (instruction ?? time) || (instruction && daughters[3] !== time) ||
          time !== daughters[daughters.length - 1]) return;
      const events = time.synsem.cont.eventSelections;
      if (events?.length !== 1 || events[0].representation !== "schedule" || events[0].daughters.length !== 1) return;
      const { nominal } = events[0].daughters[0];
      if (!nominal.argument || !owner.args.some(a => a.role === AdviceArgumentRole.Time &&
          a.span?.start === context.tokens[nominal.start].sourceStart &&
          a.span.end === context.tokens[nominal.end - 1].sourceEnd &&
          equalStructuredValues({ ...a, span: undefined }, nominal.argument))) return;
    }
  }
  if ((dated || members.some(m => m.postposed)) && (!independent || !atClauseEnd(starts, at, limit))) return;
  if (!partition && ((phases || relation === "adjacent" && !unify) && at < limit && !fronted && !independent || members[members.length - 1].groupBound)) return;
  // Keep every bracketing when links vary inside one coordination.
  const clockNeed = sharedAmount && !begin ? clockChoiceNeed(starts, members, at, limit) : undefined;
  if (markedAmount && !clockNeed) return;
  if (partition && !clockNeed && members.some((m, i) => m.antecedent || openArgument(m) ||
      m.link === "alternative" && members[i + 1]?.link === "coordination" ||
      m.link === "coordination" && members[i + 1]?.link === "alternative")) return;
  return { members, relation, mixed, partition, openAttachments, competingChoices, fronted, independent, intervening, clockNeed,
    closedClocks: clockList && sourceClosed, selectedJuxtaposedClock, closedClockContinuation, end: at };
}

// A patient Method with a Site may select a verbal Activity whose
// direct complement extends past the short temporal nominal. Certify
// each lexical complement at its own boundary before closing any Site.
function patientComplements(context: HpsgClauseContext, starts: Daughters, members: Administration[]) {
  const { limit, tokens } = context;
  const stop = atClauseEnd(starts, limit - 1, limit) ? limit - 1 : limit;
  let localDelimiter = false;
  const selected: (HpsgSign | undefined)[] = [];
  for (let i = 0; i < members.length; i++) {
    const m = members[i], time = m.time, end = members[i + 1]?.marker?.span.start ?? stop;
    const event = time?.synsem.cont.eventSelections?.[0], part = event?.daughters[0];
    if (!time || !part || m.prn || m.activityOperand || m.daughters.length !== 3 ||
        !m.owner || m.owner.args[0]?.role !== AdviceArgumentRole.Site ||
        m.daughters[1].span.end !== time.span.start || time.span.end > end ||
        event.daughters.length !== 1 || part.nominal.kind !== "activity" ||
        part.relation !== "before" && part.relation !== "after") return;
    // A complete nominal can already be the lexical Action's own
    // Activity. Its role, relation and authored source must all agree.
    if (time.span.end === end) {
      const argument = m.owner.args[1];
      if (m.owner.args.length !== 2 || argument.role !== AdviceArgumentRole.Activity ||
          argument.relation !== part.relation || time.type !== "event-complement-phrase" ||
          argument.span?.start !== tokens[part.nominal.start].sourceStart ||
          argument.span.end !== tokens[end - 1].sourceEnd) return;
      // A lexical Time can carry the terminal boundary before its
      // Method coordinates. An unfinished verbal Activity cannot.
      localDelimiter = stop < limit;
      selected[time.span.start] = time;
      continue;
    }
    if (m.owner.args.length !== 1) return;
    const candidate = sole(starts[part.nominal.start], sign => sign.span.end === end &&
      !!sign.synsem.valence.instructionActions?.length);
    const action = candidate?.synsem.valence.instructionActions?.[0];
    if (candidate?.type !== "head-complement-phrase" || candidate.synsem.head.method?.headClass !== "procedure" ||
        candidate.synsem.valence.instructionActions?.length !== 1 || candidate.warnings?.length ||
        candidate.synsem.head.dose || candidate.synsem.head.schedule || !action || action.modality || action.polarity ||
        action.args.length !== 1 || action.args[0].role !== AdviceArgumentRole.Material ||
        action.span.start !== tokens[part.nominal.start].sourceStart || action.span.end !== tokens[end - 1].sourceEnd) return;
    selected[time.span.start] = candidate;
  }
  return { selected, stop, localDelimiter };
}

/** A signed Site argument identifies its own application even when
 * another lexical Site crosses into the Time, or a nominal PRN
 * reading overlaps the Event. Keep every internal derivation. Only
 * the actual local owner, target, indication and Time may leave. */
function selectedPatientArguments(context: HpsgClauseContext, starts: Daughters, begin: number) {
  const members: Administration[] = [];
  let marker: HpsgSign | undefined, relation: Boundary | undefined, mixed = false;
  if (!starts[begin]?.some(({ sign }) => sign?.synsem.head.method?.headClass === "administration")) return;
  let member: Administration | undefined;
  let target: AdviceFrame["span"] | undefined, site: HpsgSign | undefined;
  for (let i = begin; i < context.limit; i++) {
    const row = starts[i];
    if (!row) continue;
    for (const { sign } of row) {
      if (!sign) continue;
      const { head, valence, cont } = sign.synsem;
      if (sign.type === "connector-sign" && cont.coordinationMarker?.sourceRange && !cont.coordinationMarker.implicit)
        marker = sign;
      if (head.method?.headClass === "administration" && valence.instructionActions?.length === 1) {
        const owner = selectedActionOrigin(valence.instructionActions[0]);
        const arg = owner.args.find(a => a.role === AdviceArgumentRole.Site);
        if (arg?.span && !owner.modality && !owner.polarity) {
          let link: Boundary | undefined;
          if (member) {
            if (!member.time || !site || !marker || marker.span.end !== i || member.end > marker.span.start) return;
            member.end = marker.span.start;
            link = marker.synsem.cont.coordinationMarker!.coordination === "disjunction" ? "alternative" : "coordination";
            if (relation && relation !== link) mixed = true;
            relation = link;
          } else if (i !== begin) return;
          target = arg.span;
          member = { start: i, end: sign.span.end, marker, link, owner, daughters: [sign], openSite: true };
          members.push(member);
          site = marker = undefined;
        }
      }
      if (!member || !target) continue;
      const range = valence.site?.range;
      if (!site && range && target.start <= range.start && range.end === target.end) {
        site = sign;
        member.daughters.push(sign);
      }
      if (head.dose?.unit && head.dose.actionBinding) {
        // A separately measured Action has its own valence. Its Time
        // cannot close an earlier Site predicate across that Amount.
        // Leave both attachments to the ordinary phrase rules.
        if (selectedActionOrigin(head.dose.actionBinding.frame) !== member.owner) return;
        member.daughters.push(sign);
      }
      // An unfilled temporal nominal may have its own signed Activity.
      // Keep both lexical readings in the row. The native Event rule must
      // admit the actual Action before it can prove a complete recipient.
      const syntax = cont.eventSyntax;
      if (!member.time && site && site.span.end === i && member.daughters[0].synsem.head.method?.procedureHead &&
          syntax?.kind === "phrase" && syntax.selection.kind === "complement" &&
          syntax.selection.daughters.length === 1 && !cont.eventSelections) {
        const { nominal, relation } = syntax.selection.daughters[0];
        if (nominal.kind === "opaque" && nominal.end === sign.span.end &&
            (relation === "before" || relation === "after") && row.some(({ sign: h }) =>
              h?.span.end === nominal.start && h.synsem.cont.eventSyntax?.kind === "head" &&
              h.synsem.cont.eventSyntax.heads.some(part => part.relation === relation))) {
          const candidate = sole(starts[nominal.start], action => action.type === "instruction-sign" &&
            action.span.end === nominal.end && action.synsem.valence.instructionActions?.length === 1 &&
            !!action.synsem.valence.instructionDirectives?.[0].activityForm);
          if (candidate) member.activityOperand = { start: i, relation, candidate, boundary: row };
        }
      }
      if (!member.time && site && (member.activityOperand || head.schedule && !head.schedule.duration &&
          (head.schedule.when || head.schedule.frequency || head.schedule.timeOfDay || head.schedule.activityTiming))) {
        member.time = sign;
        member.end = sign.span.end;
        member.daughters.push(sign);
      }
      if (member.time && i >= member.end && !member.prn &&
          (completeIndication(sign) || valence.instructionCondition?.prnReading)) {
        member.prn = sign;
        member.end = sign.span.end;
      }
    }
  }
  if (!member || !member.time || !site || !relation) return;
  // A procedure acting on its own Site can be a local instruction
  // on a following administration. Two selected Activities alone
  // do not require two independent medication recipients.
  if (!begin && relation === "coordination" && members.length === 2 && member.end === context.limit &&
      members[0].daughters[0].synsem.head.method?.procedureHead && !member.daughters[0].synsem.head.method?.procedureHead &&
      members.every(m => !m.prn && m.time?.synsem.head.schedule?.activityTiming &&
        !m.daughters.some(d => d.synsem.head.dose))) return;
  // A lone postposed indication is also available to the complete
  // coordination. Preserve both attachment orders, as for a Course.
  if (member.prn && !members.some(m => m !== member && m.prn)) {
    member.end = member.time.span.end;
    member.prn = undefined;
  }
  return { members, relation, mixed, end: member.end };
}

/** An independent Amount and its governing Time can remain compulsory even
 * when Material, Site, Calendar or another complement still has several
 * lexical and phrasal readings. Project only those obligations. The
 * ordinary chart supplies every local derivation, including coordination
 * inside a complement. No syntactic daughter is selected here. */
function measuredArguments(context: HpsgClauseContext, starts: Daughters, begin: number, guarded = false,
  limit = context.limit) {
  const members: Administration[] = [];
  let method: HpsgSign | undefined, marker: HpsgSign | undefined;
  let competingMethod = false, siteGroup: Administration["siteGroup"];
  let relation: Boundary | undefined, mixed = false;
  argumentsLoop: for (let i = begin; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (sign && sign.span.end > limit) return;
    if (!sign) continue;
    const { head, cont } = sign.synsem;
    if (head.method) {
      if (method) {
        // Same-span Methods can project a Site or a complete measured
        // Action. Only the actual binding can identify its governor.
        if (guarded || method.span.start !== i || method.span.end !== sign.span.end ||
            !equalStructuredValues(method.synsem.head.method, head.method)) return;
        competingMethod = true;
      } else method = sign;
    }
    if (sign.type === "connector-sign" && (cont.coordinationMarker || cont.instructionRelationMarkers)) {
      // A coordinator between Site arguments inside the predicate
      // does not replace the entrance of the measured operand.
      const link = cont.coordinationMarker;
      if (method && !guarded && link?.sourceRange && !link.implicit) {
        const left = siteGroup ? siteGroup.sites[siteGroup.sites.length - 1] :
          sole(starts[method.span.end], d => d.span.end === i && !!d.synsem.valence.site?.range);
        if (left && left.span.end === i) {
          const right = sole(starts[sign.span.end], d => !!d.synsem.valence.site?.range);
          if (right) {
            if (siteGroup && siteGroup.coordination !== link.coordination) return;
            (siteGroup ??= { sites: [left], coordination: link.coordination }).sites.push(right);
            continue;
          }
        }
      }
      // The same sequence head can include its preceding delimiter.
      // Project the outer edge so it does not straddle the left member.
      if (!marker || marker.span.end !== sign.span.end || marker.span.start >= i ||
          memberBoundary(marker) !== "sequence" || memberBoundary(sign) !== "sequence") marker = sign;
    }
    const previous = members[members.length - 1], dose = head.dose;
    // A second predicate can end a complete guarded administration
    // even without a Time. Its delimiter need not join two Amounts.
    const guard = sign.synsem.valence.instructionCondition;
    if (previous && (previous.time || guarded) && i >= previous.end && !method &&
        (guard?.clinicalGuard || guard?.prnReading?.conditional &&
          (guarded || starts[sign.span.end]?.some(({ sign: boundary }) =>
            boundary && indicationSelectsConsequent(context, boundary))))) break argumentsLoop;
    if (dose?.unit) {
      const amount = previous?.daughters[0];
      if (amount && i > amount.span.start && amount.span.end === sign.span.end &&
          amount.synsem.head.dose!.unit === dose.unit && !dose.actionBinding) continue;
      // A directive and the Method inside it may both select the
      // same Amount. Retain their distinct frame and argument identities.
      if (previous && amount && !method && amount.span.start === i && amount.span.end === sign.span.end &&
          dose.actionBinding && amount.synsem.head.dose?.actionBinding &&
          equalStructuredValues(dose.actionBinding.argument, amount.synsem.head.dose.actionBinding.argument)) {
        (previous.alternateAmounts ??= []).push(sign);
        continue;
      }
      const start = method?.span.start ?? i, binding = dose.actionBinding;
      if (siteGroup && siteGroup.sites[siteGroup.sites.length - 1].span.end > i) return;
      if (competingMethod) {
        if (!binding || !siteGroup) return;
        const bound = selectedActionOrigin(binding.frame);
        method = sole(starts[start], candidate => !!candidate.synsem.head.method &&
          candidate.synsem.valence.instructionActions?.length === 1 &&
          selectedActionOrigin(candidate.synsem.valence.instructionActions[0]) === bound);
        if (!method) return;
        competingMethod = false;
      }
      const actions = method?.synsem.valence.instructionActions;
      const owner = actions?.length === 1 ? selectedActionOrigin(actions[0]) : undefined;
      if (dose.clinicalQuantity || dose.unresolvedAmount || binding?.preparation ||
          method && (method.synsem.head.method?.headClass !== "administration" || !owner) ||
          (binding ? selectedActionOrigin(binding.frame) !== owner : owner)) return;
      let link: Boundary | undefined;
      if (previous) {
        if (!marker || marker.span.end !== start || previous.end > marker.span.start) return;
        const boundary = marker.span.start;
        if (!previous.time && !(guarded && starts[previous.end]?.some(({ sign: d }) =>
            d?.span.end === boundary && d.synsem.head.schedule?.duration))) return;
        const c = marker.synsem.cont.coordinationMarker;
        // Sequences carry the selected relation on the Action marker.
        // A separate coordination feature is needed only for an implicit
        // conjunct, whose local attachment is still open.
        link = c?.sourceRange && c.implicit ? "adjacent" : memberBoundary(marker);
        if (!link || !c?.sourceRange && (begin || guarded)) return;
        if (link === "adjacent" || relation && relation !== link) mixed = true;
        relation = link;
        previous.end = marker.span.start;
      } else {
        if (start !== begin) return;
        marker = undefined;
      }
      members.push({ start, end: sign.span.end, owner, marker, link, daughters: [sign], siteGroup });
      method = marker = siteGroup = undefined;
    } else if (previous && !method && i >= previous.end && head.schedule && !head.schedule.duration) {
      const schedule = head.schedule;
      if (schedule.dayOfWeek) {
        const intro = starts[i - 1]?.find(({ sign: d }) => d?.type === "connector-sign" &&
          !d.synsem.cont.coordinationMarker && !d.synsem.cont.instructionRelationMarkers)?.sign;
        if (intro) previous.daughters.push(intro);
        previous.daughters.push(sign);
      } else if (previous.time) {
        // Conjoined Times belong to this Amount until another Amount
        // enters. Require both source spans even when a shorter reading
        // could close the last operand before the coordinator.
        if (schedule.when && previous.time.synsem.head.schedule?.when &&
            starts[previous.time.span.end]?.some(({ sign: link }) => link?.span.end === i &&
              link.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
              !link.synsem.cont.coordinationMarker.implicit)) {
          previous.daughters.push(sign);
          previous.time = sign;
        } else if (accompaniesTime(previous.time, sign)) {
          // A With complement can accompany the following named Time.
          // Only the occurrence is compulsory in this reading.
          previous.daughters[previous.daughters.indexOf(previous.time)] = sign;
          previous.time = sign;
        }
      } else if (schedule.when || schedule.timeOfDay || schedule.frequency || schedule.period) {
        // A homographic Site cannot establish an independent Time
        // requirement. Leave that ambiguity to the local productions.
        if (starts[i]?.some(({ sign: other }) => other?.synsem.valence.site &&
            other.span.end === sign.span.end)) continue;
        if (!schedule.sourceRanges?.length) return;
        // A single Event can cover the same tokens as an instruction
        // followed by a narrower Time. Only their shared timing span is
        // compulsory. Keep the full Event and the split reading in play.
        let time = sign;
        if (schedule.when) for (const { sign: prefix } of starts[i]!) {
          if (!prefix || prefix.span.end <= time.span.start || prefix.span.end >= sign.span.end ||
              prefix.synsem.cont.eventSelections?.[0]?.representation !== "instruction") continue;
          for (const { sign: inner } of starts[prefix.span.end] ?? []) {
            if (inner?.span.end === sign.span.end && inner.synsem.head.schedule?.when?.length &&
                inner.synsem.head.schedule.sourceRanges?.length) {
              time = inner;
              break;
            }
          }
        }
        const selected = modifiedTime(context, starts, time);
        if (!selected) return;
        previous.time = selected;
        previous.daughters.push(selected);
      }
      previous.end = Math.max(sign.span.end, previous.time?.span.end ?? 0);
    }
  }
  const last = members[members.length - 1];
  if (!last?.time) {
    if (guarded && members[0]?.owner && !method && (members.length === 1 ||
        starts[last.end]?.some(({ sign }) => sign?.synsem.head.schedule?.duration)))
      return { members, relation, mixed, end: last.end };
    return;
  }
  // Beyond the last actual Time a postposed phrase can select the
  // last administration or an entire coordination. Retain both.
  last.end = last.time.span.end;
  // An unfilled Before/After relation can still select its adjacent
  // offset. Let the Event and Measure close within the operand.
  const selection = last.time.synsem.cont.eventSelections?.[0];
  if (selection && openEventDisplacement(selection)) for (const { sign } of starts[last.end] ?? []) {
    const syntax = sign?.synsem.cont.eventSyntax;
    if (sign && syntax?.kind === "measure" && licensesTrailingEventOffset(syntax.quantity))
      last.end = Math.max(last.end, sign.span.end);
  }
  // Adjacent bare meal nouns can continue a single directional
  // Event. Keep this argument open on the last operand too. Only
  // certify ownership when no competing lexical role can take a noun.
  if (!guarded && members.length > 1) for (const member of members) {
    const time = member.time!, event = time.synsem.cont.eventSelections?.[0];
    if (member === last && last.end !== time.span.end) continue;
    const first = event?.daughters[0], direction = first?.relation;
    if (event?.representation !== "schedule" || event.daughters.length !== 1 ||
        direction !== "before" && direction !== "after" || !first?.nominal.event ||
        !mealTimingForRelation(direction, first.nominal.event.timing)) continue;
    const stop = member === last ? limit : member.end;
    let at = time.span.end;
    let closed = !first.quantity && !first.recurring && !first.cadence && !event.owner &&
      first.nominal.kind === "event" && !first.nominal.event.nominalEllipsis;
    const meals = [first.nominal];
    while (at < stop) {
      const row = starts[at];
      const next = sole(row, sign => {
        const syntax = sign.synsem.cont.eventSyntax;
        return syntax?.kind === "nominal" && !!syntax.nominal.event &&
          !!mealTimingForRelation(direction, syntax.nominal.event.timing);
      });
      const syntax = next?.synsem.cont.eventSyntax;
      if (!next || syntax?.kind !== "nominal" || next.span.end > stop) break;
      const nominal = syntax.nominal;
      if (nominal.kind !== "event" || nominal.event?.nominalEllipsis || next.span.end !== at + 1 ||
          row?.some(({ sign }) => sign !== next && (sign?.type !== "schedule-sign" ||
          sign.synsem.valence.temporal?.eventAnchors?.length !== 1 || sign.synsem.valence.temporal?.independentCadence ||
          sign.span.end !== next.span.end || sign.synsem.head.schedule?.when?.length !== 1 ||
          sign.synsem.head.schedule.when[0] !== nominal.event?.timing))) closed = false;
      meals.push(nominal);
      at = next.span.end;
    }
    if (meals.length === 1) continue;
    if (member === last) last.end = at;
    if (closed && at === stop) member.adjacentMeals = { direction, nominals: meals };
  }
  return { members, relation, mixed, end: last.end };
}

/** A selected course length can also license a procedure-duration
 * nominal. The two agree only when the actual owner selected the same
 * quantity over the entire Schedule span. */
function selectedCourseDuration(
  context: HpsgClauseContext, starts: Daughters, daughter: HpsgSign, frame?: AdviceFrame, site?: HpsgSign
) {
  const at = daughter.span.end;
  const duration = frame?.args.find(a => a.role === AdviceArgumentRole.Duration);
  const selection = daughter.synsem.cont.eventSelections?.[0];
  const schedule = closedCourseDurationAt(context, starts, at, selection, duration);
  if (!schedule) return;
  const bounds = schedule.synsem.valence.temporal!.durations!;
  // A signed Amount, cadence or Clock may carry a local course
  // even when the Method is elided in this conjunct.
  const { head, valence } = daughter.synsem;
  const closedSite = site && frame && frame.args.every(a => a.span && a.span.end <= bounds[0].sourceRange.start) &&
    !daughter.synsem.cont.eventSelections?.some(openEventDisplacement);
  const independent = closedSite || (head.dose?.unit || valence.temporal?.independentCadence && head.schedule?.period ||
    valence.temporal?.clocks?.length === 1 && head.schedule?.timeOfDay?.length === 1) &&
    (!frame || frame.span.end <= context.tokens[daughter.span.start].sourceStart &&
      frame.args.every(a => a.role === AdviceArgumentRole.Amount));
  if (!duration && !independent && frame?.span.end !== bounds[0].sourceRange.end) return;
  if (!duration && !independent) {
    // A temporal argument can cover both the Event and the following
    // measure. Keep any licensed displacement in competition below.
    if (!selection || !daughter.synsem.head.schedule?.when?.length || !openEventDisplacement(selection) || !frame?.args.some(a =>
        a.role === AdviceArgumentRole.Time && a.span?.end === frame.span.end &&
        a.span.start < bounds[0].sourceRange.start && a.normalized === daughter.synsem.head.schedule?.when?.[0])) return;
  }
  return schedule;
}

/** Keep a unique weekday restriction with its actual Time. A signed
 * introducer and its Event heads must agree on the same On relation. */
function selectedWeekdayDaughter(starts: Daughters, time: HpsgSign, day: HpsgSign, intro?: HpsgSign) {
  const constraints = day.synsem.valence.temporal?.constraints;
  if (day.type !== "schedule-sign" || day.warnings?.length || day.selectedScheduleDaughters ||
      day.synsem.nonlocal?.scopeRequirements?.length || starts[day.span.start]?.length !== 1 ||
      day.span.end !== day.span.start + 1 || constraints?.length !== 1 || constraints[0].owner ||
      constraints[0].value.dayOfWeek !== day.synsem.head.schedule?.dayOfWeek ||
      time.span.end !== (intro ?? day).span.start) return false;
  if (!intro) return true;
  if (intro.type !== "connector-sign" || intro.span.end !== day.span.start || intro.span.end !== intro.span.start + 1 ||
      intro.warnings?.length || intro.synsem.valence.instructionCondition) return false;
  for (const { sign } of starts[intro.span.start]!) {
    if (sign === intro) continue;
    const head = sign?.synsem.cont.eventSyntax;
    if (!sign || sign.span.end !== intro.span.end || head?.kind !== "head" || head.heads.length !== 1 ||
        (head.heads[0].argumentRelation ?? head.heads[0].nominalRelation) !== AdviceRelation.On) return false;
  }
  return true;
}

/** A Site and Amount may occur in either order. Use the governing
 * Action's own argument (including a nominal spanning both) to resolve
 * the locative head and shorter anatomical names inside that Site. */
export function measuredSite(starts: Daughters, verb: HpsgSign, amount: HpsgSign): HpsgSign | undefined {
  const frame = verb.synsem.valence.instructionActions?.[0], binding = amount.synsem.head.dose?.actionBinding;
  const span = binding?.argument.span;
  if (!frame || !binding || binding.frame !== frame || !span) return;
  const leading = verb.span.end < amount.span.start;
  const start = leading ? verb.span.end : amount.span.end;
  const site = selectedSiteDaughter(starts, start, verb.synsem.head.method?.applicationVerb ? frame : undefined);
  const place = site?.synsem.valence.site, range = place?.range;
  if (!site || !place || !range ||
      (leading ? site.span.end !== amount.span.start : verb.span.end !== amount.span.start)) return;
  const sourceStart = site.tokens[0].sourceStart;
  if (!frame.args.some(arg => arg.span && !arg.quantity && (
      arg.role === AdviceArgumentRole.Site && arg.relation === place.locativeGovernor &&
        arg.span.start >= sourceStart && arg.span.start <= range.start && arg.span.end === range.end &&
        equalStructuredValues(arg.coding, place.coding) ||
      place.coding && arg.role === AdviceArgumentRole.Object && !arg.relation && unannotatedCoordinatedArgument(arg) &&
        arg.span.start === Math.min(span.start, range.start) && arg.span.end === Math.max(span.end, range.end)))) return;
  return site;
}

/** A single signed Site includes the introducer and any shorter
 * anatomical names which select the same right boundary. */
export function selectedSiteDaughter(starts: Daughters, start: number, measuredOwner?: AdviceFrame): HpsgSign | undefined {
  let site: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.type !== "site-sign") continue;
    if (site) return;
    site = sign;
  }
  const place = site?.synsem.valence.site, range = place?.range;
  if (!site || !place || !range || place.coordination || place.restrictions?.length ||
      place.lateralComplementRequired || place.spatialRelation || site.synsem.head.schedule ||
      site.tokens[site.tokens.length - 1].sourceEnd !== range.end ||
      site.consumedTokenIndices.length !== site.span.end - start) return;
  const sourceStart = site.tokens[0].sourceStart;
  const authoredLocus = !place.coding && place.treatmentLocus && !!place.routeHint &&
    !place.locationOnly && !place.lookupRequest?.isProbe && !!place.locativeGovernor &&
    measuredOwner?.args.some(arg => arg.role === AdviceArgumentRole.Site && !arg.quantity && !!arg.span &&
      arg.relation === place.locativeGovernor && sourceStart <= arg.span.start &&
      arg.span.start <= range.start && arg.span.end === range.end);
  if (!place.coding && !authoredLocus) return;
  for (let i = start; i < site.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length ||
        sign.selectedScheduleDaughters || sign.span.end > site.span.end) return;
    if (sign === site || sign.type === "event-modifier-sign" ||
        i > start && sign.type === "site-sign" && sign.span.end === site.span.end) continue;
    // The measured owner's selected treatment locus already consumes its
    // literal governor; the empty scalar alias offers no other relation.
    if (authoredLocus && i === start && sign.type === "connector-sign" &&
        sign.span.end < site.span.end && sign.tokens[0] === site.tokens[0] &&
        !Object.keys(sign.synsem.head).length && !Object.keys(sign.synsem.valence).length &&
        !Object.keys(sign.synsem.cont).length) continue;
    const syntax = sign.synsem.cont.eventSyntax;
    // The determiner of a distributive Site is also a possible
    // recurrence governor. No Event complement survives inside it.
    if (place.distributive && i > start && site.tokens[i - start]?.sourceStart === range.start &&
        syntax?.kind === "head" && syntax.heads.length === 1 && syntax.heads[0].recurring &&
        sign.span.end < site.span.end) continue;
    if (i !== start || syntax?.kind !== "head" || syntax.heads.length !== 1 ||
        syntax.heads[0].argumentRelation !== place.locativeGovernor || !place.locativeGovernor) return;
  }
  return site;
}

/** A measured command can be one Action or a homogeneous coordination.
 * Use the same Amount owners and Event slots as the open chart. The
 * clause can close directly only if these exhaust the local readings. */
export function measuredConsequent(
  context: HpsgClauseContext, starts: Daughters, boundary: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>, limit = context.limit
) {
  const delimiter = starts[boundary]?.find(r => r.sign?.type === "connector-sign")?.sign;
  if (delimiter && (delimiter.span.end !== boundary + 1 || delimiter.synsem.cont.coordinationMarker &&
      !delimiter.synsem.cont.coordinationMarker.implicit)) return;
  const begin = delimiter?.span.end ?? boundary;
  const projection = measuredArguments(context, starts, begin, true, limit);
  if (!projection || projection.mixed) return;
  const { members } = projection;
  let end = projection.end;
  let bounded = 0;
  for (let index = 0; index < members.length; index++) {
    const member = members[index];
    const amount = member.daughters[0], event = member.time, link = member.marker;
    const method = member.owner ? member : members[0];
    const routeCode = starts[method.start]?.[0]?.sign?.synsem.head.route?.code;
    const head = member.owner ? starts[member.start]?.[0]?.sign : undefined;
    const leading = head && head.span.end < amount.span.start;
    const site = head ? measuredSite(starts, head, amount) : undefined;
    const before = site && !leading ? site : selectedRouteDaughter(starts, amount.span.end, routeCode);
    const after = event && !before ? selectedRouteDaughter(starts, event.span.end, routeCode) : undefined;
    const final = member.daughters[member.daughters.length - 1];
    const weekday = final.synsem.head.schedule?.dayOfWeek?.length && event && event !== final ? final : undefined;
    const last = weekday ?? after ?? event ?? before ?? amount;
    if (weekday) {
      // A final weekday after an unrestricted member may modify both.
      // Retain that competition unless the earlier dose has its own day.
      if (!event || member.daughters[1] !== event || after || before || member.daughters.length > 4 ||
          index && !members[index - 1].daughters.some(d => d.synsem.head.schedule?.dayOfWeek?.length) ||
          !selectedWeekdayDaughter(starts, event, weekday, member.daughters.length === 4 ? member.daughters[2] : undefined)) return;
    } else if (member.daughters.length !== (event ? 2 : 1)) return;
    if (event && ((before ?? amount).span.end !== event.span.start || !selectedTimeDaughter(starts, event) &&
        scalarCountAt(context, starts, event.span.start, adjacent) !== event)) return;
    if (before) member.daughters.splice(1, 0, before);
    if (after) member.daughters.push(after);
    if (index === members.length - 1 && last.span.end > member.end) end = member.end = last.span.end;
    for (let i = member.start; i < amount.span.end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > amount.span.end || sign.warnings?.length || sign.selectedScheduleDaughters ||
          sign.synsem.nonlocal?.scopeRequirements?.length) return;
      if (leading && site && i >= site.span.start && i < site.span.end && sign.span.end <= site.span.end) continue;
      if (sign === amount || (member.alternateAmounts?.indexOf(sign) ?? -1) >= 0 ||
          i === member.start && member.owner && sign.type === "method-sign") continue;
      if (i <= amount.span.start || sign.span.end !== amount.span.end ||
          sign.type !== "event-nominal-sign" && sign.type !== "phrase-sign") return;
    }
    if (head ? leading && !site || head.span.end > amount.span.start || starts[member.start]?.length !== 1 :
        member.start !== amount.span.start || !index) return;
    if (link && (link.span.end !== member.start || !index || link.span.start !== members[index - 1].end ||
        starts[link.span.start]?.some(r => r.sign !== link && r.sign?.type !== "event-coordinator-sign"))) return;
    const frame = head?.synsem.valence.instructionActions?.[0];
    const localDuration = frame?.args.some(a => a.role === AdviceArgumentRole.Duration);
    if (localDuration && last.synsem.head.route?.sourceRange ||
        (last === event || last === amount) && (localDuration ||
          starts[last.span.end]?.some(row => row.sign?.synsem.head.schedule?.duration))) {
      const duration = selectedCourseDuration(context, starts, last, frame, site);
      if (!duration || index < members.length - 1 && duration.span.end !== member.end) return;
      member.daughters.push(duration);
      bounded++;
      if (index === members.length - 1) end = duration.span.end;
    } else if (last.span.end !== member.end) return;
    if (frame && (frame.polarity || frame.modality ||
        head!.synsem.head.method?.doseReference || head!.synsem.head.method?.requiresPreparation)) return;
    if (frame && frame.args.some(a => !a.span || a.span.start < frame.span.start || a.span.end > frame.span.end ||
        a.role !== AdviceArgumentRole.Time && a.role !== AdviceArgumentRole.Amount &&
        a.role !== AdviceArgumentRole.Object && a.role !== AdviceArgumentRole.Duration &&
        !(site && a.role === AdviceArgumentRole.Site))) return;
    if (leading && site) member.daughters.unshift(site);
    if (member.alternateAmounts) {
      const other = member.alternateAmounts[0].synsem.head.dose!.actionBinding!.frame;
      if (index || !delimiter || member.alternateAmounts.length !== 1 || !frame || other.polarity || other.modality ||
          other.span.start !== context.tokens[boundary].sourceStart || other.span.end !== frame.span.end ||
          other.predicate.lemma !== frame.predicate.lemma || other.predicate.semanticClass !== frame.predicate.semanticClass ||
          !equalStructuredValues(other.args, frame.args)) return;
    }
    if (delimiter && !index) for (const { sign } of starts[boundary] ?? []) {
      if (sign?.warnings?.length || sign?.synsem.valence.instructionCondition) return;
      if (sign === delimiter || sign?.type === "event-coordinator-sign" && sign.span.end === begin) continue;
      if (sign?.type !== "instruction-sign" || !member.alternateAmounts || sign.span.end !== amount.span.end &&
          sign.span.end !== before?.span.end) return;
    }
  }
  if (members.length === 1 && members[0].owner && members[0].daughters.length === 1 &&
      starts[0]?.[0]?.sign?.synsem.valence.instructionCondition?.clinicalGuard) {
    const prn = postposedNeed(starts, end);
    if (prn) {
      members[0].daughters.push(prn);
      end = prn.span.end;
    }
  }
  for (const member of members)
    if (member.owner && member.owner.span.end > context.tokens[end - 1].sourceEnd) return;
  // A trailing duration after an unbounded member can scope over
  // the coordination. Earlier local durations end before their link.
  let shared: HpsgSign | undefined;
  const tail = members[members.length - 1].daughters;
  if (bounded && bounded !== members.length && tail[tail.length - 1].synsem.head.schedule?.duration) {
    if (bounded !== 1) return;
    shared = tail.pop();
  }
  // Build the native daughters only after every independent consequent
  // has supplied all of its arguments. A later open edge still needs
  // the ordinary chart, including these earlier lexical alternatives.
  function assemble() {
    let target: HpsgSign | undefined;
    for (const member of members) {
      const first = member.daughters[0], link = member.marker;
      const head = member.owner ? starts[member.start]![0].sign : undefined;
      let local = head ? registeredNativeDaughter(adjacent, context, head, first) : first;
      for (let i = 1; local && i < member.daughters.length; i++)
        local = registeredNativeDaughter(adjacent, context, local, member.daughters[i]);
      if (!local) return;
      for (const daughter of member.daughters) if (daughter.synsem.valence.site &&
          !realizes(context, daughter.synsem, local.synsem, member.owner, true, false)) return;
      if (target && link) {
        const tail = registeredNativeDaughter(utterance, context, link, local);
        target = tail && registeredNativeDaughter(utterance, context, target, tail);
        if (!target) return;
      } else target = local;
    }
    if (target && shared) target = registeredNativeDaughter(utterance, context, target, shared);
    if (target && target.span.start === begin && target.span.end === end &&
        target.consumedTokenIndices.length === end - begin) return target;
  }
  return { assemble, end, delimiter };
}

/** The selected Event must supply one resolved, originally registered Activity.
 * The independent clause receiver and the standalone receiver both validate
 * the actual measured owner after the same native daughter unifications. */
function selectedActivityTiming(member: Administration) {
  const source = member.time?.synsem;
  const events = source?.cont.eventSelections, schedule = source?.head.schedule?.activityTiming;
  if (schedule?.length !== 1 || events?.length !== 1 || events[0].daughters.length !== 1) return;
  const daughter = events[0].daughters[0];
  return daughter.nominal.temporalActivity && !daughter.unresolved ? schedule : undefined;
}

function measuredActivityRoot(context: HpsgClauseContext, unify: HpsgPhraseRule<HpsgClauseContext>,
  member: Administration, bare?: HpsgSynsem["head"]["dose"]): HpsgSign | undefined {
  const { start, end } = member;
  const schedule = selectedActivityTiming(member), owner = member.owner;
  if (!schedule || !owner && !bare || owner?.polarity || owner?.modality ||
      member.prn || member.instruction || member.postposed) return;
  let sign: HpsgSign | undefined;
  for (const daughter of member.daughters) {
    sign = sign ? registeredNativeDaughter(unify, context, sign, daughter) : daughter;
    if (!sign) return;
  }
  if (!sign || sign.warnings?.length || sign.span.start !== start || sign.span.end !== end ||
      sign.consumedTokenIndices.length !== end - start) return;
  const amount = sign.synsem.head.dose?.actionBinding;
  const realized = sign.synsem.head.schedule?.activityTiming;
  if (!realized || !equalStructuredValues(realized, schedule)) return;
  if (bare ? amount || !realizesAmount(bare, sign.synsem.head.dose) :
      !amount || amount.preparation || selectedActionOrigin(amount.frame) !== owner) return;
  return sign;
}

/** The preparation must already own both the physical Amount and the lexical
 * material. Its original use Event must still select that exact material on
 * the completed Action; a separate measured Apply is not such an Event. */
export function localPreparedMaterialActivity(context: HpsgClauseContext, starts: Daughters,
  start: number, end: number, unify: HpsgPhraseRule<HpsgClauseContext>) {
  let material: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    const dose = sign?.synsem.head.dose, binding = dose?.actionBinding;
    const owner = sign?.synsem.valence.instructionActions?.[0];
    if (!sign || sign.warnings?.length || !dose?.unit || dose.defaulted || dose.unresolvedAmount ||
        !binding?.preparation || binding.administration || !owner || binding.frame !== owner ||
        owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
        sign.synsem.head.schedule || sign.synsem.valence.prn || sign.synsem.valence.instructionCondition ||
        sign.synsem.valence.instructionReferences?.length || sign.synsem.nonlocal?.scopeRequirements?.length ||
        sign.synsem.valence.instructionActions?.length !== 1 || owner.args.indexOf(binding.argument) < 0 ||
        sign.span.end >= end || selectedQualifiedMaterialEnd(owner) !== owner.span.end ||
        owner.span.end !== context.tokens[sign.span.end - 1].sourceEnd) continue;
    for (const { sign: after } of starts[sign.span.end] ?? []) {
      const event = after?.synsem.cont.eventSelections?.[0];
      if (!after || after.span.end !== end || !event || after.synsem.cont.eventSelections?.length !== 1 ||
          !preparedMaterialUse(owner, event)) continue;
      const joined = registeredNativeDaughter(unify, context, sign, after);
      if (!joined || joined.warnings?.length || !realizesAmount(dose, joined.synsem.head.dose) ||
          joined.consumedTokenIndices.length !== end - start || joined.synsem.valence.instructionActions?.length !== 1) continue;
      const actual = joined.synsem.valence.instructionActions[0];
      if (selectedActionOrigin(actual) !== selectedActionOrigin(owner) ||
          actual.span.end !== context.tokens[end - 1].sourceEnd ||
          actual.args.indexOf(event.timing!.arguments![0]) < 0) continue;
      if (material && !equalStructuredValues(material.synsem, joined.synsem)) return;
      material = joined;
    }
  }
  return material;
}

/** Ask the standalone measurement proof for the same constituent at an
 * authored sentence boundary. A lexical requirement nominates the interval;
 * only the original Amount, Time and receiving Action can close it. */
export function localMeasuredActivity(context: HpsgClauseContext, starts: Daughters,
  start: number, end: number, unify: HpsgPhraseRule<HpsgClauseContext>) {
  for (const { sign } of starts[start] ?? []) {
    const owner = sign?.synsem.valence.instructionActions?.[0];
    if (!sign?.synsem.head.method || !owner) continue;
    for (const argument of owner.args) if (argument.role === AdviceArgumentRole.Activity) {
      const selected = lexicalArguments(context, starts, start, unify, undefined, true, end);
      if (!selected?.relation && selected?.members.length === 1 && selected.end === end)
        return measuredActivityRoot(context, unify, selected.members[0]);
      return;
    }
  }
}

function assembleMeasuredClockMember(context: HpsgClauseContext, unify: HpsgPhraseRule<HpsgClauseContext>,
  member: Administration): HpsgSign | undefined {
  let sign: HpsgSign | undefined;
  for (const d of member.daughters) {
    sign = sign ? registeredNativeDaughter(unify, context, sign, d) : d;
    if (!sign) return;
  }
  if (!sign || sign.warnings?.length || sign.span.start !== member.start || sign.span.end !== member.end ||
      sign.consumedTokenIndices.length !== member.end - member.start) return;
  return sign;
}

/** The existing simple measured member may close on its own authored
 * Clock list and finite Course. Neither qualifier can be omitted merely
 * because the shorter positioned Amount already forms a full scalar. */
function closedMeasuredClockCourse(context: HpsgClauseContext, unify: HpsgPhraseRule<HpsgClauseContext>,
  member: Administration): HpsgSign | undefined {
  const clock = member.time, owner = member.owner, bound = member.daughters[member.daughters.length - 1];
  const timing = clock?.synsem.head.schedule, course = bound?.synsem.head.schedule;
  const points = clock?.synsem.valence.temporal?.clocks?.[0];
  if (!owner || owner.polarity || owner.modality || member.prn || member.instruction || member.postposed ||
      !clock || !timing?.timeOfDay || timing.timeOfDay.length < 2 || timing.eventAlternatives ||
      clock.synsem.valence.temporal?.clocks?.length !== 1 || !points?.arguments ||
      points.values !== timing.timeOfDay || points.arguments.length !== timing.timeOfDay.length ||
      !course?.duration || !course.durationUnit || !course.sourceRanges?.length || clock.span.end !== bound.span.start ||
      bound.span.end !== member.end) return;
  const originalAmount = sole(member.daughters.map(sign => ({ sign })), d =>
    d.synsem.head.dose?.actionBinding !== undefined)?.synsem.head.dose?.actionBinding;
  const sign = originalAmount && !originalAmount.preparation && selectedActionOrigin(originalAmount.frame) === owner &&
    assembleMeasuredClockMember(context, unify, member);
  if (!sign || sign.synsem.head.dose?.actionBinding?.argument !== originalAmount.argument ||
      sign.synsem.head.schedule?.duration !== course.duration ||
      !equalStructuredValues(sign.synsem.head.schedule.timeOfDay, timing.timeOfDay) ||
      !sign.synsem.valence.temporal?.clocks?.some(actual => actual.sourceRange === points.sourceRange &&
        actual.arguments === points.arguments)) return;
  for (const d of member.daughters)
    if (!realizes(context, d.synsem, sign.synsem, owner, true, false)) return;
  return sign;
}

function closedMeasuredActivity(context: HpsgClauseContext, starts: Daughters,
  unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
  member: Administration, end: number, bare?: HpsgSynsem["head"]["dose"]): HpsgSign | undefined {
  if (member.start || !atClauseEnd(starts, end, context.limit)) return;
  return finishMeasuredMember(context, starts, utterance, measuredActivityRoot(context, unify, member, bare), end);
}

function finishMeasuredMember(context: HpsgClauseContext, starts: Daughters,
  utterance: HpsgPhraseRule<HpsgClauseContext>, sign: HpsgSign | undefined, end: number): HpsgSign | undefined {
  if (!sign) return;
  if (end < context.limit) {
    const stop = sole(starts[end], terminalDelimiter);
    if (!stop) return;
    sign = registeredNativeDaughter(utterance, context, sign, stop);
  }
  return sign?.consumedTokenIndices.length === context.limit ? sign : undefined;
}

/** A complete lexical Amount can itself head a temporal Activity.
 * Keep the Event as the timing witness even when its own delimiter
 * first forms a marked adjunct. An overt Action retains its own port. */
function unheadedActivityAmount(context: HpsgClauseContext, starts: Daughters,
  unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>, amount: HpsgSign) {
  const front = amount.span.start !== 0;
  const row = starts[front ? 0 : amount.span.end], dose = amount.synsem.head.dose;
  if (!row || !dose?.unit || dose.actionBinding || dose.defaulted || dose.unresolvedAmount || dose.clinicalQuantity ||
      dose.value === undefined && !dose.range || amount.synsem.head.method || amount.synsem.head.schedule) return;
  const time = sole(row, d => d.type === "event-complement-phrase" &&
    d.synsem.head.schedule?.activityTiming?.length === 1);
  if (!time || sole(starts[amount.span.start], d => !!d.synsem.head.dose?.unit) !== amount) return;
  let adjunct = time;
  if (front && time.span.end !== amount.span.start) {
    const link = sole(starts[time.span.end], d => d.type === "connector-sign" &&
      d.synsem.cont.coordinationMarker?.implicit === true && d.span.end === amount.span.start);
    const marked = link && registeredNativeDaughter(unify, context, time, link);
    if (!marked) return;
    adjunct = marked;
  }
  const end = front ? amount.span.end : time.span.end;
  const daughters = front ? [adjunct, amount] : [amount, adjunct];
  return closedMeasuredActivity(context, starts, unify, utterance, { start: 0, end, daughters, time }, end, dose);
}

/** Preview the registered lexical Clock list only inside a completely
 * proved original measured program. Partial, guarded or unlicensed
 * competing shapes receive the ordinary lexical inventory unchanged. */
function groundedJuxtaposedClockCourse(context: HpsgClauseContext, starts: Daughters,
  unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const { limit, tokens } = context;
  if (!starts[0]?.some(({ sign }) => sign?.synsem.head.method) || !tokens.some((token, i) =>
      token.kind === LexKind.TimeLike && tokens[i - 1]?.kind === LexKind.TimeLike)) return;
  const selection = lexicalArguments(context, starts, 0, unify, undefined, true, limit, timeOfDayRule(true));
  if (!selection?.selectedJuxtaposedClock ||
      selection.members.some(m => m.prn || m.instruction || m.postposed || m.antecedent ||
        !m.time?.synsem.head.schedule?.timeOfDay || m.owner && (m.owner.polarity || m.owner.modality))) return;
  if (selection.relation) {
    if (selection.members.length !== 2 || selection.mixed ||
        selection.relation !== "coordination" && selection.relation !== "alternative") return;
    const bound = sole(starts[selection.end], sign => sign.type === "schedule-sign" &&
      !!sign.synsem.head.schedule?.duration && !!sign.synsem.head.schedule.durationUnit);
    return bound && closeMeasuredClockPair(context, starts, unify, utterance, selection, bound);
  }
  if (!atClauseEnd(starts, selection.end, limit)) return;
  const product = closedMeasuredClockCourse(context, unify, selection.members[0]);
  return finishMeasuredMember(context, starts, utterance, product, selection.end);
}

/** Reuse the original timed Site/Amount receiver for a proved Clock list,
 * whether one lexical daughter or a closed scalar continuation supplied it. */
function closeMeasuredClockPair(context: HpsgClauseContext, starts: Daughters,
  unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
  selection: NonNullable<ReturnType<typeof lexicalArguments>>, bound?: HpsgSign): HpsgSign | undefined {
  const [left, right] = selection.members;
  if (selection.members.length !== 2 || selection.mixed ||
      selection.relation !== "coordination" && selection.relation !== "alternative") return;
  const edge = right.marker, end = bound?.span.end ?? selection.end;
  if (!edge || !atClauseEnd(starts, end, context.limit)) return;
  const a = left.daughters.find(d => d.synsem.head.dose?.unit), b = right.daughters.find(d => d.synsem.head.dose?.unit);
  const sites = selection.members.map(m => m.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site);
  if (!a?.synsem.head.dose?.unit || a.synsem.head.dose.unit !== b?.synsem.head.dose?.unit ||
      !sites[0]?.coding?.code || !sites[1]?.coding?.code ||
      equalStructuredValues(sites[0].coding, sites[1].coding)) return;
  const leftSign = assembleMeasuredClockMember(context, unify, left);
  const rightSign = selection.closedClockContinuation ?? assembleMeasuredClockMember(context, unify, right);
  if (!leftSign || !rightSign || bound && rightSign.span.end !== bound.span.start) return;
  const qualified = bound ? registeredNativeDaughter(unify, context, rightSign, bound) : rightSign;
  const tail = qualified && registeredNativeDaughter(utterance, context, edge, qualified);
  const group = tail && registeredNativeDaughter(utterance, context, leftSign, tail);
  const program = group?.synsem.cont.utterance, link = program?.links[0];
  if (!group || group.warnings?.length || !program || program.pending || program.members.length !== 2 ||
      program.links.length !== 1 || link?.kind !== selection.relation || link.sourceRange !== edge.synsem.cont.coordinationMarker?.sourceRange) return;
  for (let i = 0; i < program.members.length; i++) {
    const m = selection.members[i], row = program.members[i], local = i ? rightSign : leftSign;
    const expectedDose = i ? b.synsem.head.dose! : a.synsem.head.dose!;
    if (!realizesAmount(expectedDose, row.synsem.head.dose) ||
        row.sourceRange.start !== context.tokens[m.start].sourceStart ||
        row.synsem.valence.site?.range !== local.synsem.valence.site?.range ||
        !realizes(context, m.time!.synsem, row.synsem, m.owner, true, false, bound ? undefined : "timeOfDay") ||
        bound && !realizes(context, bound.synsem, row.synsem, m.owner, true, false) ||
        selection.relation === "alternative" && (!row.choice || row.choice.nested) ||
        selection.relation !== "alternative" && row.choice) return;
    // The original local Clock/cadence equation already determined the
    // daily count from its points. Do not re-unify the resolved schedule.
    if (!bound && !equalStructuredValues(row.synsem.head.schedule, local.synsem.head.schedule)) return;
  }
  if (selection.relation === "alternative" &&
      (program.members[0].choice!.groupId !== program.members[1].choice!.groupId ||
       program.members[0].choice!.branchId === program.members[1].choice!.branchId)) return;
  return finishMeasuredMember(context, starts, utterance, group, end);
}

export function coordinatedDaughterDomains(context: HpsgClauseContext, starts: Daughters,
  unify?: HpsgPhraseRule<HpsgClauseContext>,
  completeSingle?: { utterance: HpsgPhraseRule<HpsgClauseContext>; selectedAmount?: HpsgPhraseRule<HpsgClauseContext>; receive(sign: HpsgSign): void },
  scopeStart = 0) {
  const { limit, tokens } = context;
  if (!scopeStart && unify && completeSingle) {
    const grounded = groundedJuxtaposedClockCourse(context, starts, unify, completeSingle.utterance);
    if (grounded) { completeSingle.receive(grounded); return; }
  }
  // The first independently measured Action need not start the clause.
  // Locate the Method by its Amount's actual frame. No prefix reading
  // is chosen here, including the preceding connector and its governor.
  let begin = scopeStart, method = scopeStart;
  let governor: AdviceFrame | undefined;
  search: for (let i = scopeStart; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence } = sign.synsem;
    if (head.method && valence.instructionActions?.length === 1) {
      governor = selectedActionOrigin(valence.instructionActions[0]);
      method = i;
    }
    // A preparation quantity belongs to the preceding transfer.
    // The measured and lexical argument rules both require an
    // administration Amount. Keep looking for its actual governor.
    if (head.dose?.unit && !head.dose.actionBinding?.preparation) {
      if (head.dose.actionBinding && selectedActionOrigin(head.dose.actionBinding.frame) === governor) begin = method;
      else if (!governor) {
        begin = i;
        if (!scopeStart && unify && completeSingle && !head.dose.actionBinding && (i || sign.span.end < limit)) {
          const root = unheadedActivityAmount(context, starts, unify, completeSingle.utterance, sign);
          if (root) { completeSingle.receive(root); return; }
        }
      }
      break search;
    }
  }
  // A marker can also begin an instruction containing the Method
  // and its Amount. Both left edges compete inside the same operand.
  let intro = begin;
  if (begin > scopeStart) for (let i = scopeStart; i < begin; i++) {
    for (const { sign } of starts[i] ?? []) if (sign && sign.span.end > begin) {
      if (i !== begin - 1 || sign.type !== "instruction-sign" ||
          !starts[i]?.some(({ sign: marker }) => marker?.type === "connector-sign" && marker.span.end === begin) ||
          !starts[begin]?.some(({ sign: head }) => head?.synsem.head.method &&
            starts[head.span.end]?.some(({ sign: amount }) => amount?.span.end === sign.span.end &&
              amount.synsem.head.dose?.actionBinding &&
              amount.synsem.head.dose.actionBinding.frame === head.synsem.valence.instructionActions?.[0]))) return;
      intro = i;
    }
  }
  if (!starts[begin]?.some(({ sign }) => sign?.synsem.head.method || sign?.synsem.head.dose)) return;
  if (unify && begin > scopeStart && siteMeasureEntrance(starts, scopeStart)?.span.end === begin) begin = intro = scopeStart;
  let selection = lexicalArguments(context, starts, begin, unify, undefined, !!completeSingle && begin === scopeStart);
  if (selection?.closedClockContinuation && unify && completeSingle) {
    const closed = closeMeasuredClockPair(context, starts, unify, completeSingle.utterance, selection);
    if (closed) { completeSingle.receive(closed); return; }
    selection = undefined;
  }
  if (selection && !selection.relation && unify && completeSingle && begin === scopeStart && selection.members.length === 1) {
    const closed = closedMeasuredActivity(context, starts, unify, completeSingle.utterance, selection.members[0], selection.end);
    if (closed) { completeSingle.receive(closed); return; }
  }
  const lexical = selection?.relation ? selection : undefined;
  const measured = lexical ? undefined : measuredArguments(context, starts, begin);
  const closed = lexical ?? (!measured && unify ? selectedPatientArguments(context, starts, begin) : undefined);
  const projection = closed ?? measured;
  if (!projection?.relation) return;
  const { members, relation, mixed } = projection;
  if (intro < begin && closed) return;
  const partition = lexical?.partition;
  const phases = partition || relation === "independent" || relation === "sequence";
  const patientActivities = !begin && !mixed && closed && !lexical && relation === "coordination"
    ? patientComplements(context, starts, members) : undefined;
  let end = projection.end;
  if (patientActivities) end = members[members.length - 1].end = patientActivities.stop;
  // Each marker takes a complete right operand. A repeated sequence
  // of positions can make that operand a whole additive program.
  // Without alignment, preserve every bracketing of the mixed links.
  const width = closed && mixed && !partition && parallelPositions(members.length,
    i => members[i].link === "alternative", i => members[i].time?.synsem.head.schedule);
  if (width) for (let i = 0; i < members.length; i++) {
    members[i].programEnd = members[i - i % width + width - 1].end;
  }
  if (partition) {
    // Even on the fully observed agenda a step requires its whole
    // right operand. Require the exact Course on all its members.
    let stop = end, bound: HpsgSign | undefined;
    for (let i = members.length - 1; i >= 0; i--) {
      const m = members[i];
      if (m.groupBound) bound = m.groupBound;
      m.sharedBound = bound;
      if (m.link === "sequence" || m.link === "independent" || m.link === "adjacent") {
        m.programEnd = stop;
        stop = m.marker?.span.start ?? m.start;
        bound = undefined;
      }
    }
  }

  // The original paired anatomical operand is not a foreign time or
  // an unresolved outside member merely because its Site needs the
  // other measured head. Local and common Courses still go through U.
  const [leftMember, rightMember] = members;
  const leftSite = leftMember?.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site;
  const lateralSite = rightMember?.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site;
  const lateralUnit = leftMember?.daughters.find(d => d.synsem.head.dose)?.synsem.head.dose?.unit;
  const pairedLateralOperands = !!lexical && !begin && !mixed && members.length === 2 && !!leftMember.owner &&
    !leftMember.owner.polarity && !leftMember.owner.modality && !rightMember.owner && rightMember.link === "coordination" &&
    rightMember.marker?.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
    !rightMember.marker.synsem.cont.coordinationMarker.implicit && !!leftSite?.coding &&
    !!lateralSite?.lateralComplement && !!lateralUnit &&
    rightMember.daughters.find(d => d.synsem.head.dose)?.synsem.head.dose?.unit === lateralUnit &&
    members.every(m => !m.antecedent && !m.prn && !m.openSite && !m.postposed &&
      !m.accompaniment && m.time?.synsem.head.schedule?.when?.length === 1);
  function completeLateral(unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
    if (!pairedLateralOperands || !leftSite || !lateralSite) return;
    const expected = fillLateralSite(lateralSite, leftSite, context.options);
    if (!expected?.coding) return;
    const terminal = sole(starts[limit - 1], s => s.span.end === limit && terminalDelimiter(s));
    const stop = terminal?.span.start ?? limit;
    const common = end < stop ? closedCourseDurationAt(context, starts, end) : undefined;
    const domains = members.map(m => m.daughters.find(d => d.synsem.head.schedule?.duration !== undefined));
    if (end === stop ? domains.some(d => !d) : common?.span.end !== stop || domains.some(Boolean)) return;
    const operands: HpsgSign[] = [];
    for (const member of members) {
      let value: HpsgSign | undefined;
      for (const daughter of member.daughters) {
        value = value ? registeredNativeDaughter(unify, context, value, daughter) : daughter;
        if (!value) return;
      }
      if (!value || value.span.end !== member.end || value.consumedTokenIndices.length !== member.end - member.start ||
          !value.synsem.head.dose || value.synsem.cont.utterance || value.warnings?.length) return;
      operands.push(value);
    }
    const edge = rightMember.marker!, marker = edge.synsem.cont.coordinationMarker!;
    const marked = registeredNativeDaughter(utterance, context, edge, operands[1]);
    let result = marked && registeredNativeDaughter(utterance, context, operands[0], marked);
    if (common && result) result = registeredNativeDaughter(utterance, context, result, common);
    if (terminal && result) result = registeredNativeDaughter(utterance, context, result, terminal);
    const u = result?.synsem.cont.utterance;
    if (!result || result.span.start || result.span.end !== limit || result.consumedTokenIndices.length !== limit ||
        result.warnings?.length || u?.pending || u?.members.length !== 2 || u.links.length !== 1 ||
        u.links[0].kind !== "coordination" || u.links[0].condition || u.links[0].implicit ||
        !equalStructuredValues(u.links[0].sourceRange, marker.sourceRange)) return;
    for (let i = 0; i < 2; i++) {
      const member = u.members[i], actual = member.synsem, original = operands[i].synsem;
      const source = i ? expected : leftSite;
      const courseDaughter = (common ?? domains[i])?.synsem;
      const course = courseDaughter?.head.schedule, range = courseDaughter?.valence.temporal?.durations?.[0]?.sourceRange;
      if (member.choice || !original.head.dose || !realizesAmount(original.head.dose, actual.head.dose) ||
          !equalStructuredValues(source.coding, actual.valence.site?.coding) ||
          !equalStructuredValues(source.range, actual.valence.site?.range) ||
          !equalStructuredValues(original.head.schedule?.when, actual.head.schedule?.when) ||
          actual.head.schedule?.duration !== course?.duration ||
          actual.head.schedule?.durationUnit !== course?.durationUnit || !range ||
          !actual.valence.temporal?.durations?.some(d => d.sourceRange === range)) return;
    }
    return result;
  }

  const measuredGroup = !mixed && lexical && atClauseEnd(starts, end, limit) &&
    (end === limit || starts[end]!.length === 1) &&
    (relation === "alternative" || relation === "coordination") && members.every(m => m.owner && m.time &&
      !m.prn && !m.antecedent && m.daughters.some(d => d.synsem.head.dose?.actionBinding));
  const prefix = begin > scopeStart && measuredGroup ? scheduledProcedureScope(context, starts, begin) : undefined;
  const incoming = begin > scopeStart && measuredGroup && starts[begin - 1]?.length === 1 ? starts[begin - 1]![0].sign : undefined;
  const boundary = incoming && incoming.span.end === begin && memberBoundary(incoming) === "independent" &&
    (prefix || members.some(m => m.accompaniment)) ? incoming : undefined;
  const bounds = withholdingBounds(context, starts, begin, end, terminalDelimiter);
  let targeted = false, localEnd = end, requiredEnd = end;
  let cadence = false;
  // A position-selecting Action needs the complete list of recipients,
  // including their own Calendar. An explicit Amount and Clock also
  // select across the list, even when its last dose has a different
  // quantity. Keep a common duration outside.
  for (let i = end; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (sign?.synsem.valence.instructionWithholding?.some(
        h => (h.target.when?.length || h.target.dose && h.target.timeOfDay?.length && !h.calendarAdviceOnly) &&
          !h.requiresNegation && !h.adviceOnly)) targeted = true;
    // A Time, quantity or PRN may still modify an earlier member.
    // Keep both attachment orders, but a partial winner cannot certify
    // independence while leaving that argument outside its coverage.
    // The registered conditional reading may carry the same local PRN in
    // its guard rather than on valence.prn. Only a proven postposed
    // indication blocks certification; an open next command is not one.
    const localNeed = !closed && sign?.synsem.valence.instructionCondition?.prnReading &&
      postposedNeed(starts, i, true) === sign;
    if (sign && (sign.synsem.valence.temporal || sign.synsem.valence.prn || localNeed) &&
        !(lexical?.independent && i === end && starts[i]!.length === 1 && unboundNumeral(sign, limit)))
      requiredEnd = Math.max(requiredEnd, sign.span.end);
    if (sign?.synsem.valence.temporal?.independentCadence) cadence = true;
    const schedule = sign?.synsem.head.schedule;
    if (!closed && !targeted && sign && schedule && !schedule.duration) localEnd = Math.max(localEnd, sign.span.end);
  }
  // A recurrent Event can take an independent cadence before it
  // attaches to the measured coordination. Its governor can attach
  // on either side. Keep both the whole Event and its nominal open.
  const continuation = targeted && lexical && !begin && !mixed && relation === "coordination" &&
    measuredSequenceAfterHold(context, starts, end, members);
  const final = members[members.length - 1];
  const at = closed ? -1 : final.daughters[0].span.end;
  let core = -1, nominal = -1, occurrenceEnd = -1;
  if (!closed && cadence && !targeted) for (const { sign } of starts[at] ?? []) {
    const event = sign?.synsem.cont.eventSelections?.[0], part = event?.daughters[0];
    if (!sign || event?.representation !== "schedule" || !part?.recurring ||
        part.nominal.start <= at || part.nominal.end !== sign.span.end || sign.span.end > end ||
        !final.daughters.some(d => d.span.start === at && d.span.end === sign.span.end)) continue;
    core = at;
    nominal = part.nominal.start;
    occurrenceEnd = sign.span.end;
    break;
  }
  // A declared terminal Site selector can observe several real closed
  // Amount incidences. Schedule and anatomical selectors use the same
  // outer dependency so no unfinished suffix may claim it. Only certify
  // this lease when the finished native root proves every actual view.
  let anatomicalSelector = false;
  if (closed && unify && !width && !phases && !begin && end < limit) {
    for (let i = end; i < limit && !anatomicalSelector; i++) for (const { sign } of starts[i] ?? []) {
      for (const candidate of sign?.synsem.valence.instructionWithholding ?? []) {
        const target = candidate.target;
        if (!target.site || target.members && !sharedSiteClocks(target) || target.quantifier || target.clockWindow ||
            target.durationBounded || target.hasUnconsumedSource || target.allocationUnresolved ||
            candidate.adviceOnly || candidate.calendarAdviceOnly || candidate.requiresNegation) continue;
        let recipients = 0;
        for (const member of members) {
          const site = member.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site;
          const parts = site && anatomicalRecipientParts(site);
          if (parts?.some(part => selectsAnatomicalSite(target.site!, part))) recipients++;
        }
        if (recipients > 1) { anatomicalSelector = true; break; }
      }
    }
  }
  // The lexical Site licenses seeking a full attachment. Preserve the
  // partial agenda for a homogeneous series until that attachment exists.
  const anatomicalDomain = mixed && anatomicalSelector;
  // Keep the original lexical receipts for a possible measured
  // continuation after a bound condition. Do not rescan chart-built
  // phrases when validating the continuation's actual native donors.
  let continuationStarts: Daughters | undefined;
  let pendingAnatomical = false, measuredContinuation = false;
  if (closed && unify && !begin && !phases) scan: for (let i = end; i < limit; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      if (pendingAnatomical && sign.synsem.head.method?.headClass === "administration") {
        measuredContinuation = true;
        break scan;
      }
      if (sign.synsem.valence.instructionWithholding?.some(hold =>
          hold.target.site && !hold.adviceOnly && !hold.calendarAdviceOnly && !hold.requiresNegation)) pendingAnatomical = true;
    }
  }
  if (measuredContinuation) {
    const snapshot: Array<Array<{ sign: HpsgSign | undefined }> | undefined> = [];
    for (let i = end; i < limit; i++) {
      const row = starts[i];
      if (row) snapshot[i] = row.map(entry => ({ sign: entry.sign }));
    }
    continuationStarts = snapshot;
  }
  // An elided Amount or a Course following a choice can leave
  // both an Amount and a Time available for further attachment.
  const attachments = lexical?.openAttachments && !lexical.clockNeed ? new Map<number, Administration>() : undefined;
  const competing = !!closed && members.some(m => openArgument(m));
  // A Site-selecting procedure can modify the administration. The
  // coordination is then between Actions, not two Course recipients.
  // Its marker licenses the same complete local operand in either role.
  // A terminal cadence or clock can be the Method's own Time without
  // contributing an Event. Its exact signed source remains compulsory.
  const located = !begin && closed && !lexical && !mixed;
  const directTime = located &&
    final.time?.type === "schedule-sign" && !final.time.synsem.cont.eventSelections?.length &&
    atClauseEnd(starts, end, limit);
  const selectedActivities = located &&
    members.every(m => !m.prn && m.owner && !m.daughters.some(d => d.synsem.head.dose) &&
      !!m.daughters[0].synsem.head.method?.procedureHead === (m !== final) &&
      (m.activityOperand || m.time?.synsem.cont.eventSelections?.length === 1 || m === final && directTime));
  // A schedule can govern a conjunction. A conditional Need may
  // instead bind to the marked administration before coordination.
  // In either case the recipient must preserve the actual signed
  // modifier. An alternative does not establish common scope.
  const outer = selectedActivities && !atClauseEnd(starts, end, limit);
  // A provisional Activity must account for a complete procedural
  // operand. Its marked edge cannot bind across another dependent.
  if (!lexical && closed && members.some(m => m.activityOperand) &&
      (!selectedActivities || outer || final.activityOperand ||
        members.some(m => m !== final && (!m.activityOperand || m.time!.span.end !== m.end)))) return;
  let modifiers: HpsgSign[] | undefined;
  if (outer && relation === "coordination") for (const { sign } of starts[end] ?? []) {
    if (!sign || !atClauseEnd(starts, sign.span.end, limit) ||
        sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) continue;
    const { head, valence } = sign.synsem;
    if ((sign.type === "schedule-sign" || sign.type === "event-complement-phrase") && head.schedule ||
        valence.instructionCondition?.prnReading || valence.prn) (modifiers ??= []).push(sign);
  }
  const locatedActivities = selectedActivities && (!outer || !!modifiers);
  function ownsModifier(sign: HpsgSign, actual: HpsgSynsem | NativeUnificationSource): boolean {
    const synsem = nativeSourceMeaning(actual), valence = sign.synsem.valence;
    const need = valence.prn ?? valence.instructionCondition?.prnReading;
    if (!need) return realizes(context, sign.synsem, synsem, final.owner, true, true);
    // The guard's conditional feature is discharged on attachment.
    const { conditional, ...bound } = need;
    return !("producing" in synsem) && equalStructuredValues(bound, synsem.valence.prn);
  }
  function ownsVerbalActivity(event: HpsgEventSelection, step: PendingActivity,
    observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    return event.kind === "complement" && event.start === step.start && event.end === step.candidate.span.end &&
      event.daughters.length === 1 && event.daughters[0].relation === step.relation &&
      event.daughters[0].nominal.actionSynsem === step.candidate.synsem && admittedActivity(step, observe);
  }
  function ownsLocatedActivities(synsem: HpsgSynsem, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    const actions = synsem.valence.instructionActions, links = synsem.valence.instructionCoordinations;
    const events = synsem.cont.eventSelections;
    const count = directTime ? members.length - 1 : members.length;
    if (actions?.length !== members.length || links?.length !== members.length - 1 ||
        !events || events.length < count) return false;
    if (modifiers ? !modifiers.some(sign =>
        events.length === count + (sign.synsem.cont.eventSelections?.length ?? 0) &&
        ownsModifier(sign, synsem)) : events.length !== count) return false;
    for (let i = 0; i < members.length; i++) {
      const m = members[i], action = actions[i], event = events[i];
      const original = m.time!.synsem.cont.eventSelections?.[0];
      const site = m.owner!.args.find(a => a.role === AdviceArgumentRole.Site);
      if (!site || !action.args.some(a => a === site || equalStructuredValues(a, site)) ||
          selectedActionOrigin(action) !== m.owner) return false;
      if (i) {
        const link = links[i - 1], marker = m.marker!.synsem.cont.coordinationMarker!;
        if (link.left !== actions[i - 1] || link.right !== action || link.coordination !== marker.coordination ||
            !equalStructuredValues(link.sourceRange, marker.sourceRange)) return false;
      }
      if (m === final && directTime)
        return equalStructuredValues(m.daughters[0].synsem.head.method, synsem.head.method) &&
          equalStructuredValues(m.time!.synsem.head.schedule, synsem.head.schedule);
      if (patientActivities) {
        const selected = patientActivities.selected[event.start];
        if (!selected || event.owner !== action || event.start !== m.time!.span.start || event.end !== m.end ||
            event.daughters.length !== 1) return false;
        if (selected === m.time) {
          if (!original || !equalEventComplement(event.daughters[0], original.daughters[0])) return false;
        } else if (event.daughters[0].nominal.actionSynsem !== selected.synsem) return false;
        continue;
      }
      if (event.owner !== action ||
          event.representation !== (m === final ? "schedule" : "instruction") ||
          event.daughters.length !== 1) return false;
      const step = m.activityOperand;
      if (step) {
        if (!ownsVerbalActivity(event, step, observe)) return false;
      } else if (!original || event.start !== original.start || event.end !== original.end ||
          original.kind !== event.kind || original.daughters.length !== 1 ||
          !equalEventComplement(event.daughters[0], original.daughters[0])) return false;
    }
    return true;
  }

  // Sharing one Amount does not open every other predicate. A measured
  // command with all its own daughters can supply a local operand. Keep
  // the final command open if a following qualifier can take wider scope.
  const terminal = !!attachments && begin === scopeStart && atClauseEnd(starts, end, limit);
  // An omitted Amount keeps its antecedent live until the choice
  // closes. A following measured Action can still select its own
  // Course if every alternative supplies its own Clock and Calendar.
  function courseAfterChoice() {
    if (!attachments || !lexical || !mixed || lexical.competingChoices || lexical.fronted ||
        begin || intro || width || phases || competing || targeted || end >= limit ||
        !final.owner || final.owner === members[0].owner || final.link !== "coordination") return;
    for (const m of members) {
      if (m.prn || m.postposed || m.sharedBound || m.groupBound || m.alternateAmounts ||
          m !== members[0] && !m.marker) return;
      const measured = m === members[0] || m === final;
      if (measured) {
        const method = m.daughters[0].synsem.head.method, dose = m.daughters[1]?.synsem.head.dose;
        if (m.antecedent || !m.owner || m.owner.modality || m.owner.polarity ||
            method?.headClass !== "administration" || method.procedureHead || !dose?.unit ||
            !dose.actionBinding || dose.actionBinding.preparation ||
            selectedActionOrigin(dose.actionBinding.frame) !== m.owner) return;
      } else if (m.antecedent !== members[0] || m.link !== "alternative" || m.owner) return;
      const day = m.daughters[m.daughters.length - 1], clock = m.time;
      if (!day.synsem.head.schedule?.dayOfWeek?.length || !clock) return;
      // A governed Day retains the lexical nominal as its Time.
      if (clock.synsem.head.schedule?.dayOfWeek) {
        if (m !== final || m.daughters.length !== 3 || clock.span.end !== day.span.end ||
            !equalStructuredValues(clock.synsem.head.schedule.dayOfWeek, day.synsem.head.schedule.dayOfWeek)) return;
      } else if (m.daughters.length !== (measured ? 4 : 2) || clock !== m.daughters[m.daughters.length - 2] ||
          clock.synsem.head.schedule?.timeOfDay?.length !== 1 || !selectedTimeDaughter(starts, clock)) return;
    }
    const course = selectedCourseDuration(context, starts, final.daughters[final.daughters.length - 1], final.owner);
    return course && atClauseEnd(starts, course.span.end, limit) ? course : undefined;
  }
  function independentOperand(m: Administration): boolean {
    // With competing choices a marker can select a measured core or
    // a complete group. Preserve their native construction order.
    if (lexical?.competingChoices && m.marker) return false;
    return !openArgument(m) && !m.antecedent && (m !== final || terminal);
  }
  const cells: (Administration | undefined)[] = [], tails: (Administration | undefined)[] = [];
  if (!closed) {
    const last = members[members.length - 1];
    if (targeted) end = last.end = localEnd;
    last.daughters = last.daughters.filter(d => d.span.end <= end);
  }
  for (const member of members) {
    if (member.marker) tails[member.marker.span.start] = member;
    if (member.groupBound) cells[member.groupBound.span.start] = member;
    if (attachments && member.marker) {
      if (member.time) attachments.set(member.time.span.end, member);
      for (const d of member.daughters) if (d.synsem.head.dose) attachments.set(d.span.end, member);
    }
    if (patientActivities || openArgument(member) && !attachments) {
      for (let i = member.start; i < member.end; i++) cells[i] = member;
    } else if (closed && !attachments) for (const d of member.daughters) cells[d.span.start] = member;
    else for (let i = member.start; i < member.end; i++) {
      if (starts[i]?.some(({ sign }) => sign && sign.span.end > member.end)) return;
      cells[i] = member;
    }
  }
  if (intro < begin) cells[intro] = members[0];
  // These are the two original non-extent Event queries below. Each actual
  // selected lexical query retains its own immutable prefix observation.
  const activityEventRows = new WeakMap<PendingActivity, WeakMap<object, number>>();
  const immediateEventRows = new WeakMap<HpsgSign, WeakMap<object, number>>();
  function eventPresent(source: RetainedClinicalSource, rows: WeakMap<object, number>,
    accepts: (event: HpsgEventSelection) => boolean): boolean {
    const events = retainedEvents(source);
    return !!events && foldPhaseRow(events, rows,
      (present, event) => present === 1 || accepts(event) ? 1 : 0,
      (left, right) => left === 1 || right === 1 ? 1 : 0) === 1;
  }
  function fills(member: Administration, actual: HpsgSynsem | NativeUnificationSource): boolean {
    actual = nativeSourceMeaning(actual);
    const source = "producing" in actual ? actual : undefined;
    const synsem = "producing" in actual ? undefined : actual;
    const head = "procedure" in actual ? actual.procedure.head : actual.head;
    const temporal = synsem?.valence.temporal;
    // A recurring daypart and its meal must select one occurrence.
    // Apply the utterance relation before the operand can distribute
    // either argument, including on the final unmarked edge.
    const events = synsem?.cont.eventSelections;
    if (member.siteGroup) {
      const group = (source ? "procedure" in source ? undefined : source.site : synsem!.valence.site)?.coordination;
      if (!group || group.coordination !== member.siteGroup.coordination ||
          group.targets.length !== member.siteGroup.sites.length ||
          !member.siteGroup.sites.every((site, i) => equalStructuredValues(site.synsem.valence.site, group.targets[i])))
        return false;
    }
    if (member.activityOperand) {
      const activity = member.activityOperand;
      const matches = (event: HpsgEventSelection) =>
        event.daughters[0]?.nominal.actionSynsem === activity.candidate.synsem;
      let present: boolean | undefined;
      if (source) {
        let rows = activityEventRows.get(activity);
        if (!rows) activityEventRows.set(activity, rows = new WeakMap());
        present = eventPresent(source, rows, matches);
      } else present = events?.some(matches);
      if (!present) return false;
    }
    // Independent/marked Events are instruction selections. The sparse
    // Procedure starts with Event-free duration Actions or the original
    // procedure Method/material instruction Event; joins and marker attachment
    // retain those records. Neither publisher supplies these schedule Events.
    if (!closed && events && sharedDaypartMeal(events)) return false;
    const meals = member.adjacentMeals;
    if (meals && (source || !events?.some(e => e.representation === "schedule" && e.daughters.length === meals.nominals.length &&
        e.daughters.every((d, i) => d.nominal === meals.nominals[i] && d.relation === meals.direction)))) return false;
    return member.daughters.every((d, i) => {
      if (d.type === "connector-sign") {
        // A neutral Amount introducer is discharged by its governor's
        // measured complement. Calendar links still need a Time witness.
        const next = member.daughters[i + 1];
        if (member.owner && next && amountIntroducer(d) && bindsAmount(member.owner, d.span.end, next))
          return realizes(context, next.synsem, actual, member.owner, true, true);
        return temporal?.constraints?.some(c =>
          c.sourceRange.start <= tokens[d.span.start].sourceStart && c.sourceRange.end >= tokens[d.span.end - 1].sourceEnd);
      }
      const schedule = d.synsem.head.schedule;
      if (closed && member.accompaniment === d)
        return realizes(context, d.synsem, actual, member.owner, false, true);
      if (closed) return !schedule || realizes(context, d.synsem, actual, member.owner, true, true) ||
        ownsAccompaniment(context, member, d, actual);
      const modified = d.synsem.cont.eventSelections?.[0]?.daughters[0];
      const immediate = modified?.immediateSource;
      if (immediate) {
        const matches = (event: HpsgEventSelection) => event.daughters.some(t =>
          t.immediateSource?.start === immediate.start && t.immediateSource.end === immediate.end &&
          t.nominal === modified.nominal && t.relation === modified.relation && t.quantity?.minutes === 0);
        if (!source) return events?.some(matches);
        let rows = immediateEventRows.get(d);
        if (!rows) immediateEventRows.set(d, rows = new WeakMap());
        return eventPresent(source, rows, matches);
      }
      if (!schedule) return realizes(context, d.synsem, actual, member.owner, true, true) ||
        d === member.daughters[0] && member.alternateAmounts?.some(other =>
          realizes(context, other.synsem, actual, selectedActionOrigin(other.synsem.head.dose!.actionBinding!.frame), true, true));
      if (schedule.dayOfWeek) return !!synsem && realizesWeekdays(schedule, synsem);
      // The selected Time can acquire further arguments. Its actual
      // source still belongs to this same measured recipient.
      // A higher attachment can consume the governor separately.
      // The same nominal must still be timed on this actual recipient.
      if (member === final && d.span.start === core && d.span.end === occurrenceEnd &&
          head?.schedule?.sourceRanges?.some(r => r.start <= tokens[nominal].sourceStart &&
            r.end >= tokens[d.span.end - 1].sourceEnd)) return true;
      return schedule.sourceRanges?.every(x => head?.schedule?.sourceRanges?.some(y =>
        y.start <= x.start && y.end >= x.end));
    });
  }
  function precedesTime(at: number) {
    return at === core || at === nominal;
  }
  // A local prefix can become an operand in the ordinary chart. Apply
  // the same selected-argument check as completed() before allocating
  // its mother. Intermediate steps may still have an intervening argument
  // to consume, but must stay within the selected member.
  function admitLocal(_type: HpsgSign["type"], start: number, stop: number,
    synsem: HpsgSynsem, consumed: number): boolean {
    const member = cells[start];
    return !!member && member.start === start && stop <= member.end &&
      (stop < member.end || consumed === stop - start && fills(member, synsem));
  }
  // A selected calendar can separate the positions of one measured
  // administration. Only its implicit projections share an operand. An
  // explicit connector, phase or other amount still starts a new member.
  type Course = NonNullable<HpsgSynsem["cont"]["utterance"]>;
  function lastProjection(member: Administration, rows: Course["members"], links: Course["links"], first: number): number {
    const head = rows[first];
    if (!fills(member, head.synsem)) return -1;
    const dose = head.synsem.head.dose;
    if (!dose?.actionBinding || head.choice || head.allowance || member.postposed) return first;
    const owner = selectedActionOrigin(dose.actionBinding.frame);
    let held = !!head.synsem.cont.clinicalAdjunct?.excludedWeekdays?.length;
    let last = first;
    while (last + 1 < rows.length) {
      const row = rows[last + 1], link = links[last];
      if (row.sourceRange.start !== head.sourceRange.start || row.sourceRange.end !== head.sourceRange.end) break;
      if (!link?.implicit || link.kind !== "coordination" || link.from !== last || link.to !== last + 1 ||
          link.sourceRange.start !== owner.span.start || link.sourceRange.end !== owner.span.end ||
          row.phase !== head.phase || row.choice || row.allowance || !realizesAmount(dose, row.synsem.head.dose) ||
          !fills(member, row.synsem)) return -1;
      if (row.synsem.cont.clinicalAdjunct?.excludedWeekdays?.length) held = true;
      last++;
    }
    return last === first || held ? last : -1;
  }
  function completed(sign: NativeClinicalDaughter): boolean {
    const member = cells[sign.span.start];
    if (member && member.start === sign.span.start && member.end === sign.span.end) {
      const actual = nativeSourceMeaning(sign);
      const course = !closed && !("producing" in actual) && actual.cont.utterance;
      return course && !course.pending && course.members.length > 1
        ? lastProjection(member, course.members, course.links, 0) === course.members.length - 1
        : fills(member, actual);
    }
    const tail = !closed && tails[sign.span.start];
    if (!tail || sign.span.end !== tail.end) return true;
    const meaning = nativeSourceMeaning(sign);
    const actual = !("producing" in meaning) && meaning.cont.utterance?.members[0];
    return !!actual && fills(tail, actual.synsem);
  }
  function supplies(owner: HpsgSign, start: number, stop: number,
    rule: HpsgProductionIdentity): boolean {
    const member = cells[owner.span.start], selected = completeSingle?.selectedAmount;
    // An adjacent Amount can still receive a shared predicate across
    // phases. Its individual operand does not prove the partition.
    if (partition && owner.span.end === start) return false;
    if (!member?.owner || openArgument(member) || member.daughters[0] !== owner || owner.span.end > start ||
        !selected || !sameRegisteredDaughterProduction(selected, rule)) return false;
    // The original Method owns this precise selected Amount, adjacent or
    // separated. No other request on these spans inherits its receipt.
    if (member.alternateAmounts?.length || member.competing?.length) return false;
    for (const daughter of member.daughters) {
      if (daughter.span.start === start && daughter.span.end === stop && bindsAmount(member.owner, start, daughter))
        return true;
    }
    return false;
  }
  /** A postposed dependency may refine one native recipient into
   * orthogonal selected target views. Verify the original measured
   * incidences before asking whether the resulting root is complete. */
  function ownsPartition(root: HpsgSign): boolean {
    const course = root.synsem.cont.utterance;
    if (!course || !closed || !unify || !begin && end >= limit || phases || partition || mixed && !!width ||
        course.members.length <= members.length || course.links.length !== course.members.length - 1) return false;
    // Every actual independent dependency owns its complete native
    // projection. A second fully selected restriction does not invalidate
    // the first; only overlapping memberships need the unrestricted chart.
    function selection(synsem: HpsgSynsem) {
      const clinical = synsem.cont.clinicalAdjunct, target = clinical?.conditionTarget;
      const scoped = synsem.cont.scopedAdministrations, range = target?.sourceActionRanges?.[0];
      if (!clinical?.condition || !target?.site || target.members && !sharedSiteClocks(target) || target.clockWindow ||
          target.quantifier || target.durationBounded || target.hasUnconsumedSource || target.allocationUnresolved ||
          !scoped?.length || !range || target.sourceActionRanges!.length !== 1) return;
      const action = scoped[0].condition.boundWithholdingActions?.[0];
      if (!action) return;
      const origin = selectedActionOrigin(action);
      const residual = new Set<AdviceFrame>();
      const predicates: NonNullable<typeof scoped[number]["condition"]["predicateDaughter"]>[] = [];
      for (const { condition } of scoped) {
        const withholding = condition.boundWithholdingActions, selected = withholding?.[0];
        if (!condition.predicateDaughter || !selected || withholding?.length !== 1 ||
            predicates.indexOf(condition.predicateDaughter) >= 0 || selectedActionOrigin(selected) !== origin ||
            range.start !== selected.span.start || range.end !== selected.span.end) return;
        predicates.push(condition.predicateDaughter);
        for (const frame of condition.frames) {
          const current = selectedActionOrigin(frame);
          if (origin !== current) residual.add(current);
        }
      }
      return { synsem, target, clinical, predicate: predicates[0], predicates,
        origin, action, residual, retainedAdvice: new Set<AdviceFrame>(), covered: 0, unresolved: 0,
        remaining: target.members && new Set(target.timeOfDay) };
    }
    let lastScopeEnd = 0;
    const allocations: NonNullable<ReturnType<typeof selection>>[] = [];
    if (begin) {
      // A fronted complete conditional is an actual admitted daughter,
      // not an inferred postposed scope. Its predicate and selected
      // Action must be retained on the following native recipients.
      if (course.adjuncts?.length) return false;
      let prefix: NonNullable<ReturnType<typeof selection>> | undefined;
      for (const { sign } of starts[0] ?? []) {
        if (!sign || sign.span.start || sign.span.end !== begin || sign.consumedTokenIndices.length !== begin ||
            sign.type !== "conditional-instruction-phrase") continue;
        const witness = selection(sign.synsem);
        if (!witness || witness.predicates.length !== 1 || !course.members.some(row => row.synsem.cont.scopedAdministrations?.some(entry =>
          entry.condition.predicateDaughter === witness.predicate &&
          entry.condition.boundWithholdingActions?.some(action => selectedActionOrigin(action) === witness.origin))))
          continue;
        if (prefix && (witness.predicate !== prefix.predicate || witness.origin !== prefix.origin ||
            !equalStructuredValues(witness.target, prefix.target))) return false;
        prefix = witness;
      }
      if (!prefix) return false;
      allocations.push(prefix);
    } else {
      if (!course.adjuncts?.length) return false;
      const seen = new Set<object>();
      let through = tokens[end - 1].sourceEnd;
      for (const scope of course.adjuncts) {
        if (scope.from || scope.to !== course.members.length - 1 ||
            scope.boundaryPending || scope.alternativeGroup || scope.sourceRange.start < through) return false;
        const witness = selection(scope.synsem);
        if (!witness || witness.predicates.some(p => seen.has(p))) return false;
        for (const predicate of witness.predicates) seen.add(predicate);
        allocations.push(witness);
        through = scope.sourceRange.end;
      }
      lastScopeEnd = through;
    }
    const outgoing = new Map<number, typeof course.links[number]>();
    for (const link of course.links) {
      if (outgoing.has(link.from) || link.to !== link.from + 1 || link.condition) return false;
      outgoing.set(link.from, link);
    }
    let selectedMembers = members;
    if (continuationStarts && lastScopeEnd) {
      const suffix = course.members.findIndex(row => row.sourceRange.start >= lastScopeEnd);
      if (suffix > 0) {
        const incoming = outgoing.get(suffix - 1), start = course.members[suffix].sourceRange.start;
        if (!incoming || incoming.implicit || incoming.condition ||
            incoming.kind !== "coordination" && incoming.kind !== "alternative" ||
            incoming.sourceRange.start < lastScopeEnd || incoming.sourceRange.end > start) return false;
        let entry: HpsgSign | undefined, next = -1;
        for (let i = end; i < limit; i++) {
          if (tokens[i].sourceStart === start) { next = i; break; }
          if (tokens[i].sourceStart !== incoming.sourceRange.start) continue;
          for (const { sign } of continuationStarts[i] ?? []) {
            const marker = sign?.synsem.cont.coordinationMarker;
            if (sign?.type !== "connector-sign" || marker?.implicit ||
                marker?.coordination !== (incoming.kind === "alternative" ? "disjunction" : "conjunction") ||
                !equalStructuredValues(marker.sourceRange, incoming.sourceRange)) continue;
            if (entry) return false;
            entry = sign;
          }
        }
        if (!entry || entry.span.end !== next || !unify) return false;
        const local = lexicalArguments(context, continuationStarts, next, unify);
        if (!local || local.partition || local.members.some(m => m.antecedent || openArgument(m)) ||
            local.end < limit && !continuationStarts[local.end]?.some(({ sign }) =>
              sign?.span.end === limit && terminalDelimiter(sign))) return false;
        const [first, ...rest] = local.members;
        selectedMembers = members.concat({ ...first, marker: entry, link: incoming.kind }, rest);
      }
    }
    const mixedLinks = mixed || selectedMembers !== members &&
      selectedMembers.some(m => m.link === "coordination") && selectedMembers.some(m => m.link === "alternative");
    let at = 0, groupId: string | undefined;
    const branches = relation === "alternative" && !mixedLinks ? new Set<string>() : undefined;
    const originalGroups = mixedLinks ? new Set<string>() : undefined;
    const overtChoices = mixedLinks ? new Set<string>() : undefined;
    let previousAliases: Map<string, string> | undefined;
    for (let index = 0; index < selectedMembers.length; index++) {
      const original = selectedMembers[index], first = tokens[original.start].sourceStart;
      const last = tokens[original.end - 1].sourceEnd;
      const anatomical = original.daughters.find(sign => sign.synsem.valence.site)?.synsem.valence.site;
      let parts = anatomical && anatomicalRecipientParts(anatomical);
      if (!anatomical?.range || !parts?.length || !original.owner) return false;
      const parentDose = original.daughters.find(sign => sign.synsem.head.dose)?.synsem.head.dose?.actionBinding?.argument;
      if (!parentDose) return false;
      let composite = false;
      if (index >= members.length && selectedMembers !== members) {
        const row = course.members[at], actual = row?.synsem;
        const local = original.daughters.find(sign => sign.synsem.valence.site);
        const actualParts = actual?.valence.site && anatomicalRecipientParts(actual.valence.site);
        if (row && actual && local && realizes(context, local.synsem, actual, original.owner, true, true) &&
            actualParts?.length === parts.length && parts.every((part, i) =>
                equalStructuredValues(part.coding, actualParts[i].coding) &&
                equalStructuredValues(part.spatialRelation, actualParts[i].spatialRelation))) {
          // A continuation may preserve the original anatomical
          // selection where no projected part takes the prior condition.
          for (const part of parts) {
            const projection = { ...row, synsem: { ...actual, valence: { ...actual.valence, site: part } } };
            if (allocations.some(w => eventCalendarTargetMatches(w.target, projection, false, w.synsem))) return false;
          }
          parts = [anatomical];
          composite = true;
        }
      }
      let branchId: string | undefined;
      let memberChoice: typeof course.members[number]["choice"];
      for (let i = 0; i < parts.length; i++, at++) {
        const row = course.members[at], actual = row?.synsem, selected = actual?.valence.site, part = parts[i];
        const choice = row?.choice;
        if (mixedLinks) {
          // Keep every lexical split offered to the ordinary mixed chart.
          // The anatomical view must retain its complete actual alias
          // path, including the chosen nested branches.
          if (!i) {
            memberChoice = choice;
            const aliases = new Map<string, string>();
            for (let level = choice; level; level = level.nested) {
              if (!level.groupId || !level.branchId || aliases.has(level.groupId)) return false;
              aliases.set(level.groupId, level.branchId);
              originalGroups!.add(level.groupId);
            }
            if (previousAliases) {
              let divergence: string | undefined;
              for (const [group, option] of aliases) {
                const prior = previousAliases.get(group);
                if (!prior || prior === option) continue;
                if (divergence) return false;
                divergence = group;
              }
              if ((original.link === "alternative") !== Boolean(divergence)) return false;
              if (divergence) overtChoices!.add(divergence);
            }
            previousAliases = aliases;
          } else if (!equalStructuredValues(memberChoice, choice)) return false;
        } else if (branches) {
          // A view retains the authored branch of its actual Amount;
          // it does not introduce a new option, erase a genuine option
          // or flatten a nested scope. Other branch graphs stay open.
          if (!choice || choice.nested || !choice.groupId || !choice.branchId) return false;
          groupId ??= choice.groupId;
          if (choice.groupId !== groupId) return false;
          if (!i) {
            if (branches.has(choice.branchId)) return false;
            branches.add(choice.branchId);
            branchId = choice.branchId;
          } else if (choice.branchId !== branchId) return false;
        } else if (choice) return false;
        if (!actual || !row || !selected || row.phase !== course.members[0].phase || row.sourceRange.start !== (begin ? tokens[0].sourceStart : first) || row.sourceRange.end < last ||
            actual.head.dose?.actionBinding?.argument !== parentDose || !composite && !part.coding?.code ||
            !equalStructuredValues(selected.coding, part.coding) || !equalStructuredValues(selected.range, anatomical.range) ||
            !equalStructuredValues(selected.spatialRelation, part.spatialRelation) ||
            original.sharedBound && !realizes(context, original.sharedBound.synsem, actual, original.owner, true, true) ||
            !original.daughters.every(d => d.synsem.valence.site || realizes(context, d.synsem, actual, original.owner, true, true)))
          return false;
        let expected: NonNullable<typeof allocations[number]["clinical"]["condition"]>[] | undefined;
        const projected = actual.cont.scopedAdministrations;
        const verified = projected && projected.length > 1 ? new Set<typeof projected[number]>() : undefined;
        for (const witness of allocations) {
          const { synsem, target, clinical, origin } = witness;
          const readsSite = eventCalendarTargetMatches(target, row, false, synsem);
          if (readsSite) {
            for (const expectedPredicate of witness.predicates) {
              const entry = projected?.find(item => item.condition.predicateDaughter === expectedPredicate &&
                item.condition.boundWithholdingActions?.length === 1 &&
                selectedActionOrigin(item.condition.boundWithholdingActions[0]) === origin);
              if (!entry) return false;
              verified?.add(entry);
              for (const frame of entry.condition.frames) {
                const current = selectedActionOrigin(frame);
                if (current !== origin && !witness.residual.has(current)) return false;
                if (current !== origin) witness.retainedAdvice.add(current);
              }
            }
            if (!clinical.condition) return false;
            if (!(expected ??= []).some(prior => equalStructuredValues(prior, clinical.condition))) expected.push(clinical.condition);
            witness.covered++;
            if (!witness.remaining) continue;
            const clocks = actual.head.schedule?.timeOfDay;
            if (clocks?.length !== 1 || target.timeOfDay!.indexOf(clocks[0]) < 0) return false;
            witness.remaining.delete(clocks[0]);
            // When the edge itself matches one clock it may still carry
            // the original reference for another, unmatched clock.
            if (!actual.cont.clinicalAdjunct?.conditionTarget?.allocationUnresolved) continue;
          }
          if (projected?.some(entry => witness.predicates.some(p => entry.condition.predicateDaughter === p))) {
            if (witness.predicates.length !== 1) return false;
            // Unmatched clocks retain the authored scope as advice.
            // They cannot restrict an unrelated administration.
            const retained = actual.cont.clinicalAdjunct, pending = retained?.conditionTarget;
            const bound = projected[0].condition;
            // An ancillary selected action can retain the same IF on a
            // different recipient without inheriting the medication hold.
            if (projected.length === 1 && !pending && !retained?.condition &&
                !bound.boundWithholdingActions?.length && bound.frames.length) {
              for (const frame of bound.frames) {
                const current = selectedActionOrigin(frame);
                // A signed negative Action can remain as local prose advice
                // without binding an executable hold on this recipient.
                if (current === origin && witness.action.polarity === AdvicePolarity.Negate &&
                    equalStructuredValues(frame, witness.action)) continue;
                if (!witness.residual.has(current)) return false;
                witness.retainedAdvice.add(current);
              }
              continue;
            }
            if (!target.timeOfDay?.length || !pending?.allocationUnresolved || !readsSite && retained?.condition ||
                projected.length !== 1 || bound.boundWithholdingActions?.length !== 1 ||
                selectedActionOrigin(bound.boundWithholdingActions[0]) !== origin) return false;
            const { allocationUnresolved, condition: unresolvedPredicate, ...reference } = pending;
            if (!equalStructuredValues(reference, target) || !equalStructuredValues(unresolvedPredicate, clinical.condition))
              return false;
            witness.unresolved++;
          }
        }
        if (expected?.length) {
          const actualCondition = actual.cont.clinicalAdjunct?.condition;
          if (!actualCondition || verified && verified.size !== projected!.length) return false;
          // Treat the native conjunction as an exact set of proven scope
          // restrictions. Do not turn an OR or an opaque predicate into AND.
          if (!equalStructuredValues(actualCondition, expected[0]) || expected.length !== 1) {
            const remaining = expected;
            const stack = [actualCondition];
            while (stack.length) {
              const term = stack.pop()!;
              const match = remaining.findIndex(wanted => equalStructuredValues(wanted, term));
              if (match >= 0) remaining.splice(match, 1);
              else if (term.kind === "all") {
                for (const condition of term.conditions) stack.push(condition);
              } else return false;
            }
            if (remaining.length) return false;
          }
        }
        const prn = actual.valence.prn, required = original.prn?.synsem.valence;
        if (required && !equalStructuredValues((required.prn ?? required.instructionCondition?.prnReading)?.sourceRange,
              prn?.sourceRange) ||
            !original.prn && prn?.sourceRange && prn.sourceRange.end > tokens[begin].sourceStart &&
              prn.sourceRange.start < tokens[end - 1].sourceEnd) return false;
        if (at) {
          const link = outgoing.get(at - 1);
          const lexical = original.marker?.synsem.cont.coordinationMarker;
          if (!link || (i ? link.kind !== "coordination" || !link.implicit ||
              !equalStructuredValues(link.sourceRange, anatomical.coordination?.range ?? anatomical.range)
            : link.kind !== original.link || link.implicit || !equalStructuredValues(link.sourceRange, lexical?.sourceRange)))
            return false;
        }
      }
    }
    if (originalGroups) for (const group of originalGroups) if (!overtChoices!.has(group)) return false;
    if (at !== course.members.length) return false;
    for (const { covered, unresolved, remaining, residual, retainedAdvice } of allocations) {
      const pending = remaining ? remaining.size > 0 : !covered;
      if (unresolved !== (pending ? 1 : 0) || residual.size !== retainedAdvice.size) return false;
    }
    return true;
  }
  /** The admitted local origins exhaust the source. No later scope,
   * lexical consumer or coarse feature allowance can create another slot. */
  function fixedRankDaughters(signs: readonly HpsgSign[], complete: boolean, sources = members): boolean {
    if (!lexical || begin || intro || width || phases || partition || competing ||
        signs.length !== sources.length || signs.length < 2)
      return false;
    // Without an external modifier, a role absent from every position
    // has no possible donor. A scoped or partly supplied list still
    // needs separate evidence for each recipient and its route.
    // A terminal clock restriction with no Site or Route cannot donate
    // either field. Keep requiring identical presence on every recipient.
    const clockOnly = !complete && terminalCondition(end) && !anatomicalSelector;
    const hasSite = !complete && !clockOnly || !!signs[0].synsem.valence.site;
    const hasRoute = !complete && !clockOnly || !!signs[0].synsem.head.route;
    // A fully lexical Amount and Clock can stand on their own.
    // With no overt Action anywhere there is no Method donor either.
    const first = signs[0].synsem.head;
    const explicit = !complete || !!first.method;
    const methodRange = first.method?.sourceRange, routeRange = first.route?.sourceRange;
    // A Route supplied by the Method lexical entry is not a separately
    // scoped modifier. A bare Amount + Clock may follow the sole Method.
    const methodRoute = !!methodRange && !!routeRange && methodRange.start === routeRange.start &&
      methodRange.end === routeRange.end;
    const owners = new Set<AdviceFrame>();
    let donorRoutes: Set<RouteCode> | undefined;
    for (let i = 0; i < signs.length; i++) {
      const sign = signs[i], { head, valence, cont } = sign.synsem, source = sources[i];
      if (sign.span.start !== source.start || sign.span.end !== source.end ||
          sign.consumedTokenIndices.length !== source.end - source.start ||
          openArgument(source) || source.antecedent || source.groupBound || source.sharedBound || source.prn ||
          i > 0 && (!source.marker || source.link !== "alternative" && source.link !== "coordination")) return false;
      const dose = head.dose, time = head.schedule, owner = valence.instructionActions?.[0];
      if (!dose?.unit) return false;
      const bound = measuredClockOf(source.time);
      if (bound) {
        const clock = valence.temporal?.clocks?.[0];
        if (valence.temporal?.clocks?.length !== 1 || !clock || clock.selectedScope !== "procedure" ||
            clock.owner !== owner && (!owner || !clock.owner || selectedActionOrigin(clock.owner) !== selectedActionOrigin(owner)) ||
            clock.relation !== bound.relation || !equalStructuredValues(clock.sourceRange, bound.sourceRange) ||
            !equalStructuredValues(clock.values, bound.values) || !equalStructuredValues(clock.arguments, bound.arguments)) return false;
        if (owner) {
          let belongs = false;
          for (const arg of owner.args) if (equalStructuredValues(arg, clock.arguments![0])) { belongs = true; break; }
          if (!belongs) return false;
        }
      }
      const bare = complete && !source.owner && i > 0 && explicit;
      if (explicit && !bare) {
        if (!owner || valence.instructionActions?.length !== 1 || owner.polarity || owner.modality ||
            !dose.actionBinding || dose.actionBinding.preparation || !source.owner ||
            selectedActionOrigin(dose.actionBinding.frame) !== source.owner ||
            selectedActionOrigin(owner) !== source.owner || owners.has(source.owner) ||
            head.method?.headClass !== "administration" || head.method.procedureHead) return false;
        owners.add(source.owner);
        const route = administrationRoutePort(sign.synsem);
        if (route !== undefined) (donorRoutes ??= new Set()).add(route);
      } else {
        if (owner || source.owner || head.method || dose.actionBinding || dose.clinicalQuantity) return false;
        if (valence.site) {
          if (!bound || source.daughters.length !== 3) return false;
          let local = false;
          for (const daughter of source.daughters) {
            if (!daughter.synsem.valence.site) continue;
            local = equalStructuredValues(daughter.synsem.valence.site, valence.site) &&
              equalStructuredValues(daughter.synsem.head.route, head.route);
            break;
          }
          if (!local) return false;
        } else if (head.route || source.daughters.length !== 2) return false;
        // Only preceding Actions can donate a missing Method. A later
        // fully owned Action is not another reading of this Amount.
        // This non-rate Amount already has its own unit and, when supplied,
        // its own selected Route. If no previous head can fill that Route
        // port, their different Methods are not alternative donors.
        if (bare && owners.size !== 1 && (!head.route || donorRoutes?.has(head.route.code))) return false;
      }
      // Every original local Action/Amount pair above was checked by
      // its binding. A Route stated by that same operand is not an
      // invitation to inherit some preceding administration's Site.
      let localRoute = false;
      if (complete && owner && head.route?.sourceRange) {
        for (const daughter of source.daughters) {
          const route = daughter.synsem.head.route;
          if (route?.code !== head.route.code || !route.sourceRange || daughter.synsem.head.method) continue;
          if (equalStructuredValues(head.route.sourceRange, route.sourceRange) ||
              head.route.sourceRanges?.some(r => equalStructuredValues(r, route.sourceRange))) {
            localRoute = true;
            break;
          }
        }
      }
      if (!localRoute && !!head.route !== hasRoute && !(bare && (methodRoute || bound && valence.site && complete && (hasSite || first.route))) ||
          (time ? time.timeOfDay?.length !== 1 ||
            Object.keys(time).some(key => key !== "timeOfDay" && key !== "sourceRanges" && key !== "attachmentClass") : !bound) ||
          !!valence.site !== hasSite && !localRoute && !(complete && bound && valence.site && !hasSite) || valence.site?.coordination || valence.prn || valence.instructions?.length ||
          valence.patientInstruction || valence.instructionCondition || valence.instructionWithholding?.some(h => !h.requiresNegation) ||
          cont.clauseKind !== "administration" || cont.guard || cont.condition ||
          cont.scopedAdministrations?.length || cont.clinicalAdjunct || cont.eventSelections?.length ||
          cont.instructionRelationMarkers?.length || cont.regimenAdjustment || cont.utterance ||
          sign.synsem.nonlocal?.scopeRequirements?.length) return false;
    }
    return true;
  }
  /** A locally measured Time belongs to the original Amount and Site.
   * A coordinated instruction must retain that bound without donating a
   * Route or promoting the clock anchor to an exact administration time. */
  function retainedMeasuredRecipients(operands: readonly HpsgSign[], root: HpsgSign): boolean {
    const rows = root.synsem.cont.utterance?.members;
    for (let i = 0; i < operands.length; i++) {
      const bound = measuredClockOf(members[i].time);
      if (!bound) continue;
      const before = operands[i].synsem, after = rows?.[i]?.synsem;
      if (!after || !equalStructuredValues(before.valence.site, after.valence.site) || after.head.schedule?.timeOfDay?.length ||
          before.valence.site && after.head.route?.code !== before.head.route?.code &&
          after.head.route?.code !== before.valence.site.routeHint) return false;
      const clock = after.valence.temporal?.clocks?.[0];
      if (after.valence.temporal?.clocks?.length !== 1 || clock?.relation !== bound.relation ||
          !equalStructuredValues(clock?.arguments, bound.arguments) || !equalStructuredValues(clock?.sourceRange, bound.sourceRange))
        return false;
    }
    return true;
  }
  /** A coordinated Time argument owned wholly by an advisory Action can
   * carry a separate choice outside the measured positions. Prove that
   * separation on the actual Clock daughters and their connector. */
  function independentAdvice(sign: HpsgSign, positions: ReadonlySet<string>): boolean {
    if (!retainedAdviceOnly(sign)) return false;
    const times = sign.synsem.valence.instructionActions![0].args.filter(arg => arg.role === AdviceArgumentRole.Time);
    const range = times[0]?.span;
    if (times.length !== 1 || !range || times[0].relation !== AdviceRelation.On) return false;
    let link = false, first = false, last = false;
    for (let i = sign.span.start; i < sign.span.end; i++) {
      if (tokens[i].sourceStart < range.start || tokens[i].sourceEnd > range.end) continue;
      let covered = false;
      for (const { sign: local } of starts[i] ?? []) {
        if (!local || tokens[local.span.end - 1].sourceEnd > range.end) continue;
        if (memberBoundary(local) === "alternative") {
          link = true;
          covered = true;
        }
        for (const clock of local.synsem.valence.temporal?.clocks ?? []) {
          if (clock.relation || !clock.values.length || clock.values.some(value => positions.has(value))) return false;
          if (clock.sourceRange.start === range.start) first = true;
          if (clock.sourceRange.end === range.end) last = true;
          covered = true;
        }
      }
      if (!covered) return false;
    }
    return first && last && link;
  }

  /** The original choice already owns the measured sites and local positions.
   * An unpositioned warning can receive the whole choice, not a reopened
   * Activity of one arm. A shared Course keeps its original two-arm port. */
  function closeMeasuredActivityChoice(left: HpsgSign, right: HpsgSign, marker: HpsgSign,
    utterance: HpsgPhraseRule<HpsgClauseContext>) {
    if (!lexical || begin || intro || mixed || competing || relation !== "alternative" ||
        end >= limit || !members.some(selectedActivityTiming) ||
        !members.every(m => m.owner && m.time && !m.prn && !m.antecedent)) return;
    const localCourse = members.length === 2 && members.every(selectedActivityTiming)
      ? sole(starts[end], s => s.type === "procedure-duration-sign" && !!s.synsem.valence.nominalArgument) : undefined;
    const course = localCourse && closedCourseDurationAt(context, starts, end,
      final.time?.synsem.cont.eventSelections?.[0], localCourse.synsem.valence.nominalArgument);
    const boundary = course ? undefined : sole(starts[end], terminalDelimiter);
    const warning = !course && sole(starts[boundary?.span.end ?? end], s => {
      const actions = s.synsem.valence.instructionActions;
      return completeExplicitProhibition(s) !== undefined && actions?.length === 1 && !actions[0].args.length &&
        !s.synsem.head.dose && !s.synsem.head.schedule && !s.synsem.cont.clinicalAdjunct;
    });
    const modifier = course || (warning && boundary ? registeredNativeDaughter(markedAdjunctRule(), context, boundary, warning) : warning);
    if (!modifier || !atClauseEnd(starts, modifier.span.end, limit)) return;
    const pending = registeredNativeDaughter(utterance, context, marker, right);
    const original = pending && registeredNativeDaughter(utterance, context, left, pending);
    const base = original?.synsem.cont.utterance;
    if (!original || !base || base.pending || base.members.length !== members.length ||
        base.links.length !== members.length - 1 || base.links.some(link => link.kind !== "alternative")) return;
    const quantityArguments = new Set<AdviceArgument>();
    for (const { synsem: value } of base.members) {
      const binding = value.head.dose?.actionBinding;
      if (!binding || binding.preparation || !value.valence.site?.range || !value.head.schedule ||
          value.head.schedule.duration !== undefined || quantityArguments.has(binding.argument)) return;
      quantityArguments.add(binding.argument);
    }
    const joined = registeredNativeDaughter(utterance, context, original, modifier);
    const row = joined?.synsem.cont.utterance;
    const expected = warning && warning.synsem.valence.instructionActions?.[0];
    if (!joined || !row || row.pending || row.members.length !== members.length ||
        row.links.length !== base.links.length ||
        !row.links.every((link, i) => link === base.links[i]) ||
        !row.members.every(({ synsem: value, choice }, i) => {
          const before = base.members[i].synsem;
          return !!choice && equalStructuredValues(choice, base.members[i].choice) &&
            value.head.dose?.actionBinding?.argument === before.head.dose!.actionBinding!.argument &&
            equalStructuredValues(value.valence.site, before.valence.site) &&
            equalStructuredValues(value.head.route, before.head.route) &&
            equalStructuredValues(value.cont.eventSelections, before.cont.eventSelections) &&
            equalStructuredValues(value.cont.clinicalAdjunct, warning ? modifier.synsem.cont.clinicalAdjunct : undefined) &&
            !value.valence.prn && (course ? equalStructuredValues(value.head.schedule?.activityTiming, before.head.schedule?.activityTiming) &&
              realizes(context, course.synsem, value, members[i].owner, true, true) :
              equalStructuredValues(value.head.schedule, before.head.schedule) && !!expected &&
              value.valence.instructionActions?.length === 2 &&
              value.valence.instructionActions[0] === before.valence.instructionActions?.[0] &&
              value.valence.instructionActions[1] === expected);
        })) return;
    const terminal = joined.span.end < limit && sole(starts[joined.span.end], terminalDelimiter);
    const full = terminal ? registeredNativeDaughter(utterance, context, joined, terminal) : joined;
    if (full?.span.end === limit && full.consumedTokenIndices.length === limit && !full.warnings?.length)
      return full;
  }

  function ownsAdvisoryProjection(result: HpsgSign, body: HpsgSign, modifier: HpsgSign): boolean {
    if (!retainedAdviceOnly(modifier)) return false;
    const compiled = result.synsem.cont.utterance, prior = body.synsem.cont.utterance;
    if (!compiled || !prior || compiled.members.length !== members.length ||
        compiled.members.length !== prior.members.length || compiled.links.length !== prior.links.length ||
        !result.consumedTokenIndices.length) return false;
    const { cont: advice, valence: local } = modifier.synsem;
    for (let i = 0; i < compiled.members.length; i++) {
      const row = compiled.members[i], former = prior.members[i], { cont, head, valence } = row.synsem;
      const { valence: previous, cont: before } = former.synsem;
      if (previous.instructionConditionAntecedents?.length || previous.patientInstruction ||
          before.scopeClosed || before.scopedAdministrations?.length) return false;
      const expected = {
        ...previous,
        instructionActions: (previous.instructionActions ?? []).concat(local.instructionActions ?? []),
        instructionDirectives: (previous.instructionDirectives ?? []).concat(local.instructionDirectives ?? []),
        instructions: local.instructions?.length ? (previous.instructions ?? []).concat(local.instructions) : previous.instructions,
        instructionConditionAntecedents: local.instructionConditionAntecedents,
        patientInstruction: local.patientInstruction
      };
      if (row.daughters || row.allowance || former.daughters || former.allowance ||
          row.phase !== former.phase || !equalStructuredValues(row.choice, former.choice) ||
          row.sourceRange.start !== former.sourceRange.start ||
          !equalStructuredValues(head, former.synsem.head) || !equalStructuredValues(valence, expected) ||
          cont.clinicalAdjunct || !equalStructuredValues(cont, { ...before,
            scopedAdministrations: advice.scopedAdministrations, scopeClosed: true })) return false;
    }
    for (let i = 0; i < compiled.links.length; i++)
      if (!equalStructuredValues(compiled.links[i], prior.links[i])) return false;
    return true;
  }

  /** The same selected scope can constrain a fixed clock without a
   * recipient partition. All non-target members retain their original
   * native features and the signed source binds its one actual occurrence. */
  function ownsClockProjection(result: HpsgSign, body: HpsgSign, modifier: HpsgSign,
      following: readonly HpsgSign[] = []): boolean {
    const current = result.synsem.cont.utterance, prior = body.synsem.cont.utterance;
    const clinical = modifier.synsem.cont.clinicalAdjunct, target = clinical?.conditionTarget;
    const scopes = modifier.synsem.cont.scopedAdministrations;
    const bound = scopes?.[0]?.condition.boundWithholdingActions?.[0];
    if (!current || !prior || !clinical?.condition || !bound || scopes!.length !== 1 ||
        !target || target.site || target.timeOfDay?.length !== 1 ||
        current.members.length !== members.length || current.members.length !== prior.members.length ||
        current.links.length !== prior.links.length) return false;
    // An unmarked condition binds on the member itself. A delimited
    // adjunct also leaves one explicit scope on the utterance.
    const direct = modifier.type === "conditional-instruction-phrase" && !current.adjuncts?.length;
    if (direct ? following.length : current.adjuncts?.length !== 1 + following.length) return false;
    const origin = selectedActionOrigin(bound);
    let selected = 0, retainedUnresolved = 0;
    for (let i = 0; i < current.members.length; i++) {
      const before = prior.members[i], after = current.members[i];
      if (before.daughters || before.allowance || after.daughters || after.allowance ||
          before.phase !== after.phase || before.sourceRange.start !== after.sourceRange.start ||
          !equalStructuredValues(before.choice, after.choice) ||
          !equalStructuredValues(before.synsem.head, after.synsem.head) ||
          !equalStructuredValues(before.synsem.valence.site, after.synsem.valence.site)) return false;
      const match = eventCalendarTargetMatches(target, before, false, modifier.synsem);
      if (!match) {
        const projected = after.synsem.cont.clinicalAdjunct;
        if (projected?.condition) return false;
        const stillOpen = projected?.conditionTarget;
        if (stillOpen?.allocationUnresolved) {
          const original = before.synsem.valence.instructionActions, actual = after.synsem.valence.instructionActions;
          if (retainedUnresolved++ || !equalStructuredValues(stillOpen.timeOfDay, target.timeOfDay) ||
              !equalStructuredValues(stillOpen.sourceActionRanges, target.sourceActionRanges) ||
              !original || !actual || actual.length !== original.length + 1) return false;
          for (let i = 0; i < original.length; i++)
            if (!equalStructuredValues(actual[i], original[i])) return false;
          if (selectedActionOrigin(actual[actual.length - 1]) !== origin) return false;
        } else if (!equalStructuredValues(before.synsem.valence.instructionActions,
            after.synsem.valence.instructionActions)) return false;
      } else {
        const closed = after.synsem.cont.scopedAdministrations;
        if (selected++ || !after.synsem.cont.clinicalAdjunct?.condition || !closed?.some(
          row => row.condition.boundWithholdingActions?.some(action => selectedActionOrigin(action) === origin))) return false;
        if (following.length) {
          // Successive restrictions share the same measured selector. Require
          // one retained lexical owner per predicate, in source order.
          if (closed.length !== following.length + 1) return false;
          for (let j = 0; j < closed.length; j++) {
            const input = j ? following[j - 1] : modifier;
            const original = input.synsem.cont.scopedAdministrations?.[0].condition.boundWithholdingActions;
            const actual = closed[j].condition.boundWithholdingActions;
            if (original?.length !== 1 || actual?.length !== 1 ||
                selectedActionOrigin(original[0]) !== selectedActionOrigin(actual[0])) return false;
          }
        }
      }
    }
    if (selected + retainedUnresolved !== 1 || (direct || following.length) && selected !== 1) return false;
    for (let i = 0; i < current.links.length; i++)
      if (!equalStructuredValues(current.links[i], prior.links[i])) return false;
    return true;
  }

  // An explicit coordinator can introduce another measured program
  // after the scope. Preserve the actual delimiter and connector as
  // distinct daughters of its marked tail.
  function continuationAt(at: number) {
    if (!continuationStarts) return;
    const edge = continuationStarts[at];
    const delimiter = edge?.length === 1 && edge[0].sign;
    if (!delimiter || !terminalDelimiter(delimiter)) return;
    const next = continuationStarts[delimiter.span.end];
    const marker = next?.length === 1 && next[0].sign;
    if (!marker || memberBoundary(marker) !== "coordination") return;
    return { delimiter, marker };
  }
  function terminalCondition(at: number): boolean {
    return nextCondition(at) || !!starts[at]?.some(({ sign }) =>
      sign?.synsem.valence.instructionCondition?.clinicalCondition);
  }
  function nextCondition(at: number): boolean {
    const row = starts[at];
    const edge = row?.length === 1 && row[0].sign;
    return !!edge && terminalDelimiter(edge) && !!starts[edge.span.end]?.some(({ sign }) =>
      sign?.synsem.valence.instructionCondition?.clinicalCondition);
  }
  function selectedTerminalModifiers(unify: HpsgPhraseRule<HpsgClauseContext>, from = end, local = false) {
    if (!lexical || begin || intro || width || partition || phases) return [];
    const scoped: HpsgSign[] = [];
    const completes = (at: number): boolean => at === limit || !!continuationAt(at) ||
      nextCondition(at) || !!starts[at]?.some(leaf => leaf.sign &&
      leaf.sign.span.end === limit && terminalDelimiter(leaf.sign));
    const right = orderedRightOperands(unify, context, "port");
    type Consequent = { sign: HpsgSign; open: boolean };
    const byStart = new Map<number, Consequent[]>();
    function admit(boundary: HpsgSign | undefined, pending: HpsgSign, candidates: Consequent[]): boolean {
      for (const { sign: consequent, open } of right(pending, candidates)) {
        const closed = registeredNativeDaughter(unify, context, pending, consequent);
        if (!closed) continue;
        const marked = boundary ? registeredNativeDaughter(markedAdjunctRule(), context, boundary, closed) : closed;
        const c = marked?.synsem.cont.clinicalAdjunct;
        if (!marked) continue;
        if (open && !retainedAdviceOnly(marked)) return false;
        if (local) {
          const scope = marked.synsem.cont.scopedAdministrations?.[0]?.condition;
          const state = scope?.predicateDaughter?.clinicalCondition;
          if (!scope?.safety || !retainedAdviceOnly(marked) || state?.kind !== "state" || !state.finding ||
              scope.sourceEnd > scope.targetStart || !atClauseEnd(starts, marked.span.end, limit) ||
              marked.consumedTokenIndices.length !== marked.span.end - marked.span.start) return false;
          if (!scoped.some(x => x.score === marked.score && equalStructuredValues(x.evidence, marked.evidence) &&
              equalStructuredValues(x.synsem, marked.synsem))) scoped.push(marked);
          continue;
        }
        if (boundary && retainedAdviceOnly(marked) && marked.consumedTokenIndices.length === marked.span.end - marked.span.start) {
          if (scoped.length && scoped[0].span.end !== marked.span.end) return false;
          if (!scoped.some(x => equalStructuredValues(x.synsem, marked.synsem))) scoped.push(marked);
          continue;
        }
        if (!c?.condition) continue;
        const target = c.conditionTarget;
        if (target?.site ? !anatomicalSelector : !target?.timeOfDay?.length) continue;
        // A real competing completed scope with additional requirements
        // makes this effect open; leave the unrestricted family intact.
        if (marked.consumedTokenIndices.length !== marked.span.end - marked.span.start ||
            !target || target.sourceActionRanges?.length !== 1 ||
            (target.members ? !sharedSiteClocks(target) :
              Object.keys(target).some(key => key !== "site" && key !== "sourceActionRanges" && key !== "timeOfDay" &&
                !(key === "dose" && !target.site && target.timeOfDay?.length === 1))) ||
            target.timeOfDay && !target.timeOfDay.length ||
            !marked.synsem.cont.scopedAdministrations?.length ||
            marked.synsem.valence.instructionActions?.length !== 1 ||
            marked.synsem.cont.eventSelections?.length || marked.synsem.valence.prn ||
            marked.synsem.nonlocal?.scopeRequirements?.length) return false;
        const selected = marked.synsem.cont.scopedAdministrations[0].condition;
        if (!selected.predicateDaughter || selected.boundWithholdingActions?.length !== 1) return false;
        if (scoped.length && scoped[0].span.end !== marked.span.end) return false;
        if (!scoped.some(x => equalStructuredValues(x.synsem, marked.synsem))) scoped.push(marked);
      }
      return true;
    }
    const boundaries: Array<HpsgSign | undefined> = [undefined];
    if (!local) for (const { sign } of starts[from] ?? []) if (sign && terminalDelimiter(sign)) boundaries.push(sign);
    for (const boundary of boundaries) {
      for (const row of starts[boundary?.span.end ?? from] ?? []) {
        const guard = row.sign;
        if (!guard?.synsem.valence.instructionCondition?.clinicalCondition) continue;
        // A native antecedent can own a genuine consequent marker.
        // Evaluate both observed local routes if a registered one exists.
        const heads = [guard];
        for (const { sign: connector } of right(guard, starts[guard.span.end])) {
          const ports = connector.synsem.cont.instructionRelationMarkers;
          // An explicit consequent port is local only through the actual
          // native signed predicate and consequent, never an outer cut.
          const localPort = connector.type === "connector-sign" && ports?.length === 1 &&
            ports[0].kind === AdviceRelation.Then && !ports[0].implicit;
          if (!localPort && !terminalDelimiter(connector)) continue;
          const signed = registeredNativeDaughter(unify, context, guard, connector);
          if (signed?.synsem.valence.instructionCondition) heads.push(signed);
        }
        for (const pending of heads) {
          // Complete each Action with its own arguments, independently of
          // the antecedent. Only the completed sign can answer its demand.
          const known = byStart.get(pending.span.end);
          if (known) {
            if (!admit(boundary, pending, known)) return [];
            continue;
          }
          const candidates: Consequent[] = [];
          for (const choice of starts[pending.span.end] ?? []) {
            const action = choice.sign;
            if (!action || !action.synsem.valence.instructionActions?.length) continue;
            const completed: HpsgSign[] = [];
            const openRelations = new WeakSet<HpsgSign>();
            if (completes(action.span.end)) completed.push(action);
            else {
              const original = action.synsem.valence.instructionActions;
              if (original.length !== 1) return [];
              const owner = selectedActionOrigin(original[0]);
              const frontier = [action];
              const seen = new Map<number, HpsgSign[]>([[action.span.end, frontier.slice()]]);
              for (let i = 0; i < frontier.length; i++) {
                const current = frontier[i];
                for (const { sign } of right(current, starts[current.span.end])) {
                  if (sign.span.end <= current.span.end || terminalDelimiter(sign)) continue;
                  const next = registeredNativeDaughter(unify, context, current, sign);
                  if (!next || next.span.end !== sign.span.end) continue;
                  const actions = next.synsem.valence.instructionActions;
                  if (actions?.length !== 1 || selectedActionOrigin(actions[0]) !== owner) return [];
                  const schedule = sign.synsem.head.schedule;
                  const condition = sign.synsem.valence.instructionCondition;
                  const links = sign.synsem.cont.instructionRelationMarkers;
                  const direction = sign.type === "connector-sign" && links?.length === 1 &&
                    (links[0].kind === AdviceRelation.Before || links[0].kind === AdviceRelation.After);
                  // An interval can wait for its own actual following Clock.
                  // This admission proves only an advisory Action, never the
                  // executable meaning of that open relative interval.
                  if (direction || openRelations.has(current)) openRelations.add(next);
                  // This local effect is closed only while the selected
                  // Action keeps its source, and the witnesses are typed
                  // arguments of that same Action. Any other licensed result
                  // remains an open competitor for the ordinary chart.
                  // A complete object may also have a measured prefix,
                  // a semantically empty link and a nominal complement.
                  // Only admit daughters within the same selected argument.
                  const internal = local && (sign.synsem.head.dose || sign.synsem.valence.instructions?.length ||
                      sign.type === "connector-sign" && !links?.length && !Object.keys(sign.synsem.cont).length) &&
                    original[0].args.some(arg => arg.role === AdviceArgumentRole.Object && arg.span &&
                      arg.span.start <= tokens[sign.span.start].sourceStart && arg.span.end >= tokens[sign.span.end - 1].sourceEnd);
                  if (!internal && !direction && !condition?.clinicalCondition &&
                      (!schedule?.timeOfDay?.length || Object.keys(schedule).some(key =>
                        key !== "timeOfDay" && key !== "sourceRanges" && key !== "attachmentClass"))) return [];
                  if (completes(next.span.end)) {
                    if (!completed.some(other => openRelations.has(other) === openRelations.has(next) &&
                        equalStructuredValues(other.synsem, next.synsem))) completed.push(next);
                  } else {
                    const prior = seen.get(next.span.end);
                    if (prior?.some(other => openRelations.has(other) === openRelations.has(next) &&
                        equalStructuredValues(other.synsem, next.synsem))) continue;
                    if (prior) prior.push(next);
                    else seen.set(next.span.end, [next]);
                    frontier.push(next);
                  }
                }
              }
            }
            const batch = completed.map(sign => ({ sign, open: openRelations.has(sign) }));
            // Preserve the first walk's action order and early refusal.
            if (!admit(boundary, pending, batch)) return [];
            for (const entry of batch) candidates.push(entry);
          }
          byStart.set(pending.span.end, candidates);
        }
      }
    }
    // A predicate can also have a lexical PRN reading. Once bound
    // inside the same withholding Action it contributes a condition,
    // never a PRN license for the measured recipient. Rank these local
    // proofs before another independent condition has to join them.
    if (scoped.length > 1) {
      const first = scoped[0].synsem.cont;
      const bindings = first.scopedAdministrations;
      const target = first.clinicalAdjunct?.conditionTarget;
      const chained = target?.timeOfDay?.length === 1 && (from !== end || nextCondition(scoped[0].span.end));
      if ((target?.site || chained) && bindings && scoped.every(sign => {
        const { clinicalAdjunct, scopedAdministrations: actual } = sign.synsem.cont;
        return equalStructuredValues(clinicalAdjunct, first.clinicalAdjunct) &&
          actual?.length === bindings.length && bindings.every(({ condition }, i) => {
            const next = actual[i].condition;
            const a = condition.boundWithholdingActions?.[0], b = next.boundWithholdingActions?.[0];
            return a && b && selectedActionOrigin(a) === selectedActionOrigin(b) &&
              condition.sourceStart === next.sourceStart && condition.sourceEnd === next.sourceEnd &&
              equalStructuredValues(condition.predicate, next.predicate) &&
              equalStructuredValues(condition.predicateDaughter?.clinicalCondition,
                next.predicateDaughter?.clinicalCondition);
          });
      })) {
        const chosen = uniqueIndependentMaximum(scoped);
        if (chosen) return [chosen];
      }
    }
    return scoped;
  }

  // A fronted state can introduce a warning immediately after a
  // coordination of closed commands. Use the actual marked final
  // daughter so that its sibling receives neither a PRN nor a copy
  // of the warning. Keep every complete derivation for root ranking.
  function independentWarnings(
    unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>,
    commands: HpsgSign[], prefix: HpsgSign, marker: HpsgSign
  ): HpsgSign[] | undefined {
    const last = commands[commands.length - 1];
    if (!last.synsem.head.dose?.actionBinding || !fixedRankDaughters(commands, true)) return;
    const scopes = selectedTerminalModifiers(unify, end, true);
    if (!scopes.length) return;
    const tail = registeredNativeDaughter(utterance, context, marker, last);
    if (!tail) return;
    const first = scopes[0].synsem.cont.scopedAdministrations![0].condition;
    const readings: HpsgSign[] = [];
    for (const scope of scopes) {
      const current = scope.synsem.cont.scopedAdministrations![0].condition;
      if (selectedActionOrigin(current.frames[0]) !== selectedActionOrigin(first.frames[0]) ||
          !equalStructuredValues(current.predicate, first.predicate) ||
          !equalStructuredValues(current.predicateDaughter?.clinicalCondition, first.predicateDaughter?.clinicalCondition) ||
          !equalStructuredValues(current.frames, first.frames)) return;
      const marked = registeredNativeDaughter(utterance, context, tail, scope);
      let joined = marked && registeredNativeDaughter(utterance, context, prefix, marked);
      if (joined && joined.span.end < limit) {
        const delimiter = starts[joined.span.end]?.find(d => d.sign && d.sign.span.end === limit &&
          terminalDelimiter(d.sign))?.sign;
        joined = delimiter && registeredNativeDaughter(utterance, context, joined, delimiter);
      }
      const rows = joined?.synsem.cont.utterance?.members;
      if (!joined || joined.consumedTokenIndices.length !== limit || rows?.length !== commands.length ||
          !domain.owns(joined)) return;
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j].synsem;
        if (row.head.dose !== commands[j].synsem.head.dose || row.valence.prn ||
            (row.cont.scopedAdministrations?.length ?? 0) !== (j === rows.length - 1 ? 1 : 0)) return;
      }
      readings.push(joined);
    }
    return readings;
  }

  // A calendar attached to a withholding Action can select one
  // measured Site. Reserve the complete recipient list until the
  // Action's own nominal and Time have both been published.
  function selectedCalendars() {
    if (!lexical || begin || intro || phases || mixed || competing || attachments || targeted) return;
    const choice = relation === "alternative" && members.every((m, i) => !i ||
      m.antecedent && m.time?.synsem.head.schedule?.dayOfWeek?.length);
    if (!choice && (relation !== "coordination" || !members.every(m => m.time && m.daughters.some(d =>
          d.synsem.valence.site?.coding?.code)))) return;
    let at = end;
    while (at < limit && starts[at]?.length === 1) {
      const sign = starts[at]![0].sign;
      if (!sign?.synsem.head.schedule || sign.type !== "schedule-sign") break;
      at = sign.span.end;
    }
    type CalendarScope = {
      start: number; end: number; owner: AdviceFrame; recipient?: number; linked?: boolean;
      delimiter: HpsgSign; action: HpsgSign;
    };
    // A locative restriction requires one exactly coded recipient.
    // Anatomical containment is a separate semantic check on the joined
    // course below. A hash collision cannot create or erase a recipient.
    function recipientsByCoding() {
      const rows = new Map<number, { coding: unknown; recipient: number }[]>();
      for (let i = 0; i < members.length; i++) {
        const site = members[i].daughters.find(d => d.synsem.valence.site)?.synsem.valence.site;
        if (!site) continue;
        const coding = site.coding, hash = hashStructuredValue(coding);
        const row = rows.get(hash);
        if (!row) rows.set(hash, [{ coding, recipient: i }]);
        else {
          const match = row.find(entry => equalStructuredValues(entry.coding, coding));
          if (match) match.recipient = -1;
          else row.push({ coding, recipient: i });
        }
      }
      return (coding: unknown) => rows.get(hashStructuredValue(coding))
        ?.find(entry => equalStructuredValues(entry.coding, coding))?.recipient ?? -1;
    }
    let recipientFor: ReturnType<typeof recipientsByCoding> | undefined;
    const spans: CalendarScope[] = [];
    while (at < limit) {
      let delimiter: HpsgSign | undefined, linked = false;
      for (const { sign } of starts[at] ?? []) {
        if (!sign || sign.type === "event-coordinator-sign") continue;
        const ports = sign.synsem.cont.instructionRelationMarkers;
        linked = !!spans.length && sign.type === "connector-sign" && ports?.length === 1 &&
          ports[0].kind === AdviceRelation.Then && !ports[0].implicit;
        if (delimiter || !linked && !terminalDelimiter(sign)) return;
        delimiter = sign;
      }
      if (!delimiter) return;
      const actions = starts[delimiter.span.end] ?? [];
      let extent: typeof spans[number] | undefined;
      for (const { sign } of actions) {
        if (!sign) continue;
        // A complete signed day choice is advice only. Its authored Time
        // is local to the Action, not an executable weekday exclusion.
        const frame = sign.synsem.valence.instructionActions?.[0];
        if (frame?.predicate.semanticClass === "withhold-administration" &&
            sign.synsem.valence.instructionActions?.length === 1 && !sign.synsem.valence.instructionWithholding?.length &&
            frame.span.end === tokens[sign.span.end - 1].sourceEnd && !spans.length) {
          const argument = frame.args.find(a => a.role === AdviceArgumentRole.Time);
          if (argument?.span?.end === frame.span.end && starts[sign.span.end - 1]?.some(d =>
              d.sign?.synsem.head.schedule?.dayOfWeek?.length) &&
              starts[sign.span.end - 2]?.some(d => d.sign?.synsem.cont.coordinationMarker?.coordination === "disjunction")) {
            if (extent && extent.owner !== frame) return;
            extent = { delimiter, action: sign, start: at, end: sign.span.end, owner: frame };
          }
        }
        for (const h of sign.synsem.valence.instructionWithholding ?? []) {
          const { target, frame } = h;
          if (h.adviceOnly || h.requiresNegation || h.calendarAdviceOnly) continue;
          if (choice ? !target.quantifier || !equalStructuredValues(target, { quantifier: target.quantifier }) ||
              sign.type !== "instruction-sign" || sign.synsem.valence.instructionActions?.length !== 1 ||
              sign.synsem.valence.instructionWithholding?.length !== 1 || frame.args.length !== 2 :
              !target.site || !target.dose || !equalStructuredValues(target, { site: target.site, dose: target.dose })) continue;
          const argument = frame.args.find(a => a.role === AdviceArgumentRole.Time && a.relation === AdviceRelation.On);
          const object = frame.args.find(a => a.role === (choice ? AdviceArgumentRole.Object : AdviceArgumentRole.Site));
          if (!argument?.span || !object?.span || tokens[sign.span.end - 1].sourceEnd !== object.span.end ||
              frame.span?.end !== argument.span.end) continue;
          let stop = sign.span.end;
          while (stop < limit && tokens[stop].sourceEnd <= argument.span.end) stop++;
          if (tokens[stop - 1].sourceEnd !== argument.span.end ||
              !starts[stop - 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek?.length)) continue;
          if (choice) {
            if (extent || spans.length || at !== end || !atClauseEnd(starts, stop, limit)) return;
            extent = { delimiter, action: sign, start: at, end: stop, owner: frame };
            continue;
          }
          if (!target.site) continue;
          const recipient = (recipientFor ??= recipientsByCoding())(target.site.coding);
          if (recipient < 0 || extent && (extent.recipient !== recipient || extent.owner !== frame)) return;
          extent = { delimiter, action: sign, start: at, end: stop, owner: frame, recipient, linked };
        }
      }
      if (choice) return extent && extent.action.synsem.valence.instructionWithholding?.length ? [extent] : undefined;
      if (!extent) break;
      spans.push(extent);
      at = extent.end;
    }
    if (!spans.length || spans[0].recipient === undefined && !spans[1]?.linked) return;
    return spans;
  }

  type Calendars = NonNullable<ReturnType<typeof selectedCalendars>>;
  // Link the actual signed Actions, never a product of their marker,
  // nominal and weekday attachment orders. An unresolved weekday choice
  // retains its entire lexical Time but contributes no executable target.
  function calendarCourse(scopes: Calendars, root: HpsgSign, marker: HpsgSign, local: HpsgSign,
      unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>) {
    const events = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "port");
    const adjacent = orderedRightOperands(unify, context, "port");
    const join = orderedRightOperands(utterance, context, "port");
    const adjunct = markedAdjunctRule();
    function signedCalendar({ action, end }: Calendars[number]) {
      let calendar: HpsgSign | undefined;
      for (const { sign: governor } of events.representatives(starts[action.span.end], true)) {
        if (!isCalendarGovernor(governor.synsem.cont.eventSyntax)) continue;
        for (const { sign: day } of events(governor, starts[governor.span.end])) {
          if (day.span.end !== end || !day.synsem.head.schedule?.dayOfWeek?.length) continue;
          const selected = events.combine(governor, day);
          if (!selected) continue;
          if (calendar && !equalStructuredValues(calendar.synsem, selected.synsem)) return;
          if (!calendar || calendar.score < selected.score) calendar = selected;
        }
      }
      return calendar;
    }
    function restriction(scope: Calendars[number]) {
      const { action, end, recipient } = scope;
      if (action.type !== "instruction-sign" || action.warnings?.length) return;
      if (recipient === undefined) return action.span.end === end ? action : undefined;
      const calendar = signedCalendar(scope);
      return calendar && adjacent.combine(action, calendar);
    }
    // Only singleton shared schedule operands precede the first hold.
    // The native coordination still owns both the cadence and the Course.
    let tail: HpsgSign | undefined = join.combine(marker, local);
    while (tail && tail.span.end < scopes[0].start) {
      const operand = starts[tail.span.end]?.[0].sign;
      if (!operand || operand.span.end <= tail.span.end || !operand.synsem.head.schedule) return;
      tail = join.combine(tail, operand);
    }
    let body: HpsgSign | undefined = tail && join.combine(root, tail);
    if (!body || body.span.end !== scopes[0].start || !domain.owns(body)) return;
    const terminal = starts[limit - 1]?.find(d => d.sign && terminalDelimiter(d.sign))?.sign;
    const stop = terminal?.span.start ?? limit;
    const through = scopes[scopes.length - 1].end;
    if (relation === "alternative") {
      const { delimiter, action } = scopes[0];
      if (through !== stop || action.warnings?.length || action.type !== "instruction-sign" ||
          !body.synsem.cont.utterance?.members.every(m => m.choice && m.synsem.head.schedule?.dayOfWeek?.length)) return;
      // The quantifier can remain part of the instruction or discharge
      // a complete calendar adjunct. Rank both on the same full choice.
      const calendar = signedCalendar(scopes[0]);
      if (!calendar) return;
      const marked = adjacent.combine(delimiter, action);
      const dated = adjacent.combine(action, calendar);
      const advice = marked && adjacent.combine(marked, calendar);
      const modifier = dated && registeredNativeDaughter(adjunct, context, delimiter, dated);
      if (!advice || !modifier) return;
      const readings: HpsgSign[] = [];
      for (const operand of [advice, modifier]) {
        const whole = finish(join.combine(body, operand));
        if (!whole) return;
        readings.push(whole);
      }
      domain.closedReadings = readings;
      return;
    }
    // A trailing condition must be discharged by its own Action.
    // Additional arguments of the course still require competition.
    let predicate: number | undefined;
    for (let i = through; i < limit; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence: v } = sign.synsem;
      if (head.method || head.dose || head.schedule || v.temporal || v.site || v.prn ||
          v.instructionWithholding?.length) return;
      if (v.instructionCondition) {
        if (!atClauseEnd(starts, sign.span.end, limit) || predicate !== undefined && predicate !== i) return;
        predicate = i;
      }
    }
    let warning: HpsgSign | undefined;
    const warnings: HpsgSign[] = [], advice: HpsgSign[] = [];
    if (predicate !== undefined) {
      // The marked safety condition must retain the selected warning
      // and its exact predicate, with no medication or calendar target.
      const edge = starts[through]?.length === 1 ? starts[through]![0].sign : undefined;
      if (!edge || !terminalDelimiter(edge)) return;
      warning = postposedModifier(context, starts, edge, unify, true,
        action => action.span.end === predicate ? adjacent(action, starts[predicate]) : []);
      if (!warning || warning.span.end !== stop || warning.synsem.cont.clinicalAdjunct?.conditionTarget ||
          warning.synsem.valence.instructionActions![0].polarity !== AdvicePolarity.Negate) return;
    } else if (through < stop) {
      // Select whole authored operands at actual implicit boundaries.
      // A bare instruction may follow a closed Action but cannot supply
      // another Action, a selected argument or its polarity.
      const edges = new Map<number, HpsgSign>();
      for (let i = through; i < stop; i++) for (const { sign } of starts[i] ?? []) {
        if (!sign || !terminalDelimiter(sign)) continue;
        if (edges.has(i)) return;
        edges.set(i, sign);
      }
      const edge = edges.get(through);
      if (!edge) return;
      function operand(start: number, opaque: boolean) {
        let found: HpsgSign | undefined;
        for (const { sign } of starts[start] ?? []) {
          if (!sign || sign.type !== "instruction-sign" || sign.span.end > stop ||
              sign.span.end < stop && !edges.has(sign.span.end)) continue;
          const v = sign.synsem.valence;
          if (!v.instructions?.length) continue;
          if (sign.warnings?.length || sign.synsem.cont.clinicalAdjunct?.conditionTarget ||
              sign.synsem.nonlocal?.scopeRequirements?.length ||
              (opaque ? v.instructionActions?.length || v.instructions.some(i => i.frames?.length) :
                v.instructionActions?.length !== 1)) return;
          if (found && (found.span.end !== sign.span.end || !equalStructuredValues(found.synsem, sign.synsem))) return;
          if (!found || found.score < sign.score) found = sign;
        }
        return found;
      }
      const head = operand(edge.span.end, false);
      if (!head) return;
      const negative = head.synsem.valence.instructionActions![0].polarity === AdvicePolarity.Negate;
      const attachWarning = (sign: HpsgSign) => negative
        ? registeredNativeDaughter(adjunct, context, edge, sign) : adjacent.combine(edge, sign);
      warning = attachWarning(head);
      if (!warning) return;
      // At each implicit boundary the patient-instruction extent
      // can close, or the next independent text can join that program.
      // Preserve the signed prefix once per authored cut.
      let program = head;
      for (let at = head.span.end; at < stop;) {
        const mark = edges.get(at);
        const item = mark && operand(mark.span.end, true);
        if (!mark || !item || item.span.end <= at) return;
        const marked = registeredNativeDaughter(adjunct, context, mark, item);
        if (!marked) return;
        const next = adjacent.combine(program, marked);
        if (!next) return;
        warnings.push(warning);
        advice.push(marked);
        program = next;
        warning = attachWarning(program);
        if (!warning) return;
        at = item.span.end;
      }
    }
    for (let first = 0; first < scopes.length;) {
      const prior = body.synsem.cont.utterance?.members;
      if (!prior || prior.length !== members.length || prior.some(m => m.choice || m.daughters || m.allowance)) return;
      const operands: HpsgSign[] = [];
      let next = first;
      do {
        const signed = restriction(scopes[next++]);
        if (!signed) return;
        operands.push(signed);
      } while (scopes[next]?.linked);
      const phrase = joinIndependentOperands(operands, (left, i, right) => {
        const marked = adjacent.combine(scopes[first + i].delimiter, right);
        return marked && adjacent.combine(left, marked);
      });
      if (!phrase) return;
      // Independent advice can complete the same authored program.
      // Attaching it after marking would truncate the patient text.
      const extension = next === scopes.length && !advice.length && warning?.type === "head-marker-phrase" ? warning : undefined;
      const program = extension ? adjacent.combine(phrase, extension) : phrase;
      const rule = program && registeredNativeDaughter(adjunct, context, scopes[first].delimiter, program);
      if (rule?.type !== "utterance-adjunct-phrase" ||
          rule.span.end !== (extension?.span.end ?? scopes[next - 1].end)) return;
      const actions = rule.synsem.valence.instructionActions;
      if (actions?.length !== operands.length + (extension ? 1 : 0) || !actions.every((action, k) =>
          equalStructuredValues(k === operands.length ? extension?.synsem.valence.instructionActions?.[0].span :
            scopes[first + k].owner.span, action.span))) return;
      if (extension) warning = undefined;
      const target = rule.synsem.cont.clinicalAdjunct?.conditionTarget;
      if (!target) return;
      const targets = target.members ?? [target];
      const recipients = new Set<number>();
      const selected: HpsgSign | undefined = join.combine(body, rule);
      const after = selected?.synsem.cont.utterance?.members;
      if (!selected || !after || after.length !== prior.length) return;
      let position = first;
      for (const t of targets) {
        if (!t.site || !t.dose || !t.excludedWeekdays?.length || !t.sourceActionRanges?.length) return;
        while (position < next && scopes[position].recipient === undefined) position++;
        if (position === next) return;
        const recipient = scopes[position].recipient;
        if (recipient === undefined || !eventCalendarTargetMatches(t, prior[recipient], false, rule.synsem)) return;
        // Repeated exclusions must retain each authored occurrence and
        // all excluded weekdays even if the targets themselves coalesce.
        for (const range of t.sourceActionRanges) {
          const scope = scopes[position++];
          if (position > next || scope.recipient !== recipient || !equalStructuredValues(range, scope.owner.span)) return;
        }
        const actual = after[recipient].synsem.cont.clinicalAdjunct?.excludedWeekdays;
        if (!actual || !t.excludedWeekdays.every(day => actual.indexOf(day) >= 0)) return;
        recipients.add(recipient);
      }
      if (position !== next || !after.every((member, i) => recipients.has(i) ||
          equalStructuredValues(member.synsem.head.schedule, prior[i].synsem.head.schedule))) return;
      body = selected;
      first = next;
    }
    function finish(sign: HpsgSign | undefined) {
      const result = sign && terminal ? join.combine(sign, terminal) : sign;
      if (result?.span.end === limit && result.consumedTokenIndices.length === limit && domain.owns(result)) return result;
    }
    const marked = warning ? join.combine(body, warning) : body;
    const whole = finish(marked);
    if (!advice.length || !whole) return whole;
    // Only complementary intervals meet. The entire calendar proof
    // stays fixed. No parse of one hold is paired with parses of another.
    const readings = [whole];
    let suffix: HpsgSign | undefined;
    for (let i = advice.length - 1; i >= 0; i--) {
      suffix = suffix ? adjacent.combine(advice[i], suffix) : advice[i];
      if (!suffix) return;
      const prefix = join.combine(body, warnings[i]);
      const reading = finish(prefix && join.combine(prefix, suffix));
      if (!reading) return;
      readings[i + 1] = reading;
    }
    domain.closedReadings = readings;
  }

  // A provisional set of independent operands leaves all elided
  // positions and their attachment order on the ordinary agenda.
  function readProvisional(observe?: HpsgMotherAcceptance["observeLive"]) {
    observe?.(() => domain.provisional, domain, "provisional");
    return domain.provisional;
  }
  function readWitnessedScalarScope(observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    observe?.(() => domain.witnessedScalarScope, domain, "witnessedScalarScope");
    return domain.witnessedScalarScope;
  }
  function readCompleteProduct(observe?: HpsgMotherAcceptance["observeLive"]) {
    observe?.(() => domain.completeProduct, domain, "completeProduct");
    return domain.completeProduct;
  }
  const admittedLocals = (observe?: HpsgMotherAcceptance["observeLive"]) => {
    if (attachments) return;
    const provisional = readProvisional(observe);
    return provisional?.boundsOnly ? undefined : provisional;
  };
  const initialGroup = !begin && measuredGroup && !attachments && members.some(m => m.accompaniment);
  function inMeasuredScope(start: number, stop: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    if (prefix && start < begin) return (!readCompleteProduct(observe) || stop <= prefix.boundary.span.start) &&
      prefix.admits(start, stop);
    if (!readCompleteProduct(observe)) return true;
    if (stop > end) return false;
    if (!competing || start >= end) return true;
    const member = cells[start];
    if (!member || stop > member.end) return false;
    // A local nominal or Time can be selected only by the actual
    // measured Action. Its signed Amount cannot independently take
    // either argument. Keep both nominal readings at the same edge.
    return !member.accompaniment || start === member.start;
  }
  function coordinationMarker(value: NativeClinicalDaughter) {
    const actual = nativeSourceMeaning(value);
    // Its explicit Before/After terminal is an instructionRelationMarker,
    // not the coordinationMarker read by this original predicate.
    if ("procedure" in actual) return;
    return "producing" in actual ? actual.incoming : actual.cont.coordinationMarker;
  }
  /** Necessary span projection of admitsDaughters for its two genuinely closed
   * operands. No local child can replace the issued prefix. An internal
   * marker still selects its own full tail; all outside attachments compete. */
  function fixedOperandSpan(prefix: HpsgSign) {
    if (!closed || competing || mixed || partition || attachments || patientActivities || locatedActivities) return;
    // A leading Time before an unheaded Amount can complete the
    // earlier coordination. Its left boundary is still open.
    if (!final.owner && final.daughters[0]?.synsem.head.schedule) return;
    return (start: number, stop: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
      if (stop > end || start < begin || start === begin && stop === end ||
          core >= 0 && start >= core || cells[start]?.activityOperand ||
          readProvisional(observe)?.signs[0] !== prefix) return true;
      const tail = tails[start];
      if (tail) return stop >= tail.end || tail === final && precedesTime(stop);
      return start === prefix.span.start && stop > prefix.span.end;
    };
  }
  function admitsDaughters(left: NativeClinicalDaughter, right: NativeClinicalDaughter, _inventory?: Daughters,
    observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    if ("producing" in left && left.nativeSign) left = left.nativeSign;
    if ("producing" in right && right.nativeSign) right = right.nativeSign;
    const start = left.span.start, split = left.span.end;
    if (patientActivities) {
      const selected = patientActivities.selected[split];
      if (!selected) return true;
      const first = nativeSourceMeaning(left), second = nativeSourceMeaning(right);
      const site = ("procedure" in first ? undefined :
        "producing" in first ? first.site : first.valence.site)?.actionOwner;
      const events = "producing" in second ? retainedEvents(second) : second.cont.eventSelections;
      if (!site || !("procedure" in first ? first.procedure.method?.fields : first.head.method) ||
          selectedActionOrigin(site) !== cells[start]?.owner || events?.length !== 1) return false;
      // The original predicate admits exactly one Event here. Read that
      // actual singleton without opening a retained multi-Action prefix.
      const event = "producing" in second ? new SourceCursor(events).next()! : second.cont.eventSelections![0];
      return event.daughters.length === 1 &&
        (selected.type === "event-complement-phrase" ? right === selected :
          event.daughters[0].nominal.actionSynsem === selected.synsem);
    }
    if (continuation && right.span.end > continuation.edge && (split < continuation.edge ||
        split === continuation.edge && continuation.terminalOnset && right.type !== "utterance-coordination-tail")) return false;
    if ((!admittedLocals(observe) || competing) && (!completed(left) || !completed(right))) return false;
    if (core >= 0 && start >= core) return true;
    if (start === begin && precedesTime(split) && right.span.end >= end) return true;
    if (start < intro) return split <= begin || split >= end;
    if (start === intro && intro < begin && split === begin) return true;
    if (start >= end) return true;
    if (split >= end) return !(targeted || anatomicalDomain || readWitnessedScalarScope(observe)) || start === begin;
    if ((targeted || anatomicalDomain || readWitnessedScalarScope(observe)) && right.span.end > end) return false;
    const tail = tails[start];
    if (admittedLocals(observe) && mixed && (tail?.antecedent || cells[start]?.antecedent)) return false;
    if (tail) {
      if (partition && tail.programEnd && right.span.end < tail.programEnd) return false;
      if (attachments && (right.span.end <= tail.end || tail === final)) {
        // The marker can take the signed Time or its measured head
        // before a Day. A Site can also head the remaining nominal,
        // including its own preposition. Keep both scopes of a Course.
        if (split >= tail.end || (readProvisional(observe) || terminal) && independentOperand(tail) &&
            left === tail.marker && right.span.end >= tail.end) return true;
        const edge = split === tail.start ? right.span.end : split;
        const time = tail.time;
        if (time && (edge === time.span.end ||
            time.synsem.head.schedule?.dayOfWeek?.length &&
              tail.daughters.some(d => d.synsem.head.dose?.actionBinding && d.span.end === edge) ||
            edge > tail.end && time.span.end === tail.end && !time.synsem.head.schedule?.dayOfWeek)) return true;
        return (split === tail.start || !!time && right.span.end >= time.span.end) && tail.daughters.some(d =>
          d.synsem.valence.site && edge >= d.span.start && edge < d.span.end);
      }
      if (!closed && split > tail.start) return right.span.end <= tail.end;
      return left === tail.marker && (tail === final && precedesTime(right.span.end) ||
        right.span.end >= (closed ? tail.end : tail.time!.span.end));
    }
    if (partition && cells[split]?.link === "adjacent" && cells[split]?.start === split)
      return right.span.end >= cells[split]!.programEnd!;
    // A borrowed Amount can take its own Day above the disjunction.
    // An intervening independent command must first discharge its
    // signed arguments. The last command still competes for the suffix.
    const partial = start === begin && attachments?.get(split);
    if (partial && split < partial.end)
      return (partial === final || !!partial.antecedent) && right.span.end >= partial.end;
    const next = tails[split];
    const procedure = cells[start];
    if (procedure?.activityOperand) {
      const after = tails[procedure.end]!;
      if (right === after.marker) return true;
      if (split === procedure.activityOperand.start && right.span.end === after.start &&
          coordinationMarker(right)) return true;
      if (split === after.start && coordinationMarker(left) && right.span.end >= after.end) return true;
    }
    if (attachments && start === begin && next && next !== final && right.span.end <= next.end)
      return right.type === "utterance-coordination-tail" &&
        (right.span.end === next.end || !!next.antecedent && right.span.end === next.time!.span.end);
    if (partition && next?.programEnd && right.span.end < next.programEnd) return false;
    if (next && locatedActivities && right.type === "head-marker-phrase") {
      const actual = nativeSourceMeaning(right);
      if ((right.span.end === next.end || next === final &&
          !("producing" in actual) && actual.valence.prn && modifiers?.some(sign =>
            sign.span.end === right.span.end && ownsModifier(sign, actual))) &&
          fills(next, actual)) return true;
    }
    if (next) return right.type === "utterance-coordination-tail" &&
      (right.span.end >= next.end || next === final && precedesTime(right.span.end) ||
        attachments?.get(right.span.end) === next) &&
      (!admittedLocals(observe) || mixed || competing || left === admittedLocals(observe)?.signs[0]);
    // An unmarked last dose can take a following qualifier before
    // meeting the prefix, just as an explicit tail can.
    if (admittedLocals(observe) && relation === "adjacent" && split === final.start &&
        left === admittedLocals(observe)?.signs[0]) return right.span.end >= end;
    if (attachments && cells[start] === final) return true;
    if (admittedLocals(observe) && !openArgument(cells[start])) return false;
    return right.span.end <= (cells[start]?.end ?? -1);
  }
  const domain = {
    fullLexicalInterval: !!lexical && !begin && end === limit,
    pairedLateralOperands,
    witnessedScalarScope: false,
    closedReadings: undefined as HpsgSign[] | undefined,
    completeProduct: undefined as ((inventory: Daughters, unique: (signs: HpsgSign[]) => HpsgSign | undefined,
      rankOperand: (signs: HpsgSign[], end: number, marker?: HpsgSign) => HpsgSign | undefined) => HpsgSign[] | undefined) | undefined,
    closedIndications: !unify && !!lexical && !!members[0].prn?.synsem.valence.instructionCondition &&
      starts.every((row, i) => !row || row.every(({ sign }) => sign && closedMeasurementDaughter(sign, !cells[i]))),
    provisional: undefined as (HpsgChartProvisional & { signs: HpsgSign[]; supplies: typeof supplies }) | undefined,
    complete(unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
      const lateral = completeLateral(unify, utterance);
      if (lateral) return lateral;
      if (patientActivities || !closed || attachments && begin !== scopeStart) return;
      // A separately measured group supplies its own Amounts and Times.
      // Its ranking terms are constant across readings of the closed
      // procedure. Rank that interval once, then retain every competition
      // within the group, including a nominal with two possible roles.
      if (prefix || initialGroup) {
        const previousCompleteProduct = domain.completeProduct;
        domain.completeProduct = (inventory, _, rankOperand) => {
          // The utterance observes a different nominal ranking from
          // an isolated Action. Compare each operand with its actual
          // marker before composing it with any independent sibling.
          function measuredOperands(edge?: HpsgSign) {
            const selected: HpsgSign[] = [], tails: HpsgSign[] = [];
            const first = edge ? 0 : 1;
            for (let i = first; i < members.length; i++) {
              const member = members[i];
              const marked: HpsgSign[] = [], local: HpsgSign[] = [];
              const marker = member.marker ?? edge;
              if (!marker) return;
              for (const { sign } of inventory[member.start] ?? []) {
                if (!sign || sign.span.end !== member.end || sign.synsem.cont.utterance ||
                    !fills(member, sign.synsem)) continue;
                const tail = registeredNativeDaughter(utterance, context, marker, sign);
                if (tail) { marked.push(tail); local.push(sign); }
              }
              const best = rankOperand(marked, member.end, marker);
              if (!best) return;
              selected[i - first] = local[marked.indexOf(best)];
              tails[i] = best;
            }
            // Without an incoming marker, compare the first Action only
            // in its licensed utterance with the selected adjacent operand.
            if (!edge) {
              const head = members[0], pairs: HpsgSign[] = [];
              for (const { sign } of inventory[head.start] ?? []) {
                if (!sign || sign.span.end !== head.end || sign.synsem.cont.utterance ||
                    !fills(head, sign.synsem)) continue;
                const pair = registeredNativeDaughter(utterance, context, sign, tails[1]);
                if (pair) pairs.push(pair);
              }
              const best = rankOperand(pairs, members[1].end);
              if (!best) return;
              selected[0] = best;
            }
            return joinIndependentOperands(selected, (l, i, r) => r.span.end === members[first + i].end
              ? registeredNativeDaughter(utterance, context, l, tails[first + i]) : attach(l, members[first + i], r));
          }
          if (!prefix) {
            let whole = measuredOperands();
            if (whole && end < limit) whole = registeredNativeDaughter(utterance, context, whole, starts[end]![0].sign!);
            if (whole && domain.owns(whole)) return [whole];
            const previousCompleteProduct = domain.completeProduct;
            domain.completeProduct = undefined;
            context.writeLiveProperty?.(domain, "completeProduct", previousCompleteProduct, undefined);
            return;
          }
          const edge = prefix.boundary, cut = edge.span.start;
          const options: HpsgSign[] = [];
          for (const { sign } of inventory[0] ?? []) {
            if (!sign || sign.span.end !== cut || sign.consumedTokenIndices.length !== cut) continue;
            const u = sign.synsem.cont.utterance;
            if (u && (u.pending || u.members.length !== 1)) continue;
            if (prefix.owns(u ? u.members[0].synsem : sign.synsem)) options.push(sign);
          }
          const left = rankOperand(options, cut);
          const roots: HpsgSign[] = [];
          const readings = left && competing ? [{ sign: measuredOperands(edge) }] : inventory[begin];
          if (left) for (const { sign } of readings ?? []) {
            if (!sign || sign.span.end !== end || sign.consumedTokenIndices.length !== end - begin ||
                sign.synsem.cont.utterance?.members.length !== members.length) continue;
            const tail = registeredNativeDaughter(utterance, context, edge, sign);
            let whole = tail && registeredNativeDaughter(utterance, context, left, tail);
            if (whole && end < limit) whole = registeredNativeDaughter(utterance, context, whole, starts[end]![0].sign!);
            const u = whole?.synsem.cont.utterance;
            if (whole && u && u.members.length === members.length + 1 && prefix.owns(u.members[0].synsem) &&
                u.links[0]?.kind === "independent" && domain.owns(whole)) roots.push(whole);
          }
          if (roots.length) return roots;
          const previousCompleteProduct = domain.completeProduct;
          domain.completeProduct = undefined;
          context.writeLiveProperty?.(domain, "completeProduct", previousCompleteProduct, undefined);
          return;
        };
        context.writeLiveProperty?.(domain, "completeProduct", previousCompleteProduct, domain.completeProduct);
      }
      if (initialGroup) return;
      let root: HpsgSign | undefined;
      function attach(left: HpsgSign, member: Administration, local: HpsgSign) {
        const pending = member.marker ? registeredNativeDaughter(utterance, context, member.marker, local) : local;
        return pending && registeredNativeDaughter(utterance, context, left, pending);
      }
      // A choice between bare Calendars is local to its measured
      // antecedent. With no outer disjunction the remaining links
      // are homogeneous. Only the continuation needs both scopes.
      // The delimiter can close the last member of a homogeneous list
      // too. Keep the individual signs until the source proof has run.
      const closeBeforeDelimiter = lexical?.fronted || lexical?.closedClocks;
      const delimited = !mixed && !attachments && !competing && !phases && lexical && !closeBeforeDelimiter &&
        !begin && !intro && end < limit && atClauseEnd(starts, end, limit);
      const scopedList = !mixed && (anatomicalSelector || !begin && !intro && !phases && terminalCondition(end) &&
        members.every(member => member.time?.synsem.head.schedule?.timeOfDay?.length === 1)) && !attachments && !competing &&
        lexical && !members.some(m => m.antecedent);
      const independent = lexical?.independent;
      const course = courseAfterChoice();
      const operands: HpsgSign[] | undefined =
        independent || attachments || competing || delimited || scopedList || mixed && !members.some(m => m.antecedent) ? [] : undefined;
      const admission = !course && !independent && (operands || begin > scopeStart || end < limit) ? admitLocal : undefined;
      const commands: HpsgSign[] | undefined = !operands && lexical && !begin && end < limit &&
        starts[end]?.some(row => row.sign?.synsem.valence.instructionCondition?.clinicalCondition?.kind === "state") &&
        members.every((m, i) => !i || m.link === "coordination") ? [] : undefined;
      // Retain the actual local head before its last pair of complements.
      // A marker can select that head before the pair attaches.
      const heads: HpsgSign[] | undefined = operands && (mixed || delimited) && !partition ? [] : undefined;
      for (let i = 0; i < members.length; i++) {
        const member = members[i];
        if (!course && (attachments ? !independentOperand(member) : openArgument(member))) continue;
        let local: HpsgSign | undefined;
        // Across an independent delimiter, a Method immediately
        // followed by its Amount can already close the marked operand.
        // The following modifiers then attach to that actual utterance.
        // A Site intervening before the Amount still binds locally.
        const localEnd = root && lexical && relation === "independent" && member.prn?.synsem.valence.instructionCondition &&
          member.daughters[0].synsem.head.method && member.daughters[1]?.synsem.head.dose ? 2 : member.daughters.length;
        for (let d = 0; d < localEnd; d++) {
          const daughter = member.daughters[d];
          // The unmarked measured head selects the complete instruction
          // and Time as one adjunct. A marked operand retains the local
          // instruction before taking the selected Time.
          if (!member.marker && member.instruction === daughter && local) {
            const adjunct = registeredNativeDaughter(unify, context, daughter, member.daughters[++d]);
            if (!adjunct) return;
            local = registeredNativeDaughter(unify, context, local, adjunct);
          } else local = local ? registeredNativeDaughter(unify, context, local, daughter, admission) : daughter;
          if (!local) return;
          if (heads && d + 3 === localEnd) heads[i] = local;
        }
        if (!local) return;
        if (course && member === final) {
          local = registeredNativeDaughter(unify, context, local, course);
          if (!local) return;
        }
        if (member.postposed) {
          const rule = member.postposed.type === "instruction-sign" ? unify : utterance;
          const boundary = courseBoundary(member.postposed);
          const measured = local.synsem.head.dose;
          local = registeredNativeDaughter(rule, context, local, member.postposed);
          if (!local || boundary && (!measured?.actionBinding ||
              !realizesAmount(measured, local.synsem.head.dose) || !ownsLocalCourseBoundary(member.postposed, local.synsem))) return;
        }
        // Give an omitted Amount and Time their actual donor before
        // either can take part in the outer coordination.
        while (!attachments && (mixed || lexical?.clockNeed) && members[i + 1]?.antecedent === member) {
          const day = members[++i];
          const tail = registeredNativeDaughter(utterance, context, day.marker!, day.daughters[0]);
          // A final borrowed Calendar can take the complete Course on
          // its marked projection. The actual alternative supplies its
          // Time and the outer coordination must share this same bound.
          if (tail && root && !begin && day === final && end < limit && member.marker &&
              member.link === "coordination" && day.daughters.length === 1 &&
              day.daughters[0].synsem.head.schedule?.dayOfWeek?.length && !phases && !targeted) {
            const course = closedCourseDurationAt(context, starts, end);
            if (course?.span.end === limit) {
              const bounded = registeredNativeDaughter(utterance, context, tail, course);
              const choice = bounded && registeredNativeDaughter(utterance, context, local, bounded);
              const whole = choice && attach(root, member, choice);
              const rows = whole?.synsem.cont.utterance?.members;
              if (whole && !whole.warnings?.length && whole.consumedTokenIndices.length === limit &&
                  rows?.length === members.length && this.owns(whole) && rows.every((row, j) =>
                    realizes(context, course.synsem, row.synsem, members[j].owner, true, true))) return whole;
            }
          }
          local = tail && registeredNativeDaughter(utterance, context, local, tail);
          if (!local) return;
        }
        if (lexical?.clockNeed) {
          root = root ? attach(root, member, local) : local;
          if (!root) return;
          if (i + 1 < members.length) continue;
          const need = lexical.clockNeed;
          let scoped = registeredNativeDaughter(utterance, context, root, need);
          if (scoped && scoped.span.end < limit) {
            const terminal = sole(starts[scoped.span.end], s => s.span.end === limit && terminalDelimiter(s));
            scoped = terminal && registeredNativeDaughter(utterance, context, scoped, terminal);
          }
          const body = scoped?.synsem.cont.utterance;
          if (!scoped || scoped.consumedTokenIndices.length !== limit || !body || body.pending ||
              body.members.length !== members.length) return;
          const donor = final.antecedent;
          if (!donor) return;
          const alternatives = new Set<string>();
          const choice = body.members[members.indexOf(donor)]?.choice;
          if (!choice) return;
          for (let k = 0; k < members.length; k++) {
            const source = members[k], actual = body.members[k].synsem;
            const dose = (source.antecedent ?? source).daughters.find(d => d.synsem.head.dose)?.synsem.head.dose;
            const when = source.time?.synsem.head.schedule?.timeOfDay;
            if (!dose || actual.head.dose?.actionBinding?.argument !== dose.actionBinding?.argument ||
                !equalStructuredValues(actual.head.schedule?.timeOfDay, when)) return;
            const range = actual.valence.prn?.sourceRange;
            if (source === donor || source.antecedent === donor) {
              const branch = body.members[k].choice;
              if (range?.start !== tokens[end].sourceStart || range.end !== tokens[need.span.end - 1].sourceEnd ||
                  !branch || branch.groupId !== choice.groupId || alternatives.has(branch.branchId)) return;
              alternatives.add(branch.branchId);
            } else if ((donor.link === "adjacent" || donor.link === "independent") &&
                (range || body.members[k].choice)) return;
          }
          return scoped;
        }
        if (operands) {
          // Reduce each homogeneous coordination before the next
          // independent or sequential marker selects its operand.
          // Only the outer relations remain on the agenda.
          if (partition && (member.link === "alternative" || member.link === "coordination")) {
            const pending = registeredNativeDaughter(utterance, context, member.marker!, local);
            local = pending && registeredNativeDaughter(utterance, context, operands.pop()!, pending);
            if (!local) return;
            if (member.groupBound) {
              local = registeredNativeDaughter(utterance, context, local, member.groupBound);
              if (!local) return;
            }
          }
          operands.push(local);
          continue;
        }
        commands?.push(local);
        if (root && members[i].end === end && end < limit && !closeBeforeDelimiter) {
          const closedChoice = member.marker && closeMeasuredActivityChoice(root, local, member.marker, utterance);
          if (closedChoice && this.owns(closedChoice)) return closedChoice;
          const readings = commands && member.marker && independentWarnings(unify, utterance, commands, root, member.marker);
          // Without a complete local reading retain both attachment
          // orders: the final member or the complete prefix can select
          // the continuation on the ordinary agenda.
          const signs = readings ? commands! : [root, local];
          const scopes = !readings && selectedCalendars();
          if (scopes && member.marker) {
            const course = calendarCourse(scopes, root, member.marker, local, unify, utterance);
            if (course || domain.closedReadings) return course;
          }
          const previousProvisional = domain.provisional;
          domain.provisional = { signs, independentReadings: readings, supplies,
            admitsSpan: readings ? undefined : fixedOperandSpan(root),
            discard() {
              const previousProvisional = domain.provisional, previousCompleteProduct = domain.completeProduct;
              domain.provisional = undefined;
              domain.completeProduct = undefined;
              context.writeLiveProperty?.(domain, "provisional", previousProvisional, undefined);
              context.writeLiveProperty?.(domain, "completeProduct", previousCompleteProduct, undefined);
            } };
          context.writeLiveProperty?.(domain, "provisional", previousProvisional, domain.provisional);
          return;
        }
        if (!root) root = local;
        else {
          root = attach(root, member, local);
          if (!root) return;
          for (let d = localEnd; d < member.daughters.length; d++) {
            let adjunct = member.daughters[d];
            // The locative and its Time form one adjunct of this dose.
            if (adjunct.synsem.valence.site && member.daughters[d + 1] === member.time) {
              const timed = registeredNativeDaughter(unify, context, adjunct, member.daughters[++d]);
              if (!timed) return;
              adjunct = timed;
            }
            root = registeredNativeDaughter(utterance, context, root, adjunct);
            if (!root) return;
          }
        }
      }
      if (independent && operands) {
        // The marked final operand takes its delimiter before the
        // independent relation. Retain that native evidence order.
        if (lexical.intervening && end < limit) {
          const i = operands.length - 1;
          const last = registeredNativeDaughter(utterance, context, operands[i], starts[end]![0].sign!);
          if (!last) return;
          operands[i] = last;
        }
        root = joinIndependentOperands(operands, (left, j, right) => attach(left, members[j], right));
        if (!root) return;
        if (lexical.intervening) return this.owns(root) ? root : undefined;
      } else if (operands) {
        const stop = course?.span.end ?? end;
        const atEnd = atClauseEnd(starts, stop, limit);
        const fixed = fixedRankDaughters(operands, atEnd);
        const complete = !!course || fixed && atEnd;
        const recipients = complete && operands[0].synsem.head.route && operands[0].synsem.valence.site;
        if (complete) {
          // Each Action has one closed origin and the source has no external
          // modifier. The native joins are additive over the same leaves.
          // Preserve the first marked head and its actual adjunct evidence
          // while folding the authored links and their nested choices.
          let joined: HpsgSign | undefined = operands[0];
          for (let i = 1; i < operands.length && joined; i++) {
            const { marker, daughters } = members[i], head = heads?.[i];
            let tail: HpsgSign | undefined;
            if (i === operands.length - 1 && stop < limit) {
              const final = starts[stop]!;
              if (final.length !== 1) { joined = undefined; break; }
              const closed = registeredNativeDaughter(utterance, context, operands[i], final[0].sign!);
              tail = closed && registeredNativeDaughter(utterance, context, marker!, closed);
            } else if (head && (head.synsem.head.dose || head.synsem.valence.site) &&
                (delimited || recipients)) {
              // A marked head can take its remaining adjunct as a unit.
              // Otherwise the link selects the already supplied operand.
              const marked = registeredNativeDaughter(utterance, context, marker!, head);
              const n = daughters.length;
              const adjunct = marked && registeredNativeDaughter(unify, context, daughters[n - 2], daughters[n - 1]);
              tail = marked && adjunct && registeredNativeDaughter(utterance, context, marked, adjunct);
            } else tail = registeredNativeDaughter(utterance, context, marker!, operands[i]);
            joined = tail && registeredNativeDaughter(utterance, context, joined, tail);
          }
          if (joined && joined.consumedTokenIndices.length === limit && this.owns(joined) && retainedMeasuredRecipients(operands, joined)) {
            if (!course) return joined;
            const rows = joined.synsem.cont.utterance?.members;
            if (!joined.warnings?.length && rows?.length === members.length && rows.every((r, i) =>
                members[i] === final ? !r.choice && realizes(context, course.synsem, r.synsem, final.owner, true, true) :
                !!r.choice && !r.synsem.head.schedule?.duration)) return joined;
          }
          if (course) return;
        }
        const terminal = fixed && !complete ? selectedTerminalModifiers(unify) : [];
        // A following conditional keeps its own signed predicate and
        // withholding Action. Only advance through unique attachments.
        // Do not multiply a competing modifier by its successors.
        const subsequent: HpsgSign[] = [];
        let edge = terminal.length ? terminal[0].span.end : limit;
        while (edge < limit && nextCondition(edge)) {
          const firstTarget = terminal[0].synsem.cont.clinicalAdjunct?.conditionTarget;
          if (terminal.length !== 1 || !firstTarget || !firstTarget.site && firstTarget.timeOfDay?.length !== 1) {
            terminal.length = 0;
            break;
          }
          const next = selectedTerminalModifiers(unify, edge);
          const target = next[0]?.synsem.cont.clinicalAdjunct?.conditionTarget;
          if (next.length !== 1 || next[0].span.end <= edge || !target ||
              (firstTarget.site ? !target.site : target.site ||
                !equalStructuredValues(firstTarget.timeOfDay, target.timeOfDay) ||
                !equalStructuredValues(firstTarget.dose, target.dose))) {
            terminal.length = 0;
            break;
          }
          subsequent.push(next[0]);
          edge = next[0].span.end;
        }
        let rankBasis: readonly HpsgSign[] | undefined;
        let previousScalarScope: boolean | undefined;
        let independentReadings: HpsgSign[] | undefined;
        let completeScope: ((modifier: HpsgSign) => HpsgSign | undefined) | undefined;
        let independentBodyRankBasis: readonly HpsgSign[] | undefined;
        if (terminal.length) {
          // If each measured position belongs to a local alternative
          // and the advisory choice cannot select any of those positions,
          // close the alternatives before joining the additive operands.
          const positions = mixed && terminal.every(retainedAdviceOnly) && members.every((m, i) =>
            m.link === "alternative" || members[i + 1]?.link === "alternative")
            ? new Set(operands.map(sign => sign.synsem.head.schedule!.timeOfDay![0])) : undefined;
          const separate = positions && terminal.every(sign => independentAdvice(sign, positions));
          const body = (fromRight: boolean, program = members, signs: HpsgSign[] = operands!): HpsgSign | undefined => {
            const attach = (a: HpsgSign, boundary: number, b: HpsgSign) => {
              const pending = registeredNativeDaughter(utterance, context, program[boundary].marker!, fromRight ? a : b);
              return pending && registeredNativeDaughter(utterance, context, fromRight ? b : a, pending);
            };
            let prefix: HpsgSign | undefined, cut = 0;
            let joined: HpsgSign | undefined = signs[fromRight ? signs.length - 1 : 0];
            for (let turn = 1; turn < signs.length && joined; turn++) {
              const i = fromRight ? signs.length - 1 - turn : turn;
              const boundary = fromRight ? i + 1 : i;
              if (separate && program[boundary].link === "coordination") {
                prefix = prefix ? attach(prefix, cut, joined) : joined;
                if (!prefix) return;
                cut = boundary;
                joined = signs[i];
              } else joined = attach(joined, boundary, signs[i]);
            }
            return prefix && joined ? attach(prefix, cut, joined) : joined;
          };
          const continuation = continuationAt(edge);
          let following: HpsgSign | undefined, followingOperands: HpsgSign[] | undefined;
          if (continuation && continuationStarts) {
            const { marker, delimiter } = continuation;
            const local = lexicalArguments(context, continuationStarts, marker.span.end, unify);
            if (!local || local.partition || local.mixed || local.openAttachments || !atClauseEnd(starts, local.end, limit) ||
                !terminal.every(sign => sign.synsem.cont.clinicalAdjunct?.conditionTarget?.site)) return;
            followingOperands = [];
            for (const member of local.members) {
              let current: HpsgSign | undefined;
              for (const daughter of member.daughters) {
                current = current ? registeredNativeDaughter(unify, context, current, daughter) : daughter;
                if (!current) return;
              }
              if (!current) return;
              followingOperands.push(current);
            }
            if (!fixedRankDaughters(followingOperands, false, local.members)) return;
            const next = body(false, local.members, followingOperands);
            const marked = next && registeredNativeDaughter(utterance, context, marker, next);
            following = marked && registeredNativeDaughter(utterance, context, delimiter, marked);
            if (!following) return;
          }
          const evaluate = (joined: HpsgSign, modifier: HpsgSign): HpsgSign | undefined => {
            let scoped = registeredNativeDaughter(utterance, context, joined, modifier);
            const owns = (root: HpsgSign, initial = false) => ownsPartition(root) ||
              ownsAdvisoryProjection(root, joined, modifier) || ownsClockProjection(root, joined, modifier, initial ? [] : subsequent);
            const partitioned = modifier.synsem.cont.clinicalAdjunct?.conditionTarget?.site;
            if (!scoped || !partitioned && !owns(scoped, true)) return;
            for (const scope of subsequent) {
              scoped = registeredNativeDaughter(utterance, context, scoped, scope);
              if (!scoped) return;
            }
            if (following && followingOperands) {
              const prefix = scoped.synsem.cont.utterance;
              scoped = registeredNativeDaughter(utterance, context, scoped, following);
              // A projected hold touching a later recipient still depends
              // on its actual target views. Keep it in competition.
              if (!prefix || !scoped || scoped.synsem.cont.utterance?.members.length !==
                prefix.members.length + followingOperands.length) return;
            }
            // Validate the actual root once the last delimiter has
            // attached. Every scope still has to license its own views.
            if (scoped.span.end === limit) return !partitioned || owns(scoped) ? scoped : undefined;
            for (const { sign } of starts[scoped.span.end] ?? []) {
              if (sign?.span.end !== limit || !terminalDelimiter(sign)) continue;
              const selected = registeredNativeDaughter(utterance, context, scoped, sign);
              if (selected && owns(selected)) return selected;
            }
            return;
          };
          const left = body(false), right = body(true);
          const basis: HpsgSign[] = [];
          if (left && right) for (const modifier of terminal) {
            const a = evaluate(left, modifier), b = evaluate(right, modifier);
            const x = a?.synsem.cont.utterance, y = b?.synsem.cont.utterance;
            // Only the selected local scopes and measured owners contribute
            // rank: every branch retains its native grouping, but unfixed
            // qualifier effects or ownership do not get a finite certificate.
            const direct = modifier.type === "conditional-instruction-phrase" && !subsequent.length &&
              a && b && ownsClockProjection(a, left, modifier) && ownsClockProjection(b, right, modifier);
            if (a && b && x && y && (direct || retainedAdviceOnly(modifier) || x.adjuncts?.length === subsequent.length + 1 &&
                y.adjuncts?.length === subsequent.length + 1) &&
                x.members.length === y.members.length && x.members.every((member, i) => {
                  const other = y.members[i];
                  return !member.daughters && !other.daughters && !member.allowance && !other.allowance &&
                    member.phase === other.phase && member.authored === other.authored &&
                    equalStructuredValues(member.sourceRange, other.sourceRange) &&
                    equalStructuredValues(member.synsem, other.synsem);
                }) && a.consumedTokenIndices.length === limit && b.consumedTokenIndices.length === limit)
              basis.push(a, b);
          }
          if (basis.length === terminal.length * 2) {
            rankBasis = basis;
            // The actual partition has already checked every predicate
            // against its source Action, projected recipients and Time.
            // Both folds agree on each measured reading. Rank the authored
            // fold of each distinct attachment only when they also agree
            // on the complete restriction and its selected argument.
            const first = terminal[0].synsem.cont.clinicalAdjunct;
            // A single authored Clock can select one fixed recipient or stay
            // explicitly unresolved. Require both folds to preserve the actual
            // owners, links and choices before admitting the signed roots.
            const clock = first?.conditionTarget?.timeOfDay?.length === 1 &&
              !followingOperands && left && right &&
              terminal.every((modifier, i) => ownsClockProjection(basis[2 * i], left, modifier, subsequent) &&
                ownsClockProjection(basis[2 * i + 1], right, modifier, subsequent));
            const advisory = !subsequent.length && !followingOperands && left && right &&
              terminal.every((modifier, i) => ownsAdvisoryProjection(basis[2 * i], left, modifier) &&
                ownsAdvisoryProjection(basis[2 * i + 1], right, modifier));
            if (advisory || (first?.conditionTarget?.site || clock) && terminal.every(modifier => {
              const actual = modifier.synsem.cont.clinicalAdjunct;
              return actual && equalStructuredValues(actual.condition, first.condition) &&
                equalStructuredValues(actual.conditionTarget, first.conditionTarget);
            })) independentReadings = basis.filter((_, index) => index % 2 === 0);
            if (followingOperands) {
              if (!independentReadings) return;
              operands.push(...followingOperands);
            }
            // Reuse the actual, source-ordered body and its licensed
            // scope attachment if ranking asks for a stronger reading.
            if (left) completeScope = modifier => {
              // A stronger attachment must license the same independent grouping.
              if (separate && !independentAdvice(modifier, positions!)) return;
              return evaluate(left, modifier);
            };
            // The scope's actual signed witness closes over the complete
            // fixed recipients, not independently inside every suffix.
            previousScalarScope = domain.witnessedScalarScope;
            domain.witnessedScalarScope = terminal.every(sign => {
              const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
              return target && !target.site && target.timeOfDay?.length === 1;
            });
            // Both source-closed body orders agree on independent measured
            // recipients; a later scalar observation cannot rerank choices.
            if (domain.witnessedScalarScope && left && right) independentBodyRankBasis = [left, right];
          }
        }
        if (delimited || scopedList && !independentReadings) {
          // Without a complete witness retain the ordinary prefix and
          // final operand. The chart still compares both attachments.
          const last = operands.length - 1;
          let prefix = operands[0];
          for (let i = 1; i < last; i++) {
            const marker = members[i].marker;
            const tail = marker ? registeredNativeDaughter(utterance, context, marker, operands[i]) : operands[i];
            const joined = tail && registeredNativeDaughter(utterance, context, prefix, tail);
            if (!joined) {
              if (previousScalarScope !== undefined)
                context.writeLiveProperty?.(domain, "witnessedScalarScope", previousScalarScope, domain.witnessedScalarScope);
              return;
            }
            prefix = joined;
          }
          const previousProvisional = domain.provisional;
          domain.provisional = { signs: [prefix, operands[last]], supplies, admitsSpan: fixedOperandSpan(prefix), discard() {
            const previousProvisional = domain.provisional;
            domain.provisional = undefined;
            context.writeLiveProperty?.(domain, "provisional", previousProvisional, undefined);
          } };
          context.writeLiveProperty?.(domain, "provisional", previousProvisional, domain.provisional);
          if (previousScalarScope !== undefined)
            context.writeLiveProperty?.(domain, "witnessedScalarScope", previousScalarScope, domain.witnessedScalarScope);
          return;
        }
        // Multiple predicates need an allocation on their actual Action.
        function onlyBounds(basis: readonly HpsgSign[], restrictions: readonly HpsgSign[]): boolean {
          return restrictions.some(sign => {
            const scopes = sign.synsem.cont.scopedAdministrations;
            const bound = scopes?.[0]?.condition.boundWithholdingActions?.[0];
            if (!independentReadings && (scopes?.length ?? 0) > 1) return true;
            if (!bound) return false;
            // One authored Action can have both an executable
            // allocation and an advice-only projection. The rank
            // proof does not authorize replacing native body receipts.
            const origin = selectedActionOrigin(bound);
            return basis.some(root => root.synsem.cont.utterance?.members.some(row =>
              row.synsem.cont.scopedAdministrations?.some(scope =>
                !scope.condition.boundWithholdingActions?.length &&
                scope.condition.frames.some(frame => selectedActionOrigin(frame) === origin))));
          });
        }
        if (subsequent.length && independentReadings && rankBasis) {
          // The restrictions are successive daughters, never rival choices
          // of a single modifier. Publish only the complete signed result.
          if (!onlyBounds(rankBasis, terminal.concat(subsequent))) {
            const previousProvisional = domain.provisional;
            domain.provisional = { signs: operands, independentReadings, supplies,
              discard() {
                const previousProvisional = domain.provisional;
                domain.provisional = undefined;
                context.writeLiveProperty?.(domain, "provisional", previousProvisional, undefined);
              } };
            context.writeLiveProperty?.(domain, "provisional", previousProvisional, domain.provisional);
            if (previousScalarScope !== undefined)
              context.writeLiveProperty?.(domain, "witnessedScalarScope", previousScalarScope, domain.witnessedScalarScope);
            return;
          }
          rankBasis = undefined;
        }
        let localRankHeads: Set<HpsgSign> | undefined;
        if (rankBasis && terminal.every(retainedAdviceOnly)) {
          const scopeEnd = terminal[0].span.end;
          for (let where = end; where < scopeEnd; where++) for (const { sign } of starts[where] ?? []) {
            const syntax = sign?.synsem.cont.eventSyntax;
            if (!sign || syntax?.kind !== "head" || syntax.heads.length !== 1 ||
                sign.span.end >= scopeEnd || syntax.heads[0].relation !== "before" && syntax.heads[0].relation !== "after") continue;
            const relation = syntax.heads[0].relation;
            const timeArguments: AdviceFrame["args"][number][] = [];
            for (const { sign: clock } of starts[sign.span.start] ?? []) {
              if (clock?.type !== "schedule-sign" || clock.span.end !== scopeEnd) continue;
              for (const point of clock.synsem.valence.temporal?.clocks ?? [])
                if (point.values.length === 1 && point.relation === relation && point.arguments?.length === 1)
                  timeArguments.push(point.arguments[0]);
            }
            const authored = timeArguments.length && terminal.every(scope =>
              scope.synsem.valence.instructionActions?.some(frame => frame.args.some(arg =>
                arg.role === AdviceArgumentRole.Time && arg.relation === relation && arg.span &&
                timeArguments.some(local => equalStructuredValues(arg, local)))));
            if (authored) (localRankHeads ??= new Set()).add(sign);
          }
        }
        const previousProvisional = domain.provisional;
        domain.provisional = { signs: operands, rankReceiptOwner: domain, ...(rankBasis ? { fixedRankProducer: utterance.id, rankBasis, scopeEnd: terminal[0].span.end, localRankHeads,
            // A closed selector consumes the whole witnessed body. Smaller
            // right operands remain admissible until this proof exists.
            ...((anatomicalDomain || domain.witnessedScalarScope) ? { scopeBodyStart: begin } : {}),
            independentBodyRankBasis, scopeWitnesses: terminal, independentReadings, completeScope,
            boundsOnly: onlyBounds(rankBasis, terminal) }
          : recipients ? { fixedRankProducer: utterance.id } : {}),
          supplies, discard() {
            const previousProvisional = domain.provisional, previousScalarScope = domain.witnessedScalarScope;
            domain.provisional = undefined;
            domain.witnessedScalarScope = false;
            context.writeLiveProperty?.(domain, "provisional", previousProvisional, undefined);
            context.writeLiveProperty?.(domain, "witnessedScalarScope", previousScalarScope, false);
          } };
        context.writeLiveProperty?.(domain, "provisional", previousProvisional, domain.provisional);
        if (previousScalarScope !== undefined)
          context.writeLiveProperty?.(domain, "witnessedScalarScope", previousScalarScope, domain.witnessedScalarScope);
        return;
      }
      // An initial modifier selects the whole coordination. Its actual
      // scope and any surrounding instruction remain ordinary deductions.
      if (root && (independent || closeBeforeDelimiter) && end < limit &&
          starts[end]?.length === 1 && atClauseEnd(starts, end, limit)) {
        const whole = registeredNativeDaughter(utterance, context, root, starts[end]![0].sign!);
        return whole && this.owns(whole) ? whole : undefined;
      }
      // A caller with a separately signed surrounding operand needs
      // the actual interval sign, not a represented whole-clause root.
      if (scopeStart && root && root.span.start === scopeStart && root.span.end === limit &&
          root.consumedTokenIndices.length === limit - scopeStart) return root;
      if ((begin || end < limit) && root) {
        const previousProvisional = domain.provisional;
        domain.provisional = { signs: [root], closedInterval: true, supplies, discard() {
          const previousProvisional = domain.provisional;
          domain.provisional = undefined;
          context.writeLiveProperty?.(domain, "provisional", previousProvisional, undefined);
        } };
        context.writeLiveProperty?.(domain, "provisional", previousProvisional, domain.provisional);
        return;
      }
      return root && this.owns(root) ? root : undefined;
    },
    // A closed rival needs at least as many consumed tokens. A span
    // missing the first or last member can cover at most the greater
    // exterior length below. Require every token between those edges,
    // even if a partial production bridged a gap elsewhere. A leading
    // directive can govern the very first Action as its own nominal.
    // A suffix that dropped that governor cannot certify independence.
    coversArguments(sign: HpsgSign): boolean {
      const count = sign.consumedTokenIndices.length;
      if (count <= Math.max(limit - members[0].end, members[members.length - 1].start) ||
          sign.span.start !== 0 || sign.span.end < requiredEnd) return false;
      if (count === sign.span.end - sign.span.start) return true;
      let remaining = requiredEnd;
      for (const i of sign.consumedTokenIndices) if (i < requiredEnd) remaining--;
      return remaining === 0;
    },
    // Inside an open operand every local combination still runs,
    // including the intervening material of a selected Amount.
    // Only a completed member can meet a coordination boundary.
    unrestricted: unify && ((start: number, stop: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
      if (bounds && start > begin && start < bounds.length && stop > bounds[start]) return false;
      if ((prefix || initialGroup) && !inMeasuredScope(start, stop, observe)) return false;
      if (continuation && stop > continuation.edge &&
          (start < continuation.edge || start === continuation.edge && continuation.terminalOnset)) return false;
      if (stop <= begin || start >= end) return true;
      const member = cells[start];
      return !!member && (!closed || openArgument(member)) && stop < member.end;
    }),
    // A daypart governed by its own measured head stays on that
    // selected member. The complete domain can then attach a targeted
    // exception or keep an explicit PRN local to its Action.
    partition: boundary ? members.map((m, i) => i ? m :
      { ...m, marker: boundary, link: memberBoundary(boundary) }) : !begin && !intro && (partition || measured && end === limit &&
      members.some(m => m.link === "sequence") || lexical && !phases &&
      (targeted || members.some(m => m.prn)) &&
      members.every(m => m.time?.synsem.head.schedule?.when?.length &&
        !m.time.synsem.cont.eventSelections?.some(e => e.daughters.some(d => d.nominal.temporalActivity))))
      ? members : undefined,
    // The same final delimiter can be carried by a local Method or
    // close the entire coordination. Preserve the latter proof on
    // an equal rank, independent of the order the local edges arrive.
    compareRoots: patientActivities?.localDelimiter ? (a: HpsgSign, b: HpsgSign) =>
      a.score === b.score && evidenceLength(a) === evidenceLength(b)
        ? Number(a.type === "head-marker-phrase") - Number(b.type === "head-marker-phrase") : 0 : undefined,
    adjacent: !!lexical?.clockNeed || !!closed && !partition && relation === "adjacent",
    admits(start: number, stop: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
      if (patientActivities) {
        // The final marker takes the closed final operand. Each earlier
        // Method with its outgoing marker selects the complete suffix.
        if (stop > end) return !start || patientActivities.localDelimiter &&
          (cells[start]?.start === start || tails[start] === final);
        const m = cells[start];
        if (!m) return tails[start] === final && stop === end;
        if (stop > m.end) return start === m.start && (stop === end ||
          tails[m.end] !== final && stop === tails[m.end]?.start);
        const at = m.time!.span.start;
        return start >= at || stop <= at || start === m.start && stop === m.end;
      }
      if (bounds && start > begin && start < bounds.length && stop > bounds[start]) return false;
      if ((prefix || initialGroup) && !inMeasuredScope(start, stop, observe)) return false;
      if (continuation && stop > continuation.edge) {
        if (continuation.terminalOnset && start <= continuation.edge && stop < limit) return false;
        if (start < continuation.edge) return start === begin;
      }
      if (stop <= begin || start >= end) return true;
      if (core >= 0 && start >= core) return true;
      if (precedesTime(stop) && (start === begin || tails[start] === final)) return true;
      if (start < intro) return stop >= end;
      if (start === intro && intro < begin) return stop <= members[0].end || stop >= end || !!tails[stop];
      const member = cells[start] ?? tails[start];
      if (!member) return false;
      if (member.adjacentMeals && stop > member.time!.span.start && stop < member.end &&
          start < member.time!.span.start) return false;
      if (attachments && independentOperand(member)) {
        if (readProvisional(observe)) {
          if (cells[start] && (start !== member.start || stop <= member.end)) return false;
          if (tails[start] && stop < member.end) return false;
        } else if (terminal && stop <= member.end) {
          // The observed grammar constructs these same operands in place.
          // The Event governor can still select its own Calendar.
          if (tails[start]) return stop === member.end;
          return member.daughters.some((d, i, all) => d.span.end === stop &&
            (start === member.start ? d.type !== "connector-sign" :
              d.synsem.head.schedule?.dayOfWeek && all[i - 1]?.type === "connector-sign" && all[i - 1].span.start === start));
        }
      }
      // The coordinator can select a measured core before the rest
      // of its local attachments have arrived.
      if (attachments && (start === begin && attachments.has(stop) ||
          member === final && stop > end || tails[start] && stop <= member.end)) return true;
      if (!closed && tails[start] && stop >= member.time!.span.end && stop <= member.end) return true;
      if (stop < member.end) return (!admittedLocals(observe) || openArgument(member)) && !!cells[start] && cells[stop] === member;
      if (stop === member.end && !tails[start]) return !admittedLocals(observe) || openArgument(member);
      // A coordinator can select the temporal dependent on the left
      // before that dependent attaches to the procedure.
      if (member.activityOperand && stop === tails[member.end]?.start &&
          (start === member.start || start === member.activityOperand.start)) return true;
      if (start !== member.start && !tails[start]) return false;
      if (stop > end && (targeted || anatomicalDomain || readWitnessedScalarScope(observe)) && start !== begin) return false;
      if (mixed && !width) return stop >= end || !!tails[stop] || cells[stop]?.link === "adjacent";
      if (tails[start]) {
        const operand = width && member.link === "alternative" ? member.programEnd! : member.end;
        return stop === operand || operand === end && stop > end;
      }
      if (start === begin) {
        if (stop >= end) return true;
        return !!tails[stop] && (width ? stop <= member.programEnd! || tails[stop]?.link === "alternative" :
          !admittedLocals(observe) || competing);
      }
      if (width && member.link === "alternative")
        return stop >= end ? member.programEnd === end : !!tails[stop] && stop <= member.programEnd!;
      return member.end === end && stop > end;
    },
    admitsDaughters: Object.assign(admitsDaughters, { native: admitsDaughters }),
    owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
      if (patientActivities) return root.span.end === limit && ownsLocatedActivities(root.synsem, observe);
      if (ownsPartition(root)) return true;
      if (anatomicalDomain) return false;
      const course = root.synsem.cont.utterance;
      if (!course) return !!locatedActivities && root.type === "coordination-phrase" &&
        ownsLocatedActivities(root.synsem, observe);
      // Timing fusion keeps the selected positions and their local links.
      // The whole recipient may be the only member, including after
      // a shared modifier. In a longer course only its first phase
      // can witness this coordination, never a later inherited copy.
      const head = course.members[0], next = course.links[0];
      if (locatedActivities && course.members.length === 1 && !course.links.length && !course.pending &&
          ownsLocatedActivities(head.synsem, observe)) return true;
      // A verbal Activity inside its own choice branch cannot be
      // proved by a graph on the other administration. Retain the
      // very same lexical Activity and its selected procedure here.
      const step = members[0].activityOperand;
      if (step) {
        const event = head.synsem.cont.eventSelections?.[0], action = event?.owner;
        if (!locatedActivities || relation !== "alternative" || course.pending ||
            !oppositeBranches(head.choice, course.members[1]?.choice) ||
            !event || !action || selectedActionOrigin(action) !== members[0].owner ||
            event.representation !== "instruction" || !ownsVerbalActivity(event, step, observe)) return false;
      }
      const folded = closed && !width && !phases &&
        head?.daughters?.length === members.length && head.daughterLinks?.length === members.length - 1 &&
        (course.members.length === 1 && !course.links.length && !course.pending ||
          !begin && end < limit && next?.from === 0 && next.phaseBoundary && next.kind === "sequence");
      const rows = folded ? head.daughters! : course.members, links = folded ? head.daughterLinks! : course.links;
      if (rows.length < members.length || links.length < members.length - 1 ||
          !begin && end === limit && links.length !== rows.length - 1) return false;
      const offset = begin ? rows.findIndex(m => m.sourceRange.end >= tokens[begin].sourceEnd) : 0;
      if (offset < 0 || offset + members.length > rows.length) return false;
      if (width && !parallelMeasuredChoice(root, offset, members.length)) return false;
      let position = offset - 1;
      return members.every((member, index) => {
        if (++position >= rows.length) return false;
        const selected = rows[position];
        if (member.instruction && !equalStructuredValues(member.instruction.synsem.valence.instructions,
            selected.synsem.valence.instructions)) return false;
        if (member.postposed?.type === "instruction-sign") {
          if (courseBoundary(member.postposed)) {
            if (!ownsLocalCourseBoundary(member.postposed, selected.synsem)) return false;
          } else if (!equalStructuredValues(member.postposed.synsem.valence.instructions,
              selected.synsem.valence.instructions)) return false;
        } else if (member.postposed && !sameLocalCondition(member.postposed, selected.synsem)) return false;
        const first = tokens[member.start].sourceStart;
        if (selected.sourceRange.start > first || index > 0 && selected.sourceRange.start !== first ||
            selected.sourceRange.end < tokens[member.end - 1].sourceEnd ||
            closed && relation !== "adjacent" && !phases && selected.phase !== rows[offset].phase) return false;
        if (index) {
          const link = links[position - 1], cont = member.marker?.synsem.cont;
          const range = cont?.coordinationMarker?.sourceRange ?? cont?.instructionRelationMarkers?.[0].sourceRange;
          if (!link || link.from !== position - 1 || link.to !== position || member.link !== "adjacent" && link.kind !== member.link ||
              !!link.implicit !== (member.link === "independent" || member.link === "adjacent") ||
              link.sourceRange.start !== (range?.start ?? tokens[member.start - 1].sourceEnd) ||
              link.sourceRange.end !== (range?.end ?? tokens[member.start].sourceStart)) return false;
        }
        if (!closed) {
          position = lastProjection(member, rows, links, position);
          return position >= 0;
        }
        if (member.sharedBound && !realizes(context, member.sharedBound.synsem, selected.synsem, member.owner, true, true)) return false;
        const prior = member.antecedent;
        if (prior) {
          const previous = rows[position - 1];
          if (!oppositeBranches(previous.choice, selected.choice) ||
              !previous.synsem.head.dose || !realizesAmount(previous.synsem.head.dose, selected.synsem.head.dose) ||
              member.time?.synsem.head.schedule?.dayOfWeek && prior.time && !prior.time.synsem.head.schedule?.dayOfWeek &&
                !realizes(context, prior.time.synsem, selected.synsem, prior.owner, true, true)) return false;
          // The authored dose range is licensed on the antecedent.
          // An elided operand must retain its Method and the selected
          // Amount argument, but need not introduce a second range.
          if (attachments && !prior.daughters.every(d => d.synsem.head.dose
              ? realizesAmount(d.synsem.head.dose, selected.synsem.head.dose)
              : !d.synsem.head.method || realizes(context, d.synsem, selected.synsem, prior.owner, true, true))) return false;
        }
        const prn = selected.synsem.valence.prn;
        const required = member.prn?.synsem.valence;
        const need = lexical && required?.instructionCondition?.prnReading;
        if (need && (need.lookupRequest !== prn?.lookupRequest || prn?.reasons?.length !== 1 ||
            prn.reasons[0].lookupRequest !== need.lookupRequest)) return false;
        if (required && !equalStructuredValues((required.prn ?? required.instructionCondition?.prnReading)?.sourceRange,
              prn?.sourceRange) ||
            !member.prn && prn?.sourceRange && prn.sourceRange.end > tokens[begin].sourceStart &&
              prn.sourceRange.start < tokens[end - 1].sourceEnd) return false;
        const donor = index && member.link === "coordination" ? rows[position - 1].synsem.valence.site : undefined;
        return member.daughters.every(d => {
          const original = d.synsem.valence.site;
          if (donor && original?.lateralComplementRequired) {
            // A typed refinement is a witness for its own lexical argument,
            // not a new site at the donor's position. Use the join's equation
            // rather than comparing its refined coding with an empty coding.
            const expected = fillLateralSite(original, donor, context.options);
            const site = selected.synsem.valence.site;
            if (!expected || !site || site.lateralComplementRequired || site.text !== expected.text ||
                !equalStructuredValues(site.lookupRequest, expected.lookupRequest)) return false;
            return realizes(context, d.synsem, selected.synsem, member.owner, true, true, undefined, undefined, expected);
          }
          return realizes(context, d.synsem, selected.synsem, member.owner, true, true) ||
            realizesWeekdayReference(selected, d) || ownsAccompaniment(context, member, d, selected.synsem);
        });
      }) && (!!begin || end !== limit || position + 1 === rows.length);
    }
  };
  return domain;
}
