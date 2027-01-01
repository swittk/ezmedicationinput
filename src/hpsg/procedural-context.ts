import { medicationInstructionActionTypedWithholdingTarget } from "../instruction-action-terminology";
import { argumentEventTiming } from "../instruction-graph-ownership";
import { classifyArgument } from "../advice";
import { isExplicitPrnClauseLead } from "../event-timing-expression";
import { parseInstructionActionProgram, isCareStep, definitionCanRepresentPrimaryAdministration, actionFrameHasExplicitDirective, type InstructionActionProgram } from "../instruction-action-parser";
import {
  isSupplementalHydrationInstruction, frameActionDefinition, actionMatchAt, actionFrameHasEmbeddedModal
} from "../instruction-graph";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame } from "../types";
import { EVENT_TIMING_TOKENS } from "../maps";
import { inferMedicationLocale } from "../locale-detection";
import { isFirstAdministrationReference } from "../instruction-concept-terminology";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { resolveBodySitePhrase } from "../body-site-grammar";
import { ACTION_SEQUENCE_MARKERS, ACTION_SEQUENCE_RELATION_SURFACES, relationHasGrammarFeature, relationHasSemanticClass, resolveActionRelationSurface } from "../relation-terminology";
import { clinicalDurationAt, medicationGuardForContext, maximumCountLeadAt, maximumDosePerPeriodAt, normalizeTokenLower, parseClockToken, type HpsgClauseContext } from "./rule-context";
import { guardHasMeasurement, hasFrontedInstructionCondition, sharedNegativeActionGroupStart } from "./constructions";
import { LexKind } from "../lexer/token-types";
import { dottedDoseUnitAt } from "../lexer/lex";
import { FREQUENCY_SIMPLE_WORDS_DATA, MEAL_TIMING_BY_RELATION, MAXIMUM_COUNT_LEAD_FIRST_TOKENS, coordinationConnectorKind, connectorCoversGap } from "./lexical-classes";
import { explicitDoseLexicalEnd, contextualDoseLexicalEnd } from "./rules/core-rules";
import { cadenceNominalEnd, weekdayNominalAt, isScheduleLead, maximumOccurrenceAt, isIndependentMaximum, cycleSchedulesForContext } from "./rules/timing-rules";
import { hasKnownPrnNominalBefore, hasSymptomOnsetPrnAt, knownPrnNominalEndBefore, prnAt, prnNominalOwnsOpaqueRange } from "./rules/prn-rules";

type OpaqueSpans = NonNullable<InstructionActionProgram["opaqueSpans"]>;
type ProceduralProgram = InstructionActionProgram & { frontedConditionSpans?: OpaqueSpans };
const PROCEDURAL_FRAME_CACHE = new WeakMap<object, ProceduralProgram>();

/** Close the condition with its selected unresolved consequent before
 * lexical admission. A previous action or sentence delimits the search. */
function attachFrontedOpaqueConditions(
  context: Pick<HpsgClauseContext, "state" | "options">,
  program: ProceduralProgram
): void {
  const { frames, opaqueSpans: spans } = program;
  if (!spans?.length) return;
  const { input, tokens } = context.state;
  const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(input));
  const cycles = cycleSchedulesForContext(context);
  let tokenIndex = 0, frameIndex = 0, cycleIndex = 0, floor = 0;
  let expanded: OpaqueSpans | undefined;
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index];
    while (frameIndex < frames.length && frames[frameIndex].span.end <= span.start) {
      floor = Math.max(floor, frames[frameIndex++].span.end);
    }
    while (cycleIndex < cycles.length && cycles[cycleIndex].start < span.start) cycleIndex++;
    const cycle = cycles[cycleIndex];
    if (cycle?.start === span.start && cycle.end === span.end && cycle.maxTreatmentDays !== undefined) {
      // The complete schedule daughter owns this source beside the procedure.
      expanded ??= spans.slice(0, index);
      floor = span.end;
      continue;
    }
    let head: HpsgClauseContext["tokens"][number] | undefined;
    while (tokenIndex < tokens.length && tokens[tokenIndex].sourceStart < span.start) {
      const token = tokens[tokenIndex++];
      if (token.sourceStart < floor) continue;
      if (/^[;.!?]$/u.test(token.original)) {
        head = undefined;
        continue;
      }
      if (head) continue;
      const surface = normalizeTokenLower(token);
      if (lexicon.tokenCue.test(surface) || lexicon.circumstantialCue?.test(surface) ||
          relationHasGrammarFeature(resolveActionRelationSurface(surface), "conditionalTail")) head = token;
    }
    if (head && hasFrontedInstructionCondition(input, tokens, head, span.start, lexicon)) {
      const attached = { ...span, start: head.sourceStart, text: input.slice(head.sourceStart, span.end) };
      (expanded ??= spans.slice(0, index)).push(attached);
      (program.frontedConditionSpans ??= []).push(attached);
    } else expanded?.push(span);
    floor = span.end;
  }
  if (expanded) program.opaqueSpans = expanded.length ? expanded : undefined;
}

/**
 * Parse procedural semantics once per ParserState and share the result across
 * HPSG lexical constructions and graph finalization. Keeping this cache in
 * the HPSG context avoids independently parsing the same action program.
 */
export function getProceduralActionProgram(
  context: Pick<HpsgClauseContext, "state" | "options" | "rawTokens">,
  plannedProgram?: InstructionActionProgram
): ProceduralProgram {
  const cached = PROCEDURAL_FRAME_CACHE.get(context.state);
  if (cached) return cached;
  // The clause owns its scope selections; frame identity still links each
  // selected action to its interleaved cadence.
  const program: ProceduralProgram = plannedProgram ? { ...plannedProgram } : parseInstructionActionProgram(
    context.state.input, 0, context.options, context.rawTokens
  );
  attachFrontedOpaqueConditions(context, program);
  PROCEDURAL_FRAME_CACHE.set(context.state, program);
  return program;
}

/** A need qualifier immediately modifying a prohibited medication belongs
 * to that directive. Share its admitted lexical extent with graph construction
 * before any positive medication can take it as a PRN allowance. */
function attachProhibitedNeed(context: HpsgClauseContext, program: ProceduralProgram): void {
  const { input } = context.state;
  let start = 0;
  let frames: AdviceFrame[] | undefined;
  for (let index = 0; index < program.frames.length; index++) {
    const frame = program.frames[index];
    if (frame.polarity !== AdvicePolarity.Negate || program.interleavedCadences?.has(frame)) continue;
    while (start < context.limit && context.tokens[start].sourceStart < frame.span.end) start++;
    if (start >= context.limit) break;
    const lead = context.tokens[start];
    if (input.slice(frame.span.end, lead.sourceStart).trim() ||
        !isExplicitPrnClauseLead(context.tokens, start) && normalizeTokenLower(lead) !== AdviceRelation.For) continue;
    const definition = frameActionDefinition(frame, context.options);
    if (!definition || !definitionCanRepresentPrimaryAdministration(definition) ||
        medicationInstructionActionTypedWithholdingTarget(definition, frame.args, true) !== true) continue;
    const [need] = prnAt(context, start);
    if (!need?.synsem.valence.prn?.enabled) continue;
    // A bare need modifier can reach a sequence marker before another
    // administration. Its connector belongs to the two actions together.
    const last = need.tokens[need.tokens.length - 1];
    let end = last.sourceEnd;
    if (need.tokens.length > 1 && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(last))) {
      const following = context.tokens.indexOf(last, start) + 1;
      const action = following > start && following < context.limit
        ? actionMatchAt(context.tokens, following, context.options) : undefined;
      if (action && definitionCanRepresentPrimaryAdministration(action.definition))
        end = need.tokens[need.tokens.length - 2].sourceEnd;
    }
    const next = program.frames[index + 1];
    if (next && next.span.start < end) continue;
    const span = { start: frame.span.start, end };
    const args = [...frame.args, { role: AdviceArgumentRole.Free,
      span: { start: lead.sourceStart, end }, text: input.slice(lead.sourceStart, end) }];
    (frames ??= program.frames.slice())[index] = { ...frame, args, span, sourceText: input.slice(span.start, end) };
  }
  if (frames) program.frames = frames;
}

/** Before chart admission, a complete typed PRN nominal can own source that
 * generic action fallback left opaque. The remaining fronted conditions retain
 * their full spans and the existing subset cache. */
