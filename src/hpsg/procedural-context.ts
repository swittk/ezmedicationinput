import { registerActionValenceDomain } from "./action-binding";
import { actionValenceCovering, selectedValenceAttachment, type ActionAttachmentInterval, type ActionDaughterKind, type ActionValenceSelection, type HpsgAttachmentClass, type InstructionValenceSelection } from "./action-valence";
import { classifyArgument } from "../advice";
import { isExplicitPrnClauseLead } from "../event-timing-expression";
import { parseInstructionActionProgram, definitionCanRepresentPrimaryAdministration, actionFrameHasExplicitDirective, type InstructionActionProgram } from "../instruction-action-parser";
import {
  isSupplementalHydrationInstruction, isMedicationAdministrationAdvice, frameActionDefinition, actionMatchAt, actionFrameHasEmbeddedModal
} from "../instruction-graph";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type TextRange } from "../types";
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
import { FREQUENCY_SIMPLE_WORDS_DATA, MEAL_TIMING_BY_RELATION, MAXIMUM_COUNT_LEAD_FIRST_TOKENS, coordinationConnectorKind } from "./lexical-classes";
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

/** Before chart admission, a complete typed PRN nominal can own source that
 * generic action fallback left opaque. The remaining fronted conditions retain
 * their full spans and the existing subset cache. */
export function resolveOpaquePrnNominals(context: HpsgClauseContext): ProceduralProgram {
  const program = getProceduralActionProgram(context), spans = program.opaqueSpans;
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
export function selectedPreparationBinding(
  context: Pick<HpsgClauseContext, "tokens" | "options">,
  frame: AdviceFrame,
  program: InstructionActionProgram
): { argument: AdviceFrame["args"][number]; administration: AdviceFrame } | undefined {
  const definition = frameActionDefinition(frame, context.options);
  const measuredTechnique = definition?.procedural && definition.definesDose &&
    !definitionCanRepresentPrimaryAdministration(definition);
  if (frame.polarity === AdvicePolarity.Negate || frame.modality ||
      definition?.semanticClass !== "prepare" && !measuredTechnique) return undefined;
  const amount = frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ??
    frame.args.find(argument => argument.role === AdviceArgumentRole.Theme && argument.quantity && !argument.relation);
  if (!amount?.span) return undefined;
  const index = program.frames.indexOf(frame), use = program.frames[index + 1];
  if (index < 0 || !use || use.polarity === AdvicePolarity.Negate || use.modality ||
      !definitionCanRepresentPrimaryAdministration(frameActionDefinition(use, context.options)) ||
      use.args.some(argument => argument.role !== AdviceArgumentRole.Time &&
        argument.role !== AdviceArgumentRole.MealState && argument.role !== AdviceArgumentRole.Manner &&
        !((argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
          relationHasSemanticClass(argument.relation, "accompaniment")) &&
        !(argument.role === AdviceArgumentRole.Theme &&
          argument.conceptId === "product" && !argument.quantity && !argument.relation))) return undefined;
  const bridge = context.tokens.filter(token => frame.span.end <= token.sourceStart && token.sourceEnd <= use.span.start);
  if (!bridge.some(token => ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)) ||
        coordinationConnectorKind(normalizeTokenLower(token)) === "conjunction") ||
      program.opaqueSpans?.some(span => frame.span.end < span.end && span.start < use.span.start)) return undefined;
  for (let cursor = 0; cursor < bridge.length; cursor++) {
    const token = bridge[cursor], lower = normalizeTokenLower(token);
    if (token.original === "," || token.original === ";" ||
        token.original === "." && token.sourceStart === frame.span.end &&
          dottedDoseUnitAt(context.tokens, token.index - 1) ||
        ACTION_SEQUENCE_RELATION_SURFACES.has(lower) || coordinationConnectorKind(lower) === "conjunction") continue;
    // A complete independent maximum is a bound on this dose, not a second
    // medication or a break in the selected preparation/use sequence.
    const head = maximumCountLeadAt(context, token.index);
    const maximum = head && (maximumDosePerPeriodAt(context, token.index, head) ??
      maximumOccurrenceAt(context, token.index, head));
    const end = maximum?.tokens[maximum.tokens.length - 1]?.sourceEnd;
    if (end === undefined || end > use.span.start) return undefined;
    while (cursor + 1 < bridge.length && bridge[cursor + 1].sourceEnd <= end) cursor++;
  }
  return { argument: amount, administration: use };
}

