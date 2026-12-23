import { selectedActionOrigin, selectedActionDescendsFrom } from "../action-origin";
import { nativeSourceMeaning } from "./source-history";
import { dailyCountFromPositions, type NativeUnificationSource } from "./unification";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, EventTiming, type TextRange } from "../types";
import { orderedRightOperands } from "./selected-operands";
import { hasOpenInstructionRelation } from "./instruction-relations";
import { equalSynsemMeaning } from "./native-relation-admission";
import { registeredNativeDaughter } from "./daughter-relation";
import { joinIndependentOperands } from "./closed-native-product";
import { parseClockToken } from "./lexical-classes";
import { equalStructuredValues } from "../stable-structure";
import { EVENT_CONSTITUENT_PHRASE_RULE, isCalendarGovernor, openEventDisplacement, recurringMealDaypart, mealAtDaypart } from "./event-constituents";
import { completeIndication, positionAgreement, scalarEventAt, terminalDelimiter } from "./utterance";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgDoseFeature, HpsgPhraseRule, HpsgSign } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** The signed modifier and the open directional Event are one Time
 * argument. Preserve the separate Immediate reading at any other edge. */
export function displacedTime(starts: Daughters, start: number, measure?: HpsgSign) {
  const modifier = measure ?? starts[start]?.find(d => {
    const event = d.sign?.synsem.cont.eventSyntax;
    return event?.kind === "nominal" && event.nominal.event?.timing === EventTiming.Immediate;
  })?.sign;
  if (!modifier || !measure && starts[start]?.some(d => d.sign !== modifier &&
      (d.sign?.span.end !== modifier.span.end || d.sign.synsem.head.schedule?.when?.[0] !== EventTiming.Immediate))) return;
  const phrase = starts[modifier.span.end]?.find(d => {
    const event = d.sign?.synsem.cont.eventSyntax;
    return event?.kind === "phrase" && event.selection.representation === "schedule" &&
      openEventDisplacement(event.selection);
  })?.sign;
  if (phrase) return { modifier, phrase };
}

/** Only an uninterrupted sequence of signed weekday constraints can
 * fill this governor. Keep the first incomplete boundary available. */
export function governedWeekdays(starts: Daughters, at: number, end: number,
  selected?: (day: HpsgSign, link: HpsgSign | undefined) => void) {
  const governor = at < end && starts[at]?.find(e => isCalendarGovernor(e.sign?.synsem.cont.eventSyntax))?.sign;
  if (!governor) return;
  const firstDay = governor.span.end, last = selectedWeekdayEnd(starts, firstDay, end, selected);
  if (last > firstDay) return { governor, firstDay, last };
}

function selectedWeekdayEnd(starts: Daughters, firstDay: number, end: number,
  selected?: (day: HpsgSign, link: HpsgSign | undefined) => void) {
  let cursor = firstDay, last = firstDay;
  while (cursor < end) {
    const list = starts[cursor], day = list?.length === 1 && list[0].sign;
    if (!day || day.type !== "schedule-sign" || day.span.end <= cursor || day.span.end > end || day.warnings?.length ||
        day.synsem.head.schedule?.dayOfWeek?.length !== 1 ||
        day.synsem.valence.temporal?.constraints?.length !== 1) break;
    last = day.span.end;
    const link = starts[last]?.find(e => e.sign?.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
    // Adjacent signed Days can share a governor without an overt
    // coordinator. The next iteration still requires a sole Day.
    if (link && link.span.end <= last) break;
    selected?.(day, link);
    cursor = link?.span.end ?? last;
  }
  return last;
}

type GovernedDay = { day: HpsgSign; link?: HpsgSign };

function closeGovernedWeekdays(context: HpsgClauseContext, governor: HpsgSign | undefined, members: readonly GovernedDay[],
  adjacent: HpsgPhraseRule<HpsgClauseContext>, time?: HpsgSign) {
  const plan = orderedRightOperands(adjacent, context, "ordinal");
  const last = members[members.length - 1].day;
  let result = time ? plan.combine(last, time) : last;
  for (let i = members.length - 2; result && i >= 0; i--) {
    const { day, link } = members[i];
    const tail = link ? plan.combine(link, result) : result;
    result = tail && plan.combine(day, tail);
  }
  if (!governor || !result) return result;
  const closing = governor.type === "connector-sign" ? plan.combine(governor, result) :
    orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "ordinal").combine(governor, result);
  if (closing?.type === "head-marker-phrase") return closing;
}

/** Keep the two original weekday lists on either side of the open OR.
 * A subsequent connective belongs to the next head, not to the last Day. */
export function selectedWeekdayChoice(context: HpsgClauseContext, starts: Daughters,
  start: number, end: number, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const left: GovernedDay[] = [], right: GovernedDay[] = [];
  const split = selectedWeekdayEnd(starts, start, end, (day, link) => left.push({ day, link }));
  if (split === start || split >= end) return;
  const marker = starts[split]?.find(d => d.sign?.synsem.cont.coordinationMarker?.coordination === "disjunction")?.sign;
  if (!marker || marker.synsem.cont.coordinationMarker?.implicit || marker.span.end >= end) return;
  selectedWeekdayEnd(starts, marker.span.end, end, (day, link) => right.push({ day, link }));
  if (!right.length) return;
  const a = closeGovernedWeekdays(context, undefined, left, adjacent);
  const b = closeGovernedWeekdays(context, undefined, right, adjacent);
  const marked = b && registeredNativeDaughter(adjacent, context, marker, b);
  return a && marked && registeredNativeDaughter(adjacent, context, a, marked);
}

/** A calendar receiver consumes the same selected weekday evidence,
 * whether the signed Daypart precedes or follows that list. */
export function governedWeekdayOperand(context: HpsgClauseContext, starts: Daughters,
  at: number, end: number, adjacent: HpsgPhraseRule<HpsgClauseContext>, selectedSlot = false) {
  const members: GovernedDay[] = [];
  const select = (day: HpsgSign, link: HpsgSign | undefined) => { members.push({ day, link }); };
  const days = governedWeekdays(starts, at, end, select);
  // A detached original schedule daughter can select the Days directly,
  // without an overt governor. All other callers still require its head.
  const last = days?.last ?? (selectedSlot ? selectedWeekdayEnd(starts, at, end, select) : undefined);
  if (last !== end || !members.length) return;
  return closeGovernedWeekdays(context, days?.governor, members, adjacent);
}

/** A recognized signed Calendar with no administration source is a
 * complete warning. Reuse the original Day attachment, not the unmatched
 * standalone Calendar that would issue reminders on the prohibited days. */
export function standaloneWithholdingCalendar(context: HpsgClauseContext, starts: Daughters, start: number, end: number,
  adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  let result: HpsgSign | undefined;
  for (const { sign: opening } of starts[start] ?? []) {
    const held = opening?.synsem.valence.instructionWithholding, actions = opening?.synsem.valence.instructionActions;
    if (!opening || opening.type !== "instruction-sign" || opening.span.end >= end ||
        held?.length !== 1 || actions?.length !== 1) continue;
    const original = actions[0], hold = held[0];
    if (original.modality || hold.requiresNegation || hold.adviceOnly ||
        Object.keys(hold.target).length ||
        !selectedActionDescendsFrom(hold.frame, original) || !original.args.length) continue;
    const first = original.args[0], relation = first.relation;
    const directional = hold.calendarAdviceOnly;
    if (original.args.some(arg => arg.role !== AdviceArgumentRole.Time ||
        !arg.span || (directional ? arg.relation !== relation :
          arg.relation !== AdviceRelation.On && arg.relation !== AdviceRelation.In))) continue;
    let governor: HpsgSign | undefined;
    if (directional) {
      for (const { sign } of starts[opening.span.end] ?? []) {
        const marks = sign?.synsem.cont.instructionRelationMarkers;
        if (sign?.type !== "connector-sign" || marks?.length !== 1 || marks[0].kind !== relation ||
            marks[0].sourceRange.end > first.span!.start) continue;
        if (governor) { governor = undefined; break; }
        governor = sign;
      }
      if (!governor) continue;
    }
    const dates = governedWeekdayOperand(context, starts,
      governor ? governor.span.end : opening.span.end, end, adjacent, true);
    const days = dates?.synsem.head.schedule?.dayOfWeek;
    if (!dates || !days?.length || directional && days.length < 2) continue;
    const calendar = governor ? registeredNativeDaughter(adjacent, context, governor, dates) : dates;
    const proof = calendar && registeredNativeDaughter(adjacent, context, opening, calendar);
    const actual = proof?.synsem.valence.instructionActions?.[0];
    const scope = proof?.synsem.cont.clinicalAdjunct?.conditionTarget;
    if (!proof || proof.span.end !== end || proof.consumedTokenIndices.length !== end - start ||
        !actual || proof.synsem.valence.instructionActions?.length !== 1 ||
        !selectedActionDescendsFrom(actual, original) || actual.polarity !== original.polarity ||
        proof.synsem.head.dose || proof.synsem.head.schedule || proof.synsem.head.method ||
        hasOpenInstructionRelation(proof.synsem) || (directional ? !!scope || !proof.synsem.valence.instructionWithholding?.[0]?.calendarAdviceOnly ||
          actual.args.length !== original.args.length || actual.args.some((arg, i) => arg !== original.args[i]) :
          !scope || !equalStructuredValues(scope.excludedWeekdays, days) ||
          scope.sourceActionRanges?.length !== 1 || !equalStructuredValues(scope.sourceActionRanges[0], actual.span))) continue;
    if (result && !equalSynsemMeaning(result.synsem, proof.synsem)) return;
    if (!result || result.score < proof.score) result = proof;
  }
  return result;
}

