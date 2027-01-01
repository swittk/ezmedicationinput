import { normalizeClock } from "./execution/calendar";
import { elapsedDurationInUnit } from "./hpsg/lexical-classes";
import { getQuantityDurationUnit } from "./unit-lexicon";
import { FhirPeriodUnit } from "./types";
import { equalStructuredValues } from "./stable-structure";
import { objectValues } from "./utils/object";
import {
  correspondingAdviceArguments,
  preservesAdviceFrameFacts,
  preservesAdviceArgumentFacts,
  preservesAdviceCodings,
  preservesAdviceComponents
} from "./advice";
import { EVENT_TIMING_TOKENS } from "./maps";
import { resolveEventTimingExpression } from "./event-timing-expression";
import { baseLanguageTag } from "./localization";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens } from "./locale-detection";
import {
  getInstructionActionLocaleAdapter,
  qualifiedPointWording,
  instructionFrameSiteRelation,
  instructionFrameRelationOwnsTemporalArgument,
  instructionActionDefinitionForRealization
} from "./instruction-action-locale-adapter";
import { relationHasGrammarFeature, relationHasSemanticClass } from "./relation-terminology";
import { ACTION_DISCOURSE_CONNECTORS, EVENT_ARTICLE_TOKENS, MEAL_TIMING_BY_RELATION } from "./hpsg/lexical-classes";
import {
  getMedicationInstructionAction,
  normalizeActionSurface,
  resolveMedicationInstructionAction,
  resolveMedicationInstructionActionByMethod,
  resolveMedicationInstructionActionForMethod
} from "./instruction-action-terminology";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceForce,
  AdviceFrame,
  AdviceModality,
  AdvicePolarity,
  AdviceRelation,
  CanonicalDoseExpr,
  CanonicalInstructionGraph,
  CanonicalSigClause,
  CanonicalAdditionalInstructionExpr,
  CanonicalSourceSpan,
  EventTiming,
  ParseOptions,
  TextRange
} from "./types";
import { type ActionDefinition, SNOMED_SYSTEM, codingFromSite, suppliedClockWindows } from "./instruction-action-parser";
import { resolveBodySitePhrase } from "./body-site-grammar";
import { getBodySiteAdministrationTargetCount } from "./body-site-target";
import { instructionConceptDefinitionForWording, localizedInstructionConceptText } from "./instruction-concept-terminology";

export function frameActionDefinition(
  frame: AdviceFrame,
  options?: ParseOptions
): ActionDefinition | undefined {
  const definition = getMedicationInstructionAction(frame.predicate.lemma, options);
  if (!options?.instructionActionMap) return definition;
  // A stored code or display can collide with a different lexical action.
  // Selected Coding owns identity before wording supplies the fallback.
  const selected = resolveMedicationInstructionActionForMethod({
    text: frame.predicate.display, coding: frame.predicate.codings?.[0]
  }, options);
  if (selected?.code === frame.predicate.lemma) return selected;
  const named = frame.predicate.display
    ? resolveMedicationInstructionAction(frame.predicate.display, options) : undefined;
  return named?.code === frame.predicate.lemma ? named : definition;
}

export function sameArgumentQuantity(left: Pick<AdviceArgument, "quantity">, right: Pick<AdviceArgument, "quantity">): boolean {
  return left.quantity?.value === right.quantity?.value &&
    left.quantity?.unit === right.quantity?.unit &&
    left.quantity?.comparator === right.quantity?.comparator &&
    left.quantity?.range?.low === right.quantity?.range?.low &&
    left.quantity?.range?.high === right.quantity?.range?.high;
}

/** The selected nominal and Amount describe the same measured occurrence. */
export function argumentContainsAmountOccurrence(argument: AdviceArgument, amount: AdviceArgument): boolean {
  return Boolean(argument !== amount && argument.quantity && argument.span && amount.span &&
    argument.span.start <= amount.span.start && amount.span.end <= argument.span.end &&
    sameArgumentQuantity(amount, argument));
}

/** One source-contained measured companion can also supply a standalone Amount. */
export function amountSharesMeasuredAccompaniment(frame: AdviceFrame, amount: AdviceArgument): boolean {
  return frame.args.some(arg => relationHasSemanticClass(arg.relation, "accompaniment") &&
    argumentContainsAmountOccurrence(arg, amount));
}

