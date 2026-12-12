import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import { Token } from "../parser-state";
import {
  HpsgGrammar,
  HpsgMotherAcceptance,
  HpsgSynsem,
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
  return length;
}

function countSynsemFeatures({ head, valence, cont }: HpsgSynsem): number {
  let count = 0;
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
  if (valence.patientInstruction) count += 1;
  if (cont.clinicalAdjunct) count += 1;
  if (cont.clauseKind) count += 1;
  return count;
}

function isBetterSign(candidate: HpsgSign, best: HpsgSign | undefined): boolean {
  if (!best) {
    return true;
  }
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
  const candidateFeatures = countSynsemFeatures(candidate.synsem);
  const bestFeatures = countSynsemFeatures(best.synsem);
  if (candidateFeatures !== bestFeatures) {
    return candidateFeatures > bestFeatures;
  }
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

function isBetterDerivation(
  type: HpsgType, synsem: HpsgSynsem, consumedTokenCount: number,
  score: number, evidenceCount: number, existing: HpsgSign
): boolean {
  const candidateScopes = synsem.nonlocal?.scopeRequirements?.length ?? 0;
  const existingScopes = existing.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  if (candidateScopes !== existingScopes) return candidateScopes < existingScopes;
  if (consumedTokenCount !== existing.consumedTokenIndices.length) {
    return consumedTokenCount > existing.consumedTokenIndices.length;
  }
  if (score !== existing.score) {
    return score > existing.score;
  }
  if (evidenceCount !== existing.evidence.length) {
    return evidenceCount < existing.evidence.length;
  }
  const candidateSpecific = type !== "clause-sign" && type !== "phrase-sign";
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

/** A wide cell first groups by feature count. Only a crowded group
 * needs full hashes. Equality remains mandatory in both representations. */
type ChartBucket = ChartEntry[] | Map<number, ChartEntry[]>;
type ChartCell = ChartEntry[] | Map<number, ChartBucket>;

interface ChartAdmission {
  key: string;
  flat: boolean;
  indexed?: Map<number, ChartBucket>;
  feature: number;
  hash: number;
  bucket?: ChartEntry[];
  slot: number;
  replacement: number;
}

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

  function chartKey(type: HpsgType, start: number, end: number): string {
    const packedType = HPSG_TYPE_SYSTEM.isSubtype(type, "phrase-sign") ? "phrase-sign" : type;
    return `${packedType}|${start}|${end}`;
  }

  const addToIndex = (index: Map<number, ChartEntry[]>, key: number, entry: ChartEntry) => {
    const bucket = index.get(key);
    if (bucket) bucket.push(entry);
    else index.set(key, [entry]);
  };

  const prepareEnqueue = (
    type: HpsgType, start: number, end: number, synsem: HpsgSynsem,
    consumedTokenCount: number, score: number, evidenceCount: number
  ): ChartAdmission | undefined => {
    if (end > limit || start < 0 || end <= start) return undefined;
    const key = chartKey(type, start, end);
    const cell = cells.get(key);
    const flat = Array.isArray(cell);
    const indexed = flat ? undefined : cell;
    const feature = indexed ? countSynsemFeatures(synsem) : 0;
    const group = flat ? cell : indexed?.get(feature);
    const nested = group && !Array.isArray(group) ? group : undefined;
    const hash = nested ? hashStructuredValue(synsem) : 0;
    const bucket = Array.isArray(group) ? group : nested?.get(hash);
    let slot = signs.length;
    let replacement = -1;
    if (bucket) {
      // Only equal typed meanings can replace one another, including in
      // indexed cells where different meanings may have the same hash.
      for (let index = 0; index < bucket.length; index++) {
        const existing = bucket[index];
        if (!equalStructuredValues(existing.sign.synsem, synsem)) continue;
        if (!isBetterDerivation(type, synsem, consumedTokenCount, score, evidenceCount, existing.sign)) return undefined;
        slot = existing.slot;
        replacement = index;
        break;
      }
    }


    return { key, flat, indexed, feature, hash, bucket, slot, replacement };
  };

  const enqueue = (sign: HpsgSign, prepared?: ChartAdmission): void => {
    const admission = prepared ?? prepareEnqueue(sign.type, sign.span.start, sign.span.end, sign.synsem,
      sign.consumedTokenIndices.length, sign.score, sign.evidence.length);
    if (!admission) return;
    const { key, flat, indexed, feature, hash, bucket, slot, replacement } = admission;
    // Preserve the incumbent until the accepted mother has a complete FS.
    if (replacement >= 0) bucket![replacement].slot = -1;

    const entry: ChartEntry = {
      sign, slot, agendaIndex: agenda.length, leftVisitedUntil: 0, rightVisitedUntil: 0
    };
    signs[slot] = sign;
    if (!bucket) {
      if (!indexed) cells.set(key, [entry]);
      else {
        const group = indexed.get(feature);
        if (group && !Array.isArray(group)) group.set(hash, [entry]);
        else indexed.set(feature, [entry]);
      }
    } else if (replacement >= 0) {
      bucket[replacement] = entry;
    } else {
      bucket.push(entry);
      // Most cells have just one or two meanings. Keep their comparison
      // bounded and pay for structural hashing only in wider cells.
      if (flat && bucket.length === 3) {
        const groups = new Map<number, ChartEntry[]>();
        for (const member of bucket) addToIndex(groups, countSynsemFeatures(member.sign.synsem), member);
        cells.set(key, groups);
      } else if (indexed && bucket.length === 8 && indexed.get(feature) === bucket) {
        const byMeaning = new Map<number, ChartEntry[]>();
        for (const member of bucket) addToIndex(byMeaning, hashStructuredValue(member.sign.synsem), member);
        indexed.set(feature, byMeaning);
      }
    }
    agenda.push(entry);
    addToIndex(byStart, sign.span.start, entry);
    addToIndex(byEnd, sign.span.end, entry);
  };

  for (let index = 0; index < limit; index += 1) {
    const lexicalRules = grammar.lexicalRules;
    for (let ruleIndex = 0; ruleIndex < lexicalRules.length; ruleIndex++) {
      const rule = lexicalRules[ruleIndex];
      const matches = rule.match(context, index);
      for (let matchIndex = 0; matchIndex < matches.length; matchIndex++) {
        enqueue(matches[matchIndex]);
      }
    }
  }

  // Reuse one synchronous chart decision; discard it if FS materialization fails.
  let pendingAdmission: ChartAdmission | undefined;
  const acceptMother: HpsgMotherAcceptance = (type, start, end, synsem, consumed, score, evidence) => {
    pendingAdmission = prepareEnqueue(type, start, end, synsem, consumed, score, evidence);
    return pendingAdmission !== undefined;
  };
  const combinePair = (left: HpsgSign, right: HpsgSign) => {
    if (left.span.end !== right.span.start) {
      return;
    }
    const phraseRules = grammar.phraseRules;
    for (let ruleIndex = 0; ruleIndex < phraseRules.length; ruleIndex++) {
      const rule = phraseRules[ruleIndex];
      if (!canCombine(rule, left, right)) {
        continue;
      }
      pendingAdmission = undefined;
      const combined = rule.combine(context, left, right, acceptMother);
      const admission = pendingAdmission;
      pendingAdmission = undefined;
      if (combined) {
        enqueue(combined, admission);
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
  for (let signIndex = 0; signIndex < signs.length; signIndex++) {
    const sign = signs[signIndex];
    if (isBetterSign(sign, best)) {
      best = sign;
    }
  }

  return { signs, best };
}