export function governedWeekdayTimeOperand(context: HpsgClauseContext, starts: Daughters,
  at: number, limit: number, selected: TextRange, when: string | undefined, adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const members: GovernedDay[] = [];
  const days = governedWeekdays(starts, at, limit, (day, link) => members.push({ day, link }));
  if (!days || !members.length || days.last >= limit ||
      context.tokens[days.firstDay].sourceStart !== selected.start) return;
  const position = positionTimeAt(starts, days.last);
  if (!position?.when || position.when !== when) return;
  const time = position.time;
  if (time.span.end > limit || time.tokens[time.tokens.length - 1].sourceEnd !== selected.end) return;
  return closeGovernedWeekdays(context, days.governor, members, adjacent, time);
}

function measuredEntrance(starts: Daughters, members = false) {
  const head = starts[0]?.length === 1 ? starts[0][0].sign : undefined;
  if (!head || head.type !== "method-sign" || head.synsem.head.method?.headClass !== "administration" ||
      head.synsem.head.method.doseReference || head.synsem.head.method.procedureHead ||
      head.synsem.valence.instructionActions?.length !== 1) return;
  const action = head.synsem.valence.instructionActions[0];
  // Ask for the sole measured argument, not a sole lexical reading.
  // A modifier entirely inside the Amount may still project by the
  // ordinary rules. All readings remain in the first member.
  let entrance = starts[head.span.end], extended = false;
  if (members && entrance && !entrance.some(e => e.sign?.type === "dose-sign")) {
    // A local measure connector can intervene between Method and Amount.
    const link = entrance.find(e => e.sign?.type === "connector-sign")?.sign;
    if (!link || link.synsem.cont.coordinationMarker || link.synsem.cont.instructionRelationMarkers ||
        link.warnings?.length || link.synsem.nonlocal?.scopeRequirements?.length) return;
    entrance = starts[link.span.end];
    extended = true;
  }
  if (!entrance) return;
  let amount: HpsgSign | undefined;
  for (const { sign } of entrance) {
    if (!sign || sign.type !== "dose-sign") continue;
    const binding = sign.synsem.head.dose?.actionBinding;
    if (members && binding && selectedActionOrigin(binding.frame) !== selectedActionOrigin(action)) {
      extended = true;
      continue;
    }
    if (amount) return;
    amount = sign;
  }
  const dose = amount?.synsem.head.dose;
  if (!amount || amount.type !== "dose-sign" || action.polarity || action.modality || !dose?.unit ||
      dose.value === undefined || dose.range || dose.comparator || dose.defaulted ||
      !dose.actionBinding || dose.actionBinding.preparation ||
      selectedActionOrigin(dose.actionBinding.frame) !== selectedActionOrigin(action)) return;
  return { head, action, entrance, amount, dose, extended };
}

/** A single selected On argument can contain more than one adjacent Day.
 * Keep the verb's original compound argument; give its completed Calendar
 * to the same measured head, not to the noun inside its Amount. An overt
 * conjunction may then join another independently measured Calendar. */
export function listedWeekdayAdministrations(context: HpsgClauseContext, starts: Daughters,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const selected = measuredEntrance(starts);
  if (!selected || selected.entrance.length !== 1 || selected.head.warnings?.length ||
      selected.action.predicate.semanticClass !== "administration") return;
  const { amount, head, action, dose } = selected;
  if (dose.occurrenceMaximum || dose.clinicalQuantity || dose.allocation || dose.unresolvedAmount) return;
  const at = amount.span.end, row = starts[at], members: GovernedDay[] = [];
  const gov = row?.find(e => isCalendarGovernor(e.sign?.synsem.cont.eventSyntax))?.sign;
  // An Action can select a bare calendar or its own locative introducer;
  // the latter is licensed by its scoped In arguments, not by spelling.
  const locative = !gov && row?.length === 1 && row[0].sign?.type === "connector-sign" &&
    !row[0].sign.synsem.cont.coordinationMarker && !row[0].sign.synsem.cont.instructionRelationMarkers &&
    action.args.some(a => a.role === AdviceArgumentRole.Time && a.relation === AdviceRelation.In) ? row[0].sign : undefined;
  const governor = gov ?? locative;
  // Read the registered governor itself. Its presence no longer implies
  // On: a locative In can select exactly the same original Day daughters.
  const syntax = gov?.synsem.cont.eventSyntax;
  const relation = syntax?.kind === "head" ? syntax.heads[0].argumentRelation :
    locative ? AdviceRelation.In : AdviceRelation.On;
  selectedWeekdayEnd(starts, governor?.span.end ?? at, context.limit, (day, link) => members.push({ day, link }));
  if (members.length < 2 || !members.some((m, i) => !m.link && i + 1 < members.length)) return;
  // All of the head's obligations must be the physical Amount and its own
  // On arguments. Each consumes whole registered Day daughters in order.
  let d = 0, compound = false;
  for (const arg of action.args) {
    if (arg === dose.actionBinding!.argument) continue;
    const day = members[d]?.day;
    if (arg.role !== AdviceArgumentRole.Time || arg.relation !== relation || !arg.span || !day ||
        arg.conceptId || arg.quantity || arg.span.start !== day.tokens[0].sourceStart) return;
    const begin = d;
    while (d < members.length && members[d].day.tokens[0].sourceStart < arg.span.end) d++;
    const last = members[d - 1]?.day;
    if (!last || last.tokens[last.tokens.length - 1].sourceEnd !== arg.span.end) return;
    if (d - begin > 1) compound = true;
  }
  if (!compound || d !== members.length) return;
  const join = orderedRightOperands(adjacent, context, "port").combine;
  const group = orderedRightOperands(utterance, context, "port").combine;
  const calendar = closeGovernedWeekdays(context, governor, members, adjacent);
  if (!calendar) return;
  const core = join(head, amount);
  let root: HpsgSign | undefined = core && join(core, calendar);
  if (!root || root.synsem.head.dose?.actionBinding?.argument !== dose.actionBinding!.argument) return;
  while (root.span.end < context.limit) {
    const at: number = root.span.end;
    const finish = starts[at]?.find(e => e.sign?.type === "connector-sign" && e.sign.span.end === context.limit && terminalDelimiter(e.sign))?.sign;
    if (finish) return group(root, finish);
    const marker: HpsgSign | undefined = starts[at]?.find(e => e.sign?.type === "connector-sign" &&
      e.sign.synsem.cont.coordinationMarker?.coordination === "conjunction")?.sign;
    if (!marker || marker.warnings?.length || marker.synsem.cont.coordinationMarker?.implicit) return;
    const row: Daughters[number] = starts[marker.span.end];
    const peer: HpsgSign | undefined = row?.length === 1 ? row[0].sign : undefined;
    const value = peer?.synsem.head.dose;
    if (!peer || peer.type !== "dose-sign" || peer.warnings?.length || !value?.unit || value.value === undefined ||
        value.unit !== dose.unit || value.defaulted || value.range || value.comparator || value.actionBinding ||
        value.occurrenceMaximum || value.clinicalQuantity || value.allocation || value.unresolvedAmount) return;
    const next: GovernedDay[] = [];
    const period = governedWeekdays(starts, peer.span.end, context.limit, (day, link) => next.push({ day, link }));
    if (!period) return;
    const when = closeGovernedWeekdays(context, period.governor, next, adjacent);
    const member: HpsgSign | undefined = when && join(peer, when);
    const tail: HpsgSign | undefined = member && group(marker, member);
    const result: HpsgSign | undefined = tail && group(root, tail);
    if (!result?.synsem.cont.utterance || result.warnings?.length || result.span.end !== period.last ||
        result.synsem.cont.utterance.members[result.synsem.cont.utterance.members.length - 1].synsem.head.dose?.value !== value.value) return;
    root = result;
  }
  return root.warnings?.length ? undefined : root;
}

/** Each measured member supplies an entrance for its own arguments. A
 * projection may grow from the Method or a marker, but an interior
 * constituent cannot consume part of the next independent Amount.
 * Keep all competing readings inside a slot and leave coupled tails open. */