export function sourceBackedTimeExtension(
  existing: AdviceFrame,
  candidate: AdviceFrame
): boolean {
  if (
    existing.span.start !== candidate.span.start ||
    candidate.span.end <= existing.span.end ||
    existing.relation !== candidate.relation ||
    !candidate.sourceText.startsWith(existing.sourceText)
  ) return false;
  const existingTime = existing.args.find((arg) => arg.role === AdviceArgumentRole.Time);
  const candidateTime = candidate.args.find((arg) => arg.role === AdviceArgumentRole.Time);
  if (!existingTime || !candidateTime) return false;
  const existingSurface = normalizedInstructionSurface(existingTime.text ?? existingTime.normalized ?? "");
  const candidateSurface = normalizedInstructionSurface(candidateTime.text ?? candidateTime.normalized ?? "");
  if (!existingSurface || !candidateSurface.startsWith(`${existingSurface} `)) return false;
  return existing.args.every((arg) => {
    if (arg === existingTime) return true;
    const surface = normalizedInstructionSurface(arg.text ?? arg.normalized ?? "");
    return candidate.args.some((next) =>
      next.role === arg.role &&
      normalizedInstructionSurface(next.text ?? next.normalized ?? "") === surface &&
      sameArgumentQuantity(next, arg)
    );
  });
}
export function defaultActionArguments(frame: AdviceFrame) {
  let explicitAccompaniment: AdviceArgument | undefined, unmarkedMaterials = 0;
  let additionalAccompaniments: AdviceArgument[] | undefined;
  let frameRelationOwner: AdviceArgument | undefined;
  for (const arg of frame.args) {
    if (arg.relation && arg.relation === frame.relation) frameRelationOwner ??= arg;
    if ((arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
        !arg.relation) unmarkedMaterials++;
    if ((arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Object ||
        arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Substance ||
        arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.MealState ||
        arg.role === AdviceArgumentRole.Container) &&
        relationHasSemanticClass(arg.relation, "accompaniment")) {
      if (explicitAccompaniment) (additionalAccompaniments ??= []).push(arg);
      else explicitAccompaniment = arg;
    }
  }
  let objectArg: AdviceArgument | undefined;
  let additionalObjects: AdviceArgument[] | undefined;
  let relationTargetArg = explicitAccompaniment;
  let amountArg: AdviceArgument | undefined;
  for (const arg of frame.args) {
    if (arg.role === AdviceArgumentRole.Amount) amountArg ??= arg;
    else if (arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Object ||
        arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Substance ||
        arg.role === AdviceArgumentRole.MealState ||
        arg.role === AdviceArgumentRole.Material &&
          (!arg.relation || relationHasSemanticClass(arg.relation, "accompaniment"))) {
      // A WITH daughter remains an accompaniment when the medication object
      // is implicit. Bare material or substance can instead be its object.
      if (arg.role === AdviceArgumentRole.MealState &&
            (relationHasGrammarFeature(arg.relation ?? frame.relation, "mealStateComplement") ||
              relationHasSemanticClass(arg.relation ?? frame.relation, "temporal") ||
              relationHasSemanticClass(arg.relation ?? frame.relation, "accompaniment")) ||
          arg.relation && relationHasSemanticClass(arg.relation, "accompaniment") ||
          !explicitAccompaniment &&
            (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
            relationHasSemanticClass(frame.relation, "accompaniment") &&
            (unmarkedMaterials < 2 || objectArg !== undefined)) {
        if (!relationTargetArg) relationTargetArg = arg;
        // A meal qualification can coexist with an independently governed vehicle.
        else if (arg.role === AdviceArgumentRole.MealState && arg !== relationTargetArg &&
            (!additionalAccompaniments || additionalAccompaniments.indexOf(arg) < 0))
          (additionalAccompaniments ??= []).push(arg);
      } else if (!objectArg || objectArg.role === AdviceArgumentRole.Site &&
          relationHasSemanticClass(objectArg.relation ?? frame.relation, "locative") &&
          (arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Object ||
            arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material)) objectArg = arg;
      else if (objectArg.role === AdviceArgumentRole.Object && !objectArg.relation &&
          arg.role === AdviceArgumentRole.Object && !arg.relation)
        (additionalObjects ??= []).push(arg);
      else relationTargetArg ??= arg;
    }
  }
  return { objectArg, additionalObjects, relationTargetArg, amountArg, additionalAccompaniments, frameRelationOwner };
}

/** A separately selected Duration measures the Activity only under the same offset relation. */
export function durationIsActivityOffset(duration: AdviceArgument | undefined, relation: AdviceRelation | undefined): boolean {
  return Boolean(duration?.quantity && duration.relation === relation &&
    (relation === AdviceRelation.Before || relation === AdviceRelation.After));
}

/** An explicitly governed nominal owns its frame relation independently of a Time. */
export function inheritedFrameTimeRelation(
  frame: AdviceFrame, selected?: ReturnType<typeof defaultActionArguments>
): AdviceRelation | undefined {
  if (!relationHasGrammarFeature(frame.relation, "timeComplement")) return undefined;
  const argumentsByRole = selected ?? defaultActionArguments(frame);
  const owner = argumentsByRole.frameRelationOwner ??
    (relationHasSemanticClass(frame.relation, "accompaniment") ? argumentsByRole.relationTargetArg : undefined);
  return !owner || owner.role === AdviceArgumentRole.Time ? frame.relation : undefined;
}

export function normalizedInstructionSurface(value: string): string {
  return value.toLowerCase().replace(/[\s,;:.()]+/g, " ").trim();
}


export function sameAdviceArgumentMeaning(left: AdviceArgument, right: AdviceArgument): boolean {
  for (const field of ["role", "text", "normalized", "relation", "conceptId", "administrationTargetCount"] as const)
    if (left[field] !== right[field]) return false;
  return equalStructuredValues(left.span, right.span) &&
    preservesAdviceArgumentFacts(left, right) && preservesAdviceArgumentFacts(right, left);
}

/** Typed warning equivalence retains complete qualifiers and the established negative-force tolerance. */
export function sameTypedWarning(left: AdviceFrame, right: AdviceFrame): boolean {
  return left.predicate.lemma === right.predicate.lemma &&
    left.predicate.semanticClass === right.predicate.semanticClass &&
    (left.polarity ?? AdvicePolarity.Affirm) === (right.polarity ?? AdvicePolarity.Affirm) &&
    (right.polarity === AdvicePolarity.Negate || left.force === right.force) &&
    left.modality === right.modality && left.relation === right.relation &&
    preservesAdviceCodings(left.predicate.codings, right.predicate.codings) &&
    preservesAdviceComponents(left.predicate.semanticComponents, right.predicate.semanticComponents) &&
    preservesAdviceComponents(right.predicate.semanticComponents, left.predicate.semanticComponents) &&
    correspondingAdviceArguments(left.args, right.args, sameAdviceArgumentMeaning);
}


/** The selected occurrence may gain presentation/coding facts during graph
 * composition. Absent facts permit enrichment; supplied conflicting facts do not. */
export function selectedAdviceFrameMatchesGraph(selected: AdviceFrame, actual: AdviceFrame): boolean {
  const sameOccurrence = selected.span.start === actual.span.start && selected.span.end === actual.span.end;
  const timeExtension = !sameOccurrence && sourceBackedTimeExtension(selected, actual);
  if (!sameOccurrence && !timeExtension) return false;
  let samePredicate = selected.predicate.lemma === actual.predicate.lemma;
  if (!samePredicate) {
    const code = resolveMedicationInstructionAction(selected.predicate.lemma)?.code;
    samePredicate = code !== undefined && code === resolveMedicationInstructionAction(actual.predicate.lemma)?.code;
  }
  if (!samePredicate || selected.modality !== actual.modality) return false;
  return preservesAdviceFrameFacts(selected, actual, (expected, candidate) => {
    const extendedTime = timeExtension && expected === selected.args.find(arg => arg.role === AdviceArgumentRole.Time) &&
      candidate === actual.args.find(arg => arg.role === AdviceArgumentRole.Time);
    if (!extendedTime && (expected.normalized ?? expected.text) !== (candidate.normalized ?? candidate.text)) return false;
    if (!extendedTime && expected.span !== undefined &&
        !equalStructuredValues(expected.span, candidate.span)) return false;
    return true;
  });
}

/** Locate an authored fragment; this is correspondence, not action identity. */
export function instructionSourceRange(graph: Pick<CanonicalInstructionGraph, "sourceText">, text: string | undefined,
  source = graph.sourceText.toLocaleLowerCase("en")): TextRange | undefined {
  if (!text?.trim()) return undefined;
  const phrase = text.trim().toLowerCase();
  const start = source.indexOf(phrase);
  return start < 0 || source.indexOf(phrase, start + 1) !== -1
    ? undefined : { start, end: start + phrase.length };
}

/** HPSG joins selected patient fragments with a literal separator.
 * Every fragment must have a unique location and keep the authored order. */
export function patientInstructionRanges(
  graph: CanonicalInstructionGraph, text: string, source = graph.sourceText.toLocaleLowerCase("en")
): TextRange[] | undefined {
  const exact = instructionSourceRange(graph, text, source);
  if (exact) return [exact];
  const fragments = text.split("; ");
  if (fragments.length < 2) return undefined;
  const ranges: TextRange[] = [];
  let end = 0;
  for (const fragment of fragments) {
    const range = instructionSourceRange(graph, fragment, source);
    if (!range || range.start < end) return undefined;
    ranges.push(range);
    end = range.end;
  }
  return ranges;
}

/** Selected instruction evidence covers exactly its complete typed frames. */
export function instructionHasCompleteFrameEvidence(
  instruction: CanonicalAdditionalInstructionExpr
): boolean {
  const frames = instruction.frames;
  const evidence = instruction.evidence;
  if (!frames?.length || !evidence?.length) return false;
  // Regimen and condition evidence also records where an instruction applies.
  // The lexical instruction spans alone prove which actions supply its wording.
  let lexicalEvidence = false;
  for (const item of evidence) {
    if (item.lexicalCategory !== "instruction") continue;
    if (!item.spans.length || item.spans.some(span => !frames.some(frame =>
        frame.span.start === span.start && frame.span.end === span.end))) return false;
    lexicalEvidence = true;
  }
  return lexicalEvidence && frames.every(frame => evidence.some(item =>
    item.lexicalCategory === "instruction" && item.spans.some(span =>
      span.start === frame.span.start && span.end === frame.span.end)));
}

/** Exact source-backed discourse connector that introduces the first action
 * after the canonical administration. This lets realization preserve contrast
 * without pretending that it is the temporal THEN relation. */
export function instructionGraphPostAdministrationDiscourseConnector(
  graph: CanonicalInstructionGraph
): CanonicalSourceSpan | undefined {
  const primary = graph.primaryAdministrationSpan;
  if (!primary) return undefined;
  const firstPostAction = graph.actions
    .filter((action) => action.span.start >= primary.end)
    .slice()
    .sort((left, right) => left.span.start - right.span.start)[0];
  if (!firstPostAction) return undefined;
  return graph.opaqueSpans?.find((span) =>
    span.start >= primary.end && span.end <= firstPostAction.span.start &&
    ACTION_DISCOURSE_CONNECTORS.has(normalizedInstructionSurface(span.text)) &&
    !graph.sourceText.slice(span.end, firstPostAction.span.start).trim()
  );
}

export function codingEquivalent(
  left: { system?: string; code?: string } | undefined,
  right: { system?: string; code?: string } | undefined
): boolean {
  if (!left?.code || !right?.code) return false;
  return left.code === right.code &&
    (left.system ?? SNOMED_SYSTEM) === (right.system ?? SNOMED_SYSTEM);
}

export function quantityCoveredByDose(arg: AdviceArgument, dose: CanonicalDoseExpr | undefined): boolean {
  if (!arg.quantity || !dose) return false;
  return arg.quantity.value === dose.value &&
    arg.quantity.range?.low === dose.range?.low &&
    arg.quantity.range?.high === dose.range?.high &&
    arg.quantity.unit === dose.unit &&
    arg.quantity.comparator === dose.comparator;
}

function siteArgumentCoveredByClause(arg: AdviceArgument, clause: CanonicalSigClause): boolean {
  if (arg.role !== AdviceArgumentRole.Site || !clause.site) return false;
  if (codingEquivalent(arg.coding, clause.site.coding)) return true;
  const left = normalizeActionSurface(arg.normalized ?? arg.text);
  const right = normalizeActionSurface(clause.site.text ?? "");
  return Boolean(left && right && left === right);
}

export function actionMatchesCanonicalMethod(
  frame: AdviceFrame, clause: Pick<CanonicalSigClause, "method">,
  options?: Pick<ParseOptions, "instructionActionMap">
): boolean {
  const method = clause.method;
  if (!method) return false;
  const definition = frameActionDefinition(frame, options);
  // Distinct authored actions may share an administration code (Apply/Reapply).
  // Compare declared identities; an unknown custom source cannot be treated as
  // a different default action merely because its local lemma is unfamiliar.
  if (definition && method.text?.trim()) {
    const current = resolveMedicationInstructionActionForMethod(method, options, true);
    if (current) return current.code === definition.code && current.display === definition.display;
  }
  if (method.coding?.code) {
    if (frame.predicate.codings?.some((coding) => codingEquivalent(coding, method.coding))) return true;
    const declared = definition?.administrationMethod;
    if (declared && codingEquivalent(declared, method.coding)) return true;
    if (resolveMedicationInstructionActionByMethod(method.coding, options)) return false;
  }
  const methodText = normalizeActionSurface(method.text ?? "");
  if (!methodText) return false;
  const candidates = [
    frame.predicate.lemma,
    frame.predicate.display ?? "",
    definition?.display ?? "",
    ...(definition?.aliases ?? [])
  ].map(normalizeActionSurface).filter(Boolean);
  return candidates.some((candidate) =>
    methodText === candidate || methodText.includes(candidate) || candidate.includes(methodText)
  );
}

function sourceRangeCoveredByOwners(
  sourceFrame: AdviceFrame, start: number, end: number, covered: readonly TextRange[]
): boolean {
  let cursor = start;
  while (cursor < end) {
    if (/\s/u.test(sourceFrame.sourceText[cursor - sourceFrame.span.start])) { cursor++; continue; }
    let next = cursor;
    for (const range of covered)
      if (range.start <= cursor && range.end > next) next = range.end;
    if (next === cursor) return false;
    cursor = next;
  }
  return true;
}

/** A free nominal is redundant only where selected administration arguments
 * and neutral HPSG connectors cover its complete authored source. Vocabulary
 * membership alone cannot prove a dose, route or schedule was represented. */
function freeArgumentCoveredByCanonicalAdministration(
  arg: AdviceArgument,
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  sourceFrame: AdviceFrame
): boolean {
  if ((arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme) ||
      arg.relation) return false;
  const text = arg.text.trim();
  if (!text) return true;
  const represented = frame.args.filter(candidate =>
    candidate !== arg && (
      candidate.role === AdviceArgumentRole.Amount && quantityCoveredByDose(candidate, clause.dose) ||
      candidate.role === AdviceArgumentRole.Site && siteArgumentCoveredByClause(candidate, clause) ||
      timeArgumentCoveredBySchedule(frame, candidate, clause)
    ));
  // Independently supplied graphs may have typed arguments without source
  // spans. An exact complete argument still has the same selected meaning.
  const normalized = normalizeActionSurface(text);
  if (represented.some(candidate =>
    normalizeActionSurface(candidate.text) === normalized)) return true;
  // Fresh wire views retain the selected graph's exact argument and neutral
  // connector spans even when the generated preview is not source replay.
  // That stored proof is usable only beside the same current typed Amount.
  const selectedSpan = arg.span && arg.span.start >= sourceFrame.span.start &&
    arg.span.end <= sourceFrame.span.end && sourceFrame.sourceText.slice(
    arg.span.start - sourceFrame.span.start, arg.span.end - sourceFrame.span.start) === arg.text
    ? arg.span : undefined;
  const storedAmountProof = selectedSpan && represented.some(candidate =>
    candidate.role === AdviceArgumentRole.Amount && candidate.span &&
    candidate.span.start >= sourceFrame.span.start && candidate.span.end <= sourceFrame.span.end &&
    sourceFrame.sourceText.slice(candidate.span.start - sourceFrame.span.start,
      candidate.span.end - sourceFrame.span.start) === candidate.text);
  if (clause.sourceProjectionVerified === false && !storedAmountProof) return false;
  const local = selectedSpan ? undefined : instructionSourceRange(sourceFrame, text);
  if (!selectedSpan && !local) return false;
  const start = selectedSpan?.start ?? sourceFrame.span.start + local!.start;
  const end = selectedSpan?.end ?? sourceFrame.span.start + local!.end;
  const covered: TextRange[] = [];
  for (const candidate of represented) {
    let range = candidate.span;
    if (!range) {
      const relative = instructionSourceRange(sourceFrame, candidate.text);
      if (relative) range = { start: sourceFrame.span.start + relative.start,
        end: sourceFrame.span.start + relative.end };
    }
    if (range) covered.push(range);
  }
  for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== "connector") continue;
    for (const span of evidence.spans) {
      if (span.start < start || span.end > end) continue;
      if (sourceFrame.sourceText.slice(span.start - sourceFrame.span.start,
          span.end - sourceFrame.span.start) === span.text) covered.push(span);
    }
  }
  if (storedAmountProof && !clause.evidence.length) for (const span of clause.instructionGraph?.connectorSpans ?? []) {
    if (span.start < start || span.end > end) continue;
    if (sourceFrame.sourceText.slice(span.start - sourceFrame.span.start,
        span.end - sourceFrame.span.start) === span.text) covered.push(span);
  }
  return sourceRangeCoveredByOwners(sourceFrame, start, end, covered);
}

