import { selectedActionOrigin } from "../action-origin";
import { isClockTimeArgument } from "../action-complements";
import { boundedRepeatActivity, dependentRepeatLimit } from "./cadence-argument";
import { intrinsicActionDirective, registerActionLexicalValence } from "./action-binding";
import { ActionPositions, mostSpecificAction, type ActionValenceSelection, type HpsgAttachmentClass, type InstructionValenceSelection } from "./action-valence";
import { briefPhysicalRetentionDuration, definitionCanRepresentPrimaryAdministration } from "../instruction-action-terminology";
import { classifyArgument } from "../advice";
import { isExplicitPrnClauseLead } from "../event-timing-expression";
import { selectedConsequentPrefixAt, instructionActionLexicalCandidates, actionFrameHasExplicitDirective, actionMatchAt, actionFrameHasEmbeddedModal } from "../instruction-action-parser";
import {
  isSupplementalHydrationInstruction, isMedicationAdministrationAdvice, frameActionDefinition
} from "../instruction-graph-ownership";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type TextRange } from "../types";
import { EVENT_TIMING_TOKENS } from "../maps";
import { inferMedicationLocale } from "../locale-detection";
import { isDirectElapsedRepeat, isFirstAdministrationReference, isElapsedRepeatReference } from "../instruction-concept-terminology";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { resolveBodySitePhrase } from "../body-site-grammar";
import { ACTION_SEQUENCE_MARKERS, ACTION_SEQUENCE_RELATION_SURFACES, relationHasGrammarFeature, resolveActionRelationSurface } from "../relation-terminology";
import { clinicalDurationAt, isPunctuation, normalizeTokenLower, parseClockToken, type HpsgClauseContext } from "./rule-context";
import { precedingMedicationAmountEnd } from "./quantity-lexicon";
import { precedingConditionHead, conditionalDirectiveBoundaryAt, guardHasMeasurement, hasFrontedInstructionCondition, sharedNegativeActionGroupStart } from "./constructions";
import { LexKind } from "../lexer/token-types";
import { isSentenceBoundaryChar } from "../lexer/surface";
import { exactSourceTokenIndex } from "./source-ranges";
import { isSentenceSeparator, INSTRUCTION_LEADING_SEPARATORS, LIST_SEPARATORS, FREQUENCY_SIMPLE_WORDS_DATA, MEAL_TIMING_BY_RELATION, MAXIMUM_COUNT_LEAD_FIRST_TOKENS, coordinationConnectorKind } from "./lexical-classes";
import { explicitDoseLexicalEnd, contextualDoseLexicalEnd, explicitRouteEnd } from "./rules/core-rules";
import { cadenceNominalEnd, weekdayNominalAt, isScheduleLead, cycleSchedulesForContext } from "./rules/timing-rules";
import { hasKnownPrnNominalBefore, hasSymptomOnsetPrnAt, knownPrnNominalEndBefore, prnAt, prnNominalOwnsOpaqueRange } from "./rules/prn-rules";

type InstructionCandidates = ReturnType<typeof instructionActionLexicalCandidates>;
const INSTRUCTION_CANDIDATE_CACHE = new WeakMap<object, InstructionCandidates>();
const FRAME_POSITIONS = new WeakMap<InstructionCandidates, ActionPositions>();

function positions(candidates: InstructionCandidates): ActionPositions {
  let index = FRAME_POSITIONS.get(candidates);
  if (!index) FRAME_POSITIONS.set(candidates, index = new ActionPositions(candidates.frames));
  return index;
}

export function actionCandidatePositions(candidates: InstructionCandidates, start: number): readonly number[] {
  return positions(candidates).at(start);
}

export function coveringFrames(context: HpsgClauseContext, start: number, end: number): readonly AdviceFrame[] {
  const candidates = getInstructionActionCandidates(context);
  return positions(candidates).covering(candidates.frames, start, end);
}

