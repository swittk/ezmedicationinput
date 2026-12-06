import { equalStructuredValues } from "../stable-structure";
import { bilateralBodySiteTargets, bodySiteSelectionIncludes, doseUnitUsesTargetScope } from "../body-site-target";
import { memberSigns, utteranceAdjunctSigns, type HpsgUtteranceAdjunct, type HpsgUtterance, type HpsgUtteranceMember, type HpsgUtteranceLink } from "./utterance-model";
import type { BodySiteCode, CanonicalSiteExpr, ParseOptions, TextRange } from "../types";
import { AdviceRelation, AdvicePolarity } from "../types";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgAdministrationTargetFeature, HpsgMotherAcceptance, HpsgPhraseRule, HpsgScheduleFeature, HpsgSign, HpsgSynsem } from "./signature";
import { combineSignFeatureStructures, synsemFeatureStructure } from "./feature-structure";
import { combineSigns, unifySynsem } from "./unification";
import { hasOpenActionDose, selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import { hasOpenInstructionDirective } from "./action-directives";
import { hasOpenInstructionRelation } from "./instruction-relations";
import { selectClauseDurationValence } from "./duration-valence";
import { selectCalendarRestriction } from "./calendar-restriction";
import { selectHpsgClauseDefaults } from "./defaults";

const clauseMembers = new WeakMap<HpsgSign, HpsgUtteranceMember>();
// Meaning stays in the typed link. This map retains its actual lexical daughter
// for later reference-valence composition, just as memberSigns retains clauses.
const connectiveSigns = new WeakMap<object, HpsgSign>();
function selectedConnective(sign: HpsgSign, value: NonNullable<HpsgUtterance["pending"]>) {
  connectiveSigns.set(value, sign);
  return value;
}
function movedLink(link: HpsgUtteranceLink, from: number, to: number): HpsgUtteranceLink {
  if (from === link.from && to === link.to) return link;
  const result = { ...link, from, to }, daughter = connectiveSigns.get(link);
  if (daughter) connectiveSigns.set(result, daughter);
  return result;
}

function sourceRange(sign: HpsgSign): TextRange {
  return { start: sign.tokens[0].sourceStart, end: sign.tokens[sign.tokens.length - 1].sourceEnd };
}
function closed(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.nonlocal?.scopeRequirements?.length &&
    !s.cont.instructionRelationMarkers?.some(link => link.kind === AdviceRelation.Then) && !s.valence.opaqueInstruction &&
    !s.valence.instructionCondition && !s.valence.maximumBound && !s.valence.instructionSiteEllipsis &&
    !hasOpenActionDose(s) && !hasOpenInstructionDirective(s) && !hasOpenInstructionRelation(s) &&
    (!s.cont.eventSyntax || s.cont.eventSyntax.kind === "phrase");
}
function administration(sign: HpsgSign): boolean {
  if (sign.synsem.cont.utterance) return !sign.synsem.cont.utterance.pending;
  const { head, valence } = sign.synsem;
  if (head.method && valence.instructionActions?.some(frame =>
      frame.polarity === AdvicePolarity.Negate && selectedActionOwnsMethod(frame, head.method!))) return false;
  return closed(sign) && head.method?.headClass !== "procedure" && head.dose?.attachmentClass !== "procedure" &&
    Boolean(head.dose && (head.dose.value !== undefined || head.dose.range || head.dose.clinicalQuantity) ||
      head.method && (head.schedule || valence.site));
}
function eventFragment(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return closed(sign) && !s.head.method && !s.head.dose && !s.valence.site &&
    Boolean(s.head.schedule?.calendarEvents?.length || s.head.schedule?.dayOfWeek?.length ||
      s.cont.eventSelections?.length && s.cont.eventSelections.every(event => event.representation === "schedule"));
}
function separateEventOffsets(left: HpsgUtteranceMember, right: HpsgUtteranceMember): boolean {
  const a = left.synsem.head.schedule, b = right.synsem.head.schedule;
  if (!left.synsem.head.dose || !a || !b) return false;
  // Actual calendar daughters keep their own clocks and recurrence domain.
  // Their shared administration head is supplied by this coordination.
  if (a.calendarEvents?.length && (b.calendarEvents?.length || b.dayOfWeek?.length) ||
      b.calendarEvents?.length && a.dayOfWeek?.length) return true;
  return Boolean(left.synsem.cont.eventSelections?.length && right.synsem.cont.eventSelections?.length &&
    (a.offset !== b.offset || a.offsetMin !== b.offsetMin || a.offsetMax !== b.offsetMax));
}
function member(sign: HpsgSign): HpsgUtteranceMember {
  const cached = clauseMembers.get(sign);
  if (cached) return cached;
  const selected = selectClauseDurationValence(sign);
  const value: HpsgUtteranceMember = { synsem: selected.synsem, sourceRange: sourceRange(sign), phase: 0 };
  clauseMembers.set(sign, value);
  memberSigns.set(value, selected);
  return value;
}
function utterance(sign: HpsgSign): HpsgUtterance {
  return sign.synsem.cont.utterance ?? { members: [member(sign)], links: [] };
}
function changedMember(
  prior: HpsgUtteranceMember, synsem: HpsgSynsem, sign?: HpsgSign,
  phase = prior.phase, choice = prior.choice
): HpsgUtteranceMember {
  if (synsem === prior.synsem && phase === prior.phase && choice === prior.choice && !sign) return prior;
  const original = sign ?? memberSigns.get(prior)!;
  const value = { ...prior, synsem, phase, ...(choice ? { choice } : {}) };
  memberSigns.set(value, synsem === original.synsem ? original : { ...original, synsem,
    fs: { ...original.fs, features: { ...original.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } });
  return value;
}
/** Defaults discharge each selected clause's existing valence, never a second parse. */
export function selectUtteranceDefaults(sign: HpsgSign, options?: ParseOptions): HpsgSign {
  const value = sign.synsem.cont.utterance;
  if (!value || value.pending) return sign;
  let changed = false;
  const members = value.members.map(item => {
    const original = memberSigns.get(item)!;
    const selected = selectHpsgClauseDefaults(selectClauseDurationValence(original), options)!;
    if (selected === original) return item;
    changed = true;
    return changedMember(item, selected.synsem, selected);
  });
  if (!changed) return sign;
  const synsem = { ...sign.synsem, cont: { ...sign.synsem.cont, utterance: { ...value, members } } };
  return { ...sign, synsem, fs: { ...sign.fs, features: { ...sign.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}

function marker(sign: HpsgSign): HpsgUtterance["pending"] | undefined {
  if (sign.type !== "connector-sign") return undefined;
  const coordination = sign.synsem.cont.coordinationMarker;
  if (coordination?.sourceRange) return selectedConnective(sign, {
    kind: coordination.coordination === "disjunction" ? "alternative" : "coordination",
    sourceRange: coordination.sourceRange, ...(coordination.implicit ? { implicit: true } : {})
  });
  const relation = sign.synsem.cont.instructionRelationMarkers;
  if (relation?.length !== 1 || relation[0].kind !== AdviceRelation.Then) return undefined;
  return selectedConnective(sign, { kind: relation[0].implicit ? "independent" : "sequence",
    sourceRange: relation[0].sourceRange, ...(relation[0].implicit ? { implicit: true } : {}) });
}
function markedClauseAdjunct(
  left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance
): HpsgSign | undefined {
  const negative = negativeAdjunct(right);
  const anatomical = anatomicalCalendarTarget(right);
  const limit = scheduleAdjunct(right) && LIMITS.some(key => right.synsem.head.schedule?.[key] !== undefined);
  const calendar = scheduleAdjunct(right) && Boolean(right.synsem.head.schedule?.calendarEvents?.length);
  const connective = marker(left);
  if (!(connective?.kind === "independent" || limit && connective?.kind === "coordination" && connective.implicit) ||
      !negative && !anatomical && !limit && !calendar || !closed(right)) return undefined;
  // A postposed date list restricts its administration locally. Unlike a
  // shared warning or limit, it does not scope over later course phases.
  const type = calendar ? "head-marker-phrase" : "utterance-adjunct-phrase", synsem = right.synsem;
  const consumed = new Set(left.consumedTokenIndices);
  for (const index of right.consumedTokenIndices) consumed.add(index);
  const score = left.score + right.score + 1;
  if (acceptMother && !acceptMother(type, left.span.start, right.span.end, synsem,
      consumed.size, score, left.evidence.length + right.evidence.length + 1)) return undefined;
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, "right", synsem);
  if (!fs) return undefined;
  const tokens = [...left.tokens, ...right.tokens];
  return { ...right, type, synsem, fs, tokens, span: { start: left.span.start, end: right.span.end },
    consumedTokenIndices: [...consumed], construction: { kind: "head-marker", operation: "scope",
      headSide: "right", leftType: left.type, rightType: right.type },
    evidence: [...left.evidence, ...right.evidence, {
      rule: anatomical ? "hpsg.cx.utterance.anatomical-withholding-adjunct"
        : negative ? "hpsg.cx.regimen.trailing-shared-negative-instruction"
        : calendar ? "hpsg.cx.utterance.postposed-calendar-adjunct" : "hpsg.cx.utterance.trailing-shared-limit",
      tokenIndices: tokens.map(token => token.index)
    }], score };
}
function makeMother(
  left: HpsgSign, right: HpsgSign, value: HpsgUtterance, context: HpsgClauseContext, rule: string,
  acceptMother?: HpsgMotherAcceptance
): HpsgSign | undefined {
  // The complete utterance closes cross-clause calendar valence after every
  // authored successor adjunct is present, still before chart selection.
  if (left.span.start === 0 && right.span.end === context.limit)
    value = closeCalendarTransitions(value, context);
  const synsem: HpsgSynsem = { head: {}, valence: {}, cont: { utterance: value } };
  const type = value.pending ? "utterance-coordination-tail" : "utterance-phrase";
  const score = left.score + right.score + 1;
  const consumed = new Set(left.consumedTokenIndices);
  for (const index of right.consumedTokenIndices) consumed.add(index);
  const evidenceCount = left.evidence.length + right.evidence.length + 1;
  if (acceptMother && !acceptMother(type, left.span.start, right.span.end, synsem, consumed.size, score, evidenceCount))
    return undefined;
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, undefined, synsem);
  if (!fs) return undefined;
  const tokens = [...left.tokens, ...right.tokens];
  return { type, span: { start: left.span.start, end: right.span.end }, tokens, synsem, fs,
    construction: { kind: "utterance", operation: "compose-utterance", leftType: left.type, rightType: right.type },
    consumedTokenIndices: [...consumed],
    evidence: [...left.evidence, ...right.evidence, { rule, tokenIndices: tokens.map(token => token.index) }],
    score };
}
const CADENCE = ["frequency", "frequencyMax", "period", "periodMax", "periodUnit", "timingCode"] as const;
const COURSE = ["duration", "durationMax", "durationComparator",
  "durationUnit", "durationMaxUnit", "boundsStart", "boundsEnd"] as const;
const TIME = ["when", "timeOfDay", "offset", "offsetMin", "offsetMax", "activityTiming", "clockWindow"] as const;
type SharedScheduleKey = typeof CADENCE[number] | typeof COURSE[number] | typeof TIME[number];
function hasScheduleKeys(schedule: HpsgScheduleFeature | undefined, keys: readonly SharedScheduleKey[]): boolean {
  return Boolean(schedule && keys.some(key => schedule[key] !== undefined));
}
function evidenceRanges(evidence: readonly HpsgSign["evidence"][number][], context: HpsgClauseContext): TextRange[] {
  const ranges: TextRange[] = [];
  for (const item of evidence) {
    const first = context.tokens[Math.min(...item.tokenIndices)], last = context.tokens[Math.max(...item.tokenIndices)];
    if (first && last) ranges.push({ start: first.sourceStart, end: last.sourceEnd });
  }
  return ranges;
}
function shareSchedule(
  target: HpsgUtteranceMember, donor: HpsgUtteranceMember, keys: readonly SharedScheduleKey[], context: HpsgClauseContext,
  proof?: { rule: string; tokenIndices: number[] }
): HpsgUtteranceMember {
  const schedule = donor.synsem.head.schedule;
  if (!schedule || !hasScheduleKeys(schedule, keys) || hasScheduleKeys(target.synsem.head.schedule, keys)) return target;
  const shared: HpsgScheduleFeature = { ...target.synsem.head.schedule };
  for (const key of keys) if (schedule[key] !== undefined)
    (shared as Record<string, unknown>)[key] = schedule[key];
  const original = memberSigns.get(target)!, source = memberSigns.get(donor)!;
  const evidence = source.evidence.filter(item => item.scheduleFields?.some(field => keys.some(key => key === field)));
  shared.sourceRanges = [...(shared.sourceRanges ?? []), ...evidenceRanges(evidence, context)];
  const selected = { ...original, evidence: [...original.evidence, ...evidence, ...(proof ? [proof] : [])] };
  const result = changedMember(target, { ...target.synsem, head: { ...target.synsem.head, schedule: shared } }, selected);
  if (!target.daughters) return result;
  const scoped = { ...result, daughters: target.daughters.map(daughter => shareSchedule(daughter, donor, keys, context, proof)) };
  memberSigns.set(scoped, memberSigns.get(result)!);
  return scoped;
}
/** A finite selected date phase supplies the following recurrence's civil
 * origin. A missing Time is shared only when the predecessor daughters agree. */
function closeCalendarTransitions(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending || !value.links.some(link => link.kind === "sequence" && link.phaseBoundary)) return value;
  const members = value.members.slice();
  let changed = false;
  for (const link of value.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const predecessor = value.members[link.from], successor = value.members[link.to];
    const phase = value.members.filter(item => item.phase === predecessor.phase);
    if (!phase.length || phase.some(item => item.choice || !item.synsem.head.schedule?.calendarEvents?.length)) continue;
    let lastDate = "", timeSource: HpsgUtteranceMember | undefined, commonTime = true;
    const evidence: HpsgSign["evidence"] = [];
    for (const item of phase) {
      const schedule = item.synsem.head.schedule!;
      for (const event of schedule.calendarEvents!) if (event.isoDate > lastDate) lastDate = event.isoDate;
      if (!timeSource) timeSource = item;
      else if (TIME.some(key => !equalStructuredValues(schedule[key], timeSource!.synsem.head.schedule?.[key])))
        commonTime = false;
      evidence.push(...memberSigns.get(item)!.evidence.filter(proof => proof.scheduleFields?.some(field => field === "calendarEvents")));
    }
    const date = new Date(lastDate + "T00:00:00Z");
    if (!Number.isFinite(date.getTime())) continue;
    date.setUTCDate(date.getUTCDate() + 1);
    const boundsStart = date.toISOString().slice(0, 10);
    const tokenIndices = context.tokens.filter(token => link.sourceRange.start <= token.sourceStart &&
      token.sourceEnd <= link.sourceRange.end).map(token => token.index);
    const proof = { rule: "hpsg.cx.utterance.calendar-continuation", tokenIndices,
      scheduleFields: ["boundsStart" as const] };
    for (let index = 0; index < members.length; index++) {
      const original = members[index], schedule = original.synsem.head.schedule;
      if (original.phase !== successor.phase || !schedule || schedule.calendarEvents?.length ||
          !hasScheduleKeys(schedule, CADENCE) && !schedule.dayOfWeek?.length) continue;
      // Close the actual weekday daughter's own default cadence before its
      // missing Time is supplied by the preceding phase.
      const originalSign = memberSigns.get(original)!;
      const closed = selectHpsgClauseDefaults(originalSign, context.options)!;
      let selected = closed === originalSign ? original : changedMember(original, closed.synsem, closed);
      if (commonTime && timeSource) selected = shareSchedule(selected, timeSource, TIME, context);
      const own = selected.synsem.head.schedule!;
      if (own.boundsStart === undefined && own.phaseStartReference === undefined && own.treatmentStartOffsetDays === undefined) {
        const source = memberSigns.get(selected)!;
        selected = changedMember(selected, { ...selected.synsem, head: { ...selected.synsem.head,
          schedule: { ...own, boundsStart, sourceRanges: [...(own.sourceRanges ?? []), ...evidenceRanges(evidence, context)] } } },
          { ...source, evidence: [...source.evidence, ...evidence, proof] });
      }
      if (selected !== original) { members[index] = selected; changed = true; }
    }
  }
  return changed ? { ...value, members } : value;
}
function inheritHead(
  target: HpsgUtteranceMember, antecedent: HpsgUtteranceMember, eventEllipsis = false
): HpsgUtteranceMember {
  const source = antecedent.synsem, targetSynsem = target.synsem;
  if (targetSynsem.head.method || !source.head.method && !eventEllipsis ||
      !targetSynsem.head.dose && !eventEllipsis) return target;
  const amount = targetSynsem.head.dose ?? source.head.dose;
  const synsem: HpsgSynsem = { ...targetSynsem,
    head: { ...targetSynsem.head, method: source.head.method,
      route: targetSynsem.head.route ?? source.head.route,
      dose: amount?.unit || !source.head.dose?.unit ? amount : { ...amount, unit: source.head.dose.unit } },
    valence: { ...targetSynsem.valence, site: targetSynsem.valence.site ?? source.valence.site } };
  return changedMember(target, synsem);
}
function independentlyTimed(sign: HpsgSign): boolean {
  const s = sign.synsem.head.schedule;
  return Boolean(s && (s.when?.length || s.timeOfDay?.length || s.dayOfWeek?.length ||
    s.dayOfMonth?.length || s.calendarEvents?.length || s.duration !== undefined));
}
function doseSource(sign: HpsgSign): TextRange | undefined {
  return sign.synsem.head.dose?.actionBinding?.argument.span ?? sign.synsem.valence.temporal?.doseRanges?.[0];
}
function juxtaposed(left: HpsgSign, right: HpsgSign): boolean {
  if (!administration(left) || !administration(right)) return false;
  const a = left.synsem.cont.utterance?.members[left.synsem.cont.utterance.members.length - 1], b = right.synsem.cont.utterance?.members[0];
  const first = a ? memberSigns.get(a)! : left, second = b ? memberSigns.get(b)! : right;
  const from = doseSource(first), to = doseSource(second);
  return Boolean(first.synsem.head.dose && second.synsem.head.dose && from && to && from.end <= to.start &&
    independentlyTimed(first) && independentlyTimed(second));
}
/** A binary mother retains the actual selected operands and their unified value. */
function clauseMother(left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem, rule: string): HpsgSign | undefined {
  const type = "coordination-phrase";
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, undefined, synsem);
  if (!fs) return undefined;
  const tokens = [...left.tokens, ...right.tokens].sort((a, b) => a.index - b.index);
  return { type, fs, synsem, tokens,
    span: { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) },
    construction: { kind: "utterance", operation: "compose-utterance", leftType: left.type, rightType: right.type },
    consumedTokenIndices: [...new Set([...left.consumedTokenIndices, ...right.consumedTokenIndices])],
    evidence: [...left.evidence, ...right.evidence, { rule, tokenIndices: tokens.map(token => token.index) }],
    score: left.score + right.score + 1 };
}
function composeAdjunct(
  head: HpsgSign, adjunct: HpsgSign, context: HpsgClauseContext, headSide: "left" | "right" = "left"
): HpsgSign | undefined {
  const left = headSide === "left" ? head : adjunct, right = headSide === "left" ? adjunct : head;
  const unified = adjunct.type === "utterance-adjunct-phrase"
    ? unifySynsem(left.synsem, right.synsem, context.deps) : undefined;
  const selected = adjunct.type === "utterance-adjunct-phrase"
    ? unified && clauseMother(left, right, unified, "hpsg.utterance.selected-scope")
    : combineSigns(left, right, context.deps, "hpsg.utterance.shared-adjunct");
  const target = anatomicalCalendarTarget(adjunct), site = head.synsem.valence.site;
  if (!selected || !target || !site || !selectsAnatomicalSite(target.site!, site) ||
      target.dose && target.dose.unit !== head.synsem.head.dose?.unit) return selected;
  const clinical = selected.synsem.cont.clinicalAdjunct!;
  const bound = {
    ...clinical,
    excludedWeekdays: target.excludedWeekdays?.length
      ? [...new Set([...(clinical.excludedWeekdays ?? []), ...target.excludedWeekdays])] : clinical.excludedWeekdays,
    excludedDates: target.excludedDates?.length
      ? [...new Set([...(clinical.excludedDates ?? []), ...target.excludedDates])] : clinical.excludedDates
  };
  const schedule = selectCalendarRestriction(selected.synsem.head.schedule, bound,
    selected.synsem.valence.temporal?.constraints);
  const synsem: HpsgSynsem = { ...selected.synsem,
    head: schedule === selected.synsem.head.schedule ? selected.synsem.head : { ...selected.synsem.head, schedule },
    cont: { ...selected.synsem.cont, clinicalAdjunct: bound } };
  return { ...selected, synsem,
    fs: { ...selected.fs, features: { ...selected.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}
function hasSiteCode(site: HpsgAdministrationTargetFeature): site is HpsgAdministrationTargetFeature & { coding: BodySiteCode } {
  return Boolean(site.coding?.code);
}
function selectsAnatomicalSite(target: CanonicalSiteExpr, member: HpsgAdministrationTargetFeature): boolean {
  return hasSiteCode(member) && bodySiteSelectionIncludes(target, member);
}
/** Only a complete selected anatomical calendar adjunct can refine a recipient.
 * Other nominal qualifiers keep their existing, unresolved binding owner. */
function anatomicalCalendarTarget(sign: HpsgSign) {
  const target = sign.synsem.cont.clinicalAdjunct?.conditionTarget;
  if (!target?.site || target.hasUnconsumedSource || target.durationBounded || target.allocationUnresolved ||
      target.members || target.dose && (target.dose.value !== undefined || target.dose.range || !target.dose.unit) ||
      target.when?.length || target.timeOfDay?.length || target.clockRanges?.length ||
      target.offset !== undefined || target.offsetMin !== undefined || target.offsetMax !== undefined ||
      target.condition || !target.excludedWeekdays?.length && !target.excludedDates?.length) return undefined;
  return target;
}
/** Registered paired anatomy supplies actual recipient daughters only when this
 * selected adjunct distinguishes them. An authored metric total is never split. */
function refineAnatomicalMembers(value: HpsgUtterance, adjunct: HpsgSign): HpsgUtterance {
  const target = anatomicalCalendarTarget(adjunct);
  if (!target) return value;
  const members: HpsgUtteranceMember[] = [], first: number[] = [], last: number[] = [];
  const links: HpsgUtteranceLink[] = [];
  let changed = false;
  for (const item of value.members) {
    first.push(members.length);
    const site = item.synsem.valence.site, dose = item.synsem.head.dose;
    const sites = site && (!target.dose || target.dose.unit === dose?.unit) &&
      !selectsAnatomicalSite(target.site!, site) &&
      (!dose || dose.allocation === "per-target" || doseUnitUsesTargetScope(dose.unit, dose.allocation))
      ? site.coordination?.coordination === "conjunction" ? site.coordination.targets : hasSiteCode(site) ? bilateralBodySiteTargets(site) : undefined
      : undefined;
    if (sites && sites.some(part => selectsAnatomicalSite(target.site!, part))) {
      changed = true;
      for (const part of sites) {
        const selected = changedMember(item, { ...item.synsem, valence: { ...item.synsem.valence,
          site: { ...site, ...part, attachmentClass: site!.attachmentClass, coordination: undefined,
            // The parent nominal has already resolved. Replaying its bilateral
            // lookup would replace the actual selected lateral recipient.
            lookupRequest: undefined, administrationTargetCount: part.administrationTargetCount } } });
        if (members.length > first[first.length - 1]) links.push({
          from: members.length - 1, to: members.length, kind: "coordination", implicit: true,
          sourceRange: site!.coordination?.range ?? site!.range ?? item.sourceRange
        });
        members.push(selected);
      }
    } else members.push(item);
    last.push(members.length - 1);
  }
  if (!changed) return value;
  for (const link of value.links) links.push(movedLink(link, last[link.from], first[link.to]));
  const adjuncts = value.adjuncts?.map(scope => movedScope(scope, first[scope.from], last[scope.to]));
  return { ...value, members, links, ...(adjuncts ? { adjuncts } : {}) };
}
/** The actual reference Time makes its measured action a continuation of the
 * preceding instruction program. The existing reference binder selects its
 * primary administration; no follow-up date or second regimen is invented. */
function fuseReferencedMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink,
  context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const a = left.synsem, b = right.synsem, binding = a.head.dose?.actionBinding;
  const followUp = b.head.dose?.actionBinding;
  if ((link.kind !== "sequence" && link.kind !== "independent") || !binding || !followUp ||
      !equalStructuredValues(left.choice, right.choice) ||
      !b.valence.instructionReferences?.some(reference => selectedActionOrigin(reference.frame) ===
        selectedActionOrigin(followUp.administration ?? followUp.frame))) return undefined;
  const connector = connectiveSigns.get(link), first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  if (!connector || first.span.end !== connector.span.start || connector.span.end !== second.span.start) return undefined;
  const markedSynsem = unifySynsem(connector.synsem, second.synsem, context.deps);
  const marked = markedSynsem && clauseMother(connector, second, markedSynsem,
    "hpsg.cx.utterance.marked-reference-action");
  const selected = marked && combineSigns(first, marked, context.deps, "hpsg.cx.utterance.referenced-action");
  const primary = selected?.synsem.head.dose?.actionBinding;
  if (!selected || !closed(selected) || !primary ||
      selectedActionOrigin(primary.administration ?? primary.frame) !==
        selectedActionOrigin(binding.administration ?? binding.frame)) return undefined;
  const result: HpsgUtteranceMember = { ...left, synsem: selected.synsem, daughters: undefined,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end } };
  memberSigns.set(result, selected);
  return result;
}
function sameFields(left: object | undefined, right: object | undefined, ignored: ReadonlySet<string>): boolean {
  if (left === right) return true;
  const a = left as Record<string, unknown> | undefined, b = right as Record<string, unknown> | undefined;
  for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]))
    if (!ignored.has(key) && !equalStructuredValues(a?.[key], b?.[key])) return false;
  return true;
}
const AMOUNT_SOURCE = new Set(["actionBinding", "defaulted", "defaultedUnit"]);
const ANCHOR_SOURCE = new Set(["when", "timeOfDay", "sourceRanges", "attachmentClass"]);
function fuseTimedMembers(
  left: HpsgUtteranceMember, right: HpsgUtteranceMember, link: HpsgUtteranceLink, context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const a = left.synsem, b = right.synsem;
  if (link.kind !== "coordination" || left.phase !== right.phase || !a.head.dose || !b.head.dose ||
      !sameFields(a.head.dose, b.head.dose, AMOUNT_SOURCE) ||
      !equalStructuredValues(a.head.method, b.head.method) ||
      !equalStructuredValues(a.head.route, b.head.route) ||
      !equalStructuredValues(a.valence.site, b.valence.site) ||
      !equalStructuredValues(a.valence.prn, b.valence.prn) ||
      !equalStructuredValues(a.cont.clinicalAdjunct, b.cont.clinicalAdjunct) ||
      !equalStructuredValues(a.cont.guard, b.cont.guard) ||
      !equalStructuredValues(left.choice, right.choice) ||
      !sameFields(a.head.schedule, b.head.schedule, ANCHOR_SOURCE)) return undefined;
  const x = a.head.schedule, y = b.head.schedule;
  if (!(x?.when?.length || x?.timeOfDay?.length) || !(y?.when?.length || y?.timeOfDay?.length) ||
      equalStructuredValues(x.when, y.when) && equalStructuredValues(x.timeOfDay, y.timeOfDay)) return undefined;
  if (x.attachmentClass && y.attachmentClass && x.attachmentClass !== y.attachmentClass) return undefined;
  const first = memberSigns.get(left)!, second = memberSigns.get(right)!;
  const synsem = unifySynsem(first.synsem, second.synsem, context.deps);
  const selected = synsem && clauseMother(first, second, synsem, "hpsg.cx.regimen.coordinated-timing-anchors");
  if (!selected) return undefined;
  const markerTokens = context.tokens.filter(token => link.sourceRange.start <= token.sourceStart &&
    token.sourceEnd <= link.sourceRange.end);
  const consumed = new Set(selected.consumedTokenIndices);
  for (const token of markerTokens) consumed.add(token.index);
  const sign = { ...selected, consumedTokenIndices: [...consumed],
    tokens: [...selected.tokens, ...markerTokens].sort((a, b) => a.index - b.index) };
  const value: HpsgUtteranceMember = { ...left, synsem: selected.synsem,
    sourceRange: { start: left.sourceRange.start, end: right.sourceRange.end },
    daughters: [...(left.daughters ?? [left]), ...(right.daughters ?? [right])] };
  memberSigns.set(value, sign);
  return value;
}
/** Actual adjacent daughters close a reference valence or coordinate one Amount
 * with multiple Time daughters before the whole utterance can be selected. */