/**
 * Native HPSG owners can fully represent a broad primary nominal before the
 * instruction graph is serialized. Its unowned or independently coded content
 * remains on the action; no source recognition occurs during wire formatting.
 */
export function primaryNominalCoveredBySelectedSource(
  arg: AdviceArgument, frame: AdviceFrame, clause: CanonicalSigClause
): boolean {
  if ((arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme) ||
      arg.conceptId || arg.coding?.code || arg.codings?.length || arg.quantity || !arg.span ||
      arg.relation && !relationHasSemanticClass(arg.relation, "locative")) return false;
  const { start, end } = arg.span;
  if (frame.sourceText.slice(start - frame.span.start, end - frame.span.start) !== arg.text) return false;
  const covered: TextRange[] = [];
  let siteOwnsGovernor = arg.relation === undefined;
  const add = (span: CanonicalSourceSpan): boolean => {
    if (span.end <= start || end <= span.start ||
        span.start < frame.span.start || span.end > frame.span.end ||
        frame.sourceText.slice(span.start - frame.span.start, span.end - frame.span.start) !== span.text) return false;
    covered.push(span);
    return true;
  };
  for (const evidence of clause.evidence) {
    const siteOwner = clause.site && evidence.rule.startsWith("hpsg.lex.site");
    if (!siteOwner && evidence.lexicalCategory !== "connector") continue;
    for (const span of evidence.spans) {
      if (add(span) && siteOwner && span.start < start && start < span.end) siteOwnsGovernor = true;
    }
  }
  for (const evidence of clause.schedule?.evidence ?? [])
    for (const span of evidence.spans) add(span);
  return siteOwnsGovernor && covered.length > 0 && sourceRangeCoveredByOwners(frame, start, end, covered);
}

function argumentCoveredByCanonicalText(
  arg: AdviceArgument,
  clause: CanonicalSigClause
): boolean {
  if (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme && arg.role !== AdviceArgumentRole.Free) {
    return false;
  }
  const argument = normalizeActionSurface(arg.normalized ?? arg.text);
  if (!argument) return true;
  // A separate instruction can mention the same object without representing
  // this administration's use of it. Its own method text is the text proof;
  // selected typed/source-span coverage is handled by the adjacent owners.
  const text = normalizeActionSurface(clause.method?.text ?? "");
  return text === argument || text.includes(` ${argument}`) ||
    text.startsWith(`${argument} `) || text.endsWith(` ${argument}`);
}

export function argumentEventTiming(arg: AdviceArgument): EventTiming | undefined {
  if (arg.role !== AdviceArgumentRole.Time || !arg.normalized) return undefined;
  if (KNOWN_EVENT_TIMINGS.has(arg.normalized)) return arg.normalized as EventTiming;
  const normalized = normalizeActionSurface(arg.normalized);
  const direct = EVENT_TIMING_TOKENS[normalized];
  if (direct) return direct;
  // A selected Time nominal may keep its registered article in normalized
  // wording. Require the same complete expression proof used for one event.
  const words = normalized.split(/\s+/u).filter(word => word && !EVENT_ARTICLE_TOKENS.has(word));
  const expression = resolveEventTimingExpression(words);
  return expression?.length === words.length ? expression.timing : undefined;
}