export function selectedPreparationAmount(
  context: Pick<HpsgClauseContext, "tokens" | "options">,
  frame: AdviceFrame, program: InstructionActionProgram
): AdviceFrame["args"][number] | undefined {
  return selectedPreparationBinding(context, frame, program)?.argument;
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
        !sharesProhibition && !localSibling && !instructionActionsAreSequenced(context, previous.span.end, next.span.start)) break;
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
export function localProcedureDurationSpan(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>
) {
  if (!definition?.procedural || definition.administrationDurationIntroducers?.length ||
      frame.polarity === AdvicePolarity.Negate || frame.modality) return undefined;
  const quantifiedHead = definition.argumentParser === "amount-duration" && frameHasQuantifiedAmount(frame);
  const siteHead = definition.argumentParser === "site-relation" &&
    frame.args.some(argument => argument.role === AdviceArgumentRole.Site);
  if (!quantifiedHead && !siteHead) return undefined;
  return frame.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.span;
}

/** Independent selected cadence licenses administration coverage; other heads retain primary selection. */
export function localAdministrationDurationSpan(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>, program: InstructionActionProgram
) {
  if (!program.interleavedCadences?.has(frame)) return undefined;
  if (!definition?.primaryAdministrationHead || !definition.administrationMethod?.code) return undefined;
  return localProcedureDurationSpan(frame, definition);
}