export function resolveOpaquePrnNominals(context: HpsgClauseContext): ProceduralProgram {
  const program = getProceduralActionProgram(context), spans = program.opaqueSpans;
  attachProhibitedNeed(context, program);
  if (!spans?.length) return program;
  let nextOpaque = 0;
  let owned: Set<OpaqueSpans[number]> | undefined;
  for (let start = 0; start < context.limit && nextOpaque < spans.length; start++) {
    const token = context.tokens[start];
    while (nextOpaque < spans.length && spans[nextOpaque].start < token.sourceStart) nextOpaque++;
    if (nextOpaque >= spans.length) break;
    if (!isExplicitPrnClauseLead(context.tokens, start, context.state.consumed)) continue;
    const end = prnNominalOwnsOpaqueRange(context, start, spans[nextOpaque]);
    if (end === undefined) continue;
    while (nextOpaque < spans.length && spans[nextOpaque].end <= end)
      (owned ??= new Set()).add(spans[nextOpaque++]);
  }
  if (owned) {
    const remaining = spans.filter(span => !owned.has(span));
    const fronted = program.frontedConditionSpans?.filter(span => !owned.has(span));
    program.opaqueSpans = remaining.length ? remaining : undefined;
    program.frontedConditionSpans = fronted?.length ? fronted : undefined;
  }
  return program;
}

export function getProceduralFrames(
  context: Pick<HpsgClauseContext, "state" | "options" | "rawTokens">
): AdviceFrame[] {
  return getProceduralActionProgram(context).frames;
}


function isImmediateTime(context: Pick<HpsgClauseContext, "tokens">, argument: AdviceFrame["args"][number]): boolean {
  const span = argument.span;
  return argument.role === AdviceArgumentRole.Time && Boolean(span && context.tokens.some(token =>
    span.start <= token.sourceStart && token.sourceEnd <= span.end &&
    EVENT_TIMING_TOKENS[normalizeTokenLower(token)] === EventTiming.Immediate));
}

/** An explicitly sequenced undosed administration can select a measured
 * preparation. Its material quantities and independently named use stay local. */
export function selectedPreparationAmount(
  context: Pick<HpsgClauseContext, "tokens" | "options">,
  frame: AdviceFrame,
  program: InstructionActionProgram
): AdviceFrame["args"][number] | undefined {
  if (frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frameActionDefinition(frame, context.options)?.semanticClass !== "prepare" ||
      frame.args.some(argument => argument.role === AdviceArgumentRole.Time)) return undefined;
  const amount = frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ??
    frame.args.find(argument => argument.role === AdviceArgumentRole.Theme && argument.quantity && !argument.relation);
  if (!amount?.span) return undefined;
  const index = program.frames.indexOf(frame), use = program.frames[index + 1];
  if (index < 0 || !use || use.polarity === AdvicePolarity.Negate || use.modality ||
      !definitionCanRepresentPrimaryAdministration(frameActionDefinition(use, context.options)) ||
      use.args.some(argument => argument.role !== AdviceArgumentRole.Time &&
        argument.role !== AdviceArgumentRole.MealState && !(argument.role === AdviceArgumentRole.Theme &&
          argument.conceptId === "product" && !argument.quantity && !argument.relation))) return undefined;
  const bridge = context.tokens.filter(token => frame.span.end <= token.sourceStart && token.sourceEnd <= use.span.start);
  if (!bridge.some(token => ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)) ||
        coordinationConnectorKind(normalizeTokenLower(token)) === "conjunction") ||
      bridge.some(token => token.original !== "," && token.original !== ";" &&
        !ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)) &&
        coordinationConnectorKind(normalizeTokenLower(token)) !== "conjunction") ||
      program.opaqueSpans?.some(span => frame.span.end < span.end && span.start < use.span.start)) return undefined;
  return amount;
}

const PREPARED_USE_CACHE = new WeakMap<AdviceFrame, boolean>();

type PreparedUseContext = HpsgClauseContext | Pick<HpsgClauseContext, "tokens" | "options">;

/** A separate recurrence or selected PRN licenses each prepared use. Complete
 * duration and maximum constituents are bounds, not independent triggers. */
function preparedUseHasIndependentTrigger(
  context: PreparedUseContext, startSource: number, endSource: number,
  program: InstructionActionProgram
): boolean {
  for (let index = 0; index < context.tokens.length; index++) {
    const token = context.tokens[index];
    if (token.sourceStart < startSource) continue;
    if (token.sourceStart >= endSource) break;
    if (program.opaqueSpans?.some(span => token.sourceStart < span.end && span.start < token.sourceEnd)) continue;
    // The clause grammar supplies this complete cached PRN daughter. Boundary
    // probes without a clinical context retain the ordinary cadence proof.
    if ("clinicalCache" in context && isExplicitPrnClauseLead(context.tokens, index) &&
        prnAt(context, index).some(sign => sign.synsem.valence.prn?.enabled &&
          sign.tokens[sign.tokens.length - 1].sourceEnd <= endSource &&
          !program.opaqueSpans?.some(span => token.sourceStart < span.end &&
            span.start < sign.tokens[sign.tokens.length - 1].sourceEnd))) return true;
    const maximumHead = maximumCountLeadAt(context, index);
    const maximum = maximumHead && (maximumDosePerPeriodAt(context, index, maximumHead) ??
      maximumOccurrenceAt(context, index, maximumHead));
    if (maximum) { index = maximum.headStart + maximum.tokens.length - 1; continue; }
    const duration = clinicalDurationAt(context, index);
    if (duration) { index = duration.end - 1; continue; }
    const end = cadenceNominalEnd(context, index) ?? weekdayNominalAt(context, index)?.end;
    if (end !== undefined && context.tokens[end - 1].sourceEnd <= endSource &&
        !program.opaqueSpans?.some(span => token.sourceStart < span.end &&
          span.start < context.tokens[end - 1].sourceEnd)) return true;
  }
  return false;
}

/** A selected undosed use consumes the previously measured preparation.
 * Its Immediate is local when an independent recurrence, Time or PRN already
 * licenses use; without those, the authored Immediate is executable. */
export function isPreparedMedicationUse(
  context: PreparedUseContext, frame: AdviceFrame, program: InstructionActionProgram
): boolean {
  if (!frame.args.length || frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.args.some(arg => (arg.role !== AdviceArgumentRole.Time &&
        arg.role !== AdviceArgumentRole.MealState && !(arg.role === AdviceArgumentRole.Activity &&
          (arg.conceptId || arg.coding?.code) && relationHasGrammarFeature(arg.relation, "activityFallback")) &&
        !(arg.role === AdviceArgumentRole.Duration && arg.quantity && frame.args.some(activity =>
          activity.role === AdviceArgumentRole.Activity && activity.relation === arg.relation &&
          (activity.conceptId || activity.coding?.code) && relationHasGrammarFeature(arg.relation, "activityFallback")))) || !arg.span) ||
      !frame.args.some(arg => isImmediateTime(context, arg)) ||
      !definitionCanRepresentPrimaryAdministration(frameActionDefinition(frame, context.options))) return false;
  const cached = PREPARED_USE_CACHE.get(frame);
  if (cached !== undefined) return cached;
  const frameIndex = program.frames.indexOf(frame);
  if (frameIndex < 0) return false;
  let selected = false;
  for (let index = frameIndex - 1; index >= 0; index--) {
    const prior = program.frames[index];
    if (prior.span.end > frame.span.start || prior.polarity === AdvicePolarity.Negate || prior.modality ||
        prior.predicate.semanticClass !== "prepare" ||
        prior.args.some(arg => arg.role === AdviceArgumentRole.Time)) break;
    if (!prior.args.some(arg => arg.quantity &&
        (arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Amount))) continue;
    if (!program.opaqueSpans?.some(span => prior.span.end <= span.start && span.end <= frame.span.start)) {
      selected = frame.args.some(arg => arg.role === AdviceArgumentRole.Time && !isImmediateTime(context, arg)) || preparedUseHasIndependentTrigger(
        context, prior.span.end, program.frames[frameIndex + 1]?.span.start ?? Infinity, program);
    }
    break;
  }
  PREPARED_USE_CACHE.set(frame, selected);
  return selected;
}

/** Exact nominal source ownership. A medication noun in some other argument
 * (e.g. an AFTER-taking activity) does not make the held object a drug dose. */
export function actionArgumentSpan(
  input: string, frame: AdviceFrame, argument: AdviceFrame["args"][number]
): { start: number; end: number } | undefined {
  const start = argument.span?.start ?? input.indexOf(argument.text, frame.span.start);
  const end = argument.span?.end ?? start + argument.text.length;
  return start >= frame.span.start && end <= frame.span.end ? { start, end } : undefined;
}

/** Existing action-sequence relation shared by condition closure and lexical ownership. */
export function instructionActionsAreSequenced(
  context: HpsgClauseContext, startSource: number, endSource: number
): boolean {
  if (context.state.input.slice(startSource, endSource).includes(",")) return true;
  return context.tokens.some(token => startSource <= token.sourceStart &&
    token.sourceEnd <= endSource && ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)));
}