function measuredPositionDomains(context: HpsgClauseContext, starts: Daughters, first: HpsgSign, dose: HpsgDoseFeature) {
  const { tokens, limit } = context;
  type Marker = { start: number; source: TextRange };
  type Position = Marker & { aliases?: Marker[]; implicit?: boolean; independent: boolean; method?: HpsgSign; amount: HpsgSign };
  let positions: Position[] | undefined;
  // A proper subconstituent of a signed Amount can have its own
  // quantity reading. Keep that reading inside the Amount. It does
  // not by itself introduce another measured administration.
  function insideAmount(sign: HpsgSign, amount: HpsgSign): boolean {
    const part = sign.synsem.head.dose;
    return sign.type === "dose-sign" && sign.span.start > amount.span.start &&
      sign.span.end <= amount.span.end && !!part && part.unit === dose.unit && !part.actionBinding &&
      !sign.synsem.valence.instructionActions?.length && !sign.warnings?.length;
  }
  // Alternative markers can nominate the same position. Inspect its
  // actual lexical row once, including absence and competing Amounts.
  type PositionRow = { method?: HpsgSign; amount?: HpsgSign; ambiguous?: boolean; connector?: boolean; timed?: boolean };
  const rows: PositionRow[] = [];
  function rowAt(start: number): PositionRow {
    if (rows[start]) return rows[start];
    const row: PositionRow = {};
    for (const { sign } of starts[start] ?? []) {
      if (!sign) continue;
      if (sign.type === "method-sign") row.method ??= sign;
      if (sign.type === "connector-sign") row.connector = true;
      if (sign.type === "dose-sign") {
        if (row.amount) row.ambiguous = true;
        else row.amount = sign;
      }
      if (sign.synsem.cont.eventSelections?.length || sign.synsem.head.schedule ||
          isCalendarGovernor(sign.synsem.cont.eventSyntax)) row.timed = true;
    }
    return rows[start] = row;
  }
  for (let i = first.span.end; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const marker = sign.synsem.cont.coordinationMarker;
    const boundary = !marker && sign.type === "connector-sign" ? sign.synsem.cont.instructionRelationMarkers?.[0] : undefined;
    // A second measured argument can select its own overt Method.
    // Unmarked coordination needs its own Time. Keep the gap as evidence.
    const bare = sign.type === "dose-sign" || sign.type === "method-sign";
    if (bare) {
      if (insideAmount(sign, positions ? positions[positions.length - 1].amount : first)) continue;
      if (i === first.span.end || sign.type === "dose-sign" && sign.synsem.head.dose?.unit !== dose.unit ||
          positions && positions[positions.length - 1].amount.span.start >= i ||
          rowAt(i - 1).connector) continue;
    } else if (marker?.coordination !== "conjunction" && !boundary?.implicit) continue;
    const start = bare ? i : sign.span.end;
    const method = rowAt(start).method;
    const action = method?.synsem.valence.instructionActions?.[0];
    if (method && (!action || method.synsem.valence.instructionActions?.length !== 1 ||
        method.synsem.head.method?.headClass !== "administration" || method.synsem.head.method.procedureHead ||
        method.synsem.head.method.doseReference || action.polarity || action.modality || method.warnings?.length)) continue;
    const { amount, ambiguous } = rowAt(method?.span.end ?? start);
    if (!amount) continue;
    const other = amount.synsem.head.dose;
    if (ambiguous || !other || other.unit !== dose.unit || other.value === undefined ||
        (action ? !other.actionBinding || other.actionBinding.preparation ||
          selectedActionOrigin(other.actionBinding.frame) !== selectedActionOrigin(action) : !!other.actionBinding) ||
        other.defaulted || other.range || other.comparator || other.occurrenceMaximum || other.unresolvedAmount ||
        other.clinicalQuantity || other.allocation || amount.warnings?.length) return;
    if (bare && !rowAt(amount.span.end).timed) continue;
    const source = bare ? { start: tokens[i - 1].sourceEnd, end: tokens[i].sourceStart } :
      (boundary ?? marker)?.sourceRange;
    if (!source || sign.warnings?.length) return;
    const prior = positions?.[positions.length - 1];
    if (prior && prior.amount.span.end > i) {
      // Overlapping overt conjuncts may select the very same entrance.
      // Preserve every actual marker boundary, including a shorter
      // alternate, but count its Method and Amount only once.
      if (bare || boundary || marker?.implicit || prior.implicit || prior.independent || prior.start === i ||
          amount !== prior.amount || method !== prior.method || source.end !== prior.source.end) return;
      (prior.aliases ??= []).push({ start: i, source });
      continue;
    }
    (positions ??= []).push({ start: i, source, implicit: bare || !!boundary || marker?.implicit, independent: !!boundary, method, amount });
  }
  if (!positions || dose.clinicalQuantity || dose.occurrenceMaximum || dose.allocation || dose.unresolvedAmount) return;
  // ends bounds rightward growth. startsAt is its converse. The Method
  // can take an entire local position without taking its partial Time.
  const displaced: HpsgSign[] = [];
  const members = positions, ends = new Int32Array(limit), startsAt = new Int32Array(limit);
  const markedEnd = new Int32Array(limit);
  for (const { start, amount, method } of members)
    if (start < (method ?? amount).span.start) markedEnd[start] = amount.span.end;
  for (let i = 0; i <= members.length; i++) {
    const marker = i ? members[i - 1].start : 0;
    const amount = i ? members[i - 1].amount : first;
    const end = members[i]?.start ?? limit;
    // Method/marker + Amount is the shared entrance. Aliases and
    // nested readings up to its right edge participate as usual.
    ends.fill(amount.span.end, marker + 1, amount.span.end);
    const aliases = i ? members[i - 1].aliases : undefined;
    if (aliases) for (const alias of aliases) {
      ends[alias.start] = 0;
      markedEnd[alias.start] = amount.span.end;
    }
    startsAt.fill(amount.span.start, amount.span.start + 1, amount.span.end);
    ends.fill(end, amount.span.end, end);
    let at = amount.span.end, clock = false, displacedEnd = 0;
    while (at < end) {
      let extent = at;
      for (const { sign } of starts[at] ?? []) {
        // An instruction can own an Event of its own. It does not
        // extend the immediately preceding dose's Time argument.
        if (!sign || sign.span.end > end || sign.synsem.valence.instructionActions?.length) continue;
        if (sign.synsem.valence.temporal?.clocks?.length) clock = true;
        else if (!sign.synsem.cont.eventSelections?.length && !sign.synsem.head.schedule?.when?.length) continue;
        extent = Math.max(extent, sign.span.end);
      }
      if (extent <= at) break;
      // The stand-alone Immediate schedule is also the lexical
      // modifier of a following directional Event. Keep both inside
      // this member until its selected Time closes.
      const time = at === amount.span.end && !clock && displacedTime(starts, at);
      if (time && time.modifier.span.end === extent && time.phrase.span.end <= end) {
        displaced[at] = time.modifier;
        displacedEnd = extent = time.phrase.span.end;
      }
      // The daypart and its selected meal make a single Time argument.
      // Keep their constituent rule available inside the interval.
      if (extent < end && dose.actionBinding!.frame.span.end <= tokens[end - 1].sourceEnd) {
        // All eligible dayparts with the same end demand the same
        // meal relation. Keep the last matching extent in lexical order.
        let examined = -1;
        for (const entry of starts[at] ?? []) {
          const event = entry.sign?.synsem.cont.eventSelections?.[0];
          if (!event || event.end !== extent || examined === extent || !recurringMealDaypart(event)) continue;
          examined = extent;
          for (const next of starts[examined] ?? []) {
            const meal = next.sign?.synsem.cont.eventSelections?.[0];
            if (meal && meal.end <= end && mealAtDaypart(meal, examined)) extent = meal.end;
          }
        }
      }
      // A following coordinator can extend the nominal, Event or
      // Clock itself. It must be resolved inside the member first.
      if (extent < end && starts[extent]?.some(e => e.sign?.synsem.cont.coordinationMarker &&
          !e.sign.synsem.cont.coordinationMarker.implicit)) break;
      // Overlapping daughters (including opaque instruction alternatives)
      // couple the slots they touch. Leave that suffix fully open.
      let crossing = false;
      for (let j = at; j < extent; j++) for (const entry of starts[j] ?? [])
        if (entry.sign && entry.sign.span.end > extent && entry.sign.span.end <= end) crossing = true;
      if (crossing) break;
      if (!clock) startsAt.fill(at, at + 1, extent);
      ends.fill(extent, at, extent);
      at = extent;
    }
    // Clocks may qualify an earlier Event. An indication, common
    // duration or calendar can still select the entire coordination.
    if (marker && !clock && at > amount.span.end) startsAt.fill(marker, marker + 1, at);
    if (displacedEnd) startsAt.fill(amount.span.end, amount.span.end + 1, displacedEnd);
    // The complete calendar reference is a signed schedule daughter.
    // Its determiner or nominal alone cannot close the outer position.
    const reference = at < end && starts[at]?.find(e =>
      e.sign?.type === "schedule-sign" && e.sign.synsem.head.schedule?.timingReference &&
      e.sign.span.end <= end && !e.sign.warnings?.length)?.sign;
    if (reference) {
      startsAt.fill(at, at + 1, reference.span.end);
      ends.fill(reference.span.end, at, reference.span.end);
    }
    const days = governedWeekdays(starts, at, end);
    if (days) {
      const { firstDay, last } = days;
      ends.fill(last, at, last);
      for (let j = firstDay + 1; j < last; j++) ends[j] = j + 1;
      startsAt.fill(at, at + 1, last);
    }
  }
  // A lexical reading crossing a proposed boundary is a competing
  // consumer. Do not split it or commit to the new partition.
  let position = 0, withholding = false, guard = false, clauseStart = limit, clauseEnd = 0;
  const tail = members[members.length - 1].amount.span.end;
  const lastAmountEnd = tokens[tail - 1].sourceEnd;
  for (let i = 1; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const v = sign.synsem.valence;
    // A later Action may supply advice. Keep any earlier Action or
    // one with a competing measured argument in the open chart.
    if (sign !== members[position]?.method && (sign.synsem.head.method || v.instructionActions?.length)) {
      if (i < tail || !v.instructionActions?.length || v.instructionAmounts?.length ||
          v.instructionActions.some(a => a.span.start < lastAmountEnd ||
            a.args.some(arg => arg.span && arg.span.start < lastAmountEnd ||
              arg.quantity && !(arg.role === AdviceArgumentRole.Duration && arg.span &&
                arg.span.start >= a.span.start && arg.span.end <= a.span.end &&
                a.predicate.semanticClass === "withhold-administration")))) return;
    }
    const holds = v.instructionWithholding?.some(w => !w.requiresNegation && !w.adviceOnly);
    if (i >= tail && (v.instructionCondition || holds)) {
      withholding ||= !!holds;
      guard ||= !!v.instructionCondition;
      clauseStart = Math.min(i, clauseStart);
      clauseEnd = Math.max(sign.span.end, clauseEnd);
    }
    if (ends[i] && sign.span.end > ends[i]) {
      // A compositional Substance can borrow the following conjunct's
      // quantity in a longer lexical reading. The actual marker and that
      // Amount must both survive on the result. A registered whole stays open.
      const syntax = sign.synsem.cont.eventSyntax;
      const n = syntax?.kind === "nominal" ? syntax.nominal :
        syntax?.kind === "phrase" && syntax.selection.daughters.length === 1 ? syntax.selection.daughters[0].nominal : undefined;
      const arg = n?.argument, next = members[position];
      if (!next || !n || n.kind !== "substance" || n.specificity >= 4 ||
          !arg?.quantity || arg.quantity.unit !== dose.unit || arg.quantity.value !== next.amount.synsem.head.dose!.value ||
          n.start >= next.start || n.end < next.amount.span.end ||
          dose.actionBinding!.frame.span.end > tokens[next.start].sourceStart) return;
    }
    if (sign.type === "dose-sign" && sign.synsem.head.dose?.unit && sign.span.start !== first.span.start &&
        !insideAmount(sign, position ? members[position - 1].amount : first) &&
        members[position++]?.amount !== sign) return;
  }
  // A guard and its withholding Action form a scope argument.
  // Finish it before attaching it to an interior Time, while allowing
  // each measured recipient to compete for the complete argument.
  withholding &&= guard;
  if (withholding) {
    if (clauseStart > tail && starts[clauseStart - 1]?.some(e => e.sign?.type === "connector-sign" &&
        e.sign.span.end === clauseStart)) clauseStart--;
    for (let i = tail; i < clauseStart; i++)
      if (!ends[i] || ends[i] > clauseStart) ends[i] = clauseStart;
    startsAt.fill(clauseStart, clauseStart + 1, clauseEnd);
  }
  const admitsPositionDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean => {
      const leftSign = "synsem" in left ? left : left.nativeSign;
      const rightMeaning = nativeSourceMeaning(right);
      const rightSemantic = "producing" in rightMeaning ? undefined : rightMeaning;
      const modifier = displaced[left.span.start];
      if (modifier?.span.end === left.span.end) {
        const next = rightSemantic?.cont.eventSyntax;
        return leftSign === modifier && next?.kind === "phrase" && openEventDisplacement(next.selection);
      }
      if (left.span.start !== 0) return true;
      const split = right.span.start;
      if (split >= tail) {
        if (withholding && right.type === "conditional-instruction-phrase" &&
            starts[split]?.some(e => e.sign?.type === "connector-sign")) {
          const a = rightSemantic?.valence.instructionConditionAntecedents?.[0];
          if (a && Math.min(a.sourceStart, a.targetStart) >= tokens[split].sourceEnd) return false;
        }
        return true;
      }
      if (rightSemantic?.cont.utterance?.pending) return true;
      return !markedEnd[split] || right.span.end < markedEnd[split];

  };
  return {
    admits(start: number, end: number) {
      return (!ends[start] || end <= ends[start]) && (!startsAt[end] || start >= startsAt[end]);
    },
    // A marker followed by the new Amount must still be open for
    // coordination. A marker preceding both parts of the condition
    // belongs to the marked adjunct, outside the predicate.
    admitsDaughters: Object.assign(admitsPositionDaughters, { native: admitsPositionDaughters }),
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      if (!u || u.pending) return false;
      // Timing fusion preserves the actual occurrences and their markers.
      const fused = u.members.length === 1 ? u.members[0] : undefined;
      const rows = fused?.daughters ?? u.members, links = fused?.daughterLinks ?? u.links;
      if (rows.length !== members.length + 1 || links.length !== members.length) return false;
      const binding = rows[0].synsem.head.dose?.actionBinding;
      if (!binding) return false;
      let guardEnds: Set<number> | undefined;
      for (let i = 0; i < rows.length; i++) {
        const member = rows[i], amount = i ? members[i - 1].amount : first;
        const selected = member.synsem.head.dose, ranges = member.synsem.valence.temporal?.doseRanges;
        if (member.choice || member.allowance || member.daughters || member.authored === false ||
            !selected || selected.unit !== dose.unit || selected.value !== amount.synsem.head.dose!.value ||
            ranges?.length !== 1 || ranges[0].start !== tokens[amount.span.start].sourceStart ||
            ranges[0].end !== tokens[amount.span.end - 1].sourceEnd || member.sourceRange.start > ranges[0].start ||
            member.sourceRange.end < ranges[0].end) return false;
        const expected = amount.synsem.head.dose!.actionBinding;
        if (expected && (selected.actionBinding?.argument !== expected.argument ||
            selectedActionOrigin(selected.actionBinding.frame) !== selectedActionOrigin(expected.frame))) return false;
        const modifier = displaced[amount.span.end];
        if (modifier && !member.synsem.cont.eventSelections?.some(e => e.daughters.some(d =>
            d.quantity?.minutes === 0 && d.immediateSource?.start === tokens[modifier.span.start].sourceStart &&
            d.immediateSource.end === tokens[modifier.span.end - 1].sourceEnd))) return false;
        for (const event of member.synsem.cont.eventSelections ?? [])
          if (event.source.start < ranges[0].end || event.source.end > member.sourceRange.end &&
              !(event.representation === "instruction" && event.owner?.force === AdviceForce.Warning &&
                event.owner.span.start >= lastAmountEnd && event.source.end <= event.owner.span.end)) return false;
        if (i) {
          const marker = members[i - 1];
          const link = links[i - 1], source = marker.source;
          if (link.kind !== (marker.independent ? "independent" : "coordination") ||
              !!link.phaseBoundary !== marker.independent || link.condition || link.implicit !== marker.implicit ||
              link.from !== i - 1 || link.to !== i ||
              link.sourceRange.start !== source.start && !marker.aliases?.some(a => a.source.start === link.sourceRange.start) ||
              link.sourceRange.end !== source.end || member.sourceRange.start < source.end) return false;
          // A common warning must be shared by identity. A remote
          // hold must select this Action, with condition and target
          // after the final Amount, even if another row voices it.
          const prior = rows[i - 1];
          if (prior.sourceRange.end > link.sourceRange.start && !prior.synsem.valence.instructionActions?.some(a =>
              a.force === AdviceForce.Warning && a.span.start >= lastAmountEnd &&
              a.span.end === prior.sourceRange.end && (member.synsem.valence.instructionActions?.indexOf(a) ?? -1) >= 0)) {
            const owner = prior.synsem.head.dose?.actionBinding ?? binding;
            if (!withholding || !prior.synsem.valence.instructionWithholding?.some(({ frame }) =>
                selectedActionOrigin(frame) === selectedActionOrigin(owner.frame))) return false;
            // One selected predicate can license several remote views.
            // Index only complete Action spans on this actual root.
            if (!guardEnds) {
              guardEnds = new Set();
              for (const row of rows) for (const a of row.synsem.valence.instructionConditionAntecedents ?? [])
                if (Math.min(a.sourceStart, a.targetStart) >= lastAmountEnd &&
                    a.frames.some(f => a.targetStart <= f.span.start && a.targetEnd >= f.span.end))
                  guardEnds.add(Math.max(a.sourceEnd, a.targetEnd));
            }
            if (!guardEnds.has(prior.sourceRange.end)) return false;
          }
        }
      }
      return true;
    }
  };
}