function composeUtteranceDaughters(value: HpsgUtterance, context: HpsgClauseContext): HpsgUtterance {
  if (value.pending || value.members.length < 2) return value;
  const members: HpsgUtteranceMember[] = [], mapping: number[] = [];
  let changed = false;
  for (let index = 0; index < value.members.length; index++) {
    const current = value.members[index], link = value.links.find(edge => edge.from === index - 1 && edge.to === index);
    const fused = members.length && link
      ? fuseReferencedMembers(members[members.length - 1], current, link, context) ??
        fuseTimedMembers(members[members.length - 1], current, link, context) : undefined;
    if (fused) { members[members.length - 1] = fused; changed = true; }
    else members.push(current);
    mapping[index] = members.length - 1;
  }
  if (!changed) return value;
  const links = value.links.filter(edge => mapping[edge.from] !== mapping[edge.to])
    .map(edge => movedLink(edge, mapping[edge.from], mapping[edge.to]));
  const phases = new Map<number, number>();
  for (let index = 0; index < members.length; index++) {
    const phase = members[index].phase;
    if (!phases.has(phase)) phases.set(phase, phases.size);
    members[index] = changedMember(members[index], members[index].synsem, undefined, phases.get(phase)!);
  }
  const adjuncts = value.adjuncts?.map(scope => movedScope(scope, mapping[scope.from], mapping[scope.to]));
  return { ...value, members, links, ...(adjuncts ? { adjuncts } : {}) };
}