/** A later conditional head begins its own instruction. Repeated heads
 * joined inside a Boolean predicate retain their shared predicate owner. */
export function isIndependentAdviceConditionLead(
  context: HpsgClauseContext, index: number, predicateEnd: number
): boolean {
  const token = context.tokens[index];
  if (!token || token.sourceStart < predicateEnd) return false;
  const relation = resolveActionRelationSurface(normalizeTokenLower(token));
  if (!relationHasGrammarFeature(relation, "conditionalTail") ||
      !(relationHasSemanticClass(relation, "conditional") || relationHasSemanticClass(relation, "concessive"))) return false;
  const previous = context.tokens[index - 1];
  return !previous || coordinationConnectorKind(normalizeTokenLower(previous)) === "unknown";
}

/** An independent typed maximum closes the same conditional source scope
 * as a hard clause boundary. Incomplete and predicate-owned counts do not. */
export function hasConditionalAdviceBoundary(
  context: HpsgClauseContext, start: number, end: number, predicateEnd = start, prnStart?: number
): boolean {
  for (let index = 0; index < context.limit; index++) {
    const token = context.tokens[index];
    if (token.sourceEnd > end) break;
    if (token.sourceStart < start) continue;
    if (/^[;.!?]$/u.test(token.original) ||
        isIndependentAdviceConditionLead(context, index, predicateEnd)) return true;
    if (token.sourceStart < predicateEnd || !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(token))) continue;
    const head = maximumCountLeadAt(context, index);
    const maximum = head && (maximumDosePerPeriodAt(context, index, head) ?? maximumOccurrenceAt(context, index, head));
    if (!maximum || maximum.tokens[maximum.tokens.length - 1].sourceEnd > end) continue;
    if (isIndependentMaximum(context, index, maximum)) return true;
    if (prnStart !== undefined && isIndependentMaximum(context, index, maximum, "prn", end) &&
        hasKnownPrnNominalBefore(context, prnStart, token.sourceStart)) return true;
  }
  return false;
}

/** The connector belongs to the selected lexer, including registered aliases. */
export function instructionActionsAreAlternatives(context: HpsgClauseContext, start: number, end: number): boolean {
  const input = context.state.input;
  for (const token of context.tokens) {
    if (token.sourceStart >= end) break;
    if (token.sourceStart < start || token.sourceEnd > end) continue;
    const kind = coordinationConnectorKind(normalizeTokenLower(token));
    if (kind !== "unknown" && connectorCoversGap(input, start, end, token.sourceStart, token.sourceEnd))
      return kind === "disjunction";
  }
  // A registered multi-word surface can span more than one token.
  return coordinationConnectorKind(input.slice(start, end)) === "disjunction";
}

/** Compose the consecutive action daughters selected by one fronted condition. */
export function proceduralInstructionProgram(
  context: HpsgClauseContext, firstTargetIndex: number, frames: AdviceFrame[], end = context.state.input.length, countedProgram = false
): AdviceFrame[] {
  const result = [frames[firstTargetIndex]];
  let previous = frames[firstTargetIndex];
  for (let index = firstTargetIndex + 1; index < frames.length; index += 1) {
    const next = frames[index];
    if (next.span.start >= end) break;
    const gap = context.state.input.slice(previous.span.end, next.span.start);
    // A selected shared prohibition is one directive even with disjunctive
    // coordination. Its fronted condition must cover the complete group.
    const sharesProhibition = next.polaritySource === "shared" &&
      next.polarity === AdvicePolarity.Negate && previous.polarity === AdvicePolarity.Negate;
    const localSibling = countedProgram && !gap.trim() && next.args.length > 0 &&
      !next.args.some(arg => arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Site) &&
      !frameActionDefinition(next, context.options)?.adviceClauseHead;
    if (/[.!?;]/u.test(gap) || hasConditionalAdviceBoundary(context, previous.span.end, next.span.start) ||
        !sharesProhibition && !localSibling && !instructionActionsAreSequenced(context, previous.span.end, next.span.start) &&
        !instructionActionsAreAlternatives(context, previous.span.end, next.span.start)) break;
    result.push(next);
    previous = next;
  }
  return result;
}

/** A written dose outside an already selected action can supply an omitted
 * administration head. The quantity rule remains its semantic owner. */
export function unownedDoseLexicalEnd(
  context: Pick<HpsgClauseContext, "tokens" | "options"> & { limit?: number },
  frames: readonly AdviceFrame[], start: number, limit = context.limit ?? context.tokens.length
): number | undefined {
  const end = explicitDoseLexicalEnd(context.tokens, start, context.options, limit);
  if (end === undefined) return undefined;
  const sourceStart = context.tokens[start].sourceStart;
  const sourceEnd = context.tokens[end - 1].sourceEnd;
  return frames.some(frame => frame.span.start < sourceEnd && sourceStart < frame.span.end)
    ? undefined : end;
}

/** Only the selected Amount role is an administration amount. Quantified
 * Duration, Material and Substance arguments keep their own semantic owners. */
function frameHasQuantifiedAmount(frame: AdviceFrame): boolean {
  return frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity);
}

/** The primary procedure's duration stays with its action. Methods with
 * registered administration runtime keep the independent timing owner. */
function localProcedureDurationSpan(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>
) {
  if (!definition?.procedural || definition.argumentParser !== "amount-duration" ||
      definition.administrationDurationIntroducers?.length ||
      frame.polarity === AdvicePolarity.Negate || frame.modality || !frameHasQuantifiedAmount(frame)) return undefined;
  return frame.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.span;
}

/** Independent selected cadence licenses administration coverage; other heads retain primary selection. */
export function localAdministrationDurationSpan(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>, program: InstructionActionProgram
) {
  if (!program.interleavedCadences?.has(frame) && !program.relativeClocks?.has(frame)) return undefined;
  if (!definition?.primaryAdministrationHead || !definition.administrationMethod?.code) return undefined;
  return localProcedureDurationSpan(frame, definition);
}

/** A selected relative clock belongs to its measured Time argument. */
export function relativeClockProcedure(
  context: HpsgClauseContext, sourceStart: number, value: string
): AdviceFrame | undefined {
  const program = getProceduralActionProgram(context);
  const matches = (arg: AdviceFrame["args"][number]) =>
    arg.role === AdviceArgumentRole.Time &&
    (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After) &&
    arg.span?.start === sourceStart && arg.normalized === value;
  return program.frames.find(frame => frame.span.start < sourceStart &&
    (frame.args.some(matches) || program.interleavedCadences?.get(frame)?.clockAlternatives?.some(matches)) &&
    localProcedureDurationSpan(frame, frameActionDefinition(frame, context.options)));
}

/** Quantified heads and their supported dose-led counterpart prove the
 * preceding medication. A linked trailing procedure may also follow a
 * cadence-only phase; neither proof borrows a selected procedure's arguments. */
function hasAdministrationBefore(
  context: HpsgClauseContext, frames: AdviceFrame[], before: number, allowSchedule = false
): boolean {
  if (frames.some(previous => {
    if (previous.span.end > before || previous.polarity === AdvicePolarity.Negate ||
        !frameHasQuantifiedAmount(previous)) return false;
    const definition = frameActionDefinition(previous, context.options);
    return definition && (!definition.procedural || definition.primaryAdministrationHead);
  })) return true;
  const boundary = context.tokens.findIndex(token => token.sourceStart >= before);
  const limit = boundary < 0 ? context.limit : Math.min(boundary, context.limit);
  for (let index = 0; index < limit; index += 1) {
    if (unownedDoseLexicalEnd(context, frames, index, limit) !== undefined) return true;
    if (allowSchedule && !frames.some(frame => frame.span.start <= context.tokens[index].sourceStart &&
        context.tokens[index].sourceEnd <= frame.span.end) && isScheduleLead(context, index)) return true;
  }
  return false;
}

function undosedProcedureAfterMedication(
  context: HpsgClauseContext, frames: AdviceFrame[], frame: AdviceFrame, conditionStart: number
): boolean {
  return Boolean(frameActionDefinition(frame, context.options)?.procedural &&
    !frameHasQuantifiedAmount(frame) &&
    hasAdministrationBefore(context, frames, Math.min(conditionStart, frame.span.start)));
}

/** The existing relative first-dose Time keeps this measured follow-up local
 * to its instruction rather than creating a second executable administration. */
function hasMeasuredFirstAdministrationReference(frame: AdviceFrame): boolean {
  return frame.args.some(argument => argument.quantity !== undefined && isFirstAdministrationReference(argument));
}

