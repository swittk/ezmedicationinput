import {selectedActionOrigin} from "./action-origin";
import {EXCERPT_SEPARATOR} from "./hpsg/segmenter";
import { realizeTimeArgument } from "./instruction-action-locale-adapter";
import { selectedArgumentPresenter } from "./selected-argument-wording";
import type { InstructionActionProgram } from "./instruction-action-parser-contracts";
import { resolvedMedicationSourceLocale, withMedicationSourceI18n } from "./locale-detection";
import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { renderOpaqueInstructionScope } from "./opaque-directive-wording";
import { realizeAdviceFramesText } from "./advice";
import { formatCycleScheduleWarning, resolveCourseLanguage, resolveSigLocalization } from "./i18n";
import { selectedActionOccurrences, selectedOpaqueCoordination } from "./hpsg/action-binding";
import { selectedInstructionActions } from "./hpsg/instruction-relations";
import type { CanonicalEvidence, CanonicalLexicalCategory, CanonicalSourceSpan, CanonicalSiteExpr, SelectedSourceText } from "./types";
import { parseComposition } from "./composition/parse";
import { projectHpsgSignToState, type HpsgProjectionPresentation } from "./hpsg/projection";
import type { HpsgSign } from "./hpsg/signature";
import type { HpsgProjectionDeps } from "./hpsg/projection";
import { coordinationConnectorKind } from "./hpsg/lexical-classes";
import { buildTranslationPrimitiveElement } from "./fhir-translations";
import { lexInput, tokenBoundaryAtOrAfter } from "./lexer/lex";
import type { LexToken } from "./lexer/token-types";
import { annotateLexTokens } from "./lexer/meaning";
import {
  ROUTE_TEXT,
  normalizeBodySiteKey
} from "./maps";
import { ParserState, Token } from "./parser-state";
import { buildInstructionGraph, defaultAccompanimentWording, realizeSelectedInstructionAction, translatedArgument } from "./instruction-graph";
import { resolveMedicationAdministrationMethod } from "./hpsg/method-lexicon";
export {
  applyPrnReasonCoding,
  applyPrnReasonCodingAsync
} from "./prn-reason-coding";
export {
  applySiteCoding,
  applySiteCodingAsync
} from "./site-coding";
import {
  AdviceFrame,
  CanonicalScheduleSemanticField,
  CanonicalSigClause,
  EventTiming,
  FhirDayOfWeek,
  ParseOptions,
  RouteCode,
  TextRange
} from "./types";

const ROUTE_REFINEMENTS = new Map<RouteCode, ReadonlySet<RouteCode>>([
  [
    RouteCode["Topical route"],
    new Set<RouteCode>([
      RouteCode["Per vagina"],
      RouteCode["Per rectum"],
      RouteCode["Ophthalmic route"],
      RouteCode["Ocular route (qualifier value)"],
      RouteCode["Intravitreal route (qualifier value)"],
      RouteCode["Otic route"],
      RouteCode["Nasal route"]
    ])
  ],
  [
    RouteCode["Oral route"],
    new Set<RouteCode>([
      RouteCode["Buccal route"],
      RouteCode["Sublingual route"]
    ])
  ],
  [
    RouteCode["Ophthalmic route"],
    new Set<RouteCode>([
      RouteCode["Ocular route (qualifier value)"],
      RouteCode["Intravitreal route (qualifier value)"]
    ])
  ],
  [
    RouteCode["Ocular route (qualifier value)"],
    new Set<RouteCode>([
      RouteCode["Intravitreal route (qualifier value)"]
    ])
  ]
]);

export function tokenize(input: string, options?: ParseOptions): Token[] {
  return annotateLexTokens(lexInput(input, options),options);
}

function markToken(state: ParserState, token: Token): void {
  state.consumed.add(token.index);
}

function addWhen(target: EventTiming[], value: EventTiming): void {
  if (target.indexOf(value) === -1) {
    target.push(value);
  }
}

function addDayOfWeekList(state: ParserState, days: FhirDayOfWeek[]): void {
  for (const day of days) {
    if (state.dayOfWeek.indexOf(day) === -1) {
      state.dayOfWeek.push(day);
    }
  }
}