export function framesStartingAt(context: HpsgClauseContext, start: number): readonly AdviceFrame[] {
  const candidates = getInstructionActionCandidates(context);
  return positions(candidates).at(start).map(i => candidates.frames[i]);
}

/** Retain intrinsic lexical alternatives once per clause. No candidate supplies
 * another head's scope, opacity, polarity or completed argument ownership. */
export function getInstructionActionCandidates(
  context: HpsgClauseContext
): InstructionCandidates {
  const cached = INSTRUCTION_CANDIDATE_CACHE.get(context.state);
  if (cached) return cached;
  const locale = context.options?.locale ?? inferMedicationLocale(context.state.input);
  const cycleCue = medicationConditionLexicalFeatures(locale).calendar.cycle.cue;
  let calendarStarts: Set<number> | undefined;
  if (cycleCue.test(context.state.input)) for (const [start, cycle] of cycleSchedulesForContext(context))
    if (cycle.kind === "calendar-days") (calendarStarts ??= new Set()).add(start);
  const candidates = instructionActionLexicalCandidates(
    context.state.input, context.options, context.rawTokens,
    (start, compound, required) => explicitRouteEnd(context, start, compound, required), context.dateSpans,
    at => conditionalDirectiveBoundaryAt(context, at), calendarStarts
  );
  INSTRUCTION_CANDIDATE_CACHE.set(context.state, candidates);
  return candidates;
}

/** These are intrinsic candidates; only chart selection grants an action role. */
export function getProceduralFrames(
  context: HpsgClauseContext
): AdviceFrame[] {
  return getInstructionActionCandidates(context).frames;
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
function localProcedureDuration(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>
) {
  if (!definition?.procedural || definition.administrationDurationIntroducers?.length ||
      frame.polarity === AdvicePolarity.Negate || frame.modality) return undefined;
  const retention = briefPhysicalRetentionDuration(definition, frame.args);
  if (retention) return retention;
  // A Site-capable procedure may select a measured dose rather than an
  // anatomical Site. Its separately selected local elapsed argument keeps
  // that owner; a medication course has no such Duration on the Action.
  // The local duration of an amount/duration verb does not require an
  // Amount. The selected original argument, not a missing dose, proves it.
  const durationOrAmountHead = definition.argumentParser === "amount-duration" ||
    definition.argumentParser === "site-relation" && definition.acceptsAmount && definition.definesDose &&
      frameHasQuantifiedAmount(frame);
  const siteHead = (definition.argumentParser === "site-relation" ||
    definition.argumentParser === undefined && definition.semanticClass === "cleanse") &&
    frame.args.some(argument => argument.role === AdviceArgumentRole.Site);
  const durationHead = definition.argumentParser === "duration" || definition.argumentParser === "duration-activity";
  const objectHead = definition.argumentParserConfig?.directObjectDuration &&
    frame.args.some(argument => argument.role === AdviceArgumentRole.Object);
  if (!durationOrAmountHead && !siteHead && !durationHead && !objectHead) return undefined;
  const duration = frame.args.find(argument => argument.role === AdviceArgumentRole.Duration);
  return duration?.span ? duration : undefined;
}

/** Only a selected measured Time can make a dose reference dependent. */
function hasMeasuredFirstAdministrationReference(frame: AdviceFrame): boolean {
  return frame.args.some(argument => argument.quantity !== undefined && isFirstAdministrationReference(argument));
}

export type { HpsgAttachmentClass, ActionValenceSelection } from "./action-valence";

interface ActionValenceState {
  selection: InstructionValenceSelection & Pick<InstructionCandidates, "governedElapsedNominals"> & {
    hasDurationNominal: boolean;
    hasCourseEventReceiver: boolean;
  };
  registered: boolean;
  byHeadEnd?: Map<number, ActionValenceSelection[]>;
  bySourceEnd?: Map<number, ActionValenceSelection[]>;
  arguments?: { byStart: Map<number, AdviceFrame["args"]>; owners: Map<AdviceFrame["args"][number], AdviceFrame | false> };
}
const ACTION_VALENCE_CACHE = new WeakMap<object, ActionValenceState>();

/** A direct anatomical object can complete a procedural Result head on its
 * own. Only a locative or a further operand licenses its Site as evidence of
 * administration. An actual selected dose can still promote the Method. */
export function licensesAdministrationSite(
  frame: AdviceFrame, definition: ActionValenceSelection["definition"]
): boolean {
  if (definition?.procedural && definition.applicationVerb && definition.argumentParser === "result" &&
      !definition.primaryAdministrationHead && frame.args.length === 1 && !frame.args[0].relation) return false;
  return frame.args.some(argument => argument.role === AdviceArgumentRole.Site);
}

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
    licensesAdministrationSite(frame, definition)
    ? "administration" : "procedure" };
}

