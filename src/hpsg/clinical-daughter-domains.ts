import { displacedTime } from "./calendar-position-domains";
import { orderedRightOperands } from "./selected-operands";
import { joinIndependentOperands } from "./closed-native-product";
import { licensesTrailingEventOffset } from "./event-lexicon";
import { EVENT_CONSTITUENT_PHRASE_RULE, isCalendarGovernor, openEventDisplacement, sharedDaypartMeal, timedAccompaniment } from "./event-constituents";
import { anatomicalRecipientParts, completeIndication, closedCourseDurationAt, eventCalendarTargetMatches, closedMeasurementDaughter, markedAdjunctRule, parallelPositions, parallelMeasuredChoice, postposedNeed, scalarCountAt, selectedRouteDaughter, selectedTimeDaughter, selectsAnatomicalSite, terminalDelimiter } from "./utterance";
import { isPerDoseMarker, normalizeTokenLower } from "./lexical-classes";
import { uniqueIndependentMaximum } from "./chart";
import { selectedActionOrigin, unannotatedCoordinatedArgument } from "./action-binding";
import { equalEventComplement } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type CanonicalClinicalAdjuncts } from "../types";
import type { HpsgClauseContext } from "./rule-context";
import type { CanonicalChoice } from "../canonical/course";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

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

/** A selected Action may acquire new Time arguments. Its Amount
 * still requires the same value, unit, argument and lexical origin. */
function realizesAmount(dose: NonNullable<HpsgSynsem["head"]["dose"]>, selected: HpsgSynsem["head"]["dose"]): boolean {
  return dose === selected || !!selected && Object.keys(dose).every(key => key === "actionBinding" ||
    dose[key as keyof typeof dose] === undefined ||
    equalStructuredValues(dose[key as keyof typeof dose], selected[key as keyof typeof dose])) &&
    (!dose.actionBinding || !!selected.actionBinding &&
      selectedActionOrigin(dose.actionBinding.frame) === selectedActionOrigin(selected.actionBinding.frame) &&
      dose.actionBinding.argument === selected.actionBinding.argument);
}

function realizes(reading: HpsgSynsem, actual: HpsgSynsem, owner: AdviceFrame | undefined,
  local: boolean, requireTypedNominal: boolean, jointField?: "timeOfDay" | "dayOfWeek", timePosition?: number): boolean {
  const event = reading.cont.eventSelections?.[0];
  // On selection by an administration head the very same Activity
  // becomes a schedule. Require the owner, complement and offset.
  const activity = local && owner && event?.representation === "instruction" &&
    reading.head.schedule?.activityTiming?.length === 1 && actual.head.schedule?.attachmentClass === "administration";
  if (event && !actual.cont.eventSelections?.some(selected => {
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
  })) return false;
  const { method, dose, route, schedule } = reading.head;
  if (method && (method.verb !== actual.head.method?.verb ||
      !equalStructuredValues(method.sourceRange, actual.head.method?.sourceRange) ||
      !actual.valence.instructionActions?.some(action => selectedActionOrigin(action) === owner))) return false;
  if (dose && (!realizesAmount(dose, actual.head.dose) ||
      !reading.valence.temporal?.doseRanges?.every(source => actual.valence.temporal?.doseRanges?.some(r =>
        r.start === source.start && r.end === source.end)))) return false;
  if (route && (route.code !== actual.head.route?.code || route.sourceRange &&
      !equalStructuredValues(route.sourceRange, actual.head.route?.sourceRange) &&
      !actual.head.route?.sourceRanges?.some(range => equalStructuredValues(range, route.sourceRange)))) return false;
  const site = reading.valence.site;
  if (site && (!equalStructuredValues(site.range, actual.valence.site?.range) ||
      !equalStructuredValues(site.coding, actual.valence.site?.coding) ||
      !equalStructuredValues(site.spatialRelation, actual.valence.site?.spatialRelation))) return false;
  const exclusion = reading.cont.clinicalAdjunct;
  if (exclusion && (exclusion.excludedDates?.length || exclusion.excludedWeekdays?.length)) {
    const held = actual.cont.clinicalAdjunct;
    if (!held || !equalStructuredValues(exclusion.excludedDates, held.excludedDates) ||
        !equalStructuredValues(exclusion.excludedWeekdays, held.excludedWeekdays) ||
        !exclusion.localRanges.every(r => held.localRanges.some(v => v.start === r.start && v.end === r.end))) return false;
  }
  const selected = actual.head.schedule;
  return !schedule || !!selected && Object.keys(schedule).every(key =>
    activity && key === "attachmentClass" || schedule[key as keyof typeof schedule] === undefined ||
    // An exclusion can subtract a weekday from the final recurrence.
    // Its lexical constraint and source must still belong to this Action.
    (jointField === "dayOfWeek" && key === "dayOfWeek" ? schedule.dayOfWeek!.every(day =>
      selected.dayOfWeek && (selected.dayOfWeek.indexOf(day) >= 0 ||
        actual.cont.clinicalAdjunct?.excludedWeekdays?.some(d => d === day) &&
        actual.valence.temporal?.constraints?.some(c => c.value.dayOfWeek?.some(d => d === day) &&
          schedule.sourceRanges?.some(r => c.sourceRange.start <= r.start && r.end <= c.sourceRange.end)))) :
      timePosition !== undefined && key === "timeOfDay" ?
      selected.timeOfDay?.length === 1 && selected.timeOfDay[0] === schedule.timeOfDay![timePosition] :
      jointField === "timeOfDay" && key === "timeOfDay" ? schedule.timeOfDay!.every(t =>
      selected.timeOfDay && selected.timeOfDay.indexOf(t) >= 0) :
      key === "sourceRanges" ? schedule.sourceRanges!.every(r =>
      selected.sourceRanges?.some(source => r.start === source.start && r.end === source.end)) :
      equalStructuredValues(selected[key as keyof typeof schedule], schedule[key as keyof typeof schedule])));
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
export function clinicalDaughterDomains(context: HpsgClauseContext, starts: Daughters) {
  const { limit } = context;
  let owner: AdviceFrame | undefined, amount: HpsgSign | undefined;
  let introducedAt: number | undefined;
  const slots: Slot[] = [], interior: (Slot | undefined)[] = [], entry: (Slot | undefined)[] = [];
  if (!starts[0]?.some(({ sign }) => sign?.synsem.head.method?.sourceRange)) return;
  for (let start = 0; start < limit;) {
    const row = starts[start];
    if (!row?.length) return;
    let end = start;
    for (const { sign } of row) if (sign && sign.span.end > end) end = sign.span.end;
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
        if (cont.eventSyntax?.kind === "connector" || cont.coordinationMarker && !cont.coordinationMarker.implicit) return;
        if (sign.span.end > end || cont.guard || cont.condition || valence.prn || valence.instructionCondition ||
            valence.instructionSiteEllipsis || nonlocal?.scopeRequirements?.length ||
            valence.instructionActions?.some(frame => selectedActionOrigin(frame) !== owner) ||
            i !== start && (head.method || head.dose?.unit)) return;
      }
    }
    start = end;
  }
  if (!owner || !amount || slots.length < 2) return;
  if (introducedAt !== undefined && !bindsAmount(owner, introducedAt, amount)) return;
  const governor = owner;
  function owns(root: HpsgSign, requireTypedNominal: boolean): boolean {
    const course = root.synsem.cont.utterance;
    if (course && course.members.length !== 1) return false;
    const actual = course?.members[0].synsem ?? root.synsem;
    return slots.every(slot => slot.readings.some(r => realizes(r.synsem, actual, governor, false, requireTypedNominal)));
  }
  function completed(sign: HpsgSign): boolean {
    const slot = entry[sign.span.start];
    return !slot || slot.end !== sign.span.end || slot.readings.some(r => realizes(r.synsem, sign.synsem, governor, true, false));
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
        root = root ? rule.combine(context, root, reading) : reading;
        if (!root) return;
      }
      return root && owns(root, false) ? root : undefined;
    },
    admits(start: number, end: number): boolean {
      const low = interior[start], high = interior[end];
      return (!low || end <= low.end) && (!high || start >= high.start) &&
        (!start || low !== undefined || high !== undefined || entry[start]?.end === end);
    },
    admitsDaughters(left: HpsgSign, right: HpsgSign): boolean {
      return completed(left) && completed(right);
    },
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

interface Administration {
  postposed?: HpsgSign;
  start: number;
  end: number;
  daughters: HpsgSign[];
  owner?: AdviceFrame;
  alternateAmounts?: HpsgSign[];
  marker?: HpsgSign;
  link?: Boundary;
  time?: HpsgSign;
  programEnd?: number;
  antecedent?: Administration;
  eventGovernor?: HpsgSign;
  openSite?: boolean;
  competing?: HpsgSign[];
  prohibition?: readonly number[];
  sharedSchedule?: boolean;
  calendarList?: boolean;
  eventList?: readonly HpsgSign[];
  groupBound?: HpsgSign;
  sharedBound?: HpsgSign;
  prn?: HpsgSign;
}

type Boundary = "coordination" | "alternative" | "independent" | "sequence" | "adjacent";

/** A directional Event consumes its adjacent modifier before the
 * measured operand can close. Both projections require the very
 * same native Event constituent, including in the final conjunct. */
function modifiedTime(context: HpsgClauseContext, starts: Daughters, time: HpsgSign) {
  if (time.synsem.head.schedule?.when?.[0] !== EventTiming.Immediate) return time;
  const edge = displacedTime(starts, time.span.start);
  if (!edge) return time;
  const selected = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, edge.modifier, edge.phrase);
  return selected?.synsem.head.schedule?.when?.length ? selected : undefined;
}

/** A bare numeral can also be part of a measured Event. Ask the
 * ordinary Event construction to discharge that argument. Competing
 * head or nominal selections stay on the agenda. */
