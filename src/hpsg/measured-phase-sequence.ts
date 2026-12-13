import { ownsSealedIndication } from "./sealed-indication";
import { compileDaughterPlan, DaughterRelationIndex } from "./daughter-relation";
import { hardConditionDelimiter } from "./action-scope";
import { hasAdviceArgumentFacts } from "../advice";
import { AdviceArgumentRole, AdviceRelation } from "../types";
import { disjointBodySiteSelections } from "../body-site-target";
import { equalStructuredValues } from "../stable-structure";
import { joinIndependentOperands, orderedIntervals } from "./closed-native-product";
import { ownedClinicalSourceRanges, sourceLength } from "./chart";
import { INSTRUCTION_LEADING_SEPARATORS, MEAL_TIMING_BY_RELATION } from "./lexical-classes";
import { EVENT_CONSTITUENT_PHRASE_RULE, isCalendarGovernor } from "./event-constituents";
import { selectedActionOrigin } from "./action-binding";
import { defersScheduleAtBoundary, inheritedPosition, admitsSequenceCadence, blocksTimeInheritance, postposedNeed, terminalDelimiter } from "./utterance";
import type { HpsgUtteranceMember } from "./utterance-model";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Lexicon = readonly (readonly { readonly sign?: HpsgSign }[] | undefined)[];
type Production = HpsgPhraseRule<HpsgClauseContext>;

function openScope(sign: HpsgSign): boolean {
  const { cont, valence, nonlocal } = sign.synsem;
  return !!(sign.warnings?.length || nonlocal?.scopeRequirements?.length || cont.guard || cont.condition ||
    cont.utterance || valence.instructionCondition || valence.prn || valence.instructionSiteEllipsis);
}

