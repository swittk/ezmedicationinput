import { registerActionLexicalValence } from "./action-binding";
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
function hasMeasuredFirstAdministrationReference(frame: AdviceFrame): boolean {
  return frame.args.some(argument => argument.quantity !== undefined && isFirstAdministrationReference(argument));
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
  const actions = frames.map((frame): ActionValenceSelection => {
    const definition = frameActionDefinition(frame, context.options);
    const attachment = lexicalActionAttachment(frame, definition);
    const { attachmentClass } = attachment;
    const complements = frame.args.map(argument => {
      const span = actionArgumentSpan(context.state.input, frame, argument);
      // Retain the lexical source fact once so selected complement binding does
      // not reconstruct missing argument spans during chart composition.
      if (!argument.span && span) argument.span = span;
      return { argument, span, attachmentClass };
    });
    return { frame, definition, ...attachment, complements,
      dose: actionDoseValence(frame, definition) };
  });
  const state: ActionValenceState = { registered: false,
    selection: { actions, opaque: program.opaqueSpans ?? [] } };
  ACTION_VALENCE_CACHE.set(context.state, state);
  return state;
}

/** Retain only intrinsic lexical argument licenses for selected daughters.
 * Governing scope is established by chart composition, never by candidate intervals. */
export function prepareInstructionCandidates(context: HpsgClauseContext): InstructionValenceSelection {
  const state = actionValenceCandidates(context);
  if (state.registered) return state.selection;
  for (const action of state.selection.actions) {
    const localDuration = action.definition?.procedural && localProcedureDurationSpan(action.frame, action.definition)
      ? action.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity)
      : undefined;
    registerActionLexicalValence(action.frame, action.dose, localDuration);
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
  return actionValenceCovering(selection.actions, sourceStart, sourceEnd);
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
