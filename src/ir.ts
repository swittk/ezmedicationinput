import { DEFAULT_ROUTE_SYNONYMS } from "./maps";
import { ParserState, Token } from "./parser-state";
import {
  CanonicalEvidence,
  CanonicalAdditionalInstructionExpr,
  CanonicalInstructionCondition,
  CanonicalSigClause,
  CanonicalSourceSpan,
  FhirCoding,
  TextRange
} from "./types";

function computeTrimmedInputRange(input: string): TextRange | undefined {
  if (!input) {
    return undefined;
  }
  const start = input.search(/\S/);
  if (start === -1) {
    return undefined;
  }
  let end = input.length;
  while (end > start && /\s/.test(input[end - 1] ?? "")) {
    end -= 1;
  }
  return { start, end };
}

function clampConfidence(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return Number(value.toFixed(2));
}

function cloneCoding(coding?: FhirCoding): FhirCoding | undefined {
  if (!coding?.code && !coding?.display && !coding?.system) {
    return undefined;
  }
  return {
    code: coding.code,
    display: coding.display,
    system: coding.system,
    version: coding.version
  };
}

function cloneAdditionalInstruction(
  instruction: CanonicalAdditionalInstructionExpr
): { text?: string; coding?: FhirCoding; frames?: CanonicalAdditionalInstructionExpr["frames"] } {
  return {
    text: instruction.text,
    coding: cloneCoding(instruction.coding),
    frames: instruction.frames ? [...instruction.frames] : undefined
  };
}

function buildSourceSpan(
  input: string,
  start: number,
  end: number,
  tokenIndices?: number[]
): CanonicalSourceSpan {
  return {
    start,
    end,
    text: input.slice(start, end),
    tokenIndices: tokenIndices?.length ? [...tokenIndices] : undefined
  };
}

function buildRangeSourceSpan(
  input: string,
  range: TextRange | undefined,
  tokenIndices?: number[]
): CanonicalSourceSpan {
  const safeRange = range ?? { start: 0, end: input.length };
  return buildSourceSpan(input, safeRange.start, safeRange.end, tokenIndices);
}

function spanFromTokenIndices(
  input: string,
  tokens: Token[],
  tokenIndices: number[]
): CanonicalSourceSpan | undefined {
  let start: number | undefined;
  let end: number | undefined;
  const resolvedIndices: number[] = [];

  for (const tokenIndex of tokenIndices) {
    const token = tokens[tokenIndex];
    if (!token) {
      continue;
    }
    resolvedIndices.push(tokenIndex);
    start = start === undefined ? token.sourceStart : Math.min(start, token.sourceStart);
    end = end === undefined ? token.sourceEnd : Math.max(end, token.sourceEnd);
  }

  if (start === undefined || end === undefined) {
    return undefined;
  }

  return buildSourceSpan(input, start, end, resolvedIndices);
}

function buildEvidence(
  rule: string,
  span: CanonicalSourceSpan | undefined,
  note?: string,
  score?: number
): CanonicalEvidence[] {
  if (!span) {
    return [];
  }
  return [
    {
      rule,
      spans: [
        {
          ...span,
          tokenIndices: span.tokenIndices ? [...span.tokenIndices] : undefined
        }
      ],
      note,
      score
    }
  ];
}

function collectLeftoverSpans(internal: ParserState): CanonicalSourceSpan[] {
  const groups: CanonicalSourceSpan[] = [];
  let current: number[] = [];

  const flush = () => {
    if (!current.length) {
      return;
    }
    const span = spanFromTokenIndices(internal.input, internal.tokens, current);
    if (span) {
      groups.push(span);
    }
    current = [];
  };

  for (const token of internal.tokens) {
    if (internal.consumed.has(token.index)) {
      flush();
      continue;
    }

    if (current.length > 0 && token.index !== current[current.length - 1] + 1) {
      flush();
    }

    current.push(token.index);
  }

  flush();
  return groups;
}

