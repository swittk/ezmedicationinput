import { registerActionValenceDomain } from "./action-binding";
import { actionValenceCovering, type ActionValenceSelection, type HpsgAttachmentClass, type InstructionValenceSelection } from "./action-valence";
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
        elapsedProcedureOwnsPrn(context, previous, index, selectedProgram))) {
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

export type { HpsgAttachmentClass, ActionValenceSelection } from "./action-valence";

interface ActionValenceState {
  selection: InstructionValenceSelection;
  registered: boolean;
}
const ACTION_VALENCE_CACHE = new WeakMap<object, ActionValenceState>();

function lexicalActionAttachment(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>
): Pick<ActionValenceSelection, "attachmentClass"> {
  // These are intrinsic lexical licenses. Relations to another action are
  // selected only when the chart combines those actual daughters.
  if (frame.polarity === AdvicePolarity.Negate || definition?.adviceClauseHead ||
      definition?.defaultForce === AdviceForce.Warning || definition?.defaultForce === AdviceForce.Caution ||
      hasMeasuredFirstAdministrationReference(frame)) return { attachmentClass: "procedure" };
  return { attachmentClass: definition && (!definition.procedural ||
    definition.primaryAdministrationHead || definition.semanticClass === "administration_pattern") ||
    frame.args.some(argument => argument.role === AdviceArgumentRole.Site)
    ? "administration" : "procedure" };
}

/** The registered head licenses one exact Amount. Both whole-action and
 * head/complement constructions consume this value; neither invents a dose. */
function actionDoseValence(
  frame: AdviceFrame, definition: ActionValenceSelection["definition"]
): ActionValenceSelection["dose"] {
  if (frame.polarity === AdvicePolarity.Negate) return undefined;
  const preparation = definition?.semanticClass === "prepare" ||
    Boolean(definition?.procedural && definition.definesDose && !definitionCanRepresentPrimaryAdministration(definition));
  const amount = definition?.definesDose || preparation
    ? frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ??
      (preparation ? frame.args.find(argument => argument.role === AdviceArgumentRole.Theme &&
        argument.quantity && !argument.relation) : undefined) : undefined;
  if (!amount?.quantity) return undefined;
  return {
    actionBinding: { frame, argument: amount,
      ...(preparation ? { preparation: amount.role === AdviceArgumentRole.Theme ? "theme" as const : "amount" as const } : {}) },
    attachmentClass: definition?.definesDose ? "administration" : "procedure",
    value: amount.quantity.value,
    range: amount.quantity.range ? { ...amount.quantity.range } : undefined,
    unit: amount.quantity.unit,
    ...(amount.quantity.comparator ? { comparator: amount.quantity.comparator } : {})
  };
}

/** Cache only intrinsic head/argument candidates. Attachment and scope are
 * selected by the actual chart mothers that consume these daughters. */
function actionValenceCandidates(context: HpsgClauseContext): ActionValenceState {
  const cached = ACTION_VALENCE_CACHE.get(context.state);
  if (cached) return cached;
  const program = getProceduralActionProgram(context), frames = program.frames;
  const actions = frames.map((frame, index): ActionValenceSelection => {
    const definition = frameActionDefinition(frame, context.options);
    const previous = frames[index - 1];
    const referenceRange = previous && program.interleavedCadences?.get(previous)?.measuredReference;
    const reference = referenceRange?.start === frame.span.start && referenceRange.end === frame.span.end
      ? { owner: previous } : undefined;
    const attachment = reference ? { attachmentClass: "procedure" as const }
      : lexicalActionAttachment(frame, definition);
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
    return { frame, definition, ...attachment, reference, complements,
      dose: reference ? undefined : actionDoseValence(frame, definition),
      governorSpan: { start: frame.span.start, end: governorEnd } };
  });
  const state: ActionValenceState = { registered: false,
    selection: { actions, opaque: program.opaqueSpans ?? [] } };
  ACTION_VALENCE_CACHE.set(context.state, state);
  return state;
}

/** Register lexical source extents once after opaque nominal candidates exist.
 * This pass does not choose attachment, inspect neighboring heads, or close scope. */
export function prepareInstructionCandidates(context: HpsgClauseContext): InstructionValenceSelection {
  const state = actionValenceCandidates(context);
  if (state.registered) return state.selection;
  for (const action of state.selection.actions) {
    const localDuration = action.definition?.procedural && localProcedureDurationSpan(action.frame, action.definition)
      ? action.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity)
      : undefined;
    registerActionValenceDomain(action.frame, action.governorSpan, state.selection.opaque, action.dose, localDuration);
  }
  state.registered = true;
  return state.selection;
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
