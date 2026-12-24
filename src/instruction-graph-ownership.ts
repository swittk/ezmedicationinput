import {graphSource,graphBlank} from "./graph-source";
import { selectedActionOrigin } from "./action-origin";
import { statedFrameRelationOwner } from "./typed-action-relation";
import { buildBodySiteTopographicalModifierCoding } from "./body-site-lookup";
import { bodySiteCodingTargetCount } from "./body-site-selection";
import { getPrimitiveTranslation } from "./fhir-translations";
import { canonicalClauseHasAdministrationSemantics } from "./ir";
import { LETTER_OR_NUMBER } from "./unicode-patterns";
import { selectedActionSiteRelation, frameRelationNamesTemporalArgument, isClockTimeArgument } from "./action-complements";
import { equalStructuredValues } from "./stable-structure";
import { recurringEventLabels, registeredTimeArgument } from "./locale-realization";
import { objectValues } from "./utils/object";
import {
  correspondingAdviceArguments,
  preservesAdviceFrameFacts,
  preservesAdviceArgumentFacts,
  preservesAdviceCodings,
  preservesAdviceComponents
} from "./advice";
import { DEFAULT_BODY_SITE_SNOMED, EVENT_TIMING_TOKENS, normalizeBodySiteKey } from "./maps";
import { dailyEventCountConflict, signedTimingEventOffset, timingEventHasDirectionalRelation } from "./timing-summary";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { qualifiedConditionTime, instructionActionDefinitionForRealization } from "./instruction-action-locale-adapter";
import { hasRegisteredInstructionActionWording, getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { relationHasGrammarFeature, relationHasSemanticClass } from "./relation-terminology";
import { PRODUCT_METHOD_REALIZATIONS, coordinationConnectorKind, ACTION_DISCOURSE_CONNECTORS, MEAL_TIMING_BY_RELATION, elapsedDurationInUnit } from "./hpsg/lexical-classes";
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
  CanonicalActivityTimingExpr,
  CanonicalScheduleExpr,
  FhirPeriodUnit,
  CanonicalInstructionGraph,
  CanonicalSigClause,
  CanonicalAdditionalInstructionExpr,
  CanonicalSourceSpan,
  EventTiming,
  ParseOptions,
  TextRange
} from "./types";
import { definitionCanRepresentPrimaryAdministration } from "./instruction-action-terminology";
import { SNOMED_SYSTEM } from "./snomed";
import type { MedicationInstructionActionDefinition } from "./types";
import { argumentFromConceptDefinition, getMedicationInstructionConcept, localizedInstructionConceptText,
  normalizeConceptSurface, resolveMedicationInstructionConcept } from "./instruction-concept-terminology";