function findTokensByLower(
  internal: ParserState,
  matcher: (lower: string) => boolean
): number[] {
  const matches: number[] = [];

  for (const token of internal.tokens) {
    if (!internal.consumed.has(token.index)) {
      continue;
    }
    if (matcher(token.lower)) {
      matches.push(token.index);
    }
  }

  return matches;
}

function buildClauseConfidence(internal: ParserState, leftovers: CanonicalSourceSpan[]): number {
  let confidence = 1;
  confidence -= Math.min(0.4, leftovers.length * 0.12);
  confidence -= Math.min(0.2, internal.warnings.length * 0.08);

  if (!internal.routeCode && !internal.routeText && !internal.siteText && !internal.timingCode) {
    confidence -= 0.05;
  }

  return clampConfidence(confidence);
}

/** Known administration facts for presentation; provisional timing does not authorize execution. */
export function canonicalClauseHasAdministrationSemantics(clause: CanonicalSigClause, includeConstraints = true): boolean {
  const schedule = clause.schedule ?? clause.provisionalSchedule;
  const hasSchedule = Boolean(schedule && (
    schedule.frequency !== undefined ||
    schedule.frequencyMax !== undefined ||
    schedule.period !== undefined ||
    schedule.periodMax !== undefined ||
    schedule.duration !== undefined ||
    schedule.durationMax !== undefined ||
    schedule.durationUnit !== undefined ||
    schedule.boundsStart !== undefined ||
    schedule.boundsEnd !== undefined ||
    schedule.administrationDuration !== undefined ||
    schedule.administrationDurationMax !== undefined ||
    schedule.administrationDurationUnit !== undefined ||
    schedule.administrationDurationRange?.low?.value !== undefined ||
    schedule.administrationDurationRange?.high?.value !== undefined ||
    schedule.offset !== undefined ||
    schedule.offsetMin !== undefined ||
    schedule.offsetMax !== undefined ||
    Boolean(schedule.activityTiming?.length) ||
    (includeConstraints && (schedule.occurrenceCap !== undefined ||
      Boolean(schedule.maxDosePerPeriod?.length || schedule.maxDosePerAdministration?.length) || schedule.countMax !== undefined ||
      schedule.sharedCount?.countMax !== undefined)) ||
    schedule.count !== undefined || schedule.sharedCount?.count !== undefined ||
    schedule.timingCode || schedule.timingText?.trim() ||
    schedule.dayOfWeek?.length || schedule.dayOfMonth?.length ||
    schedule.eventWindow || schedule.clockWindow || schedule.when?.length ||
    schedule.timeOfDay?.length ||
    schedule.calendarEvents?.length
  ));
  return Boolean(
    clause.method?.coding?.code || clause.method?.text ||
    clause.route?.code || clause.route?.text || clause.route?.codingDisplay ||
    clause.site?.coding?.code || clause.site?.text || clause.site?.spatialRelation ||
    clause.dose?.value !== undefined || clause.dose?.range || clause.dose?.unit ||
    clause.prn?.enabled || hasSchedule
  );
}

export function buildCanonicalSigClauses(
  internal: ParserState
): CanonicalSigClause[] {
  return internal.clauses;
}

/**
 * Convert one segment's relative canonical source ranges into full-SIG ranges.
 *
 * Flattened dosage rows may share nested evidence, target, and instruction
 * frames. Keep the same seen-set across their projections so an aliased source
 * span moves once for the segment, not once for every projected dosage.
 *
 * @param clauses Canonical clauses to rebase.
 * @param offset Absolute start of the source segment in the full SIG.
 * @param shiftedSpans Identity set shared by all projections of one segment.
 */