/** One complete cadence may sit between an action and its postfix condition.
 * Independent source material and punctuation do not complete this daughter. */
function completeCadenceBeforeCondition(
  context: HpsgClauseContext, actionEnd: number, markerIndex: number
): boolean {
  const { tokens } = context;
  let cadenceStart = markerIndex;
  while (cadenceStart > 0 && tokens[cadenceStart - 1].sourceStart >= actionEnd) cadenceStart--;
  if (cadenceStart === markerIndex) return true;
  if (cadenceStart + 1 === markerIndex &&
      FREQUENCY_SIMPLE_WORDS_DATA[normalizeTokenLower(tokens[cadenceStart])] !== undefined) return true;
  return cadenceNominalEnd({ tokens, options: context.options, limit: markerIndex }, cadenceStart) === markerIndex;
}

/** A guard joined to the preceding quantified dose can close before an
 * independently sequenced, non-executing follow-up instruction. */
function measuredFollowUpAfterPostfixGuard(
  context: HpsgClauseContext, frames: readonly AdviceFrame[], following: AdviceFrame,
  markerIndex: number, markerStart: number, predicateEnd: number
): boolean {
  const previous = frames[frames.indexOf(following) - 1];
  if (!previous || previous.span.end > markerStart || previous.polarity === AdvicePolarity.Negate || previous.modality ||
      !frameHasQuantifiedAmount(previous) ||
      !definitionCanRepresentPrimaryAdministration(frameActionDefinition(previous, context.options)) ||
      hasMeasuredFirstAdministrationReference(previous)) return false;
  const { tokens } = context;
  let boundary = markerIndex + 1;
  while (boundary < context.limit && tokens[boundary].sourceStart < predicateEnd) boundary++;
  if (tokens[boundary]?.original === ",") boundary++;
  const sequence = tokens[boundary];
  if (!sequence || sequence.sourceEnd > following.span.start ||
      !ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(sequence))) return false;

  // The action frame stops before its schedule. An empty gap or one complete
  // cadence still joins this marker to that dose. Punctuation and independent
  // source material leave the existing fronted analysis in control.
  while (markerIndex > 0 && tokens[markerIndex - 1].sourceStart >= markerStart) markerIndex--;
  return completeCadenceBeforeCondition(context, previous.span.end, markerIndex);
}

const CONDITIONAL_ADVICE_CACHE = new WeakMap<object, Map<number, AdviceFrame[] | "procedure-prn">>();

/** The existing schedule and amount license a complete adjacent indication
 * on this measured action. Numeric guards and unknown clauses keep their
 * conditional production. Reuse the admitted PRN nominal at chart selection. */
function elapsedProcedureConditionOwner(
  context: HpsgClauseContext, frame: AdviceFrame, index: number, program: InstructionActionProgram,
  relation: AdviceRelation | undefined
): AdviceFrame | "procedure-prn" | undefined {
  const cadence = program.interleavedCadences?.get(frame);
  if (!cadence || frame.polarity === AdvicePolarity.Negate || !frameHasQuantifiedAmount(frame)) return undefined;
  const end = cadence.measuredReference?.end ?? frame.span.end;
  const lead = context.tokens[index].sourceStart;
  if (end > lead || context.state.input.slice(end, lead).trim()) return undefined;
  const reasonEnd = knownPrnNominalEndBefore(context, index, context.state.input.length);
  if (reasonEnd === undefined) return undefined;
  const next = program.frames.find(candidate => candidate.span.start >= reasonEnd);
  // A comma with an explicit sequence marker closes this indication before
  // the next directive. A comma alone leaves that directive's condition open.
  // An explicit antecedent still reaches the consequent selection below.
  if (next) {
    // A complete registered alternative closes this indication before the next
    // action even when bare symptom IF is not a general medication guard.
    const gap = context.state.input.slice(reasonEnd, next.span.start);
    const alternative = medicationConditionLexicalFeatures(
      context.options?.locale ?? inferMedicationLocale(context.state.input)).boundaries.alternative.exec(gap);
    if (alternative?.index === 0 && !gap.slice(alternative[0].length).trim()) return "procedure-prn";
    let boundary = index + 1;
    while (boundary < context.limit && context.tokens[boundary].sourceStart < reasonEnd) boundary++;
    const sequence = boundary + 1 < context.limit && context.tokens[boundary]?.original === ","
      ? context.tokens[boundary + 1] : undefined;
    // A distinct postfix guard already licenses the following directive.
    // An adjacent onset still belongs to the measured procedure.
    let postfix = boundary;
    while (postfix < context.limit && (context.tokens[postfix].sourceStart < next.span.end ||
        context.tokens[postfix].original === ",")) postfix++;
    const guarded = postfix < context.limit && isIndependentAdviceConditionLead(context, postfix, next.span.end) &&
      /^[\s,]*$/u.test(context.state.input.slice(next.span.end, context.tokens[postfix].sourceStart));
    if (next.polarity === AdvicePolarity.Negate || guarded ||
        sequence && sequence.sourceEnd <= next.span.start && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(sequence)) &&
          !relationHasSemanticClass(relation, "conditional") && !relationHasSemanticClass(relation, "concessive") ||
        hasConditionalAdviceBoundary(context, reasonEnd, next.span.start)) return "procedure-prn";
  }
  // An explicit conditional antecedent or overt licensed directive can own
  // this symptom; punctuation alone does not select that conditional owner.
  // An expel step completes the measured oral procedure.
  return !next || frame.predicate.semanticClass === "cleanse" &&
    next.predicate.semanticClass === "expel" && next.polarity !== AdvicePolarity.Negate ||
    !instructionActionsAreSequenced(context, reasonEnd, next.span.start) ||
    !relationHasSemanticClass(relation, "conditional") && !relationHasSemanticClass(relation, "concessive") &&
      !actionFrameHasExplicitDirective(context.tokens, next, context.options) ? "procedure-prn" : next;
}

/** One source ownership map shared by PRN, timing and conditional-advice
 * constructions. A complete new dose remains an administration. An undosed
 * action consequent (contact a clinician, take with food) owns its condition
 * and temporal complements rather than changing the standing dose to PRN.
 * @param context Existing token stream and cached action daughters.
 */
