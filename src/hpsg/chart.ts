import { hasOpenActionDose } from "./action-binding";
import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import { Token } from "../parser-state";
import {
  HpsgGrammar,
  HpsgPhraseRule,
  HpsgSign,
  HpsgType
} from "./signature";
import { HPSG_TYPE_SYSTEM } from "./type-system";

export interface HpsgChartContext {
  tokens: Token[];
}

export interface HpsgChartOptions {
  limit?: number;
  maxIterations?: number;
}

export interface HpsgChartParseResult {
  signs: HpsgSign[];
  best?: HpsgSign;
}

function tokenSpanLength(sign: HpsgSign): number {
  return Math.max(0, sign.span.end - sign.span.start);
}

function ownedScheduleSourceLength(sign: HpsgSign): number {
  let length = 0;
  for (const range of sign.synsem.head.schedule?.sourceRanges ?? []) {
    length += Math.max(0, range.end - range.start);
  }
  for (const event of sign.synsem.cont.eventSelections ?? []) {
    // A completed event valence owns its entire nominal/coordination, including
    // authored alternatives that intentionally supply no executable clock.
    const sourceLength = Math.max(0, event.source.end - event.source.start);
    if (!sign.synsem.head.schedule?.sourceRanges?.some(range =>
        range.start <= event.source.start && event.source.end <= range.end)) length += sourceLength;
  }
  return length;
}

function countSynsemFeatures(sign: HpsgSign): number {
  let count = 0;
  const { head, valence, cont } = sign.synsem;
  if (head.method) count += 1;
  if (head.route) count += 1;
  if (head.dose) count += 1;
  if (head.schedule) {
    count += 1;
    if (head.schedule.repeatCycle) count += 1;
  }
  if (valence.site) count += valence.site.coordination ? 3 : 1;
  if (valence.prn) count += 1;
  if (valence.instructions?.length) count += valence.instructions.length;
  if (valence.instructionActions?.length) count += valence.instructionActions.length;
  if (valence.patientInstruction) count += 1;
  if (cont.clinicalAdjunct) count += 1;
  if (cont.clauseKind) count += 1;
  return count;
}

function isBetterSign(candidate: HpsgSign, best: HpsgSign | undefined): boolean {
  if (!best) {
    return true;
  }
  const candidateOpenEvent = candidate.synsem.valence.instructionSiteEllipsis ||
    candidate.synsem.cont.eventSyntax && candidate.synsem.cont.eventSyntax.kind !== "phrase";
  const bestOpenEvent = best.synsem.valence.instructionSiteEllipsis ||
    best.synsem.cont.eventSyntax && best.synsem.cont.eventSyntax.kind !== "phrase";
  if (Boolean(candidateOpenEvent) !== Boolean(bestOpenEvent)) return !candidateOpenEvent;
  const candidateOpenDose = hasOpenActionDose(candidate.synsem), bestOpenDose = hasOpenActionDose(best.synsem);
  if (candidateOpenDose !== bestOpenDose) return !candidateOpenDose;
  const candidateScopes = candidate.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  const bestScopes = best.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  if (candidateScopes !== bestScopes) return candidateScopes < bestScopes;
  if (candidate.consumedTokenIndices.length !== best.consumedTokenIndices.length) {
    return candidate.consumedTokenIndices.length > best.consumedTokenIndices.length;
  }
  const candidateSpan = tokenSpanLength(candidate);
  const bestSpan = tokenSpanLength(best);
  if (candidateSpan !== bestSpan) {
    return candidateSpan > bestSpan;
  }
  // Equal-span constructions that retain typed schedule ownership are more
  // specific than decompositions that cover the same tokens generically.
  const candidateOwnedSource = ownedScheduleSourceLength(candidate);
  const bestOwnedSource = ownedScheduleSourceLength(best);
  if (candidateOwnedSource !== bestOwnedSource) {
    return candidateOwnedSource > bestOwnedSource;
  }
  const widestEvent = (sign: HpsgSign) => (sign.synsem.cont.eventSelections ?? []).reduce((length, event) =>
    Math.max(length, event.source.end - event.source.start), 0);
  const candidateWidestEvent = widestEvent(candidate), bestWidestEvent = widestEvent(best);
  if (candidateWidestEvent !== bestWidestEvent) return candidateWidestEvent > bestWidestEvent;
  const eventSpecificity = (sign: HpsgSign) => (sign.synsem.cont.eventSelections ?? []).reduce((total, event) =>
    total + event.daughters.reduce((value, daughter) => value + daughter.nominal.specificity, 0), 0);
  const candidateEventSpecificity = eventSpecificity(candidate), bestEventSpecificity = eventSpecificity(best);
  if (candidateEventSpecificity !== bestEventSpecificity) return candidateEventSpecificity > bestEventSpecificity;
  // The selected registered compound head is more specific than a
  // decomposition into its internal lexical words. The source producer binds
  // this extent once. Specificity compares overlapping readings of that head;
  // an unrelated later multiword procedure cannot displace an administration.
  const candidateHead = candidate.synsem.head.method;
  const bestHead = best.synsem.head.method;
  const candidateHeadLength = candidateHead?.lexicalHeadLength ?? 0;
  const bestHeadLength = bestHead?.lexicalHeadLength ?? 0;
  const competingHeadReadings = candidateHead?.sourceRange && bestHead?.sourceRange &&
    candidateHead.sourceRange.start < bestHead.sourceRange.end &&
    bestHead.sourceRange.start < candidateHead.sourceRange.end;
  if (competingHeadReadings && candidateHeadLength !== bestHeadLength)
    return candidateHeadLength > bestHeadLength;
  const candidateFeatures = countSynsemFeatures(candidate);
  const bestFeatures = countSynsemFeatures(best);
  if (candidateFeatures !== bestFeatures) {
    return candidateFeatures > bestFeatures;
  }
  // Among equally complete and informative analyses, the explicitly selected
  // action/argument dose is more specific than an unbound numeric fragment.
  const candidateBoundDose = Boolean(candidate.synsem.head.dose?.actionBinding);
  const bestBoundDose = Boolean(best.synsem.head.dose?.actionBinding);
  if (candidateBoundDose !== bestBoundDose) return candidateBoundDose;
  if (candidate.score !== best.score) {
    return candidate.score > best.score;
  }
  return candidate.evidence.length < best.evidence.length;
}