function timeArgumentScheduleEvent(frame: AdviceFrame, arg: AdviceArgument, timing: EventTiming): EventTiming | undefined {
  const relation = arg.relation ?? inheritedFrameTimeRelation(frame);
  const relationMapping = relation
    ? MEAL_TIMING_BY_RELATION.get(relation as "before" | "after" | "with")
    : undefined;
  // HS and WAKE already encode their respective directional event.
  // Declared direct-time heads (IN/ON) preserve the event point. Other
  // unmapped relations, such as UNTIL or AFTER sleep, do not claim it.
  return relation === "before" && timing === EventTiming["Before Sleep"] ||
    relation === "after" && timing === EventTiming.Wake
    ? timing : relationMapping ? relationMapping.get(timing)
    : !relation || relationHasGrammarFeature(relation, "directTimeRealization") ? timing : undefined;
}

function timeArgumentCoveredBySchedule(
  frame: AdviceFrame,
  arg: AdviceArgument,
  clause: CanonicalSigClause,
  // Lexical event identity can reconcile a changed live event, but does not
  // prove the canonical phrase preserves a rich action's relation or locale
  // realization. General action coverage retains canonical-code evidence.
  timing = arg.role === AdviceArgumentRole.Time && arg.normalized &&
    KNOWN_EVENT_TIMINGS.has(arg.normalized) ? arg.normalized as EventTiming : undefined
): boolean {
  if (!timing || !clause.schedule?.when?.length) return false;
  const related = timeArgumentScheduleEvent(frame, arg, timing);
  if (related === undefined || clause.schedule.when.indexOf(related) < 0) return false;
  return true;
}

/** Matching an event alone proves the anchor, not a measured lead. The
 * action can own a plain schedule event even when the converse is false. */
function scheduleCoversTimeLead(arg: AdviceArgument, schedule: CanonicalSigClause["schedule"]): boolean {
  const lead = arg.quantity;
  if (!lead) return true;
  const unit = getQuantityDurationUnit(lead);
  if (!unit || lead.value === undefined || lead.comparator || lead.range) return false;
  if (!schedule) return false;
  const exact = schedule.offset ?? (schedule.offsetMin === schedule.offsetMax ? schedule.offsetMin : undefined);
  return exact !== undefined && (schedule.offsetMin === undefined || schedule.offsetMin === exact) &&
    (schedule.offsetMax === undefined || schedule.offsetMax === exact) &&
    elapsedDurationInUnit(lead.value, unit, FhirPeriodUnit.Minute) === exact;
}

const KNOWN_EVENT_TIMINGS = new Set<string>(objectValues(EventTiming));

/** Counted or qualified sites use the canonical site's complete dose scope.
 * A registered pair states its count even when a native course omits it. */
export function canonicalSiteOwnsPrimaryPhrase(clause: CanonicalSigClause): boolean {
  const site = clause.site;
  return Boolean(site && (site.spatialRelation || site.restrictions?.length ||
    (site.administrationTargetCount ?? getBodySiteAdministrationTargetCount(site) ?? 1) > 1));
}

/** The canonical course owns only the complete matching duration quantity. */
function courseOwnsDuration(arg: AdviceArgument, schedule: NonNullable<CanonicalSigClause["schedule"]>): boolean {
  const quantity = arg.role === AdviceArgumentRole.Duration &&
    arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After ? arg.quantity : undefined;
  return Boolean(quantity?.unit !== undefined &&
    (quantity.range?.low ?? quantity.value) === schedule.duration &&
    quantity.range?.high === schedule.durationMax &&
    quantity.unit === schedule.durationUnit &&
    (!schedule.durationMaxUnit || schedule.durationMaxUnit === quantity.unit) &&
    quantity.comparator === schedule.durationComparator && schedule.durationMaxComparator === undefined);
}

function sameRegisteredActivity(arg: AdviceArgument, activity: { text: string; coding?: AdviceArgument["coding"] }): boolean {
  if (!arg.text.trim() || !activity.text.trim()) return false;
  const definition = instructionConceptDefinitionForWording(arg.text, arg.coding);
  if (!definition || definition.code !== instructionConceptDefinitionForWording(activity.text, activity.coding)?.code)
    return false;
  // A lexical activity may be narrower than its external Coding display.
  // Use the same distinction as the wording selector before dropping it.
  for (const locale in definition.coding?.i18n)
    if (localizedInstructionConceptText(arg, locale) !== localizedInstructionConceptText(activity, locale)) return false;
  return true;
}

type TimedActivity = NonNullable<NonNullable<CanonicalSigClause["schedule"]>["activityTiming"]>[number];

/** One coded activity under one relation is one event, whatever names were
 * supplied for it. An opaque or differently coded activity stays separate. */
function activityNamesTimedEvent(arg: AdviceArgument, frame: AdviceFrame, timing: TimedActivity, sourceLocale?: string): boolean {
  const coding = timing.activity.coding;
  if (timing.everyOccurrence) {
    const event = arg.text.trim().replace(/^(?:each|every)\s+|ทุกครั้ง$/giu, "");
    arg = { ...arg, text: event, i18n: undefined };
  }
  // Without a code only the very same words name the same event.
  if (!arg.coding?.code && !coding?.code && arg.text.trim().toLowerCase() !== timing.activity.text.trim().toLowerCase()) return false;
  return arg.role === AdviceArgumentRole.Activity && !arg.quantity &&
    timing.offset === undefined && timing.offsetMin === undefined && timing.offsetMax === undefined &&
    timing.relation === (arg.relation ?? frame.relation) &&
    coding?.code === arg.coding?.code && coding?.system === arg.coding?.system && coding?.version === arg.coding?.version &&
    (timing.activity.text.trim() === arg.text.trim() ||
      sourceLocale !== undefined &&
        localizedInstructionConceptText(timing.activity, sourceLocale)?.trim() === arg.text.trim() ||
      sameRegisteredActivity(arg, timing.activity));
}

/** The fuller of two names for one event, or nothing when the supplied name is
 * already complete or simply different. Thai may nominalize only one of them. */
function completedName(supplied: string, own: string): string | undefined {
  const head = supplied.replace(/^การ/u, ""), at = own.indexOf(head);
  return at < 0 || head.length === own.length ? undefined
    : at ? own : supplied + own.slice(head.length);
}

/** Schedule activities with the name to show. The instruction's own words name
 * its event in its language, and complete a supplied name that omits part of it. */
export function activityTimingForDisplay(clause: CanonicalSigClause, locale: string): TimedActivity[] {
  const graph = clause.instructionGraph, schedule = clause.schedule;
  let timings = schedule?.activityTiming ?? [];
  // "and" joins this event to other timing; alone it would join nothing.
  if (timings[0]?.additional && !(schedule!.timingCode || schedule!.frequency !== undefined || schedule!.period !== undefined ||
      schedule!.when?.length || schedule!.timeOfDay?.length || schedule!.dayOfWeek?.length))
    timings = [{ ...timings[0], additional: undefined }, ...timings.slice(1)];
  if (!graph?.actions.length) return timings;
  return timings.map(timing => {
    if (timing.everyOccurrence) return timing;
    for (const frame of graph.actions) for (const arg of frame.args) {
      if (!activityNamesTimedEvent(arg, frame, timing, graph.sourceLocale)) continue;
      const supplied = localizedInstructionConceptText(timing.activity, locale);
      const own = localizedInstructionConceptText(arg, locale);
      if (!own || own === supplied) return timing;
      const written = graph.sourceLocale !== undefined && baseLanguageTag(locale) === baseLanguageTag(graph.sourceLocale);
      const name = written || !supplied ? own : completedName(supplied, own);
      if (name === undefined) return timing;
      return { ...timing, activity: { ...timing.activity, i18n: { ...timing.activity.i18n, [locale]: name } } };
    }
    return timing;
  });
}

/** Apply the selected primary's live schedule/site in one display-only pass.
 * A source graph clock is independent unless the wire source established
 * structured clock ownership. Source arguments and other actions stay intact. */