function measuredActivity(context: HpsgClauseContext, starts: Daughters, measure: HpsgSign) {
  const rule = EVENT_CONSTITUENT_PHRASE_RULE;
  const right = orderedRightOperands(rule, context);
  let result: HpsgSign | undefined;
  for (const { sign } of right(measure, starts[measure.span.end])) {
    if (sign.type !== "event-head-sign") continue;
    const head = rule.combine(context, measure, sign);
    if (!head) continue;
    for (const { sign: noun } of right(head, starts[head.span.end])) {
      if (noun.synsem.cont.eventSyntax?.kind !== "nominal") continue;
      const phrase = rule.combine(context, head, noun);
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

function selectedEventPart(starts: Daughters, time: HpsgSign): HpsgSign | undefined {
  if (!time.synsem.head.schedule?.when?.length || !selectedTimeDaughter(starts, time)) return;
  if (time.type === "event-complement-phrase") return time;
  return starts[time.span.start]?.find(d => d.sign?.type === "event-nominal-sign" &&
    d.sign.span.end === time.span.end)?.sign;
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
      const pair = left && right && EVENT_CONSTITUENT_PHRASE_RULE.combine(context, left, right);
      if (pair?.synsem.head.schedule?.when?.length === 2 && !pair.warnings?.length) return pair;
    }
  }
  if (owner.polarity || owner.modality || owner.span.end <= context.tokens[first.span.end - 1].sourceEnd ||
      !starts[first.span.end]?.some(d => d.sign?.type === "event-coordinator-sign")) return;
  const initial = selectedEventPart(starts, first);
  if (!initial) return;
  let phrase: HpsgSign = initial;
  const rule = EVENT_CONSTITUENT_PHRASE_RULE;
  while (context.tokens[phrase.span.end - 1].sourceEnd < owner.span.end) {
    const marker = starts[phrase.span.end]?.find(d => d.sign?.type === "event-coordinator-sign")?.sign;
    const link = marker?.synsem.cont.eventSyntax;
    if (!marker || link?.kind !== "connector" || link.coordination !== "conjunction") return;
    const point = starts[marker.span.end]?.find(d => d.sign?.synsem.head.schedule?.when?.length)?.sign;
    const next = point && selectedEventPart(starts, point);
    const tail = next && rule.combine(context, marker, next);
    const group: HpsgSign | undefined = tail && rule.combine(context, phrase, tail);
    if (!group?.synsem.head.schedule?.when?.length || group.warnings?.length) return;
    phrase = group;
  }
  if (context.tokens[phrase.span.end - 1].sourceEnd === owner.span.end &&
      independentlyTimedAction(context, starts, phrase.span.end)) return phrase;
}

// A coordinated Event can select its Calendar after the Action
// has selected each Time nominal. Follow those arguments in order,
// leaving production of the actual coordination to the chart.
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
  "start" | "end" | "owner" | "marker" | "link" | "time" | "openSite" | "groupBound" | "prn" | "prohibition" | "sharedSchedule" | "calendarList" | "eventList" | "eventGovernor">> & {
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
  if (!measured(owner)) {
    const link = starts[sign.span.end]?.find(d => d.sign?.type === "connector-sign" &&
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
      if (slot.span.start !== last || slot.span.end > context.limit || !owner.args.some(a =>
          a.role === AdviceArgumentRole.Time && a.span && a.span.start >= slot.sourceRange.start &&
          a.span.end <= slot.sourceRange.end)) return;
      last = slot.span.end;
    }
    // A selected Time can itself carry coordinated qualifiers. Its
    // lexical slot starts the list, the signed arguments give its extent.
    const selectedTime = last > end;
    if (owner.args.some(a => a.role === AdviceArgumentRole.Time && a.span?.end === owner.span.end))
      while (last < context.limit && context.tokens[last].sourceStart < owner.span.end) last++;
    // Leave scope open across a following instruction. Its recipient can
    // change which administration the negative Action modifies.
    if (context.tokens[last - 1].sourceEnd === owner.span.end &&
        (starts[last]?.some(d => d.sign?.synsem.valence.instructionCondition) ||
         selectedTime && (last === context.limit || starts[last]?.some(({ sign: tail }) =>
           tail?.span.end === context.limit && terminalDelimiter(tail)))))
      return { start, end: last, marker, link: marker && memberBoundary(marker), owner, daughters: [sign],
        prohibition: Array(last - start).fill(last) };
  }
  if (end <= start || context.tokens[end - 1].sourceEnd !== owner.span.end) return;
  const daughters = [sign], through: number[] = [];
  function seal() {
    while (through.length < end - start) through.push(end);
  }
  const cadence = starts[end]?.find(d => d.sign?.synsem.head.schedule?.frequency)?.sign;
  if (!cadence) return;
  daughters.push(cadence);
  end = cadence.span.end;
  seal();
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
      for (;;) {
        const link = starts[end]?.find(d => d.sign?.type === "connector-sign" && d.sign.synsem.cont.coordinationMarker)?.sign;
        const clock = link && starts[link.span.end]?.find(d => d.sign?.synsem.head.schedule?.timeOfDay?.length)?.sign;
        if (!link || !clock) break;
        daughters.push(clock);
        end = clock.span.end;
        choice = true;
      }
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
        if (sign?.type === "instruction-sign" && (incoming[at] || at === 0 &&
            (sign.prohibitedAlternative || sign.selectedScheduleDaughters?.length) ||
            // The preceding member itself supplies the left boundary
            // of an adjacent explicit negative directive.
            incoming[at] === undefined && !sign.prohibitedAlternative && inputs[inputs.length - 1]?.end === at)) {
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
function localInstruction(starts: Daughters, at: number): HpsgSign | undefined {
  const row = starts[at], sign = row?.length === 1 ? row[0].sign : undefined;
  if (sign?.type !== "instruction-sign" || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - at || sign.synsem.nonlocal?.scopeRequirements?.length) return;
  const { head, valence, cont } = sign.synsem;
  const instructions = valence.instructions, text = instructions?.[0];
  if (instructions?.length !== 1 || !text?.text || text.attachment !== "administration" ||
      text.frames?.length || !text.evidence?.length || !equalStructuredValues(head, {}) ||
      !equalStructuredValues(valence, { instructions }) || !equalStructuredValues(cont, { clauseKind: cont.clauseKind }) ||
      !equalStructuredValues(text, { text: text.text, attachment: text.attachment, evidence: text.evidence,
        frames: text.frames })) return;
  for (let i = at + 1; i < sign.span.end; i++) if (starts[i]?.length) return;
  return sign;
}

/** A marked conditional following a measured command can select its
 * own predicate before another independent command begins. The native
 * condition, its target Action and the link must all be local. Keep an
 * explicit selector (e.g. a different time or site) on the outer rule. */
function postposedModifier(context: HpsgClauseContext, starts: Daughters, at: number,
  unify: HpsgPhraseRule<HpsgClauseContext>, previous: boolean,
  predicates: (action: HpsgSign) => readonly { sign: HpsgSign }[]) {
  const edge = starts[at]?.find(d => d.sign?.synsem.cont.coordinationMarker?.implicit && terminalDelimiter(d.sign))?.sign;
  if (!edge) return;
  const choices: HpsgSign[] = [];
  for (const { sign: action } of starts[edge.span.end] ?? []) {
    if (action?.synsem.valence.instructionActions?.length !== 1) continue;
    for (const { sign: guard } of predicates(action)) {
      if (!guard?.synsem.valence.instructionCondition?.clinicalCondition) continue;
      const last = guard.span.end;
      if (!starts[last]?.some(d => d.sign && memberBoundary(d.sign) === "independent") &&
          !(previous && atClauseEnd(starts, last, context.limit))) continue;
      const scoped = unify.combine(context, action, guard);
      const signed = scoped && markedAdjunctRule().combine(context, edge, scoped);
      if (!signed) continue;
      const { cont, valence } = signed.synsem;
      const condition = cont.scopedAdministrations?.[0]?.condition;
      if (!condition?.predicateDaughter?.clinicalCondition || cont.scopedAdministrations?.length !== 1 ||
          condition.sourceStart !== context.tokens[guard.span.start].sourceStart ||
          condition.sourceEnd !== context.tokens[guard.span.end - 1].sourceEnd ||
          condition.targetStart !== context.tokens[action.span.start].sourceStart ||
          condition.targetEnd !== context.tokens[action.span.end - 1].sourceEnd ||
          signed.consumedTokenIndices.length !== signed.span.end - at ||
          signed.synsem.nonlocal?.scopeRequirements?.length || valence.prn || valence.instructionActions?.length !== 1)
        return;
      const target = cont.clinicalAdjunct?.conditionTarget;
      const bound = condition.boundWithholdingActions;
      if (target) {
        if (!cont.clinicalAdjunct?.condition || bound?.length !== 1 ||
            selectedActionOrigin(bound[0]) !== selectedActionOrigin(valence.instructionActions[0]) ||
            !equalStructuredValues(target, { sourceActionRanges: [{ start: condition.targetStart, end: condition.targetEnd }] }))
          return;
      } else if (!condition.safety || !retainedAdviceOnly(signed)) return;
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

function lexicalArguments(context: HpsgClauseContext, starts: Daughters, begin: number,
  unify?: HpsgPhraseRule<HpsgClauseContext>, inputs?: Administration[]) {
  const { limit } = context;
  const members: Administration[] = [];
  let indicated = false, independentCadence = false, bounded: boolean | undefined, calendar: boolean | undefined;
  let mixed = false, groupedCalendar = false, partition = false, sharedAmount = false;
  let openCourse: HpsgSign | undefined;
  let at = begin, marker: HpsgSign | undefined, relation: Boundary | undefined;
  let right: ReturnType<typeof orderedRightOperands<HpsgClauseContext>> | undefined;
  function predicates(action: HpsgSign) {
    return (right ??= orderedRightOperands(unify!, context))(action, starts[action.span.end]);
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
  function opensMember(start: number): boolean {
    return !!starts[start]?.some(d => d.sign?.synsem.head.method || d.sign?.synsem.head.dose?.unit);
  }
  for (;;) {
    const member: Administration = { start: at, end: at, marker, link: relation, daughters: [] };
    let dose: HpsgSign | undefined, time: HpsgSign | undefined, homograph: HpsgSign | undefined;
    let duration = false, days = false, site = false, route = false;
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
        if (actual) return;
        actual = sign;
      }
      if (unify && dose && !time && actual?.synsem.head.schedule?.when) {
        actual = modifiedTime(context, starts, actual);
        if (!actual) return;
      }
      const offset = (unify || inputs) && dose && !time && actual?.synsem.head.dose && !actual.synsem.head.dose.unit &&
        row.find(d => d.sign?.type === "event-measure-sign")?.sign;
      if (offset && unify) actual = measuredActivity(context, starts, offset) ?? actual;
      if (offset && inputs && member.owner) {
        // A second numeral can measure the selected Time. Require one
        // signed complement with the Action's own nominal argument.
        let measured: HpsgSign | undefined;
        for (const { sign } of starts[offset.span.end] ?? []) {
          if (sign?.type !== "event-complement-phrase") continue;
          const nominal = sign.synsem.cont.eventSelections?.[0]?.daughters[0]?.nominal;
          if (!nominal || !member.owner.args.some(a => a.role === AdviceArgumentRole.Time &&
              a.span?.start === context.tokens[nominal.start].sourceStart &&
              a.span.end === context.tokens[nominal.end - 1].sourceEnd)) continue;
          const phrase = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, offset, sign);
          if (phrase?.synsem.head.schedule?.offset === undefined) continue;
          if (measured) return;
          measured = phrase;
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
      if (time && dose && site && member.owner && preposedTime(at)) break;
      if (time && (dose || (inputs || time.type === "event-coordination-phrase") && site && member.owner) &&
          (actual?.synsem.head.method || actual?.synsem.head.dose?.unit)) break;
      // Once an independent Measure and Time are present a new temporal
      // dimension may scope over the entire coordination. Keep its own
      // lexical and phrasal readings on the agenda. A repeated local
      // bound (or weekday) belongs to the same slot as its predecessors.
      if (time && marker && (relation === "coordination" || relation === "alternative")) {
        // This Time may still be the local Substance. Resolve both
        // readings before admitting a common temporal modifier.
        if (actual && accompaniesTime(time, actual)) return;
        const schedule = actual?.synsem.head.schedule;
        // A right-edge Course can close a complete coordination at
        // a phase boundary. It is not a daughter of the last dose.
        if (actual && schedule?.duration && !bounded && !duration &&
            (partition || opensMember(actual.span.end) || starts[actual.span.end]?.some(({ sign }) =>
              sign?.synsem.cont.instructionRelationMarkers?.[0].kind === AdviceRelation.Then &&
              opensMember(sign.span.end)))) member.groupBound = actual;
        else if (schedule && !(priorCalendar && schedule.dayOfWeek || bounded && schedule.duration) ||
            !priorCalendar && !actual && starts[at + 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek) ||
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
      } else if (head.schedule) {
        if (!head.schedule.sourceRanges?.length ||
            event && (cont.eventSelections!.length !== 1 || event.kind !== "complement" ||
              event.daughters.length !== 1 || !activity && event.representation !== "schedule" || event.owner)) return;
        const sched = head.schedule;
        if (sched.duration !== undefined) {
          if (duration) return;
          duration = !member.groupBound;
        } else if (sched.dayOfWeek) {
          if (days) return;
          days = true;
        } else if (inputs && !activity && !sched.when && !sched.timeOfDay && (sched.period || sched.frequency)) {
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
      } else if (actual.type !== "connector-sign") {
        if (route || !head.route?.sourceRange) return;
        route = true;
      }
      const end = actual.span.end;
      if (actual.consumedTokenIndices.length !== end - at) return;
      const clocks = inputs && head.schedule?.timeOfDay && head.schedule.timeOfDay.length > 1
        ? valence.temporal?.clocks?.[0]?.arguments : undefined;
      let clock = 0;
      for (let i = at; i < end; i++) for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const s = sign.synsem;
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
        const routeNominal = inputs && i > at && sign.span.end === end && sign.type === "site-sign" &&
          s.valence.site && head.route?.sourceRange && head.route.code && member.owner &&
          member.daughters.some(d => d.synsem.head.method && d.synsem.head.route?.code === head.route!.code);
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
        if (sign !== actual && s.head.dose && !(head.schedule?.timeOfDay && member.competing &&
            member.competing.indexOf(sign) >= 0 || head.schedule?.duration && !s.head.dose.unit ||
            dose && member.owner && frequencyCount(sign, actual) ||
            head.dose?.unit && !s.head.dose.actionBinding && s.head.dose.unit === head.dose.unit &&
            sign.span.end === end && i > at)) return;
        if (sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
            s.nonlocal?.scopeRequirements?.length || s.cont.coordinationMarker || s.cont.eventSyntax?.kind === "connector" ||
            s.cont.guard || s.cont.condition || s.valence.prn && !valence.prn || s.valence.instructionCondition ||
            sign !== actual && (s.head.method || s.valence.instructionActions?.length ||
              s.head.schedule && !head.schedule && sign !== homograph && !(actual === exclusion && i > at &&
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
      const ordered = inputs && dose && time && relation !== "alternative" ? member.owner?.args : undefined;
      if (ordered && actual === time) {
        const group = calendarEvents(context, starts, actual, ordered);
        if (group) {
          member.eventList = group;
          for (let i = 0; i < group.length - 1; i++) member.daughters.push(group[i]);
          actual = group[group.length - 1];
          at = actual.span.end;
        }
      }
      if (head.schedule?.dayOfWeek && (unify || ordered || inputs && (dose && !time || time && relation === "alternative"))) {
        const complete = member.eventList || ordered && time && time.span.end + 1 === actual.span.start &&
          starts[time.span.end]?.some(d => isCalendarGovernor(d.sign?.synsem.cont.eventSyntax)) &&
          allClockArguments(time, ordered);
        let cursor = 0;
        for (;;) {
          const marker = starts[at]?.find(d => d.sign?.type === "connector-sign" &&
            d.sign.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
          if (!marker || marker.warnings?.length || starts[at]?.some(({ sign }) => sign && sign !== marker &&
              (sign.type !== "event-coordinator-sign" || sign.span.end !== marker.span.end))) break;
          const row = starts[marker.span.end], next = row?.length === 1 && row[0].sign;
          if (!next || next.type !== "schedule-sign" || next.warnings?.length ||
              !next.synsem.head.schedule?.dayOfWeek?.length || next.span.end !== marker.span.end + 1) break;
          if (marker.synsem.cont.instructionRelationMarkers?.length || next.selectedScheduleDaughters?.length ||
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
            member.calendarList = true;
            member.daughters.push(actual, marker);
            actual = next;
            at = next.span.end;
            continue;
          }
          const pending = unify.combine(context, actual, marker);
          const grouped = pending && unify.combine(context, pending, next);
          if (!grouped || !grouped.synsem.head.schedule?.dayOfWeek || grouped.synsem.cont.coordinationMarker) return;
          groupedCalendar = true;
          actual = grouped;
          at = grouped.span.end;
        }
      }
      member.daughters.push(actual);
      // A Day can borrow its measured head with or without the
      // Calendar governor. A separately authored Time remains local.
      if (!time && calendar && days && relation === "alternative" &&
          (member.daughters.length === 1 || member.daughters.length === 2 &&
            member.daughters[0].type === "connector-sign") && actual.synsem.head.schedule?.dayOfWeek) {
        // A following signed Clock belongs to the same local Day.
        // Keep both daughters before projecting the shared Amount.
        if (inputs && starts[at]?.some(({ sign }) => sign?.synsem.head.schedule?.timeOfDay?.length ||
            sign?.synsem.head.schedule?.when?.length)) continue;
        const previous = members[members.length - 1];
        // An alternative Day with no local Time shares the preceding
        // temporal predicate. Its own signed scope is a Calendar, not a
        // second independently selected Time.
        if (inputs && !previous.time!.synsem.head.schedule?.dayOfWeek) return;
        member.antecedent = previous.antecedent ?? previous;
        if (!member.antecedent.daughters.some(d => d.synsem.head.dose?.unit)) return;
        time = actual;
        if (previous.time!.synsem.head.schedule?.dayOfWeek || member.daughters.length > 1) sharedAmount = true;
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
    if (!time || !member.antecedent && !dose && !(site && member.owner)) return;
    if (homograph) {
      const a = homograph.synsem.head.schedule!, b = time.synsem.head.schedule!;
      if (!a.frequency || !b.period || a.period === b.period && a.periodUnit === b.periodUnit &&
          (!b.frequency || a.frequency === b.frequency)) return;
    }
    // Alternative times can share an amount without sharing a weekday.
    // Preserve the authored calendar on its own signed operand.
    const independentTime = inputs && relation === "alternative" && member.antecedent &&
      (time.synsem.valence.temporal?.clocks?.length || time.synsem.valence.temporal?.eventAnchors?.length) &&
      (member.antecedent.time?.synsem.valence.temporal?.clocks?.length ||
        member.antecedent.time?.synsem.valence.temporal?.eventAnchors?.length);
    // A single trailing bound or day can range over the full coordination.
    if (bounded !== undefined && duration !== bounded || calendar !== undefined && days !== calendar && !independentTime && !pairedCalendars) return;
    bounded = duration; calendar = days;
    const binding = dose?.synsem.head.dose!.actionBinding;
    if (dose && (binding ? selectedActionOrigin(binding.frame) !== member.owner : member.owner)) return;
    if (unify && !begin && !inputs && member.owner && (!relation || relation === "independent")) {
      const post = postposedModifier(context, starts, at, unify, !!relation, predicates) ?? localInstruction(starts, at);
      if (post) {
        member.postposed = post;
        at = post.span.end;
      }
    }
    member.end = at;
    member.time = time;
    members.push(member);
    inputs?.push(member);
    if (member.prn || member.daughters.some(d => d.synsem.valence.temporal?.recurrenceRanges?.length ||
        d.synsem.head.schedule?.frequency)) independentCadence = true;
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
      if (time.synsem.head.schedule?.activityTiming && starts[at]?.some(d =>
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
      if (!inputs || sign.span.end >= marker.span.end) return;
      (member.competing ??= []).push(sign);
    }
    at = marker.span.end;
  }
  if (inputs) return;
  // Each measured Action must carry its own indication. A single
  // trailing need or one crossing an explicit sequence can have wider scope.
  if (indicated && (begin || mixed || at !== limit || relation === "sequence" ||
      members.some(m => !m.prn?.synsem.valence.instructionCondition || !m.owner || m.openSite))) return;
  if (!relation) return;
  // A single measured head keeps its existing argument competition.
  if (sharedAmount && !members.some((m, i) => i && m.daughters.some(d => d.synsem.head.dose?.unit))) return;
  const elided = mixed && members.some(m => m.antecedent);
  if (elided && members.some(m => m.openSite && !m.antecedent)) return;
  const competingChoices = elided && members.some(m => m.link === "alternative" && !m.antecedent);
  const finalCourse = openCourse?.span.start === at ? openCourse : undefined;
  // A borrowed Amount and a separately measured alternative can
  // share the same choice or occupy different levels. A further
  // predicate can still change which branches a Course governs.
  if (competingChoices && (!sharedAmount || begin || !atClauseEnd(starts, at, limit) &&
      !(finalCourse && atClauseEnd(starts, finalCourse.span.end, limit)))) return;
  const openAttachments = sharedAmount || !!finalCourse;
  // Coordinating a Calendar calls for the actual governing Event on
  // each parallel list, including the ones with just one Day. A free
  // marker is still available to the agenda if the head cannot close.
  if (groupedCalendar || openAttachments && unify && !begin) for (const { daughters } of members) {
    for (let i = 1; i < daughters.length; i++) {
      const list = daughters[i], intro = daughters[i - 1];
      if (!list.synsem.head.schedule?.dayOfWeek || intro.type !== "connector-sign") continue;
      for (const { sign } of starts[intro.span.start] ?? []) {
        const syntax = sign?.synsem.cont.eventSyntax;
        if (!sign || sign.span.end !== intro.span.end || syntax?.kind !== "head" ||
            syntax.heads.length !== 1 || syntax.heads[0].argumentRelation !== AdviceRelation.On) continue;
        const marked = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, sign, list);
        if (!marked?.synsem.head.schedule?.dayOfWeek) return;
        daughters.splice(i - 1, 2, marked);
        break;
      }
      break;
    }
  }
  const phases = relation === "independent" || relation === "sequence";
  // The following measured action selects its own fronted position.
  // Close only a complete series of positive, locally measured Sites.
  const fronted = !!unify && members.some(m => m.owner && m.daughters[0] === m.time && preposedTime(m.start));
  if (fronted && (begin || mixed || !atClauseEnd(starts, at, limit) ||
      at < limit && starts[at]!.length !== 1 || members.some(m =>
        !m.owner || m.owner.modality || m.owner.polarity || m.prn || m.openSite ||
        m.link && m.link !== "adjacent" && m.link !== "independent" ||
        !m.daughters.some(d => d.synsem.head.dose?.actionBinding) ||
        !m.daughters.some(d => d.synsem.valence.site) ||
        m.daughters.some(d => d !== m.time && d.synsem.head.schedule) ||
        !m.time?.synsem.head.schedule?.when?.length))) return;
  // A marker between closed, separately measured commands only reads
  // the two facing members. No argument, modifier or choice can cross
  // it. The native rule can therefore join independent intervals in
  // source order without repeatedly materializing the whole prefix.
  const independent = !!unify && relation === "independent" && !begin && !mixed &&
    !openAttachments &&
    members.every((m, i) => m.owner && !m.owner.polarity && !m.owner.modality &&
      (!i || m.marker && m.link === "independent") && !m.prn && !m.antecedent && !m.openSite &&
      !m.groupBound && m.time && m.daughters.some(d => d.synsem.head.dose?.actionBinding) &&
      m.daughters.every(d => !d.synsem.head.schedule || d === m.time &&
        !d.synsem.head.schedule.activityTiming && !d.synsem.valence.temporal?.constraints?.length));
  if (members.some(m => m.postposed) && (!independent || !atClauseEnd(starts, at, limit))) return;
  if (!partition && ((phases || relation === "adjacent" && !unify) && at < limit && !fronted && !independent || members[members.length - 1].groupBound)) return;
  // Keep every bracketing when links vary inside one coordination.
  if (partition && members.some((m, i) => m.antecedent || m.openSite ||
      m.link === "alternative" && members[i + 1]?.link === "coordination" ||
      m.link === "coordination" && members[i + 1]?.link === "alternative")) return;
  return { members, relation, mixed, partition, openAttachments, competingChoices, fronted, independent, end: at };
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
      if (!member.time && site && head.schedule && !head.schedule.duration &&
          (head.schedule.when || head.schedule.frequency || head.schedule.timeOfDay || head.schedule.activityTiming)) {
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
function measuredArguments(context: HpsgClauseContext, starts: Daughters, begin: number, guarded = false) {
  const members: Administration[] = [];
  let method: HpsgSign | undefined, marker: HpsgSign | undefined;
  let relation: Boundary | undefined, mixed = false;
  argumentsLoop: for (let i = begin; i < context.limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, cont } = sign.synsem;
    if (head.method) {
      if (method) return;
      method = sign;
    }
    if (sign.type === "connector-sign" && (cont.coordinationMarker || cont.instructionRelationMarkers)) {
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
        (guard?.clinicalGuard || guarded && guard?.prnReading?.conditional)) break argumentsLoop;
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
      members.push({ start, end: sign.span.end, owner, marker, link, daughters: [sign] });
      method = marker = undefined;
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
function measuredSite(starts: Daughters, verb: HpsgSign, amount: HpsgSign): HpsgSign | undefined {
  const frame = verb.synsem.valence.instructionActions?.[0], binding = amount.synsem.head.dose?.actionBinding;
  const span = binding?.argument.span;
  if (!frame || !binding || binding.frame !== frame || !span) return;
  const leading = verb.span.end < amount.span.start;
  const start = leading ? verb.span.end : amount.span.end;
  let site: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.type !== "site-sign") continue;
    if (site) return;
    site = sign;
  }
  const place = site?.synsem.valence.site, range = place?.range;
  if (!site || !place?.coding || !range || place.coordination || place.restrictions?.length ||
      place.lateralComplementRequired || place.spatialRelation || site.synsem.head.schedule ||
      site.tokens[site.tokens.length - 1].sourceEnd !== range.end ||
      site.consumedTokenIndices.length !== site.span.end - start ||
      (leading ? site.span.end !== amount.span.start : verb.span.end !== amount.span.start)) return;
  const sourceStart = site.tokens[0].sourceStart;
  if (!frame.args.some(arg => arg.span && !arg.quantity && (
      arg.role === AdviceArgumentRole.Site && arg.relation === place.locativeGovernor &&
        arg.span.start >= sourceStart && arg.span.start <= range.start && arg.span.end === range.end &&
        equalStructuredValues(arg.coding, place.coding) ||
      arg.role === AdviceArgumentRole.Object && !arg.relation && unannotatedCoordinatedArgument(arg) &&
        arg.span.start === Math.min(span.start, range.start) && arg.span.end === Math.max(span.end, range.end)))) return;
  for (let i = start; i < site.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length ||
        sign.selectedScheduleDaughters || sign.span.end > site.span.end) return;
    if (sign === site || sign.type === "event-modifier-sign" ||
        i > start && sign.type === "site-sign" && sign.span.end === site.span.end) continue;
    const syntax = sign.synsem.cont.eventSyntax;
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
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>
) {
  const delimiter = starts[boundary]?.find(r => r.sign?.type === "connector-sign")?.sign;
  if (delimiter && (delimiter.span.end !== boundary + 1 || delimiter.synsem.cont.coordinationMarker &&
      !delimiter.synsem.cont.coordinationMarker.implicit)) return;
  const begin = delimiter?.span.end ?? boundary;
  const projection = measuredArguments(context, starts, begin, true);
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
    if ((last === event || last === amount) && (frame?.args.some(a => a.role === AdviceArgumentRole.Duration) ||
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
      let local = head ? adjacent.combine(context, head, first) : first;
      for (let i = 1; local && i < member.daughters.length; i++)
        local = adjacent.combine(context, local, member.daughters[i]);
      if (!local) return;
      for (const daughter of member.daughters) if (daughter.synsem.valence.site &&
          !realizes(daughter.synsem, local.synsem, member.owner, true, false)) return;
      if (target && link) {
        const tail = utterance.combine(context, link, local);
        target = tail && utterance.combine(context, target, tail);
        if (!target) return;
      } else target = local;
    }
    if (target && shared) target = utterance.combine(context, target, shared);
    if (target && target.span.start === begin && target.span.end === end &&
        target.consumedTokenIndices.length === end - begin) return target;
  }
  return { assemble, end, delimiter };
}

/** Each measured member binds its own lexical arguments. When the
 * native rules discharge every obligation directly, no other interval
 * needs publishing. Otherwise the same boundaries admit competing local
 * derivations and the selected utterance must still own every argument.
 * Implicit links are determined by the actual juxtaposition production. */
export function coordinatedDaughterDomains(context: HpsgClauseContext, starts: Daughters, unify?: HpsgPhraseRule<HpsgClauseContext>) {
  const { limit, tokens } = context;
  // The first independently measured Action need not start the clause.
  // Locate the Method by its Amount's actual frame. No prefix reading
  // is chosen here, including the preceding connector and its governor.
  let begin = 0, method = 0;
  let governor: AdviceFrame | undefined;
  search: for (let i = 0; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence } = sign.synsem;
    if (head.method && valence.instructionActions?.length === 1) {
      governor = selectedActionOrigin(valence.instructionActions[0]);
      method = i;
    }
    if (head.dose?.unit) {
      if (head.dose.actionBinding && selectedActionOrigin(head.dose.actionBinding.frame) === governor) begin = method;
      else if (!governor) begin = i;
      break search;
    }
  }
  // A marker can also begin an instruction containing the Method
  // and its Amount. Both left edges compete inside the same operand.
  let intro = begin;
  if (begin) for (let i = 0; i < begin; i++) {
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
  const lexical = lexicalArguments(context, starts, begin, unify);
  const measured = lexical ? undefined : measuredArguments(context, starts, begin);
  const closed = lexical ?? (!measured && unify ? selectedPatientArguments(context, starts, begin) : undefined);
  const projection = closed ?? measured;
  if (!projection?.relation) return;
  const { members, relation, mixed } = projection;
  if (intro < begin && closed) return;
  const partition = lexical?.partition;
  const phases = partition || relation === "independent" || relation === "sequence";
  let end = projection.end;
  // Each marker takes a complete right operand. A repeated sequence
  // of positions can make that operand a whole additive program.
  // Without alignment, preserve every bracketing of the mixed links.
  const width = closed && mixed && !partition && parallelPositions(members.length,
    i => members[i].link === "alternative", i => members[i].time!.synsem.head.schedule);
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
  let targeted = false, localEnd = end, requiredEnd = end;
  let witnessedScalarScope = false;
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
    if (sign && (sign.synsem.valence.temporal || sign.synsem.valence.prn) &&
        !(lexical?.independent && i === end && starts[i]!.length === 1 && unboundNumeral(sign, limit)))
      requiredEnd = Math.max(requiredEnd, sign.span.end);
    if (sign?.synsem.valence.temporal?.independentCadence) cadence = true;
    const schedule = sign?.synsem.head.schedule;
    if (!closed && !targeted && sign && schedule && !schedule.duration) localEnd = Math.max(localEnd, sign.span.end);
  }
  // A recurrent Event can take an independent cadence before it
  // attaches to the measured coordination. Its governor can attach
  // on either side. Keep both the whole Event and its nominal open.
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
  const attachments = lexical?.openAttachments ? new Map<number, Administration>() : undefined;
  const competing = !!closed && members.some(m => m.openSite);
  // Sharing one Amount does not open every other predicate. A measured
  // command with all its own daughters can supply a local operand. Keep
  // the final command open if a following qualifier can take wider scope.
  const terminal = !!attachments && !begin && atClauseEnd(starts, end, limit);
  function independentOperand(m: Administration): boolean {
    // With competing choices a marker can select a measured core or
    // a complete group. Preserve their native construction order.
    if (lexical?.competingChoices && m.marker) return false;
    return !m.openSite && !m.antecedent && (m !== final || terminal);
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
      attachments.set(member.time!.span.end, member);
      for (const d of member.daughters) if (d.synsem.head.dose) attachments.set(d.span.end, member);
    }
    if (member.openSite && !attachments) {
      for (let i = member.start; i < member.end; i++) cells[i] = member;
    } else if (closed && !attachments) for (const d of member.daughters) cells[d.span.start] = member;
    else for (let i = member.start; i < member.end; i++) {
      if (starts[i]?.some(({ sign }) => sign && sign.span.end > member.end)) return;
      cells[i] = member;
    }
  }
  if (intro < begin) cells[intro] = members[0];
  function fills(member: Administration, actual: HpsgSynsem): boolean {
    // A recurring daypart and its meal must select one occurrence.
    // Apply the utterance relation before the operand can distribute
    // either argument, including on the final unmarked edge.
    const events = actual.cont.eventSelections;
    if (!closed && events && sharedDaypartMeal(events)) return false;
    return member.daughters.every(d => {
      if (d.type === "connector-sign") return actual.valence.temporal?.constraints?.some(c =>
        c.sourceRange.start <= tokens[d.span.start].sourceStart && c.sourceRange.end >= tokens[d.span.end - 1].sourceEnd);
      const schedule = d.synsem.head.schedule;
      if (closed) return !schedule || realizes(d.synsem, actual, member.owner, true, true);
      const modified = d.synsem.cont.eventSelections?.[0]?.daughters[0];
      const source = modified?.immediateSource;
      if (source) return events?.some(e => e.daughters.some(t =>
        t.immediateSource?.start === source.start && t.immediateSource.end === source.end && t.nominal === modified.nominal &&
        t.relation === modified.relation && t.quantity?.minutes === 0));
      if (!schedule) return realizes(d.synsem, actual, member.owner, true, true) ||
        d === member.daughters[0] && member.alternateAmounts?.some(other =>
          realizes(other.synsem, actual, selectedActionOrigin(other.synsem.head.dose!.actionBinding!.frame), true, true));
      if (schedule.dayOfWeek) return schedule.dayOfWeek.every(day => (actual.head.schedule?.dayOfWeek?.indexOf(day) ?? -1) >= 0);
      // The selected Time can acquire further arguments. Its actual
      // source still belongs to this same measured recipient.
      // A higher attachment can consume the governor separately.
      // The same nominal must still be timed on this actual recipient.
      if (member === final && d.span.start === core && d.span.end === occurrenceEnd &&
          actual.head.schedule?.sourceRanges?.some(r => r.start <= tokens[nominal].sourceStart &&
            r.end >= tokens[d.span.end - 1].sourceEnd)) return true;
      return schedule.sourceRanges?.every(x => actual.head.schedule?.sourceRanges?.some(y =>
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
  function completed(sign: HpsgSign): boolean {
    const member = cells[sign.span.start];
    if (member && member.start === sign.span.start && member.end === sign.span.end)
      return fills(member, sign.synsem);
    const tail = !closed && tails[sign.span.start];
    if (!tail || sign.span.end !== tail.end) return true;
    const actual = sign.synsem.cont.utterance?.members[0];
    return !!actual && fills(tail, actual.synsem);
  }
  function supplies(owner: HpsgSign, start: number, stop: number): boolean {
    const member = cells[owner.span.start];
    if (!member?.owner || member.openSite || member.daughters[0] !== owner || owner.span.end >= start) return false;
    // A closed local proof already selected this exact non-adjacent
    // Amount, on this lexical Method, through its intervening argument.
    return member.daughters.some(d => {
      if (d.span.start !== start || d.span.end !== stop) return false;
      const binding = d.synsem.head.dose?.actionBinding, range = binding?.argument.span;
      return !!binding && selectedActionOrigin(binding.frame) === member.owner &&
        range?.start === tokens[start].sourceStart && range.end === tokens[stop - 1].sourceEnd;
    });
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
        if (!local || local.partition || local.members.some(m => m.antecedent || m.openSite) ||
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
        if (row && actual && local && realizes(local.synsem, actual, original.owner, true, true) &&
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
            original.sharedBound && !realizes(original.sharedBound.synsem, actual, original.owner, true, true) ||
            !original.daughters.every(d => d.synsem.valence.site || realizes(d.synsem, actual, original.owner, true, true)))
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
    const hasSite = !complete || !!signs[0].synsem.valence.site;
    const hasRoute = !complete || !!signs[0].synsem.head.route;
    // A fully lexical Amount and Clock can stand on their own.
    // With no overt Action anywhere there is no Method donor either.
    const explicit = !complete || !!signs[0].synsem.head.method;
    const owners = new Set<AdviceFrame>();
    for (let i = 0; i < signs.length; i++) {
      const sign = signs[i], { head, valence, cont } = sign.synsem, source = sources[i];
      if (sign.span.start !== source.start || sign.span.end !== source.end ||
          sign.consumedTokenIndices.length !== source.end - source.start ||
          source.openSite || source.antecedent || source.groupBound || source.sharedBound || source.prn ||
          i > 0 && (!source.marker || source.link !== "alternative" && source.link !== "coordination")) return false;
      const dose = head.dose, time = head.schedule, owner = valence.instructionActions?.[0];
      if (!dose?.unit) return false;
      if (explicit) {
        if (!owner || valence.instructionActions?.length !== 1 || owner.polarity || owner.modality ||
            !dose.actionBinding || dose.actionBinding.preparation || !source.owner ||
            selectedActionOrigin(dose.actionBinding.frame) !== source.owner ||
            selectedActionOrigin(owner) !== source.owner || owners.has(source.owner) ||
            head.method?.headClass !== "administration" || head.method.procedureHead) return false;
        owners.add(source.owner);
      } else if (owner || source.owner || head.method || dose.actionBinding || dose.clinicalQuantity ||
          head.route || valence.site || source.daughters.length !== 2) return false;
      if (!!head.route !== hasRoute ||
          !time?.timeOfDay?.length || time.timeOfDay.length !== 1 ||
          Object.keys(time).some(key => key !== "timeOfDay" && key !== "sourceRanges" && key !== "attachmentClass") ||
          !!valence.site !== hasSite || valence.site?.coordination || valence.prn || valence.instructions?.length ||
          valence.patientInstruction || valence.instructionCondition || valence.instructionWithholding?.some(h => !h.requiresNegation) ||
          cont.clauseKind !== "administration" || cont.guard || cont.condition ||
          cont.scopedAdministrations?.length || cont.clinicalAdjunct || cont.eventSelections?.length ||
          cont.instructionRelationMarkers?.length || cont.regimenAdjustment || cont.utterance ||
          sign.synsem.nonlocal?.scopeRequirements?.length) return false;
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
  function ownsClockProjection(result: HpsgSign, body: HpsgSign, modifier: HpsgSign): boolean {
    const current = result.synsem.cont.utterance, prior = body.synsem.cont.utterance;
    const clinical = modifier.synsem.cont.clinicalAdjunct, target = clinical?.conditionTarget;
    const scopes = modifier.synsem.cont.scopedAdministrations;
    const bound = scopes?.[0]?.condition.boundWithholdingActions?.[0];
    if (!current || !prior || !clinical?.condition || !bound || scopes!.length !== 1 ||
        !target || target.site || target.timeOfDay?.length !== 1 ||
        current.members.length !== members.length || current.members.length !== prior.members.length ||
        current.links.length !== prior.links.length || current.adjuncts?.length !== 1) return false;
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
      }
    }
    if (selected + retainedUnresolved !== 1) return false;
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
    const right = orderedRightOperands(unify, context);
    type Consequent = { sign: HpsgSign; open: boolean };
    const byStart = new Map<number, Consequent[]>();
    function admit(boundary: HpsgSign | undefined, pending: HpsgSign, candidates: Consequent[]): boolean {
      for (const { sign: consequent, ordinal } of right(pending, candidates)) {
        const closed = unify.combine(context, pending, consequent);
        if (!closed) continue;
        const marked = boundary ? markedAdjunctRule().combine(context, boundary, closed) : closed;
        const c = marked?.synsem.cont.clinicalAdjunct;
        if (!marked) continue;
        if (candidates[ordinal].open && !retainedAdviceOnly(marked)) return false;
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
              Object.keys(target).some(key => key !== "site" && key !== "sourceActionRanges" && key !== "timeOfDay")) ||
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
          const signed = unify.combine(context, guard, connector);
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
                  const next = unify.combine(context, current, sign);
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
      if (first.clinicalAdjunct?.conditionTarget?.site && bindings && scoped.every(sign => {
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
    const tail = utterance.combine(context, marker, last);
    if (!tail) return;
    const first = scopes[0].synsem.cont.scopedAdministrations![0].condition;
    const readings: HpsgSign[] = [];
    for (const scope of scopes) {
      const current = scope.synsem.cont.scopedAdministrations![0].condition;
      if (selectedActionOrigin(current.frames[0]) !== selectedActionOrigin(first.frames[0]) ||
          !equalStructuredValues(current.predicate, first.predicate) ||
          !equalStructuredValues(current.predicateDaughter?.clinicalCondition, first.predicateDaughter?.clinicalCondition) ||
          !equalStructuredValues(current.frames, first.frames)) return;
      const marked = utterance.combine(context, tail, scope);
      let joined = marked && utterance.combine(context, prefix, marked);
      if (joined && joined.span.end < limit) {
        const delimiter = starts[joined.span.end]?.find(d => d.sign && d.sign.span.end === limit &&
          terminalDelimiter(d.sign))?.sign;
        joined = delimiter && utterance.combine(context, joined, delimiter);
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
    if (!lexical || begin || intro || phases || mixed || competing || attachments || targeted ||
        relation !== "coordination" || !members.every(m => m.time && m.daughters.some(d =>
          d.synsem.valence.site?.coding?.code))) return;
    let at = end;
    while (at < limit && starts[at]?.length === 1) {
      const sign = starts[at]![0].sign;
      if (!sign?.synsem.head.schedule || sign.type !== "schedule-sign") break;
      at = sign.span.end;
    }
    type CalendarScope = {
      start: number; head: number; end: number; owner: AdviceFrame; recipient?: number; linked?: boolean;
    };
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
            extent = { start: at, head: delimiter.span.end, end: sign.span.end, owner: frame };
          }
        }
        for (const h of sign.synsem.valence.instructionWithholding ?? []) {
          const { target, frame } = h;
          if (!target.site || !target.dose || h.adviceOnly || h.requiresNegation || h.calendarAdviceOnly ||
              !equalStructuredValues(target, { site: target.site, dose: target.dose })) continue;
          const argument = frame.args.find(a => a.role === AdviceArgumentRole.Time && a.relation === AdviceRelation.On);
          const site = frame.args.find(a => a.role === AdviceArgumentRole.Site);
          if (!argument?.span || !site?.span || tokens[sign.span.end - 1].sourceEnd !== site.span.end ||
              frame.span?.end !== argument.span.end) continue;
          let stop = sign.span.end;
          while (stop < limit && tokens[stop].sourceEnd <= argument.span.end) stop++;
          if (tokens[stop - 1].sourceEnd !== argument.span.end ||
              !starts[stop - 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek?.length)) continue;
          const addresses = members.map(m => m.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site)
            .map(s => !!s && equalStructuredValues(s.coding, target.site!.coding));
          const recipient = addresses.indexOf(true);
          if (recipient < 0 || addresses.lastIndexOf(true) !== recipient ||
              extent && (extent.recipient !== recipient || extent.owner !== frame)) return;
          extent = { start: at, head: delimiter.span.end, end: stop, owner: frame, recipient, linked };
        }
      }
      if (!extent) break;
      spans.push(extent);
      at = extent.end;
    }
    if (!spans.length || spans[0].recipient === undefined && !spans[1]?.linked) return;
    // An additional administration, condition or temporal argument
    // observes the course and needs its own native competition.
    for (let i = at; i < limit; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence: v } = sign.synsem;
      if (head.method || head.dose || head.schedule || v.temporal || v.site || v.prn ||
          v.instructionCondition || v.instructionWithholding?.length) return;
    }
    return spans;
  }

  type Calendars = NonNullable<ReturnType<typeof selectedCalendars>>;
  let calendars: Int32Array | undefined;
  function calendarReadings(
    inventory: Daughters, scopes: Calendars, utterance: HpsgPhraseRule<HpsgClauseContext>
  ): HpsgSign[] | undefined {
    function local(start: number, stop: number) {
      const choices: HpsgSign[] = [];
      for (const { sign } of inventory[start] ?? []) if (sign && sign.span.end === stop &&
          sign.consumedTokenIndices.length === stop - start) choices.push(sign);
      return choices;
    }
    const right = orderedRightOperands(utterance, context);
    type Restriction = { sign: HpsgSign; recipients: number[] };
    const restrictions: Restriction[][] = [];
    for (let first = 0; first < scopes.length;) {
      // Then links the two Actions, not the two measured recipients.
      // Let the native sequence own both calendars before the marked
      // phrase addresses the list. A disjunctive Time remains advice.
      let last = first;
      while (scopes[last + 1]?.linked) last++;
      const group = scopes.slice(first, last + 1);
      const executable = group.filter(scope => scope.recipient !== undefined);
      const rules: Restriction[] = [];
      for (const sign of local(scopes[first].start, scopes[last].end)) {
        if (sign.type !== "utterance-adjunct-phrase") continue;
        const actions = sign.synsem.valence.instructionActions;
        if (actions?.length !== group.length || !group.every((scope, k) =>
            equalStructuredValues(scope.owner.span, actions[k].span))) return;
        const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
        if (!target) return;
        const recipients: number[] = [];
        let position = 0;
        for (const t of target.members ?? [target]) {
          if (!t.site || !t.excludedWeekdays?.length || !t.dose || !t.sourceActionRanges?.length) return;
          // Repeated exclusions can share a single target. Account for
          // each occurrence, in order, on the very same recipient.
          const recipient = executable[position]?.recipient;
          if (recipient === undefined) return;
          for (const range of t.sourceActionRanges) {
            const scope = executable[position++];
            if (scope?.recipient !== recipient || !equalStructuredValues(range, scope.owner.span)) return;
          }
          recipients.push(recipient);
        }
        if (position !== executable.length) return;
        rules.push({ sign, recipients });
      }
      if (!rules.length) return;
      restrictions.push(rules);
      first = last + 1;
    }
    const through = scopes[scopes.length - 1].end;
    const marker = starts[limit - 1]?.find(d => d.sign && terminalDelimiter(d.sign))?.sign;
    const stop = marker && through < limit ? marker.span.start : limit;
    const warnings = through < stop ? local(through, stop).filter(s =>
      (s.type === "utterance-adjunct-phrase" || s.type === "head-marker-phrase") &&
      s.synsem.valence.instructions?.length && !s.synsem.cont.clinicalAdjunct?.conditionTarget) : [];
    if (through < stop && !warnings.length) return;
    const results: HpsgSign[] = [];
    for (const body of local(begin, scopes[0].start)) {
      const course = body.synsem.cont.utterance;
      if (!course || course.members.length !== members.length ||
          course.members.some(m => m.choice || m.daughters || m.allowance) || !domain.owns(body)) return;
      let prefix = body;
      for (let j = 0; j < restrictions.length; j++) {
        const readings: HpsgSign[] = [];
        const approved = right(prefix, restrictions[j]);
        if (approved.length !== restrictions[j].length) return;
        for (const { sign: rule, ordinal } of approved) {
          const target = rule.synsem.cont.clinicalAdjunct!.conditionTarget!;
          const targets = target.members ?? [target];
          const selected = restrictions[j][ordinal].recipients, prior = prefix.synsem.cont.utterance!.members;
          if (!targets.every((t, k) => prior.every((m, i) =>
              eventCalendarTargetMatches(t, m, false, rule.synsem) === (selected[k] === i)))) return;
          const next = utterance.combine(context, prefix, rule);
          const after = next?.synsem.cont.utterance?.members;
          if (!next || !after || after.length !== prior.length || !after.every((m, i) =>
              selected.indexOf(i) !== -1 ? targets.every((t, k) => selected[k] !== i || t.excludedWeekdays!.every(day =>
                m.synsem.cont.clinicalAdjunct?.excludedWeekdays?.some(excluded => excluded === day))) :
                equalStructuredValues(m.synsem.head.schedule, prior[i].synsem.head.schedule))) return;
          readings.push(next);
        }
        const selected = uniqueIndependentMaximum(readings);
        if (!selected) return;
        prefix = selected;
      }
      for (const warning of warnings.length ? warnings : [undefined]) {
        let root = warning ? utterance.combine(context, prefix, warning) : prefix;
        if (root && marker && root.span.end === marker.span.start) root = utterance.combine(context, root, marker);
        if (!root || root.span.end !== limit || root.consumedTokenIndices.length !== limit ||
            !domain.owns(root)) return;
        results.push(root);
      }
    }
    return results.length ? results : undefined;
  }

  // A provisional set of independent operands leaves all elided
  // positions and their attachment order on the ordinary agenda.
  const admittedLocals = () => attachments || domain.provisional?.boundsOnly ? undefined : domain.provisional;
  const domain = {
    completeProduct: undefined as ((inventory: Daughters) => HpsgSign[] | undefined) | undefined,
    closedIndications: !unify && !!lexical && !!members[0].prn?.synsem.valence.instructionCondition &&
      starts.every((row, i) => !row || row.every(({ sign }) => sign && closedMeasurementDaughter(sign, !cells[i]))),
    provisional: undefined as { signs: HpsgSign[]; fixedRankProducer?: string; rankBasis?: readonly HpsgSign[]; scopeEnd?: number; scopeBodyStart?: number; independentBodyRankBasis?: readonly HpsgSign[]; scopeWitnesses?: readonly HpsgSign[]; independentReadings?: HpsgSign[]; completeScope?: (modifier: HpsgSign) => HpsgSign | undefined; localRankHeads?: ReadonlySet<HpsgSign>; boundsOnly?: boolean; supplies: typeof supplies; discard(): void } | undefined,
    complete(unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
      if (!closed || attachments && begin) return;
      let root: HpsgSign | undefined;
      function attach(left: HpsgSign, member: Administration, local: HpsgSign) {
        const pending = member.marker ? utterance.combine(context, member.marker, local) : local;
        return pending && utterance.combine(context, left, pending);
      }
      // A choice between bare Calendars is local to its measured
      // antecedent. With no outer disjunction the remaining links
      // are homogeneous. Only the continuation needs both scopes.
      // The delimiter can close the last member of a homogeneous list
      // too. Keep the individual signs until the source proof has run.
      const delimited = !mixed && !attachments && !competing && !phases && lexical && !lexical.fronted &&
        !begin && !intro && end < limit && atClauseEnd(starts, end, limit);
      const scopedList = !mixed && anatomicalSelector && !attachments && !competing &&
        lexical && !members.some(m => m.antecedent);
      const independent = lexical?.independent;
      const operands: HpsgSign[] | undefined =
        independent || attachments || competing || delimited || scopedList || mixed && !members.some(m => m.antecedent) ? [] : undefined;
      const admission = !independent && (operands || begin || end < limit) ? admitLocal : undefined;
      const commands: HpsgSign[] | undefined = !operands && lexical && !begin && end < limit &&
        starts[end]?.some(row => row.sign?.synsem.valence.instructionCondition?.clinicalCondition?.kind === "state") &&
        members.every((m, i) => !i || m.link === "coordination") ? [] : undefined;
      // Retain the actual local head before its last pair of complements.
      // A marker can select that head before the pair attaches.
      const heads: HpsgSign[] | undefined = operands && (mixed || delimited) && !partition ? [] : undefined;
      for (let i = 0; i < members.length; i++) {
        const member = members[i];
        if (attachments ? !independentOperand(member) : member.openSite) continue;
        let local: HpsgSign | undefined;
        // Across an independent delimiter, a Method immediately
        // followed by its Amount can already close the marked operand.
        // The following modifiers then attach to that actual utterance.
        // A Site intervening before the Amount still binds locally.
        const localEnd = root && lexical && relation === "independent" && member.prn?.synsem.valence.instructionCondition &&
          member.daughters[0].synsem.head.method && member.daughters[1]?.synsem.head.dose ? 2 : member.daughters.length;
        for (let d = 0; d < localEnd; d++) {
          const daughter = member.daughters[d];
          local = local ? unify.combine(context, local, daughter, admission) : daughter;
          if (!local) return;
          if (heads && d + 3 === localEnd) heads[i] = local;
        }
        if (!local) return;
        if (member.postposed) {
          const rule = member.postposed.type === "instruction-sign" ? unify : utterance;
          local = rule.combine(context, local, member.postposed);
          if (!local) return;
        }
        // Give an omitted Amount and Time their actual donor before
        // either can take part in the outer coordination.
        while (!attachments && mixed && members[i + 1]?.antecedent === member) {
          const day = members[++i];
          const tail = utterance.combine(context, day.marker!, day.daughters[0]);
          local = tail && utterance.combine(context, local, tail);
          if (!local) return;
        }
        if (operands) {
          // Reduce each homogeneous coordination before the next
          // independent or sequential marker selects its operand.
          // Only the outer relations remain on the agenda.
          if (partition && (member.link === "alternative" || member.link === "coordination")) {
            const pending = utterance.combine(context, member.marker!, local);
            local = pending && utterance.combine(context, operands.pop()!, pending);
            if (!local) return;
            if (member.groupBound) {
              local = utterance.combine(context, local, member.groupBound);
              if (!local) return;
            }
          }
          operands.push(local);
          continue;
        }
        commands?.push(local);
        if (root && members[i].end === end && end < limit && !lexical?.fronted) {
          const readings = commands && member.marker && independentWarnings(unify, utterance, commands, root, member.marker);
          // Without a complete local reading retain both attachment
          // orders: the final member or the complete prefix can select
          // the continuation on the ordinary agenda.
          const signs = readings ? commands! : [root, local];
          const scopes = !readings && selectedCalendars();
          if (scopes) {
            calendars = new Int32Array(limit);
            calendars.fill(scopes[0].start, 0, scopes[0].start);
            let scopeEnd = limit;
            for (let i = scopes.length - 1; i >= 0; i--) {
              const scope = scopes[i];
              if (!scopes[i + 1]?.linked) scopeEnd = scope.end;
              // The signed Action and its introducing marker can take
              // the next relation. An interior argument cannot project
              // alone across the end of its own selected lexical Action.
              calendars.fill(scopeEnd, scope.start, scope.head + 1);
              calendars.fill(scope.end, scope.head + 1, scope.end);
            }
            domain.completeProduct = inventory => calendarReadings(inventory, scopes, utterance);
          }
          domain.provisional = { signs, independentReadings: readings, supplies,
            discard() {
              domain.provisional = undefined;
              domain.completeProduct = undefined;
              calendars = undefined;
            } };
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
              const timed = unify.combine(context, adjunct, member.daughters[++d]);
              if (!timed) return;
              adjunct = timed;
            }
            root = utterance.combine(context, root, adjunct);
            if (!root) return;
          }
        }
      }
      if (independent && operands) {
        root = joinIndependentOperands(operands, (left, j, right) => attach(left, members[j], right));
        if (!root) return;
      } else if (operands) {
        const atEnd = atClauseEnd(starts, end, limit);
        const fixed = fixedRankDaughters(operands, atEnd);
        const complete = fixed && atEnd;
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
            if (i === operands.length - 1 && end < limit) {
              const final = starts[end]!;
              if (final.length !== 1) { joined = undefined; break; }
              const closed = utterance.combine(context, operands[i], final[0].sign!);
              tail = closed && utterance.combine(context, marker!, closed);
            } else if (head && (head.synsem.head.dose || head.synsem.valence.site) &&
                (delimited || recipients)) {
              // A marked head can take its remaining adjunct as a unit.
              // Otherwise the link selects the already supplied operand.
              const marked = utterance.combine(context, marker!, head);
              const n = daughters.length;
              const adjunct = marked && unify.combine(context, daughters[n - 2], daughters[n - 1]);
              tail = marked && adjunct && utterance.combine(context, marked, adjunct);
            } else tail = utterance.combine(context, marker!, operands[i]);
            joined = tail && utterance.combine(context, joined, tail);
          }
          if (joined && joined.consumedTokenIndices.length === limit && this.owns(joined)) return joined;
        }
        const terminal = fixed && !complete ? selectedTerminalModifiers(unify) : [];
        // A following conditional keeps its own signed predicate and
        // withholding Action. Only advance through unique attachments.
        // Do not multiply a competing modifier by its successors.
        const subsequent: HpsgSign[] = [];
        let edge = terminal.length ? terminal[0].span.end : limit;
        while (edge < limit && nextCondition(edge)) {
          if (terminal.length !== 1 || !terminal[0].synsem.cont.clinicalAdjunct?.conditionTarget?.site) {
            terminal.length = 0;
            break;
          }
          const next = selectedTerminalModifiers(unify, edge);
          if (next.length !== 1 || next[0].span.end <= edge ||
              !next[0].synsem.cont.clinicalAdjunct?.conditionTarget?.site) {
            terminal.length = 0;
            break;
          }
          subsequent.push(next[0]);
          edge = next[0].span.end;
        }
        let rankBasis: readonly HpsgSign[] | undefined;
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
              const pending = utterance.combine(context, program[boundary].marker!, fromRight ? a : b);
              return pending && utterance.combine(context, fromRight ? b : a, pending);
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
                current = current ? unify.combine(context, current, daughter) : daughter;
                if (!current) return;
              }
              if (!current) return;
              followingOperands.push(current);
            }
            if (!fixedRankDaughters(followingOperands, false, local.members)) return;
            const next = body(false, local.members, followingOperands);
            const marked = next && utterance.combine(context, marker, next);
            following = marked && utterance.combine(context, delimiter, marked);
            if (!following) return;
          }
          const evaluate = (joined: HpsgSign, modifier: HpsgSign): HpsgSign | undefined => {
            let scoped = utterance.combine(context, joined, modifier);
            const owns = (root: HpsgSign) => ownsPartition(root) ||
              ownsAdvisoryProjection(root, joined, modifier) || ownsClockProjection(root, joined, modifier);
            const partitioned = modifier.synsem.cont.clinicalAdjunct?.conditionTarget?.site;
            if (!scoped || !partitioned && !owns(scoped)) return;
            for (const scope of subsequent) {
              scoped = utterance.combine(context, scoped, scope);
              if (!scoped) return;
            }
            if (following && followingOperands) {
              const prefix = scoped.synsem.cont.utterance;
              scoped = utterance.combine(context, scoped, following);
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
              const selected = utterance.combine(context, scoped, sign);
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
            if (a && b && x && y && (retainedAdviceOnly(modifier) || x.adjuncts?.length === subsequent.length + 1 &&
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
            if (first?.conditionTarget?.site && terminal.every(modifier => {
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
            witnessedScalarScope = terminal.every(sign => {
              const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
              return target && !target.site && target.timeOfDay?.length === 1;
            });
            // Both source-closed body orders agree on independent measured
            // recipients; a later scalar observation cannot rerank choices.
            if (witnessedScalarScope && left && right) independentBodyRankBasis = [left, right];
          }
        }
        if (delimited || scopedList && !independentReadings) {
          // Without a complete witness retain the ordinary prefix and
          // final operand. The chart still compares both attachments.
          const last = operands.length - 1;
          let prefix = operands[0];
          for (let i = 1; i < last; i++) {
            const marker = members[i].marker;
            const tail = marker ? utterance.combine(context, marker, operands[i]) : operands[i];
            const joined = tail && utterance.combine(context, prefix, tail);
            if (!joined) return;
            prefix = joined;
          }
          domain.provisional = { signs: [prefix, operands[last]], supplies, discard() { domain.provisional = undefined; } };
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
            domain.provisional = { signs: operands, independentReadings, supplies,
              discard() { domain.provisional = undefined; } };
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
        domain.provisional = { signs: operands, ...(rankBasis ? { fixedRankProducer: utterance.id, rankBasis, scopeEnd: terminal[0].span.end, localRankHeads,
            // A closed selector consumes the whole witnessed body. Smaller
            // right operands remain admissible until this proof exists.
            ...((anatomicalDomain || witnessedScalarScope) ? { scopeBodyStart: begin } : {}),
            independentBodyRankBasis, scopeWitnesses: terminal, independentReadings, completeScope,
            boundsOnly: onlyBounds(rankBasis, terminal) }
          : recipients ? { fixedRankProducer: utterance.id } : {}),
          supplies, discard() { domain.provisional = undefined; witnessedScalarScope = false; } };
        return;
      }
      // An initial modifier selects the whole coordination. Its actual
      // scope and any surrounding instruction remain ordinary deductions.
      if (root && (independent || lexical?.fronted) && end < limit &&
          starts[end]?.length === 1 && atClauseEnd(starts, end, limit)) {
        const whole = utterance.combine(context, root, starts[end]![0].sign!);
        return whole && this.owns(whole) ? whole : undefined;
      }
      if ((begin || end < limit) && root) {
        domain.provisional = { signs: [root], supplies, discard() { domain.provisional = undefined; } };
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
    unrestricted: unify && ((start: number, stop: number): boolean => {
      if (stop <= begin || start >= end) return true;
      const member = cells[start];
      return !!member && (!closed || !!member.openSite) && stop < member.end;
    }),
    // A daypart governed by its own measured head stays on that
    // selected member. The complete domain can then attach a targeted
    // exception or keep an explicit PRN local to its Action.
    partition: !begin && !intro && (partition || measured && end === limit &&
      members.some(m => m.link === "sequence") || lexical && !phases &&
      (targeted || members.some(m => m.prn)) &&
      members.every(m => m.time?.synsem.head.schedule?.when?.length &&
        !m.time.synsem.cont.eventSelections?.some(e => e.daughters.some(d => d.nominal.temporalActivity))))
      ? members : undefined,
    adjacent: !!closed && !partition && relation === "adjacent",
    admits(start: number, stop: number): boolean {
      if (calendars && calendars[start] && stop > calendars[start]) return false;
      if (stop <= begin || start >= end) return true;
      if (core >= 0 && start >= core) return true;
      if (precedesTime(stop) && (start === begin || tails[start] === final)) return true;
      if (start < intro) return stop >= end;
      if (start === intro && intro < begin) return stop <= members[0].end || stop >= end || !!tails[stop];
      const member = cells[start] ?? tails[start];
      if (!member) return false;
      if (attachments && independentOperand(member)) {
        if (domain.provisional) {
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
      if (stop < member.end) return (!admittedLocals() || !!member.openSite) && !!cells[start] && cells[stop] === member;
      if (stop === member.end && !tails[start]) return !admittedLocals() || !!member.openSite;
      if (start !== member.start && !tails[start]) return false;
      if (stop > end && (targeted || anatomicalDomain || witnessedScalarScope) && start !== begin) return false;
      if (mixed && !width) return stop >= end || !!tails[stop] || cells[stop]?.link === "adjacent";
      if (tails[start]) {
        const operand = width && member.link === "alternative" ? member.programEnd! : member.end;
        return stop === operand || operand === end && stop > end;
      }
      if (start === begin) {
        if (stop >= end) return true;
        return !!tails[stop] && (width ? stop <= member.programEnd! || tails[stop]?.link === "alternative" :
          !admittedLocals() || competing);
      }
      if (width && member.link === "alternative")
        return stop >= end ? member.programEnd === end : !!tails[stop] && stop <= member.programEnd!;
      return member.end === end && stop > end;
    },
    admitsDaughters(left: HpsgSign, right: HpsgSign): boolean {
      const start = left.span.start, split = left.span.end;
      if ((!admittedLocals() || competing) && (!completed(left) || !completed(right))) return false;
      if (core >= 0 && start >= core) return true;
      if (start === begin && precedesTime(split) && right.span.end >= end) return true;
      if (start < intro) return split <= begin || split >= end;
      if (start === intro && intro < begin && split === begin) return true;
      if (start >= end) return true;
      if (split >= end) return !(targeted || anatomicalDomain || witnessedScalarScope) || start === begin;
      if ((targeted || anatomicalDomain || witnessedScalarScope) && right.span.end > end) return false;
      const tail = tails[start];
      if (admittedLocals() && mixed && (tail?.antecedent || cells[start]?.antecedent)) return false;
      if (tail) {
        if (partition && tail.programEnd && right.span.end < tail.programEnd) return false;
        if (attachments && (right.span.end <= tail.end || tail === final)) {
          // The marker can take the signed Time or its measured head
          // before a Day. A Site can also head the remaining nominal,
          // including its own preposition. Keep both scopes of a Course.
          if (split >= tail.end || (domain.provisional || terminal) && independentOperand(tail) &&
              left === tail.marker && right.span.end >= tail.end) return true;
          const edge = split === tail.start ? right.span.end : split;
          const time = tail.time!;
          if (edge === time.span.end ||
              time.synsem.head.schedule?.dayOfWeek?.length &&
                tail.daughters.some(d => d.synsem.head.dose?.actionBinding && d.span.end === edge) ||
              edge > tail.end && time.span.end === tail.end && !time.synsem.head.schedule?.dayOfWeek) return true;
          return (split === tail.start || right.span.end >= time.span.end) && tail.daughters.some(d =>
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
      if (attachments && start === begin && next && next !== final && right.span.end <= next.end)
        return right.type === "utterance-coordination-tail" &&
          (right.span.end === next.end || !!next.antecedent && right.span.end === next.time!.span.end);
      if (partition && next?.programEnd && right.span.end < next.programEnd) return false;
      if (next) return right.type === "utterance-coordination-tail" &&
        (right.span.end >= next.end || next === final && precedesTime(right.span.end) ||
          attachments?.get(right.span.end) === next) &&
        (!admittedLocals() || mixed || competing || left === admittedLocals()?.signs[0]);
      // An unmarked last dose can take a following qualifier before
      // meeting the prefix, just as an explicit tail can.
      if (admittedLocals() && relation === "adjacent" && split === final.start &&
          left === admittedLocals()?.signs[0]) return right.span.end >= end;
      if (attachments && cells[start] === final) return true;
      if (admittedLocals() && !cells[start]?.openSite) return false;
      return right.span.end <= (cells[start]?.end ?? -1);
    },
    owns(root: HpsgSign): boolean {
      if (ownsPartition(root)) return true;
      if (anatomicalDomain) return false;
      const course = root.synsem.cont.utterance;
      if (!course || course.members.length < members.length || course.links.length < members.length - 1 ||
          !begin && end === limit &&
            (course.members.length !== members.length || course.links.length !== members.length - 1)) return false;
      const offset = begin ? course.members.findIndex(m => m.sourceRange.end >= tokens[begin].sourceEnd) : 0;
      if (offset < 0 || offset + members.length > course.members.length) return false;
      if (width && !parallelMeasuredChoice(root, offset, members.length)) return false;
      return members.every((member, index) => {
        const position = index + offset;
        const selected = course.members[position];
        if (member.postposed?.type === "instruction-sign") {
          if (!equalStructuredValues(member.postposed.synsem.valence.instructions,
              selected.synsem.valence.instructions)) return false;
        } else if (member.postposed && !sameLocalCondition(member.postposed, selected.synsem)) return false;
        const first = tokens[member.start].sourceStart;
        if (selected.sourceRange.start > first || index > 0 && selected.sourceRange.start !== first ||
            selected.sourceRange.end < tokens[member.end - 1].sourceEnd ||
            closed && relation !== "adjacent" && !phases && selected.phase !== course.members[offset].phase) return false;
        if (index) {
          const link = course.links[position - 1], cont = member.marker?.synsem.cont;
          const range = cont?.coordinationMarker?.sourceRange ?? cont?.instructionRelationMarkers?.[0].sourceRange;
          if (!link || link.from !== position - 1 || link.to !== position || member.link !== "adjacent" && link.kind !== member.link ||
              !!link.implicit !== (member.link === "independent" || member.link === "adjacent") ||
              link.sourceRange.start !== (range?.start ?? tokens[member.start - 1].sourceEnd) ||
              link.sourceRange.end !== (range?.end ?? tokens[member.start].sourceStart)) return false;
        }
        if (!closed) return fills(member, selected.synsem);
        if (member.sharedBound && !realizes(member.sharedBound.synsem, selected.synsem, member.owner, true, true)) return false;
        const prior = member.antecedent;
        if (prior) {
          const previous = course.members[position - 1];
          if (!oppositeBranches(previous.choice, selected.choice) ||
              !previous.synsem.head.dose || !realizesAmount(previous.synsem.head.dose, selected.synsem.head.dose) ||
              member.time!.synsem.head.schedule?.dayOfWeek && !prior.time!.synsem.head.schedule?.dayOfWeek &&
                !realizes(prior.time!.synsem, selected.synsem, prior.owner, true, true)) return false;
          // The authored dose range is licensed on the antecedent.
          // An elided operand must retain its Method and the selected
          // Amount argument, but need not introduce a second range.
          if (attachments && !prior.daughters.every(d => d.synsem.head.dose
              ? realizesAmount(d.synsem.head.dose, selected.synsem.head.dose)
              : !d.synsem.head.method || realizes(d.synsem, selected.synsem, prior.owner, true, true))) return false;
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
        return member.daughters.every(d => realizes(d.synsem, selected.synsem, member.owner, true, true));
      });
    }
  };
  return domain;
}