function conditionalAdviceOwners(context: HpsgClauseContext): Map<number, AdviceFrame[] | "procedure-prn"> {
  const cached = CONDITIONAL_ADVICE_CACHE.get(context.state);
  if (cached) return cached;
  const owners = new Map<number, AdviceFrame[] | "procedure-prn">();
  CONDITIONAL_ADVICE_CACHE.set(context.state, owners);
  let program: InstructionActionProgram | undefined;
  for (let index = 0; index < context.tokens.length; index++) {
    const token = context.tokens[index];
    const relation = resolveActionRelationSurface(token.canonical ?? token.lower);
    if (!relationHasGrammarFeature(relation, "conditionalTail")) continue;
    const selectedProgram = (program ??= getProceduralActionProgram(context));
    const { frames } = selectedProgram;
    const afterLead = context.state.input.slice(token.sourceEnd);
    const counted = medicationConditionLexicalFeatures(
      context.options?.locale ?? inferMedicationLocale(afterLead)).countedAdviceSituation?.(afterLead);
    if (counted) {
      const antecedentEnd = token.sourceEnd + counted.end;
      const consequent = frames.find(candidate => candidate.span.start >= antecedentEnd &&
        /^[\s,():]*$/u.test(context.state.input.slice(antecedentEnd, candidate.span.start)));
      if (consequent && consequent.args.length > 0 && !consequent.args.some(arg =>
          arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Site)) {
        // The complete situation head owns its count. Its following undosed
        // action has an independent Object/Time complement, not a dose.
        owners.set(token.index, proceduralInstructionProgram(
          context, frames.indexOf(consequent), frames, undefined, true));
        continue;
      }
    }

    // A recognized onset directly after a quantified administration modifies
    // that dose. A procedural action with selected independent recurrence
    // likewise licenses a complete, adjacent indication for its own dose.
    let elapsedOwner: AdviceFrame | "procedure-prn" | undefined;
    if (selectedProgram.interleavedCadences?.size) for (const previous of frames) {
      elapsedOwner = elapsedProcedureConditionOwner(context, previous, index, selectedProgram, relation);
      if (elapsedOwner) break;
    }
    if (elapsedOwner === "procedure-prn") {
      owners.set(token.index, elapsedOwner);
      continue;
    }
    if (!elapsedOwner && relationHasGrammarFeature(relation, "symptomOnsetPrnLead") && hasSymptomOnsetPrnAt(context, index) &&
        frames.some(previous => {
          if (previous.polarity === AdvicePolarity.Negate || previous.span.end > token.sourceStart ||
              context.state.input.slice(previous.span.end, token.sourceStart).trim()) return false;
          const definition = frameActionDefinition(previous, context.options);
          return (definition?.primaryAdministrationHead ||
            definition?.definesDose && definition.administrationMethod) && frameHasQuantifiedAmount(previous);
        })) continue;
    const guard = medicationGuardForContext(context);
    const ownsGuardMarker = guard && guard.start <= token.sourceStart && token.sourceStart < guard.markerEnd;
    const predicateEnd = ownsGuardMarker ? guard.end : token.sourceEnd;
    let frame: AdviceFrame | undefined;
    let postfix = false;
    for (const candidate of frames) {
      if (candidate.span.end > token.sourceStart) continue;
      const measuredFollowUp = hasMeasuredFirstAdministrationReference(candidate);
      const definition = frameActionDefinition(candidate, context.options);
      if (candidate.polarity !== AdvicePolarity.Negate &&
          !definition?.adviceClauseHead &&
          !(definition?.procedural && !definition.primaryAdministrationHead) &&
          !measuredFollowUp && !isSupplementalHydrationInstruction(candidate) &&
          !undosedProcedureAfterMedication(context, frames, candidate, token.sourceStart)) continue;
      const gap = context.state.input.slice(candidate.span.end, token.sourceStart);
      if (measuredFollowUp ? !/^[\s,]*$/u.test(gap) :
          gap.trim() && !completeCadenceBeforeCondition(context, candidate.span.end, index)) continue;
      if (!frame || candidate.span.end > frame.span.end) {
        frame = candidate;
        postfix = true;
      }
    }
    const measuredFollowUp = frame && hasMeasuredFirstAdministrationReference(frame);
    let overtConsequent = false;
    const elapsedInAlternative = Boolean(elapsedOwner && ownsGuardMarker && guard.alternative &&
      elapsedOwner.span.start >= guard.alternative.start);
    if (elapsedInAlternative) {
      // The elapsed owner already proved a measured dose, its own cadence and
      // a complete indication. An alternative directive cannot turn that
      // indication into positive counseling or remove its PRN ownership.
      owners.set(token.index, "procedure-prn");
      continue;
    }
    const following = elapsedOwner ?? frames.find(candidate => {
      if (candidate.span.start < predicateEnd ||
          ownsGuardMarker && guard.alternative && candidate.span.start >= guard.alternative.start ||
          hasConditionalAdviceBoundary(context, token.sourceEnd, candidate.span.start, predicateEnd, token.index)) return false;
      if (!frame) return true;
      overtConsequent = actionFrameHasExplicitDirective(context.tokens, candidate, context.options);
      return Boolean(measuredFollowUp || overtConsequent);
    });
    if (!frame && following && ownsGuardMarker && !guard.alternative && guard.administrationStart === following.span.start &&
        hasMeasuredFirstAdministrationReference(following) &&
        measuredFollowUpAfterPostfixGuard(context, frames, following, index, guard.start, predicateEnd)) continue;
    // An overt directive closes the fronted condition even beside a prior
    // procedure; a delimited measured follow-up keeps its existing license.
    if (following && (following === elapsedOwner || overtConsequent || measuredFollowUp &&
        instructionActionsAreSequenced(context, predicateEnd, following.span.start))) {
      frame = following;
      postfix = false;
    } else frame ??= following;
    // A finite effect or embedded modal activity describes the antecedent.
    // Its separate delimited directive owns the advice and temporal daughters.
    if (!postfix && frame && (frame.predicate.semanticClass === "effect" && !frame.modality ||
        actionFrameHasEmbeddedModal(context.tokens, frame, context.options))) {
      const antecedent = frame;
      const following = frames.find(candidate => candidate.span.start >= antecedent.span.end &&
        !hasConditionalAdviceBoundary(context, antecedent.span.start, candidate.span.start, predicateEnd, token.index));
      if (following && instructionActionsAreSequenced(context, antecedent.span.start, following.span.start)) frame = following;
    }
    if (!frame) continue;
    if (!postfix && frame.polarity !== AdvicePolarity.Negate && selectedProgram.interleavedCadences?.has(frame) &&
        frameHasQuantifiedAmount(frame) && hasKnownPrnNominalBefore(context, index, frame.span.start)) {
      owners.set(token.index, "procedure-prn");
      continue;
    }
    const definition = frameActionDefinition(frame, context.options);
    // A primary-capable procedure can also be the undosed consequent of
    // advice about an already selected medication administration.
    const procedural = frame.polarity === AdvicePolarity.Negate || definition?.adviceClauseHead ||
      definition?.procedural && !definition.primaryAdministrationHead ||
      isSupplementalHydrationInstruction(frame) ||
      undosedProcedureAfterMedication(context, frames, frame, token.sourceStart) ||
      hasMeasuredFirstAdministrationReference(frame);
    // A registered rate administration owns its duration even when the action
    // graph has no scalar Amount daughter. The rate quantity is selected by HPSG.
    const undosedAction = definition && !definition.administrationDurationIntroducers?.length &&
      frame.args.length > 0 && !frame.args.some(argument =>
        argument.role === AdviceArgumentRole.Amount && (argument.quantity || argument.conceptId) ||
        argument.role === AdviceArgumentRole.Site);
    if (undosedAction && !procedural) {
      // A dose nominal can precede its verb in a fronted conditional. It is
      // still an administration daughter, not part of the condition/advice.
      const guardedHeadStart = ownsGuardMarker && guard.administrationStart !== undefined &&
        frame.span.start <= guard.administrationStart && guard.administrationStart < frame.span.end
        ? guard.administrationStart : undefined;
      const headIndex = context.tokens.findIndex(candidate => candidate.sourceStart >= (guardedHeadStart ?? frame.span.start));
      const head = definition?.primaryAdministrationHead || definition?.definesDose && definition.administrationMethod
        ? actionMatchAt(context.tokens, headIndex, context.options) : undefined;
      const doseEnd = head && contextualDoseLexicalEnd(context.tokens, headIndex + head.length, context.options);
      if (doseEnd !== undefined && context.tokens[doseEnd - 1].sourceEnd <= frame.span.end) continue;
      // The shared guard construction already selected this administration
      // boundary, including an undosed timing and registered directive prefixes
      // whose modal frame starts before the administration head.
      if (head && ownsGuardMarker && (guardedHeadStart !== undefined || guard.end === frame.span.start)) continue;
      let clauseStart = 0;
      for (const boundary of context.tokens) {
        if (boundary.sourceEnd > frame.span.start) break;
        // A delimited antecedent owns its own nominals ("if you miss a dose,").
        // Only an amount after that delimiter can be a fronted argument of
        // the following administration head.
        if (/^[,;.!?]$/u.test(boundary.original)) clauseStart = boundary.sourceEnd;
      }
      const hasFrontedDose = context.tokens.some((candidate, index) => {
        if (candidate.sourceStart < clauseStart || index >= headIndex) return false;
        const end = explicitDoseLexicalEnd(context.tokens, index, context.options, headIndex);
        if (end === undefined) return false;
        // A preceding complete administration owns its own amount; it does
        // not turn a later undosed counseling action into a fresh dose.
        return !frames.some(previous => previous !== frame &&
          previous.span.start <= candidate.sourceStart &&
          previous.span.end >= context.tokens[end - 1].sourceEnd &&
          previous.args.some(argument => argument.role === AdviceArgumentRole.Amount));
      });
      if (hasFrontedDose) continue;
      // A complete cadence followed by an unowned dose is another ordering of
      // this administration's daughters. Its temporal argument does not turn
      // the selected head into separate undosed counseling.
      const followingIndex = context.tokens.findIndex(candidate => candidate.sourceStart >= frame.span.end);
      const cadenceEnd = definitionCanRepresentPrimaryAdministration(definition) && followingIndex >= 0
        ? cadenceNominalEnd(context, followingIndex) : undefined;
      if (cadenceEnd !== undefined && unownedDoseLexicalEnd(context, frames, cadenceEnd) !== undefined) continue;
    }
    if (procedural || undosedAction) {
      const frameIndex = frames.indexOf(frame);
      owners.set(token.index, postfix
        ? frames.slice(sharedNegativeActionGroupStart(frames, frameIndex) ?? frameIndex, frameIndex + 1)
        : proceduralInstructionProgram(context, frameIndex, frames,
          ownsGuardMarker ? guard.alternative?.start : undefined));
    }
  }
  return owners;
}

/** Return the conditional's existing action owner, if it is advice rather
 * than a newly quantified administration. */