function explicitLinks(context: HpsgClauseContext, starts: Lexicon, parallel: boolean): HpsgSign[] | undefined {
  const { limit } = context;
  const links: HpsgSign[] = [];
  for (let start = 1; start < limit - 1; start++) {
    for (const { sign } of starts[start] ?? []) {
      const relation = sign?.synsem.cont.instructionRelationMarkers;
      if (sign?.type !== "connector-sign" || openScope(sign)) continue;
      const marker = sign.synsem.cont.coordinationMarker;
      if (parallel ? marker?.coordination !== "conjunction" || marker.implicit || relation?.length :
          relation?.length !== 1 || relation[0].kind !== AdviceRelation.Then || relation[0].implicit || marker) continue;
      const previous = links[links.length - 1];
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

interface PhaseExtent {
  start: number;
  end: number;
  replacement?: HpsgSign;
  reference?: HpsgSign;
  exception?: HpsgSign;
  indicated?: HpsgSign;
  need?: HpsgSign;
  openNeed?: { start: number; end: number; readings: HpsgSign[]; typed: boolean };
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

function clockPosition(sign: HpsgSign): boolean {
  return sign.synsem.head.schedule?.timeOfDay?.length === 1 && sign.synsem.valence.temporal?.clocks?.length === 1;
}

function phaseExtent(starts: Lexicon, start: number, end: number, last: boolean, parallel: boolean): PhaseExtent | undefined {
  let replacement: HpsgSign | undefined, reference: HpsgSign | undefined, alternatives: HpsgSign[] | undefined;
  let weekdayChoice: HpsgSign | undefined;
  let indicated: HpsgSign | undefined, exception: HpsgSign | undefined, need: HpsgSign | undefined;
  let opaqueNeedEnd: number | undefined;
  let openNeed: PhaseExtent["openNeed"];
  let amount: HpsgSign | undefined, method: HpsgSign | undefined;
  let amounts: HpsgSign[] | undefined;
  const timings: HpsgSign[] = [], bounds: HpsgSign[] = [], routes: HpsgSign[] = [], sites: HpsgSign[] = [];
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont } = sign.synsem;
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
    if (openNeed && i === openNeed.start && openNeed.readings.indexOf(sign) >= 0) continue;
    if (!parallel && amounts && !reference && (valence.prn || valence.instructionCondition)) {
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
        const readings: HpsgSign[] = [];
        let short = false, full = false, typed = false;
        for (const { sign: guard } of starts[i] ?? []) {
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
        openNeed = { start: i, end: contentEnd, readings, typed };
        continue;
      }
      if (candidate.span.end > end || sign.span.end > candidate.span.end && sign.span.end !== opaqueNeedEnd ||
          need && candidate !== need) return;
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
    }
    if (head.schedule?.timingReference === "previous") {
      if (parallel || !start || reference || !head.schedule.sourceRanges?.length) return;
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
      if (i !== start || sign.type !== "method-sign" || valence.instructionActions.length !== 1 ||
          head.method?.headClass !== "administration" || valence.instructionActions[0].polarity ||
          valence.instructionActions[0].modality || method && method !== sign) return;
      method = sign;
    }
    if (sign.type === "dose-sign" && head.dose?.unit) {
      if (head.dose.actionBinding?.preparation || head.dose.unresolvedAmount || head.dose.clinicalQuantity) return;
      const prior = amounts?.[amounts.length - 1] ?? amount;
      if (!prior) amount = sign;
      else if (prior.span.end === sign.span.end) {
        if (prior.synsem.head.dose!.unit !== head.dose.unit || i === prior.span.start && sign !== prior) return;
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
    if (schedule.duration !== undefined) bounds.push(sign);
    if (sign === reference || schedule.period || schedule.frequency || schedule.when || schedule.timeOfDay || schedule.dayOfWeek) timings.push(sign);
  }
  if (parallel) {
    if (!sites.length || !amount) return;
    const daughters = [amount, ...sites, ...routes, ...timings, ...bounds];
    if (method) daughters.push(method);
    for (let i = start; i < end; i++)
      if (!daughters.some(d => d.span.start <= i && i < d.span.end)) return;
  } else if (!start && (!amount || !timings.length)) return;
  if (!parallel && (!amount || !timings.length)) {
    if (!start || method || routes.length || sites.length || !amount && !timings.length) return;
    // The overt daughters must exhaust an elliptical phase. A separate
    // direction, head or target can change the antecedent it selects.
    const daughters = amount ? [amount, ...bounds] : [...timings, ...bounds];
    for (let i = start; i < end; i++)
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
  return { start, end, replacement, reference, exception, indicated, need, openNeed, alternatives, weekdayChoice, amount, amounts, markedTimes, positionMarkers, method,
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
    group?: readonly HpsgUtteranceMember[], groupedAlternative = false): boolean {
  const governor = group?.[0].synsem ?? synsem;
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
          (!part.reference || !blocksTimeInheritance(synsem) || timing.when?.length || timing.timeOfDay?.length)) return false;
    }
  }
  const { dose, schedule } = synsem.head, wanted = part.amount?.synsem.head.dose;
  const ranges = part.amount?.synsem.valence.temporal?.doseRanges;
  if (synsem.cont.utterance || synsem.cont.coordinationMarker || synsem.nonlocal?.scopeRequirements?.length ||
      !schedule && (part.timings.length || part.bounds.length)) return false;
  if (!groupedAlternative && part.alternatives?.some(link => !synsem.cont.eventSelections?.some(event =>
      event.start < link.span.start && event.end > link.span.end))) return false;
  if (wanted) {
    if (!dose || dose.unit !== wanted.unit || dose.value !== wanted.value || dose.comparator !== wanted.comparator ||
        !equalStructuredValues(dose.range, wanted.range) || !ranges?.length ||
        !ranges.every(r => (synsem.valence.temporal?.doseRanges ?? governor.valence.temporal?.doseRanges)?.some(a => a.start === r.start && a.end === r.end))) return false;
  } else if (dose !== previous?.head.dose || synsem.valence.site !== previous?.valence.site ||
      previous && (synsem.head.method !== previous.head.method || synsem.head.route !== previous.head.route)) return false;
  if (!parallel && !part.timings.length && previous) {
    const antecedent = previous.head.schedule;
    if (!antecedent || !antecedent.frequency && !antecedent.period && !antecedent.when?.length &&
        !antecedent.timeOfDay?.length && !antecedent.dayOfWeek?.length) return false;
    for (const key of ["frequency", "frequencyMax", "period", "periodMax", "periodUnit", "when",
      "timeOfDay", "dayOfWeek", "offset"] as const)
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
      schedule?.durationUnit === sign.synsem.head.schedule!.durationUnit);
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
  utterance?: Production, adjacent?: Production) {
  const parallel = !context.clinicalCache.explicitPhaseSequence;
  if (parallel && !context.clinicalCache.explicitConjunction) return;
  const selectedLinks = explicitLinks(context, starts, parallel);
  if (!selectedLinks) return;
  const links = selectedLinks;
  const parts: PhaseExtent[] = [], localEnd: number[] = [], markedEnd: number[] = [];
  function signedLocalSchedule(sign: HpsgSign, bounded: boolean): boolean {
    const schedule = sign.synsem.head.schedule;
    if (!schedule || schedule.duration || schedule.dayOfWeek?.length ||
        schedule.timingReference || schedule.eventAlternatives?.length) return false;
    // A recurrence may join this closed phase only where its duration
    // already defines a phase boundary independent of its neighbors.
    if (schedule.period) return bounded && !!schedule.periodUnit &&
      !!schedule.sourceRanges?.length && !schedule.timeOfDay?.length && !schedule.when?.length;
    return clockPosition(sign) && !schedule.when?.length ||
      !schedule.timeOfDay?.length && schedule.when?.length === 1 && schedule.sourceRanges?.length === 1;
  }
  // A measured governor can select one complete coordinated Event
  // list. The Event grammar owns the head, scalar displacement, nominal
  // ellipsis and every link; do not enumerate those views again as doses.
  const localEventProducts = new WeakMap<PhaseExtent, HpsgSign | false>();
  let eventPlan: DaughterRelationIndex<{ sign?: HpsgSign }> | undefined;
  let eventRecipientPlan: DaughterRelationIndex<{ sign?: HpsgSign }> | undefined;
  function composeLocalEvent(left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
    const rule = EVENT_CONSTITUENT_PHRASE_RULE;
    eventPlan ??= new DaughterRelationIndex(compileDaughterPlan(rule, context));
    return eventPlan.admits(left, right) ? rule.combine(context, left, right) : undefined;
  }
  function localEventProduct(part: PhaseExtent): HpsgSign | undefined {
    const known = localEventProducts.get(part);
    if (known !== undefined) return known || undefined;
    const result = buildLocalEventProduct(part);
    localEventProducts.set(part, result ?? false);
    return result;
  }
  function buildLocalEventProduct(part: PhaseExtent): HpsgSign | undefined {
    if (!part.amount || part.amounts || part.routes.length || part.bounds.length !== 1) return;
    const start = part.amount.span.end, end = part.bounds[0].span.start;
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
    if (!head || ambiguous || measure && (hasKind(start, "head") || ambiguous)) return;
    const governor = measure ? composeLocalEvent(measure, head) : head;
    const first = hasKind(head.span.end, "nominal");
    if (!governor || !first) return;
    let current = composeLocalEvent(governor, first);
    const typed = (sign: HpsgSign | undefined, count: number) => {
      const syntax = sign?.synsem.cont.eventSyntax, schedule = sign?.synsem.head.schedule;
      return syntax?.kind === "phrase" && syntax.selection.representation === "schedule" &&
        syntax.selection.daughters.length === count && syntax.selection.daughters.every(d => !!d.nominal.event && !d.unresolved) &&
        schedule?.when?.length === count && !schedule.eventAlternatives?.length;
    };
    let count = 1;
    if (!typed(current, count)) return;
    while (current && current.span.end < end) {
      let link = hasKind(current.span.end, "connector");
      if (!link) return;
      const next = hasKind(link.span.end, "connector");
      if (ambiguous) return;
      if (next) link = composeLocalEvent(link, next);
      if (link?.synsem.cont.eventSyntax?.kind !== "connector" || link.synsem.cont.eventSyntax.coordination !== "conjunction") return;
      const nominal = hasKind(link.span.end, "nominal");
      const tail = nominal && composeLocalEvent(link, nominal);
      current = tail && composeLocalEvent(current, tail);
      if (!typed(current, ++count)) return;
    }
    return count > 1 && current?.span.end === end ? current : undefined;
  }

  function closedPointPhase(part: PhaseExtent): boolean {
    if (!part.method || !part.amount || part.reference || part.replacement || part.exception || part.indicated ||
        part.alternatives?.length && !part.bounds.length || part.weekdayChoice || part.sites.length) return false;
    const dose = part.amount.synsem.head.dose?.actionBinding;
    const head = part.method.synsem.valence.instructionActions?.[0];
    if (!dose || !head || dose.preparation ||
        selectedActionOrigin(dose.frame) !== selectedActionOrigin(head)) return false;
    const atEnd = (at: number) => at === part.end || starts[at]?.some(({ sign: end }) =>
      end?.span.end === part.end && terminalDelimiter(end));
    const local = localEventProduct(part);
    if (local && part.bounds.some(bound => bound.span.start === local.span.end && atEnd(bound.span.end))) return true;
    return part.timings.some(sign => signedLocalSchedule(sign, !!part.bounds.length) && (part.bounds.length
      ? part.bounds.some(bound => bound.span.start === sign.span.end && atEnd(bound.span.end))
      : atEnd(sign.span.end)));
  }
  // A repeated imperative can select its own independently measured
  // Clock. Keep all the native heads and the actual links for the
  // named change, including the ordinary shared-Course competition.
  function openingPositions(end: number) {
    const markers = explicitLinks(context, starts, true)?.filter(sign => sign.span.start < end);
    if (!markers?.length) return;
    const positions: PhaseExtent[] = [];
    let at = 0;
    for (let i = 0; i <= markers.length; i++) {
      const marker = markers[i], stop = marker?.span.start ?? end;
      const position = phaseExtent(starts, at, stop, false, false);
      if (!position || position.amounts || position.alternatives || position.routes.length ||
          !closedPointPhase(position) || !position.timings.some(t => t.synsem.valence.temporal?.clocks?.length) ||
          !position.timings.every(t => signedLocalSchedule(t, !!position.bounds.length))) return;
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
  let opening: ReturnType<typeof openingPositions>;
  for (let i = 0; i <= links.length; i++) {
    const previous = links[i - 1], start = previous?.span.end ?? 0, end = links[i]?.span.start ?? context.limit;
    let part = phaseExtent(starts, start, end, i === links.length, parallel);
    if (!part && !parallel && !i && context.clinicalCache.explicitConjunction) {
      opening = openingPositions(end);
      if (opening) part = { ...opening.positions[0], end, bounds: [opening.bound] };
    }
    if (!part) return;
    // A signed reference can relate separately measured weekday phases
    // even when the transition date remains open.
    if (!parallel && i) {
      const donor = parts[i - 1];
      if (!donor.bounds.length && !(part.reference && donor.method && donor.amount &&
          donor.timings.some(d => d.synsem.head.schedule?.dayOfWeek?.length)) &&
          !(closedPointPhase(donor) && closedPointPhase(part))) return;
    }
    const sourceStart = context.tokens[start].sourceStart, sourceEnd = context.tokens[end - 1].sourceEnd;
    for (const { sign } of starts[start] ?? []) for (const frame of sign?.synsem.valence.instructionActions ?? []) {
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
    parts.every(part => part.amounts && part.method && !part.routes.length && part.bounds.length);
  if (parts.some(part => part.openNeed) && !openLocalNeeds) return;
  const typedLocalNeeds = parts.some(part => part.openNeed?.typed);
  const openConditionReceivers = new Set<PhaseExtent>();
  if (typedLocalNeeds) {
    for (let i = 0; i < links.length; i++)
      if (parts[i].openNeed && !links[i].tokens.some(hardConditionDelimiter))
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
      if (!part.bounds.length && (!parts[i + 1]?.reference || part.need || part.alternatives) ||
          part.indicated || part.exception || part.weekdayChoice || part.sites.length) return;
      // A subsequent phase can supply its own Amounts, positions and
      // Course while inheriting only the governing Method. There is no
      // argument slot for a second head, indication or choice here.
      if (!part.method && (!part.start || !parts[0].method || part.amount?.span.start !== part.start ||
          part.need || part.alternatives || part.amounts.some(amount => amount.synsem.head.dose?.actionBinding))) return;
    }
  }
  const localChoice = !dependent && parts.some(part => part.alternatives?.length);
  if (dependent ? parts.some(p => !p.amount || !p.timings.length) :
      parts.some(p => p.alternatives && !p.amounts && !closedPointPhase(p))) return;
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
    if (end > at && !tail.weekdayChoice && parts[parts.length - 2].replacement &&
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
  const pointOnly = !parallel && !dependent && !multi && parts.every(closedPointPhase);
  // Each alternative or administration can close its own temporal
  // coordination before it participates in any higher-scope relation.
  /** A governed weekday list is one local Calendar. Its conjunctions
   * join actual weekday daughters. A connector selecting the next
   * measured Amount stays outside the Calendar. */
  function governedCalendar(adjacent: Production, schedules: ReadonlySet<HpsgSign>,
    start: number, end: number): HpsgSign | undefined {
    let head: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) if (sign && isCalendarGovernor(sign.synsem.cont.eventSyntax)) {
      if (head) return;
      head = sign;
    }
    if (!head) return;
    let days: HpsgSign | undefined, at = head.span.end;
    while (at < end) {
      let connector: HpsgSign | undefined;
      if (days) {
        for (const { sign } of starts[at] ?? []) {
          const link = sign?.synsem.cont.coordinationMarker;
          if (!sign || !link || link.implicit || link.coordination !== "conjunction") continue;
          if (connector) return;
          connector = sign;
        }
        if (!connector) return;
        at = connector.span.end;
      }
      let day: HpsgSign | undefined;
      for (const { sign } of starts[at] ?? []) if (sign && schedules.has(sign) &&
          sign.span.end <= end && sign.synsem.head.schedule?.dayOfWeek?.length === 1) {
        if (day) return;
        day = sign;
      }
      if (!day) return;
      const operand = connector ? adjacent.combine(context, connector, day) : day;
      days = days && operand ? adjacent.combine(context, days, operand) : operand;
      if (!days || days.span.end <= at || !ownsTime(day, days.synsem)) return;
      at = days.span.end;
    }
    return days && at === end ? EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, days) : undefined;
  }

  function extendLocalSchedule(adjacent: Production, schedules: ReadonlySet<HpsgSign>,
    sign: HpsgSign, end: number): HpsgSign | undefined {
    let daughter = sign;
    const event = sign.synsem.cont.eventSyntax;
    const selectedEvent = event?.kind === "phrase" && event.selection.representation === "schedule";
    const selectedClock = !!sign.synsem.valence.temporal?.clocks?.length;
    if (selectedEvent || selectedClock) {
      while (daughter.span.end < end) {
        let linked: HpsgSign | undefined;
        for (const { sign: connector } of starts[daughter.span.end] ?? []) {
          if (!connector) continue;
          const syntax = connector.synsem.cont.eventSyntax, marker = connector.synsem.cont.coordinationMarker;
          const eventConnector = syntax?.kind === "connector" && syntax.coordination === "conjunction";
          const measuredConnector = marker?.coordination === "conjunction" && !marker.implicit;
          if (!eventConnector && !measuredConnector) continue;
          for (const { sign: position } of starts[connector.span.end] ?? []) {
            if (!position || position.span.end > end || !schedules.has(position) || !signedLocalSchedule(position, true)) continue;
            const rightSyntax = position.synsem.cont.eventSyntax;
            const leftSyntax = daughter.synsem.cont.eventSyntax;
            const eventOnly = leftSyntax?.kind === "phrase" && leftSyntax.selection.representation === "schedule" &&
              rightSyntax?.kind === "phrase" && rightSyntax.selection.representation === "schedule";
            if (eventOnly ? !eventConnector : !measuredConnector ||
                !position.synsem.valence.temporal?.clocks?.length &&
                !(rightSyntax?.kind === "phrase" && rightSyntax.selection.representation === "schedule")) continue;
            const rule = eventOnly ? EVENT_CONSTITUENT_PHRASE_RULE : adjacent;
            const tail = rule.combine(context, connector, position);
            const combined = tail && rule.combine(context, daughter, tail);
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
            if (!linked || combined.score > linked.score) linked = combined;
          }
        }
        if (!linked) break;
        daughter = linked;
      }
    }
    if (daughter.span.end < end && selectedClock) {
      const calendar = governedCalendar(adjacent, schedules, daughter.span.end, end);
      if (calendar) {
        const timed = adjacent.combine(context, daughter, calendar);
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
    let group = adjacent.combine(context, measured, initial);
    if (!group) return;
    const times = [initial];
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i], next = markers[i + 1], at = next?.span.start ?? end;
      let selected: HpsgSign | undefined, selectedTime: HpsgSign | undefined;
      for (const { sign } of starts[marker.span.end] ?? []) {
        if (!sign || sign.span.end > at || !schedules.has(sign) || !signedLocalSchedule(sign, true)) continue;
        const scope = extendLocalSchedule(adjacent, schedules, sign, at);
        if (!scope || scope.span.end !== at) continue;
        const marked = utterance.combine(context, marker, scope);
        const joined = marked && utterance.combine(context, group, marked);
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
  let conditionScopePlan: DaughterRelationIndex<{ sign?: HpsgSign }> | undefined;
  function conditionProbe(rule: Production, left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
    const plan = rule === adjacent
      ? (eventRecipientPlan ??= new DaughterRelationIndex(compileDaughterPlan(rule, context)))
      : (conditionScopePlan ??= new DaughterRelationIndex(compileDaughterPlan(rule, context)));
    return plan.admits(left, right) ? rule.combine(context, left, right) : undefined;
  }

  function coordinatedPhaseOperand(part: PhaseExtent, transition: HpsgSign | undefined,
    prior?: HpsgSign, incoming?: HpsgSign, observe?: ConditionCompetition, recipients?: PhaseRecipients): HpsgSign | undefined {
    if (!utterance || !adjacent || !part.amounts || part.routes.length || part.sites.length) return;
    const amounts = part.amounts;
    const terminal = !transition;
    const terminates = (sign: HpsgSign) => sign.span.end === part.end || terminal &&
      starts[sign.span.end]?.some(({ sign: dot }) => dot?.span.end === part.end && terminalDelimiter(dot));
    const need = part.need;
    // A signed sequence relation can end the donor's last timed
    // position even if the start date of the following phase is open.
    // Only the phase join consumes that relation.
    const boundary = !part.bounds.length && transition?.span.start === part.end ? transition : undefined;
    const conditionOnly = observe && need && !need.synsem.valence.instructionCondition?.prnReading && terminates(need)
      ? need : undefined;
    const completedBounds = conditionOnly ? [conditionOnly] : part.bounds.filter(bound => !need ? terminates(bound) :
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
      const measured = i || !part.method ? amount : adjacent.combine(context, part.method, amount);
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
      for (const exit of exits) for (const time of part.markedTimes?.get(measured.span.end) ?? []) {
        const end = !next && need?.span.end === exit.span.start ? need.span.start : exit.span.start;
        if (!signedLocalSchedule(time, true) || time.span.end > end) continue;
        const choices: HpsgSign[] = [];
        if (alternatives) for (let j = firstLink; j < alternatives.length; j++) {
          const marker = alternatives[j];
          if (marker.span.start >= end) break;
          if (marker.span.start >= time.span.end && marker.span.end < end) choices.push(marker);
        }
        const edge = choices[0]?.span.start ?? end;
        const scope = extendLocalSchedule(adjacent, schedules, time, edge);
        if (!scope) return;
        if (scope.span.end !== edge) continue;
        // A composite position retains its original timed daughters.
        // Bind the written trailing Course on its selected local edge
        // before combining the positions, so their source remains intact.
        // A pending coordinator would defer this whole Clock or
        // cadence onto the preceding position. Select its own Amount
        // first when both positions already have a local anchor.
        const marker = linked && connector && !defersScheduleAtBoundary(scope, !!connector.synsem.cont.coordinationMarker)
          ? connector : undefined;
        const marked = marker && (open ??= utterance.combine(context, marker, measured));
        if (marker && !marked) return;
        const localBound = !next && !boundary && !need && !part.alternatives?.length &&
          (!!marked || !part.method || hasCompositePosition || compositeTime(scope));
        const selectedTime = localBound && !marked ? adjacent.combine(context, scope, exit) : scope;
        const localChoice = choices.length ? localTimedChoice(measured, scope, choices, schedules, end) : undefined;
        let joined = choices.length ? localChoice?.sign :
          selectedTime && (marked ? utterance.combine(context, marked, selectedTime) : adjacent.combine(context, measured, selectedTime));
        if (joined && marked && localBound) joined = utterance.combine(context, joined, exit);
        if (!joined || joined.span.end !== (localBound ? exit.span.end : end) ||
            !(joined.synsem.cont.utterance ? ownsTime(scope, joined.synsem.cont.utterance.members[0].synsem) :
              ownsTime(scope, joined.synsem))) continue;
        if (!i && recipients) recipients.prefixes.push(joined);
        const crossing = next ? exit : undefined;
        const admitted = preferSame(selected, joined);
        if (!admitted || selectedConnector && selectedConnector !== crossing) return;
        if (admitted !== selected) {
          selectedScope = localChoice?.times ?? [scope];
          locallyBound = localBound;
        }
        selected = admitted;
        selectedConnector = crossing;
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
          const tail = selected.synsem.cont.utterance?.pending ? selected : utterance.combine(context, incoming, selected);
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
          selected = utterance.combine(context, selected, dot);
          if (!selected) return;
        }
        if (!next && !observe && part.openNeed?.typed && need?.synsem.valence.instructionCondition?.prnReading &&
            selected.span.end === need.span.start && !selected.synsem.cont.utterance &&
            connector.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
            !connector.synsem.cont.coordinationMarker.implicit)
          lastPosition = { prefix: local, link: connector, recipient: selected };
        const tail = selected.synsem.cont.utterance?.pending ? selected : utterance.combine(context, connector, selected);
        local = tail && utterance.combine(context, local, tail);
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
      let middle = observe ? conditionProbe(utterance, local, first) : utterance.combine(context, local, first);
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
      const complete = middle && second ? utterance.combine(context, middle, second) : middle;
      const course = complete?.synsem.cont.utterance;
      if (!complete || !course || course.pending ||
          !phasePositionsOwned(part, course.members, 0, course.members.length, selectedTimes, terminalNeed)) continue;
      result = preferSame(result, complete);
      if (!result) return;
    }
    if (result) selectedPhaseTimes.set(part, selectedTimes);
    return result;
  }

  function joinPhases(operands: HpsgSign[], rule: Production) {
    return joinIndependentOperands(operands, (left, j, right) => {
      const marked = rule.combine(context, links[j - 1], right);
      return marked && rule.combine(context, left, marked);
    });
  }

  function closePhaseProduct(operands: HpsgSign[], rule: Production, finalDelimiter?: HpsgSign): HpsgSign | undefined {
    const subjects: HpsgUtteranceMember[] | undefined = openLocalNeeds ? [] : undefined;
    if (subjects) for (const operand of operands) {
      const local = operand.synsem.cont.utterance;
      if (!local) return;
      for (const member of local.members) subjects.push(member);
    }
    const course = joinPhases(operands, rule);
    const closed = course && finalDelimiter ? rule.combine(context, course, finalDelimiter) : course;
    if (subjects && closed) {
      const actual = closed.synsem.cont.utterance?.members;
      if (!actual || actual.length !== subjects.length) return;
      for (let i = 0; i < actual.length; i++)
        if (actual[i].sourceRange.start !== subjects[i].sourceRange.start ||
            actual[i].sourceRange.end !== subjects[i].sourceRange.end && !(finalDelimiter && i === actual.length - 1 &&
              actual[i].sourceRange.end === context.tokens[finalDelimiter.span.end - 1].sourceEnd) ||
            !equalStructuredValues(actual[i].choice, subjects[i].choice) ||
            !equalStructuredValues(actual[i].synsem.valence.prn, subjects[i].synsem.valence.prn)) return;
    }
    return closed;
  }

  function qualifiedPhaseOperand(part: PhaseExtent, transition: HpsgSign | undefined): HpsgSign | undefined {
    if (!part.openNeed) return coordinatedPhaseOperand(part, transition);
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
    if (!prior.openNeed || !receivers.whole) return true;
    const rules = [ordinary, staged];
    const guards = new Set<HpsgSign>();
    for (const guard of prior.openNeed.readings) {
      if (guard.span.end === boundary.span.start) { guards.add(guard); continue; }
      for (const course of prior.bounds) {
        if (guard.span.end !== course.span.start || course.span.end !== boundary.span.start) continue;
        for (const rule of rules) {
          const extended = conditionProbe(rule, guard, course);
          if (extended) guards.add(extended);
        }
      }
    }
    if (!guards.size) return true;
    const targets = new Set(receivers.prefixes);
    targets.add(receivers.whole);
    targets.add(complete);
    for (const target of targets) {
      if (target.span.start !== boundary.span.end) return true;
      for (const rule of rules) {
        const marked = conditionProbe(rule, boundary, target);
        if (!marked) continue;
        for (const guard of guards)
          if (conditionProbe(ordinary, guard, marked) || conditionProbe(staged, guard, marked)) return true;
      }
    }
    return false;
  }

  function signedPointProduct(): HpsgSign | undefined {
    if (!utterance || !adjacent || !pointOnly && !multi) return;
    const operands: HpsgSign[] = [];
    let finalDelimiter: HpsgSign | undefined;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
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
      if (!part.reference && !closedPointPhase(part)) return;
      const head = part.method!, amount = part.amount!;
      if (head.span.end !== amount.span.start) return;
      let measured = adjacent.combine(context, head, amount);
      if (!measured) return;
      if (part.routes.length) {
        let routeBound: HpsgSign | undefined;
        for (const route of part.routes) {
          if (route.span.start !== measured.span.end) continue;
          const candidate = adjacent.combine(context, measured, route);
          if (!candidate) continue;
          if (routeBound && !equalStructuredValues(routeBound.synsem, candidate.synsem)) return;
          if (!routeBound || candidate.score > routeBound.score) routeBound = candidate;
        }
        if (!routeBound) return;
        measured = routeBound;
      }
      if (part.reference) {
        const time = part.reference;
        if (measured.span.end !== time.span.start || time.span.end !== part.end) return;
        const referring = adjacent.combine(context, measured, time);
        if (!referring || !phaseReading(part, referring.synsem)) return;
        operands.push(referring);
        continue;
      }
      const schedules = new Set(part.timings), bounds = new Set(part.bounds);
      let member = measured, sawSchedule = false;
      const local = localEventProduct(part);
      if (local && local.span.start === measured.span.end) {
        eventRecipientPlan ??= new DaughterRelationIndex(compileDaughterPlan(adjacent, context));
        if (!eventRecipientPlan.admits(measured, local)) return;
        const selected = adjacent.combine(context, measured, local);
        if (!selected || !ownsTime(local, selected.synsem) ||
            !equalStructuredValues(selected.synsem.head.schedule?.when, local.synsem.head.schedule?.when) ||
            selected.synsem.head.schedule?.offset !== local.synsem.head.schedule?.offset) return;
        member = selected;
        sawSchedule = true;
      }
      const markers = part.alternatives;
      if (markers?.length) {
        // A source-complete choice can retain its native group rather
        // than re-opening it at each later phase boundary. Use the same
        // alternative production and the actual signed trailing bound.
        const end = (at: number) => at === part.end || i === parts.length - 1 &&
          !!starts[at]?.some(({ sign }) => sign?.span.end === part.end && terminalDelimiter(sign));
        const first = markers[0];
        let group: HpsgSign | undefined;
        for (const { sign } of starts[measured.span.end] ?? []) {
          if (!sign || sign.span.end > first.span.start || !schedules.has(sign) || !signedLocalSchedule(sign, true)) continue;
          const local = extendLocalSchedule(adjacent, schedules, sign, first.span.start);
          if (!local) return;
          if (local.span.end !== first.span.start) continue;
          const initial = adjacent.combine(context, measured, local);
          if (!initial) continue;
          if (group && !equalStructuredValues(group.synsem, initial.synsem)) return;
          if (!group || initial.score > group.score) group = initial;
        }
        if (!group) return;
        for (let j = 0; j < markers.length; j++) {
          const connector = markers[j], nextMarker = markers[j + 1];
          let selected: HpsgSign | undefined;
          for (const { sign } of starts[connector.span.end] ?? []) {
            if (!sign || !schedules.has(sign) || !signedLocalSchedule(sign, true)) continue;
            const position = extendLocalSchedule(adjacent, schedules, sign, nextMarker?.span.start ?? part.end);
            if (!position) return;
            let operand: HpsgSign | undefined;
            if (nextMarker) {
              if (position.span.end !== nextMarker.span.start) continue;
              operand = position;
            } else for (const { sign: limit } of starts[position.span.end] ?? []) {
              if (!limit || !bounds.has(limit) || !end(limit.span.end)) continue;
              const bounded = adjacent.combine(context, position, limit);
              if (!bounded?.synsem.head.schedule?.duration) continue;
              if (operand && !equalStructuredValues(operand.synsem, bounded.synsem)) return;
              if (!operand || bounded.score > operand.score) operand = bounded;
            }
            if (!operand) continue;
            const marked = utterance.combine(context, connector, operand);
            const joined = marked && utterance.combine(context, group, marked);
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
        let next: HpsgSign | undefined, completeBound = false;
        for (const { sign } of starts[member.span.end] ?? []) {
          if (!sign || sign.span.end > part.end) continue;
          if (i === parts.length - 1 && sign.span.end === part.end && terminalDelimiter(sign)) {
            finalDelimiter = sign;
            continue;
          }
          const bound = bounds.has(sign);
          if (bound ? !sawSchedule : !schedules.has(sign) || !signedLocalSchedule(sign, !!bounds.size)) continue;
          const daughter = !bound && bounds.size ? extendLocalSchedule(adjacent, schedules, sign, part.end) : sign;
          if (!daughter) return;
          const candidate = adjacent.combine(context, member, daughter);
          if (!candidate || bound && !candidate.synsem.head.schedule?.duration) continue;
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
      if (!sawSchedule || !member.synsem.cont.utterance && !phaseReading(part, member.synsem) ||
          !(member.span.end === part.end || i === parts.length - 1 && finalDelimiter) ||
          member.consumedTokenIndices.length !== member.span.end - part.start) return;
      operands.push(member);
    }
    return closePhaseProduct(operands, utterance, finalDelimiter);
  }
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
  let local = !!utterance && !dependent;
  const domain = {
    rankedPartition: !!opening,
    admitsDaughters: courseEnd.length ? (left: HpsgSign, right: HpsgSign) =>
      right.type !== "procedure-duration-sign" || courseEnd[right.span.start] !== right.span.end ||
      !left.synsem.head.dose?.actionBinding : undefined,
    coversArguments: conflict && ((root: HpsgSign) =>
      root.span.start === 0 && root.span.end === conflict.prefix.end && root.consumedTokenIndices.length === root.span.end),
    admits(start: number, end: number): boolean {
      if (conflict && end === conflict.prefix.end && (start === 0 || start === links[conflict.phase - 1].span.start))
        return true;
      // Conjuncts can share a trailing Time. Every right-hand marked prefix
      // and every complete left prefix can still take that actual adjunct.
      if (until[start] !== undefined && end > until[start] || from[end] !== undefined && start < from[end]) return false;
      if (scope[end] && (start === 0 || start === links[links.length - 1].span.start)) return true;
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
    completeProduct: utterance && !parallel && !dependent && (!multi || openLocalNeeds) ? (inventory: Lexicon, uniqueMaximum: (signs: HpsgSign[]) => HpsgSign | undefined) => {
      local = false;
      const operands: HpsgSign[] = [];
      const fullSources: { sign: HpsgSign; width: number }[] = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i], alternatives: HpsgSign[] = [];
        const tail = openLocalNeeds && i === parts.length - 1
          ? starts[part.end - 1]?.find(({sign}) => sign?.span.end === part.end && terminalDelimiter(sign))?.sign : undefined;
        for (const { sign } of inventory[part.start] ?? []) {
          if (!sign || sign.consumedTokenIndices.length !== sign.span.end - part.start) continue;
          if (sign.span.end === part.end) alternatives.push(sign);
          else if (tail && sign.span.end === tail.span.start) {
            const complete = utterance.combine(context, sign, tail);
            if (complete?.span.end === part.end && complete.consumedTokenIndices.length === part.end - part.start)
              alternatives.push(complete);
          }
        }
        if (!alternatives.length && part.openNeed) {
          const native = qualifiedPhaseOperand(part, links[i]);
          const witness = native && tail && native.span.end === tail.span.start ? utterance.combine(context, native, tail) : native;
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
        if (!member || (openLocalNeeds ? !member.synsem.cont.utterance ||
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
    owns(root: HpsgSign): boolean {
      const course = root.synsem.cont.utterance;
      if (!course || course.pending) return false;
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
      if (dependent || localChoice) {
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
          if (member.administrationGroup) while (pos < members.length && members[pos].phase === i &&
              members[pos].authored !== false && members[pos].administrationGroup === member.administrationGroup) pos++;
          // A weekday choice completes inside this phase. Each branch
          // keeps its own Calendar and the same measured Action.
          if (part.weekdayChoice || localChoice && part.alternatives?.length && member.choice) {
            const binding = member.synsem.head.dose?.actionBinding;
            if (!member.choice || !binding?.argument) return false;
            while (pos < members.length && members[pos].phase === i) {
              const peer = members[pos++], selected = peer.synsem.head.dose?.actionBinding;
              if (peer.authored === false || peer.choice?.groupId !== member.choice.groupId ||
                  selected?.argument !== binding.argument ||
                  selectedActionOrigin(selected.frame) !== selectedActionOrigin(binding.frame)) return false;
            }
          }
          const end = members[pos - 1].sourceRange.end;
          if (end !== context.tokens[part.end - 1].sourceEnd && !(part.end === context.limit && part.end > part.start + 1 &&
              end === context.tokens[part.end - 2].sourceEnd && starts[part.end - 1]?.some(({ sign }) =>
                sign && sign.span.end === part.end && terminalDelimiter(sign)))) return false;
          const group = pos > first + 1 ? members.slice(first, pos) : undefined;
          const groupedAlternative = localChoice && !!group?.every(m => m.choice);
          for (let j = first; j < pos; j++) {
            const position = members[j];
            if (position.sourceRange.start < member.sourceRange.start || position.sourceRange.end > end ||
                !phaseReading(part, position.synsem, undefined, false, group, groupedAlternative)) return false;
          }
          last = i;
        }
        // A coordinated Event can be partitioned into actual alternatives.
        // After partition each option can itself be a conjunction.
        for (const part of parts) for (const marker of part.alternatives ?? []) {
          if (partial && part.start >= root.span.end) continue;
          if (course.members.some(m => parts[m.phase] === part && m.authored !== false &&
              m.synsem.head.schedule?.eventAlternatives?.length)) continue;
          if (!course.links.some(link => link.kind === "alternative" && (link.implicit || localChoice) &&
              parts[course.members[link.from].phase] === part &&
              link.sourceRange.start <= context.tokens[marker.span.start].sourceStart &&
              link.sourceRange.end >= context.tokens[marker.span.end - 1].sourceEnd)) return false;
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
          if (from !== edge || to !== edge + 1 || link.kind !== "sequence" || !link.phaseBoundary ||
              !!link.replacedPosition !== !!parts[to].replacement ||
              !equalStructuredValues(link.sourceRange, links[edge].synsem.cont.instructionRelationMarkers![0].sourceRange)) return false;
          edge++;
        }
        return last === (partial?.phase ?? links.length) && edge === last &&
          (!opening || connected!.size === opening.markers.length);
      }
      return course.members.length === parts.length &&
        course.members.every((m, i) => m.sourceRange.start === context.tokens[parts[i].start].sourceStart &&
          m.sourceRange.end === context.tokens[parts[i].end - 1].sourceEnd &&
          phaseReading(parts[i], m.synsem, i ? course.members[i - 1].synsem : undefined, parallel)) &&
        course.links.length === links.length && course.links.every((link, i) => (parallel ?
          link.kind === "coordination" && !link.phaseBoundary && !link.implicit &&
            disjointBodySiteSelections(course.members[i].synsem.valence.site!, course.members[i + 1].synsem.valence.site!, "measured") :
          link.kind === "sequence" && (pointOnly && !parts[i].bounds.length || link.phaseBoundary)) && !link.condition && !link.recipientDomain && link.from === i && link.to === i + 1 &&
          equalStructuredValues(link.sourceRange, parallel ? links[i].synsem.cont.coordinationMarker!.sourceRange :
            links[i].synsem.cont.instructionRelationMarkers![0].sourceRange));
    }
  };
  const selected = signedPointProduct();
  const product = selected?.span.end === context.limit && domain.owns(selected) ? selected : undefined;
  // A distinct typed predicate first requires a complete native proof.
  // A missing or competing local witness must not narrow ordinary scope.
  if (typedLocalNeeds && !product) return;
  // An unresolved local choice has not proved any narrower access.
  if ((localChoice || multi) && !product && !openLocalNeeds) return;
  return { ...domain, product, multipleAmounts: multi, openLocalNeeds };
}