/** A selected relative clock belongs to its measured Time argument. */
export function procedureOwnsRelativeClock(
  context: HpsgClauseContext, sourceStart: number, value: string, relation: AdviceRelation
): boolean {
  return getProceduralFrames(context).some(frame => frame.span.start < sourceStart &&
    frame.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.relation === relation &&
      arg.span?.start === sourceStart && arg.normalized === value) &&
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
function elapsedProcedureOwnsPrn(
  context: HpsgClauseContext, frame: AdviceFrame, index: number, program: InstructionActionProgram
): boolean {
  const cadence = program.interleavedCadences?.get(frame);
  if (!cadence || frame.polarity === AdvicePolarity.Negate || !frameHasQuantifiedAmount(frame)) return false;
  const end = cadence.measuredReference?.end ?? frame.span.end;
  const lead = context.tokens[index].sourceStart;
  if (end > lead || context.state.input.slice(end, lead).trim()) return false;
  const reasonEnd = knownPrnNominalEndBefore(context, index, context.state.input.length);
  if (reasonEnd === undefined) return false;
  if (!cadence.measuredReference) return true;
  const next = program.frames.find(candidate => candidate.span.start >= reasonEnd);
  // A following conditional directive can use this known symptom as its
  // own antecedent. An expel step completes the measured oral procedure.
  return !next || frame.predicate.semanticClass === "cleanse" &&
    next.predicate.semanticClass === "expel" && next.polarity !== AdvicePolarity.Negate ||
    !instructionActionsAreSequenced(context, reasonEnd, next.span.start);
}

/** The measured preparation and its explicitly selected consuming head form
 * one dose. An adjacent established indication therefore belongs to that dose,
 * before conditional advice can attach to an earlier procedure in the sequence.
 * Nominal PRN proof is independent of conditional-owner closure. */
function preparedAdministrationOwnsPrn(
  context: HpsgClauseContext, frame: AdviceFrame, index: number, program: InstructionActionProgram
): boolean {
  const binding = selectedPreparationBinding(context, frame, program);
  const lead = context.tokens[index].sourceStart;
  if (!binding || binding.administration.span.end > lead ||
      context.state.input.slice(binding.administration.span.end, lead).trim()) return false;
  const reasonEnd = knownPrnNominalEndBefore(context, index, context.state.input.length);
  if (reasonEnd === undefined) return false;
  const following = program.frames.find(candidate => candidate.span.start >= reasonEnd);
  return !following || !instructionActionsAreSequenced(context, reasonEnd, following.span.start);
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
    if (frames.some(previous =>
        elapsedProcedureOwnsPrn(context, previous, index, selectedProgram) ||
        preparedAdministrationOwnsPrn(context, previous, index, selectedProgram))) {
      owners.set(token.index, "procedure-prn");
      continue;
    }
    if (relationHasGrammarFeature(relation, "symptomOnsetPrnLead") && hasSymptomOnsetPrnAt(context, index) &&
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
    const following = frames.find(candidate => {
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
    if (following && (overtConsequent || measuredFollowUp &&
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
): AdviceFrame | undefined {
  const frames = getProceduralFrames(context);
  if (frames.some(frame => frame.span.start <= start && end <= frame.span.end)) return undefined;
  const following = frames.find(frame => frame.span.start >= end &&
    /^[\s,:]*$/u.test(context.state.input.slice(end, frame.span.start)));
  if (!following) return undefined;
  // A selected reference to the preceding administration licenses its undosed
  // procedural consequent even when that verb can otherwise be a dose head.
  if (referencesAdministration && !frameHasQuantifiedAmount(following) &&
      frameActionDefinition(following, context.options)?.procedural) return following;
  return sourceRangeAttachmentClass(context, following.span.start, following.span.end) === "procedure"
    ? following : undefined;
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

export type { HpsgAttachmentClass, ActionValenceSelection } from "./action-valence";

interface ActionDaughters {
  selected: ActionValenceSelection;
  amount?: AdviceFrame["args"][number];
  duration?: AdviceFrame["args"][number];
  site?: AdviceFrame["args"][number];
  immediate: ReadonlySet<AdviceFrame["args"][number]>;
  quantified: boolean;
  firstAdministrationReference: boolean;
}

interface ActionValenceState {
  selection: InstructionValenceSelection;
  daughters: ActionDaughters[];
  selected: boolean;
}
const ACTION_VALENCE_CACHE = new WeakMap<object, ActionValenceState>();

function lexicalActionAttachment(
  context: HpsgClauseContext, frame: AdviceFrame, frames: AdviceFrame[],
  definition: ReturnType<typeof frameActionDefinition>
): Pick<ActionValenceSelection, "attachmentClass" | "refinesAdministration"> {
  let refinesAdministration: AdviceFrame | undefined;
  const selected = (attachmentClass: HpsgAttachmentClass) => ({ attachmentClass,
    ...(attachmentClass === "administration" && refinesAdministration ? { refinesAdministration } : {}) });
  // A warning head keeps its own target even when modal grammar changes the
  // frame force. Its Site is not an affirmative administration destination.
  if (frame.polarity === AdvicePolarity.Negate || definition?.adviceClauseHead ||
      definition?.defaultForce === AdviceForce.Warning || definition?.defaultForce === AdviceForce.Caution ||
      hasMeasuredFirstAdministrationReference(frame)) return selected("procedure");
  if (definition?.semanticClass === "administration_pattern") return selected("administration");
  const counsel = isMedicationAdministrationAdvice(frame, context.options);
  if (counsel || definition?.semanticClass === "administration" && !frameHasQuantifiedAmount(frame)) {
    const priorHeads = frames.filter(prior => prior.span.end <= frame.span.start &&
      prior.polarity !== AdvicePolarity.Negate &&
      definitionCanRepresentPrimaryAdministration(frameActionDefinition(prior, context.options)));
    const repeatedGenericHead = definition?.semanticClass === "administration"
      ? priorHeads.slice().reverse().find(prior => frameHasQuantifiedAmount(prior) &&
          frameActionDefinition(prior, context.options)?.code === definition.code) : undefined;
    if (repeatedGenericHead && !frameHasQuantifiedAmount(frame)) refinesAdministration = repeatedGenericHead;
    if (counsel && priorHeads.length && !repeatedGenericHead) return selected("procedure");
  }
  const hydration = isSupplementalHydrationInstruction(frame, true) &&
    (!frameHasQuantifiedAmount(frame) || hasAdministrationBefore(context, frames, frame.span.start));
  if (definition && !definition.procedural && !hydration) return selected("administration");
  const localRelation = relationHasGrammarFeature(frame.relation, "activityFallback") ||
    frame.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
      relationHasGrammarFeature(argument.relation, "activityFallback"));
  if (localRelation && (frame.args.some(argument => argument.role === AdviceArgumentRole.Activity) ||
      frames.some(prior => prior.span.start < frame.span.start && prior.polarity !== AdvicePolarity.Negate &&
        (() => { const head = frameActionDefinition(prior, context.options);
          return head && (!head.procedural || head.primaryAdministrationHead ||
            prior.args.some(argument => argument.role === AdviceArgumentRole.Site)); })()))) return selected("procedure");
  return selected(definition?.primaryAdministrationHead || frame.args.some(argument => argument.role === AdviceArgumentRole.Site)
    ? "administration" : "procedure");
}

/** The registered head licenses one exact Amount. Both whole-action and
 * head/complement constructions consume this value; neither invents a dose. */
function actionDoseValence(
  context: HpsgClauseContext, frame: AdviceFrame,
  definition: ActionValenceSelection["definition"], attachmentClass: HpsgAttachmentClass,
  program: InstructionActionProgram
): ActionValenceSelection["dose"] {
  if (frame.polarity === AdvicePolarity.Negate ||
      isSupplementalHydrationInstruction(frame, true) && attachmentClass === "procedure") return undefined;
  const preparation = selectedPreparationBinding(context, frame, program);
  const amount = definition?.definesDose
    ? frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ?? preparation?.argument
    : preparation?.argument;
  if (!amount?.quantity) return undefined;
  return {
    actionBinding: { frame, argument: amount,
      ...(preparation?.argument === amount ? { administration: preparation.administration } : {}) },
    attachmentClass: "administration",
    value: amount.quantity.value,
    range: amount.quantity.range ? { ...amount.quantity.range } : undefined,
    unit: amount.quantity.unit,
    ...(amount.quantity.comparator ? { comparator: amount.quantity.comparator } : {})
  };
}

/** Lexical action/argument daughters exist before condition and PRN composition.
 * The later construction replaces these candidate owners once, before the chart. */
function actionValenceCandidates(context: HpsgClauseContext): ActionValenceState {
  const cached = ACTION_VALENCE_CACHE.get(context.state);
  if (cached) return cached;
  const program = getProceduralActionProgram(context), frames = program.frames;
  const daughters = frames.map((frame, index): ActionDaughters => {
    const definition = frameActionDefinition(frame, context.options);
    const previous = frames[index - 1];
    const referenceRange = previous && program.interleavedCadences?.get(previous)?.measuredReference;
    const reference = referenceRange?.start === frame.span.start && referenceRange.end === frame.span.end
      ? { owner: previous } : undefined;
    const attachment = reference ? { attachmentClass: "procedure" as const }
      : lexicalActionAttachment(context, frame, frames, definition);
    const { attachmentClass } = attachment;
    let governorEnd = frames[index + 1]?.span.start ?? context.state.input.length;
    for (const token of context.tokens) {
      if (token.sourceStart < frame.span.end) continue;
      if (token.sourceStart >= governorEnd) break;
      if (/^[;.!?]$/u.test(token.original) || ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(token))) {
        governorEnd = token.sourceStart; break;
      }
    }
    const complements = frame.args.map(argument => {
      const span = actionArgumentSpan(context.state.input, frame, argument);
      // Retain the lexical source fact once so selected complement binding does
      // not reconstruct missing argument spans during chart composition.
      if (!argument.span && span) argument.span = span;
      return { argument, span, attachmentClass };
    });
    return {
      selected: { frame, definition, ...attachment, reference, complements, intervals: [],
        dose: reference ? undefined : actionDoseValence(context, frame, definition, attachmentClass, program),
        governorSpan: { start: frame.span.start, end: governorEnd } },
      amount: frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity),
      duration: frame.args.find(argument => argument.role === AdviceArgumentRole.Duration),
      site: frame.args.find(argument => argument.role === AdviceArgumentRole.Site),
      immediate: new Set(frame.args.filter(argument => isImmediateTime(context, argument))),
      quantified: frameHasQuantifiedAmount(frame),
      firstAdministrationReference: hasMeasuredFirstAdministrationReference(frame)
    };
  });
  const state: ActionValenceState = { daughters, selected: false,
    selection: { actions: daughters.map(daughter => daughter.selected), opaque: program.opaqueSpans ?? [],
      detached: [], admittedScheduleStarts: new Set() } };
  ACTION_VALENCE_CACHE.set(context.state, state);
  return state;
}

function localSequenceTokens(context: HpsgClauseContext, start: number, end: number): boolean {
  return context.tokens.every(token => token.sourceStart < start || token.sourceEnd > end ||
    /^[,;.!?:]$/u.test(token.original) || ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(token)) ||
    coordinationConnectorKind(normalizeTokenLower(token)) === "conjunction");
}

/** The cleansing daughter shares only an explicitly selected treatment target.
 * Other linked hygiene steps retain their own arguments beside the dose. */
function composeCleansingValence(
  context: HpsgClauseContext, daughters: readonly ActionDaughters[], index: number
): HpsgAttachmentClass | undefined {
  const current = daughters[index], { frame, definition } = current.selected;
  if (definition?.semanticClass !== "cleanse") return undefined;
  const frames = daughters.map(daughter => daughter.selected.frame), prior = daughters[index - 1]?.selected.frame;
  if (!current.quantified) {
    const head = context.tokens.findIndex(token => token.sourceStart >= frame.span.start);
    const before = context.tokens[head - 1];
    const adjacent = prior && prior.span.end <= frame.span.start &&
      !context.state.input.slice(prior.span.end, frame.span.start).trim() &&
      !frame.args.some(argument => argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Duration);
    const connected = adjacent || before && (before.original === "," ||
      ACTION_SEQUENCE_RELATION_SURFACES.has(normalizeTokenLower(before)) ||
      coordinationConnectorKind(normalizeTokenLower(before)) === "conjunction");
    if (connected && hasAdministrationBefore(context, frames, frame.span.start, true)) return "procedure";
    const relation = context.tokens.findIndex(token => token.sourceStart >= frame.span.end &&
      !context.state.input.slice(frame.span.end, token.sourceStart).trim());
    if (relation >= 0 && actionEventRelationAt(context, relation)) return "procedure";
    let preparationEnd = frame.span.end;
    for (let next = index + 1; next < daughters.length; next++) {
      const following = daughters[next], selected = following.selected;
      if (selected.frame.span.start < preparationEnd || selected.frame.polarity === AdvicePolarity.Negate ||
          !localSequenceTokens(context, preparationEnd, selected.frame.span.start)) continue;
      if (selected.definition?.semanticClass === "cleanse" && !following.quantified) {
        preparationEnd = selected.frame.span.end; continue;
      }
      if (!selected.definition?.applicationVerb && !following.quantified) continue;
      const site = current.site, recipient = following.site;
      if (site && recipient && (site.coding?.code && site.coding.code === recipient.coding?.code &&
          site.coding.system === recipient.coding?.system || site.normalized && site.normalized === recipient.normalized)) continue;
      if (site && !recipient && selected.definition?.applicationVerb &&
          resolveBodySitePhrase(site.text || site.normalized || "", context.options?.siteCodeMap)
            ?.definition?.treatmentLocus) continue;
      if (selected.definition && !selected.definition.procedural) return "procedure";
    }
    let following = context.tokens.findIndex(token => token.sourceStart >= preparationEnd);
    while (following >= 0 && following < context.limit &&
        localSequenceTokens(context, context.tokens[following].sourceStart, context.tokens[following].sourceEnd)) following++;
    if (following >= 0 && following < context.limit &&
        unownedDoseLexicalEnd(context, frames, following) !== undefined) return "procedure";
  }
  if (definition.primaryAdministrationHead) {
    const previous = daughters.filter(daughter => daughter.selected.frame.span.end <= frame.span.start &&
      daughter.selected.frame.polarity !== AdvicePolarity.Negate);
    const retained = previous.slice().reverse().find(daughter => daughter.selected.definition?.semanticClass === "retain");
    if (retained && previous.some(daughter => daughter.selected.frame.span.end <= retained.selected.frame.span.start &&
        daughter.selected.definition && (!daughter.selected.definition.procedural ||
          daughter.selected.definition.primaryAdministrationHead))) return "procedure";
  }
  return undefined;
}

/** Compose all action valences once, after opaque nominal ownership and before
 * lexical chart admission. Conditional daughters close before prepared-use PRN. */
export function selectInstructionValences(context: HpsgClauseContext): InstructionValenceSelection {
  const state = actionValenceCandidates(context);
  if (state.selected) return state.selection;
  const program = getProceduralActionProgram(context), { daughters } = state;
  const frames = program.frames;
  const conditional = new Set<AdviceFrame>();
  const conditionalCandidates = daughters.some(daughter => {
    const { frame, definition } = daughter.selected;
    return !(frame.polarity !== AdvicePolarity.Negate && !daughter.firstAdministrationReference &&
      frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && (argument.quantity || argument.conceptId))) &&
      !(daughter.site && !definition?.procedural);
  });
  if (conditionalCandidates) for (const owners of conditionalAdviceOwners(context).values())
    if (owners !== "procedure-prn") for (const frame of owners)
      if (isConditionalAdviceFrame(context, frame)) conditional.add(frame);
  // PRN final admission may consult base valence while prepared use composes.
  // It sees closed conditional owners, never a partially filled owner map.
  if (conditional.size) state.selection = { ...state.selection,
    actions: state.selection.actions.map(action => conditional.has(action.frame)
      ? { ...action, attachmentClass: "procedure" } : action) };

  const alternative = medicationGuardForContext(context)?.alternative;
  const selected = daughters.map((daughter, index): ActionValenceSelection => {
    const { frame, definition } = daughter.selected;
    const domain = daughter.selected.governorSpan;
    const governorSpan = alternative && frame.span.end <= alternative.start && alternative.start < domain.end
      ? { start: domain.start, end: alternative.start } : domain;
    let attachmentClass = composeCleansingValence(context, daughters, index) ?? daughter.selected.attachmentClass;
    const intervals: ActionAttachmentInterval[] = [];
    const add = (span: TextRange, owner: HpsgAttachmentClass, kinds?: readonly ActionDaughterKind[],
      match?: ActionAttachmentInterval["match"], required?: TextRange) =>
      intervals.push({ span, attachmentClass: owner, kinds, match, required });
    const complete = (argument: AdviceFrame["args"][number], lower = frame.span.start) => {
      if (argument.span) add({ start: lower, end: argument.span.end }, "administration", undefined, "complete", argument.span);
    };
    if (frame.polarity === AdvicePolarity.Negate || conditional.has(frame) ||
        isFixedClockMealCounsel(context, frame, frames) || daughter.firstAdministrationReference)
      return { ...daughter.selected, governorSpan, attachmentClass: "procedure", intervals };

    const cadence = program.interleavedCadences?.get(frame);
    if (cadence) {
      add(cadence, "administration", ["schedule"]);
      if (cadence.meal) add(cadence.meal, "administration");
      if (cadence.measuredReference && daughter.quantified) {
        add(frame.span, "administration", undefined, "head");
        if (daughter.duration?.span) add({ start: frame.span.start, end: daughter.duration.span.start }, "administration");
      }
    }
    if (daughter.selected.reference)
      return { ...daughter.selected, governorSpan, attachmentClass: "procedure", intervals };

    if (definition?.procedural && !definition.definesDose && !definition.primaryAdministrationHead)
      for (const argument of daughter.immediate) if (argument.span) add(argument.span, "procedure");

    const times = frame.args.filter(argument => argument.role === AdviceArgumentRole.Time);
    // The registered dose valence owns this Amount even when the surrounding
    // action remains a procedure. The same relation licenses a prepared dose.
    const administrationAmount = definition?.definesDose ? daughter.amount
      : selectedPreparationAmount(context, frame, program);
    if (administrationAmount?.span)
      add(frame.span, "administration", ["nominal"], "covers", administrationAmount.span);

    if (isPreparedMedicationUse(context, frame, program)) {
      attachmentClass = "procedure";
      const argumentSpans: TextRange[] = [];
      for (const argument of frame.args) if (argument.span) argumentSpans.push(argument.span);
      argumentSpans.sort((left, right) => left.start - right.start);
      let gapStart = frame.span.start;
      for (const span of argumentSpans) {
        if (gapStart < span.start) add({ start: gapStart, end: span.start }, "administration", ["schedule"]);
        gapStart = Math.max(gapStart, span.end);
      }
      if (gapStart < frame.span.end) add({ start: gapStart, end: frame.span.end }, "administration", ["schedule"]);
      for (const argument of frame.args) if (argument.span && argument.role !== AdviceArgumentRole.Duration &&
          !daughter.immediate.has(argument)) {
        let lower = frame.span.start;
        for (const immediate of daughter.immediate)
          if (immediate.span && immediate.span.end <= argument.span.start) lower = Math.max(lower, immediate.span.end);
        if (![...daughter.immediate].some(immediate => immediate.span &&
            argument.span!.start < immediate.span.end && immediate.span.start < argument.span!.end)) complete(argument, lower);
      }
      return { ...daughter.selected, attachmentClass, intervals };
    }

    if (definition?.semanticClass === "prepare" && definition.definesDose && !frame.modality &&
        frame.args.some(argument => argument.quantity &&
          (argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Amount)) &&
        !frames.some(other => other.span.start >= frame.span.end &&
          definitionCanRepresentPrimaryAdministration(frameActionDefinition(other, context.options)) &&
          other.args.some(argument => argument.role === AdviceArgumentRole.Time) &&
          !isPreparedMedicationUse(context, other, program)))
      for (const time of times) if (time.span && frame.args.every(other => !other.span ||
          other.role === AdviceArgumentRole.Time || other.span.end <= time.span!.start)) complete(time);
    if (definition?.semanticClass === "course" && !frame.modality && daughter.duration?.quantity && daughter.duration.span)
      for (const time of times) complete(time, daughter.duration.span.end);

    for (const complement of daughter.selected.complements) {
      const argument = complement.argument, span = complement.span;
      if (span && argument.role === AdviceArgumentRole.Object && !argument.quantity &&
          !relationHasGrammarFeature(argument.relation, "timeComplement") &&
          !relationHasSemanticClass(argument.relation, "temporal") &&
          !relationHasSemanticClass(argument.relation ?? frame.relation, "locative") &&
          !frame.args.some(amount => amount.role === AdviceArgumentRole.Amount && amount.quantity && amount.span &&
            amount.span.start < span.end && span.start < amount.span.end))
        add(span, "procedure", ["ordinary", "schedule", "phase-onset"]);
    }
    const directIngestion = frame.predicate.lemma === "drink" && definition?.semanticClass === "ingest" &&
      !daughter.quantified && frame.args.some(argument => {
        if (argument.quantity || argument.relation) return false;
        if (argument.role === AdviceArgumentRole.Substance) return true;
        if (argument.role !== AdviceArgumentRole.Object || argument.conceptId || argument.coding?.code) return false;
        const nominal = classifyArgument(argument.normalized ?? argument.text, true);
        return nominal.role !== AdviceArgumentRole.Free || !nominal.conceptId;
      });
    if (directIngestion) add(frame.span, "procedure", ["ordinary", "schedule", "phase-onset"]);
    return { ...daughter.selected, governorSpan, attachmentClass, intervals };
  });

  const detached: ActionAttachmentInterval[] = [];
  for (const cadence of program.interleavedCadences?.values() ?? []) {
    const reference = cadence.measuredReference;
    if (reference?.clockTiming && reference.timing)
      detached.push({ span: { start: reference.timing.start, end: reference.clockTiming.sourceEnd },
        attachmentClass: "procedure", kinds: ["schedule"] });
  }
  for (const token of context.tokens) {
    if (EVENT_TIMING_TOKENS[normalizeTokenLower(token)] !== EventTiming.Immediate ||
        actionValenceCovering(selected, token.sourceStart, token.sourceEnd)) continue;
    let prior: ActionValenceSelection | undefined;
    for (const action of selected) if (action.frame.span.end <= token.sourceStart &&
        !context.state.input.slice(action.frame.span.end, token.sourceStart).trim() &&
        (!prior || prior.frame.span.end < action.frame.span.end)) prior = action;
    if (prior && (prior.frame.polarity === AdvicePolarity.Negate ||
        prior.definition?.procedural && !prior.definition.primaryAdministrationHead))
      detached.push({ span: { start: token.sourceStart, end: token.sourceEnd }, attachmentClass: "procedure" });
  }
  const selection: InstructionValenceSelection = {
    actions: selected, opaque: program.opaqueSpans ?? [], detached,
    admittedScheduleStarts: state.selection.admittedScheduleStarts
  };
  for (let index = 0; index < selected.length; index++) {
    const action = selected[index];
    selected[index] = { ...action,
      dose: conditional.has(action.frame) || action.reference || daughters[index].firstAdministrationReference ? undefined
        : actionDoseValence(context, action.frame, action.definition, action.attachmentClass, program),
      complements: action.complements.map(complement => ({
      ...complement, attachmentClass: complement.span ? selectedValenceAttachment(selection,
        complement.span.start, complement.span.end, complement.argument.role === AdviceArgumentRole.Time ||
        complement.argument.role === AdviceArgumentRole.Duration ? "schedule" : "nominal") : action.attachmentClass
    })) };
  }
  for (const action of selected) {
    const localDuration = action.definition?.procedural &&
      (action.attachmentClass === "procedure" || localProcedureDurationSpan(action.frame, action.definition))
      ? action.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity)
      : undefined;
    registerActionValenceDomain(action.frame, action.governorSpan, selection.opaque, action.dose, localDuration);
  }
  state.selection = selection;
  state.selected = true;
  return selection;
}

/** The full procedural construction consumes the same selected Amount license
 * as an ordinary dose or measured material daughter. */
export function selectedActionDose(context: HpsgClauseContext, frame: AdviceFrame): ActionValenceSelection["dose"] {
  return actionValenceCandidates(context).selection.actions.find(action => action.frame === frame)?.dose;
}

/** A typed duration/nominal construction can ask for its selected lexical head. */
export function selectedActionValenceAt(
  context: HpsgClauseContext, sourceStart: number, sourceEnd = sourceStart + 1
): ActionValenceSelection | undefined {
  const selection = actionValenceCandidates(context).selection;
  return actionValenceCovering(selection.actions, sourceStart, sourceEnd) ??
    selection.actions.find(action => action.governorSpan.start <= sourceStart && sourceEnd <= action.governorSpan.end);
}

/** Record direct source membership when an independently admitted schedule is selected. */
export function admitActionScheduleTokens(context: HpsgClauseContext, tokens: readonly HpsgClauseContext["tokens"][number][]): void {
  const selected = actionValenceCandidates(context).selection.admittedScheduleStarts as Set<number>;
  for (const token of tokens) selected.add(token.sourceStart);
}

export function sourceRangeAttachmentClass(
  context: HpsgClauseContext, start: number, end: number,
  selectedNominal = false, selectedPhaseOnset = false, selectedSchedule = false
): HpsgAttachmentClass {
  return selectedValenceAttachment(actionValenceCandidates(context).selection, start, end,
    selectedNominal ? "nominal" : selectedPhaseOnset ? "phase-onset" : selectedSchedule ? "schedule" : "ordinary");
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