function movedScope(scope: HpsgUtteranceAdjunct, from: number, to: number): HpsgUtteranceAdjunct {
  if (scope.from === from && scope.to === to) return scope;
  const result = { ...scope, from, to };
  utteranceAdjunctSigns.set(result, utteranceAdjunctSigns.get(scope)!);
  return result;
}
function extendSelectedScope(
  members: HpsgUtteranceMember[], scope: HpsgUtteranceAdjunct,
  from: number, to: number, context: HpsgClauseContext
): HpsgUtteranceAdjunct | undefined {
  const adjunct = utteranceAdjunctSigns.get(scope)!;
  for (let index = from; index <= to; index++) {
    if (scope.from <= index && index <= scope.to) continue;
    const original = memberSigns.get(members[index])!;
    const selected = composeAdjunct(original, adjunct, context);
    if (!selected || !closed(selected)) return undefined;
    const synsem = selected.synsem.cont.clinicalAdjunct ? { ...selected.synsem,
      cont: { ...selected.synsem.cont, clinicalAdjunct: { ...selected.synsem.cont.clinicalAdjunct, localRanges: [] } }
    } : selected.synsem;
    members[index] = changedMember(members[index], synsem, selected);
  }
  return movedScope(scope, from, to);
}
const LIMITS = ["maxDosePerPeriod", "maxDosePerAdministration", "occurrenceCap"] as const;
function withGroup(item: HpsgUtteranceMember, administrationGroup: string): HpsgUtteranceMember {
  if (item.administrationGroup === administrationGroup) return item;
  const result = { ...item, administrationGroup };
  memberSigns.set(result, memberSigns.get(item)!);
  return result;
}
function hasCalendarRestriction(synsem: HpsgSynsem): boolean {
  const adjunct = synsem.cont.clinicalAdjunct;
  return Boolean(adjunct?.excludedDates?.length || adjunct?.excludedWeekdays?.length);
}
/** Shared Time daughters unify their actual trailing calendar adjunct value. */
function shareCalendar(
  target: HpsgUtteranceMember, donor: HpsgUtteranceMember, context: HpsgClauseContext
): HpsgUtteranceMember {
  const adjunct = donor.synsem.cont.clinicalAdjunct;
  if (!adjunct || !hasCalendarRestriction(donor.synsem) || hasCalendarRestriction(target.synsem)) return target;
  const modifier: HpsgSynsem = { head: {}, valence: {}, cont: { clinicalAdjunct: {
    excludedDates: adjunct.excludedDates, excludedWeekdays: adjunct.excludedWeekdays,
    localRanges: [], evidence: adjunct.evidence.filter(item => item.kind === "calendar-exclusion")
  } } };
  const synsem = unifySynsem(target.synsem, modifier, context.deps);
  const selected = synsem && clauseMother(memberSigns.get(target)!, memberSigns.get(donor)!, synsem,
    "hpsg.cx.utterance.shared-calendar-adjunct");
  return selected ? changedMember(target, selected.synsem, selected) : target;
}
function selectAllowance(
  target: HpsgUtteranceMember, donor: HpsgUtteranceMember,
  allowance: NonNullable<HpsgUtteranceMember["allowance"]>
): HpsgUtteranceMember {
  const schedule: HpsgScheduleFeature = { ...target.synsem.head.schedule };
  if (allowance.count !== undefined || allowance.countMax !== undefined) {
    delete schedule.count; delete schedule.countMax;
  }
  for (const key of LIMITS) if (schedule[key] === undefined && donor.synsem.head.schedule?.[key] !== undefined)
    (schedule as Record<string, unknown>)[key] = donor.synsem.head.schedule![key];
  const selected = changedMember(target, { ...target.synsem, head: { ...target.synsem.head, schedule } });
  const result = { ...selected, allowance };
  memberSigns.set(result, memberSigns.get(selected)!);
  return result;
}
function sharedAllowance(
  donor: HpsgUtteranceMember, groupId: string, shareCount: boolean,
  previous?: HpsgUtteranceMember["allowance"]
): HpsgUtteranceMember["allowance"] {
  const schedule = donor.synsem.head.schedule;
  const count = shareCount ? schedule?.count : previous?.count;
  const countMax = shareCount ? schedule?.countMax : previous?.countMax;
  if (count === undefined && countMax === undefined && !previous &&
      !LIMITS.some(key => schedule?.[key] !== undefined)) return undefined;
  return { groupId, ...(count !== undefined ? { count } : {}),
    ...(countMax !== undefined ? { countMax } : {}), sameAdministration: true };
}
/** An explicit adjustment selects its target within the actual preceding phase. */
function retainedAntecedent(
  prior: HpsgUtteranceMember, adjustment: HpsgUtteranceMember,
  operation: "add" | "replace-target", phase: number, context: HpsgClauseContext
): HpsgUtteranceMember | undefined {
  const previous = prior.synsem, target = adjustment.synsem;
  const before = previous.head.schedule, after = target.head.schedule;
  if (!before) return undefined;
  const when = operation === "add" ? before.when : before.when?.filter(value => !after?.when?.some(selected => selected === value));
  const times = operation === "add" ? before.timeOfDay : before.timeOfDay?.filter(value => !after?.timeOfDay?.some(selected => selected === value));
  if (operation === "replace-target" && (!after?.when?.length && !after?.timeOfDay?.length ||
      !when?.length && !times?.length)) return undefined;
  const schedule: HpsgScheduleFeature = { ...before, when, timeOfDay: times, phaseStartReference: "previous-phase-end" };
  for (const field of COURSE) {
    delete schedule[field];
    if (after?.[field] !== undefined) (schedule as Record<string, unknown>)[field] = after[field];
  }
  const anchors = previous.valence.temporal?.eventAnchors?.filter(anchor => when?.some(selected => selected === anchor.event));
  const selections = previous.cont.eventSelections?.map(event => {
    if (event.representation !== "schedule" || !event.timing) return event;
    const selectedWhen = event.timing.schedule.when?.filter(value => when?.some(selected => selected === value));
    if (event.timing.schedule.when?.length && !selectedWhen?.length) return undefined;
    const selectedAnchors = event.timing.anchors?.filter(anchor => when?.some(selected => selected === anchor.event));
    const ranges = selectedAnchors?.map(anchor => anchor.sourceRange);
    const daughters = ranges?.length ? event.daughters.filter(daughter => ranges.some(range =>
      context.tokens[daughter.start].sourceStart <= range.start && range.end <= context.tokens[daughter.end - 1].sourceEnd))
      : event.daughters;
    const arguments_ = ranges?.length ? event.timing.arguments.filter(argument => !argument.span || ranges.some(range =>
      range.start <= argument.span!.start && argument.span!.end <= range.end)) : event.timing.arguments;
    return { ...event, daughters, timing: { ...event.timing, anchors: selectedAnchors,
      schedule: { ...event.timing.schedule, when: selectedWhen }, arguments: arguments_ } };
  }).filter((event): event is NonNullable<typeof event> => event !== undefined);
  const synsem: HpsgSynsem = { ...previous, head: { ...previous.head, schedule },
    valence: { ...previous.valence, temporal: { ...previous.valence.temporal, eventAnchors: anchors,
      durations: target.valence.temporal?.durations,
      clocks: previous.valence.temporal?.clocks?.map(clock => ({ ...clock,
        values: clock.values.filter(value => times?.some(selected => selected === value)) })).filter(clock => clock.values.length) } },
    cont: { ...previous.cont, regimenAdjustment: undefined, eventSelections: selections } };
  const selected = clauseMother(memberSigns.get(prior)!, memberSigns.get(adjustment)!, synsem,
    "hpsg.cx.regimen.adjustment-retained-antecedent");
  if (!selected) return undefined;
  const result: HpsgUtteranceMember = { ...prior, synsem, phase, authored: false, daughters: undefined };
  memberSigns.set(result, selected);
  return result;
}
/** An ordered pair of authored clocks can stay inside one repeating day.
 * Counts, course bounds and relative onsets instead close a distinct phase. */