export function frameWithCanonicalPrimaryContext(frame: AdviceFrame, clause: CanonicalSigClause): AdviceFrame {
  const schedule = clause.schedule;
  const hasOffset = schedule?.offset !== undefined || schedule?.offsetMin !== undefined ||
    schedule?.offsetMax !== undefined;
  const hasClocks = Boolean(schedule?.timeOfDay?.length);
  const hasCourseDuration = schedule?.duration !== undefined || schedule?.durationMax !== undefined;
  const hasActivities = Boolean(schedule?.activityTiming?.length);
  const activityDurations = hasActivities ? frame.args.filter(arg =>
    arg.role === AdviceArgumentRole.Duration && !(hasCourseDuration && courseOwnsDuration(arg, schedule!))) : [];
  const ownsClocks = clause.sourceHasStructuredClocks === true;
  // A saved false means the graph event was independent. Native clauses
  // without source evidence keep their existing schedule-owned interpretation.
  const ownsEvents = clause.sourceHasStructuredEvents === true ||
    clause.sourceHasStructuredEvents !== false && (hasOffset || Boolean(schedule?.when?.length));
  const site = clause.site;
  const ownsSite = Boolean(site) || clause.sourceHasStructuredSite === true;
  // Both callers have already selected the source primary. A simultaneous
  // method edit cannot revoke its current schedule/site ownership.
  if (clause.sourceProjectionVerified !== false && !ownsEvents && !ownsClocks && !hasClocks && !hasCourseDuration && !hasActivities && !ownsSite) return frame;
  const args: AdviceArgument[] = [];
  let changed = false, removedFrameTime = false, retainedFrameTime = false, removedFrameRelation = false, retainedUnmarkedFrameTime = false;
  let frameRelationOwner: AdviceArgument | undefined, removedFrameRelationOwner = false;
  for (const arg of frame.args) {
    // Preserve the first explicitly governed daughter selected by defaultActionArguments.
    if (!frameRelationOwner && arg.relation && arg.relation === frame.relation) frameRelationOwner = arg;
    // The current schedule can own the same registered activity event; an
    // independent or opaque activity keeps its original graph realization.
    if (arg.role === AdviceArgumentRole.Activity &&
        !activityDurations.some(duration => durationIsActivityOffset(duration, arg.relation ?? frame.relation)) &&
        schedule?.activityTiming?.some(timing =>
          activityNamesTimedEvent(arg, frame, timing, clause.instructionGraph?.sourceLocale))) {
      changed = true;
      if ((arg.relation ?? frame.relation) === frame.relation) removedFrameRelation = true;
      if (arg === frameRelationOwner) removedFrameRelationOwner = true;
      if (instructionFrameRelationOwnsTemporalArgument(frame, arg)) removedFrameTime = true;
      continue;
    }
    // The canonical course renders the same selected duration once. Match all
    // quantity endpoints, units and comparators; a different local duration
    // remains an independent action argument.
    if (hasCourseDuration && courseOwnsDuration(arg, schedule!)) {
      changed = true;
      if ((arg.relation ?? frame.relation) === frame.relation) removedFrameRelation = true;
      if (arg === frameRelationOwner) removedFrameRelationOwner = true;
      continue;
    }
    if (arg.role === AdviceArgumentRole.Time && arg.normalized && !arg.clockAlternatives?.length && !missingClockOptions(arg)) {
      const clock = /^[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?$/.test(arg.normalized);
      // A separate supplied graph event is not owned by the schedule merely
      // because both are recognizable. Native evidence must select this exact
      // occurrence; serialized ownership already carries that proof.
      const ownsEvent = ownsEvents && (clause.sourceHasStructuredEvents === true ||
        arg.span && schedule?.evidence?.some(item => item.scheduleFields?.some(field =>
          field === "when" || field === "offset" || field === "offsetMin" || field === "offsetMax") &&
          item.spans.some(span => span.start <= arg.span!.start && arg.span!.end <= span.end)));
      const event = ownsEvent ? argumentEventTiming(arg) : undefined;
      const timeRelation = arg.relation ?? inheritedFrameTimeRelation(frame);
      // Positive source ownership can reconcile a live event within a
      // declared schedule relation even when that event has no exact mapping.
      // Independent endpoint relations such as Until retain their argument.
      const scheduleEvent = event && (!timeRelation ||
        relationHasGrammarFeature(timeRelation, "directTimeRealization") ||
        MEAL_TIMING_BY_RELATION.has(timeRelation as "before" | "after" | "with"));
      // A newly added structured clock does not take ownership of an
      // independent graph time. Identical clocks need only one display.
      const directClock = clock && (!timeRelation || relationHasGrammarFeature(timeRelation, "directTimeRealization"));
      const mirrorsClock = directClock && hasClocks && schedule!.timeOfDay!.some(time =>
        (time.length === 5 ? time + ":00" : time.replace(/\.0+$/u, "")) ===
        (arg.normalized!.length === 5 ? arg.normalized + ":00" : arg.normalized!.replace(/\.0+$/u, "")));
      // A positively owned multi-event schedule renders its complete current
      // list once. Other Time kinds and independently scoped actions remain.
      if (directClock && (ownsClocks || mirrorsClock) || scheduleEvent &&
          (arg.quantity ? scheduleCoversTimeLead(arg, schedule) && timeArgumentCoveredBySchedule(frame, arg, clause, event) :
            hasOffset || (schedule?.when?.length ?? 0) > 1 || !timeArgumentCoveredBySchedule(frame, arg, clause, event))) {
        changed = true;
        if ((arg.relation ?? frame.relation) === frame.relation) removedFrameRelation = true;
        if (arg === frameRelationOwner) removedFrameRelationOwner = true;
        if (instructionFrameRelationOwnsTemporalArgument(frame, arg)) removedFrameTime = true;
        continue;
      }
      if (instructionFrameRelationOwnsTemporalArgument(frame, arg)) retainedFrameTime = true;
    }
    if (arg.role === AdviceArgumentRole.Time && !arg.clockAlternatives?.length && !missingClockOptions(arg) &&
        !arg.relation && frame.relation && inheritedFrameTimeRelation(frame) === frame.relation) {
      retainedUnmarkedFrameTime = true;
    }
    // The graph's plain Site argument cannot express live spatial relations
    // or restrictions. The canonical site phrase owns this primary display;
    // other actions and the saved graph keep their authored sites.
    if (arg.role === AdviceArgumentRole.Site &&
        (canonicalSiteOwnsPrimaryPhrase(clause) || !site && clause.sourceHasStructuredSite === true)) {
      changed = true;
      continue;
    }
    if (arg.role === AdviceArgumentRole.Site && site) {
      const text = site.text ?? site.coding?.display ?? site.coding?.code ?? "";
      const currentTranslations = site.i18n ?? site.coding?.i18n;
      if (arg.text !== site.text || arg.coding?.code !== site.coding?.code ||
          arg.coding?.system !== site.coding?.system) {
        changed = true;
        args.push({ ...arg, text, normalized: text, conceptId: undefined,
          coding: site.coding, codings: site.coding ? [site.coding] : undefined,
          i18n: currentTranslations ?? codingFromSite(text)?.i18n });
        continue;
      }
      // A translation edit does not change the argument's lexical identity.
      // Supplied locales own their current wording; independent graph locales
      // retain their lexical realization (for example English "the hair").
      let i18n = arg.i18n;
      if (currentTranslations) {
        for (const locale of Object.keys(currentTranslations)) if (i18n?.[locale] !== currentTranslations[locale]) {
          i18n = { ...i18n, ...currentTranslations };
          break;
        }
      }
      if (i18n !== arg.i18n) {
        changed = true;
        args.push({ ...arg, i18n });
        continue;
      }
    }
    args.push(arg);
  }
  // A failed proof forbids old raw wording, even when a graph-only clock
  // survives as an independent typed argument.
  if (!changed && clause.sourceProjectionVerified !== false && !ownsEvents && !ownsClocks) return frame;
  // A consumed temporal daughter cannot donate its owned governor to an
  // unmarked survivor. Explicit surviving attachments remain on their child.
  const relation = removedFrameRelationOwner || removedFrameRelation && !frameRelationOwner && !retainedUnmarkedFrameTime ||
    removedFrameTime && !retainedFrameTime && relationHasSemanticClass(frame.relation, "locative")
      ? undefined : frame.relation;
  // Preserve a surviving Time argument's originally inherited relation when
  // its consumed owner forces the frame-level governor to be cleared.
  const inheritedRelation = changed && relation === undefined && retainedUnmarkedFrameTime
    ? inheritedFrameTimeRelation(frame) : undefined;
  const finalArgs = !changed ? frame.args : inheritedRelation
    ? args.map(arg => arg.role === AdviceArgumentRole.Time && !arg.relation
      ? { ...arg, relation: inheritedRelation } : arg)
    : args;
  return { ...frame, relation, sourceText: "", args: finalArgs };
}

/**
 * A rich administration frame and its canonical HPSG schedule can refer to
 * the same meal event using different typed relations: CM + before = ACM.
 * Both localizers share this compositional check instead of reparsing the
 * displayed text independently.
 */
export function timeArgumentCoversSingleScheduledEvent(
  frame: AdviceFrame,
  arg: AdviceArgument,
  clause: CanonicalSigClause
): boolean {
  if (arg.role !== AdviceArgumentRole.Time || clause.schedule?.when?.length !== 1 ||
      clause.schedule.offset !== undefined || clause.schedule.offsetMin !== undefined ||
      clause.schedule.offsetMax !== undefined) return false;
  if (timeArgumentCoveredBySchedule(frame, arg, clause)) return true;
  if (arg.normalized && KNOWN_EVENT_TIMINGS.has(arg.normalized)) return false;
  const words = normalizeActionSurface(arg.normalized ?? arg.text)
    .split(/\s+/u).filter((word) => word.length > 0 && !EVENT_ARTICLE_TOKENS.has(word));
  const expression = resolveEventTimingExpression(words, 0);
  return Boolean(expression && expression.length === words.length &&
    timeArgumentCoveredBySchedule(frame, arg, clause, expression.timing));
}

export function primaryActionCoveredByCanonicalClause(
  frame: AdviceFrame,
  actions: readonly AdviceFrame[],
  clause: CanonicalSigClause,
  selectedOwner?: AdviceFrame | null,
  sourceFrame: AdviceFrame = frame
): boolean {
  if (selectedOwner === null || !actionMatchesCanonicalMethod(frame, clause)) return false;
  if (selectedOwner) {
    // An explicit primary source span owns the canonical dose, even when a
    // different earlier administration happens to use the same verb.
    if (sourceFrame !== selectedOwner) return false;
  } else {
    // Without a selected source owner, retain the historical first-matching
    // method behavior. A single scan avoids sorting/cloning the actions.
    let first: AdviceFrame | undefined;
    for (const candidate of actions) {
      if (candidate.polarity === AdvicePolarity.Negate ||
          !actionMatchesCanonicalMethod(candidate, clause)) continue;
      if (!first || candidate.span.start < first.span.start ||
          (candidate.span.start === first.span.start && candidate.span.end < first.span.end)) {
        first = candidate;
      }
    }
    if (first !== sourceFrame) return false;
  }
  // Site and schedule equality do not represent this valence's direct
  // object beside its temporal complement. Keep their composition together.
  const realizer = frame.predicate.realizer ?? instructionActionDefinitionForRealization(frame)?.realizer;
  if (realizer === "site-relation" && frame.args.some(arg => arg.role === AdviceArgumentRole.Site) &&
      frame.args.some(arg => instructionFrameRelationOwnsTemporalArgument(frame, arg))) return false;
  return frame.args.every((arg) =>
    (arg.role === AdviceArgumentRole.Site && siteArgumentCoveredByClause(arg, clause)) ||
    (arg.role === AdviceArgumentRole.Amount && quantityCoveredByDose(arg, clause.dose)) ||
    // The event label alone cannot cover an independently measured lead.
    timeArgumentCoveredBySchedule(frame, arg, clause) && scheduleCoversTimeLead(arg, clause.schedule) &&
      !qualifiedPointWording(arg, arg.text, arg.relation ?? inheritedFrameTimeRelation(frame),
        clause.additionalInstructions) ||
    argumentCoveredByCanonicalText(arg, clause) ||
    freeArgumentCoveredByCanonicalAdministration(arg, frame, clause, sourceFrame)
  );
}

/** The normalized and source-preserving primary selectors must honor the
 * same current dose, while leaving superseded graph/source data untouched. */
export function primaryAmountConflicts(
  amount: AdviceArgument | undefined, dose: CanonicalDoseExpr | undefined, removed = false
): boolean {
  return Boolean(amount?.quantity && (dose || removed) && (!dose || !quantityCoveredByDose(amount, dose)));
}

// Constructor form preserves the Unicode pattern within the ES2015 syntax target.
const SOURCE_AMOUNT_WORD_CHARACTER = new RegExp("[\\p{L}\\p{N}]", "u");

/** Locate an existing Amount label within its source nominal. */
function sourceAmountLabelOffset(text: string, label: string): number {
  const at = label ? text.toLowerCase().indexOf(label.toLowerCase()) : -1;
  return at >= 0 &&
    (at === 0 || !SOURCE_AMOUNT_WORD_CHARACTER.test(text[at - 1]) || shouldJoinAdjacentSourceTokens(text.slice(0, at), label)) &&
    (at + label.length === text.length || !SOURCE_AMOUNT_WORD_CHARACTER.test(text[at + label.length]) || shouldJoinAdjacentSourceTokens(label, text.slice(at + label.length))) ? at : -1;
}

/** A located Amount is represented only by its exact selected source slice.
 * A repeated label elsewhere in the nominal can describe a concentration. */
export function argumentSourceAmountLabelOffset(arg: AdviceArgument, sourceAmount: AdviceArgument): number {
  const text = arg.text ?? "", label = sourceAmount.text ?? "";
  if (arg.span && sourceAmount.span) {
    if (arg.span.start > sourceAmount.span.start || arg.span.end < sourceAmount.span.end || !label) return -1;
    const offset = sourceAmount.span.start - arg.span.start;
    return text.slice(offset, offset + label.length).toLowerCase() === label.toLowerCase() ? offset : -1;
  }
  return sourceAmountLabelOffset(text, label);
}

/** Remove only the selected Amount occurrence from its containing nominal. */
export function argumentWithoutSourceAmount(arg: AdviceArgument, sourceAmount: AdviceArgument): AdviceArgument | undefined {
  if (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) {
    const text = arg.text ?? "";
    const labelOffset = argumentSourceAmountLabelOffset(arg, sourceAmount);
    // Disjoint source spans identify independent quantities even when
    // their values and units happen to match.
    const ownsSource = arg.span && sourceAmount.span
      ? arg.span.start <= sourceAmount.span.start && arg.span.end >= sourceAmount.span.end
      : !arg.relation && labelOffset >= 0;
    if (ownsSource) {
      const unlinked = labelOffset >= 0
        ? text.slice(0, labelOffset) + " " + text.slice(labelOffset + sourceAmount.text.length) : text;
      const sourceAdapter = getInstructionActionLocaleAdapter(inferMedicationLocale(text));
      const remaining = (sourceAdapter.removeAmountLinker?.(unlinked) ?? unlinked).trim();
      const quantity = sourceAmount.quantity;
      const sharesSourceQuantity = quantity && arg.quantity &&
        quantity.value === arg.quantity.value && quantity.unit === arg.quantity.unit &&
        quantity.comparator === arg.quantity.comparator &&
        quantity.range?.low === arg.quantity.range?.low &&
        quantity.range?.high === arg.quantity.range?.high;
      if (!remaining && (!arg.quantity || sharesSourceQuantity)) return undefined;
      // Amount owns the current dose. This Object keeps its remaining drug
      // description and any independent quantity, never a second dose copy.
      return { ...arg,
        ...(sharesSourceQuantity ? { quantity: undefined } : {}),
        text: remaining, normalized: remaining || undefined, i18n: undefined };
    }
  }
  return arg;
}

/** Realize the current Amount without rewriting its saved graph.
 * Its source label may also be embedded in a larger Object ('1 tablet of
 * amoxicillin'); remove only the owned amount, keeping the drug name and the
 * action's independent material/target. Numeric edits and forced localized
 * display use the same typed ownership. */
export function frameWithReconciledAmount(
  frame: AdviceFrame, sourceAmount: AdviceArgument,
  currentDose: CanonicalDoseExpr | undefined, replaceAtOwner = false
): AdviceFrame {
  const replacement = replaceAtOwner && currentDose &&
    (currentDose.value !== undefined || currentDose.range) ? {
      value: currentDose.value, range: currentDose.range,
      unit: currentDose.unit, comparator: currentDose.comparator
    } : undefined;
  const args: AdviceArgument[] = [];
  for (const arg of frame.args) {
    // Only the dose-bearing Amount belongs to the canonical dose. An
    // independent 100 mL mixing Substance or 5-minute Duration must never
    // disappear because the tablet amount changed.
    if (arg === sourceAmount) {
      if (replacement) args.push({ ...arg, quantity: replacement, i18n: undefined });
      continue;
    }
    const nominal = argumentWithoutSourceAmount(arg, sourceAmount);
    if (nominal) args.push(nominal);
  }
  return { ...frame, sourceText: "", args };
}

type PrimaryInstructionOwnership = NonNullable<CanonicalInstructionGraph["primaryOwnership"]>;

/** Resolve the selected source head and Amount once while HPSG/action facts
 * and the original vocabulary are available. Older saved graphs reuse this
 * conservative inference; an explicit binding never depends on edited values. */
export function inferPrimaryOwnership(
  graph: CanonicalInstructionGraph,
  clause: Pick<CanonicalSigClause, "dose" | "method" | "sourceProjectionVerified"> &
    Partial<Pick<CanonicalSigClause, "evidence">>,
  options?: Pick<ParseOptions, "instructionActionMap">
): PrimaryInstructionOwnership {
  const primary = graph.primaryAdministrationSpan;
  const canOwnDose = Boolean(clause.dose || clause.sourceProjectionVerified === false && primary);
  let administrationActionIndex: number | undefined, overlap: number | undefined,
    overlapArgument = -1, earliest: number | undefined, earliestArgument = -1,
    earlier: number | undefined, earlierArgument = -1, earlierCount = 0;
  for (let index = 0; index < graph.actions.length; index++) {
    const action = graph.actions[index];
    if (action.polarity === AdvicePolarity.Negate) continue;
    const overlaps = Boolean(primary && action.span.start < primary.end && primary.start < action.span.end);
    if (overlaps && administrationActionIndex === undefined) administrationActionIndex = index;
    if (!canOwnDose) continue;
    let amountIndex = -1, theme: AdviceArgument | undefined;
    for (let argumentIndex = 0; argumentIndex < action.args.length; argumentIndex++) {
      const argument = action.args[argumentIndex];
      if (amountIndex < 0 && argument.role === AdviceArgumentRole.Amount && argument.quantity) amountIndex = argumentIndex;
      if (!theme && (argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Object)) theme = argument;
    }
    if (amountIndex < 0) continue;
    if (overlaps && overlap === undefined) { overlap = index; overlapArgument = amountIndex; }
    if (primary && action.span.end > primary.start) continue;
    const amount = action.args[amountIndex];
    // A material following the head Amount has its own, disjoint span.
    // A matching standalone measurement or the measured medication itself
    // can still own that amount. A later explicit administration wins.
    const measuredHead = action.predicate.semanticClass === "measure" && theme && !theme.relation &&
      !theme.quantity && theme.span && amount.span && theme.span.start >= amount.span.end &&
      (!primary && !clause.method || theme.conceptId === "product") && quantityCoveredByDose(amount, clause.dose);
    const ownsAmount = !theme ? !primary || quantityCoveredByDose(amount, clause.dose) : measuredHead || (theme.span && amount.span
      ? theme.span.start <= amount.span.start && amount.span.end <= theme.span.end
      : quantityCoveredByDose(theme, amount.quantity) || !theme.relation &&
        sourceAmountLabelOffset(theme.text ?? "", amount.text ?? "") >= 0);
    if (!ownsAmount) continue;
    const definition = frameActionDefinition(action, options);
    if ((!definition || definition.definesDose || definition.primaryAdministrationHead || definition.administrationMethod) &&
        (earliest === undefined || action.span.start < graph.actions[earliest].span.start)) {
      earliest = index; earliestArgument = amountIndex;
    }
    if (definition?.definesDose) { earlierCount++; earlier = index; earlierArgument = amountIndex; }
  }
  // A selected dose at the administration head outranks an earlier
  // preparation, even if the two quantities happen to have equal values.
  const localDose = primary && earlierCount === 1 && clause.evidence?.some(item =>
    item.lexicalCategory === "dose" && item.spans.some(span => span.start >= primary.start));
  const doseAction = overlap ?? (localDose ? undefined : earlierCount === 1 ? earlier : primary ? undefined : earliest);
  const doseArgument = overlap !== undefined ? overlapArgument : earlierCount === 1 ? earlierArgument : earliestArgument;
  // A saved graph with no selected head can supply a missing administration
  // only from the same matching dose owner, never a later coincidental amount.
  if (!primary && !clause.method && doseAction !== undefined &&
      quantityCoveredByDose(graph.actions[doseAction].args[doseArgument], clause.dose))
    administrationActionIndex = doseAction;
  return {
    ...(administrationActionIndex !== undefined ? { administrationActionIndex } : {}),
    ...(doseAction !== undefined ? { dose: { actionIndex: doseAction, argumentIndex: doseArgument } } : {})
  };
}

export function primaryInstructionOwnership(
  graph: CanonicalInstructionGraph,
  clause: Pick<CanonicalSigClause, "dose" | "method" | "sourceProjectionVerified">,
  options?: Pick<ParseOptions, "instructionActionMap">
): PrimaryInstructionOwnership {
  return graph.primaryOwnership ?? inferPrimaryOwnership(graph, clause, options);
}

export interface PrimaryDoseAmountOwner {
  action: AdviceFrame;
  argument: AdviceArgument;
}

export function primaryDoseAmountOwner(
  graph: CanonicalInstructionGraph,
  clause: Pick<CanonicalSigClause, "dose" | "method" | "sourceProjectionVerified">,
  options?: Pick<ParseOptions, "instructionActionMap">
): PrimaryDoseAmountOwner | undefined {
  if (!clause.dose && clause.sourceProjectionVerified !== false) return undefined;
  const owner = primaryInstructionOwnership(graph, clause, options).dose;
  if (!owner) return undefined;
  const action = graph.actions[owner.actionIndex];
  return { action, argument: action.args[owner.argumentIndex] };
}

/** A sole typed preparation owns the amount before a later administration.
 * Ordinary primary-only graphs return before the ownership walk. */
export function instructionGraphPreparationOwnsDose(
  clause: CanonicalSigClause, options?: Pick<ParseOptions, "instructionActionMap">
): boolean {
  const graph = clause.instructionGraph;
  const primary = graph?.primaryAdministrationSpan;
  if (!clause.dose || !graph || !primary || !graph.actions.length ||
      graph.actions[0].span.start >= primary.start) return false;
  const owner = primaryDoseAmountOwner(graph, clause, options);
  return Boolean(owner && owner.action.span.end <= primary.start);
}

function hasUnchangedDefaultDose(dose: CanonicalDoseExpr | undefined): boolean {
  return Boolean(dose?.defaulted && dose.value === 1 && dose.unit === dose.defaultedUnit &&
    !dose.range && !dose.comparator && dose.sourceDoseVerified !== false);
}

/** Whole-source replay and action realization have the same amount owner.
 * Unrelated later-stage Amounts are not evidence the canonical dose changed. */
export function instructionGraphSourceConflictsWithDose(
  clause: CanonicalSigClause, options?: Pick<ParseOptions, "instructionActionMap">
): boolean {
  const graph = clause.instructionGraph;
  const dose = clause.dose;
  if (!graph) return false;
  if (clause.sourceProjectionVerified === false || graph.sourceProjectionVerified === false) return true;
  if (!dose || (dose.value === undefined && !dose.range)) return false;
  // A failed live timing/dose proof takes precedence over source ownership.
  if (dose.sourceDoseVerified === false) return true;
  // The single-dose default is precisely one discrete unit. Changing that
  // amount does not inherit permission to replay the old amountless wording.
  if (hasUnchangedDefaultDose(dose)) return false;
  const owner = primaryDoseAmountOwner(graph, clause, options);
  if (!owner) {
    // HPSG primary-dose facts need not be repeated in auxiliary actions.
    // Failed live-source proof was handled above; an Amount owner below
    // remains independent evidence and is compared with the live dose.
    if (dose.sourceDoseVerified) return false;
    for (const evidence of clause.evidence ?? [])
      if (evidence.lexicalCategory === "dose") return false;
    return true;
  }
  return primaryAmountConflicts(owner.argument, dose);
}

export function instructionGraphRichPrimaryAction(
  clause: CanonicalSigClause
): AdviceFrame | undefined {
  const graph = clause.instructionGraph;
  if (!graph?.actions.length) return undefined;
  const index = primaryInstructionOwnership(graph, clause).administrationActionIndex;
  const action = index === undefined ? undefined : graph.actions[index];
  if (!action || action.polarity === AdvicePolarity.Negate) return undefined;
  const hasCanonicalAdministration = Boolean(
    clause.method || clause.route || clause.dose || clause.site ||
    clause.schedule && (
      clause.schedule.timingCode || clause.schedule.frequency !== undefined ||
      clause.schedule.period !== undefined || clause.schedule.when?.length ||
      clause.schedule.dayOfWeek?.length || clause.schedule.timeOfDay?.length ||
      clause.schedule.activityTiming?.length
    )
  );
  if (!hasCanonicalAdministration || primaryActionCoveredByCanonicalClause(action, graph.actions, clause, action)) return undefined;
  const rich = action.relation || action.args.some(arg => [
    AdviceArgumentRole.Duration, AdviceArgumentRole.Time, AdviceArgumentRole.Activity,
    AdviceArgumentRole.Material, AdviceArgumentRole.Result, AdviceArgumentRole.Destination,
    AdviceArgumentRole.Substance, AdviceArgumentRole.Manner,
    AdviceArgumentRole.Object, AdviceArgumentRole.Theme
  ].indexOf(arg.role) >= 0);
  const suppliesMissingHead = !clause.method && clause.dose && action.args.some(arg =>
    arg.role === AdviceArgumentRole.Amount && quantityCoveredByDose(arg, clause.dose));
  return rich || suppliesMissingHead ? action : undefined;
}

export function instructionGraphRoundTripPrimaryAction(
  clause: CanonicalSigClause
): AdviceFrame | undefined {
  const graph = clause.instructionGraph;
  if (!graph) return undefined;
  const ownership = primaryInstructionOwnership(graph, clause);
  const index = ownership.administrationActionIndex;
  const action = index === undefined ? undefined : graph.actions[index];
  if (!action) return undefined;
  const hasLocalRelation = relationHasGrammarFeature(action.relation, "roundtripRichRelation");
  const hasRichArgument = action.args.some((arg) =>
    [
      AdviceArgumentRole.Time, AdviceArgumentRole.Duration, AdviceArgumentRole.Material,
      AdviceArgumentRole.Activity, AdviceArgumentRole.Result, AdviceArgumentRole.Destination,
      AdviceArgumentRole.Substance, AdviceArgumentRole.Manner
    ].indexOf(arg.role) >= 0 ||
    ((arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
      getInstructionActionLocaleAdapter(inferMedicationLocale(arg.text)).hasContrastiveNominal?.(arg.text))
  );
  // Compare the original bound argument, before any temporary display view
  // filters/replaces its neighbors. Other amounts keep their separate meaning.
  const amount = ownership.dose && ownership.dose.actionIndex === index ? action.args[ownership.dose.argumentIndex] : undefined;
  const conflictingAmount = primaryAmountConflicts(amount, clause.dose,
    !clause.dose && clause.sourceProjectionVerified === false);
  return !conflictingAmount && (!clause.method || actionMatchesCanonicalMethod(action, clause)) &&
    (hasLocalRelation || hasRichArgument || !amount && hasUnchangedDefaultDose(clause.dose))
      ? action : undefined;
}

export function instructionGraphPrimarySiteRelation(
  clause: CanonicalSigClause
): AdviceRelation | undefined {
  const graph = clause.instructionGraph;
  const primary = graph?.primaryAdministrationSpan;
  if (!graph || !primary || !clause.site) return undefined;
  let selected: AdviceFrame | undefined, selectedRelation: AdviceRelation | undefined;
  for (const action of graph.actions) {
    if (action.polarity === AdvicePolarity.Negate || action.span.start >= primary.end ||
        primary.start >= action.span.end || !actionMatchesCanonicalMethod(action, clause)) continue;
    for (const arg of action.args) {
      if (arg.role !== AdviceArgumentRole.Site || !siteArgumentCoveredByClause(arg, clause)) continue;
      const relation = instructionFrameSiteRelation(action, arg);
      if (relation && (!selected || action.span.start < selected.span.start ||
          action.span.start === selected.span.start && action.span.end < selected.span.end)) {
        selected = action;
        selectedRelation = relation;
      }
      break;
    }
  }
  return selectedRelation;
}

export function instructionGraphPrimaryAdministrationModality(
  clause: CanonicalSigClause
): AdviceModality | undefined {
  const graph = clause.instructionGraph;
  const primary = graph?.primaryAdministrationSpan;
  if (!graph || !primary) return undefined;
  return graph.actions
    .filter((action) =>
      action.polarity !== AdvicePolarity.Negate &&
      action.modality !== undefined &&
      action.span.start < primary.end && primary.start < action.span.end &&
      actionMatchesCanonicalMethod(action, clause)
    )
    .sort((left, right) =>
      left.span.start - right.span.start || left.span.end - right.span.end
    )[0]?.modality;
}

/** The selected primary span owns overlapping positive action semantics. */
export function instructionGraphPrimaryOverlap(
  graph: CanonicalInstructionGraph, frame: AdviceFrame
): boolean {
  const primary = graph.primaryAdministrationSpan;
  return !!primary && frame.span.start < primary.end && primary.start < frame.span.end;
}

/** Presentation classification only; action licensing and scope use their own typed facts. */
export function isInstructionGraphDisplayWarning(frame: AdviceFrame): boolean {
  return frame.polarity === AdvicePolarity.Negate || frame.force === AdviceForce.Warning;
}

/** A missing value on a retained Before/After primitive makes this
 * window incomplete. It does not turn it into an open interval. */
export function completeClockWindow(option: NonNullable<AdviceArgument["clockAlternatives"]>[number]): boolean {
  return !option.windowExtensions?.some(field =>
    field.url === "beforeClockOption" || field.url === "afterClockOption");
}

/** An option with no usable clock stays on the argument as a source field.
 * It is a separate choice, not a missing limit inside a known window. */
export function missingClockOptions(arg: AdviceArgument) {
  if (arg.role !== AdviceArgumentRole.Time || !arg.sourceExtensions?.length) return undefined;
  const missing = arg.sourceExtensions.filter(field => field.url === "beforeClockOption" ||
    field.url === "afterClockOption" || field.url === "clockWindowOption");
  return missing.length ? missing : undefined;
}

/** Compare civil times without changing the precision of the retained wire. */
function sameClockBound(left: string, right: string): boolean {
  if (left === right) return true;
  const valid = /^\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/u;
  if (!valid.test(left) || !valid.test(right)) return false;
  try { return normalizeClock(left) === normalizeClock(right); }
  catch { return false; }
}

/** Presentation coverage may compare elapsed units without rewriting either
 * authored quantity. Unknown units and independently bounded values stay distinct. */
function sameClockLeadQuantity(left: Pick<AdviceArgument, "quantity">, right: Pick<AdviceArgument, "quantity">): boolean {
  if (sameArgumentQuantity(left, right)) return true;
  const a = left.quantity, b = right.quantity;
  if (!a || !b || a.comparator !== b.comparator) return false;
  const au = getQuantityDurationUnit(a), bu = getQuantityDurationUnit(b);
  if (!au || !bu) return false;
  const equal = (value: number | undefined, other: number | undefined) =>
    value === undefined || other === undefined ? value === other : elapsedDurationInUnit(value, au, bu) === other;
  return equal(a.value, b.value) && equal(a.range?.low, b.range?.low) && equal(a.range?.high, b.range?.high);
}

export function coversClockWindows(
  label: string, options: NonNullable<AdviceArgument["clockAlternatives"]>, locale?: string, retainWording = false
): boolean {
  // Already localized labels must not reenter caller locale detection.
  // When that vocabulary cannot read the label, try its source language.
  // A mixed-unit lead can cover the bounds when keeping the label.
  // Replacing it with generated clocks requires a representable lead.
  const wordingOnly = retainWording && !options[0]?.quantity;
  const supplied = suppliedClockWindows(label, locale, wordingOnly) ??
    (locale ? suppliedClockWindows(label, undefined, wordingOnly) : undefined);
  if (!supplied || supplied.length !== options.length) return false;
  for (let i = 0; i < supplied.length; i++) {
    const word = supplied[i], option = options[i];
    const count = word.and?.length ?? 0;
    if (!completeClockWindow(option) || count !== (option.and?.length ?? 0)) return false;
    for (let j = 0; j <= count; j++) {
      const left = j ? word.and![j - 1] : word;
      const right = j ? option.and![j - 1] : option;
      if (!sameClockBound(left.time, right.time) || left.relation !== right.relation ||
          !!left.quantity !== !!right.quantity || !sameClockLeadQuantity(left, right)) return false;
    }
  }
  return true;
}

export function sourceTextCoversFrameMeaning(frame: AdviceFrame, locale?: string): boolean {
  const source = normalizedInstructionSurface(frame.sourceText);
  if (!source) return false;
  return frame.args.every((arg) => {
    const surface = normalizedInstructionSurface(arg.text ?? arg.normalized ?? "");
    // A summary or a point time cannot stand in for the supplied bounds.
    if (missingClockOptions(arg) || arg.clockAlternatives?.length && (!surface || !source.includes(surface) ||
        !coversClockWindows(arg.text, arg.clockAlternatives, locale))) return false;
    if (!surface) return true;
    return source.includes(surface) || surface.includes(source);
  });
}

/** A named region is not an injection depth. Only a rendered anatomical
 * compartment under an injection's INTO attachment can convey that route. */
export function injectionSiteConveysRoute(clause: CanonicalSigClause, compartmentCode: string): boolean {
  const site = clause.site;
  const text = site?.text ?? site?.coding?.display;
  if (!text || site?.spatialRelation) return false;
  const resolved = resolveBodySitePhrase(text);
  if (resolved?.spatialRelation || resolved?.features.kind !== "nominal" ||
      resolved.coding?.code !== compartmentCode) return false;
  const relation = instructionGraphPrimarySiteRelation(clause);
  if (relation && relation !== AdviceRelation.Into) return false;
  return !clause.method || resolveMedicationInstructionActionForMethod(clause.method)?.code === "inject";
}