/** A single measured head and disjoint local calendar positions joined by
 * registered markers. Let the original productions finish each Day+Time
 * argument. An incomplete time from a different position cannot change it. */
export function calendarPositionDomains(
  context: HpsgClauseContext, starts: Daughters, utterance?: HpsgPhraseRule<HpsgClauseContext>, scope?: "measured"
) {
  const { tokens, limit } = context;
  const measured = measuredEntrance(starts, true);
  if (!measured) return;
  const { entrance, action, amount, dose } = measured;
  if (measured.extended) {
    // Competing Action readings must select the same physical Amount.
    // Their distinct arguments remain available to the native agenda.
    for (const { sign } of entrance) {
      const other = sign?.synsem.head.dose;
      if (!sign || sign.type !== "dose-sign" || sign.span.end !== amount.span.end ||
          !other?.actionBinding || other.actionBinding.preparation || other.unit !== dose.unit ||
          other.value !== dose.value || other.range || other.defaulted || other.comparator) return;
    }
  } else if (entrance.length > 1) {
    // Preserve the full staged rank relation when the lexical
    // selector itself competes with interior constituents.
    if (utterance) return;
    // Distinct arguments of the same predicate remain separate
    // requests in the first member, with their own source spans.
    for (let j = amount.span.start + 1; j < amount.span.end; j++)
      for (const { sign } of starts[j] ?? []) {
        const nested = sign?.synsem.head.dose;
        if (!nested?.actionBinding) continue;
        if (sign!.span.end !== amount.span.end || nested.value !== dose.value || nested.unit !== dose.unit ||
            nested.range || nested.comparator || nested.defaulted || nested.actionBinding.preparation ||
            selectedActionOrigin(nested.actionBinding.frame) !== selectedActionOrigin(action)) return;
      }
    for (const { sign } of entrance) if (sign !== amount &&
        (sign?.type !== "event-modifier-sign" || sign.span.end >= amount.span.end ||
          sign.synsem.cont.eventSyntax?.kind !== "modifier" || sign.synsem.valence.instructionActions ||
          sign.synsem.nonlocal || sign.warnings?.length)) return;
  }
  for (let i = 1; i < limit; i++) if (tokens[i - 1].sourceEnd > tokens[i].sourceStart) return;
  const intervals = measuredPositionDomains(context, starts, amount, dose);
  if (intervals || measured.extended || scope === "measured") return intervals;
  const positions = calendarPositions(context, starts, amount.span.end, {
    requireDisjoint: entrance.length > 1, allowExtension: !utterance, directAmount: dose,
    administration: !utterance && dose.actionBinding!.frame.predicate.semanticClass === "administration"
  });
  if (!positions) return;
  const { members, extension, final, alternative, shared } = positions;
  if (shared) {
    const signs: HpsgSign[] = [];
    for (const entries of starts) if (entries) for (const { sign } of entries) if (sign) signs.push(sign);
    return positionAgreement.governedCalendarDomain(context, signs, members[0].link!);
  }
  const domainEnd = new Int32Array(limit), boundary = new Uint8Array(limit + 1);
  for (let i = 0; i < members.length; i++) {
    const m = members[i], next = members[i + 1];
    // Only the utterance production consumes inter-member markers in
    // the independent product. A local mother containing one cannot
    // contribute to any of the spans ranked in completeProduct.
    const previous = i ? members[i - 1] : undefined;
    const bound = extension && !next ? limit : m.end;
    if (previous) domainEnd.fill(-bound, previous.end, previous.link!.span.end);
    domainEnd.fill(bound, previous?.link?.span.end ?? 0, next ? m.end : limit);
    boundary[m.end] = 1;
    if (m.link) boundary[m.link.span.end] = 1;
  }
  if (extension) boundary.fill(1, extension);
  boundary[limit] = 1;
  let local = !!utterance;
  return {
    completeProduct: utterance ? (inventory: Daughters, uniqueMaximum: (readings: HpsgSign[]) => HpsgSign | undefined) => {
      local = false;
      const combineUtterance = orderedRightOperands(utterance, context, "ordinal").combine;
      const selected: HpsgSign[] = [];
      for (let i = 0; i < members.length; i++) {
        const start = i ? members[i - 1].link!.span.end : 0, m = members[i];
        const alternatives: HpsgSign[] = [];
        for (const { sign } of inventory[start] ?? []) {
          if (!sign || sign.span.end !== m.end || sign.consumedTokenIndices.length !== m.end - start) continue;
          const s = sign.synsem, sched = s.head.schedule;
          if (s.cont.utterance || s.cont.coordinationMarker || s.cont.instructionRelationMarkers?.length ||
              s.nonlocal?.scopeRequirements?.length || s.valence.instructionReferences?.length ||
              s.valence.instructionCondition || s.valence.prn || sched?.dayOfWeek?.length !== 1 || sched.dayOfWeek[0] !== m.day ||
              !sched.sourceRanges?.some(r => r.start === m.timeRange.start && r.end === m.timeRange.end) ||
              !sched.sourceRanges.some(r => r.start === m.dayRange.start && r.end === m.dayRange.end) ||
              (m.when ? sched.when?.length !== 1 || sched.when[0] !== m.when || sched.timeOfDay?.length
                : sched.timeOfDay?.length !== 1 || sched.timeOfDay[0] !== m.clock || sched.when?.length) ||
              (i ? s.head.dose || s.head.method || s.valence.instructionActions?.length : s.head.dose?.value !== dose.value)) continue;
          alternatives.push(sign);
        }
        const proof = uniqueMaximum(alternatives);
        if (!proof) return;
        selected.push(proof);
      }
      let root = selected[0];
      for (let i = 1; i < selected.length; i++) {
        const branch = combineUtterance(members[i - 1].link!, selected[i]);
        const joined = branch && combineUtterance(root, branch);
        if (!joined) return;
        root = joined;
      }
      if (final) {
        const tail = starts[final]?.find(({ sign }) => sign?.span.end === limit &&
          sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit)?.sign;
        if (!tail) return;
        root = combineUtterance(root, tail) ?? root;
      }
      return root;
    } : undefined,
    unrestricted(start: number, end: number): boolean { return end <= Math.abs(domainEnd[start]); },
    admits(start: number, end: number): boolean {
      const bound = domainEnd[start];
      // An alternative between executable administrations stays open
      // in a flattened prefix. The utterance production combines its
      // branches. Keep the marker and every local attachment available.
      return end <= bound || !local && (end <= -bound ||
        (!alternative || positions.mixed) && start === 0 && boundary[end] === 1);
    },
    owns(root: HpsgSign): boolean {
      return positions.owns(root, dose, entrance.length > 1);
    }
  };
}