export function shiftCanonicalSigClauses(
  clauses: CanonicalSigClause[],
  offset: number,
  shiftedSpans: WeakSet<object> = new WeakSet<object>(),
  graphOrigin = offset
): void {
  let origin = offset;
  const shiftSpan = (span: TextRange | undefined): void => {
    if (!span || shiftedSpans.has(span)) return;
    shiftedSpans.add(span);
    span.start += origin;
    span.end += origin;
  };
  const shiftInstructionConditionSpans = (condition: CanonicalInstructionCondition | undefined): void => {
    if (!condition) return;
    shiftSpan(condition.span);
    if ("operator" in condition) {
      for (const operand of condition.operands) shiftInstructionConditionSpans(operand);
    }
  };
  const shiftEvidenceSpans = (evidence: CanonicalEvidence[] | undefined): void => {
    for (const entry of evidence ?? []) for (const span of entry.spans) shiftSpan(span);
  };
  const shiftSiteRestrictions = (
    restrictions: NonNullable<CanonicalSigClause["site"]>["restrictions"]
  ): void => {
    for (const restriction of restrictions ?? []) {
      shiftSpan(restriction.range);
      shiftSpan(restriction.markerRange);
      shiftSpan(restriction.predicate.range);
    }
  };

  for (const clause of clauses) {
    shiftSpan(clause.span);
    shiftSpan(clause.raw);
    for (const leftover of clause.leftovers) shiftSpan(leftover);

    shiftEvidenceSpans(clause.evidence);
    shiftEvidenceSpans(clause.dose?.evidence);
    shiftEvidenceSpans(clause.route?.evidence);
    shiftEvidenceSpans(clause.method?.evidence);
    shiftEvidenceSpans(clause.site?.evidence);
    shiftEvidenceSpans(clause.schedule?.evidence);
    shiftEvidenceSpans(clause.provisionalSchedule?.evidence);
    shiftEvidenceSpans(clause.prn?.evidence);

    // All provenance ranges refer to the original clinician instruction.
    // FHIR rows retain their existing independent clause-local metadata.
    shiftSpan(clause.clinicalQuantity?.carrierMaterial?.range);
    shiftSpan(clause.site?.range);
    shiftSiteRestrictions(clause.site?.restrictions);
    const adjuncts = clause.clinicalAdjuncts;
    for (const range of adjuncts?.localRanges ?? []) shiftSpan(range);
    const shiftTarget = (target: NonNullable<CanonicalSigClause["clinicalAdjuncts"]>["conditionTarget"]): void => {
      for (const range of target?.sourceActionRanges ?? []) shiftSpan(range);
      for (const member of target?.members ?? []) shiftTarget(member);
    };
    shiftTarget(adjuncts?.conditionTarget);
    shiftEvidenceSpans(adjuncts?.evidence);
    shiftSpan(adjuncts?.treatmentPause?.range);

    const group = clause.administrationTargetGroup;
    shiftSpan(group?.range);
    for (const target of group?.targets ?? []) {
      shiftSpan(target.range);
      shiftEvidenceSpans(target.evidence);
      shiftSiteRestrictions(target.restrictions);
    }

    for (const scope of clause.instructionScopes ?? []) {
      shiftSpan(scope.span);
      shiftSpan(scope.target);
      shiftInstructionConditionSpans(scope.condition);
      shiftSpan(scope.conditionTiming?.span);
    }

    const graph = clause.instructionGraph;
    origin = graphOrigin;
    shiftSpan(graph?.primaryAdministrationSpan);
    for (const action of graph?.actions ?? []) {
      shiftSpan(action.span);
      for (const arg of action.args) shiftSpan(arg.span);
    }
    for (const connector of graph?.connectorSpans ?? []) shiftSpan(connector);
    for (const opaque of graph?.opaqueSpans ?? []) shiftSpan(opaque);
    for (const relation of graph?.relations ?? []) {
      shiftSpan(relation.span);
      shiftInstructionConditionSpans(relation.condition);
      shiftSpan(relation.conditionTiming?.span);
    }

    origin = offset;
    for (const instruction of clause.additionalInstructions ?? []) {
      shiftEvidenceSpans(instruction.evidence);
      // Actions also referenced in a graph share their frame objects.
      for (const frame of instruction.frames ?? []) {
        shiftSpan(frame.span);
        for (const arg of frame.args) shiftSpan(arg.span);
      }
    }
  }
}