function isCompatibleRouteRefinement(
  current: RouteCode | undefined,
  next: RouteCode
): boolean {
  if (current === undefined || current === next) {
    return true;
  }
  return Boolean(ROUTE_REFINEMENTS.get(current)?.has(next));
}

function setRoute(state: ParserState, code: RouteCode, text?: string): void {
  if (!isCompatibleRouteRefinement(state.routeCode, code)) {
    return;
  }
  state.routeCode = code;
  state.routeText = text ?? ROUTE_TEXT[code];
}

function refreshMethodSurface(state: ParserState, options?: ParseOptions): void {
  const verb = state.methodVerb;
  if (!verb) return;
  const definition = resolveMedicationAdministrationMethod(verb, options);
  state.methodText = definition?.display ?? verb.charAt(0).toUpperCase() + verb.slice(1);
  state.methodTextElement = definition?.i18n
    ? buildTranslationPrimitiveElement(definition.i18n)
    : undefined;
}

function recordEvidence(
  state: ParserState,
  rule: string,
  startIndex: number,
  endIndex: number,
  scheduleFields?: CanonicalScheduleSemanticField[],
  lexicalCategory?: CanonicalLexicalCategory,
  coordination?: CanonicalSourceSpan["coordination"]
): void {
  const clause = state.primaryClause;
  if (!clause.evidence) {
    clause.evidence = [];
  }
  // Projection still has the full lexer's ordinal space. The selected
  // daughter's local (possibly discontinuous) token view is installed later.
  const evidence: CanonicalEvidence = {
    rule,
    spans: [sourceSpan(state.input, {
      start: state.tokens[startIndex].sourceStart,
      end: state.tokens[endIndex].sourceEnd
    })]
  };
  if (lexicalCategory) evidence.lexicalCategory = lexicalCategory;
  if (coordination) evidence.spans[0].coordination = coordination;
  if (scheduleFields?.length) evidence.scheduleFields = [...scheduleFields];
  clause.evidence.push(evidence);
}