/** A lexical Clock can cover its governor and an embedded bare clock.
 * Both readings must designate the same single clock. A different or
 * crossing time remains a candidate for ordinary chart selection. */
function ownsClock(starts: Daughters, time: HpsgSign, clock: string): boolean {
  const last = time.tokens[time.tokens.length - 1], hour = time.tokens[time.tokens.length - 2];
  const selected = time.synsem.valence.temporal?.clocks?.[0]?.arguments?.[0]?.span;
  const reading = hour && parseClockToken(hour, last);
  const suffix = reading?.explicitMeridiem && reading.tokens.length === 2 && reading.value === clock &&
    selected?.start === hour.sourceStart && selected.end === last.sourceEnd ? last : undefined;
  for (let i = time.span.start; i < time.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.span.end > time.span.end) return false;
    const { head, cont, valence } = sign.synsem, syntax = cont.eventSyntax;
    if (sign !== time && i === time.span.start && sign.span.end < time.span.end &&
        isCalendarGovernor(syntax)) continue;
    // A lexically selected complete Clock already contains this
    // exact meridiem. Its standalone Event view cannot consume the
    // hour, and no separate Time has a source outside the Clock.
    if (suffix && i === time.span.end - 1 && sign.span.end === time.span.end &&
        sign.tokens.length === 1 && sign.tokens[0] === suffix && !sign.warnings?.length &&
        !head.dose && !head.method && !head.route && !valence.site && !valence.instructionActions?.length &&
        !valence.prn && !cont.utterance && !sign.synsem.nonlocal?.scopeRequirements?.length) {
      const event = valence.temporal?.eventAnchors;
      if (sign.type === "event-nominal-sign" && syntax?.kind === "nominal" && syntax.nominal.kind === "event" &&
          syntax.nominal.lexicalPosition && syntax.nominal.start === i && syntax.nominal.end === i + 1 ||
          sign.type === "schedule-sign" && head.schedule?.when?.length === 1 && event?.length === 1 &&
          event[0].bare && !event[0].owner && !event[0].selectedScope &&
          event[0].event === head.schedule.when[0] && event[0].sourceRange.start === suffix.sourceStart &&
          event[0].sourceRange.end === suffix.sourceEnd) continue;
    }
    const clocks = valence.temporal?.clocks;
    if (sign.type !== "schedule-sign" || sign.span.end !== time.span.end ||
        clocks?.length !== 1 || clocks[0].values.length !== 1 || clocks[0].values[0] !== clock ||
        clocks[0].owner || clocks[0].selectedScope || sign.warnings?.length) return false;
  }
  return true;
}

/** A registered bare Event can publish the same closed Time as a governed
 * Event phrase. Its nominal and schedule view must name the same Event. */
function ownsBarePositionEvent(starts: Daughters, time: HpsgSign, when: EventTiming): boolean {
  const position = positionAgreement.project(time);
  const anchor = time.synsem.valence.temporal?.eventAnchors?.[0];
  if (time.type !== "schedule-sign" || position?.day || position?.event !== when ||
      anchor?.event !== when || !anchor.bare || anchor.owner || anchor.selectedScope ||
      anchor.sourceRange.start !== time.tokens[0].sourceStart ||
      anchor.sourceRange.end !== time.tokens[time.tokens.length - 1].sourceEnd) return false;
  for (let i = time.span.start; i < time.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign === time) continue;
    const syntax = sign.synsem.cont.eventSyntax;
    if (i !== time.span.start || sign.span.end !== time.span.end || sign.warnings?.length ||
        sign.type !== "event-nominal-sign" || syntax?.kind !== "nominal" || syntax.nominal.kind !== "event" ||
        syntax.nominal.event?.timing !== when || syntax.nominal.adjuncts?.length ||
        syntax.nominal.action || syntax.nominal.actionSynsem) return false;
  }
  return true;
}

/** The already complete exclusion is one authored Weekday complement.
 * An adjacent single Clock remains a separate selected argument. */
function weekdayExclusionClockDaughters(context: HpsgClauseContext, starts: Daughters, start: number) {
  // These signs have one declaration each; do not select an alternate
  // recurrence or a guarded/signed additional reading by insertion order.
  let cadence: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    const schedule = sign?.synsem.head.schedule;
    if (!sign || sign.type !== "schedule-sign" || schedule?.frequency !== 1 || schedule.period !== 1 ||
        schedule.periodUnit !== "d" || !sign.synsem.valence.temporal?.independentCadence) continue;
    if (cadence || schedule.dayOfWeek || schedule.timeOfDay || schedule.when || schedule.duration || sign.warnings?.length) return;
    cadence = sign;
  }
  const row = cadence && starts[cadence.span.end], excluded = row?.length === 1 ? row[0].sign : undefined;
  const restriction = excluded?.synsem.cont.clinicalAdjunct;
  if (!cadence || excluded?.type !== "clinical-adjunct-sign" || !restriction?.excludedWeekdays?.length ||
      restriction.condition || restriction.conditionTarget || excluded.warnings?.length ||
      excluded.synsem.valence.instructionActions?.length || excluded.synsem.nonlocal?.scopeRequirements?.length) return;
  const clocks: { sign: HpsgSign; clock: string; marker?: HpsgSign;
    position?: NonNullable<ReturnType<typeof calendarPositionAt>> }[] = [];
  const seen = new Set<string>();
  let at = excluded.span.end, marker: HpsgSign | undefined, local = false;
  while (at < context.limit) {
    const time = positionTimeAt(starts, at);
    if (!time?.clock || seen.has(time.clock) || !ownsClock(starts, time.time, time.clock)) return;
    // A later position with its own stated Day must keep that Day.
    // A plain Clock after such a position has unresolved shared scope.
    const position = marker ? calendarPositionAt(starts, at, context.limit) : undefined;
    if (position && position.time !== time.time || local && !position) return;
    local ||= !!position;
    clocks.push({ sign: time.time, clock: time.clock, marker, position });
    seen.add(time.clock);
    at = position?.end ?? time.time.span.end;
    marker = undefined;
    for (const { sign } of starts[at] ?? []) {
      if (sign?.type !== "connector-sign" || sign.synsem.cont.coordinationMarker?.coordination !== "conjunction" ||
          sign.synsem.cont.coordinationMarker.implicit) continue;
      if (marker) return;
      marker = sign;
    }
    if (!marker) break;
    if (!dailyCountFromPositions(cadence.synsem.head.schedule!, cadence.synsem.valence.temporal) || marker.span.end >= context.limit) return;
    at = marker.span.end;
  }
  const terminal = at !== context.limit ? starts[at] : undefined;
  const closing = terminal?.length === 1 ? terminal[0].sign : undefined;
  if (!clocks.length || (closing ? closing.span.end !== context.limit || !terminalDelimiter(closing) : at !== context.limit)) return;
  return { cadence, excluded, clocks, closing };
}

/** Complete a measured parallel product directly from its lexical arguments.
 * Day and Time are each closed before their original constructions are joined.
 * A shared position, competing reading or open scope still uses the chart. */