export function conditionalAdviceProgramAt(context: HpsgClauseContext, index: number): AdviceFrame[] | undefined {
  const token = context.tokens[index];
  if (!token || !relationHasGrammarFeature(
      resolveActionRelationSurface(token.canonical ?? token.lower), "conditionalTail")) return undefined;
  const owner = conditionalAdviceOwners(context).get(index);
  return owner === "procedure-prn" ? undefined : owner;
}

export function hasSelectedProcedurePrn(context: HpsgClauseContext, index: number): boolean {
  return conditionalAdviceOwners(context).get(index) === "procedure-prn";
}

export function conditionalAdviceOwnerAt(context: HpsgClauseContext, index: number): AdviceFrame | undefined {
  const program = conditionalAdviceProgramAt(context, index);
  if (!program?.length) return undefined;
  const last = program[program.length - 1];
  return last.span.end <= context.tokens[index].sourceStart ? last : program[0];
}

/** Range of an explicitly selected counted-advice antecedent. */
export function countedAdviceAntecedentAt(context:HpsgClauseContext,index:number):number|undefined {
  const lead=context.tokens[index];
  if(!lead || !relationHasGrammarFeature(resolveActionRelationSurface(lead.canonical??lead.lower),"conditionalTail"))return undefined;
  const source=context.state.input.slice(lead.sourceEnd);
  const counted=medicationConditionLexicalFeatures(context.options?.locale??inferMedicationLocale(source))
    .countedAdviceSituation?.(source);
  if(!counted)return undefined;
  const end=lead.sourceEnd+counted.end;
  const owner=conditionalAdviceOwnerAt(context,index);
  return owner && owner.span.start>=end && /^[\s,():]*$/u.test(context.state.input.slice(end,owner.span.start))
    ? end:undefined;
}

/** Whether this existing action daughter is governed as conditional advice. */
export function isConditionalAdviceFrame(context: HpsgClauseContext, frame: AdviceFrame): boolean {
  // An unquantified registered style (such as sparingly) is advice; it does
  // not prove a new dose. Typed scalar and qualitative Amounts keep that proof.
  if (frame.polarity !== AdvicePolarity.Negate &&
      frame.args.some(argument => argument.role === AdviceArgumentRole.Amount &&
        (argument.quantity || argument.conceptId)) &&
      !hasMeasuredFirstAdministrationReference(frame)) return false;
  // A selected procedure's Site is its target, not a newly quantified
  // administration. Keep the conditional owner already selected above.
  if (frame.args.some(argument => argument.role === AdviceArgumentRole.Site) &&
      !frameActionDefinition(frame, context.options)?.procedural) return false;
  for (const program of conditionalAdviceOwners(context).values())
    if (program !== "procedure-prn" && program.indexOf(frame) >= 0) return true;
  return false;
}

/** A complete Activity can be local to a prepared use. A leading
 * Immediate can also close that use before its adjacent measured daughter. */
export function preparedUseOwnsActivity(
  context: HpsgClauseContext, start: number, end: number, measured = false
): boolean {
  const program = getProceduralActionProgram(context);
  return program.frames.some(frame => (
    frame.span.start <= start && end <= frame.span.end && frame.args.some(arg =>
      arg.role === AdviceArgumentRole.Activity && arg.span && start <= arg.span.start && arg.span.end <= end) ||
    measured && frame.span.end <= start && !context.state.input.slice(frame.span.end, start).trim()
  ) && isPreparedMedicationUse(context, frame, program));
}

/** Resolve attachment for an already recognized temporal activity nominal.
 * A fronted adjunct lies outside its following procedure's own action span. */
export function followingProcedureOwnsTemporalAdjunct(
  context: HpsgClauseContext,
  start: number,
  end: number,
  referencesAdministration = false
): boolean {
  const frames = getProceduralFrames(context);
  if (frames.some(frame => frame.span.start <= start && end <= frame.span.end)) return false;
  const following = frames.find(frame => frame.span.start >= end &&
    /^[\s,:]*$/u.test(context.state.input.slice(end, frame.span.start)));
  if (!following) return false;
  // A selected reference to the preceding administration licenses its undosed
  // procedural consequent even when that verb can otherwise be a dose head.
  if (referencesAdministration && !frameHasQuantifiedAmount(following) &&
      frameActionDefinition(following, context.options)?.procedural) return true;
  return sourceRangeAttachmentClass(context, following.span.start, following.span.end) === "procedure";
}

/** A later unquantified meal directive describes the existing fixed doses.
 * Separate quantified administrations and directives with their own clocks
 * remain executable administration daughters, not counseling.
 * @param context Source-local HPSG clause and its existing clock lexemes.
 * @param frame The already recognized administration action daughter.
 * @param frames Shared source action frames used to exclude procedural clocks.
 */
function isFixedClockMealCounsel(
  context: HpsgClauseContext, frame: AdviceFrame, frames: readonly AdviceFrame[]
): boolean {
  if (frame.predicate.semanticClass !== "administration" ||
      frame.args.some(arg => arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Site)) return false;
  let hasMealAdjunct = false;
  for (const [relation, events] of MEAL_TIMING_BY_RELATION) {
    if (frame.relation !== relation) continue;
    for (const event of events.keys()) {
      if (frame.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.normalized === event)) {
        hasMealAdjunct = true;
        break;
      }
    }
  }
  if (!hasMealAdjunct) return false;
  const isClock = (index: number) => context.tokens[index].kind === LexKind.TimeLike &&
    parseClockToken(context.tokens[index]) !== undefined;
  if (context.tokens.some((token, index) => token.sourceStart >= frame.span.start &&
      token.sourceEnd <= frame.span.end && isClock(index))) return false;
  let boundary = -1;
  for (const token of context.tokens) {
    if (token.sourceEnd > frame.span.start) break;
    if (/^[;.!?]$/u.test(token.original)) boundary = token.sourceStart;
  }
  if (boundary < 0) return false;
  return context.tokens.some((token, index) => token.sourceEnd <= boundary && isClock(index) &&
    !frames.some(owner => {
      if (owner.span.start > token.sourceStart || owner.span.end < token.sourceEnd) return false;
      const definition = frameActionDefinition(owner, context.options);
      return definition?.procedural && !definition.primaryAdministrationHead;
    }));
}

export type HpsgAttachmentClass = "administration" | "procedure";