/** The registered head licenses one exact Amount. Both whole-action and
 * head/complement constructions consume this value; neither invents a dose. */
function actionDoseValence(
  frame: AdviceFrame, definition: ActionValenceSelection["definition"]
): ActionValenceSelection["dose"] {
  // A provider owns the Amount argument even for a modal Repeat.
  // That authored option is not an independent administration Dose.
  if (frame.polarity === AdvicePolarity.Negate || frame.modality && isDirectElapsedRepeat(frame)) return undefined;
  const preparation = definition?.semanticClass === "prepare" ||
    Boolean(definition?.procedural && definition.definesDose && !definitionCanRepresentPrimaryAdministration(definition));
  const amount = definition?.definesDose || preparation
    ? frame.args.find(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ??
      (preparation ? frame.args.find(argument => argument.role === AdviceArgumentRole.Theme &&
        argument.quantity && !argument.relation) : undefined) : undefined;
  if (!amount?.quantity) return undefined;
  // A measured Repeat can select an unresolved time restriction,
  // including a ceiling with its own denominator. Without an
  // independent cadence, the provider's Amount still belongs to
  // the procedure. It cannot open another administration.
  if (frame.predicate.semanticClass === "repeat" && frame.args[0] === amount &&
      (frame.args.length <= 3 && dependentRepeatLimit(frame.args[1], frame.args[2]) ||
        boundedRepeatActivity(frame))) return;
  return {
    actionBinding: { frame, argument: amount,
      ...(preparation ? { preparation: amount.role === AdviceArgumentRole.Theme ? "theme" as const : "amount" as const } : {}) },
    // A measured reference keeps its Amount on the dependent action. The
    // existing reference binder may select an earlier administration; this
    // intrinsic Amount alone cannot create another executable dosage.
    attachmentClass: definition?.definesDose && !hasMeasuredFirstAdministrationReference(frame)
      ? "administration" : "procedure",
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
  const { frames, governedElapsedNominals } = getInstructionActionCandidates(context);
  let hasDurationNominal = false, hasCourseEventReceiver = false;
  const actions = frames.map((frame): ActionValenceSelection => {
    if (intrinsicActionDirective(frame)?.pendingEvent) hasCourseEventReceiver = true;
    const definition = frameActionDefinition(frame, context.options);
    const attachment = lexicalActionAttachment(frame, definition);
    const { attachmentClass } = attachment;
    const complements = frame.args.map(argument => {
      const span = actionArgumentSpan(context.state.input, frame, argument);
      // Retain the lexical source fact once so selected complement binding does
      // not reconstruct missing argument spans during chart composition.
      if (!argument.span && span) argument.span = span;
      // A quantified Duration can supply an elapsed nominal without a WITH
      // complement. This only enables the rule, never selects its governor.
      if (argument.role === AdviceArgumentRole.Duration && argument.quantity && argument.span)
        hasDurationNominal = true;
      return { argument, span, attachmentClass };
    });
    return { frame, definition, ...attachment, complements,
      localDuration: localProcedureDuration(frame, definition),
      dose: actionDoseValence(frame, definition) };
  });
  const state: ActionValenceState = { registered: false,
    selection: { actions, opaque: [], governedElapsedNominals, hasDurationNominal, hasCourseEventReceiver } };
  ACTION_VALENCE_CACHE.set(context.state, state);
  return state;
}

/** Retain only intrinsic lexical argument licenses for selected daughters.
 * Governing scope is established by chart composition, never by candidate intervals. */
export function prepareInstructionCandidates(context: HpsgClauseContext): ActionValenceState["selection"] {
  const state = actionValenceCandidates(context);
  if (state.registered) return state.selection;
  for (const action of state.selection.actions) {
    // The duration of a referenced administration belongs to that action,
    // even if its method can also head a standalone medication course.
    const dependent = action.dose?.attachmentClass === "procedure" && !action.dose.actionBinding?.preparation &&
      hasMeasuredFirstAdministrationReference(action.frame);
    const localDuration = dependent ? action.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration)
      : action.localDuration;
    // A procedure with a direct nominal and a registered Method can be
    // projected through either lexical head. The actual argument identifies
    // the common obligation, even when the Method is consumed first.
    const frame = action.frame;
    const nominal = action.attachmentClass === "procedure" && action.definition?.procedural &&
      action.definition.administrationMethod && frame.force === AdviceForce.Sequence &&
      !frame.polarity && !frame.modality && frame.args.length === 1 &&
      frame.args[0].role === AdviceArgumentRole.Substance ? frame.args[0] : undefined;
    registerActionLexicalValence(frame, action.dose, localDuration, nominal, action.definition,
      action.attachmentClass === "administration" && !!action.definition?.administrationMethod?.code);
  }
  state.registered = true;
  return state.selection;
}

/** Original complete Action sources can end after their lexical heads
 * because the source still owns an argument. Observe only this boundary. */
export function actionValencesEndingAtSource(context: HpsgClauseContext, end: number): readonly ActionValenceSelection[] {
  const state = actionValenceCandidates(context);
  let index = state.bySourceEnd;
  if (!index) {
    index = state.bySourceEnd = new Map();
    for (const action of state.selection.actions) {
      const end = action.frame.span.end;
      const row = index.get(end);
      if (row) row.push(action);
      else index.set(end, [action]);
    }
  }
  return index.get(end) ?? [];
}

/** A final bare Method and a uniquely authored adjacent prepared Amount
 * expose the existing local transfer. This supplies no timing or scope. */
export function terminalPreparedUse(context: HpsgClauseContext, linkStart: number,
  recipientStart: number): { preparation: AdviceFrame; recipient: AdviceFrame } | undefined {
  const beforeLink = context.tokens[linkStart - 1], first = context.tokens[recipientStart];
  if (!beforeLink || !first || linkStart >= recipientStart || recipientStart >= context.limit) return;
  let recipient: AdviceFrame | undefined;
  for (const selected of coveringActionValences(context, first.sourceStart, first.sourceEnd)) {
    const frame = selected.frame;
    if (frame.span.start !== first.sourceStart) continue;
    if (selected.attachmentClass !== "administration" || !selected.definition?.administrationMethod?.code ||
        frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality || frame.args.length || selected.dose) return;
    const end = exactSourceTokenIndex(context.tokens, "ends", frame.span.end) + 1;
    const boundary = context.tokens[end];
    if (end <= recipientStart || end > context.limit || end < context.limit &&
        (!boundary || !isSentenceBoundaryChar(context.state.input, boundary.sourceStart))) return;
    const origin = selectedActionOrigin(frame);
    if (recipient && recipient !== origin) return;
    recipient = origin;
  }
  if (!recipient) return;
  let preparation: AdviceFrame | undefined;
  for (const source of actionValencesEndingAtSource(context, beforeLink.sourceEnd)) {
    const amount = source.dose?.actionBinding, frame = source.frame;
    if (!amount?.preparation || amount.administration || !amount.argument.quantity ||
        selectedActionOrigin(amount.frame) !== selectedActionOrigin(frame) ||
        frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality) return;
    const origin = selectedActionOrigin(frame);
    if (preparation && preparation !== origin) return;
    preparation = origin;
  }
  return preparation && { preparation, recipient };
}

/** A shorter lexical reading can share a head end with a compound.
 * Do not conflate them or iterate unrelated administrations. */
export function actionValencesEndingAtHead(context: HpsgClauseContext, end: number): readonly ActionValenceSelection[] {
  const state = actionValenceCandidates(context);
  let index = state.byHeadEnd;
  if (!index) {
    index = state.byHeadEnd = new Map();
    for (const action of state.selection.actions) {
      const head = intrinsicActionDirective(action.frame)?.head;
      if (!head) continue;
      const row = index.get(head.end);
      if (row) row.push(action);
      else index.set(head.end, [action]);
    }
  }
  return index.get(end) ?? [];
}

/** Index the original argument and its incidence together. A shared
 * argument does not prove which Action selected it. */
function actionArgumentIndex(context: HpsgClauseContext): NonNullable<ActionValenceState["arguments"]> {
  const state = actionValenceCandidates(context);
  if (state.arguments) return state.arguments;
  const byStart = new Map<number, AdviceFrame["args"]>();
  const owners = new Map<AdviceFrame["args"][number], AdviceFrame | false>();
  for (const action of state.selection.actions) for (const argument of action.frame.args) {
    if (!argument.span) continue;
    const row = byStart.get(argument.span.start);
    if (row) row.push(argument);
    else byStart.set(argument.span.start, [argument]);
    const prior = owners.get(argument);
    if (prior === undefined) owners.set(argument, action.frame);
    else if (prior !== action.frame) owners.set(argument, false);
  }
  return state.arguments = { byStart, owners };
}

export function actionArgumentsAt(context: HpsgClauseContext, start: number): AdviceFrame["args"] {
  return actionArgumentIndex(context).byStart.get(start) ?? [];
}

export function soleActionArgumentOwner(context: HpsgClauseContext, argument: AdviceFrame["args"][number]): AdviceFrame | undefined {
  return actionArgumentIndex(context).owners.get(argument) || undefined;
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
  return mostSpecificAction(coveringActionValences(context, sourceStart, sourceEnd));
}

/** All actual covering lexical valences, including genuinely competing
 * provider definitions. An exclusion proof must not pick only the shortest. */
export function coveringActionValences(context: HpsgClauseContext,
  sourceStart: number, sourceEnd: number): readonly ActionValenceSelection[] {
  const selection = actionValenceCandidates(context).selection;
  return positions(getInstructionActionCandidates(context)).covering(selection.actions, sourceStart, sourceEnd);
}

/** Method and Result must project the same two lexical origins.
 * The shortest covering frame alone cannot represent that choice. */
export function widerResultValence(context: HpsgClauseContext, frame: AdviceFrame) {
  const index = getInstructionActionCandidates(context).widerResults?.get(frame);
  if (index !== undefined) return actionValenceCandidates(context).selection.actions[index];
}

/** Keep the co-generated product purpose as a Method alternative, not as
 * another Result or an independent Timing on the previous medication. */
export function measuredPurposeValence(context: HpsgClauseContext, frame: AdviceFrame) {
  const index = getInstructionActionCandidates(context).measuredPurposeReadings?.get(frame);
  if (index !== undefined) return actionValenceCandidates(context).selection.actions[index];
}

/** An affirmative prefix between a registered predicate and its own
 * measured Action introduces the consequent. It does not open a phase. */
export function measuredConsequentPrefix(context: HpsgClauseContext, start: number): boolean {
  if (!start || start + 1 >= context.limit) return false;
  const token = context.tokens[start], next = context.tokens[start + 1];
  const action = selectedActionValenceAt(context, token.sourceStart, next.sourceEnd);
  if (!action?.dose || action.attachmentClass !== "administration" ||
      action.frame.span.start !== token.sourceStart) return false;
  const directive = intrinsicActionDirective(action.frame);
  if (!directive?.explicit || directive.head.start !== next.sourceStart) return false;
  const prefix = selectedConsequentPrefixAt(context.tokens, start + 1, token.sourceStart, context.options);
  if (!prefix.explicitConsequent || prefix.start !== start || !action.frame.args.some(isClockTimeArgument) ||
      !conditionalDirectiveBoundaryAt(context, start)) return false;
  // Only adjacent, independently clocked doses compete for this guard.
  // An initial condition or elapsed successor has its own scope reader.
  const guard = precedingConditionHead(context, start);
  return guard > 0 && actionValencesEndingAtSource(context, context.tokens[guard - 1].sourceEnd).some(prior =>
    prior.attachmentClass === "administration" && prior.dose &&
    prior.frame.args.some(arg => arg.span?.end === prior.frame.span.end && isClockTimeArgument(arg)));
}

/** A procedure's overt preposed modifier belongs to that same lexical
 * action. Neither a direct onset nor a coordinated event nominal may
 * donate its occurrence to the preceding administration. */
export function preposedProcedureTime(context: HpsgClauseContext, start: number, code?: string): boolean {
  if (!code || start <= 0 || start + 1 >= context.limit) return false;
  const token = context.tokens[start], next = context.tokens[start + 1];
  const selected = selectedActionValenceAt(context, token.sourceStart, next.sourceEnd);
  if (!selected?.definition || selected.frame.span.start !== token.sourceStart ||
      intrinsicActionDirective(selected.frame)?.head.start !== next.sourceStart) return false;
  // An elapsed Repeat can follow an independent immediate dose.
  // Admit the separate Immediate event as well as the prefixed head.
  // Their actual attachment is resolved at composition.
  if (selected.frame.predicate.semanticClass === "repeat" && !selected.frame.modality &&
      selected.frame.force === AdviceForce.Sequence && selected.frame.polarity !== AdvicePolarity.Negate &&
      selected.frame.args.some(isElapsedRepeatReference) &&
      precedingMedicationAmountEnd(context, start) === start) return false;
  if (selected.attachmentClass !== "procedure" ||
      selected.definition.administrationMethod || !selected.definition.procedural) {
    // An explicit coordinator can link a prepared Amount to its use.
    // A separate undosed command with its own object or Site keeps its
    // modifier even when the Site also licenses administration attachment.
    // The lexical normalization of a clause separator can be empty.
    const delimiter = context.tokens[start - 1].original;
    // An independently delimited administration can own its own onset.
    // Only a list boundary allows a preposed modifier on that same head.
    const separators = selected.definition.administrationMethod || !selected.definition.procedural
      ? LIST_SEPARATORS : INSTRUCTION_LEADING_SEPARATORS;
    if (selected.dose || !isPunctuation(delimiter) || !separators.has(delimiter) ||
        !selected.frame.args.some(arg => arg.role === AdviceArgumentRole.Site ||
          arg.role === AdviceArgumentRole.Substance || !arg.relation &&
          (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme))) return false;
  }
  return selected.frame.args.some(arg => arg.role === AdviceArgumentRole.Time && !arg.relation &&
    arg.conceptId === code && arg.span?.start === token.sourceStart && arg.span.end === token.sourceEnd);
}

export function afterSentenceBoundary(context: HpsgClauseContext, start: number): boolean {
  const before = context.tokens[start - 1];
  // A selected scalar clock owns its dotted unit. A coordinated Time
  // can instead close before an independently guarded follow-up.
  if (before?.original === "." && context.tokens[start - 2]?.clockSuffixLength === 2) {
    const unit = context.tokens[start - 2];
    const owner = selectedActionValenceAt(context, unit.sourceStart, unit.sourceEnd);
    if (owner?.frame.args.some(arg => arg.span?.end === unit.sourceEnd && isClockTimeArgument(arg))) return false;
  }
  return isSentenceSeparator(before);
}
