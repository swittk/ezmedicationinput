import { AdviceRelation } from "../types";
import { equalStructuredValues } from "../stable-structure";
import { ownedClinicalSourceRanges, sourceLength } from "./chart";
import { selectedActionOrigin } from "./action-binding";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Lexicon = readonly (readonly { readonly sign?: HpsgSign }[] | undefined)[];
type Production = HpsgPhraseRule<HpsgClauseContext>;

function openScope(sign: HpsgSign): boolean {
  const { cont, valence, nonlocal } = sign.synsem;
  return !!(sign.warnings?.length || nonlocal?.scopeRequirements?.length || cont.guard || cont.condition ||
    cont.utterance || valence.instructionCondition || valence.prn || valence.instructionSiteEllipsis);
}

function explicitLinks(context: HpsgClauseContext, starts: Lexicon): HpsgSign[] | undefined {
  const { limit } = context;
  if (!context.clinicalCache.explicitPhaseSequence) return;
  const links: HpsgSign[] = [];
  for (let start = 1; start < limit - 1; start++) {
    for (const { sign } of starts[start] ?? []) {
      const relation = sign?.synsem.cont.instructionRelationMarkers;
      if (sign?.type !== "connector-sign" || relation?.length !== 1 || relation[0].kind !== AdviceRelation.Then ||
          relation[0].implicit || sign.synsem.cont.coordinationMarker || openScope(sign)) continue;
      if (links.length && start < links[links.length - 1].span.end) return;
      links.push(sign);
    }
  }
  if (!links.length) return;
  return links;
}

interface PhaseExtent {
  start: number;
  end: number;
  amount: HpsgSign;
  method?: HpsgSign;
  routes: HpsgSign[];
  timings: HpsgSign[];
  bounds: HpsgSign[];
}

function phaseExtent(starts: Lexicon, start: number, end: number, last: boolean): PhaseExtent | undefined {
  let amount: HpsgSign | undefined, method: HpsgSign | undefined;
  const timings: HpsgSign[] = [], bounds: HpsgSign[] = [], routes: HpsgSign[] = [];
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont } = sign.synsem;
    if (sign.span.end > end || openScope(sign) || valence.instructionReferences?.length ||
        valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.polarity || w.frame.modality) ||
        cont.scopedAdministrations?.length || cont.regimenAdjustment || cont.clinicalAdjunct ||
        cont.coordinationMarker?.coordination === "disjunction") return;
    if (sign.type === "route-sign" && head.route?.sourceRange) routes.push(sign);
    // A signed anatomical target can distribute a dose across phases. Its
    // containing Route licenses an internal anatomical noun, e.g. “by mouth”.
    if (valence.site && !routes.some(r => r.span.start <= i && sign.span.end <= r.span.end)) return;
    if (valence.instructionActions?.length) {
      if (i !== start || sign.type !== "method-sign" || valence.instructionActions.length !== 1 ||
          head.method?.headClass !== "administration" || valence.instructionActions[0].polarity ||
          valence.instructionActions[0].modality || method && method !== sign) return;
      method = sign;
    }
    if (sign.type === "dose-sign" && head.dose?.unit) {
      if (head.dose.actionBinding?.preparation || head.dose.unresolvedAmount || head.dose.clinicalQuantity) return;
      if (amount && (amount.span.end !== sign.span.end || amount.synsem.head.dose!.unit !== head.dose.unit ||
          i === amount.span.start && sign !== amount)) return;
      amount ??= sign;
    }
    const schedule = head.schedule;
    if (!schedule?.sourceRanges?.length) continue;
    if (schedule.duration !== undefined) bounds.push(sign);
    if (schedule.period || schedule.frequency || schedule.when || schedule.timeOfDay || schedule.dayOfWeek) timings.push(sign);
  }
  return amount && timings.length && (bounds.length || last) ? { start, end, amount, method, routes, timings, bounds } : undefined;
}

function phaseReading(part: PhaseExtent, synsem: HpsgSynsem): boolean {
  const { dose, schedule } = synsem.head, wanted = part.amount.synsem.head.dose!;
  const ranges = part.amount.synsem.valence.temporal?.doseRanges;
  if (synsem.cont.utterance || synsem.cont.coordinationMarker || synsem.nonlocal?.scopeRequirements?.length ||
      !dose || dose.unit !== wanted.unit || dose.value !== wanted.value || dose.comparator !== wanted.comparator ||
      !equalStructuredValues(dose.range, wanted.range) || !schedule || !ranges?.length ||
      !ranges.every(r => synsem.valence.temporal?.doseRanges?.some(a => a.start === r.start && a.end === r.end))) return false;
  if (part.method && (!synsem.valence.instructionActions?.some(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(part.method!.synsem.valence.instructionActions![0])) ||
      part.method.synsem.head.method?.verb !== synsem.head.method?.verb)) return false;
  if (!part.routes.every(sign => {
    const route = sign.synsem.head.route!, selected = synsem.head.route;
    return route.code === selected?.code && (equalStructuredValues(route.sourceRange, selected.sourceRange) ||
      selected.sourceRanges?.some(r => equalStructuredValues(route.sourceRange, r)));
  })) return false;
  function ownsTime(sign: HpsgSign): boolean {
    return sign.synsem.head.schedule!.sourceRanges!.every(r => schedule!.sourceRanges?.some(a => a.start <= r.start && a.end >= r.end));
  }
  return part.timings.some(ownsTime) && part.timings.every(sign => ownsTime(sign) ||
    part.bounds.some(bound => bound.span.start <= sign.span.start && sign.span.end <= bound.span.end)) &&
    part.bounds.every(sign => ownsTime(sign) && schedule.duration === sign.synsem.head.schedule!.duration &&
      schedule.durationUnit === sign.synsem.head.schedule!.durationUnit);
}

