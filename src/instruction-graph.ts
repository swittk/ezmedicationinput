import {presentationStrengthCoding,presentationStrengthConnector} from "./presentation-strength";
import {temporalConditionMarkers} from "./condition-guard-vocabulary";
import {graphSource,graphBlank,containsGraphSource,type SourceView} from "./graph-source";
import { trimSemanticText } from "./utils/text";
import { dailyEventCountConflict } from "./timing-summary";
import { preserveSelectedActionOrigin, selectedActionDescendsFrom, selectedActionOrigin } from "./action-origin";
import { DOSE_TARGET_DAYPART_CLOCK_RANGES } from "./timing-period";
import { isCadenceArgument } from "./timing-coding";
import { isClockTimeArgument } from "./action-complements";
import { completeClockWindowWording, hasRetainedClockOptions } from "./clock-option";
import { measurementTextTranslation } from "./measurement-labels";
import { objectValues } from "./utils/object";
import { canonicalClauseHasAdministrationSemantics } from "./ir";
import { STARTS_LETTER_OR_NUMBER, ENDS_LETTER_OR_NUMBER } from "./unicode-patterns";
import type { HpsgSynsem, HpsgClockDaughter, HpsgDoseFeature, HpsgInstructionRelation, HpsgInstructionRelationEndpoint } from "./hpsg/signature";
import { procedureWithoutSelectedDose, selectedRelativeClockChoice, ownsProcedureIndication, selectsCompleteSite, selectedActionOccurrences, selectedOpaqueCoordination } from "./hpsg/action-binding";
import { importLegacyInstructionRelations } from "./adapters/instruction-relations";
import { authoredWarningOccurrence } from "./instruction-occurrence";
import { equalStructuredValues } from "./stable-structure";
import { getAdviceLocaleAdapter, getDefaultAdviceLocaleAdapter, hasRegisteredAdviceWording } from "./advice-locale-adapter";
import {
  composedCodedAdviceActions,
  partitionSelectedAdviceInstruction,
  adviceTemplateRepresentedActions, localizedStockGuardClause,
  selectedWarningWording,
  findAdditionalInstructionDefinitionByCoding,
  buildAdditionalInstructionFramesFromCoding,
  matchComposedAdviceCodings,
  preservesAdviceArgumentFacts,
  hasAdviceArgumentFacts,
  composedAdviceCodingDefinition,
  isStockAdditionalInstructionWording,
  realizeAdviceFramesText
} from "./advice";
import { stripBodySiteSourceLead } from "./body-site-context-terminology";
import { getBodySiteText } from "./body-site-lookup";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { scanSurfaceTokens } from "./lexer/surface";
import { getQuantityDurationUnit, normalizeUnit } from "./unit-lexicon";
import { PRODUCT_FORM_HINTS, routeCodeFromCodings, routeAdjunctLabels, ROUTE_TEXT, ROUTE_SNOMED } from "./maps";
import { conditionFindingSelection } from "./prn";
import { findSymptomDefinitionByCoding, readDefaultSymptomDefinition, resolveSymptomDefinition } from "./symptom-terminology";
import { baseLanguageTag, localeKeys, localizedValue, type CourseLanguage } from "./localization";
import { resolveBodySiteAnatomyDefinition, routeHintFromAnatomy, withoutBodySiteNominalArticles } from "./body-site-grammar";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens, withMedicationSourceI18n } from "./locale-detection";
import {
  conditionNegationPrefixLength, conditionSourceLexemes, medicationConditionAtomLexeme,
  medicationConditionLexicalFeatures, medicationGuardClauseBoundary, medicationGuardLeadLexeme
} from "./medication-condition";
import { translatedQuantity, instructionDirectivePrefixCoversSource, matchesNativeNegatedWording, stockSiteObject, hasSelectedActionWording, timedRepeatObject, articleSelectsInstructionObject, selectedConditionalContinuation, instructionArgumentNeedsAuthoredDirections, instructionSiteRelation, instructionFrameMaterialRelation, instructionActionDefinitionForRealization, hasRelativeActivityRealization, conditionTimeSuffix, qualifiedConditionTime, realizeTimeArgument, typedClockWordingCovered, retainedTimeNeedsSpace, realizeArgumentRelationAlternatives, realizeDurationArgument, InstructionActionRealizationInput, type InstructionActionLocaleAdapter } from "./instruction-action-locale-adapter";
import { realizeMedicationMeasurement, measurementComparisonSuffix } from "./measurement-wording";
import { localizedWeekdayArgument } from "./weekday-wording";
import { hasRegisteredInstructionActionWording, hasRegisteredConditionWording, usesNativeMeasurementComparison, getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { FhirPeriodUnit } from "./types";
import { localAsNeededLabels, joinLocalizedTokens, localeRealizationProfile, localizedTimeArgument, recurringEventLabels, registeredTimeArgument, medicationDoseSlotNominalLabels, renderLocaleTemplate } from "./locale-realization";
import {
  getUniqueAdviceRelationByGrammarFeature,
  getAdviceRelationDefinition,
  getAdviceRelationSurfaceForms,
  localizeAdviceRelation,
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface,
  resolveActionRelationSurfaceByGrammarFeature
} from "./relation-terminology";
import {
  ACTION_COORDINATION_CONNECTORS,
  ACTION_COORDINATION_CONNECTOR_I18N,
  ACTION_DISCOURSE_CONNECTORS,
  coordinationConnectorKind,
  ACTION_SEQUENCE_MARKERS,
  ACTION_SEQUENCE_RELATION_TOKENS
} from "./hpsg/lexical-classes";
import { isAuthoredMeasuredTime, isFirstAdministrationReference, resolveMedicationInstructionConcept,
  getMedicationInstructionConcept, medicationDoseSlotQualifier, instructionConceptDefinitionForWording, modalRepeat } from "./instruction-concept-terminology";
import {
  getMedicationInstructionAction,
  medicationInstructionActionCodings,
  normalizeActionSurface,
  resolveMedicationInstructionAction,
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
  CanonicalInstructionCoverage,
  CanonicalInstructionCondition,
  CanonicalInstructionGraph,
  type FhirCoding,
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
import { definitionCanRepresentPrimaryAdministration } from "./instruction-action-terminology";
import {
  type ActionDefinition,
  type InstructionActionProgram
} from "./instruction-action-parser-contracts";
import {
  isMedicationAdministrationAdvice, isSupplementalHydrationInstruction, frameActionDefinition,
  argumentEventTiming,
  codingEquivalent,
  selectedAdviceFrameMatchesGraph, selectedEventDisplacements,
  normalizedInstructionSurface,
  translatedProductMethod, actionMatchesCanonicalMethod,
  quantityCoveredByDose,
  sameAdviceArgumentMeaning,
  instructionGraphRichPrimaryAction as selectRichPrimaryAction,
  primaryActionCoveredByCanonicalClause, isSelectedTreatmentPurpose,
  primaryNominalCoveredBySelectedSource,
  isInstructionGraphDisplayWarning,
  sameTypedWarning,
  defaultActionArguments,
  durationIsActivityOffset,
  sameArgumentQuantity,
  amountSharesMeasuredAccompaniment, argumentContainsAmountOccurrence,
  inheritedFrameTimeRelation,
  timeArgumentCoversSingleScheduledEvent, scheduledClockForTimeArgument, selectedDirectClock,
  primaryDoseAmountOwner,
  type PrimaryDoseAmountOwner,
  frameWithCanonicalPrimaryContext,
  retainedPrimaryTimeRequiresReview,
  primaryAmountConflicts,
  frameWithReconciledAmount, argumentWithoutSourceAmount,
  instructionHasCompleteFrameEvidence,
  instructionSourceRange,
  primaryInstructionOwnership,
  sourceTextCoversFrameMeaning
} from "./instruction-graph-ownership";
import { resolveCourseLanguage } from "./i18n";
import { getPrimitiveTranslation } from "./fhir-translations";

export {
  frameActionDefinition,
  sameTypedWarning,
  instructionSourceRange,
  instructionHasCompleteFrameEvidence,
  instructionGraphPostAdministrationDiscourseConnector,
  canonicalSiteOwnsPrimaryPhrase,
  instructionGraphPreparationOwnsDose,
  instructionGraphSourceConflictsWithDose,
  instructionGraphRoundTripSource,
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

function frameIsProcedural(frame: AdviceFrame, options?: ParseOptions): boolean {
  return isSupplementalHydrationInstruction(frame) ||
    (frameActionDefinition(frame, options)?.procedural ?? false);
}

function frameIsSecondaryAdministration(
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  primaryAction: AdviceFrame | null,
  options?: ParseOptions
): boolean {
  if (frame.polarity === AdvicePolarity.Negate) return true;
  const definition = frameActionDefinition(frame, options);
  if (!definitionCanRepresentPrimaryAdministration(definition)) return false;
  if (!clause.method || !primaryAction) return true;
  // Only the actual selected head identifies the primary occurrence.
  return selectedActionOrigin(frame) !== selectedActionOrigin(primaryAction);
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

// An Until complement can be an outcome or a calendar limit. Only
// the selected end bound covering this same occurrence accounts for it.
function calendarOwnsEndpoint(argument: AdviceArgument, clause: CanonicalSigClause): boolean {
  if (argument.relation !== AdviceRelation.Until || !clause.schedule?.boundsEnd ||
      (argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Result) ||
      !argument.span || !preservesAdviceArgumentFacts(argument, {
        role: argument.role, relation: argument.relation, text: argument.text
      })) return false;
  const { start, end } = argument.span;
  return clause.rawText.slice(start, end) === argument.text && !!clause.schedule.evidence?.some(item =>
    item.scheduleFields && item.scheduleFields.indexOf("boundsEnd") >= 0 && item.spans.some(span =>
      span.start < start && span.end === end && span.text === clause.rawText.slice(span.start, span.end)));
}

function frameIsPrimaryAdministrationWithExtraMeaning(
  frame: AdviceFrame,
  clause: CanonicalSigClause,
  primaryAction: AdviceFrame | null,
  options?: ParseOptions
): boolean {
  if (frame.polarity === AdvicePolarity.Negate || !clause.method || !primaryAction ||
      selectedActionOrigin(frame) !== selectedActionOrigin(primaryAction)) return false;
  const definition = frameActionDefinition(frame, options);
  if (!definitionCanRepresentPrimaryAdministration(definition)) return false;
  const schedule = clause.schedule;
  // A review-only Timing retains its anchors, but cannot encode different
  // measured offsets for those anchors. Its actual selected action still can.
  if(clause.provisionalSchedule && selectedEventDisplacements(frame,clause.provisionalSchedule))return true;
  if (schedule && dailyEventCountConflict(schedule, schedule.timingCode, schedule.when, schedule.timeOfDay))
    for (const arg of frame.args)
      if (arg.role === AdviceArgumentRole.Time && arg.quantity && arg.relation) return true;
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
  if (frame.modality !== undefined || actionAddsPrimaryObjectMeaning(frame, options)) return true;
  // A selected adjunct row may already own a nominal complement of this
  // authored head. Keep extra head meaning only when no selected row carries
  // that same occurrence and argument; dose/site/schedule projection stays separate.
  // A direct Material also remains selected meaning: method and route do not
  // represent its authored product nominal.
  if (frame.args.some(argument => (argument.relation || argument.role === AdviceArgumentRole.Material) &&
      (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.MealState ||
       argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Destination ||
       argument.role === AdviceArgumentRole.Container || argument.role === AdviceArgumentRole.Result ||
       argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.Until) &&
      !calendarOwnsEndpoint(argument, clause) &&
      !clause.additionalInstructions?.some(row => row.attachment === "administration" && row.frames?.some(owner =>
        selectedActionOrigin(owner) === selectedActionOrigin(frame) && owner.args.some(candidate =>
          candidate.span?.start === argument.span?.start && candidate.span?.end === argument.span?.end &&
          preservesAdviceArgumentFacts(argument, candidate)))))) return true;
  if (!frame.args.some((arg) => arg.role === AdviceArgumentRole.Manner)) return false;
  // An additional-instruction code represents the manner, not its ownership
  // by the same original flow. The separately rendered rate is not a dose.
  if (clause.clinicalQuantity?.representation==="rate-quantity" && !clause.dose &&
      frame.args.some(arg=>arg.role===AdviceArgumentRole.Amount && arg.quantity) &&
      frame.args.some(arg=>arg.role===AdviceArgumentRole.Manner && arg.conceptId && (definition?.methodBoundMannerConcepts?.indexOf(arg.conceptId)??-1)>=0)) return true;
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

function selectedConnectorRanges(input: SourceView, evidence: CanonicalSigClause["evidence"],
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
  input: SourceView, start: number, end: number, selectedConnectors?: readonly TextRange[]
): CanonicalSourceSpan | undefined {
  while (start < end && /[\s,;:.()]/.test(input.charAt(start))) start += 1;
  while (end > start && /[\s,;:.()]/.test(input.charAt(end-1))) end -= 1;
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

function availableInstructionSourceSpan(span: TextRange | undefined, sourceLength: number): span is TextRange {
  return Boolean(span && span.start >= 0 && span.end > span.start && span.end <= sourceLength);
}

/** An omitted head still has an actual selected administration endpoint.
 * Project its source only when every such endpoint identifies the same daughter. */
function selectedAdministrationRange(
  relations: readonly HpsgInstructionRelation[] | undefined, administrationNominal?: AdviceArgument
): TextRange | undefined {
  let range: TextRange | undefined;
  for (const relation of relations ?? []) for (const endpoint of [relation.from, relation.to]) {
    if (!endpoint.administration || endpoint.nominal && endpoint.nominal!==administrationNominal) continue;
    const source = endpoint.sourceRange;
    if (range && (range.start !== source.start || range.end !== source.end)) return undefined;
    range = source;
  }
  return range;
}

/** Projection indexes endpoints selected by the main-chart construction. */
function projectInstructionRelations(
  input: string, actions: readonly AdviceFrame[], relations: readonly HpsgInstructionRelation[] | undefined,
  administrationRange: TextRange | undefined, administrationHead: AdviceFrame | null, administrationNominal?: AdviceArgument
): CanonicalInstructionRelation[] {
  const result: CanonicalInstructionRelation[] = [];
  if (!relations?.length) return result;
  const occurrences = selectedActionOccurrences(actions);
  const indexOf = (endpoint: HpsgInstructionRelationEndpoint): number =>
    endpoint.action ? occurrences.get(endpoint.action) ?? -1 : -1;
  for (const relation of relations) {
    if (relation.from.nominal && relation.from.nominal!==administrationNominal ||
        relation.to.nominal && relation.to.nominal!==administrationNominal) continue;
    const from = indexOf(relation.from), to = indexOf(relation.to);
    if (from >= 0 && to >= 0) result.push({ kind: relation.kind,
      ...(relation.implicit ? { implicit: true } : {}),
      fromActionIndex: from, toActionIndex: to,
      span: relation.sourceRange, text: input.slice(relation.sourceRange.start, relation.sourceRange.end).trim() || undefined });
    else if (relation.kind === AdviceRelation.Then && administrationNominal &&
        (to >= 0 && relation.from.administration && relation.from.nominal === administrationNominal ||
         from >= 0 && relation.to.administration && relation.to.nominal === administrationNominal)) {
      const source = relation.from.nominal === administrationNominal;
      result.push({kind:relation.kind,toActionIndex:source?to:from,
        ...(source?{administrationSource:true as const}:{administrationTarget:true as const}),
        ...(relation.implicit?{implicit:true as const}:{}),span:relation.sourceRange,
        text:input.slice(relation.sourceRange.start,relation.sourceRange.end).trim()||undefined});
    }
    else if (from >= 0 && relation.to.administration &&
        (relation.kind === AdviceRelation.Before || relation.kind === AdviceRelation.After ||
          relation.kind === AdviceRelation.Then && administrationRange))
      result.push({ kind: relation.kind, toActionIndex: from, administrationTarget: true,
        ...(relation.implicit ? { implicit: true } : {}),
        span: relation.sourceRange, text: input.slice(relation.sourceRange.start, relation.sourceRange.end).trim() || undefined });
    else if (relation.kind === AdviceRelation.Then && administrationHead) {
      // The canonical administration may cover this actual selected Action.
      // Preserve each incident edge without linking the surviving actions across it.
      const source = to >= 0 && relation.from.action &&
        selectedActionDescendsFrom(administrationHead, relation.from.action);
      const target = from >= 0 && relation.to.action &&
        selectedActionDescendsFrom(administrationHead, relation.to.action);
      if (source || target) result.push({ kind: relation.kind, toActionIndex: source ? to : from,
        ...(source ? { administrationSource: true as const } : { administrationTarget: true as const }),
        ...(relation.implicit ? { implicit: true } : {}),
        span: relation.sourceRange, text: input.slice(relation.sourceRange.start, relation.sourceRange.end).trim() || undefined });
    }
  }
  return result;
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

function hasSelectedNominalHead(arg: AdviceArgument): boolean {
  return Boolean(arg.i18n && arg.components?.some(component => component.role === "head"));
}

function actionAddsPrimaryObjectMeaning(frame: AdviceFrame, options?: ParseOptions): boolean {
  return frame.args.some((arg) => {
    if (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme) return false;
    // The selected nominal's identity is not represented by the method alone.
    // The existing canonical coverage owner still removes represented arguments.
    if (arg.conceptId || arg.coding?.code || arg.codings?.length || hasSelectedNominalHead(arg)) return true;
    if (!getInstructionActionLocaleAdapter(inferMedicationLocale(arg.text)).hasContrastiveNominal?.(arg.text)) return false;
    const normalized = normalizeActionSurface(arg.normalized ?? arg.text);
    const words = normalized.split(/\s+/).filter(Boolean);
    return words.some((word) =>
      Boolean(normalizeUnit(word, options) || PRODUCT_FORM_HINTS[word]?.routeHint)
    );
  });
}

function actionContainedInCanonicalNominal(
  frame: AdviceFrame,
  clause: CanonicalSigClause
): boolean {
  for (const evidence of clause.evidence) {
    if (evidence.lexicalCategory !== "site" && evidence.lexicalCategory !== "route") continue;
    for (const span of evidence.spans) {
      if (span.start <= frame.span.start && frame.span.end <= span.end) return true;
    }
  }
  return false;
}

function pushActionIfUnique(target: AdviceFrame[], frame: AdviceFrame): boolean {
  if (target.indexOf(frame) >= 0) return false;
  target.push(frame);
  return true;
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

// Cadence and PRN daughters already have their own wording. At a cut, a
// selected connector's leading punctuation belongs to the boundary. Preserve
// the lexical connector and every other source character in the fragment.
function selectedProcedureText(
  input: string, range: TextRange, represented: readonly TextRange[], connectors: readonly TextRange[]
): string {
  const fragments: string[] = [];
  for (const part of uncoveredSourceRanges(range, represented)) {
    let start = part.start;
    if (start > range.start) {
      while (start < part.end && /\s/.test(input[start])) start++;
      for (const connector of connectors) {
        if (connector.start !== start || connector.end > part.end) continue;
        while (start < connector.end && /[,;]/.test(input[start])) start++;
        break;
      }
    }
    const text = input.slice(start, part.end).trim();
    if (text) fragments.push(text);
  }
  return fragments.join("; ");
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
    const text = input.slice(scope.span.start, scope.conditionTextEnd ?? scope.span.end).trim();
    for (let target = 0; target < actions.length; target++) {
      const action = actions[target];
      if (action.span.start < scope.target.start || action.span.end > scope.target.end) continue;
      result.push({
        kind: scope.kind,
        toActionIndex: target,
        text,
        ...(scope.boundWithholdingTargets?.some(bound =>
          bound.start === action.span.start && bound.end === action.span.end) ? { targetBindingComplete: true } : {}),
        ...(scope.restrictive ? { restrictive: true as const } : {}),
        ...(scope.alternativeCue ? { alternativeCue: true as const } : {}),
        ...(scope.condition ? { condition: scope.condition } : {}),
        ...(scope.conditionTiming ? { conditionTiming: scope.conditionTiming } : {}),
        span: { ...scope.span }
      });
    }
  }
  return result;
}

export function refreshInstructionGraphDerivedState(graph: CanonicalInstructionGraph): void {
  const previousActions = graph.relations?.length || graph.primaryOwnership ||
    graph.connectorSpans?.some(span => span.actionEndpoints || span.opaqueEndpoints) ? graph.actions.slice() : undefined;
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
    for (const span of graph.connectorSpans ?? []) {
      if (span.opaqueEndpoints) {
        const left = indices.get(previousActions[span.opaqueEndpoints.leftActionIndex]);
        if (left === undefined) delete span.opaqueEndpoints;
        else span.opaqueEndpoints = { ...span.opaqueEndpoints, leftActionIndex: left };
      }
      const pair = span.actionEndpoints;
      if (!pair) continue;
      const left = indices.get(previousActions[pair.leftActionIndex]);
      const right = indices.get(previousActions[pair.rightActionIndex]);
      if (left === undefined || right === undefined) delete span.actionEndpoints;
      else span.actionEndpoints = { ...pair, leftActionIndex: left, rightActionIndex: right };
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
  // Refresh only indexes and source coverage. Meaning is supplied by the
  // selected construction or the independent imported graph itself.
  const relations = graph.relations ?? [];
  graph.relations = relations.length ? relations : undefined;
  let remainingOpaqueSpans = opaqueSpans;
  if (opaqueSpans.length) {
    const owned: TextRange[] = [];
    for (const relation of relations) {
      if (availableInstructionSourceSpan(relation.span, graphSource(graph).length)) owned.push(relation.span);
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
          const residual = trimOpaqueSpan(graphSource(graph), fragment.start, fragment.end);
          if (residual) pushOpaqueSpan(remainingOpaqueSpans, residual);
        }
      }
    }
  }
  graph.opaqueSpans = remainingOpaqueSpans.length ? remainingOpaqueSpans : undefined;
  graph.coverage = buildInstructionCoverage(graph.actions, relations, remainingOpaqueSpans);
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
    if (!frame || !predicate) continue;
    // Coding can inspect an actual selected condition argument. Source wording
    // alone cannot supply a new predicate after grammar selection.
    scoped[relation.toActionIndex] = { ...frame, relation: relation.kind,
      args: [...frame.args, { ...predicate, relation: relation.kind, span: predicate.span ?? relation.span }] };
  }
  return scoped;
}

/**
 * A coded bare style is a daughter of the selected explicit action when both
 * own the same complete nominal. Keep the qualifier on that argument instead
 * of inventing the advice template's implicit administration beside it.
 */
/**
 * HPSG-composed instruction meaning is the source of truth for structurally
 * scoped advice coding. Preliminary phrase-level coding can carry an
 * incomplete directive (notably the positive half of a negative coordination).
 * Reconcile it BEFORE the FHIR projection, using the single advice matcher.
 */
/** An unmarked prohibition can distribute over several selected actions.
 * Render the individual heads when their complements need their own labels.
 * A shared modal, scope or supplied whole label still owns its entire group. */
function projectQualifiedProhibitions(
  row: CanonicalAdditionalInstructionExpr
): CanonicalAdditionalInstructionExpr[] | undefined {
  const frames = row.frames;
  if (!frames?.length || row.unresolvedMaximum || row.textualMaximum ||
      row.attachment !== "independent") return undefined;
  // A coded sibling may have partitioned this member before its Time
  // was attached. The selected shared prohibition still owns that Time.
  const member = frames.length === 1;
  // An authored recurring Event, like a coded cadence, is a complete Time.
  const memberTime = (arg: AdviceArgument) => member && arg.role === AdviceArgumentRole.Time &&
    (arg.coding?.code || arg.quantity || arg.authoredPhrase && arg.normalized && arg.i18n && recurringEventLabels(arg.normalized));
  if (member && (frames[0].polaritySource !== "shared" || !frames[0].args.some(memberTime))) return undefined;
  if (row.coding || row.i18n) {
    // A bare coded label can predate attachment of the selected Time.
    // Keep the coding, but realize the completed member. An explicit
    // translation or a label for the whole group remains authoritative.
    const definition = member && row.coding?.code &&
      findAdditionalInstructionDefinitionByCoding(row.coding.system ?? SNOMED_SYSTEM, row.coding.code);
    if (!definition || !row.text || !isStockAdditionalInstructionWording(row.text, definition) ||
        row.i18n && !equalStructuredValues(row.i18n, definition.i18n)) return undefined;
  }
  let qualified = false;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (frame.polarity !== AdvicePolarity.Negate || frame.modality ||
        (frame.polaritySource === "shared") !== (member || i > 0)) return undefined;
    for (const arg of frame.args) {
      if (!arg.span || !arg.conceptId && !arg.quantity && !memberTime(arg) ||
          arg.role === AdviceArgumentRole.Condition) return undefined;
      qualified = true;
    }
  }
  if (!qualified) return undefined;
  return frames.map(frame => {
    const text = realizeSelectedInstructionAction(frame, "en");
    const i18n: Record<string, string> = {};
    for (const locale of localeKeys(frame.predicate.i18n, ...frame.args.map(arg => arg.i18n))) {
      if (locale !== "en") i18n[locale] = realizeSelectedInstructionAction(frame, locale);
    }
    const spans = [{ ...frame.span, text: frame.sourceText }];
    for (const arg of frame.args) {
      if (arg.span && (arg.span.start < frame.span.start || arg.span.end > frame.span.end))
        spans.push({ ...arg.span, text: arg.text });
    }
    return { ...row, text, frames: [frame], i18n: Object.keys(i18n).length ? i18n : undefined,
      evidence: [{ rule: "instruction-graph.selected-source", lexicalCategory: "instruction", spans }] };
  });
}

/** Lower registered codings over selected occurrences; never revise their action meaning. */
function lowerSelectedAdviceCodings(
  clause: CanonicalSigClause,
  actionProgram: AdviceFrame[],
  input: string,
  sourceLocale: string
): void {
  if (!actionProgram.length) return;
  const relations = clause.instructionScopes?.length
    ? conditionRelationsFromHpsgScopes(clause, input, actionProgram) : undefined;
  const scopedGraph: CanonicalInstructionGraph | undefined = relations?.length
    ? { actions: actionProgram, relations, sourceText: input, sourceLocale } : undefined;
  const reconciled: CanonicalAdditionalInstructionExpr[] = [];
  for (const instruction of clause.additionalInstructions ?? []) {
    const scopedFrames = instruction.frames?.length && relations?.length
      ? scopeAdviceCodingFrames(instruction.frames,
          conditionRelationsFromHpsgScopes(clause, input, instruction.frames)) : instruction.frames;
    const rows = partitionSelectedAdviceInstruction(instruction, sourceLocale, scopedFrames,
      frame => realizeSelectedInstructionAction(frame, "en", scopedGraph));
    const distributed = !relations?.length && rows.length === 1 && rows[0] === instruction &&
      instruction.frames?.length ? projectQualifiedProhibitions(instruction) : undefined;
    reconciled.push(...(distributed ?? rows));
  }
  // Additional instructions are selected daughters. Registered coding may
  // annotate those occurrences, but a graph pass cannot synthesize another
  // independent advice group from the aggregate action list.
  if (reconciled.length || clause.additionalInstructions?.length) clause.additionalInstructions = reconciled;
}

export function buildInstructionGraph(
  input: string,
  clause: CanonicalSigClause,
  options: ParseOptions | undefined,
  semanticOwnershipRanges: readonly TextRange[] | undefined,
  program: Pick<InstructionActionProgram, "frames" | "opaqueSpans">,
  selection: {
    /** Original local extent of this selected utterance member, before shared adjuncts. */
    memberSourceRange?: TextRange;
    primaryAdministrationSpan?: TextRange;
    /** Actual selected compound head, independent of whether it has an Amount. */
    administrationHead?: AdviceFrame;
    /** Actual selected administration head, distinct from a dose-only source span. */
    administrationHeadSpan?: TextRange;
    administrationSpans?: readonly TextRange[];
    clocks?: readonly HpsgClockDaughter[];
    unresolvedFollowUpDose?: true;
    dose?: HpsgDoseFeature["actionBinding"];
    relations?: readonly HpsgInstructionRelation[];
    coordinationValence?: HpsgSynsem["valence"];
    /** Exact original care-only Action after its own registered arguments close. */
      coordinationEvents?: HpsgSynsem["cont"]["eventSelections"];
  }
): CanonicalInstructionGraph | undefined {
  // The grammar has already selected action valence and directive scope.
  // Compilation owns its output shells but never interprets source fragments.
  const fullInputFrames = program.frames.map(frame => preserveSelectedActionOrigin(frame, {
    ...frame, args: frame.args.slice(), span: { ...frame.span }
  }));
  const actions: AdviceFrame[] = [];
  const selectedOpaqueSpans = program.opaqueSpans;
  // Finalization extends its output list; the cached HPSG selection stays owned
  // by its source program, including when that program contains no frames.
  const opaqueSpans: CanonicalSourceSpan[] = selectedOpaqueSpans?.slice() ?? [];
  const sourceLocale = baseLanguageTag(options?.locale) ?? inferMedicationLocale(input, "en");
  lowerSelectedAdviceCodings(clause, fullInputFrames, input, sourceLocale);
  const relationAdministrationRange = selectedAdministrationRange(selection.relations,selection.coordinationValence?.nominalArgument);
  const primaryAdministrationSpan = selection.primaryAdministrationSpan ?? relationAdministrationRange;
  const projectedAdministrationRange = primaryAdministrationSpan === relationAdministrationRange
    ? relationAdministrationRange : undefined;
  const administrationHead = selection.administrationHeadSpan;
  const selectedHeadOrigin = selection.administrationHead && selectedActionOrigin(selection.administrationHead);
  const selectedPrimaryAction = fullInputFrames.find(frame => selectedHeadOrigin
    ? selectedActionOrigin(frame) === selectedHeadOrigin
    : administrationHead && frame.span.start <= administrationHead.start && administrationHead.end <= frame.span.end) ?? null;
  const consumingOrigin = selection.dose?.administration &&
    selectedActionOrigin(selection.dose.administration) !== selectedActionOrigin(selection.dose.frame)
    ? selectedActionOrigin(selection.dose.administration) : undefined;
  const consumesSelectedPreparation = (frame: AdviceFrame): boolean =>
    consumingOrigin !== undefined && selectedActionOrigin(frame) === consumingOrigin;
  const measuredNominalOrigin = selection.dose?.nominal ? selectedActionOrigin(selection.dose.frame) : undefined;
  const ownsSelectedMeasuredNominal = (frame: AdviceFrame): boolean =>
    measuredNominalOrigin !== undefined && selectedActionOrigin(frame) === measuredNominalOrigin;
  // A source noun between the typed administration head and its matching
  // amount belongs to that primary action's object slot. It is still retained
  // verbatim by clause.rawText and graph.sourceText, but must not be promoted
  // into an independent later instruction merely because medication identity
  // is outside Dosage semantics.
  const primaryObjectGap = (() => {
    const dose = selection.dose;
    if (!primaryAdministrationSpan || !dose?.argument.span) return undefined;
    const origin = selectedActionOrigin(dose.administration ?? dose.frame);
    const owner = fullInputFrames.find(frame => selectedActionOrigin(frame) === origin);
    const amount = dose.argument;
    if (!owner || owner.span.start > primaryAdministrationSpan.start ||
        primaryAdministrationSpan.end > owner.span.end || amount.span!.start < primaryAdministrationSpan.end)
      return undefined;
    return { start: primaryAdministrationSpan.end, end: amount.span!.start, owner };
  })();
  const temporalEndpoints = new Set<AdviceFrame>();
  for (const relation of projectInstructionRelations(input, fullInputFrames, selection.relations, projectedAdministrationRange, null)) {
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
  const selectedSourceRanges = semanticSourceSpans(clause);
  if (selectedOpaqueSpans?.length) for (let index = selectedSourceRanges.length - 1; index >= 0; index--) {
    const range = selectedSourceRanges[index];
    selectedSourceRanges.splice(index, 1, ...uncoveredSourceRanges(range, selectedOpaqueSpans)
      .map(fragment => ({ ...fragment, kind: range.kind })));
  }
  for (const range of selectedSourceRanges) {
    const selected: AdviceFrame[] = [];
    for (const frame of fullInputFrames) {
      if (frame.span.end <= range.start || frame.span.start >= range.end ||
          range.kind === "instruction" && !frameIsProcedural(frame, options)) continue;
      selected.push(frame);
      pushActionIfUnique(actions, frame);
    }
    const instructionSource = range.kind === "instruction" ? trimOpaqueSpan(input, range.start, range.end) : undefined;
    const opaqueInstruction = instructionSource && (clause.additionalInstructions ?? []).some(instruction =>
      !instruction.coding?.code && !instruction.frames?.length &&
      (instruction.text?.trim().toLocaleLowerCase("en") === instructionSource.text.toLocaleLowerCase("en") ||
       // A selected unresolved coordinate may own a leading delimiter.
       // Its row keeps that punctuation while source accounting trims it.
       instruction.evidence?.some(evidence => evidence.clinicalKind === "unresolved" &&
         evidence.spans.some(span => span.start === range.start && span.end === range.end &&
           span.text === instruction.text && span.text === input.slice(span.start, span.end)))));
    // A measured Object can own the final nominal in place of a separate
    // advice row. Its own matching quantity suffices without a separate
    // connector. The canonical Amount alone cannot carry that nominal.
    const amount = selection.dose?.argument;
    const span = amount?.span;
    if (instructionSource && !opaqueInstruction && !selected.length && selectedPrimaryAction &&
        amount?.role === AdviceArgumentRole.Amount && amount.quantity && span && span.end <= range.start &&
        selectedPrimaryAction.args.indexOf(amount) >= 0 &&
        selectedPrimaryAction.args.some(arg => arg.role === AdviceArgumentRole.Object && !arg.relation &&
          arg.span?.start === span.start && arg.span.end === range.end &&
          (argumentContainsAmountOccurrence(arg, amount) ||
            clause.evidence.some(item => item.lexicalCategory === "connector" &&
              item.spans.some(link => span.end <= link.start && link.end <= range.start)))) &&
        !clause.additionalInstructions?.some(row => row.evidence?.some(item => item.spans.some(span =>
          span.start <= range.start && span.end >= range.end)))) {
      pushActionIfUnique(actions, selectedPrimaryAction);
      continue;
    }
    // Selected instruction and workflow daughters also own discourse cues
    // before an Action. Keep their opaque source here, without reopening
    // the intervening dose, schedule or connective in graph finalization.
    if (range.kind === "workflow" || opaqueInstruction) {
      for (const opaque of actionSourceGaps(input, range, selected)) pushOpaqueSpan(opaqueSpans, opaque);
    } else if (instructionSource && selected.length === 0 &&
        actions.some(action => action.span.start < range.end && range.start < action.span.end)) {
      pushOpaqueSpan(opaqueSpans, instructionSource);
    }
  }
  // A selected textual ceiling remains a reported unresolved span. Its
  // exact evidence belongs to Safety, not to another opaque action.
  let covered: TextRange[] | undefined;
  if (clause.leftovers.length) for (const row of clause.additionalInstructions ?? []) {
    if (!row.textualMaximum) continue;
    for (const item of row.evidence ?? []) for (const span of item.spans) {
      (covered ??= selectedOpaqueSpans?.slice() ?? []).push(span);
    }
  }
  covered ??= selectedOpaqueSpans;
  for (const leftover of clause.leftovers) {
    const ranges = covered?.length
      ? uncoveredSourceRanges(leftover, covered) : [leftover];
    for (const range of ranges) {
      if (primaryObjectGap && primaryObjectGap.start <= range.start && range.end <= primaryObjectGap.end &&
          primaryObjectGap.owner.span.start <= range.start && range.end <= primaryObjectGap.owner.span.end) continue;
      const selected: AdviceFrame[] = [];
      for (const frame of fullInputFrames) {
        if (frame.span.end <= range.start || frame.span.start >= range.end || !frameIsProcedural(frame, options)) continue;
        selected.push(frame);
        pushActionIfUnique(actions, frame);
      }
      for (const opaque of actionSourceGaps(input, range, selected)) pushOpaqueSpan(opaqueSpans, opaque);
    }
  }
  // A selected directional Clock is a qualifier of the actual Action.
  // It has no exact scheduled time that could carry its meaning.
  const clockOwner = selectedPrimaryAction && selection.clocks?.length
    ? program.frames[fullInputFrames.indexOf(selectedPrimaryAction)] : undefined;
  const clocks = selection.clocks;
  const relativeClock = clockOwner && clocks?.some(clock => clock.owner === clockOwner &&
    clock.selectedScope === "procedure" && (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After) &&
    clock.arguments?.some(argument => argument.role === AdviceArgumentRole.Time && argument.relation === clock.relation &&
      clockOwner.args.some(value => selectedRelativeClockChoice(value, clocks) ||
        value.span && argument.span && value.span.start === argument.span.start &&
        value.role === AdviceArgumentRole.Time && value.relation === argument.relation &&
        (value.span.end > argument.span.end || value.span.end === argument.span.end &&
          sameAdviceArgumentMeaning(value, argument)))));
  // A measured PRN alternative or separately guarded administration
  // can be an endpoint of a selected connector.
  // Retain that occurrence even when Method and Dose alone could express
  // the verb. The graph's normal endpoint codec then carries it across
  // native and wire views without reconstructing an edge from words.
  const coordinatedPrimary = selectedPrimaryAction && (clause.prn?.enabled || clause.clinicalAdjuncts?.condition) &&
    selection.coordinationValence?.instructionCoordinations?.some(edge => !edge.implicit &&
      (selectedActionOrigin(edge.right) === selectedActionOrigin(selectedPrimaryAction) ||
        selectedActionOrigin(edge.left) === selectedActionOrigin(selectedPrimaryAction)) &&
      selection.coordinationValence?.instructionConditionAntecedents?.some(condition =>
        (clause.prn?.enabled && condition.prnReading?.conditional ||
          condition.clinicalGuard && edge.coordination === "conjunction" && edge.sourceRange.end <= condition.sourceStart &&
          selectedActionOrigin(edge.right) === selectedActionOrigin(selectedPrimaryAction)) &&
        condition.sourceEnd <= condition.targetStart &&
        condition.frames.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(selectedPrimaryAction))));
  for (const frame of fullInputFrames) {
    if (semanticOwnershipRanges?.some((range) =>
      range.start <= frame.span.start && frame.span.end <= range.end
    )) continue;
    if (
      consumesSelectedPreparation(frame) || ownsSelectedMeasuredNominal(frame) || frameIsProcedural(frame, options) ||
      frameIsSecondaryAdministration(frame, clause, selectedPrimaryAction, options) ||
      frameIsPrimaryAdministrationWithExtraMeaning(frame, clause, selectedPrimaryAction, options) ||
      frame === selectedPrimaryAction && (relativeClock || coordinatedPrimary) || ownsTemporalEdge(frame)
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
    // The closed HPSG antecedent owns its activities; only its separate
    // consequent contributes commanded actions to the instruction graph.
    if (clause.instructionScopes?.some(scope =>
      scope.span.start <= actions[index].span.start && actions[index].span.end <= scope.span.end
    )) {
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
    // Only the actual current Action's selected Clock daughter can cover a
    // retained Time occurrence. Graph copies keep the original arguments.
    const currentFrame = program.frames[fullInputFrames.indexOf(actions[index])];
    const selectedClockArguments: AdviceArgument[] = [];
    if (currentFrame) for (const clock of selection.clocks ?? []) {
      if (clock.owner !== currentFrame || clock.selectedScope !== "administration") continue;
      for (const argument of actions[index].args) {
        if (argument.role !== AdviceArgumentRole.Time || !argument.span ||
            currentFrame.args.indexOf(argument) < 0 ||
            argument.span.start < clock.sourceRange.start || clock.sourceRange.end < argument.span.end ||
            !clock.arguments?.some(value => sameAdviceArgumentMeaning(value, argument))) continue;
        const time = scheduledClockForTimeArgument(actions[index], argument, clause);
        if (time !== undefined && clock.values.indexOf(time) >= 0) selectedClockArguments.push(argument);
      }
    }
    // A restated Method may select one whole anatomical phrase. Its
    // coordinated targets are later projected as individual sites; none
    // of those sites alone can witness coverage of the original argument.
    const site = selection.coordinationValence?.site;
    const completeRecipient = currentFrame && currentFrame === site?.actionOwner &&
      site.attachmentClass === "administration" && currentFrame.args.length === 1 &&
      currentFrame.force === AdviceForce.Sequence && currentFrame.polarity !== AdvicePolarity.Negate &&
      selection.administrationSpans?.some(span => currentFrame.span.start === span.start &&
        span.start !== primaryAdministrationSpan?.start) && (clause.administrationTargetGroup || clause.site) &&
      selectsCompleteSite(currentFrame, site);
    const redundantCanonicalAdministration = Boolean(
      definitionCanRepresentPrimaryAdministration(definition) &&
      actions[index].modality === undefined &&
      !participatesInProcedureSequence &&
      (completeRecipient || primaryActionCoveredByCanonicalClause(actions[index], clause,
        selection.administrationSpans?.some(span => actions[index].span.start <= span.start &&
          span.end <= actions[index].span.end) ? actions[index] : selectedPrimaryAction,
        actions[index], selectedClockArguments))
    );
    if (
      !(coordinatedPrimary && actions[index] === selectedPrimaryAction) &&
      (!consumesSelectedPreparation(actions[index]) ||
        !opaqueSpans.length && definition?.supportVerb && redundantCanonicalAdministration) && !ownsTemporalEdge(actions[index]) && (
        redundantCanonicalAdministration ||
        actionContainedInCanonicalNominal(actions[index], clause)
      )
    ) {
      actions.splice(index, 1);
    }
  }
  if (!actions.length && !opaqueSpans.length) return undefined;
  return finalizeInstructionGraph(
    input, clause, sourceLocale, actions, opaqueSpans,
    primaryAdministrationSpan, projectedAdministrationRange, selectedPrimaryAction, selection, options
  );
}

/** Publish the selected edge, not a guess from words between two Actions.
 * Both endpoints must survive as unique current occurrences. The source range
 * locates the already typed connector, never the Actions it coordinates. */
function projectActionCoordinations(
  graph: CanonicalInstructionGraph, clause: CanonicalSigClause, valence?: HpsgSynsem["valence"]
): void {
  const edges=valence?.instructionCoordinations,spans=graph.connectorSpans??[];
  if (!valence || !edges?.length &&
      !valence.instructionDirectives?.some(item => item.unresolvedCoordinationTail?.instruction)) return;
  const occurrences = selectedActionOccurrences(graph.actions.slice());
  // Preserve the first typed marker for a repeated occurrence. Endpoint
  // membership is always resolved on the selected Action array, not this key.
  const positions = new Map<string, number>(), explicitActions = new Set<number>();
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (!span.coordination) continue;
    const key = span.coordination + ":" + span.start + ":" + span.end;
    if (!positions.has(key)) positions.set(key, i);
  }
  for (const directive of valence.instructionDirectives ?? []) {
    const opaque = selectedOpaqueCoordination(valence, directive, occurrences);
    if (opaque?.instruction.evidence && clause.additionalInstructions) {
      // Projection copies row shells but borrows their actual evidence.
      // Only that occurrence names the right operand. The marker locates
      // its already selected connector, never either endpoint.
      const { leftActionIndex, instruction, tail } = opaque;
      const rightInstructionIndex = clause.additionalInstructions.findIndex(row =>
        row.evidence === instruction.evidence && !row.frames?.length);
      const body = tail.argument.span;
      if (body && rightInstructionIndex >= 0 && graph.actions[leftActionIndex].span.end < tail.sourceRange.end) {
        const position = spans.findIndex(span => span.coordination === tail.coordination &&
          span.start === tail.sourceRange.start && span.end <= body.start);
        if (position >= 0) spans[position] = { ...spans[position],
          opaqueEndpoints: { leftActionIndex, rightInstructionIndex } };
      }
    }
    if (!directive.explicit || directive.dependent) continue;
    const index = occurrences.get(directive.frame);
    if (index !== undefined) explicitActions.add(index);
  }
  for (const edge of edges ?? []) {
    if (edge.implicit) continue;
    const leftActionIndex = occurrences.get(edge.left), rightActionIndex = occurrences.get(edge.right);
    if (leftActionIndex === undefined || rightActionIndex === undefined || leftActionIndex === rightActionIndex) continue;
    const range=edge.sourceRange,key=edge.coordination+":"+range.start+":"+range.end;
    let position=positions.get(key);
    if(position===undefined){
      // The selected typed marker and both live original endpoints are the
      // authority. A second lexical evidence row is not required.
      if(range.start<0 || range.end<=range.start || range.end>clause.rawText.length)continue;
      position=spans.length;positions.set(key,position);
      spans.push({...range,text:clause.rawText.slice(range.start,range.end),coordination:edge.coordination});
    }
    const explicit = explicitActions.has(rightActionIndex);
    // Connector evidence is still owned by the selected clause.
    spans[position] = { ...spans[position], actionEndpoints: { leftActionIndex, rightActionIndex,
      ...(explicit ? { explicitRight: true as const } : {}) } };
  }
  if(spans.length)graph.connectorSpans=spans;
}

function adviceOwnsAction(clause: CanonicalSigClause, action: AdviceFrame): boolean {
  for (const instruction of clause.additionalInstructions ?? []) {
    for (const frame of instruction.frames ?? []) {
      if (frame.span.start === action.span.start && frame.span.end === action.span.end &&
          sameTypedWarning(frame, action)) return true;
    }
  }
  return false;
}

function finalizeInstructionGraph(
  input: string,
  clause: CanonicalSigClause,
  sourceLocale: string,
  actions: AdviceFrame[],
  opaqueSpans: CanonicalSourceSpan[],
  primaryAdministrationSpan: TextRange | undefined,
  projectedAdministrationRange: TextRange | undefined,
  selectedPrimaryAction: AdviceFrame | null,
  selection: Parameters<typeof buildInstructionGraph>[5],
  options: ParseOptions | undefined
): CanonicalInstructionGraph {
  const postfixPatientScopes = clause.patientInstruction ? clause.instructionScopes?.filter(scope =>
    scope.target.end <= scope.span.start && actions.some(action =>
      scope.target.start <= action.span.start && action.span.end < scope.target.end)) : undefined;
  const scheduleSpans = opaqueSpans.length || actions.length || postfixPatientScopes?.length
    ? selectedScheduleSpans(input, clause.schedule) : undefined;
  const reconciledOpaque = reconcileOpaqueWithSemanticCoverage(
    input, opaqueSpans, actions, clause.additionalInstructions, clause.clinicalAdjuncts?.localRanges,
    clause.evidence, scheduleSpans);
  const selectedConnectors = selectedConnectorRanges(input, clause.evidence);
  const connectorSpans = selectedConnectors.filter(span => opaqueTextIsMeaningful(span.text));
  const graph: CanonicalInstructionGraph = {
    actions,
    primaryAdministrationSpan,
    opaqueSpans: reconciledOpaque.length ? reconciledOpaque : undefined,
    connectorSpans: connectorSpans.length ? connectorSpans : undefined,
    sourceText: input,
    sourceLocale
  };
  const conditionRelations = conditionRelationsFromHpsgScopes(clause, input, actions);
  const actionRelations = projectInstructionRelations(input, actions, selection.relations,
    projectedAdministrationRange, primaryAdministrationSpan ? selectedPrimaryAction : null, selection.coordinationValence?.nominalArgument);
  const selectedRelations = conditionRelations.concat(actionRelations);
  // Both projection owners retain source ranges; their combined graph uses
  // that same source order without changing any selected edge.
  if (conditionRelations.length && actionRelations.length)
    selectedRelations.sort((left, right) => left.span!.start - right.span!.start || left.span!.end - right.span!.end);
  graph.relations = selectedRelations.length ? selectedRelations : undefined;
  refreshInstructionGraphDerivedState(graph);
  // Source-selected rows may include structural daughters between their frames.
  // Carry the proved occurrence through the existing row coverage codec, rather
  // than asking each locale or imported view to recognize those words again.
  let source: SourceView | undefined;
  let relationRows: Set<CanonicalAdditionalInstructionExpr> | undefined;
  for (const instruction of clause.additionalInstructions ?? []) {
    // A bare lexical qualifier can repeat the graph's selected external
    // relation. Reconcile its exact occurrence before native/wire projection;
    // coded, translated, framed and independently evidenced rows keep authority.
    if (!instruction.coding && !instruction.i18n && !instruction.frames?.length &&
        !instruction.evidence?.length && !instruction.unresolvedMaximum && !instruction.textualMaximum) {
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
        trimOpaqueSpan(input, part.start, part.end, selectedConnectors))) continue;
    instruction.evidence = [{ rule: "instruction-graph.selected-source", lexicalCategory: "instruction",
      spans: instruction.frames.map(frame => ({ ...frame.span, text: frame.sourceText })) }];
  }
  if (relationRows) {
    const remaining = clause.additionalInstructions!.filter(instruction => !relationRows!.has(instruction));
    clause.additionalInstructions = remaining.length ? remaining : undefined;
  }
  projectActionCoordinations(graph, clause, selection.coordinationValence);
  // Selected advice already owns its complete typed action occurrence. A
  // separate patient-text projection is still needed for an unowned action
  // or a related program; supplied patient instructions remain unchanged.
  if (!clause.method && actions.some(action => !isInstructionGraphDisplayWarning(action) &&
      (graph.relations?.length || !adviceOwnsAction(clause, action)))) {
    let firstStart = input.length, lastEnd = 0;
    for (let index = 0; index < actions.length; index++) {
      const action = actions[index];
      // A shared terminal warning keeps its graph occurrence and advice row.
      // Extending the local procedure to that row would also copy the entire
      // intervening dose from another member into this patient instruction.
      if (selection.memberSourceRange && selection.memberSourceRange.end <= action.span.start &&
          isInstructionGraphDisplayWarning(action) && adviceOwnsAction(clause, action) &&
          !graph.relations?.some(link => link.fromActionIndex === index || link.toActionIndex === index)) continue;
      firstStart = Math.min(firstStart, action.span.start);
      lastEnd = Math.max(lastEnd, action.span.end);
    }
    for (const opaque of reconciledOpaque) {
      firstStart = Math.min(firstStart, opaque.start);
      lastEnd = Math.max(lastEnd, opaque.end);
    }
    for (const relation of graph.relations ?? []) {
      if (!relation.span || relation.administrationTarget || relation.administrationSource) continue;
      firstStart = Math.min(firstStart, relation.span.start);
      lastEnd = Math.max(lastEnd, relation.span.end);
    }
    // Only internal connectors extend these complete authored action fragments.
    // External administration relations remain in the graph; selected cadence
    // and PRN already have their own administration wording.
    let represented = scheduleSpans;
    if (clause.prn?.enabled) for (const evidence of clause.prn.evidence ?? []) {
      for (const span of evidence.spans) {
        if (span.end <= span.start || span.text !== input.slice(span.start, span.end)) continue;
        if (represented === scheduleSpans) represented = scheduleSpans?.slice() ?? [];
        represented!.push(span);
      }
    }
    const exactProcedureText = represented?.length
      ? selectedProcedureText(input, { start: firstStart, end: lastEnd }, represented, selectedConnectors)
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
      clause.patientInstruction = uncoveredSourceRanges(patientRange, cadences)
        .map(part => input.slice(part.start, part.end).trim()).filter(Boolean).join("; ");
    }
  }
  // Index the actual selected head and Amount. Missing bindings stay unowned;
  // graph order, matching quantities and source wording cannot create them.
  const ownership: NonNullable<CanonicalInstructionGraph["primaryOwnership"]> = {};
  graph.primaryOwnership = ownership;
  if (selection.unresolvedFollowUpDose) ownership.unresolvedFollowUpDose = true;
  // The grammar selected an explicitly care-only whole constituent. Verify
  // exact source occurrence identities, not wording, counts or missing doses.
  const care = selection.coordinationValence?.instructionOnlyActions;
  if (care && care === selection.coordinationValence?.instructionActions)
    ownership.instructionOnly = true;
  const binding = selection.dose;
  const administration = binding?.administration ?? selectedPrimaryAction;
  const administrationOrigin = administration && selectedActionOrigin(administration);
  const doseOrigin = binding && selectedActionOrigin(binding.frame);
  for (let actionIndex = 0; actionIndex < graph.actions.length; actionIndex++) {
    const action = graph.actions[actionIndex];
    // Only the argument selected by this Action's PRN daughter owns
    // the indication. Other manners and the administered dose do not.
    for (let i = 0; i < action.args.length; i++) {
      const arg = action.args[i];
      if (arg.role !== AdviceArgumentRole.Manner || !ownsProcedureIndication(action, arg)) continue;
      const args = action.args.slice();
      args[i] = { ...arg, asNeeded: true };
      graph.actions[actionIndex] = { ...action, args };
      break;
    }
    const origin = selectedActionOrigin(action);
    if (origin === administrationOrigin) {
      ownership.administrationActionIndex = actionIndex;
      // Only a closed temporal coordination names the conjunction. Resolve
      // its operand on the selected Event and the projected primary itself.
      const timing = selection.coordinationValence?.temporal;
      if (timing?.independentCadence && timing.recurrenceRanges?.length === 1 &&
          timing.coordinationRanges?.length === 1 && !timing.clocks?.length && !timing.eventAnchors?.length &&
          selection.coordinationEvents?.length === 1) {
        const event = selection.coordinationEvents[0], range = timing.coordinationRanges[0];
        if (event.representation === "instruction" && event.owner && selectedActionOrigin(event.owner) === origin &&
            event.arguments?.length === 1 && event.arguments[0].role === AdviceArgumentRole.Activity) {
          const index = action.args.indexOf(event.arguments[0]);
          const marker = graph.connectorSpans?.find(span => span.coordination === "conjunction" &&
            span.start === range.start && span.end === range.end && !span.actionEndpoints && !span.opaqueEndpoints);
          if (index >= 0 && marker) marker.cadenceActivityArgumentIndex = index;
        }
      }
    }
    if (binding && origin === doseOrigin) {
      const argumentIndex = action.args.indexOf(binding.argument);
      if (argumentIndex >= 0) ownership.dose = { actionIndex, argumentIndex,
        ...(binding.preparation ? { preparation: binding.preparation } : {}) };
      // Refinement removes the Event from WHEN but retains its lexical
      // anchor. Carry the selected occurrence, not a guess from the hour,
      // through detached graphs. Both daughters must name this same dose.
      const timing = selection.coordinationValence?.temporal, schedule = clause.schedule;
      const anchor = timing?.eventAnchors?.length === 1 ? timing.eventAnchors[0] : undefined;
      const clock = selection.clocks?.length === 1 ? selection.clocks[0] : undefined;
      if (ownership.dose && anchor?.administration && !anchor.relation && !anchor.onset &&
          anchor.administration.head.start === action.span.start && anchor.administration.head.end === action.span.end &&
          DOSE_TARGET_DAYPART_CLOCK_RANGES.has(anchor.event) && !schedule?.when?.length &&
          schedule?.period === 1 && schedule.periodUnit === FhirPeriodUnit.Day &&
          clock?.selectedScope === "administration" && clock.owner && selectedActionOrigin(clock.owner) === origin &&
          clock.values.length === 1 && clock.arguments?.length === 1 && schedule.timeOfDay?.length === 1 &&
          clock.values[0] === schedule.timeOfDay[0] && action.args.some(arg => arg.span &&
            arg.span.start >= clock.sourceRange.start && arg.span.end <= clock.sourceRange.end &&
            sameAdviceArgumentMeaning(arg, clock.arguments![0]))) {
        const span = anchor.phraseRange ?? anchor.sourceRange;
        const index = action.args.findIndex(arg => arg.role === AdviceArgumentRole.Time && arg.authoredPhrase &&
          arg.normalized === anchor.event && !arg.relation && arg.span?.start === span.start && arg.span.end === span.end);
        if (index >= 0) ownership.dose.clockDaypartArgumentIndex = index;
      }
    }
  }
  return graph;
}


/** Explicit action precedence shared by technique selection and realization.
 * After reverses the relation endpoints; unrelated actions keep source order. */
function instructionGraphTemporalOrder(graph: CanonicalInstructionGraph, primary?: CanonicalSigClause) {
  let edges: Map<number, number[]> | undefined;
  let primaryOrders: Map<number, number> | undefined;
  let primaryRelations: Set<CanonicalInstructionRelation> | undefined;
  let primaryHasAction: boolean | undefined;
  let differsFromSource = false;
  // A dose guard, PRN, or local conditional needs its own emission slot
  // beside the reference before these nodes can move as one phrase.
  const unqualified = primary && !primary.prn?.enabled && !primary.clinicalAdjuncts?.condition &&
    !graph.relations?.some(link => link.condition);
  for (const relation of graph.relations ?? []) {
    if (relation.kind !== AdviceRelation.After && relation.kind !== AdviceRelation.Before &&
        relation.kind !== AdviceRelation.Then) continue;
    if (relation.fromActionIndex === undefined) {
      const primary = graph.primaryAdministrationSpan;
      const action = graph.actions[relation.toActionIndex];
      if (!primary || !action || !relation.administrationTarget && !relation.administrationSource) continue;
      primaryHasAction ??= graph.actions.some(candidate =>
        candidate.span.start < primary.end && primary.start < candidate.span.end);
      if (primaryHasAction) continue;
      const direction = relation.kind === AdviceRelation.After ? 1 : -1;
      (primaryOrders ??= new Map()).set(relation.toActionIndex, relation.administrationSource ? -direction : direction);
      (primaryRelations ??= new Set()).add(relation);
      continue;
    }
    // A measured reference of the primary is an argument, not a second
    // administration. Keep it beside its governor for relational wording.
    if (unqualified && relation.kind !== AdviceRelation.Then &&
        relation.fromActionIndex === graph.primaryOwnership?.administrationActionIndex &&
        graph.actions[relation.toActionIndex]?.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)) continue;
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

function argumentTextFallback(arg: AdviceArgument): string {
  // Repeated annotated copies of one finding can supply one authored label.
  // Keep each occurrence on the argument and never choose between alternatives.
  if (arg.role === AdviceArgumentRole.Condition && (arg.coding || arg.codings?.length) &&
      !arg.text.trim() && !arg.normalized?.trim()) {
    const entries = arg.codings;
    const first = arg.coding ?? entries?.[0], label = first?.display?.trim();
    if (!first || !label || !entries?.length) return label ?? "";
    for (let i = arg.coding ? 0 : 1; i < entries.length; i++) {
      const other = entries[i];
      if (!codingEquivalent(first, other) || first.version !== other.version || other.display?.trim() !== label)
        return "";
    }
    return label;
  }
  return (arg.role === AdviceArgumentRole.MealState ? arg.text || arg.normalized : arg.normalized || arg.text) || arg.coding?.display || "";
}

function inlineConditionHasWording(argument: AdviceArgument): boolean {
  return !!(argument.text.trim() ||
    argument.i18n && Object.keys(argument.i18n).some(key => argument.i18n![key]?.trim()) ||
    argumentTextFallback(argument) || codedInstructionConditionDefinition(argument) ||
    [argument.coding, ...(argument.codings ?? [])].some(coding =>
      coding?.i18n && Object.keys(coding.i18n).some(locale => conditionDisplayTranslation(argument, locale))));
}

/** An independent unknown trigger cannot erase other authored warning text.
 * A complete bare directive still uses the selected locale's action wording. */
function unresolvedConditionSource(frame: AdviceFrame, sourceLocale: string): string | undefined {
  if (frame.polarity !== AdvicePolarity.Negate || !frame.args.some(argument =>
      argument.role === AdviceArgumentRole.Condition && !inlineConditionHasWording(argument) &&
      relationHasGrammarFeature(argument.relation ?? frame.relation, "conditionScope")) ||
      !sourceTextCoversFrameMeaning(frame)) return undefined;
  const source = trimSemanticText(frame.sourceText);
  const definition = instructionActionDefinitionForRealization(frame);
  const heads = [frame.predicate.lemma, frame.predicate.display,
    localizedValue(frame.predicate.i18n, sourceLocale), definition?.display,
    ...(definition?.aliases ?? [])].filter((text): text is string => Boolean(text));
  return instructionDirectivePrefixCoversSource(source, heads, frame, sourceLocale) ? undefined : source;
}


/** An inline condition on a warning can have a usable label even when
 * the source contains only the action. Leave unrelated source wording
 * alone when the coding is unknown or there is no single display. */
function sourceCoversAction(frame: AdviceFrame, sourceLocale: string): boolean {
  return sourceTextCoversFrameMeaning(frame) &&
    // A nested formulation is independently editable on the wire. Its old
    // frame text is not an authenticated copy of the current component.
    !frame.args.some(arg=>arg.role===AdviceArgumentRole.Amount && arg.components?.some(c=>c.role==="qualifier")) &&
    !frame.args.some(arg => hasRetainedClockOptions(arg) || arg.clockAlternatives?.length &&
      (!normalizedInstructionSurface(frame.sourceText).includes(normalizedInstructionSurface(arg.text)) ||
        !typedClockWordingCovered(arg.clockAlternatives, arg.text, sourceLocale))) &&
    !(frame.polarity === AdvicePolarity.Negate && frame.args.some(arg =>
      arg.role === AdviceArgumentRole.Condition && !arg.text.trim() && !arg.normalized?.trim() &&
      (argumentTextFallback(arg) || codedInstructionConditionDefinition(arg) ||
        relationHasGrammarFeature(arg.relation ?? frame.relation, "conditionScope"))));
}

export function translatedArgument(arg: AdviceArgument, locale: string, timeRelation = arg.relation): string {
  if(arg.role===AdviceArgumentRole.Route){
    // Original labels describe the original selection. A detached edit to the
    // actual coding must not be rendered as that former route.
    const current=arg.coding&&routeCodeFromCodings([arg.coding]);
    if(current && arg.normalized!==current)
      return localizedValue(routeAdjunctLabels(current,ROUTE_TEXT[current]),locale)??ROUTE_TEXT[current];
    if(arg.coding?.code && !current)return arg.coding.display??arg.coding.code;
    return localizedValue(arg.i18n,locale)??arg.text;
  }
  if (arg.role === AdviceArgumentRole.Time && (arg.occurrenceCap || arg.clockAlternatives?.length || hasRetainedClockOptions(arg)))
    return realizeTimeArgument({ locale, selectedTime: arg, timeRelation },
      !hasRetainedClockOptions(arg) && arg.clockAlternatives?.every(completeClockWindowWording)
        ? undefined : resolveCourseLanguage(locale)) ?? arg.text;
  if (arg.authoredPhrase) return arg.role === AdviceArgumentRole.Time && arg.normalized
    ? localizedValue(arg.i18n, locale) ?? arg.text : arg.text;
  // A comparator alone does not identify a numeric administration amount.
  // Keep the original source argument for review instead of displaying
  // a fabricated valueless "at most mg" quantity.
  if (arg.quantity) {
    if (arg.quantity.value !== undefined || arg.quantity.range?.low !== undefined ||
        arg.quantity.range?.high !== undefined) {
      const amount = translatedQuantity(arg.quantity, locale);
      if (arg.role === AdviceArgumentRole.Activity && arg.conceptId &&
          getQuantityDurationUnit(arg.quantity)) {
        const profile = localeRealizationProfile(locale);
        return translatedArgumentConcept(arg, locale) + profile.quantitySeparator +
          (profile.durationPrefix ? profile.durationPrefix + profile.quantitySeparator : "") + amount;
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
      if (nominal && !repeatsUnit && (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material))
        return renderLocaleTemplate(localeRealizationProfile(locale).measuredSubstanceTemplate,
          { amount, substance: translatedArgumentConcept(arg, locale) });
      return entity && nominal && !repeatsUnit
        ? joinLocalizedTokens(locale, [amount, translatedArgumentConcept(arg, locale)])
        : amount;
    }
    return arg.text || arg.normalized || "";
  }
  // A selected coded nominal owns its meaning even when the original spelling
  // resembles a quantity. Only genuinely unclassified wording may use this display fallback.
  const looseQuantity = !arg.conceptId && !arg.coding && !arg.codings?.length && (arg.text ?? arg.normalized ?? "").trim().match(/^([0-9]+(?:\.[0-9]+)?)\s+(.+)$/u);
  if (looseQuantity) {
    const unit = normalizeUnit(looseQuantity[2]);
    if (unit) return translatedQuantity({ value: Number(looseQuantity[1]), unit }, locale);
  }
  if (arg.role === AdviceArgumentRole.Time && arg.normalized) {
    // The selected nominal owns its wording; a broad event code supplies
    // only the fallback when that occurrence has no requested translation.
    const supplied = localizedValue(arg.i18n, locale);
    if (!supplied && !arg.span && !arg.conceptId && !arg.coding && !arg.codings?.length &&
        arg.text && arg.text !== arg.normalized) {
      // Registered aliases may localize the same whole label, but a broad
      // normalized legacy value cannot discard the caller's qualification.
      const event = resolveMedicationInstructionConcept(arg.normalized)?.eventTiming;
      if (event !== undefined && resolveMedicationInstructionConcept(arg.text)?.eventTiming !== event)
        return arg.text;
    }
    const localized = supplied ?? localizedTimeArgument(arg.normalized, locale);
    if (localized) return qualifiedConditionTime(arg, inferMedicationLocale(arg.text) ?? "en", locale)?.anchor ?? localized;
  }
  const direct = localizedValue(arg.i18n, locale);
  if (direct) return direct;
  if (arg.role === AdviceArgumentRole.Site ||
      arg.role === AdviceArgumentRole.Destination && arg.coding &&
      codingSystemWithSnomedDefault(arg.coding) === SNOMED_SYSTEM && getBodySiteText(arg.coding)) {
    // The provider must see the complete authored anatomy, including a finer
    // spatial target that a retained normalized label or code may not express.
    const translated = getInstructionActionLocaleAdapter(locale).bodySiteTranslation?.(
      arg.text || arg.normalized || "",
      codingSystemWithSnomedDefault(arg.coding) === SNOMED_SYSTEM ? arg.coding?.code : undefined);
    if (translated) return translated;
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
  return argumentTextFallback(arg);
}

export function translatedArgumentConcept(arg: AdviceArgument, locale: string): string {
  return localizedValue(arg.i18n, locale) ?? argumentTextFallback(arg);
}

/** Ask the selected provider whether this nominal complement is completely
 * represented. Source eligibility and grammatical force stay with the caller. */
function prefersAuthoredAction(frame: AdviceFrame, locale: string, method?: CanonicalSigClause["method"]): boolean {
  // Test the same compound wording that will consume the Object below.
  return getInstructionActionLocaleAdapter(locale).prefersAuthoredAction?.(frame, locale, method?._text
    ? (arg, target) => translatedProductMethod(frame, arg, method, target) ?? translatedArgument(arg, target)
    : translatedArgument) ?? false;
}

/** The actual source-return branch and its display coverage share one licence.
 * Scoped prohibition or modality is always composed from the current frame. */
function usesAuthoredActionSource(frame: AdviceFrame, locale: string, method?: CanonicalSigClause["method"]): boolean {
  return Boolean(frame.sourceText && !frame.modality &&
    frame.polarity !== AdvicePolarity.Negate && frame.polaritySource !== "shared" &&
    prefersAuthoredAction(frame, locale, method));
}

function actionLabel(
  frame: AdviceFrame, locale: string, definition: ActionDefinition | undefined, roundtripSafe = false
): string {
  const selectedLabel = localizedValue(frame.predicate.i18n, locale);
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
  selectedTime?: AdviceArgument;
  presentation?: "adjunct" | "dose";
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
  let target = translatedArgument(arg, c.locale);
  if (!target) return undefined;
  // Keep the source number and determiner only when the label is
  // the bare anatomical concept. A more specific translation wins.
  if (arg.role === AdviceArgumentRole.Site && relation === AdviceRelation.With &&
      c.frame.force === AdviceForce.Warning && arg.text && target !== arg.text &&
      target === localizedValue(arg.i18n, c.locale) &&
      withoutBodySiteNominalArticles(target) === arg.normalized &&
      // The Site constructor already retained the source spelling in
      // its detected language. Do not replace an actual translation
      // with that spelling or probe the detector again during display.
      !Object.keys(arg.i18n ?? {}).some(language => arg.i18n?.[language] === arg.text)) target = arg.text;
  const relationContext = c.presentation === "adjunct" && arg.role !== AdviceArgumentRole.MealState
    ? undefined : "complement";
  const localized = localizeAdviceRelation(relation, c.locale, relationContext) ?? relation;
  return c.presentation === "adjunct" ? [localized, target].join(" ")
    : joinLocalizedTokens(c.locale, [localized, target]);
}

/** A selected event row owns the complete governor plus nominal phrase.
 * Reuse that wording only for its exact untranslated Activity daughter; the
 * nominal itself keeps its original span and typed relation. */
function selectedActivitySourcePhrase(
  frame: AdviceFrame, argument: AdviceArgument, rendered: string | undefined,
  locale: string, clause?: CanonicalSigClause
): string | undefined {
  if (!clause || !rendered || rendered !== argument.text ||
      argument.role !== AdviceArgumentRole.Activity || argument.quantity ||
      argument.relationAlternatives?.length || localizedValue(argument.i18n, locale) !== undefined ||
      argument.relation !== AdviceRelation.Before && argument.relation !== AdviceRelation.After ||
      frame.polarity === AdvicePolarity.Negate) return undefined;
  for (const instruction of clause.additionalInstructions ?? []) {
    if (instruction.attachment !== "administration" || instruction.frames?.length !== 1) continue;
    const selected = instruction.frames[0];
    const sameOccurrence = selectedActionOrigin(selected) === selectedActionOrigin(frame) ||
      selected.authoredOccurrenceId !== undefined &&
        selected.authoredOccurrenceId === frame.authoredOccurrenceId;
    if (!sameOccurrence || selected.args.length !== 1 ||
        !sameAdviceArgumentMeaning(selected.args[0], argument) ||
        !selectedAdviceFrameMatchesGraph(selected, frame)) continue;
    return localizedValue(instruction.i18n, locale) ?? instruction.text;
  }
  return undefined;
}

const DEFAULT_ACTION_REALIZER = (
  c: ActionRealizationContext, selected = defaultActionArguments(c.frame), clause?: CanonicalSigClause
): string => {
  const { objectArg, relationTargetArg, amountArg } = selected;
  // A direct Container can be the only object, or precede a separately
  // governed recipient. Keep the recipient's own relation and wording.
  const target = c.container && c.frame.args.find(arg => arg.role === AdviceArgumentRole.Container);
  const container = target && !target.relation ? c.container : undefined;
  const recipient = container && objectArg?.relation && relationHasSemanticClass(objectArg.relation, "locative") &&
    (objectArg.role === AdviceArgumentRole.Object || objectArg.role === AdviceArgumentRole.Theme)
    ? objectArg.relation : undefined;
  const object = container && (!objectArg || recipient) ? container
    : !objectArg ? undefined : objectArg.role === AdviceArgumentRole.Site ? c.site
    : objectArg.role === AdviceArgumentRole.Substance ? c.substance
    : objectArg.role === AdviceArgumentRole.Material ? c.material : c.theme;
  const amount = c.amount;
  const profile = c.presentation === "adjunct"
    ? { ...localeRealizationProfile(c.locale), tokenSeparator: " " }
    : localeRealizationProfile(c.locale);
  const appendLocale = (base: string, value: string | undefined): string =>
    value ? `${base}${base ? profile.tokenSeparator : ""}${value}` : base;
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

  const selectedActivityRelation = c.selectedActivity?.relation ??
    (selected.frameRelationOwner && selected.frameRelationOwner !== c.selectedActivity ? undefined : c.frame.relation);
  const activityRelation = c.activity &&
    (relationHasGrammarFeature(selectedActivityRelation, "activityFallback") ||
      relationHasSemanticClass(selectedActivityRelation, "accompaniment"))
    ? localizeAdviceRelation(selectedActivityRelation, c.locale) ?? selectedActivityRelation
    : undefined;
  const durationArgument = c.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration);
  const activityOffset = c.activity && c.selectedActivity && c.duration &&
    durationIsActivityOffset(durationArgument, selectedActivityRelation) ? c.duration : undefined;
  const selectedActivityPhrase = !activityOffset && c.selectedActivity
    ? selectedActivitySourcePhrase(c.frame, c.selectedActivity, c.activity, c.locale, clause) : undefined;
  const activityPhrase = selectedActivityPhrase ?? (c.activity && (activityRelation || !selectedActivityRelation)
    ? joinLocalizedTokens(c.locale, [activityOffset, activityRelation, c.activity])
    : undefined);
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
  // A coded Route qualifies the administration. Keep its Amount and
  // cadence together and leave a direct product in the nominal slot.
  const route = amount && object && !container && objectArg?.role === AdviceArgumentRole.Object &&
    !objectArg.relation && objectArg.coding && c.definition?.verbRouteHint &&
    routeCodeFromCodings([objectArg.coding]) === c.definition.verbRouteHint;
  let text = route ? c.label : appendLocale(c.label, object);
  if (recipient && c.theme)
    text = appendLocale(text, joinLocalizedTokens(c.locale, [localizeAdviceRelation(recipient, c.locale) ?? recipient, c.theme]));
  text = appendQuantity(text, amount);
  if (!mannerFollowsTime) text = appendLocale(text, c.manner);

  if (locativeRelation && c.site) {
    // Rebuild only when the selected object is the site itself. A separate
    // medication Theme/Object keeps its quantity and name before the site.
    if (objectArg?.role === AdviceArgumentRole.Site) {
      text = appendQuantity(c.label, amount);
      if (!mannerFollowsTime) text = appendLocale(text, c.manner);
    }
    text = appendLocale(text, joinLocalizedTokens(c.locale, [locativeRelation, c.site]));
  }

  if (!selectedActivityRelation) text = appendLocale(text, activityPhrase);
  // A named Event can refine the lexical Activity into a Time. Its
  // governor still owns the same measured offset, exactly once.
  const timeOffset = !c.activity && c.time && c.selectedTime && !c.selectedTime.quantity &&
    durationIsActivityOffset(durationArgument, c.selectedTime.relation);
  if (timeOffset) text = appendQuantity(text, c.duration);
  else if (!activityOffset) text = appendDuration(text, c.duration);
  const realizedTime = realizeTimeArgument(c);
  text = c.selectedTime?.quantity && isAuthoredMeasuredTime(c.selectedTime)
    ? appendQuantity(text, realizedTime) : appendLocale(text, realizedTime);
  if (route) text = appendLocale(text, object);
  if (mannerFollowsTime) text = appendQuantity(text, c.manner);
  text = appendLocale(text, defaultActionAccompaniment(c, relationTargetArg));
  if (selected.additionalAccompaniments) for (const arg of selected.additionalAccompaniments)
    text = appendLocale(text, defaultActionAccompaniment(c, arg));
  if (selectedActivityRelation) text = activityOffset
    ? appendQuantity(text, activityPhrase) : appendLocale(text, activityPhrase);
  text = appendLocale(text, resultPhrase);
  return text;
};

/** Reuse the generic stock renderer for an unmarked accompaniment.
 * This exact argument set never delegates a Site, Activity or Time to a
 * registered provider. A distinct supplied wording remains authoritative. */
export function defaultAccompanimentWording(frame: AdviceFrame, locale: string): string | undefined {
  if (frame.modality || frame.polarity === AdvicePolarity.Negate || frame.polaritySource === "shared")
    return undefined;
  const selected = defaultActionArguments(frame);
  const { relationTargetArg: noun, amountArg } = selected;
  if (!noun || noun.authoredPhrase || noun.relationAlternatives?.length || noun.components?.length ||
      noun.role !== AdviceArgumentRole.Object && noun.role !== AdviceArgumentRole.Substance ||
      !relationHasSemanticClass(noun.relation, "accompaniment") ||
      frame.args.length !== (amountArg ? 2 : 1) || amountArg && !amountArg.quantity)
    return undefined;
  const definition = instructionActionDefinitionForRealization(frame);
  if (!definition || (frame.predicate.realizer ?? definition.realizer ?? "default") !== "default")
    return undefined;
  return DEFAULT_ACTION_REALIZER({
    frame, locale, definition, label: actionLabel(frame, locale, definition),
    amount: amountArg?.quantity && translatedQuantity(amountArg.quantity, locale),
    translateArgumentConcept: argument => translatedArgumentConcept(argument, locale),
    translateQuantity: quantity => translatedQuantity(quantity, locale)
  }, selected);
}

const RESULT_REALIZER: ActionRealizer = (c) => {
  const profile = localeRealizationProfile(c.locale);
  const head = c.amount ? c.label + profile.quantitySeparator + c.amount : c.label;
  const realizedSite = c.site ? c.frame.args.find(argument => argument.role === AdviceArgumentRole.Site) : undefined;
  // Direct Sites have no locative. The Result governor belongs to its own daughter.
  const direct = realizedSite && c.frame.args[0] === realizedSite && !realizedSite.relation &&
    !relationHasSemanticClass(c.frame.relation, "locative");
  // A bound medication is the direct object. The locative belongs to
  // its Site alone, even when the predicate also licenses a Result.
  const object = c.frame.args[0];
  const directObject = c.theme && object?.role === AdviceArgumentRole.Object &&
    !object.relation && !object.quantity && realizedSite?.relation &&
    relationHasSemanticClass(realizedSite.relation, "locative") &&
    !c.frame.args.some(argument => argument.role === AdviceArgumentRole.Theme) ? object : undefined;
  let text = joinLocalizedTokens(c.locale, [
    head, directObject ? c.theme : undefined, direct ? c.site : undefined, c.manner
  ]);
  if (c.site && directObject) {
    text = joinLocalizedTokens(c.locale, [text, instructionSiteRelation(c, realizedSite), c.site]);
  } else if (c.site && !direct) {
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
  for (const argument of c.frame.args) if (argument !== realizedSite && argument !== directObject)
    text = joinLocalizedTokens(c.locale, [text, defaultActionAccompaniment(c, argument)]);
  // A temporal Activity can own the frame's relation and stay on this
  // head instead of being projected as a separate temporal adjunct.
  const relation = c.selectedActivity?.relation;
  if (c.activity && relation && relationHasSemanticClass(relation, "temporal"))
    text = joinLocalizedTokens(c.locale, [text, localizeAdviceRelation(relation, c.locale) ?? relation, c.activity]);
  return joinLocalizedTokens(c.locale, [text, realizeTimeArgument(c)]);
};

const AMOUNT_MATERIAL_DESTINATION_REALIZER: ActionRealizer = (c) => {
  const profile = localeRealizationProfile(c.locale);
  let targetArgument: AdviceArgument | undefined;
  let materialArgument: AdviceArgument | undefined, nextMaterialArgument: AdviceArgument | undefined;
  let unmarkedMaterial: AdviceArgument | undefined, unmarkedSubstance: AdviceArgument | undefined;
  for (const arg of c.frame.args) {
    if (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration) continue;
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
  if (!targetArgument && c.frame.relation) {
    targetArgument = unmarkedSubstance;
    if (targetArgument === materialArgument) materialArgument = nextMaterialArgument;
  }
  const relationTarget = targetArgument ? translatedArgument(targetArgument, c.locale) : undefined;
  const relation = relationTarget && c.frame.relation
    ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation
    : undefined;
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
    if (text) destinations.push(joinLocalizedTokens(c.locale, [
      localizeAdviceRelation(relation, c.locale) ?? relation, text
    ]));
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
  if (c.duration) {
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
    (left.normalized ?? left.conceptId ?? left.text) === (right.normalized ?? right.conceptId ?? right.text) &&
    sameArgumentQuantity(left, right);
}

export interface ActionRealizationCoverage {
  singleScheduledEvent: boolean;
  /** Activity-only coverage does not request the provider's Time output flag. */
  trackTime?: boolean;
  /** Exact canonical Activities emitted by a registered primary formatter. */
  activityTimings?: NonNullable<CanonicalSigClause["schedule"]>["activityTiming"];
  /** Present only when the dose owner's emitted clocks are requested. */
  scheduledClocks?: string[];
}

function recordRenderedClock(
  coverage: ActionRealizationCoverage, frame: AdviceFrame, arg: AdviceArgument, clause: CanonicalSigClause
): void {
  if (!coverage.scheduledClocks) return;
  const clock = scheduledClockForTimeArgument(frame, arg, clause);
  if (clock !== undefined && coverage.scheduledClocks.indexOf(clock) < 0) coverage.scheduledClocks.push(clock);
}

/** A new procedural target after a different anatomical target takes
 * its full site noun. An implicit sequence does not establish this link. */
function followsDistinctSite(graph: CanonicalInstructionGraph, frame: AdviceFrame, site: AdviceArgument): boolean {
  const index = frame.sequenceIndex;
  if (index === undefined || !site.coding?.code || site.relation || !graph.actions[index] ||
      !selectedAdviceFrameMatchesGraph(frame, graph.actions[index])) return false;
  return Boolean(graph.relations?.some(link => link.kind === AdviceRelation.Then && !link.implicit &&
    link.toActionIndex === index && link.fromActionIndex !== undefined &&
    graph.actions[link.fromActionIndex]?.args.some(prior => prior.role === AdviceArgumentRole.Site &&
      prior.coding?.system === SNOMED_SYSTEM && prior.coding.code && prior.coding.code !== site.coding!.code)));
}

/** An authored Then joins the actual selected endpoints. The primary
 * administration can represent its Action without keeping a graph node. */
export function hasAuthoredActionSequence(
  graph: CanonicalInstructionGraph, first?: number, second?: number | "administration",
  boundary?: TextRange
): boolean {
  return Boolean(graph.relations?.some(relation => {
    if (relation.kind !== AdviceRelation.Then || relation.implicit || relation.administrationSource) return false;
    const from = second === "administration" ? relation.toActionIndex : relation.fromActionIndex;
    if (from === undefined || !graph.actions[from] || first !== undefined && first !== from ||
        !graph.actions[relation.toActionIndex]) return false;
    if (second === "administration" ? !relation.administrationTarget || relation.fromActionIndex !== undefined
      : relation.administrationTarget || second !== undefined && relation.toActionIndex !== second) return false;
    return !boundary || !relation.condition && relation.span && boundary.start <= relation.span.start &&
      relation.span.end <= boundary.end && graphBlank(graph,boundary.start, relation.span.start) &&
      graphBlank(graph,relation.span.end, boundary.end);
  }));
}

/** A linked procedure can replace exact source replay only when its
 * rendered heads are registered. A prepared dose transferred to a distinct
 * administration still needs the original measured construction. */
export function canRoundtripAuthoredActionSequence(
  graph: CanonicalInstructionGraph, locale: string, options?: ParseOptions
): boolean {
  const primary = graph.primaryOwnership, dose = primary?.dose;
  if (dose?.preparation && primary?.administrationActionIndex !== undefined &&
      primary.administrationActionIndex !== dose.actionIndex) return false;
  if (!hasAuthoredActionSequence(graph)) return false;
  for (const frame of graph.actions) {
    const label = actionLabel(frame, locale, instructionActionDefinitionForRealization(frame), true);
    if (resolveMedicationInstructionAction(label, options)?.code !== frame.predicate.lemma) return false;
  }
  return true;
}

function realizeAction(
  frame: AdviceFrame, locale: string, roundtripSafe = false,
  coverage?: ActionRealizationCoverage, clause?: CanonicalSigClause, useAdviceWording = true,
  trailingPreparations?: string[], presentation?: "adjunct" | "dose", graph?: CanonicalInstructionGraph,
  stopPhrases?: string[]
): string {
  if (presentation === "adjunct" && frame.args.length && frame.args.every(argument => argument.authoredPhrase))
    return frame.args.map(argument => argument.text).join(" ");
  // An opaque nominal can keep its authored action, but a short action
  // surface cannot stand in for an independently supplied argument.
  // When a wire view cannot replay source text, the same provider
  // may prefer an opaque product with its verb in the source language.
  // Compose from the selected predicate and its single Object only.
  if (!frame.sourceText && !frame.modality && frame.polarity !== AdvicePolarity.Negate &&
      frame.polaritySource !== "shared" && clause?.method && !clause.dose && frame.args.length === 1 &&
      frame.args[0].role === AdviceArgumentRole.Object && !frame.args[0].relation &&
      !frame.args[0].quantity && !hasRegisteredAdviceWording(locale) &&
      !hasRegisteredInstructionActionWording(locale, false) &&
      prefersAuthoredAction(frame, locale, clause.method))
    locale = inferMedicationLocale(frame.args[0].text);
  let adjunctLocale = locale;
  const retainedObject = frame.predicate.semanticClass === "repeat" && !hasRegisteredAdviceWording(locale)
    ? timedRepeatObject(frame, locale) : undefined;
  if (usesAuthoredActionSource(frame, locale, clause?.method) &&
      !(retainedObject && localizedValue(frame.predicate.i18n, locale))) {
    if (sourceCoversAction(frame, graph?.sourceLocale ?? locale)) return trimSemanticText(frame.sourceText);
    // Keep the token boundary of the retained nominal when adjoining
    // a separate Time, including a supplied translation of that Time.
    adjunctLocale = graph?.sourceLocale ?? locale;
    // When the entire frame is untranslated, compose it in the declared
    // source locale. A supplied target label still belongs to its argument.
    if (graph?.sourceLocale && !localizedValue(frame.predicate.i18n, locale) &&
        !frame.args.some(arg => localizedValue(arg.i18n, locale) ||
          hasRetainedClockOptions(arg) || arg.clockAlternatives?.length)) locale = graph.sourceLocale;
  }
  const registeredWording = useAdviceWording && hasRegisteredAdviceWording(locale);
  const advice = useAdviceWording ? getAdviceLocaleAdapter(locale) : getDefaultAdviceLocaleAdapter(locale);
  const customSite = registeredWording && hasRegisteredAdviceWording(locale, "siteArgument");
  const argumentText = (arg: AdviceArgument, relation = arg.relation): string => {
    const text = translatedArgument(arg, locale, relation);
    if(frame.polarity===AdvicePolarity.Negate && arg.role===AdviceArgumentRole.Amount && arg.components){
      const coding=presentationStrengthCoding(arg.quantity?.unit),connector=presentationStrengthConnector(locale);
      const qualifier=coding&&arg.components.find(c=>c.role==="qualifier"&&c.coding?.system===coding.system&&c.coding.code===coding.code);
      if(qualifier?.text&&connector)return [text,connector,qualifier.text].join(" ");
    }
    return customSite && arg.role === AdviceArgumentRole.Site ? advice.siteArgument(text) : text;
  };
  // An administration row can project just an Activity of a fuller selected
  // action. A registered renderer still owns that complete action. This
  // supplementary row owns only the selected relation and Activity.
  const adjunct = presentation === "adjunct" && frame.args.length === 1 ? frame.args[0] : undefined;
  if (adjunct?.role === AdviceArgumentRole.Activity && adjunct.span && !adjunct.quantity &&
      !adjunct.relationAlternatives?.length &&
      (adjunct.relation === AdviceRelation.Before || adjunct.relation === AdviceRelation.After) &&
      frame.authoredOccurrenceId !== undefined && !frame.modality && frame.polarity !== AdvicePolarity.Negate &&
      graph?.actions.some(action => action.authoredOccurrenceId === frame.authoredOccurrenceId &&
        action.args.length > 1 && selectedAdviceFrameMatchesGraph(frame, action))) {
    return joinLocalizedTokens(locale, [
      localizeAdviceRelation(adjunct.relation, locale) ?? adjunct.relation, argumentText(adjunct)
    ]);
  }
  const definition = instructionActionDefinitionForRealization(frame);
  const realizerKey = frame.predicate.realizer ?? definition?.realizer ?? "default";
  // A signed prescription's selected treatment purpose belongs to its
  // original Action but is not a temporal adjunct or a direct Object.
  const signedPurpose = frame.polarity === AdvicePolarity.Negate
    ? frame.args.find(isSelectedTreatmentPurpose)
    : undefined;
  const relationChoices = frame.args.filter(argument => argument.relationAlternatives?.length);
  const argumentFrame = relationChoices.length || signedPurpose
    ? { ...frame, args: frame.args.filter(argument => argument !== signedPurpose && !argument.relationAlternatives?.length) } : frame;
  const defaultArguments = realizerKey === "default" || realizerKey === "relation-duration"
    ? defaultActionArguments(argumentFrame) : undefined;
  const firstArguments: Partial<Record<AdviceArgumentRole, AdviceArgument>> = {};
  let temporalAdjuncts: AdviceArgument[] | undefined;
  let retainedMeasuredSource: string | undefined;
  const independentTemporal = !frame.relation || !relationHasSemanticClass(frame.relation, "temporal");
  // A frame relation can govern its Time only when that registered relation
  // admits a temporal complement. Duration/purpose relations keep their owner.
  const inheritedTimeRelation = inheritedFrameTimeRelation(frame, defaultArguments);
  for (const arg of argumentFrame.args) {
    if (instructionArgumentNeedsAuthoredDirections(arg, locale) && arg.text)
      retainedMeasuredSource = retainedMeasuredSource ? retainedMeasuredSource + "; " + arg.text : arg.text;
    const firstTime = firstArguments[AdviceArgumentRole.Time];
    const additionalTime = arg.role === AdviceArgumentRole.Time && firstTime !== undefined;
    const additionalActivity = arg.role === AdviceArgumentRole.Activity && firstArguments[AdviceArgumentRole.Activity] !== undefined;
    // A configured Object can also be the complement of a temporal
    // governor. Keep it separate from the action's direct Object.
    if (realizerKey === "object-duration" && arg.role === AdviceArgumentRole.Object &&
        firstArguments[AdviceArgumentRole.Object] && relationHasSemanticClass(arg.relation, "temporal")) {
      (temporalAdjuncts ??= []).push(arg);
      continue;
    }
    if (arg.role === AdviceArgumentRole.Time) {
      let duplicate = firstTime !== undefined && sameTimeConstraint(firstTime, arg, inheritedTimeRelation);
      if (!duplicate) for (const prior of temporalAdjuncts ?? [])
        if (sameTimeConstraint(prior, arg, inheritedTimeRelation)) { duplicate = true; break; }
      if (duplicate) continue;
      if (!additionalTime && arg.quantity && isAuthoredMeasuredTime(arg)) {
        firstArguments[AdviceArgumentRole.Time] = arg;
        continue;
      }
    }
    // A local elapsed duration and a separate course bound both belong
    // to this action. Keep the latter's own relation after the action
    // renderer has consumed the first duration.
    if (arg.role === AdviceArgumentRole.Duration) {
      const first = firstArguments[AdviceArgumentRole.Duration];
      if (first?.span && arg.span && first.span.end <= arg.span.start && arg.span.end <= frame.span.end &&
          arg.quantity && getQuantityDurationUnit(arg.quantity) && !arg.authoredPhrase &&
          relationHasGrammarFeature(arg.relation, "includeDuration") && !registeredWording &&
          !hasRegisteredInstructionActionWording(locale, frame.polarity === AdvicePolarity.Negate)) {
        (temporalAdjuncts ??= []).push(arg);
        continue;
      }
    }
    // A temporal Result is an adjunct even when its governor also owns the
    // frame. Physical formation Results remain with their selected valence.
    const temporalResult = arg.role === AdviceArgumentRole.Result &&
      relationHasSemanticClass(arg.relation, "temporal");
    // A separately selected recurrence cannot inherit the Event's governor.
    const temporalRelation = arg.relation ?? (additionalTime && !isCadenceArgument(arg) ? inheritedTimeRelation : undefined);
    const additionalPointTime = additionalTime && !temporalRelation;
    // Stock material and device renderers own participants and the duration
    // renderer its recipient and elapsed duration. A separately selected
    // temporal Activity remains an adjunct even when its relation also
    // supplies the frame summary. A custom renderer keeps its own selection.
    const activityAdjunct = arg.role === AdviceArgumentRole.Activity &&
      (realizerKey === "object-duration" ||
       (realizerKey === "mix-substance" || realizerKey === "duration" || realizerKey === "prime") &&
        !hasRegisteredInstructionActionWording(locale, frame.polarity === AdvicePolarity.Negate));
    if (additionalPointTime || (independentTemporal || additionalTime || additionalActivity || activityAdjunct || temporalResult || (arg.role === AdviceArgumentRole.Result || arg.role === AdviceArgumentRole.Time ||
        arg.role === AdviceArgumentRole.Activity) && arg.relation !== frame.relation) &&
        temporalRelation &&
        (arg.role === AdviceArgumentRole.Activity || arg.role === AdviceArgumentRole.Time ||
          arg.role === AdviceArgumentRole.Result) &&
        (relationHasSemanticClass(temporalRelation, "temporal") ||
          arg.role === AdviceArgumentRole.Time &&
          (additionalTime || arg.relation !== undefined && arg.relation !== frame.relation) &&
          relationHasGrammarFeature(temporalRelation, "timeComplement"))) {
      (temporalAdjuncts ??= []).push(arg.relation || !temporalRelation ? arg : { ...arg, relation: temporalRelation });
    } else firstArguments[arg.role] ??= arg;
  }
  // Parallel Times form one rendering group only when the selected graph
  // retains a conjunction between every pair of actual argument daughters.
  // When the selected offset and its event belong to a separate adjunct,
  // render that one constituent. Rendering its duration as an independent
  // wait would turn "30 minutes after dialysis" into "after 30 minutes after dialysis".
  const measured=firstArguments[AdviceArgumentRole.Duration];
  const displacedActivity=measured?.activityOffset && measured.quantity && !registeredWording &&
    !firstArguments[AdviceArgumentRole.Activity] && temporalAdjuncts?.find(a=>
      a.role===AdviceArgumentRole.Activity && durationIsActivityOffset(measured,a.relation));
  if(displacedActivity)delete firstArguments[AdviceArgumentRole.Duration];
  const headTime = firstArguments[AdviceArgumentRole.Time];
  const timeRelation = headTime?.relation ?? inheritedTimeRelation;
  const selectedGraph = graph ?? clause?.instructionGraph;
  if (realizerKey === "default" && headTime && temporalAdjuncts?.length && selectedGraph &&
      temporalAdjuncts.every((argument, index) => {
        const prior = index ? temporalAdjuncts![index - 1] : headTime;
        return argument.role === AdviceArgumentRole.Time &&
          (argument.relation ?? inheritedTimeRelation) === timeRelation && prior.span && argument.span &&
          selectedCoordinationBetween(selectedGraph, prior.span.end, argument.span.start) === "conjunction";
      })) {
    temporalAdjuncts.unshift(headTime.relation || !timeRelation ? headTime : { ...headTime, relation: timeRelation });
    delete firstArguments[AdviceArgumentRole.Time];
  }
  const first = (role: AdviceArgumentRole): string | undefined => {
    const arg = firstArguments[role];
    return arg ? argumentText(arg) : undefined;
  };
  const product = clause?.method && defaultArguments?.objectArg &&
    translatedProductMethod(frame, defaultArguments.objectArg, clause.method, locale);
  // Generating an instruction from an actually selected graph is semantic
  // realization even when the presentation is normalized. A provider's
  // parser-safe label must not depend on having a coordination edge.
  // actionLabel preserves an explicitly selected distinct custom translation.
  const label = product ?? actionLabel(frame, locale, definition, roundtripSafe || !!selectedGraph);
  let amount = first(AdviceArgumentRole.Amount);
  const amountArgument = firstArguments[AdviceArgumentRole.Amount];
  // A dose-defining procedure can use the measured companion as its dose.
  // Its shared source extent and quantity prove one nominal, rendered intact
  // by the accompaniment owner rather than repeated before the duration.
  if (amount && (realizerKey === "amount-duration" || realizerKey === "site-relation") && amountArgument &&
      amountSharesMeasuredAccompaniment(frame, amountArgument)) amount = undefined;
  const objectArg = defaultArguments?.objectArg;
  let objectText = objectArg && !product ? argumentText(objectArg) : undefined;
  // Even an unmeasured nominal may have a complete registered unit label.
  // Preserve source spelling only for the normalized fallback itself.
  if (retainedObject && objectArg === retainedObject && objectText === retainedObject.normalized)
    objectText = retainedObject.text;
  if (objectArg) {
    const amountArg = defaultArguments?.amountArg ?? firstArguments[AdviceArgumentRole.Amount];
    const objectSource = normalizedInstructionSurface(objectArg.text);
    const amountSource = normalizedInstructionSurface(amountArg?.text ?? "");
    // Without both spans, only a leading Amount can name the dose of this
    // nominal. The same quantity later in a concentration is independent.
    const containsAmount = objectSource && amountSource &&
      (objectArg.span && amountArg?.span
        ? objectArg.span.start <= amountArg.span.start && amountArg.span.end <= objectArg.span.end &&
          (" " + objectSource + " ").includes(" " + amountSource + " ")
        : (objectSource + " ").startsWith(amountSource + " "));
    if (objectText && amountArg && argumentContainsAmountOccurrence(objectArg, amountArg)) amount = undefined;
    else if (containsAmount) {
      // Source overlap identifies one nominal; only its actual realization can
      // prove that the typed amount is already visible to the reader.
      const objectDisplay = normalizedInstructionSurface(objectText ?? "");
      const amountDisplay = normalizedInstructionSurface(amount ?? "");
      // A supplied nominal may still display the current scalar and unit
      // verbatim even when the requested locale translates a bare Amount.
      const quantity = amountArg?.quantity;
      const retainedLead = objectText && amountArg && quantity?.value !== undefined && !quantity.range && !quantity.comparator &&
        (!amountArg.span || !objectArg.span || amountArg.span.start === objectArg.span.start) &&
        amountArg.text.trim() === (String(quantity.value) + " " + (quantity.unit ?? "")).trim() &&
        (objectText.trim() + " ").startsWith(amountArg.text.trim() + " ");
      if (retainedLead || amountDisplay && (" " + objectDisplay + " ").includes(" " + amountDisplay + " "))
        amount = undefined;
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
  // A governed companion is already realized with its relation.
  // Its lexical role alone cannot also supply the direct object.
  let theme = themeArg && !((realizerKey === "site-relation" || realizerKey === "object-amount-material") &&
      relationHasSemanticClass(themeArg.relation, "accompaniment"))
    ? themeArg === objectArg ? objectText : argumentText(themeArg) : undefined;
  // A trailing Amount can also be part of the selected Object. Align
  // that exact occurrence with the current frame before shortening the
  // displayed noun. An earlier matching concentration remains independent.
  if (realizerKey === "object-time" && amount && amountArgument?.span && amountArgument.text &&
      themeArg?.role === AdviceArgumentRole.Object && !themeArg.relation && theme && theme === themeArg.text) {
    const offset = theme.length - amountArgument.text.length;
    const start = amountArgument.span.start - frame.span.start - offset;
    if (offset >= 0 && theme.toLowerCase().indexOf(amountArgument.text.toLowerCase()) === offset &&
        amountArgument.span.end - amountArgument.span.start === amountArgument.text.length &&
        (!themeArg.span || themeArg.span.start === frame.span.start + start && themeArg.span.end === amountArgument.span.end) &&
        start >= 0 && frame.sourceText.startsWith(theme, start)) {
      const nominal = argumentWithoutSourceAmount(themeArg, amountArgument);
      if (nominal !== themeArg) theme = nominal ? argumentText(nominal) : undefined;
    }
  }
  if (realizerKey === "site-relation" && amount && amountArgument && themeArg && theme) {
    // A measured Theme already realizes its quantity. The selected source
    // occurrence proves when that quantity also supplies the standalone Amount.
    if (themeArg.quantity && (themeArg.quantity.value !== undefined ||
        themeArg.quantity.range?.low !== undefined || themeArg.quantity.range?.high !== undefined) &&
        argumentContainsAmountOccurrence(themeArg, amountArgument)) amount = undefined;
    else if (theme === themeArg.text || theme === themeArg.normalized) {
      const nominal = argumentWithoutSourceAmount(themeArg, amountArgument);
      if (nominal !== themeArg) theme = nominal ? argumentText(nominal) : undefined;
    }
  }
  if (defaultArguments?.additionalObjects?.length)
    theme = [theme, ...defaultArguments.additionalObjects.map(arg => argumentText(arg))].filter(Boolean).join(" ");
  const container = first(AdviceArgumentRole.Container);
  const destination = first(AdviceArgumentRole.Destination);
  let site = objectArg?.role === AdviceArgumentRole.Site ? objectText : first(AdviceArgumentRole.Site);
  const directSite = firstArguments[AdviceArgumentRole.Site];
  if (site && directSite && realizerKey === "site-relation" && selectedGraph && !roundtripSafe &&
      frame.force === AdviceForce.Sequence && !frame.modality && frame.polarity !== AdvicePolarity.Negate &&
      !registeredWording && followsDistinctSite(selectedGraph, frame, directSite) &&
      !hasRegisteredInstructionActionWording(locale, false)) {
    const object = stockSiteObject(locale, directSite, site);
    if (object) site = advice.siteArgument(object);
  }
  const substance = objectArg?.role === AdviceArgumentRole.Substance ? objectText : first(AdviceArgumentRole.Substance);
  const result = first(AdviceArgumentRole.Result);
  const activity = first(AdviceArgumentRole.Activity);
  const timeArg = firstArguments[AdviceArgumentRole.Time];
  const time = timeArg ? argumentText(timeArg, timeArg.relation ?? inheritedTimeRelation) : undefined;
  const duration = first(AdviceArgumentRole.Duration);
  const material = objectArg?.role === AdviceArgumentRole.Material ? objectText : first(AdviceArgumentRole.Material);
  let manner = first(AdviceArgumentRole.Manner);
  // A reason may follow the interval of a PRN Repeat. A complete
  // localized reason includes its own indication. Otherwise keep both
  // authored arguments available to the wording adapter.
  if (manner && timeArg && frame.predicate.semanticClass === "repeat") {
    const indication = firstArguments[AdviceArgumentRole.Manner];
    const index = frame.args.indexOf(timeArg), reason = frame.args[index + 1];
    if (index > 0 && frame.args[index - 1] === indication &&
        reason?.role === AdviceArgumentRole.Manner && equalStructuredValues(indication?.i18n, localAsNeededLabels())) {
      manner = localizedValue(reason.i18n, locale) ?? joinLocalizedTokens(locale, [manner, argumentText(reason)]);
    }
  }
  let input: ActionRealizationContext = {
    frame: argumentFrame, locale, label, amount, theme, container, destination, site,
    // Object-time selects the Theme directly. Expose it to the stock
    // wording adapter without changing a caller's realization context.
    selectedObject: objectArg ?? (realizerKey === "amount-duration" && !amount && !registeredWording &&
      !hasRegisteredInstructionActionWording(locale, frame.polarity === AdvicePolarity.Negate)
      ? frame.args.find(arg => !arg.relation && !arg.quantity &&
          (arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Substance)) : undefined) ??
      (realizerKey === "object-time" && themeArg && !registeredWording &&
      !hasRegisteredInstructionActionWording(locale, frame.polarity === AdvicePolarity.Negate) ? themeArg : undefined),
    presentation,
    modalityText: registeredWording && hasRegisteredAdviceWording(locale, "realizeModality")
      ? advice.realizeModality(frame.modality) : undefined,
    substance, result, activity, selectedActivity: firstArguments[AdviceArgumentRole.Activity], time, selectedTime: timeArg,
    timeRelation: timeArg ? timeArg.relation ?? inheritedTimeRelation : undefined, duration, material, manner,
    selectedManner: firstArguments[AdviceArgumentRole.Manner],
    realizerConfig: frame.predicate.realizerConfig ?? definition?.realizerConfig,
    definition,
    timeWasRendered: coverage && coverage.trackTime !== false || frame.polarity === AdvicePolarity.Negate ? false : undefined,
    translateArgumentConcept: (arg) => translatedArgumentConcept(arg, locale),
    translateQuantity: (quantity) => translatedQuantity(quantity, locale)
  };
  const adapter = getInstructionActionLocaleAdapter(locale);
  input = adapter.selectLexicalRealization?.(input) ?? input;
  const negated = frame.polarity === AdvicePolarity.Negate;
  const relativeAction = negated && hasRelativeActivityRealization(realizerKey, input)
    ? adapter.render(realizerKey, input) ?? DEFAULT_ACTION_REALIZER(input) : undefined;
  const directContainer = firstArguments[AdviceArgumentRole.Container];
  const negateContainer = negated && input.container && directContainer && !directContainer.relation &&
    !hasRegisteredInstructionActionWording(locale, true);
  const genericRealizer = ACTION_REALIZERS[realizerKey];
  const genericText = relativeAction ?? (genericRealizer && (!negated ||
      realizerKey === "amount-material-destination" ||
      realizerKey === "default" && negateContainer ||
      // A prohibition retains the product and its Site with or without
      // a Manner. The locale supplies the negative head.
      realizerKey === "default" && defaultArguments?.objectArg?.role === AdviceArgumentRole.Material &&
        !defaultArguments.objectArg.relation && input.site &&
        (input.manner || !registeredWording && !hasRegisteredInstructionActionWording(locale, true)) ||
      realizerKey === "default" && defaultArguments?.relationTargetArg &&
        (relationHasSemanticClass(defaultArguments.relationTargetArg.relation ?? frame.relation, "accompaniment") ||
          defaultArguments.relationTargetArg.role === AdviceArgumentRole.MealState) ||
      (realizerKey === "default" || realizerKey === "result") && firstArguments[AdviceArgumentRole.Amount]?.quantity)
    ? genericRealizer === DEFAULT_ACTION_REALIZER
      ? DEFAULT_ACTION_REALIZER(input, input.frame === frame ? defaultArguments : undefined, clause)
      : genericRealizer(input)
    : undefined);
  const realized = negated ? adapter.renderNegated(input, genericText ??
      (realizerKey === "mix-substance" || realizerKey === "amount-duration" || realizerKey === "site-relation" ||
        realizerKey === "object-amount-material" ||
        (realizerKey === "container-activity" || realizerKey === "duration" && !registeredWording) && negateContainer ||
        // Negate the complete selected container phrase together with its
        // local duration. A registered renderer retains its own context.
        (realizerKey === "object-duration" && input.container ||
          realizerKey === "leave-duration" && input.result) &&
          !registeredWording && !hasRegisteredInstructionActionWording(locale, true) ||
        realizerKey === "relation-duration" && frame.args.some(arg =>
          arg.role === AdviceArgumentRole.Substance &&
          relationHasSemanticClass(arg.relation ?? frame.relation, "accompaniment")) ||
        (realizerKey === "relation-duration" || realizerKey === "object-time") && firstArguments[AdviceArgumentRole.Amount]?.quantity
          ? adapter.render(realizerKey, input) : undefined))
    : genericText ?? adapter.render(realizerKey, input) ?? DEFAULT_ACTION_REALIZER(input, undefined, clause);
  // Independent typed event adjuncts compose AFTER their head action's
  // material/site valence. Never infer a temporal relation from display text.
  let complete = realized;
  const purposeWording=governedClinicalComplement(signedPurpose,locale);
  if(purposeWording)complete=joinLocalizedTokens(locale,[complete,purposeWording]);
  const routeArg=firstArguments[AdviceArgumentRole.Route];
  if(routeArg)complete=joinLocalizedTokens(locale,[complete,argumentText(routeArg)]);
  if (negated && input.time && !input.timeWasRendered)
    complete = joinLocalizedTokens(locale, [complete, realizeTimeArgument(input)]);
  if (coverage && clause) coverage.singleScheduledEvent = Boolean(
    input.timeWasRendered && timeArg && timeArgumentCoversSingleScheduledEvent(frame, timeArg, clause)
  );
  if (coverage && clause && !registeredWording && input.timeWasRendered && timeArg)
    recordRenderedClock(coverage, frame, timeArg, clause);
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
    for (const adjunct of temporalAdjuncts) {
      if (entailed?.has(adjunct.role + "\0" + adjunct.conceptId + "\0" + adjunct.relation)) continue;
      const value = argumentText(adjunct);
      // A separately rendered Time needs the same display evidence as a
      // head complement. An arbitrary provider phrase cannot replace the
      // clinical measurement supplied by the schedule.
      const timeInput = adjunct.role === AdviceArgumentRole.Time ? {
        locale, time: value, selectedTime: adjunct, timeRelation: adjunct.relation, frame,
        timeWasRendered: coverage && adjunct.quantity ? false : undefined
      } : undefined;
      const temporalPhrase = adjunct === displacedActivity
        ? resolveCourseLanguage(locale).relativeEvent(translatedQuantity(measured!.quantity!,locale),value,adjunct.relation===AdviceRelation.Before)
        : adjunct.role === AdviceArgumentRole.Duration
        ? [localizeAdviceRelation(adjunct.relation, locale, "duration") ?? adjunct.relation, value]
          .join(localeRealizationProfile(locale).quantitySeparator)
        : selectedActivitySourcePhrase(frame, adjunct, value, locale, clause) ??
          ((timeInput && realizeTimeArgument(timeInput)) || joinLocalizedTokens(locale, [
            localizeAdviceRelation(adjunct.relation!, locale) ?? adjunct.relation, value
          ]));
      if (!temporalPhrase) continue;
      // A primary administration's regimen and site must precede a separate
      // preparation, so its cadence cannot appear to modify that preparation.
      // This output partition leaves the typed graph and provider wording intact.
      if (trailingPreparations && !registeredWording && adjunct.role === AdviceArgumentRole.Activity &&
          !adjunct.quantity && (adjunct.relation === AdviceRelation.Before || adjunct.relation === AdviceRelation.After)) {
        const primary = selectedGraph?.primaryOwnership?.administrationActionIndex;
        const coordinated = primary !== undefined && clause?.schedule?.period && selectedGraph?.connectorSpans?.some(span =>
          span.coordination === "conjunction" && span.cadenceActivityArgumentIndex !== undefined &&
          selectedGraph.actions[primary]?.args[span.cadenceActivityArgumentIndex] === adjunct);
        trailingPreparations.push(coordinated
          ? joinLocalizedTokens(locale, [localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.and, locale) ?? "and", temporalPhrase])
          : temporalPhrase);
      } else if (stopPhrases && adjunct.role === AdviceArgumentRole.Result && adjunct.relation === AdviceRelation.Until) {
        // The endpoint limits the administration, including its route and regimen.
        stopPhrases.push(temporalPhrase);
      } else temporalPhrases.push(temporalPhrase);
      if (coverage && clause) {
        if (timeInput?.timeWasRendered !== false && timeArgumentCoversSingleScheduledEvent(frame, adjunct, clause))
          coverage.singleScheduledEvent = true;
        if (!registeredWording) recordRenderedClock(coverage, frame, adjunct, clause);
      }
    }
    if (temporalPhrases.length) {
      // A clock qualifies its Event or calendar. Only parallel clocks
      // coordinate with one another. Keep explicit coordinators and caller
      // wording intact, including a single clock paired with a weekday list.
      let firstClock = 0;
      if (temporalPhrases.length > 1 && temporalPhrases.length === temporalAdjuncts.length &&
          timeArg?.quantity && isFirstAdministrationReference(timeArg) && !registeredWording) {
        let index = temporalAdjuncts.length;
        while (index && selectedDirectClock(frame, temporalAdjuncts[index - 1])) index--;
        const prior = temporalAdjuncts[index - 1], clock = temporalAdjuncts[index];
        if (clock?.span && prior?.span && prior.role === AdviceArgumentRole.Time && prior.normalized &&
            prior.span.end <= clock.span.start && (!selectedGraph ||
              !selectedCoordinationBetween(selectedGraph, prior.span.end, clock.span.start))) firstClock = index;
      }
      let phrase: string | undefined;
      const criterion = temporalAdjuncts[0], event = temporalAdjuncts[1];
      // A bound and an event qualifying the same action are successive
      // adjuncts. Preserve an authored coordinator when the graph has one.
      if (!registeredWording && temporalPhrases.length === 2 && temporalAdjuncts.length === 2 &&
          (calendarClockPair(criterion, event) || calendarClockPair(event, criterion) ||
           criterion.role === AdviceArgumentRole.Duration || event.role === AdviceArgumentRole.Duration ||
           criterion.role === AdviceArgumentRole.Result && criterion.relation === AdviceRelation.Until &&
           (event.role === AdviceArgumentRole.Activity || event.role === AdviceArgumentRole.Time && !event.quantity) &&
           (event.relation === AdviceRelation.Before || event.relation === AdviceRelation.After)) &&
          criterion.span && event.span &&
          frame.span.start <= criterion.span.start && criterion.span.end <= event.span.start &&
          event.span.end <= frame.span.end && selectedGraph &&
          !selectedGraph.connectorSpans?.some(span =>
            criterion.span!.end <= span.start && span.end <= event.span!.start)) {
        phrase = joinLocalizedTokens(locale, temporalPhrases);
      } else if (firstClock) {
        const event = firstClock === 1 ? temporalPhrases[0] : advice.joinArguments(temporalPhrases.slice(0, firstClock));
        const clocks = firstClock + 1 === temporalPhrases.length ? temporalPhrases[firstClock]
          : advice.joinArguments(temporalPhrases.slice(firstClock));
        phrase = joinLocalizedTokens(locale, [event, clocks?.trim()]);
      } else phrase = temporalPhrases.length === 1 ? temporalPhrases[0] : advice.joinArguments(temporalPhrases);
      // Keep a separate measured phrase at the action boundary.
      complete = complete && (criterion.role === AdviceArgumentRole.Duration ||
        !registeredWording && retainedTimeNeedsSpace(criterion, temporalPhrases[0]) ||
        timeArg?.quantity && temporalAdjuncts.some(arg => arg.role === AdviceArgumentRole.Time && !arg.relation))
        ? complete + localeRealizationProfile(locale).quantitySeparator + phrase
        : joinLocalizedTokens(adjunctLocale, [complete, phrase]);
    }
  }
  for (const argument of relationChoices) {
    const nominal = argument.role === AdviceArgumentRole.Time
      ? localizedValue(argument.i18n, locale) ?? argument.text : translatedArgumentConcept(argument, locale);
    complete = joinLocalizedTokens(locale, [complete, realizeArgumentRelationAlternatives(argument, locale, nominal)]);
  }
  const purpose = firstArguments[AdviceArgumentRole.Free];
  if (purpose && relationHasSemanticClass(purpose.relation, "purpose"))
    complete += localeRealizationProfile(locale).quantitySeparator + purpose.text;
  if (!negated) complete = adapter.applyPositiveModality(complete, frame, input.modalityText);
  if (retainedMeasuredSource)
    complete = (adapter.withAuthoredDirections ?? getInstructionActionLocaleAdapter("en").withAuthoredDirections!)(complete, retainedMeasuredSource);
  // Providers consume selected wording; graph conditions retain their owner.
  const rendered = registeredWording &&
      (hasRegisteredAdviceWording(locale, "realize") || hasRegisteredAdviceWording(locale, "finalize"))
    ? realizeAdviceFramesText([frame], locale, { text: complete, argumentText }) ?? complete
    : complete;
  // Retain unrepresented source only after observing this selected action's
  // actual wording. An unrelated callback is not a translation of the warning.
  const unresolved = unresolvedConditionSource(frame, graph?.sourceLocale ?? inferMedicationLocale(frame.sourceText, "en"));
  return unresolved && !hasSelectedActionWording(frame, locale) &&
      normalizedInstructionSurface(rendered) === normalizedInstructionSurface(complete) &&
      matchesNativeNegatedWording(input, realized)
    ? unresolved : rendered;
}

/**
 * Import an independently supplied action record at the public formatting boundary.
 * Native grammar and decoded graphs call the selected-frame renderer directly.
 */
export function realizeInstructionAction(
  frame: AdviceFrame, locale = "en", graph?: CanonicalInstructionGraph, useAdviceWording = true
): string {
  return realizeSelectedInstructionAction(importLegacyInstructionRelations(frame), locale, graph, useAdviceWording);
}

/** Realize one selected action with its existing external graph scope, when supplied. */
export function realizeSelectedInstructionAction(
  frame: AdviceFrame, locale = "en", graph?: CanonicalInstructionGraph, useAdviceWording = true,
  presentation?: "adjunct", scope: "complete" | "action-row" = "complete"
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
    graph?.relations, actionIndex >= 0 ? actionIndex : undefined, graph&&graphSource(graph)) ?? [];
  if (actionIndex >= 0) for (const relation of graph!.relations!) {
    // An omitted canonical administration is an endpoint, not a condition
    // body. Its typed relation is realized with both endpoints by the clause.
    if (relation.fromActionIndex !== undefined || relation.toActionIndex !== actionIndex ||
        relation.administrationTarget || relation.administrationSource) continue;
    // A FHIR translation belongs to this original action row. A separately
    // owned prefix/suffix guard remains on the full instruction graph and
    // will be rendered there, once. Keep real conditions inside the row.
    if (scope === "action-row" && relation.span && (relation.span.end <= frame.span.start || relation.span.start >= frame.span.end)) continue;
    const condition = instructionGraphCondition(conditionWordingRelation(graph!, relation), frame, sourceLocale, actionLocale);
    if (condition) conditions.push(condition);
  }
  // An untranslated condition and its action form one editable source phrase.
  // Reuse the same typed realization so inherited modality/polarity survives.
  if (sourceLanguage !== targetLanguage && frame.polarity !== AdvicePolarity.Negate &&
      frame.polaritySource !== "shared" && prefersAuthoredAction(frame, locale) &&
      conditions.some(condition => condition.sourceLocale !== undefined))
    return realizeSelectedInstructionAction(frame, sourceLocale, graph, useAdviceWording, presentation, scope);
  return attachInstructionGraphPrimaryConditions(
    realizeAction(frame, actionLocale, false, undefined, undefined, useAdviceWording, undefined, presentation, graph), conditions, actionLocale);
}

/** A native directive can scope an opaque coordinate without inventing an
 * Action for its unknown body. The producer supplies that completed body and
 * its actual current scope owner; the locale receives its whole-body contract. */
type SelectedInstructionCondition = Omit<CanonicalInstructionRelation, "toActionIndex">;

/** A fronted guard can cover its consequent connector in the source.
 * Preserve that source extent on the graph. Realization and its audit need
 * just the predicate and its own timing before the selected connector. */
export function conditionWordingRelation(
  graph: CanonicalInstructionGraph, relation: CanonicalInstructionRelation
): CanonicalInstructionRelation {
  const { condition, conditionTiming, span } = relation;
  if (!condition?.span || !span || !relation.text || !graph.connectorSpans ||
      relation.fromActionIndex !== undefined || relation.alternativeCue ||
      !relationHasGrammarFeature(relation.kind, "conditionScope")) return relation;
  const end = conditionTiming ? conditionTiming.span?.end : condition.span.end;
  const target = graph.actions[relation.toActionIndex];
  if (!target || end === undefined || end < condition.span.end || condition.span.start < span.start ||
      end >= span.end || span.end > target.span.start || !graphBlank(graph,span.end, target.span.start) ||
      graphSource(graph).slice(span.start, span.end) !== relation.text) return relation;
  const connector = graph.connectorSpans.find(link =>
    link.end === span.end && link.start >= end && !link.coordination && !link.actionEndpoints && !link.opaqueEndpoints &&
    graphBlank(graph,end, link.start) && graphSource(graph).slice(link.start, link.end) === link.text);
  if (!connector) return relation;
  const marker = normalizedInstructionSurface(connector.text);
  const aliases = getAdviceRelationDefinition(AdviceRelation.Then)?.localeLexemes;
  if (!ACTION_SEQUENCE_MARKERS.has(marker) && !objectValues(aliases ?? {}).some(entries =>
    entries?.some(entry => entry.surface === marker && ACTION_SEQUENCE_MARKERS.has(entry.canonical)))) return relation;
  return { ...relation, text: relation.text.slice(0, end - span.start), span: { start: span.start, end } };
}

export function realizeSelectedOpaqueDirective(
  frame: AdviceFrame, body: string, locale: string,
  conditions?: readonly SelectedInstructionCondition[], explicitProhibition?: boolean
): string {
  const adapter = getInstructionActionLocaleAdapter(locale);
  const modalityText = hasRegisteredAdviceWording(locale, "realizeModality")
    ? getAdviceLocaleAdapter(locale).realizeModality(frame.modality) : undefined;
  let text: string;
  if (frame.polarity !== AdvicePolarity.Negate) {
    text = adapter.applyPositiveModality(body, frame, modalityText);
  } else {
    const definition = frameActionDefinition(frame);
    text = adapter.renderNegated({
      frame, locale, label: actionLabel(frame, locale, definition), definition, modalityText,
      ...(explicitProhibition ? { completeActionNegated: true as const } : {}),
      translateArgumentConcept: argument => translatedArgumentConcept(argument, locale),
      translateQuantity: quantity => translatedQuantity(quantity, locale)
    }, body);
  }
  if (!conditions?.length) return text;
  const selected: InstructionGraphPrimaryCondition[] = [];
  for (const condition of conditions) {
    const localized = instructionGraphCondition(condition, frame,
      inferMedicationLocale(condition.text ?? "", "en"), locale);
    if (localized) selected.push(localized);
  }
  return attachInstructionGraphPrimaryConditions(text, selected, locale);
}

/** A selected clock and its own daypart have one display position. For a
 * measured Activity, only a wording provider for this language needs the
 * complete duration and Activity together on its primary action. */
function usesNativeTimeWording(clause: CanonicalSigClause, locale: string): boolean {
  return clause.instructionGraph?.primaryOwnership?.dose?.clockDaypartArgumentIndex !== undefined ||
    Boolean(clause.schedule?.activityTiming?.length) &&
      !hasRegisteredAdviceWording(locale) && !hasRegisteredInstructionActionWording(locale, false);
}

/** Select and display the primary with the same localized time coverage. */
export function instructionGraphRichPrimaryAction(
  clause: CanonicalSigClause, locale = clause.instructionGraph?.sourceLocale ?? "en"
): AdviceFrame | undefined {
  return selectRichPrimaryAction(clause, usesNativeTimeWording(clause, locale));
}

/** A rich source action can carry its own Manner/Time but no Amount because a
 * preceding preparatory verb supplied the original quantity. When the
 * clinician edits the canonical dose, never let that amountless rich action
 * replace the numeric administration text without the CURRENT dose.
 * This is a display-only frame copy, not an edit of source graph/provenance. */
export function realizeRichPrimaryWithCanonicalDose(
  frame: AdviceFrame, clause: CanonicalSigClause, locale: string,
  options?: Pick<ParseOptions, "instructionActionMap" | "realizationMode">,
  coverage?: ActionRealizationCoverage,
  amountOwner: PrimaryDoseAmountOwner | null | undefined =
    clause.instructionGraph ? primaryDoseAmountOwner(clause.instructionGraph, clause) : undefined,
  trailingPreparations?: string[], stopPhrases?: string[]
): string {
  const sourceFrame = frame;
  if(clause.renderedRateArgument && frame.args.indexOf(clause.renderedRateArgument)>=0)
    frame={...frame,sourceText:"",args:frame.args.filter(a=>a!==clause.renderedRateArgument)};
  const roundtripSafe = options?.realizationMode === "roundtrip" && clause.instructionGraph !== undefined &&
    hasAuthoredActionSequence(clause.instructionGraph, clause.instructionGraph.actions.indexOf(frame));
  const sourceAmount = amountOwner?.action === sourceFrame ? amountOwner.argument : undefined;
  frame = frameWithCanonicalPrimaryContext(frame, clause, usesNativeTimeWording(clause, locale), coverage);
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
      (arg.conceptId !== undefined || hasSelectedNominalHead(arg)) && quantityCoveredByDose(arg, clause.dose) &&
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
  if (!dose || frame.args.some(arg =>
    arg.role === AdviceArgumentRole.Amount && arg.quantity) ||
    (dose.value === undefined && !dose.range)) {
    // A configured preparation's lexical definition need not be installed
    // when a saved graph is read. Its selected dose binding is persistent.
    const directDose = realizer === "mix-substance" && dose && sourceAmount?.role === AdviceArgumentRole.Amount &&
      clause.instructionGraph?.primaryOwnership?.dose?.preparation === "amount";
    return realizeAction(frame, locale, roundtripSafe, coverage, clause, true, trailingPreparations,
      directDose ? "dose" : undefined, undefined, stopPhrases);
  }
  // A preceding preparation already supplies the unchanged amount. Add the
  // live dose only when no independently rendered owner still supplies it.
  if (amountOwner && amountOwner.action !== sourceFrame)
    return realizeAction(frame, locale, roundtripSafe, coverage, clause, true, trailingPreparations, undefined, undefined, stopPhrases);
  const { value, range, unit, comparator } = dose;
  return realizeAction({
    ...frame, sourceText: "",
    args: [{
      role: AdviceArgumentRole.Amount,
      text: "", quantity: { value, range, unit, comparator }
    }, ...frame.args.filter(arg => arg.role !== AdviceArgumentRole.Amount)]
  }, locale, roundtripSafe, coverage, clause, true, trailingPreparations, undefined, undefined, stopPhrases);
}

const conditionIfForms=[...getAdviceRelationSurfaceForms(AdviceRelation.If),...temporalConditionMarkers];
function conditionRelationBody(text: string, kind: AdviceRelation): string | undefined {
  if(!relationHasGrammarFeature(kind,"conditionScope"))return;
  return adviceRelationBody(text,kind,kind===AdviceRelation.If?conditionIfForms:getAdviceRelationSurfaceForms(kind));
}

function adviceRelationBody(text: string, kind: AdviceRelation, surfaces=getAdviceRelationSurfaceForms(kind)): string | undefined {
  const trimmed = trimSemanticText(text);
  if (!trimmed) return undefined;
  let body = trimmed;
  for (const surface of surfaces) {
    const normalizedSurface = surface.trim();
    if (!normalizedSurface) continue;
    const source = body.toLowerCase();
    const candidate = normalizedSurface.toLowerCase();
    if (!source.startsWith(candidate)) continue;
    const remainder = body.slice(normalizedSurface.length);
    const wordSurface = ENDS_LETTER_OR_NUMBER.test(normalizedSurface);
    if (wordSurface && remainder && !/^[\s,;:()]/u.test(remainder) &&
        !shouldJoinAdjacentSourceTokens(normalizedSurface, remainder)) continue;
    body = remainder.trim();
    break;
  }
  return body || undefined;
}

/** A selected implicit medication-withholding action can be expressed by the
 * current administration guard. Keep the graph and advice intact; only this
 * exact action and its incoming condition occurrences share realization.
 * Explicit targets and unrecognized qualifiers remain independently rendered. */
export function canonicalWithholdingOccurrence(
  graph: CanonicalInstructionGraph, actionIndex: number, clause: CanonicalSigClause,
  activeSequence?: CanonicalInstructionRelation
): CanonicalInstructionRelation[] | undefined {
  const clinical = clause.clinicalAdjuncts;
  const currentCondition = clinical?.condition;
  if (!clinical || !currentCondition && !clinical.excludedWeekdays?.length) return undefined;
  const frame = graph.actions[actionIndex];
  if (frame.modality !== undefined) return undefined;
  const definition = instructionActionDefinitionForRealization(frame);
  const prohibitedAdministration = frame.polarity === AdvicePolarity.Negate &&
    (frame.predicate.semanticClass === "administration" || frame.predicate.semanticClass === "ingest") &&
    (definition?.primaryAdministrationHead || definition?.definesDose && definition.administrationMethod);
  // With an explicitly selected medication dose, a registered conditional
  // Hold/Avoid sense can express the same guard. A physical Object, an
  // independent Avoid, or a merely similar imported edge does not qualify.
  const selectedMedicationTarget = frame.args.length === 1 && !frame.args[0].relation &&
    (frame.args[0].role === AdviceArgumentRole.Object || frame.args[0].role === AdviceArgumentRole.Theme) &&
    (frame.predicate.semanticClass === "withhold-administration" ||
      !!definition?.argumentParserConfig?.medicationConditionEffect && frame.args[0].conceptId === "medication-dose");
  if (!prohibitedAdministration && (frame.polarity === AdvicePolarity.Negate ||
      frame.predicate.semanticClass !== "withhold-administration" && !selectedMedicationTarget)) return undefined;
  const incoming: CanonicalInstructionRelation[] = [];
  for (const relation of graph.relations ?? []) {
    // Punctuation can retain source order while the exact guard shares its
    // withholding wording. Explicit order and unproved imported edges remain
    // independently realized; neither endpoint nor the relation is removed.
    if (relation.fromActionIndex === actionIndex ||
        relation.toActionIndex === actionIndex && relation.fromActionIndex !== undefined) {
      if (relation.kind === AdviceRelation.Then && relation.implicit === true) continue;
      return undefined;
    }
    if (relation.toActionIndex === actionIndex && relation !== activeSequence) incoming.push(relation);
  }
  // The source condition grammar identifies a medication nominal, but the
  // regimen binder must prove the whole nominal, not just its matched subset.
  // That action-scoped proof follows the incoming condition through wire.
  if ((!frame.args.length || selectedMedicationTarget) &&
      currentCondition && incoming.length && incoming.every(relation => {
    if (selectedMedicationTarget && relation.targetBindingComplete !== true) return false;
    if (!relation.span || !relation.text || !relationHasGrammarFeature(relation.kind, "conditionScope") ||
        relationHasSemanticClass(relation.kind, "concessive")) return false;
    return primaryConditionOwnsRelation(currentCondition, relation, relation.kind !== AdviceRelation.Unless, graph.sourceLocale);
  })) return incoming;
  // Complete weekday daughters share an exclusion only with equivalent relations.
  // No text, object, dose or site is reinterpreted as a calendar/medication target.
  const days = clinical.excludedWeekdays;
  // A registered dose-slot Object can qualify the weekday Hold. Only
  // the same selected Event, with its own complete set of excluded
  // weekdays, is already expressed by this administration's timetable.
  const slot = frame.args[0], position = slot && medicationDoseSlotQualifier(slot);
  const allowed = clause.schedule?.dayOfWeek;
  // A recurring all-week schedule has no positive weekday restriction to
  // express the selected warning. Leave its authored Hold in the label.
  if (!incoming.length && days?.length && allowed?.length && frame.predicate.semanticClass === "withhold-administration" &&
      new Set([...allowed, ...days]).size < 7 && frame.args.length > 1 && slot.role === AdviceArgumentRole.Object && position &&
      clause.schedule?.when?.length === 1 && clause.schedule.when[0] === position &&
      frame.relation === AdviceRelation.On && frame.args.slice(1).every(argument =>
        argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.On && !argument.quantity &&
        days.some(day => day === argument.normalized)) &&
      days.every(day => frame.args.some(argument => argument.role === AdviceArgumentRole.Time && argument.normalized === day))) return [];
  if (!incoming.length && days?.length && frame.relation === AdviceRelation.On && frame.args.length === 2 &&
      frame.predicate.semanticClass === "withhold-administration" && clause.dose?.unit && clause.dose.value !== undefined &&
      !clause.dose.range && !clause.dose.comparator) {
    const [amount, time] = frame.args, q = amount.quantity;
    if ((amount.role === AdviceArgumentRole.Object || amount.role === AdviceArgumentRole.Theme) && !amount.relation &&
        q && !q.range && !q.comparator && q.unit === clause.dose.unit && q.value === clause.dose.value &&
        time.role === AdviceArgumentRole.Time && time.relation === AdviceRelation.On &&
        days.length === 1 && days[0] === time.normalized) return [];
  }
  if (!incoming.length && days?.length && frame.args.length &&
      (frame.relation === undefined || frame.relation === AdviceRelation.On) &&
      frame.args.every(argument => argument.role === AdviceArgumentRole.Time &&
        (argument.relation === undefined || argument.relation === AdviceRelation.On) &&
        argument.normalized !== undefined && days.some(day => day === argument.normalized)) &&
      days.every(day => frame.args.some(argument => argument.normalized === day))) return [];
  return undefined;
}

/** A dose guard can express the condition without naming a separate
 * prohibited method. Swallowing a rinse, for example, still needs a warning. */
function sharedWithholdingWording(
  graph: CanonicalInstructionGraph, actionIndex: number, clause: CanonicalSigClause,
  activeSequence?: CanonicalInstructionRelation
): CanonicalInstructionRelation[] | undefined {
  const occurrence = canonicalWithholdingOccurrence(graph, actionIndex, clause, activeSequence);
  const frame = graph.actions[actionIndex];
  if (occurrence && frame.polarity === AdvicePolarity.Negate) {
    const method = instructionActionDefinitionForRealization(frame)?.administrationMethod;
    if (method && !codingEquivalent(method, getMedicationInstructionAction("administer")?.administrationMethod) &&
        !actionMatchesCanonicalMethod(frame, clause)) return undefined;
  }
  return occurrence;
}

/** An imported translation of this exact withholding occurrence can be
 * covered by the same guard. Preserve any additional or supplied wording. */
function sameWithholdingTranslation(
  frame: AdviceFrame, binding: InstructionAdviceBinding,
  guards: CanonicalInstructionRelation[], locale: string, wording: string,
  graph: CanonicalInstructionGraph, schedule?: CanonicalSigClause["schedule"], current?: MedicationCondition
): boolean {
  const row = binding.instruction, selected = row.frames?.[0];
  if (!binding.completeRow || binding.actionIndices.length !== 1 || row.coding?.code ||
      !selected || row.frames?.length !== 1 || !frame.authoredOccurrenceId ||
      selected.authoredOccurrenceId !== frame.authoredOccurrenceId ||
      !selectedAdviceFrameMatchesGraph(selected, frame) || guards.length !== 1) return false;
  const guard = guards[0], condition = guard.condition;
  if (!guard.targetBindingComplete || !guard.span || guard.span.start < frame.span.end ||
      guard.restrictive || guard.conditionTiming || guard.alternativeCue ||
      !condition || "operator" in condition || condition.quantity || condition.aspect ||
      !condition.span || condition.span.end !== guard.span.end || condition.span.start <= guard.span.start ||
      guard.text?.slice(condition.span.start - guard.span.start) !== condition.text) return false;
  if (condition.measurement) {
    // A measured hold selects the complete dose nominal of this one event.
    // A different nominal, extra qualifier or registered renderer owns its wording.
    const target = frame.args[0], events = schedule?.when;
    if (frame.predicate.semanticClass !== "withhold-administration" || frame.args.length !== 1 ||
        target.conceptId !== "medication-dose" || !events || events.length !== 1 ||
        condition.i18n || condition.sourceExtensions?.length ||
        !selectedConditionCoversMeasurementSource(condition)) return false;
    const nominal = localizedValue(medicationDoseSlotNominalLabels(events[0]), locale);
    const definition = instructionActionDefinitionForRealization(frame);
    const sense = getMedicationInstructionAction(frame.predicate.semanticClass);
    if (!nominal || nominal !== localizedValue(target.i18n, locale) || !definition || !sense ||
        frame.predicate.display !== definition.display ||
        localizedValue(frame.predicate.i18n, locale) !== localizedValue(sense.i18n, locale)) return false;
    return wording === realizeSelectedInstructionAction(frame, locale, graph);
  }
  const label = localizedValue(condition.i18n, locale);
  const state = current?.kind === "not" && current.condition.kind === "state" ? current.condition : undefined;
  const live = state?.expected && state.wording;
  if (live) {
    // A clinic's finite label can be shared only when the eligibility
    // state renders that exact wording for the same selected finding.
    if (!label || !live.coding?.code || !codingEquivalent(live.coding, condition.coding) ||
        live.text !== condition.text || live.aspect || live.measurement || live.quantity ||
        localizedValue(live.i18n, locale) !== label) return false;
    if (frame.predicate.semanticClass === "withhold-administration" && frame.polarity !== AdvicePolarity.Negate) {
      // Only a bare Hold or its stock dose can be stated in full by
      // eligibility. Keep any more specific target or custom rendering.
      const target = frame.args[0];
      if (frame.args.length && (frame.args.length !== 1 || target.conceptId !== "medication-dose" ||
          target.relation || target.quantity || target.components?.length ||
          localizedValue(target.i18n, locale) !== localizedValue(getMedicationInstructionConcept("medication-dose")?.i18n, locale)))
        return false;
      const sense = getMedicationInstructionAction(frame.predicate.semanticClass);
      const verb = instructionActionDefinitionForRealization(frame);
      return !!sense && !!verb && frame.predicate.display === verb.display &&
        localizedValue(frame.predicate.i18n, locale) === localizedValue(sense.i18n, locale) &&
        !hasRegisteredInstructionActionWording(locale, false) && !hasRegisteredConditionWording(locale) &&
        wording === realizeSelectedInstructionAction(frame, locale, graph);
    }
  } else if (label) {
    const finding = codedInstructionConditionDefinition(condition);
    if (!finding || label !== (localizedValue(finding.conditionI18n, locale) ??
        localizedValue(finding.i18n, locale))) return false;
  } else if (condition.coding?.code || condition.codings?.length || condition.normalized) return false;
  if (frame.args.length || frame.polarity !== AdvicePolarity.Negate) return false;
  const definition = instructionActionDefinitionForRealization(frame);
  if (!definition || hasSelectedActionWording(frame, locale) ||
      (frame.predicate.realizer ?? definition.realizer ?? "default") !== "default") return false;
  return matchesNativeNegatedWording({
    frame, locale, definition, label: actionLabel(frame, locale, definition),
    translateArgumentConcept: argument => translatedArgumentConcept(argument, locale),
    translateQuantity: quantity => translatedQuantity(quantity, locale)
  }, wording, guard.kind, label ?? condition.text);
}

/** Two adjacent conditional heads can introduce separate operands.
 * Only a repeated instance of the actual lead can accompany the
 * selected connective. Keep extra words and unmatched cues authored. */
function repeatedGuardMarker(gap: string, next: string, connector: "conjunction" | "disjunction", lead?: string): boolean {
  if (!lead || !gap.trim().toLowerCase().endsWith(lead)) return false;
  const before = gap.trim().slice(0, -lead.length);
  return coordinationConnectorKind(before) === connector &&
    (before.trim() !== before || shouldJoinAdjacentSourceTokens(before, lead)) &&
    (/\s$/u.test(gap) || shouldJoinAdjacentSourceTokens(lead, next));
}

/** The selected mother retains the source it actually owns. Imported partial
 * predicates without that evidence cannot subsume independent relation wording. */
function selectedConditionCoversBody(
  condition: CanonicalInstructionCondition, body: string, sourceLocale?: string, lead?: string
): boolean {
  const selected = normalizedInstructionSurface(condition.text ?? "");
  if ("operator" in condition) {
    // A group can repeat the entire edge label even when its observations
    // account for only part of that label. Check the actual selected leaves.
    if (!selected || selected !== normalizedInstructionSurface(body) || !condition.operands.length) return false;
    const { operator, operands, span } = condition;
    if (operator === "not") {
      const prefix = conditionNegationPrefixLength(body, medicationConditionLexicalFeatures(sourceLocale));
      return prefix !== undefined && selectedConditionCoversBody(operands[0], body.slice(prefix), sourceLocale);
    }
    if (span && span.end - span.start === body.length && operands.every(child => child.span)) {
      const connector = operator === "any" ? "disjunction" : "conjunction";
      let end = 0;
      for (const child of operands) {
        const start = child.span!.start - span.start, stop = child.span!.end - span.start;
        const gap = body.slice(end, start);
        if (start < end || stop <= start || stop > body.length ||
            (normalizedInstructionSurface(gap) && (!end || coordinationConnectorKind(gap) !== connector &&
              !repeatedGuardMarker(gap, body.slice(start, stop), connector, lead))) ||
            !selectedConditionCoversBody(child, body.slice(start, stop), sourceLocale)) return false;
        end = stop;
      }
      return !normalizedInstructionSurface(body.slice(end));
    }
    return conditionOperandsCoverBody(condition, body, sourceLocale);
  }
  if (normalizedInstructionSurface(body) === selected) return true;
  if (!condition.aspect || !sourceLocale) return false;
  const adapter = getInstructionActionLocaleAdapter(sourceLocale);
  const predicate = condition.aspect === "persists" ? adapter.parseConditionPersistence(body).body
    : adapter.parseConditionWorsening?.(body);
  return predicate !== undefined && normalizedInstructionSurface(predicate) === selected;
}

/** Check wording against the already selected ordered operands and connective.
 * A measured leaf's descriptive label alone cannot cover its comparison. */
function conditionOperandsCoverBody(
  condition: Extract<CanonicalInstructionCondition, { operator: string }>, body: string,
  sourceLocale?: string, requireComparisons = false
): boolean {
  const { operator, operands } = condition;
  if (operator === "not") return false;
  const terms = conditionSourceLexemes(body, 0, body.length, medicationConditionLexicalFeatures(sourceLocale));
  return terms.length === operands.length * 2 - 1 && operands.every((child, index) => {
    const term = terms[2 * index];
    if (term.operator || index && terms[2 * index - 1].operator !== operator) return false;
    const part = body.slice(term.start, term.end);
    if (requireComparisons) {
      if ("operator" in child) return false;
      if (child.measurement) return measurementWordingExtent(child, sourceLocale!, part) === "complete";
    }
    return selectedConditionCoversBody(child, part, sourceLocale);
  });
}

/** The same selected guard has separate wording, comparison and aspect
 * obligations. An aspect on one operand cannot cover a different operand. */
function conditionGuardCoverage(
  condition: CanonicalInstructionCondition, body: string, locale: string,
  translated = false, requireComparisons = false, lead?: string
): { wording: boolean; aspects: boolean } {
  if (!("operator" in condition)) {
    const predicate = conditionPredicateBody(condition, body, locale);
    let wording = requireComparisons && condition.measurement
      ? measurementConditionWordingCovered(condition, locale, predicate)
      : selectedConditionCoversBody(condition, body, locale);
    if (!wording && !(requireComparisons && condition.measurement) && translated) {
      const label = localizedValue(condition.i18n, locale) ?? conditionDisplayTranslation(condition, locale);
      wording = Boolean(label && normalizedInstructionSurface(predicate) === normalizedInstructionSurface(label));
    }
    return { wording, aspects: !condition.aspect || conditionBodyHasAspect(body, condition.aspect, locale) };
  }
  if (condition.operator === "not") {
    const length = conditionNegationPrefixLength(body, medicationConditionLexicalFeatures(locale));
    const child = condition.operands[0];
    if (length === undefined || !child) return { wording: false, aspects: false };
    let part = body.slice(length).trim();
    if (part.startsWith("(") && part.endsWith(")")) part = part.slice(1, -1).trim();
    return conditionGuardCoverage(child, part, locale, translated, requireComparisons);
  }
  const span = condition.span;
  if (span && span.end - span.start === body.length && condition.text === body && condition.operands.length) {
    let end = 0, complete = true, aspects = true;
    for (const child of condition.operands) {
      if (!child.span) { complete = false; break; }
      const start = child.span.start - span.start, stop = child.span.end - span.start;
      const gap = body.slice(end, start), connector = condition.operator === "any" ? "disjunction" : "conjunction";
      if (start < end || stop > body.length || stop <= start ||
          (/[^\s,]/u.test(gap) && coordinationConnectorKind(gap) !== connector &&
            (!end || !repeatedGuardMarker(gap, body.slice(start, stop), connector, lead)))) { complete = false; break; }
      const coverage = conditionGuardCoverage(child, body.slice(start, stop), locale, translated, requireComparisons, lead);
      if (!coverage.wording) { complete = false; break; }
      if ("operator" in child) {
        if (!coverage.aspects) aspects = false;
      } else if (child.aspect && !coverage.aspects) {
        const last = condition.operands[condition.operands.length - 1];
        const unqualified = conditionPredicateBody(child, body, locale);
        // A selected final configured finding can own the closing aspect in
        // its full wording, without a redundant aspect field. Earlier prefixes
        // do not prove a shared closing suffix.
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
  if (terms.length !== condition.operands.length * 2 - 1) return { wording: false, aspects: false };
  let wording = true, aspects = true;
  for (let index = 0; index < condition.operands.length; index++) {
    const child = condition.operands[index], term = terms[index * 2];
    if ("operator" in child || term.operator || index && terms[index * 2 - 1].operator !== condition.operator)
      return { wording: false, aspects: false };
    const coverage = conditionGuardCoverage(child, body.slice(term.start, term.end), locale, translated, requireComparisons);
    if (!coverage.wording) wording = false;
    if (!coverage.aspects) aspects = false;
  }
  return { wording, aspects };
}

/** A compound can own wording that belongs to neither selected operand. */
export function retainedCompoundWording(
  condition: CanonicalInstructionCondition | undefined, locale?: string
): string | undefined {
  if (!condition || !("operator" in condition) || condition.operator === "not") return undefined;
  const text = condition.text?.trim();
  return text && !selectedConditionCoversBody(condition, text, locale ?? inferMedicationLocale(text)) ? text : undefined;
}

function selectedConditionCoversRelationSource(
  relation: SelectedInstructionCondition, sourceLocale?: string
): boolean {
  const selected = relation.condition;
  if (!selected?.text || !selected.span) return false;
  if (relation.span && (selected.span.start < relation.span.start || selected.span.end > relation.span.end))
    return false;
  const body = conditionRelationBody(relation.text ?? "", relation.kind);
  if (!body) return false;
  if (selectedConditionCoversBody(selected, body, sourceLocale)) return true;
  const timing = relation.conditionTiming, span = relation.span, text = relation.text!;
  // Imported Time may lack offsets. Only an exact selected predicate
  // followed by the complete typed Time leaves no authored qualifier.
  if (timing && !timing.span && sourceLocale && span && span.end - span.start === text.length) {
    const boundary = selected.span.end - span.start;
    const predicate = conditionRelationBody(text.slice(0, boundary), relation.kind);
    return Boolean(predicate && selectedConditionCoversBody(selected, predicate, sourceLocale) &&
      conditionTimeSuffix(text.slice(boundary), timing, sourceLocale, true)?.remainder === "");
  }
  if (!timing?.text || !timing.span || !span || selected.span.end > timing.span.start ||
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
    if (before && STARTS_LETTER_OR_NUMBER.test(lead) && !/[\s,;:()]$/u.test(before) &&
        !shouldJoinAdjacentSourceTokens(before, lead)) continue;
    const predicate = conditionRelationBody(before, relation.kind);
    if (predicate && selectedConditionCoversBody(selected, predicate, sourceLocale)) return true;
  }
  return false;
}

/** A registered nominal may be only the head of the authored state.
 * Prefer the complete selected directive when it can express the state. */
function withholdingNeedsStateWording(condition: MedicationCondition, language: string): boolean {
  if (condition.kind !== "not" || condition.condition.kind !== "state") return false;
  const state = condition.condition;
  if (state.wording || !state.finding || !state.expected) return false;
  const { system, code } = state.finding;
  return conditionFindingSelection(system, code, state.name, language)?.predicateLanguage === language;
}

/** Only a complete, individually bound Hold can take over from a guard. */
function explicitHoldRelation(
  action: CanonicalInstructionGraph["actions"][number], withholding: CanonicalInstructionRelation[] | undefined
): CanonicalInstructionRelation | undefined {
  return action.predicate.semanticClass === "withhold-administration" && withholding?.length === 1 &&
    withholding[0].targetBindingComplete ? withholding[0] : undefined;
}

/** Equal selected trees prove the shared predicate, not coverage of an
 * independently authored qualifier on its complete relation. */
function primaryConditionOwnsRelation(
  condition: MedicationCondition, relation: CanonicalInstructionRelation, negative: boolean, sourceLocale?: string
): boolean {
  const selected = relation.condition;
  if (relation.conditionTiming) return false;
  // A symptom aspect is covered only by the same complete selected
  // wording. A bare state cannot subsume an independent persistence warning.
  if (selected && instructionConditionHasAspect(selected))
    return Boolean(relation.targetBindingComplete && negative && condition.kind === "not" &&
      condition.condition.kind === "state" && condition.condition.expected &&
      samePrimaryConditionOccurrence(condition, selected, negative, true) &&
      equalStructuredValues(condition.condition.wording, selected) &&
      selectedConditionCoversRelationSource(relation));
  if (selected && "operator" in selected && samePrimaryConditionOccurrence(condition, selected, negative))
    return selectedConditionCoversRelationSource(relation, sourceLocale);
  // A textless edge can repeat the exact comparison already shown on the
  // primary. Keep a distinct cutoff, polarity or independently timed guard.
  if (!relation.text && !relation.span && selected && !("operator" in selected) && selected.measurement &&
      samePrimaryConditionOccurrence(condition, selected, negative)) return true;
  const body = conditionRelationBody(relation.text ?? "", relation.kind);
  return Boolean(body && primaryConditionOwnsSource(condition, normalizedInstructionSurface(body), negative, false, selected));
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
  allowAdditionalFinding = false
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
      if (!samePrimaryConditionOccurrence(condition.conditions[index], selected.operands[index], false, allowAdditionalFinding)) return false;
    }
    return true;
  }
  const negativeLeaf = conditionNegative !== (condition.kind === "state" && !condition.expected);
  if ((negativeLeaf !== selectedNegative) !== negative) return false;
  // A rendered instruction may add a coded finding to the same uncoded
  // state. In the reverse direction that coding must never be discarded.
  const finding = condition.kind === "state" ? condition.finding : undefined;
  if ((finding || selected.coding && (!allowAdditionalFinding || condition.kind !== "state")) &&
      !codingEquivalent(finding, selected.coding)) return false;
  if (selected.measurement && condition.kind !== "measurement") return false;
  if (condition.kind === "measurement") {
    const measurement = selected.measurement;
    if (!measurement || condition.name !== measurement.name || condition.operation !== measurement.operation ||
        condition.value !== measurement.value || condition.unit !== measurement.unit) return false;
  }
  return normalizedInstructionSurface(condition.text) === normalizedInstructionSurface(selected.text);
}

/** A warning can express an eligibility predicate in full without a primary
 * administration. Compare only conditions actually emitted for one bound
 * action. A surrounding guard conjoins its antecedent inside the complement. */
function emittedWithholdingMatches(
  current: MedicationCondition, guards: readonly CanonicalInstructionRelation[]
): boolean {
  if (guards.length === 1) {
    const guard = guards[0];
    return samePrimaryConditionOccurrence(current, guard.condition!,
      guard.kind !== AdviceRelation.Unless, true);
  }
  if (current.kind !== "not" || current.condition.kind !== "all" ||
      current.condition.conditions.length !== guards.length) return false;
  for (let i = 0; i < guards.length; i++) {
    const guard = guards[i];
    if (!samePrimaryConditionOccurrence(current.condition.conditions[i], guard.condition!,
        guard.kind === AdviceRelation.Unless, true)) return false;
  }
  return true;
}

/** A live guard subsumes retained graph wording only when every permitted
 * alternative still requires that condition and any supplied typed leaf agrees;
 * matching authored descriptions alone cannot cover different measurements. */
function primaryConditionOwnsSource(
  condition: MedicationCondition, source: string, negative: boolean, negated = false,
  selected?: CanonicalInstructionCondition
): boolean {
  if (condition.kind === "not")
    return primaryConditionOwnsSource(condition.condition, source, negative, !negated, selected);
  if ("conditions" in condition) {
    if (!condition.conditions.length) return false;
    const owns = (child: MedicationCondition) => primaryConditionOwnsSource(child, source, negative, negated, selected);
    const conjunction = (condition.kind === "all") !== negated;
    return conjunction ? condition.conditions.some(owns) : condition.conditions.every(owns);
  }
  const negativeLeaf = negated !== (condition.kind === "state" && !condition.expected);
  return negative === negativeLeaf && normalizedInstructionSurface(condition.text) === source &&
    (!selected || samePrimaryConditionOccurrence(condition, selected, negative !== negated));
}

function sameAuthoredInstructionConditionScope(
  left: CanonicalInstructionRelation | undefined, right: CanonicalInstructionRelation | undefined
): boolean {
  // A selected antecedent can govern several actions, including an action
  // with its own nested condition. Its authored range identifies that scope.
  return Boolean(left?.condition && right?.condition &&
    left.fromActionIndex === undefined && right.fromActionIndex === undefined &&
    left.span && right.span && left.span.start < left.span.end &&
    left.kind === right.kind && left.span.start === right.span.start && left.span.end === right.span.end);
}

/** Only the same coded finding supplies the realizer's registered finite form. */
/** The selected Coding may be the only source of a qualified finding.
 * Repeated entries must agree on the label, even across coding systems. */
export function conditionDisplayTranslation(condition: AdviceArgument, locale: string): string | undefined {
  if (condition.text.trim() || condition.normalized?.trim()) return undefined;
  const first = condition.coding ?? condition.codings?.[0];
  if (!first) return undefined;
  let translated = localizedValue(first.i18n, locale)?.trim();
  let missing = !translated, sameFinding = Boolean(first.code);
  for (const entry of condition.codings ?? []) {
    if (entry === first) continue;
    if (entry.display?.trim() !== first.display?.trim()) return undefined;
    if (!codingEquivalent(first, entry) || first.version !== entry.version) sameFinding = false;
    const wording = localizedValue(entry.i18n, locale)?.trim();
    if (!wording) missing = true;
    else if (translated && translated !== wording) return undefined;
    else translated = wording;
  }
  return missing && !sameFinding ? undefined : translated || undefined;
}

export function codedInstructionConditionDefinition(condition: AdviceArgument) {
  // Only a single unlabelled finding can supply registered wording. Equivalent
  // repetitions are harmless, but another code or display prevents selection.
  if (!condition.text.trim() && !condition.normalized?.trim()) {
    const coding = condition.coding ?? condition.codings?.[0];
    if (!coding?.code || coding.display?.trim()) return undefined;
    const system = codingSystemWithSnomedDefault(coding);
    if (system === undefined) return undefined;
    if (condition.codings) {
      for (const entry of condition.codings) {
        if (entry.display?.trim() || codingSystemWithSnomedDefault(entry) !== system || entry.code !== coding.code)
          return undefined;
      }
    }
    return findSymptomDefinitionByCoding(system, coding.code);
  }
  const definition = condition.coding && resolveSymptomDefinition(condition.normalized ?? condition.text);
  return definition && codingEquivalent(definition.coding, condition.coding) ? definition : undefined;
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
  condition: CanonicalInstructionCondition, locale: string, displayedWording: string | undefined = undefined
): boolean {
  // A distinct measurement translation can carry the observation name or
  // the entire comparison. Compare the chosen label, not the source scalar.
  // Reuse the exact displayed suffix even for a translated, qualified name
  // outside the observation lexicon. This never determines a cutoff.
  if (!("operator" in condition) && condition.measurement &&
      measurementTextTranslation(condition, locale)) {
    const label = displayedWording ?? localizedValue(condition.i18n, locale);
    if (!label) return false;
    if (label.trim().endsWith(measurementComparisonSuffix(condition.measurement))) return true;
    displayedWording = label;
  }
  return measurementWordingExtent(condition, locale, displayedWording) !== undefined;
}

function measurementWordingExtent(
  condition: CanonicalInstructionCondition, locale: string, displayedWording: string | undefined
): "complete" | "leading" | undefined {
  if ("operator" in condition || !condition.measurement) return undefined;
  const supplied = (displayedWording ?? localizedValue(condition.i18n, locale))?.trim();
  if (!supplied) return undefined;
  const selected = condition.measurement;
  const sameMeasurement = (value: typeof selected): boolean =>
    value.name === selected.name.toLowerCase() && value.operation === selected.operation &&
    value.value === selected.value && value.unit === selected.unit;
  const measurementSource = (displayedWording ?? selected.text)?.trim();
  if (measurementSource && (displayedWording !== undefined || selectedConditionCoversMeasurementSource(condition))) {
    // The existing typed renderer also covers complete observation names and units
    // outside the registered grammar, without retaining extra authored wording.
    if (measurementSource === realizeMedicationMeasurement(selected)) return "complete";
    // A complete source may retain a trailing qualifier. Its leading comparison
    // still has to denote the selected measurement; a qualitative label cannot.
    const sourceLexicon = medicationConditionLexicalFeatures(inferMedicationLocale(measurementSource));
    let end = measurementSource.length;
    while (end > 0) {
      const prefix = measurementSource.slice(0, end);
      const complete = sourceLexicon.measurement.exec(prefix);
      if (complete?.index === 0 && complete[0].length === prefix.length) {
        const expression = medicationConditionAtomLexeme(prefix, sourceLexicon).expression;
        if (expression?.kind === "predicate" && expression.value.kind === "measurement") {
          if (sameMeasurement(expression.value))
            return trimSemanticText(measurementSource.slice(end)) ? "leading" : "complete";
          // Do not discard a mismatching unit or value by trying a shorter reading.
          break;
        }
      }
      // A qualifier may start at punctuation without an intervening space.
      // Never split a decimal or accept a prefix of a longer unit.
      do {
        end--;
      } while (end > 0 && !/\s/u.test(prefix[end]) &&
        !(/[,;:!?.]/u.test(prefix[end]) && !/\d/u.test(prefix[end + 1])));
      while (end > 0 && /\s/u.test(prefix[end - 1])) end--;
    }
  }
  const lexicon = medicationConditionLexicalFeatures(locale);
  const complete = lexicon.measurement.exec(supplied);
  if (complete?.index !== 0 || complete[0].length !== supplied.length) return undefined;
  const expression = medicationConditionAtomLexeme(supplied, lexicon).expression;
  return expression?.kind === "predicate" && expression.value.kind === "measurement" &&
    sameMeasurement(expression.value) ? "complete" : undefined;
}

function conditionBodyHasAspect(body: string, aspect: "persists" | "worsens", locale: string): boolean {
  const adapter = getInstructionActionLocaleAdapter(locale);
  return aspect === "persists" ? adapter.parseConditionPersistence(body).persists
    : Boolean(adapter.parseConditionWorsening?.(body));
}

function conditionPredicateBody(condition: CanonicalInstructionCondition, body: string, locale: string): string {
  if ("operator" in condition || !condition.aspect) return body;
  const adapter = getInstructionActionLocaleAdapter(locale);
  return condition.aspect === "persists" ? adapter.parseConditionPersistence(body).body
    : adapter.parseConditionWorsening?.(body) ?? body;
}

function qualifyConditionAspect(
  body: string | undefined, condition: CanonicalInstructionCondition, locale: string, retainSourceWording = false
): string | undefined {
  if (!body || "operator" in condition || !condition.aspect || conditionBodyHasAspect(body, condition.aspect, locale)) return body;
  const adapter = getInstructionActionLocaleAdapter(locale);
  return condition.aspect === "persists" ? adapter.renderConditionBody(body, undefined, true)
    : adapter.renderConditionWorsening?.(body) || (retainSourceWording ? condition.text.trim() : undefined);
}

export function realizeCodedCondition(condition: CanonicalInstructionCondition, locale: string, words?: CourseLanguage,
  retainSourceWording = false): string | undefined {
  const adapter = getInstructionActionLocaleAdapter(locale);
  if ("operator" in condition) {
    if (!words && !adapter.joinConditionOperands) return undefined;
    const parts: string[] = [];
    for (const operand of condition.operands) {
      const text = realizeCodedCondition(operand, locale, words, retainSourceWording);
      if (!text) return undefined;
      parts.push("operator" in operand && operand.operator !== condition.operator ? "(" + text + ")" : text);
    }
    if (words) return condition.operator === "not" ? words.notPrefix + "(" + parts[0] + ")"
      : parts.join(condition.operator === "all" ? words.allSeparator : words.anySeparator);
    return adapter.joinConditionOperands!(condition.operator, parts);
  }
  if (condition.measurement) {
    const supplied = localizedValue(condition.i18n, locale);
    // The aspect qualifies the complete comparison, including any supplied
    // label. A locale may already express the aspect in that same wording.
    const qualified = (body: string) => qualifyConditionAspect(body, condition, locale, retainSourceWording);
    if (supplied && measurementConditionWordingCovered(condition, locale)) return qualified(supplied);
    const translated = measurementTextTranslation(condition, locale);
    if (translated) {
      let observation = translated;
      if (!measurementConditionWordingCovered(condition, locale, translated)) {
        const comparison = !usesNativeMeasurementComparison(adapter)
          ? adapter.renderConditionMeasurement?.(condition.measurement, condition.normalized, false)?.trim()
          : undefined;
        observation = comparison ? joinLocalizedTokens(locale, [translated, "(" + comparison + ")"])
          : translated + measurementComparisonSuffix(condition.measurement);
      }
      return qualified(supplied && supplied !== translated
        ? joinLocalizedTokens(locale, [supplied, "(" + observation + ")"]) : observation);
    }
    const measured = (supplied && selectedConditionCoversMeasurementSource(condition)
      ? adapter.renderConditionMeasurement?.(condition.measurement, condition.normalized, false)
      : adapter.renderConditionMeasurement?.(condition.measurement, condition.normalized))?.trim();
    if (!measured) {
      // A locale can omit the optional measurement renderer. Its qualitative
      // label still needs the supplied comparison, exactly once.
      const retained = supplied || (retainSourceWording &&
        (condition.text?.trim() || condition.normalized?.trim() || condition.measurement.text?.trim()));
      if (retained && measurementConditionWordingCovered(condition, locale, retained)) return qualified(retained);
      const comparison = realizeMedicationMeasurement(condition.measurement, words ?? resolveCourseLanguage(locale));
      return qualified(retained ? joinLocalizedTokens(locale, [retained, "(" + comparison + ")"]) : comparison);
    }
    return qualified(supplied && supplied !== measured
      ? joinLocalizedTokens(locale, [supplied, "(" + measured + ")"]) : measured);
  }
  const counted = condition.quantity && adapter.renderCountedAdviceSituation?.(condition);
  if (counted) return counted;
  const selectedForm = localizedValue(condition.i18n, locale) ?? conditionDisplayTranslation(condition, locale);
  const definition = codedInstructionConditionDefinition(condition);
  const registeredForm = definition ? localizedValue(definition.conditionI18n, locale) : undefined;
  // The selected finite condition form is not the nominal that an aspect
  // modifies. Recover that registered noun only for the same coded finding
  // and exact retained form; independently supplied wording stays selected.
  const base = definition && (registeredForm !== undefined && selectedForm === registeredForm ||
      selectedForm === undefined && !condition.text.trim() && !condition.normalized?.trim())
    ? localizedValue(definition.i18n, locale) ?? definition.text ?? translatedArgumentConcept(condition, locale)
    : translatedArgumentConcept(condition, locale);
  const text = adapter.renderConditionBody(base,
    condition.aspect === "worsens" ? undefined : selectedForm ?? registeredForm, condition.aspect === "persists");
  return condition.aspect === "worsens"
    ? adapter.renderConditionWorsening?.(text) || (retainSourceWording ? condition.text.trim() : undefined)
    : text;
}


function conditionHasRequestedWording(condition: CanonicalInstructionCondition, locale: string): boolean {
  if (!("operator" in condition)) return localizedValue(condition.i18n, locale) !== undefined ||
    Boolean(conditionDisplayTranslation(condition, locale)) ||
    Boolean(condition.measurement && measurementTextTranslation(condition, locale));
  for (const operand of condition.operands) {
    if (conditionHasRequestedWording(operand, locale)) return true;
  }
  return false;
}


/** An alternative cue can refer back to a distinct, earlier predicate. */
function boundAlternativeCue(relation: SelectedInstructionCondition): boolean {
  const condition = relation.condition;
  return Boolean(relation.text && relation.alternativeCue && (relation.kind === AdviceRelation.Unless || relation.kind === AdviceRelation.If) &&
    !relation.conditionTiming && relation.span && condition?.span &&
    condition.span.end <= relation.span.start &&
    relation.span.end - relation.span.start === relation.text.length);
}

/** A separately owned time does not authorize a partial predicate to replace
 * an authored qualifier. The realizer and wording audit share this decision. */
export function instructionConditionRetainsAuthoredQualifier(
  relation: SelectedInstructionCondition, sourceLocale: string, targetLocale: string
): boolean {
  const condition = relation.condition;
  if (retainedCompoundWording(condition, sourceLocale)) {
    // Only a complete relation can license the repeated head. This
    // proves translation coverage, not that the action may be omitted.
    const span = relation.span, body = condition?.span, text = relation.text;
    if (!condition || !body || !span || !text || !condition.text || relation.kind !== AdviceRelation.If ||
        relation.restrictive || relation.alternativeCue || relation.conditionTiming ||
        text.length !== span.end - span.start || body.start <= span.start || body.end > span.end ||
        text.slice(body.start - span.start, body.end - span.start) !== condition.text ||
        conditionRelationBody(text, relation.kind) !== condition.text) return true;
    const lead = text.slice(0, body.start - span.start).trim().toLowerCase();
    return resolveActionRelationSurface(lead) !== relation.kind ||
      !selectedConditionCoversBody(condition, condition.text, sourceLocale, lead);
  }
  if (!relation.text || !condition) return false;
  // A bound alternative names its earlier predicate without repeating it.
  // Only the selected cue itself may yield to the complete translated guard.
  if (boundAlternativeCue(relation)) return false;
  // A comparison that owns only part of the condition cannot translate its
  // remaining qualification. A supplied complete condition label still can.
  if (!("operator" in condition) && condition.measurement?.text?.trim() && condition.text?.trim() &&
      !localizedValue(condition.i18n, targetLocale) && !selectedConditionCoversMeasurementSource(condition) &&
      measurementWordingExtent(condition, sourceLocale, condition.text) === "leading") return true;
  // Only a complete selected predicate can replace the authored body.
  // Incomplete imports and extra qualifications retain the entire phrase.
  if (relation.restrictive && relation.kind === AdviceRelation.If) {
    const span = relation.span, body = condition.span;
    return !span || !body || relation.conditionTiming !== undefined ||
      !("operator" in condition) && !condition.coding?.code ||
      span.end - span.start !== relation.text.length || body.end !== span.end || body.start <= span.start ||
      !selectedConditionCoversBody(condition, relation.text.slice(body.start - span.start), sourceLocale);
  }
  // With no predicate or timing ranges, only the complete selected
  // condition body can discharge the source wording of this relation.
  if (!("operator" in condition) && (!relation.conditionTiming ||
      (condition.measurement || !condition.span) && !relation.conditionTiming.span)) {
    const span=relation.span,predicate=condition.span;
    // An original guard marker may also be an ordinary temporal preposition.
    // On a selected guard, its exact registered marker AND entire chosen
    // atomic predicate can license translation; never use a partial noun,
    // an intervening qualifier, or a conflicting imported relation kind.
    if (span && predicate && !relation.conditionTiming && !condition.measurement && !condition.aspect &&
        span.end===predicate.end && span.start<predicate.start &&
        relation.text.length===span.end-span.start &&
        relation.text.slice(predicate.start-span.start)===condition.text) {
      const lead=medicationGuardLeadLexeme(relation.text,true,medicationConditionLexicalFeatures(sourceLocale),"prefix");
      if (lead?.start===0 && lead.end<=predicate.start-span.start && !relation.text.slice(lead.end,predicate.start-span.start).trim() &&
          (lead.marker==="unless"?AdviceRelation.Unless:AdviceRelation.If)===relation.kind &&
          (lead.marker==="only-if")===!!relation.restrictive) return false;
    }
    const body = conditionRelationBody(relation.text, relation.kind);
    return Boolean(body && !selectedConditionCoversBody(condition, body, sourceLocale));
  }
  return !selectedConditionCoversRelationSource(relation, sourceLocale);
}

function instructionConditionHasMeasurement(condition: CanonicalInstructionCondition): boolean {
  if (!("operator" in condition)) return condition.measurement !== undefined;
  for (const operand of condition.operands)
    if (instructionConditionHasMeasurement(operand)) return true;
  return false;
}

/** The measured condition and its audit select the same complete Activity.
 * A registered head cannot translate an extra authored qualification. */
export function measuredConditionActivityAnchor(timing: AdviceArgument, locale: string) {
  if (timing.role !== AdviceArgumentRole.Activity || timing.authoredPhrase || !timing.quantity ||
      timing.quantity.value === undefined && timing.quantity.range?.low === undefined &&
        timing.quantity.range?.high === undefined ||
      !getQuantityDurationUnit(timing.quantity) ||
      (timing.relation !== AdviceRelation.Before && timing.relation !== AdviceRelation.After)) return undefined;
  const selected = localizedValue(timing.i18n, locale) ??
    (timing.normalized ? localizedTimeArgument(timing.normalized, locale) : undefined);
  if (selected !== undefined) return { text: selected, retained: false };
  const source = timing.text || translatedArgumentConcept(timing, locale);
  const activity = !source && !timing.coding && timing.conceptId
    ? getMedicationInstructionConcept(timing.conceptId)
    : instructionConceptDefinitionForWording(source, timing.coding);
  if (activity?.role === AdviceArgumentRole.Activity) {
    const label = localizedValue(activity.i18n, locale) ??
      (baseLanguageTag(locale) === "en" ? activity.display : undefined);
    if (label !== undefined) return { text: label, retained: false };
  }
  return { text: source, retained: Boolean(source) };
}

function realizeConditionTiming(timing: AdviceArgument, sourceLocale: string, locale: string): string | undefined {
  const anchor = measuredConditionActivityAnchor(timing, locale);
  if (anchor && timing.quantity && timing.relation) {
    return joinLocalizedTokens(locale, [
      translatedQuantity(timing.quantity, locale),
      localizeAdviceRelation(timing.relation, locale, "temporal") ?? timing.relation,
      anchor.text
    ]);
  }
  return realizeTimeArgument({ locale, selectedTime: timing,
    timeRelation: timing.relation, time: qualifiedConditionTime(timing, sourceLocale, locale)?.anchor ??
      translatedArgument(timing, locale) });
}

/** Compare only the displayed guard against the selected measurement.
 * Retaining the predicate's source span is not comparison coverage. */
function missingGuardMeasurement(
  relation: SelectedInstructionCondition, body: string | undefined,
  wordingLocale: string, targetLocale: string
): string | undefined {
  const condition = relation.condition;
  if (!condition || !instructionConditionHasMeasurement(condition)) return undefined;
  if ("operator" in condition) {
    const coverage = body && conditionGuardCoverage(condition, body, wordingLocale, false, true);
    if (coverage && coverage.wording && coverage.aspects) return undefined;
    const measured = realizeCodedCondition(condition, targetLocale);
    return measured !== body ? measured : undefined;
  }
  // The bound cue points back to the positive test. Appending that test
  // to the alternative would put it on the opposite instruction.
  // This dependency belongs to the cue and predicate. A procedural
  // consequent has no medication nominal to bind.
  if (boundAlternativeCue(relation) && condition.text &&
      measurementConditionWordingCovered(condition, wordingLocale, condition.text)) return undefined;
  const coverage = body && conditionGuardCoverage(condition, body, wordingLocale, false, true);
  if (coverage && coverage.wording && coverage.aspects) return undefined;
  if (condition.aspect) return realizeCodedCondition(condition, targetLocale);
  return getInstructionActionLocaleAdapter(targetLocale).renderConditionMeasurement?.(
    condition.measurement!, condition.normalized, false)?.trim() ||
    realizeMedicationMeasurement(condition.measurement!, resolveCourseLanguage(targetLocale));
}

function guardTimeRemainder(
  relation: SelectedInstructionCondition, wording: string | undefined, sourceLocale: string, locale: string
): string | undefined {
  const timing = relation.conditionTiming;
  if (!timing || !wording) return undefined;
  if (timing.span && relation.span && wording === relation.text &&
      timing.span.start >= relation.span.start && timing.span.end <= relation.span.end) return "";
  return conditionTimeSuffix(wording, timing, locale, false, sourceLocale)?.remainder;
}

// A relation can carry a different language from the graph default.
// Require the exact registered lead and the entire selected predicate.
// Keep measured, coordinated and independently qualified wording intact.
function selectedConditionLanguage(
  relation: SelectedInstructionCondition, label: string, locale: string, language: string
): string | undefined {
  const atom = relation.condition, extent = relation.span;
  if (!extent || !atom || "operator" in atom || !atom.span || !atom.text || atom.measurement ||
      relation.conditionTiming || relation.restrictive || relation.alternativeCue ||
      atom.span.start <= extent.start || atom.span.end > extent.end ||
      label.slice(atom.span.start - extent.start) !== atom.text) return;
  const lead = label.slice(0, atom.span.start - extent.start).trim().toLowerCase();
  const labels = getAdviceRelationDefinition(relation.kind)?.realization;
  if (!lead || !labels || localizedValue(labels, locale)?.toLowerCase() === lead ||
      hasRegisteredConditionWording(locale) || hasRegisteredAdviceWording(locale)) return;
  for (const key in labels) {
    if (baseLanguageTag(key) !== language && localizedValue(labels, key)?.toLowerCase() === lead &&
        !hasRegisteredConditionWording(key)) return key;
  }
}

/** A translation on the aggregate owns the entire selected alternative or
 * conjunction. It cannot absorb a separate edge qualification or time. */
export function translatedCompoundBody(
  relation: SelectedInstructionCondition, sourceLocale: string, locale: string
): string | undefined {
  const condition = relation.condition;
  if (!condition || !("operator" in condition) || condition.operator === "not" || !condition.text ||
      !condition.sourceExtensions || relation.conditionTiming || relation.alternativeCue) return;
  const field = condition.sourceExtensions.find(entry => entry.url === "text" && entry.valueString === condition.text);
  const label = getPrimitiveTranslation(field?._valueString, locale)?.trim();
  if (!label) return;
  const body = condition.text.trim();
  if (!body || relation.text && conditionRelationBody(relation.text, relation.kind) !== body ||
      !selectedConditionCoversBody(condition, body, sourceLocale) ||
      instructionConditionHasMeasurement(condition) && !conditionOperandsCoverBody(condition, body, sourceLocale, true)) return;
  return label;
}

function localizeConditionRelationText(
  relation: SelectedInstructionCondition,
  sourceLocale: string,
  targetLocale: string,
  selectedInlineBody?: string,
  preposed = false
): string | { authored: string } | undefined {
  const targetAdapter = getInstructionActionLocaleAdapter(targetLocale);
  // The antecedent owns the complete prior predicate. Its opposite branch
  // owns the actual Else cue, not a second copy of that predicate's wording.
  if(selectedInlineBody===undefined && boundAlternativeCue(relation))
    return resolveCourseLanguage(targetLocale).otherwise ?? relation.text;
  const translated = selectedInlineBody === undefined && translatedCompoundBody(relation, sourceLocale, targetLocale);
  if (translated) {
    const lead = relation.restrictive && relation.kind === AdviceRelation.If
      ? resolveCourseLanguage(targetLocale).onlyIf : localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind;
    const condition = relation.condition!;
    const comparisons = instructionConditionHasMeasurement(condition);
    const coverage = conditionGuardCoverage(condition, translated, targetLocale, true, comparisons);
    const missing = !coverage.aspects || comparisons && !coverage.wording
      ? realizeCodedCondition(condition, targetLocale) : undefined;
    return targetAdapter.joinConditionLead(lead, missing && missing !== translated
      ? joinLocalizedTokens(targetLocale, [translated, "(" + missing + ")"]) : translated);
  }
  const node = selectedInlineBody === undefined && retainedCompoundWording(relation.condition, sourceLocale);
  let text = selectedInlineBody === undefined ? trimSemanticText(relation.text ?? "")
    : targetAdapter.joinConditionLead(localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind, selectedInlineBody);
  if (node) {
    const edge = text && conditionRelationBody(text, relation.kind);
    if (!text) {
      const lead = relation.restrictive && relation.kind === AdviceRelation.If
        ? resolveCourseLanguage(targetLocale).onlyIf : localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind;
      text = targetAdapter.joinConditionLead(lead, node);
    } else if (edge && node !== edge && node.startsWith(edge) && text.endsWith(edge)) {
      // Keep the exact lead, including any explicit restriction.
      text += node.slice(edge.length);
    } else if (!edge || !edge.includes(node)) {
      // Separate edge and node qualifications may both be clinically relevant.
      text = joinLocalizedTokens(targetLocale, [text, "(" + node + ")"]);
    }
  }
  if (!text && !relation.condition) return undefined;
  if (relation.alternativeCue && relation.kind === AdviceRelation.Unless && !relation.condition &&
      !relation.conditionTiming && selectedInlineBody === undefined) {
    return resolveCourseLanguage(targetLocale).otherwise ?? text;
  }
  const targetLanguage = baseLanguageTag(targetLocale) ?? targetLocale.toLowerCase();
  const sourceLanguage = selectedInlineBody !== undefined ? targetLanguage
    : baseLanguageTag(sourceLocale) ?? sourceLocale.toLowerCase();
  // The relation owns its complete wording; a separately selected timing
  // daughter adds to that wording rather than replacing it with a partial leaf.
  const timing = relation.conditionTiming;
  const wordingLocale = selectedInlineBody === undefined ? sourceLocale : targetLocale;
  const remainder = timing && guardTimeRemainder(relation, text, sourceLocale, wordingLocale);
  // A retained qualifier still needs every independent guard daughter.
  if (text && (sourceLanguage === targetLanguage || sourceLanguage === targetAdapter.locale &&
      (!relation.condition || !conditionHasRequestedWording(relation.condition, targetLocale)) ||
      instructionConditionRetainsAuthoredQualifier(relation, sourceLocale, targetLocale))) {
    const separateTiming = timing && (remainder ?? realizeConditionTiming(timing, sourceLocale, targetLocale));
    const retained = separateTiming ? joinLocalizedTokens(targetLocale, [text, separateTiming]) : text;
    const condition = relation.condition;
    if (condition && instructionConditionHasAspect(condition)) {
      // Prove the predicate independently of its already selected final Time.
      const suffix = timing && conditionTimeSuffix(text, timing, wordingLocale, false, sourceLocale);
      const spanStart = timing?.span && relation.span && text === relation.text &&
        timing.span.end === relation.span.end && relation.span.end - relation.span.start === text.length
        ? timing.span.start - relation.span.start : undefined;
      const prefix = text.slice(0, suffix?.start ?? spanStart).trim();
      const body = conditionRelationBody(prefix, relation.kind) ?? prefix;
      const comparisons = instructionConditionHasMeasurement(condition);
      const marker = prefix.endsWith(body) ? prefix.slice(0, prefix.length - body.length).trim().toLowerCase() : "";
      const coverage = conditionGuardCoverage(condition, body, wordingLocale, selectedInlineBody !== undefined, comparisons,
        marker && resolveActionRelationSurface(marker) === relation.kind ? marker : undefined);
      if (coverage.aspects && (!comparisons || coverage.wording)) return retained;
      if (!("operator" in condition) && condition.measurement && !coverage.aspects) {
        const qualified = coverage.wording ? qualifyConditionAspect(body, condition, targetLocale)
          : realizeCodedCondition({ ...condition, i18n: { ...condition.i18n, [targetLocale]: body } }, targetLocale);
        if (qualified) return retained.replace(body, () => qualified);
      }
      const missing = realizeCodedCondition(condition, targetLocale);
      if (missing && missing !== body) return joinLocalizedTokens(targetLocale, [retained, "(" + missing + ")"]);
    }
    if (selectedInlineBody !== undefined || !condition) return retained;
    const body = conditionRelationBody(text, relation.kind);
    const measured = missingGuardMeasurement(relation, body, wordingLocale, targetLocale);
    if (!measured) return retained;
    // The comparison belongs inside its selected predicate, before the
    // action it governs. Preserve independent opaque wording below.
    if (preposed && body && !("operator" in condition))
      return joinLocalizedTokens(targetLocale, [retained, "(" + measured + ")"]);
    // The selected authored sentence remains intact. Its live comparison
    // is additional wording, never a replacement for that sentence.
    return joinLocalizedTokens(targetLocale, [
      /[.!?]$/u.test(retained) ? retained : retained + ".", "(" + measured + ")"
    ]);
  }
  const predicate = relation.condition && realizeCodedCondition(relation.condition, targetLocale, undefined,
    sourceLanguage === targetLanguage);
  if (predicate) {
    const missingTime = timing && (conditionTimeSuffix(predicate, timing, targetLocale, false, sourceLocale)?.remainder ??
      realizeConditionTiming(timing, sourceLocale, targetLocale));
    const body = missingTime ? joinLocalizedTokens(targetLocale, [predicate, missingTime]) : predicate;
    const lead = relation.restrictive && relation.kind === AdviceRelation.If
      ? resolveCourseLanguage(targetLocale).onlyIf : localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind;
    return targetAdapter.joinConditionLead(lead, body);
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
    }
  }
  const separateTiming = timing && (remainder ?? realizeConditionTiming(timing, sourceLocale, targetLocale));
  if (body) {
    const lead = localizeAdviceRelation(relation.kind, targetLocale) ?? relation.kind;
    return targetAdapter.joinConditionLead(lead,
      separateTiming ? joinLocalizedTokens(targetLocale, [body, separateTiming]) : body);
  }
  // Authored wording retains its source language while the actual separate Time is consumed once.
  return text ? { authored: separateTiming ? joinLocalizedTokens(targetLocale, [text, separateTiming]) : text } : undefined;
}

/** A graph condition whose primary action is rendered by the clause formatter. */
export interface InstructionGraphPrimaryCondition {
  text: string;
  position: "pre" | "post";
  start: number;
  imperative: boolean;
  /** The selected target describes an effect. */
  effect?: true;
  /** Present only when this condition retains untranslated source wording. */
  sourceLocale?: string;
}

function inlineConditionRelationCoversArgument(
  relation: SelectedInstructionCondition, argument: AdviceArgument, kind: AdviceRelation | undefined
): boolean {
  if (kind === undefined || relation.kind !== kind) return false;
  if (relation.text?.trim()) return conditionRelationBody(relation.text, kind) === argument.text.trim();
  // On a textless edge the relation is carried by the edge itself. Only an
  // identical selected leaf can discharge the inline occurrence.
  const leaf = relation.condition;
  // The aspect on the selected edge applies to this same finding.
  if (!leaf || "operator" in leaf || leaf.measurement ||
      leaf.relation !== undefined && leaf.relation !== kind) return false;
  return sameAdviceArgumentMeaning(argument, { ...leaf, relation: argument.relation,
    sourceRelationCoding: argument.sourceRelationCoding });
}

/** Copy the complete authored group, including its connector, without assigning
 * a Boolean operator from equal relation labels. Spans or unique exact anchors
 * locate the selected arguments; they do not reinterpret the intervening words. */
function inlineConditionGroupSource(
  group: readonly AdviceArgument[], frame: AdviceFrame, sourceText?: SourceView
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

/** Only suppress the copy on an unlabelled edge when its selected
 * operands exhaust the authored group in order. The tree supplies the
 * operator. Source spans only verify that no extra wording is lost. */
function selectedInlineOperandsCoverSource(
  condition: CanonicalInstructionCondition | undefined, group: readonly AdviceArgument[],
  kind: AdviceRelation, body: string
): boolean {
  if (!condition || !("operator" in condition) || condition.operator === "not" ||
      condition.operands.length !== group.length || !group[0].span) return false;
  const offset = group[0].span.start;
  const connector = condition.operator === "any" ? "disjunction" : "conjunction";
  let end = 0;
  for (let i = 0; i < group.length; i++) {
    const leaf = condition.operands[i], argument = group[i], span = argument.span;
    if (!span || "operator" in leaf || leaf.aspect || leaf.measurement ||
        leaf.relation !== undefined && leaf.relation !== kind ||
        leaf.span && (leaf.span.start !== span.start || leaf.span.end !== span.end) ||
        !sameAdviceArgumentMeaning(argument, { ...leaf, relation: argument.relation,
          sourceRelationCoding: argument.sourceRelationCoding })) return false;
    if (i && coordinationConnectorKind(body.slice(end, span.start - offset)) !== connector) return false;
    end = span.end - offset;
  }
  return end === body.length;
}

/** The selected inline occurrence groups are shared by realization and audit. */
function inlineInstructionConditionGroups(
  frame: AdviceFrame, relations?: readonly CanonicalInstructionRelation[],
  actionIndex?: number, sourceText?: SourceView
): InlineInstructionConditionGroup[] | undefined {
  if (frame.polarity !== AdvicePolarity.Negate) return undefined;
  const inheritedKind = frame.relation;
  let arguments_: AdviceArgument[] | undefined;
  for (const argument of frame.args) {
    if (argument.role !== AdviceArgumentRole.Free && argument.role !== AdviceArgumentRole.Condition) continue;
    if (!argument.text.trim()) {
      if (argument.role !== AdviceArgumentRole.Condition) continue;
      // A single coded finding can supply an entire trigger. With no words
      // connecting it to another operand, only an explicit edge owns the tree.
      const kind = argument.relation ?? inheritedKind;
      if (frame.args.some(other => other !== argument &&
          (other.role === AdviceArgumentRole.Free || other.role === AdviceArgumentRole.Condition) &&
          (other.relation ?? inheritedKind) === kind) ||
          actionIndex !== undefined && relations?.some(relation => relation.fromActionIndex === undefined &&
            relation.toActionIndex === actionIndex && relation.kind === kind &&
            (relation.condition || relation.text?.trim()))) continue;
    }
    (arguments_ ??= []).push(argument);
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
          : authoredBody !== undefined && relation.kind === kind &&
            (relation.text?.trim()
              ? normalizedInstructionSurface(conditionRelationBody(relation.text, kind) ?? "") ===
                normalizedInstructionSurface(authoredBody)
              : selectedInlineOperandsCoverSource(relation.condition, group, kind, authoredBody))))) continue;
    groups.push({ kind, arguments: group, ...(authoredBody === undefined ? {} : { authoredBody }) });
  }
  return groups.length ? groups : undefined;
}

/** An authored connector without a selected Boolean tree keeps source wording. */
export function instructionFrameRetainsAuthoredCondition(
  frame: AdviceFrame, relations?: readonly CanonicalInstructionRelation[],
  actionIndex?: number, sourceText?: SourceView, sourceLocale?: string, targetLocale?: string,
  graph?: CanonicalInstructionGraph
): boolean {
  const unresolved = unresolvedConditionSource(frame, sourceLocale ?? inferMedicationLocale(frame.sourceText, "en"));
  return Boolean(unresolved && (!targetLocale ||
      realizeAction(frame, targetLocale, false, undefined, undefined, true, undefined, undefined, graph) === unresolved)) ||
    (inlineInstructionConditionGroups(frame, relations, actionIndex, sourceText)
      ?.some(group => group.authoredBody !== undefined) ?? false);
}

/** A negated action's inline condition uses the same condition realizer as edges.
 * A corresponding selected edge retains its own source placement and wording. */
function inlineInstructionConditions(
  frame: AdviceFrame, sourceLocale: string, targetLocale: string,
  relations?: readonly CanonicalInstructionRelation[], actionIndex?: number, sourceText?: SourceView
): InstructionGraphPrimaryCondition[] | undefined {
  const groups = inlineInstructionConditionGroups(frame, relations, actionIndex, sourceText);
  if (!groups) return undefined;
  const conditions: InstructionGraphPrimaryCondition[] = [];
  for (const { kind, arguments: group, authoredBody } of groups) {
    if (group.length === 1 && !group[0].text.trim()) {
      const selected = instructionGraphCondition({ kind, condition: group[0], span: group[0].span },
        frame, sourceLocale, targetLocale);
      const unresolved = selected ?? instructionGraphCondition({ kind,
        text: getInstructionActionLocaleAdapter(targetLocale).joinConditionLead(
          localizeAdviceRelation(kind, targetLocale) ?? kind, resolveCourseLanguage(targetLocale).unspecified),
        span: group[0].span }, frame, targetLocale, targetLocale);
      if (unresolved) conditions.push(unresolved);
      continue;
    }
    const body = authoredBody ?? getAdviceLocaleAdapter(sourceLocale).joinArguments(group.map(arg => arg.text.trim()));
    if (!body) continue;
    const lead = localizeAdviceRelation(kind, sourceLocale) ?? kind;
    const relation: CanonicalInstructionRelation = { kind, toActionIndex: actionIndex ?? 0,
      text: getInstructionActionLocaleAdapter(sourceLocale).joinConditionLead(lead, body),
      ...(group.length === 1 && group[0].span ? { span: group[0].span } : {}) };
    let wordingLocale = sourceLocale;
    if (authoredBody) {
      relation.text = getInstructionActionLocaleAdapter(targetLocale).joinConditionLead(
        localizeAdviceRelation(kind, targetLocale) ?? kind, authoredBody);
      wordingLocale = targetLocale;
    } else {
      const selectedBodies = group.map(arg => localizedValue(arg.i18n, targetLocale));
      if (selectedBodies.every((value): value is string => Boolean(value))) {
        const selected = getAdviceLocaleAdapter(targetLocale).joinArguments(selectedBodies)!;
        relation.text = getInstructionActionLocaleAdapter(targetLocale).joinConditionLead(
          localizeAdviceRelation(kind, targetLocale) ?? kind, selected);
        wordingLocale = targetLocale;
      }
    }
    const condition = instructionGraphCondition(relation, frame, wordingLocale, targetLocale);
    if (condition) {
      if (authoredBody && baseLanguageTag(sourceLocale) !== baseLanguageTag(targetLocale))
        condition.sourceLocale = sourceLocale;
      conditions.push(condition);
    }
  }
  return conditions.length ? conditions : undefined;
}

/** A direct translation may change the preceding action or add another
 * instruction. Only the matched guard's own clause can realize its Time. */
function directTimedGuard(wording: string, relation: SelectedInstructionCondition, sourceLocale: string, locale: string) {
  const spaced = localeRealizationProfile(locale).tokenSeparator;
  function locate(guard: string) {
    const start = wording.indexOf(guard), end = start + guard.length;
    if (!guard || start <= 0 || start !== wording.lastIndexOf(guard) ||
        spaced && (!/\s/u.test(wording[start - 1]) ||
          end < wording.length && !/[\s,;.!?]/u.test(wording[end]))) return undefined;
    const tail = wording.slice(end);
    let limit = medicationGuardClauseBoundary(tail);
    // Use the registered connector surfaces without invoking a lexer or
    // action renderer a second time to test a possible display anchor.
    for (const token of scanSurfaceTokens(tail.slice(0, limit))) {
      const surface = token.lower;
      if (coordinationConnectorKind(surface) !== "unknown" || ACTION_SEQUENCE_MARKERS.has(surface) ||
          ACTION_SEQUENCE_RELATION_TOKENS.has(surface)) {
        limit = token.start;
        break;
      }
    }
    return { guard, suffix: tail.slice(0, limit).trim(), terminal: !opaqueTextIsMeaningful(tail.slice(limit)) };
  }
  const retained = relation.text && locate(trimSemanticText(relation.text));
  if (retained) return retained;
  const condition = relation.condition;
  // A supplied same-language row can keep the selected condition label
  // but shorten its surrounding words. Use this anchor only to establish
  // coverage of the guard's already selected Time in that row.
  const label = condition && !("operator" in condition) &&
    (localizedValue(condition.i18n, locale)?.trim() ||
      (baseLanguageTag(sourceLocale) === baseLanguageTag(locale) && condition.text?.trim()));
  const lead = label && localizeAdviceRelation(relation.kind, locale);
  return lead && label ? locate(lead + spaced + label) : undefined;
}

/** Source offsets locate the supplied row, but its translation may name
 * only a broad trigger. Count a finding only in its own guard clause. */
function directFindingSupplement(
  relation: SelectedInstructionCondition, target: AdviceFrame, sourceLocale: string, locale: string,
  row: string, guard: string | undefined, terminal: boolean
): string | undefined {
  const selected = instructionGraphCondition(relation, target, sourceLocale, locale)?.text;
  if (!selected) return undefined;
  // A translated action need not preserve the original surrounding
  // words. Its own selected verb can still delimit the guard.
  const verb = !guard && localizedValue(target.predicate.i18n, locale);
  const after = verb ? row.indexOf(verb) : -1;
  const lead = guard ?? (terminal ? row : row.slice(0, after > 0 ? after : medicationGuardClauseBoundary(row)));
  const actual = trimSemanticText(lead).toLowerCase();
  const expected = selected.trim().toLowerCase();
  // A single translated action may put its originally leading guard at
  // the end of the same clause. Match the entire selected condition and
  // the locale's join, even when the translation uses no token separator.
  if (actual === expected || !guard && (terminal || after === 0) &&
      actual.endsWith(localeRealizationProfile(locale).tokenSeparator + expected)) return undefined;
  const condition = relation.condition;
  if (!relation.conditionTiming && !relation.restrictive && condition && !("operator" in condition) && !condition.aspect) {
    const body = conditionRelationBody(actual, relation.kind);
    const alias = body && body !== actual && readDefaultSymptomDefinition(body);
    const coding = condition.coding ?? condition.codings?.[0];
    // Two different registered findings can share a code. A narrower
    // display needs the same named finding as the direct guard.
    if (alias && coding && codingEquivalent(alias.coding, coding)) {
      const display = coding.display?.trim();
      const named = display && readDefaultSymptomDefinition(display);
      if (!display || named && named.text === alias.text && codingEquivalent(named.coding, coding)) return undefined;
    }
  }
  return "(" + selected + ")";
}

/** Direct rows and replayed actions retain their own wording. Only a
 * terminal guard can accept a bare Time after the action. A leading
 * guard must keep its Time distinct from the intervening action. */
function coveredConditionSupplement(
  relation: SelectedInstructionCondition, target: AdviceFrame,
  sourceLocale: string, locale: string, wordingLocale: string,
  wording: string | undefined, terminal: boolean, direct?: ReturnType<typeof directTimedGuard>
): string | undefined {
  const timing = relation.conditionTiming;
  const remainder = timing && guardTimeRemainder(relation, wording, sourceLocale, wordingLocale);
  let time = timing && (remainder === undefined || direct && !direct.terminal
    ? realizeConditionTiming(timing, sourceLocale, locale) : remainder || undefined);
  // The translated clause can cover the exact selected Time even when the
  // action preceding it changed. A later instruction cannot cover it.
  if (time && direct?.suffix && direct.suffix.toLowerCase() === time.trim().toLowerCase()) time = undefined;
  const guardWording = direct?.guard ?? wording;
  const body = guardWording && conditionRelationBody(guardWording, relation.kind);
  const condition = relation.condition;
  // The selected Time cannot discharge an independent aspect on the guard.
  // Another finding with the same aspect cannot cover this selected finding.
  if (condition && instructionConditionHasAspect(condition)) {
    const suffix = timing && body ? conditionTimeSuffix(body, timing, wordingLocale, false, sourceLocale) : undefined;
    const predicate = suffix && body ? body.slice(0, suffix.start).trim() : body;
    const coverage = predicate && conditionGuardCoverage(condition, predicate, wordingLocale, true,
      instructionConditionHasMeasurement(condition));
    if (!coverage || !coverage.wording || !coverage.aspects) {
      const selected = "operator" in condition ? { ...condition, text: undefined } : condition;
      const guard = localizeConditionRelationText(
        { ...relation, condition: selected, text: undefined, conditionTiming: undefined }, sourceLocale, locale);
      if (typeof guard === "string" && guard)
        return "(" + (time ? joinLocalizedTokens(locale, [guard, time]) : guard) + ")";
    }
  }
  const measured = missingGuardMeasurement(relation, body, wordingLocale, locale);
  if (time && !(direct?.terminal ?? terminal)) {
    const guard = measured && !relation.restrictive
      ? getInstructionActionLocaleAdapter(locale).joinConditionLead(
        localizeAdviceRelation(relation.kind, locale) ?? relation.kind, measured)
      : instructionGraphCondition({ ...relation, conditionTiming: undefined }, target, sourceLocale, locale)?.text;
    if (guard) return "(" + joinLocalizedTokens(locale, [guard, time]) + ")";
  }
  const comparison = measured && "(" + measured + ")";
  return comparison && time ? joinLocalizedTokens(locale, [comparison, time]) : comparison ?? time;
}

/** A localized argument can supply the wording of the selected guard. */
function selectedInlineConditionBody(
  relation: SelectedInstructionCondition, target: AdviceFrame, targetLocale: string, sourceLocale?: string
): string | undefined {
  if (target.polarity === AdvicePolarity.Negate && relation.fromActionIndex === undefined) {
    for (const argument of target.args) {
      if (!argument.i18n || argument.role !== AdviceArgumentRole.Free && argument.role !== AdviceArgumentRole.Condition ||
          !inlineConditionRelationCoversArgument(relation, argument, argument.relation ?? target.relation)) continue;
      const selected = localizedValue(argument.i18n, targetLocale);
      if (selected) {
        const condition = relation.condition;
        // Only a matched trigger can share its inline and edge wording.
        // Preserve any qualifier already attached to the inline label,
        // otherwise use the wording supplied on the selected condition.
        const leaf = condition && !("operator" in condition) ? condition : undefined;
        if (leaf?.aspect && !leaf.measurement) {
          const adapter = getInstructionActionLocaleAdapter(targetLocale);
          // The localized label can already include both the aspect and
          // the selected Time. Test the finding independently of its suffix.
          const timing = relation.conditionTiming;
          const suffix = timing && conditionTimeSuffix(selected, timing, targetLocale, false, sourceLocale);
          const body = suffix?.start ? selected.slice(0, suffix.start).trim() : selected;
          const persists = leaf.aspect === "persists";
          if (persists ? adapter.parseConditionPersistence(body).persists : adapter.parseConditionWorsening?.(body))
            return selected;
          const qualified = persists ? adapter.renderConditionBody(body, undefined, true)
            : adapter.renderConditionWorsening?.(body);
          if (qualified) return suffix?.start
            ? joinLocalizedTokens(targetLocale, [qualified, selected.slice(suffix.start)]) : qualified;
          // Preserve the selected qualification even if only the source
          // language can express the deterioration.
          const source = conditionRelationBody(relation.text ?? "", relation.kind) ??
            (sourceLocale && sourceLocale !== targetLocale && realizeCodedCondition(leaf, sourceLocale, undefined, true));
          return source && !selected.includes(source)
            ? joinLocalizedTokens(targetLocale, [selected, "(" + source + ")"]) : selected;
        }
        if (leaf?.measurement) {
          const timing = relation.conditionTiming;
          const suffix = timing && conditionTimeSuffix(selected, timing, targetLocale, false, sourceLocale);
          const body = suffix?.start ? selected.slice(0, suffix.start).trim() : selected;
          // A matched comparison can retain its independently supplied
          // qualification. The common guard owner adds an absent aspect.
          if (conditionGuardCoverage(leaf, body, targetLocale, false, true).wording) return selected;
          return realizeCodedCondition(leaf, targetLocale);
        }
        const edge = leaf && !leaf.aspect && localizedValue(leaf.i18n, targetLocale)?.trim();
        return edge && !selected.includes(edge) ? edge : selected;
      }
    }
  }
  return undefined;
}

/** Audit only the same complete translated predicate used by the graph
 * realizer. A distinct qualification or measured anchor needs its own audit. */
export function inlineTranslationCoversCondition(
  graph: CanonicalInstructionGraph, relation: CanonicalInstructionRelation, locale: string
): boolean {
  const target = graph.actions[relation.toActionIndex], leaf = relation.condition;
  if (relation.administrationSource || relation.administrationTarget || !target ||
      target.polarity !== AdvicePolarity.Negate || !leaf || "operator" in leaf ||
      leaf.aspect || leaf.measurement || leaf.quantity || leaf.role !== AdviceArgumentRole.Condition ||
      leaf.relation && leaf.relation !== relation.kind || relation.restrictive || relation.alternativeCue ||
      !relation.text || !leaf.text?.trim() || conditionRelationBody(relation.text, relation.kind) !== leaf.text.trim() ||
      !localizedValue(getAdviceRelationDefinition(relation.kind)?.realization, locale) ||
      !selectedInlineConditionBody(relation, target, locale)) return false;

  const time = relation.conditionTiming;
  if (!time) return true;
  // A separately selected anchor must account for the entire source time,
  // including its own governor. A normalized code alone cannot do that.
  const span = relation.span, range = time.span, source = graph.sourceLocale;
  if (!span || !range || range.start < span.end || !source || !time.normalized ||
      time.role !== AdviceArgumentRole.Time || time.quantity || time.authoredPhrase ||
      time.i18n || time.relationAlternatives?.length ||
      time.relation !== AdviceRelation.Before && time.relation !== AdviceRelation.After ||
      graphSource(graph).slice(span.start, span.end) !== relation.text ||
      graphSource(graph).slice(range.start, range.end) !== time.text) return false;
  const lead = getAdviceRelationDefinition(time.relation)?.realization;
  return graphSource(graph).slice(span.end, range.start).trim() === localizedValue(lead, source) &&
    Boolean(localizedValue(lead, locale)) && time.text === registeredTimeArgument(time.normalized, source) &&
    Boolean(registeredTimeArgument(time.normalized, locale));
}

/** Resolve the same typed external relation for complete graph or scoped
 * instruction realization. Unknown condition wording stays source-preserved. */
function instructionGraphCondition(
  relation: SelectedInstructionCondition, target: AdviceFrame,
  sourceLocale: string, targetLocale: string, sourceReplayed = false
): InstructionGraphPrimaryCondition | undefined {
  if (!relation.text && !relation.condition) return undefined;
  if (sourceReplayed) {
    // Only the selected replay can cover a source-scoped edge. An argument
    // retained in the frame is not evidence that its canonical renderer used it.
    let sourceCovered = Boolean(relation.span && target.span.start <= relation.span.start &&
      relation.span.end <= target.span.end);
    if (!sourceCovered && !relation.span && target.relation === relation.kind) {
      const body = conditionRelationBody(relation.text ?? "", relation.kind);
      sourceCovered = Boolean(body && target.args.some(arg =>
        arg.role === AdviceArgumentRole.Free && arg.text.trim() === body));
    }
    if (sourceCovered) {
      const leaf = relation.condition;
      if (!relation.conditionTiming && !(leaf && (instructionConditionHasMeasurement(leaf) ||
          !("operator" in leaf) && leaf.aspect))) return undefined;
      const terminal = Boolean(relation.span && relation.span.end === target.span.end &&
        relation.span.start > target.span.start);
      const text = coveredConditionSupplement(relation, target, sourceLocale, targetLocale,
        sourceLocale, relation.text, terminal);
      return text ? {
        text, position: "post", start: target.span.end,
        ...(target.predicate.semanticClass === "effect" ? { effect: true as const } : {}),
        imperative: !target.modality && target.polarity !== AdvicePolarity.Negate
      } : undefined;
    }
  }
  const selectedInlineBody = selectedInlineConditionBody(relation, target, targetLocale, sourceLocale);
  if (!sourceReplayed && selectedInlineBody === undefined && relation.text && relation.condition &&
      conditionHasRequestedWording(relation.condition, targetLocale)) {
    const targetLanguage = baseLanguageTag(targetLocale);
    if (targetLanguage && targetLanguage === baseLanguageTag(sourceLocale) &&
        hasTranslatedActionArgument(target, targetLocale, targetLanguage)) {
      sourceLocale = selectedConditionLanguage(relation, trimSemanticText(relation.text), targetLocale, targetLanguage) ?? sourceLocale;
    }
  }
  const position = relation.span && relation.span.end <= target.span.start ? "pre" : "post";
  const localized = localizeConditionRelationText(relation, sourceLocale, targetLocale, selectedInlineBody,
    position === "pre");
  const text = typeof localized === "string" ? localized
    : localized?.authored ?? trimSemanticText(relation.text ?? "");
  return text ? {
    text,
    ...(typeof localized !== "string" ? { sourceLocale } : {}),
    position,
    start: relation.span?.start ?? target.span.end,
    ...(target.predicate.semanticClass === "effect" ? { effect: true as const } : {}),
    imperative: !target.modality && target.polarity !== AdvicePolarity.Negate
  } : undefined;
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
      const continuation = selectedConditionalContinuation(adapter, body, condition.imperative,
        condition.text, condition.effect);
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
  let actionIndices: number[] = [];
  if (instruction.frames?.length) {
    const selected = instruction.frames.map(frame => graph.actions.findIndex(action =>
      selectedAdviceFrameMatchesGraph(frame, action)));
    if (selected.every(index => index >= 0)) actionIndices = selected;
  }
  // This existing coded matcher retains its selected frame identity instead
  // of projecting it to a source string and finding that occurrence again.
  let codingProved = false;
  const firstFrame = instruction.frames?.[0];
  const templateFrames = !actionIndices.length && firstFrame && instruction.coding?.code && !instruction.evidence?.length
    ? buildAdditionalInstructionFramesFromCoding(instruction.coding.system ?? SNOMED_SYSTEM,
      instruction.coding.code, firstFrame.sourceText, firstFrame.span) : undefined;
  const onlyCodedTemplate = templateFrames && equalStructuredValues(instruction.frames, templateFrames);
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
    actionIndices = supporting.map(frame => graph.actions.indexOf(frame));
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
    representedFrames.some(frame => sameTypedWarning(frame, graph.actions[index]))) : [];
  return { actionIndices, representedActionIndices, codingProved };
}

interface InstructionAdviceBinding {
  instruction: CanonicalAdditionalInstructionExpr;
  actionIndices: number[];
  range?: TextRange;
  rowIndex: number;
  graphOwnsWording: boolean;
  /** Some authored daughters were already emitted by another course member. */
  partlyDisplayed?: true;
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

/** The directive constructor normalizes a single modal head in English
 * when its advice code cannot express the full warning. Its exact label
 * can follow the selected Action across locales. Additional authored
 * wording and a different row occurrence retain their own labels. */
function selectedModalWarningLabel(row: CanonicalAdditionalInstructionExpr, frame: AdviceFrame): boolean {
  if (!frame.modality || frame.force !== AdviceForce.Warning || frame.polarity !== AdvicePolarity.Negate ||
      frame.relation || frame.sourceRelationCoding || frame.predicate.semanticComponents?.length ||
      frame.args.length !== 1 || !frame.authoredOccurrenceId ||
      row.attachment !== "independent" || !row.coding?.code || !row.text || row.frames?.length !== 1 ||
      row.frames[0].authoredOccurrenceId !== frame.authoredOccurrenceId ||
      !selectedAdviceFrameMatchesGraph(row.frames[0], frame)) return false;
  const object = frame.args[0];
  if (object.role !== AdviceArgumentRole.Substance || !object.conceptId || object.relation ||
      object.quantity || object.components?.length || object.relationAlternatives?.length ||
      composedCodedAdviceActions(row.frames, row.coding)[0] !== row.frames[0] ||
      adviceTemplateRepresentedActions(row.frames, row.coding).length) return false;
  const definition = instructionActionDefinitionForRealization(frame);
  if (!definition || (frame.predicate.realizer ?? definition.realizer ?? "default") !== "default") return false;
  return matchesNativeNegatedWording({
    frame, locale: "en", definition, label: actionLabel(frame, "en", definition),
    selectedObject: object, substance: translatedArgumentConcept(object, "en"),
    translateArgumentConcept: argument => translatedArgumentConcept(argument, "en"),
    translateQuantity: quantity => translatedQuantity(quantity, "en")
  }, row.text);
}

/** The selected target and its own condition can anchor a complete
 * directive even when its wording occurs elsewhere in the same SIG. */
function selectedGuardedRange(
  graph: CanonicalInstructionGraph, edge: CanonicalInstructionRelation,
  source: SourceView, phrase: string
): TextRange | undefined {
  if (edge.fromActionIndex !== undefined || !edge.span ||
      !relationHasGrammarFeature(edge.kind, "conditionScope")) return undefined;
  const action = graph.actions[edge.toActionIndex];
  if (!action?.authoredOccurrenceId) return undefined;
  const start = Math.min(action.span.start, edge.span.start), end = Math.max(action.span.end, edge.span.end);
  if (source.slice(start, end).trim() === phrase) return { start, end };
  // A leading and a postposed condition can qualify the same Action.
  // Use only the typed edges on that occurrence. A clinical target
  // binding is independent of the source span of an advice row.
  if (!edge.condition || !edge.text || edge.text !== graphSource(graph).slice(edge.span.start, edge.span.end) ||
      end - start >= phrase.length) return undefined;
  for (const other of graph.relations ?? []) {
    if (other === edge || other.toActionIndex !== edge.toActionIndex || other.fromActionIndex !== undefined ||
        !other.span || !other.condition || !other.text || !relationHasGrammarFeature(other.kind, "conditionScope") ||
        other.text !== graphSource(graph).slice(other.span.start, other.span.end)) continue;
    const before = edge.span.end <= action.span.start ? edge.span : other.span;
    const after = before === edge.span ? other.span : edge.span;
    if (before.end > action.span.start || after.start < action.span.end ||
        source.slice(before.start, after.end).trim() !== phrase ||
        trimOpaqueSpan(graphSource(graph), before.end, action.span.start) ||
        trimOpaqueSpan(graphSource(graph), action.span.end, after.start)) continue;
    return { start: before.start, end: after.end };
  }
}

/** Repeated patient text has no unique row ID. Every occurrence must
 * be a complete guarded action. Coverage is still checked at emission. */
function repeatedGuardedPatientRanges(
  graph: CanonicalInstructionGraph, clause: CanonicalSigClause, source: SourceView, text: string,
  preferExplicitHold: boolean
): TextRange[] | undefined {
  if (!graph.relations?.length) return undefined;
  const phrase = text.trim().toLocaleLowerCase("en");
  if (!phrase) return undefined;
  let start = source.indexOf(phrase);
  if (start < 0 || source.indexOf(phrase, start + 1) === -1) return undefined;
  const selected = new Map<number, TextRange>();
  for (const edge of graph.relations) {
    const range = selectedGuardedRange(graph, edge, source, phrase);
    if (!range) continue;
    // A single administration predicate can express several withholding
    // decisions. It does not itself emit each separately authored directive.
    const withholding = sharedWithholdingWording(graph, edge.toActionIndex, clause);
    if (withholding && !(preferExplicitHold &&
        explicitHoldRelation(graph.actions[edge.toActionIndex], withholding) === edge)) return undefined;
    selected.set(range.start, range);
  }
  // A recipient-local graph has the complete authored source but only
  // this recipient's selected Actions. Other copies in the course do
  // not compete with the occurrence actually represented by this graph.
  const primaryIndex = graph.primaryOwnership?.administrationActionIndex;
  const primary = primaryIndex === undefined ? undefined : graph.actions[primaryIndex];
  let through = 0, from = source.length;
  // A standalone, completely represented action graph is also a recipient.
  // Its owned source spans travel with it even when FHIR has no clause span.
  const closedStandalone = !graph.primaryAdministrationSpan && graph.sourceProjectionVerified !== false &&
    graph.coverage?.complete && !graph.opaqueSpans?.length && selected.size > 0;
  if (primary?.authoredOccurrenceId && graph.primaryAdministrationSpan || closedStandalone) {
    for (const action of graph.actions) {
      if (!action.authoredOccurrenceId) return undefined;
      from = Math.min(from, action.span.start);
      through = Math.max(through, action.span.end);
    }
    for (const edge of graph.relations) if (edge.span) {
      from = Math.min(from, edge.span.start);
      through = Math.max(through, edge.span.end);
    }
  }
  const ranges: TextRange[] = [];
  while (start >= 0) {
    if (!through || start >= from && start + phrase.length <= through) {
      const range = selected.get(start);
      if (!range) return undefined;
      ranges.push(range);
    }
    start = source.indexOf(phrase, start + 1);
  }
  return ranges.length ? ranges : undefined;
}

// Complete the existing call-local binding; do not allocate another formatter row.
function completeInstructionAdviceWordingBinding(
  graph: CanonicalInstructionGraph, binding: InstructionAdviceWordingBinding,
  source: SourceView, locale: string
): void {
  const { instruction, codingProved } = binding;
  let { actionIndices } = binding;
  const selectedAdjunct = instruction.attachment === "administration" && Boolean(instruction.frames?.length) &&
    actionIndices.length === instruction.frames!.length && instruction.frames!.every((frame, index) =>
      frame.authoredOccurrenceId !== undefined &&
      frame.authoredOccurrenceId === graph.actions[actionIndices[index]].authoredOccurrenceId);
  const derivedQualifier = (codingProved || selectedAdjunct) && actionIndices.every(index =>
    !isInstructionGraphDisplayWarning(graph.actions[index]));
  const completeFrames = instructionHasCompleteFrameEvidence(instruction);
  let range = completeFrames && actionIndices.length === 1 ? graph.actions[actionIndices[0]].span
    : instructionSourceRange(graph, instruction.text, source);
  // A repeated fragment can still be located inside its selected
  // Action. An independently translated label has its own extent.
  if (!range && actionIndices.length === 1 && instruction.frames?.length === 1 && !instruction.coding?.code) {
    const action = graph.actions[actionIndices[0]], selected = instruction.frames[0];
    const label = localizedValue(instruction.i18n, locale);
    if (selected.authoredOccurrenceId !== undefined && selected.authoredOccurrenceId === action.authoredOccurrenceId &&
        selectedAdviceFrameMatchesGraph(selected, action)) {
      const { start, end } = action.span;
      const translated = label && label !== instruction.text;
      const local = !translated && instructionSourceRange(graph, instruction.text, source.slice(start, end));
      if (local) range = { start: start + local.start, end: start + local.end };
      // The detached row can carry the stock translation of this
      // occurrence including its guards. A distinct label keeps its
      // independent wording and does not discharge those relations.
      else if (instruction.text && (!translated ||
          label === realizeSelectedInstructionAction(selected, locale, graph, false))) {
        const phrase = instruction.text.trim().toLocaleLowerCase("en");
        for (const edge of graph.relations ?? []) {
          if (edge.toActionIndex !== actionIndices[0]) continue;
          range = selectedGuardedRange(graph, edge, source, phrase);
          if (range) break;
        }
      }
    }
  }
  if (range && actionIndices.length && !actionIndices.some(index =>
      range!.start < graph.actions[index].span.end && graph.actions[index].span.start < range!.end)) range = undefined;
  if (!instruction.frames?.length && !instruction.coding?.code && range) {
    // An unframed row owns only complete Actions within its authored range.
    // An enclosing Action may normalize an argument without rendering the row.
    actionIndices = graph.actions.map((action, index) =>
      range!.start <= action.span.start && action.span.end <= range!.end ? index : -1).filter(index => index >= 0);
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
  const externalCondition = actionIndices.some(index => graph.relations?.some(relation =>
    relation.fromActionIndex === undefined && relation.toActionIndex === index));
  if (externalCondition && completeFrames && actionIndices.length === 1) {
    // Action evidence does not include an external qualifier. Retain the
    // selected row's own range when its wording also owns that relation.
    const rowRange = instructionSourceRange(graph, instruction.text, source);
    const action = graph.actions[actionIndices[0]];
    if (rowRange && rowRange.start < action.span.end && action.span.start < rowRange.end) range = rowRange;
  }
  let completeRow = completeFrames;
  if (!completeRow && range && actionIndices.length) {
    const selectedRanges = actionIndices.map(index => graph.actions[index].span);
    for (const relation of graph.relations ?? []) {
      if (relation.span && actionIndices.indexOf(relation.toActionIndex) >= 0 &&
          (relation.fromActionIndex === undefined || actionIndices.indexOf(relation.fromActionIndex) >= 0))
        selectedRanges.push(relation.span);
    }
    for (const opaque of graph.opaqueSpans ?? []) selectedRanges.push(opaque);
    // A selected connector can fill the gap between the external
    // condition and its recipient. Leaving it unaccounted for makes an
    // action-only rendering falsely claim the whole conditional row.
    const connectors = externalCondition && graph.connectorSpans?.length
      ? graph.connectorSpans.filter(span => graphSource(graph).slice(span.start, span.end) === span.text &&
        !span.coordination && !span.actionEndpoints && !span.opaqueEndpoints &&
        graph.relations?.some(relation => relation.fromActionIndex === undefined &&
          relationHasGrammarFeature(relation.kind, "conditionScope") && relation.span &&
          relation.span.end <= span.start && actionIndices.indexOf(relation.toActionIndex) >= 0 &&
          span.end <= graph.actions[relation.toActionIndex].span.start))
      : undefined;
    completeRow = uncoveredSourceRanges(range, selectedRanges).every(part =>
      !trimOpaqueSpan(graphSource(graph), part.start, part.end, connectors));
  }
  let selectedManner = false;
  if (completeRow && range && actionIndices.length === 1 && instruction.frames?.length === 1) {
    const action = graph.actions[actionIndices[0]];
    selectedManner = instruction.frames[0].authoredOccurrenceId !== undefined &&
      instruction.frames[0].authoredOccurrenceId === action.authoredOccurrenceId &&
      range.start === action.span.start && range.end === action.span.end &&
      action.args.some(argument => argument.role === AdviceArgumentRole.Manner &&
        (codingEquivalent(instruction.coding, argument.coding) ||
          argument.codings?.some(coding => codingEquivalent(instruction.coding, coding))));
  }
  binding.actionIndices = actionIndices;
  binding.range = range;
  binding.derivedQualifier = derivedQualifier;
  binding.completeRow = completeRow;
  // External qualifiers remain graph nodes even when a row owns the action wording.
  binding.graphOwnsWording = derivedQualifier || selectedManner ||
    !externalCondition && actionIndices.length === 1 && selectedModalWarningLabel(instruction, graph.actions[actionIndices[0]]) ||
    Boolean(!instruction.coding?.code && !instruction.frames?.length && range &&
        !localizedValue(instruction.i18n, locale) && graph.opaqueSpans?.some(opaque =>
          opaque.start <= range!.start && range!.end <= opaque.end)) ||
        Boolean(actionIndices.length && completeRow &&
          (externalCondition || actionIndices.length > 1 || !instruction.coding?.code));
}

type InstructionAdviceAssociationGraph = {
  actions: readonly AdviceFrame[];
  sourceLocale?: string;
};

interface InstructionAdviceAssociationContext {
  graph: CanonicalInstructionGraph;
  locale: string;
  codingGraph?: InstructionAdviceAssociationGraph;
  source?: SourceView;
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
  const wordingDefinition = coding?.code
    ? findAdditionalInstructionDefinitionByCoding(coding.system ?? SNOMED_SYSTEM, coding.code) : undefined;
  const translation = wordingDefinition ? localizedValue(instruction.i18n, locale) : undefined;
  const stockWording = Boolean(wordingDefinition &&
    isStockAdditionalInstructionWording(instruction.text ?? coding?.display, wordingDefinition) &&
    (!translation || translation === localizedValue(wordingDefinition.i18n, locale)));
  // Localized realization uses the selected indexed qualifiers in the existing matcher.
  // Parser promotion and imported-row association retain their original ownership.
  if (definition && stockWording && !context.codingGraph) context.codingGraph = {
    actions: scopeAdviceCodingFrames(graph.actions,
      (graph.relations ?? []).filter(relation => relation.fromActionIndex === undefined)),
    sourceLocale: graph.sourceLocale
  };
  const associationGraph = definition && stockWording ? context.codingGraph! : graph;
  // Extend the existing fresh result instead of copying it or allocating formatter rows.
  const association = instructionGraphAdviceAssociation(associationGraph, instruction) as InstructionAdviceAssociation;
  if (!association.codingProved && stockWording && coding?.code && association.actionIndices.length) {
    const selected = association.actionIndices.map(index => associationGraph.actions[index]);
    association.codingProved = composedCodedAdviceActions(selected, coding, graph.sourceLocale).length > 0;
  }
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
      context.source ??= graphSource(graph,true), locale);
    return binding.graphOwnsWording;
  };
}

/** Select current occurrences once, before either locale chooses their wording. */
function collectGraphInstructionOwnership(
  graph: CanonicalInstructionGraph,
  instructions: readonly CanonicalAdditionalInstructionExpr[],
  rendered: readonly CanonicalAdditionalInstructionExpr[],
  source: SourceView,
  locale: string
): InstructionAdviceBinding[] {
  let context: InstructionAdviceAssociationContext | undefined;
  let opaqueRows: Map<string, number> | undefined;
  return instructions.map((instruction, rowIndex) => {
    const { actionIndices, codingProved, definition, wordingDefinition, stockWording, associationGraph } =
      associateInstructionAdvice(context ??= { graph, locale, source }, instruction);
    const stockComposite = Boolean(definition && stockWording && codingProved && actionIndices.length > 1);
    const stockFrames = instruction.coding?.code && actionIndices.length
      ? actionIndices.map(index => associationGraph.actions[index]) : undefined;
    const localizedStock = Boolean(stockWording && stockFrames && localizedValue(wordingDefinition?.i18n, locale));
    const binding: InstructionAdviceBinding = {
      instruction, actionIndices, rowIndex, codingProved, stockComposite, stockWording, stockFrames, localizedStock,
      derivedQualifier: false, completeRow: false, graphOwnsWording: false,
      alreadyRendered: rendered.indexOf(instruction) >= 0
    };
    completeInstructionAdviceWordingBinding(graph, binding, source, locale);
    // A repeated literal has no unique substring match. The graph already
    // owns its exact spans. Account for each verbatim row at most once;
    // unmatched or translated rows still supply their own wording.
    // A registered renderer may still join distinct nodes. Registering
    // one does not turn a verbatim row into a new authored occurrence.
    const text = instruction.text;
    if (!binding.range && !actionIndices.length && !instruction.frames?.length &&
        !instruction.coding && text && graph.opaqueSpans?.length && !localizedValue(instruction.i18n, locale)) {
      if (!opaqueRows) {
        opaqueRows = new Map();
        for (const span of graph.opaqueSpans) {
          if (graphSource(graph).slice(span.start, span.end) === span.text)
            opaqueRows.set(span.text, (opaqueRows.get(span.text) ?? 0) + 1);
        }
      }
      const count = opaqueRows.get(text);
      if (count) {
        binding.graphOwnsWording = true;
        opaqueRows.set(text, count - 1);
      }
    }
    return binding;
  });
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
  const suppliedWording = hasRegisteredAdviceWording(locale);
  // A complete registered singleton owns its localized wording as a group does.
  // The existing template proof below still requires every current qualifier.
  const localizedCandidates = bindings.filter(binding => binding.localizedStock &&
    (!suppliedWording && binding.actionIndices.length === 1 && binding.codingProved ||
      bindings.some(summary => summary.stockComposite &&
        binding.actionIndices.every(index => summary.actionIndices.indexOf(index) >= 0))))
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

function hasSelectedProhibitionTime(frame: AdviceFrame): boolean {
  return frame.polarity === AdvicePolarity.Negate &&
    frame.args.some(arg => arg.role === AdviceArgumentRole.Time && (arg.coding?.code || arg.quantity));
}

export const SPREAD_THINLY_INSTRUCTION_CODE = "420162004";

/** A translated row generated from the original selected Route is stale
 * after a detached coding edit. Distinct authored text is never replaced. */
function revisedSelectedRouteWording(row: CanonicalAdditionalInstructionExpr, locale: string): AdviceFrame | undefined {
  if (row.frames?.length !== 1 || !row.text) return undefined;
  const current = row.frames[0];
  const route = current.args.find(arg => arg.role === AdviceArgumentRole.Route && arg.coding?.code !== arg.normalized);
  if (!route?.normalized || route.coding?.system !== SNOMED_SYSTEM) return undefined;
  const prior = routeCodeFromCodings([{ system: SNOMED_SYSTEM, code: route.normalized }]);
  if (!prior) return undefined;
  const original = { ...current, args: current.args.map(arg => arg === route
    ? { ...arg, coding: { system: SNOMED_SYSTEM, ...ROUTE_SNOMED[prior] } } : arg) };
  const translation = localizedValue(row.i18n, locale);
  const generated = realizeSelectedInstructionAction(original, translation ? locale : "en");
  return normalizedInstructionSurface(translation ?? row.text) === normalizedInstructionSurface(generated)
    ? current : undefined;
}

/** A row's coding can abbreviate a bare manner. It cannot replace an
 * independently supplied action with another argument or a different
 * polarity. Keep the row and the selected argument codings separate. */
export function applicationAdviceWording(
  row: CanonicalAdditionalInstructionExpr, locale: string
): AdviceFrame | FhirCoding | undefined {
  const frames = row.frames;
  const revised = revisedSelectedRouteWording(row, locale);
  if (revised) return revised;
  if (frames?.length !== 1 || row.text || row.coding?.display || localizedValue(row.i18n, locale))
    return row.coding;
  const frame = frames[0];
  if (frame.predicate.semanticClass !== "administration" || frame.predicate.lemma !== "apply" ||
      hasRegisteredAdviceWording(locale) || hasRegisteredInstructionActionWording(locale, frame.polarity === AdvicePolarity.Negate))
    return row.coding;
  const manner = frame.args.length === 1 ? frame.args[0] : undefined;
  if (manner?.role === AdviceArgumentRole.Manner && !manner.relation && !frame.relation && !frame.modality &&
      !frame.predicate.realizer && !frame.predicate.realizerConfig &&
      frame.polarity !== AdvicePolarity.Negate && manner.coding?.code === SPREAD_THINLY_INSTRUCTION_CODE &&
      codingSystemWithSnomedDefault(manner.coding) === SNOMED_SYSTEM &&
      !frame.predicate.semanticComponents?.length && !manner.quantity &&
      row.attachment !== "independent" && (!row.coding?.code || codingEquivalent(row.coding, manner.coding) ||
        codingSystemWithSnomedDefault(row.coding) === undefined)) {
    const concept = getMedicationInstructionConcept(manner.coding.code, manner.coding.system);
    const label = localizedValue(manner.i18n, locale);
    if (concept && (!manner.conceptId || manner.conceptId === concept.code) &&
        !hasSelectedActionWording(frame, locale) &&
        (!label || label === (localizedValue(concept.i18n, locale) ?? concept.display))) return manner.coding;
  }
  if (frame.args.some(arg => arg.role === AdviceArgumentRole.Manner)) return frame;
  if (row.coding?.code === SPREAD_THINLY_INSTRUCTION_CODE &&
      codingSystemWithSnomedDefault(row.coding) === SNOMED_SYSTEM &&
      !adviceTemplateRepresentedActions(frames, row.coding, locale).length) return frame;
  return row.coding;
}

/** A stock code for the bare action need not encode the selected
 * recurrence. Only an unlabelled row requires generated wording. */
export function needsInstructionAdviceTranslation(instruction: CanonicalAdditionalInstructionExpr): boolean {
  if (instruction.i18n || instruction.frames?.length !== 1) return false;
  if (!instruction.coding?.code) return true;
  // An unknown code has no stock template. Its author owns the label,
  // even when the associated action carries a selected recurrence.
  const system = codingSystemWithSnomedDefault(instruction.coding);
  if (system === undefined || !findAdditionalInstructionDefinitionByCoding(system, instruction.coding.code)) return false;
  const frame = instruction.frames[0];
  return hasSelectedProhibitionTime(frame) &&
    !adviceTemplateRepresentedActions(instruction.frames, instruction.coding).length;
}

/** Generate only new row labels; complete selected groups retain their own
 * localization instead of competing with a partial single-action label. */
export function generateInstructionAdviceTranslations(
  clause: CanonicalSigClause
): Map<CanonicalAdditionalInstructionExpr, Record<string, string>> {
  const instructions = clause.additionalInstructions ?? [];
  const translations = new Map<CanonicalAdditionalInstructionExpr, Record<string, string>>();
  const graph = clause.instructionGraph;
  let hasComposed: boolean | undefined, source: SourceView | undefined;
  let eligibleFrames: number[] | undefined;
  const selectedByLocale = new Map<string, {
    bindings: InstructionAdviceBinding[];
    owners: Map<number, InstructionAdviceBinding> | undefined;
  }>();
  for (const instruction of instructions) {
    if (!instruction.text?.trim() || !needsInstructionAdviceTranslation(instruction)) continue;
    const frame = instruction.frames![0];
    const labels: Array<Record<string, string> | undefined> = [frame.predicate.i18n];
    for (const arg of frame.args) labels.push(arg.i18n);
    // Registered source-language wording is already a complete row label.
    // Keep it on requested exports without invoking a stock realizer. A caller's
    // foreign parse locale alone is not proof of this row's text language.
    const sourceLabels = withMedicationSourceI18n(instruction.text, undefined);
    const sourceLanguage = graph?.sourceLocale &&
      (baseLanguageTag(graph.sourceLocale) ?? graph.sourceLocale.toLowerCase());
    // A selected stock predicate has an English display in addition to
    // its localized labels. It can supply a full English row when the
    // original is in another language, including the selected cadence.
    if (instruction.coding?.code && frame.predicate.display && sourceLanguage && sourceLanguage !== "en")
      labels.push({ en: frame.predicate.display });
    for (const locale of localeKeys(...labels, sourceLabels)) {
      // Undetected default English keeps its authored row on a fresh wire;
      // independently supplied row translations still win above.
      if (!sourceLabels && sourceLanguage === "en" &&
          (baseLanguageTag(locale) ?? locale.toLowerCase()) === "en") continue;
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
              const primary = primaryInstructionOwnership(graph);
              eligibleFrames = [];
              for (let index = 0; index < graph.actions.length; index++) {
                if (index !== primary.administrationActionIndex &&
                    index !== primary.dose?.actionIndex) eligibleFrames.push(index);
              }
            }
            source ??= graphSource(graph,true);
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
      const translated = localizedValue(sourceLabels, locale) ??
        realizeSelectedInstructionAction(frame, locale, graph, true,
          instruction.attachment === "administration" ? "adjunct" : undefined,
          instruction.attachment === "independent" && frame.authoredOccurrenceId !== undefined ? "action-row" : "complete");
      if (translated) {
        let i18n = translations.get(instruction);
        if (!i18n) translations.set(instruction, i18n = {});
        i18n[locale] = translated;
      }
    }
  }
  return translations;
}

/** A day qualifies a clock on the same action. An explicit connector
 * between them is checked by the caller before combining the phrases. */
function calendarClockPair(day: AdviceArgument, clock: AdviceArgument): boolean {
  return day.role === AdviceArgumentRole.Time && day.relation === AdviceRelation.On &&
    !!day.normalized && isClockTimeArgument(clock) && !!localizedWeekdayArgument(day.normalized, undefined);
}

/** A non-executable signed Clock review can preserve its exact original
 * phrasing, but cannot turn its selected OR into two independent clauses.
 * Wire execution can omit the recipient's source range. The graph's
 * authored connector still controls the display, never the recipient. */
function authoredClockReviewPair(graph: CanonicalInstructionGraph, preview: ClauseInstructionContext | undefined) {
  const review = preview?.clause.clinicalAdjuncts?.conditionTarget;
  if (!review?.incompleteClockWindow || !review.allocationUnresolved ||
      review.members || review.condition || graph.actions.length !== 2) return;
  const [left, right] = graph.actions;
  const namedDay = (action: AdviceFrame) => action.args.find(argument =>
    argument.role === AdviceArgumentRole.Time && argument.normalized &&
    (!argument.relation || argument.relation === AdviceRelation.On || argument.relation === AdviceRelation.In) &&
    localizedWeekdayArgument(argument.normalized, undefined));
  const first = namedDay(left), second = namedDay(right);
  if (!first || !second || first.normalized === second.normalized ||
      left.polarity !== AdvicePolarity.Negate || left.polaritySource === "shared" ||
      right.polarity !== AdvicePolarity.Negate || right.polaritySource !== "shared" ||
      left.modality || right.modality || ![left, right].some(action =>
        action.args.some(argument => argument.role === AdviceArgumentRole.Time &&
          argument.authoredPhrase && !argument.normalized && !argument.quantity && !!argument.span &&
          argument.text === graphSource(graph).slice(argument.span.start, argument.span.end))) ||
      ![left, right].every(action => action.sourceText &&
         action.sourceText === graphSource(graph).slice(action.span.start, action.span.end)) ||
      selectedCoordinationBetween(graph, left.span.end, right.span.start, 0, 1) !== "disjunction") return;
  return graphSource(graph).slice(left.span.end, right.span.start).trim();
}

function selectedCoordinationBetween(
  graph: CanonicalInstructionGraph, start: number, end: number, leftAction?: number, rightAction?: number
): CanonicalSourceSpan["coordination"] {
  for (const connector of graph.connectorSpans ?? []) {
    if (!connector.coordination || connector.start < start || connector.end > end ||
        leftAction !== undefined && (connector.actionEndpoints?.leftActionIndex !== leftAction ||
          connector.actionEndpoints.rightActionIndex !== rightAction) ||
        !graphBlank(graph,start, connector.start) ||
        !graphBlank(graph,connector.end, end)) continue;
    return connector.coordination;
  }
  return undefined;
}

/** A supplied graph may include both Actions but no classification for
 * the words between them. Keep only their complete, otherwise unowned
 * interval. Its spelling cannot license a new conjunction or choice. */
function unclassifiedProcedureGap(
  graph: CanonicalInstructionGraph, left: number, right: number, preview?: ClauseInstructionContext
): string | undefined {
  if (right !== left + 1) return;
  const a = graph.actions[left], b = graph.actions[right], source = graphSource(graph);
  const start = a.span.end, end = b.span.start;
  if (!availableInstructionSourceSpan(a.span, source.length) ||
      !availableInstructionSourceSpan(b.span, source.length) || start >= end) return;
  const text = source.slice(start, end);
  if (!opaqueTextIsMeaningful(text) ||
      a.sourceText && a.sourceText !== source.slice(a.span.start, start) ||
      b.sourceText && b.sourceText !== source.slice(end, b.span.end)) return;
  const touches = (span: TextRange) => span.start < end && start < span.end;
  if (graph.primaryAdministrationSpan && touches(graph.primaryAdministrationSpan) ||
      graph.relations?.some(link => link.span && touches(link.span)) ||
      preview?.bindings.some(row => row.range && touches(row.range)) ||
      preview?.clause.evidence.some(item => item.lexicalCategory !== "connector" &&
        item.spans.some(span => start <= span.start && span.end <= end && touches(span)))) return;
  const complete = (span: CanonicalSourceSpan) => start <= span.start && span.end <= end &&
    !source.slice(start, span.start).trim() && !source.slice(span.end, end).trim() &&
    span.text === source.slice(span.start, span.end);
  if (graph.opaqueSpans?.some(span => touches(span) && !complete(span)) ||
      graph.connectorSpans?.some(span => touches(span) && (span.coordination || !complete(span)))) return;
  return text;
}

function administrationCoordinationSeparator(
  graph: CanonicalInstructionGraph, start: number, end: number,
  locale: string, adapter: InstructionActionLocaleAdapter,
  leftAction: number | undefined, rightAction: number | undefined, requireEndpoints = false
): string | undefined {
  for (const connector of graph.connectorSpans ?? []) {
    if (connector.start < start || connector.end > end) continue;
    // The independently selected predicate can stand between the connector
    // and its measured endpoint. Only the actual projected pair licenses it.
    const endpoints = connector.actionEndpoints;
    if ((requireEndpoints || !graphBlank(graph,connector.end, end)) &&
        (!endpoints || endpoints.leftActionIndex !== leftAction ||
          endpoints.rightActionIndex !== rightAction)) continue;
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

/** The supplying rule selected this prepositional phrase on the measured
 * Action, not a second independent instruction. Only reuse its stored
 * phrase when the current advice still agrees with that original frame.
 * Quantity/description, true unlocalized caller terminology and independent
 * translations reside on the selected phrase itself, not its head code. */
function selectedAccompanimentWording(
  frame: AdviceFrame | undefined, arg: AdviceArgument | undefined,
  instruction: CanonicalAdditionalInstructionExpr, locale: string
): string | undefined {
  if (!frame || !arg || instruction.coding || !instruction.text || frame.sourceText !== instruction.text ||
      !(arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) ||
      !relationHasSemanticClass(arg.relation, "accompaniment")) return;
  return localizedValue(instruction.i18n, locale) ?? instruction.text;
}

/** A governed purpose or end result is wording of this same Action, not
 * an independent instruction, a clinical IF, or an inferred calendar date. */
function governedClinicalComplement(argument: AdviceArgument | undefined, locale: string): string | undefined {
  if (!argument || !(isSelectedTreatmentPurpose(argument) ||
      argument.role === AdviceArgumentRole.Result && argument.relation === AdviceRelation.Until)) return;
  const relation = localizeAdviceRelation(argument.relation!, locale);
  return relation && joinLocalizedTokens(locale, [relation, translatedArgumentConcept(argument, locale)]);
}

interface ClauseInstructionRealization {
  pre?: string;
  post?: string;
  whole?: string;
  patient?: string;
  administrationComplements?: string[];
  preFlowsIntoAdministration?: boolean;
  preAdministrationSeparator?: string;
  preAdministrationSequence?: boolean;
  postFlowsFromAdministration?: boolean;
  postAdministrationSeparator?: string;
  /** Clocks realized by the selected dose owner in this preview. */
  renderedDoseClocks?: readonly string[];
  /** The complete medication predicate expressed by an emitted prohibition. */
  renderedWithholdingCondition?: MedicationCondition;
}
interface ClauseInstructionContext {
  clause: CanonicalSigClause;
  bindings: InstructionAdviceBinding[];
  render: (instruction: CanonicalAdditionalInstructionExpr) => string | undefined;
  presentGraphAction?: (text: string) => string | undefined;
  result: ClauseInstructionRealization;
  source: SourceView;
  amountOwner?: PrimaryDoseAmountOwner | null;
}

/** Internal clause preview uses the same selected node walk as the public graph
 * realizer. No receipt or source ownership is stored on the clinical values. */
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
  let administrationComplements: string[] | undefined;
  // Keep a selected local reason or clinical end on its actual prescription;
  // a detached new sentence would no longer identify the proper owner.
  if (options.omitCanonicalAdministration === clause && (clause.dose || clause.method)) {
    for (const instruction of instructions) {
      const frame = instruction.attachment === "administration" && instruction.frames?.length === 1
        ? instruction.frames[0] : undefined;
      const target = frame?.args.length === 1 && !frame.polarity && !frame.modality
        ? frame.args[0] : undefined;
      // A separately rendered rich primary already speaks its own selected
      // arguments. Leave those to the existing graph/row ownership proof.
      const spokenByPrimary = frame && options.omitRenderedAction && selectedAdviceFrameMatchesGraph(frame, options.omitRenderedAction);
      const reason = governedClinicalComplement(target, locale) ??
        (!spokenByPrimary ? selectedAccompanimentWording(frame, target, instruction, locale) : undefined);
      if (!reason || !frame || !actionMatchesCanonicalMethod(frame, clause, options)) continue;
      (administrationComplements ??= []).push(reason);
      alreadyRendered = [...alreadyRendered, instruction];
    }
  }
  if (!clause.instructionGraph) {
    let whole = "";
    for (const instruction of instructions) {
      if (alreadyRendered.indexOf(instruction) >= 0) continue;
      const text = render(instruction);
      if (text) whole += (whole ? " " : "") + text;
    }
    return { administrationComplements, whole: whole || undefined,
      patient: localizedValue(clause.patientInstructionI18n, locale) ?? clause.patientInstruction };
  }
  const source = graphSource(clause.instructionGraph,true);
  const context: ClauseInstructionContext = {
    clause, source, amountOwner: options.amountOwner,
    bindings: collectGraphInstructionOwnership(clause.instructionGraph, instructions, alreadyRendered, source, locale),
    render, presentGraphAction,
    result: {administrationComplements}
  };
  realizeInstructionGraphInternal(clause.instructionGraph, locale, options, context);
  if (context.result.patient && context.result.patient === clause.patientInstruction)
    context.result.patient = localizedValue(clause.patientInstructionI18n, locale) ?? context.result.patient;
  return context.result;
}

/** A selected temporal edge and both live endpoints can already be a
 * complete instruction. Render that graph once instead of taking its
 * primary out of the graph and guessing a bridge back to the procedure.
 * Anything not discharged by these original operands stays on the normal
 * clause renderer: it can still author its own independent qualifiers. */
export function realizeCompleteTemporalAdministration(
  clause: CanonicalSigClause, locale: string, options?: Parameters<typeof realizeInstructionGraph>[2]
): string | undefined {
  const graph = clause.instructionGraph, dose = clause.dose, schedule = clause.schedule;
  const clinical = clause.clinicalAdjuncts;
  if (!graph?.coverage?.complete || graph.opaqueSpans?.length || graph.actions.length !== 2 ||
      graph.relations?.length !== 1 || !dose?.unit || dose.value === undefined || dose.defaulted ||
      dose.range || dose.comparator || dose.allocation === "per-target" ||
      clause.provisionalSchedule || clause.prn ||
      clinical && (Object.keys(clinical) as (keyof typeof clinical)[]).some(field => clinical[field] !== undefined) ||
      clause.patientInstruction ||
      clause.patientInstructionI18n || clause.additionalInstructions?.length || clause.leftovers.length ||
      clause.administrationTechnique || clause.administrationTargetGroup ||
      clause.site?.spatialRelation || clause.site?.restrictions?.length ||
      clause.site?.administrationTargetCount !== undefined ||
      schedule?.timeOfDay?.length !== 1) return;
  for (const key of Object.keys(schedule) as (keyof typeof schedule)[])
    if (key !== "timeOfDay" && key !== "evidence" && schedule[key] !== undefined) return;
  const [before, administration] = graph.actions;
  const link = graph.relations[0];
  const ownership = graph.primaryOwnership, amount = ownership?.dose;
  if (link.kind !== AdviceRelation.Before || link.fromActionIndex !== 0 || link.toActionIndex !== 1 ||
      !link.span || link.span.start < before.span.end || link.span.end > administration.span.start ||
      before.polarity || before.modality || administration.polarity || administration.modality ||
      before.args.some(arg => arg.role !== AdviceArgumentRole.Site) ||
      ownership?.administrationActionIndex !== 1 || amount?.actionIndex !== 1 || amount.preparation ||
      !actionMatchesCanonicalMethod(administration, clause, options)) return;
  const measured = administration.args[amount.argumentIndex];
  if (!measured || measured.role !== AdviceArgumentRole.Amount || !quantityCoveredByDose(measured, dose)) return;
  let site: AdviceArgument | undefined, clock = false;
  for (const arg of administration.args) {
    if (arg === measured) continue;
    if (arg.role === AdviceArgumentRole.Site && !site && codingEquivalent(arg.coding, clause.site?.coding)) site = arg;
    else if (arg.role === AdviceArgumentRole.Time && !clock && scheduledClockForTimeArgument(administration, arg, clause))
      clock = true;
    else return;
  }
  if (!site || !clock || !clause.site?.text ||
      normalizedInstructionSurface(site.normalized ?? site.text) !== normalizedInstructionSurface(clause.site.text)) return;
  if (clause.route) {
    if (clause.route.codingDisplay) return;
    const name = site.normalized ?? site.text;
    const anatomy = resolveBodySiteAnatomyDefinition(name);
    const route = routeHintFromAnatomy(anatomy, name);
    if (!codingEquivalent(anatomy?.coding, site.coding) || !route || route !== clause.route.code) return;
  }
  return realizeInstructionGraph(graph, locale, options);
}

export function realizeInstructionGraph(
  graph: CanonicalInstructionGraph,
  locale = graph.sourceLocale ?? "en",
  options?: {
    includeWarnings?: boolean;
    onlyWarnings?: boolean;
    /** Internal course display shares original occurrences, never graph equality. */
    displayedWarnings?: Set<string> & { readonly authoredSource?: string };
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
  }
): string | undefined {
  return realizeInstructionGraphInternal(graph, locale, options);
}

/** Recipient views can inherit the same authored warning and its follow-up.
 * A separate procedure can also be shared when it has its own Activity clock. */
function sharedAdviceOccurrence(graph: CanonicalInstructionGraph, index: number): string | undefined {
  const action = graph.actions[index], warning = authoredWarningOccurrence(action);
  if (warning !== undefined) return warning;
  if (!action.authoredOccurrenceId || action.force !== AdviceForce.Sequence ||
      graph.primaryOwnership?.administrationActionIndex === index) return undefined;
  if (graph.relations?.length) {
    // A guarded warning and its advisory continuation have no local
    // administration endpoint. Each separate source occurrence still
    // has its own identity, including multiple calls to the same recipient.
    if (graph.primaryOwnership?.administrationActionIndex !== undefined ||
        action.predicate.semanticClass !== "communicate" &&
        action.predicate.semanticClass !== "medical_advice") return undefined;
    for (const relation of graph.relations) {
      const target = relation.toActionIndex;
      if (relation.kind === AdviceRelation.If && target !== undefined && target < index &&
          authoredWarningOccurrence(graph.actions[target])) return action.authoredOccurrenceId;
    }
    return undefined;
  }
  if (!action.args.some(arg => arg.role === AdviceArgumentRole.Activity &&
        relationHasSemanticClass(arg.relation, "temporal"))) return undefined;
  const definition = instructionActionDefinitionForRealization(action);
  return definition?.procedural ? action.authoredOccurrenceId : undefined;
}

function recordDisplayedAdvice(displayed: Set<string>, graph: CanonicalInstructionGraph, index: number): void {
  const occurrence = sharedAdviceOccurrence(graph, index);
  if (occurrence !== undefined) displayed.add(occurrence);
}

/** A coded manner can name just the predicate and its local modifier.
 * Another row may project the Activity or authored Time of that same action.
 * Use the complete action only when neither row supplies distinct wording. */
function selectedMannerAndTime(
  graph: CanonicalInstructionGraph, action: AdviceFrame, rows: readonly InstructionAdviceBinding[], locale: string
): boolean {
  if (!action.authoredOccurrenceId || action.modality || action.polarity === AdvicePolarity.Negate ||
      (action.args.length !== 2 && action.args.length !== 3) || !rows.length || rows.length > action.args.length) return false;
  const head = rows[0], tail = rows[rows.length - 1];
  const manner = action.args[0], activity = action.args[action.args.length - 1];
  const material = action.args.length === 3 ? action.args[1] : undefined;
  const authoredTime = activity.role === AdviceArgumentRole.Time && activity.authoredPhrase &&
    !activity.relation && !material && rows.length === 2 &&
    (action.relation === AdviceRelation.Before || action.relation === AdviceRelation.After);
  if (head.instruction.attachment !== "independent" ||
      manner.role !== AdviceArgumentRole.Manner || !manner.span || manner.relation ||
      !activity.span || !authoredTime && (activity.role !== AdviceArgumentRole.Activity ||
        activity.relation !== AdviceRelation.Before && activity.relation !== AdviceRelation.After) ||
      !rows.every(row => !row.alreadyRendered && !row.partlyDisplayed && row.actionIndices.length === 1 &&
        row.instruction.frames?.length === 1 &&
        row.instruction.frames[0].authoredOccurrenceId === action.authoredOccurrenceId &&
        selectedAdviceFrameMatchesGraph(row.instruction.frames[0], action))) return false;
  const primary = head.instruction.frames![0];
  if (primary.span.start !== action.span.start || primary.span.end !== action.span.end ||
      primary.args.length !== action.args.length || graphSource(graph).slice(action.span.start, action.span.end) !== action.sourceText ||
      graph.opaqueSpans?.some(span => span.start < action.span.end && span.end > action.span.start)) return false;
  const definition = instructionActionDefinitionForRealization(action);
  // When the selected manner and material form the projected heading,
  // its own optional material row must be the same occurrence too.
  const heading = (language: string, omitManner = false) => joinLocalizedTokens(language, [
    actionLabel(action, language, definition), omitManner ? "" : translatedArgument(manner, language),
    ...(material ? [localizeAdviceRelation(AdviceRelation.With, language, "complement"), translatedArgument(material, language)] : [])
  ]);
  if (material) {
    if (!manner.coding?.code || head.instruction.coding?.code && !codingEquivalent(head.instruction.coding, manner.coding) ||
        !material.span || material.quantity ||
        material.role !== AdviceArgumentRole.Substance || material.relation !== AdviceRelation.With ||
        action.relation !== material.relation || manner.span.end > material.span.start ||
        material.span.end > activity.span.start || activity.span.end !== action.span.end) return false;
    if (rows.length === 3) {
      const row = rows[1].instruction, part = row.frames![0], text = localizedValue(row.i18n, locale);
      if (row.coding?.code || row.attachment !== "administration" ||
          part.args.length !== 1 || part.args[0].role !== AdviceArgumentRole.Substance ||
          part.span.start < manner.span.end || part.span.end !== material.span.end ||
          row.text !== heading("en", true) || text && text !== realizeSelectedInstructionAction(part, locale, graph, false)) return false;
    }
  }
  const label = localizedValue(head.instruction.i18n, locale);
  if (head.instruction.text !== heading("en")) return false;
  if (authoredTime) {
    // The Time is an indivisible authored phrase. A translated heading
    // alone cannot stand in for this separate actual projection.
    const selected = tail.instruction.frames![0], text = localizedValue(tail.instruction.i18n, locale);
    return !!manner.coding?.code && !head.instruction.coding?.code &&
      (!label || label === heading(locale)) && !tail.instruction.coding?.code &&
      tail.instruction.attachment === "administration" && (!text || text === activity.text) &&
      selected.args.length === 1 && selected.args[0].role === AdviceArgumentRole.Time &&
      selected.span.start === activity.span.start && selected.span.end === activity.span.end &&
      manner.span.end <= activity.span.start && activity.span.end === action.span.end &&
      graphBlank(graph,manner.span.end, activity.span.start) &&
      graphSource(graph).slice(activity.span.start, activity.span.end) === activity.text &&
      tail.instruction.text === activity.text;
  }
  if (label && label !== heading(locale)) {
    // A localized material relation can depend on the selected
    // predicate. Accept its heading only when the actual Action adds
    // precisely this Activity and nothing else to that translation.
    if (!material || !activity.relation || joinLocalizedTokens(locale, [label,
        localizeAdviceRelation(activity.relation, locale) ?? activity.relation,
        translatedArgument(activity, locale)]) !== realizeSelectedInstructionAction(action, locale, graph, false))
      return false;
  }
  // A single row can name the head and its manner even though the
  // same selected Action also owns a final Activity.
  if (rows.length === 1) return !!material || !head.instruction.coding?.code && !!manner.coding?.code &&
    action.relation === activity.relation && manner.span.end <= activity.span.start &&
    activity.span.end === action.span.end;
  const selected = tail.instruction.frames![0], end = material?.span?.end ?? manner.span.end;
  if (!material && (!head.instruction.coding?.code || !codingEquivalent(head.instruction.coding, manner.coding)) ||
      tail.instruction.coding?.code || tail.instruction.attachment !== "administration" ||
      selected.args.length !== 1 || selected.args[0].role !== AdviceArgumentRole.Activity ||
      selected.span.start < end || selected.span.end !== action.span.end ||
      selected.span.start > activity.span.start || activity.span.end > selected.span.end ||
      !graphBlank(graph,end, selected.span.start) ||
      graphSource(graph).slice(selected.span.start, selected.span.end) !== tail.instruction.text) return false;
  const adjunct = localizedValue(tail.instruction.i18n, locale);
  return !adjunct || adjunct === realizeSelectedInstructionAction(selected, locale, graph, false, "adjunct");
}

/** One selected action may supply both the complete frame and a row for
 * each of its local arguments. A translated row can carry the stock wording
 * of that frame. Only compose them when no row supplies distinct wording. */
function selectedRowsUseActionWording(
  graph: CanonicalInstructionGraph, action: AdviceFrame, rows: readonly InstructionAdviceBinding[], locale: string
): boolean {
  if (action.authoredOccurrenceId === undefined) return false;
  // A projected row may contain just its own argument, even when that
  // argument precedes the head. Require all the selected daughters of the
  // same Action, in their actual text ranges, before using its wording.
  const first = rows[0].instruction.frames?.[0];
  const projected = first && (first.span.start !== action.span.start || first.span.end !== action.span.end);
  if (projected && (action.args.length !== rows.length || graph.opaqueSpans?.some(span =>
        span.start < action.span.end && span.end > action.span.start))) return false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], instruction = row.instruction, selected = instruction.frames?.[0];
    if (!row.graphOwnsWording || row.alreadyRendered || !row.completeRow || row.actionIndices.length !== 1 ||
        instruction.coding?.code || instruction.frames?.length !== 1 || !selected ||
        selected.authoredOccurrenceId !== action.authoredOccurrenceId ||
        !row.range || row.range.start < action.span.start || row.range.end > action.span.end ||
        ((projected || i > 0) && !row.derivedQualifier)) return false;
    if (projected && (instruction.attachment !== "administration" || selected.args.length !== 1 ||
        !selected.args[0].span || selected.args[0].span.start >= selected.args[0].span.end ||
        selected.args[0].span.start < row.range.start ||
        selected.args[0].span.end > row.range.end || !selectedAdviceFrameMatchesGraph(selected, action))) return false;
    if (instruction.text !== graphSource(graph).slice(row.range.start, row.range.end) &&
        (!projected || instruction.text !== realizeSelectedInstructionAction(selected, graph.sourceLocale, graph, false)))
      return false;
    const label = localizedValue(instruction.i18n, locale);
    if (!label || label === realizeSelectedInstructionAction(selected, locale, graph, false)) continue;
    // A projected Activity can carry its own stock adjunct translation
    // alongside the complete Action. Require the same occurrence and the
    // same presentation used on export. Distinct supplied labels stand.
    if (!row.derivedQualifier || instruction.attachment !== "administration" ||
        selected.args.length !== 1 || selected.args[0].role !== AdviceArgumentRole.Activity ||
        !selectedAdviceFrameMatchesGraph(selected, action) ||
        label !== realizeSelectedInstructionAction(selected, locale, graph, false, "adjunct")) return false;
  }
  return true;
}

// The graph locale is a default for the whole instruction. A selected
// argument can supply stronger evidence for the language of its own
// occurrence. Require both the authored label and a distinct translation.
function hasTranslatedActionArgument(frame: AdviceFrame, locale: string, language: string): boolean {
  for (const arg of frame.args) {
    if (!arg.text || !arg.i18n) continue;
    const label = localizedValue(arg.i18n, locale);
    if (!label || label === arg.text) continue;
    for (const key in arg.i18n) {
      const source = arg.i18n[key];
      if (!source || baseLanguageTag(key) === language) continue;
      if (source === arg.text || arg.normalized === source &&
          articleSelectsInstructionObject(key, arg.text, frame.predicate.lemma, source)) return true;
    }
  }
  return false;
}

/** The single action/condition/opaque node selection and emission owner. */
function realizeInstructionGraphInternal(
  graph: CanonicalInstructionGraph,
  locale: string,
  options: Parameters<typeof realizeInstructionGraph>[2],
  preview?: ClauseInstructionContext
): string | undefined {
  const omittedSources = (options?.omitSourceTexts ?? [])
    .map(normalizedInstructionSurface)
    .filter(Boolean);
  const position = options?.position ?? "all";
  const primary = graph.primaryAdministrationSpan;
  const reviewConnector = authoredClockReviewPair(graph, preview);
  let authoredPrimaryThen: CanonicalInstructionRelation | undefined;
  if (primary && preview && options?.omitCanonicalAdministration === preview.clause &&
      canonicalClauseHasAdministrationSemantics(preview.clause)) {
    for (const relation of graph.relations ?? []) {
      const target = graph.actions[relation.toActionIndex];
      if (relation.kind !== AdviceRelation.Then || relation.implicit || !relation.administrationSource ||
          relation.fromActionIndex !== undefined || relation.administrationTarget || !relation.span || !target ||
          primary.end > target.span.start || primary.end > relation.span.start) continue;
      // An authored ordering word can follow its target ("rinse afterwards")
      // rather than occupy the gap between that target and the administration.
      if (relation.span.end > target.span.start && !(target.span.end <= relation.span.start &&
          relation.text && containsGraphSource(graph,relation.span.start,relation.span.end) &&
          graphSource(graph).slice(relation.span.start,relation.span.end) === relation.text &&
          graphBlank(graph,target.span.end,relation.span.start))) continue;
      if (authoredPrimaryThen) { authoredPrimaryThen = undefined; break; }
      authoredPrimaryThen = relation;
    }
  }
  // Only a real administration can express withholding as its own qualifier.
  // With a standalone warning the graph must still speak the actual command.
  const standaloneGuard = !primary && preview?.clause.clinicalAdjuncts?.condition &&
    !canonicalClauseHasAdministrationSemantics(preview.clause)
    ? preview.clause.clinicalAdjuncts.condition : undefined;
  // A shared warning is printed once. In a multi-dose course the
  // eligibility predicate must remain beside every affected dose.
  const preferExplicitHold = Boolean(!standaloneGuard && !options?.displayedWarnings &&
    graph.sourceLocale && preview?.clause.clinicalAdjuncts?.condition && options?.omitCanonicalAdministration &&
    withholdingNeedsStateWording(preview.clause.clinicalAdjuncts.condition, graph.sourceLocale));
  let explicitHolds: Set<CanonicalInstructionRelation> | undefined;
  let patientRanges: TextRange[] | undefined;
  if (preview?.clause.patientInstruction) {
    const clause = preview.clause, raw = clause.raw, patient = clause.patientInstruction;
    // Prefer an exact selected member's authored occurrence to searching the
    // whole course. Equal sibling text is not competing evidence for this row.
    const local = !clause.patientInstructionI18n && raw.start < raw.end &&
      raw.text === graphSource(graph).slice(raw.start, raw.end) &&
      graph.actions.some(action => action.authoredOccurrenceId &&
        raw.start <= action.span.start && action.span.end <= raw.end)
      ? instructionSourceRange(graph, patient, raw.text.toLocaleLowerCase("en")) : undefined;
    const exact = local ? { start: raw.start + local.start, end: raw.start + local.end }
      : instructionSourceRange(graph, patient, preview.source);
    if (exact) patientRanges = [exact];
    else if (!preview.clause.patientInstructionI18n) {
      // A repeated surface form has no unique offset in the course. A
      // complete Action can still identify its own authored occurrence.
      // Only ranges actually emitted below cover it.
      const action = graph.actions.length === 1 && graph.actions[0];
      if (action && action.authoredOccurrenceId && graph.sourceProjectionVerified !== false &&
          graph.coverage?.complete && !graph.opaqueSpans?.length &&
          action.span.start >= 0 && action.span.end <= graphSource(graph).length &&
          action.sourceText === preview.clause.patientInstruction &&
          graphSource(graph).slice(action.span.start, action.span.end) === action.sourceText)
        patientRanges = [action.span];
      else patientRanges = repeatedGuardedPatientRanges(graph, preview.clause, preview.source,
        preview.clause.patientInstruction, preferExplicitHold);
    }
    if (!patientRanges) {
      // HPSG composes selected patient fragments with this existing separator.
      // Locate every complete fragment; no punctuation normalization or clinical
      // interpretation is used to turn an unrelated supplied passage into one.
      const fragments = preview.clause.patientInstruction.split("; ");
      if (fragments.length > 1) {
        const ranges = fragments.map(text => instructionSourceRange(graph, text, preview.source));
        if (ranges.every((range): range is TextRange => Boolean(range)) &&
            ranges.every((range, index) => index === 0 || ranges[index - 1].end <= range.start)) patientRanges = ranges;
        else if (!preview.clause.patientInstructionI18n &&
            fragments.every(fragment => fragment.toLowerCase() === fragments[0].toLowerCase())) {
          const repeated = repeatedGuardedPatientRanges(graph, preview.clause, preview.source, fragments[0], preferExplicitHold);
          if (repeated?.length === fragments.length) patientRanges = repeated;
        }
      }
    }
  }
  const coveredRanges: TextRange[] | undefined = patientRanges ? [] : undefined;
  const coveredActions = preview ? new Set<number>() : undefined;
  const representedActions = preview ? new Set<number>() : undefined;
  const renderedRows = preview ? new Set<number>() : undefined;
  let independentWithholdingRows: Set<number> | undefined;
  let rowByAction: Map<number, InstructionAdviceBinding[]> | undefined;
  let coveredConditions: Set<CanonicalInstructionRelation> | undefined;
  for (const binding of preview?.bindings ?? []) {
    // A generated composite is a coverage summary, not another wording owner
    // for each action. Authored rows and selected translations keep their path.
    if (binding.stockComposite ||
        binding.localizedStock && binding.codingProved && binding.actionIndices.length === 1)
      coveredConditions ??= new Set();
    let displayed = 0;
    for (const index of binding.actionIndices) {
      const occurrence = options?.displayedWarnings && sharedAdviceOccurrence(graph, index);
      if (occurrence !== undefined && options?.displayedWarnings?.has(occurrence)) displayed++;
      if (binding.stockComposite) continue;
      if (!rowByAction) rowByAction = new Map();
      const rows = rowByAction.get(index);
      if (rows) rows.push(binding); else rowByAction.set(index, [binding]);
    }
    if (displayed) {
      if (displayed === binding.actionIndices.length) binding.alreadyRendered = true;
      else {
        binding.partlyDisplayed = true;
        binding.graphOwnsWording = true;
      }
    }
  }
  const doseOwner = preview?.amountOwner !== undefined ? preview.amountOwner
    : options?.omitCanonicalAdministration
      ? primaryDoseAmountOwner(graph, options.omitCanonicalAdministration) : undefined;
  const amountOwner = doseOwner?.action;
  const primaryAction = graph.primaryOwnership?.administrationActionIndex ?? -1;
  const localeAdapter = getInstructionActionLocaleAdapter(locale);
  const targetLanguage = localeAdapter.locale;
  const sourceLocale = graph.sourceLocale ?? "en";
  const sourceLanguage = baseLanguageTag(sourceLocale) ?? sourceLocale.toLowerCase();
  // A scoped opaque row has localized body wording of its own. Preserve
  // the actual selected edge when emitting that row beside its Action.
  // Raw opaque source already includes its marker. A prohibition shared
  // by both operands continues to use separate complete prohibitions.
  let opaqueLinks: Map<number, { rowIndex: number; connector: "and" | "or" }> | undefined;
  if (preview) for (const span of graph.connectorSpans ?? []) {
    const edge = span.opaqueEndpoints;
    if (!edge || !span.coordination) continue;
    const left = graph.actions[edge.leftActionIndex], right = preview.bindings[edge.rightInstructionIndex];
    if (!left || left.polarity === AdvicePolarity.Negate || !right || right.actionIndices.length ||
        right.instruction.frames?.length || !localizedValue(right.instruction.i18n, locale)) continue;
    (opaqueLinks ??= new Map()).set(edge.leftActionIndex, { rowIndex: edge.rightInstructionIndex,
      connector: span.coordination === "conjunction" ? "and" : "or" });
  }
  let sourceScopedActions: Set<number> | undefined;
  const temporalOrder = instructionGraphTemporalOrder(graph, preview?.clause ?? options?.omitCanonicalAdministration);
  let temporalBeforePrimary: Set<number> | undefined;
  if (sourceLanguage !== targetLanguage) for (const relation of graph.relations ?? []) {
    if (temporalOrder?.primaryRelations?.has(relation)) continue;
    if (relation.fromActionIndex !== undefined || !relation.text || relation.toActionIndex === undefined ||
        !relationHasGrammarFeature(relation.kind, "conditionScope")) continue;
    const target = graph.actions[relation.toActionIndex];
    const eligible = target?.polarity !== AdvicePolarity.Negate && target?.polaritySource !== "shared";
    // A prohibition or shared polarity cannot switch to source wording.
    // Leave its measured comparison for emission, while keeping the plain
    // condition providers in their original selection order.
    if (!eligible && relation.condition && instructionConditionHasMeasurement(relation.condition)) continue;
    if (typeof localizeConditionRelationText(relation, sourceLocale, locale) !== "string" &&
        eligible && prefersAuthoredAction(target, locale))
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
  const conditionTargets = new Map<number | undefined, AdviceFrame>();
  let coveredPrimaryAction: number | undefined;
  let displayedAmountOwner = amountOwner;
  let displayedWarningActions: Set<number> | undefined;
  for (let actionIndex = 0; actionIndex < graph.actions.length; actionIndex += 1) {
    const sourceFrame = graph.actions[actionIndex];
    const occurrence = options?.displayedWarnings && sharedAdviceOccurrence(graph, actionIndex);
    if (occurrence !== undefined && options?.displayedWarnings?.has(occurrence)) {
      (displayedWarningActions ??= new Set()).add(actionIndex);
      coveredRanges?.push(sourceFrame.span);
      coveredActions?.add(actionIndex);
      representedActions?.add(actionIndex);
      continue;
    }
    if (sourceFrame === options?.omitRenderedAction) {
      coveredRanges?.push(sourceFrame.span);
      coveredActions?.add(actionIndex);
      // This selected primary was already realized with its complete arguments.
      representedActions?.add(actionIndex);
      if (!options?.onlyWarnings) {
        conditionTargets.set(actionIndex, sourceFrame);
        coveredPrimaryAction = actionIndex;
      }
      continue;
    }
    const ownsPrimary = primaryAction >= 0
      ? actionIndex === primaryAction : !graph.primaryOwnership && sourceFrame === amountOwner;
    const frame = ownsPrimary && options?.omitCanonicalAdministration
      ? frameWithCanonicalPrimaryContext(sourceFrame, options.omitCanonicalAdministration,
        usesNativeTimeWording(options.omitCanonicalAdministration, locale)) : sourceFrame;
    if (sourceFrame === amountOwner) displayedAmountOwner = frame;
    const inPosition = inRequestedPosition(frame.span.start, frame.span.end, actionIndex);
    // A preposed condition can precede its canonically rendered primary
    // action. Resolve that one target even when the action is outside PRE.
    if (!inPosition && !(position === "pre" && primaryAction >= 0 &&
        sourceFrame === graph.actions[primaryAction] && options?.omitCanonicalAdministration)) continue;
    const ownSequence = authoredPrimaryThen?.toActionIndex === actionIndex &&
      frame.predicate.semanticClass === "withhold-administration" ? authoredPrimaryThen : undefined;
    const withholding = !standaloneGuard && options?.omitCanonicalAdministration?.clinicalAdjuncts
      ? sharedWithholdingWording(graph, actionIndex, options.omitCanonicalAdministration, ownSequence) : undefined;
    // The actual authored relation still needs its selected Hold endpoint.
    // The existing emitted-condition receipt suppresses the duplicate
    // eligibility text only if that complete owned warning was printed.
    const explicit = (preferExplicitHold || ownSequence) &&
      explicitHoldRelation(frame, withholding);
    if (explicit) {
      (explicitHolds ??= new Set()).add(explicit);
    } else if (withholding) {
      // The guard represents the selected withholding decision, not extra
      // clinician wording supplied on an independently authored row.
      let withholdingRanges: TextRange[] | undefined;
      for (const binding of rowByAction?.get(actionIndex) ?? []) {
        if (binding.stockWording) continue;
        if (!withholdingRanges) {
          withholdingRanges = [sourceFrame.span];
          for (const relation of withholding) if (relation.span) withholdingRanges.push(relation.span);
        }
        const translation = localizedValue(binding.instruction.i18n, locale);
        const wording = translation ?? binding.instruction.text;
        // Complete action evidence does not prove that the row contains only
        // this guard. Require the selected withholding action and conditions
        // to cover its actual wording, including any independent qualifier.
        const source = binding.range && normalizedInstructionSurface(
          graphSource(graph).slice(binding.range.start, binding.range.end));
        const covered = binding.range && wording &&
          (normalizedInstructionSurface(wording) === source ||
           translation && binding.instruction.text &&
           normalizedInstructionSurface(binding.instruction.text) === source &&
           sameWithholdingTranslation(sourceFrame, binding, withholding, locale, translation, graph,
             options?.omitCanonicalAdministration?.schedule, options?.omitCanonicalAdministration?.clinicalAdjuncts?.condition)) &&
          uncoveredSourceRanges(binding.range, withholdingRanges)
            .every(part => !trimOpaqueSpan(graphSource(graph), part.start, part.end));
        if (!covered) (independentWithholdingRows ??= new Set()).add(binding.rowIndex);
      }
      coveredRanges?.push(sourceFrame.span);
      coveredActions?.add(actionIndex);
      representedActions?.add(actionIndex);
      for (const relation of withholding) {
        if (relation.span) coveredRanges?.push(relation.span);
        if (preview) (coveredConditions ??= new Set()).add(relation);
      }
      continue;
    }
    const frameSource = omittedSources.length ? normalizedInstructionSurface(sourceFrame.sourceText) : undefined;
    // A partial text overlap is not evidence that an independent action was
    // rendered. In particular, it cannot erase one half of a prohibition.
    if (frameSource && omittedSources.indexOf(frameSource) >= 0) continue;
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
      primaryActionCoveredByCanonicalClause(frame, options.omitCanonicalAdministration,
        primaryAction >= 0 ? graph.actions[primaryAction] : null,
        sourceFrame)) {
      coveredRanges?.push(sourceFrame.span);
      coveredActions?.add(actionIndex);
      // The administration sentence covers this action, not its graph-only
      // conditional relation. Keep the target without emitting the action twice.
      if (!options?.onlyWarnings &&
          !(options?.includeWarnings === false && isInstructionGraphDisplayWarning(frame))) {
        conditionTargets.set(actionIndex, frame);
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
    conditionTargets.set(actionIndex, frame);
  }
  const localizedOwnerByAction = coveredConditions
    ? selectLocalizedInstructionAdviceOwners(graph, preview!.bindings, frames, locale) : undefined;
  const registeredAdviceWording = hasRegisteredAdviceWording(locale);
  let directRanges: TextRange[] | undefined;
  const directRowCoversRelation = preview ? (binding: InstructionAdviceBinding, relation: CanonicalInstructionRelation): boolean =>
    Boolean(relation.span && binding.range && renderedRows?.has(binding.rowIndex) &&
      directRanges && directRanges.indexOf(binding.range) >= 0 &&
      binding.range.start <= relation.span.start && relation.span.end <= binding.range.end) : undefined;
  const nodes: Array<{
    start: number;
    end: number;
    text: string;
    understood: boolean;
    actionIndex?: number;
    conditionTargetActionIndex?: number;
    conditionRelation?: CanonicalInstructionRelation;
    emittedGuard?: CanonicalInstructionRelation;
    sharedGuardContinuation?: true;
    opaqueOccurrence?: string;
    procedureGap?: { left: number; text: string };
    postposedCondition?: true;
    warning?: boolean;
    sourceReplayed?: boolean;
    completeAction?: boolean;
    scheduledClocks?: string[];
    /** Source of the typed temporal complement just emitted in this walk. */
    temporalReferenceSource?: number;
    rowIndex?: number;
  }> = [];
  for (const actionIndex of frames) {
    const sourceFrame = conditionTargets.get(actionIndex)!;
    const localizedOwner = localizedOwnerByAction?.get(actionIndex);
    if (localizedOwner) {
      if (!renderedRows!.has(localizedOwner.rowIndex)) {
        const rendered = preview!.render(localizedOwner.instruction);
        if (rendered) {
          let text = rendered.trim().replace(/[.!?]+$/u, "");
          renderedRows!.add(localizedOwner.rowIndex);
          for (const index of localizedOwner.actionIndices) {
            coveredActions!.add(index);
            representedActions!.add(index);
            coveredRanges?.push(graph.actions[index].span);
          }
          for (const row of preview!.bindings) if (!row.stockComposite && row.actionIndices.length &&
              row.actionIndices.every(index => localizedOwner.actionIndices.indexOf(index) >= 0)) renderedRows!.add(row.rowIndex);
          let start = sourceFrame.span.start, end = sourceFrame.span.end;
          for (const relation of graph.relations ?? []) if (relation.fromActionIndex === undefined &&
              localizedOwner.actionIndices.indexOf(relation.toActionIndex) >= 0) {
            // A proved template action does not cover a separate timing
            // or comparison on its guard. Keep these on the selected clause.
            const condition = relation.condition;
            const qualifier = instructionConditionRetainsAuthoredQualifier(relation, sourceLocale, locale)
              ? relation.text?.trim() : undefined;
            if (qualifier || relation.conditionTiming || condition &&
                (instructionConditionHasMeasurement(condition) || instructionConditionHasAspect(condition))) {
              const target = graph.actions[relation.toActionIndex];
              const slot = localizedStockGuardClause(localizedOwner.instruction.coding!, locale,
                text, relation.kind, target);
              if (!slot) continue;
              const clause = slot.clauses[slot.index];
              // A typed leaf can cover the template condition but not a
              // longer source qualification. Retain that wording and count
              // any comparison it already supplies before adding one.
              const extra = coveredConditionSupplement(relation, target, sourceLocale, locale,
                qualifier ? sourceLocale : locale, qualifier ?? clause, true);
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
      if (renderedRows!.has(localizedOwner.rowIndex)) continue;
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
        primaryActionCoveredByCanonicalClause(frame,
          options.omitCanonicalAdministration, sourceFrame, sourceFrame)) {
      // A removed stale Amount can leave only the administration already
      // rendered from current facts. Its index still owns graph conditions.
      conditionTargets.set(actionIndex, frame);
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
    const reviewedSource = reviewConnector && !registeredAdviceWording && !editedPrimary
      ? trimSemanticText(frame.sourceText) : undefined;
    const sourceFaithful = reviewedSource ?? (!registeredAdviceWording && !editedPrimary && frame.modality === undefined && (
      options?.preferSourceText || secondarySource ||
      frame.polarity === AdvicePolarity.Negate
    ) && frame.polaritySource !== "shared" &&
      (targetLanguage === sourceLanguage || actionLocale === sourceLocale) && sourceCoversAction(frame, sourceLocale) &&
      (sourceScopedActions?.has(actionIndex) || hasRegisteredInstructionActionWording(actionLocale, frame.polarity === AdvicePolarity.Negate) ||
        !hasTranslatedActionArgument(frame, actionLocale, targetLanguage))
      ? trimSemanticText(frame.sourceText)
      : undefined);
    const bindings = rowByAction?.get(actionIndex);
    const binding = bindings?.[0];
    const composedManner = !editedPrimary && bindings &&
      selectedMannerAndTime(graph, sourceFrame, bindings, locale);
    if (!composedManner && bindings && bindings.length > 1 && bindings.every((row, index) => !row.partlyDisplayed && row.range &&
          (index === 0 || bindings[index - 1].range!.end <= row.range.start)) &&
        uncoveredSourceRanges(frame.span, bindings.map(row => row.range!)).every(range =>
          !trimOpaqueSpan(graphSource(graph), range.start, range.end)) &&
        (editedPrimary || !selectedRowsUseActionWording(graph, sourceFrame, bindings, locale))) {
      // Several selected rows can be pieces of one enriched action frame.
      // Their own authored pieces, not a replay of that full frame per row,
      // supply wording while the action and external relations keep identity.
      for (let index = 0; index < bindings.length; index++) {
        const row = bindings[index];
        const text = localizedValue(row.instruction.i18n, locale) ?? row.instruction.text;
        if (!text || row.alreadyRendered) continue;
        renderedRows!.add(row.rowIndex);
        coveredRanges?.push(row.range!);
        (directRanges ??= []).push(row.range!);
        nodes.push({ start: row.range!.start, end: row.range!.end, text: text.trim().replace(/[.!?]+$/u, ""),
          understood: index === 0, actionIndex: index === 0 ? actionIndex : undefined,
          rowIndex: row.rowIndex, warning: isInstructionGraphDisplayWarning(frame) });
      }
      coveredActions?.add(actionIndex);
      continue;
    }
    if (binding?.alreadyRendered) {
      renderedRows!.add(binding.rowIndex);
      coveredRanges?.push(frame.span);
      coveredActions?.add(actionIndex);
      continue;
    }
    // One authored row can cover several selected actions. Its actual emitted
    // range owns those actions once; their typed relations remain in the graph.
    const rowAlreadyEmitted = Boolean(binding && binding.actionIndices.length > 1 &&
      renderedRows!.has(binding.rowIndex));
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
      coveredActions?.add(actionIndex);
      continue;
    }
    // A structural composite may include the already-rendered administration
    // plus a warning. Keep each remaining exact action at its own node instead
    // of repeating the whole composite label at that warning.
    const composedWithCoveredPrimary = Boolean(binding?.codingProved && binding.actionIndices.length > 1 &&
      coveredPrimaryAction !== undefined && binding.actionIndices.indexOf(coveredPrimaryAction) >= 0);
    let graphOwnsWording = composedManner || binding?.graphOwnsWording || composedWithCoveredPrimary || rowAlreadyEmitted ||
      // A code on the selected head need not express its directive scope.
      // The exact framed operand supplies that scope, including modality.
      // An explicit row translation still wins below.
      opaqueLinks?.has(actionIndex) && binding?.actionIndices.length === 1 &&
        binding.instruction.frames?.length === 1 && selectedAdviceFrameMatchesGraph(binding.instruction.frames[0], sourceFrame);
    let explicitWording = binding && !composedManner && !binding.partlyDisplayed && !binding.derivedQualifier && !composedWithCoveredPrimary && !rowAlreadyEmitted
      ? localizedValue(binding.instruction.i18n, locale) : undefined;
    if (explicitWording && binding?.actionIndices.length === 1) {
      const revised = revisedSelectedRouteWording(binding.instruction, locale);
      if (revised) explicitWording = realizeSelectedInstructionAction(revised, locale, graph);
    }
    // Generated stock labels remain exported but do not freeze a registered
    // wording provider or repeat an external relation owned by this graph.
    // A different authored translation keeps its priority.
    // An imported fragment may repeat its source label or carry the
    // translation of the whole selected Action. Neither is a separate
    // wording choice. Use the Action extent in both cases, keeping
    // distinct authored translations and provider callbacks intact.
    if (explicitWording && graphOwnsWording && binding?.completeRow && binding.range &&
        binding.actionIndices.length === 1 && !binding.instruction.coding?.code &&
        binding.instruction.frames?.length === 1 &&
        binding.range.start >= sourceFrame.span.start && binding.range.end <= sourceFrame.span.end &&
        (binding.range.start !== sourceFrame.span.start || binding.range.end !== sourceFrame.span.end) &&
        selectedAdviceFrameMatchesGraph(binding.instruction.frames[0], sourceFrame) &&
        (targetLanguage === sourceLanguage && explicitWording === binding.instruction.text ||
          explicitWording === realizeSelectedInstructionAction(frame, locale, graph, false)))
      explicitWording = undefined;
    if (explicitWording && (registeredAdviceWording ||
        graphOwnsWording && binding?.completeRow && !binding.instruction.coding?.code && uncoveredExternalRelation) &&
        binding?.instruction.frames?.length === 1 &&
        explicitWording === realizeSelectedInstructionAction(frame, locale, graph, false)) {
      explicitWording = undefined;
      graphOwnsWording = true;
    }
    if (explicitWording && graphOwnsWording && options?.roundtripSafe) {
      const definition = instructionActionDefinitionForRealization(frame);
      const ordinaryLabel = actionLabel(frame, locale, definition);
      if (explicitWording === ordinaryLabel && actionLabel(frame, locale, definition, true) !== ordinaryLabel)
        explicitWording = undefined;
    }
    // A bare stock label cannot express a selected Time. The complete
    // framed row can supply it when its text and selected occurrence
    // cover exactly the same source. Explicit translations keep priority.
    if (!explicitWording && targetLanguage !== sourceLanguage && binding?.completeRow &&
        binding.actionIndices.length === 1 && binding.range?.start === sourceFrame.span.start &&
        binding.range.end === sourceFrame.span.end && binding.instruction.text === sourceFrame.sourceText &&
        !uncoveredExternalRelation && hasSelectedProhibitionTime(sourceFrame) &&
        needsInstructionAdviceTranslation(binding.instruction) &&
        selectedAdviceFrameMatchesGraph(binding.instruction.frames![0], sourceFrame))
      explicitWording = realizeSelectedInstructionAction(binding.instruction.frames![0], locale, graph);
    let direct = explicitWording ?? (binding && !graphOwnsWording
      ? preview!.render(binding.instruction) : undefined);
    if (direct && binding && !binding.range && binding.actionIndices.length > 1 &&
        (!spanlessMemberRepresented || uncoveredExternalRelation)) {
      // The authored row remains intact. A qualifier not represented by that
      // row belongs to this member's own typed node, including the first member.
      renderedRows!.add(binding.rowIndex);
      nodes.push({ start: frame.span.start, end: frame.span.end,
        text: direct.trim().replace(/[.!?]+$/u, ""), understood: false, rowIndex: binding.rowIndex });
      direct = undefined;
    }
    const clockCoverage: ActionRealizationCoverage | undefined = !direct && !registeredAdviceWording && preview &&
        sourceFrame === amountOwner && preview.clause.schedule?.timeOfDay?.length
      ? { singleScheduledEvent: false, scheduledClocks: [] } : undefined;
    let graphText = direct ? undefined : sourceFaithful || realizeAction(frame, actionLocale,
      options?.roundtripSafe === true, clockCoverage, clockCoverage ? preview!.clause : undefined, true, undefined, undefined, graph);
    if (sourceFaithful && clockCoverage)
      for (const arg of frame.args) recordRenderedClock(clockCoverage, frame, arg, preview!.clause);
    if (graphText && !sourceFaithful) {
      const inline = inlineInstructionConditions(frame, sourceLocale, actionLocale, graph.relations, actionIndex, graphSource(graph));
      if (inline) graphText = attachInstructionGraphPrimaryConditions(graphText, inline, actionLocale);
    }
    const text = direct ? direct.trim().replace(/[.!?]+$/u, "") : graphText;
    if (text) {
      if (binding) renderedRows!.add(binding.rowIndex);
      coveredRanges?.push(direct && binding?.range ? binding.range : frame.span);
      if (direct && binding?.range) (directRanges ??= []).push(binding.range);
      coveredActions?.add(actionIndex);
      // Complete localized argument wording represents this typed member.
      // Retained opaque source nouns do not prove that a stock translation was
      // expressed. The existing locale provider owns that wording decision.
      if (!direct && (!coveredConditions || !usesAuthoredActionSource(frame, actionLocale)) ||
          direct && (binding && stockAdviceRepresentsAction(binding, actionIndex, locale) ||
          // A complete prohibition can use its registered avoidance label
          // without becoming an affirmative Action. Count only this emitted
          // singleton as represented when checking an overlapping summary.
          !registeredAdviceWording && !uncoveredExternalRelation &&
          binding?.stockWording && binding.codingProved && binding.instruction.coding &&
          binding.stockFrames?.length === 1 && binding.stockFrames[0] === graph.actions[actionIndex] &&
          frame.polarity === AdvicePolarity.Negate &&
          selectedWarningWording(binding.stockFrames[0], binding.instruction.coding) === "avoidance" ||
          binding && !binding.instruction.coding?.code && binding.instruction.frames?.some(selected => sameTypedWarning(selected, frame)) ||
          targetLanguage === sourceLanguage && binding?.range &&
          binding.range.start <= frame.span.start && frame.span.end <= binding.range.end &&
          sourceCoversAction(frame, sourceLocale))) representedActions?.add(actionIndex);
      const previousAction = nodes[nodes.length - 1];
      let procedureGap: { left: number; text: string } | undefined;
      if (previousAction?.understood && previousAction.actionIndex !== undefined &&
          !previousAction.warning && !isInstructionGraphDisplayWarning(frame) && frame.force !== AdviceForce.Caution &&
          !graph.relations?.some(relation => relation.fromActionIndex === previousAction.actionIndex &&
            relation.toActionIndex === actionIndex)) {
        const prior = previousAction.actionIndex, left = graph.actions[prior];
        const start = left.span.end, end = frame.span.start;
        if (start < end && containsGraphSource(graph,start,end) && !/[.;!?]/u.test(graphSource(graph).slice(start, end))) {
          const selected = selectedCoordinationBetween(graph, start, end);
          if (!selected && previousAction.end === start && (!direct || !binding?.range || binding.range.start === end)) {
            const literal = unclassifiedProcedureGap(graph, prior, actionIndex, preview);
            if (literal) procedureGap = { left: prior, text: literal };
          }
          // Cover a connector only when these Actions will emit it.
          if (selected || procedureGap) {
            const range = { start, end };
            (directRanges ??= []).push(range);
            coveredRanges?.push(range);
          }
        }
      }
      nodes.push({
        procedureGap,
        start: direct && binding?.range ? binding.range.start : frame.span.start,
        end: direct && binding?.range ? binding.range.end : frame.span.end,
        text,
        understood: true,
        actionIndex,
        sourceReplayed: !direct && Boolean(sourceFaithful),
        // A localized modal warning may have no literal source range.
        // Only a complete row for this one selected occurrence can stand
        // in for the Action at an authored coordination endpoint.
        completeAction: !direct || binding?.completeRow || spanlessMemberRepresented &&
          (frame.polarity === AdvicePolarity.Negate ||
            !!frame.modality && !uncoveredExternalRelation && binding?.actionIndices.length === 1 &&
            binding.instruction.frames?.length === 1 && frame.authoredOccurrenceId !== undefined &&
            binding.instruction.frames[0].authoredOccurrenceId === frame.authoredOccurrenceId &&
            sameTypedWarning(binding.instruction.frames[0], frame)),
        scheduledClocks: clockCoverage?.scheduledClocks,
        rowIndex: direct ? binding?.rowIndex : undefined,
        warning: isInstructionGraphDisplayWarning(frame) || frame.force === AdviceForce.Caution
      });
    }
  }
  for (const relation of graph.relations ?? []) {
    if (displayedWarningActions?.has(relation.toActionIndex)) {
      if (relation.span) coveredRanges?.push(relation.span);
      if (preview) (coveredConditions ??= new Set()).add(relation);
      continue;
    }
    if (relation.fromActionIndex !== undefined || relation.toActionIndex === undefined ||
        temporalOrder?.primaryRelations?.has(relation) || coveredConditions?.has(relation)) continue;
    const target = conditionTargets.get(relation.toActionIndex);
    if (!target || (!relation.text && !relation.condition) || relation.span &&
        !inRequestedPosition(relation.span.start, relation.span.end, relation.toActionIndex)) continue;
    const direct = rowByAction?.get(relation.toActionIndex)?.find(binding => directRowCoversRelation!(binding, relation));
    if (direct) {
      const condition = relation.condition;
      const measured = condition && instructionConditionHasMeasurement(condition);
      const finding = !measured && (!condition && relation.text?.trim() ||
        !relation.text?.trim() && condition && !("operator" in condition) &&
        !condition.text.trim() && !condition.normalized?.trim() &&
        (codedInstructionConditionDefinition(condition) || argumentTextFallback(condition) ||
          conditionDisplayTranslation(condition, locale) || localizedValue(condition.i18n, locale)?.trim()));
      const needsGuard = measured || relation.conditionTiming || finding ||
        condition && !("operator" in condition) && condition.aspect;
      // Shared rows must leave the supplement on the actual target below.
      const node = (needsGuard || standaloneGuard) && direct.actionIndices.length === 1
        ? nodes.find(item => item.rowIndex === direct.rowIndex && item.actionIndex === relation.toActionIndex)
        : undefined;
      if (!needsGuard || node) {
        // A standalone row may emit the complete authored command and guard
        // together. Carry that same occurrence to the ordinary predicate check
        // only when both endpoints survived verbatim in the displayed row.
        if (standaloneGuard && node && direct.completeRow && relation.targetBindingComplete &&
            target.polarity === AdvicePolarity.Negate && condition && !("operator" in condition) &&
            relation.span && relation.text && condition.span && !relation.conditionTiming &&
            target.span.start >= node.start && target.span.end <= node.end &&
            condition.span.start >= relation.span.start && condition.span.end <= relation.span.end &&
            target.sourceText === graphSource(graph).slice(target.span.start, target.span.end) &&
            relation.text === graphSource(graph).slice(relation.span.start, relation.span.end) &&
            condition.text === graphSource(graph).slice(condition.span.start, condition.span.end) &&
            node.text === graphSource(graph).slice(node.start, node.end)) node.emittedGuard = relation;
        if (needsGuard && node) {
          const span = relation.span!;
          // Anchor the guard by its unchanged surroundings. Its displayed
          // body may be longer or shorter than the authored source.
          const before = graphSource(graph).slice(node.start, span.start);
          const after = graphSource(graph).slice(span.end, node.end).replace(/[.!?]*\s*$/u, "");
          const guard = node.text.startsWith(before) && node.text.endsWith(after)
            ? node.text.slice(before.length, node.text.length - after.length) : undefined;
          const terminal = span.end === node.end && span.start > target.span.start;
          const selected = terminal && relation.conditionTiming
            ? directTimedGuard(node.text, relation, sourceLocale, locale) : undefined;
          const supplement = finding
            ? directFindingSupplement(relation, target, sourceLocale, locale, node.text, guard, terminal)
            : coveredConditionSupplement(relation, target, sourceLocale, locale, locale, guard, terminal, selected);
          if (supplement) node.text = joinLocalizedTokens(locale, [node.text, supplement]);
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
    // A translated predicate can have no separate source-language label.
    // Its selected external span still supplies the authored guard. Use
    // this wording only when the condition would otherwise disappear.
    const predicate = relation.condition;
    const condition = instructionGraphCondition(conditionWordingRelation(graph, relation), target, sourceLocale, conditionLocale,
      targetNode?.sourceReplayed) ?? (
        targetLanguage === sourceLanguage && !relation.text?.trim() && predicate &&
        !("operator" in predicate) && predicate.i18n && !predicate.text.trim() &&
        availableInstructionSourceSpan(relation.span, graphSource(graph).length) &&
        (relation.span.end <= target.span.start || target.span.end <= relation.span.start)
          ? { text: trimSemanticText(graphSource(graph).slice(relation.span.start, relation.span.end)),
              position: relation.span.end <= target.span.start ? "pre" as const : "post" as const,
              start: relation.span.start, imperative: !target.modality && target.polarity !== AdvicePolarity.Negate }
          : undefined);
    if (!condition) {
      if (targetNode?.sourceReplayed) {
        if (relation.span) coveredRanges?.push(relation.span);
        coveredConditions?.add(relation);
      }
      continue;
    }
    if (targetNode?.sourceReplayed && relation.span && target.span.start <= relation.span.start &&
        relation.span.end <= target.span.end) {
      targetNode.text = joinLocalizedTokens(conditionLocale, [targetNode.text, condition.text]);
      coveredRanges?.push(relation.span);
      coveredConditions?.add(relation);
      continue;
    }
    const currentCondition = options?.omitCanonicalAdministration?.clinicalAdjuncts?.condition;
    if (currentCondition && relation.toActionIndex === coveredPrimaryAction &&
        relationHasSemanticClass(relation.kind, "conditional")) {
      if (primaryConditionOwnsRelation(currentCondition, relation, relation.kind === AdviceRelation.Unless, graph.sourceLocale)) {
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
            binding.actionIndices.indexOf(relation.toActionIndex) < 0 ||
            relation === authoredPrimaryThen || coveredConditions!.has(relation))) continue;
      if (binding.alreadyRendered || renderedRows!.has(binding.rowIndex) ||
          !independentWithholdingRows?.has(binding.rowIndex) &&
          !binding.stockComposite && (binding.graphOwnsWording || binding.codingProved && binding.actionIndices.length > 1 &&
            coveredPrimaryAction !== undefined && binding.actionIndices.indexOf(coveredPrimaryAction) >= 0) &&
          binding.actionIndices.every(index => coveredActions!.has(index))) continue;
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
      // Only a complete source occurrence in the agreed course can
      // be shared. A local fragment or a supplied row remains independent.
      const opaqueOccurrence = options?.displayedWarnings?.authoredSource === graph.sourceText &&
        graphSource(graph).slice(opaque.start, opaque.end) === opaque.text
        ? "opaque:" + opaque.start + ":" + opaque.end : undefined;
      if (!directRanges?.length) {
        const text = opaque.text.trim();
        if (text) {
          coveredRanges?.push(opaque);
          nodes.push({ start: opaque.start, end: opaque.end, text, understood: false, opaqueOccurrence });
        }
        continue;
      }
      for (const range of uncoveredSourceRanges(opaque, directRanges)) {
        const fragment = trimOpaqueSpan(graphSource(graph), range.start, range.end);
        if (fragment) {
          coveredRanges?.push(fragment);
          nodes.push({ start: fragment.start, end: fragment.end, text: fragment.text, understood: false,
            opaqueOccurrence: fragment.start === opaque.start && fragment.end === opaque.end ? opaqueOccurrence : undefined });
        }
      }
    }
  }
  if (preview?.clause.patientInstruction) {
    if (!patientRanges) preview.result.patient = preview.clause.patientInstruction;
    else {
      // A selected relation is covered only with its actual endpoints. External
      // conditions were recorded at their own emission/primary attachment above.
      for (const relation of graph.relations ?? []) {
        if (relation.span && coveredActions!.has(relation.toActionIndex) &&
            (relation.fromActionIndex !== undefined ? coveredActions!.has(relation.fromActionIndex)
              : temporalOrder?.primaryRelations?.has(relation))) coveredRanges!.push(relation.span);
      }
      const connectors = selectedConnectorRanges(graphSource(graph), preview.clause.evidence, graph.connectorSpans);
      for (const patientRange of patientRanges) for (const range of uncoveredSourceRanges(patientRange, coveredRanges!)) {
        const fragment = trimOpaqueSpan(graphSource(graph), range.start, range.end, connectors);
        if (fragment) nodes.push({ start: fragment.start, end: fragment.end, text: fragment.text, understood: false });
      }
    }
  }
  if (!nodes.length) return undefined;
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
  // Complete generated instructions take the finite relation form.
  // Replayed clauses and nominal complements retain their own syntax.
  function temporalProfile(node: typeof nodes[number] | undefined, action: AdviceFrame | undefined) {
    return node?.completeAction && !node.sourceReplayed && node.rowIndex === undefined && !node.warning &&
      (action?.force === AdviceForce.Instruction || action?.force === AdviceForce.Sequence) &&
      action.polarity !== AdvicePolarity.Negate && !action.modality
      ? "temporalAction" : "temporal";
  }
  let previous: typeof nodes[number] | undefined;
  let emittedGuards: CanonicalInstructionRelation[] | undefined;
  let preOutput = "";
  let postOutput = "";
  let prePrevious: typeof previous;
  let postPrevious: typeof previous;
  let firstPost: typeof previous, firstCompletePost: typeof previous;
  // The endpoint fact already supplies polarity. Keep the provider's entire
  // continuation when it also supplies the localized affirmative prefix.
  function affirmativeContinuation(prefix: string, continuation: string): string {
    return prefix && !continuation.startsWith(prefix) ? prefix + continuation : continuation;
  }
  let explicitAlternatives: Set<string> | undefined;
  let explicitConjuncts: Set<string> | undefined;
  for (const span of graph.connectorSpans ?? []) {
    const pair = span.actionEndpoints;
    if (span.coordination === "disjunction" && pair?.explicitRight)
      (explicitAlternatives ??= new Set<string>()).add(pair.leftActionIndex + ":" + pair.rightActionIndex);
    if (span.coordination === "conjunction" && pair?.explicitRight)
      (explicitConjuncts ??= new Set<string>()).add(pair.leftActionIndex + ":" + pair.rightActionIndex);
  }
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex++) {
    let node = nodes[nodeIndex];
    const ownerIndex = node.actionIndex ?? node.conditionTargetActionIndex;
    const owner = ownerIndex === undefined ? undefined : graph.actions[ownerIndex];
    const opaqueOccurrence = node.opaqueOccurrence;
    if (opaqueOccurrence && options?.displayedWarnings?.has(opaqueOccurrence)) continue;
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
        sameAuthoredInstructionConditionScope(previous.emittedGuard, node.conditionRelation)) {
      const edge = graph.relations?.find(relation => relation.fromActionIndex === previous!.actionIndex &&
        relation.toActionIndex === node.conditionTargetActionIndex);
      if (!edge || edge.kind === AdviceRelation.Then) {
        nextNode.sharedGuardContinuation = true;
        nextNode.emittedGuard = node.conditionRelation;
        continue;
      }
    }
    if (!previous && node.actionIndex !== undefined && coveredPrimaryAction !== undefined &&
        graph.relations?.some(relation => relation.fromActionIndex === coveredPrimaryAction &&
          relation.toActionIndex === node.actionIndex && relationHasSemanticClass(relation.kind, "temporal") &&
          !relationHasSemanticClass(relation.kind, "sequence"))) {
      node.temporalReferenceSource = coveredPrimaryAction;
    }
    if (node.actionIndex !== undefined && owner && node.completeAction &&
        options?.omitCanonicalAdministration &&
        retainedPrimaryTimeRequiresReview(owner, options.omitCanonicalAdministration, options)) {
      // Delimit only this retained source node. Its selected connectors and
      // completeness remain available to the existing ordered realization.
      node = { ...node, text: "(" + resolveCourseLanguage(locale).reviewTiming(node.text) + ")" };
    }
    const presentSentence = node.actionIndex !== undefined && node.rowIndex === undefined
      ? preview?.presentGraphAction : undefined;
    if (!previous) output = presentSentence
      ? (presentSentence(node.text) ?? node.text).trim().replace(/[.!?]+$/u, "") : node.text;
    else {
      const conditional = !previous.understood && node.understood && node.actionIndex !== undefined &&
        previous.conditionTargetActionIndex === node.actionIndex;
      const postposedConditional = !node.understood && node.conditionTargetActionIndex !== undefined &&
        (previous.understood ? node.conditionTargetActionIndex === previous.actionIndex
          : previous.postposedCondition && node.conditionTargetActionIndex === previous.conditionTargetActionIndex);
      const discourseConnector = !previous.understood && node.understood &&
        ACTION_DISCOURSE_CONNECTORS.has(normalizedInstructionSurface(previous.text)) &&
        graphBlank(graph,previous.end, node.start);
      if (conditional) {
        node.emittedGuard = previous.conditionRelation;
        const target = conditionTargets.get(node.actionIndex);
        const adapter = node.actionIndex !== undefined && sourceScopedActions?.has(node.actionIndex)
          ? getInstructionActionLocaleAdapter(sourceLocale) : localeAdapter;
        output += selectedConditionalContinuation(adapter, node.text,
          Boolean(target && !target.modality && target.polarity !== AdvicePolarity.Negate),
          previous.text, target?.predicate.semanticClass === "effect");
      } else if (postposedConditional) {
        output += localeAdapter.postposedCondition(node.text, previous.text);
        node.postposedCondition = true;
      } else if (discourseConnector) output += " " + localeAdapter.continuationText(node.text, true);
      else {
        // A preposed condition is emitted with its target action; an explicit
        // sequence edge still joins the preceding action to that target.
        const explicitRelation = previous.understood && ownerIndex !== undefined
          ? graph.relations?.find(relation => relation.fromActionIndex === previous!.actionIndex &&
              relation.toActionIndex === ownerIndex) ??
            (previous.temporalReferenceSource !== undefined
              ? graph.relations?.find(relation => relation.fromActionIndex === previous!.temporalReferenceSource &&
                  relation.toActionIndex === ownerIndex) : undefined)
          // A postfix condition ends the preceding action's wording.
          // Its selected target still owns an explicit outgoing Then.
          // A modal successor opens its own sentence, so a suggestion
          // cannot read as part of the preceding conditional command.
          : previous.postposedCondition && previous.conditionTargetActionIndex !== undefined &&
            ownerIndex !== undefined && !graph.actions[ownerIndex]?.modality
            ? graph.relations?.find(relation => relation.fromActionIndex === previous!.conditionTargetActionIndex &&
                relation.toActionIndex === ownerIndex && relation.kind === AdviceRelation.Then && !relation.implicit)
            : undefined;
        // A plain conjunction can carry the default sequence edge without
        // authoring an order between warnings or repeated action conditions.
        const canCoordinate = !node.understood || previous.warning && node.warning;
        const selectedRelationCoordination = canCoordinate && explicitRelation?.span
          ? selectedCoordinationBetween(graph, explicitRelation.span.start, explicitRelation.span.end) : undefined;
        const coordinated = canCoordinate &&
          // A selected punctuation relation carries adjacency, not an authored
          // order between prohibitions. Explicit THEN keeps its sequence.
          (previous.warning && node.warning && explicitRelation?.implicit === true &&
            relationHasSemanticClass(explicitRelation.kind, "sequence") ||
            selectedRelationCoordination === "conjunction");
        let actionConnector: string | undefined;
        let rawSeparator: string | undefined;
        const opaque = previous.actionIndex !== undefined ? opaqueLinks?.get(previous.actionIndex) : undefined;
        if (opaque && !node.understood && node.rowIndex === opaque.rowIndex)
          actionConnector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[opaque.connector], locale) ?? opaque.connector;
        let affirmativePrefix = "";
        let completeSharedNegativeRow = false;
        // The predicate may be emitted after its action, even when
        // the final argument follows the predicate in the source.
        // Keep the actual endpoint pair across that single guard.
        if (previous.postposedCondition && previous.conditionTargetActionIndex !== undefined &&
            node.actionIndex !== undefined) {
          const leftIndex = previous.conditionTargetActionIndex;
          const left = graph.actions[leftIndex], right = graph.actions[node.actionIndex];
          const shared = nextNode?.conditionTargetActionIndex === node.actionIndex &&
            sameAuthoredInstructionConditionScope(previous.conditionRelation, nextNode.conditionRelation);
          const end = shared ? left.span.end : Math.max(previous.end, left.span.end);
          if ((shared || !left.polarity && !right.polarity) && right.polaritySource !== "shared" &&
              selectedCoordinationBetween(graph, end, right.span.start, leftIndex, node.actionIndex) === "disjunction")
            actionConnector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
        }
        // A preposed guard is the first emitted part of its action.
        // An authored alternative ends at that guard, not at the later verb.
        // Require the selected connector and the guard's actual target.
        if (!explicitRelation && previous.understood && previous.actionIndex !== undefined &&
            node.conditionTargetActionIndex !== undefined &&
            nextNode?.actionIndex === node.conditionTargetActionIndex &&
            previous.end <= node.start) {
          const kind = selectedCoordinationBetween(graph, previous.end, node.start);
          if (kind === "disjunction") actionConnector =
            localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
        }
        if (!explicitRelation && previous.understood && node.understood &&
            previous.actionIndex !== undefined && ownerIndex !== undefined) {
          const left = graph.actions[previous.actionIndex], right = graph.actions[ownerIndex];
          // A fresh polarity on the selected right endpoint belongs to
          // that operand. A shared prohibition still scopes the whole list.
          const independentAlternative = (left.polarity === AdvicePolarity.Negate) !==
            (right.polarity === AdvicePolarity.Negate) && node.actionIndex === ownerIndex &&
            explicitAlternatives?.has(previous.actionIndex + ":" + ownerIndex);
          const gap = !independentAlternative && left.span.end <= right.span.start
            ? graphSource(graph).slice(left.span.end, right.span.start) : "";
          // A translated instruction can realize the whole guarded
          // conjunct in one row. Its left boundary is the predicate,
          // not the verb inside it. Keep the selected disjunction there.
          if (node.completeAction && node.rowIndex !== undefined && node.start < right.span.start &&
              previous.end <= node.start &&
              selectedCoordinationBetween(graph, previous.end, node.start, previous.actionIndex, ownerIndex) === "disjunction") {
            actionConnector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
          } else if (independentAlternative) {
            actionConnector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
            if (right.polarity !== AdvicePolarity.Negate && !right.modality)
              affirmativePrefix = localeAdapter.affirmativeAlternativePrefix ?? "";
          } else if (!/[.;!?]/u.test(gap)) {
            const selectedKind = selectedCoordinationBetween(graph, left.span.end, right.span.start);
            // The modal force of a Repeat stays on that action. Keep
            // its explicit connective to the next affirmative instruction
            // even when the renderer assigns different warning styles.
            const explicitPair = previous.warning !== node.warning &&
              (selectedKind === "disjunction" || selectedKind === "conjunction" && modalRepeat(left)) &&
              !left.polarity && !right.polarity && previous.completeAction && node.completeAction &&
              selectedCoordinationBetween(graph, left.span.end, right.span.start,
                previous.actionIndex, ownerIndex) === selectedKind;
            if (!selectedKind && node.procedureGap?.left === previous.actionIndex)
              rawSeparator = node.procedureGap.text;
            const kind = !previous.warning && !node.warning
              ? selectedKind
              : explicitPair || previous.warning && node.warning && selectedKind === "disjunction" ? selectedKind : undefined;
            const connector = kind === "conjunction" ? "and" : kind === "disjunction" ? "or" : undefined;
            if (connector) actionConnector = reviewConnector && previous.actionIndex === 0 && ownerIndex === 1
              ? reviewConnector : localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[connector], locale) ?? connector;
            // The selected shared prefix prohibits both adjacent actions.
            // Each complete emitted Action owns that prohibition, whether its
            // wording came from a direct row or the typed graph.
            completeSharedNegativeRow = !reviewConnector && kind === "disjunction" &&
              ownerIndex === previous.actionIndex + 1 &&
              left.polarity === AdvicePolarity.Negate && right.polarity === AdvicePolarity.Negate &&
              right.polaritySource === "shared" && previous.completeAction === true && node.completeAction === true;
            // One authored guard governs both complete prohibitions. Reuse
            // its coordinated sibling separator and continuation below.
            if (completeSharedNegativeRow && node.sharedGuardContinuation && previous.emittedGuard &&
                !explicitAlternatives?.has(previous.actionIndex + ":" + ownerIndex)) actionConnector = undefined;
          }
        }
        if (rawSeparator) {
          output += (/^[\s,]/u.test(rawSeparator) ? "" : " ") + rawSeparator +
            (/\s$/u.test(rawSeparator) ? "" : " ") + localeAdapter.continuationText(node.text, true);
        } else if (actionConnector) {
          // Keep ordinary choices and shared counted antecedents on their
          // explicit connective. Complete prohibitions use a clause boundary;
          // the existing continuation provider still owns its whole return.
          output += (completeSharedNegativeRow ? "; " : " " + actionConnector + " ") +
            affirmativeContinuation(affirmativePrefix, localeAdapter.continuationText(node.text, true));
        } else if (node.understood && explicitRelation &&
            relationHasSemanticClass(explicitRelation.kind, "temporal") &&
            !relationHasSemanticClass(explicitRelation.kind, "sequence")) {
          output = joinLocalizedTokens(locale, [output,
            localizeAdviceRelation(explicitRelation.kind, locale, explicitRelation.kind === AdviceRelation.Before
              ? temporalProfile(node, owner) : "temporal") ?? explicitRelation.kind,
            localeAdapter.continuationText(node.text, true)]);
          node.temporalReferenceSource = explicitRelation.fromActionIndex;
        } else if (node.sharedGuardContinuation && previous.emittedGuard &&
            !relationHasSemanticClass(explicitRelation?.kind, "sequence")) {
          const moreSiblings = sameAuthoredInstructionConditionScope(node.emittedGuard, nodes[nodeIndex + 1]?.conditionRelation);
          output += localeAdapter.coordinatedAdviceSeparator?.(moreSiblings) ?? "; ";
          // Sharing the condition does not share a prohibition across an
          // explicitly affirmative conjunct. Its own modality still wins.
          if (previous.actionIndex !== undefined && node.actionIndex !== undefined &&
              explicitConjuncts?.has(previous.actionIndex + ":" + node.actionIndex) &&
              graph.actions[previous.actionIndex].polarity === AdvicePolarity.Negate &&
              owner && owner.polarity !== AdvicePolarity.Negate && !owner.modality)
            affirmativePrefix = localeAdapter.affirmativeAlternativePrefix ?? "";
          output += affirmativeContinuation(affirmativePrefix, localeAdapter.continuationText(node.text, true));
        } else if (previous.understood && node.understood && node.warning &&
            (!explicitRelation || previous.warning && coordinated)) {
          const text = presentSentence
            ? (presentSentence(node.text) ?? node.text).trim().replace(/[.!?]+$/u, "") : node.text;
          output += `. ${text}`;
        }
        else {
          const sequence = relationHasSemanticClass(explicitRelation?.kind, "sequence") && !coordinated;
          const opaqueBoundary = (previous.actionIndex === undefined && previous.conditionTargetActionIndex === undefined ||
            node.actionIndex === undefined && node.conditionTargetActionIndex === undefined) &&
            previous.end <= node.start && /[.;!?]/u.test(graphSource(graph).slice(previous.end, node.start));
          // An unchanged prohibition next to an unowned source fragment
          // does not license a new sentence or a new polarity for that text.
          const gap = !sequence && !opaqueBoundary && previous.warning && previous.actionIndex !== undefined &&
            graph.actions[previous.actionIndex].polarity === AdvicePolarity.Negate &&
            !node.understood && node.rowIndex === undefined && node.conditionTargetActionIndex === undefined &&
            previous.end <= node.start && graphSource(graph).slice(previous.start, previous.end) === previous.text &&
            graph.opaqueSpans?.some(span => span.start === node.start && span.end === node.end && span.text === node.text) &&
            graphSource(graph).slice(node.start, node.end) === node.text
            ? graphSource(graph).slice(previous.end, node.start) : undefined;
          const retainGap = gap !== undefined && !gap.trim();
          const sentence = !sequence && !retainGap &&
            (previous.rowIndex !== undefined || node.rowIndex !== undefined || opaqueBoundary);
          // Keep the authored soft boundary inside a locally owned chain of
          // warnings. Inserting a hard clause boundary would change its scope.
          const soft = sequence && previous.actionIndex !== undefined && node.actionIndex !== undefined &&
            authoredWarningOccurrence(graph.actions[previous.actionIndex]) !== undefined &&
            authoredWarningOccurrence(graph.actions[node.actionIndex]) !== undefined && explicitRelation?.span && explicitRelation.text &&
            graphSource(graph).slice(explicitRelation.span.start, explicitRelation.span.end) === explicitRelation.text &&
            !/^[;.!?]/u.test(explicitRelation.text.trim());
          output += sequence ? localeAdapter.sequenceSeparator(node.sharedGuardContinuation, preview ? explicitRelation?.implicit : undefined, !!soft)
            : retainGap ? gap : sentence ? ". " : "; ";
          const text = sentence && presentSentence
            ? (presentSentence(node.text) ?? node.text).trim().replace(/[.!?]+$/u, "")
            : sentence && node.actionIndex === undefined && node.conditionTargetActionIndex === undefined &&
                node.rowIndex === undefined
              ? getDefaultAdviceLocaleAdapter(locale).finalize(node.text) : node.text;
          output += localeAdapter.continuationText(text, sentence ? false : node.understood);
        }
      }
    }
    if (preview && node.scheduledClocks?.length) preview.result.renderedDoseClocks = node.scheduledClocks;
    if (preview && (standaloneGuard || explicitHolds)) {
      let guard = node.emittedGuard ?? (node.postposedCondition ? node.conditionRelation : undefined);
      // A trusted detached row can emit the same entire authored action +
      // condition as one node. Prove its selected source range too, rather
      // than printing the same medication predicate a second time.
      if (!guard && explicitHolds && node.completeAction && node.rowIndex !== undefined &&
          authoredPrimaryThen && node.actionIndex === authoredPrimaryThen.toActionIndex) {
        const row = preview.bindings[node.rowIndex];
        if (row?.completeRow && row.graphOwnsWording && row.actionIndices.length === 1 &&
            row.actionIndices[0] === node.actionIndex && row.range?.start === node.start && row.range.end === node.end) {
          for (const selected of explicitHolds) {
            if (selected.toActionIndex !== node.actionIndex) continue;
            const range = selectedGuardedRange(graph, selected, preview.source, node.text.trim().toLocaleLowerCase("en"));
            if (range?.start === node.start && range.end === node.end) guard = selected;
          }
        }
      }
      const explicitGuard = standaloneGuard ?? (guard && explicitHolds?.has(guard) ? preview.clause.clinicalAdjuncts?.condition : undefined);
      if (explicitGuard && guard?.targetBindingComplete && guard.condition &&
          (guard.kind === AdviceRelation.If || guard.kind === AdviceRelation.When || guard.kind === AdviceRelation.Unless)) {
        const action = graph.actions[guard.toActionIndex];
        if (action && (action.polarity === AdvicePolarity.Negate ||
            action.predicate.semanticClass === "withhold-administration")) {
          if (!emittedGuards || emittedGuards[0].toActionIndex !== guard.toActionIndex) emittedGuards = [];
          emittedGuards.push(guard);
          if (emittedWithholdingMatches(explicitGuard, emittedGuards))
            preview.result.renderedWithholdingCondition = explicitGuard;
        }
      }
    }
    // Record actual emitted actions after condition/node selection. A complete
    // authored row can realize several actions; each keeps its own source ID.
    if (options?.displayedWarnings) {
      if (opaqueOccurrence) options.displayedWarnings.add(opaqueOccurrence);
      if (node.actionIndex !== undefined)
        recordDisplayedAdvice(options.displayedWarnings, graph, node.actionIndex);
      const row = node.rowIndex === undefined ? undefined : preview?.bindings[node.rowIndex];
      if (row?.completeRow) for (const index of row.actionIndices)
        recordDisplayedAdvice(options.displayedWarnings, graph, index);
    }
    previous = node;
    if (preview && primary) {
      if (beforePrimary) { preOutput = output; prePrevious = node; }
      else { postOutput = output; postPrevious = node; firstPost ??= node; if(node.completeAction)firstCompletePost ??= node; }
    }
  }
  if (preview) {
    if (primary) {
      preview.result.pre = preOutput || undefined;
      preview.result.post = postOutput || undefined;
      const lastPreAction = prePrevious?.actionIndex === undefined ? undefined : graph.actions[prePrevious.actionIndex];
      const preparation = lastPreAction && lastPreAction === amountOwner
        ? frameActionDefinition(lastPreAction, options) : undefined;
      // The separately rendered primary still receives the exact
      // visible predecessor's explicit edge. A semicolon in that edge
      // does not turn it into an independent administration.
      const authoredEntry = !options?.roundtripSafe && prePrevious?.completeAction &&
        prePrevious.actionIndex !== undefined && lastPreAction &&
        hasAuthoredActionSequence(graph, prePrevious.actionIndex, primaryAction >= 0 ? primaryAction : "administration",
          { start: prePrevious.end, end: primary.start });
      // A preparation that needs its selected use to supply the dose must
      // retain that explicit link in parse-safe realization as well as display.
      preview.result.preFlowsIntoAdministration = Boolean(authoredEntry || prePrevious?.completeAction && lastPreAction &&
        lastPreAction.polarity !== AdvicePolarity.Negate &&
        (preparation?.semanticClass === "prepare" && !preparation.definesDose ||
          !options?.roundtripSafe && containsGraphSource(graph,prePrevious.end,primary.start) && !/[.!?;]/u.test(graphSource(graph).slice(prePrevious.end, primary.start))));
      // A separately rendered dose owner still precedes its selected use.
      // Carry only the edge from the actual last emitted preparation; an
      // independent intervening instruction cannot borrow that sequence.
      preview.result.preAdministrationSequence = Boolean(!options?.roundtripSafe && !preview.result.preFlowsIntoAdministration &&
        prePrevious?.completeAction && lastPreAction && lastPreAction === amountOwner &&
        lastPreAction.polarity !== AdvicePolarity.Negate && primaryAction >= 0 &&
        graph.relations?.some(relation => relationHasSemanticClass(relation.kind, "sequence") &&
          relation.fromActionIndex === prePrevious!.actionIndex && relation.toActionIndex === primaryAction));
      if (!options?.roundtripSafe) {
        // A warning may close before a separately guarded dose. Only a
        // selected pair may carry the connector over that boundary.
        if (!authoredEntry && prePrevious?.completeAction && lastPreAction && (preview.result.preFlowsIntoAdministration ||
            lastPreAction.polarity === AdvicePolarity.Negate && primaryAction >= 0)) {
          preview.result.preAdministrationSeparator = administrationCoordinationSeparator(
            graph, prePrevious.end, primary.start, locale, localeAdapter,
            prePrevious.actionIndex, primaryAction, !preview.result.preFlowsIntoAdministration
          );
          if (preview.result.preAdministrationSeparator) preview.result.preFlowsIntoAdministration = true;
        }
        const firstPostAction = firstPost?.actionIndex === undefined ? undefined : graph.actions[firstPost.actionIndex];
        const postBeforeProfile = temporalProfile(firstPost, firstPostAction);
        // A locally guarded cessation is independent even with Sequence
        // force. Mere adjacency cannot add a primary-to-Stop Then.
        const localRestriction = graph.relations?.some(relation => relation.toActionIndex === firstPost?.actionIndex &&
          relation.condition && !relation.administrationTarget &&
          (firstPostAction?.predicate.semanticClass === "stop" || relation.targetBindingComplete === true));
        // Without a bound primary Action, overlapping source spans give
        // no order between the administration and a separate graph Action.
        preview.result.postFlowsFromAdministration = Boolean(firstPost?.completeAction && firstPostAction &&
          (primaryAction >= 0 || primary.end <= firstPost.start) &&
          firstPostAction.polarity !== AdvicePolarity.Negate && containsGraphSource(graph,primary.end,firstPost.start) && !/[.!?;]/u.test(graphSource(graph).slice(primary.end, firstPost.start)) &&
          (!(localRestriction || firstPostAction.modality || isInstructionGraphDisplayWarning(firstPostAction) || firstPostAction.force === AdviceForce.Caution) ||
            graph.relations?.some(relation => relationHasSemanticClass(relation.kind, "sequence") &&
              relation.toActionIndex === firstPost?.actionIndex && relation.span &&
              primary.end <= relation.span.start && relation.span.end <= firstPost.start)));
        // A fronted predicate can be the first emitted node of the
        // next conjunct. It identifies its own projected Action endpoint.
        const guardedPost = firstPost?.conditionTargetActionIndex;
        if (guardedPost !== undefined && firstPost && primaryAction >= 0 &&
            representedActions?.has(guardedPost)) {
          preview.result.postAdministrationSeparator = administrationCoordinationSeparator(
            graph, primary.end, firstPost.start, locale, localeAdapter, primaryAction, guardedPost, true
          );
          if (preview.result.postAdministrationSeparator) preview.result.postFlowsFromAdministration = true;
        } else if (preview.result.postFlowsFromAdministration && firstPost) {
          // The selected connector remains the owner when its left action is
          // already represented by the canonical administration. AND/OR does
          // not become an authored temporal sequence at this display handoff.
          const reference = coveredPrimaryAction === undefined || firstPost.actionIndex === undefined ? undefined
            : graph.relations?.find(relation => relation.fromActionIndex === coveredPrimaryAction &&
                relation.toActionIndex === firstPost.actionIndex && relationHasSemanticClass(relation.kind, "temporal") &&
                !relationHasSemanticClass(relation.kind, "sequence"));
          const separator = localeRealizationProfile(locale).tokenSeparator;
          preview.result.postAdministrationSeparator = reference
            ? separator + (localizeAdviceRelation(reference.kind, locale,
                reference.kind === AdviceRelation.Before ? postBeforeProfile : "temporal") ?? reference.kind) + separator
            : administrationCoordinationSeparator(graph, primary.end, firstPost.start, locale, localeAdapter,
                primaryAction, firstPost.actionIndex);
        }
        // These edges already prove the omitted primary endpoint and its order.
        // Keep that relation between the actual adjacent emitted occurrences;
        // a translated row can represent its Action without owning this edge.
        for (const relation of temporalOrder?.primaryRelations ?? []) {
          if (relation.kind !== AdviceRelation.Before && relation.kind !== AdviceRelation.After) continue;
          const index = relation.toActionIndex;
          const action = graph.actions[index];
          if (!action || action.polarity === AdvicePolarity.Negate) continue;
          const actionBeforePrimary = relation.administrationTarget
            ? relation.kind === AdviceRelation.Before : relation.kind === AdviceRelation.After;
          const separator = localeRealizationProfile(locale).tokenSeparator;
          const connective = separator +
            (localizeAdviceRelation(AdviceRelation.Before, locale,
              actionBeforePrimary ? "temporal" : postBeforeProfile) ?? AdviceRelation.Before) + separator;
          if (actionBeforePrimary && prePrevious?.actionIndex === index &&
              (prePrevious.completeAction || representedActions?.has(index))) {
            preview.result.preFlowsIntoAdministration = true;
            preview.result.preAdministrationSeparator = connective;
          } else if (!actionBeforePrimary && firstPost?.actionIndex === index &&
              (firstPost.completeAction || representedActions?.has(index))) {
            preview.result.postFlowsFromAdministration = true;
            preview.result.postAdministrationSeparator = connective;
          }
        }
      } else if (options.omitRenderedAction && coveredPrimaryAction !== undefined &&
          firstPost?.completeAction && firstPost.actionIndex !== undefined &&
          hasAuthoredActionSequence(graph, coveredPrimaryAction, firstPost.actionIndex)) {
        // The generated primary represented this exact left Action. Keep its
        // authored link to the first emitted Action, not an artificial period.
        preview.result.postFlowsFromAdministration = true;
      }
      // The primary is already realized outside this graph. Its actual Then
      // edge still orders the complete visible dependent on its own dose.
      if (authoredPrimaryThen && firstCompletePost?.actionIndex === authoredPrimaryThen.toActionIndex &&
          (firstPost === firstCompletePost || firstPost?.conditionTargetActionIndex === authoredPrimaryThen.toActionIndex) &&
          !preview.result.postAdministrationSeparator)
        preview.result.postFlowsFromAdministration = true;
    } else preview.result.whole = output || undefined;
  }
  return output || undefined;
}