function typeMatches(actual: HpsgType, expected: HpsgType | undefined): boolean {
  return expected === undefined || HPSG_TYPE_SYSTEM.isSubtype(actual, expected);
}

function canCombine(rule: HpsgPhraseRule<HpsgChartContext>, left: HpsgSign, right: HpsgSign): boolean {
  return typeMatches(left.type, rule.left) && typeMatches(right.type, rule.right);
}

function isBetterDerivation(candidate: HpsgSign, existing: HpsgSign): boolean {
  const candidateOpenDose = hasOpenActionDose(candidate.synsem), existingOpenDose = hasOpenActionDose(existing.synsem);
  if (candidateOpenDose !== existingOpenDose) return !candidateOpenDose;
  const candidateScopes = candidate.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  const existingScopes = existing.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  if (candidateScopes !== existingScopes) return candidateScopes < existingScopes;
  if (candidate.consumedTokenIndices.length !== existing.consumedTokenIndices.length) {
    return candidate.consumedTokenIndices.length > existing.consumedTokenIndices.length;
  }
  if (candidate.score !== existing.score) {
    return candidate.score > existing.score;
  }
  if (candidate.evidence.length !== existing.evidence.length) {
    return candidate.evidence.length < existing.evidence.length;
  }
  const candidateSpecific = candidate.type !== "clause-sign" && candidate.type !== "phrase-sign";
  const existingSpecific = existing.type !== "clause-sign" && existing.type !== "phrase-sign";
  return candidateSpecific && !existingSpecific;
}

interface ChartEntry {
  sign: HpsgSign;
  slot: number;
  agendaIndex: number;
  leftVisitedUntil: number;
  rightVisitedUntil: number;
}

type ChartCell = ChartEntry[] | Map<number, ChartEntry[]>;