export function calendarPositionRoot(context: HpsgClauseContext, starts: Daughters,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, event: HpsgPhraseRule<HpsgClauseContext>,
  utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const measured = measuredEntrance(starts);
  if (!measured || measured.entrance.length !== 1 ||
      measured.action.predicate.semanticClass !== "administration") return;
  const { head, amount, dose } = measured;
  // Keep crossing readings and additional arguments inside the head's
  // measured nominal in competition. A product-form reading can only
  // reinforce the existing Route of this Action.
  for (let i = 1; i < amount.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (sign === amount) continue;
    if (!sign || i < amount.span.start || sign.span.end > amount.span.end) return;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "nominal" && syntax.nominal.kind === "opaque") continue;
    const route = sign.synsem.head.route;
    if (sign.type !== "phrase-sign" || !route?.productFormKey || route.code !== head.synsem.head.route?.code) return;
  }
  // An overt Route or coded Site is an independent daughter of this
  // same Amount. Do not read it as the first position's governor.
  let qualifier: HpsgSign | undefined;
  for (const { sign } of starts[amount.span.end] ?? []) {
    if (!sign || sign.type !== "route-sign" && sign.type !== "site-sign") continue;
    if (qualifier || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    qualifier = sign;
  }
  const route = qualifier?.type === "route-sign" ? qualifier.synsem.head.route : undefined;
  const site = qualifier?.type === "site-sign" ? qualifier.synsem.valence.site : undefined;
  if (qualifier && (route ? !route.sourceRange : !site?.coding?.code || site.coordination ||
      site.restrictions?.length || site.destination || site.spatialRelation || site.treatmentLocus)) return;
  const positions = calendarPositions(context, starts, qualifier?.span.end ?? amount.span.end, {
    requireDisjoint: true, allowExtension: false, administration: true, directAmount: dose, terminalBoundary: true
  });
  const exclusion = !positions && !qualifier && weekdayExclusionClockDaughters(context, starts, amount.span.end);
  if (!positions && !exclusion) return;
  for (let i = 1; i < context.limit; i++)
    if (context.tokens[i - 1].sourceEnd > context.tokens[i].sourceStart) return;
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  const measuredHead = combineAdjacent(head, amount);
  const administration = measuredHead && qualifier ? combineAdjacent(measuredHead, qualifier) : measuredHead;
  if (!administration) return;
  const signature = administration.synsem;
  const selectedRoute = signature.head.route, selectedSite = signature.valence.site;
  if (qualifier && (signature.head.dose?.actionBinding?.argument !== dose.actionBinding!.argument ||
      (route ? selectedRoute?.code !== route.code || !selectedRoute?.sourceRanges?.some(r =>
        equalStructuredValues(r, route.sourceRange)) : !selectedSite?.actionOwner ||
        selectedActionOrigin(selectedSite.actionOwner) !== selectedActionOrigin(measured.action) ||
        selectedSite.attachmentClass !== "administration" ||
        !equalStructuredValues(selectedSite.coding, site?.coding)))) return;
  if (exclusion) {
    const standing = combineAdjacent(administration, exclusion.cadence);
    const restricted = standing && combineAdjacent(standing, exclusion.excluded);
    const original = restricted?.synsem.head.schedule;
    if (!restricted || !original?.dayOfWeek?.length) return;
    const clocks = exclusion.clocks, sameCalendar: HpsgSign[] = [], localClocks: typeof clocks = [];
    let commonCount = 0;
    for (const clock of clocks) {
      if (clock.position) localClocks.push(clock);
      else { sameCalendar.push(clock.sign); commonCount++; }
    }
    const common = joinIndependentOperands(sameCalendar, (left, i, right) => {
      const marked = combineAdjacent(clocks[i].marker!, right);
      return marked && combineAdjacent(left, marked);
    });
    let result = common && combineAdjacent(restricted, common);
    const selected = result?.synsem.head, calendar = selected?.schedule;
    if (!result || !calendar ||
        selected?.dose?.actionBinding?.argument !== dose.actionBinding!.argument ||
        selected.method !== signature.head.method || selected.route !== signature.head.route ||
        calendar.timeOfDay?.length !== commonCount ||
        !equalStructuredValues(calendar.dayOfWeek, original.dayOfWeek) ||
        !equalStructuredValues(result.synsem.cont.clinicalAdjunct, restricted.synsem.cont.clinicalAdjunct)) return;
    for (let i = 0; i < commonCount; i++) if (calendar.timeOfDay[i] !== clocks[i].clock) return;
    if (localClocks.length) {
      const combineEvent = orderedRightOperands(event, context, "ordinal").combine;
      const combineUtterance = orderedRightOperands(utterance, context, "ordinal").combine;
      for (const clock of localClocks) {
        const { day, daySign, time } = clock.position!;
        if (original.dayOfWeek.indexOf(day) < 0) return;
        const governor = starts[time.span.end]?.find(({ sign }) => isCalendarGovernor(sign?.synsem.cont.eventSyntax) &&
          sign?.span.end === daySign.span.start)?.sign;
        const nominal = governor && combineEvent(governor, daySign);
        const local = nominal && combineAdjacent(time, nominal);
        const tail = local && combineUtterance(clock.marker!, local);
        result = tail && combineUtterance(result, tail);
        if (!result) return;
      }
      const members = result.synsem.cont.utterance?.members;
      if (!members || members.length !== localClocks.length + 1 ||
          !equalStructuredValues(members[0].synsem.head.schedule, calendar)) return;
      for (let i = 0; i < members.length; i++) {
        const member = members[i], h = member.synsem.head;
        if (member.choice || h.dose?.actionBinding?.argument !== dose.actionBinding!.argument) return;
        if (!i) continue;
        const expected = localClocks[i - 1], point = h.schedule;
        if (point?.dayOfWeek?.length !== 1 || point.dayOfWeek[0] !== expected.position!.day ||
            point.timeOfDay?.length !== 1 || point.timeOfDay[0] !== expected.clock) return;
      }
    }
    const closing = exclusion.closing;
    const root = closing ? orderedRightOperands(utterance, context, "ordinal").combine(result, closing) : result;
    if (root?.span.end === context.limit && root.consumedTokenIndices.length === context.limit) return root;
    return;
  }
  if (!positions) return;
  const result = composeCalendarPositions(context, starts, administration, positions, dose, adjacent, event, utterance);
  if (result && qualifier) {
    const members = result.synsem.cont.utterance?.members;
    for (const { synsem } of members ?? [result]) {
      if (synsem.head.dose?.actionBinding?.argument !== dose.actionBinding!.argument ||
          !equalStructuredValues(synsem.head.route, selectedRoute)) return;
      const actual = synsem.valence.site;
      if (actual === selectedSite) continue;
      if (!actual?.actionOwner || !selectedSite?.actionOwner ||
          selectedActionOrigin(actual.actionOwner) !== selectedActionOrigin(selectedSite.actionOwner)) return;
      // Separate clock alternatives can each refine the same original
      // frame. That cannot replace any selected anatomical fact.
      const { actionOwner: _actual, ...target } = actual;
      const { actionOwner: _selected, ...source } = selectedSite;
      if (!equalStructuredValues(target, source)) return;
    }
  }
  return result;
}

export function composeCalendarPositions(context: HpsgClauseContext, starts: Daughters,
  administration: HpsgSign, positions: NonNullable<ReturnType<typeof calendarPositions>>, dose: HpsgDoseFeature,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, event: HpsgPhraseRule<HpsgClauseContext>,
  utterance: HpsgPhraseRule<HpsgClauseContext>,
  bindFirst?: (local: HpsgSign) => HpsgSign | undefined): HpsgSign | undefined {
  const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
  const combineEvent = orderedRightOperands(event, context, "ordinal").combine;
  const combineUtterance = orderedRightOperands(utterance, context, "ordinal").combine;
  // A positive conjunction of different original Clocks on the same
  // governed Weekday has one calendar complement, not one measured
  // recipient per Clock. Build that actual complement before the Amount
  // receives it. Shared-Time refinements and ambiguity stay in the chart.
  const clocks = new Set<string>();
  const sharedDay = positions.shared && !bindFirst && !positions.indication && !positions.duration &&
    !positions.alternative && !positions.mixed ? positions.members[0].day : undefined;
  if (positions.shared) {
    if (!sharedDay) return;
    for (const { day, clock, link } of positions.members) {
      if (day !== sharedDay || !clock || clocks.has(clock) || link?.synsem.cont.coordinationMarker?.implicit) return;
      clocks.add(clock);
    }
  }
  const positionsOnly: HpsgSign[] = [];
  let root: HpsgSign | undefined;
  let start = administration.span.end;
  for (const [i, member] of positions.members.entries()) {
    const { time, daySign } = member;
    if (member.clock ? !ownsClock(starts, time, member.clock) :
        scalarEventAt(starts, time.span.start) !== time &&
        (!member.when || !ownsBarePositionEvent(starts, time, member.when))) return;
    const dayFirst = daySign.span.end === time.span.start;
    const governorStart = dayFirst ? start : time.span.end;
    const governor = member.governor;
    const day = governor ? governor.span.start === governorStart && governor.span.end === daySign.span.start &&
      combineEvent(governor, daySign) : governorStart === daySign.span.start &&
      closedCalendarDayAt(starts, governorStart, context.limit) === daySign && daySign;
    if (!day) return;
    const first = dayFirst ? day : time, second = dayFirst ? time : day;
    let local: HpsgSign | undefined = first;
    if (!root && !sharedDay) local = combineAdjacent(administration, first);
    local = local && combineAdjacent(local, second);
    if (!root && local && bindFirst) local = bindFirst(local);
    if (!local) return;
    if (sharedDay) positionsOnly.push(local);
    else if (root) {
      const tail = combineUtterance(positions.members[i - 1].link!, local);
      root = tail && combineUtterance(root, tail);
      if (!root) return;
    } else root = local;
    if (member.link) start = member.link.span.end;
  }
  if (sharedDay) {
    const calendar = joinIndependentOperands(positionsOnly, (left, i, right) => {
      const marked = combineAdjacent(positions.members[i - 1].link!, right);
      return marked && combineAdjacent(left, marked);
    });
    const result = calendar && combineAdjacent(administration, calendar);
    const actual = result?.synsem.head.schedule, binding = result?.synsem.head.dose?.actionBinding;
    if (!result || !binding || binding.argument !== dose.actionBinding?.argument ||
        selectedActionOrigin(binding.frame) !== selectedActionOrigin(dose.actionBinding!.frame) ||
        result.synsem.head.method !== administration.synsem.head.method ||
        result.synsem.head.route !== administration.synsem.head.route ||
        result.synsem.cont.utterance || actual?.dayOfWeek?.length !== 1 || actual.dayOfWeek[0] !== sharedDay ||
        actual.timeOfDay?.length !== clocks.size || !actual.sourceRanges?.length || result.warnings?.length) return;
    const ranges = new Set<string>();
    for (const range of actual.sourceRanges) ranges.add(range.start + ":" + range.end);
    for (let i = 0; i < positions.members.length; i++) {
      const { clock, timeRange, dayRange } = positions.members[i];
      if (actual.timeOfDay[i] !== clock || !ranges.has(timeRange.start + ":" + timeRange.end) ||
          !ranges.has(dayRange.start + ":" + dayRange.end)) return;
    }
    const final = positions.final ? starts[positions.final]?.find(({ sign }) => sign?.span.end === context.limit &&
      sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit)?.sign : undefined;
    const closed = final ? combineUtterance(result, final) : result;
    if (closed?.span.end === context.limit && closed.consumedTokenIndices.length === context.limit) return closed;
    return;
  }
  // First retain the authored ordered positions of this one projecting
  // administration. Its selected Need can then scope that complete group
  // by the same utterance rule as any other immediately adjacent adjunct.
  // A prepared consumer can leave its Course open until the complete
  // projected alternative decides the scope. Use the same registered
  // utterance adjunct as the authored terminal modifier.
  const course = bindFirst && positions.duration, extension = course || positions.indication;
  if (root && extension) root = combineUtterance(root, extension);
  const final = extension && extension.span.end < context.limit ? extension.span.end : positions.final;
  if (root && final) {
    const punctuation = starts[final]?.find(({ sign }) => sign?.span.end === context.limit &&
      sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit)?.sign;
    root = punctuation && combineUtterance(root, punctuation);
  }
  if (!root || !positions.owns(root, dose, true)) return;
  if (course) {
    const bound = course.synsem.valence.temporal!.durations![0], authored = course.synsem.head.schedule!;
    for (const { synsem: sem } of root.synsem.cont.utterance!.members) {
      const actual = sem.head.schedule!;
      if (actual.duration !== authored.duration || actual.durationUnit !== authored.durationUnit ||
          !actual.sourceRanges?.some(r => r.start === bound.sourceRange.start && r.end === bound.sourceRange.end)) return;
    }
  }
  return root;
}