function clockSequenceWithinPhase(left: HpsgUtteranceMember, right: HpsgUtteranceMember): boolean {
  const a = left.synsem.head.schedule, b = right.synsem.head.schedule;
  if (!a?.timeOfDay?.length || !b?.timeOfDay?.length || right.synsem.cont.regimenAdjustment) return false;
  const hasBoundary = (schedule: HpsgScheduleFeature): boolean =>
    hasScheduleKeys(schedule, COURSE) || schedule.count !== undefined || schedule.countMax !== undefined ||
    schedule.administrationOffsetMinutes !== undefined || schedule.relativeAdministrationInterval !== undefined ||
    schedule.phaseStartReference !== undefined || schedule.treatmentStartOffsetDays !== undefined ||
    Boolean(schedule.when?.length || schedule.dayOfWeek?.length || schedule.dayOfMonth?.length ||
      schedule.calendarEvents?.length || schedule.repeatCycle);
  return !hasBoundary(a) && !hasBoundary(b) &&
    a.timeOfDay.every(before => b.timeOfDay!.every(after => before < after));
}
function unboundedPoint(item: HpsgUtteranceMember): boolean {
  const schedule = item.synsem.head.schedule;
  return Boolean(schedule && !item.synsem.valence.prn && !hasScheduleKeys(schedule, CADENCE) &&
    !hasScheduleKeys(schedule, COURSE) && schedule.count === undefined && schedule.countMax === undefined &&
    !schedule.dayOfWeek?.length && !schedule.dayOfMonth?.length && !schedule.calendarEvents?.length &&
    !schedule.repeatCycle);
}
function selectSinglePoint(item: HpsgUtteranceMember, connective: NonNullable<HpsgUtterance["pending"]>,
  context: HpsgClauseContext): HpsgUtteranceMember {
  const original = memberSigns.get(item)!;
  const tokenIndices = context.tokens.filter(token => connective.sourceRange.start <= token.sourceStart &&
    token.sourceEnd <= connective.sourceRange.end).map(token => token.index);
  const selected = { ...original, evidence: [...original.evidence, {
    rule: "hpsg.cx.utterance.ordered-administration-point", tokenIndices, scheduleFields: ["count" as const]
  }] };
  return changedMember(item, { ...item.synsem, head: { ...item.synsem.head,
    schedule: { ...item.synsem.head.schedule, count: 1 } } }, selected);
}
function join(
  left: HpsgSign, right: HpsgSign, connective: NonNullable<HpsgUtterance["pending"]>,
  context: HpsgClauseContext
): HpsgUtterance | undefined {
  const a = utterance(left), b = utterance(right);
  if (a.pending || connective.kind === "alternative" && a.kind === "independent") return undefined;
  const predecessor = a.members[a.members.length - 1];
  const successor = b.members[0];
  const eventEllipsis = !successor.synsem.head.dose && !successor.synsem.head.method;
  if (eventEllipsis && !separateEventOffsets(predecessor, successor)) return undefined;
  const sequential = connective.kind === "sequence";
  const separate = sequential && !clockSequenceWithinPhase(predecessor, successor) || connective.kind === "independent";
  const phaseOffset = predecessor.phase + (separate ? 1 : 0);
  let rightMembers = b.members.map(item => changedMember(item, item.synsem, undefined, item.phase + phaseOffset));
  // Head ellipsis is licensed by these actual connected clauses. The authored
  // Amount and Time remain the right daughter's values.
  for (let index = 0; index < rightMembers.length; index++) {
    const antecedent = index ? rightMembers[index - 1] : predecessor;
    rightMembers[index] = inheritHead(rightMembers[index], antecedent, eventEllipsis && index === 0);
    if (sequential && rightMembers[index].phase === phaseOffset) {
      rightMembers[index] = shareSchedule(rightMembers[index], predecessor, CADENCE, context);
      if (unboundedPoint(rightMembers[index]) && rightMembers[index].synsem.valence.relativeInterval)
        rightMembers[index] = selectSinglePoint(rightMembers[index], connective, context);
    }
  }
  const leftMembers = a.members.slice();
  if (sequential && separate && predecessor.synsem.head.schedule?.timeOfDay?.length === 1 &&
      unboundedPoint(predecessor) && hasAnchors(successor.synsem.head.schedule))
    leftMembers[leftMembers.length - 1] = selectSinglePoint(predecessor, connective, context);
  if (!separate && connective.kind !== "independent") {
    const donor = rightMembers[rightMembers.length - 1];
    const tokenIndices = context.tokens.filter(token => connective.sourceRange.start <= token.sourceStart &&
      token.sourceEnd <= connective.sourceRange.end).map(token => token.index);
    const courseProof = { rule: "hpsg.cx.coordination.trailing-shared-course-duration", tokenIndices };
    const cadenceProof = { rule: "hpsg.cx.coordination.trailing-shared-cadence", tokenIndices };
    for (let index = 0; index < leftMembers.length; index++) {
      if (leftMembers[index].phase !== predecessor.phase) continue;
      leftMembers[index] = shareSchedule(shareSchedule(leftMembers[index], donor, COURSE, context, courseProof), donor, CADENCE, context, cadenceProof);
    }
    // A fronted cadence is an adjunct of the coordinated phrase.
    const schedule = predecessor.synsem.head.schedule;
    const headStart = predecessor.synsem.head.method?.sourceRange?.start ?? doseSource(memberSigns.get(predecessor)!)?.start;
    if (headStart !== undefined && schedule?.sourceRanges?.some(range => range.end <= headStart))
      for (let index = 0; index < rightMembers.length; index++)
        if (rightMembers[index].phase === phaseOffset)
          rightMembers[index] = shareSchedule(rightMembers[index], predecessor, CADENCE, context);
  }
  const predecessorIndex = leftMembers.length - 1;
  if (eventEllipsis && connective.kind === "coordination") {
    const amount = doseSource(memberSigns.get(predecessor)!) ?? predecessor.sourceRange;
    const group = predecessor.administrationGroup ?? `administration-${amount.start}-${amount.end}`;
    leftMembers[predecessorIndex] = withGroup(leftMembers[predecessorIndex], group);
    rightMembers[0] = withGroup(shareSchedule(rightMembers[0], predecessor, CADENCE, context), group);
    const donor = rightMembers[0], priorSchedule = predecessor.synsem.head.schedule;
    const allowance = sharedAllowance(donor, group,
      priorSchedule?.count === undefined && priorSchedule?.countMax === undefined, predecessor.allowance);
    for (let index = 0; index < leftMembers.length; index++) if (leftMembers[index].administrationGroup === group) {
      leftMembers[index] = shareCalendar(leftMembers[index], donor, context);
      if (allowance) leftMembers[index] = selectAllowance(leftMembers[index], donor, allowance);
    }
    if (allowance) rightMembers[0] = selectAllowance(rightMembers[0], donor, allowance);
  }
  const operation = sequential ? successor.synsem.cont.regimenAdjustment : undefined;
  if (operation) {
    if (operation !== "replace") for (const prior of a.members) {
      if (prior.phase !== predecessor.phase) continue;
      const retained = retainedAntecedent(prior, rightMembers[0], operation, phaseOffset, context);
      if (retained) leftMembers.push(retained);
    }
    rightMembers = rightMembers.map(item => item.synsem.cont.regimenAdjustment && item.phase === phaseOffset
      ? changedMember(item, { ...item.synsem, cont: { ...item.synsem.cont, regimenAdjustment: undefined } }) : item);
  }
  const offset = leftMembers.length;
  const link: HpsgUtteranceLink = { ...connective, from: predecessorIndex, to: offset,
    ...(separate ? { phaseBoundary: true } : {}) };
  const connector = connectiveSigns.get(connective);
  if (connector) connectiveSigns.set(link, connector);
  if (connective.kind === "alternative") {
    const groupId = a.kind === "alternative" ? a.members[0].choice!.groupId
      : "choice-" + connective.sourceRange.start;
    const leftBranch = "branch-" + a.members[0].sourceRange.start;
    const rightBranch = "branch-" + successor.sourceRange.start;
    const branch = (item: HpsgUtteranceMember, flatten: boolean, branchId: string): HpsgUtteranceMember => {
      const choice = flatten && item.choice ? { ...item.choice, groupId }
        : { groupId, branchId, ...(item.choice ? { nested: item.choice } : {}) };
      return changedMember(item, item.synsem, undefined, item.phase, choice);
    };
    for (let index = 0; index < leftMembers.length; index++)
      leftMembers[index] = branch(leftMembers[index], a.kind === "alternative", leftBranch);
    rightMembers = rightMembers.map(item => branch(item, b.kind === "alternative", rightBranch));
  }
  const members = [...leftMembers, ...rightMembers];
  const links = [...a.links, link, ...b.links.map(edge => movedLink(edge, edge.from + offset, edge.to + offset))];
  const adjuncts: HpsgUtteranceAdjunct[] = [];
  for (const scope of a.adjuncts ?? []) {
    const end = connective.kind !== "independent" && scope.to === a.members.length - 1
      ? offset + (b.links.find(edge => edge.kind === "independent")?.from ?? b.members.length - 1) : scope.to;
    const selected = extendSelectedScope(members, scope, scope.from, end, context);
    if (!selected) return undefined;
    adjuncts.push(selected);
  }
  for (const original of b.adjuncts ?? []) {
    const scope = movedScope(original, original.from + offset, original.to + offset);
    let start = scope.from;
    if (connective.kind !== "independent" && original.from === 0) {
      start = 0;
      for (const edge of a.links) if (edge.kind === "independent") start = edge.to;
    }
    const selected = extendSelectedScope(members, scope, start, scope.to, context);
    if (!selected) return undefined;
    adjuncts.push(selected);
  }
  return { kind: connective.kind, members, links, ...(adjuncts.length ? { adjuncts } : {}) };
}
function scheduleAdjunct(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return closed(sign) && Boolean(s.head.schedule) && !s.head.method && !s.head.dose && !s.valence.site &&
    !s.valence.instructionActions?.length && !s.cont.clinicalAdjunct;
}
function negativeAdjunct(sign: HpsgSign): boolean {
  const s = sign.synsem;
  return !s.head.dose && !hasOpenInstructionDirective(s) &&
    Boolean(s.valence.instructionActions?.some(frame => frame.polarity === AdvicePolarity.Negate));
}
function hasAnchors(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule?.when?.length || schedule?.timeOfDay?.length || schedule?.activityTiming?.length ||
    schedule?.dayOfWeek?.length || schedule?.dayOfMonth?.length || schedule?.calendarEvents?.length);
}
function sharedAdjunct(sign: HpsgSign, phrase: HpsgUtterance, phase: number): boolean {
  const s = sign.synsem;
  if (scheduleAdjunct(sign)) return !hasAnchors(s.head.schedule) ||
    phrase.members.every(item => item.phase !== phase || !hasAnchors(item.synsem.head.schedule));
  return Boolean(s.valence.instructionCondition?.predicate) || negativeAdjunct(sign) || closed(sign) && !s.head.method && !s.head.dose && Boolean(s.valence.prn) || closed(sign) &&
    Boolean(s.cont.clinicalAdjunct || s.cont.scopedAdministrations?.length) && !s.head.dose && !s.head.method;
}
function extend(
  phrase: HpsgSign, adjunct: HpsgSign, headSide: "left" | "right", context: HpsgClauseContext
): HpsgUtterance | undefined {
  let value = phrase.synsem.cont.utterance ??
    (adjunct.type === "utterance-adjunct-phrase" && administration(phrase) ? utterance(phrase) : undefined);
  if (!value || adjunct.synsem.cont.utterance || marker(adjunct) || administration(adjunct)) return undefined;
  if (value.pending && headSide === "right") return undefined;
  const anatomical = anatomicalCalendarTarget(adjunct);
  if (anatomical) value = refineAnatomicalMembers(value, adjunct);
  const edge = headSide === "left" ? value.members.length - 1 : 0;
  const phase = value.members[edge].phase;
  const distribute = sharedAdjunct(adjunct, value, phase);
  const entirePhrase = adjunct.type === "utterance-adjunct-phrase" ||
    headSide === "right" && Boolean(adjunct.synsem.valence.instructionCondition?.predicate);
  let domainStart = 0, domainEnd = value.members.length - 1;
  if (entirePhrase) for (const link of value.links) {
    if (link.kind !== "independent") continue;
    if (headSide === "left") domainStart = link.to;
    else { domainEnd = link.from; break; }
  }
  let changed = false;
  const members = value.members.slice();
  for (let index = 0; index < members.length; index++) {
    if (index !== edge && (!distribute || !entirePhrase && members[index].phase !== phase ||
        entirePhrase && (index < domainStart || index > domainEnd))) continue;
    if (index !== edge && hasCalendarRestriction(adjunct.synsem) && hasCalendarRestriction(members[index].synsem))
      continue;
    const site = members[index].synsem.valence.site;
    if (anatomical && (!site || !selectsAnatomicalSite(anatomical.site!, site) ||
        anatomical.dose && anatomical.dose.unit !== members[index].synsem.head.dose?.unit)) continue;
    const original = memberSigns.get(members[index])!;
    const selected = composeAdjunct(original, adjunct, context, headSide);
    if (!selected || !closed(selected)) return undefined;
    // This actual adjunct selects the whole coordinated phrase. Its source
    // remains in evidence, while no one clause claims it as a local qualifier.
    const synsem = distribute && selected.synsem.cont.clinicalAdjunct?.localRanges?.length
      ? { ...selected.synsem, cont: { ...selected.synsem.cont,
        clinicalAdjunct: { ...selected.synsem.cont.clinicalAdjunct, localRanges: [] } } }
      : selected.synsem;
    const prior = members[index];
    members[index] = changedMember(prior, synsem, selected);
    if (prior.daughters) {
      const daughters = prior.daughters.map(daughter => {
        const source = memberSigns.get(daughter)!;
        const composed = composeAdjunct(source, adjunct, context, headSide);
        return composed ? changedMember(daughter, composed.synsem, composed) : daughter;
      });
      const scoped = { ...members[index], daughters };
      memberSigns.set(scoped, memberSigns.get(members[index])!);
      members[index] = scoped;
    }
    if (index === edge || anatomical) members[index] = { ...members[index], sourceRange: {
      start: Math.min(members[index].sourceRange.start, sourceRange(adjunct).start),
      end: Math.max(members[index].sourceRange.end, sourceRange(adjunct).end)
    } };
    if (index === edge || anatomical) memberSigns.set(members[index], synsem === selected.synsem ? selected : { ...selected, synsem,
      fs: { ...selected.fs, features: { ...selected.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } });
    changed = true;
  }
  if (!changed) return undefined;
  const group = members[edge].administrationGroup;
  if (group && distribute && scheduleAdjunct(adjunct)) {
    const prior = value.members.filter(item => item.administrationGroup === group);
    const shareCount = prior.every(item => item.synsem.head.schedule?.count === undefined &&
      item.synsem.head.schedule?.countMax === undefined);
    const allowance = sharedAllowance(members[edge], group, shareCount, members[edge].allowance);
    if (allowance) for (let index = 0; index < members.length; index++)
      if (members[index].administrationGroup === group) members[index] = selectAllowance(members[index], members[edge], allowance);
  }
  let adjuncts = value.adjuncts;
  if (entirePhrase) {
    const scope: HpsgUtteranceAdjunct = { synsem: adjunct.synsem, sourceRange: sourceRange(adjunct),
      from: domainStart, to: domainEnd };
    utteranceAdjunctSigns.set(scope, adjunct);
    adjuncts = [...(adjuncts ?? []), scope];
  }
  return { ...value, members, ...(adjuncts ? { adjuncts } : {}) };
}

/** Binary clause coordination and its adjuncts run inside the one main chart. */
export function utterancePhraseRule(): HpsgPhraseRule<HpsgClauseContext> { return {
  id: "hpsg.phrase.utterance",
  combine(context, left, right, acceptMother) {
    const adjunct = markedClauseAdjunct(left, right, acceptMother);
    if (adjunct) return adjunct;
    if (left.synsem.cont.utterance && right.type === "connector-sign" && right.span.end === context.limit &&
        (right.synsem.cont.coordinationMarker?.implicit ||
          right.synsem.cont.instructionRelationMarkers?.every(link => link.implicit)))
      return makeMother(left, right, left.synsem.cont.utterance, context, this.id, acceptMother);
    const connective = marker(left);
    if (connective && (administration(right) || eventFragment(right) || right.synsem.cont.utterance && !right.synsem.cont.utterance.pending)) {
      const body = utterance(right);
      return makeMother(left, right, { ...body, pending: connective }, context, this.id, acceptMother);
    }
    const pending = right.synsem.cont.utterance?.pending;
    if (pending && administration(left)) {
      const value = join(left, right, pending, context);
      return value && makeMother(left, right, composeUtteranceDaughters(value, context), context, this.id, acceptMother);
    }
    if (juxtaposed(left, right)) {
      const value = join(left, right, { kind: "coordination", implicit: true,
        sourceRange: { start: sourceRange(left).end, end: sourceRange(right).start } }, context);
      return value && makeMother(left, right, composeUtteranceDaughters(value, context), context, this.id, acceptMother);
    }
    const value = left.synsem.cont.utterance || right.type === "utterance-adjunct-phrase"
      ? extend(left, right, "left", context)
      : right.synsem.cont.utterance ? extend(right, left, "right", context) : undefined;
    return value && makeMother(left, right, composeUtteranceDaughters(value, context), context, this.id, acceptMother);
  }
}; }