export function parseHpsgChart<TContext extends HpsgChartContext>(
  context: TContext,
  grammar: HpsgGrammar<TContext>,
  options: HpsgChartOptions = {}
): HpsgChartParseResult {
  const limit = options.limit ?? context.tokens.length;
  // maxIterations historically bounded whole-chart rescans. In the agenda
  // implementation it bounds processed agenda items, scaled so normal parses
  // retain substantially more headroom than the old rescan loop.
  const maxAgendaItems = options.maxIterations !== undefined
    ? Math.max(options.maxIterations, limit * 8)
    : Math.max(192, limit * limit * 4);
  const signs: HpsgSign[] = [];
  const cells = new Map<string, ChartCell>();
  const agenda: ChartEntry[] = [];
  let agendaCursor = 0;
  const byStart = new Map<number, ChartEntry[]>();
  const byEnd = new Map<number, ChartEntry[]>();

  function chartKey(sign: HpsgSign): string {
    const { type, span } = sign;
    const packedType = HPSG_TYPE_SYSTEM.isSubtype(type, "phrase-sign") ? "phrase-sign" : type;
    return `${packedType}|${span.start}|${span.end}`;
  }

  const addToIndex = (index: Map<number, ChartEntry[]>, key: number, entry: ChartEntry) => {
    const bucket = index.get(key);
    if (bucket) bucket.push(entry);
    else index.set(key, [entry]);
  };

  const enqueue = (sign: HpsgSign): void => {
    if (sign.span.end > limit || sign.span.start < 0 || sign.span.end <= sign.span.start) return;
    const key = chartKey(sign);
    const cell = cells.get(key);
    const flat = Array.isArray(cell);
    const indexed = flat ? undefined : cell;
    const hash = indexed ? hashStructuredValue(sign.synsem) : 0;
    const bucket = flat ? cell : indexed?.get(hash);
    let slot = signs.length;
    let replacement = -1;
    if (bucket) {
      // Only equal typed meanings can replace one another, including in
      // indexed cells where different meanings may have the same hash.
      for (let index = 0; index < bucket.length; index++) {
        const existing = bucket[index];
        if (!equalStructuredValues(existing.sign.synsem, sign.synsem)) continue;
        if (!isBetterDerivation(sign, existing.sign)) return;
        slot = existing.slot;
        replacement = index;
        existing.slot = -1;
        break;
      }
    }

    const entry: ChartEntry = {
      sign, slot, agendaIndex: agenda.length, leftVisitedUntil: 0, rightVisitedUntil: 0
    };
    signs[slot] = sign;
    if (!bucket) {
      if (indexed) indexed.set(hash, [entry]);
      else cells.set(key, [entry]);
    } else if (replacement >= 0) {
      bucket[replacement] = entry;
    } else {
      bucket.push(entry);
      // Most cells have just one or two meanings. Keep their comparison
      // bounded and pay for structural hashing only in wider cells.
      if (flat && bucket.length === 3) {
        const byMeaning = new Map<number, ChartEntry[]>();
        for (const member of bucket) {
          addToIndex(byMeaning, hashStructuredValue(member.sign.synsem), member);
        }
        cells.set(key, byMeaning);
      }
    }
    agenda.push(entry);
    addToIndex(byStart, sign.span.start, entry);
    addToIndex(byEnd, sign.span.end, entry);
  };

  for (let index = 0; index < limit; index += 1) {
    for (const rule of grammar.lexicalRules) {
      for (const sign of rule.match(context, index)) {
        enqueue(sign);
      }
    }
  }

  const combinePair = (left: HpsgSign, right: HpsgSign) => {
    if (left.span.end !== right.span.start) {
      return;
    }
    for (const rule of grammar.phraseRules) {
      if (!canCombine(rule, left, right)) {
        continue;
      }
      const combined = rule.combine(context, left, right);
      if (combined) {
        enqueue(combined);
      }
    }
  };

  while (agendaCursor < agenda.length && agendaCursor < maxAgendaItems) {
    const current = agenda[agendaCursor++];
    if (current.slot < 0) continue;

    // Both directions see pairs. Keep the first visit, including its order.
    // Earlier entries could only visit neighbors already queued when their
    // direction began. New or replacement derivations still get their turn.
    current.leftVisitedUntil = agenda.length;
    const left = byEnd.get(current.sign.span.start);
    if (left) {
      for (let index = 0, count = left.length; index < count; index++) {
        const neighbor = left[index];
        if (neighbor.slot >= 0 && neighbor.rightVisitedUntil <= current.agendaIndex)
          combinePair(neighbor.sign, current.sign);
      }
    }

    current.rightVisitedUntil = agenda.length;
    const right = byStart.get(current.sign.span.end);
    if (right) {
      for (let index = 0, count = right.length; index < count; index++) {
        const neighbor = right[index];
        if (neighbor.slot >= 0 && neighbor.leftVisitedUntil <= current.agendaIndex)
          combinePair(current.sign, neighbor.sign);
      }
    }
  }

  let best: HpsgSign | undefined;
  for (const sign of signs) {
    if (isBetterSign(sign, best)) {
      best = sign;
    }
  }

  return { signs, best };
}
