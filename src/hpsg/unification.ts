import type { HpsgSiteCoordinationWording } from "./signature";
import {
  preserveSelectedActionOrigin, selectedActionOrigin, selectedActionPredecessor
} from "../action-origin";
import {
  clockHourInRange, DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS
} from "../timing-period";
import { lateralizesBodySite, bodySiteSelectionIncludes } from "../body-site-selection";

import { mergeMethodFields, methodWithSourceRanges, procedureMethodSource, type ProcedureMethodSource } from "./procedure-method-source";
import type { ProcedureMethodInputConstraint, ProcedureAtomConstraint, ProcedureMethodOccurrence } from "./procedure-method-domains";
import type { ProcedureSequenceConstraint, ProcedureSequenceMarkerConstraint } from "./procedure-sequence-domains";
import { procedureSequenceSource, joinDisjointProcedureSequenceSources, materializeProcedureSequenceSource,
  type ProcedureSequenceSource, type MaterializedProcedureSequence } from "./procedure-sequence-source";
import { conditionEvidenceSource, recordConditionInput, recordConditionSource } from "./condition-source";
import { authoredQualifiedMaterialSpan, InstructionOccurrenceIndex, joinDisjointInstructionSources } from "./instruction-occurrences";
export { instructionOccurrenceSpan, sameInstructionSourceOccurrence } from "./instruction-occurrences";
import { EvidenceHistory, evidenceHistory, evidenceLength, evidenceAt, routeMembership,
  routeHistoryMembership, TimingEvidenceIndex, type NativeEvidenceSource } from "./evidence-history";
import { materialize, phaseArray, foldPhaseRow, canonicalSource, completeCoverage, nativeSourceMeaning, joinedTokens, joinedCoverage, SourceCursor,
  JoinedVector, JoinedCoverage, ascendingCoverage, recordAscendingCoverage, originalTokens, originalOrderedCoverage, motherSources, sourceFirst, sourceLast, type PhaseList, type SourceVector } from "./source-history";
import { completeConditionInput, conditionInputToken, conditionInputCoverage, type HpsgConditionInput } from "./condition-input";
import { weekdayListLabels } from "../weekday-wording";
import { NativePortIndex, nativeDaughterPorts, observedOwners,
  type NativeDaughterObserver, type NativePortClass, type NativeObservedPort } from "./native-relation-admission";
import { completeWithholdingSign, selectsWithholdingTime } from "./withholding-source";
import { signedAdministrationClocks } from "./signed-clock-support";
import { convertQuantityValue, sameConvertedQuantityValue } from "../utils/units";
import { doseDefiningAccompaniment, parseQuantityArgument, recurringWeekdayLabels } from "../instruction-action-parser";
import { frameActionDefinition } from "../instruction-graph-ownership";
import { canPlanNativeUnification } from "./native-unification-context";
import { amountFollowsMarker } from "./schedule-constituents";
import { localizedValue } from "../localization";
import { findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording, selectedWarningWording } from "../advice";
import { isClockTimeArgument, isWeekdayTimeArgument } from "../action-complements";
import { onsetArgument, repeatCadenceAdjunct, isRepeatOccurrence, repeatAccompaniment, isLocalRepeatEvent, isIndicatedRepeatEvent, repeatCourse, internalPreparationCadence, modalRepeatCadence, cadenceTimeArgument, isCadenceArgument, isRepeatTime, selectedCadenceTimeArgument } from "./cadence-argument";
import { relationHasGrammarFeature, resolveAdviceRelationSurface } from "../relation-terminology";
import { closedClockChoiceOperand, countFrequencyNominalAt } from "./rules/timing-rules";
import type { AdviceArgument, ParseOptions } from "../types";
import { composeAdministrationTechnique, composeIndependentActionTechnique, composeIndependentActionTechniquePayload, procedureSequenceLeafTechnique, type IndependentActionTechnique } from "./administration-technique";
import { selectCalendarRestriction } from "./calendar-restriction";
import { hasRecurringTiming, ordinalWeekdaySelectorDefault } from "./schedule-recurrence";
import { getTimingAbbreviationMeaning } from "../lexer/meaning";
import { selectedUnitPeriod } from "./quantity-lexicon";
import { LexKind } from "../lexer/token-types";
import { measuredModalRepeat, repeatMedicationReference, repeatObject, hasNeedRecipient, isDirectElapsedRepeat, isElapsedRepeatReference, isFirstAdministrationReference, isMeasuredFollowUpAdministration, modalRepeat, selectsRepeatDose } from "../instruction-concept-terminology";
import { selectedSignedActionContinuations, scopeDirectiveHead, selectedDirectiveEdge, selectedDirectiveCoordination, requiresSharedNegativeCoordination, guardedFollowUp, guardedPrnConjunct, isFollowUpAction, timedAdministrationAfterActivity, hasPostfixGuard, mayLinkImplicitDirectives, completeDirectiveArguments, selectedAdviceCodingFrames, actionDirectiveDaughters, mergeInstructionDirectives, mergeInstructionCoordinations, selectedInstructionDirectivesCompatible } from "./action-directives";
import { frontedEventAtComma, frontedEventAcceptsOwner, signedPostfixIndex, indicationBeforeOccurrenceLimit, bareEventTime, selectedActionLink, sharedProhibitionAmount, prohibitedCadenceBefore, elapsedRepeatHead, pendingRepeatCadence, directRepeatNominal, nominalRepeat, repeatCadenceNominal, timedNominalRepeat, measuredRepeatBoundary, measuredPrnRepeatCadence, implicitCoordinationDelimiter, markedRepeatIndication, indicatedScheduledRepeat, procedureOperand, timedRepeatWithProcedure, measuredRepeatBinding, predicateSelectsRepeat, postposedRepeatIndication, unmeasuredRepeat, measuredRepeat, selectedInstructionCondition, selectedGuardedSequence, selectedOpaqueConditionTarget, conditionTargetIsAdministration, measuredReferenceFollowUpTarget, amountIsPredicateScopedAdvice, boundProcedureLink, procedureAdministrationConjunction, selectedPrnTargetCompatible, selectedProcedurePrnDaughtersCompatible, selectedActionScope, isSafetyScopeTarget } from "./action-scope";
import { guardedRepeatTime, endsInImmediateDoseGuard, ownsAdministrationAmount, ownsSelectedAmount, composeInstructionRelations, withSelectedInstructionRelations, completeImplicitProcedureSequence, prepareInstructionRelationView, mergeInstructionRelationContent } from "./instruction-relations";
import { recurringProcedureDaughters, selectedMethodScopePair, mergeInstructionAmounts, mergeInstructionReferences, referencedAdministrationDaughter, selectScheduleConstraintDaughters, scopeScheduleConstraints, selectClockDaughters, selectTerminalTimeArgument, sharedRelativeClockComplements, completeIndicationManner, relativeClockOptions, bindSelectedRelativeClockDaughters, sharedSignedClockRecipients, bindFrontedSignedClockPositions, unboundClockPositions, clockPositionChoice, scopeClockSchedule, selectDirectEventAnchors, selectDirectEventCadence, scopeDirectEventSchedule, selectEventDaughters, scopedActivityTiming, selectedActivityCondition, scopeSelectedSite, provisionalDestinationSite, scopeSelectedSiteRoute, scopeSelectedRoute, bindTreatmentSiteDaughters, selectedSiteAcceptsDose } from "./action-scope";
import { timedAccompaniment, type HpsgEventSelection } from "./event-constituents";
import { localSignedMeasure, directIngestionObject, selectedIngestionTime, recurringInstructionTime, selectPreparedApplicationSite, selectedProcedureAmount, selectedActionDoseArgument, preparationDayChoice, clockAlternativeOwner, ownsClockAlternative, detachedVerbalTreatmentSite, prnRepeatChoice, indicatedRepeatHead, repeatIndicationWithCadence, measuredRepeatActivity, selectedPrnRepeatMaterial, selectedPrnRepeatTime, intrinsicActionDirective, intrinsicPreparationAmount, directProcedureIndication, selectedVerbalActivitySite, completeSelectedAdministrationNominal, selectedLocalEventInstruction, selectedActionAttachment, selectedActionOccurrences, selectedActionWeekdayTime, selectLocalActionAdjuncts, publishSelectedActionOccurrences, type SelectedEventChange, measuredAccompanimentDaughters, selectedActionAdjunctDaughters, opaqueInstructionDaughters, eventHeadDaughters, selectedDurationAcceptsDose, composeInstructionManners, composeInstructionSupports, selectedSupportConditionsCompatible, composeRelativeInterval, selectRefiningActionTime, preparationUseDaughters, closedPreparationConsumerConflict, selectPreparedUseTimeDaughters, selectedEventImmediacyCompatible, selectPreparedDoseAdministration, completePreparedMaterialClock, selectedAmountActionsCompatible, selectedMannerActionsCompatible, bindSelectedDoseArgument, bindSelectedLocativeArgument, bindSelectedRouteArgument, bindReferencedActionDose, doseBindingAcceptsMethod, bindSelectedActionEvents, inheritedOrderedEvents, orderedActionMembers, joinOrderedActionSources, materializeOrderedActionSource, selectedActionEventsCompatible, selectActionArguments, selectActionArgument, mergeSelectedActionReadings, selectedActionOwnsMethod, selectedActionLocalDuration, sourceHasAction, permissiveAction } from "./action-binding";
import { sameBodySiteSpatialRelation as sameSpatialRelation } from "../body-site-spatial";
import { registeredMedicationMaterialReference, hasAdviceArgumentFacts, preservesAdviceFrameFacts, boundAdviceMaterialReferenceArguments, repeatedMedicationMaterial, matchComposedAdviceCodings, composedCodedAdviceActions } from "../advice";
import { resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { bindAdministrationDuration, bindCivilDayOnset, closeRelativeAdministrationPoint, refineSingleDayDefault, RELATIVE_ADMINISTRATION_POINT_RULE } from "./duration-valence";
import { normalizeLoosePhraseKey } from "../utils/text";
import { formBodySiteRestriction, lookupBodySiteDefinition, resolveBodySiteLexemeMeaning } from "../body-site-grammar";
import { composeLocalizedRecords } from "../localization";
import { cadenceArgumentLabels, joinLocalizedTokens, matchesCadenceArgument, occurrenceCountLabels } from "../locale-realization";
import { ROUTE_SNOMED, routeAdjunctLabels, normalizeBodySiteKey } from "../maps";
import { SNOMED_SYSTEM, SNOMED_CT_BILATERAL_QUALIFIER_CODE } from "../snomed";
import { registeredBilateralBodySiteDefinition, lateralBodySiteDefinition, getBodySiteAdministrationTargetCount } from "../body-site-target";
import { measuredWeekdayPoint, separateClockRestrictions, targetSelectsClock, conflictingDailyCadence, TIMING_CODE_DAILY_FREQUENCIES, matchesDailyCodeCadence, namedDailyEventCount } from "../timing-summary";
import { terminalClockStop, ACTION_COORDINATION_CONNECTOR_I18N, CLOCK_LEAD_TOKENS, EVERY_INTERVAL_TOKENS_DATA, ROUTE_GOVERNORS, normalizeTokenLower, INSTRUCTION_NOMINAL_ARTICLES, EVENT_PREPOSITIONS, FIXED_CLOCK_DAYPART_QUALIFICATION_RULE, MEAL_TIMING_BY_RELATION, coordinationConnectorKind, guardConsequentPrefixAt } from "./lexical-classes";
import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import { getUnitCategory } from "../utils/units";
import {
  HpsgDoseFeature,
  HpsgDaughterRelation,
  HpsgInstructionRelation,
  HpsgMotherAcceptance,
  HpsgMotherSource, HpsgMotherTraits, HpsgNativePayload, HpsgActiveConstraint,
  HpsgClinicalQuantityDimension,
  HpsgAdministrationTargetFeature,
  HpsgMethodFeature,
  HpsgRouteFeature,
  HpsgScheduleFeature,
  HpsgSign,
  HpsgSiteFeature,
  HpsgPrnFeature,
  HpsgPatientInstructionFeature,
  HpsgInstructionFeature,
  HpsgClockDaughter,
  HpsgConditionFeature,
  HpsgClosedInstructionCondition,
  HpsgInstructionConditionDaughter,
  HpsgInstructionWithholdingDaughter,
  HpsgClinicalAdjunctFeature,
  HpsgScopedAdministrationFeature,
  HpsgSynsem
} from "./signature";
import { combineSignFeatureStructures, deferSelectedSynsem } from "./feature-structure";
import { selectedLexicalActionDefinition, selectedMaterialEvent, procedureWithoutSelectedDose, refineSelectedAction, selectedCalendarArgument, selectedDoseObjectEnd } from "./action-binding";
import { selectHpsgConstruction, selectNativeActionConstruction, selectSchema } from "./constructions";
import type { IndependentActionConstraint, MarkedIndependentActionConstraint, PreparedTransferConstraint, ProcedureEventInputConstraint, ScalarUnificationConstraint, ScopePredicateConstraint, GuardedScalarConstraint } from "./guarded-directive-domains";
import { eventOffsetQuantityAt, licensesTrailingEventOffset, qualifiesDaypartEvent } from "./event-lexicon";
import { AdviceForce, AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation, AdviceFrame, EventTiming, FhirCoding, FhirPeriodUnit, PrnReasonLookupRequest, RouteCode, TextRange } from "../types";

export interface HpsgUnificationContext {
  [unificationPlan]?: UnificationPlan;
  normalizeSiteText(text: string): string;
  isCompatibleRouteRefinement(current: RouteCode | undefined, next: RouteCode): boolean;
  sourceTokens?: HpsgSign["tokens"];
  sourceText?(start: number, end: number): string;
  sourceLocale?: string;
  options?: ParseOptions;
}

/** Finalization reads actual meaning/source and the original proof only when a lexical construction selects it. */
export type HpsgFinalizationInput = HpsgSign | (HpsgConditionInput & {
  readonly history: ReturnType<typeof evidenceHistory>;
});

function conditionTokenSome(
  source: SourceVector<HpsgSign["tokens"][number]>, predicate: (token: HpsgSign["tokens"][number]) => unknown
): boolean {
  const cursor = new SourceCursor(source);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) if (predicate(token)) return true;
  return false;
}

function conditionTokenFilter(
  source: SourceVector<HpsgSign["tokens"][number]>, predicate: (token: HpsgSign["tokens"][number]) => unknown
): HpsgSign["tokens"] {
  const selected: HpsgSign["tokens"] = [], cursor = new SourceCursor(source);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) if (predicate(token)) selected.push(token);
  return selected;
}

function conditionTokenFind(
  source: SourceVector<HpsgSign["tokens"][number]>, predicate: (token: HpsgSign["tokens"][number]) => unknown
): HpsgSign["tokens"][number] | undefined {
  const cursor = new SourceCursor(source);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) if (predicate(token)) return token;
  return undefined;
}

function conditionTokenEvery(
  source: SourceVector<HpsgSign["tokens"][number]>, predicate: (token: HpsgSign["tokens"][number]) => unknown
): boolean {
  const cursor = new SourceCursor(source);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) if (!predicate(token)) return false;
  return true;
}

function conditionTokenIndex(
  source: SourceVector<HpsgSign["tokens"][number]>, predicate: (token: HpsgSign["tokens"][number]) => boolean
): number {
  const cursor = new SourceCursor(source);
  let index = 0;
  for (let token = cursor.next(); token !== undefined; token = cursor.next(), index++) if (predicate(token)) return index;
  return -1;
}

/** The selected source range must retain the same ordered adjacent ordinals. */
function completeConditionTokenRange(source: SourceVector<HpsgSign["tokens"][number]>, range: TextRange): boolean {
  const cursor = new SourceCursor(source);
  let first: HpsgSign["tokens"][number] | undefined, previous: HpsgSign["tokens"][number] | undefined;
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    if (token.sourceStart < range.start || token.sourceEnd > range.end) continue;
    if (previous && previous.index + 1 !== token.index) return false;
    first ??= token;
    previous = token;
  }
  return first?.sourceStart === range.start && previous?.sourceEnd === range.end;
}

function conditionTokenText(source: SourceVector<HpsgSign["tokens"][number]>, start: number, end: number): string {
  const cursor = new SourceCursor(source), words: string[] = [];
  for (let token = cursor.next(); token !== undefined; token = cursor.next())
    if (start <= token.sourceStart && token.sourceEnd <= end) words.push(token.original);
  return words.join(" ");
}

/** Relation selection reads this actual source with its selected meaning.
 * No feature graph, proof, score or materialized Sign is copied. */
function selectedRelationSource(source: HpsgConditionInput, synsem: HpsgSynsem): HpsgConditionInput {
  return { type: source.type, span: source.span, tokens: source.tokens,
    coverage: conditionInputCoverage(source), synsem,
    choiceClockStops: source.choiceClockStops, selectedScheduleDaughters: source.selectedScheduleDaughters,
    prohibitedAlternative: source.prohibitedAlternative };
}

function sameOptionalScalar<T>(left: T | undefined, right: T | undefined): boolean {
  return left === undefined || right === undefined || left === right;
}

function mergeOptionalScalar<T>(left: T | undefined, right: T | undefined): T | undefined {
  return left !== undefined ? left : right;
}

function mergeI18nRecords(
  left: Record<string, string> | undefined,
  right: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!left && !right) {
    return undefined;
  }
  return {
    ...(left ?? {}),
    ...(right ?? {})
  };
}

function sameCoding(left: FhirCoding | undefined, right: FhirCoding | undefined): boolean {
  if (!left?.code || !right?.code) {
    return left?.code === right?.code;
  }
  const leftVersion = (left as FhirCoding & { version?: string }).version;
  const rightVersion = (right as FhirCoding & { version?: string }).version;
  return (
    left.code === right.code &&
    (left.system ?? "http://snomed.info/sct") ===
      (right.system ?? "http://snomed.info/sct") &&
    leftVersion === rightVersion
  );
}

function sameOptionalText(left: string | undefined, right: string | undefined): boolean {
  return (left ?? "") === (right ?? "");
}

/** Retain the first actual source owner for each span, in daughter order. */
function appendMethodSourceRange(ranges: TextRange[], range: TextRange): void {
  for (const existing of ranges)
    if (existing.start === range.start && existing.end === range.end) return;
  ranges.push(range);
}

function mergeMethod(
  left: HpsgMethodFeature | undefined,
  right: HpsgMethodFeature | undefined
): HpsgMethodFeature | undefined {
  const fields = mergeMethodFields(left, right);
  if (!fields) return undefined;
  if (fields === left) return left;
  if (fields === right) return right;
  // A new scalar result has both original inputs. Ordinary publication
  // retains its original ordered, first-occurrence range union.
  const sourceRanges: TextRange[] = [];
  if (left!.sourceRanges) for (const range of left!.sourceRanges) appendMethodSourceRange(sourceRanges, range);
  else if (left!.sourceRange) sourceRanges.push(left!.sourceRange);
  if (right!.sourceRanges) for (const range of right!.sourceRanges) appendMethodSourceRange(sourceRanges, range);
  else if (right!.sourceRange) appendMethodSourceRange(sourceRanges, right!.sourceRange);
  return methodWithSourceRanges(fields, sourceRanges);
}

type AttachmentClass = "administration" | "procedure";

function attachmentClass(value: AttachmentClass | undefined): AttachmentClass {
  return value ?? "administration";
}

function preferredAttachment<T extends { attachmentClass?: AttachmentClass }>(left: T, right: T): T | undefined {
  const leftClass = attachmentClass(left.attachmentClass);
  const rightClass = attachmentClass(right.attachmentClass);
  if (leftClass === rightClass) return undefined;
  return leftClass === "administration" ? left : right;
}

function mergeRoute(
  left: HpsgRouteFeature | undefined,
  right: HpsgRouteFeature | undefined,
  context: HpsgUnificationContext
): HpsgRouteFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const productFormKey = left.productFormKey ?? right.productFormKey;
  if (left.productFormKey && right.productFormKey && left.productFormKey !== right.productFormKey) return undefined;
  const mergedClass = attachmentClass(left.attachmentClass);
  let merged: HpsgRouteFeature;
  if (left.code === right.code) {
    merged = {
      code: left.code,
      attachmentClass: mergedClass,
      text: mergeOptionalScalar(left.text, right.text)
    };
  } else if (context.isCompatibleRouteRefinement(left.code, right.code)) {
    merged = { code: right.code, attachmentClass: mergedClass, text: right.text };
  } else if (context.isCompatibleRouteRefinement(right.code, left.code)) {
    merged = { code: left.code, attachmentClass: mergedClass, text: left.text };
  } else return undefined;
  const sources = appendUniqueStructured(
    left.sourceRanges ?? (left.sourceRange ? [left.sourceRange] : undefined),
    right.sourceRanges ?? (right.sourceRange ? [right.sourceRange] : undefined)
  );
  if (sources && sources.length > 1) merged.sourceRanges = sources;
  if (productFormKey) merged.productFormKey = productFormKey;
  // The retained product-form identity keeps the source of its selected daughter.
  const product = left.productFormKey ? left : right.productFormKey ? right : undefined;
  merged.sourceRange = product?.sourceRange ?? left.sourceRange ?? right.sourceRange;
  return merged;
}

function mergeSite(
  left: HpsgSiteFeature | undefined,
  right: HpsgSiteFeature | undefined,
  context: HpsgUnificationContext
): HpsgSiteFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left.lateralComplement !== right.lateralComplement ||
      left.lateralComplementRequired !== right.lateralComplementRequired) return undefined;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  // A sided site states the side of the same unsided region.
  const sided = lateralizesBodySite(left, right) ? right : lateralizesBodySite(right, left) ? left : undefined;
  if (sided) {
    const region = sided === left ? right : left;
    return mergeSite({ ...region, text: sided.text, coding: sided.coding, i18n: sided.i18n,
      lookupRequest: sided.lookupRequest }, sided, context);
  }
  const mergedClass = attachmentClass(left.attachmentClass);
  if (
    left.text &&
    right.text &&
    context.normalizeSiteText(left.text) !== context.normalizeSiteText(right.text)
  ) {
    return undefined;
  }
  if (left.coding && right.coding && !sameCoding(left.coding, right.coding)) {
    return undefined;
  }
  if (
    left.spatialRelation &&
    right.spatialRelation &&
    !sameSpatialRelation(left.spatialRelation, right.spatialRelation)
  ) {
    return undefined;
  }
  const merged: HpsgSiteFeature = {
    attachmentClass: mergedClass,
    text: mergeOptionalScalar(left.text, right.text),
    i18n: mergeI18nRecords(left.i18n, right.i18n),
    nominalWording: left.nominalWording ?? right.nominalWording,
    source: mergeOptionalScalar(left.source, right.source),
    coding: mergeOptionalScalar(left.coding, right.coding),
    routeHint: mergeOptionalScalar(left.routeHint, right.routeHint),
    treatmentLocus: left.treatmentLocus ?? right.treatmentLocus,
    distributive: left.distributive ?? right.distributive,
    spatialRelation: mergeOptionalScalar(left.spatialRelation, right.spatialRelation),
    restrictions: appendUniqueStructured(left.restrictions, right.restrictions),
    lookupRequest: mergeOptionalScalar(left.lookupRequest, right.lookupRequest),
    administrationTargetCount: mergeOptionalScalar(
      left.administrationTargetCount,
      right.administrationTargetCount
    ),
    range: left.range ?? right.range,
    locativeGovernor: left.locativeGovernor ?? right.locativeGovernor,
    locationOnly: left.locationOnly ?? right.locationOnly,
    actionOwner: left.actionOwner ?? right.actionOwner,
    administrationOwner: left.administrationOwner ?? right.administrationOwner,
    preparationHeads: left.preparationHeads ?? right.preparationHeads,
    coordination: left.coordination ?? right.coordination
  };
  // A co-selected independent recipient keeps its primary site reading.
  const destination = left.range ? left.destination : right.destination;
  if (destination && provisionalDestinationSite(merged)) merged.destination = destination;
  if (left.lateralComplement) merged.lateralComplement = left.lateralComplement;
  if (left.lateralComplementRequired) merged.lateralComplementRequired = true;
  return merged;
}

function atomicSite(site: HpsgSiteFeature): HpsgAdministrationTargetFeature {
  const { coordination: _coordination, ...target } = site;
  return target;
}

/** A registered anatomical side takes its nominal head from the other
 * conjunct. Keep the actual side token as provenance, not the donor's span. */
export function fillLateralSite(
  lateral: HpsgSiteFeature, source: HpsgSiteFeature, options: HpsgUnificationContext["options"]
): HpsgSiteFeature | undefined {
  if (!lateral.lateralComplement || lateral.coding || lateral.spatialRelation || lateral.restrictions?.length ||
      !lateral.range || source.lateralComplement || source.coordination ||
      source.attachmentClass === "procedure") return;
  const anatomical = lateralBodySiteDefinition(source, lateral.lateralComplement, options?.siteCodeMap);
  if (!anatomical) return;
  const key = normalizeBodySiteKey(anatomical.text ?? lateral.text ?? "");
  const configured = lookupBodySiteDefinition(options?.siteCodeMap, key);
  const local = configured && resolveBodySiteLexemeMeaning(key, options?.siteCodeMap);
  if (configured && !local) return;
  const definition = local?.definition ?? anatomical;
  const { lateralComplement: _side, lateralComplementRequired: _required, ...selected } = lateral;
  return { ...selected, text: local?.displayText ?? definition.text, i18n: local?.siteI18n ?? definition.i18n,
    coding: local ? local.coding : definition.coding, nominalWording: local?.nominalWording,
    spatialRelation: local?.spatialRelation, restrictions: local?.restrictions,
    routeHint: definition.routeHint, treatmentLocus: definition.treatmentLocus ? true : undefined,
    administrationTargetCount: definition.administrationTargetCount ?? getBodySiteAdministrationTargetCount(definition),
    lookupRequest: lateral.lookupRequest && { ...lateral.lookupRequest, canonical: key } };
}

function coordinatedSite(
  left: HpsgSiteFeature,
  right: HpsgSiteFeature,
  marker: "conjunction" | "disjunction",
  context: HpsgUnificationContext
): HpsgSiteFeature | undefined {
  if (left.lateralComplement) {
    const filled = fillLateralSite(left, right, context.options);
    if (!filled) return;
    left = filled;
  } else if (right.lateralComplement) {
    const filled = fillLateralSite(right, left, context.options);
    if (!filled) return;
    right = filled;
  }
  const preferred = preferredAttachment(left, right);
  if (preferred || left.actionOwner && right.actionOwner &&
      selectedActionOrigin(left.actionOwner) !== selectedActionOrigin(right.actionOwner) ||
      left.administrationOwner && right.administrationOwner &&
      selectedActionOrigin(left.administrationOwner) !== selectedActionOrigin(right.administrationOwner)) return undefined;
  const leftRange = left.coordination?.range ?? left.range;
  const rightRange = right.coordination?.range ?? right.range;
  if (!leftRange || !rightRange) return undefined;
  const range = {
    start: Math.min(leftRange.start, rightRange.start),
    end: Math.max(leftRange.end, rightRange.end)
  };
  const prior = left.coordination?.coordination ?? right.coordination?.coordination;
  const coordination = prior && prior !== marker ? "mixed" : prior ?? marker;
  const targets: HpsgAdministrationTargetFeature[] = [];
  let routeHint: HpsgAdministrationTargetFeature["routeHint"];
  let latestTargetStart = -Infinity;
  let sharedRouteHint = true;
  for (const site of [left, right]) {
    const members = site.coordination ? site.coordination.targets : [site];
    for (const target of members) {
      let duplicate = false;
      // A later authored occurrence cannot already be present. Inherited
      // and coincident occurrences still need the exact coding comparison.
      const start = target.range?.start;
      if (start === undefined || start <= latestTargetStart) for (const candidate of targets) {
        if (candidate.range?.start === target.range?.start &&
            candidate.range?.end === target.range?.end &&
            candidate.text === target.text && sameCoding(candidate.coding, target.coding)) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;
      if (start !== undefined && start > latestTargetStart) latestTargetStart = start;
      if (!targets.length) routeHint = target.routeHint;
      else if (target.routeHint !== routeHint) sharedRouteHint = false;
      // Copy the selected target once. An atomic Site drops only its outer
      // coordination slot; an existing target retains all its own fields.
      targets.push(site.coordination ? { ...target } : atomicSite(site));
    }
  }
  let sourceText = context.sourceText?.(range.start, range.end);
  if (sourceText === undefined || sourceText === null) {
    sourceText = "";
    const separator = marker === "disjunction" ? " or " : " and ";
    for (const target of targets) {
      if (!target.text) continue;
      if (sourceText) sourceText += separator;
      sourceText += target.text;
    }
  }
  const operand = (site: HpsgSiteFeature): HpsgSiteCoordinationWording => site.coordination?.wording ?? {
    kind: "site", text: site.text, i18n: site.i18n, nominalWording: site.nominalWording, grouped: Boolean(site.coordination),
    spatialRelation: site.range && site.lookupRequest?.range && site.lookupRequest.range.end < site.range.end
      ? site.spatialRelation : undefined,
    restrictions: site.restrictions, canRenderRestriction: canPlanNativeUnification(context)
  };
  const wording: HpsgSiteCoordinationWording = { kind: "coordination",
    connector: marker === "disjunction" ? "or" : "and", left: operand(left), right: operand(right) };
  return {
    attachmentClass: attachmentClass(left.attachmentClass),
    text: sourceText,
    source: "text",
    range,
    coordination: { coordination, sourceText, range, targets, wording },
    locativeGovernor: !right.locativeGovernor || right.locativeGovernor === left.locativeGovernor
      ? left.locativeGovernor : undefined,
    actionOwner: left.actionOwner ?? right.actionOwner,
    administrationOwner: left.administrationOwner ?? right.administrationOwner,
    treatmentLocus: left.treatmentLocus && right.treatmentLocus ? true : undefined,
    preparationHeads: left.preparationHeads && right.preparationHeads
      ? [...new Set([...left.preparationHeads, ...right.preparationHeads])]
      : left.preparationHeads ?? right.preparationHeads,
    routeHint: sharedRouteHint ? routeHint : undefined
  };
}

function mergePrn(
  left: HpsgPrnFeature | undefined,
  right: HpsgPrnFeature | undefined
): HpsgPrnFeature | undefined {
  if (!left) return right;
  if (!right) return left;

  const reasons = mergePrnReasons(left.reasons, right.reasons);
  const lookupRequests = mergePrnLookupRequests(left.lookupRequests, right.lookupRequests);
  const mergedReasonText = mergeCoordinatedText(left.reasonText, right.reasonText);
  if (!sameOptionalScalar(left.triggerPhase, right.triggerPhase)) return undefined;
  if (!reasons?.length && !sameOptionalScalar(left.reasonText, right.reasonText)) {
    return undefined;
  }
  return {
    enabled: true,
    instructionArguments: left.instructionArguments?.length && right.instructionArguments?.length
      ? [...left.instructionArguments, ...right.instructionArguments]
      : left.instructionArguments ?? right.instructionArguments,
    sourceRange: left.sourceRange ?? right.sourceRange,
    conditional: left.conditional || right.conditional ? true : undefined,
    reasonText: mergedReasonText,
    triggerPhase: mergeOptionalScalar(left.triggerPhase, right.triggerPhase),
    lookupRequest: mergeOptionalScalar(left.lookupRequest, right.lookupRequest),
    reasons,
    lookupRequests
  };
}

function mergeCoordinatedText(
  left: string | undefined,
  right: string | undefined
): string | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left === right) return left;
  return `${left} or ${right}`;
}

function mergePrnReasons(
  left: HpsgPrnFeature["reasons"] | undefined,
  right: HpsgPrnFeature["reasons"] | undefined
): HpsgPrnFeature["reasons"] | undefined {
  const result: NonNullable<HpsgPrnFeature["reasons"]> = [];
  for (const reason of [...(left ?? []), ...(right ?? [])]) {
    if (!result.some((candidate) =>
      candidate.text === reason.text &&
      candidate.triggerPhase === reason.triggerPhase &&
      samePrnLookupRequest(candidate.lookupRequest, reason.lookupRequest)
    )) {
      result.push(reason);
    }
  }
  return result.length ? result : undefined;
}

function samePrnLookupRequest(
  left: PrnReasonLookupRequest | undefined,
  right: PrnReasonLookupRequest | undefined
): boolean {
  if (!left || !right) {
    return left === right;
  }
  return (
    left.triggerPhase === right.triggerPhase &&
    left.originalText === right.originalText &&
    left.text === right.text &&
    left.normalized === right.normalized &&
    left.canonical === right.canonical &&
    sameOptionalText(left.headCanonical, right.headCanonical) &&
    sameOptionalText(left.locativeSiteCanonical, right.locativeSiteCanonical) &&
    sameCoding(left.locativeSiteCoding, right.locativeSiteCoding) &&
    sameSpatialRelation(left.locativeSiteSpatialRelation, right.locativeSiteSpatialRelation) &&
    left.isProbe === right.isProbe &&
    left.inputText === right.inputText &&
    sameOptionalText(left.sourceText, right.sourceText) &&
    (left.range?.start ?? -1) === (right.range?.start ?? -1) &&
    (left.range?.end ?? -1) === (right.range?.end ?? -1)
  );
}

function mergePrnLookupRequests(
  left: HpsgPrnFeature["lookupRequests"] | undefined,
  right: HpsgPrnFeature["lookupRequests"] | undefined
): HpsgPrnFeature["lookupRequests"] | undefined {
  if (!left?.length && !right?.length) return undefined;
  type Requests = NonNullable<HpsgPrnFeature["lookupRequests"]>;
  const result: Requests = [];
  const inputs = new Map<string, Map<string, Map<number, Map<number, Requests>>>>();
  for (const requests of [left, right]) for (const request of requests ?? []) {
    // Each of these exact observations is required by the full comparator.
    // Requests at one source point can still carry different selected facts.
    let texts = inputs.get(request.inputText);
    if (!texts) inputs.set(request.inputText, texts = new Map());
    let starts = texts.get(request.text);
    if (!starts) texts.set(request.text, starts = new Map());
    const start = request.range?.start ?? -1, end = request.range?.end ?? -1;
    let ends = starts.get(start);
    if (!ends) starts.set(start, ends = new Map());
    let candidates = ends.get(end);
    if (candidates?.some(candidate => samePrnLookupRequest(candidate, request))) continue;
    if (candidates) candidates.push(request);
    else ends.set(end, candidates = [request]);
    result.push(request);
  }
  return result.length ? result : undefined;
}


function instructionFrameRefines(rich: AdviceFrame, weak: AdviceFrame): boolean {
  if (rich.predicate.lemma !== weak.predicate.lemma ||
      rich.predicate.semanticClass !== weak.predicate.semanticClass ||
      rich.force !== weak.force || !preservesAdviceFrameFacts(weak, rich)) return false;
  for (let index = 0; index < weak.args.length; index += 1) {
    const argument = weak.args[index];
    let ordinal = 0;
    for (let prior = 0; prior < index; prior += 1) {
      if (weak.args[prior].role === argument.role) ordinal += 1;
    }
    let candidate;
    for (const actual of rich.args) {
      if (actual.role === argument.role && ordinal-- === 0) { candidate = actual; break; }
    }
    const value = normalizeLoosePhraseKey(argument.normalized ?? argument.text);
    if (candidate) {
      if (value !== normalizeLoosePhraseKey(candidate.normalized ?? candidate.text)) return false;
      continue;
    }
    // The selected indexed action may resolve a provisional Object into its
    // typed valence, but only for that same source-local nominal value.
    const predicate = weak.predicate;
    if (hasAdviceArgumentFacts(argument) || argument.role !== AdviceArgumentRole.Object ||
        predicate.display || predicate.realizer ||
        predicate.realizerConfig || predicate.codings?.length || predicate.i18n ||
        predicate.semanticComponents?.length || !rich.predicate.display ||
        !resolveMedicationInstructionAction(rich.predicate.lemma)?.acceptsAmount ||
        !rich.args.some(actual => actual.role === AdviceArgumentRole.Amount && actual.quantity && actual.span &&
          actual.span.start >= weak.span.start && actual.span.end <= weak.span.end &&
          value === normalizeLoosePhraseKey(actual.text))) return false;
  }
  return true;
}

function instructionRefines(rich: HpsgInstructionFeature, weak: HpsgInstructionFeature): boolean {
  if (rich.coding?.code || weak.coding?.code || !rich.frames?.length || !weak.frames?.length) return false;
  for (const frame of weak.frames) {
    let overlapping: AdviceFrame | undefined;
    for (const candidate of rich.frames) {
      const nested = candidate.span.start <= frame.span.start && frame.span.end <= candidate.span.end ||
        frame.span.start <= candidate.span.start && candidate.span.end <= frame.span.end;
      if (!nested) continue;
      if (overlapping) return false;
      overlapping = candidate;
    }
    if (!overlapping || !instructionFrameRefines(overlapping, frame)) return false;
  }
  return true;
}

/** Selected action constituents share by identity. Competing overlapping
 * readings cannot both contribute commands to one chart analysis. */
function mergeInstructionActions(
  left: HpsgSynsem["valence"]["instructionActions"], right: HpsgSynsem["valence"]["instructionActions"]
): HpsgSynsem["valence"]["instructionActions"] | null {
  if (!left?.length) return right;
  if (!right?.length) return left;
  const result = left.slice();
  for (const action of right) {
    if (result.indexOf(action) >= 0) continue;
    const overlap = result.findIndex(prior => prior.span.start < action.span.end && action.span.start < prior.span.end);
    if (overlap >= 0) {
      const merged = mergeSelectedActionReadings(result[overlap], action);
      if (!merged) return null;
      result[overlap] = merged;
    } else result.push(action);
  }
  return result.sort((a, b) => a.span.start - b.span.start);
}

/** The clocks whose end is after the Object's start and at or before its
 * lexical tail form one interval in end order. A range minimum over their
 * starts answers whether any such Clock covers that Object start. */
class ObjectTailClocks {
  private readonly ranges: TextRange[];
  private readonly minimum: number[];
  private readonly size: number;

  constructor(ranges: TextRange[]) {
    this.ranges = ranges.slice().sort((a, b) => a.end - b.end);
    let size = 1;
    while (size < ranges.length) size *= 2;
    this.size = size;
    this.minimum = new Array<number>(size * 2).fill(Infinity);
    for (let i = 0; i < this.ranges.length; i++) this.minimum[size + i] = this.ranges[i].start;
    for (let i = size - 1; i > 0; i--)
      this.minimum[i] = Math.min(this.minimum[i * 2], this.minimum[i * 2 + 1]);
  }

  private after(end: number): number {
    let lo = 0, hi = this.ranges.length;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (this.ranges[mid].end <= end) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  overlaps(start: number, end: number): boolean {
    let lo = this.after(start) + this.size, hi = this.after(end) + this.size;
    while (lo < hi) {
      if (lo % 2) {
        if (this.minimum[lo] <= start) return true;
        lo++;
      }
      if (hi % 2) {
        hi--;
        if (this.minimum[hi] <= start) return true;
      }
      lo = Math.floor(lo / 2);
      hi = Math.floor(hi / 2);
    }
    return false;
  }
}

/** An uncoded lexical remainder may be the end of an Object already
 * selected by the other daughter. Index actual Object source endpoints
 * once for this instruction merge. Candidate ownership is still checked. */
class SelectedObjectTails {
  private objects?: Map<number, Array<{ action: AdviceFrame; arg: AdviceArgument }>>;
  private clocks?: Map<AdviceFrame | undefined, ObjectTailClocks>;
  constructor(private readonly actions: readonly AdviceFrame[],
    private readonly left?: HpsgClockDaughter[], private readonly right?: HpsgClockDaughter[]) {}

  private clockBeforeTail(action: AdviceFrame, start: number, end: number): boolean {
    if (!this.left?.length && !this.right?.length) return false;
    let clocks = this.clocks;
    if (!clocks) {
      const groups = new Map<AdviceFrame | undefined, TextRange[]>();
      for (const rows of [this.left, this.right]) for (const clock of rows ?? []) {
        const origin = clock.owner && selectedActionOrigin(clock.owner);
        const ranges = groups.get(origin);
        if (ranges) ranges.push(clock.sourceRange);
        else groups.set(origin, [clock.sourceRange]);
      }
      this.clocks = clocks = new Map();
      for (const [origin, ranges] of groups) clocks.set(origin, new ObjectTailClocks(ranges));
    }
    return !!(clocks.get(undefined)?.overlaps(start, end) ||
      clocks.get(selectedActionOrigin(action))?.overlaps(start, end));
  }

  has(row: HpsgInstructionFeature): boolean {
    if (row.coding || row.i18n || row.frames?.length !== 0 || row.attachment !== "administration" ||
        row.evidence?.length !== 1) return false;
    const source = row.evidence[0];
    if (source.lexicalCategory !== "instruction" || source.spans.length !== 1) return false;
    const tail = source.spans[0];
    if (tail.start >= tail.end) return false;
    let objects = this.objects;
    if (!objects) {
      this.objects = objects = new Map();
      for (const action of this.actions) for (const arg of action.args) {
        const span = arg.span;
        if (arg.role !== AdviceArgumentRole.Object || !span ||
            action.span.start >= span.start || span.end > action.span.end) continue;
        const entries = objects.get(span.end);
        if (entries) entries.push({ action, arg });
        else objects.set(span.end, [{ action, arg }]);
      }
    }
    const entries = objects.get(tail.end);
    if (!entries) return false;
    for (const { action, arg } of entries) {
      const span = arg.span!;
      if (span.start >= tail.start || span.end !== tail.end) continue;
      // A selected Clock can occupy the start of a provisional Object.
      // Its preposition belongs to the Clock, not to the separate row.
      if (action.predicate.semanticClass === "administration" &&
          this.clockBeforeTail(action, span.start, tail.start)) continue;
      // A provisional Object over the selected Amount does not establish
      // ownership of subsequent words. A licensed nominal connector has
      // already bound its own complement in opaqueInstructionDaughters.
      if (!hasAdviceArgumentFacts(arg) && action.predicate.semanticClass === "administration" &&
          action.args.some(part => part.role === AdviceArgumentRole.Amount && part.quantity &&
            part.span?.start === span.start && part.span.end <= tail.start)) continue;
      return true;
    }
    return false;
  }
}

function mergeInstructions(
  left: HpsgInstructionFeature[] | undefined,
  right: HpsgInstructionFeature[] | undefined,
  consumed?: ReadonlySet<HpsgInstructionFeature>,
  actions?: readonly AdviceFrame[], first?: HpsgClockDaughter[], second?: HpsgClockDaughter[]
): HpsgInstructionFeature[] | undefined {
  const leftLength = left?.length ?? 0;
  const rightLength = right?.length ?? 0;
  if (!leftLength && !rightLength) return undefined;
  if (leftLength && rightLength && !consumed?.size) {
    const joined = joinDisjointInstructionSources(left!, right!);
    if (joined) return joined;
  }
  const result: HpsgInstructionFeature[] = [];
  let occurrences: InstructionOccurrenceIndex | undefined;
  const objects = actions?.length ? new SelectedObjectTails(actions, first, second) : undefined;
  let priorEnd = -Infinity;
  // Undefined: none; one exact row; null: multiple unlocated rows.
  let unlocated: HpsgInstructionFeature | null | undefined;
  for (let index = 0; index < leftLength + rightLength; index++) {
    const instruction = index < leftLength ? left![index] : right![index - leftLength];
    if (consumed?.has(instruction) || objects?.has(instruction)) continue;
    if (leftLength + rightLength === 1) return [instruction];
    const frames = instruction.frames;
    if (!frames?.length) {
      // Without frames refinement fails in both directions, but occurrence
      // is unrestricted. Keep the ordinary text/coding comparison below.
      unlocated = unlocated === undefined ? instruction : null;
    } else {
      // Every frame must be positive and beyond *all* prior frames. Compare
      // against the old boundary: frames inside one row may nest or reorder.
      let separate = true, end = priorEnd;
      for (const frame of frames) {
        const span = frame.span;
        if (!(span.start < span.end)) { separate = false; end = Infinity; break; }
        if (span.start < priorEnd) separate = false;
        if (span.end > end) end = span.end;
      }
      // Including rows later discarded or removed is conservative.
      priorEnd = end;
      // A coded row cannot refine or be refined; it can still duplicate.
      if (!separate && !instruction.coding?.code) {
        if (result.some(candidate => instructionRefines(candidate, instruction))) continue;
        for (let index = result.length - 1; index >= 0; index -= 1) {
          if (instructionRefines(instruction, result[index])) {
            occurrences?.remove(result[index]);
            result.splice(index, 1);
          }
        }
      } else if (separate && (unlocated === undefined || unlocated !== null && unlocated.text !== instruction.text)) {
        // Neither containment nor equal source occurrence is possible.
        result.push(instruction);
        occurrences?.add(instruction);
        continue;
      }
    }
    if (!result.length ||
        !(occurrences ??= new InstructionOccurrenceIndex(left, right, result)).has(instruction)) {
      result.push(instruction);
      occurrences?.add(instruction);
    }
  }
  return result.length ? result : undefined;
}

interface ActionFactor {
  end: number;
  originEnd: number;
  following?: Map<AdviceFrame, ActionFactor>;
  members?: AdviceFrame[];
}

interface ActionSequences {
  root: ActionFactor;
  prefixes: WeakMap<AdviceFrame[], ActionFactor>;
}

const actionFactors = new WeakMap<HpsgUnificationContext, ActionSequences>();

/** An edge certifies a positive, disjoint span on both the Action and
 * its source origin. Reuse that proof only for the same actual prefix
 * and frame. A duplicate, overlap or reordered origin still needs the
 * ordinary refinement operator and complete material search. */
function orderedActionFactor(
  context: HpsgUnificationContext, left: AdviceFrame[], right: AdviceFrame[]
): ActionFactor | undefined {
  let sequences = actionFactors.get(context);
  if (!sequences) actionFactors.set(context, sequences = {
    root: { end: -1, originEnd: -1 }, prefixes: new WeakMap()
  });
  const prefix = sequences.prefixes.get(left);
  let node = prefix ?? sequences.root;
  for (let i = prefix ? left.length : 0; i < left.length + right.length; i++) {
    const frame = i < left.length ? left[i] : right[i - left.length];
    let child = node.following?.get(frame);
    if (!child) {
      if (!frame || !(frame.span.start >= node.end && frame.span.end > frame.span.start)) return;
      const origin = selectedActionOrigin(frame);
      if (!(origin.span.start >= node.originEnd && origin.span.end > origin.span.start)) return;
      child = { end: frame.span.end, originEnd: origin.span.end };
      (node.following ??= new Map()).set(frame, child);
    }
    node = child;
    if (i + 1 === left.length) sequences.prefixes.set(left, node);
  }
  // The split still belongs to the join. Different associations may
  // produce the same exact sequence, with distinct reference domains.
  if (!node.members) {
    node.members = orderedActionMembers(left, right);
    sequences.prefixes.set(node.members, node);
  }
  return node;
}

/** Both a registered pronoun and a missing Object require a complete
 * medication in the other daughter. Only Object and Theme can supply it.
 * Keep this a necessary condition. The full reference proof still selects
 * the antecedent, tests intervening material and preserves its wording. */
function carriesMedicationMaterial(actions: readonly AdviceFrame[]): boolean {
  for (const action of actions) for (const arg of action.args)
    if (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) return true;
  return false;
}

/** A composed qualifier replaces at least one uncoded frame-bearing row.
 * Its second witness must be another such row or a scoped coded row.
 * No single-row program can introduce its own second witness. */
function hasInstructionWitnesses(rows: HpsgInstructionFeature[] | undefined, scoped: boolean): boolean {
  let open = 0, coded = false;
  if (rows && rows.length > 1) for (const row of rows) {
    if (!row.frames?.length) continue;
    if (row.coding) coded = scoped;
    else if (!row.i18n && !row.unresolvedMaximum && !row.textualMaximum) open++;
    if (open > 1 || open && coded) return true;
  }
  return false;
}

/** A reference bond, closed nonfinite complement or actual connector belongs
 * to the two selected daughters. Compose its registered instruction witness
 * here; a later graph consumer only annotates that already selected group. */
function composeMaterialReferenceInstructions(
  left: HpsgSynsem, right: HpsgSynsem, actions: AdviceFrame[] | undefined,
  instructions: HpsgInstructionFeature[] | undefined, context: HpsgUnificationContext,
  split: number | undefined, pendingConditionTargets?: readonly AdviceFrame[],
  dischargedManners?: ReadonlySet<HpsgInstructionFeature>
): { actions: AdviceFrame[]; instructions: HpsgInstructionFeature[] | undefined } | undefined {
  const leftActions = left.valence.instructionActions, rightActions = right.valence.instructionActions;
  if (!actions?.length || !leftActions?.length || !rightActions?.length) return undefined;
  let bindings: { original: AdviceFrame; selected: AdviceFrame; opposite: readonly AdviceFrame[] }[] | undefined;
  const locale = context.sourceLocale;
  const native = canPlanNativeUnification(context);
  // Ordered origins certify direction only. Resolve each possible
  // reference against the actual opposite daughter on every join.
  const fromLeft = !native || carriesMedicationMaterial(leftActions);
  const fromRight = !native || split === undefined && carriesMedicationMaterial(rightActions);
  let selected = actions;
  // A selected medication must precede its reference. With a proved
  // ordered split only the right daughter can need a new binding.
  if (fromLeft || fromRight) for (let index = split ?? 0; index < actions.length; index++) {
    const frame = actions[index];
    // The shared proof handles both an authored reference and omitted material.
    // The latter retains its empty argument position rather than a new Object.
    let opposite = leftActions;
    if (split === undefined) {
      const origin = selectedActionOrigin(frame);
      const inLeft = leftActions.some(value => selectedActionOrigin(value) === origin);
      const inRight = rightActions.some(value => selectedActionOrigin(value) === origin);
      if (inLeft === inRight || !(inLeft ? fromRight : fromLeft)) continue;
      if (inLeft) {
        opposite = rightActions;
        // A material antecedent must precede the reference. An independent
        // directive whose actual AND still separates every opposite Action
        // cannot select a material in that later daughter.
        const boundary = frame.polarity === AdvicePolarity.Negate
          ? left.valence.instructionDirectives?.find(d => d.independentRightBoundary &&
              selectedActionOrigin(d.frame) === origin)?.independentRightBoundary?.sourceRange
          : undefined;
        if (boundary && frame.span.end <= boundary.start &&
            rightActions.every(action => action.span.start >= boundary.end)) continue;
      }
    }
    const arguments_ = boundAdviceMaterialReferenceArguments(frame, actions, locale, opposite);
    if (!arguments_) continue;
    let bound = frame;
    for (let position = 0; position < arguments_.length; position++)
      if (arguments_[position] !== frame.args[position]) bound = selectActionArgument(bound, arguments_[position]);
    if (bound !== frame) {
      if (selected === actions) selected = actions.slice();
      selected[index] = bound;
    }
    (bindings ??= []).push({ original: frame, selected: bound, opposite });
  }
  const closedComplement = (directive: NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>[number]) =>
    directive.complementRelation === AdviceRelation.Without && directive.activityForm === "nonfinite" &&
    directive.frame.polarity === AdvicePolarity.Negate && directive.complementSource?.start === directive.frame.span.start &&
    directive.complementSource.end === directive.frame.span.end;
  const leftComplement = left.valence.instructionDirectives?.find(closedComplement);
  const complement = leftComplement ?? right.valence.instructionDirectives?.find(closedComplement);
  const hasJoint = left.cont.instructionRelationMarkers?.some(marker => marker.kind === AdviceRelation.Then) ||
    right.cont.instructionRelationMarkers?.some(marker => marker.kind === AdviceRelation.Then) ||
    left.cont.clinicalAdjunct?.programBoundary?.kind === AdviceRelation.Then ||
    right.cont.clinicalAdjunct?.programBoundary?.kind === AdviceRelation.Then ||
    left.valence.instructionCoordinations?.some(link => link.coordination === "conjunction") ||
    right.valence.instructionCoordinations?.some(link => link.coordination === "conjunction");
  // A named medication repeated on adjacent Actions can itself support a
  // shared-reference rule. It does not supply a connector, an omitted
  // argument or a relation. Retain both exact occurrences as witnesses.
  let repeated: readonly [AdviceFrame, AdviceFrame] | undefined;
  if (!bindings?.length && !complement && !hasJoint) {
    const previous = leftActions[leftActions.length - 1], next = rightActions[0];
    const position = split ?? actions.indexOf(next);
    if (position <= 0 || actions[position - 1] !== previous || actions[position] !== next ||
        !repeatedMedicationMaterial(previous, next) ||
        left.valence.instructionCoordinations?.length || right.valence.instructionCoordinations?.length ||
        left.cont.instructionRelationMarkers?.length || right.cont.instructionRelationMarkers?.length ||
        left.cont.clinicalAdjunct?.programBoundary || right.cont.clinicalAdjunct?.programBoundary) return undefined;
    repeated = [previous, next];
  }
  // Most conjunctions never establish a coding or a reference. Only an
  // actual row lookup needs occurrence and predecessor membership.
  let selectedOccurrences: ReturnType<typeof selectedActionOccurrences> | undefined;
  const currentAction = (frame: AdviceFrame) =>
    (selectedOccurrences ??= selectedActionOccurrences(selected)).current(frame);
  let rows = bindings?.length ? instructions?.map(row => {
    let changed = false;
    const frames = row.frames?.map(frame => {
      // A full row follows the actual referent constructor once. Local argument
      // projections are not predecessors of the selected whole Action.
      const current = currentAction(frame);
      if (current && current !== frame) { changed = true; return current; }
      const binding = bindings.find(value => selectedActionOrigin(value.original) === selectedActionOrigin(frame));
      if (!binding) return frame;
      let result = frame;
      for (const argument of binding.selected.args) {
        if (!argument.medicationReferenceI18n || !argument.span) continue;
        const prior = result.args.find(value => value.role === argument.role && value.span &&
          value.span.start === argument.span!.start && value.span.end === argument.span!.end);
        if (!prior || prior === argument) continue;
        result = selectActionArgument(result, { ...prior,
          i18n: { ...argument.i18n, ...prior.i18n }, medicationReferenceI18n: argument.medicationReferenceI18n });
      }
      if (result !== frame) changed = true;
      return result;
    });
    return changed ? { ...row, frames } : row;
  }) : instructions;
  // A selected Manner row deliberately keeps its local argument subset. Its
  // existing daughter records the exact row, current Action and shared argument;
  // it supports that occurrence without becoming a second full Action row.
  const rowSupports = (row: HpsgInstructionFeature, frame: AdviceFrame): boolean => {
    for (const value of row.frames ?? [])
      if (currentAction(value) === frame) return true;
    for (const daughter of [left, right]) for (const manner of daughter.valence.instructionManners ?? []) {
      if (manner.instruction !== row || currentAction(manner.frame) !== frame ||
          frame.args.indexOf(manner.argument) < 0) continue;
      for (const value of row.frames ?? []) if (value.args.indexOf(manner.argument) >= 0) return true;
    }
    return false;
  };
  // The witness is licensed before provider labels are installed. Neither
  // requested locale nor its translations can change its ownership or polarity.
  // A local Manner is discharged from independent publication when its Action
  // differs from the canonical Method. The very same daughter can still support
  // a joint qualifier replacing an actual remaining instruction.
  const local = hasJoint && rows?.length && dischargedManners ? Array.from(dischargedManners) : undefined;
  const witnesses = local ? rows!.concat(local) : rows;
  if (native && (!witnesses || witnesses.length < 2))
    return bindings?.length ? { actions: selected, instructions: rows } : undefined;
  const scoped = selectedAdviceCodingFrames(actions, left, right);
  if (repeated && scoped !== actions) return undefined;
  const codingFrames = scoped ?? actions;
  if (native && !hasInstructionWitnesses(witnesses, codingFrames !== actions))
    return bindings?.length ? { actions: selected, instructions: rows } : undefined;
  const supportingOccurrences: AdviceFrame[][] = [];
  // A reference or joint must select a witness on each daughter.
  // Closed nonfinite complements can carry a separate directive frame,
  // so keep the complete matcher there. Scope preserves frame positions.
  const boundary = complement ? undefined : split;
  const definitions = matchComposedAdviceCodings(codingFrames, locale, supportingOccurrences, boundary, !!repeated);
  for (let definitionIndex = 0; definitionIndex < definitions.length; definitionIndex++) {
    const definition = definitions[definitionIndex];
    if (!definition.coding) continue;
    const witness = supportingOccurrences[definitionIndex].map(frame => actions[codingFrames.indexOf(frame)]);
    const referenced = bindings?.some(binding => witness.indexOf(binding.original) >= 0 && witness.some(frame =>
      binding.opposite.some(value => selectedActionOrigin(value) === selectedActionOrigin(frame))));
    const complemented = complement && witness.some(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(complement.frame)) && witness.some(frame =>
      (leftComplement ? rightActions : leftActions).some(value =>
        selectedActionOrigin(value) === selectedActionOrigin(frame)));
    const owns = (values: readonly AdviceFrame[], frame: AdviceFrame) =>
      values.some(value => selectedActionOrigin(value) === selectedActionOrigin(frame));
    let joined = false;
    if (hasJoint) for (const daughter of [left, right]) {
      if (daughter.valence.instructionCoordinations?.some(link => link.coordination === "conjunction" &&
          owns(witness, link.left) && owns(witness, link.right) &&
          owns(leftActions, link.left) && owns(rightActions, link.right))) joined = true;
      const boundary = (marker: NonNullable<HpsgSynsem["cont"]["instructionRelationMarkers"]>[number]) =>
        marker.kind === AdviceRelation.Then &&
        witness.some(frame => owns(leftActions, frame) && frame.span.end <= marker.sourceRange.start) &&
        witness.some(frame => owns(rightActions, frame) && marker.sourceRange.end <= frame.span.start);
      if (daughter.cont.instructionRelationMarkers?.some(boundary) ||
          daughter.cont.clinicalAdjunct?.programBoundary && boundary(daughter.cont.clinicalAdjunct.programBoundary)) joined = true;
    }
    if (!referenced && !complemented && !joined &&
        !(repeated && repeated.every(frame => witness.indexOf(frame) >= 0))) continue;
    // An unclosed condition can change the required relation of an
    // otherwise matching Action. Preserve its lexical row until the
    // actual condition has selected its full set of conjuncts.
    if (pendingConditionTargets && witness.some(frame => owns(pendingConditionTargets, frame))) continue;
    const frames = witness.map(frame => selected[actions.indexOf(frame)]);
    // A row can also own an independent coordinated prohibition. Carry its
    // complete actual frame group; the existing coding consumer keeps every
    // uncovered sibling rather than treating the code as the whole program.
    if (joined) for (const row of rows ?? []) {
      if (row.coding || row.i18n || row.unresolvedMaximum || row.textualMaximum ||
          !row.frames?.some(frame => owns(witness, frame))) continue;
      const current = row.frames.map(frame => selected.find(value =>
        selectedActionOrigin(value) === selectedActionOrigin(frame) && instructionFrameRefines(value, frame)));
      if (current.some(frame => !frame)) continue;
      for (const frame of current) if (frame && frames.indexOf(frame) < 0) frames.push(frame);
    }
    frames.sort((a, b) => a.span.start - b.span.start);
    const candidate: HpsgInstructionFeature = { text: definition.text, frames };
    if (!rows?.length) continue;
    const covers = (row: HpsgInstructionFeature) =>
      !row.coding && !row.i18n && !row.unresolvedMaximum && !row.textualMaximum && instructionRefines(candidate, row);
    const covered = rows.filter(covers);
    if (joined && covered.length && local) for (const row of local) if (covers(row)) covered.push(row);
    // A narrower registered warning may already have consumed the final
    // uncoded row. Only a new joint over exact, strictly smaller components
    // can add a summary without replacing any of the constituent rows.
    const fullyCoded = !covered.length;
    if (fullyCoded && (!joined || codingFrames === actions || frames.length !== witness.length ||
        rows.some(row => sameCoding(row.coding, definition.coding) &&
          frames.every(frame => rowSupports(row, frame))))) continue;
    const codedSupport = codingFrames !== actions ? rows.filter(row => {
      if (!row.coding || !row.frames?.length || fullyCoded && row.frames.length >= frames.length) return false;
      const components: AdviceFrame[] = [];
      for (const frame of row.frames) {
        const current = currentAction(frame);
        if (!current || frames.indexOf(current) < 0) return false;
        components.push(codingFrames[selected.indexOf(current)]);
      }
      // The component's registered exclusion belongs to that selected row,
      // not to the other complete instructions now joining it.
      const matched = composedCodedAdviceActions(components, row.coding, locale);
      return fullyCoded ? matched.length === components.length : matched.length > 0;
    }) : undefined;
    if (covered.length + (codedSupport?.length ?? 0) < 2 ||
        !frames.every(frame => covered.some(row => rowSupports(row, frame)) ||
          codedSupport?.some(row => rowSupports(row, frame)))) continue;
    if (codingFrames !== actions) {
      candidate.coding = { ...definition.coding, i18n: definition.i18n };
      if (definition.i18n) candidate.i18n = definition.i18n;
    }
    const support = fullyCoded ? codedSupport! : covered;
    candidate.attachment = support.some(row => row.attachment === "independent") ? "independent" : "administration";
    for (const row of support) candidate.evidence = appendUniqueStructured(candidate.evidence, row.evidence);
    if (fullyCoded) {
      rows = [...rows, candidate];
      continue;
    }
    const replacements: HpsgInstructionFeature[] = [];
    if (frames.length > witness.length) {
      // As in lexical partial-code composition, the registered witness owns
      // only its frames. Keep every other actual row frame separately, in
      // authored order, without changing its coordination or polarity.
      candidate.frames = frames.filter(frame => owns(witness, frame));
      let coded = false;
      for (const frame of frames) {
        if (owns(witness, frame)) {
          if (!coded) { replacements.push(candidate); coded = true; }
        } else {
          const row = covered.find(row => row.frames?.some(value =>
            selectedActionOrigin(value) === selectedActionOrigin(frame)))!;
          replacements.push({ ...row, frames: [frame], wordingIntent: "selected-advice-or-source" });
        }
      }
    } else replacements.push(candidate);
    let emitted = false;
    rows = rows.reduce<HpsgInstructionFeature[]>((result, row) => {
      if (covered.indexOf(row) < 0) result.push(row);
      else if (!emitted) { result.push(...replacements); emitted = true; }
      return result;
    }, []);
  }
  return bindings?.length || rows !== instructions ? { actions: selected, instructions: rows } : undefined;
}

function mergeTemporalValence(
  left: HpsgSynsem["valence"]["temporal"],
  right: HpsgSynsem["valence"]["temporal"]
): HpsgSynsem["valence"]["temporal"] {
  if (!left) return right;
  if (!right) return left;
  return {
    constraints: appendUniqueStructured(left.constraints, right.constraints),
    clocks: appendUniqueStructured(left.clocks, right.clocks),
    eventAnchors: appendUniqueStructured(left.eventAnchors, right.eventAnchors),
    dayOnset: left.dayOnset ?? right.dayOnset,
    ...(left.periodHeader || right.periodHeader ? { periodHeader: left.periodHeader ?? right.periodHeader } : {}),
    durations: appendUniqueStructured(left.durations, right.durations),
    doseRanges: appendSourceRanges(left.doseRanges, right.doseRanges),
    recurrenceRanges: appendSourceRanges(left.recurrenceRanges, right.recurrenceRanges),
    coordinationRanges: appendSourceRanges(left.coordinationRanges, right.coordinationRanges),
    continuingOnset: left.continuingOnset ?? right.continuingOnset,
    singleDayOnset: left.singleDayOnset ?? right.singleDayOnset,
    singleDayDefault: left.singleDayDefault ?? right.singleDayDefault,
    independentPhaseOrigin: left.independentPhaseOrigin ?? right.independentPhaseOrigin,
    weeklySelectorFrequency: left.weeklySelectorFrequency ?? right.weeklySelectorFrequency,
    independentFrequency: left.independentFrequency ?? right.independentFrequency,
    dailyFrequencyDefault: left.dailyFrequencyDefault ?? right.dailyFrequencyDefault,
    independentCadence: left.independentCadence ?? right.independentCadence,
    countCadences: left.countCadences && right.countCadences
      ? appendSourceRanges(left.countCadences, right.countCadences)
      : left.countCadences ?? right.countCadences
  };
}

function mergePatientInstruction(
  left: HpsgPatientInstructionFeature | undefined,
  right: HpsgPatientInstructionFeature | undefined
): HpsgPatientInstructionFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left.sourceRange && right.sourceRange) {
    if (left.sourceRange.start <= right.sourceRange.start && right.sourceRange.end <= left.sourceRange.end) return left;
    if (right.sourceRange.start <= left.sourceRange.start && left.sourceRange.end <= right.sourceRange.end) return right;
  }
  if (left.text === right.text) return left;
  return { text: `${left.text}; ${right.text}` };
}

/** Two bare schedule Event complements joined directly by an overt conjunction
 * belong to the Event coordination construction. Closing that same conjunction
 * again through sequential head-first attachment would retain a second
 * structurally distinct synsem (split eventSelections, coordinationRanges and
 * sourceRanges) that multiplies across independent sentences. */
function redundantEventComplementConjunction(
  left: HpsgSynsem,
  right: HpsgSynsem,
  marker: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>,
  context: HpsgUnificationContext
): boolean {
  if (marker.coordination !== "conjunction" || marker.implicit) return false;
  const before = left.cont.eventSelections, after = right.cont.eventSelections;
  if (!before?.length || !after?.length) return false;
  const simple = (selections: NonNullable<HpsgSynsem["cont"]["eventSelections"]>) =>
    selections.every(selection => {
      if (selection.kind !== "complement" || selection.coordination !== undefined ||
          selection.representation !== "schedule" || selection.alternativeDaughters?.length ||
          selection.condition || selection.instruction || selection.immediateBase ||
          selection.timing?.schedule.activityTiming?.length || selection.daughters.length !== 1) return false;
      const daughter = selection.daughters[0];
      return !daughter.quantity && !daughter.cadence && !daughter.unresolved && !daughter.bare &&
        !daughter.relation && !daughter.nominal.action && !daughter.nominal.actionSynsem &&
        daughter.nominal.kind === "event" && !!daughter.nominal.event;
    });
  if (!simple(before) || !simple(after)) return false;
  const range = marker.sourceRange;
  if (!range || !context.sourceText) return false;
  const prior = before[before.length - 1].source, next = after[0].source;
  if (prior.end > range.start || range.end > next.start) return false;
  // Extra authored words between the event phrases and the conjunction keep
  // their own attachment; only the direct coordination is redundant here.
  const separator = /^[\s,;]*$/u;
  return separator.test(context.sourceText(prior.end, range.start)) &&
    separator.test(context.sourceText(range.end, next.start));
}

/** Actual Clock and Event daughters close their selected temporal coordination.
 * Source order and selected ownership keep an outer connective unresolved. */
function closesSelectedTemporalCoordination(
  left: HpsgSynsem, right: HpsgSynsem,
  marker: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>,
  clocks: NonNullable<HpsgSynsem["valence"]["temporal"]>["clocks"],
  events: NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"],
  eventSelections: HpsgSynsem["cont"]["eventSelections"],
  actions: HpsgSynsem["valence"]["instructionActions"]
): boolean {
  const range = marker.sourceRange, a = left.valence.temporal, b = right.valence.temporal;
  const alternative = marker.coordination === "disjunction";
  if (!range || !alternative && marker.coordination !== "conjunction" ||
      left.cont.coordinationMarker && right.cont.coordinationMarker) return false;
  if (alternative && a?.clocks?.length && !b?.clocks?.length && !events?.length &&
      !left.valence.instructionActions?.length && !left.head.dose && !left.head.method &&
      clocks && clocks.length === a.clocks.length && clocks[0].owner && clocks.every(point =>
        point.owner === clocks[0].owner && point.selectedScope === "procedure") &&
      ownsClockAlternative(clocks[0].owner, range, clocks)) return true;
  if (alternative && (!a?.clocks?.length || !b?.clocks?.length || events?.length)) return false;
  // A list of actual administration points and a list of governed
  // clock limits have different valence, even before selecting a head.
  if (clocks && clocks.length > 1 &&
      clocks.some(clock => clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After) &&
      clocks.some(clock => clock.relation !== AdviceRelation.Before && clock.relation !== AdviceRelation.After))
    return false;
  // A comma alone permits a measured Activity to qualify one exact
  // administration time. It does not supply an omitted second dose.
  if (marker.implicit && !alternative && eventSelections?.length === 1 &&
      eventSelections[0].representation === "schedule" && eventSelections[0].owner &&
      eventSelections[0].timing?.schedule.activityTiming?.length === 1 &&
      eventSelections[0].daughters.length === 1 && eventSelections[0].daughters[0].quantity &&
      clocks?.length && !events?.length && !right.head.dose && !right.head.method &&
      !right.valence.instructionActions?.length && left.head.dose && left.head.method &&
      selectedActionOwnsMethod(eventSelections[0].owner, left.head.method)) {
    const activity = eventSelections[0], before = activity.source.end <= range.start;
    if ((before || range.end <= activity.source.start) && clocks.every(clock =>
        !clock.relation && clock.selectedScope === "administration" &&
        (before ? clock.sourceRange.start >= range.end : clock.sourceRange.end <= range.start) &&
        (!clock.owner || selectedActionOrigin(clock.owner) === selectedActionOrigin(activity.owner!)))) return true;
  }
  // A cadence and an Event can modify the same administration. A
  // second Amount, Action or independent recurrence stays separate.
  if (!marker.implicit && eventSelections?.length === 1 &&
      a?.independentCadence && a.recurrenceRanges?.length === 1 &&
      a.recurrenceRanges[0].end <= range.start && !a.clocks?.length && !a.eventAnchors?.length &&
      !right.head.dose && !right.head.method && !right.valence.instructionActions?.length &&
      !right.valence.site && !right.valence.prn && !right.cont.condition && !right.cont.guard &&
      !b?.independentCadence && !b?.clocks?.length &&
      eventSelections[0].owner && left.head.method &&
      selectedActionOwnsMethod(eventSelections[0].owner, left.head.method)) {
    const event = eventSelections[0], owner = event.owner!;
    // An unmeasured Activity supplies an instruction, never another clock.
    // All selected arguments must belong to this very Action, including
    // an internally coordinated nominal with a shared temporal relation.
    if (event.representation === "instruction" && !event.timing && !event.condition &&
        event.instruction?.attachment === "administration" && !events?.length && !b?.eventAnchors?.length &&
        !right.head.schedule && range.end <= event.source.start &&
        right.cont.eventSelections?.some(value => value.source === event.source) &&
        left.head.method.headClass === "administration" && actions?.length === 1 && actions[0] === owner &&
        owner.polarity !== AdvicePolarity.Negate && !owner.modality &&
        event.arguments?.length && event.arguments.every(arg =>
          arg.role === AdviceArgumentRole.Activity && owner.args.indexOf(arg) >= 0) &&
        event.daughters.length && event.daughters.every(daughter => !daughter.quantity && !daughter.unresolved &&
          (daughter.relation === "before" || daughter.relation === "after") &&
          daughter.nominal.kind === "activity" && daughter.nominal.temporalActivity)) return true;
    if (event.timing && event.representation === "schedule" &&
        event.daughters.length === 1 && event.daughters[0].quantity) {
      if (b?.eventAnchors?.length === 1 && range.end <= b.eventAnchors[0].sourceRange.start &&
          events?.length === 1 && events[0].sourceRange === b.eventAnchors[0].sourceRange &&
          events[0].administration && events[0].administration.head.end <= range.start &&
          events[0].selectedScope !== "procedure") return true;
      // A measured external Activity has its own timing, with no daypart
      // anchor. Its cadence is not a separate clock or an extra dose.
      if (!events?.length && !b?.eventAnchors?.length && left.head.dose &&
          event.timing?.schedule.activityTiming?.length === 1 && event.source.start >= range.end &&
          right.cont.eventSelections?.some(value => value.source === event.source)) return true;
    }
  }
  // A bare PreviousTime and its coordinated local Event are two Time
  // complements of the same open head. Keep the reference unresolved:
  // the local Event already occupies this administration's anchor slot.
  const previous = left.head.schedule;
  if (!marker.implicit && previous?.timingReference === "previous" &&
      previous.sourceRanges?.length === 1 && previous.sourceRanges[0].end <= range.start &&
      !left.head.dose && !left.head.method && !right.head.dose && !right.head.method &&
      !actions?.length && !clocks?.length && !a?.eventAnchors?.length &&
      b?.eventAnchors?.length === 1 && range.end <= b.eventAnchors[0].sourceRange.start &&
      events?.length === 1 && events[0].sourceRange === b.eventAnchors[0].sourceRange &&
      !events[0].owner && !events[0].administration && !events[0].selectedScope) return true;
  // An Immediate anchor and a following measured interval can modify
  // the same head. The interval is the recurrence, not another Amount.
  if (a?.eventAnchors?.length === 1 && a.eventAnchors[0].event === EventTiming.Immediate &&
      a.eventAnchors[0].sourceRange.end <= range.start && !a.independentCadence &&
      !a.clocks?.length && !right.head.dose && !right.head.method && !right.valence.instructionActions?.length &&
      b?.independentCadence && b.recurrenceRanges?.length === 1 && range.end <= b.recurrenceRanges[0].start &&
      right.head.schedule?.period !== undefined && right.head.schedule.periodUnit &&
      !b.eventAnchors?.length && !b.clocks?.length && !right.valence.prn &&
      events?.length === 1 && events[0].event === EventTiming.Immediate &&
      events[0].selectedScope !== "procedure") return true;
  // Each selected Time must contribute a position. A pair of Events
  // has the same source and ownership obligations as a pair of Clocks.
  if (!(a?.clocks?.length || a?.eventAnchors?.length) ||
      !(b?.clocks?.length || b?.eventAnchors?.length)) return false;
  // A selected Amount after the coordinator starts another administration,
  // even while both Clock daughters are still awaiting an Action owner.
  if (amountFollowsMarker(left, right, range.end)) return false;
  const before = [...(a?.eventAnchors ?? []), ...(a?.clocks ?? [])];
  const after = [...(b?.eventAnchors ?? []), ...(b?.clocks ?? [])];
  if (!before.every(value => value.sourceRange.end <= range.start) ||
      !after.every(value => range.end <= value.sourceRange.start)) return false;
  // Ownership and scope are the values already selected by the ordinary
  // Clock/Event valence binder in this same mother.
  const daughters = [...before, ...after], selected = [...(events ?? []), ...(clocks ?? [])];
  if (selected.length !== daughters.length || !selected.every(value => daughters.some(daughter =>
      value.sourceRange.start === daughter.sourceRange.start && value.sourceRange.end === daughter.sourceRange.end)))
    return false;
  const occurrences = selectedActionOccurrences(actions ?? []);
  // A schedule Event can supply its selected administering Method
  // to a direct Event in the same open administration Time.
  const administration = actions?.length === 1 && left.head.method?.headClass === "administration" &&
    selectedActionOwnsMethod(actions[0], left.head.method) && eventSelections?.some(event =>
      event.representation === "schedule" && event.administration && event.owner === actions[0])
    ? actions[0] : undefined;
  let owner: AdviceFrame | undefined, scope: "administration" | "procedure" | undefined;
  for (let index = 0; index < selected.length; index++) {
    const value = selected[index];
    let nextOwner = value.owner, nextScope = value.selectedScope;
    if ("event" in value && value.administration && !nextOwner) {
      // Executable Event anchors retain the actual administration object, while
      // their selected Event owns the Action. Follow that projection, not a
      // matching text/span or merely the lexical origin of another occurrence.
      if (nextScope && nextScope !== "administration") return false;
      let found = false;
      for (const event of eventSelections ?? []) {
        if (event.representation !== "schedule" || event.administration !== value.administration ||
            !event.timing?.anchors?.some(anchor =>
              anchor.event === value.event && anchor.sourceRange === value.sourceRange)) continue;
        const current = event.owner && occurrences.current(event.owner);
        if (!current || found && nextOwner !== current) return false;
        nextOwner = current;
        nextScope = "administration";
        found = true;
      }
      if (!found) return false;
    }
    // Without an overt Action, the selected schedule Event and Clock
    // still saturate the same open administration Time. No procedural or
    // independently governed argument may acquire that scope here.
    if (!nextOwner && !nextScope && "event" in value && !value.administration &&
        !actions?.length && clocks?.length && eventSelections?.some(event =>
          !event.owner && !event.administration && event.representation === "schedule" &&
          event.timing?.anchors?.some(anchor => anchor.event === value.event &&
            anchor.sourceRange === value.sourceRange))) nextScope = "administration";
    if (!nextOwner && nextScope === "administration" && "event" in value) nextOwner = administration;
    if (nextOwner) {
      nextOwner = occurrences.current(nextOwner);
      if (!nextOwner) return false;
    }
    if (index === 0) { owner = nextOwner; scope = nextScope; }
    else if (nextOwner !== owner || nextScope !== scope) return false;
  }
  // A procedure can select one Time argument containing the connective
  // and both Clock daughters. An executable choice still needs its own
  // administration in each branch.
  if (alternative) {
    // A complete relative Clock nominal owns the internal link before it
    // finds its Action. Keep that link on Time valence, not in the single
    // open connector slot that the next grammatical coordination needs.
    if (!marker.implicit && scope !== "procedure" && !owner && !actions?.length && !left.head.dose && !right.head.dose &&
        !left.head.method && !right.head.method && !events?.length && clocks?.length &&
        clocks.every(point => (point.relation === AdviceRelation.Before || point.relation === AdviceRelation.After) &&
          point.arguments?.length === point.values.length && point.values.length &&
          point.arguments.every((arg, index) => arg.role === AdviceArgumentRole.Time && arg.relation === point.relation &&
            arg.normalized === point.values[index]))) return true;
    return scope === "procedure" && !!owner && !!clocks && ownsClockAlternative(owner, range, clocks);
  }
  return true;
}

/** A registered non-executable Event is also an actual conjunct. Its
 * original nominal, local frame and (if bound) Action all select the same
 * argument. A merely similar label or inherited lexical origin is not enough. */
function locallySelectedRegisteredEvent(event: HpsgEventSelection, unheaded: boolean): boolean {
  const arg = event.arguments?.[0], d = event.daughters[0], row = event.instruction;
  const frame = row?.frames?.length === 1 ? row.frames[0] : undefined;
  if (event.kind !== "complement" || event.representation !== "instruction" || event.condition || event.initialActivity ||
      !d || event.daughters.length !== 1 || d.unresolved || d.quantity || d.nominal.action || d.nominal.actionSynsem ||
      event.arguments?.length !== 1 || !arg?.conceptId || !arg.span || !arg.relation || arg.quantity ||
      d.nominal.argument?.conceptId !== arg.conceptId || d.nominal.argument.role !== arg.role ||
      row?.attachment !== "administration" || !frame || frame.polarity || frame.modality ||
      frame.args.length !== 1 || frame.args[0] !== arg || frame.span.start !== event.source.start ||
      frame.span.end !== event.source.end || arg.span.start < event.source.start || arg.span.end > event.source.end) return false;
  return event.owner ? !event.owner.polarity && !event.owner.modality &&
    !!selectedLocalEventInstruction(event) && event.owner.args.indexOf(arg) >= 0 : unheaded;
}

/** Authored Time or a registered instruction Event can join another selected
 * Event only when both retain the same actual owner and condition. */
function closesInstructionEventCoordination(
  left: HpsgSynsem, right: HpsgSynsem,
  marker: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>,
  selected: HpsgSynsem["cont"]["eventSelections"]
): boolean {
  const range = marker.sourceRange, before = left.cont.eventSelections, after = right.cont.eventSelections;
  if (!range || marker.coordination !== "conjunction" || !after?.length ||
      left.cont.coordinationMarker && right.cont.coordinationMarker ||
      right.head.method || right.head.dose || right.valence.instructionActions?.length) return false;
  // A selected head can satisfy a delimited adjunct directly. Its own
  // dependent is not an open coordination with an absent second Action.
  if (marker.implicit && after.length === 1 && range.end <= after[0].source.start &&
      !right.valence.prn && !right.cont.guard) {
    const adjunct = selected?.find(value => value.source === after[0].source);
    const owner = adjunct?.owner;
    // A timing daughter retains its schedule even when a provisional head
    // selects an instruction view. Its coding alone cannot close the delimiter.
    if (owner && !adjunct.timing && adjunct.representation === "instruction" && adjunct.arguments?.length &&
        left.valence.instructionActions?.some(action => action.span.end <= range.start &&
          selectedActionOrigin(action) === selectedActionOrigin(owner))) {
      if (!right.head.schedule && adjunct.arguments.every(argument => argument.conceptId || argument.coding?.code))
        return true;
      // A local accompaniment selects the same dosed Action even when the
      // Object has no coding. Any cadence in that daughter must precede
      // the delimiter; a following schedule keeps its own scope.
      const binding = left.head.dose?.actionBinding, ranges = right.head.schedule?.sourceRanges;
      if (binding && selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(owner) &&
          owner.predicate.semanticClass === "administration" && owner.polarity !== AdvicePolarity.Negate &&
          !owner.modality && !adjunct.condition && !right.cont.condition &&
          (!right.head.schedule || ranges?.length && ranges.every(part => part.end <= range.start)) &&
          right.valence.instructions?.length === 1 && right.valence.instructions[0] === after[0].instruction &&
          selectedLocalEventInstruction(adjunct) && adjunct.arguments.every(argument =>
            argument.role === AdviceArgumentRole.Object && argument.relation === AdviceRelation.With &&
            owner.args.indexOf(argument) >= 0)) return true;
    }
  }
  if (!before?.length || !selected?.length) return false;
  let localInstruction = false;
  let first: HpsgEventSelection | undefined;
  const bySource = new Map<TextRange, HpsgEventSelection>();
  for (const current of selected) if (!bySource.has(current.source)) bySource.set(current.source, current);
  const unheaded = !left.head.method && !left.head.dose && !left.valence.instructionActions?.length;
  for (const side of [before, after]) for (const event of side) {
    if (side === before ? event.source.end > range.start : range.end > event.source.start) return false;
    const current = bySource.get(event.source);
    if (!current) return false;
    if (!current.timing) {
      const registered = locallySelectedRegisteredEvent(current, unheaded);
      if (current.representation !== "instruction" || !current.arguments?.length || !registered &&
          !current.daughters.every(daughter => daughter.relation === "before" || daughter.relation === "after"))
        return false;
      localInstruction ||= registered || current.arguments.some(argument =>
        argument.role === AdviceArgumentRole.Time && argument.authoredPhrase);
    }
    if (first && (current.condition !== first.condition ||
        (current.owner ? selectedActionOrigin(current.owner) : undefined) !==
        (first.owner ? selectedActionOrigin(first.owner) : undefined))) return false;
    first ??= current;
  }
  return localInstruction;
}

/** Ordinary unification has one unresolved coordination slot. Two
 * independent implicit conjunctions cannot coordinate Actions with each
 * other. A left delimiter, a selected measure, guard, time choice
 * or negative directive can still discharge its own connector. Keep
 * those dependencies on the exact daughters through preparation. */
export function fixedCoordinationSource(sign: HpsgSign | NativeUnificationSource, left: boolean): number | undefined {
  const meaning = nativeSourceMeaning(sign);
  // Closed independent Actions have no implicit conjunction to project.
  // Semantic sources retain the original marker and all of its guards.
  if (!("valence" in meaning)) return;
  const { head, valence, cont } = meaning;
  const marker = cont.coordinationMarker, range = marker?.sourceRange;
  if (!range || !marker.implicit || marker.coordination !== "conjunction" ||
      !sign.tokens.length || left && range.end >= conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd ||
      head.dose || valence.relativeInterval || cont.regimenAdjustment ||
      valence.prn || valence.instructionCondition || cont.condition || cont.guard ||
      cont.eventSyntax?.kind === "phrase" ||
      cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction ||
      sign.type === "site-sign" || sign.type === "restricted-site-phrase" ||
      valence.opaqueInstruction || valence.instructionCoordinations?.length ||
      valence.instructionWithholding?.length || valence.temporal?.clocks?.length) return;
  for (const action of valence.instructionActions ?? [])
    if (action.polarity === AdvicePolarity.Negate ||
        action.predicate.semanticClass === "withhold-administration") return;
  return range.start;
}

function mergeCoordinationMarker(
  left: HpsgSynsem["cont"]["coordinationMarker"],
  right: HpsgSynsem["cont"]["coordinationMarker"]
): HpsgSynsem["cont"]["coordinationMarker"] | undefined {
  if (!left) return right;
  if (!right) return left;
  // Distinct unresolved connectives remain distinct daughters, even when
  // both are AND. Their own composition must discharge each occurrence.
  return equalStructuredValues(left, right) ? left : undefined;
}

function mergeStructuredFeature<T>(left: T | undefined, right: T | undefined): T | undefined {
  if (!left) return right;
  if (!right) return left;
  return equalStructuredValues(left, right) ? left : undefined;
}

/** Partition the selected dose range without manufacturing a scalar endpoint. */
function divideDoseRange(
  range: NonNullable<HpsgDoseFeature["range"]>, count: number
): NonNullable<HpsgDoseFeature["range"]> {
  return {
    low: range.low === undefined ? undefined : range.low / count,
    high: range.high === undefined ? undefined : range.high / count,
  };
}

/** A divided preparation partitions its carrier, independently of runtime shape. */
function dividedCarrierVolumes(quantity: HpsgDoseFeature["clinicalQuantity"], count: number) {
  return {
    ...(quantity?.rateNumerator ? { rateNumerator: {
      ...quantity.rateNumerator, value: quantity.rateNumerator.value / count
    } } : {}),
    ...(quantity?.carrierVolume ? { carrierVolume: {
      ...quantity.carrierVolume, value: quantity.carrierVolume.value / count
    } } : {})
  };
}

function dividedFrequency(schedule: HpsgScheduleFeature, count: number): HpsgScheduleFeature {
  const frequencyWithinDay = schedule.periodUnit === FhirPeriodUnit.Day &&
    schedule.period !== undefined && schedule.period > 1 && Number.isInteger(schedule.period) &&
    (schedule.periodMax === undefined || schedule.periodMax === schedule.period);
  return { ...schedule, frequency: count, timingCode: undefined,
    ...(frequencyWithinDay ? { frequencyWithinDay: true as const } : {}) };
}

/** With no Action, event, treatment or conditional owner, schedule
 * refinement can only change cadence. Two amounts or two anatomical
 * recipients must fill the same respective slot in ordinary unification. */
function fixedAdministrationOperand({ head, valence, cont }: HpsgSynsem): boolean {
  return !head.method && !valence.instructionActions?.length &&
    !valence.instructionDirectives?.length && !valence.site?.treatmentLocus &&
    !valence.temporal?.constraints?.length && !valence.instructionCoordinations?.length &&
    !cont.eventSelections?.length && !cont.clinicalAdjunct && !cont.regimenAdjustment;
}

/** Only a single administration can own the common Site slot. A second
 * Action, a Material/Object reading or a Destination can instead leave two
 * independent readings. Project those possibilities on the actual selected
 * Action list, shared by its different timing and coordination parents. */
// null means unclaimed, false leaves the ordinary scope search open.
type SiteArgument = AdviceFrame | null | false;
const siteArguments = new WeakMap<AdviceFrame[], WeakMap<TextRange, SiteArgument>>();

function siteArgument(actions: AdviceFrame[], range: TextRange): SiteArgument {
  let row = siteArguments.get(actions);
  const prior = row?.get(range);
  if (prior !== undefined) return prior;
  let owner: SiteArgument = null;
  search: for (const action of actions) for (const argument of action.args) {
    const span = argument.span;
    if (!span || span.end <= range.start || range.end <= span.start) continue;
    if (argument.role !== AdviceArgumentRole.Site || owner && owner !== action) {
      owner = false;
      break search;
    }
    owner = action;
  }
  if (!row) siteArguments.set(actions, row = new WeakMap());
  row.set(range, owner);
  return owner;
}

function independentSiteSlot(site: HpsgSiteFeature, route: HpsgRouteFeature | undefined): TextRange | undefined {
  const range = site.range;
  if (!range || site.attachmentClass === "procedure" || site.administrationOwner || site.destination ||
      site.preparationHeads || site.coordination || site.restrictions?.length ||
      route?.sourceRange?.start === range.start && route.sourceRange.end === range.end) return;
  return range;
}

function eventTouchesSites(events: HpsgSynsem["cont"]["eventSelections"], a: TextRange, b: TextRange): boolean {
  if (!events) return false;
  for (const event of events) {
    const range = event.source;
    if (range.start < a.end && a.start < range.end || range.start < b.end && b.start < range.end) return true;
    const args = event.arguments ?? event.timing?.arguments;
    if (args) for (const argument of args) {
      const span = argument.span;
      if (argument.quantity || span && (span.start < a.end && a.start < span.end ||
          span.start < b.end && b.start < span.end)) return true;
    }
  }
  return false;
}

/** After daughter selection, two unrelated nominals cannot both occupy
 * one administration Site. Require the same Method, ownership and route
 * scope that mergeSite would see. A competing assignment stays open. */
export function conflictingSiteDemands(left: HpsgSynsem, right: HpsgSynsem, context: HpsgUnificationContext): boolean {
  const a = left.valence.site, b = right.valence.site;
  if (!a || !b || left.head.method && right.head.method || left.head.dose && right.head.dose ||
      left.valence.instructionActions?.length && right.valence.instructionActions?.length ||
      (left.valence.instructionAmounts?.length ?? 0) + (right.valence.instructionAmounts?.length ?? 0) > 1 ||
      hasConditionDaughters(left, right) || !canPlanNativeUnification(context)) return false;
  const x = independentSiteSlot(a, left.head.route), y = independentSiteSlot(b, right.head.route);
  if (!x || !y || x.start < y.end && y.start < x.end) return false;
  if (!(a.coding && b.coding && !sameCoding(a.coding, b.coding)) &&
      !(a.text && b.text && context.normalizeSiteText(a.text) !== context.normalizeSiteText(b.text))) return false;
  const method = left.head.method ?? right.head.method;
  const dose = left.head.dose ?? right.head.dose;
  if (method?.doseReference || method && method.headClass !== "administration" || dose?.actionBinding?.nominal ||
      eventTouchesSites(left.cont.eventSelections, x, y) || eventTouchesSites(right.cont.eventSelections, x, y))
    return false;
  const actions = left.valence.instructionActions?.length ? left.valence.instructionActions : right.valence.instructionActions;
  if (!actions?.length) return !a.actionOwner && !b.actionOwner;
  const first = siteArgument(actions, x), second = siteArgument(actions, y);
  if (first === false || second === false || first && second && first !== second) return false;
  const owner = first ?? second;
  if (!owner) return !a.actionOwner && !b.actionOwner;
  if (!method || !selectedActionOwnsMethod(owner, method) ||
      selectedActionAttachment(owner, dose, method) !== "administration") return false;
  const origin = selectedActionOrigin(owner);
  if (a.actionOwner && (!first || selectedActionOrigin(a.actionOwner) !== origin) ||
      b.actionOwner && (!second || selectedActionOrigin(b.actionOwner) !== origin)) return false;
  // A separately bound Amount can move into procedural scope on merge.
  const binding = dose?.actionBinding;
  if (binding && (!binding.preparation || !binding.administration ||
      selectedActionOrigin(binding.administration) !== origin)) return false;
  return selectedMethodScopePair(method, left.head.dose, right.head.dose, actions, undefined,
    right.head.method ? context.sourceTokens : undefined) === method;
}

/** An ordinary lexical Amount may already name an Action. It cannot
 * select a Site without that Action in the daughters. A preparation,
 * reference, Route or treatment locus can still change the owner. */
function fixedSiteOperand(s: HpsgSynsem): boolean {
  const site = s.valence.site!;
  return !site.actionOwner && !site.administrationOwner && !site.destination &&
    site.attachmentClass !== "procedure" && s.head.route?.attachmentClass !== "procedure" &&
    !site.preparationHeads && !site.coordination && !s.head.dose?.actionBinding?.preparation &&
    !s.head.dose?.actionBinding?.administration && fixedAdministrationOperand(s);
}

/** One positive administration may already own one of the Sites.
 * The opposite Site has no second owner and the only Action already
 * selects its Method and Amount. No Material or destination may take
 * the nominal out of the administration slot during refinement. */
function fixedOwnedSite(owner: HpsgSynsem, other: HpsgSynsem): boolean {
  const { head, valence, cont } = owner;
  const site = valence.site!, action = site.actionOwner;
  const binding = head.dose?.actionBinding;
  if (!action || valence.instructionActions?.length !== 1 || valence.instructionActions[0] !== action ||
      valence.instructionDirectives?.length !== 1 || valence.instructionDirectives[0].frame !== action ||
      site.administrationOwner || site.destination || site.coordination || site.treatmentLocus ||
      site.attachmentClass !== "administration" || site.preparationHeads ||
      !binding || binding.frame !== action || binding.administration || binding.preparation ||
      head.method?.headClass !== "administration" || head.method.doseReference ||
      !selectedActionOwnsMethod(action, head.method) ||
      selectedActionAttachment(action, head.dose, head.method) !== "administration" ||
      valence.instructionCoordinations?.length || valence.temporal?.constraints?.length ||
      cont.eventSelections?.length || cont.regimenAdjustment || cont.clinicalAdjunct ||
      other.head.dose?.actionBinding || other.valence.instructionWithholding?.length ||
      !fixedSiteOperand(other) || hasConditionDaughters(owner, other)) return false;
  for (const hold of valence.instructionWithholding ?? []) {
    if (!hold.requiresNegation || selectedActionOrigin(hold.frame) !== selectedActionOrigin(action)) return false;
  }
  const selected = scopeSelectedSite(site, valence.instructionActions, head.dose, head.method, head.route);
  const opposite = scopeSelectedSite(other.valence.site, valence.instructionActions, head.dose, head.method, other.head.route);
  return !!selected && !!opposite && !preferredAttachment(selected, opposite) &&
    (!opposite.actionOwner || opposite.actionOwner === action);
}

function requiresConditionSelection(left: HpsgSynsem, right: HpsgSynsem): boolean {
  return Boolean(left.valence.instructionWithholding?.length || right.valence.instructionWithholding?.length ||
      hasConditionDaughters(left, right));
}

function hasConditionDaughters(left: HpsgSynsem, right: HpsgSynsem): boolean {
  return Boolean(left.valence.opaqueInstruction || right.valence.opaqueInstruction ||
      left.valence.prn || right.valence.prn ||
      left.valence.instructionCondition || right.valence.instructionCondition ||
      left.valence.instructionConditionAntecedents?.length || right.valence.instructionConditionAntecedents?.length ||
      left.valence.instructionReferences?.length || right.valence.instructionReferences?.length);
}

function mergeDose(
  left: HpsgDoseFeature | undefined,
  right: HpsgDoseFeature | undefined,
  primaryHead?: HpsgMethodFeature["sourceRange"]
): HpsgDoseFeature | undefined {
  if (!left || !right) {
    const dose = left ?? right;
    const owner = dose?.actionBinding?.administration ?? dose?.actionBinding?.frame;
    // A sole measured procedural daughter cannot fill an unrelated selected
    // administration's missing Amount. Its actual action keeps the quantity.
    return dose && dose.attachmentClass !== "procedure" && owner && primaryHead &&
      !(owner.span.start <= primaryHead.start && primaryHead.end <= owner.span.end)
      ? { ...dose, attachmentClass: "procedure" } : dose;
  }
  if (left.unresolvedAmount || right.unresolvedAmount) return undefined;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const mergedClass = attachmentClass(left.attachmentClass);
  if (left.actionBinding && right.actionBinding &&
      (selectedActionOrigin(left.actionBinding.frame) !== selectedActionOrigin(right.actionBinding.frame) ||
       left.actionBinding.argument !== right.actionBinding.argument)) {
    // Distinct selected actions retain their local amounts. Only the amount
    // bound to the selected administration head fills the canonical dose slot.
    const ownsHead = (dose: HpsgDoseFeature): boolean => Boolean(primaryHead && dose.actionBinding &&
      (dose.actionBinding.administration ?? dose.actionBinding.frame).span.start <= primaryHead.start &&
      primaryHead.end <= (dose.actionBinding.administration ?? dose.actionBinding.frame).span.end);
    const leftOwns = ownsHead(left), rightOwns = ownsHead(right);
    if (leftOwns !== rightOwns) return leftOwns ? left : right;
    return undefined;
  }
  if (!sameOptionalScalar(left.value, right.value) ||
      !sameOptionalScalar(left.allocation, right.allocation) ||
      !sameOptionalScalar(left.divisionCount, right.divisionCount)) {
    return undefined;
  }
  if (!sameOptionalScalar(left.unit, right.unit) ||
      !sameOptionalScalar(left.comparator, right.comparator)) {
    return undefined;
  }
  if (
    left.range &&
    right.range &&
    (left.range.low !== right.range.low || left.range.high !== right.range.high)
  ) {
    return undefined;
  }
  let value = mergeOptionalScalar(left.value, right.value);
  let unit = mergeOptionalScalar(left.unit, right.unit);
  let range = mergeOptionalScalar(left.range, right.range);
  let divisionCount = mergeOptionalScalar(left.divisionCount, right.divisionCount);
  let clinicalQuantity = mergeStructuredFeature(left.clinicalQuantity, right.clinicalQuantity);
  if (!clinicalQuantity && left.clinicalQuantity && right.clinicalQuantity) {
    // A period total and its independent rate keep separate denominators.
    // The selected division may already be resolved or arrive with the rate.
    const rateDose = left.clinicalQuantity.representation === "rate-quantity" ? left : right;
    const dividedDose = rateDose === left ? right : left;
    const rate = rateDose.clinicalQuantity!, divided = dividedDose.clinicalQuantity!;
    if (rate.representation !== "rate-quantity" || divided.representation !== "dose") return undefined;
    if ("range" in divided.numerator) {
      const count = divided.dividedDoseCount ?? divisionCount;
      if (!divided.dailyTotal || divided.status === "unsupported" || count === undefined || !dividedDose.unit ||
          !sameOptionalScalar(divided.dividedDoseCount, divisionCount) ||
          !sameOptionalScalar(rate.dividedDoseCount, count) || rate.projectedDose || rateDose.range) return undefined;
      if (divided.status === "resolved") {
        if (!dividedDose.range) return undefined;
        range = dividedDose.range;
      } else range = divideDoseRange(divided.numerator.range, count);
      unit = dividedDose.unit;
      clinicalQuantity = { ...rate, dividedDoseCount: count };
      divisionCount = undefined;
    } else {
      if (divided.status !== "resolved" || divided.dividedDoseCount === undefined || !divided.projectedDose ||
          !sameOptionalScalar(rate.dividedDoseCount, divided.dividedDoseCount) ||
          rate.projectedDose && !equalStructuredValues(rate.projectedDose, divided.projectedDose)) return undefined;
      clinicalQuantity = { ...rate, projectedDose: divided.projectedDose,
        dividedDoseCount: divided.dividedDoseCount };
    }
  }
  if (clinicalQuantity && divisionCount !== undefined && clinicalQuantity.dividedDoseCount !== divisionCount &&
      clinicalQuantity.status !== "unsupported" &&
      clinicalQuantity.denominators.some(term => term.dimension === "time")) {
    // An explicit division turns a standalone period total into doses over
    // its authored denominator. The quantity owner distinguishes this from
    // an explicit infusion/AT rate; a separate amount or duration keeps its
    // independent rate unchanged, whichever daughter arrives first.
    const dividedPeriodTotal = clinicalQuantity.representation === "rate-quantity" &&
      clinicalQuantity.dailyTotal &&
      !clinicalQuantity.projectedDose && value === undefined && range === undefined &&
      !clinicalQuantity.administrationDuration;
    const independentRate = clinicalQuantity.representation === "rate-quantity" && !dividedPeriodTotal;
    const rangedActiveDose = range !== undefined && (independentRate ||
      clinicalQuantity.representation === "dose-with-rate-ratio");
    const activeDose = clinicalQuantity.projectedDose ??
      (independentRate || rangedActiveDose
        ? value !== undefined && unit ? {
            value, unit, comparator: mergeOptionalScalar(left.comparator, right.comparator)
          } : undefined
        : clinicalQuantity.numerator);
    if (activeDose) {
      let doseUnit = activeDose.unit;
      // A separate authored dose already owns its unit; patient-mass
      // denominators on an independent infusion rate cannot qualify it.
      if (!clinicalQuantity.projectedDose && !independentRate) {
        for (const term of clinicalQuantity.denominators)
          if (term.dimension !== "time") doseUnit += "/" + term.unit;
      }
      const projectedDose = "range" in activeDose ? undefined : {
        value: activeDose.value / divisionCount, unit: doseUnit,
        ...(activeDose.comparator ? { comparator: activeDose.comparator } : {})
      };
      if ("range" in activeDose) range = divideDoseRange(activeDose.range, divisionCount);
      value = projectedDose?.value;
      unit = doseUnit;
      clinicalQuantity = {
        ...clinicalQuantity, status: "resolved", reviewReason: undefined,
        ...(dividedPeriodTotal ? { representation: "dose" as const } : {}),
        // A carrier preparation also divides its separate administered volume.
        // Its original total stays in numerator; an independent fixed flow-rate
        // numerator stays unchanged.
        ...dividedCarrierVolumes(clinicalQuantity, divisionCount),
        dividedDoseCount: divisionCount, projectedDose
      };
      if (!projectedDose) divisionCount = undefined;
    } else if (rangedActiveDose && range && unit) {
      // Divide the authored active range. A carrier preparation also divides
      // its separate volume; an independent flow rate keeps its numerator.
      range = divideDoseRange(range, divisionCount);
      clinicalQuantity = { ...clinicalQuantity, dividedDoseCount: divisionCount,
        ...dividedCarrierVolumes(clinicalQuantity, divisionCount) };
    }
  } else if (clinicalQuantity?.representation === "rate-quantity" && value !== undefined && unit) {
    // Independently supplied volume and rate are compatible arguments of one
    // administration. Neither may erase the other during feature unification.
    const comparator = mergeOptionalScalar(left.comparator, right.comparator);
    clinicalQuantity = { ...clinicalQuantity, projectedDose: {
      value, unit, ...(comparator ? { comparator } : {})
    } };
  }
  return {
    attachmentClass: mergedClass,
    actionBinding: left.actionBinding ?? right.actionBinding,
    allocation: mergeOptionalScalar(left.allocation, right.allocation),
    ...(left.occurrenceMaximum || right.occurrenceMaximum ? { occurrenceMaximum: true as const } : {}),
    value,
    range,
    unit,
    comparator: mergeOptionalScalar(left.comparator, right.comparator),
    clinicalQuantity,
    divisionCount,
    divisionInstruction: left.divisionInstruction ?? right.divisionInstruction
  };
}

function appendUnique<T>(left: T[] | undefined, right: T[] | undefined): T[] | undefined {
  const leftLength = left?.length ?? 0, rightLength = right?.length ?? 0;
  if (!leftLength && !rightLength) return undefined;
  // Borrow the unchanged source prefix; normalize both inputs before sharing.
  // Duplicates inside either daughter retain the first actual source object.
  const source = leftLength ? left! : right!;
  let result = source, length = 0;
  for (let index = 0; index < leftLength + rightLength; index++) {
    const item = index < leftLength ? left![index] : right![index - leftLength];
    let duplicate = false;
    for (let prior = 0; prior < length; prior++) {
      const candidate = result[prior];
      if (candidate === item) { duplicate = true; break; }
    }
    if (duplicate) continue;
    if (result === source) {
      if (length >= source.length || source[length] !== item) {
        result = source.slice(0, length);
        result.push(item);
      }
    } else result.push(item);
    length++;
  }
  return result === source && length !== source.length ? source.slice(0, length) : result;
}

function appendUniqueStructured<T>(left: T[] | undefined, right: T[] | undefined): T[] | undefined {
  const leftLength = left?.length ?? 0, rightLength = right?.length ?? 0;
  if (!leftLength && !rightLength) return undefined;
  if (leftLength + rightLength > 8) {
    const result: T[] = [];
    const seen = new Map<number, T[]>();
    for (const items of [left, right]) {
      for (const item of items ?? []) {
        const hash = hashStructuredValue(item);
        const bucket = seen.get(hash);
        if (bucket?.some(candidate => equalStructuredValues(candidate, item))) continue;
        if (bucket) bucket.push(item);
        else seen.set(hash, [item]);
        result.push(item);
      }
    }
    return result.length ? result : undefined;
  }
  // Borrow the unchanged source prefix; normalize both inputs before sharing.
  // Duplicates inside either daughter retain the first actual source object.
  const source = leftLength ? left! : right!;
  let result = source, length = 0;
  for (let index = 0; index < leftLength + rightLength; index++) {
    const item = index < leftLength ? left![index] : right![index - leftLength];
    let duplicate = false;
    for (let prior = 0; prior < length; prior++) {
      const candidate = result[prior];
      if (equalStructuredValues(candidate, item)) { duplicate = true; break; }
    }
    if (duplicate) continue;
    if (result === source) {
      if (length >= source.length || source[length] !== item) {
        result = source.slice(0, length);
        result.push(item);
      }
    } else result.push(item);
    length++;
  }
  return result === source && length !== source.length ? source.slice(0, length) : result;
}

/** TextRange has exactly two numeric bounds. Preserve the ordered union's
 * original range objects without hashing their already typed fields. */
function appendSourceRanges<T extends TextRange>(left: T[] | undefined, right: T[] | undefined): T[] | undefined {
  const leftLength = left?.length ?? 0, rightLength = right?.length ?? 0;
  if (!leftLength && !rightLength) return undefined;
  if (leftLength + rightLength > 8) {
    const result: T[] = [];
    const endsByStart = new Map<number, number | Set<number>>();
    for (const ranges of [left, right]) for (const range of ranges ?? []) {
      const ends = endsByStart.get(range.start);
      if (ends === undefined) endsByStart.set(range.start, range.end);
      else if (typeof ends === "number") {
        if (ends === range.end) continue;
        endsByStart.set(range.start, new Set([ends, range.end]));
      } else {
        if (ends.has(range.end)) continue;
        ends.add(range.end);
      }
      result.push(range);
    }
    return result.length ? result : undefined;
  }
  // Borrow the unchanged source prefix; normalize both inputs before sharing.
  // Duplicates inside either daughter retain the first actual source object.
  const source = leftLength ? left! : right!;
  let result = source, length = 0;
  for (let index = 0; index < leftLength + rightLength; index++) {
    const item = index < leftLength ? left![index] : right![index - leftLength];
    let duplicate = false;
    for (let prior = 0; prior < length; prior++) {
      const candidate = result[prior];
      if (candidate.start === item.start && candidate.end === item.end) { duplicate = true; break; }
    }
    if (duplicate) continue;
    if (result === source) {
      if (length >= source.length || source[length] !== item) {
        result = source.slice(0, length);
        result.push(item);
      }
    } else result.push(item);
    length++;
  }
  return result === source && length !== source.length ? source.slice(0, length) : result;
}

type TemporalCoordination = NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["coordinationRanges"]>;

/** A discharged link belongs between its source operands, independently of
 * which child closed first. Packing observes this exact vector. Keep the
 * original edge objects, not one different vector per binary derivation. */
function insertTemporalCoordination(links: TemporalCoordination | undefined, link: TemporalCoordination[number]): TemporalCoordination {
  if (!links?.length) return [link];
  let at = links.length;
  for (let i = 0; i < links.length; i++) {
    const edge = links[i];
    if (edge.start === link.start && edge.end === link.end) return links;
    if (at === links.length && (edge.start > link.start || edge.start === link.start && edge.end > link.end)) at = i;
  }
  const result = links.slice();
  result.splice(at, 0, link);
  return result;
}

function sameOccurrenceCap(
  left: HpsgScheduleFeature["occurrenceCap"],
  right: HpsgScheduleFeature["occurrenceCap"]
): boolean {
  if (!left || !right) return left === right;
  return left.max === right.max && left.period === right.period && left.periodUnit === right.periodUnit;
}

function sameRepeatCycle(
  left: HpsgScheduleFeature["repeatCycle"],
  right: HpsgScheduleFeature["repeatCycle"]
): boolean {
  if (!left || !right) return left === right;
  return left.value === right.value && left.comparator === right.comparator &&
    left.unit === right.unit && left.system === right.system && left.code === right.code;
}

function sameEventWindow(
  left: HpsgScheduleFeature["eventWindow"], right: HpsgScheduleFeature["eventWindow"]
): boolean {
  return !left || !right || left.start === right.start && left.end === right.end;
}

type CycleConstraint = NonNullable<HpsgScheduleFeature["cycleDayConstraint"]>;

function sameCycleCoding(left: NonNullable<CycleConstraint["cycleConcept"]>, right: NonNullable<CycleConstraint["cycleConcept"]>): boolean {
  return left.system === right.system && left.code === right.code && sameOptionalScalar(left.version, right.version);
}

function mergeCycleConstraints(left: CycleConstraint, right: CycleConstraint): CycleConstraint | undefined {
  if (equalStructuredValues(left, right)) return left;
  const domain = left.cycleConcept, otherDomain = right.cycleConcept;
  if (!domain || !otherDomain || !sameCycleCoding(domain, otherDomain) ||
      left.dayOneEvent && right.dayOneEvent && !sameCycleCoding(left.dayOneEvent, right.dayOneEvent) ||
      !sameOptionalScalar(left.startDay, right.startDay) ||
      !sameOptionalScalar(left.maxTreatmentDays, right.maxTreatmentDays) ||
      !sameOptionalScalar(left.periodDays, right.periodDays) ||
      !sameOptionalScalar(left.cycles, right.cycles) ||
      !sameOptionalScalar(left.anchor, right.anchor) ||
      left.days.length && right.days.length && !equalStructuredValues(left.days, right.days)) return undefined;
  const unresolved = "missing-or-unresolved-cycle-anchor";
  if (left.reason !== right.reason && left.reason !== unresolved && right.reason !== unresolved) return undefined;
  const leftOrdinal = left.days.length > 0 || left.startDay !== undefined;
  const rightOrdinal = right.days.length > 0 || right.startDay !== undefined;
  const primary = leftOrdinal || !rightOrdinal && (!left.dayOneEvent || right.dayOneEvent) ? left : right;
  return {
    ...primary,
    // A separate definition already has its own source field. Keep the
    // ordinal wording distinct from any independent note on that definition.
    sourceText: rightOrdinal && left.dayOneEvent && left.sourceText === left.dayOneSourceText
      ? right.sourceText
      : left.sourceText.includes(right.sourceText) ? left.sourceText
      : right.sourceText.includes(left.sourceText) ? right.sourceText
      : left.sourceText + " " + right.sourceText,
    days: left.days.length ? left.days : right.days,
    startDay: left.startDay ?? right.startDay,
    maxTreatmentDays: left.maxTreatmentDays ?? right.maxTreatmentDays,
    dayOneEvent: left.dayOneEvent ?? right.dayOneEvent,
    dayOneSourceText: left.dayOneSourceText ?? right.dayOneSourceText,
    periodDays: left.periodDays ?? right.periodDays,
    cycles: left.cycles ?? right.cycles,
    anchor: left.anchor ?? right.anchor,
    reason: left.reason === unresolved ? right.reason : left.reason
  };
}

/** A selected unquantified generic head can refine the very administration it
 * refers to. Independent complete event daughters retain exact offset equality. */
function refinedAdministrationSchedule(
  target: HpsgScheduleFeature | undefined,
  refinement: HpsgScheduleFeature | undefined,
  targetTemporal: HpsgSynsem["valence"]["temporal"],
  refinementTemporal: HpsgSynsem["valence"]["temporal"],
  actions: AdviceFrame[] | undefined,
  dose: HpsgDoseFeature | undefined,
  events: HpsgSynsem["cont"]["eventSelections"]
): { schedule: HpsgScheduleFeature; actions: AdviceFrame[];
  originalTemporal: HpsgSynsem["valence"]["temporal"]; temporal: HpsgSynsem["valence"]["temporal"];
  events: HpsgSynsem["cont"]["eventSelections"];
  changes?: readonly SelectedEventChange[];
  anchors: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]> } | undefined {
  const eventChoice = !target?.when?.length && !target?.eventAlternatives?.length &&
    Boolean(refinement?.eventAlternatives?.length);
  if (!dose?.actionBinding || !actions?.length ||
      !eventChoice && (!target?.when?.length || refinement?.when?.length !== 1)) return undefined;
  const sameRange = (left: TextRange | undefined, right: TextRange | undefined) =>
    Boolean(left && right && left.start === right.start && left.end === right.end);
  const amountOwner = selectedActionOrigin(dose.actionBinding.frame);
  const administration = actions.find(action => selectedActionOrigin(action) === amountOwner);
  // A later unquantified head can supply an exact Event choice to this Amount.
  // Both the comma construction and a marked temporal adjunct use this same
  // binding. The Event daughters retain the Time discharged from their head.
  if (eventChoice && refinement) {
    const selected = events?.filter(event => event.representation === "schedule" && event.owner &&
      event.administration?.head && refinement.sourceRanges?.some(range =>
        range.start <= event.source.start && event.source.end <= range.end));
    const origin = selected?.length ? selectedActionOrigin(selected[0].owner!) : undefined;
    const frame = origin && actions.find(action => selectedActionOrigin(action) === origin);
    if (selected?.length && origin && frame && administration && frame !== administration &&
        administration.predicate.semanticClass === "administration" &&
        frame.predicate.semanticClass === "administration" && frame.predicate.lemma === administration.predicate.lemma &&
        administration.polarity !== "negate" && frame.polarity !== "negate" &&
        !administration.modality && !frame.modality && frame.force !== "warning" && frame.force !== "caution" &&
        !frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) &&
        amountOwner.span.end <= origin.span.start && selected.every(event =>
          selectedActionOrigin(event.owner!) === origin && sameRange(event.administration!.head, origin.span))) {
      const schedule = mergeSchedule(target, refinement);
      if (schedule) {
        const selectedActions = selectRefiningActionTime(actions, frame, selected);
        const owner = selectedActions.find(action => selectedActionOrigin(action) === origin)!;
        const ownership = { head: origin.span, refines: amountOwner.span };
        const anchors = refinementTemporal?.eventAnchors?.map(value =>
          sameRange(value.administration?.head, origin.span) ? { ...value, administration: ownership } : value) ?? [];
        const changes = selected.map(before => ({ before,
          after: { ...before, owner, administration: ownership } }));
        return { schedule, actions: selectedActions, originalTemporal: refinementTemporal,
          temporal: refinementTemporal && { ...refinementTemporal, eventAnchors: anchors },
          events: changes.map(change => change.after), changes, anchors };
      }
    }
  }
  if (!target?.when?.length || refinement?.when?.length !== 1) return undefined;
  const anchor = refinementTemporal?.eventAnchors?.find(candidate =>
    candidate.event === refinement.when![0] && candidate.nominalEvent === EventTiming.Meal &&
    candidate.relation && candidate.administration?.head);
  const frame = anchor?.administration && actions.find(action =>
    sameRange(selectedActionOrigin(action).span, anchor.administration!.head));
  if (!anchor?.relation || !administration || !frame || frame === administration ||
      administration.predicate.semanticClass !== "administration" ||
      frame.predicate.semanticClass !== "administration" || frame.predicate.lemma !== administration.predicate.lemma ||
      administration.polarity === "negate" || frame.polarity === "negate" || administration.modality || frame.modality ||
      frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ||
      amountOwner.span.end > selectedActionOrigin(frame).span.start) return undefined;
  const owner = amountOwner.span;
  const relation = MEAL_TIMING_BY_RELATION.get(anchor.relation);
  if (!relation || !target.when.every(event => targetTemporal?.eventAnchors?.some(candidate =>
      candidate.event === event && candidate.relation === anchor.relation &&
      candidate.nominalEvent && candidate.nominalEvent !== EventTiming.Meal &&
      relation.get(candidate.nominalEvent) === event && sameRange(candidate.administration?.head, owner))))
    return undefined;
  if (!sameOptionalScalar(target.offset, refinement.offset) ||
      !sameOptionalScalar(target.offsetMin, refinement.offsetMin) ||
      !sameOptionalScalar(target.offsetMax, refinement.offsetMax)) return undefined;
  // The generic event restricts the selected specific events. It adds no new
  // occurrence; all its other schedule constraints still unify normally.
  const schedule = mergeSchedule({ ...target,
    offset: target.offset ?? refinement.offset,
    offsetMin: target.offsetMin ?? refinement.offsetMin,
    offsetMax: target.offsetMax ?? refinement.offsetMax
  }, { ...refinement, when: undefined, offset: undefined, offsetMin: undefined, offsetMax: undefined });
  if (!schedule) return undefined;
  const selectedEvents = events?.filter(event => event.representation === "schedule" &&
    sameRange(event.administration?.head, selectedActionOrigin(frame).span) &&
    refinement.sourceRanges?.some(range => range.start <= event.source.start && event.source.end <= range.end));
  const selectedAdministration = { head: selectedActionOrigin(frame).span, refines: owner };
  const selectedAnchor = { ...anchor, administration: selectedAdministration };
  const changes = selectedEvents?.map(before => ({ before,
    after: { ...before, administration: selectedAdministration } }));
  return { schedule, actions: selectedEvents?.length
    ? selectRefiningActionTime(actions, frame, selectedEvents) : actions,
    originalTemporal: refinementTemporal,
    temporal: { ...refinementTemporal, eventAnchors: refinementTemporal!.eventAnchors!.map(value =>
      value === anchor ? selectedAnchor : value) },
    events: changes?.map(change => change.after), changes,
    anchors: [selectedAnchor] };

}

/** A targeted phase selector identifies an existing Event; its bare selector
 * is not a second measured occurrence beside the replacement's actual Event. */
function selectedAdjustmentEventSchedule(
  target: HpsgSynsem, following: HpsgSynsem,
  targetSchedule: HpsgScheduleFeature | undefined, followingSchedule: HpsgScheduleFeature | undefined
): HpsgScheduleFeature | undefined {
  if (target.cont.regimenAdjustment !== "replace-target" ||
      !target.head.dose && !following.head.dose || target.cont.eventSelections?.length ||
      targetSchedule?.when?.length !== 1 || followingSchedule?.when?.length !== 1 ||
      targetSchedule.when[0] !== followingSchedule.when[0] ||
      targetSchedule.offset !== undefined || targetSchedule.offsetMin !== undefined ||
      targetSchedule.offsetMax !== undefined || targetSchedule.eventAlternatives?.length) return undefined;
  const event = following.cont.eventSelections?.find(selected => selected.representation === "schedule" &&
    selected.timing?.schedule.when?.length === 1 &&
    selected.timing.schedule.when[0] === targetSchedule.when![0] &&
    selected.timing.schedule.offset === followingSchedule.offset &&
    selected.timing.schedule.offsetMin === followingSchedule.offsetMin &&
    selected.timing.schedule.offsetMax === followingSchedule.offsetMax &&
    targetSchedule.sourceRanges?.every(range => range.end <= selected.source.start));
  if (!event) return undefined;
  return mergeSchedule({ ...targetSchedule, when: undefined }, followingSchedule);
}

function mergeSchedule(
  left: HpsgScheduleFeature | undefined,
  right: HpsgScheduleFeature | undefined
): HpsgScheduleFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  const preferred = preferredAttachment(left, right);
  if (preferred) return preferred;
  const mergedClass = attachmentClass(left.attachmentClass);
  // A relative weekday domain closes against its selected antecedent, not a
  // positive weekday daughter inside this same unresolved calendar complement.
  if (left.timingReference === "previous-weekday-complement" && right.dayOfWeek?.length ||
      right.timingReference === "previous-weekday-complement" && left.dayOfWeek?.length) return undefined;
  // Each completed event daughter owns its measure. Bare nominal ellipsis is
  // discharged in the event construction before generic schedule unification.
  if (left.when?.length && right.when?.length &&
      (left.offset !== right.offset || left.offsetMin !== right.offsetMin ||
        left.offsetMax !== right.offsetMax)) return undefined;
  // A completed date/clock association cannot flatten a different dated
  // daughter into independent date and clock sets. Atomic date lists and
  // shared clock lists still combine before this association is complete.
  if (left.calendarEvents?.length && right.calendarEvents?.length &&
      (left.timeOfDay?.length || right.timeOfDay?.length) &&
      !equalStructuredValues(left.calendarEvents, right.calendarEvents) &&
      !equalStructuredValues(left.timeOfDay, right.timeOfDay)) return undefined;
  const cycleConstraint = left.cycleDayConstraint && right.cycleDayConstraint
    ? mergeCycleConstraints(left.cycleDayConstraint, right.cycleDayConstraint)
    : left.cycleDayConstraint ?? right.cycleDayConstraint;
  if (
    (left.eventAlternatives && right.eventAlternatives &&
      !equalStructuredValues(left.eventAlternatives, right.eventAlternatives)) ||
    (left.cycleDayConstraint && right.cycleDayConstraint && !cycleConstraint) ||
    !sameOptionalScalar(left.timingCode, right.timingCode) ||
    !sameOptionalScalar(left.timingReference, right.timingReference) ||
    !sameOptionalScalar(left.treatmentStartOffsetDays, right.treatmentStartOffsetDays) ||
    !sameOptionalScalar(left.phaseStartReference, right.phaseStartReference) ||
    !sameOptionalScalar(left.count, right.count) ||
    !sameOptionalScalar(left.countMax, right.countMax) ||
    !sameOptionalScalar(left.duration, right.duration) ||
    !sameOptionalScalar(left.durationMax, right.durationMax) ||
    !sameOptionalScalar(left.durationUnit, right.durationUnit) ||
    !sameOptionalScalar(left.durationComparator, right.durationComparator) ||
    !sameOptionalScalar(left.durationMaxUnit, right.durationMaxUnit) ||
    !sameOptionalScalar(left.administrationDuration, right.administrationDuration) ||
    !sameOptionalScalar(left.administrationDurationMax, right.administrationDurationMax) ||
    !sameOptionalScalar(left.administrationDurationComparator, right.administrationDurationComparator) ||
    !sameOptionalScalar(left.administrationDurationUnit, right.administrationDurationUnit) ||
    (left.administrationDurationRange && right.administrationDurationRange &&
      !equalStructuredValues(left.administrationDurationRange, right.administrationDurationRange)) ||
    !sameOptionalScalar(left.administrationOffsetMinutes, right.administrationOffsetMinutes) ||
    (left.relativeAdministrationInterval && right.relativeAdministrationInterval &&
      (left.relativeAdministrationInterval.value !== right.relativeAdministrationInterval.value ||
       left.relativeAdministrationInterval.unit !== right.relativeAdministrationInterval.unit)) ||
    !sameOptionalScalar(left.boundsStart, right.boundsStart) ||
    !sameOptionalScalar(left.boundsEnd, right.boundsEnd) ||
    !sameOptionalScalar(left.frequency, right.frequency) ||
    !sameOptionalScalar(left.frequencyMax, right.frequencyMax) ||
    !sameOptionalScalar(left.period, right.period) ||
    !sameOptionalScalar(left.periodMax, right.periodMax) ||
    !sameOptionalScalar(left.periodUnit, right.periodUnit) ||
    (left.clockWindow && right.clockWindow && (
      left.clockWindow.start !== right.clockWindow.start || left.clockWindow.end !== right.clockWindow.end ||
      left.clockWindow.endInclusive !== right.clockWindow.endInclusive)) ||
    !sameOptionalScalar(left.weekdayOrdinal, right.weekdayOrdinal) ||
    !sameOptionalScalar(left.offset, right.offset) ||
    !sameOptionalScalar(left.offsetMin, right.offsetMin) ||
    !sameOptionalScalar(left.offsetMax, right.offsetMax) ||
    !sameOptionalScalar(left.repeatCount, right.repeatCount) ||
    (!sameRepeatCycle(left.repeatCycle, right.repeatCycle) && Boolean(left.repeatCycle && right.repeatCycle)) ||
    !sameEventWindow(left.eventWindow, right.eventWindow) ||
    (!sameOccurrenceCap(left.occurrenceCap, right.occurrenceCap) && Boolean(left.occurrenceCap && right.occurrenceCap))
  ) {
    return undefined;
  }
  const result: HpsgScheduleFeature = { attachmentClass: mergedClass };
  if (left.unresolvedClock || right.unresolvedClock) {
    if (left.unresolvedClock && right.unresolvedClock || left.timeOfDay?.length || right.timeOfDay?.length) return;
    result.unresolvedClock = left.unresolvedClock ?? right.unresolvedClock;
  }
  if (left.unresolvedCalendar || right.unresolvedCalendar) {
    if (left.unresolvedCalendar && right.unresolvedCalendar) return;
    result.unresolvedCalendar = left.unresolvedCalendar ?? right.unresolvedCalendar;
  }
  const eventAlternatives = left.eventAlternatives ?? right.eventAlternatives;
  if (eventAlternatives !== undefined) result.eventAlternatives = eventAlternatives;
  const cycleDayConstraint = cycleConstraint;
  if (cycleDayConstraint !== undefined) result.cycleDayConstraint = cycleDayConstraint;
  const sourceRanges = appendSourceRanges(left.sourceRanges, right.sourceRanges);
  if (sourceRanges !== undefined) result.sourceRanges = sourceRanges;
  const timingCode = mergeOptionalScalar(left.timingCode, right.timingCode);
  if (timingCode !== undefined) result.timingCode = timingCode;
  const timingReference = mergeOptionalScalar(left.timingReference, right.timingReference);
  if (timingReference !== undefined) result.timingReference = timingReference;
  const treatmentStartOffsetDays = mergeOptionalScalar(left.treatmentStartOffsetDays, right.treatmentStartOffsetDays);
  if (treatmentStartOffsetDays !== undefined) result.treatmentStartOffsetDays = treatmentStartOffsetDays;
  const phaseStartReference = mergeOptionalScalar(left.phaseStartReference, right.phaseStartReference);
  if (phaseStartReference !== undefined) result.phaseStartReference = phaseStartReference;
  const count = mergeOptionalScalar(left.count, right.count);
  if (count !== undefined) result.count = count;
  const countMax = mergeOptionalScalar(left.countMax, right.countMax);
  if (countMax !== undefined) result.countMax = countMax;
  const duration = mergeOptionalScalar(left.duration, right.duration);
  if (duration !== undefined) result.duration = duration;
  const durationMax = mergeOptionalScalar(left.durationMax, right.durationMax);
  if (durationMax !== undefined) result.durationMax = durationMax;
  const durationUnit = mergeOptionalScalar(left.durationUnit, right.durationUnit);
  if (durationUnit !== undefined) result.durationUnit = durationUnit;
  const durationComparator = mergeOptionalScalar(left.durationComparator, right.durationComparator);
  if (durationComparator !== undefined) result.durationComparator = durationComparator;
  const durationMaxUnit = mergeOptionalScalar(left.durationMaxUnit, right.durationMaxUnit);
  if (durationMaxUnit !== undefined) result.durationMaxUnit = durationMaxUnit;
  const administrationDuration = mergeOptionalScalar(left.administrationDuration, right.administrationDuration);
  if (administrationDuration !== undefined) result.administrationDuration = administrationDuration;
  const administrationDurationMax = mergeOptionalScalar(left.administrationDurationMax, right.administrationDurationMax);
  if (administrationDurationMax !== undefined) result.administrationDurationMax = administrationDurationMax;
  const administrationDurationComparator = mergeOptionalScalar(left.administrationDurationComparator, right.administrationDurationComparator);
  if (administrationDurationComparator !== undefined) result.administrationDurationComparator = administrationDurationComparator;
  const administrationDurationUnit = mergeOptionalScalar(left.administrationDurationUnit, right.administrationDurationUnit);
  if (administrationDurationUnit !== undefined) result.administrationDurationUnit = administrationDurationUnit;
  const administrationDurationRange = left.administrationDurationRange ?? right.administrationDurationRange;
  if (administrationDurationRange !== undefined) result.administrationDurationRange = administrationDurationRange;
  const administrationOffsetMinutes = mergeOptionalScalar(
      left.administrationOffsetMinutes, right.administrationOffsetMinutes
    );
  if (administrationOffsetMinutes !== undefined) result.administrationOffsetMinutes = administrationOffsetMinutes;
  const relativeAdministrationInterval = left.relativeAdministrationInterval ?? right.relativeAdministrationInterval;
  if (relativeAdministrationInterval !== undefined) result.relativeAdministrationInterval = relativeAdministrationInterval;
  const boundsStart = mergeOptionalScalar(left.boundsStart, right.boundsStart);
  if (boundsStart !== undefined) result.boundsStart = boundsStart;
  const openEndedStart = left.openEndedStart ?? right.openEndedStart;
  if (openEndedStart !== undefined) result.openEndedStart = openEndedStart;
  const boundsEnd = mergeOptionalScalar(left.boundsEnd, right.boundsEnd);
  if (boundsEnd !== undefined) result.boundsEnd = boundsEnd;
  const frequency = mergeOptionalScalar(left.frequency, right.frequency);
  if (frequency !== undefined) result.frequency = frequency;
  const frequencyWithinDay = left.frequencyWithinDay ?? right.frequencyWithinDay;
  if (frequencyWithinDay !== undefined) result.frequencyWithinDay = frequencyWithinDay;
  const frequencyMax = mergeOptionalScalar(left.frequencyMax, right.frequencyMax);
  if (frequencyMax !== undefined) result.frequencyMax = frequencyMax;
  const period = mergeOptionalScalar(left.period, right.period);
  if (period !== undefined) result.period = period;
  const periodMax = mergeOptionalScalar(left.periodMax, right.periodMax);
  if (periodMax !== undefined) result.periodMax = periodMax;
  const periodUnit = mergeOptionalScalar(left.periodUnit, right.periodUnit);
  if (periodUnit !== undefined) result.periodUnit = periodUnit;
  const clockWindow = left.clockWindow ?? right.clockWindow;
  if (clockWindow !== undefined) result.clockWindow = clockWindow;
  const weekdayOrdinal = mergeOptionalScalar(left.weekdayOrdinal, right.weekdayOrdinal);
  if (weekdayOrdinal !== undefined) result.weekdayOrdinal = weekdayOrdinal;
  const offset = mergeOptionalScalar(left.offset, right.offset);
  if (offset !== undefined) result.offset = offset;
  const offsetMin = mergeOptionalScalar(left.offsetMin, right.offsetMin);
  if (offsetMin !== undefined) result.offsetMin = offsetMin;
  const offsetMax = mergeOptionalScalar(left.offsetMax, right.offsetMax);
  if (offsetMax !== undefined) result.offsetMax = offsetMax;
  const repeatCycle = left.repeatCycle ?? right.repeatCycle;
  if (repeatCycle !== undefined) result.repeatCycle = repeatCycle;
  const repeatCount = mergeOptionalScalar(left.repeatCount, right.repeatCount);
  if (repeatCount !== undefined) result.repeatCount = repeatCount;
  const when = appendUnique(left.when, right.when);
  if (when !== undefined) result.when = when;
  const dayOfWeek = appendUnique(left.dayOfWeek, right.dayOfWeek);
  if (dayOfWeek !== undefined) result.dayOfWeek = dayOfWeek;
  const dayOfMonth = appendUnique(left.dayOfMonth, right.dayOfMonth);
  if (dayOfMonth !== undefined) result.dayOfMonth = dayOfMonth;
  const timeOfDay = appendUnique(left.timeOfDay, right.timeOfDay);
  if (timeOfDay !== undefined) result.timeOfDay = timeOfDay;
  const calendarEvents = appendUniqueStructured(left.calendarEvents, right.calendarEvents);
  if (calendarEvents !== undefined) result.calendarEvents = calendarEvents;
  const activityTiming = appendUniqueStructured(left.activityTiming, right.activityTiming);
  if (activityTiming !== undefined) result.activityTiming = activityTiming;
  const eventWindow = left.eventWindow ?? right.eventWindow;
  if (eventWindow !== undefined) result.eventWindow = eventWindow;
  const occurrenceCap = left.occurrenceCap ?? right.occurrenceCap;
  if (occurrenceCap !== undefined) result.occurrenceCap = occurrenceCap;
  const maxDosePerPeriod = appendUniqueStructured(left.maxDosePerPeriod, right.maxDosePerPeriod);
  if (maxDosePerPeriod !== undefined) result.maxDosePerPeriod = maxDosePerPeriod;
  const maxDosePerAdministration = appendUniqueStructured(left.maxDosePerAdministration, right.maxDosePerAdministration);
  if (maxDosePerAdministration !== undefined) result.maxDosePerAdministration = maxDosePerAdministration;
  return result;
}

/** A selected schedule subsumes an authored contribution when the native
 * schedule equation can add that same contribution without changing it. */
export function retainsScheduleContribution(selected: HpsgScheduleFeature, authored: HpsgScheduleFeature): boolean {
  return (!authored.attachmentClass || authored.attachmentClass === selected.attachmentClass) &&
    equalStructuredValues(selected, mergeSchedule(selected, authored));
}

function sameCondition(left: HpsgConditionFeature | undefined, right: HpsgConditionFeature | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.relation === right.relation &&
    left.sourceStart === right.sourceStart && left.sourceEnd === right.sourceEnd &&
    left.targetStart === right.targetStart && left.targetEnd === right.targetEnd;
}

function mergeCondition(
  left: HpsgConditionFeature | undefined,
  right: HpsgConditionFeature | undefined
): HpsgConditionFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  return sameCondition(left, right) ? left : undefined;
}

/** Source occurrences distinguish authored actions, not their clinical target.
 * Equal selected nominals can retain every occurrence without becoming a new
 * predicate or collapsing two independently authored warning spans. */
function conditionTargetMeaning(
  target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>
): NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> {
  const meaning = { ...target };
  delete meaning.sourceActionRanges;
  if (meaning.members) meaning.members = meaning.members.map(conditionTargetMeaning);
  return meaning;
}

function mergeConditionTargetOccurrences(
  left: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>,
  right: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>,
  unions?: Map<TextRange[] | undefined, Map<TextRange[] | undefined, TextRange[]>>
): NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> {
  // A coordinated nominal can share its selected Actions with every
  // member. Preserve that alias only when both operands agree on it.
  if (left.members?.length) unions ??= new Map();
  let row = unions?.get(left.sourceActionRanges);
  let ranges = row?.get(right.sourceActionRanges);
  if (!ranges) {
    // Keep the complete left occurrence list, including repetitions.
    // Only incoming ranges need to be new at this particular target.
    ranges = [...(left.sourceActionRanges ?? [])];
    if (right.sourceActionRanges?.length) {
      const endsByStart = new Map<number, Set<number>>();
      function first({ start, end }: TextRange): boolean {
        let ends = endsByStart.get(start);
        if (!ends) endsByStart.set(start, ends = new Set());
        if (ends.has(end)) return false;
        ends.add(end);
        return true;
      }
      for (const range of ranges) first(range);
      for (const range of right.sourceActionRanges) if (first(range)) ranges.push(range);
    }
    if (unions) {
      if (!row) unions.set(left.sourceActionRanges, row = new Map());
      row.set(right.sourceActionRanges, ranges);
    }
  }
  return {
    ...left,
    ...(ranges.length ? { sourceActionRanges: ranges } : {}),
    ...(left.members ? { members: left.members.map((member, index) =>
      mergeConditionTargetOccurrences(member, right.members![index], unions)) } : {})
  };
}

export function targetConditions(
  prior: HpsgClinicalAdjunctFeature["condition"], added: HpsgClinicalAdjunctFeature["condition"]
): HpsgClinicalAdjunctFeature["condition"] {
  if (!prior) return added;
  if (!added || equalStructuredValues(prior, added)) return prior;
  return { kind: "all", conditions: [prior, added] };
}

export function mergeConditionTargets(
  left: HpsgClinicalAdjunctFeature["conditionTarget"],
  right: HpsgClinicalAdjunctFeature["conditionTarget"]
): HpsgClinicalAdjunctFeature["conditionTarget"] {
  if (!left) return right;
  if (!right || equalStructuredValues(left, right)) return left;
  // The same lexical target is visited again when another Action
  // attaches. Preserve its recipient obligation across that unification.
  if ((left.clockWindow && left.clockWindow === right.clockWindow ||
      left.clockLimit && left.clockLimit === right.clockLimit ||
      left.incompleteClockWindow && right.incompleteClockWindow ||
      measuredWeekdayPoint(left) && left.timeOfDay === right.timeOfDay) && left.dose && left.dose === right.dose &&
      left.sourceActionRanges?.length && left.allocationUnresolved !== right.allocationUnresolved) {
    const selected = left.allocationUnresolved ? left : right;
    const original = left.allocationUnresolved ? right : left;
    if (equalStructuredValues(selected, { ...original, allocationUnresolved: true })) return selected;
  }
  // The calendar daughter is also visited after binding a new warning.
  // Reuse that same occurrence while it belongs to a measured pair.
  if (left.members && separateClockRestrictions(left.members) && measuredWeekdayPoint(right) &&
      left.members.some(member => member.allocationUnresolved && member.dose === right.dose &&
        member.timeOfDay === right.timeOfDay && equalStructuredValues(member, { ...right, allocationUnresolved: true })))
    return left;
  if (equalStructuredValues(conditionTargetMeaning(left), conditionTargetMeaning(right)))
    return mergeConditionTargetOccurrences(left, right);
  // Both holds have selected this administration. Its full dose is
  // available only if both negative guards permit it. Keep each guard
  // on its own Action and Duration as well as the joint allowance.
  if (left.durationBounded && right.durationBounded && left.allocationUnresolved &&
      right.allocationUnresolved && left.condition && right.condition)
    return { durationBounded: true, allocationUnresolved: true, members: [left, right],
      condition: targetConditions(left.condition, right.condition) };
  const flattened: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>[] = [];
  const append = (target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>) => {
    // An aggregate owns its shared restriction; its members name selectors.
    // Only a restriction-free container can be flattened into independent targets.
    if (target.members && !target.excludedDates?.length && !target.excludedWeekdays?.length) {
      for (const member of target.members) append(member);
    } else flattened.push(target);
  };
  append(left);
  append(right);
  const members = appendUniqueStructured(flattened, undefined) ?? [];
  if (members.length === 1) return members[0];
  if (members.every(member => member.allocationUnresolved && (member.clockWindow || member.clockLimit || measuredWeekdayPoint(member)) &&
      member.excludedWeekdays?.length)) return { members, allocationUnresolved: true };
  // Keep separate occurrences distinct. One weekday never scopes a
  // different, already conditioned measured instruction.
  if (members.every(t => t.allocationUnresolved && t.sourceActionRanges?.length === 1) &&
      separateClockRestrictions(members)) {
    const [a, b] = members;
    const x = a.sourceActionRanges![0], y = b.sourceActionRanges![0];
    if (x.end <= y.start || y.end <= x.start) return { members, allocationUnresolved: true };
  }
  // Calendar restrictions belong to their individual selectors. Predicate
  // targets still require the existing single shared condition owner.
  return members.every(member => member.excludedDates?.length || member.excludedWeekdays?.length)
    ? { members } : undefined;
}

function mergeClinicalAdjunct(
  left: HpsgClinicalAdjunctFeature | undefined,
  right: HpsgClinicalAdjunctFeature | undefined
): HpsgClinicalAdjunctFeature | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left.condition && right.condition &&
      !equalStructuredValues(left.condition, right.condition)) {
    return undefined;
  }
  if (left.excludedPosition && right.excludedPosition) return undefined;
  const conditionTarget = mergeConditionTargets(left.conditionTarget, right.conditionTarget);
  if (!conditionTarget && left.conditionTarget && right.conditionTarget) return undefined;
  let withholding = left.withholding === right.withholding ? left.withholding
    : !left.condition ? right.withholding : !right.condition ? left.withholding : undefined;
  // Equal predicates can share one target while retaining separate signed
  // prohibitions. Dropping those Actions turns a pending selector into an
  // unrestricted condition on every member of the standing course.
  if (!withholding && left.conditionTarget && right.conditionTarget && left.withholding && right.withholding &&
      equalStructuredValues(left.withholding.antecedent, right.withholding.antecedent)) {
    withholding = { antecedent: left.withholding.antecedent,
      frames: Array.from(new Set([...left.withholding.frames, ...right.withholding.frames])) };
  }
  if (left.calendarDayCondition && right.calendarDayCondition &&
      !equalStructuredValues(left.calendarDayCondition, right.calendarDayCondition)) return undefined;
  if (left.treatmentPause && right.treatmentPause &&
      !equalStructuredValues(left.treatmentPause, right.treatmentPause)) return undefined;
  if (left.courseStart && right.courseStart &&
      !equalStructuredValues(left.courseStart, right.courseStart)) return undefined;
  if (left.courseEnd && right.courseEnd &&
      !equalStructuredValues(left.courseEnd, right.courseEnd)) return undefined;
  return {
    courseStart: left.courseStart ?? right.courseStart,
    courseEnd: left.courseEnd ?? right.courseEnd,
    treatmentPause: left.treatmentPause ?? right.treatmentPause,
    condition: left.condition ?? right.condition,
    withholding,
    calendarDayCondition: left.calendarDayCondition ?? right.calendarDayCondition,
    conditionTarget,
    excludedPosition: left.excludedPosition ?? right.excludedPosition,
    excludedDates: appendUnique(left.excludedDates, right.excludedDates),
    excludedWeekdays: appendUnique(left.excludedWeekdays, right.excludedWeekdays),
    unresolved: left.unresolved || right.unresolved ? true : undefined,
    localRanges: appendUniqueStructured(left.localRanges, right.localRanges) ?? [],
    evidence: appendUniqueStructured(left.evidence, right.evidence) ?? []
  };
}

function sameScopedAdministration(left: HpsgScopedAdministrationFeature, right: HpsgScopedAdministrationFeature): boolean {
  return sameCondition(left.condition, right.condition);
}

/** Lexical scope lists are unique by owner. Share them until a new scope is added. */
function mergeScopeLists<T>(
  left: T[] | undefined,
  right: T[] | undefined,
  sameScope: (left: T, right: T) => boolean
): T[] | undefined {
  if (!left?.length) return right?.length ? right : undefined;
  if (!right?.length || left === right) return left;
  let result = left;
  nextScope: for (const value of right) {
    for (const existing of result) if (sameScope(existing, value)) continue nextScope;
    if (result === left) result = left.slice();
    result.push(value);
  }
  return result;
}

function scopedInstruction(
  condition: HpsgConditionFeature,
  target: HpsgSynsem,
  actions: readonly AdviceFrame[] = target.valence.instructionActions ?? condition.frames,
  newScope?: HpsgScopedAdministrationFeature
): HpsgInstructionFeature[] | undefined {
  // Scope owns exact selected Action occurrences and their closed opaque
  // coordinate daughters. An unrelated unframed row remains independent.
  const occurrences = selectedActionOccurrences(actions);
  const ownedFrames = new Set<AdviceFrame>();
  for (const frame of condition.frames) {
    const current = occurrences.current(frame);
    if (current) ownedFrames.add(current);
  }
  // The conditioned Action already expresses its own bound arguments. Its
  // local Event view stays in that scope; publishing it again as another
  // instruction would detach those arguments from their selected guard.
  let localRows: Set<HpsgInstructionFeature> | undefined;
  let timedRows: Set<HpsgInstructionFeature> | undefined;
  for (const event of target.cont.eventSelections ?? []) {
    if (newScope && event.instruction && !event.instruction.coding && !event.instruction.i18n &&
        !event.instruction.frames?.length && scopedActivityTiming(newScope, event) &&
        newScope.instructions && newScope.instructions.indexOf(event.instruction) >= 0)
      (timedRows ??= new Set()).add(event.instruction);
    const row = selectedLocalEventInstruction(event);
    if (!row || row.coding || row.i18n || !event.owner) continue;
    const owner = occurrences.current(event.owner);
    if (owner && ownedFrames.has(owner) &&
        event.arguments?.every(argument => owner.args.indexOf(argument) >= 0))
      (localRows ??= new Set()).add(row);
  }
  const opaqueRows = new Set<HpsgInstructionFeature>();
  let independentOpaque = false;
  for (const directive of target.valence.instructionDirectives ?? []) {
    const tail = directive.unresolvedCoordinationTail;
    const owner = occurrences.current(directive.frame);
    if (!tail?.closed || !tail.instruction || !owner || !ownedFrames.has(owner) ||
        (target.valence.instructions?.indexOf(tail.instruction) ?? -1) < 0) continue;
    if (owner.args.indexOf(tail.argument) >= 0) opaqueRows.add(tail.instruction);
    else independentOpaque = true;
  }
  // The known Actions and an independent opaque coordinate retain separate
  // row owners. Their selected condition already travels in this native scope;
  // a second full-source row would falsely claim the opaque daughter's wording.
  if (independentOpaque) return target.valence.instructions;
  // The same Event can complete before or after its governor acquires
  // this condition. In either order the Event retains its exact row
  // and arguments. Only independent instructions belong in the scope
  // alongside the complete Action. Keep coded, translated and opaque
  // rows and never change an inherited scope.
  if (newScope?.instructions) {
    const rows = newScope.instructions;
    let retained: HpsgInstructionFeature[] | undefined;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], copied = row.frames?.length === 1 ? row.frames[0] : undefined;
      // A bare row can be a second view of the exact selected Action,
      // produced by a different lexical construction. Its own scope
      // already carries that frame and the outer row carries the complete
      // conditioned wording. Do not let the duplicate row multiply
      // independent daughter proofs. Any additional authored fact stays.
      let duplicate = false;
      if (copied && copied.sourceText && row.text === copied.sourceText &&
          copied.span.start >= condition.targetStart && copied.span.end <= condition.targetEnd) {
        let plain = true;
        for (const key of Object.keys(row) as Array<keyof HpsgInstructionFeature>) {
          if (key === "text" || key === "frames" || row[key] === undefined) continue;
          plain = false;
          break;
        }
        const owner = plain ? occurrences.current(copied) : undefined;
        duplicate = !!owner && ownedFrames.has(owner) && (owner === copied || equalStructuredValues(owner, copied));
      }
      if (duplicate || localRows?.has(row)) retained ??= rows.slice(0, i);
      else if (retained) retained.push(row);
    }
    if (retained) newScope.instructions = retained.length ? retained : undefined;
  }
  let hasOwnedInstruction = false;
  let evidence: HpsgInstructionFeature["evidence"];
  const targetInstructions = (target.valence.instructions ?? []).filter(instruction => {
    if (localRows?.has(instruction) || timedRows?.has(instruction)) return false;
    const owned = opaqueRows.has(instruction) || instruction.frames?.length &&
      instruction.frames.every(frame => {
        const current = occurrences.current(frame);
        return Boolean(current && ownedFrames.has(current));
      });
    if (owned) {
      hasOwnedInstruction = true;
      if (instruction.evidence?.length)
        evidence = evidence ? evidence.concat(instruction.evidence) : instruction.evidence;
    }
    return !owned;
  });
  // An Event can refine an Action in parallel with its withholding
  // reading. Its complete sibling row stays independent when it
  // carries the very same arguments from that lexical occurrence.
  const bound = condition.boundWithholdingActions;
  let retained = false;
  if (bound?.length) for (let i = 0; i < targetInstructions.length; i++) {
    const row = targetInstructions[i], frame = row.frames?.[0];
    if (row.frames?.length !== 1 || !frame || row.attachment !== undefined || row.evidence !== undefined || row.coding || row.i18n ||
        row.text !== frame.sourceText || !bound.some(action =>
          selectedActionOrigin(action) === selectedActionOrigin(frame) && equalStructuredValues(action, frame))) continue;
    retained = true;
    targetInstructions[i] = { ...row, ...withholdingOccurrence(frame) };
  }
  if (!condition.safety && !hasOwnedInstruction) {
    if (!localRows && !timedRows && !retained) return target.valence.instructions;
    return targetInstructions.length ? targetInstructions : undefined;
  }
  return mergeInstructions(
    [{ text: condition.fullText, frames: condition.frames, evidence }],
    targetInstructions
  );
}

/** A second predicate can surround a closed withholding phrase. Its target
 * includes the first predicate, so the spans differ. Require the same actual
 * bound Action occurrences throughout, with no new directive in the domain. */
function nestedWithholdingScope(
  target: HpsgSynsem, condition: HpsgConditionFeature
): HpsgConditionFeature | undefined {
  const previous = target.cont.clinicalAdjunct?.withholding;
  if (!previous?.frames.length || previous.frames.length !== condition.frames.length) return undefined;
  const occurrences = selectedActionOccurrences(target.valence.instructionActions ?? []);
  for (const scope of target.cont.scopedAdministrations ?? []) {
    const prior = scope.condition, bound = prior.boundWithholdingActions;
    if (bound?.length !== condition.frames.length || prior.frames.length !== bound.length ||
        condition.targetStart > Math.min(prior.targetStart, prior.sourceStart) ||
        condition.targetEnd < Math.max(prior.targetEnd, prior.sourceEnd)) continue;
    if (bound.every((frame, i) => {
      const owner = occurrences.current(frame);
      return owner && occurrences.current(prior.frames[i]) === owner &&
        occurrences.current(previous.frames[i]) === owner && occurrences.current(condition.frames[i]) === owner;
    })) return prior;
  }
  return undefined;
}

/** The same selected withholding action can have independently closed guards.
 * Compose their antecedents before applying its eligibility complement once. */
function mergeScopedWithholdingAdjunct(
  incoming: HpsgClinicalAdjunctFeature | undefined,
  target: HpsgSynsem,
  condition: HpsgConditionFeature,
  actions: readonly AdviceFrame[],
  nestedScope?: HpsgConditionFeature
): HpsgClinicalAdjunctFeature | undefined {
  const previous = target.cont.clinicalAdjunct;
  // Selection has already bound this exact weekday target to one
  // guarded directive. Do not add the same selector again beside the
  // aggregate or demand a weekday on every other prohibition.
  if (incoming?.withholding && previous?.conditionTarget && !previous.withholding &&
      (incoming.conditionTarget?.members?.indexOf(previous.conditionTarget) ?? -1) >= 0)
    return mergeClinicalAdjunct(incoming, { ...previous, conditionTarget: undefined });
  if (!incoming?.withholding || !previous?.withholding)
    return mergeClinicalAdjunct(incoming, previous);
  const selected = incoming.withholding.frames;
  const sameOrigins = (frames: readonly AdviceFrame[]) => selected.length === frames.length &&
    selected.every((frame, index) => selectedActionOrigin(frame) === selectedActionOrigin(frames[index]));
  const priorScope = nestedScope ?? target.cont.scopedAdministrations?.find(scope =>
    scope.condition.targetStart === condition.targetStart &&
    scope.condition.targetEnd === condition.targetEnd && sameOrigins(scope.condition.frames))?.condition;
  if (!selected.length || !priorScope || !sameOrigins(previous.withholding.frames) ||
      !sameOrigins(condition.frames) || !selected.every(frame =>
        actions.some(action => selectedActionOrigin(action) === selectedActionOrigin(frame))))
    return nestedScope ? undefined : mergeClinicalAdjunct(incoming, previous);

  const antecedent = {
    kind: "all" as const,
    conditions: condition.sourceStart < priorScope.sourceStart
      ? [incoming.withholding.antecedent, previous.withholding.antecedent]
      : [previous.withholding.antecedent, incoming.withholding.antecedent]
  };
  const eligibility = { kind: "not" as const, condition: antecedent };
  // A conjunction is wholly day-domain only when both selected operands are.
  const calendarDayCondition = incoming.calendarDayCondition && previous.calendarDayCondition
    ? eligibility : undefined;
  const merged = mergeClinicalAdjunct(
    { ...incoming, condition: eligibility, calendarDayCondition },
    { ...previous, condition: eligibility, calendarDayCondition }
  );
  if (merged) merged.withholding = { antecedent, frames: condition.frames };
  return merged;
}

function mergeConditionAntecedents(
  left: readonly HpsgClosedInstructionCondition[] | undefined,
  right: readonly HpsgClosedInstructionCondition[] | undefined
): readonly HpsgClosedInstructionCondition[] | undefined {
  if (!left?.length) return right;
  if (!right?.length) return left;
  const result = left.slice();
  for (const value of right) {
    const index = result.findIndex(prior => prior.sourceStart === value.sourceStart &&
      prior.sourceEnd === value.sourceEnd && prior.targetStart === value.targetStart && prior.targetEnd === value.targetEnd);
    if (index < 0) result.push(value);
    else if (value.consequentMarker && !result[index].consequentMarker) result[index] = value;
  }
  return result;
}

function sentenceBoundaryAt(context: HpsgUnificationContext, index: number): boolean {
  const at = context.sourceTokens?.[index];
  return at?.kind === LexKind.Separator && /^[;.!?]$/u.test(at.original);
}
function afterSentenceBoundary(sign: Pick<HpsgConditionInput, "span">, context: HpsgUnificationContext): boolean {
  return sentenceBoundaryAt(context, sign.span.start - 1);
}

/** A sentence-initial Manner can select a measured administration
 * across the same consequent marker as a conditional indication. */
function indicatedAdministrationContent(
  left: HpsgConditionInput, right: HpsgConditionInput, mother: HpsgSynsem, context: HpsgUnificationContext,
  content: ReturnType<typeof mergeInstructionRelationContent> | undefined
): ReturnType<typeof mergeInstructionRelationContent> | undefined {
  const prn = left.synsem.valence.prn, range = prn?.sourceRange;
  const dose = right.synsem.head.dose, binding = dose?.actionBinding;
  if (!range || prn?.conditional || left.synsem.head.dose || !binding || !dose?.unit ||
      !afterSentenceBoundary(left, context) || range.start !== conditionInputToken(left.tokens, 0)?.sourceStart ||
      mother.valence.prn?.sourceRange?.start !== range.start || mother.valence.prn.sourceRange.end !== range.end) return content;
  const owner = binding.administration ?? binding.frame;
  if (owner.predicate.semanticClass !== "administration" || owner.polarity === AdvicePolarity.Negate ||
      owner.span.start < range.end) return content;
  const inherited = content ?? mergeInstructionRelationContent(left.synsem, right.synsem);
  const markers = inherited.instructionRelationMarkers;
  const then = markers?.find(m => !m.implicit && m.kind === AdviceRelation.Then &&
    range.end <= m.sourceRange.start && m.sourceRange.end <= owner.span.start);
  if (!then || !markers) return content;
  const remaining = markers.filter(m => m !== then);
  return { instructionRelations: inherited.instructionRelations,
    instructionRelationMarkers: remaining.length ? remaining : undefined };
}

/** All the scoped Action occurrences are the original independent target.
 * Its consequent marker is no longer an outstanding sequential dependency. */
function ownsProceduralConsequent(mother: HpsgSynsem, daughter: HpsgClosedInstructionCondition,
  predicate: HpsgSynsem["valence"]["instructionCondition"]): boolean {
  const actions = mother.valence.instructionActions, frames = daughter.frames;
  if (mother.head.dose || daughter.alternative || !frames.length || actions?.length !== frames.length) return false;
  for (let i = 0; i < frames.length; i++) {
    if (selectedActionOrigin(frames[i]) !== selectedActionOrigin(actions[i])) return false;
  }
  return !conditionTargetIsAdministration(mother, frames, true, predicate);
}

/** A closed predicate owns its local delimiter. A fronted predicate may
 * additionally select an explicit Then on its actual consequent. */
function conditionRelationContent(
  conditionSign: HpsgConditionInput, targetSign: HpsgConditionInput, mother: HpsgSynsem,
  context: HpsgUnificationContext, condition = conditionSign.synsem.cont.condition
): ReturnType<typeof mergeInstructionRelationContent> | undefined {
  const predicate = conditionSign.synsem.valence.instructionCondition;
  if (!predicate || predicate.alternative || !condition || condition.sourceStart !== predicate.sourceStart)
    return undefined;
  const fronted = condition.sourceEnd <= condition.targetStart;
  // An implicit coordination between a withholding head and its postfix
  // predicate has a second, sequential view. Discharge only this very marker
  // when the selected predicate and target have closed together.
  const paired = conditionSign.synsem.cont.coordinationMarker;
  if (!fronted && (!paired?.implicit || !paired.sourceRange ||
      paired.sourceRange.start < condition.targetEnd || paired.sourceRange.end > condition.sourceStart ||
      !pendingConditionalTarget(mother) && !(predicate.prnReading?.conditional && mother.valence.prn?.enabled &&
        mother.valence.instructionConditionAntecedents?.some(daughter => daughter.prnReading === predicate.prnReading &&
          daughter.sourceStart === condition.sourceStart && daughter.targetStart === condition.targetStart &&
          daughter.targetEnd === condition.targetEnd)))) return undefined;
  const candidate = conditionSign.synsem.cont.instructionRelationMarkers?.find(marker =>
    marker.implicit && marker.kind === AdviceRelation.Then && (fronted
      ? marker.sourceRange.start === predicate.sourceEnd && marker.sourceRange.end === condition.sourceEnd
      : marker.sourceRange.start === paired!.sourceRange!.start &&
        marker.sourceRange.end === paired!.sourceRange!.end));
  let delimiter: typeof candidate;
  if (candidate) {
    // Every candidate has this exact source range. Read that authored
    // delimiter and its support once, without forcing a joined token vector.
    const indices = new Set<number>(), tokens = new SourceCursor(conditionSign.tokens);
    for (let token = tokens.next(); token !== undefined; token = tokens.next()) {
      if (token.kind === LexKind.Separator && (token.original === "," || fronted && token.original === ".") &&
          token.sourceStart === candidate.sourceRange.start && token.sourceEnd === candidate.sourceRange.end)
        indices.add(token.index);
    }
    if (indices.size) {
      const coverage = new SourceCursor(conditionInputCoverage(conditionSign));
      for (let index = coverage.next(); index !== undefined; index = coverage.next()) {
        if (indices.has(index)) { delimiter = candidate; break; }
      }
    }
  }
  // A PRN at the start of a new sentence selects its own consequent.
  // Inside one sentence a postposed indication can still attach to
  // the preceding directive before the explicit sequence marker.
  const consequent = fronted ? mother.valence.instructionConditionAntecedents?.find(daughter =>
    daughter.consequentMarker && (daughter.clinicalGuard || ownsProceduralConsequent(mother, daughter, predicate) ||
      (pendingConditionalTarget(mother) && canPlanNativeUnification(context) &&
        mother.cont.scopedAdministrations?.some(({ condition: scope }) =>
          scope.predicate === daughter.predicate && scope.sourceStart === daughter.sourceStart &&
          scope.targetStart === daughter.targetStart && scope.targetEnd === daughter.targetEnd &&
          scope.boundWithholdingActions?.some(action =>
            daughter.consequentMarker!.sourceRange.end <= action.span.start &&
            daughter.frames.some(frame => frame.span.start === action.span.start && frame.span.end === action.span.end &&
              selectedActionOrigin(action) === selectedActionOrigin(frame))))) ||
      afterSentenceBoundary(conditionSign, context) &&
      daughter.prnReading?.conditional && daughter.prnReading === predicate.prnReading &&
      mother.head.dose?.unit && daughter.frames.length === 1 &&
      daughter.frames[0].predicate.semanticClass === "administration") &&
    daughter.clinicalCondition === predicate.clinicalCondition &&
    daughter.sourceStart === condition.sourceStart && daughter.targetStart === condition.targetStart &&
    daughter.targetEnd === condition.targetEnd)?.consequentMarker : undefined;
  if (!delimiter && !consequent) return undefined;
  const inherited = mergeInstructionRelationContent(conditionSign.synsem, targetSign.synsem);
  const remaining = inherited.instructionRelationMarkers?.filter(marker => marker !== delimiter && marker !== consequent &&
    !(consequent && marker.kind === consequent.kind && !!marker.implicit === !!consequent.implicit &&
      marker.sourceRange.start === consequent.sourceRange.start && marker.sourceRange.end === consequent.sourceRange.end));
  return { ...inherited, instructionRelationMarkers: remaining?.length ? remaining : undefined };
}

// Semantic eligibility stays in the packed closed condition. This backlink
// retains only the actual predicate daughter for later shared-scope composition.
const CONDITION_PREDICATE_SIGNS = new WeakMap<HpsgClosedInstructionCondition, HpsgSign>();
export function selectedConditionPredicateSign(condition: HpsgClosedInstructionCondition): HpsgSign | undefined {
  return CONDITION_PREDICATE_SIGNS.get(condition);
}

/** An intrinsic procedure already carries its lexical coding on the
 * selected Action. A coextensive lexical route hint cannot add a separate
 * administration to that closed scope. A distinct Route or Amount, support
 * head, reference or cadence remains on the scoped daughter.
 *
 * Test the actual head occurrence, independently of how many other
 * procedures have attached before or after conditional composition. */
export function procedureOwnsScopedHead(
  head: HpsgScopedAdministrationFeature["head"], frames: readonly AdviceFrame[],
  site?: HpsgScopedAdministrationFeature["site"]
): boolean {
  return !head.dose && !head.schedule && procedureOwnsMethodRoute(head, frames, site);
}

/** The Method and its default anatomical Route can be supplied by one
 * registered procedure, independently of its own recurrence. */
export function procedureOwnsMethodRoute(
  head: HpsgScopedAdministrationFeature["head"], frames: readonly AdviceFrame[],
  site?: HpsgScopedAdministrationFeature["site"]
): boolean {
  const { method, route } = head;
  if (!method?.procedureHead || !method.usesSiteRoute || !method.coding?.code || !method.sourceRange ||
      method.sourceRanges || method.applicationVerb || method.doseReference || method.durationValence ||
      method.supportVerb || method.productFormKey || method.defaultRoute) return false;
  if (route && (route.productFormKey || route.sourceRanges || !route.sourceRange ||
      route.sourceRange.start !== method.sourceRange.start || route.sourceRange.end !== method.sourceRange.end ||
      site?.routeHint && site.routeHint !== route.code)) return false;
  for (const frame of frames) {
    if (frame.predicate.semanticClass === "administration" ||
        frame.span.start !== method.sourceRange.start || !selectedActionOwnsMethod(frame, method)) continue;
    for (const code of frame.predicate.codings ?? []) if (sameCoding(code, method.coding)) return true;
  }
  return false;
}

/** A closed instruction can select its own anatomical argument through
 * either the nominal or Method construction. Preserve the actual recipient,
 * source and lookup evidence. Once no administration remains in the scope,
 * its own Site cannot simultaneously be a separate administration Site. */
function procedureOwnsScopedSite(scope: HpsgScopedAdministrationFeature): boolean {
  const { site, head } = scope;
  if (!site?.actionOwner || !site.range || !site.coding?.code || site.attachmentClass !== "administration" ||
      site.administrationOwner || site.preparationHeads?.length || site.coordination || scope.prn ||
      scope.clinicalAdjunct || head.method || head.dose || head.route || head.schedule) return false;
  const owner = selectedActionOrigin(site.actionOwner);
  for (const frame of scope.condition.frames) {
    if (selectedActionOrigin(frame) !== owner || frame.predicate.semanticClass === "administration" ||
        selectedActionAttachment(frame, head.dose, head.method) !== "procedure") continue;
    for (const arg of frame.args) {
      if (arg.role === AdviceArgumentRole.Site && arg.span?.start === site.range.start &&
          arg.span.end === site.range.end && sameCoding(arg.coding, site.coding)) return true;
    }
  }
  return false;
}

/** A calendar restriction and its optional course bound one local
 * recurrence. The course can come on either side of the origin, or
 * already be an argument of the selected recurrence. Every separate
 * range must be accounted for exactly once. */
function repeatWindow(target: HpsgSynsem, frame: AdviceFrame) {
  const schedule = target.head.schedule, temporal = target.valence.temporal;
  if (!schedule?.sourceRanges?.length) return;
  const relative = !!temporal?.independentPhaseOrigin && schedule.phaseStartReference === "treatment-day-start" &&
    schedule.treatmentStartOffsetDays !== undefined;
  const dated = !!schedule.calendarEvents?.length || !!schedule.boundsStart || !!schedule.boundsEnd;
  if (relative === dated) return;
  const ranges = schedule.sourceRanges, times = temporal?.recurrenceRanges;
  const course = temporal?.durations?.[0];
  if (course || schedule.duration !== undefined) {
    if (!course || temporal?.durations?.length !== 1 || course.kind !== "duration" ||
        course.relation !== AdviceRelation.For || course.treatmentOrigin || course.phaseOrigin ||
        course.selectedScope || course.followsCourse || !schedule.duration || !schedule.durationUnit) return;
  }
  const cadence = schedule.period && schedule.periodUnit ? ranges[0] : undefined;
  let local: AdviceArgument | undefined;
  if (cadence) {
    if (!temporal?.independentCadence || !times?.length ||
        times[0].start !== cadence.start || times[0].end !== cadence.end || frame.args.length > 1 ||
        frame.args.length && frame.args[0].role !== AdviceArgumentRole.Object &&
          frame.args[0].role !== AdviceArgumentRole.Amount) return;
  } else {
    if (!timedNominalRepeat(frame) || frame.args.length < 2 || frame.args.length > 3) return;
    local = frame.args[2];
    if (local && (course || !repeatCourse(local))) return;
  }
  const index = cadence ? 1 : 0;
  let clocks: ReturnType<typeof unboundClockPositions>;
  if (temporal?.clocks?.length) {
    // A provisional dose may be exactly this Repeat's direct
    // nominal. It cannot give its clocks to another occurrence.
    if (target.head.dose) {
      const amount = frame.args[0]?.span, doses = temporal.doseRanges;
      if (!amount || doses?.length !== 1 || amount.start !== doses[0].start || amount.end !== doses[0].end ||
          target.head.dose.actionBinding) return;
    }
    clocks = unboundClockPositions(target, frame);
  }
  if ((schedule.timeOfDay?.length || temporal?.clocks?.length) && !clocks) return;
  if (ranges.length !== index + (course ? 2 : 1) + (clocks?.length ?? 0)) return;
  let edge = frame.span.end;
  for (const range of ranges) {
    if (range.start < edge) return;
    edge = range.end;
  }
  const duration = course?.sourceRange;
  let onset = ranges[index];
  if (duration) {
    if (duration.start === onset.start && duration.end === onset.end) onset = ranges[index + 1];
    else if (duration.start !== ranges[index + 1].start || duration.end !== ranges[index + 1].end) return;
  }
  // The complete clock daughter can contain several conjuncts. A
  // choice still needs its own link and cannot supply these positions.
  if (clocks) {
    if (target.cont.coordinationMarker?.coordination === "disjunction") return;
    for (const link of temporal?.coordinationRanges ?? [])
      if (link.coordination !== "conjunction" || link.start < clocks[0].sourceRange.start ||
          link.end > clocks[clocks.length - 1].sourceRange.end) return;
    const first = ranges.length - clocks.length;
    for (let i = 0; i < clocks.length; i++) {
      const point = clocks[i].sourceRange, range = ranges[first + i];
      if (point.start !== range.start || point.end !== range.end) return;
    }
  }
  const header = temporal?.periodHeader;
  if (header && (!header.openEnded || header.sourceRange.start !== onset.start ||
      header.sourceRange.end !== onset.end || !relative)) return;
  // A date list also has its own recurrence provenance.
  if (times && times.length > index && !(times.length === index + 1 && schedule.calendarEvents?.length &&
      times[index].start === onset.start && times[index].end === onset.end)) return;
  return { cadence, onset, duration, local, clocks, header, edge };
}

/** The selected interval between Repeat and its predicate belongs to
 * that action. Keep the original head as the predecessor in case an
 * explicit PRN administration supplies the measured antecedent. */
function localRepeatTime(target: HpsgSynsem, frame: AdviceFrame, end: number,
  sourceText: (start: number, end: number) => string, window = repeatWindow(target, frame)): AdviceFrame | undefined {
  if (target.head.method || target.valence.site || target.valence.prn) return undefined;
  const schedule = target.head.schedule;
  const source = (range: TextRange) => sourceText(range.start, range.end);
  if (window && schedule) {
    const { cadence, onset, duration, local, edge } = window;
    if (edge !== end || frame.force !== AdviceForce.Sequence || frame.polarity === AdvicePolarity.Negate) return;
    const args = local ? frame.args.slice(0, -1) : frame.args.slice();
    if (cadence) {
      const time = cadenceTimeArgument(schedule, cadence, source(cadence));
      if (!isCadenceArgument(time)) return;
      args.push(time);
    }
    args.push(onsetArgument(schedule, onset, source(onset)));
    for (const clock of window.clocks ?? []) args.push(...clock.arguments!);
    // Here the origin is already an argument. Only a single bounded
    // ordinal needs its original wording on the Duration itself.
    if (duration) args.push(procedureDuration({ ...schedule, phaseStartReference: undefined },
      duration, source(duration), AdviceRelation.For));
    if (local) args.push(local);
    return preserveSelectedActionOrigin(frame, { ...frame, span: { start: frame.span.start, end },
      sourceText: sourceText(frame.span.start, end), args });
  }
  if (frame.predicate.semanticClass !== "repeat" || frame.force !== AdviceForce.Sequence ||
      frame.polarity === AdvicePolarity.Negate || frame.args.length > 3 ||
      frame.args.length && frame.args[0].role !== AdviceArgumentRole.Object &&
        frame.args[0].role !== AdviceArgumentRole.Amount || !schedule?.period || !schedule.periodUnit || !schedule.sourceRanges?.length ||
      target.valence.instructionActions?.length !== 1 || target.valence.instructionActions[0] !== frame) return;
  const temporal = target.valence.temporal;
  const span = schedule.sourceRanges[0], nominal = frame.args[0], point = frame.args[1];
  const clock = temporal?.clocks?.length === 1 ? temporal.clocks[0] : undefined;
  const course = temporal?.durations?.length === 1 ? temporal.durations[0] : undefined;
  const time = selectedCadenceTimeArgument(target, span, frame.args, source(span));
  if (!isCadenceArgument(time)) return undefined;

  const duration = course?.kind === "duration" && !course.selectedScope && !course.followsCourse &&
    (!course.treatmentOrigin || boundedProcedureCourse(target)) &&
    !course.phaseOrigin && course.relation === AdviceRelation.For &&
    schedule.duration && schedule.durationUnit ? course.sourceRange : undefined;
  // A point can already be a selected argument, or a clock can
  // arrive with the cadence. Only that very occurrence can take
  // both Times. Keep the point's governor off the recurrence.
  let args: AdviceArgument[];
  if (point || clock) {
    if (!nominal?.span || nominal.span.end > span.start) return;
    const event = point && isIndicatedRepeatEvent(point) &&
      target.cont.eventSelections?.find(value => value.owner === frame &&
        value.arguments?.length === 1 && value.arguments[0] === point);
    const bound = point && clock?.owner === frame && clock.arguments?.length === 1 &&
      clock.arguments[0].span?.start === point.span?.start && clock.arguments[0].span?.end === point.span?.end;
    const open = !point && clock && !clock.owner && !clock.relation && clock.arguments?.length === 1 &&
      schedule.timeOfDay?.length === 1 && clock.arguments[0];
    // An intrinsic point already selected on the lexical Repeat
    // does not require another Event daughter with the same argument.
    const lexical = point && isIndicatedRepeatEvent(point) &&
      selectedActionOrigin(frame).args.indexOf(point) >= 0 ? point.span : undefined;
    const restriction = event ? event.source : bound || open ? clock?.sourceRange : lexical;
    const argument = point ?? open;
    if (!argument || !restriction || restriction.start < nominal.span.end ||
        span.start < restriction.end && restriction.start < span.end) return;
    const local = frame.args[2];
    // A course can be selected with the point before its cadence arrives.
    if (local && (duration || !repeatCourse(local) || !local.span || local.span.end > span.start)) return;
    // A separately authored clock and course can both accompany
    // the cadence. Consume each exact range once, in either order.
    let remainingPoint = open ? restriction : undefined;
    let remainingCourse = duration;
    for (let i = 1; i < schedule.sourceRanges.length; i++) {
      const range = schedule.sourceRanges[i];
      if (remainingPoint && remainingPoint.start === range.start && remainingPoint.end === range.end)
        remainingPoint = undefined;
      else if (remainingCourse && remainingCourse.start === range.start && remainingCourse.end === range.end)
        remainingCourse = undefined;
      else return;
    }
    if (remainingPoint || remainingCourse) return;
    if (Math.max(span.end, restriction.end, duration?.end ?? 0) !== end) return;
    args = [nominal, time, argument];
    if (local) args.push(local);
    if (duration) args.push(procedureDuration(schedule, duration, source(duration), course!.relation));
  } else {
    if (frame.span.end > span.start || !completeProcedureTimeRanges(schedule.sourceRanges, duration) ||
        (duration ?? span).end !== end) return;
    args = [...frame.args, time];
    if (duration) args.push(procedureDuration(schedule, duration, source(duration), course!.relation));
  }
  return preserveSelectedActionOrigin(frame, { ...frame, args, sourceText: sourceText(frame.span.start, end),
    ...(point && frame.relation === point.relation ? { relation: undefined } : {}),
    span: { start: frame.span.start, end } });
}

/** An overt local Manner licenses the same two Time complements as
 * a predicate. Discharge the schedule only with this procedural
 * reading. A separate measured administration keeps its calendar. */
function indicatedRepeatCalendar(
  sign: HpsgConditionInput, target: HpsgSynsem, adjunct: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const prn = adjunct.valence.prn, actions = target.valence.instructionActions;
  if (!prn?.enabled || prn.conditional || !prn.sourceRange || prn.instructionArguments?.length !== 1 ||
      prn.instructionArguments[0].role !== AdviceArgumentRole.Manner ||
      actions?.length !== 1 || target.head.dose || target.head.method || !context.sourceText) return;
  const action = actions[0];
  if (action.predicate.semanticClass !== "repeat" ||
      action.args.length && frameActionDefinition(action, context.options)?.definesDose) return;
  // A calendar can close with the indication before it meets the
  // timed nominal. Select the same complete window on either daughter.
  const calendar = adjunct.head.schedule;
  let edge = conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd;
  if (calendar) {
    if (target.head.schedule || target.valence.temporal || !timedNominalRepeat(action) ||
        adjunct.head.dose || adjunct.head.method || adjunct.valence.site || adjunct.valence.instructionActions ||
        !calendar.sourceRanges?.length || edge !== action.span.end || edge > calendar.sourceRanges[0].start ||
        context.sourceText(edge, calendar.sourceRanges[0].start).trim()) return;
    target = { ...target, head: { ...target.head, schedule: calendar },
      valence: { ...target.valence, temporal: adjunct.valence.temporal } };
    edge = calendar.sourceRanges[calendar.sourceRanges.length - 1].end;
  }
  if (edge > prn.sourceRange.start || context.sourceText(edge, prn.sourceRange.start).trim()) return;
  const temporal = target.valence.temporal ?? {};
  const window = repeatWindow(target, action);
  if (calendar && !window) return;
  if (!temporal.independentCadence && !window) return;
  if (action.args.length ? !window && !action.args.some(isIndicatedRepeatEvent) && !temporal.clocks?.length
    : !window && temporal.durations?.length !== 1) return;
  const period = temporal.independentPhaseOrigin && (window || boundedProcedureCourse(target));
  if (Object.keys(temporal).some(key => temporal[key as keyof typeof temporal] !== undefined &&
      !(period && key === "independentPhaseOrigin") &&
      !(window?.clocks && key === "coordinationRanges" || window?.header && key === "periodHeader") &&
      key !== "recurrenceRanges" && key !== "independentFrequency" && key !== "independentCadence" &&
      key !== "countCadences" && key !== "dailyFrequencyDefault" && key !== "clocks" && key !== "durations")) return;
  const completed = localRepeatTime(target, action, edge, context.sourceText, window);
  if (!completed) return;
  const frame = selectedRepeatAmount(completed, sign, context, completed.args.find(isCadenceArgument)) ?? completed;
  const selected = publishSelectedActionOccurrences(target, target.head.method, [frame]);
  // This point is now expressed on the indicated action. Its local
  // instruction view cannot also be a separate unguarded directive.
  let instructions = selected.valence.instructions;
  if (instructions?.length) for (const event of selected.cont.eventSelections ?? []) {
    if (event.owner !== frame) continue;
    const row = selectedLocalEventInstruction(event);
    if (row && !row.coding && !row.i18n && event.arguments?.every(arg => frame.args.indexOf(arg) >= 0))
      instructions = instructions.filter(item => item !== row);
  }
  return { ...selected, head: { ...selected.head, schedule: undefined },
    valence: { ...selected.valence, temporal: undefined, instructions: instructions?.length ? instructions : undefined } };
}

/** A guard or a dependent follow-up licenses a measured Repeat with its own nominal.
 * Only a complete Amount daughter of the selected object can fill this
 * slot, leaving registered objects and other procedures intact. */
export function selectedRepeatAmount(
  frame: AdviceFrame, target: HpsgConditionInput, context: HpsgUnificationContext,
  localTime = selectedPrnRepeatTime(frame)
): AdviceFrame | undefined {
  const time = localTime ?? frame.args[1];
  if (!time || frame.predicate.semanticClass !== "repeat" ||
      frame.args.length !== 2 && !localTime && !modalRepeatCadence(frame) ||
      !(isElapsedRepeatReference(time) || isRepeatTime(time))) return;
  return directRepeatAmount(frame, target, context);
}

/** A selected Time or a complete local predicate licenses the same
 * nominal slot. Only the whole, otherwise unresolved Object can fill it. */
export function directRepeatAmount(
  frame: AdviceFrame, target: HpsgConditionInput, context: HpsgUnificationContext
): AdviceFrame | undefined {
  if (frame.polarity === AdvicePolarity.Negate ||
      (frame.modality || frame.force !== AdviceForce.Sequence) && !modalRepeat(frame)) return;
  const nominal = frame.args[0], span = nominal?.span;
  if (!span || nominal.role !== AdviceArgumentRole.Object || hasAdviceArgumentFacts(nominal) ||
      frameActionDefinition(frame, context.options)?.acceptsAmount === false) return;
  const amount = completeRepeatMeasure(span, target, context);
  if (!amount) return;
  const args = frame.args.slice();
  args[0] = amount;
  // As in localRepeatTime, an Event restricts the cadence and the
  // Duration bounds both. Keep that valence order even when the course
  // arrived first. Each argument retains its own source span.
  if (args.length >= 4 && isCadenceArgument(args[1]) && repeatCourse(args[2]) &&
      isIndicatedRepeatEvent(args[3])) {
    const course = args[2];
    args[2] = args[3];
    args[3] = course;
  }
  return preserveSelectedActionOrigin(frame, { ...frame, args });
}

/** A measure occupying the whole nominal can head a separate Dose,
 * even when the provider keeps a coded Object on the action. Only
 * directRepeatAmount may change that Object into an Amount. */
function completeRepeatMeasure(
  span: TextRange, target: HpsgConditionInput, context: HpsgUnificationContext
): AdviceArgument | undefined {
  if (!context.sourceText) return;
  const source = target.tokens;
  let tokens: HpsgSign["tokens"], start: number, end: number;
  if (Array.isArray(source)) {
    tokens = source;
    start = tokens.findIndex(t => t.sourceStart === span.start);
    if (start < 0) return;
    end = start;
    while (end < tokens.length && tokens[end].sourceEnd <= span.end) end++;
    if (end === start || tokens[end - 1].sourceEnd !== span.end) return;
  } else {
    const lexical = context.sourceTokens;
    if (!lexical) return;
    tokens = lexical;
    const cursor = new SourceCursor(source);
    let token = cursor.next();
    while (token !== undefined && token.sourceStart !== span.start) token = cursor.next();
    if (!token) return;
    start = token.index;
    end = start;
    let lastSourceEnd: number | undefined;
    // Read the selected nominal against its original lexical inventory.
    // The existing Amount recognizer receives that exact interval without
    // copying the native source or any growing prefix into a token array.
    while (token !== undefined && token.sourceEnd <= span.end) {
      if (token.index !== end || tokens[end] !== token) return;
      lastSourceEnd = token.sourceEnd;
      end++;
      token = cursor.next();
    }
    if (end === start || lastSourceEnd !== span.end) return;
  }
  const amount = parseQuantityArgument(tokens, start, end, context.sourceText(0, span.end), 0, context.options);
  if (amount?.quantity?.unit && amount.span?.start === span.start && amount.span.end === span.end) return amount;
}

/** When a single measured administration takes an elapsed Repeat as a
 * dependent Action, its complete direct nominal can fill the Repeat's
 * Amount. A separate sequence point selects its own Dose independently. */
function dependentRepeatAmount(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const actions = synsem.valence.instructionActions, dose = synsem.head.dose;
  // A disjunction between two separately licensed dose heads
  // selects alternative members, never a shared executable Dose.
  const primaryBinding = dose?.actionBinding;
  if (primaryBinding && actions?.length === 2 && isDirectElapsedRepeat(actions[1]) &&
      synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
      synsem.valence.instructionCoordinations?.some(edge => edge.coordination === "disjunction" && !edge.implicit &&
        selectedActionOrigin(edge.left) === selectedActionOrigin(primaryBinding.administration ?? primaryBinding.frame) &&
        selectedActionOrigin(edge.right) === selectedActionOrigin(actions[1])) &&
      frameActionDefinition(actions[1], context.options)?.definesDose) return undefined;
  // A direct nominal selected inside a PRN alternative cannot
  // supply an unqualified Dose for the other Repeat's schedule.
  if (!primaryBinding && actions?.length === 2 && prnRepeatChoice(synsem)) {
    const range = synsem.valence.temporal?.doseRanges?.[0];
    if (dose && range) for (const action of actions) {
      const span = (repeatCadenceNominal(action) ?? action.args[0])?.span;
      if (span && span.start === range.start && span.end === range.end) return undefined;
    }
    if ((!actions[1].args.length || repeatCadenceNominal(actions[1])) &&
        synsem.valence.temporal?.recurrenceRanges?.some(time => actions[1].span.end <= time.start)) return undefined;
  }
  // A measured antecedent supplies the Immediate event before an
  // elapsed Repeat. It cannot also be a second onset for that Repeat.
  const last = actions?.[actions.length - 1];
  if (last?.predicate.semanticClass === "repeat" && dose?.unit && !dose.defaulted &&
      dose.attachmentClass !== "procedure" && !last.modality && last.force === AdviceForce.Sequence &&
      last.polarity !== AdvicePolarity.Negate && last.args.length >= 2 &&
      last.args.some(arg => arg.conceptId === "immediacy" && arg.span?.start === last.span.start) &&
      last.args.some(isElapsedRepeatReference)) {
    const prior = dose.actionBinding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
    if (prior && prior.end <= last.span.start &&
        context.sourceText?.(prior.end, last.span.start).trim() === "") return undefined;
  }
  // The earlier administration supplies the dose. An indicated Repeat
  // keeps its own nominal even when a later conjunct closes first.
  const indicated = synsem.valence.instructionConditionAntecedents?.length ||
    synsem.valence.prn?.enabled && synsem.valence.temporal?.independentCadence ||
    synsem.head.schedule?.when?.[0] === EventTiming.Immediate && (synsem.valence.instructionCoordinations?.length ||
      synsem.valence.temporal?.recurrenceRanges?.length && actions?.some(action =>
        action.predicate.semanticClass === "repeat" && action.args[0]?.role === AdviceArgumentRole.Site &&
        action.args[0].coding?.code));
  if (last && actions && dose?.unit && !dose.defaulted && dose.attachmentClass !== "procedure" &&
      (last.predicate.semanticClass === "repeat" || indicated)) {
    const range = primaryBinding?.argument.span ?? synsem.valence.temporal?.doseRanges?.[0];
    const start = indicated ? 0 : actions.length - 1;
    if (range) for (let i = start; i < actions.length; i++) {
      const action = actions[i];
      if (action.predicate.semanticClass !== "repeat" || range.end > action.span.start) continue;
      // A postposed date or treatment origin after this Repeat's cadence
      // restricts the follow-up. It cannot move an earlier Immediate.
      const schedule = synsem.head.schedule;
      if (schedule?.when?.[0] === EventTiming.Immediate &&
          (schedule.calendarEvents?.length || schedule.boundsStart || schedule.boundsEnd ||
          schedule.phaseStartReference === "treatment-day-start" && synsem.valence.temporal?.independentPhaseOrigin) &&
          action.args.some(isCadenceArgument) &&
          schedule.sourceRanges?.some(range => action.span.end <= range.start)) return;
      // A second measured head can select a Time before its own
      // Amount. Its recurrence cannot modify the immediate dose,
      // just as for a non-dosing Repeat with a direct nominal.
      if (synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
          synsem.valence.temporal?.recurrenceRanges?.length) {
        // An explicitly selected recipient cannot carry the earlier
        // Immediate's interval, including across a local If.
        const site = action.args[0]?.role === AdviceArgumentRole.Site && action.args[0].coding?.code
          ? action.args[0].span : undefined;
        const nominal = repeatCadenceNominal(action)?.span ?? site ??
          (action.args.some(arg => arg.role === AdviceArgumentRole.Time) ? selectedActionDoseArgument(action)?.span : undefined);
        // A marked occurrence count can itself spell a recurrence.
        // The same count already modifies the selected local Event.
        if (nominal && synsem.valence.temporal.recurrenceRanges.some(time =>
            action.span.end <= time.start || action.args.some(arg => isLocalRepeatEvent(arg) &&
              (time.start === nominal.start && time.end === nominal.end ||
               arg.span && time.start < arg.span.end && arg.span.start < time.end)))) return undefined;
      }
      if (action.args.length && action.args[0].role !== AdviceArgumentRole.Object &&
          action.args[0].role !== AdviceArgumentRole.Amount &&
          !isRepeatOccurrence(action.args[0]) &&
          !(isCadenceArgument(action.args[0]) && action.args.some(repeatCadenceAdjunct)) &&
          !(repeatCadenceAdjunct(action.args[0]) && selectedProcedureAmount(action)) &&
          // A measured Activity can itself be the first complement.
          // Its indication must close locally even without a nominal.
          !(synsem.valence.prn?.enabled && action.args[0].role === AdviceArgumentRole.Duration &&
            synsem.cont.eventSelections?.some(event => event.owner === action && measuredRepeatActivity(action, event))))
        continue;
      // The PRN interpretation of a measured Repeat is a standalone
      // administration only. Its own predicate cannot license the earlier Dose.
      const indication = synsem.valence.prn?.sourceRange;
      if (indication && postposedRepeatIndication(synsem, action, indication)) return undefined;
      if (repeatIndicationWithCadence(synsem, action)) return undefined;
      let time = selectedPrnRepeatTime(action);
      // The actual antecedent supplies the Dose. A local point,
      // a qualified cadence or a coordinated procedure licenses
      // the follow-up's Amount without licensing a second schedule.
      if (!time) {
        const event = action.args.find(isLocalRepeatEvent);
        if (event || action.args.some(repeatAccompaniment) ||
            actions[i + 1] && selectedActionLink(synsem, action, actions[i + 1]))
          time = action.args.find(isCadenceArgument) ?? event;
      }
      // A measured Activity closes on the same Repeat as the nominal.
      // A PRN beside it cannot become a condition on the prior Dose.
      if (synsem.cont.eventSelections) for (const event of synsem.cont.eventSelections) {
        if (event.owner !== action) continue;
        const activity = measuredRepeatActivity(action, event);
        if (!activity) continue;
        const nominal = action.args[0]?.span;
        if (indication && synsem.valence.prn?.instructionArguments?.length &&
            nominal && nominal.end <= indication.start &&
            (indication.end <= event.source.start || event.source.end <= indication.start &&
              context.sourceText?.(event.source.end, indication.start).trim() === "")) return undefined;
        time ??= activity;
      }
      if (time || selectedPrnRepeatMaterial(action)) {
        const target = action.span.start >= conditionInputToken(right.tokens, 0)!.sourceStart ? right : left;
        const selected = time ? selectedRepeatAmount(action, target, context, time) :
          directRepeatAmount(action, target, context);
        if (selected) return publishSelectedActionOccurrences(synsem, synsem.head.method,
          actions.map(value => value === action ? selected : value));
      }
    }
  }
  // The same value can denote distinct administered amounts.
  if (dose?.actionBinding && synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
      isDirectElapsedRepeat(dose.actionBinding.frame)) {
    const prior = synsem.valence.temporal?.doseRanges?.[0];
    if (prior && prior.end <= dose.actionBinding.frame.span.start) return undefined;
  }
  // An elapsed time on one arm of a choice cannot displace
  // the Immediate dose which precedes both arms.
  if (actions && actions.length > 1 && synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
      actions[0].predicate.semanticClass === "repeat" && !primaryBinding &&
      selectedActionLink(synsem, actions[0], actions[1])?.coordination === "disjunction") {
    const repeat = actions[0], time = repeat.args[1], ranges = synsem.valence.temporal?.doseRanges;
    if (time?.span && isElapsedRepeatReference(time) && ranges?.length && ranges[0].end <= repeat.span.start &&
        time.span.end === synsem.valence.relativeInterval?.sourceRange.end)
      return undefined;
  }
  // A headless dose supplies its own selected administration endpoint.
  // A further conjunct is independent of its measured complement.
  if (actions?.length && dose && !dose.actionBinding && !dose.defaulted && dose.unit &&
      dose.attachmentClass !== "procedure" && (!synsem.head.method ||
        synsem.head.method.procedureHead && timedRepeatWithProcedure(synsem) &&
        selectedActionOwnsMethod(actions[1], synsem.head.method)) &&
      !synsem.cont.scopedAdministrations?.length && !synsem.valence.instructionCondition &&
      synsem.head.schedule?.when?.[0] === EventTiming.Immediate) {
    const repeat = actions[0], ranges = synsem.valence.temporal?.doseRanges;
    const object = repeat.args[0];
    if (actions.length > 1 && (repeat.predicate.semanticClass !== "repeat" ||
        !selectedActionLink(synsem, repeat, actions[1]))) return synsem;
    const target = repeat.span.start >= conditionInputToken(right.tokens, 0)!.sourceStart ? right : left;
    // A coextensive Repeat complement is a distinct occurrence even
    // when it is numerically identical to the antecedent.
    if (ranges?.length === 2 && ranges[0].end <= repeat.span.start &&
        !(object.role === AdviceArgumentRole.Amount && target.synsem.head.dose?.actionBinding?.argument === object &&
          (timedRepeatWithProcedure(synsem, true) || actions.length === 1 && elapsedRepeatHead(repeat) &&
            synsem.cont.coordinationMarker?.coordination === "conjunction" && !synsem.cont.coordinationMarker.implicit)) &&
        repeat.args.length === 2 && isElapsedRepeatReference(repeat.args[1]) &&
        (object.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(object) ||
          object.role === AdviceArgumentRole.Amount && object.quantity?.unit) &&
        object.span?.start === ranges[1].start && (object.span.end === ranges[1].end ||
          selectedUnitPeriod(target, dose.unit, object.span.end, ranges[1].end))) return undefined;
    if (repeat.args.length === 2 && isElapsedRepeatReference(repeat.args[1]) &&
        ranges?.length === 1 && ranges[0].end <= repeat.span.start) {
      const selected = selectedRepeatAmount(repeat, target, context);
      if (selected) {
        const refined = actions.slice();
        refined[0] = selected;
        return publishSelectedActionOccurrences(synsem, synsem.head.method, refined);
      }
    }
  }
  if (!actions || actions.length < 2 || !dose?.actionBinding || dose.attachmentClass === "procedure" ||
      dose.actionBinding.preparation ||
      synsem.valence.instructionCondition) return synsem;
  const primary = dose.actionBinding.administration ?? dose.actionBinding.frame;
  const [owner, repeat] = actions;
  const local = actions.length > 2 && selectedActionLink(synsem, repeat, actions[2]);
  if (synsem.valence.instructionCoordinations?.some(edge =>
      edge.coordination !== "conjunction" && edge !== local)) return synsem;
  if (actions.length > 2) {
    // The local action can have a guard of its own. It cannot take
    // the preceding Repeat's measured complement or change its owner.
    if (repeat.predicate.semanticClass !== "repeat" || synsem.head.schedule?.when?.[0] !== EventTiming.Immediate ||
        !local) return synsem;
  } else if (synsem.cont.scopedAdministrations?.length) return synsem;
  if (selectedActionOrigin(owner) !== selectedActionOrigin(primary) ||
      owner.polarity === AdvicePolarity.Negate || owner.span.end > repeat.span.start ||
      repeat.args.length !== 2 || !isElapsedRepeatReference(repeat.args[1])) return synsem;
  // An independently bound antecedent cannot inherit a range or
  // comparator from a second amount coextensive with this nominal.
  const target = repeat.span.start >= conditionInputToken(right.tokens, 0)!.sourceStart ? right : left;
  const ranges = synsem.valence.temporal?.doseRanges, nominal = repeat.args[0];
  if (ranges?.length === 2 && (dose.range && !dose.actionBinding.argument.quantity?.range ||
      dose.comparator && !dose.actionBinding.argument.quantity?.comparator) &&
      dose.actionBinding.argument.span?.end === ranges[0].end &&
      ranges[0].end <= repeat.span.start && nominal.span?.start === ranges[1].start &&
      (nominal.span.end === ranges[1].end || selectedUnitPeriod(target, dose.unit, nominal.span.end, ranges[1].end)) &&
      (nominal.role === AdviceArgumentRole.Amount ||
        nominal.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(nominal))) return undefined;
  const selected = selectedRepeatAmount(repeat, target, context);
  if (!selected) return synsem;
  const refined = actions.slice();
  refined[1] = selected;
  return publishSelectedActionOccurrences(synsem, synsem.head.method, refined);
}

/** Select an actual dose reference or a measured nominal licensed
 * by the Repeat. An arbitrary Object can head an unrelated procedure. */
export function elapsedDoseOperand(
  action: AdviceFrame, sign: HpsgSign, context: HpsgUnificationContext
): boolean {
  if (action.args.length === 1 && unmeasuredRepeat(action)) return isElapsedRepeatReference(action.args[0]);
  return action.predicate.semanticClass === "repeat" && action.args.length === 2 &&
    isElapsedRepeatReference(action.args[1]) && (selectsRepeatDose(action, false) ||
      !!selectedRepeatAmount(action, sign, context));
}

/** Close the selected predicate on its actual target. Selection is an
 * explicit input so native producers retain the original predicate source
 * without manufacturing a condition Sign to carry the selected scope. */
export function scopeInstructionCondition(
  condition: HpsgConditionFeature | undefined,
  conditionSign: HpsgConditionInput, targetSign: HpsgConditionInput, predicateSign: HpsgSign, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const options = context.options;
  if (!condition) return undefined;
  let boundWithholdingActions: readonly AdviceFrame[] | undefined;
  let target = targetSign.synsem;
  if (target.valence.instructionActions?.length) {
    const origins = selectedActionOccurrences(condition.frames).origins;
    target = { ...target, valence: { ...target.valence,
      instructionActions: target.valence.instructionActions.map(action =>
        origins.get(selectedActionOrigin(action))?.[0] ?? action) } };
  }
  const initialActions = target.valence.instructionActions;
  const initialOrigins = initialActions?.length ? selectedActionOccurrences(initialActions).origins : undefined;
  const targetRequirements = target.nonlocal?.scopeRequirements;
  // A main-chart event phrase selects its procedural target after lexical
  // condition discovery. Its actual head/Activity daughters and identical
  // selected target actions discharge the same scope obligation at composition.
  // Other condition signs still require their discovered nonlocal requirement.
  const event = conditionSign.synsem.cont.eventSyntax;
  let closedScope = Boolean(event?.kind === "phrase" &&
    event.selection.source.start === condition.sourceStart &&
    event.selection.source.end === condition.sourceEnd &&
    event.selection.daughters.length === 1 &&
    (event.selection.daughters[0].nominal.temporalActivity ||
      event.selection.representation === "condition" && condition.predicateTiming?.role === AdviceArgumentRole.Activity) &&
    event.selection.daughters[0].relation === condition.relation &&
    condition.frames.length && condition.frames.every(frame =>
      initialOrigins?.has(selectedActionOrigin(frame))));
  let predicateDaughter = conditionSign.synsem.valence.instructionCondition;
  if (predicateDaughter && predicateDaughter.sourceStart === condition.sourceStart &&
      predicateDaughter.predicate === condition.predicate && predicateDaughter.sourceEnd <= condition.sourceEnd &&
      condition.frames.every(frame => initialOrigins?.has(selectedActionOrigin(frame))))
    closedScope = true;
  if (!targetRequirements?.length && !closedScope) return undefined;
  let remainingRequirements: HpsgConditionFeature[] | undefined;
  for (const requirement of targetRequirements ?? []) {
    if (sameCondition(requirement, condition)) closedScope = true;
    else (remainingRequirements ??= []).push(requirement);
  }
  if (!closedScope) return undefined;
  // The full coordinate discharges the syntactic requirement. A fresh
  // explicit negation inside it begins its own postfix predicate domain.
  if (condition.targetEnd <= condition.sourceStart && condition.frames.length > 1 && !predicateDaughter?.alternative) {
    const first = signedPostfixIndex(condition.frames);
    const link = first && selectedActionLink(target, condition.frames[first - 1], condition.frames[first]);
    if (link && !link.implicit)
      condition = { ...condition, targetStart: condition.frames[first].span.start, frames: condition.frames.slice(first) };
  }
  const followUp = guardedFollowUp(target, condition);
  if (followUp) {
    const shared = condition.frames[1];
    condition = { ...condition, frames: [condition.frames[0], followUp] };
    target = publishSelectedActionOccurrences(target, target.head.method,
      target.valence.instructionActions?.map(action => action === shared ? followUp : action));
  }
  // Scope selects the complete opaque coordinate, not a second executable
  // Action. Discharge that already closed nominal on its actual conditioned
  // owner so ordinary argument transport retains the same complement.
  const targetActions = target.valence.instructionActions;
  const targetDirectives = target.valence.instructionDirectives;
  if (targetActions?.length && targetDirectives?.length) {
    const occurrences = selectedActionOccurrences(targetActions);
    const scopedOwners = new Set<AdviceFrame>();
    for (const frame of condition.frames) {
      const owner = occurrences.current(frame);
      if (owner) scopedOwners.add(owner);
    }
    let actions: AdviceFrame[] | undefined;
    const argumentsByDirective = new Map<number, AdviceArgument>();
    for (let index = 0; index < targetDirectives.length; index++) {
      const directive = targetDirectives[index], tail = directive.unresolvedCoordinationTail;
      if (!tail?.closed || !tail.instruction?.text ||
          (target.valence.instructions?.indexOf(tail.instruction) ?? -1) < 0) continue;
      const owner = occurrences.current(directive.frame);
      if (!owner || !scopedOwners.has(owner) || owner.args.indexOf(tail.argument) >= 0 ||
          tail.sourceRange.start < condition.targetStart || tail.sourceRange.end > condition.targetEnd) continue;
      // The coordinated opaque directive does not supply a second direct
      // nominal to a head which already selected its own material or object.
      // Its actual row remains in this condition's scope; keep the known
      // nominal on the Action instead of replacing it in ordinary realization.
      if (owner.args.some(argument => !argument.relation &&
          (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
           argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material ||
           argument.role === AdviceArgumentRole.Container))) continue;
      const position = targetActions.indexOf(owner);
      const previous = actions?.[position] ?? owner;
      // Only this scoped owner discharges the measured tail. Retain the
      // marker with its nominal and the quantity with its own introducer.
      const duration = tail.duration?.span?.end === tail.sourceRange.end &&
        !previous.args.some(arg => arg.role === AdviceArgumentRole.Duration) ? tail.duration : undefined;
      const text = duration?.span
        ? tail.instruction.text.slice(0, duration.span.start - tail.sourceRange.start).trim()
        : tail.instruction.text;
      const argument: AdviceArgument = { ...tail.argument, text, normalized: normalizeLoosePhraseKey(text),
        span: duration ? { start: tail.sourceRange.start, end: tail.sourceRange.start + text.length } : tail.sourceRange };
      // The closed coordinate is an argument of this exact frame. Its
      // adjacent source belongs to that occurrence as well; an independent
      // row, an intervening constituent or an existing longer view does not.
      const start = Math.min(condition.sourceStart, condition.targetStart);
      const adjacent = previous.span.end <= tail.sourceRange.start &&
        !condition.fullText.slice(previous.span.end - start, tail.sourceRange.start - start).trim();
      const end = tail.sourceRange.end;
      const sourceText = adjacent && previous.span.start >= start &&
        condition.fullText.slice(previous.span.start - start, end - start);
      const completed = preserveSelectedActionOrigin(previous, {
        ...previous, args: duration ? previous.args.concat(argument, duration) : previous.args.concat(argument),
        ...(sourceText && sourceText.length === end - previous.span.start &&
          sourceText.slice(0, previous.span.end - previous.span.start) === previous.sourceText &&
          sourceText.slice(tail.sourceRange.start - previous.span.start) === tail.instruction.text
          ? { sourceText, span: { start: previous.span.start, end } } : {})
      });
      actions ??= targetActions.slice();
      actions[position] = completed;
      argumentsByDirective.set(index, argument);
    }
    if (actions) {
      const directives = targetDirectives.map((directive, index) => {
        const argument = argumentsByDirective.get(index);
        return argument ? { ...directive,
          unresolvedCoordinationTail: { ...directive.unresolvedCoordinationTail!, argument } } : directive;
      });
      target = publishSelectedActionOccurrences(
        { ...target, valence: { ...target.valence, instructionDirectives: directives } },
        target.head.method, actions);
      const current = selectedActionOccurrences(actions);
      condition = { ...condition, frames: condition.frames.map(frame => current.current(frame) ?? frame) };
    }
  }
  const consequentMarker = predicateDaughter && condition.sourceEnd <= condition.targetStart
    ? conditionSign.synsem.cont.instructionRelationMarkers?.find(marker => !marker.implicit &&
        marker.kind === AdviceRelation.Then && predicateDaughter!.sourceEnd <= marker.sourceRange.start &&
        condition!.frames.every(frame => marker.sourceRange.end <= frame.span.start)) ??
      target.cont.instructionRelationMarkers?.find(marker => !marker.implicit &&
        marker.kind === AdviceRelation.Then && predicateDaughter!.sourceEnd <= marker.sourceRange.start &&
        condition!.frames.every(frame => marker.sourceRange.end <= frame.span.start))
    : undefined;
  // A finite postfix state on a measured Repeat gates its own Event. The
  // bare symptom PRN reading remains available to ordinary administrations.
  if (predicateDaughter?.prnReading?.conditional && !predicateDaughter.clinicalGuard &&
      predicateDaughter.relation === AdviceRelation.If && predicateDaughter.clinicalCondition?.kind === "state" &&
      predicateDaughter.predicate && "aspect" in predicateDaughter.predicate && predicateDaughter.predicate.aspect &&
      condition.targetEnd <= predicateDaughter.sourceStart && !target.valence.prn &&
      condition.frames.length === 1 && measuredRepeat(target, options) === condition.frames[0])
    predicateDaughter = { ...predicateDaughter, clinicalGuard: true };
  // An explicit PRN reason on the administration occupies that slot.
  // A fronted state guards the selected conjunction independently.
  if (predicateDaughter?.prnReading?.conditional && !predicateDaughter.clinicalGuard &&
      predicateDaughter.relation === AdviceRelation.If && predicateDaughter.clinicalCondition &&
      condition.sourceEnd <= condition.targetStart && target.valence.prn?.reasons?.length &&
      !target.valence.prn.conditional && procedureAdministrationConjunction(target, condition.frames))
    predicateDaughter = { ...predicateDaughter, clinicalGuard: true };
  // A postfix guard selects the immediately governed Repeat, not
  // an earlier independent measured directive in the same chart.
  if (predicateDaughter?.prnReading?.conditional && condition.frames.length > 1 &&
      condition.targetEnd <= condition.sourceStart && target.head.dose &&
      unmeasuredRepeat(condition.frames[condition.frames.length - 1]) &&
      !target.valence.instructionCoordinations?.some(edge => !edge.implicit)) return undefined;
  // A marker beyond a postfix predicate remains available to select
  // its other operand. It is not part of the guard's nominal domain.
  const marker = conditionSign.synsem.cont.coordinationMarker;
  const openAlternative = marker?.coordination === "disjunction" && !marker.implicit && marker.sourceRange &&
    condition.targetEnd <= condition.sourceStart && condition.sourceEnd <= marker.sourceRange.start;
  if (condition.frames.length === 1 && condition.frames[0].predicate.semanticClass === "repeat") {
    const frame = condition.frames[0], temporal = target.valence.temporal;
    if (openAlternative && frame.polarity !== AdvicePolarity.Negate &&
        frame.args.some(isElapsedRepeatReference)) return undefined;
    // An Immediate event before a Repeat supplies its antecedent.
    // A postfix condition cannot bind that earlier event, even
    // when there is no overt verb on the original Dose.
    if ((predicateDaughter?.relation === AdviceRelation.If || predicateDaughter?.relation === AdviceRelation.When) &&
        condition.targetEnd <= condition.sourceStart &&
        frame.force === AdviceForce.Sequence && frame.polarity !== AdvicePolarity.Negate &&
        condition.targetStart < frame.span.start && temporal?.eventAnchors?.some(anchor =>
          anchor.event === EventTiming.Immediate && anchor.sourceRange.end <= frame.span.start)) return undefined;
  }
  let selectedRepeat: AdviceFrame | undefined;
  // The selected administration already owns its recurrence. Only
  // a procedural action needs the calendar as its own Time.
  if (condition.frames.length === 1 && target.head.schedule && condition.frames[0].predicate.semanticClass === "repeat" &&
      condition.targetStart === condition.frames[0].span.start &&
      !conditionTargetIsAdministration(target, condition.frames, condition.sourceEnd <= condition.targetStart)) {
    const start = Math.min(condition.sourceStart, condition.targetStart), text = condition.fullText;
    selectedRepeat = localRepeatTime(target, condition.frames[0], condition.targetEnd,
      (from, to) => text.slice(from - start, to - start));
  }
  if (condition.frames.length === 1) {
    const frame = condition.frames[0];
    // A local cadence can already have closed as an argument before
    // the predicate arrives. It licenses the same measured nominal as
    // the schedule daughter closed above.
    const timed = target.valence.instructionActions?.length === 1 && timedNominalRepeat(frame) &&
      predicateSelectsRepeat(frame, condition);
    if (condition.sourceEnd <= condition.targetStart || selectedRepeat || timed ||
        modalRepeat(frame) && target.valence.instructionActions?.length === 1)
      selectedRepeat = selectedRepeatAmount(selectedRepeat ?? frame, targetSign, context,
        selectedRepeat || timed ? (selectedRepeat ?? frame).args.find(isCadenceArgument) : undefined) ?? selectedRepeat;
    else if ((frame.args.length === 1 || frame.args.length === 2 && isLocalRepeatEvent(frame.args[1])) &&
        frame.force === AdviceForce.Sequence && condition.targetEnd <= condition.sourceStart &&
        predicateSelectsRepeat(frame, condition) &&
        target.valence.instructionActions?.length === 1 &&
        selectedActionOrigin(target.valence.instructionActions[0]) === selectedActionOrigin(frame)) {
      const directive = intrinsicActionDirective(frame);
      if (!directive?.directObjectRole && !directive?.directObjectCategory)
        selectedRepeat = directRepeatAmount(frame, targetSign, context);
    }
  }
  if (selectedRepeat) {
    target = publishSelectedActionOccurrences(target, target.head.method, [selectedRepeat]);
    condition = { ...condition, frames: [selectedRepeat] };
  }
  // An unresolved state cannot absorb a following course when its
  // selected timed Repeat licenses that duration. Registered predicates
  // and explicit observations retain their own complete scope.
  if (predicateDaughter?.needCourseCandidate && !predicateDaughter.prnReading &&
      !predicateDaughter.clinicalGuard && predicateDaughter.needCourseCandidate.end === condition.sourceEnd &&
      condition.frames.length === 1 && condition.targetEnd <= condition.sourceStart) {
    const frame = condition.frames[0];
    if (predicateSelectsRepeat(frame, condition) && frame.force === AdviceForce.Sequence && !frame.modality &&
        frame.args.some(isCadenceArgument) && !frame.args.some(repeatCourse)) return undefined;
  }
  // Close a guarded Repeat before the independent medication ceiling.
  // The limit is a selected occurrence bound or a provisional Amount.
  // The lexical head has already closed at its elapsed complement.
  if (condition.frames.length === 1) {
    const frame = condition.frames[0];
    if (frame.predicate.semanticClass === "repeat" && frame.polarity !== AdvicePolarity.Negate) {
      const time = frame.args.find(arg => isElapsedRepeatReference(arg) || isCadenceArgument(arg));
      if (time?.span && (target.head.schedule?.countMax !== undefined || target.head.dose?.occurrenceMaximum ||
          target.head.schedule?.occurrenceCap && target.valence.temporal?.constraints?.some(c =>
            c.occurrenceScope === "medication" && c.value.occurrenceCap)))
        return undefined;
    }
  }
  const sequencedGuard = condition.sourceEnd <= condition.targetStart &&
    selectedGuardedSequence(targetSign, condition.frames, predicateDaughter, context.sourceTokens, options);
  if (sequencedGuard && predicateDaughter && !predicateDaughter.clinicalGuard)
    predicateDaughter = { ...predicateDaughter, clinicalGuard: true };
  const closedDaughter: HpsgClosedInstructionCondition | undefined = predicateDaughter && {
    ...predicateDaughter, text: condition.text, sourceEnd: condition.sourceEnd,
    targetStart: condition.targetStart, targetEnd: condition.targetEnd, frames: condition.frames,
    ...(consequentMarker ? { consequentMarker } : {})
  };
  if (closedDaughter) CONDITION_PREDICATE_SIGNS.set(closedDaughter, predicateSign);
  const conditionAntecedents = mergeConditionAntecedents(
    mergeConditionAntecedents(conditionSign.synsem.valence.instructionConditionAntecedents,
      target.valence.instructionConditionAntecedents), closedDaughter ? [closedDaughter] : undefined);
  if (!selectedSupportConditionsCompatible(target.valence.instructionSupports, conditionAntecedents) ||
      !selectedSupportConditionsCompatible(conditionSign.synsem.valence.instructionSupports, conditionAntecedents)) return undefined;
  const opaqueTarget = predicateDaughter && !condition.frames.length && selectedOpaqueConditionTarget(targetSign);
  if (opaqueTarget) return {
    ...target, head: { ...target.head, schedule: undefined },
    valence: { ...target.valence, temporal: undefined,
      instructions: [{ ...opaqueTarget, text: condition.fullText,
        evidence: [...(opaqueTarget.evidence ?? []), { rule: "hpsg.cx.condition.opaque",
          lexicalCategory: "instruction", spans: [{ start: condition.sourceStart,
            end: condition.targetEnd, text: condition.fullText }] }] }],
      instructionConditionAntecedents: conditionAntecedents },
    cont: { ...target.cont, scopeClosed: true }
  };
  const administrationTarget = sequencedGuard || conditionTargetIsAdministration(
    target, condition.frames, condition.sourceEnd <= condition.targetStart, predicateDaughter);
  // A trailing predicate cannot guard only the nominal while its
  // own recurrence and Event become a separate administration.
  if (!administrationTarget && condition.frames.length === 1 && condition.targetEnd <= condition.sourceStart) {
    const repeat = condition.frames[0], end = condition.targetEnd;
    if (repeat.predicate.semanticClass === "repeat" && repeat.force === AdviceForce.Sequence &&
        repeat.polarity !== AdvicePolarity.Negate && condition.targetStart === repeat.span.start &&
        repeat.span.end < condition.targetEnd && target.valence.temporal?.independentCadence &&
        target.cont.eventSelections?.some(event => !event.owner && event.representation === "schedule" &&
          repeat.span.end <= event.source.start && event.source.end <= end)) return undefined;
  }
  // A registered imperative prefix can also be an administration
  // verb. A fronted condition selecting a procedure cannot consume
  // the prefix as an independent Method without its own recipient.
  const method = target.head.method;
  if (!administrationTarget && !target.head.dose && predicateDaughter &&
      condition.sourceEnd <= condition.targetStart && method?.headClass === "administration" &&
      method.sourceRange?.start === condition.targetStart && condition.frames.length &&
      method.sourceRange.end <= condition.frames[0].span.start) {
    const tokens = targetSign.tokens, first = condition.frames[0].span.start;
    const cursor = new SourceCursor(tokens);
    let previous: HpsgSign["tokens"][number] | undefined, position = 0;
    for (let token = cursor.next(); token !== undefined; token = cursor.next(), position++) {
      if (token.sourceStart !== first) { previous = token; continue; }
      if (previous?.sourceEnd === method.sourceRange.end) {
        const lexical = Array.isArray(tokens) ? tokens : context.sourceTokens;
        if (!lexical) throw new TypeError("Native scope requires its original lexical inventory");
        const head = Array.isArray(tokens) ? position : token.index;
        if (lexical[head] !== token) throw new TypeError("Native scope lost its original token identity");
        const lead = guardConsequentPrefixAt(lexical, head, condition.targetStart);
        if (lead.explicitConsequent && lead.prefix && lead.start === head - lead.prefix.parts.length &&
            lexical[lead.start].sourceStart === condition.targetStart) return undefined;
      }
      break;
    }
  }
  let adjunct: HpsgClinicalAdjunctFeature | undefined;
  if (predicateDaughter?.clinicalGuard && predicateDaughter.clinicalCondition &&
      (administrationTarget || target.valence.instructionSupports?.length)) {
    // Eligibility retains the intrinsic predicate extent. The selected support
    // head can own this opposite daughter before its measured antecedent joins.
    const range = { start: predicateDaughter.sourceStart, end: predicateDaughter.sourceEnd };
    adjunct = {
      condition: predicateDaughter.clinicalCondition,
      ...(predicateDaughter.calendarDayCondition ? { calendarDayCondition: predicateDaughter.calendarDayCondition } : {}),
      localRanges: [range], evidence: [{ rule: "hpsg.cx.condition.administration", kind: "condition",
        ...conditionEvidenceSource(range, predicateDaughter.predicate) }]
    };
  }
  const supportComposition = adjunct && target.valence.instructionSupports?.length
    ? composeInstructionSupports(target.valence.instructionSupports, undefined, undefined, adjunct,
        targetSign.synsem.valence.instructionActions, target.head.dose, target.head.method)
    : undefined;
  const supportOwnsCondition = supportComposition?.supports?.some(support =>
    support.condition?.predicate === adjunct?.condition && condition!.frames.some(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(support.frame)));
  if (adjunct && (administrationTarget || supportOwnsCondition)) {
    if (predicateDaughter!.alternative && conditionSign.synsem.head.dose && target.head.dose) return undefined;
    const previous = target.cont.clinicalAdjunct;
    let selectedPrevious = previous, selectedIncoming = adjunct;
    // A fronted predicate can contain an already closed local postfix guard.
    // Both selected target extents must belong to this actual scope mother.
    const nestedLocal = !predicateDaughter!.alternative && condition.sourceEnd <= condition.targetStart &&
      target.valence.instructionConditionAntecedents?.some(value => value.clinicalGuard && !value.alternative &&
        value.clinicalCondition && equalStructuredValues(value.clinicalCondition, previous?.condition) &&
        condition!.targetStart <= value.targetStart && value.targetEnd <= value.sourceStart &&
        value.sourceEnd <= condition!.targetEnd);
    // This scope mother conjoins its actual nested/alternate guards; unrelated
    // clinical adjuncts retain the unifier's strict compatibility.
    if (previous?.condition && adjunct.condition && !previous.conditionTarget && !previous.withholding &&
        !equalStructuredValues(previous.condition, adjunct.condition) &&
        (nestedLocal || predicateDaughter!.alternative ||
          target.valence.instructionConditionAntecedents?.some(value => value.alternative))) {
      const priorStart = (target.valence.instructionConditionAntecedents ?? []).reduce((start, value) =>
        value.clinicalGuard ? Math.min(start, value.sourceStart) : start, Infinity);
      const ordered = !nestedLocal && predicateDaughter!.sourceStart < priorStart
        ? [adjunct.condition, previous.condition] : [previous.condition, adjunct.condition];
      const conditions: NonNullable<HpsgClinicalAdjunctFeature["condition"]>[] = [];
      for (const value of ordered) for (const part of value.kind === "all" ? value.conditions : [value])
        if (!conditions.some(selected => equalStructuredValues(selected, part))) conditions.push(part);
      const condition = { kind: "all" as const, conditions };
      selectedPrevious = { ...previous, condition };
      selectedIncoming = { ...adjunct, condition };
    }
    let clinicalAdjunct = mergeClinicalAdjunct(selectedPrevious, selectedIncoming);
    if (!clinicalAdjunct) return undefined;
    const outside = predicateDaughter!.alternative ? conditionSign.synsem : undefined;
    const prior = outside?.cont.clinicalAdjunct;
    // The completed antecedent can withhold an earlier authored dose while
    // this alternative supplies its own administration. The existing target
    // operation carries that eligibility separately from the fallback's guard.
    if (prior?.withholding?.frames.length && prior.conditionTarget && prior.condition) {
      clinicalAdjunct = mergeClinicalAdjunct(clinicalAdjunct, { ...prior,
        condition: undefined, calendarDayCondition: undefined,
        conditionTarget: { ...prior.conditionTarget, condition: prior.condition } });
      if (!clinicalAdjunct) return undefined;
      clinicalAdjunct = { ...clinicalAdjunct, withholding: prior.withholding };
    }
    let scopedActions = target.valence.instructionActions;
    if (supportComposition && supportComposition.actions !== targetSign.synsem.valence.instructionActions)
      scopedActions = supportComposition.actions?.map(action => scopedActions?.find(scoped =>
        selectedActionOrigin(scoped) === selectedActionOrigin(action)) ?? action);
    const instructionActions = mergeInstructionActions(outside?.valence.instructionActions, scopedActions);
    if (instructionActions === null) return undefined;
    return { ...target, valence: { ...outside?.valence, ...target.valence,
      ...(supportComposition ? { instructionSupports: supportComposition.supports } : {}),
      instructionCondition: undefined, instructionActions,
      instructionConditionAntecedents: conditionAntecedents,
      instructions: mergeInstructions(outside?.valence.instructions, target.valence.instructions),
      patientInstruction: mergePatientInstruction(outside?.valence.patientInstruction, target.valence.patientInstruction) },
      cont: { ...outside?.cont, ...target.cont, clinicalAdjunct,
        scopedAdministrations: mergeScopeLists(outside?.cont.scopedAdministrations,
          target.cont.scopedAdministrations, sameScopedAdministration),
        eventSelections: outside?.cont.eventSelections?.length
          ? [...outside.cont.eventSelections, ...target.cont.eventSelections ?? []] : target.cont.eventSelections,
        scopeClosed: true } };
  }
  if (predicateDaughter?.prnReading && !predicateDaughter.clinicalGuard && administrationTarget) {
    // A measured directive followed by a coordinator needs a right
    // conjunct. Two postfix indications on that same directive can
    // discharge OR together. A marker after the predicate remains open.
    const targetMarker = target.cont.coordinationMarker, binding = target.head.dose?.actionBinding;
    const amount = binding?.argument.span, separator = targetMarker?.sourceRange;
    const owner = condition.frames.length === 1 ? condition.frames[0] : undefined;
    if (targetMarker && separator && !targetMarker.implicit && amount && amount.end <= separator.start &&
        separator.end === condition.targetEnd && condition.targetEnd <= condition.sourceStart) {
      if (targetMarker.coordination !== "disjunction" || !owner ||
          !target.valence.instructionConditionAntecedents?.some(prior =>
            prior.prnReading && !prior.clinicalGuard && prior.targetEnd <= prior.sourceStart &&
            prior.sourceEnd <= separator.start && prior.frames.length === 1 &&
            selectedActionOrigin(prior.frames[0]) === selectedActionOrigin(owner)))
        return undefined;
    }
    if (openAlternative && binding && !binding.preparation && amount && amount.end <= condition.targetEnd &&
        owner && owner.predicate.semanticClass !== "repeat" &&
        selectedActionOrigin(owner) === selectedActionOrigin(binding.administration ?? binding.frame))
      return undefined;
    const selected = { ...predicateDaughter.prnReading, conditional: undefined };
    const prn = condition.sourceEnd <= condition.targetStart
      ? mergePrn(selected, target.valence.prn) : mergePrn(target.valence.prn, selected);
    if (!prn) return undefined;
    return { ...target, valence: { ...target.valence, prn,
      instructionCondition: undefined, instructionConditionAntecedents: conditionAntecedents },
      cont: { ...target.cont, coordinationMarker: undefined, scopeClosed: true } };
  }
  // The first guard has already consumed its lexical withholding daughter.
  // A surrounding guard selects that closed target, never a newly inferred
  // withholding action. Keep the earlier target and its exact source evidence.
  const nestedScope = predicateDaughter?.clinicalCondition && !predicateDaughter.alternative &&
    !target.valence.instructionWithholding?.length && target.cont.clinicalAdjunct?.withholding
    ? nestedWithholdingScope(target, condition) : undefined;
  if (nestedScope && predicateDaughter?.clinicalCondition) {
    boundWithholdingActions = condition.frames;
    const antecedent = predicateDaughter.clinicalCondition;
    const range = { start: condition.sourceStart, end: condition.sourceEnd };
    const adjunct: HpsgClinicalAdjunctFeature = {
      withholding: { antecedent, frames: condition.frames },
      ...(predicateDaughter.calendarDayCondition ? { calendarDayCondition: predicateDaughter.calendarDayCondition } : {}),
      localRanges: [range], evidence: [{ rule: "hpsg.cx.condition.withholding", kind: "condition",
        ...conditionEvidenceSource(range, predicateDaughter.predicate) }]
    };
    const combined = mergeClinicalAdjunct(conditionSign.synsem.cont.clinicalAdjunct, adjunct);
    if (!combined) return undefined;
    conditionSign = { ...conditionSign, synsem: { ...conditionSign.synsem,
      cont: { ...conditionSign.synsem.cont, clinicalAdjunct: combined } } };
  }
  if (predicateDaughter?.clinicalCondition && target.valence.instructionWithholding?.length) {
    const readings = target.valence.instructionWithholding;
    // A predicate closes the withholding valence. Consume the actual
    // selected weekday first so a pending hour stays local to that day.
    if (targetSign.selectedScheduleDaughters && pendingWithholdingTime(targetSign, undefined, true))
      return undefined;
    // The selected withholding daughter also supplies the medication
    // sense when its directional complement keeps it as advice. Its
    // predicate closes locally without a clinical dose restriction.
    const actions = target.valence.instructionActions;
    if (actions && readings.some(member => member.adviceOnly && !member.requiresNegation &&
        member.frame.predicate.semanticClass === "withhold-administration")) {
      const refined = actions.map(action => {
        if (action.predicate.semanticClass === "withhold-administration" ||
            !condition!.frames.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(action))) return action;
        return readings.find(member => member.adviceOnly && !member.requiresNegation &&
          member.frame.predicate.semanticClass === "withhold-administration" &&
          selectedActionPredecessor(member.frame) === action)?.frame ?? action;
      });
      if (refined.some((action, index) => action !== actions[index]))
        target = publishSelectedActionOccurrences(target, target.head.method, refined);
    }
    // A condition over the same withholding head retains its complete
    // weekday restriction, including the selected position or quantifier.
    const prior = target.cont.clinicalAdjunct?.conditionTarget;
    const selected = readings
      .map(member => {
        const owner = selectWithholdingTarget(member, condition!.frames);
        // A conjunct can have its own weekday. Restore the calendar of
        // this actual nominal only, including when another has one too.
        let calendar = prior;
        if (owner?.target.dose && prior?.members) {
          // An open weekday list and its completed form can refer to
          // the same action. Neither is an independent second selector.
          const matching = prior.members.filter(item => item.dose === owner.target.dose &&
            equalStructuredValues(item.sourceActionRanges, owner.target.sourceActionRanges));
          if (matching.length !== 1) return owner;
          calendar = matching[0];
        }
        if (!owner || !calendar?.excludedWeekdays?.length || owner.target.dose !== calendar.dose ||
            !equalStructuredValues(calendar.sourceActionRanges, owner.target.sourceActionRanges)) return owner;
        if (!calendar.dose) {
          // A preceding administration may own a separate calendar. Require
          // the selected Hold's own single, complete weekday argument.
          if (!target.valence.instructionActions) return owner;
          const occurrences = selectedActionOccurrences(target.valence.instructionActions);
          const frame = occurrences.current(owner.frame);
          const clocks = owner.target.timeOfDay;
          if (!frame || !selectedActionWeekdayTime(frame, target.valence.temporal?.constraints, occurrences,
              clocks?.length === 1 ? clocks[0] : undefined)) return owner;
          const { excludedWeekdays, excludedDates, ...selector } = calendar;
          if (!equalStructuredValues(selector, owner.target)) return owner;
        }
        return { ...owner, target: calendar };
      })
      .filter((value): value is HpsgInstructionWithholdingDaughter => Boolean(value));
    if (selected.length) {
      // A postfix withholding predicate closes its actual action daughter.
      // An earlier independently selected cadence or instruction remains outside;
      // it can compose with the already closed withholding constituent normally.
      if (condition.targetEnd <= condition.sourceStart) {
        // A weekday on a signed Amount already belongs to its own
        // directive. A later predicate may cover several such targets
        // only through the selected coordination of their actual heads.
        if (prior && selected.length > 1 && selected.some(member => member.target.excludedWeekdays?.length)) {
          for (let i = 1; i < selected.length; i++) {
            const link = selectedActionLink(target, selected[i - 1].frame, selected[i].frame);
            if (!link || link.implicit) return undefined;
          }
        }
        let firstAction = condition.targetEnd;
        for (const member of selected) firstAction = Math.min(firstAction, member.frame.span.start);
        // A separately commanded preceding action cannot share this postfix
        // guard without an actual selected overt coordination.
        if (condition.frames.length > selected.length &&
            !target.valence.instructionCoordinations?.some(edge => !edge.implicit) &&
            condition.frames.some(frame => frame.span.end <= firstAction && !selected.some(member =>
              selectedActionOrigin(member.frame) === selectedActionOrigin(frame)))) return undefined;
        if (condition.targetStart < firstAction && (
          target.head.schedule?.sourceRanges?.some(range => range.end <= firstAction &&
            !selectedActionScope(range, condition!.frames, target.head.dose, target.head.method).owner) ||
          target.valence.instructions?.some(instruction => instruction.frames?.some(frame =>
            frame.span.end <= firstAction && !condition!.frames.some(selectedFrame =>
              selectedActionOrigin(selectedFrame) === selectedActionOrigin(frame))))
        )) return undefined;
      }
      // A withholding action in a guarded disjunction can be an
      // option. Preserve its scope and target, but do not make it compulsory.
      // Negation over a list still prohibits each selected operand.
      let alternatives: Set<AdviceFrame> | undefined;
      for (const edge of target.valence.instructionCoordinations ?? []) {
        if (edge.coordination !== "disjunction" || edge.implicit) continue;
        const occurrences = selectedActionOccurrences(condition.frames);
        const left = occurrences.current(edge.left), right = occurrences.current(edge.right);
        // Only an inherited prohibition closes the list. A second
        // explicit negative is an independent alternative in its own right.
        if (!left || !right || right.polaritySource === "shared") continue;
        alternatives ??= new Set();
        alternatives.add(selectedActionOrigin(left));
        alternatives.add(selectedActionOrigin(right));
      }
      for (let index = 0; index < selected.length; index++) {
        const member = selected[index];
        // A condition can discharge an unresolved position only when
        // the warning does not apply. Keep the temporal selector live.
        const window = member.clockWindowRange;
        const pending = member.target.incompleteClockWindow || window && member.target.dose &&
          (measuredPendingWindow(member) || measuredPendingWindow(member, member.frame.args.filter(argument =>
            argument.role === AdviceArgumentRole.Time && argument.span &&
            (argument.span.end <= window.start || window.end <= argument.span.start))));
        if (!pending && !alternatives?.has(selectedActionOrigin(member.frame))) continue;
        const unresolved = { ...member.target, allocationUnresolved: true as const,
          ...(pending ? { incompleteClockWindow: true as const } : {}) };
        if (unresolved.members) unresolved.members = unresolved.members.map(part =>
          ({ ...part, allocationUnresolved: true }));
        selected[index] = { ...member, target: unresolved };
      }
      boundWithholdingActions = selected.map(member => member.frame);
      const selectedOrigins = selectedActionOccurrences(boundWithholdingActions).origins;
      condition = { ...condition, frames: condition.frames.map(frame =>
        selectedOrigins.get(selectedActionOrigin(frame))?.[0] ?? frame) };
      const conditionOrigins = selectedActionOccurrences(condition.frames).origins;
      target = { ...target, valence: { ...target.valence, instructionActions: target.valence.instructionActions?.map(action =>
        conditionOrigins.get(selectedActionOrigin(action))?.[0] ?? action) } };
      const antecedent = predicateDaughter.clinicalCondition;
      const value = antecedent.kind === "not" ? antecedent.condition : { kind: "not" as const, condition: antecedent };
      const range = { start: Math.min(condition.sourceStart, condition.targetStart),
        end: Math.max(condition.sourceEnd, condition.targetEnd) };
      const adjunct: HpsgClinicalAdjunctFeature = {
        condition: value, withholding: { antecedent, frames: selected.map(member => member.frame) },
        conditionTarget: selected.length === 1 ? selected[0].target : { members: selected.map(member => member.target) },
        ...(predicateDaughter.calendarDayCondition ? { calendarDayCondition: value } : {}),
        localRanges: [range], evidence: [{ rule: "hpsg.cx.condition.withholding", kind: "condition",
          ...conditionEvidenceSource(range, predicateDaughter.predicate) }]
      };
      const combined = mergeClinicalAdjunct(conditionSign.synsem.cont.clinicalAdjunct, adjunct);
      if (!combined) return undefined;
      conditionSign = { ...conditionSign, synsem: { ...conditionSign.synsem,
        cont: { ...conditionSign.synsem.cont, clinicalAdjunct: combined } } };
    }
  }
  let instructionActions = target.valence.instructionActions ?? condition.frames;
  const selectedReferences = condition.frames.filter(frame =>
    frame.args.some(argument => argument.medicationReferenceI18n));
  if (selectedReferences.length && target.valence.instructionActions) {
    const referenceOrigins = selectedActionOccurrences(selectedReferences).origins;
    instructionActions = instructionActions.map(action => {
      const reference = referenceOrigins.get(selectedActionOrigin(action))?.[0];
      return reference ? mergeSelectedActionReadings(action, reference) ?? action : action;
    });
  }
  target = selectEventDaughters(target, instructionActions, target.head.dose, target.head.method, condition, undefined, undefined, context);
  const eventBinding = bindSelectedActionEvents(instructionActions, target.cont.eventSelections,
    target.valence.instructions);
  instructionActions = eventBinding.actions ?? instructionActions;
  if (eventBinding.instructions !== target.valence.instructions || eventBinding.events !== target.cont.eventSelections)
    target = { ...target, valence: { ...target.valence, instructions: eventBinding.instructions },
      cont: { ...target.cont, eventSelections: eventBinding.events } };
  // An Event can complete the target Action while scope closes. Carry
  // the current occurrence to its selected heads and links. The target's
  // own row inventory remains the input to scopedInstruction below.
  if (eventBinding.actions && eventBinding.actions !== target.valence.instructionActions) {
    const occurrences = selectedActionOccurrences(instructionActions);
    const current = (frame: AdviceFrame) => occurrences.current(frame) ?? frame;
    const directives = target.valence.instructionDirectives?.map(member => {
      const frame = current(member.frame);
      return frame === member.frame ? member : { ...member, frame };
    });
    const links = target.valence.instructionCoordinations?.map(link => {
      const left = current(link.left), right = current(link.right);
      return left === link.left && right === link.right ? link : { ...link, left, right };
    });
    const site = target.valence.site, owner = site?.actionOwner && current(site.actionOwner);
    target = { ...target, valence: { ...target.valence, instructionDirectives: directives,
      instructionCoordinations: links,
      ...(site && owner !== site.actionOwner ? { site: { ...site, actionOwner: owner } } : {}) } };
  }
  // Scope closes over the actual selected action daughters, including their
  // completed event complements. The lexical condition's original candidate
  // frames establish ownership, not a second argument interpretation.
  const actionOrigins = selectedActionOccurrences(instructionActions).origins;
  const frames = condition.frames.map(frame => actionOrigins.get(selectedActionOrigin(frame))?.[0] ?? frame);
  if (frames.some((frame, index) => frame !== condition!.frames[index])) condition = { ...condition, frames };
  if (boundWithholdingActions) {
    const boundOrigins = selectedActionOccurrences(boundWithholdingActions).origins;
    condition = { ...condition,
      boundWithholdingActions: frames.filter(frame => boundOrigins.has(selectedActionOrigin(frame))) };
  }
  const localPause = target.cont.clinicalAdjunct?.treatmentPause &&
    target.cont.clinicalAdjunct.localRanges.some(range =>
      condition!.targetStart <= range.start && range.end <= condition!.targetEnd)
    ? target.cont.clinicalAdjunct : undefined;
  const outerTarget = localPause ? { ...target, cont: { ...target.cont,
    clinicalAdjunct: { ...localPause, treatmentPause: undefined } } } : target;
  const scoped: HpsgScopedAdministrationFeature = {
    condition,
    head: target.head,
    ...(localPause ? { clinicalAdjunct: localPause } : {}),
    site: target.valence.site,
    prn: target.valence.prn,
    instructions: target.valence.instructions,
    patientInstruction: target.valence.patientInstruction
  };
  // A procedural Object which occupies the entire measured
  // nominal owns it exclusively if that head rejects an Amount.
  // Keep the actual Object and its Time on the selected frame.
  if (!administrationTarget && frames.length === 1 && frames[0].predicate.semanticClass === "repeat" &&
      target.head.dose && !target.head.dose.actionBinding) {
    const nominal = frames[0].args[0], range = target.valence.temporal?.doseRanges?.[0];
    if (range && nominal?.role === AdviceArgumentRole.Object && nominal.span?.start === range.start &&
        nominal.span.end === range.end && frameActionDefinition(frames[0], options)?.acceptsAmount === false)
      scoped.head = { ...target.head, dose: undefined };
  }
  if (!administrationTarget && !scoped.prn && !scoped.clinicalAdjunct &&
      (procedureOwnsScopedHead(scoped.head, scoped.condition.frames, scoped.site) ||
        amountIsPredicateScopedAdvice(target, scoped.condition.frames, predicateDaughter))) scoped.head = {};
  if (!administrationTarget && procedureOwnsScopedSite(scoped))
    scoped.site = { ...scoped.site, attachmentClass: "procedure" };
  const existingScopes = mergeScopeLists(
    conditionSign.synsem.cont.scopedAdministrations,
    target.cont.scopedAdministrations,
    sameScopedAdministration
  );
  const clinicalAdjunct = mergeScopedWithholdingAdjunct(
    conditionSign.synsem.cont.clinicalAdjunct, outerTarget, condition, instructionActions, nestedScope
  );
  if (clinicalAdjunct === undefined &&
      conditionSign.synsem.cont.clinicalAdjunct && target.cont.clinicalAdjunct) {
    return undefined;
  }
  const supports = composeInstructionSupports(target.valence.instructionSupports,
    conditionSign.synsem.valence.instructionSupports, target.cont.clinicalAdjunct,
    conditionSign.synsem.cont.clinicalAdjunct, instructionActions, target.head.dose, target.head.method);
  instructionActions = supports.actions ?? instructionActions;
  // A complete postfix cadence can bridge the procedure to its condition.
  // Its selected administration ownership remains outside that procedure's scope.
  const schedule = target.head.schedule;
  const administrationCadence = schedule?.attachmentClass === "administration" &&
    condition.targetEnd <= condition.sourceStart && condition.frames.length > 0 &&
    condition.frames.every(frame => frame.span.end < condition.targetEnd);
  const outside = predicateDaughter?.alternative ? conditionSign.synsem : undefined;
  const allActions = mergeInstructionActions(outside?.valence.instructionActions, instructionActions);
  if (allActions === null) return undefined;
  const outerSchedule = mergeSchedule(outside?.head.schedule, administrationCadence ? schedule : undefined);
  if (outside?.head.schedule && administrationCadence && !outerSchedule) return undefined;
  const rows = scopedInstruction(condition, target, instructionActions,
    canPlanNativeUnification(context) ? scoped : undefined);
  const scopes = mergeScopeLists(existingScopes, [scoped], sameScopedAdministration);
  const localFollowUpTarget = measuredReferenceFollowUpTarget(target, condition.frames);
  return {
    head: outside ? { ...outside.head, schedule: outerSchedule } : administrationCadence ? { schedule } :
      localFollowUpTarget ? target.head : {},
    valence: {
      ...outside?.valence,
      instructionCondition: undefined,
      instructionConditionAntecedents: conditionAntecedents,
      instructionActions: allActions,
      ...(localFollowUpTarget ? { instructionAmounts: target.valence.instructionAmounts,
        instructionReferences: target.valence.instructionReferences } : {}),
      // Scope retains the target's authored head identity for later actual
      // coordination, including its polarity and nominal selection obligations.
      instructionDirectives: mergeInstructionDirectives(outside?.valence.instructionDirectives,
        target.valence.instructionDirectives),
      // Closing the predicate does not erase the selected target's connective.
      // Its actual endpoints still license later shared directive composition.
      instructionCoordinations: mergeInstructionCoordinations(outside?.valence.instructionCoordinations,
        target.valence.instructionCoordinations),
      instructionSupports: supports.supports,
      instructionManners: target.valence.instructionManners,
      relativeInterval: target.valence.relativeInterval,
      instructions: mergeInstructions(outside?.valence.instructions, rows),
      patientInstruction: mergePatientInstruction(outside?.valence.patientInstruction,
        condition.safety ? target.valence.patientInstruction : { text: condition.fullText })
    },
    cont: {
      clauseKind: conditionSign.synsem.cont.clauseKind ?? target.cont.clauseKind,
      clinicalAdjunct,
      scopedAdministrations: scopes,
      eventSelections: outside?.cont.eventSelections?.length
        ? [...outside.cont.eventSelections, ...target.cont.eventSelections ?? []] : target.cont.eventSelections,
      scopeClosed: true
    },
    nonlocal: {
      scopeRequirements: mergeScopeLists(
        conditionSign.synsem.nonlocal?.scopeRequirements,
        remainingRequirements,
        sameCondition
      )
    }
  };
}

/** A pending lexical target becomes withholding only under the actual negative
 * selected action and after its complete nominal daughter has composed. */
function selectWithholdingTarget(
  member: HpsgInstructionWithholdingDaughter, actions: readonly AdviceFrame[] | undefined,
  calendarAdvice = false,
  owner?: AdviceFrame
): HpsgInstructionWithholdingDaughter | undefined {
  if (member.adviceOnly || member.calendarAdviceOnly && !calendarAdvice) return undefined;
  const selected = owner ?? actions?.find(action => selectedActionOrigin(action) === selectedActionOrigin(member.frame));
  if (!selected) return undefined;
  if (member.requiresNegation && (!member.targetComplete ||
      selected.polarity !== AdvicePolarity.Negate || selected.modality === AdviceModality.Need)) return undefined;
  const target = { ...member.target, sourceActionRanges: [{ ...selected.span }] };
  if (selected.args.some(argument => argument.role === AdviceArgumentRole.Duration))
    target.durationBounded = true;
  if (target.members) target.members = target.members.map(selector => ({
    ...selector, sourceActionRanges: target.sourceActionRanges,
    ...(target.durationBounded ? { durationBounded: true as const } : {})
  }));
  return { ...member, ...(member.requiresNegation ? { frame: selected } : {}), target };
}

/** Completion uses the exact intrinsic target tokens and actual daughter tokens.
 * It contributes no clinical operation or administration by itself. */
function completeWithholdingTargets<T extends HpsgConditionInput>(sign: T, other: HpsgConditionInput): T {
  const completed = completeWithholdingSign({ synsem: sign.synsem, tokens: new JoinedVector(sign.tokens, other.tokens) });
  return completed.synsem === sign.synsem ? sign : Object.assign({}, sign, { synsem: completed.synsem });
}

/** Closed calendar selectors with strictly distinct ordered Action sources
 * cannot duplicate one another. Merge their syntax in one pass instead of
 * repeatedly hashing the already retained history. Shared predicates,
 * unresolved positions and nested selector groups keep the full algebra. */
function independentCalendarAdjuncts(values: HpsgClinicalAdjunctFeature[]): HpsgClinicalAdjunctFeature | undefined {
  if (values.length < 3) return;
  type Target = NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>;
  const targets: Target[] = [], ranges: TextRange[] = [], evidence: HpsgClinicalAdjunctFeature["evidence"] = [];
  let previous = -1;
  for (const value of values) {
    const target = value.conditionTarget, source = target?.sourceActionRanges?.[0];
    if (!target || !source || target.sourceActionRanges!.length !== 1 || source.start <= previous ||
        !(target.excludedDates?.length || target.excludedWeekdays?.length) ||
        target.condition || target.members || target.allocationUnresolved || target.durationBounded ||
        target.incompleteClockWindow || target.clockWindow || target.clockLimit) return;
    previous = source.start;
    targets.push(target);
    for (const range of value.localRanges) ranges.push(range);
    for (const row of value.evidence) evidence.push(row);
  }
  // The binary rule collapses equal meanings only until a distinct
  // selector introduces the group. Preserve that first source and order.
  const first = targets[0], meaning = conditionTargetMeaning(first);
  let split = 1;
  for (; split < targets.length && equalStructuredValues(meaning, conditionTargetMeaning(targets[split])); split++);
  if (split > 1) {
    const sourceActionRanges: TextRange[] = [];
    for (let i = 0; i < split; i++) sourceActionRanges.push(targets[i].sourceActionRanges![0]);
    targets.splice(0, split, { ...first, sourceActionRanges });
  }
  return { conditionTarget: targets.length === 1 ? targets[0] : { members: targets },
    localRanges: appendUniqueStructured(ranges, undefined) ?? [],
    evidence: appendUniqueStructured(evidence, undefined) ?? [] };
}

/** A source-complete Calendar consumes whole selected Time arguments. A
 * weekday at the beginning of a longer argument cannot close it alone. */
export function governedCalendarArguments(frame: AdviceFrame, selected: readonly { sourceRange: TextRange }[]): AdviceArgument[] {
  let first = Infinity, last = -Infinity;
  for (const constraint of selected) {
    first = Math.min(first, constraint.sourceRange.start);
    last = Math.max(last, constraint.sourceRange.end);
  }
  const complete: AdviceArgument[] = [];
  for (const argument of frame.args)
    if (argument.role === AdviceArgumentRole.Time && argument.span &&
        first <= argument.span.start && argument.span.end <= last) complete.push(argument);
  return complete;
}

function selectedWithholdingCalendar(
  members: HpsgSynsem["valence"]["instructionWithholding"],
  constraints: NonNullable<HpsgSynsem["valence"]["temporal"]>["constraints"],
  actions: readonly AdviceFrame[] | undefined,
  dose: HpsgSynsem["head"]["dose"]
): { adjunct?: HpsgClinicalAdjunctFeature; frames: AdviceFrame[] } | undefined {
  if (!members?.length || !constraints?.length) return undefined;
  type Constraint = NonNullable<typeof constraints>[number];
  // Select each actual Calendar incidence once. As the signed program
  // grows, another Action cannot reacquire an earlier owner's Time.
  const byOwner = members.length > 1 ? new Map<AdviceFrame, Constraint[]>() : undefined;
  if (byOwner) for (const constraint of constraints) {
    if (!constraint.owner || constraint.selectedScope !== "procedure" || !constraint.value.dayOfWeek?.length) continue;
    const owner = selectedActionOrigin(constraint.owner);
    const row = byOwner.get(owner);
    if (row) row.push(constraint); else byOwner.set(owner, [constraint]);
  }
  const values: HpsgClinicalAdjunctFeature[] = [], frames: AdviceFrame[] = [];
  const byOccurrence = byOwner ? new Map<AdviceFrame, AdviceFrame>() : undefined;
  if (byOccurrence) for (const action of actions ?? []) {
    const origin = selectedActionOrigin(action);
    if (!byOccurrence.has(origin)) byOccurrence.set(origin, action);
  }
  for (const candidate of members) {
    const owner = selectedActionOrigin(candidate.frame);
    const member = selectWithholdingTarget(candidate, byOccurrence ? undefined : actions, true, byOccurrence?.get(owner));
    if (!member) continue;
    const selected = byOwner ? byOwner.get(owner) :
      constraints.filter(constraint => constraint.owner && constraint.selectedScope === "procedure" &&
        constraint.value.dayOfWeek?.length && selectedActionOrigin(constraint.owner) === owner);
    if (!selected?.length) continue;
    const complete = governedCalendarArguments(member.frame, selected);
    if (!complete.length) continue;
    frames.push(member.frame);
    // The selected weekday refines this withholding sense even under Until,
    // but only a bare/On/In calendar selects recurring excluded weekdays.
    const recurring = selected.filter(constraint => complete.some(argument =>
      (!argument.relation || argument.relation === AdviceRelation.On || argument.relation === AdviceRelation.In) &&
      (constraint.value.sourceRanges?.length ? constraint.value.sourceRanges : [constraint.sourceRange])
        .every(range => argument.span!.start <= range.start && range.end <= argument.span!.end)));
    if (!recurring.length) continue;
    const days = Array.from(new Set(recurring.reduce<NonNullable<HpsgScheduleFeature["dayOfWeek"]>>(
      (values, constraint) => values.concat(constraint.value.dayOfWeek ?? []), [])));
    const ranges = recurring.map(constraint => constraint.sourceRange);
    const dates = new Set<string>();
    for (const constraint of recurring) for (const event of constraint.value.calendarEvents ?? [])
      dates.add(event.isoDate);
    const exclusion = dates.size ? { excludedWeekdays: days, excludedDates: Array.from(dates) }
      : { excludedWeekdays: days };
    const target = Object.assign({}, member.target, exclusion);
    // The calendar identifies a day, not the missing clock boundary.
    if (incompleteWithholdingWindow(member)) target.incompleteClockWindow = true;
    if (member.clockWindowRange && target.hasUnconsumedSource && target.dose && !target.clockWindow) {
      // Do not discharge a measured interval with one day of an open list
      // or with the wrong administration. The frame retains its own Time.
      if (!dose?.actionBinding || sameScalarTargetDose(target.dose, dose) !== true ||
          !measuredPendingWindow(member, complete)) continue;
      target.incompleteClockWindow = true;
    }
    // The selected calendar scopes over every member of this actual target.
    // Preserve each selector and its source owner when exposing recipient leaves.
    if (target.members) target.members = target.members.map(selector =>
      Object.assign({}, selector, exclusion));
    const value: HpsgClinicalAdjunctFeature = {
      conditionTarget: target, localRanges: ranges,
      evidence: [{ rule: "hpsg.cx.medication-withholding-calendar-target", kind: "calendar-exclusion", ranges }]
    };
    values.push(value);
  }
  if (!frames.length) return undefined;
  let adjunct = independentCalendarAdjuncts(values);
  if (!adjunct) for (const value of values) {
    adjunct = mergeClinicalAdjunct(adjunct, value);
    if (!adjunct) return undefined;
  }
  return { adjunct, frames };
}

/** A direct Object can complete an independent directive without
 * licensing a medication. An adjacent cadence then modifies that
 * same occurrence instead of creating an anonymous administration. */
function opaqueApplication(frame: AdviceFrame, options?: ParseOptions): boolean {
  const object = frame.args[0];
  return frame.force === AdviceForce.Sequence && !frame.modality && frame.polarity !== AdvicePolarity.Negate &&
    object?.role === AdviceArgumentRole.Object && !object.quantity && !object.relation &&
    !hasAdviceArgumentFacts(object) && !!frameActionDefinition(frame, options)?.applicationVerb;
}

// An unmeasured preparation can be complete with its own Manner.
// An observation can stand alone. An activity that also accepts an
// Amount needs its actual Object before it can own a local cadence.
function procedureObjectHead(frame: AdviceFrame): boolean {
  const object = frame.args[0];
  return frame.predicate.semanticClass === "observe" ||
    object?.role === AdviceArgumentRole.Object && !!object.span &&
      (frame.predicate.semanticClass === "activity" || frame.predicate.semanticClass === "communicate" ||
        !object.relation && (frame.predicate.semanticClass === "retain" ||
          frame.predicate.semanticClass === "withhold-administration") &&
          // Medication references already have a withholding target.
          // An opaque Object can own a local cadence without a unit.
          object.conceptId !== "product" && !repeatMedicationReference(object));
}

// A head that also accepts an Amount stays open while bare. A dose
// or administration license still requires the independent owner proof.
export function independentProcedureNominal(frame: AdviceFrame, options?: ParseOptions, withTime = false): boolean {
  if (frame.force !== AdviceForce.Sequence || frame.modality || frame.polarity) return false;
  // The same ownership applies to a procedural Object with a
  // licensed local Duration. It cannot donate part of its cadence.
  const first = frame.args[0];
  const duration = first?.role === AdviceArgumentRole.Object || first?.role === AdviceArgumentRole.Duration
    ? selectedActionLocalDuration(frame) : undefined;
  const timed = first?.role === AdviceArgumentRole.Object && duration;
  // A duration-activity head selects its Duration directly. Mixed units
  // can occupy that same argument without a common numeric quantity.
  const elapsed = duration && first === duration &&
    frame.args.every((arg, index) => index === 0 || withTime && isCadenceArgument(arg));
  const direct = elapsed || procedureObjectHead(frame) &&
    frame.args.every(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Manner ||
      arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Duration &&
        arg.relation === AdviceRelation.For && arg.quantity ||
      isIndicatedRepeatEvent(arg) || withTime && isCadenceArgument(arg));
  if ((direct || timed && frame.args.indexOf(timed) >= 0) && (withTime || !frame.args.some(isCadenceArgument))) {
    const definition = frameActionDefinition(frame, options);
    return !!definition?.procedural && !definition.primaryAdministrationHead && !definition.administrationMethod &&
      (!elapsed || definition.argumentParser === "duration-activity") &&
      // A procedure can license Amounts without defining a Dose.
      // Only a head that actually parses Amounts can also establish
      // their absence when its definition allows a Dose.
      (direct ? procedureWithoutSelectedDose(frame, definition)
        : !definition.definesDose && !definition.acceptsAmount);
  }
  if (frame.predicate.semanticClass !== "prepare" ||
      !frame.args.every(arg => arg.span && (withTime && isCadenceArgument(arg) ||
        !arg.quantity && (arg.role === AdviceArgumentRole.Container || arg.role === AdviceArgumentRole.Manner ||
          arg.role === AdviceArgumentRole.Substance && !!arg.relation && !!(arg.conceptId || arg.coding?.code)))))
    return false;
  if (frame.args.some(arg => arg.role === AdviceArgumentRole.Container)) return true;
  const definition = frameActionDefinition(frame, options);
  return !!definition?.procedural && !definition.definesDose && !definition.administrationMethod &&
    !definition.primaryAdministrationHead && (!definition.acceptsAmount ||
      frame.args.some(arg => arg.role === AdviceArgumentRole.Manner));
}

/** An authored, unowned occurrence count is a procedure Time complement,
 * not a medication frequency. Admission and semantic binding use this same operand. */
export function standaloneProcedureCount(value: HpsgSynsem): boolean {
  const schedule = value.head.schedule, constraints = value.valence.temporal?.constraints;
  return !!schedule?.count && constraints?.length === 1 && !constraints[0].argument &&
    constraints[0].value.count === schedule.count && !constraints[0].owner &&
    !constraints[0].selectedScope && schedule.sourceRanges?.length === 1 &&
    !value.cont.clinicalAdjunct && !value.cont.coordinationMarker;
}

export function independentNominalDirective(value: HpsgSynsem, options?: ParseOptions, withTime = false): AdviceFrame | undefined {
  const { instructionActions, instructions, site } = value.valence;
  if (value.head.dose || value.head.schedule || instructionActions?.length !== 1 ||
      value.head.route && value.head.route.attachmentClass !== "procedure") return;
  const frame = instructionActions[0], object = frame.args[0], method = value.head.method;
  if (site && (site.attachmentClass !== "procedure" || site.actionOwner !== frame)) return;
  if (object?.role === AdviceArgumentRole.Object && selectedActionLocalDuration(frame))
    return durationProcedure(value) === frame && selectedProcedureHead(value, frame) &&
      independentProcedureNominal(frame, options, withTime) ? frame : undefined;
  if (site) return;
  if (!method && independentProcedureNominal(frame, options, withTime)) {
    // Roles can be canonicalized independently of word order. A selected
    // argument at this source edge closes the frame, whichever role it fills.
    let closedEdge = false;
    for (const argument of frame.args) if (argument.span?.end === frame.span.end) {
      closedEdge = true;
      break;
    }
    for (const directive of value.valence.instructionDirectives ?? [])
      if (directive.frame === frame && !directive.dependent && !directive.activityForm &&
          (frame.args.length ? closedEdge : directive.head.end === frame.span.end)) return frame;
  }
  const row = instructions?.length === 1 ? instructions[0] : undefined;
  const direct = method ? method.headClass === "procedure" && selectedActionOwnsMethod(frame, method) :
    row?.attachment === "independent" && row.frames?.length === 1 &&
      selectedActionOrigin(row.frames[0]) === selectedActionOrigin(frame);
  if (direct && frame.args.length === 1 && object.span?.end === frame.span.end &&
      opaqueApplication(frame, options)) return frame;
}

/** The actual selected Time or bound extends this occurrence. Retain
 * both the predicate daughter and the scope's reference to its target. */
function extendActionCondition(
  target: HpsgSynsem, guard: HpsgClosedInstructionCondition, frame: AdviceFrame,
  fullText = frame.sourceText, targetEnd = frame.span.end
): HpsgSynsem {
  const scope = target.cont.scopedAdministrations?.[0];
  const complete = { ...guard, targetEnd, frames: [frame] };
  const predicate = selectedConditionPredicateSign(guard);
  if (predicate) CONDITION_PREDICATE_SIGNS.set(complete, predicate);
  if (!scope) return { ...target, valence: { ...target.valence, instructionConditionAntecedents: [complete] } };
  const condition = { ...scope.condition, targetEnd, fullText, frames: [frame] };
  return { ...target, valence: { ...target.valence, instructionConditionAntecedents: [complete] },
    cont: { ...target.cont, scopedAdministrations: [{ ...scope, condition }] } };
}

/** The same explicitly bound dose keeps its own local recurrence under
 * its closed fronted predicate whether the cadence or predicate joined first. */
function closeMeasuredPredicateCadence(
  target: HpsgSynsem, prior: HpsgSynsem, adjunct: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem {
  const cadence = adjunct.valence.temporal, schedule = adjunct.head.schedule;
  const ranges = schedule?.sourceRanges, recurrence = cadence?.recurrenceRanges;
  const dose = target.head.dose, bound = dose?.actionBinding;
  const selected = target.valence.instructionConditionAntecedents;
  if (!bound || bound.preparation || !dose?.unit || dose.defaulted || dose.unresolvedAmount ||
      dose !== prior.head.dose || !prior.head.method || target.head.method !== prior.head.method ||
      selected?.length !== 1 || prior.valence.instructionConditionAntecedents?.[0] !== selected[0] ||
      adjunct.valence.instructionActions?.length || adjunct.head.dose || adjunct.head.method || adjunct.valence.prn ||
      adjunct.cont.clinicalAdjunct || target.cont.scopedAdministrations?.length ||
      !cadence?.independentCadence || ranges?.length !== 1 || recurrence?.length !== 1) return target;
  const guard = selected[0], range = recurrence[0], scheduled = ranges[0];
  if (!guard.clinicalGuard || guard.alternative || guard.frames.length !== 1 ||
      guard.sourceEnd > guard.targetStart || guard.targetEnd > range.start ||
      range.start !== scheduled.start || range.end !== scheduled.end) return target;
  const frame = guard.frames[0], owner = bound.administration ?? bound.frame;
  if (selectedActionOrigin(frame) !== selectedActionOrigin(owner) || guard.targetEnd !== frame.span.end ||
      !target.head.schedule?.sourceRanges?.some(source => source.start === range.start && source.end === range.end) ||
      context.sourceText?.(guard.targetEnd, range.start).trim() !== "") return target;
  return extendActionCondition(target, guard, frame, undefined, range.end);
}

/** A single Action without a selected administration head. */
export function unheadedAdviceAction(value: HpsgSynsem): AdviceFrame | undefined {
  const { head, valence, cont } = value, actions = valence.instructionActions;
  if (head.dose || head.method || head.route || valence.prn || actions?.length !== 1 ||
      cont.utterance || cont.clinicalAdjunct?.withholding) return;
  return actions[0];
}

export function independentModalAdviceAction(value: HpsgSynsem, safetyScope = false): AdviceFrame | undefined {
  const action = unheadedAdviceAction(value);
  if (!action) return;
  if (safetyScope ? scopedModalAdvice(action) : positiveModalAdvice(action)) return action;
}

/** The original safety declaration also licenses a permission as advice. */
export function permissiveSafetyAdvice(action: AdviceFrame): boolean {
  // Permission does not detach a Repeat from its antecedent dose.
  return action.predicate.semanticClass !== "repeat" && permissiveAction(action) && isSafetyScopeTarget(action);
}

export function scopedModalAdvice(action: AdviceFrame): boolean {
  return positiveModalAdvice(action) || permissiveSafetyAdvice(action);
}

/** Registered affirmative Actions keep their own force through scope and closure. */
export function positiveModalAdvice(action: AdviceFrame): boolean {
  return !!action.modality && !action.polarity &&
    (action.force === AdviceForce.Instruction || action.force === AdviceForce.Sequence);
}

/** The same exact source proof drives native scope ingress and ownership. */
export function selectedAdviceCadenceSource(value: HpsgSynsem) {
  const { head, valence } = value, schedule = head.schedule;
  if (!schedule) return;
  const action = independentModalAdviceAction(value);
  if (!action) return;
  const temporal = valence.temporal, recurrences = temporal?.recurrenceRanges, sources = schedule.sourceRanges;
  if (recurrences?.length !== 1 || sources?.length !== 1 || !temporal?.independentCadence) return;
  const range = recurrences[0], source = sources[0];
  if (source.start !== range.start || source.end !== range.end) return;
  for (const key in schedule) {
    if (schedule[key as keyof HpsgScheduleFeature] === undefined || key === "sourceRanges" ||
        key === "attachmentClass" || key === "frequency" || key === "frequencyMax" ||
        key === "period" || key === "periodMax" || key === "periodUnit" || key === "timingCode") continue;
    return;
  }
  return { action, schedule, range };
}

/** The exact selected cadence is either an adjoining adjunct or
 * precedes a different, already owned argument within this Action. */
export function localUnboundAdviceCadence(action: AdviceFrame, range: TextRange): boolean {
  if (range.start >= action.span.end) return true;
  if (range.start <= action.span.start || range.end >= action.span.end) return false;
  let followingArgument = false;
  for (const argument of action.args) {
    const span = argument.span;
    if (!span || span.start < range.end && range.start < span.end) return false;
    if (span.start >= range.end && span.end === action.span.end) followingArgument = true;
  }
  return followingArgument;
}

/** A discovered Condition can select this daughter in either direction.
 * This does not choose the predicate; the registered scope does that. */
export function selectedScopedAdviceCadence(value: HpsgSynsem, owner = value): TextRange | undefined {
  const { head, valence, cont } = value;
  if (!cont.scopeClosed || head.dose || head.method || head.route || valence.prn ||
      cont.utterance || cont.clinicalAdjunct?.withholding || (cont.scopedAdministrations?.length ?? 0) > 1) return;
  const actions = valence.instructionActions, guards = valence.instructionConditionAntecedents;
  if (actions?.length !== 1 || guards?.length !== 1) return;
  const cadence = selectedAdviceCadenceSource(owner);
  if (!cadence) return;
  const { schedule, range } = cadence, action = actions[0], guard = guards[0];
  const preposed = guard.sourceEnd <= guard.targetStart;
  const postposed = guard.targetEnd <= guard.sourceStart && guard.targetEnd === Math.max(action.span.end, range.end);
  if (guard.alternative || !preposed && !postposed || guard.targetStart > action.span.start ||
      guard.frames.length !== 1 || selectedActionOrigin(guard.frames[0]) !== selectedActionOrigin(action) ||
      selectedActionOrigin(cadence.action) !== selectedActionOrigin(action) ||
      !selectedConditionPredicateSign(guard)) return;
  if (schedule.attachmentClass === "procedure") {
    for (const arg of action.args)
      if (arg.role === AdviceArgumentRole.Time && arg.span?.start === range.start && arg.span.end === range.end) return range;
  } else if (localUnboundAdviceCadence(action, range) &&
    (guard.targetEnd === action.span.end || guard.targetEnd === range.end)) return range;
}

function selectScopedAdviceCadence(
  value: HpsgSynsem, source: (start: number, end: number) => string, owner = value
): HpsgSynsem {
  const range = selectedScopedAdviceCadence(value, owner);
  if (!range || owner.head.schedule!.attachmentClass === "procedure") return value;
  const action = value.valence.instructionActions![0], guard = value.valence.instructionConditionAntecedents![0];
  const time = selectedCadenceTimeArgument(owner, range, action.args, source(range.start, range.end));
  const frame = selectLocalActionAdjuncts(action, [time], Math.max(action.span.end, range.end), source, undefined);
  const selected = publishSelectedActionOccurrences(value, undefined, [frame]);
  const schedule: HpsgScheduleFeature = { ...owner.head.schedule!, attachmentClass: "procedure" };
  const scope = selected.cont.scopedAdministrations?.[0];
  const local = owner !== value && scope && scope.head.schedule === owner.head.schedule
    ? { ...selected, cont: { ...selected.cont, scopedAdministrations: [{ ...scope, head: { ...scope.head, schedule } }] },
      valence: { ...selected.valence, temporal: owner.valence.temporal } } : selected;
  return extendActionCondition({ ...local, head: { ...local.head, schedule } }, guard, frame,
    guard.sourceStart >= frame.span.end ? source(frame.span.start, guard.sourceEnd) : undefined);
}

function selectedGuardedAdjunct(target: HpsgSynsem): HpsgSynsem {
  const { instructionConditionAntecedents: guards, instructionActions: actions } = target.valence;
  if (guards?.length !== 1 || actions?.length !== 1 || target.cont.scopedAdministrations?.length !== 1) return target;
  const guard = guards[0], frame = actions[0];
  if (!guard.alternative && guard.prnReading && guard.frames.length === 1 &&
      guard.targetStart < guard.sourceStart && guard.sourceEnd <= frame.span.end &&
      guard.targetEnd === guard.frames[0].span.end && (frame.args.some(isCadenceArgument) ||
        guard.followingCourse?.end === frame.span.end && frame.args.some(isLocalRepeatEvent) ||
        target.cont.eventSelections?.some(event => event.owner === frame && measuredRepeatActivity(frame, event)))) {
    const prior = selectedActionPredecessor(frame);
    if (prior && prior.span.end === guard.targetEnd &&
        selectedActionOccurrences([prior]).current(guard.frames[0]) === prior)
      return extendActionCondition(target, guard, frame);
  }
  return target;
}

/** A postposed predicate closes locally on this very directive.
 * Its right edge can then take an independent recurrence without
 * assigning it to the preceding administered dose. */
function postposedActionCondition(
  target: HpsgSynsem, elapsed = false, point = false, procedure?: AdviceFrame
): HpsgClosedInstructionCondition | undefined {
  const { instructionConditionAntecedents: guards, instructionActions: actions } = target.valence;
  if (guards?.length !== 1 || actions?.length !== 1) return;
  const guard = guards[0], action = actions[0];
  if (target.cont.scopedAdministrations?.length !== 1) {
    // A registered Repeat may supply its own Dose. Its complete local
    // indication can precede the same elapsed complement as a scoped guard.
    if (!elapsed || target.cont.scopedAdministrations?.length || action.args.length !== 1) return;
    const binding = measuredRepeatBinding(target);
    if (!binding || selectedActionOrigin(binding.frame) !== selectedActionOrigin(action) ||
        !guard.prnReading || !equalStructuredValues(target.valence.prn, { ...guard.prnReading, conditional: undefined }))
      return;
  }
  if (action.predicate.semanticClass !== "repeat" && action.polarity !== AdvicePolarity.Negate && procedure !== action ||
      guard.alternative || !guard.prnReading || guard.frames.length !== 1 ||
      guard.targetEnd !== action.span.end || guard.targetEnd > guard.sourceStart &&
        !(guard.sourceEnd <= guard.targetEnd && (point && action.args.some(isCadenceArgument) ||
          procedure === action && action.args.some(isIndicatedRepeatEvent))) ||
      selectedActionOrigin(guard.frames[0]) !== selectedActionOrigin(action)) return;
  return guard;
}

/** An adjacent interval is the guarded action's argument. A nominal
 * inside it, an occurrence ceiling or a later independent Method
 * cannot also discharge it as an administration offset. */
function guardedActionOwnsInterval(synsem: HpsgSynsem, context: HpsgUnificationContext): boolean {
  const { instructionActions: actions, instructionConditionAntecedents: guards, temporal } = synsem.valence;
  if (!actions?.length || !temporal?.durations?.length || !context.sourceText) return false;
  for (const duration of temporal.durations) {
    if (duration.kind !== "relative-interval" || duration.treatmentOrigin || duration.phaseOrigin ||
        duration.relation !== AdviceRelation.After && duration.relation !== AdviceRelation.In) continue;
    const { start, end } = duration.sourceRange;
    for (const action of actions) {
      if (indicatedRepeatHead(action) && action.span.end <= start &&
          !context.sourceText(action.span.end, start).trim()) return true;
    }
    if (!guards) continue;
    for (const guard of guards) {
      if (!guard.prnReading || guard.alternative || guard.frames.length > 1 ||
          guard.sourceEnd > start || context.sourceText(guard.sourceEnd, start).trim()) continue;
      const target = guard.frames[0];
      const crossesBoundary = guard.targetStart === start && (synsem.head.dose?.occurrenceMaximum ||
        target && synsem.cont.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
          !edge.implicit && end <= edge.sourceRange.start && edge.sourceRange.end <= target.span.start));
      for (const action of actions) {
        if (action.predicate.semanticClass !== "repeat" && action.polarity !== AdvicePolarity.Negate ||
            action.span.end > guard.sourceStart) continue;
        if (crossesBoundary && !context.sourceText(action.span.end, guard.sourceStart).trim()) return true;
        if (target ? selectedActionOrigin(target) === selectedActionOrigin(action)
            : action.args[0]?.span?.start === guard.targetStart) return true;
      }
    }
  }
  return false;
}

/** A selected Repeat Object takes its own recurrence. A medication
 * reference retains a dependent Amount. A complete measure can select a Dose. */
export function nominalRepeatTarget(value: HpsgSynsem): AdviceFrame | undefined {
  const actions = value.valence.instructionActions;
  if (actions?.length !== 1 || value.head.schedule || value.valence.instructionConditionAntecedents?.length) return;
  if (repeatCadenceNominal(actions[0]) && openObjectCadence(actions[0], value)) return actions[0];
}

// An offset and its Activity are one selected Event. The offset
// measures that relation, leaving the recurrence slot available.
function openObjectCadence(frame: AdviceFrame, target: HpsgSynsem): boolean {
  return frame.args.length === 1 || elapsedRepeatHead(frame) ||
    // A course on the direct nominal bounds the recurrence in
    // either order. Its duration does not fill the Time slot.
    frame.args.length === 2 && (frame.args.some(repeatCadenceAdjunct) || frame.args.some(repeatCourse)) ||
    frame.args.length === 3 && (frame.args.some(isIndicatedRepeatEvent) && frame.args.some(repeatCourse) ||
      target.cont.eventSelections?.some(event =>
        event.owner === frame && measuredRepeatActivity(frame, event)) === true);
}

/** A larger Object must close with its own Time before it can
 * combine with a preceding Dose or a coordinated procedure. */
function ownsObjectCadence(
  frame: AdviceFrame, left: HpsgConditionInput, right: HpsgConditionInput, context: HpsgUnificationContext
): boolean {
  const nominal = repeatCadenceNominal(frame);
  if (!nominal) return false;
  const rightStart = conditionInputToken(right.tokens, 0)?.sourceStart;
  const sign = rightStart !== undefined && nominal.span!.start >= rightStart ? right : left;
  return openObjectCadence(frame, sign.synsem) && localRepeatNominal(frame, sign, context);
}

function localRepeatNominal(frame: AdviceFrame, sign: HpsgConditionInput, context: HpsgUnificationContext): boolean {
  const direct = repeatCadenceNominal(frame)!;
  // A procedural reading without an independent Dose can take a
  // cadence before its other complements. Keep a registered Object
  // or provider-restricted head distinct from a measured nominal.
  if (direct.role === AdviceArgumentRole.Amount) return true;
  if (!sign.synsem.head.dose && !hasAdviceArgumentFacts(direct)) return true;
  return !completeRepeatMeasure(direct.span!, sign, context);
}

/** A warning against a direct Object can specify its own recurrence
 * without a grammatical negative. Keep typed substances and other
 * medication restrictions under their separate attachment rules. */
function avoidanceObject(action: AdviceFrame): boolean {
  return action.force === AdviceForce.Warning && action.predicate.semanticClass === "avoidance" &&
    action.args.length === 1 && action.args[0].role === AdviceArgumentRole.Object &&
    action.args[0].span?.end === action.span.end;
}

function prohibitiveHead(action: AdviceFrame): boolean {
  return action.polarity === AdvicePolarity.Negate || avoidanceObject(action);
}

/** A complete, unmeasured procedure can own both its governed medium and
 * a separate recurrence. The medium, the selected Event and the lexical
 * valence must agree; a measured preparation or medication is not this case. */
export function selectedMaterialCadenceOwner(value: HpsgSynsem, bound = false): AdviceFrame | undefined {
  const { head, valence, cont } = value, action = valence.instructionActions?.[0];
  if (valence.instructionActions?.length !== 1 || !action || head.dose || head.method || head.route || head.schedule ||
      valence.site || valence.prn || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      cont.guard || cont.condition || cont.utterance || cont.clinicalAdjunct || cont.coordinationMarker) return;
  return localMaterialCadenceAction(value, action, bound);
}

/** A sequence may already contain both a measured administration and this
 * separate original Action. The second Act's governed medium does not make
 * the first Act the recipient of an immediately following recurrence. */
export function localMaterialCadenceAction(value: HpsgSynsem, action: AdviceFrame, bound = false): AdviceFrame | undefined {
  const { cont, valence } = value, cadence = bound ? action.args[1] : undefined;
  if (action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
      action.args.length !== (bound ? 2 : 1) || cont.eventSelections?.length !== 1 || valence.instructions?.length !== 1) return;
  const event = selectedMaterialEvent(cont.eventSelections[0], action);
  const medium = action.args[0], definition = selectedLexicalActionDefinition(action);
  if (event && event.instruction === valence.instructions[0] && !medium.quantity &&
      !medium.medicationReferenceI18n && !medium.administrationSiteReference && medium.span &&
      (bound ? cadence?.span && isCadenceArgument(cadence) && medium.span.end <= cadence.span.start &&
        cadence.span.end === action.span.end : medium.span.end === action.span.end) &&
      definition?.procedural && !definition.primaryAdministrationHead && !definition.administrationMethod &&
      procedureWithoutSelectedDose(action, definition) && selectedProcedureHead(value, action, cadence)) return action;
}

function selectsActionCadence(value: HpsgSynsem, options?: ParseOptions): boolean {
  return Boolean(value.valence.instructionActions?.some(modalRepeat) || postposedActionCondition(value) ||
    nominalRepeatTarget(value) || independentNominalDirective(value, options) || selectedMaterialCadenceOwner(value) ||
    value.valence.instructionWithholding?.some(member => !member.requiresNegation ||
      member.frame.polarity === AdvicePolarity.Negate) ||
    value.valence.instructionDirectives?.some(d => d.explicit && !d.dependent && prohibitiveHead(d.frame)));
}

/** A translated lexical head may carry its standard display in another
 * language. Only the registered source label of that very coding can
 * extend stock wording; a separately supplied row is not a template. */
function localizedStockHead(
  row: import("../types").CanonicalAdditionalInstructionExpr, source: string, locale?: string
): boolean {
  const coding = row.coding;
  if (!coding?.system || !coding.code) return false;
  const definition = findAdditionalInstructionDefinitionByCoding(coding.system, coding.code);
  // The registered avoidance wording covers only the selected head
  // before its Time is attached. An elliptical prohibition can also
  // select that row without the template's full verb.
  const frame = row.frames?.[0];
  return !!definition && (localizedValue(definition.i18n, locale) === source ||
      frame?.polarity === AdvicePolarity.Negate && selectedWarningWording(frame, coding) === "avoidance" ||
      frame?.origin === "grammar" && frame.polarity === AdvicePolarity.Negate &&
      frame.force === AdviceForce.Warning && frame.args.length === 1 &&
      frame.args[0].role === AdviceArgumentRole.Substance) &&
    isStockAdditionalInstructionWording(row.text, definition);
}

/** A temporal nominal may carry its own bounded course. Both source
 * ranges must match the selected daughters, in their authored order. */
function completeProcedureTimeRanges(
  ranges: readonly TextRange[] | undefined, duration?: TextRange
): ranges is readonly TextRange[] {
  return ranges?.length === (duration ? 2 : 1) &&
    (!duration || ranges[0].end <= duration.start &&
      ranges[1].start === duration.start && ranges[1].end === duration.end);
}

/** The duration and phase origin of a bounded treatment period
 * describe one selected course. A separate onset cannot fill it. */
function boundedProcedureCourse(calendar: HpsgSynsem): boolean {
  const schedule = calendar.head.schedule, temporal = calendar.valence.temporal;
  const bound = temporal?.durations?.length === 1 && temporal.durations[0];
  return !!(bound && bound.kind === "duration" && bound.relation === AdviceRelation.For &&
    !bound.selectedScope && !bound.phaseOrigin && !bound.followsCourse &&
    temporal?.independentPhaseOrigin && schedule?.treatmentStartOffsetDays !== undefined &&
    (schedule.treatmentStartOffsetDays === 0 || bound.treatmentOrigin) &&
    schedule.phaseStartReference === "treatment-day-start" && schedule.duration && schedule.durationUnit &&
    completeProcedureTimeRanges(schedule.sourceRanges, bound.sourceRange));
}

/** A complete local duration is distinct from an elapsed interval or
 * a duration already selected by another scope. */
export function procedureDurationRange(value: HpsgSynsem): TextRange | undefined {
  const durations = value.valence.temporal?.durations;
  const schedule = value.head.schedule;
  return durations?.length === 1 && durations[0].kind === "duration" &&
    !durations[0].selectedScope && schedule?.duration && schedule.durationUnit
    ? durations[0].sourceRange : undefined;
}

/** An independent recurrence and its optional course must account
 * for the entire temporal constituent before a procedure can take it. */
export function procedureRecurrence(
  calendar: HpsgSynsem, duration?: TextRange, relative = false, owner?: AdviceFrame
): TextRange | undefined {
  const schedule = calendar.head.schedule, temporal = calendar.valence.temporal;
  const period = duration && !relative && temporal?.independentPhaseOrigin && boundedProcedureCourse(calendar);
  return schedule?.period && schedule.periodUnit && completeProcedureTimeRanges(schedule.sourceRanges, duration) &&
      temporal?.independentCadence && temporal.recurrenceRanges?.length === 1 &&
      schedule.sourceRanges[0].start === temporal.recurrenceRanges[0].start &&
      schedule.sourceRanges[0].end === temporal.recurrenceRanges[0].end &&
      Object.keys(schedule).every(key => schedule[key as keyof HpsgScheduleFeature] === undefined ||
        duration && (key === "attachmentClass" || (relative
          ? key === "relativeAdministrationInterval" || key === "administrationOffsetMinutes"
          : key === "duration" || key === "durationMax" || key === "durationUnit" ||
            key === "durationComparator" || period && (key === "treatmentStartOffsetDays" || key === "phaseStartReference"))) ||
        key === "sourceRanges" || key === "frequency" || key === "frequencyMax" ||
        key === "period" || key === "periodMax" || key === "periodUnit" || key === "timingCode") &&
      Object.keys(temporal).every(key => temporal[key as keyof typeof temporal] === undefined ||
        key === "doseRanges" && owner?.polarity === AdvicePolarity.Negate &&
          temporal.doseRanges?.every(range => owner.args.some(arg => arg.role === AdviceArgumentRole.Amount &&
            arg.span?.start === range.start && arg.span.end === range.end)) ||
        period && key === "independentPhaseOrigin" ||
        duration && key === "durations" || key === "recurrenceRanges" || key === "countCadences" ||
        key === "independentFrequency" || key === "dailyFrequencyDefault" || key === "independentCadence")
      ? schedule.sourceRanges[0] : undefined;
}

function procedureDuration(
  schedule: HpsgScheduleFeature, span: TextRange, text: string, relation?: AdviceArgument["relation"]
): AdviceArgument {
  const quantity = schedule.durationMax === undefined
    ? { value: schedule.duration, unit: schedule.durationUnit }
    : { range: { low: schedule.duration!, high: schedule.durationMax }, unit: schedule.durationUnit };
  return { role: AdviceArgumentRole.Duration, relation, span, text,
    ...(schedule.treatmentStartOffsetDays !== undefined && schedule.phaseStartReference === "treatment-day-start"
      ? { authoredPhrase: true as const } : {}),
    quantity: schedule.durationComparator ? { ...quantity, comparator: schedule.durationComparator } : quantity };
}

/** Only the actual selected date nominal can supply its authored range.
 * Its optional ordered duration or clock remains a distinct operand.
 * An explicit date coordinator belongs to this nominal when both selected
 * event daughters flank it, not to a free-standing positive dose choice. */
function selectedProcedureDate(
  calendar: HpsgSynsem, schedule: HpsgScheduleFeature, duration?: TextRange, clock?: TextRange
): TextRange | undefined {
  const temporal = calendar.valence.temporal, events = schedule.calendarEvents;
  const ranges = schedule.sourceRanges, marker = calendar.cont.coordinationMarker;
  if (!ranges?.length || !(schedule.boundsStart || schedule.boundsEnd || events?.length) ||
      !Object.keys(schedule).every(key => schedule[key as keyof HpsgScheduleFeature] === undefined ||
        key === "sourceRanges" || key === "boundsStart" || key === "boundsEnd" || key === "calendarEvents" ||
        key === "attachmentClass" || clock && key === "timeOfDay" ||
        duration && (key === "duration" || key === "durationMax" || key === "durationUnit")) ||
      temporal && !Object.keys(temporal).every(key => temporal[key as keyof typeof temporal] === undefined ||
        duration && key === "durations" || clock && key === "clocks" ||
        key === "recurrenceRanges" && events?.length && temporal.recurrenceRanges?.length === 1 &&
          temporal.recurrenceRanges[0].start === ranges[0].start && temporal.recurrenceRanges[0].end === ranges[0].end))
    return undefined;
  const nominal = clock ? ranges.filter(range => range.start !== clock.start || range.end !== clock.end) : ranges;
  if (!marker && completeProcedureTimeRanges(nominal, duration)) return nominal[0];
  if (nominal.length !== 2 || duration || clock || nominal[0].end > nominal[1].start) return undefined;
  const link = marker?.sourceRange;
  if (marker ? marker.implicit || !link || events?.length !== 2 ||
        nominal[0].end > link.start || link.end > nominal[1].start :
      !schedule.boundsStart || !schedule.boundsEnd || events?.length) return undefined;
  return { start: nominal[0].start, end: nominal[1].end };
}

/** A complete preposed clock limits its own explicit withholding
 * command. Its grammatical delimiter is neither an administration nor
 * another command. Relative clocks still select their actual governor. */
function preposedActionPositions(calendar: HpsgSynsem, target: HpsgSynsem) {
  const actions = target.valence.instructionActions;
  if (!calendar.valence.temporal?.clocks?.length || target.head.dose || target.head.method ||
      actions?.length !== 1 || target.cont.utterance ||
      actions[0].polarity !== AdvicePolarity.Negate && actions[0].predicate.semanticClass !== "withhold-administration" ||
      actions[0].args.some(arg => arg.role === AdviceArgumentRole.Time)) return;
  const clocks = unboundClockPositions(calendar);
  if (!clocks || clocks[clocks.length - 1].sourceRange.end > actions[0].span.start ||
      calendar.cont.instructionRelationMarkers?.some(edge => !edge.implicit || edge.kind !== AdviceRelation.Then ||
        edge.sourceRange.start < clocks[clocks.length - 1].sourceRange.end || edge.sourceRange.end > actions[0].span.start) ||
      calendar.cont.coordinationMarker && !calendar.cont.coordinationMarker.implicit &&
        !clockPositionChoice(calendar)) return;
  return clocks;
}

/** A measured negative activity can select its own cadence and
 * subsequent calendar. Once the cadence is bound the Amount remains
 * on that exact Action even though it no longer heads a Dose. */
export function signedActionAmount(
  target: HpsgSynsem, owner: AdviceFrame, head?: HpsgDoseFeature
): boolean {
  return !!target.valence.instructionAmounts?.some(({ dose }) => {
    const binding = dose.actionBinding;
    return (!head || head === dose) && binding?.frame === owner && owner.args.indexOf(binding.argument) >= 0;
  });
}

/** An explicit negative can carry the complete measured nominal
 * directly. Its Amount and target must belong to that very occurrence.
 * The cadence alone is still only an instruction. */
function explicitMeasuredRestriction(s: HpsgSynsem, frame: AdviceFrame, completeWindow = false): boolean {
  if (frame.polarity !== AdvicePolarity.Negate || frame.modality ||
      !completeWindow && !frame.args.some(isCadenceArgument) ||
      !s.valence.instructionDirectives?.some(d => d.frame === frame && d.explicit && !d.dependent))
    return false;
  // Directive closure can refine the predicate after selection without
  // replacing its argument list. Require the same lexical occurrence and
  // the same actual Amount when matching that completed restriction.
  const member = s.valence.instructionWithholding?.find(d => !d.requiresNegation &&
    (d.frame === frame || completeWindow && d.frame.args === frame.args &&
      selectedActionOrigin(d.frame) === selectedActionOrigin(frame)));
  const dose = member?.target.dose;
  if (!dose?.value || !dose.unit || dose.range || dose.defaulted || dose.comparator) return false;
  const amount = frame.args.find(a => a.role === AdviceArgumentRole.Amount);
  const day = completeWindow && s.valence.temporal?.constraints?.find(c =>
    c.owner === frame && c.selectedScope === "procedure" && c.value.dayOfWeek?.length);
  return amount?.quantity?.value === dose.value && amount.quantity.unit === dose.unit &&
    (!completeWindow || !member?.calendarAdviceOnly && amount.quantity === dose) &&
    frame.args.every(a => a === amount || isCadenceArgument(a) ||
      !!day && a.role === AdviceArgumentRole.Time && !!a.span &&
      day.sourceRange.start <= a.span.start && a.span.end <= day.sourceRange.end ||
      !!member?.clockWindowRange && a.role === AdviceArgumentRole.Time &&
      a.span?.start === member.clockWindowRange.start && a.span.end === member.clockWindowRange.end);
}

/** A selected Activity prohibition may be directed at the activity itself
 * or coordinated under an explicit negative. A clock on that occurrence
 * cannot select a position on an earlier medication. */
function signedActivity(s: HpsgSynsem, frame: AdviceFrame): boolean {
  return frame.predicate.semanticClass === "activity" && frame.polarity === AdvicePolarity.Negate &&
    !frame.modality && !frame.args.some(arg => arg.role === AdviceArgumentRole.Amount) &&
    !!s.valence.instructionDirectives?.some(d => d.frame === frame && !d.dependent &&
      (d.explicit || frame.polaritySource === "shared"));
}

/** A position immediately following a signed cadence belongs on this
 * side of a sentence boundary. It can be selected as an argument of
 * the next predicate or as an independent modifier of its Dose. */
function calendarAcrossDirective(
  s: HpsgSynsem, frame: AdviceFrame, tokens: HpsgSign["tokens"], cadence: boolean
): boolean {
  const actions = s.valence.instructionActions;
  if (!actions || actions.length < 2) return false;
  const t = s.valence.temporal;
  const next = tokens.find(token => token.sourceStart >= frame.span.end);
  if (!next) return false;
  const frequency = cadence ? undefined : t?.recurrenceRanges?.find(range => range.start === next.sourceStart);
  const first = cadence ? next : frequency && tokens.find(token => token.sourceStart >= frequency.end);
  if (!first) return false;
  const start = first.sourceStart;
  const introduced = CLOCK_LEAD_TOKENS.has(first.canonical ?? first.lower) ||
    resolveAdviceRelationSurface(normalizeTokenLower(first)) === AdviceRelation.On
    ? tokens[first.index + 1]?.sourceStart : undefined;
  for (const other of actions) {
    if (other === frame || other.span.end <= start) continue;
    const head = intrinsicActionDirective(other)?.head;
    if (!head || head.start <= start) continue;
    const displaced = (range: { start: number; end: number }) =>
      (range.start === start || range.start === introduced) && range.end < head.start &&
      (sentenceBoundaryBetween({ tokens }, range.end, head.start) ||
       !!s.cont.clinicalAdjunct?.conditionTarget?.excludedWeekdays?.length &&
       t?.clocks?.some(clock => clock.sourceRange === range && terminalClockStop(tokens, range)) === true);
    if (other.args.some(a => a.span && isClockTimeArgument(a) && displaced(a.span)) ||
        t?.constraints?.some(c => c.owner === other && c.value.dayOfWeek?.length && displaced(c.sourceRange)))
      return true;
    // Closing an If scope consumes the calendar daughter. Its selected
    // weekday survives on the signed target of that same occurrence.
    const adjunct = s.cont.clinicalAdjunct;
    const target = adjunct?.conditionTarget;
    if (target?.excludedWeekdays?.length && target.sourceActionRanges?.some(range =>
        range.start === other.span.start && range.end === other.span.end) &&
        other.args.some(argument => argument.role === AdviceArgumentRole.Time &&
          argument.relation === AdviceRelation.On && argument.span && displaced(argument.span) &&
          adjunct!.localRanges.some(range => range.start <= argument.span!.start && argument.span!.end === range.end)))
      return true;
    const bound = s.head.dose?.actionBinding;
    if (bound && selectedActionOrigin(bound.administration ?? bound.frame) === selectedActionOrigin(other) &&
        (t?.clocks?.some(c => !c.owner && displaced(c.sourceRange)) ||
         t?.constraints?.some(c => !c.owner && c.value.dayOfWeek?.length && displaced(c.sourceRange)))) return true;
  }
  return false;
}

/** A separate Activity prohibition cannot add a new clock or cadence to
 * an earlier scheduled dose or create a dose of its own. The same local
 * obligation survives when a closing condition owns the outer phrase. */
export function displacedActivitySchedule(s: HpsgSynsem, tokens: HpsgSign["tokens"]): boolean {
  const schedule = s.head.schedule, ranges = schedule?.sourceRanges;
  if (schedule?.unresolvedClock || !ranges?.length) return false;
  return !!s.valence.instructionActions?.some(frame => {
    const measured = frame.polarity === AdvicePolarity.Negate && !frame.modality &&
      frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity) &&
      s.valence.instructionDirectives?.some(d =>
        d.frame === frame && !d.dependent && (d.explicit || frame.polaritySource === "shared"));
    const cadence = frame.args.some(isCadenceArgument);
    if (!measured && !signedActivity(s, frame)) return false;
    if (calendarAcrossDirective(s, frame, tokens, cadence)) return true;
    if (s.head.dose && s.head.dose.attachmentClass !== "procedure" &&
        !ranges.some(range => range.end <= frame.span.start)) return false;
    // A relative Clock can close over the cadence before its Action is
    // coordinated. That intervening daughter still needs a local owner.
    if (!cadence && frame.args.some(arg => arg.role === AdviceArgumentRole.Time &&
        arg.span && (arg.relation === AdviceRelation.After || arg.relation === AdviceRelation.Before) &&
        ranges.some(range => frame.span.start < range.start && range.end <= arg.span!.start))) return true;
    const next = tokens.find(token => token.sourceStart >= frame.span.end);
    if (!next) return false;
    // A Clock attached across the next sentence cannot select its
    // follow-up predicate. A locally intervening cadence is part of
    // the same prohibition, even before that cadence has closed.
    if (s.valence.temporal?.clocks?.some(clock => {
      if (clock.relation !== AdviceRelation.After && clock.relation !== AdviceRelation.Before) return false;
      if (clock.sourceRange.start !== next.sourceStart && !(measured && !cadence &&
          ranges.some(range => next.sourceStart === range.start &&
            tokens.find(token => token.sourceStart >= range.end)?.sourceStart === clock.sourceRange.start))) return false;
      if (!clock.owner) return cadence;
      const head = intrinsicActionDirective(selectedActionOrigin(clock.owner))?.head;
      return !!head && sentenceBoundaryBetween({ tokens }, clock.sourceRange.end, head.start);
    })) return true;
    // A separate recurrence can first take a Clock or weekday before
    // combining with its signed Amount. Keep that same obligation when
    // the position has an independent preposition daughter.
    let position = next;
    if (measured && !cadence) {
      const period = s.valence.temporal?.recurrenceRanges?.find(range => range.start === next.sourceStart);
      if (!period || !ranges.some(range => range.start === period.start && range.end === period.end)) return false;
      // A closed safety predicate retains the governed Amount on its
      // last shared negative. Only the earlier positive dose is still
      // in instructionAmounts. Its schedule cannot take the recurrence
      // immediately following that negative across the predicate.
      if (frame.polaritySource === "shared" && s.cont.scopedAdministrations?.some(({ condition }) =>
          condition.safety && condition.targetEnd === frame.span.end &&
          condition.frames[condition.frames.length - 1] === frame)) return true;
      if (!explicitMeasuredRestriction(s, frame, true)) return false;
      const following = tokens.find(token => token.sourceStart >= period.end);
      if (!following || !schedule?.timeOfDay?.length && !schedule?.dayOfWeek?.length) return false;
      position = following;
    }
    // An overt clock marker may occur inside a relative complement.
    // The point cannot cross its own governor to reach an earlier dose.
    if (measured && schedule?.timeOfDay?.length) {
      const relation = resolveAdviceRelationSurface(normalizeTokenLower(position));
      if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
        const lead = tokens[position.index + 1];
        if (lead && CLOCK_LEAD_TOKENS.has(lead.canonical ?? lead.lower) &&
            s.valence.temporal?.clocks?.some(clock => !clock.owner &&
              (clock.sourceRange.start === lead.sourceStart ||
               clock.sourceRange.start === tokens[lead.index + 1]?.sourceStart))) return true;
      }
    }
    if (ranges.some(range => range.start === position.sourceStart))
      return !!(schedule?.frequency || schedule?.clockWindow || schedule?.dayOfWeek || schedule?.timeOfDay);
    // A clock or weekday can carry a registered governor separately.
    return !!(schedule?.dayOfWeek?.length && resolveAdviceRelationSurface(normalizeTokenLower(position)) === AdviceRelation.On ||
      schedule?.timeOfDay?.length && CLOCK_LEAD_TOKENS.has(position.canonical ?? position.lower)) &&
      ranges.some(range => range.start === tokens[position.index + 1]?.sourceStart);
  });
}

/** A signed measured Action can carry its weekday and interval as
 * separate Time daughters. Neither a larger calendar phrase nor a
 * subsequent guard may project the interval across its actual owner. */
export function displacedMeasuredWindow(s: HpsgSynsem, tokens: HpsgSign["tokens"]): boolean {
  const constraints = s.valence.temporal?.constraints, actions = s.valence.instructionActions;
  if (!actions?.length || !constraints) return false;
  for (const constraint of constraints) {
    if (constraint.owner || !constraint.value.clockWindow) continue;
    const range = constraint.sourceRange;
    for (const action of actions) {
      if (action.polarity !== AdvicePolarity.Negate) continue;
      if (action.span.end === range.end && explicitMeasuredRestriction(s, action, true) &&
          constraints.some(day => day.owner === action && day.selectedScope === "procedure" &&
            day.value.dayOfWeek?.length && day.sourceRange.end <= range.start)) return true;
      if (action.span.end > range.start ||
          !(action.polaritySource === "shared" && signedActionAmount(s, action) ||
            explicitMeasuredRestriction(s, action, true))) continue;
      const next = tokens.find(token => token.sourceStart >= action.span.end)?.sourceStart;
      if (action.args.some(isCadenceArgument) && next === range.start) return true;
      // An adjacent Frequency and Window may have composed with each
      // other first. The same obligation applies regardless of bracketing.
      if (s.valence.temporal?.countCadences?.some(cadence => cadence.start === next &&
          tokens.find(token => token.sourceStart >= cadence.end)?.sourceStart === range.start)) return true;
    }
  }
  return false;
}

/** An unowned nominal Event carries its own Time argument. */
export function signedEventTime(event: HpsgEventSelection): boolean {
  return event.representation === "schedule" && !event.owner && !event.administration &&
    !event.inheritedAdministration && !event.initialActivity && event.kind === "complement" &&
    event.timing?.arguments.length === 1 && event.timing.arguments[0].role === AdviceArgumentRole.Time;
}

/** A procedural nominal selects a complete local calendar even before
 * a predicate arrives. A separate dose reading stays available for
 * a measured nominal unless the provider excludes that reading. */
function proceduralRepeatWindow(
  sign: HpsgConditionInput, restriction: HpsgConditionInput, target: HpsgSynsem, calendar: HpsgSynsem,
  context: HpsgUnificationContext
) {
  const schedule = calendar.head.schedule, temporal = calendar.valence.temporal;
  if (!schedule?.sourceRanges?.length || target.head.dose || target.valence.temporal ||
      calendar.head.method || calendar.head.dose || calendar.valence.prn || calendar.valence.site ||
      calendar.valence.instructionActions || calendar.cont.clinicalAdjunct || calendar.cont.coordinationMarker ||
      calendar.cont.instructionRelationMarkers?.length || calendar.cont.eventSelections?.length || !context.sourceText) return;
  const frame = target.valence.instructionActions![0];
  const window = repeatWindow(calendar, frame);
  if (!window || window.cadence || frame.span.end !== conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd ||
      context.sourceText(frame.span.end, schedule.sourceRanges[0].start).trim() ||
      window.edge !== conditionInputToken(restriction.tokens, restriction.tokens.length - 1)!.sourceEnd) return;
  if (temporal) for (const key of Object.keys(temporal)) {
    if (key !== "independentPhaseOrigin" && key !== "durations" && key !== "recurrenceRanges" &&
        temporal[key as keyof typeof temporal] !== undefined) return;
  }
  const definition = frameActionDefinition(frame, context.options);
  const nominal = repeatCadenceNominal(frame)!;
  if (definition?.definesDose || definition?.definesDose !== false &&
      completeRepeatMeasure(nominal.span!, sign, context)) return;
  const completed = localRepeatTime({ ...target, head: { ...target.head, schedule } },
    frame, window.edge, context.sourceText, window);
  if (completed) return {
    target: publishSelectedActionOccurrences(target, target.head.method, [completed]),
    calendar: { ...calendar, head: { ...calendar.head, schedule: undefined },
      valence: { ...calendar.valence, temporal: undefined } }
  };
}

/** An adjacent complete calendar phrase fills its selected Action's Time.
 * Medication withholding retains its target operation; an ordinary procedure
 * owns the same authored constituent without conditioning another Dose. */
function selectedActionCalendarDaughters(
  left: HpsgConditionInput, right: HpsgConditionInput, leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem,
  context: HpsgUnificationContext
): { left: HpsgSynsem; right: HpsgSynsem } | null | undefined {
  const bind = (targetSign: HpsgConditionInput, calendarSign: HpsgConditionInput, target: HpsgSynsem, calendar: HpsgSynsem) => {
    let constraints = calendar.valence.temporal?.constraints;
    // A leading position or interval selects the adjacent procedure.
    // Its single Time cannot also bound the preceding preparation.
    const period = constraints?.length === 1 && (constraints[0].value.treatmentStartOffsetDays !== undefined ||
      constraints[0].value.relativeAdministrationInterval) &&
      !constraints[0].owner && calendar.head.schedule?.attachmentClass === "procedure" ? constraints[0] : undefined;
    if (period) {
      // A leftward Event can still combine with its own lexical head
      // before the right-hand duration argument is discharged. Keep
      // the interval pending through both orders of that attachment.
      if (period.value.relativeAdministrationInterval && targetSign.span.end === calendarSign.span.start &&
          (target.cont.eventSelections?.length && !target.valence.instructionActions?.length ||
           calendar.cont.eventSelections?.length && target.valence.instructionActions?.length))
        return undefined;
      const source = context.sourceText, action = target.valence.instructionActions?.[0], arg = period.argument;
      if (!source || !arg || !action || target.valence.instructionActions?.length !== 1 || target.head.dose ||
          !((target.head.method?.procedureHead || !target.head.method && target.valence.site?.attachmentClass === "procedure") &&
            target.valence.site?.actionOwner === action ||
            (!target.head.method || target.head.method.procedureHead) && !target.valence.site && action.args.some(a =>
              a.role === AdviceArgumentRole.Object && !a.relation && !a.quantity)) ||
          calendarSign.span.end !== targetSign.span.start || period.sourceRange.end > action.span.start ||
          action.span.end !== conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)!.sourceEnd) return null;
      const span = period.sourceRange;
      // Preserve the same argument order when the postposed Activity
      // has already closed and when it is still a separate daughter.
      const frame = refineSelectedAction(context, action, { args: [arg, ...action.args],
        span: { start: span.start, end: action.span.end }, sourceText: source(span.start, action.span.end) });
      return { target: publishSelectedActionOccurrences(target, target.head.method, [frame]),
        calendar: { ...calendar, valence: { ...calendar.valence, temporal: {
          constraints: [{ ...period, owner: frame, selectedScope: "procedure" as const }] } } } };
    }
    const adjunct = calendar.cont.clinicalAdjunct;
    // A day-domain constituent can fill this selected withholding head's Time
    // valence. An If/Unless predicate remains a condition, not a Time nominal.
    const activityDay = adjunct?.calendarDayCondition && adjunct.localRanges.length === 1 &&
      !adjunct.conditionTarget && !adjunct.withholding && !calendar.cont.guard &&
      !calendar.valence.instructionCondition && !calendar.valence.instructionConditionAntecedents?.length &&
      !calendar.head.schedule ? adjunct : undefined;
    const weekdays = constraints?.length &&
      constraints.every(value => !value.owner && value.value.dayOfWeek?.length);
    // A trailing recurrence can qualify a prohibition or modal Repeat.
    // The selected Action owns its Time, outside any executable regimen.
    // A frequency alone cannot select which existing dose is withheld.
    const schedule = calendar.head.schedule, temporal = calendar.valence.temporal;
    // A governed Event immediately following an already qualified
    // measured prohibition belongs to that occurrence. Its selected
    // Event daughter supplies the arguments through selectEventDaughters.
    const postposed = targetSign.span.end === calendarSign.span.start &&
      calendar.cont.eventSelections?.length === 1 ? calendar.cont.eventSelections[0] : undefined;
    const last = conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)!;
    const owner = targetSign.span.end === calendarSign.span.start && !calendar.head.method &&
      !calendar.head.dose && !calendar.valence.instructionActions?.length
      ? target.valence.instructionActions?.find(frame =>
        frame.span.end === last.sourceEnd && frame.polarity === AdvicePolarity.Negate &&
        frame.polaritySource === "shared" && frame.args.some(isCadenceArgument) && signedActionAmount(target, frame))
      : undefined;
    if (owner && postposed && signedEventTime(postposed) && postposed.start === calendarSign.span.start &&
        postposed.end === calendarSign.span.end)
      return { target, calendar: { ...calendar, cont: { ...calendar.cont,
        eventSelections: [{ ...postposed, owner }] } } };
    if (schedule && targetSign.span.end === calendarSign.span.start && !target.head.schedule &&
        target.valence.instructionActions?.length === 1 && timedNominalRepeat(target.valence.instructionActions[0])) {
      const pair = proceduralRepeatWindow(targetSign, calendarSign, target, calendar, context);
      if (pair) return pair;
    }
    const duration = procedureDurationRange(calendar);
    // The lexical head may have left an explicit slot for an internal
    // cadence. Only its exact signed daughter can close that slot.
    const internal = targetSign.selectedScheduleDaughters?.some(slot =>
      slot.role === "administration-schedule" && slot.span.start === calendarSign.span.start &&
      slot.span.end === calendarSign.span.end &&
      target.valence.instructionActions?.length === 1 &&
      target.valence.instructionActions[0].polarity === AdvicePolarity.Negate &&
      internalPreparationCadence(target.valence.instructionActions[0], slot.sourceRange));
    const recurrence = !weekdays && !adjunct && !constraints?.length &&
      (internal || targetSign.span.end === calendarSign.span.start) && selectsActionCadence(target, context.options) &&
      !calendar.cont.coordinationMarker && !calendar.cont.instructionRelationMarkers?.length &&
      !calendar.cont.eventSelections?.length ? procedureRecurrence(calendar, duration) : undefined;
    // An actual After/In interval is a separate Time complement of the
    // guarded action. Its lexical measure excludes the governor. Do not
    // consume an anchored course or a composite medication schedule.
    const interval = calendar.valence.relativeInterval;
    const measure = schedule?.relativeAdministrationInterval;
    const indicated = interval && target.valence.instructionActions?.length === 1
      ? indicatedRepeatHead(target.valence.instructionActions[0]) : undefined;
    // Time and elapsed Duration can close in either order. Each
    // complement can occur only once on this selected action.
    const single = interval && target.valence.instructionActions?.length === 1
      ? target.valence.instructionActions[0] : undefined;
    const timedObject = single && timedNominalRepeat(single) && !single.args.some(isElapsedRepeatReference) && single;
    const elapsed = interval && measure && !recurrence && !constraints?.length && !adjunct &&
      targetSign.span.end === calendarSign.span.start && (indicated || timedObject || postposedActionCondition(target, true)) &&
      (interval.relation === AdviceRelation.After || interval.relation === AdviceRelation.In) &&
      temporal?.durations?.length === 1 && temporal.durations[0].kind === "relative-interval" &&
      !temporal.durations[0].treatmentOrigin && !temporal.durations[0].phaseOrigin &&
      calendarSign.tokens.length > 1 && conditionInputToken(calendarSign.tokens, 0)!.sourceStart === interval.sourceRange.start &&
      conditionInputToken(calendarSign.tokens, calendarSign.tokens.length - 1)!.sourceEnd === interval.sourceRange.end &&
      schedule.sourceRanges?.length === 1 && schedule.sourceRanges[0].start === interval.sourceRange.start &&
      schedule.sourceRanges[0].end === interval.sourceRange.end &&
      Object.keys(schedule).every(key => key === "sourceRanges" ||
        key === "relativeAdministrationInterval" || key === "administrationOffsetMinutes")
      ? interval : undefined;
    // A signed occurrence already carrying a recurrence can take its
    // own calendar restriction. The complete adjacent calendar must
    // be independent of any other dose, event, guard or procedure.
    // A separately complete For phrase can bound that same cadence.
    // A recurrence or a course from another daughter cannot fill the slot.
    const courseBound = temporal?.durations?.[0];
    // An explicit measured prohibition and a shared negative select the
    // same For complement. For an explicit head require its own directive
    // and the identical quantity in the selected withholding argument.
    const explicit = !owner && duration && targetSign.span.end === calendarSign.span.start &&
      target.valence.instructionActions?.length === 1 ? target.valence.instructionActions[0] : undefined;
    const explicitAmount = explicit?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity;
    const courseOwner = owner ?? (explicit && explicitAmount && explicit.span.end === last.sourceEnd &&
      explicit.polarity === AdvicePolarity.Negate && !explicit.modality && explicit.args.some(isCadenceArgument) &&
      target.valence.instructionDirectives?.some(d => d.frame === explicit && d.explicit && !d.dependent) &&
      target.valence.instructionWithholding?.some(w => w.frame === explicit && !w.requiresNegation &&
        w.target.dose === explicitAmount) ? explicit : undefined);
    const course = duration && courseOwner && courseBound?.relation === AdviceRelation.For &&
      !courseBound.followsCourse && !courseBound.phaseOrigin && !courseBound.treatmentOrigin &&
      !courseOwner.args.some(arg => arg.role === AdviceArgumentRole.Duration) &&
      !constraints?.length && !calendar.cont.coordinationMarker && schedule?.sourceRanges?.length === 1 &&
      schedule.sourceRanges[0].start === duration.start && schedule.sourceRanges[0].end === duration.end &&
      conditionInputToken(calendarSign.tokens, 0)!.sourceStart === duration.start &&
      conditionInputToken(calendarSign.tokens, calendarSign.tokens.length - 1)!.sourceEnd === duration.end &&
      Object.keys(schedule).every(key => key === "sourceRanges" || key === "duration" ||
        key === "durationUnit" || key === "durationMax" || key === "attachmentClass") ? duration : undefined;
    const anchor = temporal?.eventAnchors?.length === 1 ? temporal.eventAnchors[0] : undefined;
    const eventPoint = anchor?.bare && !anchor.owner && !anchor.relation && !anchor.onset &&
      schedule?.when?.length === 1 && schedule.when[0] === anchor.event && schedule.sourceRanges?.length === 1 &&
      schedule.sourceRanges[0].start === anchor.sourceRange.start && schedule.sourceRanges[0].end === anchor.sourceRange.end &&
      Object.keys(schedule).every(key => key === "when" || key === "sourceRanges" || key === "attachmentClass") &&
      context.sourceText ? bareEventTime(anchor, context.sourceText) : undefined;
    // A local predicate can be the last constituent of the very
    // action whose cadence is about to select a point restriction.
    const head = target.valence.instructionActions?.[0];
    const pointGuard = weekdays || temporal?.clocks?.length || eventPoint ? postposedActionCondition(target, false, true,
      head && procedureObjectHead(head) && independentProcedureNominal(head, context.options, true)
        ? head : undefined) : undefined;
    const preposed = calendarSign.span.end === targetSign.span.start && !constraints?.length &&
      !calendar.cont.instructionRelations?.length && schedule?.sourceRanges?.length === temporal?.clocks?.length &&
      preposedActionPositions(calendar, target);
    const directHead = schedule?.clockWindow && targetSign.span.end === calendarSign.span.start &&
      !calendar.head.method && !calendar.head.dose && !calendar.valence.instructionActions?.length &&
      target.valence.instructionActions?.length === 1 && head && explicitMeasuredRestriction(target, head, true)
      ? head : undefined;
    // A lexical weekday complement can already cover the full phrase.
    // Its selected weekday and the adjacent Window close two distinct
    // Time slots on that same measured directive.
    const covered = directHead && directHead.span.end === conditionInputToken(calendarSign.tokens, calendarSign.tokens.length - 1)?.sourceEnd &&
      target.valence.temporal?.constraints?.some(day => day.owner === directHead &&
        day.selectedScope === "procedure" && day.value.dayOfWeek?.length && day.sourceRange.end <= last.sourceEnd);
    const activity = schedule?.clockWindow && targetSign.span.end === calendarSign.span.start &&
      !calendar.head.method && !calendar.head.dose && !calendar.valence.instructionActions?.length
      ? target.valence.instructionActions?.find(frame => frame.span.end === last.sourceEnd &&
        frame.args.some(isCadenceArgument) && signedActivity(target, frame)) : undefined;
    const intervalOwner = owner ?? activity ?? (directHead && (covered ||
      directHead.span.end === last.sourceEnd && directHead.args.some(isCadenceArgument)) ? directHead : undefined);
    // A single ClockWindow already contains both endpoints. Its
    // lexical daughter owns the range and supplies the full Time.
    const window = intervalOwner && schedule?.clockWindow && constraints?.length === 1 &&
      !constraints[0].owner && !constraints[0].selectedScope && !calendar.cont.coordinationMarker &&
      constraints[0].value.clockWindow === schedule.clockWindow &&
      schedule.sourceRanges?.length === 1 &&
      schedule.sourceRanges[0].start === constraints[0].sourceRange.start &&
      schedule.sourceRanges[0].end === constraints[0].sourceRange.end &&
      Object.keys(schedule).every(key => key === "sourceRanges" || key === "clockWindow" || key === "attachmentClass")
      ? constraints[0] : undefined;
    // A complete but unresolved interval is a Time constituent.
    // Its literal instruction belongs with the selecting Action.
    const pending = schedule?.unresolvedClock;
    const pendingOwner = pending && (owner ?? target.valence.instructionActions?.find(frame =>
      targetSign.span.end === calendarSign.span.start && frame.span.end === last.sourceEnd &&
      explicitMeasuredRestriction(target, frame)));
    const incomplete = pending && pendingOwner && calendarSign.type === "schedule-sign" &&
      !constraints?.length && !calendar.cont.coordinationMarker &&
      schedule.sourceRanges?.length === 1 && calendar.valence.instructions?.length === 1 &&
      conditionInputToken(calendarSign.tokens, 0)!.sourceStart === pending.start &&
      conditionInputToken(calendarSign.tokens, calendarSign.tokens.length - 1)!.sourceEnd === pending.end &&
      Object.keys(schedule).every(key => key === "sourceRanges" || key === "unresolvedClock")
      ? pending : undefined;
    const relative = !schedule && !constraints?.length && temporal?.clocks?.length === 1 &&
      temporal.clocks[0].arguments?.length === 1 && temporal.clocks[0].arguments[0].quantity;
    const edge = incomplete ? pendingOwner : window ? intervalOwner : course ? courseOwner : preposed ? head : relative || schedule && Boolean(weekdays || schedule.boundsStart || schedule.boundsEnd ||
      schedule.calendarEvents?.length || temporal?.clocks?.length || eventPoint) ? target.valence.instructionActions?.find(frame =>
      frame.polarity === AdvicePolarity.Negate
        ? (frame.span.end === last.sourceEnd || weekdays && last.eventAdjunctParticle &&
          frame.span.end === conditionInputToken(targetSign.tokens, targetSign.tokens.length - 2)?.sourceEnd) &&
          frame.args.some(isCadenceArgument) && target.valence.instructionDirectives?.some(d =>
            d.frame === frame && !d.dependent &&
            (d.activityForm !== "nonfinite" || signedActionAmount(target, frame) || signedActivity(target, frame)))
        : (frame.span.end === last.sourceEnd || pointGuard?.sourceEnd === last.sourceEnd) &&
          ((temporal?.clocks?.length || eventPoint) && timedProcedurePoint(frame, target) ||
            (weekdays || temporal?.clocks?.length) && procedureObjectHead(frame) &&
              independentProcedureNominal(frame, context.options, true))) : undefined;
    // A calendar and its own exact clock restrict the same occurrences.
    // Their calendar must close before either is made a dose selector.
    const clock = edge && temporal?.clocks?.length === 1 ? temporal.clocks[0] : undefined;
    // A Before/After clock restricts the actual signed occurrence.
    // Its selected governor distinguishes a limit from a point.
    const direction = edge && clock && (!relative && signedActivity(target, edge) ||
      edge.polarity === AdvicePolarity.Negate &&
      (signedActionAmount(target, edge) || explicitMeasuredRestriction(target, edge, true))) &&
      (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After)
      ? clock.relation : undefined;
    // A measured offset is a Time daughter with no separate schedule.
    // Its lexical argument owns the amount and both relation and clock.
    const measuredPoint = direction && !schedule?.timeOfDay && (weekdays || relative) &&
      clock?.arguments?.length === 1 && clock.arguments[0].quantity &&
      clock.arguments[0].span?.start === clock.sourceRange.start &&
      clock.arguments[0].span.end === clock.sourceRange.end;
    // A lexical weekday can supply its own weekly selector, even
    // beside a clock. A separate cadence never qualifies as one.
    const selector = weekdays && temporal?.weeklySelectorFrequency && !temporal.independentFrequency &&
      !temporal.independentCadence && schedule && constraints!.some(day => day.value.frequency !== undefined &&
        day.value.frequency === schedule.frequency && day.value.period === schedule.period &&
        day.value.periodUnit === schedule.periodUnit);
    const calendarField = (key: string) =>
      key === "sourceRanges" || key === "attachmentClass" || key === "dayOfWeek" ||
      selector && (key === "frequency" || key === "period" || key === "periodUnit");
    // A directional Clock is intentionally absent from the positive schedule.
    // The intact Clock daughter and the adjacent registered Day phrase still
    // fill the signed Action's restriction, in either source order.
    const dayRange = weekdays && constraints!.length === 1 && constraints![0].sourceRange;
    let dayWithLimit = false;
    if (direction && dayRange && clock && !schedule?.timeOfDay && !calendar.cont.coordinationMarker && context.sourceText) {
      const clockRange = clock.sourceRange, clockFirst = clockRange.start < dayRange.start;
      const first = clockFirst ? clockRange : dayRange, last = clockFirst ? dayRange : clockRange;
      dayWithLimit = first.start === conditionInputToken(calendarSign.tokens, 0)!.sourceStart &&
        last.end === conditionInputToken(calendarSign.tokens, calendarSign.tokens.length - 1)!.sourceEnd &&
        first.end <= last.start && !context.sourceText(first.end, last.start).trim();
    }
    const anchored = clock && !clock.owner && (!clock.relation || direction) && clock.arguments?.length &&
      clock.arguments.length === clock.values.length && (measuredPoint || dayWithLimit || equalStructuredValues(schedule?.timeOfDay, clock.values)) &&
      clock.arguments.every((point, i) => point.role === AdviceArgumentRole.Time &&
        point.relation === (direction ?? AdviceRelation.On) && point.normalized === clock.values[i] && point.span &&
        clock.sourceRange.start <= point.span.start && point.span.end <= clock.sourceRange.end) &&
      (measuredPoint || dayWithLimit || schedule?.sourceRanges?.some(range =>
        range.start === clock.sourceRange.start && range.end === clock.sourceRange.end)) &&
      (!schedule || Object.keys(schedule).every(key => calendarField(key) ||
        key === "timeOfDay" || key === "calendarEvents" ||
        key === "boundsStart" || key === "boundsEnd"))
      ? clock : undefined;
    const dated = edge && schedule && !constraints?.length
      ? selectedProcedureDate(calendar, schedule, duration, anchored?.sourceRange) : undefined;
    const point = edge && (!calendar.cont.coordinationMarker || preposed && calendar.cont.coordinationMarker.implicit) &&
      !constraints?.length &&
      !schedule?.calendarEvents?.length && !schedule?.boundsStart && !schedule?.boundsEnd &&
      (relative || schedule?.sourceRanges?.length === 1) ? anchored?.sourceRange ??
        (edge.polarity !== AdvicePolarity.Negate ? eventPoint?.span : undefined) : undefined;
    // Two selected alternatives name a single Time complement. Keep
    // their actual link and never project it as a pair of scheduled times.
    const join = calendar.cont.coordinationMarker;
    const link = join?.coordination === "disjunction" && !join.implicit && join.sourceRange;
    const daysOnly = weekdays && schedule && Object.keys(schedule).every(calendarField);
    const operands = edge && link && schedule?.sourceRanges?.length === 2 &&
      (weekdays ? daysOnly : Object.keys(schedule).every(key =>
        key === "sourceRanges" || key === "attachmentClass" || key === "timeOfDay"))
      ? weekdays && !temporal?.clocks?.length ? constraints :
        !constraints?.length && temporal?.clocks?.every((clock, _index, clocks) =>
          !clock.owner && clock.relation === clocks[0].relation && (!clock.relation ||
            edge.polarity === AdvicePolarity.Negate &&
            (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After)))
          ? temporal.clocks : undefined
      : undefined;
    // A complete relative Time nominal has already discharged its explicit
    // connective. The same Clock arguments and links, not two new dose
    // schedules, denote the options of its adjacent signed Action.
    const closedClocks = edge?.polarity === AdvicePolarity.Negate && !join && !constraints?.length &&
      temporal?.coordinationRanges?.length && temporal?.clocks && schedule?.timeOfDay &&
      schedule.sourceRanges?.length === temporal.clocks.length && Object.keys(schedule).every(key =>
        key === "timeOfDay" || key === "sourceRanges" || key === "attachmentClass") && temporal.clocks.every((c, i) =>
        !c.owner && c.sourceRange.start <= schedule.sourceRanges![i].start &&
        c.sourceRange.end === schedule.sourceRanges![i].end) ? temporal.clocks : undefined;
    const limits = closedClocks && relativeClockOptions(closedClocks, undefined, temporal?.coordinationRanges);
    const relativeChoice = limits && { start: closedClocks![0].sourceRange.start,
      end: closedClocks![closedClocks!.length - 1].sourceRange.end };
    const lexicalChoice = edge && !calendar.cont.coordinationMarker && closedClockChoiceOperand(schedule);
    const alternatives = relativeChoice || lexicalChoice || (link && operands?.length === 2 &&
      operands[0].sourceRange.end <= link.start && link.end <= operands[1].sourceRange.start &&
      operands.every((part, i) => {
        const nominal = schedule!.sourceRanges![i];
        return part.sourceRange.start <= nominal.start && part.sourceRange.end === nominal.end;
      }) ? { start: operands[0].sourceRange.start, end: operands[1].sourceRange.end } : undefined);
    // Sentence-final punctuation can attach to the measured phrase.
    // The implicit delimiter remains outside the signed Time argument.
    const closing = relative && anchored && calendar.cont.instructionRelationMarkers?.length === 1 &&
      calendar.cont.instructionRelationMarkers[0];
    const restricted = edge && (preposed || (edge.polarity === AdvicePolarity.Negate || point ||
      weekdays && procedureObjectHead(edge)) &&
      targetSign.span.end === calendarSign.span.start && (!calendar.cont.instructionRelationMarkers?.length ||
        closing && closing.implicit && closing.kind === AdviceRelation.Then &&
        closing.sourceRange.start === anchored!.sourceRange.end)) && (schedule || relative && anchored) &&
      !calendar.cont.eventSelections?.length && !adjunct && !calendar.cont.guard &&
      !calendar.valence.instructionCondition && !calendar.valence.instructionConditionAntecedents?.length &&
      (dated || point || alternatives || course || window || incomplete || !calendar.cont.coordinationMarker && weekdays &&
        (anchored && constraints!.every(day => day.sourceRange.end <= anchored.sourceRange.start ||
           anchored.sourceRange.end <= day.sourceRange.start) ||
         temporal?.weeklySelectorFrequency && constraints!.length === 1 && constraints![0].value === schedule ||
         daysOnly))
      ? edge : undefined;
    if (anchored && edge && !selectedPrnRepeatTime(edge) && !weekdays && !calendar.head.method && !calendar.head.dose &&
        !calendar.valence.instructionActions?.length && !adjunct && targetSign.span.end === calendarSign.span.start &&
        target.valence.temporal?.constraints?.some(day => day.owner === edge &&
          day.selectedScope === "procedure" && day.sourceRange.end === edge.span.end &&
          // An individual positive procedure has already received this selected weekday.
          // A following clock qualifies it rather than supplying a medication time.
          !(day.argument && edge.args.indexOf(day.argument) >= 0 && day.value.dayOfWeek?.length &&
            independentNominalDirective(target, context.options, true) === edge))) return null;
    // A complete occurrence count can fill an independent procedure's
    // Time before a neighbouring dose acquires any schedule. A marked
    // dose limit or a compound schedule retains its own recipient.
    const count = targetSign.span.end === calendarSign.span.start && standaloneProcedureCount(calendar) &&
      independentNominalDirective(target, context.options) ? schedule?.count : undefined;
    const timeRange = recurrence ?? elapsed?.sourceRange ?? (count ? constraints![0].sourceRange : undefined) ??
      (restricted ? dated ?? point ?? alternatives ?? course ?? window?.sourceRange ?? incomplete : undefined);
    // A coordinated calendar is a single complement only for its
    // licensed head. Otherwise leave its alternatives on the calendar.
    const weekdayArguments = weekdays && !alternatives;
    if ((!weekdayArguments && !activityDay && !timeRange) ||
        calendar.head.method || calendar.head.dose || calendar.valence.instructionActions?.length ||
        calendar.valence.site || calendar.valence.prn || calendar.cont.condition ||
        !(internal && recurrence || targetSign.span.end === calendarSign.span.start || calendarSign.span.end === targetSign.span.start))
      return undefined;
    // The selected event marker belongs with its weekday nominal.
    // A separate medication may receive the closed restriction but
    // cannot collect the marker or compose through the open calendar.
    if (restricted && (restricted.span.end < last.sourceEnd && pointGuard?.sourceEnd !== last.sourceEnd ||
        target.head.dose && target.head.dose.attachmentClass !== "procedure")) return null;
    const members = target.valence.instructionWithholding?.map(member =>
      selectWithholdingTarget(window && member.adviceOnly && member.frame === directHead
        ? { ...member, adviceOnly: undefined } : member, target.valence.instructionActions, true))
      .filter((member): member is HpsgInstructionWithholdingDaughter => Boolean(member));
    const actions = target.valence.instructionActions;
    if (!actions?.length || members && members.length > 1) return undefined;
    const member = members?.[0];
    const occurrences = selectedActionOccurrences(actions);
    let action: AdviceFrame | undefined;
    const nominal = recurrence && !member && nominalRepeatTarget(target);
    const localObject = elapsed && timedObject || point && restricted && restricted.predicate.semanticClass === "repeat" && restricted ||
      nominal && localRepeatNominal(nominal, targetSign, context) && nominal;
    const independent = timeRange && !member && (localObject ||
      point && restricted && procedureObjectHead(restricted) && restricted ||
      independentNominalDirective(target, context.options) || recurrence && selectedMaterialCadenceOwner(target));
    const guard = (point || weekdays && restricted) && pointGuard || (timeRange ? postposedActionCondition(target, !!elapsed, false,
      independent && procedureObjectHead(independent) ? independent : undefined) : undefined);
    if (restricted) {
      if (member && selectedActionOrigin(member.frame)!== selectedActionOrigin(restricted)) return undefined;
      action = restricted;
    } else if (member) {
      // A withholding sense view has a recorded constructor input. It is not
      // a license to choose an arbitrary refinement of the same lexical head.
      const predecessor = selectedActionPredecessor(member.frame);
      action = actions.length === 1 ? actions[0]
        : occurrences.current(member.frame) ?? (predecessor && occurrences.current(predecessor));
    } else if (independent) {
      action = independent;
    } else if (elapsed && indicated) {
      action = indicated;
    } else if (guard && actions[0].polarity !== AdvicePolarity.Negate || timeRange && modalRepeat(actions[actions.length - 1])) {
      action = actions[actions.length - 1];
      // The direct nominal and a following recurrence fill different
      // slots on Repeat. A second Time cannot fill this slot again.
      if (action.args.length && (action.args.length !== 1 ||
          !repeatObject(action.args[0]) && action.args[0].role !== AdviceArgumentRole.Amount &&
          !(guard && recurrence && action.predicate.semanticClass === "repeat" &&
            action.args[0].role === AdviceArgumentRole.Site && action.args[0].coding?.code))) return undefined;
    } else if (timeRange && (actions.length === 1 && actions[0].polarity === AdvicePolarity.Negate ||
        avoidanceObject(actions[actions.length - 1])) &&
        target.valence.instructionDirectives?.some(d => d.explicit && !d.dependent &&
          occurrences.current(d.frame) === actions[actions.length - 1])) {
      action = actions[actions.length - 1];
      if (action.args.some(isCadenceArgument)) return undefined;
    } else if (activityDay && equalStructuredValues(activityDay.condition, activityDay.calendarDayCondition)) {
      // An ordinary procedure has no medication-withholding target. Its actual
      // edge Action may select this Day phrase, never a preceding Dose owner.
      const edge = targetSign.span.end === calendarSign.span.start
        ? conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)! : conditionInputToken(targetSign.tokens, 0)!;
      if (edge) for (const candidate of actions) {
        if (candidate.span.start <= edge.sourceStart && edge.sourceEnd <= candidate.span.end &&
            selectedActionAttachment(candidate, target.head.dose, target.head.method) === "procedure") {
          if (action) return undefined;
          action = candidate;
        }
      }
    }
    if (!action) return undefined;
    // A coordinated weekday and date can fill one selected withholding
    // Time. Move the complete calendar into its constraint: neither value
    // may remain an independent positive administration schedule.
    if (weekdays && member && schedule?.calendarEvents?.length) {
      const ranges = schedule.sourceRanges;
      if (!ranges || ranges.length < 2 || !schedule.dayOfWeek?.length ||
          !Object.keys(schedule).every(key => key === "sourceRanges" || key === "attachmentClass" ||
            key === "dayOfWeek" || key === "calendarEvents")) return undefined;
      const join = calendar.cont.coordinationMarker, boundary = join?.sourceRange;
      const last = ranges[ranges.length - 1];
      if (!boundary || join?.coordination !== "conjunction" || join.implicit ||
          ranges[ranges.length - 2].end > boundary.start || boundary.end > last.start) return undefined;
      const start = ranges[0].start, end = last.end;
      if (!action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.relation === AdviceRelation.On &&
          arg.span?.start === start && arg.span.end === end)) return undefined;
      constraints = [{ sourceRange: { start: conditionInputToken(calendarSign.tokens, 0)!.sourceStart, end }, value: schedule }];
      // This actual conjunction relates the two selected calendar operands.
      // It cannot remain open to coordinate the directive with another head.
      calendar = { ...calendar, head: { ...calendar.head, schedule: undefined },
        cont: { ...calendar.cont, coordinationMarker: undefined } };
    }
    const tokens = conditionTokenFilter(calendarSign.tokens, token => !/^[,;.!?:]$/u.test(token.original));
    if (!tokens.length) return undefined;
    const localHead = !!restricted || actions.length === 1 && conditionTokenEvery(targetSign.tokens, token => /^[,;.!?:]$/u.test(token.original) ||
      action.span.start <= token.sourceStart && token.sourceEnd <= action.span.end ||
      guard && guard.sourceStart <= token.sourceStart && token.sourceEnd <= guard.sourceEnd);
    if (timeRange) {
      if (!guard && !indicated && !independent && (!member || member.requiresNegation) && !prohibitiveHead(action) && !modalRepeat(action) ||
          !(window && covered) && Math.max(guard?.sourceEnd ?? 0, action.span.end)!== last.sourceEnd ||
          !tokens.every(token => timeRange.start <= token.sourceStart && token.sourceEnd <= timeRange.end ||
            duration && duration.start <= token.sourceStart && token.sourceEnd <= duration.end ||
            anchored && anchored.sourceRange.start <= token.sourceStart &&
              token.sourceEnd <= anchored.sourceRange.end)) return undefined;
      // The selected adjacent head takes this recurrence before any
      // earlier prescription can collect it.
      if (!localHead) return null;
    }
    if (!localHead) {
      if (activityDay && !weekdays) {
        const range = activityDay.localRanges[0];
        const edge = targetSign.span.end === calendarSign.span.start
          ? conditionInputToken(targetSign.tokens, targetSign.tokens.length - 1)! : conditionInputToken(targetSign.tokens, 0)!;
        // This actual adjacent withholding head must fill its own Time valence
        // first. Attaching the same daughter to a larger administration would
        // change the qualifier's recipient merely through association order.
        if (edge && action.span.start <= edge.sourceStart && edge.sourceEnd <= action.span.end &&
            tokens.every(token => range.start <= token.sourceStart && token.sourceEnd <= range.end) &&
            !action.args.some(argument => argument.role === AdviceArgumentRole.Time && argument.span &&
              argument.span.start < range.end && range.start < argument.span.end)) return null;
      }
      return undefined;
    }
    // Weekday constraints retain their narrower nominal and registered On
    // relation. A day-domain daughter owns its complete governor and predicate
    // extent, so its Time keeps that authored text without a second recognizer.
    let calendarStart = Infinity, calendarEnd = -Infinity, nominalStart = Infinity, nominalEnd = -Infinity;
    if (weekdayArguments) {
      for (const constraint of constraints!) {
        calendarStart = Math.min(calendarStart, constraint.sourceRange.start);
        calendarEnd = Math.max(calendarEnd, constraint.sourceRange.end);
        for (const range of constraint.value.sourceRanges ?? [constraint.sourceRange]) {
          nominalStart = Math.min(nominalStart, range.start);
          nominalEnd = Math.max(nominalEnd, range.end);
        }
      }
    } else {
      const range = timeRange ?? activityDay!.localRanges[0];
      if (!timeRange && tokens.some(token => token.sourceStart < range.start || range.end < token.sourceEnd)) return undefined;
      calendarStart = nominalStart = range.start;
      nominalEnd = range.end;
      calendarEnd = timeRange && duration ? duration.end : nominalEnd;
    }
    // In a selected preposed weekday plus daypart both daughters
    // restrict the same negative argument. A narrower meal selector
    // stays directional. Neither daughter supplies a new dose.
    const name = member && weekdays && !restricted && calendarSign.span.end === targetSign.span.start &&
      !conditionTokenSome(calendarSign.tokens, token => token.sourceStart >= nominalStart && token.kind === LexKind.Separator) &&
      schedule?.when?.length === 1 && schedule.sourceRanges?.length &&
      Object.keys(schedule).every(key => key === "dayOfWeek" || key === "when" ||
          key === "sourceRanges" || key === "attachmentClass") ? schedule.when[0] : undefined;
    const family = name && DOSE_TARGET_EVENT_MEMBERS.get(name);
    const part = family && schedule!.sourceRanges!.find(range => range.start >= calendarEnd &&
      range.end === tokens[tokens.length - 1].sourceEnd);
    if (part && name && family && member && !member.target.members && !member.target.quantifier) {
      const weekdayEnd = calendarEnd;
      calendarEnd = nominalEnd = part.end;
      const hours = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(name);
      calendar = { ...calendar, head: { ...calendar.head, schedule: undefined } };
      target = { ...target, valence: { ...target.valence,
          instructionWithholding: target.valence.instructionWithholding!.map(value => {
            if (selectedActionOrigin(value.frame)!== selectedActionOrigin(member.frame)) return value;
            const events = value.target.when;
            if (events?.length && events.some(event => family.indexOf(event) < 0)) return value;
            return { ...value, target: { ...value.target,
              when: events?.length ? [...new Set([...events, name])] : family.slice(),
              ...(hours && !events?.length ? { clockRanges: [hours] } : {}) } };
          }) } };
      constraints = constraints!.map(value => value.sourceRange.end !== weekdayEnd ? value :
        { ...value, sourceRange: { ...value.sourceRange, end: part.end } });
    }
    const span = { start: nominalStart, end: nominalEnd };
    const calendarMarker = calendar.cont.coordinationMarker;
    let choice: { previous: AdviceArgument; argument: AdviceArgument } | undefined;
    // The calendar operands can compose around an already selected Time:
    // Monday OR [Wednesday, Hold ...]. Their OR belongs to that one nominal,
    // not to two Actions or to a conjunction of executable exclusions.
    if (weekdayArguments && member && calendarMarker?.coordination === "disjunction" &&
        calendarMarker.sourceRange && !target.cont.coordinationMarker) {
      const boundary = calendarMarker.sourceRange;
      const owned = target.valence.temporal?.constraints;
      const previous = selectedActionWeekdayTime(action, owned, occurrences);
      const selected = target.cont.clinicalAdjunct;
      const selectedRange = selected?.conditionTarget?.sourceActionRanges;
      if (previous?.span && owned &&
          (span.end <= boundary.start && boundary.end <= previous.span.start ||
            previous.span.end <= boundary.start && boundary.end <= span.start) &&
          selectedRange?.length === 1 && selectedRange[0].start === action.span.start &&
          selectedRange[0].end === action.span.end &&
          Object.keys(selected!).every(key =>
            key === "conditionTarget" || key === "localRanges" || key === "evidence") &&
          selected!.localRanges.every(range => owned.some(value =>
            value.sourceRange.start === range.start && value.sourceRange.end === range.end)) &&
          conditionTokenEvery(calendarSign.tokens, token =>
            boundary.start <= token.sourceStart && token.sourceEnd <= boundary.end ||
            constraints!.some(value =>
              value.sourceRange.start <= token.sourceStart && token.sourceEnd <= value.sourceRange.end))) {
        const complete = { start: Math.min(span.start, previous.span.start),
          end: Math.max(span.end, previous.span.end) };
        choice = { previous, argument: { role: AdviceArgumentRole.Time, relation: AdviceRelation.On,
          span: complete, text: context.sourceText?.(complete.start, complete.end) ??
            conditionTokenFilter(new JoinedVector(calendarSign.tokens, targetSign.tokens), token => complete.start <= token.sourceStart && token.sourceEnd <= complete.end)
              .sort((a, b) => a.sourceStart - b.sourceStart).map(token => token.original).join(" ") } };
      }
    }
    const existing = action.args.filter(argument => argument.role === AdviceArgumentRole.Time && argument.span &&
      argument.span.start < span.end && span.start < argument.span.end);
    // A partial weekday cannot discharge a longer authored Time complement.
    // The complete selected calendar reuses that exact argument identity.
    if (existing.some(argument => argument.span!.start < span.start || span.end < argument.span!.end)) return undefined;
    // A registered day constituent owns its whole governor; preserve that
    // complete Time phrase rather than add another point-time preposition.
    let argument = point ? anchored ? anchored.arguments![0] :
      { ...eventPoint!, relation: AdviceRelation.On } : existing[0];
    if (limits) {
      const text = context.sourceText?.(span.start, span.end) ?? tokens.map(t => t.original).join(" ");
      argument = selectedCalendarArgument(context, action, {
        role: AdviceArgumentRole.Time, span, text, authoredPhrase: true, clockAlternatives: limits
      });
    }
    if (course && schedule) {
      const text = context.sourceText?.(course.start, course.end) ?? tokens.map(token => token.original).join(" ");
      argument = selectedCalendarArgument(context, action, procedureDuration(schedule, course, text, courseBound?.relation));
    }
    if (elapsed && measure) {
      const nominal = { start: conditionInputToken(calendarSign.tokens, 1)!.sourceStart, end: span.end };
      argument = { role: AdviceArgumentRole.Duration, span: nominal, relation: elapsed.relation,
        quantity: measure, normalized: String(measure.value) + " " + measure.unit,
        text: context.sourceText?.(nominal.start, nominal.end) ?? tokens.slice(1).map(t => t.original).join(" ") };
    }
    if (!argument) {
      const text = context.sourceText?.(span.start, span.end) ??
        tokens.filter(token => span.start <= token.sourceStart && token.sourceEnd <= span.end)
          .map(token => token.original).join(" ");
      const labels = count && occurrenceCountLabels(count);
      const selected: AdviceArgument | undefined = count && labels
        ? { role: AdviceArgumentRole.Time, text, span, authoredPhrase: true, quantity: { value: count },
          i18n: labels, normalized: labels.en }
        : timeRange ? selectedCadenceTimeArgument(calendar, span, action.args, text) : undefined;
      // A locale token can express a complete coded cadence with wording
      // different from its display label. Never translate an unowned suffix.
      if (selected?.coding?.code && selected.coding.code === selected.normalized &&
          !matchesCadenceArgument(selected.coding.code, text.toLowerCase()) &&
          tokens.some(t => t.canonical && t.canonical !== t.lower &&
            t.sourceStart === span.start && t.sourceEnd === span.end)) {
        const labels = cadenceArgumentLabels(selected.coding.code);
        if (labels) selected.i18n = labels;
      }
      // A selected weekday keeps its canonical day on the Time argument
      // alongside the source wording, in either order with a Clock.
      const days = weekdays && constraints!.length === 1 ? constraints![0].value.dayOfWeek : undefined;
      argument = selected
        ? selected.normalized ? selected : { ...selected, authoredPhrase: true }
        : { role: AdviceArgumentRole.Time, span, text,
            ...(days?.length === 1 ? { normalized: days[0],
              ...(selector ? { authoredPhrase: true as const, i18n: recurringWeekdayLabels(days) } : {}) } : {}),
            ...(weekdays ? { relation: AdviceRelation.On } : { authoredPhrase: true as const }) };
      argument = selectedCalendarArgument(context, action, argument);
    }
    if (restricted && anchored) {
      calendarStart = Math.min(calendarStart, anchored.sourceRange.start);
      calendarEnd = Math.max(calendarEnd, anchored.sourceRange.end);
    }
    const source = { start: Math.min(action.span.start, calendarStart), end: Math.max(action.span.end, calendarEnd) };
    let selectedSourceText = context.sourceText?.(source.start, source.end);
    if (selectedSourceText === undefined || selectedSourceText === null) {
      const calendarText = tokens.filter(token => calendarStart <= token.sourceStart && token.sourceEnd <= calendarEnd)
        .map(token => token.original).join(" ");
      selectedSourceText = calendarStart < action.span.start
        ? calendarText + " " + action.sourceText
        : action.sourceText + " " + calendarText;
    }
    if (choice && context.sourceText?.(source.start, source.end) == null) {
      selectedSourceText = conditionTokenFilter(new JoinedVector(calendarSign.tokens, targetSign.tokens), token => source.start <= token.sourceStart && token.sourceEnd <= source.end)
        .sort((a, b) => a.sourceStart - b.sourceStart).map(token => token.original).join(" ");
    }
    let args = choice ? action.args.map(value => value === choice!.previous ? choice!.argument : value)
      : existing.length ? action.args : [...action.args, argument];
    // The Event restricts the cadence in either surface order. Keep
    // its governor and any selected offset together on the Event.
    const event = recurrence && (localObject ? action.args.find(repeatCadenceAdjunct) :
      independent && procedureObjectHead(action) && action.args.find(isLocalRepeatEvent));
    if (localObject && recurrence && (event || action.args.some(repeatCourse))) {
      if (duration && action.args.some(repeatCourse)) return;
      const nominal = repeatCadenceNominal(action)!;
      args = [nominal, argument];
      for (const arg of action.args) if (arg !== nominal) args.push(arg);
    } else if (event && !existing.length) {
      args = action.args.slice();
      args.splice(args.indexOf(event), 0, argument);
    }
    if (internal && !existing.length) {
      args = action.args.slice();
      args.splice(args.findIndex(arg => arg.span && span.end <= arg.span.start), 0, argument);
    }
    if (restricted && anchored) {
      const points = anchored.arguments!;
      args = point ? action.args.concat(points) : anchored.sourceRange.end <= span.start
        ? action.args.concat(points, argument) : args.concat(points);
    }
    if (timeRange && duration && schedule && !course) {
      const text = context.sourceText?.(duration.start, duration.end) ??
        tokens.filter(t => duration.start <= t.sourceStart && t.sourceEnd <= duration.end).map(t => t.original).join(" ");
      args = [...args, selectedCalendarArgument(context, action,
        procedureDuration(schedule, duration, text, temporal?.durations?.[0].relation))];
    }
    let frame = refineSelectedAction(context, action, { predicate: member?.frame.predicate ?? action.predicate,
      ...(elapsed ? { relation: elapsed.relation } :
        event && event.relation === action.relation ? { relation: undefined } : {}),
      args, span: source, sourceText: selectedSourceText });
    const modal = timeRange && modalRepeat(frame);
    if ((modal || guard || indicated) && action.args.length)
      frame = selectedRepeatAmount(frame, targetSign, context, argument) ?? frame;
    if (guard) target = extendActionCondition(target, guard, frame);
    const replace = (value: AdviceFrame) => occurrences.current(value) === action ? frame : value;
    // The actual preposed calendar has filled this head's Time valence. Its
    // terminal comma is grammatical provenance, not a remaining Then/AND.
    const delimiter = calendarSign.span.end === targetSign.span.start && span.end <= action.span.start &&
      conditionTokenFind(calendarSign.tokens, token => token.index === calendarSign.span.end - 1 && token.original === "," &&
        span.end <= token.sourceStart && token.sourceEnd <= action.span.start);
    const marker = delimiter && calendar.cont.instructionRelationMarkers?.find(value => value.implicit &&
      value.kind === AdviceRelation.Then && value.sourceRange.start === delimiter.sourceStart &&
      value.sourceRange.end === delimiter.sourceEnd);
    const coordination = calendar.cont.coordinationMarker;
    const content = marker ? { ...calendar.cont,
      instructionRelationMarkers: calendar.cont.instructionRelationMarkers!.filter(value => value !== marker),
      coordinationMarker: coordination?.implicit && coordination.sourceRange?.start === marker.sourceRange.start &&
        coordination.sourceRange.end === marker.sourceRange.end ? undefined : coordination } : calendar.cont;
    // A generated independent manner row is the projection of its own
    // nominal daughter. The completed Action now carries that same Manner
    // and the new Time. Discharge that row by identity, as for a Method.
    const manner = independent && action.predicate.semanticClass === "prepare" && target.valence.instructionManners?.find(m =>
      m.frame === action && m.instruction.attachment === "independent" &&
      (!m.instruction.coding || m.instruction.coding.code === m.argument.coding?.code &&
        m.instruction.coding.system === m.argument.coding?.system) &&
      m.instruction.frames?.length === 1 && m.instruction.frames[0] === action &&
      frame.args.indexOf(m.argument) >= 0 && (target.valence.instructions?.indexOf(m.instruction) ?? -1) >= 0);
    if (manner) {
      const manners = target.valence.instructionManners!.filter(m => m !== manner);
      const rows = target.valence.instructions!.filter(row => row !== manner.instruction);
      target = { ...target, valence: { ...target.valence,
        instructionManners: manners.length ? manners : undefined,
        instructions: rows.length ? rows : undefined } };
    }
    // A weekday already bound to this occurrence must follow that
    // occurrence as its Time closes. It is still one restriction.
    const previous = incomplete && target.cont.clinicalAdjunct?.conditionTarget;
    if (previous && previous.sourceActionRanges?.length === 1 &&
        previous.sourceActionRanges[0].start === action.span.start &&
        previous.sourceActionRanges[0].end === action.span.end &&
        target.valence.temporal?.constraints?.some(c => c.owner === action && c.selectedScope === "procedure"))
      target = { ...target, cont: { ...target.cont, clinicalAdjunct: { ...target.cont.clinicalAdjunct!,
        conditionTarget: { ...previous, incompleteClockWindow: true, sourceActionRanges: [frame.span] } } } };
    if (restricted)
      target = publishSelectedActionOccurrences(target, target.head.method, actions.map(replace));
    // The recurrence alone cannot select a dose. Once the selected
    // withholding head also owns a weekday, retain its measured selector
    // for the ordinary calendar recipient agreement. A further Time
    // belongs to that same restriction. A weekday cannot discard its
    // unresolved positions and select the entire day instead.
    const limit = direction && anchored?.arguments?.length === 1 && anchored.arguments[0].normalized
      ? { relation: direction, time: anchored.arguments[0].normalized,
        ...(anchored.arguments[0].quantity ? { quantity: anchored.arguments[0].quantity } : {}) } : undefined;
    const cadence = restricted && (weekdays || limit) && !alternatives && action.args.find(isCadenceArgument);
    const measured = cadence && target.valence.instructionWithholding?.find(value =>
      selectedActionOrigin(value.frame) === selectedActionOrigin(frame) &&
      value.target.dose && (!value.requiresNegation || value.targetComplete) &&
      !action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg !== cadence &&
        !((value.target.clockWindow || value.target.incompleteClockWindow) && value.clockWindowRange &&
          arg.span?.start === value.clockWindowRange.start &&
          arg.span.end === value.clockWindowRange.end)));
    // The two daughters select one measured target in either order. A
    // previous weekday on that same occurrence will be projected again
    // by selectedWithholdingCalendar with the complete interval.
    const weekday = target.cont.clinicalAdjunct;
    const day = weekday?.conditionTarget;
    const priorDay = window && weekday && day?.excludedWeekdays?.length && !day.condition && !day.members &&
      !weekday.condition && !weekday.programBoundary && weekday.evidence.every(e => e.kind === "calendar-exclusion") &&
      day.sourceActionRanges?.length === 1 && day.sourceActionRanges[0].start === action.span.start &&
      day.sourceActionRanges[0].end === action.span.end && weekday.localRanges.length &&
      weekday.localRanges.every(range => target.valence.temporal?.constraints?.some(c =>
        c.value.dayOfWeek && c.owner && selectedActionOrigin(c.owner) === selectedActionOrigin(action!) &&
        c.sourceRange.start === range.start && c.sourceRange.end === range.end));
    const bounded = window && member?.target.dose && !member.target.clockWindow && !member.target.timeOfDay &&
      !member.target.members && !member.target.hasUnconsumedSource && !member.target.durationBounded &&
      !action.args.some(arg => arg.role === AdviceArgumentRole.Time && !isCadenceArgument(arg) &&
        !(priorDay && arg.span && weekday.localRanges.some(range =>
          range.start <= arg.span!.start && arg.span!.end <= range.end)));
    const bound = (modal || elapsed && guard) && target.head.dose?.actionBinding;
    // Publish the completed Repeat to its own dose binding. A provider
    // can license an Amount without licensing a second scheduled dose.
    if (bound && occurrences.current(bound.frame) === action)
      target = publishSelectedActionOccurrences(target, target.head.method, actions.map(replace));
    return {
      target: { ...target,
        ...(choice || bounded && priorDay ? { cont: { ...target.cont, clinicalAdjunct: undefined } } : {}),
        valence: { ...target.valence,
        ...(choice ? { temporal: { ...target.valence.temporal,
          constraints: target.valence.temporal!.constraints!.map(value => ({ ...value, owner: frame })) } } : {}),
        instructionActions: target.valence.instructionActions!.map(replace),
        instructionDirectives: target.valence.instructionDirectives?.map(value => {
          if (occurrences.current(value.frame)!== action) return value;
          // The actual Day daughter has filled this directive's Time valence.
          // Publish its current frame and owned complement together, preserving
          // a separately selected complement already carried by the directive.
          return { ...value, frame, ...(!member && activityDay && !value.complementSource
            ? { complementSource: activityDay.localRanges[0] } : {}) };
        }),
        instructionWithholding: target.valence.instructionWithholding?.map(value =>
          (choice ? occurrences.current(value.frame) === action
            : selectedActionOrigin(value.frame) === selectedActionOrigin(frame))
            ? preposed && restricted ? { ...value, frame,
                target: { ...value.target, timeOfDay: schedule!.timeOfDay!.slice() } }
              : bounded && window ? { ...value, frame, adviceOnly: undefined, clockWindowRange: window.sourceRange,
                  target: { ...value.target, clockWindow: window.value.clockWindow } }
              : incomplete && restricted && value.target.dose && (value.targetComplete || pendingOwner !== owner) ?
                { ...value, frame, clockWindowRange: incomplete, adviceOnly: undefined,
                  target: { ...value.target, incompleteClockWindow: true as const } }
              : measured === value ? { ...value, frame, adviceOnly: undefined,
                 ...(limit ? { target: { ...value.target, clockLimit: limit } }
                   : anchored ? { target: { ...value.target, timeOfDay: anchored.values.slice() } } : {}) }
              : { ...value, frame, ...(choice || timeRange || restricted ? { adviceOnly: true as const } : {}) } : value),
        instructions: target.valence.instructions?.map(value => {
          if (!value.frames) return value;
          const frames = value.frames.map(replace);
          // This constructor owns the newly completed Time and source extent.
          // Explicit translations/coding retain their existing authority.
          if ((choice || timeRange) && frames.length === 1 && frames[0] === frame && !value.i18n &&
              (!value.coding || timeRange && !member && (value.text === action!.sourceText ||
                localizedStockHead(value, action!.sourceText, context.sourceLocale))))
            return { ...value, frames, text: frame.sourceText, evidence: [...value.evidence ?? [], {
              rule: elapsed ? "hpsg.cx.guarded-action-interval"
                : !timeRange ? "hpsg.cx.calendar-choice-time"
                : independent ? "hpsg.cx.independent-action-time"
                : modalRepeat(action!) ? "hpsg.cx.modal-action-time" : "hpsg.cx.prohibited-action-time",
              lexicalCategory: "instruction" as const,
              spans: [{ ...frame.span, text: frame.sourceText }]
            }] };
          // The lexical Event row is shared with its own selected
          // daughter. Preserve that identity when its frame stays local.
          if (frames.length === 1 && frames[0] === value.frames[0]) return value;
          return { ...value, frames };
        }) } },
      calendar: window && !activity
        ? { ...calendar, valence: { ...calendar.valence, temporal: { ...temporal,
          constraints: [{ ...window, owner: frame, selectedScope: "procedure" as const }] } } }
        : timeRange || restricted && !measured
        ? { ...calendar, head: { ...calendar.head, schedule: undefined },
          ...((dated || alternatives || preposed) && calendarMarker ? { cont: { ...content, coordinationMarker: undefined } } : {}),
          valence: { ...calendar.valence,
            // A selected weekday list is one Time argument but may carry several
            // lexical days. Keep the typed daughter and its exact owner instead
            // of requiring consumers to identify the list by its wording.
            temporal: weekdays && !member && procedureObjectHead(action) ? {
              constraints: constraints!.map(value => ({ ...value, owner: frame, argument, selectedScope: "procedure" as const }))
            } : undefined,
            ...(incomplete ? { instructions: undefined } : {}),
            ...(elapsed ? { relativeInterval: undefined } : {}) } }
        : weekdays
        ? { ...calendar, cont: choice ? { ...content, coordinationMarker: undefined } : content,
          valence: { ...calendar.valence, temporal: { ...calendar.valence.temporal,
          constraints: constraints!.map(value => ({ ...value, owner: frame, selectedScope: "procedure" as const })) } } }
        : { ...calendar, cont: member ? content : { ...content,
          // The original Day predicate remains on the selected lexical daughter.
          // Its complete source now belongs to this local Time argument; it has
          // no independently selected medication recipient.
          clinicalAdjunct: { ...activityDay!, condition: undefined, calendarDayCondition: undefined } } }
    };
  };
  const rightCalendar = bind(left, right, leftSynsem, rightSynsem);
  if (rightCalendar === null) return null;
  if (rightCalendar) return { left: rightCalendar.target, right: rightCalendar.calendar };
  const leftCalendar = bind(right, left, rightSynsem, leftSynsem);
  return leftCalendar === null ? null
    : leftCalendar ? { left: leftCalendar.calendar, right: leftCalendar.target } : undefined;
}

function selectedWithholdingActivityDay(
  target: HpsgSynsem, day: HpsgSynsem
): HpsgSynsem | undefined {
  const adjunct = day.cont.clinicalAdjunct;
  const predicate = adjunct?.calendarDayCondition;
  if (!predicate || !adjunct || adjunct.conditionTarget) return undefined;
  const selected = target.valence.instructionWithholding
    ?.map(member => selectWithholdingTarget(member, target.valence.instructionActions))
    .filter((member): member is HpsgInstructionWithholdingDaughter => Boolean(member))
    .filter(member => member.frame.args.some(argument =>
      argument.role === AdviceArgumentRole.Time && argument.span && adjunct.localRanges.some(range =>
        argument.span!.start <= range.start && range.end <= argument.span!.end ||
        range.start <= argument.span!.start && argument.span!.end <= range.end)));
  if (!selected?.length) return undefined;
  const inverse = predicate.kind === "not" ? predicate.condition : { kind: "not" as const, condition: predicate };
  return { ...day, cont: { ...day.cont, clinicalAdjunct: { ...adjunct,
    condition: inverse, calendarDayCondition: inverse,
    withholding: { antecedent: predicate, frames: selected.map(member => member.frame) },
    conditionTarget: selected.length === 1 ? selected[0].target : { members: selected.map(member => member.target) }
  } } };
}

/** OTHERWISE binds one completed predicate from its actual opposite daughter. */
export function selectAlternativeCondition(
  marker: HpsgInstructionConditionDaughter,
  candidates: readonly HpsgClosedInstructionCondition[] | undefined
): HpsgInstructionConditionDaughter | undefined {
  if (!marker.alternative || marker.predicate) return undefined;
  let antecedent: HpsgClosedInstructionCondition | undefined;
  for (const candidate of candidates ?? []) {
    const end = Math.max(candidate.sourceEnd, candidate.targetEnd);
    if (candidate.predicate && candidate.clinicalCondition && end <= marker.sourceStart &&
        (!antecedent || Math.max(antecedent.sourceEnd, antecedent.targetEnd) < end)) antecedent = candidate;
  }
  if (!antecedent?.clinicalCondition) return undefined;
  const value = antecedent.clinicalCondition;
  const inverse = value.kind === "not" ? value.condition : { kind: "not" as const, condition: value };
  return { ...marker, antecedent,
    relation: antecedent.relation === AdviceRelation.Unless ? AdviceRelation.If : AdviceRelation.Unless,
    predicate: antecedent.predicate, clinicalCondition: inverse, clinicalGuard: true,
    ...(antecedent.calendarDayCondition ? { calendarDayCondition: inverse } : {}) };
}

/** A completed preparation can share its actual peripheral recipient with
 * the selected administration head. Both owners remain on that same Site;
 * ordinary Site/route unification supplies the license, never the absence of
 * another recipient or the mere presence of a measured dose. */
function shareSelectedEventRecipient(
  method: HpsgMethodFeature | undefined, route: HpsgRouteFeature | undefined,
  site: HpsgSiteFeature | undefined, events: HpsgSynsem["cont"]["eventSelections"],
  context: HpsgUnificationContext
): { route: HpsgRouteFeature; site: HpsgSiteFeature } | undefined {
  if (method?.headClass !== "administration" || method.procedureHead) return undefined;
  let selected: { route: HpsgRouteFeature; site: HpsgSiteFeature } | undefined;
  for (const event of events ?? []) {
    const administration = event.owner;
    if (!administration || !selectedActionOwnsMethod(administration, method)) continue;
    for (const daughter of event.daughters) {
      if (daughter.relation !== "before" && daughter.relation !== "after") continue;
      const inner = daughter.nominal.actionSynsem;
      const recipient = inner?.valence.site, recipientRoute = inner?.head.route;
      const action = inner?.valence.instructionActions?.[0];
      if (!inner?.head.method?.procedureHead || inner.head.dose || !action ||
          !recipient?.range || !recipient.actionOwner || !recipientRoute?.sourceRange ||
          !(recipient.coding || recipient.spatialRelation?.targetCoding) ||
          selectedActionOrigin(recipient.actionOwner) !== selectedActionOrigin(action) ||
          !(recipient.locativeGovernor || action.args.some(argument =>
            argument.role === AdviceArgumentRole.Site && argument.relation &&
            argument.span?.start === recipient.range!.start && argument.span.end === recipient.range!.end)) ||
          recipientRoute.sourceRange.start >= recipient.range.end ||
          recipient.range.start >= recipientRoute.sourceRange.end ||
          !action.args.some(argument => argument.span && argument.span.end <= recipient.range!.start &&
            (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Material ||
              argument.role === AdviceArgumentRole.Substance))) continue;
      const shared: HpsgSiteFeature = { ...recipient, administrationOwner: administration,
        attachmentClass: "administration" };
      const sharedRoute: HpsgRouteFeature = { ...recipientRoute, attachmentClass: "administration" };
      const combinedRoute = mergeRoute(selected?.route ?? route, sharedRoute, context);
      const combinedSite = mergeSite(selected?.site ?? site, shared, context);
      if (!combinedRoute || !combinedSite) continue;
      selected = { route: combinedRoute, site: combinedSite };
    }
  }
  return selected;
}


function excludeConditionAntecedent(
  list: HpsgSynsem["valence"]["instructionConditionAntecedents"],
  excluded: HpsgClosedInstructionCondition | undefined
): HpsgSynsem["valence"]["instructionConditionAntecedents"] {
  if (!list || !excluded) return list;
  const result: HpsgClosedInstructionCondition[] = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] !== excluded) result.push(list[i]);
  }
  return result;
}

function siteOwnsMethod(
  siteCandidate: HpsgSiteFeature | undefined,
  method: HpsgMethodFeature | undefined
): boolean {
  return Boolean(
    method?.sourceRange && siteCandidate?.actionOwner &&
    siteCandidate.actionOwner.span.start <= method.sourceRange.start &&
    method.sourceRange.end <= siteCandidate.actionOwner.span.end
  );
}

/** A procedural Site already selected by an overt argument cannot move
 * across an independent head. Keep provisional, material and application
 * readings open, as well as preparation/use pairs with a shared support. */
function independentProcedureSite(source: HpsgConditionInput | NativeUnificationSource,
  meaning: HpsgSynsem | IndependentActionSource): AdviceFrame | undefined {
  const site = "producing" in meaning ? meaning.site : meaning.valence.site, owner = site?.actionOwner;
  const head = meaning.head;
  if (!owner || !site.range || site.attachmentClass !== "procedure" || site.administrationOwner ||
      siteOwnsMethod(site, head.method) || head.method?.applicationVerb ||
      head.dose?.actionBinding?.preparation) return;
  const first = "synsem" in source ? conditionInputToken(source.tokens, 0) : source.firstToken;
  const last = "synsem" in source ? conditionInputToken(source.tokens, source.tokens.length - 1) : source.lastToken;
  if (!first || !last || owner.span.start < first.sourceStart || owner.span.end > last.sourceEnd) return;
  if ("producing" in meaning) {
    // Only retained coordinate/leading meaning has no opaque or nonlocal scope.
    // The original Event index distinguishes the current Action from a stored
    // Site owner that still names a predecessor with the same lexical origin.
    if (!sourceHasAction(meaning, owner)) return;
  } else if (!meaning.valence.instructionActions ||
      selectedActionOccurrences(meaning.valence.instructionActions).current(owner) !== owner ||
      meaning.nonlocal?.scopeRequirements?.length || meaning.cont.scopedAdministrations?.length ||
      meaning.valence.opaqueInstruction) return;
  for (const argument of owner.args) {
    if (argument.role === AdviceArgumentRole.Site && argument.span &&
        argument.span.start <= site.range.start && argument.span.end >= site.range.end) return owner;
  }
}

/** Admit a native sequence of two locally closed Sites. Each selected
 * Site is a typed argument of its own Action, not a global recipient. */
function closedSequenceSites(a: HpsgSynsem, b: HpsgSynsem,
  left: HpsgSynsem["valence"]["site"], right: HpsgSynsem["valence"]["site"]): boolean {
  const x = left?.actionOwner, y = right?.actionOwner;
  const aActions = a.valence.instructionActions, bActions = b.valence.instructionActions;
  if (!x || !y || x.span.end > y.span.start || !aActions || !bActions ||
      selectedActionOccurrences(aActions).current(x) !== x || selectedActionOccurrences(bActions).current(y) !== y ||
      a.head.dose || b.head.dose || a.head.method || b.head.method || a.head.schedule || b.head.schedule ||
      a.valence.prn || b.valence.prn || a.valence.instructionCondition || b.valence.instructionCondition ||
      a.valence.instructionReferences?.length || b.valence.instructionReferences?.length ||
      a.cont.eventSelections?.length || b.cont.eventSelections?.length ||
      a.cont.scopedAdministrations?.length || b.cont.scopedAdministrations?.length ||
      a.nonlocal?.scopeRequirements?.length || b.nonlocal?.scopeRequirements?.length) return false;
  const markers = a.cont.instructionRelationMarkers ?? b.cont.instructionRelationMarkers;
  if (markers?.length !== 1 || markers[0].kind !== AdviceRelation.Then ||
      markers[0].sourceRange.start < aActions[aActions.length-1].span.end ||
      markers[0].sourceRange.end > bActions[0].span.start) return false;
  function owned(site: NonNullable<typeof left>, frame: AdviceFrame): boolean {
    const range = site.range;
    if (site.attachmentClass !== "procedure" || !range || site.treatmentLocus || site.restrictions?.length ||
        site.administrationOwner || site.destination || site.coordination || site.distributive ||
        site.administrationTargetCount || site.lateralComplement || site.lateralComplementRequired ||
        frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality) return false;
    return selectsProcedureSiteArgument(frame, site, range.end);
  }
  return owned(left!, x) && owned(right!, y);
}

export function groundedProcedureSite(source: HpsgSynsem | IndependentActionSource, site: HpsgSiteFeature): boolean {
  const frame = site.actionOwner;
  return !!frame && !frame.polarity && !frame.modality && frame.force === AdviceForce.Sequence &&
    groundedOwnedProcedureSite(source, site, frame);
}

function groundedOwnedProcedureSite(source: HpsgSynsem | IndependentActionSource,
  site: HpsgSiteFeature, frame: AdviceFrame): boolean {
  if (source.head.method || source.head.dose ||
      source.head.schedule && source.head.schedule.attachmentClass !== "procedure" ||
      !("producing" in source) && (source.valence.prn || source.valence.instructionCondition ||
        source.valence.instructionReferences?.length || source.cont.scopedAdministrations?.length || source.nonlocal?.scopeRequirements?.length) ||
      site.attachmentClass !== "procedure" || site.administrationOwner || site.destination ||
      site.coordination || site.distributive || site.lateralComplement || site.lateralComplementRequired ||
      site.administrationTargetCount || site.restrictions?.length || site.spatialRelation || site.preparationHeads?.length ||
      !sourceHasAction(source, frame)) return false;
  return selectsProcedureSiteArgument(frame, site);
}

/** The pending Site and the completed procedure must agree on the
 * entire selected nominal, including any article, and its coding. */
export function selectsProcedureSiteArgument(frame: AdviceFrame, site: HpsgSiteFeature, end?: number): boolean {
  const range = site.nominalRange ?? site.range;
  if (!range) return false;
  for (const arg of frame.args) if (arg.role === AdviceArgumentRole.Site && arg.span?.start === range.start &&
    arg.span.end === (end ?? range.end) && sameCoding(arg.coding, site.coding)) return true;
  return false;
}

/** A selected Site followed by the same Action's intrinsic Duration
 * closes an unmeasured step. An independent clock, guard or administration
 * still needs its own attachment. */
export function elapsedSiteProcedure(s: HpsgSynsem): AdviceFrame | undefined {
  const site = s.valence.site;
  if (!site?.actionOwner || s.head.schedule || s.cont.guard || s.valence.instructionConditionAntecedents?.length) return;
  const action = durationProcedure(s);
  if (!action || action !== site.actionOwner || action.args.length !== 2 ||
      action.args[1] !== selectedActionLocalDuration(action) || !groundedProcedureSite(s, site)) return;
  return action;
}

/** A Site grounded in its own Action is local to that conjunct.
 * An overt later Action with its own Site cannot continue the earlier
 * treatment locus (continuingTreatmentAction requires an unlocated step).
 * A subsequent application may still select the latter original Site. */
function independentlyGroundedProcedureSites(a: HpsgSynsem | IndependentActionSource,
  b: HpsgSynsem | IndependentActionSource): boolean {
  const first = "producing" in a ? a.site : a.valence.site;
  const second = "producing" in b ? b.site : b.valence.site;
  if (!first?.actionOwner || !second?.actionOwner) return false;
  const mark = ("producing" in a ? a.incoming : a.cont.coordinationMarker) ??
    ("producing" in b ? b.incoming : b.cont.coordinationMarker);
  const link = mark?.sourceRange;
  if (!link || mark.implicit ||
      first.actionOwner.span.end > link.start || second.actionOwner.span.start < link.end ||
      selectedActionOrigin(first.actionOwner) === selectedActionOrigin(second.actionOwner)) return false;
  const x = first.actionOwner, y = second.actionOwner;
  if (x.polarity === AdvicePolarity.Negate && y.polarity === AdvicePolarity.Negate &&
      x.force === AdviceForce.Warning && y.force === AdviceForce.Warning)
    // Scope has already selected both negative owners. Their local Site
    // arguments survive on the Actions, not as one shared treatment Site.
    return groundedOwnedProcedureSite(a, first, x) && groundedOwnedProcedureSite(b, second, y);
  return groundedProcedureSite(a, first) && groundedProcedureSite(b, second);
}

/** With two distinct actual owners, unifySelectedSite needs a Method
 * governed by one of them. Only exclude disjoint closed projections. */
export function incompatibleProcedureSites(
  left: HpsgConditionInput | NativeUnificationSource, right: HpsgConditionInput | NativeUnificationSource
): boolean {
  const leftMeaning = "synsem" in left ? left.synsem : nativeSourceMeaning(left);
  // The declared sparse procedure equation has no Site column to conflict.
  if ("procedure" in leftMeaning) return false;
  const leftSite = "producing" in leftMeaning ? leftMeaning.site : leftMeaning.valence.site;
  if (!leftSite) return false;
  const rightMeaning = "synsem" in right ? right.synsem : nativeSourceMeaning(right);
  if ("procedure" in rightMeaning) return false;
  const rightSite = "producing" in rightMeaning ? rightMeaning.site : rightMeaning.valence.site;
  if (!rightSite) return false;
  const a = independentProcedureSite(left, leftMeaning);
  if (!a) return false;
  const b = independentProcedureSite(right, rightMeaning);
  if (!b) return false;
  // Retained coordinate/leading meaning has an owned Event per Action, which
  // excludes closedSequenceSites. Every actual semantic source keeps the full
  // original sequence equation, including its Condition and Method fields.
  return !(!("producing" in leftMeaning) && !("producing" in rightMeaning) &&
      closedSequenceSites(leftMeaning, rightMeaning, leftSite, rightSite) ||
      independentlyGroundedProcedureSites(leftMeaning, rightMeaning)) &&
    a.span.end <= b.span.start && selectedActionOrigin(a) !== selectedActionOrigin(b) &&
    !siteOwnsMethod(leftSite, rightMeaning.head.method) && !siteOwnsMethod(rightSite, leftMeaning.head.method);
}

function bindDurationForSource(
  source: HpsgSynsem, method: HpsgMethodFeature | undefined,
  temporalContext: HpsgSynsem["valence"]["temporal"], dose: HpsgDoseFeature | undefined, asNeeded: boolean
): HpsgScheduleFeature | undefined {
  const durations = source.valence.temporal?.durations;
  if (method?.headClass === "procedure" || !method?.sourceRange || !durations?.length) return source.head.schedule;
  let hasUnscoped = false;
  for (let i = 0; i < durations.length; i++) {
    if (!durations[i].selectedScope) { hasUnscoped = true; break; }
  }
  if (!hasUnscoped) return source.head.schedule;
  return bindAdministrationDuration(source.head.schedule,
    temporalContext ? Object.assign({}, temporalContext, { durations }) : undefined,
    { valence: method.durationValence, end: method.sourceRange.end,
      hasDose: Boolean(dose), asNeeded,
      interval: source.head.schedule?.relativeAdministrationInterval });
}

function selectedDurationKind(
  source: HpsgScheduleFeature | undefined,
  selected: HpsgScheduleFeature | undefined
): "relative-interval" | "duration" {
  return source?.administrationOffsetMinutes !== undefined && selected?.administrationOffsetMinutes === undefined
    ? "relative-interval" : "duration";
}

function markTemporalDurationScope(
  temporal: NonNullable<HpsgSynsem["valence"]["temporal"]>, kind: "relative-interval" | "duration"
): NonNullable<HpsgSynsem["valence"]["temporal"]> {
  return Object.assign({}, temporal, {
    durations: temporal.durations?.map(value =>
      value.kind === kind ? Object.assign({}, value, { selectedScope: "administration" as const }) : value)
  });
}

/** A selected scalar amount and elapsed duration supply a single ratio,
 * whether the method was local or inherited. Ranges never imply a point rate. */
export function applySelectedRuntimeQuantity(
  dose: HpsgDoseFeature | undefined,
  schedule: HpsgScheduleFeature | undefined,
  route: HpsgRouteFeature | undefined
): HpsgDoseFeature | undefined {
  if (dose?.value === undefined || dose.value <= 0 || !dose.unit || dose.range || dose.defaulted ||
      dose.clinicalQuantity || dose.divisionCount !== undefined ||
      schedule?.administrationDuration === undefined || schedule.administrationDuration <= 0 ||
      !schedule.administrationDurationUnit || schedule.administrationDurationMax !== undefined ||
      schedule.administrationDurationRange) return dose;
  const unit = dose.unit;
  const dimension = getUnitCategory(unit);
  if (dimension !== "volume" && !(dimension === "mass" && route?.code === RouteCode["Intravenous route"])) {
    return dose;
  }
  const numerator = { value: dose.value, unit,
    ...(dose.comparator ? { comparator: dose.comparator } : {}) };
  const duration = { value: schedule.administrationDuration, unit: schedule.administrationDurationUnit,
    ...(schedule.administrationDurationComparator ? { comparator: schedule.administrationDurationComparator } : {}) };
  return { ...dose, clinicalQuantity: {
    representation: "dose-with-rate-ratio", status: "resolved",
    numerator: { ...numerator, dimension }, denominators: [{ ...duration, dimension: "time" }],
    projectedDose: numerator, administrationDuration: duration
  } };
}

function applyEventRefinementState(
  eventRefinement: NonNullable<ReturnType<typeof refinedAdministrationSchedule>>,
  eventAnchors: NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"],
  eventSelections: HpsgSynsem["cont"]["eventSelections"]
): {
  eventAnchors: NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"];
  eventSelections: HpsgSynsem["cont"]["eventSelections"];
} {
  let nextAnchors = eventAnchors;
  if (eventAnchors) {
    nextAnchors = eventAnchors.map(anchor => {
      const selected = eventRefinement.anchors.find(value => anchor.event === value.event &&
        anchor.sourceRange.start === value.sourceRange.start && anchor.sourceRange.end === value.sourceRange.end);
      return selected ? { ...anchor, administration: selected.administration } : anchor;
    });
  }
  let nextSelections = eventSelections;
  if (eventRefinement.events?.length && eventSelections) {
    nextSelections = eventSelections.map(event =>
      eventRefinement.changes?.find(change => change.before === event)?.after ?? event);
  }
  return { eventAnchors: nextAnchors, eventSelections: nextSelections };
}

function applyDividedDoseAndSchedule(
  dose: HpsgDoseFeature | undefined,
  schedule: HpsgScheduleFeature | undefined,
  leftDose: HpsgDoseFeature | undefined,
  rightDose: HpsgDoseFeature | undefined
): { dose: HpsgDoseFeature | undefined; schedule: HpsgScheduleFeature | undefined } | undefined {
  const quantity = dose?.clinicalQuantity;
  const hasDivisionPeriod = dose?.divisionCount !== undefined && schedule &&
    (schedule.frequency ?? 1) === 1 && schedule.period !== undefined && schedule.periodUnit;
  if (dose?.divisionCount !== undefined && quantity?.dividedDoseCount !== dose.divisionCount &&
      (!quantity || (quantity.representation === "dose" && quantity.status === "resolved" &&
        !quantity.denominators.some(term => term.dimension === "time"))) &&
      (dose.value !== undefined || dose.range !== undefined) && dose.unit &&
      schedule && (hasDivisionPeriod || schedule.administrationDurationRange)) {
    const divisionCount = dose.divisionCount;
    const periodTerms = hasDivisionPeriod ? [{
      value: schedule.period!, unit: schedule.periodUnit!, dimension: "time" as const
    }] : [];
    const category = getUnitCategory(dose.unit);
    const dimension: HpsgClinicalQuantityDimension = category === "other"
      ? (dose.unit === "[iU]" ? "biologic-activity" : "administration-unit") : category;
    if (dose.value !== undefined) {
      const projectedDose = { value: dose.value / dose.divisionCount, unit: dose.unit,
        ...(dose.comparator ? { comparator: dose.comparator } : {}) };
      dose = { ...dose, value: projectedDose.value, clinicalQuantity: {
        ...quantity,
        representation: "dose", status: "resolved",
        numerator: quantity?.numerator ?? { value: dose.value, unit: dose.unit, dimension,
          ...(dose.comparator ? { comparator: dose.comparator } : {}) },
        denominators: [...(quantity?.denominators ?? []), ...periodTerms],
        ...(hasDivisionPeriod ? { dailyTotal: true } : {}),
        ...dividedCarrierVolumes(quantity, divisionCount),
        dividedDoseCount: divisionCount, projectedDose
      } };
    } else if (dose.range) {
      dose = { ...dose, range: divideDoseRange(dose.range, divisionCount), divisionCount: undefined,
        ...(quantity || schedule.administrationDurationRange ? { clinicalQuantity: {
          ...quantity, representation: "dose", status: "resolved",
          numerator: quantity?.numerator ?? { range: dose.range, unit: dose.unit, dimension },
          denominators: [...(quantity?.denominators ?? []), ...periodTerms],
          ...(hasDivisionPeriod ? { dailyTotal: true } : {}),
          ...dividedCarrierVolumes(quantity, divisionCount), dividedDoseCount: divisionCount
        } } : {})
      };
    }
    if (hasDivisionPeriod) schedule = dividedFrequency(schedule, divisionCount);
  }
  if ((dose?.clinicalQuantity?.representation === "rate-quantity" ||
       dose?.clinicalQuantity?.representation === "dose-with-rate-ratio" ||
       dose?.clinicalQuantity?.representation === "dose" && dose.clinicalQuantity.status === "resolved" &&
         !dose.clinicalQuantity.denominators.some(term => term.dimension === "time")) &&
      dose.clinicalQuantity.dividedDoseCount !== undefined &&
      (dose.clinicalQuantity.projectedDose || dose.range) && schedule &&
      (schedule.frequency ?? 1) === 1 && schedule.period !== undefined && schedule.periodUnit) {
    schedule = dividedFrequency(schedule, dose.clinicalQuantity.dividedDoseCount);
  }
  const dividedQuantity = dose?.clinicalQuantity;
  const periodTotal = dividedQuantity?.representation === "dose" ? dividedQuantity
    : leftDose?.clinicalQuantity?.representation === "dose" ? leftDose.clinicalQuantity
    : rightDose?.clinicalQuantity?.representation === "dose" ? rightDose.clinicalQuantity : undefined;
  if (dividedQuantity?.dividedDoseCount !== undefined && periodTotal) {
    const period = periodTotal.denominators.find(term => term.dimension === "time");
    if (period) {
      const dividedSchedule = {
        frequency: dividedQuantity.dividedDoseCount,
        period: period.value,
        periodUnit: period.unit as HpsgScheduleFeature["periodUnit"]
      };
      const combined = mergeSchedule(schedule, dividedSchedule);
      if (!combined && schedule) return undefined;
      schedule = combined;
    }
  }
  return { dose, schedule };
}

function withholdingOccurrence(frame: AdviceFrame, attachment: HpsgInstructionFeature["attachment"] = "independent"):
  Pick<HpsgInstructionFeature, "attachment" | "evidence"> {
  return { attachment, evidence: [{
    rule: "hpsg.cx.medication-withholding", lexicalCategory: "instruction",
    spans: [{ ...frame.span, text: frame.sourceText }]
  }] };
}

function applySelectedWithholdingUpdate(
  selectedWithholding: readonly AdviceFrame[],
  instructionActions: HpsgSynsem["valence"]["instructionActions"],
  rows: HpsgSynsem["valence"]["instructions"]
): {
  actions: HpsgSynsem["valence"]["instructionActions"];
  instructions: HpsgSynsem["valence"]["instructions"];
} {
  const selectedOccurrences = selectedActionOccurrences(selectedWithholding);
  const actions = instructionActions?.map(action => selectedOccurrences.current(action) ?? action);
  let instructions = rows;
  let selectedRows: typeof rows;
  if (rows) for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row.frames?.length) continue;
    let frames: AdviceFrame[] | undefined;
    for (let position = 0; position < row.frames.length; position++) {
      const original = row.frames[position];
      const selected = selectedOccurrences.current(original);
      if (selected && selected !== original) (frames ??= row.frames.slice())[position] = selected;
    }
    const currentFrames = frames ?? row.frames;
    // The selected constructor, not a repeated text search, owns this row's
    // complete occurrence. Retain independent translations, coding and evidence.
    const completeSelectedRow = row.frames.length === 1 && row.evidence === undefined &&
      !row.coding && !row.i18n && selectedOccurrences.current(row.frames[0]) === currentFrames[0] &&
      row.text === row.frames[0].sourceText && row.text === currentFrames[0].sourceText;
    if (frames || completeSelectedRow) (selectedRows ??= rows.slice())[index] = {
      ...row, frames: currentFrames,
      ...(completeSelectedRow ? withholdingOccurrence(currentFrames[0], row.attachment) : {})
    };
  }
  if (selectedRows) instructions = selectedRows;
  for (const frame of selectedWithholding) {
    if (!instructions?.some(instruction => instruction.frames?.some(selected =>
        selectedOccurrences.current(selected) === frame))) {
      instructions = mergeInstructions(instructions, [{
        text: frame.sourceText, frames: [frame], ...withholdingOccurrence(frame)
      }]);
    }
  }
  return { actions, instructions };
}

// A delimiter before an independent withholding predicate separates
// actions. Its sole weekday belongs to that predicate, not a list of
// administration days on opposite sides of the delimiter.
export function markedWeekdayHold(s: HpsgSynsem): boolean {
  const marker = s.cont.coordinationMarker;
  if (!marker?.implicit || marker.coordination !== "conjunction" || !marker.sourceRange ||
      s.head.dose || s.valence.instructionActions?.length !== 1) return false;
  const action = s.valence.instructionActions[0], days = s.valence.temporal?.constraints;
  const target = s.cont.clinicalAdjunct?.conditionTarget;
  return marker.sourceRange.end <= action.span.start && action.args.length === 1 &&
    action.args[0].role === AdviceArgumentRole.Time && action.args[0].relation === AdviceRelation.On &&
    days?.length === 1 && !!days[0].owner &&
    selectedActionOrigin(days[0].owner) === selectedActionOrigin(action) &&
    !!days[0].value.dayOfWeek?.length && !!target?.excludedWeekdays?.length &&
    !target.dose && !target.condition && !target.members && selectedMedicationCalendarTarget(target, s);
}

function tryCloseWeekdayCoordination(
  leftConstraints: NonNullable<HpsgSynsem["valence"]["temporal"]>["constraints"],
  rightConstraints: NonNullable<HpsgSynsem["valence"]["temporal"]>["constraints"],
  coordinationMarker: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>,
  dose: HpsgDoseFeature | undefined,
  temporalContext: HpsgSynsem["valence"]["temporal"]
): "keep" | "reject" | "close" | "close-implicit" {
  const calendarJoin = coordinationMarker.sourceRange;
  if (!calendarJoin || coordinationMarker.coordination !== "conjunction" ||
      !leftConstraints?.length || !rightConstraints?.length) return "keep";
  const leftDays = leftConstraints.filter(value => value.value.dayOfWeek?.length);
  if (!leftDays.length) return "keep";
  const rightDays = rightConstraints.filter(value => value.value.dayOfWeek?.length);
  if (!rightDays.length) return "keep";
  if (!leftDays.every(value => value.sourceRange.end <= calendarJoin.start) ||
      !rightDays.every(value => calendarJoin.end <= value.sourceRange.start)) return "keep";
  const owner = leftDays[0].owner, scope = leftDays[0].selectedScope;
  const calendarDays = [...leftDays, ...rightDays];
  if (calendarDays.some(value => value.selectedScope !== scope ||
      (value.owner ? selectedActionOrigin(value.owner) : undefined) !==
        (owner ? selectedActionOrigin(owner) : undefined))) return "reject";
  const interveningAmount = dose && dose.attachmentClass !== "procedure" &&
    temporalContext?.doseRanges?.some(range =>
      calendarDays.some(day => day.sourceRange.end <= range.start) &&
      calendarDays.some(day => range.end <= day.sourceRange.start));
  if (interveningAmount) return "keep";
  return coordinationMarker.implicit ? "close-implicit" : "close";
}

function removeClosedTemporalDelimiter(
  markers: HpsgSynsem["cont"]["instructionRelationMarkers"],
  delimiter: TextRange
): HpsgSynsem["cont"]["instructionRelationMarkers"] {
  const remaining = markers?.filter(marker =>
    !(marker.implicit && marker.kind === AdviceRelation.Then &&
      marker.sourceRange.start === delimiter.start &&
      marker.sourceRange.end === delimiter.end));
  return remaining?.length ? remaining : undefined;
}

// Native values are immutable after construction. Empty nonlocal records carry
// no daughter, owner or source identity and can share one construction shell.
const EMPTY_UNIFIED_NONLOCAL: NonNullable<HpsgSynsem["nonlocal"]> = { scopeRequirements: undefined };

interface UnifiedPreChecks {
  left: HpsgSynsem;
  right: HpsgSynsem;
  instructionCondition: HpsgSynsem["valence"]["instructionCondition"];
  instructionConditionAntecedents: HpsgSynsem["valence"]["instructionConditionAntecedents"];
  instructionWithholding: HpsgSynsem["valence"]["instructionWithholding"];
  instructionReferences: HpsgSynsem["valence"]["instructionReferences"];
}

/** A closed guard selects an actual Amount occurrence. Combining another
 * authored Dose outside that target must use the utterance construction, not
 * collapse both into one conditioned head. Inherited occurrences and a shared
 * target spanning both actual Amounts remain compatible. */
function selectedGuardDoseTargetsCompatible(left: HpsgSynsem, right: HpsgSynsem): boolean {
  if (!left.head.dose || !right.head.dose) return true;
  // A single PRN slot belongs to one measured administration. Combining
  // indications with different selected recipients would license the first
  // dose for either indication and discard the second administration.
  if (left.valence.prn?.enabled && right.valence.prn?.enabled) {
    const a = measuredIndication(left), b = measuredIndication(right);
    if (a && b && selectedActionOrigin(a.frames[0]) !== selectedActionOrigin(b.frames[0])) return false;
  }
  const leftRanges = left.valence.temporal?.doseRanges;
  const rightRanges = right.valence.temporal?.doseRanges;
  if (!leftRanges?.length || !rightRanges?.length) return true;
  const compatible = (owner: HpsgSynsem, own: readonly { start: number; end: number }[],
    other: readonly { start: number; end: number }[]): boolean => {
    if (!owner.cont.clinicalAdjunct?.condition) return true;
    for (const condition of owner.valence.instructionConditionAntecedents ?? []) {
      if (!condition.clinicalGuard || !condition.clinicalCondition ||
          condition.targetStart === undefined || condition.targetEnd === undefined) continue;
      const start = condition.targetStart, end = condition.targetEnd;
      if (!own.some(range => start <= range.start && range.end <= end)) continue;
      for (const range of other)
        if (range.start < start || end < range.end) return false;
    }
    return true;
  };
  return compatible(left, leftRanges, rightRanges) && compatible(right, rightRanges, leftRanges);
}

export function measuredIndication(s: HpsgSynsem): HpsgClosedInstructionCondition | undefined {
  const binding = s.head.dose?.actionBinding, source = s.valence.prn?.sourceRange;
  if (!s.valence.prn?.enabled || !source || !binding || binding.preparation || !binding.argument.span ||
      s.head.method?.headClass !== "administration") return;
  const action = selectedActionOrigin(binding.administration ?? binding.frame);
  for (const guard of s.valence.instructionConditionAntecedents ?? []) {
    const prn = guard.prnReading;
    if (prn?.conditional && prn.enabled && prn.sourceRange?.start === source.start &&
        prn.sourceRange.end === source.end && guard.predicate && !guard.alternative &&
        guard.frames.length === 1 && selectedActionOrigin(guard.frames[0]) === action &&
        guard.targetStart <= binding.argument.span.start && binding.argument.span.end <= guard.targetEnd)
      return guard;
  }
  return;
}

function unifyPreChecksAndConditions(
  left: HpsgSynsem,
  right: HpsgSynsem,
  context: HpsgUnificationContext
): UnifiedPreChecks | undefined {
  const leftDay = selectedWithholdingActivityDay(right, left);
  const rightDay = selectedWithholdingActivityDay(left, right);
  left = leftDay ?? left;
  right = rightDay ?? right;
  if (!selectedGuardDoseTargetsCompatible(left, right)) return undefined;
  if (left.valence.opaqueInstruction && right.valence.opaqueInstruction &&
      left.valence.opaqueInstruction !== right.valence.opaqueInstruction) return undefined;
  if (!selectedPrnTargetCompatible(left, right, context.sourceText) ||
      !selectedPrnTargetCompatible(right, left, context.sourceText)) return undefined;
  const instructionReferences = mergeInstructionReferences(left.valence.instructionReferences, right.valence.instructionReferences);
  let instructionCondition = left.valence.instructionCondition ?? right.valence.instructionCondition;
  if (left.valence.instructionCondition && right.valence.instructionCondition &&
      left.valence.instructionCondition !== right.valence.instructionCondition) return undefined;
  let instructionConditionAntecedents = mergeConditionAntecedents(
    left.valence.instructionConditionAntecedents, right.valence.instructionConditionAntecedents);
  if (instructionCondition?.alternative && !instructionCondition.predicate) {
    const opposite = left.valence.instructionCondition === instructionCondition ? right : left;
    const selected = selectAlternativeCondition(instructionCondition, opposite.valence.instructionConditionAntecedents);
    if (selected) {
      instructionCondition = selected;
      instructionConditionAntecedents = excludeConditionAntecedent(instructionConditionAntecedents, selected.antecedent);
    } else if (left === opposite && right.valence.instructionCondition === instructionCondition &&
        !right.head.method && !right.head.dose && !right.head.schedule && !right.valence.instructionActions?.length &&
        left.head.dose?.actionBinding && left.head.schedule && left.head.method?.headClass === "administration" &&
        !left.cont.clinicalAdjunct?.condition && !left.valence.prn && !left.valence.instructionConditionAntecedents?.length &&
        !left.cont.scopedAdministrations?.length && !left.cont.condition && !left.cont.guard) {
      // The scheduled administration can precede an anaphoric marker without
      // supplying a predicate. Keep that marker open for a separate directive.
      instructionCondition = right.valence.instructionCondition;
    } else if (opposite.valence.instructionActions?.length || opposite.head.dose || opposite.head.method) {
      // Otherwise first selects its already completed antecedent. An action
      // cannot be swallowed into that still-open marker and escape its target.
      return undefined;
    }
  }
  const instructionWithholding = left.valence.instructionWithholding?.length && right.valence.instructionWithholding?.length
    ? [...left.valence.instructionWithholding, ...right.valence.instructionWithholding]
    : left.valence.instructionWithholding ?? right.valence.instructionWithholding;
  // A withholding Object can bind a numeric daughter to keep it local.
  // Only a separate licensed Amount is an administration. The target
  // itself closes as an Object, without a second Dose on the same span.
  if (instructionWithholding?.length) for (const daughter of [left, right]) {
    const dose = daughter.head.dose, sources = daughter.valence.temporal?.doseRanges;
    if (!dose || dose.actionBinding && dose.actionBinding.argument.role !== AdviceArgumentRole.Object ||
        !sources?.length) continue;
    if (instructionWithholding.some(member => !member.requiresNegation && member.target.dose &&
        [left, right].some(owner => owner.valence.instructionActions?.some(action =>
          selectedActionOrigin(action) === selectedActionOrigin(member.frame) &&
          action.args.some(argument => argument.span &&
            (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
            (dose.actionBinding?.argument === argument ||
              sources.every(source => argument.span!.start <= source.start && source.end <= argument.span!.end)))))))
      return undefined;
  }
  return { left, right, instructionCondition, instructionConditionAntecedents, instructionWithholding, instructionReferences };
}

interface UnifiedScheduleState {
  eventChanges?: readonly SelectedEventChange[];
  instructionActions: HpsgSynsem["valence"]["instructionActions"];
  dose: HpsgSynsem["head"]["dose"];
  schedule: HpsgSynsem["head"]["schedule"];
  leftSchedule: HpsgSynsem["head"]["schedule"];
  rightSchedule: HpsgSynsem["head"]["schedule"];
  eventSelections: HpsgSynsem["cont"]["eventSelections"];
  temporalContext: HpsgSynsem["valence"]["temporal"];
  leftTemporal: HpsgSynsem["valence"]["temporal"];
  rightTemporal: HpsgSynsem["valence"]["temporal"];
  constraints: NonNullable<HpsgSynsem["valence"]["temporal"]>["constraints"];
  clocks: NonNullable<HpsgSynsem["valence"]["temporal"]>["clocks"];
  eventAnchors: NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"];
  relativeInterval: HpsgSynsem["valence"]["relativeInterval"];
}

/** An elapsed complement selected by a subsequent Action times that
 * Action. It cannot also displace a preceding, separately measured Dose.
 * Its own Method spans the Dose and stays eligible for the interval. */
function laterActionOwnsInterval(
  actions: readonly AdviceFrame[] | undefined, interval: NonNullable<HpsgSynsem["valence"]["relativeInterval"]>,
  dose: HpsgDoseFeature | undefined, temporal: HpsgSynsem["valence"]["temporal"],
  measure: NonNullable<HpsgScheduleFeature["relativeAdministrationInterval"]>, method: HpsgSynsem["head"]["method"]
): boolean {
  if (!actions?.length || dose?.attachmentClass === "procedure") return false;
  const amount = dose?.actionBinding?.argument.span ??
    (dose && temporal?.doseRanges?.length === 1 ? temporal.doseRanges[0] : undefined);
  // The selected Method can be a complete administration without a
  // numeric dose. A later procedure still selects its own elapsed Time.
  const recipient = amount ?? (!dose && method?.headClass === "administration" && method.sourceRange &&
    actions.some(frame => selectedActionOwnsMethod(frame, method)) ? method.sourceRange : undefined);
  if (!recipient || recipient.end > interval.sourceRange.start) return false;
  for (const action of actions) {
    if (recipient.end > action.span.start ||
        action.span.start >= interval.sourceRange.start || action.span.end < interval.sourceRange.end) continue;
    for (const arg of action.args) {
      if (arg.span?.end !== interval.sourceRange.end || arg.span.start < interval.sourceRange.start) continue;
      if (isElapsedRepeatReference(arg) && arg.relation === interval.relation &&
          (dose || selectedActionAttachment(action, dose, method, arg) === "procedure")) return true;
      // The local Duration can own just the measured daughter. The competing
      // interval includes its governor, but selects the same quantity.
      if (arg.role === AdviceArgumentRole.Duration && !arg.relation &&
          (interval.relation === AdviceRelation.In || action.relation === interval.relation &&
            action.args.some(other => other.relation === interval.relation &&
              (other.role === AdviceArgumentRole.Time || other.role === AdviceArgumentRole.Activity) &&
              other.span?.start === arg.span?.start && other.span?.end === arg.span?.end)) &&
          arg.quantity?.value === measure.value &&
          arg.quantity.unit === measure.unit && selectedActionAttachment(action, dose, method, arg) === "procedure") return true;
    }
  }
  return false;
}

/** Ranges and origins alone are inherited evidence. Only these temporal
 * daughters can select, refine or block an otherwise solitary schedule. */
function hasScheduleSelection(source: HpsgSynsem): boolean {
  const temporal = source.valence.temporal;
  return Boolean(source.valence.relativeInterval || temporal && (
    temporal.periodHeader || temporal.singleDayDefault || temporal.constraints?.length ||
    temporal.clocks?.length || temporal.eventAnchors?.length || temporal.durations?.length
  ));
}

function distinctScheduleValues<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): boolean {
  const first = left?.length ? left[0] : right?.[0];
  if (left) for (const value of left) if (value !== first) return true;
  if (right) for (const value of right) if (value !== first) return true;
  return false;
}

/** Two headless schedule fragments cannot change their Event ownership.
 * No selected Action can move an anchor into procedural scope, and no
 * measured head can refine a schedule. Any successful union must retain
 * all distinct weekday and Event values and their extreme source starts.
 * Test the same alternation constraint, including the phase exception. */
function fixedWeekdayEventConflict(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const x = left.valence.temporal, y = right.valence.temporal;
  if (!x || !y || requiresConditionSelection(left, right) ||
      !distinctScheduleValues(left.head.schedule!.when, right.head.schedule!.when)) return false;
  for (const side of [left, right]) {
    const { head, valence, cont } = side, s = head.schedule!, t = valence.temporal!;
    if (head.method || head.dose || head.route || valence.site || valence.relativeInterval ||
        valence.instructionActions?.length || valence.instructionAmounts?.length ||
        valence.instructionDirectives?.length || valence.instructions?.length ||
        cont.regimenAdjustment || cont.utterance || s.attachmentClass === "procedure" ||
        s.eventAlternatives?.length || s.timeOfDay?.length || s.activityTiming?.length ||
        t.clocks?.length || t.durations?.length || t.singleDayDefault || t.periodHeader ||
        t.recurrenceRanges?.length) return false;
    for (const day of t.constraints ?? [])
      if (!day.value.dayOfWeek?.length || day.owner || day.selectedScope === "procedure") return false;
    for (const a of t.eventAnchors ?? [])
      if (a.owner || a.administration || a.selectedScope === "procedure") return false;
    for (const e of cont.eventSelections ?? [])
      if (e.representation !== "schedule" || e.owner || e.administration || e.condition ||
          e.inheritedAdministration || e.immediateBase || !e.timing ||
          e.timing.schedule.activityTiming?.length) return false;
  }
  const constraints = x.constraints && y.constraints ? x.constraints.concat(y.constraints) : x.constraints ?? y.constraints;
  const eventAnchors = x.eventAnchors && y.eventAnchors ? x.eventAnchors.concat(y.eventAnchors)
    : x.eventAnchors ?? y.eventAnchors;
  return alternatingWeekdayPositions({ constraints, eventAnchors }, left, right, undefined);
}

/** Lift the weekday-position constraint onto two already selected operands.
 * With no Action, or one affirmative Method selecting its own Amount, every
 * ordinary clock and weekday below keeps administration scope. The schedule
 * union must then contain all distinct values. Temporal deduplication preserves
 * their extreme source starts. Keep the actual phase and Object exceptions. */
function fixedWeekdayPositionConflict(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const a = left.head.schedule, b = right.head.schedule;
  if (!a || !b || !distinctScheduleValues(a.dayOfWeek, b.dayOfWeek)) return false;
  if (!distinctScheduleValues(a.timeOfDay, b.timeOfDay))
    return Boolean((a.when?.length || b.when?.length) && fixedWeekdayEventConflict(left, right));
  const x = left.valence.temporal, y = right.valence.temporal;
  if (!x || !y || hasConditionDaughters(left, right) || right.valence.instructionActions?.length ||
      right.head.dose || right.head.method) return false;
  const actions = left.valence.instructionActions, action = actions?.[0];
  const dose = left.head.dose, binding = dose?.actionBinding, method = left.head.method;
  if (action) {
    if (actions!.length !== 1 || action.predicate.semanticClass !== "administration" ||
        action.polarity === AdvicePolarity.Negate || action.force === AdviceForce.Warning ||
        action.force === AdviceForce.Caution || !method?.sourceRange || method.headClass !== "administration" ||
        method.procedureHead || method.doseReference || !selectedActionOwnsMethod(action, method) ||
        method.sourceRange.start < action.span.start || method.sourceRange.end > action.span.end ||
        !binding || binding.frame !== action || binding.argument.role !== AdviceArgumentRole.Amount ||
        binding.preparation || binding.administration || dose?.attachmentClass === "procedure") return false;
  } else if (method || binding?.preparation || binding?.administration) return false;
  // Only an independent Route can discharge another argument. A head's own
  // entailed Route cannot, and neither can a Route without a selecting head.
  const route = left.head.route?.sourceRange, head = method?.sourceRange;
  if (right.head.route || route && head && !(route.start <= head.start && head.end <= route.end)) return false;
  for (const side of [left, right]) {
    const schedule = side.head.schedule!, temporal = side.valence.temporal!;
    if (schedule.attachmentClass === "procedure" || schedule.when?.length || schedule.eventAlternatives?.length ||
        side.cont.eventSelections?.length || side.cont.regimenAdjustment ||
        side.valence.site || side.valence.relativeInterval || temporal.durations?.length ||
        temporal.eventAnchors?.length || temporal.singleDayDefault || temporal.periodHeader) return false;
    for (const day of temporal.constraints ?? []) {
      if (!day.value.dayOfWeek?.length || day.selectedScope === "procedure" ||
          day.owner && day.owner !== action || day.value.count !== undefined ||
          day.value.countMax !== undefined || day.value.occurrenceCap !== undefined) return false;
    }
    for (const clock of temporal.clocks ?? []) {
      if (clock.selectedScope === "procedure" || clock.relation === "before" || clock.relation === "after" ||
          clock.owner && clock.owner !== action) return false;
    }
  }
  const constraints = x.constraints && y.constraints ? x.constraints.concat(y.constraints) : x.constraints ?? y.constraints;
  const clocks = x.clocks && y.clocks ? x.clocks.concat(y.clocks) : x.clocks ?? y.clocks;
  return alternatingWeekdayPositions({ constraints, clocks }, left, right, actions);
}

/** A sequence of locally qualified positions cannot be flattened into
 * a single product of all weekdays and all times. Shared lists may
 * precede or follow each other, but their actual daughters do not alternate. */
function alternatingWeekdayPositions(
  temporal: HpsgSynsem["valence"]["temporal"], left: HpsgSynsem, right: HpsgSynsem,
  unmeasuredActions: HpsgSynsem["valence"]["instructionActions"]
): boolean {
  if (!temporal?.constraints?.length) return false;
  let firstDay = Infinity, lastDay = -1, firstTime = Infinity, lastTime = -1;
  for (const day of temporal.constraints) {
    if (!day.value.dayOfWeek?.length || day.selectedScope === "procedure") continue;
    firstDay = Math.min(firstDay, day.sourceRange.start);
    lastDay = Math.max(lastDay, day.sourceRange.start);
  }
  if (firstDay >= lastDay) return false;
  for (const anchor of temporal.eventAnchors ?? []) {
    if (anchor.selectedScope === "procedure") continue;
    firstTime = Math.min(firstTime, anchor.sourceRange.start);
    lastTime = Math.max(lastTime, anchor.sourceRange.start);
  }
  for (const clock of temporal.clocks ?? []) {
    if (clock.selectedScope === "procedure") continue;
    firstTime = Math.min(firstTime, clock.sourceRange.start);
    lastTime = Math.max(lastTime, clock.sourceRange.start);
  }
  const firstEnds = Math.max(firstDay, firstTime), lastStarts = Math.min(lastDay, lastTime);
  if (firstEnds >= lastStarts) return false;
  // A transitive head without an Amount may still select an Object
  // across this boundary. It has no measured positions to distribute.
  for (const action of unmeasuredActions ?? []) {
    for (const arg of action.args) {
      if (arg.role === AdviceArgumentRole.Object && arg.span &&
          arg.span.start <= firstEnds && lastStarts < arg.span.end) return false;
    }
  }
  // An overt temporal sequence selects its own phase boundary.
  for (const source of [left, right]) {
    for (const link of source.cont.instructionRelationMarkers ?? []) {
      if (!link.implicit && link.kind === AdviceRelation.Then &&
          firstEnds < link.sourceRange.start && link.sourceRange.end <= lastStarts) return false;
    }
    for (const link of source.cont.instructionRelations ?? []) {
      if (!link.implicit && link.kind === AdviceRelation.Then &&
          firstEnds < link.sourceRange.start && link.sourceRange.end <= lastStarts) return false;
    }
  }
  return true;
}

/** Adjacent independent cadence complements on a single measured dose
 * can have an empty intersection. Keep the selected code and the complete
 * repeat on that dose for review. Neither may replace the other. */
function conflictingMeasuredCadence(
  left: HpsgSynsem, right: HpsgSynsem, first: HpsgScheduleFeature, second: HpsgScheduleFeature,
  context: HpsgUnificationContext
): HpsgScheduleFeature | undefined {
  const dose = left.head.dose, a = left.valence.temporal, b = right.valence.temporal;
  if (!dose?.unit || dose.defaulted ||
      dose.attachmentClass === "procedure" || right.head.dose || right.head.method || right.head.route ||
      (!first.timingCode && !second.timingCode) || !context.sourceTokens ||
      !a?.independentCadence || !b?.independentCadence ||
      a.recurrenceRanges?.length !== 1 || b.recurrenceRanges?.length !== 1 ||
      left.valence.site || right.valence.site || left.head.route || hasConditionDaughters(left, right) ||
      left.valence.instructionActions?.length || right.valence.instructionActions?.length) return undefined;
  // Adjacency belongs to the complete recurrence spans. Only the ambiguous
  // abbreviation itself has to occupy a single token; its sibling can span
  // several tokens. Identify the licensed code independently of surface order.
  const x = a.recurrenceRanges[0], y = b.recurrenceRanges[0], tokens = context.sourceTokens;
  const boundary = tokens.findIndex(token => token.sourceEnd === x.end);
  if (boundary < 0 || tokens[boundary + 1]?.sourceStart !== y.start) return undefined;
  const isCode = (value: HpsgScheduleFeature, range: TextRange, token: typeof tokens[number]): boolean => {
    const lexical = token.annotations;
    return token.sourceStart === range.start && token.sourceEnd === range.end &&
      !!value.timingCode && lexical?.timingAbbreviation?.code === value.timingCode &&
      !!lexical.siteCandidates?.some(site => site.source === "abbreviation" &&
        !selectedSiteAcceptsDose({ source: site.source, routeHint: site.route, range }, dose, left.head.route));
  };
  const codeFirst = isCode(first, x, tokens[boundary]);
  if (codeFirst === isCode(second, y, tokens[boundary + 1])) return undefined;
  const code = codeFirst ? first : second, repeat = codeFirst ? second : first;
  if (!code.timingCode) return undefined;
  const daily = TIMING_CODE_DAILY_FREQUENCIES[code.timingCode], frequency = repeat.frequency ?? 1;
  if (!daily || !matchesDailyCodeCadence(daily, code) ||
      !conflictingDailyCadence(code.timingCode, { ...repeat, frequency })) return undefined;
  for (const value of [code, repeat]) {
    if (value.attachmentClass === "procedure" ||
        Object.keys(value).some(key => value[key as keyof HpsgScheduleFeature] !== undefined &&
          key !== "timingCode" && key !== "sourceRanges" && key !== "attachmentClass" &&
          key !== "frequency" && key !== "period" && key !== "periodUnit" &&
          key !== "duration" && key !== "durationUnit")) return undefined;
  }
  const abbreviation = { ...code, frequency: undefined, period: undefined, periodUnit: undefined };
  const recurrence = { ...repeat, timingCode: undefined, frequency };
  return codeFirst ? mergeSchedule(abbreviation, recurrence) : mergeSchedule(recurrence, abbreviation);
}

function unifySelectedScheduleAndRelative(
  left: HpsgSynsem,
  right: HpsgSynsem,
  method: HpsgSynsem["head"]["method"],
  route: HpsgSynsem["head"]["route"],
  dose: HpsgSynsem["head"]["dose"],
  instructionActions: HpsgSynsem["valence"]["instructionActions"],
  instructionCondition: HpsgSynsem["valence"]["instructionCondition"],
  instructionWithholding: HpsgSynsem["valence"]["instructionWithholding"],
  eventSelections: HpsgSynsem["cont"]["eventSelections"],
  selectedDoseTemporal: HpsgSynsem["valence"]["temporal"],
  context: HpsgUnificationContext
): UnifiedScheduleState | undefined {
  // A period header selects a following administration; it cannot be a
  // postmodifier of a preceding Amount or absorb a second header.
  const firstHeader = left.valence.temporal?.periodHeader, secondHeader = right.valence.temporal?.periodHeader;
  if (firstHeader && secondHeader && firstHeader !== secondHeader) return undefined;
  const header = firstHeader ?? secondHeader;
  // An open origin can introduce the clock positions of the
  // preceding dosage. A plain header selects its following dose.
  const positions = header?.openEnded ? (firstHeader ? left : right).valence.temporal?.clocks : undefined;
  if (header && dose && !positions?.some(point => header.sourceRange.end <= point.sourceRange.start)) {
    const span = dose.actionBinding?.argument.span;
    if (span ? span.start < header.sourceRange.end :
        left.valence.temporal?.doseRanges?.some(range => range.start < header.sourceRange.end) ||
        right.valence.temporal?.doseRanges?.some(range => range.start < header.sourceRange.end)) return undefined;
  }
  const temporalContext = mergeTemporalValence(
    mergeTemporalValence(left.valence.temporal, right.valence.temporal), selectedDoseTemporal);
  let leftTemporal = left.valence.temporal, rightTemporal = right.valence.temporal;
  // The method's typed valence selects an occurrence duration before schedule
  // slots unify. Thus a later independent course bound retains its own slot.
  const clockPoints = !instructionCondition && temporalContext?.clocks?.length
    ? sharedRelativeClockComplements(temporalContext.clocks, left, right) : temporalContext?.clocks;
  if (!instructionCondition && clockPoints?.length) {
    if (left.valence.temporal?.clocks?.length === clockPoints.length)
      instructionActions = bindFrontedSignedClockPositions(left, right, instructionActions, context.sourceText);
    const fronted = !left.head.dose && !left.head.method && !left.valence.instructionActions?.length &&
      right.valence.instructionActions?.length === 1 && left.valence.temporal?.clocks?.length === clockPoints.length &&
      !left.valence.temporal.eventAnchors?.length && clockPoints.every(clock =>
        !clock.owner && (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After));
    instructionActions = bindSelectedRelativeClockDaughters(
      clockPoints, instructionActions, method, context.sourceText, left.cont, right.cont,
      temporalContext?.coordinationRanges, fronted);
  }
  let constraints = temporalContext?.constraints?.length
    ? selectScheduleConstraintDaughters(temporalContext.constraints, instructionActions, dose, method) : undefined;
  let clocks = clockPoints?.length
    ? selectClockDaughters(clockPoints, instructionActions, dose, method, instructionWithholding) : undefined;
  let eventAnchors = temporalContext?.eventAnchors?.length
    ? selectDirectEventAnchors(temporalContext.eventAnchors, eventSelections, instructionActions, dose, method) : undefined;
  const leftCadence = eventAnchors?.length ? selectDirectEventCadence(left, eventAnchors) : undefined;
  const rightCadence = eventAnchors?.length ? selectDirectEventCadence(right, eventAnchors) : undefined;
  if (leftCadence) {
    constraints = [...(constraints ?? []), leftCadence];
    leftTemporal = { ...leftTemporal, recurrenceRanges: undefined, independentFrequency: undefined };
  }
  if (rightCadence) {
    constraints = [...(constraints ?? []), rightCadence];
    rightTemporal = { ...rightTemporal, recurrenceRanges: undefined, independentFrequency: undefined };
  }
  const hasPrn = Boolean(left.valence.prn || right.valence.prn);
  const leftDurationSchedule = left.valence.temporal?.durations?.length || temporalContext?.durations?.length
    ? bindDurationForSource(left, method, temporalContext, dose, hasPrn) : left.head.schedule;
  const rightDurationSchedule = right.valence.temporal?.durations?.length || temporalContext?.durations?.length
    ? bindDurationForSource(right, method, temporalContext, dose, hasPrn) : right.head.schedule;
  let leftSchedule = leftCadence ? undefined : leftDurationSchedule;
  if (leftSchedule) {
    if (clocks?.length) leftSchedule = scopeClockSchedule(leftSchedule, clocks);
    if (eventAnchors?.length) leftSchedule = scopeDirectEventSchedule(leftSchedule, eventAnchors);
    if (constraints?.length) leftSchedule = scopeScheduleConstraints(leftSchedule, constraints);
  }
  let rightSchedule = rightCadence ? undefined : rightDurationSchedule;
  if (rightSchedule) {
    if (clocks?.length) rightSchedule = scopeClockSchedule(rightSchedule, clocks);
    if (eventAnchors?.length) rightSchedule = scopeDirectEventSchedule(rightSchedule, eventAnchors);
    if (constraints?.length) rightSchedule = scopeScheduleConstraints(rightSchedule, constraints);
  }
  // A For bound can combine with a final Clock before that Clock joins
  // the procedure. Select it only after the actual Clock daughters have
  // acquired their common owner, independent of binary association.
  if (!dose && !method && !hasPrn && !instructionCondition && !instructionWithholding &&
      context.sourceText && rightSchedule?.duration !== undefined && rightSchedule.durationUnit &&
      (!rightSchedule.durationMaxUnit || rightSchedule.durationMaxUnit === rightSchedule.durationUnit) &&
      rightTemporal?.durations?.length === 1 && (!leftSchedule || leftSchedule.attachmentClass === "procedure") &&
      instructionActions?.length === 1 && clocks && clocks.length > 1) {
    const owner = instructionActions[0], bound = rightTemporal.durations[0], range = bound.sourceRange;
    if (bound.kind === "duration" && bound.relation === AdviceRelation.For && !bound.selectedScope &&
        !bound.followsCourse && !bound.phaseOrigin && !bound.treatmentOrigin &&
        owner.args.length === clocks.length + 1 && owner.args[0].role === AdviceArgumentRole.Object &&
        clocks.every((clock, i) => clock.owner === owner && clock.selectedScope === "procedure" &&
          (clock.relation === AdviceRelation.Before || clock.relation === AdviceRelation.After) &&
          clock.arguments?.length === 1 && owner.args[i + 1] === clock.arguments[0]) &&
        clocks[clocks.length - 1].sourceRange.end === owner.span.end && owner.span.end <= range.start &&
        !context.sourceText(owner.span.end, range.start).trim() &&
        rightSchedule.sourceRanges?.length === 1 && rightSchedule.sourceRanges[0].start === range.start &&
        rightSchedule.sourceRanges[0].end === range.end &&
        Object.keys(rightSchedule).every(key => rightSchedule![key as keyof HpsgScheduleFeature] === undefined ||
          ["attachmentClass", "sourceRanges", "duration", "durationUnit", "durationMax", "durationMaxUnit",
           "durationComparator"].indexOf(key) >= 0)) {
      const arg = procedureDuration(rightSchedule, range, context.sourceText(range.start, range.end), bound.relation);
      const span = { start: owner.span.start, end: range.end };
      const selected = preserveSelectedActionOrigin(owner, { ...owner, args: owner.args.concat(arg), span,
        sourceText: context.sourceText(span.start, span.end) });
      instructionActions = [selected];
      clocks = clocks.map(clock => ({ ...clock, owner: selected }));
      rightTemporal = { ...rightTemporal, durations: undefined };
      rightSchedule = undefined;
    }
  }
  if (leftDurationSchedule !== left.head.schedule && leftTemporal) {
    leftTemporal = markTemporalDurationScope(leftTemporal, selectedDurationKind(left.head.schedule, leftDurationSchedule));
  }
  if (rightDurationSchedule !== right.head.schedule && rightTemporal) {
    rightTemporal = markTemporalDurationScope(rightTemporal, selectedDurationKind(right.head.schedule, rightDurationSchedule));
  }
  // Refinement follows the already selected temporal scope: a procedure's
  // local cadence cannot discharge an administration's provisional allowance.
  const leftOccurrence = leftTemporal?.singleDayDefault
    ? refineSingleDayDefault(leftSchedule, leftTemporal, rightSchedule, rightTemporal) : undefined;
  const rightOccurrence = rightTemporal?.singleDayDefault
    ? refineSingleDayDefault(rightSchedule, rightTemporal, leftSchedule, leftTemporal) : undefined;
  if (leftOccurrence) { leftSchedule = leftOccurrence.schedule; leftTemporal = leftOccurrence.temporal; }
  if (rightOccurrence) { rightSchedule = rightOccurrence.schedule; rightTemporal = rightOccurrence.temporal; }
  // The actual consuming head owns local Immediate before incompatible
  // occurrence slots unify with the opposing selected trigger daughter.
  const preparedTime = dose?.actionBinding?.preparation && eventAnchors?.length
    ? selectPreparedUseTimeDaughters(dose, eventAnchors, instructionActions,
        Boolean(left.valence.prn?.enabled || right.valence.prn?.enabled), leftSchedule, rightSchedule,
        method, context.sourceText)
    : undefined;
  if (preparedTime) {
    instructionActions = preparedTime.actions;
    if (preparedTime.anchors !== eventAnchors) {
      eventAnchors = preparedTime.anchors;
      leftSchedule = scopeDirectEventSchedule(leftSchedule, eventAnchors);
      rightSchedule = scopeDirectEventSchedule(rightSchedule, eventAnchors);
    }
  }
  const eventRefinement = dose?.actionBinding && instructionActions?.length && leftSchedule && rightSchedule
    ? refinedAdministrationSchedule(leftSchedule, rightSchedule, leftTemporal, rightTemporal,
        instructionActions, dose, right.cont.eventSelections) ??
      refinedAdministrationSchedule(rightSchedule, leftSchedule, rightTemporal, leftTemporal,
        instructionActions, dose, left.cont.eventSelections)
    : undefined;
  // The explicit target is a domain constraint, not another occurrence
  // beside an incompatible selected Event (including standalone Immediate).
  if (left.cont.regimenAdjustment === "replace-target" && (left.head.dose || right.head.dose) &&
      leftSchedule?.when?.length === 1 && rightSchedule?.when?.some(event => event !== leftSchedule!.when![0]))
    return undefined;
  const adjustmentSchedule = left.cont.regimenAdjustment === "replace-target"
    ? selectedAdjustmentEventSchedule(left, right, leftSchedule, rightSchedule) : undefined;
  let schedule = eventRefinement?.schedule ?? adjustmentSchedule ?? mergeSchedule(leftSchedule, rightSchedule);
  if (schedule?.dayOfWeek && schedule.dayOfWeek.length > 1 &&
      (schedule.when?.length ?? 0) + (schedule.timeOfDay?.length ?? 0) > 1 &&
      alternatingWeekdayPositions({ constraints, clocks, eventAnchors }, left, right,
        dose ? undefined : instructionActions)) return undefined;
  if (schedule === undefined && leftSchedule && rightSchedule) {
    schedule = conflictingMeasuredCadence(left, right, leftSchedule, rightSchedule, context);
    if (!schedule) return undefined;
  }
  // The selected method, scalar Amount and elapsed daughter form one quantity
  // here. An intervening route does not remove their dimensional relation.
  if (leftDurationSchedule !== left.head.schedule || rightDurationSchedule !== right.head.schedule) {
    dose = applySelectedRuntimeQuantity(dose, schedule, route);
  }
  if (eventRefinement) {
    instructionActions = eventRefinement.actions;
    const refined = applyEventRefinementState(eventRefinement, eventAnchors, eventSelections);
    eventAnchors = refined.eventAnchors;
    eventSelections = refined.eventSelections;
    if (eventRefinement.originalTemporal === leftTemporal) leftTemporal = eventRefinement.temporal;
    else rightTemporal = eventRefinement.temporal;
  }
  const interval = left.valence.relativeInterval && right.valence.relativeInterval
    ? mergeStructuredFeature(left.valence.relativeInterval, right.valence.relativeInterval)
    : left.valence.relativeInterval ?? right.valence.relativeInterval;
  if (!interval && left.valence.relativeInterval && right.valence.relativeInterval) return undefined;
  // A procedure may contribute a second Amount to the merged temporal
  // valence. Use the selected dose's own daughter to locate the recipient
  // when its identity survives unification.
  const recipientTemporal = dose && left.head.dose !== right.head.dose &&
    (left.head.dose === dose ? leftTemporal : right.head.dose === dose ? rightTemporal : undefined);
  const localActionInterval = interval && (dose || method) && schedule?.relativeAdministrationInterval &&
    laterActionOwnsInterval(instructionActions, interval, dose, recipientTemporal || temporalContext,
      schedule.relativeAdministrationInterval, method);
  if (localActionInterval && schedule) {
    schedule = { ...schedule };
    delete schedule.relativeAdministrationInterval;
    delete schedule.administrationOffsetMinutes;
  }
  const relative = interval && !localActionInterval ? composeRelativeInterval(interval, instructionActions, dose, method, schedule) : undefined;
  if (relative) instructionActions = relative.actions;
  if (dose?.divisionCount !== undefined || dose?.clinicalQuantity?.dividedDoseCount !== undefined) {
    const divided = applyDividedDoseAndSchedule(dose, schedule, left.head.dose, right.head.dose);
    if (!divided) return undefined;
    dose = divided.dose;
    schedule = divided.schedule;
  }
  return {
    instructionActions, dose, schedule, leftSchedule, rightSchedule, eventSelections, temporalContext,
    eventChanges: eventRefinement?.changes,
    leftTemporal, rightTemporal, constraints, clocks, eventAnchors,
    relativeInterval: relative?.interval
  };
}

function unifySelectedSite(
  left: HpsgSynsem,
  right: HpsgSynsem,
  leftRouteSite: HpsgSynsem["valence"]["site"],
  rightRouteSite: HpsgSynsem["valence"]["site"],
  leftRoute: HpsgSynsem["head"]["route"],
  rightRoute: HpsgSynsem["head"]["route"],
  method: HpsgSynsem["head"]["method"],
  route: HpsgSynsem["head"]["route"],
  dose: HpsgSynsem["head"]["dose"],
  instructionActions: HpsgSynsem["valence"]["instructionActions"],
  sameSiteOwners: boolean,
  eventSelections: HpsgSynsem["cont"]["eventSelections"],
  context: HpsgUnificationContext
): { site: HpsgSynsem["valence"]["site"]; route: HpsgSynsem["head"]["route"] } | undefined {
  // The route selection already consumed these same Site owners. If later
  // bindings left both inputs unchanged, only the route attachment tail remains.
  const leftSite = sameSiteOwners ? scopeSelectedSiteRoute(leftRouteSite, leftRoute)
    : scopeSelectedSite(left.valence.site, instructionActions, dose, method, leftRoute);
  const rightSite = sameSiteOwners ? scopeSelectedSiteRoute(rightRouteSite, rightRoute)
    : scopeSelectedSite(right.valence.site, instructionActions, dose, method, rightRoute);
  const distinctSiteHeads = leftSite?.actionOwner && rightSite?.actionOwner &&
    selectedActionOrigin(leftSite.actionOwner) !== selectedActionOrigin(rightSite.actionOwner);
  let site = distinctSiteHeads
    ? siteOwnsMethod(leftSite, method) ? leftSite : siteOwnsMethod(rightSite, method) ? rightSite : undefined
    : mergeSite(leftSite, rightSite, context);
  // The transfer retains its own Destination. A distinct Site can be
  // selected by the actual application through the preparatory Action.
  const binding = dose?.actionBinding;
  const destination = leftSite?.range;
  if (!site && distinctSiteHeads && leftSite.attachmentClass === "procedure" &&
      rightSite.treatmentLocus && rightSite.administrationOwner && method?.applicationVerb &&
      binding?.preparation && binding.administration === rightSite.administrationOwner &&
      selectedActionOwnsMethod(binding.administration, method) && binding.frame === leftSite.actionOwner &&
      destination) {
    for (const argument of binding.frame.args) {
      if (argument.role !== AdviceArgumentRole.Destination || !argument.span ||
          argument.span.start > destination.start || argument.span.end !== destination.end) continue;
      site = rightSite;
      break;
    }
  }
  // A prepared support head can cover steps with distinct procedural Sites.
  // Their actual Actions retain the Sites without selecting a recipient for use.
  if (site === undefined && leftSite && rightSite && !closedSequenceSites(left, right, leftSite, rightSite) &&
      !(distinctSiteHeads && leftSite.attachmentClass === "procedure" &&
        rightSite.attachmentClass === "procedure" && method?.supportVerb &&
        dose?.actionBinding?.preparation && dose.actionBinding.administration &&
        selectedActionOwnsMethod(dose.actionBinding.administration, method))) return undefined;
  // An unheaded direct Site cannot escape the final verbal daughter
  // by joining after its shorter nominal inherited a temporal governor.
  if (site?.range && !method && !dose && !route && eventSelections && context.sourceTokens) {
    for (const event of eventSelections) {
      if (event.kind !== "coordination" || context.sourceTokens[event.end]?.sourceStart !== site.range.start) continue;
      const last = event.daughters[event.daughters.length - 1];
      if (last?.bare && (last.relation === "before" || last.relation === "after") &&
          last.nominal.end === event.end && selectedVerbalActivitySite(last.nominal, site)) return undefined;
    }
  }
  const sharedRecipient = shareSelectedEventRecipient(method, route, site, eventSelections, context);
  if (sharedRecipient) { site = sharedRecipient.site; route = sharedRecipient.route; }
  if (!selectedSiteAcceptsDose(site, dose, route)) return undefined;
  return { site, route };
}

interface UnifiedAdjunctState {
  prn: HpsgSynsem["valence"]["prn"];
  regimenAdjustment: HpsgSynsem["cont"]["regimenAdjustment"];
  condition: HpsgSynsem["cont"]["condition"];
  clinicalAdjunct: HpsgSynsem["cont"]["clinicalAdjunct"];
  schedule: HpsgSynsem["head"]["schedule"];
  instructionActions: HpsgSynsem["valence"]["instructionActions"];
  instructions: HpsgSynsem["valence"]["instructions"];
  coordinationMarker: HpsgSynsem["cont"]["coordinationMarker"];
  closedTemporalDelimiter: TextRange | undefined;
  closedTemporalCoordination: HpsgSynsem["cont"]["coordinationMarker"];
  siteRelativeMarker: HpsgSynsem["cont"]["siteRelativeMarker"];
  sitePredicate: HpsgSynsem["cont"]["sitePredicate"];
  siteRestriction: HpsgSynsem["cont"]["siteRestriction"];
  instructionSupports: HpsgSynsem["valence"]["instructionSupports"];
}

/** Compare only complete scalar daughters using the declared unit authority.
 * Authored values and units remain on their original Amount/target carriers. */
export function sameScalarTargetDose(
  target: NonNullable<NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>["dose"]>, dose: NonNullable<HpsgSynsem["head"]["dose"]>
): boolean | undefined {
  if (target.value === undefined || dose.value === undefined || !target.unit || !dose.unit ||
      target.range || target.comparator || target.defaulted || dose.range || dose.comparator && dose.comparator !== "~" ||
      dose.defaulted || dose.clinicalQuantity || dose.divisionCount !== undefined) return undefined;
  const value = convertQuantityValue(target.value, target, dose);
  if (value === null) return undefined;
  // An unqualified nominal can name the stated amount of an approximate
  // dose across compatible units. It supplies no tolerance for other values.
  if (sameConvertedQuantityValue(value, dose.value, target, dose)) return true;
  return dose.comparator ? undefined : false;
}

/** A complete measured target on a daily recipient can owe positions
 * supplied only at execution. No clock or target is inferred here. */
export function deferredMeasuredWindow(
  target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>, member: HpsgSynsem,
  frame: AdviceFrame | undefined
): boolean {
  const { dose, schedule } = member.head;
  const point = measuredWeekdayPoint(target);
  const limit = (target.clockLimit || target.incompleteClockWindow) && target.excludedWeekdays?.length;
  // Either composition order can supply a closed list of administration
  // clocks. Compare that list locally without changing a stated cadence.
  const dailyPositions = (point || limit) && schedule?.timeOfDay?.length &&
    !schedule.dayOfWeek?.length && !schedule.clockWindow && schedule.frequency === undefined &&
    schedule.frequencyMax === undefined && schedule.period === undefined && schedule.periodMax === undefined &&
    schedule.periodUnit === undefined && schedule.timingCode === undefined ? schedule.timeOfDay.length : undefined;
  const cadence = dailyPositions
    ? { frequency: dailyPositions, period: 1, periodUnit: FhirPeriodUnit.Day } : schedule;
  if (!(point || limit || target.clockLimit || target.clockWindow && target.clockWindow.start !== target.clockWindow.end) ||
      !target.dose || target.dose.allocation || target.site || target.quantifier || target.members ||
      target.durationBounded || target.incompleteClockWindow && !limit || target.hasUnconsumedSource ||
      target.excludedDates || target.timeOfDay && !point || target.when || target.clockRanges ||
      target.offset !== undefined || target.offsetMin !== undefined || target.offsetMax !== undefined ||
      !frame || frame.modality || frame.polarity !== AdvicePolarity.Negate &&
        !(limit && (frame.predicate.semanticClass === "withhold-administration" ||
          frame.predicate.semanticClass === "avoidance")) ||
      !dose?.actionBinding || dose.defaulted || dose.attachmentClass === "procedure" ||
      !schedule || !cadence?.frequency || cadence.period !== 1 || cadence.periodUnit !== "d" ||
      schedule.attachmentClass === "procedure" || schedule.when?.length ||
      schedule.timeOfDay?.length && !limit && !target.clockLimit && !(point && statedWindowClocks(target, member)?.length) ||
      schedule.eventAlternatives?.length || schedule.eventWindow || schedule.activityTiming?.length ||
      schedule.unresolvedClock || member.valence.prn || member.cont.guard || member.cont.condition ||
      sameScalarTargetDose(target.dose, dose) !== true) return false;
  // The clock itself occupies one Time argument. A separate
  // recurrence must match the recipient and extra Events remain local.
  let clock = false;
  for (const arg of frame.args) {
    if (arg.role !== AdviceArgumentRole.Time) continue;
    if ((arg.relation === AdviceRelation.On || arg.relation === AdviceRelation.In &&
        (limit || isWeekdayTimeArgument(arg) && target.excludedWeekdays?.some(day => day === arg.normalized))) &&
        target.excludedWeekdays?.length) {
      if (point && arg.normalized === target.timeOfDay![0] && !arg.quantity) clock = true;
      continue;
    }
    if (!clock && target.incompleteClockWindow && !arg.normalized && !arg.quantity &&
        (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After)) {
      clock = true;
      continue;
    }
    if (!clock && !point && (target.clockLimit ? arg.relation === target.clockLimit.relation &&
        arg.normalized === target.clockLimit.time && arg.quantity === target.clockLimit.quantity :
        arg.authoredPhrase && !arg.relation && !arg.quantity && !arg.coding)) {
      clock = true;
      continue;
    }
    if (!isCadenceArgument(arg) || !arg.coding || !arg.span) return false;
    const supplied = cadenceTimeArgument(cadence, arg.span, arg.text).coding;
    if (!supplied || supplied.system !== arg.coding.system || supplied.code !== arg.coding.code) return false;
  }
  return clock;
}

/** A window selects existing positions only. Every eligible clock must
 * be witnessed by the selected administration, including the governor. */
export function statedWindowClocks(
  target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>, member: HpsgSynsem
): string[] | undefined {
  const window = target.clockWindow, { dose, schedule } = member.head;
  if (window ? window.start === window.end || !!target.timeOfDay : target.timeOfDay?.length !== 1) return;
  const site = member.valence.site;
  if (target.site && (!window || !target.site.coding?.code || !site?.coding?.code ||
      !sameCoding(target.site.coding, site.coding) || target.site.spatialRelation || site.spatialRelation ||
      site.coordination || site.restrictions?.length)) return;
  if (target.members ||
      target.clockRanges || target.when || target.quantifier || target.hasUnconsumedSource ||
      !dose || dose.defaulted || dose.attachmentClass === "procedure" || !schedule?.timeOfDay?.length ||
      schedule.when?.length || schedule.activityTiming?.length || schedule.clockWindow ||
      schedule.eventWindow || schedule.eventAlternatives?.length ||
      target.dose && sameScalarTargetDose(target.dose, dose) !== true) return;
  const binding = dose.actionBinding, owner = binding && selectedActionOrigin(binding.administration ?? binding.frame);
  if (!owner || target.site && (!site?.actionOwner || selectedActionOrigin(site.actionOwner) !== owner)) return;
  const signed = signedAdministrationClocks(member.valence.temporal?.clocks, daughter =>
    !!daughter.owner && selectedActionOrigin(daughter.owner) === owner);
  if (!schedule.timeOfDay.every(time => signed.has(time))) return;
  return schedule.timeOfDay.filter(time => targetSelectsClock(target, time));
}

/** The complete measured negative or hold selects this unresolved Time.
 * The Amount must be its actual bound argument, not a similar quantity
 * from another occurrence. */
export function measuredPendingWindow(
  member: HpsgInstructionWithholdingDaughter, calendar?: readonly AdviceArgument[]
): boolean {
  const { frame, target, clockWindowRange: window } = member;
  const duration = !calendar && window && frame.args.find(arg => arg.role === AdviceArgumentRole.Duration &&
    arg.quantity?.value && arg.quantity.unit && arg.span && arg.span.start >= window.end &&
    arg.span.end === frame.span.end);
  return !!(window && target.hasUnconsumedSource && target.dose && !target.timeOfDay && !target.clockWindow &&
    !target.members && !target.site && !target.when && !target.clockRanges && !target.quantifier &&
    !member.requiresNegation && !member.adviceOnly && !member.calendarAdviceOnly && !frame.modality &&
    (frame.polarity === AdvicePolarity.Negate || frame.predicate.semanticClass === "withhold-administration") &&
    (duration || frame.span.end === window.end || calendar?.some(day => day.span?.end === frame.span.end)) &&
    (!calendar || calendar.every(day => day.span &&
      (day.span.start >= window.end || day.span.end <= window.start))) &&
    frame.args.length === 2 + (duration ? 1 : calendar?.length ?? 0) &&
    frame.args.some(a => a.quantity === target.dose && (a.role === AdviceArgumentRole.Amount ||
      a.role === AdviceArgumentRole.Object && a.conceptId === "medication-dose" && !a.relation)) &&
    frame.args.some(a => a.role === AdviceArgumentRole.Time && a.span?.start === window.start && a.span.end === window.end));
}

function incompleteWithholdingWindow(member: HpsgInstructionWithholdingDaughter): boolean {
  const { frame, target, clockWindowRange: window } = member;
  return !!(window && target.hasUnconsumedSource && !target.clockWindow && !target.timeOfDay &&
    !target.dose && !target.site && !target.members && !target.when && !target.clockRanges &&
    frame.args.some(arg => arg.span?.start === window.start && arg.span.end === window.end &&
      (arg.role === AdviceArgumentRole.Time || arg.conceptId === "medication-dose")));
}

/** Two selected Actions disagree on an explicitly scheduled position.
 * The imperative has no date or guard to resolve the exception. Keep its
 * target for review without creating a recurrent or permanent omission. */
function conflictingStandingClock(
  owner: HpsgSynsem, warning: HpsgSynsem
): { target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>; frame: AdviceFrame } | undefined {
  const selected = warning.valence.instructionWithholding;
  const clinical = warning.cont.clinicalAdjunct;
  const held = warning.head.dose, heldBinding = held?.actionBinding;
  if (!selected || held && !(held.attachmentClass === "procedure" && heldBinding &&
      signedActionAmount(warning, heldBinding.frame, held)) || warning.valence.instructionCondition ||
      warning.cont.guard || warning.cont.condition || clinical && (!clinical.programBoundary?.implicit ||
        clinical.conditionTarget || clinical.condition || clinical.localRanges.length || clinical.evidence.length) ||
      warning.cont.scopedAdministrations?.length || owner.valence.prn || owner.cont.guard ||
      !owner.head.dose?.actionBinding) return;
  const binding = owner.head.dose.actionBinding;
  const administration = binding.administration ?? binding.frame;
  for (const daughter of selected) {
    const { frame, target } = daughter;
    // A procedure Amount already owned by this exact withholding
    // window is its target, never another medication head.
    if (heldBinding && (!target.clockWindow || !target.dose || target.dose !== heldBinding.argument.quantity ||
        selectedActionOrigin(frame) !== selectedActionOrigin(heldBinding.frame))) continue;
    // A signed measured interval can conflict with an equal standing
    // Amount even if its cadence has no authored point times.
    if (measuredPendingWindow(daughter) && target.dose && !target.condition &&
        !target.excludedDates && !target.excludedWeekdays && !target.durationBounded &&
        frame.span.start >= administration.span.end && selectWithholdingTarget(daughter, warning.valence.instructionActions) &&
        sameScalarTargetDose(target.dose, owner.head.dose) === true)
      return { frame, target: { dose: target.dose, sourceActionRanges: [frame.span],
        ...(frame.args.some(arg => arg.role === AdviceArgumentRole.Duration)
          ? { durationBounded: true as const } : {}),
        incompleteClockWindow: true, allocationUnresolved: true } };
    if (target.incompleteClockWindow && target.dose &&
        !daughter.adviceOnly && !daughter.calendarAdviceOnly && !target.condition &&
        !target.excludedDates && !target.excludedWeekdays && !target.durationBounded &&
        !frame.modality && frame.polarity === AdvicePolarity.Negate &&
        frame.span.start >= administration.span.end &&
        (daughter.targetComplete && signedActionAmount(warning, frame) || explicitMeasuredRestriction(warning, frame)) &&
        sameScalarTargetDose(target.dose, owner.head.dose) === true)
      return { frame, target: { ...target, sourceActionRanges: [frame.span], allocationUnresolved: true } };
    // The signed daughter can close a pending measured target. As for
    // a calendar restriction, the selected negative occurrence is required.
    if (daughter.requiresNegation && !((target.clockWindow || target.clockLimit) &&
          selectWithholdingTarget(daughter, warning.valence.instructionActions)) ||
        daughter.adviceOnly || daughter.calendarAdviceOnly ||
        target.excludedDates || target.excludedWeekdays || target.durationBounded ||
        target.condition || frame.modality || frame.span.start < administration.span.end ||
        frame.args.some(argument => argument.role === AdviceArgumentRole.Duration) ||
        !warning.valence.instructionActions?.some(action =>
          selectedActionOrigin(action) === selectedActionOrigin(frame))) continue;
    if (target.clockLimit || !owner.head.schedule?.timeOfDay?.length) {
      if (deferredMeasuredWindow(target, owner, frame))
        return { frame, target: { ...target, sourceActionRanges: [frame.span], allocationUnresolved: true } };
      continue;
    }
    // A selected but incomplete clock interval has no assignable slot.
    // Keep its actual warning on the measured administration without
    // inferring either a meridiem or a recurring omission.
    if (incompleteWithholdingWindow(daughter) && (frame.args.length === 1 ||
        frame.args.length === 2 && frame.args.some(a =>
          a.role === AdviceArgumentRole.Object && a.conceptId === "medication-dose")) &&
        !owner.head.dose.defaulted && owner.head.dose.attachmentClass !== "procedure")
      return { frame, target: { sourceActionRanges: [frame.span],
        incompleteClockWindow: true, allocationUnresolved: true } };
    const times = statedWindowClocks(target, owner);
    if (!times?.length) continue;
    const { clockWindow, ...facts } = target;
    return { frame, target: { ...facts, timeOfDay: times, sourceActionRanges: [frame.span], allocationUnresolved: true } };
  }
}

/** A complete unresolved Time can remain medication-withholding advice.
 * The actual preceding measured Dose licenses the omitted medication target;
 * the unresolved qualifier contributes no executable condition or calendar. */
function selectedUnresolvedWithholdingAdvice(
  left: HpsgSynsem, right: HpsgSynsem, dose: HpsgSynsem["head"]["dose"],
  members: HpsgSynsem["valence"]["instructionWithholding"],
  actions: HpsgSynsem["valence"]["instructionActions"]
): AdviceFrame[] | undefined {
  if (!dose || dose.attachmentClass === "procedure" || !members?.length || !actions?.length)
    return undefined;
  const occurrences = selectedActionOccurrences(actions);
  let selected: AdviceFrame[] | undefined;
  for (const member of members) {
    if (!member.target.hasUnconsumedSource || member.requiresNegation ||
        member.adviceOnly || member.calendarAdviceOnly) continue;
    const predecessor = selectedActionPredecessor(member.frame);
    const owner = predecessor && occurrences.current(predecessor);
    if (!owner || !owner.args.length || owner.args.length !== member.frame.args.length ||
        !owner.args.every((argument, index) => argument === member.frame.args[index] &&
          argument.role === AdviceArgumentRole.Time && argument.relation && argument.span &&
          owner.span.start <= argument.span.start && argument.span.end <= owner.span.end) ||
        owner.sourceText !== member.frame.sourceText ||
        equalStructuredValues(owner.predicate, member.frame.predicate)) continue;
    const standing = left.head.dose === dose && right.valence.instructionActions?.indexOf(owner) !== undefined &&
      right.valence.instructionActions.indexOf(owner) >= 0 ? left
      : right.head.dose === dose && left.valence.instructionActions?.indexOf(owner) !== undefined &&
        left.valence.instructionActions.indexOf(owner) >= 0 ? right : undefined;
    if (!standing?.valence.temporal?.doseRanges?.some(range => range.end <= owner.span.start)) continue;
    (selected ??= []).push(preserveSelectedActionOrigin(owner,
      { ...owner, predicate: member.frame.predicate }));
  }
  return selected;
}

/** A disjunction of marked indications is one adjunct. Both daughters
 * must be standalone indications, with no independent administration,
 * route, or schedule attached to either member. */
function indicationOperand(s: HpsgSynsem): HpsgPrnFeature | undefined {
  const indication = s.valence.prn;
  return indication?.reasons?.length && !s.head.method && !s.head.dose && !s.head.schedule && !s.head.route &&
    !s.valence.site && !s.valence.instructionActions?.length && !s.valence.instructions?.length &&
    !s.cont.clinicalAdjunct && !s.cont.condition && !s.cont.eventSelections?.length ? indication : undefined;
}

function unifyClinicalAdjunctsAndCoordination(
  left: HpsgSynsem,
  right: HpsgSynsem,
  method: HpsgSynsem["head"]["method"],
  dose: HpsgSynsem["head"]["dose"],
  schedule: HpsgSynsem["head"]["schedule"],
  instructionActions: HpsgSynsem["valence"]["instructionActions"],
  instructions: HpsgSynsem["valence"]["instructions"],
  instructionWithholding: HpsgSynsem["valence"]["instructionWithholding"],
  instructionConditionAntecedents: HpsgSynsem["valence"]["instructionConditionAntecedents"],
  temporalContext: HpsgSynsem["valence"]["temporal"],
  leftSchedule: HpsgSynsem["head"]["schedule"],
  rightSchedule: HpsgSynsem["head"]["schedule"],
  leftTemporal: HpsgSynsem["valence"]["temporal"],
  rightTemporal: HpsgSynsem["valence"]["temporal"],
  constraints: NonNullable<HpsgSynsem["valence"]["temporal"]>["constraints"],
  clocks: NonNullable<HpsgSynsem["valence"]["temporal"]>["clocks"],
  eventAnchors: NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"],
  eventSelections: HpsgSynsem["cont"]["eventSelections"],
  context: HpsgUnificationContext
): UnifiedAdjunctState | undefined {
  // Join the administration's own PRN before closing a fronted condition
  // over both actions. Closing in the other order would merge their reasons
  // as alternatives even though there is no disjunction between them.
  if (left.valence.prn?.reasons?.length && right.valence.prn?.reasons?.length && !right.valence.prn.conditional &&
      left.valence.instructionConditionAntecedents?.some(guard => !guard.clinicalGuard &&
        guard.prnReading?.conditional && guard.sourceEnd <= guard.targetStart &&
        procedureAdministrationConjunction(left, guard.frames))) return undefined;
  let prn = mergePrn(left.valence.prn, right.valence.prn);
  if (prn === undefined && left.valence.prn && right.valence.prn) {
    return undefined;
  }
  // An adjustment selector following a complete Pause and its selected Then
  // belongs to the successor Amount. Generic unification must not attach that
  // still-unmeasured selector backward to the paused action.
  for (const [prior, adjustment] of [[left, right], [right, left]]) {
    const pause = prior.cont.clinicalAdjunct?.treatmentPause;
    if (pause && !prior.head.dose && !adjustment.head.dose && adjustment.cont.regimenAdjustment &&
        prior.cont.instructionRelationMarkers?.some(marker => marker.kind === "then" &&
          pause.range.end <= marker.sourceRange.start)) return undefined;
  }
  if (!sameOptionalScalar(left.cont.regimenAdjustment, right.cont.regimenAdjustment)) return undefined;
  const regimenAdjustment = mergeOptionalScalar(left.cont.regimenAdjustment, right.cont.regimenAdjustment);
  const condition = mergeCondition(left.cont.condition, right.cont.condition);
  if (condition === undefined && left.cont.condition && right.cont.condition) return undefined;
  let clinicalAdjunct = mergeClinicalAdjunct(
    left.cont.clinicalAdjunct,
    right.cont.clinicalAdjunct
  );
  if (clinicalAdjunct === undefined &&
      left.cont.clinicalAdjunct && right.cont.clinicalAdjunct) return undefined;
  // A coded end cannot also close a treatment when the very same Until
  // complement completes a local procedure. Its full Action constituent
  // remains available with the selected Activity and its original scope.
  const end = clinicalAdjunct?.courseEnd;
  if (end?.anchor === "coded-event" && instructionActions?.length) {
    const coding = end.contextCode?.coding?.[0];
    if (coding?.code && coding.system) for (const evidence of clinicalAdjunct?.evidence ?? []) {
      if (evidence.kind !== "course-boundary") continue;
      for (const range of evidence.ranges) {
        const scope = selectedActionScope(range, instructionActions, dose, method, undefined, AdviceArgumentRole.Activity);
        const arg = scope.argument;
        if (scope.attachmentClass === "procedure" && scope.owner && arg?.relation === AdviceRelation.Until &&
            arg.span && scope.owner.span.start < range.start && range.start < arg.span.start &&
            arg.span.end === range.end && range.end <= scope.owner.span.end &&
            arg.coding?.code === coding.code && arg.coding.system === coding.system) return undefined;
      }
    }
  }
  // A proved local clock on a measured restriction is an argument
  // of that directive. Its actual clock remains in temporal valence
  // and the withholding target; an independent schedule would give
  // the terminal restriction a second, incorrect receiving role.
  if (!dose && !method && schedule?.attachmentClass === "procedure" &&
      schedule.timeOfDay?.length === 1 && clocks?.length === 1 &&
      instructionActions?.length === 1 && instructionWithholding?.length === 1) {
    const clock = clocks[0], member = instructionWithholding[0], action = instructionActions[0];
    if (clock.selectedScope === "procedure" && clock.owner && clock.values.length === 1 &&
        clock.values[0] === schedule.timeOfDay[0] && member.target.timeOfDay?.length === 1 &&
        member.target.timeOfDay[0] === clock.values[0] && member.target.dose &&
        !member.target.hasUnconsumedSource && !member.requiresNegation && !member.adviceOnly &&
        selectedActionOrigin(clock.owner) === selectedActionOrigin(action) &&
        selectedActionOrigin(member.frame) === selectedActionOrigin(action) &&
        clock.arguments?.length === 1) {
      const time = clock.arguments[0];
      // A selected relation can rebase the clock and Action argument
      // independently. The same typed source extent and semantic value
      // still denote one original daughter of the same Action.
      let observed = false;
      for (const argument of action.args) {
        if (argument.role !== AdviceArgumentRole.Time || !argument.span || !time.span ||
            argument.span.start !== time.span.start || argument.span.end !== time.span.end ||
            !equalStructuredValues(argument, time)) continue;
        if (observed) { observed = false; break; }
        observed = true;
      }
      if (observed) schedule = undefined;
    }
  }
  const calendarWithholding = selectedWithholdingCalendar(instructionWithholding, constraints, instructionActions, dose);
  if (calendarWithholding?.adjunct) {
    clinicalAdjunct = mergeClinicalAdjunct(clinicalAdjunct, calendarWithholding.adjunct);
    if (!clinicalAdjunct) return undefined;
  }
  const pending = clinicalAdjunct?.conditionTarget;
  // A weekday limit tests the selected positions strictly on either
  // side of its boundary. A point on a stated clock already has a slot.
  if (pending?.excludedWeekdays?.length && (pending.clockLimit ||
      pending.timeOfDay?.length && !left.head.schedule?.timeOfDay?.length) && !pending.condition && !pending.allocationUnresolved && !condition && !prn &&
      left.head.dose?.actionBinding && !right.head.dose && !right.cont.guard &&
      pending.sourceActionRanges?.length === 1 && right.valence.instructionActions?.length === 1) {
    const source = pending.sourceActionRanges[0], frame = right.valence.instructionActions[0];
    if (frame.span.start === source.start && frame.span.end === source.end &&
        (pending.clockLimit || measuredWeekdayPoint(pending)) && deferredMeasuredWindow(pending, left, frame))
      clinicalAdjunct = { ...clinicalAdjunct!, conditionTarget: { ...pending, allocationUnresolved: true } };
  }
  if (pending?.incompleteClockWindow && !pending.allocationUnresolved && dose?.actionBinding &&
      (!pending.dose || sameScalarTargetDose(pending.dose, dose) === true) &&
      !dose.defaulted && dose.attachmentClass !== "procedure" && !prn && !condition)
    clinicalAdjunct = { ...clinicalAdjunct!, conditionTarget: { ...pending, allocationUnresolved: true } };
  let conflictFrame: AdviceFrame | undefined;
  if (dose && (schedule?.timeOfDay?.length ||
      right.valence.instructionWithholding?.some(w => w.target.incompleteClockWindow || w.target.clockWindow || w.target.clockLimit ||
        measuredPendingWindow(w))) && !clinicalAdjunct?.conditionTarget &&
      !clinicalAdjunct?.condition && !condition && !prn && !calendarWithholding) {
    const conflict = conflictingStandingClock(left, right);
    if (conflict) {
      clinicalAdjunct = { localRanges: [], evidence: [], ...clinicalAdjunct, conditionTarget: conflict.target };
      // The same binding proves the omitted medication in an otherwise
      // physical HOLD. Use its selected frame without re-reading the text.
      const owner = instructionActions?.find(action =>
        selectedActionOrigin(action) === selectedActionOrigin(conflict.frame));
      if (owner?.predicate.semanticClass === "retain" &&
          conflict.frame.predicate.semanticClass === "withhold-administration" &&
          owner.args.length === conflict.frame.args.length &&
          owner.args.every((arg, i) => arg === conflict.frame.args[i] && (arg.role === AdviceArgumentRole.Time ||
            (conflict.target.incompleteClockWindow || conflict.target.timeOfDay?.length) &&
            arg.role === AdviceArgumentRole.Amount &&
            arg.quantity && arg.quantity === conflict.target.dose))) {
        conflictFrame = preserveSelectedActionOrigin(owner, { ...owner, predicate: conflict.frame.predicate });
      }
    }
  }
  const standingSite = left.valence.site;
  const referencedDose = pending?.dose;
  if (pending?.site && !pending.members && !pending.quantifier && !pending.condition &&
      !pending.durationBounded && !pending.allocationUnresolved && !pending.hasUnconsumedSource &&
      !pending.timeOfDay?.length && !pending.when?.length && !pending.clockRanges?.length &&
      !pending.clockWindow && !pending.clockLimit && pending.offset === undefined &&
      pending.offsetMin === undefined && pending.offsetMax === undefined &&
      (pending.excludedWeekdays?.length || pending.excludedDates?.length) &&
      dose?.actionBinding && !dose.defaulted && dose.attachmentClass !== "procedure" &&
      referencedDose?.unit === dose.unit && referencedDose?.value === undefined &&
      !referencedDose?.defaulted && !referencedDose?.range && !referencedDose?.comparator &&
      left.head.dose === dose && !right.head.dose && !left.valence.instructionWithholding?.some(x => !x.requiresNegation) &&
      standingSite?.coding?.code && standingSite.actionOwner &&
      selectedActionOrigin(standingSite.actionOwner) === selectedActionOrigin(dose.actionBinding.administration ?? dose.actionBinding.frame) &&
      bodySiteSelectionIncludes(pending.site, { ...standingSite, coding: { ...standingSite.coding, code: standingSite.coding.code } }) &&
      calendarWithholding?.frames.length === 1 && right.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(calendarWithholding.frames[0]) === selectedActionOrigin(right.valence.instructionActions[0]))
    // The right reference has selected the original sole anatomical
    // administration; preserve its numeric Amount and commit its calendar
    // with the same restriction operation as other selected exclusions.
    clinicalAdjunct = { ...clinicalAdjunct!, excludedWeekdays: appendUnique(clinicalAdjunct?.excludedWeekdays, pending.excludedWeekdays),
      excludedDates: appendUnique(clinicalAdjunct?.excludedDates, pending.excludedDates) };
  schedule = selectCalendarRestriction(schedule, clinicalAdjunct, constraints);
  const scopedWithholding = calendarWithholding?.frames ?? clinicalAdjunct?.withholding?.frames;
  const adviceWithholding = selectedUnresolvedWithholdingAdvice(left, right, dose, instructionWithholding, instructionActions);
  const selectedWithholding = conflictFrame || adviceWithholding
    ? [...scopedWithholding ?? [], ...conflictFrame ? [conflictFrame] : [], ...adviceWithholding ?? []]
    : scopedWithholding;
  if (selectedWithholding?.length) {
    const updated = applySelectedWithholdingUpdate(selectedWithholding, instructionActions, instructions);
    instructionActions = updated.actions;
    instructions = updated.instructions;
  }
  // A head and its local interval can compose separately. Retain
  // the same complete instruction as the lexical directive supplies,
  // including a physical HOLD that has no medication target.
  if (constraints && instructionWithholding && instructionActions) for (const constraint of constraints) {
    const owner = constraint.owner;
    if (!owner || constraint.selectedScope !== "procedure" || !constraint.value.clockWindow) continue;
    const frame = instructionActions.find(value => selectedActionOrigin(value) === selectedActionOrigin(owner));
    if (!frame || !instructionWithholding.some(value =>
        selectedActionOrigin(value.frame) === selectedActionOrigin(frame)) ||
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Time &&
          arg.span?.start === constraint.sourceRange.start && arg.span.end === constraint.sourceRange.end) ||
        instructions?.some(row => row.frames?.some(value =>
          selectedActionOrigin(value) === selectedActionOrigin(frame)))) continue;
    instructions = mergeInstructions(instructions, [{ text: frame.sourceText, frames: [frame] }]);
  }
  let coordinationMarker = mergeCoordinationMarker(
    left.cont.coordinationMarker,
    right.cont.coordinationMarker
  );
  if (coordinationMarker === undefined &&
      left.cont.coordinationMarker && right.cont.coordinationMarker) return undefined;
  // A direct Clock preceding an overt conjunction and a selected NEXT
  // daypart cannot be an occurrence in that NEXT day's scalar schedule.
  // Its original Utterance connector selects the distinct phase instead.
  const nextDay = rightTemporal?.dayOnset, edge = coordinationMarker?.sourceRange;
  if (coordinationMarker?.coordination === "conjunction" && !coordinationMarker.implicit && edge &&
      nextDay?.event && rightTemporal?.singleDayOnset && !rightTemporal.independentPhaseOrigin &&
      !leftTemporal?.dayOnset && right.head.schedule?.phaseStartReference === "treatment-day-start" &&
      !right.head.method && !right.head.dose && edge.end <= nextDay.sourceRange.start &&
      leftTemporal?.clocks?.some(clock => !clock.relation && clock.selectedScope !== "procedure" &&
        clock.sourceRange.end <= edge.start)) return undefined;
  if (prn && coordinationMarker?.coordination === "disjunction" && !coordinationMarker.implicit &&
      coordinationMarker.sourceRange && left.valence.prn && right.valence.prn) {
    const first = left.valence.prn.sourceRange, second = right.valence.prn.sourceRange;
    if (first && second && first.end <= coordinationMarker.sourceRange.start &&
        coordinationMarker.sourceRange.end <= second.start) {
      // A sign that already selected a Method, Amount, or independent
      // adjunct cannot consume this marker as an indication coordinator.
      // The administration-choice construction owns that separate reading.
      if (!indicationOperand(left) || !indicationOperand(right)) return undefined;
      // A trigger belongs to its own symptom. A mixed list has no shared
      // trigger even for two occurrences of the same named symptom.
      prn = { ...prn, sourceRange: { start: first.start, end: second.end },
        triggerPhase: left.valence.prn.triggerPhase === right.valence.prn.triggerPhase
          ? left.valence.prn.triggerPhase : undefined };
      coordinationMarker = undefined;
    }
  }
  let closedTemporalCoordination: HpsgSynsem["cont"]["coordinationMarker"];
  if (coordinationMarker && closesSelectedTemporalCoordination(
      left, right, coordinationMarker, clocks, eventAnchors, eventSelections, instructionActions)) {
    if (redundantEventComplementConjunction(left, right, coordinationMarker, context)) return undefined;
    // A weekday exclusion between the first Clock and the coordinating
    // edge closes that position. Joining the clocks into one schedule here
    // would distribute this local calendar to both. The ordinary weekday
    // coordination can still select each position with its own calendar.
    const edge = coordinationMarker.sourceRange;
    if (edge && !coordinationMarker.implicit && coordinationMarker.coordination === "conjunction" &&
        clinicalAdjunct?.excludedWeekdays?.length && clocks && clocks.length > 1 &&
        clocks.some(clock => clock.selectedScope !== "procedure" && edge.end <= clock.sourceRange.start)) {
      for (const calendar of clinicalAdjunct.evidence) {
        if (calendar.kind !== "calendar-exclusion") continue;
        for (const range of calendar.ranges) if (range.end <= edge.start && clocks.some(clock =>
          clock.selectedScope !== "procedure" && clock.sourceRange.end <= range.start)) return undefined;
      }
    }
    closedTemporalCoordination = coordinationMarker;
    coordinationMarker = undefined;
  }
  // When the two Time daughters select this same implicit link, the
  // punctuation has discharged its role inside the coordinated Time.
  let closedTemporalDelimiter = closedTemporalCoordination?.implicit ? closedTemporalCoordination.sourceRange : undefined;
  // A procedure can select a postposed clock across an implicit
  // delimiter. Close only that boundary once the recipient is proven,
  // leaving a following coordinator free to join the time arguments.
  const clockJoin = coordinationMarker?.sourceRange;
  if (clockJoin && coordinationMarker === right.cont.coordinationMarker &&
      coordinationMarker?.implicit && coordinationMarker.coordination === "conjunction" &&
      left.valence.instructionActions?.length === 1 && !leftTemporal?.clocks?.length &&
      !right.head.method && !right.head.dose && !right.valence.instructionActions?.length &&
      rightTemporal?.clocks?.length && clocks?.length === rightTemporal.clocks.length &&
      clocks[0].owner && left.valence.instructionActions[0].span.end <= clockJoin.start &&
      selectedActionOrigin(clocks[0].owner) === selectedActionOrigin(left.valence.instructionActions[0]) &&
      clocks.every(clock => clockJoin.end <= clock.sourceRange.start && clock.selectedScope === "procedure" &&
        clock.owner === clocks[0].owner)) {
    closedTemporalDelimiter = clockJoin;
    coordinationMarker = undefined;
  }
  if (leftTemporal?.clocks?.length && !left.head.method && !left.head.dose &&
      !left.valence.instructionActions?.length && right.valence.instructionActions?.length &&
      (right.valence.instructionActions.length === 1 ||
       clocks?.[0].owner && selectedActionOrigin(clocks[0].owner) === selectedActionOrigin(right.valence.instructionActions[0]) &&
       sharedSignedClockRecipients(right, right.valence.instructionActions, right.valence.instructionCoordinations ?? left.valence.instructionCoordinations)) &&
      clocks?.length === leftTemporal.clocks.length && (
        clocks[0].owner && clocks.every(point => point.selectedScope === "procedure" && point.owner === clocks[0].owner) ||
        (right.head.method || right.head.dose?.actionBinding) &&
        !rightTemporal?.clocks?.length && unboundClockPositions(left) &&
        clocks.every(point => point.selectedScope === "administration" &&
          point.values.every(value => (schedule?.timeOfDay?.indexOf(value) ?? -1) >= 0)))) {
    const edge = left.cont.instructionRelationMarkers?.find(value => value.implicit && value.kind === AdviceRelation.Then &&
      clocks[clocks.length - 1].sourceRange.end <= value.sourceRange.start &&
      value.sourceRange.end <= right.valence.instructionActions![0].span.start);
    if (edge) {
      closedTemporalDelimiter = edge.sourceRange;
      if (coordinationMarker?.implicit && coordinationMarker.sourceRange?.start === edge.sourceRange.start &&
          coordinationMarker.sourceRange.end === edge.sourceRange.end) coordinationMarker = undefined;
    }
  }
  if (coordinationMarker && closesInstructionEventCoordination(left, right, coordinationMarker, eventSelections)) {
    if (coordinationMarker.implicit) closedTemporalDelimiter = coordinationMarker.sourceRange;
    coordinationMarker = undefined;
  }
  // A fronted start date selects the following administration. Its own
  // punctuation is neither a second Action nor a pending sequence boundary.
  const dateJoin = coordinationMarker?.sourceRange;
  if (dateJoin && coordinationMarker === left.cont.coordinationMarker &&
      coordinationMarker?.implicit && coordinationMarker.coordination === "conjunction" &&
      !left.head.method && !left.head.dose && !left.valence.instructionActions?.length &&
      leftSchedule?.boundsStart && leftSchedule.sourceRanges?.length === 1 &&
      leftSchedule.sourceRanges[0].end <= dateJoin.start && schedule?.boundsStart === leftSchedule.boundsStart &&
      right.head.method?.headClass === "administration" && right.head.method.sourceRange &&
      dateJoin.end <= right.head.method.sourceRange.start &&
      left.cont.instructionRelationMarkers?.some(marker => marker.implicit && marker.kind === AdviceRelation.Then &&
        marker.sourceRange.start === dateJoin.start && marker.sourceRange.end === dateJoin.end)) {
    closedTemporalDelimiter = dateJoin;
    coordinationMarker = undefined;
  }
  const cadenceJoin = coordinationMarker?.sourceRange;
  const leftCadenceRanges = leftTemporal?.recurrenceRanges;
  const rightCadenceRanges = rightTemporal?.recurrenceRanges;
  // A postposed predicate has already selected the Repeat's cadence.
  // Its own trailing medication count closes the intervening delimiter,
  // without supplying another Action, Amount or executable interval.
  if (cadenceJoin && coordinationMarker === right.cont.coordinationMarker && coordinationMarker?.implicit &&
      coordinationMarker.coordination === "conjunction" && !leftSchedule && !left.head.dose &&
      !right.head.dose && !right.head.method && !right.valence.instructionActions?.length &&
      rightSchedule?.countMax && schedule?.countMax === rightSchedule.countMax &&
      rightTemporal?.constraints?.length === 1 && left.valence.instructionActions?.length === 1 &&
      left.cont.scopedAdministrations?.length === 1) {
    const count = rightTemporal.constraints[0], action = left.valence.instructionActions[0];
    const guard = left.cont.scopedAdministrations[0].condition;
    if (!count.owner && count.occurrenceScope === "medication" && count.value.countMax === schedule.countMax &&
        cadenceJoin.end <= count.sourceRange.start && guard.sourceEnd === cadenceJoin.start &&
        guard.frames.length === 1 && guard.frames[0] === action && unmeasuredRepeat(action) &&
        action.args.length === 1 && isCadenceArgument(action.args[0]) &&
        action.args[0].span && action.args[0].span.end <= guard.sourceStart) {
      closedTemporalDelimiter = cadenceJoin;
      coordinationMarker = undefined;
    }
  }
  // A compatible counted cadence refines its selected period-only complement.
  // Their own implicit delimiter closes here; an independent right head or
  // Amount still requires the ordinary utterance construction.
  if (cadenceJoin && coordinationMarker?.implicit && coordinationMarker.coordination === "conjunction" &&
      leftSchedule && rightSchedule && schedulePeriodMatches(leftSchedule, rightSchedule) &&
      (leftSchedule.frequency === undefined) !== (rightSchedule.frequency === undefined) &&
      !right.head.method && !right.head.dose && !right.valence.instructionActions?.length &&
      leftTemporal?.independentFrequency && rightTemporal?.independentFrequency &&
      leftCadenceRanges?.length && rightCadenceRanges?.length &&
      leftCadenceRanges.every(range => range.end <= cadenceJoin.start) &&
      rightCadenceRanges.every(range => cadenceJoin.end <= range.start)) {
    closedTemporalDelimiter = cadenceJoin;
    coordinationMarker = undefined;
  }
  // An occurrence ceiling and its independently stated cadence select one another,
  // not the surrounding sequence. A ceiling alone cannot supply a recurrence.
  if (cadenceJoin && coordinationMarker?.implicit && coordinationMarker.coordination === "conjunction" &&
      !right.head.method && !right.head.dose && !right.valence.instructionActions?.length &&
      !left.cont.utterance && !right.cont.utterance && leftSchedule && rightSchedule && schedule?.occurrenceCap) {
    const limitFirst = !!leftSchedule.occurrenceCap;
    const limit = limitFirst ? leftTemporal : rightTemporal, cadence = limitFirst ? rightTemporal : leftTemporal;
    const bound = limit?.constraints?.length === 1 && limit.constraints[0];
    const capSource = (limitFirst ? leftSchedule : rightSchedule).sourceRanges;
    const position = cadence?.independentCadence && cadence.recurrenceRanges?.length === 1 && cadence.recurrenceRanges[0];
    if (bound && !bound.owner && bound.occurrenceScope === "medication" &&
        sameOccurrenceCap(bound.value.occurrenceCap, schedule.occurrenceCap) && capSource?.length === 1 &&
        capSource[0].start === bound.sourceRange.start && capSource[0].end === bound.sourceRange.end &&
        !limit?.independentCadence && position && !cadence?.constraints?.length &&
        (limitFirst ? bound.sourceRange.end <= cadenceJoin.start && cadenceJoin.end <= position.start
          : position.end <= cadenceJoin.start && cadenceJoin.end <= bound.sourceRange.start)) {
      closedTemporalDelimiter = cadenceJoin;
      coordinationMarker = undefined;
    }
  }
  const elapsedJoin = coordinationMarker?.sourceRange;
  const beforeDuration = left.valence.temporal?.durations;
  const afterDuration = right.valence.temporal?.durations;
  // An implicit delimiter can join two unlike local temporal complements.
  // An independent right Action or Amount keeps its own sequence obligation.
  if (elapsedJoin && coordinationMarker?.implicit && coordinationMarker.coordination === "conjunction" &&
      left.head.schedule && right.head.schedule && !right.head.method && !right.head.dose &&
      !right.valence.instructionActions?.length && beforeDuration?.length === 1 && afterDuration?.length === 1 &&
      beforeDuration[0].kind !== afterDuration[0].kind &&
      beforeDuration[0].sourceRange.end <= elapsedJoin.start &&
      elapsedJoin.end <= afterDuration[0].sourceRange.start) {
    closedTemporalDelimiter = elapsedJoin;
    coordinationMarker = undefined;
  }
  if (coordinationMarker?.coordination === "conjunction" && coordinationMarker.sourceRange &&
      left.valence.temporal?.constraints?.length && right.valence.temporal?.constraints?.length) {
    const weekdayClose = left.head.dose && markedWeekdayHold(right) ? "close-implicit" : tryCloseWeekdayCoordination(
      left.valence.temporal.constraints, right.valence.temporal.constraints, coordinationMarker, dose, temporalContext);
    if (weekdayClose === "reject") return undefined;
    if (weekdayClose === "close-implicit") {
      closedTemporalDelimiter = coordinationMarker.sourceRange;
      coordinationMarker = undefined;
    } else if (weekdayClose === "close") {
      coordinationMarker = undefined;
    }
  }
  const siteRelativeMarker = left.cont.siteRelativeMarker || right.cont.siteRelativeMarker
    ? mergeStructuredFeature(left.cont.siteRelativeMarker, right.cont.siteRelativeMarker)
    : undefined;
  if (siteRelativeMarker === undefined &&
      left.cont.siteRelativeMarker && right.cont.siteRelativeMarker) return undefined;
  const sitePredicate = left.cont.sitePredicate || right.cont.sitePredicate
    ? mergeStructuredFeature(left.cont.sitePredicate, right.cont.sitePredicate)
    : undefined;
  if (sitePredicate === undefined && left.cont.sitePredicate && right.cont.sitePredicate) {
    return undefined;
  }
  const siteRestriction = left.cont.siteRestriction || right.cont.siteRestriction
    ? mergeStructuredFeature(left.cont.siteRestriction, right.cont.siteRestriction)
    : undefined;
  if (siteRestriction === undefined &&
      left.cont.siteRestriction && right.cont.siteRestriction) return undefined;

  const supports = left.valence.instructionSupports?.length || right.valence.instructionSupports?.length
    ? composeInstructionSupports(left.valence.instructionSupports, right.valence.instructionSupports,
      left.cont.clinicalAdjunct, right.cont.clinicalAdjunct, instructionActions, dose, method) : undefined;
  if (supports) {
    if (!selectedSupportConditionsCompatible(supports.supports, instructionConditionAntecedents)) return undefined;
    instructionActions = supports.actions;
  }
  return {
    prn, regimenAdjustment, condition, clinicalAdjunct, schedule, instructionActions, instructions,
    coordinationMarker, closedTemporalDelimiter, closedTemporalCoordination, siteRelativeMarker, sitePredicate, siteRestriction,
    instructionSupports: supports?.supports?.length ? supports.supports : undefined
  };
}

/** A conditioned Repeat without its own amount selects the preceding PRN
 * dose. Its recurrence belongs to that administration. Keep the predicate
 * itself local to the Repeat and leave unrelated procedures untouched. */
function bindPrnRepeatCadence(left: HpsgSynsem, right: HpsgSynsem, result: HpsgSynsem): HpsgSynsem {
  const dose = left.head.dose, scopes = right.cont.scopedAdministrations;
  if (!dose || dose.defaulted || dose.attachmentClass === "procedure" || !left.valence.prn?.enabled ||
      left.head.schedule?.period || right.head.dose || right.head.method || right.valence.prn ||
      scopes?.length !== 1 || result.cont.scopedAdministrations?.length !== 1) return result;
  const scope = scopes[0], cadence = scope.head.schedule;
  const frame = scope.condition.frames[0], time = frame?.args[0];
  if (!cadence?.period || !cadence.periodUnit || cadence.sourceRanges?.length !== 1 ||
      (cadence.frequency ?? 1) !== 1 || cadence.frequencyMax !== undefined ||
      scope.condition.frames.length !== 1 || frame?.args.length !== 1 || time?.role !== AdviceArgumentRole.Time ||
      !time.span || time.span.start !== cadence.sourceRanges[0].start || time.span.end !== cadence.sourceRanges[0].end ||
      scope.condition.relation !== AdviceRelation.If) return result;
  const guard = scope.condition.predicate;
  if (!guard || "operator" in guard) return result;
  // A persistence guard can qualify a repeat of the same PRN technique.
  // Keep the guard on Repeat. Only its interval belongs to the medication.
  if (guard.conceptId !== "needed") {
    const method = left.head.method?.coding;
    if (guard.aspect !== "persists" || !method?.code || !method.system ||
        !frame.predicate.semanticComponents?.some(component => component.role === "technique" &&
          sameCoding(component.coding, method))) return result;
  }
  const head = selectedActionPredecessor(frame), actions = result.valence.instructionActions;
  if (!head || head.args.length || !unmeasuredRepeat(head) || (!actions || actions.indexOf(frame) < 0)) return result;
  const schedule = mergeSchedule(result.head.schedule, cadence);
  if (!schedule) return result;
  const selected = { ...scope, head: { ...scope.head, schedule: undefined },
    condition: { ...scope.condition, frames: [head] } };
  result = publishSelectedActionOccurrences(result, result.head.method,
    actions.map(action => action === frame ? head : action));
  // The complete predicate keeps the interval in its authored extent.
  // Only the retained command contributes wording to the patient instruction.
  const { sourceStart, sourceEnd, targetStart, targetEnd, fullText } = scope.condition;
  let patientInstruction = result.valence.patientInstruction;
  if (sourceEnd <= targetStart && targetEnd === time.span.end && head.span.end <= time.span.start &&
      patientInstruction?.text === fullText && !left.valence.patientInstruction)
    patientInstruction = { text: fullText.slice(0, head.span.end - sourceStart) };
  return { ...result, head: { ...result.head, schedule },
    valence: { ...result.valence, patientInstruction, temporal: { ...result.valence.temporal,
      recurrenceRanges: cadence.sourceRanges, independentCadence: true } },
    cont: { ...result.cont, scopedAdministrations: [selected] } };
}

/** A selected period may repeat once per Event; an explicitly counted
 * daily schedule must instead retain its own authored cardinality. */
export function dailyCountFromPositions(schedule: HpsgScheduleFeature,
  temporal: HpsgSynsem["valence"]["temporal"]): boolean {
  return schedule.period === 1 && schedule.periodUnit === FhirPeriodUnit.Day &&
    !!(temporal?.dailyFrequencyDefault || temporal?.countCadences?.length && !schedule.timingCode);
}

/** Bare daily cadences repeat the selected positions. A stated count
 * owns its cardinality. An implicit delimiter does not introduce a
 * separate position, nor does a clock qualifying one Event. */
export function selectedDailyCadence(
  schedule: HpsgScheduleFeature, temporal: NonNullable<HpsgSynsem["valence"]["temporal"]>,
  selections: HpsgSynsem["cont"]["eventSelections"]
): HpsgScheduleFeature {
  if (!dailyCountFromPositions(schedule, temporal)) return schedule;
  return selectedPositionCadence(schedule, temporal, selections);
}

export function selectedPositionCadence(
  schedule: HpsgScheduleFeature, temporal: NonNullable<HpsgSynsem["valence"]["temporal"]>,
  selections: HpsgSynsem["cont"]["eventSelections"]
): HpsgScheduleFeature {
  if (schedule.frequencyMax !== undefined || schedule.periodMax !== undefined ||
      schedule.eventAlternatives?.length || schedule.activityTiming?.length || schedule.clockWindow ||
      schedule.eventWindow) return schedule;
  const clocks = schedule.timeOfDay, events = schedule.when;
  if (!clocks?.length) {
    // A single coordinated Event phrase supplies its own positions. Its
    // shared offset belongs to all of them. A separate daypart qualifier
    // or a procedure elsewhere in the clause supplies no extra position.
    // Another recurrence can supply an explicit count alongside the period.
    if (!events || events.length < 2 || schedule.frequency === events.length ||
        temporal.recurrenceRanges?.length !== 1 && !ordinalWeekdaySelectorDefault(schedule, temporal)) return schedule;
    for (const selection of selections ?? []) {
      const anchors = selection.timing?.anchors;
      if (selection.representation !== "schedule" || selection.coordination !== "conjunction" ||
          anchors?.length !== events.length ||
          !anchors.every(anchor => anchor.selectedScope !== "procedure" && events.indexOf(anchor.event) >= 0)) continue;
      const count = namedDailyEventCount(events);
      if (count && count > 1 && count !== schedule.frequency) return dividedFrequency(schedule, count);
    }
    return schedule;
  }
  if (schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return schedule;
  // A bare daily cadence distributes over distinct selected Clock
  // positions. The same daughter may carry several coordinated times.
  // An explicitly counted cadence or local procedural limit stays intact.
  if (!events?.length) {
    if (clocks.length < 2 || clocks.length === schedule.frequency ||
        !temporal.clocks?.length || temporal.clocks.some(clock =>
          clock.relation || clock.selectedScope === "procedure")) return schedule;
    // A calendar count comes from the actual list conjunction.
    // Unconnected opportunities do not prescribe additional doses.
    if (schedule.periodUnit !== FhirPeriodUnit.Day) {
      const first = temporal.clocks[0], last = temporal.clocks[temporal.clocks.length - 1];
      if (!temporal.coordinationRanges?.some(link => !link.implicit && link.coordination === "conjunction" &&
          first.sourceRange.start < link.start && link.end < last.sourceRange.end)) return schedule;
    }
    return dividedFrequency(schedule, clocks.length);
  }
  const count = events.length + clocks.length;
  for (const link of temporal.coordinationRanges ?? []) {
    if (link.implicit || link.coordination !== "conjunction") continue;
    for (const anchor of temporal.eventAnchors ?? []) {
      if (anchor.selectedScope === "procedure" || events.indexOf(anchor.event) < 0) continue;
      for (const clock of temporal.clocks ?? []) {
        if (clock.selectedScope === "procedure" || !clock.values.some(value => clocks.indexOf(value) >= 0)) continue;
        const a = anchor.sourceRange, b = clock.sourceRange;
        if (a.end <= link.start && link.end <= b.start || b.end <= link.start && link.end <= a.start)
          return dividedFrequency(schedule, count);
      }
    }
  }
  // In a coordinated Event list, a precise clock can realize one
  // of its positions. That qualified anchor is absent from WHEN.
  for (const event of selections ?? []) {
    const anchors = event.timing?.anchors;
    if (event.coordination === "conjunction" && event.representation === "schedule" &&
        anchors?.length === count && anchors.some(a => events.indexOf(a.event) < 0) &&
        events.every(code => anchors.some(a => a.event === code))) return dividedFrequency(schedule, count);
  }
  return schedule;
}

/** Original selected head constructor after neither actual child head wins. */
function constructUnifiedHead(method: HpsgSynsem["head"]["method"],
  route: HpsgSynsem["head"]["route"], dose: HpsgSynsem["head"]["dose"],
  schedule: HpsgSynsem["head"]["schedule"]): HpsgSynsem["head"] {
  return { method, route, dose, schedule };
}

function constructUnifiedContent(value: HpsgSynsem["cont"]): HpsgSynsem["cont"] {
  const { clauseKind, administrationTechnique, regimenAdjustment, condition, clinicalAdjunct,
    scopedAdministrations, scopeClosed, coordinationMarker } = value;
  return { clauseKind, administrationTechnique, regimenAdjustment, condition, clinicalAdjunct,
    scopedAdministrations, scopeClosed, coordinationMarker };
}

/** The original default valence record. Every value is an actual selected
 * native value; source materialization uses this same constructor. */
function constructUnifiedValence(value: HpsgSynsem["valence"]): HpsgSynsem["valence"] {
  const { site, prn, temporal, instructionActions, instructionDirectives, instructionCoordinations,
    instructionAmounts, instructionReferences, instructionCondition,
    instructionConditionAntecedents, instructionWithholding } = value;
  const result: HpsgSynsem["valence"] = {
    site, prn, temporal, instructionActions, instructionDirectives, instructionCoordinations,
    instructionAmounts, instructionReferences, instructionCondition,
    instructionConditionAntecedents, instructionWithholding
  };
  if (value.instructionSupports !== undefined) result.instructionSupports = value.instructionSupports;
  if (value.instructionManners !== undefined) result.instructionManners = value.instructionManners;
  if (value.relativeInterval !== undefined) result.relativeInterval = value.relativeInterval;
  result.opaqueInstruction = value.opaqueInstruction;
  result.instructions = value.instructions;
  result.patientInstruction = value.patientInstruction;
  return result;
}

function buildUnifiedSynsem(
  left: HpsgSynsem,
  right: HpsgSynsem,
  method: HpsgSynsem["head"]["method"],
  route: HpsgSynsem["head"]["route"],
  dose: HpsgSynsem["head"]["dose"],
  schedule: HpsgSynsem["head"]["schedule"],
  site: HpsgSynsem["valence"]["site"],
  temporal: HpsgSynsem["valence"]["temporal"],
  instructionActions: HpsgSynsem["valence"]["instructionActions"],
  instructionAmounts: HpsgSynsem["valence"]["instructionAmounts"],
  instructionReferences: HpsgSynsem["valence"]["instructionReferences"],
  instructionCondition: HpsgSynsem["valence"]["instructionCondition"],
  instructionConditionAntecedents: HpsgSynsem["valence"]["instructionConditionAntecedents"],
  instructionWithholding: HpsgSynsem["valence"]["instructionWithholding"],
  instructionManners: HpsgSynsem["valence"]["instructionManners"],
  relativeInterval: HpsgSynsem["valence"]["relativeInterval"],
  instructions: HpsgSynsem["valence"]["instructions"],
  eventSelections: HpsgSynsem["cont"]["eventSelections"],
  adjunct: UnifiedAdjunctState | undefined
): HpsgSynsem {
  const prn = adjunct?.prn;
  const marker = adjunct?.closedTemporalCoordination;
  if (marker?.sourceRange && temporal) {
    const link = { ...marker.sourceRange, coordination: marker.coordination, ...(marker.implicit ? { implicit: true as const } : {}) };
    temporal = { ...temporal, coordinationRanges: insertTemporalCoordination(temporal.coordinationRanges, link) };
  }
  if (schedule?.frequency !== undefined && temporal &&
      (schedule.timeOfDay?.length ? schedule.timeOfDay.length > 1 || schedule.when?.length :
        schedule.when && schedule.when.length > 1))
    schedule = selectedDailyCadence(schedule, temporal, eventSelections);
  const instructionSupports = adjunct?.instructionSupports;
  const instructionDirectives = mergeInstructionDirectives(left.valence.instructionDirectives, right.valence.instructionDirectives);
  const instructionCoordinations = mergeInstructionCoordinations(left.valence.instructionCoordinations, right.valence.instructionCoordinations);
  const opaqueInstruction = left.valence.opaqueInstruction ?? right.valence.opaqueInstruction;
  const patientInstruction = mergePatientInstruction(
    left.valence.patientInstruction, right.valence.patientInstruction);
  let valence: HpsgSynsem["valence"];
  // Nominal, maximum and Site-ellipsis obligations are consumed by this
  // construction, so a daughter carrying one cannot supply the result shell.
  if (left.valence.nominalArgument === undefined && left.valence.maximumBound === undefined &&
      left.valence.instructionSiteEllipsis === undefined &&
      left.valence.site === site &&
      left.valence.prn === prn &&
      left.valence.temporal === temporal &&
      left.valence.instructionActions === instructionActions &&
      left.valence.instructionDirectives === instructionDirectives &&
      left.valence.instructionCoordinations === instructionCoordinations &&
      left.valence.instructionAmounts === instructionAmounts &&
      left.valence.instructionReferences === instructionReferences &&
      left.valence.instructionCondition === instructionCondition &&
      left.valence.instructionConditionAntecedents === instructionConditionAntecedents &&
      left.valence.instructionWithholding === instructionWithholding &&
      left.valence.instructionSupports === instructionSupports &&
      left.valence.instructionManners === instructionManners &&
      left.valence.relativeInterval === relativeInterval &&
      left.valence.opaqueInstruction === opaqueInstruction &&
      left.valence.instructions === instructions &&
      left.valence.patientInstruction === patientInstruction) {
    valence = left.valence;
  } else if (right.valence.nominalArgument === undefined && right.valence.maximumBound === undefined &&
      right.valence.instructionSiteEllipsis === undefined &&
      right.valence.site === site &&
      right.valence.prn === prn &&
      right.valence.temporal === temporal &&
      right.valence.instructionActions === instructionActions &&
      right.valence.instructionDirectives === instructionDirectives &&
      right.valence.instructionCoordinations === instructionCoordinations &&
      right.valence.instructionAmounts === instructionAmounts &&
      right.valence.instructionReferences === instructionReferences &&
      right.valence.instructionCondition === instructionCondition &&
      right.valence.instructionConditionAntecedents === instructionConditionAntecedents &&
      right.valence.instructionWithholding === instructionWithholding &&
      right.valence.instructionSupports === instructionSupports &&
      right.valence.instructionManners === instructionManners &&
      right.valence.relativeInterval === relativeInterval &&
      right.valence.opaqueInstruction === opaqueInstruction &&
      right.valence.instructions === instructions &&
      right.valence.patientInstruction === patientInstruction) {
    valence = right.valence;
  } else {
    valence = constructUnifiedValence({
      site, prn, temporal, instructionActions, instructionDirectives, instructionCoordinations,
      instructionAmounts, instructionReferences, instructionCondition,
      instructionConditionAntecedents, instructionWithholding, instructionSupports,
      instructionManners, relativeInterval, opaqueInstruction, instructions, patientInstruction
    });
  }
  const content = constructUnifiedContent({
    clauseKind: left.cont.clauseKind ?? right.cont.clauseKind,
    administrationTechnique: left.cont.administrationTechnique ?? right.cont.administrationTechnique,
    regimenAdjustment: adjunct?.regimenAdjustment,
    condition: adjunct?.condition,
    clinicalAdjunct: adjunct?.clinicalAdjunct,
    scopedAdministrations: mergeScopeLists(
      left.cont.scopedAdministrations,
      right.cont.scopedAdministrations,
      sameScopedAdministration
    ),
    scopeClosed: left.cont.scopeClosed || right.cont.scopeClosed ? true : undefined,
    coordinationMarker: adjunct?.coordinationMarker
  });
  if (left.cont.instructionRelations?.length || right.cont.instructionRelations?.length ||
      left.cont.instructionRelationMarkers?.length || right.cont.instructionRelationMarkers?.length) {
    Object.assign(content, mergeInstructionRelationContent(left, right));
  }
  // This selected comma joins the temporal complements, rather than an open sequence
  // between administrations. Keep every other authored relation marker intact.
  if (adjunct?.closedTemporalDelimiter) {
    content.instructionRelationMarkers = removeClosedTemporalDelimiter(
      content.instructionRelationMarkers, adjunct.closedTemporalDelimiter);
  }
  const finalDose = selectPreparedDoseAdministration(dose, instructionActions);
  const head: HpsgSynsem["head"] =
    left.head.method === method && left.head.route === route &&
      left.head.dose === finalDose && left.head.schedule === schedule ? left.head
    : right.head.method === method && right.head.route === route &&
      right.head.dose === finalDose && right.head.schedule === schedule ? right.head
    : constructUnifiedHead(method, route, finalDose, schedule);
  const scopeRequirements = mergeScopeLists(
    left.nonlocal?.scopeRequirements, right.nonlocal?.scopeRequirements, sameCondition);
  const result: HpsgSynsem = {
    head,
    valence,
    cont: content,
    nonlocal: scopeRequirements !== undefined ? { scopeRequirements } : EMPTY_UNIFIED_NONLOCAL
  };
  // Keep absent optional features absent. Otherwise every ordinary chart key
  // and semantic comparison pays to walk three unused site-relative fields.
  // This changes representation cost, never which licensed signs can combine.
  if (eventSelections) result.cont.eventSelections = eventSelections;
  if (adjunct?.siteRelativeMarker) result.cont.siteRelativeMarker = adjunct.siteRelativeMarker;
  if (adjunct?.sitePredicate) result.cont.sitePredicate = adjunct.sitePredicate;
  if (adjunct?.siteRestriction) result.cont.siteRestriction = adjunct.siteRestriction;
  return result;
}

function eventMaySupplyOwnedAmount(events: HpsgSynsem["cont"]["eventSelections"]): boolean {
  if (events) for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event?.representation !== "instruction" || !event.arguments) continue;
    for (let j = 0; j < event.arguments.length; j++) {
      const argument = event.arguments[j];
      if (argument.quantity && argument.span) return true;
    }
  }
  return false;
}

function hasClinicalOperand(source: HpsgSynsem): boolean {
  const valence = source.valence, cont = source.cont;
  return Boolean(valence.prn || cont.regimenAdjustment || cont.condition || cont.clinicalAdjunct ||
    cont.coordinationMarker || cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction ||
    valence.instructionSupports?.length);
}

/** A directional Event selects its adjacent measure before it can
 * attach as an unheaded Duration or to a non-directional MealState.
 * Without that left Event, a bare measure remains unresolved. */
function localEventMeasure(
  left: HpsgSynsem, right: HpsgSynsem, context: HpsgUnificationContext
): boolean {
  const tokens = context.sourceTokens, duration = right.valence.temporal?.durations?.[0];
  if (!tokens || !left.cont.eventSelections) return false;
  const span = duration?.kind === "duration" && !duration.introducer && !duration.selectedScope
    ? duration.sourceRange : undefined;
  // ON introduces the state without taking a time displacement. A
  // coordinated reading requires scope over its complete daughter list.
  const first = right.cont.eventSelections?.[0];
  const state = first?.kind === "complement" ? first.daughters[0] : undefined;
  const measuredState = state?.quantity && (state.nominalRelation || state.argumentRelation) &&
    state.nominal.argument?.role === AdviceArgumentRole.MealState &&
    licensesTrailingEventOffset(state.quantity) ? state : undefined;
  if (!span && !measuredState) return false;
  for (const event of left.cont.eventSelections) {
    if (!event.timing) continue;
    const last = event.daughters[event.daughters.length - 1];
    if (!last.nominal.event || last.bare || last.quantity && last.quantity.next > last.start ||
        last.relation !== "before" && last.relation !== "after") continue;
    if (measuredState?.start === event.end) return true;
    if (!span || tokens[event.end]?.sourceStart !== span.start) continue;
    const local = eventOffsetQuantityAt({ tokens, options: context.options }, event.end);
    if (local && tokens[local.next - 1].sourceEnd === span.end &&
        licensesTrailingEventOffset(local)) return true;
  }
  return false;
}

export function unifySynsem(
  left: HpsgSynsem,
  right: HpsgSynsem,
  context: HpsgUnificationContext,
  pendingConditionTargets?: readonly AdviceFrame[]
): HpsgSynsem | undefined {
  if (left.cont.utterance || right.cont.utterance) return undefined;
  if (left.cont.eventSelections && (right.valence.temporal?.durations || right.cont.eventSelections) &&
      localEventMeasure(left, right, context))
    return undefined;
  let instructionCondition: HpsgSynsem["valence"]["instructionCondition"];
  let instructionConditionAntecedents: HpsgSynsem["valence"]["instructionConditionAntecedents"];
  let instructionWithholding: HpsgSynsem["valence"]["instructionWithholding"];
  let instructionReferences: HpsgSynsem["valence"]["instructionReferences"];
  if (requiresConditionSelection(left, right)) {
    const pre = unifyPreChecksAndConditions(left, right, context);
    if (!pre) return undefined;
    left = pre.left;
    right = pre.right;
    instructionCondition = pre.instructionCondition;
    instructionConditionAntecedents = pre.instructionConditionAntecedents;
    instructionWithholding = pre.instructionWithholding;
    instructionReferences = pre.instructionReferences;
  }
  const leftActions = left.valence.instructionActions, rightActions = right.valence.instructionActions;
  const factor = leftActions?.length && rightActions?.length && canPlanNativeUnification(context)
    ? orderedActionFactor(context, leftActions, rightActions) : undefined;
  const split = factor ? leftActions!.length : undefined;
  let instructionActions = factor ? factor.members! : mergeInstructionActions(leftActions, rightActions);
  if (instructionActions === null) return undefined;
  const inheritedActions = instructionActions;
  let mergedActionChange = false;
  // A binary Action merge can select a constructor refinement from either
  // actual daughter. Ordinary borrowed lists have no publication obligation.
  if (split === undefined && instructionActions && leftActions?.length && rightActions?.length) {
    for (const action of leftActions)
      if (instructionActions.indexOf(action) < 0) { mergedActionChange = true; break; }
    if (!mergedActionChange) for (const action of rightActions)
      if (instructionActions.indexOf(action) < 0) { mergedActionChange = true; break; }
  }
  if (!selectedDurationAcceptsDose(instructionActions, left.head.dose, left.valence.temporal?.doseRanges) ||
      !selectedDurationAcceptsDose(instructionActions, right.head.dose, right.valence.temporal?.doseRanges))
    return undefined;
  let instructionAmounts = mergeInstructionAmounts(left, right, !!factor);
  if (!selectedAmountActionsCompatible(instructionAmounts, instructionActions) ||
      !selectedMannerActionsCompatible(left.valence.instructionManners, instructionActions) ||
      !selectedMannerActionsCompatible(right.valence.instructionManners, instructionActions)) return undefined;
  const referenced = referencedAdministrationDaughter(left, right, instructionAmounts, instructionActions);
  const leftMethod = selectedMethodScopePair(left.head.method, left.head.dose, right.head.dose, instructionActions);
  const rightMethod = selectedMethodScopePair(right.head.method, left.head.dose, right.head.dose,
    instructionActions, left.head.method, context.sourceTokens);
  const method = referenced?.method ? { ...referenced.method, headClass: "administration" as const }
    : mergeMethod(leftMethod, rightMethod);
  if (method === undefined && left.head.method && right.head.method) return undefined;
  const primaryHead = method?.headClass === "procedure" ? undefined : method?.sourceRange;
  // A procedural Repeat may explicitly license its own measured Dose.
  // In a single administration that amount remains local to the Repeat.
  const followUp = right.head.dose?.actionBinding;
  // Directive composition stores the joint links on the left daughter.
  // The local endpoints are still the two actions selected on the right.
  const pair = followUp && left.head.dose?.unit && timedRepeatWithProcedure(right, true, left);
  const dependent = left.head.dose?.unit && !left.head.dose.defaulted && followUp &&
    !followUp.administration && (left.head.schedule?.when?.[0] === EventTiming.Immediate &&
      (isDirectElapsedRepeat(followUp.frame) || pair && pair.args.some(isCadenceArgument)) ||
      modalRepeatCadence(followUp.frame) || measuredModalRepeat(followUp.frame)) &&
    (right.valence.instructionActions?.length === 1 || pair) &&
    selectedActionOrigin(right.valence.instructionActions![0]) === selectedActionOrigin(followUp.frame);
  let dose = referenced?.dose ?? (dependent ? left.head.dose : mergeDose(left.head.dose, right.head.dose, primaryHead));
  if (dose === undefined && left.head.dose && right.head.dose) return undefined;
  // A following occurrence limit cannot be the amount administered
  // at each recurrence. A selecting head retains a comparative Amount.
  if (dose?.occurrenceMaximum && !dose.actionBinding && method) {
    const owner = dose === right.head.dose ? right : dose === left.head.dose ? left : undefined;
    const ranges = owner?.valence.temporal?.doseRanges;
    if (ranges?.length === 1 && indicationBeforeOccurrenceLimit(method,
        left.valence.prn ?? right.valence.prn, ranges[0])) return undefined;
  }
  if (dose?.occurrenceMaximum && !dose.actionBinding && !method) {
    // Before any possible selecting head, a PRN or timing daughter
    // modifies the occurrence bound. Neither selects a per-use Amount.
    const first = context.sourceTokens?.[0]?.sourceStart;
    if (first !== undefined && (left.valence.prn?.sourceRange?.start === first ||
        left.valence.temporal?.doseRanges?.[0]?.start === first &&
        (right.valence.prn || right.head.schedule))) return undefined;
    const action = instructionActions?.length === 1 ? instructionActions[0] : undefined;
    if (action && (unmeasuredRepeat(action) || modalRepeat(action) || isMeasuredFollowUpAdministration(action))) return undefined;
    const source = right.valence.temporal?.doseRanges?.[0];
    if (source && right.head.dose === dose &&
        left.valence.temporal?.recurrenceRanges?.some(range => range.end <= source.start)) return undefined;
  }
  const consumer = dose?.actionBinding?.preparation && dose.actionBinding.administration;
  const localTimes: AdviceArgument[] | undefined = consumer &&
    (left.cont.eventSelections?.length || right.cont.eventSelections?.length) ? [] : undefined;
  left = selectEventDaughters(left, instructionActions, dose, method, undefined, right, localTimes, context);
  right = selectEventDaughters(right, instructionActions, dose, method, undefined, left, localTimes, context);
  // The selected Event supplies the meal relation. Its discharged
  // Immediate belongs to the actual consuming Action without that relation.
  if (consumer && localTimes?.length && instructionActions) {
    const index = selectedActionOccurrences(instructionActions).get(consumer);
    if (index !== undefined) {
      let owner = instructionActions[index];
      for (const time of localTimes) owner = selectActionArgument(owner, { ...time, relation: undefined });
      instructionActions = instructionActions.slice();
      instructionActions[index] = owner;
    }
  }
  // An already selected Amount cannot move to an unrelated Method.
  // Preserve both avenues to a later owner change, a medication
  // reference and an actual measured instruction Event daughter.
  const fixedDoseConflict = !method?.doseReference && dose?.attachmentClass !== "procedure" &&
    !doseBindingAcceptsMethod(dose, method) && canPlanNativeUnification(context) &&
    !eventMaySupplyOwnedAmount(left.cont.eventSelections) && !eventMaySupplyOwnedAmount(right.cont.eventSelections);
  if (fixedDoseConflict) return undefined;
  const manners = left.valence.instructionManners?.length || right.valence.instructionManners?.length
    ? composeInstructionManners(left.valence.instructionManners, right.valence.instructionManners, instructionActions, method)
    : undefined;
  const leftEvents = left.cont.eventSelections, rightEvents = right.cont.eventSelections;
  if (leftEvents?.length && rightEvents?.length) {
    const prior = leftEvents[leftEvents.length - 1];
    const next = rightEvents[0], nominal = next.daughters[0];
    if (dose?.attachmentClass !== "procedure" && method?.headClass !== "procedure" &&
        !(left.head.dose && right.head.dose) && (!instructionActions || instructionActions.length <= 1) &&
        prior.representation === "schedule" && next.representation === "schedule" &&
        (prior.timing?.schedule.when?.[0] === EventTiming.Meal && timedAccompaniment(prior, next) ||
         next.timing?.schedule.when?.[0] === EventTiming.Meal && timedAccompaniment(next, prior))) return undefined;
    // An adjacent bare meal continues the open WITHOUT list. It cannot
    // become a positive schedule by coordinating with an independent Time.
    if (prior.representation === "instruction" && next.representation === "schedule" &&
        next.daughters.length > 1 && nominal?.bare && !nominal.relation && nominal.nominal.event &&
        MEAL_TIMING_BY_RELATION.get("with")?.has(nominal.nominal.event.timing) &&
        prior.end + 1 === nominal.start && prior.daughters.every(d => d.relation === "without"))
      return undefined;
  }
  let eventSelections = leftEvents?.length && rightEvents?.length
    ? [...leftEvents, ...rightEvents]
    : leftEvents?.length ? leftEvents : rightEvents?.length ? rightEvents : undefined;
  const durationDaughters = left.valence.temporal?.durations
    ? left.valence.temporal.durations.concat(right.valence.temporal?.durations ?? [])
    : right.valence.temporal?.durations;
  if (!selectedActionEventsCompatible(instructionActions, eventSelections, dose, method, durationDaughters,
      split !== undefined, context.sourceTokens)) return undefined;
  const mergedInstructions = mergeInstructions(
    left.valence.instructions, right.valence.instructions, manners?.consumed, instructionActions,
    left.valence.temporal?.clocks, right.valence.temporal?.clocks
  );
  const materialReferences = instructionActions?.length &&
      left.valence.instructionActions?.length && right.valence.instructionActions?.length
    ? composeMaterialReferenceInstructions(left, right, instructionActions, mergedInstructions, context,
        left.valence.instructionActions === leftActions && right.valence.instructionActions === rightActions
          ? split : undefined, pendingConditionTargets, manners?.consumed)
    : undefined;
  if (materialReferences) instructionActions = materialReferences.actions;
  // A successful ordered merge has selected its exact Action, instruction
  // and Event rows. If none can be rebound and neither daughter carries a
  // remaining recipient, time or adjunct operand, only the native record
  // constructor remains. The normal rule still completes relations and rank.
  if (split !== undefined && instructionActions && instructionActions === inheritedActions &&
      !materialReferences && !dose && !left.head.route && !right.head.route &&
      !left.head.schedule && !right.head.schedule && !left.valence.site && !right.valence.site &&
      !left.valence.temporal && !right.valence.temporal &&
      !left.valence.relativeInterval && !right.valence.relativeInterval &&
      (!eventSelections?.length || method?.headClass !== "administration" || method.procedureHead) &&
      !instructionWithholding?.length && !hasClinicalOperand(left) && !hasClinicalOperand(right) &&
      inheritedOrderedEvents(instructionActions, eventSelections)) {
    return buildUnifiedSynsem(
      left, right, method, undefined, undefined, undefined, undefined, undefined,
      instructionActions, instructionAmounts, instructionReferences,
      instructionCondition, instructionConditionAntecedents, instructionWithholding,
      manners?.manners?.length ? manners.manners : undefined, undefined,
      mergedInstructions, eventSelections, undefined
    );
  }
  const bound = bindSelectedActionEvents(instructionActions, eventSelections,
    materialReferences?.instructions ?? mergedInstructions, context.sourceText, instructionAmounts,
    split !== undefined && instructionActions === inheritedActions, context);
  instructionActions = bound.actions;
  eventSelections = bound.events ?? eventSelections;
  const siteScopeActions = instructionActions, siteScopeDose = dose;
  const leftRouteSite = scopeSelectedSite(left.valence.site, instructionActions, dose, method);
  const rightRouteSite = scopeSelectedSite(right.valence.site, instructionActions, dose, method);
  // A nominal route can select the actual head from the opposite daughter.
  // A daughter's own method still keeps its independent local scope.
  const leftRoute = scopeSelectedRoute(left.head.route, leftMethod ?? method, leftRouteSite, instructionActions, dose);
  const rightRoute = scopeSelectedRoute(right.head.route, rightMethod ?? method, rightRouteSite, instructionActions, dose);
  instructionActions = bindSelectedRouteArgument(instructionActions, leftRoute, method);
  instructionActions = bindSelectedRouteArgument(instructionActions, rightRoute, method);
  // A bare Route that unifies with the selected negative head's own Route
  // belongs to that procedure. Both sources must survive the merge whether
  // the recurrence joined the Route or the instruction first.
  const matchingProcedureRoute = leftRoute?.attachmentClass === "procedure" && leftRoute.sourceRange &&
    rightRoute?.sourceRange && rightRoute.attachmentClass === undefined && leftRoute.code === rightRoute.code &&
    leftMethod?.headClass === "procedure" && !rightMethod && !right.head.dose &&
    !right.valence.instructionActions?.length && !rightRouteSite &&
    left.valence.instructionDirectives?.some(d => d.frame.polarity === AdvicePolarity.Negate &&
      d.head.start === leftRoute.sourceRange!.start && d.head.end === leftRoute.sourceRange!.end &&
      d.frame.span.end <= rightRoute.sourceRange!.start && selectedActionOwnsMethod(d.frame, leftMethod));
  // The oral route a verb such as Take supplies is only its default. It yields
  // to the route stated by the selected Site; an authored route does not.
  const yieldsToSite = (verb: HpsgRouteFeature | undefined, other: HpsgRouteFeature | undefined,
    site: HpsgSiteFeature | undefined) => verb?.code === RouteCode["Oral route"] && !verb.sourceRanges && !!other &&
    other.code === site?.routeHint && !!method?.sourceRange &&
    verb.sourceRange?.start === method.sourceRange.start && verb.sourceRange.end === method.sourceRange.end;
  let route = yieldsToSite(leftRoute, rightRoute, rightRouteSite) ? rightRoute
    : yieldsToSite(rightRoute, leftRoute, leftRouteSite) ? leftRoute
    : mergeRoute(leftRoute, matchingProcedureRoute
      ? { ...rightRoute, attachmentClass: "procedure" } : rightRoute, context);
  if (route === undefined && left.head.route && right.head.route) {
    return undefined;
  }
  let selectedDoseTemporal: HpsgSynsem["valence"]["temporal"];
  if (bound.doses?.length) {
    const doseRanges: TextRange[] = [];
    for (const selected of bound.doses) {
      const merged = mergeDose(dose, selected, primaryHead);
      if (!merged) return undefined;
      dose = merged;
      if (selected.actionBinding?.argument.span) doseRanges.push(selected.actionBinding.argument.span);
    }
    if (doseRanges.length) selectedDoseTemporal = { doseRanges };
  }
  dose = bindReferencedActionDose(dose, method, instructionActions);
  if (dose?.attachmentClass !== "procedure" && !doseBindingAcceptsMethod(dose, method)) return undefined;
  const unboundDoseRanges = dose && !dose.actionBinding && method?.doseReference
    ? dose === left.head.dose ? left.valence.temporal?.doseRanges
      : dose === right.head.dose ? right.valence.temporal?.doseRanges : undefined
    : undefined;
  instructionActions = bindSelectedDoseArgument(instructionActions, dose, method,
    unboundDoseRanges?.length === 1 ? unboundDoseRanges[0] : undefined, context);
  // A lone time value without a selecting operand is already the exact
  // schedule. Keep both temporal records for adjuncts and merge their source
  // evidence normally, even when there is no schedule on either side.
  let scheduled: UnifiedScheduleState | undefined;
  if (left.head.schedule && right.head.schedule || selectedDoseTemporal ||
      hasScheduleSelection(left) || hasScheduleSelection(right) ||
      dose?.divisionCount !== undefined || dose?.clinicalQuantity?.dividedDoseCount !== undefined ||
      left.cont.regimenAdjustment === "replace-target" || !canPlanNativeUnification(context)) {
    scheduled = unifySelectedScheduleAndRelative(
      left, right, method, route, dose, instructionActions, instructionCondition, instructionWithholding,
      eventSelections, selectedDoseTemporal, context
    );
    if (!scheduled) return undefined;
    instructionActions = scheduled.instructionActions;
    dose = scheduled.dose;
    eventSelections = scheduled.eventSelections;
  }
  if (dose?.clinicalQuantity?.projectedDose && dose.actionBinding && instructionAmounts) {
    // A composed measure changes the head projection, not the authored Amount.
    // Keep the selected daughter reentrant when the actual argument is unchanged.
    const selected = dose.actionBinding;
    for (let i = 0; i < instructionAmounts.length; i++) {
      const member = instructionAmounts[i], original = member.dose.actionBinding;
      if (member.dose === dose || !original || original.argument !== selected.argument ||
          selectedActionOrigin(original.administration ?? original.frame) !==
          selectedActionOrigin(selected.administration ?? selected.frame)) continue;
      const updated = instructionAmounts.slice();
      updated[i] = { ...member, dose };
      instructionAmounts = updated;
      break;
    }
  }
  let schedule = scheduled ? scheduled.schedule : left.head.schedule ?? right.head.schedule;
  const leftTemporal = scheduled ? scheduled.leftTemporal : left.valence.temporal;
  const rightTemporal = scheduled ? scheduled.rightTemporal : right.valence.temporal;
  const temporalContext = scheduled ? scheduled.temporalContext : mergeTemporalValence(leftTemporal, rightTemporal);
  const constraints = scheduled?.constraints, clocks = scheduled?.clocks, eventAnchors = scheduled?.eventAnchors;
  const relativeInterval = scheduled?.relativeInterval;
  let site: HpsgSynsem["valence"]["site"];
  if (left.valence.site || right.valence.site || eventSelections?.length) {
    const recipient = left.valence.site ?? right.valence.site;
    if (recipient && !(left.valence.site && right.valence.site) && (clocks?.length || recipient.locativeGovernor) &&
        method?.headClass === "administration" && instructionActions?.length && context.sourceText)
      instructionActions = bindSelectedLocativeArgument(instructionActions, method, clocks, recipient, context.sourceText);
    const selectedSite = unifySelectedSite(
      left, right, leftRouteSite, rightRouteSite, leftRoute, rightRoute,
      method, route, dose, instructionActions,
      instructionActions === siteScopeActions && dose === siteScopeDose,
      eventSelections, context
    );
    if (!selectedSite) return undefined;
    site = selectedSite.site;
    route = selectedSite.route;
    // Only this Amount's selected recipient may determine distribution.
    // Use the registered Method default only when neither the Amount nor
    // the Site authored an explicit distribution.
    const distributive = site?.distributive && (site.administrationTargetCount ?? 0) > 1;
    if ((distributive || site?.coordination?.targets.length) && site?.attachmentClass !== "procedure" &&
        dose?.unit && dose.allocation === undefined && dose.attachmentClass !== "procedure" &&
        !dose.actionBinding?.preparation && (!site?.actionOwner || site.actionOwner === dose.actionBinding?.frame ||
          site.actionOwner === dose.actionBinding?.administration)) {
      const owner = dose.actionBinding?.administration ?? dose.actionBinding?.frame;
      const definition = owner ? frameActionDefinition(owner, context.options)
        : method?.text ? resolveMedicationInstructionAction(method.text, context.options) : undefined;
      const allocation = distributive ? "per-target" : definition?.defaultGroupedDoseAllocation;
      if (allocation) {
        const unscoped = dose;
        dose = { ...unscoped, allocation };
        // The head and its selected Amount are reentrant. Preserve that
        // identity regardless of whether the Site or the Time joins first.
        if (instructionAmounts) {
          for (let i = 0; i < instructionAmounts.length; i++) {
            if (instructionAmounts[i].dose !== unscoped) continue;
            const amounts = instructionAmounts.slice();
            amounts[i] = { ...amounts[i], dose };
            instructionAmounts = amounts;
            break;
          }
        }
      }
    }
  }
  let instructions = bound.instructions;
  let adjunct: UnifiedAdjunctState | undefined;
  if (instructionWithholding?.length || constraints?.length || hasClinicalOperand(left) || hasClinicalOperand(right)) {
    adjunct = unifyClinicalAdjunctsAndCoordination(
      left, right, method, dose, schedule, instructionActions, instructions,
      instructionWithholding, instructionConditionAntecedents, temporalContext,
      scheduled ? scheduled.leftSchedule : left.head.schedule,
      scheduled ? scheduled.rightSchedule : right.head.schedule, leftTemporal, rightTemporal,
      constraints, clocks, eventAnchors, eventSelections, context
    );
    if (!adjunct) return undefined;
    schedule = adjunct.schedule;
    instructionActions = adjunct.instructionActions;
    instructions = adjunct.instructions;
  }
  // Both merges depend only on immutable selected daughter values. Reuse the
  // already computed temporal construction when their identities did not change.
  let temporal = leftTemporal === left.valence.temporal && rightTemporal === right.valence.temporal
    ? temporalContext
    : mergeTemporalValence(mergeTemporalValence(leftTemporal, rightTemporal), selectedDoseTemporal);
  if (constraints?.length || clocks?.length || eventAnchors?.length) {
    // Selected absence still clears the corresponding prior feature. Only the
    // record shell can be shared; every selected daughter remains exact.
    if (!temporal || temporal.constraints !== constraints || temporal.clocks !== clocks ||
        temporal.eventAnchors !== eventAnchors) {
      temporal = Object.assign({}, temporal);
      temporal.constraints = constraints;
      temporal.clocks = clocks;
      temporal.eventAnchors = eventAnchors;
    }
  }
  let result = buildUnifiedSynsem(
    left, right, method, route, dose, schedule, site, temporal,
    instructionActions, instructionAmounts, instructionReferences,
    instructionCondition, instructionConditionAntecedents, instructionWithholding,
    manners?.manners?.length ? manners.manners : undefined, relativeInterval,
    instructions, eventSelections, adjunct
  );
  if (mergedActionChange || instructionActions !== inheritedActions ||
      bound.changes?.length || scheduled?.eventChanges?.length) {
    const eventChanges = bound.changes?.length && scheduled?.eventChanges?.length
      ? bound.changes.concat(scheduled.eventChanges) : bound.changes ?? scheduled?.eventChanges;
    result = publishSelectedActionOccurrences(result, method, instructionActions, eventChanges);
  }
  if (right.cont.scopedAdministrations?.length && left.valence.prn)
    result = bindPrnRepeatCadence(left, right, result);
  if (right.valence.temporal?.independentCadence && left.valence.instructionConditionAntecedents?.length && left.head.dose)
    result = closeMeasuredPredicateCadence(result, left, right, context);
  return completeSelectedAdministrationNominal(result, context.sourceText);
}

function withoutSiteRelativeContent(synsem: HpsgSynsem): HpsgSynsem {
  return {
    ...synsem,
    cont: {
      ...synsem.cont,
      siteRelativeMarker: undefined,
      sitePredicate: undefined,
      siteRestriction: undefined
    }
  };
}

function siteRelativeSynsem(
  markerSign: Pick<HpsgConditionInput, "synsem">,
  predicateSign: Pick<HpsgConditionInput, "synsem">,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const marker = markerSign.synsem.cont.siteRelativeMarker;
  const predicate = predicateSign.synsem.cont.sitePredicate;
  if (!marker || !predicate) return undefined;
  const base = unifySynsem(
    withoutSiteRelativeContent(markerSign.synsem),
    withoutSiteRelativeContent(predicateSign.synsem),
    context
  );
  if (!base) return undefined;
  const range = {
    start: Math.min(marker.range.start, predicate.range.start),
    end: Math.max(marker.range.end, predicate.range.end)
  };
  return {
    ...base,
    cont: {
      ...base.cont,
      siteRestriction: formBodySiteRestriction(predicate, marker.range,
        context.sourceText?.(range.start, range.end))
    }
  };
}

/** A selected treatment locus keeps its identity while its adjacent locative
 * anatomical daughter supplies the existing spatial target. */
function locatedSiteSynsem(
  headSign: HpsgConditionInput, locationSign: HpsgConditionInput, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const site = headSign.synsem.valence.site;
  const location = locationSign.synsem.valence.site;
  const governorStart = conditionInputToken(locationSign.tokens, 0)?.sourceStart;
  if (!site?.range || site.spatialRelation || !location?.range ||
      !(location.locativeGovernor || location.spatialRelation) || governorStart === undefined ||
      site.range.end > governorStart) return undefined;
  // A bare site abbreviation with an independent cadence reading is
  // not a treatment locus for another explicit administration site.
  // Preserve the ordinary cadence + Site combination and genuine spatial relations.
  if (site.source === "abbreviation" && headSign.tokens.length === 1 &&
      location.locativeGovernor && !location.spatialRelation &&
      getTimingAbbreviationMeaning(conditionInputToken(headSign.tokens, 0))?.period) return undefined;
  // A selected anatomical nominal can be located by another actual known Site.
  // Declared treatment loci retain their existing source-backed open locations.
  if (!site.treatmentLocus && !(site.coding &&
      (location.coding || location.spatialRelation?.targetCoding))) return undefined;
  const locationRange = { start: governorStart, end: location.range.end };
  const spatialRelation = location.spatialRelation
    ? { ...location.spatialRelation, sourceText: context.sourceText?.(locationRange.start, locationRange.end)
        ?? location.spatialRelation.sourceText }
    : { relationText: location.locativeGovernor!, targetText: location.text,
        targetCoding: location.coding?.code ? { ...location.coding, code: location.coding.code } : undefined,
        sourceText: context.sourceText?.(locationRange.start, locationRange.end) };
  const base = unifySynsem(headSign.synsem, {
    ...locationSign.synsem,
    head: { ...locationSign.synsem.head, route: undefined },
    valence: { ...locationSign.synsem.valence, site: undefined }
  }, context);
  if (!base?.valence.site) return undefined;
  const range = { start: site.range.start, end: location.range.end };
  return { ...base, valence: { ...base.valence, site: {
    ...base.valence.site, spatialRelation, range, locationOnly: undefined,
    // The coded nominal remains the selected treatment locus. The anatomical
    // daughter has its own source-backed spatial carrier, not a composite code.
    lookupRequest: base.valence.site.lookupRequest
      ? { ...base.valence.site.lookupRequest, spatialRelation } : undefined
  } } };
}

function restrictedSiteSynsem(
  headSign: Pick<HpsgConditionInput, "synsem">,
  relativeSign: Pick<HpsgConditionInput, "synsem">,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const restriction = relativeSign.synsem.cont.siteRestriction;
  const headSite = headSign.synsem.valence.site;
  if (!restriction || !headSite) return undefined;
  const base = unifySynsem(
    headSign.synsem,
    withoutSiteRelativeContent(relativeSign.synsem),
    context
  );
  if (!base?.valence.site) return undefined;
  return {
    ...base,
    valence: {
      ...base.valence,
      site: {
        ...base.valence.site,
        restrictions: appendUniqueStructured(
          base.valence.site.restrictions,
          [restriction]
        )
      }
    }
  };
}

function siteCoordinationSynsem(
  left: HpsgSynsem,
  right: HpsgSynsem,
  context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const leftSite = left.valence.site;
  const rightSite = right.valence.site;
  const marker = left.cont.coordinationMarker ?? right.cont.coordinationMarker;
  if (!leftSite || !rightSite || !marker) return undefined;
  const withoutSites = (synsem: HpsgSynsem): HpsgSynsem => ({
    ...synsem,
    valence: { ...synsem.valence, site: undefined },
    cont: { ...synsem.cont, coordinationMarker: undefined }
  });
  const base = unifySynsem(withoutSites(left), withoutSites(right), context);
  const site = coordinatedSite(leftSite, rightSite, marker.coordination, context);
  if (!base || !site) return undefined;
  return {
    ...base,
    valence: { ...base.valence, site: scopeSelectedSite(site,
      base.valence.instructionActions, base.head.dose, base.head.method) },
    cont: { ...base.cont, coordinationMarker: undefined }
  };
}

/** Fill an actual location daughter from the selected anatomical nominal head.
 * Its complete source tail supplies the selected Action's open recipient;
 * the location keeps its own spatial daughter and authored source provenance. */
function completeReferencedLocationHead(
  head: HpsgSiteFeature, location: HpsgSiteFeature, action: AdviceFrame
): HpsgSiteFeature | undefined {
  if (!location.locationOnly || head.locationOnly || !(head.coding || head.treatmentLocus) ||
      !head.spatialRelation || !location.spatialRelation ||
      !sameSpatialRelation(head.spatialRelation, location.spatialRelation)) return undefined;
  const origin = selectedActionOrigin(action);
  if (!location.range || location.range.start < origin.span.start || location.range.end !== origin.span.end ||
      location.actionOwner && selectedActionOrigin(location.actionOwner) !== origin) return undefined;
  return { ...location, locationOnly: undefined, actionOwner: location.actionOwner ?? action,
    text: head.text, i18n: head.i18n, coding: head.coding, routeHint: head.routeHint,
    treatmentLocus: head.treatmentLocus, distributive: head.distributive, restrictions: head.restrictions,
    administrationTargetCount: head.administrationTargetCount,
    lookupRequest: location.lookupRequest && head.lookupRequest
      ? { ...location.lookupRequest, text: head.lookupRequest.text, normalized: head.lookupRequest.normalized,
          canonical: head.lookupRequest.canonical, nominalModifiers: head.lookupRequest.nominalModifiers }
      : location.lookupRequest
  };
}

/** A completed action event keeps its real administration daughter available.
 * A prior recurrence on the governing procedure makes the event local; otherwise
 * an explicitly selected administration inside that event supplies its own
 * clinical head, with its measured Amount when one is present. */
/** The dose-defining accompaniment is a procedural quantity when
 * the complete governed Event supplies its own prescribed occurrence.
 * Keep a separately timed outer course or bare measured Action intact. */
function governedEventLocalizesMaterial(
  owner: AdviceFrame, outerDose: HpsgDoseFeature | undefined, inner: HpsgSynsem,
  event: HpsgEventSelection, source: HpsgSynsem, other: HpsgSynsem, context: HpsgUnificationContext
): boolean {
  const dose = outerDose?.actionBinding, measured = dose?.argument, range = measured?.span;
  const counted = inner.head.dose?.actionBinding, relation = event.daughters[0].relation;
  if (!counted || counted.preparation || counted.administration ||
      owner.polarity || owner.modality || counted.frame.polarity || counted.frame.modality ||
      relation !== AdviceRelation.Before && relation !== AdviceRelation.After ||
      !inner.head.schedule || !inner.valence.temporal?.independentCadence ||
      owner.span.end > event.source.start || event.source.end <= counted.frame.span.end) return false;
  for (const { head, valence } of [source, other])
    if (valence.prn || head.schedule?.sourceRanges?.some(a => owner.span.start <= a.start && a.end <= event.source.start))
      return false;
  const def = frameActionDefinition(owner, context.options);
  if (!def) return false;
  if (!outerDose) {
    // The physical material can be unmeasured or use a household noun.
    // Without a dose it must still be the procedure's exact attached
    // WITH argument, not a headless inferred medication vehicle.
    if (!def.procedural || source.head.dose || source.head.schedule) return false;
    return !!source.cont.eventSelections?.some(material => material.owner === owner &&
      material.representation === "instruction" && material.daughters.length === 1 &&
      material.daughters[0].relation === AdviceRelation.With &&
      material.arguments?.length === 1 && material.source.end === owner.span.end &&
      owner.args.some(arg => arg === material.arguments![0] &&
        (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material)));
  }
  if (!dose?.preparation || dose.administration || !range || !measured?.quantity) return false;
  return owner.args.some(nominal => doseDefiningAccompaniment(def, nominal) && nominal.span &&
    nominal.span.start <= range.start && range.end <= nominal.span.end &&
    nominal.span.end === owner.span.end && equalStructuredValues(nominal.quantity, measured.quantity));
}

/** A marked Event already in the ordinary inventory can take its
 * registered adjacent material owner without first representing its
 * nested medication as an independent scope source. */
export function selectedGovernedMaterialPair(left: HpsgSign, right: HpsgSign, context: HpsgUnificationContext): boolean {
  if ((right.type !== "event-complement-phrase" &&
       (right.type !== "head-marker-phrase" || right.construction?.rightType !== "event-complement-phrase")) ||
      left.span.end !== right.span.start || right.synsem.cont.eventSelections?.length !== 1) return false;
  const event = right.synsem.cont.eventSelections[0];
  const dose = left.synsem.head.dose, actions = left.synsem.valence.instructionActions;
  const owner = dose?.actionBinding?.frame ?? (!dose && actions?.length === 1 ? actions[0] : undefined);
  const nominal = event.daughters[0]?.nominal, inner = nominal?.actionSynsem;
  return !!owner && event.daughters.length === 1 && !event.owner && !event.administration &&
    !!nominal?.action && !!inner && selectedDirectiveClosure(left).closed &&
    governedEventLocalizesMaterial(owner, dose, inner, event, left.synsem, right.synsem, context);
}

function selectedActionEventDaughters(
  left: HpsgSynsem, right: HpsgSynsem, context: HpsgUnificationContext,
  leftSign: HpsgConditionInput, rightSign: HpsgConditionInput
): { left: HpsgSynsem; right: HpsgSynsem } | null | undefined {
  let selectedLeft = left, selectedRight = right, changed = false;
  for (const side of ["left", "right"] as const) {
    const source = side === "left" ? selectedLeft : selectedRight;
    for (const event of source.cont.eventSelections ?? []) {
      if (!event.owner || event.daughters.length !== 1 ||
          // The selected WITHOUT governor owns the whole Activity. A measured
          // argument inside that body does not license an outer administration.
          event.daughters[0].relation === "without") continue;
      const nominal = event.daughters[0].nominal, inner = nominal.actionSynsem;
      const innerAction = nominal.action, binding = inner?.head.dose?.actionBinding;
      const headless = nominal.administrationRange && inner?.head.dose && !binding &&
        !innerAction && !inner.valence.instructionActions?.length;
      if (!inner || !headless && (!innerAction || !inner.head.method ||
          (binding
            ? selectedActionOrigin(binding.administration ?? binding.frame)!== selectedActionOrigin(innerAction)
            : inner.head.method.headClass !== "administration" || inner.head.method.procedureHead) ||
          !selectedActionOwnsMethod(innerAction, inner.head.method))) continue;
      const origin = selectedActionOrigin(event.owner);
      if (innerAction && origin === selectedActionOrigin(innerAction)) continue;
      const sources = [selectedLeft, selectedRight];
      if (sources.some(daughter => daughter.valence.temporal?.recurrenceRanges?.some(range =>
          origin.span.start <= range.start && range.end <= event.source.start))) continue;
      const outerDose = sources.find(daughter => daughter.head.dose?.actionBinding &&
        selectedActionOrigin(daughter.head.dose.actionBinding.administration ?? daughter.head.dose.actionBinding.frame) === origin)?.head.dose;
      const outerMethod = sources.find(daughter => daughter.head.method &&
        selectedActionOwnsMethod(event.owner!, daughter.head.method))?.head.method;
      // An unmeasured inner administration replaces only a selected procedure
      // head; it cannot displace another unmeasured medication administration.

      const localize = (daughter: HpsgSynsem, owner: AdviceFrame = event.owner!): HpsgSynsem => {
        const localOrigin = owner === event.owner ? origin : selectedActionOrigin(owner);
        const dose = daughter.head.dose, actual = dose?.actionBinding;
        const ownDose = actual && selectedActionOrigin(actual.administration ?? actual.frame) === localOrigin;
        const method = daughter.head.method;
        const ownMethod = method && selectedActionOwnsMethod(owner, method);
        const amounts = daughter.valence.instructionAmounts?.map(member =>
          selectedActionOrigin(member.dose.actionBinding!.administration ?? member.dose.actionBinding!.frame) === localOrigin
            ? { ...member, dose: { ...member.dose, attachmentClass: "procedure" as const } } : member);
        return { ...daughter, head: { ...daughter.head,
          ...(ownDose ? { dose: undefined } : {}),
          ...(ownMethod ? { method: { ...method!, headClass: "procedure" as const } } : {})
        }, valence: { ...daughter.valence, instructionAmounts: ownDose &&
          !amounts?.some(member => member.dose.actionBinding?.argument === actual!.argument)
            ? [...amounts ?? [], { dose: { ...dose!, attachmentClass: "procedure" as const }, method }]
            : amounts } };
      };
      const current = side === "left" ? selectedLeft : selectedRight;
      const other = side === "left" ? selectedRight : selectedLeft;
      const currentBinding = current.head.dose?.actionBinding;
      const nextBinding = other.head.dose?.actionBinding;
      const nextAction = nextBinding?.administration ?? nextBinding?.frame;
      const currentSign = side === "left" ? leftSign : rightSign;
      const nextSign = side === "left" ? rightSign : leftSign;
      const innerOrigin = innerAction && selectedActionOrigin(innerAction), site = inner.valence.site;
      const nextSite = other.valence.site;
      // An unmeasured governed Action refers to its actual following measured
      // same-head daughter. Both complete constituent boundaries are required;
      // a separator, independent head or unresolved site tail cannot fill this
      // valence. The nested Action remains the full source of the Activity.
      if (!binding && innerAction && site?.actionOwner && selectedActionOrigin(site.actionOwner) === innerOrigin &&
          site.range?.end === innerOrigin.span.end && nextAction && nextSite &&
          nextAction.predicate.lemma === innerAction.predicate.lemma &&
          event.source.end <= nextAction.span.start &&
          conditionInputToken(currentSign.tokens, currentSign.tokens.length - 1)?.sourceEnd === event.source.end &&
          conditionInputToken(nextSign.tokens, 0)?.sourceStart === selectedActionOrigin(nextAction).span.start &&
          other.valence.instructionActions?.some(action => selectedActionOrigin(action) === selectedActionOrigin(nextAction)) &&
          other.head.method && selectedActionOwnsMethod(nextAction, other.head.method)) {
        const referenceSite = completeReferencedLocationHead(site, nextSite, nextAction) ?? nextSite;
        if (referenceSite.actionOwner &&
            selectedActionOrigin(referenceSite.actionOwner) === selectedActionOrigin(nextAction) &&
            mergeSite({ ...site, attachmentClass: undefined }, { ...referenceSite, attachmentClass: undefined }, context)) {
          const reference = { ...event, daughters: [{ ...event.daughters[0],
            nominal: { ...nominal, action: undefined } }] };
          const currentSite = current.valence.site;
          const ownsSite = currentSite?.actionOwner && selectedActionOrigin(currentSite.actionOwner) === innerOrigin;
          const ownsMethod = current.head.method && selectedActionOwnsMethod(innerAction, current.head.method);
          const route = current.head.route, routeSources = route?.sourceRanges ??
            (route?.sourceRange ? [route.sourceRange] : []);
          const ownsRoute = routeSources.length && routeSources.every(range =>
            innerOrigin.span.start <= range.start && range.end <= innerOrigin.span.end);
          const syntax = current.cont.eventSyntax;
          const endpoint = (value: NonNullable<HpsgSynsem["cont"]["instructionRelations"]>[number]["from"]) =>
            value.action && selectedActionOrigin(value.action) === innerOrigin
              ? { ...value, action: nextAction, sourceRange: selectedActionOrigin(nextAction).span } : value;
          const referenced: HpsgSynsem = { ...current,
            head: { ...current.head, ...(ownsMethod ? { method: undefined } : {}),
              ...(ownsRoute ? { route: undefined } : {}) },
            valence: { ...current.valence, ...(ownsSite ? { site: undefined } : {}),
              instructionActions: current.valence.instructionActions?.filter(action => selectedActionOrigin(action)!== innerOrigin),
              instructionDirectives: current.valence.instructionDirectives?.filter(directive =>
                selectedActionOrigin(directive.frame)!== innerOrigin) },
            cont: { ...current.cont,
              eventSelections: current.cont.eventSelections?.map(value => value === event ? reference : value),
              ...(syntax?.kind === "phrase" && syntax.selection === event
                ? { eventSyntax: { ...syntax, selection: reference } } : {}),
              instructionRelations: current.cont.instructionRelations?.map(relation =>
                ({ ...relation, from: endpoint(relation.from), to: endpoint(relation.to) })) }
          };
          let referencedOther = other;
          if (referenceSite !== nextSite) {
            const owner = other.valence.instructionActions!.find(action =>
              selectedActionOrigin(action) === selectedActionOrigin(nextAction))!;
            const ranges = [nextBinding?.argument.span, referenceSite.range]
              .filter((range): range is TextRange => Boolean(range));
            // The completed Amount and Site displace only their exact provisional
            // Object. Every authored token must belong to one of those daughters.
            const discharged = owner.args.filter(argument => {
              const span = argument.span;
              if (!span || argument.role !== AdviceArgumentRole.Object || argument.conceptId ||
                  argument.coding || argument.codings?.length || argument.quantity ||
                  argument.components?.length || argument.relation) return false;
              const tokens = conditionTokenFilter(nextSign.tokens, token => span.start <= token.sourceStart && token.sourceEnd <= span.end);
              return tokens.length > 0 && tokens[0].sourceStart === span.start &&
                tokens[tokens.length - 1].sourceEnd === span.end && tokens.every(token =>
                  ranges.some(range => range.start <= token.sourceStart && token.sourceEnd <= range.end));
            });
            const selectedOwner = selectActionArguments(owner, discharged);
            referencedOther = { ...other, valence: { ...other.valence,
              site: { ...referenceSite, actionOwner: selectedOwner },
              instructionActions: other.valence.instructionActions!.map(action => action === owner ? selectedOwner : action) } };
          }
          if (side === "left") {
            selectedLeft = referenced; selectedRight = referencedOther;
          } else {
            selectedRight = referenced; selectedLeft = referencedOther;
          }
          changed = true;
          continue;
        }
      }
      if ((outerDose || !binding && !headless) && !outerMethod?.procedureHead &&
          !selectedActionLocalDuration(event.owner) &&
          !governedEventLocalizesMaterial(event.owner, outerDose, inner, event, current, other, context)) continue;
      // A complete nested administration keeps its local Amount when the
      // selected phrase continues with a separately measured administration.
      // Its Activity relation does not make it a second primary head.
      if (binding && innerAction && currentBinding && nextAction && other.head.method?.headClass === "administration" &&
          selectedActionOrigin(currentBinding.administration ?? currentBinding.frame) === selectedActionOrigin(innerAction) &&
          selectedActionOrigin(nextAction)!== origin &&
          selectedActionOrigin(nextAction)!== selectedActionOrigin(innerAction) &&
          event.source.end <= nextAction.span.start &&
          selectedActionOwnsMethod(nextAction, other.head.method) &&
          other.valence.instructionActions?.some(action => selectedActionOrigin(action) === selectedActionOrigin(nextAction))) {
        if (side === "left") selectedLeft = localize(current, innerAction);
        else selectedRight = localize(current, innerAction);
        changed = true;
        continue;
      }
      selectedLeft = localize(selectedLeft); selectedRight = localize(selectedRight);
      const adjunct = side === "left" ? selectedLeft : selectedRight;
      // The Event nominal retains local Time while it is a reference.
      // On promotion, its actual Schedule supplies those same recurrences.
      // Discharge only the arguments added by this nominal construction,
      // never an intrinsic Time, Clock or another Action's recurrence.
      let administration = inner;
      const ranges = inner.valence.temporal?.recurrenceRanges, scheduled = inner.head.schedule?.sourceRanges;
      if (innerAction && ranges?.length && scheduled?.length &&
          inner.valence.instructionActions?.length === 1 && inner.valence.instructionActions[0] === innerAction) {
        const prior = selectedActionPredecessor(innerAction);
        let local: AdviceArgument[] | undefined;
        if (prior) for (const argument of innerAction.args) {
          const span = argument.span;
          if (argument.role !== AdviceArgumentRole.Time || !span || argument.relation ||
              prior.args.indexOf(argument) >= 0 || ranges.indexOf(span) < 0) continue;
          if (scheduled.some(range => range.start === span.start && range.end === span.end))
            (local ??= []).push(argument);
        }
        if (local) administration = publishSelectedActionOccurrences(inner, inner.head.method,
          [selectActionArguments(innerAction, local)]);
      }
      const merged = unifySynsem({ ...adjunct, cont: { ...adjunct.cont,
        eventSelections: adjunct.cont.eventSelections?.filter(value => value !== event) } }, administration, context);
      if (!merged) return null;
      const bound = { ...merged, cont: { ...merged.cont,
        eventSelections: [...merged.cont.eventSelections ?? [], event] } };
      if (side === "left") selectedLeft = bound; else selectedRight = bound;
      changed = true;
    }
  }
  return changed ? { left: selectedLeft, right: selectedRight } : undefined;
}

function schedulePeriodMatches(left: HpsgScheduleFeature, right: HpsgScheduleFeature): boolean {
  return left.period !== undefined && right.period !== undefined &&
    left.period === right.period && left.periodUnit !== undefined &&
    left.periodUnit === right.periodUnit;
}

export function refinedDefaultCadenceSynsem(
  cadenceSign: HpsgConditionInput,
  explicitSign: HpsgConditionInput
): HpsgSynsem | undefined {
  const cadence = cadenceSign.synsem.head.schedule;
  const explicit = explicitSign.synsem.head.schedule;
  if (!cadence || !explicit || cadence.frequency !== 1) return undefined;
  if (cadence.period === 1 && cadence.periodUnit === FhirPeriodUnit.Week && cadence.dayOfWeek?.length &&
      explicit.period !== undefined && explicit.periodUnit !== undefined &&
      (explicit.frequency !== 1 || !schedulePeriodMatches(cadence, explicit)) &&
      cadenceSign.synsem.valence.temporal?.weeklySelectorFrequency &&
      !cadenceSign.synsem.valence.temporal.independentCadence &&
      explicitSign.synsem.valence.temporal?.independentCadence) {
    // The weekday remains a restriction; only its inferred weekly cadence yields.
    // Once an authored cadence owns this sign, later cadence conflicts stay conflicts.
    return {
      ...cadenceSign.synsem,
      head: {
        ...cadenceSign.synsem.head,
        schedule: {
          ...cadence,
          frequency: undefined,
          period: undefined,
          periodUnit: undefined
        }
      }
    };
  }
  if (explicit.frequency === undefined || explicit.frequency === 1 || !cadenceSign.synsem.valence.temporal?.dailyFrequencyDefault ||
      !schedulePeriodMatches(cadence, explicit)) return undefined;
  return {
    ...cadenceSign.synsem,
    head: {
      ...cadenceSign.synsem.head,
      schedule: { ...cadence, frequency: undefined, timingCode: undefined }
    }
  };
}

export { qualifiesDaypartEvent } from "./event-lexicon";

function resultComplement(sign: HpsgFinalizationInput | NativeUnificationSource): boolean {
  return sign.type === "instruction-sign" &&
    evidenceAt("history" in sign ? sign.history : sign, 0)?.rule === "hpsg.lex.action.resultComplement";
}

/** The adjunct equations read membership in three token sets. Different
 * proof counts and interleavings of the same ownership are not different
 * timing arguments. The winning edge retains the original proof order. */
function adjacentEvidence(sign: HpsgSign | NativeUnificationSource, left: boolean, index: TimingEvidenceIndex) {
  const native = "producing" in sign;
  const { when, clock, bridge } = index.read(native ? sign.history : sign);
  const result = !left && resultComplement(sign);
  return when || clock || bridge ? [result, when?.id, clock?.id, bridge?.id] : result;
}

// Direct and utterance adjunct calls can precede native pair planning.
// Share only the immutable proof projection across those reads.
const timingIndexes = new WeakMap<HpsgUnificationContext, TimingEvidenceIndex>();
function timingIndex(context: HpsgUnificationContext) {
  let index = timingIndexes.get(context);
  if (!index) timingIndexes.set(context, index = new TimingEvidenceIndex());
  return index;
}

/** A more specific registered event qualifies one broad daypart occurrence.
 * Coordinated anchors and separately quantified heads retain their occurrences. */
function daypartEventAdjunctSynsem(
  daypartSign: HpsgFinalizationInput, eventSign: HpsgFinalizationInput, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const daypart = daypartSign.synsem.head.schedule, event = eventSign.synsem.head.schedule;
  if (daypart?.when?.length !== 1 || event?.when?.length !== 1 ||
      !context.sourceText || daypart.offset !== undefined ||
      daypart.offsetMin !== undefined || daypart.offsetMax !== undefined ||
      (daypartSign.synsem.head.dose && eventSign.synsem.head.dose)) return undefined;
  const broad = daypart.when[0], specific = event.when[0];
  if (!qualifiesDaypartEvent(broad, specific)) return undefined;
  const eventRange = (sign: HpsgFinalizationInput) => {
    const indices = timingIndex(context).read("history" in sign ? sign.history : sign).when;
    let start = Infinity, end = -Infinity, coordinated = false;
    {
      const sourceCursor = new SourceCursor(sign.tokens);
      for (let sourceToken = sourceCursor.next(); sourceToken !== undefined; sourceToken = sourceCursor.next()) {
        const token = sourceToken;
      if (!indices?.has(token.index)) continue;
      start = Math.min(start, token.sourceStart);
      end = Math.max(end, token.sourceEnd);
      coordinated ||= coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown";

      }
    }
    return { start, end, coordinated };
  };
  const daypartRange = eventRange(daypartSign), specificRange = eventRange(eventSign);
  if (daypartRange.start === Infinity || specificRange.start === Infinity ||
      daypartRange.coordinated || specificRange.coordinated) return undefined;
  const start = daypartRange.end <= specificRange.start ? daypartRange.end : specificRange.end;
  const end = daypartRange.end <= specificRange.start ? specificRange.start : daypartRange.start;
  if (start > end) return undefined;
  if (!/^\s*$/u.test(context.sourceText(start, end))) {
    // A selected meal-state instruction can intervene within the same dose.
    // Its existing frame owns the words; grammar particles do not add an event.
    const mealStateSpans: AdviceFrame["span"][] = [];
    for (const sign of [daypartSign, eventSign])
      for (const instruction of sign.synsem.valence.instructions ?? [])
        for (const frame of instruction.frames ?? [])
          if (frame.args.some(argument => argument.role === AdviceArgumentRole.MealState))
            mealStateSpans.push(frame.span);
    if (!mealStateSpans.length) return undefined;
    let sawBridge = false;
    for (const sign of [daypartSign, eventSign]) {
      {
      const sourceCursor = new SourceCursor(sign.tokens);
      for (let sourceToken = sourceCursor.next(); sourceToken !== undefined; sourceToken = sourceCursor.next()) {
        const token = sourceToken;
        if (!(token.sourceStart >= start && token.sourceEnd <= end)) continue;
        sawBridge = true;
        const lower = token.canonical;
        if (coordinationConnectorKind(lower ?? token.lower) !== "unknown" ||
            !token.eventAdjunctParticle &&
            (!lower || !EVENT_PREPOSITIONS.has(lower) && !INSTRUCTION_NOMINAL_ARTICLES.has(lower)) &&
            !mealStateSpans.some(span => span.start <= token.sourceStart && token.sourceEnd <= span.end))
          return undefined;

      }
    }
    }
    if (!sawBridge) return undefined;
  }
  // The selected broad event remains a qualifier when a later action mother
  // binds these same event daughters.
  let cont = daypartSign.synsem.cont;
  if (cont.eventSelections?.length) {
    let changed = false;
    const eventSelections = cont.eventSelections.map(event => {
      const timing = event.timing;
      if (event.representation !== "schedule" || !timing?.schedule.when ||
          timing.schedule.when.indexOf(broad) < 0) return event;
      changed = true;
      const when = timing.schedule.when.filter(value => value !== broad);
      return { ...event, timing: { ...timing, schedule: {
        ...timing.schedule, when: when.length ? when : undefined
      } } };
    });
    if (changed) {
      const syntax = cont.eventSyntax;
      cont = { ...cont, eventSelections,
        ...(syntax?.kind === "phrase" ? { eventSyntax: { ...syntax,
          selection: eventSelections.find(event => event.source === syntax.selection.source) ?? syntax.selection } } : {}) };
    }
  }
  return { ...daypartSign.synsem, cont, head: { ...daypartSign.synsem.head,
    schedule: { ...daypart, when: undefined } } };
}

/** A meal relation or matching daypart qualifies the same fixed-clock administrations.
 * Explicit coordination or separate quantified heads retain their event union.
 * @param clockSign Daughter supplying exact clock anchors.
 * @param mealSign Daughter supplying a recognized meal or daypart modifier.
 * @param context Existing source ranges, used only for adjacency/coordination.
 */
export function fixedClockEventAdjunctSynsem(
  clockSign: HpsgFinalizationInput, mealSign: HpsgFinalizationInput, context: HpsgUnificationContext,
  mealSynsem: HpsgSynsem = mealSign.synsem
): { synsem: HpsgSynsem; qualifiedDaypartTokens?: number[] } | undefined {
  const clock = clockSign.synsem.head.schedule;
  const meal = mealSynsem.head.schedule;
  if (!clock?.timeOfDay?.length || !meal?.when?.length ||
      !context.sourceText ||
      (clockSign.synsem.head.dose && mealSynsem.head.dose)) return undefined;
  const isMeal = (event: NonNullable<HpsgScheduleFeature["when"]>[number]) => {
    for (const values of MEAL_TIMING_BY_RELATION.values()) {
      for (const value of values.values()) if (value === event) return true;
    }
    return false;
  };
  const mealQualification = meal.when.every(isMeal);
  let qualifiedDayparts: Set<EventTiming> | undefined;
  if (meal.offset === undefined && meal.offsetMin === undefined && meal.offsetMax === undefined) {
    for (const event of meal.when) {
      const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
      // A matching clock owns only its daypart qualifier. Other coordinated
      // events, such as bedtime, retain their independent occurrences.
      if (range && clock.timeOfDay.some(value => {
        const hour = Number(value.slice(0, 2));
        return clockHourInRange(hour, range);
      })) (qualifiedDayparts ??= new Set()).add(event);
    }
  }
  const daypartQualification = Boolean(qualifiedDayparts?.size);
  // A composed daypart daughter may already contain an independent clock.
  // Its local qualifier can still attach across this constituent boundary.
  // Meal counsel retains its existing clock-free daughter requirement.
  if (!daypartQualification && (!mealQualification || meal.timeOfDay?.length)) return undefined;
  const tokensFor = (sign: HpsgFinalizationInput, field: "when" | "timeOfDay") => {
    let ranges: TextRange[] | undefined;
    if (field === "when") {
      const partialQualification = qualifiedDayparts &&
        meal.when!.some(event => !qualifiedDayparts!.has(event));
      const anchors = sign.synsem.valence.temporal?.eventAnchors ?? [];
      ranges = anchors.filter(anchor =>
        !(anchor.onset && mealSynsem !== mealSign.synsem) &&
        (!partialQualification || qualifiedDayparts!.has(anchor.event)))
        .map(anchor => partialQualification ? anchor.sourceRange : anchor.phraseRange ?? anchor.sourceRange);
    }
    const indices = field === "timeOfDay"
      ? timingIndex(context).read("history" in sign ? sign.history : sign).clock : undefined;
    const cursor = new SourceCursor(sign.tokens), selected: number[] = [];
    let start = Infinity, end = -Infinity;
    let first: HpsgSign["tokens"][number] | undefined, last: HpsgSign["tokens"][number] | undefined;
    for (let sourceToken = cursor.next(); sourceToken !== undefined; sourceToken = cursor.next()) {
      const token = sourceToken;
      if (!(field === "when" ? ranges!.some(range =>
        range.start <= token.sourceStart && token.sourceEnd <= range.end) : indices?.has(token.index))) continue;
      start = Math.min(start, token.sourceStart); end = Math.max(end, token.sourceEnd);
      if (field === "when" && daypartQualification) selected.push(token.index);
      // The original edge reduction excludes commas and retains the
      // later token when source coordinates tie.
      if (token.original === ",") continue;
      if (!first || token.sourceStart <= first.sourceStart) first = token;
      if (!last || token.sourceEnd >= last.sourceEnd) last = token;
    }
    return { start, end, first, last, selected };
  };
  const clocks = tokensFor(clockSign, "timeOfDay"), meals = tokensFor(mealSign, "when");
  const firstClock = clocks.first, lastClock = clocks.last, firstMeal = meals.first, lastMeal = meals.last;
  if (!firstClock || !lastClock || !firstMeal || !lastMeal) return undefined;
  const linked = (token: HpsgSign["tokens"][number]) =>
    coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown";
  if (lastClock.sourceEnd <= firstMeal.sourceStart && (linked(lastClock) || linked(firstMeal)) ||
      lastMeal.sourceEnd <= firstClock.sourceStart && (linked(lastMeal) || linked(firstClock))) return undefined;
  const clockStart = clocks.start, clockEnd = clocks.end, mealStart = meals.start, mealEnd = meals.end;
  const bridgeStart = clockEnd <= mealStart ? clockEnd : mealEnd;
  const bridgeEnd = clockEnd <= mealStart ? mealStart : clockStart;
  if (bridgeStart > bridgeEnd) return undefined;
  const gap = context.sourceText(bridgeStart, bridgeEnd);
  if (!/^[\s,;]*$/u.test(gap)) {
    // Other schedule daughters can intervene without introducing another
    // administration: the duration in "at 07:00 for 7 days before meals".
    // Their existing typed evidence must own every non-separator token.
    const allowed = new Set<number>();
    const clockBridge = timingIndex(context).read("history" in clockSign ? clockSign.history : clockSign).bridge;
    const mealBridge = timingIndex(context).read("history" in mealSign ? mealSign.history : mealSign).bridge;
    // A selected temporal complement includes its governing Method when
    // that head supplies no separate Amount. Unrelated heads cannot bridge
    // a gap between an administration's Clock and its qualifier.
    const method = mealSynsem.head.method;
    if (clockSign.synsem.head.dose && !mealSynsem.head.dose &&
        method?.headClass === "administration" && method.sourceRange) {
      const frame = mealSynsem.valence.instructionActions;
      for (const event of mealSynsem.cont.eventSelections ?? []) {
        if (!event.owner || !frame || frame.indexOf(event.owner) < 0 ||
            !selectedActionOwnsMethod(event.owner, method) || event.representation !== "schedule" ||
            event.source.start < mealStart || event.source.end > mealEnd) continue;
        {
      const sourceCursor = new SourceCursor(mealSign.tokens);
      for (let sourceToken = sourceCursor.next(); sourceToken !== undefined; sourceToken = sourceCursor.next()) {
        const token = sourceToken;
          if (method.sourceRange.start <= token.sourceStart && token.sourceEnd <= method.sourceRange.end)
            allowed.add(token.index);

      }
    }
      }
    }
    const onsetRange = mealSynsem !== mealSign.synsem
      ? mealSign.synsem.valence.temporal?.dayOnset?.sourceRange : undefined;
    if (onsetRange) {
      const sourceCursor = new SourceCursor(mealSign.tokens);
      for (let sourceToken = sourceCursor.next(); sourceToken !== undefined; sourceToken = sourceCursor.next()) {
        const token = sourceToken;if (onsetRange.start <= token.sourceStart && token.sourceEnd <= onsetRange.end) allowed.add(token.index);
      }
    }
    const bridge = new SourceCursor(joinedTokens(clockSign.tokens, mealSign.tokens));
    let sawBridge = false;
    for (let token = bridge.next(); token !== undefined; token = bridge.next()) {
      if (token.sourceStart < bridgeStart || token.sourceEnd > bridgeEnd) continue;
      sawBridge = true;
      if (coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown" ||
          (!/^[,;:]$/u.test(token.original) &&
            !CLOCK_LEAD_TOKENS.has(token.canonical ?? token.lower) && !allowed.has(token.index) &&
            !clockBridge?.has(token.index) && !mealBridge?.has(token.index))) return undefined;
    }
    if (!sawBridge) return undefined;
  }
  const text = context.sourceText(mealStart, mealEnd).trim();
  if (!text) return undefined;
  // The selected event daughter now qualifies the clock. Retain that refined
  // contribution when a later action mother binds the same event daughter.
  let cont = mealSynsem.cont;
  if (cont.eventSelections?.length) {
    const qualified = qualifiedDayparts ?? new Set(meal.when);
    let changed = false;
    const eventSelections = cont.eventSelections.map(event => {
      const timing = event.timing;
      if (event.representation !== "schedule" || !timing?.schedule.when?.length) return event;
      const when = timing.schedule.when.filter(value => !qualified.has(value));
      if (when.length === timing.schedule.when.length) return event;
      changed = true;
      return { ...event, timing: { ...timing, schedule: {
        ...timing.schedule, when: when.length ? when : undefined,
        ...(!when.length ? { offset: undefined, offsetMin: undefined, offsetMax: undefined } : {})
      } } };
    });
    if (changed) {
      const syntax = cont.eventSyntax;
      cont = { ...cont, eventSelections,
        ...(syntax?.kind === "phrase" ? { eventSyntax: { ...syntax,
          selection: eventSelections.find(event => event.source === syntax.selection.source) ?? syntax.selection } } : {}) };
    }
  }
  // The typed qualifier modifies the existing clock, adding no separate
  // administration position. Retain its source evidence on this construction.
  if (daypartQualification) {
    const when = meal.when.filter(event => !qualifiedDayparts!.has(event));
    return { synsem: { ...mealSynsem, cont, head: { ...mealSynsem.head,
      schedule: { ...meal, when: when.length ? when : undefined } } },
      qualifiedDaypartTokens: meals.selected };
  }
  const instruction: HpsgInstructionFeature =
    meal.offset === undefined && meal.offsetMin === undefined && meal.offsetMax === undefined
      ? { text, wordingIntent: { kind: "selected-meal-qualification", events: meal.when } }
      : { text };
  instruction.evidence = [{ rule: "hpsg.cx.schedule.fixed-clock-meal-qualification",
    spans: [{ start: mealStart, end: mealEnd, text }] }];
  return { synsem: {
    ...mealSynsem, cont,
    head: { ...mealSynsem.head, schedule: {
      ...meal, when: undefined, offset: undefined, offsetMin: undefined, offsetMax: undefined
    } },
    valence: { ...mealSynsem.valence,
      instructions: mergeInstructions(mealSynsem.valence.instructions, [instruction]) }
  } };
}

/** An exact clock refines the daypart of NEXT within one administration.
 * Its lexical evidence identifies only that inferred anchor; independently
 * coordinated events retain their own occurrence. */
function nextDayClockAdjunctSynsem(
  clockSign: HpsgFinalizationInput, onsetSign: HpsgFinalizationInput, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const clock = clockSign.synsem.head.schedule, onset = onsetSign.synsem.head.schedule;
  if (!clock?.timeOfDay?.length || !onset?.when?.length ||
      onset.phaseStartReference !== "treatment-day-start") return undefined;
  const nextDay = onsetSign.synsem.valence.temporal?.dayOnset;
  if (!nextDay?.event) return undefined;
  const clockIndices = timingIndex(context).read("history" in clockSign ? clockSign.history : clockSign).clock;
  const onsetStart = nextDay.sourceRange.start, onsetEnd = nextDay.sourceRange.end;
  const daypart = nextDay.event;
  let clockStart = Infinity, clockEnd = -Infinity;
  {
      const sourceCursor = new SourceCursor(clockSign.tokens);
      for (let sourceToken = sourceCursor.next(); sourceToken !== undefined; sourceToken = sourceCursor.next()) {
        const token = sourceToken;
    // A clock-list daughter can own a trailing connector. It belongs to the
    // bridge, not the last clock, so it cannot hide explicit event coordination.
    if (!clockIndices?.has(token.index) ||
        coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown") continue;
    clockStart = Math.min(clockStart, token.sourceStart);
    clockEnd = Math.max(clockEnd, token.sourceEnd);

      }
    }
  if (!daypart || clockStart === Infinity) return undefined;
  const bridgeStart = onsetEnd <= clockStart ? onsetEnd : clockEnd;
  const bridgeEnd = onsetEnd <= clockStart ? clockStart : onsetStart;
  if (bridgeStart > bridgeEnd) return undefined;
  // A coordinator can still be an uncombined daughter. Its declared lexical
  // surface in this owned bridge retains both events in either word order.
  if (context.sourceText &&
      coordinationConnectorKind(context.sourceText(bridgeStart, bridgeEnd)) !== "unknown") return undefined;
  for (const sign of [clockSign, onsetSign])
    {
      const sourceCursor = new SourceCursor(sign.tokens);
      for (let sourceToken = sourceCursor.next(); sourceToken !== undefined; sourceToken = sourceCursor.next()) {
        const token = sourceToken;if (token.sourceStart >= bridgeStart && token.sourceEnd <= bridgeEnd &&
          coordinationConnectorKind(token.canonical ?? token.lower) !== "unknown") return undefined;
      }
    }
  const when = onset.when.filter(event => event !== daypart);
  return { ...onsetSign.synsem, head: { ...onsetSign.synsem.head,
    schedule: { ...onset, when: when.length ? when : undefined } } };
}

/** A fronted interval selects the origin of its actual adjustment head.
 * Ordinary administration intervals retain their own occurrence valence. */
function frontedAdjustmentOriginSynsem(left: HpsgConditionInput, right: HpsgConditionInput): HpsgSynsem | undefined {
  const source = left.synsem, interval = source.valence.relativeInterval, schedule = source.head.schedule;
  const measure = schedule?.relativeAdministrationInterval, temporal = source.valence.temporal;
  const rightFirst = conditionInputToken(right.tokens, 0);
  if (!right.synsem.cont.regimenAdjustment || !interval || !measure || !schedule ||
      source.head.method || source.head.dose || source.valence.instructionActions?.length ||
      source.valence.instructions?.length || source.valence.prn ||
      interval.relation !== AdviceRelation.After && interval.relation !== AdviceRelation.In ||
      schedule.count !== undefined || schedule.countMax !== undefined ||
      interval.sourceRange.start !== conditionInputToken(left.tokens, 0)?.sourceStart ||
      rightFirst !== undefined && interval.sourceRange.end > rightFirst.sourceStart) return undefined;
  const marker = source.cont.coordinationMarker, delimiter = marker?.sourceRange;
  if (marker && (!marker.implicit || marker.coordination !== "conjunction" || !delimiter ||
      delimiter.start < interval.sourceRange.end || delimiter.end > rightFirst!.sourceStart)) return undefined;
  if (conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd !== (delimiter?.end ?? interval.sourceRange.end)) return undefined;
  const duration = temporal?.durations?.find(value => value.kind === "relative-interval" &&
    value.sourceRange.start === interval.sourceRange.start && value.sourceRange.end === interval.sourceRange.end);
  if (!duration) return undefined;
  const selected = bindCivilDayOnset(source, duration);
  if (!selected || !delimiter) return selected;
  return { ...selected, cont: { ...source.cont, coordinationMarker: undefined,
    instructionRelationMarkers: removeClosedTemporalDelimiter(source.cont.instructionRelationMarkers, delimiter) } };
}

function scheduleRefinementSynsems(
  left: HpsgFinalizationInput,
  right: HpsgFinalizationInput,
  context: HpsgUnificationContext
): { left: HpsgSynsem; right: HpsgSynsem; refined: boolean; qualifiedDaypartTokens?: number[] } {
  const adjustmentOrigin = frontedAdjustmentOriginSynsem(left, right);
  if (adjustmentOrigin) return { left: adjustmentOrigin, right: right.synsem, refined: true };
  const nextDayRight = nextDayClockAdjunctSynsem(left, right, context);
  if (nextDayRight) {
    const qualified = fixedClockEventAdjunctSynsem(left, right, context, nextDayRight);
    return { left: left.synsem, right: qualified?.synsem ?? nextDayRight, refined: true,
      qualifiedDaypartTokens: qualified?.qualifiedDaypartTokens };
  }
  const nextDayLeft = nextDayClockAdjunctSynsem(right, left, context);
  if (nextDayLeft) {
    const qualified = fixedClockEventAdjunctSynsem(right, left, context, nextDayLeft);
    return { left: qualified?.synsem ?? nextDayLeft, right: right.synsem, refined: true,
      qualifiedDaypartTokens: qualified?.qualifiedDaypartTokens };
  }
  const qualifiedRight = fixedClockEventAdjunctSynsem(left, right, context);
  if (qualifiedRight) return { left: left.synsem, right: qualifiedRight.synsem, refined: true,
    qualifiedDaypartTokens: qualifiedRight.qualifiedDaypartTokens };
  const qualifiedLeft = fixedClockEventAdjunctSynsem(right, left, context);
  if (qualifiedLeft) return { left: qualifiedLeft.synsem, right: right.synsem, refined: true,
    qualifiedDaypartTokens: qualifiedLeft.qualifiedDaypartTokens };
  const refinedLeft = daypartEventAdjunctSynsem(left, right, context) ?? refinedDefaultCadenceSynsem(left, right);
  if (refinedLeft) return { left: refinedLeft, right: right.synsem, refined: true };
  const refinedRight = daypartEventAdjunctSynsem(right, left, context) ?? refinedDefaultCadenceSynsem(right, left);
  if (refinedRight) return { left: left.synsem, right: refinedRight, refined: true };
  return { left: left.synsem, right: right.synsem, refined: false };
}

/** A terminal condition on a bare shared-negative member belongs to that
 * actual directive domain. An independently authored directive remains local.
 * Walk selected endpoints, not equal origins or neighboring source strings. */
function sharedDirectiveConditionSynsem(
  combined: HpsgSynsem, left: HpsgConditionInput, right: HpsgConditionInput, context: HpsgUnificationContext
): HpsgSynsem {
  const actions = combined.valence.instructionActions;
  const coordinations = combined.valence.instructionCoordinations;
  const scopes = combined.cont.scopedAdministrations;
  const antecedents = combined.valence.instructionConditionAntecedents;
  if (!actions?.length || !coordinations?.length || !scopes?.length || !antecedents?.length) return combined;
  const occurrences = selectedActionOccurrences(actions);
  const directives = new Map<AdviceFrame, NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>[number]>();
  for (const directive of combined.valence.instructionDirectives ?? []) {
    const frame = occurrences.current(directive.frame);
    if (frame) directives.set(frame, directive);
  }
  let result = combined;
  const predecessors = new Map<AdviceFrame, AdviceFrame[]>();
  for (const edge of coordinations) {
    const from = occurrences.current(edge.left), to = occurrences.current(edge.right);
    // A provisional opaque complement has no remaining operand when the
    // selected marker connects its head to an independently guarded Action
    // and the selected predicate daughter consumes that entire operand.
    const owner = from && directives.get(from);
    const tail = owner?.unresolvedCoordinationTail;
    const span = tail?.argument.span;
    if (owner && tail && span && !tail.closed && !edge.implicit && to && from !== to &&
        edge.coordination === tail.coordination && edge.sourceRange.start === tail.sourceRange.start &&
        edge.sourceRange.end <= span.start && tail.sourceRange.end === span.end &&
        scopes.some(({ condition }) => {
          const daughter = condition.predicateDaughter;
          return daughter?.predicate && daughter.predicate === condition.predicate &&
            daughter.sourceStart === span.start && daughter.sourceEnd === span.end &&
            condition.sourceEnd <= condition.targetStart &&
            condition.frames.some(frame => occurrences.current(frame) === to);
        })) {
      const { unresolvedCoordinationTail: _pending, ...closed } = owner;
      result = { ...result, valence: { ...result.valence,
        instructionDirectives: result.valence.instructionDirectives!.map(item => item === owner ? closed : item)
      } };
    }
    if (!from || !to || from.polarity !== AdvicePolarity.Negate ||
        to.polarity !== AdvicePolarity.Negate || to.polaritySource !== "shared") continue;
    const first = directives.get(from), second = directives.get(to);
    if (!first || !second || second.explicit || first.dependent || second.dependent ||
        first.complementRelation === AdviceRelation.Without || second.complementRelation === AdviceRelation.Without) continue;
    // A shared prohibition may license both warnings without making
    // the later predicate govern a separately guarded earlier action.
    if (!edge.implicit && hasPostfixGuard(combined, first, edge.sourceRange.start)) continue;
    const values = predecessors.get(to);
    if (values) { if (values.indexOf(from) < 0) values.push(from); }
    else predecessors.set(to, [from]);
  }
  if (!predecessors.size) return result;
  for (const scope of scopes) {
    const condition = scope.condition;
    if ((condition.relation !== AdviceRelation.If && condition.relation !== AdviceRelation.Unless) ||
        condition.targetEnd > condition.sourceStart) continue;
    const antecedent = antecedents.find(value => !value.alternative &&
      value.relation === condition.relation && value.predicate === condition.predicate &&
      value.sourceStart === condition.sourceStart && value.sourceEnd === condition.sourceEnd &&
      value.targetStart === condition.targetStart && value.targetEnd === condition.targetEnd);
    if (!antecedent) continue;
    const members: AdviceFrame[] = [];
    for (const frame of condition.frames) {
      const current = occurrences.current(frame);
      if (current) members.push(current);
    }
    if (members.length !== condition.frames.length || !members.length) continue;
    const selected = new Set(members);
    for (let index = 0; index < members.length; index++) {
      for (const previous of predecessors.get(members[index]) ?? []) {
        if (previous.span.end > condition.sourceStart || selected.has(previous)) continue;
        selected.add(previous); members.push(previous);
      }
    }
    if (selected.size === condition.frames.length) continue;
    const frames = actions.filter(frame => selected.has(frame));
    const targetStart = Math.min(condition.targetStart, ...frames.map(frame => frame.span.start));
    const fullText = context.sourceText?.(targetStart, condition.sourceEnd) ??
      conditionTokenText(joinedTokens(left.tokens, right.tokens), targetStart, condition.sourceEnd);
    const expanded = { ...condition, frames, targetStart, fullText };
    const closed = { ...antecedent, frames, targetStart };
    const predicate = CONDITION_PREDICATE_SIGNS.get(antecedent);
    if (predicate) CONDITION_PREDICATE_SIGNS.set(closed, predicate);
    const ownRows = result.valence.instructions?.filter(row => row.frames?.length && row.frames.every(frame => {
      const current = occurrences.current(frame);
      return Boolean(current && selected.has(current));
    }));
    const patientInstruction = result.valence.patientInstruction;
    result = { ...result, valence: { ...result.valence,
      instructionConditionAntecedents: result.valence.instructionConditionAntecedents?.map(value =>
        value === antecedent ? closed : value),
      instructions: scopedInstruction(expanded, result),
      patientInstruction: patientInstruction?.text === condition.fullText
        ? { ...patientInstruction, text: fullText } : patientInstruction
    }, cont: { ...result.cont, scopedAdministrations: result.cont.scopedAdministrations?.map(value =>
      value === scope ? { ...value, condition: expanded,
        instructions: mergeInstructions(value.instructions, ownRows) } : value) } };
  }
  return result;
}

/** The selected occurrence can close its own trailing Activity or
 * a guarded Repeat's Event. Both scope carriers follow the argument. */
function extendGuardedEvent(synsem: HpsgSynsem, context: HpsgUnificationContext): HpsgSynsem {
  const actions = synsem.valence.instructionActions;
  const scopes = synsem.cont.scopedAdministrations;
  const events = synsem.cont.eventSelections;
  if (!actions?.length || !scopes?.length || !events?.length || !context.sourceText) return synsem;
  const occurrences = selectedActionOccurrences(actions);
  let result = synsem;
  for (const scope of scopes) {
    const condition = scope.condition;
    if (condition.targetRanges || condition.frames.length !== 1 || condition.boundWithholdingActions?.length) continue;
    const postposed = condition.sourceEnd > condition.targetStart;
    // A local Repeat can retain the measure from its selected nominal.
    // The Event must close on the actual guarded occurrence.
    const head = condition.frames[0];
    if (postposed ? !predicateSelectsRepeat(head, condition) &&
        !(head.predicate.semanticClass === "observe" && independentProcedureNominal(head, context.options, true) &&
          condition.targetStart === head.span.start && condition.targetEnd === head.span.end &&
          (condition.relation === AdviceRelation.If || condition.relation === AdviceRelation.When))
        : scope.head.dose) continue;
    const frame = occurrences.current(condition.frames[0]);
    if (!frame || frame.span.start < condition.targetStart || frame.span.start >= condition.targetEnd ||
        frame.span.end <= condition.targetEnd) continue;
    let completes = false, timed = false, separateTiming = false;
    for (const event of events) {
      let local = event.owner === frame && Boolean(event.arguments?.length);
      const measured = local && postposed && event.daughters.some(daughter => daughter.quantity &&
        (daughter.relation === "before" || daughter.relation === "after"));
      if (local) for (const arg of event.arguments!) {
        // A measured relative Event may retain one authored Time
        // spanning both its measure and the governed event nominal.
        const offset = postposed && arg.role === AdviceArgumentRole.Time && arg.authoredPhrase &&
          arg.span?.start === event.source.start && arg.span.end === event.source.end &&
          event.daughters.some(daughter => daughter.quantity);
        const measure = measured && arg.role === AdviceArgumentRole.Duration && arg.quantity &&
          event.arguments!.some(anchor => anchor.role === AdviceArgumentRole.Activity && anchor.relation === arg.relation);
        if ((postposed ? !isIndicatedRepeatEvent(arg) && !offset && !measure : arg.role !== AdviceArgumentRole.Activity) ||
            frame.args.indexOf(arg) < 0) {
          local = false;
          break;
        }
      }
      if (local && event.source.start >= condition.targetEnd && event.source.end === frame.span.end &&
          (!postposed || condition.sourceEnd <= event.source.start))
        completes = true;
      if (event.timing) {
        if (!local || event.representation !== "instruction") separateTiming = true;
        else if (!event.condition) timed = true;
      }
    }
    if (!completes) continue;
    const antecedent = result.valence.instructionConditionAntecedents?.find(value =>
      !value.alternative && !value.clinicalGuard && value.predicate === condition.predicate &&
      value.sourceStart === condition.sourceStart && value.sourceEnd === condition.sourceEnd &&
      value.targetStart === condition.targetStart && value.targetEnd === condition.targetEnd);
    if (!antecedent || postposed && !antecedent.prnReading) continue;
    const targetEnd = frame.span.end, frames = [frame];
    const fullText = context.sourceText(postposed ? condition.targetStart : condition.sourceStart, targetEnd);
    const expanded = { ...condition, frames, targetEnd, fullText };
    const closed = { ...antecedent, frames, targetEnd };
    const predicate = CONDITION_PREDICATE_SIGNS.get(antecedent);
    if (predicate) CONDITION_PREDICATE_SIGNS.set(closed, predicate);
    // Reuse the ordinary scope selection for a timing daughter that
    // completed after its head was already guarded. Only this Action
    // licenses the Activity. Other timed owners can still bind later.
    const native = canPlanNativeUnification(context);
    if (native && timed && !separateTiming && !result.head.dose && !result.head.method &&
        result.head.schedule?.attachmentClass === "procedure") {
      result = selectEventDaughters(result, actions, undefined, undefined, expanded, undefined, undefined, context);
    }
    // A later Activity may extend the selected Action after its scope
    // was formed. The original instruction still owns its wording, but
    // its sole frame must be the one now licensed by this very scope.
    let rows = scope.instructions;
    if (native && rows) {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.attachment !== "independent" || row.coding || row.i18n ||
            row.frames?.length !== 1 || row.frames[0] !== condition.frames[0]) continue;
        if (rows === scope.instructions) rows = rows.slice();
        rows[i] = { ...row, frames };
      }
    }
    const patient = result.valence.patientInstruction;
    result = { ...result, valence: { ...result.valence,
      instructionConditionAntecedents: result.valence.instructionConditionAntecedents?.map(value =>
        value === antecedent ? closed : value),
      instructions: scopedInstruction(expanded, result),
      patientInstruction: patient?.text === condition.fullText ? { ...patient, text: fullText } : patient
    }, cont: { ...result.cont, scopedAdministrations: result.cont.scopedAdministrations?.map(value =>
      // Only the Site owned by this exact guarded Action travels with
      // its newly selected Event. Keep other condition-local owners local.
      value === scope ? { ...value, condition: expanded, instructions: rows,
        ...(value.site?.actionOwner === condition.frames[0]
          ? { site: { ...value.site, actionOwner: frame } } : {}) } : value) } };
  }
  return result;
}

/** An explicit conjunction extends the actual fronted procedural target.
 * Either daughter can retain the coordinator; the selected predicate and
 * completed right target still discharge the ordinary condition valence. */
/** Discharge only the daughter carrying the connector. The input without
 * a marker is already the selected unification operand. Sign evidence
 * stays on its actual daughter throughout. */
function dischargeCoordinationMarker(synsem: HpsgSynsem): HpsgSynsem {
  return synsem.cont.coordinationMarker
    ? { ...synsem, cont: { ...synsem.cont, coordinationMarker: undefined } }
    : synsem;
}

/** Determine the actual scope obligation before the two daughters
 * can license a joint coding. A fronted predicate can still select the
 * right conjunct. Its independent lexical code is only provisional. */
function coordinatedConditionDependency(left: HpsgConditionInput, first: HpsgSynsem, second: HpsgSynsem) {
  const marker = first.cont.coordinationMarker ?? second.cont.coordinationMarker;
  const rightFrames = second.valence.instructionActions;
  if (marker?.coordination !== "conjunction" || marker.implicit || !marker.sourceRange ||
      !rightFrames?.length || second.valence.instructionCondition ||
      second.valence.instructionConditionAntecedents?.length || second.cont.scopedAdministrations?.length ||
      second.cont.clinicalAdjunct || conditionTargetIsAdministration(second, rightFrames) ||
      rightFrames.some(frame => frame.span.start < marker.sourceRange!.end)) return;
  return frontedCoordinationScope(left, first, marker.sourceRange);
}

function frontedCoordinationScope(left: HpsgConditionInput, first: HpsgSynsem, range: TextRange) {
  const scope = first.cont.scopedAdministrations?.find(value =>
    value.condition.sourceEnd <= value.condition.targetStart &&
    value.condition.targetEnd <= range.start &&
    !first.valence.instructionActions?.some(frame =>
      value.condition.targetEnd <= frame.span.start && frame.span.end <= range.start) &&
    !conditionTokenSome(left.tokens, token => value.condition.targetEnd <= token.sourceStart &&
      token.sourceEnd <= range.start && /^[;.!?]$/u.test(token.original)));
  if (!scope) return;
  const condition = scope.condition;
  const antecedent = first.valence.instructionConditionAntecedents?.find(value =>
    !value.alternative && !value.clinicalGuard && value.predicate === condition.predicate &&
    value.sourceStart === condition.sourceStart && value.sourceEnd === condition.sourceEnd &&
    value.targetStart === condition.targetStart && value.targetEnd === condition.targetEnd);
  const predicate = antecedent && CONDITION_PREDICATE_SIGNS.get(antecedent);
  if (!antecedent || !predicate || conditionTargetIsAdministration(
      { ...first, head: scope.head, valence: { ...first.valence, site: scope.site } }, condition.frames)) return;
  return { scope, antecedent, predicate };
}

/** An implicit comma selected between two overt prohibitions can
 * coordinate the consequences of a fronted IF. Discharge that delimiter
 * on the two selected directives before licensing an independent program.
 * A second condition, a temporal linker or a sentence closes this domain. */
export function guardedWarningCoordination(
  left: HpsgSign, right: HpsgSign, first: HpsgSynsem, second: HpsgSynsem,
  context: HpsgUnificationContext, tokens: HpsgSign["tokens"]
) {
  const boundary = second.cont.clinicalAdjunct?.programBoundary;
  if (!boundary?.implicit || boundary.kind !== AdviceRelation.Then || !first.cont.scopedAdministrations?.length ||
      second.valence.instructionCondition || second.valence.instructionConditionAntecedents?.length ||
      second.cont.scopedAdministrations?.length || second.cont.coordinationMarker || first.cont.coordinationMarker ||
      second.valence.instructionActions?.length !== 1) return;
  const range = boundary.sourceRange, comma = right.tokens[0], after = second.valence.instructionActions[0];
  if (comma?.kind !== LexKind.Separator || comma.original !== "," ||
      comma.sourceStart !== range.start || comma.sourceEnd !== range.end || range.end > after.span.start ||
      after.force !== AdviceForce.Warning || after.polarity !== AdvicePolarity.Negate ||
      !second.valence.instructionDirectives?.some(d => d.explicit && !d.dependent && d.frame === after)) return;
  const pending = frontedCoordinationScope(left, first, range);
  const condition = pending?.scope.condition;
  if (!pending || condition?.relation !== AdviceRelation.If ||
      condition.targetEnd !== tokens[right.span.start - 1]?.sourceEnd) return;
  // A late recipient retains its own constituent extent when it shares
  // a predicate. Test the actual selected guard in the clause, including
  // its boundary. An undelimited IF can still modify the previous dose.
  let index = right.span.start - 1;
  while (index > left.span.start && tokens[index].sourceStart > condition.sourceStart) index--;
  if (tokens[index].sourceStart !== condition.sourceStart ||
      index !== 0 && (index === left.span.start || !/^[;.!?]$/u.test(tokens[index - 1].original))) return;
  for (const before of condition.frames) {
    if (before.span.end !== condition.targetEnd || before.force !== AdviceForce.Warning ||
        before.polarity !== AdvicePolarity.Negate ||
        !first.valence.instructionDirectives?.some(d => d.explicit && !d.dependent && d.frame === before)) continue;
    return { synsem: actionCoordinationSynsem(left, right, first, second, context, pending,
      [{ left: before, right: after, coordination: "conjunction", implicit: true, sourceRange: range }]) };
  }
}

// A closed Action owns its local procedure projection, not the same
// method name in every independent conjunct. The authored Action list
// keeps all occurrences; a later continuation only sees this head's port.
// Preserve wholly unowned ranges, which can still represent open valence.
function localCoordinatedFeature<T extends { sourceRange?: TextRange; sourceRanges?: readonly TextRange[] }>(
  feature: T | undefined, actions: readonly AdviceFrame[]
): T | undefined {
  if (!feature?.sourceRange || !feature.sourceRanges?.length) return feature;
  const primary = feature.sourceRange;
  const owner = actions.find(action => action.span.start <= primary.start && primary.end <= action.span.end);
  if (!owner) return feature;
  let retained: TextRange[] | undefined;
  for (let i = 0; i < feature.sourceRanges.length; i++) {
    const range = feature.sourceRanges[i];
    if ((range.start < owner.span.start || range.end > owner.span.end) &&
        actions.some(action => action !== owner && action.span.start <= range.start && range.end <= action.span.end)) {
      if (!retained) retained = feature.sourceRanges.slice(0, i);
    } else if (retained) retained.push(range);
  }
  return retained ? { ...feature, sourceRanges: retained.length > 1 ? retained : undefined } : feature;
}
function closeCoordinatedProcedureFeatures(synsem: HpsgSynsem, context: HpsgUnificationContext): HpsgSynsem {
  const { head, valence, cont, nonlocal } = synsem, actions = valence.instructionActions;
  if (!actions || actions.length < 2 || head.dose || head.schedule ||
      valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      valence.instructionReferences?.length || nonlocal?.scopeRequirements?.length ||
      cont.clinicalAdjunct || cont.guard || cont.scopedAdministrations?.length ||
      (!head.method?.sourceRanges && !head.route?.sourceRanges) ||
      !canPlanNativeUnification(context)) return synsem;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.polarity !== AdvicePolarity.Negate || i && actions[i-1].span.end > action.span.start) return synsem;
  }
  const method = head.method && !head.method.productFormKey && !head.method.doseReference &&
    head.method.headClass === "procedure" ? localCoordinatedFeature(head.method, actions) : head.method;
  const route = head.route?.attachmentClass === "procedure" && !head.route.productFormKey
    ? localCoordinatedFeature(head.route, actions) : head.route;
  return method === head.method && route === head.route ? synsem : { ...synsem, head: { ...head, method, route } };
}

function closeEarlierSignedMeasure(first: HpsgSynsem, second: HpsgSynsem, selectedList = false): HpsgSynsem {
  const before = localSignedMeasure(first, selectedList), after = before && localSignedMeasure(second, selectedList);
  if (!before || !after || selectedActionOrigin(before) === selectedActionOrigin(after)) return first;
  const { method, route } = first.head;
  const ownMethod = method?.headClass === "procedure" && !method.sourceRanges?.length && !!method.sourceRange &&
    selectedActionOwnsMethod(before, method);
  // A co-introduced default Route has no independent wording. A separate
  // Route remains a constraint on the original unifier.
  const ownRoute = ownMethod && route?.attachmentClass === "procedure" && !route.sourceRanges?.length &&
    route.sourceRange?.start === method.sourceRange!.start && route.sourceRange.end === method.sourceRange!.end;
  return { ...first, head: { ...first.head, dose: undefined, method: ownMethod ? undefined : method,
    route: ownRoute ? undefined : route } };
}

function actionCoordinationSynsem(
  left: HpsgConditionInput, right: HpsgConditionInput, first: HpsgSynsem, second: HpsgSynsem, context: HpsgUnificationContext,
  pending = coordinatedConditionDependency(left, first, second),
  links?: HpsgSynsem["valence"]["instructionCoordinations"]
): HpsgSynsem | undefined {
  if (first.cont.coordinationMarker && second.cont.coordinationMarker) {
    const owner = clockAlternativeOwner(second);
    // Discharge the inner OR only for a signed recipient. An executable
    // choice must retain its own branches in the utterance.
    if (!owner || owner.polarity !== AdvicePolarity.Negate ||
        !selectClockDaughters(second.valence.temporal?.clocks, second.valence.instructionActions,
          second.head.dose, second.head.method, second.valence.instructionWithholding)?.every(
            clock => clock.owner === owner && clock.selectedScope === "procedure")) return;
  }
  const outgoing = first.cont.coordinationMarker;
  const incoming = second.cont.coordinationMarker;
  const list = selectedSignedActionContinuations(context);
  const measuredPeer = incoming && list?.measuredPeers.get(incoming);
  const binding = second.head.dose?.actionBinding;
  const selectedLink = !!(outgoing && list?.markers.has(outgoing) || incoming && list?.markers.has(incoming));
  const completed = selectedLink && binding?.preparation && localSignedMeasure(second, true)
    ? { ...second, head: { ...second.head, dose: undefined } } : second;
  const complement = dischargeCoordinationMarker(completed);
  const previous = (outgoing && !outgoing.implicit && (outgoing.coordination === "disjunction" || list?.markers.has(outgoing)) ||
      measuredPeer && binding && selectedActionOrigin(binding.frame) === measuredPeer)
    ? closeEarlierSignedMeasure(first, second, selectedLink) : first;
  const leftRecipient = independentlyGroundedProcedureSites(previous, completed)
    ? { ...previous, valence: { ...previous.valence, site: undefined } } : previous;
  const combined = unifySynsem(dischargeCoordinationMarker(leftRecipient), complement, context,
    pending ? second.valence.instructionActions : undefined);
  if (!combined) return undefined;
  if (!pending) return closeCoordinatedProcedureFeatures(combined, context);
  const { scope, antecedent, predicate } = pending;
  const instructionCoordinations = links
    ? mergeInstructionCoordinations(combined.valence.instructionCoordinations, links)
    : combined.valence.instructionCoordinations;
  const condition = scope.condition;
  const selected = selectedInstructionCondition(predicate,
    { ...right, synsem: complement }, context.sourceText);
  if (!selected) return undefined;
  const owners = condition.frames.concat(selected.frames).map(selectedActionOrigin);
  const frames = combined.valence.instructionActions!.filter(frame => owners.indexOf(selectedActionOrigin(frame)) >= 0);
  const targetEnd = Math.max(condition.targetEnd, selected.targetEnd);
  let fullText = context.sourceText?.(condition.sourceStart, targetEnd);
  if (fullText === undefined) {
    const words: string[] = [];
    for (const tokens of [left.tokens, right.tokens]) {
      const cursor = new SourceCursor(tokens);
      for (let token = cursor.next(); token !== undefined; token = cursor.next())
        if (condition.sourceStart <= token.sourceStart && token.sourceEnd <= targetEnd) words.push(token.original);
    }
    fullText = words.join(" ");
  }
  const expanded = { ...condition, frames, targetEnd, fullText, safety: condition.safety || selected.safety };
  const closed = { ...antecedent, frames, targetEnd };
  CONDITION_PREDICATE_SIGNS.set(closed, predicate);
  const patientInstruction = combined.valence.patientInstruction;
  const selectedScope = { ...scope, condition: expanded,
    instructions: mergeInstructions(scope.instructions, second.valence.instructions),
    patientInstruction: mergePatientInstruction(scope.patientInstruction, second.valence.patientInstruction) };
  const rows = scopedInstruction(expanded, combined, combined.valence.instructionActions,
    canPlanNativeUnification(context) ? selectedScope : undefined);
  return { ...combined, valence: { ...combined.valence, instructionCoordinations,
    instructionConditionAntecedents: combined.valence.instructionConditionAntecedents?.map(value =>
      value === antecedent ? closed : value),
    instructions: rows,
    patientInstruction: patientInstruction?.text === condition.fullText
      ? { ...patientInstruction, text: fullText } : patientInstruction
  }, cont: { ...combined.cont, scopedAdministrations: combined.cont.scopedAdministrations?.map(value =>
    value === scope ? selectedScope : value) } };
}

/** A bare cardinal before a count-selecting cadence is an occurrence count.
 * The competing unitless Amount remains admissible only with its open action
 * binding or an already selected administration head; existing binding closure
 * still requires that exact head in the completed mother. */
function selectedCountCadenceAcceptsAmount(amount: HpsgConditionInput, cadence: HpsgConditionInput): boolean {
  // A local count immediately followed by its count-selecting period cannot
  // close early and donate the period to a different administration. Test
  // actual adjacent daughters, including a larger right-hand constituent.
  if (amount.span.end === cadence.span.start &&
      cadence.synsem.valence.temporal?.countCadences?.some(range =>
        range.start === conditionInputToken(cadence.tokens, 0)?.sourceStart)) {
    const last = conditionInputToken(amount.tokens, amount.tokens.length - 1)!;
    // A count word and its adjacent period supply one counted cadence.
    // The first few Clocks can already match the count, allowing two
    // separate recurrences to unify and lose the explicit frequency.
    const schedule = amount.synsem.head.schedule;
    if (schedule?.frequency && amount.synsem.valence.temporal?.recurrenceRanges?.some(range =>
        range.start === last?.sourceStart && range.end === last.sourceEnd)) {
      const counted = countFrequencyNominalAt({ tokens: [last, conditionInputToken(cadence.tokens, 0)!] }, 0);
      if (counted?.end === 2 && counted.schedule?.frequency === schedule.frequency &&
          counted.schedule.period === schedule.period && counted.schedule.periodUnit === schedule.periodUnit) return false;
    }
    if (amount.synsem.valence.instructionReferences?.length) {
      for (const prior of amount.synsem.valence.temporal?.constraints ?? []) {
        if (prior.selectedScope !== "procedure" || !prior.owner || !prior.argument ||
            prior.sourceRange.end !== last?.sourceEnd || prior.sourceRange.start !== last.sourceStart ||
            prior.value.frequency === undefined || prior.value.period === undefined ||
            prior.value.periodUnit === undefined) continue;
        if (countFrequencyNominalAt({ tokens: [last, conditionInputToken(cadence.tokens, 0)!] }, 0)?.end === 2) return false;
      }
    }
  }
  const dose = amount.synsem.head.dose;
  if (!dose || dose.unit || dose.actionBinding || amount.synsem.head.method ||
      amount.tokens.length !== 1 ||
      conditionInputToken(amount.tokens, 0)!.kind !== LexKind.Number && conditionInputToken(amount.tokens, 0)!.kind !== LexKind.NumberRange ||
      amount.span.end !== cadence.span.start ||
      !cadence.synsem.valence.temporal?.countCadences?.some(range =>
        range.start === conditionInputToken(cadence.tokens, 0)?.sourceStart)) return true;
  if (dose.comparator || dose.clinicalQuantity || dose.divisionCount !== undefined || dose.allocation) return true;
  const low = dose.value ?? dose.range?.low;
  const high = dose.range?.high;
  return low === undefined || !Number.isInteger(low) || low < 0 ||
    (high === undefined ? low === 0 : !Number.isInteger(high) || high <= 0 || high < low);
}

type SelectedDirectiveHead = NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>[number];
interface SourceSelectedDirectiveClosure {
  readonly heads: PhaseList<SelectedDirectiveHead>;
  readonly closed: boolean;
}
interface SelectedDirectiveClosure extends SourceSelectedDirectiveClosure {
  readonly heads: readonly SelectedDirectiveHead[];
}
const NO_SELECTED_DIRECTIVE_HEADS: SelectedDirectiveClosure = { heads: [], closed: true };

/** A measured preparation may span a selected schedule daughter that
 * it has not yet consumed. The outer words alone do not discharge that
 * dependency before its Amount is offered to an independent head. */
function pendingPreparationSchedule(
  sign: HpsgConditionInput | NativeUnificationSource, directive: SelectedDirectiveHead
): boolean {
  const slots = "selectedScheduleDaughters" in sign ? sign.selectedScheduleDaughters : undefined;
  if (!slots?.length) return false;
  const meaning = "synsem" in sign ? sign.synsem : nativeSourceMeaning(sign);
  const binding = "procedure" in meaning ? undefined : meaning.head.dose?.actionBinding;
  let consumed: Set<number> | undefined;
  const unconsumed = (index: number) => {
    if (!consumed) {
      consumed = new Set<number>();
      const source = new SourceCursor("producing" in sign ? sign.coverage : conditionInputCoverage(sign));
      for (let token = source.next(); token !== undefined; token = source.next()) consumed.add(token);
    }
    return !consumed.has(index);
  };
  // A negative head cannot bind a medication amount but still owes
  // the same internal Time before its coordinator can take another head.
  if (directive.frame.polarity === AdvicePolarity.Negate)
    return slots.some(slot => slot.role === "administration-schedule" &&
      internalPreparationCadence(directive.frame, slot.sourceRange) &&
      slot.tokenIndices.some(unconsumed));
  if (!binding?.preparation || binding.administration ||
      selectedActionOrigin(binding.frame) !== selectedActionOrigin(directive.frame)) return false;
  const span = directive.frame.span;
  return slots.some(slot => slot.role === "administration-schedule" &&
    directive.head.end <= slot.sourceRange.start && slot.sourceRange.end < span.end &&
    slot.tokenIndices.some(unconsumed));
}

/** Actual head membership and authored complement closure are intrinsic to an immutable daughter. */
export function selectedDirectiveClosure(
  sign: HpsgConditionInput, directives?: readonly SelectedDirectiveHead[]
): SelectedDirectiveClosure;
export function selectedDirectiveClosure(
  sign: HpsgConditionInput | NativeUnificationSource, directives?: readonly SelectedDirectiveHead[]
): SourceSelectedDirectiveClosure;
export function selectedDirectiveClosure(
  sign: HpsgConditionInput | NativeUnificationSource, directives?: readonly SelectedDirectiveHead[]
): SourceSelectedDirectiveClosure {
  if ("producing" in sign && sign.nativeSign) sign = sign.nativeSign;
  const meaning = "synsem" in sign ? sign.synsem : nativeSourceMeaning(sign);
  // The retained Action operation preserves the original closed directive
  // heads. Semantic-bearing operations still execute the original equation.
  if (!("valence" in meaning) && directives === undefined)
    return { heads: "procedure" in meaning ? meaning.procedure.directives : meaning.directives, closed: true };
  directives ??= "valence" in meaning ? meaning.valence.instructionDirectives : undefined;
  if (!directives?.length) return NO_SELECTED_DIRECTIVE_HEADS;
  const first = conditionInputToken(sign.tokens, 0)?.sourceStart,
    last = conditionInputToken(sign.tokens, sign.tokens.length - 1)?.sourceEnd;
  let selected: SelectedDirectiveHead[] | undefined;
  // Ordered disjoint heads can share one forward token scan. A head
  // can also reuse a token, be missing, or arrive out of source order.
  // Once a boundary might be behind the cursor, index both exact sets
  // for this daughter instead of scanning every prefix again.
  let cursor = 0;
  const source = new SourceCursor(sign.tokens);
  let positions: { starts: Set<number>; ends: Set<number> } | undefined;
  let closed = true;
  for (let index = 0; index < directives.length; index++) {
    const directive = directives[index];
    const { start, end } = directive.head;
    let begins = false, finishes = false;
    if (!positions) {
      const from = cursor;
      for (let token = source.next(); token !== undefined; token = source.next()) {
        cursor++;
        if (token.sourceStart === start) begins = true;
        if (token.sourceEnd === end) finishes = true;
        if (begins && finishes) break;
      }
      if ((!begins || !finishes) && (from || index + 1 < directives.length)) {
        positions = { starts: new Set(), ends: new Set() };
        const all = new SourceCursor(sign.tokens);
        for (let token = all.next(); token !== undefined; token = all.next()) {
          positions.starts.add(token.sourceStart);
          positions.ends.add(token.sourceEnd);
        }
      }
    }
    if (positions) {
      begins = positions.starts.has(start);
      finishes = positions.ends.has(end);
    }
    if (!begins || !finishes) {
      if (!selected) selected = directives.slice(0, index);
      continue;
    }
    if (selected) selected.push(directive);
    if (closed && pendingPreparationSchedule(sign, directive)) closed = false;
    if (closed) for (const argument of directive.frame.args) {
      if (argument.span && !(first !== undefined && last !== undefined && first <= argument.span.start && argument.span.end <= last)) {
        closed = false;
        break;
      }
    }
  }
  const heads = selected ?? directives;
  const result = heads.length ? { heads, closed } : NO_SELECTED_DIRECTIVE_HEADS;
  return result;
}

/** A selected local weekday can have a separate governor. Match the
 * argument to its own day constituent, with or without that marking. */
function localProhibitionDay(s: HpsgSynsem, frame: AdviceFrame): boolean {
  const constraints = s.valence.temporal?.constraints;
  if (!constraints?.length || frame.polarity !== AdvicePolarity.Negate) return false;
  return frame.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
    constraints.some(c => c.owner === frame && c.selectedScope === "procedure" &&
      c.value.dayOfWeek?.length && c.value.sourceRanges?.some(range =>
        arg.span!.start <= range.start && range.end <= arg.span!.end)));
}

/** Whole-medication and measured nominals have no independent Time or
 * Site selector. A measured target must be the selected withholding
 * daughter's own scalar; matching a recipient still requires its Dose. */
export function selectedMedicationCalendarTarget(
  target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>, synsem: HpsgSynsem, composed = false
): boolean {
  if (target.site || target.quantifier || target.when?.length || target.timeOfDay?.length ||
      target.clockRanges?.length || target.offset !== undefined || target.offsetMin !== undefined ||
      target.offsetMax !== undefined) return false;
  const dose = target.dose;
  if (dose) {
    const actions = synsem.valence.instructionActions;
    const calendar = synsem.cont.clinicalAdjunct?.conditionTarget;
    if (dose.value !== undefined && dose.unit && !dose.range && !dose.comparator && !dose.defaulted &&
        actions && actions.length > 1 && !target.members && target.excludedWeekdays?.length &&
        (target === calendar || (calendar?.members?.indexOf(target) ?? -1) >= 0) &&
        actions.every((action, i) => action.polarity === AdvicePolarity.Negate &&
          (!i || action.polaritySource === "shared" &&
           selectedActionLink(synsem, actions[i - 1], action)?.coordination === "disjunction")) &&
        synsem.valence.instructionWithholding?.some(member => {
          if (member.adviceOnly || member.target.dose !== dose || Object.keys(member.target).length !== 1) return false;
          const owner = selectWithholdingTarget(member, actions)?.frame;
          return !!owner && localProhibitionDay(synsem, owner) &&
            !!target.sourceActionRanges?.some(r => r.start === owner.span.start && r.end === owner.span.end);
        })) return true;
    return dose.value !== undefined && !!dose.unit && !dose.range && !dose.comparator && !dose.defaulted &&
      target === synsem.cont.clinicalAdjunct?.conditionTarget && !target.members &&
      !!actions && Boolean(synsem.valence.instructionWithholding?.some(daughter => !daughter.adviceOnly &&
        daughter.target.dose === dose && Object.keys(daughter.target).length === 1 &&
        (composed || actions.length === 1 ||
          // A coordinated prohibition can share the weekday while the
          // recurrence belongs only to the measured member. Its recipient
          // must still agree with that member's dose and cadence.
          daughter.frame.args.some(arg => (isCadenceArgument(arg) ||
            arg.role === AdviceArgumentRole.Time && arg.span && target.excludedWeekdays?.length &&
            daughter.frame.args.some(isCadenceArgument) && signedActionAmount(synsem, daughter.frame) &&
            synsem.valence.temporal?.constraints?.some(day =>
              day.owner === daughter.frame && day.selectedScope === "procedure" && day.value.dayOfWeek?.length &&
              day.value.sourceRanges?.some(range => arg.span!.start <= range.start && range.end <= arg.span!.end))) &&
            actions.every(frame => frame.polarity === AdvicePolarity.Negate && frame.args.indexOf(arg) >= 0))) &&
        actions.indexOf(daughter.frame) >= 0 && target.sourceActionRanges?.some(range =>
          range.start === daughter.frame.span.start && range.end === daughter.frame.span.end)));
  }
  return Boolean(synsem.valence.instructionWithholding?.some(daughter =>
    !daughter.adviceOnly && Object.keys(daughter.target).length === 0 &&
    synsem.valence.instructionActions?.some(action =>
      selectedActionOrigin(action) === selectedActionOrigin(daughter.frame) &&
      target.sourceActionRanges?.some(range =>
        range.start === action.span.start && range.end === action.span.end))));
}

/** Either daughter can carry this boundary. The following command fixes
 * its upper limit, so the last qualifying start answers all earlier heads. */
function calendarCommandBoundary(sign: HpsgConditionInput, following?: HpsgConditionInput): number | undefined {
  const end = following?.synsem.head.method?.sourceRange?.start;
  if (!following || end === undefined) return undefined;
  let latest: number | undefined;
  for (const { synsem: { cont } } of [sign, following]) {
    const marker = cont.coordinationMarker;
    if (marker?.coordination === "conjunction" && marker.sourceRange && marker.sourceRange.end <= end &&
        (latest === undefined || marker.sourceRange.start > latest)) latest = marker.sourceRange.start;
    for (const link of cont.instructionRelationMarkers ?? []) {
      if (link.kind === AdviceRelation.Then && link.sourceRange.end <= end &&
          (latest === undefined || link.sourceRange.start > latest)) latest = link.sourceRange.start;
    }
  }
  return latest;
}

/** A calendar prohibition can select a second Amount under its own
 * overt OR. The right head is provisionally positive until the two
 * directives unify. Retrieval sees the open left valence, and actual
 * combination must also bind the right nominal to that very directive. */
export function calendarDisjunction(sign: HpsgConditionInput, following?: HpsgConditionInput): boolean {
  const source = sign.synsem, marker = source.cont.coordinationMarker;
  if (!marker?.sourceRange || marker.implicit || marker.coordination !== "disjunction" ||
      !source.cont.clinicalAdjunct?.conditionTarget?.dose) return false;
  const owner = source.valence.instructionActions?.[0];
  if (!owner || owner.polarity !== AdvicePolarity.Negate || owner.span.end > marker.sourceRange.start ||
      !source.valence.instructionDirectives?.some(d => d.frame === owner && d.explicit && !d.dependent))
    return false;
  if (!following) return true;
  const right = following.synsem, binding = right.head.dose?.actionBinding;
  if (!binding || binding.preparation || binding.administration || right.valence.prn ||
      right.cont.scopedAdministrations?.length || right.valence.instructionConditionAntecedents?.length ||
      right.valence.instructionActions?.length !== 1 || right.valence.instructionActions[0] !== binding.frame ||
      binding.frame.args.indexOf(binding.argument) < 0 || marker.sourceRange.end > binding.frame.span.start ||
      !right.head.method || !selectedActionOwnsMethod(binding.frame, right.head.method)) return false;
  return requiresSharedNegativeCoordination(source, right, marker.sourceRange, marker.coordination,
    owner.span, binding.frame.span);
}

/** A measured withholding head can still owe its own Time. Neither a
 * separate administration nor a predicate supplies the missing weekday. */
function pendingWithholdingTime(sign: HpsgConditionInput, following?: HpsgConditionInput, closingCondition = false): boolean {
  if (!sign.selectedScheduleDaughters?.length || !sign.synsem.valence.instructionWithholding?.length) return false;
  const boundary = closingCondition ? undefined : calendarCommandBoundary(sign, following);
  return selectsWithholdingTime(sign, (slot, consumed) => !consumed.has(slot.tokenIndices[0]), member => {
    if (!member.target.dose || member.requiresNegation) return false;
    if (closingCondition) return !!member.target.incompleteClockWindow;
    return member.frame.polarity !== AdvicePolarity.Negate ||
      boundary !== undefined && member.frame.span.end <= boundary;
  });
}

/** A complete calendar still selects its actual administration.
 * Generic Action sequencing cannot discharge that target. */
export function pendingMedicationCalendarTarget(sign: HpsgConditionInput, following?: HpsgConditionInput): boolean {
  if (pendingWithholdingTime(sign, following)) return true;
  const synsem = sign.synsem, withholding = synsem.valence.instructionWithholding;
  const clinical = synsem.cont.clinicalAdjunct, target = clinical?.conditionTarget;
  if (synsem.head.dose && synsem.head.dose.attachmentClass !== "procedure" ||
      synsem.valence.instructionCondition || synsem.nonlocal?.scopeRequirements?.length ||
      !target || target.members || target.hasUnconsumedSource || target.durationBounded ||
      target.allocationUnresolved || target.condition ||
      !(target.excludedWeekdays?.length || target.excludedDates?.length) ||
      clinical.condition || clinical.calendarDayCondition || clinical.unresolved) return false;
  // A measured weekday target with its own selected position still
  // requires a matching administration. Its time is not a dose modifier.
  if (target.dose && target.when?.length && !target.quantifier && target.offset === undefined &&
      target.offsetMin === undefined && target.offsetMax === undefined &&
      withholding?.some(w => !w.adviceOnly && w.target.dose === target.dose &&
        w.target.when === target.when && w.frame.polarity === AdvicePolarity.Negate &&
        synsem.valence.instructionActions?.length === 1 && synsem.valence.instructionActions[0] === w.frame &&
        target.sourceActionRanges?.some(r => r.start === w.frame.span.start && r.end === w.frame.span.end))) return true;
  return selectedMedicationCalendarTarget(target, synsem);
}

/** An open alternative may still take its following consequent. Its
 * withholding antecedent must select a preceding recipient through the
 * utterance, even before that consequent closes. */
export function pendingConditionalTarget(
  synsem: HpsgSynsem, precedingRecipient = false
): HpsgClinicalAdjunctFeature | undefined {
  const value = synsem.cont.clinicalAdjunct;
  const predicate = synsem.valence.instructionCondition;
  return (!synsem.head.dose || synsem.head.dose.attachmentClass === "procedure") &&
    (!predicate || precedingRecipient && predicate.alternative) && !synsem.nonlocal?.scopeRequirements?.length &&
    value?.condition && value.conditionTarget && value.withholding?.frames.length ? value : undefined;
}


/** A private representation tag for strictly increasing, immutable native
 * evidence. Only mark arrays we have just constructed, never caller arrays.
 * No pair, count, admission, unification or order decision is retained. */
/** A full count certifies that every index contributes once. Write a new
 * array in Set iteration order, canonicalizing signed zero. Check strict
 * source order during the copy; disjoint inputs can still interleave. */
function materializeConsumedTokens(
  left: readonly number[], right: readonly number[], selected: readonly number[] | undefined,
  consumed: number | Set<number> | undefined
): number[] {
  if (typeof consumed === "object") return Array.from(consumed);
  if (consumed === undefined || consumed !== left.length + right.length + (selected?.length ?? 0))
    return Array.from(consumedTokenUnion(left, right, selected));

  const result = new Array<number>(consumed);
  let previous = -Infinity, cursor = 0, ordered = true;
  for (let side = 0; side < (selected ? 3 : 2); side++) {
    const source = side === 0 ? left : side === 1 ? right : selected!;
    for (const index of source) {
      if (!Number.isSafeInteger(index) || index < 0 || index <= previous) ordered = false;
      result[cursor++] = index === 0 ? 0 : index;
      previous = index;
    }
  }
  if (ordered && cursor === consumed) recordAscendingCoverage(result);
  return result;
}

type ConsumedTokenSource = readonly number[] | JoinedVector<number>;

function consumedTokenUnion(
  left: ConsumedTokenSource, right: ConsumedTokenSource, selected: readonly number[] | undefined
): Set<number> {
  const consumed = new Set<number>();
  for (const source of [left, right, selected]) {
    if (!source) continue;
    const cursor = new SourceCursor(source);
    for (let index = cursor.next(); index !== undefined; index = cursor.next()) consumed.add(index);
  }
  return consumed;
}

/** Count the actual selected evidence before admission without constructing
 * its retained membership set. Unordered source evidence keeps its original
 * left/right/selected Set order, including tokens outside daughter spans. */
function nativeConsumedTokenCount(
  left: ConsumedTokenSource, right: ConsumedTokenSource, selected: readonly number[] | undefined
): number | Set<number> {
  // The same ordered support certificate remains valid on a joined native
  // source. Uncertified source vectors are read in their exact original order.
  let leftOrdered = false, rightOrdered = false;
  let leftFirst: number | undefined, leftLast: number | undefined;
  let rightFirst: number | undefined, rightLast: number | undefined;
  if (left instanceof JoinedVector) {
    if (left instanceof JoinedCoverage) {
      leftOrdered = left.ascending; leftFirst = left.first; leftLast = left.last;
    }
  } else {
    leftOrdered = ascendingCoverage(left); leftFirst = left[0]; leftLast = left[left.length - 1];
  }
  if (right instanceof JoinedVector) {
    if (right instanceof JoinedCoverage) {
      rightOrdered = right.ascending; rightFirst = right.first; rightLast = right.last;
    }
  } else {
    rightOrdered = ascendingCoverage(right); rightFirst = right[0]; rightLast = right[right.length - 1];
  }
  if (leftOrdered && rightOrdered && !selected &&
      (!left.length || !right.length || leftLast! < rightFirst! || rightLast! < leftFirst!))
    return left.length + right.length;
  const leftCursor = new SourceCursor(left), rightCursor = new SourceCursor(right);
  const selectedCursor = selected && new SourceCursor(selected);
  let leftValue = leftCursor.next(), rightValue = rightCursor.next(), selectedValue = selectedCursor?.next();
  let count = 0, previous: number | undefined;
  while (leftValue !== undefined || rightValue !== undefined || selectedValue !== undefined) {
    const index = Math.min(leftValue ?? Infinity, rightValue ?? Infinity, selectedValue ?? Infinity);
    if (previous !== undefined && index < previous) return consumedTokenUnion(left, right, selected);
    if (index !== previous) count++;
    previous = index;
    if (leftValue === index) leftValue = leftCursor.next();
    if (rightValue === index) rightValue = rightCursor.next();
    if (selectedValue === index) selectedValue = selectedCursor?.next();
  }
  return count;
}

/** Whole-clause and open maximum daughters have their own construction owner. */
export function generalConstructionDaughter(source: HpsgConditionInput | NativeUnificationSource): boolean {
  const meaning = "synsem" in source ? source.synsem : nativeSourceMeaning(source);
  const markedRepeat = "synsem" in source &&
    markedRepeatIndication(source as HpsgSign) !== undefined;
  return (source.type !== "utterance-adjunct-phrase" || markedRepeat) &&
    ("producing" in meaning || !meaning.cont.utterance && !meaning.valence.maximumBound);
}

/** A coordination daughter can carry a leading comma into the list
 * that selects it. The same token also has a sequence reading; only
 * its coordination feature can join these overt prohibitions. */
function explicitWarningList(daughter: HpsgConditionInput): boolean {
  const { valence, head, cont } = daughter.synsem;
  const actions = valence.instructionActions, links = valence.instructionCoordinations;
  if (!actions?.length || (links?.length ?? 0) !== actions.length - 1 ||
      head.dose || head.method || valence.prn || valence.instructionCondition || cont.scopedAdministrations ||
      head.schedule && head.schedule.attachmentClass !== "procedure") return false;
  const closure = selectedDirectiveClosure(daughter);
  if (!closure.closed || closure.heads.length !== actions.length) return false;
  const occurrences = selectedActionOccurrences(actions);
  for (const directive of closure.heads) {
    if (!directive.explicit || directive.dependent || directive.complementRelation ||
        occurrences.current(directive.frame)?.polarity !== AdvicePolarity.Negate) return false;
  }
  // A single closed directive is an operand before it participates in
  // a list. A comma does not by itself license a chain of implicit links.
  return !links?.length || links.some(edge => !edge.implicit);
}

/** Flow is a measured complement, not the selected administered Amount. */
export function unboundAdministrationFlow(dose: HpsgDoseFeature | undefined) {
  if (!dose || dose.value !== undefined || dose.range || dose.actionBinding) return;
  const quantity = dose.clinicalQuantity;
  if (quantity?.representation === "rate-quantity" && quantity.status === "resolved" &&
      !quantity.projectedDose && !quantity.dailyTotal && !quantity.administrationDuration) return quantity;
}

/** A flow rate and an administration duration are dependents of an Amount,
 * not scalar doses. A bare argument may carry its local separator until
 * the complementary Amount is actually selected. */
export function administrationMeasure(s: HpsgSynsem): boolean {
  if (s.head.method || s.head.route || s.valence.site || s.valence.prn ||
      s.valence.instructionActions?.length || s.cont.utterance || s.cont.condition || s.cont.guard) return false;
  const amount = s.head.dose, schedule = s.head.schedule;
  if (!amount) return schedule?.administrationDuration !== undefined &&
    schedule.attachmentClass !== "procedure" && !hasRecurringTiming(schedule);
  return !schedule && !!unboundAdministrationFlow(amount);
}

/** A single administration head with a separate dose and bare flow has
 * two complementary arguments. A second method or a timed flow is a
 * distinct head, not an argument supplied by the measured administration. */
export function complementaryAdministrationFlow(rate: HpsgSynsem, target: HpsgSynsem): boolean {
  const flow = unboundAdministrationFlow(rate.head.dose), amount = target.head.dose;
  if (!flow || !amount || rate.head.schedule ||
      rate.valence.site || rate.valence.prn || rate.cont.condition || rate.cont.guard ||
      !amount.unit || amount.defaulted || amount.attachmentClass === "procedure" ||
      amount.value === undefined && !amount.range || amount.clinicalQuantity &&
        (!amount.clinicalQuantity.dividedDoseCount || amount.clinicalQuantity.representation !== "dose")) return false;
  // The total nominal is already an Amount before its division is
  // selected. The governing Method can still be outside both daughters.
  if (target.head.method && !target.head.method.durationValence ||
      rate.head.method && (!rate.head.method.durationValence || target.head.method) ||
      target.head.route || rate.head.route || !rate.head.method && rate.valence.instructionActions?.length ||
      !target.head.method && target.valence.instructionActions?.length) return false;
  return flow.numerator.dimension === "volume" &&
    (amount.unit === "mL" || amount.unit === "L");
}

/** Exact authored separator on the original measured complement. Both
 * scalar transfer and finalization use its selected edge, not a second
 * punctuation or rate recognizer. */
export function localAdministrationMeasureDelimiter(marked: HpsgConditionInput, trailing: boolean): TextRange | undefined {
  const s = marked.synsem, links = s.cont.instructionRelationMarkers;
  if (links?.length !== 1 || !links[0].implicit || links[0].kind !== AdviceRelation.Then ||
      !administrationMeasure(s)) return;
  const edge = conditionInputToken(marked.tokens, trailing ? marked.tokens.length - 1 : 0)!, delimiter = links[0].sourceRange;
  if (edge.sourceStart !== delimiter.start || edge.sourceEnd !== delimiter.end ||
      edge.original !== "," && edge.original !== ";") return;
  const boundary = s.cont.coordinationMarker;
  if (boundary && (!boundary.implicit || boundary.coordination !== "conjunction" ||
      boundary.sourceRange?.start !== delimiter.start || boundary.sourceRange.end !== delimiter.end)) return;
  return delimiter;
}

function localMeasureArgument<T extends HpsgConditionInput>(marked: T, owner: HpsgConditionInput, before: boolean): T {
  if (!localAdministrationMeasureDelimiter(marked, before)) return marked;
  const s = marked.synsem, target = owner.synsem, amount = target.head.dose;
  const onset = !before && !s.head.dose && !amount && target.valence.relativeInterval &&
    target.head.schedule?.relativeAdministrationInterval && !target.head.method;
  if (target.cont.utterance || (s.head.dose ? !complementaryAdministrationFlow(s, target)
      : !onset && (!amount || amount.defaulted || amount.attachmentClass === "procedure" ||
        amount.value === undefined && !amount.range || !target.head.method?.durationValence))) return marked;
  return { ...marked, synsem: { ...s, cont: { ...s.cont,
    coordinationMarker: undefined, instructionRelationMarkers: undefined } } };
}

/** A selected implicit boundary is either an utterance separator or
 * the final edge of a closed guard. Only a free marker can look left. */
export const enum BoundaryRole {
  Open = 0, Administration = 1, Schedule = 2, Recurring = 4,
  Command = 8, WarningList = 16,
  Timing = Administration | Schedule | Recurring,
  Commands = Command | WarningList
}

export function implicitBoundaryRoles(marker: HpsgConditionInput, before: boolean): BoundaryRole {
  const links = marker.synsem.cont.instructionRelationMarkers;
  if (!links?.length) return BoundaryRole.Open;
  const carried = marker.type !== "connector-sign";
  if (carried && !before) return BoundaryRole.Open;
  for (const link of links) {
    if (link.kind !== AdviceRelation.Then || !link.implicit) continue;
    const coordination = marker.synsem.cont.coordinationMarker;
    if (!carried) {
      // Only a preceding implicit conjunction can introduce a list
      // of closed, explicit warnings through ordinary coordination.
      const commands = before && coordination?.implicit && coordination.coordination === "conjunction"
        ? BoundaryRole.Command : BoundaryRole.Commands;
      return commands | (coordination ? BoundaryRole.Administration : BoundaryRole.Timing);
    }
    const edge = conditionInputToken(marker.tokens, marker.tokens.length - 1);
    if (!edge || link.sourceRange.start !== edge.sourceStart || link.sourceRange.end !== edge.sourceEnd ||
        coordination?.sourceRange?.start === link.sourceRange.start &&
        coordination.sourceRange.end === link.sourceRange.end) continue;
    const owner = marker.synsem, adjunct = owner.cont.clinicalAdjunct;
    if (owner.head.dose && (owner.cont.scopeClosed ||
        adjunct?.excludedWeekdays?.length || adjunct?.excludedDates?.length)) return BoundaryRole.Recurring;
  }
  return BoundaryRole.Open;
}

/** The administration and its own schedule cannot be taken as ordinary
 * modifiers of a sequence boundary. A nested procedure retains its Time. */
export function independentTiming(synsem: HpsgSynsem): BoundaryRole {
  if (synsem.head.dose && synsem.head.dose.attachmentClass !== "procedure" ||
      synsem.head.method?.headClass === "administration") return BoundaryRole.Administration;
  if (!synsem.head.schedule ||
      synsem.valence.instructionActions?.some(action => nestedProcedureTiming(synsem, action)) ||
      synsem.cont.eventSelections && synsem.cont.eventSelections.length > 1 && selectedProcedureActivities(synsem)) return BoundaryRole.Open;
  return !synsem.head.method && !synsem.head.dose && !synsem.valence.instructionActions?.length &&
    hasRecurringTiming(synsem.head.schedule) ? BoundaryRole.Recurring : BoundaryRole.Schedule;
}

function implicitBoundaryBlocksDaughter(marker: HpsgConditionInput, daughter: HpsgConditionInput, context: HpsgUnificationContext): boolean {
  const edge = implicitBoundaryRoles(marker, marker.span.end === daughter.span.start);
  if (!edge) return false;
  const synsem = daughter.synsem;
  const token = marker.tokens.length === 1 ? conditionInputToken(marker.tokens, 0) : undefined;
  if (token && (token.original === "," || token.original === ";") && administrationMeasure(synsem)) return false;
  const link = marker.synsem.cont.coordinationMarker;
  const peer = marker.span.end === daughter.span.start && link && selectedSignedActionContinuations(context)?.measuredPeers.get(link);
  const binding = synsem.head.dose?.actionBinding;
  const qualified = peer && binding && selectedActionOrigin(binding.administration ?? binding.frame) === peer &&
    peer.args.indexOf(binding.argument) >= 0 && (!binding.preparation || !binding.administration);
  if (edge & independentTiming(synsem) & (qualified ? ~BoundaryRole.Administration : -1)) return true;
  return !!(edge & BoundaryRole.Commands && edge & commandRole(daughter, daughter.span.end === marker.span.start));
}

/** A command takes an utterance boundary unless it is a closed
 * warning list on the right or a completed effect on the left. */
const nativeCommandRows = new WeakMap<object, number>();
export function commandRole(daughter: HpsgConditionInput | NativeUnificationSource, before: boolean): BoundaryRole {
  if ("producing" in daughter) {
    if (daughter.nativeSign) return commandRole(daughter.nativeSign, before);
    if ("conditionInput" in daughter) return commandRole(daughter.conditionInput, before);
    const meaning = nativeSourceMeaning(daughter);
    if ("valence" in meaning)
      throw new TypeError("A semantic command source requires its original condition input");
    // The same independentCommand predicate on this certified source:
    // all Actions are positive and local, with no withholding target or
    // Schedule. Only its existing withhold-administration branch can fire.
    // Zero is a continuing row; false would incorrectly absorb later heads.
    const actions = "procedure" in meaning ? meaning.procedure.actions : meaning.actions;
    const command = foldPhaseRow(actions, nativeCommandRows, (prior = 0, action) =>
      prior || Number(action.predicate.semanticClass === "withhold-administration"),
      (left: number, right: number) => left || right);
    return command ? BoundaryRole.Command : BoundaryRole.Open;
  }
  if (!independentCommand(daughter, before)) return BoundaryRole.Open;
  return !before && explicitWarningList(daughter) ? BoundaryRole.WarningList : BoundaryRole.Command;
}

/** A local Object with a pending calendar argument still needs its weekday
 * before the hold can become an independent command. The schedule relation
 * and the grammar must agree on that boundary. */
export function selectsHoldCalendar(sign: HpsgConditionInput): boolean {
  const { instructionActions: actions, instructionWithholding: holds } = sign.synsem.valence;
  if (actions?.length !== 1 || holds?.length !== 1) return false;
  const action = actions[0], hold = holds[0], target = hold.target, amount = target.dose;
  const measuredAmount = amount && amount.value !== undefined && amount.unit && !amount.range &&
    !amount.comparator && !amount.defaulted;
  const measured = measuredAmount && Object.keys(target).length === 1;
  const end = conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd;
  const [object, local, following] = action.args;
  // Both Time arguments are supplied by the same closed calendar daughter.
  // The selector has its own measured argument; a translated negative or
  // avoidance reading uses the same ports as an implicit withholding head.
  const point = target.timeOfDay?.length === 1 ? target.timeOfDay[0] : undefined;
  const limit = target.clockLimit;
  const selectedClock = point ?? (limit && !limit.quantity ? limit.time : undefined);
  const clockRelation = point ? AdviceRelation.On : limit?.relation === "before" ? AdviceRelation.Before : AdviceRelation.After;
  const window = target.clockWindow && hold.clockWindowRange?.end === end ? hold.clockWindowRange : undefined;
  if (measuredAmount && (selectedClock !== undefined || window) && Object.keys(target).length === 2 &&
      (sign.type === "head-complement-phrase" || sign.type === "instruction-sign") &&
      action.args.length >= 3 && !hold.adviceOnly && !action.modality &&
      (!hold.requiresNegation || action.polarity === AdvicePolarity.Negate) &&
      (action.force === AdviceForce.Sequence && !action.polarity || action.force === AdviceForce.Warning &&
        (!action.polarity || action.polarity === AdvicePolarity.Negate)) &&
      selectedActionOrigin(hold.frame) === selectedActionOrigin(action)) {
    let measuredObject: AdviceArgument | undefined;
    let clock: AdviceArgument | undefined;
    let dayStart = Infinity, dayEnd = -1, days = 0, valid = true;
    for (const argument of action.args) {
      if (!argument.span) { valid = false; break; }
      // A complete Window is already covered. Its measured Amount and
      // Time belong to this instruction, leaving only the weekday(s) open.
      if (window && argument.span.end <= end) {
        if (argument.role === AdviceArgumentRole.Amount && argument.quantity === amount &&
            argument.span.end <= window.start) measuredObject = argument;
        else if (argument.role === AdviceArgumentRole.Time && argument.span.start === window.start &&
            argument.span.end === window.end) clock = argument;
        else { valid = false; break; }
      } else if (!measuredObject && argument.span.end === end && (!action.polarity && argument.role === AdviceArgumentRole.Object ||
          argument.role === AdviceArgumentRole.Amount && argument.quantity?.value === amount.value &&
          argument.quantity?.unit === amount.unit)) measuredObject = argument;
      else if (!clock && end <= argument.span.start && isClockTimeArgument(argument) &&
          argument.relation === clockRelation && argument.normalized === selectedClock && !argument.quantity) clock = argument;
      else if (end <= argument.span.start && isWeekdayTimeArgument(argument) &&
          (argument.relation === AdviceRelation.On || argument.relation === AdviceRelation.In) &&
          !argument.quantity && !argument.coding) {
        if (argument.span.start < dayStart) dayStart = argument.span.start;
        if (argument.span.end > dayEnd) dayEnd = argument.span.end;
        days++;
      } else { valid = false; break; }
    }
    if (valid && measuredObject && clock && days > 0 && Math.max(clock.span!.end, dayEnd) === action.span.end &&
        (clock.span!.end <= dayStart || dayEnd <= clock.span!.start)) return true;
  }
  // A named or unit-only reference is not a measured Amount. Its
  // already covered anatomical argument may still leave exactly one
  // authored Calendar slot on this withholding Action.
  const localSite = action.args.length === 3 && local?.role === AdviceArgumentRole.Site &&
    local.span?.end === end && !!local.coding?.code && local.coding.system === target.site?.coding?.system &&
    local.coding.code === target.site?.coding?.code;
  const reference = localSite && amount?.value === undefined && !!amount?.unit && !amount.range &&
    !amount.comparator && !amount.defaulted;
  // A complete medication Object may itself own a registered Site
  // modifier. Its selected anatomical reference need not be a separate
  // locative argument or invent an Amount before admitting its Time.
  const directSite = object?.role === AdviceArgumentRole.Site && !!object.coding?.code &&
    object.coding.system === target.site?.coding?.system && object.coding.code === target.site?.coding?.code;
  const nominalSite = !amount && !!target.site?.coding?.code && Object.keys(target).length === 1 &&
    action.args.length === 2 && (object.role === AdviceArgumentRole.Object || directSite) && object.span?.end === end;
  const dottedMeasured = !!measured && object?.role === AdviceArgumentRole.Object &&
    object.span !== undefined && selectedUnitPeriod(sign, amount!.unit, object.span.end, end);
  if (sign.type !== "head-complement-phrase" && !((reference || nominalSite || dottedMeasured) && sign.type === "instruction-sign") ||
      hold.adviceOnly || hold.requiresNegation || target.hasUnconsumedSource ||
      !(amount ? measured || reference : nominalSite || target.quantifier === "both" || target.when?.length || target.timeOfDay?.length === 1) ||
      (action.force !== AdviceForce.Sequence && !(measured && action.force === AdviceForce.Warning && action.predicate.semanticClass === "avoidance")) || action.polarity || action.modality ||
      selectedActionOrigin(hold.frame) !== selectedActionOrigin(action) ||
      action.args.length !== (localSite ? 3 : 2)) return false;
  const calendar = localSite ? action.args[2] : local;
  return (object.role === AdviceArgumentRole.Object || nominalSite && directSite) && (localSite
    ? object.span !== undefined && object.span.end <= local.span!.start
    : object.span?.end === end || dottedMeasured) &&
    calendar.role === AdviceArgumentRole.Time &&
    (calendar.relation === AdviceRelation.On || calendar.relation === AdviceRelation.In && isWeekdayTimeArgument(calendar)) &&
    !!calendar.span && end <= calendar.span.start && calendar.span.end === action.span.end;
}

/** A preposed weekday can already fill the withholding Action's Time
 * before its leading sentence marker joins. The marked Action still
 * needs the administration whose daypart it selects. */
export function frontedHoldWeekday(s: HpsgSynsem): boolean {
  const target = s.cont.clinicalAdjunct?.conditionTarget, actions = s.valence.instructionActions;
  if (!target?.excludedWeekdays?.length || !target.when?.length || target.dose || target.members ||
      actions?.length !== 1 || s.head.dose || s.head.method || s.head.schedule) return false;
  const action = actions[0], [object, day] = action.args;
  return action.predicate.semanticClass === "withhold-administration" && action.args.length === 2 &&
    object.role === AdviceArgumentRole.Object && object.span?.end === action.span.end &&
    s.valence.temporal?.constraints?.[0]?.sourceRange.start === action.span.start &&
    !!day.span && day.span.end <= object.span.start &&
    selectedActionWeekdayTime(action, s.valence.temporal?.constraints, selectedActionOccurrences(actions)) === day;
}

function independentCommand(daughter: HpsgConditionInput, before: boolean): boolean {
  const synsem = daughter.synsem;
  const actions = synsem.valence.instructionActions;
  if (actions) for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const withholding = action.predicate.semanticClass === "withhold-administration";
    if (!withholding && action.polarity !== AdvicePolarity.Negate) continue;
    // A signed administration and an explicit hold can both select a
    // following Calendar. The leading marker does not close that port.
    if (!before && !synsem.head.schedule) {
      const end = conditionInputToken(daughter.tokens, daughter.tokens.length - 1)!.sourceEnd;
      if (withholding && action.span.end === end && frontedHoldWeekday(synsem)) continue;
      if (action.span.end > end) {
        if (selectsHoldCalendar(daughter)) continue;
        if (!withholding) return true;
        const time = action.args.find(arg => isClockTimeArgument(arg) && arg.span &&
          end <= arg.span.start && arg.span.end === action.span.end);
        if (time && synsem.valence.instructionWithholding?.some(member =>
            !member.adviceOnly && !member.requiresNegation && member.target.dose &&
            !member.target.hasUnconsumedSource && member.target.timeOfDay?.length === 1 &&
            member.target.timeOfDay[0] === time.normalized &&
            selectedActionOrigin(member.frame) === selectedActionOrigin(action))) continue;
      }
    }
    if (withholding) return true;
    // A negated effect describes an outcome, not a prohibition whose
    // recipient could be supplied by the next clause. Its explicit head and
    // effect Object must already close together before the delimiter.
    if (action.predicate.semanticClass !== "effect" || action.force !== AdviceForce.Warning ||
        !before || !action.args.some(arg =>
          arg.role === AdviceArgumentRole.Object && !arg.relation && arg.span)) return true;
    const closure = selectedDirectiveClosure(daughter);
    if (!closure.closed || !closure.heads.some(head => head.explicit && !head.dependent &&
        !head.complementRelation && !head.unresolvedCoordinationTail &&
        selectedActionOccurrences(actions).current(head.frame) === action)) return true;
  }
  return false;
}

/** If every directive argument is local, any subset whose heads
 * the daughter actually selects is also closed. Only a possible crossing
 * needs token-by-token proof of which heads are present. */
function allDirectiveArgumentsLocal(sign: HpsgConditionInput,
  directives: NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>
): boolean {
  const start = conditionInputToken(sign.tokens, 0)?.sourceStart;
  const end = conditionInputToken(sign.tokens, sign.tokens.length - 1)?.sourceEnd;
  for (let i = 0; i < directives.length; i++) {
    if (pendingPreparationSchedule(sign, directives[i])) return false;
    const args = directives[i].frame.args;
    for (let j = 0; j < args.length; j++) {
      const span = args[j].span;
      if (span && !(start !== undefined && end !== undefined && start <= span.start && span.end <= end)) return false;
    }
  }
  return true;
}

/** A separately measured administration leaves the selected
 * cadence inside the original preparation frame.
 * Only the very recurrence that fills the gap between selected arguments
 * is local. External schedules and bounds stay with their own daughters. */
export function localPreparationSchedule(
  value: HpsgSynsem, sourceText: HpsgUnificationContext["sourceText"], independent = false
): HpsgSynsem {
  const binding = value.head.dose?.actionBinding;
  const actions = value.valence.instructionActions;
  if (!sourceText || !binding?.preparation || binding.administration ||
      value.head.dose?.attachmentClass !== "procedure" || value.head.method ||
      !actions?.length || value.cont.condition || value.cont.guard ||
      value.valence.prn || value.cont.clinicalAdjunct) return value;
  const owner = actions[0], schedule = value.head.schedule, bounds = value.valence.temporal?.durations;
  // A following prohibition cannot receive this product or its schedule.
  if (!schedule || actions.some(action => action !== owner && action.polarity !== AdvicePolarity.Negate) ||
      selectedActionOrigin(binding.frame) !== selectedActionOrigin(owner) ||
      owner.args.indexOf(binding.argument) < 0) return value;
  const duration = bounds?.length === 1 && bounds[0].kind === "duration" && !bounds[0].selectedScope &&
    schedule.duration && schedule.durationUnit && !independent ? bounds[0] : undefined;
  // A frequency on an unconsumed preparation remains local even when
  // restricted to a choice of days. Only the two selected operands and
  // their own link can contribute this second Time complement.
  const choice = preparationDayChoice(value);
  let cadence = value;
  if (choice) {
    const ranges = schedule.sourceRanges;
    if (duration || ranges?.length !== choice.days.length + 1 ||
        !choice.days.every(day => ranges.some(range =>
          day.sourceRange.start <= range.start && day.sourceRange.end === range.end))) return value;
    const cadenceRanges = ranges.filter(range => range.end <= owner.span.end);
    cadence = { ...value, head: { ...value.head, schedule: { ...schedule, attachmentClass: undefined,
      dayOfWeek: undefined, sourceRanges: cadenceRanges } },
      valence: { ...value.valence, temporal: { ...value.valence.temporal, constraints: undefined } } };
  }
  const recurrence = procedureRecurrence(cadence, duration?.sourceRange);
  if (!recurrence || !internalPreparationCadence(owner, recurrence)) return value;
  const time = selectedCadenceTimeArgument(cadence, recurrence, owner.args, sourceText(recurrence.start, recurrence.end));
  const args = owner.args.slice();
  args.splice(args.findIndex(arg => arg.span && recurrence.end <= arg.span.start), 0, time);
  let frame = owner;
  if (duration) {
    const range = duration.sourceRange;
    if (range.start < owner.span.end || actions.length > 1) return value;
    args.push(procedureDuration(schedule, range, sourceText(range.start, range.end), duration.relation));
    const span = { start: owner.span.start, end: range.end };
    frame = { ...owner, span, sourceText: sourceText(span.start, span.end) };
  }
  if (choice) {
    const span = { start: choice.days[0].sourceRange.start,
      end: choice.days[choice.days.length - 1].sourceRange.end };
    const groups: [string[], string[]] = [[], []];
    for (let i = 0; i < choice.days.length; i++)
      for (const day of choice.days[i].value.dayOfWeek!) groups[i < choice.split ? 0 : 1].push(day);
    const labels = composeLocalizedRecords([weekdayListLabels(groups[0]),
      { en: "or", ...ACTION_COORDINATION_CONNECTOR_I18N.or }, weekdayListLabels(groups[1])],
      (words, locale) => joinLocalizedTokens(locale, words));
    const day: AdviceArgument = { role: AdviceArgumentRole.Time, span,
      text: sourceText(span.start, span.end), authoredPhrase: true, normalized: labels?.en, i18n: labels };
    const source = { start: owner.span.start, end: span.end };
    args.push(day);
    frame = { ...owner, span: source, sourceText: sourceText(source.start, source.end) };
    value = dischargeCoordinationMarker(value);
  }
  const selected = selectActionArgument(preserveSelectedActionOrigin(owner, { ...frame, args }), time);
  return publishSelectedActionOccurrences({ ...value,
    head: { ...value.head, schedule: independent ? undefined : { ...schedule, attachmentClass: "procedure" } },
    valence: independent ? { ...value.valence, temporal: undefined } : value.valence }, undefined,
    [selected, ...actions.slice(1)]);
}

function checkDirectiveClosureConflict(left: HpsgConditionInput, right: HpsgConditionInput): 0 | 1 | 2 {
  const leftDirectives = left.synsem.valence.instructionDirectives;
  const rightDirectives = right.synsem.valence.instructionDirectives;
  if (!leftDirectives?.length || !rightDirectives?.length) return 0;
  if (allDirectiveArgumentsLocal(left, leftDirectives) &&
      allDirectiveArgumentsLocal(right, rightDirectives)) return 0;
  const leftActualHeads = selectedDirectiveClosure(left);
  if (!leftActualHeads.heads.length) return 0;
  const rightActualHeads = selectedDirectiveClosure(right);
  if (leftActualHeads.closed && rightActualHeads.closed) return 0;
  const lh = leftActualHeads.heads, rh = rightActualHeads.heads;
  if (!rh.length) return 0;
  // Every cross-pair has the same origin iff both nonempty sets
  // have just one shared origin. The preparation exception reads
  // the selected daughters and is independent of the mismatching pair.
  const origin = selectedActionOrigin(lh[0].frame);
  let i = 0;
  while (i < rh.length && selectedActionOrigin(rh[i].frame) === origin) i++;
  if (i === rh.length) {
    let j = 1;
    while (j < lh.length && selectedActionOrigin(lh[j].frame) === origin) j++;
    if (j === lh.length) return 0;
  }
  const binding = left.synsem.head.dose?.actionBinding;
  const use = right.synsem.head.method;
  if (!leftActualHeads.closed || !binding?.preparation || binding.administration ||
      !use?.sourceRange || use.headClass === "procedure" &&
      !right.synsem.cont.eventSelections?.some(event => event.owner &&
        event.owner.predicate.semanticClass === "ingest" && selectedActionOwnsMethod(event.owner, use) &&
        selectedIngestionTime(event)) &&
      !right.synsem.valence.instructionActions?.some(action =>
        directIngestionObject(right.type, conditionInputToken(right.tokens, right.tokens.length - 1)!.sourceEnd, right.synsem.head.schedule, action) && selectedActionOwnsMethod(action, use))) return 1;
  return 2;
}

function prnConditionalBlockedBySentenceBoundary(prnSign: HpsgConditionInput, targetSign: HpsgConditionInput): boolean {
  const prn = prnSign.synsem.valence.prn;
  if (!prn?.conditional || !prn.sourceRange) return false;
  const source = prn.sourceRange;
  const actions = targetSign.synsem.valence.instructionActions;
  if (!actions?.length) return false;
  let end = -1;
  for (let i = 0; i < actions.length; i++) {
    const spanEnd = actions[i].span.end;
    if (spanEnd <= source.start && spanEnd > end) end = spanEnd;
  }
  if (end < 0) return false;
  return sentenceBoundaryBetween(targetSign, end, source.start) || sentenceBoundaryBetween(prnSign, end, source.start);
}

function sentenceBoundaryBetween(sign: Pick<HpsgConditionInput, "tokens">, start: number, end: number): boolean {
  const cursor = new SourceCursor(sign.tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    if (start <= token.sourceStart && token.sourceEnd <= end && /^[;.!?]$/u.test(token.original)) return true;
  }
  return false;
}

function hasUnownedNestedActionEvent(events: HpsgSynsem["cont"]["eventSelections"]): boolean {
  if (!events?.length) return false;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.owner) continue;
    const ds = ev.daughters;
    for (let j = 0; j < ds.length; j++) if (ds[j].nominal.action) return true;
  }
  return false;
}

function hasUnownedMaterialEvent(events: HpsgSynsem["cont"]["eventSelections"]): boolean {
  if (!events?.length) return false;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.owner || !ev.arguments?.length) continue;
    const args = ev.arguments;
    for (let j = 0; j < args.length; j++) {
      if (args[j].role === AdviceArgumentRole.Material || args[j].role === AdviceArgumentRole.Substance) return true;
    }
  }
  return false;
}

function hasUnownedMaterialBeforeSequence(source: HpsgSynsem): boolean {
  return Boolean(source.cont.eventSelections?.some(event => !event.owner && event.arguments?.some(argument =>
    argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance) &&
    source.cont.instructionRelationMarkers?.some(marker => marker.kind === AdviceRelation.Then &&
      event.source.end <= marker.sourceRange.start &&
      !(source.cont.coordinationMarker?.sourceRange?.start === marker.sourceRange.start &&
        source.cont.coordinationMarker.sourceRange?.end === marker.sourceRange.end))));
}

/** A procedure may contain multiple independently selected Activity
 * arguments. Each schedule range must be the source of the corresponding
 * instruction Event on a retained Action, with no residual medication Time. */
export function selectedProcedureActivities(source: HpsgSynsem): boolean {
  const schedule = source.head.schedule, events = source.cont.eventSelections;
  const actions = source.valence.instructionActions, ranges = schedule?.sourceRanges;
  if (!actions?.length || schedule?.attachmentClass !== "procedure" || !ranges?.length ||
      events?.length !== ranges.length || schedule.activityTiming?.length !== events.length) return false;
  for (const key in schedule) if (key !== "attachmentClass" && key !== "activityTiming" &&
      key !== "sourceRanges" && schedule[key as keyof HpsgScheduleFeature] !== undefined) return false;
  for (let i = 0; i < events.length; i++) {
    const event = events[i], action = event.owner, timing = event.timing?.schedule.activityTiming;
    if (!action || actions.indexOf(action) < 0 || event.representation !== "instruction" ||
        event.source !== ranges[i] || event.source.start < action.span.start || event.source.end > action.span.end ||
        event.arguments?.length !== 1 || action.args.indexOf(event.arguments[0]) < 0 ||
        timing?.length !== 1 || !equalStructuredValues(timing[0], schedule.activityTiming[i])) return false;
  }
  return true;
}

/** The sole timing of a procedure must be anchored to its selected
 * argument and source. It cannot license a separate course. */
export function nestedProcedureTiming(nested: HpsgSynsem, action: AdviceFrame): boolean {
  const schedule = nested.head.schedule, events = nested.cont.eventSelections;
  if (!schedule) return true;
  if (schedule.attachmentClass !== "procedure" || !schedule.activityTiming?.length ||
      schedule.sourceRanges?.length !== 1 || events?.length !== 1) return false;
  const event = events[0], range = schedule.sourceRanges[0];
  if (event.owner !== action || !event.timing || event.arguments?.length !== 1 ||
      action.args.indexOf(event.arguments[0]) < 0 || event.source.start !== range.start ||
      event.source.end !== range.end || range.start < action.span.start || range.end > action.span.end) return false;
  for (const key of Object.keys(schedule))
    if (key !== "attachmentClass" && key !== "sourceRanges" && key !== "activityTiming") return false;
  return equalStructuredValues(schedule.activityTiming, event.timing.schedule?.activityTiming);
}

/** An adjacent completed procedure is a local governor for an overt
 * procedural Activity. A split that joins both while leaving the Activity
 * as an unattached administration row has failed to discharge its valence.
 * Leading Activities, timed triggers, bare nominals and gapped text are open. */
export function detachedProcedureActivity(
  left: Pick<HpsgConditionInput, "span" | "tokens">,
  right: Pick<HpsgConditionInput, "span" | "tokens">,
  head: ReturnType<typeof nativeSourceMeaning>, dependent: ReturnType<typeof nativeSourceMeaning>,
  context: HpsgUnificationContext
): boolean {
  head = nativeSourceMeaning(head);
  dependent = nativeSourceMeaning(dependent);
  // Retained Action Events are owned instruction rows, so none can satisfy
  // the original free Activity predicate. Other native meanings remain exact.
  if (!("valence" in dependent)) return false;
  const semanticHead = "valence" in head ? head : undefined;
  const actions = "valence" in head ? head.valence.instructionActions :
    "procedure" in head ? head.procedure.actions : head.actions;
  const headFields = "procedure" in head ? head.procedure.head : head.head;
  const method = "procedure" in head ? head.procedure.method?.fields : head.head.method;
  if (left.span.end !== right.span.start || !actions?.length ||
      !dependent.cont.eventSelections?.length || semanticHead?.valence.opaqueInstruction ||
      dependent.valence.opaqueInstruction) return false;
  const end = conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd;
  const start = conditionInputToken(right.tokens, 0)?.sourceStart;
  for (const event of dependent.cont.eventSelections) {
    if (event.owner || event.inheritedAdministration || event.source.start !== start ||
        event.representation !== "instruction" || event.instruction?.attachment !== "administration" ||
        event.daughters.length !== 1 || event.arguments?.length !== 1) continue;
    const arg = event.arguments[0], daughter = event.daughters[0];
    if (!arg.span || arg.role !== AdviceArgumentRole.Activity || daughter.quantity ||
        arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After) continue;
    if (event.timing) {
      // This arm requires an explicit Then relation. Sparse Procedure sources
      // retain only Before/After; independent coordinate sources have no
      // instructionRelations. Fixed semantic daughters retain the full test.
      if (!semanticHead) continue;
      // Keep potential administrations and observable callback paths
      // open. A preparation amount alone cannot license a medication time.
      const dose = semanticHead.head.dose, binding = dose?.actionBinding;
      const schedule = dependent.head.schedule;
      if (semanticHead.head.method?.headClass === "administration" ||
          dose && (!binding?.preparation || binding.administration) ||
          schedule?.attachmentClass !== "procedure" || schedule.activityTiming?.length !== 1 ||
          schedule.sourceRanges?.length !== 1 || schedule.sourceRanges[0] !== event.source ||
          event.source.end !== conditionInputToken(right.tokens, right.tokens.length - 1)!.sourceEnd ||
          event.administration || event.initialActivity || event.condition || daughter.recurring ||
          !daughter.nominal.temporalActivity || dependent.valence.instructionActions?.length ||
          !canPlanNativeUnification(context)) continue;
      // The same overt sequence target already owns the argument at
      // this boundary. A prior join cannot turn its following procedural
      // Activity into a free administration. Keep shared scopes open.
      for (const link of semanticHead.cont.instructionRelations ?? []) {
        const owner = link.to.action;
        if (link.implicit || link.kind !== AdviceRelation.Then || !owner || owner.span.end !== end ||
            owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
            semanticHead.valence.instructionActions!.indexOf(owner) < 0 ||
            selectedActionAttachment(owner, dose, semanticHead.head.method)!== "procedure") continue;
        for (const prior of semanticHead.cont.eventSelections ?? []) {
          if (prior.owner === owner && prior.source.end === end && prior.arguments?.length &&
              prior.arguments.every(a => owner.args.indexOf(a) >= 0)) return true;
        }
      }
      continue;
    }
    const nested = daughter.nominal.actionSynsem;
    const body = nested?.valence.instructionActions;
    if (!nested || nested.head.dose || body?.length !== 1 || !nestedProcedureTiming(nested, body[0]) ||
        body[0].span.start !== arg.span.start || body[0].span.end !== arg.span.end ||
        selectedActionAttachment(body[0], undefined, nested.head.method)!== "procedure") continue;
    const selectedTail = (action: AdviceFrame) => action.span.end === end && action.force === AdviceForce.Sequence &&
      action.polarity !== AdvicePolarity.Negate && !action.modality &&
      selectedActionAttachment(action, headFields?.dose, method) === "procedure" &&
      action.args.some(a => a.span?.end === end &&
        (a.role === AdviceArgumentRole.Site || a.role === AdviceArgumentRole.Substance ||
         a.role === AdviceArgumentRole.Object || a.role === AdviceArgumentRole.Activity));
    if ("valence" in head) {
      for (const action of head.valence.instructionActions!) if (selectedTail(action)) return true;
    } else {
      // Original admission proves positive, ordered nonoverlapping Action
      // spans inside this source. Only the real last Action can end here.
      const last = "procedure" in head ? head.procedure.lastAction : head.lastAction;
      if (selectedTail(last)) return true;
    }
  }
  return false;
}

/** An independently guarded measured administration after a prohibition
 * is a new dose. A procedure sequence cannot erase that selected Amount
 * and leave only the prohibition's schedule on the mother. */
function lostGuardedAdministration(synsem: HpsgSynsem): boolean {
  if (synsem.head.dose?.actionBinding) return false;
  const guards = synsem.valence.instructionConditionAntecedents;
  if (guards?.length !== 2 || synsem.valence.instructionActions?.length !== 2) return false;
  const first = guards[0], second = guards[1];
  if (!first.clinicalGuard || !second.clinicalGuard || first.clinicalCondition?.kind !== "measurement" ||
      second.clinicalCondition?.kind !== "measurement" || first.frames.length !== 1 || second.frames.length !== 1 ||
      first.sourceEnd > first.targetStart || first.targetEnd > second.sourceStart ||
      second.sourceEnd > second.targetStart || first.alternative || second.alternative) return false;
  const warning = first.frames[0], dose = second.frames[0];
  return warning.force === AdviceForce.Warning && warning.polarity === AdvicePolarity.Negate &&
    warning.predicate.semanticClass === "administration" && dose.predicate.semanticClass === "administration" &&
    dose.force === AdviceForce.Sequence && !dose.polarity && !dose.modality &&
    dose.span.start === second.targetStart && dose.span.end <= second.targetEnd &&
    dose.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity?.unit && arg.span &&
      arg.span.start >= dose.span.start && arg.span.end <= dose.span.end);
}

function hasUnownedProcedureSequenceEvent(eventRight: HpsgSynsem): boolean {
  const events = eventRight.cont.eventSelections;
  const markers = eventRight.cont.instructionRelationMarkers;
  if (!events?.length || !markers?.length) return false;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.owner) continue;
    const args = ev.arguments ?? ev.timing?.arguments;
    if (!args?.length) continue;
    let hasRole = false;
    for (let j = 0; j < args.length; j++) {
      const role = args[j].role;
      if (role === AdviceArgumentRole.Material || role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Activity) {
        hasRole = true;
        break;
      }
    }
    if (!hasRole) continue;
    for (let m = 0; m < markers.length; m++) {
      if (markers[m].kind === AdviceRelation.Then && ev.source.end <= markers[m].sourceRange.start) return true;
    }
  }
  return false;
}

/** A complete Site-only procedure and an actual selected administration are
 * distinct conjuncts. Their native relation closes the same local marker;
 * an omitted head requires no synthetic administration Action or Method. */
function completeSelectedProcedureCoordination(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
  relationView?: PreparedRelationView
): HpsgSynsem {
  const marker = synsem.cont.coordinationMarker, boundary = marker?.sourceRange;
  if (!boundary || marker!.coordination !== "conjunction") return synsem;
  // A complete affirmative Action with its selected Event can close
  // an overt conjunction with an otherwise unresolved instruction.
  if (!marker!.implicit && right.type === "instruction-sign" && left.synsem.cont.coordinationMarker &&
      left.synsem.valence.instructionActions?.length === 1 && right.synsem.valence.instructions?.length === 1) {
    const action = left.synsem.valence.instructionActions[0], row = right.synsem.valence.instructions[0];
    const span = row.evidence?.[0]?.spans?.[0];
    if (!row.coding && !row.frames?.length && !action.modality && !action.polarity &&
        span && span.start === conditionInputToken(right.tokens, 0)?.sourceStart && boundary.end <= span.start &&
        span.end === conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd &&
        action.span.end <= boundary.start &&
        left.synsem.cont.eventSelections?.some(event => event.owner === action && event.source.end === action.span.end))
      return dischargeCoordinationMarker(synsem);
  }
  // A complete signed list and an independent follow-up are separate
  // operands. Neither requires an implicit medication recipient.
  if (left.prohibitedAlternative && !marker!.implicit &&
      conditionInputToken(left.tokens, left.tokens.length - 1)!.sourceEnd <= boundary.start &&
      right.synsem.valence.instructionActions?.length === 1) {
    const followUp = right.synsem.valence.instructionActions[0];
    const directive = intrinsicActionDirective(followUp);
    if (directive && !directive.dependent && !directive.activityForm && !directive.complementRelation &&
        boundary.end <= followUp.span.start && (isFollowUpAction(followUp) ||
          timedAdministrationAfterActivity(intrinsicActionDirective(left.prohibitedAlternative), directive, right.synsem)))
      return { ...synsem, cont: { ...synsem.cont, coordinationMarker: undefined } };
  }
  // The local calendar can close on selection of the antecedent.
  // Its new occurrence and both endpoints are then on the mother.
  const local = right.synsem.valence.temporal?.independentCadence && left.synsem.head.dose &&
    timedRepeatWithProcedure(synsem);
  if (Boolean(left.synsem.head.dose) === Boolean(right.synsem.head.dose) &&
      !(left.synsem.head.dose && synsem.head.dose === left.synsem.head.dose &&
        right.synsem.head.dose?.actionBinding && (local ||
          isDirectElapsedRepeat(right.synsem.head.dose.actionBinding.frame) ||
          modalRepeatCadence(right.synsem.head.dose.actionBinding.frame) ||
          measuredModalRepeat(right.synsem.head.dose.actionBinding.frame)))) return synsem;
  const administration = left.synsem.head.dose ? left : right;
  const procedure = administration === left ? right : left;
  const a = administration.synsem, b = procedure.synsem, dose = a.head.dose!;
  const ranges = a.valence.temporal?.doseRanges;
  // The same timed reference that licenses the implicit Then
  // discharges its comma, including before a coordinated procedure.
  const scopes = b.cont.scopedAdministrations, actions = b.valence.instructionActions;
  const first = actions?.[0];
  // A local PRN Manner and its own Time can select that same
  // antecedent without introducing a separate condition scope.
  // An explicit conjunction can also introduce a disjunction whose
  // predicate selects the timed Repeat alone, leaving its peer independent.
  const coordinated = local || (scopes?.length
    ? !marker!.implicit && first && scopes.length === 1 && predicateSelectsRepeat(first, scopes[0].condition) &&
      timedRepeatWithProcedure(b)
    : (!marker!.implicit || first && nominalRepeat(first)) && timedRepeatWithProcedure(b, true));
  // A complete predicate can license the same measured dependency
  // without an interval. Use its actual selected action, also when
  // the right side coordinates a distinct procedure with the Repeat.
  const guardedNominal = first && scopes?.length === 1 && predicateSelectsRepeat(first, scopes[0].condition) &&
    first.args.length === 1 && (first.args[0].role === AdviceArgumentRole.Amount && first.args[0].quantity?.unit ||
      repeatMedicationReference(first.args[0]) || nominalRepeat(first)) && first;
  // A window with no appointed time and an occurrence restriction
  // on an elapsed point still require the preceding administration,
  // even if the author omitted its verb.
  const restriction = first && unmeasuredRepeat(first) &&
    (first.args.length === 1 && !b.valence.temporal?.independentCadence &&
       !first.args[0].normalized && isLocalRepeatEvent(first.args[0]) ||
     first.args.length === 2 && isCadenceArgument(first.args[0]) && isElapsedRepeatReference(first.args[1])) && first;
  const timed = coordinated || scopes?.length === 1 && guardedRepeatTime(scopes[0]) ||
    first && (selectedPrnRepeatTime(first) || selectedPrnRepeatMaterial(first) || timedNominalRepeat(first)) && first ||
    restriction;
  const frame = timed || guardedNominal || (actions?.length === 1 ? first : undefined);
  const site = frame?.args.length === 1 ? frame.args[0] : undefined;
  const binding = dose.actionBinding, owner = binding && (binding.administration ?? binding.frame);
  const anonymous = !binding && !a.head.method && !a.valence.instructionActions?.length &&
    !a.valence.instructionDirectives?.length;
  const headed = owner && a.head.method && selectedActionOwnsMethod(owner, a.head.method) &&
    owner.polarity !== AdvicePolarity.Negate && !owner.modality &&
    a.valence.instructionActions?.some(current => selectedActionOrigin(current) === selectedActionOrigin(owner));
  // An omitted head still supplies the selected administration endpoint.
  // Its implicit Then can bind a measured Repeat, an ingestion Method
  // or a finite Pause. Only the ingestion can give the Dose a Method.
  const current = (timed || guardedNominal || synsem.valence.instructionActions?.length === 1)
    ? synsem.valence.instructionActions?.[0] : undefined;
  const repeat = frame && current && frame.predicate.semanticClass === "repeat" &&
    a.head.schedule?.when?.[0] === EventTiming.Immediate &&
    selectedActionOrigin(current) === selectedActionOrigin(frame) &&
    (timed || !marker!.implicit && modalRepeatCadence(frame) ||
     guardedNominal ||
     frame.args.length === 1 && isElapsedRepeatReference(frame.args[0]) ||
     frame.args.length === 2 && isElapsedRepeatReference(frame.args[1]) &&
    (current.args[0]?.role === AdviceArgumentRole.Amount && !!current.args[0].quantity ||
      current.args[0] && repeatObject(current.args[0]) && current.args[0] === frame.args[0] &&
      current.args[0].span && current.args[1]?.span && current.args[0].span.end <= current.args[1].span.start));
  // A comma can introduce a separate modal warning after an
  // immediate dose. Its selected action supplies the second conjunct
  // without asserting another administration or ordering the advice.
  if (anonymous && marker!.implicit && administration === left && frame?.modality &&
      !dose.defaulted && dose.attachmentClass !== "procedure" && ranges?.length === 1 &&
      a.head.schedule?.when?.[0] === EventTiming.Immediate && synsem.head.dose === dose &&
      ranges[0].end <= boundary.start && boundary.end <= frame.span.start) {
    // A medication reference or an unresolved measured Object is a
    // complete modal complement even without a separate time daughter.
    const licensed = frame.predicate.semanticClass === "repeat"
      ? repeat || frame === current && (modalRepeatCadence(frame) || measuredModalRepeat(frame) ||
        frame.args.length === 1 && (repeatMedicationReference(frame.args[0]) ||
          intrinsicActionDirective(frame)?.possibleRepeatAmount))
      : frame === current && (frame.force === AdviceForce.Warning || frame.force === AdviceForce.Instruction) &&
        !b.head.dose && !b.head.schedule && !b.valence.prn && !b.cont.guard && !b.cont.condition &&
        !b.cont.clinicalAdjunct && !b.cont.scopedAdministrations?.length &&
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Amount) &&
        selectedActionAttachment(frame, dose, synsem.head.method) === "procedure";
    if (licensed)
      return { ...synsem, cont: { ...synsem.cont, coordinationMarker: undefined } };
  }
  // An explicit conjunction can join the same dose and a dependent
  // Repeat. Its indication can be a Manner or a selected predicate.
  // A local coordination closes after the second operand. A single
  // action closes after its own arguments and any postfix guard.
  // A dose-licensing Repeat can acquire its local scope only when
  // its antecedent is selected. Follow the selected occurrence even
  // when the lexical daughter still carries an independent PRN.
  const selected = synsem.cont.scopedAdministrations;
  let guard = scopes?.length === 1 ? scopes[0].condition : undefined;
  if (!guard && frame && selected?.length === 1 && postposedRepeatIndication(b, frame)) {
    const local = guardedRepeatTime(selected[0]);
    if (local && selectedActionOrigin(local) === selectedActionOrigin(frame)) guard = selected[0].condition;
  }
  if (anonymous && !marker!.implicit && administration === left && repeat && frame &&
      (coordinated || actions?.length === 1 && (elapsedRepeatHead(frame) || selectedPrnRepeatTime(frame) ||
        timedNominalRepeat(frame) ||
        guard?.frames.length === 1 && selectedActionOrigin(guard.frames[0]) === selectedActionOrigin(frame) &&
        guard.targetStart === frame.span.start && guard.targetStart < guard.sourceStart &&
        (guard.relation === AdviceRelation.If || guard.relation === AdviceRelation.When))) && !dose.defaulted &&
      dose.attachmentClass !== "procedure" && ranges?.length === 1 && synsem.head.dose === dose &&
      frame.polarity !== AdvicePolarity.Negate && ranges[0].end <= boundary.start &&
      boundary.end <= frame.span.start &&
      (coordinated ? actions![1].span.end : Math.max(frame.span.end, guard?.sourceEnd ?? 0)) ===
        conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd)
    return { ...synsem, cont: { ...synsem.cont, coordinationMarker: undefined } };
  const pause = b.cont.clinicalAdjunct?.treatmentPause;
  if (anonymous && marker!.implicit && administration === left &&
      !dose.defaulted && dose.attachmentClass !== "procedure" && ranges?.length === 1 &&
      synsem.head.dose === dose && frame?.force === AdviceForce.Sequence &&
      frame.polarity !== AdvicePolarity.Negate && !frame.modality &&
      ranges[0].end <= boundary.start && boundary.end <= frame.span.start &&
      (repeat || current === frame && !b.cont.guard && !b.cont.scopedAdministrations?.length && !b.valence.prn &&
      (pause && synsem.cont.clinicalAdjunct?.treatmentPause === pause &&
        !synsem.head.method && !b.head.schedule && !b.cont.condition &&
        frame.span.start === pause.range.start && frame.span.end === pause.range.end ||
       !b.cont.clinicalAdjunct && synsem.head.method?.headClass === "administration" &&
        frame.predicate.semanticClass === "ingest" && selectedActionOwnsMethod(frame, synsem.head.method) &&
        frame.args.length && frame.args.every(arg =>
          arg.role === AdviceArgumentRole.Manner && (arg.conceptId || arg.coding?.code))))) {
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let index = 0; index < count; index++) {
      const relation = relationView ? relationView.relationAtSlot(index) : synsem.cont.instructionRelations![index];
      if (relation?.implicit && relation.kind === AdviceRelation.Then &&
          relation.sourceRange.start === boundary.start && relation.sourceRange.end === boundary.end &&
          relation.from.administration && relation.from.sourceRange.start === ranges[0].start &&
          relation.from.sourceRange.end === ranges[0].end && (relation.to.action === frame ||
            repeat && relation.to.action && selectedActionOrigin(relation.to.action) === selectedActionOrigin(frame)))
        return { ...synsem, cont: { ...synsem.cont, coordinationMarker: undefined } };
    }
  }
  if (dose.defaulted || dose.attachmentClass === "procedure" || !anonymous && !headed ||
      ranges?.length !== 1 || !frame || frame.polarity === AdvicePolarity.Negate || frame.modality ||
      frame.force !== AdviceForce.Sequence || frame.predicate.semanticClass !== "cleanse" ||
      site?.role !== AdviceArgumentRole.Site || !site.span || !(site.coding?.code || site.conceptId) ||
      b.head.method && !b.head.method.procedureHead ||
      b.head.schedule || b.valence.temporal || b.valence.prn || b.cont.guard || b.cont.condition ||
      b.cont.clinicalAdjunct || b.cont.scopedAdministrations?.length ||
      b.valence.instructionDirectives?.some(directive =>
        selectedActionOrigin(directive.frame) !== selectedActionOrigin(frame)) ||
      synsem.head.dose !== dose ||
      selectedActionAttachment(frame, synsem.head.dose, synsem.head.method) !== "procedure") return synsem;
  const amount = ranges[0], before = procedure.span.end <= administration.span.start;
  if (before
    ? frame.span.end > boundary.start || boundary.end > amount.start
    : amount.end > boundary.start || boundary.end > frame.span.start) return synsem;
  // The complete selected Action owns every procedural token except this
  // same connector. Unknown trailing operands cannot acquire this closure.
  if (!procedure.tokens.length || conditionInputCoverage(procedure).length !== procedure.span.end - procedure.span.start ||
      conditionTokenSome(procedure.tokens, token => !(frame.span.start <= token.sourceStart && token.sourceEnd <= frame.span.end ||
        boundary.start <= token.sourceStart && token.sourceEnd <= boundary.end)) ||
      !synsem.valence.instructionActions?.some(current =>
        selectedActionOrigin(current) === selectedActionOrigin(frame) &&
        frame.args.every(argument => current.args.indexOf(argument) >= 0))) return synsem;
  if (marker!.implicit) {
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    let closed = false;
    for (let index = 0; index < count; index++) {
      const relation = relationView ? relationView.relationAtSlot(index) : synsem.cont.instructionRelations![index];
      if (!relation || relation.kind !== AdviceRelation.Then || !relation.implicit ||
          relation.sourceRange.start !== boundary.start || relation.sourceRange.end !== boundary.end) continue;
      const procedural = before ? relation.from : relation.to;
      const measured = before ? relation.to : relation.from;
      if (procedural.action && selectedActionOrigin(procedural.action) === selectedActionOrigin(frame) &&
          (anonymous ? measured.administration && measured.sourceRange.start === amount.start &&
            measured.sourceRange.end === amount.end
            : measured.action && selectedActionOrigin(measured.action) === selectedActionOrigin(owner!))) {
        closed = true;
        break;
      }
    }
    if (!closed) return synsem;
  }
  return { ...synsem, cont: { ...synsem.cont, coordinationMarker: undefined } };
}

function blockedByPreposedGuardBoundary(left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem): boolean {
  const antecedents = synsem.valence.instructionConditionAntecedents ?? [];
  const administrationBinding = synsem.head.dose?.actionBinding;
  const administration = administrationBinding?.administration ?? administrationBinding?.frame;
  if (administration && synsem.head.method &&
      selectedActionOwnsMethod(administration, synsem.head.method) &&
      conditionTargetIsAdministration(synsem, [administration])) {
    // A consequent reference to this administration retains the existing
    // sentence-boundary requirement; a comma alone does not make a new dose.
    for (const antecedent of antecedents) {
      // A registered onset immediately after the measured head cannot
      // open a separate untyped instruction by taking the following THEN.
      // An independent fronted warning keeps its own preceding boundary.
      const predicate = antecedent.predicate;
      if (antecedent.symptomOnset && antecedent.consequentMarker && !antecedent.alternative &&
          predicate && !("operator" in predicate) && !predicate.aspect && !predicate.measurement &&
          !hasAdviceArgumentFacts(predicate) && antecedent.sourceEnd <= antecedent.targetStart &&
          administration.span.end === conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd &&
          antecedent.sourceStart === conditionInputToken(right.tokens, 0)?.sourceStart) return true;
      if (!antecedent.clinicalGuard || !antecedent.consequentMarker ||
          antecedent.sourceEnd > antecedent.targetStart || administration.span.end > antecedent.sourceStart ||
          !antecedent.frames.some(frame => frame.args.some(argument =>
            argument.quantity && isFirstAdministrationReference(argument) && argument.span &&
            antecedent.targetStart <= argument.span.start && argument.span.end <= antecedent.targetEnd))) continue;
      const separates = (token: HpsgSign["tokens"][number]) =>
        administration.span.end <= token.sourceStart && token.sourceEnd <= antecedent.sourceStart &&
        /^[;.!?]$/u.test(token.original);
      if (!conditionTokenSome(left.tokens, separates) && !conditionTokenSome(right.tokens, separates)) return true;
    }
  }
  const actions = synsem.valence.instructionActions;
  if (!actions?.length) return false;
  let occurrences: ReturnType<typeof selectedActionOccurrences> | undefined;
  for (const antecedent of antecedents) {
    // On a timed Repeat, a closed need immediately before Then
    // qualifies the Repeat. Its own following course may intervene.
    // A new sentence or another action can introduce a fresh condition.
    if (antecedent.consequentMarker && !antecedent.alternative && antecedent.sourceEnd <= antecedent.targetStart &&
        antecedent.frames.length === 1 && (antecedent.needCourseCandidate ||
          antecedent.predicate && "conceptId" in antecedent.predicate && antecedent.predicate.conceptId === "needed")) {
      occurrences ??= selectedActionOccurrences(actions);
      const index = occurrences.get(antecedent.frames[0]);
      if (index !== undefined && index > 0) {
        const action = actions[index - 1];
        const recipient = actions[index], marker = antecedent.consequentMarker;
        // A positive measured successor can have its own local guard.
        // Its Then cannot also take a preceding prohibition's indication.
        const prohibition = marker.kind === AdviceRelation.Then && !marker.implicit &&
          marker.sourceRange.end <= recipient.span.start && recipient.polarity !== AdvicePolarity.Negate &&
          recipient.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity) &&
          prohibitedCadenceBefore(action, synsem, synsem, antecedent.sourceStart);
        const repeat = procedureOperand(synsem, recipient) && repeatCadenceNominal(action) &&
          (timedNominalRepeat(action) || action.args.some(isIndicatedRepeatEvent) ||
            synsem.valence.temporal?.recurrenceRanges?.some(range =>
              action.span.end <= range.start && range.end <= antecedent.sourceStart));
        if ((repeat || prohibition) && action.span.end <= antecedent.sourceStart &&
            !sentenceBoundaryBetween(left, action.span.end, antecedent.sourceStart) &&
            !sentenceBoundaryBetween(right, action.span.end, antecedent.sourceStart)) return true;
      }
    }
    // An adjacent UNLESS is the preceding Action's exception unless a native
    // boundary separates it. IF can instead introduce its own following
    // consequent, including an independent clinical instruction without punctuation.
    if (!antecedent.clinicalGuard || antecedent.relation !== AdviceRelation.Unless ||
        antecedent.alternative || antecedent.sourceEnd > antecedent.targetStart || !antecedent.frames.length) continue;
    occurrences ??= selectedActionOccurrences(actions);
    const recipients = antecedent.frames.map(frame => occurrences!.current(frame));
    if (recipients.some(frame => !frame)) continue;
    for (const action of actions) {
      if (action.span.end > antecedent.sourceStart || recipients.indexOf(action) >= 0) continue;
      // A fronted predicate and its selected recipient form one constituent.
      // An earlier Action can be independent of it only across an actual
      // boundary BEFORE that predicate. The predicate's following comma
      // cannot instead detach it from this adjacent preceding Action.
      const between = (range: TextRange | undefined) => Boolean(range &&
        action.span.end <= range.start && range.end <= antecedent.sourceStart);
      let separated = false;
      for (const daughter of [left, right]) {
        if (conditionTokenSome(daughter.tokens, token => action.span.end <= token.sourceStart &&
            token.sourceEnd <= antecedent.sourceStart && /^[,;.!?:]$/u.test(token.original)) ||
            between(daughter.synsem.cont.coordinationMarker?.sourceRange) ||
            daughter.synsem.valence.instructionCoordinations?.some(edge => between(edge.sourceRange)) ||
            daughter.synsem.cont.instructionRelationMarkers?.some(edge =>
              edge.kind === AdviceRelation.Then && between(edge.sourceRange)) ||
            daughter.synsem.cont.instructionRelations?.some(edge =>
              edge.kind === AdviceRelation.Then && between(edge.sourceRange))) {
          separated = true;
          break;
        }
      }
      if (!separated) return true;
    }
  }
  return false;
}

function blockedByOpenScopedAdministration(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem, operation: string | undefined
): boolean {
  const coordination = operation === "coordinate-actions"
    ? left.synsem.cont.coordinationMarker ?? right.synsem.cont.coordinationMarker : undefined;
  const tokens = joinedTokens(left.tokens, right.tokens);
  for (const scope of synsem.cont.scopedAdministrations!) {
    const condition = scope.condition;
    if (scope.head.dose || condition.sourceEnd > condition.targetStart) continue;
    // A preposed predicate selects the complete coordinated alternative.
    // A counted situation also governs its contiguous program of bare
    // instructions. Only the actual zero-width conjunction licenses this
    // continuation; a new predicate keeps its own recipient.
    const alternative = coordination?.coordination === "disjunction" && !coordination.implicit
      ? coordination.sourceRange : undefined;
    const atom = condition.predicate;
    const counted = !coordination && condition.relation === AdviceRelation.If &&
      atom && "role" in atom && atom.role === AdviceArgumentRole.Condition && atom.quantity;
    if ((alternative || counted) && synsem.valence.instructionActions?.length &&
        relationHasGrammarFeature(condition.relation, "conditionalTail")) {
      const edge = synsem.valence.instructionCoordinations?.find(value => alternative
        ? value.sourceRange === alternative && value.coordination === "disjunction" && !value.implicit
        : value.coordination === "conjunction" && value.implicit &&
          value.sourceRange.start === conditionInputToken(right.tokens, 0)?.sourceStart && value.sourceRange.end === value.sourceRange.start);
      if (edge) {
        const occurrences = selectedActionOccurrences(synsem.valence.instructionActions);
        const from = occurrences.current(edge.left), to = occurrences.current(edge.right);
        if (from && to && from !== to &&
            (alternative || (from.force === AdviceForce.Sequence && to.force === AdviceForce.Sequence &&
              !from.polarity && !to.polarity && !from.modality && !to.modality)) &&
            condition.frames.some(frame => occurrences.current(frame) === from) &&
            !condition.frames.some(frame => occurrences.current(frame) === to) &&
            !guardedPrnConjunct(right.synsem, edge.sourceRange, to) &&
            !right.synsem.cont.scopedAdministrations?.some(other =>
              other.condition.frames.some(frame => occurrences.current(frame) === to)) &&
            !conditionTokenSome(tokens, token => from.span.end <= token.sourceStart && token.sourceEnd <= to.span.start &&
              /^[;.!?]$/u.test(token.original))) return true;
        continue;
      }
    }
    if (condition.relation !== AdviceRelation.If && condition.relation !== AdviceRelation.Unless) continue;
    const owns = (frame: AdviceFrame) => condition.frames.some(selected =>
      selectedActionOrigin(selected) === selectedActionOrigin(frame));
    const marker = coordination?.sourceRange;
    if (marker && left.synsem.valence.instructionActions?.some(from =>
        owns(from) && from.span.end <= marker.start)) {
      for (const to of right.synsem.valence.instructionActions ?? []) {
        if (owns(to) || to.span.start < marker.end || guardedPrnConjunct(right.synsem, marker, to) ||
            right.synsem.cont.scopedAdministrations?.some(other =>
            marker.end <= other.condition.sourceStart && other.condition.sourceEnd <= to.span.start) ||
            conditionTokenSome(tokens, token => condition.sourceEnd <= token.sourceStart && token.sourceEnd <= to.span.start &&
              /^[;.!?]$/u.test(token.original))) continue;
        if (completeConditionTokenRange(right.tokens, to.span)) return true;
      }
    }
    for (const relation of synsem.cont.instructionRelations ?? []) {
      const from = relation.from.action, to = relation.to.action;
      if (relation.implicit || relation.kind !== AdviceRelation.Then || !from || !to ||
          !owns(from) || owns(to) || conditionTokenSome(tokens, token =>
            condition.sourceEnd <= token.sourceStart && token.sourceEnd <= to.span.start &&
            /^[;.!?]$/u.test(token.original))) continue;
      if (completeConditionTokenRange(tokens, to.span)) return true;
    }
  }
  return false;
}

function unresolvedSourceTokenIndices(left: HpsgConditionInput, right: HpsgConditionInput, range: TextRange): number[] {
  const result: number[] = [];
  for (const source of [left.tokens, right.tokens]) {
    const cursor = new SourceCursor(source);
    for (let token = cursor.next(); token !== undefined; token = cursor.next())
      if (range.start <= token.sourceStart && token.sourceEnd <= range.end) result.push(token.index);
  }
  return result;
}

export type SelectedConstruction = NonNullable<ReturnType<typeof selectHpsgConstruction>>;
type PreparedRelationView = NonNullable<ReturnType<typeof prepareInstructionRelationView>>;

function measuredCourseEnd(s: HpsgSynsem): number | undefined {
  const dose = s.head.dose;
  if (dose && !dose.actionBinding?.preparation)
    return (dose.actionBinding?.argument.span ?? s.valence.temporal?.doseRanges?.[0])?.end;
}

function indicatedAdministrationStart(s: HpsgSynsem): number | undefined {
  if (s.valence.prn?.enabled && s.head.method?.headClass === "administration")
    return s.head.method.sourceRange?.start;
}

function overtSequenceBetween(s: HpsgSynsem, start: number, end: number): boolean {
  for (const edge of s.cont.instructionRelationMarkers ?? [])
    if (!edge.implicit && edge.kind === AdviceRelation.Then &&
        start <= edge.sourceRange.start && edge.sourceRange.end <= end) return true;
  return false;
}

/** On ordered spans, factor the selected Amount–Then–PRN Method
 * constraint at the split. Preselection can consume an implicit
 * delimiter only. Imported or shared positions outside the split
 * still use the exact two-sided constraint with the original signs. */
export function measuredIndicationRelation(tokens: HpsgSign["tokens"]): HpsgDaughterRelation {
  function project(sign: HpsgSign | NativeUnificationSource, left: boolean) {
    const meaning = nativeSourceMeaning(sign);
    // The retained independent Action operation has no Dose, Method or PRN.
    // Every semantic source contributes its actual fields to this equation.
    if (!("valence" in meaning)) return;
    if (left) {
      if (sign.type === "prn-sign" || sign.type === "medication-guard-phrase") return;
      const amount = measuredCourseEnd(meaning), last = tokens[sign.span.end - 1];
      if (amount !== undefined && last && amount <= last.sourceEnd)
        return overtSequenceBetween(meaning, amount, last.sourceEnd) ? 1 : 0;
    } else {
      const method = indicatedAdministrationStart(meaning), first = tokens[sign.span.start];
      if (method !== undefined && first && first.sourceStart <= method)
        return overtSequenceBetween(meaning, first.sourceStart, method) ? 1 : 0;
    }
  }
  return {
    left: sign => project(sign, true),
    right: sign => project(sign, false),
    sourceTerm: (source, left) => project(source as NativeUnificationSource, left),
    keys(term, _, emit) { if (term === 0) emit(0); },
    admits: (left, right) => left === 0 && right === 0
  };
}

export interface PreselectedInstructionConditionDaughters<
  L extends HpsgConditionInput = HpsgConditionInput,
  R extends HpsgConditionInput = HpsgConditionInput
> {
  left: L;
  right: R;
  leftCondition?: HpsgConditionFeature;
  rightCondition?: HpsgConditionFeature;
  requiresPreparationUse: boolean;
}

/** A clause-initial predicate and a fronted Event can share a single
 * delimited consequent when they constitute the whole utterance.
 * A postfix guard on an earlier instruction keeps its recipient. A
 * further predicate or alternative requires its own scope construction. */
function frontedEventConsequent<T extends HpsgConditionInput>(
  left: HpsgConditionInput, right: T, context: HpsgUnificationContext
): T | undefined {
  const predicate = left.synsem.valence.instructionCondition;
  const { head, valence, cont } = right.synsem;
  const marker = cont.coordinationMarker, range = marker?.sourceRange;
  const tokens = context.sourceTokens;
  if (!predicate || predicate.alternative || !predicate.prnReading && !predicate.clinicalGuard ||
      !tokens || predicate.sourceStart !== tokens[0]?.sourceStart ||
      !range || !marker?.implicit || marker.coordination !== "conjunction" ||
      valence.prn || cont.guard || cont.condition || valence.instructionConditionAntecedents?.length ||
      head.method?.headClass !== "administration" || !head.method.sourceRange ||
      head.dose?.clinicalQuantity?.representation !== "rate-quantity" ||
      head.dose.clinicalQuantity.status !== "resolved" || valence.instructionActions?.length !== 1 ||
      valence.temporal?.eventAnchors?.length !== 1 || head.schedule?.when?.length !== 1) return undefined;
  // Sentence punctuation does not introduce a second argument.
  for (let index = right.span.end; index < tokens.length; index++) {
    if (tokens[index].kind !== LexKind.Separator || !/^[.!?]$/u.test(tokens[index].original)) return undefined;
  }
  const action = valence.instructionActions[0], event = valence.temporal.eventAnchors[0];
  if (predicate.sourceEnd > event.sourceRange.start || event.sourceRange.end > range.start ||
      range.end > head.method.sourceRange.start || !selectedActionOwnsMethod(action, head.method) ||
      action.polarity === AdvicePolarity.Negate || action.modality || event.selectedScope === "procedure" ||
      event.event !== head.schedule.when[0] ||
      event.owner && selectedActionOrigin(event.owner) !== selectedActionOrigin(action)) return undefined;
  const delimiter = cont.instructionRelationMarkers?.length === 1 && cont.instructionRelationMarkers[0];
  if (!delimiter || !delimiter.implicit || delimiter.kind !== AdviceRelation.Then ||
      delimiter.sourceRange.start !== range.start || delimiter.sourceRange.end !== range.end) return undefined;
  const consumed = new Set<number>(), coverage = new SourceCursor(conditionInputCoverage(right));
  for (let index = coverage.next(); index !== undefined; index = coverage.next()) consumed.add(index);
  const source = new SourceCursor(right.tokens);
  let delimiterSelected = false;
  for (let token = source.next(); token !== undefined; token = source.next()) {
    if (token.kind === LexKind.Separator && token.original === "," &&
        token.sourceStart === range.start && token.sourceEnd === range.end && consumed.has(token.index)) {
      delimiterSelected = true;
      break;
    }
  }
  if (!delimiterSelected) return undefined;
  return { ...right, synsem: { ...right.synsem, cont: { ...cont, coordinationMarker: undefined,
    instructionRelationMarkers: undefined } } };
}

/** The lexical material row carries its own leading delimiter until the
 * measured head actually takes the wording. At that attachment the marker
 * is closed, not a pending Then of the whole medication. */
function closeQualifiedMaterialDelimiter<T extends HpsgConditionInput>(owner: HpsgConditionInput, marked: T): T {
  if (marked.type !== "head-marker-phrase") return marked;
  const s = marked.synsem, links = s.cont.instructionRelationMarkers, rows = s.valence.instructions;
  if (links?.length !== 1 || !links[0].implicit || links[0].kind !== AdviceRelation.Then || rows?.length !== 1)
    return marked;
  const range = authoredQualifiedMaterialSpan(rows[0]);
  if (!range || !completeConditionInput(marked)) return marked;
  const marker = links[0].sourceRange, edge = conditionInputToken(marked.tokens, 0);
  if (marker.start !== edge?.sourceStart || marker.end !== edge.sourceEnd ||
      range.start !== conditionInputToken(marked.tokens, 1)?.sourceStart ||
      range.end !== conditionInputToken(marked.tokens, marked.tokens.length - 1)?.sourceEnd)
    return marked;
  const coordinating = s.cont.coordinationMarker;
  if (coordinating && (!coordinating.implicit || coordinating.coordination !== "conjunction" ||
      coordinating.sourceRange?.start !== marker.start || coordinating.sourceRange.end !== marker.end)) return marked;
  const { head, valence, cont } = owner.synsem;
  const dose = head.dose, binding = dose?.actionBinding, method = head.method;
  if (!dose || dose.defaulted || dose.attachmentClass === "procedure" || !binding || binding.preparation ||
      !method || method.headClass !== "administration" || cont.utterance || !selectedDirectiveClosure(owner).closed)
    return marked;
  const action = selectedActionOccurrences(valence.instructionActions ?? []).current(binding.administration ?? binding.frame);
  if (!action || action.polarity || action.modality || !selectedActionOwnsMethod(action, method)) return marked;
  return { ...marked, synsem: { ...s, cont: { ...s.cont,
    coordinationMarker: undefined, instructionRelationMarkers: undefined } } };
}

export function preselectInstructionConditionDaughters<L extends HpsgConditionInput, R extends HpsgConditionInput>(
  left: L,
  right: R,
  context: HpsgUnificationContext
): PreselectedInstructionConditionDaughters<L, R> | undefined {
  if (right.synsem.head.dose && right.synsem.head.dose.attachmentClass !== "procedure" &&
      (pendingConditionalTarget(left.synsem) || pendingMedicationCalendarTarget(left, right) &&
        !calendarDisjunction(left, right)) ||
      left.synsem.head.dose && left.synsem.head.dose.attachmentClass !== "procedure" &&
      (pendingConditionalTarget(right.synsem, true) || pendingMedicationCalendarTarget(right))) return undefined;
  // An independent clause boundary selects an utterance daughter. It cannot be
  // discharged as an ordinary modifier of an administration or safety command.
  if (left.span.end === right.span.start) {
    // An implicit delimiter between an occurrence limit selected
    // by Repeat and its interval belongs to that pair. It cannot
    // also introduce a following instruction. Leave actual action
    // boundaries and independent sentence markers open.
    const marker = left.synsem.cont.coordinationMarker;
    if (marker?.implicit && marker.coordination === "conjunction" && marker.sourceRange &&
        !left.synsem.head.dose && !right.synsem.head.dose && !right.synsem.valence.instructionActions?.length &&
        right.synsem.valence.temporal?.independentCadence && right.synsem.head.schedule?.period) {
      const boundary = marker.sourceRange, { valence, cont } = left.synsem;
      const link = cont.instructionRelationMarkers?.length === 1 && cont.instructionRelationMarkers[0];
      const action = valence.instructionActions?.length === 1 && valence.instructionActions[0];
      if (link && link.implicit && link.kind === AdviceRelation.Then &&
          link.sourceRange.start === boundary.start && link.sourceRange.end === boundary.end &&
          boundary.end === conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd &&
          action && unmeasuredRepeat(action) && action.span.end <= boundary.start &&
          valence.temporal?.constraints?.some(c => c.owner === action && c.value.occurrenceCap &&
            c.sourceRange.end === action.span.end) &&
          right.synsem.valence.temporal.recurrenceRanges?.[0]?.start === conditionInputToken(right.tokens, 0)?.sourceStart)
        left = { ...left, synsem: { ...left.synsem, cont: { ...cont,
          coordinationMarker: undefined, instructionRelationMarkers: undefined } } };
    }
    // A dependent indication introduced by a comma belongs to the
    // adjacent positive measured head, not a second instruction.
    const qualifier = right.synsem.valence.instructionCondition;
    if (qualifier?.prnReading?.enabled && !qualifier.clinicalGuard && qualifier.predicate &&
        !qualifier.alternative && implicitCoordinationDelimiter(right)) {
      const marker = conditionInputToken(right.tokens, 0);
      const dose = left.synsem.head.dose;
      const amount = dose?.actionBinding;
      const boundary = right.synsem.cont.coordinationMarker!.sourceRange!;
      const owner = amount?.administration ?? amount?.frame;
      const ownsAmount = marker?.original === "," && dose && !dose.defaulted &&
        dose.attachmentClass !== "procedure" && left.synsem.head.method?.headClass === "administration" &&
        !left.synsem.cont.utterance && !left.synsem.valence.prn && !left.synsem.cont.condition &&
        !left.synsem.cont.clinicalAdjunct && !left.synsem.valence.instructionConditionAntecedents?.length &&
        !amount?.preparation && !!owner && !owner.polarity && !owner.modality &&
        selectedActionOwnsMethod(owner, left.synsem.head.method);
      const repeat = measuredRepeatBinding(left.synsem);
      if ((ownsAmount || repeat && indicatedScheduledRepeat(left.synsem, repeat.frame, boundary.start, context.options)) &&
          boundary.start === marker?.sourceStart && boundary.end <= qualifier.sourceStart)
        right = { ...right, synsem: { ...right.synsem, cont: { ...right.synsem.cont,
          coordinationMarker: undefined, instructionRelationMarkers: undefined } } };
    }
    // A complete temporal Event can use a comma to mark its measured
    // recipient. The same comma must not also advertise a later Then.
    const binding = right.synsem.head.dose?.actionBinding;
    if (binding && !binding.preparation && right.synsem.head.method?.headClass === "administration" &&
        marker?.implicit && marker.coordination === "conjunction" && marker.sourceRange) {
      const range = marker.sourceRange, edge = conditionInputToken(left.tokens, left.tokens.length - 1);
      const anchor = frontedEventAtComma(left.synsem, edge);
      const owner = selectedActionOrigin(binding.administration ?? binding.frame);
      if (anchor && edge?.sourceStart === range.start && edge.sourceEnd === range.end && range.end <= owner.span.start &&
          selectedActionOwnsMethod(owner, right.synsem.head.method) && frontedEventAcceptsOwner(anchor, owner) &&
          left.synsem.cont.instructionRelationMarkers?.some(m => m.implicit && m.kind === AdviceRelation.Then &&
            m.sourceRange.start === range.start && m.sourceRange.end === range.end)) {
        const cont = left.synsem.cont;
        left = { ...left, synsem: { ...left.synsem, cont: { ...cont, coordinationMarker: undefined,
          instructionRelationMarkers: removeClosedTemporalDelimiter(cont.instructionRelationMarkers, range) } } };
      }
    }
    if (right.synsem.head.dose) left = localMeasureArgument(left, right, true);
    if (left.synsem.head.dose || left.synsem.valence.relativeInterval) right = localMeasureArgument(right, left, false);
    if (left.synsem.head.dose) right = closeQualifiedMaterialDelimiter(left, right);
  }
  if (implicitBoundaryBlocksDaughter(left, right, context) || implicitBoundaryBlocksDaughter(right, left, context)) return undefined;
  // A fronted instruction and its trailing indication are on the
  // same side of the delimiter. Neither bracketing can make that PRN
  // a modifier of the next ordinary administration head.
  if (left.synsem.valence.patientInstruction && !left.synsem.head.method &&
      !left.synsem.head.dose && right.synsem.head.method?.headClass === "administration") {
    const indication = left.synsem.valence.prn ?? right.synsem.valence.prn;
    const start = right.synsem.head.method.sourceRange?.start;
    if (indication?.enabled && !indication.conditional && indication.sourceRange && start !== undefined) {
      const end = indication.sourceRange.end;
      for (const daughter of [left.synsem, right.synsem])
        if (daughter.cont.instructionRelationMarkers?.some(link =>
            link.implicit && link.kind === AdviceRelation.Then &&
            end <= link.sourceRange.start && link.sourceRange.end <= start)) return undefined;
    }
  }
  // A later PRN administration head after an actual Then cannot turn the
  // earlier measured course into a PRN procedure. Its utterance link selects
  // the omitted Amount while preserving the two authored administration phases.
  if (right.synsem.valence.prn && left.synsem.head.dose) {
    const end = measuredCourseEnd(left.synsem), start = indicatedAdministrationStart(right.synsem);
    if (end !== undefined && start !== undefined &&
        (overtSequenceBetween(left.synsem, end, start) || overtSequenceBetween(right.synsem, end, start))) return;
  }
  left = completeWithholdingTargets(left, right);
  right = completeWithholdingTargets(right, left);
  // Independent actual heads join only after each daughter owns its authored
  // complements. An open head still combines with its own nominal or Amount.
  // A complete prepared Amount may select its consuming head before that head's
  // Time closes; the existing preparation/use mother must prove that relation.
  const closureStatus = checkDirectiveClosureConflict(left, right);
  if (closureStatus === 1) return undefined;
  const requiresPreparationUse = closureStatus === 2;
  if (left.synsem.valence.prn?.conditional && prnConditionalBlockedBySentenceBoundary(left, right) ||
      right.synsem.valence.prn?.conditional && prnConditionalBlockedBySentenceBoundary(right, left)) return undefined;
  const consequent = left.synsem.valence.instructionCondition && right.synsem.cont.coordinationMarker
    ? frontedEventConsequent(left, right, context) : undefined;
  const fronted = consequent && selectedInstructionCondition(left, consequent, context.sourceText, context.sourceTokens, context.options);
  if (fronted && consequent) right = consequent;
  const leftCondition = fronted ?? selectedInstructionCondition(left, right, context.sourceText, context.sourceTokens, context.options) ??
    selectedActivityCondition(left, right, context.sourceText);
  const rightCondition = leftCondition ? undefined : selectedInstructionCondition(right, left, context.sourceText, context.sourceTokens, context.options) ??
    selectedActivityCondition(right, left, context.sourceText);
  if (!leftCondition && left.synsem.cont.eventSyntax?.kind === "phrase" &&
        left.synsem.cont.eventSyntax.selection.representation === "condition" ||
      !rightCondition && right.synsem.cont.eventSyntax?.kind === "phrase" &&
        right.synsem.cont.eventSyntax.selection.representation === "condition") return undefined;
  return { left, right, leftCondition, rightCondition, requiresPreparationUse };
}

export interface PreparedCombineDaughters {
  selectedLeft: HpsgSynsem;
  selectedRight: HpsgSynsem;
  hasOpaque: boolean;
  refined: boolean;
  qualifiedDaypartTokens: number[] | undefined;
  hasPreparation: boolean;
  hasRelationOverride: boolean;
  unresolvedSource: TextRange | undefined;
  readonly actionAdjunctTokens: NonNullable<ReturnType<typeof selectedActionAdjunctDaughters>>["consumedTokenIndices"] | undefined;
}

/** A postposed bilateral marker qualifies one selected Site across its
 * own explicit dose. Preserve the selected quantity and its provenance. */
function measuredSiteLaterality(
  prepared: PreparedCombineDaughters, context: HpsgUnificationContext
): PreparedCombineDaughters | undefined {
  const { selectedLeft: left, selectedRight: right } = prepared;
  const site = left.valence.site, marker = right.valence.site;
  const dose = left.head.dose, ranges = left.valence.temporal?.doseRanges;
  if (!marker?.range || !marker.lateralComplementRequired || !site?.coding?.code || !site.range ||
      site.spatialRelation || site.restrictions?.length || site.coordination || site.administrationTargetCount ||
      site.attachmentClass === "procedure" || site.lateralComplement || !site.lookupRequest ||
      !dose?.unit || dose.defaulted || dose.attachmentClass === "procedure" || dose.actionBinding?.preparation ||
      ranges?.length !== 1 || !context.sourceText) return;
  const amount = ranges[0];
  if (site.range.end > amount.start || amount.end > marker.range.start ||
      context.sourceText(site.range.end, amount.start).trim() ||
      context.sourceText(amount.end, marker.range.start).trim()) return;
  const pair = registeredBilateralBodySiteDefinition({ code: site.coding.code, system: site.coding.system });
  if (!pair?.coding || pair.administrationTargetCount !== 2) return;
  const text = context.sourceText(site.range.start, site.range.end) + marker.text;
  const target = resolveBodySiteLexemeMeaning(text, context.options?.siteCodeMap);
  if (!target?.coding || !sameCoding(target.coding, pair.coding) ||
      target.definition?.administrationTargetCount !== pair.administrationTargetCount) return;
  const selected: HpsgSiteFeature = {
    ...site, text: target.displayText, coding: target.coding, nominalWording: target.nominalWording, i18n: target.siteI18n ?? target.definition.i18n,
    administrationTargetCount: pair.administrationTargetCount,
    lookupRequest: { ...site.lookupRequest, text, normalized: text.toLowerCase(),
      canonical: target.resolutionCanonical ?? target.canonical }
  };
  return { ...prepared, refined: true,
    selectedLeft: { ...left, valence: { ...left.valence, site: selected } },
    selectedRight: { ...right, valence: { ...right.valence, site: undefined } } };
}

function timedMeasuredArgument(s: HpsgSynsem): boolean {
  const { method, dose, schedule } = s.head, binding = dose?.actionBinding;
  return !!(method?.headClass === "administration" && !method.procedureHead && !method.doseReference &&
    binding && !binding.administration && !binding.preparation && !dose?.defaulted && dose?.attachmentClass !== "procedure" &&
    !binding.frame.polarity && !binding.frame.modality && selectedActionOwnsMethod(binding.frame, method) &&
    binding.frame.args.indexOf(binding.argument) >= 0 &&
    (schedule?.when?.length || schedule?.timeOfDay?.length || schedule?.dayOfWeek?.length ||
      s.valence.temporal?.independentPhaseOrigin && schedule?.phaseStartReference === "treatment-day-start" &&
      schedule.treatmentStartOffsetDays !== undefined) &&
    s.valence.temporal?.doseRanges?.length === 1);
}

/** Two overt timed heads have distinct selected Amounts. Their
 * independent administration positions cannot become one procedure. */
export function parallelMeasuredMethods(a: HpsgSynsem, b: HpsgSynsem): boolean {
  return !!a.head.dose?.unit && a.head.dose.unit === b.head.dose?.unit &&
    a.head.method?.verb === b.head.method?.verb && a.head.route?.code === b.head.route?.code &&
    !a.valence.site && !b.valence.site && timedMeasuredArgument(a) && timedMeasuredArgument(b) &&
    a.head.dose.actionBinding!.frame.span.end <= b.head.dose.actionBinding!.frame.span.start;
}

/** Two schedule operands can be unified directly when none of the
 * preparation constructors has a head to select a daughter. A clock needs
 * an opposing Event to refine. Only a compatible pair can qualify a daypart, and
 * inferred cadence can yield to an explicit one. Preserve those cases. */
function independentScheduleDaughters(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const a = left.head.schedule, b = right.head.schedule;
  if (!a || !b || left.head.dose || right.head.dose || left.head.method || right.head.method ||
      a.timeOfDay?.length && b.when?.length || b.timeOfDay?.length && a.when?.length ||
      a.when?.length === 1 && b.when?.length === 1 &&
        (qualifiesDaypartEvent(a.when[0], b.when[0]) || qualifiesDaypartEvent(b.when[0], a.when[0]))) return false;
  const x = left.valence.temporal, y = right.valence.temporal;
  if (!a.timeOfDay?.length && !b.timeOfDay?.length && !x?.constraints?.length && !y?.constraints?.length)
    return false;
  for (const side of [left, right]) {
    const v = side.valence, t = v.temporal;
    if (v.opaqueInstruction || v.instructionActions?.length || v.instructionDirectives?.length ||
        v.instructionCoordinations?.length || v.instructions?.length || v.instructionReferences?.length ||
        v.instructionWithholding?.length || v.site || v.prn || v.relativeInterval ||
        t?.dailyFrequencyDefault || t?.weeklySelectorFrequency || t?.independentCadence ||
        t?.recurrenceRanges?.length || t?.durations?.length) return false;
    // Only unowned calendar arguments can be selected by an adjunct.
    for (const day of t?.constraints ?? []) if (day.argument || day.owner) return false;
    for (const event of side.cont.eventSelections ?? []) {
      if (event.owner || event.representation !== "schedule") return false;
      for (const daughter of event.daughters) if (daughter.nominal.action) return false;
    }
  }
  return true;
}

/** A local cadence takes its own restricting point before the
 * procedure can join the administration. Use the same selected owner
 * for the daughter check and the actual calendar construction. */
function timedProcedurePoint(frame: AdviceFrame, target: HpsgSynsem): boolean {
  if (timedNominalRepeat(frame)) return true;
  if (!frame.args.some(isCadenceArgument)) return false;
  if (procedureObjectHead(frame))
    return selectedActionAttachment(frame, target.head.dose, target.head.method) === "procedure";
  return frame.predicate.semanticClass === "repeat" &&
    !!(selectedPrnRepeatTime(frame) || postposedActionCondition(target, false, true));
}

function procedureCalendarOperands(left: HpsgSynsem, right: HpsgSynsem): boolean {
  if (preposedActionPositions(left, right)) return true;
  const schedule = right.head.schedule;
  const clock = right.valence.temporal?.clocks?.length;
  const restriction = clock || schedule?.boundsStart || schedule?.boundsEnd || schedule?.calendarEvents?.length ||
    schedule?.unresolvedClock && (left.valence.instructionAmounts?.length ||
      left.valence.instructionWithholding?.some(w => w.target.dose)) ||
    right.cont.eventSelections?.length === 1 && signedEventTime(right.cont.eventSelections[0]) ||
    right.valence.temporal?.durations?.[0]?.relation === AdviceRelation.For;
  const point = clock || right.valence.temporal?.eventAnchors?.[0]?.bare;
  const window = schedule?.phaseStartReference || schedule?.calendarEvents?.length ||
    schedule?.boundsStart || schedule?.boundsEnd;
  return Boolean((restriction || point || window) && left.valence.instructionActions?.some(frame =>
    restriction && frame.polarity === AdvicePolarity.Negate || point && timedProcedurePoint(frame, left) ||
      clock && !frame.polarity && procedureObjectHead(frame) ||
      window && timedNominalRepeat(frame)));
}

/** Required typed operand classes of the existing schedule refinement constructors. */
function hasScheduleRefinementOperands(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const leftSchedule = left.head.schedule, rightSchedule = right.head.schedule;
  return Boolean(left.valence.relativeInterval && right.cont.regimenAdjustment ||
    leftSchedule?.timeOfDay?.length || rightSchedule?.timeOfDay?.length ||
    leftSchedule?.when?.length === 1 && rightSchedule?.when?.length === 1 ||
    left.valence.temporal?.dailyFrequencyDefault || right.valence.temporal?.dailyFrequencyDefault ||
    left.valence.temporal?.weeklySelectorFrequency || right.valence.temporal?.weeklySelectorFrequency);
}

/** The simple preparation path may skip adjunct selection only when the
 * ordinary constructor has no operands. Keep both paths on one predicate. */
function hasActionAdjunctOperands(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const a = left.valence, b = right.valence;
  return Boolean(a.prn || b.prn || a.temporal?.constraints?.length || b.temporal?.constraints?.length ||
    a.instructionActions?.length && (b.temporal?.independentCadence || b.temporal?.durations?.length &&
      (a.instructionActions[0].predicate.semanticClass === "repeat" ||
        procedureObjectHead(a.instructionActions[0]))) ||
    a.instructionReferences?.length && (b.temporal?.recurrenceRanges?.length || b.temporal?.durations?.length || b.temporal?.clocks?.length) ||
    b.instructionReferences?.length && (a.temporal?.recurrenceRanges?.length || a.temporal?.durations?.length || a.temporal?.clocks?.length));
}

/** Two already selected procedural loci cannot fill a third, separately
 * measured Method's Site. A treatment or support head can consume a
 * preparation. References and open nominal readings can change owners. */
function fixedPreparationSites(first: HpsgConditionInput, second: HpsgConditionInput): boolean {
  const left = first.synsem, right = second.synsem, method = right.head.method;
  const source = left.head.dose?.actionBinding, target = right.head.dose?.actionBinding;
  if (!source?.preparation || source.administration || left.head.method ||
      !method?.sourceRange || method.supportVerb || method.applicationVerb || method.doseReference ||
      method.procedureHead || method.headClass !== "administration" ||
      !target || target.preparation || target.administration || !selectedActionOwnsMethod(target.frame, method) ||
      left.valence.instructionReferences || right.valence.instructionReferences ||
      left.valence.instructionCondition || right.valence.instructionCondition ||
      left.nonlocal?.scopeRequirements?.length || left.valence.opaqueInstruction ||
      left.cont.scopedAdministrations?.length || left.cont.eventSelections?.length) return false;
  const other = independentProcedureSite(second, right);
  if (!other || other.span.end > method.sourceRange.start) return false;
  const site = left.valence.site!, owner = site.actionOwner;
  if (!owner || !site.range || site.treatmentLocus || site.administrationOwner ||
      !left.valence.instructionActions || left.valence.instructionActions.indexOf(owner) < 0 ||
      owner.span.end > other.span.start || selectedActionOrigin(owner) === selectedActionOrigin(other) ||
      owner.span.start < conditionInputToken(first.tokens, 0)!.sourceStart || owner.span.end > conditionInputToken(first.tokens, first.tokens.length - 1)!.sourceEnd)
    return false;
  for (const argument of owner.args) {
    if ((argument.role === AdviceArgumentRole.Site ||
         argument.role === AdviceArgumentRole.Destination && owner === source.frame) &&
        argument.span && argument.span.start <= site.range.start && argument.span.end === site.range.end) return true;
  }
  return false;
}

/** Check a selected Amount against the actual Method source before building
 * an Action product. A still-open reference or measured Event can change
 * ownership. A disjoint affirmative sequence cannot change it by association. */
function fixedAmountOwnerConflict(a: HpsgConditionInput, b: HpsgConditionInput): boolean {
  const left = a.synsem, right = b.synsem;
  const dose = left.head.dose ?? right.head.dose;
  const method = left.head.method ?? right.head.method;
  const binding = dose?.actionBinding;
  if (!binding || !binding.preparation || binding.administration || dose.attachmentClass === "procedure" ||
      !method || method.headClass !== "procedure" && !method.procedureHead || method.doseReference || !method.sourceRange ||
      left.head.dose && right.head.dose || left.head.method && right.head.method ||
      doseBindingAcceptsMethod(dose, method) || selectedActionOwnsMethod(binding.frame, method) ||
      hasScheduleRefinementOperands(left, right)) return false;
  // A selected consuming reference can still take this prepared amount
  // even when its Event was initially procedure-local.
  if (left.head.dose && right.head.method && right.valence.instructionActions?.some(action =>
      action.predicate.semanticClass === "ingest" && selectedActionOwnsMethod(action, method) &&
      action.args.some(arg => registeredMedicationMaterialReference(arg)))) return false;
  // Two affirmative procedures may already be coordinated on the
  // right. Require both actual endpoints and the second one's Site.
  // An open marker, shared locus or nonlocal edge can change scope.
  const pair = right.valence.instructionCoordinations?.[0];
  if (pair) {
    const steps = right.valence.instructionActions, site = right.valence.site;
    if (right.valence.instructionCoordinations?.length !== 1 || pair.implicit || right.cont.coordinationMarker ||
        !steps || left.head.dose !== dose || right.head.method !== method ||
        site?.actionOwner !== pair.right || site.administrationOwner || site.destination || site.treatmentLocus ||
        !selectedActionOwnsMethod(pair.left, method) && !selectedActionOwnsMethod(pair.right, method) ||
        pair.left.force !== AdviceForce.Sequence || pair.right.force !== AdviceForce.Sequence ||
        pair.left.polarity || pair.right.polarity || pair.left.modality || pair.right.modality ||
        pair.left.span.end > pair.sourceRange.start || pair.sourceRange.start >= pair.sourceRange.end ||
        pair.sourceRange.end > pair.right.span.start) return false;
    const index = steps.indexOf(pair.left);
    if (index < 0 || steps[index + 1] !== pair.right) return false;
  }
  if (method.headClass !== "procedure") {
    if (!left.head.dose || !right.head.method || method.applicationVerb || method.supportVerb ||
        !left.valence.instructionActions || left.valence.instructionActions.indexOf(binding.frame) < 0) return false;
    const owner = right.valence.site?.actionOwner;
    if (!owner || !right.valence.instructionActions || right.valence.instructionActions.indexOf(owner) < 0 ||
        owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
        owner.predicate.semanticClass === "ingest" || owner.predicate.semanticClass === "administration" ||
        !selectedActionOwnsMethod(owner, method)) return false;
    // A procedure may consume the preparation itself. Only an
    // intervening non-preparation excludes that change of owner.
    const start = selectedActionOrigin(binding.frame).span.end;
    let intervenes = false;
    // A boundary can split the intervening steps anywhere. Their
    // original source and owner remain the same on either daughter.
    // The obstruction must precede the entire coordination. Either
    // conjunct may still be the requested administration in a choice.
    const before = pair ? pair.left.span.start : owner.span.start;
    const target = selectedActionOrigin(owner);
    for (let i = 0; i < 2 && !intervenes; i++) {
      const steps = i === 0 ? right.valence.instructionActions : left.valence.instructionActions;
      for (const step of steps) {
        const origin = selectedActionOrigin(step);
        if (origin.span.start >= start && origin.span.end <= before &&
            step.predicate.semanticClass !== "prepare" && origin !== target) {
          intervenes = true;
          break;
        }
      }
    }
    if (!intervenes) return false;
  }
  let end = -1, originEnd = -1;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? left : right, v = side.valence;
    const actions = v.instructionActions;
    // A local indication and recurrence on an already headed
    // recipient cannot supply a new Amount owner. Both sides
    // have heads and neither is a bare adjunct.
    const local = side === right && !pair && method.headClass !== "procedure" &&
      actions?.length && v.prn?.enabled && !v.prn.conditional && v.prn.sourceRange &&
      actions[actions.length - 1].span.end <= v.prn.sourceRange.start && right.head.schedule &&
      v.site?.actionOwner === actions[actions.length - 1] && !v.site.administrationOwner;
    if (!actions?.length || side === left && v.instructionCoordinations?.length ||
        v.instructionWithholding?.length && (method.headClass === "procedure" || side !== right ||
          v.instructionWithholding.some(hold => !hold.requiresNegation || !hold.targetComplete ||
            hold.frame.span.start < method.sourceRange!.end || actions.indexOf(hold.frame) < 0)) ||
        v.instructionCondition ||
        v.instructionConditionAntecedents?.length || v.instructionReferences?.length ||
        v.opaqueInstruction || v.prn && !local || v.site?.treatmentLocus || side.cont.clinicalAdjunct ||
        v.temporal?.constraints?.length || v.temporal?.independentCadence && !local) return false;
    if (v.instructionAmounts) for (const member of v.instructionAmounts)
      if (member.dose !== dose) return false;
    const events = side.cont.eventSelections;
    if (events) for (const event of events) {
      if (event.immediateBase) return false;
      for (const child of event.daughters) if (child.nominal.actionSynsem) return false;
      if (event.arguments) for (const arg of event.arguments) if (arg.quantity) return false;
      if (event.timing) for (const arg of event.timing.arguments) if (arg.quantity) return false;
    }
    // Only disjoint occurrences retain both readings without refinement.
    // A scoped warning may suppress its Method, leaving the Amount free.
    for (const frame of actions) {
      const origin = selectedActionOrigin(frame);
      if (!(end <= frame.span.start && frame.span.start < frame.span.end &&
          originEnd <= origin.span.start && origin.span.start < origin.span.end) ||
          (frame.polarity === AdvicePolarity.Negate || frame.force === AdviceForce.Warning ||
           frame.force === AdviceForce.Caution) && selectedActionOwnsMethod(frame, method)) return false;
      end = frame.span.end;
      originEnd = origin.span.end;
    }
  }
  // A newly licensed directive edge could change the polarity of a
  // previously independent action. Leave it to normal daughter selection.
  return !mayLinkImplicitDirectives(a, b, left, right, left.valence.instructionActions!);
}

/** An independently licensed Repeat can take a local indication.
 * When its actual antecedent selects it as a dependent action the
 * same predicate scopes that action alone, never the preceding dose. */
function dependentRepeatGuard(
  left: HpsgSynsem, right: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const dose = left.head.dose, target = right.head.dose?.actionBinding;
  const actions = right.valence.instructionActions;
  if (!dose?.unit || dose.defaulted || dose.attachmentClass === "procedure" ||
      left.head.schedule?.when?.[0] !== EventTiming.Immediate || !target || target.administration ||
      !isDirectElapsedRepeat(target.frame) || !context.sourceText ||
      left.cont.coordinationMarker?.coordination === "disjunction" ||
      !actions?.length || right.cont.scopedAdministrations?.length ||
      right.valence.instructionConditionAntecedents?.length !== 1) return;
  const guard = right.valence.instructionConditionAntecedents[0];
  // A leading choice separates alternative doses. A trailing one must
  // close locally before the repeat selects its antecedent.
  if (right.cont.coordinationMarker?.coordination === "disjunction" ||
      selectedActionOrigin(actions[0]) !== selectedActionOrigin(target.frame) ||
      actions.length > 1 && !selectedActionLink(left, actions[0], actions[1]) &&
        !selectedActionLink(right, actions[0], actions[1])) return;
  if (!guard.prnReading || guard.alternative || guard.clinicalGuard || guard.frames.length !== 1 ||
      selectedActionOrigin(guard.frames[0]) !== selectedActionOrigin(target.frame) ||
      !equalStructuredValues(right.valence.prn, { ...guard.prnReading, conditional: undefined })) return;
  const { sourceStart, sourceEnd, targetStart, targetEnd, frames, predicate, predicateTiming, relation, text } = guard;
  const condition: HpsgConditionFeature = {
    sourceStart, sourceEnd, targetStart, targetEnd, frames, predicate, predicateTiming, relation, text,
    fullText: context.sourceText(Math.min(sourceStart, targetStart), Math.max(sourceEnd, targetEnd)),
    predicateDaughter: guard, safety: !!intrinsicActionDirective(target.frame)?.safetyScopeTarget
  };
  const schedule = right.head.schedule;
  const constraints = right.valence.temporal?.constraints;
  // Only a separate medication ceiling survives outside the guarded action.
  const bound = constraints?.length === 1 ? constraints[0] : undefined;
  const range = schedule?.sourceRanges?.length === 1 ? schedule.sourceRanges[0] : undefined;
  const limit = bound && !bound.owner && bound.occurrenceScope === "medication" &&
    (bound.value.countMax !== undefined || bound.value.occurrenceCap !== undefined) &&
    range && range.start === bound.sourceRange.start && range.end === bound.sourceRange.end
      ? schedule : undefined;
  const scope: HpsgScopedAdministrationFeature = {
    condition, head: limit ? { ...right.head, schedule: undefined } : right.head, site: right.valence.site,
    instructions: right.valence.instructions, patientInstruction: right.valence.patientInstruction
  };
  return { ...right, head: limit ? { schedule: limit } : {}, valence: { ...right.valence, prn: undefined,
    temporal: limit ? right.valence.temporal : undefined,
    site: undefined, instructions: scopedInstruction(condition, right, actions, scope),
    patientInstruction: condition.safety ? right.valence.patientInstruction : { text: condition.fullText } },
    cont: { ...right.cont, scopedAdministrations: [scope] } };
}

/** A recurrence before a disjoined procedure fills the Repeat's
 * Time slot when that pair selects an Immediate antecedent. A separate
 * planned dose and a leading alternative have their own temporal domains. */
function dependentRepeatCadence(
  left: HpsgConditionInput, right: HpsgConditionInput, prior: HpsgSynsem, target: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const actions = target.valence.instructionActions;
  if (actions?.length !== 2 || !prior.head.dose?.unit || prior.head.dose.defaulted ||
      prior.head.schedule?.when?.[0] !== EventTiming.Immediate || prior.valence.prn ||
      prior.cont.coordinationMarker?.coordination === "disjunction" ||
      target.cont.coordinationMarker?.coordination === "disjunction") return;
  const [first, other] = actions;
  const edge = selectedActionLink(prior, first, other) ?? selectedActionLink(target, first, other);
  if (!edge || edge.implicit || edge.coordination !== "disjunction" ||
      !pendingRepeatCadence(target, first, edge.sourceRange.start) || !procedureOperand(target, other)) return;
  const completed = procedureCadenceArgument(right, left, target, prior, first, first.span, edge.sourceRange.start, context, true);
  if (!completed || completed === first) return;
  const repeat = selectedRepeatAmount(completed, right, context, completed.args.find(isCadenceArgument)) ?? completed;
  const selected = publishSelectedActionOccurrences(target, target.head.method, [repeat, other]);
  return { ...selected, head: { ...selected.head, schedule: undefined },
    valence: { ...selected.valence, temporal: undefined, relativeInterval: undefined } };
}

/** A second administration can be a selected Amount endpoint rather
 * than another Action. Complete the preceding procedure from its own
 * cadence only when the recipient has an independent temporal witness. */
function independentPreparationTiming(
  prior: HpsgSynsem, next: HpsgSynsem, left: HpsgConditionInput, right: HpsgConditionInput, context: HpsgUnificationContext
): HpsgSynsem {
  const dose = next.head.dose;
  if (!dose) return prior;
  if (dose.actionBinding) return dose.actionBinding.preparation ? prior :
    localPreparationSchedule(prior, context.sourceText, true);
  // An overt Action such as Repeat still must bind its Amount itself.
  const temporal = next.valence.temporal;
  if (dose.defaulted || next.head.method || next.valence.instructionActions?.length ||
      !next.head.schedule || temporal?.doseRanges?.length !== 1 ||
      !(temporal.recurrenceRanges?.length || temporal.clocks?.some(clock => clock.selectedScope === "administration")))
    return prior;
  const amount = temporal.doseRanges[0], binding = prior.head.dose?.actionBinding;
  const actions = prior.valence.instructionActions;
  if (!binding?.preparation || binding.administration || prior.head.dose?.attachmentClass !== "procedure" ||
      prior.head.method || prior.cont.condition || prior.cont.guard || prior.valence.prn || prior.cont.clinicalAdjunct ||
      actions?.length !== 1 || selectedActionOrigin(binding.frame) !== selectedActionOrigin(actions[0]) ||
      actions[0].args.indexOf(binding.argument) < 0 ||
      !ownsAdministrationAmount(right, { administration: true, sourceRange: amount })) return prior;
  const frame = actions[0], head = selectedProcedureHead(prior, frame);
  if (!head) return prior;
  for (const markers of [prior.cont.instructionRelationMarkers, next.cont.instructionRelationMarkers]) {
    const marker = markers?.find(m => m.kind === AdviceRelation.Then && !m.implicit &&
      frame.span.end <= m.sourceRange.start && m.sourceRange.end <= amount.start);
    if (!marker) continue;
    const completed = procedureCadenceArgument(left, right, prior, next, frame, head, marker.sourceRange.start, context);
    if (!completed || completed === frame) return prior;
    return publishSelectedActionOccurrences({ ...prior, head: { ...prior.head, schedule: undefined },
      valence: { ...prior.valence, temporal: undefined } }, undefined, [completed]);
  }
  return prior;
}

/** Original semantic preparation shared by every complex construction.
 * This stage observes the actual source, independent of its publication form. */
function prepareCommonCombineDaughters(
  left: HpsgFinalizationInput, right: HpsgFinalizationInput,
  operation: SelectedConstruction["construction"]["operation"], requiresPreparationUse: boolean,
  context: HpsgUnificationContext
): PreparedCombineDaughters | undefined {
  const opaque = left.synsem.valence.opaqueInstruction || right.synsem.valence.opaqueInstruction ||
      left.synsem.valence.instructionActions?.length || right.synsem.valence.instructionActions?.length ||
      left.synsem.valence.instructions?.length &&
        (right.synsem.head.dose?.actionBinding || right.synsem.cont.eventSelections?.length)
    ? opaqueInstructionDaughters(left, right, context.sourceText) : undefined;
  if (opaque === null) return undefined;
  const refinement = opaque ? Object.assign({}, opaque, { refined: false as const, qualifiedDaypartTokens: undefined })
    : hasScheduleRefinementOperands(left.synsem, right.synsem)
      ? scheduleRefinementSynsems(left, right, context)
      : { left: left.synsem, right: right.synsem, refined: false as const, qualifiedDaypartTokens: undefined };
  const directives = left.synsem.valence.instructionDirectives?.length || right.synsem.valence.instructionDirectives?.length ||
      left.synsem.valence.instructionActions?.length || right.synsem.valence.instructionActions?.length
    ? actionDirectiveDaughters(left, right, refinement.left, refinement.right,
        operation === "coordinate-actions", context, canPlanNativeUnification(context))
    : undefined;
  if (directives === null) return undefined;
  const prepLeft = directives?.left ?? refinement.left;
  let prepRight = directives?.right ?? refinement.right;
  const marker = prepLeft.cont.coordinationMarker, delimiter = prepRight.cont.coordinationMarker;
  const front = prepLeft.valence.temporal?.clocks;
  if (right.type === "connector-sign" && delimiter?.implicit && delimiter.sourceRange &&
      marker?.sourceRange && marker.coordination === "disjunction" && !marker.implicit && front && front.length > 1 &&
      !prepLeft.head.method && !prepLeft.head.dose && !prepLeft.valence.instructionActions?.length &&
      front[0].sourceRange.end <= marker.sourceRange.start &&
      marker.sourceRange.end <= front[front.length - 1].sourceRange.start &&
      (clockPositionChoice(prepLeft) ||
       front.every(point => !point.owner && (point.relation === AdviceRelation.Before || point.relation === AdviceRelation.After))) &&
      prepRight.cont.instructionRelationMarkers?.some(edge => edge.implicit && edge.kind === AdviceRelation.Then &&
        edge.sourceRange.start === delimiter.sourceRange!.start && edge.sourceRange.end === delimiter.sourceRange!.end))
    prepRight = { ...prepRight, cont: { ...prepRight.cont, coordinationMarker: undefined } };
  const preparation = requiresPreparationUse || prepLeft.head.dose?.actionBinding?.preparation
    ? preparationUseDaughters(prepLeft, prepRight, {
        adjacent: left.span.end === right.span.start,
        complete: conditionInputCoverage(left).length === left.span.end - left.span.start &&
          conditionInputCoverage(right).length === right.span.end - right.span.start,
        leftSourceEnd: conditionInputToken(left.tokens, left.tokens.length - 1)!.sourceEnd,
        rightSourceStart: conditionInputToken(right.tokens, 0)!.sourceStart,
        rightSourceEnd: conditionInputToken(right.tokens, right.tokens.length - 1)!.sourceEnd,
        rightType: right.type
      }, canPlanNativeUnification(context)) : undefined;
  if (requiresPreparationUse && !preparation) return undefined;
  if (!preparation && prepLeft.head.dose?.actionBinding?.preparation &&
      (operation === "unify" || operation === "coordinate-actions") &&
      closedPreparationConsumerConflict(prepLeft, prepRight) && canPlanNativeUnification(context)) return undefined;
  if (preparation && preparationDayChoice(prepLeft)) return undefined;
  // An open consumer may extend with its adjuncts. A second Method or
  // Amount cannot replace it or discharge its material complement.
  if (prepRight.head.method?.requiresPreparation && (prepLeft.head.dose || prepLeft.head.method) &&
      !preparation?.right.head.method?.doseReference ||
      prepLeft.head.method?.requiresPreparation && (prepRight.head.dose || prepRight.head.method)) return undefined;
  const treatLeft = preparation?.left ?? (prepLeft.head.dose?.actionBinding?.preparation &&
    prepLeft.head.schedule && left.span.end === right.span.start
      ? independentPreparationTiming(prepLeft, prepRight, left, right, context) : prepLeft);
  const treatRight = preparation?.right ?? prepRight;
  const treatment = treatLeft.valence.site?.treatmentLocus
    ? bindTreatmentSiteDaughters(left, right, treatLeft, treatRight) : undefined;
  const eventLeft = treatment?.left ?? treatLeft;
  const eventRight = treatment?.right ?? treatRight;
  return { selectedLeft: eventLeft, selectedRight: eventRight,
    hasOpaque: Boolean(opaque), refined: refinement.refined,
    qualifiedDaypartTokens: refinement.qualifiedDaypartTokens,
    hasPreparation: Boolean(preparation),
    hasRelationOverride: Boolean(opaque?.sourceOwned || directives?.sourceOwned),
    unresolvedSource: opaque?.sourceOwned ?? directives?.sourceOwned,
    actionAdjunctTokens: undefined };
}

/** Scope has the same common preparation and dependent Repeat selection
 * on ordinary and native sources. No other operation's later stage applies. */
export function prepareConditionScopeDaughters(
  left: HpsgFinalizationInput, right: HpsgFinalizationInput,
  requiresPreparationUse: boolean, context: HpsgUnificationContext
): PreparedCombineDaughters | undefined {
  const prepared = prepareCommonCombineDaughters(left, right, "scope", requiresPreparationUse, context);
  if (!prepared) return undefined;
  const selectedLeft = prepared.selectedLeft, selectedRight = prepared.selectedRight;
  const repeatTime = selectedRight.valence.temporal?.independentCadence && selectedLeft.head.dose
    ? dependentRepeatCadence(left, right, selectedLeft, selectedRight, context) : undefined;
  return repeatTime ? { ...prepared, selectedRight: repeatTime, hasRelationOverride: true } : prepared;
}

function prepareComplexCombineDaughters(
  left: HpsgFinalizationInput,
  right: HpsgFinalizationInput,
  selectedConstruction: SelectedConstruction,
  leftHeads: boolean,
  requiresPreparationUse: boolean,
  context: HpsgUnificationContext
): PreparedCombineDaughters | undefined {
  const operation = selectedConstruction.construction.operation;
  if (operation === "scope")
    return prepareConditionScopeDaughters(left, right, requiresPreparationUse, context);
  const common = prepareCommonCombineDaughters(left, right, operation, requiresPreparationUse, context);
  if (!common) return undefined;
  const eventLeft = common.selectedLeft, eventRight = common.selectedRight;
  const hasEvents = Boolean(eventLeft.cont.eventSelections?.length || eventRight.cont.eventSelections?.length);
  const eventHead = operation === "unify" && hasEvents
    ? selectedConstruction.construction.headSide
      ? eventHeadDaughters(left, right, selectedConstruction.construction.headSide, eventLeft, eventRight, context.sourceText, context.sourceTokens, context)
      : eventHeadDaughters(left, right, "left", eventLeft, eventRight, context.sourceText, context.sourceTokens, context) ??
        eventHeadDaughters(left, right, "right", eventLeft, eventRight, context.sourceText, context.sourceTokens, context)
    : undefined;
  if (operation === "unify" && !eventHead && hasEvents &&
      selectedConstruction.construction.kind === "head-adjunct" &&
      (hasUnownedNestedActionEvent(eventLeft.cont.eventSelections) ||
       hasUnownedNestedActionEvent(eventRight.cont.eventSelections) ||
       leftHeads && Boolean(eventLeft.valence.instructionActions?.length) &&
         hasUnownedMaterialEvent(eventRight.cont.eventSelections) ||
       selectedConstruction.construction.headSide === "right" &&
         Boolean(eventRight.valence.instructionActions?.length) &&
         hasUnownedMaterialBeforeSequence(eventLeft))) return undefined;
  if (operation === "unify" && !eventHead &&
      selectedConstruction.construction.kind === "procedure-sequence" &&
      eventLeft.valence.instructionActions?.length &&
      hasUnownedProcedureSequenceEvent(eventRight)) return undefined;
  const aeLeft = eventHead?.left ?? eventLeft;
  const aeRight = eventHead?.right ?? eventRight;
  const actionEvent = operation === "unify" && (aeLeft.cont.eventSelections?.length || aeRight.cont.eventSelections?.length)
    ? selectedActionEventDaughters(aeLeft, aeRight, context, left, right) : undefined;
  if (actionEvent === null) return undefined;
  const recLeft = actionEvent?.left ?? aeLeft;
  const recRight = actionEvent?.right ?? aeRight;
  const recurringProcedure = operation === "unify" &&
      (recLeft.cont.instructionRelationMarkers?.length || recRight.cont.instructionRelationMarkers?.length) &&
      (recLeft.valence.temporal?.recurrenceRanges?.length || recRight.valence.temporal?.recurrenceRanges?.length)
    ? recurringProcedureDaughters(left, right, recLeft, recRight) : undefined;
  const wcLeft = recurringProcedure?.left ?? recLeft;
  const wcRight = recurringProcedure?.right ?? recRight;
  const withholdingCalendar = operation === "unify" &&
      (wcRight.valence.relativeInterval && (postposedActionCondition(wcLeft, true) || indicatedRepeatHead(wcLeft.valence.instructionActions?.[0]) ||
        wcLeft.valence.instructionActions?.some(timedNominalRepeat)) ||
       wcRight.valence.temporal?.independentCadence && selectsActionCadence(wcLeft, context.options) ||
       procedureCalendarOperands(wcLeft, wcRight) ||
       wcLeft.valence.temporal?.constraints?.length || wcRight.valence.temporal?.constraints?.length ||
       wcLeft.cont.clinicalAdjunct?.calendarDayCondition || wcRight.cont.clinicalAdjunct?.calendarDayCondition)
    ? selectedActionCalendarDaughters(left, right, wcLeft, wcRight, context)
    : undefined;
  if (withholdingCalendar === null) return undefined;
  let selectedLeft = withholdingCalendar?.left ?? wcLeft;
  let selectedRight = withholdingCalendar?.right ?? wcRight;
  const repeatTime = selectedRight.valence.temporal?.independentCadence && selectedLeft.head.dose
    ? dependentRepeatCadence(left, right, selectedLeft, selectedRight, context) : undefined;
  if (repeatTime) selectedRight = repeatTime;
  const repeatGuard = (operation === "unify" || operation === "coordinate-actions") && selectedRight.valence.prn &&
    selectedRight.valence.instructionConditionAntecedents?.length
    ? dependentRepeatGuard(selectedLeft, selectedRight, context) : undefined;
  if (repeatGuard) selectedRight = repeatGuard;
  const indicated = operation === "unify" && selectedRight.valence.prn &&
    (selectedLeft.head.schedule || selectedRight.head.schedule && selectedLeft.valence.instructionActions?.length)
    ? indicatedRepeatCalendar(left, selectedLeft, selectedRight, context) : undefined;
  const adjunct = indicated && selectedRight.head.schedule
    ? { ...selectedRight, head: { ...selectedRight.head, schedule: undefined },
        valence: { ...selectedRight.valence, temporal: undefined } } : selectedRight;
  const actionAdjunct = operation === "unify" && hasActionAdjunctOperands(selectedLeft, selectedRight)
    ? selectedActionAdjunctDaughters(left, right, indicated ?? selectedLeft, adjunct, context.sourceText, undefined, context.options) : undefined;
  if (actionAdjunct) {
    selectedLeft = selectedGuardedAdjunct(actionAdjunct.left);
    selectedRight = selectedGuardedAdjunct(actionAdjunct.right);
  }
  const accompaniment = operation === "unify" &&
      (selectedLeft.valence.instructionActions?.length || selectedRight.valence.instructionActions?.length) &&
      (!selectedLeft.head.dose || !selectedRight.head.dose)
    ? measuredAccompanimentDaughters(selectedLeft, selectedRight) : undefined;
  selectedLeft = accompaniment?.left ?? selectedLeft;
  selectedRight = accompaniment?.right ?? selectedRight;
  return {
    selectedLeft,
    selectedRight,
    hasOpaque: common.hasOpaque,
    refined: common.refined,
    qualifiedDaypartTokens: common.qualifiedDaypartTokens,
    hasPreparation: common.hasPreparation,
    hasRelationOverride: common.hasRelationOverride || Boolean(repeatTime || repeatGuard || eventHead?.dischargedDelimiter || actionEvent || withholdingCalendar),
    unresolvedSource: common.unresolvedSource,
    actionAdjunctTokens: actionAdjunct?.consumedTokenIndices
  };
}

function prepareCombineDaughters(
  left: HpsgFinalizationInput,
  right: HpsgFinalizationInput,
  selectedConstruction: SelectedConstruction,
  leftHeads: boolean,
  requiresPreparationUse: boolean,
  context: HpsgUnificationContext
): PreparedCombineDaughters | undefined {
  const ls = left.synsem, rs = right.synsem;
  const operation = selectedConstruction.construction.operation;
  if (requiresPreparationUse || operation !== "unify" ||
      ls.valence.opaqueInstruction || rs.valence.opaqueInstruction ||
      hasScheduleRefinementOperands(ls, rs) || procedureCalendarOperands(ls, rs) ||
      ls.valence.site?.treatmentLocus || ls.head.dose?.actionBinding?.preparation ||
      ls.valence.instructionCoordinations?.length || rs.valence.instructionCoordinations?.length ||
      ls.valence.instructionActions?.length && rs.valence.instructionActions?.length ||
      hasActionAdjunctOperands(ls, rs) ||
      rs.valence.relativeInterval && (postposedActionCondition(ls, true) || indicatedRepeatHead(ls.valence.instructionActions?.[0]) ||
        ls.valence.instructionActions?.some(timedNominalRepeat)) ||
      rs.valence.temporal?.independentCadence && selectsActionCadence(ls, context.options) ||
      ls.valence.instructionActions?.length && rs.cont.clinicalAdjunct?.calendarDayCondition ||
      rs.valence.instructionActions?.length && ls.cont.clinicalAdjunct?.calendarDayCondition ||
      (ls.cont.instructionRelationMarkers?.length || rs.cont.instructionRelationMarkers?.length) &&
        (ls.valence.temporal?.recurrenceRanges?.length || rs.valence.temporal?.recurrenceRanges?.length)) {
    return prepareComplexCombineDaughters(left, right, selectedConstruction, leftHeads, requiresPreparationUse, context);
  }
  const hasActions = Boolean(ls.valence.instructionActions?.length || rs.valence.instructionActions?.length);
  const opaque = hasActions || ls.valence.instructions?.length &&
      (rs.head.dose?.actionBinding || rs.cont.eventSelections?.length)
    ? opaqueInstructionDaughters(left, right, context.sourceText) : undefined;
  if (opaque === null) return undefined;
  const eventLeft = opaque?.left ?? ls;
  const eventRight = opaque?.right ?? rs;
  const hasEvents = Boolean(eventLeft.cont.eventSelections?.length || eventRight.cont.eventSelections?.length);
  const eventHead = hasEvents
    ? selectedConstruction.construction.headSide
      ? eventHeadDaughters(left, right, selectedConstruction.construction.headSide, eventLeft, eventRight, context.sourceText, context.sourceTokens, context)
      : eventHeadDaughters(left, right, "left", eventLeft, eventRight, context.sourceText, context.sourceTokens, context) ??
        eventHeadDaughters(left, right, "right", eventLeft, eventRight, context.sourceText, context.sourceTokens, context)
    : undefined;
  if (!eventHead && hasEvents && selectedConstruction.construction.kind === "head-adjunct" &&
      (hasUnownedNestedActionEvent(eventLeft.cont.eventSelections) ||
       hasUnownedNestedActionEvent(eventRight.cont.eventSelections) ||
       leftHeads && Boolean(eventLeft.valence.instructionActions?.length) &&
         hasUnownedMaterialEvent(eventRight.cont.eventSelections) ||
       selectedConstruction.construction.headSide === "right" &&
         Boolean(eventRight.valence.instructionActions?.length) &&
         hasUnownedMaterialBeforeSequence(eventLeft))) return undefined;
  if (!eventHead && selectedConstruction.construction.kind === "procedure-sequence" &&
      eventLeft.valence.instructionActions?.length && hasUnownedProcedureSequenceEvent(eventRight)) return undefined;
  const aeLeft = eventHead?.left ?? eventLeft;
  const aeRight = eventHead?.right ?? eventRight;
  const actionEvent = (aeLeft.cont.eventSelections?.length || aeRight.cont.eventSelections?.length)
    ? selectedActionEventDaughters(aeLeft, aeRight, context, left, right) : undefined;
  if (actionEvent === null) return undefined;
  let selectedLeft = actionEvent?.left ?? aeLeft;
  let selectedRight = actionEvent?.right ?? aeRight;
  const accompaniment = hasActions && (!selectedLeft.head.dose || !selectedRight.head.dose)
    ? measuredAccompanimentDaughters(selectedLeft, selectedRight) : undefined;
  selectedLeft = accompaniment?.left ?? selectedLeft;
  selectedRight = accompaniment?.right ?? selectedRight;
  return {
    selectedLeft,
    selectedRight,
    hasOpaque: Boolean(opaque),
    refined: false,
    qualifiedDaypartTokens: undefined,
    hasPreparation: false,
    hasRelationOverride: Boolean(eventHead?.dischargedDelimiter || actionEvent || opaque?.sourceOwned),
    unresolvedSource: opaque?.sourceOwned,
    actionAdjunctTokens: undefined
  };
}

/** Native source and fully materialized daughters execute the same selection.
 * Scope is dispatched only with the original predicate Sign. */
function combineSpecialOperation(selection: UnificationSelection, context: HpsgUnificationContext): HpsgSynsem | undefined {
  const { selectedConstruction, left, right, target, nonHead, prepared } = selection;
  const { selectedLeft, selectedRight } = prepared;
  const operation = selectedConstruction.construction.operation;
  if (operation === "scope") return selection.predicateSource && scopeInstructionCondition(
    selection.selectedCondition, nonHead, target, selection.predicateSource, context);
  if (operation === "form-site-relative") return siteRelativeSynsem(left, right, context);
  if (operation === "restrict-site") return restrictedSiteSynsem(target, nonHead, context);
  if (operation === "locate-site") return locatedSiteSynsem(target, nonHead, context);
  if (selectedConstruction.motherType === "site-coordination-phrase") {
    return siteCoordinationSynsem(selectedLeft, selectedRight, context);
  }
  if (operation === "coordinate-actions") return actionCoordinationSynsem(left, right, selectedLeft, selectedRight, context);
}

export interface FinalizedCombinedSynsem {
  synsem: HpsgSynsem;
  relationView: PreparedRelationView | undefined;
  consumed: number | Set<number>;
  consumedCount: number;
  relativePoint: boolean;
  scopedGuardEvidence: boolean;
  unresolvedSource: TextRange | undefined;
}

/** A conditional modal with just its Time is advice. Its Time does
 * not independently supply a medication regimen. Check at closure only,
 * since an overt or inherited Amount may still license this reading. */
export function unfilledModalAdministration({ head, valence, cont }: HpsgSynsem): boolean {
  const source = valence.prn?.sourceRange, actions = valence.instructionActions;
  if (!source || !head.method || head.dose || head.method.doseReference || valence.site ||
      valence.temporal?.independentCadence || actions?.length !== 1 ||
      cont.eventSelections?.length !== 1) return false;
  const owner = actions[0], event = cont.eventSelections[0];
  if (!owner.modality || owner.force !== AdviceForce.Instruction || owner.polarity === AdvicePolarity.Negate ||
      owner.predicate.semanticClass !== "administration" || !selectedActionOwnsMethod(owner, head.method) ||
      owner.args.length !== 1 || owner.args[0].role !== AdviceArgumentRole.Time ||
      event.owner !== owner || event.representation !== "schedule") return false;
  for (const condition of valence.instructionConditionAntecedents ?? []) {
    // An explicit need predicate with its own indication remains PRN.
    // Here the indication is the entire conditional predicate itself.
    const reading = condition.prnReading, reason = reading?.lookupRequest?.range;
    const predicate = condition.predicate;
    if (reading?.conditional && reason && predicate && "span" in predicate &&
        predicate.span?.start === reason.start && predicate.span.end === reason.end &&
        condition.sourceStart === source.start && condition.sourceEnd === source.end &&
        condition.frames.length === 1 && selectedActionOrigin(condition.frames[0]) === selectedActionOrigin(owner))
      return true;
  }
  return false;
}

/** A selected Event may attach to a guarded Action alone or together with
 * its explicit Route. Require the actual retained daughter, its governor
 * and complete local source coverage in either bracketing. */
function guardedEventComplement(right: HpsgConditionInput, synsem: HpsgSynsem, current: AdviceFrame): boolean {
  const events = right.synsem.cont.eventSelections;
  if (events?.length !== 1) return false;
  const event = events[0];
  if (event.owner || event.condition || event.inheritedAdministration ||
      event.representation !== "schedule" && event.representation !== "instruction" ||
      event.end !== right.span.end || event.source.end !== conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd ||
      !synsem.cont.eventSelections?.some(selected => selected.daughters === event.daughters &&
        selected.source === event.source && selected.representation === event.representation && selected.owner === current)) return false;
  if (event.start === right.span.start) return event.source.start === conditionInputToken(right.tokens, 0)!.sourceStart;
  const index = event.start - right.span.start;
  const route = right.synsem.head.route, retained = synsem.head.route;
  const source = route?.sourceRange;
  if (!source || !retained || route.attachmentClass === "procedure" || retained.attachmentClass === "procedure" ||
      source.start !== conditionInputToken(right.tokens, 0)!.sourceStart || source.end !== conditionInputToken(right.tokens, index - 1)?.sourceEnd ||
      event.source.start !== conditionInputToken(right.tokens, index)?.sourceStart) return false;
  const matches = (range: TextRange) => range.start === source.start && range.end === source.end;
  return !!(retained.sourceRange && matches(retained.sourceRange) || retained.sourceRanges?.some(matches));
}

/** A fronted predicate governs the selected measured administration. Its
 * target includes an adjoining lexical complement that actually survives in
 * the mother's features, regardless of when the predicate attached. */
function completeGuardedAdministrationTarget(left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem): HpsgSynsem {
  const guards = synsem.valence.instructionConditionAntecedents;
  const guard = guards?.length === 1 ? guards[0] : undefined;
  const method = synsem.head.method, binding = synsem.head.dose?.actionBinding;
  const frame = guard?.frames.length === 1 ? guard.frames[0] : undefined;
  const indication = guard?.prnReading, selectedIndication = synsem.valence.prn;
  const localIndication = indication?.conditional && indication.enabled && selectedIndication?.enabled &&
    indication.sourceRange && selectedIndication.sourceRange &&
    indication.sourceRange.start === selectedIndication.sourceRange.start &&
    indication.sourceRange.end === selectedIndication.sourceRange.end && selectedConditionPredicateSign(guard!);
  if (!guard || !(guard.clinicalGuard || localIndication) || guard.alternative || !frame || !binding || binding.preparation ||
      !left.synsem.cont.scopeClosed || left.synsem.cont.utterance || left.synsem.cont.scopedAdministrations?.length ||
      method?.headClass !== "administration" || method.sourceRange?.start !== guard.targetStart ||
      guard.sourceEnd > guard.targetStart || frame.span.start !== guard.targetStart || frame.span.end > guard.targetEnd ||
      selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(frame) ||
      synsem.valence.instructionActions?.length !== 1 ||
      selectedActionOrigin(synsem.valence.instructionActions[0]) !== selectedActionOrigin(frame) ||
      left.span.end !== right.span.start || conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd !== guard.targetEnd)
    return synsem;
  const first = conditionInputToken(right.tokens, 0)!, last = conditionInputToken(right.tokens, right.tokens.length - 1)!;
  if (!first || !last) return synsem;
  const exact = (range: TextRange | undefined) => range?.start === first.sourceStart && range.end === last.sourceEnd;
  const current = synsem.valence.instructionActions[0];
  let retained: boolean;
  let frames = guard.frames;
  if (right.type === "route-sign") {
    const route = synsem.head.route;
    retained = !!route && route.attachmentClass !== "procedure" &&
      exact(right.synsem.head.route?.sourceRange) && (exact(route.sourceRange) || !!route.sourceRanges?.some(exact));
  } else if (right.type === "site-sign") {
    const site = synsem.valence.site;
    retained = !!site && site.attachmentClass !== "procedure" && exact(right.synsem.valence.site?.range) && exact(site.range);
  } else if (right.synsem.cont.eventSelections?.length) {
    retained = guardedEventComplement(right, synsem, current);
    // The selected Event may have filled an argument since the predicate
    // attached. Preserve the actual occurrence selected by the Event.
    if (current !== frame) frames = [current];
  } else {
    const schedule = synsem.head.schedule;
    retained = !!schedule && schedule.attachmentClass !== "procedure" &&
      !!right.synsem.head.schedule?.sourceRanges?.some(exact) && !!schedule.sourceRanges?.some(exact);
  }
  if (!retained) return synsem;
  const complete = { ...guard, targetEnd: last.sourceEnd, frames };
  const predicate = selectedConditionPredicateSign(guard);
  if (predicate) CONDITION_PREDICATE_SIGNS.set(complete, predicate);
  return { ...synsem, valence: { ...synsem.valence, instructionConditionAntecedents: [complete] } };
}

/** A local Event is another view of the selected procedure's arguments.
 * Require the actual argument identities, including every part of a
 * compound complement, before closing the procedure's temporal valence. */
function selectedProcedureHead(prior: HpsgSynsem, frame: AdviceFrame, ownedCadence?: AdviceFrame["args"][number]): TextRange | undefined {
  const args = frame.args;
  const directive = prior.valence.instructionDirectives?.find(d => !d.dependent && !d.activityForm && d.frame === frame);
  if (!directive || unmeasuredRepeat(frame) || prior.valence.instructionReferences?.length ||
      !(directive.head.end === frame.span.end || args.some(arg => arg.span?.end === frame.span.end)) ||
      args.some(arg => !arg.span || frame.span.start > arg.span.start || frame.span.end < arg.span.end ||
        arg.role === AdviceArgumentRole.Amount ||
        arg !== ownedCadence && isCadenceArgument(arg) && (prior.head.schedule || durationProcedure(prior) !== frame) ||
        arg.role === AdviceArgumentRole.Duration && selectedActionLocalDuration(frame) !== arg &&
          !(arg.quantity && arg.relation)) ||
      prior.cont.eventSelections?.some(event => event.representation !== "instruction" || event.owner !== frame ||
        !selectedLocalEventInstruction(event) || !event.arguments?.every(arg => args.indexOf(arg) >= 0))) return;
  return directive.head;
}

function independentProcedureHead(
  prior: HpsgSynsem, frame: AdviceFrame, recipient: HpsgSynsem["head"], context: HpsgUnificationContext
): TextRange | undefined {
  const head = selectedProcedureHead(prior, frame);
  if (!head || selectedActionAttachment(frame, recipient.dose, recipient.method) !== "procedure") return;
  const definition = frameActionDefinition(frame, context.options);
  if (!definition?.procedural || definition.primaryAdministrationHead || definition.administrationMethod) return;
  return head;
}

/** Complete a procedure from its own temporal daughter. A missing local
 * cadence leaves it unchanged. A suffix already taken by the next command
 * cannot simultaneously satisfy the procedure's Time slot. */
function procedureCadenceArgument(
  left: HpsgConditionInput, right: HpsgConditionInput, prior: HpsgSynsem, next: HpsgSynsem, frame: AdviceFrame,
  head: TextRange, endOfProcedure: number, context: HpsgUnificationContext, dependentRepeat = false
): AdviceFrame | undefined {
  if (!context.sourceText) return frame;
  // The same Time cannot be donated to the dose by first combining
  // the coordinator with the suffix from the preceding procedure.
  const local = (range: TextRange) => head.end <= range.start && range.end <= endOfProcedure &&
    !frame.args.some(arg => arg.span!.start < range.end && range.start < arg.span!.end);
  const schedule = prior.head.schedule, temporal = prior.valence.temporal;
  // The recurrence and its elapsed offset can arrive together. Only
  // a dependent Repeat can take the interval here. Keep course origins
  // and any other schedule fields on their own construction.
  const single = temporal?.durations?.length === 1 ? temporal.durations[0] : undefined;
  const interval = dependentRepeat && prior.valence.relativeInterval;
  const measure = schedule?.relativeAdministrationInterval;
  const elapsed = interval && measure && single?.kind === "relative-interval" &&
    !single.selectedScope && !single.phaseOrigin && !single.treatmentOrigin &&
    (interval.relation === AdviceRelation.After || interval.relation === AdviceRelation.In) &&
    single.sourceRange.start === interval.sourceRange.start && single.sourceRange.end === interval.sourceRange.end &&
    !frame.args.some(isElapsedRepeatReference) ? interval : undefined;
  const duration = single?.kind === "duration" && !single.selectedScope && schedule?.duration && schedule.durationUnit
    ? single : elapsed;
  const recurrence = procedureRecurrence(prior, duration?.sourceRange, !!elapsed, frame);
  if (next.valence.temporal?.recurrenceRanges?.some(local) || recurrence &&
      next.valence.temporal?.durations?.some(d => d.kind === "duration" && !d.selectedScope && local(d.sourceRange)))
    return undefined;
  if (!schedule || !recurrence || !local(recurrence) || duration && !local(duration.sourceRange)) return frame;
  // An independent complement between the cadence and the coordinator
  // must have joined its own head. A partial reading cannot skip that duty.
  // An explicit Route already unified with this negative head is
  // accounted for, even when it falls between the Amount and Time.
  const route = prior.head.route;
  const represented = frame.polarity === AdvicePolarity.Negate && route?.attachmentClass === "procedure" &&
    route.sourceRanges?.some(r => r.start === head.start && r.end === head.end) ? route.sourceRanges : undefined;
  const unbound = (t: HpsgSign["tokens"][number]) => frame.span.end <= t.sourceStart &&
    t.sourceEnd <= endOfProcedure && !(recurrence.start <= t.sourceStart && t.sourceEnd <= recurrence.end) &&
    !(duration && duration.sourceRange.start <= t.sourceStart && t.sourceEnd <= duration.sourceRange.end) &&
    !represented?.some(r => frame.span.end <= r.start && r.end <= recurrence.start &&
      r.start <= t.sourceStart && t.sourceEnd <= r.end);
  if (conditionTokenSome(left.tokens, unbound) || conditionTokenSome(right.tokens, unbound)) return frame;
  const time = selectedCalendarArgument(context, frame, selectedCadenceTimeArgument(prior, recurrence, frame.args,
    context.sourceText(recurrence.start, recurrence.end)));
  const args = frame.args.slice();
  const insert = (selected: AdviceArgument, span: TextRange) => {
    const suffix = args.findIndex(argument => span.end <= argument.span!.start);
    args.splice(suffix < 0 ? args.length : suffix, 0, selected);
  };
  insert(time, recurrence);
  if (elapsed && measure) {
    const range = elapsed.sourceRange;
    const governor = conditionTokenIndex(left.tokens, t => t.sourceStart === range.start);
    const nominal = conditionInputToken(left.tokens, governor + 1)!;
    if (governor < 0 || !nominal || nominal.sourceEnd > range.end) return frame;
    const span = { start: nominal.sourceStart, end: range.end };
    insert({ role: AdviceArgumentRole.Duration, relation: elapsed.relation, quantity: measure, span,
      normalized: String(measure.value) + " " + measure.unit, text: context.sourceText(span.start, span.end) }, span);
  } else if (duration) insert(selectedCalendarArgument(context, frame, procedureDuration(schedule, duration.sourceRange,
    context.sourceText(duration.sourceRange.start, duration.sourceRange.end), duration.relation)), duration.sourceRange);
  const end = Math.max(frame.span.end, duration?.sourceRange.end ?? recurrence.end);
  return selectActionArgument(refineSelectedAction(context, frame, { args,
    span: { start: frame.span.start, end }, sourceText: context.sourceText(frame.span.start, end) }), time);
}

/** A locally timed procedure can head a complete branch of its own.
 * References and guarded imperatives retain their own antecedent domains. */
export function durationProcedure({ head, valence, cont }: HpsgSynsem): AdviceFrame | undefined {
  const frame = valence.instructionActions?.[0];
  if (!frame || valence.instructionActions?.length !== 1 || head.dose || head.method ||
      valence.prn || cont.utterance || cont.condition || cont.clinicalAdjunct || frame.polarity || frame.modality ||
      frame.force !== AdviceForce.Sequence || unmeasuredRepeat(frame) || !selectedActionLocalDuration(frame)) return;
  const scopes = cont.scopedAdministrations, guards = valence.instructionConditionAntecedents;
  if (!scopes?.length && !guards?.length) return frame;
  // One complete procedure may already carry its own predicate.
  // Both scope records must reference this exact occurrence.
  const scoped = scopes?.length === 1 && scopes[0], guard = guards?.length === 1 && guards[0];
  if (scoped && guard && !guard.alternative && guard.predicate && !head.schedule &&
      !scoped.head.method && !scoped.head.dose && !scoped.head.schedule &&
      guard.sourceEnd <= frame.span.start && guard.targetStart === frame.span.start &&
      guard.targetEnd === frame.span.end && guard.frames.length === 1 && guard.frames[0] === frame &&
      scoped.condition.frames.length === 1 && scoped.condition.frames[0] === frame) return frame;
}

/** An explicit alternative may select a complete procedure in its own
 * right. Its local Time belongs to that branch, outside the Dose domain. */
export function selectedProcedureAlternative(
  procedure: HpsgSign, other: HpsgSign, next: HpsgSynsem, endOfProcedure: number, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const prior = procedure.synsem, frame = prior.valence.instructionActions?.[0];
  const head = frame && independentProcedureHead(prior, frame, next.head, context);
  if (!frame || !head) return;
  if (!prior.head.schedule) return frame.span.end === procedure.tokens[procedure.tokens.length - 1].sourceEnd ? prior : undefined;
  const completed = procedureCadenceArgument(procedure, other, prior, next, frame, head, endOfProcedure, context);
  if (!completed || completed === frame) return;
  const selected = publishSelectedActionOccurrences(prior, prior.head.method, [completed]);
  return { ...selected, head: { ...selected.head, schedule: undefined },
    valence: { ...selected.valence, temporal: undefined } };
}

/** Until an independent measured command is selected a procedure can
 * still be the medication head, for example when a dose is supplied later. */
function coordinatedProcedureCadence(
  left: HpsgConditionInput, right: HpsgConditionInput, prior: HpsgSynsem, next: HpsgSynsem, mother: HpsgSynsem,
  context: HpsgUnificationContext, view?: PreparedRelationView
): HpsgSynsem | undefined {
  const actions = mother.valence.instructionActions;
  const alternative = mother.valence.instructionCoordinations?.[0]?.coordination === "disjunction";
  const trailing = alternative && !!prior.head.dose;
  const procedure = trailing ? next : prior, recipient = trailing ? prior : next;
  if (!actions || procedure.head.dose || procedure.head.method || procedure.valence.prn ||
      procedure.cont.clinicalAdjunct || procedure.valence.instructionConditionAntecedents?.length ||
      !recipient.head.dose?.actionBinding || !context.sourceText) return mother;
  if (alternative) {
    const point = durationProcedure(procedure);
    if (!point || left.span.start !== 0 && !independentProcedureNominal(point, context.options, true)) return mother;
  }
  const boundary = boundProcedureLink(mother, actions, false, view, alternative);
  if (!boundary) return mother;
  const frame = actions[trailing ? 1 : 0];
  const head = independentProcedureHead(procedure, frame, mother.head, context);
  if (!head) return mother;
  const end = trailing ? conditionInputToken(right.tokens, right.tokens.length - 1)!.sourceEnd : boundary.start;
  // A local Duration already closes this branch. A cadence selected
  // before the explicit disjunction belongs to the other member,
  // even when both branches have identical frequencies.
  if (alternative && (!procedure.head.schedule && (trailing ? frame.span.end === end :
        independentProcedureNominal(frame, context.options, true)) ||
      trailing && procedure.valence.temporal?.recurrenceRanges?.some(range => range.end <= boundary.start))) return undefined;
  const completed = procedureCadenceArgument(left, right, procedure, recipient, frame, head, end, context);
  if (!completed) return undefined;
  if (completed === frame) return mother;
  // An explicit disjunction between independent commands requires
  // separate alternative members. One dosage cannot carry this Time.
  if (alternative) return undefined;
  // Rebinding a selected occurrence updates every carrier, including the
  // Then endpoint. Publish that relation once with the refined Action.
  const selected = publishSelectedActionOccurrences(view ? view.materialize(mother) : mother,
    mother.head.method, [completed, actions[1]]);
  return { ...selected, head: { ...selected.head, schedule: next.head.schedule },
    valence: { ...selected.valence, temporal: next.valence.temporal } };
}

/** The actual Result argument of this administration, selected by the
 * complement after the disjunction. A connector alone cannot witness it. */
export function selectedCourseEndResult(action: AdviceFrame, link: TextRange, right: HpsgFinalizationInput) {
  const result = action.args.find(arg => arg.role === AdviceArgumentRole.Result &&
    arg.relation === AdviceRelation.Until && arg.span && arg.span.start >= link.end &&
    arg.span.end === action.span.end);
  if (!result?.span || !resultComplement(right) ||
      conditionInputToken(right.tokens, 1)?.sourceStart !== result.span.start ||
      right.synsem.valence.instructionActions?.length !== 1 ||
      !right.synsem.valence.instructionActions.some(owner =>
      selectedActionOrigin(owner) === selectedActionOrigin(action) && owner.args.indexOf(result) >= 0)) return;
  return result;
}

/** A measured limit and an Until result can bound the same administration.
 * The disjunction is between stopping criteria. A still unknown stopping
 * point cannot be replaced by the fixed duration or by a second dose. */
function selectAlternativeCourseEnd(
  left: HpsgFinalizationInput, right: HpsgFinalizationInput, s: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem {
  const marker = s.cont.coordinationMarker, link = marker?.sourceRange;
  const durations = s.valence.temporal?.durations, schedule = s.head.schedule;
  const duration = durations?.[0];
  const binding = s.head.dose?.actionBinding, action = s.valence.instructionActions?.[0];
  if (!link || marker?.implicit || marker?.coordination !== "disjunction" || !context.sourceText ||
      !duration || duration.kind !== "duration" || durations?.length !== 1 ||
      conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceStart !== link.start ||
      conditionInputToken(left.tokens, left.tokens.length - 1)!.sourceEnd !== link.end ||
      conditionInputToken(left.tokens, left.tokens.length - 2)?.sourceEnd !== duration.sourceRange.end ||
      !schedule?.duration || !schedule.durationUnit ||
      s.cont.clinicalAdjunct?.courseEnd || s.cont.utterance || !s.head.method ||
      s.head.method.headClass !== "administration" || !binding || binding.preparation || binding.administration ||
      !action || s.valence.instructionActions?.length !== 1 || action.polarity || action.modality ||
      binding.frame !== action || action.args.indexOf(binding.argument) < 0 ||
      !selectedActionOwnsMethod(action, s.head.method) || !binding.argument.span ||
      binding.argument.span.end > duration.sourceRange.start || left.span.end !== right.span.start ||
      action.span.end !== conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd) return s;
  const result = selectedCourseEndResult(action, link, right);
  if (!result?.span || !left.synsem.head.dose?.actionBinding || !left.synsem.head.schedule?.duration) return s;
  const range = { start: link.start, end: result.span.end };
  const clinicalAdjunct = mergeClinicalAdjunct(s.cont.clinicalAdjunct, {
    courseEnd: { anchor: "unresolved", description: context.sourceText(range.start, range.end) },
    localRanges: [range], evidence: [{ rule: "hpsg.cx.administration.alternative-end", kind: "course-boundary", ranges: [range] }]
  });
  return { ...s, cont: { ...s.cont, coordinationMarker: undefined, clinicalAdjunct } };
}

/** A locally authored Route on a prohibited Method is an argument of
 * that warning. An entailed default by itself has no independent wording. */
function sharedWarningRoute(
  value: HpsgSynsem, owner: AdviceFrame, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const { route, method } = value.head, source = context.sourceText!;
  const actions = value.valence.instructionActions!;
  if (!route?.sourceRange || route.productFormKey || value.valence.site ||
      frameActionDefinition(owner, context.options)?.verbRouteHint !== route.code) return value;
  const ranges = route.sourceRanges;
  const span = ranges ? ranges.length === 2 && ranges[1] : route.sourceRange;
  const directive = value.valence.instructionDirectives?.find(d => d.frame === owner);
  if (!span || !directive || directive.dependent ||
      ranges && (ranges[0].start !== directive.head.start || ranges[0].end !== directive.head.end)) return value;
  // The route may precede a Time already selected by this Method.
  let end = directive.head.end, i = 0;
  for (; i < owner.args.length; ++i) {
    const range = owner.args[i].span;
    if (!range || range.end > span.start) break;
    end = range.end;
  }
  if (end > span.start || i < owner.args.length && (owner.args[i].span?.start ?? -1) < span.end) return value;
  if (source(end, span.start).trim()) {
    // The complete governed Route must include its own preposition.
    const head = context.sourceTokens?.find(t => t.sourceStart >= end);
    if (head && head.sourceEnd <= span.start && !source(head.sourceEnd, span.start).trim() &&
        ROUTE_GOVERNORS.has(normalizeTokenLower(head))) return undefined;
    return value;
  }
  const text = source(span.start, span.end);
  const argument: AdviceArgument = { role: AdviceArgumentRole.Object, span, text,
    i18n: routeAdjunctLabels(route.code, text),
    coding: { system: SNOMED_SYSTEM, ...ROUTE_SNOMED[route.code] } };
  const frame = i === owner.args.length
    ? selectLocalActionAdjuncts(owner, [argument], span.end, source, undefined)
    : preserveSelectedActionOrigin(owner, { ...owner,
      args: [...owner.args.slice(0, i), argument, ...owner.args.slice(i)] });
  const selected = publishSelectedActionOccurrences(value, method, [...actions.slice(0, -1), frame]);
  return { ...selected, head: { ...selected.head, route: undefined } };
}

/** The final shared negative licenses local adjuncts even when its Method,
 * Event or PRN was first selected on the unsigned right daughter. */
function sharedWarningAdjuncts(
  value: HpsgSynsem, context: HpsgUnificationContext
): HpsgSynsem | undefined {
  const source = context.sourceText, { method, dose, schedule } = value.head;
  let actions = value.valence.instructionActions!;
  let owner = actions[actions.length - 1];
  if (!source || owner.polaritySource !== "shared" || owner.modality ||
      method && (method.headClass !== "procedure" || !selectedActionOwnsMethod(owner, method)) ||
      dose && (dose.attachmentClass !== "procedure" || !signedActionAmount(value, owner, dose))) return value;
  const link = selectedActionLink(value, actions[actions.length - 2], owner);
  if (!link || link.implicit) return value;
  if (value.head.route) {
    const routed = sharedWarningRoute(value, owner, context);
    if (!routed) return undefined;
    value = routed;
    actions = value.valence.instructionActions!;
    owner = actions[actions.length - 1];
  }
  const { temporal, prn } = value.valence;
  const manner = completeIndicationManner(prn), span = manner?.span;
  if (!manner || !span || value.cont.scopedAdministrations?.length || value.valence.instructionConditionAntecedents?.length)
    return value;
  const args: AdviceArgument[] = [];
  let end = owner.span.end;
  const event = value.cont.eventSelections?.length === 1 ? value.cont.eventSelections[0] : undefined;
  if (schedule) {
    const range = schedule.sourceRanges?.length === 1 && schedule.sourceRanges[0];
    if (!range || range.start < end || temporal?.constraints?.length || temporal?.durations?.length ||
        temporal?.clocks?.length || schedule.duration || schedule.durationUnit) return value;
    const anchor = schedule.when?.length === 1 && temporal?.eventAnchors?.length === 1 &&
      schedule.when[0] === temporal.eventAnchors[0].event ? temporal.eventAnchors[0] : undefined;
    if (source(end, range.start).trim()) {
      // A bare nominal cannot strand its recurrence marker between
      // the directive and the Event. Select the governed Event instead.
      const head = anchor?.bare && context.sourceTokens?.find(t => t.sourceStart >= end);
      if (head && head.sourceEnd <= range.start && !source(head.sourceEnd, range.start).trim() &&
          EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(head))) return undefined;
      return value;
    }
    if (event && anchor && signedEventTime(event) && event.source.start === range.start &&
        event.source.end === range.end)
      args.push(recurringInstructionTime(event) ?? event.timing!.arguments[0]);
    else if (!event && anchor?.bare) {
      const time = bareEventTime(anchor, source);
      if (!time) return value;
      args.push(time);
    } else if (!event && procedureRecurrence(value, undefined, false, owner))
      args.push(selectedCadenceTimeArgument(value, range, owner.args, source(range.start, range.end)));
    else return value;
    end = range.end;
  } else if (end === span.end && event?.representation === "instruction" && event.owner &&
      selectedActionOrigin(event.owner) === selectedActionOrigin(owner) &&
      event.arguments?.length === 1 && owner.args.indexOf(event.arguments[0]) >= 0 &&
      !owner.args.some(arg => arg.span && arg.span.end > event.source.end)) {
    // The original frame can span a provisional PRN. Its actual
    // selected Time is the left boundary of the remaining Manner.
    end = event.source.end;
  }
  if (end > span.start || source(end, span.start).trim()) return value;
  args.push(manner);
  const frame = selectLocalActionAdjuncts(owner, args, span.end, source, prn);
  const selected = publishSelectedActionOccurrences(value, method, [...actions.slice(0, -1), frame]);
  const retained = temporal?.doseRanges?.length ? { doseRanges: temporal.doseRanges } : undefined;
  return { ...selected, head: { ...selected.head, schedule: undefined },
    cont: event && schedule ? { ...selected.cont, eventSelections: [{ ...event, owner: frame,
      arguments: [args[0]], representation: "instruction" }] } : selected.cont,
    valence: { ...selected.valence, prn: undefined, temporal: schedule ? retained : temporal } };
}

/** A Repeat after prohibitions alone cannot inherit a positive medication.
 * Its own complete, adjacent Time or Manner remains local. This obligation
 * holds when a following independent directive has already combined. */
export function warningRepeatAdjuncts(
  value: HpsgSynsem, source?: (start: number, end: number) => string
): HpsgSynsem {
  const { instructionActions: actions, temporal, prn } = value.valence;
  const { schedule, method, dose } = value.head;
  if (!actions || actions.length < 2 || !source || !prn && !schedule && !temporal?.constraints ||
      actions[0].polarity !== AdvicePolarity.Negate) return value;
  const i = actions.findIndex(a => a.polarity !== AdvicePolarity.Negate);
  const owner = actions[i];
  if (!owner || owner.predicate.semanticClass !== "repeat" || owner.force !== AdviceForce.Sequence ||
      owner.polarity || owner.modality || actions[i - 1].span.end > owner.span.start ||
      value.valence.instructionConditionAntecedents?.some(d => d.frames.indexOf(owner) >= 0)) return value;
  const directive = value.valence.instructionDirectives?.find(d => d.frame === owner && !d.dependent);
  if (!directive) return value;
  const existing = directive.complementSource;
  const countDaughter = temporal?.constraints?.length === 1 ? temporal.constraints[0] : undefined;
  // An occurrence bound can bind directly to a previously selected Time.
  // Keep the very same constraint and its selected argument in that order.
  const attached = existing && !schedule && !prn && countDaughter?.selectedScope === "procedure" &&
    countDaughter.owner === owner && owner.args.length === 2 && owner.args[1] === countDaughter.argument &&
    countDaughter.sourceRange.end === owner.span.end && countDaughter.argument?.span?.start === countDaughter.sourceRange.start &&
    countDaughter.argument.span.end === owner.span.end && !countDaughter.argument.quantity ? countDaughter : undefined;
  if (existing && (!attached && (existing.end !== owner.span.end || owner.args.length !== 1) ||
      !isCadenceArgument(owner.args[0]) || owner.args[0].span?.start !== existing.start ||
      owner.args[0].span.end !== existing.end)) return value;

  const args: AdviceArgument[] = [];
  // A bound can close with the cadence or after that cadence has
  // already selected its owner. No independent dose or clock is consumed.
  const local = schedule && !dose && !method && (existing || !owner.args.length) ? temporal : undefined;
  const limit = attached ?? (local ? countDaughter : undefined);
  if (local && schedule) {
    const bound = local.durations?.length === 1 ? local.durations[0] : undefined;
    const ranges = schedule.sourceRanges;
    if (!ranges?.length) return value;
    if (limit && (limit.owner || limit.selectedScope || limit.argument?.role !== AdviceArgumentRole.Time ||
        limit.sourceRange.start !== limit.argument.span?.start || limit.sourceRange.end !== limit.argument.span.end ||
        schedule.count === undefined && schedule.countMax === undefined ||
        limit.value.count !== schedule.count || limit.value.countMax !== schedule.countMax)) return value;
    if (bound && (bound.kind !== "duration" || bound.selectedScope || bound.followsCourse ||
        bound.phaseOrigin || bound.treatmentOrigin || !schedule.duration || !schedule.durationUnit)) return value;
    const suffix = (limit ?? bound)?.sourceRange;
    if (suffix && (ranges[ranges.length - 1].start !== suffix.start ||
        ranges[ranges.length - 1].end !== suffix.end)) return value;
    if (existing) {
      if (!suffix || ranges.length !== 1 || Object.keys(schedule).some(key =>
          schedule[key as keyof HpsgScheduleFeature] !== undefined &&
          key !== "sourceRanges" && key !== "attachmentClass" &&
          (limit ? key !== "count" && key !== "countMax" :
            key !== "duration" && key !== "durationMax" && key !== "durationUnit" && key !== "durationComparator")) ||
          Object.keys(local).some(k => k !== (limit ? "constraints" : "durations") &&
            local[k as keyof typeof local] !== undefined)) return value;
    } else {
      const calendar = limit ? { ...value,
        head: { ...value.head, schedule: { ...schedule, count: undefined, countMax: undefined,
          attachmentClass: undefined, sourceRanges: ranges.slice(0, -1) } },
        valence: { ...value.valence, temporal: { ...local, constraints: undefined } } } : value;
      const range = procedureRecurrence(calendar, bound?.sourceRange);
      if (!range) return value;
      args.push(selectedCadenceTimeArgument(value, range, owner.args, source(range.start, range.end)));
    }
    if (bound) args.push(procedureDuration(schedule, bound.sourceRange,
      source(bound.sourceRange.start, bound.sourceRange.end), bound.relation));
  }
  let occurrence: AdviceArgument | undefined;
  if (limit?.argument) {
    const count = limit.value.count ?? limit.value.countMax;
    if (!count || limit.value.count && limit.value.countMax || limit.argument.role !== AdviceArgumentRole.Time ||
        limit.argument.quantity || limit.argument.coding || !limit.argument.authoredPhrase) return value;
    const maximum = limit.value.countMax !== undefined;
    const i18n = occurrenceCountLabels(count, maximum ? "maximum" : "bounded");
    occurrence = { ...limit.argument, i18n, normalized: i18n.en,
      quantity: maximum ? { value: count, comparator: "<=" } : { value: count } };
    args.push(occurrence);
  }
  const indication = prn?.sourceRange;
  const lexical = prn?.enabled && !prn.conditional && prn.instructionArguments?.length === 1
    ? prn.instructionArguments[0] : undefined;
  const manner = lexical?.role === AdviceArgumentRole.Manner && indication &&
    lexical.span?.start === indication.start && lexical.span.end === indication.end ? lexical : undefined;
  if (manner) args.push(manner);
  if (!args.length) return value;
  // A lexical Condition and an explicit PRN can license exactly the
  // same phrase. Keep the complete qualified Manner only once.
  const covered = manner && indication && owner.args[0]?.role === AdviceArgumentRole.Condition &&
    owner.args[0].span?.start === indication.start && owner.span.end === indication.end &&
    owner.args.every(a => !!a.span && indication.start <= a.span.start && a.span.end <= indication.end);
  if (owner.args.length && !covered && !existing) return value;
  let end = existing?.end ?? directive.head.end;
  for (const arg of args) {
    if (!arg.span || end > arg.span.start || source(end, arg.span.start).trim()) return value;
    end = arg.span.end;
  }
  if (actions[i + 1] && end > actions[i + 1].span.start ||
      method && (!method.sourceRange || method.sourceRange.start < end) ||
      dose && (dose.actionBinding?.argument.span?.start ?? -1) < end) return value;
  const head = covered || attached ? preserveSelectedActionOrigin(owner, { ...owner,
    args: attached ? owner.args.slice(0, -1) : [],
    span: { start: owner.span.start, end: existing?.end ?? directive.head.end } }) : owner;
  const completed = selectLocalActionAdjuncts(head, args, end, source, manner ? prn : undefined);
  const selected = publishSelectedActionOccurrences(value, method, actions.map(a => a === owner ? completed : a));
  const complementSource = { start: existing?.start ?? args[0].span!.start, end };
  return { ...selected, head: local ? { ...selected.head, schedule: undefined } : selected.head,
    valence: { ...selected.valence, temporal: limit ?
      { ...(attached ? temporal : undefined), constraints: [{ ...limit, argument: occurrence,
        owner: completed, selectedScope: "procedure" }] } : local ? undefined : temporal,
      prn: manner ? undefined : prn,
      instructionDirectives: selected.valence.instructionDirectives?.map(d =>
        d.frame === completed ? { ...d, complementSource } : d) } };
}

/** A procedure can own a count or position across whitespace or one
 * intervening need marker. A negative cadence owns the next weekday
 * until a token intervenes, or across a licensed coordination interval.
 * Sweep the source once. At a common start the shortest weekday is
 * sufficient to witness containment, as is the furthest eligible end. */
export function displacedProcedureSchedule(
  left: Pick<HpsgConditionInput, "tokens">, right: Pick<HpsgConditionInput, "tokens">, synsem: HpsgSynsem,
  context: Pick<HpsgUnificationContext, "sourceText" | "options">
): boolean {
  const { instructionActions: actions, temporal } = synsem.valence;
  if (!actions?.length || !temporal?.constraints?.length && !temporal?.clocks?.length) return false;
  const COUNT = 1, POSITION = 2;
  type Boundary = {
    procedure?: number;
    count?: boolean;
    clock?: boolean;
    governor?: Boundary;
    governed?: boolean;
    through?: Boundary[];
    guarded?: number;
    negative?: boolean;
    tokenStart?: number;
    until?: number;
    weekdayEnd?: number;
  };
  let entries: Map<number, Boundary> | undefined;
  let first = Infinity, last = -1;
  function at(position: number) {
    const table = entries ??= new Map<number, Boundary>();
    let point = table.get(position);
    if (!point) {
      table.set(position, point = {});
      first = Math.min(first, position);
    }
    return point;
  }
  let counts = false, weekdays = false;
  for (const day of temporal.constraints ?? []) {
    if (day.owner || day.selectedScope) continue;
    const { start, end } = day.sourceRange;
    if (!day.argument && day.value.count && context.sourceText) {
      counts = true;
      at(start).count = true;
      last = Math.max(last, start);
    }
    if (day.value.dayOfWeek?.length) {
      weekdays = true;
      const point = at(start);
      point.weekdayEnd = Math.min(end, point.weekdayEnd ?? Infinity);
      last = Math.max(last, start);
    }
  }
  let positions = weekdays;
  if (context.sourceText && temporal.clocks) for (const clock of temporal.clocks) {
    if (clock.owner || clock.relation) continue;
    positions = true;
    at(clock.sourceRange.start).clock = true;
    last = Math.max(last, clock.sourceRange.start);
  }
  if (!entries) return false;
  let procedure = false;
  const negative = weekdays ? new Set<AdviceFrame>() : undefined;
  for (const frame of actions) {
    const end = frame.span.end;
    if (end > last) continue;
    if (context.sourceText && procedureObjectHead(frame)) {
      // A selected cadence closes its count slot but still takes a
      // weekday or clock. Preserve both licences at shared boundaries.
      const count = counts && independentProcedureNominal(frame, context.options);
      const position = positions && independentProcedureNominal(frame, context.options, true);
      if (count || position) {
        procedure = true;
        const point = at(end);
        point.procedure = (point.procedure ?? 0) | (count ? COUNT : 0) | (position ? POSITION : 0);
      }
    }
    if (negative && frame.polarity === AdvicePolarity.Negate && frame.args.some(isCadenceArgument)) {
      negative.add(frame);
      at(end).negative = true;
    }
  }
  if (!procedure && !negative?.size) return false;
  if (procedure) {
    const prn = synsem.valence.prn?.sourceRange;
    if (prn && prn.end <= last) (at(prn.start).through ??= []).push(at(prn.end));
    for (const guard of synsem.valence.instructionConditionAntecedents ?? []) {
      if (guard.sourceEnd <= last) (at(guard.sourceStart).through ??= []).push(at(guard.sourceEnd));
    }
  }
  if (negative?.size || procedure && positions) {
    const cursor = new SourceCursor(joinedTokens(left.tokens, right.tokens));
    for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
      if (token.sourceEnd > last) continue;
      if (negative?.size) {
        const point = at(token.sourceEnd);
        point.tokenStart = Math.max(point.tokenStart ?? -1, token.sourceStart);
      }
      // The same lexical governor may compose with either daughter.
      if (procedure && token.eventAdjunctParticle) {
        const word = normalizeTokenLower(token);
        if (resolveAdviceRelationSurface(word) === AdviceRelation.On ||
            EVERY_INTERVAL_TOKENS_DATA.has(word) || CLOCK_LEAD_TOKENS.has(word))
          at(token.sourceStart).governor = at(token.sourceEnd);
      }
    }
  }
  if (negative?.size) {
    const dated = new Set<AdviceFrame>();
    for (const frame of negative) if (frame.args.some(arg => arg.role === AdviceArgumentRole.Time &&
        arg.relation === AdviceRelation.On && arg.span?.end === frame.span.end)) dated.add(frame);
    for (const edge of synsem.valence.instructionCoordinations ?? []) {
      if (edge.implicit || !negative.has(edge.left)) continue;
      const end = edge.left.span.end, marker = edge.sourceRange;
      const point = at(end);
      point.until = Math.max(point.until ?? -1, marker.start);
      if (marker.end > last || !dated.has(edge.left) ||
          selectedActionOccurrences(actions).current(edge.right)?.polarity !== AdvicePolarity.Negate) continue;
      const after = at(Math.max(end, marker.end));
      after.until = Math.max(after.until ?? -1, edge.right.span.start);
    }
  }
  let direct = 0, guarded = 0, governed = false, previous = first;
  let latest = -1, token = -1, until = -1;
  for (let pos = first; pos <= last; pos++) {
    const point = entries.get(pos);
    if (!point) continue;
    if ((direct || guarded || governed) && context.sourceText!(previous, pos).trim()) {
      direct = guarded = 0;
      governed = false;
    }
    previous = pos;
    direct |= point.procedure ?? 0;
    // A marker can bridge only a directly adjacent procedure. Another
    // marker reached through that bridge cannot extend it again.
    if (direct && point.through) for (const target of point.through)
      target.guarded = (target.guarded ?? 0) | direct;
    guarded |= point.guarded ?? 0;
    const open = direct | guarded;
    if (point.count && (open & COUNT)) return true;
    if (point.governor && (open & POSITION)) point.governor.governed = true;
    if (point.governed) governed = true;
    if ((point.clock || point.weekdayEnd !== undefined) && (governed || open & POSITION)) return true;
    if (point.negative) latest = pos;
    token = Math.max(token, point.tokenStart ?? -1);
    until = Math.max(until, point.until ?? -1);
    if (point.weekdayEnd !== undefined && (latest > token || point.weekdayEnd <= until)) return true;
  }
  return false;
}

export function finalizeCombinedSynsem(
  left: HpsgFinalizationInput,
  right: HpsgFinalizationInput,
  target: HpsgConditionInput,
  nonHead: HpsgConditionInput,
  selectedConstruction: SelectedConstruction,
  prepared: PreparedCombineDaughters,
  synsem: HpsgSynsem,
  context: HpsgUnificationContext,
  acceptMother: HpsgMotherAcceptance | undefined,
  completeSourceLimit: number | undefined,
  selectedCondition = nonHead.synsem.cont.condition
): FinalizedCombinedSynsem | undefined {
  const operation = selectedConstruction.construction.operation;
  const { selectedLeft, selectedRight } = prepared;
  if (operation === "unify" && left.synsem.valence.instructionConditionAntecedents &&
      (right.type === "route-sign" || right.type === "schedule-sign" || right.type === "site-sign" ||
       right.synsem.cont.eventSelections?.length))
    synsem = completeGuardedAdministrationTarget(left, right, synsem);
  if (synsem.cont.scopeClosed && context.sourceText) {
    if (operation === "scope" && (target.synsem.head.schedule || synsem.head.schedule))
      synsem = selectScopedAdviceCadence(synsem, context.sourceText, target.synsem.head.schedule ? target.synsem : synsem);
    else if (operation === "unify" && right.type === "schedule-sign" && synsem.head.schedule)
      synsem = selectScopedAdviceCadence(synsem, context.sourceText);
  }
  if (operation === "unify" && synsem.head.dose?.actionBinding?.preparation === "amount" &&
      synsem.valence.temporal?.clocks?.length)
    synsem = completePreparedMaterialClock(left, right, synsem, context.sourceText);
  if (synsem.head.dose?.actionBinding?.administration && synsem.valence.site &&
      (synsem.valence.prn || synsem.valence.temporal?.clocks?.length))
    synsem = selectPreparedApplicationSite(synsem, context.sourceTokens);
  if (operation === "unify" && synsem.cont.eventSelections?.length && synsem.head.schedule?.when?.length &&
      !selectedEventImmediacyCompatible(left, right, synsem)) return undefined;
  if (operation === "unify" && synsem.cont.coordinationMarker?.coordination === "disjunction" && synsem.head.schedule?.duration)
    synsem = selectAlternativeCourseEnd(left, right, synsem, context);
  if (operation === "unify" && synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Until)
    synsem = selectTerminalTimeArgument(left, right, synsem, context.sourceText, context.sourceTokens);
  // The indication and the scheduled Repeat select one another.
  // A single earlier Dose cannot realize that pair in any bracketing.
  const repeatIndication = synsem.valence.prn?.sourceRange;
  if (repeatIndication && synsem.valence.instructionActions?.[1]) {
    const actions = synsem.valence.instructionActions, last = actions[actions.length - 1];
    const amount = synsem.head.dose?.actionBinding?.argument.span;
    if (amount && amount.end <= last.span.start &&
        indicatedScheduledRepeat(synsem, last, repeatIndication.start, context.options)) return;
  }
  if ((operation === "unify" || operation === "coordinate-actions") &&
      (synsem.valence.instructionActions?.[1]?.predicate.semanticClass === "repeat" ||
        synsem.valence.instructionActions?.[0]?.predicate.semanticClass === "repeat")) {
    const selected = dependentRepeatAmount(left, right, synsem, context);
    if (!selected) return undefined;
    synsem = selected;
  }
  // Ordinary unification already merged these exact source relations. Reuse
  // that immutable content when daughter selection left both relation lists
  // unchanged; specialized constructions still compose from their daughters.
  let inheritedRelations = operation === "scope"
    ? conditionRelationContent(nonHead, target, synsem, context, selectedCondition)
    : operation === "unify" &&
    selectedConstruction.motherType !== "site-coordination-phrase" &&
    selectedLeft.cont.instructionRelations === left.synsem.cont.instructionRelations &&
    selectedRight.cont.instructionRelations === right.synsem.cont.instructionRelations &&
    selectedLeft.cont.instructionRelationMarkers === left.synsem.cont.instructionRelationMarkers &&
    selectedRight.cont.instructionRelationMarkers === right.synsem.cont.instructionRelationMarkers
    ? synsem.cont : undefined;
  if (operation === "unify" && selectedLeft.valence.prn && selectedRight.head.dose &&
      synsem.cont.instructionRelationMarkers?.length)
    inheritedRelations = indicatedAdministrationContent(left, right, synsem, context, inheritedRelations);
  if (synsem.valence.instructionActions?.length &&
      (synsem.valence.instructionDirectives?.length || synsem.valence.instructions?.length)) {
    synsem = completeDirectiveArguments(left, right, synsem, context);
  }
  const relationLeft = prepared.hasRelationOverride
    ? selectedRelationSource(left, selectedLeft) : left;
  const relationRight = prepared.hasRelationOverride
    ? selectedRelationSource(right, selectedRight) : right;
  if (selectedConstruction.construction.kind === "procedure-sequence" ||
      relationLeft.synsem.head.dose && relationLeft.synsem.head.schedule?.when?.[0] === EventTiming.Immediate &&
      (relationRight.synsem.cont.scopedAdministrations?.length === 1 ||
       !relationLeft.synsem.head.method && synsem.valence.instructionActions?.length === 1 &&
       synsem.valence.instructionActions[0].predicate.semanticClass === "repeat" ||
       relationLeft.synsem.head.dose.actionBinding && relationRight.synsem.valence.instructionActions?.length === 1 &&
       relationRight.synsem.valence.instructionActions[0].predicate.semanticClass === "repeat")) {
    const completed = completeImplicitProcedureSequence(relationLeft, relationRight, synsem, inheritedRelations);
    if (completed !== synsem) {
      synsem = completed;
      inheritedRelations = synsem.cont;
    }
  }
  let hasRelationWork = Boolean(
    relationLeft.synsem.cont.instructionRelationMarkers?.length ||
    relationRight.synsem.cont.instructionRelationMarkers?.length ||
    relationLeft.synsem.cont.instructionRelations?.length ||
    relationRight.synsem.cont.instructionRelations?.length ||
    inheritedRelations?.instructionRelations?.length ||
    inheritedRelations?.instructionRelationMarkers?.length
  );
  if (!hasRelationWork && synsem.cont.eventSelections?.length) {
    const evs = synsem.cont.eventSelections;
    for (let i = 0; i < evs.length && !hasRelationWork; i++) {
      const ev = evs[i];
      if (!ev.owner) continue;
      for (let j = 0; j < ev.daughters.length; j++) {
        if (ev.daughters[j].nominal.action || ev.daughters[j].nominal.administrationRange) {
          hasRelationWork = true;
          break;
        }
      }
    }
  }
  let relationView: Exclude<ReturnType<typeof prepareInstructionRelationView>, null>;
  if (hasRelationWork) {
    const preparedRelations = prepareInstructionRelationView(relationLeft, relationRight, synsem, inheritedRelations);
    if (preparedRelations === null) return undefined;
    relationView = acceptMother?.nativeInstructionRelations &&
      operation === "unify" &&
      !synsem.valence.instructionConditionAntecedents?.length ? preparedRelations : undefined;
    const composedSynsem = relationView ? synsem : preparedRelations ? preparedRelations.materialize(synsem)
      : composeInstructionRelations(relationLeft, relationRight, synsem, inheritedRelations);
    if (!composedSynsem) return undefined;
    synsem = composedSynsem;
  }
  // A retained treatment keeps its Method. A later local procedure
  // cannot take the Site owner's Event or its explicit Route across
  // the selected end of the retention interval.
  const locus = synsem.valence.site;
  if (hasRelationWork && locus?.actionOwner && locus.attachmentClass === "procedure" &&
      !locus.administrationOwner && !synsem.head.dose && synsem.head.method?.procedureHead &&
      !synsem.head.schedule && !synsem.valence.instructionCondition && !synsem.valence.prn) {
    const owner = locus.actionOwner, method = synsem.head.method;
    const route = synsem.head.route?.sourceRange;
    if (method.sourceRange && owner.span.end <= method.sourceRange.start &&
        owner.force === AdviceForce.Sequence && !owner.modality && !owner.polarity &&
        (route && owner.span.start < route.start && route.end <= owner.span.end ||
         synsem.cont.eventSelections?.some(event => event.owner && event.timing?.schedule.when?.length &&
           selectedActionOrigin(event.owner) === selectedActionOrigin(owner))) &&
        frameActionDefinition(owner, context.options)?.primaryAdministrationHead) {
      const links = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
      for (let i = 0; i < links; i++) {
        const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
        const prior = edge?.from.action, target = edge?.to.action;
        if (edge?.kind !== AdviceRelation.Then || !prior || !target ||
            prior.predicate.semanticClass !== "retain" || owner.span.end > prior.span.start ||
            prior.force !== AdviceForce.Sequence || prior.polarity || prior.modality ||
            !prior.args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.span &&
              (arg.quantity || arg.conceptId)) ||
            target.force !== AdviceForce.Sequence || target.polarity || target.modality ||
            !selectedActionOwnsMethod(target, method)) continue;
        if (target.args.every(arg => arg.role === AdviceArgumentRole.Manner ||
            arg.role === AdviceArgumentRole.Time && synsem.cont.eventSelections?.some(event =>
              event.owner && event.representation === "instruction" &&
              selectedActionOrigin(event.owner) === selectedActionOrigin(target)))) return undefined;
      }
    }
  }
  const temporal = synsem.valence.temporal;
  if (temporal?.constraints && context.sourceTokens &&
      displacedMeasuredWindow(synsem, context.sourceTokens)) return undefined;
  // A withholding argument owns its entire clock position. A bare
  // numeral inside that same selected argument has no second license
  // as an elliptical Dose, irrespective of the order of composition.
  if (synsem.valence.instructionWithholding && temporal?.doseRanges && synsem.head.dose &&
      !synsem.head.dose.unit && !synsem.head.dose.actionBinding && !synsem.head.dose.defaulted &&
      synsem.head.dose.attachmentClass !== "procedure") {
    for (const member of synsem.valence.instructionWithholding) {
      if (member.requiresNegation || !synsem.valence.instructionActions?.some(action =>
          selectedActionOrigin(member.frame) === selectedActionOrigin(action))) continue;
      for (const arg of member.frame.args) {
        const span = arg.span;
        if (!span || !(arg.role === AdviceArgumentRole.Time && member.target.clockWindow ||
            arg.role === AdviceArgumentRole.Object && arg.conceptId === "medication-dose")) continue;
        for (const range of temporal.doseRanges) {
          if (span.start <= range.start && range.end <= span.end &&
              (span.start !== range.start || span.end !== range.end)) return undefined;
        }
      }
    }
  }
  // A preposed procedure cannot select a Clock across its own
  // Before/After complement. Require the selected anonymous Amount
  // endpoint and the same Action owner, not just surface word order.
  if (hasRelationWork && temporal?.clocks?.length && temporal.doseRanges?.length === 1 &&
      synsem.head.dose && !synsem.head.dose.actionBinding && !synsem.head.dose.defaulted &&
      synsem.head.dose.attachmentClass !== "procedure") {
    const amount = temporal.doseRanges[0];
    for (const clock of temporal.clocks) {
      if (!clock.owner || clock.selectedScope !== "procedure" || clock.relation ||
          clock.sourceRange.start < amount.end) continue;
      const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
      for (let i = 0; i < count; i++) {
        const link = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
        if (!link || link.implicit || !link.to.administration || !link.from.action ||
            link.kind !== AdviceRelation.Before && link.kind !== AdviceRelation.After ||
            link.to.sourceRange.start !== amount.start || link.to.sourceRange.end !== amount.end ||
            link.sourceRange.end > amount.start || link.from.action.span.start >= link.sourceRange.start) continue;
        if (selectedActionOrigin(link.from.action) === selectedActionOrigin(clock.owner)) return undefined;
      }
    }
  }
  // Close the earlier procedure before composing an independently
  // measured successor. Both bracketings see the same actual relation.
  if (left.span.start === 0 && synsem.valence.prn?.sourceRange &&
      synsem.head.method?.headClass === "administration" && !synsem.head.method.procedureHead &&
      synsem.head.dose?.actionBinding && !synsem.head.dose.defaulted &&
      synsem.head.dose.attachmentClass !== "procedure") {
    const binding = synsem.head.dose.actionBinding;
    const recipient = selectedActionOrigin(binding.administration ?? binding.frame);
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let i = 0; i < count; i++) {
      const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
      if (edge?.implicit && edge.kind === AdviceRelation.Then && edge.from.action && edge.to.action &&
          edge.from.action.span.start === conditionInputToken(left.tokens, 0)?.sourceStart &&
          selectedActionOrigin(edge.to.action) === recipient && selectedActionOwnsMethod(edge.to.action, synsem.head.method) &&
          synsem.valence.prn.sourceRange.end <= edge.sourceRange.start &&
          edge.sourceRange.end <= edge.to.sourceRange.start &&
          directProcedureIndication(edge.from.action, synsem.valence,
            canPlanNativeUnification(context) ? context.sourceText : undefined)) return undefined;
    }
  }
  // The actions connected by an explicit Then cannot also share the OR
  // between Clock complements preceding that same sequence boundary.
  if (operation === "coordinate-actions" && synsem.valence.temporal?.clocks?.length &&
      synsem.valence.instructionCoordinations?.length) {
    const points = synsem.valence.temporal.clocks;
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let i = 0; i < count; i++) {
      const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
      if (edge?.kind !== AdviceRelation.Then || edge.implicit || !edge.from.action || !edge.to.action) continue;
      for (const choice of synsem.valence.instructionCoordinations) {
        const link = choice.sourceRange;
        if (choice.coordination === "disjunction" && link &&
            selectedActionOrigin(edge.from.action) === selectedActionOrigin(choice.left) &&
            selectedActionOrigin(edge.to.action) === selectedActionOrigin(choice.right) &&
            points.some(p => p.sourceRange.end <= link.start &&
              (p.relation === AdviceRelation.Before || p.relation === AdviceRelation.After)) &&
            points.some(p => link.end <= p.sourceRange.start && p.sourceRange.end <= edge.sourceRange.start))
          return undefined;
      }
    }
  }
  // A timed medication pronoun following the very same measured Action
  // on an implicit sequence needs the reference Method reading. Reject only
  // the unbound procedure alternative. Explicit sequences retain their scope.
  if (selectedConstruction.construction.kind === "procedure-sequence") {
    if (lostGuardedAdministration(synsem)) return undefined;
    const dose = synsem.head.dose, binding = dose?.actionBinding;
    const actions = synsem.valence.instructionActions;
    if (binding && !binding.preparation && !binding.administration && !dose?.defaulted &&
        dose?.attachmentClass !== "procedure" && actions?.length === 2 &&
        binding.frame.force === AdviceForce.Sequence && binding.frame.polarity !== AdvicePolarity.Negate &&
        binding.frame.args.indexOf(binding.argument) >= 0 && actions.indexOf(binding.frame) >= 0) {
      const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
      for (let index = 0; index < count; index++) {
        const relation = relationView ? relationView.relationAtSlot(index) : synsem.cont.instructionRelations![index];
        if (relation?.kind !== AdviceRelation.Then || !relation.implicit || relation.from.action !== binding.frame) continue;
        const target = relation.to.action;
        if (target?.predicate.semanticClass !== "ingest" || target === binding.frame || actions.indexOf(target) < 0 ||
            target.force !== AdviceForce.Sequence || target.polarity === AdvicePolarity.Negate || target.modality ||
            target.args.length !== 2) continue;
        const first = target.args[0], second = target.args[1];
        if (first.role === AdviceArgumentRole.Time && registeredMedicationMaterialReference(second) ||
            second.role === AdviceArgumentRole.Time && registeredMedicationMaterialReference(first)) return undefined;
      }
    }
  }
  // A guard between the selected delimiter and its consequent cannot
  // also close on the prior dose. Otherwise the interval of a Repeat or
  // a recipient directive can become a standing prescription or delay.
  const indication = left.synsem.valence.prn?.sourceRange;
  const guards = left.synsem.valence.instructionConditionAntecedents;
  const next = guards?.length ? right.synsem.valence.instructionActions?.[0] : undefined;
  if (guards && next && next.polarity !== AdvicePolarity.Negate &&
      (next.predicate.semanticClass === "repeat" ||
       next.predicate.semanticClass === "administration" && guards.some(guard =>
         guard.frames.length === 1 && guard.frames[0].predicate.semanticClass === "observe") ||
       right.synsem.valence.instructionDirectives?.some(d =>
        d.directObjectCategory === "recipient" && selectedActionOrigin(d.frame) === selectedActionOrigin(next) &&
        hasNeedRecipient(next)))) {
    if (conditionInputToken(right.tokens, 0)?.sourceStart === next.span.start) {
      const end = conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd;
      if (end !== undefined && endsInImmediateDoseGuard(left.synsem, end)) return undefined;
    }
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let i = 0; i < count; i++) {
      const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
      if (!edge?.implicit || edge.kind !== AdviceRelation.Then ||
          !edge.to.action || selectedActionOrigin(edge.to.action) !== selectedActionOrigin(next) ||
          edge.from.sourceRange.end > edge.sourceRange.start) continue;
      // The delimiter may be attached to either daughter. A comma
      // introducing the consequent still belongs to the adjacent IF.
      const last = conditionInputToken(left.tokens, left.tokens.length - 1)!, first = conditionInputToken(right.tokens, 0)!;
      const marker = last?.sourceStart === edge.sourceRange.start ? last : first;
      if (next.predicate.semanticClass === "repeat" && marker?.original === "," &&
          marker.sourceStart === edge.sourceRange.start && marker.sourceEnd === edge.sourceRange.end &&
          (marker === last ? first : conditionInputToken(right.tokens, 1)!)?.sourceStart === next.span.start) {
        const end = marker === last
          ? conditionInputToken(left.tokens, left.tokens.length - 2)?.sourceEnd : last?.sourceEnd;
        if (end !== undefined && endsInImmediateDoseGuard(left.synsem, end)) return undefined;
      }
      for (const guard of guards) {
        if (guard.relation !== AdviceRelation.If || guard.targetEnd > guard.sourceStart ||
            guard.sourceStart < edge.sourceRange.end || guard.sourceEnd > edge.to.sourceRange.start) continue;
        if (indication && guard.prnReading && guard.sourceStart === indication.start &&
            guard.sourceEnd === indication.end && ownsAdministrationAmount(left, edge.from)) return undefined;
        if (edge.from.action && guard.frames.length === 1 &&
            selectedActionOrigin(guard.frames[0]) === selectedActionOrigin(edge.from.action)) return undefined;
      }
    }
  }
  // An earlier preparation must not supply its own internal recurrence
  // to a separately measured, independently timed recipient. Nor may that
  // preparation lift the recipient's Time back across the signed sequence.
  const prepTiming = synsem.valence.temporal;
  if (synsem.head.dose && !synsem.head.dose.defaulted && prepTiming?.recurrenceRanges?.length &&
      synsem.valence.instructionAmounts?.length && synsem.head.schedule) {
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let i = 0; i < count; i++) {
      const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
      if (!edge || edge.implicit || edge.kind !== AdviceRelation.Then || !edge.from.action ||
          !ownsSelectedAmount(synsem, edge.to)) continue;
      const owner = edge.from.action;
      const amount = edge.to.administration ? edge.to.sourceRange : synsem.head.dose.actionBinding?.argument.span;
      if (!amount || edge.sourceRange.end > amount.start || owner.polarity || owner.modality ||
          !synsem.valence.instructionAmounts.some(({ dose }) => dose.actionBinding?.frame === owner &&
            intrinsicPreparationAmount(dose))) continue;
      if (!prepTiming.recurrenceRanges.some(range => range.end <= edge.sourceRange.start &&
          internalPreparationCadence(owner, range))) continue;
      if (prepTiming.clocks?.some(clock => amount.end <= clock.sourceRange.start) ||
          prepTiming.eventAnchors?.some(event => amount.end <= event.sourceRange.start) ||
          owner.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span && amount.end <= arg.span.start))
        return undefined;
    }
  }
  synsem = completeSelectedProcedureCoordination(left, right, synsem, relationView);
  // A coordinated Site needs its own recipient. A procedure's bound
  // ingredient cannot be that recipient across the explicit connector.
  // A route hint on this same Site is not an independent Route.
  // Keep Sites governed by an actual application, transfer or Method.
  if (synsem.valence.site && synsem.head.dose?.attachmentClass === "procedure" &&
      !synsem.head.method) {
    const site = synsem.valence.site, binding = synsem.head.dose.actionBinding, route = synsem.head.route;
    const link = selectedLeft.cont.coordinationMarker ?? selectedRight.cont.coordinationMarker;
    if (binding?.preparation && !binding.administration && site.range && !site.actionOwner &&
        !site.administrationOwner && !site.destination && site.attachmentClass !== "procedure" &&
        link?.sourceRange && !link.implicit && binding.frame.span.end <= link.sourceRange.start &&
        link.sourceRange.end <= site.range.start &&
        (!route || route.code === site.routeHint && route.sourceRange?.start === site.range.start &&
          route.sourceRange.end === site.range.end)) return undefined;
  }
  if ((operation === "coordinate-actions" || selectedConstruction.construction.kind === "procedure-sequence") &&
      (synsem.valence.temporal?.independentCadence && selectedRight.head.dose?.actionBinding ||
       (selectedLeft.head.dose?.actionBinding || selectedRight.head.dose?.actionBinding) &&
       synsem.valence.instructionCoordinations?.[0]?.coordination === "disjunction")) {
    const selected = coordinatedProcedureCadence(left, right, selectedLeft, selectedRight, synsem, context, relationView);
    if (!selected) return undefined;
    if (selected !== synsem) relationView = undefined;
    synsem = selected;
  }
  if (synsem.cont.scopedAdministrations?.length && synsem.cont.eventSelections?.length)
    synsem = extendGuardedEvent(synsem, context);
  // A postfix indication provisionally bound on an affirmative daughter
  // cannot survive as an independent PRN after the same occurrence acquires
  // shared negation. The predicate closes on the signed coordination.
  const boundIndication = synsem.valence.prn?.sourceRange;
  if (boundIndication && synsem.valence.instructionConditionAntecedents?.length) {
    const owner = sharedProhibitionAmount(synsem);
    if (owner && synsem.valence.instructionConditionAntecedents.some(guard =>
        guard.prnReading && guard.targetEnd <= guard.sourceStart &&
        guard.sourceStart === boundIndication.start && guard.sourceEnd === boundIndication.end &&
        guard.frames.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(owner)))) return undefined;
  }
  // The right directive can inherit its negative solely from the
  // selected coordination. Its recurrence may attach before or after
  // that boundary, but neither order licenses a positive Dose.
  const signed = synsem.valence.instructionActions;
  if (signed && signed.length > 1 && signed[0].polarity === AdvicePolarity.Negate) {
    // A PRN on a warning cannot cross a sentence boundary to become
    // a preposed indication of an independent, affirmative Method.
    const indication = synsem.valence.prn?.sourceRange;
    if (indication && !synsem.valence.prn?.conditional) {
      for (let i = 1; i < signed.length; i++) {
        const before = signed[i - 1], after = signed[i];
        if (before.polaritySource === "shared" && before.polarity === AdvicePolarity.Negate &&
            before.span.end <= indication.start && after.polarity !== AdvicePolarity.Negate &&
            indication.end <= after.span.start && (sentenceBoundaryBetween(left, indication.end, after.span.start) ||
              sentenceBoundaryBetween(right, indication.end, after.span.start))) return undefined;
      }
    }
    // A trailing predicate on these warnings cannot take their own
    // time as an independent medication schedule.
    const last = signed[signed.length - 1];
    if (last.polaritySource === "shared" && signed.every(f => f.polarity === AdvicePolarity.Negate) &&
        synsem.cont.scopedAdministrations?.some(({ condition, head }) =>
          !head.dose && head.schedule?.sourceRanges?.length === 1 &&
          condition.targetEnd <= condition.sourceStart && condition.frames.length === signed.length &&
          condition.frames.every((frame, i) => selectedActionOrigin(frame) === selectedActionOrigin(signed[i])) &&
          last.span.end <= head.schedule.sourceRanges[0].start && condition.targetEnd === head.schedule.sourceRanges[0].end))
      return undefined;
  }
  const signedCadence = signed && signed.length > 1 && selectedRight.valence.temporal?.independentCadence &&
    // An earlier warning's selected Activity is already bound to
    // that occurrence. It cannot consume the next warning's cadence.
    (!selectedLeft.head.schedule || !synsem.head.dose && !synsem.valence.prn &&
      !synsem.cont.condition && !synsem.cont.scopedAdministrations?.length &&
      signed[signed.length - 1].polaritySource === "shared" &&
      selectedLeft.valence.instructionActions?.some(frame => frame.polarity === AdvicePolarity.Negate &&
        selectedActionOrigin(frame) !== selectedActionOrigin(signed[signed.length - 1]) &&
        nestedProcedureTiming(selectedLeft, frame))) &&
    synsem.head.schedule && (!synsem.head.dose || synsem.head.dose.attachmentClass === "procedure") &&
    signed.every(frame => frame.polarity === AdvicePolarity.Negate);
  // A predicate already closed on the complete prohibition cannot
  // expose a new administration for its following cadence. The cadence
  // must first fill the directive's Time, then the predicate can close.
  if (signedCadence && synsem.cont.scopedAdministrations?.some(({ condition }) =>
      condition.frames.length === signed.length && condition.frames.every((frame, i) =>
        selectedActionOrigin(frame) === selectedActionOrigin(signed[i])))) return undefined;
  if (signedCadence && !synsem.valence.prn &&
      !synsem.cont.condition && !synsem.cont.scopedAdministrations?.length) {
    const owner = signed[signed.length - 1];
    const link = selectedActionLink(synsem, signed[signed.length - 2], owner);
    // A nonfinite list member that actually owns a measured Amount
    // still licenses the cadence of its own signed occurrence.
    const measured = synsem.head.dose && signedActionAmount(synsem, owner, synsem.head.dose);
    const directive = synsem.valence.instructionDirectives?.find(d =>
      d.frame === owner && (d.dependent
        ? owner.polaritySource === "shared" && !!link && !link.implicit && !d.unresolvedCoordinationTail
        : d.activityForm !== "nonfinite" || measured || signedActivity(synsem, owner)));
    if (link && !link.implicit && directive && link.sourceRange.end <= owner.span.start &&
        !owner.args.some(isCadenceArgument) && owner.args.every(arg => !!arg.span)) {
      // A selected implicit delimiter closes the clause, outside
      // the directive's own Time even when present in the right sign.
      const last = conditionInputToken(right.tokens, right.tokens.length - 1)!;
      const terminal = last.kind === LexKind.Separator && synsem.cont.instructionRelationMarkers?.some(marker =>
        marker.implicit && marker.kind === AdviceRelation.Then &&
        marker.sourceRange.start === last.sourceStart && marker.sourceRange.end === last.sourceEnd);
      // A previous prohibition may already own a weekday Time. It is
      // outside the recurrence valence of the following signed action.
      // Preserve the actual constraint while selecting the local cadence.
      const temporal = synsem.valence.temporal;
      const constraints = temporal?.constraints;
      const localDay = constraints?.length && constraints.every(c => c.owner && c.owner !== owner &&
        c.selectedScope === "procedure" && c.value.dayOfWeek?.length && signed.indexOf(c.owner) >= 0 &&
        localProhibitionDay(synsem, c.owner));
      const localTarget = localDay ? { ...synsem, valence: { ...synsem.valence,
        temporal: { ...temporal, constraints: undefined } } } : synsem;
      const local = procedureCadenceArgument(left, right, localTarget, selectedLeft,
        owner, directive.head, terminal ? last.sourceStart : last.sourceEnd, context);
      if (local && local !== owner) {
        const selected = publishSelectedActionOccurrences(relationView ? relationView.materialize(synsem) : synsem,
          synsem.head.method, [...signed.slice(0, -1), local]);
        relationView = undefined;
        // An Amount already bound on the negative directive remains
        // in instructionAmounts. It cannot also head another dose.
        const dose = selected.head.dose;
        const internal = dose && signedActionAmount(selected, local, dose);
        const doseRanges = internal ? undefined : selected.valence.temporal?.doseRanges;
        synsem = { ...selected, head: { ...selected.head, schedule: undefined, dose: internal ? undefined : dose },
          valence: { ...selected.valence, temporal: localDay ? { constraints, doseRanges }
            : doseRanges?.length ? { doseRanges } : undefined } };
      }
    }
  }
  if (signed && signed.length > 1 && signed[0].polarity === AdvicePolarity.Negate &&
      (synsem.valence.prn || synsem.head.route || synsem.head.schedule || synsem.valence.temporal?.constraints)) {
    const current = relationView ? relationView.materialize(synsem) : synsem;
    if ((current.valence.prn || current.head.route) && signed.every(frame => frame.polarity === AdvicePolarity.Negate)) {
      const scoped = sharedWarningAdjuncts(current, context);
      if (!scoped) return undefined;
      synsem = scoped;
    } else synsem = warningRepeatAdjuncts(current, context.sourceText);
    relationView = undefined;
  }
  if (synsem.head.schedule && context.sourceTokens &&
      displacedActivitySchedule(synsem, context.sourceTokens)) return undefined;
  const retained = synsem.valence.instructionActions;
  // A count local to a Repeat Object cannot be a second, unbound
  // Dose. A complete measured nominal stays open until its own
  // cadence is selected as a procedure argument.
  if (retained?.length && synsem.head.dose && !synsem.head.dose.actionBinding) {
    const range = synsem.valence.temporal?.doseRanges?.[0];
    if (range) for (const frame of retained) {
      // A temporal complement can discharge the provisional
      // Object. Its bare count is still part of that same lexical
      // daughter and cannot inherit the preceding medication unit.
      const object = directRepeatNominal(frame)?.span ?? (!synsem.head.dose.unit &&
        frame.predicate.semanticClass === "repeat" ? directRepeatNominal(selectedActionOrigin(frame))?.span : undefined);
      if (!object) continue;
      if (object.start <= range.start && range.end <= object.end &&
          (frame.args.some(isCadenceArgument) ||
           // A course already selected by a procedural Object cannot
           // be split from it to license an unbounded medication.
           context.options?.instructionActionMap && frame.args.some(repeatCourse) &&
             frameActionDefinition(frame, context.options)?.acceptsAmount === false ||
           !synsem.head.dose.unit && (range.start !== object.start || range.end !== object.end))) return undefined;
    }
  }
  // A direct Object of Repeat is one selected nominal. Its
  // internal positions cannot independently fill the prescription's
  // indication or recurrence, even if a frequency starts at its count.
  const indicationRange = synsem.valence.prn?.sourceRange;
  const recurrenceRanges = synsem.valence.temporal?.recurrenceRanges;
  if (retained?.length && (indicationRange || recurrenceRanges?.length)) {
    for (const frame of retained) {
      if (frame.predicate.semanticClass !== "repeat" || frame.args.length !== 1) continue;
      const direct = directRepeatNominal(frame);
      if (direct?.role !== AdviceArgumentRole.Object || !direct.span) continue;
      const span = direct.span;
      if (indicationRange && span.start <= indicationRange.start && indicationRange.end <= span.end)
        return undefined;
      if (recurrenceRanges) for (const range of recurrenceRanges)
        if (span.start <= range.start && range.end <= span.end) return undefined;
    }
  }
  // An explicit indication attached immediately before or after
  // the Repeat's interval cannot also qualify another administration.
  const source = context.sourceText;
  if (retained?.length && synsem.valence.prn?.instructionArguments?.length &&
      synsem.valence.prn.sourceRange && source) {
    const span = synsem.valence.prn.sourceRange;
    for (const action of retained) {
      if (action.span.end > span.start || source(action.span.end, span.start).trim()) continue;
      // The local adjunct construction already selects an explicit PRN as
      // Manner on a measured prohibition. Closing another action first cannot
      // move that same adjacent indication onto an affirmative prescription.
      if (action.polarity === AdvicePolarity.Negate && !synsem.valence.prn.conditional &&
          action.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity?.unit && arg.span) &&
          synsem.valence.prn.instructionArguments.some(arg =>
            arg.role === AdviceArgumentRole.Manner && arg.span?.start === span.start && arg.span.end === span.end))
        return undefined;
      if (action.predicate.semanticClass !== "repeat") continue;
      if (action.args.some(arg => isElapsedRepeatReference(arg) && arg.span?.end === action.span.end) ||
          synsem.valence.temporal?.durations?.some(duration => duration.kind === "relative-interval" &&
            !duration.treatmentOrigin && !duration.phaseOrigin && span.end <= duration.sourceRange.start &&
            source(span.end, duration.sourceRange.start).trim() === "")) return undefined;
    }
  }
  if (synsem.head.schedule?.relativeAdministrationInterval && guardedActionOwnsInterval(synsem, context))
    return undefined;
  if (retained?.length === 1 && !synsem.head.method && synsem.head.dose &&
      !synsem.head.dose.actionBinding && !synsem.head.dose.defaulted &&
      synsem.head.dose.attachmentClass !== "procedure" &&
      (synsem.cont.eventSelections?.length || synsem.cont.scopedAdministrations?.length === 1)) {
    const owner = retained[0], temporal = synsem.valence.temporal, ranges = temporal?.doseRanges;
    if (owner.modality && owner.force === AdviceForce.Instruction &&
        owner.polarity !== AdvicePolarity.Negate && owner.predicate.semanticClass === "administration" &&
        ranges?.length === 1) {
      // Closing a symptom condition over just the modal verb cannot
      // strand its only measured Amount as an anonymous prescription.
      // Require actual coverage by these daughters in either word order.
      const scopes = synsem.cont.scopedAdministrations;
      if (scopes?.length === 1 && temporal?.independentCadence &&
          !synsem.cont.coordinationMarker && !synsem.cont.instructionRelations?.length &&
          owner.args.every(arg => arg.role === AdviceArgumentRole.Time)) {
        const { head, condition } = scopes[0], predicate = condition.predicateDaughter;
        if (!head.dose && !head.method && !condition.safety && condition.frames.length === 1 &&
            selectedActionOrigin(condition.frames[0]) === selectedActionOrigin(owner) &&
            (predicate?.clinicalCondition?.kind === "text" || predicate?.clinicalCondition?.kind === "state") &&
            !predicate.clinicalGuard && !predicate.restrictive) {
          const covered = (token: HpsgSign["tokens"][number]) => {
            const within = (range: TextRange) => range.start <= token.sourceStart && token.sourceEnd <= range.end;
            return condition.sourceStart <= token.sourceStart && token.sourceEnd <= condition.sourceEnd ||
              within(owner.span) || within(ranges[0]) || head.schedule?.sourceRanges?.some(within) ||
              synsem.head.schedule?.sourceRanges?.some(within);
          };
          if (conditionTokenEvery(left.tokens, covered) && conditionTokenEvery(right.tokens, covered)) return undefined;
        }
      }
      // An explicitly selected Time can close before the Amount even
      // without a condition. Only the cadence may intervene.
      if (owner.args.length === 1 && owner.args[0].role === AdviceArgumentRole.Time &&
          owner.span.end <= ranges[0].start &&
          synsem.cont.eventSelections?.some(event => event.representation === "instruction" &&
            event.owner === owner && event.timing && event.arguments && event.arguments.indexOf(owner.args[0]) >= 0)) {
        const cadence = synsem.head.schedule ?? synsem.cont.scopedAdministrations?.find(scope =>
          scope.condition.frames.indexOf(owner) >= 0)?.head.schedule;
        const between = (token: HpsgSign["tokens"][number]) =>
          owner.span.end <= token.sourceStart && token.sourceEnd <= ranges[0].start &&
          !cadence?.sourceRanges?.some(range =>
            range.start <= token.sourceStart && token.sourceEnd <= range.end);
        if (!conditionTokenSome(left.tokens, between) && !conditionTokenSome(right.tokens, between)) return undefined;
      }
    }
  }
  // An unresolved measured restriction can only belong to its actual
  // dose. An explicit successor cannot receive a preceding warning's
  // pending position, even if its own Amount happens to be the same.
  const restriction = synsem.cont.clinicalAdjunct?.conditionTarget;
  if (restriction?.incompleteClockWindow && restriction.dose && restriction.allocationUnresolved &&
      synsem.head.dose?.actionBinding && !synsem.head.dose.defaulted) {
    const dose = synsem.head.dose, binding = synsem.head.dose.actionBinding;
    const recipient = selectedActionOrigin(binding.administration ?? binding.frame);
    if (sameScalarTargetDose(restriction.dose, dose) !== true) return undefined;
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let i = 0; i < count; i++) {
      const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
      if (!edge || edge.implicit || edge.kind !== AdviceRelation.Then || !edge.from.action ||
          !edge.to.action || selectedActionOrigin(edge.to.action) !== recipient) continue;
      const owner = edge.from.action;
      if (restriction.sourceActionRanges?.some(range =>
          range.start === owner.span.start && range.end === owner.span.end)) return undefined;
    }
  }
  // A Manner that follows a timed Repeat must close on that
  // occurrence before its explicit link to a separate Dose or
  // procedure. The successor need not have its own schedule.
  const trailingPrn = synsem.valence.prn;
  const range = trailingPrn?.sourceRange;
  if (retained && retained.length > 1 && range && trailingPrn.enabled && !trailingPrn.conditional &&
      trailingPrn.instructionArguments?.some(arg => arg.role === AdviceArgumentRole.Manner &&
        arg.span?.start === range.start && arg.span.end === range.end)) {
    const displaced = (first: AdviceFrame, next: AdviceFrame, marker: TextRange) => {
      if (first.predicate.semanticClass !== "repeat" || first.force !== AdviceForce.Sequence ||
          first.polarity || first.modality || range.end > marker.start || marker.end > next.span.start) return false;
      // An Event can close after the indication. The preceding
      // recurrence still starts after this very Repeat's nominal.
      const end = first.span.end <= range.start ? first.span.end :
        first.args.some(arg => isIndicatedRepeatEvent(arg) && arg.span && range.end <= arg.span.start)
          ? repeatCadenceNominal(first)?.span?.end : undefined;
      if (end === undefined || range.start < end || sentenceBoundaryBetween(left, end, range.start) ||
          sentenceBoundaryBetween(right, end, range.start)) return false;
      return (first.args.some(isCadenceArgument) || first.args.some(isIndicatedRepeatEvent) ||
        synsem.valence.temporal?.recurrenceRanges?.some(time => end <= time.start && time.end <= range.start)) &&
        // A separately indicated Repeat also closes this boundary.
        // Its local Amount need not be an independent Dose.
        (selectedPrnRepeatTime(next) || procedureOperand(synsem, next) && !measuredRepeatBinding(synsem) ||
          synsem.valence.instructionAmounts?.some(({ dose }) => {
            const binding = dose.actionBinding;
            return binding && !dose.defaulted && dose.attachmentClass !== "procedure" &&
              selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(next);
          }));
    };
    for (const edge of synsem.valence.instructionCoordinations ?? [])
      if (!edge.implicit && displaced(edge.left, edge.right, edge.sourceRange)) return undefined;
    const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
    for (let i = 0; i < count; i++) {
      const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
      if (edge && (!edge.implicit || edge.sourceRange.start < edge.sourceRange.end) &&
          edge.kind === AdviceRelation.Then && edge.from.action && edge.to.action &&
          displaced(edge.from.action, edge.to.action, edge.sourceRange)) return undefined;
    }
  }
  // A resolved withholding Action cannot donate a local suffix to an
  // executable schedule. Bind the entire cadence on its actual adjacent
  // Action first. A preceding prescription keeps its own source ranges.
  if (synsem.head.schedule && retained?.length && !synsem.cont.condition && !synsem.cont.guard) {
    const owner = retained[retained.length - 1], temporal = synsem.valence.temporal;
    if ((temporal?.constraints?.length || temporal?.clocks?.length) &&
        displacedProcedureSchedule(left, right, synsem, context)) return undefined;
    // The same obligation holds on both forms of explicit boundary.
    // The cadence before the marker belongs to the completed procedure.
    if (retained.length > 1 && (temporal?.recurrenceRanges?.length || temporal?.durations?.length ||
        temporal?.clocks?.length && retained.some(procedureObjectHead))) {
      const pending = (frame: AdviceFrame, end: number, boundCadence: boolean | AdviceArgument | undefined,
        adjacent = false) => {
        const start = frame.span.end;
        const closed = measuredRepeatBoundary(synsem, frame, context.options);
        if (closed !== undefined && closed <= end) return false;
        const local = (range: TextRange) => start <= range.start && range.end <= end &&
          (!adjacent || context.sourceText?.(start, range.start).trim() === "");
        return temporal.recurrenceRanges?.some(local) ||
          boundCadence && procedureObjectHead(frame) &&
          temporal.clocks?.some(clock => !clock.owner && !clock.relation && local(clock.sourceRange)) ||
          // A closed need can select a course after a local Event.
          // The same duration must close on that Repeat before either
          // coordination or an explicit sequence can take a sibling.
          !adjacent && temporal.durations?.some(duration =>
            !duration.selectedScope && local(duration.sourceRange) &&
            (boundCadence || frame.predicate.semanticClass === "repeat" && frame.args.some(isIndicatedRepeatEvent) &&
              synsem.valence.instructionConditionAntecedents?.some(guard =>
                guard.followingCourse?.start === duration.sourceRange.start &&
                guard.followingCourse.end === duration.sourceRange.end && predicateSelectsRepeat(frame, guard))));
      };
      // A guard or course may take the delimiter, leaving no overt
      // relation between the two directives. The local procedure must
      // still discharge the timing preceding that delimiter.
      for (let i = 1; i < retained.length; i++) {
        const first = retained[i - 1], next = retained[i];
        const procedure = procedureObjectHead(first) && independentProcedureNominal(first, context.options, true) ||
          first.predicate.semanticClass === "repeat" &&
            (timedNominalRepeat(first) || ownsObjectCadence(first, left, right, context));
        if (!procedure || !synsem.valence.instructionDirectives?.some(d => d.frame === next && !d.dependent &&
              d.activityForm !== "nonfinite")) continue;
        const cadence = first.args.some(isCadenceArgument);
        // Adjacent explicit heads can also close without punctuation.
        // A medication with its own point cannot take the preceding
        // procedure's cadence or the clock restricting that cadence.
        if (procedureObjectHead(first) && synsem.head.method && selectedActionOwnsMethod(next, synsem.head.method) &&
            next.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span && next.span.start <= arg.span.start) &&
            pending(first, next.span.start, cadence, true)) return undefined;
        const boundary = (t: HpsgSign["tokens"][number]) => t.kind === LexKind.Separator &&
          first.span.end < t.sourceStart && t.sourceEnd <= next.span.start && pending(first, t.sourceStart, cadence);
        if (conditionTokenSome(left.tokens, boundary) || conditionTokenSome(right.tokens, boundary)) return undefined;
      }
      for (const edge of synsem.valence.instructionCoordinations ?? []) {
        if (edge.implicit) continue;
        // A separate preparation amount cannot pass an earlier recurrence
        // across OR to the independently clocked dose on the other branch.
        if (edge.coordination === "disjunction" && !edge.left.polarity && !edge.right.polarity &&
            synsem.head.dose?.actionBinding && selectedActionOrigin(synsem.head.dose.actionBinding.frame) ===
              selectedActionOrigin(edge.right) && temporal.recurrenceRanges?.some(r => r.end <= edge.sourceRange.start) &&
            synsem.valence.instructionAmounts?.some(({ dose }) => dose.actionBinding?.preparation &&
              !dose.actionBinding.administration && selectedActionOrigin(dose.actionBinding.frame) ===
                selectedActionOrigin(edge.left) && intrinsicPreparationAmount(dose))) return undefined;
        const nominal = edge.left.polarity === AdvicePolarity.Negate ||
          independentProcedureNominal(edge.left, context.options, true) || timedNominalRepeat(edge.left) ||
          temporal.recurrenceRanges?.length && ownsObjectCadence(edge.left, left, right, context);
        const localChoice = edge.coordination === "disjunction" &&
          synsem.head.schedule.when?.[0] === EventTiming.Immediate && synsem.head.dose?.unit &&
          pendingRepeatCadence(synsem, edge.left, edge.sourceRange.start) && procedureOperand(synsem, edge.right) &&
          !synsem.valence.instructionCoordinations?.some(other => other.coordination === "disjunction" &&
            selectedActionOrigin(other.right) === selectedActionOrigin(edge.left));
        if (localChoice) return undefined;
        // The selected PRN schedule already belongs to the measured
        // left operand. No unfinished recurrence can escape the pair.
        if (edge.coordination === "disjunction" && measuredPrnRepeatCadence(synsem, edge.left, edge.sourceRange.start) &&
            procedureOperand(synsem, edge.right)) continue;
        if (!nominal && !modalRepeat(edge.left) && !(edge.left.predicate.semanticClass === "repeat" &&
            synsem.valence.instructionConditionAntecedents?.some(guard => guard.prnReading &&
              guard.sourceEnd <= edge.sourceRange.start && guard.sourceStart >= edge.left.span.start &&
              (guard.frames.length === 1 && selectedActionOrigin(guard.frames[0]) === selectedActionOrigin(edge.left) ||
                !guard.frames.length && edge.left.args[0]?.span?.start === guard.targetStart)))) continue;
        if (pending(edge.left, edge.sourceRange.start,
            nominal ? edge.left.args.some(isCadenceArgument) : modalRepeatCadence(edge.left))) return undefined;
      }
      const count = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
      for (let i = 0; i < count; i++) {
        const edge = relationView ? relationView.relationAtSlot(i) : synsem.cont.instructionRelations![i];
        if (!edge || edge.implicit || edge.kind !== AdviceRelation.Then || !edge.to.action) continue;
        const prior = edge.from.action;
        // A Repeat's cadence and course must close before Then. An Event
        // can already extend the selected Repeat across its recurrence.
        // Neither Time is available to the separately measured successor.
        if (prior?.predicate.semanticClass === "repeat" && prior.force === AdviceForce.Sequence &&
            !prior.polarity && !prior.modality && prior.span.end <= edge.sourceRange.start &&
            edge.sourceRange.end <= edge.to.action.span.start &&
            (temporal.recurrenceRanges?.some(range => {
              if (prior.span.start > range.start || range.end > edge.sourceRange.start) return false;
              // A new sentence can introduce the next dose's own guard.
              const indication = synsem.valence.prn?.sourceRange;
              return !indication || indication.start < range.end || indication.start > edge.sourceRange.start ||
                !sentenceBoundaryBetween(left, range.end, indication.start) &&
                !sentenceBoundaryBetween(right, range.end, indication.start);
            }) ||
              prior.args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.relation === AdviceRelation.For) ||
              temporal.durations?.some(d => !d.selectedScope && prior.span.end <= d.sourceRange.start &&
                d.sourceRange.end <= edge.sourceRange.start)) &&
            synsem.valence.instructionAmounts?.some(({ dose }) => {
              const binding = dose.actionBinding;
              return binding && !dose.defaulted && dose.attachmentClass !== "procedure" &&
                selectedActionOrigin(binding.administration ?? binding.frame) === selectedActionOrigin(edge.to.action!);
            })) return undefined;
        // A procedure following Then cannot receive an earlier
        // Repeat's pending recurrence or its explicitly selected course.
        if (prior && (independentProcedureNominal(prior, context.options, true) ||
            repeatCadenceNominal(prior) && procedureOperand(synsem, edge.to.action) &&
              !measuredRepeatBinding(synsem)) &&
            pending(prior, edge.sourceRange.start, prior.args.some(isCadenceArgument))) return undefined;
      }
    }
    const withholding = synsem.valence.instructionWithholding?.some(member =>
      !member.requiresNegation && !member.calendarAdviceOnly &&
      selectedActionOrigin(member.frame) === selectedActionOrigin(owner));
    // A lone explicit prohibition has no separate administration to
    // receive the remainder of its own authored Time.
    // A warning that just selected its cadence still governs the
    // adjacent duration. Neither can be donated to the prescription.
    const negativeHead = retained.length === 1 && !synsem.head.dose &&
      (prohibitiveHead(owner) || owner.args.some(isCadenceArgument) && avoidanceObject(selectedActionOrigin(owner))) &&
      synsem.valence.instructionDirectives?.some(d => d.explicit && !d.dependent &&
        selectedActionOccurrences(retained).current(d.frame) === owner);
    // The entire local cadence belongs to the guarded Repeat. A
    // completed frequency prefix cannot export the remaining period
    // to the earlier administration (e.g. Twice + Daily).
    const indicatedTime = selectedPrnRepeatTime(owner);
    const guardedRepeat = owner.predicate.semanticClass === "repeat" &&
      synsem.cont.scopedAdministrations?.some(scope => scope.condition.frames.length === 1 &&
        scope.condition.targetEnd === owner.span.end &&
        selectedActionOrigin(scope.condition.frames[0]) === selectedActionOrigin(owner));
    const guardedCadence = guardedRepeat && (owner.args.some(isCadenceArgument) ||
      temporal?.durations?.length && owner.args.some(isLocalRepeatEvent) ||
      synsem.cont.eventSelections?.some(event => event.owner === owner && measuredRepeatActivity(owner, event)));
    // A pending date following a new action cannot invalidate
    // the immediate administration that precedes that action.
    const pendingDate = synsem.head.schedule.unresolvedCalendar;
    if (pendingDate && synsem.head.schedule.when?.[0] === EventTiming.Immediate &&
        owner.predicate.semanticClass === "repeat" && owner.span.start < pendingDate.start &&
        synsem.valence.temporal?.doseRanges?.some(amount => amount.end <= owner.span.start)) return undefined;
    const nominalCadence = timedNominalRepeat(owner);
    const nominalTime = nominalCadence || temporal?.recurrenceRanges?.length && ownsObjectCadence(owner, left, right, context);
    // A cadence or date selected lexically inside a Repeat has no
    // second occurrence on the enclosing administration. A date has
    // its own source range even when it has no recurrence period.
    if (owner.predicate.semanticClass === "repeat" &&
        (owner.args.some(repeatCadenceAdjunct) || owner.args.some(repeatCourse))) {
      const schedule = synsem.head.schedule;
      const ranges = schedule.unresolvedCalendar || schedule.calendarEvents?.length || schedule.boundsStart || schedule.boundsEnd ||
        schedule.phaseStartReference === "treatment-day-start" ? schedule.sourceRanges : temporal?.recurrenceRanges;
      if (ranges?.length) {
        const origin = selectedActionOrigin(owner);
        for (const arg of owner.args) {
          if (!arg.span || !isCadenceArgument(arg) || origin.args.indexOf(arg) < 0) continue;
          for (const range of ranges)
            if (arg.span.start <= range.start && range.end <= arg.span.end) return undefined;
        }
      }
    }
    // A recurrence between the selected nominal or indication and
    // its own Event cannot also schedule an earlier medication.
    if (temporal?.recurrenceRanges?.length) {
      // A measured nominal or medication reference can already have
      // selected a predicate before the Event. Its intervening cadence
      // belongs to that occurrence, just like a direct Object's.
      const guarded = retained.length === 1 && owner.predicate.semanticClass === "repeat" &&
        synsem.cont.eventSelections?.some(event => event.owner === owner &&
          event.arguments?.some(arg => owner.args.indexOf(arg) >= 0)) &&
        synsem.cont.scopedAdministrations?.find(scope => {
          const head = scope.condition.frames[0];
          return head && predicateSelectsRepeat(head, scope.condition) &&
            selectedActionOccurrences(retained).current(head) === owner;
        });
      const complement = guarded ? owner.args[0] : nominalTime ? repeatCadenceNominal(owner) : modalRepeat(owner) &&
        owner.args.find(arg => arg.role === AdviceArgumentRole.Manner);
      if (complement && complement.span) for (const range of temporal.recurrenceRanges) {
        // An unmarked numeral plus a complete cadence can also
        // form a lexical frequency. It cannot cross the boundary
        // between this Repeat's selected Object and its own Time.
        if (nominalCadence && range.start === complement.span.start && complement.span.end < range.end &&
            owner.args.some(arg => isCadenceArgument(arg) && arg.span?.end === range.end &&
              complement.span!.end <= arg.span.start)) return undefined;
        if (complement.span.end <= range.start && range.end <= owner.span.end &&
            !owner.args.some(arg => arg.span && arg.span.start <= range.start && range.end <= arg.span.end))
          return undefined;
      }
    }
    const procedure = independentProcedureNominal(owner, context.options, true);
    const directProcedure = procedure && procedureObjectHead(owner);
    const pointOwner = nominalCadence || guardedCadence || indicatedTime && isCadenceArgument(indicatedTime) ||
      directProcedure && owner.args.some(isCadenceArgument);
    // An intervening course between the Repeat's cadence and point
    // must be selected by that same occurrence. A surface span alone
    // cannot discharge the duration daughter.
    if (nominalCadence && temporal?.durations?.some(duration => {
      const range = duration.sourceRange;
      return !duration.selectedScope && duration.kind === "duration" &&
        owner.args.some(arg => isCadenceArgument(arg) && arg.span && arg.span.end <= range.start) &&
        owner.args.some(arg => isIndicatedRepeatEvent(arg) && arg.span && range.end <= arg.span.start) &&
        !owner.args.some(arg => arg.span && arg.span.start <= range.start && range.end <= arg.span.end);
    })) return undefined;
    if (pointOwner && temporal?.clocks?.length) {
      const guard = synsem.cont.scopedAdministrations?.find(scope =>
        predicateSelectsRepeat(owner, scope.condition))?.condition;
      const end = Math.max(guard?.sourceEnd ?? 0, owner.span.end);
      if (temporal.clocks.some(clock => !clock.owner && !clock.relation && end <= clock.sourceRange.start &&
          context.sourceText?.(end, clock.sourceRange.start).trim() === "")) return undefined;
    }
    // A selected local indication cannot pass the next Event out
    // to the prescription, nor can an adjacent PRN qualify that
    // prescription after the Repeat has selected both its Times.
    if (pointOwner && synsem.cont.eventSelections?.some(event =>
        !event.owner && event.representation === "schedule" && owner.span.end <= event.source.start &&
        context.sourceText?.(owner.span.end, event.source.start).trim() === "")) return undefined;
    const adjacentPrn = synsem.valence.prn;
    if (nominalCadence && adjacentPrn?.instructionArguments?.length && adjacentPrn.sourceRange &&
        owner.args.some(repeatCadenceAdjunct) && owner.span.end <= adjacentPrn.sourceRange.start &&
        context.sourceText?.(owner.span.end, adjacentPrn.sourceRange.start).trim() === "") return undefined;
    const dependentRepeat = nominalTime || indicatedTime || guardedCadence || owner.predicate.semanticClass === "repeat" &&
      (!owner.args.length || owner.args.length === 1 && isCadenceArgument(owner.args[0]) ||
        repeatObject(owner.args[0]) || owner.args[0].role === AdviceArgumentRole.Amount) &&
      (modalRepeat(owner) || owner.polarity === AdvicePolarity.Negate || guardedRepeat);
    // A recurrence immediately following a closed directive must
    // fill its Time first, even with a different dose on either side.
    // A duration next to that Time belongs to the same constituent.
    const prior = synsem.head.dose?.actionBinding?.argument.span ?? temporal?.doseRanges?.[0];
    if ((prior || retained.length > 1) && (temporal?.recurrenceRanges?.length || temporal?.durations?.length)) {
      for (const frame of retained) {
        // An explicit prohibition owns its adjacent recurrence even
        // without an Amount. A lexical withholding operation instead
        // proves that reading through its own selected target.
        const withhold = !prior && !synsem.head.dose &&
          frame.predicate.semanticClass === "withhold-administration" &&
          synsem.valence.instructionWithholding?.some(member => !member.requiresNegation &&
            !member.calendarAdviceOnly && !member.adviceOnly &&
            selectedActionOrigin(member.frame) === selectedActionOrigin(frame));
        const prohibited = withhold || frame.polarity === AdvicePolarity.Negate &&
          (frame.args.some(isCadenceArgument) || (prior || !synsem.head.dose) &&
           synsem.valence.instructionDirectives?.some(d =>
             // The signed list member retains its own Amount even
             // when a distinct prescription heads the combined sign.
             (d.explicit || frame.polaritySource === "shared" && signedActionAmount(synsem, frame) ||
              synsem.head.dose?.attachmentClass === "procedure" &&
               synsem.head.dose.actionBinding?.frame === frame &&
               frame.args.indexOf(synsem.head.dose.actionBinding.argument) >= 0) && !d.dependent &&
             selectedActionOccurrences(retained).current(d.frame) === frame));
        if (!prohibited && !(prior && frame.args.length === 1 && prior.end <= frame.span.start &&
            opaqueApplication(frame, context.options))) continue;
        const guard = prohibited && synsem.valence.instructionConditionAntecedents?.find(value =>
          value.prnReading && value.frames.length === 1 && value.targetEnd === frame.span.end &&
          value.targetEnd <= value.sourceStart && selectedActionOrigin(value.frames[0]) === selectedActionOrigin(frame));
        const end = guard ? guard.sourceEnd : frame.span.end;
        const adjacent = (range: TextRange) => end <= range.start &&
          context.sourceText?.(end, range.start).trim() === "";
        if (temporal.recurrenceRanges?.some(adjacent) ||
            prohibited && frame.args.some(isCadenceArgument) && temporal.durations?.some(duration =>
              !duration.selectedScope && adjacent(duration.sourceRange))) return undefined;
      }
    }
    const localApplication = owner.args.length === 2 && isCadenceArgument(owner.args[1]) &&
      opaqueApplication(owner, context.options);
    // A selected monitoring action takes its own cadence in either
    // order relative to its point. A separate predicate or medication
    // boundary ends that local scope.
    const localProcedure = procedure &&
      (directProcedure && owner.args.length > 0 || owner.args.some(isCadenceArgument) ||
       retained.length === 1 && !synsem.head.dose && !synsem.head.method &&
        temporal?.independentCadence && synsem.valence.instructionManners?.some(m =>
          m.frame === owner && owner.args.indexOf(m.argument) >= 0));
    if (withholding || negativeHead || dependentRepeat || localApplication || localProcedure) {
      const local = (range: TextRange) => {
        if (range.start <= owner.span.start || dependentRepeat && range.end <= owner.span.end) return false;
        const count = relationView?.markerSlots ?? synsem.cont.instructionRelationMarkers?.length ?? 0;
        for (let i = 0; i < count; i++) {
          const marker = relationView ? relationView.markerAtSlot(i) : synsem.cont.instructionRelationMarkers![i];
          if (marker && !marker.implicit && owner.span.end <= marker.sourceRange.start &&
              marker.sourceRange.end <= range.start) return false;
        }
        return true;
      };
      if (temporal?.recurrenceRanges?.some(local) ||
          (withholding || negativeHead || localApplication || localProcedure || nominalCadence || indicatedTime || guardedCadence ||
            dependentRepeat && modalRepeatCadence(owner)) &&
          temporal?.durations?.some(duration => !duration.selectedScope && local(duration.sourceRange))) return undefined;
    }
  }
  // Shared directives may close through an ordinary procedure mother as well
  // as the dedicated coordination construction. Consume the same actual
  // completed Action/Directive endpoints here, once, before mother admission.
  if (synsem.cont.scopedAdministrations?.length && synsem.valence.instructionCoordinations?.length)
    synsem = sharedDirectiveConditionSynsem(synsem, left, right, context);
  if (left.synsem.cont.administrationTechnique || right.synsem.cont.administrationTechnique ||
      (relationView?.relationSlots ?? synsem.cont.instructionRelations?.length) ||
      synsem.valence.instructionCoordinations?.length) {
    synsem = composeAdministrationTechnique(left, right, synsem, relationView);
  }
  if (synsem.valence.instructionDirectives?.length &&
      !selectedInstructionDirectivesCompatible(synsem, relationView)) return undefined;
  // A measured follow-up refers to the preceding selected administration.
  // Without a sentence boundary, its THEN closes the earlier postfix guard;
  // it cannot turn that administration into an independent unguarded dose.
  if (synsem.valence.instructionConditionAntecedents?.length &&
      blockedByPreposedGuardBoundary(left, right, synsem)) return undefined;
  // A fronted condition selects the complete action program. Its actual
  // coordination or sequence must close before the antecedent can select it.
  // Closing only the first action cannot make the selected successor independent.
  if (synsem.cont.scopedAdministrations?.length &&
      (synsem.cont.instructionRelations?.length || operation === "coordinate-actions" ||
        synsem.valence.instructionCoordinations?.length) &&
      blockedByOpenScopedAdministration(left, right, synsem, operation)) return undefined;
  if (synsem.valence.instructionConditionAntecedents?.length &&
      !selectedProcedurePrnDaughtersCompatible(synsem, left, right, context.sourceText)) return undefined;
  // Reuse the exact selected evidence union for completion and admission,
  // including overlaps and local count evidence outside either daughter span.
  const finalPreparation = !!(context.sourceTokens && synsem.head.dose?.actionBinding?.preparation &&
    !synsem.head.dose.actionBinding.administration && synsem.head.schedule);
  const consumed = nativeConsumedTokenCount(conditionInputCoverage(left), conditionInputCoverage(right),
    prepared.actionAdjunctTokens);
  const consumedCount = typeof consumed === "number" ? consumed : consumed.size;
  if (completeSourceLimit !== undefined && consumedCount === completeSourceLimit &&
      synsem.valence.prn && unfilledModalAdministration(synsem)) return undefined;
  // A bare preparation is a dose head only after its actual daughters
  // close the administration. An open condition or consuming Action may
  // still select the earlier phrase as a procedure, including its Site.
  if (synsem.head.dose?.actionBinding?.preparation === "amount" && synsem.valence.site?.spatialRelation &&
      synsem.valence.instructionActions?.length === 1) {
    const owner = synsem.valence.instructionActions[0];
    // An original Action and its final selected complement close locally,
    // even when punctuation or an independent instruction follows. Its
    // source-covered provisional nominal need not await end-of-input.
    if (completeSourceLimit !== undefined && consumedCount === completeSourceLimit ||
        owner === synsem.head.dose.actionBinding.frame && sourceFirst(left.tokens)?.sourceStart === owner.span.start &&
        owner.span.end <= (sourceLast(right.tokens)?.sourceEnd ?? -1) && sentenceBoundaryAt(context, right.span.end))
      synsem = completeSelectedAdministrationNominal(synsem, context.sourceText, true);
  }
  // An open preparation may yet select a consuming Action. Its own
  // cadence closes as procedural only on a complete standalone mother.
  if (finalPreparation && consumedCount === context.sourceTokens?.length)
    synsem = localPreparationSchedule(synsem, context.sourceText);
  const completed = completeSourceLimit !== undefined && consumedCount === completeSourceLimit &&
      synsem.head.schedule?.relativeAdministrationInterval
    ? closeRelativeAdministrationPoint(synsem) : synsem;
  const relativePoint = completed !== synsem;
  synsem = completed;
  const scopedGuardEvidence = Boolean(selectedConstruction.construction.operation === "scope" &&
    nonHead.synsem.valence.instructionCondition?.clinicalGuard &&
    conditionTargetIsAdministration(target.synsem, selectedCondition?.frames ?? [],
      nonHead.span.end <= target.span.start));
  const opaqueCondition = selectedConstruction.construction.operation === "scope" &&
    nonHead.synsem.valence.instructionCondition && !selectedCondition?.frames.length &&
    selectedOpaqueConditionTarget(target) ? selectedCondition : undefined;
  const unresolvedSource = prepared.unresolvedSource ?? (opaqueCondition
    ? { start: opaqueCondition.sourceStart, end: opaqueCondition.targetEnd } : undefined);
  return { synsem, relationView, consumed, consumedCount, relativePoint, scopedGuardEvidence, unresolvedSource };
}

function combinedFeatureSelection(
  left: HpsgConditionInput, right: HpsgConditionInput, selectedConstruction: SelectedConstruction,
  prepared: PreparedCombineDaughters, finalized: FinalizedCombinedSynsem, synsem: HpsgSynsem
): HpsgSynsem | undefined {
  const operation = selectedConstruction.construction.operation;
  const relativePoint = finalized.relativePoint;
  return relativePoint || prepared.hasOpaque || Boolean(finalized.unresolvedSource) ||
    left.synsem.valence.opaqueInstruction !== undefined || right.synsem.valence.opaqueInstruction !== undefined ||
    operation === "scope" ||
      operation === "form-site-relative" ||
      operation === "restrict-site" ||
      operation === "locate-site" ||
      selectedConstruction.motherType === "site-coordination-phrase" ||
      // The construction appends disjoint selected action daughters. Ordinary
      // feature equality cannot unify two different list heads into a sequence.
      synsem.valence.instructionSupports?.length || synsem.valence.instructionManners?.length || synsem.valence.relativeInterval ||
      synsem.valence.instructionActions?.length || synsem.valence.instructionAmounts?.length || synsem.cont.eventSelections?.length ||
      synsem.valence.instructionCondition || synsem.valence.instructionConditionAntecedents?.length ||
      // The mother concatenates actual temporal daughters. Their distinct
      // source/value list heads are not equality constraints on one daughter.
      synsem.valence.temporal?.constraints?.length || synsem.valence.temporal?.clocks?.length ||
      synsem.valence.temporal?.eventAnchors?.length ||
      synsem.cont.instructionRelations?.length || synsem.cont.instructionRelationMarkers?.length ||
      prepared.refined
      ? synsem
      : undefined;
}

function combinedEvidenceSources(
  left: HpsgConditionInput, right: HpsgConditionInput, prepared: PreparedCombineDaughters,
  finalized: FinalizedCombinedSynsem, coverage: SourceVector<number>, rule: string
): NativeEvidenceSource[] {
  const evidence: NativeEvidenceSource[] = [];
  if (finalized.scopedGuardEvidence) evidence.push({ rule: "hpsg.cx.guard.administration-scope", coverage });
  if (prepared.hasPreparation) evidence.push({ rule: "hpsg.cx.preparation-use", coverage });
  if (finalized.relativePoint) evidence.push({ rule: RELATIVE_ADMINISTRATION_POINT_RULE, coverage, scheduleFields: ["count"] });
  if (prepared.qualifiedDaypartTokens)
    evidence.push({ rule: FIXED_CLOCK_DAYPART_QUALIFICATION_RULE, coverage: prepared.qualifiedDaypartTokens });
  if (finalized.unresolvedSource) evidence.push({ rule: "hpsg.cx.unresolved-directive", lexicalCategory: "instruction",
    coverage: unresolvedSourceTokenIndices(left, right, finalized.unresolvedSource) });
  evidence.push({ rule, coverage });
  return evidence;
}

function materializeCombinedSign(
  left: HpsgSign,
  right: HpsgSign,
  selectedConstruction: SelectedConstruction,
  prepared: PreparedCombineDaughters,
  finalized: FinalizedCombinedSynsem,
  score: number, rule: string, traits: HpsgMotherTraits, source?: HpsgMotherSource, authoredOrder?: boolean
): HpsgSign | undefined {
  const operation = selectedConstruction.construction.operation;
  const { relationView, consumed, relativePoint, scopedGuardEvidence } = finalized;
  const synsem = relationView ? relationView.materialize(finalized.synsem) : finalized.synsem;
  const fs = combineSignFeatureStructures(
    left.fs,
    right.fs,
    selectedConstruction.motherType,
    selectedConstruction.construction.headSide,
    combinedFeatureSelection(left, right, selectedConstruction, prepared, finalized, synsem)
  );
  if (!fs) {
    return undefined;
  }
  // Multiple SYNSEM selections over the same authored daughters still
  // own one token pair. Only ordered disjoint support needs no union;
  // selected/external or interleaved evidence keeps its exact semantics.
  const leftCoverage = left.consumedTokenIndices, rightCoverage = right.consumedTokenIndices;
  const ordered = !authoredOrder && !source && !prepared.actionAdjunctTokens && consumed === leftCoverage.length + rightCoverage.length &&
    ascendingCoverage(leftCoverage) && ascendingCoverage(rightCoverage) &&
    (!leftCoverage.length || !rightCoverage.length || leftCoverage[leftCoverage.length - 1] < rightCoverage[0]);
  const tokenIndices = ordered ? originalOrderedCoverage(leftCoverage, rightCoverage) :
    source?.consumedTokenIndices ?? materializeConsumedTokens(leftCoverage, rightCoverage, prepared.actionAdjunctTokens, consumed);
  const tokens = ordered ? originalTokens(left.tokens, right.tokens) : left.tokens.concat(right.tokens);
  if (authoredOrder) {
    // This construction accepts interleaved original sources. Order its
    // own result before publishing any proof or exposing the arrays.
    tokens.sort((a, b) => a.index - b.index);
    tokenIndices.sort((a, b) => a - b);
  }
  const history = EvidenceHistory.withRules(left, right,
    combinedEvidenceSources(left, right, prepared, finalized, tokenIndices, rule));
  return materializeSelectedSign(selectedConstruction.motherType, {
    start: Math.min(left.span.start, right.span.start),
    end: Math.max(left.span.end, right.span.end)
  }, tokens, synsem, fs, history, score, traits,
  tokenIndices, source?.selectedScheduleDaughters);
}

/** The native result shell also publishes a selected source without
 * materializing any intermediate daughter arrays. Its inputs retain the
 * original construction, typed graph, evidence and source identities. */
function materializeSelectedSign(
  type: HpsgSign["type"], span: HpsgSign["span"],
  tokens: SourceVector<HpsgSign["tokens"][number]>, synsem: HpsgSynsem,
  fs: HpsgSign["fs"], history: EvidenceHistory, score: number, traits: HpsgMotherTraits,
  coverage: SourceVector<number>, selectedScheduleDaughters?: HpsgSign["selectedScheduleDaughters"]
): HpsgSign {
  const sign = history.attach({
    type,
    span,
    tokens: materialize(tokens),
    synsem,
    fs,
    construction: traits.construction,
    consumedTokenIndices: materialize(coverage),
    selectedScheduleDaughters,
    siteTokenIndices: traits.siteTokenIndices,
    warnings: traits.warnings,
    get evidence() { return history.read(); },
    score
  });
  if (tokens instanceof JoinedVector && coverage instanceof JoinedCoverage)
    motherSources.set(sign, { tokens, coverage });
  return sign;
}

type IndependentDirective = NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>[number];
type IndependentCoordination = NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>[number];
type IndependentInstruction = NonNullable<HpsgSynsem["valence"]["instructions"]>[number];

/** Native-owned closed payload. No field is exposed as an array-shaped Sign.
 * The original selected proof keeps its typed graph and evidence separately
 * from the ordinary dense arrays requested at publication. */
export interface NativePayloadSource {
  readonly producing: HpsgActiveConstraint;
  readonly nativeSign?: HpsgSign;
  readonly type: HpsgSign["type"];
  readonly span: HpsgSign["span"];
  readonly tokens: SourceVector<HpsgSign["tokens"][number]>;
  readonly firstToken: HpsgSign["tokens"][number];
  readonly lastToken: HpsgSign["tokens"][number];
  readonly coverage: number[] | JoinedCoverage;
  readonly fs: HpsgSign["fs"];
  readonly history: ReturnType<typeof evidenceHistory>;
  readonly score: number;
  readonly traits: HpsgMotherTraits;
  readonly selection?: SelectedConstruction;
  readonly siteIndices?: SourceVector<number>;
  sign?: HpsgSign;
}

/** Closed coordinate-actions source. Other producing operations retain their
 * own actual semantic fields; a marker never acquires placeholder Actions. */
export interface IndependentActionSource extends NativePayloadSource {
  readonly head: HpsgSynsem["head"];
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly actions: SourceVector<AdviceFrame>;
  readonly instructions: SourceVector<IndependentInstruction>;
  readonly events: SourceVector<HpsgEventSelection>;
  readonly directives: SourceVector<IndependentDirective>;
  readonly coordinations: SourceVector<IndependentCoordination>;
  readonly firstAction: AdviceFrame;
  readonly lastAction: AdviceFrame;
  readonly firstDirective: IndependentDirective;
  readonly lastDirective: IndependentDirective;
  readonly incoming: HpsgSynsem["cont"]["coordinationMarker"];
  readonly terminal: HpsgSynsem["cont"]["instructionRelationMarkers"];
  readonly site: HpsgSiteFeature | undefined;
  readonly siteIndices: SourceVector<number> | undefined;
  readonly technique: IndependentActionTechnique;
  readonly path: HpsgSynsem["cont"]["administrationTechnique"];
  readonly selected?: () => HpsgSynsem;
}

/** A real lexical marker has source/history but no Action members. Its
 * semantic record is the actual terminal record, never a constructed Sign. */
export interface NativeMarkerSource extends NativePayloadSource {
  readonly kind: "marker";
  readonly nativeSign: HpsgSign;
  readonly semantic: HpsgSynsem;
}

/** These terminals retain their actual native Sign. Neither input has
 * the completed Action/Event fields of a coordinated source. */
export interface ProcedureEventInputSource extends NativePayloadSource {
  readonly kind: "procedure-action" | "procedure-event";
  readonly nativeSign: HpsgSign;
  readonly semantic: HpsgSynsem;
}

/** The original head-marker operation still carries the body's real Actions.
 * The distinct kind keeps its marker operation out of Action coordination. */
export interface MarkedIndependentActionSource extends IndependentActionSource {
  readonly kind: "marked-independent-actions";
  readonly producing: MarkedIndependentActionConstraint;
}

/** Actual source alternatives carried by the one registered native operation.
 * A lexical marker retains its own native fields and has no Action placeholders. */
export type NativeUnificationSource = IndependentActionSource | NativeMarkerSource |
  NativeConditionScopeSource | PreparedTransferSource | ProcedureEventInputSource |
  BoundProcedureEventSource | NativeScalarOperandSource | ProcedureMethodInputSource | BoundProcedureMethodSource |
  NativeProcedureSequenceSource;

export function nativeMarkerSource(sign: HpsgSign, producing: HpsgActiveConstraint): NativeMarkerSource {
  if (sign.type !== "connector-sign" || !sign.tokens.length)
    throw new TypeError("A native marker source requires its actual lexical daughter");
  return {
    kind: "marker", producing, nativeSign: sign, sign, semantic: sign.synsem,
    type: sign.type, span: sign.span, tokens: sign.tokens,
    firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
    coverage: sign.consumedTokenIndices, fs: sign.fs, history: evidenceHistory(sign), score: sign.score,
    traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings }
  };
}

/** The same native head-marker schema applies to the declared leading source.
 * Its left daughter supplies no relation endpoint. The original marker and
 * all right-body payload vectors therefore remain available to later scope. */
export function leadingIndependentActionSource(
  producing: MarkedIndependentActionConstraint, marker: NativeMarkerSource, body: IndependentActionSource,
  start: number, split: number, end: number
): MarkedIndependentActionSource {
  if (marker.span.start !== start || marker.span.end !== split || body.span.start !== split || body.span.end !== end)
    throw new TypeError("Native leading marker requires its original adjacent source support");
  const terminal = marker.semantic.cont.instructionRelationMarkers;
  if (marker.semantic.cont.coordinationMarker || terminal?.length !== 1 ||
      terminal[0].kind !== AdviceRelation.Then || !terminal[0].implicit ||
      body.incoming || body.terminal?.length)
    throw new TypeError("Native leading Action source requires its declared implicit marker");
  const selection = selectNativeActionConstruction(marker.nativeSign, body);
  if (!selection || selection.motherType !== "head-marker-phrase" ||
      selection.construction.kind !== "head-marker" || selection.construction.operation !== "unify" ||
      selection.construction.headSide !== "right")
    throw new TypeError("Native leading Action source lost its original head-marker schema");
  const tokens = joinedTokens(marker.tokens, body.tokens);
  const coverage = joinedCoverage(marker.coverage, body.coverage);
  const history = EvidenceHistory.withRule(marker.history, body.history, "hpsg.phrase.unify-adjacent", coverage);
  const traits: HpsgMotherTraits = {
    construction: {
      kind: selection.construction.kind, operation: selection.construction.operation,
      headSide: selection.construction.headSide, leftType: marker.type, rightType: body.type
    },
    warnings: appendUniqueStructured(marker.traits.warnings, body.traits.warnings)
  };
  let source: MarkedIndependentActionSource;
  const selected = deferSelectedSynsem(() => independentSourceSynsem(source), () => source);
  const fs = combineSignFeatureStructures(marker.fs, body.fs, selection.motherType,
    selection.construction.headSide, selected);
  if (!fs) throw new TypeError("Native leading Action source did not unify its original typed graph");
  source = {
    kind: "marked-independent-actions", producing, type: selection.motherType,
    span: { start, end }, tokens, coverage, firstToken: marker.firstToken, lastToken: body.lastToken,
    fs, history, score: marker.score + body.score + 1, traits, selection,
    head: scopeDirectiveHead(body.head), clause: body.clause,
    actions: body.actions, instructions: body.instructions, events: body.events,
    directives: body.directives, coordinations: body.coordinations,
    firstAction: body.firstAction, lastAction: body.lastAction,
    firstDirective: body.firstDirective, lastDirective: body.lastDirective,
    incoming: undefined, terminal, site: body.site, siteIndices: body.siteIndices,
    technique: body.technique, path: body.path, selected
  };
  recordConditionSource(source, marker, body);
  return source;
}

/** An ordinary selected unification retains its semantic record separately
 * from its source vectors. The operation input exposes only the original
 * readers' fields; the payload itself is never a Sign. */
type NativeScalarResultConstraint = ScalarUnificationConstraint | GuardedScalarConstraint | ScopePredicateConstraint;
type NativeScalarInputConstraint = NativeScalarResultConstraint;

interface NativeScalarSourceBase<TProducing extends NativeScalarInputConstraint> extends NativePayloadSource {
  readonly producing: TProducing;
  readonly semantic: HpsgSynsem;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly selectedScheduleDaughters?: HpsgSign["selectedScheduleDaughters"];
}

export interface NativeScalarInputSource<TProducing extends NativeScalarInputConstraint = ScalarUnificationConstraint>
  extends NativeScalarSourceBase<TProducing> {
  readonly kind: "scalar-input";
  readonly nativeSign: HpsgSign;
}

export interface NativeScalarUnificationSource<TProducing extends NativeScalarResultConstraint = ScalarUnificationConstraint>
  extends NativeScalarSourceBase<TProducing> {
  readonly kind: "scalar-unification";
  readonly conditionPredicate?: HpsgSign;
  readonly history: EvidenceHistory;
  /** The original factory records this only after its live native acceptance. */
  readonly recordSchedule: boolean;
}

export type NativeScalarSource<TProducing extends NativeScalarResultConstraint = ScalarUnificationConstraint> =
  NativeScalarInputSource<TProducing> | NativeScalarUnificationSource<TProducing>;

export type NativeScalarOperandSource = NativeScalarInputSource<NativeScalarInputConstraint> |
  NativeScalarUnificationSource<NativeScalarResultConstraint>;

/** Retain the actual original leaf for its declared scalar or predicate role.
 * The same constructor never turns an unresolved PRN into a predicate. */
export function nativeScalarSource<TProducing extends NativeScalarInputConstraint>(sign: HpsgSign,
  producing: TProducing): NativeScalarInputSource<TProducing> {
  return {
    kind: "scalar-input", producing, nativeSign: sign, semantic: sign.synsem, conditionInput: sign,
    type: sign.type, span: sign.span, tokens: sign.tokens,
    firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
    coverage: sign.consumedTokenIndices, fs: sign.fs, history: evidenceHistory(sign), score: sign.score,
    traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings },
    siteIndices: sign.siteTokenIndices, selectedScheduleDaughters: sign.selectedScheduleDaughters, sign
  };
}

function openSelectedScheduleSources(
  left: HpsgConditionInput, right: HpsgConditionInput, coverage: JoinedCoverage
): HpsgSign["selectedScheduleDaughters"] {
  if (!left.selectedScheduleDaughters?.length && !right.selectedScheduleDaughters?.length) return undefined;
  const start = Math.min(left.span.start, right.span.start), end = Math.max(left.span.end, right.span.end);
  const complete = coverage.ascending && coverage.first === start && coverage.last + 1 === end &&
    coverage.length === end - start;
  let consumed: Set<number> | undefined;
  const has = (index: number) => {
    if (complete) return start <= index && index < end;
    if (!consumed) {
      consumed = new Set<number>();
      const cursor = new SourceCursor(coverage);
      for (let value = cursor.next(); value !== undefined; value = cursor.next()) consumed.add(value);
    }
    return consumed.has(index);
  };
  let selected: Array<NonNullable<HpsgSign["selectedScheduleDaughters"]>[number]> | undefined;
  for (const slots of [left.selectedScheduleDaughters, right.selectedScheduleDaughters]) {
    if (!slots) continue;
    for (const slot of slots) {
      for (const index of slot.tokenIndices) if (!has(index)) {
        (selected ??= []).push(slot);
        break;
      }
    }
  }
  return selected;
}

/** Run the original ordinary selection, preparation, unification and
 * finalization on actual source operands. The certified producing interface
 * and shared Work admission remain the existing caller's responsibility. */
export function composeNativeScalarSource<TProducing extends NativeScalarResultConstraint>(
  producing: TProducing,
  leftSource: NativeUnificationSource, rightSource: NativeUnificationSource,
  leftInput: HpsgFinalizationInput & Pick<HpsgSign, "construction">,
  rightInput: HpsgFinalizationInput & Pick<HpsgSign, "construction">,
  context: HpsgUnificationContext, completeSourceLimit?: number,
  acceptMother?: HpsgMotherAcceptance, temporal?: import("./schedule-constituents").ScheduleConstituents,
  requiredHead?: "administration" | "preparation-use",
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem
): NativeScalarUnificationSource<TProducing> | undefined {
  // The bounded producer owns the selected construction. Re-inferring it
  // here from clinical family names loses new, otherwise licensed joins.
  const operation = producing.kind === "scope-predicate" ? "unify" : producing.sourceOperation ?? "unify";
  const selected = selectedCombinedMeaning(leftSource, rightSource, leftInput, rightInput,
    producing.type === "site-coordination-phrase" ? "coordinate-sites" : operation,
    context, acceptMother, completeSourceLimit, temporal, requiredHead, projectClosedProgram);
  if (!selected) return;
  const { selectedConstruction: construction, prepared, finalized, score, recordSchedule } = selected;
  const semantic = finalized.relationView ? finalized.relationView.materialize(finalized.synsem) : finalized.synsem;
  if (producing.kind !== "scope-predicate" && producing.displacedClock === "selected") {
    // A lexical head beside the boundary is only a candidate. The actual
    // native Clock must survive on that selected Action and consume its own
    // punctuation, not become a free schedule or migrate to another member.
    const clocks = leftInput.synsem.valence.temporal?.clocks, bound = semantic.valence.temporal?.clocks;
    const body = rightInput.synsem.valence.instructionActions;
    if (!clocks?.length || !bound?.length || body?.length !== 1) return;
    const edge = leftSource.lastToken;
    const sameBoundary = (range?: TextRange) => range?.start === edge.sourceStart && range.end === edge.sourceEnd;
    if (sameBoundary(semantic.cont.coordinationMarker?.sourceRange) ||
        semantic.cont.instructionRelationMarkers?.some(link => sameBoundary(link.sourceRange))) return;
    const owner = selectedActionOrigin(body[0]);
    // Clock arguments retain their source order in the registered temporal
    // graph. Skip clocks already on the body; every fronted point must have
    // been selected by this very Action, including both disjuncts.
    let index = 0;
    for (const clock of bound) {
      const point = clocks[index].arguments?.[0];
      if (!point) return;
      if (clock.arguments?.[0] !== point) continue;
      if (clock.selectedScope !== "procedure" || !clock.owner || selectedActionOrigin(clock.owner) !== owner) return;
      if (++index === clocks.length) break;
    }
    if (index !== clocks.length) return;
  }
  const fs = combineSignFeatureStructures(leftSource.fs, rightSource.fs, construction.motherType,
    construction.construction.headSide, combinedFeatureSelection(leftInput, rightInput, construction, prepared, finalized, semantic));
  if (!fs) return;
  const tokens = joinedTokens(leftSource.tokens, rightSource.tokens);
  let coverage = joinedCoverage(leftSource.coverage, rightSource.coverage);
  if (prepared.actionAdjunctTokens?.length) coverage = joinedCoverage(coverage, prepared.actionAdjunctTokens);
  if (coverage.length !== finalized.consumedCount)
    throw new TypeError("Native unification lost its selected source coverage");
  const span = { start: Math.min(leftInput.span.start, rightInput.span.start),
    end: Math.max(leftInput.span.end, rightInput.span.end) };
  const traits: HpsgMotherTraits = {
    construction: { kind: construction.construction.kind, operation: construction.construction.operation,
      headSide: construction.construction.headSide, leftType: leftInput.type, rightType: rightInput.type },
    warnings: appendUniqueStructured(leftSource.traits.warnings, rightSource.traits.warnings)
  };
  const a = leftSource.siteIndices ?? leftSource.traits.siteTokenIndices;
  const b = rightSource.siteIndices ?? rightSource.traits.siteTokenIndices;
  const siteIndices = a?.length && b?.length ? new JoinedVector(a, b) : a?.length ? a : b;
  const history = EvidenceHistory.withRules(leftSource.history, rightSource.history,
    combinedEvidenceSources(leftInput, rightInput, prepared, finalized, coverage, "hpsg.phrase.unify-adjacent"));
  const selectedScheduleDaughters = openSelectedScheduleSources(leftInput, rightInput, coverage);
  const conditionInput: NativeScalarSource["conditionInput"] = {
    type: construction.motherType, span, tokens, coverage, synsem: semantic, history,
    construction: traits.construction, warnings: traits.warnings, selectedScheduleDaughters
  };
  const source: NativeScalarUnificationSource<TProducing> = {
    kind: "scalar-unification", producing, semantic, conditionInput, type: construction.motherType,
    conditionPredicate: producing.kind === "scope-predicate" ?
      (producing.leadingDelimiter ? rightSource.nativeSign : leftSource.nativeSign) : undefined,
    span, tokens, coverage, firstToken: leftSource.firstToken, lastToken: rightSource.lastToken,
    fs, history, score, traits, selection: construction, recordSchedule,
    siteIndices, selectedScheduleDaughters
  };
  recordConditionInput(source, conditionInput);
  return source;
}

export function composeNativeCoordinatedIndication<TProducing extends NativeScalarResultConstraint>(
  producing: TProducing,
  leftSource: NativeUnificationSource, rightSource: NativeUnificationSource,
  leftInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">,
  rightInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">,
  semantic: HpsgSynsem,
  acceptMother?: HpsgMotherAcceptance
): NativeScalarUnificationSource<TProducing> | undefined {
  const fs = combineSignFeatureStructures(leftSource.fs, rightSource.fs, "coordination-phrase", undefined, semantic);
  if (!fs) return;
  const tokens = joinedTokens(leftSource.tokens, rightSource.tokens);
  const coverage = joinedCoverage(leftSource.coverage, rightSource.coverage);
  const span = { start: Math.min(leftInput.span.start, rightInput.span.start),
    end: Math.max(leftInput.span.end, rightInput.span.end) };
  const traits: HpsgMotherTraits = {
    construction: { kind: "coordination", operation: "unify", leftType: leftInput.type, rightType: rightInput.type },
    warnings: appendUniqueStructured(leftSource.traits.warnings, rightSource.traits.warnings)
  };
  const a = leftSource.siteIndices ?? leftSource.traits.siteTokenIndices;
  const b = rightSource.siteIndices ?? rightSource.traits.siteTokenIndices;
  const siteIndices = a?.length && b?.length ? new JoinedVector(a, b) : a?.length ? a : b;
  const history = EvidenceHistory.withRules(leftSource.history, rightSource.history, [{ rule: "hpsg.cx.prn.coordination", coverage }]);
  const selectedScheduleDaughters = openSelectedScheduleSources(leftInput, rightInput, coverage);
  const conditionInput: NativeScalarSource["conditionInput"] = {
    type: "coordination-phrase", span, tokens, coverage, synsem: semantic, history,
    construction: traits.construction, warnings: traits.warnings, selectedScheduleDaughters
  };
  const source: NativeScalarUnificationSource<TProducing> = {
    kind: "scalar-unification", producing, semantic, conditionInput, type: "coordination-phrase",
    span, tokens, coverage, firstToken: leftSource.firstToken, lastToken: rightSource.lastToken,
    fs, history, score: leftSource.score + rightSource.score + 1, traits, recordSchedule: false,
    siteIndices, selectedScheduleDaughters
  };
  recordConditionInput(source, conditionInput);
  if (acceptMother) {
    if (!acceptMother.native) throw new TypeError("The original acceptance has no scalar source observation");
    if (!acceptMother.native(source)) return;
  }
  if (producing.kind === "scope-predicate") {
    return { ...source, conditionPredicate: materializeNativeScalarSource(source) };
  }
  return source;
}

export function materializeNativeScalarSource(source: NativeScalarOperandSource): HpsgSign {
  if (source.kind === "scalar-input") return source.nativeSign;
  if (source.sign) return source.sign;
  const traits = { ...source.traits, siteTokenIndices: selectedUniqueSourceIndices(source.siteIndices) };
  const sign = materializeSelectedSign(source.type, source.span, source.tokens, source.semantic,
    source.fs, source.history, source.score, traits, source.coverage, source.selectedScheduleDaughters);
  motherSources.get(sign)!.nativePayload = source;
  return source.sign = sign;
}

/** The scoped operation owns an actual semantic record and original native
 * support. Its operation input is a stable semantic/source view, never a Sign
 * used by Work or a projected independent-Action source. */
export interface NativeConditionScopeSource<TProducing extends HpsgActiveConstraint = HpsgActiveConstraint>
  extends NativePayloadSource {
  readonly producing: TProducing;
  readonly history: EvidenceHistory;
  readonly recordSchedule: boolean;
  readonly operation: "scope";
  readonly semantic: HpsgSynsem;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly conditionPredicate: HpsgSign;
  readonly selectedScheduleDaughters?: HpsgSign["selectedScheduleDaughters"];
  readonly siteIndices?: SourceVector<number>;
}

/** Execute the original selected Condition construction on its actual native
 * daughters. The original factory supplies the producing incidence and live
 * predicate witness; no broad combine executor or materialized daughter is
 * involved in selection, preparation, closure or proof composition. */
export function composeNativeConditionScope<TProducing extends HpsgActiveConstraint>(
  producing: TProducing,
  leftSource: NativeUnificationSource, rightSource: NativeUnificationSource,
  leftInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">,
  rightInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">,
  predicateSources: { readonly left?: HpsgSign; readonly right?: HpsgSign },
  context: HpsgUnificationContext, completeSourceLimit?: number,
  acceptMother?: HpsgMotherAcceptance, temporal?: import("./schedule-constituents").ScheduleConstituents,
  requiredHead?: "administration" | "preparation-use",
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem
): NativeConditionScopeSource<TProducing> | undefined {
  const selected = selectedCombinedMeaning(leftSource, rightSource, leftInput, rightInput, "scope",
    context, acceptMother, completeSourceLimit, temporal, requiredHead, projectClosedProgram, predicateSources);
  if (!selected) return;
  const { selectedConstruction: selection, prepared, finalized, score, recordSchedule } = selected;
  const left = leftInput, right = rightInput;
  const predicateSign = selection.construction.headSide === "left" ? predicateSources.right : predicateSources.left;
  if (!predicateSign) throw new TypeError("Native scope requires its actual current predicate witness");
  const semantic = finalized.relationView ? finalized.relationView.materialize(finalized.synsem) : finalized.synsem;
  const tokens = joinedTokens(leftSource.tokens, rightSource.tokens);
  const coverage = joinedCoverage(leftSource.coverage, rightSource.coverage);
  if (prepared.actionAdjunctTokens?.length)
    throw new TypeError("The scope preparation cannot contribute a unification-only adjunct");
  if (coverage.length !== finalized.consumedCount)
    throw new TypeError("Native scope lost its original selected source coverage");
  const span = { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) };
  const traits: HpsgMotherTraits = {
    construction: { kind: selection.construction.kind, operation: "scope",
      headSide: selection.construction.headSide, leftType: left.type, rightType: right.type },
    warnings: appendUniqueStructured(leftSource.traits.warnings, rightSource.traits.warnings)
  };
  const a = leftSource.siteIndices ?? leftSource.traits.siteTokenIndices;
  const b = rightSource.siteIndices ?? rightSource.traits.siteTokenIndices;
  const siteIndices = a?.length && b?.length ? new JoinedVector(a, b) : a?.length ? a : b;
  const history = EvidenceHistory.withRules(leftSource.history, rightSource.history,
    combinedEvidenceSources(left, right, prepared, finalized, coverage, "hpsg.phrase.unify-adjacent"));
  const fs = combineSignFeatureStructures(leftSource.fs, rightSource.fs, selection.motherType,
    selection.construction.headSide, combinedFeatureSelection(left, right, selection, prepared, finalized, semantic));
  if (!fs) return;
  const selectedScheduleDaughters = openSelectedScheduleSources(left, right, coverage);
  const conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings"> = {
    type: selection.motherType, span, tokens, coverage, synsem: semantic, history,
    selectedScheduleDaughters, construction: traits.construction, warnings: traits.warnings
  };
  const source: NativeConditionScopeSource<TProducing> = {
    operation: "scope", producing, type: selection.motherType, span, tokens, coverage,
    firstToken: leftSource.firstToken, lastToken: rightSource.lastToken,
    fs, history, score, recordSchedule,
    traits, selection, semantic, conditionInput, conditionPredicate: predicateSign,
    selectedScheduleDaughters, siteIndices
  };
  recordConditionInput(source, conditionInput);
  return source;
}

/** Publish exactly this selected native scope. Intermediate daughters retain
 * their original source vectors and are never materialized by this operation. */
export function materializeNativeConditionScope(source: NativeConditionScopeSource): HpsgSign {
  if (source.sign) return source.sign;
  // Scope retains the original appendUnique equation. Its source contract
  // does not imply the independent-Action family's disjoint Site supports.
  const traits = { ...source.traits, siteTokenIndices: selectedUniqueSourceIndices(source.siteIndices) };
  const sign = materializeSelectedSign(source.type, source.span, source.tokens, source.semantic,
    source.fs, source.history, source.score, traits, source.coverage,
    source.selectedScheduleDaughters);
  motherSources.get(sign)!.nativePayload = source;
  return source.sign = sign;
}

/** The local prepared Amount and consuming lexical Method keep a fixed
 * pair of selected Action owners. Later Time/Site operations retain these
 * records; independent command prefixes are not assembled by this operation. */
interface PreparedTransferFields extends NativePayloadSource {
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly kind: "prepared-transfer";
  readonly producing: PreparedTransferConstraint;
  readonly semantic: HpsgSynsem;
  readonly actions: SourceVector<AdviceFrame>;
  readonly directives: NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>;
  readonly coordinations: NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>;
}

export interface NativePreparedTransferSource extends PreparedTransferFields {
  readonly stage: "preparation" | "recipient";
  readonly nativeSign: HpsgSign;
}

export interface MarkedPreparedTransferSource extends PreparedTransferFields {
  readonly stage: "marked";
}

export interface PreparedAdministrationSource extends PreparedTransferFields {
  readonly stage: "administration";
}

export type PreparedTransferSource = NativePreparedTransferSource |
  MarkedPreparedTransferSource | PreparedAdministrationSource;

export function nativePreparedTransferSource(sign: HpsgSign,
  producing: PreparedTransferConstraint, stage: NativePreparedTransferSource["stage"]
): NativePreparedTransferSource {
  return {
    kind: "prepared-transfer", stage, producing, nativeSign: sign, sign, semantic: sign.synsem,
    conditionInput: sign,
    type: sign.type, span: sign.span, tokens: sign.tokens,
    firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
    coverage: sign.consumedTokenIndices, fs: sign.fs, history: evidenceHistory(sign), score: sign.score,
    traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings },
    actions: sign.synsem.valence.instructionActions!,
    directives: sign.synsem.valence.instructionDirectives!,
    coordinations: sign.synsem.valence.instructionCoordinations ?? []
  };
}

function selectedPreparedTransferSource<TStage extends "marked" | "administration">(
  producing: PreparedTransferConstraint, stage: TStage,
  left: PreparedTransferSource, right: NativeMarkerSource | NativePreparedTransferSource,
  selection: SelectedConstruction, prepared: PreparedCombineDaughters, finalized: FinalizedCombinedSynsem
): (PreparedTransferFields & { readonly stage: TStage }) | undefined {
  const semantic = finalized.relationView ? finalized.relationView.materialize(finalized.synsem) : finalized.synsem;
  const tokens = joinedTokens(left.tokens, right.tokens), coverage = joinedCoverage(left.coverage, right.coverage);
  const evidence: NativeEvidenceSource[] = [];
  if (finalized.scopedGuardEvidence) evidence.push({ rule: "hpsg.cx.guard.administration-scope", coverage });
  if (prepared.hasPreparation) evidence.push({ rule: "hpsg.cx.preparation-use", coverage });
  if (finalized.relativePoint) evidence.push({ rule: RELATIVE_ADMINISTRATION_POINT_RULE,
    coverage, scheduleFields: ["count"] });
  if (prepared.qualifiedDaypartTokens) evidence.push({ rule: FIXED_CLOCK_DAYPART_QUALIFICATION_RULE,
    coverage: prepared.qualifiedDaypartTokens });
  if (finalized.unresolvedSource) evidence.push({ rule: "hpsg.cx.unresolved-directive", lexicalCategory: "instruction",
    coverage: unresolvedSourceTokenIndices(left.conditionInput, right.nativeSign, finalized.unresolvedSource) });
  evidence.push({ rule: "hpsg.phrase.unify-adjacent", coverage });
  const history = EvidenceHistory.withRules(left.history, right.history, evidence);
  const traits: HpsgMotherTraits = {
    construction: { kind: selection.construction.kind, operation: selection.construction.operation,
      headSide: selection.construction.headSide, leftType: left.type, rightType: right.type },
    siteTokenIndices: appendUnique(left.traits.siteTokenIndices, right.traits.siteTokenIndices),
    warnings: appendUniqueStructured(left.traits.warnings, right.traits.warnings)
  };
  const fs = combineSignFeatureStructures(left.fs, right.fs, selection.motherType,
    selection.construction.headSide, semantic);
  if (!fs) return;
  const span = { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) };
  const conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings"> = {
    type: selection.motherType, span, tokens, coverage, synsem: semantic, history,
    construction: traits.construction, warnings: traits.warnings
  };
  const source = {
    kind: "prepared-transfer" as const, stage, producing, type: selection.motherType,
    span, tokens, coverage, conditionInput,
    firstToken: left.firstToken, lastToken: right.lastToken,
    fs, history, score: left.score + right.score + 1, traits, selection, semantic,
    actions: semantic.valence.instructionActions!,
    directives: semantic.valence.instructionDirectives!,
    coordinations: semantic.valence.instructionCoordinations ?? []
  };
  recordConditionSource(source, left, right);
  return source;
}

/** Both inputs are actual lexical/native Signs. The original selection and
 * semantic deduction run once; their mother is retained directly as D. */
export function markedPreparedTransferSource(producing: PreparedTransferConstraint,
  preparation: NativePreparedTransferSource, marker: NativeMarkerSource, context: HpsgUnificationContext,
  acceptMother?: HpsgMotherAcceptance, completeSourceLimit?: number,
  temporal?: import("./schedule-constituents").ScheduleConstituents,
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem
): MarkedPreparedTransferSource | undefined {
  const selected = selectedCombinedSource(preparation.nativeSign, marker.nativeSign, context,
    acceptMother, completeSourceLimit, temporal, undefined, projectClosedProgram);
  if (!selected) return;
  return selectedPreparedTransferSource(producing, "marked", preparation, marker,
    selected.selectedConstruction, selected.prepared, selected.finalized);
}

/** Select the recipient with the same prepared-Amount operation used by
 * ordinary native constructors. The boundary consists of actual source facts,
 * not an array-shaped Sign or a materialized preparation prefix. */
export function preparedAdministrationSource(producing: PreparedTransferConstraint,
  preparation: MarkedPreparedTransferSource, recipient: NativePreparedTransferSource,
  context: HpsgUnificationContext, acceptMother?: HpsgMotherAcceptance,
  completeSourceLimit?: number, _temporal?: import("./schedule-constituents").ScheduleConstituents,
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem
): PreparedAdministrationSource | undefined {
  const selected = preselectInstructionConditionDaughters(preparation.conditionInput, recipient.nativeSign, context);
  if (!selected) return;
  const { left, right, leftCondition, rightCondition, requiresPreparationUse } = selected;
  const selection = selectHpsgConstruction(left, right, { left: leftCondition, right: rightCondition });
  if (!selection || selection.construction.operation !== "coordinate-actions") return;
  // This selected operation has a preparation Amount and one lexical Method.
  // Classification excludes temporal, PRN and selected Event fields; the later
  // unification-only stages cannot contribute. Share the original common stage.
  const prepared = prepareCommonCombineDaughters(left, right, "coordinate-actions", requiresPreparationUse, context);
  if (!prepared?.hasPreparation) return;
  const semantic = actionCoordinationSynsem(left, right, prepared.selectedLeft, prepared.selectedRight, context);
  if (!semantic) return;
  const leftHeads = selection.construction.headSide === "left";
  const finalized = finalizeCombinedSynsem(left, right, leftHeads ? left : right, leftHeads ? right : left,
    selection, prepared, semantic, context, acceptMother, completeSourceLimit);
  if (!finalized) return;
  const projected = projectClosedProgram ? { ...finalized, synsem: projectClosedProgram(finalized.synsem) } : finalized;
  return selectedPreparedTransferSource(producing, "administration", preparation, recipient,
    selection, prepared, projected);
}

export function materializePreparedTransferSource(source: PreparedTransferSource): HpsgSign {
  if (source.sign) return source.sign;
  const sign = materializeSelectedSign(source.type, source.span, source.tokens, source.semantic,
    source.fs, source.history as EvidenceHistory, source.score, source.traits, source.coverage);
  const original = motherSources.get(sign)!;
  original.nativePayload = source;
  return source.sign = sign;
}

/** One completed original head-adjunct operation. Its fixed semantic record
 * is needed by native endpoint and local argument publication. It is a new
 * Action atom, not the concatenation of its two different input kinds. */
export interface BoundProcedureEventSource extends IndependentActionSource {
  readonly type: "head-adjunct-phrase";
  readonly kind: "bound-procedure-event";
  readonly semantic: HpsgSynsem;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
}

export function procedureEventPayload(context: HpsgUnificationContext,
  classify: (sign: HpsgSign) => ProcedureEventInputConstraint | undefined) {
  return {
    native(sign: HpsgSign, observed?: ProcedureEventInputConstraint): ProcedureEventInputSource | undefined {
      // The registered declaration may retain another original operation on
      // this same leaf. Keep that observed interface and its incidence roles.
      const producing = observed ?? classify(sign);
      if (!producing) return;
      return {
        kind: producing.kind, producing, nativeSign: sign, semantic: sign.synsem,
        type: sign.type, span: sign.span, tokens: sign.tokens,
        firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
        coverage: sign.consumedTokenIndices, fs: sign.fs,
        history: evidenceHistory(sign), score: sign.score,
        traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings },
        sign
      };
    },
    compose(producing: IndependentActionConstraint, left: ProcedureEventInputSource,
      right: ProcedureEventInputSource, start: number, split: number, end: number,
      accept?: HpsgMotherAcceptance, completeSourceLimit?: number,
      projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem): BoundProcedureEventSource {
      if (left.kind !== "procedure-action" || right.kind !== "procedure-event" ||
          left.span.start !== start || left.span.end !== split || right.span.start !== split || right.span.end !== end)
        throw new TypeError("Native procedure Event requires its original adjacent Action and Event inputs");
      const selected = selectedCombinedSource(left.nativeSign, right.nativeSign, context, accept, completeSourceLimit,
        undefined, undefined, projectClosedProgram);
      if (!selected) throw new TypeError("Declared procedure Event source did not select its original operation");
      const { selectedConstruction: selection, prepared, finalized, score } = selected;
      if (selection.motherType !== "head-adjunct-phrase" ||
          selection.construction.kind !== "head-adjunct" || selection.construction.operation !== "unify" ||
          selection.construction.headSide !== "left" || finalized.relationView || finalized.relativePoint ||
          finalized.scopedGuardEvidence || finalized.unresolvedSource || prepared.hasPreparation ||
          prepared.qualifiedDaypartTokens || prepared.actionAdjunctTokens || selected.source)
        throw new TypeError("Declared procedure Event source has an unresolved native source obligation");
      const semantic = finalized.synsem, { valence, cont } = semantic;
      const actions = valence.instructionActions!, directives = valence.instructionDirectives!;
      const instructions = valence.instructions!, events = cont.eventSelections!;
      const tokens = joinedTokens(left.tokens, right.tokens), coverage = joinedCoverage(left.coverage, right.coverage);
      const fs = combineSignFeatureStructures(left.fs, right.fs, selection.motherType,
        selection.construction.headSide, semantic);
      if (!fs) throw new TypeError("Declared procedure Event source did not unify its original typed graph");
      const history = EvidenceHistory.withRule(left.history, right.history, "hpsg.phrase.unify-adjacent", coverage);
      const traits: HpsgMotherTraits = {
        construction: { kind: selection.construction.kind, operation: selection.construction.operation,
          headSide: selection.construction.headSide, leftType: left.type, rightType: right.type },
        siteTokenIndices: appendUnique(left.traits.siteTokenIndices, right.traits.siteTokenIndices),
        warnings: appendUniqueStructured(left.traits.warnings, right.traits.warnings)
      };
      const span = { start, end };
      const conditionInput: BoundProcedureEventSource["conditionInput"] = {
        type: selection.motherType, span, tokens, coverage, synsem: semantic, history,
        construction: traits.construction, warnings: traits.warnings
      };
      const source: BoundProcedureEventSource = {
        kind: "bound-procedure-event", producing, semantic, conditionInput,
        type: selection.motherType, span, tokens, coverage,
        firstToken: left.firstToken, lastToken: right.lastToken, fs, history, score, traits, selection,
        head: semantic.head, clause: cont.clauseKind, actions,
        instructions, events: events as HpsgEventSelection[], directives: directives as IndependentDirective[],
        coordinations: (valence.instructionCoordinations ?? []) as IndependentCoordination[],
        firstAction: actions[0], lastAction: actions[actions.length - 1],
        firstDirective: directives[0], lastDirective: directives[directives.length - 1],
        incoming: cont.coordinationMarker, terminal: cont.instructionRelationMarkers,
        site: valence.site, siteIndices: traits.siteTokenIndices, technique: producing.technique,
        path: cont.administrationTechnique, selected: () => semantic
      };
      recordConditionSource(source, left, right);
      return source;
    }
  };
}

/** Actual native terminals of the Method/material operation. The Method
 * may nominate an Action whose material has not yet entered its coverage. */
export interface ProcedureMethodInputSource extends NativePayloadSource {
  readonly kind: "procedure-method" | "procedure-material";
  readonly nativeSign: HpsgSign;
  readonly semantic: HpsgSynsem;
}

/** Initial fixed-size procedure result. Its Method, Event and row remain
 * actual selected objects. Growing procedure sequences use retained columns
 * and a Method range source rather than copying this semantic record. */
export interface BoundProcedureMethodSource extends NativePayloadSource {
  readonly kind: "bound-procedure-method";
  readonly producing: ProcedureAtomConstraint;
  readonly history: EvidenceHistory;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly type: "head-adjunct-phrase";
  readonly semantic: HpsgSynsem;
  /** Present only for the separately declared growing sequence extension. */
  readonly method?: ProcedureMethodSource;
}

/** The original sparse procedure sequence keeps selected Action, local row,
 * Event and temporal-edge columns independently. It is not an independent
 * coordination source and never claims the one-row-per-Action invariant. */
export interface NativeProcedureSequenceSource extends NativePayloadSource {
  readonly kind: "procedure-sequence";
  readonly producing: ProcedureSequenceConstraint;
  readonly procedure: ProcedureSequenceSource;
  readonly incoming: HpsgSynsem["cont"]["coordinationMarker"];
  readonly terminal: HpsgSynsem["cont"]["instructionRelationMarkers"];
  readonly selected: () => HpsgSynsem;
}

export function procedureMethodPayload(context: HpsgUnificationContext,
  classify: (sign: HpsgSign) => ProcedureMethodInputConstraint | undefined) {
  return {
    materialize: materializeProcedureMethodPayload,
    native(sign: HpsgSign): ProcedureMethodInputSource | undefined {
      const producing = classify(sign);
      if (!producing) return;
      return {
        kind: producing.kind, producing, nativeSign: sign, sign, semantic: sign.synsem,
        type: sign.type, span: sign.span, tokens: sign.tokens,
        firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
        coverage: sign.consumedTokenIndices, fs: sign.fs, history: evidenceHistory(sign), score: sign.score,
        traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings }
      };
    },
    compose(producing: ProcedureAtomConstraint, left: ProcedureMethodInputSource, right: ProcedureMethodInputSource,
      start: number, split: number, end: number, accept?: HpsgMotherAcceptance,
      completeSourceLimit?: number, projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem): BoundProcedureMethodSource {
      if (left.kind !== "procedure-method" || right.kind !== "procedure-material" ||
          left.span.start !== start || left.span.end !== split || right.span.start !== split || right.span.end !== end)
        throw new TypeError("Native Method/material source requires its original adjacent operands");
      const selected = selectedCombinedSource(left.nativeSign, right.nativeSign, context, accept, completeSourceLimit,
        undefined, undefined, projectClosedProgram);
      if (!selected) throw new TypeError("Declared Method/material source did not select its original operation");
      const { selectedConstruction: selection, prepared, finalized, score } = selected;
      if (selection.motherType !== "head-adjunct-phrase" || selection.construction.kind !== "head-adjunct" ||
          selection.construction.operation !== "unify" || selection.construction.headSide !== "left" ||
          finalized.relationView || finalized.relativePoint || finalized.scopedGuardEvidence ||
          finalized.unresolvedSource || prepared.hasPreparation || prepared.qualifiedDaypartTokens ||
          prepared.actionAdjunctTokens || selected.source)
        throw new TypeError("Declared Method/material source has an unresolved original source obligation");
      const semantic = finalized.synsem;
      const method = producing.sequence ? procedureMethodSource(semantic.head.method!) : undefined;
      if (producing.sequence && !method)
        throw new TypeError("Declared growing Method source lost its actual lexical range");
      const tokens = joinedTokens(left.tokens, right.tokens), coverage = joinedCoverage(left.coverage, right.coverage);
      const fs = combineSignFeatureStructures(left.fs, right.fs, selection.motherType,
        selection.construction.headSide, semantic);
      if (!fs) throw new TypeError("Declared Method source did not unify its original typed graph");
      const history = EvidenceHistory.withRule(left.history, right.history, "hpsg.phrase.unify-adjacent", coverage);
      const span = { start, end };
      const traits: HpsgMotherTraits = {
        construction: { kind: selection.construction.kind, operation: selection.construction.operation,
          headSide: selection.construction.headSide, leftType: left.type, rightType: right.type },
        siteTokenIndices: appendUnique(left.traits.siteTokenIndices, right.traits.siteTokenIndices),
        warnings: appendUniqueStructured(left.traits.warnings, right.traits.warnings)
      };
      const conditionInput: BoundProcedureMethodSource["conditionInput"] = {
        type: selection.motherType, span, tokens, coverage, synsem: semantic, history,
        construction: traits.construction, warnings: traits.warnings
      };
      const source: BoundProcedureMethodSource = {
        kind: "bound-procedure-method", producing, semantic, method, conditionInput,
        type: selection.motherType, span, tokens, coverage,
        firstToken: left.firstToken, lastToken: right.lastToken, fs, history, score, selection, traits
      };
      recordConditionSource(source, left, right);
      return source;
    }
  };
}


/** Publish the requested original Method result once. The actual source
 * identity remains the key for subsequent native table and graph reads. */
export function materializeProcedureMethodPayload(source: BoundProcedureMethodSource): HpsgSign {
  if (source.sign) return source.sign;
  const sign = materializeSelectedSign(source.type, source.span, source.tokens, source.semantic,
    source.fs, source.history, source.score, source.traits, source.coverage);
  const original = motherSources.get(sign);
  if (!original) throw new TypeError("Constructed native Method Sign lost its original source record");
  original.nativePayload = source;
  return source.sign = sign;
}

/** Publish the original canonical record from already selected retained
 * columns. No Action, Event, directive, local instruction or edge is rebound. */
function publishProcedureSequence(columns: MaterializedProcedureSequence): HpsgSynsem {
  const valence = constructUnifiedValence({
    instructionActions: columns.actions, instructionDirectives: columns.directives,
    instructions: columns.instructions, site: columns.site
  });
  const cont = constructUnifiedContent({ clauseKind: columns.clause, administrationTechnique: columns.path });
  cont.eventSelections = columns.events;
  if (columns.relations !== undefined) cont.instructionRelations = columns.relations;
  return {
    head: columns.head ?? constructUnifiedHead(columns.method, undefined, undefined, undefined),
    valence, cont, nonlocal: EMPTY_UNIFIED_NONLOCAL
  };
}

function procedureSequenceSynsem(source: NativeProcedureSequenceSource): HpsgSynsem {
  const body = materializeProcedureSequenceSource(source.procedure, publishProcedureSequence);
  const marked = source.terminal?.length
    ? withSelectedInstructionRelations(body, body.cont.instructionRelations ?? [], source.terminal) : body;
  return source.incoming ? { ...marked, cont: { ...marked.cont, coordinationMarker: source.incoming } } : marked;
}

export type ProcedureSequenceOperand = NativeProcedureSequenceSource | NativeMarkerSource |
  BoundProcedureMethodSource | ProcedureEventInputSource | NativeScalarOperandSource;
type ProcedureSequenceInputConstraint = ProcedureSequenceConstraint | ProcedureSequenceMarkerConstraint;

/** The original Before/After and head-marker operations on their certified
 * sparse source columns. Native terminals and the fixed Method/material
 * result retain their actual semantic records; larger prefixes never ask for
 * a canonical SYNSEM or an intermediate Sign. */
export function procedureSequencePayload(_context: HpsgUnificationContext,
  classify: (sign: HpsgSign) => ProcedureSequenceInputConstraint | undefined) {
  const bodies = new WeakMap<ProcedureSequenceOperand, ProcedureSequenceSource>();
  function input(source: ProcedureSequenceOperand): ProcedureSequenceInputConstraint | ProcedureMethodOccurrence | undefined {
    if (source.kind === "procedure-sequence") return source.producing;
    if (source.kind === "bound-procedure-method") return source.producing.sequence;
    if (source.kind === "scalar-unification" || source.kind === "scalar-input")
      return source.producing.kind === "scalar-unification" ? source.producing.procedureSequence : undefined;
    return source.nativeSign ? classify(source.nativeSign) : undefined;
  }
  function body(source: ProcedureSequenceOperand): ProcedureSequenceSource {
    if (source.kind === "procedure-sequence") return source.procedure;
    const previous = bodies.get(source);
    if (previous) return previous;
    if (source.kind === "marker" || source.kind === "procedure-event")
      throw new TypeError("A procedure boundary requires its actual selected Action body");
    const semantic = source.semantic;
    const method = source.kind === "bound-procedure-method" ? source.method : undefined;
    const producing = input(source);
    const technique = producing && ("kind" in producing
      ? producing.kind === "procedure-sequence" ? producing.technique : undefined
      : procedureSequenceLeafTechnique(producing.technique));
    if (!technique)
      throw new TypeError("A procedure leaf requires its actual singleton technique observation");
    const result = procedureSequenceSource({
      head: semantic.head, method, technique, path: semantic.cont.administrationTechnique,
      site: semantic.valence.site, actions: semantic.valence.instructionActions!,
      directives: semantic.valence.instructionDirectives!, instructions: semantic.valence.instructions,
      events: semantic.cont.eventSelections, relations: semantic.cont.instructionRelations,
      clause: semantic.cont.clauseKind,
      sourceStart: source.firstToken.sourceStart, sourceEnd: source.lastToken.sourceEnd
    });
    bodies.set(source, result);
    return result;
  }
  return {
    materialize: materializeProcedureSequencePayload,
    native(sign: HpsgSign, observed?: ProcedureSequenceInputConstraint): NativeProcedureSequenceSource | NativeMarkerSource | undefined {
      const producing = observed ?? classify(sign);
      if (!producing) return;
      if (producing.kind === "procedure-sequence-marker") return nativeMarkerSource(sign, producing);
      const procedure = procedureSequenceSource({
        technique: producing.technique, path: sign.synsem.cont.administrationTechnique,
        head: sign.synsem.head, site: sign.synsem.valence.site, actions: sign.synsem.valence.instructionActions!,
        directives: sign.synsem.valence.instructionDirectives!, instructions: sign.synsem.valence.instructions,
        events: sign.synsem.cont.eventSelections, relations: sign.synsem.cont.instructionRelations,
        clause: sign.synsem.cont.clauseKind, sourceStart: sign.tokens[0].sourceStart,
        sourceEnd: sign.tokens[sign.tokens.length - 1].sourceEnd
      });
      return {
        kind: "procedure-sequence", producing, nativeSign: sign, sign, procedure,
        terminal: sign.synsem.cont.instructionRelationMarkers, incoming: sign.synsem.cont.coordinationMarker, selected: () => sign.synsem,
        type: sign.type, span: sign.span, tokens: sign.tokens,
        firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
        coverage: sign.consumedTokenIndices, fs: sign.fs, history: evidenceHistory(sign), score: sign.score,
        traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings }
      };
    },
    compose(producing: ProcedureSequenceConstraint, left: ProcedureSequenceOperand, right: ProcedureSequenceOperand,
      start: number, split: number, end: number): NativeProcedureSequenceSource {
      if (left.span.start !== start || left.span.end !== split || right.span.start !== split || right.span.end !== end)
        throw new TypeError("Native procedure sequence requires its original adjacent source support");
      const a = input(left), b = input(right);
      if (!a || !b) throw new TypeError("Native procedure sequence lost its declared daughter interface");
      const selection = selectSchema(a.traits, b.traits, undefined, undefined, false);
      if (!selection || selection.construction.operation !== "unify" ||
          selection.motherType !== producing.type ||
          selection.construction.kind !== "head-marker" && selection.construction.kind !== "procedure-sequence")
        throw new TypeError("Native procedure source did not select the original ordered construction");
      let procedure: ProcedureSequenceSource, terminal: NativeProcedureSequenceSource["terminal"],
        incoming: NativeProcedureSequenceSource["incoming"];
      const leftMarker = "kind" in a && a.kind === "procedure-sequence-marker";
      const rightMarker = "kind" in b && b.kind === "procedure-sequence-marker";
      if (leftMarker || rightMarker) {
        const marker = leftMarker ? left : right;
        if (marker.kind !== "marker") throw new TypeError("A procedure marker lost its actual lexical source");
        terminal = marker.semantic.cont.instructionRelationMarkers;
        incoming = marker.semantic.cont.coordinationMarker;
        if (terminal?.length !== 1) throw new TypeError("Declared procedure marker lost its actual boundary");
        procedure = body(marker === left ? right : left);
      } else {
        const marker = left.kind === "procedure-sequence" && left.terminal?.length ? left.terminal :
          right.kind === "procedure-sequence" ? right.terminal : undefined;
        if (marker?.length !== 1) throw new TypeError("Declared procedure sequence lost its selected boundary");
        const joined = joinDisjointProcedureSequenceSources(body(left), body(right), marker[0]);
        if (!joined) throw new TypeError("Declared procedure Method scalar equation did not unify");
        procedure = joined;
      }
      const tokens = joinedTokens(left.tokens, right.tokens), coverage = joinedCoverage(left.coverage, right.coverage);
      const history = EvidenceHistory.withRule(left.history, right.history, "hpsg.phrase.unify-adjacent", coverage);
      const traits: HpsgMotherTraits = {
        construction: { kind: selection.construction.kind, operation: selection.construction.operation,
          headSide: selection.construction.headSide, leftType: left.type, rightType: right.type },
        siteTokenIndices: appendUnique(left.traits.siteTokenIndices, right.traits.siteTokenIndices),
        warnings: appendUniqueStructured(left.traits.warnings, right.traits.warnings)
      };
      let source: NativeProcedureSequenceSource;
      const selected = deferSelectedSynsem(() => procedureSequenceSynsem(source), () => source);
      const fs = combineSignFeatureStructures(left.fs, right.fs, selection.motherType,
        selection.construction.headSide, selected);
      if (!fs) throw new TypeError("Native procedure sequence did not unify its original typed graph");
      source = {
        kind: "procedure-sequence", producing, procedure, terminal, incoming, selected,
        type: selection.motherType, span: { start, end }, tokens, coverage,
        firstToken: left.firstToken, lastToken: right.lastToken,
        fs, history, score: left.score + right.score + 1, traits, selection
      };
      recordConditionSource(source, left, right);
      return source;
    }
  };
}

export function materializeProcedureSequencePayload(source: NativeProcedureSequenceSource): HpsgSign {
  if (source.sign) return source.sign;
  const sign = materializeSelectedSign(source.type, source.span, source.tokens, source.selected(),
    source.fs, source.history as EvidenceHistory, source.score, source.traits, source.coverage);
  const original = motherSources.get(sign);
  if (!original) throw new TypeError("Constructed procedure Sign lost its actual source record");
  original.nativePayload = source;
  return source.sign = sign;
}

function independentSourceArray<T>(source: SourceVector<T>): T[] {
  return source instanceof JoinedVector ? phaseArray(source) : source;
}

/** Each original Site ordinal belongs to its leaf's source interval.
 * Native composition preserves distinct adjacent intervals, so their
 * ordered join already is the original appendUnique result. Only the
 * selected output requests the retained array. */
function selectedSourceIndices(source: SourceVector<number> | undefined): number[] | undefined {
  return source?.length ? materialize(source) : undefined;
}

/** General original operations retain appendUnique ordering. Their actual
 * Site supports need not have the independent Action family's disjointness. */
function selectedUniqueSourceIndices(source: SourceVector<number> | undefined): number[] | undefined {
  if (!source?.length) return;
  const seen = new Set<number>(), cursor = new SourceCursor(source);
  let values: number[] | undefined;
  for (let index = cursor.next(); index !== undefined; index = cursor.next()) {
    if (seen.has(index)) continue;
    seen.add(index);
    (values ??= []).push(index);
  }
  return values;
}

function independentSourceSynsem(source: IndependentActionSource): HpsgSynsem {
  const actions = source.actions instanceof JoinedVector
    ? materializeOrderedActionSource(source.actions) : source.actions;
  const directives = independentSourceArray(source.directives);
  const links = independentSourceArray(source.coordinations);
  const coordinations: IndependentCoordination[] = new Array(links.length);
  for (let i = 0; i < links.length; i++)
    coordinations[i] = selectedDirectiveEdge(links[i], directives[i].frame, directives[i + 1].frame);
  const valence = constructUnifiedValence({
    site: scopeSelectedSite(source.site, actions, undefined, undefined),
    instructionActions: actions,
    instructionDirectives: directives,
    instructionCoordinations: coordinations,
    instructions: independentSourceArray(source.instructions)
  });
  const cont = constructUnifiedContent({ clauseKind: source.clause, administrationTechnique: source.path });
  cont.eventSelections = independentSourceArray(source.events);
  const synsem = { head: source.head, valence, cont, nonlocal: EMPTY_UNIFIED_NONLOCAL };
  return source.terminal?.length
    ? withSelectedInstructionRelations(synsem, [], source.terminal) : synsem;
}

/** Native source operation for the existing independent Action declaration.
 * Readiness of the complete declared family and its registered-rule wrapper
 * is qualified before the original plan binds this factory. An absent source
 * certificate is not a negative grammatical fact or permission to drop it. */
export function independentActionPayload(_context: HpsgUnificationContext,
  classify: (sign: HpsgSign) => IndependentActionConstraint | MarkedIndependentActionConstraint | undefined
): Omit<HpsgNativePayload<IndependentActionSource>, "compose"> & {
  compose(producing: HpsgActiveConstraint, left: IndependentActionSource, right: IndependentActionSource,
    start: number, split: number, end: number): IndependentActionSource;
} {
  return {
    native(sign) {
      const producing = classify(sign);
      if (!producing) return;
      const { valence, cont } = sign.synsem;
      const actions = valence.instructionActions!, events = cont.eventSelections!;
      const instructions = valence.instructions!, directives = valence.instructionDirectives!;
      // Original native publication has already installed each exact Event
      // and uncoded local row on its current Action. The native source proof
      // covers measured Activity too; no second binder or readiness filter
      // may narrow the declaration before these records enter the same graph.
      const n = actions.length;
      const originalLinks = (valence.instructionCoordinations ?? []) as IndependentCoordination[];
      let coordinations = originalLinks;
      for (let i = 0; i < originalLinks.length; i++) {
        const link = originalLinks[i], left = directives[i].frame, right = directives[i + 1].frame;
        if (link.left === left && link.right === right) continue;
        if (coordinations === originalLinks) coordinations = originalLinks.slice();
        coordinations[i] = selectedDirectiveEdge(link, left, right);
      }
      return {
        producing, nativeSign: sign, sign, type: sign.type, span: sign.span,
        tokens: sign.tokens, firstToken: sign.tokens[0], lastToken: sign.tokens[sign.tokens.length - 1],
        coverage: sign.consumedTokenIndices, fs: sign.fs,
        history: evidenceHistory(sign), score: sign.score,
        traits: { construction: sign.construction, siteTokenIndices: sign.siteTokenIndices, warnings: sign.warnings },
        head: sign.synsem.head, clause: cont.clauseKind, actions, instructions,
        events: events as HpsgEventSelection[], directives: directives as IndependentDirective[],
        coordinations,
        firstAction: actions[0], lastAction: actions[n - 1],
        firstDirective: directives[0], lastDirective: directives[n - 1],
        incoming: cont.coordinationMarker, terminal: cont.instructionRelationMarkers,
        site: valence.site, siteIndices: sign.siteTokenIndices, technique: producing.technique,
        path: cont.administrationTechnique
      };
    },
    compose(producing, left, right, start, split, end) {
      if (left.span.start !== start || left.span.end !== split || right.span.start !== split || right.span.end !== end)
        throw new TypeError("Native Action payload requires the original adjacent source support");
      const marker = right.incoming;
      if (left.incoming || left.terminal?.length || !marker?.sourceRange || marker.implicit ||
          marker.coordination !== "conjunction")
        throw new TypeError("Native Action payload requires its certified selected conjunction");
      // A prior Action operation may be Event binding. Reuse its schema only
      // after coordination has actually selected it; a new operation selects
      // from the same original ordered schemas on the retained source traits.
      const selection = left.selection?.construction.operation === "coordinate-actions"
        ? left.selection : selectNativeActionConstruction(left, right);
      if (!selection || selection.construction.operation !== "coordinate-actions")
        throw new TypeError("Native Action payload is missing its original selected construction");
      const boundary = selectedDirectiveCoordination(left.lastDirective.frame, right.firstDirective.frame,
        marker.coordination, marker.sourceRange, marker.implicit);
      const tokens = joinedTokens(left.tokens, right.tokens);
      const coverage = joinedCoverage(left.coverage, right.coverage);
      const history = EvidenceHistory.withRule(left.history, right.history, "hpsg.phrase.unify-adjacent", coverage);
      const head = scopeDirectiveHead(left.head);
      const path = composeIndependentActionTechniquePayload(left.technique, right.technique,
        left.lastAction, right.firstAction, left.path, right.path);
      const technique = composeIndependentActionTechnique(left.technique, right.technique,
        left.actions.length, right.actions.length);
      const traits: HpsgMotherTraits = {
        construction: {
          kind: selection.construction.kind, operation: selection.construction.operation,
          headSide: selection.construction.headSide, leftType: left.type, rightType: right.type
        },
        warnings: appendUniqueStructured(left.traits.warnings, right.traits.warnings)
      };
      let source: IndependentActionSource;
      const selected = deferSelectedSynsem(() => independentSourceSynsem(source), () => source);
      const fs = combineSignFeatureStructures(left.fs, right.fs, selection.motherType,
        selection.construction.headSide, selected);
      if (!fs) throw new TypeError("Certified native Action source did not unify its original typed graph");
      source = {
        producing, type: selection.motherType, span: { start, end }, tokens, coverage,
        firstToken: left.firstToken, lastToken: right.lastToken,
        fs, history, score: left.score + right.score + 1, traits, selection, head,
        clause: left.clause ?? right.clause,
        actions: joinOrderedActionSources(left.actions, right.actions),
        instructions: new JoinedVector(left.instructions, right.instructions),
        events: new JoinedVector(left.events, right.events),
        directives: new JoinedVector(left.directives, right.directives),
        coordinations: new JoinedVector(left.coordinations, new JoinedVector([boundary], right.coordinations)),
        firstAction: left.firstAction, lastAction: right.lastAction,
        firstDirective: left.firstDirective, lastDirective: right.lastDirective,
        incoming: undefined, terminal: right.terminal,
        site: right.site ?? left.site,
        siteIndices: left.siteIndices?.length && right.siteIndices?.length
          ? new JoinedVector(left.siteIndices, right.siteIndices) : left.siteIndices?.length ? left.siteIndices : right.siteIndices,
        technique, path, selected
      };
      recordConditionSource(source, left, right);
      return source;
    },
    materialize(source) {
      if (source.sign) return source.sign;
      const synsem = source.selected!();
      const traits = { ...source.traits, siteTokenIndices: selectedSourceIndices(source.siteIndices) };
      const sign = materializeSelectedSign(source.type, source.span, source.tokens, synsem,
        source.fs, source.history as EvidenceHistory, source.score, traits, source.coverage);
      const original = motherSources.get(sign);
      if (!original) throw new TypeError("Constructed native Action Sign lost its original source record");
      original.nativePayload = source;
      return source.sign = sign;
    }
  };
}

/** A procedure Method cannot be promoted by selectedMethodScopePair
 * without an Amount. Retain every source of a Dose, including Event
 * arguments and a measured Time still awaiting its selected owner. */
function excludesAdministrationHead(source: HpsgSynsem): boolean {
  const { head, valence, cont } = source;
  if (head.dose || head.schedule || head.method && head.method.headClass !== "procedure" ||
      valence.instructionAmounts?.length || valence.temporal || valence.relativeInterval ||
      cont.regimenAdjustment || cont.clinicalAdjunct || cont.scopedAdministrations?.length ||
      cont.condition || cont.guard || cont.utterance) return false;
  const events = cont.eventSelections;
  if (events?.length) {
    if (eventMaySupplyOwnedAmount(events)) return false;
    for (const event of events) for (const daughter of event.daughters) if (daughter.quantity) return false;
  }
  return true;
}

/** A measured Event may change representation during unification. Its Time
 * can also acquire the quantity of the actual Event daughter. */
function otherPreparationAmount(source: HpsgSynsem, dose: HpsgDoseFeature): boolean {
  const amounts = source.valence.instructionAmounts;
  if (amounts) for (const member of amounts) if (member.dose !== dose) return true;
  const events = source.cont.eventSelections;
  if (events) for (const event of events) {
    if (event.immediateBase) return true;
    for (const daughter of event.daughters) if (daughter.quantity) return true;
    if (event.arguments) for (const arg of event.arguments) if (arg.quantity) return true;
    if (event.timing) for (const arg of event.timing.arguments) if (arg.quantity) return true;
  }
  return false;
}

/** The consumer requires the prepared Amount to have an administration.
 * Test the actual daughters after preparation-use and adjunct selection.
 * An open preparation cannot introduce its own medication reference.
 * With just this Dose, later owner refinement can only refine an existing
 * administration. Keep alternate Amounts, references and Events live. */
function lacksPreparedAdministration(left: HpsgSynsem, right: HpsgSynsem): boolean {
  const dose = left.head.dose, binding = dose?.actionBinding;
  const method = right.head.method;
  return !!dose && !!binding?.preparation && !binding.administration &&
    !left.head.method && !right.head.dose && !!method?.sourceRange && !method.doseReference &&
    !hasConditionDaughters(left, right) &&
    !otherPreparationAmount(left, dose) && !otherPreparationAmount(right, dose);
}

/** The productive part of a signed port pair. Current competition, live
 * procedure spans, support proofs and the realized feature DAG are not
 * properties of this deduction. The current parser operation owns its lifetime. */
interface UnificationFact {
  construction: SelectedConstruction;
  prepared: PreparedCombineDaughters;
  meaning: FinalizedCombinedSynsem;
  recordSchedule: boolean;
}

interface UnificationPredicates {
  readonly left?: HpsgSign;
  readonly right?: HpsgSign;
}

/** A coordinated Site cannot replace a different Site already selected
 * by this explicit measured Action. It can refine that exact extent, or
 * fill an unselected Site on a genuinely headless Amount. */
function conflictingSelectedSiteGroup(target: HpsgSynsem, complement: HpsgSynsem): boolean {
  const group = complement.valence.site?.coordination, range = group?.range;
  const dose = target.head.dose?.actionBinding, owner = dose?.administration ?? dose?.frame;
  if (!range || !owner || dose?.preparation && !dose.administration) return false;
  for (const arg of owner.args) {
    const selected = arg.span;
    if (arg.role === AdviceArgumentRole.Site && selected &&
        (selected.end <= range.start || range.end <= selected.start)) return true;
  }
  return false;
}

function selectUnification<T extends HpsgFinalizationInput>(left: T, right: T, context: HpsgUnificationContext,
  requiredHead?: "administration" | "preparation-use", predicates?: UnificationPredicates) {
  let leftCondition: HpsgConditionFeature | undefined;
  let rightCondition: HpsgConditionFeature | undefined;
  let requiresPreparationUse = false;
  if (left.synsem.cont.clinicalAdjunct || right.synsem.cont.clinicalAdjunct ||
      left.synsem.cont.instructionRelationMarkers?.length || right.synsem.cont.instructionRelationMarkers?.length ||
      left.synsem.valence.prn || right.synsem.valence.prn ||
      left.synsem.valence.instructionWithholding?.length || right.synsem.valence.instructionWithholding?.length ||
      left.synsem.valence.instructionDirectives?.length && right.synsem.valence.instructionDirectives?.length ||
      left.synsem.valence.instructionCondition || right.synsem.valence.instructionCondition ||
      left.synsem.cont.eventSyntax?.kind === "phrase" || right.synsem.cont.eventSyntax?.kind === "phrase") {
    const preselected = preselectInstructionConditionDaughters(left, right, context);
    if (!preselected) return undefined;
    left = preselected.left;
    right = preselected.right;
    leftCondition = preselected.leftCondition;
    rightCondition = preselected.rightCondition;
    requiresPreparationUse = preselected.requiresPreparationUse;
  }
  const selectedConstruction = selectHpsgConstruction(left, right, { left: leftCondition, right: rightCondition });
  if (!selectedConstruction) return undefined;
  const operation = selectedConstruction.construction.operation;
  if (operation === "unify" &&
      (right.synsem.valence.temporal?.countCadences &&
        !selectedCountCadenceAcceptsAmount(left, right) ||
       left.synsem.valence.temporal?.countCadences &&
        !selectedCountCadenceAcceptsAmount(right, left))) return undefined;
  const leftHeads = selectedConstruction.construction.headSide === "left";
  const target = leftHeads ? left : right;
  const nonHead = leftHeads ? right : left;
  const ls = left.synsem, rs = right.synsem;
  if (selectedConstruction.construction.kind === "procedure-sequence" &&
      !ls.cont.instructionRelationMarkers?.some(link => !link.implicit) &&
      !rs.cont.instructionRelationMarkers?.some(link => !link.implicit) &&
      parallelMeasuredMethods(ls, rs)) return undefined;
  // An empty marker cannot erase the overt prefix of the very same
  // complete Action. Other readings of either daughter remain available.
  // The left conjunct already carries its coordinator. A following
  // affirmative prefix selects its own rightward head, not that conjunct.
  if (rs.cont.affirmativeDirective && ls.cont.coordinationMarker && leftHeads &&
      selectedConstruction.motherType === "head-marker-phrase") return undefined;
  const prefix = ls.cont.affirmativeDirective;
  if (prefix && !leftHeads && selectedConstruction.motherType === "head-marker-phrase" &&
      rs.valence.instructionDirectives?.some(d => !d.explicit && !d.dependent &&
        d.head.start === prefix.head.start && d.head.end === prefix.head.end &&
        d.frame.span.end === prefix.frame.span.end && d.frame.polarity === prefix.frame.polarity &&
        d.frame.modality === prefix.frame.modality &&
        equalStructuredValues(d.frame.predicate, prefix.frame.predicate) &&
        equalStructuredValues(d.frame.args, prefix.frame.args))) return undefined;
  const ordinary = operation === "unify" && selectedConstruction.motherType !== "site-coordination-phrase";
  // The Action's observed direct Object cannot be skipped by jumping
  // from its bare Method to its own independently selected Amount.
  const amount = rs.head.dose?.actionBinding;
  if (ordinary && leftHeads && !ls.head.dose && ls.head.method && amount && !amount.preparation &&
      selectedActionOwnsMethod(amount.frame, ls.head.method)) {
    const objectEnd = selectedDoseObjectEnd(amount.frame, amount.argument);
    const headEnd = conditionInputToken(left.tokens, left.tokens.length - 1)?.sourceEnd;
    if (objectEnd !== undefined && headEnd !== undefined && headEnd < objectEnd) return undefined;
  }
  if (ordinary && rs.valence.site?.treatmentLocus && detachedVerbalTreatmentSite(left, right)) return undefined;
  if (ordinary && (conflictingSelectedSiteGroup(ls, rs) || conflictingSelectedSiteGroup(rs, ls))) return undefined;
  if (ordinary && !requiresPreparationUse && ls.valence.site?.actionOwner && rs.valence.site?.actionOwner &&
      ls.head.dose && rs.head.dose && fixedPreparationSites(left, right) &&
      canPlanNativeUnification(context)) return undefined;
  if (ordinary && ls.valence.site?.coding && rs.valence.site?.coding && !requiresPreparationUse &&
      !sameCoding(ls.valence.site.coding, rs.valence.site.coding) &&
      (fixedSiteOperand(ls) && fixedSiteOperand(rs) && !requiresConditionSelection(ls, rs) ||
       fixedOwnedSite(ls, rs) || fixedOwnedSite(rs, ls)) && canPlanNativeUnification(context)) return undefined;
  if (ordinary && !requiresPreparationUse &&
      (ls.head.dose && rs.head.method || rs.head.dose && ls.head.method) &&
      fixedAmountOwnerConflict(left, right) && canPlanNativeUnification(context)) return undefined;
  const temporal = ordinary && !requiresPreparationUse && !leftCondition && !rightCondition &&
    (selectedConstruction.motherType === "clause-sign" || selectedConstruction.motherType === "head-marker-phrase");
  const needsPrepare = requiresPreparationUse || Boolean(
    ls.valence.opaqueInstruction || rs.valence.opaqueInstruction ||
    ls.valence.instructions?.length && rs.head.dose?.actionBinding ||
    ls.head.schedule?.timeOfDay?.length || rs.head.schedule?.timeOfDay?.length ||
    ls.valence.relativeInterval && rs.cont.regimenAdjustment ||
    ls.valence.instructionActions?.length || rs.valence.instructionActions?.length ||
    ls.valence.instructionDirectives?.length || rs.valence.instructionDirectives?.length ||
    ls.valence.site?.treatmentLocus || ls.head.dose?.actionBinding?.preparation ||
    ls.cont.eventSelections?.length || rs.cont.eventSelections?.length ||
    ls.valence.temporal?.constraints?.length || rs.valence.temporal?.constraints?.length ||
    ls.valence.prn || rs.valence.prn
  );
  let prepared: PreparedCombineDaughters | undefined = needsPrepare &&
      !(ordinary && !requiresPreparationUse && independentScheduleDaughters(ls, rs) && canPlanNativeUnification(context))
    ? prepareCombineDaughters(left, right, selectedConstruction, leftHeads, requiresPreparationUse, context)
    : {
      selectedLeft: ls, selectedRight: rs, hasOpaque: false, refined: false,
      qualifiedDaypartTokens: undefined, hasPreparation: false, hasRelationOverride: false,
      unresolvedSource: undefined, actionAdjunctTokens: undefined
    };
  if (ls.valence.site?.lateralComplement === SNOMED_CT_BILATERAL_QUALIFIER_CODE) return undefined;
  if (prepared && rs.valence.site?.lateralComplement === SNOMED_CT_BILATERAL_QUALIFIER_CODE) {
    if (!ordinary || right.type !== "site-sign") return undefined;
    prepared = measuredSiteLaterality(prepared, context);
  }
  if (!prepared) return undefined;
  const recordSchedule = temporal && !prepared.refined && prepared.selectedLeft === ls && prepared.selectedRight === rs;
  const compareSchedule = recordSchedule || temporal && !ls.head.schedule?.when && !rs.head.schedule?.when;
  if ((operation === "unify" || operation === "coordinate-actions") &&
      prepared.selectedRight.cont.eventSelections?.length &&
      detachedProcedureActivity(left, right, prepared.selectedLeft, prepared.selectedRight, context)) return undefined;
  // Preparation may discharge a connector. After that selection ordinary
  // unification has just one unresolved connector slot. Neither Event binding
  // nor condition refinement can change it. Keep provider callbacks in order.
  if (ordinary && prepared.selectedLeft.cont.coordinationMarker && prepared.selectedRight.cont.coordinationMarker &&
      !mergeCoordinationMarker(prepared.selectedLeft.cont.coordinationMarker, prepared.selectedRight.cont.coordinationMarker) &&
      canPlanNativeUnification(context)) return undefined;
  // The consumer may require an administration after directive scope.
  // Test the selected daughters, since preparation can bind an independent
  // Amount or move the original Method into a shared prohibition.
  if (requiredHead === "administration" &&
      (ordinary || operation === "coordinate-actions") &&
      selectedConstruction.construction.kind !== "procedure-sequence" &&
      !requiresConditionSelection(prepared.selectedLeft, prepared.selectedRight) &&
      excludesAdministrationHead(prepared.selectedLeft) && excludesAdministrationHead(prepared.selectedRight) &&
      canPlanNativeUnification(context)) return undefined;
  // Action coordination discharges the markers before the same unification.
  // It cannot supply a missing administration to the sole preparation Amount.
  if (requiredHead === "preparation-use" && (ordinary || operation === "coordinate-actions") &&
      !prepared.hasPreparation && lacksPreparedAdministration(prepared.selectedLeft, prepared.selectedRight)) return undefined;
  if (ordinary && fixedWeekdayPositionConflict(prepared.selectedLeft, prepared.selectedRight) &&
      canPlanNativeUnification(context)) return undefined;
  if (ordinary && prepared.selectedLeft.valence.site && prepared.selectedRight.valence.site &&
      conflictingSiteDemands(prepared.selectedLeft, prepared.selectedRight, context)) return undefined;
  return { left, right, target, nonHead, selectedConstruction, prepared, ordinary, leftHeads,
    selectedCondition: (leftHeads ? rightCondition : leftCondition) ?? nonHead.synsem.cont.condition,
    predicateSource: leftHeads ? predicates?.right : predicates?.left,
    compareSchedule, recordSchedule };
}

function deduceUnification(selection: UnificationSelection, cell: UnificationCell | undefined,
  context: HpsgUnificationContext, acceptMother?: HpsgMotherAcceptance, completeSourceLimit?: number): UnificationFact | undefined {
  const { prepared, ordinary } = selection;
  // Completion and lazy relation delivery are requested by the caller.
  // Neither can change the underlying unification (including a failure).
  let rawSynsem = cell?.raw;
  if (rawSynsem === undefined) {
    rawSynsem = (ordinary
      ? unifySynsem(prepared.selectedLeft, prepared.selectedRight, context)
      : combineSpecialOperation(selection, context)) ?? false;
    if (cell) cell.raw = rawSynsem;
  }
  if (!rawSynsem) return;
  return finalizedUnification(selection, rawSynsem, context, acceptMother, completeSourceLimit);
}

function finalizedUnification(
  selection: NonNullable<ReturnType<typeof selectUnification<HpsgFinalizationInput>>>,
  rawSynsem: HpsgSynsem, context: HpsgUnificationContext,
  acceptMother?: HpsgMotherAcceptance, completeSourceLimit?: number
): UnificationFact | undefined {
  const { left, right, target, nonHead, selectedConstruction, prepared, recordSchedule } = selection;
  const finalized = finalizeCombinedSynsem(
    left, right, target, nonHead, selectedConstruction, prepared, rawSynsem,
    context, acceptMother, completeSourceLimit, selection.selectedCondition
  );
  if (!finalized) return undefined;
  return { construction: selectedConstruction, prepared, meaning: finalized, recordSchedule };
}

/** Only the selection and semantic operations share a fact. The actual
 * typed FS meet, score, admission callback and evidence use the live pair.
 * The parser supplies a fresh dependency context for each operation. */
const unificationPlan = Symbol("unificationPlan");

type UnificationSelection = NonNullable<ReturnType<typeof selectUnification<HpsgFinalizationInput>>>;
type UnificationCell = {
  inputs: readonly [HpsgSynsem, HpsgSynsem];
  selection?: UnificationSelection | false;
  raw?: HpsgSynsem | false;
  mode?: number;
  result?: UnificationFact | false;
  other?: Map<number, UnificationFact | false>;
};

/** A fact selects values, not the first lexical witness. On replay,
 * substitute the actual daughter at each inherited slot. The daughter
 * port has already certified the order and values of selected lists.
 * Rebuild only the records with a changed support edge. */
function supportedMeaning(meaning: FinalizedCombinedSynsem, inputs: readonly HpsgSynsem[],
  selection: UnificationSelection, a: HpsgFinalizationInput, b: HpsgFinalizationInput,
  currentPredicate?: HpsgSign): FinalizedCombinedSynsem {
  const value = meaning.synsem;
  const left = a.synsem, right = b.synsem;
  // A scope closes on the actual predicate sign. Ranking can replace
  // that sign without changing a single field of its SYNSEM.
  const scope = selection.selectedConstruction.construction.operation === "scope";
  const prior = scope ? selection.predicateSource : undefined;
  const current = currentPredicate;
  const replaced = prior && current && prior !== current && prior.synsem === inputs[selection.leftHeads ? 1 : 0];
  if (!replaced && inputs[0] === left && inputs[1] === right) return meaning;
  const bindings = new Map<object, object>();
  if (replaced) bindings.set(prior, current);
  function bind<T extends object>(prior?: T, actual?: T) {
    if (!prior || !actual || prior === actual) return;
    bindings.set(prior, actual);
    for (const key in prior) {
      const from = prior[key], to = actual[key];
      if (!from || from === to || typeof from !== "object" || !to || typeof to !== "object") continue;
      bindings.set(from, to);
      if (Array.isArray(from) && Array.isArray(to)) for (let i = 0; i < from.length; i++) {
        const item = from[i];
        if (item && typeof item === "object" && item !== to[i]) bindings.set(item, to[i]);
      }
    }
  }
  function daughter(a: HpsgSynsem, b: HpsgSynsem) {
    if (a === b) return;
    bind(a.head, b.head);
    bind(a.valence, b.valence);
    bind(a.cont, b.cont);
    bind(a.cont.coordinationMarker, b.cont.coordinationMarker);
    // A newly closed edge borrows the actual marker range, even when
    // the marker itself no longer appears in the mother's content.
    const markers = a.cont.instructionRelationMarkers, relations = a.cont.instructionRelations;
    if (markers && markers !== b.cont.instructionRelationMarkers)
      for (let i = 0; i < markers.length; i++) bind(markers[i], b.cont.instructionRelationMarkers![i]);
    if (relations && relations !== b.cont.instructionRelations)
      for (let i = 0; i < relations.length; i++) bind(relations[i], b.cont.instructionRelations![i]);
    bind(a.head.method, b.head.method);
    bind(a.nonlocal, b.nonlocal);
    bind(a.head.schedule, b.head.schedule);
    bind(a.valence.temporal, b.valence.temporal);
    bind(a.valence.prn, b.valence.prn);
    bind(a.valence.instructionCondition?.prnReading, b.valence.instructionCondition?.prnReading);
    const guards = a.valence.instructionConditionAntecedents;
    if (guards) for (let i = 0; i < guards.length; i++) {
      const next = b.valence.instructionConditionAntecedents![i];
      bind(guards[i].prnReading, next.prnReading);
      const source = selectedConditionPredicateSign(guards[i]);
      const live = selectedConditionPredicateSign(next);
      if (source && live && source !== live) bindings.set(source, live);
    }
    const scopes = a.cont.scopedAdministrations;
    if (scopes) for (let i = 0; i < scopes.length; i++)
      bind(scopes[i].prn, b.cont.scopedAdministrations![i].prn);
  }
  daughter(inputs[0], left);
  daughter(inputs[1], right);
  if (!bindings.size) return meaning;

  function selected<T extends object>(record: T): T {
    const actual = bindings.get(record);
    if (actual) return actual as T;
    let result = record;
    for (const key in record) {
      const field = record[key];
      if (!field || typeof field !== "object") continue;
      let replacement = bindings.get(field);
      if (!replacement && Array.isArray(field)) {
        let list: object[] | undefined;
        for (let i = 0; i < field.length; i++) {
          const item = bindings.get(field[i]);
          if (item) (list ??= field.slice())[i] = item;
        }
        replacement = list;
      }
      if (replacement) {
        if (result === record) result = { ...record };
        result[key] = replacement as T[typeof key];
      }
    }
    return result;
  }
  function refine<T extends object>(record?: T) {
    if (!record || bindings.has(record)) return;
    const actual = selected(record);
    if (actual !== record) bindings.set(record, actual);
  }
  // An extended condition can be a new record with an inherited
  // predicate. Never retarget the closure of a previously emitted sign.
  for (const guard of value.valence.instructionConditionAntecedents ?? []) {
    if (bindings.has(guard)) continue;
    const source = selectedConditionPredicateSign(guard);
    const live = source && bindings.get(source);
    if (live) {
      const copy = { ...guard };
      CONDITION_PREDICATE_SIGNS.set(copy, live as HpsgSign);
      bindings.set(guard, copy);
    }
  }
  function selectEdge(edge: HpsgInstructionRelation): HpsgInstructionRelation {
    if (!bindings.has(edge)) {
      refine(edge.from);
      refine(edge.to);
      refine(edge);
    }
    return (bindings.get(edge) as HpsgInstructionRelation | undefined) ?? edge;
  }
  const relationView = meaning.relationView?.withSupport(selected, selectEdge);
  if (!relationView) for (const edge of value.cont.instructionRelations ?? []) selectEdge(edge);
  // Action coordination closes over the same selected marker range.
  // Its new edge is outside the inherited daughter lists.
  for (const edge of value.valence.instructionCoordinations ?? []) refine(edge);
  refine(value.head.schedule);
  refine(value.valence.temporal);
  refine(value.valence.prn);
  for (const scope of value.cont.scopedAdministrations ?? []) {
    refine(scope.prn);
    refine(scope.head);
    refine(scope);
  }
  refine(value.head);
  refine(value.valence);
  refine(value.cont);
  refine(value.nonlocal);
  const synsem = selected(value);
  return synsem === value && relationView === meaning.relationView ? meaning : { ...meaning, synsem, relationView };
}

class UnificationPlan {
  private readonly sources = new NativePortIndex();
  private readonly observeTokenOwner = (origin: HpsgSign["tokens"][number],
    emit: (origin?: object) => void): void => emit(origin);
  private readonly operands = new WeakMap<object, NativePortClass>();
  private readonly results = new WeakMap<object, NativePortClass>();
  private readonly pairs = new WeakMap<object, WeakMap<object, UnificationCell[]>>();
  private readonly canonical: ReturnType<typeof canonicalSource> | undefined;

  constructor(tokens: HpsgSign["tokens"] | undefined, private readonly timing: TimingEvidenceIndex) {
    this.canonical = tokens && canonicalSource(tokens);
  }

  port(input: HpsgSign | NativeUnificationSource, left: boolean): NativePortClass {
    if ("producing" in input && input.nativeSign) return this.port(input.nativeSign, left);
    // Only result complements have a side-dependent proof read. Route
    // evidence is consumed by the outer relation, outside this equation.
    const seen = !left && resultComplement(input) ? this.results : this.operands;
    const prior = seen.get(input);
    if (prior) return prior;
    const native = "producing" in input;
    const traits = native ? input.traits : input;
    const kind = traits.construction?.kind;
    const start = input.span.start, end = input.span.end;
    const consumed = native ? input.coverage : input.consumedTokenIndices;
    const sourceTokens = input.tokens;
    const contiguous = this.canonical?.(input);
    const complete = completeCoverage(input);
    const prohibited = traits.prohibitedAlternative;
    const selected = "selectedScheduleDaughters" in input ? input.selectedScheduleDaughters : undefined;
    const clocks = "choiceClockStops" in input ? input.choiceClockStops : undefined;
    const meaning = nativeSourceMeaning(input);
    const ports: NativeObservedPort[] = [
      { kind: "value", value: [input.type, start, end, !!kind, kind === "head-marker",
        kind === "procedure-sequence", sourceTokens.length, !!prohibited,
        complete ? undefined : consumed, selected, clocks, adjacentEvidence(input, left, this.timing)] },
      { kind: "synsem", synsem: meaning }
    ];
    if (!contiguous) {
      const column = this.sources.nominalColumn(sourceTokens, this.observeTokenOwner);
      ports.push(column ?? { kind: "value", value: 0 });
    } else ports.push({ kind: "absent" });
    if (prohibited) ports.push({ kind: "nominal", origin: prohibited });
    for (const clock of clocks ?? [])
      ports.push(clock.owner ? { kind: "nominal", origin: clock.owner } : { kind: "absent" });
    // Each original owner column keeps its ordered identities and its own
    // port boundary. Both retained children contribute reusable observations.
    observedOwners(meaning, ports, undefined, (list, append) => {
      const column = this.sources.nominalColumn(list, append);
      if (column) ports.push(column);
    });
    const state = this.sources.intern(ports);
    seen.set(input, state);
    return state;
  }

  cell(left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
    leftMeaning: HpsgSynsem, rightMeaning: HpsgSynsem, requiredHead?: "administration" | "preparation-use") {
    const l = this.port(left, true), r = this.port(right, false);
    let rights = this.pairs.get(l);
    if (!rights) this.pairs.set(l, rights = new WeakMap());
    let pair = rights.get(r);
    if (!pair) rights.set(r, pair = []);
    const index = requiredHead === "administration" ? 1 : requiredHead === "preparation-use" ? 2 : 0;
    return pair[index] ??= { inputs: [leftMeaning, rightMeaning] };
  }
}


function operandPlan(context: HpsgUnificationContext): UnificationPlan {
  return context[unificationPlan] ??= new UnificationPlan(context.sourceTokens, timingIndex(context));
}

/** Selected, partial and adjacent admission all observe the same
 * operands as combineSigns. Context-specific reads refine that class.
 * Direct non-parser calls get an index confined to this relation. */
export function unificationDaughterPorts(context: HpsgUnificationContext, routes: boolean,
  extra?: NativeDaughterObserver<unknown>) {
  const plan = canPlanNativeUnification(context) ? operandPlan(context) :
    new UnificationPlan(context.sourceTokens, timingIndex(context));
  const observe = ((sign: HpsgSign, left: boolean) => {
    const local = extra?.(sign, left);
    // Timing ownership and result complements are already in plan.port.
    if (!routes || !sign.synsem.head.route?.code) return local;
    return [local, routeMembership(context, sign, left)];
  }) as NativeDaughterObserver<unknown>;
  observe.native = (source, left) => {
    if (source.nativeSign) return observe(source.nativeSign, left);
    if (extra && !extra.native)
      throw new TypeError("Native source requires the consuming evidence observer");
    const local = extra?.native?.(source, left), meaning = nativeSourceMeaning(source);
    const route = "procedure" in meaning ? undefined : meaning.head.route?.code;
    if (!routes || !route) return local;
    return [local, routeHistoryMembership(context, source.history, route,
      source.span.start, source.span.end, left)];
  };
  const shared = ((sign: HpsgSign, left: boolean) => plan.port(sign, left)) as
    NativeDaughterObserver<NativePortClass>;
  shared.native = (source, left) => plan.port(source, left);
  return nativeDaughterPorts(observe, !!extra, shared);
}

/** The original semantic/source deduction, before its result shell is
 * requested. Native local constructors and ordinary Sign publication use
 * the same selection, preparation, cache, and completion operation. */
type NativeUnificationOperation = "unify" | "scope" | "coordinate-sites" | NonNullable<ScalarUnificationConstraint["sourceOperation"]>;

/** Site coordination has its own selected mother, even though the shared
 * construction table declares its operation under unification. */
function selectedUnificationOperation(selection: UnificationSelection, operation?: NativeUnificationOperation): boolean {
  if (!operation) return true;
  if (operation === "unify") return selection.ordinary;
  if (operation === "coordinate-sites") return selection.selectedConstruction.motherType === "site-coordination-phrase";
  return selection.selectedConstruction.construction.operation === operation;
}

function selectedCombinedMeaning(
  left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
  leftInput: HpsgFinalizationInput, rightInput: HpsgFinalizationInput,
  requiredOperation: NativeUnificationOperation | undefined,
  context: HpsgUnificationContext, acceptMother?: HpsgMotherAcceptance, completeSourceLimit?: number,
  temporal?: import("./schedule-constituents").ScheduleConstituents,
  requiredHead?: "administration" | "preparation-use",
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem, predicates?: UnificationPredicates
) {
  if (!generalConstructionDaughter(leftInput) || !generalConstructionDaughter(rightInput)) return;
  const plan = canPlanNativeUnification(context)
    ? operandPlan(context) : undefined;
  const cell = plan?.cell(left, right, leftInput.synsem, rightInput.synsem, requiredHead);
  let selection = cell?.selection;
  if (selection === undefined) {
    selection = selectUnification(leftInput, rightInput, context, requiredHead, predicates) ?? false;
    // A different native producer may own this special construction. Its
    // absence here cannot cache a failure for the original signed operation.
    if (selection && !selectedUnificationOperation(selection, requiredOperation)) return;
    if (cell) cell.selection = selection;
  }
  if (!selection || !selectedUnificationOperation(selection, requiredOperation)) return;
  const currentPredicate = selection.leftHeads ? predicates?.right : predicates?.left;
  if (selection.selectedConstruction.construction.operation === "scope" &&
      (!selection.predicateSource || !currentPredicate))
    throw new TypeError("The selected scope operation requires its actual predicate Signs");
  // Domination reads live witnesses. It cannot invalidate the selection
  // or publish a failure for a later consumer of the same equation.
  if (selection.compareSchedule && temporal?.dominated(left, right, selection.selectedConstruction.motherType)) return;
  // Only the requested relation representation and source completion
  // affect finalization. Acceptance itself belongs to the current call.
  const mode = (completeSourceLimit === undefined ? 0 : completeSourceLimit + 1) * 2 +
    Number(!!acceptMother?.nativeInstructionRelations);
  let fact = cell?.mode === mode ? cell.result : cell?.other?.get(mode);
  if (fact === undefined) {
    fact = deduceUnification(selection, cell, context, acceptMother, completeSourceLimit) ?? false;
    if (cell) {
      if (cell.mode === undefined) { cell.mode = mode; cell.result = fact; }
      else (cell.other ??= new Map()).set(mode, fact);
    }
  }
  if (!fact) return;
  const { construction: selectedConstruction, prepared, meaning } = fact;
  // A ranked replacement changes the winning witness but not the
  // unification. Derive its actual weight before this admission.
  const score = left.score + right.score +
    (selectedConstruction.motherType === "site-coordination-phrase" ? 6 : 1);
  const live = cell ? supportedMeaning(meaning, cell.inputs, selection, leftInput, rightInput, currentPredicate) : meaning;
  const synsem = projectClosedProgram ? projectClosedProgram(live.synsem) : live.synsem;
  const finalized = synsem === live.synsem ? live : { ...live, synsem };
  const start = Math.min(left.span.start, right.span.start), end = Math.max(left.span.end, right.span.end);
  return { selectedConstruction, prepared, finalized, score, start, end, recordSchedule: fact.recordSchedule };
}

function selectedCombinedSource(
  left: HpsgSign, right: HpsgSign, context: HpsgUnificationContext,
  acceptMother?: HpsgMotherAcceptance, completeSourceLimit?: number,
  temporal?: import("./schedule-constituents").ScheduleConstituents,
  requiredHead?: "administration" | "preparation-use",
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem
) {
  const selected = selectedCombinedMeaning(left, right, left, right, undefined,
    context, acceptMother, completeSourceLimit, temporal, requiredHead, projectClosedProgram, { left, right });
  if (!selected) return;
  const { selectedConstruction, prepared, finalized, score, start, end, recordSchedule } = selected;
  const slots = left.selectedScheduleDaughters && right.selectedScheduleDaughters
    ? left.selectedScheduleDaughters.concat(right.selectedScheduleDaughters)
    : left.selectedScheduleDaughters ?? right.selectedScheduleDaughters;
  // The native count certifies ordered inputs unless it returns the
  // actual union. A disjoint contiguous span has a unique support.
  const source = slots || acceptMother && (finalized.consumedCount !== end - start || prepared.actionAdjunctTokens ||
      typeof finalized.consumed !== "number" || left.span.end !== right.span.start ||
      left.consumedTokenIndices[0] !== start ||
      right.consumedTokenIndices[right.consumedTokenIndices.length - 1] !== end - 1 ||
      left.consumedTokenIndices[left.consumedTokenIndices.length - 1] >= right.consumedTokenIndices[0]) ? {
    selectedScheduleDaughters: slots,
    consumedTokenIndices: materializeConsumedTokens(left.consumedTokenIndices, right.consumedTokenIndices,
      prepared.actionAdjunctTokens, finalized.consumed)
  } : undefined;
  // A selected daughter is a pending obligation. A partial or external
  // selection still constrains later joins. A completely consumed slot
  // contributes no new nomination to any larger interval.
  if (source && slots?.length) {
    const seen = new Set(source.consumedTokenIndices);
    const open = slots.filter(slot => slot.tokenIndices.some(index => !seen.has(index)));
    source.selectedScheduleDaughters = open.length ? open : undefined;
  }
  return { selectedConstruction, prepared, finalized, score, start, end, source, recordSchedule };
}

export function combineSigns(
  left: HpsgSign,
  right: HpsgSign,
  context: HpsgUnificationContext,
  rule: string | { id: string; sourceOrder: "authored" },
  acceptMother?: HpsgMotherAcceptance,
  completeSourceLimit?: number,
  temporal?: import("./schedule-constituents").ScheduleConstituents,
  requiredHead?: "administration" | "preparation-use",
  projectClosedProgram?: (value: HpsgSynsem) => HpsgSynsem
): HpsgSign | undefined {
  const selected = selectedCombinedSource(left, right, context, acceptMother, completeSourceLimit,
    temporal, requiredHead, projectClosedProgram);
  if (!selected) return;
  const { selectedConstruction, prepared, finalized, score, start, end, source, recordSchedule } = selected;
  const traits: HpsgMotherTraits = {
    construction: {
      kind: selectedConstruction.construction.kind,
      operation: selectedConstruction.construction.operation,
      headSide: selectedConstruction.construction.headSide,
      leftType: left.type,
      rightType: right.type
    },
    siteTokenIndices: appendUnique(left.siteTokenIndices, right.siteTokenIndices),
    warnings: appendUniqueStructured(left.warnings, right.warnings)
  };
  if (acceptMother && !acceptMother(selectedConstruction.motherType, start, end, finalized.synsem,
      finalized.consumedCount, score,
      evidenceLength(left) + evidenceLength(right) + 1 + (finalized.scopedGuardEvidence ? 1 : 0) +
        (prepared.hasPreparation ? 1 : 0) + (prepared.qualifiedDaypartTokens ? 1 : 0) +
        (finalized.unresolvedSource ? 1 : 0) + (finalized.relativePoint ? 1 : 0),
      finalized.relationView, source, traits)) return undefined;
  // Reattach the live derivation even on a shared semantic success.
  // Preselection refines SYNSEM only. The FS, evidence and lexical
  // ranges belong to the actual supporting pair.
  const result = materializeCombinedSign(left, right, selectedConstruction, prepared, finalized, score,
    typeof rule === "string" ? rule : rule.id, traits, source, typeof rule !== "string");
  if (result && recordSchedule) temporal?.record(left, right, result);
  return result;
}
