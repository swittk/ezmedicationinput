import { licensesTrailingEventOffset } from "./event-lexicon";
import { EVENT_CONSTITUENT_PHRASE_RULE, openEventDisplacement, sharedDaypartMeal, timedAccompaniment } from "./event-constituents";
import { anatomicalRecipientParts, completeIndication, eventCalendarTargetMatches, markedAdjunctRule, parallelPositions, parallelMeasuredChoice, postposedNeed, scalarCountAt, selectedRouteDaughter, selectedTimeDaughter, selectsAnatomicalSite, terminalDelimiter } from "./utterance";
import { isPerDoseMarker, normalizeTokenLower } from "./lexical-classes";
import { selectedActionOrigin, unannotatedCoordinatedArgument } from "./action-binding";
import { equalEventComplement } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, type AdviceFrame } from "../types";
import type { HpsgClauseContext } from "./rule-context";
import type { CanonicalChoice } from "../canonical/course";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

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
  local: boolean, requireTypedNominal: boolean): boolean {
  const event = reading.cont.eventSelections?.[0];
  // On selection by an administration head the very same Activity
  // becomes a schedule. Require the owner, complement and offset.
  const activity = local && owner && event?.representation === "instruction" &&
    reading.head.schedule?.activityTiming?.length === 1 && actual.head.schedule?.attachmentClass === "administration";
  if (event && !actual.cont.eventSelections?.some(selected => {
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
  const selected = actual.head.schedule;
  return !schedule || !!selected && Object.keys(schedule).every(key =>
    activity && key === "attachmentClass" || schedule[key as keyof typeof schedule] === undefined ||
    (key === "sourceRanges" ? schedule.sourceRanges!.every(r =>
      selected.sourceRanges?.some(source => r.start === source.start && r.end === source.end)) :
      equalStructuredValues(selected[key as keyof typeof schedule], schedule[key as keyof typeof schedule])));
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
      if (sign.warnings?.length || sign.consumedTokenIndices.length !== end - start) return;
      readings.push(sign);
    }
    // A neutral introducer is a real daughter. It can join only the same
    // governor's immediately following measured Amount, never a free noun.
    if (!readings.length && owner && !amount && introducedAt === undefined &&
        end === start + 1 && isPerDoseMarker(normalizeTokenLower(context.tokens[start]))) {
      for (const { sign } of row) {
        if (!sign || sign.synsem.cont.eventSyntax?.kind === "modifier") continue;
        if (sign.type !== "connector-sign" || sign.warnings?.length ||
            sign.consumedTokenIndices.length !== 1 || sign.synsem.cont.instructionRelationMarkers?.length) return;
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
  if (introducedAt !== undefined) {
    const binding = amount.synsem.head.dose?.actionBinding;
    if (amount.span.start !== introducedAt || !binding || selectedActionOrigin(binding.frame) !== owner ||
        binding.argument?.span?.start !== amount.tokens[0].sourceStart ||
        binding.argument.span.end !== amount.tokens[amount.tokens.length - 1].sourceEnd) return;
  }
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
      let root: HpsgSign | undefined;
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
  openSite?: boolean;
  groupBound?: HpsgSign;
  sharedBound?: HpsgSign;
  prn?: HpsgSign;
}

type Boundary = "coordination" | "alternative" | "independent" | "sequence" | "adjacent";

/** A bare numeral can also be part of a measured Event. Ask the
 * ordinary Event construction to discharge that argument. Competing
 * head or nominal selections stay on the agenda. */
function measuredActivity(context: HpsgClauseContext, starts: Daughters, measure: HpsgSign) {
  const rule = EVENT_CONSTITUENT_PHRASE_RULE;
  let result: HpsgSign | undefined;
  for (const { sign } of starts[measure.span.end] ?? []) {
    if (!sign || sign.type !== "event-head-sign") continue;
    const head = rule.combine(context, measure, sign);
    if (!head) continue;
    for (const { sign: noun } of starts[head.span.end] ?? []) {
      if (!noun || noun.synsem.cont.eventSyntax?.kind !== "nominal") continue;
      const phrase = rule.combine(context, head, noun);
      if (!phrase) continue;
      if (result || !phrase.synsem.head.schedule?.activityTiming) return;
      result = phrase;
    }
  }
  return result;
}

function accompaniesTime(first: HpsgSign, next: HpsgSign): boolean {
  const left = first.synsem.cont.eventSelections, right = next.synsem.cont.eventSelections;
  return left?.length === 1 && right?.length === 1 && timedAccompaniment(left[0], right[0]);
}

function atClauseEnd(starts: Daughters, end: number, limit: number): boolean {
  return end === limit || !!starts[end]?.length &&
    starts[end]!.every(row => row.sign && terminalDelimiter(row.sign) && row.sign.span.end === limit);
}

function lexicalArguments(context: HpsgClauseContext, starts: Daughters, begin: number, unify?: HpsgPhraseRule<HpsgClauseContext>) {
  const { limit } = context;
  const members: Administration[] = [];
  let independentCadence = false, bounded: boolean | undefined, calendar: boolean | undefined;
  let mixed = false, groupedCalendar = false, partition = false, sharedAmount = false;
  let openCourse: HpsgSign | undefined;
  let at = begin, marker: HpsgSign | undefined, relation: Boundary | undefined;
  function opensMember(start: number): boolean {
    return !!starts[start]?.some(d => d.sign?.synsem.head.method || d.sign?.synsem.head.dose?.unit);
  }
  for (;;) {
    const member: Administration = { start: at, end: at, marker, link: relation, daughters: [] };
    let dose: HpsgSign | undefined, time: HpsgSign | undefined, homograph: HpsgSign | undefined;
    let duration = false, days = false, site = false, route = false;
    while (at < limit) {
      const row = starts[at];
      if (!row) return;
      let actual: HpsgSign | undefined;
      for (const { sign } of row) {
        if (!sign) continue;
        const { head, valence } = sign.synsem;
        if (!head.method && !head.dose && !head.route && !head.schedule && !valence.site && !valence.prn) continue;
        // An independent cadence can contain a shorter frequency
        // projection. Do not discard a second full lexical reading.
        if (actual?.synsem.head.schedule && head.schedule && actual.span.end !== sign.span.end) {
          const a = actual.synsem.head.schedule, b = head.schedule;
          if (!a.frequency || a.frequency !== b.frequency || a.period !== b.period || a.periodUnit !== b.periodUnit) return;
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
        if (actual) return;
        actual = sign;
      }
      const offset = unify && dose && !time && actual?.synsem.head.dose && !actual.synsem.head.dose.unit &&
        row.find(d => d.sign?.type === "event-measure-sign")?.sign;
      if (offset) actual = measuredActivity(context, starts, offset) ?? actual;
      // Within a choice the last measured Day can take a Course
      // before or after it joins the alternatives. Keep both edges
      // live. Additive lists retain their normal parallel bounds.
      if (!time && days && dose && !bounded && !duration && !partition &&
          (mixed || relation === "alternative") && actual?.synsem.head.schedule?.duration) {
        time = member.daughters.find(d => d.synsem.head.schedule?.dayOfWeek?.length);
        if (time) openCourse = actual;
      }
      if (time && dose && (actual?.synsem.head.method || actual?.synsem.head.dose?.unit)) break;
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
        else if (schedule && !(calendar && schedule.dayOfWeek || bounded && schedule.duration) ||
            !calendar && !actual && starts[at + 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek) ||
            actual?.synsem.valence.prn && !member.owner && !independentCadence) break;
      }
      // A separate weekday introducer is consumed by the same native
      // adjacency production. It cannot stand for a competing link.
      if (!actual && starts[at + 1]?.some(d => d.sign?.synsem.head.schedule?.dayOfWeek))
        actual = row.find(d => d.sign?.type === "connector-sign" && d.sign.span.end === at + 1 &&
          !d.sign.synsem.cont.coordinationMarker && !d.sign.synsem.cont.instructionRelationMarkers)?.sign;
      if (!actual) break;
      const { head, valence, cont } = actual.synsem;
      const event = cont.eventSelections?.[0];
      const activity = unify && member.owner && event?.representation === "instruction" && event.daughters.length === 1 &&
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
        if (unify && !dose && row.some(d => d.sign?.type === "connector-sign" && d.sign.span.end < actual!.span.end))
          member.openSite = true;
      } else if (actual.type !== "connector-sign") {
        if (route || !head.route?.sourceRange) return;
        route = true;
      }
      const end = actual.span.end;
      if (actual.consumedTokenIndices.length !== end - at) return;
      for (let i = at; i < end; i++) for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const s = sign.synsem;
        // An inner verb can spell the coded nominal itself. The bare
        // patient text through a following coordinator cannot realize
        // its signed right operand. Preserve all other readings.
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
        // A relative Site predicate can reach into the following
        // Amount. It cannot also consume that measured head's numeral.
        if (unify && valence.site && s.cont.sitePredicate && sign.span.end > end && member.owner &&
            !sign.warnings?.length && !sign.selectedScheduleDaughters?.length && !s.nonlocal?.scopeRequirements?.length &&
            starts[end]?.some(({ sign: next }) => {
              if (!next || sign.span.end >= next.span.end) return false;
              const dose = next.synsem.head.dose;
              return dose?.unit && dose.actionBinding &&
                selectedActionOrigin(dose.actionBinding.frame) === member.owner;
            })) continue;
        // Duration numerals and the unit constituent of a fractional
        // Amount are not further independently measured administrations.
        if (sign !== actual && s.head.dose && !(head.schedule?.duration && !s.head.dose.unit ||
            head.dose?.unit && !s.head.dose.actionBinding && s.head.dose.unit === head.dose.unit &&
            sign.span.end === end && i > at)) return;
        if (sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
            s.nonlocal?.scopeRequirements?.length || s.cont.coordinationMarker || s.cont.eventSyntax?.kind === "connector" ||
            s.cont.guard || s.cont.condition || s.valence.prn && !valence.prn || s.valence.instructionCondition ||
            sign !== actual && (s.head.method || s.valence.instructionActions?.length ||
              s.valence.site && !valence.site || s.head.schedule && !head.schedule && sign !== homograph ||
              s.head.route && !valence.site && !head.dose)) return;
      }
      at = end;
      if (member.groupBound) break;
      // Close a governed list inside the argument with its real
      // coordinator. An alternative is still a separate choice.
      if (unify && head.schedule?.dayOfWeek) {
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
        const previous = members[members.length - 1];
        member.antecedent = previous.antecedent ?? previous;
        if (!member.antecedent.daughters.some(d => d.synsem.head.dose?.unit)) return;
        time = actual;
        if (previous.time!.synsem.head.schedule?.dayOfWeek || member.daughters.length > 1) sharedAmount = true;
        break;
      }
    }
    // A second signed Time can supply its own Calendar but share the
    // preceding Amount. Keep its Site, marker and temporal daughters
    // live for the ordinary utterance productions.
    if (time && !member.antecedent && !dose && !member.owner && relation === "alternative" &&
        (time.synsem.head.schedule?.timeOfDay?.length || time.synsem.head.schedule?.when?.length)) {
      const previous = members[members.length - 1];
      member.antecedent = previous.antecedent ?? previous;
      if (!member.antecedent.daughters.some(d => d.synsem.head.dose?.unit)) return;
      sharedAmount = true;
    }
    // A weekday can be the only temporal argument of a measured
    // position. Resolve this after the local daughters so a following
    // Clock or duration retains its normal attachment competition.
    if (!time && days && dose) time = member.daughters.find(d => d.synsem.head.schedule?.dayOfWeek?.length);
    if (!time || !member.antecedent && !dose && !(site && member.owner)) return;
    if (homograph) {
      const a = homograph.synsem.head.schedule!, b = time.synsem.head.schedule!;
      if (!a.frequency || !b.period || a.period === b.period && a.periodUnit === b.periodUnit &&
          (!b.frequency || a.frequency === b.frequency)) return;
    }
    // A single trailing bound or day can range over the full coordination.
    if (bounded !== undefined && duration !== bounded || calendar !== undefined && days !== calendar) return;
    bounded = duration; calendar = days;
    const binding = dose?.synsem.head.dose!.actionBinding;
    if (dose && (binding ? selectedActionOrigin(binding.frame) !== member.owner : member.owner)) return;
    member.end = at;
    member.time = time;
    members.push(member);
    if (member.prn || member.daughters.some(d => d.synsem.valence.temporal?.recurrenceRanges?.length ||
        d.synsem.head.schedule?.frequency)) independentCadence = true;
    marker = undefined;
    for (const { sign } of starts[at] ?? []) {
      if (!sign || sign.type !== "connector-sign") continue;
      const link = sign.synsem.cont.coordinationMarker;
      const actions = sign.synsem.cont.instructionRelationMarkers;
      const step = actions?.length === 1 && actions[0].kind === AdviceRelation.Then ? actions[0] : undefined;
      let kind: Boundary;
      if (link?.sourceRange && !link.implicit)
        kind = link.coordination === "disjunction" ? "alternative" : "coordination";
      else if (step && opensMember(sign.span.end))
        kind = !step.implicit ? "sequence" : link?.implicit ? "adjacent" : "independent";
      else continue;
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
      if (at === limit || !opensMember(at)) break;
      if (relation && relation !== "adjacent") {
        bounded = calendar = undefined;
        independentCadence = false;
        mixed = partition = true;
      }
      relation = "adjacent";
      continue;
    }
    for (const { sign } of starts[at]!) if (sign && sign !== marker &&
        (sign.span.end !== marker.span.end || sign.type !== "event-coordinator-sign")) return;
    at = marker.span.end;
  }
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
  if (!partition && ((phases || relation === "adjacent" && !unify) && at < limit || members[members.length - 1].groupBound)) return;
  // Keep every bracketing when links vary inside one coordination.
  if (partition && members.some((m, i) => m.antecedent || m.openSite ||
      m.link === "alternative" && members[i + 1]?.link === "coordination" ||
      m.link === "coordination" && members[i + 1]?.link === "alternative")) return;
  return { members, relation, mixed, partition, openAttachments, competingChoices, end: at };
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
      if (head.dose?.unit && head.dose.actionBinding && selectedActionOrigin(head.dose.actionBinding.frame) === member.owner)
        member.daughters.push(sign);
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
    if (sign.type === "connector-sign" && (cont.coordinationMarker || cont.instructionRelationMarkers))
      marker = sign;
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
        if (!c?.sourceRange) return;
        link = c.implicit ? "adjacent" : c.coordination === "disjunction" ? "alternative" : "coordination";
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
        previous.time = time;
        previous.daughters.push(time);
      }
      previous.end = sign.span.end;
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
  const rows = starts[at];
  if (!rows?.length) return;
  let schedule: HpsgSign | undefined;
  for (const { sign } of rows) {
    if (sign?.type !== "schedule-sign") continue;
    if (schedule || !sign.synsem.head.schedule?.duration || !sign.synsem.head.schedule.durationUnit) return;
    schedule = sign;
  }
  if (!schedule) return;
  const limit = schedule.span.end, bounds = schedule.synsem.valence.temporal?.durations;
  if (bounds?.length !== 1 || bounds[0].kind !== "duration" ||
      bounds[0].sourceRange.start !== context.tokens[at].sourceStart ||
      bounds[0].sourceRange.end !== context.tokens[limit - 1].sourceEnd) return;
  // A signed Amount, cadence or Clock may carry a local course
  // even when the Method is elided in this conjunct.
  const { head, valence } = daughter.synsem;
  const closedSite = site && frame && frame.args.every(a => a.span && a.span.end <= bounds[0].sourceRange.start) &&
    !daughter.synsem.cont.eventSelections?.some(openEventDisplacement);
  const independent = closedSite || (head.dose?.unit || valence.temporal?.independentCadence && head.schedule?.period ||
    valence.temporal?.clocks?.length === 1 && head.schedule?.timeOfDay?.length === 1) &&
    (!frame || frame.span.end <= context.tokens[daughter.span.start].sourceStart &&
      frame.args.every(a => a.role === AdviceArgumentRole.Amount));
  const duration = frame?.args.find(a => a.role === AdviceArgumentRole.Duration);
  if (!duration && !independent && frame?.span.end !== bounds[0].sourceRange.end) return;
  const value = schedule.synsem.head.schedule!.duration;
  const selection = daughter.synsem.cont.eventSelections?.[0];
  if (duration) {
    if (duration.span?.start !== bounds[0].sourceRange.start || duration.span.end !== bounds[0].sourceRange.end ||
        duration.quantity?.value !== value || duration.quantity?.unit !== schedule.synsem.head.schedule!.durationUnit) return;
  } else if (!independent) {
    // A temporal argument can cover both the Event and the following
    // measure. Keep any licensed displacement in competition below.
    if (!selection || !daughter.synsem.head.schedule?.when?.length || !openEventDisplacement(selection) || !frame?.args.some(a =>
        a.role === AdviceArgumentRole.Time && a.span?.end === frame.span.end &&
        a.span.start < bounds[0].sourceRange.start && a.normalized === daughter.synsem.head.schedule?.when?.[0])) return;
  }
  for (let i = at; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.span.end > limit || sign.warnings?.length || sign.selectedScheduleDaughters ||
        sign.synsem.nonlocal?.scopeRequirements?.length) return;
    if (sign === schedule || duration && sign.type === "procedure-duration-sign" && i === at && sign.span.end === limit &&
        sign.synsem.valence.nominalArgument === duration) continue;
    const dose = sign.synsem.head.dose;
    if (sign.type === "dose-sign" && dose && !dose.unit && !dose.actionBinding && !dose.range &&
        !dose.comparator && dose.value === value && sign.span.end < limit) continue;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "measure" && selection && openEventDisplacement(selection) &&
        licensesTrailingEventOffset(syntax.quantity)) return;
    if (syntax?.kind !== "modifier" && syntax?.kind !== "measure") return;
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
  // including their own Calendar. Keep a common duration outside.
  for (let i = end; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (sign?.synsem.valence.instructionWithholding?.some(
        h => h.target.when?.length && !h.requiresNegation && !h.adviceOnly)) targeted = true;
    // A Time, quantity or PRN may still modify an earlier member.
    // Keep both attachment orders, but a partial winner cannot certify
    // independence while leaving that argument outside its coverage.
    if (sign && (sign.synsem.valence.temporal || sign.synsem.valence.prn))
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
  let anatomicalDomain = false;
  if (closed && unify && mixed && !width && !phases && !begin && end < limit) {
    for (let i = end; i < limit && !anatomicalDomain; i++) for (const { sign } of starts[i] ?? []) {
      for (const candidate of sign?.synsem.valence.instructionWithholding ?? []) {
        const target = candidate.target;
        if (!target.site || target.members || target.quantifier || target.clockWindow ||
            target.durationBounded || target.hasUnconsumedSource || target.allocationUnresolved ||
            candidate.adviceOnly || candidate.calendarAdviceOnly || candidate.requiresNegation) continue;
        let recipients = 0;
        for (const member of members) {
          const site = member.daughters.find(d => d.synsem.valence.site)?.synsem.valence.site;
          const parts = site && anatomicalRecipientParts(site);
          if (parts?.some(part => selectsAnatomicalSite(target.site!, part))) recipients++;
        }
        if (recipients > 1) { anatomicalDomain = true; break; }
      }
    }
  }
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
      if (!clinical?.condition || !target?.site || target.members || target.clockWindow ||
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
        origin, action, residual, retainedAdvice: new Set<AdviceFrame>(), covered: 0, unresolved: 0 };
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
          } else if (projected?.some(entry => witness.predicates.some(p => entry.condition.predicateDaughter === p))) {
            if (witness.predicates.length !== 1) return false;
            // Complete native incidence can establish that no actual Clock
            // matches. Retain the authored scope as unresolved advice, never
            // as a restriction on an otherwise unrelated administration.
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
            if (!target.timeOfDay?.length || !pending?.allocationUnresolved || retained?.condition ||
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
    for (const { covered, unresolved, residual, retainedAdvice } of allocations) {
      if ((covered ? unresolved !== 0 : unresolved !== 1) || residual.size !== retainedAdvice.size) return false;
    }
    return true;
  }
  /** The admitted local origins exhaust the source. No later scope,
   * lexical consumer or coarse feature allowance can create another slot. */
  function fixedRankDaughters(signs: readonly HpsgSign[], terminalScope = false): boolean {
    if (!lexical || begin || intro || width || phases || partition || competing ||
        signs.length !== members.length || signs.length < 2 ||
        !terminalScope && end < limit && !atClauseEnd(starts, end, limit))
      return false;
    const owners = new Set<AdviceFrame>();
    for (let i = 0; i < signs.length; i++) {
      const sign = signs[i], { head, valence, cont } = sign.synsem, source = members[i];
      if (sign.span.start !== source.start || sign.span.end !== source.end ||
          sign.consumedTokenIndices.length !== source.end - source.start ||
          source.openSite || source.antecedent || source.groupBound || source.sharedBound || source.prn ||
          i > 0 && (!source.marker || source.link !== "alternative" && source.link !== "coordination")) return false;
      const dose = head.dose, time = head.schedule, owner = valence.instructionActions?.[0];
      if (!owner || valence.instructionActions?.length !== 1 || owner.polarity || owner.modality ||
          !dose?.unit || !dose.actionBinding || dose.actionBinding.preparation ||
          selectedActionOrigin(dose.actionBinding.frame) !== source.owner ||
          selectedActionOrigin(owner) !== source.owner || owners.has(source.owner!) ||
          head.method?.headClass !== "administration" || head.method.procedureHead || !head.route ||
          !time?.timeOfDay?.length || time.timeOfDay.length !== 1 ||
          Object.keys(time).some(key => key !== "timeOfDay" && key !== "sourceRanges" && key !== "attachmentClass") ||
          !valence.site || valence.site.coordination || valence.prn || valence.instructions?.length ||
          valence.patientInstruction || valence.instructionCondition || valence.instructionWithholding?.some(h => !h.requiresNegation) ||
          cont.clauseKind !== "administration" || cont.guard || cont.condition ||
          cont.scopedAdministrations?.length || cont.clinicalAdjunct || cont.eventSelections?.length ||
          cont.instructionRelationMarkers?.length || cont.regimenAdjustment || cont.utterance ||
          sign.synsem.nonlocal?.scopeRequirements?.length) return false;
      owners.add(source.owner!);
    }
    return true;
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

  function selectedTerminalModifiers(unify: HpsgPhraseRule<HpsgClauseContext>) {
    if (!lexical || begin || intro || width || partition || phases) return [];
    const scoped: HpsgSign[] = [];
    const completes = (at: number): boolean => at === limit || !!starts[at]?.some(leaf => leaf.sign &&
      leaf.sign.span.end === limit && terminalDelimiter(leaf.sign));
    const boundaries: Array<HpsgSign | undefined> = [undefined];
    for (const { sign } of starts[end] ?? []) if (sign && terminalDelimiter(sign)) boundaries.push(sign);
    for (const boundary of boundaries) {
      for (const row of starts[boundary?.span.end ?? end] ?? []) {
        const guard = row.sign;
        if (!guard?.synsem.valence.instructionCondition?.clinicalCondition) continue;
        // A native antecedent can own a genuine consequent marker.
        // Evaluate both observed local routes if a registered one exists.
        const heads = [guard];
        for (const link of starts[guard.span.end] ?? []) {
          const connector = link.sign;
          if (!connector) continue;
          const ports = connector.synsem.cont.instructionRelationMarkers;
          // An explicit consequent port is local only through the actual
          // native signed predicate and consequent, never an outer cut.
          const localPort = connector.type === "connector-sign" && ports?.length === 1 &&
            ports[0].kind === AdviceRelation.Then && !ports[0].implicit;
          if (!localPort && !terminalDelimiter(connector)) continue;
          const signed = unify.combine(context, guard, connector);
          if (signed?.synsem.valence.instructionCondition) heads.push(signed);
        }
        for (const pending of heads) for (const choice of starts[pending.span.end] ?? []) {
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
              for (const { sign } of starts[current.span.end] ?? []) {
                if (!sign || sign.span.end <= current.span.end || terminalDelimiter(sign)) continue;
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
                if (!direction && !condition?.clinicalCondition &&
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
          for (const consequent of completed) {
            const closed = unify.combine(context, pending, consequent);
            if (!closed) continue;
            const marked = boundary ? markedAdjunctRule().combine(context, boundary, closed) : closed;
            const c = marked?.synsem.cont.clinicalAdjunct;
            if (!marked) continue;
            if (openRelations.has(consequent) && !retainedAdviceOnly(marked)) return [];
            if (boundary && retainedAdviceOnly(marked) && marked.consumedTokenIndices.length === marked.span.end - marked.span.start) {
              if (scoped.length && scoped[0].span.end !== marked.span.end) return [];
              if (!scoped.some(x => equalStructuredValues(x.synsem, marked.synsem))) scoped.push(marked);
              continue;
            }
            if (!c?.condition) continue;
            const target = c.conditionTarget;
            if (target?.site ? !anatomicalDomain : !target?.timeOfDay?.length) continue;
            // A real competing completed scope with additional requirements
            // makes this effect open; leave the unrestricted family intact.
            if (marked.consumedTokenIndices.length !== marked.span.end - marked.span.start ||
                !target || target.sourceActionRanges?.length !== 1 ||
                Object.keys(target).some(key => key !== "site" && key !== "sourceActionRanges" && key !== "timeOfDay") ||
                target.timeOfDay && !target.timeOfDay.length ||
                !marked.synsem.cont.scopedAdministrations?.length ||
                marked.synsem.valence.instructionActions?.length !== 1 ||
                marked.synsem.cont.eventSelections?.length || marked.synsem.valence.prn ||
                marked.synsem.nonlocal?.scopeRequirements?.length) return [];
            const selected = marked.synsem.cont.scopedAdministrations[0].condition;
            if (!selected.predicateDaughter || selected.boundWithholdingActions?.length !== 1) return [];
            if (scoped.length && scoped[0].span.end !== marked.span.end) return [];
            if (!scoped.some(x => equalStructuredValues(x.synsem, marked.synsem))) scoped.push(marked);
          }
        }
      }
    }
    return scoped;
  }

  // A provisional set of independent operands leaves all elided
  // positions and their attachment order on the ordinary agenda.
  const admittedLocals = () => attachments || domain.provisional?.boundsOnly ? undefined : domain.provisional;
  const domain = {
    provisional: undefined as { signs: HpsgSign[]; fixedRankProducer?: string; rankBasis?: readonly HpsgSign[]; scopeEnd?: number; scopeBodyStart?: number; localRankHeads?: ReadonlySet<HpsgSign>; boundsOnly?: boolean; supplies: typeof supplies; discard(): void } | undefined,
    complete(unify: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
      if (!closed || attachments && begin) return;
      let root: HpsgSign | undefined;
      // A choice between bare Calendars is local to its measured
      // antecedent. With no outer disjunction the remaining links
      // are homogeneous. Only the continuation needs both scopes.
      const operands: HpsgSign[] | undefined =
        attachments || competing || mixed && !members.some(m => m.antecedent) ? [] : undefined;
      const admission = operands || begin || end < limit ? admitLocal : undefined;
      for (let i = 0; i < members.length; i++) {
        const member = members[i];
        if (attachments ? !independentOperand(member) : member.openSite) continue;
        let local: HpsgSign | undefined;
        for (const daughter of member.daughters) {
          local = local ? unify.combine(context, local, daughter, admission) : daughter;
          if (!local) return;
        }
        if (!local) return;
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
        // Retain both attachment orders. The last local member may
        // select the continuation, or the complete prefix may do so.
        // Neither attachment is made here. Failure of the full source
        // proof releases both operands through ordinary chart rewind.
        if (root && members[i].end === end && end < limit) {
          domain.provisional = { signs: [root, local], supplies, discard() { domain.provisional = undefined; } };
          return;
        }
        if (!root) root = local;
        else {
          const pending = member.marker ? utterance.combine(context, member.marker, local) : local;
          root = pending && utterance.combine(context, root, pending);
          if (!root) return;
        }
      }
      if (operands) {
        const terminal = fixedRankDaughters(operands, true) ? selectedTerminalModifiers(unify) : [];
        let rankBasis: readonly HpsgSign[] | undefined;
        if (terminal.length) {
          const body = (fromRight: boolean): HpsgSign | undefined => {
            let joined: HpsgSign | undefined = operands[fromRight ? operands.length - 1 : 0];
            for (let turn = 1; turn < operands.length && joined; turn++) {
              const i = fromRight ? operands.length - 1 - turn : turn;
              const marker = members[fromRight ? i + 1 : i].marker!;
              const pending = utterance.combine(context, marker, fromRight ? joined : operands[i]);
              joined = pending && utterance.combine(context, fromRight ? operands[i] : joined, pending);
            }
            return joined;
          };
          const evaluate = (joined: HpsgSign, modifier: HpsgSign): HpsgSign | undefined => {
            const scoped = utterance.combine(context, joined, modifier);
            const owns = (root: HpsgSign) => ownsPartition(root) ||
              ownsAdvisoryProjection(root, joined, modifier) || ownsClockProjection(root, joined, modifier);
            if (!scoped || !owns(scoped)) return;
            if (scoped.span.end === limit) return scoped;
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
            if (a && b && x && y && (retainedAdviceOnly(modifier) || x.adjuncts?.length === 1 && y.adjuncts?.length === 1) &&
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
            // The scope's actual signed witness closes over the complete
            // fixed recipients, not independently inside every suffix.
            witnessedScalarScope = terminal.every(sign => {
              const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
              return target && !target.site && target.timeOfDay?.length === 1;
            });
          }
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
            // Nested predicates are a complete rank witness for this
            // terminal scope, not a proof of one ordinary daughter path
            // through the body of the recipient program.
            boundsOnly: terminal.some(sign => {
              const scopes = sign.synsem.cont.scopedAdministrations;
              const bound = scopes?.[0]?.condition.boundWithholdingActions?.[0];
              if ((scopes?.length ?? 0) > 1) return true;
              if (!bound) return false;
              // One authored Action can have both an executable
              // allocation and an advice-only projection. The rank
              // proof does not authorize replacing native body receipts.
              const origin = selectedActionOrigin(bound);
              return rankBasis.some(root => root.synsem.cont.utterance?.members.some(row =>
                row.synsem.cont.scopedAdministrations?.some(scope =>
                  !scope.condition.boundWithholdingActions?.length &&
                  scope.condition.frames.some(frame => selectedActionOrigin(frame) === origin))));
            }) }
          : fixedRankDaughters(operands) ? { fixedRankProducer: utterance.id } : {}),
          supplies, discard() { domain.provisional = undefined; witnessedScalarScope = false; } };
        return;
      }
      // An initial modifier selects the whole coordination. Its actual
      // scope and any surrounding instruction remain ordinary deductions.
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
    adjacent: !!closed && !partition && relation === "adjacent",
    admits(start: number, stop: number): boolean {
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