export function sourceRangeAttachmentClass(
  context: HpsgClauseContext,
  start: number,
  end: number,
  selectedNominal = false,
  selectedPhaseOnset = false,
  selectedSchedule = false
): HpsgAttachmentClass {
  const program = getProceduralActionProgram(context);
  if (program.opaqueSpans?.some(span => span.start <= start && end <= span.end &&
      !(selectedPhaseOnset && context.clinicalCache.scheduleTokenIndices &&
        context.tokens.some(token => token.sourceStart === span.start &&
          context.clinicalCache.scheduleTokenIndices!.has(token.index))))) return "procedure";
  const frames = program.frames;
  let enclosing: AdviceFrame | undefined;
  let preceding: AdviceFrame | undefined;
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index];
    if (frame.span.start > start) continue;
    if (end > frame.span.end) {
      // Clock lexical coverage includes the registered suffix punctuation.
      // The selected reference frame keeps its semantic span without it.
      const reference = selectedSchedule && program.interleavedCadences?.get(frames[index - 1])?.measuredReference;
      if (reference && reference.clockTiming?.sourceEnd === end && reference.timing && start >= reference.timing.start &&
          frame.span.start === reference.start && frame.span.end === reference.end) return "procedure";
      continue;
    }
    if (!enclosing || frame.span.end - frame.span.start < enclosing.span.end - enclosing.span.start) {
      enclosing = frame;
      preceding = frames[index - 1];
    }
  }
  if (!enclosing) {
    // A bare cadence such as "daily" scopes the medication, even when a
    // preceding auxiliary covering step is locally procedural. Only an
    // exact immediate EVENT lexical daughter can attach across a short gap
    // without an explicit source action range.
    const standaloneEvent = context.tokens.some(token =>
      token.sourceStart <= start && end <= token.sourceEnd &&
      EVENT_TIMING_TOKENS[token.canonical ?? token.lower] === EventTiming.Immediate
    );
    if (!standaloneEvent) return "administration";
    // A temporal adverb may be the next daughter of a scoped procedural
    // predicate even when the action frame's own source span ends at its verb.
    // The closest preceding HPSG action owns it when no other clause or
    // unrelated text intervenes. "Take 1 tab immediately" remains a regimen
    // event, while "do not lie down immediately" modifies the prohibition.
    let nearest: AdviceFrame | undefined;
    for (const frame of frames) {
      if (frame.span.end > start || frame.span.start >= start ||
          context.state.input.slice(frame.span.end, start).trim()) continue;
      if (!nearest || frame.span.end > nearest.span.end) nearest = frame;
    }
    if (nearest) {
      const definition = frameActionDefinition(nearest, context.options);
      if (nearest.polarity === AdvicePolarity.Negate ||
          (definition?.procedural && !definition.primaryAdministrationHead)) {
        return "procedure";
      }
    }
    return "administration";
  }
  if (enclosing.polarity === AdvicePolarity.Negate || isConditionalAdviceFrame(context, enclosing) ||
      isFixedClockMealCounsel(context, enclosing, frames)) return "procedure";
  // An independently measured first-dose offset keeps its local adjuncts
  // with the follow-up action, outside the standing administration's schedule.
  if (hasMeasuredFirstAdministrationReference(enclosing)) return "procedure";
  const interleavedCadence = program.interleavedCadences?.get(enclosing);
  if (interleavedCadence && (selectedSchedule &&
      interleavedCadence.start <= start && end <= interleavedCadence.end ||
      interleavedCadence.meal && interleavedCadence.meal.start <= start && end <= interleavedCadence.meal.end))
    return "administration";
  // The quantified temporal reference keeps its action and amount in the
  // graph. The measured head owns the cadence before the elapsed daughter.
  if (interleavedCadence?.measuredReference && frameHasQuantifiedAmount(enclosing)) {
    const duration = enclosing.args.find(arg => arg.role === AdviceArgumentRole.Duration);
    if (start === enclosing.span.start || duration?.span && end <= duration.span.start) return "administration";
  }
  const reference = preceding && program.interleavedCadences?.get(preceding)?.measuredReference;
  if (reference?.start === enclosing.span.start && reference.end === enclosing.span.end &&
      frameHasQuantifiedAmount(enclosing)) return "procedure";
  // Until owns its selected endpoint. A clock or weekday inside that
  // argument cannot become an independent dose or recurring schedule.
  if (enclosing.args.some(arg => arg.relation === AdviceRelation.Until &&
      (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Result) &&
      arg.span && arg.span.start <= start && end <= arg.span.end)) return "procedure";
  const definition = frameActionDefinition(enclosing, context.options);
  // "Clean the wound daily" is care, not a dose: its own recurrence, and the
  // place when no medicine follows, stay with that step.
  if (isCareStep(enclosing, definition) && enclosing.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
        cadenceNominalEnd({ tokens: context.tokens, options: context.options },
          context.tokens.findIndex(token => token.sourceStart === arg.span!.start)) !== undefined) &&
      (enclosing.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span && arg.span.start <= start && end <= arg.span.end) ||
        !frames.some(other => other.span.start > enclosing!.span.start &&
          definitionCanRepresentPrimaryAdministration(frameActionDefinition(other, context.options))))) return "procedure";
  // A selected Immediate daughter of an auxiliary procedure stays local even
  // when that procedure also has a Site. It cannot make the standing dose STAT.
  if (definition?.procedural && !definition.definesDose && !definition.primaryAdministrationHead &&
      enclosing.args.some(arg => arg.span && arg.span.start <= start && end <= arg.span.end &&
        isImmediateTime(context, arg))) return "procedure";
  // The selected elapsed Duration and following related Time are daughters of
  // this measured administration. Admit the exact registered event, while
  // local elapsed quantities and independently scoped procedures stay local.
  if (definition?.argumentParser === "amount-duration" && definition.definesDose &&
      enclosing.span.start === context.tokens[0]?.sourceStart && end === enclosing.span.end && !enclosing.modality &&
      frameHasQuantifiedAmount(enclosing)) {
    const duration = enclosing.args.find(arg => arg.role === AdviceArgumentRole.Duration);
    if (duration?.span && duration.span.end <= start) {
      let time: (typeof enclosing.args)[number] | undefined;
      for (const arg of enclosing.args) {
        if (arg.role !== AdviceArgumentRole.Time) continue;
        if (time || !arg.span || start > arg.span.start || end !== arg.span.end) {
          time = undefined;
          break;
        }
        time = arg;
      }
      const relation = time?.relation;
      if (time && (relation === "before" || relation === "after" || relation === "with")) {
        const event = argumentEventTiming(time);
        if (event && (MEAL_TIMING_BY_RELATION.get(relation)?.has(event) ||
            relation === "before" && event === EventTiming["Before Sleep"] ||
            relation === "after" && event === EventTiming.Wake)) return "administration";
      }
    }
  }
  const preparedAmount = selectedNominal && !definition?.definesDose && selectedPreparationAmount(context, enclosing, program);
  if (preparedAmount && preparedAmount.span && start <= preparedAmount.span.start &&
      preparedAmount.span.end <= end) return "administration";
  // This is one selected use of the existing preparation, including its
  // complete local Time argument, rather than a second STAT administration.
  if (isPreparedMedicationUse(context, enclosing, program)) {
    // A complete recurrence daughter may intervene before the local Time.
    // Its selected schedule owns that gap; neither the action head nor its
    // Immediate argument becomes a second medication administration.
    if (selectedSchedule && enclosing.args.every(arg =>
        !arg.span || arg.span.end <= start || arg.span.start >= end)) return "administration";
    // Only Immediate is local to the prepared use. Each separately selected
    // Time remains an administration event, including coordinated clocks and
    // event daughters that precede or follow the local Immediate argument.
    if (enclosing.args.some(arg => arg.span && arg.role !== AdviceArgumentRole.Duration && !isImmediateTime(context, arg) &&
        start <= arg.span.start && end === arg.span.end) &&
        enclosing.args.every(arg => !arg.span || arg.span.end <= start || arg.span.start >= end ||
          !isImmediateTime(context, arg))) return "administration";
    return "procedure";
  }
  // A trailing Time on a preparation that defines the medication dose belongs
  // to its ordinary event/clock composition. Other preparations keep local Time.
  if (definition?.semanticClass === "prepare" && definition.definesDose && !enclosing.modality &&
      enclosing.args.some(arg => arg.quantity &&
        (arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Amount)) &&
      enclosing.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
        start <= arg.span.start && end === arg.span.end &&
        enclosing.args.every(other => !other.span || other.role === AdviceArgumentRole.Time ||
          other.span.end <= arg.span!.start)) &&
      !frames.some(other => other.span.start >= enclosing!.span.end &&
        definitionCanRepresentPrimaryAdministration(frameActionDefinition(other, context.options)) &&
        other.args.some(arg => arg.role === AdviceArgumentRole.Time) &&
        !isPreparedMedicationUse(context, other, program))) return "administration";
  // A selected medication continuation keeps its registered Time daughter
  // available to ordinary HPSG event/clock composition. The complete course
  // valence already proves the target and Duration; a MealState is not Time.
  if (definition?.semanticClass === "course" && !enclosing.modality &&
      enclosing.args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.quantity && arg.span &&
        arg.span.end <= start) &&
      enclosing.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
        start <= arg.span.start && end === arg.span.end)) return "administration";
  // A selected unmeasured Object keeps its contained words nominal. The
  // default valence has already separated a complete trailing Time argument;
  // a word inside the remaining noun cannot independently schedule the dose.
  // An unresolved temporal complement or a nominal overlapping the selected
  // medication Amount is not proof of an unmeasured procedural object. A typed
  // HPSG quantity, site or limit likewise takes precedence over this untyped nominal fallback.
  if (!selectedNominal && enclosing.args.some(arg => {
    if (arg.role !== AdviceArgumentRole.Object || arg.quantity ||
        relationHasGrammarFeature(arg.relation, "timeComplement") ||
        relationHasSemanticClass(arg.relation, "temporal") ||
        // A locative fallback is not proof of a procedural material. Its
        // anatomical owner can still resolve coordinated recipients.
        relationHasSemanticClass(arg.relation ?? enclosing!.relation, "locative")) return false;
    const span = actionArgumentSpan(context.state.input, enclosing!, arg);
    return Boolean(span && span.start <= start && end <= span.end &&
      !enclosing.args.some(amount => amount.role === AdviceArgumentRole.Amount && amount.quantity && amount.span &&
        amount.span.start < span.end && span.start < amount.span.end));
  })) return "procedure";
  // A selected undosed Drink keeps its direct consumption nominal and local
  // Time together. A registered Substance identity does not establish a dose.
  // Typed medication nominals and measured amounts retain their administration
  // timing; other ingestion heads retain their selected valence.
  if (!selectedNominal && enclosing.predicate.lemma === "drink" &&
      definition?.semanticClass === "ingest" && !frameHasQuantifiedAmount(enclosing) &&
      enclosing.args.some(arg => {
        if (arg.quantity || arg.relation) return false;
        if (arg.role === AdviceArgumentRole.Substance) return true;
        if (arg.role !== AdviceArgumentRole.Object || arg.conceptId || arg.coding?.code) return false;
        // A complete registered style remains with its existing advice owner;
        // the generic Object fallback is not proof of a beverage nominal.
        const nominal = classifyArgument(arg.normalized ?? arg.text, true);
        return nominal.role !== AdviceArgumentRole.Free || !nominal.conceptId;
      })) return "procedure";
  if (definition?.adviceClauseHead) return "procedure";
  // Places to avoid are never where the medicine goes, however many are listed.
  if (definition?.semanticClass === "avoidance" &&
      enclosing.args.some(arg => arg.role === AdviceArgumentRole.Site)) return "procedure";
  if (definition?.semanticClass === "administration_pattern") return "administration";
  const supplementalHydration = isSupplementalHydrationInstruction(enclosing, true) &&
    (!frameHasQuantifiedAmount(enclosing) || hasAdministrationBefore(context, frames, enclosing.span.start));
  if (definition && !definition.procedural && !supplementalHydration) return "administration";

  const relationCanAttachLocally = relationHasGrammarFeature(enclosing.relation, "activityFallback") ||
    enclosing.args.some(arg => arg.role === AdviceArgumentRole.Activity &&
      relationHasGrammarFeature(arg.relation, "activityFallback"));
  const priorAdministrationCandidate = relationCanAttachLocally && getProceduralFrames(context).some((frame) => {
    if (frame === enclosing || frame.span.start >= enclosing.span.start || frame.polarity === AdvicePolarity.Negate) {
      return false;
    }
    const priorDefinition = frameActionDefinition(frame, context.options);
    return Boolean(
      priorDefinition && (
        !priorDefinition.procedural ||
        priorDefinition.primaryAdministrationHead ||
        frame.args.some((arg) => arg.role === AdviceArgumentRole.Site)
      )
    );
  });
  if (priorAdministrationCandidate) return "procedure";

  const localActivityRelation = relationCanAttachLocally &&
    enclosing.args.some((arg) => arg.role === AdviceArgumentRole.Activity);
  if (localActivityRelation) return "procedure";

  if (definition?.semanticClass === "cleanse") {
    // An undosed preparation keeps its own site when a following quantified
    // administration owns the medication. Explicit shared targets and the
    // existing standalone/qualitative shared-site interpretation remain.
    if (!frameHasQuantifiedAmount(enclosing)) {
      // A linked undosed successor is also local to the already selected
      // administration; its hygiene verb must not become an omitted dose head.
      const headIndex = context.tokens.findIndex(token => token.sourceStart >= enclosing!.span.start);
      const previous = headIndex > 0 ? context.tokens[headIndex - 1] : undefined;
      const adjacentAction = preceding && preceding.span.end <= enclosing.span.start &&
        !context.state.input.slice(preceding.span.end, enclosing.span.start).trim() &&
        !enclosing.args.some(arg => arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration);
      if ((adjacentAction || previous && (previous.original === "," ||
          ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(previous)) ||
          coordinationConnectorKind(normalizeTokenLower(previous)) === "conjunction")) &&
          hasAdministrationBefore(context, frames, enclosing.span.start, true)) return "procedure";
      // An explicit BEFORE/AFTER event link keeps the hygiene action local;
      // its following medication event owns its own dose or anatomical site.
      const link = context.tokens.findIndex(token => token.sourceStart >= enclosing!.span.end &&
        !context.state.input.slice(enclosing!.span.end, token.sourceStart).trim());
      if (link >= 0 && actionEventRelationAt(context, link)) return "procedure";
      let preparationEnd = enclosing.span.end;
      for (const following of frames) {
        if (following.span.start < preparationEnd || following.polarity === AdvicePolarity.Negate) continue;
        const followingDefinition = frameActionDefinition(following, context.options);
        // Only a locally sequenced preparation can share this later dose.
        // An intervening cadence or duration belongs to the wash's own phase.
        if (context.tokens.some(token => token.sourceStart >= preparationEnd &&
            token.sourceEnd <= following.span.start && !/^[,;.!?:]$/u.test(token.original) &&
            !ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)) &&
            coordinationConnectorKind(normalizeTokenLower(token)) !== "conjunction")) continue;
        if (followingDefinition?.semanticClass === "cleanse" && !frameHasQuantifiedAmount(following)) {
          preparationEnd = following.span.end;
          continue;
        }
        if (!followingDefinition?.applicationVerb &&
            !frameHasQuantifiedAmount(following)) continue;
        const site = enclosing.args.find(arg => arg.role === AdviceArgumentRole.Site);
        const followingSite = following.args.find(arg => arg.role === AdviceArgumentRole.Site);
        if (site && followingSite && (site.coding?.code && site.coding.code === followingSite.coding?.code &&
              site.coding.system === followingSite.coding?.system ||
            site.normalized && site.normalized === followingSite.normalized)) continue;
        // A declared treatment locus can supply an omitted application recipient.
        // Generic preparatory anatomy remains local to the cleansing action.
        if (site && !followingSite && followingDefinition?.applicationVerb &&
            resolveBodySitePhrase(site.text || site.normalized || "", context.options?.siteCodeMap)
              ?.definition?.treatmentLocus) continue;
        if (followingDefinition && !followingDefinition.procedural) return "procedure";
      }
      // A dose-led daughter has no action frame. Admit only its existing typed
      // quantity after the same local connectors; cadence or other text stops it.
      let followingIndex = context.tokens.findIndex(token => token.sourceStart >= preparationEnd);
      while (followingIndex >= 0 && followingIndex < context.limit) {
        const token = context.tokens[followingIndex];
        if (!/^[,;.!?:]$/u.test(token.original) &&
            !ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)) &&
            coordinationConnectorKind(normalizeTokenLower(token)) !== "conjunction") break;
        followingIndex += 1;
      }
      if (followingIndex >= 0 && followingIndex < context.limit &&
          unownedDoseLexicalEnd(context, frames, followingIndex) !== undefined) return "procedure";
    }
  }
  if (definition?.primaryAdministrationHead && definition.semanticClass === "cleanse") {
    const priorFrames = getProceduralFrames(context)
      .filter((frame) => frame.span.end <= enclosing.span.start && frame.polarity !== AdvicePolarity.Negate)
      .sort((left, right) => left.span.end - right.span.end);
    const retention = priorFrames.slice().reverse().find((frame) =>
      frameActionDefinition(frame, context.options)?.semanticClass === "retain"
    );
    if (retention) {
      const administrationBeforeRetention = priorFrames.some((frame) => {
        if (frame.span.end > retention.span.start) return false;
        const priorDefinition = frameActionDefinition(frame, context.options);
        return Boolean(priorDefinition && (
          !priorDefinition.procedural || priorDefinition.primaryAdministrationHead
        ));
      });
      if (administrationBeforeRetention) return "procedure";
    }
  }

  if (definition?.primaryAdministrationHead) return "administration";
  return enclosing.args.some((arg) => arg.role === AdviceArgumentRole.Site)
    ? "administration"
    : "procedure";
}