/** Different lexical routes to a complete measured phase remain in the main
 * chart. Cross the explicit sequence boundary with the actual local readings;
 * a joint maximum in each independent interval also permits a direct product. */
export function measuredPhaseDomains(context: HpsgClauseContext, starts: Lexicon, utterance?: Production) {
  const links = explicitLinks(context, starts);
  if (!links) return;
  const parts: PhaseExtent[] = [], localEnd: number[] = [], markedEnd: number[] = [], prefix: boolean[] = [];
  for (let i = 0; i <= links.length; i++) {
    const previous = links[i - 1], start = previous?.span.end ?? 0, end = links[i]?.span.start ?? context.limit;
    const part = phaseExtent(starts, start, end, i === links.length);
    if (!part) return;
    const sourceStart = context.tokens[start].sourceStart, sourceEnd = context.tokens[end - 1].sourceEnd;
    for (const { sign } of starts[start] ?? []) for (const frame of sign?.synsem.valence.instructionActions ?? [])
      if (frame.span.start < sourceStart || frame.span.end > sourceEnd ||
          frame.args.some(a => a.span && (a.span.start < sourceStart || a.span.end > sourceEnd))) return;
    parts.push(part);
    for (let j = start; j < end; j++) localEnd[j] = end;
    prefix[end] = true;
    if (previous) {
      for (let j = previous.span.start; j < start; j++) localEnd[j] = start;
      markedEnd[previous.span.start] = end;
    }
  }
  let local = !!utterance;
  return {
    admits(start: number, end: number): boolean {
      return end <= localEnd[start] || !local && (markedEnd[start] === end || start === 0 && !!prefix[end]);
    },
    unrestricted(start: number, end: number): boolean { return end <= localEnd[start]; },
    completeProduct: utterance ? (inventory: Lexicon, uniqueMaximum: (signs: HpsgSign[]) => HpsgSign | undefined) => {
      local = false;
      let course: HpsgSign | undefined;
      const fullSources: { sign: HpsgSign; width: number }[] = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i], alternatives: HpsgSign[] = [];
        for (const { sign } of inventory[part.start] ?? []) if (sign?.span.end === part.end &&
            sign.consumedTokenIndices.length === part.end - part.start) alternatives.push(sign);
        // A different phase can supply inherited values but cannot own a
        // missing word here. Rank the full-source tier first when it exists.
        // All tied clinical readings still compete on the native rank.
        let candidates = alternatives, width = 0;
        if (alternatives.length > 1 && !alternatives.some(sign =>
            sign.synsem.head.dose?.actionBinding?.preparation ||
            sign.synsem.cont.eventSelections?.some(event => event.daughters.some(d => d.nominal.kind === "activity")))) {
          for (const token of alternatives[0].tokens) width += token.sourceEnd - token.sourceStart;
          const full = alternatives.filter(sign => sourceLength(ownedClinicalSourceRanges(sign), sign.tokens) === width);
          if (full.length) candidates = full;
        }
        const member = uniqueMaximum(candidates);
        if (!member || !phaseReading(part, member.synsem)) return;
        if (candidates.length < alternatives.length) fullSources.push({ sign: member, width });
        if (!course) course = member;
        else {
          const marked = utterance.combine(context, links[i - 1], member);
          course = marked && utterance.combine(context, course, marked);
          if (!course) return;
        }
      }
      if (course && fullSources.length) {
        const ranges = ownedClinicalSourceRanges(course);
        if (!fullSources.every(({ sign, width }) => sourceLength(ranges, sign.tokens) === width)) return;
      }
      return course;
    } : undefined,
    owns(root: HpsgSign): boolean {
      const course = root.synsem.cont.utterance;
      return !!course && !course.pending && !course.adjuncts?.length && course.members.length === parts.length &&
        course.links.length === links.length && course.links.every((link, i) => link.kind === "sequence" &&
          link.phaseBoundary && !link.condition && !link.recipientDomain && link.from === i && link.to === i + 1 &&
          equalStructuredValues(link.sourceRange, links[i].synsem.cont.instructionRelationMarkers![0].sourceRange)) &&
        course.members.every((m, i) => m.sourceRange.start === context.tokens[parts[i].start].sourceStart &&
          m.sourceRange.end === context.tokens[parts[i].end - 1].sourceEnd && phaseReading(parts[i], m.synsem));
    }
  };
}