function computeTrimmedInputRange(input: string): TextRange | undefined {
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

function sourceSpan(
  input: string,
  range: TextRange | undefined,
  tokens?: Token[]
): CanonicalSigClause["raw"] {
  const safeRange = range ?? { start: 0, end: input.length };
  return {
    start: safeRange.start,
    end: safeRange.end,
    text: input.slice(safeRange.start, safeRange.end),
    tokenIndices: tokens?.map(token => token.index)
  };
}

function collectLeftovers(state: ParserState): CanonicalSigClause["leftovers"] {
  return findUnparsedTokenGroups(state).map(group => sourceSpan(state.input, group.range, group.tokens));
}

function cleanupClause(state: ParserState): void {
  const clause = state.primaryClause;
  const schedule = clause.schedule;
  if (schedule) {
    if (!schedule.dayOfWeek?.length) delete schedule.dayOfWeek;
    if (!schedule.when?.length) delete schedule.when;
    if (!schedule.timeOfDay?.length) delete schedule.timeOfDay;
    if (!schedule.calendarEvents?.length) delete schedule.calendarEvents;
    if (
      schedule.timingReference === undefined &&
      schedule.treatmentStartOffsetDays === undefined &&
      schedule.count === undefined &&
      schedule.countMax === undefined &&
      schedule.duration === undefined &&
      schedule.durationMax === undefined &&
      schedule.durationUnit === undefined &&
      schedule.administrationDuration === undefined &&
      schedule.administrationDurationMax === undefined &&
      schedule.administrationDurationUnit === undefined &&
      schedule.administrationOffsetMinutes === undefined &&
      schedule.boundsStart === undefined &&
      schedule.boundsEnd === undefined &&
      schedule.frequency === undefined &&
      schedule.frequencyMax === undefined &&
      schedule.period === undefined &&
      schedule.periodMax === undefined &&
      schedule.periodUnit === undefined &&
      schedule.offset === undefined &&
      schedule.offsetMin === undefined &&
      schedule.offsetMax === undefined &&
      !schedule.activityTiming?.length &&
      !schedule.eventAlternatives?.length &&
      schedule.eventWindow === undefined &&
      schedule.occurrenceCap === undefined &&
      !schedule.maxDosePerPeriod?.length && !schedule.maxDosePerAdministration?.length &&
      !schedule.dayOfMonth?.length &&
      schedule.weekdayOrdinal === undefined &&
      schedule.clockWindow === undefined &&
      schedule.cycleDayConstraint === undefined &&
      schedule.repeatCycle === undefined &&
      schedule.repeatCount === undefined &&
      schedule.timingCode === undefined &&
      !schedule.dayOfWeek &&
      !schedule.when &&
      !schedule.timeOfDay &&
      !schedule.calendarEvents
    ) {
      delete clause.schedule;
    }
  }
  if (clause.dose && clause.dose.value === undefined && !clause.dose.range && clause.dose.unit === undefined) {
    delete clause.dose;
  }
  if (clause.route && clause.route.code === undefined && clause.route.text === undefined) {
    delete clause.route;
  }
  if (clause.site && clause.site.text === undefined && clause.site.coding === undefined && clause.site.source === undefined) {
    delete clause.site;
  }
  if (clause.prn && !clause.prn.enabled && !clause.prn.reason && !clause.prn.reasons) {
    delete clause.prn;
  }
}

function finalizeClause(
  state: ParserState,
  options?: ParseOptions,
  semanticOwnershipRanges?: readonly TextRange[],
  memberSourceRange?: TextRange
): void {
  const clause = state.primaryClause;
  const range = computeTrimmedInputRange(state.input);
  clause.rawText = state.input;
  clause.span = range;
  clause.raw = sourceSpan(state.input, range);
  clause.leftovers = collectLeftovers(state);
  clause.warnings = state.warnings.length ? state.warnings.slice() : undefined;
  clause.confidence = Math.max(0, Number((1 - Math.min(0.6, clause.leftovers.length * 0.12)).toFixed(2)));
  cleanupClause(state);
  clause.instructionGraph = buildInstructionGraph(
    state.input,
    clause,
    options,
    semanticOwnershipRanges,
    { frames: state.selectedInstructionActions ?? [] },
    {
      memberSourceRange,
      primaryAdministrationSpan: state.selectedAdministrationHeadRange ??
        state.selectedInstructionDoseBinding?.frame.span ??
        (clause.dose && state.temporalValence?.doseRanges?.length === 1
          ? state.temporalValence.doseRanges[0] : undefined),
      administrationHead: state.selectedAdministrationHead,
      administrationHeadSpan: state.selectedAdministrationHeadRange,
      dose: state.selectedInstructionDoseBinding,
      unresolvedFollowUpDose: state.unresolvedFollowUpDose,
      relations: state.selectedInstructionRelations,
      coordinationValence: state.selectedHpsgSign?.synsem.valence,
      coordinationEvents: state.selectedHpsgSign?.synsem.cont.eventSelections,
      administrationSpans: state.selectedAdministrationHeadRanges,
      clocks: state.temporalValence?.clocks
    }
  );
  const pending = state.selectedHpsgSign?.synsem.valence.unresolvedAdministrationScope
    ? state.selectedHpsgSign.uncodedSourceRanges : undefined;
  if (pending) for (const span of clause.instructionGraph?.opaqueSpans ?? []) {
    if (pending.some(r => r.start === span.start && r.end === span.end)) span.administrationModifier = state.selectedHpsgSign?.synsem.valence.unresolvedAdministrationScope;
  }
  const argumentWording = argumentWordingForState(state,options);
  const graph = clause.instructionGraph;
  if (graph) {
    graph.actions = argumentWording.frames(graph.actions);
    if (graph.relations) graph.relations = argumentWording.conditionRows(graph.relations);
  }
  if (clause.instructionScopes)
    clause.instructionScopes = argumentWording.conditionRows(clause.instructionScopes);
  for (const instruction of clause.additionalInstructions ?? []) {
    if (instruction.frames?.length) instruction.frames = argumentWording.frames(instruction.frames);
  }
}

export function findUnparsedTokenGroups(
  state: ParserState,
  includeOpaque = false
): Array<{ tokens: Token[]; range?: TextRange }> {
  const groups: Array<{ tokens: Token[]; range?: TextRange }> = [];
  let current: Token[] = [];
  const flush = () => {
    if (!current.length) {
      return;
    }
    groups.push({
      tokens: current,
      range: { start: current[0].sourceStart, end: current[current.length - 1].sourceEnd }
    });
    current = [];
  };
  // Retained opaque instructions have source ownership without understood
  // meaning. Lint includes their ordered spans in this existing token walk.
  const opaque = includeOpaque ? state.primaryClause.instructionGraph?.opaqueSpans : undefined;
  let opaqueIndex = 0;
  for (const token of state.tokens) {
    let span = opaque?.[opaqueIndex];
    while (span && span.end <= token.sourceStart) span = opaque?.[++opaqueIndex];
    const unresolved = span && span.start <= token.sourceStart && token.sourceEnd <= span.end;
    if (state.consumed.has(token.index) && !unresolved) {
      flush();
      continue;
    }
    if (current.length && token.index !== current[current.length - 1].index + 1) {
      flush();
    }
    current.push(token);
  }
  flush();
  return groups;
}

export function clauseProjectionDependencies(
  state: ParserState, options?: ParseOptions
): HpsgProjectionDeps {
  return {
    addDayOfWeekList,
    addWhen,
    markToken,
    options,
    recordEvidence,
    refreshMethodSurface: (target) => refreshMethodSurface(target, options),
    setRoute
  };
}

function parseTypedClauseSign(
  state: ParserState,
  rawTokens: LexToken[],
  options: ParseOptions | undefined,
  project: boolean,
  inheritedAdministration?: true | Readonly<CanonicalSigClause>,
  inheritedSite?: CanonicalSiteExpr
) {
  const deps = clauseProjectionDependencies(state, options);
  const selected = parseComposition({
    state,
    tokens: state.tokens,
    rawTokens,
    options,
    limit: state.tokens.length
  });
  if (project && selected && !selected.synsem.cont.utterance)
    projectHpsgSignToState(selected, state, state.tokens, deps, clauseProjectionPresentation(options, state));
  return selected;
}

const argumentWordingByState = new WeakMap<ParserState, ReturnType<typeof selectedArgumentPresenter>>();
function argumentWordingForState(state: ParserState,options?:ParseOptions) {
  let presenter = argumentWordingByState.get(state);
  if (!presenter) {
    presenter = selectedArgumentPresenter(resolvedMedicationSourceLocale(state.input,options));
    argumentWordingByState.set(state, presenter);
  }
  return presenter;
}

export function clauseProjectionPresentation(options?: ParseOptions, state?: ParserState): HpsgProjectionPresentation {
  const language=state?resolvedMedicationSourceLocale(state.input,options):options?.locale;
  const argumentWording = state ? argumentWordingForState(state,options) : selectedArgumentPresenter(language);
  // The unlocalized display field uses the registered default presentation,
  // not the input language. Language-specific labels use their explicit locale.
  const defaultDisplayLocale=resolveSigLocalization()!.locale;
  return {
    renderOpaqueInstructionScope: (instruction, owner, argument, conditions, explicitProhibition, scope) =>
      renderOpaqueInstructionScope(instruction, argumentWording.frame(owner), argumentWording.argument(argument),
        conditions?.map(condition => condition.predicate ? {
          ...condition, predicate: argumentWording.condition(condition.predicate)
        } : condition), explicitProhibition, scope),
    renderSelectedInstruction: (frame: AdviceFrame, locale = defaultDisplayLocale, useAdviceWording = true) =>
      realizeSelectedInstructionAction(argumentWording.frame(frame), locale, undefined, useAdviceWording),
    renderSelectedAdvice: (frame: AdviceFrame, argumentLabel?: string) => {
      const selected = argumentWording.frame(frame);
      // Amount and its Time modifiers are not alternatives of a generic
      // argument list. Let the selected Action renderer realize its valence.
      if (argumentLabel === undefined && selected.args.some(a => a.role === "amount" && a.quantity) &&
          selected.args.some(a => a.role === "time"))
        return realizeSelectedInstructionAction(selected, defaultDisplayLocale);
      return realizeAdviceFramesText([selected], defaultDisplayLocale, argumentLabel === undefined ? undefined : { argumentText: () => argumentLabel });
    },
    localizeSelectedSource: (text: string) => withMedicationSourceI18n(text, undefined, true,language),
    renderSelectedTime: (argument, locale) => {
      const selected = argumentWording.argument(argument);
      return realizeTimeArgument({ locale, selectedTime: selected, timeRelation: selected.relation,
        time: translatedArgument(selected, locale) });
    },
    renderDefaultAccompaniment: (frame: AdviceFrame) => defaultAccompanimentWording(argumentWording.frame(frame), defaultDisplayLocale),
    renderSelectedModality: (text: string, frame: AdviceFrame) =>
      getInstructionActionLocaleAdapter(defaultDisplayLocale).applyPositiveModality(text, argumentWording.frame(frame)),
    renderUnresolvedCycle: (reason: string) => formatCycleScheduleWarning(reason,
      resolveCourseLanguage(options?.locale, options?.i18n, resolveSigLocalization(options?.locale, options?.i18n)))
  };
}

/** Raw typed analysis for grammar/treebank tests; no canonical or FHIR projection. */
export function parseClauseSign(input: string, options?: ParseOptions) {
  const rawTokens = lexInput(input, options);
  const state = new ParserState(input, annotateLexTokens(rawTokens,options));
  return parseTypedClauseSign(state, rawTokens, options, false);
}

/** Public action extraction is a lowering of the same selected native grammar. */
export function parseInstructionActions(input: string, baseOffset = 0, options?: ParseOptions): AdviceFrame[] {
  const sign = parseClauseSign(input, options);
  return sign ? projectInstructionActions(sign, input, baseOffset) : [];
}

/** Project the selected native action program with its authored opaque spans. */
export function parseInstructionActionProgram(
  sourceText: string, baseOffset = 0, options?: ParseOptions
): InstructionActionProgram {
  const sign = parseClauseSign(sourceText, options);
  if (!sign) return { frames: [] };
  const frames = projectInstructionActions(sign, sourceText, baseOffset);
  if(sign.uncodedSourceRanges?.length)return {frames,opaqueSpans:sign.uncodedSourceRanges.map(r=>({
    start:r.start+baseOffset,end:r.end+baseOffset,text:sourceText.slice(r.start,r.end),
    ...(sign.synsem.valence.unresolvedAdministrationScope?{administrationModifier:sign.synsem.valence.unresolvedAdministrationScope}:{})
  }))};
  // A wholly opaque workflow is already an authored lexical daughter.
  // No action or partial coverage can be inferred from the empty list.
  const instruction = sign.synsem.valence.patientInstruction;
  if (!frames.length && instruction?.text && sign.evidence.length === 1 &&
      sign.evidence[0].lexicalCategory === "workflow" && sign.tokens.length) {
    const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
    if (sourceText.slice(start, end) === instruction.text)
      return { frames, opaqueSpans: [{ start: start + baseOffset, end: end + baseOffset, text: instruction.text }] };
  }
  return { frames };
}

/** Both the frame and program views project the same selected daughter. */
export function projectInstructionActions(sign: HpsgSign, input: string, baseOffset: number): AdviceFrame[] {
  const actions = selectedInstructionActions(sign.synsem), valence = sign.synsem.valence;
  // The frame-only view has no separate channel for the opaque operand.
  // Copy its explicit scope here, without widening the native Action used by
  // the graph or turning an unresolved operand into an executable argument.
  let projected: AdviceFrame[] | undefined;
  for (const directive of valence.instructionDirectives ?? []) {
    if (!directive.explicit || !directive.unresolvedCoordinationTail?.instruction) continue;
    const edge = selectedOpaqueCoordination(valence, directive, selectedActionOccurrences(actions));
    if (!edge) continue;
    const frame = actions[edge.leftActionIndex], end = edge.tail.sourceRange.end;
    if (end > frame.span.end) (projected ??= actions.slice())[edge.leftActionIndex] = { ...frame,
      sourceText: input.slice(frame.span.start, end), span: { start: frame.span.start, end } };
  }
  const argumentWording = selectedArgumentPresenter();
  return (projected ?? actions).map((frame, sequenceIndex) => ({
    ...frame, sequenceIndex, span: { start: frame.span.start + baseOffset, end: frame.span.end + baseOffset },
    args: frame.args.map(argument => ({ ...argumentWording.argument(argument),
      ...(argument.span ? { span: { start: argument.span.start + baseOffset, end: argument.span.end + baseOffset } } : {}),
      ...(argument.quantity ? { quantity: { ...argument.quantity,
        ...(argument.quantity.range ? { range: { ...argument.quantity.range } } : {}) } } : {}),
      ...(argument.components ? { components: argument.components.map(component => ({ ...component })) } : {})
    }))
  }));
}

/** Lower one actual selected clause daughter using the original token coordinates. */
export function projectSelectedClauseSign(
  input: string, tokens: Token[], sign: HpsgSign, options?: ParseOptions, sourceRange?: TextRange & Partial<Pick<SelectedSourceText,"text"|"fragments">>, sourceTokens?: Token[],
  repeatedAdministration?: AdviceFrame
): ParserState {
  const state = new ParserState(input, tokens);
  state.selectedHpsgSign = sign;
  projectHpsgSignToState(sign, state, tokens, clauseProjectionDependencies(state, options), clauseProjectionPresentation(options, state));
  if (repeatedAdministration && !state.selectedAdministrationHead) {
    state.selectedAdministrationHead = repeatedAdministration;
    // The completed repeat owns its selected independent quantity; an
    // inherited method's head span still names the prior administration.
    if (sign.synsem.head.dose?.actionBinding?.frame === repeatedAdministration)
      state.selectedAdministrationHeadRange = selectedActionOrigin(repeatedAdministration).span;
  }
  // Evidence uses the original token coordinates; only authored local tokens
  // participate in this daughter's leftover view.
  if (sourceTokens) state.tokens = sourceTokens;
  else if (sourceRange) {
    // Lexer source boundaries are monotone, including equal offsets.
    // Keep original token identities and the inclusive upper endpoint.
    const first = tokenBoundaryAtOrAfter(tokens, "sourceStart", sourceRange.start);
    state.tokens = tokens.slice(first, tokenBoundaryAtOrAfter(tokens, "sourceEnd", sourceRange.end + 1, first));
  }
  const schedule = sign.synsem.head.schedule;
  finalizeClause(state, options, schedule?.attachmentClass !== "procedure" ? schedule?.sourceRanges : undefined, sourceRange);
  if (sourceRange) {
    const {start,end,text,fragments}=sourceRange;
    state.primaryClause.span={start,end};
    state.primaryClause.raw={start,end,text:text??input.slice(start,end),...(fragments?{fragments}:{})};
    state.primaryClause.rawText=state.primaryClause.raw.text;
    const graph=state.primaryClause.instructionGraph;
    if(graph&&(fragments||start>0||end<input.length)){
      graph.sourceOffset=start;graph.sourceText=state.primaryClause.raw.text;
      if(fragments){
        let textOffset=0;
        graph.sourceParts=fragments.map(f=>{const part={start:f.start,end:f.end,textOffset};
          textOffset+=f.text.length+EXCERPT_SEPARATOR.length;return part;});
        graph.sourceProjectionVerified=false;
      }
    }
    // The excerpt is diagnostic provenance, never a contiguous prescription.
    if(fragments)state.primaryClause.sourceProjectionVerified=false;
  }
  return state;
}

export function parseClauseState(
  input: string,
  options?: ParseOptions,
  rawTokens = lexInput(input, options),
  inheritedAdministration?: true | Readonly<CanonicalSigClause>,
  inheritedSite?: CanonicalSiteExpr
): ParserState {
  const tokens = annotateLexTokens(rawTokens,options);
  const state = new ParserState(input, tokens);

  const sign = parseTypedClauseSign(state, rawTokens, options, true, inheritedAdministration, inheritedSite);
  state.selectedHpsgSign = sign;

  const schedule = sign?.synsem.head.schedule;
  finalizeClause(
    state,
    options,
    schedule?.attachmentClass !== "procedure" ? schedule?.sourceRanges : undefined
  );
  return state;
}