/** The position can select a Clock or a single event anchor.
 * The calendar and the application share this lexical obligation. */
export function positionTimeAt(starts: Daughters, low: number) {
  let time: HpsgSign | undefined, when: EventTiming | undefined, clock: string | undefined;
  for (const { sign } of starts[low] ?? []) {
    if (!sign) continue;
    const t = sign.synsem.head.schedule, v = sign.synsem.valence.temporal;
    const ev = t?.when?.length === 1 && v?.eventAnchors?.length === 1 ? t.when[0] : undefined;
    const ct = t?.timeOfDay?.length === 1 && v?.clocks?.length === 1 ? t.timeOfDay[0] : undefined;
    if (!ev && !ct) continue;
    if (time || t?.dayOfWeek || t?.attachmentClass === "procedure" || t?.frequency !== undefined ||
        sign.synsem.valence.instructionActions?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    time = sign; when = ev; clock = ct;
  }
  if (!time) return;
  return { time, when, clock };
}

/** Some registered providers publish the selected weekday already closed,
 * including its overt governor. Use that same lexical source rather than
 * requiring another governor daughter at a position it already owns. */
function closedCalendarDayAt(starts: Daughters, start: number, limit: number): HpsgSign | undefined {
  let selected: HpsgSign | undefined;
  for (const { sign } of starts[start] ?? []) {
    const schedule = sign?.synsem.head.schedule, temporal = sign?.synsem.valence.temporal;
    if (!sign || sign.type !== "schedule-sign" || sign.span.end > limit ||
        schedule?.dayOfWeek?.length !== 1 || temporal?.constraints?.length !== 1 ||
        temporal.clocks?.length || temporal.eventAnchors?.length || temporal.recurrenceRanges?.length ||
        sign.synsem.cont.coordinationMarker || sign.synsem.cont.instructionRelationMarkers?.length ||
        sign.synsem.nonlocal?.scopeRequirements?.length || sign.warnings?.length) continue;
    const constraint = temporal.constraints[0], range = constraint.sourceRange;

    if (constraint.selectedScope || constraint.argument || constraint.value.dayOfWeek?.length !== 1 ||
        constraint.value.dayOfWeek[0] !== schedule.dayOfWeek[0] ||
        range.start !== sign.tokens[0].sourceStart || range.end !== sign.tokens[sign.tokens.length - 1].sourceEnd) continue;
    if (selected && selected !== sign) return;
    selected = sign;
  }
  return selected;
}

/** A position carries its actual neutral calendar head into composition.
 * A signed nominal alias can coexist, but cannot nominate the Day. */
export function selectedCalendarGovernor(starts: Daughters, at: number): HpsgSign | undefined {
  let governor: HpsgSign | undefined, end: number | undefined;
  for (const { sign } of starts[at] ?? []) {
    if (!sign || end !== undefined && sign.span.end !== end) return;
    end = sign.span.end;
    const syntax = sign.synsem.cont.eventSyntax;
    if (isCalendarGovernor(syntax)) {
      if (governor) return;
      governor = sign;
    } else if (!(syntax?.kind === "head" && syntax.heads.length === 1 && syntax.heads[0].nominalRelation) &&
        !(sign.type === "connector-sign" && !sign.synsem.cont.coordinationMarker &&
          !sign.synsem.cont.instructionRelationMarkers?.length)) return;
  }
  return governor;
}

export function calendarPositionAt(starts: Daughters, low: number, limit: number, sharedGovernor = false, trailingDay = false) {
  // A measured position has both a governed Day argument and a local
  // Time. Bind the same two source ranges in either constituent order.
  let governor: HpsgSign | undefined;
  function governedDay(start: number): HpsgSign | undefined {
    const head = selectedCalendarGovernor(starts, start);
    if (!head || head.span.end >= limit) return;
    const entries = starts[head.span.end];
    const candidate = entries?.length === 1 ? entries[0].sign : undefined;
    if (!candidate || candidate.span.end > limit || candidate.type !== "schedule-sign" ||
        candidate.synsem.head.schedule?.dayOfWeek?.length !== 1 ||
        candidate.synsem.valence.temporal?.constraints?.length !== 1) return;
    governor = head;
    return candidate;
  }
  // An overt calendar governor can be shared by the coordinated
  // positions. A following bare Day must be a complete, unique nominal.
  const bare = sharedGovernor && starts[low]?.length === 1 ? starts[low]![0].sign : undefined;
  const preceding = bare?.type === "schedule-sign" && bare.synsem.head.schedule?.dayOfWeek?.length === 1 &&
    bare.synsem.valence.temporal?.constraints?.length === 1 ? bare :
    closedCalendarDayAt(starts, low, limit) ?? governedDay(low);
  const position = positionTimeAt(starts, preceding?.span.end ?? low);
  if (!position) return;
  const { time, when, clock } = position;
  // The selected Method can own a Day directly after its Time.
  // A competing nominal or a different constraint stays unbound.
  const direct = trailingDay && starts[time.span.end]?.length === 1 ? starts[time.span.end]![0].sign : undefined;
  const daySign = preceding ?? governedDay(time.span.end) ?? closedCalendarDayAt(starts, time.span.end, limit) ??
    (direct?.type === "schedule-sign" && direct.synsem.head.schedule?.dayOfWeek?.length === 1 &&
      direct.synsem.valence.temporal?.constraints?.length === 1 ? direct : undefined);
  if (!daySign) return;
  const day = daySign.synsem.head.schedule!.dayOfWeek![0], end = preceding ? time.span.end : daySign.span.end;
  return { time, daySign, governor, day, when, clock, end };
}

/** Recognize the registered position daughters independently of the
 * head supplying their Amount. A shared directive still needs the same
 * calendar agreement and connective proof as a bare measured Method. */
export function calendarPositions(context: HpsgClauseContext, starts: Daughters, start: number,
  { requireDisjoint, allowExtension, administration, sharedGovernor, directAmount, preparedTimes, terminalBoundary, trailingDay }: {
    trailingDay?: boolean;
    preparedTimes?: readonly TextRange[];
    // A directive may instead inherit its Amount from a preparation.
    // The selected Time can then belong to a different action.
    directAmount?: HpsgDoseFeature;
    requireDisjoint: boolean; allowExtension: boolean; administration: boolean; sharedGovernor?: boolean; terminalBoundary?: boolean;
  }, limit = context.limit) {
  const { tokens } = context;
  const members: { time: HpsgSign; daySign: HpsgSign; governor?: HpsgSign; end: number; day: string; when?: EventTiming; clock?: string; timeRange: TextRange; dayRange: TextRange; link?: HpsgSign }[] = [];
  const daysSeen = new Set<string>();
  let shared = false;
  let low = start, final = 0, extension = 0;
  let indication: HpsgSign | undefined, duration: HpsgSign | undefined;
  let connective: "conjunction" | "disjunction" | undefined;
  let mixed = false;
  // A terminal extension asks only whether its right boundary has
  // an implicit final marker. Share that proof across lexical readings.
  let terminal: Map<number, boolean> | undefined;
  function terminalAt(at: number): boolean {
    if (at === limit) return true;
    const known = terminal?.get(at);
    if (known !== undefined) return known;
    const found = !!starts[at]?.some(({ sign: marker }) =>
      marker?.span.end === limit && marker.synsem.cont.instructionRelationMarkers?.length === 1 &&
      marker.synsem.cont.instructionRelationMarkers[0].kind === "then" &&
      marker.synsem.cont.instructionRelationMarkers[0].implicit);
    (terminal ??= new Map()).set(at, found);
    return found;
  }
  while (low < limit) {
    const position = calendarPositionAt(starts, low, limit, !!sharedGovernor && members.length > 0, trailingDay);
    if (!position) return;
    const { time, daySign, day, when, clock, end } = position;
    let link: HpsgSign | undefined;
    // Preserve both the local and the shared attachment of a terminal
    // modifier. The utterance rules decide its actual scope. An indication
    // must retain its own selected lexical source on the resulting head.
    if (end < limit && allowExtension && members.length) for (const { sign } of starts[end] ?? []) {
      if (!sign || !terminalAt(sign.span.end)) continue;
      if (sign.type === "schedule-sign" && sign.synsem.valence.temporal?.durations?.length === 1) {
        extension = end;
        duration = sign;
      }
      if (sign.type === "prn-sign" && !sign.synsem.valence.prn?.conditional && completeIndication(sign)) {
        if (starts[end]?.length !== 1) return;
        extension = end;
        indication = sign;
      }
    }
    if (end < limit && !extension) for (const { sign } of starts[end] ?? []) {
      if (!sign) continue;
      const c = sign.synsem.cont, marker = c.coordinationMarker;
      // A final implicit linker has no right conjunct. Its independently
      // licensed terminal reading remains available to the utterance rule.
      if (terminalBoundary && sign.span.end === limit && marker?.implicit &&
          c.instructionRelationMarkers?.length === 1 && c.instructionRelationMarkers[0].kind === "then" &&
          c.instructionRelationMarkers[0].implicit) {
        final = end;
        continue;
      }
      if (sign.type === "connector-sign" && (marker?.coordination === "conjunction" || marker?.coordination === "disjunction") && (!marker.implicit || marker.coordination === "conjunction") && marker.sourceRange &&
          marker.sourceRange.start === tokens[end].sourceStart && marker.sourceRange.end === tokens[sign.span.end - 1].sourceEnd) {
        if (link) return;
        // An overt measured head can project a choice with several
        // conjuncts in one branch. Such a prefix still needs the
        // chart's full local competition, including the final marker.
        if (connective && connective !== marker.coordination) {
          if (!administration || !directAmount || terminalBoundary) return;
          mixed = true;
        }
        connective = marker.coordination;
        link = sign;
      } else if (sign.type === "connector-sign" && c.instructionRelationMarkers?.length === 1 &&
          c.instructionRelationMarkers[0].kind === "then" && c.instructionRelationMarkers[0].implicit && sign.span.end === limit) final = end;
      else if (sign.type !== "event-coordinator-sign") return;
    }
    if (daysSeen.has(day)) shared = true;
    daysSeen.add(day);
    const t = time.synsem.valence.temporal!, timeRange = (t.eventAnchors ?? t.clocks)![0].sourceRange;
    const dayRange = daySign.synsem.valence.temporal!.constraints![0].sourceRange;
    members.push({ time, daySign, governor: position.governor, end, day, when, clock, timeRange, dayRange, link });
    if (!link) {
      if (end !== limit && final !== end && !extension) return;
      break;
    }
    low = link.span.end;
  }
  if (members.length < 2 || members[members.length - 1].link) return;
  // Weekday unification closes a conjunction only. A disjunctive
  // Clock can close inside a procedure's selected Time but not between
  // administration positions. The staged measured head must witness a
  // distinct choice for every argument even when Times coincide.
  const alternative = mixed || administration && connective === "disjunction";
  if (shared && alternative && !mixed && duration && !indication) {
    // A shared Course bounds the already separated choices. The same
    // weekday is still a different position if its original Times are
    // independently distinguishable. Do not disambiguate equal points
    // or a Clock/Event refinement here.
    const byDay = new Map<string, { kind: "clock" | "event"; values: Set<string> }>();
    shared = false;
    for (const member of members) {
      const kind = member.when ? "event" : "clock";
      const time = (member.when ?? member.clock)!;
      const prior = byDay.get(member.day);
      if (prior) {
        if (prior.kind !== kind || prior.values.has(time)) { shared = true; break; }
        prior.values.add(time);
      } else byDay.set(member.day, { kind, values: new Set([time]) });
    }
  }
  if (mixed || !alternative && (requireDisjoint || extension)) {
    // If adjacent positions can share a schedule, they must compete
    // as a single head as well as independently measured members.
    // The explicit consumer can select the projecting Time while
    // later positions take it as a complete measured head. Each other
    // Time has its own nominal. Reject competing lexical heads below.
    const first = members[0], seed = first.timeRange;
    // A selected Day can introduce this same local Time. Its source
    // still belongs to the first position, so the following conjunction
    // separates that position from a later Clock or Event.
    const day = first.daySign.span.end === first.time.span.start ? first.dayRange : undefined;
    let selected = false;
    if (preparedTimes) for (const range of preparedTimes) {
      if (range.start >= seed.start && range.end === seed.end ||
          day && range.start >= day.start && range.end === day.end) {
        selected = true;
        break;
      }
    }
    const projection = (m: typeof members[number]) => ({
      day: m.day, time: m.when ?? m.clock, event: m.when,
      following: administration && (directAmount || selected) && !indication ? m.link : undefined, timeEnd: m.timeRange.end,
      firstDay: m.dayRange.start, lastDay: m.dayRange.start,
      firstTime: m.timeRange.start, lastTime: m.timeRange.start
    });
    let previous = projection(members[0]);
    for (let i = 1; i < members.length; i++) {
      const current = projection(members[i]);
      // A shared clock can collapse an additive pair into one
      // schedule. A disjunction always starts a separate branch.
      if (!mixed || members[i - 1].link?.synsem.cont.coordinationMarker?.coordination === "conjunction") {
        if (!positionAgreement.incompatible(previous, current)) {
          if (mixed) return;
          shared = true;
        }
      }
      previous = current;
    }
  }
  if (shared) {
    if (mixed || !administration || connective !== "conjunction" || indication) return;
    // The same Day or the same lexical Time licenses one common
    // coordinate. Refinement of a Clock by a daypart still needs all
    // its attachment sites until the two readings have unified.
    const first = members[0];
    if (!members.every(m => m.day === first.day) &&
        !members.every(m => m.when === first.when && m.clock === first.clock)) return;
  }
  // A competing lexical observer or additional Amount keeps the ordinary
  // chart. This check includes signs at interior positions, not just paths.
  for (let i = start; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head: h, valence: v, cont: c, nonlocal } = sign.synsem;
    const internal = extension && extension < i && h.dose && !h.dose.actionBinding;
    // The sole complete indication at the attachment boundary may
    // contain another lexical indication. Both are local to the final
    // interval. Reject an edge reaching into it from an earlier slot.
    if (administration && indication && i < extension && sign.span.end > extension) return;
    const inside = administration && indication && i > extension && sign.span.end <= indication.span.end &&
      sign.type === "prn-sign" && !v.prn?.conditional && completeIndication(sign);
    if (alternative && (h.schedule?.attachmentClass === "procedure" ||
        v.temporal?.clocks?.some(t => t.selectedScope === "procedure") ||
        v.temporal?.eventAnchors?.some(t => t.selectedScope === "procedure"))) return;
    if (h.dose && !internal || h.method || h.route || v.site || v.instructionActions?.length || v.instructionReferences?.length ||
        v.instructionCondition || v.prn && sign !== indication && !inside || v.instructionWithholding?.length || c.guard || c.utterance ||
        nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length) return;
  }
  const kind = connective === "disjunction" ? "alternative" : "coordination";
  return {
    members, final, extension, indication, duration, alternative, shared, mixed,
    owns(root: HpsgSign, dose: HpsgDoseFeature, requireArgument: boolean, from = 0): boolean {
      const u = root.synsem.cont.utterance;
      if (!u || (from ? u.kind !== "independent" : u.kind !== kind) || u.pending ||
          u.members.length !== members.length + from || u.links.length !== members.length + from - 1)
        return false;
      if (requireArgument &&
          u.members[from].synsem.head.dose?.actionBinding?.argument !== dose.actionBinding!.argument) return false;
      const group = u.members[from].choice?.groupId;
      const branches = mixed || kind === "alternative" ? new Set<string>() : undefined;
      for (let i = 0; i < members.length; i++) {
        const m = members[i], member = u.members[i + from], { head, valence } = member.synsem, schedule = head.schedule;
        const choice = member.choice;
        const link = i && u.links[i + from - 1], marker = i ? members[i - 1].link?.synsem.cont.coordinationMarker : undefined;
        const anchor = marker?.sourceRange;
        const relation = mixed ? marker?.coordination === "disjunction" ? "alternative" : "coordination" : kind;
        if (branches) {
          if (!group || !choice || choice.groupId !== group) return false;
          if (mixed && (choice.nested || !dose.actionBinding ||
              head.dose?.actionBinding?.argument !== dose.actionBinding.argument ||
              link && (link.implicit || link.condition || link.phaseBoundary))) return false;
          if (link && relation === "coordination") {
            if (choice.branchId !== u.members[i + from - 1].choice?.branchId) return false;
          } else if (branches.has(choice.branchId)) return false;
          branches.add(choice.branchId);
        } else if (choice) return false;
        if (valence.prn ? valence.prn !== indication?.synsem.valence.prn :
            indication && i === members.length - 1) return false;
        if (member.allowance || schedule?.dayOfWeek?.length !== 1 ||
            schedule.dayOfWeek[0] !== m.day || !head.dose || head.dose.value !== dose.value || head.dose.unit !== dose.unit ||
            (m.when ? schedule.when?.length !== 1 || schedule.when[0] !== m.when || schedule.timeOfDay?.length
              : schedule.timeOfDay?.length !== 1 || schedule.timeOfDay[0] !== m.clock || schedule.when?.length) ||
            link && (link.kind !== relation || !anchor || link.sourceRange.start !== anchor.start || link.sourceRange.end !== anchor.end ||
              link.from !== i + from - 1 || link.to !== i + from)) return false;
      }
      return true;
    }
  };
}