export function frameActionDefinition(
  frame: AdviceFrame,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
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

export function sameArgumentQuantity(left: AdviceArgument, right: AdviceArgument): boolean {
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
  const frameRelationOwner = statedFrameRelationOwner(frame);
  for (const arg of frame.args) {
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
    // A governed substance or material is the location of the action, not
    // the product being administered, even when that product is implicit.
    else if ((arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
        relationHasSemanticClass(arg.relation, "locative")) {
      if (relationTargetArg) (additionalAccompaniments ??= []).push(arg);
      else relationTargetArg = arg;
    } else if (arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Object ||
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
  const sameAuthoredOccurrence = selectedActionOrigin(selected) === selectedActionOrigin(actual) ||
    selected.authoredOccurrenceId !== undefined &&
      selected.authoredOccurrenceId === actual.authoredOccurrenceId;
  const sameOccurrence = sameAuthoredOccurrence ||
    selected.span.start === actual.span.start && selected.span.end === actual.span.end;
  const timeExtension = !sameOccurrence && sourceBackedTimeExtension(selected, actual);
  if (!sameOccurrence && !timeExtension) return false;
  let samePredicate = selected.predicate.lemma === actual.predicate.lemma;
  if (!samePredicate) {
    const code = resolveMedicationInstructionAction(selected.predicate.lemma)?.code;
    samePredicate = code !== undefined && code === resolveMedicationInstructionAction(actual.predicate.lemma)?.code;
  }
  // A selected adjunct records a subset of one authored action. Its exact
  // argument spans identify those daughters even when another daughter has the
  // same role. Per-argument relations supersede the compatibility frame summary.
  let actualFacts = actual;
  if (sameAuthoredOccurrence && selected.args.every(argument => argument.span)) {
    const args: AdviceArgument[] = [];
    for (const expected of selected.args) {
      const candidate = actual.args.find(argument => argument.role === expected.role && argument.span &&
        argument.span.start === expected.span!.start && argument.span.end === expected.span!.end &&
        argument.relation === expected.relation);
      if (!candidate) return false;
      args.push(candidate);
    }
    actualFacts = { ...actual, args };
  }
  const selectedRelationArgument = sameAuthoredOccurrence && selected.args.find(argument =>
    argument.relation !== undefined && argument.relation === selected.relation &&
    (selected.sourceRelationCoding === undefined ||
      equalStructuredValues(selected.sourceRelationCoding, argument.sourceRelationCoding)));
  const selectedFacts = selectedRelationArgument
    ? { ...selected, relation: undefined, sourceRelationCoding: undefined } : selected;
  if (!samePredicate || selected.modality !== actual.modality ||
      !preservesAdviceFrameFacts(selectedFacts, actualFacts)) return false;
  return correspondingAdviceArguments(selected.args, actualFacts.args, (expected, candidate) => {
    const extendedTime = timeExtension && expected === selected.args.find(arg => arg.role === AdviceArgumentRole.Time) &&
      candidate === actual.args.find(arg => arg.role === AdviceArgumentRole.Time);
    if (!extendedTime && (expected.normalized ?? expected.text) !== (candidate.normalized ?? candidate.text)) return false;
    if (!extendedTime && expected.span !== undefined &&
        !equalStructuredValues(expected.span, candidate.span)) return false;
    return true;
  }, false);
}

/** Locate an authored fragment; this is correspondence, not action identity. */
export function instructionSourceRange(graph: Pick<CanonicalInstructionGraph, "sourceText"|"sourceOffset">, text: string | undefined,
  source = graphSource(graph,true)): TextRange | undefined {
  if (!text?.trim()) return undefined;
  const phrase = text.trim().toLocaleLowerCase("en");
  const start = source.indexOf(phrase);
  return start < 0 || source.indexOf(phrase, start + 1) !== -1
    ? undefined : { start, end: start + phrase.length };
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
    graphBlank(graph,span.end, firstPostAction.span.start)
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

export function siteArgumentCoveredByClause(arg: AdviceArgument, clause: CanonicalSigClause): boolean {
  if (arg.role !== AdviceArgumentRole.Site || !clause.site) return false;
  if (codingEquivalent(arg.coding, clause.site.coding)) return true;
  const left = normalizeActionSurface(arg.normalized ?? arg.text);
  const right = normalizeActionSurface(clause.site.text ?? "");
  return Boolean(left && right && left === right);
}

/** A selected compound Method names both the action and its product.
 * Only its exact unqualified Object is covered by that translation. */
export function translatedProductMethod(
  frame: AdviceFrame, object: AdviceArgument, method: CanonicalSigClause["method"], locale: string
): string | undefined {
  if (!method?._text || !method.text || object.role !== AdviceArgumentRole.Object ||
      object.relation || object.quantity || object.conceptId || object.coding || object.codings?.length ||
      object.components?.length || object.i18n || frame.polarity === AdvicePolarity.Negate) return;
  const product = PRODUCT_METHOD_REALIZATIONS[frame.predicate.lemma]?.[normalizeActionSurface(object.text)];
  if (product?.en !== method.text || hasRegisteredInstructionActionWording(locale, false)) return;
  return getPrimitiveTranslation(method._text, locale);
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
  sourceFrame: Pick<AdviceFrame, "sourceText" | "span">, start: number, end: number, covered: readonly TextRange[]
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
      arg.components?.length || arg.i18n || arg.sourceExtensions?.length || arg.sourceRelationCoding) return false;
  const reason = arg.relation === AdviceRelation.For && clause.prn?.enabled &&
    clause.prn.reason?.text === arg.text;
  if (arg.relation && !reason && !relationHasSemanticClass(arg.relation, "locative")) return false;
  const { start, end } = arg.span;
  if (frame.sourceText.slice(start - frame.span.start, end - frame.span.start) !== arg.text) return false;
  const covered: TextRange[] = [];
  let governorCovered = arg.relation === undefined;
  const add = (span: CanonicalSourceSpan): boolean => {
    if (span.end <= start || end <= span.start ||
        span.start < frame.span.start || span.end > frame.span.end ||
        frame.sourceText.slice(span.start - frame.span.start, span.end - frame.span.start) !== span.text) return false;
    covered.push(span);
    return true;
  };
  // A broad Object before an Activity may include the already bound
  // Amount and Route. Only the selected dose on this same Action can
  // cover its measured span. An unowned qualifier keeps the nominal.
  for (const amount of frame.args) {
    if (amount.role === AdviceArgumentRole.Amount && amount.span &&
        quantityCoveredByDose(amount, clause.dose)) add({ ...amount.span, text: amount.text });
  }
  for (const evidence of clause.evidence) {
    const siteOwner = clause.site && evidence.lexicalCategory === "site";
    const routeOwner = clause.route && evidence.lexicalCategory === "route";
    if (!siteOwner && !routeOwner && evidence.lexicalCategory !== "connector") continue;
    for (const span of evidence.spans) {
      if (add(span) && siteOwner && span.start < start && start < span.end) governorCovered = true;
    }
  }
  for (const evidence of clause.schedule?.evidence ?? [])
    for (const span of evidence.spans) add(span);
  if (clause.prn?.enabled) for (const evidence of clause.prn.evidence ?? [])
    for (const span of evidence.spans) {
      if (add(span) && reason && span.start < start && end === span.end) governorCovered = true;
    }
  return governorCovered && covered.length > 0 && sourceRangeCoveredByOwners(frame, start, end, covered);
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
  if (arg.role !== AdviceArgumentRole.Time) return undefined;
  if (arg.normalized && KNOWN_EVENT_TIMINGS.has(arg.normalized)) return arg.normalized as EventTiming;
  // The selected concept, or its registered coding, owns the code. Wording is never re-read.
  if (arg.conceptId) return getMedicationInstructionConcept(arg.conceptId)?.eventTiming;
  const { system, code } = arg.coding ?? {};
  return system && code ? getMedicationInstructionConcept(code, system)?.eventTiming : undefined;
}

/** A legacy structured event explicitly owned by the current primary can
 * have a stock display label instead of a code. Match that entire label
 * only for replacing its obsolete presentation; do not assign timing. */
function oldOwnedEventDisplay(arg: AdviceArgument): EventTiming | undefined {
  if (arg.role !== AdviceArgumentRole.Time || !arg.normalized || arg.conceptId || arg.coding ||
      arg.codings?.length || arg.authoredPhrase || arg.quantity || arg.relationAlternatives?.length ||
      arg.sourceExtensions?.length || arg.sourceId) return undefined;
  const label = normalizeConceptSurface(arg.normalized);
  if (normalizeConceptSurface(arg.text) !== label) return undefined;
  const event = EVENT_TIMING_TOKENS[label];
  if (event === undefined) return undefined;
  const sourceLocale = inferMedicationLocale(arg.text) ?? "en";
  const source = registeredTimeArgument(event, sourceLocale);
  if (!source || normalizeConceptSurface(source) !== label) return undefined;
  for (const locale of Object.keys(arg.i18n ?? {})) {
    const stock = registeredTimeArgument(event, locale);
    if (!stock || normalizeConceptSurface(arg.i18n![locale]) !== normalizeConceptSurface(stock)) return undefined;
  }
  return event;
}

function eventSpecifiesRelation(timing: EventTiming, relation: AdviceRelation | undefined): boolean {
  return timingEventHasDirectionalRelation(timing) &&
    relation === (signedTimingEventOffset(timing, 1) < 0 ? AdviceRelation.Before : AdviceRelation.After);
}

function relatedArgumentEventTiming(
  frame: AdviceFrame, arg: AdviceArgument, timing: EventTiming
): EventTiming | undefined {
  const relation = arg.relation ?? inheritedFrameTimeRelation(frame);
  const relationMapping = relation
    ? MEAL_TIMING_BY_RELATION.get(relation as "before" | "after" | "with")
    : undefined;
  // The schedule can supply an unqualified event and its direction.
  // Keep a measured complement with its own action and wording provider.
  if (!arg.quantity && !arg.authoredPhrase && !arg.i18n &&
      eventSpecifiesRelation(timing, relation)) return timing;
  return relationMapping ? relationMapping.get(timing)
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
  const related = relatedArgumentEventTiming(frame, arg, timing);
  return related !== undefined && clause.schedule.when.indexOf(related) >= 0;
}

const KNOWN_EVENT_TIMINGS = new Set<string>(objectValues(EventTiming));

/** A repeated site refinement can close its exact Manner daughter through the
 * selected administration row. A dose-owning primary keeps its manner in the
 * graph for inline realization. Exact source ownership still closes the slot. */
function mannerCoveredBySelectedInstruction(
  argument: AdviceArgument, frame: AdviceFrame, clause: CanonicalSigClause
): boolean {
  if (argument.role !== AdviceArgumentRole.Manner ||
      frame.args.some(candidate => candidate.role === AdviceArgumentRole.Amount && candidate.quantity) ||
      !frame.args.some(candidate => siteArgumentCoveredByClause(candidate, clause))) return false;
  return Boolean(clause.additionalInstructions?.some(instruction =>
    instruction.attachment === "administration" && instruction.frames?.some(selected => {
      const sameOccurrence = selectedActionOrigin(selected) === selectedActionOrigin(frame) ||
        selected.authoredOccurrenceId !== undefined &&
        selected.authoredOccurrenceId === frame.authoredOccurrenceId;
      return sameOccurrence && selected.args.some(candidate => sameAdviceArgumentMeaning(argument, candidate));
    })));
}

/** A selected spatial Site may already contain its complete current target,
 * operator and wording. Keep that daughter on the verb, not after the regimen.
 * Any independent nominal, target count, restriction or edited wording remains
 * the canonical Site renderer's responsibility. */
function graphOwnsSpatialSite(clause: CanonicalSigClause): AdviceArgument | undefined {
  const site = clause.site, spatial = site?.spatialRelation;
  const graph = clause.instructionGraph, owner = graph?.primaryOwnership?.administrationActionIndex;
  // A selected dose is the primary patient; its spatial Site is an
  // administration adjunct, not the verb's sole direct object.
  if (!spatial || owner === undefined || clause.dose || graph?.primaryOwnership?.dose ||
      spatial.targetConcept || site.restrictions?.length ||
      site.administrationTargetCount !== undefined || site.coding &&
        !equalStructuredValues(site.coding, buildBodySiteTopographicalModifierCoding(spatial, site.text ?? ""))) return;
  const action = graph!.actions[owner];
  let target: AdviceArgument | undefined;
  for (const arg of action?.args ?? []) {
    if (arg.role !== AdviceArgumentRole.Site) {
      if (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme ||
          arg.role === AdviceArgumentRole.Amount) return;
      continue;
    }
    if (target || arg.relation || arg.components?.length !== 2 || arg.coding) return;
    const [head, operator] = arg.components;
    if (head.role !== "head" || operator.role !== "qualifier" ||
        head.text !== spatial.targetText || operator.text !== spatial.relationText ||
        !equalStructuredValues(head.coding, spatial.targetCoding) ||
        !equalStructuredValues(operator.coding, spatial.relationCoding)) return;
    for (const locale in site.i18n) if (arg.i18n?.[locale] !== site.i18n[locale]) return;
    if (site.text !== arg.text && site.text !== arg.normalized) {
      let complete = false;
      for (const locale in arg.i18n) if (site.text === arg.i18n[locale]) { complete = true; break; }
      if (!complete) return;
    }
    target = arg;
  }
  return target;
}

/** Counted or qualified sites use the canonical site's complete dose scope. */
export function canonicalSiteOwnsPrimaryPhrase(clause: CanonicalSigClause): boolean {
  const site = clause.site;
  if (site?.spatialRelation) return !graphOwnsSpatialSite(clause);
  if (site?.restrictions?.length) return true;
  if (site?.administrationTargetCount === undefined || site.administrationTargetCount <= 1) return false;
  // An undosed procedure can address an intrinsically bilateral direct
  // object. Its own Coding already expresses the complete target count.
  if (!clause.dose && site.administrationTargetCount === bodySiteCodingTargetCount(site.coding)) {
    const graph = clause.instructionGraph;
    const primary = graph?.primaryOwnership?.administrationActionIndex;
    const frame = primary !== undefined ? graph!.actions[primary] : undefined;
    const direct = frame?.args[0];
    if (frame?.predicate.semanticClass === "apply" && direct?.role === AdviceArgumentRole.Site &&
        !direct.relation && codingEquivalent(direct.coding, site.coding) &&
        frame.args[1]?.role === AdviceArgumentRole.Manner && !frame.args.some(arg => arg.quantity)) return false;
  }
  return true;
}

/** The canonical course owns only the complete matching duration quantity. */
function courseOwnsDuration(arg: AdviceArgument, schedule: NonNullable<CanonicalSigClause["schedule"]>): boolean {
  const quantity = arg.role === AdviceArgumentRole.Duration ? arg.quantity : undefined;
  return Boolean(quantity?.unit !== undefined &&
    (quantity.range?.low ?? quantity.value) === schedule.duration &&
    quantity.range?.high === schedule.durationMax &&
    quantity.unit === schedule.durationUnit &&
    (!schedule.durationMaxUnit || schedule.durationMaxUnit === quantity.unit) &&
    quantity.comparator === schedule.durationComparator && schedule.durationMaxComparator === undefined);
}

/** Activity and coded Event schedules can own only the same complete
 * elapsed offset. Non-equivalent units, bounds and comparisons stay authored. */
function offsetCoversDuration(
  timing: Pick<CanonicalActivityTimingExpr, "offset" | "offsetMin" | "offsetMax">,
  duration: AdviceArgument | undefined
): boolean {
  if (!duration) return timing.offset === undefined && timing.offsetMin === undefined && timing.offsetMax === undefined;
  if (duration.authoredPhrase || duration.relationAlternatives?.length) return false;
  const converted = measuredArgumentOffset(duration.quantity);
  return converted !== undefined && timing.offset === converted.offset &&
    timing.offsetMin === converted.offsetMin && timing.offsetMax === converted.offsetMax;
}

function measuredArgumentOffset(quantity: AdviceArgument["quantity"]):
  Pick<CanonicalScheduleExpr,"offset"|"offsetMin"|"offsetMax"> | undefined {
  if (!quantity?.unit) return undefined;
  const minutes = (value: number | undefined): number | undefined => value === undefined ||
    !Number.isFinite(value) || value < 0 ? undefined
    : elapsedDurationInUnit(value, quantity.unit as FhirPeriodUnit, FhirPeriodUnit.Minute);
  let exact: number | undefined, minimum: number | undefined, maximum: number | undefined;
  if (quantity.range) {
    if (quantity.comparator || quantity.value !== undefined && quantity.value !== quantity.range.low) return undefined;
    minimum = minutes(quantity.range.low); maximum = minutes(quantity.range.high);
    if (minimum === undefined || maximum === undefined || maximum < minimum) return undefined;
  } else {
    const value = minutes(quantity.value);
    if (value === undefined) return undefined;
    if (quantity.comparator === undefined) exact = value;
    else if (quantity.comparator === ">=") minimum = value;
    else if (quantity.comparator === "<=") maximum = value;
    else return undefined;
  }
  return {offset:exact,offsetMin:minimum,offsetMax:maximum};
}

/** Wire Timing.repeat carries one offset for all anchors. A selected Action
 * can instead retain a measured offset per Event. Render those exact pairs
 * through the ordinary locale timing provider, once, only while the live
 * schedule still has those same anchors and no replacement uniform offset. */
export function selectedEventDisplacements(action:AdviceFrame,schedule:CanonicalScheduleExpr){
  const events=schedule.when;
  if(!events||events.length<2||schedule.offset!==undefined||schedule.offsetMin!==undefined||schedule.offsetMax!==undefined)return;
  const selected=new Set<AdviceArgument>(),positions:CanonicalScheduleExpr[]=[];
  for(const arg of action.args){
    if(arg.role!==AdviceArgumentRole.Time)continue;
    const event=argumentEventTiming(arg),offset=measuredArgumentOffset(arg.quantity);
    if(!event||!offset||arg.relationAlternatives?.length||arg.i18n||arg.sourceExtensions?.length)return;
    const when=relatedArgumentEventTiming(action,arg,event);
    if(!when||events[positions.length]!==when)return;
    positions.push({when:[when],...offset});selected.add(arg);
  }
  if(positions.length!==events.length)return;
  return {selected,positions};
}
/** Display-only selected projections of one canonically identified administration.
 * These are its current individual recurrences, not a reparsed source or new
 * medication graph. Unknown groups keep their ordinary separate display. */
const positionedDisplay = Symbol("selected-event-position-display");
type PositionedDisplay = CanonicalSigClause & {[positionedDisplay]?: CanonicalScheduleExpr[]};
export function positionedAdministrationDisplay(clause:CanonicalSigClause,positions:CanonicalScheduleExpr[]):CanonicalSigClause{
  return Object.assign({},clause,{[positionedDisplay]:positions});
}
export function individualEventPositionView(clause:CanonicalSigClause,schedule:CanonicalScheduleExpr):
  {clause:CanonicalSigClause;positions:CanonicalScheduleExpr[]}|undefined {
  const positioned=(clause as PositionedDisplay)[positionedDisplay];
  if(positioned)return {clause,positions:positioned};
  const graph=clause.instructionGraph,index=graph?.primaryOwnership?.administrationActionIndex;
  if(!graph||index===undefined||!graph.actions[index])return;
  const action=graph.actions[index],displacements=selectedEventDisplacements(action,schedule);
  if(!displacements)return;
  const {selected,positions}=displacements;
  const actions=graph.actions.slice();
  actions[index]={...action,args:action.args.filter(a=>!selected.has(a))};
  return {positions,clause:{...clause,instructionGraph:{...graph,actions}}};
}

/** Match only the arguments fully represented by a current Activity timing. */
function canonicalActivityArgumentCoverage(
  frame: AdviceFrame, clause: CanonicalSigClause, nativeActivityOffsetWording: boolean, hasCourseDuration: boolean,
  retainedCoverage?: { activityTimings?: CanonicalActivityTimingExpr[] }
): Set<AdviceArgument> | undefined {
  const schedule = clause.schedule!;
  let activityDuration: AdviceArgument | undefined;
  let activityCount = 0, activityDurationCount = 0;
  for (const arg of frame.args) {
    if (arg.role === AdviceArgumentRole.Activity) activityCount++;
    if (arg.role === AdviceArgumentRole.Duration && !(hasCourseDuration && courseOwnsDuration(arg, schedule!))) {
      activityDuration ??= arg;
      activityDurationCount++;
    }
  }
  // Multiple possible owners do not prove an Activity/Duration pair. Wording
  // providers retain their complete original arguments and invocation order.
  const ownsActivityOffset = activityCount === 1 && activityDurationCount === 1;
  // Resolve the selected Activity/Duration pair before rendering either
  // argument, so their authored order cannot decide which copy survives.
  let coveredActivityArguments: Set<AdviceArgument> | undefined;
  for (const arg of frame.args) {
    if (arg.role !== AdviceArgumentRole.Activity || arg.quantity) continue;
    // The original sole literal Activity can be represented without a code.
    // Never elide another argument, independent qualifier, or one side's coding.
    if (!arg.coding?.code && (activityCount !== 1 || arg.conceptId || arg.components?.length ||
        arg.codings?.length || arg.relationAlternatives?.length || arg.authoredPhrase)) continue;
    const relation = arg.relation ?? frame.relation;
    const duration = durationIsActivityOffset(activityDuration, relation) ? activityDuration : undefined;
    if (duration && (!ownsActivityOffset || arg.authoredPhrase || arg.relationAlternatives?.length)) continue;
    for (const timing of schedule!.activityTiming!) {
      const agrees=offsetCoversDuration(timing,duration);
      // A detached edit to this one explicitly linked schedule displacement
      // replaces its historical wording, not another duration on the frame.
      const linked=duration?.activityOffset && ownsActivityOffset && schedule.activityTiming!.length===1;
      if (timing.relation !== relation || !agrees && !linked ||
          !(timing.activity.text.trim() === arg.text.trim() ||
            timing.activity.text.trim() === arg.normalized?.trim() ||
            clause.instructionGraph?.sourceLocale !== undefined &&
              localizedInstructionConceptText(timing.activity, clause.instructionGraph.sourceLocale)?.trim() === arg.text.trim()) ||
          timing.activity.coding?.code !== arg.coding?.code ||
          timing.activity.coding?.system !== arg.coding?.system || timing.activity.coding?.version !== arg.coding?.version ||
          !Object.keys(arg.i18n ?? {}).every(locale =>
            arg.i18n![locale] === localizedInstructionConceptText(timing.activity, locale))) continue;
      if (duration && agrees && !nativeActivityOffsetWording) {
        // A registered formatter receives the complete original arguments.
        // That selected frame owns this exact Activity's display; the
        // canonical formatter must not append the same offset again.
        if (retainedCoverage) (retainedCoverage.activityTimings ??= []).push(timing);
        break;
      }
      (coveredActivityArguments ??= new Set()).add(arg);
      if (duration) coveredActivityArguments.add(duration);
      break;
    }
  }
  return coveredActivityArguments;
}

export function isSelectedTreatmentPurpose(argument:AdviceArgument):boolean{
  return argument.relation===AdviceRelation.For && (argument.role===AdviceArgumentRole.Condition || argument.role===AdviceArgumentRole.Activity || argument.role===AdviceArgumentRole.Object && argument.conceptId==="medication-dose");
}

/** A typed purpose projected separately with the same selected action
 * is already spoken as its governed complement, not as the medication. */
function governedPurposeCovered(arg:AdviceArgument, frame:AdviceFrame, clause:CanonicalSigClause):boolean {
  if(!isSelectedTreatmentPurpose(arg) || frame.polarity || frame.modality)return false;
  return !!clause.additionalInstructions?.some(i=>{
    const selected=i.attachment==="administration" && i.frames?.length===1 && i.frames[0];
    return !!selected && !selected.polarity && !selected.modality && selected.args.length===1 &&
      sameAdviceArgumentMeaning(selected.args[0],arg) && selectedAdviceFrameMatchesGraph(selected,frame);
  });
}

/** Apply the selected primary's live schedule/site in one display-only pass.
 * A source graph clock is independent unless the wire source established
 * structured clock ownership. Source arguments and other actions stay intact. */
export function frameWithCanonicalPrimaryContext(
  frame: AdviceFrame, clause: CanonicalSigClause, nativeActivityOffsetWording = false,
  retainedCoverage?: { activityTimings?: CanonicalActivityTimingExpr[] }
): AdviceFrame {
  const schedule = clause.schedule;
  const hasOffset = schedule?.offset !== undefined || schedule?.offsetMin !== undefined ||
    schedule?.offsetMax !== undefined;
  const reviewText = !hasOffset && schedule?.timingText &&
    dailyEventCountConflict(schedule, schedule.timingCode, schedule.when, schedule.timeOfDay)
    ? schedule.timingText : undefined;
  const hasClocks = Boolean(schedule?.timeOfDay?.length);
  const hasCourseDuration = schedule?.duration !== undefined || schedule?.durationMax !== undefined;
  const hasActivities = Boolean(schedule?.activityTiming?.length);
  const coveredActivityArguments = hasActivities
    ? canonicalActivityArgumentCoverage(frame, clause, nativeActivityOffsetWording, hasCourseDuration, retainedCoverage) : undefined;
  const ownsClocks = clause.sourceHasStructuredClocks === true;
  const dose = nativeActivityOffsetWording && hasClocks ? clause.instructionGraph?.primaryOwnership?.dose : undefined;
  const daypart = dose?.clockDaypartArgumentIndex !== undefined &&
    clause.instructionGraph?.actions[dose.actionIndex] === frame && !hasOffset && !schedule?.when?.length &&
    schedule?.period === 1 && schedule.periodUnit === FhirPeriodUnit.Day && schedule.periodMax === undefined &&
    schedule.frequency === undefined && schedule.frequencyMax === undefined && schedule.timeOfDay?.length === 1 &&
    frame.args.some(arg => scheduledClockForTimeArgument(frame, arg, clause))
      ? frame.args[dose.clockDaypartArgumentIndex] : undefined;
  // A saved false means the graph event was independent. Native clauses
  // without source evidence keep their existing schedule-owned interpretation.
  const ownsEvents = clause.sourceHasStructuredEvents === true ||
    clause.sourceHasStructuredEvents !== false && (hasOffset || Boolean(schedule?.when?.length));
  const site = clause.site;
  const ownsSite = Boolean(site) || clause.sourceHasStructuredSite === true;
  const spatialDaughter = site?.spatialRelation ? graphOwnsSpatialSite(clause) : undefined;
  // Both callers have already selected the source primary. A simultaneous
  // method edit cannot revoke its current schedule/site ownership.
  if (clause.sourceProjectionVerified !== false && !ownsEvents && !ownsClocks && !hasClocks && !hasCourseDuration && !hasActivities && !ownsSite && !frame.args.some(isSelectedTreatmentPurpose)) return frame;
  const canonicalSiteTail = site?.spatialRelation ? !spatialDaughter : canonicalSiteOwnsPrimaryPhrase(clause);
  const args: AdviceArgument[] = [];
  let changed = false, removedFrameTime = false, retainedFrameTime = false, removedFrameRelation = false;
  let frameRelationOwner: AdviceArgument | undefined, removedFrameRelationOwner = false;
  for (const arg of frame.args) {
    // Preserve the first explicitly governed daughter selected by defaultActionArguments.
    if (!frameRelationOwner && arg.relation && arg.relation === frame.relation) frameRelationOwner = arg;
    // Keep the original coded arguments in the saved graph. Native wording
    // renders a selected activity or a complete indication once. Providers
    // still receive the coordinated object when they own the wording.
    if (governedPurposeCovered(arg,frame,clause) || coveredActivityArguments?.has(arg) ||
        nativeActivityOffsetWording && indicationCoveredBySelectedPrn(arg, frame, clause)) {
      changed = true;
      if ((arg.relation ?? frame.relation) === frame.relation) removedFrameRelation = true;
      if (arg === frameRelationOwner) removedFrameRelationOwner = true;
      if (frameRelationNamesTemporalArgument(frame, arg)) removedFrameTime = true;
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
    if (arg.role === AdviceArgumentRole.Time && arg.normalized && !arg.clockAlternatives?.length) {
      // A separate supplied graph event is not owned by the schedule merely
      // because both are recognizable. Native evidence must select this exact
      // occurrence; serialized ownership already carries that proof.
      const ownsEvent = ownsEvents && (clause.sourceHasStructuredEvents === true ||
        arg.span && schedule?.evidence?.some(item => item.scheduleFields?.some(field =>
          field === "when" || field === "offset" || field === "offsetMin" || field === "offsetMax") &&
          item.spans.some(span => span.start <= arg.span!.start && arg.span!.end <= span.end)));
      const event = ownsEvent ? argumentEventTiming(arg) ??
        (clause.sourceHasStructuredEvents === true ? oldOwnedEventDisplay(arg) : undefined) : undefined;
      const relatedEvent = event ? relatedArgumentEventTiming(frame, arg, event) : undefined;
      const currentEvent = relatedEvent !== undefined && (schedule?.when?.indexOf(relatedEvent) ?? -1) >= 0;
      // This review wording already names the exact owned displaced
      // argument. Hide only this display copy, never the saved graph.
      const reviewedEvent = currentEvent && arg.authoredPhrase && arg.quantity &&
        reviewText?.includes(arg.text);
      // A quantified Event and its daily period are realized together by
      // the primary schedule. Only the directly owned, complete translation
      // can be omitted from this display copy. Keep provider wording and
      // independently governed Times on their own Action.
      const scheduledPhrase = currentEvent && relatedEvent === arg.normalized &&
        schedule?.period === 1 && schedule.periodUnit === FhirPeriodUnit.Day &&
        arg.authoredPhrase && !arg.relation && !inheritedFrameTimeRelation(frame) &&
        !arg.quantity && !arg.sourceId && !arg.sourceExtensions?.length &&
        arg.i18n && equalStructuredValues(arg.i18n, recurringEventLabels(arg.normalized));
      // A newly added structured clock does not take ownership of an
      // independent graph time. Identical clocks need only one display.
      const directClock = selectedDirectClock(frame, arg);
      const mirrorsClock = directClock && hasClocks && schedule!.timeOfDay!.some(time =>
        normalizedClockValue(time) === directClock);
      // A positively owned schedule renders its current event list. A split
      // administration excludes sibling points; a matching singleton keeps its
      // authored wording. Unmapped relations and independent Times remain.
      // A prepared-use Immediate selected as local is absent from the standing
      // event list. Its action argument remains visible beside that schedule.
      if (arg === daypart && arg.authoredPhrase && !arg.relation && !arg.quantity ||
          directClock && (ownsClocks || mirrorsClock) || relatedEvent !== undefined &&
          schedule?.when?.length && (currentEvent
            ? reviewedEvent || scheduledPhrase || (hasOffset || schedule.when.length > 1) &&
              (!arg.quantity || offsetCoversDuration(schedule, arg))
            : relatedEvent !== EventTiming.Immediate)) {
        changed = true;
        if (frameRelationNamesTemporalArgument(frame, arg)) removedFrameTime = true;
        continue;
      }
      if (frameRelationNamesTemporalArgument(frame, arg)) retainedFrameTime = true;
    }
    if (arg === spatialDaughter) {
      args.push(arg);
      continue;
    }
    // The graph's plain Site argument cannot express live spatial relations
    // or restrictions. The canonical site phrase owns this primary display;
    // other actions and the saved graph keep their authored sites.
    if (arg.role === AdviceArgumentRole.Site &&
        (canonicalSiteTail || !site && clause.sourceHasStructuredSite === true)) {
      changed = true;
      continue;
    }
    // A matching Destination supplies the current primary Site wording too.
    // Its lexical text/code stay owned by the saved graph; only live locale
    // translations are overlaid for this display.
    const currentDestination = arg.role === AdviceArgumentRole.Destination && site?.text &&
      !canonicalSiteTail &&
      normalizeActionSurface(arg.normalized ?? arg.text) === normalizeActionSurface(site.text);
    if ((arg.role === AdviceArgumentRole.Site || currentDestination) && site) {
      const text = site.text ?? site.coding?.display ?? site.coding?.code ?? "";
      const currentTranslations = site.i18n ?? site.coding?.i18n;
      // A selected object can include a determiner outside the coded Site.
      // Keep its lexical wording when both the head and the coding agree.
      const sameHead = arg.text === site.text || !!site.coding?.code && !!site.text && arg.normalized === site.text;
      if (arg.role === AdviceArgumentRole.Site && (!sameHead ||
          arg.coding?.code !== site.coding?.code || arg.coding?.system !== site.coding?.system)) {
        changed = true;
        args.push({ ...arg, text, normalized: text, conceptId: undefined,
          coding: site.coding, codings: site.coding ? [site.coding] : undefined,
          i18n: currentTranslations });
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
  const relation = removedFrameRelationOwner || removedFrameRelation && !frameRelationOwner ||
    removedFrameTime && !retainedFrameTime && relationHasSemanticClass(frame.relation, "locative")
      ? undefined : frame.relation;
  return { ...frame, relation, sourceText: "", args: changed ? args : frame.args };
}

function normalizedClockValue(time: string): string {
  return time.length === 5 ? time + ":00" : time.replace(/\.0+$/u, "");
}

export { isClockTimeArgument } from "./action-complements";

/** A terminal clock limit is advisory without a selected calendar.
 * Keep its direction distinct from the direct administration point. */
export function terminalDirectionalClock(frame: AdviceFrame, arg: AdviceArgument): boolean {
  return (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After) &&
    isClockTimeArgument(arg) && !arg.quantity && !arg.clockAlternatives?.length && arg.span?.end === frame.span.end;
}

export function selectedDirectClock(frame: AdviceFrame, arg: AdviceArgument): string | undefined {
  if (!isClockTimeArgument(arg)) return undefined;
  const relation = arg.relation ?? inheritedFrameTimeRelation(frame);
  return !relation || relationHasGrammarFeature(relation, "directTimeRealization")
    ? normalizedClockValue(arg.normalized) : undefined;
}

/** A selected direct Time can cover only the identical canonical clock. */
export function scheduledClockForTimeArgument(
  frame: AdviceFrame, arg: AdviceArgument, clause: CanonicalSigClause
): string | undefined {
  // The standing point does not cover additional limits on this display copy.
  if (arg.clockAlternatives?.length) return undefined;
  const clock = selectedDirectClock(frame, arg);
  if (clock === undefined) return undefined;
  for (const time of clause.schedule?.timeOfDay ?? [])
    if (normalizedClockValue(time) === clock) return time;
  return undefined;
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
  const schedule = clause.schedule;
  if (arg.role !== AdviceArgumentRole.Time || schedule?.when?.length !== 1) return false;
  const hasOffset = schedule.offset !== undefined || schedule.offsetMin !== undefined ||
    schedule.offsetMax !== undefined;
  const point = schedule.when[0];
  // A rendered, measured Time can also supply a bare scheduled event.
  // Shared direction alone cannot cover a different elapsed offset.
  if (arg.normalized === point && eventSpecifiesRelation(point, arg.relation ?? inheritedFrameTimeRelation(frame)))
    return !arg.authoredPhrase && !arg.relationAlternatives?.length &&
      (!hasOffset || Boolean(arg.quantity && offsetCoversDuration(schedule, arg)));
  if (hasOffset) return false;
  if (timeArgumentCoveredBySchedule(frame, arg, clause)) return true;
  if (arg.normalized && KNOWN_EVENT_TIMINGS.has(arg.normalized)) return false;
  const timing = argumentEventTiming(arg);
  if (timing !== undefined) {
    // A rendered coded position can already include the same direction
    // and event as the schedule even if its authored wording is localized.
    // This is display coverage only, not permission to replace its wording
    // or to absorb a measured or differently governed temporal argument.
    if (timing === point && !arg.quantity && !arg.authoredPhrase && !arg.relationAlternatives?.length &&
        eventSpecifiesRelation(timing, arg.relation ?? inheritedFrameTimeRelation(frame))) return true;
    return timeArgumentCoveredBySchedule(frame, arg, clause, timing);
  }
  // Imported labels without a selected concept can duplicate the rendered
  // event. Compare the entire declared label for display only. Do not infer
  // a clinical Time from raw wording or suppress an independent qualifier.
  if (arg.span || arg.conceptId || arg.coding || arg.codings?.length || arg.authoredPhrase ||
      arg.quantity || arg.i18n || arg.relationAlternatives?.length || !arg.normalized ||
      normalizeConceptSurface(arg.text) !== normalizeConceptSurface(arg.normalized)) return false;
  const label = resolveMedicationInstructionConcept(arg.normalized);
  return label?.role === AdviceArgumentRole.Time && label.eventTiming !== undefined &&
    timeArgumentCoveredBySchedule(frame, arg, clause, label.eventTiming);
}

/** A primary administration and its indication can select the same
 * occurrence. Scope this proof to the positive selected frame only. */
function selectedPrnArgument(
  argument: AdviceArgument, sourceFrame: AdviceFrame, clause: CanonicalSigClause
): boolean {
  const span = argument.span;
  if (!span || !clause.prn?.enabled || sourceFrame.args.indexOf(argument) < 0 ||
      sourceFrame.polarity === AdvicePolarity.Negate || sourceFrame.modality !== undefined ||
      sourceFrame.force !== AdviceForce.Instruction && sourceFrame.force !== AdviceForce.Sequence) return false;
  const graph = clause.instructionGraph;
  const primary = graph?.primaryOwnership?.administrationActionIndex;
  const head = graph?.primaryAdministrationSpan;
  if (primary === undefined || graph!.actions[primary] !== sourceFrame || !head ||
      sourceFrame.span.start > head.start || head.end > sourceFrame.span.end ||
      sourceFrame.span.start > span.start || span.end > sourceFrame.span.end) return false;
  return true;
}

/** A coordinated For object carries coded heads in the graph. Only the
 * display copy may omit it when the complete indication is already rendered
 * by PRN. Keep other arguments, including independent qualifications. */
function indicationCoveredBySelectedPrn(
  argument: AdviceArgument, frame: AdviceFrame, clause: CanonicalSigClause
): boolean {
  if (argument.role !== AdviceArgumentRole.Object || argument.relation !== AdviceRelation.For ||
      argument.quantity || argument.conceptId || argument.coding || argument.codings?.length ||
      argument.sourceExtensions?.length || argument.relationAlternatives?.length || argument.authoredPhrase ||
      !argument.components?.length || !clause.prn?.reasons?.length ||
      !selectedPrnArgument(argument, frame, clause)) return false;
  const parts = argument.components, reasons = clause.prn.reasons;
  // A list of three alternatives may have a comma in the canonical label
  // where the selected nominal repeats the disjunction. In that case
  // require every head and its coding in order, with no other qualifiers.
  const exact = argument.text === clause.prn.reason?.text;
  if (!exact && parts.length !== reasons.length * 2 - 1) return false;
  if (parts.length < 3 || parts.length % 2 === 0) return false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i % 2) {
      if (part.role !== "qualifier" || part.coding) return false;
      if (!exact && coordinationConnectorKind(part.text) !== "disjunction") return false;
    } else {
      if (part.role !== "head" || !part.coding?.code) return false;
      if (!exact) {
        const reason = reasons[i / 2];
        if (reason.text !== part.text || reason.coding?.code !== part.coding.code ||
            reason.coding.system !== part.coding.system || reason.coding.version !== part.coding.version) return false;
      }
    }
  }
  // Parsed evidence distinguishes two separately authored identical phrases.
  // Fresh wire input retains the complete indicated text and primary binding.
  const evidence = clause.prn.evidence;
  if (!evidence?.length) return true;
  for (const entry of evidence) for (const span of entry.spans)
    if (span.start < argument.span!.start && span.end === argument.span!.end) return true;
  return false;
}

/** The selected PRN occurrence already realizes its registered Needed condition.
 * Other argument facts and independently authored conditions keep their wording. */
function conditionCoveredBySelectedPrn(
  argument: AdviceArgument, sourceFrame: AdviceFrame, clause: CanonicalSigClause
): boolean {
  if (argument.role !== AdviceArgumentRole.Condition || argument.conceptId !== "needed" ||
      sourceFrame.relation !== undefined || !selectedPrnArgument(argument, sourceFrame, clause)) return false;
  // Independent wire inputs retain this primary relationship and current PRN
  // fact without parser evidence. The complete registered argument owns coverage.
  const definition = getMedicationInstructionConcept(argument.conceptId);
  return Boolean(definition && preservesAdviceArgumentFacts(argument,
    argumentFromConceptDefinition(definition, argument.text)));
}

export function primaryActionCoveredByCanonicalClause(
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  selectedOwner: AdviceFrame | null | undefined,
  sourceFrame: AdviceFrame = frame,
  selectedClockArguments?: readonly AdviceArgument[]
): boolean {
  // Coverage requires the selected action; graph order cannot supply one.
  if (!selectedOwner || sourceFrame !== selectedOwner) return false;
  const graph = clause.instructionGraph, index = graph?.primaryOwnership?.administrationActionIndex;
  // The source Method and Amount belong to the antecedent. Only
  // the explicitly bound repeat is rendered with that inherited dose.
  if (sourceFrame.predicate.semanticClass === "repeat" && index !== undefined &&
      graph?.actions[index] === sourceFrame && sourceFrame.force === AdviceForce.Sequence &&
      !sourceFrame.modality && sourceFrame.polarity !== AdvicePolarity.Negate &&
      (sourceFrame.predicate.realizer === "relation-duration" || sourceFrame.predicate.realizer === "default") &&
      !sourceFrame.predicate.realizerConfig &&
      !sourceFrame.predicate.semanticComponents?.length && graph.primaryAdministrationSpan &&
      graph.primaryAdministrationSpan.end <= sourceFrame.span.start &&
      clause.method && clause.dose && clause.site && clause.schedule?.period) {
    const target = sourceFrame.args[0];
    if (!target) return !sourceFrame.relation;
    return sourceFrame.args.length === 1 && target.role === AdviceArgumentRole.Site &&
      !target.quantity && !target.components?.length && !target.relationAlternatives?.length &&
      (!target.relation || !!selectedActionSiteRelation(sourceFrame, target)) &&
      (!sourceFrame.relation || sourceFrame.relation === target.relation) &&
      codingEquivalent(target.coding, clause.site.coding);
  }
  if (!actionMatchesCanonicalMethod(frame, clause)) return false;
  // A display copy may omit a Time or Activity already owned by the
  // schedule. Its selected source still owns the Site/temporal valence:
  // the generic site tail cannot replace that direct object or place a
  // preparation before the action's own site and cadence.
  const realizer = frame.predicate.realizer ?? instructionActionDefinitionForRealization(frame)?.realizer;
  if (frame.args.some(arg => arg.role === AdviceArgumentRole.Site) &&
      (realizer === "site-relation" && sourceFrame.args.some(arg => frameRelationNamesTemporalArgument(sourceFrame, arg)) ||
       sourceFrame.args.some(arg => arg.role === AdviceArgumentRole.Activity && !arg.quantity &&
         (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After)))) return false;
  // A result-capable action keeps its selected Manner in the action phrase.
  // A separate coded style row does not realize that complete valence in every locale.
  if (realizer === "result" && frame.args.some(arg => arg.role === AdviceArgumentRole.Manner)) return false;
  return frame.args.every((arg) =>
    (arg.role === AdviceArgumentRole.Site && siteArgumentCoveredByClause(arg, clause)) ||
    (arg.role === AdviceArgumentRole.Amount && quantityCoveredByDose(arg, clause.dose)) ||
    (timeArgumentCoveredBySchedule(frame, arg, clause) &&
      (arg.quantity ? offsetCoversDuration(clause.schedule!, arg) :
        !qualifiedConditionTime(arg, clause.instructionGraph?.sourceLocale ?? "en",
          clause.instructionGraph?.sourceLocale ?? "en"))) ||
    (selectedClockArguments?.indexOf(arg) ?? -1) >= 0 ||
    mannerCoveredBySelectedInstruction(arg, sourceFrame, clause) ||
    conditionCoveredBySelectedPrn(arg, sourceFrame, clause) ||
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

/** Locate an existing Amount label within its source nominal. */
function sourceAmountLabelOffset(text: string, label: string): number {
  const at = label ? text.toLowerCase().indexOf(label.toLowerCase()) : -1;
  return at >= 0 &&
    (at === 0 || !LETTER_OR_NUMBER.test(text[at - 1]) || shouldJoinAdjacentSourceTokens(text.slice(0, at), label)) &&
    (at + label.length === text.length || !LETTER_OR_NUMBER.test(text[at + label.length]) || shouldJoinAdjacentSourceTokens(label, text.slice(at + label.length))) ? at : -1;
}

/** Remove only the selected Amount occurrence from its containing nominal. */
export function argumentWithoutSourceAmount(arg: AdviceArgument, sourceAmount: AdviceArgument): AdviceArgument | undefined {
  if (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) {
    const text = arg.text ?? "";
    const labelOffset = sourceAmountLabelOffset(text, sourceAmount.text ?? "");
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

const EMPTY_PRIMARY_OWNERSHIP: PrimaryInstructionOwnership = {};

/** A saved source can identify an unresolved primary Time without binding
 * that graph Action to the current administration. This marks review wording
 * only. An explicitly independent binding and every other source Action
 * retain their original meaning and amount.
 */
export function retainedPrimaryTimeRequiresReview(
  frame: AdviceFrame, clause: CanonicalSigClause, options?: ParseOptions
): boolean {
  const graph = clause.instructionGraph;
  if (!graph || graph.primaryOwnership !== undefined ||
      !clause.sourceHasStructuredClocks && !clause.sourceHasStructuredEvents ||
      !definitionCanRepresentPrimaryAdministration(frameActionDefinition(frame, options)) ||
      frame.polarity === AdvicePolarity.Negate || frame.modality) return false;
  const primary = graph.primaryAdministrationSpan;
  if (!primary || frame.span.start > primary.start || primary.end > frame.span.end) return false;
  // Source position is sufficient to warn about an unresolved old
  // instruction. It cannot supply a missing clinical owner or edit it.
  for (const arg of frame.args) {
    if (arg.role !== AdviceArgumentRole.Time || arg.quantity || arg.clockAlternatives?.length) continue;
    const clock = clause.sourceHasStructuredClocks && selectedDirectClock(frame, arg);
    if (clock && !clause.schedule?.timeOfDay?.some(value => normalizedClockValue(value) === clock)) return true;
    const timing = clause.sourceHasStructuredEvents && argumentEventTiming(arg);
    const related = timing && relatedArgumentEventTiming(frame, arg, timing);
    if (related && (clause.schedule?.when?.indexOf(related) ?? -1) < 0) return true;
  }
  return false;
}

/** Read the selected/imported binding without inferring ownership from text or quantities. */
export function primaryInstructionOwnership(
  graph: CanonicalInstructionGraph
): PrimaryInstructionOwnership {
  return graph.primaryOwnership ?? EMPTY_PRIMARY_OWNERSHIP;
}

export interface PrimaryDoseAmountOwner {
  action: AdviceFrame;
  argument: AdviceArgument;
}

export function primaryDoseAmountOwner(
  graph: CanonicalInstructionGraph,
  clause: Pick<CanonicalSigClause, "dose" | "method" | "sourceProjectionVerified">
): PrimaryDoseAmountOwner | undefined {
  if (!clause.dose && clause.sourceProjectionVerified !== false) return undefined;
  const owner = primaryInstructionOwnership(graph).dose;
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
  const owner = primaryDoseAmountOwner(graph, clause);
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
  const owner = primaryDoseAmountOwner(graph, clause);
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

/** The selected consuming Action takes precedence over its preparation.
 * A route does not supply a competing Action head: the actual dose-bound
 * preparation can still express its own amount without changing its role. */
function primaryInstructionActionIndex(
  clause: CanonicalSigClause, ownership: PrimaryInstructionOwnership
): number | undefined {
  return ownership.administrationActionIndex ??
    (!clause.method && ownership.dose?.preparation ? ownership.dose.actionIndex : undefined);
}

export function instructionGraphRichPrimaryAction(
  clause: CanonicalSigClause, nativeActivityOffsetWording = false
): AdviceFrame | undefined {
  const graph = clause.instructionGraph;
  if (!graph?.actions.length) return undefined;
  const ownership = primaryInstructionOwnership(graph);
  const index = primaryInstructionActionIndex(clause, ownership);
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
  if (!hasCanonicalAdministration) return undefined;
  // Without a canonical Method neither the explicit repeat nor the ordinary
  // method coverage equation can cover this verb. No display copy is needed.
  if (clause.method && primaryActionCoveredByCanonicalClause(
      frameWithCanonicalPrimaryContext(action, clause, nativeActivityOffsetWording), clause, action, action)) return undefined;
  const rich = action.relation || action.args.some(arg => [
    AdviceArgumentRole.Duration, AdviceArgumentRole.Time, AdviceArgumentRole.Activity,
    AdviceArgumentRole.Material, AdviceArgumentRole.Result, AdviceArgumentRole.Destination,
    AdviceArgumentRole.Substance, AdviceArgumentRole.Manner,
    AdviceArgumentRole.Object, AdviceArgumentRole.Theme
  ].indexOf(arg.role) >= 0);
  // An explicit dose edit changes the quantity without changing the selected
  // Amount's action. Preserve that action head when realizing the replacement.
  const suppliesMissingHead = !clause.method && clause.dose && action.args.some((arg, argumentIndex) =>
    arg.role === AdviceArgumentRole.Amount && (quantityCoveredByDose(arg, clause.dose) ||
      ownership.dose?.actionIndex === index && ownership.dose?.argumentIndex === argumentIndex));
  const suppliesSiteHead = !clause.method && !clause.dose && !clause.route && !!clause.site &&
    action.args.some(arg => arg.role === AdviceArgumentRole.Site && siteArgumentCoveredByClause(arg, clause));
  return rich || suppliesMissingHead || suppliesSiteHead ? action : undefined;
}

/** A detached row can retain its own complete primary wording even when its
 * source graph records several administrations. Resolve ownership first. The
 * span limits what can be replayed, and never establishes a primary binding. */
export function instructionGraphRoundTripSource(
  clause: CanonicalSigClause, options?: Pick<ParseOptions, "instructionActionMap">
): string | undefined {
  const graph = clause.instructionGraph;
  if (!graph?.sourceText.trim()) return undefined;
  if (graph.sourceProjectionVerified !== false)
    return instructionGraphSourceConflictsWithDose(clause, options) ? undefined : graph.sourceText.trim();
  const binding = graph.primaryOwnership, primary = graph.primaryAdministrationSpan;
  // Native members of a course have independent clause evidence. The
  // surrounding graph cannot replay the course, and its primary Action may
  // end before this member's cadence. Only the Action and its own selected
  // schedule may account for the complete local source.
  const span = clause.span, schedule = clause.schedule;
  if (clause.sourceProjectionVerified === undefined && clause.dose &&
      clause.dose.sourceDoseVerified === undefined && span && schedule?.evidence?.length &&
      clause.raw.start === span.start && clause.raw.end === span.end && !clause.leftovers.length &&
      clause.rawText === clause.raw.text && graphSource(graph).slice(span.start, span.end) === clause.rawText &&
      graph.actions.length === 1 && binding?.administrationActionIndex === 0 && primary &&
      graph.coverage?.complete && !graph.relations?.length && !graph.opaqueSpans?.length &&
      !clause.prn && !clause.site && !clause.provisionalSchedule && !clause.patientInstruction &&
      !(clause.clinicalAdjuncts && (Object.keys(clause.clinicalAdjuncts) as (keyof typeof clause.clinicalAdjuncts)[])
        .some(field => clause.clinicalAdjuncts![field] !== undefined))) {
    const action = instructionGraphRoundTripPrimaryAction(clause);
    const amount = binding.dose?.actionIndex === 0 && action?.args[binding.dose.argumentIndex];
    const local = (value?: TextRange) => value && span.start <= value.start && value.end <= span.end;
    if (!action?.authoredOccurrenceId || !local(primary) || !local(action.span) ||
        graphSource(graph).slice(action.span.start, action.span.end) !== action.sourceText ||
        !action.args.every(arg => local(arg.span)) ||
        !(amount ? quantityCoveredByDose(amount, clause.dose) : !binding.dose && hasUnchangedDefaultDose(clause.dose)) ||
        clause.additionalInstructions?.some(item => !item.frames?.length || item.frames.some(frame =>
          frame.authoredOccurrenceId !== action.authoredOccurrenceId || !local(frame.span)))) return undefined;
    const covered = [action.span], fields = new Set<string>();
    for (const evidence of schedule.evidence) {
      if (!evidence.scheduleFields?.length || !evidence.spans.length) continue;
      for (const range of evidence.spans) {
        if (!local(range)) return undefined;
        covered.push(range);
      }
      for (const field of evidence.scheduleFields) {
        if (schedule[field] === undefined) return undefined;
        fields.add(field);
      }
    }
    // The projected duration repeats its canonical unit as the display
    // label. A distinct supplied wording remains an independent field.
    if (fields.has("durationUnit") && schedule.durationUnitLabel === schedule.durationUnit)
      fields.add("durationUnitLabel");
    for (const field of Object.keys(schedule) as (keyof typeof schedule)[])
      if (field !== "evidence" && schedule[field] !== undefined && !fields.has(field)) return undefined;
    return sourceRangeCoveredByOwners({ sourceText: clause.rawText, span }, span.start, span.end, covered)
      ? clause.rawText : undefined;
  }
  if (!clause.sourceProjectionVerified || !clause.dose?.sourceDoseVerified ||
      graph.actions.length !== 1 || binding?.administrationActionIndex !== 0 || binding.dose?.actionIndex !== 0 ||
      !primary || !graph.coverage?.complete || graph.relations?.length || graph.opaqueSpans?.length ||
      clause.clinicalAdjuncts || clause.prn || clause.patientInstruction || clause.site || clause.provisionalSchedule)
    return undefined;
  const action = instructionGraphRoundTripPrimaryAction(clause);
  const amount = action?.args[binding.dose.argumentIndex];
  if (!action?.authoredOccurrenceId || !amount || !quantityCoveredByDose(amount, clause.dose))
    return undefined;
  const { start, end } = action.span;
  const local = (span?: TextRange) => span && start <= span.start && span.end <= end;
  if (start < 0 || end > graphSource(graph).length || !local(primary) || end - start !== graph.coverage.understoodCharacters ||
      graphSource(graph).slice(start, end) !== action.sourceText || !action.args.every(arg => local(arg.span)) ||
      clause.additionalInstructions?.some(item => !item.frames?.length || item.frames.some(frame =>
        frame.authoredOccurrenceId !== action.authoredOccurrenceId || !local(frame.span)))) return undefined;
  // The receiving row may carry timing inherited from outside that action.
  const { timeOfDay, when, evidence, ...other } = clause.schedule ?? {};
  if (objectValues(other).some(value => value !== undefined) ||
      action.args.some(arg => arg.role === AdviceArgumentRole.Time &&
        !scheduledClockForTimeArgument(action, arg, clause) && !timeArgumentCoversSingleScheduledEvent(action, arg, clause)) ||
      timeOfDay?.some(value => !action.args.some(arg => scheduledClockForTimeArgument(action, arg, clause) === value)) ||
      when?.length && !action.args.some(arg => timeArgumentCoversSingleScheduledEvent(action, arg, clause)))
    return undefined;
  return action.sourceText.trim();
}

export function instructionGraphRoundTripPrimaryAction(
  clause: CanonicalSigClause
): AdviceFrame | undefined {
  const graph = clause.instructionGraph;
  if (!graph) return undefined;
  const ownership = primaryInstructionOwnership(graph);
  const index = primaryInstructionActionIndex(clause, ownership);
  const action = index === undefined ? undefined : graph.actions[index];
  // Only a separate administration sentence can take this action out
  // of the graph. A graph-only instruction must speak its own primary.
  if (!action || !canonicalClauseHasAdministrationSemantics(clause)) return undefined;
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
      const relation = selectedActionSiteRelation(action, arg);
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
  const index = graph?.primaryOwnership?.administrationActionIndex;
  return index === undefined ? undefined : graph!.actions[index].modality;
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

export function sourceTextCoversFrameMeaning(frame: AdviceFrame): boolean {
  const source = normalizedInstructionSurface(frame.sourceText);
  if (!source) return false;
  return frame.args.every((arg) => {
    const surface = normalizedInstructionSurface(arg.text ?? arg.normalized ?? "");
    if (!surface) return !arg.clockAlternatives?.length;
    return source.includes(surface) || surface.includes(source);
  });
}

/** A named region is not an injection depth. Only a rendered anatomical
 * compartment under an injection's INTO attachment can convey that route. */
export function injectionSiteConveysRoute(clause: CanonicalSigClause, compartmentCode: string): boolean {
  const site = clause.site;
  const text = site?.text ?? site?.coding?.display;
  if (!text || site?.spatialRelation) return false;
  // The producer already coded the site; text-only input gets a terminology
  // lookup. Site grammar stays with the producer.
  const code = site?.coding?.code ??
    DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)]?.coding?.code;
  if (code !== compartmentCode) return false;
  const relation = instructionGraphPrimarySiteRelation(clause);
  if (relation && relation !== AdviceRelation.Into) return false;
  return !clause.method || resolveMedicationInstructionActionForMethod(clause.method)?.code === "inject";
}

/** Complete medication nominals already resolved by the registered concept owner. */
const MEDICATION_NOMINAL_CONCEPTS = new Set([
  "product", "medication-dose", "medication-tablet", "medication-capsule"
]);

/** An undosed administration frame can supply counsel about an existing dose.
 * Its typed manner/accompaniment stays distinct from a new dose or clock. */
export function isMedicationAdministrationAdvice(frame: AdviceFrame, options?: ParseOptions): boolean {
  if (!definitionCanRepresentPrimaryAdministration(frameActionDefinition(frame, options))) return false;
  let counsel = false;
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Amount || argument.role === AdviceArgumentRole.Duration ||
        argument.role === AdviceArgumentRole.Site) return false;
    if (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) {
      if (argument.quantity || !argument.conceptId || !MEDICATION_NOMINAL_CONCEPTS.has(argument.conceptId)) return false;
    } else if (argument.role === AdviceArgumentRole.Time) {
      const timing = argumentEventTiming(argument), relation = argument.relation ?? frame.relation;
      if (!timing || !relation || !MEAL_TIMING_BY_RELATION.get(relation as "before" | "after" | "with")?.has(timing)) return false;
      counsel = true;
    } else if (argument.role === AdviceArgumentRole.Manner ||
        relationHasSemanticClass(argument.relation ?? frame.relation, "accompaniment")) {
      counsel = true;
    }
  }
  return counsel;
}

/** A water-consumption counseling frame with a typed fluid substance is
 * supplemental advice, not an independent administered medication. A numeric
 * medicine drink (e.g. 5 mL solution BID) has a separate Amount/medication
 * entity and remains an ordinary drug administration.
 */
const HYDRATION_SUBSTANCE_CONCEPTS = new Set([
  "water", "clean_water", "plenty-of-water"
]);
export function isSupplementalHydrationInstruction(frame: AdviceFrame, allowMeasured = false): boolean {
  if (frame.predicate.lemma !== "drink") return false;
  const amount = frame.args.find(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity);
  if (amount && (!allowMeasured || frame.args.some(arg => arg.role === AdviceArgumentRole.Time))) return false;
  return frame.args.some(arg =>
    (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Object) &&
    arg.conceptId !== undefined && HYDRATION_SUBSTANCE_CONCEPTS.has(arg.conceptId) &&
    (!amount || frame.args.every(candidate => candidate.role !== AdviceArgumentRole.Amount ||
      !candidate.quantity || argumentContainsAmountOccurrence(arg, candidate))));
}