/** A temporal linker between two complete action events is not an opaque condition. */
export function actionEventRelationAt(context: HpsgClauseContext, index: number) {
  const token = context.tokens[index];
  if (!token) return undefined;
  const relation = resolveActionRelationSurface(normalizeTokenLower(token));
  if (!relation || !relationHasSemanticClass(relation, "temporal")) return undefined;
  const frames = getProceduralFrames(context);
  // A selected unit's period stays with that measured event. Other punctuation
  // remains a real boundary; the right daughter must still be a complete event.
  const leftEnd = dottedDoseUnitAt(context.tokens, index - 2)
    ? context.tokens[index - 2].sourceEnd : token.sourceStart;
  const left = frames.find(frame => frame.span.end <= leftEnd &&
    !context.state.input.slice(frame.span.end, leftEnd).trim());
  const right = frames.find(frame => frame.span.start >= token.sourceEnd &&
    !context.state.input.slice(token.sourceEnd, frame.span.start).trim());
  if (!left) return undefined;
  // The omitted-head administration has the same already selected quantity
  // eligibility as an action-framed medication event.
  if (!right) return unownedDoseLexicalEnd(context, frames, index + 1) !== undefined
    ? relation : undefined;
  const ownsAmount = frameHasQuantifiedAmount(right);
  const definition = frameActionDefinition(right, context.options);
  const ownsSite = definition && !definition.procedural &&
    right.args.some(arg => arg.role === AdviceArgumentRole.Site);
  if (!ownsAmount && !ownsSite) return undefined;
  return relation;
}
