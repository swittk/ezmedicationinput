import { clinicalDurationAt, DOSE_NUMBER_WORDS, EVENT_DISTRIBUTIVE_DETERMINERS } from "./hpsg/lexical-classes";
import type { FhirCoding } from "./types";
import { closingEventTime, occurringFinding, translateFindingPredicate, translatedNeed, type SelectedFindingWording } from "./condition-predicate";
import { measurementTextTranslation } from "./instruction-graph-fhir";
import { equalStructuredValues } from "./stable-structure";
import { getAdviceLocaleAdapter, getDefaultAdviceLocaleAdapter, hasRegisteredAdviceWording } from "./advice-locale-adapter";
import {
  composedCodedAdviceActions,
  adviceTemplateRepresentedActions,
  localizedStockGuardClause,
  findAdditionalInstructionDefinitionByCoding,
  buildAdditionalInstructionFramesFromCoding,
  additionalInstructionFramesMatchTemplate,
  matchComposedAdviceCodings,
  preservesAdviceFrameFacts,
  hasAdviceArgumentFacts,
  adviceCodingNeedsComposedScope,
  composedAdviceCodingDefinition,
  isStockAdditionalInstructionWording,
  realizeAdviceFramesText,
  registeredSubstanceWording
} from "./advice";
import { stripBodySiteSourceLead } from "./body-site-context-terminology";
import { resolveBodySitePhrase, withoutBodySiteNominalArticles } from "./body-site-grammar";
import { getBodySiteText, lookupBodySite } from "./body-site-lookup";
import { doseUnitUsesTargetScope, normalizeAdministrationTargetCount } from "./body-site-target";
import { sameBodySiteSpatialRelation } from "./body-site-spatial";
import { codingSystemWithSnomedDefault } from "./snomed";
import { lexInput } from "./lexer/lex";
import { getQuantityDurationUnit, normalizeUnit } from "./unit-lexicon";
import { DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, PRODUCT_FORM_HINTS, wordingIncludesLabel } from "./maps";
import { readDefaultSymptomDefinition, resolveSymptomDefinition } from "./symptom-terminology";
import { resolveWholePrnSymptom, resolveMedicationConditionFinding } from "./prn";
import { baseLanguageTag, localeKeys, localizedConfig, localizedValue, normalizeLocaleTag, quantityComparatorText, type CourseLanguage } from "./localization";
import { hasCustomLocaleDetector, inferMedicationLocale, medicationSourceLocale, shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { getPrimitiveLanguage, getPrimitiveTranslation, getPrimitiveTranslations, primitiveWordingFor, type PrimitiveWording } from "./fhir-translations";
import { conditionNegationPrefixLength, conditionSourceLexemes, medicationConditionAtomLexeme, medicationConditionLexicalFeatures, medicationGuardClauseBoundary, measurementUnitIdentity, isMeasurementName, medicationConditionStateWordingCovered, isCompleteMeasurementComparison } from "./medication-condition";
import {
  argumentsReachSourceEnd,
  getInstructionActionLocaleAdapter,
  instructionArgumentNeedsAuthoredDirections,
  instructionSiteRelation,
  instructionFrameMaterialRelation,
  instructionActionDefinitionForRealization,
  instructionDirectivePrefixCoversSource,
  hasRelativeActivityRealization,
  realizeTimeArgument,
  stockConditionalActionWording, stockProhibitionWording, collectiveDoseWarning, negatedInstructionHead,
  hasSelectedActionWording, matchesNativeNegatedWording,
  conditionWordingCoversTime, extendsInstructionWording,
  qualifiedPointSource, qualifiedPointWording, selectedConditionTimeWording,
  realizeDurationArgument, timeQualifiersRead,
  realizeMedicationMeasurement, measurementComparisonSuffix, usesStockMeasurementComparison,
  localizedWeekdayArgument,
  InstructionActionRealizationInput,
  type InstructionActionLocaleAdapter
} from "./instruction-action-locale-adapter";
import { registeredVerbLabel, registeredNominalLabel, joinMeasuredNominal, joinLocalizedTokens, localeRealizationProfile, localizedTimeArgument, renderLocaleTemplate } from "./locale-realization";
import {
  getUniqueAdviceRelationByGrammarFeature,
  getAdviceRelationSurfaceForms,
  localizeAdviceRelation,
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface,
  resolveActionRelationSurfaceByGrammarFeature,
  restrictedConditionRelation
} from "./relation-terminology";
import {
  ACTION_DIRECTIVE_PREFIXES,
  ACTION_COORDINATION_CONNECTORS,
  ACTION_COORDINATION_CONNECTOR_I18N,
  ACTION_DISCOURSE_CONNECTORS,
  ACTION_DISCOURSE_CONNECTOR_I18N,
  coordinationConnectorKind, connectorCoversGap,
  ACTION_SEQUENCE_MARKERS,
  ACTION_SEQUENCE_RELATION_TOKENS,
  CONNECTORS,
  DOSE_UNIT_CONNECTORS,
  INSTRUCTION_QUANTITY_UNIT_LABELS,
  MEAL_TIMING_BY_RELATION, resolveEventTimingExpression,
  EVENT_ARTICLE_TOKENS
} from "./hpsg/lexical-classes";
import { isAuthoredMeasuredTime, localizedInstructionConceptText, resolveMedicationInstructionConcept, getMedicationInstructionConcept, instructionConceptDefinitionForWording, lowerWords, isMedicationDosageFormConcept } from "./instruction-concept-terminology";
import {
  getMedicationInstructionAction,
  medicationInstructionActionCodings,
  normalizeActionSurface,
  resolveMedicationInstructionAction,
  resolveMedicationInstructionActionForMethod,
  stockAliasLabels,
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
  CanonicalInstructionCoverage,
  CanonicalInstructionCondition,
  CanonicalInstructionGraph,
  CanonicalInstructionRelation,
  CanonicalSigClause,
  CanonicalAdditionalInstructionExpr,
  CanonicalSourceSpan,
  FhirCodeableConcept,
  MedicationCondition,
  MedicationInstructionActionRealizer,
  ParseOptions,
  TextRange
} from "./types";
import {
  definitionCanRepresentPrimaryAdministration,
  key,
  parseInstructionActions,
  parseInstructionActionProgram,
  SNOMED_SYSTEM,
  type ActionDefinition,
  type InstructionActionProgram,
  trimSemanticText
} from "./instruction-action-parser";
import {
  frameActionDefinition,
  argumentEventTiming,
  completeClockWindow,
  missingClockOptions,
  codingEquivalent,
  sourceBackedTimeExtension,
  selectedAdviceFrameMatchesGraph,
  normalizedInstructionSurface,
  actionMatchesCanonicalMethod,
  quantityCoveredByDose,
  sameAdviceArgumentMeaning,
  primaryActionCoveredByCanonicalClause,
  primaryNominalCoveredBySelectedSource,
  isInstructionGraphDisplayWarning,
  sameTypedWarning,
  inferPrimaryOwnership,
  defaultActionArguments,
  durationIsActivityOffset,
  sameArgumentQuantity,
  amountSharesMeasuredAccompaniment, argumentContainsAmountOccurrence,
  inheritedFrameTimeRelation,
  timeArgumentCoversSingleScheduledEvent,
  primaryDoseAmountOwner,
  type PrimaryDoseAmountOwner,
  frameWithCanonicalPrimaryContext,
  primaryAmountConflicts,
  frameWithReconciledAmount, argumentWithoutSourceAmount, argumentSourceAmountLabelOffset,
  instructionHasCompleteFrameEvidence,
  instructionSourceRange, patientInstructionRanges,
  primaryInstructionOwnership,
  coversClockWindows, sourceTextCoversFrameMeaning
} from "./instruction-graph-ownership";
import { resolveCourseLanguage, selectedProhibitionCadence, includesStockCadence, stockActionFrequencyText, stockCadenceAdjunct, communicationCadence } from "./i18n";
export { actionMatchAt, parseQuantityArgument, actionFrameHasEmbeddedModal, parseInstructionActions } from "./instruction-action-parser";
export {
  frameActionDefinition,
  sameTypedWarning,
  instructionSourceRange,
  instructionHasCompleteFrameEvidence,
  instructionGraphPostAdministrationDiscourseConnector,
  canonicalSiteOwnsPrimaryPhrase,
  instructionGraphPreparationOwnsDose,
  instructionGraphSourceConflictsWithDose,
  instructionGraphRichPrimaryAction,
  instructionGraphRoundTripPrimaryAction,
  instructionGraphPrimarySiteRelation,
  instructionGraphPrimaryAdministrationModality,
  instructionGraphPrimaryOverlap,
  isInstructionGraphDisplayWarning
} from "./instruction-graph-ownership";

type SemanticSourceKind = "workflow" | "instruction";

interface SemanticSourceSpan extends TextRange {
  kind: SemanticSourceKind;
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

function frameIsProcedural(frame: AdviceFrame, options?: ParseOptions): boolean {
  return isSupplementalHydrationInstruction(frame) ||
    (frameActionDefinition(frame, options)?.procedural ?? false);
}

function frameOverlapsPrimaryMethod(frame: AdviceFrame, clause: CanonicalSigClause): boolean {
  for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== "method") continue;
    for (const span of evidence.spans) {
      if (frame.span.start < span.end && span.start < frame.span.end) return true;
    }
  }
  return false;
}

function frameIsSecondaryAdministration(
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  options?: ParseOptions,
  primaryAdministrationSpan?: TextRange
): boolean {
  if (frame.polarity === AdvicePolarity.Negate) return true;
  const definition = frameActionDefinition(frame, options);
  if (!definitionCanRepresentPrimaryAdministration(definition)) return false;
  if (!clause.method) return true;
  // A separately quantified administration keeps its own occurrence even
  // when method evidence also names it. Dose-free refinements retain the
  // existing manner/site coverage path instead of becoming a second action.
  return primaryAdministrationSpan && frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)
    ? !(frame.span.start < primaryAdministrationSpan.end && primaryAdministrationSpan.start < frame.span.end)
    : !frameOverlapsPrimaryMethod(frame, clause);
}

/**
 * A coded qualitative application adjunct already owns its own typed
 * clinical manner. Do not promote the same primary verb into a second
 * graphical administration merely because its local manner is rich.
 * Compare typed argument roles and source ownership, never rendered text.
 */
function codedAdviceOwningManner(
  frame: AdviceFrame,
  clause: CanonicalSigClause
): CanonicalAdditionalInstructionExpr | undefined {
  if (!frame.args.some((arg) => arg.role === AdviceArgumentRole.Manner)) return undefined;
  const locallyCoded = clause.additionalInstructions?.find((instruction) =>
    instruction.coding?.code && instruction.frames?.some((coded) =>
      coded.span.start >= frame.span.start &&
      coded.span.end <= frame.span.end &&
      coded.args.some((arg) =>
        arg.role === AdviceArgumentRole.Amount ||
        arg.role === AdviceArgumentRole.Free ||
        arg.role === AdviceArgumentRole.Manner
      )
    )
  );
  if (locallyCoded) return locallyCoded;
  // A FHIR round-trip may reconstruct its standardized CodeableConcept
  // WITHOUT source spans or advice frames. The single existing structural
  // advice matcher proves whether the typed Manner itself entails that code.
  const matched = matchComposedAdviceCodings([frame]);
  for (const definition of matched) {
    const owner = clause.additionalInstructions?.find((instruction) =>
      codingEquivalent(instruction.coding, definition.coding));
    if (owner) return owner;
  }
  return undefined;
}

/** "Use caution" warns; it is never the next step after a dose. */
function statesCaution(frame: AdviceFrame): boolean {
  return frame.force === AdviceForce.Caution || frame.args[0]?.role === AdviceArgumentRole.Object &&
    frame.args[0].text.trim().toLowerCase() === "caution";
}

function frameIsPrimaryAdministrationWithExtraMeaning(
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  options?: ParseOptions
): boolean {
  if (frame.polarity === AdvicePolarity.Negate || !clause.method) return false;
  const definition = frameActionDefinition(frame, options);
  if (!definitionCanRepresentPrimaryAdministration(definition) ||
      !frameOverlapsPrimaryMethod(frame, clause)) return false;
  if (clause.dose?.supplemental && frame.args.length === 1 &&
      additionalDoseUnit(frame.args[0]) === clause.dose.unit && !frame.modality) return false;
  if (frame.modality !== undefined || actionAddsPrimaryObjectMeaning(frame, options)) return true;
  if (frame.args.some(argument => argument.relation === AdviceRelation.Until &&
      (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Result))) return true;
  // A governed activity is part of this administration, even when its
  // method and coded manner are already represented by the canonical clause.
  if (frame.args.some(argument => argument.role === AdviceArgumentRole.Activity)) {
    const args = frame.args.filter(argument => !primaryNominalCoveredBySelectedSource(argument, frame, clause));
    if (args.length !== frame.args.length) {
      const removedGovernor = frame.relation && frame.args.some(argument =>
        argument.relation === frame.relation && args.indexOf(argument) < 0);
      frame.args = args;
      if (removedGovernor && !args.some(argument => argument.relation === frame.relation)) delete frame.relation;
    }
    return true;
  }
  if (!frame.args.some((arg) => arg.role === AdviceArgumentRole.Manner)) return false;
  const owner = codedAdviceOwningManner(frame, clause);
  if (!owner) return true;
  // The coded adjunct owns this selected Manner even when its redundant
  // primary action is omitted. Carry only the argument's exact source,
  // never the surrounding administration or an inter-action gap.
  const spans: CanonicalSourceSpan[] = [];
  for (const arg of frame.args) {
    if (arg.role !== AdviceArgumentRole.Manner || !arg.span ||
        owner.evidence?.some(evidence => evidence.spans.some(span =>
          span.start <= arg.span!.start && arg.span!.end <= span.end))) continue;
    spans.push({ ...arg.span, text: arg.text });
  }
  if (spans.length) {
    const index = clause.additionalInstructions!.indexOf(owner);
    clause.additionalInstructions![index] = { ...owner, evidence: [
      ...(owner.evidence ?? []),
      { rule: "instruction-graph.coded-manner", lexicalCategory: "instruction", spans }
    ] };
  }
  return false;
}


function semanticSourceSpans(clause: CanonicalSigClause): SemanticSourceSpan[] {
  const ranges: SemanticSourceSpan[] = [];
  for (const evidence of clause.evidence) {
    const kind: SemanticSourceKind | undefined =
      evidence.lexicalCategory === "workflow"
        ? "workflow"
        : evidence.lexicalCategory === "instruction"
          ? "instruction"
          : undefined;
    if (!kind) continue;
    for (const span of evidence.spans) {
      const existing = ranges.find((candidate) => candidate.start === span.start && candidate.end === span.end);
      if (!existing) {
        ranges.push({ start: span.start, end: span.end, kind });
      } else if (existing.kind === "instruction" && kind === "workflow") {
        existing.kind = "workflow";
      }
    }
  }
  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  return ranges;
}

function opaqueTextIsMeaningful(text: string): boolean {
  // Words retain authored meaning until a selected constituent owns their
  // source. Punctuation alone does not create another instruction.
  return /[^\s(),.;:\-]/u.test(text);
}

function leadingStructuralConnectorLength(text: string): number {
  let consumed = 0;
  for (const token of lexInput(text)) {
    if (token.sourceStart > consumed && text.slice(consumed, token.sourceStart).trim()) break;
    const canonical = key(token);
    if (!(
      ACTION_SEQUENCE_MARKERS.has(canonical) ||
      ACTION_SEQUENCE_RELATION_TOKENS.has(canonical) ||
      ACTION_COORDINATION_CONNECTORS.has(canonical)
    )) break;
    consumed = token.sourceEnd;
  }
  return consumed;
}

function selectedConnectorRanges(input: string, evidence: CanonicalSigClause["evidence"],
  retained?: readonly CanonicalSourceSpan[]): CanonicalSourceSpan[] {
  const ranges: CanonicalSourceSpan[] = [];
  if (retained) {
    for (const span of retained) if (input.slice(span.start, span.end) === span.text) ranges.push(span);
    return ranges;
  }
  for (const item of evidence) {
    if (item.lexicalCategory !== "connector") continue;
    for (const span of item.spans)
      if (input.slice(span.start, span.end) === span.text) ranges.push(span);
  }
  return ranges;
}

function trimOpaqueSpan(
  input: string, start: number, end: number, selectedConnectors?: readonly TextRange[]
): CanonicalSourceSpan | undefined {
  while (start < end && /[\s,;:.()]/.test(input[start] ?? "")) start += 1;
  while (end > start && /[\s,;:.()]/.test(input[end - 1] ?? "")) end -= 1;
  if (end <= start) return undefined;
  const text = input.slice(start, end);
  if (!opaqueTextIsMeaningful(text)) return undefined;
  // A selected connector can discharge a wholly structural gap. It cannot
  // strip a cue from an otherwise opaque instruction or qualified phrase.
  if (selectedConnectors?.length && uncoveredSourceRanges({ start, end }, selectedConnectors).every(part =>
    !opaqueTextIsMeaningful(input.slice(part.start, part.end)))) return undefined;
  return { start, end, text };
}

function actionSourceGaps(
  input: string,
  range: TextRange,
  frames: AdviceFrame[]
): CanonicalSourceSpan[] {
  const within = frames
    .filter((frame) => frame.span.end > range.start && frame.span.start < range.end)
    .slice()
    .sort((left, right) => left.span.start - right.span.start);
  const opaque: CanonicalSourceSpan[] = [];
  let cursor = range.start;
  for (const frame of within) {
    if (frame.span.start > cursor) {
      const gap = trimOpaqueSpan(input, cursor, frame.span.start);
      if (gap) opaque.push(gap);
    }
    cursor = Math.max(cursor, frame.span.end);
  }
  if (cursor < range.end) {
    const gap = trimOpaqueSpan(input, cursor, range.end);
    if (gap) opaque.push(gap);
  }
  return opaque;
}

function pushOpaqueSpan(target: CanonicalSourceSpan[], span: CanonicalSourceSpan): void {
  if (target.some((candidate) => candidate.start === span.start && candidate.end === span.end)) return;
  target.push({ ...span, tokenIndices: span.tokenIndices?.slice() });
}

function trailingDiscourseConnectorSpan(
  input: string,
  start: number,
  end: number
): CanonicalSourceSpan | undefined {
  if (end <= start) return undefined;
  const source = input.slice(start, end);
  const parts = lexInput(source);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index];
    if (!ACTION_DISCOURSE_CONNECTORS.has(key(part))) continue;
    if (!/^[\s,()\-]*$/u.test(source.slice(part.sourceEnd))) return undefined;
    return {
      start: start + part.sourceStart,
      end: start + part.sourceEnd,
      text: input.slice(start + part.sourceStart, start + part.sourceEnd)
    };
  }
  return undefined;
}

function doseSourceRange(clause: CanonicalSigClause): TextRange | undefined {
  for (const evidence of clause.evidence) {
    if (!evidence.rule.startsWith("hpsg.lex.dose")) continue;
    const span = evidence.spans.slice(0, 1)[0];
    if (span) return { start: span.start, end: span.end };
  }
  return undefined;
}

function amountText(dose: CanonicalDoseExpr, source: string): string {
  if (source.trim()) return source.trim();
  if (dose.range) return `${dose.range.low ?? ""}-${dose.range.high ?? ""} ${dose.unit ?? ""}`.trim();
  return `${dose.comparator ?? ""}${dose.value ?? ""} ${dose.unit ?? ""}`.trim();
}

function attachDoseToNearestAction(
  actions: AdviceFrame[],
  clause: CanonicalSigClause,
  input: string,
  options?: ParseOptions
): void {
  if (!clause.dose) return;
  const range = doseSourceRange(clause);
  if (!range) return;
  let best: AdviceFrame | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const action of actions) {
    const definition = frameActionDefinition(action, options);
    if (!definition?.acceptsAmount || action.span.end > range.start) continue;
    const gap = input.slice(action.span.end, range.start);
    if (gap.trim() || gap.length > 8) continue;
    const distance = range.start - action.span.end;
    if (distance < bestDistance) {
      best = action;
      bestDistance = distance;
    }
  }
  if (!best) return;
  best.args.push({
    role: AdviceArgumentRole.Amount,
    text: amountText(clause.dose, input.slice(range.start, range.end)),
    normalized: clause.dose.unit,
    quantity: {
      value: clause.dose.value,
      range: clause.dose.range ? { ...clause.dose.range } : undefined,
      unit: clause.dose.unit,
      ...(clause.dose.comparator ? { comparator: clause.dose.comparator } : {})
    },
    span: range
  });
  best.span.end = range.end;
  best.sourceText = input.slice(best.span.start, best.span.end);
}

export function relationFromSourceText(text: string): AdviceRelation | undefined {
  let relation: AdviceRelation | undefined;
  const tokens = lexInput(text);
  for (let index = 0; index < tokens.length; index++) {
    const candidate = key(tokens[index]);
    if (!candidate || /^[,;:.()\-\s]+$/u.test(candidate) || ACTION_COORDINATION_CONNECTORS.has(candidate)) continue;
    const selected = resolveActionRelationSurfaceByGrammarFeature(candidate, "detectInActionGap") ??
      restrictedConditionRelation(candidate, tokens[index + 1] && key(tokens[index + 1])) ??
      (ACTION_SEQUENCE_MARKERS.has(candidate)
        ? getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation") : undefined);
    // A cue inside opaque prose does not introduce a qualifier. A leading
    // condition can retain an unknown body; sequence links must own the gap.
    if (!selected) return undefined;
    if (!relation) {
      relation = selected;
      if (relationHasGrammarFeature(relation, "conditionScope")) return relation;
    } else if (selected !== relation) return undefined;
  }
  return relation;
}

function availableInstructionSourceSpan(span: TextRange | undefined, sourceLength: number): span is TextRange {
  return Boolean(span && span.start >= 0 && span.end > span.start && span.end <= sourceLength);
}

/** Selected relations and opaque constituents precede raw gap recovery.
 * Source ranges are derived only when an existing selection owns source. */
function nextOwnedInstructionSpan(
  owners: readonly TextRange[], start: number, end: number, sourceLength: number
): TextRange | undefined {
  let next: TextRange | undefined;
  for (const span of owners) {
    if (!availableInstructionSourceSpan(span, sourceLength) || span.end <= start || end <= span.start) continue;
    if (!next || span.start < next.start || span.start === next.start && span.end > next.end) next = span;
  }
  return next;
}

/** A complete registered link can target the existing omitted-head primary
 * span. Unknown condition bodies remain independent unary relations. */
function directPrimaryEventRelation(
  input: string, action: AdviceFrame, primary: TextRange
): AdviceRelation | undefined {
  if (action.span.end > primary.start) return undefined;
  const kind = resolveActionRelationSurface(input.slice(action.span.end, primary.start).trim());
  return kind === AdviceRelation.Before || kind === AdviceRelation.After ? kind : undefined;
}

interface EmbeddedProcedureReference {
  procedure: AdviceFrame;
  reference: AdviceFrame;
}

function buildInstructionRelations(
  input: string,
  actions: AdviceFrame[],
  opaqueSpans: CanonicalSourceSpan[],
  primary: CanonicalInstructionGraph["primaryAdministrationSpan"],
  sourceOwners?: readonly TextRange[],
  selectedGuards?: readonly CanonicalInstructionRelation[],
  procedureReference?: EmbeddedProcedureReference
): CanonicalInstructionRelation[] {
  const relations: CanonicalInstructionRelation[] = [];
  let countedPrograms: Map<number, CanonicalInstructionRelation> | undefined;
  for (const guard of selectedGuards ?? []) {
    const condition = guard.condition;
    if (guard.fromActionIndex !== undefined || !guard.span || !condition ||
        "operator" in condition || !condition.quantity ||
        guard.span.end > actions[guard.toActionIndex]?.span.start) continue;
    (countedPrograms ??= new Map()).set(guard.toActionIndex, guard);
  }
  for (let index = 1; index < actions.length; index += 1) {
    const previous = actions[index - 1];
    const current = actions[index];
    const gapStart = previous.span.end;
    const gapEnd = current.span.start;
    // An omitted canonical administration is still an intervening semantic
    // node; a connector across it cannot directly relate these two actions.
    if (primary && gapStart < primary.end && primary.start < gapEnd) continue;
    let cursor = gapStart;
    let owned = sourceOwners?.length
      ? nextOwnedInstructionSpan(sourceOwners, cursor, gapEnd, input.length) : undefined;
    const hasSelectedSource = owned !== undefined;
    do {
      const start = cursor;
      const end = owned ? Math.max(start, owned.start) : gapEnd;
      cursor = owned ? Math.min(gapEnd, owned.end) : gapEnd;
      owned = sourceOwners && cursor < gapEnd
        ? nextOwnedInstructionSpan(sourceOwners, cursor, gapEnd, input.length) : undefined;
      if (hasSelectedSource && end <= start) continue;
      const source = end > start ? input.slice(start, end) : "";
      const trimmed = source.trim();
      const beforeGuard = countedPrograms?.get(index - 1), afterGuard = countedPrograms?.get(index);
      const sameCountedProgram = beforeGuard && afterGuard && beforeGuard.kind === afterGuard.kind &&
        beforeGuard.span?.start === afterGuard.span?.start && beforeGuard.span?.end === afterGuard.span?.end &&
        equalStructuredValues(beforeGuard.condition, afterGuard.condition);
      const coordinatedProgram = sameCountedProgram && (!trimmed || trimmed === "," ||
        coordinationConnectorKind(trimmed.replace(/^,\s*/u, "")) === "conjunction") &&
        !lexInput(source).some(part => ACTION_SEQUENCE_MARKERS.has(key(part)));
      // Plain coordination contributes no temporal edge in the current graph.
      if (coordinatedProgram) continue;
      const explicitRelation = relationFromSourceText(source);
      const onlyStructuralGap = !trimmed || /^[,;:.()\-]+$/.test(trimmed);
      // Removing selected source does not invent an implicit sequence.
      // A separately authored marker in the same gap still owns its edge.
      if (!explicitRelation && (hasSelectedSource || !onlyStructuralGap)) continue;
      // Whitespace/punctuation can license an implicit procedural sequence, but it
      // must not turn either independent safety statement into a temporal "then".
      // A preparation following the dose in writing also needs an explicit
      // sequence marker before we can tell the reader to do it afterwards.
      if (
        !explicitRelation &&
        (current.predicate.semanticClass === "prepare" && definitionCanRepresentPrimaryAdministration(frameActionDefinition(previous)) ||
          current.force === AdviceForce.Warning || statesCaution(current) ||
          previous.force === AdviceForce.Warning || statesCaution(previous))
      ) continue;
      const directEventLink = explicitRelation && relationHasSemanticClass(explicitRelation, "temporal") &&
        resolveActionRelationSurface(trimmed.replace(/^[,;:.()\-\s]+|[,;:.()\-\s]+$/gu, "")) === explicitRelation;
      if (explicitRelation && relationHasGrammarFeature(explicitRelation, "conditionScope") &&
          !directEventLink) {
        const conditionTargetsCurrent = /^[,;:.()\-]/.test(trimmed);
        // The unread words of this gap state the same condition once, without its comma.
        const unread = conditionTargetsCurrent ? undefined : opaqueSpans.find(span => start <= span.start && span.end <= end &&
          /^[\s,]*$/u.test(input.slice(start, span.start) + input.slice(span.end, end)));
        relations.push({
          kind: explicitRelation,
          toActionIndex: conditionTargetsCurrent ? index : index - 1,
          text: unread?.text ?? (trimmed || undefined),
          span: unread ? { start: unread.start, end: unread.end } : end > start ? { start, end } : undefined
        });
        continue;
      }
      relations.push({
        kind: explicitRelation ??
          getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation") ??
          (() => { throw new Error("Missing declarative default sequence relation"); })(),
        fromActionIndex: explicitRelation === AdviceRelation.Then && previous === procedureReference?.reference
          ? actions.indexOf(procedureReference.procedure) : index - 1,
        toActionIndex: index,
        text: trimmed || undefined,
        span: end > start ? { start, end } : undefined
      });
    } while (cursor < gapEnd);
  }

  // A dose-led primary is still the right event of a complete BEFORE/AFTER
  // link. Retain that source-clause edge without inventing an action for it.
  if (primary && !actions.some(action =>
      action.span.start < primary.end && primary.start < action.span.end)) {
    for (let index = 0; index < actions.length; index++) {
      const action = actions[index];
      const kind = directPrimaryEventRelation(input, action, primary);
      if (!kind || sourceOwners?.some(span =>
          span.start < primary.start && action.span.end < span.end)) continue;
      relations.push({ kind, toActionIndex: index,
        text: input.slice(action.span.end, primary.start).trim(),
        span: { start: action.span.end, end: primary.start } });
    }
  }

  for (const opaque of opaqueSpans) {
    let cursor = opaque.start;
    let owned = sourceOwners?.length
      ? nextOwnedInstructionSpan(sourceOwners, cursor, opaque.end, input.length) : undefined;
    const hasSelectedSource = owned !== undefined;
    do {
      const start = cursor;
      const end = owned ? Math.max(start, owned.start) : opaque.end;
      cursor = owned ? Math.min(opaque.end, owned.end) : opaque.end;
      owned = sourceOwners && cursor < opaque.end
        ? nextOwnedInstructionSpan(sourceOwners, cursor, opaque.end, input.length) : undefined;
      if (hasSelectedSource && end <= start) continue;
      const text = hasSelectedSource ? input.slice(start, end).trim() : opaque.text;
      const kind = relationFromSourceText(text);
      if (!kind || !relationHasGrammarFeature(kind, "conditionScope")) continue;
      // An opaque qualifier can attach through an adjacent structural gap,
      // as in HPSG temporal-adjunct ownership. A sentence or an intervening
      // condition does not license a link to a different action.
      const after = actions.findIndex((action) => action.span.start >= end &&
        /^[\s,:()]*$/u.test(input.slice(end, action.span.start)));
      let before = -1;
      for (let index = actions.length - 1; index >= 0; index -= 1) {
        if (actions[index].span.end <= start &&
            /^[\s,:()]*$/u.test(input.slice(actions[index].span.end, start))) { before = index; break; }
      }
      let target = after;
      if (before >= 0 && after >= 0) {
        const beforeDistance = start - actions[before].span.end;
        const afterDistance = actions[after].span.start - end;
        if (beforeDistance <= afterDistance) target = before;
      } else if (before >= 0) target = before;
      if (target < 0) continue;
      if (relations.some((relation) =>
        relation.kind === kind &&
        relation.toActionIndex === target &&
        relation.fromActionIndex === undefined &&
        relation.span?.start === start &&
        relation.span?.end === end
      )) continue;
      relations.push({ kind, toActionIndex: target, text, span: { start, end } });
    } while (cursor < opaque.end);
  }

  return relations;
}

function mergedSpanLength(spans: TextRange[]): number {
  if (!spans.length) return 0;
  const ordered = spans
    .filter((span) => span.end > span.start)
    .slice()
    .sort((left, right) => left.start - right.start || left.end - right.end);
  if (!ordered.length) return 0;
  let total = 0;
  let start = ordered[0].start;
  let end = ordered[0].end;
  for (let index = 1; index < ordered.length; index += 1) {
    const span = ordered[index];
    if (span.start <= end) {
      end = Math.max(end, span.end);
      continue;
    }
    total += end - start;
    start = span.start;
    end = span.end;
  }
  return total + end - start;
}

export function buildInstructionCoverage(
  actions: AdviceFrame[],
  relations: CanonicalInstructionRelation[],
  opaqueSpans: CanonicalSourceSpan[]
): CanonicalInstructionCoverage {
  const relationSpans: TextRange[] = [];
  for (const relation of relations) {
    if (relation.span) relationSpans.push(relation.span);
  }
  const allUnderstoodSpans = [...actions.map((action) => action.span), ...relationSpans];
  const effectiveUnderstoodCharacters = mergedSpanLength(allUnderstoodSpans);
  const opaqueCharacters = mergedSpanLength(opaqueSpans.map((span) => ({ start: span.start, end: span.end })));
  const total = effectiveUnderstoodCharacters + opaqueCharacters;
  return {
    understoodCharacters: effectiveUnderstoodCharacters,
    opaqueCharacters,
    ratio: total > 0 ? Math.round((effectiveUnderstoodCharacters / total) * 10000) / 10000 : 0,
    complete: opaqueCharacters === 0
  };
}

function actionSemanticScore(frame: AdviceFrame): number {
  let score = frame.predicate.codings?.length ? 2 : 0;
  for (const arg of frame.args) {
    if (arg.quantity) score += 6;
    if (arg.coding?.code) score += 4;
    if (arg.codings?.length) score += 2;
    if (arg.conceptId) score += 3;
    if (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Free) score += 1;
  }
  return score;
}

function actionAddsStructuredMeaning(frame: AdviceFrame): boolean {
  return frame.args.some((arg) =>
    Boolean(
      arg.quantity ||
      arg.coding?.code ||
      arg.codings?.length ||
      arg.conceptId ||
      (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Free)
    )
  );
}

function actionAddsPrimaryObjectMeaning(frame: AdviceFrame, options?: ParseOptions): boolean {
  return frame.args.some((arg) => {
    if (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme) return false;
    // The selected nominal's identity is not represented by the method alone.
    // The existing canonical coverage owner still removes represented arguments.
    if (arg.conceptId || arg.coding?.code || arg.codings?.length) return true;
    if (!getInstructionActionLocaleAdapter(inferMedicationLocale(arg.text)).hasContrastiveNominal?.(arg.text)) return false;
    const normalized = normalizeActionSurface(arg.normalized ?? arg.text);
    const words = normalized.split(/\s+/).filter(Boolean);
    return words.some((word) =>
      Boolean(normalizeUnit(word, options) || PRODUCT_FORM_HINTS[word]?.routeHint)
    );
  });
}

function actionContainedInCanonicalSite(
  frame: AdviceFrame,
  clause: CanonicalSigClause
): boolean {
  for (const evidence of clause.evidence) {
    if (!evidence.rule.startsWith("hpsg.lex.site")) continue;
    for (const span of evidence.spans) {
      if (span.start <= frame.span.start && frame.span.end <= span.end) return true;
    }
  }
  return false;
}

function actionDominatedByCanonicalMethod(
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  options?: ParseOptions,
  primaryAdministrationSpan?: TextRange
): boolean {
  const method = clause.method;
  const definition = frameActionDefinition(frame, options);
  if (!definitionCanRepresentPrimaryAdministration(definition)) return false;
  if (frame.modality !== undefined) return false;
  if (!method || actionAddsStructuredMeaning(frame) || actionAddsPrimaryObjectMeaning(frame, options)) return false;

  const methodText = normalizeActionSurface(method.text ?? "");
  const candidates = [
    frame.predicate.lemma,
    frame.predicate.display ?? "",
    definition?.display ?? "",
    ...(definition?.aliases ?? [])
  ]
    .map(normalizeActionSurface)
    .filter((candidate) => candidate.length > 0);
  const textMatch = candidates.some((candidate) =>
    methodText === candidate ||
    methodText.startsWith(`${candidate} `) ||
    methodText.endsWith(` ${candidate}`) ||
    methodText.includes(` ${candidate} `)
  );

  const methodSpans: TextRange[] = primaryAdministrationSpan
    ? [primaryAdministrationSpan]
    : [];
  if (!methodSpans.length) {
    for (const evidence of clause.evidence) {
      if (evidence.lexicalCategory !== "method") continue;
      for (const span of evidence.spans) methodSpans.push({ start: span.start, end: span.end });
    }
  }
  if (methodSpans.length) {
    const overlapsPrimaryMethod = methodSpans.some((span) =>
      frame.span.start < span.end && span.start < frame.span.end
    );
    if (!overlapsPrimaryMethod) {
      // Product methods such as "Use shampoo" are composed from a primary
      // USE head plus a product sign. The action is already represented when
      // the composite method text names it; an exact later RINSE/WASH action
      // is not dominated merely because it shares the method coding.
      const exactMethodText = candidates.some((candidate) => methodText === candidate);
      return Boolean(textMatch && !exactMethodText);
    }
  } else {
    const workflowStarts: number[] = [];
    for (const evidence of clause.evidence) {
      if (evidence.lexicalCategory !== "workflow") continue;
      for (const span of evidence.spans) workflowStarts.push(span.start);
    }
    if (workflowStarts.length) {
      const primaryWorkflowStart = Math.min(...workflowStarts);
      if (frame.span.start !== primaryWorkflowStart) return false;
    }
  }

  if (method.coding?.code && frame.predicate.codings?.some((coding) =>
    coding.code === method.coding?.code &&
    (coding.system ?? "http://snomed.info/sct") ===
      (method.coding?.system ?? "http://snomed.info/sct")
  )) {
    return true;
  }
  return textMatch;
}

function pushActionIfUnique(
  target: AdviceFrame[],
  frame: AdviceFrame,
  appendIfNew = true
): boolean {
  const existingIndex = target.findIndex((candidate) =>
    candidate.predicate.lemma === frame.predicate.lemma &&
    candidate.span.start < frame.span.end &&
    frame.span.start < candidate.span.end
  );
  if (existingIndex >= 0) {
    const existing = target[existingIndex];
    // A selected modal head owns the complete action occurrence, including
    // the qualifier before a richer lexical action recovered inside it.
    const modal = frame.polarity !== existing.polarity ? undefined :
      frame.modality !== undefined && existing.modality === undefined &&
        frame.span.start <= existing.span.start && existing.span.end <= frame.span.end ? frame :
      existing.modality !== undefined && frame.modality === undefined &&
        existing.span.start <= frame.span.start && frame.span.end <= existing.span.end ? existing : undefined;
    if (modal) {
      const semantic = actionSemanticScore(frame) > actionSemanticScore(existing) ? frame : existing;
      target[existingIndex] = { ...semantic, force: modal.force, modality: modal.modality,
        span: modal.span, sourceText: modal.sourceText };
      return false;
    }
    // A selected temporal daughter can extend or refine the recovered
    // action. Other preliminary instruction frames keep their existing owner.
    if (!appendIfNew && !frame.args.some(argument => argument.role === AdviceArgumentRole.Time &&
        argument.span && !existing.args.some(prior => prior.role === AdviceArgumentRole.Time &&
          prior.span?.start === argument.span!.start && prior.span?.end === argument.span!.end &&
          prior.relation === argument.relation))) return false;
    // Source-local fragments can omit an earlier coordinated negator.
    // When a complete composed action owns the very same source range,
    // its explicit or inherited polarity wins over an unscoped fragment.
    // This cannot reach across two distinct source events.
    const sameSourceAction = existing.span.start === frame.span.start &&
      existing.span.end === frame.span.end;
    if (sameSourceAction && existing.polarity !== AdvicePolarity.Negate &&
        frame.polarity === AdvicePolarity.Negate) {
      target[existingIndex] = frame;
      return false;
    }
    const existingScore = actionSemanticScore(existing);
    const nextScore = actionSemanticScore(frame);
    if (
      nextScore > existingScore ||
      nextScore === existingScore && (sourceBackedTimeExtension(existing, frame) ||
        // The selected temporal daughter can refine the same full occurrence
        // without increasing its argument score; retain every existing fact.
        !appendIfNew && sameSourceAction && existing.force === frame.force &&
        existing.args.length === frame.args.length && selectedAdviceFrameMatchesGraph(existing, frame))
    ) target[existingIndex] = frame;
    return false;
  }
  if (!appendIfNew) return false;
  target.push(frame);
  return true;
}

function proceduralFramesFromSpan(
  input: string,
  span: CanonicalSourceSpan,
  options?: ParseOptions
): AdviceFrame[] {
  return parseInstructionActions(input.slice(span.start, span.end), span.start, options)
    .filter((frame) => frameIsProcedural(frame, options));
}

function patientTextOutsideSchedule(input: string, range: TextRange, covered: readonly TextRange[]): string {
  // A removed cadence can leave its separator on the next fragment.
  // Keep one delimiter so each fragment still maps to its source.
  return uncoveredSourceRanges(range, covered).map((part, index) => {
    const fragment = input.slice(part.start, part.end).trim();
    return index ? fragment.replace(/^[.,;]+\s*/u, "") : fragment;
  }).filter(Boolean).join("; ");
}

function uncoveredSourceRanges(range: TextRange, covered: readonly TextRange[]): TextRange[] {
  let fragments: TextRange[] = [range];
  for (const span of covered) {
    const next: TextRange[] = [];
    for (const fragment of fragments) {
      if (span.end <= fragment.start || span.start >= fragment.end) {
        next.push(fragment);
        continue;
      }
      if (span.start > fragment.start) next.push({ start: fragment.start, end: span.start });
      if (span.end < fragment.end) next.push({ start: span.end, end: fragment.end });
    }
    fragments = next;
    if (!fragments.length) break;
  }
  return fragments;
}

/** Whether a label prints a source range only as its unparsed fragments. */
export function opaqueSpansCover(graph: CanonicalInstructionGraph, range: TextRange): boolean {
  return uncoveredSourceRanges(range, graph.opaqueSpans ?? []).every(gap =>
    !trimOpaqueSpan(graph.sourceText, gap.start, gap.end, graph.connectorSpans));
}

function selectedScheduleSpans(input: string, schedule: CanonicalSigClause["schedule"]): TextRange[] | undefined {
  let selected: TextRange[] | undefined;
  // A selected schedule daughter owns only its exact, still represented
  // semantic fields. Unresolved advice has no such certificate and stays opaque.
  if (schedule) for (const item of schedule.evidence ?? []) {
    if (!item.scheduleFields?.length || !item.scheduleFields.every(field => {
      const value = schedule[field];
      return value !== undefined && value !== null && (!Array.isArray(value) || value.length > 0);
    })) continue;
    for (const span of item.spans)
      if (span.end > span.start && span.text === input.slice(span.start, span.end)) (selected ??= []).push(span);
  }
  return selected;
}

function procedureGapAfterPrimary(
  actions: readonly AdviceFrame[], primary: TextRange, sourceEnd: number, options?: ParseOptions,
  program?: InstructionActionProgram
): (TextRange & { procedureReference?: EmbeddedProcedureReference }) | undefined {
  const action = actions.find(frame => frame.span.start <= primary.start && primary.end <= frame.span.end);
  const definition = action && frameActionDefinition(action, options);
  if (!action || !definition?.definesDose) return undefined;
  // "Use insulin 10 units daily. Rotate sites": the schedule already states "daily".
  // A measured primary dose owns its cadence even when its noun is a
  // preparation theme rather than an object.
  const amount = action.args.find(arg => arg.role === AdviceArgumentRole.Amount);
  let ownsProcedureGap = definition.argumentParser === "amount-duration" ||
    !!amount && (!!amount.quantity || action.args.some(arg => arg.role === AdviceArgumentRole.Object));
  let reference: AdviceFrame | undefined;
  if (program?.interleavedCadences) for (const [frame, cadence] of program.interleavedCadences) {
    if (!selectedAdviceFrameMatchesGraph(frame, action)) continue;
    ownsProcedureGap = true;
    const measured = cadence.measuredReference;
    if (measured) reference = actions.find(candidate => candidate.span.start === measured.start && candidate.span.end === measured.end);
    break;
  }
  if (!ownsProcedureGap) return undefined;
  const after = reference?.span.end ?? action.span.end;
  let end = reference ? sourceEnd : Infinity;
  for (const next of actions) {
    if (next === action) continue;
    if (next.span.start >= after) end = Math.min(end, next.span.start);
  }
  return Number.isFinite(end)
    ? { start: action.span.end, end, procedureReference: reference ? { procedure: action, reference } : undefined }
    : undefined;
}

function reconcileOpaqueWithSemanticCoverage(
  input: string,
  opaqueSpans: CanonicalSourceSpan[],
  actions: AdviceFrame[],
  instructions: readonly CanonicalAdditionalInstructionExpr[] | undefined,
  clinicalRanges: readonly TextRange[] | undefined,
  evidence: CanonicalSigClause["evidence"],
  scheduleSpans: readonly TextRange[] | undefined
): CanonicalSourceSpan[] {
  const result: CanonicalSourceSpan[] = [];
  if (!opaqueSpans.length) return result;
  const understood = actions.map(action => action.span);
  // Selected clinical constituents own their exact source too. Their markers
  // must not be recovered again as opaque advice after graph finalization.
  if (clinicalRanges?.length) understood.push(...clinicalRanges);
  if (scheduleSpans?.length) understood.push(...scheduleSpans);
  for (const instruction of instructions ?? []) {
    // Selected opaque advice owns source without claiming its contents were
    // understood. Its evidence must not erase the graph's opaque boundary.
    if (instruction.coding?.code || instruction.frames?.length)
      for (const evidence of instruction.evidence ?? []) understood.push(...evidence.spans);
  }
  const connectors = selectedConnectorRanges(input, evidence);
  for (const opaque of opaqueSpans) {
    const fragments = uncoveredSourceRanges(opaque, understood);
    for (const fragment of fragments) {
      const trimmed = trimOpaqueSpan(input, fragment.start, fragment.end, connectors);
      if (trimmed) pushOpaqueSpan(result, trimmed);
    }
  }
  return joinAdjoiningOpaqueSpans(input, result, instructions);
}

/** "until gone" left unread is one phrase, even when its two words were set
 * aside by different readers. A free-text row that quoted only part follows it. */
function joinAdjoiningOpaqueSpans(
  input: string, spans: CanonicalSourceSpan[], instructions: readonly CanonicalAdditionalInstructionExpr[] | undefined
): CanonicalSourceSpan[] {
  if (spans.length < 2) return spans;
  const ordered = spans.slice().sort((left, right) => left.start - right.start || left.end - right.end);
  const result: CanonicalSourceSpan[] = [];
  const isConnector = (span: CanonicalSourceSpan) => ACTION_DISCOURSE_CONNECTORS.has(span.text.trim().toLowerCase());
  for (const span of ordered) {
    const previous = result[result.length - 1];
    const gap = previous && previous.end <= span.start ? input.slice(previous.end, span.start) : undefined;
    if (gap === undefined || !/^[ \t]+$/u.test(gap) || isConnector(previous) || isConnector(span)) { result.push(span); continue; }
    const joined = { start: previous.start, end: span.end, text: input.slice(previous.start, span.end) };
    for (const row of instructions ?? []) {
      if (row.coding?.code || row.frames?.length || row.text !== previous.text && row.text !== span.text) continue;
      row.text = joined.text;
      row.evidence = row.evidence?.map(item => ({ ...item, spans: [{ ...joined }] }));
      break;
    }
    result[result.length - 1] = joined;
  }
  return result;
}

/** Project every action selected by the closed HPSG condition constituent. */
function conditionRelationsFromHpsgScopes(
  clause: CanonicalSigClause,
  input: string,
  actions: AdviceFrame[]
): CanonicalInstructionRelation[] {
  const result: CanonicalInstructionRelation[] = [];
  for (const scope of clause.instructionScopes ?? []) {
    const text = input.slice(scope.span.start, scope.span.end).trim();
    for (let target = 0; target < actions.length; target++) {
      const action = actions[target];
      if (action.span.start < scope.target.start || action.span.end > scope.target.end) continue;
      result.push({
        kind: scope.kind,
        toActionIndex: target,
        text,
        ...(scope.condition ? { condition: scope.condition } : {}),
        ...(scope.conditionTiming ? { conditionTiming: scope.conditionTiming } : {}),
        span: { ...scope.span }
      });
    }
  }
  return result;
}

export function refreshInstructionGraphDerivedState(
  graph: CanonicalInstructionGraph, selectedOpaqueSpans?: readonly CanonicalSourceSpan[],
  selectedGapSpans?: readonly TextRange[], procedureReference?: EmbeddedProcedureReference
): void {
  const previousActions = graph.relations?.length || graph.primaryOwnership ? graph.actions.slice() : undefined;
  graph.actions.sort((left, right) =>
    left.span.start - right.span.start || left.span.end - right.span.end
  );
  for (let index = 0; index < graph.actions.length; index += 1) {
    graph.actions[index].sequenceIndex = index;
  }
  if (previousActions) {
    const indices = new Map(graph.actions.map((action, index) => [action, index] as const));
    const ownership = graph.primaryOwnership;
    if (ownership?.administrationActionIndex !== undefined)
      ownership.administrationActionIndex = indices.get(previousActions[ownership.administrationActionIndex]);
    if (ownership?.dose) {
      const actionIndex = indices.get(previousActions[ownership.dose.actionIndex]);
      if (actionIndex !== undefined) ownership.dose.actionIndex = actionIndex;
      else delete ownership.dose;
    }
    for (const relation of graph.relations ?? []) {
      const target = indices.get(previousActions[relation.toActionIndex]);
      if (target !== undefined) relation.toActionIndex = target;
      if (relation.fromActionIndex !== undefined) {
        const source = indices.get(previousActions[relation.fromActionIndex]);
        if (source !== undefined) relation.fromActionIndex = source;
      }
    }
  }
  const opaqueSpans = graph.opaqueSpans ?? [];
  opaqueSpans.sort((left, right) => left.start - right.start || left.end - right.end);
  graph.opaqueSpans = opaqueSpans.length ? opaqueSpans : undefined;
  // Keep the supplied typed relation and its remapped endpoints. Normal
  // parsing also carries selected opaque proof, which is not an unowned gap.
  const preserved = graph.relations ?? [];
  let sourceOwners: TextRange[] | undefined;
  for (const relation of preserved)
    if (availableInstructionSourceSpan(relation.span, graph.sourceText.length))
      (sourceOwners ??= []).push(relation.span);
  if (selectedOpaqueSpans?.length) (sourceOwners ??= []).push(...selectedOpaqueSpans);
  if (selectedGapSpans?.length) (sourceOwners ??= []).push(...selectedGapSpans);
  const relations = buildInstructionRelations(
    graph.sourceText, graph.actions, opaqueSpans, graph.primaryAdministrationSpan, sourceOwners, preserved, procedureReference
  );
  for (const relation of preserved) {
    if (!relations.some(candidate =>
      candidate.kind === relation.kind && candidate.fromActionIndex === relation.fromActionIndex &&
      candidate.toActionIndex === relation.toActionIndex &&
      availableInstructionSourceSpan(candidate.span, graph.sourceText.length) &&
      availableInstructionSourceSpan(relation.span, graph.sourceText.length) &&
      candidate.span.start === relation.span.start && candidate.span.end === relation.span.end
    )) relations.push(relation);
  }
  graph.relations = relations.length ? relations : undefined;
  let remainingOpaqueSpans = opaqueSpans;
  if (opaqueSpans.length) {
    const owned: TextRange[] = [];
    for (const relation of relations) {
      if (availableInstructionSourceSpan(relation.span, graph.sourceText.length)) owned.push(relation.span);
    }
    if (owned.length) {
      remainingOpaqueSpans = [];
      for (const opaque of opaqueSpans) {
        // Several selected/derived relations may jointly own one opaque span.
        // Reuse source subtraction so only genuinely unknown fragments remain.
        const fragments = uncoveredSourceRanges(opaque, owned);
        if (fragments.length === 1 && fragments[0] === opaque) {
          remainingOpaqueSpans.push(opaque);
          continue;
        }
        for (const fragment of fragments) {
          const residual = trimOpaqueSpan(graph.sourceText, fragment.start, fragment.end);
          if (residual) pushOpaqueSpan(remainingOpaqueSpans, residual);
        }
      }
    }
  }
  graph.opaqueSpans = remainingOpaqueSpans.length ? remainingOpaqueSpans : undefined;
  graph.coverage = buildInstructionCoverage(graph.actions, relations, remainingOpaqueSpans);
}

function promoteDoseFromDefiningAction(
  clause: CanonicalSigClause,
  actions: AdviceFrame[],
  primaryAdministrationSpan: TextRange | undefined,
  options?: ParseOptions
): void {
  if (clause.dose?.value !== undefined || clause.dose?.range) return;
  let first: AdviceArgument["quantity"];
  for (const action of actions) {
    // A later procedure cannot donate its amount to the selected primary head.
    // Preserve the existing earlier preparation's dose ownership.
    if (primaryAdministrationSpan && action.span.start >= primaryAdministrationSpan.end) continue;
    if (action.polarity === AdvicePolarity.Negate ||
        !frameActionDefinition(action, options)?.definesDose) continue;
    const quantity = action.args.find(arg =>
      arg.role === AdviceArgumentRole.Amount && arg.quantity)?.quantity;
    if (!quantity) continue;
    if (!first) first = quantity;
    else if (quantity.value !== first.value || quantity.unit !== first.unit ||
        quantity.comparator !== first.comparator ||
        quantity.range?.low !== first.range?.low || quantity.range?.high !== first.range?.high) return;
  }
  if (!first) return;
  clause.dose = {
    value: first.value,
    range: first.range ? { ...first.range } : undefined,
    unit: first.unit,
    ...(first.comparator ? { comparator: first.comparator } : {})
  };
}

function canonicalPrimaryAdministrationSpan(
  clause: CanonicalSigClause,
  frames: readonly AdviceFrame[]
): TextRange | undefined {
  let methodSpan: TextRange | undefined;
  let methodSpanCount = 0;
  for (const evidence of clause.evidence) if (evidence.lexicalCategory === "method") {
    for (const span of evidence.spans) { methodSpan = span; methodSpanCount++; }
  }
  let semantic: AdviceFrame | undefined;
  for (const frame of frames) {
    if (frame.polarity === AdvicePolarity.Negate || !actionMatchesCanonicalMethod(frame, clause) ||
        methodSpanCount === 1 && methodSpan &&
        !(frame.span.start <= methodSpan.start && methodSpan.end <= frame.span.end)) continue;
    if (!semantic || frame.span.start < semantic.span.start ||
        frame.span.start === semantic.span.start && frame.span.end < semantic.span.end) semantic = frame;
  }
  if (semantic) {
    let best: TextRange | undefined;
    for (const evidence of clause.evidence) {
      if (evidence.lexicalCategory !== "method") continue;
      for (const span of evidence.spans) {
        if (span.start < semantic.span.start || semantic.span.end < span.end) continue;
        const candidate = { start: span.start, end: span.end };
        if (!best ||
            candidate.end - candidate.start < best.end - best.start ||
            candidate.end - candidate.start === best.end - best.start && candidate.start < best.start) {
          best = candidate;
        }
      }
    }
    return best ?? { start: semantic.span.start, end: semantic.span.end };
  }
  if (clause.method) for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== "method") continue;
    const span = evidence.spans[0];
    if (span) return { start: span.start, end: span.end };
  }
  // An omitted administration head still has its selected HPSG dose range.
  // Keep separate preparation before that range without assigning its action
  // or Site as the medication's primary owner.
  let doseSpan: TextRange | undefined;
  if (clause.dose) for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== "dose") continue;
    for (const span of evidence.spans) {
      if (frames.some(frame => frame.span.start < span.end && span.start < frame.span.end)) continue;
      if (doseSpan && (doseSpan.start !== span.start || doseSpan.end !== span.end)) return undefined;
      doseSpan = span;
    }
  }
  return doseSpan ? { start: doseSpan.start, end: doseSpan.end } : undefined;
}

/** Record the owner after HPSG/action promotion established the live dose. */
function doseDefiningPrimarySpan(
  clause: CanonicalSigClause,
  frames: readonly AdviceFrame[],
  options?: Pick<ParseOptions, "instructionActionMap">
): TextRange | undefined {
  // A standalone dose-defining preparation can supply the HPSG dose without
  // a method head. Record that existing owner while the live dose proves
  // the relationship; imported spanless graphs must not infer a deletion.
  if (!clause.dose) return undefined;
  let doseOwner: AdviceFrame | undefined;
  for (const frame of frames) {
    if (frame.polarity === AdvicePolarity.Negate ||
        !frameActionDefinition(frame, options)?.definesDose ||
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && quantityCoveredByDose(arg, clause.dose))) continue;
    if (doseOwner) return undefined;
    doseOwner = frame;
  }
  return doseOwner ? { start: doseOwner.span.start, end: doseOwner.span.end } : undefined;
}

/** The current indexed condition is part of coding evidence, while the original
 * action objects and source spans remain untouched for graph projection. */
function scopeAdviceCodingFrames(
  frames: readonly AdviceFrame[],
  relations: readonly CanonicalInstructionRelation[]
): readonly AdviceFrame[] {
  if (!relations.length) return frames;
  const scoped = frames.slice();
  for (const relation of relations) {
    const frame = scoped[relation.toActionIndex];
    const predicate = relation.condition && !("operator" in relation.condition) ? relation.condition : undefined;
    const body = predicate?.text ?? conditionRelationBody(relation.text ?? "", relation.kind);
    const args = body ? frame.args.slice() : frame.args;
    if (body) args.push(Object.assign({}, predicate ?? { role: AdviceArgumentRole.Condition, text: body },
      { relation: relation.kind, span: relation.span }));
    scoped[relation.toActionIndex] = Object.assign({}, frame, { relation: relation.kind, args });
  }
  return scoped;
}

/**
 * A coded bare style is a daughter of the selected explicit action when both
 * own the same complete nominal. Keep the qualifier on that argument instead
 * of inventing the advice template's implicit administration beside it.
 */
function attachSelectedAdviceManners(
  instructions: readonly CanonicalAdditionalInstructionExpr[],
  actionProgram: AdviceFrame[]
): CanonicalAdditionalInstructionExpr[] {
  const result = instructions.slice();
  const attached = new Set<CanonicalAdditionalInstructionExpr>();
  for (const instruction of instructions) {
    const coding = instruction.coding;
    const frame = instruction.frames?.length === 1 ? instruction.frames[0] : undefined;
    const argument = frame?.args.length === 1 ? frame.args[0] : undefined;
    if (!coding?.code || !frame || argument?.role !== AdviceArgumentRole.Free || !argument.conceptId ||
        argument.relation || argument.quantity || frame.relation || frame.modality ||
        frame.polarity === AdvicePolarity.Negate ||
        normalizedInstructionSurface(frame.sourceText) !== normalizedInstructionSurface(argument.text) ||
        !adviceTemplateRepresentedActions([frame], coding).length) continue;
    const matchesNominal = (part: AdviceArgument): boolean => part.role === AdviceArgumentRole.Object &&
      !hasAdviceArgumentFacts(part) &&
      normalizedInstructionSurface(part.text) === normalizedInstructionSurface(argument.text);
    const owners = actionProgram.filter(candidate =>
      candidate.predicate.display && candidate.span.start < frame.span.start && frame.span.end <= candidate.span.end &&
      candidate.polarity === frame.polarity && candidate.modality === frame.modality &&
      candidate.args.filter(matchesNominal).length === 1);
    if (owners.length !== 1) continue;
    const owner = owners[0];
    const rowIndex = result.findIndex(row => !row.coding?.code && row.frames?.length === 1 &&
      row.frames[0].predicate.lemma === owner.predicate.lemma &&
      row.frames[0].span.start === owner.span.start && row.frames[0].span.end === owner.span.end);
    // A method-only administration still owns its usual coded style. This
    // refinement requires an independently selected instruction occurrence.
    if (rowIndex < 0) continue;
    const argumentIndex = owner.args.findIndex(matchesNominal);
    const args = owner.args.slice();
    args[argumentIndex] = argument;
    const candidate = { ...owner, args };
    if (!composedCodedAdviceActions([candidate], coding).length) continue;
    args[argumentIndex] = {
      ...owner.args[argumentIndex], ...argument, role: AdviceArgumentRole.Manner, span: { ...frame.span },
      coding: { ...coding },
      i18n: { ...(coding.i18n ?? {}), ...(instruction.i18n ?? {}), ...(argument.i18n ?? {}) }
    };
    const selected = { ...owner, args };
    actionProgram[actionProgram.indexOf(owner)] = selected;
    result[rowIndex] = {
      ...result[rowIndex], frames: [selected],
      text: realizeInstructionAction(selected, "en"),
      i18n: { ...(result[rowIndex].i18n ?? {}), th: realizeInstructionAction(selected, "th") }
    };
    attached.add(instruction);
  }
  return result.filter(instruction => !attached.has(instruction));
}

/**
 * HPSG-composed instruction meaning is the source of truth for structurally
 * scoped advice coding. Preliminary phrase-level coding can carry an
 * incomplete directive (notably the positive half of a negative coordination).
 * Reconcile it BEFORE the FHIR projection, using the single advice matcher.
 */
function reconcileComposedAdviceCoding(
  clause: CanonicalSigClause,
  actionProgram: AdviceFrame[],
  input: string,
  sourceLocale: string
): void {
  if (!actionProgram.length) return;
  const relations = clause.instructionScopes?.length
    ? conditionRelationsFromHpsgScopes(clause, input, actionProgram) : undefined;
  const codingProgram = scopeAdviceCodingFrames(actionProgram, relations ?? []);
  const scopedGraph: CanonicalInstructionGraph | undefined = relations?.length
    ? { actions: actionProgram, relations, sourceText: input, sourceLocale } : undefined;
  const proven = matchComposedAdviceCodings(codingProgram, sourceLocale);
  const provenCodes = new Set(proven.map((definition) =>
    `${definition.coding?.system ?? SNOMED_SYSTEM}|${definition.coding?.code ?? ""}`
  ));
  const reconciled: CanonicalAdditionalInstructionExpr[] = [];
  for (const instruction of clause.additionalInstructions ?? []) {
    const coding = instruction.coding;
    // Some provisional advice frames rephrase a subordinate negative gerund
    // as a positive administration (e.g. "Take without chewing"). A matching
    // source-local, scoped negative action owns that ENTIRE original fragment,
    // so the provisional positive paraphrase is not an independent directive.
    // Preserve the original source and the composed negative graph action.
    const supersededLocalParaphrase = !coding?.code && Boolean(
      instruction.frames?.length && instruction.frames.every((provisional) =>
        provisional.polarity !== AdvicePolarity.Negate &&
        actionProgram.some((semantic) =>
          semantic.polarity === AdvicePolarity.Negate &&
          semantic.span.start === provisional.span.start &&
          semantic.span.end === provisional.span.end &&
          semantic.predicate.lemma !== provisional.predicate.lemma
        )
      )
    );
    if (supersededLocalParaphrase) continue;
    if (!coding?.code || !adviceCodingNeedsComposedScope(coding.system ?? SNOMED_SYSTEM, coding.code)) {
      // The selected indexed action head and valence refine provisional advice
      // frames here, before native projection. Imported current rows never run
      // this composition step; their supplied facts retain their own authority.
      let selected = instruction;
      if (instruction.frames?.length) {
        const frames: AdviceFrame[] = [];
        for (const frame of instruction.frames) {
          const semantic = actionProgram.find(candidate => {
            if (candidate === frame) return true;
            if (frame.modality !== undefined && candidate.predicate.lemma === frame.predicate.lemma &&
                candidate.polarity === frame.polarity && candidate.modality === frame.modality &&
                candidate.span.start === frame.span.start && candidate.span.end === frame.span.end)
              return preservesAdviceFrameFacts(frame, candidate);
            if (coding?.code || frame.predicate.display !== undefined || frame.predicate.realizer !== undefined ||
                frame.predicate.realizerConfig !== undefined || frame.predicate.codings?.length ||
                frame.predicate.i18n || frame.predicate.semanticComponents?.length ||
                frame.span.end > candidate.span.end ||
                !preservesAdviceFrameFacts(frame, candidate)) return false;
            let selectedStart = frame.span.start;
            if (candidate.span.start > selectedStart) {
              const prefix = frame.sourceText.slice(0, candidate.span.start - selectedStart);
              const consumed = leadingStructuralConnectorLength(prefix);
              if (!consumed || prefix.slice(consumed).trim()) return false;
              selectedStart = candidate.span.start;
            }
            // An implicit adjunct is its own source occurrence. An explicit
            // modal directive can own that complete adjunct, while a quantified
            // enclosing administration cannot absorb an independent instruction.
            const modalAdjunctOwner = frame.modality === undefined && candidate.modality !== undefined &&
              candidate.predicate.lemma === frame.predicate.lemma && candidate.span.end === frame.span.end &&
              candidate.args.length === frame.args.length &&
              !candidate.args.some(argument => argument.role === AdviceArgumentRole.Amount);
            if (candidate.span.start !== selectedStart && !modalAdjunctOwner) return false;
            const definition = frameActionDefinition(candidate);
            if (!definition || !candidate.predicate.display) return false;
            // A longer indexed head can supersede the legacy short predicate,
            // but only the unique selected canonical occurrence may refine it.
            if (actionProgram.some(other => other !== candidate && other.predicate.display &&
                other.span.start <= selectedStart && frame.span.end <= other.span.end &&
                other.predicate.semanticClass === frame.predicate.semanticClass &&
                other.polarity === frame.polarity && (frame.modality === undefined || other.modality === frame.modality))) return false;
            // The selected valence may divide a provisional nominal into Site,
            // Material and Time; the shared fact owner has preserved its typed facts.
            return true;
          }) ?? frame;
          if (frames.indexOf(semantic) < 0) frames.push(semantic);
        }
        if (frames.length !== instruction.frames.length || frames.some((frame, index) => frame !== instruction.frames![index])) {
          selected = { ...instruction, frames };
          const previous = instruction.frames.length === 1 ? instruction.frames[0] : undefined;
          const refined = frames.length === 1 ? frames[0] : undefined;
          if (previous && refined && previous.modality === undefined && refined.modality !== undefined &&
              refined.span.start <= previous.span.start && previous.span.end <= refined.span.end) {
            // The same selected native directive that supplies the newly owned
            // modality also supplies its complete standard-field wording.
            const source = refined.sourceText.trim();
            if (source) selected.text = source.charAt(0).toUpperCase() + source.slice(1);
          }
        }
      }
      if (!coding?.code && selected.frames?.length) {
        const scopedFrames = relations?.length
          ? scopeAdviceCodingFrames(selected.frames, conditionRelationsFromHpsgScopes(clause, input, selected.frames))
          : selected.frames;
        const definitions = matchComposedAdviceCodings(scopedFrames, sourceLocale);
        if (!definitions.length) { reconciled.push(selected); continue; }
        const coded: CanonicalAdditionalInstructionExpr[] = [];
        const covered = new Set<AdviceFrame>();
        for (const definition of definitions) {
          if (!definition.coding?.code) continue;
          const supporting = composedCodedAdviceActions(scopedFrames, definition.coding, sourceLocale);
          const frames = selected.frames.filter((_, index) => supporting.indexOf(scopedFrames[index]) >= 0);
          if (!frames.length) continue;
          // A bare warning code still applies to the action. Its labels
          // cannot replace a complete row that also owns the cadence.
          const timed = frames.length === 1 && selected.frames.length === 1 &&
            selected.text === frames[0].sourceText && selectedProhibitionCadence(frames[0]);
          coded.push({
            ...selected,
            frames,
            text: timed ? selected.text : definition.text ?? selected.text,
            i18n: !timed && definition.i18n ? { ...selected.i18n, ...definition.i18n } : selected.i18n,
            coding: { ...definition.coding, i18n: definition.i18n ? { ...definition.i18n } : undefined }
          });
          for (const frame of frames) covered.add(frame);
        }
        if (coded.length) {
          if (coded.length === 1 && covered.size === selected.frames.length) {
            reconciled.push(coded[0]);
            continue;
          }
          // Every coding owns its exact selected occurrences. Emit it at its
          // first supporting frame, retaining uncovered siblings in source order.
          for (const frame of selected.frames) {
            if (covered.has(frame)) {
              for (const instruction of coded) if (instruction.frames![0] === frame) reconciled.push(instruction);
            } else reconciled.push({
              text: realizeInstructionAction(frame, "en", scopedGraph),
              frames: [frame]
            });
          }
          continue;
        }
      }
      reconciled.push(selected);
      continue;
    }
    // Preserve source and the correctly scoped predicate rather than retaining
    // the preliminary parser's misleading positive-coded paraphrase.
    const semantic = actionProgram.find((frame) =>
      instruction.frames?.some((candidate) =>
        frame.span.start < candidate.span.end &&
        candidate.span.start < frame.span.end &&
        frame.predicate.lemma === candidate.predicate.lemma
      )
    );
    const codingSemantic = semantic && codingProgram[actionProgram.indexOf(semantic)];
    if (provenCodes.has(`${coding.system ?? SNOMED_SYSTEM}|${coding.code}`) &&
        (!semantic || codingSemantic === semantic ||
          composedCodedAdviceActions(codingProgram, coding, sourceLocale).indexOf(codingSemantic!) >= 0)) {
      reconciled.push(instruction);
      continue;
    }
    // A locally parsed clinical qualifier may have a complete typed
    // AdviceFrame even when it is NOT a standalone procedural graph action
    // (slowly, empty-stomach, drowsiness). Absence from the procedural graph
    // is not evidence that its original, structurally parsed coding was false.
    // Only a real overlapping composed action can supersede that candidate.
    if (!semantic) { reconciled.push(instruction); continue; }
    // An opaque nominal in a larger action cannot disprove the same local
    // constituent's typed lexical coding. Only a changed/scoped meaning may
    // replace it with the whole action and its independent medication amount.
    const retainsTypedNominal = instruction.frames?.some(provisional => {
      const argument = provisional.args.length === 1 ? provisional.args[0] : undefined;
      return argument?.conceptId && argument.normalized && provisional.polarity === semantic.polarity &&
        provisional.modality === semantic.modality && (provisional.relation === codingSemantic!.relation ||
          !provisional.relation && codingSemantic!.args.some(arg => arg.role === AdviceArgumentRole.Time &&
            arg.relation === codingSemantic!.relation && arg.span && arg.span.start >= provisional.span.end)) &&
        semantic.span.start <= provisional.span.start && provisional.span.end <= semantic.span.end &&
        semantic.args.some(candidate => !candidate.conceptId && (
          candidate.role === AdviceArgumentRole.Object && (candidate.normalized === argument.normalized ||
            // The action may include its measured amount in the object.
            // Remove only that exact occurrence when comparing a coded qualifier.
            semantic.args.some(amount => amount.role === AdviceArgumentRole.Amount && amount.span &&
              amount.span.end <= provisional.span.start &&
              normalizedInstructionSurface(candidate.text) === normalizedInstructionSurface(amount.text + " " + argument.text))) ||
          // "meals and plenty of water": the unread whole ends with this drink.
          candidate.role === argument.role && provisional.span.end === semantic.span.end &&
            candidate.text.slice(-provisional.sourceText.length) === provisional.sourceText));
    });
    if (retainsTypedNominal) { reconciled.push(instruction); continue; }
    reconciled.push({
      ...instruction,
      text: realizeInstructionAction(semantic, "en", scopedGraph),
      i18n: { ...(instruction.i18n ?? {}), th: realizeInstructionAction(semantic, "th", scopedGraph) },
      coding: undefined,
      frames: [semantic]
    });
  }
  for (const definition of proven) {
    const coding = definition.coding;
    if (!coding?.code) continue;
    if (reconciled.some((instruction) =>
      instruction.coding?.code === coding.code &&
      (instruction.coding?.system ?? SNOMED_SYSTEM) === (coding.system ?? SNOMED_SYSTEM)
    )) continue;
    reconciled.push({
      text: definition.text,
      i18n: definition.i18n ? { ...definition.i18n } : undefined,
      coding: {
        ...definition.coding,
        i18n: definition.i18n ? { ...definition.i18n } : undefined
      }
    });
  }
  // Empty reconciliation is still a semantic change: the only preliminary
  // "Take without chewing" frame may have been superseded by a true negated
  // subordinate action. Do not preserve that invalid positive instruction.
  if (reconciled.length || clause.additionalInstructions?.length) {
    clause.additionalInstructions = attachSelectedAdviceManners(reconciled, actionProgram);
  }
}

export function buildInstructionGraph(
  input: string,
  clause: CanonicalSigClause,
  options?: ParseOptions,
  semanticOwnershipRanges?: readonly TextRange[],
  proceduralProgram?: InstructionActionProgram
): CanonicalInstructionGraph | undefined {
  // Finalization owns the fields it extends and reorders; HPSG retains its frames.
  const program = proceduralProgram ?? parseInstructionActionProgram(input, 0, options);
  const fullInputFrames = proceduralProgram
    ? program.frames.map(frame => ({ ...frame, args: frame.args.slice(), span: { ...frame.span } }))
    : program.frames;
  for (const instruction of clause.additionalInstructions ?? []) {
    for (const frame of instruction.frames ?? []) {
      pushActionIfUnique(fullInputFrames, { ...frame, args: frame.args.slice(), span: { ...frame.span } }, false);
    }
  }
  const actions: AdviceFrame[] = [];
  // A selected opaque instruction owns its complete source, including
  // any Activity noun whose surface could otherwise recover a command.
  let selectedOpaqueSpans = program.opaqueSpans;
  let nominalRanges: TextRange[] | undefined;
  for (const row of clause.additionalInstructions ?? []) {
    if (row.coding?.code || row.frames?.length) continue;
    for (const item of row.evidence ?? []) {
      if (item.lexicalCategory !== "instruction" || item.clinicalKind !== "unresolved") continue;
      const span = item.spans[0];
      if (item.spans.length === 1 && span.text === row.text && span.text === input.slice(span.start, span.end)) {
        selectedOpaqueSpans = [...selectedOpaqueSpans ?? [], span];
        (nominalRanges ??= []).push(span);
      }
    }
  }
  // Finalization extends its output list; the cached HPSG selection stays owned
  // by its source program, including when that program contains no frames.
  const opaqueSpans: CanonicalSourceSpan[] = selectedOpaqueSpans?.slice() ?? [];
  const sourceLocale = medicationSourceLocale(input, options?.locale);
  reconcileComposedAdviceCoding(clause, fullInputFrames, input, sourceLocale);
  let primaryAdministrationSpan = canonicalPrimaryAdministrationSpan(clause, fullInputFrames);
  // A source noun between the typed administration head and its matching
  // amount belongs to that primary action's object slot. It is still retained
  // verbatim by clause.rawText and graph.sourceText, but must not be promoted
  // into an independent later instruction merely because medication identity
  // is outside Dosage semantics.
  const primaryObjectGap = (() => {
    if (!primaryAdministrationSpan || !clause.dose) return undefined;
    let owner: AdviceFrame | undefined;
    let amount: AdviceArgument | undefined;
    for (const frame of fullInputFrames) {
      if (frame.polarity === AdvicePolarity.Negate ||
          !actionMatchesCanonicalMethod(frame, clause) ||
          frame.span.start > primaryAdministrationSpan.start ||
          primaryAdministrationSpan.end > frame.span.end) continue;
      const candidateAmount = frame.args.find((arg) =>
        arg.span && quantityCoveredByDose(arg, clause.dose)
      );
      if (!candidateAmount) continue;
      if (!owner || frame.span.start < owner.span.start ||
          frame.span.start === owner.span.start && frame.span.end < owner.span.end) {
        owner = frame;
        amount = candidateAmount;
      }
    }
    if (!owner || !amount?.span || amount.span.start < primaryAdministrationSpan.end) return undefined;
    // A counted determiner qualifying exactly the selected amount belongs
    // to that dose. Keep independently named objects on the action.
    if (amount.span.start > primaryAdministrationSpan.end && owner.args.length > 1) {
      const object = owner.args.find(arg => arg.role === AdviceArgumentRole.Object && !arg.conceptId && !arg.relation);
      const noun = object && getInstructionActionLocaleAdapter(sourceLocale).countedObjectNominal?.(object.text);
      if (object && noun?.determiner === "additional" && noun.head === amount.text) {
        clause.dose.supplemental = true;
        owner.args.splice(owner.args.indexOf(object), 1);
      }
    }
    return {
      start: primaryAdministrationSpan.end,
      end: amount.span.start,
      owner
    };
  })();
  let selectedSourceOwners: TextRange[] | undefined = clause.instructionScopes?.map(scope => scope.span);
  if (selectedOpaqueSpans?.length) (selectedSourceOwners ??= []).push(...selectedOpaqueSpans);
  let procedureSequences: Array<{ procedure: AdviceFrame; connector: TextRange; lemma: string }> | undefined;
  if (program.interleavedCadences) for (const [procedure, cadence] of program.interleavedCadences) {
    const continuation = cadence.measuredReference?.continuation;
    if (!continuation) continue;
    (selectedSourceOwners ??= []).push(continuation.span);
    (procedureSequences ??= []).push({ procedure, connector: continuation.span, lemma: continuation.lemma });
  }
  const temporalEndpoints = new Set<AdviceFrame>();
  // An action with its own relative clock retains a temporal edge even
  // when the other endpoint is a clock instead of another action.
  if (program.relativeClocks) for (const frame of program.relativeClocks.keys()) temporalEndpoints.add(frame);
  for (const relation of buildInstructionRelations(
    input, fullInputFrames, [], primaryAdministrationSpan, selectedSourceOwners
  )) {
    if (relation.fromActionIndex === undefined || !relationHasSemanticClass(relation.kind, "temporal")) continue;
    temporalEndpoints.add(fullInputFrames[relation.fromActionIndex]);
    temporalEndpoints.add(fullInputFrames[relation.toActionIndex]);
  }
  const ownsTemporalEdge = (frame: AdviceFrame): boolean => {
    for (const endpoint of temporalEndpoints) {
      if (endpoint && endpoint.predicate.lemma === frame.predicate.lemma &&
          endpoint.span.start < frame.span.end && frame.span.start < endpoint.span.end) return true;
    }
    return false;
  };
  // Fragment recovery can begin inside a selected action's negator, modal,
  // material nominal or governed activity. The whole-input frame owns that scope.
  const selectedSourceAction = (fragment: AdviceFrame): AdviceFrame => {
    let selected: AdviceFrame | undefined;
    for (const candidate of fullInputFrames) {
      if (candidate.span.start > fragment.span.start || fragment.span.end > candidate.span.end) continue;
      if (candidate.predicate.lemma !== fragment.predicate.lemma && !candidate.args.some(argument => {
        if (argument.role === AdviceArgumentRole.Activity && argument.span &&
            (argument.relation === AdviceRelation.Without ||
             relationHasGrammarFeature(argument.relation ?? candidate.relation, "activityFallback")))
          return argument.span.start <= fragment.span.start && fragment.span.end <= argument.span.end;
        const material = argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material ||
          argument.role === AdviceArgumentRole.Destination && relationHasSemanticClass(argument.relation, "accompaniment");
        if (!material || !argument.span || argument.span.start > fragment.span.start ||
            fragment.span.start >= argument.span.end) return false;
        const materialEnd = argument.span.end;
        let end = fragment.span.end;
        // Recovery may carry the selected material's separate adjuncts. Each
        // suffix must be the same owned argument, with no unowned source gap.
        while (end > materialEnd) {
          if (!input.slice(materialEnd, end).trim()) return true;
          const tail = fragment.args.find(part => part.span &&
            part.span.start >= materialEnd && part.span.start < part.span.end &&
            part.span.end <= end && !input.slice(part.span.end, end).trim() &&
            candidate.args.some(owned => sameAdviceArgumentMeaning(part, owned)));
          if (!tail?.span) return false;
          end = tail.span.start;
        }
        return true;
      })) continue;
      if (selected) return fragment;
      selected = candidate;
    }
    return selected ?? fragment;
  };
  const recoveryRanges = semanticSourceSpans(clause);
  if (selectedOpaqueSpans?.length) for (let index = recoveryRanges.length - 1; index >= 0; index--) {
    const range = recoveryRanges[index];
    recoveryRanges.splice(index, 1, ...uncoveredSourceRanges(range, selectedOpaqueSpans)
      .map(fragment => ({ ...fragment, kind: range.kind })));
  }
  for (const range of recoveryRanges) {
    // The original program has these exact offsets and explicit locale. Its
    // graph-owned copies can be refined below without rewriting HPSG frames.
    const parsed = proceduralProgram && options?.locale && range.start === 0 && range.end === input.length
      ? proceduralProgram.frames.map(frame => ({ ...frame, args: frame.args.slice(), span: { ...frame.span } }))
      : parseInstructionActions(input.slice(range.start, range.end), range.start, options);
    const accepted: AdviceFrame[] = [];
    for (const recovered of parsed) {
      const frame = selectedSourceAction(recovered);
      if (range.kind === "instruction" && !frameIsProcedural(frame, options)) {
        continue;
      }
      if (pushActionIfUnique(actions, frame)) accepted.push(frame);
    }
    const instructionSource = range.kind === "instruction" ? trimOpaqueSpan(input, range.start, range.end) : undefined;
    const opaqueInstruction = instructionSource && (clause.additionalInstructions ?? []).some(instruction =>
      !instruction.coding?.code && !instruction.frames?.length &&
      instruction.text?.trim().toLocaleLowerCase("en") === instructionSource.text.toLocaleLowerCase("en"));
    // Recovering one action does not make the rest of an opaque row understood.
    if (range.kind === "workflow" || opaqueInstruction) {
      for (const opaque of actionSourceGaps(input, range, accepted)) pushOpaqueSpan(opaqueSpans, opaque);
    } else if (instructionSource && accepted.length === 0 &&
        actions.some(action => action.span.start < range.end && range.start < action.span.end)) {
      pushOpaqueSpan(opaqueSpans, instructionSource);
    }
  }
  let recoveryLeftovers = clause.leftovers;
  if (selectedOpaqueSpans?.length) {
    recoveryLeftovers = [];
    for (const span of clause.leftovers) for (const range of uncoveredSourceRanges(span, selectedOpaqueSpans)) {
      const fragment = trimOpaqueSpan(input, range.start, range.end);
      if (fragment) recoveryLeftovers.push(fragment);
    }
  }
  for (const span of recoveryLeftovers) {
    if (primaryObjectGap &&
        primaryObjectGap.start <= span.start && span.end <= primaryObjectGap.end &&
        primaryObjectGap.owner.span.start <= span.start && span.end <= primaryObjectGap.owner.span.end) {
      continue;
    }
    const accepted: AdviceFrame[] = [];
    for (const recovered of proceduralFramesFromSpan(input, span, options)) {
      const frame = selectedSourceAction(recovered);
      if (pushActionIfUnique(actions, frame)) accepted.push(frame);
    }
    if (accepted.length) {
      const synthetic: SemanticSourceSpan = {
        start: span.start,
        end: span.end,
        kind: "workflow"
      };
      for (const opaque of actionSourceGaps(input, synthetic, accepted)) {
        pushOpaqueSpan(opaqueSpans, opaque);
      }
    } else if (opaqueTextIsMeaningful(span.text)) {
      pushOpaqueSpan(opaqueSpans, span);
    }
  }
  for (const frame of fullInputFrames) {
    // A provisional head inside the nominal can extend beyond it by
    // borrowing a following weekday or accompaniment.
    if (nominalRanges?.some(span => span.start <= frame.span.start && frame.span.start < span.end)) continue;
    if (semanticOwnershipRanges?.some((range) =>
      range.start <= frame.span.start && frame.span.end <= range.end
    )) continue;
    if (
      primaryObjectGap?.owner === frame && clause.dose?.supplemental ||
      frameIsProcedural(frame, options) ||
      frameIsSecondaryAdministration(frame, clause, options, primaryAdministrationSpan) ||
      frameIsPrimaryAdministrationWithExtraMeaning(frame, clause, options) ||
      ownsTemporalEdge(frame)
    ) {
      pushActionIfUnique(actions, frame);
    }
  }
  const selectedMethodSpan = primaryAdministrationSpan;
  for (let index = actions.length - 1; index >= 0; index -= 1) {
    const { span } = actions[index];
    // A secondary action reading inside a selected method's lexical span
    // belongs to that method. It cannot become another step in the workflow.
    if (selectedMethodSpan && selectedMethodSpan.start < span.start &&
        span.end <= selectedMethodSpan.end && clause.evidence.some(evidence =>
          evidence.lexicalCategory === "method" && evidence.spans.some(method =>
            method.start === selectedMethodSpan.start && method.end === selectedMethodSpan.end))) {
      actions.splice(index, 1);
      continue;
    }
    // An action noun fully contained by a selected indication does
    // not contribute a separate directive. A directive outside the
    // indication keeps its independently selected arguments.
    if (clause.prn?.enabled && !actions[index].args.length && clause.evidence.some(evidence =>
        evidence.lexicalCategory === "prn" && evidence.spans.some(reason =>
          reason.start < span.start && span.end <= reason.end))) {
      actions.splice(index, 1);
      continue;
    }
    // The closed HPSG antecedent owns its activities; only its separate
    // consequent contributes commanded actions to the instruction graph.
    if (clause.instructionScopes?.some(scope =>
      scope.span.start <= actions[index].span.start && actions[index].span.end <= scope.span.end
    )) {
      actions.splice(index, 1);
      continue;
    }
    // "Except dialysis days" names the excluded days; it directs nothing itself.
    if (clause.clinicalAdjuncts?.evidence?.some(item => /^hpsg\.lex\.(?:clinical\.calendar-exclusion|condition\.registeredActivityDay)/u.test(item.rule) &&
        item.spans.some(range => range.start < span.start && span.end <= range.end))) {
      actions.splice(index, 1);
      continue;
    }
    const definition = frameActionDefinition(actions[index], options);
    const participatesInProcedureSequence = Boolean(
      definition?.procedural &&
      actions.some((candidate, candidateIndex) =>
        candidateIndex !== index &&
        candidate.polarity !== AdvicePolarity.Negate &&
        frameActionDefinition(candidate, options)?.procedural
      )
    );
    const redundantCanonicalAdministration = Boolean(
      definitionCanRepresentPrimaryAdministration(definition) &&
      actions[index].modality === undefined &&
      !participatesInProcedureSequence &&
      primaryActionCoveredByCanonicalClause(actions[index], actions, clause)
    );
    if (
      !(primaryObjectGap?.owner === actions[index] && clause.dose?.supplemental) &&
      !ownsTemporalEdge(actions[index]) && (
        redundantCanonicalAdministration ||
        actionContainedInCanonicalSite(actions[index], clause) ||
        // A procedural step remains part of a multi-action workflow even
        // when its verb also supplies the canonical administration method.
        // Removing it would turn "crush, mix, swallow" into a program that
        // never administers its prepared medicine.
        (!participatesInProcedureSequence &&
          actionDominatedByCanonicalMethod(actions[index], clause, options, primaryAdministrationSpan))
      )
    ) {
      actions.splice(index, 1);
    }
  }
  if (!actions.length && !opaqueSpans.length) return undefined;
  promoteDoseFromDefiningAction(clause, actions, primaryAdministrationSpan, options);
  attachDoseToNearestAction(actions, clause, input, options);
  primaryAdministrationSpan ??= doseDefiningPrimarySpan(clause, actions, options);
  // HPSG evidence can own the entire ", but <instruction>" span while the
  // action frame correctly begins at the verb. Retain the closed-class
  // discourse daughter separately so graph realization does not turn
  // contrast into temporal sequence. This bounded scan runs only when a
  // surviving post-administration action exists.
  if (primaryAdministrationSpan) {
    const ordered = actions.slice().sort((left, right) => left.span.start - right.span.start);
    let floor = primaryAdministrationSpan.end;
    for (const action of ordered) {
      if (action.span.start < primaryAdministrationSpan.end) {
        floor = Math.max(floor, action.span.end);
        continue;
      }
      const connector = trailingDiscourseConnectorSpan(input, floor, action.span.start);
      if (connector) pushOpaqueSpan(opaqueSpans, connector);
      floor = Math.max(floor, action.span.end);
    }
  }
  const procedureGap = actions.length > 1 && primaryAdministrationSpan && (clause.schedule?.evidence?.length || clause.prn?.enabled)
    ? procedureGapAfterPrimary(actions, primaryAdministrationSpan, input.length, options,
        clause.prn?.enabled ? program : undefined) : undefined;
  const postfixPatientScopes = clause.patientInstruction ? clause.instructionScopes?.filter(scope =>
    scope.target.end <= scope.span.start && actions.some(action =>
      scope.target.start <= action.span.start && action.span.end < scope.target.end)) : undefined;
  const scheduleSpans = opaqueSpans.length || procedureGap || postfixPatientScopes?.length
    ? selectedScheduleSpans(input, clause.schedule) : undefined;
  let betweenProcedureActions = procedureGap && scheduleSpans?.filter(span =>
    procedureGap.start <= span.start && span.end <= procedureGap.end);
  let procedureReference: EmbeddedProcedureReference | undefined;
  // An admitted indication already owns its words in this gap. The authored
  // connector can relate the procedure and its sequel independently.
  if (procedureGap && clause.prn?.enabled) for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== "prn") continue;
    for (const span of evidence.spans) {
      if (procedureGap.start <= span.start && span.end <= procedureGap.end &&
          span.text === input.slice(span.start, span.end)) {
        (betweenProcedureActions ??= []).push(span);
        if (procedureGap.procedureReference && procedureGap.procedureReference.reference.span.end <= span.start) {
          procedureReference = procedureGap.procedureReference;
        }
      }
    }
  }
  const reconciledOpaque = reconcileOpaqueWithSemanticCoverage(
    // Unresolved clinical wording was not understood, so it stays readable in
    // saved forms instead of disappearing beside the structured suggestion.
    input, opaqueSpans, actions, clause.additionalInstructions,
    clause.clinicalAdjuncts?.localRanges?.filter(range => !clause.clinicalAdjuncts!.evidence?.some(item =>
      item.clinicalKind === "unresolved" &&
      item.spans.some(span => span.start === range.start && span.end === range.end))),
    clause.evidence, scheduleSpans);
  const connectorSpans = selectedConnectorRanges(input, clause.evidence).filter(span => opaqueTextIsMeaningful(span.text));
  const graph: CanonicalInstructionGraph = {
    actions,
    primaryAdministrationSpan,
    opaqueSpans: reconciledOpaque.length ? reconciledOpaque : undefined,
    connectorSpans: connectorSpans.length ? connectorSpans : undefined,
    sourceText: input,
    sourceLocale
  };
  const selectedRelations = conditionRelationsFromHpsgScopes(clause, input, actions);
  if (procedureSequences) for (const { procedure, connector, lemma } of procedureSequences) {
    const from = actions.findIndex(action => selectedAdviceFrameMatchesGraph(procedure, action));
    const to = actions.findIndex(action => action.span.start === connector.end &&
      action.predicate.lemma === lemma);
    if (from >= 0 && to >= 0) selectedRelations.push({
      kind: AdviceRelation.Then, fromActionIndex: from, toActionIndex: to, span: connector,
      text: input.slice(connector.start, connector.end).trim()
    });
  }
  graph.relations = selectedRelations.length ? selectedRelations : undefined;
  refreshInstructionGraphDerivedState(graph, selectedOpaqueSpans, betweenProcedureActions, procedureReference);
  // Source-selected rows may include structural daughters between their frames.
  // Carry the proved occurrence through the existing row coverage codec, rather
  // than asking each locale or imported view to recognize those words again.
  let source: string | undefined;
  let connectors: TextRange[] | undefined;
  let relationRows: Set<CanonicalAdditionalInstructionExpr> | undefined;
  for (const instruction of clause.additionalInstructions ?? []) {
    // A bare lexical qualifier can repeat the graph's selected external
    // relation. Reconcile its exact occurrence before native/wire projection;
    // coded, translated, framed and independently evidenced rows keep authority.
    if (!instruction.coding && !instruction.i18n && !instruction.frames?.length &&
        !instruction.evidence?.length && !instruction.unresolvedMaximum) {
      const relation = graph.relations?.find(item => item.fromActionIndex === undefined &&
        graph.actions[item.toActionIndex] && item.span && item.text === instruction.text);
      const range = relation?.span && instructionSourceRange(graph, instruction.text, source ??= input.toLocaleLowerCase("en"));
      if (range && range.start === relation!.span!.start && range.end === relation!.span!.end &&
          clause.evidence.some(item => item.lexicalCategory === "instruction" && item.spans.some(span => {
            if (input.slice(span.start, span.end) !== span.text) return false;
            const selected = trimOpaqueSpan(input, span.start, span.end);
            return selected?.start === range.start && selected.end === range.end && selected.text === instruction.text;
          }))) {
        (relationRows ??= new Set()).add(instruction);
        continue;
      }
    }
    if (instruction.coding?.code || !instruction.frames || instruction.frames.length < 2 ||
        instructionHasCompleteFrameEvidence(instruction)) continue;
    const indices = instruction.frames.map(frame =>
      graph.actions.findIndex(action => selectedAdviceFrameMatchesGraph(frame, action)));
    if (indices.some(index => index < 0)) continue;
    const range = instructionSourceRange(graph, instruction.text, source ??= input.toLocaleLowerCase("en"));
    if (!range) continue;
    const owned = indices.map(index => graph.actions[index].span);
    for (const relation of graph.relations ?? []) {
      if (relation.span && indices.indexOf(relation.toActionIndex) >= 0 &&
          (relation.fromActionIndex === undefined || indices.indexOf(relation.fromActionIndex) >= 0))
        owned.push(relation.span);
    }
    if (uncoveredSourceRanges(range, owned).some(part =>
        trimOpaqueSpan(input, part.start, part.end, connectors ??= selectedConnectorRanges(input, clause.evidence)))) continue;
    instruction.evidence = [{ rule: "instruction-graph.selected-source", lexicalCategory: "instruction",
      spans: instruction.frames.map(frame => ({ ...frame.span, text: frame.sourceText })) }];
  }
  if (relationRows) {
    const remaining = clause.additionalInstructions!.filter(instruction => !relationRows!.has(instruction));
    clause.additionalInstructions = remaining.length ? remaining : undefined;
  }
  // Selected advice already owns its complete typed action occurrence. A
  // separate patient-text projection is still needed for an unowned action
  // or a related program; supplied patient instructions remain unchanged.
  if (!clause.method && actions.some(action => !isInstructionGraphDisplayWarning(action) && (
    graph.relations?.length || !(clause.additionalInstructions ?? []).some(instruction =>
      instruction.frames?.some(frame => frame.span.start === action.span.start &&
        frame.span.end === action.span.end && sameTypedWarning(frame, action)))
  ))) {
    let firstStart = Math.min(...actions.map((action) => action.span.start));
    let lastEnd = Math.max(...actions.map((action) => action.span.end));
    for (const opaque of reconciledOpaque) {
      firstStart = Math.min(firstStart, opaque.start);
      lastEnd = Math.max(lastEnd, opaque.end);
    }
    for (const relation of graph.relations ?? []) {
      if (!relation.span) continue;
      firstStart = Math.min(firstStart, relation.span.start);
      lastEnd = Math.max(lastEnd, relation.span.end);
    }
    // Keep the authored action fragments and sequence marker here. A
    // schedule between their frames already has its own selected source.
    const exactProcedureText = betweenProcedureActions?.length
      ? patientTextOutsideSchedule(input, { start: firstStart, end: lastEnd }, betweenProcedureActions)
      : input.slice(firstStart, lastEnd).trim();
    if (exactProcedureText) clause.patientInstruction = exactProcedureText;
  }
  if (postfixPatientScopes?.length && scheduleSpans?.length && clause.patientInstruction) {
    const patientScope = postfixPatientScopes.find(scope =>
      input.slice(scope.target.start, scope.span.end).trim() === clause.patientInstruction);
    const patientRange = patientScope && { start: patientScope.target.start, end: patientScope.span.end };
    const cadences = patientRange && scheduleSpans.filter(span =>
      patientRange.start <= span.start && span.end <= patientRange.end &&
      postfixPatientScopes.some(scope => scope.target.start <= span.start && span.end <= scope.target.end));
    if (patientRange && cadences?.length) {
      // Reuse exact source-fragment projection: the main cadence is already
      // represented, while action, condition and any unknown wording remain.
      clause.patientInstruction = patientTextOutsideSchedule(input, patientRange, cadences);
    }
  }
  graph.primaryOwnership = inferPrimaryOwnership(graph, clause, options);
  return graph;
}


/** Explicit action precedence shared by technique selection and realization.
 * After reverses the relation endpoints; unrelated actions keep source order. */
function instructionGraphTemporalOrder(graph: CanonicalInstructionGraph) {
  let edges: Map<number, number[]> | undefined;
  let primaryOrders: Map<number, number> | undefined;
  let primaryRelations: Set<CanonicalInstructionRelation> | undefined;
  let primaryHasAction: boolean | undefined;
  let differsFromSource = false;
  for (const relation of graph.relations ?? []) {
    if (relation.kind !== AdviceRelation.After && relation.kind !== AdviceRelation.Before &&
        relation.kind !== AdviceRelation.Then) continue;
    if (relation.fromActionIndex === undefined) {
      const primary = graph.primaryAdministrationSpan;
      const action = graph.actions[relation.toActionIndex];
      if (!primary || !action || !relation.span ||
          relation.span.start !== action.span.end || relation.span.end !== primary.start) continue;
      primaryHasAction ??= graph.actions.some(candidate =>
        candidate.span.start < primary.end && primary.start < candidate.span.end);
      if (primaryHasAction ||
          directPrimaryEventRelation(graph.sourceText, action, primary) !== relation.kind ||
          resolveActionRelationSurface(relation.text?.trim() ?? "") !== relation.kind) continue;
      (primaryOrders ??= new Map()).set(relation.toActionIndex, relation.kind === AdviceRelation.After ? 1 : -1);
      (primaryRelations ??= new Set()).add(relation);
      continue;
    }
    const from = relation.kind === AdviceRelation.After ? relation.toActionIndex : relation.fromActionIndex;
    const to = relation.kind === AdviceRelation.After ? relation.fromActionIndex : relation.toActionIndex;
    edges ??= new Map();
    const targets = edges.get(from) ?? [];
    targets.push(to); edges.set(from, targets);
    if (graph.actions[from]?.span.start >= graph.actions[to]?.span.start) differsFromSource = true;
  }
  if (!edges && !primaryOrders) return undefined;
  const temporalEdges = edges ?? new Map<number, number[]>();
  const precedes = (from: number, to: number): boolean => {
    const targets = temporalEdges.get(from);
    if (!targets?.length) return false;
    const pending = targets.slice();
    const visited = new Set<number>();
    while (pending.length) {
      const next = pending.pop()!;
      if (next === to) return true;
      if (visited.has(next)) continue;
      visited.add(next); pending.push(...(temporalEdges.get(next) ?? []));
    }
    return false;
  };
  return { edges: temporalEdges, differsFromSource, primaryRelations,
    compareWithPrimary(index: number): number { return primaryOrders?.get(index) ?? 0; },
    compare(from: number, to: number): number {
    const before = precedes(from, to);
    const after = precedes(to, from);
    return before === after ? 0 : before ? -1 : 1;
  } };
}

function techniqueRecipientConcept(text: string) {
  const exact = resolveMedicationInstructionConcept(text);
  if (exact) return exact;
  const nominal = withoutBodySiteNominalArticles(text);
  return nominal === text ? undefined : resolveMedicationInstructionConcept(nominal);
}

/** An explicit procedure recipient must agree with the administration's
 * complete anatomy; a declared site reference inherits that selected target. */
function techniqueRecipientMatches(arg: AdviceArgument, site: CanonicalSigClause["site"]): boolean {
  if (arg.relation && !relationHasSemanticClass(arg.relation, "locative")) return false;
  const recipientText = arg.text || arg.normalized || (arg.coding && getBodySiteText(arg.coding));
  const targetText = site?.text || (site?.coding && getBodySiteText(site.coding));
  const recipient = recipientText ? resolveBodySitePhrase(recipientText) : undefined;
  const target = targetText ? resolveBodySitePhrase(targetText) : undefined;
  const selectedCoding = arg.coding ?? arg.codings?.[0];
  const concept = recipientText ? techniqueRecipientConcept(recipientText)
    : arg.conceptId ? getMedicationInstructionConcept(arg.conceptId)
      : selectedCoding?.system && selectedCoding.code
        ? getMedicationInstructionConcept(selectedCoding.code, selectedCoding.system) : undefined;
  const conceptReference = concept?.administrationSiteReference &&
    (!arg.conceptId || arg.conceptId === concept.code) &&
    (!arg.normalized || techniqueRecipientConcept(arg.normalized) === concept) &&
    (!arg.coding || Boolean(arg.coding.system && arg.coding.code &&
      getMedicationInstructionConcept(arg.coding.code, arg.coding.system) === concept)) &&
    (!arg.codings?.length || arg.codings.every(coding => Boolean(coding.system && coding.code &&
      getMedicationInstructionConcept(coding.code, coding.system) === concept)));
  const siteReference = recipient?.definition?.administrationSiteReference &&
    recipient.features.kind === "nominal" && !recipient.features.qualifier &&
    !recipient.spatialRelation && !recipient.nominalModifiers?.length && !recipient.restrictions?.length &&
    (!arg.conceptId || arg.conceptId === recipient.canonical) &&
    (!arg.normalized || resolveBodySitePhrase(arg.normalized)?.canonical === recipient.canonical) &&
    !arg.coding && !arg.codings?.length;
  if (!arg.components?.length && (conceptReference || siteReference)) {
    const count = arg.administrationTargetCount ?? recipient?.definition?.administrationTargetCount;
    return count === undefined || Boolean(site) && normalizeAdministrationTargetCount(count) ===
      normalizeAdministrationTargetCount(site?.administrationTargetCount ?? target?.definition?.administrationTargetCount);
  }
  if (!site) return false;
  if (arg.coding?.code && site.coding?.code) {
    const system = codingSystemWithSnomedDefault(arg.coding);
    if (!system || system !== codingSystemWithSnomedDefault(site.coding) ||
        arg.coding.code !== site.coding.code) return false;
  }
  if (!recipient || !target || recipient.canonical !== target.canonical) return false;
  return normalizeAdministrationTargetCount(arg.administrationTargetCount ??
      recipient.definition?.administrationTargetCount) ===
    normalizeAdministrationTargetCount(site.administrationTargetCount ?? target.definition?.administrationTargetCount) &&
    sameBodySiteSpatialRelation(recipient.spatialRelation, site.spatialRelation ?? target.spatialRelation) &&
    equalStructuredValues(recipient.restrictions ?? [], site.restrictions ?? target.restrictions ?? []);
}

/** Route detail that the instruction does not already state as its own action. */
export function unstatedRouteDisplay(clause: CanonicalSigClause): string | undefined {
  const display = clause.route?.codingDisplay;
  const technique = display && instructionGraphAdministrationTechnique(clause)?.route?.coding;
  return technique && technique.some(coding => coding.display === display) ? undefined : display;
}

/** The route wording to print. "Swish and spit" restates steps the label already gives. */
export function statedRouteText(clause: CanonicalSigClause): string | undefined {
  const text = clause.route?.text;
  if (!text) return text;
  const technique = instructionGraphAdministrationTechnique(clause);
  return technique?.route?.text?.toLowerCase() === text.toLowerCase() ? undefined : text;
}

/** Select complete administration techniques from the already-composed clause
 * and action program. Interchange only projects these selected codings. */
export function instructionGraphAdministrationTechnique(
  clause: CanonicalSigClause
): { route?: FhirCodeableConcept; method?: FhirCodeableConcept } | undefined {
  const graph = clause.instructionGraph;
  if (!graph?.actions.length) return undefined;
  const actions = graph.actions;
  const unqualified = (action: AdviceFrame, index: number, allowMandatory = false) =>
    action.polarity !== AdvicePolarity.Negate &&
    (action.modality === undefined || allowMandatory && action.modality === AdviceModality.Must) &&
    !(action.relation && relationHasGrammarFeature(action.relation, "conditionScope")) &&
    !graph.relations?.some(relation => relation.fromActionIndex === undefined && relation.toActionIndex === index &&
      relationHasGrammarFeature(relation.kind, "conditionScope"));
  const occlusiveTopical = clause.route?.code === "6064005" &&
    clause.method?.coding?.code === "738991002" &&
    codingSystemWithSnomedDefault(clause.method.coding) === SNOMED_SYSTEM && actions.some((action, index) =>
      action.predicate.lemma === "cover" && unqualified(action, index, true) &&
      action.args.some(arg => arg.role === AdviceArgumentRole.Material && arg.conceptId === "occlusive_dressing" &&
        instructionFrameMaterialRelation(action, arg) === AdviceRelation.With) &&
      action.args.every(arg =>
        (arg.role !== AdviceArgumentRole.Site && arg.role !== AdviceArgumentRole.Object &&
         arg.role !== AdviceArgumentRole.Theme && arg.role !== AdviceArgumentRole.Container) ||
        techniqueRecipientMatches(arg, clause.site)));
  if (occlusiveTopical) return {
    route: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
      code: "OCDRESTA", display: "Occlusive dressing technique" }] },
    method: { coding: [
      { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
        code: "C38286", display: "Occlusive Dressing Technique" },
      { system: SNOMED_SYSTEM, code: "447056002", display: "Occlusive dressing technique" }
    ] }
  };
  // Preserve the existing ordered oral-rinse technique decision. A separately
  // administered tablet or lotion does not acquire the rinse's route.
  const swishIndex = actions.findIndex((action, index) =>
    action.predicate.lemma === "swish" && unqualified(action, index));
  if (swishIndex < 0) return undefined;
  const temporalOrder = instructionGraphTemporalOrder(graph);
  const followsSwish = (index: number): boolean => {
    const order = temporalOrder?.compare(swishIndex, index) ?? 0;
    return order ? order < 0 : index > swishIndex;
  };
  const swishSpit = !clause.route?.code && !clause.method?.coding?.code &&
    !actions.some(action => action.predicate.lemma === "swallow" && action.polarity !== AdvicePolarity.Negate) &&
    actions.some((action, index) => action.predicate.lemma === "spit" &&
      unqualified(action, index) && followsSwish(index));
  const swishSwallow = !swishSpit &&
    clause.route?.code === "26643006" && clause.method?.coding?.code === "738995006" &&
    clause.dose?.unit === "mL" &&
    !actions.some(action => action.predicate.lemma === "spit" && action.polarity !== AdvicePolarity.Negate) &&
    actions.some((action, index) => action.predicate.lemma === "swallow" &&
      unqualified(action, index) && !action.args.some(arg =>
        arg.conceptId === "medication-tablet" || arg.conceptId === "medication-capsule") && followsSwish(index));
  if (!swishSpit && !swishSwallow) return undefined;
  const techniqueCoding = {
    system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
    code: swishSpit ? "SWISHSPIT" : "SWISHSWAL",
    display: swishSpit ? "Swish and spit out, oromucosal" : "Swish and swallow, oromucosal"
  };
  return { route: { text: swishSpit ? "swish and spit, oromucosal" : techniqueCoding.display, coding: [
    techniqueCoding,
    { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
      code: swishSpit ? "C38302" : "C38303",
      display: swishSpit ? "Swish and Spit Route of Administration" : "Swish and Swallow Route of Administration" }
  ] } };
}

function translatedQuantity(
  quantity: NonNullable<AdviceArgument["quantity"]>,
  locale: string
): string {
  // Amounts without any numeric bound remain editable facts, not an
  // administration quantity. Realizers must fall back to source argument
  // text, rather than producing 'at most mg' without a number.
  if (quantity.value === undefined && quantity.range?.low === undefined &&
      quantity.range?.high === undefined) return "";
  const singular = quantity.range
    ? quantity.range.low === undefined && quantity.range.high === 1 ||
      quantity.range.high === undefined && quantity.range.low === 1
    : quantity.value === 1;
  const labels = quantity.unit ? INSTRUCTION_QUANTITY_UNIT_LABELS.get(quantity.unit) ??
    (baseLanguageTag(locale) === "en" ? undefined : INSTRUCTION_QUANTITY_UNIT_LABELS.get(normalizeUnit(quantity.unit) ?? "")) : undefined;
  const localizedLabels = labels ? localizedConfig(labels.locales, locale, "en") : undefined;
  // A supplied unit translation precedes the stock table and the raw unit.
  const unit = getPrimitiveTranslation(quantity.fieldMetadata?.unit?._valueString, locale) ?? (localizedLabels
    ? (singular ? localizedLabels.one : localizedLabels.other)
    : (quantity.unit ?? ""));
  const qualifier = quantityComparatorText(quantity.comparator, locale);
  if (quantity.range) {
    const { low, high } = quantity.range;
    if (low === undefined || high === undefined) {
      const bound = quantityComparatorText(low === undefined ? "<=" : ">=", locale);
      return `${qualifier}${bound}${low ?? high} ${unit}`.trim();
    }
    return `${qualifier}${low}-${high} ${unit}`.trim();
  }
  return `${qualifier}${quantity.value ?? ""} ${unit}`.trim();
}

function argumentTextFallback(arg: AdviceArgument): string {
  const text = arg.text?.trim();
  // A lower-cased copy of the source would lose a lab name's capitals.
  return arg.normalized && text && arg.normalized === text.toLowerCase() ? lowerWords(text)
    : arg.normalized || arg.text || arg.coding?.display || "";
}

function unspecifiedClockBound(url: string, locale: string, words?: CourseLanguage): string | undefined {
  const relation = url === "beforeClockOption" ? AdviceRelation.Before
    : url === "afterClockOption" ? AdviceRelation.After : undefined;
  return relation && realizeTimeArgument({
    locale, time: (words ?? resolveCourseLanguage(locale)).unspecified, timeRelation: relation });
}

/** A selected frequency and its clock limits can share one Time.
 * A window label proves only its bounds. A complete label may put
 * the stock cadence on either side of the same measured limits. */
function stockProhibitionTime(time: AdviceArgument, code: string, locale: string): string {
  const label = localizedValue(time.i18n, locale) ?? stockActionFrequencyText(code, locale, time.text) ?? time.text;
  const windows = time.clockAlternatives;
  const missing = missingClockOptions(time);
  const cadence = stockActionFrequencyText(code, locale);
  if (!windows?.length && !missing) {
    if (!cadence || !label || includesStockCadence(code, label)) return label || cadence || "";
    return joinLocalizedTokens(locale, [cadence, label]);
  }
  if (!windows?.length) {
    const wording = translatedArgument({ ...time, text: label }, locale);
    return cadence && !wording.toLowerCase().includes(cadence.toLowerCase())
      ? joinLocalizedTokens(locale, [cadence, wording]) : wording;
  }
  if (label && cadence) {
    if (coversClockWindows(label, windows, locale))
      return joinLocalizedTokens(locale, [cadence, missing ? translatedArgument(time, locale) : label]);
    const phrase = label.trim(), lower = phrase.toLowerCase();
    let remainder = phrase;
    const aliases = getInstructionActionLocaleAdapter(locale).cadenceAliases?.(cadence) ?? [];
    for (const value of [cadence, ...aliases, code]) {
      const key = value.toLowerCase();
      if (lower.startsWith(key)) remainder = phrase.slice(key.length).trim();
      else if (lower.endsWith(key)) remainder = phrase.slice(0, -key.length).trim();
      else continue;
      if (coversClockWindows(remainder, windows, locale)) return missing
        ? joinLocalizedTokens(locale, [cadence, translatedArgument({ ...time, text: remainder, i18n: undefined }, locale)])
        : label;
      break;
    }
    // A partial bound cannot substitute for the window. A label that
    // contributes only a selected limit need not repeat that limit.
    const boundOnly = windows.some(({ and, ...first }) =>
      [first, ...and ?? []].some(bound => coversClockWindows(remainder, [bound], locale)));
    if (!remainder || boundOnly) {
      const limits = translatedArgument({ ...time, text: "", i18n: undefined }, locale);
      return joinLocalizedTokens(locale, [cadence, limits]);
    }
    const complete = translatedArgument({ ...time, text: label }, locale);
    return remainder === phrase ? joinLocalizedTokens(locale, [cadence, complete]) : complete;
  }
  return translatedArgument({ ...time, text: label }, locale);
}

// During rendering the locale has already been selected. Cover the typed
// limits, including each measured lead, independently of transport metadata.
export function translatedArgument(
  arg: AdviceArgument, locale: string, timeRelation = arg.relation,
  instructions?: CanonicalSigClause["additionalInstructions"], sourceLocale?: string
): string {
  // A summary label does not establish coverage of the selected limits.
  // Retain its wording and state each live window exactly once.
  const missing = missingClockOptions(arg);
  if (arg.clockAlternatives?.length || missing) {
    const supplied = localizedValue(arg.i18n, locale)?.trim();
    const label = supplied || arg.text?.trim();
    const labelLocale = supplied ? locale : sourceLocale ?? locale;
    const keep = Boolean(supplied || !arg.span || !sourceLocale || baseLanguageTag(sourceLocale) === baseLanguageTag(locale));
    // A mixed-unit lead can only be expressed by retaining the source label.
    const covered = label && arg.clockAlternatives && coversClockWindows(label, arg.clockAlternatives, labelLocale, keep);
    const useLabel = covered ? keep : !keep && label && arg.clockAlternatives &&
      coversClockWindows(label, arg.clockAlternatives, labelLocale, true);
    if (useLabel && !missing) return label;
    const adapter = getInstructionActionLocaleAdapter(locale);
    const words = adapter.joinConditionOperands ? undefined : resolveCourseLanguage(locale);
    const choices: string[] = [];
    if (useLabel) choices.push(label);
    else for (const option of arg.clockAlternatives ?? []) {
      const bounds: string[] = [];
      for (const limit of option.and?.length ? [option, ...option.and] : [option]) {
        const clock = /^\d{2}:\d{2}:00$/u.test(limit.time) ? limit.time.slice(0, 5) : limit.time;
        const selectedTime: AdviceArgument = { role: AdviceArgumentRole.Time, text: clock,
          normalized: clock, relation: limit.relation, quantity: limit.quantity };
        const time = limit.quantity ? translatedQuantity(limit.quantity, locale) : clock;
        // An extension-only lead is unknown. Keep the typed relation and
        // clock under review without treating this as a zero-minute offset.
        if (limit.quantity && !time) {
          const language = words ?? resolveCourseLanguage(locale);
          bounds.push(language.reviewTiming(language.relativeEvent(
            language.unspecified, limit.time, limit.relation === AdviceRelation.Before)));
          continue;
        }
        const rendered = realizeTimeArgument({ locale, selectedTime, time, timeRelation: limit.relation });
        if (rendered) bounds.push(rendered);
      }
      // A bound without a clock keeps its direction inside the same window.
      if (option.windowExtensions) for (const field of option.windowExtensions) {
        const bound = unspecifiedClockBound(field.url, locale, words);
        if (bound) bounds.push(bound);
      }
      const window = bounds.length <= 1 ? bounds[0] : words
        ? bounds.join(words.allSeparator) : adapter.joinConditionOperands!("all", bounds);
      if (!completeClockWindow(option)) choices.push((words ?? resolveCourseLanguage(locale)).reviewTiming(window));
      else if (window) choices.push(window);
    }
    if (missing) for (const option of missing) {
      const language = words ?? resolveCourseLanguage(locale);
      choices.push(language.reviewTiming(unspecifiedClockBound(option.url, locale, words) ?? language.unspecified));
    }
    if (choices.length) {
      const limits = choices.length === 1 ? choices[0] : words
        ? choices.join(words.anySeparator) : adapter.joinConditionOperands!("any", choices);
      return label && !covered && !useLabel ? label + " (" + limits + ")" : limits;
    }
  }
  // A comparator alone does not identify a numeric administration amount.
  // Keep the original source argument for review instead of displaying
  // a fabricated valueless "at most mg" quantity.
  if (arg.quantity) {
    if (hasKnownAmount(arg.quantity)) {
      // A strength written with a medicine's name ("20 mg estradiol") reads as on its box.
      const strength = arg.role === AdviceArgumentRole.Object && !arg.conceptId && arg.quantity.value !== undefined &&
        !arg.quantity.comparator && /^(?:mg|mcg|U)$/u.test(arg.quantity.unit ?? "");
      const amount = strength ? `${arg.quantity.value} ${arg.quantity.unit}` : translatedQuantity(arg.quantity, locale);
      if (arg.role === AdviceArgumentRole.Activity && getQuantityDurationUnit(arg.quantity)) {
        if (isActivityOffset(arg)) return realizeActivityOffset(arg, amount, locale) ?? amount;
        // The marker makes this the activity's own duration, so keep its name.
        const name = arg.conceptId ? translatedArgumentConcept(arg, locale)
          : arg.measuredActivity && activityAnchor(arg, locale).text;
        return name ? lastingActivity(name, amount, locale) : amount;
      }
      // A measured nominal keeps its entity; a bare quantity's normalized
      // unit is already part of the amount realization.
      const nominal = arg.normalized ?? localizedValue(arg.i18n, locale);
      const entity = arg.role === AdviceArgumentRole.Destination || arg.role === AdviceArgumentRole.Substance ||
        arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme ||
        arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Container;
      const nominalUnit = nominal && normalizeUnit(nominal);
      const repeatsUnit = nominal === arg.quantity.unit ||
        Boolean(nominalUnit && nominalUnit === normalizeUnit(arg.quantity.unit ?? ""));
      return entity && nominal && !repeatsUnit
        ? arg.relation ? joinMeasuredNominal(locale, amount, translatedArgumentConcept(arg, locale), arg.quantity.unit)
          : joinLocalizedTokens(locale, [amount, translatedArgumentConcept(arg, locale)])
        : amount;
    }
    return arg.text || arg.normalized || "";
  }
  // A range with different units has no single quantity unit. Localize
  // both bounds without repeating the relation supplied by its action.
  if (arg.role === AdviceArgumentRole.Duration && arg.relation === AdviceRelation.For && arg.text && !arg.i18n) {
    const duration = adviceRelationBody(arg.text, arg.relation) ?? arg.text;
    const tokens = lexInput(duration);
    const measured = clinicalDurationAt({ tokens }, 0, true);
    if (measured?.range && measured.end === tokens.length) {
      const low = translatedQuantity(measured.range.low, locale);
      const high = translatedQuantity(measured.range.high, locale);
      return getInstructionActionLocaleAdapter(locale).durationRange?.(low, high, duration) ?? duration;
    }
    if (duration !== arg.text) return duration;
  }
  const looseQuantity = (arg.text ?? arg.normalized ?? "").trim().match(/^([0-9]+(?:\.[0-9]+)?)\s+(.+)$/u);
  if (looseQuantity) {
    const unit = normalizeUnit(looseQuantity[2]) ?? (arg.relation === AdviceRelation.In
      ? getQuantityDurationUnit({ unit: looseQuantity[2] }) : undefined);
    if (unit) return translatedQuantity({ value: Number(looseQuantity[1]), unit }, locale);
    // "Press 2 times" counts the step itself.
    if (/^(?:ครั้ง|times?)$/iu.test(looseQuantity[2])) {
      if (baseLanguageTag(locale) === "th") return looseQuantity[1] + " ครั้ง";
      if (baseLanguageTag(locale) === "en") return looseQuantity[1] + (Number(looseQuantity[1]) === 1 ? " time" : " times");
    }
  }
  if (arg.role === AdviceArgumentRole.Time && arg.normalized) {
    const localized = timeRelation && (timeRelation === AdviceRelation.During || relationHasSemanticClass(timeRelation, "interval"))
      ? localizedTimeArgument("between " + arg.normalized, locale) ?? localizedTimeArgument(arg.normalized, locale)
      : localizedTimeArgument(arg.normalized, locale);
    // A numeric clock is already language-neutral. Its restriction is not.
    const qualified = qualifiedPointWording(arg, arg.text, timeRelation, instructions);
    if (qualified) {
      const supplied = localizedValue(arg.i18n, locale);
      if (!supplied || supplied === localized || qualifiedPointSource(arg, supplied, locale, timeRelation)) return qualified;
      return timeRelation ? adviceRelationBody(supplied, timeRelation) ?? supplied : supplied;
    }
    if (localized) return localized;
  }
  const direct = localizedValue(arg.i18n, locale);
  if (direct) return genericMedicationWording(arg, direct, locale) ?? direct;
  // "Do not take 1 tablet twice daily", "... as needed for pain": a limit on the
  // prohibited dose has the same wording as the ordinary cadence or need.
  const qualifier = medicationSourceLocale(arg.text ?? "", sourceLocale) !== baseLanguageTag(locale)
    ? arg.role === AdviceArgumentRole.Time ? communicationCadence(arg, locale)
      : arg.role === AdviceArgumentRole.Free && !arg.relation ? translatedNeed(arg.text, locale) : undefined : undefined;
  if (qualifier) return qualifier;
  if (arg.role === AdviceArgumentRole.Time && arg.normalized && timeRelation === AdviceRelation.On) {
    const weekday = localizedWeekdayArgument(arg.normalized, locale, day => day);
    const body = weekday ? adviceRelationBody(arg.text, AdviceRelation.On) : undefined;
    if (weekday && body && localizedWeekdayArgument(body, locale, day => day) !== weekday)
      return body;
  }
  if (arg.role === AdviceArgumentRole.Site) {
    // The provider must see the complete authored anatomy, including a finer
    // spatial target that a retained normalized label or code may not express.
    const translated = getInstructionActionLocaleAdapter(locale).bodySiteTranslation?.(
      arg.text || arg.normalized || "",
      codingSystemWithSnomedDefault(arg.coding) === SNOMED_SYSTEM ? arg.coding?.code : undefined);
    if (translated) return translated === arg.text ? registeredNominalLabel(arg.text, locale) ?? translated : translated;
  }
  // Directional governors keep their relation while the locale owns the weekday label.
  if (arg.role === AdviceArgumentRole.Time && arg.normalized && timeRelation &&
      !relationHasGrammarFeature(timeRelation, "directTimeRealization")) {
    const weekday = localizedWeekdayArgument(arg.normalized, locale, resolveCourseLanguage(locale).weekdayName);
    if (weekday) return weekday;
  }
  if (arg.role === AdviceArgumentRole.Activity && arg.normalized) {
    const action = resolveMedicationInstructionAction(arg.normalized);
    if (action) {
      const sourceLocale = inferMedicationLocale(arg.text, "en");
      const targetLocale = baseLanguageTag(locale) ?? locale.toLowerCase();
      if (sourceLocale === targetLocale) return arg.text;
      const localizedAction = localizedValue(action.i18n, locale);
      if (localizedAction) return localizedAction;
      const display = action.display.trim();
      return display ? display.charAt(0).toLowerCase() + display.slice(1) : arg.text;
    }
  }
  return translatedArgumentConcept(arg, locale);
}

/** A relation with its registered anatomy ("under the tongue"), after any
 * measured dose ("1 tablet under the tongue"), or nothing. */
function placedBodySiteWording(text: string, locale: string): string | undefined {
  const measured = /^([0-9]+(?:\.[0-9]+)?)\s+(\S+)\s+(.+)$/u.exec(text.trim());
  const unit = measured && normalizeUnit(measured[2]);
  const placement = measured && unit ? measured[3] : text;
  const site = resolveBodySitePhrase(placement);
  const registered = site?.spatialRelation && (site.coding || site.definition || site.spatialRelation.targetCoding ||
    site.spatialRelation.targetText?.split(" and ").every(part => lookupBodySite(part)));
  const place = registered ? getInstructionActionLocaleAdapter(locale).bodySiteTranslation?.(placement) : undefined;
  return place && measured && unit
    ? joinLocalizedTokens(locale, [translatedQuantity({ value: Number(measured[1]), unit }, locale), place]) : place;
}

/** "The medication" shares the product concept, but a reader should still see medicine. */
function genericMedicationWording(arg: AdviceArgument, supplied: string | undefined, locale: string): string | undefined {
  if (arg.conceptId !== "product" || !/^(?:(?:the|this|your)\s+)?(?:medication|medicine)$|^ยา(?:นี้)?$/iu.test(arg.text?.trim() ?? "")) return undefined;
  const product = getMedicationInstructionConcept("product");
  if (supplied !== undefined && supplied !== localizedValue(product?.i18n, locale) && supplied !== product?.display) return undefined;
  const language = baseLanguageTag(locale);
  return language === "th" ? "ยา" : language !== "en" ? undefined
    : /^ยา/u.test(arg.text) ? "the medication" : lowerWords(arg.text.trim());
}

export function translatedArgumentConcept(arg: AdviceArgument, locale: string): string {
  const supplied = localizedValue(arg.i18n, locale);
  const medication = genericMedicationWording(arg, supplied, locale);
  if (medication !== undefined) return medication;
  if (supplied !== undefined) return supplied;
  if (arg.normalized && arg.role === AdviceArgumentRole.Theme && arg.quantity?.value !== undefined) {
    const label = registeredNominalLabel(arg.normalized, locale);
    if (label) return label;
  }
  if (arg.normalized && (arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Substance)) {
    const concept = instructionConceptDefinitionForWording(arg.normalized, arg.coding);
    return localizedValue(concept?.i18n, locale) ?? registeredNominalLabel(arg.normalized, locale) ??
      registeredSubstanceWording(arg.text, locale) ?? argumentTextFallback(arg);
  }
  if (!arg.coding && arg.role === AdviceArgumentRole.Object && baseLanguageTag(locale) !== "en") {
    // A named effect or bare meal keeps only its identity in the graph.
    const named = arg.conceptId ? getMedicationInstructionConcept(arg.conceptId === "meal" ? "food" : arg.conceptId) : undefined;
    const label = localizedValue(named?.i18n ?? readDefaultSymptomDefinition(arg.text)?.i18n, locale);
    if (label !== undefined) return label;
  }
  const nominal = registeredNominalLabel(arg.text, locale) ?? coordinatedVerbLabel(arg.text, locale) ??
    coordinatedNominalLabel(arg, locale) ??
    (arg.role === AdviceArgumentRole.Object && baseLanguageTag(locale) !== "en" ? placedBodySiteWording(arg.text, locale) : undefined);
  if (nominal !== undefined) return nominal;
  return (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Destination ||
      arg.role === AdviceArgumentRole.Material ? registeredSubstanceWording(arg.text, locale) : undefined) ??
    argumentTextFallback(arg);
}

/** A clock reads in every language. Other arguments need their own label. */
function argumentReadsInLocale(argument: AdviceArgument, locale: string, relation?: AdviceRelation): boolean {
  const wording = translatedArgument(argument, locale, argument.relation ?? relation);
  return !/[\p{L}]/u.test(wording) || wording !== argument.text && wording !== argument.normalized;
}

/** "1 minute after injection", "after 30 minutes of exercise" and "after resting for 5 minutes"
 * lose their meaning when the duration is printed apart from the event. */
export function durationQualifiesUnreadTime(frame: AdviceFrame): boolean {
  const duration = frame.args.find(arg => arg.role === AdviceArgumentRole.Duration);
  if (!frame.sourceText || !duration?.span) return false;
  const tail = frame.sourceText.slice(duration.span.end - frame.span.start);
  const next = /^\s+(\S+)\s+(?=\S)/u.exec(tail);
  const relation = next && resolveActionRelationSurface(next[1].toLowerCase());
  const event = duration.span.end + (next?.[0].length ?? 0);
  if (!duration.relation && (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
      !frame.args.some(arg => arg.relation === relation || arg.span && arg.span.start <= event && event < arg.span.end)) return true;
  const observes = frame.predicate.semanticClass === "follow-up" || frame.predicate.semanticClass === "observe";
  if (!observes && instructionActionDefinitionForRealization(frame)?.realizer !== "object-duration") return false;
  if (observes && duration.relation === AdviceRelation.After && !argumentsReachSourceEnd(frame)) return true;
  // "Before exercising for 30 minutes": the length can belong to the event it follows.
  return duration.relation === AdviceRelation.For &&
    frame.args.some(arg => (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Activity) &&
      (arg.relation === AdviceRelation.After || arg.relation === AdviceRelation.Before) &&
      !arg.quantity && !(arg.span && arg.span.start > duration.span!.start));
}

/** Ask the selected provider whether this nominal complement is completely
 * represented. Source eligibility and grammatical force stay with the caller. */
function prefersAuthoredAction(frame: AdviceFrame, locale: string): boolean {
  if (durationQualifiesUnreadTime(frame)) return true;
  // Unresolved place names do not license the default On translation.
  if (frame.sourceText && (frame.predicate.semanticClass === "follow-up" || frame.predicate.semanticClass === "observe") &&
      frame.args.some(arg => arg.role === AdviceArgumentRole.Duration && !arg.relation ||
        arg.relation === AdviceRelation.On && !arg.quantity &&
          (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Time &&
            !arg.conceptId && !arg.i18n && translatedArgument(arg, locale) === arg.text))) return true;
  const preferred = getInstructionActionLocaleAdapter(locale).prefersAuthoredAction?.(frame, locale, translatedArgument);
  // A complete Time label may live outside an authored action's own span.
  return !!preferred && (!frame.args.some(arg => arg.clockAlternatives?.length || missingClockOptions(arg)) ||
    sourceTextCoversFrameMeaning(frame, locale));
}

/** A prohibition that states its own negation keeps its sentence when the frame misses part of its time,
 * or places an object it cannot name around an event: "do not eat 2 hours before surgery". */
export function prefersAuthoredProhibition(frame: AdviceFrame, locale: string): boolean {
  // A bare warning head has no authored timing to protect. A separately
  // supplied coded cadence and its clock limits still have to be realized.
  if (frame.args[0]?.coding && selectedProhibitionCadence(frame) &&
      negatedInstructionHead(frame.sourceText)?.trim().toLowerCase() === frame.predicate.lemma) return false;
  return frame.polarity === AdvicePolarity.Negate && (!timeQualifiersRead(frame) ||
    // A condition and its timing are rendered together by the relation, outside the action.
    frame.args.some(arg => arg.role !== AdviceArgumentRole.Condition) && !argumentsReachSourceEnd(frame) ||
    // "Do not take aspirin on dialysis days": the composed wording holds one object, not an object and its occasion.
    frame.args.some(arg => arg.role === AdviceArgumentRole.Object && arg.relation) &&
      frame.args.some(arg => arg.role === AdviceArgumentRole.Object && !arg.relation) ||
    frame.predicate.semanticClass !== "administration" && !frame.args.some(arg => arg.role === AdviceArgumentRole.Duration) &&
    frame.args.some(arg => arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After) &&
    !!getInstructionActionLocaleAdapter(locale).prefersAuthoredAction?.(frame, locale, translatedArgument)) &&
    !!negatedInstructionHead(frame.sourceText);
}

/** "Shake well" is an alias of Shake that says more than the plain verb. */
function authoredAliasLabel(
  frame: AdviceFrame, locale: string, definition: ActionDefinition | undefined
): string | undefined {
  if (!definition) return undefined;
  const stock = stockAliasLabels(definition);
  const labels = stock?.aliasI18n;
  if (!labels) return undefined;
  const source = (frame.polarity === AdvicePolarity.Negate
    ? negatedInstructionHead(frame.sourceText) ?? frame.sourceText : frame.sourceText).trim().toLowerCase();
  // The longest authored alias is the head. Thai writes its complement without a space.
  let head = "";
  for (const alias of definition.aliases ?? [])
    if (alias.length > head.length && source.indexOf(alias) === 0 &&
        (source.length === alias.length || source[alias.length] === " " || /[\u0E00-\u0E7F]$/u.test(alias))) head = alias;
  // An alias with an implicit object cannot take another direct object.
  if (stock?.implicitObjectAliases && stock.implicitObjectAliases.indexOf(head) >= 0 && frame.args.some(arg => arg.role === AdviceArgumentRole.Object ||
      arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Amount)) return undefined;
  return head && labels[head] ? localizedValue(labels[head], locale) : undefined;
}

function actionLabel(
  frame: AdviceFrame, locale: string, definition: ActionDefinition | undefined, roundtripSafe = false
): string {
  const selectedLabel = localizedValue(frame.predicate.i18n, locale);
  const alias = selectedLabel === undefined || selectedLabel === localizedValue(definition?.i18n, locale)
    ? authoredAliasLabel(frame, locale, definition) : undefined;
  if (alias) return alias;
  // Stock roundtrip wording may refine its normal label, but cannot replace
  // a different translation already selected and retained in the frame.
  return (roundtripSafe &&
    (selectedLabel === undefined || selectedLabel === localizedValue(definition?.i18n, locale))
    ? localizedValue(definition?.roundtripI18n, locale) : undefined) ??
    selectedLabel ??
    localizedValue(definition?.i18n, locale) ??
    frame.predicate.display ??
    definition?.display ??
    frame.predicate.lemma;
}

type ActionRealizationContext = InstructionActionRealizationInput & {
  perTargetSite?: string;
  stockDailyCadence?: true;
  selectedTime?: AdviceArgument;
  selectedManner?: AdviceArgument;
  /** Arguments that the composer places after the action. */
  temporalAdjuncts?: readonly AdviceArgument[];
};

type ActionRealizer = (context: ActionRealizationContext) => string;

function defaultActionAccompaniment(c: ActionRealizationContext, arg: AdviceArgument | undefined): string | undefined {
  if (!arg) return undefined;
  // A Material accompaniment needs its own selected relation; a bare Material
  // can be the primary object without acquiring a frame-level WITH relation.
  const relation = arg.relation ?? (arg.role === AdviceArgumentRole.Material ? undefined : c.frame.relation);
  const materialArgument = arg.role === AdviceArgumentRole.Substance ||
    arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.MealState ||
    // The explicit relation owns a nominal accompaniment independently of
    // the medication object, including typed Object and Theme arguments.
    ((arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme ||
      arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Container) &&
      relationHasSemanticClass(relation, "accompaniment")) ||
    // A selected locative nominal keeps its governor without becoming a Site.
    ((arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
      relationHasSemanticClass(relation, "locative"));
  if (!materialArgument || !relation ||
      !(relationHasSemanticClass(relation, "accompaniment") || relationHasSemanticClass(relation, "locative") ||
        arg.role === AdviceArgumentRole.MealState && relationHasSemanticClass(relation, "temporal")))
    return undefined;
  const target = translatedArgument(arg, c.locale);
  if (!target) return undefined;
  if (arg.role === AdviceArgumentRole.MealState && relation === AdviceRelation.On) {
    const lead = localeRealizationProfile(c.locale).mealStatePrefix;
    if (lead) return joinLocalizedTokens(c.locale, [lead, target]);
  }
  // A tool or material is what the action is done with, not its companion.
  const localized = arg.role === AdviceArgumentRole.Material && relation === AdviceRelation.With && baseLanguageTag(c.locale) === "th"
    ? "ด้วย" : localizeAdviceRelation(relation, c.locale, "complement") ?? relation;
  return joinLocalizedTokens(c.locale, [localized, target]);
}

/** An explicit activity relation takes precedence. A frame relation can
 * supply it only when no other argument already owns that relation. */
function activityRelationFor(frame: AdviceFrame, activity: AdviceArgument | undefined,
  selected = defaultActionArguments(frame)): AdviceRelation | undefined {
  if (activity?.relation) return activity.relation;
  if (selected.frameRelationOwner && selected.frameRelationOwner !== activity) return undefined;
  return frame.relation;
}

const DEFAULT_ACTION_REALIZER = (
  c: ActionRealizationContext, selected = defaultActionArguments(c.frame)
): string => {
  const { objectArg, relationTargetArg, amountArg } = selected;
  const object = !objectArg ? undefined : objectArg.role === AdviceArgumentRole.Site ? c.site
    : objectArg.role === AdviceArgumentRole.Substance ? c.substance
    : objectArg.role === AdviceArgumentRole.Material ? c.material : c.theme;
  const amount = c.amount;
  const profile = localeRealizationProfile(c.locale);
  const appendLocale = (base: string, value: string | undefined): string => joinLocalizedTokens(c.locale, [base, value]);
  const appendQuantity = (base: string, value: string | undefined): string =>
    value ? `${base}${base ? profile.quantitySeparator : ""}${value}` : base;
  const appendDuration = (base: string, value: string | undefined): string => {
    if (!value) return base;
    // An independent Duration stays elapsed when its Activity owns Before/After.
    const elapsedLead = durationArgument && !durationArgument.relation &&
      (selectedActivityRelation === AdviceRelation.Before || selectedActivityRelation === AdviceRelation.After)
      ? localizeAdviceRelation(AdviceRelation.For, c.locale, "duration") : undefined;
    const phrase = realizeDurationArgument(c, elapsedLead ? elapsedLead + profile.quantitySeparator : undefined);
    return `${base}${base ? profile.quantitySeparator : ""}${phrase}`;
  };

  const selectedActivityRelation = activityRelationFor(c.frame, c.selectedActivity, selected);
  const activityRelation = c.activity &&
    (relationHasGrammarFeature(selectedActivityRelation, "activityFallback") ||
      relationHasSemanticClass(selectedActivityRelation, "accompaniment"))
    ? localizeAdviceRelation(selectedActivityRelation, c.locale) ?? selectedActivityRelation
    : undefined;
  const durationArgument = c.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration);
  const activityOffset = c.activity && c.selectedActivity && c.duration &&
    durationIsActivityOffset(durationArgument, selectedActivityRelation) ? c.duration : undefined;
  const activityPhrase = c.activity && (activityRelation || !selectedActivityRelation)
    ? joinLocalizedTokens(c.locale, [activityOffset, activityRelation, c.activity])
    : undefined;
  const siteArgument = objectArg?.role === AdviceArgumentRole.Site ? objectArg
    : c.site ? c.frame.args.find(arg => arg.role === AdviceArgumentRole.Site) : undefined;
  const locativeRelation = c.site ? instructionSiteRelation(c, siteArgument) : undefined;
  const resultRelation = c.result && c.frame.relation
    ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation
    : undefined;
  const resultPhrase = c.result && resultRelation
    ? joinLocalizedTokens(c.locale, [resultRelation, c.result])
    : undefined;

  const mannerFollowsTime = c.selectedTime?.quantity && c.selectedTime.span && c.selectedManner?.span &&
    c.selectedManner.span.start >= c.selectedTime.span.end;
  let text = appendLocale(c.label, object);
  const appendAmount = amountArg?.i18n && !amountArg.quantity ? appendLocale : appendQuantity;
  text = appendAmount(text, amount);
  if (!mannerFollowsTime) text = appendLocale(text, c.manner);

  if (locativeRelation && c.site) {
    // Rebuild only when the selected object is the site itself. A separate
    // medication Theme/Object keeps its quantity and name before the site.
    if (objectArg?.role === AdviceArgumentRole.Site) {
      text = appendAmount(c.label, amount);
      if (!mannerFollowsTime) text = appendLocale(text, c.manner);
    }
    text = appendLocale(text, joinLocalizedTokens(c.locale, [locativeRelation, c.site]));
  }

  if (!selectedActivityRelation) text = appendLocale(text, activityPhrase);
  if (!activityOffset) text = appendDuration(text, c.duration);
  const realizedTime = realizeTimeArgument(c);
  text = c.selectedTime?.quantity && isAuthoredMeasuredTime(c.selectedTime)
    ? appendQuantity(text, realizedTime) : appendLocale(text, realizedTime);
  if (mannerFollowsTime) text = appendQuantity(text, c.manner);
  text = appendLocale(text, defaultActionAccompaniment(c, relationTargetArg));
  if (selected.additionalAccompaniments) for (const arg of selected.additionalAccompaniments)
    text = appendLocale(text, defaultActionAccompaniment(c, arg));
  if (selectedActivityRelation) text = activityOffset
    ? appendQuantity(text, activityPhrase) : appendLocale(text, activityPhrase);
  text = appendLocale(text, resultPhrase);
  return text;
};
const RESULT_REALIZER: ActionRealizer = (c) => {
  const profile = localeRealizationProfile(c.locale);
  const head = c.amount ? c.label + profile.quantitySeparator + c.amount : c.label;
  let text = joinLocalizedTokens(c.locale, [head, c.manner]);
  if (c.site) {
    const sourceSiteAlreadyHasLocative = stripBodySiteSourceLead(c.site) !== c.site;
    if (sourceSiteAlreadyHasLocative) {
      // Existing registered site-leading lexemes already express a locative.
      // Do not insert a second ON/AT relation during locale realization.
      text = joinLocalizedTokens(c.locale, [text, c.site]);
    } else {
      const locative = c.frame.relation &&
        relationHasSemanticClass(c.frame.relation, "locative")
        ? c.frame.relation : AdviceRelation.On;
      const connector = localizeAdviceRelation(locative, c.locale) ?? locative;
      text = joinLocalizedTokens(c.locale, [
        text, joinLocalizedTokens(c.locale, [connector, c.site])
      ]);
    }
  }
  if (c.result) {
    // Temporal-result relations and physical formation are different
    // constructions: "continue until finished" must never become
    // "continue to form finished".
    const lead = c.frame.relation === AdviceRelation.Until
      ? localizeAdviceRelation(AdviceRelation.Until, c.locale) ?? AdviceRelation.Until
      : profile.resultFormationPrefix;
    text = joinLocalizedTokens(c.locale, [
      text, joinLocalizedTokens(c.locale, [lead, c.result])
    ]);
  }
  if (c.duration) {
    text = joinLocalizedTokens(c.locale, [
      text,
      realizeDurationArgument(c, profile.durationPrefix ? profile.durationPrefix + profile.tokenSeparator : "")
    ]);
  }
  // The selected Site is already realized above. Other nominal companions
  // retain their own relation, role and quantity through the shared owner.
  const realizedSite = c.site ? c.frame.args.find(argument => argument.role === AdviceArgumentRole.Site) : undefined;
  for (const argument of c.frame.args) if (argument !== realizedSite)
    text = joinLocalizedTokens(c.locale, [text, defaultActionAccompaniment(c, argument)]);
  return joinLocalizedTokens(c.locale, [text, realizeTimeArgument(c)]);
};

const AMOUNT_MATERIAL_DESTINATION_REALIZER: ActionRealizer = (c) => {
  const profile = localeRealizationProfile(c.locale);
  let targetArgument: AdviceArgument | undefined;
  let materialArgument: AdviceArgument | undefined, nextMaterialArgument: AdviceArgument | undefined;
  let unmarkedMaterial: AdviceArgument | undefined, unmarkedSubstance: AdviceArgument | undefined;
  let adjunctOwnsRelation = false;
  // A separate duration and the activity it measures are one offset.
  const activityRelation = c.duration && c.selectedActivity && !isActivityOffset(c.selectedActivity)
    ? activityRelationFor(c.frame, c.selectedActivity) : undefined;
  const offsetActivity = activityRelation && durationIsActivityOffset(
    c.frame.args.find(arg => arg.role === AdviceArgumentRole.Duration), activityRelation) ? c.selectedActivity : undefined;
  for (const arg of c.frame.args) {
    if (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration) continue;
    // A measured Activity renders once, as a temporal adjunct that also
    // owns the direction it shares with the frame.
    // Any other temporal adjunct also renders once, after the preparation.
    if (arg === offsetActivity || isActivityOffset(arg) || c.temporalAdjuncts && c.temporalAdjuncts.indexOf(arg) >= 0) {
      adjunctOwnsRelation ||= (arg.relation ?? activityRelation) === c.frame.relation;
      continue;
    }
    if (arg.relation && arg.relation === c.frame.relation) {
      targetArgument ??= arg;
    } else if (!arg.relation && arg.role !== AdviceArgumentRole.Amount &&
        arg.role !== AdviceArgumentRole.Destination &&
        arg.role !== AdviceArgumentRole.Activity && arg.role !== AdviceArgumentRole.Manner) {
      if (!materialArgument) materialArgument = arg;
      else nextMaterialArgument ??= arg;
      if (arg.role === AdviceArgumentRole.Material) unmarkedMaterial ??= arg;
      else if (arg.role === AdviceArgumentRole.Substance) unmarkedSubstance ??= arg;
    }
  }
  // Older dilution frames kept TO on the head and its final volume as an
  // unmarked Object. That complement is the destination, not the material.
  if (!targetArgument && c.frame.relation === AdviceRelation.To &&
      !c.destination && !c.substance && materialArgument?.role === AdviceArgumentRole.Object) {
    targetArgument = materialArgument;
    materialArgument = undefined;
  }
  // A legacy frame-level relation can own only an unmarked daughter. A
  // destination already attached by TO cannot also become the WITH vehicle.
  if (!targetArgument && c.frame.relation && !adjunctOwnsRelation) {
    targetArgument = unmarkedSubstance;
    if (targetArgument === materialArgument) materialArgument = nextMaterialArgument;
  }
  const relationTarget = targetArgument ? translatedArgument(targetArgument, c.locale) : undefined;
  // "to 10 mL" names the volume to reach, not a place.
  const complementLead = (relation: AdviceRelation, text: string) =>
    (relation === AdviceRelation.With ? profile.vehiclePrefix
      : relation === AdviceRelation.To && /^\d/u.test(text) ? profile.finalVolumePrefix : undefined) ??
    localizeAdviceRelation(relation, c.locale) ?? relation;
  const relation = relationTarget && c.frame.relation
    ? complementLead(c.frame.relation, relationTarget) : undefined;
  const destinations: string[] = [];
  if (relation && relationTarget) destinations.push(
    joinLocalizedTokens(c.locale, [relation, relationTarget]));
  for (const arg of c.frame.args) {
    const relation = arg.relation ?? (arg.role === AdviceArgumentRole.Destination ? AdviceRelation.To : undefined);
    if (arg === targetArgument || arg.role === AdviceArgumentRole.Time ||
        arg.role === AdviceArgumentRole.Duration || !relation ||
        relationHasSemanticClass(relation, "temporal") ||
        relationHasGrammarFeature(relation, "conditionalTail")) continue;
    const text = translatedArgument(arg, c.locale);
    if (text) destinations.push(joinLocalizedTokens(c.locale, [complementLead(relation, text), text]));
  }
  const destination = joinLocalizedTokens(c.locale, destinations);
  // Explicitly related arguments were rendered as complements above. Only
  // unmarked material can also occupy the dilution material slot.
  const materialSource = targetArgument ? materialArgument : unmarkedMaterial ??
    ((!relation || c.destination) ? unmarkedSubstance : undefined) ?? materialArgument;
  const materialValue = materialSource && translatedArgument(materialSource, c.locale);
  const material = materialValue
    ? joinLocalizedTokens(c.locale, [c.amount ? profile.materialPrefix || undefined : undefined, materialValue])
    : undefined;
  let text = renderLocaleTemplate(profile.amountMaterialDestinationTemplate, {
    label: c.label,
    amount: c.amount,
    material,
    destination: destination ? `${profile.tokenSeparator}${destination}` : undefined
  });
  if (offsetActivity) {
    text = joinLocalizedTokens(c.locale, [text,
      realizeSeparateOffset({ ...offsetActivity, relation: activityRelation }, c.duration, c.locale)]);
  } else if (c.duration) {
    const duration = realizeDurationArgument(c, profile.durationPrefix ? profile.durationPrefix + profile.tokenSeparator : "");
    text = `${text}${text ? profile.quantitySeparator : ""}${duration}`;
  }
  // A preparation's frame relation may already belong to its material.
  // Only a temporal governor can be inherited by an unmarked Time.
  if (!c.selectedTime?.relation && c.timeRelation &&
      !relationHasSemanticClass(c.timeRelation, "temporal") && c.timeRelation !== AdviceRelation.In)
    c.timeRelation = undefined;
  const time = realizeTimeArgument(c);
  return time ? joinLocalizedTokens(c.locale, [text, time]) : text;
};

const ACTION_REALIZERS: Partial<Record<MedicationInstructionActionRealizer, ActionRealizer>> = {
  default: DEFAULT_ACTION_REALIZER,
  result: RESULT_REALIZER,
  "amount-material-destination": AMOUNT_MATERIAL_DESTINATION_REALIZER
};

function sameTimeConstraint(left: AdviceArgument, right: AdviceArgument, inherited: AdviceRelation | undefined): boolean {
  return left.role === AdviceArgumentRole.Time &&
    (left.relation ?? inherited) === (right.relation ?? inherited) &&
    equalStructuredValues(left.clockAlternatives, right.clockAlternatives) &&
    equalStructuredValues(missingClockOptions(left), missingClockOptions(right)) &&
    (left.normalized ?? left.conceptId ?? left.text) === (right.normalized ?? right.conceptId ?? right.text) &&
    sameArgumentQuantity(left, right);
}

export function retainsActionSource(frame: AdviceFrame, locale: string): boolean {
  return !!frame.sourceText && !frame.modality && frame.polaritySource !== "shared" &&
    (frame.polarity === AdvicePolarity.Negate ? prefersAuthoredProhibition(frame, locale) : prefersAuthoredAction(frame, locale));
}

function realizeAction(
  frame: AdviceFrame, locale: string, sourceLocale: string | undefined, roundtripSafe = false,
  coverage?: { singleScheduledEvent: boolean }, clause?: CanonicalSigClause, useAdviceWording = true,
  trailingPreparations?: string[], stopPhrases?: string[]
): string {
  const registeredWording = useAdviceWording && hasRegisteredAdviceWording(locale);
  const advice = useAdviceWording ? getAdviceLocaleAdapter(locale) : getDefaultAdviceLocaleAdapter(locale);
  const customSite = registeredWording && hasRegisteredAdviceWording(locale, "siteArgument");
  const argumentText = (arg: AdviceArgument, relation = arg.relation): string => {
    const label = translatedArgument(arg, locale, relation, clause?.additionalInstructions, sourceLocale);
    const text = arg.role === AdviceArgumentRole.Time && !/:\d\d:\d\d/u.test(arg.text) ? label.replace(/^([0-9]{2}:[0-9]{2}):00$/u, "$1") : label;
    return customSite && arg.role === AdviceArgumentRole.Site ? advice.siteArgument(text) : text;
  };
  // Never discard inherited prohibition or modality: its governing words may
  // occur outside this frame's exact source span.
  if (retainsActionSource(frame, locale)) {
    return trimSemanticText(frame.sourceText);
  }
  // A trailing cadence is independent of the Site preposition. Resolve
  // the locative on the remaining arguments before rendering the adjunct.
  // A site-directed prohibition can own the cadence without an Amount.
  const siteCadence = frame.polarity === AdvicePolarity.Negate && frame.relation &&
    relationHasSemanticClass(frame.relation, "locative") &&
    frame.args.some(arg => arg.role === AdviceArgumentRole.Site)
    ? frame.args.find(arg => arg.role === AdviceArgumentRole.Time && !arg.relation && !arg.normalized &&
      !arg.quantity && !arg.clockAlternatives?.length && arg.span &&
      (frame.predicate.semanticClass === "administration" && !frame.args.some(item => item.role === AdviceArgumentRole.Amount) ||
       frame.args.some(item => item.role === AdviceArgumentRole.Amount && item.quantity &&
         item.span && item.span.end <= arg.span!.start)))
    : undefined;
  if (siteCadence) frame = { ...frame, args: frame.args.filter(arg => arg !== siteCadence) };
  const definition = instructionActionDefinitionForRealization(frame);
  const realizerKey = frame.predicate.realizer ?? definition?.realizer ?? "default";
  const defaultArguments = realizerKey === "default" || realizerKey === "relation-duration"
    ? defaultActionArguments(frame) : undefined;
  const firstArguments: Partial<Record<AdviceArgumentRole, AdviceArgument>> = {};
  let temporalAdjuncts: AdviceArgument[] | undefined = siteCadence ? [siteCadence] : undefined;
  let offsetActivity: AdviceArgument | undefined;
  let localCadence: string | undefined;
  let retainedMeasuredSource: string | undefined;
  const independentTemporal = !frame.relation || !relationHasSemanticClass(frame.relation, "temporal");
  // A frame relation can govern its Time only when that registered relation
  // admits a temporal complement. Duration/purpose relations keep their owner.
  const inheritedTimeRelation = inheritedFrameTimeRelation(frame, defaultArguments);
  for (const arg of frame.args) {
    if (instructionArgumentNeedsAuthoredDirections(arg, locale) && arg.text)
      retainedMeasuredSource = retainedMeasuredSource ? retainedMeasuredSource + "; " + arg.text : arg.text;
    const firstTime = firstArguments[AdviceArgumentRole.Time];
    const additionalTime = arg.role === AdviceArgumentRole.Time && firstTime !== undefined;
    const additionalActivity = arg.role === AdviceArgumentRole.Activity && firstArguments[AdviceArgumentRole.Activity] !== undefined;
    // A measured Activity owns its timing text. Keep its relation for
    // renderer selection so the action still names the medication.
    if (isActivityOffset(arg)) {
      offsetActivity ??= arg;
      (temporalAdjuncts ??= []).push(arg);
      continue;
    }
    if (arg.role === AdviceArgumentRole.Time) {
      if (!localCadence && frame.predicate.semanticClass === "communicate" && !missingClockOptions(arg)) {
        localCadence = communicationCadence(arg, locale);
        if (localCadence) continue;
      }
      let duplicate = firstTime !== undefined && sameTimeConstraint(firstTime, arg, inheritedTimeRelation);
      if (!duplicate) for (const prior of temporalAdjuncts ?? [])
        if (sameTimeConstraint(prior, arg, inheritedTimeRelation)) { duplicate = true; break; }
      if (duplicate) continue;
      if (!additionalTime && arg.quantity && isAuthoredMeasuredTime(arg)) {
        firstArguments[AdviceArgumentRole.Time] = arg;
        continue;
      }
    }
    // Only these roles can become temporal adjuncts. A second point time
    // needs no relation, but a governed time must license a complement.
    let adjunct = false;
    const temporalRelation = arg.relation ?? (additionalTime ? inheritedTimeRelation : undefined);
    switch (arg.role) {
      case AdviceArgumentRole.Time:
        if (additionalTime && !temporalRelation) adjunct = true;
        else if (additionalTime || independentTemporal || arg.relation !== frame.relation) {
          adjunct = relationHasSemanticClass(temporalRelation, "temporal");
          if (!adjunct && (additionalTime || arg.relation !== frame.relation))
            adjunct = relationHasGrammarFeature(temporalRelation, "timeComplement");
        }
        break;
      case AdviceArgumentRole.Activity:
        // "Hold insulin before dialysis": an object-and-duration action has no other place for its event.
        if (additionalActivity || independentTemporal || arg.relation !== frame.relation || realizerKey === "object-duration")
          adjunct = relationHasSemanticClass(temporalRelation, "temporal");
        break;
      case AdviceArgumentRole.Result:
        // Physical formation results stay with their selected valence.
        adjunct = relationHasSemanticClass(temporalRelation, "temporal");
        break;
    }
    if (adjunct)
      (temporalAdjuncts ??= []).push(arg.relation || !temporalRelation ? arg : { ...arg, relation: temporalRelation });
    else firstArguments[arg.role] ??= arg;
  }
  const first = (role: AdviceArgumentRole): string | undefined => {
    const arg = firstArguments[role];
    return arg ? argumentText(arg) : undefined;
  };
  const displacement = firstArguments[AdviceArgumentRole.Duration];
  let displacedAdjunct: AdviceArgument | undefined;
  // Bind a separate duration to the primary activity first. Only an
  // unclaimed displacement can qualify a later activity in the frame.
  const primary = firstArguments[AdviceArgumentRole.Activity];
  const primaryOwnsDuration = primary && displacement?.quantity &&
    durationIsActivityOffset(displacement, activityRelationFor(frame, primary, defaultArguments));
  if (temporalAdjuncts && displacement?.quantity && !primaryOwnsDuration) {
    const index = temporalAdjuncts.findIndex(a => a.role === AdviceArgumentRole.Activity &&
      (!a.quantity || hasDirectedActivityDuration(a) && !isActivityOffset(a)) &&
      durationIsActivityOffset(displacement, a.relation));
    if (index >= 0) {
      displacedAdjunct = temporalAdjuncts[index];
      delete firstArguments[AdviceArgumentRole.Duration];
    }
  }
  const label = actionLabel(frame, locale, definition, roundtripSafe);
  let amount = first(AdviceArgumentRole.Amount);
  const amountArgument = firstArguments[AdviceArgumentRole.Amount];
  // A dose-defining procedure can use the measured companion as its dose.
  // Its shared source extent and quantity prove one nominal, rendered intact
  // by the accompaniment owner rather than repeated before the duration.
  if (amount && (realizerKey === "amount-duration" || realizerKey === "site-relation") && amountArgument &&
      amountSharesMeasuredAccompaniment(frame, amountArgument)) amount = undefined;
  const objectArg = defaultArguments?.objectArg;
  let objectText = objectArg ? argumentText(objectArg) : undefined;
  if (objectArg) {
    const amountArg = defaultArguments?.amountArg ?? firstArguments[AdviceArgumentRole.Amount];
    let containsAmount = false;
    if (amountArg) {
      if (objectArg.span && amountArg.span)
        containsAmount = argumentSourceAmountLabelOffset(objectArg, amountArg) >= 0;
      else {
        const objectSource = normalizedInstructionSurface(objectArg.text);
        const amountSource = normalizedInstructionSurface(amountArg.text);
        containsAmount = Boolean(objectSource && amountSource &&
          (" " + objectSource + " ").includes(" " + amountSource + " "));
      }
    }
    if (objectText && amountArg && argumentContainsAmountOccurrence(objectArg, amountArg)) amount = undefined;
    else if (containsAmount) {
      // Source overlap identifies one nominal; only its actual realization can
      // prove that the typed amount is already visible to the reader.
      const objectDisplay = normalizedInstructionSurface(objectText ?? "");
      const amountDisplay = normalizedInstructionSurface(amount ?? "");
      // A selected dose can head a quantified nominal even when the parser
      // has only located its Amount. A fully unlocated Object instead needs
      // the registered partitive construction. An interior concentration
      // label, a product digit or a disjoint span proves neither.
      const unchanged = objectDisplay === normalizedInstructionSurface(objectArg.text);
      let quantifiedHead = false;
      if (unchanged && !objectArg.span && !objectArg.relation && amountArg?.quantity?.unit &&
          objectArg.role === AdviceArgumentRole.Object && argumentSourceAmountLabelOffset(objectArg, amountArg) === 0) {
        const label = amountArg.text ?? "";
        const nominal = objectArg.text ?? "";
        if (amountArg.span) {
          const offset = amountArg.span.start - frame.span.start;
          quantifiedHead = offset >= 0 && amountArg.span.end - amountArg.span.start === label.length &&
            frame.sourceText.startsWith(nominal, offset);
        } else {
          // Read the partitive through the source lexer. The canonical
          // lexical role, not the spelling of the unlocated text, is shared.
          const suffix = nominal.slice(label.length);
          const [link, dependent] = lexInput(suffix, undefined, sourceLocale);
          const linker = link && key(link);
          quantifiedHead = Boolean(linker && dependent && link.sourceStart > 0 &&
            link.sourceEnd < dependent.sourceStart && DOSE_UNIT_CONNECTORS.has(linker) && CONNECTORS.has(linker));
        }
      }
      if (unchanged ? Boolean(objectArg.span && amountArg?.span) || objectDisplay === amountDisplay || quantifiedHead
          : amountDisplay && (" " + objectDisplay + " ").includes(" " + amountDisplay + " ")) amount = undefined;
      else if (amount && objectText && amountArg?.quantity?.unit) {
        const objectUnit = normalizeUnit(objectText);
        if (objectUnit && objectUnit === normalizeUnit(amountArg.quantity.unit)) objectText = undefined;
      }
    }
  }
  const themeArg = objectArg && (objectArg.role === AdviceArgumentRole.Theme || objectArg.role === AdviceArgumentRole.Object ||
      realizerKey === "relation-duration" && objectArg.role === AdviceArgumentRole.Substance)
    ? objectArg : realizerKey === "relation-duration" ? undefined
      : firstArguments[AdviceArgumentRole.Theme] ?? firstArguments[AdviceArgumentRole.Object];
  let theme = themeArg && !((realizerKey === "site-relation" || realizerKey === "object-amount-material") &&
    relationHasSemanticClass(themeArg.relation, "accompaniment"))
    ? themeArg === objectArg ? objectText : argumentText(themeArg) : undefined;
  // An object-time nominal can carry the selected Amount at its tail.
  // For an unlocated Object, align the whole nominal to the located Amount
  // inside this frame before projecting the target and dose separately.
  if ((realizerKey === "object-time" && themeArg?.role === AdviceArgumentRole.Object ||
       realizerKey === "theme-destination-amount" && themeArg?.role === AdviceArgumentRole.Theme) &&
      amount && amountArgument?.span && !themeArg.relation &&
      (theme === themeArg.text || theme === themeArg.normalized || theme === amount)) {
    const offset = argumentSourceAmountLabelOffset(themeArg, amountArgument);
    const start = amountArgument.span.start - frame.span.start - offset;
    if (offset >= 0 && amountArgument.span.end - amountArgument.span.start === amountArgument.text.length &&
        start >= 0 && frame.sourceText.startsWith(themeArg.text, start)) {
      const nominal = argumentWithoutSourceAmount(themeArg, amountArgument);
      theme = nominal ? argumentText(nominal) : undefined;
    }
  }
  if (realizerKey === "site-relation" && amount && amountArgument && themeArg && theme) {
    // A measured Theme already realizes its quantity. The selected source
    // occurrence proves when that quantity also supplies the standalone Amount.
    if (themeArg.quantity && (themeArg.quantity.value !== undefined ||
        themeArg.quantity.range?.low !== undefined || themeArg.quantity.range?.high !== undefined) &&
        argumentContainsAmountOccurrence(themeArg, amountArgument)) amount = undefined;
    else if (themeArg.span && amountArgument.span && (theme === themeArg.text || theme === themeArg.normalized)) {
      const nominal = argumentWithoutSourceAmount(themeArg, amountArgument);
      if (nominal !== themeArg) theme = nominal ? argumentText(nominal) : undefined;
    }
  }
  if (defaultArguments?.additionalObjects?.length)
    theme = [theme, ...defaultArguments.additionalObjects.map(arg => argumentText(arg))].filter(Boolean).join(" ");
  const container = first(AdviceArgumentRole.Container);
  const destination = first(AdviceArgumentRole.Destination);
  const site = objectArg?.role === AdviceArgumentRole.Site ? objectText : first(AdviceArgumentRole.Site);
  const substance = objectArg?.role === AdviceArgumentRole.Substance ? objectText : first(AdviceArgumentRole.Substance);
  const result = first(AdviceArgumentRole.Result);
  const activity = first(AdviceArgumentRole.Activity);
  const timeArg = firstArguments[AdviceArgumentRole.Time];
  const cadence = timeArg?.coding?.code && selectedProhibitionCadence(frame);
  const stockCadence = cadence && stockProhibitionWording(locale);
  const time = timeArg && cadence && stockCadence
    ? stockProhibitionTime(timeArg, cadence, locale)
    : timeArg ? argumentText(timeArg, timeArg.relation ?? inheritedTimeRelation) : undefined;
  const duration = first(AdviceArgumentRole.Duration);
  const material = objectArg?.role === AdviceArgumentRole.Material ? objectText : first(AdviceArgumentRole.Material);
  const manner = first(AdviceArgumentRole.Manner);
  let input: ActionRealizationContext = {
    frame, locale, label, amount, theme, container, destination, site, selectedObject: objectArg,
    modalityText: registeredWording && hasRegisteredAdviceWording(locale, "realizeModality")
      ? advice.realizeModality(frame.modality) : undefined,
    substance, result, activity, selectedActivity: firstArguments[AdviceArgumentRole.Activity] ?? offsetActivity,
    time, selectedTime: timeArg,
    timeRelation: timeArg ? timeArg.relation ?? inheritedTimeRelation : undefined, duration, material, manner,
    selectedManner: firstArguments[AdviceArgumentRole.Manner], temporalAdjuncts,
    realizerConfig: frame.predicate.realizerConfig ?? definition?.realizerConfig,
    definition,
    timeWasRendered: coverage || frame.polarity === AdvicePolarity.Negate ? false : undefined,
    translateArgumentConcept: (arg) => translatedArgumentConcept(arg, locale),
    translateQuantity: (quantity) => translatedQuantity(quantity, locale)
  };
  // Only stock wording consumes this evidence. Keep the lexical adapter
  // independent of the timing grammar's module initialization.
  if (stockCadence) input.stockDailyCadence = true;
  // A warned total keeps its collective wording; independently selected
  // timing still composes through the owners below.
  let collectiveWarning: string | undefined;
  // A measured warning owns its dose and anatomy, even when there is no
  // executable administration. Only a complete, unqualified stock site can
  // be replaced with its registered per-target wording.
  if (frame.polarity === AdvicePolarity.Negate && definition?.definesDose && realizerKey === "default" &&
      amount && site && !customSite && !theme && doseUnitUsesTargetScope(amountArgument?.quantity?.unit) &&
      stockProhibitionWording(locale)) {
    const target = firstArguments[AdviceArgumentRole.Site];
    if (target?.administrationTargetCount === 2 && target.coding?.code &&
        codingSystemWithSnomedDefault(target.coding) === SNOMED_SYSTEM) {
      const paired = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(target.text)];
      const visible = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(site)];
      const collective = frame.sourceText && collectiveDoseWarning(frame.sourceText);
      if (collective && frame.polaritySource !== "shared" &&
          negatedInstructionHead(frame.sourceText))
        collectiveWarning = trimSemanticText(frame.sourceText);
      if (!collective && clause?.dose?.allocation !== "total" &&
          paired?.administrationTargetCount === 2 && paired.coding?.code === target.coding.code &&
          visible?.coding?.code === target.coding.code)
        input.perTargetSite = localizedValue(paired.perTargetI18n, locale) ?? paired.perTargetText;
    }
  }
  const adapter = getInstructionActionLocaleAdapter(locale);
  input = adapter.selectLexicalRealization?.(input) ?? input;
  const negated = frame.polarity === AdvicePolarity.Negate;
  const untilTime = (realizerKey === "activity" || realizerKey === "duration-activity") &&
    input.timeRelation === AdviceRelation.Until && input.time && !input.activity && !input.result && !input.substance;
  const relativeAction = negated && hasRelativeActivityRealization(realizerKey, input)
    ? adapter.render(realizerKey, input) ?? DEFAULT_ACTION_REALIZER(input) : undefined;
  const genericRealizer = ACTION_REALIZERS[realizerKey];
  const genericText = relativeAction ?? (genericRealizer && (!negated ||
      realizerKey === "amount-material-destination" ||
      realizerKey === "default" && defaultArguments?.relationTargetArg &&
        (relationHasSemanticClass(defaultArguments.relationTargetArg.relation ?? frame.relation, "accompaniment") ||
          defaultArguments.relationTargetArg.role === AdviceArgumentRole.MealState) ||
      (realizerKey === "default" || realizerKey === "result") && firstArguments[AdviceArgumentRole.Amount]?.quantity)
    ? genericRealizer === DEFAULT_ACTION_REALIZER
      ? DEFAULT_ACTION_REALIZER(input, input.frame === frame ? defaultArguments : undefined)
      : genericRealizer(input)
    : undefined);
  // Discarded generic wording must not claim the Time the warning omits.
  const warningCoversTimeLabel = Boolean(collectiveWarning && timeArg && wordingIncludesLabel(collectiveWarning, timeArg.text));
  if (collectiveWarning) input.timeWasRendered = warningCoversTimeLabel && !missingClockOptions(timeArg!) &&
    (!timeArg!.quantity || conditionWordingCoversTime(collectiveWarning, timeArg!, locale)) &&
    (!timeArg!.clockAlternatives?.length || coversClockWindows(collectiveWarning, timeArg!.clockAlternatives, locale));
  const realized = collectiveWarning ?? (negated ? adapter.renderNegated(input, genericText ??
      (realizerKey === "mix-substance" || realizerKey === "amount-duration" || realizerKey === "site-relation" ||
        realizerKey === "object-amount-material" ||
        realizerKey === "relation-duration" && frame.args.some(arg =>
          arg.role === AdviceArgumentRole.Substance &&
          relationHasSemanticClass(arg.relation ?? frame.relation, "accompaniment")) ||
        (realizerKey === "relation-duration" || realizerKey === "object-time") && firstArguments[AdviceArgumentRole.Amount]?.quantity
          ? adapter.render(realizerKey, input) : undefined))
    : untilTime ? adapter.render(realizerKey, input) ?? DEFAULT_ACTION_REALIZER(input)
    : genericText ?? adapter.render(realizerKey, input) ?? DEFAULT_ACTION_REALIZER(input));
  // Independent typed event adjuncts compose AFTER their head action's
  // material/site valence. Never infer a temporal relation from display text.
  let complete = localCadence ? joinLocalizedTokens(locale, [realized, localCadence]) : realized;
  if (negated && frame.args.some(arg => arg.role === AdviceArgumentRole.Condition && arg.conceptId === "needed" &&
      (arg.relation ?? frame.relation) !== AdviceRelation.Unless))
    complete = joinLocalizedTokens(locale, [complete, translatedNeed("as needed", locale) ?? "as needed"]);
  if (negated && input.time && !input.timeWasRendered) {
    const strippedTime = warningCoversTimeLabel && timeArg ? { ...timeArg, text: "", i18n: undefined } : undefined;
    const timeInput = strippedTime
      ? { ...input, time: argumentText(strippedTime), selectedTime: strippedTime } : input;
    complete = joinLocalizedTokens(locale, [complete, realizeTimeArgument(timeInput)]);
  }
  if (coverage && clause) coverage.singleScheduledEvent = Boolean(
    input.timeWasRendered && timeArg && timeArgumentCoversSingleScheduledEvent(frame, timeArg, clause)
  );
  if (temporalAdjuncts) {
    // One compound lookup pass serves every independent adjunct. Ordinary
    // actions without a temporal daughter pay no lookup or set allocation.
    let entailed: Set<string> | undefined;
    for (const arg of frame.args) {
      const implication = arg.conceptId
        ? getMedicationInstructionConcept(arg.conceptId)?.impliedArgument : undefined;
      if (implication) (entailed ??= new Set()).add(
        implication.role + "\0" + implication.conceptId + "\0" + implication.relation);
    }
    const temporalPhrases: string[] = [];
    let preparationPhrases: string[] | undefined;
    for (const adjunct of temporalAdjuncts) {
      if (entailed?.has(adjunct.role + "\0" + adjunct.conceptId + "\0" + adjunct.relation)) continue;
      const warningCoversAdjunctLabel = Boolean(collectiveWarning && adjunct.text && wordingIncludesLabel(collectiveWarning, adjunct.text));
      if (warningCoversAdjunctLabel && !missingClockOptions(adjunct) &&
          (!adjunct.quantity || conditionWordingCoversTime(collectiveWarning!, adjunct, locale)) &&
          (!adjunct.clockAlternatives?.length || coversClockWindows(collectiveWarning!, adjunct.clockAlternatives, locale))) continue;
      if (adjunct === siteCadence && adjunct.text && !missingClockOptions(adjunct) && !adjunct.coding && !adjunct.conceptId && !adjunct.i18n) {
        // A complete cadence is not a point in time. Do not prefix it with
        // the direct-Time governor a second time.
        const phrase = stockCadenceAdjunct(adjunct.text, locale);
        if (phrase) {
          temporalPhrases.push(phrase);
          continue;
        }
      }
      const effectiveAdjunct = warningCoversAdjunctLabel && adjunct.role === AdviceArgumentRole.Time
        ? { ...adjunct, text: "", i18n: undefined } : adjunct;
      const value = adjunct === displacedAdjunct
        ? realizeSeparateOffset(adjunct, translatedQuantity(displacement!.quantity!, locale) || argumentText(displacement!), locale)
        : isActivityOffset(adjunct) && !hasKnownAmount(adjunct.quantity!)
          ? realizeActivityOffset(adjunct, undefined, locale) : argumentText(effectiveAdjunct);
      // "Until after dialysis" keeps the limit that the frame holds beside the event's own relation.
      const limit = (adjunct.role === AdviceArgumentRole.Time || adjunct.role === AdviceArgumentRole.Activity) &&
        frame.relation === AdviceRelation.Until && adjunct.relation && adjunct.relation !== AdviceRelation.Until
        ? localizeAdviceRelation(AdviceRelation.Until, locale, "event") : undefined;
      const placed = adjunct === displacedAdjunct || isActivityOffset(adjunct) ? value : (effectiveAdjunct.role === AdviceArgumentRole.Time && realizeTimeArgument({
        locale, time: value, selectedTime: effectiveAdjunct, timeRelation: effectiveAdjunct.relation, frame
      })) || joinLocalizedTokens(locale, [
        localizeAdviceRelation(adjunct.relation!, locale,
          adjunct.role === AdviceArgumentRole.Activity && realizerKey === "object-duration" ? "event" : undefined) ?? adjunct.relation, value
      ]);
      const temporalPhrase = limit && placed ? joinLocalizedTokens(locale, [limit, placed]) : placed;
      if (!temporalPhrase) continue;
      // A primary administration's regimen and site must precede a separate
      // preparation, so its cadence cannot appear to modify that preparation.
      // This output partition leaves the typed graph and provider wording intact.
      if (trailingPreparations && !registeredWording && adjunct.role === AdviceArgumentRole.Activity &&
          !adjunct.quantity && adjunct !== displacedAdjunct && (adjunct.relation === AdviceRelation.Before || adjunct.relation === AdviceRelation.After))
        (preparationPhrases ??= []).push(temporalPhrase);
      // An Until result limits the whole administration. Let the composer
      // finish its route and regimen before placing that selected condition.
      else if (stopPhrases && adjunct.role === AdviceArgumentRole.Result && adjunct.relation === AdviceRelation.Until)
        stopPhrases.push(temporalPhrase);
      else temporalPhrases.push(temporalPhrase);
      if (coverage && clause && timeArgumentCoversSingleScheduledEvent(frame, adjunct, clause))
        coverage.singleScheduledEvent = true;
    }
    if (preparationPhrases && trailingPreparations) trailingPreparations.push(
      preparationPhrases.length === 1 ? preparationPhrases[0] : advice.joinArguments(preparationPhrases)!);
    if (temporalPhrases.length) {
      const phrase = temporalPhrases.length === 1 ? temporalPhrases[0] : advice.joinArguments(temporalPhrases);
      // A separate measured Time can follow an elapsed Duration even
      // when the locale normally joins adjacent words without a space.
      complete = (input.perTargetSite || input.duration && temporalAdjuncts[0].quantity) && phrase && complete
        ? complete + localeRealizationProfile(locale).quantitySeparator + phrase
        : joinLocalizedTokens(locale, [complete, phrase]);
    }
  }
  const purpose = firstArguments[AdviceArgumentRole.Free];
  if (purpose && relationHasSemanticClass(purpose.relation, "purpose"))
    complete += localeRealizationProfile(locale).quantitySeparator + purpose.text;
  else if (purpose && negated && !purpose.relation && purpose.span?.end === frame.span.end &&
      (amountArgument?.quantity || firstArguments[AdviceArgumentRole.Theme])) {
    // A local need qualifier remains part of the prohibition in every locale.
    complete += localeRealizationProfile(locale).quantitySeparator + argumentText(purpose);
  }
  if (!negated) complete = adapter.applyPositiveModality(complete, frame, input.modalityText);
  if (retainedMeasuredSource)
    complete = (adapter.withAuthoredDirections ?? getInstructionActionLocaleAdapter("en").withAuthoredDirections!)(complete, retainedMeasuredSource);
  // Providers consume selected wording; graph conditions retain their owner.
  const rendered = registeredWording &&
      (hasRegisteredAdviceWording(locale, "realize") || hasRegisteredAdviceWording(locale, "finalize"))
    ? realizeAdviceFramesText([frame], locale, { text: complete, argumentText }) ?? complete
    : complete;
  // Preserve unrepresented warning text only after observing this action's
  // actual wording. Unrelated registrations still produce the native head;
  // a selected label or a distinct complete provider response keeps priority.
  const unresolved = unresolvedConditionSource(frame, sourceLocale ?? inferMedicationLocale(frame.sourceText, "en"));
  return unresolved && !hasSelectedActionWording(frame, locale) &&
      normalizedInstructionSurface(rendered) === normalizedInstructionSurface(complete) &&
      matchesNativeNegatedWording(input, realized)
    ? unresolved : rendered;
}

/** Realize one selected action with its existing external graph scope, when supplied. */
export function realizeInstructionAction(
  frame: AdviceFrame, locale = "en", graph?: CanonicalInstructionGraph, useAdviceWording = true
): string {
  const sourceLocale = graph?.sourceLocale ?? "en";
  const sourceLanguage = baseLanguageTag(sourceLocale) ?? sourceLocale.toLowerCase();
  // The requested tag still selects labels/callbacks; an inherited stock
  // action adapter determines whether source wording is already in its language.
  const targetLanguage = getInstructionActionLocaleAdapter(locale).locale;
  const actionLocale = locale;
  let actionIndex = graph?.relations?.length ? graph.actions.indexOf(frame) : -1;
  if (graph?.relations?.length && actionIndex < 0) {
    for (let index = 0; index < graph.actions.length; index++) {
      const action = graph.actions[index];
      if (action.span.start !== frame.span.start || action.span.end !== frame.span.end ||
          action.predicate.lemma !== frame.predicate.lemma) continue;
      // A detached occurrence can inherit scope only when its correspondence
      // is unique; equal or absent source ranges do not identify a graph node.
      if (actionIndex >= 0) { actionIndex = -1; break; }
      actionIndex = index;
    }
  }
  const conditions = inlineInstructionConditions(frame, sourceLocale, actionLocale,
    graph?.relations, actionIndex >= 0 ? actionIndex : undefined, graph?.sourceText) ?? [];
  if (actionIndex >= 0) for (const relation of graph!.relations!) {
    if (relation.fromActionIndex !== undefined || relation.toActionIndex !== actionIndex) continue;
    const condition = instructionGraphCondition(relation, frame, sourceLocale, actionLocale);
    if (condition) conditions.push(condition);
  }
  // An untranslated condition and its action form one editable source phrase.
  // Reuse the same typed realization so inherited modality/polarity survives.
  if (sourceLanguage !== targetLanguage && frame.polarity !== AdvicePolarity.Negate &&
      frame.polaritySource !== "shared" && prefersAuthoredAction(frame, locale) &&
      conditions.some(condition => condition.sourceLocale !== undefined))
    return realizeInstructionAction(frame, sourceLocale, graph, useAdviceWording);
  return attachInstructionGraphPrimaryConditions(
    realizeAction(frame, actionLocale, sourceLocale, false, undefined, undefined, useAdviceWording), conditions, actionLocale);
}

/** A counted noun can state both the dose unit and that it is an additional dose. */
function additionalDoseUnit(arg: AdviceArgument): string | undefined {
  if (arg.role !== AdviceArgumentRole.Object || arg.quantity || arg.conceptId || !arg.text) return undefined;
  const noun = getInstructionActionLocaleAdapter(inferMedicationLocale(arg.text)).countedObjectNominal?.(arg.text);
  return noun?.determiner === "additional" ? normalizeUnit(noun.head) : undefined;
}

/** A rich source action can carry its own Manner/Time but no Amount because a
 * preceding preparatory verb supplied the original quantity. When the
 * clinician edits the canonical dose, never let that amountless rich action
 * replace the numeric administration text without the CURRENT dose.
 * This is a display-only frame copy, not an edit of source graph/provenance. */
export function realizeRichPrimaryWithCanonicalDose(
  frame: AdviceFrame, clause: CanonicalSigClause, locale: string,
  options?: Pick<ParseOptions, "instructionActionMap" | "realizationMode">,
  coverage?: { singleScheduledEvent: boolean },
  amountOwner: PrimaryDoseAmountOwner | null | undefined =
    clause.instructionGraph ? primaryDoseAmountOwner(clause.instructionGraph, clause, options) : undefined,
  trailingPreparations?: string[], stopPhrases?: string[],
  /** Complete qualified amount, or an empty string when the site phrase already states it. */
  qualifiedDose?: string
): string {
  const sourceFrame = frame;
  const sourceAmount = amountOwner?.action === sourceFrame ? amountOwner.argument : undefined;
  frame = frameWithCanonicalPrimaryContext(frame, clause);
  // The additional dose owns its noun only while the current quantity still agrees.
  const supplemental = clause.dose && frame.args.find(arg => additionalDoseUnit(arg));
  if (supplemental && clause.dose?.value === 1 && !clause.dose.comparator && !clause.dose.range &&
      additionalDoseUnit(supplemental) === clause.dose.unit && qualifiedDose === undefined)
    return realizeAction({ ...frame, sourceText: "" }, locale, clause.instructionGraph?.sourceLocale, false,
      coverage, clause, true, trailingPreparations, stopPhrases);
  if (supplemental) frame = { ...frame, sourceText: "", args: frame.args.filter(arg => arg !== supplemental) };
  const conflictingAmount = primaryAmountConflicts(sourceAmount, clause.dose,
    !clause.dose && clause.sourceProjectionVerified === false);
  // Generated realization composes an owned Amount from its typed facts,
  // independently of an opaque nominal remainder or the requested parse locale.
  // Verified roundtrip source replay remains separate from this display copy.
  const realizer = frame.predicate.realizer ?? frameActionDefinition(frame, options)?.realizer ?? "default";
  const normalizeAmount = Boolean(sourceAmount && clause.dose &&
    (options?.realizationMode !== "roundtrip" || !frame.sourceText) &&
    frame.args.some(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
    // A selected known measured nominal already realizes this same amount
    // once, including its provider label. Rewriting it would discard that label.
    !frame.args.some(arg => (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
      arg.conceptId !== undefined && quantityCoveredByDose(arg, clause.dose) &&
      argumentContainsAmountOccurrence(arg, sourceAmount)) &&
    (realizer === "default" || realizer === "relation-duration"));
  if (sourceAmount && (conflictingAmount || normalizeAmount))
    frame = frameWithReconciledAmount(frame, sourceAmount, clause.dose, true);
  if (clause.method && !actionMatchesCanonicalMethod(frame, clause, options)) {
    const method = clause.method;
    const definition = resolveMedicationInstructionActionForMethod(method, options);
    const sourceDefinition = frameActionDefinition(frame, options);
    const sourceRealizer = frame.predicate.realizer ?? sourceDefinition?.realizer ?? "default";
    // The edited head keeps the source frame's typed argument realization,
    // including both the live amount and any independent physical result.
    const realizer = sourceRealizer;
    const methodBoundManners = sourceDefinition?.methodBoundMannerConcepts;
    // Independent material, manner and event daughters stay with the edited
    // action. Only the source method's declared bound qualifiers are superseded.
    frame = { ...frame, sourceText: "",
      args: methodBoundManners?.length ? frame.args.filter(arg =>
        arg.role !== AdviceArgumentRole.Manner || !arg.conceptId ||
        methodBoundManners.indexOf(arg.conceptId) < 0) : frame.args,
      predicate: definition ? {
      lemma: definition.code, display: definition.display, i18n: definition.i18n,
      semanticClass: definition.semanticClass, realizer,
      realizerConfig: frame.predicate.realizerConfig, codings: medicationInstructionActionCodings(definition)
    } : { lemma: method.text ?? method.coding?.display ?? method.coding?.code ?? "",
      display: method.text ?? method.coding?.display, realizer,
      realizerConfig: frame.predicate.realizerConfig,
      codings: method.coding ? [method.coding] : undefined } };
  }
  const dose = clause.dose;
  if (qualifiedDose !== undefined) {
    // The localized total or per-site wording replaces the action’s unqualified amount.
    const measured = frame.args.find(arg => arg.role === AdviceArgumentRole.Amount);
    const args = frame.args.filter(arg => arg.role !== AdviceArgumentRole.Amount)
      .map(arg => measured && argumentContainsAmountOccurrence(arg, measured)
        ? argumentWithoutSourceAmount(arg, measured) ?? arg : arg)
      .filter(arg => arg.role !== AdviceArgumentRole.Object || arg.text);
    if (qualifiedDose) args.unshift({ role: AdviceArgumentRole.Amount, text: qualifiedDose, i18n: { [locale]: qualifiedDose } });
    return realizeAction({ ...frame, sourceText: "", args }, locale, clause.instructionGraph?.sourceLocale, false,
      coverage, clause, true, trailingPreparations, stopPhrases);
  }
  if (!dose || frame.args.some(arg =>
    arg.role === AdviceArgumentRole.Amount && arg.quantity) ||
    (dose.value === undefined && !dose.range)) return realizeAction(frame, locale, clause.instructionGraph?.sourceLocale, false, coverage, clause, true, trailingPreparations, stopPhrases);
  // A preceding preparation already supplies the unchanged amount. Add the
  // live dose only when no independently rendered owner still supplies it.
  if (amountOwner && amountOwner.action !== sourceFrame)
    return realizeAction(frame, locale, clause.instructionGraph?.sourceLocale, false, coverage, clause, true, trailingPreparations, stopPhrases);
  const { value, range, unit, comparator } = dose;
  return realizeAction({
    ...frame, sourceText: "",
    args: [{
      role: AdviceArgumentRole.Amount,
      text: "", quantity: { value, range, unit, comparator }
    }, ...frame.args.filter(arg => arg.role !== AdviceArgumentRole.Amount)]
  }, locale, clause.instructionGraph?.sourceLocale, false, coverage, clause, true, trailingPreparations, stopPhrases);
}

function conditionRelationBody(text: string, kind: AdviceRelation): string | undefined {
  if (!relationHasGrammarFeature(kind, "conditionScope")) return undefined;
  // A FOR complement selected as a condition by a withholding head.
  return adviceRelationBody(text, kind === AdviceRelation.If && /^for\s/iu.test(text) ? AdviceRelation.For : kind);
}

const ADVICE_RELATION_WORD_END = new RegExp("[\\p{L}\\p{N}]$", "u");
const ADVICE_RELATION_WORD_START = new RegExp("^[\\p{L}\\p{N}]", "u");

function adviceRelationBody(text: string, kind: AdviceRelation): string | undefined {
  const trimmed = trimSemanticText(text);
  if (!trimmed) return undefined;
  let body = trimmed;
  for (const surface of getAdviceRelationSurfaceForms(kind)) {
    const normalizedSurface = surface.trim();
    if (!normalizedSurface) continue;
    const source = body.toLowerCase();
    const candidate = normalizedSurface.toLowerCase();
    if (!source.startsWith(candidate)) continue;
    const remainder = body.slice(normalizedSurface.length);
    const wordSurface = ADVICE_RELATION_WORD_END.test(normalizedSurface);
    if (wordSurface && remainder && !/^[\s,;:()]/u.test(remainder) &&
        !shouldJoinAdjacentSourceTokens(normalizedSurface, remainder)) continue;
    body = remainder.trim();
    break;
  }
  return body || undefined;
}

/** Selected withholding daughters cover only their exact authored occurrences.
 * Weekday wording must denote that complete selected calendar value. Head/relation
 * surfaces and retained connectors cover grammar, not independent directions. */
export function withholdingFrameWordingCovered(
  graph: CanonicalInstructionGraph, frame: AdviceFrame, acceptsClocks = false
): boolean {
  const weekdayCovered = (argument: AdviceArgument): boolean => {
    const body = (adviceRelationBody(argument.text, AdviceRelation.On) ?? "").trim();
    if (localizedWeekdayArgument(body, graph.sourceLocale, day => day) === argument.normalized) return true;
    return medicationConditionLexicalFeatures(graph.sourceLocale).calendar.weekdays.some(definition =>
      definition.day === argument.normalized && definition.patterns.some(pattern => {
        // Reuse the registered expression with a private single-match cursor.
        const match = new RegExp(pattern.source, pattern.flags.replace("g", "")).exec(body);
        return match?.index === 0 && match[0].length === body.length;
      }));
  };
  if (!frame.sourceText) return frame.args.every(argument =>
    argument.role !== AdviceArgumentRole.Time || !argument.text || weekdayCovered(argument));
  if (frame.span.end - frame.span.start !== frame.sourceText.length) return false;
  const covered: TextRange[] = [];
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Time && !weekdayCovered(argument) &&
        !(acceptsClocks && /^\d{2}:\d{2}(?::\d{2})?$/u.test(argument.normalized ?? ""))) return false;
    const local = argument.span ? undefined : instructionSourceRange(frame, argument.text);
    const span = argument.span ?? (local && {
      start: frame.span.start + local.start, end: frame.span.start + local.end
    });
    if (!span || normalizedInstructionSurface(frame.sourceText.slice(
        span.start - frame.span.start, span.end - frame.span.start)) !== normalizedInstructionSurface(argument.text)) return false;
    covered.push(span);
  }
  for (const span of graph.connectorSpans ?? [])
    if (frame.span.start <= span.start && span.end <= frame.span.end &&
        frame.sourceText.slice(span.start - frame.span.start, span.end - frame.span.start) === span.text) covered.push(span);
  const definition = instructionActionDefinitionForRealization(frame);
  const heads = [frame.predicate.lemma, frame.predicate.display,
    localizedValue(frame.predicate.i18n, graph.sourceLocale), definition?.display,
    ...(definition?.aliases ?? [])].filter((text): text is string => Boolean(text));
  const relations = getAdviceRelationSurfaceForms(AdviceRelation.On).map(normalizedInstructionSurface);
  return uncoveredSourceRanges(frame.span, covered).every(range => {
    const sourceGap = frame.sourceText.slice(
      range.start - frame.span.start, range.end - frame.span.start).trim();
    const gap = normalizedInstructionSurface(sourceGap);
    if (!gap) return true;
    if (range.start !== frame.span.start) return relations.indexOf(gap) >= 0;
    // Match the actual gap from its two edges. Building every combination
    // of prefix, action alias and preposition repeats the same locale work.
    const locale = graph.sourceLocale ?? "en";
    const separator = localeRealizationProfile(locale).tokenSeparator;
    const coversHead = (head: string) => {
      const normalized = normalizedInstructionSurface(head);
      if (gap === normalized) return true;
      if (!gap.startsWith(normalized)) return false;
      for (const relation of relations) {
        if (gap.endsWith(relation) && gap === normalizedInstructionSurface(head + separator + relation)) return true;
      }
      return false;
    };
    for (const head of heads) if (coversHead(head)) return true;
    if (frame.polarity === AdvicePolarity.Negate) for (const prefix of ACTION_DIRECTIVE_PREFIXES) {
      if (prefix.polarity !== frame.polarity || prefix.modality !== frame.modality) continue;
      const lead = prefix.parts.join(separator);
      if (!gap.startsWith(normalizedInstructionSurface(lead))) continue;
      for (const head of heads) if (coversHead(lead + separator + head)) return true;
    }
    return instructionDirectivePrefixCoversSource(sourceGap, heads, frame, locale);
  });
}

function isProhibitedMedicationAdministration(frame: AdviceFrame): boolean {
  if (frame.polarity !== AdvicePolarity.Negate ||
      (frame.predicate.semanticClass !== "administration" && frame.predicate.semanticClass !== "ingest")) return false;
  const definition = instructionActionDefinitionForRealization(frame);
  return Boolean(definition?.primaryAdministrationHead || definition?.definesDose && definition.administrationMethod);
}

/** An authored "hold the dose on <days>" already states its own day guard.
 * The administration sentence then carries only guards no action states. */
export function unstatedAdministrationGuard(clause: CanonicalSigClause): MedicationCondition | undefined {
  const guard = clause.clinicalAdjuncts?.condition;
  if (guard?.kind !== "not" || guard.condition.kind !== "text") return guard;
  const day = normalizedInstructionSurface(guard.condition.text);
  const graph = clause.instructionGraph;
  return graph?.actions.some((action, index) => action.polarity !== AdvicePolarity.Negate && !action.modality &&
      action.predicate.semanticClass === "withhold-administration" &&
      !graph.relations?.some(relation => relation.toActionIndex === index || relation.fromActionIndex === index) &&
      // "Hold insulin on dialysis days" does not say when to omit this tablet.
      !action.args.some(arg => !arg.relation && (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
        arg.conceptId !== "product" && arg.conceptId !== "medication-dose" && !isMedicationDosageFormConcept(arg.conceptId)) &&
      action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.relation === AdviceRelation.On &&
        normalizedInstructionSurface(arg.text) === day))
    ? undefined : guard;
}

/** A selected implicit medication-withholding action can be expressed by the
 * current administration guard. Keep the graph and advice intact; only this
 * exact action and its incoming condition occurrences share realization.
 * Explicit targets and unrecognized qualifiers remain independently rendered. */
export function canonicalWithholdingOccurrence(
  graph: CanonicalInstructionGraph, actionIndex: number, clause: CanonicalSigClause
): CanonicalInstructionRelation[] | undefined {
  const clinical = clause.clinicalAdjuncts;
  const currentCondition = clinical?.condition;
  if (!clinical || !currentCondition && !clinical.excludedWeekdays?.length) return undefined;
  const frame = graph.actions[actionIndex];
  if (frame.modality !== undefined) return undefined;
  const prohibitedAdministration = isProhibitedMedicationAdministration(frame);
  const withholding = frame.predicate.semanticClass === "withhold-administration" ||
    frame.predicate.semanticClass === "avoidance" && frame.args[0]?.conceptId === "medication-dose";
  // "Do not use" forbids the dose whatever its verb.
  if (prohibitedAdministration && clause.method && frame.predicate.lemma !== "use" &&
      !actionMatchesCanonicalMethod(frame, clause)) return undefined;
  if (!prohibitedAdministration && (frame.polarity === AdvicePolarity.Negate ||
      !withholding)) return undefined;
  const incoming: CanonicalInstructionRelation[] = [];
  for (const relation of graph.relations ?? []) {
    // An independently ordered/dependent action still owns that relationship.
    if (relation.fromActionIndex === actionIndex) return undefined;
    if (relation.toActionIndex !== actionIndex) continue;
    if (relation.fromActionIndex !== undefined) return undefined;
    incoming.push(relation);
  }
  // The source condition grammar identifies a medication nominal, but the
  // regimen binder must prove the whole nominal, not just its matched subset.
  // That action-scoped proof follows the incoming condition through wire.
  const selectedMedicationTarget = withholding &&
    frame.args.length === 1 && !frame.args[0].relation &&
    (frame.args[0].role === AdviceArgumentRole.Object || frame.args[0].role === AdviceArgumentRole.Theme);
  if ((!frame.args.length || selectedMedicationTarget) &&
      currentCondition && incoming.length && incoming.every(relation => {
    if (selectedMedicationTarget && relation.targetBindingComplete !== true) return false;
    if (!relation.span || !relation.text || !relationHasGrammarFeature(relation.kind, "conditionScope") ||
        !(relationHasSemanticClass(relation.kind, "conditional") ||
          relation.kind === AdviceRelation.When && relation.condition)) return false;
    return primaryConditionOwnsRelation(currentCondition, relation, relation.kind !== AdviceRelation.Unless, true);
  })) return incoming;
  // Complete weekday daughters share an exclusion only with equivalent relations.
  // No text, object, dose or site is reinterpreted as a calendar/medication target.
  const days = clinical.excludedWeekdays;
  if (!incoming.length && days?.length && frame.args.length &&
      (frame.relation === undefined || frame.relation === AdviceRelation.On) &&
      frame.args.every(argument => argument.role === AdviceArgumentRole.Time &&
        (argument.relation === undefined || argument.relation === AdviceRelation.On) &&
        argument.normalized !== undefined && days.some(day => day === argument.normalized)) &&
      days.every(day => frame.args.some(argument => argument.normalized === day))) return [];
  return undefined;
}

/** The selected mother retains the source it actually owns. Imported partial
 * predicates without that evidence cannot subsume independent relation wording. */
function selectedConditionCoversBody(
  condition: CanonicalInstructionCondition, body: string, sourceLocale?: string
): boolean {
  const selected = normalizedInstructionSurface(condition.text ?? "");
  if (normalizedInstructionSurface(body) === selected) return true;
  if ("operator" in condition || !condition.aspect || !sourceLocale) return false;
  return normalizedInstructionSurface(conditionPredicateBody(condition, body, sourceLocale)) === selected;
}

function selectedConditionCoversRelationSource(
  relation: CanonicalInstructionRelation, sourceLocale?: string
): boolean {
  const selected = relation.condition;
  if (!selected?.text) return false;
  if (selected.span && relation.span && (selected.span.start < relation.span.start || selected.span.end > relation.span.end))
    return false;
  const body = conditionRelationBody(relation.text ?? "", relation.kind);
  if (!body) return false;
  // A copied parent label is not proof that its children cover the
  // qualifier attached to each symptom in the authored relation.
  if ("operator" in selected && selected.operator !== "not" && !relation.conditionTiming) {
    const coverage = conditionGuardCoverage(selected, body, sourceLocale ?? inferMedicationLocale(body, "en"));
    return coverage.wording && coverage.aspects;
  }
  if (selectedConditionCoversBody(selected, body, sourceLocale)) return true;
  const timing = relation.conditionTiming, span = relation.span, text = relation.text!;
  if (!selected.span || !timing?.text || !timing.span || !span || selected.span.end > timing.span.start ||
      timing.span.end > span.end || span.end - span.start !== text.length ||
      trimSemanticText(text.slice(timing.span.end - span.start))) return false;
  const timingSource = text.slice(timing.span.start - span.start, timing.span.end - span.start);
  const prefix = text.slice(0, timing.span.start - span.start).replace(/\s+$/u, "");
  const timeSurface = normalizedInstructionSurface(timing.text);
  // The selected time can own its relation lead, or the source gap can own it.
  // Neither layout authorizes dropping an unrepresented condition qualifier.
  if (normalizedInstructionSurface(timingSource) !== timeSurface) {
    if (!timing.relation || normalizedInstructionSurface(adviceRelationBody(timingSource, timing.relation) ?? "") !== timeSurface)
      return false;
    const predicate = conditionRelationBody(prefix, relation.kind);
    return Boolean(predicate && selectedConditionCoversBody(selected, predicate, sourceLocale));
  }
  if (!timing.relation) {
    const predicate = conditionRelationBody(prefix, relation.kind);
    return Boolean(predicate && selectedConditionCoversBody(selected, predicate, sourceLocale));
  }
  for (const surface of getAdviceRelationSurfaceForms(timing.relation)) {
    const lead = surface.trim();
    if (!lead || !prefix.toLowerCase().endsWith(lead.toLowerCase())) continue;
    const before = prefix.slice(0, -lead.length);
    if (before && ADVICE_RELATION_WORD_START.test(lead) && !/[\s,;:()]$/u.test(before) &&
        !shouldJoinAdjacentSourceTokens(before, lead)) continue;
    const predicate = conditionRelationBody(before, relation.kind);
    if (predicate && selectedConditionCoversBody(selected, predicate, sourceLocale)) return true;
  }
  return false;
}

/** Equal selected trees prove the shared predicate, not coverage of an
 * independently authored qualifier on its complete relation. */
function primaryConditionOwnsRelation(
  condition: MedicationCondition, relation: CanonicalInstructionRelation, negative: boolean,
  requireSelectedMeasurement = false
): boolean {
  const selected = relation.condition;
  // Timing and symptom aspect remain owned by the richer instruction relation;
  // the medication predicate has no corresponding fields to prove their coverage.
  if (relation.conditionTiming || selected && instructionConditionHasAspect(selected)) return false;
  if (selected && "operator" in selected && samePrimaryConditionOccurrence(condition, selected, negative, true))
    return selectedConditionCoversRelationSource(relation);
  if (!relation.text && !relation.span && selected && !("operator" in selected) && selected.measurement &&
      samePrimaryConditionOccurrence(condition, selected, negative, true)) return true;
  const body = conditionRelationBody(relation.text ?? "", relation.kind);
  return Boolean(body && primaryConditionOwnsSource(condition, normalizedInstructionSurface(body), negative, false, selected, requireSelectedMeasurement, false));
}

function conditionBodyHasAspect(text: string, aspect: "persists" | "worsens", locale: string): boolean {
  const adapter = getInstructionActionLocaleAdapter(locale);
  return aspect === "persists" ? adapter.parseConditionPersistence(text).persists :
    Boolean(adapter.parseConditionWorsening?.(text));
}

function instructionConditionHasAspect(condition: CanonicalInstructionCondition): boolean {
  if (!("operator" in condition)) return condition.aspect !== undefined;
  for (const operand of condition.operands) if (instructionConditionHasAspect(operand)) return true;
  return false;
}

/** Compare the two already-selected representations in one paired walk.
 * Neither Boolean topology nor the polarity of a daughter is flattened. */
function samePrimaryConditionOccurrence(
  condition: MedicationCondition, selected: CanonicalInstructionCondition, negative: boolean,
  requireFindingAgreement = false, acceptsLabel = false
): boolean {
  let conditionNegative = false;
  while (condition.kind === "not") {
    conditionNegative = !conditionNegative;
    condition = condition.condition;
  }
  let selectedNegative = false;
  while ("operator" in selected && selected.operator === "not") {
    selectedNegative = !selectedNegative;
    selected = selected.operands[0];
  }
  if ("conditions" in condition || "operator" in selected) {
    if (!("conditions" in condition) || !("operator" in selected) ||
        condition.kind !== selected.operator || (conditionNegative !== selectedNegative) !== negative ||
        !condition.conditions.length || condition.conditions.length !== selected.operands.length) return false;
    for (let index = 0; index < condition.conditions.length; index++) {
      if (!samePrimaryConditionOccurrence(condition.conditions[index], selected.operands[index], false, requireFindingAgreement)) return false;
    }
    return true;
  }
  const negativeLeaf = conditionNegative !== (condition.kind === "state" && !condition.expected);
  if ((negativeLeaf !== selectedNegative) !== negative) return false;
  if (requireFindingAgreement) {
    const finding = condition.kind === "state" ? condition.finding : undefined;
    if (finding && !selected.coding && !selected.codings?.length) return false;
    if (selected.coding && !codingEquivalent(finding, selected.coding)) return false;
    if (selected.codings) for (const coding of selected.codings)
      if (!codingEquivalent(finding, coding)) return false;
  }
  // The selected action's plain description restates its measured condition.
  if (selected.measurement && condition.kind !== "measurement" &&
      !(acceptsLabel && condition.kind === "state" && !condition.finding && !condition.wording)) return false;
  if (condition.kind === "measurement") {
    const measurement = selected.measurement;
    if (!measurement || condition.name !== measurement.name || condition.operation !== measurement.operation ||
        condition.value !== measurement.value || condition.unit !== measurement.unit) return false;
  }
  return normalizedInstructionSurface(condition.text) === normalizedInstructionSurface(selected.text);
}

/** A live guard subsumes retained graph wording only when every permitted
 * alternative still requires that condition and any supplied typed leaf agrees;
 * matching authored descriptions alone cannot cover different measurements. */
function primaryConditionOwnsSource(
  condition: MedicationCondition, source: string, negative: boolean, negated = false,
  selected?: CanonicalInstructionCondition, requireSelectedMeasurement = false, acceptsLabel = false
): boolean {
  if (condition.kind === "not")
    return primaryConditionOwnsSource(condition.condition, source, negative, !negated, selected, requireSelectedMeasurement, acceptsLabel);
  if ("conditions" in condition) {
    if (!condition.conditions.length) return false;
    const owns = (child: MedicationCondition) => primaryConditionOwnsSource(child, source, negative, negated, selected, requireSelectedMeasurement, acceptsLabel);
    const conjunction = (condition.kind === "all") !== negated;
    return conjunction ? condition.conditions.some(owns) : condition.conditions.every(owns);
  }
  const negativeLeaf = negated !== (condition.kind === "state" && !condition.expected);
  return negative === negativeLeaf && normalizedInstructionSurface(condition.text) === source &&
    // An independent withholding description cannot stand in for the selected
    // threshold or coded finding. Uncoded source predicates still compare text.
    (!requireSelectedMeasurement || selected !== undefined ||
      condition.kind !== "measurement" && !(condition.kind === "state" && condition.finding)) &&
    (!selected || samePrimaryConditionOccurrence(condition, selected, negative !== negated, true,
      !requireSelectedMeasurement && acceptsLabel));
}

function sameInstructionConditionScope(
  left: CanonicalInstructionRelation | undefined, right: CanonicalInstructionRelation | undefined,
  coordinated = false
): boolean {
  return Boolean(left?.condition && right?.condition &&
    (coordinated || !("operator" in left.condition) && left.condition.quantity &&
      !("operator" in right.condition) && right.condition.quantity) && left.span && right.span &&
    left.kind === right.kind && left.span.start === right.span.start && left.span.end === right.span.end &&
    equalStructuredValues(left.condition, right.condition) &&
    equalStructuredValues(left.conditionTiming, right.conditionTiming));
}

/** A unanimous label is wording only. It cannot establish a shared code or a translation. */
export function sharedConditionDisplay(
  condition: Extract<CanonicalInstructionCondition, { text: string }>
): string | undefined {
  if (condition.text.trim() || condition.normalized?.trim()) return undefined;
  const entries = condition.codings;
  const first = condition.coding ?? entries?.[0], display = first?.display?.trim();
  if (!first || !entries?.length) return display || undefined;
  if (!display) {
    let retained: string | undefined;
    for (const entry of entries) {
      if (!codingEquivalent(first, entry)) return undefined;
      const label = entry.display?.trim();
      if (label && retained && label !== retained) return undefined;
      if (label) retained = label;
    }
    return retained;
  }
  for (let index = condition.coding ? 0 : 1; index < entries.length; index++) {
    const label = entries[index].display?.trim();
    if (label ? label !== display : !codingEquivalent(first, entries[index])) return undefined;
  }
  return display;
}

/** The translated display is eligible only when that coding owns the label.
 * Explicit finding text and conflicting displays remain independent. */
export function conditionDisplayTranslation(
  condition: Extract<CanonicalInstructionCondition, { text: string }>, locale: string
): string | undefined {
  if (condition.text.trim() || condition.normalized?.trim()) return undefined;
  const first = condition.coding ?? condition.codings?.[0];
  if ((first?.display?.trim() || condition.codings?.some(entry => entry.display?.trim())) &&
      !sharedConditionDisplay(condition)) return undefined;
  if (!first) return undefined;
  let translated = localizedValue(first.i18n, locale)?.trim();
  let missing = !translated, sameFinding = Boolean(first.code);
  for (const entry of condition.codings ?? []) {
    if (entry === first) continue;
    if (!codingEquivalent(first, entry) || first.version !== entry.version) sameFinding = false;
    const wording = localizedValue(entry.i18n, locale)?.trim();
    if (!wording) missing = true;
    else if (translated && translated !== wording) return undefined;
    else translated = wording;
  }
  // Only annotations of this very same finding can share a missing display translation.
  return missing && !sameFinding ? undefined : translated || undefined;
}

/** Only the same coded finding supplies the realizer's registered finite form. */
export function codedInstructionConditionDefinition(condition: Extract<CanonicalInstructionCondition, { text: string }>) {
  // A code-only leaf has no authored qualifier to discard. Reuse the existing
  // registered-finding lookup; unknown codes still provide no wording authority.
  if (!condition.text.trim() && !condition.normalized?.trim() && !condition.coding?.display?.trim()) {
    if (condition.coding) return resolveMedicationConditionFinding("", condition.coding);
    const entries = condition.codings;
    if (!entries?.length || entries[0].display?.trim()) return undefined;
    // Repeated Coding entries can name one finding. A different identity or
    // independently supplied wording is not evidence for choosing the first.
    for (let index = 1; index < entries.length; index++)
      if (entries[index].display?.trim() || !codingEquivalent(entries[0], entries[index])) return undefined;
    return resolveMedicationConditionFinding("", entries[0]);
  }
  const definition = condition.coding && resolveSymptomDefinition(condition.normalized ?? condition.text);
  if (!definition || !codingEquivalent(definition.coding, condition.coding)) return undefined;
  if (condition.aspect) return definition;
  const wording = resolveWholePrnSymptom(condition.text);
  return wording && codingEquivalent(wording.coding, condition.coding) ? definition : undefined;
}

/** The selected condition can own the complete authored measurement source
 * without that source itself stating the typed comparison. */
export function selectedConditionCoversMeasurementSource(condition: CanonicalInstructionCondition): boolean {
  if ("operator" in condition || !condition.measurement) return false;
  const source = condition.measurement.text?.trim();
  return Boolean(source && selectedConditionCoversBody(condition, source));
}

/** Supplied condition wording covers a typed measurement through its complete
 * typed source or a registered comparison with the same live meaning. */
export function measurementConditionWordingCovered(
  condition: CanonicalInstructionCondition, locale: string, displayedWording: string | undefined = undefined,
  comparisonOnly = false
): boolean {
  if ("operator" in condition || !condition.measurement) return false;
  const supplied = (displayedWording ?? localizedValue(condition.i18n, locale))?.trim();
  if (!supplied) return false;
  const selected = condition.measurement;
  const sameMeasurement = (value: typeof selected): boolean =>
    isMeasurementName(value.name, selected.name) && value.operation === selected.operation &&
    value.value === selected.value && measurementUnitIdentity(value.unit) === measurementUnitIdentity(selected.unit);
  // An observation label never states an operator or threshold. Its source
  // can be a whole comparison even when the chosen translation is just a name.
  if (isMeasurementName(supplied, selected.name)) return false;
  if (supplied === realizeMedicationMeasurement(selected)) return true;
  const measurementSource = (displayedWording ?? selected.text)?.trim();
  if (!comparisonOnly && measurementSource && (displayedWording !== undefined || selectedConditionCoversMeasurementSource(condition))) {
    // The existing typed renderer also covers complete observation names and units
    // outside the registered grammar, without retaining extra authored wording.
    if (displayedWording === undefined && measurementSource === realizeMedicationMeasurement(selected)) return true;
    // A complete source may retain a trailing qualifier. Its leading comparison
    // still has to denote the selected measurement; a qualitative label cannot.
    const sourceLexicon = medicationConditionLexicalFeatures(inferMedicationLocale(measurementSource));
    const leading = sourceLexicon.leadingMeasurement;
    if (leading) {
      const match = leading.exec(measurementSource);
      if (match?.index === 0) {
        const expression = medicationConditionAtomLexeme(match[0], sourceLexicon).expression;
        if (expression?.kind === "predicate" && expression.value.kind === "measurement" &&
            sameMeasurement(expression.value)) return true;
      }
    } else {
      // Older providers may declare only a whole-phrase expression. Preserve
      // its own token boundaries without rewriting provider regular expressions.
      let end = measurementSource.length;
      while (end > 0) {
        const prefix = measurementSource.slice(0, end);
        const complete = sourceLexicon.measurement.exec(prefix);
        if (complete?.index === 0 && complete[0].length === prefix.length) {
          const expression = medicationConditionAtomLexeme(prefix, sourceLexicon).expression;
          if (expression?.kind === "predicate" && expression.value.kind === "measurement") {
            if (sameMeasurement(expression.value)) return true;
            break;
          }
        }
        const tail = /\s+\S+$/u.exec(prefix);
        if (!tail) break;
        end = tail.index;
      }
    }
  }
  return isCompleteMeasurementComparison(supplied, selected, medicationConditionLexicalFeatures(locale));
}

/** A translation of the measurement primitive covers exactly the source
 * carried by that primitive, even when the numbers are spelled out. */
export function translatedMeasurementCoversComparison(
  condition: Extract<CanonicalInstructionCondition, { text: string }>, locale: string, translated: string
): boolean {
  if (!condition.measurement || isMeasurementName(translated, condition.measurement.name)) return false;
  const source = condition.measurement.text;
  // A leading comparison with additional wording can have a translation
  // of just the observation and its qualifier. Require an exact comparison.
  return Boolean(source && measurementConditionWordingCovered(condition, inferMedicationLocale(source), source, true)) ||
    measurementConditionWordingCovered(condition, locale, translated);
}

/** The guard already owns its words. Add only the live comparison.
 * Preserve an installed renderer's own return, including an empty string. */
function uncoveredGuardMeasurement(
  adapter: InstructionActionLocaleAdapter, measurement: Parameters<typeof realizeMedicationMeasurement>[0],
  normalized?: string
): string | undefined {
  return adapter.renderConditionMeasurement
    ? adapter.renderConditionMeasurement(measurement, normalized, false)?.trim()
    : realizeMedicationMeasurement(measurement);
}

function conditionPredicateBody(condition: CanonicalInstructionCondition, body: string, locale: string): string {
  if ("operator" in condition || !condition.aspect) return body;
  const adapter = getInstructionActionLocaleAdapter(locale);
  return condition.aspect === "persists" ? adapter.parseConditionPersistence(body).body
    : adapter.parseConditionWorsening?.(body) ?? body;
}

function qualifyConditionAspect(
  text: string | undefined, condition: CanonicalInstructionCondition, locale: string, retainSourceWording = false
): string | undefined {
  if (!text || "operator" in condition || !condition.aspect || conditionBodyHasAspect(text, condition.aspect, locale)) return text;
  const adapter = getInstructionActionLocaleAdapter(locale);
  if (condition.aspect === "persists") return adapter.renderConditionBody(text, undefined, true);
  const authored = condition.text.trim();
  return adapter.renderConditionWorsening?.(text) ||
    (retainSourceWording && authored && conditionBodyHasAspect(authored, "worsens", locale) ? authored : undefined) ||
    (!adapter.renderConditionWorsening && !authored ? getInstructionActionLocaleAdapter("en").renderConditionWorsening?.(text) : undefined);
}

export function realizeCodedCondition(condition: CanonicalInstructionCondition, locale: string, words?: CourseLanguage,
  retainSourceWording = false, supplemental?: string): string | undefined {
  const adapter = getInstructionActionLocaleAdapter(locale);
  if ("operator" in condition) {
    if (!words && !adapter.joinConditionOperands) words = resolveCourseLanguage(locale);
    const parts: string[] = [];
    for (const operand of condition.operands) {
      const text = realizeCodedCondition(operand, locale, words, retainSourceWording) ||
        (!("operator" in operand) && (operand.coding?.code || operand.codings?.[0]?.code));
      if (!text) return undefined;
      parts.push("operator" in operand && operand.operator !== condition.operator ? "(" + text + ")" : text);
    }
    if (words) return condition.operator === "not" ? words.notPrefix + "(" + parts[0] + ")"
      : parts.join(condition.operator === "all" ? words.allSeparator : words.anySeparator);
    return adapter.joinConditionOperands!(condition.operator, parts);
  }
  if (condition.measurement) {
    const qualified = (text?: string) => qualifyConditionAspect(text, condition, locale, retainSourceWording);
    const supplied = supplemental ?? localizedValue(condition.i18n, locale);
    if (supplied && measurementConditionWordingCovered(condition, locale, supplemental)) return qualified(supplied);
    const translated = measurementTextTranslation(condition, locale);
    if (translated) {
      let observation = translated;
      if (!translatedMeasurementCoversComparison(condition, locale, translated)) {
        if (usesStockMeasurementComparison(adapter)) observation += measurementComparisonSuffix(condition.measurement);
        else {
          const comparison = uncoveredGuardMeasurement(adapter, condition.measurement, condition.normalized);
          if (comparison) observation = joinLocalizedTokens(locale, [translated, "(" + comparison + ")"]);
        }
      }
      return qualified(supplied && supplied !== translated
        ? joinLocalizedTokens(locale, [supplied, "(" + observation + ")"]) : observation);
    }
    if (supplied && isMeasurementName(supplied, condition.measurement.name) && usesStockMeasurementComparison(adapter))
      return qualified(supplied + measurementComparisonSuffix(condition.measurement));
    const measured = (supplied && selectedConditionCoversMeasurementSource(condition)
      ? adapter.renderConditionMeasurement?.(condition.measurement, condition.normalized, false)
      : adapter.renderConditionMeasurement?.(condition.measurement, condition.normalized))?.trim() ||
      condition.measurement.text?.trim() || condition.text?.trim() || condition.normalized?.trim();
    const wording = supplied && measured && supplied !== measured
      ? joinLocalizedTokens(locale, [supplied, "(" + measured + ")"]) : measured ?? supplied;
    // A wire measurement without its own text inherits the finding label.
    // A qualitative label alone cannot stand in for the live cutoff.
    if (adapter.renderConditionMeasurement ||
        measured && measurementConditionWordingCovered(condition, locale, measured)) return qualified(wording);
    const comparison = realizeMedicationMeasurement(condition.measurement, words);
    return qualified(wording ? joinLocalizedTokens(locale, [wording, "(" + comparison + ")"]) : comparison);
  }
  const counted = condition.quantity && adapter.renderCountedAdviceSituation?.(condition);
  if (counted) return counted;
  const selectedForm = localizedValue(condition.i18n, locale);
  const definition = codedInstructionConditionDefinition(condition);
  const registeredForm = definition ? localizedValue(definition.conditionI18n, locale) : undefined;
  // The selected finite condition form is not the nominal that an aspect
  // modifies. Recover that registered noun only for the same coded finding
  // and exact retained form; independently supplied wording stays selected.
  const suppliedDisplay = selectedForm === undefined
    ? conditionDisplayTranslation(condition, locale) ?? sharedConditionDisplay(condition) : undefined;
  const base = registeredForm !== undefined && selectedForm === registeredForm
    ? localizedValue(definition!.i18n, locale) ?? definition!.text ?? translatedArgumentConcept(condition, locale)
    : !selectedForm && condition.coding && !definition
      ? condition.text.trim() || suppliedDisplay || translatedArgumentConcept(condition, locale)
      : suppliedDisplay || translatedArgumentConcept(condition, locale) ||
        (selectedForm === undefined ? localizedValue(definition?.i18n, locale) ?? definition?.text ?? "" : "");
  const text = adapter.renderConditionBody(base,
    condition.aspect === "worsens" ? undefined : selectedForm ?? (suppliedDisplay ? undefined : registeredForm),
    condition.aspect === "persists");
  const authored = condition.text.trim();
  return condition.aspect === "worsens"
    ? adapter.renderConditionWorsening?.(text) ||
      (retainSourceWording && authored && conditionBodyHasAspect(authored, "worsens", locale) ? authored : undefined) ||
      (!adapter.renderConditionWorsening && !authored && text ? getInstructionActionLocaleAdapter("en").renderConditionWorsening?.(text) : undefined)
    : text;
}


/** Only live measurement daughters require the Boolean predicate's comparison output. */
export function instructionConditionHasMeasurement(condition: CanonicalInstructionCondition): boolean {
  if (!("operator" in condition)) return condition.measurement !== undefined;
  for (const operand of condition.operands)
    if (instructionConditionHasMeasurement(operand)) return true;
  return false;
}

function conditionHasRequestedWording(condition: CanonicalInstructionCondition, locale: string): boolean {
  if (!("operator" in condition)) return localizedValue(condition.i18n, locale) !== undefined ||
    Boolean(conditionDisplayTranslation(condition, locale)) || Boolean(condition.measurement && measurementTextTranslation(condition, locale));
  for (const operand of condition.operands) {
    if (conditionHasRequestedWording(operand, locale)) return true;
  }
  return false;
}


function allFindingsHaveWording(condition: CanonicalInstructionCondition, locale: string): boolean {
  if (!("operator" in condition)) return !condition.measurement && !condition.aspect &&
    localizedValue(condition.i18n, locale) !== undefined;
  return condition.operands.every(operand => allFindingsHaveWording(operand, locale));
}


/** Check each selected operand against its own part of the authored guard.
 * A qualifier on one side of OR must not be credited to the other side. */
export function conditionGuardCoverage(
  condition: CanonicalInstructionCondition, body: string, locale: string,
  translated = false, requireComparisons = false
): { wording: boolean; aspects: boolean } {
  if (!("operator" in condition)) {
    const predicate = conditionPredicateBody(condition, body, locale);
    let wording = requireComparisons && condition.measurement
      ? measurementConditionWordingCovered(condition, locale, predicate)
      : selectedConditionCoversBody(condition, body, locale);
    if (!wording && !(requireComparisons && condition.measurement) && translated) {
      const label = localizedValue(condition.i18n, locale) ?? conditionDisplayTranslation(condition, locale);
      wording = Boolean(label && medicationConditionStateWordingCovered(predicate, label, medicationConditionLexicalFeatures(locale)));
    }
    return { wording, aspects: !condition.aspect || conditionBodyHasAspect(body, condition.aspect, locale) };
  }
  // A negator owns one complete operand. Any words outside that
  // operand are still authored restrictions on the parent.
  if (condition.operator === "not") {
    const length = conditionNegationPrefixLength(body, medicationConditionLexicalFeatures(locale));
    const child = condition.operands[0];
    if (length === undefined || !child) return { wording: false, aspects: false };
    let part = body.slice(length).trim();
    if (part.startsWith("(") && part.endsWith(")")) part = part.slice(1, -1).trim();
    return conditionGuardCoverage(child, part, locale, translated, requireComparisons);
  }
  // Selected spans also support lists separated by punctuation or spaces.
  // Require exact leaves and only connective material between them.
  const span = condition.span;
  if (!requireComparisons && span && span.end - span.start === body.length && condition.text === body && condition.operands.length) {
    let end = 0, complete = true, aspects = true;
    for (const child of condition.operands) {
      if (!child.span || "operator" in child) { complete = false; break; }
      const start = child.span.start - span.start, stop = child.span.end - span.start;
      const gap = body.slice(end, start);
      if (start < end || stop > body.length || stop <= start ||
          (/[^\s,]/u.test(gap) && coordinationConnectorKind(gap) !==
            (condition.operator === "any" ? "disjunction" : "conjunction")) ||
          !selectedConditionCoversBody(child, body.slice(start, stop), locale)) { complete = false; break; }
      if (child.aspect && !conditionBodyHasAspect(body.slice(start, stop), child.aspect, locale)) {
        // Only a closing aspect on the selected final operand can be shared.
        // A prefix on an earlier operand cannot cover the later findings.
        const last = condition.operands[condition.operands.length - 1];
        const unqualified = conditionPredicateBody(child, body, locale);
        const closing = !("operator" in last) && (!last.aspect || last.aspect === child.aspect) &&
          last.span?.end === span.end && unqualified !== body && body.startsWith(unqualified) &&
          conditionBodyHasAspect(body.slice(last.span.start - span.start), child.aspect, locale);
        if (!closing) aspects = false;
      }
      end = stop;
    }
    if (complete && end === body.length) return { wording: true, aspects };
  }
  const terms = conditionSourceLexemes(body, 0, body.length, medicationConditionLexicalFeatures(locale));
  let wording = true, aspects = true;
  if (terms.length !== condition.operands.length * 2 - 1)
    return { wording: false, aspects: false };
  for (let i = 0; i < condition.operands.length; i++) {
    const child = condition.operands[i], term = terms[2 * i];
    if ("operator" in child || term.operator || i && terms[2 * i - 1].operator !== condition.operator)
      return { wording: false, aspects: false };
    const part = body.slice(term.start, term.end);
    const coverage = conditionGuardCoverage(child, part, locale, translated, requireComparisons);
    if (!coverage.wording) wording = false;
    if (!coverage.aspects) aspects = false;
  }
  return { wording, aspects };
}

/** Language of a graph's unparsed text. The locale an input is supplied under decides it,
 * unless the source states the same language more precisely. */
export function opaqueSourceLocale(graph: CanonicalInstructionGraph | undefined, supplied?: string): string | undefined {
  const source = normalizeLocaleTag(graph?.sourceLocale), given = normalizeLocaleTag(supplied);
  return !given || source?.startsWith(`${given}-`) ? source : given;
}

/** A fragment's text and translations in its authored language. */
export function opaqueWording(graph: CanonicalInstructionGraph, span: CanonicalSourceSpan, supplied?: string): PrimitiveWording {
  const element = span.sourceExtensions?.find(item => item.url === "text" && item.valueString === span.text)?._valueString;
  return { value: span.text, element, locale: normalizeLocaleTag(getPrimitiveLanguage(element)) ?? opaqueSourceLocale(graph, supplied) };
}

/** Registered wording of a verb named without its own action frame. */
function verbLabel(verb: string, locale: string): string | undefined {
  const definition = resolveMedicationInstructionAction(verb);
  return (baseLanguageTag(locale) === "en" ? definition?.display.toLowerCase() : localizedValue(definition?.i18n, locale)) ??
    registeredVerbLabel(verb, locale) ?? registeredNominalLabel(verb, locale);
}

const VERB_COORDINATOR = /\s*,\s*(?:n?or\s+|and\s+|หรือ|และ)?|\s+(?:n?or|and)\s+|\s*(?:หรือ|และ)\s*/iu;

/** Registered wording of every verb in a list, joined as a list, or nothing. */
function registeredVerbList(text: string, locale: string): string | undefined {
  const verbs: string[] = [];
  for (const part of text.split(VERB_COORDINATOR)) {
    const whole = verbLabel(part, locale);
    if (whole) { verbs.push(whole); continue; }
    // "split crush or chew" leaves out the commas.
    for (const word of part.split(/\s+/u)) {
      // A noun ("drink grapefruit juice") is no verb of the list.
      const wording = resolveMedicationInstructionAction(word) && verbLabel(word, locale);
      if (!wording) return undefined;
      verbs.push(wording);
    }
  }
  const last = verbs.pop();
  const both = /\band\b|และ/iu.test(text) && !/\bn?or\b|หรือ/iu.test(text);
  const thai = baseLanguageTag(locale) === "th";
  return verbs.length ? verbs.join(", ") + (thai ? both ? "และ" : "หรือ" : both ? " and " : " or ") + last : last;
}

/** "milk, antacids and iron" reads in Thai once every member has its own wording. */
export function coordinatedNominalLabel(arg: AdviceArgument, locale: string): string | undefined {
  const text = arg.text;
  if (baseLanguageTag(locale) !== "th") return undefined;
  const parts = text.trim().split(/\s*(,\s*(?:and|or)\s|,|\s(?:and|or)\s)\s*/iu);
  if (parts.length < 3) return undefined;
  let label = "";
  for (let index = 0; index < parts.length; index++) {
    if (index % 2) {
      const connector = /(and|or)/iu.exec(parts[index])?.[1].toLowerCase();
      label += connector === "or" ? " หรือ" : connector ? " และ" : ", ";
      continue;
    }
    let nominal = parts[index];
    if (arg.role === AdviceArgumentRole.Time) {
      // Only the first governor belongs to the frame. Each remaining
      // member can have its own governor and must be worded in full.
      const words = nominal.toLowerCase().split(/\s+/u);
      const relation = index ? resolveActionRelationSurface(words[0]) : undefined;
      if (relation && (relationHasSemanticClass(relation, "temporal") || relation === AdviceRelation.With ||
          relation === AdviceRelation.On && relation === arg.relation)) {
        const lead = localizeAdviceRelation(relation, locale, "temporal");
        if (!lead) return undefined;
        if (relation !== AdviceRelation.On) label += lead;
        words.shift();
        nominal = words.join(" ");
      }
      const event = resolveEventTimingExpression(words);
      const time = event?.length === words.length ? localizedTimeArgument(event.timing, locale) :
        /^(?:[01]?\d|2[0-3]):[0-5]\d$/u.test(nominal) ? nominal : undefined;
      if (time) { label = joinLocalizedTokens(locale, [label, time]); continue; }
    }
    const member = registeredNominalLabel(nominal, locale) ??
      localizedValue(resolveMedicationInstructionConcept(nominal)?.i18n, locale);
    if (!member) return undefined;
    label += member;
  }
  return label;
}

/** "chew it, or break it": the parser can keep the second verb in the first
 * one's object. Word it only when the object and the verb are both registered. */
export function coordinatedVerbLabel(text: string, locale: string): string | undefined {
  const match = /^(?:(.+?)\s*,?\s+)?(or|and)\s+(.+?)(?:\s+it)?$/iu.exec(text.trim()) ??
    /^()(หรือ|และ)\s*(.+)$/u.exec(text.trim());
  const thai = match?.[2] === "หรือ" ? "or" : match?.[2] === "และ" ? "and" : undefined;
  if (!match || !thai && baseLanguageTag(locale) === "en") return undefined;
  // Activities named side by side ("eating or drinking") are all verbs.
  if (match[1] && text.trim().split(VERB_COORDINATOR).every(part => resolveMedicationInstructionAction(part)))
    return registeredVerbList(text.trim(), locale);
  // Thai leaves out the repeated pronoun.
  const object = match[1] && match[1].toLowerCase() !== "it" ? registeredSubstanceWording(match[1], locale) : "";
  if (object === undefined) return undefined;
  const key = thai ?? match[2].toLowerCase();
  const connector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[key], locale) ?? (thai && key);
  if (!connector) return undefined;
  const tail = match[3].split(/\s+/u);
  const verb = verbLabel(match[3], locale);
  if (verb) return joinLocalizedTokens(locale, [object, connector, verb]);
  const head = tail.length > 1 && verbLabel(tail[0], locale);
  const target = head && registeredSubstanceWording(tail.slice(1).join(" "), locale);
  return head && target ? joinLocalizedTokens(locale, [object, connector, head, target]) : undefined;
}

const PROHIBITION_LEADS: ReadonlyArray<{ lead: RegExp; en: string; th: string }> = [
  { lead: /^(?:do\s+not|don['’]t)\s+|^(?:ห้าม|อย่า)\s*/iu, en: "Do not", th: "ห้าม" },
  { lead: /^must\s+not\s+/iu, en: "Must not", th: "ห้าม" },
  { lead: /^never\s+/iu, en: "Never", th: "ห้าม" },
  { lead: /^should\s+not\s+|^ไม่ควร\s*/iu, en: "Should not", th: "ไม่ควร" }
];

/** An unparsed list of prohibited verbs ("do not break or chew") is complete
 * only when every verb has registered wording. It remains unparsed in the graph. */
export function translatedProhibitionList(text: string, locale: string): string | undefined {
  const source = text.trim().replace(/[.!?]+$/u, "");
  const thai = baseLanguageTag(locale) === "th";
  if (!thai && baseLanguageTag(locale) !== "en") return undefined;
  for (const words of PROHIBITION_LEADS) {
    const lead = words.lead.exec(source)?.[0];
    if (!lead) continue;
    const listed = registeredVerbList(source.slice(lead.length), locale);
    if (!listed) return undefined;
    return thai ? words.th + listed : words.en + " " + listed;
  }
  return undefined;
}

const SITE_CONTACT_WARNINGS: ReadonlyArray<{ lead: RegExp; th: string }> = [
  { lead: /^(?:avoid|prevent)\s+contact\s+with\s+/iu, th: "หลีกเลี่ยงไม่ให้ยาสัมผัส" },
  { lead: /^(?:do\s+not|don['’]t)\s+(?:allow|let)\s+(?:it|this|(?:the\s+)?(?:cream|medicine|medication))\s+(?:to\s+)?(?:touch|contact)\s+/iu,
    th: "ห้ามให้ยาสัมผัส" },
  { lead: /^(?:do\s+not|don['’]t)\s+(?:get|let)\s+(?:(?:it|this|(?:the\s+)?(?:cream|medicine|medication))\s+)?(?:get\s+)?(?:in|into)\s+/iu,
    th: "ระวังอย่าให้ยาเข้า" }
];

/** "Avoid contact with the eyes and mouth" reads in Thai once every place has
 * registered wording. The warning remains unparsed in the graph. */
function translatedSiteContactWarning(text: string, locale: string): string | undefined {
  if (baseLanguageTag(locale) !== "th") return undefined;
  const source = text.trim().replace(/[.!?]+$/u, "");
  for (const warning of SITE_CONTACT_WARNINGS) {
    const lead = warning.lead.exec(source)?.[0];
    if (!lead) continue;
    let body = "";
    for (const part of source.slice(lead.length).split(/\s*(,\s*(?:and|or)\b|,|\b(?:and|or)\b)\s*/iu)) {
      const connector = /^(?:,\s*)?(and|or)$/iu.exec(part)?.[1].toLowerCase();
      if (connector || part === ",") { body += connector === "or" ? "หรือ" : connector ? "และ" : ", "; continue; }
      const place = part.replace(/^(?:the|your)\s+/iu, "");
      const label = place && (registeredNominalLabel(place, locale) ?? getInstructionActionLocaleAdapter(locale).bodySiteTranslation?.(place));
      if (!label || /[a-z]/iu.test(label)) return undefined;
      body += label;
    }
    return warning.th + body;
  }
  return undefined;
}

/** Wording for a source fragment in its span's language. Only the intact span owns its translations. */
export function translatedVehicleDuration(text: string, locale: string): string | undefined {
  if (baseLanguageTag(locale) !== "th") return;
  const vehicle = /^(?:drug|medicine|medication) in (.+) over (\w+) (hours?|minutes?)$/iu.exec(text.trim());
  if (!vehicle) return;
  const liquid = registeredSubstanceWording(vehicle[1], locale);
  const duration = DOSE_NUMBER_WORDS.get(vehicle[2].toLowerCase()) ?? Number(vehicle[2]);
  if (liquid && Number.isFinite(duration) && duration > 0)
    return "ยาใน" + liquid + " ใช้เวลา " + duration + (/hour/iu.test(vehicle[3]) ? " ชั่วโมง" : " นาที");
}

/** A time governor can be translated only with its entire registered complement. */
export function translatedActivityWindow(text: string, locale: string): string | undefined {
  const split = text.indexOf(" ");
  if (split < 1) return undefined;
  const relation = resolveActionRelationSurface(text.slice(0, split).toLowerCase());
  if (!relation || !relationHasSemanticClass(relation, "temporal")) return undefined;
  const label = registeredNominalLabel(text.slice(split + 1), locale);
  const lead = label && localizeAdviceRelation(relation, locale);
  return lead && joinLocalizedTokens(locale, [lead, label]);
}

function opaqueWordingTranslation(span: CanonicalSourceSpan, fragment: CanonicalSourceSpan, locale: string,
  graph: CanonicalInstructionGraph): string | undefined {
  const wording = opaqueWording(graph, span);
  // A translation supplied for exactly this locale wins, even over text that already looks like it.
  const exact = fragment === span ? getPrimitiveTranslations(wording.element)?.[normalizeLocaleTag(locale) ?? locale] : undefined;
  const supplied = exact?.trim() ||
    primitiveWordingFor(fragment === span ? wording : { value: fragment.text, locale: wording.locale }, locale)?.trim();
  if (supplied) return supplied;
  if (baseLanguageTag(wording.locale ?? inferMedicationLocale(fragment.text, "en")) === baseLanguageTag(locale)) return undefined;
  return registeredNominalLabel(fragment.text, locale) ?? translatedActivityWindow(fragment.text, locale) ?? translatedVehicleDuration(fragment.text, locale) ?? translatedProhibitionList(fragment.text, locale) ??
    translatedSiteContactWarning(fragment.text, locale);
}

/** Whether a label in this locale shows every unparsed span exactly as authored. */
export function opaqueSpansKeepSourceWording(graph: CanonicalInstructionGraph, locale: string): boolean {
  return !graph.opaqueSpans?.some(span => (opaqueWordingTranslation(span, span, locale, graph) ?? span.text.trim()) !== span.text.trim());
}

/** Advice can consume part of a span. Only the intact span owns its translation. */
function opaqueFragments(graph: CanonicalInstructionGraph, span: CanonicalSourceSpan, ranges: readonly TextRange[]) {
  if (!ranges.length) return [span];
  const fragments: CanonicalSourceSpan[] = [];
  for (const range of uncoveredSourceRanges(span, ranges)) {
    const part = range.start === span.start && range.end === span.end ? span
      : trimOpaqueSpan(graph.sourceText, range.start, range.end);
    if (part) fragments.push(part);
  }
  return fragments;
}

/** A translation belongs to the complete current parent text. A stale
 * retained primitive cannot authorize a changed clinical restriction. */
export function compoundWordingTranslation(
  condition: CanonicalInstructionCondition | undefined, locale: string
): string | undefined {
  if (!condition || !("operator" in condition) || !condition.text) return;
  const field = condition.sourceExtensions?.find(entry =>
    entry.url === "text" && entry.valueString === condition.text);
  return getPrimitiveTranslation(field?._valueString, locale)?.trim() || undefined;
}

export function retainedCompoundWording(
  condition: CanonicalInstructionCondition | undefined, locale?: string
): string | undefined {
  if (!condition || !("operator" in condition)) return undefined;
  const text = condition.text?.trim();
  if (!text || conditionGuardCoverage(condition, text, locale ?? inferMedicationLocale(text)).wording) return undefined;
  return text;
}

/** A separately owned time does not authorize a partial predicate to replace
 * an authored qualifier. The realizer and wording audit share this decision. */
export function instructionConditionRetainsAuthoredQualifier(
  relation: CanonicalInstructionRelation, sourceLocale: string
): boolean {
  const condition = relation.condition;
  if (!condition) return false;
  if (retainedCompoundWording(relation.condition, sourceLocale)) return true;
  if (!relation.text) return false;
  if (!relation.conditionTiming && !("operator" in condition)) {
    const body = conditionRelationBody(relation.text, relation.kind);
    return Boolean(body && !selectedConditionCoversBody(condition, body, sourceLocale));
  }
  return !selectedConditionCoversRelationSource(relation, sourceLocale);
}

/** A registered measured nominal, such as a seven-day medication break,
 * owns its elapsed duration. An unregistered provider concept keeps that
 * reading too, because only its measured valence attaches the quantity. */
function isMeasuredActivity(arg: AdviceArgument): boolean {
  if (arg.measuredActivity) return true;
  if (!arg.conceptId) return false;
  const definition = getMedicationInstructionConcept(arg.conceptId);
  return !definition || !!definition.measuredActivity;
}

function isActivityOffset(arg: AdviceArgument): boolean {
  return hasDirectedActivityDuration(arg) && !isMeasuredActivity(arg);
}

/** "30 minutes before dialysis" is not "before dialysis for 30 minutes".
 * An unknown unit alone is no evidence that the two orders differ. */
export function sameActivityReading(left: AdviceArgument, right: AdviceArgument): boolean {
  return !hasDirectedActivityDuration(left) && !hasDirectedActivityDuration(right) ||
    isMeasuredActivity(left) === isMeasuredActivity(right);
}

/** An unknown value leaves only the activity and its relation to display. */
function hasKnownAmount(quantity: NonNullable<AdviceArgument["quantity"]>): boolean {
  return quantity.value !== undefined || quantity.range?.low !== undefined || quantity.range?.high !== undefined;
}

function hasDirectedActivityDuration(arg: AdviceArgument): boolean {
  return arg.role === AdviceArgumentRole.Activity && !!arg.quantity &&
    (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After) &&
    !!getQuantityDurationUnit(arg.quantity);
}

/** The measured condition and its audit select the same complete Activity.
 * A registered head cannot translate an extra authored qualification. */
export function measuredConditionActivityAnchor(timing: AdviceArgument, locale: string) {
  return hasDirectedActivityDuration(timing) ? activityAnchor(timing, locale) : undefined;
}

function activityAnchor(timing: AdviceArgument, locale: string) {
  const stock = timing.normalized && localizedTimeArgument(timing.normalized, "en");
  const selected = localizedValue(timing.i18n, locale) ??
    (timing.normalized && (!timing.text || timing.text === timing.normalized ||
      stock && normalizedInstructionSurface(stock) === normalizedInstructionSurface(timing.text))
      ? localizedTimeArgument(timing.normalized, locale) : undefined);
  if (selected !== undefined) return { text: selected, retained: false };
  const source = timing.text || translatedArgumentConcept(timing, locale);
  const activity = !source && !timing.coding && timing.conceptId
    ? getMedicationInstructionConcept(timing.conceptId)
    : instructionConceptDefinitionForWording(source, timing.coding);
  if (activity?.role === AdviceArgumentRole.Activity) {
    const label = (activity.coding?.i18n && timing.coding && (!source ||
      normalizedInstructionSurface(source) === normalizedInstructionSurface(activity.coding.display ?? ""))
      ? localizedInstructionConceptText(timing, locale) : undefined) ?? localizedValue(activity.i18n, locale) ??
      (baseLanguageTag(locale) === "en" ? activity.display : undefined);
    if (label !== undefined) return { text: label, retained: false };
  }
  const nominal = registeredNominalLabel(source, locale);
  if (nominal !== undefined) return { text: nominal, retained: false };
  return { text: source, retained: Boolean(source) };
}

/** The caller has established the displacement. A local unit label can remain
 * in its amount without a registered time dimension. */
function realizeActivityOffset(arg: AdviceArgument, amount: string | undefined, locale: string): string {
  const anchor = activityAnchor(arg, locale);
  return joinLocalizedTokens(locale, [
    amount, localizeAdviceRelation(arg.relation!, locale, "temporal") ?? arg.relation, anchor.text
  ]);
}

/** The offset comes from another argument, so a measured activity such as
 * a two-hour infusion still states its own duration. */
function realizeSeparateOffset(activity: AdviceArgument, amount: string | undefined, locale: string): string {
  return activity.quantity && hasKnownAmount(activity.quantity)
    ? joinLocalizedTokens(locale, [amount, localizeAdviceRelation(activity.relation!, locale, "temporal") ?? activity.relation,
      translatedArgument(activity, locale)])
    : realizeActivityOffset(activity, amount, locale);
}

function lastingActivity(activity: string, amount: string, locale: string): string {
  const { durationPrefix, quantitySeparator } = localeRealizationProfile(locale);
  return activity + (amount && quantitySeparator + (durationPrefix ? durationPrefix + quantitySeparator : "") + amount);
}

function realizeConditionTiming(timing: AdviceArgument, locale: string): string | undefined {
  if (isActivityOffset(timing)) return realizeActivityOffset(
    timing, translatedQuantity(timing.quantity!, locale), locale);
  if (hasDirectedActivityDuration(timing)) {
    // The activity itself lasts this long, so its duration follows its name.
    return lastingActivity(realizeActivityOffset(timing, undefined, locale), translatedQuantity(timing.quantity!, locale), locale);
  }
  const time = translatedArgument(timing, locale);
  return realizeTimeArgument({
    locale, selectedTime: timing, timeRelation: timing.relation, time: qualifiedPointSource(timing, time, locale) ?? time
  });
}

/** The time of a condition as its evaluator is asked: "30 minutes after exercise"
 * is an offset, while "after exercise for 30 minutes" measures the exercise. */
export function statedConditionTiming(timing: AdviceArgument): string {
  const activity = hasDirectedActivityDuration(timing) ? realizeConditionTiming(timing, "en") : undefined;
  if (activity) return activity;
  const { quantity } = timing, amount = quantity && hasKnownAmount(quantity) ? translatedQuantity(quantity, "en") : "";
  if (!timing.relation) return [amount, timing.text].filter(Boolean).join(" ");
  const tokens = lexInput(timing.text);
  const measure = quantity && clinicalDurationAt({ tokens }, 0, true);
  const marker = tokens[measure?.end ?? 0];
  if (marker && resolveActionRelationSurface(key(marker)) === timing.relation)
    return measure ? timing.text : [amount, timing.text].filter(Boolean).join(" ");
  return [amount, timing.relation, timing.text].filter(Boolean).join(" ");
}

/** A whole predicate label cannot cover an independently qualified edge. */
export function selectedCompoundConditionWording(relation: CanonicalInstructionRelation) {
  const condition = relation.condition;
  const node = condition && "operator" in condition ? condition.text?.trim() : undefined;
  if (!node || !relation.text) return node;
  const body = conditionRelationBody(relation.text, relation.kind);
  return body && (node === body || extendsInstructionWording(node, body)) ? node : undefined;
}

/** The edge's own predicate, apart from a separately owned closing Time. */
function conditionEdgePredicate(relation: CanonicalInstructionRelation): string | undefined {
  const text = relation.text ?? "", timing = relation.conditionTiming, span = relation.span;
  if (!timing) return conditionRelationBody(text, relation.kind);
  const label = timing.text?.trim();
  const start = timing.span && span && timing.span.end === span.end && span.end - span.start === text.length
    ? timing.span.start - span.start
    : label && text.toLowerCase().endsWith(label.toLowerCase()) && !timing.quantity ? text.length - label.length : undefined;
  if (start === undefined) {
    // An edge that never states its separate Time is the complete predicate.
    const body = conditionRelationBody(text, relation.kind);
    return body && label && !text.toLowerCase().includes(label.toLowerCase()) && !closingEventTime(body, "en") ? body : undefined;
  }
  let prefix = text.slice(0, start).trim();
  // The Time can begin at its anchor, after the word that governs it.
  if (timing.relation) for (const surface of getAdviceRelationSurfaceForms(timing.relation)) {
    const lead = surface.trim();
    if (!lead || !prefix.toLowerCase().endsWith(lead.toLowerCase())) continue;
    prefix = prefix.slice(0, -lead.length).trim();
    break;
  }
  return conditionRelationBody(prefix, relation.kind);
}

function everyFindingHasWording(condition: CanonicalInstructionCondition, locale: string): boolean {
  if ("operator" in condition) return condition.operands.every(operand => everyFindingHasWording(operand, locale));
  return conditionHasRequestedWording(condition, locale);
}

/** Target wording of each finding the condition has already selected. */
function selectedFindingWordings(condition: CanonicalInstructionCondition | undefined, sourceLocale: string, locale: string): SelectedFindingWording[] {
  if (!condition) return [];
  if ("operator" in condition) {
    const findings: SelectedFindingWording[] = [];
    for (const operand of condition.operands) findings.push(...selectedFindingWordings(operand, sourceLocale, locale));
    return findings;
  }
  return [{ text: conditionPredicateBody(condition, condition.text, sourceLocale), label: localizedValue(condition.i18n, locale) ?? conditionDisplayTranslation(condition, locale) }];
}

/** A composed translation of the complete authored predicate, qualifier
 * included, when the selected findings alone would drop or retain wording. */
export function translatedConditionEdge(
  relation: CanonicalInstructionRelation, sourceLocale: string, targetLocale: string
): string | undefined {
  const condition = relation.condition;
  if (condition && (instructionConditionHasMeasurement(condition) ||
      !instructionConditionRetainsAuthoredQualifier(relation, sourceLocale) &&
      everyFindingHasWording(condition, targetLocale))) return undefined;
  // A longer parent wording carries a qualifier that the edge text lacks.
  const predicate = selectedCompoundConditionWording(relation) ?? conditionEdgePredicate(relation);
  // An aspect selected beyond the authored words has to come from the typed findings.
  if (!predicate || condition && instructionConditionHasAspect(condition) &&
      !conditionGuardCoverage(condition, predicate, sourceLocale, false, true).aspects) return undefined;
  const body = translateFindingPredicate(predicate, sourceLocale, targetLocale, selectedFindingWordings(condition, sourceLocale, targetLocale));
  if (!body) return undefined;
  const timing = relation.conditionTiming && realizeConditionTiming(relation.conditionTiming, targetLocale);
  return getInstructionActionLocaleAdapter(targetLocale).joinConditionLead(
    localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind, joinLocalizedTokens(targetLocale, [body, timing]));
}

function localizeConditionRelationText(
  relation: CanonicalInstructionRelation,
  sourceLocale: string,
  targetLocale: string,
  selectedInlineBody?: string,
  selectedInlineBodyCoversTiming = true
): string | { authored: string } | undefined {
  // "งดน้ำ if glucose below 70": a condition can be written in another language than its direction.
  if (relation.text?.trim()) sourceLocale = medicationSourceLocale(relation.text, sourceLocale);
  if (relation.kind === AdviceRelation.If && /^for\s/iu.test(relation.text ?? "") &&
      baseLanguageTag(targetLocale) === "en" && selectedInlineBody === undefined)
    return { authored: trimSemanticText(relation.text!) };
  const targetAdapter = getInstructionActionLocaleAdapter(targetLocale);
  // Prefer the complete node wording when the edge names just its prefix.
  // Independently qualified edge text remains authoritative.
  // A supplied translation can own the whole parent even when the
  // operands exhaust its source wording. Without one, keep only a
  // parent that contributes wording beyond the typed operands.
  const parent = selectedInlineBody === undefined && selectedCompoundConditionWording(relation);
  const translated = parent && compoundWordingTranslation(relation.condition, targetLocale);
  const compound = parent && (translated ? parent : retainedCompoundWording(relation.condition, sourceLocale));
  let text = compound ? targetAdapter.joinConditionLead(
    localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind, translated || compound)
    : selectedInlineBody === undefined ? trimSemanticText(relation.text ?? "")
    : targetAdapter.joinConditionLead(localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind, selectedInlineBody);
  if (!text && !relation.condition && !relation.conditionTiming) return undefined;
  const targetLanguage = baseLanguageTag(targetLocale) ?? targetLocale.toLowerCase();
  const sourceLanguage = selectedInlineBody !== undefined ? targetLanguage
    : baseLanguageTag(sourceLocale) ?? sourceLocale.toLowerCase();
  // The relation owns its complete wording; a separately selected timing
  // daughter adds to that wording rather than replacing it with a partial leaf.
  const timing = relation.conditionTiming;
  // Aspect belongs to the condition head. Retain the selected final time
  // boundary while proving coverage, even when the wire omitted spans.
  const suffix: { start?: number } | undefined = timing && relation.condition &&
    !("operator" in relation.condition) && relation.condition.aspect ? {} : undefined;
  // A span on the original edge can describe its own text. Once the
  // predicate supplies the wording, only that wording can cover the Time.
  // A span inside the edge can locate only a measured Time's anchor, so its
  // measure still needs the wording check.
  // Typed clock windows can bound wording that only names a part of the day.
  const windows = timing?.clockAlternatives?.length ? timing.clockAlternatives : undefined;
  const windowWording = windows && timing!.text?.trim();
  const inWording = Boolean(windowWording && text.includes(windowWording));
  const windowsStated = inWording && !missingClockOptions(timing!) && coversClockWindows(windowWording!, windows!, sourceLocale);
  const authoredEdge = !compound && !windows && timing?.span && relation.span && !timing.quantity &&
    timing.span.start >= relation.span.start && timing.span.end <= relation.span.end;
  const covered = selectedInlineBody === undefined && !windows && timing && text &&
    (!timing.span || !relation.span || compound || timing.quantity)
    ? selectedConditionTimeWording(text, timing, translated ? targetLocale : sourceLocale, true, suffix) : undefined;
  if (covered !== undefined) text = covered;
  const sourceOwnsTiming = selectedInlineBody !== undefined ? selectedInlineBodyCoversTiming :
    authoredEdge || covered !== undefined || windowsStated;
  // Wording already present keeps its place; only the unstated bounds follow.
  const separate = timing && !sourceOwnsTiming
    ? inWording ? { ...timing, text: "", i18n: undefined } : timing : undefined;
  if (!translated && selectedInlineBody === undefined && sourceLanguage !== targetLanguage && text) {
    const composed = translatedConditionEdge(relation, sourceLocale, targetLocale);
    if (composed) return composed;
  }
  // Inherited grammar can reuse source wording, but an explicitly supplied
  // label for the requested locale still belongs to the selected condition.
  if (text && (sourceLanguage === targetLanguage || sourceLanguage === targetAdapter.locale &&
      (!relation.condition || !conditionHasRequestedWording(relation.condition, targetLocale)) ||
      compound || instructionConditionRetainsAuthoredQualifier(relation, sourceLocale))) {
    const extra = separate ? realizeConditionTiming(separate, targetLocale) : undefined;
    const retained = extra ? joinLocalizedTokens(targetLocale, [text, extra]) : text;
    const condition = relation.condition;
    if (condition && !("operator" in condition) && condition.aspect) {
      const bodyLocale = selectedInlineBody !== undefined || translated ? targetLocale : sourceLocale;
      if (selectedInlineBody !== undefined && timing && sourceOwnsTiming)
        selectedConditionTimeWording(text, timing, bodyLocale, true, suffix);
      const spanStart = sourceOwnsTiming && timing?.span && relation.span &&
        timing.span.end === relation.span.end && relation.span.end - relation.span.start === text.length
        ? timing.span.start - relation.span.start : undefined;
      let prefix = text.slice(0, suffix?.start ?? spanStart).trim();
      // A Time span may start at its anchor, after the relation word that governs it.
      const governor = spanStart !== undefined && timing?.relation
        ? localizeAdviceRelation(timing.relation, bodyLocale) ?? timing.relation : undefined;
      if (governor && prefix.toLowerCase().endsWith(" " + governor)) prefix = prefix.slice(0, -governor.length).trim();
      const body = conditionRelationBody(prefix, relation.kind) ?? prefix;
      const coverage = conditionGuardCoverage(condition, body, bodyLocale, false, true);
      if (condition.measurement) {
        // Authored edges and selected inline labels share the same coverage
        // decision. Qualify the comparison before its independently owned Time.
        if (coverage.wording && coverage.aspects) return retained;
        if (!coverage.aspects) {
          const qualified = coverage.wording ? qualifyConditionAspect(body, condition, targetLocale)
            : realizeCodedCondition(condition, targetLocale, undefined, false, body);
          if (qualified) return retained.replace(body, () => qualified);
        }
      } else if (!coverage.aspects) {
        const predicate = realizeCodedCondition(condition, targetLocale);
        if (predicate) return joinLocalizedTokens(targetLocale, [retained, "(" + predicate + ")"]);
      }
    }
    if (selectedInlineBody === undefined && condition && "operator" in condition &&
        (instructionConditionHasMeasurement(condition) || instructionConditionHasAspect(condition))) {
      const sourceBody = compound || conditionRelationBody(text, relation.kind);
      if (sourceBody) {
        const comparisons = instructionConditionHasMeasurement(condition);
        const coverage = conditionGuardCoverage(condition, translated || sourceBody, translated ? targetLocale : sourceLocale,
          Boolean(translated), comparisons);
        if (coverage.aspects && (!comparisons || coverage.wording)) return retained;
      }
      const measured = realizeCodedCondition(condition, targetLocale);
      // This is the actual typed output, realized once. Literal equality alone
      // avoids repeating an identical selected sentence; it proves no synonymy.
      if (measured && measured !== sourceBody) return joinLocalizedTokens(targetLocale, [
        retained.replace(/[.!?]$/u, ""), "(" + measured + ")"
      ]);
    }
    if (selectedInlineBody === undefined && condition && !("operator" in condition) && condition.measurement) {
      const sourceBody = conditionRelationBody(text, relation.kind);
      if (sourceBody && !conditionGuardCoverage(condition, sourceBody, targetLocale, false, true).wording) {
        const measured = condition.aspect || measurementTextTranslation(condition, targetLocale)
          ? realizeCodedCondition(condition, targetLocale)
          : uncoveredGuardMeasurement(targetAdapter, condition.measurement, condition.normalized);
        // A leading guard shares its sentence with the following action.
        // A trailing guard can end the complete authored instruction.
        if (measured) return joinLocalizedTokens(targetLocale, [
          retained.replace(/[.!?]$/u, ""), "(" + measured + ")"
        ]);
      }
    }
    return retained;
  }
  // "Pain and fever are absent": a closing predicate that stays untranslated may govern every finding before it.
  const findings = relation.condition && "operator" in relation.condition && relation.condition.operator !== "not" &&
    selectedInlineBody === undefined && text && sourceLanguage !== targetLanguage ? relation.condition.operands : undefined;
  const closing = findings?.[findings.length - 1];
  if (closing && !("operator" in closing) && !closing.coding && !closing.i18n &&
      findings?.some(item => !("operator" in item) && localizedValue(item.i18n, targetLocale)) &&
      realizeCodedCondition(closing, targetLocale) === closing.text) {
    const sourceText = localizeConditionRelationText(relation, sourceLocale, sourceLocale);
    if (sourceText) return sourceText;
  }
  const predicate = relation.condition && realizeCodedCondition(relation.condition, targetLocale, undefined,
    sourceLanguage === targetLanguage);
  if (predicate) {
    const body = timing
      ? selectedConditionTimeWording(predicate, timing, targetLocale, true) ??
        joinLocalizedTokens(targetLocale, [predicate, realizeConditionTiming(timing, targetLocale)])
      : predicate;
    return targetAdapter.joinConditionLead(
      localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind, body);
  }
  // An unavailable target aspect realizer must retain the complete selected
  // source condition, including its relation, Boolean structure and timing.
  if (relation.condition && sourceLanguage !== targetLanguage) {
    const sourceText = localizeConditionRelationText(relation, sourceLocale, sourceLocale);
    if (sourceText) return sourceText;
  }
  if (relation.condition && !("operator" in relation.condition) &&
      relation.condition.aspect === "worsens" && !relation.text?.trim()) {
    const fallback = realizeCodedCondition({ ...relation.condition, text: "" }, targetLocale);
    if (fallback) {
      const body = timing
        ? selectedConditionTimeWording(fallback, timing, targetLocale, true) ??
          joinLocalizedTokens(targetLocale, [fallback, realizeConditionTiming(timing, targetLocale)])
        : fallback;
      return targetAdapter.joinConditionLead(
        localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind, body);
    }
  }
  const rawBody = conditionRelationBody(text, relation.kind);
  let body: string | undefined;
  if (rawBody) {
    const sourceAdapter = getInstructionActionLocaleAdapter(sourceLocale);
    const parsed = sourceAdapter.parseConditionPersistence(rawBody);
    const definition = resolveSymptomDefinition(parsed.body);
    if (definition) {
      const symptom = localizedValue(definition.i18n, targetLocale) ??
        definition.text ?? definition.coding?.display;
      if (symptom) {
        const conditionForm = localizedValue(definition.conditionI18n, targetLocale);
        body = targetAdapter.renderConditionBody(symptom, conditionForm, parsed.persists);
      }
    } else {
      const concept = resolveMedicationInstructionConcept(parsed.body);
      const action = concept ? undefined : resolveMedicationInstructionAction(parsed.body);
      if (concept || action) body = localizedValue(concept?.i18n, targetLocale) ??
        localizedValue(action?.i18n, targetLocale) ??
        concept?.display ?? action?.display;
      // A source-only comparison is display evidence. Localize its connector
      // without installing another predicate or changing the supplied measure.
      else if (!relation.condition && rawBody !== text && sourceLanguage !== targetLanguage &&
          medicationConditionLexicalFeatures(sourceLocale).measurement.test(rawBody)) body = rawBody;
    }
  }
  const extra = separate ? realizeConditionTiming(separate, targetLocale) : undefined;
  if (body) {
    const lead = localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind;
    return targetAdapter.joinConditionLead(lead, extra ? joinLocalizedTokens(targetLocale, [body, extra]) : body);
  }
  if (!text && separate) {
    const timingOnly = separate.relation ? extra : realizeConditionTiming({ ...separate, relation: relation.kind }, targetLocale);
    if (timingOnly) return timingOnly;
  }
  return text ? { authored: extra ? joinLocalizedTokens(targetLocale, [text, extra]) : text } : undefined;
}

/** A graph condition whose primary action is rendered by the clause formatter. */
export interface InstructionGraphPrimaryCondition {
  text: string;
  position: "pre" | "post";
  start: number;
  imperative: boolean;
  /** The same guard before its bare English finding was given a verb. */
  nominal?: string;
  /** Present only when this condition retains untranslated source wording. */
  sourceLocale?: string;
}

function inlineConditionLeafAgrees(
  argument: AdviceArgument, node: AdviceArgument, inheritedRelation: AdviceRelation
): boolean {
  if (normalizedInstructionSurface(argument.text) !== normalizedInstructionSurface(node.text)) return false;
  if ((argument.relation ?? inheritedRelation) !== (node.relation ?? inheritedRelation)) return false;
  for (const key of ["normalized", "conceptId", "coding", "codings",
    "administrationTargetCount", "components", "quantity", "i18n"] as const) {
    if (argument[key] !== undefined && !equalStructuredValues(argument[key], node[key])) return false;
  }
  return true;
}

function inlineConditionRelationCoversArgument(
  relation: CanonicalInstructionRelation, argument: AdviceArgument, kind: AdviceRelation | undefined
): boolean {
  if (kind === undefined || relation.kind !== kind) return false;
  const condition = relation.condition;
  if (condition && !("operator" in condition)) {
    const inline = [argument.coding, ...(argument.codings ?? [])].filter((coding): coding is FhirCoding => Boolean(coding?.code));
    const selected = [condition.coding, ...(condition.codings ?? [])].filter((coding): coding is FhirCoding => Boolean(coding?.code));
    // Equal wording cannot substitute one independently coded finding for another.
    // Wording without competing typed identities keeps its established fallback.
    const same = (left: FhirCoding, right: FhirCoding) => codingEquivalent(left, right) &&
      (!left.version || !right.version || left.version === right.version);
    if (inline.length && selected.length && (!inline.every(code => selected.some(other => same(code, other))) ||
        !selected.every(code => inline.some(other => same(code, other))))) return false;
  }
  if (relation.text?.trim()) return conditionRelationBody(relation.text, kind) === argument.text.trim();
  return argument.role === AdviceArgumentRole.Condition && condition !== undefined &&
    // The selected edge can add an aspect to that same finding.
    !("operator" in condition) && !condition.measurement &&
    inlineConditionLeafAgrees(argument, condition, kind);
}

/** Copy the complete authored group, including its connector, without assigning
 * a Boolean operator from equal relation labels. Spans or unique exact anchors
 * locate the selected arguments; they do not reinterpret the intervening words. */
function inlineConditionGroupSource(
  group: readonly AdviceArgument[], frame: AdviceFrame, sourceText?: string
): string | undefined {
  const source = sourceText || frame.sourceText;
  if (!source) return undefined;
  const offset = sourceText ? 0 : frame.span.start;
  let first = -1, end = -1;
  for (const argument of group) {
    let start: number, finish: number;
    if (argument.span) {
      start = argument.span.start - offset;
      finish = argument.span.end - offset;
      if (start < 0 || finish > source.length ||
          normalizedInstructionSurface(source.slice(start, finish)) !== normalizedInstructionSurface(argument.text))
        return undefined;
    } else {
      const wording = argument.text.trim();
      start = source.indexOf(wording);
      if (start < 0 || source.indexOf(wording, start + wording.length) >= 0) return undefined;
      finish = start + wording.length;
    }
    if (start < end) return undefined;
    if (first < 0) first = start;
    end = finish;
  }
  return first < 0 ? undefined : source.slice(first, end);
}

interface InlineInstructionConditionGroup {
  kind: AdviceRelation;
  arguments: readonly AdviceArgument[];
  authoredBody?: string;
}

/** A selected Boolean edge can own typed-only inline daughters without authored
 * spans. Account for each occurrence once; the edge keeps its selected topology. */
function selectedConditionCoversInlineGroup(
  condition: CanonicalInstructionCondition, group: readonly AdviceArgument[], inheritedRelation: AdviceRelation,
  authoredBody?: string, sourceLocale?: string
): boolean {
  if (!("operator" in condition)) return false;
  const matched = new Set<number>();
  const covers = (node: CanonicalInstructionCondition): boolean => {
    if ("operator" in node) return node.operands.length > 0 && node.operands.every(covers);
    for (let index = 0; index < group.length; index++) {
      if (matched.has(index)) continue;
      if (!inlineConditionLeafAgrees(group[index], node, inheritedRelation)) continue;
      matched.add(index);
      return true;
    }
    return false;
  };
  if (!covers(condition) || matched.size !== group.length) return false;
  if (authoredBody === undefined) return true;
  const coverage = conditionGuardCoverage(condition, authoredBody,
    sourceLocale ?? inferMedicationLocale(authoredBody, "en"));
  return coverage.wording && coverage.aspects;
}

function inlineConditionHasWording(argument: AdviceArgument): boolean {
  return !!(argument.text.trim() ||
    argument.i18n && Object.keys(argument.i18n).some(key => argument.i18n![key]?.trim()) ||
    sharedConditionDisplay(argument) || codedInstructionConditionDefinition(argument) ||
    [argument.coding, ...(argument.codings ?? [])].some(coding =>
      coding?.i18n && Object.keys(coding.i18n).some(locale => conditionDisplayTranslation(argument, locale))));
}

/** An independent unknown trigger cannot erase other authored warning text.
 * A complete bare directive still uses the selected locale's action wording. */
function unresolvedConditionSource(frame: AdviceFrame, sourceLocale: string): string | undefined {
  if (frame.polarity !== AdvicePolarity.Negate || !frame.args.some(argument =>
      argument.role === AdviceArgumentRole.Condition && !inlineConditionHasWording(argument) &&
      relationHasGrammarFeature(argument.relation ?? frame.relation, "conditionScope")) ||
      !sourceTextCoversFrameMeaning(frame, sourceLocale)) return undefined;
  const source = trimSemanticText(frame.sourceText);
  const definition = instructionActionDefinitionForRealization(frame);
  const heads = [frame.predicate.lemma, frame.predicate.display,
    localizedValue(frame.predicate.i18n, sourceLocale), definition?.display,
    ...(definition?.aliases ?? [])].filter((text): text is string => Boolean(text));
  return instructionDirectivePrefixCoversSource(source, heads, frame, sourceLocale) ? undefined : source;
}

function sourceCoversAction(frame: AdviceFrame, sourceLocale?: string): boolean {
  // A bare head or a row naming only windows supplies no frequency.
  if (selectedProhibitionCadence(frame)) {
    const time = frame.args[0];
    if (!time.text.trim() || time.clockAlternatives?.length &&
        coversClockWindows(time.text, time.clockAlternatives, sourceLocale)) return false;
  }
  // A bare warning head cannot cover an independently named inline trigger.
  // Unknown codes and conflicting displays cannot replace authored wording.
  return sourceTextCoversFrameMeaning(frame, sourceLocale) &&
    !(frame.polarity === AdvicePolarity.Negate && frame.args.some(arg =>
      arg.role === AdviceArgumentRole.Condition && !arg.text.trim() &&
      (inlineConditionHasWording(arg) || relationHasGrammarFeature(arg.relation ?? frame.relation, "conditionScope"))));
}

/** The selected inline occurrence groups are shared by realization and audit. */
function inlineInstructionConditionGroups(
  frame: AdviceFrame, relations?: readonly CanonicalInstructionRelation[],
  actionIndex?: number, sourceText?: string, sourceLocale?: string
): InlineInstructionConditionGroup[] | undefined {
  if (frame.polarity !== AdvicePolarity.Negate) return undefined;
  const inheritedKind = frame.relation;
  let arguments_: AdviceArgument[] | undefined;
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Free && argument.text.trim() ||
        argument.role === AdviceArgumentRole.Condition) (arguments_ ??= []).push(argument);
  }
  if (!arguments_) return undefined;
  const groups: InlineInstructionConditionGroup[] = [];
  for (let start = 0; start < arguments_.length;) {
    const kind = arguments_[start].relation ?? inheritedKind;
    let end = start + 1;
    while (end < arguments_.length && (arguments_[end].relation ?? inheritedKind) === kind) end++;
    const group = start === 0 && end === arguments_.length ? arguments_ : arguments_.slice(start, end);
    start = end;
    if (!kind || !relationHasGrammarFeature(kind, "conditionScope")) continue;
    const authoredBody = group.length > 1 ? inlineConditionGroupSource(group, frame, sourceText) : undefined;
    // A complete selected edge owns its Boolean tree and is realized once.
    // Equal inline relation labels alone do not select that tree's operator.
    if (actionIndex !== undefined && relations?.some(relation =>
        relation.fromActionIndex === undefined && relation.toActionIndex === actionIndex &&
        (group.length === 1 ? inlineConditionRelationCoversArgument(relation, group[0], kind)
          : relation.kind === kind && (
            authoredBody !== undefined &&
              normalizedInstructionSurface(conditionRelationBody(relation.text ?? "", kind) ?? "") ===
                normalizedInstructionSurface(authoredBody) ||
            relation.condition !== undefined && selectedConditionCoversInlineGroup(
              relation.condition, group, relation.kind, authoredBody, sourceLocale))))) continue;
    groups.push({ kind, arguments: group, ...(authoredBody === undefined ? {} : { authoredBody }) });
  }
  return groups.length ? groups : undefined;
}

/** The authored connector and every named finding can still be worded in the
 * requested language; that selects no Boolean operator for the graph. */
function translatedInlineGroup(
  group: InlineInstructionConditionGroup, sourceLocale: string, targetLocale: string
): string | undefined {
  if (!group.authoredBody) return undefined;
  const findings: SelectedFindingWording[] = [];
  for (const argument of group.arguments) findings.push(...selectedFindingWordings(argument, sourceLocale, targetLocale));
  return translateFindingPredicate(group.authoredBody, sourceLocale, targetLocale, findings);
}

/** An authored connector without a selected Boolean tree keeps source wording. */
export function instructionFrameRetainsAuthoredCondition(
  frame: AdviceFrame, relations?: readonly CanonicalInstructionRelation[],
  actionIndex?: number, sourceText?: string, sourceLocale?: string, targetLocale?: string
): boolean {
  const sourceLanguage = sourceLocale ?? inferMedicationLocale(frame.sourceText, "en");
  const unresolved = unresolvedConditionSource(frame, sourceLanguage);
  return Boolean(unresolved && (!targetLocale ||
      realizeAction(frame, targetLocale, sourceLanguage) === unresolved)) ||
    (inlineInstructionConditionGroups(frame, relations, actionIndex, sourceText, sourceLocale)
      ?.some(group => group.authoredBody !== undefined &&
        !(targetLocale && translatedInlineGroup(group, sourceLanguage, targetLocale))) ?? false);
}

/** A negated action's inline condition uses the same condition realizer as edges.
 * A corresponding selected edge retains its own source placement and wording. */
function inlineInstructionConditions(
  frame: AdviceFrame, sourceLocale: string, targetLocale: string,
  relations?: readonly CanonicalInstructionRelation[], actionIndex?: number, sourceText?: string
): InstructionGraphPrimaryCondition[] | undefined {
  const groups = inlineInstructionConditionGroups(frame, relations, actionIndex, sourceText, sourceLocale);
  if (!groups) return undefined;
  const conditions: InstructionGraphPrimaryCondition[] = [];
  for (const inlineGroup of groups) {
    const { kind, arguments: group } = inlineGroup;
    const translatedGroup = translatedInlineGroup(inlineGroup, sourceLocale, targetLocale);
    const authoredBody = translatedGroup ? undefined : inlineGroup.authoredBody;
    let wordingLocale = sourceLocale;
    let body = authoredBody;
    if (translatedGroup) {
      body = translatedGroup;
      wordingLocale = targetLocale;
    } else if (authoredBody) wordingLocale = targetLocale;
    else {
      // Use a supplied translation or a coded finding even when the
      // argument has no free text. Never manufacture a label for an
      // unknown code. Partial translations keep their authored companions.
      const selectedBodies = group.map(argument => localizedValue(argument.i18n, targetLocale) ??
        (!argument.text.trim() ? realizeCodedCondition(argument, targetLocale) : undefined));
      if (selectedBodies.every(value => Boolean(value)) || group.some(argument => !argument.text.trim())) {
        const parts: string[] = [];
        for (let i = 0; i < group.length; i++) {
          const part = selectedBodies[i] || group[i].text.trim() ||
            resolveCourseLanguage(targetLocale).unspecified;
          parts.push(part);
        }
        if (parts.length) body = getAdviceLocaleAdapter(targetLocale).joinArguments(parts);
        if (body?.trim()) wordingLocale = targetLocale;
      }
      if (!body?.trim()) body = getAdviceLocaleAdapter(sourceLocale).joinArguments(group.map(arg => arg.text.trim()));
    }
    if (!body) continue;
    const lead = localizeAdviceRelation(kind, wordingLocale) ?? kind;
    const relation: CanonicalInstructionRelation = { kind, toActionIndex: actionIndex ?? 0,
      text: getInstructionActionLocaleAdapter(wordingLocale).joinConditionLead(lead, body),
      ...(group.length === 1 && group[0].span ? { span: group[0].span } : {}) };
    const condition = instructionGraphCondition(relation, frame, wordingLocale, targetLocale);
    if (condition) {
      if (authoredBody && baseLanguageTag(sourceLocale) !== baseLanguageTag(targetLocale))
        condition.sourceLocale = sourceLocale;
      conditions.push(condition);
    }
  }
  return conditions.length ? conditions : undefined;
}

/** A time on the action is not evidence about the guard. Locate the selected
 * guard between its unchanged neighbours without using stale inner offsets. */
function retainedGuardBody(
  relation: CanonicalInstructionRelation, target: AdviceFrame, wording: string, before: string, after: string
): string | undefined {
  const tail = after.replace(/[.!?]*\s*$/u, "");
  if (before.length + tail.length >= wording.length || !wording.startsWith(before) || !wording.endsWith(tail))
    return undefined;
  let end = wording.length - tail.length;
  // A retained predicate span can stop just before its own unspanned Time.
  // Only an immediately adjacent, complete relation and anchor may extend it.
  const timing = relation.conditionTiming;
  const span = relation.span;
  if (tail && span && timing?.relation && !timing.span && !timing.quantity && timing.text) {
    const stop = tail.search(/[,;.!?]/u);
    const width = stop < 0 ? tail.length : stop;
    const adjacent = tail.slice(0, width).trim();
    if (adjacent && adjacent !== timing.text &&
        adviceRelationBody(adjacent, timing.relation) === timing.text &&
        !target.args.some(arg => arg.role === timing.role && arg.span &&
          arg.span.start < span.end + width && arg.span.end > span.end))
      end += width;
  }
  const candidate = wording.slice(before.length, end);
  const body = conditionRelationBody(candidate, relation.kind);
  return body === candidate ? undefined : body;
}

/** A translated action may have a different length or its own Time. Anchor
 * coverage at a unique, complete guard in the selected row. */
function directGuardTail(wording: string, guard: string, separator: string) {
  const start = wording.indexOf(guard);
  const end = start + guard.length;
  if (start <= 0 || start !== wording.lastIndexOf(guard) ||
      separator && (!/\s/u.test(wording[start - 1]) ||
        end < wording.length && !/[\s,;.!?]/u.test(wording[end]))) return undefined;
  // A connector immediately after the matched guard starts a new scope.
  // Its deadline cannot qualify this condition or receive its bare Time.
  const coordinated = end < wording.length && leadingStructuralConnectorLength(wording.slice(end)) > 0;
  return { text: coordinated ? guard : wording.slice(start), coordinated };
}

/** A replayed action and a complete direct row both retain their own wording.
 * Only a final guard can accept a bare Time after it. A leading guard must
 * keep its timing separate from the intervening action. A null result means
 * that required wording was unavailable rather than already covered. */
function coveredConditionSupplement(
  relation: CanonicalInstructionRelation, target: AdviceFrame,
  sourceLocale: string, targetLocale: string, wordingLocale: string,
  terminal: boolean, body: string | undefined, codedRow?: string
): string | null | undefined {
  const timing = relation.conditionTiming;
  const selected = relation.condition;
  const coverage = selected && body ? conditionGuardCoverage(selected, body, wordingLocale, false, true) : undefined;
  if (selected && instructionConditionHasAspect(selected) && !coverage?.aspects) {
    // Replay owns the supplied action. Its source span alone cannot cover
    // persistence or deterioration asserted independently on the finding.
    const condition = "operator" in selected ? { ...selected, text: undefined } : selected;
    const guard = localizeConditionRelationText({ ...relation, condition, text: undefined }, sourceLocale, targetLocale);
    if (typeof guard === "string" && guard) {
      // A complete guard can end in its Time rather than in the aspect verb.
      const expected = conditionRelationBody(guard, relation.kind);
      if (body && expected && normalizedInstructionSurface(body) === normalizedInstructionSurface(expected))
        return undefined;
      return "(" + guard + ")";
    }
  }
  if (codedRow !== undefined) {
    // A translated action can keep the source span while broadening its
    // trigger. Compare the actual guard, never a word anywhere in the action.
    const condition = instructionGraphCondition(relation, target, sourceLocale, targetLocale), guard = condition?.text;
    if (!guard) return null;
    const row = codedRow.trim().toLowerCase();
    const first = row.slice(0, medicationGuardClauseBoundary(row)).trim();
    const separator = localeRealizationProfile(targetLocale).tokenSeparator;
    for (const wording of [guard, condition.nominal]) {
      const expected = wording?.trim().toLowerCase();
      if (expected && (first === expected ||
          !separator && row.startsWith(expected) && /\s/u.test(row[expected.length] ?? "") ||
          directGuardTail(row, expected, separator)?.text === expected))
        return undefined;
    }
    if (!timing && selected && "operator" in selected) {
      // A translated row may join its operands without spaces. Check the
      // relation and the individual findings on the emitted clause.
      for (const lead of getAdviceRelationSurfaceForms(relation.kind)) {
        const start = row.lastIndexOf(lead.toLowerCase());
        if (start < 0 || start > 0 && separator && !/\s/u.test(row[start - 1])) continue;
        const clause = start === 0 ? first : row.slice(start);
        const predicate = conditionRelationBody(clause, relation.kind);
        if (!predicate || predicate === clause) continue;
        const coverage = conditionGuardCoverage(selected, predicate, targetLocale, true);
        if (coverage.wording && coverage.aspects) return undefined;
      }
    }
    if (!timing && selected && !("operator" in selected) && !selected.aspect) {
      // A complete alias with the same relation and Coding also suffices.
      const predicate = conditionRelationBody(first, relation.kind);
      const finding = predicate && predicate !== first && resolveWholePrnSymptom(predicate);
      const coding = selected.coding ?? selected.codings?.[0];
      const display = sharedConditionDisplay(selected);
      const named = display && resolveWholePrnSymptom(display);
      const authored = selected.text && resolveWholePrnSymptom(selected.text);
      if (finding && coding && codingEquivalent(finding.coding, coding) &&
          (!selected.text || authored && authored.text === finding.text && codingEquivalent(authored.coding, coding)) &&
          (!display || named && named.text === finding.text && codingEquivalent(named.coding, coding))) return undefined;
    }
    return "(" + guard + ")";
  }
  const coversTiming = (phrase: string, time: AdviceArgument, loc: string) =>
    conditionWordingCoversTime(phrase, time, loc) &&
    (!time.clockAlternatives?.length || coversClockWindows(phrase, time.clockAlternatives, loc));
  const needsTiming = timing && (!body || !coversTiming(body, timing, wordingLocale)) ? timing : undefined;
  if (needsTiming && (!terminal || !body)) {
    let guard = instructionGraphCondition(
      { ...relation, conditionTiming: undefined }, target, sourceLocale, targetLocale)?.text;
    if (!guard) return null;
    if (!coversTiming(guard, needsTiming, targetLocale)) {
      const time = realizeConditionTiming(needsTiming, targetLocale);
      if (!time) return null;
      guard = joinLocalizedTokens(targetLocale, [guard, time]);
    }
    return "(" + guard + ")";
  }

  const condition = relation.condition;
  let measured: string | undefined;
  if (condition && instructionConditionHasMeasurement(condition)) {
    if (!coverage?.wording || !coverage.aspects)
      measured = "operator" in condition || condition.aspect || measurementTextTranslation(condition, targetLocale)
        ? realizeCodedCondition(condition, targetLocale)
        : uncoveredGuardMeasurement(getInstructionActionLocaleAdapter(targetLocale),
          condition.measurement!, condition.normalized);
  }
  const comparison = measured && measured !== body ? "(" + measured + ")" : undefined;
  const time = needsTiming ? realizeConditionTiming(needsTiming, targetLocale) : undefined;
  if (needsTiming && !time && !comparison) return null;
  return comparison && time ? joinLocalizedTokens(targetLocale, [comparison, time]) : comparison ?? time;
}

/** Resolve the same typed external relation for complete graph or scoped
 * instruction realization. Unknown condition wording stays source-preserved. */
/** Enrich the selected label only when its connective and ordered
 * constituents locate the affected finding. Preserve intervening wording. */
function coordinatedAspectWording(
  condition: Extract<CanonicalInstructionCondition, { operator: string }>, selected: string, locale: string
): string {
  const terms = conditionSourceLexemes(selected, 0, selected.length, medicationConditionLexicalFeatures(locale));
  const retainBoth = () => {
    const typed = realizeCodedCondition(condition, locale);
    return typed && typed !== selected ? joinLocalizedTokens(locale, [selected, "(" + typed + ")"]) : selected;
  };
  if (terms.length !== condition.operands.length * 2 - 1) return retainBoth();
  let result = "", end = 0;
  for (let i = 0; i < condition.operands.length; i++) {
    const child = condition.operands[i], term = terms[2 * i];
    if ("operator" in child || term.operator || i && terms[2 * i - 1].operator !== condition.operator)
      return retainBoth();
    const body = selected.slice(term.start, term.end);
    if (!child.aspect || conditionBodyHasAspect(body, child.aspect, locale)) continue;
    const name = localizedValue(child.i18n, locale) ?? child.text.trim();
    if (!name || !body.toLowerCase().includes(name.toLowerCase())) return retainBoth();
    const qualified = realizeCodedCondition({ ...child, i18n: { ...child.i18n, [locale]: body } }, locale);
    if (!qualified) return retainBoth();
    result += selected.slice(end, term.start) + qualified;
    end = term.end;
  }
  return result + selected.slice(end);
}

export function selectedInlineConditionTranslation(
  relation: CanonicalInstructionRelation, target: AdviceFrame | undefined, locale: string
): string | undefined {
  if (target?.polarity !== AdvicePolarity.Negate || relation.fromActionIndex !== undefined) return undefined;
  for (const argument of target.args) {
    if (!argument.i18n || argument.role !== AdviceArgumentRole.Free && argument.role !== AdviceArgumentRole.Condition ||
        !inlineConditionRelationCoversArgument(relation, argument, argument.relation ?? target.relation)) continue;
    const selected = localizedValue(argument.i18n, locale);
    if (selected) return selected;
  }
  return undefined;
}

function instructionGraphCondition(
  relation: CanonicalInstructionRelation, target: AdviceFrame,
  sourceLocale: string, targetLocale: string, sourceReplayed = false, replayedText?: string
): InstructionGraphPrimaryCondition | undefined {
  if (!relation.text && !relation.condition && !relation.conditionTiming) return undefined;
  if (sourceReplayed) {
    // Only the selected replay can cover a source-scoped edge. An argument
    // retained in the frame is not evidence that its canonical renderer used it.
    let sourceCovered = Boolean(relation.span && target.span.start <= relation.span.start &&
      relation.span.end <= target.span.end);
    if (!sourceCovered && !relation.span && relation.condition && "operator" in relation.condition) {
      const condition = relation.condition;
      const groups = inlineInstructionConditionGroups(target, undefined, undefined, undefined, sourceLocale);
      sourceCovered = Boolean(groups?.some(group => group.kind === relation.kind && group.authoredBody !== undefined &&
        selectedConditionCoversInlineGroup(condition, group.arguments, relation.kind, group.authoredBody, sourceLocale)));
    }
    if (!sourceCovered && !relation.span && target.relation === relation.kind) {
      const body = conditionRelationBody(relation.text ?? "", relation.kind);
      sourceCovered = Boolean(body && target.args.some(arg =>
        arg.role === AdviceArgumentRole.Free && arg.text.trim() === body));
    }
    if (sourceCovered) {
      const measured = relation.condition && instructionConditionHasMeasurement(relation.condition);
      if (!measured && !relation.conditionTiming &&
          (!relation.condition || !instructionConditionHasAspect(relation.condition))) return undefined;
      const terminal = Boolean(relation.span && relation.span.end === target.span.end &&
        relation.span.start > target.span.start);
      const source = target.sourceText;
      const body = relation.span && source
        ? retainedGuardBody(relation, target, replayedText ?? source,
          source.slice(0, relation.span.start - target.span.start),
          source.slice(relation.span.end - target.span.start))
        : measured && !relation.conditionTiming ? conditionRelationBody(relation.text ?? "", relation.kind) : undefined;
      const text = coveredConditionSupplement(relation, target, sourceLocale, targetLocale, sourceLocale,
        terminal, body);
      return text ? {
        text,
        position: "post",
        start: relation.span?.start ?? target.span.end,
        imperative: !target.modality && target.polarity !== AdvicePolarity.Negate
      } : undefined;
    }
  }
  let selectedInlineBody: string | undefined;
  let selectedInlineBodyCoversTiming = true;
  const selected = selectedInlineConditionTranslation(relation, target, targetLocale);
  if (selected) {
    const condition = relation.condition;
    // The selected edge owns a complete measurement, not just its qualitative label.
    if (condition && "operator" in condition && instructionConditionHasMeasurement(condition)) {
      const measured = realizeCodedCondition(condition, targetLocale);
      // Keep the complete selected label beside the live Boolean comparisons.
      // An identical actual output needs no duplicate copy of that label.
      const covered = conditionGuardCoverage(condition, selected, targetLocale, false, true);
      selectedInlineBody = measured && measured !== selected && !covered.wording
        ? joinLocalizedTokens(targetLocale, [selected, "(" + measured + ")"])
        : !covered.aspects ? coordinatedAspectWording(condition, selected, targetLocale) : selected;
    } else if (condition && "operator" in condition && instructionConditionHasAspect(condition)) {
      selectedInlineBody = coordinatedAspectWording(condition, selected, targetLocale);
    } else if (condition && !("operator" in condition) && condition.measurement) {
      const suffix: { start?: number } = {};
      if (relation.conditionTiming)
        selectedConditionTimeWording(selected, relation.conditionTiming, targetLocale, true, suffix);
      const predicate = selected.slice(0, suffix.start).trim();
      if (conditionGuardCoverage(condition, predicate, targetLocale, false, true).wording) {
        // The comparison and its own final Time have independent coverage.
        // Shared localization below completes any separately typed aspect.
        selectedInlineBody = selected;
      } else {
        const conditionWording = localizedValue(condition.i18n, targetLocale);
        const measured = realizeCodedCondition(condition, targetLocale, undefined, false,
          conditionWording === undefined ? selected : undefined);
        // A partial inline label cannot displace the condition owner's complete wording.
        selectedInlineBody = conditionWording !== undefined && conditionWording !== selected &&
            measured && measured !== selected
          ? joinLocalizedTokens(targetLocale, [selected, "(" + measured + ")"]) : measured ?? selected;
      }
    } else if (condition && !("operator" in condition)) {
      // Either label can qualify the same finding. An inline label that
      // already contains the selected edge wording can carry more detail.
      const edge = localizedValue(condition.i18n, targetLocale)?.trim();
      const body = !edge || selected.includes(edge) ? selected : edge.includes(selected) ? edge :
        joinLocalizedTokens(targetLocale, [selected, "(" + edge + ")"]);
      selectedInlineBody = body;
      const suffix: { start?: number } = {};
      if (condition.aspect && relation.conditionTiming)
        selectedConditionTimeWording(body, relation.conditionTiming, targetLocale, true, suffix);
      // The condition predicate precedes its own final timing phrase.
      const head = body.slice(0, suffix.start).trim();
      if (condition.aspect && !conditionBodyHasAspect(head, condition.aspect, targetLocale)) {
        const predicate = realizeCodedCondition({
          ...condition, i18n: { ...condition.i18n, [targetLocale]: head || body }
        }, targetLocale);
        if (predicate) selectedInlineBody = head && suffix.start !== undefined
          ? joinLocalizedTokens(targetLocale, [predicate, body.slice(suffix.start)]) : predicate;
        else {
          // The edge may own the only wording of a worsening trigger. Keep
          // that trigger alongside the more specific inline finding.
          const source = conditionRelationBody(relation.text ?? "", relation.kind) ??
            realizeCodedCondition(condition, sourceLocale, undefined, true);
          if (source && !body.includes(source))
            selectedInlineBody = joinLocalizedTokens(targetLocale, [body, "(" + source + ")"]);
        }
      }
    } else selectedInlineBody = selected;
    if (selectedInlineBody !== undefined && relation.conditionTiming) {
      const covered = selectedConditionTimeWording(selectedInlineBody, relation.conditionTiming, targetLocale, true);
      selectedInlineBodyCoversTiming = covered !== undefined;
      if (covered !== undefined) selectedInlineBody = covered;
    }
  }
  const preposed = !!relation.span && relation.span.end <= target.span.start;
  // A requested Thai label does not turn Latin-script wording into Thai. Coded
  // findings can then be worded in Thai. A negated action keeps the whole
  // authored sentence rather than joining an English order to a Thai guard.
  const wordingSource = sourceLocale === "th" && targetLocale === "th" && relation.condition &&
    target.polarity !== AdvicePolarity.Negate && allFindingsHaveWording(relation.condition, targetLocale) &&
    inferMedicationLocale(relation.text ?? "", "en") === "en" ? "en" : sourceLocale;
  let localized = localizeConditionRelationText(relation, wordingSource, targetLocale,
    selectedInlineBody, selectedInlineBodyCoversTiming);
  const persistence = relation.conditionTiming, adapter = getInstructionActionLocaleAdapter(targetLocale);
  if (preposed && typeof localized === "string" && persistence?.relation === AdviceRelation.After && adapter.frontedPersistence)
    localized = adapter.frontedPersistence(localized, localizeAdviceRelation(relation.kind, targetLocale) ?? "",
      realizeConditionTiming(persistence, targetLocale) ?? "") ?? localized;
  let nominal: string | undefined;
  if (typeof localized === "string" && baseLanguageTag(targetLocale) === "en" && relation.condition &&
      !("operator" in relation.condition) && !relation.condition.measurement && !relation.condition.aspect) {
    const body = conditionRelationBody(localized, relation.kind);
    const clause = body && occurringFinding(body);
    if (clause && localized.endsWith(body)) {
      nominal = localized;
      localized = localized.slice(0, -body.length) + clause;
    }
  }
  const text = typeof localized === "string" ? localized : localized?.authored;
  if (!text) return undefined;
  const result: InstructionGraphPrimaryCondition = {
    text, position: preposed ? "pre" : "post",
    start: relation.span?.start ?? target.span.end,
    imperative: !target.modality && target.polarity !== AdvicePolarity.Negate
  };
  if (nominal) result.nominal = nominal;
  if (typeof localized !== "string") result.sourceLocale = sourceLocale;
  return result;
}

/** Attach only conditions owned by that primary, before independent graph
 * actions/advice are composed. Ordinary clauses do not allocate this report. */
export function attachInstructionGraphPrimaryConditions(
  text: string,
  conditions: InstructionGraphPrimaryCondition[] | undefined,
  locale: string,
  guardedPrimary = false
): string {
  if (!text || !conditions?.length) return text;
  const adapter = getInstructionActionLocaleAdapter(locale);
  const ending = text.match(/[.!?]+$/u)?.[0] ?? "";
  let body = ending ? text.slice(0, -ending.length) : text;
  if (conditions.length > 1) conditions.sort((a, b) => a.start - b.start);
  for (const condition of conditions) if (condition.position === "post" && !guardedPrimary) {
    const continuation = adapter.postposedCondition(condition.text, body);
    body += continuation;
  }
  for (let index = conditions.length - 1; index >= 0; index -= 1) {
    const condition = conditions[index];
    if (condition.position === "pre" || guardedPrimary) {
      const continuation = adapter.conditionalContinuation(body, condition.imperative, condition.text);
      body = condition.text + (/^[\s,;:]/u.test(continuation) ? "" : " ") + continuation;
    }
  }
  return body.charAt(0).toUpperCase() + body.slice(1) + ending;
}

/** Associate selected advice with current typed action occurrences; no display coverage is inferred. */
export function instructionGraphAdviceAssociation(
  graph: { actions: readonly AdviceFrame[]; relations?: CanonicalInstructionGraph["relations"]; sourceLocale?: string },
  instruction: CanonicalAdditionalInstructionExpr,
  includeRepresentation = false
): { actionIndices: number[]; representedActionIndices: number[]; codingProved: boolean } {
  const actionIndices: number[] = [];
  if (instruction.frames?.length) {
    // Associate the whole selected group or leave it to the coding proof.
    for (const frame of instruction.frames) {
      let index = 0;
      while (index < graph.actions.length && !selectedAdviceFrameMatchesGraph(frame, graph.actions[index])) index++;
      if (index === graph.actions.length) {
        actionIndices.length = 0;
        break;
      }
      actionIndices.push(index);
    }
  }
  // This existing coded matcher retains its selected frame identity instead
  // of projecting it to a source string and finding that occurrence again.
  let codingProved = false;
  const firstFrame = instruction.frames?.[0];
  const onlyCodedTemplate = !actionIndices.length && firstFrame && instruction.coding?.code && !instruction.evidence?.length
    ? additionalInstructionFramesMatchTemplate(instruction.frames!, instruction.coding.system ?? SNOMED_SYSTEM,
      instruction.coding.code, firstFrame.sourceText, firstFrame.span) : false;
  if (!actionIndices.length && (!instruction.frames?.length || onlyCodedTemplate) && instruction.coding?.code) {
    let supporting = composedCodedAdviceActions(graph.actions, instruction.coding, graph.sourceLocale);
    if (!supporting.length && !graph.relations?.length &&
        !composedAdviceCodingDefinition(instruction.coding.system ?? SNOMED_SYSTEM, instruction.coding.code)) {
      // Exact lexical advice also has a complete registered template. Only a
      // whole match without independent graph relations can associate current
      // occurrences; partial arguments or caller wording remain independent.
      const represented = adviceTemplateRepresentedActions(graph.actions, instruction.coding);
      if (represented.length === graph.actions.length) supporting = represented;
    }
    for (const frame of supporting) actionIndices.push(graph.actions.indexOf(frame));
    codingProved = actionIndices.length > 0;
  }
  // Association may license a richer graph realization. Only standard materialization
  // requests the additional proof that every current qualifier is represented by the row.
  const representedFrames = !includeRepresentation ? undefined
    : actionIndices.length && instruction.frames?.length ? instruction.frames
    : actionIndices.length && instruction.coding?.code
      ? buildAdditionalInstructionFramesFromCoding(instruction.coding.system ?? SNOMED_SYSTEM, instruction.coding.code)
      : undefined;
  const representedActionIndices = representedFrames?.length ? actionIndices.filter(index =>
    representedFrames.some(frame => sameTypedWarning(frame, graph.actions[index]) ||
      // An exact registered row can add stock Coding metadata absent from a
      // supplied graph. Keep every supplied qualifier and the complete graph.
      codingProved && onlyCodedTemplate && sameTypedWarning(graph.actions[index], frame))) : [];
  return { actionIndices, representedActionIndices, codingProved };
}

interface InstructionAdviceBinding {
  instruction: CanonicalAdditionalInstructionExpr;
  actionIndices: number[];
  range?: TextRange;
  rowIndex: number;
  graphOwnsWording: boolean;
  completeRow: boolean;
  derivedQualifier: boolean;
  codingProved: boolean;
  stockComposite: boolean;
  stockWording: boolean;
  stockFrames?: readonly AdviceFrame[];
  stockRepresentedFrames?: readonly AdviceFrame[];
  localizedStock: boolean;
  alreadyRendered: boolean;
}

type InstructionAdviceWordingBinding = Pick<InstructionAdviceBinding,
  "instruction" | "actionIndices" | "codingProved" | "range" |
  "derivedQualifier" | "completeRow" | "graphOwnsWording">;

// Complete the existing call-local binding; do not allocate another formatter row.
function completeInstructionAdviceWordingBinding(
  graph: CanonicalInstructionGraph, binding: InstructionAdviceWordingBinding,
  source: string, locale: string
): void {
  const { instruction, codingProved } = binding;
  let { actionIndices } = binding;
  const derivedQualifier = codingProved && actionIndices.every(index =>
    !isInstructionGraphDisplayWarning(graph.actions[index]));
  const completeFrames = instructionHasCompleteFrameEvidence(instruction);
  let range = completeFrames && actionIndices.length === 1 ? graph.actions[actionIndices[0]].span
    : instructionSourceRange(graph, instruction.text, source);
  if (!range && !instruction.frames?.length && !instruction.coding?.code) {
    // A normalized course-ending label can omit an authored article. Its
    // existing lexical evidence still identifies the same typed Until result.
    for (const evidence of instruction.evidence ?? []) {
      if (evidence.rule !== "hpsg.lex.instruction.openEndedCourseCondition") continue;
      for (const span of evidence.spans) {
        if (graph.sourceText.slice(span.start, span.end) !== span.text) continue;
        if (graph.actions.some(action => action.args.some(argument =>
            argument.role === AdviceArgumentRole.Result &&
            (argument.relation ?? action.relation) === AdviceRelation.Until && argument.span &&
            span.start < argument.span.start && argument.span.end === span.end))) {
          range = { start: span.start, end: span.end };
          break;
        }
      }
      if (range) break;
    }
    if (!range && instruction.text) {
      // FHIR retains the typed Until result but need not retain lexical evidence.
      // Match its complete source phrase, allowing only the same optional event
      // article already omitted by the course-ending label producer.
      const rowText = instruction.text.trim();
      for (const action of graph.actions) {
        for (const argument of action.args) {
          if (argument.role !== AdviceArgumentRole.Result ||
              (argument.relation ?? action.relation) !== AdviceRelation.Until || !argument.span ||
              graph.sourceText.slice(argument.span.start, argument.span.end) !== argument.text) continue;
          const articleEnd = argument.text.indexOf(" ");
          if (articleEnd <= 0) continue;
          const resultText = argument.text.slice(articleEnd + 1);
          const relationEnd = rowText.length - resultText.length;
          if (relationEnd <= 0 || rowText.slice(relationEnd).toLocaleLowerCase("en") !==
              resultText.toLocaleLowerCase("en")) continue;
          const relationText = rowText.slice(0, relationEnd).trim();
          if (resolveActionRelationSurface(relationText) !== AdviceRelation.Until) continue;
          const ownedRange = instructionSourceRange(graph, relationText + " " + argument.text, source);
          if (ownedRange && ownedRange.start < argument.span.start && ownedRange.end === argument.span.end) {
            // Only the exact source-bound Until result can need a registered
            // spelling of the article omitted by the normalized row.
            const article = argument.text.slice(0, articleEnd);
            if (!EVENT_ARTICLE_TOKENS.has(article.toLocaleLowerCase("en"))) {
              const parts = lexInput(article, { locale: graph.sourceLocale });
              if (parts.length !== 1 || parts[0].sourceStart !== 0 || parts[0].sourceEnd !== article.length ||
                  !EVENT_ARTICLE_TOKENS.has(key(parts[0]))) continue;
            }
            range = ownedRange;
            break;
          }
        }
        if (range) break;
      }
    }
  }
  if (range && actionIndices.length && !actionIndices.some(index =>
      range!.start < graph.actions[index].span.end && graph.actions[index].span.start < range!.end)) range = undefined;
  if (!instruction.frames?.length && !instruction.coding?.code && range) {
    actionIndices = graph.actions.map((action, index) =>
      range!.start < action.span.end && action.span.start < range!.end ? index : -1).filter(index => index >= 0);
  } else if (!instruction.coding?.code && actionIndices.length && range) {
    // A selected row can name a complete procedure while its frames record
    // only one daughter. Keep all selected actions wholly owned by its range;
    // a conflicting supplied frame never enters this source association.
    for (let index = 0; index < graph.actions.length; index++) {
      const action = graph.actions[index];
      if (range.start <= action.span.start && action.span.end <= range.end && actionIndices.indexOf(index) < 0)
        actionIndices.push(index);
    }
  }
  const externalCondition = graph.relations?.some(relation =>
    relation.fromActionIndex === undefined && actionIndices.indexOf(relation.toActionIndex) >= 0);
  if (externalCondition && completeFrames && actionIndices.length === 1) {
    // Action evidence does not include an external qualifier. Retain the
    // selected row's own range when its wording also owns that relation.
    const rowRange = instructionSourceRange(graph, instruction.text, source);
    const action = graph.actions[actionIndices[0]];
    if (rowRange && rowRange.start < action.span.end && action.span.start < rowRange.end) range = rowRange;
  }
  let completeRow = completeFrames;
  if (!completeRow && range && actionIndices.length === 1) {
    const span = graph.actions[actionIndices[0]].span;
    completeRow = span.start <= range.start && span.end >= range.end;
  }
  if (!completeRow && range && actionIndices.length) {
    const selectedRanges = actionIndices.map(index => graph.actions[index].span);
    for (const relation of graph.relations ?? []) {
      if (relation.span && actionIndices.indexOf(relation.toActionIndex) >= 0 &&
          (relation.fromActionIndex === undefined || actionIndices.indexOf(relation.fromActionIndex) >= 0))
        selectedRanges.push(relation.span);
    }
    for (const opaque of graph.opaqueSpans ?? []) selectedRanges.push(opaque);
    completeRow = uncoveredSourceRanges(range, selectedRanges).every(part =>
      !trimOpaqueSpan(graph.sourceText, part.start, part.end));
  }
  binding.actionIndices = actionIndices;
  binding.range = range;
  binding.derivedQualifier = derivedQualifier;
  binding.completeRow = completeRow;
  // External qualifiers remain graph nodes even when a row owns the action wording.
  binding.graphOwnsWording = derivedQualifier || Boolean(!instruction.coding?.code && !instruction.frames?.length && range &&
        !localizedValue(instruction.i18n, locale) && graph.opaqueSpans?.some(opaque =>
          opaque.start <= range!.start && range!.end <= opaque.end)) ||
        Boolean(actionIndices.length && completeRow &&
          (externalCondition || actionIndices.length > 1 || !instruction.coding?.code ||
            !instruction.i18n && sourceOwnedProhibitionCadence(instruction, graph) &&
            !hasRegisteredAdviceWording(locale) && stockProhibitionWording(locale)));
}

/** Use the formatter's selected row proof for the untranslated-text audit. */
type InstructionAdviceAssociationGraph = {
  actions: readonly AdviceFrame[];
  sourceLocale?: string;
};

interface InstructionAdviceAssociationContext {
  graph: CanonicalInstructionGraph;
  locale: string;
  codingGraph?: InstructionAdviceAssociationGraph;
  source?: string;
}

type InstructionAdviceAssociation = ReturnType<typeof instructionGraphAdviceAssociation> & {
  associationGraph: InstructionAdviceAssociationGraph;
  definition: ReturnType<typeof composedAdviceCodingDefinition>;
  wordingDefinition: ReturnType<typeof findAdditionalInstructionDefinitionByCoding>;
  stockWording: boolean;
};

/** Association facts belong to one row; only graph scope is reused within the call. */
function associateInstructionAdvice(
  context: InstructionAdviceAssociationContext, instruction: CanonicalAdditionalInstructionExpr
): InstructionAdviceAssociation {
  const { graph, locale } = context;
  const coding = instruction.coding;
  const definition = coding?.code
    ? composedAdviceCodingDefinition(coding.system ?? SNOMED_SYSTEM, coding.code) : undefined;
  const wordingDefinition = definition ?? (coding?.code
    ? findAdditionalInstructionDefinitionByCoding(coding.system ?? SNOMED_SYSTEM, coding.code) : undefined);
  const translation = wordingDefinition ? localizedValue(instruction.i18n, locale) : undefined;
  const stockWording = Boolean(wordingDefinition &&
    isStockAdditionalInstructionWording(instruction.text ?? coding?.display, wordingDefinition) &&
    (!translation || translation === localizedValue(wordingDefinition.i18n, locale)));
  // Localized realization uses the selected indexed qualifiers in the existing matcher.
  // Parser promotion and imported-row association retain their original ownership.
  if (definition && stockWording && !context.codingGraph) context.codingGraph = {
    actions: graph.relations?.length ? scopeAdviceCodingFrames(graph.actions,
      graph.relations.filter(relation => relation.fromActionIndex === undefined)) : graph.actions,
    sourceLocale: graph.sourceLocale
  };
  const associationGraph = definition && stockWording ? context.codingGraph! : graph;
  // Extend the existing fresh result instead of copying it or allocating formatter rows.
  const association = instructionGraphAdviceAssociation(associationGraph, instruction) as InstructionAdviceAssociation;
  association.associationGraph = associationGraph;
  association.definition = definition;
  association.wordingDefinition = wordingDefinition;
  association.stockWording = stockWording;
  return association;
}

/** Use the formatter's selected row proof, with context local to one audit. */
export function createInstructionGraphAdviceWordingChecker(
  graph: CanonicalInstructionGraph, locale: string
): (instruction: CanonicalAdditionalInstructionExpr) => boolean {
  const context: InstructionAdviceAssociationContext = { graph, locale };
  return instruction => {
    const { actionIndices, codingProved } = associateInstructionAdvice(context, instruction);
    const binding: InstructionAdviceWordingBinding = {
      instruction, actionIndices, codingProved, derivedQualifier: false, completeRow: false, graphOwnsWording: false
    };
    completeInstructionAdviceWordingBinding(graph, binding,
      context.source ??= graph.sourceText.toLocaleLowerCase("en"), locale);
    return binding.graphOwnsWording;
  };
}

/** Select current occurrences once, before either locale chooses their wording. */
function collectGraphInstructionOwnership(
  graph: CanonicalInstructionGraph,
  instructions: readonly CanonicalAdditionalInstructionExpr[],
  rendered: readonly CanonicalAdditionalInstructionExpr[],
  source: string,
  locale: string
): InstructionAdviceBinding[] {
  let context: InstructionAdviceAssociationContext | undefined;
  const bindings: InstructionAdviceBinding[] = [];
  for (let rowIndex = 0; rowIndex < instructions.length; rowIndex++) {
    const instruction = instructions[rowIndex];
    const { actionIndices, codingProved, definition, wordingDefinition, stockWording, associationGraph } =
      associateInstructionAdvice(context ??= { graph, locale, source }, instruction);
    const stockComposite = Boolean(definition && stockWording && codingProved && actionIndices.length > 1);
    let stockFrames: AdviceFrame[] | undefined;
    if (instruction.coding?.code && actionIndices.length) {
      stockFrames = [];
      for (const index of actionIndices) stockFrames.push(associationGraph.actions[index]);
    }
    const localizedStock = Boolean(stockWording && stockFrames && localizedValue(wordingDefinition?.i18n, locale));
    const binding: InstructionAdviceBinding = {
      instruction, actionIndices, rowIndex, codingProved, stockComposite, stockWording, stockFrames, localizedStock,
      derivedQualifier: false, completeRow: false, graphOwnsWording: false,
      alreadyRendered: rendered.indexOf(instruction) >= 0
    };
    completeInstructionAdviceWordingBinding(graph, binding, source, locale);
    bindings.push(binding);
  }
  return bindings;
}

// Bindings belong to one realization; prove each selected occurrence once.
function stockAdviceRepresentedFrames(binding: InstructionAdviceBinding, locale: string): readonly AdviceFrame[] {
  return binding.stockRepresentedFrames ??= binding.stockFrames
    ? adviceTemplateRepresentedActions(binding.stockFrames, binding.instruction.coding!, locale) : [];
}

function stockAdviceRepresentsActions(binding: InstructionAdviceBinding, locale: string): boolean {
  return Boolean(binding.stockFrames?.length &&
    stockAdviceRepresentedFrames(binding, locale).length === binding.stockFrames.length);
}

function stockAdviceRepresentsAction(binding: InstructionAdviceBinding, actionIndex: number, locale: string): boolean {
  const frame = binding.stockFrames?.[binding.actionIndices.indexOf(actionIndex)];
  return Boolean(frame && stockAdviceRepresentedFrames(binding, locale).indexOf(frame) >= 0);
}

function selectLocalizedInstructionAdviceOwners(
  graph: CanonicalInstructionGraph,
  bindings: readonly InstructionAdviceBinding[],
  frames: readonly number[],
  locale: string
): Map<number, InstructionAdviceBinding> | undefined {
  let localizedOwnerByAction: Map<number, InstructionAdviceBinding> | undefined;
  const localizedCandidates = bindings.filter(binding => binding.localizedStock &&
    bindings.some(summary => summary.stockComposite &&
      binding.actionIndices.every(index => summary.actionIndices.indexOf(index) >= 0)))
    .sort((left, right) => right.actionIndices.length - left.actionIndices.length);
  for (const binding of localizedCandidates) {
    const indices = binding.actionIndices.slice().sort((left, right) => left - right);
    if (!indices.every((index, ordinal) => frames.indexOf(index) >= 0 &&
        !localizedOwnerByAction?.has(index) && (ordinal === 0 || index === indices[ordinal - 1] + 1)) ||
        graph.relations?.some(relation => relation.fromActionIndex !== undefined &&
          (indices.indexOf(relation.fromActionIndex) >= 0 || indices.indexOf(relation.toActionIndex) >= 0)) ||
        bindings.some(row => !row.stockComposite && row.actionIndices.some(index => indices.indexOf(index) >= 0) &&
          (!row.actionIndices.every(index => indices.indexOf(index) >= 0) ||
            !row.stockWording && (!row.graphOwnsWording || localizedValue(row.instruction.i18n, locale))))) continue;
    if (!stockAdviceRepresentsActions(binding, locale)) continue;
    localizedOwnerByAction ??= new Map();
    for (const index of indices) localizedOwnerByAction.set(index, binding);
  }
  return localizedOwnerByAction;
}

/** Only a complete, source-selected occurrence can replace a bare stock
 * rendering. Independent row text or a separate condition keeps its owner. */
function sourceOwnedProhibitionCadence(
  instruction: CanonicalAdditionalInstructionExpr, graph: CanonicalInstructionGraph | undefined
): boolean {
  const frame = instruction.frames?.[0];
  if (!frame || instruction.frames?.length !== 1 || !selectedProhibitionCadence(frame) ||
      !instructionHasCompleteFrameEvidence(instruction) || instruction.text !== frame.sourceText ||
      graph?.actions.length !== 1 || graph.relations?.length || graph.opaqueSpans?.length ||
      graph.sourceText.slice(frame.span.start, frame.span.end) !== frame.sourceText ||
      !selectedAdviceFrameMatchesGraph(frame, graph.actions[0])) return false;
  const coding = instruction.coding;
  return !coding?.code || composedCodedAdviceActions(instruction.frames, coding, graph.sourceLocale).length === 1 &&
    !adviceTemplateRepresentedActions(instruction.frames, coding).length;
}

/** Generate only new row labels; complete selected groups retain their own
 * localization instead of competing with a partial single-action label. */
export function generateInstructionAdviceTranslations(
  clause: CanonicalSigClause
): Map<CanonicalAdditionalInstructionExpr, Record<string, string>> {
  const instructions = clause.additionalInstructions ?? [];
  const translations = new Map<CanonicalAdditionalInstructionExpr, Record<string, string>>();
  const graph = clause.instructionGraph;
  let hasComposed: boolean | undefined, source: string | undefined;
  let eligibleFrames: number[] | undefined;
  const selectedByLocale = new Map<string, {
    bindings: InstructionAdviceBinding[];
    owners: Map<number, InstructionAdviceBinding> | undefined;
  }>();
  for (const instruction of instructions) {
    if (!instruction.text?.trim() || instruction.i18n || instruction.frames?.length !== 1) continue;
    const frame = instruction.frames[0];
    const timed = sourceOwnedProhibitionCadence(instruction, graph);
    if (instruction.coding?.code && !timed) continue;
    const labels: Array<Record<string, string> | undefined> = [frame.predicate.i18n];
    for (const arg of frame.args) labels.push(arg.i18n);
    // A stock predicate's default English display is not an i18n key.
    const sourceLanguage = timed && baseLanguageTag(graph?.sourceLocale);
    if (sourceLanguage && sourceLanguage !== "en" && frame.predicate.display &&
        !hasRegisteredAdviceWording("en") && stockProhibitionWording("en"))
      labels.push({ en: frame.predicate.display });
    for (const locale of localeKeys(...labels)) {
      if (instruction.coding?.code && (hasRegisteredAdviceWording(locale) || !stockProhibitionWording(locale)))
        continue;
      // A retained binding excludes actual administration/dose. Older
      // unbound graphs keep existing labels rather than guessing primary.
      if (graph?.primaryOwnership) {
        if (hasComposed === undefined) {
          hasComposed = false;
          for (const row of instructions) {
            if (row.coding?.code &&
                composedAdviceCodingDefinition(row.coding.system ?? SNOMED_SYSTEM, row.coding.code)) {
              hasComposed = true;
              break;
            }
          }
        }
        if (hasComposed) {
          let selected = selectedByLocale.get(locale);
          if (!selected) {
            if (!eligibleFrames) {
              const primary = primaryInstructionOwnership(graph, clause);
              eligibleFrames = [];
              for (let index = 0; index < graph.actions.length; index++) {
                if (index !== primary.administrationActionIndex &&
                    index !== primary.dose?.actionIndex) eligibleFrames.push(index);
              }
            }
            source ??= graph.sourceText.toLocaleLowerCase("en");
            const bindings = collectGraphInstructionOwnership(graph, instructions, [], source, locale);
            selected = {
              bindings,
              owners: selectLocalizedInstructionAdviceOwners(graph, bindings, eligibleFrames, locale)
            };
            selectedByLocale.set(locale, selected);
          }
          const binding = selected.bindings.find(candidate => candidate.instruction === instruction);
          if (binding?.actionIndices.length === 1 &&
              selected.owners?.has(binding.actionIndices[0])) continue;
        }
      }
      const translated = sourceLanguage === locale && !hasRegisteredAdviceWording(locale) &&
        stockProhibitionWording(locale) ? frame.sourceText : realizeInstructionAction(frame, locale, graph);
      if (translated) {
        let i18n = translations.get(instruction);
        if (!i18n) translations.set(instruction, i18n = {});
        i18n[locale] = translated;
      }
    }
  }
  return translations;
}

function selectedCoordinationBetween(
  graph: CanonicalInstructionGraph, start: number, end: number
): CanonicalSourceSpan["coordination"] {
  for (const connector of graph.connectorSpans ?? []) {
    if (!connector.coordination ||
        !connectorCoversGap(graph.sourceText, start, end, connector.start, connector.end)) continue;
    return connector.coordination;
  }
  return undefined;
}

function administrationConnectors(graph: CanonicalInstructionGraph, start: number, end: number) {
  return graph.connectorSpans?.filter(connector => connector.start >= start && connector.end <= end &&
    !graph.sourceText.slice(connector.end, end).trim()) ?? [];
}

/** The closing words of an action that state the same condition as its edge. */
function sourceConditionTail(text: string, relation: CanonicalInstructionRelation | undefined): string | undefined {
  const condition = relation?.text?.trim();
  if (!condition || text.length <= condition.length) return undefined;
  const tail = text.slice(-condition.length);
  return tail.toLowerCase() === condition.toLowerCase() && /\s$/u.test(text.slice(0, -condition.length)) ? tail : undefined;
}

function administrationCoordinationSeparator(
  graph: CanonicalInstructionGraph, start: number, end: number,
  locale: string, adapter: InstructionActionLocaleAdapter
): string | undefined {
  for (const connector of administrationConnectors(graph, start, end)) {
    // Current selected evidence owns the relation. Older or independent source
    // records retain their existing registered-surface fallback.
    const kind = connector.coordination ?? coordinationConnectorKind(normalizedInstructionSurface(connector.text));
    const word = kind === "conjunction" ? "and" : kind === "disjunction" ? "or" : undefined;
    if (!word) continue;
    return kind === "conjunction" && adapter.coordinatedAdviceSeparator
      ? adapter.coordinatedAdviceSeparator()
      : " " + (localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[word], locale) ?? word) + " ";
  }
  return undefined;
}

interface ClauseInstructionRealization {
  pre?: string;
  post?: string;
  whole?: string;
  patient?: string;
  preFlowsIntoAdministration?: boolean;
  preAdministrationSeparator?: string;
  postFlowsFromAdministration?: boolean;
  postAdministrationSeparator?: string;
}
interface ClauseInstructionContext {
  clause: CanonicalSigClause;
  bindings: InstructionAdviceBinding[];
  render: (instruction: CanonicalAdditionalInstructionExpr) => string | undefined;
  presentGraphAction?: (text: string) => string | undefined;
  result: ClauseInstructionRealization;
  source: string;
  amountOwner?: PrimaryDoseAmountOwner | null;
  unrenderedBinding?: InstructionAdviceBinding;
}

/** Internal clause preview uses the same selected node walk as the public graph
 * realizer. No receipt or source ownership is stored on the clinical values. */
/** An uncoded "with X" row whose X the printed action names with the same words. */
function statedByAction(instruction: CanonicalAdditionalInstructionExpr, action: AdviceFrame, locale: string): boolean {
  const frame = instruction.frames?.length === 1 ? instruction.frames[0] : undefined;
  if (!frame || instruction.coding?.code || frame.args.length !== 1 || frame.modality !== undefined ||
      frame.polarity !== action.polarity || !relationHasSemanticClass(frame.relation, "accompaniment")) return false;
  // "Use a spacer with a mask" says more than its "with spacer" frame.
  const wording = (text: string | undefined) => text?.trim().replace(/[.!]+$/u, "").toLowerCase() ?? "";
  const row = wording(instruction.text), stated = wording(frame.sourceText);
  const lead = row.endsWith(stated) ? row.slice(0, row.length - stated.length).trim() : row;
  if (lead && lead !== frame.predicate.lemma) return false;
  // "Rinse with water" is its own step beside "gargle with water".
  if (frame.predicate.lemma !== action.predicate.lemma && frame.predicate.semanticClass !== "administration") return false;
  // A supplied translation can say more than its source. The generated one cannot.
  const translated = localizedValue(instruction.i18n, locale);
  if (translated && wording(translated) !== wording(realizeInstructionAction({ ...frame, sourceText: "" }, locale))) return false;
  const [named] = frame.args;
  return Boolean(named.conceptId) && action.args.some(argument => argument.conceptId === named.conceptId &&
    argument.relation === frame.relation && argument.text === named.text &&
    (!named.quantity || equalStructuredValues(argument.quantity, named.quantity)));
}

export function realizeClauseInstructions(
  clause: CanonicalSigClause,
  locale: string,
  options: NonNullable<Parameters<typeof realizeInstructionGraph>[2]> & {
    /** Null records a completed lookup with no owner. */
    amountOwner?: PrimaryDoseAmountOwner | null;
  },
  render: (instruction: CanonicalAdditionalInstructionExpr) => string | undefined,
  alreadyRendered: readonly CanonicalAdditionalInstructionExpr[] = [],
  presentGraphAction?: (text: string) => string | undefined
): ClauseInstructionRealization {
  const instructions = clause.additionalInstructions ?? [];
  if (!clause.instructionGraph) {
    let whole = "";
    for (const instruction of instructions) {
      if (alreadyRendered.indexOf(instruction) >= 0) continue;
      const text = render(instruction);
      if (text) whole += (whole ? " " : "") + text;
    }
    let fallbackPatient: string | undefined;
    if (clause.patientInstructionI18n) {
      for (const key of Object.keys(clause.patientInstructionI18n)) {
        const candidate = clause.patientInstructionI18n[key];
        if (candidate?.trim()) { fallbackPatient = candidate; break; }
      }
    }
    return { whole: whole || undefined,
      patient: localizedValue(clause.patientInstructionI18n, locale) ?? clause.patientInstruction ?? fallbackPatient };
  }
  // "Inhale 2 puffs with spacer" has already named the spacer.
  const printed = options.omitRenderedAction;
  const stated = printed && instructions.filter(instruction => statedByAction(instruction, printed, locale));
  if (stated?.length) alreadyRendered = alreadyRendered.concat(stated);
  const source = clause.instructionGraph.sourceText.toLowerCase();
  const context: ClauseInstructionContext = {
    clause, source, amountOwner: options.amountOwner,
    bindings: collectGraphInstructionOwnership(clause.instructionGraph, instructions, alreadyRendered, source, locale),
    render, presentGraphAction,
    result: {}
  };
  const whole = wholeInstructionBinding(clause.instructionGraph, context, options);
  if (whole && !hasRegisteredAdviceWording(locale)) {
    const direct = boundInstructionText(clause.instructionGraph, clause.instructionGraph.actions[0],
      locale, whole, context, options, false);
    if (direct) return { whole: direct.trim().replace(/[.!?]+$/u, "") || undefined };
    // The row renderer declined this action. Continue with its typed wording
    // without re-offering the same binding to a locale provider.
    context.unrenderedBinding = whole;
  }
  realizeInstructionGraphInternal(clause.instructionGraph, locale, options, context);
  // A translation-only direction has no scalar for the walk to select.
  if (context.result.patient === clause.patientInstruction)
    context.result.patient = localizedValue(clause.patientInstructionI18n, locale) ?? context.result.patient;
  return context.result;
}

export function realizeInstructionGraph(
  graph: CanonicalInstructionGraph,
  locale = graph.sourceLocale ?? "en",
  options?: {
    includeWarnings?: boolean;
    onlyWarnings?: boolean;
    omitCanonicalAdministration?: CanonicalSigClause;
    /** The selected primary action already realized with its full arguments.
     * Identity remains valid even when imported source wording is absent. */
    omitRenderedAction?: AdviceFrame;
    /** Report conditions attached to the covered primary during this walk. */
    primaryConditions?: InstructionGraphPrimaryCondition[];
    /** Prefer each understood action's exact source wording when source and target locales match. */
    preferSourceText?: boolean;
    /** Source phrases already rendered through another semantic channel. */
    omitSourceTexts?: readonly string[];
    /** Restrict realization around the canonical primary administration source span. */
    position?: "all" | "pre" | "post";
    /** Prefer deliberately unambiguous lexical labels when generating parse-safe text. */
    roundtripSafe?: boolean;
    instructionActionMap?: ParseOptions["instructionActionMap"];
    /** Collects each unparsed span with wording emitted in its source language. */
    sourceOpaque?: CanonicalSourceSpan[];
  }
): string | undefined {
  return realizeInstructionGraphInternal(graph, locale, options);
}

/** The single action/condition/opaque node selection and emission owner. */
interface InstructionDisplayNode {
  start: number;
  end: number;
  text: string;
  understood: boolean;
  actionIndex?: number;
  conditionTargetActionIndex?: number;
  conditionRelation?: CanonicalInstructionRelation;
  emittedGuard?: CanonicalInstructionRelation;
  sharedGuardContinuation?: true;
  sharedGuardAlternative?: true;
  postposedCondition?: true;
  warning?: boolean;
  sourceReplayed?: boolean;
  completeAction?: boolean;
  rowIndex?: number;
}

/** Apply the selected condition to the translated clause that actually owns it.
 * A null supplement leaves that relation available to the composite owner.
 */
function completeDirectGuard(
  graph: CanonicalInstructionGraph, relation: CanonicalInstructionRelation, target: AdviceFrame,
  directNode: InstructionDisplayNode, nodes: InstructionDisplayNode[], sourceLocale: string,
  locale: string, measured: boolean, coded: boolean
): boolean {
  const span = relation.span!;
  let body = retainedGuardBody(relation, target, directNode.text,
    graph.sourceText.slice(directNode.start, span.start),
    graph.sourceText.slice(span.end, directNode.end));
  let terminal = span.end === directNode.end && span.start > target.span.start;
  let guardStop: number | undefined;
  // A selected row may rename the action and still end in the same guard.
  // Locating that guard keeps its own comparison or Time from repeating.
  if (terminal && (relation.conditionTiming || measured)) {
    const separator = localeRealizationProfile(locale).tokenSeparator;
    const retained = relation.text && trimSemanticText(relation.text);
    let guard = retained ? directGuardTail(directNode.text, retained, separator) : undefined;
    if (!guard) {
      const condition = relation.condition;
      const label = condition && !("operator" in condition) &&
        (localizedValue(condition.i18n, locale)?.trim() ||
          (baseLanguageTag(sourceLocale) === baseLanguageTag(locale) && condition.text?.trim()));
      const lead = label && localizeAdviceRelation(relation.kind, locale);
      if (lead && label) guard = directGuardTail(directNode.text, lead + separator + label, separator);
    }
    // Even a final source span may be followed by a new instruction
    // in the translation. Only the guard's clause can supply its Time.
    if (guard) {
      // Measurement comparison consumes the predicate without its If lead.
      body = measured ? conditionRelationBody(guard.text, relation.kind) : guard.text;
      if (guard.coordinated) terminal = false;
      else guardStop = directNode.text.length - guard.text.length + medicationGuardClauseBoundary(guard.text);
    }
    if (body) {
      const stop = medicationGuardClauseBoundary(body);
      if (stop < body.length) {
        terminal = false;
        body = body.slice(0, stop);
      }
    }
  }
  const text = coveredConditionSupplement(relation, target, sourceLocale, locale, locale,
    terminal, body, coded || relation.conditionTiming && !body ? directNode.text : undefined);
  if (text === null) return false;
  let stop = guardStop ?? directNode.text.length;
  if (text && guardStop === undefined && relation.conditionTiming && !terminal) {
    // The selected row can contain directions on either side of the action.
    // Only insert inside a sentence if this row uniquely locates its owner.
    const source = trimSemanticText(graph.sourceText.slice(directNode.start, directNode.end));
    const start = source ? directNode.text.indexOf(source) : -1;
    if (start >= 0 && start === directNode.text.lastIndexOf(source)) {
      const end = start + source.length;
      stop = end + medicationGuardClauseBoundary(directNode.text.slice(end));
    }
  }
  if (text && stop < directNode.text.length && /[,.!?;]/u.test(directNode.text[stop])) {
    directNode.text = joinLocalizedTokens(locale, [directNode.text.slice(0, stop), text]) +
      directNode.text.slice(stop);
  } else if (text) nodes.push({
    start: directNode.end, end: directNode.end,
    text, understood: false,
    conditionTargetActionIndex: relation.toActionIndex, conditionRelation: relation
  });
  return true;
}

function boundInstructionText(
  graph: CanonicalInstructionGraph, frame: AdviceFrame, locale: string, binding: InstructionAdviceBinding,
  preview: ClauseInstructionContext, options: Parameters<typeof realizeInstructionGraph>[2],
  registeredAdviceWording: boolean, composedWithCoveredPrimary = false, rowAlreadyEmitted = false,
  uncoveredExternalRelation = false
): string | undefined {
  if (binding === preview.unrenderedBinding) return undefined;
  let graphOwnsWording = binding.graphOwnsWording || composedWithCoveredPrimary || rowAlreadyEmitted;
  let explicitWording = !binding.derivedQualifier && !composedWithCoveredPrimary && !rowAlreadyEmitted
    ? localizedValue(binding.instruction.i18n, locale) : undefined;
  // Generated stock labels remain exported but do not freeze a registered
  // wording provider or repeat an external relation owned by this graph.
  // A different authored translation keeps its priority.
  if (explicitWording && (registeredAdviceWording ||
      graphOwnsWording && binding.completeRow && !binding.instruction.coding?.code && uncoveredExternalRelation) &&
      binding.instruction.frames?.length === 1 &&
      explicitWording === realizeInstructionAction(frame, locale, graph, false)) {
    explicitWording = undefined;
    graphOwnsWording = true;
  }
  if (explicitWording && graphOwnsWording && options?.roundtripSafe) {
    const definition = instructionActionDefinitionForRealization(frame);
    const ordinaryLabel = actionLabel(frame, locale, definition);
    if (explicitWording === ordinaryLabel && actionLabel(frame, locale, definition, true) !== ordinaryLabel)
      explicitWording = undefined;
  }
  return explicitWording ?? (!graphOwnsWording
    ? preview.render(binding.instruction) : undefined);
}

/** A complete row that owns the entire selected graph already supplies the
 * display node. Only the graph compositor can discharge a primary, an edit,
 * external scope, an omitted action or another independent source fragment. */
function wholeInstructionBinding(
  graph: CanonicalInstructionGraph, preview: ClauseInstructionContext,
  options: NonNullable<Parameters<typeof realizeInstructionGraph>[2]>
): InstructionAdviceBinding | undefined {
  if (preview.bindings.length !== 1 || graph.primaryAdministrationSpan || !graph.primaryOwnership ||
      graph.primaryOwnership.administrationActionIndex !== undefined || preview.amountOwner ||
      graph.relations?.length || graph.opaqueSpans?.length || preview.clause.patientInstruction ||
      preview.clause.patientInstructionI18n ||
      graph.primaryOwnership.dose || preview.clause.clinicalAdjuncts?.condition ||
      preview.clause.clinicalAdjuncts?.excludedWeekdays?.length ||
      options.omitRenderedAction || options.omitSourceTexts?.length || options.onlyWarnings ||
      options.includeWarnings === false || options.roundtripSafe) return undefined;
  const row = preview.bindings[0];
  if (row.alreadyRendered || row.stockComposite || row.graphOwnsWording || !row.completeRow ||
      !row.instruction.text?.trim() || row.actionIndices.length !== graph.actions.length || row.actionIndices.length !== 1 ||
      row.range?.start !== 0 || row.range.end !== graph.sourceText.length) return undefined;
  const action = graph.actions[0];
  if (action.polarity === AdvicePolarity.Negate || action.predicate.semanticClass === "withhold-administration")
    return undefined;
  return row;
}

function realizeInstructionGraphInternal(
  graph: CanonicalInstructionGraph,
  locale: string,
  options: Parameters<typeof realizeInstructionGraph>[2],
  preview?: ClauseInstructionContext
): string | undefined {
  const omittedSources = options?.omitSourceTexts?.map(normalizedInstructionSurface).filter(Boolean);
  const position = options?.position ?? "all";
  const primary = graph.primaryAdministrationSpan;
  let patientRanges = preview?.clause.patientInstruction
    ? patientInstructionRanges(graph, preview.clause.patientInstruction, preview.source) : undefined;
  // A counted presentation renders its count and unit separately. A patient
  // label inside that amount (such as its strength) still needs its own wording.
  const selectedAmount = graph.primaryOwnership?.dose;
  if (selectedAmount && patientRanges?.length === 1 && preview?.clause.dose) {
    const amount = graph.actions[selectedAmount.actionIndex]?.args[selectedAmount.argumentIndex];
    if (amount?.quantity && amount.span && amount.span.start < patientRanges[0].start &&
        patientRanges[0].end < amount.span.end) patientRanges = undefined;
  }
  const coveredRanges: TextRange[] | undefined = patientRanges ? [] : undefined;
  // Actions and advice rows already have stable local list positions.
  const coveredActions: boolean[] | undefined = preview ? [] : undefined;
  // Only composite summaries consume the per-action representation proof.
  let representedActions: Set<number> | undefined;
  const renderedRows: boolean[] | undefined = preview ? [] : undefined;
  let independentWithholdingRows: Set<number> | undefined;
  let rowByAction: Array<InstructionAdviceBinding[] | undefined> | undefined;
  let coveredConditions: Set<CanonicalInstructionRelation> | undefined;
  for (const binding of preview?.bindings ?? []) {
    // A generated composite is a coverage summary, not another wording owner
    // for each action. Authored rows and selected translations keep their path.
    if (binding.stockComposite) {
      representedActions ??= new Set();
      coveredConditions ??= new Set();
      continue;
    }
    for (const index of binding.actionIndices) {
      if (!rowByAction) rowByAction = [];
      const rows = rowByAction[index];
      if (rows) rows.push(binding); else rowByAction[index] = [binding];
    }
  }
  const doseOwner = preview?.amountOwner !== undefined ? preview.amountOwner
    : options?.omitCanonicalAdministration
      ? primaryDoseAmountOwner(graph, options.omitCanonicalAdministration, options) : undefined;
  const amountOwner = doseOwner?.action;
  const primaryAction = graph.primaryOwnership
    ? graph.primaryOwnership.administrationActionIndex ?? -1
    : primary ? graph.actions.findIndex(frame =>
      frame.span.start <= primary.start && primary.end <= frame.span.end) : -1;
  const localeAdapter = getInstructionActionLocaleAdapter(locale);
  const targetLanguage = localeAdapter.locale;
  const sourceLocale = graph.sourceLocale ?? "en";
  const sourceLanguage = baseLanguageTag(sourceLocale) ?? sourceLocale.toLowerCase();
  let sourceScopedActions: Set<number> | undefined;
  const temporalOrder = graph.relations?.length ? instructionGraphTemporalOrder(graph) : undefined;
  let temporalBeforePrimary: Set<number> | undefined;
  if (sourceLanguage !== targetLanguage) for (const relation of graph.relations ?? []) {
    if (temporalOrder?.primaryRelations?.has(relation)) continue;
    if (relation.fromActionIndex !== undefined || !relation.text || relation.toActionIndex === undefined ||
        !relationHasGrammarFeature(relation.kind, "conditionScope")) continue;
    const target = graph.actions[relation.toActionIndex];
    const eligible = target?.polarity !== AdvicePolarity.Negate && target?.polaritySource !== "shared";
    // Plain wording providers participate in source selection before
    // action realization. A measurement is rendered on the selected edge,
    // never just to discard it for an ineligible or normalized action.
    const measured = relation.condition && instructionConditionHasMeasurement(relation.condition);
    if (measured && (!eligible || !prefersAuthoredAction(target, locale))) continue;
    if (typeof localizeConditionRelationText(relation, sourceLocale, locale) !== "string" &&
        eligible && (measured || prefersAuthoredAction(target, locale)))
      (sourceScopedActions ??= new Set()).add(relation.toActionIndex);
  }
  const inRequestedPosition = (start: number, end: number, actionIndex?: number): boolean => {
    if (!primary || position === "all") return true;
    // When edges change source order, the shared group walk below owns the
    // final partition, including actions whose primary placement is indirect.
    if (temporalOrder?.differsFromSource && primaryAction >= 0 && actionIndex !== undefined) return true;
    if (actionIndex !== undefined && actionIndex !== primaryAction) {
      const order = primaryAction >= 0 ? temporalOrder?.compare(actionIndex, primaryAction) ?? 0
        : temporalOrder?.compareWithPrimary(actionIndex) ?? 0;
      if (order) return position === "pre" ? order < 0 : order > 0;
    }
    if (position === "pre") return end <= primary.start;
    return start >= primary.start;
  };
  const frames: number[] = [];
  const conditionTargets: Array<AdviceFrame | undefined> = [];
  let coveredPrimaryAction: number | undefined;
  let displayedAmountOwner = amountOwner;
  for (let actionIndex = 0; actionIndex < graph.actions.length; actionIndex += 1) {
    const sourceFrame = graph.actions[actionIndex];
    if (sourceFrame === options?.omitRenderedAction) {
      coveredRanges?.push(sourceFrame.span);
      if (coveredActions) coveredActions[actionIndex] = true;
      // This selected primary was already realized with its complete arguments.
      representedActions?.add(actionIndex);
      if (!options?.onlyWarnings) {
        conditionTargets[actionIndex] = sourceFrame;
        coveredPrimaryAction = actionIndex;
      }
      continue;
    }
    const ownsPrimary = primaryAction >= 0
      ? actionIndex === primaryAction : !graph.primaryOwnership && sourceFrame === amountOwner;
    const frame = ownsPrimary && options?.omitCanonicalAdministration
      ? frameWithCanonicalPrimaryContext(sourceFrame, options.omitCanonicalAdministration) : sourceFrame;
    if (sourceFrame === amountOwner) displayedAmountOwner = frame;
    const inPosition = inRequestedPosition(frame.span.start, frame.span.end, actionIndex);
    // A preposed condition can precede its canonically rendered primary
    // action. Resolve that one target even when the action is outside PRE.
    if (!inPosition && !(position === "pre" && primaryAction >= 0 &&
        sourceFrame === graph.actions[primaryAction] && options?.omitCanonicalAdministration)) continue;
    const withholding = options?.omitCanonicalAdministration?.clinicalAdjuncts
      ? canonicalWithholdingOccurrence(graph, actionIndex, options.omitCanonicalAdministration) : undefined;
    if (withholding && withholdingFrameWordingCovered(graph, sourceFrame)) {
      // The guard represents the selected withholding decision, not extra
      // clinician wording supplied on an independently authored row.
      let withholdingRanges: TextRange[] | undefined;
      for (const binding of rowByAction?.[actionIndex] ?? []) {
        if (binding.stockWording) continue;
        if (!withholdingRanges) {
          withholdingRanges = [sourceFrame.span];
          for (const relation of withholding) if (relation.span) withholdingRanges.push(relation.span);
        }
        const { instruction, range } = binding;
        const translated = localizedValue(instruction.i18n, locale);
        const wording = translated ?? instruction.text;
        const source = range && normalizedInstructionSurface(graph.sourceText.slice(range.start, range.end));
        // Preserve an independently authored label. Beyond exact source wording,
        // only the stock translation of this one selected action and its owned
        // conditions can be discharged by the same guard.
        const covered = range && wording &&
          uncoveredSourceRanges(range, withholdingRanges)
            .every(part => !trimOpaqueSpan(graph.sourceText, part.start, part.end)) &&
          (normalizedInstructionSurface(wording) === source ||
            translated && instruction.text && normalizedInstructionSurface(instruction.text) === source &&
            binding.completeRow && binding.actionIndices.length === 1 && !instruction.coding?.code &&
            instruction.frames?.length === 1 && !hasCustomLocaleDetector &&
            stockConditionalActionWording(locale) && stockConditionalActionWording(graph.sourceLocale ?? "en") &&
            translated === realizeInstructionAction(sourceFrame, locale, graph, false));
        if (!covered) (independentWithholdingRows ??= new Set()).add(binding.rowIndex);
      }
      coveredRanges?.push(sourceFrame.span);
      if (coveredActions) coveredActions[actionIndex] = true;
      representedActions?.add(actionIndex);
      for (const relation of withholding) {
        if (relation.span) coveredRanges?.push(relation.span);
        if (preview) (coveredConditions ??= new Set()).add(relation);
      }
      continue;
    }
    const frameSource = omittedSources?.length ? normalizedInstructionSurface(sourceFrame.sourceText) : undefined;
    // A partial text overlap is not evidence that an independent action was
    // rendered. In particular, it cannot erase one half of a prohibition.
    if (frameSource && omittedSources && omittedSources.indexOf(frameSource) >= 0) continue;
    const hasAmount = options?.omitCanonicalAdministration &&
      frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity);
    if (options?.omitCanonicalAdministration &&
      // A later, independent action may now happen to match the clinician's
      // EDITED method and dose. Only the source-backed amount owner may be
      // removed as the canonical administration; other quantified actions
      // keep their separate meaning and original temporal relationship.
      // An amountless action instead follows the explicit primary span,
      // including when an independent preparation supplied the dose.
      (!hasAmount || amountOwner === sourceFrame) &&
      primaryActionCoveredByCanonicalClause(frame, graph.actions, options.omitCanonicalAdministration,
        graph.primaryOwnership ? primaryAction >= 0 ? graph.actions[primaryAction] : null
          : primary ? !hasAmount && primaryAction >= 0 ? graph.actions[primaryAction] : amountOwner : undefined,
        sourceFrame)) {
      coveredRanges?.push(sourceFrame.span);
      if (coveredActions) coveredActions[actionIndex] = true;
      // The administration sentence covers this action, not its graph-only
      // conditional relation. Keep the target without emitting the action twice.
      if (!options?.onlyWarnings &&
          !(options?.includeWarnings === false && isInstructionGraphDisplayWarning(frame))) {
        conditionTargets[actionIndex] = frame;
        if (ownsPrimary) coveredPrimaryAction = actionIndex;
      }
      continue;
    }
    if (!inPosition) continue;
    const definition = getMedicationInstructionAction(frame.predicate.lemma);
    if (
      options?.omitCanonicalAdministration &&
      definition?.supportVerb &&
      frame.polarity !== AdvicePolarity.Negate &&
      frame.modality === undefined &&
      frame.args.length === 0 &&
      primary &&
      frame.span.end <= primary.start &&
      primary.start - frame.span.end <= 1
    ) {
      continue;
    }
    const warning = isInstructionGraphDisplayWarning(frame);
    if (options?.onlyWarnings ? !warning : options?.includeWarnings === false && warning) continue;
    frames.push(actionIndex);
    conditionTargets[actionIndex] = frame;
  }
  const localizedOwnerByAction = coveredConditions
    ? selectLocalizedInstructionAdviceOwners(graph, preview!.bindings, frames, locale) : undefined;
  const registeredAdviceWording = hasRegisteredAdviceWording(locale);
  let directRanges: TextRange[] | undefined;
  const directRowCoversRelation = preview ? (binding: InstructionAdviceBinding, relation: CanonicalInstructionRelation): boolean =>
    Boolean(relation.span && binding.range && renderedRows?.[binding.rowIndex] &&
      directRanges && directRanges.indexOf(binding.range) >= 0 &&
      binding.range.start <= relation.span.start && relation.span.end <= binding.range.end) : undefined;
  const nodes: InstructionDisplayNode[] = [];
  for (const actionIndex of frames) {
    const sourceFrame = conditionTargets[actionIndex]!;
    const localizedOwner = localizedOwnerByAction?.get(actionIndex);
    if (localizedOwner) {
      if (!renderedRows![localizedOwner.rowIndex]) {
        const rendered = preview!.render(localizedOwner.instruction);
        if (rendered) {
          // Compare the same clause text that this node will contribute,
          // without the sentence punctuation supplied by the row renderer.
          let text = rendered.trim().replace(/[.!?]+$/u, "");
          renderedRows![localizedOwner.rowIndex] = true;
          for (const index of localizedOwner.actionIndices) {
            coveredActions![index] = true;
            representedActions!.add(index);
            coveredRanges?.push(graph.actions[index].span);
          }
          for (const row of preview!.bindings) if (!row.stockComposite && row.actionIndices.length &&
              row.actionIndices.every(index => localizedOwner.actionIndices.indexOf(index) >= 0)) renderedRows![row.rowIndex] = true;
          let start = sourceFrame.span.start, end = sourceFrame.span.end;
          for (const relation of graph.relations ?? []) if (relation.fromActionIndex === undefined &&
              localizedOwner.actionIndices.indexOf(relation.toActionIndex) >= 0) {
            // The stock label covers the action. Independent qualifiers
            // still have to appear on the clause that owns the guard.
            const qualifier = instructionConditionRetainsAuthoredQualifier(relation, sourceLocale)
              ? relation.text?.trim() : undefined;
            if (qualifier || relation.conditionTiming || relation.condition &&
                (instructionConditionHasAspect(relation.condition) || instructionConditionHasMeasurement(relation.condition))) {
              const slot = localizedStockGuardClause(localizedOwner.instruction.coding!, locale, text, relation.kind);
              if (!slot) continue;
              const clause = slot.clauses[slot.index];
              // A stock predicate may cover the leaf but not a longer
              // authored qualification. Count any comparison it already
              // supplies before adding the live measurement.
              const body = qualifier && conditionRelationBody(qualifier, relation.kind);
              const extra = coveredConditionSupplement(relation, graph.actions[relation.toActionIndex],
                sourceLocale, locale, body ? sourceLocale : locale, true, body ?? clause);
              if (extra === null) continue;
              if (extra || qualifier) {
                slot.clauses[slot.index] = joinLocalizedTokens(locale, [clause, extra, qualifier && "(" + qualifier + ")"]);
                text = slot.clauses.join("; ");
              }
            }
            coveredConditions!.add(relation);
            if (relation.span) {
              coveredRanges?.push(relation.span);
              start = Math.min(start, relation.span.start); end = Math.max(end, relation.span.end);
            }
          }
          nodes.push({ start, end, text, understood: true,
            actionIndex, rowIndex: localizedOwner.rowIndex, warning: true, completeAction: true });
        }
      }
      if (renderedRows![localizedOwner.rowIndex]) continue;
    }
    const currentDose = options?.omitCanonicalAdministration?.dose;
    const editedPrimary = Boolean(displayedAmountOwner === sourceFrame &&
      primaryAmountConflicts(doseOwner?.argument, currentDose,
        !currentDose && options?.omitCanonicalAdministration?.sourceProjectionVerified === false));
    // The source dose owner keeps its role after an external amount edit.
    // A sole preparation before the primary action supplies the live amount
    // there; the later rich administration does not repeat or inherit it.
    const frame = editedPrimary
      ? frameWithReconciledAmount(sourceFrame, doseOwner!.argument, currentDose,
          Boolean(primary && amountOwner && amountOwner.span.end <= primary.start))
      : sourceFrame;
    if (editedPrimary && frame.args.length === 0 && options?.omitCanonicalAdministration &&
        primaryActionCoveredByCanonicalClause(frame, graph.actions,
          options.omitCanonicalAdministration, sourceFrame, sourceFrame)) {
      // A removed stale Amount can leave only the administration already
      // rendered from current facts. Its index still owns graph conditions.
      conditionTargets[actionIndex] = frame;
      coveredPrimaryAction = actionIndex;
      continue;
    }
    const definition = getMedicationInstructionAction(frame.predicate.lemma);
    const secondaryAdministration = Boolean(
      definition?.administrationMethod?.code &&
      graph.primaryAdministrationSpan &&
      (frame.span.end <= graph.primaryAdministrationSpan.start ||
       frame.span.start >= graph.primaryAdministrationSpan.end)
    );
    // An opaque nominal and an untranslated condition retain a complete
    // source phrase. Understood arguments and scoped prohibitions keep the
    // existing compositional realizer. Whole-advice translations win above.
    const actionLocale = sourceScopedActions?.has(actionIndex) ? sourceLocale : locale;
    // A mixed source's overall language cannot replace a selected argument's
    // own translation. Keep source wording when its typed daughters already
    // use the requested language; otherwise compose their registered labels.
    const secondarySource = secondaryAdministration && !frame.args.some(argument => {
      const localized = localizedValue(argument.i18n, actionLocale);
      // A measured Time already contains its selected anchor label beside
      // the quantity; that composition alone does not request a new wording.
      const measuredLabel = argument.role === AdviceArgumentRole.Time && argument.quantity &&
        localized !== undefined && argument.text.includes(localized);
      return localized !== undefined && localized !== argument.text && localized !== argument.normalized && !measuredLabel;
    });
    const authoredWithholding = (frame.predicate.semanticClass === "withhold-administration" ||
      isProhibitedMedicationAdministration(frame)) &&
      (!frame.args.length || frame.args.length === 1 && !frame.args[0].relation &&
        (frame.args[0].role === AdviceArgumentRole.Object || frame.args[0].role === AdviceArgumentRole.Theme) ||
        frame.args.every(argument => argument.role === AdviceArgumentRole.Time &&
          ((argument.relation ?? frame.relation) === AdviceRelation.On ||
            argument.relation === undefined && frame.relation === undefined &&
            argument.normalized !== undefined &&
            localizedWeekdayArgument(argument.normalized, graph.sourceLocale, day => day) === argument.normalized))) &&
      !withholdingFrameWordingCovered(graph, frame);
    // "Before each dialysis session": a determiner alone names no activity, so its words cannot be recomposed.
    const unnamedActivity = frame.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
      EVENT_DISTRIBUTIVE_DETERMINERS.has(argument.text.trim().toLowerCase()));
    const sourceFaithful = !registeredAdviceWording && !editedPrimary && frame.modality === undefined && (
      options?.preferSourceText || secondarySource || authoredWithholding || unnamedActivity ||
      frame.polarity === AdvicePolarity.Negate
    ) && frame.polaritySource !== "shared" &&
      !(frame.polarity === AdvicePolarity.Negate && !frame.args.length &&
        localeAdapter.dependentNegation?.test(frame.sourceText.trim())) &&
      // A bare action with its own Thai verb has nothing to replay when the
      // Latin-script source only shares the label's requested locale.
      !(targetLanguage === "th" && !frame.args.length && frame.predicate.i18n?.th &&
        !graph.relations?.some(relation => relation.toActionIndex === actionIndex) &&
        inferMedicationLocale(frame.sourceText, "en") === "en") &&
      (targetLanguage === sourceLanguage || actionLocale === sourceLocale || unnamedActivity ||
        authoredWithholding && !withholdingFrameWordingCovered(graph, frame, true) &&
          !frame.args.every(argument => argumentReadsInLocale(argument, locale, frame.relation))) && sourceCoversAction(frame, sourceLocale)
      ? trimSemanticText(frame.sourceText)
      : undefined;
    const bindings = rowByAction?.[actionIndex];
    const binding = bindings?.[0];
    if (bindings && bindings.length > 1 && bindings.every((row, index) => row.range &&
          (index === 0 || bindings[index - 1].range!.end <= row.range.start)) &&
        uncoveredSourceRanges(frame.span, bindings.map(row => row.range!)).every(range =>
          !trimOpaqueSpan(graph.sourceText, range.start, range.end))) {
      // Several selected rows can be pieces of one enriched action frame.
      // Their own authored pieces, not a replay of that full frame per row,
      // supply wording while the action and external relations keep identity.
      for (let index = 0; index < bindings.length; index++) {
        const row = bindings[index];
        const text = localizedValue(row.instruction.i18n, locale) ?? row.instruction.text;
        if (!text || row.alreadyRendered) continue;
        renderedRows![row.rowIndex] = true;
        coveredRanges?.push(row.range!);
        (directRanges ??= []).push(row.range!);
        nodes.push({ start: row.range!.start, end: row.range!.end, text: text.trim().replace(/[.!?]+$/u, ""),
          understood: index === 0, actionIndex: index === 0 ? actionIndex : undefined,
          rowIndex: row.rowIndex, warning: isInstructionGraphDisplayWarning(frame) });
      }
      if (coveredActions) coveredActions[actionIndex] = true;
      continue;
    }
    if (binding?.alreadyRendered) {
      renderedRows![binding.rowIndex] = true;
      coveredRanges?.push(frame.span);
      if (coveredActions) coveredActions[actionIndex] = true;
      continue;
    }
    // One authored row can cover several selected actions. Its actual emitted
    // range owns those actions once; their typed relations remain in the graph.
    const rowAlreadyEmitted = Boolean(binding && binding.actionIndices.length > 1 &&
      renderedRows![binding.rowIndex]);
    // A spanless authored row needs complete selected-frame or coding-template
    // proof for each member; association alone does not cover independent facts.
    const spanlessMemberRepresented = Boolean(binding && !binding.range && (
      stockAdviceRepresentsAction(binding, actionIndex, locale) ||
      binding.instruction.frames?.some(selected => sameTypedWarning(selected, frame))));
    const uncoveredExternalRelation = Boolean(binding && graph.relations?.some(relation =>
      relation.fromActionIndex === undefined && relation.toActionIndex === actionIndex &&
      !directRowCoversRelation!(binding, relation)));
    const rowCoversAction = Boolean(rowAlreadyEmitted && binding && (
      binding.range && directRanges && directRanges.indexOf(binding.range) >= 0 &&
        binding.range.start <= frame.span.start && frame.span.end <= binding.range.end ||
      spanlessMemberRepresented));
    if (rowCoversAction && !uncoveredExternalRelation) {
      if (coveredActions) coveredActions[actionIndex] = true;
      continue;
    }
    // A structural composite may include the already-rendered administration
    // plus a warning. Keep each remaining exact action at its own node instead
    // of repeating the whole composite label at that warning.
    const composedWithCoveredPrimary = Boolean(binding?.codingProved && binding.actionIndices.length > 1 &&
      coveredPrimaryAction !== undefined && binding.actionIndices.indexOf(coveredPrimaryAction) >= 0);
    let direct = binding && preview ? boundInstructionText(graph, frame, locale, binding, preview,
      options, registeredAdviceWording, composedWithCoveredPrimary, rowAlreadyEmitted, uncoveredExternalRelation) : undefined;
    if (direct && binding && !binding.range && binding.actionIndices.length > 1 &&
        (!spanlessMemberRepresented || uncoveredExternalRelation)) {
      // The authored row remains intact. A qualifier not represented by that
      // row belongs to this member's own typed node, including the first member.
      renderedRows![binding.rowIndex] = true;
      nodes.push({ start: frame.span.start, end: frame.span.end,
        text: direct.trim().replace(/[.!?]+$/u, ""), understood: false, rowIndex: binding.rowIndex });
      direct = undefined;
    }
    let graphText = direct ? undefined : sourceFaithful ||
      realizeAction(frame, actionLocale, sourceLocale, options?.roundtripSafe === true);
    if (graphText && !sourceFaithful) {
      const inline = inlineInstructionConditions(frame, sourceLocale, actionLocale, graph.relations, actionIndex, graph.sourceText);
      if (inline) graphText = attachInstructionGraphPrimaryConditions(graphText, inline, actionLocale);
    }
    const text = direct ? direct.trim().replace(/[.!?]+$/u, "") : graphText;
    if (text) {
      if (binding) renderedRows![binding.rowIndex] = true;
      coveredRanges?.push(direct && binding?.range ? binding.range : frame.span);
      if (direct && binding?.range) (directRanges ??= []).push(binding.range);
      if (coveredActions) coveredActions[actionIndex] = true;
      // Complete localized argument wording represents this typed member.
      // Retained opaque source nouns do not prove that a stock translation was
      // expressed. The existing locale provider owns that wording decision.
      if (representedActions && (!direct && (!coveredConditions || !prefersAuthoredAction(frame, actionLocale)) ||
          direct && (binding && stockAdviceRepresentsAction(binding, actionIndex, locale) ||
          binding && !binding.instruction.coding?.code && binding.instruction.frames?.some(selected => sameTypedWarning(selected, frame)) ||
          targetLanguage === sourceLanguage && binding?.range &&
          binding.range.start <= frame.span.start && frame.span.end <= binding.range.end &&
          sourceCoversAction(frame, sourceLocale)))) representedActions.add(actionIndex);
      const previousAction = nodes[nodes.length - 1];
      if (previousAction?.understood && previousAction.actionIndex !== undefined &&
          (frame.polaritySource === "shared" ||
            previousAction.warning && coordinationConnectorKind(normalizedInstructionSurface(
              graph.sourceText.slice(previousAction.end, frame.span.start))) ===
              (frame.polarity === AdvicePolarity.Negate ? "disjunction" : "conjunction") ||
            !previousAction.warning && !isInstructionGraphDisplayWarning(frame) && !statesCaution(frame)) &&
          !graph.relations?.some(relation => relation.fromActionIndex === previousAction.actionIndex &&
            relation.toActionIndex === actionIndex)) {
        const left = graph.actions[previousAction.actionIndex];
        if (left.span.end <= frame.span.start) {
          const gap = graph.sourceText.slice(left.span.end, frame.span.start);
          if (!/[.;!?]/u.test(gap) &&
              coordinationConnectorKind(normalizedInstructionSurface(gap)) !== "unknown") {
            // These two emitted action daughters own the intervening connective.
            // It is realized with them below, not repeated as opaque advice.
            const range = { start: left.span.end, end: frame.span.start };
            (directRanges ??= []).push(range);
            coveredRanges?.push(range);
          }
        }
      }
      nodes.push({
        start: direct && binding?.range ? binding.range.start : frame.span.start,
        end: direct && binding?.range ? binding.range.end : frame.span.end,
        text,
        understood: true,
        actionIndex,
        sourceReplayed: !direct && Boolean(sourceFaithful),
        // A spanless selected row can own the whole negative action even when
        // its stock wording does not reproduce the authored source range.
        completeAction: !direct || binding?.completeRow ||
          frame.polarity === AdvicePolarity.Negate && spanlessMemberRepresented,
        rowIndex: direct ? binding?.rowIndex : undefined,
        warning: isInstructionGraphDisplayWarning(frame) || statesCaution(frame)
      });
    }
  }
  for (const relation of graph.relations ?? []) {
    if (relation.fromActionIndex !== undefined || relation.toActionIndex === undefined ||
        temporalOrder?.primaryRelations?.has(relation) || coveredConditions?.has(relation)) continue;
    const target = conditionTargets[relation.toActionIndex];
    if (!target || (!relation.text && !relation.condition && !relation.conditionTiming) || relation.span &&
        !inRequestedPosition(relation.span.start, relation.span.end, relation.toActionIndex)) continue;
    const directBinding = rowByAction?.[relation.toActionIndex]?.find(binding => directRowCoversRelation!(binding, relation));
    if (directBinding) {
      const measured = relation.condition && instructionConditionHasMeasurement(relation.condition);
      const condition = relation.condition;
      // A temporal lead such as When still states a trigger.
      const conditional = relationHasSemanticClass(relation.kind, "conditional") ||
        Boolean(condition) && relationHasGrammarFeature(relation.kind, "conditionScope");
      const coded = conditional && !measured && !relation.conditionTiming &&
        (!condition || !instructionConditionHasAspect(condition));
      // Every conditional edge has its own trigger, including text-only If.
      // The selected row must state that trigger; its source span is not proof.
      // Multi-action rows retain the existing targeted relation path.
      const needsGuard = conditional || measured || relation.conditionTiming ||
        condition && instructionConditionHasAspect(condition);
      const directNode = needsGuard && directBinding.actionIndices.length === 1
        ? nodes.find(node => node.rowIndex === directBinding.rowIndex && node.actionIndex === relation.toActionIndex)
        : undefined;
      if (!needsGuard || directNode) {
        if (directNode) {
          if (!completeDirectGuard(graph, relation, target, directNode, nodes,
              sourceLocale, locale, Boolean(measured), Boolean(coded))) continue;
        }
        coveredRanges?.push(relation.span!);
        coveredConditions?.add(relation);
        continue;
      }
    }
    const mayReplayCondition = target.sourceText && (!relation.span ||
      target.span.start <= relation.span.start && relation.span.end <= target.span.end);
    const targetNode = !relation.span || mayReplayCondition
      ? nodes.find(node => node.actionIndex === relation.toActionIndex) : undefined;
    const conditionLocale = sourceScopedActions?.has(relation.toActionIndex) ? sourceLocale : locale;
    const condition = instructionGraphCondition(relation, target, sourceLocale, conditionLocale,
      targetNode?.sourceReplayed, targetNode?.text);
    if (!condition) {
      if (targetNode?.sourceReplayed) {
        if (relation.span) coveredRanges?.push(relation.span);
        coveredConditions?.add(relation);
      }
      continue;
    }
    const currentCondition = options?.omitCanonicalAdministration?.clinicalAdjuncts?.condition;
    if (currentCondition && relation.toActionIndex === coveredPrimaryAction &&
        relationHasSemanticClass(relation.kind, "conditional")) {
      if (primaryConditionOwnsRelation(currentCondition, relation, relation.kind === AdviceRelation.Unless)) {
        if (relation.span) coveredRanges?.push(relation.span);
        coveredConditions?.add(relation);
        continue;
      }
    }
    if (options?.primaryConditions && relation.toActionIndex === coveredPrimaryAction &&
        relationHasGrammarFeature(relation.kind, "conditionScope")) {
      if (!relation.span && position === "pre") continue;
      if (relation.span) coveredRanges?.push(relation.span);
      coveredConditions?.add(relation);
      options.primaryConditions.push({
        ...condition,
        position: relation.span && relation.span.end <= (primary?.start ?? target.span.start) ? "pre" : "post"
      });
      continue;
    }
    if (!relation.span) {
      if (targetNode) {
        // An action worded from its source can already end with this condition.
        // The typed condition says it with its limits, so the source tail gives way.
        // A bare "(SBP < 90 mmHg)" only adds to that tail.
        const guard = conditionRelationBody(condition.text, relation.kind);
        const own = targetNode.sourceReplayed && guard && guard !== trimSemanticText(condition.text) ? sourceConditionTail(targetNode.text, relation) : undefined;
        if (own) targetNode.text = targetNode.text.slice(0, -own.length).trim();
        targetNode.text += localeAdapter.postposedCondition(condition.text, targetNode.text);
        coveredConditions?.add(relation);
      }
      continue;
    }
    coveredConditions?.add(relation);
    coveredRanges?.push(relation.span);
    nodes.push({
      start: relation.span.start,
      end: relation.span.end,
      text: condition.text,
      understood: false,
      conditionTargetActionIndex: relation.toActionIndex,
      conditionRelation: relation
    });
  }
  if (preview) {
    for (const binding of preview.bindings) {
      if (binding.stockComposite && binding.actionIndices.every(index => representedActions!.has(index)) &&
          (graph.relations ?? []).every(relation => relation.fromActionIndex !== undefined ||
            binding.actionIndices.indexOf(relation.toActionIndex) < 0 || coveredConditions!.has(relation))) continue;
      if (binding.alreadyRendered || renderedRows![binding.rowIndex] ||
          !independentWithholdingRows?.has(binding.rowIndex) &&
          !binding.stockComposite && (binding.graphOwnsWording || binding.codingProved && binding.actionIndices.length > 1 &&
            coveredPrimaryAction !== undefined && binding.actionIndices.indexOf(coveredPrimaryAction) >= 0) &&
          binding.actionIndices.every(index => coveredActions![index])) continue;
      const independentWording = independentWithholdingRows?.has(binding.rowIndex)
        ? localizedValue(binding.instruction.i18n, locale) ?? binding.instruction.text : undefined;
      const text = independentWording ?? preview.render(binding.instruction);
      if (!text) continue;
      let start = binding.range?.start;
      if (start === undefined) {
        const next = preview.bindings.slice(binding.rowIndex + 1).find(row => row.actionIndices.length || row.range);
        start = next?.range?.start ?? (next?.actionIndices.length ? graph.actions[next.actionIndices[0]].span.start : Number.POSITIVE_INFINITY);
      }
      nodes.push({ start, end: binding.range?.end ?? start, text: text.trim().replace(/[.!?]+$/u, ""),
        understood: false, rowIndex: binding.rowIndex });
      if (binding.range) {
        (directRanges ??= []).push(binding.range);
        coveredRanges?.push(binding.range);
      }
    }
  }
  if (!options?.onlyWarnings) {
    for (const opaque of graph.opaqueSpans ?? []) {
      if (!inRequestedPosition(opaque.start, opaque.end)) continue;
      for (const fragment of opaqueFragments(graph, opaque, directRanges ?? [])) {
        const translation = opaqueWordingTranslation(opaque, fragment, locale, graph);
        const connector = translation === undefined
          ? localizedValue(ACTION_DISCOURSE_CONNECTOR_I18N[normalizedInstructionSurface(fragment.text)], locale) : undefined;
        const text = translation ?? connector ?? fragment.text.trim();
        if (!text) continue;
        if (translation === undefined && connector === undefined) options?.sourceOpaque?.push(fragment);
        coveredRanges?.push(fragment);
        nodes.push({ start: fragment.start, end: fragment.end, text, understood: false });
      }
    }
  }
  if (preview?.clause.patientInstruction) {
    if (!patientRanges) preview.result.patient = preview.clause.patientInstruction;
    else {
      // A selected relation is covered only with its actual endpoints. External
      // conditions were recorded at their own emission/primary attachment above.
      for (const relation of graph.relations ?? []) {
        if (relation.span && coveredActions![relation.toActionIndex] &&
            (relation.fromActionIndex !== undefined ? coveredActions![relation.fromActionIndex]
              : temporalOrder?.primaryRelations?.has(relation))) coveredRanges!.push(relation.span);
      }
      const connectors = selectedConnectorRanges(graph.sourceText, preview.clause.evidence, graph.connectorSpans);
      for (const patientRange of patientRanges) for (const range of uncoveredSourceRanges(patientRange, coveredRanges!)) {
        const fragment = trimOpaqueSpan(graph.sourceText, range.start, range.end, connectors);
        if (fragment) nodes.push({ start: fragment.start, end: fragment.end, text: fragment.text, understood: false });
      }
    }
  }
  if (!nodes.length) return undefined;
  // A standalone node has already been realized by its selected owner.
  // Ordering, coordination and pre/post placement require neighbours or a primary.
  if (!primary && nodes.length === 1) {
    const output = firstInstructionNodeText(nodes[0], preview);
    if (preview) preview.result.whole = output || undefined;
    return output || undefined;
  }
  return composeInstructionNodes(nodes, graph, locale, options, preview, conditionTargets, amountOwner,
    primaryAction, localeAdapter, temporalOrder, temporalBeforePrimary, sourceScopedActions);
}

function firstInstructionNodeText(node: InstructionDisplayNode, preview?: ClauseInstructionContext): string {
  const present = node.actionIndex !== undefined && node.rowIndex === undefined ? preview?.presentGraphAction : undefined;
  return present ? (present(node.text) ?? node.text).trim().replace(/[.!?]+$/u, "") : node.text;
}

function composeInstructionNodes(
  nodes: InstructionDisplayNode[], graph: CanonicalInstructionGraph, locale: string,
  options: Parameters<typeof realizeInstructionGraph>[2], preview: ClauseInstructionContext | undefined,
  conditionTargets: Array<AdviceFrame | undefined>, amountOwner: AdviceFrame | undefined,
  primaryAction: number, localeAdapter: ReturnType<typeof getInstructionActionLocaleAdapter>,
  temporalOrder: ReturnType<typeof instructionGraphTemporalOrder>, temporalBeforePrimary: Set<number> | undefined,
  sourceScopedActions: Set<number> | undefined
): string | undefined {
  const primary = graph.primaryAdministrationSpan, position = options?.position ?? "all";
  const sourceLocale = graph.sourceLocale ?? "en";
  // A shared antecedent has one source span but a separate owned relation
  // to each consequent. Keep each emitted condition beside its target.
  nodes.sort((left, right) => {
    const leftOwner = left.conditionTargetActionIndex === undefined ? undefined
      : graph.actions[left.conditionTargetActionIndex];
    const rightOwner = right.conditionTargetActionIndex === undefined ? undefined
      : graph.actions[right.conditionTargetActionIndex];
    return (leftOwner?.span.start ?? left.start) - (rightOwner?.span.start ?? right.start) ||
      left.start - right.start || (left.rowIndex ?? Number.MAX_SAFE_INTEGER) - (right.rowIndex ?? Number.MAX_SAFE_INTEGER);
  });
  if (temporalOrder?.differsFromSource && nodes.length > 0) {
    // Include omitted actions in the edge walk so their predecessors still
    // precede their successors. Emit each condition with its owning action.
    type Group = { start: number; nodes: typeof nodes; before: Group[]; actionIndex?: number };
    const actions = new Map<number, Group>();
    const groups: Group[] = [];
    for (let index = 0; index < graph.actions.length; index++) {
      const group: Group = { start: graph.actions[index].span.start, nodes: [], before: [], actionIndex: index };
      actions.set(index, group);
      groups.push(group);
    }
    for (const node of nodes) {
      const owner = node.actionIndex ?? node.conditionTargetActionIndex;
      const group = owner === undefined ? undefined : actions.get(owner);
      if (group) {
        group.start = Math.min(group.start, node.start);
        group.nodes.push(node);
      } else groups.push({ start: node.start, nodes: [node], before: [] });
    }
    for (const [from, targets] of temporalOrder.edges) {
      for (const to of targets) actions.get(to)!.before.push(actions.get(from)!);
    }
    groups.sort((left, right) => left.start - right.start);
    for (const group of groups) group.before.sort((left, right) => left.start - right.start);
    const visited = new Set<Group>();
    const primaryGroup = primaryAction >= 0 ? actions.get(primaryAction) : undefined;
    let reachedPrimary = false;
    if (primaryGroup) temporalBeforePrimary = new Set();
    nodes.length = 0;
    const emitGroup = (group: Group): void => {
      if (visited.has(group)) return;
      visited.add(group);
      const pending = [{ group, next: 0 }];
      while (pending.length) {
        const current = pending[pending.length - 1];
        const before = current.group.before[current.next++];
        if (before) {
          if (!visited.has(before)) {
            visited.add(before);
            pending.push({ group: before, next: 0 });
          }
          continue;
        }
        if (current.group === primaryGroup) reachedPrimary = true;
        else if (!reachedPrimary && current.group.actionIndex !== undefined)
          temporalBeforePrimary?.add(current.group.actionIndex);
        nodes.push(...current.group.nodes);
        pending.pop();
      }
    };
    if (primaryGroup) {
      // A source-earlier independent preparation stays before the primary.
      // Do not let an earlier AFTER daughter pull the primary ahead of it.
      // Explicit paths from the primary still place their targets after it.
      const primaryStart = graph.actions[primaryAction].span.start;
      for (const group of groups) {
        const start = group.actionIndex === undefined ? group.start : graph.actions[group.actionIndex].span.start;
        if (group !== primaryGroup && start < primaryStart &&
            (group.actionIndex === undefined || temporalOrder.compare(primaryAction, group.actionIndex) >= 0))
          emitGroup(group);
      }
    }
    for (const group of groups) emitGroup(group);
  }
  let output = "";
  let previous: typeof nodes[number] | undefined;
  let preOutput = "";
  let postOutput = "";
  let prePrevious: typeof previous;
  let postPrevious: typeof previous;
  let firstPost: typeof previous;
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex++) {
    let node = nodes[nodeIndex];
    const ownerIndex = node.actionIndex ?? node.conditionTargetActionIndex;
    const owner = ownerIndex === undefined ? undefined : graph.actions[ownerIndex];
    // Shared negation and a single shared duration each surface once. Independent
    // durations, even of the same length, keep their respective action owners.
    const duration = owner?.args.length === 1 && owner.args[0].role === AdviceArgumentRole.Duration
      ? owner.args[0] : undefined;
    if (node.actionIndex !== undefined && owner?.polarity === AdvicePolarity.Negate &&
        (!owner.args.length || duration?.quantity && duration.span) && !owner.polaritySource &&
        !node.conditionRelation && !node.emittedGuard) {
      const shared = localeAdapter.sharedProhibition;
      const head = shared?.head.exec(node.text)?.[0];
      if (shared && head) {
        const suffix = duration?.quantity ? realizeDurationArgument({
          frame: owner, locale, duration: translatedQuantity(duration.quantity, locale)
        }) : undefined;
        const verb = (text: string) => text.slice(head.length, suffix ? -suffix.length : undefined).trim();
        const verbs = [verb(node.text)];
        let last = node, end = nodeIndex;
        while (end + 1 < nodes.length) {
          const next = nodes[end + 1];
          if (next.actionIndex !== last.actionIndex! + 1) break;
          const action = graph.actions[next.actionIndex];
          if (action.polarity !== AdvicePolarity.Negate || action.polaritySource !== "shared" ||
              action.modality !== owner.modality || next.conditionRelation || next.emittedGuard ||
              (duration ? !suffix || !node.text.endsWith(suffix) || !next.text.endsWith(suffix) ||
                !equalStructuredValues(duration, action.args.find(arg => arg.role === AdviceArgumentRole.Duration)) ||
                action.args.some(arg => arg.role !== AdviceArgumentRole.Duration && arg.role !== AdviceArgumentRole.Substance)
                : action.args.length > 0) ||
              !next.text.toLowerCase().startsWith(head.toLowerCase()) ||
              !/^\s*,?\s*$/u.test(graph.sourceText.slice(last.end, next.start)) &&
              coordinationConnectorKind(normalizedInstructionSurface(graph.sourceText.slice(last.end, next.start).replace(/^\s*,/u, ""))) !== "disjunction") break;
          verbs.push(verb(next.text));
          last = nodes[++end];
        }
        // Do not turn the first part of a qualified list into a separate choice.
        if (verbs.length > 1 && graph.actions[last.actionIndex! + 1]?.polaritySource !== "shared") {
          nodeIndex = end;
          node = { ...node, end: last.end,
            text: joinLocalizedTokens(locale, [head + shared.list(verbs), suffix]) };
        }
      }
    }
    if (node.conditionTargetActionIndex !== undefined && owner && node.end <= owner.span.start &&
        nodes[nodeIndex + 1]?.conditionTargetActionIndex === ownerIndex &&
        nodes[nodeIndex + 1].end <= owner.span.start) {
      // Every contiguous preposed guard belongs to this action, so realize
      // their conjunction before attaching the action's continuation.
      const conditions = [node.text];
      let last = node;
      while (nodes[nodeIndex + 1]?.conditionTargetActionIndex === ownerIndex &&
          nodes[nodeIndex + 1].end <= owner.span.start) {
        last = nodes[++nodeIndex];
        conditions.push(last.text);
      }
      const conditionLocale = sourceScopedActions?.has(node.conditionTargetActionIndex) ? sourceLocale : locale;
      node = { ...node, end: last.end,
        text: getAdviceLocaleAdapter(conditionLocale).joinArguments(conditions) ?? conditions.join(", ") };
    }
    let beforePrimary = false;
    if ((preview || position !== "all") && primary) {
      const order = ownerIndex !== undefined && ownerIndex !== primaryAction
        ? primaryAction >= 0 ? temporalOrder?.compare(ownerIndex, primaryAction) ?? 0
          : temporalOrder?.compareWithPrimary(ownerIndex) ?? 0 : 0;
      beforePrimary = temporalBeforePrimary && ownerIndex !== undefined && ownerIndex !== primaryAction
        ? temporalBeforePrimary.has(ownerIndex)
        : order ? order < 0 : (owner?.span.end ?? node.end) <= primary.start;
      if (!preview) {
        if (position === "pre" ? !beforePrimary : beforePrimary) continue;
      } else {
        output = beforePrimary ? preOutput : postOutput;
        previous = beforePrimary ? prePrevious : postPrevious;
      }
    }
    const nextNode = nodes[nodeIndex + 1];
    if (node.conditionTargetActionIndex !== undefined && nextNode?.actionIndex === node.conditionTargetActionIndex &&
        previous?.understood && previous.actionIndex !== undefined &&
        previous.emittedGuard && node.conditionRelation) {
      const edge = graph.relations?.find(relation => relation.fromActionIndex === previous!.actionIndex &&
        relation.toActionIndex === node.conditionTargetActionIndex);
      const left = graph.actions[previous.actionIndex], right = graph.actions[node.conditionTargetActionIndex];
      const connector = !edge && node.conditionTargetActionIndex === previous.actionIndex + 1 &&
        previous.emittedGuard.span !== undefined && previous.emittedGuard.span.end <= left.span.start
        ? selectedCoordinationBetween(graph, left.span.end, right.span.start) ??
          coordinationConnectorKind(graph.sourceText.slice(left.span.end, right.span.start)) : undefined;
      const coordinated = connector === "disjunction" ||
        // Positive actions joined by "and" share one lead. Separate
        // prohibitions retain their own condition on each negative action.
        connector === "conjunction" &&
          left.polarity !== AdvicePolarity.Negate && right.polarity !== AdvicePolarity.Negate;
      if ((!edge || edge.kind === AdviceRelation.Then) &&
          sameInstructionConditionScope(previous.emittedGuard, node.conditionRelation, coordinated)) {
        nextNode.sharedGuardContinuation = true;
        if (connector === "disjunction") nextNode.sharedGuardAlternative = true;
        nextNode.emittedGuard = node.conditionRelation;
        continue;
      }
    }
    const presentSentence = node.actionIndex !== undefined && node.rowIndex === undefined
      ? preview?.presentGraphAction : undefined;
    // An English "but" joins nothing at the start of its own sentence.
    if (!previous && !node.understood && nodeIndex + 1 < nodes.length && baseLanguageTag(locale) === "en" &&
        normalizedInstructionSurface(graph.sourceText.slice(node.start, node.end)) === "but") continue;
    if (!previous) output = firstInstructionNodeText(node, preview);
    else {
      const conditional = !previous.understood && node.understood && node.actionIndex !== undefined &&
        previous.conditionTargetActionIndex === node.actionIndex;
      const postposedConditional = !node.understood && node.conditionTargetActionIndex !== undefined &&
        (previous.understood ? node.conditionTargetActionIndex === previous.actionIndex
          : previous.postposedCondition && node.conditionTargetActionIndex === previous.conditionTargetActionIndex);
      const discourseConnector = !previous.understood && node.understood &&
        ACTION_DISCOURSE_CONNECTORS.has(normalizedInstructionSurface(graph.sourceText.slice(previous.start, previous.end))) &&
        !graph.sourceText.slice(previous.end, node.start).trim();
      if (conditional) {
        node.emittedGuard = previous.conditionRelation;
        const target = node.actionIndex === undefined ? undefined : conditionTargets[node.actionIndex];
        const adapter = node.actionIndex !== undefined && sourceScopedActions?.has(node.actionIndex)
          ? getInstructionActionLocaleAdapter(sourceLocale) : localeAdapter;
        output += adapter.conditionalContinuation(node.text,
          Boolean(target && !target.modality && target.polarity !== AdvicePolarity.Negate), previous.text);
      } else if (postposedConditional) {
        output += localeAdapter.postposedCondition(node.text, previous.text);
        node.postposedCondition = true;
      } else if (discourseConnector) output += (baseLanguageTag(locale) === "th" ? "" : " ") + localeAdapter.continuationText(node.text, true);
      else {
        // A preposed condition is emitted with its target action; an explicit
        // sequence edge still joins the preceding action to that target.
        const explicitRelation = previous.understood && ownerIndex !== undefined
          ? graph.relations?.find(relation => relation.fromActionIndex === previous!.actionIndex &&
              relation.toActionIndex === ownerIndex) : undefined;
        // A plain conjunction can carry the default sequence edge without
        // authoring an order between warnings or repeated action conditions.
        const canCoordinate = !node.understood || previous.warning && node.warning;
        const selectedRelationCoordination = canCoordinate && explicitRelation?.span
          ? selectedCoordinationBetween(graph, explicitRelation.span.start, explicitRelation.span.end) : undefined;
        const coordinated = canCoordinate &&
          (selectedRelationCoordination === "conjunction" ||
            selectedRelationCoordination === undefined && explicitRelation?.text &&
            coordinationConnectorKind(normalizedInstructionSurface(explicitRelation.text)) === "conjunction" &&
            !lexInput(explicitRelation.text).some(part => ACTION_SEQUENCE_MARKERS.has(key(part))));
        let actionConnector: string | undefined;
        let completeSharedNegativeRow = false, repeatedLead = "";
        if (!explicitRelation && previous.understood && node.understood &&
            previous.actionIndex !== undefined && ownerIndex !== undefined) {
          const left = graph.actions[previous.actionIndex], right = graph.actions[ownerIndex];
          const gap = left.span.end <= right.span.start ? graph.sourceText.slice(left.span.end, right.span.start) : "";
          if (!/[.;!?]/u.test(gap)) {
            // A fresh graph can supply the shared guard and the connector
            // gap without separate optional coordination spans.
            const selectedKind = node.sharedGuardAlternative ? "disjunction"
              : selectedCoordinationBetween(graph, left.span.end, right.span.start);
            const kind = !previous.warning && !node.warning
              ? selectedKind ?? coordinationConnectorKind(normalizedInstructionSurface(gap))
              : previous.warning && node.warning && selectedKind === "disjunction" ? selectedKind : undefined;
            const connector = kind === "conjunction" ? "and" : kind === "disjunction" ? "or" : undefined;
            if (connector) actionConnector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[connector], locale) ?? connector;
            // The selected shared prefix prohibits both adjacent actions. A
            // complete right row already owns that prohibition in its wording.
            completeSharedNegativeRow = kind === "disjunction" &&
              ownerIndex === previous.actionIndex + 1 &&
              left.polarity === AdvicePolarity.Negate && right.polarity === AdvicePolarity.Negate &&
              right.polaritySource === "shared" && previous.completeAction === true && node.completeAction === true &&
              node.rowIndex !== undefined;
            // "Do not chew or crush" states its one prohibition once.
            if (kind === "disjunction" && !completeSharedNegativeRow &&
                left.polarity === AdvicePolarity.Negate && right.polarity === AdvicePolarity.Negate)
              for (const words of PROHIBITION_LEADS) {
                const lead = words.lead.exec(node.text)?.[0];
                if (lead && previous.text.toLowerCase().startsWith(lead.toLowerCase())) repeatedLead = lead;
              }
          }
        }
        if (repeatedLead && actionConnector) {
          output = joinLocalizedTokens(locale, [output, actionConnector, node.text.slice(repeatedLead.length)]);
        } else if (actionConnector) {
          // Keep ordinary choices and shared counted antecedents on their
          // explicit connective. Complete prohibitions use a clause boundary;
          // the existing continuation provider still owns its whole return.
          output += (completeSharedNegativeRow ? "; " : " " + actionConnector + " ") +
            localeAdapter.continuationText(node.text, true);
        } else if (node.sharedGuardContinuation && previous.emittedGuard &&
            !relationHasSemanticClass(explicitRelation?.kind, "sequence")) {
          const moreSiblings = sameInstructionConditionScope(node.emittedGuard, nodes[nodeIndex + 1]?.conditionRelation);
          output += localeAdapter.coordinatedAdviceSeparator?.(moreSiblings) ?? "; ";
          output += localeAdapter.continuationText(node.text, true);
        } else if (previous.understood && node.understood &&
            (node.warning || previous.warning && owner?.polarity !== AdvicePolarity.Negate && ownerIndex !== undefined &&
              coordinationConnectorKind(normalizedInstructionSurface(graph.sourceText.slice(previous.end, node.start))) === "conjunction") &&
            (!explicitRelation || previous.warning && coordinated)) {
          const text = presentSentence
            ? (presentSentence(node.text) ?? node.text).trim().replace(/[.!?]+$/u, "") : node.text;
          // A warning read from the source can start in lower case.
          output += `. ${text.charAt(0).toUpperCase()}${text.slice(1)}`;
        }
        else {
          const sequence = relationHasSemanticClass(explicitRelation?.kind, "sequence") && !coordinated;
          const opaqueBoundary = (previous.actionIndex === undefined && previous.conditionTargetActionIndex === undefined ||
            node.actionIndex === undefined && node.conditionTargetActionIndex === undefined) &&
            previous.end <= node.start && /[.;!?]/u.test(graph.sourceText.slice(previous.end, node.start));
          const sentence = !sequence && (previous.rowIndex !== undefined || node.rowIndex !== undefined || opaqueBoundary);
          output += sequence ? localeAdapter.sequenceSeparator(node.sharedGuardContinuation) : sentence ? ". " : "; ";
          const text = sentence && presentSentence
            ? (presentSentence(node.text) ?? node.text).trim().replace(/[.!?]+$/u, "")
            : sentence && node.actionIndex === undefined &&
                node.rowIndex === undefined
              ? getDefaultAdviceLocaleAdapter(locale).finalize(node.text) : node.text;
          const continuation = localeAdapter.continuationText(text, sentence ? false : node.understood);
          output = sequence
            ? joinLocalizedTokens(locale, [output, continuation]) : output + continuation;
        }
      }
    }
    previous = node;
    if (preview && primary) {
      if (beforePrimary) { preOutput = output; prePrevious = node; }
      else { postOutput = output; postPrevious = node; firstPost ??= node; }
    }
  }
  if (preview) {
    if (primary) {
      preview.result.pre = preOutput || undefined;
      preview.result.post = postOutput || undefined;
      const lastPreAction = prePrevious?.actionIndex === undefined ? undefined : graph.actions[prePrevious.actionIndex];
      const preparation = lastPreAction && lastPreAction === amountOwner
        ? frameActionDefinition(lastPreAction, options) : undefined;
      // A preparation that needs its selected use to supply the dose must
      // retain that explicit link in parse-safe realization as well as display.
      preview.result.preFlowsIntoAdministration = Boolean(prePrevious?.completeAction && lastPreAction &&
        lastPreAction.polarity !== AdvicePolarity.Negate &&
        (preparation?.semanticClass === "prepare" && !preparation.definesDose ||
          !options?.roundtripSafe && !/[.!?;]/u.test(graph.sourceText.slice(prePrevious.end, primary.start))));
      if (!options?.roundtripSafe) {
        if (preview.result.preFlowsIntoAdministration && prePrevious)
          preview.result.preAdministrationSeparator = administrationCoordinationSeparator(
            graph, prePrevious.end, primary.start, locale, localeAdapter
          );
        const firstPostAction = firstPost?.actionIndex === undefined ? undefined : graph.actions[firstPost.actionIndex];
        preview.result.postFlowsFromAdministration = Boolean(firstPost?.completeAction && firstPostAction &&
          firstPostAction.polarity !== AdvicePolarity.Negate && !/[.!?;]/u.test(graph.sourceText.slice(primary.end, firstPost.start)) &&
          (!(firstPostAction.predicate.semanticClass === "prepare" || firstPostAction.modality ||
            isInstructionGraphDisplayWarning(firstPostAction) || statesCaution(firstPostAction)) ||
            administrationConnectors(graph, primary.end, firstPost.start).some(connector =>
              relationHasSemanticClass(relationFromSourceText(connector.text), "sequence")) ||
            relationHasSemanticClass(relationFromSourceText(graph.sourceText.slice(primary.end, firstPost.start)), "sequence")));
        if (preview.result.postFlowsFromAdministration && firstPost) {
          // The selected connector remains the owner when its left action is
          // already represented by the canonical administration. AND/OR does
          // not become an authored temporal sequence at this display handoff.
          preview.result.postAdministrationSeparator = administrationCoordinationSeparator(
            graph, primary.end, firstPost.start, locale, localeAdapter
          );
        }
      }
    } else preview.result.whole = output || undefined;
  }
  return output || undefined;
}
